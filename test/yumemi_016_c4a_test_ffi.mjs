// Runs Lambda shell checks in a child Node process so mocked `cloudflare:workers` and import hooks stay isolated.
import path from "node:path";
import { spawnSync } from "node:child_process";

/// Output of `test/yumemi_016_c4a_check.mjs` (one ok/NG line per check).
export function c4a_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_c4a_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
