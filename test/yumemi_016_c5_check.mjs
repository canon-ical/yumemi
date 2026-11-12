// yumemi-016-c5(0.16.0)── cron を 1 回だけ走らせる鍵(`framework/cron_lease`)と予定の時刻の `at`、outbox と cron の決まった seed。
// `yumemi_016_c5_test_ffi.mjs` が子の node で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. 両方の殻:`gen/fixtures/lambda_target` を生成し、Workers の殻(`shell.mjs`、偽の controller)と Lambda の殻(`shell.lambda.mjs`、
//    偽の Scheduler の event)を同じ偽の DB(鍵の表を 1 つ持つ)に向けて、同じ (cron, at) を 2 回起こす。仕事は 1 回だけ
// 2. `at` は予定の時刻:仕事・冪等キーの掃除・鍵の掃除まで同じ字(Workers の ms の数と Scheduler の秒までの字が揃う)
// 3. 鍵の取りが DB の失敗で落ちたら、その起床の仕事は走らせない(Workers は scheduled が投げ、Lambda は log の 1 行)
// 4. seed:生成の `cron_runtime.mjs` を本物で置き、同じ起床なら指し先が違っても同じ seed、起床が違えば別の seed。
//    `eachDue` は行ごとに別で、やり直しでも同じ。outbox の受けは行の id から(やり直しで `new_<entity>()` の id が同じ)
// 5. r2:宣言した app の生成の仕事は、基点と同じ位置引数(`releaseDue(db,env,at,invoke,sweep)`・`listArticle(db,env,at,invoke)`)で
//    呼んで通る(式は最後の引数)。予定の時刻は分に切り捨て、両方の殻の時刻が秒・ms でずれても同じ鍵・seed・`state.at`
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "c5-shell");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const load = (file) => import(pathToFileURL(path.join(gleamBuild, file)).href);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

// ── 生成と木 ───────────────────────────────────────────────────────────────────
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const src = path.join(work, "src-app");
fs.cpSync(path.join(root, "gen/fixtures/lambda_target"), src, { recursive: true });
// eachDue の仕事も 1 つ足す(`publishDue`、式 0 16 * * *)。生成の引数の並びを位置で呼ぶ test(5)が使う
{
  const file = path.join(src, "src/server.gleam");
  const from = '  server.Cron(schedule: "0 16 * * *", jobs: [\n    server.Hooked(service: "article_list", hook: "list_args"),\n';
  const before = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, before.replace(from, `${from}    server.EachDue(service: "article_publish", query: "due"),\n`));
  check("generate:写しの 0 16 * * * に EachDue(article_publish, due) を足す", fs.readFileSync(file, "utf8") !== before);
}
const gen = await import(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href);
const made = gen.generate(src);
const files = made.isOk() ? made[0][0].toArray() : [];
const text = (p) => files.find((f) => f.path === p)?.text ?? "";
check("generate:lambda_target が shell.mjs・shell.lambda.mjs・cron_runtime.mjs・cron_lease.sql を書く", ["src/gen/shell.mjs", "src/gen/shell.lambda.mjs", "src/gen/cron_runtime.mjs", "db/framework/cron_lease.sql"].every((p) => text(p) !== ""), made.isOk() ? "" : JSON.stringify(made[0]));

