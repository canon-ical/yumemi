// yumemi-016-b9(0.16.0 B9)── 申告をアカウントの同意で満たす(`ConsentDeclaration`)。`yumemi_016_b9_test_ffi.mjs` が
// `node test/yumemi_016_b9_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。
// `read`:申告の読み ── 匿名は cookie だけ、session の主体がいるブラウザの要求は同意だけ、API key・MCP は cookie だけ。`consent` の無い申告は前のまま。
// `hook`:★ の `judge` は写しの後に走り、上書きできる。
// `bake`:session の読みが同意を持つアカウントの cookie に申告を焼き直す(`Set-Cookie` と `framework/browser` の行)。焼かない場合。
//   印と欄は ★ の前の cookie から(★ が s.browser を替えても)。★ の `consent_bake` が偽を返せば焼かない。
// `fail`:焼けない(DB・鍵)とき応答はそのまま、log は 1 行で値を出さない。鍵が無ければ行も書かない。
// `plain`:`consent` の無い browser の宣言では s.browser も応答も前と同じ。
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");
const { target } = await import("../build/dev/javascript/yumemi/yumemi/server/target.mjs");

class Ok { constructor(value) { this[0] = value; } }
class Er { constructor(value) { this[0] = value; } }
class Args { constructor(...fields) { this.fields = fields; } }
const c = {
  tag: (value) => value?.tag ?? (typeof value === "string" ? value : undefined), None: class {}, Some: class {}, toList: (items) => items,
  checked: (value) => value, scalar: {}, parse: (_scalar, value) => value, encode: (value) => value ?? null,
};
const longKey = "k".repeat(32);
const targetWith = (secrets = { BK: longKey }) => target({
  after: null,
  secret: async (name) => secrets[name] ?? null,
  vars: (name) => ({ COOKIE_DOMAIN: "app.test" })[name],
  outbox: null, limit: async () => true, signal: null, app: null, assets: null,
}, undefined);
const adult = { kind: "adult", claim: "adult_declared_at", maxAgeDays: 395, consent: "adult" };
const region = { kind: "region", claim: "region_declared_at", maxAgeDays: 30 };
const consented = { cookie: "_fx", binding: "BK", maxAgeDays: 400, declarations: [adult, region] };
const plain = { cookie: "_fx", binding: "BK", maxAgeDays: 400, declarations: [{ kind: "adult", claim: "adult_declared_at", maxAgeDays: 395 }, region] };
const allow = [{ who: { tag: "anyone" }, at: { tag: "any_phase" }, owner: { tag: "no_owner" } }];
const reading = { name: "page_read", method: "GET", path: "/api/page", module: { Args, effect: { tag: "read" }, service: { allow }, requires: [{ tag: "declared", kind: "adult" }] } };
const session = { name: "session_read", method: "GET", path: "/api/session", who: "anyone" };
const browserEntry = { name: "www", credential: null };
const keyEntry = { name: "api", credential: { tag: "api_key", per_minute: 60 } };

function build(browserCookie, { calls = [], hooks = {}, run } = {}) {
  const runtime = { run: run ?? (async (_db, key, args) => { calls.push([key, args]); return []; }), resolveSession: async () => null };
  return http({
    c, registry: [], attached: [], Ok, Error: Er, hosts: {}, runtime, roles: { session_read: ["read_session"] }, ports: {},
    accepted: {}, args: {}, modules: {}, phaseGates: {}, browserCookie, hooks, entryCredential: (entry) => entry.credential,
  });
}
const at = "2026-11-12T00:00:00.000Z";
const id = "0123456789abcdef0123456789abcdef";
// cookie の字(申告 `claims` を持つ印)と、それを確かめた s.browser
async function cookieOf(h, claims) {
  const raw = await h.signBrowser(targetWith(), id, claims);
  return { raw, browser: await h.verifyBrowser(targetWith(), raw, at) };
}
const resolvedWith = (kinds, more = {}) => ({ party: 7, subject_kind: null, consents: kinds.map((kind) => ({ kind, subject: null })), suspended: false, ...more });
async function judged(h, { entry = browserEntry, resolved = null, browser = null, medium, record = reading }) {
  const s = { target: targetWith(), trace: [], setCookies: [], at, entry, resolved, browser, args: {}, record, ...(medium ? { medium } : {}) };
  const outcome = await h.judge(s);
  return { s, status: outcome instanceof Ok ? 200 : outcome[0].status, body: outcome instanceof Ok ? null : await outcome[0].json() };
}
async function logged(fn) {
  const logs = [];
  const before = console.error;
  console.error = (...items) => logs.push(items.length === 1 ? (() => { try { return JSON.parse(items[0]); } catch { return String(items[0]); } })() : items.map(String).join(" "));
  try { return { value: await fn(), logs }; } finally { console.error = before; }
}

