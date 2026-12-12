// 0.16.0 Y0 ── 生成器の 2 つの直しと、lock・toml の読み(`locked_packages`)。
// (a) `file://` の git 依存の kit を持つ面、(b) 絶対 path の path 依存を持つ面(lock は Gleam が相対に書く)、
// (c) 相対 path の path 依存で lock の無い面 ── の 3 つで、article の fixture の写しに `yumemi/gen`(compile 済みの
// `build/dev/javascript/yumemi/yumemi/gen.mjs`)を走らせ、exit 0 を見る(直す前は (a) が EACCES、(b)(c) が canonicalise で exit 1)。
// 続けて `locked_packages` の形(source・path・repo・commit・`[yumemi]` の表)と、元の面の file が書き換わらないことを見る。
// 1 行 1 件の ok / NG。写しは `build/y0-fx`(git の外)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "y0-fx");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const ffi = await import(pathToFileURL(path.join(gleamBuild, "gen_ffi.mjs")).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// 0.16.0 K1a:`locked_packages` は requirements・dependencies・yumemiRequirement も返す。Y0 の比べは期待の key だけを見る
const pick = (a, b) => (a === undefined || a === null ? a : Object.fromEntries(Object.keys(b).map((key) => [key, a[key]])));
const samePicked = (a, b) => Array.isArray(b) ? Array.isArray(a) && a.length === b.length && b.every((item, index) => same(pick(a[index], item), item)) : same(pick(a, b), b);

function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000 });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, text };
}

// git の操作は hook に止められないよう、hook 無し・署名無し・名前つきの素の git で行う(作業木の commit の `git-as` とは別)。
function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd, encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** `[yumemi]` の表と、使われない 1 つの関数だけの kit(Gleam の package)を `dir` に置く。 */
function writeKit(dir, name, table) {
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "gleam.toml"),
    `name = "${name}"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\ngleam_stdlib = ">= 0.44.0 and < 2.0.0"\n\n[yumemi]\n${table}\n`,
  );
  fs.writeFileSync(path.join(dir, "src", `${name}.gleam`), "pub fn hello() -> String {\n  \"hello\"\n}\n");
}

/** article の fixture の写し(面の yumemi は root の絶対 path、面に esbuild)。`case` の dir に app を置く。 */
function copyArticle(caseDir) {
  const app = path.join(caseDir, "article");
  fs.cpSync(path.join(root, "gen/fixtures/article"), app, { recursive: true });
  for (const name of ["public", "admin"]) {
    fs.rmSync(path.join(app, name, "build"), { recursive: true, force: true });
    fs.rmSync(path.join(app, name, "node_modules"), { recursive: true, force: true });
    fs.mkdirSync(path.join(app, name, "node_modules/.bin"), { recursive: true });
    fs.symlinkSync(path.join(root, "node_modules/.bin/esbuild"), path.join(app, name, "node_modules/.bin/esbuild"));
    fs.symlinkSync(path.join(root, "node_modules/esbuild"), path.join(app, name, "node_modules/esbuild"));
    const toml = path.join(app, name, "gleam.toml");
    fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace('path = "../../../.."', `path = ${JSON.stringify(root)}`));
  }
  return app;
}

function addDependency(app, line) {
  const toml = path.join(app, "public/gleam.toml");
  fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace("[dependencies]\n", `[dependencies]\n${line}\n`));
}

// Hex の API は続けて叩くと rate limit で落ちる(poc-4points の 1)。lock の版は fixture の manifest.toml を残して新しい依存だけを解き、落ちたら間を置いてやり直す。
function lockFace(face, log) {
  let result = run("gleam", ["deps", "download"], face, log);
  for (let attempt = 0; attempt < 5 && result.status !== 0 && result.text.includes("rate limit"); attempt += 1) {
    spawnSync("sleep", [String(20 * (attempt + 1))]);
    result = run("gleam", ["deps", "download"], face, log);
  }
  return result;
}

/** dir の下の全 file の相対 path と中身をつなげた字(2 回の生成の同じさを見る)。 */
function treeText(dir) {
  const lines = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : 1))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else lines.push(path.relative(dir, full) + "\n" + fs.readFileSync(full, "utf8"));
    }
  };
  walk(dir);
  return lines.join("\n--\n");
}

