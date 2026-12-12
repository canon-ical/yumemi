//// 0.16.0 B1a ── 行の写しを生成器が書く読み(`server.reads` の `Read`、returns が Entity)、第 68 条(型から写す読み)、
//// Entity でない returns の B1b の待ちの行。生成・build・偽の要求は `yumemi_016_b1a_check.mjs`(1 行 1 件の ok / NG)。
//// 止めは `gen/fixtures/typed_read` を `build/b1a/<case>/` に写して宣言・SQL を 1 か所ずつ替え、生成器の notes を見る。
//// 基点との全 fixture の 1 字比べは便の results。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/stop.{type Note}

@external(javascript, "./yumemi_016_b1a_test_ffi.mjs", "b1a_check")
fn b1a_check() -> String

fn lines_with(prefix: String) -> List(String) {
  b1a_check()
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
  all_ok(
    lines_with("generate: ")
      |> list.append(lines_with("build: "))
      |> list.append(lines_with("hash: ")),
    9,
  )
}

pub fn requests_copy_rows_by_the_entity_decoder_test() {
  all_ok(lines_with("request: "), 6)
}

pub fn single_row_and_missing_columns_fail_test() {
  all_ok(lines_with("single: ") |> list.append(lines_with("columns: ")), 2)
}

/// Option でない Property の列の NULL は列を名指して 503(B1c、B1b のゲート 2 の P1-1)
pub fn nulls_fail_naming_the_column_test() {
  all_ok(lines_with("null: "), 1)
}

pub fn undeclared_apps_unchanged_test() {
  all_ok(lines_with("unchanged: "), 3)
}

// ── 第 68 条・B1b ─────────────────────────────────────────────────────────────

const base = "build/b1a"

const server_head =
  "import yumemi/server\n\npub const reads: List(server.ManualRead) = [\n"

const server_tail =
  "\n]\n\npub const storage: List(server.Storage) = [server.Column(entity: \"note\", property: \"body\", column: \"body_text\")]\n\npub const hooks: List(server.Hook) = [server.Hook(name: \"encode_note_id\", module: \"hooks\")]\n\npub const roots: List(server.RootShape) = [server.Rootless(service: \"note_list\")]\n"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

/// `gen/fixtures/typed_read` の写しに `files`(道, 中身)を置いて生成し、notes を返す
fn generate(name: String, files: List(#(String, String))) -> List(Note) {
  let dir = base <> "/" <> name
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(base)
  let assert Ok(_) = simplifile.copy_directory("gen/fixtures/typed_read", dir)
  list.each(files, fn(file) { put(dir <> "/" <> file.0, file.1) })
  let assert Ok(#(_, notes)) = yumemi_gen.generate(dir)
  notes
}

fn reads(rows: List(String)) -> #(String, String) {
  #("src/server.gleam", server_head <> string.join(rows, ",\n") <> server_tail)
}

fn row(
  service: String,
  query: String,
  args: String,
  returns: String,
  imports: String,
) -> String {
  "  server.Read(service: \""
  <> service
  <> "\", query: \""
  <> query
  <> "\", args: ["
  <> args
  <> "], returns: \""
  <> returns
  <> "\", imports: ["
  <> imports
  <> "])"
}

fn sql(query: String, text: String) -> #(String, String) {
  #("db/queries/note_list/" <> query <> ".sql", text)
}

fn clause(notes: List(Note), number: String) -> List(String) {
  notes
  |> list.filter(fn(note) { string.contains(note.text, article(number)) })
  |> list.map(fn(note) { stop.line(note) })
}

const c68 = "[exit 4 contradiction] server.gleam: "

const recent = "reads Read(service: \"note_list\", query: \"recent\")"

const back =
  "move the mapping to ★ with a one-line rewrite: server.ManualRead(service: \"note_list\", query: \"recent\", args: [#(\"title\", \"Option(NoteTitle)\")], returns: \"List(note.Note)\", imports: [\"entity/note\", \"gleam/option.{type Option}\", \"gen/types/note_title.{type NoteTitle}\"], hook: \"read_note_list_recent\") (add Hook(name: \"read_note_list_recent\", …) to hooks and write it in ★)"

