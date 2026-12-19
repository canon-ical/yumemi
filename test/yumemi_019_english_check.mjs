// 0.19.0 Y3 ── src(`src/**/*.gleam`・`src/**/*.mjs`)に日本語の字を持つ literal が残らない(道具の字は英語、定義 8)。
// 注は見ない(HexDocs の `///`・`////` と JS の注は日本語のまま、design §6 の K6)。`★`(app の手書きの印、design §1.2)は日本語の字に
// 数えない。
// - Gleam:字句を読んで `"…"` の literal だけを抜く(`//` から行末までは注)
// - JS:esbuild に通して注を落とし(`--minify-whitespace --legal-comments=none`、0.17.1 の client.mjs の照らしと同じ。字は
//   `--charset=utf8` でそのまま)、残った字に日本語があれば literal
//   (文字列・template・正規表現)。字の中の `//` を注と取り違えない
// 1 行 1 件、`<file>:<行>: <literal の切れ端>`。無ければ空。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// yumemi の root(`gleam test` は root で走る。この file は compile で build の下に写るので、自分の場所からは取らない)
const root = process.cwd();
// かな・カナ・CJK の字(拡張 A を含む)・CJK の約物・全角の字。`★`(U+2605)は入らない
const japanese = /[　-〿぀-ヿ㐀-䶿一-鿿＀-￯]/;
const esbuild = path.join(root, "node_modules/.bin/esbuild");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

// Gleam の `"…"` の literal を [行, 字] で返す
export function gleamLiterals(text) {
  const found = [];
  let line = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") line += 1;
    else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      line += 1;
    } else if (c === '"') {
      const start = line;
      let j = i + 1;
      for (; j < text.length && text[j] !== '"'; j++) {
        if (text[j] === "\\") j++;
        if (text[j] === "\n") line += 1;
      }
      found.push([start, text.slice(i, j + 1)]);
      i = j;
    }
  }
  return found;
}

// JS の注を落とした字に残る日本語の字の並びを、元の字の注でない行に当てて、行ごとに 1 件で返す(行が見つからなければ 0 行)
export function jsFindings(file, text) {
  const result = spawnSync(esbuild, ["--format=esm", "--minify-whitespace", "--legal-comments=none", "--charset=utf8", "--loader=js"], { input: text, encoding: "utf8", maxBuffer: 1 << 28 });
  if (result.status !== 0) return [`${file}: esbuild ${result.status}: ${result.stderr.slice(0, 300)}`];
  const lines = text.split("\n");
  const found = new Map();
  for (const run of new Set(result.stdout.match(new RegExp(`${japanese.source}+`, "g")) ?? [])) {
    const index = lines.findIndex((row) => row.includes(run) && !/^\s*(\/\/|\/?\*)/.test(row));
    if (found.has(index)) continue;
    const at = result.stdout.indexOf(run);
    found.set(index, index >= 0 ? lines[index].trim().slice(0, 120) : result.stdout.slice(Math.max(0, at - 40), at + run.length + 40));
  }
  return [...found].sort((a, b) => a[0] - b[0]).map(([index, snippet]) => `${file}:${index + 1}: ${snippet}`);
}

// アプリ向けの日本語既定 UI/メール文面辞書(道具自身の英語出力ではない)
const localeDictionaries = new Set(["src/yumemi/auth_text.gleam"]);

export function japanese_literals() {
  const out = [];
  for (const full of walk(path.join(root, "src")).sort()) {
    const file = path.relative(root, full);
    if (localeDictionaries.has(file)) continue;
    const text = fs.readFileSync(full, "utf8");
    if (file.endsWith(".gleam")) {
      for (const [line, literal] of gleamLiterals(text)) if (japanese.test(literal)) out.push(`${file}:${line}: ${literal.slice(0, 120)}`);
    } else if (file.endsWith(".mjs") || file.endsWith(".js")) {
      out.push(...jsFindings(file, text));
    }
  }
  return out.join("\n");
}

// 照らしの自己確認:注の日本語・`★`・字の中の `//` は通し、literal の日本語は落とす。通れば ""
export function detector_self_check() {
  const gleam = (text) => gleamLiterals(text).filter(([, literal]) => japanese.test(literal)).length;
  const js = (text) => jsFindings("self.mjs", text).length;
  if (gleam('/// 注\n// 注 "字"\npub const a = "★ ok // x"\n') !== 0) return "Gleam: the comment or ★ was taken for a literal";
  if (gleam('pub const a = "x"\npub const b = "日本語"\n') !== 1) return "Gleam: a Japanese literal was missed";
  if (gleam('pub const a = "a \\" 字"\n') !== 1) return "Gleam: an escaped quote ended the literal";
  if (js('// 注\n/* 注 */\nexport const a = "★ https://x/y";\n') !== 0) return "JS: the comment or ★ was taken for a literal";
  if (js("export const a = `x ${1} 字`;\n") !== 1) return "JS: a Japanese template literal was missed";
  if (js("export const a = /第 \\d+ 条/;\n") !== 1) return "JS: a Japanese regex was missed";
  if (js("export const a = '日本語';\n") !== 1) return "JS: a Japanese string was missed";
  return "";
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  console.log(detector_self_check() || "self check ok");
  console.log(japanese_literals());
}
