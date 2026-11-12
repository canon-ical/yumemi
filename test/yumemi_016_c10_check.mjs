// yumemi-016-c10 ── アプリの間の呼びの nonce・service binding だけを呼ぶ止め・`conflict` が続く受けの log の check。
// `yumemi_016_c10_test.gleam` が子の node で回し、1 行 1 件の ok / NG を読む。framework の module は gleam build の写し
// (`build/dev/javascript/yumemi/yumemi/server/*.mjs`)を直に import する(DB と Queue は偽)。
//
// 1. 署名の v2:nonce の header、呼ぶ先の host(r2)、v1 の字・nonce の無い要求の断り
// 2. やり直しの断り:`systemHttp` が nonce の表(偽の `run`、主キーと掃除の境を真似る)で 2 回目を 401 `replay` にする。
//    窓の外の掃除の境、表に届かないときの 503、署名の合わない要求は表に触れない。Workers の `handlers` と Lambda の
//    `lambdaApp` の殻を通しても同じ。同じ鍵・同じ nonce の要求を別の host の受けへ流すと 401 `mismatch`(r2、ゲート 2 の P1-1)
// 3. 呼ぶ側の binding:`fetch` を持たない object(workerd 2026-09-15 で確かめたのは R2・KV・DO の namespace、results。Secret Store の
//    形は偽の object だけ)は使わず `<SYSTEM>_URL` へ、無ければ投げ。`fetch` を持つ service binding だけ RPC
// 4. `conflict` が続く受け:Workers の Queue の `attempts`・SQS の `ApproximateReceiveCount` が 3 以上で
//    `outbox.conflict_repeated` の 1 行、retry のまま done にしない
import path from "node:path";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const load = (file) => import(pathToFileURL(path.join(gleamBuild, file)).href);

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers")
      return { url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {constructor(ctx,env){this.ctx=ctx;this.env=env;}}", shortCircuit: true };
    return next(specifier, context);
  },
});

const logs = [];
console.error = (line) => logs.push(String(line));
console.log = (line) => logs.push(String(line));
const lines = (kind) => logs.filter((line) => line.includes(`"yumemi":"${kind}"`)).map((line) => JSON.parse(line));

const system = await load("server/system.mjs");
const { target, envOf } = await load("server/target.mjs");
const KEY = "k".repeat(32) + "-system-key";
const PATH = "/api/_yumemi/system/crm_read/digest";
const HOST = "crm.example.com";
const encoder = new TextEncoder();
const hex = (bytes) => [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, "0")).join("");
const hmac = async (key, text) => hex(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), encoder.encode(text)));
const sha = async (text) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));

