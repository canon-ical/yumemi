// yumemi-016-b11b(0.16.0 B11b)── 大きな上げ(multipart・presign)、presign の PUT の記録、外れた媒体の掃除。
// `yumemi_016_b11b_test_ffi.mjs` が `node test/yumemi_016_b11b_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。
// AWS にも R2 にも触らない(偽の HTTP と偽の binding)。
// `s3`:Lambda の指し先(S3)。★ の口の `x.blobs.upload` が key を作って記録し、multipart を始めて部分ごとの presign の URL を返す。
//   偽の S3 は presign の署名を確かめ直す(署名した大きさ・key・部分の番号を替えると 403)。部分を直に上げて `complete` で
//   1 つの object になる。`abort`、他人の・付いた・行の無い key の終えは 404。部分の URL は関数を指さない。
// `r2`:Workers の指し先(R2 の binding)。部分の URL は入口の `/_yumemi/blobs/part?t=<札>`。札の大きさちょうどの本文だけを
//   置き、札の改ざん・期限切れ・別の大きさは断る。Lambda の置き場(部分を受けない)では 404。
// `presign`:`x.blobs.presign('PUT', {...})` は key を作って記録してから URL を返す。記録の key と URL の key が同じで、URL の key を
//   替えた PUT は通らない。★ が key を渡す形は断る。GET は今まで通り。
// `sweep`:`detach` を宣言した掃除は、消しの前に外れた印を戻す文を回す(満ちる限り)。宣言しなければ回さない。
// `sweep_pg`:生成の `framework/blob_detach`・`framework/blob_sweep`(fixture `gen/fixtures/blobs`、Tag の `Blob` の欄 3 つ)を
//   本物の PostgreSQL で流す。行から外した媒体・消した行の媒体は戻されてから `orphan_hours` の後に消え、生きた参照は残る。
//   gleam の test からは呼ばない(`B11B_PG_HOST`・`B11B_PG_PORT`・`B11B_PG_USER` を渡して手で回す)。
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");
const { target } = await import("../build/dev/javascript/yumemi/yumemi/server/target.mjs");
const { s3Store } = await import("../build/dev/javascript/yumemi/yumemi/server/aws/s3.mjs");
const { presign } = await import("../build/dev/javascript/yumemi/yumemi/server/aws/sigv4.mjs");
const { r2Store, guarded, sweepBlobs, declareSweep, partBytes, signPart } = await import("../build/dev/javascript/yumemi/yumemi/server/blobs.mjs");

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const AT = "2026-11-13T03:00:00.000Z";
const NOW = new Date(AT);
const creds = { keyId: "AKIATESTB11B", secret: "test-b11b-secret", sessionToken: "tok/b11b+=", region: "ap-northeast-1", now: () => NOW };
const HMAC = "test-b11b-hmac-0123456789abcdef0123456789";

// ── 偽の置き場 ──────────────────────────────────────────────────────────────

/** 偽の S3(path-style)。header の署名(authorization)と presign の URL の両方を受け、presign は署名を確かめ直す */
function fakeS3(bucket, { completeError = false } = {}) {
  const objects = new Map();
  const uploads = new Map();
  const calls = [];
  let next = 0;
  const keyOf = (u) => decodeURIComponent(u.pathname.slice(bucket.length + 2));
  // presign の URL を同じ鍵で組み直して同じ字になるか(送った大きさ・型で)。key・番号・大きさを替えれば違う
  async function presignedOk(u, init) {
    const query = new URLSearchParams(u.search);
    const signedHeaders = (query.get("X-Amz-SignedHeaders") ?? "").split(";");
    const own = u.search.slice(1).split("&").filter((pair) => !pair.startsWith("X-Amz-")).join("&");
    const base = u.origin + u.pathname + (own ? "?" + own : "");
    const headers = {};
    for (const name of signedHeaders) {
      if (name === "host") continue;
      if (name === "content-length") headers[name] = String(init.body?.byteLength ?? 0);
      else headers[name] = init.headers?.[name] ?? "";
    }
    const amzDate = query.get("X-Amz-Date");
    const now = new Date(`${amzDate.slice(0, 4)}-${amzDate.slice(4, 6)}-${amzDate.slice(6, 8)}T${amzDate.slice(9, 11)}:${amzDate.slice(11, 13)}:${amzDate.slice(13, 15)}Z`);
    const region = (query.get("X-Amz-Credential") ?? "").split("/")[2];
    const again = await presign({ method: init.method, url: base, expires: Number(query.get("X-Amz-Expires")), headers }, { ...creds, region, now });
    return again === u.toString();
  }
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ url: String(url), method: init.method, headers: init.headers });
    const presigned = u.searchParams.has("X-Amz-Signature");
    if (presigned ? !(await presignedOk(u, init)) : init.headers?.authorization?.startsWith("AWS4-HMAC-SHA256 ") !== true) return new Response("<Error><Code>SignatureDoesNotMatch</Code></Error>", { status: 403 });
    const key = keyOf(u);
    if (init.method === "POST" && u.search === "?uploads") {
      const id = `up-${++next}+/=`;
      uploads.set(id, { key, type: init.headers["content-type"] ?? null, parts: new Map() });
      return new Response(`<?xml version="1.0"?><InitiateMultipartUploadResult><Bucket>${bucket}</Bucket><Key>${key}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`, { status: 200 });
    }
    const uploadId = u.searchParams.get("uploadId");
    if (uploadId !== null) {
      const upload = uploads.get(uploadId);
      if (!upload || upload.key !== key) return new Response("<Error><Code>NoSuchUpload</Code></Error>", { status: 404 });
      if (init.method === "PUT") {
        const part = Number(u.searchParams.get("partNumber"));
        upload.parts.set(part, new Uint8Array(init.body));
        return new Response(null, { status: 200, headers: { etag: `"p${part}"` } });
      }
      if (init.method === "DELETE") { uploads.delete(uploadId); return new Response(null, { status: 204 }); }
      if (init.method === "POST") {
        if (completeError) return new Response("<Error><Code>InternalError</Code></Error>", { status: 200 });
        const listed = [...String(init.body).matchAll(/<Part><ETag>([^<]*)<\/ETag><PartNumber>(\d+)<\/PartNumber><\/Part>/g)].map(([, etag, n]) => ({ etag: etag.replaceAll("&quot;", '"'), n: Number(n) }));
        if (!listed.length || listed.some(({ etag, n }) => etag !== `"p${n}"` || !upload.parts.has(n))) return new Response("<Error><Code>InvalidPart</Code></Error>", { status: 400 });
        const chunks = listed.map(({ n }) => upload.parts.get(n));
        const body = new Uint8Array(chunks.reduce((a, c) => a + c.byteLength, 0));
        let at = 0;
        for (const chunk of chunks) { body.set(chunk, at); at += chunk.byteLength; }
        objects.set(key, { body, type: upload.type });
        uploads.delete(uploadId);
        return new Response("<CompleteMultipartUploadResult><ETag>\"m\"</ETag></CompleteMultipartUploadResult>", { status: 200 });
      }
    }
    if (init.method === "PUT") {
      objects.set(key, { body: new Uint8Array(init.body), type: init.headers["content-type"] ?? null });
      return new Response(null, { status: 200, headers: { etag: '"e1"' } });
    }
    return new Response("", { status: 405 });
  };
  return { objects, uploads, calls, fetch };
}

