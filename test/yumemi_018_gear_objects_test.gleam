//// 0.18.0 Y1 ── gear の DO を gear の `gleam.toml` の `[yumemi.targets.workers]` に `durable_objects = [{ class, adapter, methods }]`
//// で宣言する(設計は契約 2026-12-02_10 の D0 §1)。
////
//// (1) 宣言 → Workers の殻(`shell.mjs`)に import と export。Lambda の殻と他の生成物には出ない。Lambda だけの app には出ない
//// (2) 第 55 条:項の形と adapter の在処(`yumemi gear check` と app の生成の両方)
//// (3) 第 85 条:gear の間の名の重なり、`YumemiLive`・`AppSystem`・`systems` の入口の class との重なり
////
//// 宣言の無い app の生成物が 0.17.1 と byte で同じことは、便の results(`gen/fixtures` の全 app を基点と今の生成器で
//// 生成し直した木の `diff -r`)。

import gleam/list
import gleam/option
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/gear
import yumemi/gen/model
import yumemi/gen/reader
import yumemi/gen/source
import yumemi/gen/stop.{type Note}

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

// ── 置き場 ───────────────────────────────────────────────────────────────────

const base = "build/y018"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

fn gear_toml(name: String, yumemi: String) -> String {
  "name = \""
  <> name
  <> "\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[yumemi]\ngear = true\n"
  <> yumemi
}

/// gear `g` 1 つ(`build/y018/<case>/g`、lock 無し)。返りは gear の dir。
fn lone_gear(case_: String, yumemi: String, files: List(#(String, String))) {
  let dir = base <> "/" <> case_
  let _ = simplifile.delete(dir)
  put(dir <> "/g/gleam.toml", gear_toml("g", yumemi))
  list.each(files, fn(file) { put(dir <> "/g/" <> file.0, file.1) })
  dir <> "/g"
}

/// app 1 つと gear(`#(名, [yumemi.targets.workers] の中身, Workers の module の字)`)を path の依存で並べる。返りは app の dir。
fn app_with_gears(
  case_: String,
  gears: List(#(String, String, String)),
) -> String {
  let dir = base <> "/" <> case_
  let _ = simplifile.delete(dir)
  put(
    dir <> "/app/gleam.toml",
    "name = \"app\"\nversion = \"0.1.0\"\n\n[dependencies]\n"
      <> string.concat(
      list.map(gears, fn(row) {
        row.0 <> " = { path = \"../" <> row.0 <> "\" }\n"
      }),
    ),
  )
  list.each(gears, fn(row) {
    let #(name, table, js) = row
    put(
      dir <> "/" <> name <> "/gleam.toml",
      gear_toml(name, "\n[yumemi.targets.workers]\nmodule = \"w\"\n" <> table),
    )
    put(dir <> "/" <> name <> "/src/w.mjs", js)
  })
  dir <> "/app"
}

fn texts(notes: List(Note)) -> List(String) {
  list.map(notes, fn(note) { note.text })
}

/// `parts` を全部含む行が 1 つある
fn expect(notes: List(Note), parts: List(String)) -> Nil {
  let found =
    list.any(notes, fn(note) {
      list.all(parts, fn(part) { string.contains(note.text, part) })
    })
  case found {
    True -> Nil
    False -> {
      #(parts, texts(notes)) |> should.equal(#([], []))
      Nil
    }
  }
}

fn clean(notes: List(Note)) -> Nil {
  texts(notes) |> should.equal([])
}

/// gear の条(第 53〜57・85・86 条)の行だけ
fn clause(notes: List(String)) -> List(String) {
  list.filter(notes, fn(line) {
    list.any(
      [
        "(article 53)",
        "(article 54)",
        "(article 55)",
        "(article 56)",
        "(article 57)",
        "(article 85)",
        "(article 86)",
      ],
      fn(number) { string.contains(line, number) },
    )
  })
}

const adapter_js = "export class EgressAdapter {\n  get() { return 1; }\n}\n"

const one_object =
  "durable_objects = [\n  { class = \"EgressDo\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n]\n"

// ── (1) 殻への出し方 ──────────────────────────────────────────────────────────────

const fixture = "gen/fixtures/lambda_target"

/// gear `heaven`(musearch の heaven と同じ形:Workers の module に DO の adapter、Lambda の module は直の取り込み)
fn heaven_files(objects: String) -> List(#(String, String)) {
  [
    #(
      "gleam.toml",
      gear_toml(
        "heaven",
        "\n[yumemi.targets.workers]\nmodule = \"egress_do\"\n"
          <> objects
          <> "\n[yumemi.targets.lambda]\nmodule = \"egress_direct\"\n",
      ),
    ),
    #(
      "src/egress_do.mjs",
      "export class HeavenEgressDoAdapter {\n  async get(request) { return fetch(request); }\n}\n",
    ),
    #(
      "src/egress_direct.mjs",
      "export const direct = (request) => fetch(request);\n",
    ),
  ]
}

