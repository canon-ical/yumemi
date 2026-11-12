// yumemi-016-b14(0.16.0)── cron の Args の窓 `Windowed`。`yumemi_016_b14_test_ffi.mjs` が子の node で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. 窓の値:`yumemi/server/window.mjs` の 3 つの窓(と HoursBefore・ScheduledAt)を、月末・閏年・年の境・夏時間のある時刻帯
//    (America/New_York・Europe/London)の境の時刻で見る。musearch の `hooks.mjs` の `cronPeriods`(写し)と JST で全日一致するか
// 2. 両方の殻:`gen/fixtures/lambda_target` の写しの `article_title` の Args を時刻の欄にし、`0 16 * * *` に `Windowed` を足して生成する。
//    Workers の殻(偽の controller)と Lambda の殻(偽の Scheduler の event)を同じ予定の時刻で起こし、Service に渡る Args と seed が同じ
// 3. 遅れた起床・やり直しの起床:時計(`Date.now`・`new Date()`)を予定の時刻より後へずらしても、窓は予定の時刻から引いた値のまま
// 4. 指し先を宣言しない app も、Workers の殻が予定の時刻(`controller.scheduledTime`)から窓を引く
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "b14-shell");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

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

const RealDate = Date;
const window = await import(pathToFileURL(path.join(gleamBuild, "server/window.mjs")).href);
const W = (at, kind, zone = null, n = null) => window.windowText(at, [kind, zone, n]);

