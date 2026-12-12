// 0.16.0 B2b ── 手書きの SQL の verb の口の `lock`・`checks`、写しの表の `Key(<Entity>)` と `List(…)`(jsonb の穴)、
// 他の Service から import して呼ぶ口、生成の口の header の hash。`yumemi_016_b2b_test_ffi.mjs` が
// `node test/yumemi_016_b2b_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. `gen/fixtures/manual_lock` を生成・build・束ねて偽の要求を通す:lock の文は Logic の最後に呼んでも transaction の
//    先頭、確かめの文は口の文の直後で `framework.require_rows` に包まれ、穴は口の値の先頭から SQL の `$n` の数だけ
// 2. 確かめが落ちた(P0001)要求は業務の失敗 `<符号>`(422)で、冪等の記録は残らない。40P01 の transaction はやり直す
// 3. header の hash は `server.verbs` の行を替えると変わり、替えなければ変わらない
// 4. 宣言しない app(notes・article・cms)と B2a の fixture の生成物は commit した fixture / B2a の形と変わらない
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";
import { primeFingerprint } from "./yumemi_hex_quiet.mjs";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers")
      return { url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {}", shortCircuit: true };
    return next(specifier, context);
  },
});

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "b2b-fx");
const app = path.join(work, "manual_lock");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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
prepare("manual_lock", app, "manual_lock");
const generated = run(process.execPath, [runner, app, app], root, "gen.txt");
check("generate: the app with lock, checks, Key and List mouths generates (exit 0)", generated.status === 0, generated.text.slice(-400));
const edit = fs.readFileSync(path.join(app, "src/gen/verbs/note_edit.gleam"), "utf8");
check("generate: Key(<Entity>) is er.Key of the Entity type, List(…) and Option(List(…)) keep the element's Gleam type",
  edit.includes("pub fn tag(\n  note: Key(Note),\n  tags: List(String),\n  ids: Option(List(NoteId)),\n) -> Verb(Nil) {")
  && edit.includes("pub fn hold(note: Key(Note)) -> Verb(Nil) {"), edit);
check("generate: the imports are entity/<module> and yumemi/er for Key, the element's module for List",
  edit.includes("import entity/note.{type Note}\nimport gen/types/note_id.{type NoteId}\nimport gleam/option.{type Option}\nimport yumemi/er.{type Key}\nimport yumemi/io.{type Context, type Promise}\nimport yumemi/verb.{type Verb}\n"), edit);
const header = edit.split("\n")[0];
check("generate: the header names the Service and server.verbs as its input",
  /^\/\/\/\/ GENERATED from service\.note_edit \+ server\.verbs\(note_edit\) \[sha256:[0-9a-f]{12}\] — do not edit$/.test(header), header);
const runtimeText = fs.readFileSync(path.join(app, "src/gen/runtime.mjs"), "utf8");
check("generate: the table row has the Key hole as text, List holes as ['ja',i] (['ja',i,'<value type>'] for value types), lock:true and checks [[key, code, holes]]",
  runtimeText.includes(" 'note_edit/tag':{key:'note_edit/tag',tuple:true,params:[['a',0,null],['ja',1],['ja',2,'note_id'],['at']],checks:[['note_edit/tag_missing','tag_missing',2]]},\n")
  && runtimeText.includes(" 'note_edit/hold':{key:'note_edit/hold',tuple:false,params:[['a',0,null]],lock:true,checks:[['note_edit/note_gone','note_gone',1]]},\n"), runtimeText.slice(0, 1600));
check("generate: the check SQL reaches sql.mjs under <service>/<name>",
  fs.readFileSync(path.join(app, "src/gen/sql.mjs"), "utf8").includes('"note_edit/tag_missing": "-- ★ 入れた札が読めるかの確かめ'));

primeFingerprint(app);
let built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
for (let attempt = 0; attempt < 5 && built.status !== 0 && /rate limit|Hex API/i.test(built.text); attempt += 1) {
  spawnSync("sleep", [String(20 * (attempt + 1))]);
  built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
}
check("build: note_create calls the mouth declared on note_edit by import, and the package compiles", built.status === 0, built.text.slice(-600));

