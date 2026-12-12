// yumemi-016-c9(0.16.0)── アプリの間の読みの入口(`systems`・`SystemCall`、B10)と `AppSystem` の署名付きの HTTP、consumer の業務の
// 失敗を done に。`yumemi_016_c9_test_ffi.mjs` が子の node で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. 署名(`system.mjs` の `sign`・`verify`):合う・鍵の違い・古い時刻・先の時刻・本文の差し替え・path の差し替え・署名の無い要求・
//    鍵の無い・短い鍵・前の鍵
// 2. Workers の殻:`gen/fixtures/lambda_target` の写しに入口と `SystemCall` を足して生成し、生成の `shell.mjs` の `CrmRead`
//    (偽の `WorkerEntrypoint`)と `AppSystem` を偽の binding の形で呼ぶ
// 3. Lambda の殻:生成の `shell.lambda.mjs` の `handler` に偽の Function URL の event を流す(署名の合う・合わない・古い時刻・
//    本文の差し替え・`AppSystem` の口・知らない口・POST の外・入口の外の path)
// 4. 呼ぶ側の connector(`systemCall`):Workers は偽の service binding、Lambda は `CRM_READ_URL` へ署名付きの POST を 3 の handler へ
//    流す(本物の runtime の `ctx.call` を通す)
// r2(ゲート 2 の P0-1・P1):鍵は入口ごと(`CRM_READ_SYSTEM_KEY`・`YUMEMI_APP_SYSTEM_KEY`)。B10 の呼び手の鍵で `app/session` を
//    流しても 401(柏木の再現)。Workers の殻も HTTP の口を答え、Lambda の呼ぶ側から届く。呼ぶ側は https だけ・redirect を
//    追わない・`{code}` の無い 4xx は投げ。知らない口は Workers の RPC と Lambda の HTTP の両方で投げ(503)。root の行が消えた
//    受け・断りの verb の P0001 も done
// 5. consumer の業務の失敗:本物の `outbox.mjs`・`runtime.mjs`・`worker.mjs`・`target/lambda.mjs` の `lambdaApp` で、Fail・P0001・
//    `step.reject` の受けは done と log の 1 行で Queue に返さず、DB の失敗は retry。決まった seed の下で `reject` が auto_key の
//    Entity を作る受けは、2 回目(Queue の配り直し・sweep)が来ないので主キーでぶつからない。cron の `eachDue` は業務の失敗の行を
//    飛ばして残りを回す
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "c9-shell");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const load = (file) => import(pathToFileURL(path.join(gleamBuild, file)).href);

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers")
      return { url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {constructor(ctx,env){this.ctx=ctx;this.env=env;}}", shortCircuit: true };
    const result = next(specifier, context);
    if (result.url.endsWith("/yumemi/server/driver.mjs")) {
      const fake = "export function database(env,observe){return globalThis.c9db??{async query(){return [];},async transaction(ops){return ops.map(()=>[]);}};}";
      return { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true };
    }
    return result;
  },
});

const logs = [];
const error = console.error;
const log = console.log;
console.error = (line) => logs.push(String(line));
console.log = (line) => logs.push(String(line));
const lines = (kind) => logs.filter((line) => line.includes(`"yumemi":"${kind}"`)).map((line) => JSON.parse(line));

const system = await load("server/system.mjs");
const KEY = "k".repeat(32) + "-system-key";
const APP_KEY = "a".repeat(32) + "-app-system-key";
const OLD = "o".repeat(40);
const PATH = "/api/_yumemi/system/crm_read/digest";

// ── 1. 署名 ─────────────────────────────────────────────────────────────────────
{
  const body = JSON.stringify([{ slug: "a" }]);
  const bytes = new TextEncoder().encode(body);
  const now = Date.parse("2026-11-12T13:00:00.000Z");
  const signed = await system.sign(KEY, "crm.example.com", PATH, body, now);
  const headers = (h) => new Headers(h);
  const v = (opts) => system.verify({ keys: [KEY, null], host: "crm.example.com", path: PATH, headers: headers(signed), bytes, now, ...opts });
  check("署名:形は x-yumemi-system-time(秒)と x-yumemi-system-nonce(32 字の hex)と x-yumemi-system-signature: v2=<64 字の hex>(C10 で v2)", /^[0-9]+$/.test(signed["x-yumemi-system-time"]) && /^[0-9a-f]{32}$/.test(signed["x-yumemi-system-nonce"]) && /^v2=[0-9a-f]{64}$/.test(signed["x-yumemi-system-signature"]), signed);
  check("署名:合う要求は通る", (await v({})).ok === true);
  check("署名:鍵が違えば mismatch", (await v({ keys: [OLD, null] })).reason === "mismatch");
  check("署名:時刻が 300 秒前までは通り、301 秒前は stale", (await v({ now: now + 300_000 })).ok === true && (await v({ now: now + 301_000 })).reason === "stale");
  check("署名:先の時刻も 301 秒で stale", (await v({ now: now - 301_000 })).reason === "stale");
  check("署名:本文を差し替えると mismatch", (await v({ bytes: new TextEncoder().encode(JSON.stringify([{ slug: "b" }])) })).reason === "mismatch");
  check("署名:別の口の path へ持っていくと mismatch", (await v({ path: "/api/_yumemi/system/app/session" })).reason === "mismatch");
  check("署名:header の無い要求は unsigned", (await v({ headers: new Headers() })).reason === "unsigned");
  check("署名:鍵が無ければ key_missing、32 字より短い鍵は key_short", (await v({ keys: [null, null] })).reason === "key_missing" && (await v({ keys: ["short", null] })).reason === "key_short");
  check("署名:今の鍵が無く前の鍵だけなら key_missing(前の鍵だけでは通さない、live と同じ)", (await v({ keys: [null, KEY] })).reason === "key_missing");
  check("署名:前の鍵が短くても、今の鍵で通る(短い前の鍵は使わない)", (await v({ keys: [KEY, "short"] })).ok === true);
  check("鍵の名:AppSystem は YUMEMI_APP_SYSTEM_KEY、入口 crm_read は CRM_READ_SYSTEM_KEY(と _PREVIOUS)", JSON.stringify(system.keyNames("app")) === JSON.stringify({ key: "YUMEMI_APP_SYSTEM_KEY", previous: "YUMEMI_APP_SYSTEM_KEY_PREVIOUS" }) && JSON.stringify(system.keyNames("crm_read")) === JSON.stringify({ key: "CRM_READ_SYSTEM_KEY", previous: "CRM_READ_SYSTEM_KEY_PREVIOUS" }) && system.keyName === undefined);
  const old = await system.sign(OLD, "crm.example.com", PATH, body, now);
  check("署名:前の鍵(<NAME>_SYSTEM_KEY_PREVIOUS)で署名した要求も、差し替えの間は通る", (await system.verify({ keys: [KEY, OLD], host: "crm.example.com", path: PATH, headers: headers(old), bytes, now })).ok === true && (await system.verify({ keys: [KEY, null], host: "crm.example.com", path: PATH, headers: headers(old), bytes, now })).reason === "mismatch");
}

