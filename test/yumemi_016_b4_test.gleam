//// 0.16.0 B4 ── `InObject` を exit 4 で閉じる(構成子は 0.18.0 まで残す)、第 60 条(`Lambda` を宣言した app の
//// `durable_objects`。`"<gear>:<道>"` を指す行は止めない)、gear の中の file の解けない相対の import を第 86 条で止める
//// (G3 のゲート 2 の P1-2)。宣言しない fixture の生成物が基点と 1 字も変わらないことは便の results(`build/b4-golden-diff.txt`)。

import glance
import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/gear
import yumemi/gen/reader
import yumemi/gen/source
import yumemi/gen/stop.{type Note}
import yumemi/gen/targets
import yumemi/server

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

const article = "gen/fixtures/article"

const lambda_target = "gen/fixtures/lambda_target"

const anchor = "pub const attached"

// ── InObject ─────────────────────────────────────────────────────────────────

/// `fixture` の写しの `src/server.gleam` に `decl` を足して生成した返り。
fn generated_with(
  fixture: String,
  decl: String,
) -> Result(#(List(String), List(String)), String) {
  let dir = copy_app(fixture)
  edit(dir, "src/server.gleam", anchor, decl <> "\n\n" <> anchor)
  |> should.be_true
  let made = yumemi_gen.generate(dir)
  remove_app(dir)
  case made {
    Ok(#(files, notes)) ->
      Ok(#(list.map(files, fn(file) { file.path }), list.map(notes, stop.line)))
    Error(note) -> Error(stop.line(note))
  }
}

const closed =
  "[exit 4 宣言の矛盾] server: storage: InObject tag ── InObject は 0.16.0 で閉じた。Entity の正本は Postgres(Durable Object の SQLite は Lambda から読めない)── この行を外し、Entity を Postgres の表に置く(器の行は Postgres へ移してから。構成子は 0.18.0 で消す)"

/// 指し先を宣言しない app でも、`InObject` は reader が exit 4 で名指しして止める
pub fn in_object_stops_with_exit_4_test() {
  generated_with(
    article,
    "pub const storage: List(server.Storage) = [server.InObject(entity: \"tag\", object: \"TagDo\")]",
  )
  |> should.equal(Error(closed))
}

/// `Lambda` を宣言した app も同じ文言。ほかの storage の行と並べても `InObject` の行で止まる
pub fn in_object_stops_beside_other_rows_in_a_lambda_app_test() {
  generated_with(
    lambda_target,
    "pub const storage: List(server.Storage) = [server.InSchema(entity: \"article\", schema: \"public\"), server.InObject(entity: \"tag\", object: \"TagDo\")]",
  )
  |> should.equal(Error(closed))
}

/// `entity` が字の literal でない行も `InObject` を名指しする
pub fn in_object_without_a_literal_entity_is_named_test() {
  let assert Error(line) =
    generated_with(
      article,
      "pub const storage: List(server.Storage) = [server.InObject(entity: name, object: \"TagDo\")]\n\nconst name = \"tag\"",
    )
  string.starts_with(
    line,
    "[exit 4 宣言の矛盾] server: storage: InObject ── InObject は 0.16.0 で閉じた。Entity の正本は Postgres",
  )
  |> should.be_true
}

/// 構成子は 0.18.0 まで残る(消すと app の `server.gleam` が型の誤りで落ち、生成器が名指しできない)── この行が型検査を通ること
pub fn in_object_constructor_remains_test() {
  let row: server.Storage = server.InObject(entity: "tag", object: "TagDo")
  row
  |> should.equal(server.InObject(entity: "tag", object: "TagDo"))
}

/// `InObject` を書かない app の `storage` は今までどおり読む。`InObject` だった Entity の verb の SQL も出る
pub fn storage_without_in_object_still_generates_test() {
  let assert Ok(#(files, notes)) =
    generated_with(
      article,
      "pub const storage: List(server.Storage) = [server.InSchema(entity: \"tag\", schema: \"public\")]",
    )
  list.filter(notes, fn(line) { string.starts_with(line, "[exit 4") })
  |> should.equal([])
  list.contains(files, "db/queries/verb/create_tag.sql") |> should.be_true
}

// ── 第 60 条 ─────────────────────────────────────────────────────────────────

fn unit(path: String, text: String) -> source.Unit {
  let assert Ok(module) = glance.module(text)
  source.Unit(path: path, text: text, module: module)
}

const objects =
  "\npub const durable_objects: List(server.DurableObject) = [\n  server.DurableObject(class: \"TagDo\", module: \"tag_do\", adapter: \"TagDoAdapter\", methods: []),\n  server.DurableObject(class: \"HeavenEgressDo\", module: \"heaven:egress_do\", adapter: \"HeavenEgressDoAdapter\", methods: [\"get\"]),\n]\n"

/// `fixture` の server に `extra` を足して読み、指し先の条を当てた行のうち第 60 条の行だけ。
fn clause_60(fixture: String, extra: String) -> List(String) {
  let assert Ok(units) = source.load(fixture)
  let assert Ok(server_unit) =
    list.find(units, fn(item) { item.path == "server" })
  let units =
    list.append(list.filter(units, fn(item) { item.path != "server" }), [
      unit("server", server_unit.text <> extra),
    ])
  let assert Ok(app) = reader.read(units)
  targets.notes(app, [], fn(_) { True })
  |> list.map(stop.line)
  |> list.filter(fn(line) { string.contains(line, "[第 60 条") })
}

/// `Lambda` を宣言した app の `durable_objects` は exit 4。`"<gear>:<道>"` を指す行(gear の Workers の module)は止めない
pub fn lambda_app_durable_objects_stop_except_gear_modules_test() {
  clause_60(lambda_target, objects)
  |> should.equal([
    "[exit 4 宣言の矛盾] server.gleam: [第 60 条 指し先で動かない宣言] durable_objects の DurableObject(class: \"TagDo\") が app の module \"tag_do\" を指す ── Lambda を宣言した app は durable_objects を書けない(Durable Object は Lambda の殻で動かない。durable_objects は 0.16.0 で FW の語から外れ、構成子は 0.18.0 で消す)。器の行は Postgres の表に移し、Workers だけで動かす DO は gear の Workers の module に置いて module: \"<gear>:<道>\" で指す",
  ])
}

/// 指し先を宣言しない app と、Workers だけを宣言した app の `durable_objects` は止めない
pub fn workers_apps_keep_durable_objects_test() {
  clause_60(article, objects) |> should.equal([])
  clause_60(
    article,
    objects <> "\npub const targets: List(server.Target) = [server.Workers]\n",
  )
  |> should.equal([])
}

/// 生成の全体でも第 60 条の行が出て、exit 4 で止まる
pub fn lambda_app_durable_object_stops_the_generation_test() {
  let assert Ok(#(_, notes)) =
    generated_with(
      lambda_target,
      "pub const durable_objects: List(server.DurableObject) = [server.DurableObject(class: \"TagDo\", module: \"tag_do\", adapter: \"TagDoAdapter\", methods: [])]",
    )
  list.filter(notes, fn(line) { string.contains(line, "[第 60 条") })
  |> list.length
  |> should.equal(1)
  list.any(notes, fn(line) {
    string.starts_with(line, "[exit 4") && string.contains(line, "[第 60 条")
  })
  |> should.be_true
}

// ── 第 86 条:解けない相対の import(G3 のゲート 2 の P1-2)─────────────────────────────

const base = "build/b4"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

/// gear `g` 1 つ(`build/b4/<case>/g`、lock 無し)。返りは gear の dir。
fn lone_gear(case_: String, yumemi: String, files: List(#(String, String))) {
  let dir = base <> "/" <> case_
  let _ = simplifile.delete(dir)
  put(
    dir <> "/g/gleam.toml",
    "name = \"g\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\n\n[yumemi]\ngear = true\n"
      <> yumemi,
  )
  put(dir <> "/g/src/g.gleam", "pub fn hello() -> Int {\n  1\n}\n")
  list.each(files, fn(file) { put(dir <> "/g/" <> file.0, file.1) })
  dir <> "/g"
}

const two_modules =
  "\n[yumemi.targets.workers]\nmodule = \"w\"\n\n[yumemi.targets.lambda]\nmodule = \"l\"\n"

fn lines(notes: List(Note)) -> List(String) {
  list.map(notes, stop.line)
}

const unresolved_tail =
  "が gear の中の file に解けない(? や # の付いた道、拡張子の無い道、在らない file)(第 86 条 指し先ごとの module の import、解けない import は辿れず、指し先ごとの module の範囲を越えていないか見分けられない)── import は gear の中に在る file の道を拡張子まで書き、? と # を付けない(Gleam の module は <道>.mjs)"

/// `?`・`#` の付いた道、拡張子の無い道、在らない file は、どれも第 86 条で止まる(node は `./w.mjs?v=1` を w.mjs と読む)
pub fn unresolvable_relative_imports_stop_test() {
  let dir =
    lone_gear("unresolved", two_modules, [
      #(
        "src/w.mjs",
        "import { DurableObject } from \"cloudflare:workers\";\nexport const get = (x) => x.env.KV.get(\"k\");\n",
      ),
      #(
        "src/l.mjs",
        "import * as a from \"./w.mjs?v=1\";\nimport * as b from \"./w.mjs#a\";\nimport * as c from \"./w\";\nimport * as d from \"./nothere.mjs\";\nexport const get = a.get;\n",
      ),
    ])
  gear.gear_check(dir)
  |> lines
  |> should.equal([
    "[exit 4 宣言の矛盾] g/src/l.mjs:1: import \"./w.mjs?v=1\" " <> unresolved_tail,
    "[exit 4 宣言の矛盾] g/src/l.mjs:2: import \"./w.mjs#a\" " <> unresolved_tail,
    "[exit 4 宣言の矛盾] g/src/l.mjs:3: import \"./w\" " <> unresolved_tail,
    "[exit 4 宣言の矛盾] g/src/l.mjs:4: import \"./nothere.mjs\" " <> unresolved_tail,
  ])
}

/// 指し先に依らない file の import と、Gleam の `@external` の道も同じ。動的な import も字の literal なら見る
pub fn unresolvable_imports_in_shared_files_and_externals_stop_test() {
  let dir =
    lone_gear("unresolved_shared", two_modules, [
      #("src/w.mjs", "export const get = (x) => x.env.KV.get(\"k\");\n"),
      #("src/l.mjs", "export const get = () => null;\n"),
      #(
        "src/helper.mjs",
        "export const load = () => import(\"./w.mjs?fresh\");\n",
      ),
      #(
        "src/shared.gleam",
        "@external(javascript, \"./shared_ffi\", \"read\")\npub fn read() -> Int\n",
      ),
    ])
  let found = lines(gear.gear_check(dir))
  found
  |> should.equal([
    "[exit 4 宣言の矛盾] g/src/helper.mjs:1: import \"./w.mjs?fresh\" "
      <> unresolved_tail,
    "[exit 4 宣言の矛盾] g/src/shared.gleam:1: import \"./shared_ffi\" "
      <> unresolved_tail,
  ])
}

/// 解ける道(gear の中の file、Gleam の module の `.mjs`、gear の build の `gleam.mjs`)と gear の外の道は第 86 条に掛けない
/// (gear の外は第 56 条が見る)
pub fn resolvable_imports_pass_test() {
  let dir =
    lone_gear("resolved", two_modules, [
      #("src/w.mjs", "export const get = (x) => x.env.KV.get(\"k\");\n"),
      #(
        "src/l.mjs",
        "import { Ok } from \"./gleam.mjs\";\nimport { hello } from \"./g.mjs\";\nimport { pick } from \"./lib/pick.mjs\";\nimport * as list from \"../gleam_stdlib/gleam/list.mjs\";\nexport const get = () => pick(hello());\n",
      ),
      #(
        "src/lib/pick.mjs",
        "import { Error } from \"../gleam.mjs\";\nexport const pick = (x) => x;\n",
      ),
    ])
  gear.gear_check(dir) |> lines |> should.equal([])
}

/// 指し先ごとの module が 1 つの gear は辿らない(どの file もその指し先の殻にしか入らない)── G3 の決めのまま
pub fn one_target_module_gear_is_not_traced_test() {
  let dir =
    lone_gear("unresolved_one", "\n[yumemi.targets.workers]\nmodule = \"w\"\n", [
      #(
        "src/w.mjs",
        "import { get } from \"./read.mjs?v=1\";\nexport { get };\n",
      ),
      #("src/read.mjs", "export const get = (x) => x.env.KV.get(\"k\");\n"),
    ])
  gear.gear_check(dir)
  |> lines
  |> list.filter(fn(line) { string.contains(line, "第 86 条") })
  |> should.equal([])
}
