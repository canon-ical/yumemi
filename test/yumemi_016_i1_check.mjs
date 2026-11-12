// yumemi-016-i1(0.16.0)── 両方の指し先の通し。`gen/fixtures/both_targets`(指し先 [Workers, Lambda]・面 public・読みと書きの Service・
// cron と行ごとの起床 `Wake`・媒体 `blobs`・前段 `before`・縁 `edge`)の committed の生成物を写しの木で `gleam build` し、同じ要求の並びを
// Workers(workerd の上の app・面・縁の 3 つの Worker)と Lambda(生成の `shell.lambda.mjs` に偽の Function URL・Scheduler の event)の
// 両方に流して、応答の status と本文を突き合わせる。`yumemi_016_i1_test_ffi.mjs` が子の node で走らせ、1 行 1 件の ok / NG を出す。
//
// - DB は両方とも同じ偽(`yumemi_016_i1_driver.mjs` が鍵と穴の値をこの node の HTTP へ送る)。並びの前に表を同じ初めの形に戻し、
//   指し先ごとに要求ごとの鍵の並びも記録して比べる(同じ文を同じ順で引いたか)
// - 媒体は両方とも同じ偽の置き場(この node の HTTP、path-style)。Lambda は S3 の口(SigV4)、Workers は R2 の binding の形の偽
//   (`yumemi_016_i1_r2.mjs`、workerd の wrapped binding)
// - Workers の面への振り分けと静的な file は fixture の wrangler.jsonc 2 本の `routes` と `assets` を縁の Worker
//   (`yumemi_016_i1_edge.mjs`)が真似る。Lambda は生成の表(`target/faces.mjs`)
// - workerd の起動は `--control-fd` の listen の知らせ(socket が受けを始めた印)で待つ。時刻の閾値は置かない。縁の Worker が app の
//   `scheduled` を起こす service binding の `scheduled()` は compat flag `service_binding_extra_handlers`(workerd では `--experimental`)
//
// 1. 写しの木の build(app と面)
// 2. 並び:読み・書き・下書きは読めない・起床で公開・公開の後の読み・面の頁(面 → app)・静的な file・媒体の読み・前段の断り・
//    知らない host・health。指し先ごとの status と本文が一致する(health は `target` と `dropped` だけが違う)
// 3. 起床は両方の指し先で起きても 1 回だけ(同じ予定の時刻の 2 回目は仕事を走らせない)
// 4. wrangler の `routes` と生成の振り分け(`faceRouter`)が同じ URL を同じ所(app か面)へ送る
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { primeFingerprint } from "./yumemi_hex_quiet.mjs";
import { pickRoute } from "./yumemi_016_i1_routes.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fixture = path.join(root, "gen/fixtures/both_targets");
const work = path.join(root, "build", "i1");
const app = path.join(work, "both_targets");
const face = path.join(app, "public");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const driver = path.join(root, "test/yumemi_016_i1_driver.mjs");

const PUBLIC = "www.example.com";
const OPS = "ops.example.com";
const ORIGIN_SECRET = "origin-secret-for-the-i1-check";
const SECRETS = {
  SECRET_HMAC: "h".repeat(40) + "-i1-secret-hmac",
  IDEMPOTENCY_HASH_KEY: "i".repeat(40) + "-i1-idempotency",
  YUMEMI_ORIGIN_SECRET: ORIGIN_SECRET,
};
const BUCKET = "both-targets-media";

function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, text };
}

