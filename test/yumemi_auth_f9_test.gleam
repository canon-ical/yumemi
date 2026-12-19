//// F9 ── yumemi 認証: AuthSystem 17 口・AppSystem 配線・AuthCall/AuthTask・framework.auth_task。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleam/list
import gleam/option.{Some}
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/auth_app
import yumemi/gen/emit/auth_idp
import yumemi/gen/stop

@external(javascript, "./yumemi_auth_f9_check.mjs", "run_section")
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

/// 仕様整合性: auth_app.gleam が db/framework/auth_task.sql と auth_task_* SQL を出力し、
/// emit/back.gleam が AuthCallPort 15 構成子 / AuthTaskPort 5 構成子の型安全な connector を生成し、
/// emit/runtime.gleam が authCall を配線し、auth_idp.gleam が AuthSystem WorkerEntrypoint を export する。
pub fn generation_contracts_test() {
  let dir = copy_app("gen/fixtures/article")
  let auth_decl =
    "
pub const auth: server.Auth = server.Auth(
  host: server.SharedHost(entry: \"public\"),
  cookie: server.HostOnly,
  methods: [server.Password(policy: server.default_password), server.Google],
  same_email: server.Merge,
  phone: Some(server.FirebasePhone(
    project_id: \"FB_PROJECT\",
    api_key: \"FB_KEY\",
    daily_budget: \"SMS_BUDGET\",
    allowed_prefixes: [\"+8170\", \"+8180\", \"+8190\"],
    required: \"PHONE_REQUIRED\",
    after_email: True,
    test_numbers: None,
  )),
  mail: Some(server.Mail(binding: \"MAIL\", from: \"MAIL_FROM\", daily_budget: 200, zone: \"Asia/Tokyo\")),
  human: None,
  session_days: 14,
  clients: [],
  no_subject: server.Refuse,
  names: [server.ShowName, server.ShowEmail],
  brand: server.Brand(name: \"Demo\", face: \"public\", logo: None),
  texts: auth_text.ja,
  security_txt: None,
  short_tokens: Some(server.ShortTokens(
    kek: \"KEK_IDP\",
    exchange: Some(server.TokenExchange(
      typ: \"at+jwt\",
      ttl_seconds: 300,
      actor: \"demo-app\",
      audience: server.HttpsHostFromEnv(host_env: \"PUBLIC_HOST\"),
    )),
    viewer: None,
  )),
)
"
  let connector_decl =
    "
  Connector(name: \"idp\", ports: [
    AuthCall(name: \"verification\", method: Verification),
    AuthCall(name: \"party_of\", method: PartyOf),
    AuthCall(name: \"party_info\", method: PartyInfo),
    AuthCall(name: \"names\", method: Names),
    AuthCall(name: \"client_names\", method: ClientNames),
    AuthCall(name: \"check_site_key\", method: CheckSiteKey),
    AuthCall(name: \"invite\", method: Invite),
    AuthCall(name: \"reissue\", method: Reissue),
    AuthCall(name: \"mail\", method: SendMail),
    AuthCall(name: \"check_start\", method: CheckStart),
    AuthCall(name: \"check_finish\", method: CheckFinish),
    AuthCall(name: \"token\", method: ExchangeToken),
    AuthCall(name: \"erase_now\", method: EraseCall),
    AuthCall(name: \"drop_now\", method: DropCall),
    AuthCall(name: \"disable_now\", method: DisableCall),
    AuthTask(name: \"erase\", method: Erase),
    AuthTask(name: \"drop\", method: Drop),
    AuthTask(name: \"disable\", method: Disable),
    AuthTask(name: \"unlink\", method: Unlink),
    AuthTask(name: \"proof_revoke\", method: ProofRevoke),
  ]),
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
    "import yumemi/server.{",
    "import yumemi/server.{AuthCall, AuthTask, CheckFinish, CheckSiteKey, CheckStart, ClientNames, Connector, Disable, DisableCall, Drop, DropCall, Erase, EraseCall, ExchangeToken, Invite, Names, PartyInfo, PartyOf, ProofRevoke, Reissue, SendMail, Unlink, Verification, ",
  )
  |> should.be_true
  edit(
    dir,
    "src/server.gleam",
    "pub const attached:",
    auth_decl
      <> "\npub const connectors: List(server.Connector) = [\n"
      <> connector_decl
      <> "\n]\n\npub const attached:",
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

  let _ = Some(auth_app.auth_task_ddl)
  let _ = Some(auth_idp.auth_sql_ddl)
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)

  // Article 102 が EraseCall/DropCall/DisableCall の未使用を許容する場合 exit 0
  stop.worst(notes) |> should.equal(0)

  let pairs = list.map(files, fn(f) { #(f.path, f.text) })
  has_file(pairs, "db/framework/auth_task.sql") |> should.be_true

  let sql_mjs = text_of(pairs, "src/gen/sql.mjs")
  string.contains(sql_mjs, "framework/auth_task_insert") |> should.be_true
  string.contains(sql_mjs, "framework/auth_task_claim") |> should.be_true
  string.contains(sql_mjs, "framework/auth_task_claim_one") |> should.be_true
  string.contains(sql_mjs, "framework/auth_task_done") |> should.be_true
  string.contains(sql_mjs, "framework/auth_task_fail") |> should.be_true
  string.contains(sql_mjs, "framework/auth_task_sweep") |> should.be_true

  let auth_sql = text_of(pairs, "src/gen/auth/sql.mjs")
  list.each(
    [
      "auth/system_nonce_take",
      "auth/verification",
      "auth/party_of_email_verified",
      "auth/party_of_email_any",
      "auth/party_of_github_login",
      "auth/party_info",
      "auth/party_names",
      "auth/client_names",
      "auth/invite_lookup",
      "auth/invite_insert",
      "auth/reissue",
      "auth/mail_recipient",
      "auth/day_budget_take_mail",
      "auth/erase_party",
      "auth/drop_party",
      "auth/disable_party",
    ],
    fn(key) { string.contains(auth_sql, key) |> should.be_true },
  )

  // F4 P1-4: src/gen/auth/shell.mjs exports AuthSystem WorkerEntrypoint
  let idp_shell = text_of(pairs, "src/gen/auth/shell.mjs")
  string.contains(
    idp_shell,
    "import { WorkerEntrypoint } from 'cloudflare:workers';",
  )
  |> should.be_true
  string.contains(idp_shell, "export const AuthSystem = authSystem({")
  |> should.be_true

  // config.mjs preserves declared nameOrder
  let idp_cfg = text_of(pairs, "src/gen/auth/config.mjs")
  string.contains(idp_cfg, "\"nameOrder\":") |> should.be_true
  string.contains(idp_cfg, "\"show_name\"") |> should.be_true
  string.contains(idp_cfg, "\"show_email\"") |> should.be_true

  // App shell.mjs wires sweepAuthTasks
  let app_shell = text_of(pairs, "src/gen/shell.mjs")
  string.contains(app_shell, "sweepAuthTasks") |> should.be_true

  // runtime.mjs wires authCall
  let runtime_mjs = text_of(pairs, "src/gen/runtime.mjs")
  string.contains(runtime_mjs, "auth_client.mjs") |> should.be_true
  string.contains(runtime_mjs, "'auth:verification':authCall('verification')")
  |> should.be_true
  string.contains(runtime_mjs, "'auth:mail':authCall('mail')") |> should.be_true
  string.contains(runtime_mjs, "'auth:token':authCall('token')")
  |> should.be_true

  // Generated connector has all 15 AuthCall + 5 AuthTask typed functions
  let conn = text_of(pairs, "src/gen/connector/idp.gleam")
  string.contains(conn, "import gleam/dict.{type Dict}") |> should.be_true
  string.contains(conn, "import gleam/option.{type Option}") |> should.be_true
  string.contains(conn, "import yumemi/auth") |> should.be_true
  string.contains(conn, "import yumemi/connector") |> should.be_true
  string.contains(conn, "import yumemi/party.{type PartyId}") |> should.be_true
  string.contains(conn, "import yumemi/verb") |> should.be_true
  string.contains(
    conn,
    "pub fn verification(party: PartyId) -> connector.Read(auth.Verification)",
  )
  |> should.be_true
  string.contains(
    conn,
    "pub fn mail(\n  party: PartyId,\n  kind: auth.MailKind,",
  )
  |> should.be_true
  string.contains(
    conn,
    "pub fn token(resource: String) -> connector.Read(auth.ExchangeResult)",
  )
  |> should.be_true
  string.contains(
    conn,
    "pub fn erase_now(party: PartyId) -> connector.Read(auth.EraseResult)",
  )
  |> should.be_true
  string.contains(conn, "pub fn erase(party: PartyId) -> verb.Verb(Nil)")
  |> should.be_true
  string.contains(
    conn,
    "pub fn unlink(\n  party: PartyId,\n  provider: auth.UpstreamProvider,\n) -> verb.Verb(Nil)",
  )
  |> should.be_true
  string.contains(
    conn,
    "pub fn proof_revoke(grant_id: String) -> verb.Verb(Nil)",
  )
  |> should.be_true
}

pub fn spec_consistency_and_fixtures_test() {
  run_section("spec_consistency") |> should.equal("")
}

pub fn critical_detection_test() {
  run_section("critical_detection") |> should.equal("")
}

pub fn functional_completeness_test() {
  run_section("functional_completeness") |> should.equal("")
}
