// yumemi-016-b15b(0.16.0 B15b)── 入口の検査を子の node で回す。`yumemi_016_b15b_test_ffi.mjs` が
// `node test/yumemi_016_b15b_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。
// `idempotent`:`idempotencyOff` に名の在る Service は冪等の記録を引かず書かない(宣言の無い Service は今までどおり)。
// `target`:env を渡さず Target だけを渡しても入口が引ける(host・COOKIE_DOMAIN・ISOLATE_MARKER・MCP の metadata・MCP の Bearer)。
// `keys`:browser の鍵は 32 字より短ければ無いのと同じ(署名は投げ、確かめは印なし)。
// `origins`:`Origins` を宣言した入口の書きは env の origin の並びだけを通す(socket の口の Origin も)。
// `pageview`:数える受け口は path に `?`・`#` を持つ event を数えない。
// `log`:`unnamed_type` の失敗は log に message を出す。
// `live`:画面の GET の送りが JSON の欄(record・List(record))を JSON の 1 欄に載せ、空の List は `[]` を送る。
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");
const { target, isTarget } = await import("../build/dev/javascript/yumemi/yumemi/server/target.mjs");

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
// vars と秘密を持つ Target(env は渡さない)
const targetWith = (vars = {}, secrets = {}) => target({
  after: null,
  secret: async (name) => secrets[name] ?? null,
  vars: (name) => vars[name],
  outbox: null, limit: async () => true, signal: null, app: null, assets: null,
}, undefined);
const write = { tag: "write" };
const allow = [{ who: { tag: "anyone" }, at: { tag: "any_phase" }, owner: { tag: "no_owner" } }];
const record = (name, effect = write) => ({ name, method: "POST", path: "/api/" + name, module: { Args, effect, service: { allow } } });
const entry = (name, extra = {}) => ({ name, prefix: "", hosts: ["H"], admit: { tag: "anonymous" }, subject: { tag: "any_subject" }, services: { tag: "all" }, ...extra });

function build(extra = {}, calls = []) {
  const runtime = {
    step: { Fail, Accepted },
    run: async (_db, key) => { calls.push(key); return []; },
    invoke: async () => { calls.push("invoke"); return [{ done: true }]; },
    grantHmac: async (t) => { calls.push(["grantHmac", t]); return "digest"; },
    resolveGrant: async () => null,
    resolveSession: async () => null,
  };
  return http({
    c, registry: [], attached: [], Ok, Error: Er, hosts: { api: "API_HOST", admin: "ADMIN_HOST" }, runtime, roles: {}, ports: {},
    accepted: {}, args: {}, modules: {}, phaseGates: {}, ...extra,
  });
}
const stateOf = (request, t, more = {}) => ({ request, url: new URL(request.url), target: t, trace: [], setCookies: [], pathArgs: {}, ...more });

async function idempotent() {
  // 鍵の不足の log(`idempotency.key_missing`)は本便の見る所でないので黙らせる
  console.error = () => {};
  const run = async (off, headers, secrets = { IDEMPOTENCY_HASH_KEY: longKey }) => {
    const calls = [];
    const h = build(off ? { idempotencyOff: ["key_issue"] } : {}, calls);
    const request = new Request("https://api.test/api/key_issue", { method: "POST", headers });
    const s = stateOf(request, targetWith({}, secrets), { record: record("key_issue"), rawArgs: {}, args: new Args() });
    const response = await h.execute(s);
    return { status: response.status, calls, idempotency: s.idempotency };
  };
  let got = await run(false, { "idempotency-key": "abc" });
  check("undeclared Service with a key looks up the record", got.status === 200 && got.calls.includes("framework/idempotency_find") && got.calls.includes("invoke"), got);
  got = await run(true, { "idempotency-key": "abc" });
  check("Idempotent(enabled: False): a key neither reads nor writes the record", got.status === 200 && !got.calls.includes("framework/idempotency_find") && got.calls.includes("invoke") && got.idempotency === undefined, got);
  got = await run(true, { "idempotency-key": "" });
  check("Idempotent(enabled: False): a key of a bad shape is not 400 (same as no key)", got.status === 200, got);
  got = await run(true, { "idempotency-key": "abc" }, {});
  check("Idempotent(enabled: False): no hash key is not 503", got.status === 200, got);
  got = await run(false, { "idempotency-key": "abc" }, {});
  check("undeclared Service with a key and no hash key is still 503", got.status === 503, got);
  got = await run(false, { "idempotency-key": "abc" }, { IDEMPOTENCY_HASH_KEY: "short" });
  check("undeclared Service with a short hash key is still 503", got.status === 503, got);
}

