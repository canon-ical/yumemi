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
const { runtime: realRuntime } = await import("../build/dev/javascript/yumemi/yumemi/server/runtime.mjs");
const { claimBlobs } = await import("../build/dev/javascript/yumemi/yumemi/server/blobs.mjs");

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

// key の区間に空・`.`・`..` があれば・本文が字・Uint8Array・ArrayBuffer でなければ、置き場に届く前に断る(B11a r2 ── ゲート 2 の
// P1-4・P2)。`reached` は置き場に届いた回数を返す
async function refusals(label, store, reached) {
  const before = reached();
  const codes = [];
  for (const key of ["post/../secret.png", "post/./a.png", "post//a.png", "/post/a.png", "post/a.png/", "", ".."]) {
    for (const call of [() => store.get(key), () => store.put(key, "X", { contentType: "image/png" }), () => store.delete(key)]) {
      try { await call(); codes.push("passed"); } catch (error) { codes.push(error.code); }
    }
  }
  check(`${label}: keys with an empty, . or .. segment are refused (invalid_key) on get, put and delete`, codes.every((code) => code === "invalid_key") && reached() === before, codes);
  const bodies = [];
  for (const body of [new Blob(["abc"]), new ReadableStream(), { length: 3 }, 12, null]) {
    try { await store.put("post/body.png", body, { contentType: "image/png" }); bodies.push("passed"); } catch (error) { bodies.push(error.code); }
  }
  check(`${label}: a body that is not a string, Uint8Array or ArrayBuffer is refused (invalid_body), not stored as 0 bytes`, bodies.every((code) => code === "invalid_body") && reached() === before, bodies);
  await store.put("post/buffer.png", encoder.encode("BUF").buffer, { contentType: "image/png" });
  const got = await store.get("post/buffer.png");
  check(`${label}: an ArrayBuffer body is stored as its bytes`, got && decoder.decode(got.body) === "BUF", got && decoder.decode(got.body));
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
  let untyped = null;
  try { await store.presign("PUT", "x/y.png"); } catch (error) { untyped = error.code; }
  check("s3: presign PUT without a contentType is refused (content_type_missing)", untyped === "content_type_missing", untyped);
  const typed = await store.presign("PUT", "x/y.png", { expires: 300, contentType: "image/png" });
  check("s3: presign PUT signs content-type with host (the uploader must send the same type)", typed.includes("&X-Amz-SignedHeaders=content-type%3Bhost&") && /X-Amz-Signature=[0-9a-f]{64}$/.test(typed), typed);
  let dotted = null;
  try { await store.presign("GET", "post/../secret.png"); } catch (error) { dotted = error.code; }
  check("s3: presign refuses a key with a .. segment (the URL would fold it into another object)", dotted === "invalid_key", dotted);
  const counted = fakeS3("yumemi-media");
  await refusals("s3", s3Store({ bucket: "yumemi-media", region: "ap-northeast-1" }, { ...creds, fetch: counted.fetch }), () => counted.calls.length);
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
  const counted = fakeR2();
  let reached = 0;
  const spy = { ...counted, get: (...a) => { reached++; return counted.get(...a); }, put: (...a) => { reached++; return counted.put(...a); }, delete: (...a) => { reached++; return counted.delete(...a); } };
  await refusals("r2", r2Store(spy), () => reached);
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
  let invalid = null;
  try { await workers.blobs("MEDIA").get("post/../x.png"); } catch (e) { invalid = e; }
  check("workers target: a refused key is the caller's error invalid_key, not wrapped as blobs_unavailable", invalid?.code === "invalid_key" && !(invalid instanceof TargetError), invalid && { code: invalid.code });

  // Lambda:偽の S3 を `fetch` に差し、app の fetch の中で Target の blobs を使う
  const fake = fakeS3("yumemi-media");
  const env = { AWS_ACCESS_KEY_ID: "AKIAROLE", AWS_SECRET_ACCESS_KEY: "role-secret", AWS_SESSION_TOKEN: "role-token", AWS_REGION: "ap-northeast-1", YUMEMI_ORIGIN_SECRET: "origin-secret", MEDIA: "yumemi-media", MEDIA_ENDPOINT: "https://acct.r2.cloudflarestorage.com", MEDIA_REGION: "auto", MEDIA_ACCESS_KEY_ID: "R2KEY", MEDIA_SECRET_ACCESS_KEY: "r2-secret" };
  let seen = null;
  const app = {
    async fetch(_request, t) {
      const store = t.blobs("MEDIA");
      await exercise("lambda target", store);
      seen = { presign: await store.presign("PUT", "post/up.png", { expires: 600, contentType: "image/png" }), none: t.blobs("NOPE") };
      return new Response("ok");
    },
  };
  const handler = lambda(app, { env, fetch: fake.fetch, now: () => NOW.getTime(), awslambda: null });
  const event = { version: "2.0", rawPath: "/", requestContext: { http: { method: "GET", path: "/" } }, headers: { "x-yumemi-origin-secret": "origin-secret", "x-forwarded-host": "api.app.test" } };
  const result = await handler(event, {});
  check("lambda target: the app ran", result.statusCode === 200 && seen !== null, result);
  const put = fake.calls.find((c) => c.init.method === "PUT");
  check("lambda target: MEDIA_ENDPOINT points the S3 API at R2 (path-style), signed with the store's own keys and region auto, no role token", put.url.startsWith("https://acct.r2.cloudflarestorage.com/yumemi-media/") && /Credential=R2KEY\/20261113\/auto\/s3\//.test(put.init.headers.authorization) && !("x-amz-security-token" in put.init.headers), { url: put.url, headers: put.init.headers });
  check("lambda target: presign PUT is the R2 path-style URL that signs content-type", seen.presign.startsWith("https://acct.r2.cloudflarestorage.com/yumemi-media/post/up.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=R2KEY%2F20261113%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261113T030405Z&X-Amz-Expires=600&X-Amz-SignedHeaders=content-type%3Bhost&X-Amz-Signature="), seen.presign);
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
const record = (name, method, effect, allow = anyone, args = [["id", ["text"]]], extra = {}, requires = []) => ({
  name, method, path: "/api/" + name, args, module: { Args, effect: { tag: effect }, service: { allow }, requires }, ...extra,
});
const media = record("note_media", "GET", "read");
const privateMedia = record("note_private", "GET", "read", partyOnly);
// Service の門(B11a r2 ── ゲート 2 の P0-1 の probe の 3 件と、API key の入口の Service・★ の judge)
const adult = record("note_adult", "GET", "read", anyone, undefined, {}, [{ tag: "declared", kind: "adult" }]);
const gated = record("note_gated", "GET", "read");
const admin = record("note_admin", "GET", "read", anyone, undefined, { entry: "admin" });
const keyed = record("note_keyed", "GET", "read", anyone, undefined, { credential: "api_key" });
const hooked = record("note_hooked", "GET", "read");
const writer = record("note_write", "POST", "write", anyone, [["title", ["text"]], ["cover", ["blob"]], ["more", ["list", ["blob"]]], ["opt", ["option", ["blob"]]]]);
const reader = record("note_search", "GET", "read", anyone, [["cover", ["option", ["blob"]]]]);
const port = { name: "upload", method: "POST", path: "/api/uploads", who: "party" };
const entry = { name: "api", prefix: "/api", credential: null };
const access = (kind, service) => ({ kind, service, fields: ["images", "cover"] });
const config = { store: "MEDIA", recordParty: true, orphanHours: 24, access: [access("note", "note_media"), { kind: "secret", service: "note_private", fields: ["images"] }, { kind: "bad", service: "note_write", fields: ["images"] },
  access("adult", "note_adult"), access("gated", "note_gated"), access("admin", "note_admin"), access("keyed", "note_keyed"), access("hooked", "note_hooked")] };

// 行の表(Service の返り)。id → 返り。"fail" は業務の失敗、"boom" は内部の失敗、"p0001" は RAISE
const rows = {
  n1: { images: ["post/1.png", "post/2.png"], cover: "post/c.png" },
  n2: { images: ["post/9.png"], cover: null },
};
const blobNotFound = () => Object.assign(new Error("blob_not_found"), { code: "P0001" });
// `spec` は http(spec) に重ねる欄(phaseGates・quotas・hooks)。`refuse` は書きの transaction を落とす誤り(DB の RAISE の写し)
function build({ blobs = config, binding = fakeR2(), spec = {}, refuse = null } = {}) {
  const events = [];
  const run = async (db, name, params) => { events.push({ name, params }); return name === "framework/counter_take" ? [{ n: 2 }] : []; };
  const db = {
    marker: "db",
    async transaction(operations) {
      events.push({ name: "transaction", keys: operations.map((o) => o.key), operations });
      if (refuse) throw refuse;
      return operations.map((o) => [{ of: o.key }]);
    },
  };
  const runtime = {
    step: { Fail, Accepted, Done },
    run,
    statement: (key, params) => ({ key, sql: "SQL:" + key, params }),
    invoke: async (s) => {
      events.push({ name: "invoke", service: s.record.name, args: s.args?.fields, clauses: s.clauses, wrapped: s.db !== db });
      const id = s.args?.fields?.[0];
      if (id === "fail") return new Fail({ tag: "not_found" });
      if (id === "boom") throw new Error("db down");
      if (id === "p0001") throw Object.assign(new Error("gone"), { code: "P0001" });
      if (s.record.name === "note_write") {
        // 書きの Service の写し:lock の文・書きの文の transaction を 1 つ(title `twice` は commit の後にもう 1 つ ── enqueue の写し)
        const result = await s.db.transaction([{ key: "verb/lock", sql: "L", params: [], lock: true }, { key: "verb/note", sql: "W", params: [] }]);
        events.push({ name: "service_result", result });
        if (id === "twice") await s.db.transaction([{ key: "framework/outbox_child", sql: "O", params: [] }]);
        return new Done({ ok: true });
      }
      if (s.record.name === "note_search") return new Done({ ok: true });
      return new Done(rows[id] ?? { images: [] });
    },
    resolveSession: async () => null,
  };
  const ports = { upload: async (s, x) => x.response(s, { key: await x.blobs.put(encoder.encode("BYTES"), { contentType: "image/png", prefix: "post" }) }) };
  const h = http({
    c, registry: [media, privateMedia, adult, gated, admin, keyed, hooked, writer, reader], attached: [port], Ok, Error: Er, hosts: { api: "API_HOST" }, runtime, roles: {}, ports,
    accepted: {}, args: {}, modules: {}, phaseGates: { note_gated: ["active"] }, ...(blobs ? { blobs } : {}), ...spec,
  });
  return { h, events, binding, db };
}
const targetOf = (binding) => target({
  after: null, secret: async () => null, vars: (name) => ({ API_HOST: "api.app.test" })[name], outbox: null, limit: async () => true,
  signal: null, app: null, assets: null, blobs: (store) => (store === "MEDIA" ? guarded(r2Store(binding)) : null),
}, undefined);

async function send(app, { method = "GET", path, party = null, headers = {}, body, rec = null }) {
  const request = new Request("https://api.app.test" + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const s = { request, url: new URL(request.url), target: targetOf(app.binding), trace: [], setCookies: [], pathArgs: {}, entry, entries: [entry],
    hosts: ["api.app.test"], at: "2026-11-13T03:00:00.000Z", db: app.db, resolved: party ? { party } : null, browser: null };
  const stages = rec ? [app.h.subject, app.h.decode, app.h.judge] : [app.h.route, app.h.subject, app.h.decode, app.h.judge];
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
  check("read: a key in the row's field is served from the store", ok.status === 200 && ok.text === "ONE" && ok.headers.get("content-type") === "image/png" && ok.headers.get("cache-control") === "private, max-age=60", { status: ok.status, text: ok.text });
  check("read: the media answer is closed (CSP sandbox, nosniff, vary Cookie)", ok.headers.get("content-security-policy") === "default-src 'none'; sandbox" && ok.headers.get("x-content-type-options") === "nosniff" && ok.headers.get("vary") === "Cookie", Object.fromEntries(ok.headers));
  const invoked = app.events.find((e) => e.name === "invoke");
  check("read: the read Service ran with the URL id as the first Args field and the viewer's clauses", invoked?.service === "note_media" && invoked.args[0] === "n1" && invoked.clauses.length === 1, invoked);
  const cover = await send(app, { path: "/api" + mediaPath + "note/n1/post%2Fc.png" });
  check("read: a single-key field also holds, and an encoded / in the key is the same key", cover.status === 200 && cover.text === "COVER" && cover.headers.get("content-type") === "image/jpeg", cover);
  const query = await send(app, { path: "/api" + mediaPath + "note/n1/post/1.png?id=n2" });
  check("read: the query does not reach the Args (the path id wins, n1 is read)", query.status === 200 && query.text === "ONE" && app.events.filter((e) => e.name === "invoke").at(-1).args[0] === "n1", query);
  const hidden = [
    ["another row's key (exists in the store)", "note/n2/post/1.png"],
    ["a key not in any row", "note/n1/post/3.png"],
    ["a key in the row but not in the store", "note/n1/post/2.png"],
    ["an unknown kind", "other/n1/post/1.png"],
    ["a business failure of the Service", "note/fail/post/1.png"],
    ["a RAISE (P0001) of the Service", "note/p0001/post/1.png"],
    ["a write Service named as the reader", "bad/n1/post/1.png"],
    ["a Service whose route is only on the API key entries", "keyed/n1/post/1.png"],
    ["a broken percent escape", "note/n1/post/%E0.png"],
    ["a key with a .. segment", "note/n1/post/%2E%2E/1.png"],
    ["a key with an empty segment", "note/n1/post//1.png"],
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
  check("read: an internal failure of the Service is 503 with the unavailable line, not 404", boom.status === 503 && logged.length === 1 && logged[0].includes('"service":"note_media"'), { boom, logged });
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

// 媒体の口は Service を直に呼ぶときと同じ門を通る(B11a r2 ── ゲート 2 の P0-1)。直す前の形はどれも 200 で本文を出していた
async function gates() {
  const app = build({ spec: { hooks: { judge: (s, x) => { if (s.record.name === "note_hooked") x.fail("forbidden", 403); } } } });
  await app.binding.put("post/1.png", encoder.encode("ONE"), { httpMetadata: { contentType: "image/png" } });
  const cases = [
    ["Declared(\"adult\") without the declaration", "adult", "note_adult", '{"code":"declaration_missing","declaration":"adult"}'],
    ["a phase gate the viewer is not in", "gated", "note_gated", '{"code":"forbidden"}'],
    ["a Service of another entry (entry: admin)", "admin", "note_admin", '{"code":"forbidden"}'],
    ["the ★ judge hook", "hooked", "note_hooked", '{"code":"forbidden"}'],
    ["allow that does not pass the anonymous viewer", "secret", "note_private", '{"code":"forbidden"}'],
  ];
  for (const [label, kind, service, body] of cases) {
    const viaMedia = await send(app, { path: "/api" + mediaPath + kind + "/n1/post/1.png" });
    const direct = await send(app, { path: "/api/" + service + "?id=n1" });
    check(`gates: ${label} is the same 403 as the direct call`, viaMedia.status === 403 && direct.status === 403 && viaMedia.text === body && direct.text === body, { viaMedia: [viaMedia.status, viaMedia.text], direct: [direct.status, direct.text] });
  }
  check("gates: no refused Service ran", !app.events.some((e) => e.name === "invoke" && e.service !== "note_media"), app.events.filter((e) => e.name === "invoke"));
  const counted = build({ spec: { quotas: [{ name: "media", services: ["note_media"], party: 1, browser: 0, zone: "UTC" }] } });
  await counted.binding.put("post/1.png", encoder.encode("ONE"), { httpMetadata: { contentType: "image/png" } });
  const over = await send(counted, { path: "/api" + mediaPath + "note/n1/post/1.png", party: "p-1" });
  const anonymous = await send(counted, { path: "/api" + mediaPath + "note/n1/post/1.png" });
  check("gates: the Service's quota counts the media read (party over the ceiling, anonymous unidentified)", over.status === 429 && JSON.parse(over.text).reason === "exhausted" && anonymous.status === 429 && JSON.parse(anonymous.text).reason === "unidentified" && counted.events.some((e) => e.name === "framework/counter_take" && e.params[0] === "quota:media") && !counted.events.some((e) => e.name === "invoke"), { over: over.text, anonymous: anonymous.text });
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
  // ★ の口の `x.blobs` の引数の誤りは ★ の誤り:503 unavailable と log の 1 行(code だけ、値は出さない)(B11a r3 ── ゲート 2 の 2 回目の P2-2)
  for (const [code, use] of [["invalid_body", (x) => x.blobs.put({ secret: "VALUE" }, { contentType: "image/png", prefix: "post" })], ["invalid_key", (x) => x.blobs.get("post/../VALUE.png")]]) {
    const wrong = build({ spec: { ports: { upload: async (s, x) => x.response(s, { got: await use(x) }) } } });
    const logged = [];
    const original = console.error;
    console.error = (line) => logged.push(String(line));
    let got;
    try { got = await send(wrong, { method: "POST", path: "/api/uploads", rec: port, party: "p-1", body: {} }); } finally { console.error = original; }
    check(`record: a ★ port's ${code} is 503 unavailable with one log line of the code and no value`, got.status === 503 && got.text === '{"code":"unavailable"}' && logged.length === 1 && JSON.parse(logged[0]).yumemi === "request.unavailable" && JSON.parse(logged[0]).code === code && !logged[0].includes("VALUE"), { got, logged });
  }
  const failing = build({ binding: { ...fakeR2(), put: async () => { throw new Error("down"); } } });
  const refused = await send(failing, { method: "POST", path: "/api/uploads", rec: port, party: "p-1", body: {} });
  check("record: a store failure on put is 503 (the row stays for the sweep)", refused.status === 503 && failing.events.some((e) => e.name === "framework/blob_record"), refused);

  // 付いた印は書きの Service の transaction の中の 1 文(B11a r2 ── ゲート 2 の P1-1)
  const write = build();
  const wrote = await send(write, { method: "POST", path: "/api/note_write", rec: writer, party: "p-1", body: { title: "t", cover: "post/a.png", more: ["post/b.png", "post/a.png"], opt: "post/o.png" } });
  const tx = write.events.filter((e) => e.name === "transaction");
  const claim = tx[0]?.operations.find((o) => o.key === "framework/blob_attach");
  check("record: no autocommit statement before the Service (the claim rides the write's transaction)", wrote.status === 200 && !write.events.some((e) => e.name === "framework/blob_attach") && tx.length === 1, write.events.map((e) => e.name));
  check("record: the claim is one statement after the lock, before the write, with the keys once each, at, the orphan bound and the writer's party", JSON.stringify(tx[0]?.keys) === JSON.stringify(["verb/lock", "framework/blob_attach", "verb/note"]) && claim.sql === "SQL:framework/blob_attach" && JSON.stringify(claim.params) === JSON.stringify([["post/a.png", "post/b.png", "post/o.png"], "2026-11-13T03:00:00.000Z", "2026-11-12T03:00:00.000Z", "p-1"]), tx[0]);
  const result = write.events.find((e) => e.name === "service_result")?.result;
  check("record: the runtime reads the results of its own statements only (the claim's result is taken out)", JSON.stringify(result) === JSON.stringify([[{ of: "verb/lock" }], [{ of: "verb/note" }]]), result);
  const twice = build();
  await send(twice, { method: "POST", path: "/api/note_write", rec: writer, party: "p-1", body: { title: "twice", cover: "post/a.png", more: [] } });
  const later = twice.events.filter((e) => e.name === "transaction");
  check("record: a later transaction of the same request (after the commit) has no claim", later.length === 2 && later[0].keys.includes("framework/blob_attach") && !later[1].keys.includes("framework/blob_attach"), later.map((e) => e.keys));
  const refusedClaim = build({ refuse: blobNotFound() });
  const notFound = await send(refusedClaim, { method: "POST", path: "/api/note_write", rec: writer, party: "p-1", body: { title: "t", cover: "post/other.png", more: [] } });
  check("record: a refused claim (RAISE blob_not_found) fails the request as the business failure 422 blob_not_found", notFound.status === 422 && notFound.text === '{"code":"blob_not_found"}', notFound);
  // 断り(reject)の transaction は包みを通さない ── 本物の runtime の reject で、断りの verb の書きに印の文が入らない(B11a r3 ──
  // ゲート 2 の 2 回目の P1-2)
  const rejectTx = [];
  const rt = realRuntime({ SQL: { "verb/reject_note": "R", "framework/audit": "A", "framework/blob_attach": "C" }, c, manualVerbs: { names: new Set() }, verbs: {} });
  const rs = { record: { name: "note_write" }, db: { async transaction(operations) { rejectTx.push(operations.map((o) => o.key)); return operations.map(() => []); } }, at: "2026-11-13T03:00:00.000Z", seed: "s-1", env: {}, target: targetOf(fakeR2()), resolved: { party: "p-1" } };
  claimBlobs(config, rs, ["post/a.png"], rt.statement);
  await rt.makeContext(rs).reject(async (isolated) => { isolated.pending.push(rt.statement("verb/reject_note", [])); });
  check("record: the refusal's transaction (reject) has no claim — a refused write sets no mark", rejectTx.length === 1 && rejectTx[0][0] === "verb/reject_note" && !rejectTx[0].includes("framework/blob_attach"), rejectTx);
  const open = build({ blobs: { ...config, recordParty: false } });
  await send(open, { method: "POST", path: "/api/note_write", rec: writer, party: "p-1", body: { title: "t", cover: "post/a.png", more: [] } });
  const openClaim = open.events.find((e) => e.name === "transaction")?.operations.find((o) => o.key === "framework/blob_attach");
  check("record: recordParty false claims without the party parameter", JSON.stringify(openClaim?.params) === JSON.stringify([["post/a.png"], "2026-11-13T03:00:00.000Z", "2026-11-12T03:00:00.000Z"]), openClaim);
  const search = build();
  await send(search, { path: "/api/note_search?cover=post%2Fa.png", rec: reader });
  check("record: a read Service's Blob args are not claimed (the db is not wrapped)", search.events.some((e) => e.name === "invoke" && e.wrapped === false) && !search.events.some((e) => e.name === "transaction"), search.events);
  const plain = build({ blobs: null });
  await send(plain, { method: "POST", path: "/api/note_write", rec: writer, party: "p-1", body: { title: "t", cover: "post/a.png", more: [] } });
  check("record: without blobs nothing is claimed", !plain.events.some((e) => e.name.startsWith("framework/blob")) && plain.events.find((e) => e.name === "transaction")?.keys.join(",") === "verb/lock,verb/note", plain.events);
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

// 付いた印の 1 文(生成の `framework/blob_attach`、record_party)を本物の PostgreSQL で流す(B11a r2 ── ゲート 2 の P1-1)。
// gleam の test は回さない(PG が要る)。`B11A_PG_HOST`(socket の dir か host)・`B11A_PG_PORT`・`B11A_PG_USER` の PG に
// 使い捨ての database を作って消す。書きの transaction の写しは `BEGIN; EXECUTE claim(…); <書き>; COMMIT`(Neon の HTTP の
// transaction と同じく、どこかの文が落ちれば全部取り消し)
async function claimPg() {
  const { spawn } = await import("node:child_process");
  const { readFileSync } = await import("node:fs");
  const { SQL } = await import("../gen/fixtures/blobs/src/gen/sql.mjs");
  const ddl = readFileSync(new URL("../gen/fixtures/blobs/db/framework/blob.sql", import.meta.url), "utf8");
  const base = ["-h", process.env.B11A_PG_HOST ?? "127.0.0.1", "-p", process.env.B11A_PG_PORT ?? "5432", "-U", process.env.B11A_PG_USER ?? "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"];
  const database = "b11a_claim_" + process.pid;
  const psql = (sql, db = database) => new Promise((resolve) => {
    const started = Date.now();
    const child = spawn("psql", [...base, "-d", db, "-f", "-"], { env: { ...process.env, PGOPTIONS: "-c lc_messages=C" } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code, stdout: stdout.trim(), stderr: stderr.trim(), ms: Date.now() - started }));
    child.stdin.end(sql);
  });
  const created = await psql(`CREATE DATABASE ${database};`, "postgres");
  if (created.code !== 0) { check("claim_pg: a scratch database is made", false, created.stderr); return; }
  try {
    const setup = await psql(`CREATE SCHEMA framework;
CREATE FUNCTION framework.require_rows(affected bigint, code text) RETURNS bigint LANGUAGE plpgsql AS $$
BEGIN
 IF affected = 0 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE=code; END IF;
 RETURN affected;
END $$;
${ddl}
CREATE TABLE note(id text PRIMARY KEY, cover text);
INSERT INTO framework.blob(key,party,created_at,attached_at) VALUES
 ('post/mine.png','p-1','2026-11-13T02:00:00Z',NULL),
 ('post/mine2.png','p-1','2026-11-13T02:00:00Z',NULL),
 ('post/mine3.png','p-1','2026-11-13T02:00:00Z',NULL),
 ('post/mine4.png','p-1','2026-11-13T02:00:00Z',NULL),
 ('post/other.png','p-2','2026-11-13T02:00:00Z',NULL),
 ('post/attached.png','p-1','2026-11-13T02:00:00Z','2026-11-13T02:30:00Z'),
 ('post/attached_old.png','p-1','2026-11-11T02:00:00Z','2026-11-11T02:30:00Z'),
 ('post/attached_other.png','p-2','2026-11-13T02:00:00Z','2026-11-13T02:30:00Z'),
 ('post/open.png',NULL,'2026-11-13T02:00:00Z',NULL),
 ('post/open_attached.png',NULL,'2026-11-13T02:00:00Z','2026-11-13T02:30:00Z'),
 ('post/old.png','p-1','2026-11-12T02:00:00Z',NULL),
 ('post/race.png','p-1','2026-11-13T02:00:00Z',NULL);`);
    check("claim_pg: the DDL and the rows are set up", setup.code === 0, setup.stderr);
    const prepare = `PREPARE claim(text[],timestamptz,timestamptz,text) AS ${SQL["framework/blob_attach"].trim().replace(/;$/, "")};\n`;
    const write = (keys, id, party = "p-1", at = "2026-11-13T03:00:00Z") => `${prepare}BEGIN;\nEXECUTE claim(ARRAY[${keys.map((k) => `'${k}'`).join(",")}]::text[],'${at}','2026-11-12T03:00:00Z','${party}');\nINSERT INTO note VALUES('${id}','${keys[0]}');\nCOMMIT;\n`;
    const attachedAt = async (key) => (await psql(`SELECT to_char(attached_at AT TIME ZONE 'UTC','HH24:MI') FROM framework.blob WHERE key='${key}';`)).stdout;
    const attached = async () => Object.fromEntries((await psql("SELECT key, attached_at IS NOT NULL FROM framework.blob ORDER BY key;")).stdout.split("\n").map((line) => line.split("|")).map(([k, v]) => [k, v === "t"]));
    const good = await psql(write(["post/mine.png", "post/mine2.png"], "n1"));
    let state = await attached();
    check("claim_pg: the uploader's own unattached keys inside orphan_hours are claimed with the write", good.code === 0 && state["post/mine.png"] && state["post/mine2.png"], { good, state });
    for (const [label, keys] of [
      ["another party's key", ["post/other.png"]],
      ["another party's attached key", ["post/attached_other.png"]],
      ["a key past orphan_hours", ["post/old.png"]],
      ["a key with no row", ["post/none.png"]],
      ["one bad key among good ones (the good one is not claimed either)", ["post/mine3.png", "post/other.png"]],
    ]) {
      const got = await psql(write(keys, "n-" + label.length));
      const notes = (await psql("SELECT count(*) FROM note;")).stdout;
      state = await attached();
      check(`claim_pg: ${label} is refused with blob_not_found and the write is rolled back`, got.code !== 0 && /ERROR:\s+blob_not_found/.test(got.stderr) && notes === "1" && !state["post/mine3.png"] && !state["post/other.png"], { got: got.stderr, notes, state });
    }
    const failed = await psql(write(["post/mine4.png"], "n1"));
    state = await attached();
    check("claim_pg: when the write fails (duplicate key) the claim is rolled back too", failed.code !== 0 && /duplicate key/.test(failed.stderr) && state["post/mine4.png"] === false, { failed: failed.stderr, state });
    const party = await psql(write(["post/mine4.png"], "n9", "p-2"));
    check("claim_pg: a writer of another party cannot claim the key (record_party)", party.code !== 0 && /blob_not_found/.test(party.stderr), party.stderr);
    // 編集の画面の送り直し(B11a r3 ── ゲート 2 の 2 回目の P1-1、案 a):自分の付いた key は、付いていない key と一緒でも、
    // orphan_hours を過ぎていても通り、付いた時刻は最初のまま
    const resend = await psql(write(["post/attached.png", "post/attached_old.png", "post/mine4.png"], "n2", "p-1", "2026-11-13T03:30:00Z"));
    state = await attached();
    check("claim_pg: the writer's own attached keys (even past orphan_hours) are sent again together with a new key and the write goes through", resend.code === 0 && state["post/mine4.png"] && (await psql("SELECT count(*) FROM note WHERE id='n2';")).stdout === "1", { resend: resend.stderr, state });
    check("claim_pg: a resent attached key keeps its first attached_at (the new one gets the write's at)", (await attachedAt("post/attached.png")) === "02:30" && (await attachedAt("post/attached_old.png")) === "02:30" && (await attachedAt("post/mine4.png")) === "03:30");
    // record_party でない形(gleam の test が字を縛る):持ち主を確かめられないので、付いた key は断ったまま
    const openPrepare = `PREPARE open_claim(text[],timestamptz,timestamptz) AS WITH held AS (SELECT key FROM framework.blob WHERE key=ANY($1::text[]) AND attached_at IS NULL AND created_at>$3::timestamptz FOR UPDATE), attached AS (UPDATE framework.blob SET attached_at=$2::timestamptz WHERE key IN (SELECT key FROM held) RETURNING key)\nSELECT framework.require_rows(CASE WHEN count(*)=cardinality($1::text[]) THEN 1 ELSE 0 END,'blob_not_found') FROM attached;\n`;
    const openWrite = (key, id) => `${openPrepare}BEGIN;\nEXECUTE open_claim(ARRAY['${key}']::text[],'2026-11-13T03:00:00Z','2026-11-12T03:00:00Z');\nINSERT INTO note VALUES('${id}','${key}');\nCOMMIT;\n`;
    const openAttached = await psql(openWrite("post/open_attached.png", "o1"));
    const openFresh = await psql(openWrite("post/open.png", "o2"));
    check("claim_pg: without record_party an attached key is refused and an unattached one is claimed", openAttached.code !== 0 && /blob_not_found/.test(openAttached.stderr) && openFresh.code === 0, { attached: openAttached.stderr, fresh: openFresh.stderr });
    // 並んだ 2 本(同じ party):A が FOR UPDATE で行を握ったまま待つ間、B は待ち、A の commit の後に「付いた・同じ party」を
    // 見て通る(付いた時刻は A のまま)。他の party の B は待った後も断られる
    const first = psql(`${prepare}BEGIN;\nEXECUTE claim(ARRAY['post/race.png']::text[],'2026-11-13T03:00:00Z','2026-11-12T03:00:00Z','p-1');\nSELECT pg_sleep(1.5);\nINSERT INTO note VALUES('race-a','post/race.png');\nCOMMIT;\n`);
    await new Promise((r) => setTimeout(r, 300));
    const [second, stranger] = await Promise.all([psql(write(["post/race.png"], "race-b", "p-1", "2026-11-13T03:30:00Z")), psql(write(["post/race.png"], "race-c", "p-2"))]);
    const winner = await first;
    check("claim_pg: two writes of one party racing for one key — the second waits for the first's lock and goes through, keeping the first's attached_at", winner.code === 0 && second.code === 0 && second.ms >= 900 && (await attachedAt("post/race.png")) === "03:00", { winner: winner.stderr, second: [second.stderr, second.ms] });
    check("claim_pg: a writer of another party racing for the key is refused", stranger.code !== 0 && /blob_not_found/.test(stranger.stderr), stranger.stderr);
  } finally {
    await psql(`DROP DATABASE IF EXISTS ${database};`, "postgres");
  }
}

const which = process.argv[2];
const runs = { s3, r2, targets, read, gates, record: recordAndAttach, sweep, claim_pg: claimPg };
if (!runs[which]) throw new Error("unknown check: " + which);
await runs[which]();
console.log(out.join("\n"));
