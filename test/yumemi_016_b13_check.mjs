// yumemi-016-b13(0.16.0 B13)── 入口の検査を子の node で回す。`yumemi_016_b13_test_ffi.mjs` が
// `node test/yumemi_016_b13_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。
// `status`:業務の失敗の status は `failures.services`・`failures.status`・★ の `failure_status`・422 の順(表が無ければ前と同じ)。
// `constraint`:DB の制約の違反(SQLSTATE 23)は `failures.constraints` の符号の業務の失敗に写る(★ の `failure` より先)。
// `counted`:数える口の Service は route の表から引かない(別名の行も)。受け口からは呼ばれる。
// `keys`:browser の鍵が無い・短くて署名できないとき、理由と binding の名の 1 行(値は出さない)。
// `origins`:`Origins` の比べは scheme と host の小文字・既定の port の除去で揃え、外れたら 1 行(socket の口も要求の Origin を載せる)。宣言の無い入口は前と同じ。
// `log`:`unnamed_type` の log の message に ★ の素の object の key は出ない。
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");
const { target } = await import("../build/dev/javascript/yumemi/yumemi/server/target.mjs");

class Ok { constructor(value) { this[0] = value; } }
class Er { constructor(value) { this[0] = value; } }
class Fail { constructor(value) { this[0] = value; } }
class Accepted {}
class Args { constructor(...fields) { this.fields = fields; } }
const c = {
  tag: (value) => value?.tag ?? (typeof value === "string" ? value : undefined), None: class {}, Some: class {}, toList: (items) => items,
  checked: (value) => value, scalar: {}, parse: (_scalar, value) => value, encode: (value) => value ?? null,
};
const longKey = "k".repeat(32);
const targetWith = (vars = {}, secrets = {}) => target({
  after: null,
  secret: async (name) => secrets[name] ?? null,
  vars: (name) => vars[name],
  outbox: null, limit: async () => true, signal: null, app: null, assets: null,
}, undefined);
const write = { tag: "write" };
const allow = [{ who: { tag: "anyone" }, at: { tag: "any_phase" }, owner: { tag: "no_owner" } }];
const record = (name, extra = {}) => ({ name, method: "POST", path: "/api/" + name, module: { Args, effect: write, service: { allow } }, ...extra });
const entry = (name, extra = {}) => ({ name, prefix: "", hosts: ["H"], admit: { tag: "anonymous" }, subject: { tag: "any_subject" }, services: { tag: "all" }, ...extra });

function build(extra = {}, calls = [], outcome = [{ done: true }]) {
  const runtime = {
    step: { Fail, Accepted },
    run: async (_db, key) => { calls.push(key); return []; },
    invoke: async () => { calls.push("invoke"); return typeof outcome === "function" ? outcome() : outcome; },
    resolveSession: async () => null,
  };
  return http({
    c, registry: [], attached: [], Ok, Error: Er, hosts: { api: "API_HOST", admin: "ADMIN_HOST" }, runtime, roles: {}, ports: {},
    accepted: {}, args: {}, modules: {}, phaseGates: {}, ...extra,
  });
}
const stateOf = (request, t, more = {}) => ({ request, url: new URL(request.url), target: t, trace: [], setCookies: [], pathArgs: {}, ...more });
// console.error の行を集める(JSON の行は object に)
async function logged(fn) {
  const logs = [];
  const before = console.error;
  console.error = (...items) => logs.push(items.length === 1 ? (() => { try { return JSON.parse(items[0]); } catch { return String(items[0]); } })() : items.map(String).join(" "));
  try { return { value: await fn(), logs }; } finally { console.error = before; }
}

const table = { status: { not_found: 404, title_taken: 409 }, services: { note_edit: { not_found: 410, title_taken: 422 } }, constraints: { note_title_key: "title_taken", note_slug_key: "slug_taken" } };
const hooks = { failure_status: (_service, code) => code === "not_found" ? 499 : code === "teapot" ? 418 : undefined };

