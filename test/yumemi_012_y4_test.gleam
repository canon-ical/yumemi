//// Client navigation via the Navigation API (`navigate` events and `intercept()`).
//// Browsers without the Navigation API fall back to full page loads.
//// Post-write reloads intercept marked `navigation.reload()` calls (`navigate.mjs`).

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_012_y4_test_ffi.mjs", "navigation_start")
fn navigation_start() -> String

/// Intercepted vs. native navigations, failure fallbacks, reloads, and missing Navigation API.
pub fn navigation_goes_through_navigation_api_test() {
  let out = navigation_start()
  string.contains(out, "NG ") |> should.be_false
  string.contains(out, "STDERR") |> should.be_false
  // 26 checks: includes abort handling (2) and redirect handling (7).
  string.split(out, "\n") |> list.length |> should.equal(26)
}