const appdir = path.join(work, "app");
const gendir = path.join(appdir, "gen");
fs.mkdirSync(path.join(gendir, "entry"), { recursive: true });
fs.symlinkSync(path.join(root, "build/dev/javascript/yumemi"), path.join(work, "yumemi"));
for (const name of ["shell.mjs", "shell.lambda.mjs", "build.mjs", "cron_runtime.mjs"]) fs.writeFileSync(path.join(gendir, name), text(`src/gen/${name}`));
// 偽の app の生成物。cron の仕事(`cron_runtime.mjs`)は本物で、Service の invoke・registry・codec・hook を偽にする
fs.writeFileSync(path.join(gendir, "entry/http.mjs"), "export async function dispatch(){return new Response('{}');}\n");
fs.writeFileSync(path.join(gendir, "registry.mjs"), "class Args{constructor(id){this.id=id;}}\nexport const byName={article_list:{name:'article_list',module:{}},article_publish:{name:'article_publish',module:{Args}}};\n");
fs.writeFileSync(path.join(gendir, "codec.mjs"), "export const parse=(k,v)=>v;\n");
fs.writeFileSync(path.join(appdir, "hooks.mjs"), "export function listArgs(at,module,c){return {args:{at},report:'r'};}\n");
fs.writeFileSync(path.join(gendir, "queue_runtime.mjs"), "export async function sweep(){globalThis.c5.sweep+=1;return 0;}\nexport async function consume(){}\n");
// 鍵の表は (cron, 予定の時刻) の組。timestamptz の比べを真似て、時刻は ms の数で持つ
fs.writeFileSync(path.join(gendir, "runtime.mjs"), `import { Done } from '../../yumemi/yumemi/step.mjs';
export async function run(db,name,params){const c=globalThis.c5;c.run.push([name,params]);
 if(name==='article_publish/due')return c.due;
 if(name==='framework/cron_lease_take'){if(c.leaseThrows)throw Object.assign(new Error('db is down'),{code:'08006'});
  const key=params[0]+'|'+Date.parse(params[1]);if(c.leases.has(key))return [];c.leases.add(key);return [{'?column?':1}];}
 return [];}
export async function invoke(state){globalThis.c5.jobs.push({at:state.at,seed:state.seed,args:state.args,target:state.target});return new Done('ok');}
export async function issueSession(){} export async function resolveSession(){} export async function revokeParty(){}
`);

// 偽の awslambda(yumemi_016_c4b_shell_check.mjs と同じ真似)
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

const fresh = () => (globalThis.c5 = { run: [], jobs: [], sweep: 0, leases: new Set(), leaseThrows: false, due: [] });
const keep = () => Object.assign(globalThis.c5, { run: [], jobs: [], sweep: 0 }); // 鍵の表は残す(同じ DB を 2 つ目の指し先が引く)
fresh();
const logs = [];
const log = console.log;
const error = console.error;
console.log = (line) => logs.push(String(line));
console.error = (line) => logs.push(String(line));

const workers = (await import(pathToFileURL(path.join(gendir, "shell.mjs")).href)).default;
const lambda = (await import(pathToFileURL(path.join(gendir, "shell.lambda.mjs")).href)).handler;

// Workers の起床:controller は ms の数の scheduledTime。waitUntil の約束を全部待つ
async function wakeWorkers(cron, at) {
  const waits = [];
  let thrown = null;
  try { await workers.scheduled({ cron, scheduledTime: Date.parse(at) }, { DATABASE_URL: "postgres://fake" }, { waitUntil: (p) => waits.push(p), passThroughOnException() {} }); }
  catch (e) { thrown = e; }
  await Promise.allSettled(waits);
  return thrown;
}
// Lambda の起床:Scheduler の `<aws.scheduler.scheduled-time>` は秒までの字
const wakeLambda = (cron, at) => lambda({ yumemi: "cron", cron, at: at.replace(".000Z", "Z") });
const ran = () => globalThis.c5.jobs.length;
const ranQueries = (name) => globalThis.c5.run.filter(([key]) => key === name);
const skipped = () => logs.filter((line) => line.includes('"cron.skipped"')).map((line) => JSON.parse(line));

const AT = "2026-11-12T16:00:00.000Z";
const CRON = "0 16 * * *";

