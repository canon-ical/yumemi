import path from "node:path";
import { spawnSync } from "node:child_process";

let output = null;

/// `test/yumemi_016_y0_check.mjs` の出力(1 行 1 件の ok / NG)。4 つの test が同じ 1 回の走りを見る(Hex の rate limit を避ける)。
export function y0_check() {
  if (output !== null) return output;
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_y0_check.mjs")], { encoding: "utf8", timeout: 600000 });
  output = `${result.stdout}`.trim() + (result.status === 0 ? "" : `\nNG exit ${result.status} ${result.stderr.slice(-600)}`);
  return output;
}
