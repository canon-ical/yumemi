// yumemi-016-b5(0.16.0)── 行ごとの時刻の起床 `Wake` と毎分の式。`yumemi_016_b5_test_ffi.mjs` が子の node で走らせ、1 行 1 件の
// ok / NG を出す。
//
// `gen/fixtures/lambda_target` の写しに `wakes`(`Wake(article_publish, due)`)と読みの SQL を足して生成し、Workers の殻
// (`shell.mjs`、偽の controller)と Lambda の殻(`shell.lambda.mjs`、偽の Scheduler の event)を、鍵の表を 1 つ持つ同じ偽の DB に
// 向けて毎分の式 `* * * * *` で起こす。仕事(`cron_runtime.mjs`)は生成の本物で、Service の invoke だけを偽にする。
//
// 1. 生成:毎分の式が両方の殻と targets.json に 1 つずつ出て、Wake の仕事は eachDue の `publishDue`
// 2. 両方の殻で同じ:Workers だけ・Lambda だけで起こすと、同じ行を同じ seed・同じ予定の時刻で回す
// 3. 1 回だけ:同じ予定の時刻の 2 回目の起床(指し先が違っても、同じでも)は仕事を走らせない。次の分は走る
// 4. 毎分の式は他の式の仕事を回さず、他の式の起床は Wake の仕事を回さない
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "b5-shell");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const load = (file) => import(pathToFileURL(path.join(gleamBuild, file)).href);

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers")
      return { url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {}", shortCircuit: true };
    const result = next(specifier, context);
    if (result.url.endsWith("/yumemi/server/driver.mjs")) {
      const fake = "export function database(env,observe){return {async query(){return [];},async transaction(ops){return ops.map(()=>[]);}};}";
      return { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true };
    }
    return result;
  },
});

const MINUTE = "* * * * *";
const DAILY = "0 16 * * *";

// ── 1. 生成 ──────────────────────────────────────────────────────────────────────
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const src = path.join(work, "src-app");
fs.cpSync(path.join(root, "gen/fixtures/lambda_target"), src, { recursive: true });
{
  const file = path.join(src, "src/server.gleam");
  fs.appendFileSync(file, '\npub const wakes: List(server.Wake) = [\n  server.Wake(service: "article_publish", query: "due"),\n]\n');
  fs.writeFileSync(path.join(src, "db/queries/article_publish/due.sql"), "SELECT id FROM app.article WHERE phase='scheduled' AND publish_at<=$1::timestamptz;\n");
}
const gen = await import(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href);
const made = gen.generate(src);
const files = made.isOk() ? made[0][0].toArray() : [];
const notes = made.isOk() ? made[0][1].toArray() : [];
const text = (p) => files.find((f) => f.path === p)?.text ?? "";
check("生成:wakes を足した lambda_target が殻・仕事・targets.json を書き、第 79・80 条の行を出さない", ["src/gen/shell.mjs", "src/gen/shell.lambda.mjs", "src/gen/cron_runtime.mjs", "src/gen/targets.json"].every((p) => text(p) !== "") && !notes.some((n) => /\(article 8[01]\)/.test(n.text)), made.isOk() ? notes.map((n) => n.text) : JSON.stringify(made[0]));
check("生成:仕事 publishDue は article_publish/due を eachDue で回す", text("src/gen/cron_runtime.mjs").includes("export async function publishDue(db,env,at=new Date().toISOString(),invokeImpl=invoke,sweepImpl=sweep,schedule=null) {\n return cron.eachDue({record:byName.article_publish,query:'article_publish/due',"));
check("生成:Workers の殻に毎分の式の分岐が 1 つ(publishDue だけ)", text("src/gen/shell.mjs").split(`controller.cron==='${MINUTE}'`).length === 2 && text("src/gen/shell.mjs").includes(`if(controller.cron==='${MINUTE}') execution.waitUntil(Promise.all([publishDue(db,t,at,undefined,undefined,controller.cron)]));`));
check("生成:Lambda の殻に毎分の式の分岐が 1 つ(publishDue だけ)と Scheduler の式", text("src/gen/shell.lambda.mjs").split(`cron==='${MINUTE}'`).length === 2 && text("src/gen/shell.lambda.mjs").includes(`if(cron==='${MINUTE}') work.push(publishDue(db,t,at,undefined,undefined,cron));`) && text("src/gen/shell.lambda.mjs").includes(`{workers:'${MINUTE}',scheduler:'cron(* * * * ? *)'}`));
{
  const crons = made.isOk() ? JSON.parse(text("src/gen/targets.json")).crons : [];
  const minute = crons.filter((c) => c.workers === MINUTE);
  check("生成:targets.json の crons に毎分の行が 1 つ(Workers の式・Scheduler の式・出どころ server.wakes)", minute.length === 1 && minute[0].scheduler === "cron(* * * * ? *)" && minute[0].source === "server.wakes" && minute[0].input?.cron === MINUTE && crons.length === 3, crons);
}

