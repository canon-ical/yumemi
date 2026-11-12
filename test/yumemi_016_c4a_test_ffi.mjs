// yumemi-016-c4a ── Lambda の殻を子の node で回す(cloudflare:workers を偽に差し、import の木を記録するので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_c4a_check.mjs` の出力(1 行 1 件の ok / NG)。
export function c4a_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_c4a_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