// ── 1. 写しの木の build ─────────────────────────────────────────────────────────
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
fs.cpSync(fixture, app, { recursive: true, filter: (s) => !/[\\/](build|node_modules)$/.test(s) });
const absolute = (text) => text.replaceAll('path = "../../../.."', `path = ${JSON.stringify(root)}`);
fs.writeFileSync(path.join(app, "gleam.toml"), absolute(fs.readFileSync(path.join(fixture, "public/gleam.toml"), "utf8")).replace('name = "public"', 'name = "both_targets"'));
fs.writeFileSync(path.join(app, "manifest.toml"), absolute(fs.readFileSync(path.join(fixture, "public/manifest.toml"), "utf8")));
for (const file of ["gleam.toml", "manifest.toml"]) fs.writeFileSync(path.join(face, file), absolute(fs.readFileSync(path.join(face, file), "utf8")));
const built = [];
for (const [name, dir] of [["app", app], ["face", face]]) {
  primeFingerprint(dir);
  let result = run("gleam", ["build", "--target", "javascript"], dir, `build-${name}.txt`);
  for (let attempt = 0; attempt < 5 && result.status !== 0 && /rate limit|Hex API/i.test(result.text); attempt += 1) {
    spawnSync("sleep", [String(20 * (attempt + 1))]);
    result = run("gleam", ["build", "--target", "javascript"], dir, `build-${name}.txt`);
  }
  built.push([name, result]);
}
for (const [name, result] of built) check(`build: the ${name} of both_targets compiles as a Gleam package`, result.status === 0, result.text.slice(-600));
if (built.some(([, result]) => result.status !== 0)) finish();

const appGen = path.join(app, "build/dev/javascript/both_targets/gen");
const faceGen = path.join(face, "build/dev/javascript/public/gen");

// ── 偽の DB(両方の指し先が同じ HTTP を引く)─────────────────────────────────────────
let table;
let calls = [];
const unknown = new Set();
const HELLO = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const NONE = "00000000-0000-4000-8000-000000000000";
function fresh() {
  table = { notes: new Map([[HELLO, { id: HELLO, title: "Hello", body: "the body of hello" }]]), leases: new Set(), woken: [] };
}
const dbError = (code, message) => Object.assign(new Error(message), { code });
function answer(key, params) {
  calls.push(key);
  switch (key) {
    case "note_read/root": case "note_wake/root": case "note_media/root": {
      const note = table.notes.get(params[0]);
      return note ? [{ ...note }] : [];
    }
    case "verb/create_note": {
      const [id, title, body] = params;
      if (table.notes.has(id)) throw Object.assign(dbError("23505", "duplicate key value violates unique constraint"), { constraint: "note_pkey" });
      table.notes.set(id, { id, title, body });
      return [{ id, title, body }];
    }
    case "verb/retitle_note": {
      const note = table.notes.get(params[0]);
      if (!note) throw dbError("P0001", "conflict");
      note.title = params[1];
      table.woken.push(note.id);
      return [{ require_rows: null }];
    }
    case "note_wake/due":
      return [...table.notes.values()].filter((note) => note.title === "pending").map((note) => ({ id: note.id }));
    case "framework/cron_lease_take": {
      const lease = `${params[0]}\u0000${new Date(params[1]).toISOString()}`;
      if (table.leases.has(lease)) return [];
      table.leases.add(lease);
      return [{ "?column?": 1 }];
    }
    case "text:SELECT 1":
      return [{ "?column?": 1 }];
  }
  if (key.startsWith("framework/")) return [];
  unknown.add(key);
  return [];
}
const dbServer = http.createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const body = JSON.parse(text);
  let reply;
  try {
    if (body.op === "query") reply = { result: answer(body.key, body.params) };
    else {
      const before = structuredClone(table);
      try { reply = { result: body.ops.map((op) => answer(op.key, op.params)) }; } catch (error) { table = before; throw error; }
    }
  } catch (error) {
    reply = { error: { message: error.message, code: error.code ?? null } };
  }
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(reply));
});

