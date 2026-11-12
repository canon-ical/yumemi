// yumemi-016-b11c(0.16.0 B11c)── 媒体の variant の変換と縁のキャッシュ(`edge`)。`yumemi_016_b11c_test_ffi.mjs` が
// `node test/yumemi_016_b11c_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。Cloudflare にも AWS にも触らない(偽の
// Images の binding・偽の Cache API・偽の Cloudflare の purge・偽の CloudFront)。合否は回数・順・状態で縛り、時刻を待たない。
// `variant`:`?v=<name>` の variant。Workers(Images の binding)は 1 回だけ変換して置き場の `<key>/<name>` に置き、次からはそれを
//   配る。Lambda(transform null)は置き場の variant だけを配り、無ければ原本(`x-yumemi-variant: original`)。知らない名は 404。
//   `edge` の無い app は `?v=` を読まない(B11a のまま)。
// `cache`:縁に置くのは session も印も無い閲覧者が読めた媒体だけ。次の同じ要求は検査 2 で縁から返り、Service も置き場も走らない。
//   party の読み・公開でない媒体・原本に落ちた variant・purge の設定の無い指し先は置かない。置いた後の読み直しで読めなければ消す。
//   Lambda は関数の中で置かず、応答の `s-maxage` で前の CloudFront に持たせ、読み直しで読めなければ行の path を invalidation。
// `purge`:★ の口の `x.blobs.purge([{kind, id}])`。Workers は Cloudflare の purge by tag(zone・token・行の tag)、Lambda は
//   CloudFront の `CreateInvalidation`(行の path の頭を入口ごと、SigV4)。設定の無い指し先・宣言の無い app は何も送らない。
// `targets`:Workers の Target の `cache`・`transform`(env の設定・binding が無ければ null)、Lambda の Target の `cache`
//   (`<env>_DISTRIBUTION`)と `transform: null`。
// `health`:`edge` を宣言した app の Lambda の health の本文に `dropped`。Workers と宣言の無い app の本文は変わらない。
// `sweep`:掃除は原本と一緒に variant も消す。
// `canonical`(r2、ゲート 2 の P0-1):uuid の列の行は大文字の id・百分率で符号化した kind や id でも同じ行が読める。Workers は縁の
//   key と tag を正規の綴り(小文字)で作り、★ の小文字の id の purge(偽の Cloudflare が tag で縁から消す)で消え、非表示の後は
//   どの綴りでも 404。★ が大文字で渡しても同じ tag。Lambda は正規の綴りの path にだけ s-maxage を付け、他は private(CloudFront は
//   届いた path で持つ)。purge の path も小文字。
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");
const { target, TargetError } = await import("../build/dev/javascript/yumemi/yumemi/server/target.mjs");
const { r2Store, guarded, sweepBlobs, mediaPath } = await import("../build/dev/javascript/yumemi/yumemi/server/blobs.mjs");
const { workersCache, imagesTransform, edgeTag } = await import("../build/dev/javascript/yumemi/yumemi/server/edge.mjs");
const { cloudfrontCache } = await import("../build/dev/javascript/yumemi/yumemi/server/aws/cloudfront.mjs");
const { envTarget } = await import("../build/dev/javascript/yumemi/yumemi/server/target/env.mjs");
const { lambda } = await import("../build/dev/javascript/yumemi/yumemi/server/target/lambda.mjs");
const { health } = await import("../build/dev/javascript/yumemi/yumemi/server/health.mjs");

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const NOW = new Date("2026-11-13T03:04:05.000Z");
const ZONE = "0123456789abcdef0123456789abcdef";

// ── 偽の部品 ─────────────────────────────────────────────────────────────────

function fakeR2() {
  const objects = new Map();
  const reads = [];
  return {
    objects,
    reads,
    async get(key) {
      reads.push(key);
      const o = objects.get(key);
      return o ? { arrayBuffer: async () => o.body.slice().buffer, httpMetadata: { contentType: o.type }, httpEtag: `"${key.length}"`, size: o.body.byteLength } : null;
    },
    async put(key, body, options) {
      objects.set(key, { body: typeof body === "string" ? encoder.encode(body) : new Uint8Array(body), type: options?.httpMetadata?.contentType ?? null });
    },
    async delete(key) { objects.delete(key); },
    async list() { return { objects: [], truncated: false }; },
  };
}

/** 偽の Images の binding:本文の頭に `WEBP(<幅>):` を付けて返す。呼びの引数を数える */
function fakeImages({ broken = false } = {}) {
  const calls = [];
  return {
    calls,
    input(stream) {
      return {
        transform(options) {
          return {
            async output(format) {
              calls.push({ options, format });
              if (broken) throw new Error("images down");
              const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
              return { response: () => new Response(new Uint8Array([...encoder.encode(`WEBP(${options.width}):`), ...bytes])) };
            },
          };
        },
      };
    },
  };
}

/** 偽の Cache API(`caches.default`)。URL → Response の写し */
function fakeCaches() {
  const store = new Map();
  const log = [];
  return {
    store,
    log,
    default: {
      async match(request) {
        log.push(["match", request.url]);
        const hit = store.get(request.url);
        return hit ? new Response(hit.body.slice(), { status: 200, headers: hit.headers }) : undefined;
      },
      async put(request, response) {
        log.push(["put", request.url]);
        store.set(request.url, { body: new Uint8Array(await response.arrayBuffer()), headers: new Headers(response.headers) });
      },
      async delete(request) {
        log.push(["delete", request.url]);
        return store.delete(request.url);
      },
    },
  };
}

