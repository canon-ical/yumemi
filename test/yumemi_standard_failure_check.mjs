// standard-failure(0.19.0)── fixture の生成し直し。0.14.3 の `yumemi_failure_unchanged_check.mjs`(宣言の無い面は 0.14.2 と
// 同じ字)の前提を逆にした形。生成器(compile 済みの `build/dev/javascript/yumemi/yumemi/gen.mjs`)で fixture の写しを生成し直し:
//
// - どの fixture も、commit した fixture と file ごとに 1 字も違わない
// - 失敗の頁を宣言した面(`article_failure` の public)は 0.18 と byte で同じ。この面の生成物は v0.18.0 の生成器で生成して
//   commit した(v0.18.0 の木の生成器で、写しの面の lock の yumemi の版を 0.18.0 に揃えて生成すると同じ物が出る。揃えないと
//   第 41 条で exit 4。Y1 のゲート 2 で、public の面に書かれた file がすべて commit した字と同じことを確かめた)ので、commit した
//   字と同じなら 0.18 と同じ
// - 宣言の無い面(article・cms・article_domain・both_targets の面と article_failure の admin)は、0.18.0 の commit(`v0.18.0`
//   = main の 715b87c)の fixture と比べて、違うのが面ごとに `src/gen/shell.mjs` と `src/gen/gate.mjs` の 2 file だけ(どちらも
//   違う)。ほかの生成物(route の表・断片の口・`client.mjs`・`style.css`・back)は 1 字も替わらない
//
// - `plain_area` の穴(D0 の T4):Layout の Area(`page` を含む)を `style: []` にした面が生成でき、`gleam build` が通る
//
// 比べないのは `src/gen/reads/*.gleam`(0.14.1 より前から生成器の出力と字が違う、results-block-door)と写しのために書き換えた
// `gleam.toml`・`build`・`node_modules`。v0.18.0 との比べは面の lock(`manifest.toml`、yumemi の版を写す)も外す。1 行 1 件の ok / NG。写しは `build/standard-failure`(esbuild の symlink は写しの中だけ)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { primeFingerprint } from "./yumemi_hex_quiet.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "standard-failure");
const v018 = "715b87c6e900f686ad46fb2167286a58c72a144f";
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);

const skip = (relative) => /(^|\/)(build|node_modules)(\/|$)/.test(relative) || relative.endsWith("gleam.toml") || relative.startsWith("src/gen/reads/");
function files(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    const relative = path.relative(base, full);
    if (skip(relative) || /(^|\/)src\/gen\/reads\//.test(relative)) return [];
    return entry.isDirectory() ? files(full, base) : [relative];
  });
}