// ── 偽の置き場(Lambda の S3 の口と Workers の偽の R2 が同じ HTTP を引く)───────────────────────────
const objects = new Map();
const mediaServer = http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://media.test");
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const bucket = parts.shift();
  const key = parts.join("/");
  if (bucket !== BUCKET) { response.writeHead(404); response.end("<Error><Code>NoSuchBucket</Code></Error>"); return; }
  if (request.method === "GET" && !key) {
    const prefix = url.searchParams.get("prefix") ?? "";
    const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ keys }));
    return;
  }
  if (request.method === "PUT") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    objects.set(key, { bytes: Buffer.concat(chunks), type: request.headers["content-type"] ?? "application/octet-stream" });
    response.writeHead(200, { etag: `"${crypto.createHash("md5").update(objects.get(key).bytes).digest("hex")}"` });
    response.end();
    return;
  }
  if (request.method === "DELETE") { objects.delete(key); response.writeHead(204); response.end(); return; }
  const object = objects.get(key);
  if (!object) { response.writeHead(404, { "content-type": "application/xml" }); response.end("<Error><Code>NoSuchKey</Code></Error>"); return; }
  response.writeHead(200, { "content-type": object.type, "content-length": object.bytes.length, etag: `"${crypto.createHash("md5").update(object.bytes).digest("hex")}"` });
  response.end(request.method === "HEAD" ? undefined : object.bytes);
});
const COVER = Buffer.from("89504e470d0a1a0a-i1-cover-bytes", "utf8");

dbServer.listen(0, "127.0.0.1");
mediaServer.listen(0, "127.0.0.1");
await Promise.all([once(dbServer, "listening"), once(mediaServer, "listening")]);
const DATABASE_URL = `http://127.0.0.1:${dbServer.address().port}/sql`;
const MEDIA_ENDPOINT = `http://127.0.0.1:${mediaServer.address().port}`;

