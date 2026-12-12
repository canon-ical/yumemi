// failure-page ── 生成した面の失敗の頁(node と Chromium)を子の node で回す。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_failure_check.mjs` の出力(1 行 1 件の ok / NG)。shell の console.error は捨てる。
export function failure_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_failure_check.mjs")], { encoding: "utf8", timeout: 600000 });
  return `${result.stdout}`.trim() + (result.status === 0 ? "" : `\nNG exit ${result.status} ${result.stderr.slice(-600)}`);
}
