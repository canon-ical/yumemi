//// F1 ── yumemi 認証の宣言語彙・公開型・構文解析・停止条文(Articles 92〜104)。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import glance
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import simplifile
import yumemi/auth
import yumemi/auth_text
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/auth_notes
import yumemi/gen/face
import yumemi/gen/model
import yumemi/gen/reader/server as server_reader
import yumemi/gen/source.{type Unit, Unit}
import yumemi/gen/stop
import yumemi/party
import yumemi/server
import yumemi/time

fn unit(path: String, src: String) -> Unit {
  let assert Ok(module) = glance.module(src)
  Unit(path: path, text: src, module: module)
}

fn read_server(src: String) -> Result(server_reader.Read, String) {
  server_reader.read([unit("server", src)])
}

fn has_note(notes: List(stop.Note), article: Int, class: stop.Class) -> Bool {
  let needle = "(article " <> string.inspect(article) <> ")"
  list.any(notes, fn(n) { n.class == class && string.contains(n.text, needle) })
}

fn base_auth() -> model.Auth {
  model.Auth(
    host: model.OwnHost(env: "AUTH_HOST"),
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
      model.GoogleMethod,
      model.GitHubMethod,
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
    no_subject: model.RefuseNoSubject,
    names: [model.ShowLogin, model.ShowName, model.ShowEmail],
    brand: model.Brand(name: "TestApp", face: "public", logo: None),
    texts: auth_text.ja,
    security_txt: None,
    short_tokens: None,
  )
}

fn base_entry(
  name: String,
  prefix: String,
  cred: model.Credential,
) -> model.Entry {
  model.Entry(
    name: name,
    prefix: prefix,
    admit: model.AnonymousAdmit,
    subject: model.AnyEntrySubject,
    services: model.AllServices,
    credential: cred,
  )
}

fn base_app(auth_cfg: option.Option(model.Auth)) -> model.App {
  model.App(
    value_types: [],
    entities: [],
    collections: [],
    services: [],
    arrows: [],
    reverse_arrows: [],
    clauses: [],
    entries: [base_entry("public", "/api", model.SessionCredential)],
    attached: [],
    server: model.Server(..model.empty_server(), auth: auth_cfg),
    handwritten_verbs: [],
    manual_verbs: [],
    moved: [],
  )
}