/** 偽の Cloudflare の purge の API。`caches` を渡すと、その縁から `cache-tag` の合う物を消す(Cloudflare の purge by tag の決まり) */
function fakeCloudflare({ fail = false, caches = null } = {}) {
  const calls = [];
  return {
    calls,
    async fetch(url, init) {
      calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
      if (caches && !fail) for (const [key, value] of [...caches.store]) if (JSON.parse(init.body).tags.includes(value.headers.get("cache-tag"))) caches.store.delete(key);
      return new Response(JSON.stringify({ success: !fail }), { status: fail ? 500 : 200 });
    },
  };
}

/** 偽の CloudFront(CreateInvalidation)。署名の有無と XML の path を見る */
function fakeCloudFront() {
  const calls = [];
  return {
    calls,
    async fetch(url, init) {
      const body = typeof init.body === "string" ? init.body : decoder.decode(init.body);
      calls.push({ url: String(url), method: init.method, authorization: init.headers.authorization ?? null, paths: [...body.matchAll(/<Path>([^<]*)<\/Path>/g)].map((m) => m[1]), body });
      return new Response('<Invalidation><Id>I1</Id><Status>InProgress</Status><CreateTime>2026-11-13T03:04:05Z</CreateTime></Invalidation>', { status: 201 });
    },
  };
}

const awsCreds = { keyId: "AKIATESTB11C", secret: "test-b11c-secret", sessionToken: "tok", region: "ap-northeast-1", now: () => NOW };

// ── http.mjs の偽の spec(B11a の check と同じ形)────────────────────────────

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
const record = (name, allow = anyone, requires = []) => ({
  name, method: "GET", path: "/api/" + name, args: [["id", ["text"]]], module: { Args, effect: { tag: "read" }, service: { allow }, requires },
});
const media = record("note_media");
const privateMedia = record("note_private", partyOnly);
const challenged = record("note_challenged", anyone, [{ tag: "challenged" }]);
const port = { name: "hide", method: "POST", path: "/api/hide", who: "anyone" };
const entry = { name: "api", prefix: "/api", credential: null };
const admin = { name: "admin", prefix: "/api/admin", credential: null };
const variants = { thumb: { width: 320, height: null, fit: "scale-down" }, card: { width: 640, height: 480, fit: "cover" } };
const edgeOf = (cache = { env: "MEDIA_CACHE", seconds: 86400 }, images = "IMAGES") => ({ images, cache, variants });
const blobsOf = (edge) => ({ store: "MEDIA", recordParty: false, orphanHours: 24, ...(edge ? { edge } : {}),
  access: [{ kind: "note", service: "note_media", fields: ["images"], ...(edge ? { id: "uuid" } : {}) }, { kind: "secret", service: "note_private", fields: ["images"] }, { kind: "human", service: "note_challenged", fields: ["images"] }] });

// 行の表(Service の返り)。`hidden` に入れた id の行は欄が空(非表示にした行)。id は小文字にして引く(uuid の列の `::uuid` の比較)。
// `rows` は ★ の口 `hide` が purge に渡す行
function build({ edge = edgeOf(), tgt, rows = [{ kind: "note", id: "n 1" }, { kind: "note", id: "n2" }] }) {
  const events = [];
  const hidden = new Set();
  // `flip` の id の行は、1 回目の読みの後に非表示になる(読みと縁に置く間の並んだ非表示の写し)
  const flip = new Set();
  const runtime = {
    step: { Fail, Accepted, Done },
    run: async () => [],
    statement: (key, params) => ({ key, sql: "SQL:" + key, params }),
    invoke: async (s) => {
      events.push({ name: "invoke", service: s.record.name });
      const id = String(s.args?.fields?.[0]).toLowerCase();
      if (hidden.has(id)) return new Done({ images: [] });
      if (flip.delete(id)) hidden.add(id);
      return new Done({ images: ["post/1.png", "post/doc.pdf"] });
    },
    resolveSession: async () => null,
  };
  const ports = { hide: async (s, x) => x.response(s, { purged: await x.blobs.purge(rows) }) };
  const h = http({
    c, registry: [media, privateMedia, challenged], attached: [port], Ok, Error: Er, hosts: { api: "API_HOST", admin: "ADMIN_HOST" }, runtime, roles: {}, ports,
    accepted: {}, args: {}, modules: {}, phaseGates: {}, blobs: blobsOf(edge),
  });
  return { h, events, hidden, flip, tgt };
}

/** Workers の Target(偽の R2・Images・Cache API・Cloudflare)。`works` は応答の後の仕事 */
function workersOf({ zone = ZONE, images = fakeImages(), caches = fakeCaches(), cloudflare = fakeCloudflare(), binding = fakeR2() } = {}) {
  const works = [];
  const env = { MEDIA_CACHE_ZONE: zone, MEDIA_CACHE_TOKEN: "cf-token" };
  return {
    works, images, caches, cloudflare, binding,
    t: target({
      after: (work) => works.push(work), secret: async () => null, vars: () => undefined, outbox: null, limit: async () => true,
      signal: null, app: null, assets: null,
      blobs: (store) => (store === "MEDIA" ? guarded(r2Store(binding)) : null),
      cache: (name) => workersCache(Object.fromEntries(Object.entries(env).map(([k, v]) => [k.replace("MEDIA_CACHE", name), v])), name, { fetcher: cloudflare.fetch, caches }),
      transform: (name) => (name === "IMAGES" ? imagesTransform(images) : null),
    }, undefined),
  };
}

