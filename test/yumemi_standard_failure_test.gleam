//// standard-failure(0.19.0)── 標準の失敗のページ。`src/failure.gleam` を書かない面の生成の殻と門が、ページを求める要求の
//// 失敗(門の 403・404・503・`Deny`、殻の読みの 403・404・5xx、描画の例外、route に当たらない path)を yumemi の標準の
//// ページ(`yumemi/front/standard_failure.mjs`)で、元の status のまま返す。ページを求めない要求は 0.18 と同じ字。
//// `src/failure.gleam` を書いた面の生成物は 0.18 と byte で同じ。
////
//// - 字:殻と門の字(ここ)、fixture の生成し直しと v0.18.0 との差・T4 の `plain_area`(`yumemi_standard_failure_check.mjs`)
//// - 振る舞い:生成した面を node と Chromium で(`yumemi_standard_failure_serve_check.mjs`)、標準のページの runtime
////   (`yumemi_standard_failure_test_ffi.mjs` の `page_check`)
//// 合否は「同じ file の組か」「status と種類が合うか」で見る。秒・回数・byte の数は置かない。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen/emit/front as front_emit
import yumemi/gen/emit/gate as gate_emit
import yumemi/gen/emit/hash
import yumemi/gen/face
import yumemi/gen/model
import yumemi/gen/reader
import yumemi/gen/reader/front as reader_front
import yumemi/gen/reader/gate.{
  Deny, Every, Exact, Gate, Redirect, Rule, SafeParam, SignedIn, SubjectKind,
  ToSignIn,
}
import yumemi/gen/source

pub type Done

@external(javascript, "./yumemi_standard_failure_test_ffi.mjs", "page_check")
fn page_check() -> Done

@external(javascript, "./yumemi_standard_failure_test_ffi.mjs", "regenerate_check")
fn regenerate_check() -> String

@external(javascript, "./yumemi_standard_failure_test_ffi.mjs", "serve_check")
fn serve_check() -> String

const routes = ["/article/:slug", "/enter", "/home", "/open"]

fn ruled() -> gate.Gate {
  Gate(
    declared: True,
    sign_in_path: "/auth/sign-in",
    sign_in_fallback: "https://auth.example",
    rules: [
      Rule(pages: [Every], except: [Exact("/open")], checks: [
        SignedIn(fail: ToSignIn(status: 302, back: False)),
      ]),
      Rule(pages: [Exact("/article/:slug")], except: [], checks: [
        SubjectKind(
          kinds: ["member"],
          fail: Deny(status: 403, body: "members only"),
        ),
      ]),
    ],
    redirects: [
      Redirect(
        pages: [Exact("/enter")],
        when: model.WhenSignedIn,
        to: SafeParam(param: "next", fallback: "/home"),
      ),
    ],
    csp: [],
    pageview: None,
    session_path: Some("/api/session"),
  )
}

