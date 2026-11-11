//// 0.16.0 Y0 ── 生成器の 2 つの直し(git 依存の `.git` を cache に写さない、temp build の path 依存を絶対にする)と、
//// lock・toml の読み `locked_packages`(kit の検査 K1・K2 と gear の検査 第 53・55 条が同じ読みに乗る)。
//// article の fixture の写しに `yumemi/gen` を走らせ(`yumemi_016_y0_check.mjs`)、1 行 1 件の ok / NG を数える。

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_016_y0_test_ffi.mjs", "y0_check")
fn y0_check() -> String

fn lines_with(prefix: String) -> List(String) {
  y0_check()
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

pub fn git_dependency_face_generates_and_reads_as_git_test() {
  all_ok(lines_with("(a) "), 8)
}

pub fn path_dependency_faces_generate_test() {
  all_ok(lines_with("(b) ") |> list.append(lines_with("(c) ")), 6)
}

pub fn temporary_package_makes_local_paths_absolute_test() {
  all_ok(lines_with("temp build: "), 3)
}

pub fn locked_packages_reads_lock_and_yumemi_table_test() {
  all_ok(lines_with("locked_packages: "), 2)
}
