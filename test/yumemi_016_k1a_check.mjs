// 0.16.0 K1a ── lock の読みの fail closed(柏木 Y0 ゲート 2 の P1-3 の 6 つの形と P1-4)、生成器の kit の段
// (`gleam run -m yumemi/gen -- --kit <dir>` の exit 0・3・4 と `src/<kit>/gen/escapes.gleam`)、束ねの metafile(第 52 条)、
// kit の逃げ道を面の client.mjs に束ねること(`<kit>.<name>`)を見る。1 行 1 件の ok / NG。写しは `build/k1a-fx`(git の外)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "k1a-fx");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const ffi = await import(pathToFileURL(path.join(gleamBuild, "gen_ffi.mjs")).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000 });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, text };
}

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

const hex = (name, extra = "") => `  { name = "${name}", version = "1.0.0", build_tools = ["gleam"], requirements = [], otp_app = "${name}", source = "hex", outer_checksum = "AA"${extra} },`;

/** lock を書いて `locked_packages` で読む。`packages` は build/packages に置く `gleam.toml`(名 → 字)。 */
function lockOf(name, rows, packages = {}) {
  const dir = path.join(work, "lock", name);
  write(path.join(dir, "manifest.toml"), rows);
  for (const [pkg, toml] of Object.entries(packages)) write(path.join(dir, "build/packages", pkg, "gleam.toml"), toml);
  return ffi.locked_packages(dir);
}
const unreadableOf = (locked, name) => locked.find((entry) => entry.name === name)?.unreadable;

