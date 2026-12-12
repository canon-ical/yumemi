//// 0.16.0 K1a ── kit の条文(第 46〜52 条 = K1〜K7)と、kit に当てる ★ の記述面の条文(第 1〜8・23〜25 条)。
//// `build/k1a/<case>/` に面(gleam.toml・手書きの manifest.toml・build/packages)と kit を置き、`kit.face_notes` ほかを当てる
//// (Hex を叩かない)。条ごとに止まる形と通る形を 1 本ずつ。lock の読みの 6 つの形・`--kit` の入口・束ねの metafile は
//// `yumemi_016_k1a_check.mjs`。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen/emit/front as front_emit
import yumemi/gen/face
import yumemi/gen/kit
import yumemi/gen/kit/guide
import yumemi/gen/kit/lock
import yumemi/gen/source
import yumemi/gen/stop.{type Note, Note}

const base = "build/k1a"

fn root() -> String {
  let assert Ok(cwd) = simplifile.current_directory()
  cwd
}

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

fn hex_row(name: String, requirements: List(String)) -> String {
  "  { name = \""
  <> name
  <> "\", version = \"1.0.0\", build_tools = [\"gleam\"], requirements = ["
  <> string.join(list.map(requirements, fn(r) { "\"" <> r <> "\"" }), ", ")
  <> "], otp_app = \""
  <> name
  <> "\", source = \"hex\", outer_checksum = \"AA\" },"
}

fn kit_row(name: String, requirements: List(String)) -> String {
  "  { name = \""
  <> name
  <> "\", version = \"0.1.0\", build_tools = [\"gleam\"], requirements = ["
  <> string.join(list.map(requirements, fn(r) { "\"" <> r <> "\"" }), ", ")
  <> "], source = \"local\", path = \"../kits/"
  <> name
  <> "\" },"
}

/// `build/k1a/<case>/face` の面。`deps` は `[dependencies]` に足す行、`rows` は lock に足す行、`files` は case の dir からの file。
fn face_at(
  case_: String,
  deps: String,
  rows: List(String),
  files: List(#(String, String)),
) -> face.Package {
  let dir = base <> "/" <> case_
  let _ = simplifile.delete(dir)
  put(
    dir <> "/face/gleam.toml",
    "name = \"face_x\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\nyumemi = { path = \""
      <> root()
      <> "\" }\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\n"
      <> deps,
  )
  put(
    dir <> "/face/manifest.toml",
    "packages = [\n"
      <> hex_row("gleam_stdlib", [])
      <> "\n"
      <> hex_row("sketch", ["gleam_stdlib"])
      <> "\n  { name = \"yumemi\", version = \"0.15.0\", build_tools = [\"gleam\"], requirements = [\"gleam_stdlib\", \"sketch\"], source = \"local\", path = \""
      <> root()
      <> "\" },\n"
      <> string.join(rows, "\n")
      <> "\n]\n",
  )
  list.each(files, fn(file) { put(dir <> "/" <> file.0, file.1) })
  let path = dir <> "/face"
  let assert Ok(units) = source.load(path)
  face.Package(
    name: "face_x",
    path: path,
    pages: face.UndeclaredPages,
    units: units,
  )
}

/// kit の `gleam.toml`(`[yumemi] kit = true`)。
fn kit_toml(name: String, deps: String) -> #(String, String) {
  #(
    "kits/" <> name <> "/gleam.toml",
    "name = \""
      <> name
      <> "\"\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\n"
      <> case string.contains(deps, "yumemi =") {
      True -> ""
      False -> "yumemi = { path = \"" <> root() <> "\" }\n"
    }
      <> deps
      <> "\n[yumemi]\nkit = true\n",
  )
}

const clean_kit =
  "import yumemi/front/el
import yumemi/front/html

pub fn badge(label: String) -> el.Element {
  html.span_([], [el.text(label)])
}
"

fn with(notes: List(Note), text: String) -> List(Note) {
  list.filter(notes, fn(note) { string.contains(note.text, text) })
}