/** 偽の R2 の binding(multipart あり) */
function fakeR2() {
  const objects = new Map();
  const uploads = new Map();
  let next = 0;
  const binding = {
    objects, uploads,
    async get(key) { const o = objects.get(key); return o ? { arrayBuffer: async () => o.body.slice().buffer, httpMetadata: { contentType: o.type }, httpEtag: '"r2"' } : null; },
    async put(key, body, options) { objects.set(key, { body: new Uint8Array(body), type: options?.httpMetadata?.contentType ?? null }); },
    async delete(key) { objects.delete(key); },
    async list() { return { objects: [], truncated: false }; },
    async createMultipartUpload(key, options) {
      const uploadId = `r2-${++next}`;
      uploads.set(uploadId, { key, type: options?.httpMetadata?.contentType ?? null, parts: new Map() });
      return { key, uploadId };
    },
    resumeMultipartUpload(key, uploadId) {
      const upload = () => { const u = uploads.get(uploadId); if (!u || u.key !== key) throw new Error("NoSuchUpload"); return u; };
      return {
        async uploadPart(part, body) { upload().parts.set(part, new Uint8Array(body)); return { partNumber: part, etag: `r2e${part}` }; },
        async abort() { upload(); uploads.delete(uploadId); },
        async complete(parts) {
          const u = upload();
          if (parts.some((p) => p.etag !== `r2e${p.partNumber}` || !u.parts.has(p.partNumber))) throw new Error("InvalidPart");
          const chunks = parts.map((p) => u.parts.get(p.partNumber));
          const body = new Uint8Array(chunks.reduce((a, c) => a + c.byteLength, 0));
          let at = 0;
          for (const chunk of chunks) { body.set(chunk, at); at += chunk.byteLength; }
          objects.set(key, { body, type: u.type });
          uploads.delete(uploadId);
          return { key, size: body.byteLength };
        },
      };
    },
  };
  return binding;
}

// ── http(spec) の写し ─────────────────────────────────────────────────────────

class Ok { constructor(v) { this[0] = v; } }
class Er { constructor(v) { this[0] = v; } }
const c = { tag: (value) => value?.tag ?? (typeof value === "string" ? value : undefined), None: class {}, Some: class { constructor(v) { this[0] = v; } }, toList: (items) => items, checked: (v) => v, scalar: {}, parse: (_s, v) => v, encode: (v) => v ?? null, blob: { parse: (raw) => raw } };
const entry = { name: "api", prefix: "/api", credential: null };
const ports = [
  { name: "upload_start", method: "POST", path: "/api/uploads", who: "party" },
  { name: "upload_complete", method: "POST", path: "/api/uploads/complete", who: "party" },
  { name: "upload_abort", method: "POST", path: "/api/uploads/abort", who: "party" },
  { name: "upload_presign", method: "POST", path: "/api/uploads/presign", who: "party" },
];
const config = { store: "MEDIA", recordParty: true, orphanHours: 24, access: [] };

