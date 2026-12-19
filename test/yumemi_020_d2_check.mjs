// yumemi-020-d2(0.20.0 の便 D2)── Lambda で接続を持ち越す口(`postgres.mjs` の `postgresPool`)を、Lambda の殻
// (`target/lambda.mjs` の `lambda(lambdaApp(..))`、生成の `shell.lambda.mjs` と同じ組み)に載せ、母艦の本物の PostgreSQL に
// つないで確かめる。出力は 1 行 1 件の `ok <名>` / `NG <名> ── <理由>`。`yumemi_020_d2_test.gleam` が子の node で回す。
//
// - PostgreSQL は `/usr/lib/postgresql/<版>/bin` の 18(無ければ在る中の一番新しい版)を、空きの port で build の下に起こし、
//   終わりに pid で止める(信号で落ちた時も)
// - 凍って起きる形は、要求の間に自分の中継(TCP)で、持ち越した接続に次の 3 つを仕掛けて作る:次の送りで RST を返す(凍った
//   間に網が切った接続に起きてから書く形)、次の送りを黙って飲む(答えの来ない接続)、中継から閉じる(プールが閉じた)。
//   サーバが落とす形は `pg_terminate_backend`(57P01)
// - 文の字の印(`d2m_<名>`)で、どの接続に文が載ったかを見る。中継は送りの frame を読み、名前付きの Parse(prepared
//   statement)と、簡易の Query の字を記録する
// - 合否は真か偽の性質だけ(行の値・code・status・どの接続に印が載ったか・行が残ったか・子が自分で終わったか)。ms・回数の
//   線は置かない。待つ時は条件が成るまで(上限は落とすためだけ)
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (relative) => import(pathToFileURL(path.join(root, relative)).href);
const pg = (await load("node_modules/pg/lib/index.js")).default;
const { postgresPool, poolSize } = await load("src/yumemi/server/postgres.mjs");
const { lambda, lambdaApp } = await load("src/yumemi/server/target/lambda.mjs");
const { health } = await load("src/yumemi/server/health.mjs");

const lines = [];
const check = (name, pass, why = "") => lines.push(pass ? `ok ${name}` : `NG ${name} ── ${why}`);
const show = (value) => { try { return JSON.stringify(value); } catch { return String(value); } };

// ── 子の process(PostgreSQL・子の node)は pid で止める ───────────────────────────────
const children = [];
process.on("exit", () => { for (const child of children) { try { process.kill(child.pid, "SIGKILL"); } catch {} } });
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => process.exit(1));
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

const versions = fs.readdirSync("/usr/lib/postgresql").map(Number).filter(Number.isInteger).sort((a, b) => a - b);
const version = versions.includes(18) ? 18 : versions.at(-1);
const bin = (name) => `/usr/lib/postgresql/${version}/bin/${name}`;
const work = fs.mkdtempSync(path.join(root, "build", "d2-check-"));
process.on("exit", () => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} });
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
  create table d2_rows(tag text not null);
  create table d2_unique(name text primary key);
  insert into d2_unique values ('taken');
  create table d2_after(tag text not null);
  create table d2_counter(name text, key text, w text, n int not null, primary key (name, key, w));
  create table d2_sockets(id text primary key, exp bigint not null);
  insert into d2_sockets values ('c1', 4102444800);
  create table d2_slow(n bigint not null);
  insert into d2_slow values (1);
