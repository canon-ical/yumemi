// yumemi-016-c7(0.16.0 C7)── 合図の Lambda の実装(API Gateway の WebSocket・表 `framework.live_socket`・期限の sweep)。
// `yumemi_016_c7_test_ffi.mjs` が `node test/yumemi_016_c7_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。AWS にも DB にも
// 触らない(偽の `@connections` と、表を module の中の Map に持つ偽の DB)。入口(`http.mjs` の検査)・runtime・Lambda の殻
// (`lambda`・`lambdaApp`)・`live.mjs`・`live_socket.mjs` は framework の本物。合否は回数・順・状態で縛り、時刻を待たない
// (期限は殻に渡す時計 `now` を進めて見る)。
// `connect`:`$connect` は札(署名・期限・party・browser)と Origin と CloudFront の秘密の header を確かめた接続だけを表に入れる。
//   他人の札・期限切れ・偽の札・別の鍵の札・Origin の外れ・秘密の外れは開かず(403)、表は変わらない。Function URL の socket の
//   口は 426(socket を張れない)
// `publish`:書きの後の合図は宛先の行の接続にだけ `1` を POST(SigV4、service `execute-api`)。他の宛先には送らない。Gone の行は
//   消え、期限の過ぎた行には送らず DELETE で閉じて消す
// `sweep`:cron の起床ごとに期限の過ぎた行を閉じて消す(起床の仕事が空でも、仕事が落ちても)。DELETE の落ちは行を残して投げる
// `disconnect`:`$disconnect` で行が消える。`$default` は何もしない
// `none`:endpoint か表の口が無ければ signal は null で、札を出さない(Workers の binding が無いのと同じ)。`$connect` も開かない
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");
const { runtime } = await import("../build/dev/javascript/yumemi/yumemi/server/runtime.mjs");
const { lambda, lambdaApp } = await import("../build/dev/javascript/yumemi/yumemi/server/target/lambda.mjs");
const { sweepLimit } = await import("../build/dev/javascript/yumemi/yumemi/server/live_socket.mjs");
const step = await import("../build/dev/javascript/yumemi/yumemi/step.mjs");
const verb = await import("../build/dev/javascript/yumemi/yumemi/verb.mjs");

const KEY = "test-live-key-0123456789abcdef0123456789abcdef";
const HOST = "app.example";
const ORIGIN = "https://" + HOST;
const SECRET = "origin-secret-0123456789";
const ENDPOINT = "https://abc123.execute-api.ap-northeast-1.amazonaws.com/live";
const encoder = new TextEncoder();

// ── 偽の app(note の 2 件。n1 は party-a と party-c、n2 は party-a だけ。party-b はどちらも読めない)──

const notes = new Map([
  ["n1", { id: "n1", title: "t1", owners: ["party-a", "party-c"] }],
  ["n2", { id: "n2", title: "t2", owners: ["party-a"] }],
]);
const sessions = { sa: "party-a", sb: "party-b", sc: "party-c" };
// 表 `framework.live_socket`(connection_id → {to, party, exp})と、SQL の呼びの名の順
const sockets = new Map();
const statements = [];
function exec(key, params) {
  statements.push(key);
  switch (key) {
    case "note/root": {
      const note = notes.get(params[0]);
      return note && note.owners.includes(params[1]) ? [{ id: note.id, title: note.title }] : [];
    }
    case "verb/edit_note": { const note = notes.get(params[0]); if (note) note.title = params[1]; return []; }
    case "framework/audit": return [];
    case "framework/live_socket_put": sockets.set(params[0], { to: params[1], party: params[2], exp: params[3] }); return [];
    case "framework/live_socket_to": return [...sockets].filter(([, row]) => row.to === params[0]).map(([id, row]) => ({ connection_id: id, exp: String(row.exp) }));
    case "framework/live_socket_drop": for (const id of params[0]) sockets.delete(id); return [];
    case "framework/live_socket_expired": return [...sockets].filter(([, row]) => row.exp <= params[0]).sort((a, b) => a[1].exp - b[1].exp).slice(0, params[1]).map(([id]) => ({ connection_id: id }));
  }
  throw new Error("unknown key " + key);
}
const database = () => ({
  async query(_text, params, key) { return exec(key, params); },
  async transaction(operations) { return operations.map((x) => exec(x.key, x.params)); },
});
const run = (db, name, params) => db.query("-- " + name, params, name);

