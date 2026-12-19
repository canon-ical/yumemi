//// 面の門 `src/gen/gate.mjs` ── 生成 shell の entry lifecycle hook。
////
//// - `before_route(request, env)` ── route 表(literal-first)で Page を引き、URL の段の `-` をフォルダの `_` に
////   戻し、門(sign-in・主体・同意・既定の admit)と条件つきの redirect を当てる。
////   返り値は `{response}`(門で止めた)か `{request, route, session}`(通した。route は外れなら null)
//// - `after_response(request, env, response)` ── Page ごとの CSP の header と、数える印 `<meta name="yumemi-pageview">`
////   を足す(0.12)。印は頁の読み込みでも client 遷移の fetch でも同じ meta だけで、inline の script は出さない
////   ── 送るのは client.mjs の送り手(`yumemi/front/pageview.mjs`)1 つ
//// - `serve(dispatch)` ── 上の 2 本で dispatch を挟んだ Worker の `fetch`。生成 shell の export default
////
//// 値の運び(route の値・session・query を読みへ渡すこと)はここに無い。

import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/gen/model
import yumemi/gen/naming
import yumemi/gen/reader/gate.{
  type Check, type Fail, type Gate, type Match, type Redirect, type Rule,
  reads_session,
}

/// Page の route の CSP の header の値(0.12)。`csp` の宣言のうち route に当たるものの指令を宣言順に足し合わせ、
/// 同じ指令の host は 1 つにまとめる。各指令の先頭に `'self'` を 1 つ自動で足す(framework の受け口・遷移の取得・
/// media は同じ origin にある。外す口は持たない)。当たる宣言が無ければ None。client 遷移の route 表(`emit/front` の
/// `navigation`)も同じ値を Page ごとに持つ。
pub fn csp_for(gate: Gate, path: String) -> option.Option(String) {
  gate.csp
  |> list.filter(fn(csp) {
    list.any(csp.pages, fn(match) { gate.covers(match, path) })
  })
  |> csp_value
}

/// route に当たらない path の CSP(0.14.3 r2、失敗の頁を宣言した面の門だけが使う)。`Every` を含む `csp` の宣言の
/// 指令を、route の CSP と同じ規則で足し合わせる。無ければ None。
pub fn csp_unmatched(gate: Gate) -> option.Option(String) {
  gate.csp
  |> list.filter(fn(csp) {
    list.any(csp.pages, fn(match) {
      case match {
        gate.Every -> True
        _ -> False
      }
    })
  })
  |> csp_value
}

fn csp_value(csps: List(gate.Csp)) -> option.Option(String) {
  let directives = list.flat_map(csps, fn(csp) { csp.directives })
  let names = list.unique(list.map(directives, fn(directive) { directive.0 }))
  case names {
    [] -> None
    _ ->
      Some(
        names
        |> list.map(fn(name) {
          let hosts =
            directives
            |> list.filter(fn(directive) { directive.0 == name })
            |> list.flat_map(fn(directive) { directive.1 })
            |> list.unique
          string.join(
            [name, "'self'", ..list.map(hosts, fn(host) { "https://" <> host })],
            " ",
          )
        })
        |> string.join("; "),
      )
  }
}

