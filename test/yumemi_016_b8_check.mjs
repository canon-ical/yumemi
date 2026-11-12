// yumemi-016-b8(0.16.0 B8)── 人の確かめ(`challenge` と要件 `Challenged`)と、P0001 の業務の失敗の status。
// `yumemi_016_b8_test_ffi.mjs` が `node test/yumemi_016_b8_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。
// siteverify は global の `fetch` を偽に替えて受ける(子の node なので他の test を汚さない)。
// `pass`:両方の業者で、通る・通らない・action 違い・hostname 違い(reCAPTCHA は score も)。
// `testkey`:試験用の秘密は vars `YUMEMI_CHALLENGE_TEST=1` の指し先でだけ認める(無ければ 503 `key`)。通したら log の 1 行。
// `order`:同じ `Idempotency-Key` の送り直しは siteverify を呼ばずに記録した応答。1 本目が 400 なら新しい token の 2 本目が通る。
// `closed`:不通・timeout・status・読めない応え・鍵の誤りの code・秘密が無い・業者の名が無い/知らない名は 503 と log の 1 行。
// `token`:token は Service の Args・`rawArgs`・`s`・log に届かない。token の無い・長すぎる要求は 400(siteverify を呼ばない)。
// `switch`:同じ spec で env の値を替えると送り先の業者が替わる。
// `plain`:`Challenged` の無い Service・`challenge` の無い spec は本文の欄を触らず siteverify を呼ばない。数える口は満たさない。
// `p0001`:RAISE(P0001)の業務の失敗の status は `failures` の表 → ★ `failure_status` → 422。先に付いた status が先。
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
const TOKEN = "tok-0123456789-secret-token-value";
const SECRET = "real-secret-value-0000";
const TURNSTILE = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const RECAPTCHA = "https://www.google.com/recaptcha/api/siteverify";
const challenge = { field: "challenge", secret: "CHALLENGE_SECRET", provider: "CHALLENGE_PROVIDER" };
const allow = [{ who: { tag: "anyone" }, at: { tag: "any_phase" }, owner: { tag: "no_owner" } }];
const record = (name, requires = []) => ({
  name, method: "POST", path: "/api/" + name, args: [["title", ["text"]]],
  module: { Args, effect: { tag: "write" }, service: { allow }, requires },
});
const guarded = record("note_create", [{ tag: "challenged", action: "note_create" }]);
const open = record("note_edit");
const entry = { name: "api", prefix: "/api", credential: null };

const targetWith = (provider = "turnstile", secrets = { CHALLENGE_SECRET: SECRET }, vars = {}) => target({
  after: null,
  secret: async (name) => { if (secrets === "throw") throw new Error("unreadable"); return secrets[name] ?? null; },
  vars: (name) => ({ CHALLENGE_PROVIDER: provider, API_HOST: "api.app.test", WWW_HOST: "www.app.test:443", ...vars })[name],
  outbox: null, limit: async () => true, signal: null, app: null, assets: null,
}, undefined);

function build(extra = {}, seen = []) {
  const runtime = {
    step: { Fail, Accepted },
    run: async () => [],
    invoke: async (s) => { seen.push(s); return [{ done: true }]; },
    resolveSession: async () => null,
  };
  return http({
    c, registry: [guarded, open], attached: [], Ok, Error: Er, hosts: { api: "API_HOST" }, runtime, roles: {}, ports: {},
    accepted: {}, args: {}, modules: {}, phaseGates: {}, challenge, ...extra,
  });
}

// siteverify の偽。`answer` は (url, form) -> Response か投げる関数。呼ばれた送りを `calls` に積む
let calls = [];
function siteverify(answer) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    const form = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
    calls.push({ url: String(url), form, signal: Boolean(init?.signal) });
    return answer(String(url), form);
  };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const passing = (more = {}) => () => json({ success: true, action: "note_create", hostname: "www.app.test", score: 0.9, ...more });

