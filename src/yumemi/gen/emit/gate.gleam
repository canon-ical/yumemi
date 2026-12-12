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
  text_with(header, gate, route_paths, live, case failure {
    True -> FailurePage
    False -> PlainFailure
  }, browser_cookie)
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

/// `text_cookies` の失敗の扱いを 3 つの値で選ぶ形(0.19.0)。生成器は `FailurePage` か `StandardFailure` を渡す。
pub fn text_with(
  header: String,
  gate: Gate,
  route_paths: List(String),
  live: Bool,
  failure: Failure,
  browser_cookie: option.Option(String),
) -> String {
  let reads_session = reads_session(gate)
  let #(pageview_routes, pageview_only) = case gate.pageview {
    Some(pageview) -> #(
      expand(pageview.pages, route_paths),
      list.map(pageview.only, when_js),
    )
    None -> #([], [])
  }
  header
  <> "\n\n"
  <> "import * as route from \"./route.mjs\";\n\n"
  <> "const signIn = {path: "
  <> quoted(gate.sign_in_path)
  <> ", fallback: "
  <> quoted(gate.sign_in_fallback)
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
  <> case live {
    True ->
      string.replace(
        runtime_for(gate, failure),
        "if (!tracksPageview(context) ||",
        "if (request.headers.has(blockHeader) || !tracksPageview(context) ||",
      )
    False -> runtime_for(gate, failure)
  }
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
  "// 016-f2:session の読みの応答の `Set-Cookie` のうち browser の cookie(`browserCookie` の名)の行だけを要求ごとに預け、
// `serve` がその要求の応答(頁・門の redirect と失敗・失敗の頁)へ足す。他の名(session の cookie など)は通さない。
// 預けるのは読みが 2xx で本文が JSON として読めたときだけ。shell が自分で session を読んだときも同じ口(`holdBrowserCookies`)で預ける。
// 行を足した応答は人ごとの署名入りの cookie を持つので、`cache-control` を `private, no-store` に上書きする(元が `public` でも)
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
// 016-f2:応答に、その要求の session の読みが返した browser の cookie の行を足す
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
// 016-f2:応答に、その要求の session の読みが返した browser の cookie の行を足す(失敗の頁に替えた後にも)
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
  "// 0.19.0:門と生成の shell の字の失敗。ページを求める要求なら、`serve` の 2 つ目の引数(標準の失敗のページ)に替わる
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

// ページを求める要求:GET か HEAD で、断片の口(`x-yumemi-block`)でなく、`sec-fetch-dest: document` か `accept` に
// `text/html` があるか client 遷移の fetch(`x-yumemi-navigate`)。それ以外(asset・島や test の fetch)は字のまま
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
        // 0.19.0:門で止めた字の失敗は、ページを求める要求なら標準の失敗のページ(Layout も API も使わない同じ 1 枚)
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
  "// 0.14.3:門と生成の shell の平文の失敗。頁を求める要求なら、`serve` の 2 つ目の引数(失敗の頁)に替わる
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

// 頁を求める要求:GET か HEAD で、断片の口(`x-yumemi-block`)でなく、`sec-fetch-dest: document` か `accept` に
// `text/html` があるか client 遷移の fetch(`x-yumemi-navigate`)。それ以外(asset・島や test の fetch)は平文のまま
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
    // 0.14.3:route に当たらない path の頁を求める要求にも `Every` の規則を掛ける(外枠つきの 404 を、その面を
    // 使える人にだけ出す)。`except` と `Exact`・`Prefix` は route の綴りに掛かるので見ない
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
      // route に当たらない path の失敗の頁にも `Every` の CSP を付ける(after_response が付けるのは route の CSP だけ)
      if (before.route === null && response.headers.has(\"x-yumemi-failure\")) return withPolicy(before.request, response);
      return after_response(before.request, env, response);
"

fn failure_serve(gate: Gate) -> String {
  let csp = case csp_unmatched(gate) {
    Some(value) -> quoted(value)
    None -> "null"
  }
  "// 門で止めた失敗の頁にも、その route の CSP を付ける(client 遷移が照合する値と同じ)。route に当たらない path は
// `Every` の CSP(0.14.3 r2)
const cspUnmatched = " <> csp <> ";\n" <> failure_serve_tail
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
  "// 面の中の location へ、要求の path + search を param に付けて返す。面の中の path でなければ付けない(safeParam の判定)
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
    // 本文が JSON でないのも読めなかった方(匿名に畳まない)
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

// 門が自分で返す本文は 403 の forbidden・404 の not found・503 の unavailable の 3 つ(0.12)。
// 読みの 5xx(APP binding の例外・session の path が無いときを含む)は権限の拒否に畳まず、元の status と原因を log に出す
function readFailure(read) {
  if (read.status === 404) return text(404, \"not found\");
  if (read.status >= 500) {
    console.error(\"yumemi gate: session read error\", read.status, read.cause);
    return text(503, \"unavailable\");
  }
  return text(403, \"forbidden\");
}

// 門の条件(`WhenDeclared(kind)` / `WhenSignedIn`)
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
    // 読みの 5xx は「読めなかった」で匿名(null)ではない。shell へは読んでいない(undefined)として渡し、
    // session を要る頁では shell が読み直して 503 にする(0.12)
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
  // 数える印は頁の読み込みでも client 遷移の fetch でも同じ meta だけ。送るのは client.mjs の送り手 1 つ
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
