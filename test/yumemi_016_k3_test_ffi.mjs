// 0.16.0 K3 ── `test/yumemi_016_k3_check.mjs`(Playwright と生成器)を子の node で 1 回回す。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

let output = null;

/// `test/yumemi_016_k3_check.mjs` の出力(1 行 1 件の ok / NG)。test が同じ 1 回の走りを見る(Hex の rate limit を避ける)。
/// 子が 0 以外で終わったら、stdout・stderr の全文を `build/k3-fx/check-child.txt` に残し、NG の 1 行にその path と
/// stderr の肝の行(`…Error: …` と、投げた所の `at file:///…:行`)を載せる(k3f:test が拾うのは 1 行だけ)。
export function k3_check() {
  if (output !== null) return output;
  const result = spawnSync(process.execPath, [path.resolve("test/yumemi_016_k3_check.mjs")], { encoding: "utf8", timeout: 600000 });
  const stdout = `${result.stdout ?? ""}`;
  const stderr = `${result.stderr ?? ""}`;
  if (result.status === 0) return (output = stdout.trim());
  const log = path.join("build", "k3-fx", "check-child.txt");
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, `exit ${result.status} signal ${result.signal} error ${result.error ?? "-"}\n── stdout ──\n${stdout}\n── stderr ──\n${stderr}`);
  const lines = stderr.split("\n");
  const at = lines.find((line) => /^\s+at .*file:\/\//.test(line))?.trim() ?? lines.find((line) => /^(file:\/\/|\/).*:\d+$/.test(line)) ?? "";
  const error = lines.find((line) => /^\w*(Error|Exception)\b/.test(line)) ?? lines.filter((line) => line.trim() !== "").slice(-1)[0] ?? "";
  output = `${stdout.trim()}\nNG exit ${result.status} signal ${result.signal} (${log}) ${error} ${at} ${result.error ?? ""}`.trim();
  return output;
}
