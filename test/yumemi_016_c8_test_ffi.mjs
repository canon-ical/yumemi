// yumemi-016-c8 ── 生成の殻の check(`yumemi_016_c8_check.mjs`)を子の node で回す(registerHooks・process.env・fetch を差すので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_c8_check.mjs` の出力(1 行 1 件の ok / NG)。
export function c8_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_c8_check.mjs")], { encoding: "utf8", timeout: 120000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
