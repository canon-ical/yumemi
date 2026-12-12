// 0.19.0 Y2 ── `yumemi new <name>` を本物のコマンドの口(compile 済みの `yumemi/kit` の main)で打ち、作った app を
// そのまま流す。1 行 1 件の ok / NG を返す(test が同じ 1 回の走りを見る)。
//
// - 置き場は `build/new-test/home`。yumemi の lock は root の `gleam.toml` の版(要求の字は版から組む、版を上げても照らしを替えない)
// - app は `build/new-test/apps` に作る。`GIT_CEILING_DIRECTORIES` で yumemi の作業木を見せず、git init が走る形を見る。
//   作業木の中で打つ形は `build/new-test/repo`(先に git init した dir)で見る
// - 作った後、両方の `gleam.toml` の `yumemi = "…"` を root の path に差し替え、root の lock から lock を書く(Hex を引かない)。
//   面の lock は生成の後に書く(人の手と同じく、生成器は面の lock が無い所で走る)
// - 生成器(`gleam run -m yumemi/gen -- . .`)が exit 0、root の `gleam build` が rc 0(`pages: AllPages`、K7)、
//   面の `gleam test` が rc 0。`wrangler dev` は流さず、`wrangler.jsonc` の形を見る
// - 0.19.0 Y2r2:`apps` には app の隣に面の `www/` と、`src/layout.gleam` を持つ Gleam の project `other/` を先に置く
//   (人が project を並べる dir の形)。生成器は app の中の `www/` だけを取り、隣へ書かず、`other/` で止まらない。
//   面の lock ができた後の 2 回目の生成も exit 0、面の test も rc 0(始め方の「生成器を流し直す」)
// - 0.19.0 Y4:面の `gleam build` も rc 0。生成器の 2 回・root の build・面の build・面の test 2 回の出力に、app の file の
//   Gleam の warning が無い(依存の warning は数えない)
// - 全部 ok なら `build/new-test` を消す。NG が 1 つでもあれば、log(`build/new-test/NN-*.txt`)ごと残す
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

let output = null;

export function new_check() {
  if (output !== null) return output;
  try {
    output = run();
  } catch (error) {
    output = `NG check: threw ${error?.stack ?? error}`;
  }
  return output;
}

