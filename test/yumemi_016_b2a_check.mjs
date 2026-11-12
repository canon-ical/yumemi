// 0.16.0 B2a ── 手書きの SQL の verb の口(`server.verbs` の `ManualVerb`)と、C1・B3 のゲート 2 の P1 の残り。
// `yumemi_016_b2a_test_ffi.mjs` が `node test/yumemi_016_b2a_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. `gen/fixtures/manual_verb` を生成・build・束ねて偽の要求を通す:生成の口の字、runtime の表の行、`At` に要求の at、
//    `NewKey` に `new_<entity>()` と同じ通し番号の id、生成の verb と同じ transaction に呼びの順で積む
// 2. 冪等:同じ seed で積み直すと同じ id、冪等キーの再投稿は記録した応答(同じ id)を返し、書きを積み直さない
// 3. `labeledHmac`:`SECRET_HMAC` が 32 字より短くても断らず、isolate に 1 度だけ名と長さの警告(値を含めない)
// 4. `connectorFailureDiagnostic`:`http_status` は 400〜599 だけ(aws の口の `read_failed` が 200 を持つ)
// 5. 宣言しない app(notes・article・cms)の生成物は commit した fixture と 1 字も変わらない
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
const work = path.join(root, "build", "b2a-fx");
const app = path.join(work, "manual_verb");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const load = (file) => import(pathToFileURL(path.join(gleamBuild, file)).href);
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

// ── 1. 生成 ─────────────────────────────────────────────────────────────────────
fs.cpSync(path.join(root, "gen/fixtures/manual_verb"), app, { recursive: true });
const face = path.join(root, "gen/fixtures/article/public");
const absolute = (text) => text.replaceAll('path = "../../../.."', `path = ${JSON.stringify(root)}`);
fs.writeFileSync(path.join(app, "gleam.toml"), absolute(fs.readFileSync(path.join(face, "gleam.toml"), "utf8")).replace('name = "public"', 'name = "manual_verb"'));
fs.writeFileSync(path.join(app, "manifest.toml"), absolute(fs.readFileSync(path.join(face, "manifest.toml"), "utf8")));

const generated = run(process.execPath, [runner, app, app], root, "gen.txt");
check("generate: the app with server.verbs generates (exit 0)", generated.status === 0, generated.text.slice(-400));
const edit = fs.readFileSync(path.join(app, "src/gen/verbs/note_edit.gleam"), "utf8");
const create = fs.readFileSync(path.join(app, "src/gen/verbs/note_create.gleam"), "utf8");
check("generate: the mouth takes the visible args in declared order with their Gleam types; At and NewKey are not args",
  edit.includes("pub fn touch(\n  id: NoteId,\n  title: NoteTitle,\n  memo: Option(String),\n  count: Int,\n) -> Verb(Nil) {")
  && edit.includes('stage(ctx, "note_edit/touch", #(id, title, memo, count))'), edit);
check("generate: one visible arg is passed alone, none is Nil",
  edit.includes("pub fn stamp(id: NoteId) -> Verb(Nil) {") && edit.includes('stage(ctx, "note_edit/stamp", id)')
  && create.includes("pub fn stamp() -> Verb(Nil) {") && create.includes('stage(ctx, "note_create/stamp", Nil)'), create);
check("generate: the imports are the value types' modules (and gleam/option for Option), the FFI is operations_ffi.stage",
  edit.includes("import gen/types/note_id.{type NoteId}\nimport gen/types/note_title.{type NoteTitle}\nimport gleam/option.{type Option}\nimport yumemi/io.{type Context, type Promise}\nimport yumemi/verb.{type Verb}\n")
  && edit.includes('@external(javascript, "../operations_ffi.mjs", "stage")'), edit);
const runtimeText = fs.readFileSync(path.join(app, "src/gen/runtime.mjs"), "utf8");
check("generate: the runtime table has one row per mouth, keyed <service>/<name>, the SQL key <service>/<query>, holes in args order",
  runtimeText.includes(" 'note_edit/touch':{key:'note_edit/touch',tuple:true,params:[['a',0,'note_id'],['at'],['a',1,'note_title'],['id'],['a',2,null],['a',3,null]]},\n")
  && runtimeText.includes(" 'note_edit/stamp':{key:'note_edit/stamp',tuple:false,params:[['id'],['a',0,'note_id'],['at']]},\n")
  && runtimeText.includes(" 'note_create/stamp':{key:'note_create/stamp',tuple:false,params:[['at'],['id']]},\n")
  && runtimeText.includes("const manualVerbs={names:new Set([]),stage:()=>{throw new Error('no manual verb')}};"), runtimeText.slice(0, 1600));