const runner = path.join(work, "gen-run.mjs");
function generate(app, log) {
  return run(process.execPath, [runner, app, path.join(path.dirname(app), "out")], root, log);
}

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href)};\nmain();\n`);

// ── (a) git 依存の kit(`file://`)────────────────────────────────────────────────
{
  const dir = path.join(work, "a");
  fs.mkdirSync(dir, { recursive: true });
  const kit = path.join(dir, "kit_git");
  writeKit(kit, "kit_git", 'kit = true\nfrom = "file://origin@abc"');
  git(kit, "init", "-b", "main");
  git(kit, "add", ".");
  git(kit, "commit", "-m", "kit_git v1");
  const commit = git(kit, "rev-parse", "HEAD");
  const app = copyArticle(dir);
  addDependency(app, `kit_git = { git = ${JSON.stringify("file://" + kit)}, ref = ${JSON.stringify(commit)} }`);
  const face = path.join(app, "public");
  const download = lockFace(face, "a-deps.txt");
  check("(a) git dependency: gleam deps download locks the face", download.status === 0, download.text.slice(-600));
  const before = fs.readFileSync(path.join(face, "gleam.toml"), "utf8");
  const manifestBefore = fs.readFileSync(path.join(face, "manifest.toml"), "utf8");
  const gen = generate(app, "a-gen.txt");
  const firstTree = treeText(path.join(dir, "out"));
  const execFileSame = (outDir) => treeText(outDir) === firstTree;
  check("(a) git dependency: yumemi/gen exits 0 (no EACCES on the read-only .git files)", gen.status === 0 && gen.text.includes("runtime build and esbuild PASS"), `exit ${gen.status}: ${gen.text.slice(-800)}`);
  // 2 回目は cache(`.git` の無い package)から復元して build する
  const again = generate(app, "a-gen2.txt");
  check("(a) git dependency: a second yumemi/gen restores the cache (no .git) and exits 0 with the same files", again.status === 0 && again.text.includes("runtime build and esbuild PASS") && execFileSame(path.join(dir, "out")), `exit ${again.status}: ${again.text.slice(-800)}`);
  check("(a) git dependency: the source face's gleam.toml and manifest.toml are not rewritten", fs.readFileSync(path.join(face, "gleam.toml"), "utf8") === before && fs.readFileSync(path.join(face, "manifest.toml"), "utf8") === manifestBefore);
  const locked = ffi.locked_packages(face);
  const kitLocked = locked.find((entry) => entry.name === "kit_git");
  check(
    "(a) locked_packages: the git kit is source git with repo, commit and its [yumemi] table",
    kitLocked !== undefined && samePicked(kitLocked, { name: "kit_git", version: "0.1.0", source: "git", repo: "file://" + kit, commit, yumemi: { kit: true, from: "file://origin@abc" } }),
    JSON.stringify(kitLocked),
  );
  const stdlib = locked.find((entry) => entry.name === "gleam_stdlib");
  check("(a) locked_packages: a hex package is source hex with an empty [yumemi] table and no path, repo or commit", stdlib !== undefined && stdlib.source === "hex" && same(stdlib.yumemi, {}) && !("path" in stdlib) && !("repo" in stdlib) && !("commit" in stdlib), JSON.stringify(stdlib));
  const yumemiLocked = locked.find((entry) => entry.name === "yumemi");
  check("(a) locked_packages: yumemi is source local with the absolute path; locked_yumemi still returns its version", yumemiLocked !== undefined && yumemiLocked.source === "local" && yumemiLocked.path === root && ffi.locked_yumemi(face) === yumemiLocked.version && yumemiLocked.version !== "", JSON.stringify(yumemiLocked));
  const cache = path.join(root, "build/yumemi-gen-front-cache/public");
  const cached = fs.existsSync(cache) ? fs.readdirSync(cache).map((key) => path.join(cache, key, "packages/kit_git")) : [];
  check("(a) the dependency cache holds the git package without .git", cached.some((dirPath) => fs.existsSync(path.join(dirPath, "gleam.toml")) && !fs.existsSync(path.join(dirPath, ".git"))), JSON.stringify(cached));
}