// ── P1-3 の 6 つの形:どれも黙って hex や `yumemi: {}` に落とさない ─────────────────────
{
  // 1. source が欠ける・未知の字
  const missing = lockOf("source", ["packages = [", '  { name = "a", version = "1.0.0", build_tools = ["gleam"], requirements = [] },', '  { name = "b", version = "1.0.0", build_tools = ["gleam"], requirements = [], source = "mystery" },', "]"].join("\n"));
  check("P1-3 (1) source missing or unknown: unreadable with the reason, not hex", /no source/.test(unreadableOf(missing, "a") ?? "") && /unknown source/.test(unreadableOf(missing, "b") ?? "") && missing.every((entry) => entry.source !== "hex"), JSON.stringify(missing));
  // 2. 行の中の入れ子の `{}`:後ろの source = "git"・repo・commit を落とさない
  const nested = lockOf("nested", ["packages = [", '  { name = "g", version = "1.0.0", build_tools = ["gleam"], requirements = [], meta = { x = 1 }, source = "git", repo = "file:///r", commit = "c0ffee" },', "]"].join("\n"), { g: 'name = "g"\n[yumemi]\nkit = true\n' });
  check("P1-3 (2) nested inline table: source git, repo and commit survive", nested.length === 1 && nested[0].source === "git" && nested[0].repo === "file:///r" && nested[0].commit === "c0ffee" && nested[0].yumemi.kit === true && nested[0].unreadable === undefined, JSON.stringify(nested));
  // 3. 複数行の `targets`
  const targets = lockOf("targets", ["packages = [", hex("t"), "]"].join("\n"), { t: 'name = "t"\n\n[yumemi]\ngear = true\ntargets = [\n  "workers", # 主\n  "lambda",\n]\n' });
  check("P1-3 (3) multi-line targets: read as the whole list", JSON.stringify(targets[0]?.yumemi) === JSON.stringify({ gear: true, targets: ["workers", "lambda"] }) && targets[0].unreadable === undefined, JSON.stringify(targets));
  // 4. 型の違う kit・gear の値
  const typed = lockOf("typed", ["packages = [", hex("k"), hex("q"), "]"].join("\n"), { k: 'name = "k"\n[yumemi]\nkit = "yes"\n', q: 'name = "q"\n[yumemi]\ngear = 1\n' });
  check("P1-3 (4) kit = \"yes\" / gear = 1: unreadable with the reason, not dropped", /kit in \[yumemi\] is not true \/ false/.test(unreadableOf(typed, "k") ?? "") && /gear in \[yumemi\] is not true \/ false/.test(unreadableOf(typed, "q") ?? ""), JSON.stringify(typed));
  // 5. build/packages/<name>/gleam.toml が無い(hex・git)
  const absent = lockOf("absent", ["packages = [", hex("h"), '  { name = "gk", version = "1.0.0", build_tools = ["gleam"], requirements = [], source = "git", repo = "file:///r", commit = "c0ffee" },', "]"].join("\n"));
  check("P1-3 (5) no build/packages/<name>/gleam.toml: unreadable (missingToml), not an empty [yumemi] table", absent.every((entry) => /gleam\.toml is missing/.test(entry.unreadable ?? "") && entry.missingToml === true), JSON.stringify(absent));
  // 6. 1 行に並んだ packages
  const oneLine = lockOf("oneline", 'packages = [{ name = "x", version = "1.0.0", build_tools = ["gleam"], requirements = [], otp_app = "x", source = "hex", outer_checksum = "AA" }, { name = "y", version = "2.0.0", build_tools = ["gleam"], requirements = ["x"], otp_app = "y", source = "hex", outer_checksum = "BB" }]\n', { x: 'name = "x"\n', y: 'name = "y"\n' });
  check("P1-3 (6) packages on one line: every package is read", oneLine.map((entry) => entry.name).join(",") === "x,y" && oneLine.every((entry) => entry.unreadable === undefined), JSON.stringify(oneLine));
  // P1-4 壊れた `\u`:例外で落ちず、読めない lock として返す
  let thrown = null;
  let broken = [];
  try {
    broken = lockOf("unicode", ["packages = [", '  { name = "u", version = "1.0.0", build_tools = ["gleam"], requirements = [], source = "hex", note = "\\uZZZZ" },', "]"].join("\n"));
  } catch (error) {
    thrown = error;
  }
  check("P1-4 broken \\u escape: no exception; the lock comes back unreadable with the reason", thrown === null && broken.length === 1 && /a broken \\u escape/.test(broken[0].unreadable ?? ""), `${thrown} ${JSON.stringify(broken)}`);
  // lock の file が在るのに読めない形は、空の lock(K1 が何も見ない)にしない(柏木 k1a ゲート 2)
  const tables = lockOf("aot", ['[[packages]]', 'name = "houdini"', 'version = "1.0.0"', 'build_tools = ["gleam"]', "requirements = []", 'source = "hex"', 'outer_checksum = "AA"', ""].join("\n"));
  check("lock file: [[packages]] instead of packages = [ … ] comes back as one unreadable lock, not an empty one", tables.length === 1 && tables[0].name === "" && /no packages = \[ … \]/.test(tables[0].unreadable ?? ""), JSON.stringify(tables));
  const asDir = path.join(work, "lock", "asdir");
  fs.mkdirSync(path.join(asDir, "manifest.toml"), { recursive: true });
  const dirLock = ffi.locked_packages(asDir);
  check("lock file: a manifest.toml that cannot be opened comes back as one unreadable lock, not an empty one", dirLock.length === 1 && dirLock[0].name === "" && /cannot read manifest\.toml/.test(dirLock[0].unreadable ?? ""), JSON.stringify(dirLock));
  // lock の無い面:quote 付き・空白入りの見出しの path 依存を、許しの表の名の hex に落とさない(Gleam はどちらも path 依存と読む)
  const bare = path.join(work, "lock", "bare");
  write(path.join(bare, "face/gleam.toml"), ['name = "face"', 'version = "1.0.0"', "", '[dependencies."gleam_json"]', 'path = "../json"', "", "[ dependencies . gleam_time ]", 'path = "../time"', ""].join("\n"));
  write(path.join(bare, "json/gleam.toml"), 'name = "gleam_json"\nversion = "9.0.0"\n');
  write(path.join(bare, "time/gleam.toml"), 'name = "gleam_time"\nversion = "9.0.0"\n');
  const unlocked = ffi.unlocked_packages(path.join(bare, "face"));
  check("lock file: no lock, [dependencies.\"x\"] and [ dependencies . x ] path dependencies come back as local, not hex", unlocked.length === 2 && unlocked.every((entry) => entry.source === "local" && entry.unreadable === undefined), JSON.stringify(unlocked));
}