// ── 1. 窓の値 ────────────────────────────────────────────────────────────────────
{
  const rows = [
    // [at, kind, zone, n, 期待]
    ["2026-02-28T15:00:00.000Z", "previous_day", "Asia/Tokyo", null, "2026-02-28"], // JST 3/1 0:00
    ["2026-02-28T14:59:00.000Z", "previous_day", "Asia/Tokyo", null, "2026-02-27"], // JST 2/28 23:59
    ["2028-02-29T15:00:00.000Z", "previous_day", "Asia/Tokyo", null, "2028-02-29"], // 閏年 JST 2028-03-01
    ["2027-02-28T15:00:00.000Z", "previous_day", "Asia/Tokyo", null, "2027-02-28"], // 平年 JST 2027-03-01
    ["2026-12-31T15:00:00.000Z", "previous_day", "Asia/Tokyo", null, "2026-12-31"], // 年の境 JST 2027-01-01
    ["2026-03-09T04:30:00.000Z", "previous_day", "America/New_York", null, "2026-03-08"], // EDT 3/9 0:30(EST なら 3/8 23:30)
    ["2026-03-29T00:30:00.000Z", "previous_day", "Europe/London", null, "2026-03-28"], // 夏時間の始まりの日の GMT 0:30
    ["2026-03-29T23:30:00.000Z", "previous_day", "Europe/London", null, "2026-03-29"], // BST 3/30 0:30(GMT なら 3/29 23:30)
  ];
  const bad = rows.filter(([at, kind, zone, n, expected]) => W(at, kind, zone, n) !== expected).map((row) => [...row, W(row[0], row[1], row[2], row[3])]);
  check("窓の値:PreviousDay は時刻帯の暦の前日(月末・閏年・平年・年の境・夏時間の境)", bad.length === 0, bad);
}
{
  const rows = [
    ["2026-02-28T15:00:00.000Z", "Asia/Tokyo", "2026-02-01"], // JST 3/1
    ["2026-12-31T15:00:00.000Z", "Asia/Tokyo", "2026-12-01"], // JST 2027-01-01 → 前年の 12 月
    ["2028-02-29T15:00:00.000Z", "Asia/Tokyo", "2028-02-01"], // 閏年の 3/1
    ["2026-02-28T14:59:00.000Z", "Asia/Tokyo", null], // JST 2/28 23:59
    ["2026-03-01T15:00:00.000Z", "Asia/Tokyo", null], // JST 3/2
    ["2026-11-01T04:30:00.000Z", "America/New_York", "2026-10-01"], // EDT 11/1 0:30(EST なら 10/31 23:30)
    ["2026-03-01T05:30:00.000Z", "America/New_York", "2026-02-01"], // EST 3/1 0:30
  ];
  const bad = rows.filter(([at, zone, expected]) => W(at, "previous_month", zone) !== expected).map((row) => [...row, W(row[0], "previous_month", row[1])]);
  check("窓の値:PreviousMonth は時刻帯の月の 1 日なら前月の 1 日、ほかは null(年の境・閏年・夏時間の境)", bad.length === 0, bad);
}
{
  const rows = [
    ["2027-03-30T16:00:00.000Z", "Asia/Tokyo", 13, "2026-02-27T16:00:00.000Z"], // JST 2027-03-31 1:00 → 2026-02-28 1:00(平年の月末に寄せる)
    ["2029-03-30T16:00:00.000Z", "Asia/Tokyo", 13, "2028-02-28T16:00:00.000Z"], // JST 2029-03-31 1:00 → 2028-02-29 1:00(閏年の月末)
    ["2026-01-14T16:00:00.000Z", "Asia/Tokyo", 13, "2024-12-14T16:00:00.000Z"], // 年をまたぐ
    ["2026-05-31T03:00:00.000Z", "Asia/Tokyo", 1, "2026-04-30T03:00:00.000Z"], // 31 日 → 30 日の月
    ["2026-04-15T16:00:00.000Z", "America/New_York", 1, "2026-03-15T16:00:00.000Z"], // EDT 12:00 → EDT 12:00
    ["2026-03-15T16:00:00.000Z", "America/New_York", 1, "2026-02-15T17:00:00.000Z"], // EDT 12:00 → EST 12:00(壁時計を保つ)
    ["2026-04-08T06:30:00.000Z", "America/New_York", 1, "2026-03-08T07:30:00.000Z"], // EDT 2:30 → 3/8 2:30 は無い時刻 → 3:30 EDT
    ["2026-12-01T06:30:00.000Z", "America/New_York", 1, "2026-11-01T05:30:00.000Z"], // EST 1:30 → 11/1 1:30 は 2 度ある → 早い方(EDT)
  ];
  const bad = rows.filter(([at, zone, n, expected]) => W(at, "months_before", zone, n) !== expected).map((row) => [...row, W(row[0], "months_before", row[1], row[2])]);
  check("窓の値:MonthsBefore は時刻帯の壁時計で n か月前(月末は寄せる、閏年、年の境、夏時間の無い時刻は後ろ・2 度ある時刻は早い方)", bad.length === 0, bad);
}
check(
  "窓の値:HoursBefore は n 時間前、ScheduledAt は予定の時刻そのもの(ISO の ms 付き)",
  W("2026-03-01T16:00:00Z", "hours_before", null, 24) === "2026-02-28T16:00:00.000Z" && W("2026-03-29T00:30:00.000Z", "hours_before", null, 1) === "2026-03-28T23:30:00.000Z" && W("2026-03-01T16:00:00Z", "scheduled_at") === "2026-03-01T16:00:00.000Z",
);
{
  // musearch api/src/hooks.mjs 8〜25(cronPeriods、2026-11-13 の main の写し)── JST 決め打ちの手書きの窓
  function dateText(value) {
    return [value.getUTCFullYear(), String(value.getUTCMonth() + 1).padStart(2, "0"), String(value.getUTCDate()).padStart(2, "0")].join("-");
  }
  function cronPeriods(at, retentionMonths) {
    const jst = new Date(Date.parse(at) + 9 * 60 * 60 * 1000);
    const previous = new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate() - 1));
    const month = jst.getUTCDate() === 1 ? dateText(new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth() - 1, 1))) : null;
    const monthIndex = jst.getUTCMonth() - retentionMonths;
    const targetYear = jst.getUTCFullYear() + Math.floor(monthIndex / 12);
    const targetMonth = ((monthIndex % 12) + 12) % 12;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    const targetDay = Math.min(jst.getUTCDate(), lastDay);
    const purge = new Date(Date.UTC(targetYear, targetMonth, targetDay, jst.getUTCHours(), jst.getUTCMinutes(), jst.getUTCSeconds(), jst.getUTCMilliseconds()) - 9 * 60 * 60 * 1000).toISOString();
    return { day: dateText(previous), month, purge };
  }
  const bad = [];
  let count = 0;
  for (let day = Date.UTC(2024, 0, 1); day < Date.UTC(2031, 0, 1); day += 86400000)
    for (const hour of [14, 15, 16]) {
      const at = new Date(day + hour * 3600000 + (hour === 14 ? 59 * 60000 : 0)).toISOString();
      const hand = cronPeriods(at, 13);
      const ours = { day: W(at, "previous_day", "Asia/Tokyo"), month: W(at, "previous_month", "Asia/Tokyo"), purge: W(at, "months_before", "Asia/Tokyo", 13) };
      count++;
      if (JSON.stringify(hand) !== JSON.stringify(ours) && bad.length < 5) bad.push({ at, hand, ours });
    }
  check(`窓の値:musearch の手書きの cronPeriods(JST、保持 13 か月)と 2024〜2030 の毎日 3 つの時刻(${count} 件)で一致`, bad.length === 0 && count > 7000, bad);
}

