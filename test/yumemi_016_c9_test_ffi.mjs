// yumemi-016-c9 ── アプリの間の口と consumer の業務の失敗の check(`yumemi_016_c9_check.mjs`)を子の node で回す
// (cloudflare:workers と driver を偽に差し、console と fetch を差すので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_c9_check.mjs` の出力(1 行 1 件の ok / NG)。
export function c9_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_c9_check.mjs")], { encoding: "utf8", timeout: 120000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