/** Lambda の形の Target(偽の R2 を置き場に、CloudFront の縁、transform null) */
function lambdaOf({ distribution = "E2YUMEMI", cloudfront = fakeCloudFront(), binding = fakeR2() } = {}) {
  const works = [];
  return {
    works, cloudfront, binding,
    t: target({
      after: (work) => works.push(work), secret: async () => null, vars: () => undefined, outbox: null, limit: async () => true,
      signal: null, app: null, assets: null,
      blobs: (store) => (store === "MEDIA" ? guarded(r2Store(binding)) : null),
      cache: () => cloudfrontCache(distribution, () => ({ ...awsCreds, fetch: cloudfront.fetch })),
      transform: null,
    }, undefined),
  };
}

async function send(app, { method = "GET", path, party = null, browser = null, headers = {}, setCookies = [] }) {
  const request = new Request("https://api.app.test" + path, { method, headers });
  const s = { request, url: new URL(request.url), target: app.tgt.t, trace: [], setCookies: [...setCookies], pathArgs: {}, entry, entries: [entry, admin],
    hosts: ["api.app.test"], at: "2026-11-13T03:00:00.000Z", db: {}, resolved: party ? { party } : null, browser, cookies: {} };
  for (const stage of [app.h.route, app.h.subject, app.h.decode, app.h.judge]) {
    const passed = await stage(s);
    if (passed instanceof Er) { const r = passed[0]; return { status: r.status, text: r.body ? decoder.decode(new Uint8Array(await r.arrayBuffer())) : "", headers: r.headers, early: true }; }
  }
  const value = await app.h.execute(s);
  return { status: value.status, text: value.body ? decoder.decode(new Uint8Array(await value.arrayBuffer())) : "", headers: value.headers, early: false };
}
const drain = async (tgt) => { while (tgt.works.length) await tgt.works.shift(); };
const seed = async (binding) => {
  await binding.put("post/1.png", encoder.encode("ONE"), { httpMetadata: { contentType: "image/png" } });
  await binding.put("post/doc.pdf", encoder.encode("PDF"), { httpMetadata: { contentType: "application/pdf" } });
};
const path = (rest) => "/api" + mediaPath + rest;

// ── variant ──────────────────────────────────────────────────────────────────

async function variant() {
  const w = workersOf({ zone: "none" });
  await seed(w.binding);
  const app = build({ tgt: w });
  const first = await send(app, { path: path("note/n1/post/1.png?v=thumb") });
  check("variant: Workers transforms the original once into WebP and serves it", first.status === 200 && first.text === "WEBP(320):ONE" && first.headers.get("content-type") === "image/webp", { status: first.status, text: first.text });
  check("variant: the transform got the declared width and fit (no height for a width-only variant) and WebP", w.images.calls.length === 1 && w.images.calls[0].options.width === 320 && w.images.calls[0].options.fit === "scale-down" && !("height" in w.images.calls[0].options) && w.images.calls[0].format.format === "image/webp", w.images.calls);
  check("variant: the variant is kept in the store as <key>/<name>", decoder.decode(w.binding.objects.get("post/1.png/thumb")?.body ?? new Uint8Array()) === "WEBP(320):ONE" && w.binding.objects.get("post/1.png/thumb").type === "image/webp");
  const second = await send(app, { path: path("note/n1/post/1.png?v=thumb") });
  check("variant: the next read serves the kept variant without transforming again", second.status === 200 && second.text === "WEBP(320):ONE" && w.images.calls.length === 1, { calls: w.images.calls.length, text: second.text });
  const card = await send(app, { path: path("note/n1/post/1.png?v=card") });
  check("variant: a variant with a height passes width, height and fit", card.status === 200 && w.images.calls.at(-1).options.height === 480 && w.images.calls.at(-1).options.fit === "cover", w.images.calls.at(-1));
  const unknown = await send(app, { path: path("note/n1/post/1.png?v=huge") });
  check("variant: an unknown variant name is 404 and no Service ran for it", unknown.status === 404 && unknown.text === '{"code":"not_found"}', unknown);
  const original = await send(app, { path: path("note/n1/post/1.png") });
  check("variant: without ?v= the original is served", original.status === 200 && original.text === "ONE" && original.headers.get("content-type") === "image/png", original);
  const pdf = await send(app, { path: path("note/n1/post/doc.pdf?v=thumb") });
  check("variant: an original that is not an image is served as it is (no transform)", pdf.status === 200 && pdf.text === "PDF" && pdf.headers.get("x-yumemi-variant") === "original" && w.images.calls.length === 2, { pdf, calls: w.images.calls.length });

  const broken = workersOf({ zone: "none", images: fakeImages({ broken: true }) });
  await seed(broken.binding);
  const quiet = console.error;
  const logged = [];
  console.error = (line) => logged.push(line);
  const fell = await send(build({ tgt: broken }), { path: path("note/n1/post/1.png?v=thumb") }).finally(() => { console.error = quiet; });
  check("variant: a failing transform serves the original, keeps nothing and logs one line without the key", fell.status === 200 && fell.text === "ONE" && fell.headers.get("x-yumemi-variant") === "original" && !broken.binding.objects.has("post/1.png/thumb") && logged.length === 1 && logged[0].includes("media.transform_failed") && !logged[0].includes("post/1.png"), { fell, logged });

  const l = lambdaOf({ distribution: "" });
  await seed(l.binding);
  const lapp = build({ tgt: l });
  const fallback = await send(lapp, { path: path("note/n1/post/1.png?v=thumb") });
  check("variant: Lambda (transform null) serves the original when the variant is not kept, marked x-yumemi-variant original", fallback.status === 200 && fallback.text === "ONE" && fallback.headers.get("x-yumemi-variant") === "original" && !l.binding.objects.has("post/1.png/thumb"), fallback);
  await l.binding.put("post/1.png/thumb", encoder.encode("MADE"), { httpMetadata: { contentType: "image/webp" } });
  const kept = await send(lapp, { path: path("note/n1/post/1.png?v=thumb") });
  check("variant: Lambda serves the transformed variant once it is in the store", kept.status === 200 && kept.text === "MADE" && kept.headers.get("content-type") === "image/webp" && kept.headers.get("x-yumemi-variant") === null, kept);

  const plain = workersOf({ zone: "none" });
  await seed(plain.binding);
  const noEdge = build({ edge: null, tgt: plain });
  const ignored = await send(noEdge, { path: path("note/n1/post/1.png?v=huge") });
  check("variant: an app without edge does not read ?v= (the original, as in B11a)", ignored.status === 200 && ignored.text === "ONE" && plain.images.calls.length === 0 && ignored.headers.get("x-yumemi-edge") === null, ignored);
  check("variant: an app without edge keeps the B11a headers (private, vary Cookie)", ignored.headers.get("cache-control") === "private, max-age=60" && ignored.headers.get("vary") === "Cookie");
}