// ── (b) 絶対 path の path 依存(lock は Gleam が相対に書く)────────────────────────
{
  const dir = path.join(work, "b");
  fs.mkdirSync(dir, { recursive: true });
  const kit = path.join(dir, "kit_local");
  writeKit(kit, "kit_local", "kit = true");
  const app = copyArticle(dir);
  addDependency(app, `kit_local = { path = ${JSON.stringify(kit)} }`);
  const face = path.join(app, "public");
  const download = lockFace(face, "b-deps.txt");
  const manifestBefore = fs.readFileSync(path.join(face, "manifest.toml"), "utf8");
  check("(b) absolute path dependency: gleam writes the lock with a relative path (the failing shape)", download.status === 0 && /name = "kit_local"[^\n]*source = "local", path = "\.\.[^"]*"/.test(manifestBefore), download.text.slice(-400) + manifestBefore.split("\n").filter((line) => line.includes("kit_local")).join("|"));
  const before = fs.readFileSync(path.join(face, "gleam.toml"), "utf8");
  const gen = generate(app, "b-gen.txt");
  check("(b) absolute path dependency: yumemi/gen exits 0", gen.status === 0 && gen.text.includes("runtime build and esbuild PASS"), `exit ${gen.status}: ${gen.text.slice(-800)}`);
  check("(b) absolute path dependency: the source face's gleam.toml and manifest.toml are not rewritten", fs.readFileSync(path.join(face, "gleam.toml"), "utf8") === before && fs.readFileSync(path.join(face, "manifest.toml"), "utf8") === manifestBefore);
  const kitLocked = ffi.locked_packages(face).find((entry) => entry.name === "kit_local");
  check("(b) locked_packages: the path kit is source local with the absolute path and its [yumemi] table", kitLocked !== undefined && samePicked(kitLocked, { name: "kit_local", version: "0.1.0", source: "local", path: kit, yumemi: { kit: true } }), JSON.stringify(kitLocked));
}

// ── (c) 相対 path の path 依存で lock の無い面 ───────────────────────────────────
{
  const dir = path.join(work, "c");
  fs.mkdirSync(dir, { recursive: true });
  const kit = path.join(dir, "kit_rel");
  writeKit(kit, "kit_rel", "kit = true");
  const app = copyArticle(dir);
  fs.rmSync(path.join(app, "public/manifest.toml"), { force: true });
  // 面は `<dir>/article/public`、kit は `<dir>/kit_rel`
  addDependency(app, 'kit_rel = { path = "../../kit_rel" }');
  const face = path.join(app, "public");
  const before = fs.readFileSync(path.join(face, "gleam.toml"), "utf8");
  const gen = generate(app, "c-gen.txt");
  check("(c) relative path dependency, no lock: yumemi/gen exits 0", gen.status === 0 && gen.text.includes("runtime build and esbuild PASS"), `exit ${gen.status}: ${gen.text.slice(-800)}`);
  check("(c) relative path dependency: the source face's gleam.toml is not rewritten and no manifest.toml appears", fs.readFileSync(path.join(face, "gleam.toml"), "utf8") === before && !fs.existsSync(path.join(face, "manifest.toml")));
}

// ── prepareTemporaryPackage:相対の local を絶対にする(元の面は触らない)─────────────
{
  const dir = path.join(work, "p");
  const face = path.join(dir, "faces/public");
  const temp = path.join(dir, "temp");
  fs.mkdirSync(face, { recursive: true });
  fs.mkdirSync(temp, { recursive: true });
  fs.writeFileSync(path.join(face, "gleam.toml"), [
    'name = "public"', 'version = "0.1.0"', "", "[dependencies]",
    'gleam_stdlib = ">= 0.44.0 and < 2.0.0"',
    'kit_rel = { path = "../../kits/kit_rel" }',
    'kit_abs = { path = "/abs/kit_abs" }',
    "", "[dev-dependencies]", 'kit_dev = { path = "../kit_dev" }', "", "[yumemi]", 'from = "path = \\"../not_a_dependency\\""', "",
  ].join("\n"));
  const manifest = [
    "packages = [",
    '  { name = "gleam_stdlib", version = "1.0.5", build_tools = ["gleam"], requirements = [], otp_app = "gleam_stdlib", source = "hex", outer_checksum = "AA" },',
    '  { name = "kit_rel", version = "0.1.0", build_tools = ["gleam"], requirements = [], source = "local", path = "../../kits/kit_rel" },',
    '  { name = "kit_abs", version = "0.1.0", build_tools = ["gleam"], requirements = [], source = "local", path = "/abs/kit_abs" },',
    "]", "", "[requirements]",
    'gleam_stdlib = { version = ">= 0.44.0 and < 2.0.0" }',
    'kit_rel = { path = "../../kits/kit_rel" }',
    'kit_abs = { path = "/abs/kit_abs" }', "",
  ].join("\n");
  fs.writeFileSync(path.join(face, "manifest.toml"), manifest);
  const tomlBefore = fs.readFileSync(path.join(face, "gleam.toml"), "utf8");
  const rewritten = ffi.prepareTemporaryPackage(face, temp);
  const resolved = path.resolve(face, "../../kits/kit_rel");
  const tempManifest = fs.readFileSync(path.join(temp, "manifest.toml"), "utf8");
  check("temp build: relative path dependencies in gleam.toml become absolute from the source face (both tables), absolute ones and the [yumemi] table are kept", rewritten === fs.readFileSync(path.join(temp, "gleam.toml"), "utf8") && rewritten === tomlBefore.replace('"../../kits/kit_rel"', JSON.stringify(resolved)).replace('"../kit_dev"', JSON.stringify(path.resolve(face, "../kit_dev"))), rewritten);
  check("temp build: local packages and [requirements] in manifest.toml become absolute, hex and absolute entries are kept", tempManifest === manifest.replaceAll('"../../kits/kit_rel"', JSON.stringify(resolved)), tempManifest);
  check("temp build: the source face's files are not rewritten", fs.readFileSync(path.join(face, "gleam.toml"), "utf8") === tomlBefore && fs.readFileSync(path.join(face, "manifest.toml"), "utf8") === manifest);
}