// ── 1. 両方の殻が同じ起床で起きても 1 回 ─────────────────────────────────────────
{
  fresh(); logs.length = 0;
  await wakeWorkers(CRON, AT);
  const first = { jobs: ran(), purge: ranQueries("framework/idempotency_sweep").length, leaseSweep: ranQueries("framework/cron_lease_sweep").length };
  const workersSeed = globalThis.c5.jobs[0]?.seed;
  keep();
  const r = await wakeLambda(CRON, AT);
  check("両方:Workers が先に起きた起床を Lambda が引くと、仕事・冪等キーの掃除・鍵の掃除・sweep を全部飛ばす", first.jobs === 1 && first.purge === 1 && first.leaseSweep === 1 && ran() === 0 && globalThis.c5.run.length === 1 && globalThis.c5.sweep === 0 && r.thrown === null, { first, second: globalThis.c5.run });
  const lines = skipped();
  check("両方:飛ばした起床は {\"yumemi\":\"cron.skipped\",\"cron\",\"at\"} の 1 行(at は予定の時刻)", lines.length === 1 && lines[0].cron === CRON && lines[0].at === AT && Object.keys(lines[0]).join() === "yumemi,cron,at", logs);

  fresh(); logs.length = 0;
  await wakeLambda(CRON, AT);
  const lambdaRan = ran();
  const lambdaSeed = globalThis.c5.jobs[0]?.seed;
  keep();
  const thrown = await wakeWorkers(CRON, AT);
  check("両方:Lambda が先でも、後から起きた Workers は走らない(仕事は 1 回)", lambdaRan === 1 && ran() === 0 && thrown === null && skipped().length === 1, { lambdaRan, workers: ran() });
  check("seed:同じ起床なら指し先が違っても同じ seed(UUID の形)", typeof workersSeed === "string" && workersSeed === lambdaSeed && uuid.test(workersSeed), { workersSeed, lambdaSeed });

  fresh(); logs.length = 0;
  await wakeWorkers(CRON, AT);
  keep();
  await wakeWorkers(CRON, AT);
  check("同じ指し先が同じ起床で 2 回起きても 1 回", ran() === 0 && skipped().length === 1);

  keep(); logs.length = 0;
  await wakeLambda(CRON, "2026-11-13T16:00:00.000Z");
  const nextDay = globalThis.c5.jobs[0]?.seed;
  keep();
  await wakeWorkers("*/15 * * * MON-FRI", AT);
  const otherCron = globalThis.c5.jobs[0]?.seed;
  check("別の起床(予定の時刻か式が違う)は鍵が別で走り、seed も別", Boolean(nextDay) && Boolean(otherCron) && skipped().length === 0 && new Set([workersSeed, nextDay, otherCron]).size === 3, { workersSeed, nextDay, otherCron });
}

// ── 2. at は予定の時刻 ───────────────────────────────────────────────────────────
{
  const day = 24 * 3600 * 1000;
  for (const [name, wake] of [["Workers", wakeWorkers], ["Lambda", wakeLambda]]) {
    fresh(); logs.length = 0;
    await wake(CRON, AT);
    const take = ranQueries("framework/cron_lease_take")[0]?.[1];
    const purge = ranQueries("framework/idempotency_sweep")[0]?.[1]?.[0];
    const sweep = ranQueries("framework/cron_lease_sweep")[0]?.[1]?.[0];
    const job = globalThis.c5.jobs[0];
    check(`at:${name} の鍵・仕事の state.at・hook の at は予定の時刻を揃えた字(${AT})`, JSON.stringify(take) === JSON.stringify([CRON, AT]) && job?.at === AT && job?.args?.at === AT, { take, at: job?.at });
    check(`at:${name} の冪等キーの掃除は予定の時刻の 24 時間前、鍵の掃除は 7 日前で引く`, purge === new Date(Date.parse(AT) - day).toISOString() && sweep === new Date(Date.parse(AT) - 7 * day).toISOString(), { purge, sweep });
  }
}

