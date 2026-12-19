// yumemi-020-d1(0.20.0 の便 D1)── 普通の Postgres の口(`src/yumemi/server/postgres.mjs`)を母艦の本物の PostgreSQL に
// つないで確かめる。出力は 1 行 1 件の `ok <名>` / `NG <名> ── <理由>`。`yumemi_020_d1_test.gleam` が子の node で回す。
//
// - PostgreSQL は `/usr/lib/postgresql/<版>/bin` の 18(無ければ在る中の一番新しい版)を、空きの port で build の下に起こし、
//   終わりに pid で止める。`ready to accept connections` の log の行で待つ(時刻の閾値は置かない)
// - 途中の切断は自分の中継(TCP)で起こす:文の字に印(`/* d1_cut_… */`)が在る送りを見たら、その接続を DB へ送らずに切る
//   (印ごとに 1 回)。サーバが接続を落とす形は `pg_terminate_backend`(57P01)で起こす
// - Workers は workerd の上の Worker(`yumemi_020_d1_worker.mjs`)。Hyperdrive の binding は workerd の config の
//   `hyperdrive` で組み、送り先を中継にする(Worker が見る `HYPERDRIVE.connectionString` は workerd が作る)
// - 合否は真か偽の性質だけ(行の値・code・status・どの接続に印が載ったか・行が残ったか)。ms・回数の線は置かない
import fs from "node:fs";
import net from "node:net";
import http from "node:http";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pg = (await import(pathToFileURL(path.join(root, "node_modules/pg/lib/index.js")).href)).default;
const postgresModule = await import(pathToFileURL(path.join(root, "src/yumemi/server/postgres.mjs")).href);
const { transient } = await import(pathToFileURL(path.join(root, "src/yumemi/server/read_retry.mjs")).href);
const { postgres, statementError } = postgresModule;

const lines = [];
const check = (name, pass, why = "") => lines.push(pass ? `ok ${name}` : `NG ${name} ── ${why}`);
const show = (value) => { try { return JSON.stringify(value); } catch { return String(value); } };

// ── 子の process(PostgreSQL・workerd)は pid で止める ─────────────────────────────────
const children = [];
process.on("exit", () => { for (const child of children) { try { process.kill(child.pid, "SIGKILL"); } catch {} } });
// 信号で落ちた時(`yumemi_020_d1_test_ffi.mjs` の spawnSync の timeout は SIGTERM)も、上の後始末を通す(既定の動きは exit を出さない)
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => process.exit(1));
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

const versions = fs.readdirSync("/usr/lib/postgresql").map(Number).filter(Number.isInteger).sort((a, b) => a - b);
const version = versions.includes(18) ? 18 : versions.at(-1);
const bin = (name) => `/usr/lib/postgresql/${version}/bin/${name}`;
const work = fs.mkdtempSync(path.join(root, "build", "d1-check-"));
const data = path.join(work, "data");
const init = spawnSync(bin("initdb"), ["-D", data, "-U", "postgres", "--auth=trust", "--no-sync", "-E", "UTF8", "--locale=C"], { encoding: "utf8" });
if (init.status !== 0) { console.log(`NG initdb ── ${init.stderr}`); process.exit(0); }
const pgPort = await freePort();
const server = spawn(bin("postgres"), ["-D", data, "-p", String(pgPort), "-k", work, "-c", "listen_addresses=127.0.0.1", "-c", "fsync=off"], { stdio: ["ignore", "pipe", "pipe"] });
children.push(server);
await new Promise((resolve, reject) => {
  let log = "";
  const seen = (chunk) => { log += chunk; if (log.includes("ready to accept connections")) resolve(); };
  server.stdout.on("data", seen); server.stderr.on("data", seen);
  server.on("exit", (code) => reject(new Error(`postgres exited ${code}: ${log}`)));
});
const direct = `postgresql://postgres@127.0.0.1:${pgPort}/postgres`;
const admin = new pg.Client({ connectionString: direct });
await admin.connect();
await admin.query(`
  create schema framework;
  create table framework.outbox(id text primary key);
  create table d1_rows(tag text not null);
  create table d1_unique(name text primary key);
  insert into d1_unique values ('taken');
  create table d1_after(tag text not null);
  create table d1_slow(n bigint not null);
  insert into d1_slow values (1);
`);

