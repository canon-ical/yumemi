//// yumemi-016-c10(0.16.0 の便 C10)── アプリの間の呼びのやり直しを断る nonce の表、service binding だけを呼ぶ止め、`checks` の
//// 名の `conflict` の止め、`conflict` が続く受けの log。生成の形(nonce の表と SQL を出す app・出さない app)と第 63 条をここで、
//// 署名の v2・やり直しの断り・掃除の境・binding の判定・受けの log は `yumemi_016_c10_check.mjs`(子の node)で見る。宣言しない
//// fixture の生成物が基点と 1 字も変わらないことは便の results(`build/c10-golden-diff.txt`)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/system_nonce
import yumemi/gen/stop

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_c10_test_ffi.mjs", "c10_check")
fn c10_check() -> String

/// 主体が入口そのもの(allow は System の句だけ)の読みの Service(`yumemi_016_c9_test` と同じ)
const digest_service =
  "import yumemi/effect.{type Effect, Read}
import yumemi/step.{type Start, type Step}
import gen/allow/article as allow
import gen/root/article_digest.{type Actor, type Root, type Service, Service}
import gen/types/slug.{type Slug}
import gen/types/title.{type Title}

pub const effect: Effect = Read

pub type Args {
  Args(slug: Slug)
}

pub type Out {
  Out(title: Title, version: Int)
}

pub type Error

pub const service: Service(Args, Out, Error) = Service(
  allow: [allow.Clause(who: allow.System, at: allow.AnyPhase, owner: allow.NoOwner)],
  logic: logic,
)

pub fn logic(_by: Actor, it: Root, _args: Args) -> Step(Out, Error, Start) {
  step.done(Out(title: it.article.title, version: it.article.version))
}
"

const systems =
  "
