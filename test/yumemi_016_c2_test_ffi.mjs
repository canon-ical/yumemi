// yumemi-016-c2 ── health と Workers の殻を子の node で回す(cloudflare:workers を偽に差すので globals を分ける)、fixture の写しへ file を置く。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_c2_check.mjs` の出力(1 行 1 件の ok / NG)。
export function c2_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_c2_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}

/// `dir` の下の `file` に `text` を書く(dir は作る)。
export function put(dir, file, text) {
  const target = path.join(dir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}