/// fixture の app の 1 つの面を生成器の emit に通した file(path と字)。
fn emit(fixture: String, face_name: String) -> List(#(String, String)) {
  let assert Ok(back_units) = source.load(fixture)
  let assert Ok(app) = reader.read(back_units)
  let assert Ok(face_units) = source.load(fixture <> "/" <> face_name)
  let assert Ok(front_model) =
    reader_front.read_with_package_and_entries(
      face_name,
      face_name,
      face_units,
      app.services,
      app.entries,
    )
  let package =
    face.Package(
      name: face_name,
      path: fixture <> "/" <> face_name,
      pages: face.UndeclaredPages,
      units: face_units,
    )
  front_emit.emit(app, back_units, package, front_model, hash.of(back_units))
  |> list.map(fn(file) { #(file.path, file.text) })
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

fn committed(fixture: String, path: String) -> String {
  let assert Ok(text) = simplifile.read(fixture <> "/" <> path)
  text
}

fn has(text: String, part: String) -> Nil {
  case string.contains(text, part) {
    True -> Nil
    False -> {
      let _ = should.equal(part, "(not found in the emitted text)")
      Nil
    }
  }
}

fn lacks(text: String, part: String) -> Nil {
  case string.contains(text, part) {
    False -> Nil
    True -> {
      let _ = should.equal(part, "(must not be in the emitted text)")
      Nil
    }
  }
}

fn all_ok(out: String, count: Int) -> Nil {
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n")
  |> list.filter(fn(line) { string.starts_with(line, "ok ") })
  |> list.length
  |> should.equal(count)
}

// ── 門 ─────────────────────────────────────────────────────────────────────────

/// 3 つの値:`PlainFailure` は 0.18 の字(`text_failure` の False)、`FailurePage` は 0.14.3 の字(True)のまま。
pub fn gate_failure_values_keep_the_old_texts_test() {
  list.each([False, True], fn(live) {
    gate_emit.text_with(
      "// h",
      ruled(),
      routes,
      live,
      gate_emit.PlainFailure,
      None,
    )
    |> should.equal(gate_emit.text_failure("// h", ruled(), routes, live, False))
    gate_emit.text_with("// h", ruled(), routes, live, gate_emit.FailurePage, None)
    |> should.equal(gate_emit.text_failure("// h", ruled(), routes, live, True))
  })
}

/// `StandardFailure`:字の失敗に印を付けて `plain`・`isPlain`・`wantsPage` を export し、`serve` は 2 つ目の引数を受けて
/// 門の字の失敗を渡す。route に当たらない path に規則を掛けず、CSP を付け直さない(0.14.3 の失敗の頁の道具は無い)。
pub fn the_standard_gate_hands_plain_failures_to_the_shell_test() {
  let text =
    gate_emit.text_with(
      "// h",
      ruled(),
      routes,
      False,
      gate_emit.StandardFailure,
      None,
    )
  has(text, "const plainFailures = new WeakSet();\n")
  has(text, "export {text as plain};\n")
  has(text, "export function isPlain(response) {\n")
  has(text, "export function wantsPage(request) {\n")
  has(text, "export function serve(dispatch, failure = null) {\n")
  has(
    text,
    "        if (failure === null || !plainFailures.has(before.response)) return before.response;\n        return failure(request, env, before.response);\n",
  )
  has(text, "  if (!matched) return {request, route: null, session: undefined};\n")
  has(
    text,
    "      const response = await dispatch(before.request, env, before);\n      return after_response(before.request, env, response);\n",
  )
  lacks(text, "coversEvery")
  lacks(text, "withPolicy")
  lacks(text, "cspUnmatched")
  lacks(text, "x-yumemi-failure")
}

/// browser の cookie(016-f2)と組んだ標準の門:`serve` を包む形も 2 つ目の引数を通す。
pub fn the_standard_gate_with_browser_cookies_passes_the_failure_test() {
  let text =
    gate_emit.text_with(
      "// h",
      ruled(),
      routes,
      False,
      gate_emit.StandardFailure,
      Some("_fx"),
    )
  has(text, "function serveBare(dispatch, failure = null) {\n")
  has(
    text,
    "export function serve(dispatch, failure = null) {\n  const bare = serveBare(dispatch, failure);\n",
  )
  lacks(text, "export function serve(dispatch) {\n")
}

// ── 殻 ─────────────────────────────────────────────────────────────────────────

/// 失敗の頁の無い面(article の public):殻は標準のページを import して、字の失敗を `standardPage` に通す。門を通った後も
/// 前も同じ 1 枚。commit した fixture(生成し直したもの)と同じ字。
pub fn faces_without_a_failure_page_get_the_standard_page_test() {
  let fixture = "gen/fixtures/article"
  let files = emit(fixture, "public")
  let shell = text_of(files, "public/src/gen/shell.mjs")
  has(
    shell,
    "import * as standardFailure from \"../../yumemi/yumemi/front/standard_failure.mjs\";\n",
  )
  has(
    shell,
    "function failure(status, body) {\n  return gate.plain(status, body);\n}\n",
  )
  has(
    shell,
    "async function standardPage(request, response) {\n  if (!gate.isPlain(response) || !gate.wantsPage(request)) return response;\n  await response.body?.cancel();\n  return standardFailure.standardFailurePage(response.status);\n}\n",
  )
  has(
    shell,
    "    if (env.SVELTE) return env.SVELTE.fetch(request);\n    return standardPage(request, failure(404, \"not found\"));\n",
  )
  has(
    shell,
    "  if (block !== null) return guarded(() => renderBlock(request, env, matched, before.session, block));\n",
  )
  has(
    shell,
    "  return standardPage(request, await guarded(() => renderPage(request, env, matched, before.session)));\n}, standardGateFailure);\n",
  )
  has(shell, "export {failureFor as failure};\n")
  lacks(shell, "failureSpec")
  lacks(shell, "failurePage")
  lacks(shell, "x-yumemi-failure")
  let gate = text_of(files, "public/src/gen/gate.mjs")
  has(gate, "export function serve(dispatch, failure = null) {\n")
  lacks(gate, "coversEvery")
  shell |> should.equal(committed(fixture, "public/src/gen/shell.mjs"))
  gate |> should.equal(committed(fixture, "public/src/gen/gate.mjs"))
  text_of(files, "public/priv/static/_yumemi/style.css")
  |> should.equal(committed(fixture, "public/priv/static/_yumemi/style.css"))
  list.any(files, fn(file) { string.contains(file.0, "load/failure") })
  |> should.be_false
}

/// 失敗の頁を宣言した面(article_failure の public):殻・門・style.css が commit した字と同じ。標準のページは import
/// しない。v0.18.0 の生成器の出力(Y1 の commit)との注の行を除いた比べと全 file の比べは `yumemi_standard_failure_check.mjs`。
pub fn a_declared_failure_page_is_the_same_as_0_18_test() {
  let fixture = "gen/fixtures/article_failure"
  let files = emit(fixture, "public")
  list.each(
    [
      "public/src/gen/shell.mjs", "public/src/gen/gate.mjs",
      "public/priv/static/_yumemi/style.css",
    ],
    fn(path) { text_of(files, path) |> should.equal(committed(fixture, path)) },
  )
  lacks(text_of(files, "public/src/gen/shell.mjs"), "standard")
}

// ── 振る舞い ────────────────────────────────────────────────────────────────────

/// 標準のページの runtime:status ごとの header・title・文言・ロゴ、外の資源の口が無い。
pub fn the_standard_page_test() {
  page_check()
}

/// fixture を生成し直すと commit した字と同じ。注の部分を除いて v0.18.0 と違うのは宣言の無い面の殻と門だけ。T4。
/// 注を除く比べの自己の照らし 9 件(0.19.0 Y4)。
pub fn regenerated_fixtures_test() {
  all_ok(regenerate_check(), 38)
}

/// 生成した面を node と Chromium で:ページを求める要求は標準のページ(元の status)、求めない要求は 0.18 の字。
pub fn generated_standard_page_serves_test() {
  all_ok(serve_check(), 49)
}