async function logged(fn) {
  const logs = [];
  const before = console.error;
  const beforeLog = console.log;
  const push = (...items) => logs.push(items.length === 1 ? (() => { try { return JSON.parse(items[0]); } catch { return String(items[0]); } })() : items.map(String).join(" "));
  console.error = push;
  console.log = push;
  try { return { value: await fn(), logs }; } finally { console.error = before; console.log = beforeLog; }
}

// 要求を検査 8〜10 に通す(decode → judge → execute)。応答と、Service に届いた s と log
async function send(h, { rec = guarded, body = { title: "t", challenge: TOKEN }, provider = "turnstile", secrets, vars, headers = {}, more = {} } = {}, seen) {
  const request = new Request("https://api.app.test" + rec.path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const s = { request, url: new URL(request.url), target: targetWith(provider, secrets, vars), trace: [], setCookies: [], pathArgs: {}, entry, record: rec,
    hosts: ["api.app.test", "www.app.test:443"], at: "2026-11-12T00:00:00.000Z", ...more };
  const { value, logs } = await logged(async () => {
    for (const stage of [h.decode, h.judge]) {
      const passed = await stage(s);
      if (passed instanceof Er) return passed[0];
    }
    return h.execute(s);
  });
  const text = await value.text();
  return { s, status: value.status, headers: value.headers, text, body: text ? JSON.parse(text) : null, logs, invoked: seen ? seen.length : null };
}

async function pass() {
  for (const [provider, url] of [["turnstile", TURNSTILE], ["recaptcha", RECAPTCHA]]) {
    const seen = [];
    const h = build({}, seen);
    siteverify(passing());
    let got = await send(h, { provider }, seen);
    check(`${provider}: a passing token runs the Service`, got.status === 200 && seen.length === 1, got);
    check(`${provider}: posts secret and token to the provider's siteverify with a timeout`, calls.length === 1 && calls[0].url === url && calls[0].form.secret === SECRET && calls[0].form.response === TOKEN && calls[0].signal, calls);
    siteverify(() => json({ success: false, "error-codes": ["invalid-input-response"] }));
    got = await send(h, { provider }, seen);
    check(`${provider}: a refused token is 400 invalid_argument (field challenge)`, got.status === 400 && got.body.code === "invalid_argument" && got.body.field === "challenge" && seen.length === 1, got);
    check(`${provider}: refused is one log line with the reason`, got.logs.length === 1 && got.logs[0].yumemi === "challenge.rejected" && got.logs[0].provider === provider && got.logs[0].reason === "token" && got.logs[0].service === "note_create", got.logs);
    siteverify(() => json({ success: false, "error-codes": ["timeout-or-duplicate"] }));
    got = await send(h, { provider }, seen);
    check(`${provider}: a spent token is 400`, got.status === 400 && got.body.field === "challenge", got);
    siteverify(passing({ action: "signup" }));
    got = await send(h, { provider }, seen);
    check(`${provider}: another action is 400`, got.status === 400 && got.logs[0]?.reason === "action" && seen.length === 1, got);
    siteverify(passing({ action: undefined }));
    got = await send(h, { provider }, seen);
    check(`${provider}: no action with a real key is 400`, got.status === 400 && got.logs[0]?.reason === "action", got);
    siteverify(passing({ hostname: "evil.test" }));
    got = await send(h, { provider }, seen);
    check(`${provider}: a hostname outside the entries is 400`, got.status === 400 && got.logs[0]?.reason === "hostname" && seen.length === 1, got);
    siteverify(passing({ hostname: "API.APP.TEST" }));
    got = await send(h, { provider }, seen);
    check(`${provider}: an entry host passes (case, port dropped)`, got.status === 200 && seen.length === 2, got);
  }
  const seen = [];
  const h = build({}, seen);
  siteverify(passing({ score: 0.3 }));
  let got = await send(h, { provider: "recaptcha" }, seen);
  check("recaptcha: a score under 0.5 is 400", got.status === 400 && got.logs[0]?.reason === "score", got);
  siteverify(passing({ score: undefined }));
  got = await send(h, { provider: "recaptcha" }, seen);
  check("recaptcha: no score with a real key is 400", got.status === 400 && got.logs[0]?.reason === "score", got);
  siteverify(passing({ score: undefined }));
  got = await send(h, { provider: "turnstile" }, seen);
  check("turnstile: no score is fine", got.status === 200, got);
}

// 試験用の秘密:印(vars `YUMEMI_CHALLENGE_TEST=1`)のある指し先でだけ、hostname を見ず、action が無くても通す(action が違えば断る)
async function testkey() {
  const seen = [];
  const h = build({}, seen);
  const turnstileTest = { CHALLENGE_SECRET: "1x0000000000000000000000000000000AA" };
  const recaptchaTest = { CHALLENGE_SECRET: "6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe" };
  const mark = { YUMEMI_CHALLENGE_TEST: "1" };
  for (const [provider, secrets] of [["turnstile", turnstileTest], ["recaptcha", recaptchaTest]]) {
    for (const [name, vars] of [["no mark", {}], ["a mark other than 1", { YUMEMI_CHALLENGE_TEST: "true" }]]) {
      siteverify(passing());
      const got = await send(h, { provider, secrets, vars }, seen);
      const line = JSON.stringify(got.logs);
      check(`${provider} test secret with ${name}: 503 upstream_unavailable (key), one line, no siteverify`,
        got.status === 503 && got.body.code === "upstream_unavailable" && got.body.connector === "challenge" && calls.length === 0
        && got.logs.length === 1 && got.logs[0].yumemi === "challenge.unavailable" && got.logs[0].reason === "key" && got.logs[0].provider === provider
        && !line.includes(secrets.CHALLENGE_SECRET) && !line.includes(TOKEN), got);
    }
  }
  check("the Service never ran for a test secret without the mark", seen.length === 0, seen.length);
  siteverify(() => json({ success: true, hostname: "example.com" }));
  let got = await send(h, { provider: "turnstile", secrets: turnstileTest, vars: mark }, seen);
  check("turnstile test secret with the mark: example.com and no action pass", got.status === 200 && seen.length === 1, got);
  check("turnstile test secret with the mark: one challenge.test_key line", got.logs.length === 1 && got.logs[0].yumemi === "challenge.test_key" && got.logs[0].provider === "turnstile" && got.logs[0].service === "note_create"
    && !JSON.stringify(got.logs).includes(TOKEN) && !JSON.stringify(got.logs).includes(turnstileTest.CHALLENGE_SECRET), got.logs);
  siteverify(() => json({ success: true, hostname: "testkey.google.com" }));
  got = await send(h, { provider: "recaptcha", secrets: recaptchaTest, vars: mark }, seen);
  check("recaptcha test secret with the mark: testkey.google.com, no action and no score pass, one test_key line",
    got.status === 200 && got.logs.length === 1 && got.logs[0].yumemi === "challenge.test_key" && got.logs[0].provider === "recaptcha", got);
  siteverify(() => json({ success: true, action: "signup", hostname: "example.com" }));
  got = await send(h, { provider: "turnstile", secrets: turnstileTest, vars: mark }, seen);
  check("test secret with the mark: another action is still 400 (no test_key line)", got.status === 400 && got.logs.length === 1 && got.logs[0].reason === "action", got);
  siteverify(() => json({ success: false, "error-codes": ["invalid-input-response"] }));
  got = await send(h, { provider: "turnstile", secrets: { CHALLENGE_SECRET: "2x0000000000000000000000000000000AA" }, vars: mark }, seen);
  check("turnstile always-fails test secret with the mark: 400", got.status === 400 && got.logs.length === 1 && got.logs[0].reason === "token", got);
  // 印は本物の秘密の確かめを緩めない
  siteverify(passing({ hostname: "evil.test" }));
  got = await send(h, { provider: "turnstile", vars: mark }, seen);
  check("a real secret with the mark still checks the hostname", got.status === 400 && got.logs.length === 1 && got.logs[0].reason === "hostname", got);
  siteverify(passing({ score: 0.1 }));
  got = await send(h, { provider: "recaptcha", vars: mark }, seen);
  check("a real secret with the mark still checks the score", got.status === 400 && got.logs[0]?.reason === "score", got);
  siteverify(passing());
  got = await send(h, { provider: "turnstile", vars: mark }, seen);
  check("a real secret with the mark: no test_key line", got.status === 200 && got.logs.length === 0, got);
}

// 順:冪等の記録の引き → 人の確かめ → Service。記録の DB は Map の偽(`framework/idempotency_find`・`_repair`)
async function order() {
  const records = new Map();
  const seen = [];
  const runtime = {
    step: { Fail, Accepted },
    run: async (_db, name, params) => {
      if (name === "framework/idempotency_find") { const row = records.get(params[0] + "\n" + params[1]); return row ? [row] : []; }
      if (name === "framework/idempotency_repair") { records.get(params[0] + "\n" + params[1]).result = params[2]; return []; }
      return [];
    },
    // 書きと同じ transaction で記録を置く形。`recorded` を空にして、応答の字は repair で埋める
    invoke: async (s) => {
      seen.push(s);
      if (s.idempotency) { records.set(s.idempotency.party + "\n" + s.idempotency.key, { request_hash: s.idempotency.hash, result: null }); s.idempotency.recorded = {}; }
      return [{ done: true }];
    },
    resolveSession: async () => null,
  };
  const h = build({ runtime }, seen);
  const secrets = { CHALLENGE_SECRET: SECRET, IDEMPOTENCY_HASH_KEY: "k".repeat(40) };
  const keyed = (key, token) => ({ secrets, headers: { "idempotency-key": key }, body: { title: "t", challenge: token } });
  siteverify(passing());
  const first = await send(h, keyed("retry-1", TOKEN), seen);
  check("the first keyed request passes siteverify once and runs the Service", first.status === 200 && calls.length === 1 && seen.length === 1 && records.size === 1, first);
  siteverify(() => json({ success: false, "error-codes": ["timeout-or-duplicate"] }));
  let got = await send(h, keyed("retry-1", TOKEN), seen);
  check("a retry with the same Idempotency-Key replays the stored response without siteverify (spent token)",
    got.status === 200 && got.headers.get("idempotency-replayed") === "true" && got.text === first.text && calls.length === 0 && seen.length === 1, got);
  got = await send(h, keyed("retry-1", "another-token-0000"), seen);
  check("a retry with the same key and another token also replays (the token is not in the hash)",
    got.status === 200 && got.headers.get("idempotency-replayed") === "true" && calls.length === 0 && seen.length === 1, got);
  siteverify(() => json({ success: false, "error-codes": ["invalid-input-response"] }));
  got = await send(h, keyed("retry-2", "bad-token-0000"), seen);
  check("a refused first request is 400 and leaves no record", got.status === 400 && got.body.field === "challenge" && calls.length === 1 && seen.length === 1 && records.size === 1, got);
  siteverify(passing());
  got = await send(h, keyed("retry-2", "fresh-token-0000"), seen);
  check("after a 400 the same key with a fresh token passes and runs the Service",
    got.status === 200 && got.headers.get("idempotency-replayed") === null && calls.length === 1 && calls[0].form.response === "fresh-token-0000" && seen.length === 2 && records.size === 2, got);
}

async function closed() {
  const seen = [];
  const h = build({}, seen);
  const cases = [
    ["unreachable", () => { throw new TypeError("fetch failed https://challenges.cloudflare.com " + TOKEN); }, "unreachable"],
    ["timeout", () => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); }, "timeout"],
    ["a 5xx answer", () => new Response("bad gateway", { status: 502 }), "status_502"],
    ["an unreadable answer", () => new Response("<html>", { status: 200 }), "unreadable"],
    ["an answer without success", () => json({ ok: true }), "unreadable"],
    ["invalid-input-secret", () => json({ success: false, "error-codes": ["invalid-input-secret"] }), "key"],
    ["missing-input-secret", () => json({ success: false, "error-codes": ["missing-input-secret"] }), "key"],
    ["internal-error", () => json({ success: false, "error-codes": ["internal-error"] }), "key"],
  ];
  for (const provider of ["turnstile", "recaptcha"]) {
    for (const [name, answer, reason] of cases) {
      siteverify(answer);
      const got = await send(h, { provider }, seen);
      const line = JSON.stringify(got.logs);
      check(`${provider}: ${name} is 503 upstream_unavailable and one line (${reason})`,
        got.status === 503 && got.body.code === "upstream_unavailable" && got.body.connector === "challenge" && got.logs.length === 1
        && got.logs[0].yumemi === "challenge.unavailable" && got.logs[0].reason === reason && got.logs[0].provider === provider && !line.includes(TOKEN) && !line.includes(SECRET), got);
    }
  }
  siteverify(passing());
  let got = await send(h, { secrets: {} }, seen);
  check("no secret: 503 and no siteverify", got.status === 503 && got.logs[0]?.reason === "secret_missing" && calls.length === 0, got);
  got = await send(h, { secrets: "throw" }, seen);
  check("an unreadable secret: 503", got.status === 503 && got.logs[0]?.reason === "secret_unreadable" && calls.length === 0, got);
  got = await send(h, { provider: "hcaptcha" }, seen);
  check("an unknown provider name: 503, the value is not logged", got.status === 503 && got.logs[0]?.reason === "provider_unknown" && got.logs[0].provider === null && !JSON.stringify(got.logs).includes("hcaptcha") && calls.length === 0, got);
  got = await send(h, { provider: null }, seen);
  check("no provider value: 503", got.status === 503 && got.logs[0]?.reason === "provider_missing" && calls.length === 0, got);
  check("the Service never ran while closed", seen.length === 0, seen.length);
}

