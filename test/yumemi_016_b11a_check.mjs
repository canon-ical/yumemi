// yumemi-016-b11a(0.16.0 B11a)── 媒体の置き場(`blobs`)と認可・記録・掃除。`yumemi_016_b11a_test_ffi.mjs` が
// `node test/yumemi_016_b11a_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。AWS にも R2 にも触らない(偽の HTTP と偽の binding)。
// `s3`:S3 の口(偽の HTTP)で get・put・delete・list。送った要求の URL・署名(S3 の規則)・本文、404 は null、誤りの `<Code>`。
// `r2`:R2 の binding(偽)で同じ 4 つ。presign は無い。
// `targets`:Workers の Target(binding `MEDIA`)と Lambda の Target(env `MEDIA` の bucket と `MEDIA_ENDPOINT`、偽の S3)の
//   `blobs('MEDIA')` が同じに読み書きし、Lambda は presign を返す。置き場が無ければ null、落ちた口は 503 の TargetError。
// `read`:媒体の読みの口 `/_yumemi/media/<kind>/<id>/<key>`。Service を閲覧者として走らせ、欄に key が在るときだけ置き場から返す。
//   種類が無い・allow が通らない・業務の失敗・欄に無い・置き場に無いは全部同じ 404。HEAD・ETag の 304。宣言の無い spec は口が無い。
// `record`:★ の口の `x.blobs.put` は置き場より先に記録(party は `recordParty` のときだけ)。書きの Service の `Blob` の Args は
//   Service の前に付いた印。読みの Service と宣言の無い spec は印を立てない。
// `sweep`:付かないまま `orphanHours` を過ぎた行を消してから媒体を消す。冪等キーの掃除(`purgeIdempotency`)と同じ起床。
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");
const { target, TargetError } = await import("../build/dev/javascript/yumemi/yumemi/server/target.mjs");
const { s3Store } = await import("../build/dev/javascript/yumemi/yumemi/server/aws/s3.mjs");
const { r2Store, guarded, sweepBlobs, declareSweep, mediaPath } = await import("../build/dev/javascript/yumemi/yumemi/server/blobs.mjs");
const { envTarget } = await import("../build/dev/javascript/yumemi/yumemi/server/target/env.mjs");
const { lambda } = await import("../build/dev/javascript/yumemi/yumemi/server/target/lambda.mjs");
const { purgeIdempotency } = await import("../build/dev/javascript/yumemi/yumemi/server/cron.mjs");

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const NOW = new Date("2026-11-13T03:04:05.000Z");
const creds = { keyId: "AKIATESTB11A", secret: "test-b11a-secret", sessionToken: "tok/b11a+=", region: "ap-northeast-1", now: () => NOW };

// ── 偽の置き場(S3 の HTTP と R2 の binding)──────────────────────────────────