// ── Lambda(同じ process の中で生成の殻を import する)──────────────────────────────
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers") throw new Error("the Lambda shell imports cloudflare:workers");
    const result = next(specifier, context);
    if (result.url.endsWith("/yumemi/server/driver.mjs")) return { url: pathToFileURL(driver).href, shortCircuit: true };
    return result;
  },
});
const lambdaRoot = path.join(work, "lambda-task");
fs.cpSync(path.join(face, "priv/static"), path.join(lambdaRoot, "static/public"), { recursive: true });
Object.assign(process.env, {
  PUBLIC_HOST: PUBLIC, OPS_HOST: OPS, COOKIE_DOMAIN: "example.com", DATABASE_URL,
  MEDIA: BUCKET, MEDIA_ENDPOINT, MEDIA_REGION: "auto",
  AWS_ACCESS_KEY_ID: "ASIAEXAMPLE", AWS_SECRET_ACCESS_KEY: "aws-secret-example", AWS_SESSION_TOKEN: "token-example", AWS_REGION: "ap-northeast-1",
  LAMBDA_TASK_ROOT: lambdaRoot,
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const target = init?.headers?.["x-amz-target"];
  if (target === "secretsmanager.GetSecretValue") {
    const body = JSON.parse(init.body);
    const value = SECRETS[body.SecretId];
    if (value) return new Response(JSON.stringify({ SecretString: value }), { status: 200, headers: { "content-type": "application/x-amz-json-1.1" } });
    return new Response(JSON.stringify({ __type: "ResourceNotFoundException" }), { status: 400, headers: { "content-type": "application/x-amz-json-1.1" } });
  }
  return realFetch(url, init);
};
const lambdaLogs = [];
console.log = (...args) => lambdaLogs.push(args.join(" "));
const writeErr = console.error;
console.error = (...args) => { lambdaLogs.push(args.join(" ")); if (process.env.I1_DEBUG) writeErr(...args); };
const lambdaShell = await import(pathToFileURL(path.join(appGen, "shell.lambda.mjs")).href);

const lambdaSide = {
  name: "lambda",
  async send({ method, host, path: at, body, headers = {} }) {
    const cookie = headers.cookie;
    const rest = Object.fromEntries(Object.entries(headers).filter(([k]) => k !== "cookie"));
    const [rawPath, rawQueryString = ""] = at.split("?");
    const event = {
      version: "2.0", rawPath, rawQueryString,
      headers: { host: "abc.lambda-url.ap-northeast-1.on.aws", "x-forwarded-host": host, "x-forwarded-proto": "https", "x-yumemi-origin-secret": ORIGIN_SECRET, ...rest },
      requestContext: { http: { method, path: rawPath } },
      isBase64Encoded: false,
      ...(cookie ? { cookies: cookie.split("; ") } : {}),
      ...(body !== undefined ? { body } : {}),
    };
    const reply = await lambdaShell.handler(event, {});
    const bytes = reply.isBase64Encoded ? Buffer.from(reply.body ?? "", "base64") : Buffer.from(reply.body ?? "", "utf8");
    return { status: reply.statusCode, body: bytes, type: reply.headers?.["content-type"] ?? null };
  },
  async wake(cron, at) {
    const reply = await lambdaShell.handler({ yumemi: "cron", cron, at: new Date(at).toISOString().replace(".000Z", "Z") }, {});
    return reply;
  },
};

// ── Workers(workerd の上に app・面・縁)──────────────────────────────────────────
const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
const workerd = path.join(work, "workerd");
fs.mkdirSync(workerd, { recursive: true });
const driverAlias = { name: "i1-driver", setup(b) { b.onResolve({ filter: /driver\.mjs$/ }, (args) => (args.importer.includes("/yumemi/server/") || args.path.includes("yumemi/server/driver.mjs") ? { path: driver } : undefined)); } };
await esbuild.build({ entryPoints: [path.join(appGen, "shell.mjs")], bundle: true, format: "esm", platform: "neutral", external: ["cloudflare:workers"], outfile: path.join(workerd, "app.js"), logLevel: "silent", plugins: [driverAlias] });
await esbuild.build({ entryPoints: [path.join(faceGen, "shell.mjs")], bundle: true, format: "esm", platform: "neutral", outfile: path.join(workerd, "face.js"), logLevel: "silent" });
await esbuild.build({ entryPoints: [path.join(root, "test/yumemi_016_i1_edge.mjs")], bundle: true, format: "esm", platform: "neutral", outfile: path.join(workerd, "edge.js"), logLevel: "silent" });
fs.copyFileSync(path.join(root, "test/yumemi_016_i1_r2.mjs"), path.join(workerd, "r2.js"));
const appBundle = fs.readFileSync(path.join(workerd, "app.js"), "utf8");
check("workers: the app bundle carries the fake driver, not the Neon one", appBundle.includes("DATABASE_URL is missing") && !appBundle.includes("@neondatabase/serverless"));

// wrangler の routes(fixture の 2 本)を `[{pattern, worker}]` に
const jsonc = (file) => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, ""));
const appWrangler = jsonc(path.join(fixture, "wrangler.jsonc"));
const faceWrangler = jsonc(path.join(fixture, "public/wrangler.jsonc"));
const routes = [...appWrangler.routes.map((r) => ({ pattern: r.pattern, worker: "app" })), ...faceWrangler.routes.map((r) => ({ pattern: r.pattern, worker: "face" }))];
const capnp = (text) => JSON.stringify(text);
fs.writeFileSync(path.join(workerd, "config.capnp"), `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "edge", worker = .edge),
    (name = "app", worker = .app),
    (name = "face", worker = .face),
    (name = "assets", disk = (path = ${capnp(path.join(face, faceWrangler.assets.directory))})),
    (name = "net", network = (allow = ["public", "private", "local"])),
  ],
  sockets = [(name = "http", address = "127.0.0.1:0", http = (forwardedProtoHeader = "x-forwarded-proto"), service = "edge")],
  extensions = [(modules = [(name = "i1-internal:r2", esModule = embed "r2.js", internal = true)])],
);
const edge :Workerd.Worker = (
  modules = [(name = "edge.js", esModule = embed "edge.js")],
  compatibilityDate = "2026-09-01",
  compatibilityFlags = ["service_binding_extra_handlers"],
  bindings = [
    (name = "APP", service = "app"),
    (name = "FACE", service = "face"),
    (name = "ASSETS", service = "assets"),
    (name = "ROUTES", text = ${capnp(JSON.stringify(routes))}),
  ],
);
const app :Workerd.Worker = (
  modules = [(name = "app.js", esModule = embed "app.js")],
  compatibilityDate = ${capnp(appWrangler.compatibility_date)},
  globalOutbound = "net",
  bindings = [
    (name = "PUBLIC_HOST", text = "${PUBLIC}"),
    (name = "OPS_HOST", text = "${OPS}"),
    (name = "COOKIE_DOMAIN", text = "example.com"),
    (name = "DATABASE_URL", text = ${capnp(DATABASE_URL)}),
    (name = "SECRET_HMAC", text = ${capnp(SECRETS.SECRET_HMAC)}),
    (name = "IDEMPOTENCY_HASH_KEY", text = ${capnp(SECRETS.IDEMPOTENCY_HASH_KEY)}),
    (name = "MEDIA", wrapped = (moduleName = "i1-internal:r2", innerBindings = [(name = "URL", text = ${capnp(`${MEDIA_ENDPOINT}/${BUCKET}`)})])),
  ],
);
const face :Workerd.Worker = (
  modules = [(name = "face.js", esModule = embed "face.js")],
  compatibilityDate = ${capnp(faceWrangler.compatibility_date)},
  bindings = [(name = "APP", service = "app")],
);
`);
const workerdLogs = [];
// control の fd(3)に listen の知らせが 1 行の JSON で来る
const child = spawn(path.join(root, "node_modules/.bin/workerd"), ["serve", path.join(workerd, "config.capnp"), "--verbose", "--experimental", "--control-fd=3"], { stdio: ["ignore", "pipe", "pipe", "pipe"] });
child.stdout.on("data", (chunk) => workerdLogs.push(String(chunk)));
child.stderr.on("data", (chunk) => workerdLogs.push(String(chunk)));
// check が途中で投げても workerd を残さない
process.on("exit", () => { try { child.kill(); } catch {} });
const port = await new Promise((resolve, reject) => {
  let buffered = "";
  child.stdio[3].on("data", (chunk) => {
    buffered += chunk;
    for (const line of buffered.split("\n").slice(0, -1)) {
      const message = JSON.parse(line);
      if (message.event === "listen" && message.socket === "http") resolve(message.port);
    }
    buffered = buffered.slice(buffered.lastIndexOf("\n") + 1);
  });
  child.on("exit", (code) => reject(new Error(`workerd exited ${code}: ${workerdLogs.join("")}`)));
});