// ── cache ────────────────────────────────────────────────────────────────────

async function cache() {
  const w = workersOf();
  await seed(w.binding);
  const app = build({ tgt: w });
  const miss = await send(app, { path: path("note/n1/post/1.png?v=thumb") });
  await drain(w);
  const puts = w.caches.log.filter((e) => e[0] === "put");
  check("cache: a public read (no session, no mark) answers public without vary and marks the miss", miss.status === 200 && miss.headers.get("cache-control") === "public, max-age=60" && miss.headers.get("vary") === null && miss.headers.get("x-yumemi-edge") === "miss", Object.fromEntries(miss.headers));
  check("cache: the public read is put on the edge once with the row's tag and the edge lifetime", puts.length === 1 && [...w.caches.store.values()][0].headers.get("cache-tag") === (await edgeTag("note", "n1")) && [...w.caches.store.values()][0].headers.get("cache-control") === "public, max-age=86400", { puts, headers: [...w.caches.store.values()].map((v) => Object.fromEntries(v.headers)) });
  check("cache: the edge key carries the entry, kind, id, key, variant and the version, no cookie", puts[0]?.[1] === "https://api.app.test/api/_yumemi/media/note/n1/post/1.png?y=1&v=thumb", puts[0]);
  const invokes = app.events.filter((e) => e.name === "invoke").length;
  check("cache: after the put the read ran once more (the recheck) and the row still holds, so it stays", invokes === 2 && w.caches.store.size === 1, { invokes });
  const reads = w.binding.reads.length;
  const hit = await send(app, { path: path("note/n1/post/1.png?v=thumb") });
  check("cache: the same request is answered from the edge at check 2 — no Service, no store read", hit.status === 200 && hit.early && hit.text === "WEBP(320):ONE" && hit.headers.get("x-yumemi-edge") === "hit" && app.events.filter((e) => e.name === "invoke").length === invokes && w.binding.reads.length === reads, { hit, reads: w.binding.reads.length });
  check("cache: the edge answer keeps the closed headers (CSP sandbox, nosniff) and the ETag", hit.headers.get("content-security-policy") === "default-src 'none'; sandbox" && hit.headers.get("x-content-type-options") === "nosniff" && typeof hit.headers.get("etag") === "string");
  const revalidated = await send(app, { path: path("note/n1/post/1.png?v=thumb"), headers: { "if-none-match": hit.headers.get("etag") } });
  check("cache: If-None-Match on an edge hit is 304", revalidated.status === 304 && revalidated.early && revalidated.text === "", revalidated.status);
  const ranged = await send(app, { path: path("note/n1/post/1.png?v=thumb"), headers: { range: "bytes=0-1" } });
  check("cache: a Range request does not use the edge (goes through the Service)", !ranged.early && app.events.filter((e) => e.name === "invoke").length === invokes + 1, ranged.status);
  await drain(w);

  // 置かない読み
  const before = w.caches.log.filter((e) => e[0] === "put").length;
  const signed = await send(app, { path: path("note/n1/post/1.png"), party: "p-1" });
  const marked = await send(app, { path: path("note/n1/post/1.png"), browser: { id: "b-1", claims: {}, declared: {} } });
  const cookied = await send(app, { path: path("note/n1/post/1.png"), setCookies: ["session=; Max-Age=0"] });
  const muted = console.error;
  console.error = () => {};
  const human = await send(app, { path: path("human/n1/post/1.png") }).finally(() => { console.error = muted; });
  const fallback = await send(app, { path: path("note/n1/post/doc.pdf?v=thumb") });
  const head = await send(app, { method: "HEAD", path: path("note/n1/post/1.png?v=card") });
  await drain(w);
  check("cache: a party's read stays private (vary Cookie) and is not put", signed.status === 200 && signed.headers.get("cache-control") === "private, max-age=60" && signed.headers.get("vary") === "Cookie" && signed.headers.get("x-yumemi-edge") === null, Object.fromEntries(signed.headers));
  check("cache: a read with a browser mark, a read that sets a cookie and a challenged Service are not put", marked.headers.get("x-yumemi-edge") === null && cookied.headers.get("x-yumemi-edge") === null && human.headers.get("x-yumemi-edge") === null, [marked.status, cookied.status, human.status]);
  check("cache: a variant that fell back to the original and a HEAD are not put", fallback.headers.get("x-yumemi-edge") === null && head.status === 200 && w.caches.log.filter((e) => e[0] === "put").length === before, { puts: w.caches.log.filter((e) => e[0] === "put").length - before });
  const secret = await send(app, { path: path("secret/n1/post/1.png") });
  check("cache: media the anonymous viewer cannot read is refused and never reaches the edge", secret.status === 403 && w.caches.log.filter((e) => e[0] === "put").length === before && ![...w.caches.store.keys()].some((k) => k.includes("/secret/")), { status: secret.status });
  const party = await send(app, { path: path("secret/n1/post/1.png"), party: "p-1" });
  await drain(w);
  check("cache: the party's own private media is served to the party but not put on the edge", party.status === 200 && party.headers.get("x-yumemi-edge") === null && ![...w.caches.store.keys()].some((k) => k.includes("/secret/")), party.status);
  const noHit = await send(app, { path: path("secret/n1/post/1.png") });
  check("cache: so a later anonymous request for it is still refused (no edge hit)", noHit.status === 403 && noHit.headers.get("x-yumemi-edge") === null, noHit.status);

  // 置いた後の読み直しで読めない(並んだ非表示)→ その場の縁から消す
  const raced = workersOf();
  await seed(raced.binding);
  const rapp = build({ tgt: raced });
  rapp.flip.add("n9");
  const answer = await send(rapp, { path: path("note/n9/post/1.png") });
  const quiet = console.error;
  console.error = () => {};
  await drain(raced).finally(() => { console.error = quiet; });
  check("cache: a row hidden between the read and the put is deleted from the edge by the recheck", answer.status === 200 && raced.caches.log.map((e) => e[0]).join(",") === "match,put,delete" && raced.caches.store.size === 0, raced.caches.log);
  const after = await send(rapp, { path: path("note/n9/post/1.png") });
  check("cache: the hidden row's media is then 404 (not an edge hit)", after.status === 404 && !after.early, after.status);

  // purge の設定が無い Workers は置かない
  const unset = workersOf({ zone: "not-a-zone" });
  await seed(unset.binding);
  const uapp = build({ tgt: unset });
  const unsetAnswer = await send(uapp, { path: path("note/n1/post/1.png") });
  await drain(unset);
  check("cache: without the purge setting (zone) the edge is not used — private, no put, no match", unsetAnswer.headers.get("cache-control") === "private, max-age=60" && unset.caches.log.length === 0, unset.caches.log);
  const noCache = workersOf();
  await seed(noCache.binding);
  const ncapp = build({ edge: edgeOf(null), tgt: noCache });
  const ncAnswer = await send(ncapp, { path: path("note/n1/post/1.png?v=thumb") });
  await drain(noCache);
  check("cache: edge without cache transforms but never touches the edge", ncAnswer.status === 200 && ncAnswer.text === "WEBP(320):ONE" && noCache.caches.log.length === 0 && ncAnswer.headers.get("cache-control") === "private, max-age=60", noCache.caches.log);

  // Lambda:関数の中では置かず、s-maxage で CloudFront に持たせる。読み直しで読めなければ行の path を invalidation
  const l = lambdaOf();
  await seed(l.binding);
  await l.binding.put("post/1.png/thumb", encoder.encode("MADE"), { httpMetadata: { contentType: "image/webp" } });
  const lapp = build({ tgt: l });
  const front = await send(lapp, { path: path("note/n1/post/1.png?v=thumb") });
  await drain(l);
  check("cache: Lambda answers a public read with s-maxage for CloudFront and no vary", front.status === 200 && front.headers.get("cache-control") === "public, max-age=60, s-maxage=86400" && front.headers.get("vary") === null && front.headers.get("x-yumemi-edge") === "miss", Object.fromEntries(front.headers));
  check("cache: Lambda reads again after the answer and, still public, sends no invalidation", lapp.events.filter((e) => e.name === "invoke").length === 2 && l.cloudfront.calls.length === 0, l.cloudfront.calls.length);
  const lsigned = await send(lapp, { path: path("note/n1/post/1.png?v=thumb"), party: "p-1" });
  const lfallback = await send(lapp, { path: path("note/n1/post/1.png?v=card") });
  await drain(l);
  check("cache: Lambda keeps a party's read and an original fallback private (CloudFront does not keep them)", lsigned.headers.get("cache-control") === "private, max-age=60" && lfallback.headers.get("cache-control") === "private, max-age=60" && lfallback.headers.get("x-yumemi-variant") === "original", [lsigned.headers.get("cache-control"), lfallback.headers.get("cache-control")]);
  const lraced = lambdaOf();
  await seed(lraced.binding);
  const lrapp = build({ tgt: lraced });
  lrapp.flip.add("n9");
  await send(lrapp, { path: path("note/n9/post/1.png") });
  console.error = () => {};
  await drain(lraced).finally(() => { console.error = quiet; });
  check("cache: Lambda's recheck invalidates the row's paths on every entry when the row was hidden meanwhile", lraced.cloudfront.calls.length === 1 && JSON.stringify(lraced.cloudfront.calls[0].paths) === JSON.stringify(["/api/_yumemi/media/note/n9/*", "/api/admin/_yumemi/media/note/n9/*"]), lraced.cloudfront.calls);
  const lunset = lambdaOf({ distribution: "" });
  await seed(lunset.binding);
  const luAnswer = await send(build({ tgt: lunset }), { path: path("note/n1/post/1.png") });
  check("cache: Lambda without the distribution keeps everything private (nothing CloudFront could not purge)", luAnswer.headers.get("cache-control") === "private, max-age=60" && luAnswer.headers.get("x-yumemi-edge") === null, Object.fromEntries(luAnswer.headers));
}