const tagged = (tag) => ({ tag });
const c = {
  tag: (value) => value?.tag,
  encode: (value) => (value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value ?? null),
  parse: (_scalar, value) => value, text: (value) => value, checked: (value) => value, unwrap: (value) => value,
  time: { datetime: (value) => value }, party: { parse: (value) => value },
  scalar: {}, er: {}, toList: (x) => x,
};
class Root { constructor(at, seed) { this.at = at; this.seed = seed; } }
class ReadArgs { constructor(id) { this.id = id; } }
class EditArgs { constructor(id, title) { this.id = id; this.title = title; } }
const allow = [{ who: tagged("party"), at: tagged("any_phase"), owner: tagged("no_owner") }];
const service = (effect, Args, logic) => ({ effect: tagged(effect), service: { allow }, Args, logic, requires: [] });
const registry = [
  { name: "note_read", module: service("read", ReadArgs, (_a, _r, args) => step.done({ id: args.id })), root: { Root }, method: "GET", path: "/api/notes/:id", fields: ["id"], args: [["id", ["text"]]] },
  { name: "note_edit", module: service("write", EditArgs, (_a, _r, args) => step.apply(verb.staged((ctx) => ctx.stage("edit_note", { id: args.id, title: args.title })), () => step.done({ id: args.id }))), root: { Root }, method: "PUT", path: "/api/notes/:id", fields: ["id", "title"], args: [["id", ["text"]], ["title", ["text"]]] },
];
const live = { note_read: ["note", "id"], note_edit: ["note", "id"] };
const roots = { note_read: { sql: "note/root", params: ["arg:id", "party"], values: [] }, note_edit: { sql: "note/root", params: ["arg:id", "party"], values: [] } };
const rt = runtime({
  SQL: { "note/root": "-- root", "verb/edit_note": "-- edit", "framework/audit": "-- audit" }, c, roots, actors: {}, manualVerbs: { names: new Set() }, connectors: {}, connectorNames: {}, folds: {}, enqueues: {},
  boundaries: new Set(), relationDecoders: {}, phaseModules: {}, encoders: {}, carried: {}, reads: {}, subjects: [],
  verbs: { edit_note: { key: "verb/edit_note", params: [["f", "id", null], ["f", "title", null]] } }, drafts: {},
});
rt.resolveSession = async (_db, id) => (sessions[id] ? { id, party: sessions[id] } : null);
class Ok { constructor(value) { this[0] = value; } }
class Er { constructor(value) { this[0] = value; } }
const h = http({ c, registry, live, attached: [], Ok, Error: Er, hosts: { www: "WWW_HOST" }, runtime: rt, roles: {}, ports: {}, accepted: {},
  args: {}, hooks: {}, phaseGates: {}, apiKeyPattern: "yk_[a-z]+",
  browserCookie: { cookie: "yb", binding: "BROWSER_KEY", maxAgeDays: 30, declarations: [] },
  entryCredential: () => tagged("session") });
const entries = [{ name: "www", hosts: ["WwwHost"], prefix: "/api", admit: tagged("anyone"), subject: tagged("any_subject"), services: tagged("all") }];
async function dispatch(input) {
  let result = await h.host(input, entries);
  for (const stage of [h.route, h.origin, h.browser, h.admit, h.resolve, h.subject, h.decode, h.judge]) {
    if (result instanceof Er) return result[0];
    result = await stage(result[0]);
  }
  if (result instanceof Er) return result[0];
  return h.execute(result[0]);
}

