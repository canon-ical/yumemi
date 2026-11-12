// 0.16.0 R0 ── codec と認可が型の名を `constructor.name` で読まない(束ね方に依らない)。
// notes の fixture の写しに System の主体の Service(`note_sweep`、path 無し)を 1 本足して `yumemi/gen`(compile 済みの
// `build/dev/javascript/yumemi/yumemi/gen.mjs`)で生成し、back を Gleam の package として build して、生成の入口
// `gen/entry/http.mjs` の `dispatch` を esbuild の `--bundle --minify`(`--keep-names` 無し)で束ねる。束を node で読み、
// 偽の要求で読みの Service 1 本(200)と、System の Service を外す振り分け(知らない path が 404)を見る。
// 直す前の runtime では System の判定(`c.tag(x.who)==='system'`)が改名された class で外れ、全要求が 503 だった。
// 続けて codec の `typeName`:表に無い class は名の分かる字で投げる・`named` で足した class は引ける・Who の検め。
// 1 行 1 件の ok / NG。写しは `build/r0-fx`(git の外)。
// article / cms は entity `tag` と codec の `tag` が `gen/codec.mjs` で重なり back を node で読めないので、notes を使う。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { primeFingerprint } from "./yumemi_hex_quiet.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "r0-fx");
const app = path.join(work, "notes");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const caught = (fn) => { try { fn(); return null; } catch (error) { return error; } };

function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000 });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, text };
}

const sweep = `//// Service note_sweep ── 覚え書きを 1 件消す(System だけが呼ぶ、path 無し)。

import gen/allow/note as allow
import gen/face.{type Face}
import gen/root/note_sweep.{type Root, type Service, Service}
import gen/types/note_id.{type NoteId}
import gen/verb
import yumemi/effect.{type Effect, Write}
import yumemi/step.{type Start, type Step}

pub const effect: Effect = Write

pub const faces: List(Face) = []

pub type Args {
  Args(id: NoteId)
}

pub type Error

pub const service: Service(Args, Nil, Error) = Service(
  allow: [
    allow.Clause(who: allow.System, at: allow.AnyPhase, owner: allow.NoOwner),
  ],
  logic: logic,
)

pub fn logic(
  _by: allow.SystemActor,
  it: Root,
  _args: Args,
) -> Step(Nil, Error, Start) {
  use _ <- step.apply(verb.delete_note(it.note.id))
  step.done(Nil)
}
`;

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
fs.cpSync(path.join(root, "gen/fixtures/notes"), app, { recursive: true });
fs.writeFileSync(path.join(app, "src/service/note_sweep.gleam"), sweep);
fs.mkdirSync(path.join(app, "db/queries/note_sweep"), { recursive: true });
fs.copyFileSync(path.join(app, "db/queries/note_delete/root.sql"), path.join(app, "db/queries/note_sweep/root.sql"));
// back を 1 つの Gleam の package にする(依存と lock は article の面と同じ、yumemi は root を絶対 path で)
const face = path.join(root, "gen/fixtures/article/public");
const absolute = (text) => text.replaceAll('path = "../../../.."', `path = ${JSON.stringify(root)}`);
fs.writeFileSync(path.join(app, "gleam.toml"), absolute(fs.readFileSync(path.join(face, "gleam.toml"), "utf8")).replace('name = "public"', 'name = "notes"'));
fs.writeFileSync(path.join(app, "manifest.toml"), absolute(fs.readFileSync(path.join(face, "manifest.toml"), "utf8")));

