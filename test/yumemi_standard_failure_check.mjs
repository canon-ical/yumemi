// standard-failure(0.19.0)── fixture の生成し直し。0.14.3 の `yumemi_failure_unchanged_check.mjs`(宣言の無い面は 0.14.2 と
// 同じ字)の前提を逆にした形。生成器(compile 済みの `build/dev/javascript/yumemi/yumemi/gen.mjs`)で fixture の写しを生成し直し:
//
// - どの fixture も、commit した fixture と file ごとに 1 字も違わない
// - 失敗の頁を宣言した面(`article_failure` の public)は、注の行を除いて 0.18 と byte で同じ。Y1 の commit(`y1`)の
//   この面の fixture は v0.18.0 の生成器で生成した(v0.18.0 の木の生成器で、写しの面の lock の yumemi の版を 0.18.0 に揃えて
//   生成すると同じ物が出る。揃えないと第 41 条で exit 4。Y1 のゲート 2 で確かめた)ので、その字と比べる
// - 宣言の無い面(article・cms・article_domain・both_targets の面と article_failure の admin)は、0.18.0 の commit(`v0.18.0`
//   = main の 715b87c)の fixture と比べて、注の行を除いて違うのが面ごとに `src/gen/shell.mjs` と `src/gen/gate.mjs` の 2 file
//   だけ(どちらも違う)。ほかの生成物(route の表・断片の口・`client.mjs`・`style.css`・back)は注の行のほかは 1 字も替わらない
// - 0.18 との比べ(Y3、0.19.0 で道具の字を英語にした。鷹野の決め K1):両側から注の部分(拡張子ごとの書き方 ── JS の `//` と
//   `/* */`、Gleam の `//`、CSS の `/* */`、SQL の `--` と `/* */`。字の囲みの中は注でない)を除き、注だけだった行を落としてから
//   byte で比べる(Y4:行を丸ごと落とさない。`/* … */ code` の code、CSS の `--x` は比べる。自己の照らし `self:` で見る)。
//   頭の hash の行は `[sha256:…]` の 16 進だけを比べる。比べる相手は commit した fixture(上の生成し直しの比べで生成器の出力と同じ)
// - Y4:Block が値を読まない頁の loader の使わない引数(`_it`、0.18 は `it`)は、比べの前に 0.18 の字に戻す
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
// Y1(0.19.0)の commit。article_failure の public の fixture は、ここまで v0.18.0 の生成器の出力のまま(Y3-3 で生成し直した)
const y1 = "5a51d97bf1f6b8ce0e8174023b16d9d98c11dea5";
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

