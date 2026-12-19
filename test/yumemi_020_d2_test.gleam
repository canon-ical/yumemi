//// yumemi-020-d2(0.20.0 の便 D2)── `database: Postgres(env)` を `Lambda` と一緒に宣言した app。生成器は fixture
//// `gen/fixtures/lambda_target`([Workers, Lambda])と `gen/fixtures/notes`(`targets` の無い app)の写しに宣言を足して回す。
//// 接続を持ち越す口(`postgres.mjs` の `postgresPool`)は、子の node の `yumemi_020_d2_check.mjs` が母艦の PostgreSQL と
//// Lambda の殻(`target/lambda.mjs` の `lambda(lambdaApp(..))`)で回す。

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

@external(javascript, "./yumemi_020_d2_test_ffi.mjs", "d2_check")
fn d2_check() -> String

@external(javascript, "./yumemi_020_d2_test_ffi.mjs", "d2r2_check")
fn d2r2_check() -> String

@external(javascript, "./yumemi_020_d2_test_ffi.mjs", "env_names")
fn env_names(targets_json: String) -> List(String)

@external(javascript, "./yumemi_020_d2_test_ffi.mjs", "env_row")
fn env_row(targets_json: String, name: String) -> String

const lambda_head = "pub const targets: List(server.Target) = ["

const both = "server.Workers,\n  server.Lambda(faces: []),\n]"

const notes_head =
  "// ★ src/server.gleam ── back の宣言(yumemi/server)。この app は Service だけで足り、上書きする口は無い。"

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

/// lambda_target の写しに `database` の宣言を足す(`targets` は [Workers, Lambda] のまま)
fn lambda_declared(value: String) -> List(#(String, String, String)) {
  [
    #(
      "src/server.gleam",
      lambda_head,
      "pub const database: server.Database = " <> value <> "\n\n" <> lambda_head,
    ),
  ]
}

/// notes の写しに `database` の宣言を足す(`targets` の無い app ── [Workers])
fn notes_declared(value: String) -> List(#(String, String, String)) {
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

/// 警告(exit 0)の外の診断
fn stopped(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) { !string.starts_with(line, "[exit 0 ") })
}

fn article_91(lines: List(String)) -> List(String) {
  list.filter(lines, fn(line) { string.contains(line, "(article 91)") })
}

/// `Postgres(env)` と `[Workers, Lambda]`:止まらない。同じ宣言 1 つで、Workers の殻は `postgres(env)`(文ごと、Hyperdrive の
/// binding か字)、Lambda の殻は `postgresPool(env)`(実行環境の中で持ち越す、env の字)。どちらの殻も `driver.mjs` を import
/// しない。Lambda の殻の他の行は宣言の無い app と同じ。
pub fn lambda_with_postgres_test() {
  let #(code, lines, files) =
    generated(
      "gen/fixtures/lambda_target",
      lambda_declared("server.Postgres(env: \"DATABASE_URL\")"),
    )
  // fixture の ★ が Workers の部品に触れる警告(exit 0)は宣言に依らず出る
  #(code, stopped(lines)) |> should.equal(#(0, []))
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(
    lambda,
    "/server/postgres.mjs';\nconst database=postgresPool(\"DATABASE_URL\");\n",
  )
  |> should.be_true
  string.contains(lambda, "driver.mjs") |> should.be_false
  let workers = text_of(files, "src/gen/shell.mjs")
  string.contains(
    workers,
    "/server/postgres.mjs';\nconst database=postgres(\"DATABASE_URL\");\n",
  )
  |> should.be_true
  string.contains(workers, "driver.mjs") |> should.be_false
  // 違いは import の 1 行と const の 1 行だけ(頭の hash の行、版の印・statics の hash は宣言で変わる)
  let #(_, _, plain) = generated("gen/fixtures/lambda_target", [])
  let rest = fn(text) {
    string.split(text, "\n")
    |> list.filter(fn(line) {
      !string.contains(line, "driver.mjs")
      && !string.contains(line, "postgres")
      && !string.contains(line, "sha256:")
    })
  }
  rest(lambda) |> should.equal(rest(text_of(plain, "src/gen/shell.lambda.mjs")))
}