async function token() {
  const seen = [];
  const h = build({}, seen);
  siteverify(passing());
  const got = await send(h, {}, seen);
  const s = seen[0];
  check("the Service's Args carry no token", got.status === 200 && JSON.stringify(s.args.fields) === JSON.stringify(["t"]), s?.args);
  check("rawArgs (the idempotency hash) has no token field", s && !("challenge" in s.rawArgs) && JSON.stringify(s.rawArgs) === JSON.stringify({ title: "t" }), s?.rawArgs);
  check("the token is not on s", s && !JSON.stringify(Object.keys(s)).includes("challenge") && !Object.values(s).some((v) => v === TOKEN), Object.keys(s ?? {}));
  const args = [];
  const before = build({ hooks: { args_before: (_name, raw) => args.push({ ...raw }), judge: (x) => args.push(JSON.stringify(Object.keys(x))) } }, []);
  siteverify(passing());
  await send(before, {}, []);
  check("★ args_before and judge do not see the token", !JSON.stringify(args).includes(TOKEN) && !("challenge" in args[0]), args);
  for (const [name, answer] of [["refused", () => json({ success: false, "error-codes": ["invalid-input-response"] })], ["closed", () => { throw new TypeError(TOKEN); }], ["passed", passing()]]) {
    siteverify(answer);
    const r = await send(h, {}, []);
    check(`no token in the logs (${name})`, !JSON.stringify(r.logs).includes(TOKEN), r.logs);
  }
  siteverify(passing());
  let r = await send(h, { body: { title: "t" } }, []);
  check("no token: 400 field challenge, no siteverify", r.status === 400 && r.body.field === "challenge" && calls.length === 0 && r.logs[0]?.reason === "token_missing", r);
  r = await send(h, { body: { title: "t", challenge: "" } }, []);
  check("an empty token: 400", r.status === 400 && calls.length === 0, r);
  r = await send(h, { body: { title: "t", challenge: 42 } }, []);
  check("a token that is not a string: 400", r.status === 400 && calls.length === 0, r);
  r = await send(h, { body: { title: "t", challenge: "x".repeat(2049) } }, []);
  check("a token over 2048: 400", r.status === 400 && calls.length === 0, r);
  // MCP:arguments の欄も外す
  const mcpSeen = [];
  const m = build({}, mcpSeen);
  siteverify(passing());
  const t = { request: new Request("https://api.app.test/api/_yumemi/mcp", { method: "POST" }), url: new URL("https://api.app.test/api/_yumemi/mcp"), target: targetWith(),
    trace: [], setCookies: [], pathArgs: {}, entry, record: guarded, hosts: ["www.app.test"], at: "2026-11-12T00:00:00.000Z", mcp: { arguments: { title: "t", challenge: TOKEN } } };
  await m.decode(t); await m.judge(t);
  const response = await m.execute(t);
  check("MCP: the token is taken from the arguments", response.status === 200 && calls[0]?.form.response === TOKEN && !("challenge" in mcpSeen[0].rawArgs), { status: response.status, raw: mcpSeen[0]?.rawArgs });
}

