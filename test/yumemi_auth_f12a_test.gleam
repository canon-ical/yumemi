//// F12a ── yumemi 認証: MCP OAuth 2.1 認可サーバー(RFC 8414・DCR・CIMD SSRF 防御・Static・authorize・token・revoke)。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import yumemi/auth_text
import yumemi/gen/emit/auth_idp
import yumemi/gen/emit/auth_sql_core
import yumemi/gen/emit/auth_sql_oauth
import yumemi/gen/emit/hash
import yumemi/gen/model

@external(javascript, "./yumemi_auth_f12a_check.mjs", "run_section")
fn run_section(section: String) -> String

fn sample_app(clients: List(model.OAuthClient)) -> model.App {
  let auth =
    model.Auth(
      host: model.OwnHost(env: "AUTH_HOST"),
      cookie: model.CookieDomain(env: "COOKIE_DOMAIN"),
      methods: [
        model.PasswordMethod(
          policy: model.PasswordPolicy(
            memory_kib: 4096,
            iterations: 1,
            parallelism: 1,
            lock_failures: 5,
            lock_seconds: 900,
            min_length: 6,
            max_length: 256,
            require_letter_and_digit: True,
          ),
        ),
      ],
      same_email: model.Separate,
      same_email_missing: False,
      phone: None,
      mail: Some(model.Mail(
        binding: "MAIL",
        from: "MAIL_FROM",
        daily_budget: 200,
        zone: "Asia/Tokyo",
      )),
      human: None,
      session_days: 30,
      clients: clients,
      no_subject: model.RefuseNoSubject,
      names: [model.ShowLogin],
      brand: model.Brand(name: "Demo", face: "public", logo: None),
      texts: auth_text.ja,
      security_txt: None,
      short_tokens: None,
    )
  let server = model.Server(..model.empty_server(), auth: Some(auth))
  model.App(
    value_types: [],
    entities: [],
    collections: [],
    services: [],
    arrows: [],
    reverse_arrows: [],
    clauses: [],
    entries: [],
    attached: [],
    server: server,
    handwritten_verbs: [],
    manual_verbs: [],
    moved: [],
  )
}

fn empty_hashes() -> hash.Hashes {
  hash.Hashes(
    types: "",
    entities: "",
    entity_files: [],
    services: [],
    entry: "",
  )
}

fn keys_of(entries: List(#(String, String))) -> List(String) {
  list.map(entries, fn(pair) { pair.0 })
}

/// 仕様整合性: auth_sql_oauth.gleam の 11 本出力契約・hit_take 非重複・auth == None 時の無出力。
pub fn sql_dictionary_contract_test() {
  let empty_app =
    model.App(
      value_types: [],
      entities: [],
      collections: [],
      services: [],
      arrows: [],
      reverse_arrows: [],
      clauses: [],
      entries: [],
      attached: [],
      server: model.empty_server(),
      handwritten_verbs: [],
      manual_verbs: [],
      moved: [],
    )
  auth_sql_oauth.entries(empty_app) |> should.equal([])
  auth_idp.emit_with_ui(empty_app, [], empty_hashes(), "demo", None)
  |> should.equal([])

  let no_clients = sample_app([])
  keys_of(auth_sql_oauth.entries(no_clients))
  |> should.equal(["auth/browser_for_oauth", "auth/party_pending_revokes"])

  let all_clients =
    sample_app([
      model.DcrClient(entries: ["mcp"], redirects: "OAUTH_REDIRECT_URIS"),
      model.CimdClient(
        entries: ["mcp"],
        redirects: "OAUTH_REDIRECT_URIS",
        refuse_domains: ["TENANT_DOMAIN"],
      ),
      model.StaticClient(
        id: "cli",
        name: "CLI",
        redirects: model.LoopbackRedirects,
        secret: None,
        entries: ["mcp", "admin_mcp"],
      ),
    ])
  let oauth_entries = auth_sql_oauth.entries(all_clients)
  let oauth_keys = keys_of(oauth_entries)
  let expected = [
    "auth/browser_for_oauth",
    "auth/party_pending_revokes",
    "auth/oauth_register_dcr",
    "auth/oauth_dcr_client",
    "auth/oauth_cimd_cached",
    "auth/oauth_upsert_cimd",
    "auth/oauth_upsert_static",
    "auth/oauth_touch_client",
    "auth/oauth_issue_code",
    "auth/oauth_consume_code",
    "auth/oauth_code_set_grant",
  ]
  oauth_keys |> should.equal(expected)

  // auth/hit_take は auth_sql_core の 5 引数版を共用し、oauth 辞書には重複定義しない
  list.contains(oauth_keys, "auth/hit_take") |> should.be_false
  let core_keys = keys_of(auth_sql_core.entries(all_clients))
  list.contains(core_keys, "auth/hit_take") |> should.be_true

  // auth.oauth_code の PK 列名は hash
  let assert Ok(consume) =
    list.find(oauth_entries, fn(pair) { pair.0 == "auth/oauth_consume_code" })
  string.contains(consume.1, "WHERE hash = $1 FOR UPDATE") |> should.be_true
  let assert Ok(set_grant) =
    list.find(oauth_entries, fn(pair) { pair.0 == "auth/oauth_code_set_grant" })
  string.contains(set_grant.1, "WHERE hash = $1;") |> should.be_true
}

/// 仕様整合性: RFC 8414 メタデータ条件付きキー・CORS 境界・42 fixtures 無変更。
pub fn spec_consistency_test() {
  run_section("spec_consistency") |> should.equal("")
}

/// Critical 検出性: CIMD SSRF 全ベクタ・entryAllowed・コード再利用強制失効・revoke 保護・pendingRevoke 503・不正 redirect_uri 400 HTML。
pub fn critical_detection_test() {
  run_section("critical_detection") |> should.equal("")
}

/// 機能充足性: DCR・CIMD・Static(Loopback/confidential)・no_subject(Refuse/SendTo)・同意・token・refresh 回転・revoke 完走。
pub fn functional_completeness_test() {
  run_section("functional_completeness") |> should.equal("")
}
