//// 0.17.0 ── 生成器が Service と Entity を中身で見分け、ドメインを先に置く並び(`article.gleam` + `article/publish.gleam`)を
//// 受ける(`yumemi/gen/layout`)。旧い並びは写しも戻しも空で、生成物は 0.16.0 と byte で同じ(既存の test の期待は 1 行も
//// 替えていない)。新しい並びの生成物が旧い並びと import の道と hash の他で同じこと・build と JS の import が通ることは
//// `yumemi_017_layout_check.mjs`。止めは第 87〜90 条(exit 4)。

import glance
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/types.{File}
import yumemi/gen/layout
import yumemi/gen/source
import yumemi/gen/stop

@external(javascript, "./yumemi_017_layout_test_ffi.mjs", "layout_check")
fn layout_check() -> String

fn lines_with(prefix: String) -> List(String) {
  layout_check()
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

// ── yumemi_017_layout_check.mjs ─────────────────────────────────────────────

/// article と article_domain の生成物が、本当の道を鍵へ戻して hash を伏せると byte で同じ
pub fn new_layout_generates_the_same_files_but_the_paths_test() {
  all_ok(lines_with("same: "), 5)
}

/// article_domain の生成物に旧い道(`import entity/`・`'../service/`)が残らず、本当の道を指す
pub fn new_layout_writes_the_real_paths_test() {
  all_ok(lines_with("paths: "), 5)
}

/// Service どうしの読み(`import article/read`)が旧い並びの `import service/article_read` と同じ readAliases になる
pub fn service_to_service_reads_follow_the_import_test() {
  all_ok(lines_with("reads: "), 2)
}

/// typed_read を新しい並びへ移した写しが生成・`gleam build`・node の import を通る
pub fn new_layout_builds_and_imports_test() {
  all_ok(lines_with("typed: "), 8)
}

// ── classify:旧い並びは何も替えない ─────────────────────────────────────────

/// `gen/fixtures` の全部(旧い並び)で `moved` は空、units は入れたものと同じ
pub fn old_layout_fixtures_are_left_as_they_are_test() {
  let assert Ok(names) = simplifile.read_directory("gen/fixtures")
  let checked =
    names
    |> list.filter(fn(name) { name != "article_domain" })
    |> list.sort(string.compare)
    |> list.filter_map(fn(name) {
      case source.load("gen/fixtures/" <> name) {
        Ok([_, ..] as units) -> {
          let assert Ok(#(after, placed)) = layout.classify(units)
          #(name, placed.moved, after == units)
          |> should.equal(#(name, [], True))
          Ok(name)
        }
        _ -> Error(Nil)
      }
    })
  { list.length(checked) > 30 } |> should.be_true
}

/// article_domain は 12 本を鍵へ写し、写した unit の道は鍵、import も鍵(Service の `article/read` は別名 `read` を保つ)
pub fn new_layout_is_moved_to_the_keys_test() {
  let assert Ok(#(units, placed)) = layout.load("gen/fixtures/article_domain")
  list.length(placed.moved) |> should.equal(12)
  list.key_find(placed.moved, "service/article_publish")
  |> should.equal(Ok("article/publish"))
  list.key_find(placed.moved, "entity/article") |> should.equal(Ok("article"))
  list.key_find(placed.moved, "service/widget_list")
  |> should.equal(Ok("widget/list"))
  let paths = list.map(units, fn(unit) { unit.path })
  list.contains(paths, "service/article_publish") |> should.be_true
  list.contains(paths, "article/publish") |> should.be_false
  // 直下の helper `widget` は helper のまま(collection の持ち主)
  list.contains(paths, "widget") |> should.be_true
  let assert Ok(publish) =
    list.find(units, fn(unit) { unit.path == "service/article_publish" })
  list.map(publish.module.imports, fn(item) { item.definition.module })
  |> list.contains("entity/article")
  |> should.be_true
  // Service の import は最後の節が鍵と違うので、別名で修飾の名を保つ
  layout.key_import(
    glance.Import(
      location: glance.Span(0, 0),
      module: "article/read",
      alias: None,
      unqualified_types: [],
      unqualified_values: [],
    ),
    placed.moved,
  )
  |> should.equal(
    glance.Import(
      location: glance.Span(0, 0),
      module: "service/article_read",
      alias: Some(glance.Named("read")),
      unqualified_types: [],
      unqualified_values: [],
    ),
  )
  layout.key_import_text("article.{type Article}", placed.moved)
  |> should.equal("entity/article.{type Article}")
  layout.key_import_text("article/read", placed.moved)
  |> should.equal("service/article_read as read")
  layout.key_import_text("article/read as r", placed.moved)
  |> should.equal("service/article_read as r")
  layout.key_import_text("gleam/option.{type Option}", placed.moved)
  |> should.equal("gleam/option.{type Option}")
}

// ── relocate ────────────────────────────────────────────────────────────────

/// 出口の写しの表(design §4)。字の形を限って替え、似た名(`article_x`)と鍵でない字は替えない
pub fn relocate_rewrites_only_the_paths_test() {
  let placed =
    layout.Layout(moved: [
      #("entity/article", "article"),
      #("service/article_publish", "article/publish"),
    ])
  let gleam =
    "//// GENERATED from src/service/article_publish.gleam [sha256:0] — do not edit\n\nimport entity/article\nimport entity/article.{type Article}\nimport entity/article as entity_article\nimport entity/article_x\nimport service/article_publish\nimport service/article_publish.{run} as p\n// import entity/article\n"
  let mjs =
    "import * as a from '../service/article_publish.mjs';\nimport * as b from \"../../entity/article.mjs\";\nimport * as c from './service/article_publish.mjs';\nimport * as d from '../service/article_publish_x.mjs';\nconst modules={'entity/article':1};\n"
  let files =
    layout.relocate(
      [File("src/gen/x.gleam", gleam), File("src/gen/x.mjs", mjs)],
      placed,
    )
  files
  |> should.equal([
    File(
      "src/gen/x.gleam",
      "//// GENERATED from src/article/publish.gleam [sha256:0] — do not edit\n\nimport article\nimport article.{type Article}\nimport article as entity_article\nimport entity/article_x\nimport article/publish as article_publish\nimport article/publish.{run} as p\n// import entity/article\n",
    ),
    File(
      "src/gen/x.mjs",
      "import * as a from '../article/publish.mjs';\nimport * as b from \"../../article.mjs\";\nimport * as c from './service/article_publish.mjs';\nimport * as d from '../service/article_publish_x.mjs';\nconst modules={'entity/article':1};\n",
    ),
  ])
  layout.leftovers(files, placed) |> should.equal([])
  // 表の外の形で旧い道が残れば生成器の不足(exit 1)
  let assert [note] =
    layout.leftovers(
      [File("src/gen/y.mjs", "import x from '../../../entity/article.mjs';")],
      placed,
    )
  note.class |> should.equal(stop.NotImplemented)
  string.contains(note.text, "src/gen/y.mjs") |> should.be_true
  // 旧い並びだけ(moved が空)なら何もしない
  layout.relocate([File("src/gen/x.gleam", gleam)], layout.Layout([]))
  |> should.equal([File("src/gen/x.gleam", gleam)])
}

// ── 止め(第 87〜90 条) ───────────────────────────────────────────────────

const root = "build/017-layout-stops"

const service_mark =
  "pub type Args {\n  Args\n}\n\npub const service: Service(Args, Nil, Nil) = Service(allow: [], logic: logic)\n"

const entity_mark =
  "pub type Blog {\n  Blog(id: Int)\n}\n\npub fn key(it: Blog) -> Int {\n  it.id\n}\n"

/// `files`(src からの道, 字)だけの app を組んで生成した返り(止まれば Error の 1 行)
fn stopped(
  name: String,
  files: List(#(String, String)),
) -> Result(Nil, String) {
  let dir = root <> "/" <> name
  let _ = simplifile.delete(dir)
  list.each(files, fn(file) {
    let full = dir <> "/src/" <> file.0
    let parent =
      string.split(full, "/") |> list.reverse |> list.drop(1) |> list.reverse
    let assert Ok(_) = simplifile.create_directory_all(string.join(parent, "/"))
    let assert Ok(_) = simplifile.write(full, file.1)
  })
  case yumemi_gen.generate(dir) {
    Error(note) -> {
      stop.code(note.class) |> should.equal(4)
      Error(note.text)
    }
    Ok(_) -> Ok(Nil)
  }
}

fn says(result: Result(Nil, String), words: List(String)) {
  let assert Error(text) = result
  list.filter(words, fn(word) { !string.contains(text, word) })
  |> should.equal([])
}

/// 第 87 条:予約の道(types)に Entity の印、1 つの module に両方の印
pub fn both_marks_or_a_reserved_path_stop_test() {
  stopped("87_reserved", [#("types.gleam", entity_mark)])
  |> says([
    "src/types.gleam",
    "(article 87)",
    "on a reserved path",
    "an Entity mark",
  ])
  stopped("87_both", [#("blog.gleam", service_mark <> "\n" <> entity_mark)])
  |> says(["src/blog.gleam", "(article 87)", "a Service mark", "an Entity mark"])
}

/// 第 88 条:`entity/` の外で入れ子の道に Entity の印
pub fn a_nested_entity_stops_test() {
  stopped("88", [#("store/blog.gleam", entity_mark)])
  |> says([
    "src/store/blog.gleam",
    "(article 88)",
    "directly under src or in src/entity/",
  ])
}

/// 第 89 条:2 つの道が同じ Service の名・同じ Entity の名
pub fn two_paths_of_one_name_stop_test() {
  stopped("89_service", [
    #("article_publish.gleam", service_mark),
    #("article/publish.gleam", service_mark),
  ])
  |> says([
    "(article 89)",
    "article_publish",
    "src/article_publish.gleam",
    "src/article/publish.gleam",
  ])
  stopped("89_old_and_new", [
    #("service/article_publish.gleam", service_mark),
    #("article/publish.gleam", service_mark),
  ])
  |> says([
    "(article 89)",
    "src/service/article_publish.gleam",
    "src/article/publish.gleam",
  ])
  stopped("89_entity", [
    #("entity/blog.gleam", entity_mark),
    #("blog.gleam", entity_mark),
  ])
  |> says([
    "(article 89)",
    "Entity name blog",
    "src/entity/blog.gleam",
    "src/blog.gleam",
  ])
}

/// 第 90 条:ER の外の module(collection)が入れ子の道
pub fn a_nested_collection_stops_test() {
  stopped("90", [
    #("article/picture.gleam", "pub const collection: String = \"pictures\"\n"),
  ])
  |> says([
    "src/article/picture.gleam",
    "(article 90)",
    "collection",
    "directly under src",
  ])
}

/// 止めは当たった全部を 1 つの Note に並べる
pub fn every_stop_is_listed_at_once_test() {
  let assert Error(text) =
    stopped("all", [
      #("types.gleam", entity_mark),
      #("store/blog.gleam", entity_mark),
      #("article/picture.gleam", "pub const collection: String = \"p\"\n"),
    ])
  list.length(string.split(text, "\n")) |> should.equal(3)
}

/// 型の名でなく String の `service`、自分の型でない引数の `key` は helper のまま(止めず、鍵へも写さない)
pub fn helpers_with_like_names_are_not_marks_test() {
  let helper =
    "pub const service: String = \"x\"\n\npub fn key(x: Int) -> Int {\n  x\n}\n\nfn path_key(it: Util) -> Int {\n  0\n}\n\npub type Util {\n  Util\n}\n"
  let dir = root <> "/helper"
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(dir <> "/src/article")
  let assert Ok(_) = simplifile.write(dir <> "/src/article/util.gleam", helper)
  let assert Ok(#(units, placed)) = layout.load(dir)
  placed.moved |> should.equal([])
  list.map(units, fn(unit) { #(unit.path, layout.kind(unit)) })
  |> should.equal([#("article/util", layout.Other)])
  // 止めは layout から出ない(types.gleam が無いので reader の不足で止まる)
  let assert Error(note) = yumemi_gen.generate(dir)
  stop.code(note.class) |> should.equal(3)
}

// ── 印の取りこぼしの警告と、止めの文言の本当の道 ─────────────────────────────

/// fixture を `build/017-layout-stops/<名>` へ写し、`edit` で src を替えて生成した返り
fn generate_copy(
  fixture: String,
  name: String,
  edit: fn(String) -> Nil,
) -> Result(#(List(types.File), List(stop.Note)), stop.Note) {
  let dir = root <> "/" <> name
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(root)
  let assert Ok(_) = simplifile.copy_directory("gen/fixtures/" <> fixture, dir)
  edit(dir <> "/src")
  yumemi_gen.generate(dir)
}

fn write(path: String, text: String) -> Nil {
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

fn drop_effect(path: String) -> Nil {
  let assert Ok(text) = simplifile.read(path)
  write(
    path,
    string.replace(text, "pub const effect: Effect = Write\n", "")
      |> string.replace("import yumemi/effect.{type Effect, Write}\n", ""),
  )
}

/// P1-2:`service/`・`entity/` の外で `pub const effect` を持つのに Service の印が無い module(注釈が型の別名・注釈が無い)は
/// exit 0 の警告で本当の道を名指す。印のある Service・旧い並びの Service・effect の無い helper には出ず、旧い並びの app の
/// 生成物は警告の他は替わらない
pub fn an_effect_without_the_mark_is_named_test() {
  let assert Ok(#(base_files, base_notes)) =
    generate_copy("article", "unmarked", fn(_) { Nil })
  let alias =
    "import yumemi/effect.{type Effect, Write}\nimport yumemi/service.{type Service, Service}\n\npub type Args {\n  Args\n}\n\ntype S =\n  Service(Args, Nil, Nil)\n\npub const effect: Effect = Write\n\npub const service: S = Service(allow: [], logic: logic)\n"
  let bare =
    "import yumemi/effect.{type Effect, Write}\n\npub const effect: Effect = Write\n"
  let helper = "pub const service: String = \"x\"\n"
  let assert Ok(#(files, notes)) =
    generate_copy("article", "unmarked", fn(src) {
      let assert Ok(_) = simplifile.create_directory_all(src <> "/article")
      write(src <> "/article/aliased.gleam", alias)
      write(src <> "/bare.gleam", bare)
      write(src <> "/article/helper.gleam", helper)
    })
  let warned =
    list.filter(notes, fn(note) {
      string.contains(note.text, "no Service mark")
    })
  list.map(warned, fn(note) {
    #(
      note.class,
      list.filter(
        ["pub const effect", "pub const service: Service(…)"],
        fn(word) { !string.contains(note.text, word) },
      ),
      string.split(note.text, ".gleam:") |> list.first,
    )
  })
  |> should.equal([
    #(stop.Warning, [], Ok("src/article/aliased")),
    #(stop.Warning, [], Ok("src/bare")),
  ])
  stop.worst(notes) |> should.equal(0)
  // 警告を除けば notes は元のまま。`_diagnostics.txt` の他の生成物は、src の hash(足した module の分だけ替わる)を伏せると
  // byte で同じ
  list.filter(notes, fn(note) { !list.contains(warned, note) })
  |> should.equal(base_notes)
  let masked = fn(files: List(types.File)) {
    list.filter_map(files, fn(file) {
      case file.path == "_diagnostics.txt" {
        True -> Error(Nil)
        False -> Ok(#(file.path, mask_hashes(file.text)))
      }
    })
  }
  masked(files) |> should.equal(masked(base_files))
  // 旧い並びの元の app には 1 行も出ない
  list.filter(base_notes, fn(note) {
    string.contains(note.text, "no Service mark")
  })
  |> should.equal([])
}

/// P1-3:移した Service の止めは本当の道(`article/publish`)で出る。旧い並び(`moved == []`)は字が替わらない。
/// 鍵の前後が道の字に続く所は替えない
pub fn a_moved_module_is_named_by_its_real_path_test() {
  let assert Error(new) =
    generate_copy("article_domain", "relocated_new", fn(src) {
      drop_effect(src <> "/article/publish.gleam")
    })
  new.text |> should.equal("article/publish: no Service.effect")
  let assert Error(old) =
    generate_copy("article", "relocated_old", fn(src) {
      drop_effect(src <> "/service/article_publish.gleam")
    })
  old.text |> should.equal("service/article_publish: no Service.effect")
  let moved = [
    #("service/article_publish", "article/publish"),
    #("entity/article", "article"),
  ]
  let text =
    "src/service/article_publish.gleam・service/article_publisher・my_entity/article・entity/article/x・entity/article: 鍵"
  layout.relocate_note(stop.Note(class: stop.Missing, text: text), moved).text
  |> should.equal(
    "src/article/publish.gleam・service/article_publisher・my_entity/article・entity/article/x・article: 鍵",
  )
  layout.relocate_notes(
    [stop.Note(class: stop.Missing, text: text)],
    layout.Layout(moved: []),
  )
  |> should.equal([stop.Note(class: stop.Missing, text: text)])
}

fn mask_hashes(text: String) -> String {
  case string.split(text, "sha256:") {
    [first, ..pieces] ->
      first
      <> string.concat(
        list.map(pieces, fn(piece) { "sha256:#" <> drop_hex(piece) }),
      )
    [] -> text
  }
}

fn drop_hex(text: String) -> String {
  case string.first(text) {
    Ok(char) ->
      case string.contains("0123456789abcdef", char) {
        True -> drop_hex(string.drop_start(text, 1))
        False -> text
      }
    Error(_) -> text
  }
}
