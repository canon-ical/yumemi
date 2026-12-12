// GENERATED from public/src/{gate.gleam,pages/**} and src/{entry,server}.gleam [sha256:a21dd60abaf9] — do not edit

import * as route from "./route.mjs";

const signIn = {path: "/auth/sign-in", fallback: ""};
const readsSession = false;
const sessionPath = "/fixture/session";
const rules = [];
const redirects = [];
const cspRoutes = {};
const pageviewRoutes = [];
const blockHeader = "x-yumemi-block";
const pageviewOnly = [];

const contexts = new WeakMap();
const pageviewMark = "<meta name=\"yumemi-pageview\">";

function literalMatches(segment, value) {
  return segment === value || segment.replaceAll("_", "-") === value;
}

function matchRoute(pathname) {
  const actual = pathname.split("/");
  for (const pageRoute of route.routes) {
    const expected = pageRoute.path.split("/");
    if (expected.length !== actual.length) continue;
    const params = {};
    let matches = true;
    for (let index = 0; index < expected.length; index += 1) {
      const segment = expected[index];
      if (segment.startsWith(":")) params[segment.slice(1)] = decodeURIComponent(actual[index]);
      else if (!literalMatches(segment, actual[index])) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    const canonical = expected.map((segment, index) => segment.startsWith(":") ? actual[index] : segment).join("/");
    return {path: pageRoute.path, params, pathname: canonical};
  }
  return null;
}

function covers(match, path) {
  if (match.type === "every") return true;
  if (match.type === "exact") return match.path === path;
  return match.path === "/" || path === match.path || path.startsWith(match.path + "/");
}

function anyCovers(matches, path) {
  return matches.some((match) => covers(match, path));
}

// 0.14.3: plain-text failures of the gate and the generated shell. For a request that asks for a page, the second argument of `serve` (the failure page) replaces them.
const plainFailures = new WeakSet();

function text(status, body) {
  const response = new Response(body, {status, headers: {"content-type": "text/plain; charset=utf-8"}});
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
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (request.headers.has("x-yumemi-block")) return false;
  if (request.headers.has("x-yumemi-navigate")) return true;
  if (request.headers.get("sec-fetch-dest") === "document") return true;
  return (request.headers.get("accept") ?? "").includes("text/html");
}

function coversEvery(rule) {
  return rule.pages.some((match) => match.type === "every");
}

function redirectTo(status, location) {
  return new Response(null, {status, headers: {Location: location}});
}

function signInResponse(fail, request, env) {
  const origin = env.PUBLIC_IDP_ORIGIN || signIn.fallback;
  const target = origin + signIn.path + (fail.back ? "?redirect_uri=" + encodeURIComponent(request.url) : "");
  return redirectTo(fail.status, target);
}

function failed(fail, request, env) {
  if (fail.type === "sign-in") return signInResponse(fail, request, env);
  if (fail.type === "deny") return text(fail.status, fail.body);
  return redirectTo(302, fail.location);
}

async function readSession(request, env) {
  if (sessionPath === null) return {status: 502, ok: false, session: null, cause: "session path is missing"};
  try {
    const response = await env.APP.fetch(new Request(new URL(sessionPath, request.url), request));
    if (!response.ok) return {status: response.status, ok: false, session: null, cause: "session read returned " + response.status};
    // A body that is not JSON also counts as a failed read (not folded into anonymous).
    const session = await response.json();
    return {status: response.status, ok: true, session};
  } catch (error) {
    return {status: 502, ok: false, session: null, cause: error};
  }
}

function checkFailure(check, read, request, env) {
  const session = read.session;
  if (check.type === "admitted") {
    if (!read.ok) return readFailure(read);
    const subject = session?.subject;
    if (!subject || (check.kinds.length > 0 && !check.kinds.includes(subject.kind)) || typeof subject.handle !== "string") {
      return text(403, "forbidden");
    }
    return null;
  }
  if (check.type === "signed-in") {
    if (read.status === 401 || read.status === 403) return failed(check.fail, request, env);
    if (!read.ok) return readFailure(read);
    if (!session || session.anonymous) return failed(check.fail, request, env);
    return null;
  }
  if (!read.ok) return readFailure(read);
  if (check.type === "declared") return passes({type: "declared", kind: check.kind}, session) ? null : failed(check.fail, request, env);
  if (check.type === "subject-kind") return check.kinds.includes(session?.subject?.kind) ? null : failed(check.fail, request, env);
  if (check.type === "consented") return session?.consents?.[check.kind] === true ? null : failed(check.fail, request, env);
  return text(403, "forbidden");
}

// The gate returns only 3 bodies itself: forbidden for 403, not found for 404 and unavailable for 503 (0.12).
// A 5xx from the read (including an APP binding exception or a missing session path) is not folded into a permission denial; the original status and cause go to the log.
function readFailure(read) {
  if (read.status === 404) return text(404, "not found");
  if (read.status >= 500) {
    console.error("yumemi gate: session read error", read.status, read.cause);
    return text(503, "unavailable");
  }
  return text(403, "forbidden");
}

// The gate's conditions (`WhenDeclared(kind)` / `WhenSignedIn`).
function passes(when, session) {
  if (when.type === "declared") return session?.declared?.[when.kind] === true;
  return Boolean(session) && !session.anonymous;
}

function safeParam(value, fallback) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f]/.test(value)) {
    return fallback;
  }
  try {
    const url = new URL(value, "https://yumemi.invalid");
    if (url.origin !== "https://yumemi.invalid") return fallback;
    const out = url.pathname + url.search + url.hash;
    return out.startsWith("//") ? fallback : out;
  } catch (_) {
    return fallback;
  }
}

