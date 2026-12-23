//// F4 ── yumemi 認証: IdP 殻生成・Auth 全 19 表 DDL・targets.json・CloudFront・DB 物理分離・
//// reader/server.gleam apply_texts_field エスケープ解除(F1 ゲート 2 P1-1)の検証。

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

@external(javascript, "./yumemi_auth_f4_check.mjs", "run_check")
fn run_check() -> String

@external(javascript, "./yumemi_auth_f4_check.mjs", "check_config_mjs")
fn check_config_mjs(mjs_text: String) -> String

@external(javascript, "./yumemi_auth_f4_check.mjs", "check_json_valid")
fn check_json_valid(text: String) -> String

@external(javascript, "./yumemi_auth_f4_check.mjs", "resolve_relative_exists")
fn resolve_relative_exists(base_rel: String, import_rel: String) -> Bool

fn text_of(files: List(#(String, String)), path: String) -> String {
  case list.find(files, fn(file) { file.0 == path }) {
    Ok(file) -> file.1
    Error(_) -> ""
  }
}

fn has_file(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

fn generate_with(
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

const full_auth_shared =
  "
import yumemi/auth_text

pub const auth: server.Auth = server.Auth(
  host: server.SharedHost(entry: \"public\"),
  cookie: server.HostOnly,
  methods: [server.Password(policy: server.default_password), server.Google],
  same_email: server.Separate,
  phone: None,
  mail: Some(server.Mail(binding: \"MAIL\", from: \"MAIL_FROM\", daily_budget: 100, zone: \"Asia/Tokyo\")),
  human: None,
  session_days: 30,
  clients: [
    server.Static(id: \"cli_app\", name: \"CLI App\", redirects: server.Loopback, secret: None, entries: [\"public\"]),
    server.IdentityClient(path: \"/oauth/access\", client_id: \"ACCESS_CLIENT_ID\", client_secret: \"ACCESS_CLIENT_SECRET\", redirect_uri: \"ACCESS_REDIRECT_URI\"),
  ],
  no_subject: server.Refuse,
  names: [server.ShowLogin],
  brand: server.Brand(name: \"Demo\", face: \"public\", logo: None),
  texts: auth_text.Texts(
    ..auth_text.ja,
    code_mail_body: \"line1\\n\\\"quoted\\\"\\\\end\",
    sign_in_lead: Some(\"hello\\nworld\"),
    footer_note: Some(\"note\\t1\"),
    entry_labels: [#(\"public\", \"pub\\nlabel\")],
    reasons: [auth_text.ReasonBanner(key: \"locked\", message: \"try\\nagain\", hide_links: [\"/auth/sign-up\"])],
  ),
  security_txt: Some(server.SecurityTxt(contact: \"mailto:sec@example.com\", expires: \"2027-01-01T00:00:00.000Z\", languages: \"ja, en\")),
  short_tokens: Some(server.ShortTokens(
    kek: \"KEK_IDP\",
    exchange: Some(server.TokenExchange(typ: \"app+jwt\", ttl_seconds: 300, actor: \"console\", audience: server.HttpsSubdomain(domain_env: \"TENANT_DOMAIN\", label: server.LowerAlnum(length: 12)))),
    viewer: None,
  )),
)
"

/// auth 未宣言アプリ(notes)は F4 のファイルを 1 本も増やさない。
pub fn auth_none_emits_no_auth_files_test() {
  let #(code, _, files) = generate_with("gen/fixtures/notes", [])
  code |> should.equal(0)
  has_file(files, "db/auth/auth.sql") |> should.be_false
  has_file(files, "db/auth/oauth.sql") |> should.be_false
  has_file(files, "db/auth/short_tokens.sql") |> should.be_false
  has_file(files, "src/gen/auth/config.mjs") |> should.be_false
  has_file(files, "src/gen/auth/sql.mjs") |> should.be_false
  has_file(files, "src/gen/auth/shell.mjs") |> should.be_false
  has_file(files, "src/gen/auth/shell.lambda.mjs") |> should.be_false
  has_file(files, "src/gen/auth/targets.json") |> should.be_false
}

/// SharedHost + Lambda + NeonHttp: 全生成物・CloudFront behavior 順序・App/IdP targets.json・
/// config.mjs(123 Texts + エスケープ解除 + spec-05 正規化)・相対 import 実在確認。
pub fn shared_host_lambda_neon_emit_test() {
  let header = "pub const targets: List(server.Target) = ["
  let #(_, _, files) =
    generate_with("gen/fixtures/lambda_target", [
      #(
        "src/server.gleam",
        "import yumemi/server",
        "import gleam/option.{None, Some}\nimport yumemi/server",
      ),
      #("src/server.gleam", header, full_auth_shared <> "\n" <> header),
    ])

  // Auth DDL 3 本
  has_file(files, "db/auth/auth.sql") |> should.be_true
  has_file(files, "db/auth/oauth.sql") |> should.be_true
  has_file(files, "db/auth/short_tokens.sql") |> should.be_true
  string.contains(text_of(files, "db/auth/oauth.sql"), "auth.access_code")
  |> should.be_true

  // Workers / Lambda 殻と相対 import (../../../yumemi/yumemi/...) + 実在確認
  let w_shell = text_of(files, "src/gen/auth/shell.mjs")
  let l_shell = text_of(files, "src/gen/auth/shell.lambda.mjs")
  string.contains(w_shell, "../../../yumemi/yumemi/auth/shell.mjs")
  |> should.be_true
  string.contains(w_shell, "../../../yumemi/yumemi/server/db_isolation.mjs")
  |> should.be_true
  string.contains(w_shell, "../../../yumemi/yumemi/server/driver.mjs")
  |> should.be_true
  string.contains(l_shell, "../../../yumemi/yumemi/auth/shell_lambda.mjs")
  |> should.be_true
  string.contains(l_shell, "../../../yumemi/yumemi/server/driver.mjs")
  |> should.be_true
  string.contains(w_shell, "guardedDatabase(") |> should.be_true
  string.contains(l_shell, "guardedDatabase(") |> should.be_true

  let base = "build/dev/javascript/yumemi/gen/auth"
  resolve_relative_exists(base, "../../../yumemi/yumemi/auth/shell.mjs")
  |> should.be_true
  resolve_relative_exists(base, "../../../yumemi/yumemi/auth/shell_lambda.mjs")
  |> should.be_true
  resolve_relative_exists(
    base,
    "../../../yumemi/yumemi/server/db_isolation.mjs",
  )
  |> should.be_true
  resolve_relative_exists(base, "../../../yumemi/yumemi/server/driver.mjs")
  |> should.be_true
  resolve_relative_exists(base, "../../../yumemi/yumemi/server/postgres.mjs")
  |> should.be_true

  // config.mjs: 123 欄(viewer_sign_in_lead を足した)の flat snake_case texts + P1-1 エスケープ解除 + spec-05 正規化
  let cfg_summary = check_config_mjs(text_of(files, "src/gen/auth/config.mjs"))
  string.contains(cfg_summary, "\"textsCount\":123") |> should.be_true
  string.contains(
    cfg_summary,
    "\"code_mail_body\":\"line1\\n\\\"quoted\\\"\\\\end\"",
  )
  |> should.be_true
  string.contains(cfg_summary, "\"sign_in_lead\":\"hello\\nworld\"")
  |> should.be_true
  string.contains(cfg_summary, "\"footer_note\":\"note\\t1\"")
  |> should.be_true
  string.contains(cfg_summary, "\"pub\\nlabel\"") |> should.be_true
  string.contains(cfg_summary, "\"try\\nagain\"") |> should.be_true
  string.contains(cfg_summary, "\"oauthEnabled\":true") |> should.be_true
  string.contains(cfg_summary, "\"staticClientsCount\":1") |> should.be_true
  string.contains(cfg_summary, "\"identityClientsCount\":1") |> should.be_true
  string.contains(cfg_summary, "\"hasShortTokens\":true") |> should.be_true

  // App 側 targets.json: AUTH_URL / YUMEMI_AUTH_SYSTEM_KEY + CloudFront auth origin 優先順
  let app_targets = text_of(files, "src/gen/targets.json")
  check_json_valid(app_targets) |> should.equal("")
  string.contains(app_targets, "\"AUTH_URL\"") |> should.be_true
  string.contains(app_targets, "\"YUMEMI_AUTH_SYSTEM_KEY\"") |> should.be_true
  let assert Ok(#(_, after_auth)) =
    string.split_once(app_targets, "\"pattern\": \"/auth/*\"")
  let assert Ok(#(_, after_oauth)) =
    string.split_once(after_auth, "\"pattern\": \"/oauth/*\"")
  let assert Ok(#(_, after_as)) =
    string.split_once(
      after_oauth,
      "\"pattern\": \"/.well-known/oauth-authorization-server\"",
    )
  let assert Ok(#(_, after_jwks)) =
    string.split_once(after_as, "\"pattern\": \"/.well-known/jwks.json\"")
  let assert Ok(#(_, after_sec)) =
    string.split_once(after_jwks, "\"pattern\": \"/.well-known/security.txt\"")
  string.contains(after_sec, "\"origin\": \"live\"") |> should.be_true

  // IdP 側 targets.json: 有効 JSON + workers/function/iam/crons/env
  let idp_targets = text_of(files, "src/gen/auth/targets.json")
  check_json_valid(idp_targets) |> should.equal("")
  string.contains(idp_targets, "\"ses:SendEmail\"") |> should.be_true
  string.contains(idp_targets, "\"AuthSystem\"") |> should.be_true
  string.contains(idp_targets, "\"YUMEMI_ORIGIN_SECRET\"") |> should.be_true
  string.contains(idp_targets, "\"GOOGLE_CLIENT_ID\"") |> should.be_true
  string.contains(idp_targets, "\"KEK_IDP\"") |> should.be_true
}

/// Postgres(env) モード: Workers 殻は postgres(env)、Lambda 殻は postgresPool(env) を使い driver.mjs を含まない。
/// OwnHost 時: App targets.json に AUTH_HOST (vars, app) が載り、CloudFront auth behavior は付かない。
pub fn own_host_postgres_emit_test() {
  let own_auth =
    "
pub const database: server.Database = server.Postgres(env: \"AUTH_DB_URL\")

pub const auth: server.Auth = server.Auth(
  host: server.OwnHost(env: \"AUTH_HOST\"),
  cookie: server.CookieDomain(env: \"COOKIE_DOMAIN\"),
  methods: [server.Google],
  same_email: server.Merge,
  phone: None,
  mail: None,
  human: None,
  session_days: 14,
  clients: [],
  no_subject: server.Refuse,
  names: [],
  brand: server.Brand(name: \"OwnDemo\", face: \"public\", logo: None),
  texts: auth_text.ja,
  security_txt: None,
  short_tokens: None,
)
"
  let header = "pub const targets: List(server.Target) = ["
  let #(_, _, files) =
    generate_with("gen/fixtures/lambda_target", [
      #(
        "src/server.gleam",
        "import yumemi/server",
        "import gleam/option.{None}\nimport yumemi/auth_text\nimport yumemi/server",
      ),
      #("src/server.gleam", header, own_auth <> "\n" <> header),
    ])

  let w_shell = text_of(files, "src/gen/auth/shell.mjs")
  let l_shell = text_of(files, "src/gen/auth/shell.lambda.mjs")
  string.contains(w_shell, "../../../yumemi/yumemi/server/postgres.mjs")
  |> should.be_true
  string.contains(w_shell, "postgres(\"AUTH_DB_URL\")") |> should.be_true
  string.contains(w_shell, "driver.mjs") |> should.be_false
  string.contains(l_shell, "postgresPool(\"AUTH_DB_URL\")") |> should.be_true
  string.contains(l_shell, "driver.mjs") |> should.be_false

  has_file(files, "db/auth/auth.sql") |> should.be_true
  has_file(files, "db/auth/oauth.sql") |> should.be_false
  has_file(files, "db/auth/short_tokens.sql") |> should.be_false

  let app_targets = text_of(files, "src/gen/targets.json")
  string.contains(app_targets, "\"AUTH_HOST\"") |> should.be_true
  string.contains(app_targets, "\"origin\": \"auth\"") |> should.be_false
  let idp_targets = text_of(files, "src/gen/auth/targets.json")
  string.contains(idp_targets, "\"AUTH_DB_URL\"") |> should.be_true
  string.contains(idp_targets, "\"DATABASE_URL\"") |> should.be_false
}

/// 母艦 Postgres DDL 冪等適用・guardedDatabase・config.mjs・CSRF・戻り先・security.txt・Lambda Origin Secret の通し検証。
pub fn runtime_and_postgres_check_test() {
  let out = run_check()
  let lines = string.split(out, "\n")
  lines
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  list.length(lines) |> should.equal(27)
}