// ── 中継 ────────────────────────────────────────────────────────────────────────
// 接続ごとに番号を振り、印ごとに「載った接続の番号」を記録する。`armed` の印を見たら、その接続を DB へ送らずに切る(1 回)
const relay = { armed: new Set(), seen: new Map(), texts: new Map(), closedByClient: new Set(), next: 0 };
const relayServer = net.createServer((client) => {
  const id = ++relay.next;
  const upstream = net.connect(pgPort, "127.0.0.1");
  client.on("error", () => {}); upstream.on("error", () => {});
  let cut = false;
  client.on("end", () => { if (!cut) relay.closedByClient.add(id); });
  client.on("close", () => { if (!cut) relay.closedByClient.add(id); upstream.destroy(); });
  upstream.on("close", () => client.destroy());
  upstream.on("data", (chunk) => client.write(chunk));
  client.on("data", (chunk) => {
    const text = chunk.toString("latin1");
    for (const marker of text.match(/d1_cut_[a-z_]+/g) ?? []) {
      relay.seen.set(marker, [...(relay.seen.get(marker) ?? []), id]);
      relay.texts.set(marker, text);
      if (relay.armed.has(marker)) {
        relay.armed.delete(marker);
        cut = true;
        client.resetAndDestroy(); upstream.destroy();
        return;
      }
    }
    upstream.write(chunk);
  });
});
await new Promise((resolve) => relayServer.listen(0, "127.0.0.1", resolve));
const relayPort = relayServer.address().port;
const viaRelay = `postgresql://postgres@127.0.0.1:${relayPort}/postgres`;

const logs = [];
const quiet = async (work) => { const original = console.error; console.error = (line) => logs.push(String(line)); try { return await work(); } finally { console.error = original; } };
const caught = async (work) => { try { return { value: await quiet(work) }; } catch (error) { return { error }; } };
const count = async (sql, params = []) => (await admin.query(sql, params)).rows[0].n;

// ── 1. 行の形と穴の渡し方(node)────────────────────────────────────────────────────
const db = postgres("DATABASE")({ DATABASE: viaRelay });
const expectedRow = (row) => row.d === "2024-02-29" && isDeepStrictEqual(row.j, { a: [1, { b: null }] }) && isDeepStrictEqual(row.a, [1, 2, 3])
  && row.b === "9007199254740993" && row.t instanceof Date && row.t.toISOString() === "2024-01-02T03:04:05.678Z" && row.n === null && row.num === "1.50"
  && isDeepStrictEqual(row.pa, [4, 5]) && row.pn === null && isDeepStrictEqual(row.pj, { x: [1, "y"] }) && row.pv === "[0.5,1,-2]";
{
  const rows = await db.query(`select '2024-02-29'::date as d, '{"a":[1,{"b":null}]}'::jsonb as j, array[1,2,3]::int[] as a, 9007199254740993::bigint as b, '2024-01-02T03:04:05.678Z'::timestamptz as t, null::text as n, 1.50::numeric as num, $1::int[] as pa, $2::text as pn, $3::jsonb as pj, $4::text as pv`, [[4, 5], null, JSON.stringify({ x: [1, "y"] }), "[0.5,1,-2]"], "d1/rows");
  check("node: rows are an array of objects; date stays text, jsonb/arrays parsed, bigint/numeric text, timestamptz a Date; array/null/JSON/vector holes", Array.isArray(rows) && rows.length === 1 && expectedRow(rows[0]), show(rows));
  const objectHole = await db.query("select $1::jsonb as o, $2::text[] as s, $3::timestamptz as at", [{ k: "v" }, ["a", "b,c", null], new Date("2024-05-06T07:08:09Z")], "d1/holes");
  check("node: an object hole is sent as JSON, a text array with commas and null, a Date as a timestamp", isDeepStrictEqual(objectHole[0].o, { k: "v" }) && isDeepStrictEqual(objectHole[0].s, ["a", "b,c", null]) && objectHole[0].at.toISOString() === "2024-05-06T07:08:09.000Z", show(objectHole));
  const empty = await caught(() => db.query("select 1; select 2", [], "d1/two"));
  check("node: two statements in one text are refused like the Neon HTTP (one statement per query)", empty.error?.code === "42601" && empty.error.status === undefined, show(empty.error?.code));
}