const runner = path.join(work, "gen-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href)};\nmain();\n`);
const generated = run(process.execPath, [runner, app, app], root, "gen.txt");
check("generate: the notes copy with a System Service generates (exit 0)", generated.status === 0, generated.text.slice(-400));
const registry = fs.readFileSync(path.join(app, "src/gen/registry.mjs"), "utf8");
check("generate: note_sweep is in the registry without a path", registry.includes("{ name: 'note_sweep', module: note_sweep, root: root_note_sweep, method: null, path: null,"));

primeFingerprint(app);
let built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
for (let attempt = 0; attempt < 5 && built.status !== 0 && /rate limit|Hex API/i.test(built.text); attempt += 1) {
  spawnSync("sleep", [String(20 * (attempt + 1))]);
  built = run("gleam", ["build", "--target", "javascript"], app, "build.txt");
}
check("build: the back compiles as a Gleam package", built.status === 0, built.text.slice(-600));

// ── 束ねる(--minify、--keep-names 無し)─────────────────────────────────────────
const entry = path.join(work, "entry.mjs");
fs.writeFileSync(entry, `export { dispatch } from ${JSON.stringify("./" + path.relative(work, path.join(app, "build/dev/javascript/notes/gen/entry/http.mjs")))};\n`);
const esbuild = await import(pathToFileURL(path.join(root, "node_modules/esbuild/lib/main.js")).href);
const bundle = path.join(work, "bundle.mjs");
await esbuild.build({ entryPoints: [entry], bundle: true, minify: true, keepNames: false, format: "esm", platform: "node", external: ["cloudflare:workers"], outfile: bundle, logLevel: "silent" });
const text = fs.readFileSync(bundle, "utf8");
check("bundle: minified without keep-names (the class names are gone)", !/\bclass (System|AnyPhase|Anyone|NoOwner|Read|Write)\b/.test(text) && !text.includes("__name("));

const { dispatch } = await import(pathToFileURL(bundle).href);
const id = "0b6a3c52-6f0e-4c8e-9a43-2a6c1d3f9e01";
const db = {
  async query(_text, params, key) {
    if (key === "note_read/root") return params[0] === id ? [{ id, title: "minified", body: "b", created_at: "2026-11-12T00:00:00Z" }] : [];
    if (key?.startsWith("framework/")) return [];
    throw new Error("unknown " + key);
  },
  async transaction(operations) { return operations.map(() => []); },
};
const logged = [];
const error = console.error;
console.error = (...args) => logged.push(args.join(" "));
async function request(url, init) {
  const response = await dispatch({ request: new Request(url, init), env: { API_HOST: "api.test" }, db, invocation: 1, execution: { waitUntil() {} } });
  return { status: response.status, body: await response.text() };
}
try {
  const read = await request(`https://api.test/api/notes/${id}`);
  check("bundle: the read Service note_read answers 200 with the row", read.status === 200 && JSON.parse(read.body).title === "minified", read);
  const missing = await request("https://api.test/api/nothing");
  check("bundle: routing leaves out the System Service (an unknown path is 404, not 503)", missing.status === 404 && JSON.parse(missing.body).code === "not_found", missing);
  const absent = await request(`https://api.test/api/notes/0b6a3c52-6f0e-4c8e-9a43-2a6c1d3f9e02`);
  check("bundle: a read of a missing row is 404", absent.status === 404, absent);
} finally {
  console.error = error;
}
check("bundle: nothing logged as unavailable", !logged.some((line) => line.includes("request.unavailable")), logged);

// ── `"sideEffects": false` を写した束(0.16.0 B3、R0 のゲート 2 の P1-1)───────────────────────────────────────────
// app の package.json が side effect 無しと言うと、束ね手は「名を使わない import」を落とす。registry が `names.mjs` の
// export の `modules` を使う形なら、型の名の表は落とされない。写し方:app の build の module を全部 `sideEffects: false` で解く。
const pure = path.join(work, "bundle-pure.mjs");
const warnings = [];
const sideEffectsFalse = {
  name: "side-effects-false",
  setup(build) {
    build.onResolve({ filter: /.*/ }, async (args) => {
      if (args.pluginData === "pure" || args.kind === "entry-point") return null;
      const resolved = await build.resolve(args.path, { resolveDir: args.resolveDir, kind: args.kind, importer: args.importer, pluginData: "pure" });
      if (resolved.errors.length || resolved.external) return resolved;
      return { ...resolved, sideEffects: false };
    });
  },
};
const pureResult = await esbuild.build({ entryPoints: [entry], bundle: true, minify: true, keepNames: false, format: "esm", platform: "node", external: ["cloudflare:workers"], outfile: pure, logLevel: "silent", plugins: [sideEffectsFalse] });
warnings.push(...pureResult.warnings.map((warning) => warning.text));
check("bundle(sideEffects false): esbuild keeps the names import (no 'Ignoring this import' warning)", !warnings.some((text) => text.includes("Ignoring this import")), warnings);
{
  const logs = [];
  console.error = (...args) => logs.push(args.join(" "));
  try {
    const { dispatch: pureDispatch } = await import(pathToFileURL(pure).href);
    const response = await pureDispatch({ request: new Request(`https://api.test/api/notes/${id}`), env: { API_HOST: "api.test" }, db, invocation: 1, execution: { waitUntil() {} } });
    const body = await response.text();
    check("bundle(sideEffects false): the bundle loads and the read Service answers 200 (the name table survives)", response.status === 200 && JSON.parse(body).title === "minified", { status: response.status, body });
  } catch (cause) {
    check("bundle(sideEffects false): the bundle loads and the read Service answers 200 (the name table survives)", false, String(cause).slice(0, 300));
  } finally {
    console.error = error;
  }
  check("bundle(sideEffects false): nothing logged as unavailable", !logs.some((line) => line.includes("request.unavailable")), logs);
}

// ── typeName ──────────────────────────────────────────────────────────────────
try {
  const { typeName, named } = await import(pathToFileURL(path.join(gleamBuild, "server/codec.mjs")).href);
  const { validateWho } = await import(pathToFileURL(path.join(gleamBuild, "server/contracts.mjs")).href);
  const effect = await import(pathToFileURL(path.join(gleamBuild, "effect.mjs")).href);
  const entryTypes = await import(pathToFileURL(path.join(gleamBuild, "entry.mjs")).href);
  check("typeName: framework classes are named without being added", typeName(new effect.Read()) === "read" && typeName(new entryTypes.ReadOnly()) === "read_only");
  // 欄の名は Gleam の値(prelude の CustomType)のときだけ(0.16.0 B13 ── B15b のゲート 2 P1-4)
  const { CustomType } = await import(pathToFileURL(path.join(gleamBuild, "../gleam.mjs")).href);
  class Mystery extends CustomType { constructor() { super(); this.slug = "x"; } }
  const thrown = caught(() => typeName(new Mystery()));
  check("typeName: a class not in the table throws with its name and fields", thrown?.code === "unnamed_type" && thrown.message.includes("'Mystery'") && thrown.message.includes("slug"), String(thrown));
  class Plain { constructor() { this.secret_key = "x"; } }
  const plain = caught(() => typeName(new Plain()));
  check("typeName: a plain JS object does not put its keys in the message", plain?.code === "unnamed_type" && plain.message.includes("'Plain'") && !plain.message.includes("secret_key") && !caught(() => typeName({ secret_key: 1 }))?.message.includes("secret_key"), String(plain));
  const empty = caught(() => typeName(null));
  check("typeName: null throws a readable error (not a TypeError on .constructor)", empty?.code === "unnamed_type" && empty.message.includes("null"), String(empty));
  class SystemCaller {}
  named({ SystemCaller });
  check("typeName: a class added with named() is the snake of its export name", typeName(new SystemCaller()) === "system_caller");
  // Who の検め:class 自身の名(束ねると変わる)でなく、表の名で System を見分ける
  const Renamed1 = class {}, Renamed2 = class {};
  named({ System: Renamed1, Anyone: Renamed2 });
  const mixed = caught(() => validateWho([{ who: new Renamed1() }, { who: new Renamed2() }]));
  check("validateWho: System mixed with another Who throws, read through the table", mixed?.message === "System must not be mixed with human Who", String(mixed));
  check("validateWho: System alone passes", caught(() => validateWho([{ who: new Renamed1() }])) === null);
  const unnamed = caught(() => validateWho([{ who: new (class Stray {})() }]));
  check("validateWho: an unnamed Who throws unnamed_type", unnamed?.code === "unnamed_type" && unnamed.message.includes("'Stray'"), String(unnamed));
} catch (error) {
  check("typeName: the codec exports typeName and named", false, String(error));
}

console.log(out.join("\n"));