async function read() {
  const h = build(consented);
  const held = await cookieOf(h, { adult_declared_at: at });
  const none = await cookieOf(h, {});
  let got = await judged(h, { browser: held.browser });
  check("anonymous with the declaration in the cookie: passes", got.status === 200, got);
  got = await judged(h, { browser: none.browser });
  check("anonymous without it: 403 declaration_missing", got.status === 403 && got.body.code === "declaration_missing" && got.body.declaration === "adult", got);
  got = await judged(h, { browser: null, resolved: resolvedWith(["adult"]) });
  check("signed in with the consent and no cookie: passes", got.status === 200 && got.s.browser?.declared?.adult === true, got);
  got = await judged(h, { browser: none.browser, resolved: resolvedWith(["adult", "use"]) });
  check("signed in with the consent and a cookie without it: passes", got.status === 200, got);
  got = await judged(h, { browser: held.browser, resolved: resolvedWith(["use"]) });
  check("signed in without the consent, an old declaration in the cookie: 403 declaration_missing", got.status === 403 && got.body.code === "declaration_missing", got);
  check("the cookie's own reading is kept for the bake", got.s.browserHeld?.declared?.adult === true && got.s.browserHeld.id === id && got.s.browser.id === id, got.s);
  got = await judged(h, { browser: null, resolved: resolvedWith(["use"]) });
  check("signed in without the consent and no cookie: s.browser stays null", got.status === 403 && got.s.browser === null, got.s.browser);
  got = await judged(h, { entry: keyEntry, browser: null, resolved: resolvedWith(["adult"]) });
  check("API key with the consent: the cookie only (403)", got.status === 403 && got.s.browserHeld === undefined, got);
  got = await judged(h, { entry: keyEntry, browser: held.browser, resolved: resolvedWith([]) });
  check("API key without the consent and a declared cookie: the cookie only (passes)", got.status === 200, got);
  got = await judged(h, { browser: null, resolved: resolvedWith(["adult"]), medium: "mcp" });
  check("MCP with the consent: the cookie only (403)", got.status === 403, got);
  // `consent` の無い申告(region)は同意の読みに入らない
  const regionHeld = await cookieOf(h, { region_declared_at: at });
  got = await judged(h, { browser: regionHeld.browser, resolved: resolvedWith([]), record: { ...reading, module: { ...reading.module, requires: [{ tag: "declared", kind: "region" }] } } });
  check("a declaration without consent still reads the cookie when signed in", got.status === 200 && got.s.browser.declared.region === true && !got.s.browser.declared.adult, got);
}

async function hook() {
  const seen = [];
  const h = build(consented, { hooks: { judge: (s) => {
    seen.push(s.browser?.declared?.adult ?? false);
    if (s.entry.name === "console") s.browser = { ...(s.browser ?? { id: null, claims: {} }), declared: { ...(s.browser?.declared ?? {}), adult: true } };
  } } });
  let got = await judged(h, { entry: { name: "console", credential: null }, browser: null, resolved: resolvedWith([]) });
  check("★ judge runs after the mapping and can satisfy the declaration", got.status === 200 && seen[0] === false, { got, seen });
  got = await judged(h, { entry: browserEntry, browser: null, resolved: resolvedWith(["adult"]) });
  check("★ judge sees the account's reading", got.status === 200 && seen[1] === true, seen);
}

async function executed(h, { resolved, browser, entry = browserEntry }) {
  const { s } = await judged(h, { entry, resolved, browser, record: session });
  const response = await h.execute(s);
  return { s, response, body: await response.json(), cookies: response.headers.getSetCookie?.() ?? [] };
}