// ── 2. transaction ────────────────────────────────────────────────────────────────
{
  const result = await db.transaction([
    { sql: "insert into d1_rows(tag) values ($1) returning tag", params: ["tx-ok"], key: "d1/a" },
    { sql: "select count(*)::int as n from d1_rows where tag = $1", params: ["tx-ok"], key: "d1/b" },
  ]);
  check("node: transaction returns one rows array per statement, later statements see earlier writes", isDeepStrictEqual(result, [[{ tag: "tx-ok" }], [{ n: 1 }]]), show(result));
  check("node: an empty transaction returns []", isDeepStrictEqual(await db.transaction([]), []));
  const unique = await caught(() => db.transaction([
    { sql: "insert into d1_rows(tag) values ($1)", params: ["tx-unique"], key: "d1/a" },
    { sql: "insert into d1_unique(name) values ($1)", params: ["taken"], key: "d1/u" },
  ]));
  check("node: a constraint violation keeps its SQLSTATE and constraint, without status/connector", unique.error?.code === "23505" && unique.error.constraint === "d1_unique_pkey" && unique.error.status === undefined && unique.error.connector === undefined, show({ code: unique.error?.code, constraint: unique.error?.constraint, status: unique.error?.status }));
  check("node: the failed transaction leaves no row", await count("select count(*)::int as n from d1_rows where tag = 'tx-unique'") === 0);
  relay.armed.add("d1_cut_tx");
  const cut = await caught(() => db.transaction([
    { sql: "insert into d1_rows(tag) values ($1)", params: ["tx-cut"], key: "d1/a" },
    { sql: "insert into d1_rows(tag) values ($1) /* d1_cut_tx */", params: ["tx-cut-2"], key: "d1/b" },
  ]));
  check("node: a transaction cut in the middle throws status 503 and connector postgres", cut.error?.status === 503 && cut.error.connector === "postgres", show({ status: cut.error?.status, connector: cut.error?.connector, code: cut.error?.code, message: cut.error?.message }));
  check("node: the cut transaction is not sent again (its marker reached one connection)", (relay.seen.get("d1_cut_tx") ?? []).length === 1, show(relay.seen.get("d1_cut_tx")));
  // 切れた接続のサーバの側が終わってから数える(pg_stat_activity に残る間は rollback 前)
  await waitFor(async () => await count("select count(*)::int as n from pg_stat_activity where query like '%d1_rows%' and pid <> pg_backend_pid() and state <> 'idle'") === 0);
  check("node: the cut transaction leaves no row", await count("select count(*)::int as n from d1_rows where tag like 'tx-cut%'") === 0);
  // 自分の接続を落とす(57P01、サーバが接続を落とす SQLSTATE)
  const terminated = await caught(() => db.transaction([
    { sql: "insert into d1_rows(tag) values ($1)", params: ["tx-term"], key: "d1/a" },
    { sql: "select pg_terminate_backend(pg_backend_pid())", params: [], key: "d1/t" },
  ]));
  check("node: a server-side terminate (57P01) in a transaction is a connection failure: 503, connector postgres, code kept", terminated.error?.status === 503 && terminated.error.connector === "postgres" && terminated.error.code === "57P01", show({ status: terminated.error?.status, code: terminated.error?.code }));
  check("node: the terminated transaction leaves no row", await count("select count(*)::int as n from d1_rows where tag = 'tx-term'") === 0);
}