fn base_ctx() -> auth_notes.Context {
  auth_notes.Context(
    ..auth_notes.empty_context(),
    entry_pages: [#("public", face.AllPages)],
    face_dirs: [#("public", "public")],
    face_page_routes: [#("public", ["/", "/sign-in"])],
  )
}

// ── 1. 仕様整合性 ───────────────────────────────────────────────────────────

pub fn default_constants_match_spec_test() {
  server.default_password
  |> should.equal(server.PasswordPolicy(
    memory_kib: 19_456,
    iterations: 2,
    parallelism: 1,
    lock_failures: 5,
    lock_seconds: 900,
    min_length: 6,
    max_length: 256,
    require_letter_and_digit: True,
  ))
  list.length(server.every_send) |> should.equal(7)
  server.every_send
  |> should.equal([
    server.SignUpGate,
    server.SignInGate,
    server.ResetRequestGate,
    server.VerifyResendGate,
    server.ResetResendGate,
    server.PhoneSendGate,
    server.PhoneResendGate,
  ])
}

pub fn reader_reads_musearch_style_with_spreads_and_aliases_test() {
  let src =
    "
import gleam/option.{None, Some}
import yumemi/auth_text as t
import yumemi/server as s

const custom_texts = t.Texts(
  ..t.ja,
  footer_note: Some(\"18歳未満の方はご利用いただけません。\"),
  entry_labels: [#(\"muse\", \"嬢面\")],
  reasons: [t.ReasonBanner(key: \"closed\", message: \"停止中\", hide_links: [\"/auth/sign-up\"])],
)

pub const auth: s.Auth = s.Auth(
  host: s.OwnHost(env: \"AUTH_HOST\"),
  cookie: s.CookieDomain(env: \"COOKIE_DOMAIN\"),
  methods: [
    s.Password(policy: s.PasswordPolicy(..s.default_password, min_length: 8)),
    s.Google,
    s.GitHub,
  ],
  same_email: s.Separate,
  phone: Some(s.FirebasePhone(
    project_id: \"FB_PROJECT\",
    api_key: \"FB_KEY\",
    daily_budget: \"SMS_DAILY_BUDGET\",
    allowed_prefixes: [\"+8170\", \"+8180\", \"+8190\"],
    required: \"PHONE_REQUIRED\",
    after_email: True,
    test_numbers: Some(\"SMS_TEST_NUMBERS\"),
  )),
  mail: Some(s.Mail(binding: \"MAIL\", from: \"MAIL_FROM\", daily_budget: 500, zone: \"Asia/Tokyo\")),
  human: Some(s.HumanCheck(on: s.every_send, site_key: \"TURNSTILE_SITE_KEY\")),
  session_days: 30,
  clients: [
    s.Dcr(entries: [\"mcp\"], redirects: \"DCR_REDIRECTS\"),
    s.Cimd(entries: [\"mcp\"], redirects: \"CIMD_REDIRECTS\", refuse_domains: [\"REFUSE_DOMAINS\"]),
    s.Static(id: \"first-party\", name: \"First Party\", redirects: s.Loopback, secret: Some(\"STATIC_SECRET\"), entries: [\"ops\"]),
  ],
  no_subject: s.SendTo(path: \"/register\"),
  names: [s.ShowLogin, s.ShowName],
  brand: s.Brand(name: \"MuseArch\", face: \"public\", logo: Some(\"logo.svg\")),
  texts: custom_texts,
  security_txt: Some(s.SecurityTxt(contact: \"mailto:sec@example.com\", expires: \"2027-01-01T00:00:00Z\", languages: \"ja, en\")),
  short_tokens: None,
)
"
  let assert Ok(read) = read_server(src)
  let assert Some(a) = read.server.auth
  a.same_email |> should.equal(model.Separate)
  a.same_email_missing |> should.be_false
  a.host |> should.equal(model.OwnHost(env: "AUTH_HOST"))
  a.cookie |> should.equal(model.CookieDomain(env: "COOKIE_DOMAIN"))
  a.session_days |> should.equal(30)
  a.texts.footer_note |> should.equal(Some("18歳未満の方はご利用いただけません。"))
  a.texts.lang |> should.equal("ja")
  a.texts.entry_labels |> should.equal([#("muse", "嬢面")])
  list.length(a.texts.reasons) |> should.equal(1)
  case a.methods {
    [model.PasswordMethod(p), model.GoogleMethod, model.GitHubMethod] -> {
      p.memory_kib |> should.equal(19_456)
      p.min_length |> should.equal(8)
    }
    _ -> should.fail()
  }
  case a.human {
    Some(model.HumanCheck(on: gates, site_key: sk)) -> {
      list.length(gates) |> should.equal(7)
      sk |> should.equal("TURNSTILE_SITE_KEY")
    }
    _ -> should.fail()
  }
}

pub fn reader_reads_dleam_style_and_positional_args_test() {
  let src =
    "
import gleam/option.{None, Some}
import yumemi/auth_text
import yumemi/server

pub const auth: server.Auth = server.Auth(
  server.SharedHost(\"app\"),
  server.HostOnly,
  [server.Google, server.GitHub],
  server.Merge,
  None,
  None,
  None,
  14,
  [server.IdentityClient(\"/oauth/access\", \"ACCESS_ID\", \"ACCESS_SECRET\", \"ACCESS_REDIRECT\")],
  server.Refuse,
  [server.ShowEmail],
  server.Brand(\"Dleam\", \"app\", None),
  auth_text.ja,
  None,
  Some(server.ShortTokens(
    \"KEK_IDP\",
    Some(server.TokenExchange(\"urn:dleam:ex\", 300, \"dleam-api\", server.HttpsSubdomain(\"TENANT_DOMAIN\", server.LowerAlnum(12)))),
    Some(server.ViewerToken(\"VIEWER_DOMAIN\", \"/viewer/callback\", \"urn:dleam:vw\", 600)),
  )),
)
"
  let assert Ok(read) = read_server(src)
  let assert Some(a) = read.server.auth
  a.host |> should.equal(model.SharedHost(entry: "app"))
  a.cookie |> should.equal(model.HostOnly)
  a.same_email |> should.equal(model.Merge)
  a.session_days |> should.equal(14)
  case a.clients {
    [model.IdentityClient(path: p, ..)] -> p |> should.equal("/oauth/access")
    _ -> should.fail()
  }
  case a.short_tokens {
    Some(model.ShortTokens(
      kek: "KEK_IDP",
      exchange: Some(model.TokenExchange(
        audience: model.HttpsSubdomain("TENANT_DOMAIN", model.LowerAlnum(12)),
        ..,
      )),
      viewer: Some(model.ViewerToken(callback_path: "/viewer/callback", ..)),
    )) -> Nil
    _ -> should.fail()
  }
}

pub fn reader_marks_missing_same_email_for_article_93_test() {
  let src =
    "
import gleam/option.{None}
import yumemi/auth_text
import yumemi/server

pub const auth: server.Auth = server.Auth(
  host: server.SharedHost(entry: \"public\"),
  cookie: server.HostOnly,
  methods: [server.Google],
  phone: None,
  mail: None,
  human: None,
  session_days: 30,
  clients: [],
  no_subject: server.Refuse,
  names: [],
  brand: server.Brand(name: \"App\", face: \"public\", logo: None),
  texts: auth_text.ja,
  security_txt: None,
  short_tokens: None,
)
"
  let assert Ok(read) = read_server(src)
  let assert Some(a) = read.server.auth
  a.same_email_missing |> should.be_true
  let notes = auth_notes.notes(base_app(Some(a)), base_ctx())
  has_note(notes, 93, stop.Missing) |> should.be_true
}

pub fn auth_none_leaves_existing_fixtures_untouched_test() {
  auth_notes.notes(base_app(None), base_ctx()) |> should.equal([])
  let assert Ok(entries) = simplifile.read_directory("gen/fixtures")
  list.each(entries, fn(name) {
    let dir = "gen/fixtures/" <> name
    case simplifile.is_directory(dir) {
      Ok(True) -> {
        case yumemi_gen.generate(dir) {
          Ok(#(files, notes)) -> {
            // auth == None の既存 fixture に Article 92〜104 の診断が一切混入しないこと
            list.any(notes, fn(n) {
              string.contains(n.text, "(article 92)")
              || string.contains(n.text, "(article 93)")
              || string.contains(n.text, "(article 94)")
              || string.contains(n.text, "(article 95)")
              || string.contains(n.text, "(article 96)")
              || string.contains(n.text, "(article 97)")
              || string.contains(n.text, "(article 98)")
              || string.contains(n.text, "(article 99)")
              || string.contains(n.text, "(article 100)")
              || string.contains(n.text, "(article 101)")
              || string.contains(n.text, "(article 102)")
              || string.contains(n.text, "(article 103)")
              || string.contains(n.text, "(article 104)")
            })
            |> should.be_false
            // auth 関連ファイルが一切生成されないこと
            list.any(files, fn(f) {
              string.starts_with(f.path, "src/gen/auth/")
              || string.starts_with(f.path, "db/auth/")
            })
            |> should.be_false
          }
          Error(_) -> Nil
        }
      }
      _ -> Nil
    }
  })
}

// ── 2. Critical 検出性 (Articles 92〜104) ───────────────────────────────────

pub fn article_92_detects_methods_session_policy_and_names_test() {
  let a =
    model.Auth(
      ..base_auth(),
      methods: [
        model.PasswordMethod(model.PasswordPolicy(
          memory_kib: 1024,
          iterations: 0,
          parallelism: 20,
          lock_failures: 0,
          lock_seconds: 0,
          min_length: 10,
          max_length: 8,
          require_letter_and_digit: True,
        )),
        model.GoogleMethod,
        model.GoogleMethod,
      ],
      session_days: 400,
      names: [model.ShowLogin, model.ShowLogin],
    )
  let notes = auth_notes.notes(base_app(Some(a)), base_ctx())
  has_note(notes, 92, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "session_days") })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "memory_kib") })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "auth.names") })
  |> should.be_true
  let empty_methods = model.Auth(..base_auth(), methods: [])
  has_note(
    auth_notes.notes(base_app(Some(empty_methods)), base_ctx()),
    92,
    stop.Conflict,
  )
  |> should.be_true
}

pub fn article_93_detects_missing_same_email_test() {
  let a = model.Auth(..base_auth(), same_email_missing: True)
  let notes = auth_notes.notes(base_app(Some(a)), base_ctx())
  has_note(notes, 93, stop.Missing) |> should.be_true
  stop.worst(notes) |> should.equal(3)
}

pub fn article_94_detects_host_cookie_and_reserved_paths_test() {
  let a = model.Auth(..base_auth(), cookie: model.HostOnly)
  has_note(auth_notes.notes(base_app(Some(a)), base_ctx()), 94, stop.Conflict)
  |> should.be_true

  let shared = model.Auth(..base_auth(), host: model.SharedHost("api_only"))
  let app =
    model.App(..base_app(Some(shared)), entries: [
      base_entry("public", "/auth/custom", model.SessionCredential),
      base_entry("api_only", "/v1", model.ApiKeyCredential),
    ])
  let notes = auth_notes.notes(app, base_ctx())
  has_note(notes, 94, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "SharedHost") })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "overlaps the IdP reserved") })
  |> should.be_true
}

pub fn article_95_detects_missing_or_invalid_mail_test() {
  let a1 = model.Auth(..base_auth(), mail: None)
  has_note(auth_notes.notes(base_app(Some(a1)), base_ctx()), 95, stop.Conflict)
  |> should.be_true

  let a2 =
    model.Auth(
      ..base_auth(),
      mail: Some(model.Mail("MAIL", "MAIL_FROM", -1, "")),
    )
  has_note(auth_notes.notes(base_app(Some(a2)), base_ctx()), 95, stop.Conflict)
  |> should.be_true
}

pub fn article_96_detects_human_without_challenge_and_bad_gates_test() {
  let a =
    model.Auth(
      ..base_auth(),
      human: Some(model.HumanCheck(
        on: [model.SignUpGate, model.SignUpGate],
        site_key: "SITE_KEY",
      )),
    )
  let notes = auth_notes.notes(base_app(Some(a)), base_ctx())
  has_note(notes, 96, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "pub const challenge") })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "SignUpGate") })
  |> should.be_true
}

pub fn article_97_detects_bad_phone_prefixes_and_missing_phone_test() {
  let a1 =
    model.Auth(
      ..base_auth(),
      phone: Some(model.FirebasePhone(
        project_id: "FB_PROJECT",
        api_key: "FB_KEY",
        daily_budget: "SMS_BUDGET",
        allowed_prefixes: ["090"],
        required: "PHONE_REQ",
        after_email: True,
        test_numbers: None,
      )),
    )
  has_note(auth_notes.notes(base_app(Some(a1)), base_ctx()), 97, stop.Conflict)
  |> should.be_true

  let base = base_app(Some(base_auth()))
  let with_port =
    model.App(
      ..base,
      server: model.Server(..base.server, connectors: [
        model.Connector("idp", [
          model.AuthCallPort("check_start", model.AuthCheckStart),
        ]),
      ]),
    )
  has_note(auth_notes.notes(with_port, base_ctx()), 97, stop.Conflict)
  |> should.be_true
}

pub fn article_98_detects_mcp_client_mismatch_mix_and_identity_path_test() {
  let base = base_app(Some(base_auth()))
  let app =
    model.App(
      ..base,
      entries: [
        base_entry("public", "/api", model.SessionCredential),
        base_entry("mcp", "/mcp", model.SessionMcpCredential),
      ],
      server: model.Server(
        ..base.server,
        auth: Some(
          model.Auth(..base_auth(), clients: [
            model.DcrClient(["mcp"], "DCR_REDIR"),
            model.DcrClient(["mcp"], "DCR_REDIR2"),
            model.StaticClient(
              "bad id!",
              "",
              model.FixedRedirectUris([]),
              None,
              ["mcp"],
            ),
            model.IdentityClient(
              "/oauth/authorize",
              "ID_CID",
              "ID_SEC",
              "ID_REDIR",
            ),
          ]),
        ),
      ),
    )
  let notes = auth_notes.notes(app, base_ctx())
  has_note(notes, 98, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "shares entry \"mcp\"") })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "IdentityClient path") })
  |> should.be_true
}

pub fn article_99_detects_brand_svg_xss_send_to_and_security_txt_test() {
  let a =
    model.Auth(
      ..base_auth(),
      brand: model.Brand("App", "public", Some("logo.svg")),
      no_subject: model.SendToNoSubject("/auth/bad"),
      security_txt: Some(model.SecurityTxt("http://bad\nline", "", "ja")),
    )
  let ctx_script =
    auth_notes.Context(
      ..base_ctx(),
      file_exists: fn(_) { True },
      read_file: fn(_) { Ok("<svg><script>alert(1)</script></svg>") },
    )
  let notes_script = auth_notes.notes(base_app(Some(a)), ctx_script)
  has_note(notes_script, 99, stop.Conflict) |> should.be_true
  list.any(notes_script, fn(n) { string.contains(n.text, "script-free .svg") })
  |> should.be_true
  list.any(notes_script, fn(n) { string.contains(n.text, "SendTo") })
  |> should.be_true
  list.any(notes_script, fn(n) { string.contains(n.text, "security_txt") })
  |> should.be_true

  let ctx_onload =
    auth_notes.Context(
      ..base_ctx(),
      file_exists: fn(_) { True },
      read_file: fn(_) { Ok("<svg onload=\"alert(1)\"></svg>") },
    )
  let clean_auth =
    model.Auth(
      ..base_auth(),
      brand: model.Brand("App", "public", Some("logo.svg")),
    )
  has_note(
    auth_notes.notes(base_app(Some(clean_auth)), ctx_onload),
    99,
    stop.Conflict,
  )
  |> should.be_true

  // content= 等は誤検知しない
  let ctx_safe =
    auth_notes.Context(
      ..base_ctx(),
      file_exists: fn(_) { True },
      read_file: fn(_) {
        Ok("<svg content=\"ok\" viewBox=\"0 0 10 10\"></svg>")
      },
    )
  auth_notes.notes(base_app(Some(clean_auth)), ctx_safe) |> should.equal([])

  // ロゴ不在は Missing (exit 3)
  let ctx_missing =
    auth_notes.Context(..base_ctx(), file_exists: fn(_) { False })
  has_note(
    auth_notes.notes(base_app(Some(clean_auth)), ctx_missing),
    99,
    stop.Missing,
  )
  |> should.be_true
}

pub fn article_100_detects_short_tokens_violations_test() {
  let empty =
    model.Auth(
      ..base_auth(),
      short_tokens: Some(model.ShortTokens("KEK_IDP", None, None)),
    )
  has_note(
    auth_notes.notes(base_app(Some(empty)), base_ctx()),
    100,
    stop.Conflict,
  )
  |> should.be_true

  let dup_typ =
    model.Auth(
      ..base_auth(),
      short_tokens: Some(model.ShortTokens(
        "KEK_IDP",
        Some(model.TokenExchange(
          "same",
          0,
          "",
          model.HttpsSubdomain("DOM", model.LowerAlnum(0)),
        )),
        Some(model.ViewerToken("VDOM", "no-slash", "same", 99_999)),
      )),
    )
  let notes = auth_notes.notes(base_app(Some(dup_typ)), base_ctx())
  has_note(notes, 100, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "share typ") })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "ttl_seconds") })
  |> should.be_true
}

pub fn article_101_detects_subject_entity_and_auth_schema_test() {
  let bad_subject =
    model.Entity(
      module: "staff",
      name: "Staff",
      type_name: "Staff",
      table: "staff",
      schema: "app",
      props: [],
      fields: [],
      verb_fields: [],
      phases: [],
      key_prop: "a",
      key_column: "a",
      key_props: ["a", "b"],
      key_columns: ["a", "b"],
      key_type: None,
      path_key_type: None,
      path_key_props: [],
      collection: "staff",
      subject: True,
      edges: [],
      verbs: [],
      handwritten_verbs: [],
      manual_verbs: [],
      ordered_by: None,
      upsert_key: [],
      auto_key: [],
    )
  let base = base_app(Some(base_auth()))
  let app =
    model.App(
      ..base,
      entities: [bad_subject],
      server: model.Server(..base.server, storage: [
        model.InSchema("note", "auth"),
      ]),
    )
  let notes = auth_notes.notes(app, base_ctx())
  has_note(notes, 101, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "PartyId") })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "reserved IdP schema") })
  |> should.be_true
}

pub fn article_102_detects_env_invalid_lambda_reserved_and_collisions_test() {
  let base = base_app(Some(base_auth()))
  let a =
    model.Auth(
      ..base_auth(),
      host: model.OwnHost("PEPPER"),
      mail: Some(model.Mail("SAME", "SAME", 10, "Asia/Tokyo")),
      human: Some(model.HumanCheck([model.SignUpGate], "CH_SECRET")),
      short_tokens: Some(model.ShortTokens(
        "KEK_IDP",
        Some(model.TokenExchange(
          "urn:ex",
          60,
          "actor",
          model.HttpsHostFromEnv("AWS_SECRET"),
        )),
        None,
      )),
    )
  let app =
    model.App(
      ..base,
      server: model.Server(
        ..base.server,
        auth: Some(a),
        targets: Some([model.LambdaTarget([])]),
        challenge: Some(model.Challenge("token", "CH_SECRET", "CH_PROV")),
      ),
    )
  let notes = auth_notes.notes(app, base_ctx())
  has_note(notes, 102, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "PEPPER") }) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "AWS_SECRET") })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "SAME") }) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "CH_SECRET") })
  |> should.be_true
  // KEK_IDP の short_tokens.kek 共用は許可される
  list.any(notes, fn(n) { string.contains(n.text, "KEK_IDP") })
  |> should.be_false

  // 同じ種類(vars)の名を複数の欄で共用するのは止めない(spec-06 の Dleam の宣言の形)
  let shared =
    model.Auth(
      ..base_auth(),
      clients: [
        model.DcrClient(["public"], "OAUTH_REDIRECT_URIS"),
        model.CimdClient(["public"], "OAUTH_REDIRECT_URIS", [
          "TENANT_DOMAIN", "VIEWER_DOMAIN",
        ]),
      ],
      short_tokens: Some(model.ShortTokens(
        "KEK_IDP",
        Some(model.TokenExchange(
          "urn:ex",
          60,
          "actor",
          model.HttpsSubdomain("TENANT_DOMAIN", model.LowerAlnum(12)),
        )),
        Some(model.ViewerToken("VIEWER_DOMAIN", "/cb", "urn:vw", 600)),
      )),
    )
  let shared_app =
    model.App(
      ..base,
      entries: [base_entry("public", "/api", model.SessionMcpCredential)],
      server: model.Server(..base.server, auth: Some(shared)),
    )
  has_note(auth_notes.notes(shared_app, base_ctx()), 102, stop.Conflict)
  |> should.be_false
}

