//// yumemi-016-c1(0.16.0)── 指し先の契約 `Target`(`server/target.mjs`)と Workers の実装(`server/target/workers.mjs`)。
//// runtime は env と execution を直に読まず Target だけを読む。Workers の上の振る舞いは 0.15.0 と変わらない。

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_target_test_ffi.mjs", "target_check")
fn target_check() -> String

/// 偽の env と偽の execution で `workersTarget` を組む:秘密の 3 形(字・`.get()`・無い)と読めないときの 503、`after` が
/// `waitUntil` に渡ること(無ければ null)、`limit` の binding の探し、outbox の `send`、signal・app。runtime の読み
/// (`SECRET_HMAC` の無いときは投げる、outbox の無い指し先の sweep は行を取らない)、handlers が同じ Target を渡すこと、
/// 入口の合図は `waitUntil` が無ければ撃たないこと。
pub fn workers_target_test() {
  let out = target_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n")
  |> list.length
  |> should.equal(33)
}