check("generate: the ★ SQL reaches sql.mjs under the same key", fs.readFileSync(path.join(app, "src/gen/sql.mjs"), "utf8").includes('"note_edit/touch": "-- ★ 題を直した印を 1 行。'));

primeFingerprint(app);
let built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
for (let attempt = 0; attempt < 5 && built.status !== 0 && /rate limit|Hex API/i.test(built.text); attempt += 1) {
  spawnSync("sleep", [String(20 * (attempt + 1))]);
  built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
}
check("build: the Services that call the generated mouths compile as a Gleam package", built.status === 0, built.text.slice(-600));

const entry = path.join(work, "entry.mjs");
const genDir = path.join(app, "build/dev/javascript/manual_verb/gen");
fs.writeFileSync(entry, `export { dispatch } from ${JSON.stringify("./" + path.relative(work, path.join(genDir, "entry/http.mjs")))};\nexport { makeContext, seededId } from ${JSON.stringify("./" + path.relative(work, path.join(genDir, "runtime.mjs")))};\n`);
const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
const bundle = path.join(work, "bundle.mjs");
await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", external: ["cloudflare:workers"], outfile: bundle, logLevel: "silent" });
const { dispatch, makeContext, seededId } = await import(pathToFileURL(bundle).href);

const noteId = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const idem = new Map();
const writes = [];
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
    for (const op of operations) if (op.key === "framework/idempotency_record") idem.set(op.params[0] + "\u0000" + op.params[1], { request_hash: op.params[2], result: op.params[3] });
    writes.push([...operations]);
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
try {
  const reply = await send("PUT", `/api/notes/${noteId}`, { title: "new", body: "b2", memo: "m" });
  const body = parse(reply.body);
  check("request: PUT /api/notes/:id answers 2xx with the mark", reply.status < 300 && body !== null && uuid.test(String(body.mark)), reply);
  const ops = writes.flat();
  const keys = ops.map((op) => op.key);
  const at = (key) => keys.indexOf(key);
  check("request: one transaction, the generated verb and the two mouths in the Logic's order",
    writes.length === 1 && at("verb/edit_note") >= 0 && at("verb/edit_note") < at("note_edit/touch") && at("note_edit/touch") < at("note_edit/stamp"), keys);
  const touch = ops.find((op) => op.key === "note_edit/touch");
  const stamp = ops.find((op) => op.key === "note_edit/stamp");
  const audit = ops.find((op) => op.key?.startsWith("framework/audit"));
  const requestSeed = audit?.params?.[0];
  const requestAt = audit?.params?.[5];
  check("request: the holes are in args order with the values encoded (id, at, title, new id, Some(memo) as text, Int)",
    touch?.params?.length === 6 && touch.params[0] === noteId && touch.params[2] === "new" && touch.params[4] === "m" && touch.params[5] === 3, touch?.params);
  check("request: yumemi.At is the request's at (the same at as the audit row)", typeof requestAt === "string" && touch?.params?.[1] === requestAt && stamp?.params?.[2] === requestAt, { touch: touch?.params, stamp: stamp?.params, requestAt });
  if (requestSeed && touch && stamp && body) {
    const series = await Promise.all([0, 1, 2].map((n) => seededId(requestSeed, n)));
    check("request: yumemi.NewKey takes the request's id series shared with new_<entity>() (touch 0, new_note 1, stamp 2)",
      touch.params[3] === series[0] && body.mark === series[1] && stamp.params[0] === series[2], { touch: touch.params[3], mark: body.mark, stamp: stamp.params[0], series });
  }
  const none = await send("PUT", `/api/notes/${noteId}`, { title: "n2", body: "b3", memo: null });
  const touchNone = writes.at(-1)?.find((op) => op.key === "note_edit/touch");
  check("request: None reaches the hole as SQL NULL", none.status < 300 && touchNone?.params?.[4] === null, { none, params: touchNone?.params });
  writes.length = 0;
  const created = await send("POST", "/api/notes", { title: "t", body: "b" });
  const createOps = writes.flat();
  const createStamp = createOps.find((op) => op.key === "note_create/stamp");
  const insert = createOps.find((op) => op.key === "verb/create_note");
  check("request: a mouth with no visible args (note_create.stamp) gets at and the next id after the create's id",
    created.status < 300 && createStamp?.params?.length === 2 && typeof createStamp.params[0] === "string" && uuid.test(String(createStamp.params[1])) && createStamp.params[1] !== insert?.params?.[0]
    && createOps.findIndex((op) => op === insert) < createOps.findIndex((op) => op === createStamp), createOps.map((op) => [op.key, op.params]));

  // ── 2. 冪等 ─────────────────────────────────────────────────────────────────
  const seed = "0b6a3c52-6f0e-4c8e-9a43-2a6c1d3f9e01";
  const stageOnce = async () => {
    const ctx = makeContext({ record: { name: "note_edit" }, db: {}, root: {}, at: "2026-11-12T00:00:00Z", seed, env });
    await ctx.stage("note_edit/touch", [noteId, "t", { value: "m" }, 1]);
    await ctx.newId("note_id");
    await ctx.stage("note_edit/stamp", noteId);
    return [ctx.pending[0].params[3], ctx.pending[1].params[0]];
  };
  const first = await stageOnce();
  const again = await stageOnce();
  const series = await Promise.all([0, 1, 2].map((n) => seededId(seed, n)));
  check("idempotent: staging again with the same seed gives the same NewKey ids, on B3's newId series (0, newId 1, 2)",
    first.every((id, n) => id === again[n]) && first[0] === series[0] && first[1] === series[2], { first, again, series });
  writes.length = 0;
  const keyed = { "idempotency-key": "b2a-replay-1" };
  const one = await send("PUT", `/api/notes/${noteId}`, { title: "k", body: "kb", memo: "m" }, keyed);
  const wrote = writes.length;
  const two = await send("PUT", `/api/notes/${noteId}`, { title: "k", body: "kb", memo: "m" }, keyed);
  check("idempotent: a replay with the same Idempotency-Key returns the recorded response (the same mark) and stages nothing again",
    one.status < 300 && two.status === one.status && parse(two.body)?.mark === parse(one.body)?.mark && uuid.test(String(parse(one.body)?.mark)) && writes.length === wrote, { one, two, wrote, now: writes.length });
} finally {
  console.error = original;
}
check("request: nothing logged as unavailable", !errors.some((line) => line.includes("unavailable")), errors);