// ── 生成と木 ───────────────────────────────────────────────────────────────────
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const src = path.join(work, "src-app");
fs.cpSync(path.join(root, "gen/fixtures/lambda_target"), src, { recursive: true });
fs.writeFileSync(path.join(src, "src/service/article_digest.gleam"), `//// Service read ── 別のアプリが読む記事の題(yumemi-016-c9 の check、主体は入口そのもの)。

import yumemi/effect.{type Effect, Read}
import yumemi/step.{type Start, type Step}
import gen/allow/article as allow
import gen/root/article_digest.{type Actor, type Root, type Service, Service}
import gen/types/slug.{type Slug}
import gen/types/title.{type Title}

pub const effect: Effect = Read

pub type Args {
  Args(slug: Slug)
}

pub type Out {
  Out(title: Title, version: Int)
}

pub type Error

pub const service: Service(Args, Out, Error) = Service(
  allow: [allow.Clause(who: allow.System, at: allow.AnyPhase, owner: allow.NoOwner)],
  logic: logic,
)

pub fn logic(_by: Actor, it: Root, _args: Args) -> Step(Out, Error, Start) {
  step.done(Out(title: it.article.title, version: it.article.version))
}
`);
fs.mkdirSync(path.join(src, "db/queries/article_digest"), { recursive: true });
fs.copyFileSync(path.join(src, "db/queries/article_title/root.sql"), path.join(src, "db/queries/article_digest/root.sql"));
fs.appendFileSync(path.join(src, "src/server.gleam"), `
pub const systems: List(server.System) = [
  server.System(name: "crm_read", methods: [
    server.SystemMethod(name: "digest", service: "article_digest", fields: ["title"]),
  ]),
]

pub const connectors: List(server.Connector) = [
  server.Connector(name: "crm", ports: [
    server.SystemCall(name: "remote_digest", system: "news_read", method: "digest"),
  ]),
]
`);
const gen = await import(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href);
const made = gen.generate(src);
const files = made.isOk() ? made[0][0].toArray() : [];
const text = (p) => files.find((f) => f.path === p)?.text ?? "";
check("generate:入口と SystemCall を足した写しが shell.mjs・shell.lambda.mjs・connector/crm.gleam・runtime.mjs を書く", ["src/gen/shell.mjs", "src/gen/shell.lambda.mjs", "src/gen/connector/crm.gleam", "src/gen/runtime.mjs"].every((p) => text(p) !== ""), made.isOk() ? "" : JSON.stringify(made[0]).slice(0, 500));
check("generate:connector の口は ctx.call の system:news_read/digest", text("src/gen/connector/crm.gleam").includes('pub fn remote_digest(input: a) -> connector.Read(b) {\n  connector.read(fn(ctx) { call(ctx, "system:news_read/digest", input) })\n}'));
check("generate:runtime の connector の表に systemCall('news_read','digest')", text("src/gen/runtime.mjs").includes(" 'system:news_read/digest':systemCall('news_read','digest'),\n") && text("src/gen/runtime.mjs").includes("const connectorNames={'system:news_read/digest':'crm'};"));
const envRows = made.isOk() ? JSON.parse(text("src/gen/targets.json")).env : [];
const envRow = (name, kind, by) => envRows.some((r) => r.name === name && r.kind === kind && r.by === by);
const keyNote = "a different value per entry; the caller and the callee share only that entry's value";
// r3(P2-4):AppSystem の鍵は全部の app で同じ名だが、値は app ごとに別
const appKeyNote = "a different value per app (the IdP keeps a key for each calling app)";
check("generate:targets.json の env に NEWS_READ_URL(vars、app)、鍵は入口ごと(CRM_READ_SYSTEM_KEY と _PREVIOUS・NEWS_READ_SYSTEM_KEY は app、YUMEMI_APP_SYSTEM_KEY は framework)で注が付き(YUMEMI_APP_ の 2 行は app ごとの注、r3)、YUMEMI_SYSTEM_KEY は無い", envRow("NEWS_READ_URL", "vars", "app") && envRow("CRM_READ_SYSTEM_KEY", "secret", "app") && envRow("CRM_READ_SYSTEM_KEY_PREVIOUS", "secret", "app") && envRow("NEWS_READ_SYSTEM_KEY", "secret", "app") && envRow("YUMEMI_APP_SYSTEM_KEY", "secret", "framework") && envRows.filter((r) => r.name.endsWith("SYSTEM_KEY") || r.name.endsWith("SYSTEM_KEY_PREVIOUS")).every((r) => r.note === (r.name.startsWith("YUMEMI_APP_") ? appKeyNote : keyNote)) && envRows.filter((r) => r.name.startsWith("YUMEMI_APP_SYSTEM_KEY")).length === 2 && !envRows.some((r) => r.name.startsWith("YUMEMI_SYSTEM_KEY")), envRows.map((r) => r.name));

const appdir = path.join(work, "app");
const gendir = path.join(appdir, "gen");
fs.mkdirSync(path.join(gendir, "entry"), { recursive: true });
fs.symlinkSync(path.join(root, "build/dev/javascript/yumemi"), path.join(work, "yumemi"));
for (const name of ["shell.mjs", "shell.lambda.mjs", "build.mjs"]) fs.writeFileSync(path.join(gendir, name), text(`src/gen/${name}`));
// 偽の app の生成物。入口の口の部品(registry・codec・http_runtime の decode・runtime の invoke)を偽にし、殻と framework は本物
fs.writeFileSync(path.join(gendir, "entry/http.mjs"), "export async function dispatch(){return new Response('dispatched');}\n");
fs.writeFileSync(path.join(gendir, "cron_runtime.mjs"), "export async function listArticle(){}\n");
fs.writeFileSync(path.join(gendir, "queue_runtime.mjs"), "export async function sweep(){return 0;}\nexport async function consume(){}\n");
fs.writeFileSync(path.join(gendir, "registry.mjs"), "const system=[{who:{tag:'system'},at:{tag:'any_phase'},owner:{tag:'no_owner'}}];\nexport const byName={article_digest:{name:'article_digest',module:{effect:{tag:'read'},service:{allow:system}}}};\n");
fs.writeFileSync(path.join(gendir, "codec.mjs"), "export const tag=v=>v?.tag??null;\n");
fs.writeFileSync(path.join(gendir, "http_runtime.mjs"), `export async function decode(s){
 const raw=s.mcp.arguments;
 if(typeof raw.slug!=='string') return {isOk:()=>false,0:new Response(JSON.stringify({code:'invalid_argument',field:'slug'}),{status:400})};
 s.args={slug:raw.slug};return {isOk:()=>true,0:s};}
export const apiEncode=(name,value)=>value;
export const logicFailureStatus=(name,code)=>code==='gone'?410:422;
`);
fs.writeFileSync(path.join(gendir, "runtime.mjs"), `import * as step from '../../yumemi/yumemi/step.mjs';
export { step };
export async function run(db,name,params){globalThis.c9.run.push([name,params]);
 if(name==='framework/system_nonce_take'){const seen=globalThis.c9nonces??=new Set();if(seen.has(params[0]))return [];seen.add(params[0]);return [{'?column?':1}];}
 return [];}
export async function invoke(state){const c=globalThis.c9;c.invoked.push(state);
 const slug=state.args.slug;
 if(slug==='boom') throw Object.assign(new Error('db is down'),{code:'08006'});
 if(slug==='missing') throw Object.assign(new Error('not_found'),{status:404});
 if(slug==='closed') throw Object.assign(new Error('closed'),{code:'P0001'});
 if(slug==='gone') return new step.Fail({tag:'gone'});
 return new step.Done({title:'T-'+slug,version:3,body:'secret body'});}
export async function issueSession(db,party,expires,version){globalThis.c9.app.push(['session',party,expires,version]);return {id:'s-1',party};}
export async function resolveSession(db,id){globalThis.c9.app.push(['session_read',id]);return id==='s-1'?{party:'p-1'}:null;}
export async function revokeParty(db,party,floor){globalThis.c9.app.push(['revoke',party,floor]);return 1;}
`);
const fresh = () => (globalThis.c9 = { run: [], invoked: [], app: [] });
fresh();