/// route ごとの CSP(CSP を持つ route だけ)。
pub fn csp_routes(
  gate: Gate,
  route_paths: List(String),
) -> List(#(String, String)) {
  list.filter_map(route_paths, fn(path) {
    case csp_for(gate, path) {
      Some(value) -> Ok(#(path, value))
      None -> Error(Nil)
    }
  })
}

pub fn text(header: String, gate: Gate, route_paths: List(String)) -> String {
  text_live(header, gate, route_paths, False)
}

/// `live`(0.14、面に断片の口がある ── 0.14.1 から `Live` に限らず Page の sp に `Fixed` の Block があれば):断片の口の
/// 要求(header `x-yumemi-block`)には数える印を差さない。門の判定(成人の申告・同意・session)は頁と同じに掛かる。
pub fn text_live(
  header: String,
  gate: Gate,
  route_paths: List(String),
  live: Bool,
) -> String {
  text_failure(header, gate, route_paths, live, False)
}

/// `failure`(0.14.3、面が `src/failure.gleam` で失敗の頁を宣言した):門の平文の失敗(403・404・503・`Deny`)を
/// `serve` の 2 つ目の引数(生成の shell の失敗の頁)へ渡し、route に当たらない path の頁を求める要求にも `Every` の
/// 規則を掛ける。shell と共に使う `plain`・`isPlain`・`wantsPage` を export する。False の出力は 0.14.2 と同じ字。
pub fn text_failure(
  header: String,
  gate: Gate,
  route_paths: List(String),
  live: Bool,
  failure: Bool,
) -> String {
  text_cookies(header, gate, route_paths, live, failure, None)
}

/// `browser_cookie`(016-f2、app が `ConsentDeclaration` を宣言した browser の cookie の名):session の読み(門と shell)の
/// 応答の `Set-Cookie` のうちその名の行だけを、その要求の応答(頁・門の redirect と失敗・失敗の頁)へ `serve` が足す。
/// 他の名(session の cookie など)は通さない。行を足した応答の `cache-control` は `private, no-store`。None の出力は
/// `text_failure` と同じ字。`failure` の True は `FailurePage`、False は `PlainFailure`(0.18 の字)。
pub fn text_cookies(
  header: String,
  gate: Gate,
  route_paths: List(String),
  live: Bool,
  failure: Bool,
  browser_cookie: option.Option(String),
) -> String {
  text_with(
    header,
    gate,
    route_paths,
    live,
    case failure {
      True -> FailurePage
      False -> PlainFailure
    },
    browser_cookie,
  )
}

/// 門の失敗の扱い(0.19.0)。
pub type Failure {
  /// 0.18 の字:門の失敗はいつも字(`text/plain`)。生成器はもう作らない(`text`・`text_live`・`text_failure` の False と
  /// test の照らしだけ)
  PlainFailure
  /// 0.19.0 の標準の失敗のページ(`src/failure.gleam` の無い面):門の字の失敗(403・404・503・`Deny`)を、`serve` の
  /// 2 つ目の引数(生成の shell の標準のページ)へ渡す。shell と共に使う `plain`・`isPlain`・`wantsPage` を export する。
  /// route に当たらない path には規則を掛けない(0.18 のまま)、CSP も付け直さない(標準のページが自分の CSP を持つ)
  StandardFailure
  /// 0.14.3 の失敗の頁(`src/failure.gleam` を宣言した面)。字は 0.18 と同じ
  FailurePage
}

/// 認証付きアプリ (`app.server.auth == Some(auth)`) で、手書き `src/gate.gleam` が無い
/// `Session` / `SessionMcp` 入口を持つ面に対して既定の門を導出する。
/// - `auth == None`、`gate.declared == True`、または対象入口が `AuthenticatedAdmit` な
///   `Session` / `SessionMcp` でない場合は元の `gate` と `None` を返す。
/// - `OwnHost(env)` または `SharedHost(shared_entry)` で別面の場合、
///   `ToSignIn(302, True)` と `sign_in_host_env = Some(...)` を返す。
/// - `SharedHost(shared_entry)` で同一面の場合、
///   `RedirectBack("/auth/sign-in", "return")` と `sign_in_host_env = None` を返す。
/// - `no_subject == SendToNoSubject(path)` かつ `path` が `route_paths` に含まれ、
///   検査対象の主体種別が空でない場合は、`path` を `SubjectKind` 検査の `except` に含める。
pub fn auth_default_gate(
  gate: Gate,
  auth: option.Option(model.Auth),
  face_name: String,
  entries: List(model.Entry),
  all_subject_kinds: List(String),
  route_paths: List(String),
) -> #(Gate, option.Option(String)) {
  case auth, gate.declared {
    None, _ | _, True -> #(gate, None)
    Some(auth_decl), False ->
      case list.find(entries, fn(entry) { entry.name == face_name }) {
        Ok(model.Entry(
          admit: model.AuthenticatedAdmit,
          subject: subject,
          credential: credential,
          ..,
        ))
          if credential == model.SessionCredential
          || credential == model.SessionMcpCredential
        -> {
          let #(sign_in_host_env, sign_in_fail) = case auth_decl.host {
            model.SharedHost(entry: shared_entry) if face_name == shared_entry -> #(
              None,
              gate.RedirectBack(location: "/auth/sign-in", param: "return"),
            )
            model.SharedHost(entry: shared_entry) -> #(
              Some(string.uppercase(shared_entry) <> "_HOST"),
              gate.ToSignIn(status: 302, back: True),
            )
            model.OwnHost(env: h_env) -> #(
              Some(h_env),
              gate.ToSignIn(status: 302, back: True),
            )
          }
          let target_kinds = case subject {
            model.NamedEntrySubjects(names) -> list.map(names, naming.snake)
            model.AnyEntrySubject -> all_subject_kinds
          }
          let rules = case auth_decl.no_subject, target_kinds {
            model.SendToNoSubject(path: onboard_path), [_, ..] ->
              case list.contains(route_paths, onboard_path) {
                True -> [
                  gate.Rule(pages: [gate.Every], except: [], checks: [
                    gate.SignedIn(fail: sign_in_fail),
                  ]),
                  gate.Rule(
                    pages: [gate.Every],
                    except: [gate.Exact(onboard_path)],
                    checks: [
                      gate.SubjectKind(
                        kinds: target_kinds,
                        fail: gate.RedirectBack(
                          location: onboard_path,
                          param: "return",
                        ),
                      ),
                    ],
                  ),
                ]
                False -> fallback_subject_rules(subject, sign_in_fail)
              }
            _, _ -> fallback_subject_rules(subject, sign_in_fail)
          }
          #(gate.Gate(..gate, rules: rules), sign_in_host_env)
        }
        _ -> #(gate, None)
      }
  }
}