// ── 2〜4. 両方の殻 ───────────────────────────────────────────────────────────────
const WINDOWED = '    server.Windowed(service: "article_title", windows: [\n      server.PreviousMonth(arg: "month", zone: "Asia/Tokyo"),\n      server.PreviousDay(arg: "day", zone: "Asia/Tokyo"),\n      server.MonthsBefore(arg: "purge_before", months: 13, zone: "Asia/Tokyo"),\n      server.HoursBefore(arg: "swept_before", hours: 24),\n      server.ScheduledAt(arg: "now"),\n    ]),\n';
const gen = await import(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href);
function generate(name, declared) {
  const src = path.join(work, `${name}-src`);
  fs.cpSync(path.join(root, "gen/fixtures/lambda_target"), src, { recursive: true });
  const service = path.join(src, "src/service/article_title.gleam");
  fs.writeFileSync(service, fs.readFileSync(service, "utf8")
    .replace("import gen/types/title.{type Title}\n", "import gen/types/title.{type Title}\nimport gleam/option.{type Option}\nimport yumemi/time.{type Date, type Datetime}\n")
    .replace("Args(slug: Slug)", "Args(day: Date, month: Option(Date), purge_before: Datetime, swept_before: Datetime, now: Datetime)"));
  const server = path.join(src, "src/server.gleam");
  let text = fs.readFileSync(server, "utf8").replace('  server.Cron(schedule: "0 16 * * *", jobs: [\n', `  server.Cron(schedule: "0 16 * * *", jobs: [\n${WINDOWED}`);
  if (!declared) text = text.replace("pub const targets: List(server.Target) = [\n  server.Workers,\n  server.Lambda(faces: []),\n]\n", "");
  fs.writeFileSync(server, text);
  const made = gen.generate(src);
  const files = made.isOk() ? made[0][0].toArray() : [];
  const notes = made.isOk() ? made[0][1].toArray().filter((n) => n.class.constructor.name !== "Warning").map((n) => n.text) : [JSON.stringify(made[0])];
  const read = (p) => files.find((f) => f.path === p)?.text ?? "";
  const app = path.join(work, name);
  const gendir = path.join(app, "gen");
  fs.mkdirSync(path.join(gendir, "entry"), { recursive: true });
  for (const file of ["shell.mjs", "shell.lambda.mjs", "build.mjs", "cron_runtime.mjs"]) if (read(`src/gen/${file}`) !== "") fs.writeFileSync(path.join(gendir, file), read(`src/gen/${file}`));
  fs.writeFileSync(path.join(gendir, "entry/http.mjs"), "export async function dispatch(){return new Response('{}');}\n");
  fs.writeFileSync(path.join(gendir, "registry.mjs"), "class Args{constructor(...values){this.values=values;}}\nexport const byName={article_list:{name:'article_list',module:{Args}},article_title:{name:'article_title',module:{Args}}};\n");
  fs.writeFileSync(path.join(gendir, "codec.mjs"), "export const parse=(k,v)=>v;\n");
  fs.writeFileSync(path.join(app, "hooks.mjs"), "export function listArgs(at,module,c){return {args:new module.Args(at),report:'r'};}\n");
  fs.writeFileSync(path.join(gendir, "queue_runtime.mjs"), "export async function sweep(){return 0;}\nexport async function consume(){}\n");
  fs.writeFileSync(path.join(gendir, "runtime.mjs"), `import { Done } from '../../yumemi/yumemi/step.mjs';
export async function run(db,name,params){const c=globalThis.b14;
 if(name==='framework/cron_lease_take'){const key=params[0]+'|'+Date.parse(params[1]);if(c.leases.has(key))return [];c.leases.add(key);return [{'?column?':1}];}
 return [];}
export async function invoke(state){globalThis.b14.jobs.push({service:state.record.name,at:state.at,seed:state.seed,args:state.args.values});return new Done('ok');}
export async function issueSession(){} export async function resolveSession(){} export async function revokeParty(){}
`);
  return { read, notes, gendir };
}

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

