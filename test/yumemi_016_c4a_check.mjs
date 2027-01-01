// Verifies the Lambda shell and Target (`server/target/lambda.mjs`) using fake events, fetch, and `awslambda`.
// Run by `yumemi_016_c4a_test_ffi.mjs`; never touches AWS.
//
// 1. Function URL (payload 2.0) -> Request -> Response -> return value (GET, base64 POST, cookies, binary).
// 2. Origin host: use `x-forwarded-host` only when `x-yumemi-origin-secret` matches; else 403 without calling app.
// 3. SQS -> deliver -> `batchItemFailures`; Scheduler cron/at -> scheduled; unknown events throw.
// 4. `after`: completes before handler returns (before response in plain Node, after closing stream with `streamifyResponse`).
// 5. Target: 5-minute secret cache, string-only `x.env` snapshot (hiding temporary credentials), SQS outbox, uncounted limit error.
// 6. Cron state passes `Target` and `env` separately so `x.after` reaches `waitUntil` on Workers.
// 7. Lambda import graph excludes `cloudflare:workers`, `target/workers.mjs`, and `worker.mjs`.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

const resolved = [];
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers") {
      resolved.push(specifier);
      return { url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {}", shortCircuit: true };
    }
    const result = next(specifier, context);
    resolved.push(result.url);
    return result;
  },
});

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const built = path.join(root, "build/dev/javascript/yumemi/yumemi/server");
const load = (file) => import(pathToFileURL(path.join(built, file)).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

// ── 7 first: import graph of the Lambda shell and runtime ───────────────────
const { lambda, secretTtlMs } = await load("target/lambda.mjs");
for (const file of ["http.mjs", "runtime.mjs", "outbox.mjs", "cron.mjs", "live.mjs"]) await load(file);
{
  const bad = resolved.filter((url) => url === "cloudflare:workers" || /\/target\/workers\.mjs$/.test(url) || /\/server\/worker\.mjs$/.test(url));
  check("Lambda の殻と runtime の import の木に cloudflare:workers・target/workers.mjs・worker.mjs が入らない", bad.length === 0 && resolved.some((url) => url.endsWith("/target/lambda.mjs")), bad);
}
const { envOf, isTarget, TargetError } = await load("../server/target.mjs");
const { targetOf } = await load("target/env.mjs");
const cron = await load("cron.mjs");
const { workersTarget } = await load("worker.mjs");

// ── Fakes ──────────────────────────────────────────────────────────────────
const SECRET = "origin-secret-0123456789";
const TOKEN = "IQoJb3JpZ2luX2VjEXAMPLESESSIONTOKEN";
const baseEnv = {
  AWS_ACCESS_KEY_ID: "ASIAEXAMPLE",
  AWS_SECRET_ACCESS_KEY: "aws-secret-example",
  AWS_SESSION_TOKEN: TOKEN,
  AWS_REGION: "ap-northeast-1",
  YUMEMI_ORIGIN_SECRET: SECRET,
  API_HOST: "www.example.com",
};
// Fake AWS fetch keyed by `x-amz-target`, recording calls.
function aws(answers) {
  const calls = [];
  const fetch = async (url, init) => {
    const target = init.headers["x-amz-target"];
    calls.push({ url: String(url), target, body: JSON.parse(init.body), headers: init.headers });
    const answer = answers[target];
    const [status, body] = typeof answer === "function" ? answer(calls.length) : answer ?? [500, "{}"];
    return new Response(body, { status, headers: { "content-type": "application/x-amz-json-1.1" } });
  };
  return { calls, fetch };
}
const httpEvent = (over = {}) => ({
  version: "2.0",
  routeKey: "$default",
  rawPath: "/api/notes",
  rawQueryString: "a=1&b=%E3%81%82",
  cookies: ["_s=abc", "_mb=xyz"],
  headers: { host: "abc.lambda-url.ap-northeast-1.on.aws", "x-forwarded-host": "www.example.com", "x-yumemi-origin-secret": SECRET, "user-agent": "t", accept: "application/json" },
  requestContext: { http: { method: "GET", path: "/api/notes", protocol: "HTTP/1.1", sourceIp: "203.0.113.1" }, domainName: "abc.lambda-url.ap-northeast-1.on.aws" },
  isBase64Encoded: false,
  ...over,
});
const fakeApp = (impl = {}) => {
  const seen = { fetch: [], deliver: [], scheduled: [] };
  return {
    seen,
    async fetch(request, t) {
      seen.fetch.push({ request, t, body: request.body ? new Uint8Array(await request.clone().arrayBuffer()) : null });
      return impl.fetch ? impl.fetch(request, t) : new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    },
    async deliver(messages, t) {
      seen.deliver.push({ messages, t });
      return impl.deliver ? impl.deliver(messages, t) : { retry: [] };
    },
    async scheduled(event, t) {
      seen.scheduled.push({ event, t });
      if (impl.scheduled) await impl.scheduled(event, t);
    },
  };
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rejects = async (run) => {
  try {
    await run();
    return null;
  } catch (error) {
    return error ?? new Error("rejected without a value");
  }
};

// ── 1: Function URL GET and POST ───────────────────────────────────────────
{
  const app = fakeApp({
    fetch: () => {
      const headers = new Headers({ "content-type": "application/json; charset=utf-8", "x-a": "1" });
      headers.append("set-cookie", "_s=new; Path=/; HttpOnly");
      headers.append("set-cookie", "_mb=; Max-Age=0");
      return new Response('{"ok":"あ"}', { status: 201, headers });
    },
  });
  const handler = lambda(app, { env: baseEnv, awslambda: null });
  const result = await handler(httpEvent(), {});
  const { request } = app.seen.fetch[0];
  check("GET:method・URL(元の host + rawPath + rawQueryString)", request.method === "GET" && request.url === "https://www.example.com/api/notes?a=1&b=%E3%81%82", { method: request.method, url: request.url });
  check("GET:cookie の配列を ; で繋いで cookie の header へ、他の header はそのまま", request.headers.get("cookie") === "_s=abc; _mb=xyz" && request.headers.get("user-agent") === "t" && request.headers.get("accept") === "application/json", [...request.headers]);
  check("GET:秘密の header と Function URL の host は app に渡さない", !request.headers.has("x-yumemi-origin-secret") && !request.headers.has("host"), [...request.headers]);
  check("GET:本文なし", app.seen.fetch[0].body === null);
  check(
    "返り:status・header・set-cookie 2 本は cookies の配列へ(headers に set-cookie を残さない)、字の本文は字",
    result.statusCode === 201 &&
      result.headers["x-a"] === "1" &&
      !("set-cookie" in result.headers) &&
      JSON.stringify(result.cookies) === JSON.stringify(["_s=new; Path=/; HttpOnly", "_mb=; Max-Age=0"]) &&
      result.body === '{"ok":"あ"}' &&
      result.isBase64Encoded === false,
    result,
  );
}
{
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 255, 10, 13]);
  const app = fakeApp({ fetch: async (request) => new Response(new Uint8Array(await request.arrayBuffer()).reverse(), { status: 200, headers: { "content-type": "image/png" } }) });
  const handler = lambda(app, { env: baseEnv, awslambda: null });
  const result = await handler(httpEvent({ requestContext: { http: { method: "POST" } }, body: Buffer.from(bytes).toString("base64"), isBase64Encoded: true, headers: { ...httpEvent().headers, "content-type": "application/octet-stream" } }), {});
  const seen = app.seen.fetch[0];
  check("POST:isBase64Encoded の本文を解いて Request の本文へ(byte のまま)", seen.request.method === "POST" && seen.body && Buffer.from(seen.body).equals(Buffer.from(bytes)), seen.body && [...seen.body]);
  check("返り:binary の本文は base64 と isBase64Encoded: true", result.isBase64Encoded === true && Buffer.from(result.body, "base64").equals(Buffer.from([...bytes].reverse())), result);
  const app2 = fakeApp();
  await lambda(app2, { env: baseEnv, awslambda: null })(httpEvent({ requestContext: { http: { method: "POST" } }, body: '{"title":"あ"}', headers: { ...httpEvent().headers, "content-type": "application/json" } }), {});
  check("POST:base64 でない本文は字のまま", new TextDecoder().decode(app2.seen.fetch[0].body) === '{"title":"あ"}');
  const empty = await lambda(fakeApp({ fetch: () => new Response(null, { status: 204 }) }), { env: baseEnv, awslambda: null })(httpEvent(), {});
  check("返り:空の本文は空の字", empty.statusCode === 204 && empty.body === "" && empty.isBase64Encoded === false, empty);
}