async function targetOnly() {
  const h = build({ entryMcp: (e) => e.name === "api" });
  const t = targetWith({ API_HOST: "api.test", ADMIN_HOST: "admin.test", COOKIE_DOMAIN: "example.test", ISOLATE_MARKER: "1", MCP_AUTHORIZATION_SERVER: "https://idp.test" });
  const entries = [entry("api"), entry("admin")];
  let passed = await h.host({ request: new Request("https://admin.test/x"), target: t }, entries);
  check("host: an entry is found from t.vars without env", passed instanceof Ok && passed[0].entry.name === "admin", passed[0]?.status);
  passed = await h.host({ request: new Request("https://other.test/x"), target: t }, entries);
  check("host: an unknown host is still 404", passed instanceof Er && passed[0].status === 404, passed[0]?.status);
  check("host: a 404 carries the isolate marker from t.vars", passed instanceof Er && passed[0].headers.get("x-isolate-marker") === "1", null);
  check("sessionCookie: the domain is t.vars COOKIE_DOMAIN", h.sessionCookie("abc", t).includes("Domain=example.test;"), h.sessionCookie("abc", t));
  check("sessionCookie: an env still works (★ passes env)", h.sessionCookie("abc", { COOKIE_DOMAIN: "env.test" }).includes("Domain=env.test;"), null);
  // MCP の metadata は t.vars の認可サーバー
  const s = (await h.host({ request: new Request("https://api.test/_yumemi/mcp/metadata"), target: t }, entries))[0];
  const routed = await h.route(s);
  const body = routed instanceof Er ? await routed[0].json() : null;
  check("MCP metadata: the authorization server is t.vars", body?.authorization_servers?.[0] === "https://idp.test", body);
  // MCP の Bearer は Target で HMAC を取る
  const calls = [];
  const hm = build({ entryMcp: () => true }, calls);
  const bearer = "Bearer yma_" + "a".repeat(43);
  const sm = (await hm.host({ request: new Request("https://api.test/_yumemi/mcp", { method: "POST", headers: { authorization: bearer }, body: "{}" }), target: t }, entries))[0];
  const answered = await hm.route(sm);
  const hmac = calls.find((call) => Array.isArray(call) && call[0] === "grantHmac");
  check("MCP Bearer: grantHmac gets the Target, not env", Boolean(hmac) && isTarget(hmac[1]) && hmac[1] === t, calls.map(String));
  check("MCP Bearer: an unknown grant is 401", answered instanceof Er && answered[0].status === 401, answered[0]?.status);
}

async function keys() {
  // 署名できない鍵の 1 行(`browser.key_missing`、B13)は `yumemi_016_b13_check.mjs` が見るので黙らせる
  console.error = () => {};
  const h = build({ browserCookie: { cookie: "b", binding: "BROWSER_KEY", maxAgeDays: 30, declarations: [] } });
  const short = targetWith({}, { BROWSER_KEY: "k".repeat(31) });
  const good = targetWith({}, { BROWSER_KEY: longKey });
  let thrown = null;
  try { await h.signBrowser(short, "0".repeat(32)); } catch (error) { thrown = error; }
  check("browser key shorter than 32 throws on signing", thrown?.message === "browser key is too short", thrown?.message);
  const signed = await h.signBrowser(good, "0".repeat(32));
  check("browser key of 32 signs", typeof signed === "string" && signed.includes("."), signed);
  const verified = await h.verifyBrowser(good, signed, new Date().toISOString());
  check("browser key of 32 verifies", verified?.id === "0".repeat(32), verified);
  check("browser key shorter than 32 verifies nothing", await h.verifyBrowser(short, signed, new Date().toISOString()) === null, null);
  check("browser key from env (string) shorter than 32 verifies nothing", await h.verifyBrowser({ BROWSER_KEY: "short" }, signed, new Date().toISOString()) === null, null);
}

