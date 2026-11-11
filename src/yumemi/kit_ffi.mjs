import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { toList } from "../gleam.mjs";

/** 実体の path(symlink を解く)。無い path は絶対にするだけ。 */
export function real(dir) {
  try {
    return fs.realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
}

/** `base` から見た `target` の絶対 path。 */
export function resolve(base, target) {
  return path.resolve(base, target);
}

/** 出力を利用者の端末へそのまま流して走らせ、exit を返す(起こせなければ 127)。 */
export function run_shown(command, args, cwd) {
  const result = spawnSync(command, args.toArray(), { cwd, stdio: "inherit" });
  if (result.error) return 127;
  return result.status ?? 1;
}

/** 出力を取って走らせ、`#(exit, stdout, stderr)` を返す(stdout・stderr は前後の空白を落とす)。 */
export function run_quiet(command, args, cwd) {
  const result = spawnSync(command, args.toArray(), { cwd, encoding: "utf8" });
  if (result.error) return [127, "", `${result.error.message}`];
  return [result.status ?? 1, `${result.stdout ?? ""}`.trim(), `${result.stderr ?? ""}`.trim()];
}

export function rename(from, to) {
  try {
    fs.renameSync(from, to);
    return true;
  } catch {
    return false;
  }
}

/** `dir` の下の dir の名(`.` で始まる物を除き、名の順)。 */
export function child_dirs(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return toList([]); }
  return toList(entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name).sort());
}

export function absolute(dir) {
  return path.resolve(dir);
}
