// 0.16.0 B1b ── 行の写しを生成器が書く読み(`server.reads` の `Read`、returns がアプリの record と値型)。
// `yumemi_016_b1b_test_ffi.mjs` が `node test/yumemi_016_b1b_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. `gen/fixtures/typed_record` を生成・build・束ねて偽の要求を通す:record(`List(digest.Row)` は別名、`Option(Digest)`)
//    は欄の名で列を引き、欄の型(値型・Int・Float・Bool・Option・List・Key・Date・PartyId)を写す。値型(`Int`・
//    `List(NoteTitle)`・`Option(note_title.NoteTitle)`・`Datetime`)は 1 列を写す
// 2. 値型の `e` の 0 行は 404、`Option(値型)` は行が無いか列が NULL なら None。値型の行の列が 2 つなら、record の行に欄の
//    列が無ければ、列を名指して落ちる
// 3. header の hash は `Read` の行を替えると変わる
// 4. 全部の読みを `ManualRead` に戻しても(同じ module の import が 2 行になる形)build が通る(B1a のゲート 2 の P1-2)
// 5. 宣言しない app(notes・article・cms)の生成物は commit した fixture と変わらない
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
const work = path.join(root, "build", "b1b-fx");
const app = path.join(work, "typed_record");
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
const prepare = (fixture, dir, name) => {
  fs.cpSync(path.join(root, "gen/fixtures", fixture), dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "gleam.toml"), absolute(fs.readFileSync(path.join(face, "gleam.toml"), "utf8")).replace('name = "public"', `name = "${name}"`));
  fs.writeFileSync(path.join(dir, "manifest.toml"), absolute(fs.readFileSync(path.join(face, "manifest.toml"), "utf8")));
};

// ── 1. 生成 ─────────────────────────────────────────────────────────────────────
prepare("typed_record", app, "typed_record");
const generated = run(process.execPath, [runner, app, app], root, "gen.txt");
check("generate: the app with Read of app records and value types generates (exit 0)", generated.status === 0, generated.text.slice(-600));
const mouths = fs.readFileSync(path.join(app, "src/gen/reads/note_stats.gleam"), "utf8");
check("generate: the mouths hand the declared returns to then (record, alias, value types)",
  mouths.includes("  then then: fn(List(digest.Row)) -> Step(out, err, state),\n")
  && mouths.includes("  then then: fn(Option(Digest)) -> Step(out, err, state),\n")
  && mouths.includes("  then then: fn(Int) -> Step(out, err, state),\n")
  && mouths.includes("  ids ids: List(NoteId),\n  then then: fn(List(NoteTitle)) -> Step(out, err, state),\n")
  && mouths.includes("  then then: fn(Option(note_title.NoteTitle)) -> Step(out, err, state),\n")
  && mouths.includes("  then then: fn(Datetime) -> Step(out, err, state),\n"), mouths);
check("generate: the imports come one line per module (gen/types/note_title once, Option from the generator)",
  mouths.includes("\nimport digest.{type Digest}\nimport gen/root/note_stats.{type Root}\nimport gen/types/note_id.{type NoteId}\nimport gen/types/note_title.{type NoteTitle}\nimport gleam/option.{type Option}\nimport yumemi/io.{type Context, type Promise}\nimport yumemi/step.{type Step}\nimport yumemi/time.{type Datetime}\n\n"), mouths.slice(0, 600));