// ── 3. 鍵の取りが DB の失敗で落ちたとき ──────────────────────────────────────────
{
  fresh(); logs.length = 0;
  globalThis.c5.leaseThrows = true;
  const thrown = await wakeWorkers(CRON, AT);
  check("鍵の失敗:Workers は scheduled が投げ(起動の失敗として見える)、仕事・掃除・sweep は走らない", thrown?.code === "08006" && ran() === 0 && globalThis.c5.run.length === 1 && globalThis.c5.sweep === 0, { thrown: String(thrown), run: globalThis.c5.run });
  fresh(); logs.length = 0;
  globalThis.c5.leaseThrows = true;
  const r = await wakeLambda(CRON, AT);
  const line = logs.map((l) => { try { return JSON.parse(l); } catch { return {}; } }).find((l) => l.entry === "cron");
  check("鍵の失敗:Lambda は仕事を走らせず、cron の失敗の log の 1 行にして返す(cron.skipped ではない)", r.thrown === null && ran() === 0 && globalThis.c5.sweep === 0 && Boolean(line) && skipped().length === 0, logs);
}

// ── 5. r2:生成の仕事の位置引数と、分に揃えた予定の時刻 ─────────────────────────────
{
  const jobs = await import(pathToFileURL(path.join(gendir, "cron_runtime.mjs")).href);
  fresh(); globalThis.c5.due = [{ id: "a" }, { id: "b" }];
  const mine = [];
  let swept = 0;
  const myInvoke = async (state) => { mine.push({ seed: state.seed, at: state.at, id: state.args?.id }); return new (await load("step.mjs")).Done("x"); };
  const done = await jobs.publishDue({}, {}, AT, myInvoke, async () => { swept += 1; });
  check("位置引数:宣言した app の publishDue(db,env,at,invoke,sweep) は渡した invoke・sweep を使う(基点と同じ意味)", done === 2 && mine.length === 2 && swept === 2 && ran() === 0 && globalThis.c5.sweep === 0 && mine.every((m) => m.at === AT && uuid.test(m.seed)) && mine[0].id === "a", { done, mine, swept });
  check("位置引数:式を渡さない呼びの seed は試行ごと(publishDue の 2 行で別、derivedSeed でない)", mine[0].seed !== mine[1].seed && mine[0].seed !== (await (await load("server/seed.mjs")).derivedSeed("cron", [CRON, AT, "publishDue", "a"])), mine);
  mine.length = 0;
  const report = await jobs.listArticle({}, {}, AT, myInvoke);
  check("位置引数:宣言した app の listArticle(db,env,at,invoke) は渡した invoke を使う", report === "r" && mine.length === 1 && ran() === 0, { report, mine });

  // 殻からの起床では式が最後の引数に届き、eachDue の行ごとの seed は (式, 予定の時刻, 仕事の名, 行の id) から
  fresh(); logs.length = 0; globalThis.c5.due = [{ id: "a" }];
  await wakeWorkers(CRON, AT);
  const { derivedSeed } = await load("server/seed.mjs");
  const due = globalThis.c5.jobs.find((j) => j.args?.id === "a");
  check("殻:Workers の起床は publishDue に式を渡し、行の seed は (式, at, publishDue, 行の id) から", due?.seed === (await derivedSeed("cron", [CRON, AT, "publishDue", "a"])) && globalThis.c5.sweep === 1, { due, sweep: globalThis.c5.sweep });

  // 予定の時刻が秒・ms でずれても同じ起床(Workers が 16:00:00.250、Scheduler が 16:00:07)
  fresh(); logs.length = 0;
  const workersAt = "2026-11-12T16:00:00.250Z";
  await wakeWorkers(CRON, workersAt);
  const w = { take: ranQueries("framework/cron_lease_take")[0]?.[1], job: globalThis.c5.jobs.find((j) => j.args?.at), purge: ranQueries("framework/idempotency_sweep")[0]?.[1]?.[0] };
  keep();
  await wakeLambda(CRON, "2026-11-12T16:00:07Z");
  check("分:Workers の scheduledTime が ms でずれても、鍵・state.at・hook の at・掃除は分に揃えた字", JSON.stringify(w.take) === JSON.stringify([CRON, AT]) && w.job?.at === AT && w.job?.args?.at === AT && w.purge === new Date(Date.parse(AT) - 24 * 3600 * 1000).toISOString(), w);
  check("分:Scheduler の scheduled-time が秒でずれても同じ鍵になり、2 つ目の指し先は走らない", ran() === 0 && skipped().length === 1 && skipped()[0].at === AT, { ran: ran(), skipped: skipped() });
  fresh(); logs.length = 0;
  await wakeLambda(CRON, "2026-11-12T16:00:07Z");
  const lambdaSeed = globalThis.c5.jobs.find((j) => j.args?.at)?.seed;
  fresh(); logs.length = 0;
  await wakeWorkers(CRON, workersAt);
  const workersSeed = globalThis.c5.jobs.find((j) => j.args?.at)?.seed;
  check("分:ずれた 2 つの起床の seed は同じで、分の頭の起床とも同じ", typeof lambdaSeed === "string" && lambdaSeed === workersSeed && lambdaSeed === (await derivedSeed("cron", [CRON, AT, "listArticle"])), { lambdaSeed, workersSeed });
}