// ── 3. 失敗の見分け ──────────────────────────────────────────────────────────────────
{
  const epipe = Object.assign(new Error("write EPIPE"), { code: "EPIPE" });
  check("EPIPE is a connection failure on the pg side (the Neon regex reads it as a SQLSTATE)", statementError(epipe) === false && transient(epipe) === false);
  const zero = await caught(() => db.query("select 1/0 as x /* d1_cut_never */", [], "d1/zero"));
  check("node: a DB error (22012) is thrown as it is, not retried, without status/connector", zero.error?.code === "22012" && zero.error.status === undefined && (relay.seen.get("d1_cut_never") ?? []).length === 1, show({ code: zero.error?.code, seen: relay.seen.get("d1_cut_never") }));
  // 0.20.0 D2 r2:字の接続文字列は文を替えない(Hyperdrive の読みのキャッシュの守りは binding の時だけ ── 下の workerd)
  check("node: a connection string sends the statement as written (no cache guard, no comment mark)", /select 1\/0 as x \/\* d1_cut_never \*\//.test(relay.texts.get("d1_cut_never") ?? "") && !/_yumemi_fresh|yumemi: random/.test(relay.texts.get("d1_cut_never") ?? ""), relay.texts.get("d1_cut_never"));
  const refusedPort = await freePort();
  const refused = await caught(() => postgres("DATABASE")({ DATABASE: `postgresql://postgres@127.0.0.1:${refusedPort}/postgres` }).query("select 1", [], "d1/refused"));
  check("node: a refused connection is 503 with connector postgres and keeps its code", refused.error?.status === 503 && refused.error.connector === "postgres" && refused.error.code === "ECONNREFUSED", show({ status: refused.error?.status, code: refused.error?.code }));
  const missing = await caught(() => postgres("HYPERDRIVE")({}).query("select 1", [], "d1/missing"));
  check("a missing binding names the env", /HYPERDRIVE is missing/.test(missing.error?.message ?? ""), missing.error?.message);
  const binding = await postgres("HYPERDRIVE")({ HYPERDRIVE: { connectionString: viaRelay } }).query("select 7 as seven", [], "d1/binding");
  check("node: a binding object is read by its connectionString", isDeepStrictEqual(binding, [{ seven: 7 }]), show(binding));
}

// ── 4. 読みのやり直し ────────────────────────────────────────────────────────────────
{
  logs.length = 0;
  relay.armed.add("d1_cut_read");
  const read = await caught(() => db.query("select 41 + 1 as v /* d1_cut_read */", [], "d1/read"));
  const seen = relay.seen.get("d1_cut_read") ?? [];
  check("node: a read cut on the wire is retried once on a new connection and answers", isDeepStrictEqual(read.value, [{ v: 42 }]) && seen.length === 2 && seen[0] !== seen[1], show({ value: read.value, error: read.error?.message, seen }));
  check("node: the cut read logs one driver.failed line for the first try", logs.some((line) => line.includes('"yumemi":"driver.failed"') && line.includes('"key":"d1/read"') && line.includes('"attempt":1')), show(logs));
  relay.armed.add("d1_cut_write");
  const write = await caught(() => db.query("insert into d1_rows(tag) values ($1) /* d1_cut_write */", ["write-cut"], "d1/write"));
  check("node: a write cut on the wire is not retried: 503 connector postgres, marker on one connection", write.error?.status === 503 && write.error.connector === "postgres" && (relay.seen.get("d1_cut_write") ?? []).length === 1, show({ status: write.error?.status, seen: relay.seen.get("d1_cut_write") }));
  // サーバが読みの接続を落とす(57P01)→ 新しい接続でやり直す。遅い読みを試しの側から pg_terminate_backend で落とす
  await admin.query("update d1_slow set n = 2000000000");
  const slow = quiet(() => db.query("select count(*)::int as v from generate_series(1, (select n from d1_slow)) /* d1_slow_read */", [], "d1/slow"));
  await waitFor(async () => await count("select count(*)::int as n from pg_stat_activity where query like '%d1_slow_read%' and pid <> pg_backend_pid()") > 0);
  await admin.query("update d1_slow set n = 1");
  await admin.query("select pg_terminate_backend(pid) from pg_stat_activity where query like '%d1_slow_read%' and pid <> pg_backend_pid()");
  const slowResult = await slow.then((value) => ({ value }), (error) => ({ error }));
  check("node: a read whose backend is terminated (57P01) is retried on a new connection and answers", isDeepStrictEqual(slowResult.value, [{ v: 1 }]), show({ value: slowResult.value, code: slowResult.error?.code }));
  // 時間切れ:読みの接続を切り、やり直しも時間切れなら 503
  await admin.query("update d1_slow set n = 2000000000");
  const before = new Set(relay.closedByClient);
  const timed = await caught(() => postgres("DATABASE")({ DATABASE: viaRelay, DATABASE_READ_TIMEOUT_MS: "300" }).query("select count(*)::int as v from generate_series(1, (select n from d1_slow)) /* d1_cut_timeout */", [], "d1/timeout"));
  const timedConnections = relay.seen.get("d1_cut_timeout") ?? [];
  await admin.query("update d1_slow set n = 1");
  await waitFor(async () => timedConnections.every((id) => relay.closedByClient.has(id)));
  check("node: a timed-out read is 503 with connector postgres (name TimeoutError)", timed.error?.status === 503 && timed.error.connector === "postgres" && timed.error.name === "TimeoutError", show({ status: timed.error?.status, name: timed.error?.name }));
  check("node: each timed-out try ran on its own connection, and the client closed it", timedConnections.length === 2 && timedConnections[0] !== timedConnections[1] && timedConnections.every((id) => relay.closedByClient.has(id) && !before.has(id)), show(timedConnections));
  await admin.query("select pg_terminate_backend(pid) from pg_stat_activity where query like '%d1_cut_timeout%' and pid <> pg_backend_pid()");
  const parallel = await Promise.all(Array.from({ length: 8 }, (_, i) => db.query("select $1::int as i", [i], "d1/parallel")));
  check("node: parallel reads on one handle each answer their own row", parallel.every((rows, i) => isDeepStrictEqual(rows, [{ i }])), show(parallel));
}

async function waitFor(condition) {
  for (;;) { if (await condition()) return; await new Promise((resolve) => setTimeout(resolve, 20)); }
}

// ── 5. workerd(Hyperdrive の binding)───────────────────────────────────────────────
{
  const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
  const builtins = new Set(["events", "util", "crypto", "dns", "net", "tls", "stream", "string_decoder", "fs", "path", "os", "buffer"]);
  // `pg` の CJS の `require('<builtin>')` を `node:<builtin>` の import に替える(wrangler の nodejs_compat の束ねと同じ形)
  const nodeCompat = { name: "d1-node-compat", setup(b) {
    b.onResolve({ filter: /^(node:)?[a-z_]+$/ }, (args) => {
      const name = args.path.replace(/^node:/, "");
      if (!builtins.has(name)) return undefined;
      if (args.kind === "require-call") return { path: name, namespace: "d1-node" };
      return { path: `node:${name}`, external: true };
    });
    b.onLoad({ filter: /.*/, namespace: "d1-node" }, (args) => ({ contents: `export * from "node:${args.path}"; export { default } from "node:${args.path}";`, loader: "js" }));
  } };
  const out = path.join(work, "workerd");
  fs.mkdirSync(out, { recursive: true });
  const built = await esbuild.build({ entryPoints: [path.join(root, "test/yumemi_020_d1_worker.mjs")], bundle: true, format: "esm", platform: "neutral", conditions: ["workerd", "worker"], mainFields: ["module", "main"], external: ["cloudflare:workers", "cloudflare:sockets"], outfile: path.join(out, "app.js"), logLevel: "silent", plugins: [nodeCompat], metafile: true });
  const inputs = Object.keys(built.metafile.inputs);
  check("bundle: the postgres app bundles pg and not @neondatabase/serverless or driver.mjs", inputs.some((p) => p.includes("node_modules/pg/")) && !inputs.some((p) => p.includes("@neondatabase") || p.endsWith("server/driver.mjs")), show(inputs.filter((p) => /neon|driver|node_modules\/pg\//.test(p)).slice(0, 5)));
  fs.writeFileSync(path.join(out, "edge.js"), `export default { async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/cron") { await env.APP.scheduled({ cron: "* * * * *", scheduledTime: Date.now() }); return new Response("cron"); }
  if (url.pathname === "/queue") { const r = await env.APP.queue("outbox", [{ id: "m1", timestamp: new Date(), body: { tag: "queue" }, attempts: 1 }]); return new Response(JSON.stringify(r)); }
  if (url.pathname === "/system") { const r = await env.SYS.session("p1", "2030-01-01T00:00:00Z", 1); return new Response(JSON.stringify(r)); }
  return env.APP.fetch(request);
} };\n`);
  const capnp = (text) => JSON.stringify(text);
  fs.writeFileSync(path.join(out, "config.capnp"), `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "edge", worker = .edge),
    (name = "app", worker = .app),
    (name = "pg", external = (address = ${capnp(`127.0.0.1:${relayPort}`)}, tcp = ())),
  ],
  sockets = [(name = "http", address = "127.0.0.1:0", http = (), service = "edge")],
);
const edge :Workerd.Worker = (
  modules = [(name = "edge.js", esModule = embed "edge.js")],
  compatibilityDate = "2026-09-01",
  compatibilityFlags = ["service_binding_extra_handlers"],
  bindings = [(name = "APP", service = "app"), (name = "SYS", service = (name = "app", entrypoint = "AppSystem"))],
);
const app :Workerd.Worker = (
  modules = [(name = "app.js", esModule = embed "app.js")],
  compatibilityDate = "2026-09-01",
  bindings = [
    (name = "HYPERDRIVE", hyperdrive = (designator = "pg", database = "postgres", user = "postgres", password = "unused", scheme = "postgresql")),
  ],
);
`);
  const workerdLogs = [];
  const child = spawn(path.join(root, "node_modules/.bin/workerd"), ["serve", path.join(out, "config.capnp"), "--experimental", "--control-fd=3"], { stdio: ["ignore", "pipe", "pipe", "pipe"] });
  children.push(child);
  child.stdout.on("data", (chunk) => workerdLogs.push(String(chunk)));
  child.stderr.on("data", (chunk) => workerdLogs.push(String(chunk)));
  const port = await new Promise((resolve, reject) => {
    let buffered = "";
    child.stdio[3].on("data", (chunk) => {
      buffered += chunk;
      for (const line of buffered.split("\n").slice(0, -1)) { const message = JSON.parse(line); if (message.event === "listen" && message.socket === "http") resolve(message.port); }
      buffered = buffered.slice(buffered.lastIndexOf("\n") + 1);
    });
    child.on("exit", (code) => reject(new Error(`workerd exited ${code}: ${workerdLogs.join("")}`)));
  });
  const get = (at) => new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: at }, async (response) => {
      const chunks = []; for await (const chunk of response) chunks.push(chunk);
      const text = Buffer.concat(chunks).toString("utf8");
      let body = text; try { body = JSON.parse(text); } catch {}
      resolve({ status: response.statusCode, body });
    }).on("error", reject);
  });
  const rows = await get("/rows");
  check("workerd: rows through the Hyperdrive binding have the same shape (date text, jsonb, arrays, bigint, numeric; holes)", rows.status === 200 && rows.body.length === 1 && rows.body[0].d === "2024-02-29" && isDeepStrictEqual(rows.body[0].j, { a: [1, { b: null }] }) && rows.body[0].b === "9007199254740993" && rows.body[0].t === "2024-01-02T03:04:05.678Z" && rows.body[0].num === "1.50" && isDeepStrictEqual(rows.body[0].pa, [4, 5]) && rows.body[0].pn === null && isDeepStrictEqual(rows.body[0].pj, { x: [1, "y"] }) && rows.body[0].pv === "[0.5,1,-2]", show(rows) + workerdLogs.join("").slice(-1500));
  const tx = await get("/tx?tag=w1");
  check("workerd: a transaction writes and answers its rows", tx.status === 200 && isDeepStrictEqual(tx.body, [[], [{ tag: "w1" }]]), show(tx));
  await waitFor(async () => await count("select count(*)::int as n from d1_after where tag = 'after'") > 0);
  check("workerd: the after-response work (t.after, the request's db) wrote on its own connection", await count("select count(*)::int as n from d1_after where tag = 'after'") === 1);
  const unique = await get("/tx-unique?tag=w2");
  check("workerd: a constraint violation keeps code and constraint, and leaves no row", unique.body.code === "23505" && unique.body.constraint === "d1_unique_pkey" && unique.body.status === null && await count("select count(*)::int as n from d1_rows where tag = 'w2'") === 0, show(unique));
  relay.armed.add("d1_cut_tx_worker");
  const cut = await get("/tx-cut?tag=w3");
  await waitFor(async () => await count("select count(*)::int as n from pg_stat_activity where query like '%d1_rows%' and pid <> pg_backend_pid() and state <> 'idle'") === 0);
  check("workerd: a transaction cut in the middle is 503 connector postgres and leaves no row", cut.body.status === 503 && cut.body.connector === "postgres" && await count("select count(*)::int as n from d1_rows where tag like 'w3%'") === 0, show(cut));
  relay.armed.add("d1_cut_read_worker");
  const read = await get("/read-cut?tag=w1");
  const seen = relay.seen.get("d1_cut_read_worker") ?? [];
  check("workerd: a read cut on the wire is retried once on a new connection and answers", read.status === 200 && isDeepStrictEqual(read.body, [{ n: 1 }]) && seen.length === 2 && seen[0] !== seen[1], show({ read, seen }));
  // 0.20.0 D2 r2:binding の読みは、使わない CTE の本物の呼び出し(`random()`)を頭に載せて DB に届く。transaction の書きは替えない
  check("workerd: a read through the binding reaches the database behind the cache guard (with _yumemi_fresh as (select random()) …)", (relay.texts.get("d1_cut_read_worker") ?? "").includes("with _yumemi_fresh as (select random()) select count(*)::int as n from d1_rows") && !(relay.texts.get("d1_cut_tx_worker") ?? "").includes("_yumemi_fresh"), show({ read: relay.texts.get("d1_cut_read_worker"), tx: relay.texts.get("d1_cut_tx_worker") }));
  const parallel = await get("/parallel");
  check("workerd: parallel reads in one request each answer their own row", parallel.status === 200 && parallel.body.every((r, i) => isDeepStrictEqual(r, [{ i }])), show(parallel));
  const healthy = await get("/_yumemi/health");
  check("workerd: health answers db ok through the binding", healthy.status === 200 && healthy.body.db === "ok", show(healthy));
  await get("/cron");
  await waitFor(async () => await count("select count(*)::int as n from d1_after where tag = 'cron'") > 0);
  check("workerd: cron (scheduled + waitUntil) writes", await count("select count(*)::int as n from d1_after where tag = 'cron'") === 1);
  const queued = await get("/queue");
  check("workerd: queue consumes with its own db and acks", queued.status === 200 && await count("select count(*)::int as n from d1_after where tag = 'queue'") === 1, show(queued));
  const system = await get("/system");
  check("workerd: AppSystem (RPC) writes through database(env)", system.status === 200 && await count("select count(*)::int as n from d1_after where tag = 'system:p1'") === 1, show(system) + workerdLogs.join("").slice(-800));
  const again = await get("/rows");
  check("workerd: a later request opens its own connection (nothing carried across requests)", again.status === 200 && again.body[0]?.d === "2024-02-29", show(again));
  process.kill(child.pid, "SIGTERM");
}

await admin.end();
relayServer.close();
process.kill(server.pid, "SIGINT");
await new Promise((resolve) => server.on("exit", resolve));
fs.rmSync(work, { recursive: true, force: true });
console.log(lines.join("\n"));
process.exit(0);