// ── 2. Workers の殻 ──────────────────────────────────────────────────────────────
const shell = await import(pathToFileURL(path.join(gendir, "shell.mjs")).href);
{
  const env = { DATABASE_URL: "postgres://fake" };
  const entry = new shell.CrmRead({ waitUntil() {} }, env);
  fresh();
  const value = await entry.digest({ slug: "a" });
  check("Workers:CrmRead.digest は宣言の欄(title)だけを返し、Out の他の欄(version)と値は返さない", JSON.stringify(value) === JSON.stringify({ title: "T-a" }), value);
  const state = globalThis.c9.invoked[0];
  check("Workers:主体は入口そのもの(resolved は null、句は allow の System の句)", state?.resolved === null && JSON.stringify(state?.clauses) === JSON.stringify([{ phases: null, owner: "no_owner" }]) && state?.record?.name === "article_digest", state && { resolved: state.resolved, clauses: state.clauses });
  check("Workers:業務の失敗は {error, status} の値(status は failures の写し)", JSON.stringify(await entry.digest({ slug: "gone" })) === JSON.stringify({ error: "gone", status: 410 }));
  check("Workers:RAISE の P0001 も業務の失敗の値(422)", JSON.stringify(await entry.digest({ slug: "closed" })) === JSON.stringify({ error: "closed", status: 422 }));
  check("Workers:Args の読めない input は {error: invalid_argument, status: 400}、not_found は 404", JSON.stringify(await entry.digest({ slug: 5 })) === JSON.stringify({ error: "invalid_argument", status: 400 }) && JSON.stringify(await entry.digest({ slug: "missing" })) === JSON.stringify({ error: "not_found", status: 404 }));
  let thrown = null;
  try { await entry.digest({ slug: "boom" }); } catch (e) { thrown = e; }
  check("Workers:DB の失敗は RPC の投げ(呼ぶ側の connector が 503 にする)", thrown?.code === "08006", thrown?.message);
  const app = new shell.AppSystem({}, env);
  fresh();
  const issued = await app.session("p-1", "2026-12-01T00:00:00.000Z", 2);
  check("Workers:AppSystem の口は今のまま(session → issueSession、session_read → {party})", issued?.id === "s-1" && JSON.stringify(globalThis.c9.app[0]) === JSON.stringify(["session", "p-1", "2026-12-01T00:00:00.000Z", 2]) && JSON.stringify(await app.session_read("s-1")) === JSON.stringify({ party: "p-1" }));
  check("Workers:AppSystem は grant の口も持ち、MCP の無い app では投げる(前と同じ)", typeof app.grant_issue === "function" && await app.grant_revoke("x").then(() => false, (e) => e.message === "this app has no MCP entry"));
  // Workers の殻の HTTP の口(r2、P1-6):Lambda の呼ぶ側から届く。鍵は env の秘密(入口ごと)
  const keyed = { DATABASE_URL: "postgres://fake", CRM_READ_SYSTEM_KEY: KEY, YUMEMI_APP_SYSTEM_KEY: APP_KEY };
  const wpost = async (p, args, key) => {
    const body = JSON.stringify(args);
    const headers = { "content-type": "application/json", ...(key ? await system.sign(key, "crm.example.com", p, body) : {}) };
    return shell.default.fetch(new Request("https://crm.example.com" + p, { method: "POST", headers, body }), keyed, { waitUntil() {} });
  };
  fresh();
  const viaHttp = await wpost(PATH, [{ slug: "h" }], KEY);
  check("Workers HTTP:POST /api/_yumemi/system/crm_read/digest(CRM_READ_SYSTEM_KEY)は 200 と宣言の欄だけ", viaHttp.status === 200 && (await viaHttp.text()) === JSON.stringify({ title: "T-h" }), viaHttp.status);
  const appHttp = await wpost("/api/_yumemi/system/app/session", ["p-1", "2026-12-01T00:00:00.000Z", 2], APP_KEY);
  check("Workers HTTP:AppSystem の口(YUMEMI_APP_SYSTEM_KEY)も答える", appHttp.status === 200 && JSON.stringify(globalThis.c9.app[0]) === JSON.stringify(["session", "p-1", "2026-12-01T00:00:00.000Z", 2]), appHttp.status);
  fresh();
  const p0 = await wpost("/api/_yumemi/system/app/session", ["victim-party", "2099-01-01T00:00:00.000Z", 1], KEY);
  const cross = await wpost(PATH, [{ slug: "h" }], APP_KEY);
  check("Workers HTTP(P0-1):入口の鍵で app/session を流すと 401 で session を発行しない、AppSystem の鍵で入口を流しても 401", p0.status === 401 && cross.status === 401 && globalThis.c9.app.length === 0 && globalThis.c9.invoked.length === 0, [p0.status, cross.status, globalThis.c9.app]);
  const other = await shell.default.fetch(new Request("https://crm.example.com/api/articles"), keyed, { waitUntil() {} });
  check("Workers HTTP:入口の外の path は今までどおり dispatch へ", (await other.text()) === "dispatched");
}

