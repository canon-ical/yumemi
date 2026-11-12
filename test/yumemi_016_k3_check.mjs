// 0.16.0 K3 ── 逃げ道の上げ口 `yumemi.upload`、`attr.sandbox`、Style の `Hide` を Playwright と生成器で見る。1 行 1 件の ok / NG。
// - 上げ口:生成の client.mjs の形(面の逃げ道と kit の逃げ道 `<kit>.<name>`)で src の `interactive.mjs` を読み、両方の
//   `mount` の 2 つ目の引数に `upload` と `block` が渡り、`upload(file)` が `/api/blobs` に 1 回上げて key を返すこと
// - sandbox:Gleam(build の JS)の `el.to_string` の字を SSR の頁に置いた iframe と、断片を `block.mjs` の `morph` で当てた
//   iframe が同じ字を持ち、出す 12 語がどれも browser の `sandbox.supports` に通ること
// - Hide:`State(Succeeded, [Hide])` の規則が同じ class の `Flow`(flex・grid)に勝つこと(`:state(ok)` と `data-yumemi-state`)。
//   `SentOk` の無い今、`ok` と `sent-<Service>` の組は Hide の語だけでは書けない(results に 2 案)
// - 生成器:article の fixture の写しの Block に新しい語を書いても、生成器の exit と逃げ道・生の CSS の行が変わらないこと。
//   写しは `build/k3-fx`(git の外)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const gleamBuild = path.join(root, "build/dev/javascript");
const front = (name) => import(pathToFileURL(path.join(gleamBuild, "yumemi/yumemi/front", name)).href);

const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);

// ── Gleam の字(SSR と同じ関数で作る)──────────────────────────────────────────

const { toList } = await import(pathToFileURL(path.join(gleamBuild, "prelude.mjs")).href);
const attr = await front("attr.mjs");
const el = await front("el.mjs");
const html = await front("html.mjs");
const css = await front("css.mjs");
const sketch = await front("sketch_css.mjs");

const heaven = [new attr.AllowScripts(), new attr.AllowSameOrigin(), new attr.AllowPopups(), new attr.AllowPopupsToEscapeSandbox()];
const all = [
  attr.AllowDownloads, attr.AllowForms, attr.AllowModals, attr.AllowOrientationLock, attr.AllowPointerLock, attr.AllowPopups,
  attr.AllowPopupsToEscapeSandbox, attr.AllowPresentation, attr.AllowSameOrigin, attr.AllowScripts, attr.AllowTopNavigation,
  attr.AllowTopNavigationByUserActivation,
].map((Allow) => new Allow());
const frame = (allows, id) => el.to_string(html.iframe_(toList([attr.sandbox(toList(allows)), attr.data("k3", id)]), toList([])));
const heavenHtml = frame(heaven, "heaven");
const allHtml = frame(all, "all");
const noneHtml = frame([], "none");
// 値の空の属性は `el.to_string` が名だけで書く(`sandbox` は `sandbox=""` と同じ)
const sandboxOf = (text) => text.match(/ sandbox(?:="([^"]*)")?[ >]/)?.slice(1).map((value) => value ?? "")[0];
const allTokens = sandboxOf(allHtml).split(" ");

// Hide の規則(同じ class に Flow と State(Succeeded, [Hide]) ── 並べる順を両方)
const px = (n) => new css.Px(n);
const classes = {
  stack: [new css.Flow(new css.Stack(px(8))), new css.State(new css.Succeeded(), toList([new css.Hide()]))],
  grid: [new css.State(new css.Succeeded(), toList([new css.Hide()])), new css.Flow(new css.Grid(2, px(4)))],
  failed: [new css.Flow(new css.Row(px(2), false)), new css.State(new css.Failed(), toList([new css.Hide()]))],
  bare: [new css.Hide()],
};
const names = {};
const [hideCss] = sketch.collect(() => {
  for (const [key, styles] of Object.entries(classes)) names[key] = sketch.class_name(css.class$(toList(styles)));
  return null;
});
// `data-yumemi-state` の規則は `@supports not selector(:state(ok))` の中(`:state()` の無い browser だけ)── 実の browser では
// `:state()` の側を回し、写しの側は字で見る
const fallbackBlock = hideCss.split("@supports not selector(:state(ok)) {")[1]?.split("\n}\n")[0] ?? "";
const fallbackRule = new RegExp(`\\.${names.stack}:is\\(\\[data-yumemi-state~="ok"\\] \\*\\) \\{\\s*display: none;`);
check("Hide: the rule is display:none under :state(ok), and under data-yumemi-state=ok inside @supports not", hideCss.includes(`.${names.stack}:is(:state(ok) *)`) && fallbackRule.test(fallbackBlock), hideCss.slice(0, 800));

// ── 試験の server ──────────────────────────────────────────────────────────────

