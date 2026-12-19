//// yumemi-020-d1(0.20.0 の便 D1)── DB の口の宣言(`server.database`)と普通の Postgres の口(`yumemi/server/postgres.mjs`)。
//// 生成器は fixture `gen/fixtures/notes`(`src/server.gleam` に宣言の無い app)と `gen/fixtures/lambda_target` の写しに宣言を
//// 足して回す。口は子の node の `yumemi_020_d1_check.mjs` が、母艦の PostgreSQL と workerd(Hyperdrive の binding)で回す。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_020_d1_test_ffi.mjs", "d1_check")
fn d1_check() -> String

const notes_head =
  "// ★ src/server.gleam ── back の宣言(yumemi/server)。この app は Service だけで足り、上書きする口は無い。"

const lambda_head = "pub const targets: List(server.Target) = ["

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

fn declared(value: String) -> List(#(String, String, String)) {
  [
    #(
      "src/server.gleam",
      notes_head,
      notes_head
        <> "\nimport yumemi/server\n\npub const database: server.Database = "
        <> value
        <> "\n",
    ),
  ]
}

fn article_91(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) { string.contains(line, "(article 91)") })
}

/// `Postgres(env)` を宣言した app:止まらず、殻は `postgres.mjs` の `postgres(env)` で `database` を作り、`driver.mjs` を
/// import しない(`@neondatabase/serverless` が束に入らない)。殻の他の行は宣言の無い app と同じ。
pub fn postgres_shell_test() {
  let #(code, lines, files) =
    generated(
      "gen/fixtures/notes",
      declared("server.Postgres(env: \"HYPERDRIVE\")"),
    )
  #(code, lines) |> should.equal(#(0, []))
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(
    shell,
    "/server/postgres.mjs';\nconst database=postgres(\"HYPERDRIVE\");\n",
  )
  |> should.be_true
  string.contains(shell, "driver.mjs") |> should.be_false
  let #(_, _, plain) = generated("gen/fixtures/notes", [])
  let neon = text_of(plain, "src/gen/shell.mjs")
  string.contains(neon, "import { database } from '") |> should.be_true
  string.contains(neon, "/server/driver.mjs';\n") |> should.be_true
  // 違いは import の 1 行だけ(頭の入力の hash の行は宣言で変わる)
  let rest = fn(text) {
    string.split(text, "\n")
    |> list.filter(fn(line) {
      !string.contains(line, "driver.mjs")
      && !string.contains(line, "postgres")
      && !string.contains(line, "sha256:")
    })
  }
  rest(shell) |> should.equal(rest(neon))
}

/// `NeonHttp` を書いた app は宣言の無い app と同じ殻。
pub fn neon_http_is_the_default_test() {
  let #(code, lines, files) =
    generated("gen/fixtures/notes", declared("server.NeonHttp"))
  #(code, lines) |> should.equal(#(0, []))
  let #(_, _, plain) = generated("gen/fixtures/notes", [])
  let strip = fn(text) {
    string.split(text, "\n")
    |> list.filter(fn(line) { !string.contains(line, "sha256:") })
  }
  strip(text_of(files, "src/gen/shell.mjs"))
  |> should.equal(strip(text_of(plain, "src/gen/shell.mjs")))
}

/// 第 91 条:env の名の形(exit 4、英語の 1 行で直し方まで)。
pub fn env_name_is_stopped_test() {
  let #(code, lines, _) =
    generated(
      "gen/fixtures/notes",
      declared("server.Postgres(env: \"hyperdrive\")"),
    )
  code |> should.equal(4)
  article_91(lines)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: the env name hyperdrive of database Postgres(env:) is not [A-Z][A-Z0-9_]* (article 91) — rewrite it to the name of the Hyperdrive binding or the connection string secret, with upper-case letters, digits and _ (for example HYPERDRIVE)",
  ])
}

/// 第 91 条:`Lambda` の指し先と `Postgres` は Lambda の配線(次の便)まで止める。`NeonHttp` は止めない。
pub fn lambda_with_postgres_is_stopped_test() {
  let edits = fn(value) {
    [
      #(
        "src/server.gleam",
        lambda_head,
        "pub const database: server.Database = "
          <> value
          <> "\n\n"
          <> lambda_head,
      ),
    ]
  }
  let #(code, lines, _) =
    generated(
      "gen/fixtures/lambda_target",
      edits("server.Postgres(env: \"DATABASE\")"),
    )
  code |> should.equal(4)
  article_91(lines)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: database Postgres(env: \"DATABASE\") is not wired for the Lambda target in this yumemi (article 91) — remove Lambda from targets, or keep Lambda and delete the database const (Neon HTTP) until a later yumemi wires Postgres on Lambda",
  ])
  let #(neon_code, neon_lines, _) =
    generated("gen/fixtures/lambda_target", edits("server.NeonHttp"))
  #(neon_code, article_91(neon_lines)) |> should.equal(#(0, []))
}

/// 読めない宣言は exit 4 で、直し方まで言う(reader の止め ── 生成しない)。
pub fn unreadable_database_is_stopped_test() {
  let dir = copy_app("gen/fixtures/notes")
  list.each(declared("server.Postgres(env: 1)"), fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  let result = yumemi_gen.generate(dir)
  remove_app(dir)
  let assert Error(note) = result
  #(stop.code(note.class), stop.line(note))
  |> should.equal(#(
    4,
    "[exit 4 contradiction] server: database: env is not a String literal — write database as server.Postgres(env: \"HYPERDRIVE\") with the env name that holds the connection, or server.NeonHttp (deleting the const is the same as NeonHttp)",
  ))
}

/// 口の通し:行の形と穴、transaction、失敗の見分け、読みのやり直しと時間切れ、workerd の上の Hyperdrive の binding(計 38 件)。
pub fn postgres_connector_test() {
  let out = d1_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(38)
}