fn fallback_subject_rules(
  subject: model.EntrySubjects,
  sign_in_fail: Fail,
) -> List(Rule) {
  case subject {
    model.NamedEntrySubjects(names) -> [
      gate.Rule(pages: [gate.Every], except: [], checks: [
        gate.SignedIn(fail: sign_in_fail),
        gate.SubjectKind(
          kinds: list.map(names, naming.snake),
          fail: gate.Deny(status: 403, body: "forbidden"),
        ),
      ]),
    ]
    model.AnyEntrySubject -> [
      gate.Rule(pages: [gate.Every], except: [], checks: [
        gate.SignedIn(fail: sign_in_fail),
      ]),
    ]
  }
}

/// `app.server.auth` を受けて既定門の導出と `gate.mjs` 出力をまとめて行う。
/// `auth == None` または手書き `src/gate.gleam` がある面の出力は `text_with` と 1 バイトも変わらない。
pub fn text_with_auth(
  header: String,
  gate: Gate,
  auth: option.Option(model.Auth),
  face_name: String,
  entries: List(model.Entry),
  all_subject_kinds: List(String),
  route_paths: List(String),
  live: Bool,
  failure: Failure,
  browser_cookie: option.Option(String),
) -> String {
  let #(resolved_gate, sign_in_host_env) =
    auth_default_gate(
      gate,
      auth,
      face_name,
      entries,
      all_subject_kinds,
      route_paths,
    )
  text_with_host(
    header,
    resolved_gate,
    route_paths,
    live,
    failure,
    browser_cookie,
    sign_in_host_env,
  )
}

/// `text_cookies` の失敗の扱いを 3 つの値で選ぶ形(0.19.0)。生成器は `FailurePage` か `StandardFailure` を渡す。
pub fn text_with(
  header: String,
  gate: Gate,
  route_paths: List(String),
  live: Bool,
  failure: Failure,
  browser_cookie: option.Option(String),
) -> String {
  text_with_host(header, gate, route_paths, live, failure, browser_cookie, None)
}

/// `text_with` に `sign_in_host_env` を足した形。`None` の出力は `text_with` と 1 バイトも変わらない。
pub fn text_with_host(
  header: String,
  gate: Gate,
  route_paths: List(String),
  live: Bool,
  failure: Failure,
  browser_cookie: option.Option(String),
  sign_in_host_env: option.Option(String),
) -> String {
  let reads_session = reads_session(gate)
  let #(pageview_routes, pageview_only) = case gate.pageview {
    Some(pageview) -> #(
      expand(pageview.pages, route_paths),
      list.map(pageview.only, when_js),
    )
    None -> #([], [])
  }
  let base_runtime = case live {
    True ->
      string.replace(
        runtime_for(gate, failure),
        "if (!tracksPageview(context) ||",
        "if (request.headers.has(blockHeader) || !tracksPageview(context) ||",
      )
    False -> runtime_for(gate, failure)
  }
  let host_runtime = case sign_in_host_env {
    None -> base_runtime
    Some(_) ->
      string.replace(
        base_runtime,
        sign_in_response_plain,
        sign_in_response_host,
      )
  }
  header
  <> "\n\n"
  <> "import * as route from \"./route.mjs\";\n\n"
  <> "const signIn = {path: "
  <> quoted(gate.sign_in_path)
  <> ", fallback: "
  <> quoted(gate.sign_in_fallback)
  <> case sign_in_host_env {
    Some(env_name) -> ", hostEnv: " <> quoted(env_name)
    None -> ""
  }
  <> "};\n"
  <> "const readsSession = "
  <> bool(reads_session)
  <> ";\n"
  <> "const sessionPath = "
  <> case gate.session_path {
    Some(path) -> quoted(path)
    None -> "null"
  }
  <> ";\n"
  <> case browser_cookie {
    Some(name) -> "const browserCookie = " <> quoted(name) <> ";\n"
    None -> ""
  }
  <> "const rules = "
  <> js_list(list.map(gate.rules, rule_js), "\n  ")
  <> ";\n"
  <> "const redirects = "
  <> js_list(list.map(gate.redirects, redirect_js), "\n  ")
  <> ";\n"
  <> "const cspRoutes = "
  <> case csp_routes(gate, route_paths) {
    [] -> "{}"
    pairs ->
      "{\n"
      <> string.concat(
        list.map(pairs, fn(pair) {
          "  " <> quoted(pair.0) <> ": " <> quoted(pair.1) <> ",\n"
        }),
      )
      <> "}"
  }
  <> ";\n"
  <> "const pageviewRoutes = "
  <> js_list(list.map(pageview_routes, quoted), " ")
  <> ";\n"
  <> case live {
    True -> "const blockHeader = \"x-yumemi-block\";\n"
    False -> ""
  }
  <> "const pageviewOnly = "
  <> js_list(pageview_only, " ")
  <> ";\n"
  <> "\n"
  <> host_runtime
  |> with_cookies(browser_cookie, failure)
}