`);

// ── 中継 ────────────────────────────────────────────────────────────────────────
// 接続ごとに番号を振り、印ごとに「載った接続の番号」を記録する。`trap` は接続の番号 → 次の送りへの仕掛け
// (`reset`:RST を返して切る、`hole`:黙って飲む)。`armed` の印を見たら、その送りを DB へ渡さずに切る(1 回)
const relay = { next: 0, open: new Map(), trap: new Map(), armed: new Set(), seen: new Map(), named: [], simple: [] };
// 送りの frame を読む(始めの 1 つは型の字の無い startup)。Parse('P')の文の名と、簡易の Query('Q')の字を記録する
const frames = (state, chunk) => {
  state.buffer = Buffer.concat([state.buffer, chunk]);
  for (;;) {
    if (!state.started) {
      if (state.buffer.length < 4) return;
      const length = state.buffer.readInt32BE(0);
      if (state.buffer.length < length) return;
      state.buffer = state.buffer.subarray(length); state.started = true; continue;
    }
    if (state.buffer.length < 5) return;
    const type = String.fromCharCode(state.buffer[0]);
    const length = state.buffer.readInt32BE(1);
    if (state.buffer.length < 1 + length) return;
    const body = state.buffer.subarray(5, 1 + length);
    if (type === "P") { const name = body.subarray(0, body.indexOf(0)).toString("utf8"); if (name) relay.named.push(name); }
    if (type === "Q") relay.simple.push(body.subarray(0, body.indexOf(0)).toString("utf8"));
    state.buffer = state.buffer.subarray(1 + length);
  }
};
const relayServer = net.createServer((client) => {
  const id = ++relay.next;
  const upstream = net.connect(pgPort, "127.0.0.1");
  const state = { buffer: Buffer.alloc(0), started: false };
  relay.open.set(id, client);
  client.on("error", () => {}); upstream.on("error", () => {});
  client.on("close", () => { relay.open.delete(id); upstream.destroy(); });
  upstream.on("close", () => client.destroy());
  upstream.on("data", (chunk) => client.write(chunk));
  client.on("data", (chunk) => {
    const text = chunk.toString("latin1");
    const marks = text.match(/d2(?:m|cut)_[a-z0-9_]+/g) ?? [];
    for (const mark of marks) relay.seen.set(mark, [...(relay.seen.get(mark) ?? []), id]);
    frames(state, chunk);
    const trap = relay.trap.get(id);
    if (trap === "hole") return;
    if (trap === "reset" || marks.some((mark) => relay.armed.has(mark))) {
      for (const mark of marks) relay.armed.delete(mark);
      relay.trap.delete(id);
      client.resetAndDestroy(); upstream.destroy();
      return;
    }
    upstream.write(chunk);
  });
});
await new Promise((resolve) => relayServer.listen(0, "127.0.0.1", resolve));
const viaRelay = `postgresql://postgres@127.0.0.1:${relayServer.address().port}/postgres`;

const count = async (sql, params = []) => (await admin.query(sql, params)).rows[0].n;
const rowsOf = async (tag) => await count("select count(*)::int as n from d2_rows where tag = $1", [tag]);
const carried = (mark) => relay.seen.get(mark) ?? [];
async function waitFor(condition, label) {
  // 条件が成るまで待つ。上限は落とすためだけ(成らなければ NG の理由に label を出して投げる)
  for (let i = 0; i < 3000; i++) { if (await condition()) return true; await new Promise((resolve) => setTimeout(resolve, 20)); }
  throw new Error(`never: ${label}`);
}

// ── Lambda の殻(生成の shell.lambda.mjs と同じ組み)──────────────────────────────────
const database = postgresPool("DATABASE_URL");
const observe = () => {};
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const failed = (error) => json({ status: error.status ?? null, connector: error.connector ?? null, code: error.code ?? null, name: error.name ?? null }, 599);
// 生成の `runtime.mjs` の `run` の代わり(framework の key → 文)
const statements = {
  "framework/counter_take": "insert into d2_counter(name, key, w, n) values ($1, $2, $3, 1) on conflict (name, key, w) do update set n = d2_counter.n + 1 returning n",
  "framework/live_socket_drop": "delete from d2_sockets where id = any($1::text[])",
  "framework/live_socket_expired": "select id as connection_id from d2_sockets where exp < $1 limit $2",
};
const run = (db, key, params) => db.query(statements[key], params, key);
const sizeNow = () => [...database.sources.values()].map((source) => source.size);
let seenDuringParallel = null;