function viaWorkerd({ method, host, path: at, body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: "127.0.0.1", port, method, path: at, headers: { host, "x-forwarded-proto": "https", ...headers } }, async (response) => {
      const chunks = [];
      for await (const chunk of response) chunks.push(chunk);
      resolve({ status: response.statusCode, body: Buffer.concat(chunks), type: response.headers["content-type"] ?? null });
    });
    request.on("error", reject);
    request.end(body);
  });
}
const workersSide = {
  name: "workers",
  send: viaWorkerd,
  async wake(cron, at) {
    const reply = await viaWorkerd({ method: "GET", host: "edge.test", path: `/__i1/scheduled?cron=${encodeURIComponent(cron)}&at=${at}` });
    return JSON.parse(reply.body.toString("utf8"));
  },
};

// ── 2. 同じ並びを両方の指し先へ ────────────────────────────────────────────────────
// 作った覚え書きの id は要求ごとの seed から採番する(指し先に依らず要求ごとに違う)。指し先ごとにその応答から拾って後の要求の道に
// 使い、本文を比べるときだけ `<created-id>` に置き換える
const WAKE = "* * * * *";
const wakeAt = Date.parse("2026-11-13T05:00:00.000Z");
const json = (value) => JSON.stringify(value);
const writeHeaders = { "content-type": "application/json", origin: `https://${OPS}` };
const steps = [
  { name: "read: a note", method: "GET", host: PUBLIC, path: () => `/api/notes/${HELLO}`, expect: 200 },
  { name: "write: create a note (the ops entry, no face)", method: "POST", host: OPS, path: () => "/api/notes", headers: writeHeaders, body: json({ title: "pending", body: "the body of fresh" }), expect: 200, creates: true },
  { name: "read: the new note is pending", method: "GET", host: PUBLIC, path: (x) => `/api/notes/${x.created}`, expect: 200 },
  { name: "write: a title longer than the Type allows is refused", method: "POST", host: OPS, path: () => "/api/notes", headers: writeHeaders, body: json({ title: "x".repeat(81), body: "b" }), expect: 400 },
  { name: "cron: the wake retitles the pending note", wake: WAKE, at: wakeAt },
  { name: "cron: the same wake again runs nothing", wake: WAKE, at: wakeAt, again: true },
  { name: "read: the woken note", method: "GET", host: PUBLIC, path: (x) => `/api/notes/${x.created}`, expect: 200 },
  { name: "read: a note that is not there", method: "GET", host: PUBLIC, path: () => `/api/notes/${NONE}`, expect: 404 },
  { name: "face: the page of the face reads the app (face -> APP)", method: "GET", host: PUBLIC, path: (x) => `/note/${x.created}`, expect: 200 },
  { name: "face: the page of a note that is not there", method: "GET", host: PUBLIC, path: () => `/note/${NONE}`, expect: 404 },
  { name: "face: a page that does not read the app", method: "GET", host: PUBLIC, path: () => "/status", expect: 200 },
  { name: "static: a file of the face's priv/static", method: "GET", host: PUBLIC, path: () => "/fixture.css", expect: 200, typeOf: "the workerd disk service answers application/octet-stream where the Workers assets answer text/css" },
  { name: "media: the media read of a note", method: "GET", host: PUBLIC, path: () => `/api/_yumemi/media/note/${HELLO}/cover.png`, expect: 200 },
  { name: "media: a key the Service does not list is 404", method: "GET", host: PUBLIC, path: () => `/api/_yumemi/media/note/${HELLO}/other.png`, expect: 404 },
  { name: "before: the front hook closes /api/blocked", method: "GET", host: PUBLIC, path: () => "/api/blocked", expect: 403 },
  { name: "ops: the host of the entry without a face answers from the app", method: "GET", host: OPS, path: () => `/note/${HELLO}`, expect: 404 },
  { name: "public: the bare prefix goes to the app", method: "GET", host: PUBLIC, path: () => "/api", expect: 404 },
  { name: "health: the app's health", method: "GET", host: PUBLIC, path: () => "/api/_yumemi/health", health: true, expect: 200 },
];