pub const systems: List(server.System) = [
  server.System(name: \"crm_read\", methods: [server.SystemMethod(name: \"digest\", service: \"article_digest\", fields: [\"title\"])]),
]
"

/// `fixture` の写しに `edits`(道, 前, 後)を当て、`with_systems` なら入口を足して生成した (file, notes の行)
fn generated(
  fixture: String,
  with_systems: Bool,
  edits: List(#(String, String, String)),
  files: List(#(String, String)),
) -> #(List(#(String, String)), List(String)) {
  let dir = copy_app(fixture)
  case with_systems {
    True -> {
      let assert Ok(_) =
        simplifile.write(
          dir <> "/src/service/article_digest.gleam",
          digest_service,
        )
      let assert Ok(_) =
        simplifile.create_directory_all(dir <> "/db/queries/article_digest")
      let assert Ok(sql) =
        simplifile.read(dir <> "/db/queries/article_title/root.sql")
      let assert Ok(_) =
        simplifile.write(dir <> "/db/queries/article_digest/root.sql", sql)
      let assert Ok(_) = simplifile.append(dir <> "/src/server.gleam", systems)
      Nil
    }
    False -> Nil
  }
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  list.each(files, fn(file) {
    let assert Ok(_) = simplifile.write(dir <> "/" <> file.0, file.1)
  })
  let assert Ok(#(made, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(
    list.map(made, fn(file) { #(file.path, file.text) }),
    list.map(notes, stop.line),
  )
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

fn has(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

const take = "\"framework/system_nonce_take\": "

/// 署名・やり直し・掃除の境・binding・受けの log の計 29 件が全部 ok(r2 で呼ぶ先の host の 4 件を足した)
pub fn nonce_binding_and_conflict_paths_test() {
  let out = c10_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(29)
}

/// `Lambda` を宣言した app(commit した lambda_target):nonce の表の DDL と SQL の既定が出て、両方の殻の `systemHttp` が
/// `database`・`observe`・`run` を受ける
pub fn lambda_app_writes_nonce_table_test() {
  let #(files, _) = generated("gen/fixtures/lambda_target", False, [], [])
  text_of(files, "db/framework/system_nonce.sql")
  |> should.equal(system_nonce.ddl())
  let ddl = system_nonce.ddl()
  string.contains(ddl, "CONSTRAINT system_nonce_pkey PRIMARY KEY (nonce)")
  |> should.be_true
  string.contains(
    ddl,
    "CREATE INDEX IF NOT EXISTS system_nonce_at ON framework.system_nonce (at);",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/sql.mjs"),
    take
      <> "\"-- GENERATED from framework.system_nonce_take — do not edit\\nWITH swept AS (DELETE FROM framework.system_nonce WHERE at<$3::timestamptz)\\nINSERT INTO framework.system_nonce(nonce,at) VALUES($1,$2::timestamptz) ON CONFLICT DO NOTHING RETURNING 1;\\n\"",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/shell.lambda.mjs"),
    "names:[]}),database,observe,run});\n",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/shell.mjs"),
    "names:[]}),database,observe,run});\n",
  )
  |> should.be_true
}

/// `systems` だけを宣言した app(`Lambda` を外した lambda_target の写し):Workers の殻の `systemHttp` も nonce の表を引き、
/// DDL と SQL の既定が出る
pub fn systems_only_app_writes_nonce_table_test() {
  let #(files, notes) =
    generated(
      "gen/fixtures/lambda_target",
      True,
      [#("src/server.gleam", "  server.Lambda(faces: []),\n", "")],
      [],
    )
  list.filter(notes, fn(line) { string.contains(line, "(article 69)") })
  |> should.equal([])
  has(files, "src/gen/shell.lambda.mjs") |> should.be_false
  // Lambda の無い app は起床の鍵の表を出さない(nonce の表は入口から出る)
  has(files, "db/framework/cron_lease.sql") |> should.be_false
  text_of(files, "db/framework/system_nonce.sql")
  |> should.equal(system_nonce.ddl())
  string.contains(text_of(files, "src/gen/sql.mjs"), take) |> should.be_true
  string.contains(
    text_of(files, "src/gen/shell.mjs"),
    "systems:httpSystems({app:null,methods:systems,names:['crm_read']}),database,observe,run});\n",
  )
  |> should.be_true
}

/// `systems` も `Lambda` も無い app(manual_lock):nonce の表も SQL も出さない
pub fn undeclared_app_has_no_nonce_table_test() {
  let #(files, _) = generated("gen/fixtures/manual_lock", False, [], [])
  has(files, "db/framework/system_nonce.sql") |> should.be_false
  string.contains(text_of(files, "src/gen/sql.mjs"), "system_nonce")
  |> should.be_false
  string.contains(text_of(files, "src/gen/shell.mjs"), "systemHttp")
  |> should.be_false
}

/// 第 63 条:`checks` の名が `conflict`(verb の CAS の負けの符号と同じ字)。SQL を置いても止まる
pub fn checks_named_conflict_stops_test() {
  let #(_, notes) =
    generated(
      "gen/fixtures/manual_lock",
      False,
      [
        #(
          "src/server.gleam",
          "checks: [\"note_gone\"]",
          "checks: [\"conflict\"]",
        ),
      ],
      [
        #(
          "db/queries/note_edit/conflict.sql",
          "SELECT true FROM app.note n WHERE n.id=$1::uuid;\n",
        ),
      ],
    )
  list.filter(notes, fn(line) { string.contains(line, "(article 63)") })
  |> should.equal([
    "[exit 4 contradiction] server.gleam: verbs ManualVerb(service: \"note_edit\", name: \"hold\"): the checks name \"conflict\" cannot be used (it is the code of a lost CAS of the verb, so a failed check is not counted as a business failure and is retried forever) (article 63) — use another name",
  ])
}

/// 第 63 条:`conflict` に似た名(`conflicted`)は止めない
pub fn checks_named_like_conflict_passes_test() {
  let #(_, notes) =
    generated(
      "gen/fixtures/manual_lock",
      False,
      [
        #(
          "src/server.gleam",
          "checks: [\"note_gone\"]",
          "checks: [\"conflicted\"]",
        ),
      ],
      [
        #(
          "db/queries/note_edit/conflicted.sql",
          "SELECT true FROM app.note n WHERE n.id=$1::uuid;\n",
        ),
      ],
    )
  list.filter(notes, fn(line) { string.contains(line, "(article 63)") })
  |> should.equal([])
}