// ── 1. 署名の v2 ─────────────────────────────────────────────────────────────────
{
  const body = JSON.stringify([{ slug: "a" }]);
  const bytes = encoder.encode(body);
  const now = Date.parse("2026-11-13T03:00:00.000Z");
  const a = await system.sign(KEY, HOST, PATH, body, now);
  const b = await system.sign(KEY, HOST, PATH, body, now);
  check("v2:sign は x-yumemi-system-nonce(32 字の hex)と v2=<64 字の hex> を付け、同じ要求でも nonce と署名が毎回違う", /^[0-9a-f]{32}$/.test(a["x-yumemi-system-nonce"]) && /^v2=[0-9a-f]{64}$/.test(a["x-yumemi-system-signature"]) && a["x-yumemi-system-nonce"] !== b["x-yumemi-system-nonce"] && a["x-yumemi-system-signature"] !== b["x-yumemi-system-signature"], [a, b]);
  const fixed = "0123456789abcdef0123456789abcdef";
  const text = await system.canonical(1794538800, fixed, HOST, PATH, body);
  check("v2:署名する字は yumemi-system-v2・時刻・nonce・POST・host・path・本文の sha256 の 7 行", text === ["yumemi-system-v2", "1794538800", fixed, "POST", HOST, PATH, await sha(body)].join("\n"), text);
  check("v2:host は URL の host(小文字、https の 443・http の 80 を外す、ほかの port は残す)、canonical も小文字にする", system.hostOf("https://CRM.Example.COM:443" + PATH) === HOST && system.hostOf("http://crm.example.com:80/") === HOST && system.hostOf("https://crm.example.com:8443/") === HOST + ":8443" && (await system.canonical(1794538800, fixed, "CRM.Example.com", PATH, body)) === text);
  const v = (headers, opts = {}) => system.verify({ keys: [KEY], host: HOST, path: PATH, headers: new Headers(headers), bytes, now, ...opts });
  const ok = await v(a);
  check("v2:合う要求は {ok, time(秒), nonce} を返す", ok.ok === true && ok.time === Math.floor(now / 1000) && ok.nonce === a["x-yumemi-system-nonce"], ok);
  const time = String(Math.floor(now / 1000));
  const v1 = { "x-yumemi-system-time": time, "x-yumemi-system-signature": "v1=" + await hmac(KEY, ["yumemi-system-v1", time, "POST", PATH, await sha(body)].join("\n")) };
  const v1WithNonce = { ...v1, "x-yumemi-system-nonce": fixed };
  check("v2:C9 の v1 の署名は(nonce を足しても)受けない(unsigned)", (await v(v1)).reason === "unsigned" && (await v(v1WithNonce)).reason === "unsigned");
  const noNonce = { ...a };
  delete noNonce["x-yumemi-system-nonce"];
  const swapped = { ...a, "x-yumemi-system-nonce": fixed };
  const upper = { ...a, "x-yumemi-system-nonce": a["x-yumemi-system-nonce"].toUpperCase() };
  check("v2:別の host の受けへ持っていくと mismatch(staging・port の違い・host の無い受けも)", (await v(a, { host: "staging." + HOST })).reason === "mismatch" && (await v(a, { host: HOST + ":8443" })).reason === "mismatch" && (await v(a, { host: "" })).reason === "mismatch" && (await v(a, { host: undefined })).reason === "mismatch");
  check("v2:nonce の無い・形の違う要求は unsigned、nonce を差し替えると mismatch(nonce は署名に入る)", (await v(noNonce)).reason === "unsigned" && (await v(upper)).reason === "unsigned" && (await v(swapped)).reason === "mismatch");
}