// 時計をずらす(遅れた起床・やり直し)。`new Date()` と `Date.now()` だけを `clock` にし、引数のある `new Date(x)` はそのまま
let clock = null;
class ClockDate extends RealDate {
  constructor(...args) { if (args.length === 0 && clock !== null) super(clock); else super(...args); }
  static now() { return clock ?? RealDate.now(); }
}
globalThis.Date = ClockDate;

const DAILY = "0 16 * * *";
const T = "2026-02-28T16:00:00.000Z"; // JST 2026-03-01 01:00(月の 1 日)
const show = (value) => value == null ? String(value) : value.constructor?.name === "Some" ? `Some(${show(value[0])})` : value.constructor?.name === "None" ? "None" : `${value.constructor?.name}(${value.value})`;
const EXPECTED = ["Date(2026-02-28)", "Some(Date(2026-02-01))", "Datetime(2025-01-31T16:00:00.000Z)", "Datetime(2026-02-27T16:00:00.000Z)", "Datetime(2026-02-28T16:00:00.000Z)"];
const fresh = () => (globalThis.b14 = { jobs: [], leases: new Set() });
const titleJobs = () => globalThis.b14.jobs.filter((j) => j.service === "article_title").map((j) => ({ ...j, args: j.args.map(show) }));
const logs = [];
const log = console.log;
const error = console.error;

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
fs.symlinkSync(path.join(root, "build/dev/javascript/yumemi"), path.join(work, "yumemi"));
const leased = generate("leased", true);
const plain = generate("plain", false);
check("生成:Windowed を足した写しが第 82・83 条と exit の行を出さず、仕事 titleArticle が cron.windowed を Args の欄の順の窓で呼ぶ",
  leased.notes.length === 0 && plain.notes.length === 0 && leased.read("src/gen/cron_runtime.mjs").includes("return cron.windowed({record:byName.article_title,windows:[['day','previous_day','Asia/Tokyo',null],['month','previous_month','Asia/Tokyo',null],['purge_before','months_before','Asia/Tokyo',13],['swept_before','hours_before',null,24],['now','scheduled_at',null,null]],db,env,at,invoke:invokeImpl,schedule,job:'titleArticle'});"),
  { leased: leased.notes, plain: plain.notes });

console.log = (line) => logs.push(String(line));
console.error = (line) => logs.push(String(line));
const workersOf = async (app) => (await import(pathToFileURL(path.join(app.gendir, "shell.mjs")).href)).default;
const workers = await workersOf(leased);
const lambda = (await import(pathToFileURL(path.join(leased.gendir, "shell.lambda.mjs")).href)).handler;
const plainWorkers = await workersOf(plain);
async function wakeWorkers(shell, cron, at) {
  const waits = [];
  let thrown = null;
  try { await shell.scheduled({ cron, scheduledTime: RealDate.parse(at) }, { DATABASE_URL: "postgres://fake" }, { waitUntil: (p) => waits.push(p), passThroughOnException() {} }); }
  catch (e) { thrown = e; }
  await Promise.allSettled(waits);
  return thrown;
}
const wakeLambda = async (cron, at) => (await lambda({ yumemi: "cron", cron, at: at.replace(".000Z", "Z") })).thrown;