// ── 2: Origin host and origin secret ───────────────────────────────────────
{
  const cases = [
    ["秘密が違う", { "x-yumemi-origin-secret": "origin-secret-0123456788" }, baseEnv],
    ["秘密の header が無い", { "x-yumemi-origin-secret": undefined }, baseEnv],
    ["秘密が長さ違い", { "x-yumemi-origin-secret": SECRET + "x" }, baseEnv],
    ["env に秘密が無い(閉じる)", {}, { ...baseEnv, YUMEMI_ORIGIN_SECRET: undefined }],
    ["秘密は合うが x-forwarded-host が無い", { "x-forwarded-host": undefined }, baseEnv],
  ];
  for (const [name, headers, env] of cases) {
    const app = fakeApp();
    const event = httpEvent({ headers: Object.fromEntries(Object.entries({ ...httpEvent().headers, ...headers }).filter(([, v]) => v !== undefined)) });
    const result = await lambda(app, { env, awslambda: null })(event, {});
    check(`origin:${name} → 403 で app を呼ばない`, result.statusCode === 403 && app.seen.fetch.length === 0, { status: result.statusCode, called: app.seen.fetch.length });
  }
  // Secret listed in Secrets Manager config (via fake fetch).
  const { calls, fetch } = aws({ "secretsmanager.GetSecretValue": [200, JSON.stringify({ Name: "YUMEMI_ORIGIN_SECRET", SecretString: "from-sm-secret" })] });
  const app = fakeApp();
  const handler = lambda(app, { env: baseEnv, secrets: ["YUMEMI_ORIGIN_SECRET"], fetch, awslambda: null });
  const denied = await handler(httpEvent(), {});
  const allowed = await handler(httpEvent({ headers: { ...httpEvent().headers, "x-yumemi-origin-secret": "from-sm-secret" } }), {});
  check("origin:表に在る秘密は Secrets Manager の値で比べる(env の字は使わない)", denied.statusCode === 403 && allowed.statusCode === 200 && app.seen.fetch.length === 1 && calls.length === 1 && calls[0].body.SecretId === "YUMEMI_ORIGIN_SECRET", { denied: denied.statusCode, allowed: allowed.statusCode, calls: calls.length });
}