async function status() {
  const h = build({ failures: table, hooks });
  check("ServiceStatus wins over Status", h.logicFailureStatus("note_edit", "not_found") === 410, h.logicFailureStatus("note_edit", "not_found"));
  check("Status for another Service", h.logicFailureStatus("note_list", "not_found") === 404, null);
  check("the table wins over the ★ failure_status hook", h.logicFailureStatus("note_list", "not_found") !== 499, null);
  check("not in the table: the ★ hook", h.logicFailureStatus("note_list", "teapot") === 418, null);
  check("not in the table nor the hook: 422", h.logicFailureStatus("note_list", "other") === 422, null);
  check("names of Object.prototype are not in the table", h.logicFailureStatus("constructor", "constructor") === 422 && h.logicFailureStatus("note_edit", "toString") === 422, null);
  const plain = build({ hooks });
  check("without failures: the hook as before", plain.logicFailureStatus("note_edit", "not_found") === 499 && plain.logicFailureStatus("note_edit", "other") === 422, null);
  check("without failures nor hook: 422 as before", build().logicFailureStatus("note_edit", "not_found") === 422, null);
  // Service の Fail を返す要求の応答
  const run = async (spec, name) => {
    const s = stateOf(new Request("https://api.test/api/" + name, { method: "POST" }), targetWith({}), { record: record(name), rawArgs: {}, args: new Args() });
    const response = await build(spec, [], () => new Fail({ tag: "not_found" })).execute(s);
    return { status: response.status, body: await response.json() };
  };
  let got = await run({ failures: table, hooks }, "note_edit");
  check("a Fail of the Service answers the ServiceStatus", got.status === 410 && got.body.code === "not_found", got);
  got = await run({ failures: table, hooks }, "note_list");
  check("a Fail of another Service answers the Status", got.status === 404, got);
  got = await run({}, "note_edit");
  check("a Fail without failures answers 422 as before", got.status === 422 && got.body.code === "not_found", got);
}

async function constraint() {
  const fail = async (spec, error, name = "note_create") => {
    const h = build(spec);
    const s = stateOf(new Request("https://api.test/api/" + name, { method: "POST" }), targetWith({}), { record: record(name) });
    const { value, logs } = await logged(() => h.failure(s, error));
    return { status: value.status, body: await value.json(), logs };
  };
  const unique = (name) => Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505", constraint: name, detail: "Key (title)=(secret) already exists." });
  let got = await fail({ failures: table }, unique("note_title_key"));
  check("a declared constraint is the business failure with the Status", got.status === 409 && JSON.stringify(got.body) === '{"code":"title_taken"}' && got.logs.length === 0, got);
  got = await fail({ failures: table }, unique("note_title_key"), "note_edit");
  check("the status follows the ServiceStatus of the Service", got.status === 422 && got.body.code === "title_taken", got);
  got = await fail({ failures: table }, unique("note_slug_key"));
  check("a declared constraint without a status is 422", got.status === 422 && got.body.code === "slug_taken", got);
  got = await fail({ failures: table, hooks: { failure_status: (_s, code) => code === "slug_taken" ? 409 : undefined } }, unique("note_slug_key"));
  check("a declared constraint without a table status reads the ★ failure_status", got.status === 409, got);
  got = await fail({ failures: table }, Object.assign(new Error("check"), { code: "23514", constraint: "note_title_key" }));
  check("any SQLSTATE of class 23 maps (CHECK)", got.status === 409 && got.body.code === "title_taken", got);
  got = await fail({ failures: table }, unique("other_key"));
  check("an undeclared constraint is 503 unavailable as before (and logged)", got.status === 503 && got.body.code === "unavailable" && got.logs[0]?.constraint === "other_key", got);
  got = await fail({ failures: table }, Object.assign(new Error("x"), { code: "40001", constraint: "note_title_key" }));
  check("a constraint name outside SQLSTATE 23 does not map", got.status === 503, got);
  got = await fail({}, unique("note_title_key"));
  check("without failures: 503 unavailable as before", got.status === 503 && got.body.code === "unavailable", got);
  got = await fail({ failures: table, hooks: { failure: (_s, _e, x) => x.response({ trace: [], setCookies: [], target: targetWith({}) }, { code: "hooked" }, 418) } }, unique("note_title_key"));
  check("the table is read before the ★ failure hook", got.status === 409 && got.body.code === "title_taken", got);
  got = await fail({ failures: table, hooks: { failure: (_s, _e, x) => x.response({ trace: [], setCookies: [], target: targetWith({}) }, { code: "hooked" }, 418) } }, unique("other_key"));
  check("an undeclared constraint still reaches the ★ failure hook", got.status === 418 && got.body.code === "hooked", got);
}

