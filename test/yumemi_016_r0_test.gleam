//// 0.16.0 R0 ── codec と認可が型の名を `constructor.name` で読まない。notes の fixture の写し(System の Service を
//// 1 本足す)を生成・build し、生成の入口を esbuild の `--bundle --minify`(`--keep-names` 無し)で束ねて node の偽の
//// 要求を通す(`yumemi_016_r0_check.mjs`)。1 行 1 件の ok / NG を数える。

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_016_r0_test_ffi.mjs", "r0_check")
fn r0_check() -> String

fn lines_with(prefix: String) -> List(String) {
  r0_check()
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

pub fn notes_copy_generates_and_builds_test() {
  all_ok(lines_with("generate: ") |> list.append(lines_with("build: ")), 3)
}

pub fn minified_bundle_reads_and_routes_without_names_test() {
  all_ok(lines_with("bundle: "), 5)
}

pub fn type_names_come_from_the_table_test() {
  all_ok(
    lines_with("typeName: ") |> list.append(lines_with("validateWho: ")),
    8,
  )
}

/// B3(R0 のゲート 2 の P1-1):`"sideEffects": false` を写した束でも、registry が `names.mjs` の `modules` を使うので
/// 型の名の表が落とされない(名を使わない `import './names.mjs'` は落とされ、読み込みの時に `unnamed_type` で落ちた)
pub fn names_survive_a_side_effects_false_bundle_test() {
  all_ok(lines_with("bundle(sideEffects false): "), 3)
}