const header = mouths.split("\n")[0];
const runtimeText = fs.readFileSync(path.join(app, "src/gen/runtime.mjs"), "utf8");
const digestCopy = "(r,n)=>new rec_digest.Digest(c.parse('note_id',String(r.id)),c.parse('note_title',String(r.title)),c.checked(c.time.datetime(String(c.timeText(r.created_at)))),Number(r.words),Number(r.score),Boolean(r.pinned),c.option(r.tag,v0=>String(v0)),c.parse('note_rank',Number(r.rank)),c.toList((Array.isArray(r.related)?r.related:typeof r.related==='string'?JSON.parse(r.related):[]).map(v0=>c.parse('note_id',String(n(v0,'related[]'))))),c.er.key(String(r.note)),c.option(r.seen_on,v0=>c.checked(c.time.date(c.dateText(v0).slice(0,10)))),c.option(r.labels,v0=>c.toList((Array.isArray(v0)?v0:typeof v0==='string'?JSON.parse(v0):[]).map(v1=>String(n(v1,'labels[]'))))),c.option(r.owner,v0=>c.checked(c.party.parse(String(v0)))))";
const digestColumns = "columns:['id','title','created_at','words','score','pinned','tag','rank','related','note','seen_on','labels','owner'],nonnull:['id','title','created_at','words','score','pinned','rank','related','note']";
check("generate: the record rows copy each field by its name through the copy table, the module imported once",
  runtimeText.includes("\nimport * as rec_digest from '../digest.mjs';\n")
  && runtimeText.includes(` 'note_stats/digests':{key:'note_stats/digests',args:[['enc','note_title']],allow:[],out:['list',['row',${digestCopy}]],${digestColumns}},\n`)
  && runtimeText.includes(` 'note_stats/latest_digest':{key:'note_stats/latest_digest',args:[],allow:[],out:['option',['row',${digestCopy}]],${digestColumns}},\n`), runtimeText.slice(0, 2400));
check("generate: the value rows copy the one column (width:1)",
  runtimeText.includes(" 'note_stats/count':{key:'note_stats/count',args:[],allow:[],out:['single',['row',r=>Number(Object.values(r)[0])]],width:1,nonnull:[0]},\n")
  && runtimeText.includes(" 'note_stats/titles':{key:'note_stats/titles',args:[['json','note_id']],allow:[],out:['list',['row',r=>c.parse('note_title',String(Object.values(r)[0]))]],width:1,nonnull:[0]},\n")
  && runtimeText.includes(" 'note_stats/first_title':{key:'note_stats/first_title',args:[],allow:[],out:['one',['row',r=>c.option(Object.values(r)[0],v0=>c.parse('note_title',String(v0)))]],width:1},\n")
  && runtimeText.includes(" 'note_stats/newest':{key:'note_stats/newest',args:[],allow:[],out:['single',['row',r=>c.checked(c.time.datetime(String(c.timeText(Object.values(r)[0]))))]],width:1,nonnull:[0]},\n"), runtimeText.slice(0, 2400));

const built = build(app, "build.txt");
check("build: the Service calls the six generated mouths and the package compiles", built.status === 0, built.text.slice(-800));

// ── 3. header の hash ──────────────────────────────────────────────────────────
{
  const changed = path.join(work, "changed");
  prepare("typed_record", changed, "changed");
  const server = path.join(changed, "src/server.gleam");
  fs.writeFileSync(server, fs.readFileSync(server, "utf8").replace('returns: "Int",', 'returns: "Float",'));
  const b = run(process.execPath, [runner, changed, changed], root, "gen-changed.txt");
  const first = fs.readFileSync(path.join(changed, "src/gen/reads/note_stats.gleam"), "utf8").split("\n")[0];
  check("hash: changing a Read row (Int to Float) changes the header",
    b.status === 0 && first !== header && first.replace(/\[sha256:[0-9a-f]+\]/, "") === header.replace(/\[sha256:[0-9a-f]+\]/, ""), [header, first]);
}