console.log = log;
console.error = error;

// ── 4. framework の seed ──────────────────────────────────────────────────────────
{
  const { eachDue, hooked, takeLease, sweepLeases, leaseRetentionDays } = await load("server/cron.mjs");
  const { derivedSeed, scheduledAt } = await load("server/seed.mjs");
  const step = await load("step.mjs");
  class Args { constructor(id) { this.id = id; } }
  const record = { name: "article_release", module: { Args } };
  const codec = { parse: (key, raw) => `${key}:${raw}` };
  const rows = async () => [{ id: "a" }, { id: "b" }, { id: "c" }];
  const due = async (schedule, at) => {
    const seeds = [];
    await eachDue({ record, query: "q", idKey: "k", db: {}, env: {}, at, run: rows, invoke: async (s) => { seeds.push(s.seed); return new step.Done("x"); }, sweep: async () => {}, codec, schedule, job: "releaseDue" });
    return seeds;
  };
  const first = await due(CRON, AT);
  const retry = await due(CRON, "2026-11-12T16:00:00Z");
  check("eachDue:式が在れば行ごとに別の seed、やり直し(at の字の形が違っても同じ時刻)で同じ seed", new Set(first).size === 3 && first.every((s, n) => s === retry[n]) && first.every((s) => uuid.test(s)), { first, retry });
  const expected = await derivedSeed("cron", [CRON, AT, "releaseDue", "a"]);
  check("eachDue:seed は (式, 予定の時刻, 仕事の名, 行の id) の SHA-256 から", first[0] === expected, { first: first[0], expected });
  const plain = [await due(null, AT), await due(null, AT)];
  check("eachDue:式の無い呼び(宣言しない app・契約の外)は今までどおり試行ごとの seed", plain[0].every((s, n) => s !== plain[1][n]) && plain.flat().every((s) => uuid.test(s)), plain);
  const hookedSeed = async (schedule, job) => {
    let seed = null;
    await hooked({ record, args: new Args("z"), db: {}, env: {}, at: AT, invoke: async (s) => { seed = s.seed; return new step.Done("v"); }, schedule, job });
    return seed;
  };
  const h1 = await hookedSeed(CRON, "listArticle");
  const h2 = await hookedSeed(CRON, "listArticle");
  const h3 = await hookedSeed(CRON, "listDraft");
  check("hooked:同じ (式, at, 仕事の名) なら同じ seed、仕事の名が違えば別", h1 === h2 && h1 !== h3 && h1 === (await derivedSeed("cron", [CRON, AT, "listArticle"])), { h1, h2, h3 });
  check("scheduledAt:Workers の ms の数と Scheduler の秒までの字が同じ字になる", scheduledAt(Date.parse(AT)) === AT && scheduledAt("2026-11-12T16:00:00Z") === AT);
  check("scheduledAt:分に切り捨てる(秒・ms のずれは同じ字、次の分は別の字)", scheduledAt(Date.parse(AT) + 59999) === AT && scheduledAt("2026-11-12T16:00:42Z") === AT && scheduledAt("2026-11-12T16:00:00.001Z") === AT && scheduledAt("2026-11-12T16:01:00Z") === "2026-11-12T16:01:00.000Z");

  const calls = [];
  const fakeRun = async (_db, key, params) => { calls.push([key, params]); return calls.length === 1 ? [{ "?column?": 1 }] : []; };
  const logs2 = [];
  console.log = (line) => logs2.push(line);
  const got = [await takeLease({ db: {}, run: fakeRun, cron: CRON, at: AT }), await takeLease({ db: {}, run: fakeRun, cron: CRON, at: AT })];
  console.log = log;
  check("takeLease:入れられたら true、0 行なら false と cron.skipped の 1 行", got[0] === true && got[1] === false && logs2.length === 1 && JSON.parse(logs2[0]).yumemi === "cron.skipped", { got, logs2 });
  calls.length = 0;
  await sweepLeases({ db: {}, run: fakeRun, at: AT });
  check("sweepLeases:予定の時刻の 7 日前より古い行を消す(保持 7 日)", leaseRetentionDays === 7 && calls[0][0] === "framework/cron_lease_sweep" && calls[0][1][0] === "2026-11-05T16:00:00.000Z", calls);
}