async function counted() {
  const t = targetWith({ API_HOST: "api.test" });
  const entries = [entry("api")];
  const registry = [record("pv"), { name: "pv_alt", target: "pv", method: "POST", path: "/api/pv_alt" }, record("note_create")];
  const pageviews = { api: { only: [], fields: [{ type: "path" }], sink: { type: "service", service: "pv" } } };
  const routed = async (spec, path) => {
    const h = build({ registry, ...spec });
    const s = (await h.host({ request: new Request("https://api.test" + path, { method: "POST" }), target: t }, entries))[0];
    const outcome = await h.route(s);
    return outcome instanceof Ok ? outcome[0].record.name : outcome[0].status;
  };
  check("the counted Service is not routed (404)", await routed({ pageviews }, "/api/pv") === 404, null);
  check("an alias row of the counted Service is not routed (404)", await routed({ pageviews }, "/api/pv_alt") === 404, null);
  check("another Service is routed as before", await routed({ pageviews }, "/api/note_create") === "note_create", null);
  check("without a ToService pageview the same Service is routed as before", await routed({}, "/api/pv") === "pv", null);
  check("a Store pageview does not take a Service out", await routed({ pageviews: { api: { ...pageviews.api, sink: { type: "store", resolve: "pv", rollupBy: [], excludeWhen: [] } } } }, "/api/pv") === "pv", null);
  // `Internal` の Service(数える口でない)の行は path が null。route の表から外れ、他の route は引ける
  const inner = async (path) => { try { return await routed({ registry: [...registry, record("inner", { path: null })] }, path); } catch (error) { return "threw: " + error.message; } };
  check("an Internal Service (path null) does not break the other routes", await inner("/api/note_create") === "note_create", await inner("/api/note_create"));
  // 受け口は同じ Service を呼ぶ
  const calls = [];
  const h = build({ registry, args: { pv: [["path", ["text"]]] }, pageviews }, calls);
  const request = new Request("https://api.test/_yumemi/pageviews", { method: "POST", body: JSON.stringify({ id: "00000000-0000-4000-8000-000000000000", path: "/a" }) });
  const s = stateOf(request, t, { pageview: pageviews.api, entry: entry("api"), resolved: null, browser: null });
  const response = await h.execute(s);
  check("the receiver still invokes the counted Service", response.status === 202 && calls.includes("invoke"), calls);
}

async function keys() {
  const h = build({ browserCookie: { cookie: "b", binding: "BROWSER_KEY", maxAgeDays: 30, declarations: [] } });
  const sign = async (secrets) => logged(async () => { try { await h.signBrowser(targetWith({}, secrets), "0".repeat(32)); return null; } catch (error) { return error; } });
  let got = await sign({ BROWSER_KEY: "secret-value-31-chars-long-xxxx" });
  check("a short key: one line with reason short and the binding", got.value?.message === "browser key is too short" && got.logs.length === 1 && got.logs[0].yumemi === "browser.key_missing" && got.logs[0].reason === "short" && got.logs[0].binding === "BROWSER_KEY", got.logs);
  check("a short key: the line has no key value", !JSON.stringify(got.logs).includes("secret-value"), got.logs);
  got = await sign({});
  check("an absent key: one line with reason absent", got.value?.message === "browser key is missing" && got.logs.length === 1 && got.logs[0].reason === "absent", got.logs);
  got = await sign({ BROWSER_KEY: longKey });
  check("a key of 32: signs without a line", got.value === null && got.logs.length === 0, got.logs);
  const verified = await logged(() => h.verifyBrowser(targetWith({}, { BROWSER_KEY: "short" }), "a.b", new Date().toISOString()));
  check("verifying with a short key is still quiet (no line per request)", verified.value === null && verified.logs.length === 0, verified.logs);
}

