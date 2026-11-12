//// yumemi-016-c7(0.16.0 の便 C7)── 合図の Lambda の実装(API Gateway の WebSocket・表 `framework.live_socket`・期限の
//// sweep)。生成の形(表の DDL と SQL・殻の `sockets` を出す app・出さない app)をここで、`$connect` の札の確かめ・合図・Gone と
//// 期限の掃除・`$disconnect`・signal の無い指し先は `yumemi_016_c7_check.mjs`(子の node)で見る。Workers の器の期限は
//// `yumemi_live_test`(workerd、時計を渡す形)。宣言しない fixture の生成物が基点と 1 字も変わらないことは便の results。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/live_socket

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_016_c7_test_ffi.mjs", "c7_check")
fn c7_check(which: String) -> String

fn generated(fixture: String) -> List(#(String, String)) {
  let dir = copy_app(fixture)
  let assert Ok(#(made, _)) = yumemi_gen.generate(dir)
  remove_app(dir)
  list.map(made, fn(file) { #(file.path, file.text) })
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

fn has(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

fn all_ok(out: String, count: Int) {
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(count)
}

/// `$connect`:札と Origin と秘密の header を確かめた接続だけが行に入る(他人の札・期限切れ・偽の札は入れない)
pub fn connect_verifies_the_token_test() {
  all_ok(c7_check("connect"), 14)
}

/// 合図は宛先の行にだけ `1`、Gone の行と期限の過ぎた行は消す
pub fn publish_reaches_only_its_destination_test() {
  all_ok(c7_check("publish"), 9)
}

/// cron の起床ごとに期限の過ぎた行を閉じて消す(起床の鍵の外)
pub fn sweep_closes_expired_sockets_test() {
  all_ok(c7_check("sweep"), 6)
}

/// `$disconnect` は行を消し、`$default` は何もしない
pub fn disconnect_drops_the_row_test() {
  all_ok(c7_check("disconnect"), 4)
}

/// signal の無い指し先(endpoint か表の口が無い)は札を出さず、`$connect` も開かない
pub fn no_signal_no_token_test() {
  all_ok(c7_check("none"), 4)
}

/// `Lambda` を宣言した app(commit した lambda_target):表の DDL・SQL の既定・殻の `sockets`・env の表の endpoint
pub fn lambda_app_writes_the_socket_table_test() {
  let files = generated("gen/fixtures/lambda_target")
  text_of(files, "db/framework/live_socket.sql")
  |> should.equal(live_socket.ddl())
  let ddl = live_socket.ddl()
  string.contains(
    ddl,
    "CONSTRAINT live_socket_pkey PRIMARY KEY (connection_id)",
  )
  |> should.be_true
  string.contains(
    ddl,
    "CREATE INDEX IF NOT EXISTS live_socket_to ON framework.live_socket (\"to\");",
  )
  |> should.be_true
  let sql = text_of(files, "src/gen/sql.mjs")
  list.each(["put", "to", "drop", "expired"], fn(name) {
    string.contains(sql, "\"framework/live_socket_" <> name <> "\": ")
    |> should.be_true
  })
  string.contains(
    text_of(files, "src/gen/shell.lambda.mjs"),
    "const sockets=env=>({db:database(env,observe),run});\nexport const handler=lambda(app,{build,crons,secrets,count,sockets});\n",
  )
  |> should.be_true
  string.contains(
    text_of(files, "src/gen/targets.json"),
    "\"name\": \"YUMEMI_LIVE_ENDPOINT\"",
  )
  |> should.be_true
  // Workers の殻は変わらない(表は Lambda の殻だけが引く)
  string.contains(text_of(files, "src/gen/shell.mjs"), "sockets")
  |> should.be_false
}

/// `Lambda` を宣言しない app(notes・manual_lock):表の DDL も SQL も出さない
pub fn undeclared_app_has_no_socket_table_test() {
  list.each(["gen/fixtures/notes", "gen/fixtures/manual_lock"], fn(fixture) {
    let files = generated(fixture)
    has(files, "db/framework/live_socket.sql") |> should.be_false
    string.contains(text_of(files, "src/gen/sql.mjs"), "live_socket")
    |> should.be_false
  })
}
