//// yumemi-idem(0.13)── 再投稿で書きが二重にならない冪等キー(`Idempotency-Key`、`framework.idempotency`)。
//// 生成器は既定の SQL 4 本・表の DDL・cron の消しを足し、runtime は書きの transaction の先頭に記録を入れる。
//// ★ の書き方は変えない。題材は `gen/fixtures/notes`。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/notes"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_idem_test_ffi.mjs", "write")
fn write(dir: String, path: String, text: String) -> Nil

@external(javascript, "./yumemi_idem_test_ffi.mjs", "idem_check")
fn idem_check(which: String) -> String

fn generated(
  extra: List(#(String, String)),
) -> #(Int, List(#(String, String))) {
  let dir = copy_app(fixture)
  list.each(extra, fn(item) { write(dir, item.0, item.1) })
  let result = yumemi_gen.generate(dir)
  remove_app(dir)
  case result {
    Ok(#(files, notes)) -> #(
      stop.worst(notes),
      list.map(files, fn(file) { #(file.path, file.text) }),
    )
    Error(note) -> #(stop.code(note.class), [])
  }
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

fn all_ok(out: String, count: Int) -> Nil {
  string.contains(out, "NG ") |> should.be_false
  string.contains(out, "STDERR") |> should.be_false
  string.split(out, "\n") |> list.length |> should.equal(count)
}

/// `sql.mjs` に既定の 4 本、`db/framework/idempotency.sql` に (party, key) の一意の制約、shell の scheduled に消し。
pub fn generator_adds_the_idempotency_sql_ddl_and_purge_test() {
  let #(code, files) = generated([])
  code |> should.equal(0)
  let sql = text_of(files, "src/gen/sql.mjs")
  list.each(
    [
      "\"framework/idempotency_find\": \"-- GENERATED from framework.idempotency_find — do not edit\\nSELECT request_hash,result FROM framework.idempotency WHERE party=$1 AND key=$2;\\n\"",
      "\"framework/idempotency_record\": \"-- GENERATED from framework.idempotency_record — do not edit\\nINSERT INTO framework.idempotency(party,key,request_hash,result,created_at) VALUES($1,$2,$3,$4::jsonb,$5::timestamptz);\\n\"",
      "\"framework/idempotency_repair\":",
      "\"framework/idempotency_sweep\": \"-- GENERATED from framework.idempotency_sweep — do not edit\\nDELETE FROM framework.idempotency WHERE created_at<$1::timestamptz;\\n\"",
    ],
    fn(needle) { string.contains(sql, needle) |> should.be_true },
  )
  let ddl = text_of(files, "db/framework/idempotency.sql")
  string.contains(ddl, " [sha256:") |> should.be_true
  string.contains(ddl, "CREATE TABLE IF NOT EXISTS framework.idempotency (")
  |> should.be_true
  string.contains(ddl, "CONSTRAINT idempotency_pkey PRIMARY KEY (party, key)")
  |> should.be_true
  string.contains(ddl, "result jsonb NOT NULL") |> should.be_true
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(
    shell,
    "import { purgeIdempotency } from '../../yumemi/yumemi/server/cron.mjs';",
  )
  |> should.be_true
  string.contains(
    shell,
    "  execution.waitUntil(purgeIdempotency({db,env,run}));\n",
  )
  |> should.be_true
}

/// r2:並びの Entity を作る verb は、記録の order を同じ transaction で埋める SQL を 1 本持ち、verb の表の
/// `created` の 5 つ目がその道。並びの無い Entity(notes)には足さない。題材は commit 済みの article の生成物
/// (生成器 2 回で差 0 を別に見る)。
pub fn ordered_create_fills_the_record_order_test() {
  let assert Ok(sql) = simplifile.read("gen/fixtures/article/src/gen/sql.mjs")
  string.contains(
    sql,
    "UPDATE framework.idempotency\\nSET result=jsonb_set(result,'{body}',to_jsonb(replace(result->>'body',$3,COALESCE((SELECT \\\"order\\\"::text FROM app.article WHERE slug=$4),$5))))\\nWHERE party=$1 AND key=$2;\\n\"",
  )
  |> should.be_true
  let assert Ok(runtime) =
    simplifile.read("gen/fixtures/article/src/gen/runtime.mjs")
  string.contains(
    runtime,
    "created:['article','ArticleCreated',['id','title','body','version','=order','category'],'slug','verb/create_article_idempotency_order']",
  )
  |> should.be_true
  let #(code, files) = generated([])
  code |> should.equal(0)
  string.contains(text_of(files, "src/gen/sql.mjs"), "_idempotency_order")
  |> should.be_false
}

/// app の ★(`db/queries/framework/idempotency_sweep.sql`)が既定に勝つ ── 保持の文を app が替えられる。
pub fn app_sql_wins_over_the_default_test() {
  let mine =
    "DELETE FROM framework.idempotency WHERE created_at<$1::timestamptz - interval '1 day';\n"
  let #(code, files) =
    generated([#("db/queries/framework/idempotency_sweep.sql", mine)])
  code |> should.equal(0)
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(sql, "interval '1 day'") |> should.be_true
  string.contains(sql, "GENERATED from framework.idempotency_sweep")
  |> should.be_false
}

/// 入口と runtime(偽の取引の DB):同じキー・同じ本文は 1 行で同じ応答、違う本文は 409、キー無しは今のまま、
/// commit の後に応答を捨てた再投稿は 1 件、並んだ 2 本は一意の制約で 1 本、party で引く、断りも記録、order は同じ
/// transaction で記録に埋める(r2、応答を失った再投稿も DB の order)、
/// ★ の db_error が走らせ直した書きも記録する。
/// 0.13.2:request_hash は env の鍵の HMAC(`h1:`)。鍵が無い・短い・読めない env はキーを持つ書きを 503 で断り
/// 何も書かない、前の鍵(`_PREVIOUS`)と 0.13.1 の印の無い行にも比べて 2 件目の書きにしない。
pub fn server_replays_and_conflicts_test() {
  idem_check("server") |> all_ok(75)
}

/// client:書きの送りにキー、503・網の失敗はキーと入力を保って失敗の After に移らない、答えが出たら捨てる。
/// file の欄は上げた key を同じ間だけ保ち、再送で上げ直さない(r2)。
pub fn client_keeps_the_key_until_settled_test() {
  idem_check("client") |> all_ok(14)
}

/// cron:保持期間(既定 24 時間、env `IDEMPOTENCY_RETENTION_HOURS`)を過ぎた行を消す。
pub fn purge_window_test() {
  idem_check("purge") |> all_ok(3)
}