// ── 3: SQS, Scheduler, and unknown events ──────────────────────────────────
{
  const app = fakeApp({ deliver: (messages) => ({ retry: [messages[1].id] }) });
  const handler = lambda(app, { env: baseEnv, awslambda: null });
  const record = (messageId, body) => ({ messageId, receiptHandle: "r", body, attributes: {}, eventSource: "aws:sqs", eventSourceARN: "arn:aws:sqs:ap-northeast-1:1:q", awsRegion: "ap-northeast-1" });
  const result = await handler({ Records: [record("m1", '{"id":"row-1"}'), record("m2", '{"id":"row-2"}'), record("m3", "not json"), record("m4", '{"id":"row-4"}')] }, {});
  const messages = app.seen.deliver[0]?.messages ?? [];
  check("SQS:本文を読んで deliver へ {id: messageId, body: {id}}(読めない本文は渡さない)", JSON.stringify(messages) === JSON.stringify([{ id: "m1", body: { id: "row-1" } }, { id: "m2", body: { id: "row-2" } }, { id: "m4", body: { id: "row-4" } }]), messages);
  check("SQS:部分失敗は batchItemFailures(deliver の retry と読めない本文)", JSON.stringify(result) === JSON.stringify({ batchItemFailures: [{ itemIdentifier: "m3" }, { itemIdentifier: "m2" }] }), result);
  const ok = await lambda(fakeApp(), { env: baseEnv, awslambda: null })({ Records: [record("m1", '{"id":"row-1"}')] }, {});
  check("SQS:全部通れば batchItemFailures は空", JSON.stringify(ok) === JSON.stringify({ batchItemFailures: [] }), ok);

  const cronApp = fakeApp();
  const cronHandler = lambda(cronApp, { env: baseEnv, awslambda: null });
  const r1 = await cronHandler({ yumemi: "cron", cron: "0 16 * * *", at: "2026-11-12T16:00:00Z" }, {});
  const r2 = await cronHandler({ yumemi: "cron", cron: "*/5 * * * *", at: "2026-11-12T16:05:00Z" }, {});
  check("Scheduler:cron と at を scheduled へ(返りは undefined)", r1 === undefined && r2 === undefined && JSON.stringify(cronApp.seen.scheduled.map((x) => x.event)) === JSON.stringify([{ cron: "0 16 * * *", at: "2026-11-12T16:00:00Z" }, { cron: "*/5 * * * *", at: "2026-11-12T16:05:00Z" }]), cronApp.seen.scheduled.map((x) => x.event));

  const unknown = [{}, { Records: [] }, { Records: [{ eventSource: "aws:sns" }] }, { yumemi: "cron", cron: "0 16 * * *" }, { version: "1.0", httpMethod: "GET" }, { "detail-type": "Scheduled Event", source: "aws.events" }];
  const errors = [];
  for (const event of unknown) errors.push(await rejects(() => lambda(fakeApp(), { env: baseEnv, awslambda: null })(event, {})));
  check("知らない event(空・空の Records・SNS・at の無い cron・payload 1.0・EventBridge の rule)は投げる", errors.every((e) => e instanceof Error && /unknown event/.test(e.message)), errors.map((e) => e?.message ?? null));
}

