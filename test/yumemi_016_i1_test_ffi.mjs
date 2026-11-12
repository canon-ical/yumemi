// yumemi-016-i1 ── 両方の指し先の通し(`yumemi_016_i1_check.mjs`)を子の node で回す(registerHooks・process.env・fetch を差し、
// workerd を起こすので globals を分ける)。秒の閾値は置かない(workerd の起動は control の fd の listen の知らせで待つ)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_i1_check.mjs` の出力(1 行 1 件の ok / NG)。
export function i1_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_i1_check.mjs")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
