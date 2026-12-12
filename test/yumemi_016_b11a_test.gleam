//// yumemi-016-b11a(0.16.0 の便 B11a)── 媒体の置き場と認可(`blobs`・`BlobAccess(kind, service, fields)`)、Lambda の S3 の口と
//// presign。生成器は fixture `gen/fixtures/blobs`(lambda_target に `blobs` と読みの Service `article_media` を足した app)の写しで
//// 回し、置き場(S3 の偽の HTTP・R2 の偽の binding)・両方の指し先の Target・媒体の読みの認可・記録と付いた印・掃除は子の node の
//// `yumemi_016_b11a_check.mjs` が回す。presign と S3 の署名の値は `yumemi_aws_test` が botocore の値で縛る。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/blobs"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b11a_test_ffi.mjs", "check")
fn check(which: String) -> String

/// `from` の写しに `edits` を当てて生成する。(停止コード, 診断の文, 書いた file の (道, 字))。
fn generated(
  from: String,
  edits: List(#(String, String, String)),
) -> #(Int, List(String), List(#(String, String))) {
  let dir = copy_app(from)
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

fn has(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

fn clause_73(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) { string.contains(line, "(article 73)") })
}

/// 子の node の出力が 1 件以上の ok を持ち、NG を持たない。
fn all_ok(which: String) {
  let text = check(which)
  #(which, string.contains(text, "ok ")) |> should.equal(#(which, True))
  string.split(text, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
}

// ── 生成 ──────────────────────────────────────────────────────────────────────

/// `blobs` を宣言した app:待ちの行(B11a)で止まらず(★ が `env.MEDIA` に触れる警告だけ)、`http_runtime.mjs` に宣言の表、
/// 記録の表の DDL と SQL の既定 3 つ、env の表に置き場の名・endpoint・region・鍵。
pub fn blobs_are_generated_test() {
  let #(code, lines, files) = generated(fixture, [])
  code |> should.equal(0)
  list.filter(lines, fn(line) { string.contains(line, "B11a") })
  |> should.equal([])
  let http = text_of(files, "src/gen/http_runtime.mjs")
  string.contains(
    http,
    "const blobs={store:'MEDIA',recordParty:true,orphanHours:24,detach:true,access:[{kind:'article',service:'article_media',fields:['images']}]};\n",
  )
  |> should.be_true
  string.contains(http, ",blobs});\n") |> should.be_true
  let sql = text_of(files, "src/gen/sql.mjs")
  // 付いた印は書きの transaction の中の 1 文(B11a r2):FOR UPDATE で引き、全部の key が満たさなければ blob_not_found。
  // record_party は同じ party の付いた key も通し、期限は付いていない key だけ・付いた時刻は最初のまま(B11a r3)
  string.contains(
    sql,
    "WITH held AS (SELECT key FROM framework.blob WHERE key=ANY($1::text[]) AND party=$4::text AND (attached_at IS NOT NULL OR created_at>$3::timestamptz) FOR UPDATE), attached AS (UPDATE framework.blob SET attached_at=COALESCE(attached_at,$2::timestamptz) WHERE key IN (SELECT key FROM held) RETURNING key)\\nSELECT framework.require_rows(CASE WHEN count(*)=cardinality($1::text[]) THEN 1 ELSE 0 END,'blob_not_found') FROM attached;\\n",
  )
  |> should.be_true
  string.contains(
    sql,
    "INSERT INTO framework.blob(key,party,created_at) VALUES($1,$2,$3::timestamptz);\\n",
  )
  |> should.be_true
  // fixture の Tag は `Blob` の欄を持つ(B11b)ので、掃除は生きた参照の在る key を消さない(述語は `yumemi_016_b11b_test`)
  string.contains(
    sql,
    "DELETE FROM framework.blob WHERE key IN (SELECT key FROM framework.blob b WHERE attached_at IS NULL AND created_at<$1::timestamptz AND NOT (",
  )
  |> should.be_true
  let ddl = text_of(files, "db/framework/blob.sql")
  string.contains(ddl, "CONSTRAINT blob_pkey PRIMARY KEY (key)")
  |> should.be_true
  string.contains(
    ddl,
    "CREATE INDEX IF NOT EXISTS blob_unattached ON framework.blob (created_at) WHERE attached_at IS NULL;",
  )
  |> should.be_true
  let targets = text_of(files, "src/gen/targets.json")
  [
    "\"MEDIA\"", "\"MEDIA_ENDPOINT\"", "\"MEDIA_REGION\"",
    "\"MEDIA_ACCESS_KEY_ID\"", "\"MEDIA_SECRET_ACCESS_KEY\"",
  ]
  |> list.filter(fn(name) { !string.contains(targets, "\"name\": " <> name) })
  |> should.equal([])
}

/// `record_party: False` の app は付いた印の 1 文に party の条件を持たない(在る・付いていない・時間の内は見る)。付いた key は
/// 持ち主を確かめられないので断ったまま(B11a r3)── 1 文は r2 と同じ字。
pub fn without_record_party_attach_has_no_party_test() {
  let #(code, _, files) =
    generated(fixture, [
      #("src/server.gleam", "record_party: True", "record_party: False"),
    ])
  code |> should.equal(0)
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(
    sql,
    "WHERE key=ANY($1::text[]) AND attached_at IS NULL AND created_at>$3::timestamptz FOR UPDATE)",
  )
  |> should.be_true
  string.contains(sql, "AND party=$4::text") |> should.be_false
  string.contains(
    sql,
    "WITH held AS (SELECT key FROM framework.blob WHERE key=ANY($1::text[]) AND attached_at IS NULL AND created_at>$3::timestamptz FOR UPDATE), attached AS (UPDATE framework.blob SET attached_at=$2::timestamptz WHERE key IN (SELECT key FROM held) RETURNING key)\\n",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/http_runtime.mjs"),
    "const blobs={store:'MEDIA',recordParty:false,",
  )
  |> should.be_true
}

/// commit した fixture の生成物は、生成し直した字と 1 字も違わない。
pub fn regenerated_fixture_matches_test() {
  list.each(
    [
      "src/gen/http_runtime.mjs", "src/gen/sql.mjs", "src/gen/shell.mjs",
      "src/gen/shell.lambda.mjs", "src/gen/targets.json",
      "db/framework/blob.sql",
    ],
    fn(path) {
      let #(_, _, files) = generated(fixture, [])
      let assert Ok(committed) = simplifile.read(fixture <> "/" <> path)
      #(path, text_of(files, path)) |> should.equal(#(path, committed))
    },
  )
}

/// 宣言しない app(lambda_target):記録の表・SQL・宣言の表・env の行のどれも無く、生成物は commit した字と同じ。
pub fn undeclared_app_has_no_blobs_test() {
  let dir = "gen/fixtures/lambda_target"
  let #(_, _, files) = generated(dir, [])
  has(files, "db/framework/blob.sql") |> should.be_false
  string.contains(text_of(files, "src/gen/sql.mjs"), "framework.blob")
  |> should.be_false
  string.contains(text_of(files, "src/gen/http_runtime.mjs"), "blobs")
  |> should.be_false
  string.contains(text_of(files, "src/gen/targets.json"), "MEDIA")
  |> should.be_false
  list.each(
    [
      "src/gen/http_runtime.mjs", "src/gen/sql.mjs", "src/gen/shell.mjs",
      "src/gen/shell.lambda.mjs", "src/gen/targets.json",
    ],
    fn(path) {
      let assert Ok(committed) = simplifile.read(dir <> "/" <> path)
      #(path, text_of(files, path)) |> should.equal(#(path, committed))
    },
  )
}

// ── 第 73 条 ──────────────────────────────────────────────────────────────────

const access =
  "    server.BlobAccess(kind: \"article\", service: \"article_media\", fields: [\n      \"images\",\n    ]),"

fn with_access(rows: String) -> List(String) {
  let #(code, lines, _) =
    generated(fixture, [#("src/server.gleam", access, rows)])
  code |> should.equal(4)
  clause_73(lines)
}

/// 種類の名・重なり・Service の有無と効き・欄の有無と重なり・時間。どれも exit 4 の第 73 条。
pub fn clause_73_test() {
  with_access(
    "server.BlobAccess(kind: \"Article\", service: \"article_media\", fields: [\"images\"]),",
  )
  |> should.equal([
    "[exit 4 contradiction] server.gleam: blobs: access \"Article\": kind is not [a-z][a-z0-9_]* (article 73)",
  ])
  with_access(
    "server.BlobAccess(kind: \"a\", service: \"article_media\", fields: [\"images\"]), server.BlobAccess(kind: \"a\", service: \"article_media\", fields: [\"images\"]),",
  )
  |> should.equal([
    "[exit 4 contradiction] server.gleam: blobs: access \"a\": kind appears more than once (article 73)",
  ])
  with_access(
    "server.BlobAccess(kind: \"a\", service: \"nope\", fields: [\"images\"]),",
  )
  |> should.equal([
    "[exit 4 contradiction] server.gleam: blobs: access \"a\": Service nope does not exist (article 73)",
  ])
  with_access(
    "server.BlobAccess(kind: \"a\", service: \"article_blob_save\", fields: [\"saved\"]),",
  )
  |> should.equal([
    "[exit 4 contradiction] server.gleam: blobs: access \"a\": Service article_blob_save is not a read Service (article 73)",
    "[exit 4 contradiction] server.gleam: blobs: access \"a\": the type of field saved is not Blob, List(Blob) or Option(Blob) (the Out of Service article_blob_save) (article 73)",
  ])
  with_access(
    "server.BlobAccess(kind: \"a\", service: \"article_media\", fields: [\"images\", \"photos\", \"images\"]),",
  )
  |> should.equal([
    "[exit 4 contradiction] server.gleam: blobs: access \"a\": field images appears more than once (article 73)",
    "[exit 4 contradiction] server.gleam: blobs: access \"a\": field photos is not in the Out of Service article_media (article 73)",
  ])
  with_access(
    "server.BlobAccess(kind: \"a\", service: \"article_media\", fields: []),",
  )
  |> should.equal([
    "[exit 4 contradiction] server.gleam: blobs: access \"a\": fields is empty (article 73)",
  ])
  // 欄の型(B11a r2 ── ゲート 2 の P1-5):字の欄は key の照らしにならない
  with_access(
    "server.BlobAccess(kind: \"a\", service: \"article_media\", fields: [\"images\", \"slug\"]),",
  )
  |> should.equal([
    "[exit 4 contradiction] server.gleam: blobs: access \"a\": the type of field slug is not Blob, List(Blob) or Option(Blob) (the Out of Service article_media) (article 73)",
  ])
  let #(code, lines, _) =
    generated(fixture, [
      #("src/server.gleam", "orphan_hours: 24", "orphan_hours: 0"),
    ])
  #(code, clause_73(lines))
  |> should.equal(
    #(4, [
      "[exit 4 contradiction] server.gleam: blobs: orphan_hours is less than 1 (unattached media are kept at least 1 hour before deletion) (article 73)",
    ]),
  )
}

/// 媒体の口は入口の口の Service を引くので、口を持たない(`Internal`)・allow が System だけの Service は止まる(B11a r3 ──
/// ゲート 2 の 2 回目の P2-1)
pub fn clause_73_routes_test() {
  let #(code, lines, _) =
    generated(fixture, [
      #(
        "src/server.gleam",
        "pub const attached: List(server.Attached) = [",
        "pub const routes: List(server.Route) = [server.Internal(service: \"article_media\")]\n\npub const attached: List(server.Attached) = [",
      ),
    ])
  #(code, clause_73(lines))
  |> should.equal(
    #(4, [
      "[exit 4 contradiction] server.gleam: blobs: access \"article\": Service article_media has no route on any entry (the media endpoint looks the Service up among the entries' routes) (article 73)",
    ]),
  )
  let #(code, lines, _) =
    generated(fixture, [
      #(
        "src/service/article_media.gleam",
        "who: allow.Anyone,\n      at: allow.Only([article.Published]),",
        "who: allow.System,\n      at: allow.AnyPhase,",
      ),
    ])
  #(code, clause_73(lines))
  |> should.equal(
    #(4, [
      "[exit 4 contradiction] server.gleam: blobs: access \"article\": the allow of Service article_media is System only (the media endpoint calls it as the viewer) (article 73)",
    ]),
  )
}