async function origins() {
  // 外れた origin の 1 行(`origin.refused`、B13)は `yumemi_016_b13_check.mjs` が見るので黙らせる
  console.error = () => {};
  const t = (value) => targetWith({ API_HOST: "api.test", ADMIN_HOST: "admin.test", ...(value === undefined ? {} : { ADMIN_ORIGINS: value }) });
  const entries = [entry("api"), entry("admin")];
  const run = async (declared, value, origin, method = "POST", url = "https://admin.test/x") => {
    const h = build(declared ? { origins: { admin: "ADMIN_ORIGINS" } } : {});
    const s = (await h.host({ request: new Request(url, { method, headers: origin ? { origin } : {} }), target: t(value) }, entries))[0];
    const outcome = await h.origin(s);
    return outcome instanceof Ok ? 200 : outcome[0].status;
  };
  check("undeclared: an app host origin passes", await run(false, undefined, "https://api.test") === 200, null);
  check("declared: an origin in the env list passes", await run(true, "admin.test", "https://admin.test") === 200, null);
  check("declared: another app host origin is 403", await run(true, "admin.test", "https://api.test") === 403, null);
  check("declared: a list (comma, space, https://) is read", await run(true, "https://x.test, admin.test y.test/", "https://y.test") === 200 && await run(true, "https://x.test, admin.test", "https://x.test") === 200, null);
  check("declared: an empty env refuses every write", await run(true, "", "https://admin.test") === 403 && await run(true, undefined, "https://admin.test") === 403, null);
  check("declared: GET is not checked", await run(true, "admin.test", "https://api.test", "GET") === 200, null);
  check("declared on admin: the api entry keeps the app hosts", await run(true, "admin.test", "https://admin.test", "POST", "https://api.test/x") === 200, null);
  // socket の口の Origin も同じ表
  const socket = async (declared, origin) => {
    const logs = [];
    const before = console.error;
    console.error = (line) => logs.push(String(line));
    try {
      const h = build(declared ? { origins: { admin: "ADMIN_ORIGINS" } } : {});
      const live = target({ after: null, secret: async (name) => name === "YUMEMI_LIVE_KEY" ? longKey : null,
        vars: (name) => ({ API_HOST: "api.test", ADMIN_HOST: "admin.test", ADMIN_ORIGINS: "https://face.test" })[name],
        outbox: null, limit: async () => true, signal: { publish: async () => 0, accept: async () => new Response(null) }, app: null, assets: null }, undefined);
      const s = (await h.host({ request: new Request("https://admin.test/_yumemi/live", { headers: { upgrade: "websocket", origin } }), target: live }, entries))[0];
      s.live = true; s.resolved = null; s.browser = null; s.at = new Date().toISOString();
      const response = await h.execute(s);
      return { status: response.status, reason: logs.map((line) => { try { return JSON.parse(line).reason; } catch { return line; } })[0] };
    } finally { console.error = before; }
  };
  let got = await socket(true, "https://face.test");
  check("socket: a declared origin passes the Origin check (fails later on the token)", got.reason !== "origin", got);
  got = await socket(true, "https://admin.test");
  check("socket: the entry host is refused when Origins is declared", got.status === 403 && got.reason === "origin", got);
  got = await socket(false, "https://admin.test");
  check("socket: undeclared keeps the entry host", got.reason !== "origin", got);
}

