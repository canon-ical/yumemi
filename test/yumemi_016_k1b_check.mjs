// 0.16.0 K1b ── `yumemi kit` のコマンドと、マシンの中の置き場(`YUMEMI_HOME`)。
// 置き場は最初の 1 回の手順(`init_steps` の形、yumemi は root の path)で作り、`gleam deps download` で lock する。
// 置き場は process の cwd(包みが `cd` した先)。コマンドは compile 済みの `build/dev/javascript/yumemi/yumemi/kit.mjs` を node で呼ぶ(`add` の 1 回だけは包みの
// shell 関数から、置き場で本物の `gleam run -m yumemi/kit` を走らせる)。生成器の kit の段(`gleam run -m yumemi/gen --
// --kit .`、k1a が作る)は PATH の頭の stub の `gleam` が受け、`STUB_FAIL` に名のある kit で exit 4 を返す。
// git は `file://` だけで、外のネットに出ない。面の `gleam build` は article の fixture の public の写しで見る。
// 1 行 1 件の ok / NG。写しは `build/k1b-fx`(git の外)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "k1b-fx");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const kitModule = await import(pathToFileURL(path.join(gleamBuild, "kit.mjs")).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
// yumemi の版と、その minor 1 つの要求は gleam.toml の版から組む(版を上げても照らしの字を替えずに済む形、0.17.0 N1r2)。
const yumemiVersion = read(path.join(root, "gleam.toml")).match(/^version = "([0-9]+\.[0-9]+\.[0-9]+)"$/m)[1];
const [vMajor, vMinor] = yumemiVersion.split(".").map(Number);
const minorRequirement = `>= ${vMajor}.${vMinor}.0 and < ${vMajor}.${vMinor + 1}.0`;
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const home = path.join(work, "home");
const stub = path.join(work, "stub");
const runner = path.join(work, "kit-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "kit.mjs")).href)};\nmain();\n`);
fs.mkdirSync(stub, { recursive: true });
fs.writeFileSync(
  path.join(stub, "gleam"),
  [
    "#!/bin/sh",
    'if [ "$*" = "run -m yumemi/gen -- --kit ." ]; then',
    '  name=$(basename "$PWD")',
    '  echo "stub kit gen: $PWD"',
    '  case " $STUB_FAIL " in *" $name "*) echo "stub: K1 で止める" >&2; exit 4;; esac',
    '  case " $STUB_WRITE " in *" $name "*) mkdir -p "src/$name/gen" && echo "// escapes" > "src/$name/gen/escapes.gleam";; esac',
    "  exit 0",
    "fi",
    'echo "stub gleam: unexpected $*" >&2',
    "exit 99",
    "",
  ].join("\n"),
  { mode: 0o755 },
);
fs.writeFileSync(path.join(work, "gitconfig"), "");

// 素の git(hook 無し・署名無し・名前つき)。fixture の commit と、kit のコマンドが打つ commit の両方に効かせる。
const gitEnv = {
  GIT_CONFIG_GLOBAL: path.join(work, "gitconfig"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};
function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd, encoding: "utf8", env: { ...process.env, ...gitEnv } },
  );
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

let logCount = 0;
function log(name, text) {
  logCount += 1;
  fs.writeFileSync(path.join(work, `${String(logCount).padStart(2, "0")}-${name}.txt`), text);
}

/** `yumemi kit <args>` を面の dir `cwd` で打った形(node で kit.mjs を呼ぶ)。 */
function kit(cwd, args, extra = {}) {
  const result = spawnSync(process.execPath, [runner, cwd, "kit", ...args], {
    cwd: extra.home ?? home,
    encoding: "utf8",
    timeout: 120000,
    env: { ...process.env, ...gitEnv, PATH: `${stub}:${process.env.PATH}`, STUB_FAIL: extra.fail ?? "", STUB_WRITE: extra.write ?? "" },
  });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  log(`kit-${args.join("-").replace(/[^a-z0-9_-]/gi, "_").slice(0, 40)}`, text);
  return { status: result.status, text };
}