const heaven_objects =
  "durable_objects = [\n  { class = \"MusearchHeavenEgressDo\", adapter = \"HeavenEgressDoAdapter\", methods = [\"get\"] },\n]\n"

const heaven_row =
  "  { name = \"heaven\", version = \"0.1.0\", build_tools = [\"gleam\"], requirements = [], source = \"local\", path = \"../pkgs/heaven\" },\n"

const both_targets =
  "pub const targets: List(server.Target) = [\n  server.Workers,\n  server.Lambda(faces: []),\n]\n"

/// lambda_target の写しに gear `heaven` を lock で足し、指し先の宣言を `targets` に替えて生成した (file, notes)
fn generated(
  objects: String,
  targets: String,
) -> #(List(#(String, String)), List(String)) {
  let dir = copy_app(fixture)
  list.each(heaven_files(objects), fn(file) {
    put(dir <> "/../pkgs/heaven/" <> file.0, file.1)
  })
  edit(dir, "manifest.toml", "packages = [\n", "packages = [\n" <> heaven_row)
  |> should.be_true
  case targets == both_targets {
    True -> Nil
    False ->
      edit(dir, "src/server.gleam", both_targets, targets) |> should.be_true
  }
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

/// Workers の殻に gear の adapter の import と class の export が出る(字は 0.17 の app の `durable_objects` と同じ)。
/// import は queue_runtime の import の後、export は YumemiLive の export の後。Lambda の殻と他の生成物には出ない
pub fn gear_objects_go_to_the_workers_shell_only_test() {
  let #(files, notes) = generated(heaven_objects, both_targets)
  clause(notes) |> should.equal([])
  let workers = text_of(files, "src/gen/shell.mjs")
  string.contains(
    workers,
    "import { sweep,consume } from './queue_runtime.mjs';\nimport { HeavenEgressDoAdapter } from '../../heaven/egress_do.mjs';\n",
  )
  |> should.be_true
  string.contains(
    workers,
    "export const MusearchHeavenEgressDo=durableObject(HeavenEgressDoAdapter,['get']);\n",
  )
  |> should.be_true
  let assert Ok(#(_, after_live)) =
    string.split_once(workers, "export { YumemiLive } from '")
  string.contains(after_live, "export const MusearchHeavenEgressDo=")
  |> should.be_true
  // adapter の import が Workers の module を引くので、指し先ごとの module の import は足さない
  string.contains(workers, "import '../../heaven/egress_do.mjs';")
  |> should.be_false
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(lambda, "import '../../heaven/egress_direct.mjs';\n")
  |> should.be_true
  list.each(files, fn(file) {
    case file.0 == "src/gen/shell.mjs" {
      True -> Nil
      False -> {
        #(file.0, string.contains(file.1, "MusearchHeavenEgressDo"))
        |> should.equal(#(file.0, False))
        #(file.0, string.contains(file.1, "HeavenEgressDoAdapter"))
        |> should.equal(#(file.0, False))
      }
    }
  })
}

/// 指し先を書かない app(Workers と読む)も同じ export を出す
pub fn workers_app_exports_gear_objects_test() {
  let #(files, notes) = generated(heaven_objects, "")
  clause(notes) |> should.equal([])
  text_of(files, "src/gen/shell.mjs")
  |> string.contains(
    "export const MusearchHeavenEgressDo=durableObject(HeavenEgressDoAdapter,['get']);\n",
  )
  |> should.be_true
}

/// Lambda だけの app は gear の DO を出さない(殻は Lambda だけ)
pub fn lambda_only_app_has_no_gear_objects_test() {
  let #(files, notes) =
    generated(
      heaven_objects,
      "pub const targets: List(server.Target) = [\n  server.Lambda(faces: []),\n]\n",
    )
  clause(notes) |> should.equal([])
  list.each(files, fn(file) {
    #(file.0, string.contains(file.1, "MusearchHeavenEgressDo"))
    |> should.equal(#(file.0, False))
    #(file.0, string.contains(file.1, "HeavenEgressDoAdapter"))
    |> should.equal(#(file.0, False))
  })
}

/// 並びは gear の名の順、gear の中は宣言の順。同じ adapter を 2 つの class が使うと import は 1 行
pub fn gear_objects_follow_gear_name_then_declaration_order_test() {
  let dir =
    app_with_gears("order", [
      #(
        "zz",
        "durable_objects = [\n  { class = \"ZSecond\", adapter = \"ZAdapter\", methods = [\"b\"] },\n  { class = \"AFirst\", adapter = \"ZAdapter\", methods = [\"a\", \"c\"] },\n]\n",
        "export class ZAdapter { a() {} b() {} c() {} }\n",
      ),
      #("aa", one_object, adapter_js),
    ])
  let app = notes_app()
  gear.notes(app, dir) |> clean
  gear.objects(app, dir)
  |> list.map(fn(object) {
    #(object.gear, object.module, object.class, object.adapter, object.methods)
  })
  |> should.equal([
    #("aa", "w", "EgressDo", "EgressAdapter", ["get"]),
    #("zz", "w", "ZSecond", "ZAdapter", ["b"]),
    #("zz", "w", "AFirst", "ZAdapter", ["a", "c"]),
  ])
}

// ── (2) 第 55 条 ────────────────────────────────────────────────────────────────

/// gear check で `[yumemi.targets.workers]` の中身 `table` と Workers の module の字 `js` を当てた行
fn checked(case_: String, table: String, js: String) -> List(Note) {
  lone_gear(case_, "\n[yumemi.targets.workers]\nmodule = \"w\"\n" <> table, [
    #("src/w.mjs", js),
  ])
  |> gear.gear_check
}

pub fn article_55_passes_a_well_formed_declaration_test() {
  checked("a55_ok", one_object, adapter_js) |> clean
  // 名指しの export の 3 つの形(class・const・{ … as … })
  checked(
    "a55_ok_forms",
    "durable_objects = [\n  { class = \"A\", adapter = \"AA\", methods = [\"x\"] },\n  { class = \"B\", adapter = \"BB\", methods = [\"x\"] },\n  { class = \"C\", adapter = \"CC\", methods = [\"x\"] },\n]\n",
    "class Impl {}\nexport const AA = Impl;\nexport class BB {}\nexport { Impl as CC };\n",
  )
  |> clean
}

pub fn article_55_stops_durable_objects_outside_the_workers_table_test() {
  let lambda =
    lone_gear(
      "a55_lambda",
      "\n[yumemi.targets.lambda]\nmodule = \"l\"\n" <> one_object,
      [#("src/l.mjs", adapter_js)],
    )
    |> gear.gear_check
  expect(lambda, [
    "g/gleam.toml: durable_objects cannot be written in [yumemi.targets.lambda]",
    "only the Workers shell exports Durable Objects", "(article 55)",
  ])
  stop.worst(lambda) |> should.equal(4)
  let top =
    lone_gear(
      "a55_top",
      one_object <> "\n[yumemi.targets.workers]\nmodule = \"w\"\n",
      [#("src/w.mjs", adapter_js)],
    )
    |> gear.gear_check
  expect(top, [
    "g/gleam.toml: durable_objects cannot be written in [yumemi]",
    "(article 55)",
  ])
  let array_table =
    lone_gear(
      "a55_array_table",
      "\n[yumemi.targets.workers]\nmodule = \"w\"\n\n[[yumemi.targets.workers.durable_objects]]\nclass = \"EgressDo\"\nadapter = \"EgressAdapter\"\nmethods = [\"get\"]\n",
      [#("src/w.mjs", adapter_js)],
    )
    |> gear.gear_check
  expect(array_table, [
    "[[yumemi.targets.workers.durable_objects]] is a heading that cannot be read",
    "as an array of inline tables",
    "(article 55)",
  ])
  checked("a55_not_array", "durable_objects = \"EgressDo\"\n", adapter_js)
  |> expect([
    "durable_objects in [yumemi.targets.workers] is not an array",
    "(article 55)",
  ])
}

pub fn article_55_stops_wrong_keys_test() {
  let notes =
    checked(
      "a55_keys",
      "durable_objects = [\n  { class = \"EgressDo\", adapter = \"EgressAdapter\", methods = [\"get\"], binding = \"EGRESS\" },\n  { class = \"Other\", methods = [\"get\"] },\n  \"Third\",\n]\n",
      adapter_js,
    )
  expect(notes, [
    "g/gleam.toml: item 1 of [yumemi.targets.workers] durable_objects has an unknown key binding",
    "(article 55)", "durable_objects = [{ class = ",
  ])
  expect(notes, [
    "item 2 of [yumemi.targets.workers] durable_objects has no adapter",
    "(article 55)",
  ])
  expect(notes, [
    "item 3 of [yumemi.targets.workers] durable_objects is not an inline table",
    "(article 55)",
  ])
  stop.worst(notes) |> should.equal(4)
}

pub fn article_55_stops_names_that_are_not_identifiers_test() {
  let notes =
    checked(
      "a55_names",
      "durable_objects = [\n  { class = \"9Do\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n  { class = \"Ok\", adapter = \"class\", methods = [\"get\"] },\n  { class = \"Ok2\", adapter = \"EgressAdapter\", methods = [\"get-x\"] },\n  { class = \"Ok3\", adapter = \"EgressAdapter\", methods = \"get\" },\n]\n",
      adapter_js,
    )
  expect(notes, [
    "the class \"9Do\" of item 1 of [yumemi.targets.workers] durable_objects is not a JS identifier",
    "(article 55)",
  ])
  expect(notes, [
    "the adapter \"class\" of item 2 of [yumemi.targets.workers] durable_objects is not a JS identifier",
    "(article 55)",
  ])
  expect(notes, [
    "\"get-x\" in the methods of item 3 of [yumemi.targets.workers] durable_objects is not a JS identifier",
    "(article 55)",
  ])
  expect(notes, [
    "the methods of item 4 of [yumemi.targets.workers] durable_objects are not a list of strings",
    "(article 55)",
  ])
}

pub fn article_55_stops_names_that_do_not_start_with_a_capital_test() {
  let notes =
    checked(
      "a55_lower",
      "durable_objects = [\n  { class = \"egressDo\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n  { class = \"Ok\", adapter = \"database\", methods = [\"get\"] },\n  { class = \"_Ok2\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n]\n",
      adapter_js,
    )
  expect(notes, [
    "the class \"egressDo\" of item 1 of [yumemi.targets.workers] durable_objects does not start with an upper-case letter",
    "(article 55)",
  ])
  expect(notes, [
    "the adapter \"database\" of item 2 of [yumemi.targets.workers] durable_objects does not start with an upper-case letter",
    "(article 55)",
  ])
  expect(notes, [
    "the class \"_Ok2\" of item 3 of [yumemi.targets.workers] durable_objects does not start with an upper-case letter",
    "(article 55)",
  ])
  stop.worst(notes) |> should.equal(4)
}

pub fn article_55_stops_empty_constructor_and_repeated_methods_test() {
  let notes =
    checked(
      "a55_methods",
      "durable_objects = [\n  { class = \"A\", adapter = \"EgressAdapter\", methods = [] },\n  { class = \"B\", adapter = \"EgressAdapter\", methods = [\"get\", \"constructor\"] },\n  { class = \"C\", adapter = \"EgressAdapter\", methods = [\"get\", \"get\"] },\n]\n",
      adapter_js,
    )
  expect(notes, [
    "the methods of item 1 of [yumemi.targets.workers] durable_objects are empty",
    "(article 55)",
  ])
  expect(notes, [
    "the methods of item 2 of [yumemi.targets.workers] durable_objects include constructor",
    "(article 55)",
  ])
  expect(notes, [
    "the methods of item 3 of [yumemi.targets.workers] durable_objects list \"get\" twice",
    "(article 55)",
  ])
}

pub fn article_55_stops_repeated_names_in_one_gear_test() {
  checked(
    "a55_twice",
    "durable_objects = [\n  { class = \"EgressDo\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n  { class = \"EgressDo\", adapter = \"EgressAdapter\", methods = [\"put\"] },\n]\n",
    adapter_js,
  )
  |> expect([
    "[yumemi.targets.workers] durable_objects lists the class \"EgressDo\" twice",
    "(article 55)",
  ])
  checked(
    "a55_crossed",
    "durable_objects = [\n  { class = \"EgressDo\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n  { class = \"EgressAdapter\", adapter = \"Other\", methods = [\"get\"] },\n]\n",
    adapter_js <> "export class Other {}\n",
  )
  |> expect([
    "durable_objects has \"EgressAdapter\" as both a class and an adapter",
    "(article 55)",
  ])
}

/// adapter は Workers の module が名指しで export する。`export *`・注釈の中の export・別の名の export は数えない
pub fn article_55_stops_an_adapter_the_module_does_not_export_test() {
  let missing = fn(case_, js) {
    checked(case_, one_object, js)
    |> expect([
      "g/gleam.toml: [yumemi.targets.workers] durable_objects: g/src/w.mjs does not export the adapter \"EgressAdapter\" of the class \"EgressDo\" by name",
      "(article 55)", "export * is not followed",
    ])
  }
  missing("a55_absent", "export class Other {}\n")
  missing("a55_star", "export * from \"./impl.mjs\";\n")
  missing(
    "a55_comment",
    "// export class EgressAdapter {}\nclass EgressAdapter {}\n",
  )
  missing(
    "a55_renamed",
    "class EgressAdapter {}\nexport { EgressAdapter as Other };\n",
  )
}

/// app の生成でも同じ第 55 条が出る(gear check と同じ行)
pub fn article_55_also_stops_the_app_generation_test() {
  let dir =
    app_with_gears("a55_app", [
      #(
        "g",
        "durable_objects = [\n  { class = \"EgressDo\", adapter = \"EgressAdapter\", methods = [] },\n]\n",
        adapter_js,
      ),
    ])
  let notes = gear.check(dir, ["workers"])
  expect(notes, [
    "g/gleam.toml: the methods of item 1 of [yumemi.targets.workers] durable_objects are empty",
    "(article 55)",
  ])
  // 誤りのある gear の DO は殻へ出さない
  gear.objects(notes_app(), dir) |> should.equal([])
}

// ── (3) 第 85 条 ────────────────────────────────────────────────────────────────

/// notes の fixture(指し先を書かない ── Workers と読む)の app
fn notes_app() -> model.App {
  let assert Ok(units) = source.load("gen/fixtures/notes")
  let assert Ok(app) = reader.read(units)
  app
}

pub fn article_85_stops_a_class_shared_by_two_gears_test() {
  let dir =
    app_with_gears("a85_shared", [
      #("a", one_object, adapter_js),
      #(
        "b",
        "durable_objects = [\n  { class = \"EgressDo\", adapter = \"OtherAdapter\", methods = [\"get\"] },\n]\n",
        "export class OtherAdapter {}\n",
      ),
    ])
  let notes = gear.notes(notes_app(), dir)
  expect(notes, [
    "gears a, b: the durable_objects class \"EgressDo\" appears in more than one gear",
    "(article 85)",
  ])
  stop.worst(notes) |> should.equal(4)
}

pub fn article_85_stops_an_adapter_from_two_modules_and_crossed_names_test() {
  let dir =
    app_with_gears("a85_adapter", [
      #("a", one_object, adapter_js),
      #(
        "b",
        "durable_objects = [\n  { class = \"BDo\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n  { class = \"EgressAdapter2\", adapter = \"Second\", methods = [\"get\"] },\n]\n",
        adapter_js <> "export class Second {}\n",
      ),
      #(
        "c",
        "durable_objects = [\n  { class = \"Second\", adapter = \"CAdapter\", methods = [\"get\"] },\n]\n",
        "export class CAdapter {}\n",
      ),
    ])
  let notes = gear.notes(notes_app(), dir)
  expect(notes, [
    "the durable_objects adapter \"EgressAdapter\" comes from different modules: a/w, b/w",
    "(article 85)",
  ])
  expect(notes, [
    "c/gleam.toml: [yumemi.targets.workers] durable_objects: the class \"Second\" has the name of an adapter of gear b",
    "(article 85)",
  ])
}

pub fn article_85_stops_names_of_the_shell_entrypoints_test() {
  let dir =
    app_with_gears("a85_reserved", [
      #(
        "g",
        "durable_objects = [\n  { class = \"YumemiLive\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n  { class = \"AppSystem\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n  { class = \"CrmRead\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n]\n",
        adapter_js,
      ),
    ])
  let app = notes_app()
  let app =
    model.App(
      ..app,
      server: model.Server(..app.server, systems: [
        model.System(name: "crm_read", methods: []),
      ]),
    )
  let notes = gear.notes(app, dir)
  expect(notes, [
    "g/gleam.toml: [yumemi.targets.workers] durable_objects: the class \"YumemiLive\" collides with the signal's YumemiLive (0.14)",
    "(article 85)",
  ])
  expect(notes, [
    "durable_objects: the class \"AppSystem\" collides with the shell's AppSystem (the entry of calls between apps)",
    "(article 85)",
  ])
  expect(notes, [
    "durable_objects: the class \"CrmRead\" collides with the entry class of crm_read in systems",
    "(article 85)",
  ])
  // adapter の名も殻の名と重ねられない
  let adapter_dir =
    app_with_gears("a85_reserved_adapter", [
      #(
        "g",
        "durable_objects = [\n  { class = \"EgressDo\", adapter = \"YumemiLive\", methods = [\"get\"] },\n]\n",
        "export class YumemiLive {}\n",
      ),
    ])
  gear.notes(notes_app(), adapter_dir)
  |> expect([
    "durable_objects: the adapter \"YumemiLive\" collides with the signal's YumemiLive (0.14)",
    "(article 85)",
  ])
}

/// Lambda だけの app は殻が DO を出さないので、名の重なりも見ない
pub fn article_85_does_not_apply_to_a_lambda_only_app_test() {
  let dir =
    app_with_gears("a85_lambda_only", [
      #(
        "g",
        "durable_objects = [\n  { class = \"YumemiLive\", adapter = \"EgressAdapter\", methods = [\"get\"] },\n]\n",
        adapter_js,
      ),
    ])
  let app = notes_app()
  let app =
    model.App(
      ..app,
      server: model.Server(..app.server, targets: option_lambda()),
    )
  gear.objects(app, dir) |> should.equal([])
  gear.notes(app, dir)
  |> texts
  |> list.filter(fn(line) { string.contains(line, "(article 85)") })
  |> should.equal([])
}

fn option_lambda() {
  let assert Ok(units) = source.load("gen/fixtures/lambda_target")
  let assert Ok(app) = reader.read(units)
  let assert option.Some(targets) = app.server.targets
  option.Some(
    list.filter(targets, fn(target) {
      case target {
        model.LambdaTarget(..) -> True
        _ -> False
      }
    }),
  )
}