async function swap() {
  const h = build({}, []);
  siteverify(passing());
  await send(h, { provider: "turnstile" }, []);
  const first = calls[0]?.url;
  siteverify(passing());
  await send(h, { provider: "recaptcha" }, []);
  const second = calls[0]?.url;
  check("the env value picks the provider per target (turnstile -> recaptcha)", first === TURNSTILE && second === RECAPTCHA, { first, second });
}

async function plain() {
  const seen = [];
  const h = build({}, seen);
  siteverify(() => { throw new Error("must not be called"); });
  let got = await send(h, { rec: open, body: { title: "t", challenge: TOKEN } }, seen);
  check("a Service without Challenged keeps the field and never calls siteverify", got.status === 200 && calls.length === 0 && seen[0].rawArgs.challenge === TOKEN, got);
  const none = [];
  const without = build({ challenge: undefined }, none);
  got = await send(without, { rec: open, body: { title: "t", challenge: TOKEN } }, none);
  check("a spec without challenge: the same as before", got.status === 200 && calls.length === 0 && none[0].rawArgs.challenge === TOKEN, got);
  got = await send(without, { rec: guarded }, none);
  check("Challenged without a challenge in the spec: closed (503)", got.status === 503 && got.logs[0]?.reason === "undeclared" && calls.length === 0, got);
}

