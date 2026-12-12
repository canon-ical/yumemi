// 0.16.0 B1a ── 行の写しを生成器が書く読み(`server.reads` の `Read`、returns が Entity)。`yumemi_016_b1a_test_ffi.mjs` が
// `node test/yumemi_016_b1a_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. `gen/fixtures/typed_read` を生成・build・束ねて偽の要求を通す:`List(e.E)`・`Option(e.E)`・`e.E` の 3 つの形が codec の
//    Entity の decoder で写り、`Column` の列(`body_text`)が欄 `body` に入る。穴は args の順で、`List(NoteId)` の要素は
//    hook `encode_note_id` を通る
// 2. `e.E` の 0 行は 404 `not_found`、decoder の読む列が行に欠ければ列を名指して落ちる(`SELECT *` の読み)
// 3. header の hash は `server.reads` の `Read` の行を替えると変わり、替えなければ変わらない
// 4. 宣言しない app(notes・article・cms)の生成物は commit した fixture と変わらない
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
const work = path.join(root, "build", "b1a-fx");
const app = path.join(work, "typed_read");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000 });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, text };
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
prepare("typed_read", app, "typed_read");
const generated = run(process.execPath, [runner, app, app], root, "gen.txt");
check("generate: the app with Read of List(e.E), Option(e.E) and e.E generates (exit 0)", generated.status === 0, generated.text.slice(-400));
const mouths = fs.readFileSync(path.join(app, "src/gen/reads/note_list.gleam"), "utf8");
check("generate: the mouths take the args by the copy table's Gleam types and hand the declared returns to then",
  mouths.includes("pub fn recent(\n  title title: Option(NoteTitle),\n  then then: fn(List(note.Note)) -> Step(out, err, state),\n) -> Step(out, err, state) {\n  step.read(fn(ctx) { query(ctx, \"note_list\", \"recent\", title) }, then)\n}\n")
  && mouths.includes("pub fn latest(\n  ids ids: List(NoteId),\n  after after: Datetime,\n  then then: fn(Option(note.Note)) -> Step(out, err, state),\n) -> Step(out, err, state) {\n  step.read(fn(ctx) { query(ctx, \"note_list\", \"latest\", #(ids, after)) }, then)\n}\n")
  && mouths.includes("pub fn one(\n  note note: Key(Note),\n  then then: fn(note.Note) -> Step(out, err, state),\n) -> Step(out, err, state) {"), mouths);
check("generate: the imports of the args' types and Option come from the generator, one line per module (entity/note once)",
  mouths.includes("\nimport entity/note.{type Note}\nimport gen/root/note_list.{type Root}\nimport gen/types/note_id.{type NoteId}\nimport gen/types/note_title.{type NoteTitle}\nimport gleam/option.{type Option}\nimport yumemi/er.{type Key}\nimport yumemi/io.{type Context, type Promise}\nimport yumemi/step.{type Step}\nimport yumemi/time.{type Datetime}\n\n"), mouths.slice(0, 600));
const header = mouths.split("\n")[0];
check("generate: the header names the Service and server.reads as its input",
  /^\/\/\/\/ GENERATED from service\.note_list \+ server\.reads\(note_list\) \[sha256:[0-9a-f]{12}\] — do not edit$/.test(header), header);
const runtimeText = fs.readFileSync(path.join(app, "src/gen/runtime.mjs"), "utf8");
check("generate: the read table rows carry the holes, the shape over the Entity's decoder and the columns the decoder reads (body as body_text)",
  runtimeText.includes(" 'note_list/recent':{key:'note_list/recent',args:[['enc','note_title']],allow:[],out:['list',['entity','note']],columns:['id','title','body_text','created_at'],nonnull:['id','title','body_text','created_at']},\n")
  && runtimeText.includes(" 'note_list/latest':{key:'note_list/latest',args:[['json','note_id'],['enc']],allow:[],out:['option',['entity','note']],columns:['id','title','body_text','created_at'],nonnull:['id','title','body_text','created_at']},\n")
  && runtimeText.includes(" 'note_list/one':{key:'note_list/one',args:[['enc']],allow:[],out:['single',['entity','note']],columns:['id','title','body_text','created_at'],nonnull:['id','title','body_text','created_at']},\n"), runtimeText.slice(0, 1600));
check("generate: the decoder reads the body from body_text (storage Column)",
  fs.readFileSync(path.join(app, "src/gen/codec.mjs"), "utf8").includes("r.body_text"));
check("generate: the ★ SQL reaches sql.mjs under <service>/<query>",
  fs.readFileSync(path.join(app, "src/gen/sql.mjs"), "utf8").includes('"note_list/one": "-- ★ 鍵の覚え書き 1 件'));

let built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
for (let attempt = 0; attempt < 5 && built.status !== 0 && /rate limit|Hex API/i.test(built.text); attempt += 1) {
  spawnSync("sleep", [String(20 * (attempt + 1))]);
  built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
}
check("build: the Service calls the three generated mouths and the package compiles", built.status === 0, built.text.slice(-600));

// ── 3. header の hash ──────────────────────────────────────────────────────────
{
  const again = path.join(work, "again");
  const changed = path.join(work, "changed");
  for (const dir of [again, changed]) prepare("typed_read", dir, path.basename(dir));
  const server = path.join(changed, "src/server.gleam");
  fs.writeFileSync(server, fs.readFileSync(server, "utf8").replace('args: [#("note", "Key(Note)")]', 'args: [#("key", "Key(Note)")]'));
  const service = path.join(changed, "src/service/note_list.gleam");
  fs.writeFileSync(service, fs.readFileSync(service, "utf8").replace("reads.one(note: ", "reads.one(key: "));
  const a = run(process.execPath, [runner, again, again], root, "gen-again.txt");
  const b = run(process.execPath, [runner, changed, changed], root, "gen-changed.txt");
  const first = (dir) => fs.readFileSync(path.join(dir, "src/gen/reads/note_list.gleam"), "utf8").split("\n")[0];
  check("hash: the same declarations give the same header, changing a Read row (an arg's name) changes it",
    a.status === 0 && b.status === 0 && first(again) === header && first(changed) !== header
    && first(changed).replace(/\[sha256:[0-9a-f]+\]/, "") === header.replace(/\[sha256:[0-9a-f]+\]/, ""), [header, first(again), first(changed)]);
}

