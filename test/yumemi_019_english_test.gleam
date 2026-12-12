//// 0.19.0 Y3 ── 道具の字は英語(定義 8)。src の Gleam と JS に日本語の字を持つ literal が残らない。注(`///`・`////`・`//` と
//// JS の注)と `★` は見ない。照らしは `yumemi_019_english_check.mjs`。

import gleeunit/should

@external(javascript, "./yumemi_019_english_check.mjs", "japanese_literals")
fn japanese_literals() -> String

@external(javascript, "./yumemi_019_english_check.mjs", "detector_self_check")
fn detector_self_check() -> String

/// 照らしの自己確認:注の日本語・`★`・字の中の `//` は通し、Gleam の字・JS の字・template・正規表現の日本語は落とす。
pub fn detector_tells_literals_from_comments_test() {
  detector_self_check() |> should.equal("")
}

/// src に日本語の literal が 1 本も無い(あれば `<file>:<行>: <切れ端>` の行が出る)。
pub fn src_has_no_japanese_literal_test() {
  japanese_literals() |> should.equal("")
}