// ── 3. Lambda の殻 ──────────────────────────────────────────────────────────────
const ORIGIN = "o".repeat(32);
const secretValues = { YUMEMI_ORIGIN_SECRET: ORIGIN, CRM_READ_SYSTEM_KEY: KEY, YUMEMI_APP_SYSTEM_KEY: APP_KEY };
Object.assign(process.env, { DATABASE_URL: "postgres://fake", AWS_ACCESS_KEY_ID: "ASIAEXAMPLE", AWS_SECRET_ACCESS_KEY: "aws-secret-example", AWS_SESSION_TOKEN: "token-example", AWS_REGION: "ap-northeast-1" });
globalThis.fetch = async (url, init) => {
  const id = JSON.parse(init?.body ?? "{}").SecretId;
  if (typeof id === "string" && Object.hasOwn(secretValues, id)) return new Response(JSON.stringify({ SecretString: secretValues[id], Name: id }), { status: 200 });
  return new Response(JSON.stringify({ __type: "ResourceNotFoundException" }), { status: 400 });
};
let fresh_handler = 0;
const lambdaHandler = async () => (await import(pathToFileURL(path.join(gendir, "shell.lambda.mjs")).href + `?${++fresh_handler}`)).handler;
const handler = await lambdaHandler();
const event = (rawPath, body, headers = {}, method = "POST") => ({
  version: "2.0", rawPath, rawQueryString: "", requestContext: { http: { method, path: rawPath } },
  headers: { "x-yumemi-origin-secret": ORIGIN, "x-forwarded-host": "api.example.com", "content-type": "application/json", ...headers },
  body, isBase64Encoded: false,
});
const post = async (rawPath, args, { key = KEY, now = Date.now(), signedBody, signedPath, headers } = {}) => {
  const body = JSON.stringify(args);
  const signed = key === null ? {} : await system.sign(key, "api.example.com", signedPath ?? rawPath, signedBody ?? body, now);
  return handler(event(rawPath, body, headers ?? signed));
};
{
  fresh(); logs.length = 0;
  const ok = await post(PATH, [{ slug: "a" }]);
  check("Lambda:署名の合う POST <prefix>/_yumemi/system/crm_read/digest は 200 と宣言の欄だけ", ok.statusCode === 200 && ok.body === JSON.stringify({ title: "T-a" }), ok);
  check("Lambda:主体は入口そのもの(resolved は null、x.env は Target の写し)", globalThis.c9.invoked[0]?.resolved === null && globalThis.c9.invoked[0]?.env?.DATABASE_URL === "postgres://fake");
  const admin = await post("/api/admin/_yumemi/system/crm_read/digest", [{ slug: "b" }]);
  check("Lambda:どの入口の prefix の下でも答える(/api/admin)", admin.statusCode === 200 && admin.body === JSON.stringify({ title: "T-b" }), admin);
  const gone = await post(PATH, [{ slug: "gone" }]);
  check("Lambda:業務の失敗は 4xx の {code}(failures の写し)", gone.statusCode === 410 && gone.body === JSON.stringify({ code: "gone" }), gone);
  fresh(); logs.length = 0;
  const unsigned = await post(PATH, [{ slug: "a" }], { key: null });
  const stale = await post(PATH, [{ slug: "a" }], { now: Date.now() - 301_000 });
  const swapped = await post(PATH, [{ slug: "evil" }], { signedBody: JSON.stringify([{ slug: "a" }]) });
  const wrong = await post(PATH, [{ slug: "a" }], { key: OLD });
  const moved = await post(PATH, [{ slug: "a" }], { signedPath: "/api/_yumemi/system/app/session" });
  check("Lambda:署名の無い・古い時刻(301 秒)・本文の差し替え・鍵の違い・path の差し替えは本文の無い 401", [unsigned, stale, swapped, wrong, moved].every((r) => r.statusCode === 401 && r.body === ""), [unsigned, stale, swapped, wrong, moved].map((r) => r.statusCode));
  check("Lambda:断った要求は Service を呼ばない", globalThis.c9.invoked.length === 0, globalThis.c9.invoked.length);
  const refused = lines("system.refused");
  check("Lambda:断りは 1 件ごとに log の 1 行(reason は unsigned・stale・mismatch)", refused.map((l) => l.reason).join() === "unsigned,stale,mismatch,mismatch,mismatch" && refused.every((l) => Object.keys(l).join() === "yumemi,system,method,reason" && l.system === "crm_read" && l.method === "digest"), refused);
  check("Lambda:断りの log に鍵・署名・本文の字が載らない", !logs.some((line) => line.includes(KEY) || line.includes("v2=") || line.includes("evil")));
  fresh(); logs.length = 0;
  const session = await post("/api/_yumemi/system/app/session", ["p-1", "2026-12-01T00:00:00.000Z", 2], { key: APP_KEY });
  check("Lambda:AppSystem の口(POST /api/_yumemi/system/app/session)は issueSession を呼び、返りを 200 の JSON で返す", session.statusCode === 200 && session.body === JSON.stringify({ id: "s-1", party: "p-1" }) && JSON.stringify(globalThis.c9.app[0]) === JSON.stringify(["session", "p-1", "2026-12-01T00:00:00.000Z", 2]), session);
  const revokeSession = await post("/api/_yumemi/system/app/revoke_session", ["s-1"], { key: APP_KEY });
  check("Lambda:AppSystem の返りの無い口(revoke_session)は 200 の null", revokeSession.statusCode === 200 && revokeSession.body === "null" && globalThis.c9.run.some(([key, params]) => key === "framework/session_revoke" && params[0] === "s-1"), revokeSession);
  const appUnsigned = await post("/api/_yumemi/system/app/session", ["p-1", "x", 2], { key: null });
  check("Lambda:AppSystem の口も署名が無ければ 401(session を発行しない)", appUnsigned.statusCode === 401 && globalThis.c9.app.length === 1, appUnsigned);
  const grant = await post("/api/_yumemi/system/app/grant_revoke", ["x"], { key: APP_KEY });
  check("Lambda:AppSystem の口が投げたら 503 {code: unavailable} と system.failed の 1 行(文言は出さない)", grant.statusCode === 503 && grant.body === JSON.stringify({ code: "unavailable" }) && lines("system.failed").length === 1 && !logs.some((line) => line.includes("has no MCP entry")), grant);
  // P0-1(柏木の再現):B10 の呼び手の鍵(CRM_READ_SYSTEM_KEY)で app/session に署名して流す。r1 の 1 つの鍵では 200 で発行した
  fresh(); logs.length = 0;
  const victim = await post("/api/_yumemi/system/app/session", ["victim-party", "2099-01-01T00:00:00.000Z", 1], { key: KEY });
  check("Lambda(P0-1):入口の鍵で app/session を流すと 401(mismatch)、issueSession は呼ばれない", victim.statusCode === 401 && victim.body === "" && globalThis.c9.app.length === 0 && lines("system.refused")[0]?.reason === "mismatch" && lines("system.refused")[0]?.system === "app", { status: victim.statusCode, app: globalThis.c9.app });
  const crossed = await post(PATH, [{ slug: "a" }], { key: APP_KEY });
  check("Lambda(P0-1):AppSystem の鍵で入口を流しても 401(入口の鍵は入口ごと)", crossed.statusCode === 401 && globalThis.c9.invoked.length === 0, crossed.statusCode);
  logs.length = 0;
  const unknown = await post("/api/_yumemi/system/crm_read/nothing", [{}]);
  const unknownSystem = await post("/api/_yumemi/system/other/digest", [{}]);
  const notArray = await post(PATH, { slug: "a" });
  check("Lambda:知らない口は(署名を確かめた後)本文の無い 404、知らない入口は確かめる鍵が無いので 401(reason unknown)、本文が引数の並びでなければ 400", unknown.statusCode === 404 && unknown.body === "" && unknownSystem.statusCode === 401 && lines("system.refused").some((l) => l.reason === "unknown" && l.system === "other") && notArray.statusCode === 400, [unknown.statusCode, unknown.body, unknownSystem.statusCode, notArray.statusCode]);
  const get = await handler(event(PATH, undefined, {}, "GET"));
  check("Lambda:POST の外は 405", get.statusCode === 405 && get.headers.allow === "POST", get);
  const other = await handler(event("/api/articles", undefined, {}, "GET"));
  check("Lambda:入口の外の path は今までどおり dispatch へ", other.statusCode === 200 && other.body === "dispatched", other);
  const boom = await post(PATH, [{ slug: "boom" }]);
  check("Lambda:B10 の口の DB の失敗は 503 {code: unavailable}", boom.statusCode === 503, boom);
  // 鍵の無い Lambda(秘密を置き忘れた):全部 401 key_missing。前の鍵だけがあっても断る(P1-4)
  delete secretValues.CRM_READ_SYSTEM_KEY;
  secretValues.CRM_READ_SYSTEM_KEY_PREVIOUS = KEY;
  const keyless = await lambdaHandler();
  logs.length = 0;
  const body = JSON.stringify([{ slug: "a" }]);
  const r = await keyless(event(PATH, body, await system.sign(KEY, "api.example.com", PATH, body)));
  check("Lambda:CRM_READ_SYSTEM_KEY の無い関数は、前の鍵だけが合っても 401(reason key_missing)", r.statusCode === 401 && lines("system.refused")[0]?.reason === "key_missing", r);
  // 前の鍵が短い:1 行出して今の鍵だけで続ける(P1-4、live と同じ。前は全部の要求が key_short の 401)
  secretValues.CRM_READ_SYSTEM_KEY = KEY;
  secretValues.CRM_READ_SYSTEM_KEY_PREVIOUS = "short";
  const shortPrevious = await lambdaHandler();
  logs.length = 0;
  const r2 = await shortPrevious(event(PATH, body, await system.sign(KEY, "api.example.com", PATH, body)));
  const keyLines = lines("system.key_missing");
  check("Lambda:前の鍵が短ければ {yumemi: system.key_missing, binding, reason: short, system} を 1 行出し、今の鍵の要求は 200", r2.statusCode === 200 && keyLines.length === 1 && keyLines[0].binding === "CRM_READ_SYSTEM_KEY_PREVIOUS" && keyLines[0].reason === "short" && keyLines[0].system === "crm_read" && !logs.some((line) => line.includes(KEY)), { status: r2.statusCode, keyLines });
  delete secretValues.CRM_READ_SYSTEM_KEY_PREVIOUS;
  // 署名の host(C10 r2):受けは origin の秘密が合ったときの x-forwarded-host で確かめる。Function URL の Host は見ない
  const lambdaHost = (await lambdaHandler());
  logs.length = 0;
  const forProd = await system.sign(KEY, "api.example.com", PATH, body);
  const staged = await lambdaHost(event(PATH, body, { ...forProd, "x-forwarded-host": "staging.example.com", host: "api.example.com" }));
  const viaUrlHost = await lambdaHost(event(PATH, body, { ...(await system.sign(KEY, "abc.lambda-url.ap-northeast-1.on.aws", PATH, body)), host: "abc.lambda-url.ap-northeast-1.on.aws" }));
  const prodOk = await lambdaHost(event(PATH, body, { ...forProd, host: "abc.lambda-url.ap-northeast-1.on.aws" }));
  check("Lambda:署名の host は x-forwarded-host で確かめる(別の x-forwarded-host へ流すと 401 mismatch、Function URL の Host 宛ての署名も 401、宛てた host は 200)", staged.statusCode === 401 && viaUrlHost.statusCode === 401 && prodOk.statusCode === 200 && JSON.stringify(lines("system.refused").map((l) => l.reason)) === JSON.stringify(["mismatch", "mismatch"]), { staged: staged.statusCode, viaUrlHost: viaUrlHost.statusCode, prodOk: prodOk.statusCode });
}

