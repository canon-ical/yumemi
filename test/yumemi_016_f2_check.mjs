// yumemi-016-f2(0.16.0 F2)── 門(`build/f2-gate/<variant>/gate.mjs`、`yumemi_016_f2_test.gleam` が書く)の `serve` を、
// session の読み(`/api/session`)を B9 の `http.mjs`(`judge` と `execute` の `consentBake`)で返す偽の APP で回す。
// 読みの応答には browser の cookie の他に、session の cookie・別の名・名の頭が同じ別の名(`_fxx`)の `Set-Cookie` も足す。
// `yumemi_016_f2_test_ffi.mjs` が `node test/yumemi_016_f2_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。
// `page`:同意を持つログイン済みの人の頁に `_fx` の行だけが載る。cookie を持って来た 2 回目からは焼きも行も無い。
// `stops`:門の redirect(sign-in・`Redirect`)・Deny の 403 と 404 にも載る。匿名・同意の無い人・読みの 5xx では載らない。
// `failure`:失敗の頁に替えた後(門の失敗・route に当たらない path)にも載る。`Every` が読んだ `env.SVELTE` の
//   `public` の応答に載るときは `cache-control` が `private, no-store` に替わり、載らない応答は元のまま(r2)。
// `shell`:門が session を読まない面で、shell が自分で読んで預けた行が載る(URL の `-` を `_` に戻した要求でも)。
// `none`:名を持たない門(宣言しない app)は何も通さない。
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");
const { target } = await import("../build/dev/javascript/yumemi/yumemi/server/target.mjs");

class Ok { constructor(value) { this[0] = value; } }
class Er { constructor(value) { this[0] = value; } }
const c = {
  tag: (value) => value?.tag ?? (typeof value === "string" ? value : undefined), None: class {}, Some: class {}, toList: (items) => items,
  checked: (value) => value, scalar: {}, parse: (_scalar, value) => value, encode: (value) => value ?? null,
};
const targetWith = () => target({
  after: null,
  secret: async (name) => ({ BK: "k".repeat(32) })[name] ?? null,
  vars: (name) => ({ COOKIE_DOMAIN: "app.test" })[name],
  outbox: null, limit: async () => true, signal: null, app: null, assets: null,
}, undefined);
const browserCookie = {
  cookie: "_fx", binding: "BK", maxAgeDays: 400,
  declarations: [{ kind: "adult", claim: "adult_declared_at", maxAgeDays: 395, consent: "identity" }, { kind: "region", claim: "region_declared_at", maxAgeDays: 30 }],
};
const sessionRecord = { name: "session_read", method: "GET", path: "/api/session", who: "anyone" };
let rows = [];
const h = http({
  c, registry: [], attached: [], Ok, Error: Er, hosts: {}, roles: { session_read: ["read_session"] }, ports: {},
  runtime: { run: async (_db, key, args) => { rows.push([key, args]); return []; }, resolveSession: async () => null },
  accepted: {}, args: {}, modules: {}, phaseGates: {}, browserCookie, hooks: {}, entryCredential: (entry) => entry.credential,
});
const at = "2026-11-12T00:00:00.000Z";
const resolved = (consents, kind = "guest") => ({
  party: 7, subject_kind: kind, subject_id: "u1", handle: "hana", phase: "onboarded",
  consents: consents.map((name) => ({ kind: name, subject: null })), suspended: false,
});
// session の cookie の値 → 読みの主体
const sessions = { consent: resolved(["identity", "use"]), member: resolved(["identity"], "member"), plain: resolved(["use"]) };
const others = ["session=renewed; Path=/; HttpOnly; Secure", "other=1; Path=/", "_fxx=1; Path=/"];
let mode;
let reads;
const reset = () => { mode = { session: 200 }; reads = 0; rows = []; };

function jar(header) {
  const found = {};
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) found[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return found;
}

const APP = {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/session") return new Response("{}", { status: 404 });
    reads += 1;
    if (mode.session === "text") return new Response("<html>not json</html>", { status: 200, headers: [["set-cookie", "_fx=text; Path=/"]] });
    if (mode.session !== 200) return new Response("down", { status: mode.session, headers: [["set-cookie", "_fx=down; Path=/"]] });
    const cookies = jar(request.headers.get("cookie"));
    const browser = cookies._fx ? await h.verifyBrowser(targetWith(), cookies._fx, at) : null;
    const s = { target: targetWith(), trace: [], setCookies: [], at, entry: { name: "www", credential: null }, resolved: sessions[cookies.session] ?? null, browser, args: {}, record: sessionRecord };
    const judged = await h.judge(s);
    if (!(judged instanceof Ok)) return judged[0];
    const response = await h.execute(s);
    const headers = new Headers(response.headers);
    for (const line of others) headers.append("set-cookie", line);
    return new Response(await response.text(), { status: response.status, headers });
  },
};
const env = { APP, PUBLIC_IDP_ORIGIN: "https://id.example" };
const pageHeaders = { accept: "text/html", "sec-fetch-dest": "document" };

