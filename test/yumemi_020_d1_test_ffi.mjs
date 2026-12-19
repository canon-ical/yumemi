// yumemi-020-d1 ── 普通の Postgres の口の通し(`yumemi_020_d1_check.mjs`)を子の node で回す(PostgreSQL と workerd を起こす)。
// 秒の閾値は置かない。`timeout` は待ちが戻らないときに test を終わらせる守りで、合否は check の行で見る。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_020_d1_check.mjs` の出力(1 行 1 件の ok / NG)。
export function d1_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_020_d1_check.mjs")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 600000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}${result.error ? `\nERROR ${result.error.message}` : ""}`.trim();
}
