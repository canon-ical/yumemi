// yumemi-020-d2 ── 接続を持ち越す口の通し(`yumemi_020_d2_check.mjs`)を子の node で回す(PostgreSQL を起こす)と、
// 生成の `targets.json` の env の表の読み。秒の閾値は置かない。`timeout` は待ちが戻らないときに test を終わらせる守りで、
// 合否は check の行で見る。
import path from "node:path";
import { spawnSync } from "node:child_process";
import { toList } from "../prelude.mjs";

/// `test/yumemi_020_d2_check.mjs` の出力(1 行 1 件の ok / NG)。
export function d2_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_020_d2_check.mjs")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 600000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}${result.error ? `\nERROR ${result.error.message}` : ""}`.trim();
}

/// `targets.json` の env の名の並び
export function env_names(text) {
  return toList(JSON.parse(text).env.map((row) => row.name));
}

/// `targets.json` の env の 1 行(JSON の字)。無ければ ""
export function env_row(text, name) {
  const row = JSON.parse(text).env.find((item) => item.name === name);
  return row ? JSON.stringify(row) : "";
}

/// `test/yumemi_020_d2r2_check.mjs` の出力(1 行 1 件の ok / NG)── r2:Hyperdrive の読みのキャッシュの守りと、つないだ後の 28P01 ほか
export function d2r2_check() {
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_020_d2r2_check.mjs")], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 600000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}${result.error ? `\nERROR ${result.error.message}` : ""}`.trim();
}