// ── 3. labeledHmac の短い鍵 ───────────────────────────────────────────────────
{
  const { runtime } = await load("server/runtime.mjs");
  const spec = { SQL: {}, c: {}, verbs: {}, manualVerbs: { names: new Set() }, reads: {}, connectors: {}, apiKeyLabel: "yumemi.api_key:" };
  const warned = [];
  const warn = console.warn;
  console.warn = (...args) => warned.push(args.join(" "));
  try {
    const long = "L".repeat(32);
    const a = runtime(spec);
    const okLong = await a.labeledHmac({ SECRET_HMAC: long }, "label:", "x");
    check("hmac: a 32-character key signs with no warning", /^[0-9a-f]{64}$/.test(okLong) && warned.length === 0, warned);
    const short = "short-secret-value";
    const s1 = await a.labeledHmac({ SECRET_HMAC: short }, "label:", "x");
    const s2 = await a.labeledHmac({ SECRET_HMAC: short }, "label:", "y");
    const s3 = await runtime(spec).labeledHmac({ SECRET_HMAC: short }, "label:", "x");
    check("hmac: a short key is not refused (the stored images still match: same key, same label, same digest)", /^[0-9a-f]{64}$/.test(s1) && s1 === s3 && s1 !== s2);
    check("hmac: the warning is one line per isolate (two calls and a second runtime() still give 1)", warned.length === 1, warned);
    const line = parse(warned[0] ?? "") ?? {};
    check("hmac: the warning names SECRET_HMAC and its length, not the value", line.name === "SECRET_HMAC" && line.length === short.length && !warned[0].includes(short) && !warned[0].includes("short-secret"), warned);
  } finally {
    console.warn = warn;
  }

  // ── 4. http_status は 400〜599 だけ ──────────────────────────────────────────
  const rt = runtime(spec);
  const readFailed = rt.connectorFailureDiagnostic("outbox", Object.assign(new Error("sqs SendMessage failed (read)"), { code: "read_failed", status: 200 }));
  check("connector: read_failed with status 200 gives no http_status", readFailed.reason === undefined && readFailed.status === undefined, readFailed);
  const fetch200 = rt.connectorFailureDiagnostic("outbox", new Error("x fetch failed (200)"));
  const fetch302 = rt.connectorFailureDiagnostic("outbox", Object.assign(new Error("boom"), { status: 302 }));
  check("connector: 2xx and 3xx from the message or cause.status give no http_status", fetch200.status === undefined && fetch302.status === undefined, [fetch200, fetch302]);
  const edges = [400, 404, 599].map((status) => rt.connectorFailureDiagnostic("outbox", Object.assign(new Error("boom"), { status })).status);
  const outside = [399, 600].map((status) => rt.connectorFailureDiagnostic("outbox", Object.assign(new Error("boom"), { status })).status);
  check("connector: 400, 404 and 599 are kept, 399 and 600 are not", edges.join() === "400,404,599" && outside.every((status) => status === undefined), { edges, outside });
}

// ── 5. 宣言しない app の生成物 ─────────────────────────────────────────────────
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
}

console.log(out.join("\n"));
process.exit(0);
