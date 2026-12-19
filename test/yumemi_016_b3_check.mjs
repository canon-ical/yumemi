// 0.16.0 B3 ── 1 要求で n 個の id(`new_<entity>()`)と、R0・4 便のまとめのゲート 2 の P1 の直し。
// `yumemi_016_b3_test_ffi.mjs` が `node test/yumemi_016_b3_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. `ctx.newId`:通し番号は verb の `auto_key` の id と同じ列(`nextId`)。呼ぶたびに別の id、同じ seed と同じ呼びの順なら同じ id、
//    1 個目は今の `nextId`(= `seededId(seed, 0)`)と同じ値、verb を挟んでも同じ id が 2 度出ない
// 2. `connectorFailureDiagnostic`:aws の口の失敗は `cause.status` から status を取る(`fetch failed (NNN)` の形も出し続ける)
// 3. cron の `eachDue`・`hooked` を走らせて振る舞いを見る(生成の字の確かめでなく)
// 4. codec の framework の module の一覧が `src/yumemi/*.gleam` の構成子を持つ型の module と揃っている
// 5. notes の fixture の写し(note_create の Logic が `key.new_note()` を 3 回呼んでから作る)を生成・build・束ねて偽の要求を通す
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
const work = path.join(root, "build", "b3-fx");
const app = path.join(work, "notes");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const load = (file) => import(pathToFileURL(path.join(gleamBuild, file)).href);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// ── 1. ctx.newId ────────────────────────────────────────────────────────────────
const { runtime } = await load("server/runtime.mjs");
const spec = {
  SQL: { "verb/create": "INSERT", "framework/audit": "AUDIT" },
  // 値型の parse を写す(値は `<型>:<字>` の字で見える)
  c: { parse: (scalar, raw) => `${scalar}:${raw}`, encode: (value) => value },
  roots: {}, actors: {}, manualVerbs: { names: new Set() }, connectors: {}, connectorNames: {}, folds: {}, enqueues: {},
  boundaries: new Set(), relationDecoders: {}, reads: {}, subjects: [], apiKeyLabel: "yumemi.api_key:",
  verbs: { create: { key: "verb/create", tuple: false, params: [["id"], ["f", "title", null]] } },
};
const rt = runtime(spec);
const context = (seed) => rt.makeContext({ record: { name: "note_create" }, db: {}, root: {}, at: "2026-11-12T00:00:00Z", seed });
const seed = "0b6a3c52-6f0e-4c8e-9a43-2a6c1d3f9e01";
const series = await Promise.all([0, 1, 2, 3].map((n) => rt.seededId(seed, n)));
{
  const ctx = context(seed);
  const ids = [await ctx.newId("note_id"), await ctx.newId("note_id"), await ctx.newId("note_id")];
  check("newId: 3 calls give 3 different ids", new Set(ids).size === 3, ids);
  check("newId: the first is today's nextId (seededId(seed, 0)), then the same series 1, 2", ids.every((id, n) => id === `note_id:${series[n]}`), ids);
  check("newId: the id is parsed by the value type of the Entity key (scalar name carried through)", ids.every((id) => id.startsWith("note_id:") && uuid.test(id.slice(8))), ids);
  const again = context(seed);
  const replay = [await again.newId("note_id"), await again.newId("note_id"), await again.newId("note_id")];
  check("newId: the same seed and the same order of calls give the same ids (the same seed replays the same ids)", replay.every((id, n) => id === ids[n]), replay);
  const other = context("1b6a3c52-6f0e-4c8e-9a43-2a6c1d3f9e01");
  check("newId: a different seed gives different ids", (await other.newId("note_id")) !== ids[0]);
}
{
  // verb の `auto_key` の id と同じ通し番号 ── 別に数えると同じ id が 2 度出る
  const ctx = context(seed);
  const first = await ctx.newId("note_id");
  await ctx.stage("create", { title: "t" });
  const third = await ctx.newId("note_id");
  check("newId: a verb between two calls takes the next number (0, then the verb's id 1, then 2; no id twice)",
    first === `note_id:${series[0]}` && ctx.pending[0].params[0] === series[1] && third === `note_id:${series[2]}`, { first, verb: ctx.pending[0].params[0], third });
  const verbFirst = context(seed);
  await verbFirst.stage("create", { title: "t" });
  check("newId: a verb with no new_<entity> call keeps its id (seededId(seed, 0)), as in 0.15.0", verbFirst.pending[0].params[0] === series[0], verbFirst.pending[0].params);
}

