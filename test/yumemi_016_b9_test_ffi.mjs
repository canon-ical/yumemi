// yumemi-016-b9 ── 入口の検査を子の node で回す(globals を汚さない)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_b9_check.mjs <which>` の出力(1 行 1 件の ok / NG)。
export function check(which) {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_b9_check.mjs"), which], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}

/// fixture の写し `dir` に `file` を `text` で書く(dir を作る)。
export function write_file(dir, file, text) {
  const target = path.join(dir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}