async function p0001() {
  const raised = (code = "title_taken", more = {}) => Object.assign(new Error(code), { code: "P0001", ...more });
  const table = { status: { title_taken: 409 }, services: { note_create: { not_unique: 410 } }, constraints: {} };
  const answer = async (extra, error, rec = guarded) => {
    const h = build(extra);
    const { value: response } = await logged(async () => h.failure({ trace: [], setCookies: [], target: targetWith(), record: rec }, error));
    return { status: response.status, body: await response.json() };
  };
  let got = await answer({ failures: table }, raised());
  check("P0001 reads failures.status", got.status === 409 && got.body.code === "title_taken", got);
  got = await answer({ failures: table }, raised("not_unique"));
  check("P0001 reads failures.services (ServiceStatus)", got.status === 410 && got.body.code === "not_unique", got);
  got = await answer({ hooks: { failure_status: (_service, code) => code === "title_taken" ? 418 : undefined } }, raised());
  check("P0001 reads ★ failure_status without a table", got.status === 418, got);
  got = await answer({}, raised());
  check("P0001 without a table nor hook: 422 as before", got.status === 422 && got.body.code === "title_taken", got);
  got = await answer({ failures: table }, raised("title_taken", { status: 400 }));
  check("a status already on the error wins", got.status === 400, got);
  got = await answer({ failures: table }, Object.assign(new Error("Title Taken"), { code: "P0001" }));
  check("a P0001 message that is not a code stays 503 unavailable", got.status === 503 && got.body.code === "unavailable", got);
}

const which = process.argv[2];
const cases = { pass, testkey, order, closed, token, switch: swap, plain, p0001 };
await cases[which]();
console.log(out.join("\n"));
