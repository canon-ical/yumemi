// yumemi 1.0 ── the runtime no longer imports an auth task module. `runtime(spec)` receives it as
// `spec.authTask` ({ stage, flush }); without it an `auth_task:` verb throws and no flush happens.
// One line per check: "ok <name>" or "NG <name>: <detail>".
import path from "node:path";
import { pathToFileURL } from "node:url";

const build = path.resolve("build/dev/javascript/yumemi/yumemi");
const { runtime } = await import(pathToFileURL(path.join(build, "server/runtime.mjs")).href);

const out = [];
const check = (name, ok, detail = "") => out.push(ok ? `ok ${name}` : `NG ${name}: ${detail}`);

const SQL = {
  "framework/audit": "audit",
  "framework/auth_task_claim_one": "claim",
};

function makeSpec(authTask) {
  return {
    SQL,
    c: { tag: () => "", encode: (value) => value, parse: (_kind, value) => value },
    manualVerbs: { names: new Set() },
    verbs: {},
    reads: {},
    ...(authTask === undefined ? {} : { authTask }),
  };
}

function makeState(afterCalls, committed) {
  const target = {
    after: (work) => afterCalls.push(work),
    secret: () => "",
    vars: () => "",
  };
  return {
    record: { name: "sample_service" },
    db: { transaction: async (operations) => { committed.push(operations.map((operation) => operation.key)); return []; } },
    root: {},
    at: "2027-01-01T00:00:00.000Z",
    seed: "seed",
    target,
    env: { marker: "env" },
  };
}

// 1. No authTask: an ordinary verb name is not rejected for the missing runtime, an `auth_task:` verb is.
{
  const { makeContext } = runtime(makeSpec());
  const ctx = makeContext(makeState([], []));
  let plain = "";
  try { await ctx.stage("sample_verb", {}); } catch (error) { plain = String(error.message); }
  check("without authTask: an ordinary verb runs the normal path", plain === "unregistered verb: sample_verb", plain);
  let message = "";
  try { await ctx.stage("auth_task:unlink", {}); } catch (error) { message = String(error.message); }
  check("without authTask: auth_task verb throws an explicit error", message === "authTask runtime is not configured", message);
}

// 2. With a mock authTask: stage receives the name without the prefix, the input and the context; flush runs after commit.
{
  const staged = [];
  const flushed = [];
  const authTask = {
    stage: async (name, input, x) => {
      staged.push({ name, input, hasState: x.state !== undefined, hasPending: Array.isArray(x.pending) });
      x.state.authTaskIds = ["task-1", "task-2"];
      x.pending.push(x.statement("framework/audit", ["staged"]));
      return "staged-result";
    },
    flush: (args) => { flushed.push(args); return Promise.resolve("flushed"); },
  };
  const afterCalls = [];
  const committed = [];
  const state = makeState(afterCalls, committed);
  const { makeContext } = runtime(makeSpec(authTask));
  const ctx = makeContext(state);
  const result = await ctx.stage("auth_task:unlink", { party: "p1" });
  check("with authTask: stage result is returned", result === "staged-result", String(result));
  check("with authTask: stage receives the bare name, the input and the context",
    staged.length === 1 && staged[0].name === "unlink" && staged[0].input.party === "p1" && staged[0].hasState && staged[0].hasPending,
    JSON.stringify(staged));
  await ctx.finish(undefined);
  check("with authTask: the transaction was committed once", committed.length === 1, JSON.stringify(committed));
  check("with authTask: flush was handed to t.after exactly once", afterCalls.length === 1 && flushed.length === 1, `after=${afterCalls.length} flush=${flushed.length}`);
  check("with authTask: flush receives ids, target, env, run and db",
    flushed[0]?.ids?.join(",") === "task-1,task-2" && flushed[0].target === state.target && flushed[0].env === state.env
      && typeof flushed[0].run === "function" && flushed[0].db === state.db,
    JSON.stringify(Object.keys(flushed[0] ?? {})));
  check("with authTask: authTaskIds is cleared after the hand-off", state.authTaskIds.length === 0, JSON.stringify(state.authTaskIds));
}

// 3. Without authTask nothing is flushed even when ids are present.
{
  const afterCalls = [];
  const state = makeState(afterCalls, []);
  state.authTaskIds = ["task-9"];
  const { makeContext } = runtime(makeSpec());
  const ctx = makeContext(state);
  ctx.pending.push(ctx.pending.length ? ctx.pending[0] : { key: "framework/audit", sql: "audit", params: [] });
  await ctx.finish(undefined);
  check("without authTask: nothing is flushed", afterCalls.length === 0, String(afterCalls.length));
}

console.log(out.join("\n"));
