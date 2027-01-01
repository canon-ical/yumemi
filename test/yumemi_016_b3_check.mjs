// 0.16.0 B3 ── 1 要求で n 個の id(`new_<entity>()`)と、R0・4 便のまとめのゲート 2 の P1 の直し。
// `yumemi_016_b3_test_ffi.mjs` が `node test/yumemi_016_b3_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. `ctx.newId`:通し番号は verb の `auto_key` の id と同じ列(`nextId`)。呼ぶたびに別の id、同じ seed と同じ呼びの順なら同じ id、
//    1 個目は今の `nextId`(= `seededId(seed, 0)`)と同じ値、verb を挟んでも同じ id が 2 度出ない
// 2. `connectorFailureDiagnostic`:aws の口の失敗は `cause.status` から status を取る(`fetch failed (NNN)` の形も出し続ける)
// 3. cron の `eachDue`・`hooked` を走らせて振る舞いを見る(生成の字の確かめでなく)
// 4. codec の framework の module の一覧が `src/yumemi/*.gleam` の構成子を持つ型の module と揃っている
// (5 の生成した app を通す節は生成器と一緒に `yumemi_gen` へ移る)
import fs from "node:fs";
import path from "node:path";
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
  const record = { name: "article_release", module: { Args$Args: (id) => new Args(id), Args$isArgs: (v) => v instanceof Args } };
  const codec = { parse: (key, raw) => `${key}:${raw}` };
  const run = async (_db, query, params) => { calls.run.push([query, params]); return [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]; };
  const calls = { run: [], invoke: [], sweep: 0 };
  class Impostor {} // step の値でない、同じ名の class(`Done` を名乗る)
  Object.defineProperty(Impostor, "name", { value: "Done" });
  const outcomes = [step.Outcome$Done("x"), step.Outcome$Accepted(), step.Outcome$Fail("no"), new Impostor()];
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
  const failures = [Object.assign(new Error("conflict")), Object.assign(new Error("serialization"), { code: "40001" }), step.Outcome$Done("ok")];
  const rows3 = async () => [{ id: "a" }, { id: "b" }, { id: "c" }];
  const invokeRace = async (state) => { raced.push(state.args.id); const next = failures[raced.length - 1]; if (next instanceof Error) throw next; return next; };
  const kept = await eachDue({ record, query: "q", idKey: "k", db: {}, env: {}, at: "t", run: rows3, invoke: invokeRace, sweep: async () => { sweeps += 1; }, codec });
  check("eachDue: a conflict and a 40001 skip the row and the later row still runs", kept === 1 && sweeps === 1 && raced.length === 3, { kept, sweeps, raced });
  const infra = Object.assign(new Error("db is down"), { code: "08006" });
  const thrown = await eachDue({ record, query: "q", idKey: "k", db: {}, env: {}, at: "t", run: rows3, invoke: async () => { throw infra; }, sweep, codec }).then(() => null, (error) => error);
  check("eachDue: an infrastructure failure is thrown again (the scheduled run stays observable)", thrown === infra, String(thrown));

  const seen = [];
  const hookedState = { record, args: record.module.Args$Args("z"), db: {}, env: {}, at: "2026-11-12T00:00:00Z", invoke: async (state) => { seen.push(state); return seen.length === 1 ? step.Outcome$Done("v") : seen.length === 2 ? step.Outcome$Accepted() : seen.length === 3 ? step.Outcome$Fail("no") : new Impostor(); } };
  const finished = await hooked(hookedState);
  check("hooked: Done returns the outcome, called once with the hook's Args as the system", step.Outcome$isDone(finished) && step.Outcome$Done$0(finished) === "v" && seen.length === 1 && seen[0].args === hookedState.args && seen[0].resolved === null && uuid.test(seen[0].seed), finished);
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


console.log(out.join("\n"));
