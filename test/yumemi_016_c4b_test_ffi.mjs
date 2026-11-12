// yumemi-016-c4b ── Lambda の殻の check(`yumemi_016_c4b_lambda_check.mjs`)と生成の殻の check(`yumemi_016_c4b_shell_check.mjs`)を
// 子の node で回す(偽の awslambda・registerHooks・process.env を差すので globals を分ける)。
import path from "node:path";
import { spawnSync } from "node:child_process";

const child = (file, timeout) => {
  const result = spawnSync(process.execPath, [path.resolve(file)], { encoding: "utf8", timeout });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
};

/// `test/yumemi_016_c4b_lambda_check.mjs` の出力(1 行 1 件の ok / NG)。
export function lambda_check() {
  return child("test/yumemi_016_c4b_lambda_check.mjs", 60000);
}

/// `test/yumemi_016_c4b_shell_check.mjs` の出力(1 行 1 件の ok / NG)。
export function shell_check() {
  return child("test/yumemi_016_c4b_shell_check.mjs", 120000);
}