/** 偽の S3(path-style と virtual-hosted の両方)。object は key → {body, type} */
function fakeS3(bucket) {
  const objects = new Map();
  const calls = [];
  const keyOf = (url) => {
    const u = new URL(url);
    const path = u.hostname.startsWith(bucket + ".") ? u.pathname.slice(1) : u.pathname.slice(bucket.length + 2);
    return decodeURIComponent(path);
  };
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const u = new URL(url);
    if (init.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ") !== true) return new Response("", { status: 403 });
    if (init.method === "GET" && u.searchParams.get("list-type") === "2") {
      const prefix = u.searchParams.get("prefix") ?? "";
      const max = Number(u.searchParams.get("max-keys") ?? 1000);
      const start = Number(u.searchParams.get("continuation-token") ?? 0);
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      const page = keys.slice(start, start + max);
      const more = start + max < keys.length;
      const xml = `<?xml version="1.0"?><ListBucketResult>${page.map((k) => `<Contents><Key>${k.replace(/&/g, "&amp;")}</Key><Size>${objects.get(k).body.byteLength}</Size><LastModified>2026-11-13T00:00:00.000Z</LastModified></Contents>`).join("")}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + max}</NextContinuationToken>` : ""}</ListBucketResult>`;
      return new Response(xml, { status: 200, headers: { "content-type": "application/xml" } });
    }
    const key = keyOf(url);
    if (init.method === "PUT") {
      objects.set(key, { body: typeof init.body === "string" ? encoder.encode(init.body) : new Uint8Array(init.body), type: init.headers["content-type"] ?? null });
      return new Response("", { status: 200, headers: { etag: '"e1"' } });
    }
    if (init.method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    if (init.method === "GET") {
      const o = objects.get(key);
      if (!o) return new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
      return new Response(o.body, { status: 200, headers: { "content-type": o.type ?? "binary/octet-stream", etag: '"e1"' } });
    }
    return new Response("", { status: 405 });
  };
  return { objects, calls, fetch };
}

/** 偽の R2 の binding */
function fakeR2() {
  const objects = new Map();
  return {
    objects,
    async get(key) {
      const o = objects.get(key);
      return o ? { arrayBuffer: async () => o.body.slice().buffer, httpMetadata: { contentType: o.type }, httpEtag: '"r2"', size: o.body.byteLength } : null;
    },
    async put(key, body, options) {
      objects.set(key, { body: typeof body === "string" ? encoder.encode(body) : new Uint8Array(body), type: options?.httpMetadata?.contentType ?? null });
    },
    async delete(key) { objects.delete(key); },
    async list({ prefix, cursor, limit }) {
      const keys = [...objects.keys()].filter((k) => !prefix || k.startsWith(prefix)).sort();
      const start = Number(cursor ?? 0);
      const page = keys.slice(start, start + limit);
      return { objects: page.map((key) => ({ key, size: objects.get(key).body.byteLength, uploaded: new Date("2026-11-13T00:00:00Z") })), truncated: start + limit < keys.length, cursor: String(start + limit) };
    },
  };
}

// 同じ手順を置き場に当てる(get・put・delete・list)。返りは 1 行の記録
async function exercise(label, store) {
  check(`${label}: get of a missing key is null`, (await store.get("post/none.png")) === null);
  await store.put("post/a b+c.png", encoder.encode("PNG-A"), { contentType: "image/png" });
  await store.put("post/b.png", encoder.encode("PNG-B"), { contentType: "image/png" });
  await store.put("chat/c.png", "PNG-C", { contentType: "image/png" });
  const got = await store.get("post/a b+c.png");
  check(`${label}: put then get returns the bytes and the content type`, got && decoder.decode(got.body) === "PNG-A" && got.contentType === "image/png" && got.size === 5 && typeof got.etag === "string", got && { ...got, body: decoder.decode(got.body) });
  const first = await store.list({ prefix: "post/", limit: 1 });
  const second = await store.list({ prefix: "post/", limit: 1, cursor: first.cursor });
  check(`${label}: list pages by prefix with a cursor`, first.keys.length === 1 && first.keys[0].key === "post/a b+c.png" && first.cursor && second.keys[0].key === "post/b.png" && second.cursor === null && first.keys[0].size === 5, { first, second });
  await store.delete("post/b.png");
  await store.delete("post/never.png");
  const after = await store.list({ prefix: "" });
  check(`${label}: delete removes the key (and a missing key is not an error)`, after.keys.map((k) => k.key).join(",") === "chat/c.png,post/a b+c.png", after);
}

async function s3() {
  const fake = fakeS3("yumemi-media");
  await exercise("s3 path-style (R2 S3 endpoint)", s3Store({ bucket: "yumemi-media", endpoint: "https://acct.r2.cloudflarestorage.com", region: "auto" }, { ...creds, fetch: fake.fetch }));
  const put = fake.calls.find((c) => c.init.method === "PUT");
  check("s3: the object URL is path-style with each key segment RFC 3986 encoded", put.url === "https://acct.r2.cloudflarestorage.com/yumemi-media/post/a%20b%2Bc.png", put.url);
  check("s3: the request is signed for s3 in the given region with the body hash", /Credential=AKIATESTB11A\/20261113\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token,/.test(put.init.headers.authorization) && /^[0-9a-f]{64}$/.test(put.init.headers["x-amz-content-sha256"]), put.init.headers);
  const list = fake.calls.find((c) => new URL(c.url).searchParams.get("list-type") === "2");
  check("s3: ListObjectsV2 goes to the bucket root with list-type=2 and the encoded prefix", list.url.startsWith("https://acct.r2.cloudflarestorage.com/yumemi-media?list-type=2&prefix=post%2F&max-keys=1"), list.url);
  const virtual = fakeS3("yumemi-media");
  const store = s3Store({ bucket: "yumemi-media", region: "ap-northeast-1" }, { ...creds, fetch: virtual.fetch });
  await store.put("x/y.png", "Y", { contentType: "image/png" });
  check("s3: without an endpoint the URL is AWS virtual-hosted", virtual.calls[0].url === "https://yumemi-media.s3.ap-northeast-1.amazonaws.com/x/y.png", virtual.calls[0].url);
  const presigned = await store.presign("GET", "x/y.png", { expires: 300 });
  check("s3: presign GET returns a URL with X-Amz-Expires and a signature over host only", presigned.startsWith("https://yumemi-media.s3.ap-northeast-1.amazonaws.com/x/y.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIATESTB11A%2F20261113%2Fap-northeast-1%2Fs3%2Faws4_request&X-Amz-Date=20261113T030405Z&X-Amz-Expires=300&X-Amz-SignedHeaders=host&X-Amz-Security-Token=tok%2Fb11a%2B%3D&X-Amz-Signature=") && /X-Amz-Signature=[0-9a-f]{64}$/.test(presigned), presigned);
  let refused = null;
  try { await store.presign("POST", "x/y.png"); } catch (error) { refused = error.code; }
  check("s3: presign takes GET and PUT only", refused === "invalid_method", refused);
  const failing = s3Store({ bucket: "b", region: "ap-northeast-1" }, { ...creds, fetch: async () => new Response("<Error><Code>AccessDenied</Code><Message>tok/b11a+=</Message></Error>", { status: 403 }) });
  let error = null;
  try { await failing.get("k"); } catch (e) { error = e; }
  check("s3: an S3 error throws with the <Code> and status, without the message (no token)", error?.code === "AccessDenied" && error?.status === 403 && !String(error?.message).includes("tok/b11a"), error && { code: error.code, status: error.status, message: error.message });
}

async function r2() {
  const binding = fakeR2();
  const store = r2Store(binding);
  await exercise("r2 binding", store);
  check("r2: the binding store has no presign", store.presign === null);
  check("r2: a missing or wrong-shaped binding is no store", r2Store(undefined) === null && r2Store({ get() {} }) === null);
}

async function targets() {
  const binding = fakeR2();
  const workers = envTarget({ MEDIA: binding }, undefined);
  await exercise("workers target", workers.blobs("MEDIA"));
  check("workers target: no binding of that name is null", workers.blobs("OTHER") === null && envTarget({}, undefined).blobs("MEDIA") === null);
  const broken = envTarget({ MEDIA: { ...fakeR2(), get: async () => { throw new Error("r2 down"); } } }, undefined).blobs("MEDIA");
  let error = null;
  try { await broken.get("k"); } catch (e) { error = e; }
  check("workers target: a failing binding throws TargetError blobs_unavailable (503)", error instanceof TargetError && error.code === "blobs_unavailable" && error.status === 503, error && { name: error.name, code: error.code });

  // Lambda:偽の S3 を `fetch` に差し、app の fetch の中で Target の blobs を使う
  const fake = fakeS3("yumemi-media");
  const env = { AWS_ACCESS_KEY_ID: "AKIAROLE", AWS_SECRET_ACCESS_KEY: "role-secret", AWS_SESSION_TOKEN: "role-token", AWS_REGION: "ap-northeast-1", YUMEMI_ORIGIN_SECRET: "origin-secret", MEDIA: "yumemi-media", MEDIA_ENDPOINT: "https://acct.r2.cloudflarestorage.com", MEDIA_REGION: "auto", MEDIA_ACCESS_KEY_ID: "R2KEY", MEDIA_SECRET_ACCESS_KEY: "r2-secret" };
  let seen = null;
  const app = {
    async fetch(_request, t) {
      const store = t.blobs("MEDIA");
      await exercise("lambda target", store);
      seen = { presign: await store.presign("PUT", "post/up.png", { expires: 600 }), none: t.blobs("NOPE") };
      return new Response("ok");
    },
  };
  const handler = lambda(app, { env, fetch: fake.fetch, now: () => NOW.getTime(), awslambda: null });
  const event = { version: "2.0", rawPath: "/", requestContext: { http: { method: "GET", path: "/" } }, headers: { "x-yumemi-origin-secret": "origin-secret", "x-forwarded-host": "api.app.test" } };
  const result = await handler(event, {});
  check("lambda target: the app ran", result.statusCode === 200 && seen !== null, result);
  const put = fake.calls.find((c) => c.init.method === "PUT");
  check("lambda target: MEDIA_ENDPOINT points the S3 API at R2 (path-style), signed with the store's own keys and region auto, no role token", put.url.startsWith("https://acct.r2.cloudflarestorage.com/yumemi-media/") && /Credential=R2KEY\/20261113\/auto\/s3\//.test(put.init.headers.authorization) && !("x-amz-security-token" in put.init.headers), { url: put.url, headers: put.init.headers });
  check("lambda target: presign PUT is the R2 path-style URL", seen.presign.startsWith("https://acct.r2.cloudflarestorage.com/yumemi-media/post/up.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=R2KEY%2F20261113%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261113T030405Z&X-Amz-Expires=600&X-Amz-SignedHeaders=host&X-Amz-Signature="), seen.presign);
  check("lambda target: no bucket env for the store is null", seen.none === null);

  const aws = fakeS3("yumemi-media");
  const roleEnv = { ...env, MEDIA_ENDPOINT: undefined, MEDIA_REGION: undefined, MEDIA_ACCESS_KEY_ID: undefined, MEDIA_SECRET_ACCESS_KEY: undefined };
  let half = null;
  const roleApp = {
    async fetch(_request, t) {
      await t.blobs("MEDIA").put("post/r.png", "R", { contentType: "image/png" });
      return new Response("ok");
    },
  };
  await lambda(roleApp, { env: Object.fromEntries(Object.entries(roleEnv).filter(([, v]) => v !== undefined)), fetch: aws.fetch, now: () => NOW.getTime(), awslambda: null })(event, {});
  check("lambda target: without an endpoint it is AWS S3 virtual-hosted with the role keys and session token", aws.calls[0]?.url === "https://yumemi-media.s3.ap-northeast-1.amazonaws.com/post/r.png" && /Credential=AKIAROLE\/20261113\/ap-northeast-1\/s3\//.test(aws.calls[0].init.headers.authorization) && aws.calls[0].init.headers["x-amz-security-token"] === "role-token", aws.calls[0] && { url: aws.calls[0].url });
  const halfApp = {
    async fetch(_request, t) {
      try { await t.blobs("MEDIA").get("k"); } catch (e) { half = e; }
      return new Response("ok");
    },
  };
  await lambda(halfApp, { env: Object.fromEntries(Object.entries({ ...env, MEDIA_SECRET_ACCESS_KEY: undefined }).filter(([, v]) => v !== undefined)), fetch: fake.fetch, now: () => NOW.getTime(), awslambda: null })(event, {});
  check("lambda target: only one of the store's two keys is refused (TargetError blobs_unavailable)", half instanceof TargetError && half.code === "blobs_unavailable", half && { code: half.code });
}

// ── http.mjs の偽の spec ───────────────────────────────────────────────────────

class Ok { constructor(value) { this[0] = value; } }
class Er { constructor(value) { this[0] = value; } }
class Fail { constructor(value) { this[0] = value; } }
class Accepted {}
class Done { constructor(value) { this[0] = value; } }
class Args { constructor(...fields) { this.fields = fields; } }
const c = {
  tag: (value) => value?.tag ?? (typeof value === "string" ? value : undefined), None: class {}, Some: class { constructor(v) { this[0] = v; } }, toList: (items) => items,
  checked: (value) => value, scalar: {}, parse: (_scalar, value) => value, encode: (value) => value ?? null, blob: { parse: (raw) => raw },
};
const anyone = [{ who: { tag: "anyone" }, at: { tag: "any_phase" }, owner: { tag: "no_owner" } }];
const partyOnly = [{ who: { tag: "party" }, at: { tag: "any_phase" }, owner: { tag: "no_owner" } }];
const record = (name, method, effect, allow = anyone, args = [["id", ["text"]]]) => ({
  name, method, path: "/api/" + name, args, module: { Args, effect: { tag: effect }, service: { allow }, requires: [] },
});
const media = record("note_media", "GET", "read");
const privateMedia = record("note_private", "GET", "read", partyOnly);
const writer = record("note_write", "POST", "write", anyone, [["title", ["text"]], ["cover", ["blob"]], ["more", ["list", ["blob"]]], ["opt", ["option", ["blob"]]]]);
const reader = record("note_search", "GET", "read", anyone, [["cover", ["option", ["blob"]]]]);
const port = { name: "upload", method: "POST", path: "/api/uploads", who: "party" };
const entry = { name: "api", prefix: "/api", credential: null };
const config = { store: "MEDIA", recordParty: true, orphanHours: 24, access: [{ kind: "note", service: "note_media", fields: ["images", "cover"] }, { kind: "secret", service: "note_private", fields: ["images"] }, { kind: "bad", service: "note_write", fields: ["images"] }] };

// 行の表(Service の返り)。id → 返り。"fail" は業務の失敗、"boom" は内部の失敗、"p0001" は RAISE
const rows = {
  n1: { images: ["post/1.png", "post/2.png"], cover: "post/c.png" },
  n2: { images: ["post/9.png"], cover: null },
};
function build({ blobs = config, binding = fakeR2() } = {}) {
  const events = [];
  const run = async (db, name, params) => { events.push({ name, params }); return name === "framework/blob_sweep" ? [] : []; };
  const runtime = {
    step: { Fail, Accepted, Done },
    run,
    invoke: async (s) => {
      events.push({ name: "invoke", service: s.record.name, args: s.args?.fields, clauses: s.clauses });
      const id = s.args?.fields?.[0];
      if (id === "fail") return new Fail({ tag: "not_found" });
      if (id === "boom") throw new Error("db down");
      if (id === "p0001") throw Object.assign(new Error("gone"), { code: "P0001" });
      if (s.record.name === "note_write" || s.record.name === "note_search") return new Done({ ok: true });
      return new Done(rows[id] ?? { images: [] });
    },
    resolveSession: async () => null,
  };
  const ports = { upload: async (s, x) => x.response(s, { key: await x.blobs.put(encoder.encode("BYTES"), { contentType: "image/png", prefix: "post" }) }) };
  const h = http({
    c, registry: [media, privateMedia, writer, reader], attached: [port], Ok, Error: Er, hosts: { api: "API_HOST" }, runtime, roles: {}, ports,
    accepted: {}, args: {}, modules: {}, phaseGates: {}, ...(blobs ? { blobs } : {}),
  });
  return { h, events, binding };
}
const targetOf = (binding) => target({
  after: null, secret: async () => null, vars: (name) => ({ API_HOST: "api.app.test" })[name], outbox: null, limit: async () => true,
  signal: null, app: null, assets: null, blobs: (store) => (store === "MEDIA" ? guarded(r2Store(binding)) : null),
}, undefined);

async function send(app, { method = "GET", path, party = null, headers = {}, body, rec = null }) {
  const request = new Request("https://api.app.test" + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const s = { request, url: new URL(request.url), target: targetOf(app.binding), trace: [], setCookies: [], pathArgs: {}, entry, entries: [entry],
    hosts: ["api.app.test"], at: "2026-11-13T03:00:00.000Z", db: { marker: "db" }, resolved: party ? { party } : null, browser: null };
  const stages = rec ? [app.h.decode, app.h.judge] : [app.h.route, app.h.decode, app.h.judge];
  if (rec) s.record = rec;
  for (const stage of stages) {
    const passed = await stage(s);
    if (passed instanceof Er) { const r = passed[0]; return { status: r.status, text: await r.text(), headers: r.headers }; }
  }
  const value = await app.h.execute(s);
  return { status: value.status, text: value.body ? decoder.decode(new Uint8Array(await value.arrayBuffer())) : "", headers: value.headers };
}

async function read() {
  const app = build();
  await app.binding.put("post/1.png", encoder.encode("ONE"), { httpMetadata: { contentType: "image/png" } });
  await app.binding.put("post/c.png", encoder.encode("COVER"), { httpMetadata: { contentType: "image/jpeg" } });
  await app.binding.put("post/9.png", encoder.encode("NINE"), { httpMetadata: { contentType: "image/png" } });
  const ok = await send(app, { path: "/api" + mediaPath + "note/n1/post/1.png" });
  check("read: a key in the row's field is served from the store", ok.status === 200 && ok.text === "ONE" && ok.headers.get("content-type") === "image/png" && ok.headers.get("cache-control") === "private, max-age=60" && ok.headers.get("x-content-type-options") === "nosniff", { status: ok.status, text: ok.text });
  const invoked = app.events.find((e) => e.name === "invoke");
  check("read: the read Service ran with the URL id as the first Args field and the viewer's clauses", invoked?.service === "note_media" && invoked.args[0] === "n1" && invoked.clauses.length === 1, invoked);
  const cover = await send(app, { path: "/api" + mediaPath + "note/n1/post%2Fc.png" });
  check("read: a single-key field also holds, and an encoded / in the key is the same key", cover.status === 200 && cover.text === "COVER" && cover.headers.get("content-type") === "image/jpeg", cover);
  const hidden = [
    ["another row's key (exists in the store)", "note/n2/post/1.png"],
    ["a key not in any row", "note/n1/post/3.png"],
    ["a key in the row but not in the store", "note/n1/post/2.png"],
    ["an unknown kind", "other/n1/post/1.png"],
    ["a business failure of the Service", "note/fail/post/1.png"],
    ["a RAISE (P0001) of the Service", "note/p0001/post/1.png"],
    ["allow that does not pass the anonymous viewer", "secret/n1/post/1.png"],
    ["a write Service named as the reader", "bad/n1/post/1.png"],
    ["a broken percent escape", "note/n1/post/%E0.png"],
    ["no key", "note/n1"],
  ];
  const bodies = new Set();
  for (const [label, rest] of hidden) {
    const got = await send(app, { path: "/api" + mediaPath + rest });
    bodies.add(got.text);
    check(`read: ${label} is 404`, got.status === 404, { status: got.status, text: got.text });
  }
  check("read: every refusal has the same 404 body (no existence leak)", bodies.size === 1 && [...bodies][0] === '{"code":"not_found"}', [...bodies]);
  const signedIn = await send(app, { path: "/api" + mediaPath + "secret/n1/post/1.png", party: "p-1" });
  check("read: the party-only kind serves a signed-in viewer", signedIn.status === 200 && signedIn.text === "ONE", signedIn);
  const quiet = console.error;
  const logged = [];
  console.error = (line) => logged.push(line);
  const boom = await send(app, { path: "/api" + mediaPath + "note/boom/post/1.png" }).finally(() => { console.error = quiet; });
  check("read: an internal failure of the Service is 503 with the unavailable line, not 404", boom.status === 503 && logged.length === 1 && logged[0].includes('"service":"_yumemi_media"'), { boom, logged });
  const head = await send(app, { method: "HEAD", path: "/api" + mediaPath + "note/n1/post/1.png" });
  check("read: HEAD answers the headers without a body", head.status === 200 && head.text === "" && head.headers.get("content-length") === "3", { status: head.status, text: head.text });
  const etag = ok.headers.get("etag");
  const again = await send(app, { path: "/api" + mediaPath + "note/n1/post/1.png", headers: { "if-none-match": etag } });
  check("read: If-None-Match of the ETag is 304", typeof etag === "string" && again.status === 304 && again.text === "", { etag, status: again.status });
  const down = build({ binding: { ...fakeR2(), get: async () => { throw new Error("r2 down"); } } });
  const unavailable = await send(down, { path: "/api" + mediaPath + "note/n1/post/1.png" });
  check("read: a store failure is 503 upstream_unavailable (target)", unavailable.status === 503 && JSON.parse(unavailable.text).connector === "target", unavailable);
  const plain = build({ blobs: null });
  const none = await send(plain, { path: "/api" + mediaPath + "note/n1/post/1.png" });
  check("read: without blobs the media path is not a route (404 from routing, no Service ran)", none.status === 404 && !plain.events.some((e) => e.name === "invoke"), none);
}

async function recordAndAttach() {
  const app = build();
  const up = await send(app, { method: "POST", path: "/api/uploads", rec: port, party: "p-1", body: {} });
  const key = JSON.parse(up.text)?.key;
  const recorded = app.events.find((e) => e.name === "framework/blob_record");
  check("record: x.blobs.put makes a <prefix>/<uuid>.<ext> key", /^post\/[0-9a-f-]{36}\.png$/.test(key ?? ""), up.text);
  check("record: the row (key, party, at) is written before the store has it", recorded && recorded.params[0] === key && recorded.params[1] === "p-1" && recorded.params[2] === "2026-11-13T03:00:00.000Z" && app.binding.objects.has(key), recorded);
  const anonymous = build({ blobs: { ...config, recordParty: false } });
  await send(anonymous, { method: "POST", path: "/api/uploads", rec: port, party: "p-1", body: {} });
  check("record: recordParty false writes no party", anonymous.events.find((e) => e.name === "framework/blob_record")?.params[1] === null);
  const failing = build({ binding: { ...fakeR2(), put: async () => { throw new Error("down"); } } });
  const refused = await send(failing, { method: "POST", path: "/api/uploads", rec: port, party: "p-1", body: {} });
  check("record: a store failure on put is 503 (the row stays for the sweep)", refused.status === 503 && failing.events.some((e) => e.name === "framework/blob_record"), refused);

  const write = build();
  await send(write, { method: "POST", path: "/api/note_write", rec: writer, party: "p-1", body: { title: "t", cover: "post/a.png", more: ["post/b.png", "post/a.png"], opt: "post/o.png" } });
  const at = write.events.findIndex((e) => e.name === "framework/blob_attach");
  const ran = write.events.findIndex((e) => e.name === "invoke");
  const attach = write.events[at];
  check("record: a write Service's Blob args are attached before the Service runs, once each, with the writer's party", at >= 0 && at < ran && JSON.stringify(attach.params) === JSON.stringify([["post/a.png", "post/b.png", "post/o.png"], "2026-11-13T03:00:00.000Z", "p-1"]), write.events);
  const open = build({ blobs: { ...config, recordParty: false } });
  await send(open, { method: "POST", path: "/api/note_write", rec: writer, party: "p-1", body: { title: "t", cover: "post/a.png", more: [] } });
  check("record: recordParty false attaches without the party parameter", JSON.stringify(open.events.find((e) => e.name === "framework/blob_attach")?.params) === JSON.stringify([["post/a.png"], "2026-11-13T03:00:00.000Z"]), open.events);
  const search = build();
  await send(search, { path: "/api/note_search?cover=post%2Fa.png", rec: reader });
  check("record: a read Service's Blob args are not attached", !search.events.some((e) => e.name === "framework/blob_attach") && search.events.some((e) => e.name === "invoke"), search.events);
  const plain = build({ blobs: null });
  await send(plain, { method: "POST", path: "/api/note_write", rec: writer, party: "p-1", body: { title: "t", cover: "post/a.png", more: [] } });
  check("record: without blobs nothing is attached", !plain.events.some((e) => e.name.startsWith("framework/blob")), plain.events);
}

async function sweep() {
  const binding = fakeR2();
  for (const key of ["post/old1.png", "post/old2.png", "post/keep.png"]) await binding.put(key, encoder.encode("x"));
  const calls = [];
  let batch = [{ key: "post/old1.png" }, { key: "post/old2.png" }];
  const run = async (_db, name, params) => {
    calls.push({ name, params });
    if (name === "framework/blob_sweep") { const rows = batch; batch = []; return rows; }
    return [];
  };
  const t = targetOf(binding);
  check("sweep: before blobs is declared, nothing runs", (await sweepBlobs({ db: {}, t, at: "2026-11-13T03:00:00.000Z" })) === 0 && calls.length === 0);
  declareSweep({ store: "MEDIA", orphanHours: 24 }, run);
  await purgeIdempotency({ db: {}, env: t, run, at: "2026-11-13T03:00:00.000Z" });
  const swept = calls.filter((c) => c.name === "framework/blob_sweep");
  check("sweep: the idempotency sweep's wake also sweeps blobs, with the orphan_hours bound and the batch size", calls[0]?.name === "framework/idempotency_sweep" && swept.length === 1 && swept[0].params[0] === "2026-11-12T03:00:00.000Z" && swept[0].params[1] === 100, calls);
  check("sweep: the swept rows' media are removed from the store and the rest stay", !binding.objects.has("post/old1.png") && !binding.objects.has("post/old2.png") && binding.objects.has("post/keep.png"), [...binding.objects.keys()]);
  let full = Array.from({ length: 100 }, (_, i) => ({ key: `post/f${i}.png` }));
  let rounds = 0;
  declareSweep({ store: "MEDIA", orphanHours: 1 }, async (_db, name) => { if (name !== "framework/blob_sweep") return []; rounds++; const rows = full; full = rounds < 2 ? Array.from({ length: 100 }, (_, i) => ({ key: `post/g${i}.png` })) : [{ key: "post/last.png" }]; return rows; });
  const removed = await sweepBlobs({ db: {}, t, at: "2026-11-13T03:00:00.000Z" });
  check("sweep: a full batch runs another round until a short one", rounds === 3 && removed === 201, { rounds, removed });
  const broken = target({ after: null, secret: async () => null, vars: () => undefined, outbox: null, limit: async () => true, signal: null, app: null, assets: null, blobs: () => guarded({ ...r2Store(fakeR2()), delete: async () => { throw new Error("down"); } }) }, undefined);
  declareSweep({ store: "MEDIA", orphanHours: 24 }, async (_db, name) => (name === "framework/blob_sweep" ? [{ key: "post/x.png" }] : []));
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(line);
  let thrown = null;
  try { await sweepBlobs({ db: {}, t: broken, at: "2026-11-13T03:00:00.000Z" }); } catch (e) { thrown = e; } finally { console.error = original; }
  check("sweep: a store delete failure logs one line without the key and throws after the round", thrown?.code === "blobs_unavailable" && lines.length === 1 && lines[0] === '{"yumemi":"blobs.sweep_failed","code":"blobs_unavailable"}', { thrown: thrown?.code, lines });
}

const which = process.argv[2];
const runs = { s3, r2, targets, read, record: recordAndAttach, sweep };
if (!runs[which]) throw new Error("unknown check: " + which);
await runs[which]();
console.log(out.join("\n"));
