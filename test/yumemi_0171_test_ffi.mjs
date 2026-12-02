// 0.17.1 ── 束ねた client.mjs に注釈が無いことの照らし。
// 字面の `//`・`/*` の検索は文字列の中の URL などで誤検知するので、esbuild 自身に再び通す(`--minify-whitespace --legal-comments=none`、
// 生成器の束ねと同じ)。注釈は esbuild の出力に出ないので、注釈が 1 つでもあれば出力が入力と変わり、字の中の `//` は変わらない。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const esbuild = path.resolve("node_modules/.bin/esbuild");
const reprint = (text) => {
  const result = spawnSync(esbuild, ["--format=esm", "--minify-whitespace", "--legal-comments=none"], { input: text, encoding: "utf8", maxBuffer: 1 << 28 });
  if (result.status !== 0) throw new Error(`esbuild ${result.status}: ${result.stderr}`);
  return result.stdout;
};

/// 面の dir の client.mjs が注釈無しなら ""、あれば理由。
export function client_comment_free(file) {
  const text = fs.readFileSync(path.resolve(file), "utf8");
  if (text.startsWith("//") || text.includes("\n//")) return "行頭が注釈(GENERATED の行か道の印)";
  return reprint(text) === text ? "" : "esbuild の再出力が入力と違う(注釈が残っている)";
}

/// 照らしの自己確認:文字列の中の `//` は誤検知せず、注釈を足せば落ちる。
export function detector_self_check() {
  const clean = 'var url="https://example.com/a";var re=/a\\/\\/b/;console.log(url,re);\n';
  if (reprint(clean) !== clean) return "文字列の `//` を注釈と誤検知した";
  if (reprint(`// memo\n${clean}`) === `// memo\n${clean}`) return "行の注釈を見逃した";
  if (reprint(`/* memo */${clean}`) === `/* memo */${clean}`) return "ブロックの注釈を見逃した";
  return "";
}
