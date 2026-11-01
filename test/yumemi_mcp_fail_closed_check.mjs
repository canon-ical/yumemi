// y-mcp-a(0.15.0)柏木 ゲート 2 ── MCP の口が欠けた行を通さず、HTTP と同じ候補の絞りを持つことの確かめ。
// `yumemi_mcp_test_ffi.mjs` が `node test/yumemi_mcp_fail_closed_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. ★ の `framework/grant_resolve` が `revoked_at`・`credential_floor` の列を落とした行は、検査 6 で通さない(401)。
//    NULL(取り消していない・floor の行が無い)は通す
// 2. ★ の `route_skip` が外す route は、HTTP で 404、MCP でも tool に無い(`tools/list` に無く、名で呼べば not_found)
// 3. 書きの tool の `_idempotency_key` は、null なら鍵無し(header が無いのと同じ)、文字列でない値は 400 `idempotency_key`
// 4. (r2 P1-2)`suspended`・`subject_party` の列を落とした行・NULL の行も 401
// 5. (r2 P1-1)MCP の `_idempotency_key` は HTTP の `Idempotency-Key` と同じ置き場を通る ── ★ の `early` が HTTP の鍵を外す
//    Service(musearch の `store_onboard` の `secret_once` と同じ形)は、MCP の鍵も外れて冪等の記録に載らない
// 6. (r2 P1-5)MCP の POST は本文を読む前・読みながら上限で断る(413)
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const built = path.join(root, "build/dev/javascript/yumemi");
const out = [];
const logged = [];
console.log = (...args) => logged.push(args.map(String).join(" "));
console.error = (...args) => logged.push(args.map(String).join(" "));
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

const load = (file) => import(pathToFileURL(path.join(built, file)).href);
const prelude = await load("gleam.mjs");
const E = await load("yumemi/entry.mjs");
const { runtime: makeRuntime } = await load("yumemi/server/runtime.mjs");
const { http } = await load("yumemi/server/http.mjs");

const c = {
  tag: (value) => value.constructor.name.replace(/_$/, "").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(),
  encode: (value) => (value == null || typeof value !== "object" ? value : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, c.encode(v)]))),
  scalar: {},
};
class Ok { constructor(value) { this[0] = value; } }
class Err { constructor(value) { this[0] = value; } }
class Fail { constructor(error) { this[0] = error; } }
class Accepted {}
class Done { constructor(value) { this[0] = value; } }
class Read {}
class Write {}
class Staff {}
class AnyPhase {}
class NoOwner {}

const HMAC = "test-secret-hmac-0123456789abcdef0123456789";
const env = { ADMIN_HOST: "admin.test", COOKIE_DOMAIN: "test", SECRET_HMAC: { get: async () => HMAC } };
const keyedEnv = { ...env, IDEMPOTENCY_HASH_KEY: "idempotency-hash-key-0123456789abcdef" };
const at = "2026-11-01T12:00:00.000Z";
// ★ の 1 文の写し。わざと条件を掛けず、行は test が直に置く(列を落とした行を返せる)
const rows = new Map();
const db = {
  async query(_text, params, key) {
    if (key === "framework/grant_resolve") return rows.has(params[0]) ? [rows.get(params[0])] : [];
    if (key === "framework/idempotency_find") return [];
    throw new Error("unknown key " + key);
  },
};
const invoked = [];
// 冪等の記録は runtime の invoke が `s.idempotency` の在る書きで同じ transaction に入れる ── ここでは載るはずの鍵を拾う
const recorded = [];
const real = makeRuntime({ SQL: { "framework/grant_resolve": "-", "framework/idempotency_find": "-" }, c });
const rt = { ...real, step: { Fail, Accepted }, resolveSession: async (_db, id) => (id === "sess-staff" ? { id, party: "p-staff", subject_kind: "staff", subject_id: "s-1", subject_party: "p-staff", suspended: false, consents: [] } : null),
  invoke: async (s) => { invoked.push(s.record.name); if (s.idempotency) recorded.push({ service: s.record.name, key: s.idempotency.key }); return new Done({ done: true }); } };
