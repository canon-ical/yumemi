//// F12b ── yumemi 認証: ES256 鍵回し・JWKS・RFC 8693 Token Exchange・ProofRevoke・Viewer・IdentityClient・lambda cron。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleam/list
import gleam/option.{None, Some}
import gleeunit/should
import yumemi/auth_text
import yumemi/gen/emit/auth_idp
import yumemi/gen/emit/auth_sql_tokens
import yumemi/gen/emit/hash
import yumemi/gen/emit/lambda
import yumemi/gen/model

@external(javascript, "./yumemi_auth_f12b_check.mjs", "run_section")
fn run_section(section: String) -> String

fn sample_app(
  clients: List(model.OAuthClient),
  short_tokens: option.Option(model.ShortTokens),
  cron: List(model.Cron),
) -> model.App {
  let auth =
    model.Auth(
      host: model.OwnHost(env: "AUTH_HOST"),
      cookie: model.CookieDomain(env: "COOKIE_DOMAIN"),
      methods: [
        model.PasswordMethod(policy: model.PasswordPolicy(
          memory_kib: 4096,
          iterations: 1,
          parallelism: 1,
          lock_failures: 5,
          lock_seconds: 900,
          min_length: 6,
          max_length: 256,
          require_letter_and_digit: True,
        )),
        model.GitHubMethod,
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
      names: [model.ShowLogin, model.ShowName, model.ShowEmail],
      brand: model.Brand(name: "Demo", face: "public", logo: None),
      texts: auth_text.ja,
      security_txt: None,
      short_tokens: short_tokens,
    )
  let server =
    model.Server(..model.empty_server(), auth: Some(auth), cron: cron)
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

fn sample_short_tokens() -> model.ShortTokens {
  model.ShortTokens(
    kek: "IDP_KEK",
    exchange: Some(model.TokenExchange(
      typ: "demo-front+jwt",
      ttl_seconds: 300,
      actor: "demo-console",
      audience: model.HttpsSubdomain(
        domain_env: "TENANT_DOMAIN",
        label: model.LowerAlnum(length: 12),
      ),
    )),
    viewer: Some(model.ViewerToken(
      domain_env: "VIEWER_DOMAIN",
      callback_path: "/_demo/cb",
      typ: "demo-app-viewer+jwt",
      ttl_seconds: 1800,
    )),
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

/// 仕様整合性: auth_sql_tokens.gleam の全 SQL キー出力契約と auth == None 時の無出力。
pub fn sql_tokens_contract_test() {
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
  auth_sql_tokens.entries(empty_app) |> should.equal([])
  auth_idp.emit_with_ui(empty_app, [], empty_hashes(), "demo", None)
  |> should.equal([])

  let no_tokens = sample_app([], None, [])
  auth_sql_tokens.entries(no_tokens) |> should.equal([])

  let full =
    sample_app(
      [
        model.IdentityClient(
          path: "/oauth/access",
          client_id: "ACCESS_CLIENT_ID",
          client_secret: "ACCESS_CLIENT_SECRET",
          redirect_uri: "ACCESS_REDIRECT_URI",
        ),
      ],
      Some(sample_short_tokens()),
      [],
    )
  let keys = keys_of(auth_sql_tokens.entries(full))
  let expected = [
    "auth/access_code_insert",
    "auth/access_code_consume",
    "auth/signing_keys_live",
    "auth/signing_key_insert_current",
    "auth/signing_key_insert_next_if_absent",
    "auth/signing_key_retire_previous",
    "auth/signing_key_demote_current",
    "auth/signing_key_promote_next",
    "auth/proof_insert",
    "auth/proof_owner_by_grant",
    "auth/proof_revoke_grant",
    "auth/proof_revoke_party",
    "auth/proof_revoke_by_refresh",
    "auth/proof_revoke_by_client_token",
    "auth/mint_insert",
    "auth/exchange_lookup_proof",
    "auth/exchange_lookup_session",
    "auth/party_claims_for_jwt",
    "auth/viewer_code_insert",
    "auth/viewer_code_consume",
  ]
  keys |> should.equal(expected)
}

/// 仕様整合性: F9 P1-1 — lambda.gleam が auth != None 時に他 cron があっても毎分 * * * * * を必ず付与すること。
pub fn lambda_cron_auth_task_retry_test() {
  let daily_only =
    model.Cron(schedule: "0 3 * * *", jobs: [model.HookedJob("a", "b")])
  let with_daily = sample_app([], None, [daily_only])
  let schedules = list.map(lambda.crons(with_daily), fn(row) { row.0 })
  schedules |> should.equal(["0 3 * * *", "* * * * *"])

  let every_minute =
    model.Cron(schedule: "* * * * *", jobs: [model.HookedJob("a", "b")])
  let already_minute = sample_app([], None, [every_minute, daily_only])
  let schedules2 = list.map(lambda.crons(already_minute), fn(row) { row.0 })
  schedules2 |> should.equal(["* * * * *", "0 3 * * *"])
}

/// 仕様整合性: JWKS d 非含有・IEEE P1363 64-byte JWT 署名検証・隔離 import 検査。
/// (auth == None の 42 gen/fixtures 無変更はこの section では検査しない ── `gen/scripts/regen-fixture.mjs --check` で確かめる)
pub fn spec_consistency_test() {
  run_section("spec_consistency") |> should.equal("")
}

/// Critical 検出性: medium 厳格分離・Token Exchange 400 拒否・Viewer/IdentityClient CORS 無し & コード燃焼・未確認メール遮断・throw 規約。
pub fn critical_detection_test() {
  run_section("critical_detection") |> should.equal("")
}

/// 機能充足性: 初回鍵生成→30日昇格→15分超退役の全遷移、oauth auth.proof 連動、Viewer & IdentityClient 完走、sweepAuth 回転。
pub fn functional_completeness_test() {
  run_section("functional_completeness") |> should.equal("")
}