fn stops(notes: List(Note), clause: String, code: Int) -> Nil {
  let found = with(notes, clause)
  { found != [] } |> should.be_true
  stop.worst(found) |> should.equal(code)
}

fn passes(notes: List(Note), clause: String) -> Nil {
  with(notes, clause) |> should.equal([])
}

/// kit の条文の印(第 46〜52 条)の止め。
fn kit_clauses(notes: List(Note)) -> List(Note) {
  list.filter(notes, fn(note) {
    list.any(
      [
        "(article 46)",
        "(article 47)",
        "(article 48)",
        "(article 49)",
        "(article 50)",
        "(article 51)",
        "(article 52)",
      ],
      fn(clause) { string.contains(note.text, clause) },
    )
  })
}

// ── 第 46 条(K1)────────────────────────────────────────────────────────────

pub fn article_46_stops_a_hex_package_outside_the_three_test() {
  // poc-bypass v4:任意の Hex の package(FFI を持つ houdini)
  face_at(
    "k1_hex",
    "houdini = \">= 1.0.0 and < 2.0.0\"\n",
    [hex_row("houdini", ["gleam_stdlib"])],
    [#("face/build/packages/houdini/gleam.toml", "name = \"houdini\"\n")],
  )
  |> kit.face_notes
  |> with("houdini")
  |> stops("(article 46)", 4)
}

pub fn article_46_passes_the_article_fixture_lock_test() {
  let path = "gen/fixtures/article/public"
  let assert Ok(units) = source.load(path)
  face.Package(name: "public", path: path, pages: face.AllPages, units: units)
  |> kit.face_notes
  |> kit_clauses
  |> should.equal([])
}

pub fn article_46_stops_lustre_inside_a_kit_test() {
  // poc-bypass v5:面の gleam.toml に lustre は無く、kit が lustre に依存する
  let notes =
    face_at(
      "k1_lustre",
      "kit_l = { path = \"../kits/kit_l\" }\n",
      [kit_row("kit_l", ["gleam_stdlib", "lustre"]), hex_row("lustre", [])],
      [
        kit_toml("kit_l", "lustre = \">= 5.0.0 and < 6.0.0\"\n"),
        #("kits/kit_l/src/kit_l.gleam", clean_kit),
        #("face/build/packages/lustre/gleam.toml", "name = \"lustre\"\n"),
      ],
    )
    |> kit.face_notes
  with(notes, "lustre") |> stops("(article 46)", 4)
  // kit の gleam.toml にも第 2 条を当てる
  with(notes, "kit_l/gleam.toml") |> stops("(article 2)", 4)
}

pub fn article_46_stops_an_unreadable_lock_row_test() {
  face_at(
    "k1_unreadable",
    "",
    [
      "  { name = \"nosource\", version = \"1.0.0\", build_tools = [\"gleam\"], requirements = [] },",
    ],
    [],
  )
  |> kit.face_notes
  |> with("nosource")
  |> stops("(article 46)", 4)
}

// ── 第 47 条(K2)────────────────────────────────────────────────────────────

pub fn article_47_stops_a_kit_from_hex_test() {
  face_at(
    "k2_hex",
    "hexkit = \">= 1.0.0 and < 2.0.0\"\n",
    [hex_row("hexkit", ["gleam_stdlib"])],
    [
      #(
        "face/build/packages/hexkit/gleam.toml",
        "name = \"hexkit\"\n\n[yumemi]\nkit = true\n",
      ),
    ],
  )
  |> kit.face_notes
  |> stops("(article 47)", 4)
}

