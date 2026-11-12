//// 0.16.0 B3 ── 1 要求で n 個の id(`key.new_<entity>()`)と、R0・4 便のまとめのゲート 2 の P1 の直し。runtime の `ctx.newId`
//// (通し番号は verb の `auto_key` と同じ列)、aws の口の失敗の status、cron の `eachDue`・`hooked`、codec の framework の
//// module の一覧の網羅、notes の写しを生成・build して `key.new_note()` を 3 回呼ぶ Service を偽の要求で通す
//// (`yumemi_016_b3_check.mjs`)。1 行 1 件の ok / NG を数える。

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

pub fn generated_key_calls_new_entity_test() {
  all_ok(
    lines_with("generate: ")
      |> list.append(lines_with("build: "))
      |> list.append(lines_with("request: ")),
    10,
  )
}
