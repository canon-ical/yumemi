// y-mcp-a ── HTTP と MCP の一致・生成・口を子の node で回す(globals を汚さない)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_mcp_check.mjs` の出力(1 行 1 件の ok / NG)。
export function mcp_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_mcp_check.mjs")], { encoding: "utf8", timeout: 300000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}

/// `test/yumemi_mcp_fail_closed_check.mjs` の出力(柏木 ゲート 2 ── 列を落とした grant の行・route_skip・`_idempotency_key`)。
export function fail_closed_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_mcp_fail_closed_check.mjs")], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