// v0.18.0 の commit の fixture の 1 file(無ければ null)
function at018(relative) {
  const result = spawnSync("git", ["show", `${v018}:${relative}`], { cwd: root, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  return result.status === 0 ? result.stdout : null;
}

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const runner = path.join(work, "gen-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(root, "build/dev/javascript/yumemi/yumemi/gen.mjs")).href)};\nmain();\n`);
const gitOk = spawnSync("git", ["cat-file", "-e", `${v018}^{commit}`], { cwd: root }).status === 0;
check("git: the v0.18.0 commit is reachable for the comparison", gitOk);

// [名, 面, 失敗の頁を宣言したか]
const table = [
  ["article", ["public", "admin"], []],
  ["cms", ["public", "admin"], []],
  ["article_domain", ["public", "admin"], []],
  ["both_targets", ["public"], []],
  ["article_failure", ["public", "admin"], ["public"]],
];
for (const [name, faces, declared] of table) {
  const fixture = path.join(root, "gen/fixtures", name);
  const app = path.join(work, name);
  fs.cpSync(fixture, app, { recursive: true });
  for (const face of faces) {
    fs.rmSync(path.join(app, face, "build"), { recursive: true, force: true });
    fs.rmSync(path.join(app, face, "node_modules"), { recursive: true, force: true });
    fs.mkdirSync(path.join(app, face, "node_modules/.bin"), { recursive: true });
    fs.symlinkSync(path.join(root, "node_modules/.bin/esbuild"), path.join(app, face, "node_modules/.bin/esbuild"));
    fs.symlinkSync(path.join(root, "node_modules/esbuild"), path.join(app, face, "node_modules/esbuild"));
    const toml = path.join(app, face, "gleam.toml");
    fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace('path = "../../../.."', `path = ${JSON.stringify(root)}`));
  }
  const result = spawnSync(process.execPath, [runner, app, app], { cwd: root, encoding: "utf8", timeout: 300000 });
  const log = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, `gen-${name}.txt`), log);
  check(`${name}: the generator runs with exit 0`, result.status === 0, log.slice(-400));
  const before = files(fixture).sort();
  const after = files(app).sort();
  const differ = after.filter((file) => !before.includes(file) || !fs.readFileSync(path.join(fixture, file)).equals(fs.readFileSync(path.join(app, file))));
  const missing = before.filter((file) => !after.includes(file));
  check(`${name}: every generated file is byte-identical to the committed fixture (${after.length} files)`, differ.length === 0 && missing.length === 0 && after.length > 20, JSON.stringify({ differ, missing }));
  if (!gitOk) continue;
  for (const face of faces) {
    // 面の lock(`manifest.toml`)は生成物でなく、yumemi の版(0.19.0)を写すので v0.18.0 との比べから外す
    const mine = after.filter((file) => file.startsWith(face + "/") && file !== `${face}/manifest.toml`);
    const changed = mine.filter((file) => {
      const old = at018(`gen/fixtures/${name}/${file}`);
      return old === null || !old.equals(fs.readFileSync(path.join(app, file)));
    });
    if (declared.includes(face)) {
      // 0.18 の写しが無い fixture(0.19.0 で足した)は、commit した字が v0.18.0 の生成器の出力(上の比べで同じ)
      const shell = fs.readFileSync(path.join(app, face, "src/gen/shell.mjs"), "utf8");
      const gate = fs.readFileSync(path.join(app, face, "src/gen/gate.mjs"), "utf8");
      check(`${name}/${face} (failure page declared): the shell and the gate keep the 0.14.3 failure page and import no standard page`, shell.includes("}, gateFailurePage);\n") && !shell.includes("standard_failure") && !shell.includes("standardPage") && gate.includes("rules.some(coversEvery)") && gate.includes("const cspUnmatched = "), "");
      continue;
    }
    // article_failure は 0.19.0 で足した fixture で 0.18 の写しが無い(admin は article の admin と同じ形で、そちらで見る)
    if (name === "article_failure") continue;
    const expected = [`${face}/src/gen/gate.mjs`, `${face}/src/gen/shell.mjs`];
    check(`${name}/${face}: against v0.18.0 only src/gen/shell.mjs and src/gen/gate.mjs differ (${mine.length} files)`, JSON.stringify(changed.sort()) === JSON.stringify(expected) && mine.length > 10, JSON.stringify(changed));
    const shell = fs.readFileSync(path.join(app, face, "src/gen/shell.mjs"), "utf8");
    const old = at018(`gen/fixtures/${name}/${face}/src/gen/shell.mjs`)?.toString("utf8") ?? "";
    check(`${name}/${face}: the shell's header hash line is the same as 0.18`, shell.split("\n")[0] === old.split("\n")[0], `${shell.split("\n")[0]} / ${old.split("\n")[0]}`);
  }
}

// ── T4:Layout の Area を `style: []` にした面 ─────────────────────────────────────────
const plainRows = [
  ["the Layout's page Area", 'name: "page",\n        flow: css.Stack(gap: style.s2),\n        pin: css.NoPin,\n        style: style.page,', 'name: "page",\n        flow: css.Stack(gap: style.s2),\n        pin: css.NoPin,\n        style: [],'],
  ["the Layout's bars (header, footer)", "style: style.bar,", "style: [],"],
];
for (const [index, [name, from, to]] of plainRows.entries()) {
  const app = path.join(work, `plain-area-${index}`);
  fs.cpSync(path.join(root, "gen/fixtures/article"), app, { recursive: true });
  const layout = path.join(app, "public/src/layout.gleam");
  const text = fs.readFileSync(layout, "utf8");
  fs.writeFileSync(layout, text.replaceAll(from, to));
  for (const face of ["public", "admin"]) {
    fs.mkdirSync(path.join(app, face, "node_modules/.bin"), { recursive: true });
    fs.symlinkSync(path.join(root, "node_modules/.bin/esbuild"), path.join(app, face, "node_modules/.bin/esbuild"));
    fs.symlinkSync(path.join(root, "node_modules/esbuild"), path.join(app, face, "node_modules/esbuild"));
    const toml = path.join(app, face, "gleam.toml");
    fs.writeFileSync(toml, fs.readFileSync(toml, "utf8").replace('path = "../../../.."', `path = ${JSON.stringify(root)}`));
  }
  const gen = spawnSync(process.execPath, [runner, app, app], { cwd: root, encoding: "utf8", timeout: 300000 });
  const genLog = `${gen.stdout ?? ""}${gen.stderr ?? ""}`;
  primeFingerprint(path.join(app, "public"));
  const build = spawnSync("gleam", ["build", "--target", "javascript"], { cwd: path.join(app, "public"), encoding: "utf8", timeout: 300000 });
  const buildLog = `${build.stdout ?? ""}${build.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, `plain-area-${index}.txt`), genLog + buildLog);
  const loader = fs.readFileSync(path.join(app, "public/src/gen/load/status/page.gleam"), "utf8");
  check(`T4 plain_area: ${name} with style: [] generates (stop code 0), defines plain_area and the face builds`, text !== text.replaceAll(from, to) && gen.status === 0 && genLog.includes("Exit code: 0") && loader.includes("fn plain_area(") && build.status === 0, `${genLog.slice(-300)} ${buildLog.slice(-500)}`);
}

console.log(out.join("\n"));
process.exit(0);