// ── 偽の API Gateway の `@connections` ──
// 呼びを {method, id, body, service} で貯める。`goneIds` の接続は 410、`brokenDeletes` の接続の DELETE は 500
const calls = [];
const goneIds = new Set();
const brokenDeletes = new Set();
async function fakeFetch(input, init = {}) {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const match = /^\/live\/@connections\/(.+)$/.exec(url.pathname);
  if (url.host !== new URL(ENDPOINT).host || !match) return new Response("not found", { status: 404 });
  const id = decodeURIComponent(match[1]);
  const authorization = request.headers.get("authorization") ?? "";
  const body = request.method === "POST" ? await request.text() : null;
  calls.push({ method: request.method, id, body, service: /\/execute-api\/aws4_request/.test(authorization) });
  if (goneIds.has(id)) return new Response(JSON.stringify({ message: "Gone" }), { status: 410 });
  if (request.method === "DELETE" && brokenDeletes.has(id)) return new Response("boom", { status: 500 });
  return new Response(null, { status: 200 });
}

// 殻の時計(ms)。札の期限は http が実時間で作るので、時計を札の期限の後へ進めて「期限の過ぎた行」を作る
let clock = Date.now();
const env = (extra = {}) => ({ YUMEMI_LIVE_KEY: KEY, YUMEMI_ORIGIN_SECRET: SECRET, WWW_HOST: HOST, BROWSER_KEY: "test-browser-key-0123456789abcdef0123456789",
  YUMEMI_LIVE_ENDPOINT: ENDPOINT, AWS_REGION: "ap-northeast-1", AWS_ACCESS_KEY_ID: "AKIDEXAMPLE", AWS_SECRET_ACCESS_KEY: "secret-example", DATABASE_URL: "postgres://fake", ...extra });
// 生成の殻と同じ組み方(`lambdaApp` に部品、`lambda` に `sockets`)。`scheduled` は渡した関数
function handlerOf({ extra = {}, withSockets = true, scheduled = async () => [] } = {}) {
  const app = lambdaApp({ dispatch, database, observe: () => {}, sweep: async () => 0, consume: async () => {}, scheduled });
  return lambda(app, { env: env(extra), fetch: fakeFetch, now: () => clock, awslambda: null, log: () => {}, ...(withSockets ? { sockets: (e) => ({ db: database(e), run }) } : {}) });
}
const fnUrl = (method, path, { session, body, headers = {} } = {}) => ({
  version: "2.0", rawPath: path, rawQueryString: "", requestContext: { http: { method, path } },
  headers: { "x-yumemi-origin-secret": SECRET, "x-forwarded-host": HOST, origin: ORIGIN, "content-type": "application/json", ...(session ? { cookie: "session=" + session } : {}), ...headers },
  ...(body ? { body: JSON.stringify(body), isBase64Encoded: false } : {}),
});
const wsEvent = (eventType, connectionId, { token, session, headers, query } = {}) => ({
  requestContext: { eventType, connectionId, routeKey: { CONNECT: "$connect", DISCONNECT: "$disconnect", MESSAGE: "$default" }[eventType], domainName: "abc123.execute-api.ap-northeast-1.amazonaws.com", stage: "live" },
  headers: headers ?? { Origin: ORIGIN, "X-Yumemi-Origin-Secret": SECRET, "X-Forwarded-Host": HOST, ...(session ? { Cookie: "session=" + session } : {}) },
  ...(query ?? (token === undefined ? {} : { queryStringParameters: { token } })),
});
const tokenOf = async (handler, id, session) => (await handler(fnUrl("GET", "/api/notes/" + id, { session }), {})).headers?.["x-yumemi-live"] ?? null;
const decode = (token) => JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString());
async function forge(value, key = KEY) {
  const signer = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  return payload + "." + Buffer.from(await crypto.subtle.sign("HMAC", signer, encoder.encode("yumemi-live/1\n" + payload))).toString("base64url");
}
const reset = () => { sockets.clear(); calls.length = 0; goneIds.clear(); brokenDeletes.clear(); clock = Date.now(); };
const snapshot = () => JSON.stringify([...sockets].sort());
// log の行(console.error)を受ける
async function logged(fn) {
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(String(line));
  try { return { value: await fn(), lines }; } finally { console.error = original; }
}