/// `targets.json` の env の表:宣言した名の行(字、app、秘密が平文で載る注記)を足し、Neon の口だけが読む `DATABASE_URL`・
/// `DLEAM_SQL_ENDPOINT` の行を落とす。`DATABASE_READ_TIMEOUT_MS` は残す(`postgres.mjs` も読む)。
pub fn targets_json_env_rows_test() {
  let #(code, _, files) =
    generated(
      "gen/fixtures/lambda_target",
      lambda_declared("server.Postgres(env: \"SUPABASE_DB_URL\")"),
    )
  code |> should.equal(0)
  let json = text_of(files, "src/gen/targets.json")
  let names = env_names(json)
  list.contains(names, "SUPABASE_DB_URL") |> should.be_true
  list.contains(names, "DATABASE_URL") |> should.be_false
  list.contains(names, "DLEAM_SQL_ENDPOINT") |> should.be_false
  list.contains(names, "DATABASE_READ_TIMEOUT_MS") |> should.be_true
  env_row(json, "SUPABASE_DB_URL")
  |> should.equal(
    "{\"name\":\"SUPABASE_DB_URL\",\"kind\":\"vars\",\"by\":\"app\",\"source\":\"the Postgres connection string of database Postgres(env:) (postgres.mjs reads it and keeps its connections within the execution environment; without it every request fails)\",\"note\":\"the connection string holds the password and sits in the Lambda env in the clear (moving it to Secrets Manager is later work)\"}",
  )
  // 名に DATABASE_URL を選んだら、その名は宣言の行(framework の Neon の行は出ない)。名の並びは 1 回ずつ
  let #(_, _, same) =
    generated(
      "gen/fixtures/lambda_target",
      lambda_declared("server.Postgres(env: \"DATABASE_URL\")"),
    )
  let same_json = text_of(same, "src/gen/targets.json")
  env_names(same_json)
  |> list.filter(fn(name) { name == "DATABASE_URL" })
  |> should.equal(["DATABASE_URL"])
  string.contains(env_row(same_json, "DATABASE_URL"), "\"by\":\"app\"")
  |> should.be_true
  list.contains(env_names(same_json), "DLEAM_SQL_ENDPOINT") |> should.be_false
  // 宣言の無い app の表は今のまま(Neon の行が在る)
  let #(_, _, plain) = generated("gen/fixtures/lambda_target", [])
  let plain_names = env_names(text_of(plain, "src/gen/targets.json"))
  list.contains(plain_names, "DATABASE_URL") |> should.be_true
  list.contains(plain_names, "DLEAM_SQL_ENDPOINT") |> should.be_true
}

/// `[Lambda]` だけの app も同じ宣言で通る。
pub fn lambda_only_test() {
  let edits =
    list.append(lambda_declared("server.Postgres(env: \"DATABASE_URL\")"), [
      #("src/server.gleam", both, "server.Lambda(faces: []),\n]"),
    ])
  let #(code, lines, files) = generated("gen/fixtures/lambda_target", edits)
  #(code, stopped(lines)) |> should.equal(#(0, []))
  string.contains(
    text_of(files, "src/gen/shell.lambda.mjs"),
    "const database=postgresPool(\"DATABASE_URL\");",
  )
  |> should.be_true
}

