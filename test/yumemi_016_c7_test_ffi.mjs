// yumemi-016-c7 ── 合図の Lambda の check(`yumemi_016_c7_check.mjs`)を子の node で回す(console を差すので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_c7_check.mjs <which>` の出力(1 行 1 件の ok / NG)。
export function c7_check(which) {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_c7_check.mjs"), which], { encoding: "utf8", timeout: 120000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
