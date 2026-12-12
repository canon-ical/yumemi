// standard-failure(0.19.0)── 失敗の頁を書かない面の標準の失敗のページ。article の fixture の写しの public 面に門(全頁
// sign-in・`/article` は member だけで `Deny(403, "members only")`・全頁に CSP)を足して生成器を走らせ(compile 済みの
// `build/dev/javascript/yumemi/yumemi/gen.mjs`)、面を `gleam build` し、生成の `shell.mjs` を偽の APP で叩く。
// `src/failure.gleam` は置かない。後半は同じ shell を node の HTTP で立て、Chromium で開く(外の資源を読まないこと、
// client 遷移で当たらない読みの 404 に移ったときにページを読み直して標準のページが出ること、戻ること)。
//
// 見るのは「status と種類が合うか」:ページを求める要求は標準のページ(元の status、`text/html`、yumemi の名と印、種類の
// 文言)、求めない要求は 0.18 と同じ字(status・`text/plain`・body)。秒・回数・byte の数は合否に置かない。
// 1 行 1 件の ok / NG。写しは `build/standard-failure-fx`(git の外、esbuild の symlink は写しの中だけ)。
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { primeFingerprint } from "./yumemi_hex_quiet.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "standard-failure-fx");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);
function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000 });
  fs.writeFileSync(path.join(work, log), `${result.stdout ?? ""}${result.stderr ?? ""}`);
  return result.status;
}