async function sequence(side) {
  fresh();
  objects.clear();
  objects.set("cover.png", { bytes: COVER, type: "image/png" });
  const x = { created: null };
  const rows = [];
  for (const step of steps) {
    calls = [];
    if (step.wake) {
      let outcome;
      try { outcome = await side.wake(step.wake, step.at); } catch (error) { outcome = { thrown: String(error?.message ?? error) }; }
      rows.push({ step, wake: outcome, woken: [...table.woken], calls });
      continue;
    }
    let reply;
    try { reply = await side.send({ ...step, path: step.path(x) }); } catch (error) { reply = { status: -1, body: Buffer.from(String(error?.stack ?? error)), type: null }; }
    if (step.creates) x.created = JSON.parse(reply.body.toString("utf8") || "{}").id ?? null;
    rows.push({ step, status: reply.status, body: reply.body, type: reply.type, calls, created: x.created });
  }
  return { rows, created: x.created, notes: table.notes };
}

const workersRun = await sequence(workersSide);
const workersObjects = [...objects.keys()].sort();
const lambdaRun = await sequence(lambdaSide);
const lambdaObjects = [...objects.keys()].sort();
const workersRows = workersRun.rows, lambdaRows = lambdaRun.rows;

const uuidShape = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const masked = (row) => { const text = row.body.toString("utf8"); return row.created ? text.replaceAll(row.created, "<created-id>") : text; };
const show = (row) => (row.step.wake ? { wake: row.wake, woken: row.woken, calls: row.calls } : { status: row.status, type: row.type, body: masked(row).slice(0, 300) });
// 起床の仕事のうち 4 つの掃除(冪等キー・鍵・数え・媒体)は Promise で並ぶので、DB に届く順は揺れる。鍵の並びは集合で比べ、
// 掃除の外の文(列挙・root・書き・監査)は順で比べる
const sweeps = new Set(["framework/idempotency_sweep", "framework/cron_lease_sweep", "framework/counter_sweep", "framework/blob_sweep"]);
const ordered = (keys) => keys.filter((key) => !sweeps.has(key));
check("write: each target's create answers a fresh uuid, and the two are different requests", uuidShape.test(workersRun.created ?? "") && uuidShape.test(lambdaRun.created ?? "") && workersRun.created !== lambdaRun.created, [workersRun.created, lambdaRun.created]);
for (let i = 0; i < steps.length; i += 1) {
  const w = workersRows[i], l = lambdaRows[i];
  const step = steps[i];
  if (step.wake && !step.again) {
    check(`${step.name}: both targets retitle the note each created, through the same statements`,
      json(w.woken) === json([workersRun.created]) && json(l.woken) === json([lambdaRun.created])
      && json([...w.calls].sort()) === json([...l.calls].sort()) && json(ordered(w.calls)) === json(ordered(l.calls)) && w.calls.includes("verb/retitle_note"), { workers: show(w), lambda: show(l) });
    continue;
  }
  if (step.wake) {
    check(`${step.name}: on both targets the lease refuses the second wake of the same time and nothing else runs`,
      json(w.calls) === json(["framework/cron_lease_take"]) && json(l.calls) === json(["framework/cron_lease_take"]) && w.woken.length === 1 && l.woken.length === 1, { workers: show(w), lambda: show(l) });
    continue;
  }
  if (step.health) {
    const wb = JSON.parse(w.body.toString("utf8") || "null"), lb = JSON.parse(l.body.toString("utf8") || "null");
    const strip = (b) => { if (!b) return b; const { target, dropped, ...rest } = b; return rest; };
    check(`${step.name}: the same status and body except target and dropped`, w.status === 200 && l.status === 200 && json(strip(wb)) === json(strip(lb)) && wb?.db === "ok", { workers: show(w), lambda: show(l) });
    check(`${step.name}: Workers drops nothing, Lambda drops transform and cache (the edge it cannot do)`, wb?.target === "workers" && lb?.target === "lambda" && wb?.dropped === undefined && json(lb?.dropped) === json(["transform", "cache"]), { workers: wb, lambda: lb });
    continue;
  }
  check(`${step.name}: the same status and body on both targets`, w.status === l.status && masked(w) === masked(l) && (step.expect === undefined || w.status === step.expect), { expect: step.expect, workers: show(w), lambda: show(l) });
  if (!step.typeOf) check(`${step.name}: the same content-type on both targets`, w.type === l.type, [w.type, l.type]);
  check(`${step.name}: the same statements in the same order`, json(w.calls) === json(l.calls), { workers: w.calls, lambda: l.calls });
}
{
  const page = workersRows.find((row) => row.step.name.startsWith("face: the page of the face reads"));
  check("face: the page carries the note the app answered (the face read the app through APP on both targets)", masked(page).includes("note <created-id>: woken / the body of fresh") && page.calls.includes("note_read/root"), masked(page).slice(-400));
}
check("media: the store the two runs leave is the same", json(workersObjects) === json(lambdaObjects), { workersObjects, lambdaObjects });
check("no statement fell outside the fake's table", unknown.size === 0, [...unknown]);

