//// Static regression guard ensuring `src/**/*.mjs` uses only Gleam's official
//// JavaScript externals API rather than internal compiler representations.
//// Checking logic lives in `yumemi_official_js_api_check.mjs`.

import gleeunit/should

@external(javascript, "./yumemi_official_js_api_check.mjs", "detector_self_check")
fn detector_self_check() -> String

@external(javascript, "./yumemi_official_js_api_check.mjs", "official_js_api_violations")
fn official_js_api_violations() -> String

/// Self-check: verifies all 8 rules catch forbidden patterns while ignoring comments,
/// string literals, and allowed built-in or owned classes.
pub fn official_js_api_detector_self_check_test() {
  detector_self_check() |> should.equal("")
}

/// Asserts every `.mjs` file under `src/` uses only the official Gleam JavaScript API.
pub fn src_uses_only_official_js_api_test() {
  official_js_api_violations() |> should.equal("")
}
