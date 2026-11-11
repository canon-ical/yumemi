// yumemi-aws(0.16.0 C3)── SigV4 と口 4 つを子の node で回す(globals を汚さない)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_aws_check.mjs` の出力(1 行 1 件の ok / NG)。
export function aws_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_aws_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