function run(command, args, cwd, name, env = {}) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000, env: { ...process.env, ...env } });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  log(name, text);
  return { status: result.status, text };
}

// Hex の API は続けて叩くと rate limit で落ちる(poc-4points の 1)。落ちたら間を置いてやり直す。
function gleamRetry(args, cwd, name) {
  let result = run("gleam", args, cwd, name);
  for (let attempt = 0; attempt < 5 && result.status !== 0 && /rate limit|Hex API/i.test(result.text); attempt += 1) {
    spawnSync("sleep", [String(20 * (attempt + 1))]);
    result = run("gleam", args, cwd, name);
  }
  return result;
}

/** article の fixture の public の写し(yumemi は root の絶対 path、lock は fixture のまま)。 */
function copyFace(name) {
  const face = path.join(work, name);
  fs.cpSync(path.join(root, "gen/fixtures/article/public"), face, { recursive: true });
  fs.rmSync(path.join(face, "build"), { recursive: true, force: true });
  const toml = path.join(face, "gleam.toml");
  fs.writeFileSync(toml, read(toml).replace('path = "../../../.."', `path = ${JSON.stringify(root)}`));
  const manifest = path.join(face, "manifest.toml");
  fs.writeFileSync(manifest, read(manifest).replaceAll('path = "../../../.."', `path = ${JSON.stringify(path.relative(face, root))}`));
  return face;
}

/** 他人が出した kit の形(`[yumemi]` の表と 1 つの関数)を `dir` に置いて commit する。 */
function otherKit(dir, name, table) {
  fs.mkdirSync(path.join(dir, "src", name), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "gleam.toml"),
    `name = "${name}"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\ngleam_stdlib = ">= 0.44.0 and < 2.0.0"\n${table}`,
  );
  fs.writeFileSync(path.join(dir, "src", name, "hello.gleam"), "pub fn hello() -> String {\n  \"hello\"\n}\n");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", `${name} v1`);
  return git(dir, "rev-parse", "HEAD");
}

const lockedCommit = (face, name) => read(path.join(face, "manifest.toml")).match(new RegExp(`name = "${name}"[^\\n]*commit = "([0-9a-f]+)"`))?.[1] ?? "";

