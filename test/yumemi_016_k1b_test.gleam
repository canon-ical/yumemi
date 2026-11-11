//// 0.16.0 K1b ── `yumemi kit` のコマンドと、マシンの中の置き場。
//// コマンドは `yumemi_016_k1b_check.mjs`(`file://` の git、stub の生成器の kit の段、面の `gleam build`)の 1 行 1 件の
//// ok / NG を数える。面の `gleam.toml` の 1 行の読み書きは `yumemi/kit` の関数を直に見る。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/kit

@external(javascript, "./yumemi_016_k1b_test_ffi.mjs", "k1b_check")
fn k1b_check() -> String

fn lines_with(prefix: String) -> List(String) {
  k1b_check()
  |> string.split("\n")
  |> list.filter(fn(line) {
    string.starts_with(string.drop_start(line, 3), prefix)
  })
}

fn all_ok(prefix: String, count: Int) {
  let lines = lines_with(prefix)
  list.filter(lines, fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  list.length(lines) |> should.equal(count)
}

pub fn home_init_test() {
  all_ok("init: ", 2)
}

pub fn new_test() {
  all_ok("new: ", 7)
}

pub fn publish_test() {
  all_ok("publish: ", 7)
}

pub fn add_path_test() {
  all_ok("add: ", 9)
}

pub fn add_git_test() {
  all_ok("add --git: ", 3)
}

pub fn add_url_test() {
  all_ok("add <url>: ", 10)
}

pub fn update_test() {
  all_ok("update: ", 6)
}

pub fn remove_test() {
  all_ok("remove: ", 5)
}

pub fn list_test() {
  all_ok("list: ", 3)
}

pub fn check_test() {
  all_ok("check: ", 5)
}

// ── gleam.toml の 1 行 ──────────────────────────────────────────────────────────

const face =
  "name = \"public\"
version = \"0.1.0\"

[dependencies]
# 本体
yumemi = { path = \"/y\" }
\"gleam_stdlib\" = \">= 0.44.0 and < 2.0.0\"

# 試験の依存
[dev-dependencies]
gleeunit = \">= 1.0.0 and < 2.0.0\"
"

pub fn add_puts_one_line_after_the_last_key_test() {
  kit.dependency_add(face, "kit_a", "kit_a = { path = \"/k/kit_a\" }")
  |> should.equal(
    Ok(string.replace(
      face,
      "< 2.0.0\"\n\n# 試験",
      "< 2.0.0\"\nkit_a = { path = \"/k/kit_a\" }\n\n# 試験",
    )),
  )
}

pub fn add_stops_on_a_quoted_key_already_there_test() {
  kit.dependency_add(face, "gleam_stdlib", "gleam_stdlib = \"1.0.0\"")
  |> should.be_error
}

pub fn add_does_not_read_dev_dependencies_test() {
  kit.dependency_line(face, "gleeunit") |> should.equal(Error(Nil))
}

pub fn add_without_the_table_appends_it_test() {
  kit.dependency_add("name = \"x\"", "kit_a", "kit_a = { path = \"/k\" }")
  |> should.equal(Ok(
    "name = \"x\"\n\n[dependencies]\nkit_a = { path = \"/k\" }\n",
  ))
}

pub fn add_keeps_crlf_test() {
  let crlf = string.replace(face, "\n", "\r\n")
  let assert Ok(added) = kit.dependency_add(crlf, "kit_a", "kit_a = 1")
  string.contains(added, "\nkit_a = 1\r\n") |> should.be_true
  string.replace(added, "kit_a = 1\r\n", "") |> should.equal(crlf)
}

pub fn replace_changes_only_that_line_test() {
  kit.dependency_replace(face, "yumemi", "yumemi = { path = \"/z\" }")
  |> should.equal(Ok(string.replace(face, "\"/y\"", "\"/z\"")))
  kit.dependency_replace(face, "kit_a", "kit_a = 1") |> should.be_error
}

pub fn remove_drops_only_that_line_test() {
  kit.dependency_remove(face, "yumemi")
  |> should.equal(Ok(string.replace(face, "yumemi = { path = \"/y\" }\n", "")))
  kit.dependency_remove(face, "kit_a") |> should.be_error
}

pub fn table_set_writes_from_in_the_yumemi_table_test() {
  let toml = "name = \"k\"\n\n[yumemi]\nkit = true\n"
  let once = kit.table_set(toml, "yumemi", "from", "from = \"u@1\"")
  once |> should.equal(toml <> "from = \"u@1\"\n")
  kit.table_set(once, "yumemi", "from", "from = \"u@2\"")
  |> should.equal(toml <> "from = \"u@2\"\n")
}

pub fn table_set_appends_a_crlf_table_test() {
  kit.table_set("name = \"k\"\r\n", "yumemi", "from", "from = 1")
  |> should.equal("name = \"k\"\r\n\r\n[yumemi]\r\nfrom = 1\r\n")
}

pub fn inline_string_test() {
  kit.inline_string("k = { git = \"file:///o\", ref = \"abc\" }", "git")
  |> should.equal(Ok("file:///o"))
  kit.inline_string("k = { path=\"/k/k\" }", "path") |> should.equal(Ok("/k/k"))
  kit.inline_string("k = \"1.0.0\"", "path") |> should.equal(Error(Nil))
}

pub fn strip_credentials_test() {
  kit.strip_credentials("https://user:token@git.example/me/kit.git")
  |> should.equal("https://git.example/me/kit.git")
  kit.strip_credentials("file:///x/kit") |> should.equal("file:///x/kit")
  kit.strip_credentials("git@git.example:me/kit.git")
  |> should.equal("git@git.example:me/kit.git")
}

pub fn dependency_source_test() {
  kit.dependency_source("k = { git = \"file:///o\", ref = \"abc\" }")
  |> should.equal(kit.Git)
  kit.dependency_source("k = { path = \"/k\" }") |> should.equal(kit.Path)
  kit.dependency_source("k = \">= 1.0.0 and < 2.0.0\"")
  |> should.equal(kit.Other)
}

pub fn kit_mark_and_name_test() {
  let toml = kit.kit_toml("kit_a", ">= 0.16.0 and < 0.17.0")
  kit.is_kit(toml) |> should.be_true
  kit.package_name(toml) |> should.equal("kit_a")
  kit.is_kit("name = \"p\"\n[yumemi]\nkit = false\n") |> should.be_false
}

pub fn minor_requirement_test() {
  kit.minor_requirement("0.16.2")
  |> should.equal(Ok(">= 0.16.0 and < 0.17.0"))
  kit.minor_requirement("1.9.0") |> should.equal(Ok(">= 1.9.0 and < 1.10.0"))
  kit.minor_requirement("dev") |> should.be_error
}

pub fn names_and_urls_test() {
  kit.valid_name("kit_a2") |> should.be_true
  kit.valid_name("Kit") |> should.be_false
  kit.valid_name("2kit") |> should.be_false
  kit.is_url("kit_a") |> should.be_false
  kit.is_url("file:///x/kit_a") |> should.be_true
  kit.is_url("git@git.example:me/kit_a.git") |> should.be_true
}

pub fn wrapper_takes_pwd_before_cd_test() {
  let wrapper = kit.wrapper()
  let assert Ok(#(before, after)) = string.split_once(wrapper, "cd ")
  string.contains(before, "\"$PWD\"") |> should.be_true
  string.contains(after, "$PWD") |> should.be_false
  string.contains(kit.init_steps(">= 0.16.0 and < 0.17.0"), wrapper)
  |> should.be_true
}