// ── 3. header の hash ──────────────────────────────────────────────────────────
{
  const again = path.join(work, "again");
  const changed = path.join(work, "changed");
  for (const dir of [again, changed]) prepare("manual_lock", dir, path.basename(dir));
  const server = path.join(changed, "src/server.gleam");
  fs.writeFileSync(server, fs.readFileSync(server, "utf8").replace('checks: ["note_gone"]', "checks: []"));
  const a = run(process.execPath, [runner, again, again], root, "gen-again.txt");
  const b = run(process.execPath, [runner, changed, changed], root, "gen-changed.txt");
  const first = (dir) => fs.readFileSync(path.join(dir, "src/gen/verbs/note_edit.gleam"), "utf8").split("\n")[0];
  check("hash: the same declarations give the same header, changing a ManualVerb row (checks) changes it",
    a.status === 0 && b.status === 0 && first(again) === header && first(changed) !== header
    && first(changed).replace(/\[sha256:[0-9a-f]+\]/, "") === header.replace(/\[sha256:[0-9a-f]+\]/, ""), [header, first(again), first(changed)]);
}

const entry = path.join(work, "entry.mjs");
const genDir = path.join(app, "build/dev/javascript/manual_lock/gen");
fs.writeFileSync(entry, `export { dispatch } from ${JSON.stringify("./" + path.relative(work, path.join(genDir, "entry/http.mjs")))};\nexport { makeContext } from ${JSON.stringify("./" + path.relative(work, path.join(genDir, "runtime.mjs")))};\n`);
const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
const bundle = path.join(work, "bundle.mjs");
await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", external: ["cloudflare:workers"], outfile: bundle, logLevel: "silent" });
const { dispatch, makeContext } = await import(pathToFileURL(bundle).href);

