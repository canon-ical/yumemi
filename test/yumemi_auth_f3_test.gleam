//// F3 ── yumemi 認証: App 既定 session/floor DDL・Subject SQL 導出・grant_revoke 拡張・
//// F2 P1-1 生成器配線・F4 P1-1 db_isolation キャッシュ修正の検証。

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

@external(javascript, "./yumemi_auth_f3_check.mjs", "write_file")
fn put(dir: String, path: String, content: String) -> Nil

@external(javascript, "./yumemi_auth_f3_check.mjs", "run_check")
fn run_check() -> String

fn text_of(files: List(#(String, String)), path: String) -> String {
  case list.find(files, fn(file) { file.0 == path }) {
    Ok(file) -> file.1
    Error(_) -> ""
  }
}

fn has_file(files: List(#(String, String)), path: String) -> Bool {
  list.any(files, fn(file) { file.0 == path })
}

fn generate_from(
  from: String,
  edits: List(#(String, String, String)),
  puts: List(#(String, String)),
) -> #(Int, List(String), List(#(String, String))) {
  let dir = copy_app(from)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  list.each(puts, fn(item) {
    let #(path, content) = item
    put(dir, path, content)
  })
  let assert Ok(#(files, found)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(
    stop.worst(found),
    list.map(found, stop.line),
    list.map(files, fn(file) { #(file.path, file.text) }),
  )
}

const shared_auth_decl =
  "
pub const auth: server.Auth = server.Auth(
  host: server.SharedHost(entry: \"public\"),
  cookie: server.HostOnly,
  methods: [server.Password(policy: server.default_password)],
  same_email: server.Separate,
  phone: None,
  mail: None,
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

/// Specification consistency: auth == None emits no F3 DDL, guard, stripAuthCookies, or auth http options.
pub fn auth_none_leaves_outputs_untouched_test() {
  let #(code, _, files) = generate_from("gen/fixtures/notes", [], [])
  code |> should.equal(0)
  has_file(files, "db/framework/credential_floor.sql") |> should.be_false
  has_file(files, "db/framework/session.sql") |> should.be_false
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(shell, "guardedDatabase") |> should.be_false
  string.contains(shell, "stripAuthCookies") |> should.be_false
  let http = text_of(files, "src/gen/http_runtime.mjs")
  string.contains(http, "sessionDays") |> should.be_false
  string.contains(http, "cookieDomainEnv") |> should.be_false
  string.contains(http, "authHostEnv") |> should.be_false
}

/// Functional & F2 P1-1: SharedHost + HostOnly + SessionMcp emits DDL, all 10 framework SQL defaults,
/// SessionRead auto-completion, http_runtime auth options, stripAuthCookies: true, and guardedDatabase.
pub fn shared_host_mcp_defaults_and_wiring_test() {
  let header = "pub const targets: List(server.Target) = ["
  let #(code, notes, files) =
    generate_from(
      "gen/fixtures/lambda_target",
      [
        #(
          "src/server.gleam",
          "import yumemi/server",
          "import gleam/option.{None}\nimport yumemi/auth_text\nimport yumemi/server",
        ),
        #("src/server.gleam", header, shared_auth_decl <> "\n" <> header),
        #(
          "src/server.gleam",
          "ReadSession(attached: \"fixture_session\"),",
          "",
        ),
        #(
          "src/entry.gleam",
          "Authenticated, Http, ReadOnly,",
          "AllPages, Authenticated, Http, HttpApi, ReadOnly, SessionMcp,",
        ),
        #(
          "src/entry.gleam",
          "  Http(\n    name: \"admin\",",
          "  HttpApi(\n    name: \"admin\",",
        ),
        #(
          "src/entry.gleam",
          "    subject: Subjects([Staff]),\n    services: All,\n  ),",
          "    subject: Subjects([Staff]),\n    services: All,\n    credential: SessionMcp,\n    pages: AllPages,\n  ),",
        ),
      ],
      [],
    )
  // Does not stop with exit 4 for missing grant_resolve/grant_subjects when auth != None
  list.any(notes, fn(n) { string.contains(n, "grant_resolve") })
  |> should.be_false
  let _ = code

  has_file(files, "db/framework/credential_floor.sql") |> should.be_true
  has_file(files, "db/framework/session.sql") |> should.be_true
  has_file(files, "db/framework/grant.sql") |> should.be_true
  string.contains(
    text_of(files, "db/framework/session.sql"),
    "ALTER COLUMN subject_id TYPE text USING subject_id::text",
  )
  |> should.be_true

  let sql = text_of(files, "src/gen/sql.mjs")
  [
    "\"framework/credential_floor\"",
    "\"framework/session_issue\"",
    "\"framework/session_resolve_staff\"",
    "\"framework/session_revoke\"",
    "\"framework/session_revoke_party\"",
    "\"framework/session_onboard\"",
    "\"framework/session_subject_staff\"",
    "\"framework/grant_resolve\"",
    "\"framework/grant_subjects\"",
    "\"framework/grant_revoke_client\"",
  ]
  |> list.each(fn(key) { string.contains(sql, key) |> should.be_true })

  // F2 P1-1: http_runtime passes sessionDays, cookieDomainEnv:null, authHostEnv
  let http = text_of(files, "src/gen/http_runtime.mjs")
  string.contains(http, ",sessionDays:14") |> should.be_true
  string.contains(http, ",cookieDomainEnv:null") |> should.be_true
  string.contains(http, ",authHostEnv:'PUBLIC_HOST'") |> should.be_true

  // F2 P1-1: SharedHost passes stripAuthCookies:true to both Workers and Lambda shells
  let w_shell = text_of(files, "src/gen/shell.mjs")
  let l_shell = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(w_shell, ",stripAuthCookies:true") |> should.be_true
  string.contains(l_shell, ",stripAuthCookies:true") |> should.be_true

  // App DB isolation guard wiring
  string.contains(w_shell, "guardedDatabase(rawDatabase,{side:'app'")
  |> should.be_true
  string.contains(l_shell, "guardedDatabase(rawDatabase,{side:'app'")
  |> should.be_true

  // ReadSession auto-completed as SessionRead
  let attached = text_of(files, "src/gen/attached.mjs")
  string.contains(attached, "name:'session_read'") |> should.be_true
  string.contains(attached, "path:'/api/session'") |> should.be_true
}

/// Handwritten db/queries/framework/*.sql takes 100% precedence over generated defaults.
pub fn handwritten_framework_sql_wins_test() {
  let header = "pub const targets: List(server.Target) = ["
  let custom_issue = "SELECT 'handwritten-session-issue' AS id;\n"
  let #(_, _, files) =
    generate_from(
      "gen/fixtures/lambda_target",
      [
        #(
          "src/server.gleam",
          "import yumemi/server",
          "import gleam/option.{None}\nimport yumemi/auth_text\nimport yumemi/server",
        ),
        #("src/server.gleam", header, shared_auth_decl <> "\n" <> header),
      ],
      [#("db/queries/framework/session_issue.sql", custom_issue)],
    )
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(sql, "handwritten-session-issue") |> should.be_true
}

/// F2 P1-1: article fixture with OwnHost auth & no handwritten gate.gleam emits 302 sign-in gate.mjs.
pub fn default_gate_302_emitted_for_authenticated_face_test() {
  let own_auth =
    "
import yumemi/auth_text

pub const auth: server.Auth = server.Auth(
  host: server.OwnHost(env: \"AUTH_HOST\"),
  cookie: server.HostOnly,
  methods: [server.Password(policy: server.default_password)],
  same_email: server.Separate,
  phone: None,
  mail: None,
  human: None,
  session_days: 30,
  clients: [],
  no_subject: server.Refuse,
  names: [],
  brand: server.Brand(name: \"Demo\", face: \"admin\", logo: None),
  texts: auth_text.ja,
  security_txt: None,
  short_tokens: None,
)
"
  let dir = copy_app("gen/fixtures/article")
  edit(
    dir,
    "src/server.gleam",
    "pub const attached:",
    own_auth <> "\npub const attached:",
  )
  |> should.be_true
  let assert Ok(#(files, _)) = yumemi_gen.generate(dir)
  remove_app(dir)
  let pairs = list.map(files, fn(f) { #(f.path, f.text) })
  let gate_mjs = text_of(pairs, "admin/src/gen/gate.mjs")
  string.contains(gate_mjs, "hostEnv: \"AUTH_HOST\"") |> should.be_true
  string.contains(gate_mjs, "type: \"sign-in\"") |> should.be_true
}

/// Real PostgreSQL + runtime checks (DDL idempotency, uuid->text upgrade, 0/1/2+ subjects,
/// multi-subject no auto-pick, credential_floor revokes session & grant, grant_revoke 2-arg/1-arg,
/// guardedDatabase 503 & Lambda string env cache, MCP_AUTHORIZATION_SERVER derivation, HostOnly cookie).
pub fn runtime_and_postgres_f3_check_test() {
  let out = run_check()
  let lines = string.split(out, "\n")
  lines
  |> list.filter(fn(line) { string.starts_with(line, "NG ") })
  |> should.equal([])
  let ok_lines =
    lines |> list.filter(fn(line) { string.starts_with(line, "ok ") })
  list.length(ok_lines) |> should.equal(17)
}

/// Multi-subject apps auto-complete SessionRead & SessionSubject (and avoid name collision via Yumemi prefix).
pub fn multi_subject_auto_completes_switch_subject_test() {
  let header = "pub const targets: List(server.Target) = ["
  let second_subject =
    "
import yumemi/party.{type PartyId}

pub const subject = True

pub type Second {
  Second(id: String, party: PartyId, name: String)
}

pub fn key(s: Second) -> String {
  s.id
}
"
  let #(_, _, files) =
    generate_from(
      "gen/fixtures/lambda_target",
      [
        #(
          "src/server.gleam",
          "import yumemi/server",
          "import gleam/option.{None}\nimport yumemi/auth_text\nimport yumemi/server",
        ),
        #("src/server.gleam", header, shared_auth_decl <> "\n" <> header),
        #(
          "src/server.gleam",
          "ReadSession(attached: \"fixture_session\"),",
          "",
        ),
      ],
      [
        #("src/entity/first.gleam", string.replace(second_subject, "Second", "First")),
        #("src/entity/second.gleam", second_subject),
      ],
    )
  let attached = text_of(files, "src/gen/attached.mjs")
  string.contains(attached, "name:'session_read'") |> should.be_true
  string.contains(attached, "name:'session_subject'") |> should.be_true
  string.contains(attached, "path:'/api/session/subject'") |> should.be_true
  let sql = text_of(files, "src/gen/sql.mjs")
  string.contains(sql, "auto_pick") |> should.be_false
}