// ── purge ────────────────────────────────────────────────────────────────────

async function purge() {
  const run = async (tgt, edge = edgeOf(), rows = undefined) => {
    const app = build({ edge, tgt, ...(rows ? { rows } : {}) });
    const request = new Request("https://api.app.test/api/hide", { method: "POST" });
    const s = { request, url: new URL(request.url), target: tgt.t, trace: [], setCookies: [], pathArgs: {}, entry, entries: [entry, admin], hosts: ["api.app.test"], at: "2026-11-13T03:00:00.000Z", db: {}, resolved: null, browser: null, cookies: {} };
    for (const stage of [app.h.route, app.h.subject, app.h.decode, app.h.judge]) { const passed = await stage(s); if (passed instanceof Er) return { status: passed[0].status, text: await passed[0].text() }; }
    const value = await app.h.execute(s);
    return { status: value.status, text: await value.text() };
  };
  const w = workersOf();
  const got = await run(w);
  const call = w.cloudflare.calls[0];
  check("purge: Workers sends one Cloudflare purge by tag for the rows", got.status === 200 && JSON.parse(got.text).purged === 2 && w.cloudflare.calls.length === 1 && call.url === `https://api.cloudflare.com/client/v4/zones/${ZONE}/purge_cache`, { got, calls: w.cloudflare.calls });
  check("purge: the purge carries the bearer token and the rows' tags (the same tags the edge put)", call?.headers.authorization === "Bearer cf-token" && JSON.stringify(call.body.tags) === JSON.stringify([await edgeTag("note", "n 1"), await edgeTag("note", "n2")]), call);
  const failing = workersOf({ cloudflare: fakeCloudflare({ fail: true }) });
  const quiet = console.error;
  console.error = () => {};
  const failed = await run(failing).finally(() => { console.error = quiet; });
  check("purge: a refused Cloudflare purge is 503 (the ★ sees the failure, nothing is claimed purged)", failed.status === 503 && failing.cloudflare.calls.length === 1, failed);
  const l = lambdaOf();
  const lgot = await run(l);
  const inv = l.cloudfront.calls[0];
  check("purge: Lambda sends one CloudFront CreateInvalidation (POST, SigV4) to the distribution", lgot.status === 200 && l.cloudfront.calls.length === 1 && inv.method === "POST" && inv.url === "https://cloudfront.amazonaws.com/2020-05-31/distribution/E2YUMEMI/invalidation" && /^AWS4-HMAC-SHA256 Credential=AKIATESTB11C\/20261113\/us-east-1\/cloudfront\/aws4_request/.test(inv.authorization), inv);
  check("purge: the invalidation holds each row's path prefix on every entry (the id encoded)", JSON.stringify(inv?.paths) === JSON.stringify(["/api/_yumemi/media/note/n%201/*", "/api/admin/_yumemi/media/note/n%201/*", "/api/_yumemi/media/note/n2/*", "/api/admin/_yumemi/media/note/n2/*"]), inv?.paths);
  const lnone = lambdaOf({ distribution: "" });
  const nogot = await run(lnone);
  const wnone = workersOf({ zone: "x" });
  const wgot = await run(wnone);
  const noedge = workersOf();
  const edgeless = await run(noedge, null);
  check("purge: without the setting (Lambda distribution, Workers zone) or without edge nothing is sent and 0 rows are purged", [nogot, wgot, edgeless].every((r) => r.status === 200 && JSON.parse(r.text).purged === 0) && lnone.cloudfront.calls.length === 0 && wnone.cloudflare.calls.length === 0 && noedge.cloudflare.calls.length === 0, [nogot, wgot, edgeless]);
}