// ── 3. 起床は両方の指し先で起きても 1 回だけ(同じ偽の DB を共に引く)──────────────────────────
{
  fresh();
  const pending = "11111111-2222-4333-8444-555555555555";
  table.notes.set(pending, { id: pending, title: "pending", body: "b" });
  const first = Date.parse("2026-11-13T06:00:00.000Z");
  const second = Date.parse("2026-11-13T06:01:00.000Z");
  calls = [];
  await workersSide.wake(WAKE, first);
  const afterWorkers = calls.filter((key) => key === "verb/retitle_note").length;
  calls = [];
  await lambdaSide.wake(WAKE, first);
  const lambdaSecond = [...calls];
  table.notes.get(pending).title = "pending";
  calls = [];
  await lambdaSide.wake(WAKE, second);
  const afterLambda = calls.filter((key) => key === "verb/retitle_note").length;
  calls = [];
  await workersSide.wake(WAKE, second);
  const workersSecond = [...calls];
  check("cron: Workers then Lambda at the same scheduled time ── the work runs once (Workers), Lambda only takes no lease",
    afterWorkers === 1 && json(lambdaSecond) === json(["framework/cron_lease_take"]), { afterWorkers, lambdaSecond });
  check("cron: Lambda then Workers at the next minute ── the work runs once (Lambda), Workers only takes no lease",
    afterLambda === 1 && json(workersSecond) === json(["framework/cron_lease_take"]) && json(table.woken) === json([pending, pending]), { afterLambda, workersSecond, woken: table.woken });
}