// ── 4. 全部の読みを ManualRead に戻す(P1-2)──────────────────────────────────────
{
  const back = path.join(work, "back");
  prepare("typed_read", back, "back");
  const server = path.join(back, "src/server.gleam");
  // 第 68 条の文言の「戻す 1 行」の形。recent は module だけ、latest・one は `entity/note.{type Note}` を書く ── 同じ module が 2 行
  const reads = `pub const reads: List(server.ManualRead) = [
  server.ManualRead(service: "note_list", query: "recent", args: [#("title", "Option(NoteTitle)")], returns: "List(note.Note)", imports: ["entity/note", "gleam/option.{type Option}", "gen/types/note_title.{type NoteTitle}"], hook: "read_note_list_recent"),
  server.ManualRead(service: "note_list", query: "latest", args: [#("ids", "List(NoteId)"), #("after", "Datetime")], returns: "Option(note.Note)", imports: ["entity/note.{type Note}", "gleam/option.{type Option}", "gen/types/note_id.{type NoteId}", "yumemi/time.{type Datetime}"], hook: "read_note_list_latest"),
  server.ManualRead(service: "note_list", query: "one", args: [#("note", "Key(Note)")], returns: "note.Note", imports: ["entity/note.{type Note}", "yumemi/er.{type Key}"], hook: "read_note_list_one"),
]`;
  let text = fs.readFileSync(server, "utf8");
  text = text.replace(/pub const reads: List\(server\.ManualRead\) = \[[\s\S]*?\n\]/, reads)
    .replace('server.Hook(name: "encode_note_id", module: "hooks"),', 'server.Hook(name: "encode_note_id", module: "hooks"),\n  server.Hook(name: "read_note_list_recent", module: "hooks"),\n  server.Hook(name: "read_note_list_latest", module: "hooks"),\n  server.Hook(name: "read_note_list_one", module: "hooks"),');
  fs.writeFileSync(server, text);
  fs.appendFileSync(path.join(back, "src/hooks.mjs"), "export async function readNoteListRecent(input, x) { return []; }\nexport async function readNoteListLatest(input, x) { return null; }\nexport async function readNoteListOne(input, x) { return null; }\n");
  const g = run(process.execPath, [runner, back, back], root, "gen-back.txt");
  const backMouths = fs.readFileSync(path.join(back, "src/gen/reads/note_list.gleam"), "utf8");
  const lines = backMouths.split("\n").filter((line) => line.startsWith("import entity/note"));
  check("back: every read back to ManualRead (entity/note and entity/note.{type Note}) generates one import line for the module",
    g.status === 0 && JSON.stringify(lines) === JSON.stringify(["import entity/note.{type Note}"]), [g.status, g.text.slice(-400), lines]);
  const b = build(back, "build-back.txt");
  check("back: the package with every read back to ManualRead compiles (no Duplicate import)", b.status === 0, b.text.slice(-800));
}

const entry = path.join(work, "entry.mjs");
const genDir = path.join(app, "build/dev/javascript/typed_record/gen");
fs.writeFileSync(entry, `export { dispatch } from ${JSON.stringify("./" + path.relative(work, path.join(genDir, "entry/http.mjs")))};\n`);
const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
const bundle = path.join(work, "bundle.mjs");
await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", external: ["cloudflare:workers"], outfile: bundle, logLevel: "silent" });
const { dispatch } = await import(pathToFileURL(bundle).href);