// ── 2. connectorFailureDiagnostic ───────────────────────────────────────────────
{
  const aws = Object.assign(new Error("sqs SendMessage failed (403): not authorized for that queue"), { code: "AccessDenied", status: 403 });
  const diagnostic = rt.connectorFailureDiagnostic("outbox", aws);
  check("connectorFailureDiagnostic: an aws failure gives http_status 403 from cause.status", diagnostic.reason === "http_status" && diagnostic.status === 403, diagnostic);
  check("connectorFailureDiagnostic: the message and the code do not reach the log line", !JSON.stringify(diagnostic).includes("not authorized") && !JSON.stringify(diagnostic).includes("AccessDenied"), diagnostic);
  const fetchFailed = rt.connectorFailureDiagnostic("outbox", new Error("stripe fetch failed (502)"));
  check("connectorFailureDiagnostic: the `<name> fetch failed (NNN)` message still gives 502", fetchFailed.reason === "http_status" && fetchFailed.status === 502, fetchFailed);
  const noStatus = rt.connectorFailureDiagnostic("outbox", Object.assign(new Error("sqs SendMessage failed (fetch)"), { code: "fetch_failed", status: null }));
  check("connectorFailureDiagnostic: a failure with status null (the fetch itself failed) gives no status", noStatus.status === undefined && noStatus.reason === undefined, noStatus);
  const odd = rt.connectorFailureDiagnostic("outbox", Object.assign(new Error("boom"), { status: "403" }));
  const out_of_range = rt.connectorFailureDiagnostic("outbox", Object.assign(new Error("boom"), { status: 42 }));
  check("connectorFailureDiagnostic: a status that is not an HTTP integer is not trusted", odd.status === undefined && out_of_range.status === undefined, [odd, out_of_range]);
  const statusWins = rt.connectorFailureDiagnostic("outbox", Object.assign(new Error("x fetch failed (500)"), { status: 429 }));
  check("connectorFailureDiagnostic: cause.status wins over the message", statusWins.status === 429, statusWins);
}