// ── 2. やり直しの断り ──────────────────────────────────────────────────────────────
// 偽の nonce の表:主キー(同じ nonce は 0 行)と、同じ文の掃除(時刻が $3 より前の行を消す)を真似る
const table = { rows: new Map(), runs: [], down: false, dbs: [] };
const run = async (db, name, params) => {
  table.runs.push([name, params]);
  if (table.down) throw Object.assign(new Error("db is down"), { code: "08006" });
  if (name !== "framework/system_nonce_take") return [];
  for (const [nonce, at] of table.rows) if (at < params[2]) table.rows.delete(nonce);
  if (table.rows.has(params[0])) return [];
  table.rows.set(params[0], params[1]);
  return [{ "?column?": 1 }];
};
const database = (env, observe) => { table.dbs.push(env); return { env }; };
const calls = [];
const systems = { crm_read: () => ({ async digest(input) { calls.push(input); return { title: "T-" + input.slug }; } }) };
const T0 = Date.parse("2026-11-13T03:00:00.000Z");
let clock = T0;
const http = system.systemHttp({ prefixes: ["/api"], systems, database, observe: null, run, now: () => clock });
const env = { DATABASE_URL: "postgres://fake", CRM_READ_SYSTEM_KEY: KEY };
const t = target({ after: null, async secret(name) { return typeof env[name] === "string" ? env[name] : null; }, vars: () => undefined, outbox: null, async limit() { return true; }, signal: null, app: null, assets: null }, env);
const request = (headers, body, host = HOST) => new Request("https://" + host + PATH, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
const signedAt = async (at, slug = "a") => { const body = JSON.stringify([{ slug }]); return { headers: await system.sign(KEY, HOST, PATH, body, at), body }; };
{
  logs.length = 0;
  const first = await signedAt(clock);
  const r1 = await http(request(first.headers, first.body), t);
  const r2 = await http(request(first.headers, first.body), t);
  const refused = lines("system.refused");
  check("やり直し:同じ要求の 2 回目は本文の無い 401、口は 1 回だけ走る", r1.status === 200 && (await r1.text()) === JSON.stringify({ title: "T-a" }) && r2.status === 401 && (await r2.text()) === "" && calls.length === 1, [r1.status, r2.status, calls.length]);
  check("やり直し:断りは {yumemi: system.refused, system, method, reason: replay} の 1 行(nonce・署名の字は出さない)", refused.length === 1 && Object.keys(refused[0]).join() === "yumemi,system,method,reason" && refused[0].reason === "replay" && refused[0].system === "crm_read" && refused[0].method === "digest" && !logs.some((l) => l.includes(first.headers["x-yumemi-system-nonce"]) || l.includes("v2=")), refused);
  const take = table.runs.find(([name]) => name === "framework/system_nonce_take");
  check("やり直し:表に入れるのは [nonce, 署名の時刻, 掃除の境 = 今 − 600 秒](ISO の字)、db は Target の env で開く", JSON.stringify(take?.[1]) === JSON.stringify([first.headers["x-yumemi-system-nonce"], new Date(Math.floor(T0 / 1000) * 1000).toISOString(), new Date(T0 - 600_000).toISOString()]) && system.nonceKeepSeconds === 600 && table.dbs[0] === t[envOf], take);
  const again = await signedAt(clock);
  const r3 = await http(request(again.headers, again.body), t);
  check("やり直し:同じ本文でも nonce の違う要求(呼ぶ側の正しい 2 回目)は通る", r3.status === 200 && calls.length === 2, r3.status);
  // 署名の合わない・古い要求は表に触れない(鍵を持たない人が表を埋められない)
  const runs = table.runs.length;
  const bad = await http(request({ ...again.headers, "x-yumemi-system-signature": "v2=" + "0".repeat(64) }, again.body), t);
  const unsigned = await http(request({}, again.body), t);
  const stale = await signedAt(clock - 301_000);
  const r4 = await http(request(stale.headers, stale.body), t);
  check("やり直し:署名の合わない・無い・古い要求は 401 で、nonce の表に触れない", [bad, unsigned, r4].every((r) => r.status === 401) && table.runs.length === runs, [bad.status, unsigned.status, r4.status, table.runs.length - runs]);
  // 窓の外の掃除:4 分後の要求では 1 回目の行は残り、11 分後の要求で消える
  clock = T0 + 240_000;
  const later = await signedAt(clock);
  await http(request(later.headers, later.body), t);
  const kept = table.rows.has(first.headers["x-yumemi-system-nonce"]);
  const replayedLate = await http(request(first.headers, first.body), t);
  clock = T0 + 660_000;
  const sweeper = await signedAt(clock);
  await http(request(sweeper.headers, sweeper.body), t);
  const swept = !table.rows.has(first.headers["x-yumemi-system-nonce"]) && !table.rows.has(again.headers["x-yumemi-system-nonce"]) && table.rows.has(later.headers["x-yumemi-system-nonce"]);
  check("掃除:4 分後は 1 回目の行が残り(その間のやり直しは 401)、11 分後の要求の同じ文で 10 分より前の行が消える(4 分後の行は残る)", kept && replayedLate.status === 401 && swept, { kept, replayed: replayedLate.status, rows: [...table.rows.values()] });
  const replayedAfter = await http(request(first.headers, first.body), t);
  check("掃除:行が消えた後の 1 回目の要求の流し直しは、時刻の窓(300 秒)で先に断る(stale、表に触れない)", replayedAfter.status === 401 && lines("system.refused").at(-1)?.reason === "stale");
  // 表に届かない:503 と system.failed の 1 行、口は走らない
  logs.length = 0;
  table.down = true;
  const before = calls.length;
  const downReq = await signedAt(clock);
  const r5 = await http(request(downReq.headers, downReq.body), t);
  table.down = false;
  const failed = lines("system.failed");
  check("表に届かない:503 {code: unavailable} と {yumemi: system.failed, system, method, name, code} の 1 行、口は走らない", r5.status === 503 && (await r5.text()) === JSON.stringify({ code: "unavailable" }) && calls.length === before && failed.length === 1 && failed[0].code === "08006" && failed[0].system === "crm_read" && !logs.some((l) => l.includes(downReq.headers["x-yumemi-system-nonce"])), { status: r5.status, failed });
  // 別の host の受け(同じ鍵、nonce の表は受けの DB ごと):staging は production 宛ての要求を、production が受けた後でも前でも
  // mismatch で断り、表に触れない。宛てた host の受けは通る
  logs.length = 0;
  const STAGING = "staging." + HOST;
  const prod = await signedAt(clock, "p");
  const p1 = await http(request(prod.headers, prod.body), t);
  const runs2 = table.runs.length;
  const s1 = await http(request(prod.headers, prod.body, STAGING), t);
  const early = await signedAt(clock, "q");
  const s2 = await http(request(early.headers, early.body, STAGING), t);
  const touched = table.runs.length - runs2;
  const p2 = await http(request(early.headers, early.body), t);
  const reasons = lines("system.refused").map((l) => l.reason);
  check("host:同じ鍵・同じ nonce の要求を別の host の受けへ流すと本文の無い 401(reason mismatch、表に触れない)、宛てた host の受けは通る", p1.status === 200 && s1.status === 401 && s2.status === 401 && touched === 0 && p2.status === 200 && JSON.stringify(reasons) === JSON.stringify(["mismatch", "mismatch"]), { p1: p1.status, s1: s1.status, s2: s2.status, p2: p2.status, touched, reasons });
  check("systemHttp:database・run を渡さなければ組む時に投げる(nonce の表を引けない殻を作らない)", (() => { try { system.systemHttp({ prefixes: ["/api"], systems }); return false; } catch { return true; } })());
}
// 殻を通す:Workers の handlers と Lambda の lambdaApp
{
  clock = Date.now();
  const live = system.systemHttp({ prefixes: ["/api"], systems, database, observe: null, run });
  const { handlers } = await load("server/worker.mjs");
  const worker = handlers({ dispatch: async () => new Response("dispatched"), database, observe: null, sweep: async () => 0, consume: async () => {}, health: null, system: live });
  const w = await signedAt(Date.now(), "w");
  const execution = { waitUntil() {} };
  const w1 = await worker.fetch(request(w.headers, w.body), env, execution);
  const w2 = await worker.fetch(request(w.headers, w.body), env, execution);
  const wOther = await signedAt(Date.now(), "w2");
  const w3 = await worker.fetch(request(wOther.headers, wOther.body, "staging." + HOST), env, execution);
  check("Workers の殻:同じ要求の 2 回目は 401(1 回目は 200)、別の Host の受けへ流すと 401", w1.status === 200 && w2.status === 401 && w3.status === 401, [w1.status, w2.status, w3.status]);
  const { lambdaApp } = await load("server/target/lambda.mjs");
  const app = lambdaApp({ dispatch: async () => new Response("dispatched"), database, observe: null, sweep: async () => 0, consume: async () => {}, health: null, scheduled: null, system: live });
  const l = await signedAt(Date.now(), "l");
  const l1 = await app.fetch(request(l.headers, l.body), t);
  const l2 = await app.fetch(request(l.headers, l.body), t);
  check("Lambda の殻:同じ要求の 2 回目は 401(1 回目は 200)", l1.status === 200 && l2.status === 401, [l1.status, l2.status]);
}

// ── 3. 呼ぶ側の binding ────────────────────────────────────────────────────────────
{
  // workerd 2026-09-15 の binding の形(`build/c10-workerd-bindings.txt`):fetch を持たず get を持つ
  const shapes = {
    r2: () => ({ head() {}, get: track(), put() {}, list() {}, delete() {}, createMultipartUpload() {} }),
    kv: () => ({ get: track(), getWithMetadata() {}, put() {}, list() {}, delete() {} }),
    durable_object: () => ({ get: track(), idFromName() {}, idFromString() {}, newUniqueId() {}, jurisdiction() {} }),
    secret_store: () => ({ get: track() }),
  };
  let touched = 0;
  function track() { return async () => { touched++; return { title: "from-binding" }; }; }
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push({ url, init }); return new Response(JSON.stringify({ title: "from-http" }), { status: 200 }); };
  const call = system.systemCall("files", "get", { fetchImpl });
  const x = (binding, url) => ({ env: { FILES: binding }, vars: (name) => (name === "FILES_URL" ? url : undefined), async secret(name) { return name === "FILES_SYSTEM_KEY" ? KEY : null; } });
  const viaUrl = {};
  for (const [kind, make] of Object.entries(shapes)) viaUrl[kind] = await call({ key: "k" }, x(make(), "https://files.example.com/api"));
  check("binding:R2・KV・DO の namespace・Secret Store の形(fetch を持たない)は使わず、FILES_URL へ署名付きの POST", Object.values(viaUrl).every((v) => v?.title === "from-http") && touched === 0 && sent.length === 4 && sent.every((s) => s.url === "https://files.example.com/api/_yumemi/system/files/get" && /^v2=/.test(s.init.headers["x-yumemi-system-signature"])), { viaUrl, touched, sent: sent.length });
  const sentVerify = (host) => system.verify({ keys: [KEY], host, path: "/api/_yumemi/system/files/get", headers: new Headers(sent[0].init.headers), bytes: encoder.encode(sent[0].init.body) });
  check("SystemCall:署名に送る先の URL の host(FILES_URL の host)を入れる", (await sentVerify("files.example.com")).ok === true && (await sentVerify("staging.files.example.com")).reason === "mismatch");
  const thrown = {};
  for (const [kind, make] of Object.entries(shapes)) thrown[kind] = await call({ key: "k" }, x(make(), undefined)).then(() => null, (e) => e.message);
  check("binding:FILES_URL が無ければ投げ(binding の get の返りを業務の結果にしない)", Object.values(thrown).every((m) => m === "system is unreachable: FILES_URL is missing") && touched === 0 && sent.length === 4, thrown);
  const fetcher = { async fetch() { throw new Error("fetch is not used"); }, async get(value) { return { title: "rpc-" + value.key }; } };
  const rpc = await call({ key: "k" }, x(fetcher, "https://files.example.com/api"));
  check("binding:fetch を関数で持つ object(service binding の Fetcher)だけ RPC で呼び、HTTP は使わない", rpc?.title === "rpc-k" && sent.length === 4, rpc);
  const fetchNotFunction = await call({ key: "k" }, x({ fetch: "nope", get: track() }, "https://files.example.com/api"));
  check("binding:fetch が関数でない object も binding に取らない", fetchNotFunction?.title === "from-http" && touched === 0 && sent.length === 5, fetchNotFunction);
}