const noteId = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const idem = new Map();
const writes = [];
let failCheck = null;
let deadlockOnce = false;
const db = {
  async query(_text, params, key) {
    if (key === "note_edit/root") return [{ id: noteId, title: "old", body: "b", created_at: "2026-11-01T00:00:00Z" }];
    if (key === "framework/idempotency_find") {
      const row = idem.get(params[0] + "\u0000" + params[1]);
      return row ? [{ request_hash: row.request_hash, result: JSON.parse(row.result) }] : [];
    }
    if (key?.startsWith("framework/")) return [];
    throw new Error("unknown " + key);
  },
  async transaction(operations) {
    writes.push([...operations]);
    // 偽の DB の deadlock:`deadlockOnce` なら 1 回目だけ PostgreSQL の 40P01(deadlock_detected)で落ちる
    if (deadlockOnce) { deadlockOnce = false; throw Object.assign(new Error("deadlock detected"), { code: "40P01" }); }
    // 偽の DB の確かめ:`failCheck` の文が在れば、PostgreSQL の RAISE(P0001、文言は符号)で transaction ごと落ちる
    const failing = operations.find((op) => op.key === failCheck);
    if (failing) throw Object.assign(new Error(failing.sql.match(/,'([a-z_0-9]+)'\)\nFROM \(/)?.[1] ?? "?"), { code: "P0001" });
    for (const op of operations) if (op.key === "framework/idempotency_record") idem.set(op.params[0] + "\u0000" + op.params[1], { request_hash: op.params[2], result: op.params[3] });
    return operations.map(() => []);
  },
};
const env = { API_HOST: "api.test", IDEMPOTENCY_HASH_KEY: "k".repeat(40) };
async function send(method, url, payload, headers = {}) {
  const response = await dispatch({
    request: new Request(`https://api.test${url}`, { method, headers: { "content-type": "application/json", origin: "https://api.test", ...headers }, body: JSON.stringify(payload) }),
    env, db, invocation: 1, execution: { waitUntil() {} },
  });
  return { status: response.status, body: await response.text() };
}
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const errors = [];
const original = console.error;
console.error = (...args) => errors.push(args.join(" "));
let wrapped = null;
try {
  // ── 1. 要求 ─────────────────────────────────────────────────────────────────
  const reply = await send("PUT", `/api/notes/${noteId}`, { title: "new", body: "b2" }, { "idempotency-key": "b2b-1" });
  check("request: PUT /api/notes/:id answers 2xx", reply.status < 300 && parse(reply.body)?.id === noteId, reply);
  const ops = writes.flat();
  const keys = ops.map((op) => op.key);
  check("request: the lock statement and its check come first though the Logic calls hold last, then the idempotency record, the writes in the Logic's order with each check right after its mouth",
    writes.length === 1 && JSON.stringify(keys.slice(0, 8)) === JSON.stringify(["note_edit/hold", "note_edit/note_gone", "framework/idempotency_record", "verb/edit_note", "note_edit/tag", "note_edit/tag_missing", "note_edit/tag", "note_edit/tag_missing"]), keys);
  const tags = ops.filter((op) => op.key === "note_edit/tag");
  const audit = ops.find((op) => op.key?.startsWith("framework/audit"));
  check("request: Key(Note) reaches the hole as the key's text, List(String) and Option(List(NoteId)) as jsonb text, None as SQL NULL",
    tags.length === 2 && tags[0].params[0] === noteId && tags[0].params[1] === '["red","blue"]' && tags[0].params[2] === JSON.stringify([noteId.toUpperCase()]) && tags[0].params[3] === audit?.params?.[5]
    && tags[1].params[1] === "[]" && tags[1].params[2] === null, tags.map((op) => op.params));
  const editNote = ops.find((op) => op.key === "verb/edit_note");
  check("request: List(NoteId) passes each element through the hook encode_note_id, the same value a single NoteId reaches the database with",
    editNote?.params?.[0] === noteId.toUpperCase() && tags[0]?.params?.[2] === JSON.stringify([editNote.params[0]]), [editNote?.params, tags[0]?.params]);
  const tagCheck = ops.find((op) => op.key === "note_edit/tag_missing");
  const holdCheck = ops.find((op) => op.key === "note_edit/note_gone");
  check("request: a check takes the mouth's values from the head, as many as its SQL's $n (tag_missing 2, note_gone 1)",
    JSON.stringify(tagCheck?.params) === JSON.stringify([noteId, '["red","blue"]']) && JSON.stringify(holdCheck?.params) === JSON.stringify([noteId]), [tagCheck?.params, holdCheck?.params]);
  wrapped = tagCheck?.sql ?? "";
  check("request: the check SQL is the ★ statement wrapped in framework.require_rows with its name as the code (no row, or a false / NULL first column, raises)",
    wrapped.startsWith("SELECT framework.require_rows(CASE WHEN count(*)>0 AND bool_and(to_jsonb(checked.ok) IS NOT NULL AND to_jsonb(checked.ok)<>'false'::jsonb) THEN 1 ELSE 0 END,'tag_missing')\nFROM (\n-- ★ 入れた札が読めるかの確かめ")
    && wrapped.endsWith("t.tags=$2::jsonb\n) AS checked(ok)"), wrapped);

  // ── 2. 確かめの失敗 ──────────────────────────────────────────────────────────
  writes.length = 0;
  failCheck = "note_edit/tag_missing";
  const failed = await send("PUT", `/api/notes/${noteId}`, { title: "x", body: "y" }, { "idempotency-key": "b2b-2" });
  failCheck = null;
  check("failure: a check that fails answers the business failure named by the check (422 tag_missing)", failed.status === 422 && parse(failed.body)?.code === "tag_missing", failed);
  writes.length = 0;
  const retry = await send("PUT", `/api/notes/${noteId}`, { title: "x", body: "y" }, { "idempotency-key": "b2b-2" });
  check("failure: the failed transaction left no idempotency record (the same key runs the Service again and writes)", retry.status < 300 && writes.length === 1 && writes[0].some((op) => op.key === "note_edit/tag"), { retry, writes: writes.map((w) => w.map((op) => op.key)) });
  writes.length = 0;
  failCheck = "note_edit/note_gone";
  const gone = await send("PUT", `/api/notes/${noteId}`, { title: "x", body: "y" });
  failCheck = null;
  check("failure: the lock's check fails the same way (422 note_gone)", gone.status === 422 && parse(gone.body)?.code === "note_gone", gone);

  // ── deadlock のやり直し ────────────────────────────────────────────────────────
  writes.length = 0;
  deadlockOnce = true;
  const deadlocked = await send("PUT", `/api/notes/${noteId}`, { title: "x", body: "y" }, { "idempotency-key": "b2b-3" });
  check("retry: a transaction that fails with 40P01 (deadlock_detected) runs again like 40001, and the request answers 2xx",
    deadlocked.status < 300 && writes.length === 2 && JSON.stringify(writes[0].map((op) => op.key)) === JSON.stringify(writes[1].map((op) => op.key)), { deadlocked, writes: writes.map((w) => w.map((op) => op.key)) });

  // ── 他の Service から import した口 ──────────────────────────────────────────
  writes.length = 0;
  const created = await send("POST", "/api/notes", { title: "t", body: "b" });
  const createOps = writes.flat();
  const insert = createOps.find((op) => op.key === "verb/create_note");
  const tag = createOps.find((op) => op.key === "note_edit/tag");
  check("import: note_create stages note_edit's mouth (row note_edit/tag) after the create, keyed by the new id, with its check",
    created.status < 300 && insert && tag && createOps.indexOf(insert) < createOps.indexOf(tag) && tag.params[0] === insert.params[0] && uuid.test(String(tag.params[0]))
    && tag.params[1] === '["new"]' && createOps[createOps.indexOf(tag) + 1]?.key === "note_edit/tag_missing", createOps.map((op) => [op.key, op.params]));

  // ── 2 つの lock(Service の宣言は 1 つまで、runtime は呼びの順に先頭へ並べる)──────────
  const ctx = makeContext({ record: { name: "note_edit" }, db: {}, root: {}, at: "2026-11-12T00:00:00Z", seed: "s", env });
  await ctx.stage("note_edit/tag", [noteId, ["a"], { 0: undefined }]);
  await ctx.stage("note_edit/hold", noteId);
  await ctx.stage("note_edit/hold", "7f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b");
  check("stage: a lock staged after other statements goes before them, after the locks already staged (call order kept)",
    JSON.stringify(ctx.pending.map((op) => [op.key, op.params[0]])) === JSON.stringify([["note_edit/hold", noteId], ["note_edit/note_gone", noteId], ["note_edit/hold", "7f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b"], ["note_edit/note_gone", "7f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b"], ["note_edit/tag", noteId], ["note_edit/tag_missing", noteId]]),
    ctx.pending.map((op) => [op.key, op.params]));
} finally {
  console.error = original;
}
check("request: nothing logged as unavailable", !errors.some((line) => line.includes("unavailable")), errors);
fs.writeFileSync(path.join(work, "check.sql"), wrapped ?? "");