async function dispatch({ request, db, target }) {
  const url = new URL(request.url);
  const tag = url.searchParams.get("tag") ?? "";
  const mark = `d2m_${tag}`;
  try {
    switch (url.pathname) {
      case "/read": return json(await db.query(`select count(*)::int as n from d2_rows where tag = $1 /* ${mark} */`, [tag], "d2/read"));
      case "/write": return json(await db.query(`insert into d2_rows(tag) values ($1) returning tag /* ${mark} */`, [tag], "d2/write"));
      case "/tx": return json(await db.transaction([
        { sql: `insert into d2_rows(tag) values ($1) /* ${mark} */`, params: [tag], key: "d2/a" },
        { sql: "insert into d2_rows(tag) values ($1) returning tag", params: [tag + "-2"], key: "d2/b" },
      ]));
      case "/tx-unique": return json(await db.transaction([
        { sql: `insert into d2_rows(tag) values ($1) /* ${mark} */`, params: [tag], key: "d2/a" },
        { sql: "insert into d2_unique(name) values ($1)", params: ["taken"], key: "d2/u" },
      ]));
      case "/tx-cut": return json(await db.transaction([
        { sql: `insert into d2_rows(tag) values ($1) /* ${mark} */`, params: [tag], key: "d2/a" },
        { sql: `insert into d2_rows(tag) values ($1) /* d2cut_${tag} */`, params: [tag + "-2"], key: "d2/b" },
      ]));
      // 応答の後の仕事:outbox に書いた要求(`recording`)は `t.after(sweep(db, t))`
      case "/outbox": return json(await db.query(`insert into framework.outbox(id) values ($1) returning id /* ${mark} */`, [tag], "d2/outbox"));
      case "/limit": return json({ within: await target.limit("api", tag, 100) });
      case "/parallel": {
        const reads = Array.from({ length: 8 }, (_, i) => db.query(`select $1::int as i /* ${mark} */`, [i], "d2/parallel"));
        seenDuringParallel = sizeNow();
        return json(await Promise.all(reads));
      }
      default: return json({ path: url.pathname }, 404);
    }
  } catch (error) { return failed(error); }
}

const env = { DATABASE_URL: viaRelay, YUMEMI_ORIGIN_SECRET: "origin", YUMEMI_LIVE_ENDPOINT: "https://live.invalid/stage" };
const app = lambdaApp({
  dispatch, database, observe, system: null,
  health: health({ build: { yumemi: "d2", input: "d2" }, target: "lambda", prefixes: [""] }),
  sweep: (db) => db.query("insert into d2_after(tag) values ('after')", [], "d2/after"),
  consume: (body, db) => db.query("insert into d2_after(tag) values ($1)", ["queue:" + body.id], "d2/queue"),
  scheduled: async (cron, db) => [db.query("insert into d2_after(tag) values ($1)", ["cron:" + cron], "d2/cron")],
});
const logs = [];
const count_ = (env_, name, key, window) => run(database(env_, observe), "framework/counter_take", [name, key, window]).then((rows) => Number(rows[0].n));
const sockets = (env_) => ({ db: database(env_, observe), run });
const handler = lambda(app, { env, secrets: [], count: count_, sockets, awslambda: null, log: (line) => logs.push(line) });
const httpEvent = (at, method = "GET") => {
  const [rawPath, rawQueryString = ""] = at.split("?");
  return { version: "2.0", rawPath, rawQueryString, requestContext: { http: { method, path: rawPath } }, headers: { "x-yumemi-origin-secret": "origin", "x-forwarded-host": "app.test" } };
};
const quiet = async (work) => { const original = console.error; console.error = (line) => logs.push(String(line)); try { return await work(); } finally { console.error = original; } };
// 返らない要求は NG にする(上限は落とすためだけ ── 合否は返った値で見る)
const hung = Symbol("hung");
const bounded = (promise) => new Promise((resolve, reject) => {
  const guard = setTimeout(() => resolve(hung), 60000);
  promise.then((value) => { clearTimeout(guard); resolve(value); }, (error) => { clearTimeout(guard); reject(error); });
});
const get = async (at) => {
  const result = await quiet(() => bounded(handler(httpEvent(at), {})));
  if (result === hung) {
    // 黙って飲む接続に載って返らない要求(直す前の形)。その接続を中継から切り、後の確かめが待ち続けないようにする
    for (const [id, trap] of relay.trap) if (trap === "hole") { relay.trap.delete(id); relay.open.get(id)?.destroy(); }
    return { status: "hung", body: null };
  }
  let body = result.body; try { body = JSON.parse(result.body); } catch {}
  return { status: result.statusCode, body };
};
// 直前の要求が使った(今、持ち越している)接続の番号
const heldAfter = (mark) => carried(mark).at(-1);