pub fn article_103_detects_ports_without_auth_and_destructive_access_test() {
  let base_no_auth = base_app(None)
  let without_auth =
    model.App(
      ..base_no_auth,
      server: model.Server(..base_no_auth.server, connectors: [
        model.Connector("idp", [
          model.AuthCallPort("erase_now", model.AuthEraseCall),
        ]),
      ]),
    )
  has_note(auth_notes.notes(without_auth, base_ctx()), 103, stop.Conflict)
  |> should.be_true

  let svc_src =
    "
import gen/connector/idp
pub fn run(p) {
  let _ = idp.erase_now(p)
  let _ = idp.erase_later(p)
  Nil
}
"
  let mk_svc = fn(name, effect, subjects) {
    model.Service(
      module: name,
      out_type: None,
      params: [],
      queries: [],
      args: [],
      allow_module: None,
      subjects: subjects,
      effect: effect,
      faces: [],
      faces_declared: False,
    )
  }
  let base = base_app(Some(base_auth()))
  let app =
    model.App(
      ..base,
      services: [
        mk_svc("bad_read", model.ReadEffect, [model.SubjectParty]),
        mk_svc("ok_system", model.WriteEffect, [model.SubjectSystem]),
      ],
      server: model.Server(..base.server, connectors: [
        model.Connector("idp", [
          model.AuthCallPort("erase_now", model.AuthEraseCall),
          model.AuthTaskPort("erase_later", model.AuthErase),
        ]),
      ]),
    )
  let ctx =
    auth_notes.Context(..base_ctx(), units: [
      unit("service/bad_read", svc_src),
      unit("service/ok_system", svc_src),
    ])
  let notes = auth_notes.notes(app, ctx)
  has_note(notes, 103, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "bad_read: Read Service") })
  |> should.be_true
  list.any(notes, fn(n) {
    string.contains(n.text, "bad_read: synchronous destructive")
  })
  |> should.be_true
  // allow: [System] の Service は許可される
  list.any(notes, fn(n) { string.contains(n.text, "ok_system") })
  |> should.be_false
}

