// yumemi-016-c1 ── 指し先の契約 Target の Workers の実装を子の node で回す(cloudflare:workers を偽に差すので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_target_check.mjs` の出力(1 行 1 件の ok / NG)。
export function target_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_target_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
