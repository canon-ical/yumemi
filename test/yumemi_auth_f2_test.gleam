//// yumemi 認証 F2 ── App Cookie HostOnly / SharedHost Cookie 剥がし /
//// OwnHost COOKIE_DOMAIN 親子検査 / 既定門 302 誘導 の検証。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import simplifile
import yumemi/auth_text
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/gate as gate_emit
import yumemi/gen/model
import yumemi/gen/reader/gate

@external(javascript, "./yumemi_auth_f2_check.mjs", "f2_check")
fn f2_check() -> String

@external(javascript, "./yumemi_auth_f2_check.mjs", "run_gate_scenarios")
fn run_gate_scenarios(
  own_host_gate: String,
  shared_host_gate: String,
  shared_other_face_gate: String,
) -> String

fn base_auth(host: model.AuthHost, no_subject: model.NoSubject) -> model.Auth {
  model.Auth(
    host: host,
    cookie: model.CookieDomain(env: "COOKIE_DOMAIN"),
    methods: [
      model.PasswordMethod(policy: model.PasswordPolicy(
        memory_kib: 19_456,
        iterations: 2,
        parallelism: 1,
        lock_failures: 5,
        lock_seconds: 900,
        min_length: 6,
        max_length: 256,
        require_letter_and_digit: True,
      )),
    ],
    same_email: model.Separate,
    same_email_missing: False,
    phone: None,
    mail: Some(model.Mail(
      binding: "MAIL",
      from: "MAIL_FROM",
      daily_budget: 1000,
      zone: "Asia/Tokyo",
    )),
    human: None,
    session_days: 30,
    clients: [],
    no_subject: no_subject,
    names: [model.ShowLogin],
    brand: model.Brand(name: "TestApp", face: "www", logo: None),
    texts: auth_text.ja,
    security_txt: None,
    short_tokens: None,
  )
}

fn entry(
  name: String,
  admit: model.Admit,
  subject: model.EntrySubjects,
  credential: model.Credential,
) -> model.Entry {
  model.Entry(
    name: name,
    prefix: "/api",
    admit: admit,
    subject: subject,
    services: model.AllServices,
    credential: credential,
  )
}

fn assert_all_ok(out: String) {
  let lines =
    string.split(out, "\n")
    |> list.filter(fn(line) { string.trim(line) != "" })
  list.is_empty(lines) |> should.be_false
  string.contains(out, "NG ") |> should.be_false
  string.contains(out, "STDERR") |> should.be_false
}

// ── 仕様整合性 ─────────────────────────────────────────────────────────────

pub fn auth_none_gate_output_is_byte_identical_test() {
  let entries = [
    entry(
      "www",
      model.AuthenticatedAdmit,
      model.NamedEntrySubjects(["Muse"]),
      model.SessionCredential,
    ),
  ]
  let #(read, notes) =
    gate.read("www", [], [], entries, ["/dashboard"], Some("/api/session"))
  notes |> should.equal([])
  let plain =
    gate_emit.text_with(
      "// header",
      read,
      ["/dashboard"],
      False,
      gate_emit.StandardFailure,
      None,
    )
  let with_none_auth =
    gate_emit.text_with_auth(
      "// header",
      read,
      None,
      "www",
      entries,
      ["muse"],
      ["/dashboard"],
      False,
      gate_emit.StandardFailure,
      None,
    )
  with_none_auth |> should.equal(plain)
}

pub fn handwritten_gate_takes_precedence_over_auth_default_test() {
  let entries = [
    entry(
      "www",
      model.AuthenticatedAdmit,
      model.NamedEntrySubjects(["Muse"]),
      model.SessionCredential,
    ),
  ]
  let handwritten =
    gate.Gate(
      declared: True,
      sign_in_path: "/custom/login",
      sign_in_fallback: "https://custom.example",
      rules: [
        gate.Rule(pages: [gate.Every], except: [], checks: [
          gate.SignedIn(gate.Deny(401, "login")),
        ]),
      ],
      redirects: [],
      csp: [],
      pageview: None,
      session_path: Some("/api/session"),
    )
  let auth = Some(base_auth(model.OwnHost("AUTH_HOST"), model.RefuseNoSubject))
  let #(resolved, host_env) =
    gate_emit.auth_default_gate(handwritten, auth, "www", entries, ["muse"], [
      "/dashboard",
    ])
  resolved |> should.equal(handwritten)
  host_env |> should.equal(None)
  let plain =
    gate_emit.text_with(
      "// header",
      handwritten,
      ["/dashboard"],
      False,
      gate_emit.StandardFailure,
      None,
    )
  let with_auth =
    gate_emit.text_with_auth(
      "// header",
      handwritten,
      auth,
      "www",
      entries,
      ["muse"],
      ["/dashboard"],
      False,
      gate_emit.StandardFailure,
      None,
    )
  with_auth |> should.equal(plain)
}

