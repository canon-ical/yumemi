// yumemi-016-b14 ── cron の Args の窓の check(`yumemi_016_b14_check.mjs`)を子の node で回す
// (cloudflare:workers と driver を偽に差し、偽の awslambda・console・Date を差すので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_b14_check.mjs` の出力(1 行 1 件の ok / NG)。
export function b14_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_b14_check.mjs")], { encoding: "utf8", timeout: 120000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