// commit(既定は v0.18.0)の fixture の 1 file(無ければ null)
function at018(relative, commit = v018) {
  const result = spawnSync("git", ["show", `${commit}:${relative}`], { cwd: root, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  return result.status === 0 ? result.stdout : null;
}

// 注の書き方(拡張子ごと)。line は行の注の頭、block は `/* … */`、quotes は字の囲み(囲みの中の注の字は注でない)。
// 書き方を知らない拡張子は注を除かない(比べは 1 字も替えない字で、厳しい側に倒す)
function commentSyntax(file) {
  if (/\.(mjs|js|jsonc)$/.test(file)) return { line: ["//"], block: true, quotes: ["'", '"', "`"] };
  if (file.endsWith(".gleam")) return { line: ["//"], block: false, quotes: ['"'] };
  if (file.endsWith(".css")) return { line: [], block: true, quotes: ["'", '"'] };
  if (file.endsWith(".sql")) return { line: ["--"], block: true, quotes: ["'"] };
  return null;
}

// 注の部分を除いた字(0.19.0 Y4)。注でない字は 1 字も替えない:`/* … */ code` の行は code を残し、CSS の `--x` や JS の
// `--` は注でないので残す。注を除いて空白だけになった行(注だけの行)は落とす ── 0.18 の日本語の注と 0.19 の英語の注で
// 注の行の数が違っても比べられるように。注を除いた行の行末の空白は落とす
function uncommented(buffer, file) {
  const text = buffer.toString("utf8");
  const syntax = commentSyntax(file);
  if (syntax === null) return text;
  const kept = [];
  let inBlock = false;
  let quote = null;
  for (const line of text.split("\n")) {
    let code = "";
    let commented = false;
    let i = 0;
    while (i < line.length) {
      if (inBlock) {
        commented = true;
        const end = line.indexOf("*/", i);
        if (end < 0) i = line.length;
        else {
          inBlock = false;
          i = end + 2;
        }
        continue;
      }
      const ch = line[i];
      if (quote !== null) {
        code += ch;
        if (ch === "\\" && i + 1 < line.length) {
          code += line[i + 1];
          i += 2;
          continue;
        }
        if (ch === quote) quote = null;
        i += 1;
        continue;
      }
      if (syntax.quotes.includes(ch)) {
        quote = ch;
        code += ch;
        i += 1;
        continue;
      }
      if (syntax.block && line.startsWith("/*", i)) {
        inBlock = true;
        commented = true;
        i += 2;
        continue;
      }
      if (syntax.line.some((mark) => line.startsWith(mark, i))) {
        commented = true;
        break;
      }
      code += ch;
      i += 1;
    }
    // 行をまたぐ字は JS の `` ` `` と Gleam の `"` だけ。ほかの囲み(JS の正規表現の中の引用符など)は行末で閉じる
    if (quote !== null && quote !== "`" && !(quote === '"' && file.endsWith(".gleam"))) quote = null;
    if (commented && code.trim() === "") continue;
    kept.push(commented ? code.trimEnd() : line);
  }
  return kept.join("\n");
}
// 0.19.0 Y4:Block が値を読まない頁の loader(`src/gen/load/**.gleam`)は、使わない引数を `_it` と書く(Gleam の warning を
// 出さない)。0.18 は `it`。比べではこの 1 語だけを 0.18 の字に戻す
const unwarned = (text, file) => (/(^|\/)src\/gen\/load\/.*\.gleam$/.test(file) ? text.replace(/^(fn \w+_view\()_it: /gm, "$1it: ") : text);
const sameApartFromComments = (old, next, file) =>
  old !== null && uncommented(unwarned(old.toString("utf8"), file), file) === uncommented(unwarned(next.toString("utf8"), file), file);

// 注を除く比べの自己の照らし(0.19.0 Y4)。注でない部分が違えば「違う」、注だけが違えば「同じ」
const selfCases = [
  ["a block comment then code on one line: the code differs", "a.css", "/* a */ x { color: red }\n", "/* b */ y { color: red }\n", false],
  ["a CSS custom property is code, not a comment", "a.css", ":root {\n  --x: 1px;\n}\n", ":root {\n  --x: 2px;\n}\n", false],
  ["a JS decrement line is code", "a.mjs", "let n = 1;\n--n;\n", "let n = 1;\n++n;\n", false],
  ["// inside a string is not a comment", "a.mjs", 'const u = "http://a";\n', 'const u = "http://b";\n', false],
  ["code before a line comment differs", "a.gleam", "let x = 1 // note\n", "let x = 2 // note\n", false],
  ["only a trailing comment differs", "a.mjs", "f(); // 日本語の注\n", "f(); // an English note\n", true],
  ["comment lines differ in number", "a.gleam", "//// 頭の注\n/// 一\n/// 二\npub fn f() { 1 }\n", "//// header\n/// one line\npub fn f() { 1 }\n", true],
  ["a multi-line block comment only", "a.css", "/* 一\n   二 */\n.a { color: red }\n", "/* one */\n.a { color: red }\n", true],
  ["the loader's unused argument", "public/src/gen/load/page.gleam", "fn block_x_view(it: BlockX) -> List(el.Element) {\n", "fn block_x_view(_it: BlockX) -> List(el.Element) {\n", true],
];
for (const [name, file, before, after, same] of selfCases) {
  const got = sameApartFromComments(Buffer.from(before), Buffer.from(after), file);
  check(`self: ${name} (${same ? "same" : "differs"})`, got === same, JSON.stringify([uncommented(before, file), uncommented(after, file)]));
}
// 1 行目の `[sha256:…]` の 16 進(無ければ null)
const headerHash = (text) => /\[sha256:([0-9a-f]+)\]/.exec(text.split("\n")[0])?.[1] ?? null;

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
    if (declared.includes(face)) {
      // 0.18 の写しが無い fixture(0.19.0 で足した)は、Y1 の commit の字が v0.18.0 の生成器の出力
      const shell = fs.readFileSync(path.join(app, face, "src/gen/shell.mjs"), "utf8");
      const gate = fs.readFileSync(path.join(app, face, "src/gen/gate.mjs"), "utf8");
      check(`${name}/${face} (failure page declared): the shell and the gate keep the 0.14.3 failure page and import no standard page`, shell.includes("}, gateFailurePage);\n") && !shell.includes("standard_failure") && !shell.includes("standardPage") && gate.includes("rules.some(coversEvery)") && gate.includes("const cspUnmatched = "), "");
      const differ018 = mine.filter((file) => !sameApartFromComments(at018(`gen/fixtures/${name}/${file}`, y1), fs.readFileSync(path.join(fixture, file)), file));
      const hashes = mine.filter((file) => headerHash(fs.readFileSync(path.join(fixture, file), "utf8")) !== headerHash(at018(`gen/fixtures/${name}/${file}`, y1)?.toString("utf8") ?? ""));
      check(`${name}/${face} (failure page declared): apart from comment lines every file is byte-identical to the v0.18.0 output, header hashes included (${mine.length} files)`, differ018.length === 0 && hashes.length === 0 && mine.length > 10, JSON.stringify({ differ018, hashes }));
      continue;
    }
    const changed = mine.filter((file) => !sameApartFromComments(at018(`gen/fixtures/${name}/${file}`), fs.readFileSync(path.join(fixture, file)), file));
    // article_failure は 0.19.0 で足した fixture で 0.18 の写しが無い(admin は article の admin と同じ形で、そちらで見る)
    if (name === "article_failure") continue;
    const expected = [`${face}/src/gen/gate.mjs`, `${face}/src/gen/shell.mjs`];
    check(`${name}/${face}: against v0.18.0, apart from comment lines, only src/gen/shell.mjs and src/gen/gate.mjs differ (${mine.length} files)`, JSON.stringify(changed.sort()) === JSON.stringify(expected) && mine.length > 10, JSON.stringify(changed));
    const shell = fs.readFileSync(path.join(fixture, face, "src/gen/shell.mjs"), "utf8");
    const old = at018(`gen/fixtures/${name}/${face}/src/gen/shell.mjs`)?.toString("utf8") ?? "";
    check(`${name}/${face}: the shell's header hash is the same as 0.18`, headerHash(shell) !== null && headerHash(shell) === headerHash(old), `${shell.split("\n")[0]} / ${old.split("\n")[0]}`);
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