const base = { grant_id: "g-1", entry: "admin", client: "client-1", credential_version: 1, credential_floor: 0, access_expires_at: "2026-11-01T13:00:00.000Z",
  expires_at: "2026-12-01T00:00:00.000Z", revoked_at: null, party: "p-staff", subject_kind: "staff", subject_id: "s-1", subject_party: "p-staff", suspended: false, consents: [] };
const without = (key) => Object.fromEntries(Object.entries(base).filter(([k]) => k !== key));
async function token(row) {
  const value = "yma_" + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  rows.set(await rt.grantHmac(env, value), row);
  return value;
}

const staffOnly = (effect) => ({ effect, service: { allow: [{ who: new Staff(), at: new AnyPhase(), owner: new NoOwner() }] }, Args: class { constructor() {} } });
const registry = [
  { name: "note_write", module: staffOnly(new Write()), method: "POST", path: "/api/notes", fields: [] },
  { name: "note_hidden", module: staffOnly(new Read()), method: "GET", path: "/api/notes/hidden", fields: [] },
  // musearch の `store_onboard` の形:応答で一度だけ秘密を返す書き(module の `secret_once`)
  { name: "secret_issue", module: { ...staffOnly(new Write()), secret_once: true }, method: "POST", path: "/api/secrets", fields: [] },
];
// musearch の `http_hooks.mjs` の `early`(m013-md r2)の写し:`secret_once` の Service は `Idempotency-Key` を外す
function early(s) {
  if (s.record?.module?.secret_once && s.request.headers.has("idempotency-key")) {
    const headers = new Headers(s.request.headers); headers.delete("idempotency-key");
    s.request = new Request(s.request, { headers });
  }
  return false;
}
const entries = [new E.HttpApi("admin", prelude.toList(["AdminHost"]), "/api", new E.Authenticated(), new E.Subjects(prelude.toList([new Staff()])), new E.All(), new E.SessionMcp(), new E.AllPages())];
const make = (hooks) => http({ Ok, Error: Err, registry, live: {}, attached: [], c, runtime: rt, hosts: { admin: "ADMIN_HOST" }, args: { note_write: [], note_hidden: [] }, modules: {}, phaseGates: {}, accepted: {},
  ports: {}, hooks, subjects: ["staff"], roles: {}, browserCookie: null, pageviews: {}, subjectFree: [], apiKeyPattern: "[0-9a-f]{64}", mcpTools: {} });
