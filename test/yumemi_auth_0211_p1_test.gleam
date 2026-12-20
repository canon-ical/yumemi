//// 0.21.1 P1 fixes (Y1-1..Y1-7): spec consistency / critical detection / functional completeness.

import gleeunit/should

@external(javascript, "./yumemi_auth_0211_p1_check.mjs", "run_section")
fn run_section(section: String) -> String

pub fn spec_consistency_test() {
  run_section("spec_consistency") |> should.equal("")
}

pub fn critical_detection_test() {
  run_section("critical_detection") |> should.equal("")
}

pub fn functional_completeness_test() {
  run_section("functional_completeness") |> should.equal("")
}