// ── 4. conflict が続く受け ────────────────────────────────────────────────────────
{
  const { outbox, conflictRepeated, conflictRepeatedFrom } = await load("server/outbox.mjs");
  const { handlers } = await load("server/worker.mjs");
  const { lambda, lambdaApp } = await load("server/target/lambda.mjs");
  const rows = new Map(["conflict", "down", "closed"].map((id) => [`row-${id}`, { id: `row-${id}`, kind: "flag", payload: { id, secret: "payload-value" }, done: false }]));
  const db = {};
  class Args { constructor(id) { this.id = id; } }
  const runtime = {
    async run(_db, name, params) {
      if (name === "framework/outbox_get") { const row = rows.get(params[0]); return row && !row.done ? [row] : []; }
      if (name === "framework/outbox_done") { const row = rows.get(params[0]); if (row) row.done = true; }
      return [];
    },
    async invoke(state) {
      if (state.args.id === "conflict") throw Object.assign(new Error("conflict"), { code: "P0001" });
      if (state.args.id === "closed") throw Object.assign(new Error("closed"), { code: "P0001" });
      throw Object.assign(new Error("db is down"), { code: "08006" });
    },
    step: { Fail: class {} },
  };
  const { sweep, consume } = outbox({ kinds: ["flag"], ids: { flag: { id: "flag_id" } }, consumers: {}, registry: { byName: { flag: { name: "flag", module: { Args } } } }, codec: { parse: (_s, v) => v }, runtime });
  const worker = handlers({ dispatch: null, database: () => db, observe: null, sweep, consume });
  const queue = async (messages) => {
    const result = [];
    await worker.queue({ messages: messages.map(([id, attempts]) => ({ body: { id: `row-${id}` }, attempts, ack() { result.push([id, attempts, "ack"]); }, retry() { result.push([id, attempts, "retry"]); } })) }, { DATABASE_URL: "x" }, { waitUntil() {} });
    return result;
  };
  logs.length = 0;
  const settled = await queue([["conflict", 1], ["conflict", 2], ["conflict", 3], ["conflict", 7]]);
  const repeated = lines("outbox.conflict_repeated");
  check("Queue(Workers):conflict は attempts に依らず retry、行は done にならない", settled.every(([, , r]) => r === "retry") && rows.get("row-conflict").done === false && lines("outbox.failed").length === 0, settled);
  check("Queue(Workers):attempts が 3 以上の conflict だけ {yumemi: outbox.conflict_repeated, kind, id, attempts} の 1 行(値は出さない)", conflictRepeatedFrom === 3 && JSON.stringify(repeated) === JSON.stringify([{ yumemi: "outbox.conflict_repeated", kind: "flag", id: "row-conflict", attempts: 3 }, { yumemi: "outbox.conflict_repeated", kind: "flag", id: "row-conflict", attempts: 7 }]) && !logs.some((l) => l.includes("payload-value")), repeated);
  logs.length = 0;
  const others = await queue([["down", 9], ["closed", 9]]);
  check("Queue(Workers):DB の失敗(retry)と業務の P0001(ack・done)は attempts が多くても conflict_repeated を出さない", JSON.stringify(others) === JSON.stringify([["down", 9, "retry"], ["closed", 9, "ack"]]) && rows.get("row-closed").done === true && lines("outbox.conflict_repeated").length === 0 && lines("outbox.failed").length === 1, { others, logs });
  check("conflictRepeated:outbox の受けの外の error・attempts の無い受けは 1 行も出さない", conflictRepeated(Object.assign(new Error("conflict"), { code: "P0001" }), 9) === false && conflictRepeated(null, 9) === false && lines("outbox.conflict_repeated").length === 0);
  // SQS:ApproximateReceiveCount(字)を数に。lambda の handler(Function URL の外の event)を通す
  const app = lambdaApp({ dispatch: null, database: () => db, observe: null, sweep, consume, health: null, scheduled: null });
  const handler = lambda(app, { env: { DATABASE_URL: "x" }, awslambda: null, log: (line) => logs.push(line) });
  const record = (messageId, id, count) => ({ eventSource: "aws:sqs", messageId, body: JSON.stringify({ id: `row-${id}` }), ...(count === undefined ? {} : { attributes: { ApproximateReceiveCount: count } }) });
  logs.length = 0;
  const result = await handler({ Records: [record("m1", "conflict", "2"), record("m2", "conflict", "5"), record("m3", "conflict", undefined)] }, {});
  const sqsLines = lines("outbox.conflict_repeated");
  check("SQS:conflict は全部 batchItemFailures、ApproximateReceiveCount 5 の 1 件だけ attempts: 5(数)の 1 行、数の無い record は出さない", JSON.stringify(result) === JSON.stringify({ batchItemFailures: [{ itemIdentifier: "m1" }, { itemIdentifier: "m2" }, { itemIdentifier: "m3" }] }) && JSON.stringify(sqsLines) === JSON.stringify([{ yumemi: "outbox.conflict_repeated", kind: "flag", id: "row-conflict", attempts: 5 }]) && rows.get("row-conflict").done === false, { result, sqsLines });
}

process.stdout.write(out.join("\n") + "\n");