pub fn article_104_detects_misplaced_auth_and_missing_session_entry_test() {
  let base = base_app(Some(base_auth()))
  let app =
    model.App(..base, entries: [
      base_entry("api", "/v1", model.ApiKeyCredential),
    ])
  let ctx =
    auth_notes.Context(..base_ctx(), units: [
      unit("entry", "pub const auth = 1"),
    ])
  let notes = auth_notes.notes(app, ctx)
  has_note(notes, 104, stop.Conflict) |> should.be_true
  list.any(notes, fn(n) {
    string.contains(n.text, "entry.gleam: pub const auth")
  })
  |> should.be_true
  list.any(notes, fn(n) { string.contains(n.text, "no Session or SessionMcp") })
  |> should.be_true
}

// ── 3. 機能充足性 ───────────────────────────────────────────────────────────

pub fn auth_public_types_and_helpers_work_test() {
  let assert Ok(pid) = party.parse("p_1")
  let assert Ok(dt) = time.datetime("2026-12-20T00:00:00Z")

  auth.provider_to_string(auth.GoogleProvider) |> should.equal("google")
  auth.provider_to_string(auth.GitHubProvider) |> should.equal("github")
  auth.provider_from_string("google") |> should.equal(Ok(auth.GoogleProvider))
  auth.provider_from_string("github") |> should.equal(Ok(auth.GitHubProvider))
  auth.provider_from_string("other") |> should.equal(Error(Nil))

  let v1 = auth.Verification(True, False, True, None, [auth.GoogleProvider])
  auth.verified(v1) |> should.be_false
  let v2 = auth.Verification(True, True, True, Some(dt), [auth.GitHubProvider])
  auth.verified(v2) |> should.be_true

  let _ = auth.ByEmail("a@b.c", True)
  let _ = auth.ByGitHubLogin("octocat")
  let _ = auth.Account(pid, False)
  let _ = auth.PartyInfo([auth.GoogleProvider], True, None, None, None, True)
  let _ = auth.Invited(pid, "AAAA-BBBB-CCCC")
  let _ = auth.Bound(pid)
  let _ = auth.MailTaken
  let _ = auth.Notice
  let _ = auth.Transactional
  let _ = auth.MailSent
  let _ = auth.MailSkipped
  let _ = auth.MailFailed("fuse")
  let _ = auth.CheckSent("ticket")
  let _ = auth.CheckStartRefused("phone_mismatch")
  let _ = auth.CheckConfirmed("+819012345678")
  let _ = auth.CheckFinishRefused("invalid_code")
  let _ = auth.TokenExchanged("jwt", 300)
  let _ = auth.TokenExchangeRefused("invalid_target")
  let _ = auth.Erased(pid, 1)
  let _ = auth.EraseTargetMissing
  let _ = auth.Dropped(pid, 2)
  let _ = auth.DropTargetMissing
  let _ = auth.Disabled(pid, 3)
  let _ = auth.DisableTargetMissing

  auth_text.ja.lang |> should.equal("ja")
  let updated = auth_text.Texts(..auth_text.ja, footer_note: Some("note"))
  updated.footer_note |> should.equal(Some("note"))
}

