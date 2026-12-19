//// F10 ── yumemi 認証: Google OIDC / GitHub /user+/user/emails・same_email・link/unlink・疑似上流。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

@external(javascript, "./yumemi_auth_f10_check.mjs", "run_section")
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

/// 仕様整合性: Google/GitHub 宣言時に auth_sql_upstream.gleam の全 SQL が src/gen/auth/sql.mjs に出力される。
pub fn upstream_sql_generation_test() {
  let dir = copy_app("gen/fixtures/article")
  let auth_decl =
    "
pub const auth: server.Auth = server.Auth(
  host: server.SharedHost(entry: \"public\"),
  cookie: server.HostOnly,
  methods: [server.Password(policy: server.default_password), server.Google, server.GitHub],
  same_email: server.Merge,
  phone: None,
  mail: Some(server.Mail(binding: \"MAIL\", from: \"MAIL_FROM\", daily_budget: 200, zone: \"Asia/Tokyo\")),
  human: None,
  session_days: 14,
  clients: [],
  no_subject: server.Refuse,
  names: [server.ShowLogin, server.ShowName, server.ShowEmail],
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

  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)

  stop.worst(notes) |> should.equal(0)

  let pairs = list.map(files, fn(f) { #(f.path, f.text) })
  let auth_sql = text_of(pairs, "src/gen/auth/sql.mjs")
  list.each(
    [
      "auth/upstream_state_insert",
      "auth/upstream_state_consume",
      "auth/upstream_state_discard",
      "auth/upstream_signin_resolve",
      "auth/link_browser_check",
      "auth/link_list",
      "auth/link_attach",
      "auth/browser_update_session",
      "auth/unlink_identity",
    ],
    fn(key) { string.contains(auth_sql, key) |> should.be_true },
  )
}

/// 仕様整合性: Password のみのアプリでは auth_sql_upstream の SQL を出力しない。
pub fn password_only_omits_upstream_sql_test() {
  let dir = copy_app("gen/fixtures/article")
  let auth_decl =
    "
pub const auth: server.Auth = server.Auth(
  host: server.SharedHost(entry: \"public\"),
  cookie: server.HostOnly,
  methods: [server.Password(policy: server.default_password)],
  same_email: server.Separate,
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

  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)

  stop.worst(notes) |> should.equal(0)

  let pairs = list.map(files, fn(f) { #(f.path, f.text) })
  let auth_sql = text_of(pairs, "src/gen/auth/sql.mjs")
  string.contains(auth_sql, "auth/upstream_state_insert") |> should.be_false
  string.contains(auth_sql, "auth/unlink_identity") |> should.be_false
}

pub fn spec_consistency_test() {
  run_section("spec_consistency") |> should.equal("")
}

pub fn critical_detection_test() {
  run_section("critical_detection") |> should.equal("")
}

pub fn functional_completeness_test() {
  run_section("functional_completeness") |> should.equal("")
}