// ── 4. 宣言しない app と B2a の fixture ──────────────────────────────────────────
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
    check(`unchanged: ${name} (no server.verbs) generates byte-identical to the committed fixture (${after.length} files)`,
      result.status === 0 && differ.length === 0 && missing.length === 0 && after.length > 20, JSON.stringify({ status: result.status, differ, missing }));
  }
  // B2a の fixture(lock・checks の無い口)の表の行は B2a の形のまま(`lock`・`checks` の欄を足さない)
  const b2a = path.join(work, "manual_verb");
  fs.cpSync(path.join(root, "gen/fixtures/manual_verb"), b2a, { recursive: true });
  const result = run(process.execPath, [runner, b2a, b2a], root, "gen-manual_verb.txt");
  const table = fs.readFileSync(path.join(b2a, "src/gen/runtime.mjs"), "utf8");
  check("unchanged: B2a's mouths without lock and checks keep the B2a table rows",
    result.status === 0 && table.includes(" 'note_edit/touch':{key:'note_edit/touch',tuple:true,params:[['a',0,'note_id'],['at'],['a',1,'note_title'],['id'],['a',2,null],['a',3,null]]},\n")
    && table.includes(" 'note_create/stamp':{key:'note_create/stamp',tuple:false,params:[['at'],['id']]},\n"), table.slice(0, 1200));
}

console.log(out.join("\n"));
process.exit(0);