/// 欄の型は `Blob`・`List(Blob)`・`Option(Blob)` が通り(module を書いた形も)、`List(List(Blob))`・`Option(String)` は止まる。
pub fn clause_73_field_types_test() {
  let out = "  Out(slug: Slug, images: List(Blob))"
  let wide =
    "  Out(slug: Slug, images: List(Blob), cover: option.Option(Blob), hero: blob.Blob, nested: List(List(Blob)), caption: Option(String))"
  let imports = "import yumemi/blob.{type Blob}"
  let wider =
    "import yumemi/blob.{type Blob}\nimport yumemi/blob\nimport gleam/option.{type Option}"
  let #(code, lines, _) =
    generated(fixture, [
      #("src/service/article_media.gleam", out, wide),
      #("src/service/article_media.gleam", imports, wider),
      #(
        "src/server.gleam",
        access,
        "server.BlobAccess(kind: \"a\", service: \"article_media\", fields: [\"images\", \"cover\", \"hero\", \"nested\", \"caption\"]),",
      ),
    ])
  #(code, clause_73(lines))
  |> should.equal(
    #(4, [
      "[exit 4 contradiction] server.gleam: blobs: access \"a\": the type of field nested is not Blob, List(Blob) or Option(Blob) (the Out of Service article_media) (article 73)",
      "[exit 4 contradiction] server.gleam: blobs: access \"a\": the type of field caption is not Blob, List(Blob) or Option(Blob) (the Out of Service article_media) (article 73)",
    ]),
  )
}

// ── runtime(子の node)────────────────────────────────────────────────────────

pub fn s3_store_test() {
  all_ok("s3")
}

pub fn r2_store_test() {
  all_ok("r2")
}

pub fn both_targets_test() {
  all_ok("targets")
}

pub fn authorized_read_test() {
  all_ok("read")
}

/// 媒体の口は Service を直に呼ぶときと同じ門(申告・相・入口・★ の judge・allow・天井)を通る(B11a r2 ── ゲート 2 の P0-1)
pub fn media_read_gates_test() {
  all_ok("gates")
}

pub fn record_and_attach_test() {
  all_ok("record")
}

pub fn sweep_test() {
  all_ok("sweep")
}
