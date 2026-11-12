// yumemi-016-c4b(0.16.0)── 生成の `shell.lambda.mjs` を node で import し、偽の Function URL・SQS・Scheduler の event を流す。
// `gen/fixtures/lambda_target`(article の back に指し先 [Workers, Lambda] と cron の式 2 つ)を生成器(compile 済みの
// `build/dev/javascript/yumemi/yumemi/gen.mjs`)で生成し、殻と版の印だけを、Gleam の build の形の木(`<work>/app/gen/`、
// `<work>/yumemi` は yumemi の build への symlink)に置く。殻が import する app の生成物(dispatch・run・cron の仕事・
// sweep・consume)は偽の module を置き、DB(`driver.mjs`)は偽に差す。偽の `awslambda` は PoC P4 の実機の振る舞い
// (chunk を 1 つも書かなければ status と header を捨てる・投げは成功に化ける)を真似る。1 行 1 件の ok / NG。
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "c4b-shell");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

// ── 生成と木 ───────────────────────────────────────────────────────────────────
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const app = path.join(work, "src-app");
fs.cpSync(path.join(root, "gen/fixtures/lambda_target"), app, { recursive: true });
const gen = await import(pathToFileURL(path.join(root, "build/dev/javascript/yumemi/yumemi/gen.mjs")).href);
const made = gen.generate(app);
const files = made.isOk() ? made[0][0].toArray() : [];
const text = (p) => files.find((f) => f.path === p)?.text;
check("generate:lambda_target が shell.lambda.mjs・targets.json・build.mjs を書く", Boolean(text("src/gen/shell.lambda.mjs") && text("src/gen/targets.json") && text("src/gen/build.mjs")), made.isOk() ? files.map((f) => f.path).filter((p) => p.startsWith("src/gen/") && !p.includes("/", 8)) : JSON.stringify(made[0]));
const targets = JSON.parse(text("src/gen/targets.json") ?? "{}");

const gendir = path.join(work, "app", "gen");
fs.mkdirSync(path.join(gendir, "entry"), { recursive: true });
fs.symlinkSync(path.join(root, "build/dev/javascript/yumemi"), path.join(work, "yumemi"));
fs.writeFileSync(path.join(gendir, "shell.lambda.mjs"), text("src/gen/shell.lambda.mjs") ?? "");
fs.writeFileSync(path.join(gendir, "build.mjs"), text("src/gen/build.mjs") ?? "");
// 偽の app の生成物。呼ばれたものを globalThis.c4b に溜める
fs.writeFileSync(path.join(gendir, "entry/http.mjs"), `export async function dispatch(s){const c=globalThis.c4b;c.dispatch.push({url:s.request.url,method:s.request.method,target:s.target,env:s.env});
 if(s.request.method==='POST'){await s.db.query("INSERT INTO framework.outbox (id) VALUES ($1)",['row-1'],'outbox');return new Response(null,{status:202});}
 if(new URL(s.request.url).pathname==='/api/redirect') return new Response(null,{status:302,headers:{location:'/api/next'}});
 return new Response('{"ok":true}',{status:200,headers:{'content-type':'application/json'}});}\n`);
// 起床の鍵(yumemi-016-c5)は毎回取れる(1 回だけ走らせる振る舞いは yumemi_016_c5_check.mjs が見る)
// AppSystem の HTTP の口(yumemi-016-c9)が session の口も import する
fs.writeFileSync(path.join(gendir, "runtime.mjs"), `export async function run(db,name,params){globalThis.c4b.run.push(name);return name==='framework/cron_lease_take'?[{'?column?':1}]:[];}\nexport async function issueSession(){}\nexport async function resolveSession(){}\nexport async function revokeParty(){}\n`);
fs.writeFileSync(path.join(gendir, "cron_runtime.mjs"), `export async function listArticle(db,t){const c=globalThis.c4b;c.jobs.push({job:'listArticle',t});if(c.jobThrows)throw new Error('job failed with a value 9876');}\n`);
fs.writeFileSync(path.join(gendir, "queue_runtime.mjs"), `export async function sweep(db,t){globalThis.c4b.sweep.push(t);return 0;}
export async function consume(body,db,t){globalThis.c4b.consume.push(body.id);if(body.id==='bad')throw new Error('consume failed');}\n`);

registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context);
    if (result.url.endsWith("/yumemi/server/driver.mjs")) {
      const fake = "export function database(env,observe){const c=globalThis.c4b;c.database.push(env);return {async query(text,params,key){c.queries.push(key??text);return [];},async transaction(ops){return ops.map(()=>[]);}};}";
      return { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true };
    }
    return result;
  },
});