async function pageview() {
  const run = async (path) => {
    const calls = [];
    const h = build({ registry: [record("pv")], args: { pv: [["path", ["text"]]] } }, calls);
    const request = new Request("https://api.test/_yumemi/pageviews", { method: "POST", body: JSON.stringify({ id: "00000000-0000-4000-8000-000000000000", path }) });
    const s = stateOf(request, targetWith({}), { pageview: { only: [], fields: [{ type: "path" }], sink: { type: "service", service: "pv" } }, entry: entry("api"), resolved: null, browser: null });
    const response = await h.execute(s);
    return { status: response.status, counted: calls.includes("invoke") };
  };
  let got = await run("/store/a");
  check("pageview: a pathname is counted", got.status === 202 && got.counted, got);
  got = await run("/store/a?x=1");
  check("pageview: a path with ? is not counted (202)", got.status === 202 && !got.counted, got);
  got = await run("/store/a#top");
  check("pageview: a path with # is not counted (202)", got.status === 202 && !got.counted, got);
}

async function log() {
  const h = build();
  const logs = [];
  const before = console.error;
  console.error = (line) => logs.push(JSON.parse(line));
  try {
    const s = stateOf(new Request("https://api.test/x"), targetWith({}), { record: { name: "note_list" } });
    const unnamed = await h.failure(s, Object.assign(new Error("unnamed_type: class Meta field inner"), { code: "unnamed_type" }));
    await h.failure(s, Object.assign(new Error('invalid input syntax for type uuid: "secret"'), { code: "22P02" }));
    check("unnamed_type: 503 unavailable", unnamed.status === 503, unnamed.status);
    check("unnamed_type: the message is in the log", logs[0]?.message === "unnamed_type: class Meta field inner", logs[0]);
    check("SQLSTATE 22: the message is still not in the log", logs[1]?.code === "22P02" && logs[1]?.message === null, logs[1]);
  } finally { console.error = before; }
}

async function live() {
  const { internals } = await import("../src/yumemi/front/interactive.mjs");
  const sent = [];
  globalThis.fetch = async (url) => { sent.push(String(url)); return new Response("{}", { status: 200 }); };
  const query = (index) => new URL(sent[index], "https://x.test").searchParams;
  await internals.call({ method: "GET", path: "/api/notes", args: [
    { name: "meta", wire: "json" }, { name: "many", wire: "json" }, { name: "none", wire: "json" }, { name: "extra", wire: { option: "json" } },
    { name: "tags", wire: { list: "text" } }, { name: "title", wire: "text" }, { name: "odd", wire: "json" },
  ] }, { meta: { tags: ["a"] }, many: [], none: [{ on: true }], extra: { x: 1 }, tags: ["a", "b"], title: "t", odd: "oops" }, undefined, undefined);
  let q = query(0);
  check("live GET: a record is one JSON query field", q.get("meta") === '{"tags":["a"]}', sent[0]);
  check("live GET: an empty List(record) sends []", q.getAll("many").length === 1 && q.get("many") === "[]", sent[0]);
  check("live GET: List(record) is one JSON query field", q.get("none") === '[{"on":true}]', sent[0]);
  check("live GET: Option(record) is one JSON query field", q.get("extra") === '{"x":1}', sent[0]);
  check("live GET: List(scalar) is repeated keys as before", q.getAll("tags").join(",") === "a,b", sent[0]);
  check("live GET: text and unreadable JSON text are strings as before", q.get("title") === "t" && q.get("odd") === "oops", sent[0]);
  await internals.call({ method: "GET", path: "/api/notes", args: [{ name: "meta" }, { name: "many" }, { name: "tags" }] },
    { meta: { a: 1 }, many: [{ on: true }], tags: ["a", "b"] }, undefined, undefined);
  q = query(1);
  check("live GET without wire: objects are JSON, scalar lists are repeated", q.get("meta") === '{"a":1}' && q.get("many") === '[{"on":true}]' && q.getAll("tags").join(",") === "a,b", sent[1]);
}

const which = process.argv[2];
const cases = { idempotent, target: targetOnly, keys, origins, pageview, log, live };
if (cases[which]) await cases[which]();
else check("known case", false, which);
console.log(out.join("\n"));