// 偽の `framework.blob`(record・pending だけを写す)。行は {key, party, created_at, attached_at}
function fakeDb() {
  const rows = new Map();
  const events = [];
  const run = async (_db, name, params) => {
    events.push({ name, params });
    if (name === "framework/blob_record") { rows.set(params[0], { key: params[0], party: params[1], created_at: params[2], attached_at: null }); return []; }
    if (name === "framework/blob_pending") {
      const row = rows.get(params[0]);
      const ok = row && row.attached_at === null && row.created_at > params[1] && (params.length < 3 || row.party === params[2]);
      return ok ? [{ key: row.key }] : [];
    }
    return [];
  };
  return { rows, events, run };
}

function build({ store, blobs = config, portImpl }) {
  const db = fakeDb();
  const runtime = { step: { Fail: class {}, Accepted: class {}, Done: class {} }, run: db.run, statement: (key, params) => ({ key, params }), invoke: async () => { throw new Error("no service"); }, resolveSession: async () => null };
  const h = http({ c, registry: [], attached: ports, Ok, Error: Er, hosts: { api: "API_HOST" }, runtime, roles: {}, ports: portImpl, accepted: {}, args: {}, modules: {}, phaseGates: {}, ...(blobs ? { blobs } : {}) });
  const t = target({ after: null, secret: async (name) => (name === "SECRET_HMAC" ? HMAC : null), vars: (name) => ({ API_HOST: "api.app.test" })[name], outbox: null, limit: async () => true, signal: null, app: null, assets: null, blobs: (name) => (name === "MEDIA" ? store : null) }, undefined);
  return { h, db, t };
}

// ★ の口:本文の JSON(`s.args`)で `x.blobs` を呼び、返りをそのまま返す
const portImpl = {
  upload_start: async (s, x) => x.response(s, await x.blobs.upload(s.args)),
  upload_complete: async (s, x) => x.response(s, await x.blobs.complete(s.args)),
  upload_abort: async (s, x) => { await x.blobs.abort(s.args); return x.response(s, { aborted: true }); },
  upload_presign: async (s, x) => { const { method, key, options } = s.args; return x.response(s, await x.blobs.presign(method, key ?? options, options)); },
};

async function send(app, { method = "POST", url, party = "p-1", body, raw, headers = {}, at = AT }) {
  const request = new Request(url, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : raw ? { body: raw } : {}) });
  const s = { request, url: new URL(request.url), target: app.t, trace: [], setCookies: [], pathArgs: {}, entry, entries: [entry], hosts: ["api.app.test"], at, db: {}, resolved: party ? { party } : null, browser: null };
  for (const stage of [app.h.route, app.h.subject, app.h.decode, app.h.judge]) {
    const passed = await stage(s);
    if (passed instanceof Er) { const r = passed[0]; return { status: r.status, text: await r.text(), headers: r.headers }; }
  }
  const value = await app.h.execute(s);
  return { status: value.status, text: value.body ? decoder.decode(new Uint8Array(await value.arrayBuffer())) : "", headers: value.headers };
}
const json = (r) => { try { return JSON.parse(r.text); } catch { return null; } };
const bytesOf = (n, seed) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed) % 251);
const quiet = async (fn) => { const original = console.error; const lines = []; console.error = (l) => lines.push(String(l)); try { return [await fn(), lines]; } finally { console.error = original; } };

// ── s3:Lambda の指し先 ─────────────────────────────────────────────────────────