function run() {
  const root = path.resolve(".");
  const work = path.join(root, "build", "new-test");
  const kitMjs = path.join(root, "build/dev/javascript/yumemi/yumemi/kit.mjs");
  const out = [];
  const check = (name, ok, detail = "") =>
    out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${String(detail).slice(-800)}`}`);
  const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");

  const version = read(path.join(root, "gleam.toml")).match(/^version = "([0-9]+\.[0-9]+\.[0-9]+)"$/m)[1];
  const [major, minor] = version.split(".").map(Number);
  const requirement = `>= ${major}.${minor}.0 and < ${major}.${minor + 1}.0`;

  fs.rmSync(work, { recursive: true, force: true });
  const home = path.join(work, "home");
  const apps = path.join(work, "apps");
  const repo = path.join(work, "repo");
  const bare = path.join(work, "bare-home");
  for (const dir of [home, apps, repo, bare]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(home, "manifest.toml"),
    `packages = [\n  { name = "yumemi", version = "${version}", build_tools = ["gleam"], requirements = [], otp_app = "yumemi", source = "hex", outer_checksum = "00" },\n]\n\n[requirements]\nyumemi = { version = "${requirement}" }\n`,
  );
  const runner = path.join(work, "kit-run.mjs");
  fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(kitMjs).href)};\nmain();\n`);
  fs.writeFileSync(path.join(work, "gitconfig"), "");
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: path.join(work, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: work,
  };

  let logCount = 0;
  const log = (name, text) => {
    logCount += 1;
    fs.writeFileSync(path.join(work, `${String(logCount).padStart(2, "0")}-${name}.txt`), text);
  };
  const exec = (command, args, cwd, name, timeout = 600000) => {
    const result = spawnSync(command, args, { cwd, env, encoding: "utf8", timeout });
    const text = `${result.stdout ?? ""}${result.stderr ?? ""}${result.error ? `\n${result.error.message}` : ""}`;
    log(name, text);
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "", text };
  };
  /** `yumemi <args>` を `cwd` で打った形(置き場で kit の main を呼ぶ)。 */
  const yumemi = (cwd, args, at = home) =>
    exec(process.execPath, [runner, cwd, ...args], at, `yumemi-${args.join("-").replace(/[^a-z0-9_-]/gi, "_") || "none"}`, 120000);

  // ── 隣の dir(人が project を並べる dir に、面と Gleam の project が既にある形) ─────────────
  const neighbours = {
    "www/gleam.toml": 'name = "site_www"\nversion = "0.1.0"\ntarget = "javascript"\n',
    "www/src/layout.gleam": "// another repo's face\n",
    "other/gleam.toml": 'name = "other"\nversion = "0.1.0"\ntarget = "javascript"\n',
    "other/src/layout.gleam": "// a Gleam project with a layout module\n",
  };
  for (const [rel, text] of Object.entries(neighbours)) {
    fs.mkdirSync(path.dirname(path.join(apps, rel)), { recursive: true });
    fs.writeFileSync(path.join(apps, rel), text);
  }
  const neighboursUntouched = () => {
    const listed = [];
    const walkAll = (dir, prefix) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix + entry.name;
        if (entry.isDirectory()) walkAll(path.join(dir, entry.name), `${rel}/`);
        else listed.push(rel);
      }
    };
    for (const top of ["www", "other"]) walkAll(path.join(apps, top), `${top}/`);
    return (
      JSON.stringify(listed.sort()) === JSON.stringify(Object.keys(neighbours).sort()) &&
      Object.entries(neighbours).every(([rel, text]) => read(path.join(apps, rel)) === text)
    );
  };

  // ── 作る ───────────────────────────────────────────────────────────────────
  const made = yumemi(apps, ["new", "hello"]);
  const expected = [
    `Created hello (yumemi ${requirement})`,
    "Next:",
    "  cd hello",
    "  gleam run -m yumemi/gen -- . .",
    "  cd www && gleam test",
    "  npm install && npx wrangler dev",
    "",
  ].join("\n");
  check("new: exit 0", made.status === 0, made.text);
  check("new: prints Created and the next commands", made.stdout === expected, JSON.stringify(made.stdout));
  const app = path.join(apps, "hello");
  const listed = [];
  const walk = (dir, prefix = "") => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git" && prefix === "") continue;
      const rel = prefix + entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), `${rel}/`);
      else listed.push(rel);
    }
  };
  if (fs.existsSync(app)) walk(app);
  const files = [
    ".gitignore",
    "README.md",
    "gleam.toml",
    "src/entry.gleam",
    "src/types.gleam",
    "www/gleam.toml",
    "www/package.json",
    "www/src/blocks/hello.gleam",
    "www/src/layout.gleam",
    "www/src/pages/page.gleam",
    "www/src/shell.gleam",
    "www/src/style.gleam",
    "www/test/hello_www_test.gleam",
    "www/wrangler.jsonc",
  ];
  check("new: the 14 files and no other", JSON.stringify(listed.sort()) === JSON.stringify(files), listed.join(" "));
  check("new: git init on main outside a work tree", read(path.join(app, ".git/HEAD")).trim() === "ref: refs/heads/main");
  check("new: entry declares pages: AllPages", read(path.join(app, "src/entry.gleam")).includes("pages: AllPages,"));
  for (const toml of ["gleam.toml", "www/gleam.toml"]) {
    const text = read(path.join(app, toml));
    check(
      `new: ${toml} requires yumemi ${requirement}, no [yumemi] table, no dev-dependencies`,
      text.includes(`\nyumemi = "${requirement}"\n`) && !text.includes("[yumemi]") && !text.includes("[dev-dependencies]"),
      text,
    );
  }
  check("new: www package is hello_www", read(path.join(app, "www/gleam.toml")).startsWith('name = "hello_www"\n'));
  check("new: generated dirs are not ignored", read(path.join(app, ".gitignore")) === "build/\nnode_modules/\n.wrangler/\n");
  let pkg = {};
  try { pkg = JSON.parse(read(path.join(app, "www/package.json"))); } catch {}
  check(
    "new: package.json has wrangler only",
    pkg.private === true && JSON.stringify(Object.keys(pkg.devDependencies ?? {})) === '["wrangler"]' && pkg.dependencies === undefined,
    JSON.stringify(pkg),
  );
  let wrangler = {};
  try { wrangler = JSON.parse(read(path.join(app, "www/wrangler.jsonc"))); } catch {}
  check(
    "new: wrangler.jsonc has the 5 keys",
    JSON.stringify(Object.keys(wrangler)) === '["name","main","compatibility_date","assets","build"]' &&
      wrangler.name === "hello" &&
      wrangler.main === "build/dev/javascript/hello_www/gen/shell.mjs" &&
      /^\d{4}-\d{2}-\d{2}$/.test(wrangler.compatibility_date ?? "") &&
      wrangler.assets?.directory === "priv/static" &&
      wrangler.build?.command === "gleam build",
    JSON.stringify(wrangler),
  );

  // ── 止める ─────────────────────────────────────────────────────────────────
  const again = yumemi(apps, ["new", "hello"]);
  check("stop: existing dir exit 1", again.status === 1 && again.stderr.includes(`${app} already exists`), again.text);
  for (const bad of ["Hello", "1app", "hello-world", "yumemi", "gleam", "gleam_x"]) {
    const result = yumemi(apps, ["new", bad]);
    check(`stop: name ${bad} exit 1`, result.status === 1 && result.stderr.startsWith("Stopped: ") && !fs.existsSync(path.join(apps, bad)), result.text);
  }
  const none = yumemi(apps, ["new"]);
  check("usage: no name exit 2", none.status === 2 && none.stderr.startsWith("Usage: yumemi new <name>"), none.text);
  const many = yumemi(apps, ["new", "a", "b"]);
  check("usage: two names exit 2", many.status === 2, many.text);
  const unlocked = yumemi(apps, ["new", "nolock"], bare);
  check("stop: home without a yumemi lock exit 1", unlocked.status === 1 && unlocked.stderr.includes("has no locked yumemi") && !fs.existsSync(path.join(apps, "nolock")), unlocked.text);
  exec("git", ["init", "-q", "-b", "main"], repo, "git-init-repo");
  const inner = yumemi(repo, ["new", "inner"]);
  check("new: inside a git work tree, no nested repo", inner.status === 0 && fs.existsSync(path.join(repo, "inner/gleam.toml")) && !fs.existsSync(path.join(repo, "inner/.git")), inner.text);

  // ── 流す ───────────────────────────────────────────────────────────────────
  const rootManifest = read(path.join(root, "manifest.toml"));
  const packageLines = rootManifest
    .split("\n")
    .filter((line) => line.startsWith("  { name = ") && !line.includes('name = "gleeunit"'));
  const yumemiRequirements = [...rootManifest.matchAll(/^([a-z_]+) = \{ version/gm)].map((m) => m[1]).filter((n) => n !== "gleeunit").sort();
  const lockFor = (dir) => {
    const rel = path.relative(dir, root);
    return [
      "packages = [",
      ...packageLines,
      `  { name = "yumemi", version = "${version}", build_tools = ["gleam"], requirements = [${yumemiRequirements.map((n) => JSON.stringify(n)).join(", ")}], source = "local", path = ${JSON.stringify(rel)} },`,
      "]",
      "",
      "[requirements]",
      'gleam_stdlib = { version = ">= 0.44.0 and < 2.0.0" }',
      `yumemi = { path = ${JSON.stringify(root)} }`,
      "",
    ].join("\n");
  };
  const repoint = (dir) => {
    const toml = path.join(dir, "gleam.toml");
    fs.writeFileSync(toml, read(toml).replace(`yumemi = "${requirement}"`, `yumemi = { path = ${JSON.stringify(root)} }`));
  };
  if (made.status === 0) {
    repoint(app);
    repoint(path.join(app, "www"));
    fs.writeFileSync(path.join(app, "manifest.toml"), lockFor(app));
    const gen = exec("gleam", ["run", "-m", "yumemi/gen", "--", ".", "."], app, "gen");
    check("run: generator exit 0", gen.status === 0, gen.text);
    check(
      "run: frontend shell and style written, no backend shell",
      fs.existsSync(path.join(app, "www/src/gen/shell.mjs")) &&
        fs.existsSync(path.join(app, "www/priv/static/_yumemi/style.css")) &&
        !fs.existsSync(path.join(app, "src/gen/shell.mjs")),
    );
    check(
      "run: generator takes the face inside the app, not the neighbouring www/ or other/",
      !gen.text.includes("face.other") && neighboursUntouched(),
      gen.text,
    );
    const build = exec("gleam", ["build"], app, "root-build");
    check("run: root gleam build rc 0", build.status === 0, build.text);
    check(
      "run: root gleam build has no warning for src/types.gleam",
      build.text.includes("Compiling hello") && !build.text.includes("Module 'types'"),
      build.text,
    );
    fs.writeFileSync(path.join(app, "www/manifest.toml"), lockFor(path.join(app, "www")));
    const wwwBuild = exec("gleam", ["build"], path.join(app, "www"), "www-build");
    check("run: www gleam build rc 0", wwwBuild.status === 0, wwwBuild.text);
    const test = exec("gleam", ["test"], path.join(app, "www"), "www-test");
    check("run: www gleam test rc 0", test.status === 0 && test.text.includes("Running hello_www_test.main"), test.text);
    check("run: wrangler main exists after the build", fs.existsSync(path.join(app, "www", wrangler.main ?? "-")));
    const regen = exec("gleam", ["run", "-m", "yumemi/gen", "--", ".", "."], app, "gen-again");
    check("run: second generator exit 0 with the face lock", regen.status === 0 && neighboursUntouched(), regen.text);
    const retest = exec("gleam", ["test"], path.join(app, "www"), "www-test-again");
    check("run: www gleam test again rc 0", retest.status === 0 && retest.text.includes("Running hello_www_test.main"), retest.text);
    // 0.19.0 Y4:初めて触る人が最初に見る出力に、app の file(生成物と雛形)の Gleam の warning が無い。依存(yumemi・sketch・
    // gleam_otp)の warning は初回の compile で出るが、app の file でないので数えない
    const ownModule = (name) =>
      ["src", "www/src", "www/test"].some((dir) => fs.existsSync(path.join(app, dir, `${name}.gleam`)));
    const ownWarnings = (text) =>
      text
        .split(/^(?=warning:)/m)
        .filter((block) => block.startsWith("warning:"))
        .filter((block) => {
          const located = [...block.matchAll(/┌─ (\S+?):\d+:\d+/g)].map((m) => m[1]);
          const module = block.match(/Module '([^']+)'/)?.[1];
          return located.some((file) => file.startsWith(`${app}/`) && !file.startsWith(`${app}/build/`) && !file.startsWith(`${app}/www/build/`))
            || (module !== undefined && ownModule(module));
        })
        .map((block) => block.split("\n").filter((line) => /^warning:|┌─|Module '/.test(line)).map((line) => line.trim()).join(" "));
    const warned = [["gen", gen], ["root build", build], ["www build", wwwBuild], ["www test", test], ["gen again", regen], ["www test again", retest]]
      .flatMap(([name, result]) => ownWarnings(result.text).map((line) => `${name}: ${line}`));
    check(
      "run: no Gleam warning in the app's files in the generator runs, the root build, the www build and the www tests",
      warned.length === 0,
      warned.join(" / "),
    );
  } else {
    check("run: skipped, new did not create the app", false);
  }

  const text = out.join("\n");
  if (!text.split("\n").some((line) => line.startsWith("NG "))) fs.rmSync(work, { recursive: true, force: true });
  return text;
}
