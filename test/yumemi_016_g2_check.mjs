// 0.16.0 G2 ── `yumemi gear` のコマンドと、置き場の `gears/`(`YUMEMI_HOME`)。k1b の `yumemi_016_k1b_check.mjs` の型に揃える。
// 置き場は最初の 1 回の手順(yumemi は root の path)で作り、`gleam deps download` で lock する。置き場は process の cwd。
// コマンドは compile 済みの `build/dev/javascript/yumemi/yumemi/kit.mjs` を node で呼ぶ(`add` の 1 回だけは包みの shell 関数から、
// 置き場で本物の `gleam run -m yumemi/kit` を走らせる)。**gear の check の段は本物**:PATH の頭の stub の `gleam` が
// `run -m yumemi/gen/gear -- --gear .` だけを受け、compile 済みの `yumemi/gen/gear` の `main` を node で gear の dir から呼ぶ
// (`gleam run` が gear の依存を Hex から取ってくる所だけを省く)。git は `file://` だけで、外のネットに出ない。
// 1 行 1 件の ok / NG。写しは `build/g2-fx`(git の外)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "g2-fx");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const kitModule = await import(pathToFileURL(path.join(gleamBuild, "kit.mjs")).href);
const gearModule = await import(pathToFileURL(path.join(gleamBuild, "gen/gear.mjs")).href);
const { toList: toGleamList } = await import(pathToFileURL(path.join(root, "build/dev/javascript/yumemi/gleam.mjs")).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
// yumemi の版と、その minor 1 つの要求は gleam.toml の版から組む(版を上げても照らしの字を替えずに済む形、0.17.0 N1r2)。
const yumemiVersion = read(path.join(root, "gleam.toml")).match(/^version = "([0-9]+\.[0-9]+\.[0-9]+)"$/m)[1];
const [vMajor, vMinor] = yumemiVersion.split(".").map(Number);
const minorRequirement = `>= ${vMajor}.${vMinor}.0 and < ${vMajor}.${vMinor + 1}.0`;
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const home = path.join(work, "home");
const stub = path.join(work, "stub");
const runner = path.join(work, "kit-run.mjs");
const gearRunner = path.join(work, "gear-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "kit.mjs")).href)};\nmain();\n`);
fs.writeFileSync(gearRunner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "gen/gear.mjs")).href)};\nmain();\n`);
fs.mkdirSync(stub, { recursive: true });
fs.writeFileSync(
  path.join(stub, "gleam"),
  [
    "#!/bin/sh",
    'if [ "$*" = "run -m yumemi/gen/gear -- --gear ." ]; then',
    '  echo "stub gleam run, real gear stage: $PWD"',
    `  exec ${JSON.stringify(process.execPath)} ${JSON.stringify(gearRunner)} --gear .`,
    "fi",
    'if [ "$*" = "run -m yumemi/gen -- --kit ." ]; then',
    '  echo "stub kit gen: $PWD"',
    "  exit 0",
    "fi",
    'echo "stub gleam: unexpected $*" >&2',
    "exit 99",
    "",
  ].join("\n"),
  { mode: 0o755 },
);
fs.writeFileSync(path.join(work, "gitconfig"), "");

// 素の git(hook 無し・署名無し・名前つき)。fixture の commit と、コマンドが打つ commit の両方に効かせる。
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
const commit = (dir, message) => {
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", message);
  return git(dir, "rev-parse", "HEAD");
};

let logCount = 0;
function log(name, text) {
  logCount += 1;
  fs.writeFileSync(path.join(work, `${String(logCount).padStart(2, "0")}-${name}.txt`), text);
}

/** `yumemi <word> <args>` を `cwd` で打った形(node で kit.mjs を呼ぶ)。 */
function yumemi(word, cwd, args, extra = {}) {
  const result = spawnSync(process.execPath, [runner, cwd, word, ...args], {
    cwd: extra.home ?? home,
    encoding: "utf8",
    timeout: 120000,
    env: { ...process.env, ...gitEnv, PATH: `${stub}:${process.env.PATH}` },
  });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  log(`${word}-${args.join("-").replace(/[^a-z0-9_-]/gi, "_").slice(0, 40)}`, text);
  return { status: result.status, text };
}
const gear = (cwd, args, extra) => yumemi("gear", cwd, args, extra);
const kit = (cwd, args, extra) => yumemi("kit", cwd, args, extra);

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

/** アプリの代わりの Gleam package:article の fixture の public の写し(yumemi は root の絶対 path、lock は fixture のまま)。 */
function copyApp(name) {
  const app = path.join(work, name);
  fs.cpSync(path.join(root, "gen/fixtures/article/public"), app, { recursive: true });
  fs.rmSync(path.join(app, "build"), { recursive: true, force: true });
  const toml = path.join(app, "gleam.toml");
  fs.writeFileSync(toml, read(toml).replace('path = "../../../.."', `path = ${JSON.stringify(root)}`));
  const manifest = path.join(app, "manifest.toml");
  fs.writeFileSync(manifest, read(manifest).replaceAll('path = "../../../.."', `path = ${JSON.stringify(path.relative(app, root))}`));
  return app;
}

/** 他人が出した gear の形(`[yumemi]` の表と 1 つの関数、`files` は足す file)を `dir` に置いて commit する。 */
function otherGear(dir, name, table, files = {}) {
  write(
    path.join(dir, "gleam.toml"),
    `name = "${name}"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\ngleam_stdlib = ">= 0.44.0 and < 2.0.0"\n${table}`,
  );
  write(path.join(dir, "src", name, "hello.gleam"), "pub fn hello() -> String {\n  \"hello\"\n}\n");
  for (const [file, text] of Object.entries(files)) write(path.join(dir, file), text);
  git(dir, "init", "-q", "-b", "main");
  return commit(dir, `${name} v1`);
}

const lockedCommit = (app, name) => read(path.join(app, "manifest.toml")).match(new RegExp(`name = "${name}"[^\\n]*commit = "([0-9a-f]+)"`))?.[1] ?? "";
const remoteMain = (bare) => spawnSync("git", ["-C", bare, "rev-parse", "main"], { encoding: "utf8" });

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
  const empty = gear(work, ["list"]);
  check("list: an empty home says there is no gear", empty.status === 0 && empty.text.includes("No gears in your place") && empty.text.includes(path.join(home, "gears")), empty.text);
  const usage = gear(work, ["frobnicate"]);
  check("usage: an unknown verb is exit 2 and shows the gear verbs", usage.status === 2 && usage.text.includes("Usage: yumemi gear <new|") && !usage.text.includes("Usage: yumemi kit"), usage.text);
  const neither = spawnSync(process.execPath, [runner, work, "widget", "list"], { cwd: home, encoding: "utf8" });
  check("usage: a word other than kit and gear is exit 2 and shows both", neither.status === 2 && neither.stderr.includes("yumemi kit <new|") && neither.stderr.includes("yumemi gear <new|"), neither.stderr);
}

// ── new ──────────────────────────────────────────────────────────────────────
const gearA = path.join(home, "gears/gear_a");
{
  const made = gear(work, ["new", "gear_a"]);
  const toml = read(path.join(gearA, "gleam.toml"));
  check("new: exit 0", made.status === 0 && made.text.includes("yumemi gear check gear_a"), made.text);
  check(
    "new: gleam.toml has the gear mark, the home lock's minor, and no targets",
    toml === `name = "gear_a"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\ngleam_stdlib = ">= 0.44.0 and < 2.0.0"\nyumemi = "${minorRequirement}"\n\n[yumemi]\ngear = true\n`,
    toml,
  );
  check(
    "new: src/<name>/.gitkeep, .gitignore, a git repo without a commit, and no src/escapes/",
    fs.existsSync(path.join(gearA, "src/gear_a/.gitkeep")) &&
      read(path.join(gearA, ".gitignore")) === "build/\n" &&
      fs.existsSync(path.join(gearA, ".git")) &&
      spawnSync("git", ["-C", gearA, "rev-parse", "HEAD"]).status !== 0 &&
      !fs.existsSync(path.join(gearA, "src/escapes")),
  );
  check("new: the gear goes to gears/, not kits/", !fs.existsSync(path.join(home, "kits/gear_a")));
  const again = gear(work, ["new", "gear_a"]);
  check("new: stops on a name already in the home", again.status === 1 && again.text.includes("already exists"), again.text);
  const bad = gear(work, ["new", "Gear-A"]);
  check("new: stops on a name that is not a package name", bad.status === 1 && bad.text.includes("cannot name a gear") && !fs.existsSync(path.join(home, "gears/Gear-A")), bad.text);
  const bare = path.join(work, "home-bare");
  fs.mkdirSync(bare, { recursive: true });
  const nolock = gear(work, ["new", "gear_x"], { home: bare });
  check("new: stops when the home has no yumemi lock", nolock.status === 1 && nolock.text.includes("gleam deps download") && !fs.existsSync(path.join(bare, "gears/gear_x")), nolock.text);
  write(path.join(gearA, "src/gear_a/hello.gleam"), "pub fn hello() -> String {\n  \"hello\"\n}\n");
  write(path.join(gearA, "src/gear_a/clock.mjs"), "export const now = (x) => x.vars(x.names.zone);\n");
  commit(gearA, "gear_a v1");
}

// ── check / list ─────────────────────────────────────────────────────────────────
{
  const passed = gear(work, ["check", "gear_a"]);
  check("check: exit 0 and the real gear stage runs in the gear's dir", passed.status === 0 && passed.text.includes(`real gear stage: ${gearA}`) && passed.text.includes(`Applied the gear articles: ${gearA}`), passed.text);
  check("check: the result goes to gear-checks/, not the kit's checks/", read(path.join(home, "gear-checks/gear_a")).startsWith("exit 0\ncommit ") && !fs.existsSync(path.join(home, "checks/gear_a")));
  const listed = gear(work, ["list"]);
  check("list: shows the gear, its yumemi requirement and the last check", listed.status === 0 && new RegExp(`gear_a {2}yumemi ${escapeRe(minorRequirement)} {2}check: passed \\(exit 0, [0-9a-f]{7}\\)\\n`).test(listed.text), listed.text);

  // 止まる形:targets を書かない gear の Workers の部品(第 55 条)と env の読み(第 56 条)。止めの文言と exit 4 をそのまま返す
  write(path.join(gearA, "src/gear_a/media.mjs"), "export const get = (x, key) => x.env.MEDIA.get(key);\nexport const host = (x) => x.env.HOST;\n");
  const failed = gear(work, ["check", "gear_a"]);
  check(
    "check: stops with exit 4 on Workers parts in an untargeted gear and on an env read",
    failed.status === 4 &&
      failed.text.includes("gear_a/src/gear_a/media.mjs:1: env.MEDIA.get( is a Workers part (article 55)") &&
      failed.text.includes('write targets = ["workers"]') &&
      failed.text.includes("gear_a/src/gear_a/media.mjs:2: x.env.HOST reads env (article 56)") &&
      failed.text.includes("Exit code: 4"),
    failed.text,
  );
  const relisted = gear(work, ["list"]);
  check("list: shows a stopped check", relisted.text.includes("check: stopped (exit 4"), relisted.text);

  // 止まる形:gear が Gleam で import する gear でない local の package の Workers の部品(第 56 条、P1-3)
  fs.rmSync(path.join(gearA, "src/gear_a/media.mjs"));
  const helper = path.join(work, "helpers/kv_helper");
  write(path.join(helper, "gleam.toml"), 'name = "kv_helper"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\ngleam_stdlib = ">= 0.44.0 and < 2.0.0"\n');
  write(path.join(helper, "src/kv_helper_ffi.mjs"), 'import { env } from "cloudflare:workers";\nexport const get = (k) => env.KV.get(k);\n');
  const toml = path.join(gearA, "gleam.toml");
  const plain = read(toml);
  fs.writeFileSync(toml, plain.replace("[dependencies]\n", `[dependencies]\nkv_helper = { path = ${JSON.stringify(helper)} }\n`));
  const helped = gear(work, ["check", "gear_a"]);
  check(
    "check: stops on Workers parts in a non-gear local package the gear imports",
    helped.status === 4 &&
      helped.text.includes('kv_helper/src/kv_helper_ffi.mjs:1: in a package gear gear_a imports, import "cloudflare:workers" is a Workers part (article 56)') &&
      helped.text.includes("kv_helper/src/kv_helper_ffi.mjs:2: in a package gear gear_a imports, env.KV.get( is a Workers part"),
    helped.text,
  );
  fs.writeFileSync(toml, plain);

  const here = gear(gearA, ["check"]);
  check("check: without a name checks the gear in the current dir", here.status === 0 && here.text.includes(`real gear stage: ${gearA}`), here.text);
  const missing = gear(work, ["check", "gear_nope"]);
  check("check: stops on a name not in the home and lists the home's gears", missing.status === 1 && missing.text.includes("The gears in your place: gear_a") && missing.text.includes(path.join(home, "gears")), missing.text);
  const notGear = path.join(home, "gears/not_gear");
  write(path.join(notGear, "gleam.toml"), 'name = "not_gear"\nversion = "0.1.0"\n\n[yumemi]\nkit = true\n');
  const unmarked = gear(work, ["check", "not_gear"]);
  check("check: stops on a dir in gears/ without the gear mark", unmarked.status === 1 && unmarked.text.includes("has no [yumemi] gear = true"), unmarked.text);
  fs.rmSync(notGear, { recursive: true, force: true });
  const noGit = path.join(home, "gears/gear_nogit");
  write(path.join(noGit, "gleam.toml"), 'name = "gear_nogit"\n\n[yumemi]\ngear = true\n');
  const outer = gear(work, ["publish", "gear_nogit"]);
  check("publish: stops on a gear that is not its own git repo (never touches the outer repo)", outer.status === 1 && outer.text.includes("is not its own git repo"), outer.text);
  fs.rmSync(noGit, { recursive: true, force: true });
  gear(work, ["check", "gear_a"]);
}

// ── kit と gear は置き場で混ざらない ──────────────────────────────────────────────────
{
  const kitSame = kit(work, ["new", "gear_a"]);
  check("kit/gear: a kit and a gear may share a name in the home", kitSame.status === 0 && fs.existsSync(path.join(home, "kits/gear_a/src/escapes")) && read(path.join(home, "kits/gear_a/gleam.toml")).includes("kit = true"), kitSame.text);
  const kits = kit(work, ["list"]);
  const gears = gear(work, ["list"]);
  check("kit/gear: kit list shows only kits and gear list only gears", /^gear_a {2}yumemi .*check: none$/m.test(kits.text) && /^gear_a {2}yumemi .*check: passed/m.test(gears.text), kits.text + gears.text);
  const kitCheck = kit(work, ["check", "gear_a"]);
  check("kit/gear: kit check runs the kit stage, not the gear stage", kitCheck.status === 0 && kitCheck.text.includes(`stub kit gen: ${path.join(home, "kits/gear_a")}`) && !kitCheck.text.includes("real gear stage"), kitCheck.text);
  fs.rmSync(path.join(home, "kits/gear_a"), { recursive: true, force: true });
  fs.rmSync(path.join(home, "checks/gear_a"), { force: true });
}

// ── add(path)── 包みから、置き場で本物の `gleam run -m yumemi/kit` を走らせる ──────────────────
const app = copyApp("app");
const appToml = path.join(app, "gleam.toml");
const original = read(appToml);
{
  const shell = kitModule.wrapper();
  const wrapped = run("bash", ["-c", `${shell}\ncd ${JSON.stringify(app)} && yumemi gear add gear_a`], app, "wrapper-add", { ...gitEnv, YUMEMI_HOME: home });
  const after = read(appToml);
  const line = `gear_a = { path = ${JSON.stringify(gearA)} }`;
  check("add: through the wrapper, exit 0", wrapped.status === 0 && wrapped.text.includes("the app's generator applies the gear's articles 53–57"), wrapped.text.slice(-600));
  const expected = original.replace('sketch = ">= 4.2.1 and < 5.0.0"\n', `sketch = ">= 4.2.1 and < 5.0.0"\n${line}\n`);
  check("add: one line added at the end of [dependencies], nothing else changed", after === expected, after);
  const built = gleamRetry(["build"], app, "app-build-path");
  check("add: gleam build passes on the app", built.status === 0 && built.text.includes("Compiling gear_a"), built.text.slice(-600));
  check("add: gleam's lock has the gear as a local source", /name = "gear_a"[^\n]*source = "local"/.test(read(path.join(app, "manifest.toml"))));
  const articles = gearModule.check(app, toGleamList(["workers", "lambda"]));
  check("add: the app's lock passes the generator's articles 53〜57 with the gear (untargeted gear, both targets)", articles.toArray().length === 0, JSON.stringify(articles.toArray()));
  const twice = gear(app, ["add", "gear_a"]);
  check("add: stops on a gear already in the app", twice.status === 1 && twice.text.includes(" is already in the app's gleam.toml. To move it, run yumemi gear update gear_a") && read(appToml) === after, twice.text);
  const nope = gear(app, ["add", "gear_nope"]);
  check("add: stops on a name not in the home and writes nothing", nope.status === 1 && nope.text.includes("is not in your place") && read(appToml) === after, nope.text);
  const notApp = gear(work, ["add", "gear_a"]);
  check("add: stops outside a Gleam package", notApp.status === 1 && notApp.text.includes("has no gleam.toml. Run it in the dir of an app (a Gleam package)"), notApp.text);
  const inHome = gear(home, ["add", "gear_a"]);
  check("add: stops in the home itself", inHome.status === 1 && inHome.text.includes("is your yumemi home, not an app") && !read(path.join(home, "gleam.toml")).includes("gear_a"), inHome.text);
  const inGear = gear(gearA, ["add", "gear_a"]);
  check("add: stops in a gear's dir", inGear.status === 1 && inGear.text.includes(" is a gear, not an app"), inGear.text);
  const asKit = kit(app, ["add", "gear_a"]);
  check("add: kit add does not take a gear", asKit.status === 1 && asKit.text.includes("The kits in your place:") && read(appToml) === after, asKit.text);
  const same = gear(app, ["update", "gear_a"]);
  check("update: a path dependency needs no rewrite", same.status === 0 && same.text.includes("nothing to rewrite") && read(appToml) === after, same.text);
}

// ── publish ────────────────────────────────────────────────────────────────────
const originA = path.join(work, "origin/gear_a.git");
{
  const noOrigin = gear(work, ["publish", "gear_a"]);
  check("publish: stops without an origin and shows how to add one", noOrigin.status === 1 && noOrigin.text.includes("remote add origin"), noOrigin.text);
  fs.mkdirSync(originA, { recursive: true });
  git(originA, "init", "-q", "--bare");
  git(gearA, "remote", "add", "origin", `file://${originA}`);
  write(path.join(gearA, "src/gear_a/keys.mjs"), 'export const key = (x) => x.secret("HEAVEN_KEY");\n');
  commit(gearA, "gear_a v2 (a literal name)");
  const failing = gear(work, ["publish", "gear_a"]);
  check(
    "publish: a gear that fails check is not pushed (exit 4 from the real stage)",
    failing.status === 4 && failing.text.includes('the name in secret("HEAVEN_KEY") is a string literal (article 57)') && remoteMain(originA).status !== 0,
    failing.text,
  );
  write(path.join(gearA, "src/gear_a/keys.mjs"), "export const key = (x, name) => x.secret(name);\n");
  const dirty = gear(work, ["publish", "gear_a"]);
  check("publish: stops on uncommitted changes", dirty.status === 1 && dirty.text.includes("has uncommitted changes"), dirty.text);
  commit(gearA, "gear_a v3");
  const published = gear(work, ["publish", "gear_a"]);
  check("publish: exit 0 and origin has the gear's commit", published.status === 0 && git(originA, "rev-parse", "main") === git(gearA, "rev-parse", "HEAD"), published.text);
}