// ── 置き場:最初の 1 回の手順 ─────────────────────────────────────────────────────
{
  fs.mkdirSync(path.join(home, "kits"), { recursive: true });
  fs.mkdirSync(path.join(home, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(home, "gleam.toml"),
    `name = "yumemi_home"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\nyumemi = { path = ${JSON.stringify(root)} }\n`,
  );
  // yumemi の依存の版は fixture の lock を借りて Hex の解決を減らす。
  const manifest = read(path.join(root, "gen/fixtures/article/public/manifest.toml"))
    .replaceAll('path = "../../../.."', `path = ${JSON.stringify(path.relative(home, root))}`)
    .replace(/\n\[requirements\][\s\S]*$/, `\n[requirements]\nyumemi = { path = ${JSON.stringify(root)} }\n`);
  fs.writeFileSync(path.join(home, "manifest.toml"), manifest);
  const download = gleamRetry(["deps", "download"], home, "home-deps");
  check("init: the home package downloads its dependencies", download.status === 0, download.text.slice(-400));
  check("init: the home lock holds yumemi", new RegExp(`name = "yumemi", version = "${escapeRe(yumemiVersion)}"[^\\n]*source = "local"`).test(read(path.join(home, "manifest.toml"))));
  const empty = kit(work, ["list"]);
  check("list: an empty home says there is no kit", empty.status === 0 && empty.text.includes("No kits in your place"), empty.text);
}

// ── new ──────────────────────────────────────────────────────────────────────
const kitA = path.join(home, "kits/kit_a");
{
  const made = kit(work, ["new", "kit_a"]);
  const toml = read(path.join(kitA, "gleam.toml"));
  check("new: exit 0", made.status === 0, made.text);
  check("new: gleam.toml has the kit mark and the home lock's minor", toml.includes(`yumemi = "${minorRequirement}"`) && toml.includes("[yumemi]\nkit = true\n") && toml.startsWith('name = "kit_a"\n'), toml);
  check("new: src/<name>/, src/escapes/ and a git repo", fs.existsSync(path.join(kitA, "src/kit_a")) && fs.existsSync(path.join(kitA, "src/escapes")) && fs.existsSync(path.join(kitA, ".git")));
  const built = gleamRetry(["build"], kitA, "kit_a-build");
  check("new: the scaffold builds as a Gleam package", built.status === 0, built.text.slice(-400));
  const again = kit(work, ["new", "kit_a"]);
  check("new: stops on a name already in the home", again.status === 1 && again.text.includes("already exists"), again.text);
  const bad = kit(work, ["new", "Kit-A"]);
  check("new: stops on a name that is not a package name", bad.status === 1 && !fs.existsSync(path.join(home, "kits/Kit-A")), bad.text);
  const bare = path.join(work, "home-bare");
  fs.mkdirSync(bare, { recursive: true });
  const nolock = kit(work, ["new", "kit_x"], { home: bare });
  check("new: stops when the home has no yumemi lock", nolock.status === 1 && nolock.text.includes("gleam deps download") && !fs.existsSync(path.join(bare, "kits/kit_x")), nolock.text);
  fs.writeFileSync(path.join(kitA, "src/kit_a/hello.gleam"), "pub fn hello() -> String {\n  \"hello\"\n}\n");
  git(kitA, "add", ".");
  git(kitA, "commit", "-q", "-m", "kit_a v1");
}

// ── check / list ─────────────────────────────────────────────────────────────────
{
  const passed = kit(work, ["check", "kit_a"]);
  check("check: exit 0 and the kit stage runs in the kit's dir", passed.status === 0 && passed.text.includes(`stub kit gen: ${kitA}`), passed.text);
  const listed = kit(work, ["list"]);
  check("list: shows the kit, its yumemi requirement and the last check", listed.status === 0 && new RegExp(`kit_a {2}yumemi ${escapeRe(minorRequirement)} {2}check: passed \\(exit 0, [0-9a-f]{7}\\)\\n`).test(listed.text), listed.text);
  const failed = kit(work, ["check", "kit_a"], { fail: "kit_a" });
  check("check: passes the kit stage's exit and output through", failed.status === 4 && failed.text.includes("stub: K1 で止める"), failed.text);
  const relisted = kit(work, ["list"]);
  check("list: shows a stopped check", relisted.text.includes("check: stopped (exit 4"), relisted.text);
  const here = kit(kitA, ["check"]);
  check("check: without a name checks the kit in the current dir", here.status === 0 && here.text.includes(`stub kit gen: ${kitA}`), here.text);
  const missing = kit(work, ["check", "kit_nope"]);
  const noGit = path.join(home, "kits/kit_nogit");
  fs.mkdirSync(noGit, { recursive: true });
  fs.writeFileSync(path.join(noGit, "gleam.toml"), 'name = "kit_nogit"\n\n[yumemi]\nkit = true\n');
  const outer = kit(work, ["publish", "kit_nogit"]);
  check("publish: stops on a kit that is not its own git repo (never touches the outer repo)", outer.status === 1 && outer.text.includes("is not its own git repo"), outer.text);
  fs.rmSync(noGit, { recursive: true, force: true });
  check("check: stops on a name not in the home and lists the home", missing.status === 1 && missing.text.includes("The kits in your place: kit_a"), missing.text);
  kit(work, ["check", "kit_a"]);
}

// ── add(path)── 包みから、置き場で本物の `gleam run -m yumemi/kit` を走らせる ──────────────────
const face = copyFace("face");
const faceToml = path.join(face, "gleam.toml");
const original = read(faceToml);
{
  const shell = kitModule.wrapper();
  const wrapped = run("bash", ["-c", `${shell}\ncd ${JSON.stringify(face)} && yumemi kit add kit_a`], face, "wrapper-add", { ...gitEnv, YUMEMI_HOME: home });
  const after = read(faceToml);
  const line = `kit_a = { path = ${JSON.stringify(kitA)} }`;
  check("add: through the wrapper, exit 0", wrapped.status === 0, wrapped.text.slice(-600));
  check("add: the wrapper passes the face's dir taken before cd", after.includes(line), after);
  const expected = original.replace('sketch = ">= 4.2.1 and < 5.0.0"\n', `sketch = ">= 4.2.1 and < 5.0.0"\n${line}\n`);
  check("add: one line added at the end of [dependencies], nothing else changed", after === expected, after);
  const built = gleamRetry(["build"], face, "face-build-path");
  check("add: gleam build passes on the face", built.status === 0 && built.text.includes("Compiling kit_a"), built.text.slice(-600));
  check("add: gleam's lock has the kit as a local source", /name = "kit_a"[^\n]*source = "local"/.test(read(path.join(face, "manifest.toml"))));
  const twice = kit(face, ["add", "kit_a"]);
  check("add: stops on a kit already in the face", twice.status === 1 && twice.text.includes("kit update kit_a") && read(faceToml) === after, twice.text);
  const nope = kit(face, ["add", "kit_nope"]);
  check("add: stops on a name not in the home and writes nothing", nope.status === 1 && nope.text.includes("is not in your place") && read(faceToml) === after, nope.text);
  const notFace = kit(work, ["add", "kit_a"]);
  check("add: stops outside a Gleam package", notFace.status === 1 && notFace.text.includes("has no gleam.toml"), notFace.text);
  const inHome = kit(home, ["add", "kit_a"]);
  check("add: stops in the home itself", inHome.status === 1 && inHome.text.includes("is your yumemi home, not a face") && !read(path.join(home, "gleam.toml")).includes("kit_a"), inHome.text);
  const same = kit(face, ["update", "kit_a"]);
  check("update: a path dependency needs no rewrite", same.status === 0 && same.text.includes("nothing to rewrite") && read(faceToml) === after, same.text);
}

// ── publish ────────────────────────────────────────────────────────────────────
const originA = path.join(work, "origin/kit_a.git");
{
  const noOrigin = kit(work, ["publish", "kit_a"]);
  check("publish: stops without an origin and shows how to add one", noOrigin.status === 1 && noOrigin.text.includes("remote add origin"), noOrigin.text);
  fs.mkdirSync(originA, { recursive: true });
  git(originA, "init", "-q", "--bare");
  git(kitA, "remote", "add", "origin", `file://${originA}`);
  const failing = kit(work, ["publish", "kit_a"], { fail: "kit_a" });
  check("publish: a kit that fails check is not pushed", failing.status === 4 && spawnSync("git", ["-C", originA, "rev-parse", "main"]).status !== 0, failing.text);
  fs.writeFileSync(path.join(kitA, "src/kit_a/dirty.gleam"), "pub fn dirty() -> Int {\n  1\n}\n");
  const dirty = kit(work, ["publish", "kit_a"]);
  check("publish: stops on uncommitted changes", dirty.status === 1 && dirty.text.includes("has uncommitted changes"), dirty.text);
  git(kitA, "config", "status.showUntrackedFiles", "no");
  const hidden = kit(work, ["publish", "kit_a"]);
  check("publish: stops on untracked files even when git hides them", hidden.status === 1 && hidden.text.includes("dirty.gleam"), hidden.text);
  git(kitA, "add", ".");
  git(kitA, "commit", "-q", "-m", "kit_a v2");
  const rewritten = kit(work, ["publish", "kit_a"], { write: "kit_a" });
  check("publish: stops when check rewrites a file", rewritten.status === 1 && rewritten.text.includes("escapes.gleam") && spawnSync("git", ["-C", originA, "rev-parse", "main"]).status !== 0, rewritten.text);
  fs.rmSync(path.join(kitA, "src/kit_a/gen"), { recursive: true, force: true });
  const published = kit(work, ["publish", "kit_a"]);
  check("publish: exit 0 and origin has the kit's commit", published.status === 0 && git(originA, "rev-parse", "main") === git(kitA, "rev-parse", "HEAD"), published.text);
}

// ── add --git / update ─────────────────────────────────────────────────────────────
{
  const faceGit = copyFace("face_git");
  const toml = path.join(faceGit, "gleam.toml");
  const commit1 = git(kitA, "rev-parse", "HEAD");
  const added = kit(faceGit, ["add", "kit_a", "--git"]);
  const line1 = `kit_a = { git = ${JSON.stringify(`file://${originA}`)}, ref = ${JSON.stringify(commit1)} }`;
  check("add --git: writes the origin and the commit's sha", added.status === 0 && read(toml).includes(line1), added.text + read(toml));
  const built1 = gleamRetry(["build"], faceGit, "face-build-git1");
  check("add --git: gleam build passes and the lock pins the commit", built1.status === 0 && lockedCommit(faceGit, "kit_a") === commit1, built1.text.slice(-600));
  fs.writeFileSync(path.join(kitA, "src/kit_a/more.gleam"), "pub fn more() -> Int {\n  2\n}\n");
  git(kitA, "add", ".");
  git(kitA, "commit", "-q", "-m", "kit_a v3");
  const unpushed = kit(faceGit, ["update", "kit_a"]);
  check("update: stops when the kit's commit is not on origin", unpushed.status === 1 && unpushed.text.includes("kit publish kit_a") && read(toml).includes(line1), unpushed.text);
  kit(work, ["publish", "kit_a"]);
  const commit2 = git(kitA, "rev-parse", "HEAD");
  const before = read(toml);
  const updated = kit(faceGit, ["update", "kit_a"]);
  const line2 = `kit_a = { git = ${JSON.stringify(`file://${originA}`)}, ref = ${JSON.stringify(commit2)} }`;
  check("update: rewrites the ref to the new sha, nothing else changed", updated.status === 0 && read(toml) === before.replace(line1, line2), updated.text + read(toml));
  const built2 = gleamRetry(["build"], faceGit, "face-build-git2");
  check("update: gleam build moves the lock to the new commit", built2.status === 0 && lockedCommit(faceGit, "kit_a") === commit2, built2.text.slice(-600) + lockedCommit(faceGit, "kit_a"));
  const missing = kit(faceGit, ["update", "kit_b"]);
  check("update: stops on a kit the face does not use", missing.status === 1 && missing.text.includes("kit add kit_b"), missing.text);
  kit(work, ["new", "kit_b"]);
  const noOrigin = kit(faceGit, ["add", "kit_b", "--git"]);
  check("add --git: stops on a kit without an origin", noOrigin.status === 1 && noOrigin.text.includes("has no origin") && !read(toml).includes("kit_b"), noOrigin.text);
}

// ── 置き場の kit でない行には触らない ─────────────────────────────────────────────────
{
  const faceOther = copyFace("face_other");
  const toml = path.join(faceOther, "gleam.toml");
  fs.writeFileSync(toml, read(toml).replace("[dependencies]\n", '[dependencies]\nkit_a = { path = "../shared/kit_a" }\n'));
  const before = read(toml);
  const up = kit(faceOther, ["update", "kit_a"]);
  check("update: stops on a path line that does not point at the home's kit", up.status === 1 && up.text.includes("does not point at the kit in your place") && read(toml) === before, up.text);
  const off = kit(faceOther, ["remove", "kit_a"]);
  check("remove: stops on a path line that does not point at the home's kit", off.status === 1 && read(toml) === before, off.text);
  const hex = kit(faceOther, ["remove", "gleam_stdlib"]);
  check("remove: stops on a dependency that is not a kit", hex.status === 1 && read(toml) === before, hex.text);
}

// ── remove ─────────────────────────────────────────────────────────────────────
{
  const removed = kit(face, ["remove", "kit_a"]);
  check("remove: the face's gleam.toml is back to the original byte for byte", removed.status === 0 && read(faceToml) === original, removed.text);
  check("remove: the kit stays in the home", fs.existsSync(path.join(kitA, "gleam.toml")));
  const again = kit(face, ["remove", "kit_a"]);
  check("remove: stops on a kit the face does not use", again.status === 1 && read(faceToml) === original, again.text);
}

// ── add <url> ──────────────────────────────────────────────────────────────────
{
  const other = path.join(work, "others/kit_o");
  const commit = otherKit(other, "kit_o", "\n[yumemi]\nkit = true\n");
  const url = `file://${other}`;
  const added = kit(face, ["add", url]);
  const taken = path.join(home, "kits/kit_o");
  const toml = read(path.join(taken, "gleam.toml"));
  check("add <url>: exit 0 and the kit is cloned into the home", added.status === 0 && fs.existsSync(path.join(taken, ".git")), added.text);
  check("add <url>: [yumemi] from holds the url and the commit", toml.includes(`[yumemi]\nkit = true\nfrom = ${JSON.stringify(`${url}@${commit}`)}\n`), toml);
  check("add <url>: the from is committed and the other's origin is dropped", git(taken, "status", "--porcelain") === "" && spawnSync("git", ["-C", taken, "remote"], { encoding: "utf8" }).stdout.trim() === "", git(taken, "status", "--porcelain"));
  check("add <url>: check ran before the face was written", added.text.indexOf(`stub kit gen: ${taken}`) >= 0 && added.text.indexOf(`stub kit gen: ${taken}`) < added.text.indexOf("Wrote:"), added.text);
  check("add <url>: the face has the absolute path line", read(faceToml).includes(`kit_o = { path = ${JSON.stringify(taken)} }`), read(faceToml));
  kit(face, ["remove", "kit_o"]);

  const plain = path.join(work, "others/not_kit");
  otherKit(plain, "not_kit", "");
  const refused = kit(face, ["add", `file://${plain}`]);
  check("add <url>: stops on a repo without the kit mark and leaves nothing", refused.status === 1 && refused.text.includes("is not a kit") && !fs.existsSync(path.join(home, "kits/not_kit")) && !fs.existsSync(path.join(home, "kits/.incoming")) && read(faceToml) === original, refused.text);
  const failing = path.join(work, "others/kit_p");
  otherKit(failing, "kit_p", "\n[yumemi]\nkit = true\n");
  const stopped = kit(face, ["add", `file://${failing}`], { fail: "kit_p" });
  check("add <url>: a kit that fails check stays in the home and is not written to the face", stopped.status === 4 && fs.existsSync(path.join(home, "kits/kit_p/gleam.toml")) && read(faceToml) === original, stopped.text);
  const badName = path.join(work, "others/bad_name");
  otherKit(badName, "BadKit", "\n[yumemi]\nkit = true\n");
  const named = kit(face, ["add", `file://${badName}`]);
  check("add <url>: stops on a kit whose name is not a package name and leaves nothing", named.status === 1 && named.text.includes("cannot name a kit") && !fs.existsSync(path.join(home, "kits/.incoming")) && read(faceToml) === original, named.text);
  const relative = path.join(work, "others/kit_r");
  otherKit(relative, "kit_r", "\n[yumemi]\nkit = true\n");
  const rel = kit(face, ["add", "../others/kit_r"]);
  check("add <url>: a relative path is read from the face's dir", rel.status === 0 && read(path.join(home, "kits/kit_r/gleam.toml")).includes(`from = ${JSON.stringify(`${relative}@`).slice(0, -1)}`), rel.text);
  kit(face, ["remove", "kit_r"]);
  const all = kit(work, ["check"], { fail: "kit_p" });
  check("check: without a name outside a kit checks every kit and returns the worst exit", all.status === 4 && ["kit_a", "kit_b", "kit_o", "kit_p", "kit_r"].every((name) => all.text.includes(`stub kit gen: ${path.join(home, "kits", name)}`)), all.text);
  const twice = kit(face, ["add", url]);
  check("add <url>: stops when the home already has the name", twice.status === 1 && twice.text.includes("is already in your place") && read(faceToml) === original, twice.text);
}

console.log(out.join("\n"));
