//// 0.16.0 B2a ── 手書きの SQL の verb の口(`server.verbs` の `ManualVerb`)、第 63 条(口の宣言)・第 64 条(生成の
//// key.gleam の名)、C1・B3 のゲート 2 の P1 の残り(`SECRET_HMAC` の短い鍵の警告・connector の log の `http_status`)。
//// 生成・build・偽の要求は `yumemi_016_b2a_check.mjs`(1 行 1 件の ok / NG)。止めは `gen/fixtures/manual_verb` を
//// `build/b2a/<case>/` に写して宣言を 1 か所ずつ替え、生成器の notes を見る。基点との全 fixture の 1 字比べは便の results。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop.{type Note}

@external(javascript, "./yumemi_016_b2a_test_ffi.mjs", "b2a_check")
fn b2a_check() -> String

fn lines_with(prefix: String) -> List(String) {
  b2a_check()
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

pub fn generated_mouths_test() {
  all_ok(lines_with("generate: ") |> list.append(lines_with("build: ")), 7)
}

pub fn requests_stage_at_and_new_key_test() {
  all_ok(lines_with("request: "), 8)
}

pub fn idempotent_replay_keeps_the_ids_test() {
  all_ok(lines_with("idempotent: "), 2)
}

pub fn short_hmac_key_warns_once_test() {
  all_ok(lines_with("hmac: "), 4)
}

pub fn connector_status_only_failures_test() {
  all_ok(lines_with("connector: "), 3)
}

pub fn undeclared_apps_unchanged_test() {
  all_ok(lines_with("unchanged: "), 3)
}

// ── 第 63 条・第 64 条 ────────────────────────────────────────────────────────

const base = "build/b2a"

const server_head =
  "import yumemi/server\n\npub const verbs: List(server.ManualVerb) = [\n"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

/// `gen/fixtures/manual_verb` の写しに `files`(道, 中身)を置いて生成し、notes を返す
fn generate(name: String, files: List(#(String, String))) -> List(Note) {
  let dir = base <> "/" <> name
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(base)
  let assert Ok(_) = simplifile.copy_directory("gen/fixtures/manual_verb", dir)
  list.each(files, fn(file) { put(dir <> "/" <> file.0, file.1) })
  let assert Ok(#(_, notes)) = yumemi_gen.generate(dir)
  notes
}

fn verbs(rows: List(String)) -> #(String, String) {
  #("src/server.gleam", server_head <> string.join(rows, ",\n") <> "\n]\n")
}

fn row(service: String, name: String, query: String, args: String) -> String {
  "  server.ManualVerb(service: \""
  <> service
  <> "\", name: \""
  <> name
  <> "\", query: \""
  <> query
  <> "\", args: ["
  <> args
  <> "], lock: False, checks: [])"
}

fn clause(notes: List(Note), number: String) -> List(String) {
  notes
  |> list.filter(fn(note) { string.contains(note.text, article(number)) })
  |> list.map(fn(note) { stop.line(note) })
}

const c63 = "[exit 4 contradiction] server.gleam: "

pub fn fixture_passes_test() {
  let notes = generate("pass", [])
  clause(notes, "63") |> should.equal([])
  clause(notes, "64") |> should.equal([])
  // 同じ名 stamp が別の Service に在っても止まらない。B2a の待ちの行も出ない
  notes
  |> list.filter(fn(note) { string.contains(note.text, "B2") })
  |> should.equal([])
  stop.worst(notes) |> should.equal(0)
}

pub fn unknown_service_test() {
  let notes =
    generate("service", [verbs([row("note_gone", "touch", "touch", "")])])
  clause(notes, "63")
  |> should.equal([
    c63
    <> "verbs ManualVerb(service: \"note_gone\", name: \"touch\") names a Service that is not declared (article 63) — write service as the name of a module in src/service/",
  ])
  stop.worst(notes) |> should.equal(4)
}

pub fn same_name_twice_in_a_service_test() {
  let notes =
    generate("twice", [
      verbs([
        row("note_edit", "touch", "touch", ""),
        row("note_edit", "touch", "stamp", ""),
      ]),
    ])
  let line =
    c63
    <> "verbs ManualVerb(service: \"note_edit\", name: \"touch\") appears twice in the same Service (article 63) — a verb name is unique within its Service"
  clause(notes, "63") |> should.equal([line, line])
  stop.worst(notes) |> should.equal(4)
}

pub fn type_not_in_the_table_test() {
  let notes =
    generate("type", [
      verbs([
        row(
          "note_edit",
          "touch",
          "touch",
          "#(\"id\", \"NoteId\"), #(\"count\", \"Integer\"), #(\"at\", \"Option(yumemi.At)\")",
        ),
      ]),
    ])
  let table =
    "String, Int, Float, Bool, yumemi.Datetime, yumemi.Date, yumemi.PartyId, NoteId, NoteTitle, NoteBody, Key(Note); each may be wrapped in Option(…), List(…) or Option(List(…)); also yumemi.At and yumemi.NewKey"
  clause(notes, "63")
  |> should.equal([
    c63
      <> "verbs ManualVerb(service: \"note_edit\", name: \"touch\"): the type \"Integer\" of args count is not in the type table (article 63) — types you can write: "
      <> table,
    c63
      <> "verbs ManualVerb(service: \"note_edit\", name: \"touch\"): the type \"Option(yumemi.At)\" of args at is not in the type table (article 63) — types you can write: "
      <> table,
  ])
  stop.worst(notes) |> should.equal(4)
}

pub fn sql_file_missing_test() {
  let notes =
    generate("sql", [verbs([row("note_edit", "touch", "nowhere", "")])])
  clause(notes, "63")
  |> should.equal([
    "[exit 3 missing declaration] server.gleam: verbs ManualVerb(service: \"note_edit\", name: \"touch\") has no SQL: db/queries/note_edit/nowhere.sql (article 63) — write it with holes from $1 in the order of args",
  ])
  stop.worst(notes) |> should.equal(3)
}

pub fn names_that_break_the_mouth_test() {
  let notes =
    generate("names", [
      verbs([
        row("note_edit", "Touch", "touch", ""),
        row(
          "note_edit",
          "stamp",
          "stamp",
          "#(\"verb\", \"String\"), #(\"id\", \"NoteId\"), #(\"id\", \"NoteId\"), #(\"case\", \"Int\")",
        ),
      ]),
    ])
  clause(notes, "63")
  |> should.equal([
    c63
      <> "verbs ManualVerb(service: \"note_edit\", name: \"Touch\"): the name cannot be a verb name (article 63) — use a Gleam name of lower-case letters, digits and _ that is not a Gleam keyword, ctx, stage or verb",
    c63
      <> "verbs ManualVerb(service: \"note_edit\", name: \"stamp\"): the args name verb cannot be used (article 63) — use a Gleam name of lower-case letters, digits and _, once per verb, that is not a Gleam keyword, ctx, stage or verb",
    c63
      <> "verbs ManualVerb(service: \"note_edit\", name: \"stamp\"): the args name id cannot be used (article 63) — use a Gleam name of lower-case letters, digits and _, once per verb, that is not a Gleam keyword, ctx, stage or verb",
    c63
      <> "verbs ManualVerb(service: \"note_edit\", name: \"stamp\"): the args name case cannot be used (article 63) — use a Gleam name of lower-case letters, digits and _, once per verb, that is not a Gleam keyword, ctx, stage or verb",
  ])
}

/// `lock`・`checks` は便 B2b で入り、待ちの行は出ない(SQL の無い `checks` の止めは第 63 条、`yumemi_016_b2b_test`)
pub fn lock_and_checks_no_longer_wait_test() {
  let notes =
    generate("lock", [
      verbs([
        "  server.ManualVerb(service: \"note_edit\", name: \"touch\", query: \"touch\", args: [], lock: True, checks: [])",
        "  server.ManualVerb(service: \"note_edit\", name: \"stamp\", query: \"stamp\", args: [], lock: False, checks: [\"touch\"])",
      ]),
    ])
  notes
  |> list.filter(fn(note) { string.contains(note.text, "B2") })
  |> list.map(fn(note) { stop.line(note) })
  |> should.equal([])
}

const entity_template =
  "import gen/types/note_id.{type NoteId}
import yumemi/verbs

pub type TYPE {
  TYPE(id: NoteId)
}

pub fn key(it: TYPE) -> NoteId {
  it.id
}

pub const collection: String = \"COLLECTION\"

pub const auto_key: List(String) = [\"id\"]

pub const verbs: List(verbs.Rule(Nil)) = []
"

fn entity(module: String, type_name: String) -> #(String, String) {
  #(
    "src/entity/" <> module <> ".gleam",
    entity_template
      |> string.replace("TYPE", type_name)
      |> string.replace("COLLECTION", module <> "s"),
  )
}

const c64 = "[exit 4 contradiction] src/gen/key.gleam: "

pub fn key_function_new_x_collides_test() {
  let notes = generate("new_x", [entity("new_note", "NewNote")])
  clause(notes, "64")
  |> should.equal([
    c64
    <> "the function name new_note is shared by new_note, note (article 64) — rename the Entity module",
  ])
  stop.worst(notes) |> should.equal(4)
}

pub fn key_import_er_and_io_collide_test() {
  let notes = generate("er_io", [entity("er", "Er"), entity("io", "Io")])
  clause(notes, "64")
  |> should.equal([
    c64
      <> "the import name er is shared by entity/er, yumemi/er (article 64) — rename the Entity module",
    c64
      <> "the import name io is shared by entity/io, yumemi/io (article 64) — rename the Entity module",
  ])
}

fn article(n: String) -> String {
  "(article " <> n <> ")"
}