async function s3() {
  const fake = fakeS3("yumemi-media");
  const store = guarded(s3Store({ bucket: "yumemi-media", endpoint: "https://acct.r2.cloudflarestorage.com", region: "auto" }, { ...creds, fetch: fake.fetch }));
  const app = build({ store, portImpl });
  const size = 2 * partBytes + 12345;
  const started = await send(app, { url: "https://api.app.test/api/uploads", body: { contentType: "video/mp4", prefix: "post", size } });
  const plan = json(started);
  check("s3: upload makes a <prefix>/<uuid>.<ext> key and returns the upload id and the part size", started.status === 200 && /^post\/[0-9a-f-]{36}\.mp4$/.test(plan?.key ?? "") && typeof plan.upload === "string" && plan.partBytes === partBytes, started.text.slice(0, 300));
  const recordAt = app.db.events.findIndex((e) => e.name === "framework/blob_record");
  const createAt = fake.calls.findIndex((call) => call.method === "POST" && call.url.endsWith("?uploads"));
  check("s3: the row (key, party, at) is recorded before the multipart upload is created", recordAt === 0 && createAt === 0 && JSON.stringify(app.db.events[0].params) === JSON.stringify([plan.key, "p-1", AT]) && fake.uploads.size === 1, { events: app.db.events, calls: fake.calls.map((c) => c.url) });
  check("s3: one part per partBytes, the last one the rest, adding up to size", JSON.stringify(plan.parts.map((p) => [p.part, p.bytes])) === JSON.stringify([[1, partBytes], [2, partBytes], [3, 12345]]), plan.parts.map((p) => [p.part, p.bytes]));
  check("s3: every part URL goes to the store directly (not the function) and signs the part's exact content-length", plan.parts.every((p) => p.url.startsWith("https://acct.r2.cloudflarestorage.com/yumemi-media/post/") && new URL(p.url).searchParams.get("partNumber") === String(p.part) && new URL(p.url).searchParams.get("uploadId") === plan.upload && new URL(p.url).searchParams.get("X-Amz-SignedHeaders") === "content-length;host" && new URL(p.url).searchParams.get("X-Amz-Expires") === "3600"), plan.parts.map((p) => p.url));
  const data = bytesOf(size, 3);
  const etags = [];
  let offset = 0;
  for (const part of plan.parts) {
    const response = await fake.fetch(part.url, { method: "PUT", headers: {}, body: data.slice(offset, offset + part.bytes) });
    offset += part.bytes;
    etags.push({ part: part.part, etag: response.headers.get("etag"), status: response.status });
  }
  check("s3: the parts are PUT straight to the presigned URLs and the store answers each ETag", etags.every((e) => e.status === 200 && e.etag === `"p${e.part}"`), etags);
  const longer = await fake.fetch(plan.parts[2].url, { method: "PUT", headers: {}, body: bytesOf(12346, 0) });
  const otherKey = await fake.fetch(plan.parts[2].url.replace(plan.key.split("/")[1], "00000000-0000-4000-8000-000000000000.mp4"), { method: "PUT", headers: {}, body: bytesOf(12345, 0) });
  const otherPart = await fake.fetch(plan.parts[2].url.replace("partNumber=3", "partNumber=4"), { method: "PUT", headers: {}, body: bytesOf(12345, 0) });
  check("s3: a part URL refuses another size, another key or another part number (the signature no longer matches)", longer.status === 403 && otherKey.status === 403 && otherPart.status === 403, [longer.status, otherKey.status, otherPart.status]);
  const parts = etags.map(({ part, etag }) => ({ part, etag }));
  const stranger = await send(app, { url: "https://api.app.test/api/uploads/complete", party: "p-2", body: { key: plan.key, upload: plan.upload, parts } });
  check("s3: complete by another party is 404 and does not touch the store", stranger.status === 404 && json(stranger)?.code === "not_found" && fake.uploads.size === 1, stranger);
  const done = await send(app, { url: "https://api.app.test/api/uploads/complete", body: { key: plan.key, upload: plan.upload, parts } });
  const stored = fake.objects.get(plan.key);
  check("s3: complete joins the parts into one object of the uploaded bytes and type", done.status === 200 && json(done)?.key === plan.key && stored && stored.body.byteLength === size && stored.body.every((b, i) => b === data[i]) && stored.type === "video/mp4", { done, size: stored?.body.byteLength });
  const completeCall = fake.calls.find((call) => call.method === "POST" && call.url.includes("?uploadId="));
  check("s3: complete is one signed POST ?uploadId= (header auth, not presigned)", completeCall && completeCall.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ") && completeCall.url === `https://acct.r2.cloudflarestorage.com/yumemi-media/${plan.key}?uploadId=${encodeURIComponent(plan.upload).replace(/[!'()*]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase())}`, completeCall?.url);
  app.db.rows.get(plan.key).attached_at = AT;
  const attached = await send(app, { url: "https://api.app.test/api/uploads/abort", body: { key: plan.key, upload: plan.upload } });
  const missing = await send(app, { url: "https://api.app.test/api/uploads/abort", body: { key: "post/none.mp4", upload: "x" } });
  check("s3: abort of an attached key or a key with no row is 404", attached.status === 404 && missing.status === 404, [attached.status, missing.status]);
  const second = json(await send(app, { url: "https://api.app.test/api/uploads", body: { contentType: "image/png", prefix: "post", size: 100 } }));
  check("s3: a small upload is one part of its size", second.parts.length === 1 && second.parts[0].bytes === 100 && /\.png$/.test(second.key), second.parts);
  const aborted = await send(app, { url: "https://api.app.test/api/uploads/abort", body: { key: second.key, upload: second.upload } });
  check("s3: abort removes the store's upload (the row stays for the sweep)", aborted.status === 200 && !fake.uploads.has(second.upload) && app.db.rows.has(second.key), { aborted, uploads: [...fake.uploads.keys()] });
  const late = await send(app, { url: "https://api.app.test/api/uploads/abort", at: "2026-11-14T03:00:01.000Z", body: { key: second.key, upload: second.upload } });
  check("s3: past orphan_hours the upload can no longer be completed or aborted (404)", late.status === 404, late);
  const [wrong, logs] = await quiet(async () => [
    await send(app, { url: "https://api.app.test/api/uploads", body: { contentType: "video/mp4", prefix: "post", size: 0 } }),
    await send(app, { url: "https://api.app.test/api/uploads", body: { contentType: "video/mp4", prefix: "post", size: partBytes * 10000 + 1 } }),
    await send(app, { url: "https://api.app.test/api/uploads", body: { prefix: "post", size: 10 } }),
    await send(app, { url: "https://api.app.test/api/uploads/complete", body: { key: second.key, upload: second.upload, parts: [{ part: 2, etag: "a" }, { part: 1, etag: "b" }] } }),
  ]);
  const recorded = app.db.events.filter((e) => e.name === "framework/blob_record").length;
  check("s3: a ★ port's wrong size, missing type or unordered parts is 503 with a log line of the code (no new row)", wrong.every((r) => r.status === 503) && JSON.stringify(logs.map((l) => JSON.parse(l).code)) === JSON.stringify(["invalid_size", "invalid_size", "content_type_missing", "invalid_part"]) && recorded === 2, { wrong: wrong.map((r) => r.status), logs, recorded });
  const failing = fakeS3("yumemi-media", { completeError: true });
  const app2 = build({ store: guarded(s3Store({ bucket: "yumemi-media", endpoint: "https://acct.r2.cloudflarestorage.com", region: "auto" }, { ...creds, fetch: failing.fetch })), portImpl });
  const plan2 = json(await send(app2, { url: "https://api.app.test/api/uploads", body: { contentType: "image/png", prefix: "post", size: 5 } }));
  await failing.fetch(plan2.parts[0].url, { method: "PUT", headers: {}, body: bytesOf(5, 1) });
  const [errored] = await quiet(() => send(app2, { url: "https://api.app.test/api/uploads/complete", body: { key: plan2.key, upload: plan2.upload, parts: [{ part: 1, etag: '"p1"' }] } }));
  check("s3: a 200 complete with an <Error> body is a store failure (503 upstream_unavailable), not success", errored.status === 503 && json(errored)?.code === "upstream_unavailable" && !failing.objects.has(plan2.key), errored);
}

// ── r2:Workers の指し先 ─────────────────────────────────────────────────────────

async function r2() {
  const binding = fakeR2();
  const app = build({ store: guarded(r2Store(binding)), portImpl });
  const size = partBytes + 20;
  const plan = json(await send(app, { url: "https://api.app.test/api/uploads", body: { contentType: "video/mp4", prefix: "clip", size, expires: 600 } }));
  check("r2: upload records the key and creates an R2 multipart upload", /^clip\/[0-9a-f-]{36}\.mp4$/.test(plan?.key ?? "") && app.db.rows.has(plan.key) && binding.uploads.get(plan.upload)?.key === plan.key && binding.uploads.get(plan.upload)?.type === "video/mp4", plan);
  check("r2: the part URLs are the entry's /_yumemi/blobs/part with a token", plan.parts.length === 2 && plan.parts.every((p) => p.url.startsWith("https://api.app.test/api/_yumemi/blobs/part?t=")) && plan.parts[1].bytes === 20, plan.parts);
  const data = bytesOf(size, 9);
  const first = await send(app, { method: "PUT", url: plan.parts[0].url, raw: data.slice(0, partBytes) });
  const second = await send(app, { method: "PUT", url: plan.parts[1].url, raw: data.slice(partBytes) });
  check("r2: a part of the token's size is stored and answered {part, etag} with an ETag header", first.status === 200 && json(first)?.etag === "r2e1" && first.headers.get("etag") === "r2e1" && json(second)?.part === 2 && binding.uploads.get(plan.upload).parts.get(2).byteLength === 20, [first.status, first.text, second.text]);
  const wrongSize = await send(app, { method: "PUT", url: plan.parts[1].url, raw: bytesOf(21, 0) });
  const token = new URL(plan.parts[1].url).searchParams.get("t");
  const [body, mac] = token.split(".");
  const forged = Buffer.from(JSON.stringify(["clip/other.mp4", plan.upload, 2, 20, 9999999999])).toString("base64url") + "." + mac;
  const tampered = await send(app, { method: "PUT", url: `https://api.app.test/api/_yumemi/blobs/part?t=${forged}`, raw: bytesOf(20, 0) });
  const late = await send(app, { method: "PUT", url: plan.parts[1].url, raw: bytesOf(20, 0), at: "2026-11-13T03:10:01.000Z" });
  const none = await send(app, { method: "PUT", url: "https://api.app.test/api/_yumemi/blobs/part", raw: bytesOf(20, 0) });
  const otherSecret = await signPart({ secret: async () => "another-secret-0123456789abcdef0123" }, { key: plan.key, upload: plan.upload, part: 2, bytes: 20, expires: 9999999999 });
  const foreign = await send(app, { method: "PUT", url: `https://api.app.test/api/_yumemi/blobs/part?t=${otherSecret}`, raw: bytesOf(20, 0) });
  check("r2: another size is 400, a forged / foreign-key / expired / missing token is 403, and none reaches R2", wrongSize.status === 400 && tampered.status === 403 && late.status === 403 && none.status === 403 && foreign.status === 403 && binding.uploads.get(plan.upload).parts.get(2).every((b, i) => b === data[partBytes + i]) && body.length > 0, [wrongSize.status, tampered.status, late.status, none.status, foreign.status]);
  const done = await send(app, { url: "https://api.app.test/api/uploads/complete", body: { key: plan.key, upload: plan.upload, parts: [{ part: 1, etag: "r2e1" }, { part: 2, etag: "r2e2" }] } });
  const object = binding.objects.get(plan.key);
  check("r2: complete joins the parts into one object", done.status === 200 && object?.body.byteLength === size && object.body.every((b, i) => b === data[i]) && !binding.uploads.has(plan.upload), done);
  const small = json(await send(app, { url: "https://api.app.test/api/uploads", body: { contentType: "image/png", prefix: "clip", size: 3 } }));
  const aborted = await send(app, { url: "https://api.app.test/api/uploads/abort", body: { key: small.key, upload: small.upload } });
  check("r2: abort removes the R2 upload", aborted.status === 200 && !binding.uploads.has(small.upload), aborted);
  // Lambda の置き場(S3)は部分を受けない ── 入口の部分の口は 404(部分は presign の URL へ直に上げる)
  const lambda = build({ store: guarded(s3Store({ bucket: "b-b11b", region: "ap-northeast-1" }, { ...creds, fetch: fakeS3("b-b11b").fetch })), portImpl });
  const goodToken = await signPart(lambda.t, { key: "clip/a.mp4", upload: "u", part: 1, bytes: 3, expires: 9999999999 });
  const refused = await send(lambda, { method: "PUT", url: `https://api.app.test/api/_yumemi/blobs/part?t=${goodToken}`, raw: bytesOf(3, 0) });
  check("r2: on a store without parts through the function (S3), the part door is 404", refused.status === 404, refused);
  const plain = build({ store: guarded(r2Store(binding)), portImpl, blobs: null });
  const undeclared = await send(plain, { method: "PUT", url: plan.parts[0].url, raw: bytesOf(3, 0) });
  check("r2: without blobs there is no part door (404)", undeclared.status === 404, undeclared);
  const noSecret = build({ store: guarded(r2Store(binding)), portImpl });
  noSecret.t = target({ after: null, secret: async () => null, vars: () => "api.app.test", outbox: null, limit: async () => true, signal: null, app: null, assets: null, blobs: () => guarded(r2Store(binding)) }, undefined);
  const missingKey = await send(noSecret, { url: "https://api.app.test/api/uploads", body: { contentType: "image/png", prefix: "clip", size: 3 } });
  check("r2: without SECRET_HMAC the upload is 503 (no unsigned part URL)", missingKey.status === 503, missingKey);
}

// ── presign:presign の PUT は key を作って記録する ─────────────────────────────

async function presignPut() {
  const fake = fakeS3("yumemi-media");
  const app = build({ store: guarded(s3Store({ bucket: "yumemi-media", endpoint: "https://acct.r2.cloudflarestorage.com", region: "auto" }, { ...creds, fetch: fake.fetch })), portImpl });
  const made = await send(app, { url: "https://api.app.test/api/uploads/presign", body: { method: "PUT", options: { contentType: "image/png", prefix: "post", size: 5 } } });
  const plan = json(made);
  const row = app.db.events.find((e) => e.name === "framework/blob_record");
  check("presign: PUT makes the key and records it (key, party, at) before answering", made.status === 200 && /^post\/[0-9a-f-]{36}\.png$/.test(plan?.key ?? "") && row && JSON.stringify(row.params) === JSON.stringify([plan.key, "p-1", AT]), { made: made.text, row });
  const u = new URL(plan.url);
  check("presign: the URL's key is the recorded key and it signs content-length, content-type and host", decodeURIComponent(u.pathname) === `/yumemi-media/${plan.key}` && u.searchParams.get("X-Amz-SignedHeaders") === "content-length;content-type;host" && plan.headers["content-type"] === "image/png", plan);
  const put = await fake.fetch(plan.url, { method: "PUT", headers: { "content-type": "image/png" }, body: bytesOf(5, 2) });
  check("presign: a PUT of that type and size to the URL is stored under the recorded key", put.status === 200 && fake.objects.get(plan.key)?.body.byteLength === 5, put.status);
  const elsewhere = plan.url.replace(plan.key.split("/")[1], "victim.png");
  const other = await fake.fetch(elsewhere, { method: "PUT", headers: { "content-type": "image/png" }, body: bytesOf(5, 2) });
  const bigger = await fake.fetch(plan.url, { method: "PUT", headers: { "content-type": "image/png" }, body: bytesOf(6, 2) });
  const html = await fake.fetch(plan.url, { method: "PUT", headers: { "content-type": "text/html" }, body: bytesOf(5, 2) });
  check("presign: the URL does not pass for another key, another size or another type", other.status === 403 && bigger.status === 403 && html.status === 403 && !fake.objects.has("post/victim.png"), [other.status, bigger.status, html.status]);
  const [keyed, logs] = await quiet(() => send(app, { url: "https://api.app.test/api/uploads/presign", body: { method: "PUT", key: "post/victim.png", options: { contentType: "image/png" } } }));
  check("presign: PUT with a ★-given key is refused (503 and a log line of presign_put_key), nothing recorded", keyed.status === 503 && logs.length === 1 && JSON.parse(logs[0]).code === "presign_put_key" && app.db.events.filter((e) => e.name === "framework/blob_record").length === 1, { keyed, logs });
  const get = json(await send(app, { url: "https://api.app.test/api/uploads/presign", body: { method: "GET", key: plan.key, options: { expires: 60 } } }));
  check("presign: GET still takes a key and records nothing", typeof get === "string" && new URL(get).searchParams.get("X-Amz-SignedHeaders") === "host" && app.db.events.filter((e) => e.name === "framework/blob_record").length === 1, get);
  const workers = build({ store: guarded(r2Store(fakeR2())), portImpl });
  const [none] = await quiet(() => send(workers, { url: "https://api.app.test/api/uploads/presign", body: { method: "PUT", options: { contentType: "image/png", prefix: "post", size: 5 } } }));
  check("presign: on Workers (R2 binding) presign is unavailable (503) and nothing is recorded", none.status === 503 && !workers.db.events.some((e) => e.name === "framework/blob_record"), none);
}

// ── sweep:外れた印を戻してから消す ─────────────────────────────────────────────

async function sweep() {
  const binding = fakeR2();
  await binding.put("post/old.png", encoder.encode("x"));
  const t = target({ after: null, secret: async () => null, vars: () => undefined, outbox: null, limit: async () => true, signal: null, app: null, assets: null, blobs: () => guarded(r2Store(binding)) }, undefined);
  const calls = [];
  let detachRounds = 0;
  const run = async (_db, name, params) => {
    calls.push({ name, params });
    if (name === "framework/blob_detach") { detachRounds++; return detachRounds < 3 ? Array.from({ length: 100 }, (_, i) => ({ key: `d${i}` })) : [{ key: "last" }]; }
    if (name === "framework/blob_sweep") return calls.filter((c) => c.name === "framework/blob_sweep").length === 1 ? [{ key: "post/old.png" }] : [];
    return [];
  };
  declareSweep({ ...config, detach: true }, run);
  await sweepBlobs({ db: {}, t, at: AT });
  const names = calls.map((c) => c.name);
  check("sweep: with detach the marks are detached (until a short round) before the delete", JSON.stringify(names) === JSON.stringify(["framework/blob_detach", "framework/blob_detach", "framework/blob_detach", "framework/blob_sweep"]) && JSON.stringify(calls[0].params) === JSON.stringify([AT, 100]) && calls[3].params[0] === "2026-11-12T03:00:00.000Z" && !binding.objects.has("post/old.png"), calls.map((c) => [c.name, c.params]));
  calls.length = 0;
  declareSweep(config, run);
  await sweepBlobs({ db: {}, t, at: AT });
  check("sweep: without detach (no Entity Blob field) no detach statement runs", calls.length === 1 && calls[0].name === "framework/blob_sweep", calls.map((c) => c.name));
}

// ── sweep_pg:生成の文を本物の PostgreSQL で ─────────────────────────────────────

async function sweepPg() {
  const { spawn } = await import("node:child_process");
  const { readFileSync } = await import("node:fs");
  const { SQL } = await import("../gen/fixtures/blobs/src/gen/sql.mjs");
  const ddl = readFileSync(new URL("../gen/fixtures/blobs/db/framework/blob.sql", import.meta.url), "utf8");
  const base = ["-h", process.env.B11B_PG_HOST ?? "127.0.0.1", "-p", process.env.B11B_PG_PORT ?? "5432", "-U", process.env.B11B_PG_USER ?? "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"];
  const database = "b11b_sweep_" + process.pid;
  const psql = (sql, db = database) => new Promise((resolve) => {
    const child = spawn("psql", [...base, "-d", db, "-f", "-"], { env: { ...process.env, PGOPTIONS: "-c lc_messages=C" } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() }));
    child.stdin.end(sql);
  });
  const statement = (name) => SQL[name].replace(/^--.*\n/, "").trim().replace(/;$/, "");
  const created = await psql(`CREATE DATABASE ${database};`, "postgres");
  if (created.code !== 0) { check("sweep_pg: a scratch database is made", false, created.stderr); return; }
  try {
    // Tag の表は生成の verb の列(icon text・gallery jsonb・thumb text、r2:cover text(record の JSON の字)・covers jsonb・banner text)
    const setup = await psql(`CREATE SCHEMA framework; CREATE SCHEMA app;
CREATE FUNCTION framework.require_rows(affected bigint, code text) RETURNS bigint LANGUAGE plpgsql AS $$
BEGIN IF affected = 0 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE=code; END IF; RETURN affected; END $$;
${ddl}
CREATE TABLE app.tag(name text PRIMARY KEY, icon text NOT NULL, gallery jsonb NOT NULL, thumb text, cover text NOT NULL, covers jsonb NOT NULL, banner text);
INSERT INTO app.tag VALUES ('a','t/icon.png','["t/g1.png","t/g2.png"]','t/thumb.png','{"image":"t/cover.png","alt":"x"}','[{"image":"t/c1.png","alt":""},{"image":"t/c2.png","alt":"y"}]','t/banner.png'),
 ('b','t/icon_b.png','[]',NULL,'{"image":"t/cover_b.png","alt":""}','[]',NULL),
 ('gone','t/gone_icon.png','["t/gone_g.png"]',NULL,'{"image":"t/gone_cover.png","alt":""}','[{"image":"t/gone_c.png","alt":""}]',NULL);
INSERT INTO framework.blob(key,party,created_at,attached_at) VALUES
 ('t/icon.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/g1.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/g2.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/thumb.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/icon_b.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/old_g.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/gone_icon.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/gone_g.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/cover.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/c1.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/c2.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/banner.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/cover_b.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/old_c.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/gone_cover.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/gone_c.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z'),
 ('t/orphan.png','p-1','2026-11-01T00:00:00Z',NULL),
 ('t/fresh.png','p-1','2026-11-13T02:00:00Z',NULL),
 ('t/direct.png','p-1','2026-11-01T00:00:00Z',NULL);
-- 行から外した媒体(old_g は gallery から、old_c は covers から外した)・消した行の媒体(gone)・★ が Args を通さず書いた key(direct は付いていない)
UPDATE app.tag SET thumb='t/direct.png' WHERE name='b';
DELETE FROM app.tag WHERE name='gone';`);
    check("sweep_pg: the DDL, a Tag table with the Blob columns (record, List(record), alias too) and the rows are set up", setup.code === 0, setup.stderr);
    const state = async () => Object.fromEntries((await psql("SELECT key, CASE WHEN attached_at IS NULL THEN 'free' ELSE 'attached' END FROM framework.blob ORDER BY key;")).stdout.split("\n").filter(Boolean).map((l) => l.split("|")));
    const detached = await psql(`PREPARE detach(timestamptz,int) AS ${statement("framework/blob_detach")};\nEXECUTE detach('2026-11-13T03:00:00Z',100);`);
    let now = await state();
    check("sweep_pg: detach frees exactly the attached keys no Tag row refers to (taken out of a row, or of a deleted row), and keeps the ones in a record, a List(record) and an alias column", detached.code === 0 && detached.stdout.split("\n").sort().join(",") === "t/gone_c.png,t/gone_cover.png,t/gone_g.png,t/gone_icon.png,t/old_c.png,t/old_g.png" && ["t/icon.png", "t/g1.png", "t/g2.png", "t/thumb.png", "t/icon_b.png", "t/cover.png", "t/c1.png", "t/c2.png", "t/banner.png", "t/cover_b.png"].every((k) => now[k] === "attached"), { detached, now });
    const restamped = (await psql("SELECT count(*) FROM framework.blob WHERE key IN ('t/old_g.png','t/gone_icon.png','t/gone_g.png','t/old_c.png','t/gone_cover.png','t/gone_c.png') AND created_at='2026-11-13T03:00:00Z';")).stdout;
    check("sweep_pg: a detached row's time is now (it waits orphan_hours before the delete)", restamped === "6", restamped);
    const sweepNow = await psql(`PREPARE sweep(timestamptz,int) AS ${statement("framework/blob_sweep")};\nEXECUTE sweep('2026-11-12T03:00:00Z',100);`);
    now = await state();
    check("sweep_pg: the sweep at once removes only the old unattached unreferenced key (not the detached ones, not a referenced unattached key, not a fresh one)", sweepNow.code === 0 && sweepNow.stdout === "t/orphan.png" && now["t/direct.png"] === "free" && now["t/fresh.png"] === "free" && now["t/old_g.png"] === "free", { sweepNow, now });
    const sweepLater = await psql(`PREPARE sweep(timestamptz,int) AS ${statement("framework/blob_sweep")};\nEXECUTE sweep('2026-11-14T03:00:01Z',100);`);
    now = await state();
    check("sweep_pg: orphan_hours later the detached media go, live references stay", sweepLater.code === 0 && sweepLater.stdout.split("\n").sort().join(",") === "t/fresh.png,t/gone_c.png,t/gone_cover.png,t/gone_g.png,t/gone_icon.png,t/old_c.png,t/old_g.png" && Object.keys(now).sort().join(",") === "t/banner.png,t/c1.png,t/c2.png,t/cover.png,t/cover_b.png,t/direct.png,t/g1.png,t/g2.png,t/icon.png,t/icon_b.png,t/thumb.png", { sweepLater, now });
    // 戻した key を同じ party がまた書けば付く(付いた印の文、record_party)
    await psql("INSERT INTO framework.blob VALUES ('t/again.png','p-1','2026-11-01T00:00:00Z','2026-11-01T00:10:00Z');");
    await psql(`PREPARE detach(timestamptz,int) AS ${statement("framework/blob_detach")};\nEXECUTE detach('2026-11-13T03:00:00Z',100);`);
    const claim = await psql(`PREPARE claim(text[],timestamptz,timestamptz,text) AS ${statement("framework/blob_attach")};\nBEGIN;\nEXECUTE claim(ARRAY['t/again.png']::text[],'2026-11-13T04:00:00Z','2026-11-12T04:00:00Z','p-1');\nUPDATE app.tag SET thumb='t/again.png' WHERE name='a';\nCOMMIT;`);
    now = await state();
    check("sweep_pg: a detached key written again by its party is attached again", claim.code === 0 && now["t/again.png"] === "attached", { claim, now });
  } finally {
    await psql(`DROP DATABASE IF EXISTS ${database};`, "postgres");
  }
}

const which = process.argv[2];
const runs = { s3, r2, presign: presignPut, sweep, sweep_pg: sweepPg };
if (!runs[which]) throw new Error("unknown check: " + which);
await runs[which]();
console.log(out.join("\n"));