function redirectFor(redirect, session, url) {
  if (!passes(redirect.when, session)) return null;
  const location = redirect.to.type === "fixed"
    ? redirect.to.location
    : safeParam(url.searchParams.get(redirect.to.param), redirect.to.fallback);
  return redirectTo(302, location);
}

export async function before_route(request, env) {
  const url = new URL(request.url);
  const matched = matchRoute(url.pathname);
  if (!matched) {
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
  return response.headers.get("content-type")?.startsWith("text/html") ?? false;
}

function tracksPageview(context) {
  return pageviewRoutes.includes(context.path) && Object.values(context.params).every((value) => value !== "")
    && pageviewOnly.every((when) => passes(when, context.session));
}

export async function after_response(request, env, response) {
  const context = contexts.get(request);
  if (!context) return response;
  let output = response;
  const csp = Object.hasOwn(cspRoutes, context.path) ? cspRoutes[context.path] : null;
  if (csp !== null && isHtml(output)) {
    const headers = new Headers(output.headers);
    headers.set("content-security-policy", csp);
    output = new Response(output.body, {status: output.status, statusText: output.statusText, headers});
  }
  if (request.headers.has(blockHeader) || !tracksPageview(context) || output.status !== 200 || !isHtml(output)) return output;
  // The counting mark is the same meta alone for a page load and a client navigation fetch. Only the sender in client.mjs sends it.
  const html = await output.text();
  const offset = html.indexOf("</head>");
  if (offset < 0) throw new Error("SSR head is missing");
  return new Response(html.slice(0, offset) + pageviewMark + html.slice(offset), {
    status: output.status,
    statusText: output.statusText,
    headers: new Headers(output.headers),
  });
}

// The failure page the gate stopped also gets the route's CSP (the same value client navigation checks). A path that matches no route gets
// the `Every` CSP (0.14.3 r2).
const cspUnmatched = null;
function withPolicy(request, response) {
  const matched = matchRoute(new URL(request.url).pathname);
  const csp = matched === null ? cspUnmatched : Object.hasOwn(cspRoutes, matched.path) ? cspRoutes[matched.path] : null;
  if (csp === null || !isHtml(response)) return response;
  const headers = new Headers(response.headers);
  headers.set("content-security-policy", csp);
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
      const response = await dispatch(before.request, env, before);
      // The failure page at a path that matches no route also gets the `Every` CSP (after_response adds only the route's CSP).
      if (before.route === null && response.headers.has("x-yumemi-failure")) return withPolicy(before.request, response);
      return after_response(before.request, env, response);
    },
  };
}
