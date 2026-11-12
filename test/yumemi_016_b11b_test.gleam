//// yumemi-016-b11b(0.16.0 の便 B11b)── 大きな上げ(multipart・presign)、presign の PUT の記録、外れた媒体の掃除。生成器は
//// fixture `gen/fixtures/blobs`(B11b で Tag に `Blob`・`List(Blob)`・`Option(Blob)` の欄を足した)の写しで回し、置き場(S3 の
//// 偽の HTTP・R2 の偽の binding)の multipart・部分の口・presign の PUT・掃除の順は子の node の `yumemi_016_b11b_check.mjs` が
//// 回す。生成の掃除の文を本物の PostgreSQL で流す `sweep_pg` は手で回す(PG が要る)。部分の URL の値は `yumemi_aws_test` が
//// botocore の値で縛る。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/blobs"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b11b_test_ffi.mjs", "check")
fn check(which: String) -> String

/// `from` の写しに `edits` を当てて生成する。(停止コード, 書いた file の (道, 字))。
fn generated(
  from: String,
  edits: List(#(String, String, String)),
) -> #(Int, List(#(String, String))) {
  let dir = copy_app(from)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  let assert Ok(#(files, found)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(stop.worst(found), list.map(files, fn(file) { #(file.path, file.text) }))
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  case list.find(files, fn(file) { file.0 == path }) {
    Ok(file) -> file.1
    Error(_) -> ""
  }
}

/// 子の node の出力が `count` 件の ok で、NG を持たない。
fn all_ok(which: String, count: Int) {
  let lines = string.split(check(which), "\n")
  list.filter(lines, fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  #(which, list.length(lines)) |> should.equal(#(which, count))
}

const live =
  "EXISTS(SELECT 1 FROM app.tag t WHERE t.\\\"icon\\\"=b.key) OR EXISTS(SELECT 1 FROM app.tag t WHERE t.\\\"gallery\\\" @> jsonb_build_array(b.key)) OR EXISTS(SELECT 1 FROM app.tag t WHERE t.\\\"thumb\\\"=b.key)"

const tag_fields =
  "  Tag(name: TagName, icon: Blob, gallery: List(Blob), thumb: Option(Blob))"

// ── 生成 ──────────────────────────────────────────────────────────────────────

/// Entity の `Blob`(text の列は `=`)・`List(Blob)`(jsonb の配列は `@>`)・`Option(Blob)` の欄から生きた参照の述語を組み、
/// 外れた印を戻す文と、掃除の「参照の無い」に使う。宣言の表は `detach:true`。終え・やめの行の引き(`blob_pending`)も出る。
pub fn live_references_come_from_entity_blob_fields_test() {
  let #(code, files) = generated(fixture, [])
  code |> should.equal(0)
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(
    sql,
    "UPDATE framework.blob SET attached_at=NULL, created_at=$1::timestamptz WHERE key IN (SELECT key FROM framework.blob b WHERE attached_at IS NOT NULL AND NOT ("
      <> live
      <> ") ORDER BY attached_at LIMIT $2::int FOR UPDATE SKIP LOCKED) RETURNING key;\\n",
  )
  |> should.be_true
  string.contains(
    sql,
    "DELETE FROM framework.blob WHERE key IN (SELECT key FROM framework.blob b WHERE attached_at IS NULL AND created_at<$1::timestamptz AND NOT ("
      <> live
      <> ") ORDER BY created_at LIMIT $2::int) AND attached_at IS NULL RETURNING key;\\n",
  )
  |> should.be_true
  string.contains(
    sql,
    "SELECT key FROM framework.blob WHERE key=$1 AND attached_at IS NULL AND created_at>$2::timestamptz AND party=$3::text;\\n",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/http_runtime.mjs"),
    "orphanHours:24,detach:true,access:[",
  )
  |> should.be_true
}

/// `Blob` の欄の無い app は述語も戻しの文も出さず、掃除の文は B11a の字のまま(Entity の外の ★ の表の参照を消さない)。
pub fn without_entity_blob_fields_the_sweep_is_unchanged_test() {
  let #(code, files) =
    generated(fixture, [
      #("src/entity/tag.gleam", tag_fields, "  Tag(name: TagName)"),
      #(
        "src/entity/tag.gleam",
        "import gleam/option.{type Option}\nimport yumemi/blob.{type Blob}\n",
        "",
      ),
    ])
  code |> should.equal(0)
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(sql, "framework/blob_detach") |> should.be_false
  string.contains(
    sql,
    "DELETE FROM framework.blob WHERE key IN (SELECT key FROM framework.blob WHERE attached_at IS NULL AND created_at<$1::timestamptz ORDER BY created_at LIMIT $2::int) AND attached_at IS NULL RETURNING key;\\n",
  )
  |> should.be_true
  let http = text_of(files, "src/gen/http_runtime.mjs")
  string.contains(http, "detach") |> should.be_false
  string.contains(
    http,
    "const blobs={store:'MEDIA',recordParty:true,orphanHours:24,access:[",
  )
  |> should.be_true
}

/// `record_party: False` の終え・やめの行の引きは party を見ない。
pub fn without_record_party_pending_has_no_party_test() {
  let #(code, files) =
    generated(fixture, [
      #("src/server.gleam", "record_party: True", "record_party: False"),
    ])
  code |> should.equal(0)
  string.contains(
    text_of(files, "src/gen/sql.mjs"),
    "SELECT key FROM framework.blob WHERE key=$1 AND attached_at IS NULL AND created_at>$2::timestamptz;\\n",
  )
  |> should.be_true
}

// ── runtime(子の node)────────────────────────────────────────────────────────

/// Lambda(S3):部分は presign の URL へ直に、大きさ・key・番号を替えると通らない、終え・やめは自分の付いていない行だけ
pub fn s3_multipart_test() {
  all_ok("s3", 15)
}

/// Workers(R2):部分は入口の口へ札で、札の大きさちょうどだけ、改ざん・期限切れ・別の大きさは断る
pub fn r2_multipart_test() {
  all_ok("r2", 9)
}

/// presign の PUT は key を作って記録してから URL を返し、別の key・大きさ・型では通らない(B11a のゲート 2 の P1-3)
pub fn presign_put_records_its_key_test() {
  all_ok("presign", 7)
}

pub fn sweep_detaches_before_delete_test() {
  all_ok("sweep", 2)
}