// 予定の時刻どおりに起きた
fresh(); clock = RealDate.parse(T);
const w = await wakeWorkers(workers, DAILY, T);
const byWorkers = titleJobs();
fresh();
const l = await wakeLambda(DAILY, T);
const byLambda = titleJobs();
check("両方の殻:Workers の殻で起こすと Service の Args は前日・前月の 1 日・13 か月前・24 時間前・予定の時刻(欄の順)", w === null && byWorkers.length === 1 && JSON.stringify(byWorkers[0].args) === JSON.stringify(EXPECTED) && byWorkers[0].at === T, { w, byWorkers });
check("両方の殻:Lambda の殻で同じ予定の時刻に起こすと Args・at・seed まで Workers と同じ", l === null && JSON.stringify(byLambda) === JSON.stringify(byWorkers), { l, byLambda, byWorkers });

// 遅れた起床:時計が予定の時刻の 2 日と 3 時間後(月の 1 日でなく、前日も違う)。窓は予定の時刻から引く
fresh(); clock = RealDate.parse(T) + (2 * 24 + 3) * 3600000;
await wakeWorkers(workers, DAILY, T);
const lateWorkers = titleJobs();
fresh();
await wakeLambda(DAILY, T);
const lateLambda = titleJobs();
check("遅れた起床:時計が 2 日 3 時間進んでいても、両方の殻の Args は予定の時刻の窓(seed も同じ)", JSON.stringify(lateWorkers) === JSON.stringify(byWorkers) && JSON.stringify(lateLambda) === JSON.stringify(byWorkers), { lateWorkers, lateLambda });

// やり直しの起床:同じ予定の時刻を、時計を変えてもう 1 度(鍵は空にして仕事まで通す)。窓も seed も 1 回目と同じ
fresh(); clock = RealDate.parse(T) + 17 * 60000;
await wakeLambda(DAILY, T);
const first = titleJobs();
fresh(); clock = RealDate.parse(T) + 41 * 60000;
await wakeLambda(DAILY, T);
const retried = titleJobs();
check("やり直しの起床:同じ予定の時刻の 2 度目の起床(時計は別)でも窓と seed は 1 度目と同じ", first.length === 1 && JSON.stringify(first) === JSON.stringify(retried), { first, retried });

// 同じ予定の時刻に両方の指し先が起きても仕事は 1 回(C5 の鍵、窓の仕事も同じ道)
fresh(); clock = null;
await wakeWorkers(workers, DAILY, T);
await wakeLambda(DAILY, T);
check("1 回:同じ予定の時刻に Workers と Lambda が起きても、窓の仕事は 1 回だけ走る", titleJobs().length === 1, titleJobs());

// 指し先を宣言しない app:殻は 0.15.0 の形だが、窓の仕事には controller.scheduledTime を渡す
fresh(); clock = RealDate.parse(T) + 5 * 3600000;
const p = await wakeWorkers(plainWorkers, DAILY, T);
const byPlain = titleJobs();
check("宣言しない app:Workers の殻は窓の仕事に予定の時刻を渡し、時計が 5 時間進んでいても同じ窓(seed は試行ごと)", p === null && plain.read("src/gen/shell.mjs").includes("titleArticle(db,t,scheduledAt(controller.scheduledTime))") && byPlain.length === 1 && JSON.stringify(byPlain[0].args) === JSON.stringify(EXPECTED) && byPlain[0].at === T, { p, byPlain });

// 仕事の返り(hook の report の置き場)は欄の名ごとの窓の字
{
  fresh(); clock = null;
  const runtime = await import(pathToFileURL(path.join(leased.gendir, "cron_runtime.mjs")).href);
  const report = await runtime.titleArticle({}, { DATABASE_URL: "postgres://fake" }, "2026-03-01T16:00:00.000Z");
  check("仕事の返り:欄の名ごとの窓の字(月の 1 日でなければ month は null)", JSON.stringify(report) === JSON.stringify({ day: "2026-03-01", month: null, purge_before: "2025-02-01T16:00:00.000Z", swept_before: "2026-02-28T16:00:00.000Z", now: "2026-03-01T16:00:00.000Z" }), report);
}

globalThis.Date = RealDate;
console.log = log;
console.error = error;
fs.rmSync(work, { recursive: true, force: true });
console.log(out.join("\n"));