// ── 4. wrangler の routes と生成の振り分け ────────────────────────────────────────────
{
  const { faceRouter } = await import(pathToFileURL(path.join(root, "build/dev/javascript/yumemi/yumemi/server/target/faces.mjs")).href);
  const { envOf } = await import(pathToFileURL(path.join(root, "build/dev/javascript/yumemi/yumemi/server/target.mjs")).href);
  const shellText = fs.readFileSync(path.join(fixture, "src/gen/shell.lambda.mjs"), "utf8");
  const facesText = /^const faces=(\{.*\});$/m.exec(shellText)?.[1];
  const faceStub = { default: { fetch: async () => new Response("face") } };
  const faces = facesText ? new Function("face_public", `return ${facesText};`)(faceStub) : null;
  check("routes: the Lambda shell carries the faces table (C8)", faces !== null && json(faces.routes) === json([{ host: "PUBLIC_HOST", prefix: "/api", face: "public" }, { host: "OPS_HOST", prefix: "/api", face: null }]) && faces.media === "/media", facesText);
  const vars = { PUBLIC_HOST: PUBLIC, OPS_HOST: OPS };
  const t = { vars: (name) => vars[name], after() {}, [envOf]: {} };
  const appStub = { fetch: async () => new Response("app") };
  const router = faces && faceRouter(faces, {}, { root: work, log() {} });
  const lambdaWay = async (host, at) => (await (await router(new Request(`https://${host}${at}`), t, appStub)).text());
  const workersWay = (table, host, at) => pickRoute(table, host, at);
  const paths = ["/", "/api", "/api/", "/api/notes/x", "/api/_yumemi/health", "/api/_yumemi/media/note/x/cover.png", "/apix", "/apix/y", "/media", "/media/a.png", "/mediax", "/note/x", "/status", "/fixture.css", "/_yumemi/style.css"];
  const differ = async (table) => {
    const out = [];
    for (const host of [PUBLIC, OPS]) for (const at of paths) {
      const lambda = await lambdaWay(host, at), workers = workersWay(table, host, at);
      if (lambda !== workers) out.push({ host, path: at, lambda, workers });
    }
    return out;
  };
  const found = router ? await differ(routes) : ["no router"];
  check(`routes: the fixture's wrangler routes and the generated split send the same ${2 * paths.length} URLs to the same Worker (app or face)`, found.length === 0, found);
  // 網の目の確かめ:prefix を `<prefix>/*` だけで書いた routes(musearch の api/wrangler.jsonc の形)は素の prefix を面へ送る
  const starOnly = routes.filter((r) => !/\/(api|media)$/.test(r.pattern));
  const caught = router ? await differ(starOnly) : [];
  check("routes: the comparison catches a table written with <prefix>/* only (the bare /api and /media go to the face on Workers)",
    json(caught) === json([{ host: PUBLIC, path: "/api", lambda: "app", workers: "face" }, { host: PUBLIC, path: "/media", lambda: "app", workers: "face" }]), caught);
}

if (process.env.I1_DEBUG) for (let i = 0; i < steps.length; i += 1) writeErr(steps[i].name, JSON.stringify(show(workersRows[i])), JSON.stringify(show(lambdaRows[i])));

finish();

function finish() {
  try { child?.kill(); } catch {}
  try { dbServer?.close(); mediaServer?.close(); } catch {}
  try { fs.writeFileSync(path.join(workerd, "workerd.log"), workerdLogs.join("")); fs.writeFileSync(path.join(work, "lambda.log"), lambdaLogs.join("\n")); } catch {}
  process.stdout.write(out.join("\n") + "\n");
  process.exit(0);
}