const appdir = path.join(work, "app");
const gendir = path.join(appdir, "gen");
fs.mkdirSync(path.join(gendir, "entry"), { recursive: true });
fs.symlinkSync(path.join(root, "build/dev/javascript/yumemi"), path.join(work, "yumemi"));
for (const name of ["shell.mjs", "shell.lambda.mjs", "build.mjs", "cron_runtime.mjs"]) fs.writeFileSync(path.join(gendir, name), text(`src/gen/${name}`));
fs.writeFileSync(path.join(gendir, "entry/http.mjs"), "export async function dispatch(){return new Response('{}');}\n");
fs.writeFileSync(path.join(gendir, "registry.mjs"), "class Args{constructor(id){this.id=id;}}\nexport const byName={article_list:{name:'article_list',module:{}},article_publish:{name:'article_publish',module:{Args}}};\n");
fs.writeFileSync(path.join(gendir, "codec.mjs"), "export const parse=(k,v)=>v;\n");
fs.writeFileSync(path.join(appdir, "hooks.mjs"), "export function listArgs(at,module,c){return {args:{at},report:'r'};}\n");
fs.writeFileSync(path.join(gendir, "queue_runtime.mjs"), "export async function sweep(){globalThis.b5.sweep+=1;return 0;}\nexport async function consume(){}\n");
// 鍵の表は (cron, 予定の時刻) の組。読み article_publish/due は予定の時刻を穴 $1 で受け、その時刻までの行を返す
fs.writeFileSync(path.join(gendir, "runtime.mjs"), `import { Done } from '../../yumemi/yumemi/step.mjs';
export async function run(db,name,params){const c=globalThis.b5;c.run.push([name,params]);
 if(name==='article_publish/due')return c.rows.filter(r=>Date.parse(r.at)<=Date.parse(params[0])&&!c.published.has(r.id)).map(r=>({id:r.id}));
 if(name==='framework/cron_lease_take'){const key=params[0]+'|'+Date.parse(params[1]);if(c.leases.has(key))return [];c.leases.add(key);return [{'?column?':1}];}
 return [];}
export async function invoke(state){const c=globalThis.b5;c.jobs.push({service:state.record.name,at:state.at,seed:state.seed,id:state.args?.id});if(state.args?.id)c.published.add(state.args.id);return new Done('ok');}
export async function issueSession(){} export async function resolveSession(){} export async function revokeParty(){}
`);

class FakeStream extends EventEmitter {
  constructor() { super(); this.chunks = []; }
  write(chunk) { this.chunks.push(Buffer.from(chunk)); return true; }
  end(chunk) { if (chunk !== undefined && chunk !== "") this.write(chunk); }
}
globalThis.awslambda = {
  HttpResponseStream: { from: (stream, meta) => ((stream.meta = meta), stream) },
  streamifyResponse: (fn) => async (event, context = {}) => {
    const stream = new FakeStream();
    let thrown = null;
    try { await fn(event, stream, context); } catch (error) { thrown = error; }
    return { thrown };
  },
};
Object.assign(process.env, { DATABASE_URL: "postgres://fake", AWS_ACCESS_KEY_ID: "ASIAEXAMPLE", AWS_SECRET_ACCESS_KEY: "aws-secret-example", AWS_SESSION_TOKEN: "token-example", AWS_REGION: "ap-northeast-1" });
globalThis.fetch = async () => new Response(JSON.stringify({ __type: "ResourceNotFoundException" }), { status: 400 });

// 行は予定の時刻(公開の時刻)を持つ。a・b は 03:00、c は 03:01
const ROWS = [{ id: "a", at: "2026-11-13T03:00:00.000Z" }, { id: "b", at: "2026-11-13T03:00:00.000Z" }, { id: "c", at: "2026-11-13T03:01:00.000Z" }];
const fresh = () => (globalThis.b5 = { run: [], jobs: [], sweep: 0, leases: new Set(), rows: ROWS, published: new Set() });
const keep = () => Object.assign(globalThis.b5, { run: [], jobs: [], sweep: 0 }); // 鍵の表と行は残す(同じ DB)
fresh();
const logs = [];
const log = console.log;
const error = console.error;
console.log = (line) => logs.push(String(line));
console.error = (line) => logs.push(String(line));

const workers = made.isOk() ? (await import(pathToFileURL(path.join(gendir, "shell.mjs")).href)).default : null;
const lambda = made.isOk() ? (await import(pathToFileURL(path.join(gendir, "shell.lambda.mjs")).href)).handler : null;