// ── 1. 持ち越し ─────────────────────────────────────────────────────────────────────
{
  check("poolSize: one connection per execution environment; Managed Instances use AWS_LAMBDA_MAX_CONCURRENCY", poolSize({}) === 1 && poolSize({ AWS_LAMBDA_MAX_CONCURRENCY: "8" }) === 8 && poolSize({ AWS_LAMBDA_MAX_CONCURRENCY: "x" }) === 1);
  const first = await get("/read?tag=carry1");
  const second = await get("/write?tag=carry2");
  check("lambda: a read and a later write answer", first.status === 200 && isDeepStrictEqual(first.body, [{ n: 0 }]) && second.status === 200 && isDeepStrictEqual(second.body, [{ tag: "carry2" }]), show({ first, second }));
  check("lambda: the next invocation uses the connection carried from the last one", carried("d2m_carry1").length === 1 && isDeepStrictEqual(carried("d2m_carry1"), carried("d2m_carry2")), show({ a: carried("d2m_carry1"), b: carried("d2m_carry2") }));
  check("lambda: the source keeps one open, idle connection between invocations", isDeepStrictEqual(sizeNow(), [{ open: 1, idle: 1, waiting: 0 }]), show(sizeNow()));
}

// ── 2. 凍って起きる形:使っていない間に切れた接続に書きを載せない ───────────────────────────
// 書きの文の印が、仕掛けた(切れた)接続に 1 度も載らず、新しい接続に 1 度だけ載って、行が 1 つ残る
async function staleWrite(name, at, tag, trap, expectRows) {
  const held = heldAfter((await get(`/read?tag=${tag}_before`), `d2m_${tag}_before`));
  trap(held);
  const result = await get(`${at}?tag=${tag}`);
  const on = carried(`d2m_${tag}`);
  check(`${name}: the write answers 200`, result.status === 200, show(result));
  check(`${name}: the write's statement never reached the cut connection, and went out once on a new one`, on.length === 1 && on[0] !== held, show({ held, on }));
  check(`${name}: its rows are there once`, await rowsOf(tag) === 1 && (expectRows === 1 || await rowsOf(tag + "-2") === 1), show({ rows: await rowsOf(tag) }));
  return held;
}
await staleWrite("frozen (RST on the next send)", "/write", "frozen_rst", (id) => relay.trap.set(id, "reset"), 1);
await staleWrite("frozen (the next send is never answered)", "/write", "frozen_hole", (id) => relay.trap.set(id, "hole"), 1);
await staleWrite("frozen, then a transaction", "/tx", "frozen_tx", (id) => relay.trap.set(id, "reset"), 2);
await staleWrite("pool closed it while idle", "/write", "pool_closed", (id) => relay.open.get(id)?.end(), 1);
{
  // サーバが使っていない接続を落とす(57P01)。process は接続の 'error' で落ちない
  const before = await get("/read?tag=term_before");
  const pid = (await admin.query("select pid from pg_stat_activity where query like '%d2m_term_before%' and pid <> pg_backend_pid()")).rows[0]?.pid;
  await admin.query("select pg_terminate_backend($1)", [pid]);
  const held = heldAfter("d2m_term_before");
  const result = await get("/write?tag=term_after");
  check("terminated while idle (57P01): the next write answers on a new connection, once", before.status === 200 && result.status === 200 && carried("d2m_term_after").length === 1 && carried("d2m_term_after")[0] !== held && await rowsOf("term_after") === 1, show({ result, held, on: carried("d2m_term_after") }));
}
{
  // 読みは確かめない:切れた接続に載れば、読みの 1 回のやり直しが新しい接続で読む
  const held = heldAfter((await get("/read?tag=stale_read_before"), "d2m_stale_read_before"));
  relay.trap.set(held, "reset");
  const read = await get("/read?tag=stale_read");
  const on = carried("d2m_stale_read");
  check("frozen, then a read: retried on a new connection and answers", read.status === 200 && isDeepStrictEqual(read.body, [{ n: 0 }]) && on.length === 2 && on[0] === held && on[1] !== held, show({ read, held, on }));
}