// ── 4: after ───────────────────────────────────────────────────────────────
{
  const order = [];
  const app = fakeApp({
    fetch: (_request, t) => {
      t.after(
        sleep(30).then(() => {
          order.push("after-1");
          // Work queued while draining `after` is also awaited.
          t.after(sleep(10).then(() => order.push("after-2")));
        }),
      );
      t.after(Promise.reject(new Error("落ちた仕事は捨てる")));
      return new Response("ok", { status: 202, headers: { "content-type": "text/plain" } });
    },
  });
  const result = await lambda(app, { env: baseEnv, awslambda: null })(httpEvent(), {});
  order.push("returned");
  check("after(awslambda の無い node):落ちた仕事を捨て、足された仕事も含めて handler の返りより前に終わる(応答の前に待つ形)", result.statusCode === 202 && JSON.stringify(order) === JSON.stringify(["after-1", "after-2", "returned"]), order);

  // Fake `awslambda`: wait for `after` after closing the response stream, before returning.
  const events = [];
  const fakeAws = {
    streamifyResponse: (fn) => fn,
    HttpResponseStream: {
      from(stream, meta) {
        stream.meta = meta;
        return stream;
      },
    },
  };
  const stream = {
    chunks: [],
    write(chunk) {
      this.chunks.push(Buffer.from(chunk));
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== "") this.chunks.push(Buffer.from(chunk));
      events.push("end");
    },
  };
  const streamed = fakeApp({
    fetch: (_request, t) => {
      t.after(sleep(20).then(() => events.push("after")));
      const headers = new Headers({ "content-type": "text/plain" });
      headers.append("set-cookie", "a=1");
      headers.append("set-cookie", "b=2");
      return new Response("streamed body", { status: 200, headers });
    },
  });
  await lambda(streamed, { env: baseEnv, awslambda: fakeAws })(httpEvent(), stream, {});
  events.push("returned");
  check("after(streamifyResponse):stream を閉じた後に仕事を待ち、待ち終えてから handler が返る", JSON.stringify(events) === JSON.stringify(["end", "after", "returned"]), events);
  check("streamifyResponse:status・header・cookies を HttpResponseStream に、本文を stream に書く", stream.meta?.statusCode === 200 && JSON.stringify(stream.meta.cookies) === JSON.stringify(["a=1", "b=2"]) && stream.meta.headers["content-type"] === "text/plain" && Buffer.concat(stream.chunks).toString() === "streamed body", { meta: stream.meta, body: Buffer.concat(stream.chunks).toString() });
  const sqsStream = { ...stream, chunks: [] };
  await lambda(fakeApp({ deliver: (m) => ({ retry: [m[0].id] }) }), { env: baseEnv, awslambda: fakeAws })({ Records: [{ messageId: "m1", body: '{"id":"x"}', eventSource: "aws:sqs" }] }, sqsStream, {});
  check("streamifyResponse:SQS の返りは JSON を stream に書く", Buffer.concat(sqsStream.chunks).toString() === JSON.stringify({ batchItemFailures: [{ itemIdentifier: "m1" }] }), Buffer.concat(sqsStream.chunks).toString());

  // Cron and SQS paths also await `after`.
  const cronOrder = [];
  await lambda(fakeApp({ scheduled: (_e, t) => t.after(sleep(15).then(() => cronOrder.push("after"))) }), { env: baseEnv, awslambda: null })({ yumemi: "cron", cron: "0 16 * * *", at: "2026-11-12T16:00:00Z" }, {});
  cronOrder.push("returned");
  check("after:Scheduler の道でも handler の返りより前に終わる", JSON.stringify(cronOrder) === JSON.stringify(["after", "returned"]), cronOrder);
  // Even if the app throws, await queued `after` tasks before rethrowing.
  const thrown = [];
  const e = await rejects(() =>
    lambda(
      fakeApp({
        fetch: (_r, t) => {
          t.after(sleep(10).then(() => thrown.push("after")));
          throw new Error("boom");
        },
      }),
      { env: baseEnv, awslambda: null },
    )(httpEvent(), {}),
  );
  check("after:app が投げても溜めた仕事を待ってから投げる", e?.message === "boom" && JSON.stringify(thrown) === JSON.stringify(["after"]), { e: e?.message, thrown });
  // Early rejected `after` tasks followed by I/O timers must not trigger unhandledRejection.
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason?.message ?? String(reason));
  process.on("unhandledRejection", onUnhandled);
  const early = await lambda(
    fakeApp({
      fetch: async (_r, t) => {
        t.after(Promise.reject(new Error("早く落ちた仕事")));
        await sleep(5);
        return new Response("ok", { status: 200, headers: { "content-type": "text/plain" } });
      },
    }),
    { env: baseEnv, awslambda: null },
  )(httpEvent(), {});
  // Two turns of the event loop are enough for an unhandled rejection to surface; no wall-clock wait.
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  process.off("unhandledRejection", onUnhandled);
  check("after:reject の後に timer で 5ms 待ってから返っても unhandledRejection にならず、応答は壊れない", early?.statusCode === 200 && unhandled.length === 0, { status: early?.statusCode, unhandled });
}