// ── connect ──
async function connect() {
  reset();
  const handler = handlerOf();
  const token = await tokenOf(handler, "n1", "sa");
  const payload = token ? decode(token) : null;
  check("connect: a read on Lambda carries the live token (signal is present)", payload?.to === "note:n1" && payload?.party === "party-a", payload);
  const opened = await handler(wsEvent("CONNECT", "c-a", { token, session: "sa" }), {});
  const row = sockets.get("c-a");
  check("connect: the reader with its token opens (200) and gets one row (to, party, exp of the token)", opened?.statusCode === 200 && sockets.size === 1 && row?.to === "note:n1" && row?.party === "party-a" && row?.exp === payload.exp, [opened, [...sockets]]);
  const before = snapshot();
  const now = Math.floor(Date.now() / 1000);
  const refusals = [
    ["another party's token (party-b with party-a's token)", wsEvent("CONNECT", "x1", { token, session: "sb" }), "party"],
    ["party-a's token without a session", wsEvent("CONNECT", "x2", { token }), "party"],
    ["an expired token", wsEvent("CONNECT", "x3", { token: await forge({ to: "note:n2", party: "party-a", exp: now - 1 }), session: "sa" }), "expired"],
    ["a token signed with another key (to note:n2)", wsEvent("CONNECT", "x4", { token: await forge({ to: "note:n2", party: "party-a", exp: now + 600 }, "another-key-0123456789abcdef0123456789"), session: "sa" }), "signature"],
    ["a malformed token", wsEvent("CONNECT", "x5", { token: "not-a-token", session: "sa" }), "token"],
    ["no token", wsEvent("CONNECT", "x6", { session: "sa" }), "token"],
    ["a tampered payload (to swapped to note:n2)", wsEvent("CONNECT", "x7", { token: Buffer.from(JSON.stringify({ ...payload, to: "note:n2" })).toString("base64url") + "." + token.split(".")[1], session: "sa" }), "signature"],
    ["another Origin", wsEvent("CONNECT", "x8", { token, headers: { Origin: "https://evil.example", "X-Yumemi-Origin-Secret": SECRET, "X-Forwarded-Host": HOST, Cookie: "session=sa" } }), "origin"],
  ];
  for (const [label, event, reason] of refusals) {
    const { value, lines } = await logged(() => handler(event, {}));
    const refused = lines.map((line) => { try { return JSON.parse(line); } catch { return null; } }).find((line) => line?.yumemi === "live.refused");
    check("connect: " + label + " does not open (403, reason " + reason + ")", value?.statusCode === 403 && refused?.reason === reason && snapshot() === before, [value, refused, [...sockets]]);
  }
  const noSecret = await handler(wsEvent("CONNECT", "x9", { token, headers: { Origin: ORIGIN, "X-Forwarded-Host": HOST, Cookie: "session=sa" } }), {});
  const wrongSecret = await handler(wsEvent("CONNECT", "x10", { token, headers: { Origin: ORIGIN, "X-Yumemi-Origin-Secret": "wrong", "X-Forwarded-Host": HOST, Cookie: "session=sa" } }), {});
  check("connect: without the CloudFront secret header or with a wrong one it does not open (403)", noSecret?.statusCode === 403 && wrongSecret?.statusCode === 403 && snapshot() === before, [noSecret, wrongSecret]);
  const multi = await handler(wsEvent("CONNECT", "c-m", { session: "sa", query: { multiValueQueryStringParameters: { token: [token] } } }), {});
  check("connect: the token in multiValueQueryStringParameters opens too", multi?.statusCode === 200 && sockets.get("c-m")?.to === "note:n1", multi);
  sockets.delete("c-m");
  const { value: overUrl } = await logged(() => handler(fnUrl("GET", "/api/_yumemi/live?token=" + encodeURIComponent(token), { session: "sa", headers: { upgrade: "websocket" } }), {}));
  check("connect: the socket path over the Function URL answers 426 and adds no row", overUrl?.statusCode === 426 && snapshot() === before, [overUrl?.statusCode, [...sockets]]);
  check("connect: no @connections call while connecting", calls.length === 0, calls);
}