pub fn fixture_passes_test() {
  let notes = generate("pass", [])
  clause(notes, "68") |> should.equal([])
  notes
  |> list.filter(fn(note) { string.contains(note.text, "B1") })
  |> should.equal([])
  stop.worst(notes) |> should.equal(0)
}

/// 組の returns は便 B1c で入った ── 待ちの行も第 68 条の行も出ない(組の写しは `yumemi_016_b1c_test`)
pub fn tuple_returns_generate_test() {
  let notes =
    generate("record", [
      reads([
        row("note_list", "counts", "", "List(#(String, Int))", ""),
      ]),
      sql("counts", "SELECT n.title AS name, 1 AS count FROM app.note n;\n"),
    ])
  notes
  |> list.filter(fn(note) { string.contains(note.text, "B1") })
  |> should.equal([])
  clause(notes, "68") |> should.equal([])
}

/// SELECT の列と Entity の欄の列(`Column` の写像の後)の食い違い。欠けた欄と余った列を別の行で名指し、ManualRead に戻す
/// 1 行の書き替えを添える
pub fn columns_differ_from_the_entity_test() {
  let notes =
    generate("columns", [
      sql(
        "recent",
        "-- ★ 列が欄と違う\nSELECT n.id, n.title, n.body, n.created_at, n.phase\nFROM app.note n WHERE ($1::text IS NULL OR n.title = $1);\n",
      ),
    ])
  clause(notes, "68")
  |> should.equal([
    c68
      <> recent
      <> ": the SELECT of db/queries/note_list/recent.sql lacks columns for the fields of Entity Note: body_text (field body) (article 68) — add the columns, or "
      <> back,
    c68
      <> recent
      <> ": the SELECT of db/queries/note_list/recent.sql has columns that are not fields of Entity Note: body, phase (article 68) — remove the columns, or "
      <> back,
  ])
  stop.worst(notes) |> should.equal(4)
}

/// 戻す 1 行は写しの表の Gleam の綴り(`yumemi.Datetime` は `Datetime`)で、生成の口が入れていた import(args の型・
/// `Option(e.E)` の `Option`)を足し、同じ module(returns の `entity/note` と `Key(Note)` の `Note`)を 1 行に束ねる
pub fn back_line_carries_gleam_types_and_imports_test() {
  let notes =
    generate("back", [
      sql(
        "latest",
        "SELECT n.id, n.title, n.created_at FROM app.note n WHERE $1::jsonb IS NOT NULL AND $2::timestamptz IS NOT NULL;\n",
      ),
      sql(
        "one",
        "SELECT n.id, n.title, n.created_at FROM app.note n WHERE n.id = $1::uuid;\n",
      ),
    ])
  let backs =
    clause(notes, "68")
    |> list.filter_map(fn(line) {
      string.split_once(line, "one-line rewrite: ")
    })
    |> list.map(fn(pair) { pair.1 })
  backs
  |> should.equal([
    "server.ManualRead(service: \"note_list\", query: \"latest\", args: [#(\"ids\", \"List(NoteId)\"), #(\"after\", \"Datetime\")], returns: \"Option(note.Note)\", imports: [\"entity/note\", \"gleam/option.{type Option}\", \"gen/types/note_id.{type NoteId}\", \"yumemi/time.{type Datetime}\"], hook: \"read_note_list_latest\") (add Hook(name: \"read_note_list_latest\", …) to hooks and write it in ★)",
    "server.ManualRead(service: \"note_list\", query: \"one\", args: [#(\"note\", \"Key(Note)\")], returns: \"note.Note\", imports: [\"entity/note.{type Note}\", \"yumemi/er.{type Key}\"], hook: \"read_note_list_one\") (add Hook(name: \"read_note_list_one\", …) to hooks and write it in ★)",
  ])
}

pub fn unnamed_expression_test() {
  let notes =
    generate("unnamed", [
      sql(
        "recent",
        "SELECT n.id, n.title, upper(n.body_text), n.created_at FROM app.note n WHERE $1::text IS NULL;\n",
      ),
    ])
  clause(notes, "68")
  |> should.equal([
    c68
    <> recent
    <> ": the names of columns `upper(n.body_text)` in the SELECT of db/queries/note_list/recent.sql cannot be told from the text (article 68) — add `AS <the Entity's field column>`",
  ])
}

