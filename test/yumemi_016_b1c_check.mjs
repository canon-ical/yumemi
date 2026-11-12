// 0.16.0 B1c ── 行の写しを生成器が書く読み(`server.reads` の `Read`、returns が組 `#(…)`)。`yumemi_016_b1c_test_ffi.mjs` が
// `node test/yumemi_016_b1c_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. `gen/fixtures/typed_tuple` を生成・build・束ねて偽の要求を通す:組(字のまま `List(#(…))`・`#(…)`、別名
//    `Option(pair.Labelled)`)は列の位置で写し、欄の型(値型・Int・Float・Bool・String・Option・List・Key・Date・
//    Datetime・PartyId)を record の欄と同じ写しの表で写す。組の欄の `Option` の import は生成器が入れる
// 2. 素の組の 0 行は 404、`Option(組)` の 0 行は None。組の大きさと行の列の数が違えば(`SELECT *` の読み)列を名指して落ちる
// 3. NULL:Option でない欄の列・並びの要素の NULL は欄の位置を名指して 503、Option の欄の NULL は None
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers")
      return { url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {}", shortCircuit: true };
    return next(specifier, context);
  },
});

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "b1c-fx");
const app = path.join(work, "typed_tuple");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000 });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, text };
}
function build(dir, log) {
  let built = run("gleam", ["build", "--target", "javascript"], dir, log);
  for (let attempt = 0; attempt < 5 && built.status !== 0 && /rate limit|Hex API/i.test(built.text); attempt += 1) {
    spawnSync("sleep", [String(20 * (attempt + 1))]);
    built = run("gleam", ["build", "--target", "javascript"], dir, log);
  }
  return built;
}

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const runner = path.join(work, "gen-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href)};\nmain();\n`);
const face = path.join(root, "gen/fixtures/article/public");
const absolute = (text) => text.replaceAll('path = "../../../.."', `path = ${JSON.stringify(root)}`);
fs.cpSync(path.join(root, "gen/fixtures/typed_tuple"), app, { recursive: true });
fs.writeFileSync(path.join(app, "gleam.toml"), absolute(fs.readFileSync(path.join(face, "gleam.toml"), "utf8")).replace('name = "public"', 'name = "typed_tuple"'));
fs.writeFileSync(path.join(app, "manifest.toml"), absolute(fs.readFileSync(path.join(face, "manifest.toml"), "utf8")));

// ── 1. 生成 ─────────────────────────────────────────────────────────────────────
const generated = run(process.execPath, [runner, app, app], root, "gen.txt");
check("generate: the app with Read of tuples (written and aliased) generates (exit 0)", generated.status === 0, generated.text.slice(-600));
const mouths = fs.readFileSync(path.join(app, "src/gen/reads/note_pairs.gleam"), "utf8");
check("generate: the mouths hand the declared tuple returns to then",
  mouths.includes("  then then: fn(List(#(NoteId, NoteTitle, Int))) -> Step(out, err, state),\n")
  && mouths.includes("  then then: fn(Option(pair.Labelled)) -> Step(out, err, state),\n")
  && mouths.includes("  then then: fn(#(Int, Option(Datetime), Bool, Float)) -> Step(out, err, state),\n")
  && mouths.includes("  then then: fn(List(#(Key(Note), Date, Option(PartyId), NoteRank))) ->\n")
  && mouths.includes("  then then: fn(List(#(String, Int))) -> Step(out, err, state),\n"), mouths);
check("generate: the Option of a tuple field is imported by the generator, one line per module",
  mouths.includes("\nimport entity/note.{type Note}\nimport gen/root/note_pairs.{type Root}\nimport gen/types/note_id.{type NoteId}\nimport gen/types/note_rank.{type NoteRank}\nimport gen/types/note_title.{type NoteTitle}\nimport gleam/option.{type Option}\nimport pair\nimport yumemi/er.{type Key}\nimport yumemi/io.{type Context, type Promise}\nimport yumemi/party.{type PartyId}\nimport yumemi/step.{type Step}\nimport yumemi/time.{type Date, type Datetime}\n\n"), mouths.slice(0, 700));
const runtimeText = fs.readFileSync(path.join(app, "src/gen/runtime.mjs"), "utf8");
check("generate: the tuple rows copy each column by its position (width is the tuple's size, nonnull the positions that are not an Option)",
  runtimeText.includes(" 'note_pairs/counts':{key:'note_pairs/counts',args:[['enc','note_title']],allow:[],out:['list',['row',r=>(p=>[c.parse('note_id',String(p[0])),c.parse('note_title',String(p[1])),Number(p[2])])(Object.values(r))]],width:3,nonnull:[0,1,2]},\n")
  && runtimeText.includes(" 'note_pairs/labelled':{key:'note_pairs/labelled',args:[],allow:[],out:['option',['row',(r,n)=>(p=>[String(p[0]),c.option(p[1],v0=>Number(v0)),c.toList((Array.isArray(p[2])?p[2]:typeof p[2]==='string'?JSON.parse(p[2]):[]).map(v0=>String(n(v0,'#3[]'))))])(Object.values(r))]],width:3,nonnull:[0,2]},\n")
  && runtimeText.includes(" 'note_pairs/summary':{key:'note_pairs/summary',args:[],allow:[],out:['single',['row',r=>(p=>[Number(p[0]),c.option(p[1],v0=>c.checked(c.time.datetime(String(c.timeText(v0))))),Boolean(p[2]),Number(p[3])])(Object.values(r))]],width:4,nonnull:[0,2,3]},\n")
  && runtimeText.includes(" 'note_pairs/owners':{key:'note_pairs/owners',args:[],allow:[],out:['list',['row',r=>(p=>[c.er.key(String(p[0])),c.checked(c.time.date(c.dateText(p[1]).slice(0,10))),c.option(p[2],v0=>c.checked(c.party.parse(String(v0)))),c.parse('note_rank',Number(p[3]))])(Object.values(r))]],width:4,nonnull:[0,1,3]},\n")
  && runtimeText.includes(" 'note_pairs/everything':{key:'note_pairs/everything',args:[],allow:[],out:['list',['row',r=>(p=>[String(p[0]),Number(p[1])])(Object.values(r))]],width:2,nonnull:[0,1]},\n")
  && !runtimeText.includes("import * as rec_"), runtimeText.slice(0, 2400));

const built = build(app, "build.txt");
check("build: the Service calls the five generated mouths and the package compiles", built.status === 0, built.text.slice(-800));

const entry = path.join(work, "entry.mjs");
const genDir = path.join(app, "build/dev/javascript/typed_tuple/gen");
fs.writeFileSync(entry, `export { dispatch } from ${JSON.stringify("./" + path.relative(work, path.join(genDir, "entry/http.mjs")))};\n`);
const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
const bundle = path.join(work, "bundle.mjs");
await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", external: ["cloudflare:workers"], outfile: bundle, logLevel: "silent" });
const { dispatch } = await import(pathToFileURL(bundle).href);

const first = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const second = "7f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const party = "8f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const calls = [];
let rows = {};
const db = {
  async query(_text, params, key) {
    if (key?.startsWith("note_pairs/")) { calls.push([key, params]); return rows[key] ?? []; }
    if (key?.startsWith("framework/")) return [];
    throw new Error("unknown " + key);
  },
  async transaction(operations) { return operations.map(() => []); },
};
const env = { API_HOST: "api.test" };
async function get(url) {
  const response = await dispatch({
    request: new Request(`https://api.test${url}`, { method: "GET", headers: { origin: "https://api.test" } }),
    env, db, invocation: 1, execution: { waitUntil() {} },
  });
  return { status: response.status, body: await response.text() };
}
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const errors = [];
const original = console.error;
console.error = (...args) => errors.push(args.map((arg) => arg instanceof Error ? `${arg.message} ${arg.cause?.message ?? ""}` : typeof arg === "string" ? arg : JSON.stringify(arg)).join(" "));
// 行の object は列の順(PostgreSQL の driver と同じ)。組は位置で写すので列の名は見ない
const base = () => ({
  "note_pairs/counts": [{ id: first, title: "one", count: "2" }, { id: second, title: "two", count: 1 }],
  "note_pairs/labelled": [{ "?column?": "it's", longest: 12, titles: ["one", "two"] }],
  "note_pairs/summary": [{ total: "2", newest: new Date("2026-11-12T01:00:00Z"), any: true, mean: 10.5 }],
  "note_pairs/owners": [{ id: first, day: "2026-11-10T00:00:00Z", owner: party, rank: 7 }, { id: second, day: "2026-11-11", owner: null, rank: 3 }],
  "note_pairs/everything": [{ tag: "a", weight: 1 }],
});
try {
  // ── 1. 要求 ─────────────────────────────────────────────────────────────────
  rows = base();
  const reply = await get(`/api/notes/${first}/pairs`);
  const body = parse(reply.body);
  check("request: GET /api/notes/{id}/pairs answers 200 through the five reads", reply.status === 200 && body !== null, reply);
  check("request: List(#(NoteId, NoteTitle, Int)) copies each column by its position (Int from text)",
    JSON.stringify(body?.counts) === JSON.stringify([[first, "one", 2], [second, "two", 1]]), body?.counts);
  check("request: Option(pair.Labelled) follows the alias to the tuple — String, Option(Int) as Some, List(String) from an array",
    JSON.stringify(body?.labelled) === JSON.stringify(["it's", 12, ["one", "two"]]), body?.labelled);
  check("request: the bare tuple #(Int, Option(Datetime), Bool, Float) is the one row",
    JSON.stringify(body?.summary) === JSON.stringify([2, "2026-11-12T01:00:00.000Z", true, 10.5]), body?.summary);
  check("request: List(#(Key(Note), Date, Option(PartyId), NoteRank)) — Key, Date, PartyId Some and None, value type",
    body?.owners?.length === 2 && body.owners[0][0] === first && String(body.owners[0][1]).startsWith("2026-11-10") && body.owners[0][2] === party && body.owners[0][3] === 7
    && body.owners[1][2] === null && String(body.owners[1][1]).startsWith("2026-11-11"), body?.owners);
  check("request: SELECT * with as many columns as the tuple's size copies by position",
    JSON.stringify(body?.everything) === JSON.stringify([["a", 1]]), body?.everything);
  const params = Object.fromEntries(calls.map(([key, value]) => [key, value]));
  check("request: the holes follow args — None as NULL, no holes for no args",
    JSON.stringify(params["note_pairs/counts"]) === JSON.stringify([null]) && JSON.stringify(params["note_pairs/summary"]) === "[]", params);

  // ── 2. 0 行・列の数 ────────────────────────────────────────────────────────────
  rows = { ...base(), "note_pairs/labelled": [] };
  const none = parse((await get(`/api/notes/${first}/pairs`)).body);
  check("none: Option(tuple) with no row is None", none !== null && none.labelled === null, none);
  rows = { ...base(), "note_pairs/summary": [] };
  const gone = await get(`/api/notes/${first}/pairs`);
  check("single: a bare tuple with no row answers 404 not_found", gone.status === 404 && parse(gone.body)?.code === "not_found", gone);
  rows = { ...base(), "note_pairs/everything": [{ tag: "a", weight: 1, extra: true }] };
  errors.length = 0;
  const wide = await get(`/api/notes/${first}/pairs`);
  check("columns: a tuple read whose row has more columns than the tuple's size (SELECT *) fails (503), the log naming the read and the columns",
    wide.status === 503 && errors.some((line) => line.includes('"yumemi":"read.columns","read":"note_pairs/everything","columns":["tag","weight","extra"]')), { wide, errors });

  // ── 3. NULL ─────────────────────────────────────────────────────────────────
  const nullCase = async (name, patch, read, named) => {
    rows = { ...base(), ...patch };
    errors.length = 0;
    const reply = await get(`/api/notes/${first}/pairs`);
    check(name, reply.status === 503 && errors.some((line) => line.includes(`"yumemi":"read.columns","read":"${read}","null":${JSON.stringify(named)}`)), { reply, errors });
  };
  await nullCase("null: a tuple row whose value type field's column is NULL fails (503), naming the position and the column (no \"null\")",
    { "note_pairs/counts": [{ id: first, title: null, count: 2 }] }, "note_pairs/counts", ["#2 title"]);
  await nullCase("null: a tuple row whose Int field's column is NULL (an aggregate over no row) fails (503) (no silent 0)",
    { "note_pairs/counts": [{ id: first, title: "one", count: 2 }, { id: second, title: "two", count: null }] }, "note_pairs/counts", ["#3 count"]);
  await nullCase("null: a tuple row whose Bool and List fields are NULL fails (503) (no false, no [])",
    { "note_pairs/summary": [{ total: 2, newest: null, any: null, mean: 1 }], "note_pairs/labelled": [{ label: "x", longest: null, titles: null }] }, "note_pairs/labelled", ["#3 titles"]);
  await nullCase("null: a bare tuple whose Bool field's column is NULL fails (503)",
    { "note_pairs/summary": [{ total: 2, newest: null, any: null, mean: 1 }] }, "note_pairs/summary", ["#3 any"]);
  await nullCase("null: a tuple's List field holding a NULL item (array_agg over a LEFT JOIN) fails (503), naming the position",
    { "note_pairs/labelled": [{ label: "x", longest: 1, titles: ["one", null] }] }, "note_pairs/labelled", ["#3[]"]);
  rows = { ...base(), "note_pairs/labelled": [{ label: "x", longest: null, titles: [] }], "note_pairs/summary": [{ total: 0, newest: null, any: false, mean: 0 }] };
  const optional = parse((await get(`/api/notes/${first}/pairs`)).body);
  check("null: NULL in the Option fields of a tuple is None (the read answers 200)",
    JSON.stringify(optional?.labelled) === JSON.stringify(["x", null, []]) && JSON.stringify(optional?.summary) === JSON.stringify([0, null, false, 0]), optional);
} finally {
  console.error = original;
}

console.log(out.join("\n"));
process.exit(0);
