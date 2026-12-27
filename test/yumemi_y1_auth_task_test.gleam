//// yumemi 1.0: `runtime(spec)` takes the auth task runtime from `spec.authTask` instead of importing it.
//// The checks live in `yumemi_y1_auth_task_check.mjs`: an ordinary verb is unaffected, an `auth_task:` verb
//// without a configured runtime throws an explicit error, and a mock runtime receives `stage` and `flush`.

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_y1_auth_task_test_ffi.mjs", "auth_task_check")
fn auth_task_check() -> String

pub fn runtime_takes_the_auth_task_from_the_spec_test() {
  let lines = string.split(auth_task_check(), "\n")
  lines
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  list.length(lines) |> should.equal(9)
}