for (const variant of ["plain", "failure", "unread", "none"]) {
  fs.writeFileSync(path.join(root, "build/f2-gate", variant, "route.mjs"),
    "export const routes = " + JSON.stringify(["/article/:slug", "/enter", "/for_stores", "/forbidden", "/home", "/members", "/open"].map((p) => ({ path: p }))) + ";\n");
}
const load = (variant) => import(pathToFileURL(path.join(root, "build/f2-gate", variant, "gate.mjs")).href);

// 偽の shell:`shellReads` なら門の後に自分で session を読み、行を門に預ける(生成の shell の session の Vars と同じ字)
// `svelte` なら route に当たらない `/_app/` の path は `env.SVELTE` の形(200・`public, max-age=3600`)で返す
function page(gate, { shellReads = false, svelte = false } = {}) {
  return async (request, env, before) => {
    if (svelte && before.route === null && new URL(request.url).pathname.startsWith("/_app/")) return new Response("asset", { status: 200, headers: { "content-type": "text/javascript", "cache-control": "public, max-age=3600" } });
    if (before.route === null) return new Response("<html><head></head><body>missing</body></html>", { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
    if (shellReads && before.session === undefined) {
      const response = await env.APP.fetch(new Request(new URL("/api/session", request.url), request));
      if (response.ok) {
        await response.json();
        gate.holdBrowserCookies(request, response);
      }
    }
    return new Response("<html><head></head><body>page</body></html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  };
}
// 偽の失敗の頁(shell の `gateFailurePage`):門の平文の失敗を html に替える(元の header は持たない)
function failurePage(gate) {
  return async (request, _env, response) => {
    if (!gate.isPlain(response) || !gate.wantsPage(request)) return response;
    return new Response("<html><head></head><body>failure</body></html>", { status: response.status, headers: { "content-type": "text/html; charset=utf-8", "x-yumemi-failure": String(response.status) } });
  };
}

async function get(server, pathname, cookies = {}, headers = pageHeaders) {
  const cookie = Object.entries(cookies).map(([k, v]) => k + "=" + v).join("; ");
  const response = await server.fetch(new Request("https://www.example" + pathname, { headers: { ...headers, ...(cookie ? { cookie } : {}) } }), env);
  return { status: response.status, location: response.headers.get("location"), lines: response.headers.getSetCookie(), cache: response.headers.get("cache-control"), text: await response.text(), failure: response.headers.get("x-yumemi-failure") };
}
const browserRows = () => rows.filter((row) => row[0] === "framework/browser").length;
// `_fx` の行が 1 つだけで、他の名(session・other・_fxx)が無い
const onlyBrowser = (got) => got.lines.length === 1 && got.lines[0].startsWith("_fx=") && got.lines[0].includes("Domain=app.test");
const valueOf = (got) => got.lines[0].slice(4, got.lines[0].indexOf(";"));

async function pageCase() {
  const gate = await load("plain");
  const server = gate.serve(page(gate));
  reset();
  const first = await get(server, "/home", { session: "consent" });
  check("first page: 200 with exactly one Set-Cookie, the browser cookie _fx (session / other / _fxx are not passed)", first.status === 200 && first.text.includes("page") && onlyBrowser(first), first);
  check("first page: the bake wrote one framework/browser row", browserRows() === 1, rows);
  const baked = await h.verifyBrowser(targetWith(), valueOf(first), at);
  check("the passed cookie holds the declaration", baked?.declared?.adult === true, baked);
  check("first page: the response carrying the line is cache-control: private, no-store", first.cache === "private, no-store", first);
  for (const pathname of ["/home", "/article/1", "/home"]) {
    const next = await get(server, pathname, { session: "consent", _fx: valueOf(first) });
    check(`with the cookie, ${pathname}: no Set-Cookie, no new row, cache-control untouched`, next.status === 200 && next.lines.length === 0 && browserRows() === 1 && next.cache === null, { next, rows });
  }
  check("one session read per page request (the gate's)", reads === 4, reads);
  // cookie を持たないブラウザ(通らなかったとき)は毎回焼く ── 通った cookie を持てば止まることの対照
  reset();
  await get(server, "/home", { session: "consent" });
  await get(server, "/home", { session: "consent" });
  check("control: without the cookie each page bakes a new row", browserRows() === 2, rows);
}

async function stops() {
  const gate = await load("plain");
  const server = gate.serve(page(gate));
  reset();
  // 同意 `use` の無い member:`/members` は sign-in へ 302
  let got = await get(server, "/members", { session: "member" });
  check("Consented fails → 302 to sign-in carries the browser cookie", got.status === 302 && got.location?.startsWith("https://id.example/auth/sign-in") && onlyBrowser(got), got);
  reset();
  got = await get(server, "/forbidden", { session: "consent" });
  check("Deny 403 carries the browser cookie", got.status === 403 && got.text === "members only" && onlyBrowser(got), got);
  reset();
  got = await get(server, "/enter?next=/article/9", { session: "consent" });
  check("Redirect (declared → next) carries the browser cookie", got.status === 302 && got.location === "/article/9" && onlyBrowser(got), got);
  reset();
  got = await get(server, "/article/1", { session: "plain" });
  check("no consent: no bake, Deny 404 has no Set-Cookie", got.status === 404 && got.lines.length === 0 && browserRows() === 0, got);
  reset();
  got = await get(server, "/home");
  check("anonymous: 302 to sign-in with no Set-Cookie", got.status === 302 && got.lines.length === 0 && browserRows() === 0, got);
  reset();
  got = await get(server, "/open");
  check("anonymous on an open page: 200 with no Set-Cookie", got.status === 200 && got.lines.length === 0, got);
  reset();
  mode.session = 500;
  const logs = [];
  const before = console.error;
  console.error = (...items) => logs.push(items.map(String).join(" "));
  try { got = await get(server, "/home", { session: "consent" }); } finally { console.error = before; }
  check("session read 5xx: 503 and its Set-Cookie is not passed (the gate logs one line)", got.status === 503 && got.lines.length === 0 && logs.length === 1 && logs[0].startsWith("yumemi gate: session read error 500"), { got, logs });
  reset();
  mode.session = "text";
  const textLogs = [];
  console.error = (...items) => textLogs.push(items.map(String).join(" "));
  try { got = await get(server, "/home", { session: "consent" }); } finally { console.error = before; }
  check("session read 2xx with a non-JSON body: 503 and its Set-Cookie is not passed (held only after json)", got.status === 503 && got.lines.length === 0 && textLogs.length === 1, { got, textLogs });
  reset();
  got = await get(server, "/nowhere", { session: "consent" });
  check("unmatched path without a failure page: no session read, no Set-Cookie", got.status === 404 && got.lines.length === 0 && reads === 0, { got, reads });
}

async function failureCase() {
  const gate = await load("failure");
  const server = gate.serve(page(gate, { svelte: true }), failurePage(gate));
  reset();
  let got = await get(server, "/forbidden", { session: "consent" });
  check("gate Deny replaced by the failure page keeps the browser cookie", got.status === 403 && got.failure === "403" && got.text.includes("failure") && onlyBrowser(got), got);
  reset();
  got = await get(server, "/nowhere", { session: "consent" });
  check("unmatched page request (Every read): the 404 page carries the browser cookie", got.status === 404 && got.text.includes("missing") && onlyBrowser(got) && reads === 1, { got, reads });
  reset();
  got = await get(server, "/nowhere");
  check("unmatched, anonymous: the sign-in redirect has no Set-Cookie", got.status === 302 && got.lines.length === 0, got);
  reset();
  got = await get(server, "/home", { session: "consent" });
  check("page 200 carries the browser cookie (failure serve)", got.status === 200 && onlyBrowser(got), got);
  const next = await get(server, "/home", { session: "consent", _fx: valueOf(got) });
  check("with the cookie: no Set-Cookie, no new row (failure serve)", next.lines.length === 0 && browserRows() === 1, { next, rows });
  // `Every` が読む面の `env.SVELTE`(route に当たらない、頁を求める要求)── ゲート 2 の P1-1 の probe の形
  reset();
  got = await get(server, "/_app/x.js", { session: "consent" });
  check("env.SVELTE public response that gets the line: cache-control becomes private, no-store", got.status === 200 && got.text === "asset" && onlyBrowser(got) && got.cache === "private, no-store", got);
  const again = await get(server, "/_app/x.js", { session: "consent", _fx: valueOf(got) });
  check("env.SVELTE response without a line keeps public, max-age=3600", again.status === 200 && again.lines.length === 0 && again.cache === "public, max-age=3600", again);
}

async function shell() {
  const gate = await load("unread");
  const server = gate.serve(page(gate, { shellReads: true }));
  reset();
  let got = await get(server, "/home", { session: "consent" });
  check("the gate does not read; the shell's own read passes only the browser cookie", got.status === 200 && reads === 1 && onlyBrowser(got) && browserRows() === 1, { got, reads });
  const next = await get(server, "/home", { session: "consent", _fx: valueOf(got) });
  check("shell read with the cookie: no Set-Cookie, no new row", next.lines.length === 0 && browserRows() === 1, { next, rows });
  reset();
  got = await get(server, "/for-stores", { session: "consent" });
  check("URL /for-stores (routed to /for_stores): the shell's held line still reaches the response", got.status === 200 && onlyBrowser(got), got);
  reset();
  got = await get(server, "/home", { session: "plain" });
  check("shell read without the consent: no Set-Cookie", got.status === 200 && got.lines.length === 0, got);
}

async function none() {
  const gate = await load("none");
  check("without the name the gate has no holdBrowserCookies", gate.holdBrowserCookies === undefined, Object.keys(gate));
  const server = gate.serve(page(gate));
  reset();
  const got = await get(server, "/home", { session: "consent" });
  check("without the name the page carries no Set-Cookie (as before)", got.status === 200 && got.lines.length === 0, got);
}

const which = process.argv[2];
const cases = { page: pageCase, stops, failure: failureCase, shell, none };
if (cases[which]) await cases[which]();
else check("known case", false, which);
console.log(out.join("\n"));
