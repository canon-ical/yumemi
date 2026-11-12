//// yumemi-016-f3(0.16.0 の便 F3)── 生成器の依存の cache の key に、yumemi 以外の path 依存の `gleam.toml` の字が入る
//// (F1 のゲート 2 の P1-1)。字の同じ面が別の中身の kit を指すと別の cache、同じ中身なら置き場が違っても同じ cache。
//// key の dir だけを `yumemi_016_f3_check.mjs` で比べ、1 行 1 件の ok / NG を数える(gleam を回さない)。

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_016_f3_test_ffi.mjs", "f3_check")
fn f3_check() -> String

fn lines_with(prefix: String) -> List(String) {
  f3_check()
  |> string.split("\n")
  |> list.filter(fn(line) {
    string.starts_with(string.drop_start(line, 3), prefix)
  })
}

fn all_ok(lines: List(String), count: Int) {
  list.length(lines) |> should.equal(count)
  list.filter(lines, fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
}

pub fn different_kit_text_uses_another_cache_test() {
  all_ok(lines_with("differ: "), 1)
}

pub fn same_texts_share_the_cache_across_places_test() {
  all_ok(lines_with("share: "), 2)
}

pub fn rewriting_the_kit_in_place_changes_the_cache_test() {
  all_ok(lines_with("rewrite: "), 2)
}

pub fn path_dependencies_of_the_kit_lock_and_tables_are_keyed_test() {
  all_ok(
    lines_with("transitive: ")
      |> list.append(lines_with("lock: "))
      |> list.append(lines_with("table: ")),
    3,
  )
}

pub fn unreadable_path_dependency_disables_the_cache_test() {
  all_ok(lines_with("closed: "), 2)
}

pub fn face_without_other_path_dependencies_keeps_the_f1_key_test() {
  all_ok(lines_with("plain: "), 1)
}
