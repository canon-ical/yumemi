import path from "node:path";
import { spawnSync } from "node:child_process";

let output = null;

/// Output of `test/yumemi_016_b3_check.mjs` (cached across tests in this module).
export function b3_check() {
  if (output !== null) return output;
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_b3_check.mjs")], { encoding: "utf8", timeout: 600000 });
  output = `${result.stdout}`.trim() + (result.status === 0 ? "" : `\nNG exit ${result.status} ${result.stderr.slice(-600)}`);
  return output;
}