// ── 偽の awslambda(yumemi_016_c4b_lambda_check.mjs と同じ真似)─────────────────────────────
class FakeStream extends EventEmitter {
  constructor() {
    super();
    this.chunks = [];
  }
  write(chunk) {
    this.chunks.push(Buffer.from(chunk));
    return true;
  }
  end(chunk) {
    if (chunk !== undefined && chunk !== "") this.write(chunk);
  }
}
globalThis.awslambda = {
  HttpResponseStream: { from: (stream, meta) => ((stream.meta = meta), stream) },
  streamifyResponse: (fn) => async (event, context = {}) => {
    const stream = new FakeStream();
    let thrown = null;
    try {
      await fn(event, stream, context);
    } catch (error) {
      thrown = error;
    }
    const body = Buffer.concat(stream.chunks);
    const http = stream.meta ? (stream.chunks.length ? { status: stream.meta.statusCode, headers: stream.meta.headers, body: body.toString() } : { status: 200, headers: {}, body: "" }) : null;
    return { thrown, payload: body.toString(), http };
  },
};
const SECRET = "origin-secret-for-the-shell";
Object.assign(process.env, { PUBLIC_HOST: "www.example.com", ADMIN_HOST: "admin.example.com", DATABASE_URL: "postgres://fake", AWS_ACCESS_KEY_ID: "ASIAEXAMPLE", AWS_SECRET_ACCESS_KEY: "aws-secret-example", AWS_SESSION_TOKEN: "token-example", AWS_REGION: "ap-northeast-1" });
// 偽の Secrets Manager:殻は targets.json の秘密(YUMEMI_ORIGIN_SECRET)を GetSecretValue で読む。env の字には置かない
const secretReads = [];
globalThis.fetch = async (url, init) => {
  const target = init?.headers?.["x-amz-target"];
  const body = JSON.parse(init?.body ?? "{}");
  if (target === "secretsmanager.GetSecretValue") {
    secretReads.push(body.SecretId);
    if (body.SecretId === "YUMEMI_ORIGIN_SECRET") return new Response(JSON.stringify({ SecretString: SECRET }), { status: 200, headers: { "content-type": "application/x-amz-json-1.1" } });
    return new Response(JSON.stringify({ __type: "ResourceNotFoundException" }), { status: 400, headers: { "content-type": "application/x-amz-json-1.1" } });
  }
  return new Response("{}", { status: 500 });
};
const reset = () => (globalThis.c4b = { dispatch: [], run: [], jobs: [], sweep: [], consume: [], database: [], queries: [], jobThrows: false });
reset();
const logs = [];
const error = console.error;

console.error = (line) => { logs.push(String(line)); if (process.env.C4B_DEBUG) error(line); };
const shell = await import(pathToFileURL(path.join(gendir, "shell.lambda.mjs")).href);
check("export:shell.lambda.mjs の export は handler の 1 本", JSON.stringify(Object.keys(shell)) === JSON.stringify(["handler"]) && typeof shell.handler === "function", Object.keys(shell));

const httpEvent = (method, rawPath, over = {}) => ({
  version: "2.0",
  rawPath,
  rawQueryString: "",
  headers: { host: "x.lambda-url.ap-northeast-1.on.aws", "x-forwarded-host": "www.example.com", "x-yumemi-origin-secret": SECRET },
  requestContext: { http: { method, path: rawPath } },
  isBase64Encoded: false,
  ...over,
});