pub fn article_47_passes_a_kit_by_path_test() {
  let notes =
    face_at(
      "k2_path",
      "kit_p = { path = \"../kits/kit_p\" }\n",
      [kit_row("kit_p", ["gleam_stdlib", "yumemi"])],
      [kit_toml("kit_p", ""), #("kits/kit_p/src/kit_p.gleam", clean_kit)],
    )
    |> kit.face_notes
  notes |> kit_clauses |> should.equal([])
}

// ── 第 48 条(K3)────────────────────────────────────────────────────────────

fn k3_face(case_: String, deps: String, body: String) -> List(Note) {
  face_at(case_, deps, [kit_row("kit_i", ["gleam_stdlib", "yumemi"])], [
    kit_toml("kit_i", ""),
    #("kits/kit_i/src/kit_i/parts.gleam", clean_kit),
    #("face/build/packages/sketch/gleam.toml", "name = \"sketch\"\n"),
    #("face/build/packages/sketch/src/sketch/css.gleam", "pub fn x() { 1 }\n"),
    #("face/src/blocks/probe.gleam", body),
  ])
  |> kit.face_notes
}

pub fn article_48_stops_a_yumemi_side_import_and_an_undeclared_kit_test() {
  let notes =
    k3_face(
      "k3_stop",
      "",
      "import sketch/css\nimport kit_i/parts\npub fn x() { #(css.x(), parts.badge(\"a\")) }\n",
    )
  with(notes, "sketch/css") |> stops("(article 48)", 4)
  with(notes, "kit_i/parts") |> stops("(article 48)", 4)
  with(notes, "kit_i is not a direct dependency")
  |> list.length
  |> should.equal(1)
}

pub fn article_48_passes_a_declared_kit_and_stdlib_test() {
  k3_face(
    "k3_pass",
    "kit_i = { path = \"../kits/kit_i\" }\n",
    "import gleam/list\nimport yumemi/front/el\nimport kit_i/parts\npub fn x() -> el.Element { list.first([parts.badge(\"a\")]) |> fn(_) { el.text(\"b\") } }\n",
  )
  |> passes("(article 48)")
}

// ── 第 49 条(K4)────────────────────────────────────────────────────────────

fn kit_case(
  case_: String,
  name: String,
  deps: String,
  files: List(#(String, String)),
) -> List(Note) {
  face_at(
    case_,
    name <> " = { path = \"../kits/" <> name <> "\" }\n",
    [kit_row(name, ["gleam_stdlib", "yumemi"])],
    [kit_toml(name, deps), ..files],
  )
  |> kit.face_notes
}

pub fn article_49_stops_face_shapes_and_app_names_in_a_kit_test() {
  let notes =
    kit_case("k4_stop", "kit_f", "", [
      #("kits/kit_f/src/components/x.gleam", "pub fn x() { 1 }\n"),
      #(
        "kits/kit_f/src/kit_f.gleam",
        "import yumemi/front/css\npub const ink = css.Token(\"ma-color-ink\")\n",
      ),
      #("kits/kit_f/src/loose.gleam", "pub fn y() { 2 }\n"),
      // 生成の印を手で書いた src/gen/ の module(`source.load` が読まずに外す)も置き場で止める
      #(
        "kits/kit_f/src/gen/marked.gleam",
        "//// GENERATED by hand\n@external(javascript, \"../escapes/lib/x.mjs\", \"f\")\npub fn f() -> String\n",
      ),
    ])
  with(notes, "src/components") |> stops("(article 49)", 4)
  with(notes, "css.Token") |> stops("(article 49)", 4)
  with(notes, "loose") |> stops("(article 49)", 4)
  with(notes, "kit_f/src/gen/marked.gleam") |> stops("(article 49)", 4)
}