// ── 写しと生成 ─────────────────────────────────────────────────────────────────
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const app = path.join(work, "article");
fs.cpSync(path.join(root, "gen/fixtures/article"), app, { recursive: true });
fs.rmSync(path.join(app, "public/build"), { recursive: true, force: true });
const face = path.join(app, "public/src");
fs.writeFileSync(path.join(face, "gate.gleam"), `import yumemi/gate.{
  Csp, Deny, Every, Exact, Gate, ImgSrc, NoPageview, Prefix, Rule, SignIn, SignedIn, SubjectKind, ToSignIn,
}

pub const gate: gate.Gate = Gate(
  sign_in: SignIn(path: "/auth/sign-in", fallback_origin: "https://auth.example"),
  rules: [
    Rule(pages: [Every], except: [Exact("/status")], checks: [
      SignedIn(fail: ToSignIn(status: 302, back: True)),
    ]),
    Rule(pages: [Prefix("/article")], except: [], checks: [
      SubjectKind(kinds: ["member"], fail: Deny(status: 403, body: "members only")),
    ]),
  ],
  redirects: [],
  csp: [Csp(pages: [Every], directives: [ImgSrc(hosts: ["img.example"])])],
  pageview: NoPageview,
)
`);
for (const name of ["public", "admin"]) {
  fs.mkdirSync(path.join(app, name, "node_modules/.bin"), { recursive: true });
  fs.symlinkSync(path.join(root, "node_modules/.bin/esbuild"), path.join(app, name, "node_modules/.bin/esbuild"));
  fs.symlinkSync(path.join(root, "node_modules/esbuild"), path.join(app, name, "node_modules/esbuild"));
  const toml = path.join(app, name, "gleam.toml");
  fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace('path = "../../../.."', `path = ${JSON.stringify(root)}`));
}
const runner = path.join(work, "gen-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(root, "build/dev/javascript/yumemi/yumemi/gen.mjs")).href)};\nmain();\n`);
const genStatus = run(process.execPath, [runner, app, app], root, "gen.txt");
const genLog = fs.readFileSync(path.join(work, "gen.txt"), "utf8");
check("generator: the face without a failure page generates with stop code 0", genStatus === 0 && genLog.includes("Exit code: 0"), genLog.slice(-600));
primeFingerprint(path.join(app, "public"));
const buildStatus = run("gleam", ["build", "--target", "javascript"], path.join(app, "public"), "build.txt");
check("face: the generated face compiles", buildStatus === 0, fs.readFileSync(path.join(work, "build.txt"), "utf8").slice(-800));
if (buildStatus !== 0) {
  console.log(out.join("\n"));
  process.exit(0);
}

const built = path.join(app, "public/build/dev/javascript/public");
const gateText = fs.readFileSync(path.join(built, "gen/gate.mjs"), "utf8");
check("gate: serve takes the standard page, exports plain / isPlain / wantsPage, no Every rule on unmatched paths", gateText.includes("export function serve(dispatch, failure = null)") && gateText.includes("export {text as plain};") && gateText.includes("export function isPlain(response)") && gateText.includes("export function wantsPage(request)") && !gateText.includes("coversEvery") && !gateText.includes("withPolicy") && gateText.includes("  if (!matched) return {request, route: null, session: undefined};\n"));
const shellFile = path.join(built, "gen/shell.mjs");
const shellText = fs.readFileSync(shellFile, "utf8");
check("shell: imports the standard page from yumemi, no failure page spec", shellText.includes('import * as standardFailure from "../../yumemi/yumemi/front/standard_failure.mjs";') && !shellText.includes("failureSpec") && !shellText.includes("x-yumemi-failure"));
check("client.mjs: the standard page stays out of the client bundle", !fs.readFileSync(path.join(app, "public/priv/static/_yumemi/client.mjs"), "utf8").includes("This page could not be found"));
// 描画の例外を起こす写し(renderPage の中で投げる)
fs.writeFileSync(path.join(built, "gen/shell_broken.mjs"), shellText.replace("async function renderPage(request, env, matched, gateSession) {\n", "async function renderPage(request, env, matched, gateSession) {\n  if (new URL(request.url).pathname === \"/status\") throw new Error(\"broken render\");\n"));
check("shell_broken: the render exception is planted", fs.readFileSync(path.join(built, "gen/shell_broken.mjs"), "utf8").includes("broken render"));

const shellModule = await import(pathToFileURL(shellFile).href);
const shell = shellModule.default;
const broken = (await import(pathToFileURL(path.join(built, "gen/shell_broken.mjs")).href)).default;

// ── 偽の APP ──────────────────────────────────────────────────────────────────
const article = {
  article: { slug: "42", title: "本日の記事", body: "本文", version: 1, order: 0, category: "news", tags: { keys: ["fixture"] } },
  category: { name: "news" },
  tags: [{ name: "fixture" }],
  theme: null,
};
let mode;
const reset = () => { mode = { read: 200, session: 200, signedIn: true, kind: "member" }; };
reset();
let requests = [];
const APP = {
  async fetch(request) {
    const url = new URL(request.url);
    requests.push(url.pathname);
    if (url.pathname === "/api/session" || url.pathname === "/fixture/session") {
      if (mode.session !== 200) return new Response("down", { status: mode.session });
      return Response.json(mode.signedIn ? { anonymous: false, subject: { id: "u1", handle: "hana", kind: mode.kind } } : { anonymous: true });
    }
    if (url.pathname.startsWith("/api/articles/")) {
      if (mode.read === "throw") throw new Error("APP binding failed");
      if (mode.read === "bad") return Response.json({ nothing: true });
      if (mode.read !== 200 || url.pathname !== "/api/articles/42") return new Response("{}", { status: mode.read === 200 ? 404 : mode.read });
      return Response.json(article);
    }
    if (url.pathname === "/api/widgets") return Response.json({ rows: [] });
    return new Response("{}", { status: 404 });
  },
};
const env = { APP, PUBLIC_PUBLIC_ORIGIN: "https://www.example", PUBLIC_IDP_ORIGIN: "https://id.example" };
const pageHeaders = { accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "sec-fetch-dest": "document" };
const apiHeaders = { accept: "*/*" };
async function get(target, pathname, headers = pageHeaders, init = {}) {
  requests = [];
  const response = await target.fetch(new Request("https://www.example" + pathname, { headers, ...init }), env, { waitUntil() {} });
  return { status: response.status, headers: response.headers, text: await response.text(), requests: [...requests] };
}
const messages = {
  forbidden: "You do not have access to this page.",
  unavailable: "This page is not available right now. Please try again later.",
  not_found: "This page could not be found.",
};
const STANDARD_CSP = "default-src 'none'; style-src 'unsafe-inline'";
// 標準のページ:元の status、HTML、yumemi の名と印(SVG)、status の数と種類の文言。Layout・client・失敗の頁の印は無い
const isStandard = (item, status, kind) =>
  item.status === status
  && (item.headers.get("content-type") ?? "").startsWith("text/html")
  && item.headers.get("cache-control") === "no-store"
  && !item.headers.has("x-yumemi-failure")
  && item.text.startsWith("<!doctype html><html lang=\"en\">")
  && item.text.includes('aria-label="yumemi"')
  && item.text.includes(`<h1>${status}</h1>`)
  && item.text.includes(messages[kind])
  && Object.entries(messages).every(([other, text]) => other === kind || !item.text.includes(text))
  && !item.text.includes("data-yumemi-area")
  && !item.text.includes("/_yumemi/client.mjs")
  && !item.text.includes("yumemi-pageview");
const isPlain = (item, status, body) => item.status === status && (item.headers.get("content-type") ?? "").startsWith("text/plain") && item.text === body && !item.headers.has("x-yumemi-failure");
const summary = (item) => `${item.status} ${item.headers.get("content-type")} ${item.headers.get("content-security-policy")} ${JSON.stringify(item.requests)} ${item.text.slice(0, 120)}`;
const CSP = "img-src 'self' https://img.example";

// ── 頁(200)は今のまま ───────────────────────────────────────────────────────────
const ok = await get(shell, "/article/42");
check("page 200: the page itself, not the standard page", ok.status === 200 && ok.text.includes("本日の記事") && !ok.text.includes("This page"), summary(ok));

// ── 殻の失敗(門を通った後)──────────────────────────────────────────────────────────
const table = [
  ["root read 404", { read: 404 }, 404, "not_found", "not found"],
  ["root read 403", { read: 403 }, 403, "forbidden", "forbidden"],
  ["root read 400 (another 4xx keeps the API status)", { read: 400 }, 400, "not_found", "root read failed"],
  ["root read 500", { read: 500 }, 503, "unavailable", "unavailable"],
  ["root read throws", { read: "throw" }, 503, "unavailable", "unavailable"],
  ["decode throws (render exception)", { read: "bad" }, 500, "unavailable", "unavailable"],
];
for (const [name, set, status, kind, body] of table) {
  reset();
  Object.assign(mode, set);
  const page = await get(shell, "/article/42");
  check(`${name}: a page request gets the standard page (${status}, ${kind}), the route's CSP`, isStandard(page, status, kind) && page.headers.get("content-security-policy") === CSP, summary(page));
  const api = await get(shell, "/article/42", apiHeaders);
  check(`${name}: a request that does not want a page keeps the 0.18 text`, isPlain(api, status, body), summary(api));
}
reset();
const thrown = await get(broken, "/status");
const thrownApi = await get(broken, "/status", apiHeaders);
check("render exception: a page request gets the standard 500, not the Worker's exception", isStandard(thrown, 500, "unavailable"), summary(thrown));
check("render exception: a request that does not want a page gets the plain 500 unavailable", isPlain(thrownApi, 500, "unavailable"), summary(thrownApi));

// ── 頁を求める要求の判定 ─────────────────────────────────────────────────────────
reset();
mode.read = 404;
const byAccept = await get(shell, "/article/42", { accept: "text/html" });
const byDest = await get(shell, "/article/42", { "sec-fetch-dest": "document" });
const byNavigate = await get(shell, "/article/42", { accept: "*/*", "x-yumemi-navigate": "1" });
check("page request: accept text/html, sec-fetch-dest document, x-yumemi-navigate alone each get the standard page", isStandard(byAccept, 404, "not_found") && isStandard(byDest, 404, "not_found") && isStandard(byNavigate, 404, "not_found"), [byAccept, byDest, byNavigate].map(summary).join(" | "));
requests = [];
const headResponse = await shell.fetch(new Request("https://www.example/article/42", { method: "HEAD", headers: pageHeaders }), env, { waitUntil() {} });
check("page request: HEAD gets the standard page's status and HTML type", headResponse.status === 404 && (headResponse.headers.get("content-type") ?? "").startsWith("text/html"), `${headResponse.status} ${headResponse.headers.get("content-type")}`);
const headApi = await shell.fetch(new Request("https://www.example/article/42", { method: "HEAD", headers: apiHeaders }), env, { waitUntil() {} });
check("not a page request: HEAD without accept text/html keeps the plain type", headApi.status === 404 && (headApi.headers.get("content-type") ?? "").startsWith("text/plain"), `${headApi.status} ${headApi.headers.get("content-type")}`);
const post = await get(shell, "/article/42", pageHeaders, { method: "POST", body: "x=1" });
check("not a page request: POST keeps the plain text", post.status !== 200 && (post.headers.get("content-type") ?? "").startsWith("text/plain"), summary(post));
const image = await get(shell, "/article/42", { accept: "image/avif,image/webp,*/*", "sec-fetch-dest": "image" });
check("not a page request: an image request keeps the plain text", isPlain(image, 404, "not found"), summary(image));
const fragment = await get(shell, "/article/42", { ...pageHeaders, "x-yumemi-block": "summary" });
check("fragment door: x-yumemi-block keeps the plain 404 even with accept text/html", isPlain(fragment, 404, "not found"), summary(fragment));
mode.read = 403;
const fragment403 = await get(shell, "/article/42", { ...pageHeaders, "x-yumemi-block": "summary" });
check("fragment door: the root 403 stays plain 403", isPlain(fragment403, 403, "forbidden"), summary(fragment403));
mode.read = "bad";
const fragment500 = await get(shell, "/article/42", { ...pageHeaders, "x-yumemi-block": "summary" });
check("fragment door: a render exception is a plain 500 unavailable (not the Worker's exception)", isPlain(fragment500, 500, "unavailable"), summary(fragment500));

// ── route に当たらない path(門を通さない、0.18 のまま)──────────────────────────────────
reset();
const lost = await get(shell, "/nowhere/at/all");
check("unmatched path: a page request gets the standard 404 with its own CSP, without reading the session", isStandard(lost, 404, "not_found") && lost.headers.get("content-security-policy") === STANDARD_CSP && lost.requests.length === 0, summary(lost));
const lostApi = await get(shell, "/nowhere/at/all", apiHeaders);
check("unmatched path: a request that does not want a page keeps the plain 404", isPlain(lostApi, 404, "not found") && lostApi.requests.length === 0, summary(lostApi));
mode.signedIn = false;
const lostAnon = await get(shell, "/nowhere/at/all");
check("unmatched path, anonymous: the standard 404 too (no Every rule on unmatched paths, as in 0.18)", isStandard(lostAnon, 404, "not_found") && lostAnon.requests.length === 0, summary(lostAnon));

// ── 門の失敗(gate の前)──────────────────────────────────────────────────────────
reset();
mode.kind = "visitor";
const deny = await get(shell, "/article/42");
check("gate Deny(403): a page request gets the standard 403 (the Deny body stays out), its own CSP", isStandard(deny, 403, "forbidden") && !deny.text.includes("members only") && deny.headers.get("content-security-policy") === STANDARD_CSP, summary(deny));
const denyApi = await get(shell, "/article/42", apiHeaders);
check("gate Deny(403): a request that does not want a page keeps the Deny body", isPlain(denyApi, 403, "members only"), summary(denyApi));
reset();
mode.session = 500;
const gateDown = await get(shell, "/article/42");
const gateDownApi = await get(shell, "/article/42", apiHeaders);
check("gate session read 5xx: a page request gets the standard 503", isStandard(gateDown, 503, "unavailable"), summary(gateDown));
check("gate session read 5xx: a request that does not want a page keeps the plain 503 unavailable", isPlain(gateDownApi, 503, "unavailable"), summary(gateDownApi));
reset();
mode.session = 404;
const gateGone = await get(shell, "/article/42");
const gateGoneApi = await get(shell, "/article/42", apiHeaders);
check("gate session read 404: the standard 404 / the plain 404", isStandard(gateGone, 404, "not_found") && isPlain(gateGoneApi, 404, "not found"), `${summary(gateGone)} | ${summary(gateGoneApi)}`);
reset();
mode.session = 400;
const gateBad = await get(shell, "/article/42");
const gateBadApi = await get(shell, "/article/42", apiHeaders);
check("gate session read 400: the standard 403 / the plain 403 forbidden", isStandard(gateBad, 403, "forbidden") && isPlain(gateBadApi, 403, "forbidden"), `${summary(gateBad)} | ${summary(gateBadApi)}`);
reset();
mode.signedIn = false;
const anon = await get(shell, "/article/42");
check("gate redirect: an anonymous page request is still 302 to sign-in", anon.status === 302 && (anon.headers.get("location") ?? "").startsWith("https://id.example/auth/sign-in") && anon.text === "", summary(anon));
const status = await get(shell, "/status");
check("an excepted page (/status) still opens for anonymous", status.status === 200, summary(status));

// ── 入口のための口 ────────────────────────────────────────────────────────────────
reset();
const entryPage = await shellModule.failure(new Request("https://www.example/me/sign-out", { headers: pageHeaders }), env, 503);
const entryPageText = await entryPage.text();
const entryApi = await shellModule.failure(new Request("https://www.example/me/sign-out", { headers: apiHeaders }), env, 503);
const entry403 = await shellModule.failure(new Request("https://www.example/me", { headers: apiHeaders }), env, 403);
const entry404 = await shellModule.failure(new Request("https://www.example/me", { headers: apiHeaders }), env, 404);
check("export failure(request, env, status): the standard page for a page request, the plain text for the rest", entryPage.status === 503 && entryPageText.includes(messages.unavailable) && entryApi.status === 503 && (await entryApi.text()) === "unavailable" && (await entry403.text()) === "forbidden" && (await entry404.text()) === "not found", entryPageText.slice(0, 120));

// ── Chromium ────────────────────────────────────────────────────────────────────
const client = fs.readFileSync(path.join(app, "public/priv/static/_yumemi/client.mjs"), "utf8");
const state = { documents: [], fetches: [], all: [] };
const server = http.createServer(async (incoming, response) => {
  const url = new URL(incoming.url, "http://localhost");
  state.all.push(url.pathname);
  if (url.pathname === "/_yumemi/client.mjs") {
    response.writeHead(200, { "content-type": "text/javascript" });
    return response.end(client);
  }
  if (url.pathname.startsWith("/_yumemi/") || url.pathname.endsWith(".css")) {
    response.writeHead(200, { "content-type": url.pathname.endsWith(".css") ? "text/css" : "text/javascript" });
    return response.end("");
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  if (headers.has("x-yumemi-navigate")) state.fetches.push(url.pathname);
  else if (headers.get("sec-fetch-dest") === "document") state.documents.push(url.pathname);
  const answer = await shell.fetch(new Request("https://www.example" + url.pathname + url.search, { method: incoming.method, headers }), env, { waitUntil() {} });
  const out = {};
  answer.headers.forEach((value, name) => { out[name] = value; });
  response.writeHead(answer.status, out);
  response.end(Buffer.from(await answer.arrayBuffer()));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = require("playwright-core");
const chrome = await chromium.launch();
const link = (page, href) => page.evaluate((href) => {
  const a = document.createElement("a");
  a.href = href;
  a.id = "go";
  a.textContent = "go";
  document.body.prepend(a);
}, href).then(() => page.click("#go"));
try {
  reset();
  const context = await chrome.newContext({ viewport: { width: 390, height: 700 } });
  const page = await context.newPage();
  const errors = [];
  const seen = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("request", (request) => seen.push(request.url()));
  // 外の資源を読まない:標準のページを直に開くと、ブラウザの要求はページ自身の 1 本だけ
  state.all = [];
  seen.length = 0;
  const opened = await page.goto(base + "/nowhere");
  await page.waitForLoadState("load");
  // load の時点で資源の読み(<link>・<img>・CSS の url() など)は終わっている。待ちの時間を置かず、ブラウザの記録で見る
  const resources = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name));
  check("Chromium: after load the page has no resource entries (performance)", resources.length === 0, JSON.stringify(resources));
  const html = await opened.text();
  const shown = await page.evaluate(() => ({ title: document.title, h1: document.querySelector("h1")?.textContent ?? null, logo: document.querySelector('svg[aria-label="yumemi"]') !== null, width: document.documentElement.scrollWidth, inner: innerWidth }));
  check("Chromium: the standard 404 opens with the original status, the yumemi logo and the title", opened.status() === 404 && shown.title === "404 Not Found" && shown.h1 === "404" && shown.logo && shown.width <= shown.inner, JSON.stringify(shown));
  check("Chromium: the page makes no request but itself (server and browser)", JSON.stringify(state.all) === '["/nowhere"]' && JSON.stringify(seen) === JSON.stringify([base + "/nowhere"]), JSON.stringify({ server: state.all, browser: seen }));
  // `url(` はロゴの SVG の `mask="url(#k)"`・`fill="url(#g)"`(同じ文書の中の参照、外を読まない)だけを許す
  const external = ["<link", "<script", "src=", "@import"].filter((part) => html.includes(part));
  const urls = html.match(/url\([^)]*\)/g) ?? [];
  check("HTML: no <link, <script, src= or @import, and url( only for in-document #fragments", external.length === 0 && urls.length > 0 && urls.every((url) => /^url\(#[A-Za-z]+\)$/.test(url)), JSON.stringify({ external, urls }));
  // client 遷移:200 の頁から読みが 404 の頁へ移ると、ページの読み直しで標準のページが出て、戻るで前の頁に戻る
  await page.goto(base + "/status");
  await page.waitForFunction(() => document.querySelector('[data-yumemi-area="header"]') !== null);
  state.documents = [];
  state.fetches = [];
  mode.read = 404;
  await link(page, "/article/41");
  await page.waitForFunction(() => document.querySelector('svg[aria-label="yumemi"]') !== null && location.pathname === "/article/41", null, { timeout: 5000 }).catch(() => {});
  const moved = await page.evaluate(() => ({ h1: document.querySelector("h1")?.textContent ?? null, header: document.querySelector('[data-yumemi-area="header"]') !== null, path: location.pathname }));
  check("SPA: a link to a page whose read is 404 reloads the page and shows the standard 404", moved.h1 === "404" && !moved.header && moved.path === "/article/41" && JSON.stringify(state.fetches) === '["/article/41"]' && JSON.stringify(state.documents) === '["/article/41"]', JSON.stringify({ moved, documents: state.documents, fetches: state.fetches }));
  // 戻る:URL は前の頁(/status)へ戻る。中身は、読み直しで来た文書(script の無い標準のページ)が持つ同じ文書の entry
  // への戻るになり、ブラウザが読み直さない ── 0.18 の字の 404 でも同じ(`navigate.mjs` の `stale` は client の script の
  // ある文書でだけ読み直す)。読み直すと前の頁が出る
  state.documents = [];
  await page.goBack();
  await page.waitForFunction(() => location.pathname === "/status", null, { timeout: 5000 }).catch(() => {});
  const backPath = await page.evaluate(() => location.pathname);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-yumemi-area="header"]') !== null, null, { timeout: 5000 }).catch(() => {});
  const back = await page.evaluate(() => ({ header: document.querySelector('[data-yumemi-area="header"]') !== null, logo: document.querySelector('svg[aria-label="yumemi"]') !== null, path: location.pathname }));
  check("SPA: back returns the URL to the previous page, and its load shows that page", backPath === "/status" && back.header && !back.logo && back.path === "/status" && JSON.stringify(state.documents) === '["/status"]', JSON.stringify({ backPath, back, documents: state.documents }));
  // 門の Deny も直に開くと標準の 403
  reset();
  mode.kind = "visitor";
  const denyLoad = await page.goto(base + "/article/42");
  const denyShown = await page.evaluate(() => ({ h1: document.querySelector("h1")?.textContent ?? null, text: document.body.textContent }));
  check("Chromium: the gate's Deny opens the standard 403 without the Deny body", denyLoad.status() === 403 && denyShown.h1 === "403" && denyShown.text.includes("You do not have access to this page.") && !denyShown.text.includes("members only"), JSON.stringify({ status: denyLoad.status(), denyShown }));
  check("Chromium: no page errors", errors.length === 0, errors.join(" | "));
  await context.close();
} finally {
  await chrome.close();
  server.close();
}

console.log(out.join("\n"));
process.exit(0);