async function bake() {
  let calls = [];
  let h = build(consented, { calls });
  let got = await executed(h, { resolved: resolvedWith(["adult"]), browser: null });
  const set = got.cookies.find((line) => line.startsWith("_fx="));
  check("no cookie: one Set-Cookie for the browser", got.cookies.length === 1 && Boolean(set) && set.includes("Domain=app.test") && set.includes("Max-Age=" + 400 * 86400), got.cookies);
  const raw = set?.slice(4, set.indexOf(";"));
  const verified = await h.verifyBrowser(targetWith(), raw, at);
  check("the baked cookie holds the declaration", verified?.declared?.adult === true && /^[0-9a-f]{32}$/.test(verified.id), verified);
  check("a framework/browser row with the new id and the kind", calls.length === 1 && calls[0][0] === "framework/browser" && calls[0][1][0] === verified?.id && calls[0][1][1] === at && calls[0][1][2] === "adult", calls);
  check("the response says declared", got.body.declared?.adult === true && got.body.consents?.adult === true, got.body);
  // 印があれば保ち、他の申告の欄も残す
  calls = [];
  h = build(consented, { calls });
  const regionHeld = await cookieOf(h, { region_declared_at: at });
  got = await executed(h, { resolved: resolvedWith(["adult"]), browser: regionHeld.browser });
  const kept = await h.verifyBrowser(targetWith(), got.cookies[0]?.slice(4, got.cookies[0].indexOf(";")), at);
  check("an existing cookie keeps its id and its other declarations", kept?.id === id && kept.declared.adult === true && kept.declared.region === true && calls[0]?.[1]?.[0] === id, { kept, calls });
  // ★ が `s.browser` を null にしても、id と claims を落として置き換えても、印と他の申告の欄は ★ の前の cookie から取る
  for (const [label, judge] of [
    ["null", (s) => { s.browser = null; }],
    ["replaced", (s) => { s.browser = { id: null, claims: {}, declared: { ...(s.browser?.declared ?? {}) } }; }],
    ["mutated", (s) => { if (s.browser) { s.browser.id = null; delete s.browser.claims.region_declared_at; } }],
  ]) {
    calls = [];
    h = build(consented, { calls, hooks: { judge } });
    got = await executed(h, { resolved: resolvedWith(["adult"]), browser: (await cookieOf(h, { region_declared_at: at })).browser });
    const after = await h.verifyBrowser(targetWith(), got.cookies[0]?.slice(4, got.cookies[0].indexOf(";")), at);
    check("★ judge sets s.browser " + label + ": the bake keeps the cookie's id and region", after?.id === id && after.declared.adult === true && after.declared.region === true && calls.length === 1 && calls[0][1][0] === id, { after, calls });
  }
  // ★ の `consent_bake` が偽を返せば焼かない(musearch の店の session の除き)。真なら焼く。既定は焼く(上の件)
  const seenKinds = [];
  calls = [];
  h = build(consented, { calls, hooks: { consent_bake: (s, kinds) => { seenKinds.push(kinds); return s.resolved?.subject_kind !== "store"; } } });
  got = await executed(h, { resolved: resolvedWith(["adult"], { subject_kind: "store", subject_id: 3 }), browser: null });
  check("★ consent_bake returns false (a store session with the consent): no Set-Cookie, no row", got.cookies.length === 0 && calls.length === 0 && got.body.party === 7, { cookies: got.cookies, calls });
  check("★ consent_bake gets the kinds to bake", JSON.stringify(seenKinds[0]) === JSON.stringify(["adult"]), seenKinds);
  got = await executed(h, { resolved: resolvedWith(["adult"], { subject_kind: "muse", subject_id: 4 }), browser: null });
  check("★ consent_bake returns true: bakes", got.cookies.length === 1 && calls.length === 1, { cookies: got.cookies, calls });
  calls = [];
  got = await executed(h, { resolved: resolvedWith(["adult"]), browser: (await cookieOf(h, { adult_declared_at: at })).browser });
  check("★ consent_bake is not called when nothing is to bake", seenKinds.length === 2 && calls.length === 0, seenKinds);
  // ★ の consent_bake は ★ judge の後に呼ばれる
  const order = [];
  h = build(consented, { hooks: { judge: () => { order.push("judge"); }, consent_bake: () => { order.push("consent_bake"); return true; } } });
  await executed(h, { resolved: resolvedWith(["adult"]), browser: null });
  check("★ consent_bake runs after ★ judge", JSON.stringify(order) === JSON.stringify(["judge", "consent_bake"]), order);
  // 焼かない場合
  calls = [];
  h = build(consented, { calls });
  const adultHeld = await cookieOf(h, { adult_declared_at: at });
  got = await executed(h, { resolved: resolvedWith(["adult"]), browser: adultHeld.browser });
  check("the cookie already holds it: no Set-Cookie, no row", got.cookies.length === 0 && calls.length === 0, { cookies: got.cookies, calls });
  got = await executed(h, { resolved: resolvedWith(["use"]), browser: null });
  check("no consent: no Set-Cookie, no row", got.cookies.length === 0 && calls.length === 0 && got.body.declared?.adult === undefined, got.body);
  got = await executed(h, { resolved: null, browser: null });
  check("anonymous: no Set-Cookie", got.cookies.length === 0 && got.body.anonymous === true, got.body);
  got = await executed(h, { entry: keyEntry, resolved: resolvedWith(["adult"]), browser: null });
  check("API key: no Set-Cookie", got.cookies.length === 0 && calls.length === 0, got.cookies);
  // 主体が同意を持てない種(店の session)── ★ が申告を満たしても、同意の行が無ければ焼かない
  h = build(consented, { calls, hooks: { judge: (s) => { if (s.resolved?.subject_kind === "store") s.browser = { ...(s.browser ?? { id: null, claims: {} }), declared: { adult: true } }; } } });
  got = await executed(h, { resolved: resolvedWith(["use"], { subject_kind: "store", subject_id: 3 }), browser: null });
  check("★ satisfied a store session without the consent: no Set-Cookie, no row", got.cookies.length === 0 && calls.length === 0 && got.body.declared?.adult === true, { body: got.body, calls });
}