// ── 3. cron ─────────────────────────────────────────────────────────────────────
{
  const { eachDue, hooked } = await load("server/cron.mjs");
  const step = await load("step.mjs");
  class Args { constructor(id) { this.id = id; } }
  const record = { name: "article_release", module: { Args } };
  const codec = { parse: (key, raw) => `${key}:${raw}` };
  const run = async (_db, query, params) => { calls.run.push([query, params]); return [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]; };
  const calls = { run: [], invoke: [], sweep: 0 };
  class Impostor {} // step の値でない、同じ名の class(`Done` を名乗る)
  Object.defineProperty(Impostor, "name", { value: "Done" });
  const outcomes = [new step.Done("x"), new step.Accepted(), new step.Fail("no"), new Impostor()];
  const invoke = async (state) => { calls.invoke.push(state); return outcomes[calls.invoke.length - 1]; };
  const sweep = async () => { calls.sweep += 1; };
  const done = await eachDue({ record, query: "q/due", idKey: "article_id", db: {}, env: {}, at: "2026-11-12T00:00:00Z", run, invoke, sweep, codec });
  check("eachDue: the enumeration read is called with the start time", JSON.stringify(calls.run) === JSON.stringify([["q/due", ["2026-11-12T00:00:00Z"]]]), calls.run);
  check("eachDue: one call per row, the row's id parsed into the first Arg", calls.invoke.length === 4 && calls.invoke.every((state, n) => state.args instanceof Args && state.args.id === `article_id:${"abcd"[n]}`), calls.invoke.map((s) => s.args));
  check("eachDue: only Done and Accepted are counted (Fail and a same-named class are not), a sweep follows each", done === 2 && calls.sweep === 2, { done, sweep: calls.sweep });
  check("eachDue: each call runs as the system with a fresh seed", calls.invoke.every((state) => state.resolved === null && state.clauses[0].owner === "no_owner" && state.clauses[0].phases === null && state.at === "2026-11-12T00:00:00Z")
    && new Set(calls.invoke.map((state) => state.seed)).size === 4 && calls.invoke.every((state) => uuid.test(state.seed)), calls.invoke.map((s) => s.seed));

  // 同時の編集で負けた行(`conflict`・40001)は飛ばして後の行へ進み、基盤の失敗は投げ直す
  const raced = []; let sweeps = 0;
  const failures = [Object.assign(new Error("conflict")), Object.assign(new Error("serialization"), { code: "40001" }), new step.Done("ok")];
  const rows3 = async () => [{ id: "a" }, { id: "b" }, { id: "c" }];
  const invokeRace = async (state) => { raced.push(state.args.id); const next = failures[raced.length - 1]; if (next instanceof Error) throw next; return next; };
  const kept = await eachDue({ record, query: "q", idKey: "k", db: {}, env: {}, at: "t", run: rows3, invoke: invokeRace, sweep: async () => { sweeps += 1; }, codec });
  check("eachDue: a conflict and a 40001 skip the row and the later row still runs", kept === 1 && sweeps === 1 && raced.length === 3, { kept, sweeps, raced });
  const infra = Object.assign(new Error("db is down"), { code: "08006" });
  const thrown = await eachDue({ record, query: "q", idKey: "k", db: {}, env: {}, at: "t", run: rows3, invoke: async () => { throw infra; }, sweep, codec }).then(() => null, (error) => error);
  check("eachDue: an infrastructure failure is thrown again (the scheduled run stays observable)", thrown === infra, String(thrown));

  const seen = [];
  const hookedState = { record, args: new Args("z"), db: {}, env: {}, at: "2026-11-12T00:00:00Z", invoke: async (state) => { seen.push(state); return seen.length === 1 ? new step.Done("v") : seen.length === 2 ? new step.Accepted() : seen.length === 3 ? new step.Fail("no") : new Impostor(); } };
  const finished = await hooked(hookedState);
  check("hooked: Done returns the outcome, called once with the hook's Args as the system", finished instanceof step.Done && finished[0] === "v" && seen.length === 1 && seen[0].args === hookedState.args && seen[0].resolved === null && uuid.test(seen[0].seed), finished);
  const refusals = [];
  for (let n = 0; n < 3; n += 1) refusals.push(await hooked(hookedState).then(() => null, (error) => error?.message));
  check("hooked: Accepted, Fail and a same-named class all throw 'did not complete' with the Service's name", refusals.every((message) => message === "article release did not complete"), refusals);
}

