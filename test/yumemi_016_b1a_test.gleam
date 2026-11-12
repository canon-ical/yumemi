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
  |> list.filter(fn(note) {
    string.contains(note.text, "[第 " <> number <> " 条")
  })
  |> list.map(fn(note) { stop.line(note) })
}

const c68 = "[exit 4 宣言の矛盾] server.gleam: [第 68 条 型から写す読み] "

const recent = "reads の Read(service: \"note_list\", query: \"recent\")"

const back =
  "行の写しを ★ に戻すなら 1 行の書き替え: server.ManualRead(service: \"note_list\", query: \"recent\", args: [#(\"title\", \"Option(NoteTitle)\")], returns: \"List(note.Note)\", imports: [\"entity/note\", \"gleam/option.{type Option}\", \"gen/types/note_title.{type NoteTitle}\"], hook: \"read_note_list_recent\")(hooks に Hook(name: \"read_note_list_recent\", …) を足し ★ に書く)"

pub fn fixture_passes_test() {
  let notes = generate("pass", [])
  clause(notes, "68") |> should.equal([])
  notes
  |> list.filter(fn(note) { string.contains(note.text, "B1") })
  |> should.equal([])
  stop.worst(notes) |> should.equal(0)
}

/// 組の returns は便 B1c の待ちの行(exit 1)で、読みを名指す(アプリの record・値型は B1b で入った ── `yumemi_016_b1b_test`)
pub fn tuple_returns_wait_for_b1c_test() {
  let notes =
    generate("record", [
      reads([
        row("note_list", "counts", "", "List(#(String, Int))", ""),
      ]),
      sql("counts", "SELECT n.title AS name, 1 AS count FROM app.note n;\n"),
    ])
  notes
  |> list.filter(fn(note) { string.contains(note.text, "B1") })
  |> list.map(fn(note) { stop.line(note) })
  |> should.equal([
    "[exit 1 生成器の不足] server.gleam: reads の Read(service: \"note_list\", query: \"counts\") の returns \"List(#(String, Int))\"(組) を宣言した ── 生成器の不足:0.16.0 の便 B1c で入る",
  ])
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
      <> " の db/queries/note_list/recent.sql の SELECT に Entity Note の欄の列が無い: body_text(欄 body) ── 列を足すか、"
      <> back,
    c68
      <> recent
      <> " の db/queries/note_list/recent.sql の SELECT に Entity Note の欄でない列がある: body・phase ── 列を外すか、"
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
    |> list.filter_map(fn(line) { string.split_once(line, "1 行の書き替え: ") })
    |> list.map(fn(pair) { pair.1 })
  backs
  |> should.equal([
    "server.ManualRead(service: \"note_list\", query: \"latest\", args: [#(\"ids\", \"List(NoteId)\"), #(\"after\", \"Datetime\")], returns: \"Option(note.Note)\", imports: [\"entity/note\", \"gleam/option.{type Option}\", \"gen/types/note_id.{type NoteId}\", \"yumemi/time.{type Datetime}\"], hook: \"read_note_list_latest\")(hooks に Hook(name: \"read_note_list_latest\", …) を足し ★ に書く)",
    "server.ManualRead(service: \"note_list\", query: \"one\", args: [#(\"note\", \"Key(Note)\")], returns: \"note.Note\", imports: [\"entity/note.{type Note}\", \"yumemi/er.{type Key}\"], hook: \"read_note_list_one\")(hooks に Hook(name: \"read_note_list_one\", …) を足し ★ に書く)",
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
    <> " の db/queries/note_list/recent.sql の SELECT の列 `upper(n.body_text)` の名が字から分からない ── `AS <Entity の欄の列>` を付ける",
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
    "reads の Read(service: \"" <> service <> "\", query: \"" <> query <> "\")"
  }
  let table =
    "String・Int・Float・Bool・yumemi.Datetime・yumemi.Date・yumemi.PartyId・NoteId・NoteTitle・NoteBody・Key(Note) ── Option(…)・List(…)・Option(List(…)) で包んでよい(yumemi.At・yumemi.NewKey は読みに書けない)"
  clause(notes, "68")
  |> should.equal([
    c68
      <> read("note_gone", "recent")
      <> " の Service が宣言に無い ── service は src/service/ の module の名で書く",
    c68
      <> read("note_list", "query")
      <> " の query が口の名に使えない ── 小文字・数字・_ の Gleam の名で、Gleam の予約語と ctx・query・step・then でないもの",
    c68
      <> read("note_list", "query")
      <> " の args の at の型 \"yumemi.At\" が写しの表に無い ── 書ける型: "
      <> table,
    c68
      <> read("note_list", "query")
      <> " の args の n の型 \"Integer\" が写しの表に無い ── 書ける型: "
      <> table,
    c68
      <> read("note_list", "query")
      <> " の args の名 then が使えない ── 小文字・数字・_ の Gleam の名で、1 つの口に 1 回、Gleam の予約語と ctx・query・step・then でないもの",
    c68
      <> read("note_list", "query")
      <> " の returns の note.Note の module が imports に無い ── imports に \"entity/note\" を書く",
    "[exit 3 宣言の不足] server.gleam: [第 68 条 型から写す読み] "
      <> read("note_list", "absent")
      <> " の SQL が無い: db/queries/note_list/absent.sql ── $1 から args の並びの順に穴を書き、Entity の欄の列を SELECT する文を置く",
    c68
      <> read("note_list", "recent")
      <> " が同じ Service の reads に 2 つある(ManualRead を含む)── 読みの口の名は Service の中で 1 つ",
    c68
      <> read("note_list", "recent")
      <> " の db/queries/note_list/recent.sql が $1 を使う ── 読みの穴は args の並び(0 個)の順",
  ])
  stop.worst(notes) |> should.equal(4)
}