// ── 3. 失敗の後 ─────────────────────────────────────────────────────────────────────
{
  const unique = await get("/tx-unique?tag=fail_unique");
  const failedOn = heldAfter("d2m_fail_unique");
  const next = await get("/write?tag=after_unique");
  check("a transaction that fails (23505) keeps its code and leaves no row", unique.status === 599 && unique.body.code === "23505" && unique.body.status === null && await rowsOf("fail_unique") === 0, show(unique));
  check("after a failed transaction the next request runs on a new connection", next.status === 200 && carried("d2m_after_unique")[0] !== failedOn && await rowsOf("after_unique") === 1, show({ next, failedOn, on: carried("d2m_after_unique") }));
  relay.armed.add("d2cut_fail_cut");
  const cut = await get("/tx-cut?tag=fail_cut");
  const cutOn = heldAfter("d2m_fail_cut");
  await waitFor(async () => await count("select count(*)::int as n from pg_stat_activity where query like '%fail_cut%' and pid <> pg_backend_pid() and state <> 'idle'") === 0, "the cut transaction's backend ends");
  const after = await get("/write?tag=after_cut");
  check("a transaction cut in the middle is 503 connector postgres, not sent again, and leaves no row", cut.body.status === 503 && cut.body.connector === "postgres" && carried("d2m_fail_cut").length === 1 && await count("select count(*)::int as n from d2_rows where tag like 'fail_cut%'") === 0, show(cut));
  check("after a cut transaction the next request runs on a new connection", after.status === 200 && carried("d2m_after_cut")[0] !== cutOn && await rowsOf("after_cut") === 1, show({ after, cutOn, on: carried("d2m_after_cut") }));
  // 時間切れの読み(この試験だけ短い上限の env)。接続を捨て、次の読みは新しい接続で通る
  const timed = postgresPool("DATABASE_URL");
  const slowEnv = { DATABASE_URL: viaRelay, DATABASE_READ_TIMEOUT_MS: "300" };
  await admin.query("update d2_slow set n = 2000000000");
  const timeout = await quiet(() => timed(slowEnv).query("select count(*)::int as v from generate_series(1, (select n from d2_slow)) /* d2m_timeout */", [], "d2/timeout").then((value) => ({ value }), (error) => ({ error })));
  await admin.query("update d2_slow set n = 1");
  await admin.query("select pg_terminate_backend(pid) from pg_stat_activity where query like '%d2m_timeout%' and pid <> pg_backend_pid()");
  const tries = carried("d2m_timeout");
  const again = await timed(slowEnv).query("select 5 as v /* d2m_after_timeout */", [], "d2/after-timeout");
  check("a timed-out read is 503 connector postgres; each try had its own connection", timeout.error?.status === 503 && timeout.error.connector === "postgres" && timeout.error.name === "TimeoutError" && tries.length === 2 && tries[0] !== tries[1], show({ status: timeout.error?.status, name: timeout.error?.name, tries }));
  check("after a timed-out read the next read runs on a new connection", isDeepStrictEqual(again, [{ v: 5 }]) && !tries.includes(carried("d2m_after_timeout")[0]), show({ again, on: carried("d2m_after_timeout") }));
}