async function wakeWorkers(cron, at) {
  const waits = [];
  let thrown = null;
  try { await workers.scheduled({ cron, scheduledTime: Date.parse(at) }, { DATABASE_URL: "postgres://fake" }, { waitUntil: (p) => waits.push(p), passThroughOnException() {} }); }
  catch (e) { thrown = e; }
  await Promise.allSettled(waits);
  return thrown;
}
const wakeLambda = async (cron, at) => (await lambda({ yumemi: "cron", cron, at: at.replace(".000Z", "Z") })).thrown;
const jobs = () => globalThis.b5.jobs;
const ids = () => jobs().map((j) => j.id).join(",");
const skipped = () => logs.filter((line) => line.includes('"cron.skipped"')).map((line) => JSON.parse(line));
const dueQueries = () => globalThis.b5.run.filter(([name]) => name === "article_publish/due");

const T0 = "2026-11-13T03:00:00.000Z";
const T1 = "2026-11-13T03:01:00.000Z";

if (made.isOk()) {
  // ── 2. 両方の殻で同じ ──────────────────────────────────────────────────────────
  fresh(); logs.length = 0;
  const w = await wakeWorkers(MINUTE, T0);
  const byWorkers = jobs().map((j) => ({ ...j }));
  const workersDue = dueQueries().map(([, p]) => p);
  fresh(); logs.length = 0;
  const l = await wakeLambda(MINUTE, T0);
  const byLambda = jobs().map((j) => ({ ...j }));
  const lambdaDue = dueQueries().map(([, p]) => p);
  check("両方の殻:Workers だけ・Lambda だけで毎分の式を起こすと、予定の時刻までの行(a, b)を 1 回ずつ publish に渡す", w === null && l === null && byWorkers.map((j) => j.id).join() === "a,b" && byWorkers.every((j) => j.service === "article_publish" && j.at === T0), { byWorkers, byLambda });
  check("両方の殻:同じ起床なら行・予定の時刻・seed まで同じ(読みの穴 $1 も予定の時刻)", JSON.stringify(byWorkers) === JSON.stringify(byLambda) && JSON.stringify(workersDue) === JSON.stringify([[T0]]) && JSON.stringify(lambdaDue) === JSON.stringify([[T0]]), { byWorkers, byLambda, workersDue, lambdaDue });

  // ── 3. 1 回だけ ──────────────────────────────────────────────────────────────
  for (const [first, second, name] of [[wakeWorkers, wakeLambda, "Workers → Lambda"], [wakeLambda, wakeWorkers, "Lambda → Workers"], [wakeWorkers, wakeWorkers, "Workers → Workers"], [wakeLambda, wakeLambda, "Lambda → Lambda"]]) {
    fresh(); logs.length = 0;
    await first(MINUTE, T0);
    const firstIds = ids();
    keep();
    const thrown = await second(MINUTE, T0);
    const s = skipped();
    check(`1 回:${name} で同じ予定の時刻に 2 回起きると、2 回目は読みも仕事も走らせない(cron.skipped の 1 行)`, firstIds === "a,b" && jobs().length === 0 && dueQueries().length === 0 && thrown === null && s.length === 1 && s[0].cron === MINUTE && s[0].at === T0, { firstIds, second: globalThis.b5.run, s });
  }
  // 1 回目が仕事の途中で行を publish し終えていなくても、2 回目は鍵で止まる(行の状態に頼らない)
  fresh(); logs.length = 0;
  globalThis.b5.published = { has: () => false, add() {} };
  await wakeLambda(MINUTE, T0);
  const firstRun = ids();
  keep();
  await wakeWorkers(MINUTE, T0);
  check("1 回:行がまだ due のまま残っていても、同じ予定の時刻の 2 回目は鍵で止まる", firstRun === "a,b" && jobs().length === 0, { firstRun, second: ids() });
  // 次の分は別の鍵で走り、そこで due になった行(c)だけを拾う
  fresh(); logs.length = 0;
  await wakeWorkers(MINUTE, T0);
  keep();
  await wakeLambda(MINUTE, T0);
  keep();
  await wakeLambda(MINUTE, T1);
  const next = ids();
  keep();
  await wakeWorkers(MINUTE, T1);
  check("1 回:次の分(03:01)は別の鍵で走り、その分に due になった行 c だけを拾う。その分の 2 回目も走らない", next === "c" && jobs().length === 0 && skipped().length === 2, { next, skipped: skipped() });

  // ── 4. 式の分け ──────────────────────────────────────────────────────────────
  fresh(); logs.length = 0;
  await wakeWorkers(MINUTE, T0);
  check("式:毎分の起床は他の式の仕事(listArticle)を回さない", jobs().every((j) => j.service === "article_publish") && jobs().length === 2, jobs());
  fresh(); logs.length = 0;
  await wakeLambda(DAILY, "2026-11-13T16:00:00.000Z");
  check("式:0 16 * * * の起床は Wake の仕事を回さない(listArticle の 1 回だけ)", jobs().length === 1 && jobs()[0].service === "article_list" && dueQueries().length === 0, jobs());
}

console.log = log;
console.error = error;
fs.rmSync(work, { recursive: true, force: true });
console.log(out.join("\n"));