/// 016-f2:browser の cookie の行を通す runtime(`text_cookies`)。読みの応答の行を要求ごとに預け、`serve` を包んで足す。
fn with_cookies(
  runtime: String,
  browser_cookie: option.Option(String),
  failure: Failure,
) -> String {
  // `serve` が 2 つ目の引数(失敗の頁・標準のページ)を受けるか
  let failure = failure != PlainFailure
  case browser_cookie {
    None -> runtime
    Some(_) ->
      runtime
      |> string.replace(read_session_head, cookie_lines <> read_session_head)
      |> string.replace(read_session_ok, read_session_ok_held)
      |> string.replace(routed_line, routed_line <> routed_held)
      |> string.replace(
        case failure {
          True -> "export function serve(dispatch, failure = null) {\n"
          False -> "export function serve(dispatch) {\n"
        },
        case failure {
          True -> "function serveBare(dispatch, failure = null) {\n"
          False -> "function serveBare(dispatch) {\n"
        },
      )
      <> case failure {
        True -> cookie_serve_failure
        False -> cookie_serve
      }
  }
}

const read_session_head = "async function readSession(request, env) {\n"

const read_session_ok = "    const session = await response.json();\n"

const read_session_ok_held =
  "    const session = await response.json();\n    holdBrowserCookies(request, response);\n"

const routed_line = "    routed = new Request(target, request);\n"

const routed_held = "    browserCookieLines.set(routed, heldFor(request));\n"

const cookie_lines =
  "// 016-f2: of the `Set-Cookie` lines in the session read's response, only the browser cookie's lines (named `browserCookie`) are held per request,
// and `serve` adds them to that request's response (a page, a gate redirect or failure, a failure page). Other names (such as the session cookie) do not pass.
// They are held only when the read is 2xx and its body reads as JSON. When the shell reads the session itself, it holds them the same way (`holdBrowserCookies`).
// A response with these lines carries a signed per-person cookie, so `cache-control` is overwritten with `private, no-store` (even if it was `public`).
const browserCookieLines = new WeakMap();

function heldFor(request) {
  let lines = browserCookieLines.get(request);
  if (!lines) {
    lines = [];
    browserCookieLines.set(request, lines);
  }
  return lines;
}