// ── add --git / update ─────────────────────────────────────────────────────────────
{
  const appGit = copyApp("app_git");
  const toml = path.join(appGit, "gleam.toml");
  const commit1 = git(gearA, "rev-parse", "HEAD");
  const added = gear(appGit, ["add", "gear_a", "--git"]);
  const line1 = `gear_a = { git = ${JSON.stringify(`file://${originA}`)}, ref = ${JSON.stringify(commit1)} }`;
  check("add --git: writes the origin and the commit's sha", added.status === 0 && read(toml).includes(line1), added.text + read(toml));
  const built1 = gleamRetry(["build"], appGit, "app-build-git1");
  check("add --git: gleam build passes and the lock pins the commit", built1.status === 0 && lockedCommit(appGit, "gear_a") === commit1, built1.text.slice(-600));
  check("add --git: the app's lock passes articles 53〜57 with the git gear", gearModule.check(appGit, toGleamList(["workers"])).toArray().length === 0, JSON.stringify(gearModule.check(appGit, toGleamList(["workers"])).toArray()));
  write(path.join(gearA, "src/gear_a/more.gleam"), "pub fn more() -> Int {\n  2\n}\n");
  commit(gearA, "gear_a v4");
  const unpushed = gear(appGit, ["update", "gear_a"]);
  check("update: stops when the gear's commit is not on origin", unpushed.status === 1 && unpushed.text.includes("First run yumemi gear publish gear_a") && read(toml).includes(line1), unpushed.text);
  gear(work, ["publish", "gear_a"]);
  const commit2 = git(gearA, "rev-parse", "HEAD");
  const before = read(toml);
  const updated = gear(appGit, ["update", "gear_a"]);
  const line2 = `gear_a = { git = ${JSON.stringify(`file://${originA}`)}, ref = ${JSON.stringify(commit2)} }`;
  check("update: rewrites the ref to the new sha, nothing else changed", updated.status === 0 && read(toml) === before.replace(line1, line2), updated.text + read(toml));
  const again = gear(appGit, ["update", "gear_a"]);
  check("update: says so when already at the gear's commit", again.status === 0 && again.text.includes("is already at the current commit of the gear in your place"), again.text);
  const missing = gear(appGit, ["update", "gear_b"]);
  check("update: stops on a gear the app does not use", missing.status === 1 && missing.text.includes(" is not in the [dependencies] of the app's gleam.toml. To add it, run yumemi gear add gear_b"), missing.text);
  gear(work, ["new", "gear_b"]);
  const noOrigin = gear(appGit, ["add", "gear_b", "--git"]);
  check("add --git: stops on a gear without an origin", noOrigin.status === 1 && noOrigin.text.includes("add an origin and run yumemi gear publish gear_b") && !read(toml).includes("gear_b"), noOrigin.text);
}