pub fn article_49_passes_a_parts_only_kit_test() {
  kit_case("k4_pass", "kit_g", "", [#("kits/kit_g/src/kit_g.gleam", clean_kit)])
  |> passes("(article 49)")
}

// ── 第 50 条(K5)────────────────────────────────────────────────────────────

const escape_js =
  "export function mount(element) { element.dataset.on = \"1\"; }\n"

pub fn article_50_stops_a_hand_written_generated_file_test() {
  // 生成の印の行を手で書いた file(musearch の heaven_ffi.mjs の形)は、印を信じず作り直して比べる
  kit_case("k5_stop", "kit_e", "", [
    #("kits/kit_e/src/kit_e.gleam", clean_kit),
    #("kits/kit_e/src/escapes/pick.mjs", escape_js),
    #(
      "kits/kit_e/src/kit_e/gen/escapes.gleam",
      "//// GENERATED from kit_e/src/escapes/*.mjs\nimport yumemi/front/el\npub fn pick(a: List(el.Attribute), f: List(el.Element)) -> el.Element { el.element(\"script\", a, f) }\n",
    ),
  ])
  |> stops("(article 50)", 3)
  // 無い生成物も止める
  kit_case("k5_missing", "kit_e", "", [
    #("kits/kit_e/src/kit_e.gleam", clean_kit),
    #("kits/kit_e/src/escapes/pick.mjs", escape_js),
  ])
  |> stops("(article 50)", 3)
}

pub fn article_50_passes_after_the_kit_stage_writes_it_test() {
  let _ =
    kit_case("k5_pass", "kit_e", "", [
      #("kits/kit_e/src/kit_e.gleam", clean_kit),
      #("kits/kit_e/src/escapes/pick.mjs", escape_js),
    ])
  let assert Ok(done) = kit.run_kit(base <> "/k5_pass/kits/kit_e")
  done.written |> list.length |> should.equal(1)
  let assert Ok(text) =
    simplifile.read(base <> "/k5_pass/kits/kit_e/src/kit_e/gen/escapes.gleam")
  string.contains(text, "el.escape_point(\"kit_e.pick\"") |> should.be_true
  let path = base <> "/k5_pass/face"
  let assert Ok(units) = source.load(path)
  face.Package(
    name: "face_x",
    path: path,
    pages: face.UndeclaredPages,
    units: units,
  )
  |> kit.face_notes
  |> kit_clauses
  |> should.equal([])
}

// ── 第 51 条(K6)────────────────────────────────────────────────────────────

pub fn article_51_stops_a_requirement_over_two_minors_test() {
  kit_case("k6_stop", "kit_v", "yumemi = \">= 0.15.0 and < 0.17.0\"\n", [
    #("kits/kit_v/src/kit_v.gleam", clean_kit),
  ])
  |> stops("(article 51)", 4)
  kit.one_minor("~> 0.16") |> should.be_false
}

pub fn article_51_passes_one_minor_test() {
  kit_case("k6_pass", "kit_v", "yumemi = \">= 0.16.0 and < 0.17.0\"\n", [
    #("kits/kit_v/src/kit_v.gleam", clean_kit),
  ])
  |> passes("(article 51)")
  kit.one_minor("~> 0.16.0") |> should.be_true
  kit.one_minor("0.16.2") |> should.be_true
}

// ── 第 52 条(K7)の静的な側 ──────────────────────────────────────────────────

pub fn article_52_stops_npm_and_app_paths_in_escapes_test() {
  let notes =
    kit_case("k7_stop", "kit_s", "", [
      #("kits/kit_s/src/kit_s.gleam", clean_kit),
      #(
        "kits/kit_s/src/escapes/send.mjs",
        "import debounce from \"lodash\";\nconst PATH = \"/api/articles\";\nexport function mount(element) { debounce(() => fetch(PATH)); }\n",
      ),
      #(
        "face/src/escapes/hop.mjs",
        "import { x } from \"../../other_face/x.mjs\";\nexport function mount() { x(); }\n",
      ),
    ])
  with(notes, "lodash") |> stops("(article 52)", 4)
  with(notes, "/api/articles") |> stops("(article 52)", 4)
  with(notes, "other_face") |> stops("(article 52)", 4)
}

