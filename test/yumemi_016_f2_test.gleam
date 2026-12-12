//// yumemi-016-f2(0.16.0 の便 F2)── 生成の門と面の shell が、session の読みの応答の `Set-Cookie` のうち browser の
//// cookie(`BrowserCookie` の名)の行だけを頁の応答へ通す(B9 のゲート 2 の P1-1)。`ConsentDeclaration` を宣言した app
//// だけで、宣言しない app の門と shell は前と同じ字。門の振る舞いは、ここで書き出した `gate.mjs` を子の node
//// (`yumemi_016_f2_check.mjs`)が B9 の焼き(`http.mjs` の `consentBake`)と繋いで回す。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/gate as gate_emit
import yumemi/gen/model
import yumemi/gen/reader/gate.{
  Consented, Declared, Deny, Every, Exact, Gate, Redirect, Rule, SafeParam,
  SignedIn, SubjectKind, ToSignIn,
}
import yumemi/gen/stop

const cms = "gen/fixtures/cms"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_f2_test_ffi.mjs", "check")
fn check(which: String) -> String

@external(javascript, "./yumemi_016_f2_test_ffi.mjs", "write_gate")
fn write_gate(variant: String, text: String) -> Nil

const routes = [
  "/article/:slug", "/enter", "/for_stores", "/forbidden", "/home", "/members",
  "/open",
]

/// 門:全頁 sign-in(`/open` を除く)・`/members` は同意 `use`・`/forbidden` は member だけ・`/enter` は申告済みなら `next` へ
fn ruled() -> gate.Gate {
  Gate(
    declared: True,
    sign_in_path: "/auth/sign-in",
    sign_in_fallback: "https://auth.example",
    rules: [
      Rule(pages: [Every], except: [Exact("/open")], checks: [
        SignedIn(fail: ToSignIn(status: 302, back: False)),
      ]),
      Rule(pages: [Exact("/members")], except: [], checks: [
        Consented(kind: "use", fail: ToSignIn(status: 302, back: True)),
      ]),
      Rule(pages: [Exact("/forbidden")], except: [], checks: [
        SubjectKind(
          kinds: ["member"],
          fail: Deny(status: 403, body: "members only"),
        ),
      ]),
      Rule(pages: [Exact("/article/:slug")], except: [], checks: [
        Declared(kind: "adult", fail: Deny(status: 404, body: "not found")),
      ]),
    ],
    redirects: [
      Redirect(
        pages: [Exact("/enter")],
        when: model.WhenDeclared("adult"),
        to: SafeParam(param: "next", fallback: "/home"),
      ),
    ],
    csp: [],
    pageview: None,
    session_path: Some("/api/session"),
  )
}

/// 門が session を読まない面(rules も redirects も無い)── shell が自分で読む
fn unread() -> gate.Gate {
  Gate(..ruled(), rules: [], redirects: [])
}