// ── 4. 呼ぶ側の connector ─────────────────────────────────────────────────────────
{
  const { runtime } = await load("server/runtime.mjs");
  const { target } = await load("server/target.mjs");
  const base = {
    roots: {}, actors: {}, verbs: {}, manualVerbs: { names: new Set() }, folds: {}, enqueues: {}, boundaries: new Set(), relationDecoders: {},
    phaseModules: {}, drafts: {}, subjects: [], encoders: {}, carried: {}, SQL: {}, reads: {},
  };
  // Lambda:x.env は字だけの写し(binding が無い)。CRM_READ_URL へ署名付きの POST を 3 の handler へ流す
  const sent = [];
  const toHandler = async (url, init) => {
    const u = new URL(url);
    sent.push({ url, headers: init.headers, redirect: init.redirect });
    const result = await handler(event(u.pathname, init.body, init.headers));
    return new Response(result.body === "" ? null : result.body, { status: result.statusCode });
  };
  const connectors = { "system:crm_read/digest": system.systemCall("crm_read", "digest", { fetchImpl: toHandler }) };
  const rt = runtime({ ...base, c: { encode: (v) => v }, connectors, connectorNames: { "system:crm_read/digest": "crm" } });
  const vars = { CRM_READ_URL: "https://api.example.com/api/" };
  const lambdaTarget = (key = KEY, env = { DATABASE_URL: "postgres://fake" }) => target({ after: null, async secret(name) { return name === "CRM_READ_SYSTEM_KEY" ? key : null; }, vars: (name) => vars[name], outbox: null, async limit() { return true; }, signal: null, app: null, assets: null }, env);
  const ctx = (t, env = { DATABASE_URL: "postgres://fake" }) => rt.makeContext({ record: { name: "caller" }, db: {}, root: null, at: "2026-11-12T00:00:00.000Z", seed: "s", env, target: t });
  fresh(); logs.length = 0;
  const value = await ctx(lambdaTarget()).call("system:crm_read/digest", { slug: "a" });
  check("呼ぶ側(Lambda):ctx.call が CRM_READ_URL の /_yumemi/system/crm_read/digest へ CRM_READ_SYSTEM_KEY の署名付きで POST し(redirect は manual ── workerd が受ける字、r3 の P2-1)、宣言の欄を受ける", JSON.stringify(value) === JSON.stringify({ title: "T-a" }) && sent[0]?.url === "https://api.example.com/api/_yumemi/system/crm_read/digest" && /^v2=/.test(sent[0]?.headers?.["x-yumemi-system-signature"] ?? "") && sent[0]?.redirect === "manual", { value, sent });
  check("呼ぶ側(Lambda):業務の失敗は {error, status} の値(Workers の RPC と同じ形)", JSON.stringify(await ctx(lambdaTarget()).call("system:crm_read/digest", { slug: "gone" })) === JSON.stringify({ error: "gone", status: 410 }));
  const refused = await ctx(lambdaTarget(OLD)).call("system:crm_read/digest", { slug: "a" }).then(() => null, (e) => e);
  check("呼ぶ側(Lambda):鍵が合わず 401 なら投げ、runtime が 503 upstream_unavailable(connector の名 crm)に写す", refused?.status === 503 && refused?.message === "upstream_unavailable" && refused?.connector === "crm", refused && { status: refused.status, message: refused.message, connector: refused.connector });
  delete vars.CRM_READ_URL;
  const unreachable = await ctx(lambdaTarget()).call("system:crm_read/digest", { slug: "a" }).then(() => null, (e) => e);
  check("呼ぶ側(Lambda):CRM_READ_URL が無ければ 503 upstream_unavailable", unreachable?.status === 503, unreachable?.message);
  vars.CRM_READ_URL = "https://api.example.com/api";
  const short = await ctx(lambdaTarget("short")).call("system:crm_read/digest", { slug: "a" }).then(() => null, (e) => e);
  check("呼ぶ側(Lambda):鍵が 32 字より短ければ送らずに 503", short?.status === 503 && sent.length === 3, sent.length);
  // Workers:x.env の service binding(偽の binding は生成の CrmRead に、service binding の Fetcher が持つ fetch を足したもの ── C10)
  sent.length = 0;
  const binding = Object.assign(new shell.CrmRead({ waitUntil() {} }, { DATABASE_URL: "postgres://fake" }), { fetch() { throw new Error("fetch is not used"); } });
  const workersTarget = target({ after: null, async secret() { return null; }, vars: () => undefined, outbox: null, async limit() { return true; }, signal: null, app: null, assets: null }, { CRM_READ: binding });
  const viaBinding = await rt.makeContext({ record: { name: "caller" }, db: {}, root: null, at: "2026-11-12T00:00:00.000Z", seed: "s", env: { CRM_READ: binding }, target: workersTarget }).call("system:crm_read/digest", { slug: "w" });
  check("呼ぶ側(Workers):x.env の binding CRM_READ の RPC を呼び、HTTP は使わない", JSON.stringify(viaBinding) === JSON.stringify({ title: "T-w" }) && sent.length === 0, viaBinding);

  // r2:https だけ(P1-2)
  sent.length = 0;
  vars.CRM_READ_URL = "http://api.example.com/api";
  const plain = await ctx(lambdaTarget()).call("system:crm_read/digest", { slug: "a" }).then(() => null, (e) => e);
  check("呼ぶ側(P1-2):CRM_READ_URL が https でなければ送らずに 503", plain?.status === 503 && sent.length === 0 && /not https/.test(plain?.cause?.message ?? ""), plain?.cause?.message);
  vars.CRM_READ_URL = "https://api.example.com/api";
  // r2:yumemi の {code} の無い 4xx は基盤の失敗(P1-3)
  const answer = (status, body, type = "text/html") => async () => new Response(body, { status, headers: { "content-type": type } });
  const via = (fetchImpl, method = "digest") => runtime({ ...base, c: { encode: (v) => v }, connectors: { [`system:crm_read/${method}`]: system.systemCall("crm_read", method, { fetchImpl }) }, connectorNames: { [`system:crm_read/${method}`]: "crm" } });
  const callVia = (fetchImpl, method = "digest", env) => via(fetchImpl, method).makeContext({ record: { name: "caller" }, db: {}, root: null, at: "2026-11-12T00:00:00.000Z", seed: "s", env: env ?? { DATABASE_URL: "postgres://fake" }, target: lambdaTarget(KEY, env) }).call(`system:crm_read/${method}`, { slug: "a" }).then((v) => ({ value: v }), (e) => ({ status: e.status, message: e.message }));
  const waf = await callVia(answer(403, "<html>Forbidden</html>"));
  const tooMany = await callVia(answer(429, JSON.stringify({ message: "Too Many Requests" }), "application/json"));
  const tooLarge = await callVia(answer(413, ""));
  const coded = await callVia(answer(422, JSON.stringify({ code: "closed" }), "application/json"));
  check("呼ぶ側(P1-3):{code} の無い 403(WAF)・429・413 は投げて 503 upstream_unavailable、{code} の付いた 4xx は {error, status} の値", [waf, tooMany, tooLarge].every((r) => r.status === 503 && r.message === "upstream_unavailable") && JSON.stringify(coded.value) === JSON.stringify({ error: "closed", status: 422 }), { waf, tooMany, tooLarge, coded });
  // r3(P2-1):redirect は追わず(manual)、3xx は {code} が付いていても投げ
  const moved = await callVia(async () => new Response(null, { status: 302, headers: { location: "https://evil.example.com/" } }));
  const movedCoded = await callVia(answer(307, JSON.stringify({ code: "closed" }), "application/json"));
  check("呼ぶ側(P2-1 r3):3xx(302・{code} の付いた 307)は追わずに投げて 503 upstream_unavailable", [moved, movedCoded].every((r) => r.status === 503 && r.message === "upstream_unavailable"), { moved, movedCoded });
  // r3(P2-2):401 も {code} の有無だけで分ける。業務の 401(yumemi の {code})は値、署名の断りの 401(本文が無い)は投げ
  const coded401 = await callVia(answer(401, JSON.stringify({ code: "unauthorized" }), "application/json"));
  const bare401 = await callVia(answer(401, ""));
  check("呼ぶ側(P2-2 r3):{code} の付いた 401 は {error, status: 401} の値(Workers の RPC と同じ)、本文の無い 401 は 503", JSON.stringify(coded401.value) === JSON.stringify({ error: "unauthorized", status: 401 }) && bare401.status === 503 && bare401.message === "upstream_unavailable", { coded401, bare401 });
  // r2:知らない口は Lambda の HTTP(本文の無い 404)と Workers の RPC(binding に口が無い)の両方で投げ(P1-3)
  const unknownHttp = await callVia(toHandler, "nothing");
  const unknownRpc = await callVia(null, "nothing", { CRM_READ: binding });
  check("呼ぶ側(P1-3):知らない口は Lambda の HTTP でも Workers の RPC でも 503 upstream_unavailable(指し先で割れない)", unknownHttp.status === 503 && unknownRpc.status === 503, { unknownHttp, unknownRpc });
  // r2:binding は object だけ(P2-3)。字の env(Lambda の写し・vars)は binding に取らず URL へ
  sent.length = 0;
  const asString = await callVia(toHandler, "digest", { DATABASE_URL: "postgres://fake", CRM_READ: "not-a-binding" });
  check("呼ぶ側(P2-3):x.env の CRM_READ が字なら binding に取らず、CRM_READ_URL へ POST する", JSON.stringify(asString.value) === JSON.stringify({ title: "T-a" }) && sent.length === 1, asString);
  check("呼ぶ側(P0-1):SystemCall の system に app は組めない(AppSystem を呼ぶ口は作らない)", (() => { try { system.systemCall("app", "session"); return false; } catch { return true; } })());
  // r2:Lambda の呼ぶ側から Workers の呼ばれる側へ(P1-6)。CRM_READ_URL の先が Workers の殻の fetch
  const workersEnv = { DATABASE_URL: "postgres://fake", CRM_READ_SYSTEM_KEY: KEY };
  const toWorkers = async (url, init) => shell.default.fetch(new Request(url, init), workersEnv, { waitUntil() {} });
  fresh();
  const crossed = await callVia(toWorkers);
  check("呼ぶ側(P1-6):Lambda の呼ぶ側の署名付きの POST が Workers の殻の HTTP の口に届き、宣言の欄を受ける", JSON.stringify(crossed.value) === JSON.stringify({ title: "T-a" }) && globalThis.c9.invoked.length === 1, crossed);
  const crossedGone = await via(toWorkers).makeContext({ record: { name: "caller" }, db: {}, root: null, at: "2026-11-12T00:00:00.000Z", seed: "s", env: { DATABASE_URL: "postgres://fake" }, target: lambdaTarget() }).call("system:crm_read/digest", { slug: "gone" });
  check("呼ぶ側(P1-6):Workers の殻の HTTP の業務の失敗も {error, status} の値(RPC と同じ形)", JSON.stringify(crossedGone) === JSON.stringify({ error: "gone", status: 410 }), crossedGone);
}

