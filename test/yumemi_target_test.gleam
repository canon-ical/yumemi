//// Verifies the `Target` contract (`server/target.mjs`) and Workers implementation (`server/target/workers.mjs`).
//// The runtime reads only `Target`, never raw `env` or execution context directly.

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_target_test_ffi.mjs", "target_check")
fn target_check() -> String

/// Exercises `workersTarget` with fake `env` and execution context: secret lookup shapes and 503 errors,
/// `after`/`waitUntil`, `limit` binding lookup, outbox `send`, signal/app wiring, and runtime guards.
pub fn workers_target_test() {
  let out = target_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n")
  |> list.length
  |> should.equal(33)
}