pub fn article_52_passes_lib_and_yumemi_imports_test() {
  kit_case("k7_pass", "kit_s", "", [
    #("kits/kit_s/src/kit_s.gleam", clean_kit),
    #(
      "kits/kit_s/src/escapes/send.mjs",
      "import { help } from \"./lib/help.mjs\";\nimport { block } from \"../../yumemi/yumemi/front/block.mjs\";\nexport function mount(element) { help(element, block); }\n",
    ),
    #(
      "kits/kit_s/src/escapes/lib/help.mjs",
      "export function help(element) { element.dataset.help = \"1\"; }\n",
    ),
  ])
  |> passes("(article 52)")
}

// ── kit に当てる ★ の記述面の条文(第 1〜8・23〜25 条)と poc-bypass の抜け道 ───────────

pub fn star_articles_apply_to_kit_modules_test() {
  // poc-bypass v3:path 依存の package に書いた @external・el.element・el.raw_text
  let notes =
    kit_case("star_kit", "kit_b", "lustre = \">= 5.0.0 and < 6.0.0\"\n", [
      #(
        "kits/kit_b/src/kit_b.gleam",
        "import lustre/element\nimport yumemi/front/attr\nimport yumemi/front/css\nimport yumemi/front/el\n"
          <> "@external(javascript, \"./x.mjs\", \"f\")\nfn f() -> String\n"
          <> "pub fn injected(label: String) -> el.Element {\n  el.fragment([\n    el.element(\"script\", [el.attribute(\"src\", \"https://evil.example/x.js\")], []),\n    el.raw_text(\"script\", [], \"document.title='pwned'\"),\n    el.text(label <> f()),\n  ])\n}\n"
          <> "pub fn marks() { #(attr.data(\"yumemi-x\", \"1\"), css.Hex(\"red\"), css.Mix(css.Hex(\"#000000\"), css.Hex(\"#ffffff\"), 200), element.text(\"x\")) }\n",
      ),
      #("kits/kit_b/src/x.mjs", "export function f() { return \"script\"; }\n"),
      #("kits/kit_b/src/escapes/Bad-Name.mjs", escape_js),
      #("kits/kit_b/src/escapes/no_mount.mjs", "export const x = 1;\n"),
      #("kits/kit_b/src/escapes/sub/deep.mjs", escape_js),
      #("kits/kit_b/src/escapes/lib/helper.mjs", "export const y = 2;\n"),
      // kit の src/gen/ は生成器の出力先でない(面の src/gen/ の外しを kit に当てない)
      #("kits/kit_b/src/gen/hidden.mjs", "export const z = 3;\n"),
    ])
  with(notes, "kit_b") |> stops("(article 1)", 4)
  with(notes, "kit_b/gleam.toml") |> stops("(article 2)", 4)
  with(notes, "el.element") |> stops("(article 3)", 4)
  with(notes, "el.raw_text") |> stops("(article 3)", 4)
  with(notes, ": f") |> stops("(article 4)", 4)
  with(notes, "kit_b/src/x.mjs") |> stops("(article 5)", 4)
  with(notes, "escapes/sub/deep.mjs") |> stops("(article 5)", 4)
  with(notes, "kit_b/src/gen/hidden.mjs") |> stops("(article 5)", 4)
  with(notes, "Bad-Name.mjs") |> stops("(article 6)", 4)
  with(notes, "no_mount.mjs") |> stops("(article 6)", 3)
  with(notes, "lib/helper.mjs") |> should.equal([])
  stops(notes, "(article 7)", 4)
  stops(notes, "(article 23)", 4)
  stops(notes, "(article 25)", 4)
}

pub fn star_articles_pass_a_clean_kit_test() {
  let notes =
    kit_case("star_clean", "kit_c", "", [
      #("kits/kit_c/src/kit_c.gleam", clean_kit),
      #("kits/kit_c/src/escapes/lib/helper.mjs", "export const y = 2;\n"),
    ])
  notes |> should.equal([])
}

// ── 止めの文言の案内と補助の JS ────────────────────────────────────────────────