const entry = path.join(work, "entry.mjs");
const genDir = path.join(app, "build/dev/javascript/typed_read/gen");
fs.writeFileSync(entry, `export { dispatch } from ${JSON.stringify("./" + path.relative(work, path.join(genDir, "entry/http.mjs")))};\n`);
const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
const bundle = path.join(work, "bundle.mjs");
await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", external: ["cloudflare:workers"], outfile: bundle, logLevel: "silent" });
const { dispatch } = await import(pathToFileURL(bundle).href);

const first = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const second = "7f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const note = (id, title, at) => ({ id, title, body_text: `body of ${title}`, created_at: at });
const calls = [];
let rows = {};
const db = {
  async query(_text, params, key) {
    if (key?.startsWith("note_list/")) { calls.push([key, params]); return rows[key] ?? []; }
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
try {
  // ── 1. 要求 ─────────────────────────────────────────────────────────────────
  rows = {
    "note_list/recent": [note(second, "two", "2026-11-12T01:00:00Z"), note(first, "one", "2026-11-11T01:00:00Z")],
    "note_list/latest": [note(second, "two", "2026-11-12T01:00:00Z")],
    // `SELECT n.*` の行は表の列を全部持つ(欄でない列 phase は写しに出ない)
    "note_list/one": [{ ...note(first, "one", "2026-11-11T01:00:00Z"), phase: "draft" }],
  };
  const reply = await get(`/api/notes?id=${first}`);
  const body = parse(reply.body);
  check("request: GET /api/notes answers 200 through the three reads", reply.status === 200 && body !== null, reply);
  check("request: List(note.Note) is every row through the Entity's decoder, the body from body_text",
    JSON.stringify(body?.recent) === JSON.stringify([
      { id: second, title: "two", body: "body of two", created_at: "2026-11-12T01:00:00Z" },
      { id: first, title: "one", body: "body of one", created_at: "2026-11-11T01:00:00Z" },
    ]), body?.recent);
  check("request: Option(note.Note) is the first row as Some, e.E is the one row (a column outside the Entity is not copied)",
    body?.latest?.id === second && body?.latest?.body === "body of two" && body?.one?.id === first && body?.one?.title === "one" && !("phase" in (body?.one ?? {})), body);
  const params = Object.fromEntries(calls.map(([key, value]) => [key, value]));
  check("request: the holes follow args — None as NULL, List(NoteId) as jsonb text through encode_note_id per element, the Datetime as its text, Key(Note) as the key's text",
    JSON.stringify(params["note_list/recent"]) === JSON.stringify([null])
    && params["note_list/latest"]?.[0] === JSON.stringify([first.toUpperCase()]) && /^\d{4}-\d\d-\d\dT/.test(String(params["note_list/latest"]?.[1]))
    && JSON.stringify(params["note_list/one"]) === JSON.stringify([first]), params);
  calls.length = 0;
  const titled = await get(`/api/notes?id=${first}&title=one`);
  check("request: Some(title) reaches the hole as the value", titled.status === 200 && JSON.stringify(calls.find(([key]) => key === "note_list/recent")?.[1]) === JSON.stringify(["one"]), [titled, calls]);
  rows["note_list/latest"] = [];
  const none = parse((await get(`/api/notes?id=${first}`)).body);
  check("request: Option(note.Note) with no row is None", none !== null && none.latest === null && none.one?.id === first, none);

  // ── 2. 0 行と欠けた列 ─────────────────────────────────────────────────────────
  rows["note_list/one"] = [];
  const gone = await get(`/api/notes?id=${first}`);
  check("single: e.E with no row answers 404 not_found (no empty value)", gone.status === 404 && parse(gone.body)?.code === "not_found", gone);
  rows["note_list/one"] = [{ id: first, title: "one", created_at: "2026-11-11T01:00:00Z" }];
  errors.length = 0;
  const short = await get(`/api/notes?id=${first}`);
  check("columns: a row without a column the decoder reads (SELECT * of a table without body_text) fails (503), the log naming the read and the column",
    short.status === 503 && errors.some((line) => line.includes('"yumemi":"read.columns","read":"note_list/one","missing":["body_text"]')), { short, errors });

  // ── 2b. NULL の列(B1c、B1b のゲート 2 の P1-1)──────────────────────────────────
  rows["note_list/one"] = [note(first, "one", "2026-11-11T01:00:00Z")];
  rows["note_list/recent"] = [note(second, "two", "2026-11-12T01:00:00Z"), { ...note(first, "one", "2026-11-11T01:00:00Z"), title: null }];
  errors.length = 0;
  const nulled = await get(`/api/notes?id=${first}`);
  check("null: an Entity row whose column of a field that is not an Option is NULL (the second row of a list) fails (503), the log naming the read and the column",
    nulled.status === 503 && errors.some((line) => line.includes('"yumemi":"read.columns","read":"note_list/recent","null":["title"]')), { nulled, errors });
} finally {
  console.error = original;
}

// ── 4. 宣言しない app ─────────────────────────────────────────────────────────
{
  // commit した article・cms の src/gen/reads は基点の生成器でも違う(B2b の check と同じく外し、全 fixture の基点との 1 字比べは便の results)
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