// ── 4. 同じ口で動く入口 ────────────────────────────────────────────────────────────────
{
  const outbox = await get("/outbox?tag=ob1");
  check("t.after: the sweep after a write ran on the carried connection before the handler returned", outbox.status === 200 && await count("select count(*)::int as n from d2_after where tag = 'after'") === 1, show(outbox));
  const sqs = await quiet(() => handler({ Records: [{ eventSource: "aws:sqs", messageId: "m1", body: JSON.stringify({ id: "q1" }), attributes: { ApproximateReceiveCount: "1" } }] }, {}));
  check("SQS: delivered with the carried connection and acked", isDeepStrictEqual(sqs, { batchItemFailures: [] }) && await count("select count(*)::int as n from d2_after where tag = 'queue:q1'") === 1, show(sqs));
  const cron = await quiet(() => handler({ yumemi: "cron", cron: "* * * * *", at: "2026-12-20T00:00:00Z" }, {}));
  check("Scheduler: the job and the socket sweep (sockets) ran", cron === undefined && await count("select count(*)::int as n from d2_after where tag = 'cron:* * * * *'") === 1, show({ cron, logs: logs.slice(-3) }));
  const socket = await quiet(() => handler({ requestContext: { connectionId: "c1", eventType: "DISCONNECT" } }, {}));
  check("WebSocket $disconnect: the row is dropped through sockets", isDeepStrictEqual(socket, { statusCode: 200 }) && await count("select count(*)::int as n from d2_sockets where id = 'c1'") === 0, show(socket));
  const limited = await get("/limit?tag=k1");
  check("count (limit): counted in Postgres through the carried connection", limited.status === 200 && limited.body.within === true && await count("select n from d2_counter where key = 'k1'") === 1, show(limited));
  const healthy = await get("/_yumemi/health");
  check("health answers db ok", healthy.status === 200 && healthy.body.db === "ok", show(healthy));
  const parallel = await get("/parallel?tag=par");
  check("parallel reads in one invocation each answer their own row", parallel.status === 200 && parallel.body.every((rows, i) => isDeepStrictEqual(rows, [{ i }])), show(parallel));
  check("parallel reads wait for the one connection instead of opening more", isDeepStrictEqual(seenDuringParallel, [{ open: 1, idle: 0, waiting: 7 }]) && new Set(carried("d2m_par")).size === 1, show({ seenDuringParallel, on: carried("d2m_par") }));
  check("after all of it, the source still keeps one connection", isDeepStrictEqual(sizeNow(), [{ open: 1, idle: 1, waiting: 0 }]), show(sizeNow()));
}

// ── 5. プールの下 ────────────────────────────────────────────────────────────────────
check("no named prepared statement was sent (every Parse is unnamed)", relay.named.length === 0, show(relay.named.slice(0, 5)));
check("the only simple-protocol statement besides BEGIN/COMMIT is the SELECT 1 check; no SET, PREPARE, LISTEN or session lock", relay.simple.every((text) => /^(\/\* yumemi: random\(\) \*\/ )?(BEGIN|COMMIT)$|^SELECT 1$/.test(text)) && relay.simple.includes("SELECT 1"), show([...new Set(relay.simple)].slice(0, 8)));