// ── 5. consumer の業務の失敗 ──────────────────────────────────────────────────────
{
  const { runtime } = await load("server/runtime.mjs");
  const { outbox } = await load("server/outbox.mjs");
  const { handlers } = await load("server/worker.mjs");
  const { lambdaApp } = await load("server/target/lambda.mjs");
  const { target, envOf } = await load("server/target.mjs");
  const { eachDue } = await load("server/cron.mjs");
  const step = await load("step.mjs");
  const verb = await load("verb.mjs");
  // 偽の DB:outbox の行(done の印)と、断りの verb が作る行(主キー)を持つ。outbox_get・outbox_sweep は done の行を返さない
  const db = {
    rows: new Map(), notes: new Set(), statements: [], txs: [],
    async query(sql, params, key) {
      this.statements.push([key, params]);
      if (key === "framework/outbox_get") { const row = this.rows.get(params[0]); return row && !row.done ? [row] : []; }
      if (key === "framework/outbox_done") { const row = this.rows.get(params[0]); if (row && !row.done) row.done = true; return []; }
      if (key === "framework/outbox_sweep") return [...this.rows.values()].filter((row) => !row.done);
      if (key === "framework/outbox_claim") return [{ id: params[0] }];
      return [];
    },
    async transaction(ops) {
      this.txs.push(ops.map((op) => [op.key, op.params]));
      const notes = new Set(this.notes), done = [];
      for (const op of ops) {
        this.statements.push([op.key, op.params]);
        if (op.key === "flag_note/create") { if (notes.has(op.params[0])) throw Object.assign(new Error("duplicate key value violates unique constraint \"note_pkey\""), { code: "23505" }); notes.add(op.params[0]); }
        if (op.key === "framework/outbox_done") done.push(op.params[0]);
        if (op.key === "flag/raise") throw Object.assign(new Error("closed"), { code: "P0001" });
        // verb の CAS の負け(framework.require_rows(count(*),'conflict'))── r3 の P0-1
        if (op.key === "flag/conflict") throw Object.assign(new Error("conflict"), { code: "P0001" });
        if (op.key === "flag/down") throw Object.assign(new Error("db is down"), { code: "08006" });
      }
      this.notes = notes;
      for (const id of done) { const row = this.rows.get(id); if (row) row.done = true; }
      return ops.map(() => []);
    },
  };
  globalThis.c9db = db;
  class NoteCreated { constructor(...fields) { this.fields = fields; } }
  class Root { constructor(...values) { this.values = values; } }
  class Args { constructor(id, event) { this.id = id; this.event = event; } }
  // 受けの logic は Args の id で振る舞いを選ぶ:reject(断りの verb が auto_key の Entity を作る)・fail・raise(P0001)・down(DB)・ok
  const logic = (_actor, _root, args) => {
    switch (args.id) {
      case "reject": return step.reject(verb.staged((ctx) => ctx.stage("flag_note_create", { reason: "refused" })), "refused");
      // 断りの verb 自身の checks が RAISE(P0001)── r2 の P1-5
      case "reject_raise": return step.reject(verb.staged((ctx) => { ctx.pending.push({ key: "flag/raise", sql: "", params: [] }); return Promise.resolve(null); }), "refused");
      case "fail": return step.fail("not_allowed");
      // CAS の負け(本体の verb・断りの verb)── r3 の P0-1
      case "conflict": return step.apply(verb.staged((ctx) => { ctx.pending.push({ key: "flag/conflict", sql: "", params: [] }); return Promise.resolve(null); }), () => step.done(null));
      case "reject_conflict": return step.reject(verb.staged((ctx) => { ctx.pending.push({ key: "flag/conflict", sql: "", params: [] }); return Promise.resolve(null); }), "refused");
      case "raise": return step.apply(verb.staged((ctx) => { ctx.pending.push({ key: "flag/raise", sql: "", params: [] }); return Promise.resolve(null); }), () => step.done(null));
      case "down": return step.apply(verb.staged((ctx) => { ctx.pending.push({ key: "flag/down", sql: "", params: [] }); return Promise.resolve(null); }), () => step.done(null));
      default: return step.done(null);
    }
  };
  const record = { name: "flag", module: { Args, logic }, root: { Root } };
  // root の行が消えた受け(loadRoot の not_found)── r2 の P1-5
  const goneRecord = { name: "flag_gone", module: { Args, logic }, root: { Root } };
  const c = { parse: (_s, v) => v, text: (v) => v, encode: (v) => v, checked: (v) => v, time: { datetime: (v) => v } };
  const rt = runtime({
    actors: {}, manualVerbs: { names: new Set() }, connectors: {}, connectorNames: {}, folds: {}, enqueues: {}, boundaries: new Set(),
    relationDecoders: {}, phaseModules: {}, subjects: [], encoders: {}, carried: {}, SQL: {}, reads: {}, c,
    roots: { flag_gone: { sql: "flag_gone/root", params: [], values: [] } },
    verbs: { flag_note_create: { key: "flag_note/create", params: [["id"], ["f", "reason"]], created: ["note", "NoteCreated", ["id", "reason"], "note_id"] } },
    drafts: { note: { NoteCreated } },
  });
  const { sweep, consume } = outbox({ kinds: ["flag", "flag_gone"], ids: { flag: { id: "flag_id" }, flag_gone: { id: "flag_id" } }, consumers: {}, registry: { byName: { flag: record, flag_gone: goneRecord } }, codec: { parse: (_s, v) => v }, runtime: rt });
  const row = (id, kind = "flag") => db.rows.set(`row-${id}`, { id: `row-${id}`, kind, payload: { id }, done: false });
  const doneOf = (id) => db.rows.get(`row-${id}`)?.done === true;
  const keys = (name) => db.statements.filter(([key]) => key === name);
  const failed = () => lines("outbox.failed");

  // Queue(Workers の殻):message ごとに ack か retry
  const worker = handlers({ dispatch: null, database: () => db, observe: null, sweep, consume });
  const queue = async (ids) => {
    const result = {};
    await worker.queue({ messages: ids.map((id) => ({ body: { id: `row-${id}` }, ack() { result[id] = "ack"; }, retry() { result[id] = "retry"; } })) }, { DATABASE_URL: "x" }, { waitUntil() {} });
    return result;
  };
  for (const id of ["reject", "fail", "raise", "down", "ok"]) row(id);
  logs.length = 0;
  const first = await queue(["reject", "fail", "raise", "down", "ok"]);
  check("Queue(Workers):Fail・reject・P0001 で終わった受けは ack、DB の失敗は retry、成功は ack", JSON.stringify(first) === JSON.stringify({ reject: "ack", fail: "ack", raise: "ack", down: "retry", ok: "ack" }), first);
  check("Queue(Workers):業務の失敗の行は done、DB の失敗の行は done にならない", ["reject", "fail", "raise", "ok"].every(doneOf) && !doneOf("down"), [...db.rows.values()].map((r) => [r.id, r.done]));
  const rejectTx = db.txs.find((ops) => ops.some(([key]) => key === "flag_note/create"));
  check("reject:断りの verb と row-reject の outbox_done が同じ transaction に入る", rejectTx?.some(([key, params]) => key === "framework/outbox_done" && params[0] === "row-reject") === true, rejectTx);
  const f = failed();
  check("Queue:業務の失敗は {yumemi: outbox.failed, kind, id, reason, code} の 1 行ずつ(fail・P0001 の reason、P0001 は符号も)", f.length === 3 && f.every((l) => Object.keys(l).join() === "yumemi,kind,id,reason,code") && f.find((l) => l.id === "row-raise")?.reason === "P0001" && f.find((l) => l.id === "row-raise")?.code === "closed" && f.find((l) => l.id === "row-fail")?.reason === "fail" && f.find((l) => l.id === "row-reject")?.reason === "fail", f);
  // 2 回目:Queue の配り直しと毎時の sweep。done の行は来ないので、決まった seed の断りの行は主キーでぶつからない
  const sentIds = [];
  const t = target({ after: null, async secret() { return null; }, vars: () => undefined, outbox: { async send(message) { sentIds.push(message.id); } }, async limit() { return true; }, signal: null, app: null, assets: null }, {});
  const swept = await sweep(db, t);
  check("sweep:業務の失敗で done にした行は送り直さない(送るのは DB の失敗の行だけ)", swept === 1 && JSON.stringify(sentIds) === JSON.stringify(["row-down"]), sentIds);
  const creates = keys("flag_note/create").length;
  const again = await queue(["reject"]);
  check("reject:同じ message をもう 1 度受けても(Queue の配り直し)断りの verb は走らず ack ── 主キーでぶつからない", again.reject === "ack" && keys("flag_note/create").length === creates && db.notes.size === 1, { again, creates: keys("flag_note/create").length });
  // 歯の確かめ:行が done でなかったら(基点の形)、決まった seed の 2 回目は同じ主キーで 23505 → 503 → retry
  db.rows.get("row-reject").done = false;
  const undone = await queue(["reject"]);
  check("reject の歯:行を done でない形に戻すと、決まった seed の 2 回目は同じ主キーでぶつかり retry(基点の DLQ の道)", undone.reject === "retry" && keys("flag_note/create").length === creates + 1, undone);
  db.rows.get("row-reject").done = true;

  // r2(P1-5):root の行が消えた受けと、断りの verb 自身の P0001 は done と 1 行(前は 404・503 で retry → DLQ → sweep を繰り返した)
  row("gone", "flag_gone");
  row("reject_raise");
  logs.length = 0;
  const settledR2 = await queue(["gone", "reject_raise"]);
  const r2Lines = failed();
  check("Queue(P1-5):root の行が消えた受け(not_found)と断りの verb の P0001 は ack して done、1 行ずつ(reason not_found・P0001)", JSON.stringify(settledR2) === JSON.stringify({ gone: "ack", reject_raise: "ack" }) && doneOf("gone") && doneOf("reject_raise") && r2Lines.find((l) => l.id === "row-gone")?.reason === "not_found" && r2Lines.find((l) => l.id === "row-reject_raise")?.reason === "P0001" && r2Lines.find((l) => l.id === "row-reject_raise")?.code === "closed", { settledR2, r2Lines });

  // r3(P0-1):verb の CAS の負け(P0001 の conflict)は業務の失敗に数えず retry。行は done にせず、outbox.failed も出さない
  row("conflict");
  row("reject_conflict");
  logs.length = 0;
  const settledR3 = await queue(["conflict", "reject_conflict"]);
  check("Queue(P0-1 r3):CAS の負け(P0001 の conflict)は本体の verb でも断りの verb でも retry、行は done にならず outbox.failed も出ない", JSON.stringify(settledR3) === JSON.stringify({ conflict: "retry", reject_conflict: "retry" }) && !doneOf("conflict") && !doneOf("reject_conflict") && failed().length === 0, { settledR3, failed: failed() });
  const lc = lambdaApp({ dispatch: null, database: () => db, observe: null, sweep, consume, health: null, scheduled: null });
  const lct = target({ after() {}, async secret() { return null; }, vars: () => undefined, outbox: null, async limit() { return true; }, signal: null, app: null, assets: null }, {});
  const deliveredR3 = await lc.deliver(["conflict", "reject_conflict"].map((id) => ({ id: `m-${id}`, body: { id: `row-${id}` } })), lct);
  check("SQS(P0-1 r3):CAS の負けは retry に入り、行は done にならない", JSON.stringify(deliveredR3.retry) === JSON.stringify(["m-conflict", "m-reject_conflict"]) && !doneOf("conflict") && !doneOf("reject_conflict"), deliveredR3);
  db.rows.delete("row-conflict");
  db.rows.delete("row-reject_conflict");

  // Lambda の殻の deliver(SQS):業務の失敗は retry に入れない
  for (const id of ["fail", "raise", "down"]) db.rows.get(`row-${id}`).done = false;
  logs.length = 0;
  const app = lambdaApp({ dispatch: null, database: () => db, observe: null, sweep, consume, health: null, scheduled: null });
  const lt = target({ after() {}, async secret() { return null; }, vars: () => undefined, outbox: null, async limit() { return true; }, signal: null, app: null, assets: null }, {});
  const delivered = await app.deliver(["fail", "raise", "down"].map((id) => ({ id: `m-${id}`, body: { id: `row-${id}` } })), lt);
  check("SQS(Lambda):Fail・P0001 は retry に入れず done、DB の失敗だけ retry", JSON.stringify(delivered.retry) === JSON.stringify(["m-down"]) && doneOf("fail") && doneOf("raise") && !doneOf("down"), delivered);
  check("SQS(Lambda):業務の失敗の log は 1 件ごとに 1 行", failed().length === 2, failed());

  // cron の eachDue:業務の失敗の行を飛ばして残りを回す。DB の失敗は投げ直す
  const due = [{ id: "r1" }, { id: "r2" }, { id: "r3" }, { id: "r5" }, { id: "r4" }];
  const outcomes = { r1: () => { throw Object.assign(new Error("closed"), { code: "P0001" }); }, r2: () => new step.Fail("not_allowed"), r3: () => { throw Object.assign(new Error("conflict"), { status: 409 }); }, r5: () => { throw Object.assign(new Error("not_found"), { status: 404 }); }, r4: () => new step.Done(null) };
  const invoked = [];
  let swept2 = 0;
  const cronArgs = (rows, table) => ({
    record: { name: "flag_due", module: { Args: class { constructor(id) { this.id = id; } } } }, query: "flag/due", idKey: "flag_id", db, env: {}, at: "2026-11-12T16:00:00.000Z",
    run: async () => rows, invoke: async (state) => { invoked.push(state.args.id); return table[state.args.id](); }, sweep: async () => { swept2++; }, codec: { parse: (_s, v) => v },
  });
  logs.length = 0;
  const count = await eachDue(cronArgs(due, outcomes));
  check("cron:eachDue は P0001・Fail・conflict・root の行の消えた(not_found、r2)行を飛ばして残りの行を回す(5 行とも呼び、成功は 1)", count === 1 && invoked.join() === "r1,r2,r3,r5,r4" && swept2 === 1, { count, invoked });
  const cronLines = lines("cron.failed");
  check("cron:業務の失敗は {yumemi: cron.failed, job, reason, code} の 1 行ずつ(行の id は出さない)", cronLines.length === 3 && cronLines[0].reason === "P0001" && cronLines[0].code === "closed" && cronLines[1].reason === "fail" && cronLines[2].reason === "not_found" && cronLines.every((l) => Object.keys(l).join() === "yumemi,job,reason,code" && l.job === "flag_due"), cronLines);
  invoked.length = 0;
  const thrown = await eachDue(cronArgs(due, { ...outcomes, r2: () => { throw Object.assign(new Error("db is down"), { code: "08006" }); } })).then(() => null, (e) => e);
  check("cron:DB の失敗は今までどおり投げ直す(その後の行は走らない)", thrown?.code === "08006" && invoked.join() === "r1,r2", { invoked, thrown: thrown?.code });
}

console.error = error;
console.log = log;
process.stdout.write(out.join("\n") + "\n");
