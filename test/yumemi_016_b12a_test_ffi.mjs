// yumemi-016-b12a ── 持ち主ごとの鍵・AAD・開く口を子の node で回す(`yumemi_016_b12a_check.mjs`)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_b12a_check.mjs <which>` の出力(1 行 1 件の ok / NG)。
export function check(which) {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_b12a_check.mjs"), which], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
