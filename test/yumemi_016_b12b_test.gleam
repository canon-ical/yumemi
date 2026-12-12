//// yumemi-016-b12b(0.16.0 の便 B12b)── 鍵の替え(cron の `Rekey(seal:)`)と照合の値(`secret.lookup(value, label)`)。
//// 生成器は fixture `gen/fixtures/seals` の写しに `Rekey` を足して回し(commit した fixture は変えない)、包み直し・途中で落ちた
//// 起床・2 回目の起床・Lambda の Target・照合の値は子の node の `yumemi_016_b12b_check.mjs` が回す。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/seals"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b12b_test_ffi.mjs", "check")
fn check(which: String) -> String

/// `from` の写しに `edits` を当てて生成する。(停止コード, 診断の文, 書いた file の (道, 字))。
fn generated(
  edits: List(#(String, String, String)),
) -> #(Int, List(String), List(#(String, String))) {
  let dir = copy_app(fixture)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  let assert Ok(#(files, found)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(
    stop.worst(found),
    list.map(found, stop.line),
    list.map(files, fn(file) { #(file.path, file.text) }),
  )
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  case list.find(files, fn(file) { file.0 == path }) {
    Ok(file) -> file.1
    Error(_) -> ""
  }
}

/// 子の node の出力が 1 件以上の ok を持ち、NG を持たない。
fn all_ok(which: String) {
  let text = check(which)
  #(which, string.contains(text, "ok ")) |> should.equal(#(which, True))
  string.split(text, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
}

const daily =
  "  server.Cron(schedule: \"0 16 * * *\", jobs: [\n    server.Hooked(service: \"article_list\", hook: \"list_args\"),\n"

fn with_rekey(seal: String) -> #(String, String, String) {
  #(
    "src/server.gleam",
    daily,
    daily <> "    server.Rekey(seal: \"" <> seal <> "\"),\n",
  )
}

// ── 生成 ──────────────────────────────────────────────────────────────────────

/// `Rekey(seal: "chat")` を足した app:待ちの行(B12b)で止まらず、SQL の既定 3 文、cron の仕事 `rekeyChat`(framework の
/// `cron.rekey` に封じの名と KEK の名と `run`・`statement` を渡す)、Workers と Lambda の殻の式の分岐に仕事が入る。
pub fn rekey_is_generated_test() {
  let #(code, lines, files) = generated([with_rekey("chat")])
  code |> should.equal(0)
  list.filter(lines, fn(line) {
    string.contains(line, "B12b") || string.contains(line, "(article 84)")
  })
  |> should.equal([])
  let sql = text_of(files, "src/gen/sql.mjs")
  sql
  |> string.contains(
    "SELECT chat_id::text AS owner, encode(dek,'hex') AS dek, key_id FROM framework.chat_key WHERE key_id=$1 ORDER BY chat_id LIMIT $2 OFFSET $3;",
  )
  |> should.be_true
  sql
  |> string.contains(
    "UPDATE framework.chat_key SET dek=decode($2,'hex'), key_id=$3 WHERE chat_id=$1 AND dek=decode($4,'hex') AND key_id=$5 RETURNING chat_id;",
  )
  |> should.be_true
  sql
  |> string.contains(
    "SELECT count(*) FILTER (WHERE key_id<>$1)::integer AS remaining, count(*) FILTER (WHERE key_id<>$1 AND ($2::text IS NULL OR key_id<>$2))::integer AS unknown FROM framework.chat_key;",
  )
  |> should.be_true
  list.each(["page", "swap", "count"], fn(name) {
    #(name, string.contains(sql, "framework/seal_chat_rekey_" <> name))
    |> should.equal(#(name, True))
  })
  let jobs = text_of(files, "src/gen/cron_runtime.mjs")
  jobs
  |> string.contains(
    "export async function rekeyChat(db,env,at=new Date().toISOString(),invokeImpl=invoke,schedule=null) {\n return cron.rekey({seal:{name:'chat',kek:'KEK_A',previous:'KEK_A_PREV'},db,env,at,run,statement});\n}\n",
  )
  |> should.be_true
  jobs
  |> string.contains(
    "import { run, invoke, statement } from './runtime.mjs';\n",
  )
  |> should.be_true
  text_of(files, "src/gen/shell.mjs")
  |> string.contains(
    "listArticle(db,t,at,undefined,controller.cron),rekeyChat(db,t,at,undefined,controller.cron)",
  )
  |> should.be_true
  text_of(files, "src/gen/shell.lambda.mjs")
  |> string.contains(
    "listArticle(db,t,at,undefined,cron),rekeyChat(db,t,at,undefined,cron)",
  )
  |> should.be_true
}

/// 指し先を宣言しない app の殻は、他の仕事と同じく `(db,t)` で呼ぶ。
pub fn rekey_without_targets_test() {
  let #(code, _, files) =
    generated([
      with_rekey("chat"),
      #(
        "src/server.gleam",
        "pub const targets: List(server.Target)",
        "const unused_targets: List(server.Target)",
      ),
    ])
  code |> should.equal(0)
  let jobs = text_of(files, "src/gen/cron_runtime.mjs")
  jobs
  |> string.contains(
    "export async function rekeyChat(db,env,at=new Date().toISOString(),invokeImpl=invoke) {\n return cron.rekey(",
  )
  |> should.be_true
  text_of(files, "src/gen/shell.mjs")
  |> string.contains("listArticle(db,t),rekeyChat(db,t)")
  |> should.be_true
}

/// `Rekey` の無い app(commit した seals の fixture のまま):包み直しの SQL も `statement` の import も出ない。
pub fn without_rekey_nothing_is_added_test() {
  let #(code, _, files) = generated([])
  code |> should.equal(0)
  text_of(files, "src/gen/sql.mjs")
  |> string.contains("_rekey_")
  |> should.be_false
  let jobs = text_of(files, "src/gen/cron_runtime.mjs")
  jobs
  |> string.contains("import { run, invoke } from './runtime.mjs';\n")
  |> should.be_true
  jobs |> string.contains("cron.rekey") |> should.be_false
}

// ── 第 84 条 ──────────────────────────────────────────────────────────────────

fn clause_88(edits: List(#(String, String, String))) -> List(String) {
  let #(code, lines, _) = generated(edits)
  code |> should.equal(4)
  list.filter(lines, fn(line) { string.contains(line, "(article 84)") })
}

/// `Rekey` の `seal` が `seals` に無い・その封じが `previous` を持たない。どちらも exit 4 の第 84 条。
pub fn clause_88_test() {
  clause_88([with_rekey("room")])
  |> list.any(fn(line) {
    string.contains(
      line,
      "server.gleam: Rekey(seal: \"room\"): seals has no name \"room\" (article 84)",
    )
  })
  |> should.be_true
  clause_88([
    with_rekey("chat"),
    #("src/server.gleam", "previous: Some(\"KEK_A_PREV\"),", "previous: None,"),
  ])
  |> list.any(fn(line) {
    string.contains(
      line,
      "Rekey(seal: \"chat\"): seal chat has no previous (no key to rewrap from) (article 84)",
    )
  })
  |> should.be_true
}

// ── runtime(子の node)────────────────────────────────────────────────────────

pub fn rekey_test() {
  all_ok("rekey")
}

pub fn crash_test() {
  all_ok("crash")
}

pub fn cron_test() {
  all_ok("cron")
}

pub fn lambda_test() {
  all_ok("lambda")
}

pub fn lookup_test() {
  all_ok("lookup")
}

pub fn star_test() {
  all_ok("star")
}
