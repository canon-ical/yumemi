// yumemi 1.0 ── runs the authTask checks in a child node so no globals are shared.
import path from "node:path";
import { spawnSync } from "node:child_process";

export function auth_task_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_y1_auth_task_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
