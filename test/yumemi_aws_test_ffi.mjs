// Runs SigV4 and AWS client checks in a child Node process to keep globals clean.
import path from "node:path";
import { spawnSync } from "node:child_process";

/// Output of `test/yumemi_aws_check.mjs` (one ok/NG line per check).
export function aws_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_aws_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