// 生成の `gen/entry/http.gleam` の dispatch と同じ段の並び
async function dispatch(h, request, envOf = env) {
  let state = await h.host({ request, env: envOf, db, at, execution: { waitUntil() {} } }, prelude.toList(entries));
  for (const stage of [h.route, h.origin, h.browser, h.admit, h.resolve, h.subject, h.decode, h.judge]) {
    if (state instanceof Err) return state[0];
    state = await stage(state[0]);
  }
  if (state instanceof Err) return state[0];
  return h.execute(state[0]);
}
let id = 0;
async function rpc(h, method, params, bearer, envOf = env, extra = {}) {
  const headers = new Headers({ "content-type": "application/json", ...extra });
  if (bearer) headers.set("authorization", "Bearer " + bearer);
  const response = await dispatch(h, new Request("https://admin.test/api/_yumemi/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) }), envOf);
  const text = await response.text();
  return { status: response.status, challenge: response.headers.get("www-authenticate") ?? "", body: text ? JSON.parse(text) : null };
}

// ── 1. 列を落とした ★ の行 ────────────────────────────────────────────────────
const h = make({ route_skip: (r) => r.name === "note_hidden" });
const live = await token({ ...base });
const opens = async (row) => (await rpc(h, "tools/list", {}, await token(row))).status === 200;
const refused = async (row) => { const r = await rpc(h, "tools/list", {}, await token(row)); return r.status === 401 && r.challenge.includes("resource_metadata="); };
check("grant row: a full row opens the endpoint", (await rpc(h, "tools/list", {}, live)).status === 200);
check("grant row: NULL revoked_at and NULL credential_floor (no floor row) open the endpoint", await opens({ ...base, credential_floor: null }));
check("grant row: a row without the revoked_at column is 401 (fails closed)", await refused(without("revoked_at")));
check("grant row: a row without the credential_floor column is 401 (fails closed)", await refused(without("credential_floor")));
check("grant row: revoked, below the floor, and without the entry / expiry / version columns are 401",
  await refused({ ...base, revoked_at: at }) && await refused({ ...base, credential_floor: 2 }) && await refused(without("entry")) && await refused(without("access_expires_at")) && await refused(without("credential_version")));

// ── 2. route_skip の route ───────────────────────────────────────────────────
const httpHidden = await dispatch(h, new Request("https://admin.test/api/notes/hidden"));
check("route_skip: the skipped route is HTTP 404", httpHidden.status === 404, httpHidden.status);
const names = (await rpc(h, "tools/list", {}, live)).body.result.tools.map((t) => t.name).sort();
check("route_skip: tools/list does not carry the skipped route's Service", JSON.stringify(names) === '["note_write","secret_issue"]', names);
const hidden = (await rpc(h, "tools/call", { name: "note_hidden", arguments: {} }, live)).body.result;
check("route_skip: calling the skipped Service by name is not_found (HTTP's 404)", hidden.isError === true && hidden.structuredContent.code === "not_found" && hidden._meta["yumemi/status"] === 404, hidden);
const plainNames = (await rpc(make({}), "tools/list", {}, live)).body.result.tools.map((t) => t.name).sort();
check("route_skip: without the hook the same Service is a tool (the hook is what takes it out)", JSON.stringify(plainNames) === '["note_hidden","note_write","secret_issue"]', plainNames);

// ── 3. _idempotency_key の null・文字列でない値 ───────────────────────────────
const write = async (key) => (await rpc(h, "tools/call", { name: "note_write", arguments: { _idempotency_key: key } }, live)).body.result;
invoked.length = 0;
const nullKey = await write(null);
check("_idempotency_key: null is no key (the write runs, like no header)", nullKey.isError === false && nullKey._meta["yumemi/status"] === 200 && JSON.stringify(invoked) === '["note_write"]', { nullKey, invoked });
const numberKey = await write(123);
const arrayKey = await write(["a", "b"]);
check("_idempotency_key: a number or an array is 400 idempotency_key (not read as text)",
  [numberKey, arrayKey].every((r) => r.isError === true && r.structuredContent.code === "invalid_argument" && r.structuredContent.field === "idempotency_key"), { numberKey, arrayKey });
const stringKey = await write("k-1");
check("_idempotency_key: a string key goes the header's way (no hash key: 503 unavailable)", stringKey.isError === true && stringKey.structuredContent.code === "unavailable", stringKey);

// ── 4. suspended・subject_party の列(r2 P1-2)────────────────────────────────
check("grant row: a row without the suspended column is 401 (not read as \"not suspended\")", await refused(without("suspended")));
check("grant row: a row without the subject_party column is 401 (the party check is not skipped)", await refused(without("subject_party")));
check("grant row: NULL suspended, NULL subject_party (the subject row is gone) and another party's subject are 401",
  await refused({ ...base, suspended: null }) && await refused({ ...base, subject_party: null }) && await refused({ ...base, subject_party: "p-other" }));
const suspendedToken = await token({ ...base, suspended: true });
const suspendedWrite = (await rpc(h, "tools/call", { name: "note_write", arguments: {} }, suspendedToken)).body.result;
check("grant row: suspended true opens the endpoint, and a write is 403 suspended (check 9, like HTTP)", suspendedWrite.isError === true && suspendedWrite.structuredContent.code === "suspended", suspendedWrite);

// ── 5. ★ の early が外す冪等の鍵(r2 P1-1)────────────────────────────────────
const hooked = make({ early });
const httpWrite = (service, key) => dispatch(hooked, new Request("https://admin.test/api/" + (service === "secret_issue" ? "secrets" : "notes"), { method: "POST",
  headers: { "content-type": "application/json", origin: "https://admin.test", cookie: "session=sess-staff", "idempotency-key": key }, body: "{}" }), keyedEnv);
const mcpWrite = (service, key, extra = {}) => rpc(hooked, "tools/call", { name: service, arguments: key === undefined ? {} : { _idempotency_key: key } }, live, keyedEnv, extra);
recorded.length = 0;
const controlHttp = await httpWrite("note_write", "k-http");
const controlMcp = (await mcpWrite("note_write", "k-mcp")).body.result;
check("idempotency: an ordinary write records its key from HTTP and from MCP (the record path is live)",
  controlHttp.status === 200 && controlMcp.isError === false && JSON.stringify(recorded) === JSON.stringify([{ service: "note_write", key: "k-http" }, { service: "note_write", key: "k-mcp" }]), recorded);
recorded.length = 0; invoked.length = 0;
const secretHttp = await httpWrite("secret_issue", "k-secret-http");
check("idempotency: the hook takes HTTP's key off a secret_once write (it runs, nothing recorded)", secretHttp.status === 200 && JSON.stringify(invoked) === '["secret_issue"]' && recorded.length === 0, recorded);
recorded.length = 0; invoked.length = 0;
const secretMcp = (await mcpWrite("secret_issue", "k-secret-mcp")).body.result;
check("idempotency: the same hook takes MCP's _idempotency_key off a secret_once write (it runs, nothing recorded)",
  secretMcp.isError === false && JSON.stringify(invoked) === '["secret_issue"]' && recorded.length === 0, { secretMcp, recorded });
recorded.length = 0;
const headerOnPost = (await mcpWrite("note_write", undefined, { "idempotency-key": "k-post-header" })).body.result;
check("idempotency: an Idempotency-Key header on the MCP POST itself is not a tool's key", headerOnPost.isError === false && recorded.length === 0, recorded);

// ── 6. 本文の大きさ(r2 P1-5)──────────────────────────────────────────────────
const MiB = 1024 * 1024;
const maxBlob = 20 * MiB, uploadLimit = Math.ceil(maxBlob / 3) * 4 + 64 * 1024;
// 本文を片ごとに出す stream(先読みしない)。読まれた bytes を数える(上限で読むのを止めたか)
function streamed(prefix, padBytes, suffix) {
  const enc = new TextEncoder();
  const parts = [enc.encode(prefix)];
  for (let left = padBytes; left > 0; left -= MiB) parts.push(new Uint8Array(Math.min(MiB, left)).fill(0x61));
  parts.push(enc.encode(suffix));
  const counter = { pulled: 0, total: parts.reduce((n, p) => n + p.byteLength, 0) };
  let i = 0;
  const body = new ReadableStream({ pull(controller) { if (i < parts.length) { counter.pulled += parts[i].byteLength; controller.enqueue(parts[i++]); } else controller.close(); } }, { highWaterMark: 0 });
  return { body, counter };
}
const post = (body, headers = {}) => dispatch(h, new Request("https://admin.test/api/_yumemi/mcp", { method: "POST", body, duplex: "half",
  headers: { "content-type": "application/json", authorization: "Bearer " + live, ...headers } }));
let lengthRead = false;
const declared = await post(new ReadableStream({ pull(controller) { lengthRead = true; controller.close(); } }, { highWaterMark: 0 }), { "content-length": String(uploadLimit + 1) });
check("body: a content-length over the limit is 413 before the body is read", declared.status === 413 && lengthRead === false, declared.status);
const call = (name) => `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"${name}","arguments":{"pad":"`;
const endless = streamed(call("note_write"), uploadLimit + 8 * MiB, '"}}}');
const cut = await post(endless.body);
check("body: a body without content-length is cut at the limit while reading (413, the rest not read)", cut.status === 413 && endless.counter.pulled <= uploadLimit + MiB && endless.counter.pulled < endless.counter.total, { status: cut.status, ...endless.counter });
const midsize = streamed(call("note_write"), maxBlob + MiB, '"}}}');
const tooBigForWrite = await post(midsize.body);
check("body: a tool other than upload_file over HTTP's body limit (maxBlobBytes) is 413", tooBigForWrite.status === 413, tooBigForWrite.status);
const small = await rpc(h, "tools/call", { name: "note_write", arguments: { pad: "a".repeat(1024) } }, live);
check("body: a body under the limit is read as before", small.status === 200 && small.body.result.isError === false, small.status);

process.stdout.write(out.join("\n") + "\n");
process.exit(0);