pub fn reader_reads_all_auth_ports_and_rejects_unknown_test() {
  let src =
    "
import yumemi/server

pub const connectors: List(server.Connector) = [
  server.Connector(name: \"idp\", ports: [
    server.AuthCall(name: \"v\", method: server.Verification),
    server.AuthCall(name: \"po\", method: server.PartyOf),
    server.AuthCall(name: \"pi\", method: server.PartyInfo),
    server.AuthCall(name: \"n\", method: server.Names),
    server.AuthCall(name: \"cn\", method: server.ClientNames),
    server.AuthCall(name: \"csk\", method: server.CheckSiteKey),
    server.AuthCall(name: \"inv\", method: server.Invite),
    server.AuthCall(name: \"re\", method: server.Reissue),
    server.AuthCall(name: \"m\", method: server.SendMail),
    server.AuthCall(name: \"cs\", method: server.CheckStart),
    server.AuthCall(name: \"cf\", method: server.CheckFinish),
    server.AuthCall(name: \"ex\", method: server.ExchangeToken),
    server.AuthCall(name: \"er\", method: server.EraseCall),
    server.AuthCall(name: \"dr\", method: server.DropCall),
    server.AuthCall(name: \"di\", method: server.DisableCall),
    server.AuthTask(name: \"te\", method: server.Erase),
    server.AuthTask(name: \"td\", method: server.Drop),
    server.AuthTask(name: \"ti\", method: server.Disable),
    server.AuthTask(name: \"tu\", method: server.Unlink),
    server.AuthTask(name: \"tp\", method: server.ProofRevoke),
  ]),
]
"
  let assert Ok(read) = read_server(src)
  case read.server.connectors {
    [model.Connector(ports: ports, ..)] ->
      list.length(ports) |> should.equal(20)
    _ -> should.fail()
  }

  let bad_src =
    "
import yumemi/server
pub const connectors = [
  server.Connector(name: \"idp\", ports: [
    server.AuthCall(name: \"x\", method: server.UnknownMethod),
  ]),
]
"
  let assert Error(_) = read_server(bad_src)
}