// ── 置き場の gear でない行には触らない ─────────────────────────────────────────────────
{
  const appOther = copyApp("app_other");
  const toml = path.join(appOther, "gleam.toml");
  fs.writeFileSync(toml, read(toml).replace("[dependencies]\n", '[dependencies]\ngear_a = { path = "../shared/gear_a" }\n'));
  const before = read(toml);
  const up = gear(appOther, ["update", "gear_a"]);
  check("update: stops on a path line that does not point at the home's gear", up.status === 1 && up.text.includes("does not point at the gear in your place") && up.text.includes("the app's shared") && read(toml) === before, up.text);
  const off = gear(appOther, ["remove", "gear_a"]);
  check("remove: stops on a path line that does not point at the home's gear", off.status === 1 && read(toml) === before, off.text);
  const hex = gear(appOther, ["remove", "gleam_stdlib"]);
  check("remove: stops on a dependency that is not a gear", hex.status === 1 && read(toml) === before, hex.text);
}

// ── remove ─────────────────────────────────────────────────────────────────────
{
  const removed = gear(app, ["remove", "gear_a"]);
  check("remove: the app's gleam.toml is back to the original byte for byte", removed.status === 0 && removed.text.includes("your place keeps the gear") && read(appToml) === original, removed.text);
  check("remove: the gear stays in the home", fs.existsSync(path.join(gearA, "gleam.toml")));
  const again = gear(app, ["remove", "gear_a"]);
  check("remove: stops on a gear the app does not use", again.status === 1 && again.text.includes(" is not in the [dependencies] of the app's gleam.toml") && read(appToml) === original, again.text);
}