// ── 4. codec の framework の module の一覧 ──────────────────────────────────────
{
  // 構成子を持つ型を宣言する `src/yumemi/*.gleam` は、`server/codec.mjs` の `framework` の一覧に import されていること。
  // 一覧に無くてよい module は理由を添えてここに書く(足し忘れと見分ける)。
  const exempt = {
    front: "browser 側の型(back の値にならない)",
    gate: "app の gate の Plan・契約(back の値にならない)",
    gen: "生成器の CLI",
    kit: "kit の CLI",
    auth: "AuthCall / AuthTask 専用の入出力型(auth_client.mjs が直接 import し、codec.mjs を変えない)",
    auth_text: "IdP 画面と確認メールの文面辞書(back の値にならない)",
  };
  const codecText = fs.readFileSync(path.join(root, "src/yumemi/server/codec.mjs"), "utf8");
  // `import * as 名 from '../er.mjs'` を src/yumemi の下の module の名(`er`・`front/color`)に直す。src/yumemi の外(prelude・stdlib)は null
  const moduleOf = (specifier) => {
    const relative = path.relative(path.join(root, "src/yumemi"), path.resolve(root, "src/yumemi/server", specifier));
    return relative.startsWith("..") ? null : relative.replace(/\.mjs$/, "");
  };
  const imported = new Map([...codecText.matchAll(/^import \* as (\w+) from '([^']+)';$/gm)].map((match) => [match[1], moduleOf(match[2])]));
  const listed = /const framework=\[([^\]]*)\]/.exec(codecText)?.[1].split(",").map((name) => name.trim()).filter(Boolean) ?? [];
  const listedModules = new Set(listed.map((name) => imported.get(name)).filter((module) => module !== null));
  check("framework list: `framework=[...]` is read and every name in it is an import", listed.length > 15 && listed.every((name) => imported.has(name)), listed);
  // `pub type X {` / `pub opaque type X {` で、中に構成子が 1 つ以上ある(`pub type X` だけの型は値を持たない)
  const constructs = (text) => /^pub (?:opaque )?type \w+(?:\([^)]*\))? \{\s*\n?\s*[A-Z]/m.test(text);
  const missing = [];
  const unreasoned = [];
  for (const file of fs.readdirSync(path.join(root, "src/yumemi")).filter((name) => name.endsWith(".gleam"))) {
    const module = file.slice(0, -6);
    if (!constructs(fs.readFileSync(path.join(root, "src/yumemi", file), "utf8"))) continue;
    if (listedModules.has(module)) { if (exempt[module]) unreasoned.push(module); continue; }
    if (!exempt[module]) missing.push(module);
  }
  check("framework list: every src/yumemi/*.gleam with a constructor is in the codec's list (or exempt with a reason)", missing.length === 0, `missing: ${missing.join(", ")}`);
  check("framework list: a module is not both exempt and listed", unreasoned.length === 0, unreasoned);
  check("framework list: front/color (a value an Entity can carry) is in the list", listedModules.has("front/color"), [...listedModules]);
  // 一覧の module は Gleam の module として在る(消した module の import が残らない)
  const gone = [...listedModules].filter((module) => !fs.existsSync(path.join(root, "src/yumemi", `${module}.gleam`)));
  check("framework list: every listed module still exists in src/yumemi", gone.length === 0, gone);
  // 試しに、構成子を持つ型の module を足して一覧が漏れを検めること(検めの機械が空振りしない)
  check("framework list: the scan itself sees the known modules (effect, step, verb have constructors)", ["effect", "step", "verb"].every((module) => constructs(fs.readFileSync(path.join(root, "src/yumemi", `${module}.gleam`), "utf8"))));
}

// ── 5. 生成した app で `key.new_note()` を呼ぶ ────────────────────────────────
function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000 });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, text };
}

const service = `//// Service note_create ── 覚え書きを 1 件足す。id を 3 つ先に引いてから作る(1 要求で n 個の id、B3)。

import gen/allow/note as allow
import gen/draft/note.{type NoteCreated, NoteDraft} as note_draft
import gen/face.{type Face, Api}
import gen/key
import gen/root/note_create.{type Actor, type Root, type Service, Service}
import gen/types/note_body.{type NoteBody}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}
import gen/verb
import yumemi/effect.{type Effect, Write}
import yumemi/step.{type Start, type Step}

pub const effect: Effect = Write

pub const faces: List(Face) = [Api]

pub type Args {
  Args(title: NoteTitle, body: NoteBody)
}

pub type Out {
  Out(first: NoteId, second: NoteId, third: NoteId, created: NoteCreated)
}

pub type Error

pub const service: Service(Args, Out, Error) = Service(
  allow: [
    allow.Clause(who: allow.Anyone, at: allow.AnyPhase, owner: allow.NoOwner),
  ],
  logic: logic,
)

pub fn logic(_by: Actor, it: Root, args: Args) -> Step(Out, Error, Start) {
  use first <- step.read(key.new_note())
  use second <- step.read(key.new_note())
  use third <- step.read(key.new_note())
  use created <- step.apply(
    verb.create_note(NoteDraft(
      title: args.title,
      body: args.body,
      created_at: it.at,
    )),
  )
  step.done(Out(first, second, third, created))
}
`;

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
fs.cpSync(path.join(root, "gen/fixtures/notes"), app, { recursive: true });
fs.writeFileSync(path.join(app, "src/service/note_create.gleam"), service);
const face = path.join(root, "gen/fixtures/article/public");
const absolute = (text) => text.replaceAll('path = "../../../.."', `path = ${JSON.stringify(root)}`);
fs.writeFileSync(path.join(app, "gleam.toml"), absolute(fs.readFileSync(path.join(face, "gleam.toml"), "utf8")).replace('name = "public"', 'name = "notes"'));
fs.writeFileSync(path.join(app, "manifest.toml"), absolute(fs.readFileSync(path.join(face, "manifest.toml"), "utf8")));