// ── publish ──
async function publish() {
  reset();
  const handler = handlerOf();
  const open = async (id, note, session) => (await handler(wsEvent("CONNECT", id, { token: await tokenOf(handler, note, session), session }), {}))?.statusCode;
  const opened = [await open("a1", "n1", "sa"), await open("c1", "n1", "sc"), await open("a2", "n2", "sa")];
  check("publish: three sockets open (two on note:n1, one on note:n2)", opened.join() === "200,200,200" && sockets.size === 3, opened);
  const written = await handler(fnUrl("PUT", "/api/notes/n1", { session: "sc", body: { title: "changed" } }), {});
  const posts = calls.filter((x) => x.method === "POST");
  check("publish: the write answers 200", written?.statusCode === 200, written);
  check("publish: the write sends 1 to each socket on note:n1 and nothing to note:n2", posts.map((x) => x.id).sort().join() === "a1,c1" && posts.every((x) => x.body === "1"), calls);
  check("publish: the POST is signed for execute-api (SigV4)", posts.length === 2 && posts.every((x) => x.service), calls);
  check("publish: the write's answer carries no token", written?.headers?.["x-yumemi-live"] === undefined, written?.headers);

  // Gone の行は消え、残りには届く
  calls.length = 0;
  goneIds.add("c1");
  await handler(fnUrl("PUT", "/api/notes/n1", { session: "sa", body: { title: "again" } }), {});
  check("publish: a Gone connection's row is dropped and the live one still gets 1", !sockets.has("c1") && sockets.has("a1") && calls.filter((x) => x.method === "POST").map((x) => x.id).sort().join() === "a1,c1" && calls.every((x) => x.method === "POST"), [calls, [...sockets.keys()]]);

  // 期限の過ぎた行:時計を札の期限の後へ。送らず DELETE で閉じて消す(期限の内の行には送る)
  calls.length = 0;
  sockets.set("late", { to: "note:n1", party: "party-c", exp: Math.floor(clock / 1000) + 60 });
  sockets.get("a1").exp = Math.floor(clock / 1000) + 3600;
  clock += 61 * 1000;
  await handler(fnUrl("PUT", "/api/notes/n1", { session: "sa", body: { title: "late" } }), {});
  check("publish: an expired row gets no 1, is closed by DELETE and dropped (a live one gets 1)",
    calls.filter((x) => x.method === "POST").map((x) => x.id).join() === "a1" && calls.filter((x) => x.method === "DELETE").map((x) => x.id).join() === "late" && !sockets.has("late") && sockets.has("a1"), [calls, [...sockets.keys()]]);

  // 期限の過ぎた行の DELETE が落ちたら行は残る(次の掃除が閉じ直す)。合図の落ちは応答を変えず 1 行
  calls.length = 0;
  sockets.set("stuck", { to: "note:n1", party: "party-c", exp: Math.floor(clock / 1000) - 1 });
  brokenDeletes.add("stuck");
  const { value: answer, lines } = await logged(() => handler(fnUrl("PUT", "/api/notes/n1", { session: "sa", body: { title: "stuck" } }), {}));
  check("publish: a failed DELETE keeps the row, sends nothing to it, and the write still answers 200 with one publish_failed line",
    answer?.statusCode === 200 && sockets.has("stuck") && !calls.some((x) => x.method === "POST" && x.id === "stuck") && lines.filter((line) => line.includes('"live.publish_failed"')).length === 1, [answer?.statusCode, calls, lines]);
  check("publish: no line holds the destination or the connection id", lines.every((line) => !line.includes("note:") && !line.includes("stuck")), lines);
}

