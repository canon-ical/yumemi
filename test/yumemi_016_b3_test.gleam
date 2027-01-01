//// Per-request `newId` allocation (`key.new_<entity>()`), AWS connector failure status reporting,
//// cron `eachDue` / `hooked`, and codec framework module list coverage (`yumemi_016_b3_check.mjs`).

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_016_b3_test_ffi.mjs", "b3_check")
fn b3_check() -> String

fn lines_with(prefix: String) -> List(String) {
  b3_check()
  |> string.split("\n")
  |> list.filter(fn(line) {
    string.starts_with(string.drop_start(line, 3), prefix)
    || string.starts_with(line, "NG exit")
  })
}

fn all_ok(lines: List(String), count: Int) {
  list.filter(lines, fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  list.length(lines) |> should.equal(count)
}

pub fn new_id_takes_the_next_number_of_the_request_test() {
  all_ok(lines_with("newId: "), 7)
}

pub fn aws_failure_gives_its_status_from_the_cause_test() {
  all_ok(lines_with("connectorFailureDiagnostic: "), 6)
}

pub fn cron_each_due_runs_test() {
  all_ok(lines_with("eachDue: "), 6)
}

pub fn cron_hooked_runs_test() {
  all_ok(lines_with("hooked: "), 2)
}

pub fn codec_framework_list_covers_the_constructors_test() {
  all_ok(lines_with("framework list: "), 6)
}