// outbox の受け:seed は行の id から。やり直しで `new_<entity>()` の id(runtime の `ctx.newId`)が同じ
{
  const { outbox } = await load("server/outbox.mjs");
  const { runtime } = await load("server/runtime.mjs");
  const step = await load("step.mjs");
  const rt = runtime({
    SQL: {}, c: { parse: (scalar, raw) => `${scalar}:${raw}`, encode: (value) => value },
    roots: {}, actors: {}, manualVerbs: { names: new Set() }, connectors: {}, connectorNames: {}, folds: {}, enqueues: {},
    boundaries: new Set(), relationDecoders: {}, reads: {}, subjects: [], apiKeyLabel: "yumemi.api_key:", verbs: {},
  });
  class Args { constructor(id, event) { this.id = id; this.event = event; } }
  const ids = [];
  const box = outbox({
    kinds: ["note_notify"], ids: { note_notify: { id: "note_id" } }, consumers: {},
    registry: { byName: { note_notify: { name: "note_notify", module: { Args } } } },
    codec: { parse: (k, v) => `${k}:${v}` },
    runtime: {
      async run(_db, key, params) { return key === "framework/outbox_get" ? [{ id: params[0], kind: "note_notify", payload: { id: "n1" } }] : []; },
      async invoke(state) { const ctx = rt.makeContext({ ...state, root: {} }); ids.push({ seed: state.seed, id: await ctx.newId("note_id") }); return new step.Done("x"); },
    },
  });
  await box.consume({ id: "11111111-1111-4111-8111-111111111111" }, {}, {});
  await box.consume({ id: "11111111-1111-4111-8111-111111111111" }, {}, {});
  await box.consume({ id: "22222222-2222-4222-8222-222222222222" }, {}, {});
  const { derivedSeed } = await load("server/seed.mjs");
  check("outbox:同じ行のやり直しは同じ seed で、new_<entity>() の id も同じ", ids[0].seed === ids[1].seed && ids[0].id === ids[1].id && uuid.test(ids[0].seed), ids);
  check("outbox:別の行は別の seed・別の id、seed は行の id の SHA-256 から", ids[2].seed !== ids[0].seed && ids[2].id !== ids[0].id && ids[0].seed === (await derivedSeed("outbox", ["11111111-1111-4111-8111-111111111111"])), ids);
}

console.log(out.join("\n"));
process.exit(0);
