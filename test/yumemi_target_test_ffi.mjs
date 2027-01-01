// Runs Workers `Target` checks in a child Node process so mocked `cloudflare:workers` stays isolated.
import path from "node:path";
import { spawnSync } from "node:child_process";

/// Output of `test/yumemi_target_check.mjs` (one ok/NG line per check).
export function target_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_target_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