// ── Function URL ─────────────────────────────────────────────────────────────
{
  const r = await shell.handler(httpEvent("GET", "/api/notes"));
  const seen = globalThis.c4b.dispatch[0];
  check("Function URL:GET が dispatch に届く(元の host の URL、Lambda の Target、env は字の写し)", r.http?.status === 200 && seen?.url === "https://www.example.com/api/notes" && typeof seen.target?.after === "function" && seen.env?.PUBLIC_HOST === "www.example.com" && Object.isFrozen(seen.env), { status: r.http?.status, url: seen?.url });
  check("秘密:origin の秘密は Secrets Manager から読む(targets.json の env の秘密)", JSON.stringify(secretReads) === JSON.stringify(["YUMEMI_ORIGIN_SECRET"]), secretReads);
  reset();
  const p = await shell.handler(httpEvent("POST", "/api/notes", { body: "{}" }));
  check("Function URL:202 の書きの後に sweep を after で回す(Lambda の Target を渡す)", p.http?.status === 202 && globalThis.c4b.sweep.length === 1 && typeof globalThis.c4b.sweep[0]?.after === "function", { status: p.http?.status, sweeps: globalThis.c4b.sweep.length });
  const redirect = await shell.handler(httpEvent("GET", "/api/redirect"));
  check("Function URL:本文の無い 302 が location ごと届く", redirect.http?.status === 302 && redirect.http.headers.location === "/api/next", redirect.http);
  const forged = await shell.handler(httpEvent("GET", "/api/notes", { headers: { "x-forwarded-host": "admin.example.com", "x-yumemi-origin-secret": "wrong" } }));
  check("Function URL:秘密が合わない要求は app に届かず 403", forged.http?.status === 403 && globalThis.c4b.dispatch.length === 2, forged.http);
  reset();
  const health = await shell.handler(httpEvent("GET", "/api/admin/_yumemi/health"));
  const body = JSON.parse(health.http?.body || "{}");
  check("health:Lambda の殻の <prefix>/_yumemi/health は target lambda と、targets.json と同じ input を返す(dispatch の前に答える)", health.http?.status === 200 && body.target === "lambda" && body.yumemi === "0.16.0" && body.input === targets.input && body.db === "ok" && globalThis.c4b.dispatch.length === 0, body);
}

// ── SQS ────────────────────────────────────────────────────────────────────
{
  reset();
  const rec = (messageId, id) => ({ messageId, body: JSON.stringify({ id }), eventSource: "aws:sqs" });
  const r = await shell.handler({ Records: [rec("m1", "row-1"), rec("m2", "bad"), rec("m3", "row-3")] });
  check("SQS:行ごとに consume し、投げた行だけを batchItemFailures に返す", JSON.stringify(globalThis.c4b.consume) === JSON.stringify(["row-1", "bad", "row-3"]) && r.payload === JSON.stringify({ batchItemFailures: [{ itemIdentifier: "m2" }] }), { consume: globalThis.c4b.consume, payload: r.payload });
}

// ── Scheduler ─────────────────────────────────────────────────────────────
{
  reset();
  const cron = (expr) => ({ yumemi: "cron", cron: expr, at: "2026-11-12T16:00:00Z" });
  await shell.handler(cron("0 16 * * *"));
  const first = globalThis.c4b;
  check("Scheduler:0 16 * * * は listArticle(db, Lambda の Target)と冪等キーの掃除を走らせ、sweep は回さない", first.jobs.length === 1 && typeof first.jobs[0].t?.after === "function" && first.run.includes("framework/idempotency_sweep") && first.sweep.length === 0, { jobs: first.jobs.length, run: first.run, sweep: first.sweep.length });
  reset();
  await shell.handler(cron("*/15 * * * MON-FRI"));
  check("Scheduler:*/15 * * * MON-FRI も listArticle を走らせる", globalThis.c4b.jobs.length === 1);
  reset();
  logs.length = 0;
  await shell.handler(cron("0 1 * * *"));
  check("Scheduler:targets.json の crons に無い式は走らせず log の 1 行", globalThis.c4b.jobs.length === 0 && globalThis.c4b.sweep.length === 0 && logs.length === 1 && JSON.parse(logs[0]).reason === "unknown_cron" && JSON.parse(logs[0]).input === targets.input, { logs });
  reset();
  logs.length = 0;
  globalThis.c4b.jobThrows = true;
  const r = await shell.handler(cron("0 16 * * *"));
  check("Scheduler:仕事が投げても成功に化かさず、値を含まない log の 1 行にして正常に返す", r.thrown === null && logs.length === 1 && JSON.parse(logs[0]).entry === "cron" && !logs[0].includes("9876"), { thrown: r.thrown?.message, logs });
  reset();
  logs.length = 0;
  const u = await shell.handler({ "detail-type": "Scheduled Event" });
  check("知らない event:投げずに log の 1 行", u.thrown === null && logs.length === 1 && JSON.parse(logs[0]).entry === "unknown", logs);
}

// ── 殻の表と targets.json が揃う ────────────────────────────────────────────────
{
  const shellText = text("src/gen/shell.lambda.mjs") ?? "";
  const crons = targets.crons?.map((c) => `{workers:'${c.workers}',scheduler:'${c.scheduler}'}`).join(",");
  const secrets = (targets.env ?? []).filter((e) => e.kind === "secret").map((e) => `'${e.name}'`).join(", ");
  check("殻の crons と secrets は targets.json の crons と env の秘密と同じ", shellText.includes(`const crons=[${crons}];`) && shellText.includes(`const secrets=[${secrets}];`), { crons, secrets });
}

console.error = error;
console.log(out.join("\n"));
process.exit(0);