// ── locked_packages の形(Gleam を使わない手書きの lock)─────────────────────────────
{
  const dir = path.join(work, "l");
  fs.mkdirSync(path.join(dir, "build/packages/hex_gear"), { recursive: true });
  fs.mkdirSync(path.join(dir, "build/packages/git_gear"), { recursive: true });
  fs.mkdirSync(path.join(work, "local_gear"), { recursive: true });
  fs.writeFileSync(path.join(dir, "build/packages/hex_gear/gleam.toml"), 'name = "hex_gear"\n[yumemi]\ngear = true\n');
  fs.writeFileSync(path.join(dir, "build/packages/git_gear/gleam.toml"), 'name = "git_gear"\nversion = "2.0.0"\n[yumemi]\ngear = true\ntargets = ["workers", "lambda"]\n# kit = true\n\n[other]\nkit = true\n');
  fs.writeFileSync(path.join(work, "local_gear/gleam.toml"), 'name = "local_gear"\n[yumemi]\ngear = true\nkit = false\ntargets = []\nfrom = "ssh://x@y/z.git@0123"\n');
  fs.writeFileSync(path.join(dir, "manifest.toml"), [
    "# comment", "", "packages = [",
    '  { name = "hex_gear", version = "1.2.3", build_tools = ["gleam"], requirements = ["a", "b"], otp_app = "hex_gear", source = "hex", outer_checksum = "AA" },',
    '  { name = "git_gear", version = "2.0.0", build_tools = ["gleam"], requirements = [], source = "git", repo = "https://example.com/a,b.git", commit = "deadbeef" },',
    '  { name = "local_gear", version = "0.0.1", build_tools = ["gleam"], requirements = [], source = "local", path = "../local_gear" },',
    '  { name = "plain", version = "1.0.0", build_tools = ["gleam"], requirements = [], source = "local", path = "/nowhere/plain" },',
    "]", "", "[requirements]", 'hex_gear = { version = ">= 1.0.0" }', "",
  ].join("\n"));
  const locked = ffi.locked_packages(dir);
  const expected = [
    { name: "hex_gear", version: "1.2.3", source: "hex", yumemi: { gear: true } },
    { name: "git_gear", version: "2.0.0", source: "git", repo: "https://example.com/a,b.git", commit: "deadbeef", yumemi: { gear: true, targets: ["workers", "lambda"] } },
    { name: "local_gear", version: "0.0.1", source: "local", path: path.resolve(dir, "../local_gear"), yumemi: { gear: true, kit: false, targets: [], from: "ssh://x@y/z.git@0123" } },
    // 0.16.0 K1a:`gleam.toml` の無い package は `yumemi: {}` に落とさず、読めない理由を持つ(柏木 P1-3)
    { name: "plain", version: "1.0.0", source: "local", path: "/nowhere/plain", yumemi: {}, unreadable: "/nowhere/plain/gleam.toml is missing" },
  ];
  check("locked_packages: every package of a hand-written lock in lock order with source, path, repo, commit and the [yumemi] table (kit, gear, from, targets)", samePicked(locked, expected), JSON.stringify(locked));
  check("locked_packages: no lock gives an empty list; locked_yumemi gives the empty string for no lock and for no yumemi row", same(ffi.locked_packages(path.join(work, "nowhere")), []) && ffi.locked_yumemi(path.join(work, "nowhere")) === "" && ffi.locked_yumemi(dir) === "");
}

console.log(out.join("\n"));
process.exit(0);
