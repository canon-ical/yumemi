//// yumemi-016-b7(0.16.0 の便 B7)── 入口の前段(`before`)と、殻の export を指し先ごとに。生成の形と第 74・75 条をここで、
//// 両方の殻の前段の順・閉じ・差し替えと export の並びは `yumemi_016_b7_check.mjs`(子の node)で見る。宣言しない fixture の
//// 生成物が基点と 1 字も変わらないことは便の results(`build/b7-golden-diff.txt`)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop

const fixture = "gen/fixtures/lambda_target"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_016_b7_test_ffi.mjs", "b7_check")
fn b7_check() -> String

const hooks_anchor = "  Hook(name: \"list_args\", module: \"hooks\"),\n"

/// lambda_target の写しに ★ の file(`stars` の (道, 中身))・`hooks` の行・`server.gleam` の足しを入れて生成した (file, notes)
fn generated(
  stars: List(#(String, String)),
  hooks: String,
  extra: String,
) -> #(List(#(String, String)), List(String)) {
  let dir = copy_app(fixture)
  list.each(stars, fn(star) {
    let assert Ok(_) = simplifile.write(dir <> "/" <> star.0, star.1)
  })
  edit(dir, "src/server.gleam", hooks_anchor, hooks_anchor <> hooks)
  |> should.be_true
  let assert Ok(_) = simplifile.append(dir <> "/src/server.gleam", extra)
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)
  #(
    list.map(files, fn(file) { #(file.path, file.text) }),
    list.map(notes, stop.line),
  )
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

fn hook(name: String, module: String) -> String {
  "  Hook(name: \"" <> name <> "\", module: \"" <> module <> "\"),\n"
}

fn before(names: List(String)) -> String {
  "\npub const before: List(server.Before) = [\n"
  <> string.concat(
    list.map(names, fn(name) { "  server.Before(hook: \"" <> name <> "\"),\n" }),
  )
  <> "]\n"
}

const front =
  "export async function guardTurnstile(request, x) { return request; }\nexport const mediaFront = async (request) => request;\n"

/// 第 74・75 条の行だけ
fn clause(notes: List(String)) -> List(String) {
  list.filter(notes, fn(line) {
    string.contains(line, "(article 74)")
    || string.contains(line, "(article 75)")
  })
}

// ── 両方の殻の振る舞い(子の node)───────────────────────────────────────────────

pub fn b7_check_test() {
  let out = b7_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(19)
}

// ── 生成の形 ───────────────────────────────────────────────────────────────────

/// 宣言した app:両方の殻が ★ の関数を宣言の順に別名で import し、`front([[名, 関数], ..])` を `before` の口に渡す。
/// 条の行も B7 の待ちの行も出ない。
pub fn declared_app_wires_both_shells_test() {
  let #(files, notes) =
    generated(
      [#("src/front.mjs", front)],
      hook("guard_turnstile", "front") <> hook("media_front", "front"),
      before(["media_front", "guard_turnstile"]),
    )
  clause(notes) |> should.equal([])
  list.filter(notes, string.contains(_, "B7")) |> should.equal([])
  let imports =
    "import { front } from '../../yumemi/yumemi/server/before.mjs';\n"
    <> "import { mediaFront as before0 } from '../front.mjs';\n"
    <> "import { guardTurnstile as before1 } from '../front.mjs';\n"
  let option =
    "before:front([['media_front',before0],['guard_turnstile',before1]])"
  let workers = text_of(files, "src/gen/shell.mjs")
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(workers, imports) |> should.be_true
  string.contains(lambda, imports) |> should.be_true
  string.contains(workers, ",system," <> option <> "});\n") |> should.be_true
  string.contains(lambda, "consume,system," <> option <> ",health:")
  |> should.be_true
}

/// 宣言しない app:殻に前段の import も口も無く、★ の file も見ない(`front.mjs` が無くても止まらない)
pub fn undeclared_app_has_no_before_test() {
  let #(files, notes) = generated([], "", "")
  clause(notes) |> should.equal([])
  string.contains(text_of(files, "src/gen/shell.mjs"), "before")
  |> should.be_false
  string.contains(text_of(files, "src/gen/shell.lambda.mjs"), "before")
  |> should.be_false
}

// ── 第 74 条 ───────────────────────────────────────────────────────────────────

pub fn hook_not_in_hooks_stops_test() {
  let #(_, notes) =
    generated([#("src/front.mjs", front)], "", before(["guard_turnstile"]))
  clause(notes)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: before \"guard_turnstile\" is not in hooks (article 74) — declare the ★ function in hooks with Hook(name:, module:)",
  ])
}

pub fn doubled_hook_stops_test() {
  let #(_, notes) =
    generated(
      [#("src/front.mjs", front)],
      hook("guard_turnstile", "front"),
      before(["guard_turnstile", "guard_turnstile"]),
    )
  clause(notes)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: before lists \"guard_turnstile\" twice (article 74) — a step is called once",
  ])
}

// ── 第 75 条 ───────────────────────────────────────────────────────────────────

/// ★ の module の file が無い:exit 3
pub fn missing_module_stops_test() {
  let #(_, notes) =
    generated([], hook("guard_turnstile", "front"), before(["guard_turnstile"]))
  let lines = clause(notes)
  lines
  |> should.equal([
    "[exit 3 missing declaration] server.gleam: before \"guard_turnstile\": the module file src/front.mjs does not exist (article 75)",
  ])
}

/// 関数の名(hook の camelCase)を export しない:exit 4 と、export する名の一覧
pub fn unexported_name_stops_test() {
  let #(_, notes) =
    generated(
      [
        #(
          "src/front.mjs",
          "// export function guardTurnstile() {} は注釈の中\nexport function guard_turnstile(request) { return request; }\nexport const other = 1;\n",
        ),
      ],
      hook("guard_turnstile", "front"),
      before(["guard_turnstile"]),
    )
  clause(notes)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: before \"guard_turnstile\": src/front.mjs does not export the function guardTurnstile (article 75) — it exports guard_turnstile, other",
  ])
}

/// `export { a as 名 }`・相対の `export * from` を辿った先の名は通る。相対でない `export * from` は辿れないので止めない
pub fn reexported_names_pass_test() {
  let #(_, notes) =
    generated(
      [
        #(
          "src/front.mjs",
          "const g = async (r) => r;\nexport { g as guardTurnstile };\nexport * from './front_more.mjs';\n",
        ),
        #(
          "src/front_more.mjs",
          "export async function mediaFront(r) { return r; }\n",
        ),
        #("src/opaque.mjs", "export * from 'some-package';\n"),
      ],
      hook("guard_turnstile", "front")
        <> hook("media_front", "front")
        <> hook("opaque_front", "opaque"),
      before(["guard_turnstile", "media_front", "opaque_front"]),
    )
  clause(notes) |> should.equal([])
}