// ── 5: Target ──────────────────────────────────────────────────────────────
{
  let clock = Date.parse("2026-11-12T00:00:00Z");
  let value = "v1";
  let failNext = false;
  const { calls, fetch } = aws({
    "secretsmanager.GetSecretValue": () => {
      if (failNext) {
        failNext = false;
        return [500, JSON.stringify({ __type: "InternalServiceError", message: `boom x-amz-security-token:${TOKEN}` })];
      }
      return [200, JSON.stringify({ Name: "SECRET_HMAC", SecretString: value })];
    },
  });
  let t;
  const app = fakeApp({
    fetch: (_r, target) => {
      t = target;
      return new Response("");
    },
  });
  const logs = [];
  const handler = lambda(app, { env: baseEnv, secrets: ["SECRET_HMAC", "MISSING", "BINARY"], fetch, now: () => clock, log: (line) => logs.push(line), awslambda: null });
  await handler(httpEvent(), {});
  const reads = () => calls.filter((c) => c.target === "secretsmanager.GetSecretValue" && c.body.SecretId === "SECRET_HMAC").length;
  const a = await t.secret("SECRET_HMAC");
  value = "v2";
  clock += secretTtlMs - 1;
  // Secret cache is shared across invocations in the same runtime environment.
  await handler(httpEvent(), {});
  const b = await t.secret("SECRET_HMAC");
  check("secret:表の名は Secrets Manager から読み、5 分の内は持った値(別の起動でも読み直さない)", a === "v1" && b === "v1" && reads() === 1, { a, b, reads: reads() });
  clock += 1;
  const c = await t.secret("SECRET_HMAC");
  check("secret:5 分を過ぎたら読み直す(替わった値が効く)", c === "v2" && reads() === 2, { c, reads: reads() });
  const [p1, p2] = [t.secret("SECRET_HMAC"), t.secret("SECRET_HMAC")];
  check("secret:5 分の内の同時の読みは 1 回に畳む", (await p1) === "v2" && (await p2) === "v2" && reads() === 2, { reads: reads() });
  clock += secretTtlMs;
  failNext = true;
  const stale = await t.secret("SECRET_HMAC");
  check("secret(P1-1 の裁定):5 分を越えて読みが落ちても、前に読めた値を持っていればそれを返し、値を含まない 1 行を log に出す", stale === "v2" && reads() === 3 && logs.length === 1 && JSON.stringify(JSON.parse(logs[0])) === JSON.stringify({ yumemi: "secret.stale", name: "SECRET_HMAC", reason: "InternalServiceError" }) && !logs[0].includes("v2") && !logs[0].includes(TOKEN), { stale, reads: reads(), logs });
  const d = await t.secret("SECRET_HMAC");
  check("secret:読めなかった値は持たず、次の呼びで読み直す", d === "v2" && reads() === 4 && logs.length === 1, { d, reads: reads(), logs });
}
{
  // Throw if reading a secret with no previously cached value fails.
  const { fetch } = aws({ "secretsmanager.GetSecretValue": [500, JSON.stringify({ __type: "InternalServiceError", message: `boom x-amz-security-token:${TOKEN}` })] });
  let t;
  const logs = [];
  await lambda(fakeApp({ fetch: (_r, target) => ((t = target), new Response("")) }), { env: baseEnv, secrets: ["SECRET_HMAC"], fetch, log: (line) => logs.push(line), awslambda: null })(httpEvent(), {});
  const e = await rejects(() => t.secret("SECRET_HMAC"));
  check("secret:読めなければ TargetError secret_unreadable(status 503、message に token を出さない)", e instanceof TargetError && e.code === "secret_unreadable" && e.status === 503 && e.connector === "target" && !String(e.message).includes(TOKEN) && !String(e.cause?.message).includes(TOKEN), e && { code: e.code, cause: e.cause?.message });
  check("secret(P1-1 の裁定):前に読めた値を持っていなければ、読みが落ちたら今のまま投げる(log は出さない)", e?.code === "secret_unreadable" && logs.length === 0, { code: e?.code, logs });
}
{
  // HTTP 200 with a non-object body is treated as unreadable, not missing.
  const { fetch } = aws({ "secretsmanager.GetSecretValue": [200, '"not an object"'] });
  let t;
  await lambda(fakeApp({ fetch: (_r, target) => ((t = target), new Response("")) }), { env: baseEnv, secrets: ["ODD"], fetch, awslambda: null })(httpEvent(), {});
  const e = await rejects(() => t.secret("ODD"));
  check("secret:Secrets Manager が 200 で object でない本文を返したら secret_unreadable(null として持たない)", e?.code === "secret_unreadable", e?.code ?? e);
}
{
  const { fetch } = aws({
    "secretsmanager.GetSecretValue": (n) => (n === 1 ? [400, JSON.stringify({ __type: "ResourceNotFoundException", message: "not found" })] : [200, JSON.stringify({ Name: "BINARY", SecretBinary: "AAEC" })]),
  });
  let t;
  await lambda(fakeApp({ fetch: (_r, target) => ((t = target), new Response("")) }), { env: { ...baseEnv, PLAIN: "plain-value", EMPTY: "" }, secrets: ["MISSING", "BINARY"], fetch, awslambda: null })(httpEvent(), {});
  const missing = await t.secret("MISSING");
  const binary = await rejects(() => t.secret("BINARY"));
  check("secret:Secrets Manager に無い秘密は null、binary だけの秘密は secret_unreadable", missing === null && binary?.code === "secret_unreadable", { missing, binary: binary?.code });
  const plain = await t.secret("PLAIN");
  const none = await t.secret("NOPE");
  const empty = await t.secret("EMPTY");
  const hiddenSecret = await t.secret("AWS_SESSION_TOKEN");
  check("secret:表に無い名は process.env の字(無い・空は null、一時の鍵は読ませない)", plain === "plain-value" && none === null && empty === null && hiddenSecret === null, { plain, none, empty, hiddenSecret });

  const env = t[envOf];
  check("vars:env の字、無い名は undefined、一時の鍵は undefined", t.vars("API_HOST") === "www.example.com" && t.vars("NOPE") === undefined && t.vars("AWS_SESSION_TOKEN") === undefined && t.vars("AWS_SECRET_ACCESS_KEY") === undefined && t.vars("AWS_ACCESS_KEY_ID") === "ASIAEXAMPLE");
  check("x.env:process.env の字だけの写し(凍結、一時の鍵を持たない、binding の口を持たない)", Object.isFrozen(env) && env.API_HOST === "www.example.com" && !("AWS_SESSION_TOKEN" in env) && !("AWS_SECRET_ACCESS_KEY" in env) && Object.values(env).every((v) => typeof v === "string") && JSON.stringify(Object.keys({ ...env })) === JSON.stringify(Object.keys(env)), Object.keys(env));
  check("P1-4:runtime が x.env を targetOf に渡しても binding の読みに落ちず Lambda の Target を返す", targetOf(env) === t && isTarget(t) && targetOf(t) === t);
  // Without a counter (`count`), `limit` rejects instead of failing open.
  const uncounted = await rejects(() => t.limit("api", "k", 1));
  check("limit は数え(count)が無ければ limit_unavailable で投げる(B6)", uncounted?.code === "limit_unavailable" && uncounted?.status === 503, { code: uncounted?.code });
  // `blobs` and `cache` return functions that yield null when their env config is absent.
  check("signal・app・assets・transform は null、blobs は bucket の env が無ければ null、cache は distribution の env が無ければ null(B11c)、outbox は queue の URL が無ければ null", t.signal === null && t.app === null && t.assets === null && t.transform === null && typeof t.blobs === "function" && t.blobs("MEDIA") === null && typeof t.cache === "function" && t.cache("MEDIA_CACHE") === null && t.outbox === null, { signal: t.signal, app: t.app, assets: t.assets, outbox: t.outbox });
}
{
  const queueUrl = "https://sqs.ap-northeast-1.amazonaws.com/123456789012/yumemi-outbox";
  let status = 200;
  const { calls, fetch } = aws({ "AmazonSQS.SendMessage": () => (status === 200 ? [200, '{"MessageId":"m-1"}'] : [403, JSON.stringify({ __type: "InvalidSignatureException", message: `canonical x-amz-security-token:${TOKEN}` })]) });
  let t;
  await lambda(fakeApp({ fetch: (_r, target) => ((t = target), new Response("")) }), { env: { ...baseEnv, YUMEMI_OUTBOX_QUEUE_URL: queueUrl }, fetch, awslambda: null })(httpEvent(), {});
  await t.outbox.send({ id: "01J9ROW", extra: "x" });
  const sent = calls[0];
  check("outbox:SQS SendMessage に行の id だけを送る(queue は env YUMEMI_OUTBOX_QUEUE_URL、session token を署名に含める)", sent?.target === "AmazonSQS.SendMessage" && sent.body.QueueUrl === queueUrl && sent.body.MessageBody === '{"id":"01J9ROW"}' && sent.headers["x-amz-security-token"] === TOKEN && /SignedHeaders=[^,]*x-amz-security-token/.test(sent.headers.authorization), sent && { body: sent.body });
  status = 403;
  const e = await rejects(() => t.outbox.send({ id: "01J9ROW" }));
  check("outbox:送れなければ TargetError outbox_unsendable(原因の message に token を出さない)", e instanceof TargetError && e.code === "outbox_unsendable" && e.cause?.status === 403 && !String(e.cause?.message).includes(TOKEN), e && { code: e.code, cause: e.cause?.message });
  let t2;
  await lambda(fakeApp({ fetch: (_r, target) => ((t2 = target), new Response("")) }), { env: baseEnv, queueUrl, fetch, awslambda: null })(httpEvent(), {});
  check("outbox:options.queueUrl でも組める", typeof t2.outbox?.send === "function");
}