// ── sweep ──
async function sweep() {
  reset();
  const at = Math.floor(clock / 1000);
  sockets.set("old1", { to: "note:n1", party: "party-a", exp: at - 10 });
  sockets.set("old2", { to: "note:n2", party: "party-a", exp: at });
  sockets.set("new1", { to: "note:n1", party: "party-c", exp: at + 1 });
  goneIds.add("old2");
  const ran = [];
  const handler = handlerOf({ scheduled: async (cron) => { ran.push(cron); return []; } });
  const result = await handler({ yumemi: "cron", cron: "0 * * * *", at: new Date(clock).toISOString() }, {});
  check("sweep: a cron wake closes every row past its expiry (DELETE; Gone counts as closed) and drops them", result === undefined && ran.length === 1 && calls.filter((x) => x.method === "DELETE").map((x) => x.id).sort().join() === "old1,old2" && [...sockets.keys()].join() === "new1", [calls, [...sockets.keys()]]);
  check("sweep: the row still within its expiry is neither closed nor sent", !calls.some((x) => x.id === "new1"), calls);

  // 起床の鍵を取れなかった(仕事が空)起床でも掃く ── 鍵の外
  calls.length = 0;
  clock += 2000;
  const empty = handlerOf({ scheduled: async () => [] });
  await empty({ yumemi: "cron", cron: "0 * * * *", at: new Date(clock).toISOString() }, {});
  check("sweep: a wake whose work is empty (the lease went to the other target) still sweeps", calls.map((x) => x.method + ":" + x.id).join() === "DELETE:new1" && sockets.size === 0, calls);

  // 起床の仕事が落ちても掃き、落ちは投げる
  sockets.set("old3", { to: "note:n1", party: "party-a", exp: Math.floor(clock / 1000) - 1 });
  calls.length = 0;
  let thrown = null;
  try { await handlerOf({ scheduled: async () => [Promise.reject(Object.assign(new Error("job down"), { code: "job" }))] })({ yumemi: "cron", cron: "0 * * * *", at: new Date(clock).toISOString() }, {}); } catch (error) { thrown = error; }
  check("sweep: a failing job still sweeps, and the job's failure is thrown", thrown?.code === "job" && calls.map((x) => x.id).join() === "old3" && sockets.size === 0, [thrown?.code, calls]);

  // DELETE の落ち:行を残して投げる。閉じられた行は消す
  sockets.set("bad", { to: "note:n1", party: "party-a", exp: Math.floor(clock / 1000) - 1 });
  sockets.set("ok", { to: "note:n1", party: "party-a", exp: Math.floor(clock / 1000) - 1 });
  brokenDeletes.add("bad");
  thrown = null;
  try { await handlerOf()({ yumemi: "cron", cron: "0 * * * *", at: new Date(clock).toISOString() }, {}); } catch (error) { thrown = error; }
  check("sweep: a failed DELETE keeps its row and throws; the closed row is dropped", thrown?.code === "http_500" && sockets.has("bad") && !sockets.has("ok"), [thrown?.code, [...sockets.keys()]]);

  // 1 回の掃除は sweepLimit 行まで(残りは次の起床)
  reset();
  for (let i = 0; i < sweepLimit + 3; i++) sockets.set("m" + i, { to: "note:n1", party: "party-a", exp: Math.floor(clock / 1000) - 1 - i });
  await handlerOf()({ yumemi: "cron", cron: "0 * * * *", at: new Date(clock).toISOString() }, {});
  const first = calls.length;
  await handlerOf()({ yumemi: "cron", cron: "0 * * * *", at: new Date(clock).toISOString() }, {});
  check("sweep: one wake closes at most sweepLimit rows (the oldest first), the next wake the rest", first === sweepLimit && calls.length === sweepLimit + 3 && sockets.size === 0 && !calls.slice(0, first).some((x) => ["m0", "m1", "m2"].includes(x.id)), [first, calls.length, sockets.size]);
}