async function fail() {
  const h = build(consented, { run: async () => { throw new Error("db down 090-1234-5678"); } });
  let got = await logged(() => executed(h, { resolved: resolvedWith(["adult"]), browser: null }));
  check("a DB failure: 200 and no Set-Cookie", got.value.response.status === 200 && got.value.cookies.length === 0 && got.value.body.party === 7, got.value.body);
  check("a DB failure: one line without the value", got.logs.length === 1 && got.logs[0].yumemi === "browser.consent_bake_failed" && !JSON.stringify(got.logs).includes("090"), got.logs);
  const keylessCalls = [];
  const keyless = build(consented, { calls: keylessCalls });
  const s = { target: targetWith({}), trace: [], setCookies: [], at, entry: browserEntry, resolved: resolvedWith(["adult"]), browser: null, args: {}, record: session };
  got = await logged(async () => { await keyless.judge(s); const response = await keyless.execute(s); return { response, body: await response.json() }; });
  check("no browser key: 200 and no Set-Cookie", got.value.response.status === 200 && (got.value.response.headers.getSetCookie?.() ?? []).length === 0 && got.value.body.party === 7, got.value.body);
  check("no browser key: one line (browser.key_missing)", got.logs.length === 1 && got.logs[0].yumemi === "browser.key_missing", got.logs);
  check("no browser key: no framework/browser row", keylessCalls.length === 0, keylessCalls);
}

async function plainCase() {
  const calls = [];
  const h = build(plain, { calls });
  const held = await cookieOf(h, { adult_declared_at: at });
  let got = await judged(h, { browser: held.browser, resolved: resolvedWith([]) });
  check("undeclared consent: a signed-in cookie declaration passes as before", got.status === 200 && got.s.browser === held.browser && got.s.browserHeld === undefined, got);
  got = await judged(h, { browser: null, resolved: resolvedWith(["adult"]) });
  check("undeclared consent: the account's consents do not declare", got.status === 403, got);
  const run = await executed(h, { resolved: resolvedWith(["adult"]), browser: null });
  check("undeclared consent: the session read sets no cookie", run.cookies.length === 0 && calls.length === 0, run.cookies);
}

const which = process.argv[2];
const cases = { read, hook, bake, fail, plain: plainCase };
if (cases[which]) await cases[which]();
else check("known case", false, which);
console.log(out.join("\n"));
