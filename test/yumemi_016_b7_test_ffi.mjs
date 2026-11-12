// yumemi-016-b7 ── 入口の前段と殻の export の check(`yumemi_016_b7_check.mjs`)を子の node で回す
// (cloudflare:workers と driver を偽に差し、console と fetch を差すので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_b7_check.mjs` の出力(1 行 1 件の ok / NG)。
export function b7_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_b7_check.mjs")], { encoding: "utf8", timeout: 120000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
