//// F6 ── yumemi 認証: パスワード認証全フロー・browser・revoke・IdP コア総配線。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/auth_idp
import yumemi/gen/stop

@external(javascript, "./yumemi_auth_f6_check.mjs", "run_section")
fn run_section(section: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

fn text_of(files: List(#(String, String)), path: String) -> String {
  case list.find(files, fn(file) { file.0 == path }) {
    Ok(file) -> file.1
    Error(_) -> ""
  }
}

fn has_file(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

/// F3 P1-1 / F7 P1-4: 全条文を通る正当な auth 宣言アプリで gen.generate が exit 0 になり、
/// config.mjs に ui(pageCss / styleSrc / brandHeaderHtml) が埋め込まれる。
pub fn valid_auth_app_generates_exit_zero_test() {
  let dir = copy_app("gen/fixtures/article")
  let auth_decl =
    "
pub const auth: server.Auth = server.Auth(
  host: server.SharedHost(entry: \"public\"),
  cookie: server.HostOnly,
  methods: [server.Password(policy: server.default_password)],
  same_email: server.Merge,
  phone: None,
  mail: Some(server.Mail(binding: \"MAIL\", from: \"MAIL_FROM\", daily_budget: 200, zone: \"Asia/Tokyo\")),
  human: None,
  session_days: 14,
  clients: [],
  no_subject: server.Refuse,
  names: [],
  brand: server.Brand(name: \"Demo\", face: \"public\", logo: None),
  texts: auth_text.ja,
  security_txt: None,
  short_tokens: None,
)
"
  edit(
    dir,
    "src/server.gleam",
    "import gleam/option.{None}",
    "import gleam/option.{None, Some}\nimport yumemi/auth_text",
  )
  |> should.be_true
  edit(
    dir,
    "src/server.gleam",
    "pub const attached:",
    auth_decl <> "\npub const attached:",
  )
  |> should.be_true
  edit(
    dir,
    "src/server.gleam",
    "  Attached(\n    name: \"fixture_session\",\n    method: Get,\n    path: \"/fixture/session\",\n    who: Anyone,\n  ),\n",
    "",
  )
  |> should.be_true
  edit(
    dir,
    "src/server.gleam",
    "ReadSession(attached: \"fixture_session\"),",
    "",
  )
  |> should.be_true
  edit(
    dir,
    "src/entry.gleam",
    "Authenticated, Http, ReadOnly,",
    "AllPages, Authenticated, Http, HttpApi, ReadOnly, Session,",
  )
  |> should.be_true
  edit(
    dir,
    "src/entry.gleam",
    "  Http(\n    name: \"public\",",
    "  HttpApi(\n    name: \"public\",",
  )
  |> should.be_true
  edit(
    dir,
    "src/entry.gleam",
    "    subject: AnySubject,\n    services: All,\n  ),",
    "    subject: AnySubject,\n    services: All,\n    credential: Session,\n    pages: AllPages,\n  ),",
  )
  |> should.be_true
  let _ = Some(auth_idp.auth_sql_ddl)
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)

  // 全条文を通る正当な auth 宣言アプリで exit 0 になる(F3 P1-1 / F7 P1-4)。
  stop.worst(notes) |> should.equal(0)

  let pairs = list.map(files, fn(f) { #(f.path, f.text) })
  has_file(pairs, "db/auth/auth.sql") |> should.be_true
  has_file(pairs, "src/gen/auth/config.mjs") |> should.be_true
  has_file(pairs, "src/gen/auth/sql.mjs") |> should.be_true
  has_file(pairs, "src/gen/auth/shell.mjs") |> should.be_true
  has_file(pairs, "src/gen/auth/shell.lambda.mjs") |> should.be_false

  let cfg = text_of(pairs, "src/gen/auth/config.mjs")
  string.contains(cfg, "\"ui\": {") |> should.be_true
  string.contains(cfg, "\"pageCss\":") |> should.be_true
  string.contains(cfg, "\"styleSrc\": \"'sha256-") |> should.be_true
  string.contains(cfg, "\"brandHeaderHtml\":") |> should.be_true
  // public/src/shell.gleam の accent #A93632 が小文字 #a93632 に導出されて埋め込まれる
  string.contains(cfg, "#a93632") |> should.be_true
  // public/src/shell.gleam の background #FAF7F0 が #faf7f0 として埋め込まれる
  string.contains(cfg, "#faf7f0") |> should.be_true

  let w_shell = text_of(pairs, "src/gen/auth/shell.mjs")
  string.contains(w_shell, "./argon2_wasm.mjs") |> should.be_true
  string.contains(w_shell, "createWorkersPasswordHasher") |> should.be_true
  string.contains(w_shell, "passwordHasher") |> should.be_true

  let sql_mjs = text_of(pairs, "src/gen/auth/sql.mjs")
  string.contains(sql_mjs, "\"auth/consume_verify_ticket\"") |> should.be_true
  string.contains(sql_mjs, "\"auth/signup_merge_lookup\"") |> should.be_true
  string.contains(sql_mjs, "\"auth/hit_take\"") |> should.be_true
  string.contains(sql_mjs, "i.email_verified = true") |> should.be_true
  string.contains(sql_mjs, "i.provider = 'google'") |> should.be_false
}

/// 仕様整合性: auth == None で 42 gen/fixtures に auth 出力がゼロ、ui/SQL 辞書/Form+JSON/Set-Cookie/静的 import 検証。
pub fn spec_consistency_test() {
  let _ = None
  run_section("spec_consistency") |> should.equal("")
}

/// Critical 検出性: 先取り奪還・Merge(R-2)・Cookie 束ね・並列 reset/code 10 上限・revoke_pending 押し切り・
/// mail/stop GET 非更新・reset/resend 非加算・challenge_failed & cause 非展開・CSRF 遮断。
pub fn critical_detection_test() {
  run_section("critical_detection") |> should.equal("")
}

/// 機能充足性: 母艦 Postgres 18 上での全フロー(Workers / Lambda 両殻)・PBKDF2 透過再ハッシュ・
/// reattach・招待 reset_required・reset/reset/request 両対応・5 回ロック・sweep。
pub fn functional_completeness_test() {
  run_section("functional_completeness") |> should.equal("")
}