// ── 6: Cron job state ──────────────────────────────────────────────────────
{
  const states = [];
  const invoke = async (state) => {
    states.push(state);
    const { Outcome$Done } = await import(pathToFileURL(path.join(built, "../step.mjs")).href);
    return Outcome$Done(null);
  };
  const record = { name: "article_list", module: {} };
  // Workers: generated `scheduled` passes a Target with execution context.
  const waited = [];
  const env = { API_HOST: "www.example.com" };
  const wt = workersTarget(env, { waitUntil: (work) => waited.push(work) });
  await cron.hooked({ record, args: {}, db: {}, env: wt, at: "2026-11-12T16:00:00Z", invoke });
  check("cron(Workers の Target):state の env は元の env、target は渡した Target(after が waitUntil)", states[0].env === env && states[0].target === wt && typeof states[0].target.after === "function", { env: states[0].env === env, target: states[0].target === wt });
  states[0].target.after(Promise.resolve(1));
  check("cron(Workers の Target):仕事の after が execution.waitUntil に届く", waited.length === 1);
  // Legacy generated code passing plain `env`.
  await cron.hooked({ record, args: {}, db: {}, env, at: "2026-11-12T16:00:00Z", invoke });
  check("cron(0.15.0 の env):state の env は渡した env のまま、target は env を包んだ Target", states[1].env === env && isTarget(states[1].target) && states[1].target[envOf] === env);
  // Lambda: forward the Lambda Target directly.
  let lt;
  await lambda(fakeApp({ scheduled: (_e, t) => cron.hooked({ record, args: {}, db: {}, env: (lt = t), at: "2026-11-12T16:00:00Z", invoke }) }), { env: baseEnv, awslambda: null })({ yumemi: "cron", cron: "0 16 * * *", at: "2026-11-12T16:00:00Z" }, {});
  check("cron(Lambda の Target):state の env は字だけの写し、target は Lambda の Target", states[2].target === lt && states[2].env === lt[envOf] && !("AWS_SESSION_TOKEN" in states[2].env));
  // Same behavior for `eachDue`.
  const rows = [{ id: "a" }];
  await cron.eachDue({ record: { name: "x", module: { Args$Args: (id) => ({ id }) } }, query: "x/due", idKey: "id", db: {}, env: wt, at: "2026-11-12T16:00:00Z", run: async () => rows, invoke, sweep: async () => 0, codec: { parse: (_k, v) => v } });
  check("cron.eachDue:state の env と target を分けて渡す", states[3].env === env && states[3].target === wt);
}

console.log(out.join("\n"));
