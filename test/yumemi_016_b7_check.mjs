// yumemi-016-b7(0.16.0)── 入口の前段(`before`)と、殻の export を指し先ごとに。`yumemi_016_b7_test_ffi.mjs` が子の node で走らせ、
// 1 行 1 件の ok / NG を出す。
//
// 1. 生成:`gen/fixtures/lambda_target` の写しに ★ `src/front.mjs`(前段 3 つ)・`hooks` の 3 行・`before`・B10 の入口・
//    gear `eg` の DO(0.18.0、gear の `gleam.toml` の `[yumemi.targets.workers]` の `durable_objects`)を足して生成する
// 2. Workers の殻(偽の `cloudflare:workers` と driver、framework は本物):前段の順、Request の差し替えが dispatch に届く、Response で
//    閉じれば後の前段と dispatch を呼ばない、`x` は after・secret・vars だけ(after は waitUntil へ)、Request でも Response でもない
//    返りは投げて dispatch を呼ばない、health と system の口は前段を通らない。export は default・AppSystem・YumemiLive・DO・入口
// 3. Lambda の殻:同じ前段が同じ順で効く(Function URL の event)。after は応答の後に待たれる。export は handler だけ(DO・
//    YumemiLive・WorkerEntrypoint は出ない、`cloudflare:workers` を import しない)
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "b7-shell");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