fn generated(
  edits: List(#(String, String, String)),
) -> List(#(String, String)) {
  let dir = copy_app(cms)
  list.each(edits, fn(item) {
    let #(path, old, new) = item
    edit(dir, path, old, new) |> should.be_true
  })
  let assert Ok(#(files, _)) = yumemi_gen.generate(dir)
  remove_app(dir)
  list.map(files, fn(file) { #(file.path, file.text) })
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(text) = list.key_find(files, path)
  text
}

const consent_edits = [
  #(
    "src/server.gleam",
    "Contain, Cover, Declaration, Declare,",
    "Contain, ConsentDeclaration, Cover, Declaration, Declare,",
  ),
  #(
    "src/server.gleam",
    "    Declaration(kind: \"adult\", claim: \"adult_declared_at\", max_age_days: 395),",
    "    ConsentDeclaration(kind: \"adult\", claim: \"adult_declared_at\", max_age_days: 395, consent: \"identity\"),",
  ),
]

// ── 生成の字 ─────────────────────────────────────────────────────────────────

pub fn consent_app_gate_passes_the_browser_cookie_test() {
  let files = generated(consent_edits)
  let gate = text_of(files, "public/src/gen/gate.mjs")
  gate
  |> string.contains("const browserCookie = \"_fx\";\n")
  |> should.be_true
  gate
  |> string.contains(
    "    const session = await response.json();\n    holdBrowserCookies(request, response);\n",
  )
  |> should.be_true
  gate
  |> string.contains("export function holdBrowserCookies(request, response) {")
  |> should.be_true
  gate
  |> string.contains("    browserCookieLines.set(routed, heldFor(request));\n")
  |> should.be_true
  // 外の口は 1 つ(包んだ `serve`)、中身は `serveBare`。0.19.0 から失敗の頁の無い面の門も 2 つ目の引数(標準の失敗の
  // ページ)を受ける
  gate
  |> string.contains("function serveBare(dispatch, failure = null) {\n")
  |> should.be_true
  // 行を足した応答は cache に載せない(r2、ゲート 2 の P1-1)
  gate
  |> string.contains(
    "  headers.set(\"cache-control\", \"private, no-store\");\n",
  )
  |> should.be_true
  gate
  |> string.split("export function serve(")
  |> list.length
  |> should.equal(2)
  // shell は自分で読んだ session の行を門に預ける
  let shell = text_of(files, "public/src/gen/shell.mjs")
  shell
  |> string.contains(
    "          if (response.ok) {\n            // Once the body is read, hand the reissued browser cookie line to the gate (016-f2; `gate.serve` adds it to the page response).\n            session = await response.json();\n            gate.holdBrowserCookies(request, response);\n          }\n",
  )
  |> should.be_true
  shell
  |> string.contains("if (response.ok) session = await response.json();")
  |> should.be_false
}

pub fn plain_app_gate_and_shell_are_unchanged_test() {
  // 宣言しない app(cms は `Declaration` だけ)は門も shell も焼き直しの字を持たない。committed の生成物と同じ字
  let files = generated([])
  let gate = text_of(files, "public/src/gen/gate.mjs")
  let shell = text_of(files, "public/src/gen/shell.mjs")
  gate |> string.contains("browserCookie") |> should.be_false
  gate |> string.contains("getSetCookie") |> should.be_false
  shell |> string.contains("holdBrowserCookies") |> should.be_false
  let consent = generated(consent_edits)
  // 宣言すると版の印(hash)も変わる
  text_of(consent, "public/src/gen/gate.mjs")
  |> string.slice(0, 200)
  |> should.not_equal(string.slice(gate, 0, 200))
}

/// browser の cookie の名が session の cookie の名(`session`)と同じなら exit 4(第 72 条、r2 のゲート 2 の P1-2)。
pub fn session_named_browser_cookie_stops_test() {
  let dir = copy_app(cms)
  edit(dir, "src/server.gleam", "  cookie: \"_fx\",", "  cookie: \"session\",")
  |> should.be_true
  let assert Error(found) = yumemi_gen.generate(dir)
  remove_app(dir)
  stop.worst([found]) |> should.equal(4)
  stop.line(found)
  |> string.contains(
    "browser: the cookie name \"session\" is the name of the session cookie (article 72)",
  )
  |> should.be_true
}

pub fn none_cookie_is_the_same_text_test() {
  // `text_cookies(.., None)` は `text_failure` と同じ字(宣言しない app の門は前のまま)
  list.each([#(ruled(), False), #(ruled(), True), #(unread(), False)], fn(item) {
    let #(read, failure) = item
    gate_emit.text_cookies("// header", read, routes, False, failure, None)
    |> should.equal(gate_emit.text_failure(
      "// header",
      read,
      routes,
      False,
      failure,
    ))
    gate_emit.text_cookies("// header", read, routes, True, failure, None)
    |> should.equal(gate_emit.text_failure(
      "// header",
      read,
      routes,
      True,
      failure,
    ))
  })
}

// ── 門の振る舞い(子の node)───────────────────────────────────────────────────────

fn write_all() -> Nil {
  write_gate(
    "plain",
    gate_emit.text_cookies("// f2", ruled(), routes, False, False, Some("_fx")),
  )
  write_gate(
    "failure",
    gate_emit.text_cookies("// f2", ruled(), routes, False, True, Some("_fx")),
  )
  write_gate(
    "unread",
    gate_emit.text_cookies("// f2", unread(), routes, False, False, Some("_fx")),
  )
  write_gate(
    "none",
    gate_emit.text_cookies("// f2", ruled(), routes, False, False, None),
  )
}

fn passes(out: String) -> Nil {
  out |> string.contains("ok ") |> should.be_true
  out |> string.contains("NG ") |> should.be_false
  out |> string.contains("STDERR") |> should.be_false
}

pub fn gate_passes_the_baked_cookie_to_the_page_test() {
  write_all()
  passes(check("page"))
}

pub fn gate_passes_the_cookie_on_its_stops_test() {
  write_all()
  passes(check("stops"))
}

pub fn failure_page_keeps_the_cookie_test() {
  write_all()
  passes(check("failure"))
}

pub fn shell_read_passes_the_cookie_test() {
  write_all()
  passes(check("shell"))
}

pub fn gate_without_the_name_passes_nothing_test() {
  write_all()
  passes(check("none"))
}
