//// Lambda shell and Target (`src/yumemi/server/target/lambda.mjs`) checks run via
//// `yumemi_016_c4a_check.mjs` against fake events, fetch, and `awslambda` (never touches AWS).

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_016_c4a_test_ffi.mjs", "c4a_check")
fn c4a_check() -> String

/// Asserts all 51 checks pass across import graph, Function URL, origin, SQS/Scheduler, after, Target, cron, and stale secrets.
pub fn lambda_shell_and_target_test() {
  let out = c4a_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n")
  |> list.length
  |> should.equal(51)
}