// ── canonical(r2)────────────────────────────────────────────────────────────

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const UPPER = UUID.toUpperCase();
// `0` を %30、`note` の `n` を %6E にした綴り(decode すれば同じ行)
const ENCODED_ID = "%30" + UUID.slice(1);
const ENCODED_KIND = "%6Eote";

/** ★ の口 `hide` を走らせる(`rows` を purge に渡す) */
async function hide(app, tgt) {
  const request = new Request("https://api.app.test/api/hide", { method: "POST" });
  const s = { request, url: new URL(request.url), target: tgt.t, trace: [], setCookies: [], pathArgs: {}, entry, entries: [entry, admin], hosts: ["api.app.test"], at: "2026-11-13T03:00:00.000Z", db: {}, resolved: null, browser: null, cookies: {} };
  for (const stage of [app.h.route, app.h.subject, app.h.decode, app.h.judge]) { const passed = await stage(s); if (passed instanceof Er) return { status: passed[0].status, text: await passed[0].text() }; }
  const value = await app.h.execute(s);
  return { status: value.status, text: await value.text() };
}

async function canonical() {
  const caches = fakeCaches();
  const w = workersOf({ caches, cloudflare: fakeCloudflare({ caches }) });
  await seed(w.binding);
  const app = build({ tgt: w, rows: [{ kind: "note", id: UUID }] });
  const upper = await send(app, { path: path(`note/${UPPER}/post/1.png`) });
  await drain(w);
  const kept = [...w.caches.store.entries()];
  check("canonical: Workers puts an upper-case uuid read under the lower-case id (key and tag)", upper.status === 200 && upper.headers.get("x-yumemi-edge") === "miss" && kept.length === 1 && kept[0][0] === `https://api.app.test/api/_yumemi/media/note/${UUID}/post/1.png?y=1&v=` && kept[0][1].headers.get("cache-tag") === (await edgeTag("note", UUID)), kept.map(([k, v]) => [k, v.headers.get("cache-tag")]));
  const lower = await send(app, { path: path(`note/${UUID}/post/1.png`) });
  const encoded = await send(app, { path: path(`${ENCODED_KIND}/${ENCODED_ID}/post/1.png`) });
  await drain(w);
  check("canonical: the lower-case and the percent-encoded spellings hit the same edge entry (one entry in all)", lower.early && lower.headers.get("x-yumemi-edge") === "hit" && encoded.early && encoded.headers.get("x-yumemi-edge") === "hit" && w.caches.store.size === 1, { lower: lower.headers.get("x-yumemi-edge"), encoded: encoded.headers.get("x-yumemi-edge"), size: w.caches.store.size });
  // 持ち主が行を非表示にし、★ が DB の小文字の id で purge する
  app.hidden.add(UUID);
  const purged = await hide(app, w);
  check("canonical: the ★ purge with the lower-case id reaches the entry put by the upper-case read", purged.status === 200 && JSON.parse(purged.text).purged === 1 && w.caches.store.size === 0 && JSON.stringify(w.cloudflare.calls.at(-1).body.tags) === JSON.stringify([await edgeTag("note", UUID)]), { purged, size: w.caches.store.size });
  const after = await Promise.all([`note/${UPPER}/post/1.png`, `note/${UUID}/post/1.png`, `${ENCODED_KIND}/${ENCODED_ID}/post/1.png`].map((rest) => send(app, { path: path(rest) })));
  check("canonical: after the purge every spelling of the hidden row is 404, none from the edge", after.every((r) => r.status === 404 && !r.early), after.map((r) => [r.status, r.early]));

  // ★ が大文字で渡しても、置いた物と同じ小文字の tag
  const caches2 = fakeCaches();
  const w2 = workersOf({ caches: caches2, cloudflare: fakeCloudflare({ caches: caches2 }) });
  await seed(w2.binding);
  const app2 = build({ tgt: w2, rows: [{ kind: "note", id: UPPER }] });
  await send(app2, { path: path(`note/${UUID}/post/1.png`) });
  await drain(w2);
  const upperPurge = await hide(app2, w2);
  check("canonical: a ★ purge with the upper-case id uses the same lower-case tag and removes the entry", upperPurge.status === 200 && w2.caches.store.size === 0 && JSON.stringify(w2.cloudflare.calls.at(-1).body.tags) === JSON.stringify([await edgeTag("note", UUID)]), { size: w2.caches.store.size, calls: w2.cloudflare.calls });
  // id の型を宣言しない kind(text の列)は字のまま
  const caches3 = fakeCaches();
  const w3 = workersOf({ caches: caches3 });
  const app3 = build({ tgt: w3, rows: [{ kind: "secret", id: UPPER }] });
  await hide(app3, w3);
  check("canonical: a kind without a uuid id keeps the id as written in the tag", JSON.stringify(w3.cloudflare.calls.at(-1)?.body.tags) === JSON.stringify([await edgeTag("secret", UPPER)]), w3.cloudflare.calls);

  // Lambda:正規の綴りの path にだけ s-maxage
  const l = lambdaOf();
  await seed(l.binding);
  const lapp = build({ tgt: l, rows: [{ kind: "note", id: UPPER }] });
  const reads = {};
  for (const [name, rest] of [["upper", `note/${UPPER}/post/1.png`], ["encodedId", `note/${ENCODED_ID}/post/1.png`], ["encodedKind", `${ENCODED_KIND}/${UUID}/post/1.png`], ["lower", `note/${UUID}/post/1.png`]]) {
    const answer = await send(lapp, { path: path(rest) });
    reads[name] = [answer.status, answer.headers.get("cache-control"), answer.headers.get("x-yumemi-edge")];
  }
  await drain(l);
  const invokes = lapp.events.filter((e) => e.name === "invoke").length;
  check("canonical: Lambda gives no s-maxage to an upper-case id or a percent-encoded id or kind (private, not on the edge)", ["upper", "encodedId", "encodedKind"].every((name) => reads[name][0] === 200 && reads[name][1] === "private, max-age=60" && reads[name][2] === null), reads);
  check("canonical: Lambda gives s-maxage only to the canonical path, and only that one is rechecked", reads.lower[1] === "public, max-age=60, s-maxage=86400" && reads.lower[2] === "miss" && invokes === 5, { reads, invokes });
  const lpurged = await hide(lapp, l);
  check("canonical: a Lambda purge with the upper-case id invalidates the lower-case paths (the only ones CloudFront keeps)", lpurged.status === 200 && JSON.stringify(l.cloudfront.calls.at(-1)?.paths) === JSON.stringify([`/api/_yumemi/media/note/${UUID}/*`, `/api/admin/_yumemi/media/note/${UUID}/*`]), l.cloudfront.calls.at(-1)?.paths);
}