// ── add <url> ──────────────────────────────────────────────────────────────────
{
  const other = path.join(work, "others/gear_o");
  const sha = otherGear(other, "gear_o", "\n[yumemi]\ngear = true\n");
  const url = `file://${other}`;
  const added = gear(app, ["add", url]);
  const taken = path.join(home, "gears/gear_o");
  const toml = read(path.join(taken, "gleam.toml"));
  check("add <url>: exit 0 and the gear is cloned into the home's gears/", added.status === 0 && fs.existsSync(path.join(taken, ".git")), added.text);
  check("add <url>: [yumemi] from holds the url and the commit", toml.includes(`[yumemi]\ngear = true\nfrom = ${JSON.stringify(`${url}@${sha}`)}\n`), toml);
  check(
    "add <url>: the from is committed and the other's origin is dropped",
    git(taken, "status", "--porcelain") === "" && spawnSync("git", ["-C", taken, "remote"], { encoding: "utf8" }).stdout.trim() === "" && git(taken, "log", "-1", "--format=%s").startsWith("yumemi gear add: from "),
    git(taken, "log", "-1", "--format=%s"),
  );
  check("add <url>: the real check ran before the app was written", added.text.indexOf(`real gear stage: ${taken}`) >= 0 && added.text.indexOf(`real gear stage: ${taken}`) < added.text.indexOf("Wrote:"), added.text);
  check("add <url>: the app has the absolute path line", read(appToml).includes(`gear_o = { path = ${JSON.stringify(taken)} }`), read(appToml));
  gear(app, ["remove", "gear_o"]);

  const kitRepo = path.join(work, "others/kit_k");
  otherGear(kitRepo, "kit_k", "\n[yumemi]\nkit = true\n");
  const refused = gear(app, ["add", `file://${kitRepo}`]);
  check(
    "add <url>: stops on a repo without the gear mark (a kit) and leaves nothing",
    refused.status === 1 && refused.text.includes(" is not a gear (its gleam.toml has no [yumemi] gear = true)") && !fs.existsSync(path.join(home, "gears/kit_k")) && !fs.existsSync(path.join(home, "gears/.incoming")) && read(appToml) === original,
    refused.text,
  );
  const failing = path.join(work, "others/gear_p");
  otherGear(failing, "gear_p", "\n[yumemi]\ngear = true\n", { "src/gear_p/io.mjs": 'import fs from "node:fs";\nexport const r = () => fs.readFileSync("/etc/hosts");\n' });
  const stopped = gear(app, ["add", `file://${failing}`]);
  check(
    "add <url>: a gear that fails the real check stays in the home and is not written to the app",
    stopped.status === 4 && stopped.text.includes('import "node:fs": a Lambda part') && stopped.text.includes("not written to the app. Fix the gear in your place, then run yumemi gear add gear_p") && fs.existsSync(path.join(home, "gears/gear_p/gleam.toml")) && read(appToml) === original,
    stopped.text,
  );
  const relative = path.join(work, "others/gear_r");
  otherGear(relative, "gear_r", '\n[yumemi]\ngear = true\ntargets = ["workers"]\n', { "src/gear_r/kv.mjs": "export const get = (x, k) => x.env.KV.get(k);\n" });
  const rel = gear(app, ["add", "../others/gear_r"]);
  check("add <url>: a relative path is read from the app's dir (a Workers-only gear passes check)", rel.status === 0 && read(path.join(home, "gears/gear_r/gleam.toml")).includes(`from = ${JSON.stringify(`${relative}@`).slice(0, -1)}`), rel.text);
  gear(app, ["remove", "gear_r"]);
  const all = gear(work, ["check"]);
  check(
    "check: without a name outside a gear checks every gear and returns the worst exit",
    all.status === 4 && ["gear_a", "gear_b", "gear_o", "gear_p", "gear_r"].every((name) => all.text.includes(`real gear stage: ${path.join(home, "gears", name)}`)),
    all.text,
  );
  const twice = gear(app, ["add", url]);
  check("add <url>: stops when the home already has the name", twice.status === 1 && twice.text.includes("is already in your place") && read(appToml) === original, twice.text);
}

console.log(out.join("\n"));