// ── disconnect ──
async function disconnect() {
  reset();
  const handler = handlerOf();
  await handler(wsEvent("CONNECT", "d1", { token: await tokenOf(handler, "n1", "sa"), session: "sa" }), {});
  await handler(wsEvent("CONNECT", "d2", { token: await tokenOf(handler, "n1", "sc"), session: "sc" }), {});
  const gone = await handler(wsEvent("DISCONNECT", "d1"), {});
  check("disconnect: $disconnect answers 200 and drops only that row", gone?.statusCode === 200 && !sockets.has("d1") && sockets.has("d2"), [gone, [...sockets.keys()]]);
  const before = statements.length;
  const message = await handler({ ...wsEvent("MESSAGE", "d2"), body: "ping" }, {});
  check("disconnect: $default answers 200 and touches neither the table nor @connections", message?.statusCode === 200 && statements.length === before && calls.length === 0, [message, statements.slice(before), calls]);
  await handler(fnUrl("PUT", "/api/notes/n1", { session: "sa", body: { title: "after-disconnect" } }), {});
  check("disconnect: a write after $disconnect reaches only the remaining socket", calls.filter((x) => x.method === "POST").map((x) => x.id).join() === "d2", calls);
  // 表が落ちた $disconnect は 500 と値の無い 1 行
  const original = sockets.delete;
  sockets.delete = () => { throw Object.assign(new Error("db down"), { code: "db" }); };
  const lines = [];
  const handler2 = lambda(lambdaApp({ dispatch, database, observe: () => {}, sweep: async () => 0, consume: async () => {}, scheduled: async () => [] }), { env: env(), fetch: fakeFetch, now: () => clock, awslambda: null, sockets: (e) => ({ db: database(e), run }) });
  const errLog = console.error;
  console.error = (line) => lines.push(String(line));
  let failed;
  try { failed = await handler2(wsEvent("DISCONNECT", "d2"), {}); } finally { console.error = errLog; sockets.delete = original; }
  check("disconnect: a failing table answers 500 with one live.socket_failed line holding no id", failed?.statusCode === 500 && lines.length === 1 && lines[0].includes('"live.socket_failed"') && !lines[0].includes("d2"), [failed, lines]);
}

// ── none ──
async function none() {
  reset();
  for (const [label, handler] of [["without YUMEMI_LIVE_ENDPOINT", handlerOf({ extra: { YUMEMI_LIVE_ENDPOINT: "" } })], ["without the sockets option", handlerOf({ withSockets: false })]]) {
    const read = await handler(fnUrl("GET", "/api/notes/n1", { session: "sa" }), {});
    check("none: " + label + " a read answers 200 without a token", read?.statusCode === 200 && read?.headers?.["x-yumemi-live"] === undefined, [read?.statusCode, read?.headers]);
    const token = await forge({ to: "note:n1", party: "party-a", exp: Math.floor(Date.now() / 1000) + 600 });
    const opened = await handler(wsEvent("CONNECT", "n-" + label.length, { token, session: "sa" }), {});
    await handler(fnUrl("PUT", "/api/notes/n1", { session: "sa", body: { title: "none" } }), {});
    check("none: " + label + " $connect does not open and a write sends nothing", opened?.statusCode === 403 && sockets.size === 0 && calls.length === 0, [opened, calls]);
  }
}

const cases = { connect, publish, sweep, disconnect, none };
const which = process.argv[2];
try {
  for (const [name, fn] of Object.entries(cases)) if (!which || which === name) await fn();
} catch (error) {
  out.push("NG run " + (error?.stack ?? error));
}
process.stdout.write(out.join("\n") + "\n");
