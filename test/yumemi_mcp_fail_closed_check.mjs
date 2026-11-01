// y-mcp-a(0.15.0)柏木 ゲート 2 ── MCP の口が欠けた行を通さず、HTTP と同じ候補の絞りを持つことの確かめ。
// `yumemi_mcp_test_ffi.mjs` が `node test/yumemi_mcp_fail_closed_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. ★ の `framework/grant_resolve` が `revoked_at`・`credential_floor` の列を落とした行は、検査 6 で通さない(401)。
//    NULL(取り消していない・floor の行が無い)は通す
// 2. ★ の `route_skip` が外す route は、HTTP で 404、MCP でも tool に無い(`tools/list` に無く、名で呼べば not_found)
// 3. 書きの tool の `_idempotency_key` は、null なら鍵無し(header が無いのと同じ)、文字列でない値は 400 `idempotency_key`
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
const at = "2026-11-01T12:00:00.000Z";
// ★ の 1 文の写し。わざと条件を掛けず、行は test が直に置く(列を落とした行を返せる)
const rows = new Map();
const db = {
  async query(_text, params, key) {
    if (key === "framework/grant_resolve") return rows.has(params[0]) ? [rows.get(params[0])] : [];
    throw new Error("unknown key " + key);
  },
};
const invoked = [];
const real = makeRuntime({ SQL: { "framework/grant_resolve": "-" }, c });
const rt = { ...real, step: { Fail, Accepted }, invoke: async (s) => { invoked.push(s.record.name); return new Done({ done: true }); } };
const base = { grant_id: "g-1", entry: "admin", client: "client-1", credential_version: 1, credential_floor: 0, access_expires_at: "2026-11-01T13:00:00.000Z",
  expires_at: "2026-12-01T00:00:00.000Z", revoked_at: null, party: "p-staff", subject_kind: "staff", subject_id: "s-1", suspended: false, consents: [] };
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
];
const entries = [new E.HttpApi("admin", prelude.toList(["AdminHost"]), "/api", new E.Authenticated(), new E.Subjects(prelude.toList([new Staff()])), new E.All(), new E.SessionMcp(), new E.AllPages())];
const make = (hooks) => http({ Ok, Error: Err, registry, live: {}, attached: [], c, runtime: rt, hosts: { admin: "ADMIN_HOST" }, args: { note_write: [], note_hidden: [] }, modules: {}, phaseGates: {}, accepted: {},
  ports: {}, hooks, subjects: ["staff"], roles: {}, browserCookie: null, pageviews: {}, subjectFree: [], apiKeyPattern: "[0-9a-f]{64}", mcpTools: {} });
// 生成の `gen/entry/http.gleam` の dispatch と同じ段の並び
async function dispatch(h, request) {
  let state = await h.host({ request, env, db, at, execution: { waitUntil() {} } }, prelude.toList(entries));
  for (const stage of [h.route, h.origin, h.browser, h.admit, h.resolve, h.subject, h.decode, h.judge]) {
    if (state instanceof Err) return state[0];
    state = await stage(state[0]);
  }
  if (state instanceof Err) return state[0];
  return h.execute(state[0]);
}
let id = 0;
async function rpc(h, method, params, bearer) {
  const headers = new Headers({ "content-type": "application/json" });
  if (bearer) headers.set("authorization", "Bearer " + bearer);
  const response = await dispatch(h, new Request("https://admin.test/api/_yumemi/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) }));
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
check("route_skip: tools/list does not carry the skipped route's Service", JSON.stringify(names) === '["note_write"]', names);
const hidden = (await rpc(h, "tools/call", { name: "note_hidden", arguments: {} }, live)).body.result;
check("route_skip: calling the skipped Service by name is not_found (HTTP's 404)", hidden.isError === true && hidden.structuredContent.code === "not_found" && hidden._meta["yumemi/status"] === 404, hidden);
const plainNames = (await rpc(make({}), "tools/list", {}, live)).body.result.tools.map((t) => t.name).sort();
check("route_skip: without the hook the same Service is a tool (the hook is what takes it out)", JSON.stringify(plainNames) === '["note_hidden","note_write"]', plainNames);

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

process.stdout.write(out.join("\n") + "\n");
process.exit(0);