/// 列の名が分かる形:`AS`(引用の名も)、`t.列::型`、`DISTINCT ON (…)`、WITH の中・注記・字の中の SELECT と FROM は見ない。
/// UNION の後ろの SELECT は列の名を持たない
pub fn named_forms_pass_test() {
  let notes =
    generate("forms", [
      sql(
        "recent",
        "-- ★ SELECT x FROM y(注記の中は見ない)\nWITH picked AS (SELECT id AS other FROM app.note)\nSELECT DISTINCT ON (n.id) n.id::text, n.\"title\", coalesce(n.body_text, 'from') AS \"body_text\", n.created_at created_at\nFROM app.note n WHERE ($1::text IS NULL OR n.title = $1)\nUNION ALL SELECT 1, 2, 3, 4;\n",
      ),
    ])
  clause(notes, "68") |> should.equal([])
}

/// `SELECT *`・`t.*` は生成では見ない(runtime が行の列を見る、check の `columns:`)
pub fn star_is_left_to_the_runtime_test() {
  let notes =
    generate("star", [
      sql("recent", "SELECT * FROM app.note WHERE $1::text IS NULL;\n"),
    ])
  clause(notes, "68") |> should.equal([])
}

pub fn declaration_mistakes_test() {
  let notes =
    generate("decl", [
      reads([
        row("note_gone", "recent", "", "List(note.Note)", "\"entity/note\""),
        row(
          "note_list",
          "query",
          "#(\"then\", \"String\"), #(\"at\", \"yumemi.At\"), #(\"n\", \"Integer\")",
          "note.Note",
          "",
        ),
        row("note_list", "absent", "", "Option(note.Note)", "\"entity/note\""),
        row("note_list", "recent", "", "List(note.Note)", "\"entity/note\""),
        "  server.ManualRead(service: \"note_list\", query: \"recent\", args: [], returns: \"Int\", imports: [], hook: \"encode_note_id\")",
      ]),
      sql("query", "SELECT n.* FROM app.note n;\n"),
    ])
  let read = fn(service, query) {
    "reads Read(service: \"" <> service <> "\", query: \"" <> query <> "\")"
  }
  let table =
    "String, Int, Float, Bool, yumemi.Datetime, yumemi.Date, yumemi.PartyId, NoteId, NoteTitle, NoteBody, Key(Note); each may be wrapped in Option(…), List(…) or Option(List(…)) (yumemi.At and yumemi.NewKey cannot be written in a read)"
  clause(notes, "68")
  |> should.equal([
    c68
      <> read("note_gone", "recent")
      <> " names a Service that is not declared (article 68) — write service as the name of a module in src/service/",
    c68
      <> read("note_list", "query")
      <> ": the query cannot be a read name (article 68) — use a Gleam name of lower-case letters, digits and _ that is not a Gleam keyword, ctx, query, step or then",
    c68
      <> read("note_list", "query")
      <> ": the type \"yumemi.At\" of args at is not in the type table (article 68) — types you can write: "
      <> table,
    c68
      <> read("note_list", "query")
      <> ": the type \"Integer\" of args n is not in the type table (article 68) — types you can write: "
      <> table,
    c68
      <> read("note_list", "query")
      <> ": the args name then cannot be used (article 68) — use a Gleam name of lower-case letters, digits and _, once per read, that is not a Gleam keyword, ctx, query, step or then",
    c68
      <> read("note_list", "query")
      <> ": the module of note.Note in returns is not in imports (article 68) — write \"entity/note\" in imports",
    "[exit 3 missing declaration] server.gleam: "
      <> read("note_list", "absent")
      <> " has no SQL: db/queries/note_list/absent.sql (article 68) — write a statement with holes from $1 in the order of args that SELECTs the columns of the Entity's fields",
    c68
      <> read("note_list", "recent")
      <> " appears twice in the Service's reads (including ManualRead) (article 68) — a read name is unique within its Service",
    c68
      <> read("note_list", "recent")
      <> ": db/queries/note_list/recent.sql uses $1 (article 68) — the holes of a read follow the order of args (0 of them)",
  ])
  stop.worst(notes) |> should.equal(4)
}

fn article(n: String) -> String {
  "(article " <> n <> ")"
}