// ── targets ──────────────────────────────────────────────────────────────────

async function targets() {
  const images = fakeImages();
  const full = envTarget({ IMAGES: images, MEDIA_CACHE_ZONE: ZONE, MEDIA_CACHE_TOKEN: "t" }, { waitUntil() {} });
  const realCaches = globalThis.caches;
  globalThis.caches = fakeCaches();
  let edge;
  try { edge = full.cache("MEDIA_CACHE"); } finally { globalThis.caches = realCaches; }
  check("targets: the Workers Target gives the Images transform and the Cache API edge (match, put, delete, not front)", typeof full.transform("IMAGES")?.transform === "function" && edge && typeof edge.match === "function" && typeof edge.put === "function" && edge.front === false, edge);
  const bare = envTarget({}, { waitUntil() {} });
  check("targets: the Workers Target without the binding or the purge setting gives null", bare.transform("IMAGES") === null && bare.cache("MEDIA_CACHE") === null);
  globalThis.caches = fakeCaches();
  let tokenless;
  try { tokenless = envTarget({ MEDIA_CACHE_ZONE: ZONE }, {}).cache("MEDIA_CACHE"); } finally { globalThis.caches = realCaches; }
  check("targets: a zone without the token is no edge (cannot purge, so nothing is put)", tokenless === null);
  let seen = null;
  const app = { fetch: async (_request, t) => { seen = t; return new Response("ok"); }, deliver: async () => ({ retry: [] }), scheduled: async () => {} };
  const event = { version: "2.0", rawPath: "/", requestContext: { http: { method: "GET", path: "/" } }, headers: { "x-yumemi-origin-secret": "origin-secret", "x-forwarded-host": "api.app.test" } };
  await lambda(app, { env: { YUMEMI_ORIGIN_SECRET: "origin-secret", AWS_REGION: "ap-northeast-1", AWS_ACCESS_KEY_ID: "AKIA", AWS_SECRET_ACCESS_KEY: "s", MEDIA_CACHE_DISTRIBUTION: "E2YUMEMI" }, awslambda: null })(event, {});
  const lcache = seen?.cache("MEDIA_CACHE");
  check("targets: the Lambda Target has no transform and a CloudFront edge (front, no match or put) from <env>_DISTRIBUTION", seen && seen.transform === null && lcache?.front === true && lcache.match === null && lcache.put === null && typeof lcache.purge === "function", lcache);
  check("targets: the Lambda Target without <env>_DISTRIBUTION gives no edge", seen.cache("OTHER") === null);
}