const state = { uploads: [], fail: false };
// 生成の client.mjs(逃げ道のある面、`Live` 無し)の形。逃げ道は面の `probe` と kit の `kit_k3.pick`
const clientMjs = `import { start as startInteractive } from "/src/interactive.mjs";
import { upload as yumemiUpload } from "/src/interactive.mjs";
import { block as yumemiBlock, start as startBlock } from "/src/block.mjs";
const seen = (key) => (element, yumemi) => { (globalThis.__seen ??= {})[key] = yumemi; element.dataset.mounted = "1"; };
startInteractive({
  components: {},
  escapes: { probe: seen("probe"), "kit_k3.pick": seen("kit_k3.pick") },
  yumemi: { block: yumemiBlock, upload: yumemiUpload },
  go: null, reload: null,
});
startBlock();
`;
const pageHtml = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>k3</title>
<script type="module" src="/_yumemi/client.mjs"></script><style>${hideCss}</style></head><body>
<yumemi-escape name="probe"></yumemi-escape><yumemi-escape name="kit_k3.pick"></yumemi-escape>
<div id="ssr">${heavenHtml}${allHtml}${noneHtml}</div><div id="client"><iframe data-k3="heaven"></iframe></div>
<k3-host id="host"><div id="stack" class="${names.stack}">a</div><div id="grid" class="${names.grid}">b</div><div id="failed" class="${names.failed}">c</div></k3-host>
<div id="bare" class="${names.bare}">e</div>
</body></html>`;

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/_yumemi/client.mjs") {
    response.writeHead(200, { "content-type": "text/javascript" });
    return response.end(clientMjs);
  }
  if (url.pathname.startsWith("/src/")) {
    response.writeHead(200, { "content-type": "text/javascript" });
    return response.end(fs.readFileSync(path.join(root, "src/yumemi/front", path.basename(url.pathname))));
  }
  if (url.pathname === "/api/blobs" && request.method === "POST") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    state.uploads.push({ type: request.headers["content-type"], body: Buffer.concat(chunks).toString("utf8") });
    if (state.fail) {
      response.writeHead(500, { "content-type": "application/json" });
      return response.end("{}");
    }
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ key: `blob-${state.uploads.length}` }));
  }
  if (url.pathname === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return response.end(pageHtml);
  }
  response.writeHead(404);
  response.end();
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const chrome = await chromium.launch();
try {
  const context = await chrome.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(base + "/");
  await page.waitForFunction(() => globalThis.__seen?.probe !== undefined && globalThis.__seen?.["kit_k3.pick"] !== undefined, null, { timeout: 5000 });

  // ── 上げ口 ──
  const api = await page.evaluate(() => Object.fromEntries(Object.entries(globalThis.__seen).map(([key, yumemi]) => [key, { upload: typeof yumemi.upload, block: typeof yumemi.block, same: yumemi.upload === globalThis.__seen.probe.upload }])));
  check("upload: the face escape gets yumemi.upload and keeps yumemi.block", api.probe.upload === "function" && api.probe.block === "function", JSON.stringify(api));
  check("upload: the kit escape (<kit>.<name>) gets the same yumemi.upload and yumemi.block", api["kit_k3.pick"].upload === "function" && api["kit_k3.pick"].block === "function" && api["kit_k3.pick"].same, JSON.stringify(api));
  const keys = await page.evaluate(async () => {
    const file = new File(["K3_UPLOAD_BODY"], "a.png", { type: "image/png" });
    return [await globalThis.__seen.probe.upload(file), await globalThis.__seen["kit_k3.pick"].upload(file)];
  });
  check("upload: upload(file) posts the file to the runtime's upload route and resolves to the key", JSON.stringify(keys) === '["blob-1","blob-2"]' && state.uploads.length === 2 && state.uploads.every((item) => item.type === "image/png" && item.body === "K3_UPLOAD_BODY"), JSON.stringify({ keys, uploads: state.uploads }));
  state.fail = true;
  const rejected = await page.evaluate(async () => {
    try { await globalThis.__seen.probe.upload(new File(["x"], "b.png", { type: "image/png" })); return "resolved"; } catch (error) { return String(error?.message); }
  });
  state.fail = false;
  check("upload: a failed upload rejects (the escape decides what to show)", rejected === "blob upload failed", rejected);

  // ── sandbox ──
  const frames = await page.evaluate((tokens) => {
    const ssr = [...document.querySelectorAll("#ssr iframe")].map((frame) => ({ id: frame.dataset.k3, sandbox: frame.getAttribute("sandbox") }));
    const supported = tokens.filter((token) => document.createElement("iframe").sandbox.supports(token));
    return { ssr, supported };
  }, allTokens);
  const ssrOf = (id) => frames.ssr.find((frame) => frame.id === id)?.sandbox;
  check("sandbox: the heaven_frame 4 allows come out as written, in order", sandboxOf(heavenHtml) === "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" && ssrOf("heaven") === sandboxOf(heavenHtml), JSON.stringify({ heavenHtml, frames }));
  check("sandbox: [] is an empty sandbox (all forbidden), not a missing attribute", sandboxOf(noneHtml) === "" && ssrOf("none") === "", noneHtml);
  check("sandbox: all 12 allows are distinct tokens the browser supports", allTokens.length === 12 && new Set(allTokens).size === 12 && frames.supported.length === 12 && ssrOf("all") === sandboxOf(allHtml), JSON.stringify(frames.supported));
  const doubled = frame([new attr.AllowScripts(), new attr.AllowScripts(), new attr.AllowForms()], "doubled");
  check("sandbox: a repeated allow is written once", sandboxOf(doubled) === "allow-scripts allow-forms", doubled);
  const morphed = await page.evaluate(async (fragment) => {
    const { morph } = await import("/src/block.mjs");
    const incoming = document.createElement("div");
    incoming.innerHTML = fragment;
    const current = document.querySelector("#client");
    morph(current, incoming);
    return current.querySelector("iframe").getAttribute("sandbox");
  }, heavenHtml);
  check("sandbox: a Block fragment applied by morph (client) carries the same characters as SSR", morphed === sandboxOf(heavenHtml), String(morphed));

  // ── Hide ──
  const display = () => page.evaluate(() => Object.fromEntries(["stack", "grid", "failed", "bare"].map((id) => [id, getComputedStyle(document.getElementById(id)).display])));
  const before = await display();
  check("Hide: before the send the generated display of Flow stays (flex / grid) and bare Hide is none", before.stack === "flex" && before.grid === "grid" && before.failed === "flex" && before.bare === "none", JSON.stringify(before));
  await page.evaluate(() => {
    customElements.define("k3-host", class extends HTMLElement {
      constructor() { super(); this.k3 = this.attachInternals(); }
    });
    const host = document.getElementById("host");
    host.k3.states.add("ok");
  });
  const ok = await display();
  check("Hide: :state(ok) hides over the class's flex and grid, whichever order the Styles were written; Failed stays", ok.stack === "none" && ok.grid === "none" && ok.failed === "flex", JSON.stringify(ok));
  await page.evaluate(() => {
    const host = document.getElementById("host");
    host.k3.states.delete("ok");
    host.k3.states.add("error");
  });
  const error = await display();
  check("Hide: when the state changes the place comes back, and Failed hides", error.stack === "flex" && error.grid === "grid" && error.failed === "none", JSON.stringify(error));
  check("page: no page errors", errors.length === 0, errors.join(" | "));
  await context.close();
} finally {
  await chrome.close();
  server.close();
}

// ── 生成器:新しい語を書いた Block でも exit と条文の行が変わらない ─────────────────

const work = path.join(root, "build", "k3-fx");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const copy = (name) => {
  const dir = path.join(work, name, "article");
  fs.cpSync(path.join(root, "gen/fixtures/article"), dir, { recursive: true, filter: (source) => !/[/\\](build|node_modules)$/.test(source) });
  for (const face of ["public", "admin"]) {
    const bin = path.join(dir, face, "node_modules/.bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.symlinkSync(path.join(root, "node_modules/.bin/esbuild"), path.join(bin, "esbuild"));
    const toml = path.join(dir, face, "gleam.toml");
    fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace('yumemi = { path = "../../../.." }', `yumemi = { path = "${root}" }`));
  }
  return dir;
};
const plain = copy("plain");
const worded = copy("worded");
const block = path.join(worded, "public/src/blocks/article.gleam");
fs.writeFileSync(block, fs.readFileSync(block, "utf8") + `
/// K3:新しい語(attr.sandbox・css.Hide)
pub fn k3_words() -> el.Element {
  html.div(css.class([css.Flow(css.Stack(css.Px(8.0))), css.State(css.Succeeded, [css.Hide])]), [], [
    html.iframe_([attr.sandbox([attr.AllowScripts, attr.AllowPopups]), attr.title("k3")], []),
  ])
}
`);
const generate = (dir, log) => {
  const result = spawnSync("gleam", ["run", "-m", "yumemi/gen", "--", dir, dir], { cwd: root, encoding: "utf8", timeout: 300000 });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, lines: text.split("\n").filter((line) => /^\[exit|逃げ道|生の CSS|停止コード|第 \d+ 条/.test(line)).map((line) => line.trim()) };
};
const plainRun = generate(plain, "plain.txt");
const wordedRun = generate(worded, "worded.txt");
check("gen: the face with the new words exits as the plain copy (0)", plainRun.status === 0 && wordedRun.status === 0, `plain ${plainRun.status} worded ${wordedRun.status} (build/k3-fx/*.txt)`);
check("gen: the escape / raw CSS / stop lines do not change (第 29〜31 条 and the escape count)", plainRun.lines.length > 0 && JSON.stringify(plainRun.lines) === JSON.stringify(wordedRun.lines), JSON.stringify({ plain: plainRun.lines, worded: wordedRun.lines }));
const client = (dir) => fs.readFileSync(path.join(dir, "public/priv/static/_yumemi/client.mjs"), "utf8");
check("gen: the bundled client.mjs of the two copies is the same (the words are server-side)", client(plain) === client(worded));

console.log(out.join("\n"));
