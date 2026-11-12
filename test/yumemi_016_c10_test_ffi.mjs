// yumemi-016-c10 ── アプリの間の呼びの nonce・binding の止め・conflict が続く受けの check(`yumemi_016_c10_check.mjs`)を
// 子の node で回す(cloudflare:workers を偽に差し、console を差すので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_c10_check.mjs` の出力(1 行 1 件の ok / NG)。
export function c10_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_c10_check.mjs")], { encoding: "utf8", timeout: 120000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