async function origins() {
  const t = (value) => targetWith({ API_HOST: "api.test", ADMIN_HOST: "admin.test", ...(value === undefined ? {} : { ADMIN_ORIGINS: value }) });
  const entries = [entry("api"), entry("admin")];
  const run = async (declared, value, origin, url = "https://admin.test/x") => {
    const h = build(declared ? { origins: { admin: "ADMIN_ORIGINS" } } : {});
    const s = (await h.host({ request: new Request(url, { method: "POST", headers: origin ? { origin } : {} }), target: t(value) }, entries))[0];
    const { value: outcome, logs } = await logged(() => h.origin(s));
    return { status: outcome instanceof Ok ? 200 : outcome[0].status, logs };
  };
  check("an upper-case env host matches", (await run(true, "Admin.Test", "https://admin.test")).status === 200, null);
  check("an env with the default port :443 matches", (await run(true, "https://admin.test:443", "https://admin.test")).status === 200, null);
  check("an upper-case Origin with :443 matches", (await run(true, "admin.test", "HTTPS://ADMIN.test:443")).status === 200, null);
  check("http with :80 matches http", (await run(true, "http://admin.test:80", "http://admin.test")).status === 200, null);
  check("a non-default port does not match", (await run(true, "admin.test", "https://admin.test:8443")).status === 403, null);
  check("http does not match https", (await run(true, "admin.test", "http://admin.test")).status === 403, null);
  let got = await run(true, "admin.test", "https://api.test");
  check("a refused Origin: one line with the origin and the entry", got.status === 403 && got.logs.length === 1 && got.logs[0].yumemi === "origin.refused" && got.logs[0].entry === "admin" && got.logs[0].origin === "https://api.test", got);
  got = await run(true, "admin.test", undefined);
  check("no Origin: refused with a line (origin null)", got.status === 403 && got.logs.length === 1 && got.logs[0].origin === null, got);
  got = await run(true, "admin.test", "null");
  check("Origin null: refused", got.status === 403, got);
  got = await run(true, "", "https://admin.test");
  check("an empty env still refuses every write", got.status === 403, got);
  got = await run(false, undefined, "https://API.test");
  check("undeclared: the comparison is unchanged (exact) and has no line", got.status === 403 && got.logs.length === 0, got);
  got = await run(false, undefined, "https://api.test");
  check("undeclared: an app host origin passes as before", got.status === 200, got);
  // socket の口
  const socket = async (origin) => {
    const h = build({ origins: { admin: "ADMIN_ORIGINS" } });
    const live = target({ after: null, secret: async (name) => name === "YUMEMI_LIVE_KEY" ? longKey : null,
      vars: (name) => ({ API_HOST: "api.test", ADMIN_HOST: "admin.test", ADMIN_ORIGINS: "Face.Test:443" })[name],
      outbox: null, limit: async () => true, signal: { publish: async () => 0, accept: async () => new Response(null) }, app: null, assets: null }, undefined);
    const s = (await h.host({ request: new Request("https://admin.test/_yumemi/live", { headers: { upgrade: "websocket", origin } }), target: live }, entries))[0];
    s.live = true; s.resolved = null; s.browser = null; s.at = new Date().toISOString();
    const { value, logs } = await logged(() => h.execute(s));
    return { status: value.status, reasons: logs.map((line) => line.reason), lines: logs.length, origins: logs.map((line) => line.origin) };
  };
  got = await socket("https://face.test");
  check("socket: a normalized declared origin passes the Origin check", !got.reasons.includes("origin"), got);
  got = await socket("https://admin.test");
  check("socket: a refused origin is one line (reason origin)", got.status === 403 && got.lines === 1 && got.reasons[0] === "origin", got);
  check("socket: the refused line carries the request Origin like origin.refused", got.origins[0] === "https://admin.test", got);
  got = await socket("https://" + "x".repeat(300) + ".test");
  check("socket: the Origin in the line is cut at 200", got.reasons[0] === "origin" && got.origins[0]?.length === 200, got);
}

async function log() {
  const { typeName } = await import("../build/dev/javascript/yumemi/yumemi/server/codec.mjs");
  const { CustomType } = await import("../build/dev/javascript/yumemi/gleam.mjs");
  const h = build();
  const thrown = (value) => { try { typeName(value); } catch (error) { return error; } return null; };
  class Meta extends CustomType { constructor() { super(); this.inner = 1; } }
  const s = stateOf(new Request("https://api.test/x"), targetWith({}), { record: { name: "note_list" } });
  const { logs } = await logged(async () => {
    await h.failure(s, thrown(new Meta()));
    await h.failure(s, thrown({ "090-1234-5678": true }));
  });
  check("a Gleam value: the field names are in the log", logs[0]?.code === "unnamed_type" && logs[0].message.includes("inner"), logs[0]);
  check("a ★ plain object: its keys are not in the log", logs[1]?.code === "unnamed_type" && !logs[1].message.includes("090-1234-5678") && logs[1].message.includes("not a Gleam value"), logs[1]);
}

const which = process.argv[2];
const cases = { status, constraint, counted, keys, origins, log };
if (cases[which]) await cases[which]();
else check("known case", false, which);
console.log(out.join("\n"));