// ── health ───────────────────────────────────────────────────────────────────

async function healthBody() {
  const db = () => ({ query: async () => [] });
  const body = async (tgt) => JSON.parse(await (await health({ build: { yumemi: "0.16.0", input: "h" }, target: tgt, prefixes: ["/api"] })(new Request("https://a.test/api/_yumemi/health"), db)).text());
  build({ edge: null, tgt: workersOf() });
  const plainLambda = await body("lambda");
  check("health: an app without edge keeps the body as it was (no dropped)", JSON.stringify(plainLambda) === JSON.stringify({ target: "lambda", yumemi: "0.16.0", input: "h", db: "ok" }), plainLambda);
  build({ tgt: workersOf() });
  const lambdaBody = await body("lambda");
  const workersBody = await body("workers");
  check("health: with edge, Lambda lists what it drops (transform and the in-function edge)", JSON.stringify(lambdaBody.dropped) === JSON.stringify(["transform", "cache"]), lambdaBody);
  check("health: with edge, the Workers body has no dropped", !("dropped" in workersBody) && workersBody.target === "workers", workersBody);
  build({ edge: edgeOf(null, null), tgt: workersOf() });
  const neither = await body("lambda");
  check("health: an edge declaring neither images nor cache drops nothing", !("dropped" in neither), neither);
}

// ── sweep ────────────────────────────────────────────────────────────────────

async function sweep() {
  const w = workersOf();
  await seed(w.binding);
  await w.binding.put("post/1.png/thumb", encoder.encode("T"), {});
  await w.binding.put("post/1.png/card", encoder.encode("C"), {});
  await w.binding.put("post/2.png", encoder.encode("TWO"), {});
  const app = http({
    c, registry: [media], attached: [], Ok, Error: Er, hosts: {}, runtime: { run: async (_db, name) => (name === "framework/blob_sweep" ? [{ key: "post/1.png" }] : []), step: { Fail, Accepted, Done } },
    roles: {}, ports: {}, accepted: {}, args: {}, modules: {}, phaseGates: {}, blobs: blobsOf(edgeOf()),
  });
  void app;
  const removed = await sweepBlobs({ db: {}, t: w.t, at: "2026-11-13T03:00:00.000Z" });
  check("sweep: the swept original takes its variants with it; other media stay", removed === 1 && !w.binding.objects.has("post/1.png") && !w.binding.objects.has("post/1.png/thumb") && !w.binding.objects.has("post/1.png/card") && w.binding.objects.has("post/2.png") && w.binding.objects.has("post/doc.pdf"), [...w.binding.objects.keys()]);
}

const which = process.argv[2];
const runs = { variant, cache, purge, targets, health: healthBody, sweep, canonical };
if (!runs[which]) throw new Error("unknown check: " + which);
await runs[which]();
console.log(out.join("\n"));