const first = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const second = "7f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const party = "8f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const digest = (id, title, extra = {}) => ({
  id, title, created_at: "2026-11-12T01:00:00Z", words: "42", score: 0.5, pinned: true, tag: null, rank: 7,
  related: JSON.stringify([second]), note: id, seen_on: "2026-11-10T00:00:00Z", labels: ["a", "b"], owner: party, ...extra,
});
const calls = [];
let rows = {};
const db = {
  async query(_text, params, key) {
    if (key?.startsWith("note_stats/")) { calls.push([key, params]); return rows[key] ?? []; }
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
const base = () => ({
  "note_stats/digests": [digest(first, "one"), digest(second, "two", { tag: "x", seen_on: null, labels: null, owner: null, related: [] })],
  // `SELECT n.*` の行は欄でない列も持つ(写しに出ない)
  "note_stats/latest_digest": [{ ...digest(second, "two"), extra_column: "x" }],
  "note_stats/count": [{ count: "3" }],
  "note_stats/titles": [{ title: "one" }, { title: "two" }],
  "note_stats/first_title": [{ first: "one" }],
  "note_stats/newest": [{ created_at: new Date("2026-11-12T01:00:00Z") }],
});
try {
  // ── 1. 要求 ─────────────────────────────────────────────────────────────────
  rows = base();
  const reply = await get(`/api/notes/${first}/stats`);
  const body = parse(reply.body);
  check("request: GET /api/notes/{id}/stats answers 200 through the six reads", reply.status === 200 && body !== null, reply);
  const d = body?.digests ?? [];
  check("request: List(digest.Row) copies each field by its column name (value types, Int from text, Float, Bool, Option None/Some, List from jsonb text and array, Key, Date, PartyId)",
    d.length === 2 && d[0].id === first && d[0].title === "one" && d[0].created_at === "2026-11-12T01:00:00Z" && d[0].words === 42 && d[0].score === 0.5
    && d[0].pinned === true && d[0].tag === null && d[0].rank === 7 && JSON.stringify(d[0].related) === JSON.stringify([second]) && d[0].note === first
    && String(d[0].seen_on).startsWith("2026-11-10") && JSON.stringify(d[0].labels) === JSON.stringify(["a", "b"]) && d[0].owner === party
    && d[1].tag === "x" && d[1].seen_on === null && d[1].labels === null && d[1].owner === null && JSON.stringify(d[1].related) === "[]", d);
  check("request: Option(Digest) is the first row as Some (a column outside the record is not copied)",
    body?.latest?.id === second && body?.latest?.words === 42 && !("extra_column" in (body?.latest ?? {})), body?.latest);
  check("request: the value reads copy the one column whatever its name (Int from count, List(NoteTitle), Option(NoteTitle), Datetime from a Date)",
    body?.count === 3 && JSON.stringify(body?.titles) === JSON.stringify(["one", "two"]) && body?.first_title === "one" && body?.newest === "2026-11-12T01:00:00.000Z", body);
  const params = Object.fromEntries(calls.map(([key, value]) => [key, value]));
  check("request: the holes follow args — None as NULL, List(NoteId) as jsonb text through encode_note_id, no holes for no args",
    JSON.stringify(params["note_stats/digests"]) === JSON.stringify([null]) && params["note_stats/titles"]?.[0] === JSON.stringify([first.toUpperCase()])
    && JSON.stringify(params["note_stats/count"]) === "[]", params);

  // ── 2. 0 行・NULL・列の数 ───────────────────────────────────────────────────────
  rows = { ...base(), "note_stats/first_title": [{ first: null }], "note_stats/latest_digest": [] };
  const nulls = parse((await get(`/api/notes/${first}/stats`)).body);
  check("none: Option(value) with a NULL column is None, Option(record) with no row is None", nulls !== null && nulls.first_title === null && nulls.latest === null, nulls);
  rows = { ...base(), "note_stats/first_title": [] };
  const empty = parse((await get(`/api/notes/${first}/stats`)).body);
  check("none: Option(value) with no row is None", empty !== null && empty.first_title === null, empty);
  rows = { ...base(), "note_stats/newest": [] };
  const gone = await get(`/api/notes/${first}/stats`);
  check("single: a bare value type with no row answers 404 not_found", gone.status === 404 && parse(gone.body)?.code === "not_found", gone);
  rows = { ...base(), "note_stats/count": [{ count: "3", other: 1 }] };
  errors.length = 0;
  const wide = await get(`/api/notes/${first}/stats`);
  check("columns: a value read whose row has two columns fails (503), the log naming the read and the columns",
    wide.status === 503 && errors.some((line) => line.includes('"yumemi":"read.columns","read":"note_stats/count","columns":["count","other"]')), { wide, errors });
  const short = digest(first, "one");
  delete short.labels;
  rows = { ...base(), "note_stats/digests": [short] };
  errors.length = 0;
  const missing = await get(`/api/notes/${first}/stats`);
  check("columns: a record row without a field's column fails (503), the log naming the read and the column",
    missing.status === 503 && errors.some((line) => line.includes('"yumemi":"read.columns","read":"note_stats/digests","missing":["labels"]')), { missing, errors });

  // ── 2b. NULL の列(B1c、B1b のゲート 2 の P1-1)──────────────────────────────────
  // 欄が Option でない列の NULL(LEFT JOIN の集約)は 0・"null"・false・[] にせず、欄を名指して落ちる
  const nullCase = async (name, patch, read, named) => {
    rows = { ...base(), ...patch };
    errors.length = 0;
    const reply = await get(`/api/notes/${first}/stats`);
    check(name, reply.status === 503 && errors.some((line) => line.includes(`"yumemi":"read.columns","read":"${read}","null":${JSON.stringify(named)}`)), { reply, errors });
  };
  await nullCase("null: a record row whose Int field's column is NULL fails (503), naming the field (no silent 0)",
    { "note_stats/digests": [digest(first, "one"), digest(second, "two", { words: null })] }, "note_stats/digests", ["words"]);
  await nullCase("null: a record row whose String value type, Bool and List fields are NULL fails (503), naming each field (no \"null\", false, [])",
    { "note_stats/latest_digest": [digest(second, "two", { title: null, pinned: null, related: null })] }, "note_stats/latest_digest", ["title", "pinned", "related"]);
  await nullCase("null: a record row whose List field holds a NULL item fails (503), naming the field",
    { "note_stats/digests": [digest(first, "one", { related: [second, null] })] }, "note_stats/digests", ["related[]"]);
  await nullCase("null: a bare value read whose one column is NULL fails (503), naming the position and the column (no silent 0)",
    { "note_stats/count": [{ count: null }] }, "note_stats/count", ["#1 count"]);
  await nullCase("null: a List(value) read with a NULL row fails (503)",
    { "note_stats/titles": [{ title: "one" }, { title: null }] }, "note_stats/titles", ["#1 title"]);
  rows = { ...base(), "note_stats/digests": [digest(first, "one", { tag: null, seen_on: null, labels: null, owner: null })] };
  const optional = await get(`/api/notes/${first}/stats`);
  check("null: NULL in the Option fields is None (the read answers 200)", optional.status === 200 && parse(optional.body)?.digests?.[0]?.tag === null, optional);
} finally {
  console.error = original;
}

// ── 5. 宣言しない app ─────────────────────────────────────────────────────────
{
  const skip = (relative) => /(^|\/)(build|node_modules)(\/|$)/.test(relative) || relative.endsWith("gleam.toml") || relative.startsWith("src/gen/reads/");
  const files = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((item) => {
    const full = path.join(dir, item.name);
    const relative = path.relative(base, full);
    if (skip(relative)) return [];
    return item.isDirectory() ? files(full, base) : [relative];
  });
  for (const name of ["notes", "article", "cms"]) {
    const fixture = path.join(root, "gen/fixtures", name);
    const copy = path.join(work, "unchanged", name);
    fs.cpSync(fixture, copy, { recursive: true });
    for (const faceName of ["public", "admin"]) {
      if (!fs.existsSync(path.join(copy, faceName))) continue;
      fs.rmSync(path.join(copy, faceName, "build"), { recursive: true, force: true });
      fs.rmSync(path.join(copy, faceName, "node_modules"), { recursive: true, force: true });
      fs.mkdirSync(path.join(copy, faceName, "node_modules/.bin"), { recursive: true });
      fs.symlinkSync(path.join(root, "node_modules/.bin/esbuild"), path.join(copy, faceName, "node_modules/.bin/esbuild"));
      fs.symlinkSync(path.join(root, "node_modules/esbuild"), path.join(copy, faceName, "node_modules/esbuild"));
      const toml = path.join(copy, faceName, "gleam.toml");
      fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace('path = "../../../.."', `path = ${JSON.stringify(root)}`));
    }
    const result = run(process.execPath, [runner, copy, copy], root, `gen-${name}.txt`);
    const before = files(fixture).sort();
    const after = files(copy).sort();
    // notes の fixture は 0.13.0 の生成物のまま commit してあり、0.15.0 の audit(`audit_entry`)の 2 file が基点の生成器でも違う
    const stale = name === "notes" ? ["db/framework/audit_entry.sql", "src/gen/sql.mjs"] : [];
    const differ = after.filter((file) => !stale.includes(file) && (!before.includes(file) || !fs.readFileSync(path.join(fixture, file)).equals(fs.readFileSync(path.join(copy, file)))));
    const missing = before.filter((file) => !after.includes(file));
    check(`unchanged: ${name} (no server.reads Read) generates byte-identical to the committed fixture (${after.length} files)`,
      result.status === 0 && differ.length === 0 && missing.length === 0 && after.length > 20, JSON.stringify({ status: result.status, differ, missing }));
  }
}

console.log(out.join("\n"));
process.exit(0);
