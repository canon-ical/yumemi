// Verifies the Workers implementation of the `Target` contract (`target/workers.mjs`) using fake env and execution objects.
// Invoked by `yumemi_target_test_ffi.mjs` via `node test/yumemi_target_check.mjs`; prints one ok/NG line per check.
//
// 1. Secrets in three forms (string, `.get()`, absent) and `TargetError` (503, connector `'target'`) when unreadable.
// 2. `after` delegates to `waitUntil`, or is null when `waitUntil` is unavailable.
// 3. `limit` binding lookup (`RATELIMITS`, `API_RATE_LIMIT`, `ratelimits`; injected `rateLimiter` takes precedence).
// 4. `outbox.send` (`OUTBOX`), `signal` (DO `YUMEMI_LIVE`), and `app` (`APP`).
// 5. Runtime integration: missing `SECRET_HMAC` still throws, `sweep` skips claiming when `outbox` is absent,
//    `handlers` passes the same `Target` to `dispatch`/`sweep`/`consume` (skipping sweep without `waitUntil`),
//    and live signals are only sent when `waitUntil` is present.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers")
      return { url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {}", shortCircuit: true };
    return next(specifier, context);
  },
});

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const built = path.join(root, "build/dev/javascript/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const load = (file) => import(pathToFileURL(path.join(built, file)).href);
const caught = async (fn) => { try { await fn(); return null; } catch (error) { return error; } };

const { workersTarget, targetOf } = await load("yumemi/server/target/workers.mjs");
const { isTarget, envOf, TargetError } = await load("yumemi/server/target.mjs");
const live = await load("yumemi/server/live.mjs");
const { outbox } = await load("yumemi/server/outbox.mjs");
const { runtime } = await load("yumemi/server/runtime.mjs");
const { handlers } = await load("yumemi/server/worker.mjs");
const { purgeIdempotency } = await load("yumemi/server/cron.mjs");

// ── 1. secrets ────────────────────────────────────────────────────────────
{
  const t = workersTarget({ A: "plain-value", B: { get: async () => "stored-value" }, EMPTY: "", NULL_STORE: { get: async () => null } }, {});
  check("secret: a string env value is the secret", await t.secret("A") === "plain-value");
  check("secret: a Secret Store binding is read with .get()", await t.secret("B") === "stored-value");
  check("secret: an absent name is null", await t.secret("MISSING") === null);
  check("secret: an empty string and a store returning null are null", await t.secret("EMPTY") === null && await t.secret("NULL_STORE") === null);
  const thrown = await caught(() => workersTarget({ S: { get: async () => { throw new Error("secret not found"); } } }).secret("S"));
  check("secret: a store that throws is TargetError('secret_unreadable'), 503, connector 'target'",
    thrown instanceof TargetError && thrown.code === "secret_unreadable" && thrown.status === 503 && thrown.connector === "target" && thrown.cause?.message === "secret not found", String(thrown));
  const odd = await caught(() => workersTarget({ S: { get: async () => 42 } }).secret("S"));
  const shapeless = await caught(() => workersTarget({ S: { put() {} } }).secret("S"));
  check("secret: a non-string value and a binding without .get() are unreadable", odd?.code === "secret_unreadable" && shapeless?.code === "secret_unreadable", [String(odd), String(shapeless)]);
  const v = workersTarget({ HOST: "www.test", N: 48, B: true, O: { get() {} } });
  check("vars: strings as they are, numbers and booleans as strings, bindings and absent names undefined",
    v.vars("HOST") === "www.test" && v.vars("N") === "48" && v.vars("B") === "true" && v.vars("O") === undefined && v.vars("NONE") === undefined);
}

// ── 2. after ──────────────────────────────────────────────────────────────
{
  const waited = [];
  const t = workersTarget({}, { waitUntil: (p) => waited.push(p) });
  const work = Promise.resolve(1);
  t.after(work);
  check("after: hands the work to execution.waitUntil", waited.length === 1 && waited[0] === work);
  check("after: null when the execution has no waitUntil (and when there is no execution)", workersTarget({}, {}).after === null && workersTarget({}).after === null);
}

// ── 3. limit ──────────────────────────────────────────────────────────────
{
  const seen = [];
  const limiter = (result) => ({ async limit(input) { seen.push(input); return result; } });
  check("limit: no binding counts nothing and allows", await workersTarget({}).limit("api_key", "k", 60) === true);
  check("limit: RATELIMITS {success:false} refuses, {success:true} allows, the key is passed as {key}",
    await workersTarget({ RATELIMITS: limiter({ success: false }) }).limit("api_key", "digest-1", 60) === false
    && await workersTarget({ RATELIMITS: limiter({ success: true }) }).limit("api_key", "digest-2", 60) === true
    && seen[0]?.key === "digest-1" && seen[1]?.key === "digest-2", seen);
  check("limit: API_RATE_LIMIT then ratelimits are found when RATELIMITS is absent; a false result refuses",
    await workersTarget({ API_RATE_LIMIT: limiter(false) }).limit("api_key", "k", 60) === false
    && await workersTarget({ ratelimits: limiter({ success: false }) }).limit("api_key", "k", 60) === false);
  check("limit: RATELIMITS wins over the other names, the injected rateLimiter wins over env",
    await workersTarget({ RATELIMITS: limiter({ success: true }), API_RATE_LIMIT: limiter(false) }).limit("api_key", "k", 60) === true
    && await workersTarget({ RATELIMITS: limiter({ success: true }) }, {}, { rateLimiter: limiter(false) }).limit("api_key", "k", 60) === false);
  const thrown = await caught(() => workersTarget({ RATELIMITS: { async limit() { throw new Error("down"); } } }).limit("api_key", "k", 60));
  check("limit: a binding that throws throws (the entry maps it to 503 rate_limit)", thrown?.message === "down", String(thrown));
}

// ── 4. outbox, signal, app ────────────────────────────────────────────────
{
  const sent = [];
  const t = workersTarget({ OUTBOX: { async send(message) { sent.push(message); } } });
  await t.outbox.send({ id: "row-1" });
  check("outbox: send goes to the OUTBOX binding as {id}", sent.length === 1 && sent[0].id === "row-1", sent);
  check("outbox: null without the binding", workersTarget({}).outbox === null && workersTarget({ OUTBOX: {} }).outbox === null);
  const calls = [];
  const ns = { idFromName: (name) => "id:" + name, get: (id) => ({ publish: async () => { calls.push(["publish", id]); return 2; }, fetch: async (request) => { calls.push(["fetch", id, request.headers.get(live.expHeader), request.headers.get(live.partyHeader)]); return new Response(null, { status: 204 }); } }) };
  const s = workersTarget({ YUMEMI_LIVE: ns });
  const sentCount = await s.signal.publish("note:1");
  const accepted = await s.signal.accept(new Request("https://www.test/_yumemi/live"), { to: "note:2", party: "p-1", exp: 1999999999 });
  check("signal: publish goes to the DO stub of idFromName(to), accept hands the socket request (exp, party) to it",
    sentCount === 2 && accepted.status === 204 && JSON.stringify(calls) === JSON.stringify([["publish", "id:note:1"], ["fetch", "id:note:2", "1999999999", "p-1"]]), calls);
  check("signal: null without the YUMEMI_LIVE binding", workersTarget({}).signal === null && workersTarget({ YUMEMI_LIVE: {} }).signal === null);
  const app = workersTarget({ APP: { fetch: async () => new Response("app") } });
  // `blobs`, `cache`, and `transform` are name-parameterized factories returning null when their bindings are absent.
  check("app: fetch goes to the APP binding; null without it; blobs, cache and transform give null without their bindings",
    await (await app.app.fetch(new Request("https://app.internal/x"))).text() === "app" && workersTarget({}).app === null && typeof app.blobs === "function" && app.blobs("MEDIA") === null && typeof app.cache === "function" && app.cache("MEDIA_CACHE") === null && typeof app.transform === "function" && app.transform("IMAGES") === null);
}

// ── 5. markers and runtime reads ──────────────────────────────────────────
{
  const env = { X: "1" };
  const t = workersTarget(env, {});
  check("target: marked as a Target, carries the env for x.env, frozen", isTarget(t) && !isTarget(env) && t[envOf] === env && Object.isFrozen(t));
  check("targetOf: a Target passes through, an env is wrapped", targetOf(t) === t && isTarget(targetOf(env)) && targetOf(env)[envOf] === env);

  const keyA = "k".repeat(32);
  const keys = await Promise.all([live.keyOf(workersTarget({})), live.keyOf(workersTarget({ YUMEMI_LIVE_KEY: "short" })),
    live.keyOf(workersTarget({ YUMEMI_LIVE_KEY: { get: async () => { throw new Error("x"); } } })), live.keyOf(workersTarget({ YUMEMI_LIVE_KEY: { get: async () => keyA } })), live.keyOf(workersTarget({ YUMEMI_LIVE_KEY: keyA }))]);
  check("live.keyOf: absent, short, unreadable as before; a string and a store value both give a key",
    keys[0].missing === "absent" && keys[1].missing === "short" && keys[2].missing === "unreadable" && keys[3].key && keys[4].key, keys.map((k) => k.missing ?? "key"));

  const rt = runtime({ SQL: {}, c: {}, roots: {}, actors: {}, manualVerbs: { names: new Set() }, connectors: {}, connectorNames: {}, folds: {}, enqueues: {}, boundaries: new Set(), relationDecoders: {}, verbs: {}, reads: {}, subjects: [], apiKeyLabel: "yumemi.api_key:" });
  const missing = await caught(() => rt.apiKeyHmac({}, "plain"));
  const plainBinding = await caught(() => rt.apiKeyHmac({ SECRET_HMAC: { put() {} } }, "plain"));
  check("runtime: SECRET_HMAC absent still throws 'HMAC key is missing' (fail closed); a binding without .get() is unreadable (503 target)",
    missing?.message === "HMAC key is missing" && plainBinding?.code === "secret_unreadable", [String(missing), String(plainBinding)]);
  const digests = await Promise.all([rt.apiKeyHmac({ SECRET_HMAC: { get: async () => "hmac-secret-for-the-target-check-32+" } }, "plain"), rt.apiKeyHmac({ SECRET_HMAC: "hmac-secret-for-the-target-check-32+" }, "plain"), rt.apiKeyHmac(workersTarget({ SECRET_HMAC: "hmac-secret-for-the-target-check-32+" }), "plain")]);
  check("runtime: SECRET_HMAC from .get(), from a string, and through a Target give the same digest", /^[0-9a-f]{64}$/.test(digests[0]) && digests.every((d) => d === digests[0]), digests);

  const runs = [];
  const box = outbox({ kinds: ["k"], ids: {}, consumers: {}, registry: {}, codec: {}, runtime: { async run(_db, key, params) { runs.push(key); return key === "framework/outbox_sweep" ? [{ id: "r1" }, { id: "r2" }] : key === "framework/outbox_claim" ? (params[0] === "r1" ? [{}] : []) : []; } } });
  const none = await box.sweep({}, workersTarget({}));
  check("sweep: a target without outbox takes no rows and sends nothing", none === 0 && runs.length === 0, runs);
  const delivered = [];
  const viaEnv = await box.sweep({}, { OUTBOX: { async send(message) { delivered.push(message.id); } } });
  check("sweep: an env (0.15.0 scheduled) is wrapped; claimed rows go to outbox.send, unclaimed are skipped", viaEnv === 1 && JSON.stringify(delivered) === '["r1"]', [viaEnv, delivered]);

  const purged = [];
  const run = async (_db, _key, params) => { purged.push(params[0]); return []; };
  await purgeIdempotency({ db: {}, env: { IDEMPOTENCY_RETENTION_HOURS: "48" }, run, at: "2026-11-12T00:00:00.000Z" });
  await purgeIdempotency({ db: {}, env: workersTarget({ IDEMPOTENCY_RETENTION_HOURS: 2 }), run, at: "2026-11-12T00:00:00.000Z" });
  await purgeIdempotency({ db: {}, env: undefined, run, at: "2026-11-12T00:00:00.000Z" });
  check("cron: the retention hours are read through vars (string, number via a Target, absent = 24)",
    JSON.stringify(purged) === JSON.stringify(["2026-11-10T00:00:00.000Z", "2026-11-11T22:00:00.000Z", "2026-11-11T00:00:00.000Z"]), purged);
}

// ── handlers: shared Target across dispatch, sweep, and consume ───────────
{
  const waited = [];
  let given = null, swept = null;
  const consumed = [];
  const env = { OUTBOX: { async send() {} } };
  const execution = { waitUntil: (p) => waited.push(p) };
  const worker = handlers({
    dispatch: async (input) => { given = input; return new Response(null, { status: 202 }); },
    database: () => ({ query: async () => [], transaction: async () => [] }),
    observe: () => {},
    sweep: async (_db, t) => { swept = t; return 0; },
    consume: async (body, _db, t) => { consumed.push([body, t]); },
  });
  const response = await worker.fetch(new Request("https://api.test/x"), env, execution);
  await Promise.all(waited);
  check("handlers.fetch: dispatch gets env, execution and a Target; a 202 sweeps with the same Target through waitUntil",
    response.status === 202 && given.env === env && given.execution === execution && isTarget(given.target) && given.target[envOf] === env && swept === given.target && waited.length === 1);
  const acked = [];
  await worker.queue({ messages: [{ body: { id: "m1" }, ack: () => acked.push("m1"), retry: () => acked.push("retry") }] }, env, execution);
  check("handlers.queue: consume gets a Target that carries the env", consumed.length === 1 && consumed[0][0].id === "m1" && isTarget(consumed[0][1]) && consumed[0][1][envOf] === env && acked[0] === "m1");
  // Without `t.after`, return the response without starting a sweep (avoiding a TypeError).
  let started = 0;
  const bare = await handlers({ dispatch: async () => new Response(null, { status: 202 }), database: () => ({}), observe: () => {}, sweep: async () => { started++; return 0; }, consume: async () => {} }).fetch(new Request("https://api.test/x"), env, {});
  check("handlers.fetch: without waitUntil the response comes back and the sweep does not start", bare.status === 202 && started === 0, [bare.status, started]);
}

// ── HTTP entry signals: fire only when both `t.signal` and `t.after` exist ─
{
  const { http } = await load("yumemi/server/http.mjs");
  const { Outcome$Done } = await load("yumemi/step.mjs");
  const tagged = (tag) => ({ tag });
  const c = { tag: (value) => value?.tag, encode: (value) => value, text: (value) => value };
  const rt = { async invoke(s) { s.row = { note_id: "n1" }; s.afterCommit(); return Outcome$Done({ id: "n1" }); } };
  const h = http({ c, registry: [], attached: [], hosts: {}, runtime: rt, roles: {}, ports: {}, accepted: {}, args: {}, hooks: {}, live: { note_save: ["note", "note_id"] } });
  const record = { name: "note_save", module: { effect: tagged("write"), service: { allow: [] } } };
  const KEY = "live-key-0123456789abcdef0123456789";
  const published = [];
  const ns = { idFromName: (name) => name, get: (to) => ({ publish: async () => { published.push(to); return 1; } }) };
  const write = async (env, execution, target) => {
    const s = { request: new Request("https://api.test/notes", { method: "POST" }), env, execution, target, db: {}, trace: [], setCookies: [], record, args: {}, rawArgs: {}, resolved: { party: "p" }, clauses: [], at: "2026-11-12T00:00:00.000Z", seed: "seed" };
    const response = await h.execute(s);
    return response.status;
  };
  const waited = [];
  const statuses = [await write({ YUMEMI_LIVE: ns, YUMEMI_LIVE_KEY: KEY }, {}), await write({ YUMEMI_LIVE: ns, YUMEMI_LIVE_KEY: KEY }, undefined)];
  check("entry: a write with the binding but no waitUntil answers and sends no signal (as before)", statuses.every((x) => x === 200) && published.length === 0, [statuses, published]);
  const status = await write({ YUMEMI_LIVE: ns, YUMEMI_LIVE_KEY: KEY }, { waitUntil: (p) => waited.push(p) });
  await Promise.all(waited);
  check("entry: with waitUntil the signal goes through t.after to the destination", status === 200 && waited.length === 1 && JSON.stringify(published) === '["note:n1"]', [status, waited.length, published]);
  published.length = 0;
  const afterLog = [];
  const given = workersTarget({ YUMEMI_LIVE: ns, YUMEMI_LIVE_KEY: KEY }, { waitUntil: (p) => afterLog.push(p) });
  const own = await write({}, undefined, given);
  await Promise.all(afterLog);
  check("entry: a Target given in the input wins over env and execution", own === 200 && afterLog.length === 1 && JSON.stringify(published) === '["note:n1"]', [own, afterLog.length, published]);
}

console.log(out.join("\n"));