/// `auth == None` の既存 `gen/fixtures` を今の生成器で生成し直し、出る `gate.mjs` が commit 済みの字と 1 バイトも違わないこと
/// (生成に失敗する fixture は F1 の試験と同じく対象外)。
pub fn auth_none_fixtures_gate_mjs_are_byte_identical_test() {
  let assert Ok(names) = simplifile.read_directory("gen/fixtures")
  let compared =
    list.flat_map(names, fn(name) {
      let dir = "gen/fixtures/" <> name
      case simplifile.is_directory(dir) {
        Ok(True) ->
          case yumemi_gen.generate(dir) {
            Ok(#(files, _)) ->
              list.filter_map(files, fn(file) {
                case string.ends_with(file.path, "/gate.mjs") {
                  True -> {
                    let path = dir <> "/" <> file.path
                    Ok(#(path, simplifile.read(path) == Ok(file.text)))
                  }
                  False -> Error(Nil)
                }
              })
            Error(_) -> []
          }
        _ -> []
      }
    })
  compared |> list.is_empty |> should.be_false
  compared
  |> list.filter(fn(pair) { !pair.1 })
  |> list.map(fn(pair) { pair.0 })
  |> should.equal([])
}

// ── Critical 検出性 (Node ランタイム検証) ──────────────────────────────────

pub fn runtime_cookie_domain_strip_and_own_host_checks_test() {
  assert_all_ok(f2_check())
}

// ── 機能充足性 (生成 gate.mjs 実実行 + 構造検証) ──────────────────────────

pub fn generated_default_gates_redirect_and_exempt_welcome_test() {
  let routes = ["/dashboard", "/welcome"]
  let www_entries = [
    entry(
      "www",
      model.AuthenticatedAdmit,
      model.NamedEntrySubjects(["Muse"]),
      model.SessionCredential,
    ),
  ]
  let #(www_read, _) =
    gate.read("www", [], [], www_entries, routes, Some("/api/session"))

  let own_auth =
    Some(base_auth(
      model.OwnHost("AUTH_HOST"),
      model.SendToNoSubject("/welcome"),
    ))
  let own_js =
    gate_emit.text_with_auth(
      "// own",
      www_read,
      own_auth,
      "www",
      www_entries,
      ["muse"],
      routes,
      False,
      gate_emit.StandardFailure,
      None,
    )
  own_js |> string.contains("hostEnv: \"AUTH_HOST\"") |> should.be_true

  let shared_auth =
    Some(base_auth(model.SharedHost("www"), model.SendToNoSubject("/welcome")))
  let shared_js =
    gate_emit.text_with_auth(
      "// shared",
      www_read,
      shared_auth,
      "www",
      www_entries,
      ["muse"],
      routes,
      False,
      gate_emit.StandardFailure,
      None,
    )
  shared_js |> string.contains("hostEnv:") |> should.be_false
  shared_js
  |> string.contains("location: \"/auth/sign-in\", param: \"return\"")
  |> should.be_true

  let pay_entries = [
    entry(
      "pay",
      model.AuthenticatedAdmit,
      model.NamedEntrySubjects(["Muse"]),
      model.SessionMcpCredential,
    ),
  ]
  let #(pay_read, _) =
    gate.read("pay", [], [], pay_entries, routes, Some("/api/session"))
  let shared_other_auth =
    Some(base_auth(model.SharedHost("web"), model.RefuseNoSubject))
  let shared_other_js =
    gate_emit.text_with_auth(
      "// shared-other",
      pay_read,
      shared_other_auth,
      "pay",
      pay_entries,
      ["muse"],
      routes,
      False,
      gate_emit.StandardFailure,
      None,
    )
  shared_other_js |> string.contains("hostEnv: \"WEB_HOST\"") |> should.be_true

  assert_all_ok(run_gate_scenarios(own_js, shared_js, shared_other_js))
}

pub fn any_subject_with_send_to_exempts_onboard_path_test() {
  let routes = ["/dashboard", "/welcome"]
  let entries = [
    entry(
      "www",
      model.AuthenticatedAdmit,
      model.AnyEntrySubject,
      model.SessionCredential,
    ),
  ]
  let #(read, _) =
    gate.read("www", [], [], entries, routes, Some("/api/session"))
  let auth =
    Some(base_auth(model.SharedHost("www"), model.SendToNoSubject("/welcome")))
  let #(resolved, host_env) =
    gate_emit.auth_default_gate(
      read,
      auth,
      "www",
      entries,
      ["muse", "fan"],
      routes,
    )
  host_env |> should.equal(None)
  resolved.rules
  |> should.equal([
    gate.Rule(pages: [gate.Every], except: [], checks: [
      gate.SignedIn(gate.RedirectBack("/auth/sign-in", "return")),
    ]),
    gate.Rule(pages: [gate.Every], except: [gate.Exact("/welcome")], checks: [
      gate.SubjectKind(["muse", "fan"], gate.RedirectBack("/welcome", "return")),
    ]),
  ])
}

pub fn api_key_or_anonymous_entry_is_unchanged_under_auth_test() {
  let entries = [
    entry(
      "api",
      model.AuthenticatedAdmit,
      model.AnyEntrySubject,
      model.ApiKeyCredential,
    ),
    entry(
      "public",
      model.AnonymousAdmit,
      model.AnyEntrySubject,
      model.SessionCredential,
    ),
  ]
  let auth = Some(base_auth(model.OwnHost("AUTH_HOST"), model.RefuseNoSubject))
  let #(api_read, _) =
    gate.read("api", [], [], entries, ["/"], Some("/api/session"))
  let #(api_res, api_host) =
    gate_emit.auth_default_gate(api_read, auth, "api", entries, ["muse"], ["/"])
  api_res |> should.equal(api_read)
  api_host |> should.equal(None)

  let #(pub_read, _) = gate.read("public", [], [], entries, ["/"], None)
  let #(pub_res, pub_host) =
    gate_emit.auth_default_gate(pub_read, auth, "public", entries, ["muse"], [
      "/",
    ])
  pub_res |> should.equal(pub_read)
  pub_host |> should.equal(None)
}
