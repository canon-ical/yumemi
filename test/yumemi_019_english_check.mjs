// Checks that no Japanese characters remain inside literals in `src/**/*.gleam` or `src/**/*.mjs`.
// Comments are ignored; `★` is not counted as Japanese.
// - Gleam: scans tokens and inspects only `"..."` string literals (`//` runs to end of line).
// - JS: strips comments via esbuild (`--minify-whitespace --legal-comments=none --charset=utf8`) and
//   scans the remaining output (strings, template literals, regexes) so `//` in strings is not misread.
// Outputs `<file>:<line>: <snippet>`, one per line; empty when clean.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Project root (`gleam test` runs from root; do not derive from this compiled module's path).
const root = process.cwd();
// Hiragana, Katakana, CJK ideographs (incl. Extension A), CJK punctuation, and full-width forms; excludes `★` (U+2605).
const japanese = /[　-〿぀-ヿ㐀-䶿一-鿿＀-￯]/;
const esbuild = path.join(root, "node_modules/.bin/esbuild");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

// Returns `[line, literal]` pairs for Gleam `"..."` string literals.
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

// Maps Japanese runs remaining in comment-stripped JS back to non-comment source lines (line 0 if unlocated).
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

export function japanese_literals() {
  const out = [];
  for (const full of walk(path.join(root, "src")).sort()) {
    const file = path.relative(root, full);
    const text = fs.readFileSync(full, "utf8");
    if (file.endsWith(".gleam")) {
      for (const [line, literal] of gleamLiterals(text)) if (japanese.test(literal)) out.push(`${file}:${line}: ${literal.slice(0, 120)}`);
    } else if (file.endsWith(".mjs") || file.endsWith(".js")) {
      out.push(...jsFindings(file, text));
    }
  }
  return out.join("\n");
}

// Self-check: ignores Japanese in comments, `★`, and `//` inside strings; flags Japanese literals. Returns "" on pass.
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
