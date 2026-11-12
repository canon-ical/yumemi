// yumemi-016-f2 ── 門の振る舞いを子の node で回す(globals を汚さない)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

/// `test/yumemi_016_f2_check.mjs <which>` の出力(1 行 1 件の ok / NG)。
export function check(which) {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_f2_check.mjs"), which], { encoding: "utf8", timeout: 60000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}

/// `build/f2-gate/<variant>/gate.mjs` に門の字を書く(route.mjs は check が書く)。
export function write_gate(variant, text) {
  const dir = path.resolve("build/f2-gate", variant);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "gate.mjs"), text);
}