// ── 生成器の kit の段(`--kit <dir>`)──────────────────────────────────────────────
const runner = path.join(work, "gen-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href)};\nmain();\n`);

function writeKit(dir, name, { table = "kit = true", source = null, escapes = {} } = {}) {
  write(path.join(dir, "gleam.toml"), `name = "${name}"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\ngleam_stdlib = ">= 0.44.0 and < 2.0.0"\nyumemi = { path = ${JSON.stringify(root)} }\n\n[yumemi]\n${table}\n`);
  write(path.join(dir, "src", name, "parts.gleam"), source ?? `import yumemi/front/el\nimport yumemi/front/html\n\npub fn badge(label: String) -> el.Element {\n  html.span_([], [el.text(label)])\n}\n`);
  for (const [file, text] of Object.entries(escapes)) write(path.join(dir, "src/escapes", file), text);
}

{
  const kit = path.join(work, "kits/kit_ok");
  writeKit(kit, "kit_ok", { escapes: { "pick.mjs": 'export function mount(element) { element.dataset.kitOk = "K1A_KIT_MARKER"; }\n', "lib/help.mjs": "export const help = 1;\n" } });
  const done = run(process.execPath, [runner, "--kit", kit], root, "kit-ok.txt");
  const generated = path.join(kit, "src/kit_ok/gen/escapes.gleam");
  const text = fs.existsSync(generated) ? fs.readFileSync(generated, "utf8") : "";
  check("--kit: a clean kit exits 0 and writes src/<kit>/gen/escapes.gleam with <kit>.<name>", done.status === 0 && text.startsWith("//// GENERATED") && text.includes('el.escape_point("kit_ok.pick"'), `exit ${done.status}: ${done.text.slice(-600)}`);
  check("--kit: the kit line counts escapes and the lib/ JS", done.text.includes("kit_ok: escape hatches — 1 escape kinds, helper JS in 1 files with 1 lines"), done.text.slice(-400));
  // 2 回目は同じ中身(作り直して比べても差が無い)
  const again = run(process.execPath, [runner, "--kit", kit], root, "kit-ok2.txt");
  check("--kit: a second run exits 0 and leaves the same file", again.status === 0 && fs.readFileSync(generated, "utf8") === text, `exit ${again.status}`);

  const bad = path.join(work, "kits/kit_bad");
  writeKit(bad, "kit_bad", { source: '@external(javascript, "./x.mjs", "f")\npub fn f() -> String\n' });
  const badRun = run(process.execPath, [runner, "--kit", bad], root, "kit-bad.txt");
  check("--kit: a kit with @external exits 4 (第 4 条)", badRun.status === 4 && badRun.text.includes("(article 4)"), `exit ${badRun.status}: ${badRun.text.slice(-400)}`);

  const plain = path.join(work, "kits/not_kit");
  writeKit(plain, "not_kit", { table: "" });
  const plainRun = run(process.execPath, [runner, "--kit", plain], root, "kit-plain.txt");
  check("--kit: a package without [yumemi] kit = true exits 3", plainRun.status === 3 && plainRun.text.includes("no kit mark"), `exit ${plainRun.status}: ${plainRun.text.slice(-400)}`);

  const vocab = path.join(work, "kits/kit_hexdep");
  writeKit(vocab, "kit_hexdep");
  write(path.join(vocab, "manifest.toml"), ["packages = [", hex("houdini"), "]"].join("\n"));
  const vocabRun = run(process.execPath, [runner, "--kit", vocab], root, "kit-hexdep.txt");
  check("--kit: a kit whose lock holds a package outside the three exits 4 (第 46 条)", vocabRun.status === 4 && vocabRun.text.includes("(article 46)") && vocabRun.text.includes("houdini"), `exit ${vocabRun.status}: ${vocabRun.text.slice(-400)}`);
}

// ── 束ねの metafile(第 52 条):build の外の入力を止める ──────────────────────────────
const rootEsbuild = path.join(root, "node_modules/.bin/esbuild");
function bundleFace(name, entryText) {
  const dir = path.join(work, "bundle", name);
  const appDir = path.join(dir, "app");
  const outDir = path.join(dir, "out");
  const source = path.join(appDir, "public");
  const output = path.join(outDir, "public");
  write(path.join(source, "gleam.toml"), 'name = "public"\nversion = "0.1.0"\ntarget = "javascript"\n');
  fs.mkdirSync(path.join(source, "node_modules/.bin"), { recursive: true });
  fs.symlinkSync(rootEsbuild, path.join(source, "node_modules/.bin/esbuild"));
  write(path.join(source, "src/gen/marker.gleam"), 'pub const marker = "M"\n');
  write(path.join(output, "src/gen/marker.gleam"), 'pub const marker = "M"\n');
  const client = path.join(output, "priv/static/_yumemi/client.mjs");
  write(client, `// GENERATED test entry\n${entryText}\n`);
  const errors = ffi.bundle_front(outDir, appDir, ["public"], [["public", []]]).toArray();
  return { errors, client };
}
{
  const outside = path.join(work, "bundle/outside.mjs");
  write(outside, 'export const npm = "NPM_LIKE";\n');
  const stopped = bundleFace("stop", `import { marker } from "__YUMEMI_BUILD__/__YUMEMI_FACE__/gen/marker.mjs";\nimport { npm } from ${JSON.stringify(outside)};\nconsole.log(marker, npm);`);
  check("第 52 条 metafile: an input outside the build stops the bundle and leaves no client.mjs", stopped.errors.length === 1 && stopped.errors[0].includes("(article 52)") && stopped.errors[0].includes("outside.mjs") && !fs.existsSync(stopped.client), stopped.errors.join(" | "));
  const passed = bundleFace("pass", 'import { marker } from "__YUMEMI_BUILD__/__YUMEMI_FACE__/gen/marker.mjs";\nconsole.log(marker);');
  check("第 52 条 metafile: the face's own build and the prelude pass", passed.errors.length === 0 && fs.existsSync(passed.client), passed.errors.join(" | "));
}

// ── kit の逃げ道を面の client.mjs に束ねる(path 依存の kit、lock の無い面)──────────────────
{
  const dir = path.join(work, "e2e");
  const kit = path.join(dir, "kit_e2e");
  writeKit(kit, "kit_e2e", { escapes: { "pick.mjs": 'import { help } from "./lib/help.mjs";\nexport function mount(element) { element.dataset.k = help("K1A_E2E_MARKER"); }\n', "lib/help.mjs": "export function help(s) { return s; }\n" } });
  const kitRun = run(process.execPath, [runner, "--kit", kit], root, "e2e-kit.txt");
  const app = path.join(dir, "article");
  fs.cpSync(path.join(root, "gen/fixtures/article"), app, { recursive: true });
  for (const name of ["public", "admin"]) {
    fs.rmSync(path.join(app, name, "build"), { recursive: true, force: true });
    fs.rmSync(path.join(app, name, "manifest.toml"), { force: true });
    fs.mkdirSync(path.join(app, name, "node_modules/.bin"), { recursive: true });
    fs.symlinkSync(rootEsbuild, path.join(app, name, "node_modules/.bin/esbuild"));
    fs.symlinkSync(path.join(root, "node_modules/esbuild"), path.join(app, name, "node_modules/esbuild"));
    const toml = path.join(app, name, "gleam.toml");
    fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace('path = "../../../.."', `path = ${JSON.stringify(root)}`));
  }
  const toml = path.join(app, "public/gleam.toml");
  fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace("[dependencies]\n", `[dependencies]\nkit_e2e = { path = "../../kit_e2e" }\n`));
  const gen = run(process.execPath, [runner, app, path.join(dir, "out")], root, "e2e-gen.txt");
  const client = path.join(dir, "out/public/priv/static/_yumemi/client.mjs");
  const body = fs.existsSync(client) ? fs.readFileSync(client, "utf8") : "";
  check("kit escapes: --kit on the kit exits 0", kitRun.status === 0, `exit ${kitRun.status}: ${kitRun.text.slice(-400)}`);
  check("kit escapes: the face generates with exit 0 and the bundle passes 第 52 条", gen.status === 0 && gen.text.includes("runtime build and esbuild PASS"), `exit ${gen.status}: ${gen.text.slice(-800)}`);
  check("kit escapes: client.mjs carries the kit escape under \"kit_e2e.pick\" with its lib/ helper", body.includes("K1A_E2E_MARKER") && body.includes('"kit_e2e.pick"'), body.slice(0, 200));
  check("kit escapes: the escape line counts the kit escape", gen.text.includes("1 kit escape kinds at 0 places (kit_e2e 1 kinds)"), gen.text.slice(-600));
}

console.log(out.join("\n"));
process.exit(0);