// ── 6. handler が持ち越した接続のせいで返れなくならない(子の node が自分で終わる)──────────────────
{
  const childScript = path.join(work, "child.mjs");
  fs.writeFileSync(childScript, `
import { postgresPool } from ${JSON.stringify(pathToFileURL(path.join(root, "src/yumemi/server/postgres.mjs")).href)};
import { lambda, lambdaApp } from ${JSON.stringify(pathToFileURL(path.join(root, "src/yumemi/server/target/lambda.mjs")).href)};
import { Writable } from "node:stream";
const database = postgresPool("DATABASE_URL");
const app = lambdaApp({ database, observe: () => {}, system: null, health: null,
  dispatch: async ({ db }) => new Response(JSON.stringify(await db.query("insert into d2_after(tag) values ('child') returning tag", [], "d2/child"))),
  sweep: async () => {}, consume: async () => {}, scheduled: async () => [] });
const env = { DATABASE_URL: process.argv[2], YUMEMI_ORIGIN_SECRET: "origin" };
const event = { version: "2.0", rawPath: "/", rawQueryString: "", requestContext: { http: { method: "POST", path: "/" } }, headers: { "x-yumemi-origin-secret": "origin", "x-forwarded-host": "app.test" } };
// streamify の殻(Lambda の Node の awslambda の写し:本文を集めて返す)
const chunks = [];
const awslambda = {
  streamifyResponse: (fn) => async (event) => { const out = new Writable({ write(chunk, _e, done) { chunks.push(Buffer.from(chunk)); done(); } }); await fn(event, out, {}); return Buffer.concat(chunks).toString("utf8"); },
  HttpResponseStream: { from: (stream) => stream },
};
const plain = lambda(app, { env, secrets: [], awslambda: null });
const streamed = lambda(app, { env, secrets: [], awslambda });
const a = await plain(event, {});
const b = await streamed(event, {});
console.log(JSON.stringify({ plain: a.statusCode, body: a.body, streamed: b }));
`);
  const child = spawn(process.execPath, [childScript, viaRelay], { stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  // 子が自分で終わるのを待つ。上限は落とすためだけ(終わらなければ止めて NG)
  const exit = await new Promise((resolve) => {
    const guard = setTimeout(() => { try { process.kill(child.pid, "SIGKILL"); } catch {} resolve("hung"); }, 60000);
    child.on("exit", (code) => { clearTimeout(guard); resolve(code); });
  });
  let parsed = null; try { parsed = JSON.parse(out.trim().split("\n").at(-1)); } catch {}
  check("both handlers (plain and streamify) answer with the carried connection", parsed?.plain === 200 && parsed.body === '[{"tag":"child"}]' && parsed.streamed === '[{"tag":"child"}]', out.slice(-800));
  check("the process ends on its own with the idle connection still held (it does not keep the event loop alive)", exit === 0, show({ exit, out: out.slice(-400) }));
}

// ── 7. 束 ─────────────────────────────────────────────────────────────────────────
{
  const esbuild = await load("node_modules/esbuild/lib/main.js");
  const out = path.join(work, "bundle");
  // 殻と同じく、gleam の build の木(framework の .mjs と、それが import する gleam の module)から束ねる
  const framework = path.join(root, "build/dev/javascript/yumemi/yumemi/server");
  fs.mkdirSync(out, { recursive: true });
  const shellLike = (database) => `import { lambda, lambdaApp } from ${JSON.stringify(path.join(framework, "target/lambda.mjs"))};
import { health } from ${JSON.stringify(path.join(framework, "health.mjs"))};
import { takeCount } from ${JSON.stringify(path.join(framework, "counter.mjs"))};
import { purgeIdempotency, takeLease, sweepLeases } from ${JSON.stringify(path.join(framework, "cron.mjs"))};
${database}
export const handler = lambda(lambdaApp({ database, health, takeCount, purgeIdempotency, takeLease, sweepLeases }), {});
`;
  fs.writeFileSync(path.join(out, "postgres.mjs"), shellLike(`import { postgresPool } from ${JSON.stringify(path.join(framework, "postgres.mjs"))};\nconst database = postgresPool("DATABASE_URL");`));
  fs.writeFileSync(path.join(out, "neon.mjs"), shellLike(`import { database } from ${JSON.stringify(path.join(framework, "driver.mjs"))};`));
  const bundle = (entry) => esbuild.build({ entryPoints: [path.join(out, entry)], bundle: true, format: "esm", platform: "node", outfile: path.join(out, entry + ".out.mjs"), logLevel: "silent", metafile: true, external: ["@neondatabase/serverless"] });
  const postgresInputs = Object.keys((await bundle("postgres.mjs")).metafile.inputs);
  check("bundle (Lambda, Postgres): pg is in; @neondatabase, driver.mjs and pg-cloudflare's Workers socket are not", postgresInputs.some((p) => p.includes("node_modules/pg/lib/")) && !postgresInputs.some((p) => p.includes("@neondatabase") || p.endsWith("server/driver.mjs") || p.includes("pg-cloudflare/dist/index.js") || p.includes("pg-cloudflare/esm")), show(postgresInputs.filter((p) => /neon|driver|pg-cloudflare/.test(p))));
  const neonBuilt = await bundle("neon.mjs");
  const neonInputs = Object.keys(neonBuilt.metafile.inputs);
  const neonImports = Object.values(neonBuilt.metafile.outputs).flatMap((output) => output.imports.map((item) => item.path));
  check("bundle (Lambda, no declaration): no pg and no postgres.mjs; it needs @neondatabase/serverless as before", !neonInputs.some((p) => p.includes("node_modules/pg") || p.endsWith("server/postgres.mjs")) && neonImports.includes("@neondatabase/serverless"), show({ inputs: neonInputs.filter((p) => /pg|postgres/.test(p)), imports: neonImports }));
}

await admin.end();
relayServer.close();
process.kill(server.pid, "SIGINT");
await new Promise((resolve) => server.on("exit", resolve));
console.log(lines.join("\n"));
process.exit(0);
