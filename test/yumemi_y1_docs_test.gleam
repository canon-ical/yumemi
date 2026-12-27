//// yumemi 1.0: the public documentation (the HTML that `gleam docs build` writes) contains no Japanese character,
//// has no page for the internal module `yumemi/front/sketch_css`, and does not link back to hexdocs.pm.

import gleeunit/should

@external(javascript, "./yumemi_y1_docs_test_ffi.mjs", "docs_findings")
fn docs_findings() -> String

pub fn documentation_is_english_and_hides_internal_modules_test() {
  docs_findings() |> should.equal("")
}