/// 第 91 条:名が framework の読む名・予約の頭と重なれば exit 4 と英語の 1 行。`DATABASE_URL` は止めない。
pub fn framework_names_are_stopped_test() {
  let framework = fn(name) {
    "[exit 4 contradiction] server.gleam: the env name "
    <> name
    <> " of database Postgres(env:) is a name the framework reads or reserves (SECRET_HMAC, OUTBOX, ASSETS and the rest, or a name starting with YUMEMI_, AWS_ or LAMBDA_) (article 91) — rename it (DATABASE_URL may be used)"
  }
  list.each(
    ["SECRET_HMAC", "ASSETS", "OUTBOX", "DLEAM_SQL_ENDPOINT", "YUMEMI_DB"],
    fn(name) {
      let #(code, lines, _) =
        generated(
          "gen/fixtures/notes",
          notes_declared("server.Postgres(env: \"" <> name <> "\")"),
        )
      #(code, article_91(lines)) |> should.equal(#(4, [framework(name)]))
    },
  )
  let #(code, lines, _) =
    generated(
      "gen/fixtures/lambda_target",
      lambda_declared("server.Postgres(env: \"AWS_DB\")"),
    )
  #(code, article_91(lines)) |> should.equal(#(4, [framework("AWS_DB")]))
  let #(allowed, allowed_lines, _) =
    generated(
      "gen/fixtures/notes",
      notes_declared("server.Postgres(env: \"DATABASE_URL\")"),
    )
  #(allowed, allowed_lines) |> should.equal(#(0, []))
}

/// 第 91 条:`Lambda` を宣言した app で Lambda が定義する名(`PATH`・`TZ` ほか)は止める。`Lambda` の無い app は止めない。
pub fn lambda_defined_names_are_stopped_test() {
  let #(code, lines, _) =
    generated(
      "gen/fixtures/lambda_target",
      lambda_declared("server.Postgres(env: \"TZ\")"),
    )
  code |> should.equal(4)
  article_91(lines)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: the env name TZ of database Postgres(env:) collides with a name Lambda defines (_HANDLER, _X_AMZN_TRACE_ID, LAMBDA_TASK_ROOT, LAMBDA_RUNTIME_DIR, LANG, PATH, LD_LIBRARY_PATH, NODE_PATH, NODE_OPTIONS, PYTHONPATH, GEM_PATH, TZ) (article 91) — rename it (on Lambda its value cannot be set, or the runtime's value replaces it)",
  ])
  let #(workers, workers_lines, _) =
    generated(
      "gen/fixtures/notes",
      notes_declared("server.Postgres(env: \"TZ\")"),
    )
  #(workers, workers_lines) |> should.equal(#(0, []))
}

/// 第 91 条:app の他の宣言が読む名(入口の `<ENTRY>_HOST` ほか)と重なれば止める。
pub fn declared_names_are_stopped_test() {
  let #(code, lines, _) =
    generated(
      "gen/fixtures/lambda_target",
      lambda_declared("server.Postgres(env: \"PUBLIC_HOST\")"),
    )
  code |> should.equal(4)
  article_91(lines)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: the env name PUBLIC_HOST of database Postgres(env:) is also the env or binding name of the host of the entry public (the entry name in upper case + _HOST) (article 91) — rename one of them",
  ])
}

/// 接続を持ち越す口の通し:凍って起きる形(使っていない間に切れた接続)の書き・読み、失敗の後の接続、`t.after`・SQS・
/// Scheduler・WebSocket・`count`・`sockets`・health、handler が返ること、束。
pub fn postgres_pool_test() {
  let out = d2_check()
  let lines = string.split(out, "\n")
  lines
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  list.length(lines) |> should.equal(39)
}

/// r2(D3 の実機の穴):Hyperdrive の binding の読みだけに使わない CTE の `random()` の呼び出しが載り、字の接続文字列と Lambda は
/// 替えない。替えた文が PostgreSQL で同じ行・列を返し、生成の fixture の文が替えた後も parse できる。つないだ後の 28P01・28000・
/// 3D000 は 503・connector postgres。
/// r3(D3 の 2 回目の実機):つないだ後の 58000 は 503・connector postgres、文の 08P01(穴の数の誤り)は DB のエラーのまま。
pub fn hyperdrive_guard_and_auth_failures_test() {
  let out = d2r2_check()
  let lines = string.split(out, "\n")
  lines
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  list.length(lines) |> should.equal(43)
}