const runner = path.join(work, "gen-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href)};\nmain();\n`);
const generated = run(process.execPath, [runner, app, app], root, "gen.txt");
check("generate: the notes copy that calls key.new_note() generates (exit 0)", generated.status === 0, generated.text.slice(-400));
const key = fs.readFileSync(path.join(app, "src/gen/key.gleam"), "utf8");
check("generate: gen/key.gleam has new_note() next to note(id), and operations_ffi exports new_id",
  key.includes("pub fn new_note() -> fn(Context) -> Promise(NoteId)") && key.includes("pub fn note(id: NoteId) -> Key(note.Note)")
  && fs.readFileSync(path.join(app, "src/gen/operations_ffi.mjs"), "utf8").includes("export { new_id }"));

primeFingerprint(app);
let built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
for (let attempt = 0; attempt < 5 && built.status !== 0 && /rate limit|Hex API/i.test(built.text); attempt += 1) {
  spawnSync("sleep", [String(20 * (attempt + 1))]);
  built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
}
check("build: the back that calls new_note() compiles as a Gleam package", built.status === 0, built.text.slice(-600));

const entry = path.join(work, "entry.mjs");
fs.writeFileSync(entry, `export { dispatch } from ${JSON.stringify("./" + path.relative(work, path.join(app, "build/dev/javascript/notes/gen/entry/http.mjs")))};\n`);
const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
const bundle = path.join(work, "bundle.mjs");
await esbuild.build({ entryPoints: [entry], bundle: true, format: "esm", platform: "node", external: ["cloudflare:workers"], outfile: bundle, logLevel: "silent" });
const { dispatch } = await import(pathToFileURL(bundle).href);

const writes = [];
const db = {
  async query(_text, _params, key) {
    if (key?.startsWith("framework/")) return [];
    throw new Error("unknown " + key);
  },
  async transaction(operations) { writes.push([...operations]); return operations.map(() => []); },
};
async function post(title) {
  const response = await dispatch({
    request: new Request("https://api.test/api/notes", { method: "POST", headers: { "content-type": "application/json", origin: "https://api.test" }, body: JSON.stringify({ title, body: "b" }) }),
    env: { API_HOST: "api.test" }, db, invocation: 1, execution: { waitUntil() {} },
  });
  return { status: response.status, body: await response.text() };
}
const errors = [];
const original = console.error;
console.error = (...args) => errors.push(args.join(" "));
try {
  const reply = await post("hello");
  const body = (() => { try { return JSON.parse(reply.body); } catch { return null; } })();
  check("request: POST /api/notes answers with the 3 ids and the created note", reply.status < 300 && body !== null && ["first", "second", "third"].every((field) => uuid.test(String(body[field]))), reply);
  const ops = writes.flat();
  const insert = ops.find((op) => op.key === "verb/create_note");
  const audit = ops.find((op) => op.key?.startsWith("framework/audit"));
  const requestSeed = audit?.params?.[0];
  check("request: the transaction has the INSERT and the audit row (the audit row carries the request's seed)", Boolean(insert) && typeof requestSeed === "string" && uuid.test(requestSeed), ops.map((op) => op.key));
  if (body && insert && requestSeed) {
    const expected = await Promise.all([0, 1, 2, 3].map((n) => rt.seededId(requestSeed, n)));
    check("request: 3 different ids, taken in the order of the series seededId(seed, 0..2)", new Set([body.first, body.second, body.third]).size === 3 && [body.first, body.second, body.third].every((id, n) => id === expected[n]), { body, expected });
    check("request: the INSERT's id is the next in the same series (seededId(seed, 3)) — no id twice", insert.params[0] === expected[3] && ![body.first, body.second, body.third].includes(insert.params[0]), { insert: insert.params[0], expected });
    check("request: the created note carries that same id", String(body.created?.id ?? "") === expected[3], body.created);
  }
  const second = await post("again");
  const body2 = (() => { try { return JSON.parse(second.body); } catch { return null; } })();
  check("request: a second request has its own seed, so its ids differ from the first's", body2 !== null && body !== null && body2.first !== body.first && body2.second !== body.second, { body, body2 });
} finally {
  console.error = original;
}
check("request: nothing logged as unavailable", !errors.some((line) => line.includes("request.unavailable")), errors);

console.log(out.join("\n"));
