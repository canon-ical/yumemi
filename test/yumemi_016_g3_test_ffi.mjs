// yumemi-016-g3 の test の口。OS の一時 dir を書けない dir に向けて `thunk` を呼ぶ(G2 のゲート 2 の P2-4)。
import os from "node:os";
import path from "node:path";

export function with_unwritable_tmpdir(thunk) {
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = path.join(os.tmpdir(), "yumemi-g3-no-such-dir", "deeper");
  try {
    return thunk();
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  }
}
