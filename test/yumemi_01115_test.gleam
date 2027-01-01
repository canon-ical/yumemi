//// Client navigation with per-page CSP, head diffing, and stylesheet waiting (`navigate.mjs`).

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_01115_test_ffi.mjs", "navigation_csp")
fn navigation_csp() -> String

@external(javascript, "./yumemi_01115_test_ffi.mjs", "navigation_stage")
fn navigation_stage() -> String

/// Route table CSP matching/mismatching and response header comparison.
pub fn navigation_follows_page_csp_test() {
  let out = navigation_csp()
  string.contains(out, "NG ") |> should.be_false
  string.split(out, "\n") |> list.length |> should.equal(18)
}

/// Head diffing, body stylesheet waiting, cancellation, timeout limit, and pageview marker replacement.
pub fn navigation_stage_keeps_head_and_waits_for_stylesheets_test() {
  let out = navigation_stage()
  string.contains(out, "NG ") |> should.be_false
  string.contains(out, "STDERR") |> should.be_false
  string.split(out, "\n") |> list.length |> should.equal(28)
}