// Workers の部品を import した module を数える(Lambda の殻が `cloudflare:workers` を引かないことを見る)
const cloudflareFrom = [];
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers") {
      cloudflareFrom.push(context.parentURL ?? "");
      return { url: "data:text/javascript,export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env;}} export class WorkerEntrypoint {constructor(ctx,env){this.ctx=ctx;this.env=env;}}", shortCircuit: true };
    }
    const result = next(specifier, context);
    if (result.url.endsWith("/yumemi/server/driver.mjs")) {
      const fake = "export function database(env,observe){return {async query(){return [];},async transaction(ops){return ops.map(()=>[]);}};}";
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

// ── 1. 生成 ─────────────────────────────────────────────────────────────────────
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const src = path.join(work, "src-app");
fs.cpSync(path.join(root, "gen/fixtures/lambda_target"), src, { recursive: true });
// ★ の前段。どれも呼ばれた順を globalThis.b7.calls に積む
const front = `// ★ 入口の前段(yumemi-016-b7 の check)
export async function stampFirst(request, x) {
  globalThis.b7.calls.push("stamp_first");
  globalThis.b7.x = Object.keys(x).sort();
  globalThis.b7.secret = await x.secret("FRONT_SECRET");
  globalThis.b7.vars = x.vars("FRONT_MODE");
  x.after(Promise.resolve("later"));
  const headers = new Headers(request.headers);
  headers.set("x-order", "first");
  return new Request(request, { headers });
}
export async function gate(request) {
  globalThis.b7.calls.push("gate");
  const url = new URL(request.url);
  if (url.pathname.endsWith("/blocked")) return new Response("blocked", { status: 403, headers: { "x-gate": "1" } });
  if (url.pathname.endsWith("/broken")) return undefined;
  return request;
}
const third = async (request) => {
  globalThis.b7.calls.push("stamp_second");
  const headers = new Headers(request.headers);
  headers.set("x-order", headers.get("x-order") + ",second");
  return new Request(request, { headers });
};
export { third as stampSecond };
`;
fs.writeFileSync(path.join(src, "src/front.mjs"), front);
fs.writeFileSync(path.join(src, "src/service/article_digest.gleam"), `import yumemi/effect.{type Effect, Read}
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
const serverPath = path.join(src, "src/server.gleam");
const serverText = fs.readFileSync(serverPath, "utf8");
fs.writeFileSync(serverPath, serverText.replace(
  `  Hook(name: "list_args", module: "hooks"),\n`,
  `  Hook(name: "list_args", module: "hooks"),\n  Hook(name: "stamp_first", module: "front"),\n  Hook(name: "gate", module: "front"),\n  Hook(name: "stamp_second", module: "front"),\n`,
) + `
pub const before: List(server.Before) = [
  server.Before(hook: "stamp_first"),
  server.Before(hook: "gate"),
  server.Before(hook: "stamp_second"),
]

pub const systems: List(server.System) = [
  server.System(name: "crm_read", methods: [
    server.SystemMethod(name: "digest", service: "article_digest", fields: ["title"]),
  ]),
]
`);
// gear `eg`(Workers の module に DO の adapter、Lambda の module は空)を lock で足す(source は pkgs/eg)。殻は gear の
// build の '../../eg/<道>.mjs' を引くので、下の木で build の形(work/eg/<道>.mjs)に写す
const gearDir = path.join(work, "pkgs", "eg");
fs.mkdirSync(path.join(gearDir, "src"), { recursive: true });
fs.writeFileSync(path.join(gearDir, "gleam.toml"), `name = "eg"
version = "0.1.0"
target = "javascript"

[yumemi]
gear = true

[yumemi.targets.workers]
module = "egress_do"
durable_objects = [
  { class = "EgressDo", adapter = "EgressAdapter", methods = ["get"] },
]

[yumemi.targets.lambda]
module = "egress_direct"
`);
fs.writeFileSync(path.join(gearDir, "src/egress_do.mjs"), "export class EgressAdapter { constructor(ctx,env){this.env=env;} get(){return 'egress';} }\n");
fs.writeFileSync(path.join(gearDir, "src/egress_direct.mjs"), "export const direct = 1;\n");
const manifestPath = path.join(src, "manifest.toml");
fs.writeFileSync(manifestPath, fs.readFileSync(manifestPath, "utf8").replace("packages = [\n", `packages = [\n  { name = "eg", version = "0.1.0", build_tools = ["gleam"], requirements = [], source = "local", path = "../pkgs/eg" },\n`));
const gen = await import(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href);
const made = gen.generate(src);
const files = made.isOk() ? made[0][0].toArray() : [];
const notes = made.isOk() ? made[0][1].toArray() : [];
const text = (p) => files.find((f) => f.path === p)?.text ?? "";
check("generate:前段・入口・DO を足した写しが止まらず shell.mjs・shell.lambda.mjs を書く", made.isOk() && notes.every((n) => !/\(article 7[45]\)|B7/.test(JSON.stringify(n))) && text("src/gen/shell.mjs") !== "" && text("src/gen/shell.lambda.mjs") !== "", made.isOk() ? notes.map((n) => JSON.stringify(n)) : JSON.stringify(made[0]).slice(0, 500));

// ── 木 ─────────────────────────────────────────────────────────────────────────
const appdir = path.join(work, "app");
const gendir = path.join(appdir, "gen");
fs.mkdirSync(path.join(gendir, "entry"), { recursive: true });
fs.symlinkSync(path.join(root, "build/dev/javascript/yumemi"), path.join(work, "yumemi"));
for (const name of ["shell.mjs", "shell.lambda.mjs", "build.mjs"]) fs.writeFileSync(path.join(gendir, name), text(`src/gen/${name}`));
fs.writeFileSync(path.join(appdir, "front.mjs"), front);
fs.cpSync(path.join(gearDir, "src"), path.join(work, "eg"), { recursive: true });
// 偽の app の生成物。dispatch は受けた Request を積む
fs.writeFileSync(path.join(gendir, "entry/http.mjs"), "export async function dispatch(s){globalThis.b7.dispatched.push({url:s.request.url,order:s.request.headers.get('x-order')});return new Response('dispatched');}\n");
fs.writeFileSync(path.join(gendir, "cron_runtime.mjs"), "export async function listArticle(){}\n");
fs.writeFileSync(path.join(gendir, "queue_runtime.mjs"), "export async function sweep(){return 0;}\nexport async function consume(){}\n");
fs.writeFileSync(path.join(gendir, "registry.mjs"), "export const byName={};\n");
fs.writeFileSync(path.join(gendir, "codec.mjs"), "export const tag=v=>v?.tag??null;\n");
fs.writeFileSync(path.join(gendir, "http_runtime.mjs"), "export async function decode(s){return {isOk:()=>true,0:s};}\nexport const apiEncode=(name,value)=>value;\nexport const logicFailureStatus=()=>422;\n");
fs.writeFileSync(path.join(gendir, "runtime.mjs"), `import * as step from '../../yumemi/yumemi/step.mjs';
export { step };
export async function run(){return [];}
export async function invoke(){return new step.Done({title:'t'});}
export async function issueSession(){return null;}
export async function resolveSession(){return null;}
export async function revokeParty(){return 0;}
`);
const fresh = () => (globalThis.b7 = { calls: [], dispatched: [] });

// ── 2. Workers の殻 ──────────────────────────────────────────────────────────────
const shell = await import(pathToFileURL(path.join(gendir, "shell.mjs")).href);
const workersFrom = cloudflareFrom.length;
{
  const env = { DATABASE_URL: "postgres://fake", FRONT_SECRET: "s3cret", FRONT_MODE: "strict" };
  const waited = [];
  const execution = { waitUntil(work) { waited.push(work); } };
  fresh();
  const ok = await shell.default.fetch(new Request("https://api.example.com/api/articles"), env, execution);
  check("Workers:前段は宣言の順(stamp_first → gate → stamp_second)に 1 回ずつ呼ばれ、dispatch は 1 回", globalThis.b7.calls.join() === "stamp_first,gate,stamp_second" && globalThis.b7.dispatched.length === 1 && (await ok.text()) === "dispatched", globalThis.b7);
  check("Workers:前段が替えた Request(x-order: first,second)が dispatch に届く", globalThis.b7.dispatched[0]?.order === "first,second", globalThis.b7.dispatched);
  check("Workers:x は after・secret・vars だけ(secret は env の秘密、vars は env の字)", JSON.stringify(globalThis.b7.x) === JSON.stringify(["after", "secret", "vars"]) && globalThis.b7.secret === "s3cret" && globalThis.b7.vars === "strict", globalThis.b7);
  check("Workers:x.after の仕事は execution.waitUntil に渡る", waited.length >= 1 && (await waited[0]) === "later", waited.length);
  fresh();
  const blocked = await shell.default.fetch(new Request("https://api.example.com/api/blocked"), env, execution);
  check("Workers:前段が Response を返せばそこで閉じる(403 と本文と header はそのまま、後の前段と dispatch は呼ばない)", blocked.status === 403 && (await blocked.text()) === "blocked" && blocked.headers.get("x-gate") === "1" && globalThis.b7.calls.join() === "stamp_first,gate" && globalThis.b7.dispatched.length === 0, globalThis.b7);
  fresh();
  const broken = await shell.default.fetch(new Request("https://api.example.com/api/broken"), env, execution).then(() => null, (e) => e);
  check("Workers:Request でも Response でもない返りは投げ(前段の名を言う)、dispatch は呼ばない", broken instanceof TypeError && broken.message.includes("gate") && globalThis.b7.dispatched.length === 0, broken?.message);
  fresh();
  const health = await shell.default.fetch(new Request("https://api.example.com/api/_yumemi/health"), env, execution);
  check("Workers:health の口は前段を通らない", health.status === 200 && globalThis.b7.calls.length === 0, { status: health.status, calls: globalThis.b7.calls });
  fresh();
  const sys = await shell.default.fetch(new Request("https://api.example.com/api/_yumemi/system/crm_read/digest", { method: "POST", body: "[]" }), env, execution);
  check("Workers:system の口(署名の無い要求は 401)も前段を通らない", sys.status === 401 && globalThis.b7.calls.length === 0, { status: sys.status, calls: globalThis.b7.calls });
  const names = Object.keys(shell).sort();
  check("Workers の殻の export は default・AppSystem・YumemiLive・DO(EgressDo)・入口(CrmRead)", JSON.stringify(names) === JSON.stringify(["AppSystem", "CrmRead", "EgressDo", "YumemiLive", "default"]), names);
  check("Workers:DO の export は gear の adapter の口を出す", (await new shell.EgressDo({}, env).get()) === "egress");
}

// ── 3. Lambda の殻 ──────────────────────────────────────────────────────────────
const ORIGIN = "o".repeat(32);
const secretValues = { YUMEMI_ORIGIN_SECRET: ORIGIN, FRONT_SECRET: "s3cret" };
Object.assign(process.env, { DATABASE_URL: "postgres://fake", FRONT_MODE: "strict", AWS_ACCESS_KEY_ID: "ASIAEXAMPLE", AWS_SECRET_ACCESS_KEY: "aws-secret-example", AWS_SESSION_TOKEN: "token-example", AWS_REGION: "ap-northeast-1" });
globalThis.fetch = async (url, init) => {
  const id = JSON.parse(init?.body ?? "{}").SecretId;
  if (typeof id === "string" && Object.hasOwn(secretValues, id)) return new Response(JSON.stringify({ SecretString: secretValues[id], Name: id }), { status: 200 });
  return new Response(JSON.stringify({ __type: "ResourceNotFoundException" }), { status: 400 });
};
const lambdaShell = await import(pathToFileURL(path.join(gendir, "shell.lambda.mjs")).href);
const handler = lambdaShell.handler;
const event = (rawPath, method = "GET") => ({
  version: "2.0", rawPath, rawQueryString: "", requestContext: { http: { method, path: rawPath } },
  headers: { "x-yumemi-origin-secret": ORIGIN, "x-forwarded-host": "api.example.com" },
  isBase64Encoded: false,
});
{
  fresh();
  const ok = await handler(event("/api/articles"));
  check("Lambda:前段は同じ順(stamp_first → gate → stamp_second)に 1 回ずつ、dispatch は 1 回で替えた Request(first,second)が届く", ok.statusCode === 200 && ok.body === "dispatched" && globalThis.b7.calls.join() === "stamp_first,gate,stamp_second" && globalThis.b7.dispatched.length === 1 && globalThis.b7.dispatched[0].order === "first,second", { ok, b7: globalThis.b7 });
  check("Lambda:x は after・secret・vars だけ(secret は Secrets Manager の値でなく表に無い名は process.env、vars は process.env の字)", JSON.stringify(globalThis.b7.x) === JSON.stringify(["after", "secret", "vars"]) && globalThis.b7.vars === "strict", globalThis.b7);
  fresh();
  const blocked = await handler(event("/api/blocked"));
  check("Lambda:前段が Response を返せばそこで閉じる(403・本文・header、後の前段と dispatch は呼ばない)", blocked.statusCode === 403 && blocked.body === "blocked" && blocked.headers["x-gate"] === "1" && globalThis.b7.calls.join() === "stamp_first,gate" && globalThis.b7.dispatched.length === 0, { blocked, b7: globalThis.b7 });
  fresh();
  const broken = await handler(event("/api/broken")).then((r) => r, (e) => e);
  // 素の handler(test の node)は投げる。streamify の殻はその投げを 500 と lambda.failed の 1 行にする(`target/lambda.mjs` の頭の注、C4b の test)
  check("Lambda:Request でも Response でもない返りは投げ(前段の名を言う)、dispatch を呼ばない", broken instanceof TypeError && broken.message.includes("gate") && globalThis.b7.dispatched.length === 0, broken?.statusCode ?? broken?.message);
  fresh();
  const health = await handler(event("/api/_yumemi/health"));
  check("Lambda:health の口は前段を通らない", health.statusCode === 200 && globalThis.b7.calls.length === 0, { status: health.statusCode, calls: globalThis.b7.calls });
  const names = Object.keys(lambdaShell).sort();
  check("Lambda の殻の export は handler だけ(DO・YumemiLive・AppSystem の class・入口の WorkerEntrypoint は出ない)", JSON.stringify(names) === JSON.stringify(["handler"]), names);
  check("Lambda の殻は cloudflare:workers を引かない(import の数が Workers の殻を読んだ後から増えない)", cloudflareFrom.length === workersFrom && workersFrom >= 1, { workersFrom, after: cloudflareFrom.length });
  const lambdaText = text("src/gen/shell.lambda.mjs");
  check("Lambda の殻の字に DO の adapter・worker.mjs の import が無い", !lambdaText.includes("EgressAdapter") && !lambdaText.includes("worker.mjs") && !lambdaText.includes("durableObject"));
}

console.error = error;
console.log = log;
process.stdout.write(out.join("\n") + "\n");
