//// Ensures no Japanese characters remain inside literals in `src/` Gleam and JS files.
//// Comments and `★` are ignored. Checking logic lives in `yumemi_019_english_check.mjs`.

import gleeunit/should

@external(javascript, "./yumemi_019_english_check.mjs", "japanese_literals")
fn japanese_literals() -> String

@external(javascript, "./yumemi_019_english_check.mjs", "detector_self_check")
fn detector_self_check() -> String

/// Self-check: ignores comments, `★`, and `//` in strings; catches Japanese in Gleam/JS strings, templates, and regexes.
pub fn detector_tells_literals_from_comments_test() {
  detector_self_check() |> should.equal("")
}

/// Asserts `src/` has zero Japanese literals (reports `<file>:<line>: <snippet>` if any).
pub fn src_has_no_japanese_literal_test() {
  japanese_literals() |> should.equal("")
}