export function holdBrowserCookies(request, response) {
  for (const line of response.headers.getSetCookie()) {
    const at = line.indexOf(\"=\");
    if (at > 0 && line.slice(0, at).trim() === browserCookie) heldFor(request).push(line);
  }
}

function withBrowserCookies(request, response) {
  const lines = browserCookieLines.get(request) ?? [];
  if (lines.length === 0) return response;
  const headers = new Headers(response.headers);
  for (const line of lines) headers.append(\"set-cookie\", line);
  headers.set(\"cache-control\", \"private, no-store\");
  return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}

"

const cookie_serve =
  "
// 016-f2: add to the response the browser cookie lines that the request's session read returned.
export function serve(dispatch) {
  const bare = serveBare(dispatch);
  return {
    async fetch(request, env) {
      return withBrowserCookies(request, await bare.fetch(request, env));
    },
  };
}
"

const cookie_serve_failure =
  "
// 016-f2: add to the response the browser cookie lines that the request's session read returned (also after it is replaced by the failure page).
export function serve(dispatch, failure = null) {
  const bare = serveBare(dispatch, failure);
  return {
    async fetch(request, env) {
      return withBrowserCookies(request, await bare.fetch(request, env));
    },
  };
}
"

fn when_js(when: model.GateWhen) -> String {
  case when {
    model.WhenDeclared(kind) ->
      "{type: \"declared\", kind: " <> quoted(kind) <> "}"
    model.WhenSignedIn -> "{type: \"signed-in\"}"
  }
}

/// 0.11.5 の語(`RedirectBack` / `FixedKeep`)を使う門だけ runtime に足す。使わない門の `gate.mjs` は 0.11.4 と同じ字。
fn runtime_for(gate: Gate, failure: Failure) -> String {
  let back =
    list.any(gate.rules, fn(rule) {
      list.any(rule.checks, fn(check) {
        case check {
          gate.SignedIn(gate.RedirectBack(..))
          | gate.Declared(_, gate.RedirectBack(..))
          | gate.SubjectKind(_, gate.RedirectBack(..))
          | gate.Consented(_, gate.RedirectBack(..)) -> True
          _ -> False
        }
      })
    })
  let keep =
    list.any(gate.redirects, fn(redirect) {
      case redirect.to {
        gate.FixedKeep(..) -> True
        _ -> False
      }
    })
  let with_back = case back {
    False -> runtime
    True ->
      runtime
      |> string.replace(failed_tail, redirect_back_branch <> failed_tail)
      |> string.replace(
        redirect_for_head,
        redirect_back_fn <> redirect_for_head,
      )
  }
  let with_keep = case keep {
    False -> with_back
    True -> string.replace(with_back, fixed_location, fixed_keep_location)
  }
  case failure {
    PlainFailure -> with_keep
    StandardFailure ->
      with_keep
      |> string.replace(plain_text, standard_text)
      |> string.replace(plain_serve, standard_serve)
    FailurePage ->
      with_keep
      |> string.replace(plain_text, failure_text)
      |> string.replace(unmatched, failure_unmatched)
      |> string.replace(plain_serve, failure_serve(gate))
      |> string.replace(plain_dispatch, failure_dispatch)
  }
}

const standard_text =
  "// 0.19.0: plain-text failures of the gate and the generated shell. For a request that asks for a page, the second argument of `serve` (the standard failure page) replaces them.
const plainFailures = new WeakSet();

function text(status, body) {
  const response = new Response(body, {status, headers: {\"content-type\": \"text/plain; charset=utf-8\"}});
  plainFailures.add(response);
  return response;
}

export {text as plain};

export function isPlain(response) {
  return plainFailures.has(response);
}

// A request that asks for a page: GET or HEAD, not a fragment request (`x-yumemi-block`), and `sec-fetch-dest: document`, `text/html` in
// `accept`, or a client navigation fetch (`x-yumemi-navigate`). Anything else (assets, island or test fetches) stays plain text.
export function wantsPage(request) {
  if (request.method !== \"GET\" && request.method !== \"HEAD\") return false;
  if (request.headers.has(\"x-yumemi-block\")) return false;
  if (request.headers.has(\"x-yumemi-navigate\")) return true;
  if (request.headers.get(\"sec-fetch-dest\") === \"document\") return true;
  return (request.headers.get(\"accept\") ?? \"\").includes(\"text/html\");
}
"

const standard_serve =
  "export function serve(dispatch, failure = null) {
  return {
    async fetch(request, env) {
      const before = await before_route(request, env);
      if (before.response) {
        // 0.19.0: a plain-text failure the gate stopped becomes the standard failure page for a request that asks for a page (the same single page, using neither Layout nor an API).
        if (failure === null || !plainFailures.has(before.response)) return before.response;
        return failure(request, env, before.response);
      }
"

const plain_text =
  "function text(status, body) {
  return new Response(body, {status, headers: {\"content-type\": \"text/plain; charset=utf-8\"}});
}
"

const failure_text =
  "// 0.14.3: plain-text failures of the gate and the generated shell. For a request that asks for a page, the second argument of `serve` (the failure page) replaces them.
const plainFailures = new WeakSet();

function text(status, body) {
  const response = new Response(body, {status, headers: {\"content-type\": \"text/plain; charset=utf-8\"}});
  plainFailures.add(response);
  return response;
}

export {text as plain};

export function isPlain(response) {
  return plainFailures.has(response);
}

// A request that asks for a page: GET or HEAD, not a fragment request (`x-yumemi-block`), and `sec-fetch-dest: document`, `text/html` in
// `accept`, or a client navigation fetch (`x-yumemi-navigate`). Anything else (assets, island or test fetches) stays plain text.
export function wantsPage(request) {
  if (request.method !== \"GET\" && request.method !== \"HEAD\") return false;
  if (request.headers.has(\"x-yumemi-block\")) return false;
  if (request.headers.has(\"x-yumemi-navigate\")) return true;
  if (request.headers.get(\"sec-fetch-dest\") === \"document\") return true;
  return (request.headers.get(\"accept\") ?? \"\").includes(\"text/html\");
}

function coversEvery(rule) {
  return rule.pages.some((match) => match.type === \"every\");
}
"

const unmatched =
  "  if (!matched) return {request, route: null, session: undefined};
"

const failure_unmatched =
  "  if (!matched) {
    // 0.14.3: a request for a page at a path that matches no route also gets the `Every` rules (the 404 with the layout is shown only to
    // people who may use the face). `except`, `Exact` and `Prefix` apply to route spellings, so they are not checked.
    if (readsSession && wantsPage(request) && rules.some(coversEvery)) {
      const read = await readSession(request, env);
      for (const rule of rules) {
        if (!coversEvery(rule)) continue;
        for (const check of rule.checks) {
          const response = checkFailure(check, read, request, env);
          if (response) return {response};
        }
      }
    }
    return {request, route: null, session: undefined};
  }
"

const plain_serve =
  "export function serve(dispatch) {
  return {
    async fetch(request, env) {
      const before = await before_route(request, env);
      if (before.response) return before.response;
"

const plain_dispatch =
  "      const response = await dispatch(before.request, env, before);
      return after_response(before.request, env, response);
"

const failure_dispatch =
  "      const response = await dispatch(before.request, env, before);
      // The failure page at a path that matches no route also gets the `Every` CSP (after_response adds only the route's CSP).
      if (before.route === null && response.headers.has(\"x-yumemi-failure\")) return withPolicy(before.request, response);
      return after_response(before.request, env, response);
"

fn failure_serve(gate: Gate) -> String {
  let csp = case csp_unmatched(gate) {
    Some(value) -> quoted(value)
    None -> "null"
  }
  "// The failure page the gate stopped also gets the route's CSP (the same value client navigation checks). A path that matches no route gets
// the `Every` CSP (0.14.3 r2).
const cspUnmatched = "
  <> csp
  <> ";\n"
  <> failure_serve_tail
}

const failure_serve_tail =
  "function withPolicy(request, response) {
  const matched = matchRoute(new URL(request.url).pathname);
  const csp = matched === null ? cspUnmatched : Object.hasOwn(cspRoutes, matched.path) ? cspRoutes[matched.path] : null;
  if (csp === null || !isHtml(response)) return response;
  const headers = new Headers(response.headers);
  headers.set(\"content-security-policy\", csp);
  return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}

export function serve(dispatch, failure = null) {
  return {
    async fetch(request, env) {
      const before = await before_route(request, env);
      if (before.response) {
        if (failure === null || !plainFailures.has(before.response)) return before.response;
        return withPolicy(request, await failure(request, env, before.response));
      }
"

const failed_tail = "  return redirectTo(302, fail.location);\n}\n"

const redirect_back_branch =
  "  if (fail.type === \"redirect-back\") return redirectBack(fail, request);\n"

const redirect_for_head = "function redirectFor(redirect, session, url) {\n"

const redirect_back_fn =
  "// Send back to the location inside the face with the request's path + search in the param. A path outside the face is not added (the safeParam check).
function redirectBack(fail, request) {
  const url = new URL(request.url);
  const back = safeParam(url.pathname + url.search, null);
  if (back === null) return redirectTo(302, fail.location);
  const joint = fail.location.includes(\"?\") ? \"&\" : \"?\";
  return redirectTo(302, fail.location + joint + fail.param + \"=\" + encodeURIComponent(back));
}

"

const fixed_location = "    ? redirect.to.location\n    : safeParam("

const fixed_keep_location =
  "    ? redirect.to.location\n    : redirect.to.type === \"fixed-keep\"\n    ? redirect.to.location + url.search\n    : safeParam("

fn expand(matches: List(Match), route_paths: List(String)) -> List(String) {
  route_paths
  |> list.filter(fn(path) {
    list.any(matches, fn(match) { gate.covers(match, path) })
  })
}

fn rule_js(rule: Rule) -> String {
  "{pages: "
  <> js_list(list.map(rule.pages, match_js), " ")
  <> ", except: "
  <> js_list(list.map(rule.except, match_js), " ")
  <> ", checks: "
  <> js_list(list.map(rule.checks, check_js), " ")
  <> "}"
}

fn match_js(match: Match) -> String {
  case match {
    gate.Every -> "{type: \"every\"}"
    gate.Exact(path) -> "{type: \"exact\", path: " <> quoted(path) <> "}"
    gate.Prefix(path) -> "{type: \"prefix\", path: " <> quoted(path) <> "}"
  }
}

fn check_js(check: Check) -> String {
  case check {
    gate.SignedIn(fail) ->
      "{type: \"signed-in\", fail: " <> fail_js(fail) <> "}"
    gate.Declared(kind, fail) ->
      "{type: \"declared\", kind: "
      <> quoted(kind)
      <> ", fail: "
      <> fail_js(fail)
      <> "}"
    gate.SubjectKind(kinds, fail) ->
      "{type: \"subject-kind\", kinds: "
      <> js_list(list.map(kinds, quoted), " ")
      <> ", fail: "
      <> fail_js(fail)
      <> "}"
    gate.Consented(kind, fail) ->
      "{type: \"consented\", kind: "
      <> quoted(kind)
      <> ", fail: "
      <> fail_js(fail)
      <> "}"
    gate.Admitted(kinds) ->
      "{type: \"admitted\", kinds: "
      <> js_list(list.map(kinds, quoted), " ")
      <> "}"
  }
}

fn fail_js(fail: Fail) -> String {
  case fail {
    gate.ToSignIn(status, back) ->
      "{type: \"sign-in\", status: "
      <> int.to_string(status)
      <> ", back: "
      <> bool(back)
      <> "}"
    gate.Deny(status, body) ->
      "{type: \"deny\", status: "
      <> int.to_string(status)
      <> ", body: "
      <> quoted(body)
      <> "}"
    gate.RedirectTo(location) ->
      "{type: \"redirect\", location: " <> quoted(location) <> "}"
    gate.RedirectBack(location, param) ->
      "{type: \"redirect-back\", location: "
      <> quoted(location)
      <> ", param: "
      <> quoted(param)
      <> "}"
  }
}

fn redirect_js(redirect: Redirect) -> String {
  "{pages: "
  <> js_list(list.map(redirect.pages, match_js), " ")
  <> ", when: "
  <> when_js(redirect.when)
  <> ", to: "
  <> case redirect.to {
    gate.SafeParam(param, fallback) ->
      "{type: \"safe-param\", param: "
      <> quoted(param)
      <> ", fallback: "
      <> quoted(fallback)
      <> "}"
    gate.Fixed(location) ->
      "{type: \"fixed\", location: " <> quoted(location) <> "}"
    gate.FixedKeep(location) ->
      "{type: \"fixed-keep\", location: " <> quoted(location) <> "}"
  }
  <> "}"
}

fn js_list(items: List(String), separator: String) -> String {
  case items, separator {
    [], _ -> "[]"
    _, "\n  " -> "[\n  " <> string.join(items, ",\n  ") <> ",\n]"
    _, _ -> "[" <> string.join(items, ", ") <> "]"
  }
}

fn bool(value: Bool) -> String {
  case value {
    True -> "true"
    False -> "false"
  }
}

fn quoted(value: String) -> String {
  "\""
  <> value
  |> string.replace("\\", "\\\\")
  |> string.replace("\"", "\\\"")
  |> string.replace("\n", "\\n")
  <> "\""
}

const sign_in_response_plain =
  "function signInResponse(fail, request, env) {
  const origin = env.PUBLIC_IDP_ORIGIN || signIn.fallback;
  const target = origin + signIn.path + (fail.back ? \"?redirect_uri=\" + encodeURIComponent(request.url) : \"\");
  return redirectTo(fail.status, target);
}"

const sign_in_response_host =
  "function signInResponse(fail, request, env) {
  const host = signIn.hostEnv ? env[signIn.hostEnv] : \"\";
  const origin = env.PUBLIC_IDP_ORIGIN || (host ? \"https://\" + host : signIn.fallback);
  if (!origin) {
    console.error(\"yumemi gate: sign-in origin is missing (set \" + (signIn.hostEnv || \"PUBLIC_IDP_ORIGIN\") + \")\");
    return text(503, \"unavailable\");
  }
  const target = origin + signIn.path + (fail.back ? \"?redirect_uri=\" + encodeURIComponent(request.url) : \"\");
  return redirectTo(fail.status, target);
}"

const runtime =
  "const contexts = new WeakMap();
const pageviewMark = \"<meta name=\\\"yumemi-pageview\\\">\";

function literalMatches(segment, value) {
  return segment === value || segment.replaceAll(\"_\", \"-\") === value;
}

function matchRoute(pathname) {
  const actual = pathname.split(\"/\");
  for (const pageRoute of route.routes) {
    const expected = pageRoute.path.split(\"/\");
    if (expected.length !== actual.length) continue;
    const params = {};
    let matches = true;
    for (let index = 0; index < expected.length; index += 1) {
      const segment = expected[index];
      if (segment.startsWith(\":\")) params[segment.slice(1)] = decodeURIComponent(actual[index]);
      else if (!literalMatches(segment, actual[index])) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    const canonical = expected.map((segment, index) => segment.startsWith(\":\") ? actual[index] : segment).join(\"/\");
    return {path: pageRoute.path, params, pathname: canonical};
  }
  return null;
}

function covers(match, path) {
  if (match.type === \"every\") return true;
  if (match.type === \"exact\") return match.path === path;
  return match.path === \"/\" || path === match.path || path.startsWith(match.path + \"/\");
}

function anyCovers(matches, path) {
  return matches.some((match) => covers(match, path));
}

function text(status, body) {
  return new Response(body, {status, headers: {\"content-type\": \"text/plain; charset=utf-8\"}});
}

function redirectTo(status, location) {
  return new Response(null, {status, headers: {Location: location}});
}

function signInResponse(fail, request, env) {
  const origin = env.PUBLIC_IDP_ORIGIN || signIn.fallback;
  const target = origin + signIn.path + (fail.back ? \"?redirect_uri=\" + encodeURIComponent(request.url) : \"\");
  return redirectTo(fail.status, target);
}

function failed(fail, request, env) {
  if (fail.type === \"sign-in\") return signInResponse(fail, request, env);
  if (fail.type === \"deny\") return text(fail.status, fail.body);
  return redirectTo(302, fail.location);
}

async function readSession(request, env) {
  if (sessionPath === null) return {status: 502, ok: false, session: null, cause: \"session path is missing\"};
  try {
    const response = await env.APP.fetch(new Request(new URL(sessionPath, request.url), request));
    if (!response.ok) return {status: response.status, ok: false, session: null, cause: \"session read returned \" + response.status};
    // A body that is not JSON also counts as a failed read (not folded into anonymous).
    const session = await response.json();
    return {status: response.status, ok: true, session};
  } catch (error) {
    return {status: 502, ok: false, session: null, cause: error};
  }
}

function checkFailure(check, read, request, env) {
  const session = read.session;
  if (check.type === \"admitted\") {
    if (!read.ok) return readFailure(read);
    const subject = session?.subject;
    if (!subject || (check.kinds.length > 0 && !check.kinds.includes(subject.kind)) || typeof subject.handle !== \"string\") {
      return text(403, \"forbidden\");
    }
    return null;
  }
  if (check.type === \"signed-in\") {
    if (read.status === 401 || read.status === 403) return failed(check.fail, request, env);
    if (!read.ok) return readFailure(read);
    if (!session || session.anonymous) return failed(check.fail, request, env);
    return null;
  }
  if (!read.ok) return readFailure(read);
  if (check.type === \"declared\") return passes({type: \"declared\", kind: check.kind}, session) ? null : failed(check.fail, request, env);
  if (check.type === \"subject-kind\") return check.kinds.includes(session?.subject?.kind) ? null : failed(check.fail, request, env);
  if (check.type === \"consented\") return session?.consents?.[check.kind] === true ? null : failed(check.fail, request, env);
  return text(403, \"forbidden\");
}

// The gate returns only 3 bodies itself: forbidden for 403, not found for 404 and unavailable for 503 (0.12).
// A 5xx from the read (including an APP binding exception or a missing session path) is not folded into a permission denial; the original status and cause go to the log.
function readFailure(read) {
  if (read.status === 404) return text(404, \"not found\");
  if (read.status >= 500) {
    console.error(\"yumemi gate: session read error\", read.status, read.cause);
    return text(503, \"unavailable\");
  }
  return text(403, \"forbidden\");
}

// The gate's conditions (`WhenDeclared(kind)` / `WhenSignedIn`).
function passes(when, session) {
  if (when.type === \"declared\") return session?.declared?.[when.kind] === true;
  return Boolean(session) && !session.anonymous;
}

function safeParam(value, fallback) {
  if (!value || !value.startsWith(\"/\") || value.startsWith(\"//\") || /[\\\\\\u0000-\\u001f]/.test(value)) {
    return fallback;
  }
  try {
    const url = new URL(value, \"https://yumemi.invalid\");
    if (url.origin !== \"https://yumemi.invalid\") return fallback;
    const out = url.pathname + url.search + url.hash;
    return out.startsWith(\"//\") ? fallback : out;
  } catch (_) {
    return fallback;
  }
}

function redirectFor(redirect, session, url) {
  if (!passes(redirect.when, session)) return null;
  const location = redirect.to.type === \"fixed\"
    ? redirect.to.location
    : safeParam(url.searchParams.get(redirect.to.param), redirect.to.fallback);
  return redirectTo(302, location);
}

export async function before_route(request, env) {
  const url = new URL(request.url);
  const matched = matchRoute(url.pathname);
  if (!matched) return {request, route: null, session: undefined};
  let routed = request;
  if (matched.pathname !== url.pathname) {
    const target = new URL(request.url);
    target.pathname = matched.pathname;
    routed = new Request(target, request);
  }
  let session = undefined;
  if (readsSession) {
    const read = await readSession(request, env);
    // A 5xx from the read means the read failed, not that the person is anonymous (null). It reaches the shell as not read (undefined),
    // and on a page that needs the session the shell reads again and answers 503 (0.12).
    const unreadable = !read.ok && read.status >= 500;
    session = unreadable ? undefined : read.session;
    for (const rule of rules) {
      if (!anyCovers(rule.pages, matched.path) || anyCovers(rule.except, matched.path)) continue;
      for (const check of rule.checks) {
        const response = checkFailure(check, read, request, env);
        if (response) return {response};
      }
    }
    for (const redirect of redirects) {
      if (!anyCovers(redirect.pages, matched.path)) continue;
      if (unreadable) return {response: readFailure(read)};
      const response = redirectFor(redirect, session, url);
      if (response) return {response};
    }
  }
  const context = {path: matched.path, params: matched.params, session};
  contexts.set(routed, context);
  return {request: routed, route: {path: matched.path, params: matched.params}, session};
}

function isHtml(response) {
  return response.headers.get(\"content-type\")?.startsWith(\"text/html\") ?? false;
}

function tracksPageview(context) {
  return pageviewRoutes.includes(context.path) && Object.values(context.params).every((value) => value !== \"\")
    && pageviewOnly.every((when) => passes(when, context.session));
}

export async function after_response(request, env, response) {
  const context = contexts.get(request);
  if (!context) return response;
  let output = response;
  const csp = Object.hasOwn(cspRoutes, context.path) ? cspRoutes[context.path] : null;
  if (csp !== null && isHtml(output)) {
    const headers = new Headers(output.headers);
    headers.set(\"content-security-policy\", csp);
    output = new Response(output.body, {status: output.status, statusText: output.statusText, headers});
  }
  if (!tracksPageview(context) || output.status !== 200 || !isHtml(output)) return output;
  // The counting mark is the same meta alone for a page load and a client navigation fetch. Only the sender in client.mjs sends it.
  const html = await output.text();
  const offset = html.indexOf(\"</head>\");
  if (offset < 0) throw new Error(\"SSR head is missing\");
  return new Response(html.slice(0, offset) + pageviewMark + html.slice(offset), {
    status: output.status,
    statusText: output.statusText,
    headers: new Headers(output.headers),
  });
}

export function serve(dispatch) {
  return {
    async fetch(request, env) {
      const before = await before_route(request, env);
      if (before.response) return before.response;
      const response = await dispatch(before.request, env, before);
      return after_response(before.request, env, response);
    },
  };
}
"