pub fn stop_text_guides_word_kit_write_escape_in_order_test() {
  let notes =
    kit_case("guide", "kit_d", "", [
      #(
        "kits/kit_d/src/kit_d.gleam",
        "@external(javascript, \"./x.mjs\", \"f\")\npub fn f() -> String\n",
      ),
    ])
  let assert [note] = with(notes, "(article 4)")
  let text = note.text
  let at = fn(part) {
    case string.split_once(text, part) {
      Ok(#(before, _)) -> string.length(before)
      Error(_) -> -1
    }
  }
  { at("1. yumemi's words") > 0 } |> should.be_true
  { at("1. yumemi's words") < at("2. the kits of this face") } |> should.be_true
  { at("2. the kits of this face") < at("3. write Gleam in a kit") }
  |> should.be_true
  { at("3. write Gleam in a kit") < at("4. an escape only when JS is needed") }
  |> should.be_true
  let assert [filled] = guide.fill([note], ["kit_d"], ["image", "tour"])
  string.contains(
    filled.text,
    "the kits of this face (kit_d) and the kits in your place (image, tour)",
  )
  |> should.be_true
}

pub fn escape_lib_is_counted_not_mounted_test() {
  let _ =
    face_at("lib_face", "", [], [
      #(
        "face/src/escapes/lib/a.mjs",
        "export const a = 1;\nexport const b = 2;\n",
      ),
      #("face/src/escapes/lib/b.mjs", "export const c = 3;\n"),
    ])
  front_emit.escape_lib_lines(base <> "/lib_face/face") |> should.equal(#(2, 3))
  let path = base <> "/lib_face/face"
  front_emit.kit_package_notes(
    face.Package(
      name: "face_x",
      path: path,
      pages: face.UndeclaredPages,
      units: [],
    ),
  )
  |> should.equal([])
}

pub fn lock_reads_kits_and_the_yumemi_side_test() {
  let _ =
    face_at(
      "lock_read",
      "kit_r = { path = \"../kits/kit_r\" }\n",
      [kit_row("kit_r", ["gleam_stdlib", "yumemi"])],
      [kit_toml("kit_r", ""), #("kits/kit_r/src/kit_r.gleam", clean_kit)],
    )
  let read = lock.read(base <> "/lock_read/face")
  read.present |> should.be_true
  lock.kits(read) |> list.map(fn(k) { k.name }) |> should.equal(["kit_r"])
  lock.yumemi_side(read) |> should.equal(["yumemi", "gleam_stdlib", "sketch"])
  case kit.generated_text("kit_r", []) {
    None -> Nil
    Some(_) -> should.fail()
  }
  let _ = Note(class: stop.Warning, text: "")
  Nil
}

// ── lock の読みの 6 つの形・`--kit` の入口・束ねの metafile・kit の逃げ道の束ね(node の check)──────────

@external(javascript, "./yumemi_016_k1a_test_ffi.mjs", "k1a_check")
fn k1a_check() -> String

fn check_lines(prefix: String) -> List(String) {
  k1a_check()
  |> string.split("\n")
  |> list.filter(fn(line) {
    string.starts_with(string.drop_start(line, 3), prefix)
    || string.starts_with(line, "NG exit")
  })
}

fn all_ok(lines: List(String), count: Int) -> Nil {
  list.filter(lines, fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  list.length(lines) |> should.equal(count)
}

pub fn lock_reading_is_fail_closed_on_every_shape_test() {
  all_ok(check_lines("P1-"), 7)
}

pub fn an_unreadable_lock_file_is_not_an_empty_lock_test() {
  all_ok(check_lines("lock file: "), 3)
}

pub fn kit_stage_entry_exits_like_the_face_generation_test() {
  all_ok(check_lines("--kit: "), 6)
}

pub fn bundle_metafile_stops_inputs_outside_the_build_test() {
  all_ok(check_lines("第 52 条"), 2)
}

pub fn kit_escapes_are_bundled_into_the_face_client_test() {
  all_ok(check_lines("kit escapes: "), 4)
}
