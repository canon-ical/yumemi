//// 0.16.0 B1c ── 行の写しを生成器が書く読み(`server.reads` の `Read`、returns が組 `#(…)`)、第 68 条の B1c の行、
//// NULL の列を黙って値にしない(B1b のゲート 2 の P1-1)、Entity と同じ名の app の型の案内(同 P1-2)、SELECT の列の名の
//// 読み(同 P1-3)。生成・build・偽の要求は `yumemi_016_b1c_check.mjs`(1 行 1 件の ok / NG)。止めは
//// `gen/fixtures/typed_tuple` を `build/b1c/<case>/` に写して宣言・SQL を 1 か所ずつ替え、生成器の notes を見る。
//// 基点との全 fixture の 1 字比べは便の results。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/typed_read.{Named, Unnamed}
import yumemi/gen/stop.{type Note}

@external(javascript, "./yumemi_016_b1c_test_ffi.mjs", "b1c_check")
fn b1c_check() -> String

fn lines_with(prefix: String) -> List(String) {
  b1c_check()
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

pub fn generated_mouths_and_rows_test() {
  all_ok(lines_with("generate: ") |> list.append(lines_with("build: ")), 5)
}

pub fn requests_copy_tuples_by_position_test() {
  all_ok(lines_with("request: "), 7)
}

pub fn none_single_and_columns_test() {
  all_ok(
    lines_with("none: ")
      |> list.append(lines_with("single: "))
      |> list.append(lines_with("columns: ")),
    3,
  )
}

/// Option でない組の欄の列・並びの要素の NULL は位置を名指して 503、Option の欄の NULL は None
pub fn nulls_fail_naming_the_position_test() {
  all_ok(lines_with("null: "), 6)
}

// ── 第 68 条 ────────────────────────────────────────────────────────────────

const base = "build/b1c"

const server_head =
  "import yumemi/server\n\npub const reads: List(server.ManualRead) = [\n"

const server_tail =
  "\n]\n\npub const storage: List(server.Storage) = [server.Column(entity: \"note\", property: \"body\", column: \"body_text\")]\n\npub const hooks: List(server.Hook) = [server.Hook(name: \"encode_note_id\", module: \"hooks\")]\n\npub const roots: List(server.RootShape) = [server.Rootless(service: \"note_pairs\")]\n"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

/// `gen/fixtures/typed_tuple` の写しに `files`(道, 中身)を置いて生成し、notes を返す
fn generate(name: String, files: List(#(String, String))) -> List(Note) {
  let dir = base <> "/" <> name
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(base)
  let assert Ok(_) = simplifile.copy_directory("gen/fixtures/typed_tuple", dir)
  list.each(files, fn(file) { put(dir <> "/" <> file.0, file.1) })
  let assert Ok(#(_, notes)) = yumemi_gen.generate(dir)
  notes
}

fn reads(rows: List(String)) -> #(String, String) {
  #("src/server.gleam", server_head <> string.join(rows, ",\n") <> server_tail)
}

fn row(query: String, returns: String, imports: String) -> String {
  "  server.Read(service: \"note_pairs\", query: \""
  <> query
  <> "\", args: [], returns: \""
  <> returns
  <> "\", imports: ["
  <> imports
  <> "])"
}

fn sql(query: String, text: String) -> #(String, String) {
  #("db/queries/note_pairs/" <> query <> ".sql", text)
}

fn clause(notes: List(Note), number: String) -> List(String) {
  notes
  |> list.filter(fn(note) { string.contains(note.text, article(number)) })
  |> list.map(fn(note) { stop.line(note) })
}

fn waiting(notes: List(Note)) -> List(String) {
  notes
  |> list.filter(fn(note) { string.contains(note.text, "0.16.0 の便 B1") })
  |> list.map(fn(note) { stop.line(note) })
}

const c68 = "[exit 4 contradiction] server.gleam: (article 68) "

fn label(query: String) -> String {
  "reads の Read(service: \"note_pairs\", query: \"" <> query <> "\")"
}

fn back(query: String, returns: String, imports: String) -> String {
  "行の写しを ★ に戻すなら 1 行の書き替え: server.ManualRead(service: \"note_pairs\", query: \""
  <> query
  <> "\", args: [], returns: \""
  <> returns
  <> "\", imports: ["
  <> imports
  <> "], hook: \"read_note_pairs_"
  <> query
  <> "\")(hooks に Hook(name: \"read_note_pairs_"
  <> query
  <> "\", …) を足し ★ に書く)"
}

pub fn fixture_passes_test() {
  let notes = generate("pass", [])
  clause(notes, "68") |> should.equal([])
  waiting(notes) |> should.equal([])
  stop.worst(notes) |> should.equal(0)
}

const odd_module =
  "//// 写せない欄の組
import gen/types/note_id.{type NoteId}

pub type Inner {
  Inner(a: Int)
}

pub type Kind {
  Small
  Big
}

pub type Rows =
  List(#(Int, Int))

pub type Nested =
  #(Int, #(Int, Int))
"

/// 組の欄が入れ子の組・record・sum・Entity・2 段の包みなら、欄の位置と理由を名指して exit 4、`ManualRead` に戻す 1 行を添える
pub fn unwritable_elements_test() {
  let returns =
    "List(#(Int, #(Int, Int), odd.Inner, odd.Kind, Note, List(List(Int)), gone.Thing))"
  let imports = "\"odd\", \"entity/note.{type Note}\""
  let notes =
    generate("elements", [
      #("src/odd.gleam", odd_module),
      reads([row("bad", returns, imports)]),
      sql("bad", "SELECT 1 AS a, 2 AS b;\n"),
    ])
  let element = fn(at, type_, reason) {
    c68
    <> label("bad")
    <> " の returns の組の "
    <> at
    <> " 番目の欄の型 "
    <> type_
    <> " は写せない: "
    <> reason
    <> "(写すのは値型・yumemi の時刻と party・Key(<Entity>) と、その Option(…)・List(…)・Option(List(…)) ── 入れ子の組・record・sum・Entity は写さない)── "
    <> back("bad", returns, "\"odd\", \"entity/note.{type Note}\"")
  }
  clause(notes, "68")
  |> should.equal([
    element("2", "#(Int, Int)", "入れ子の組"),
    element("3", "odd.Inner", "入れ子の record"),
    element("4", "odd.Kind", "Kind は構成子が 2 つ以上の sum"),
    element("5", "Note", "Entity Note を包む別名・欄は写せない(Entity は returns に e.E と書く)"),
    element("6", "List(List(Int))", "包みは Option(…)・List(…)・Option(List(…)) まで"),
    element("7", "gone.Thing", "型 gone.Thing の module が imports に無い"),
  ])
  stop.worst(notes) |> should.equal(4)
}

/// 別名の中の組:包みの中の組(`Rows = List(#(…))`)・入れ子の組(`Nested`)は exit 4
pub fn aliased_tuples_test() {
  let notes =
    generate("aliased", [
      #("src/odd.gleam", odd_module),
      reads([
        row("rows", "odd.Rows", "\"odd\""),
        row("nested", "Option(odd.Nested)", "\"odd\""),
      ]),
      sql("rows", "SELECT 1 AS a, 2 AS b;\n"),
      sql("nested", "SELECT 1 AS a, 2 AS b;\n"),
    ])
  clause(notes, "68")
  |> should.equal([
    c68
      <> label("rows")
      <> " の returns \"odd.Rows\" を型から写せない: 包みの中の組 #(Int, Int) は写せない(組は外の List(…)・Option(…) の中だけ) ── "
      <> back("rows", "odd.Rows", "\"odd\""),
    c68
      <> label("nested")
      <> " の returns の組の 2 番目の欄の型 #(Int, Int) は写せない: 入れ子の組(写すのは値型・yumemi の時刻と party・Key(<Entity>) と、その Option(…)・List(…)・Option(List(…)) ── 入れ子の組・record・sum・Entity は写さない)── "
      <> back(
      "nested",
      "Option(odd.Nested)",
      "\"odd\", \"gleam/option.{type Option}\"",
    ),
  ])
}

/// SELECT の列の数が字から分かれば組の大きさと突き合わせる(`*`・`t.*` は runtime)
pub fn column_count_test() {
  let notes =
    generate("count", [
      sql(
        "counts",
        "SELECT n.id, n.title FROM app.note n WHERE $1::text IS NULL;\n",
      ),
      sql("summary", "SELECT n.* FROM app.note n;\n"),
    ])
  clause(notes, "68")
  |> should.equal([
    c68
    <> label("counts")
    <> " の db/queries/note_pairs/counts.sql の SELECT の列が 2 個 ── 組の returns \"List(#(NoteId, NoteTitle, Int))\" は 3 個の欄を列の位置で写す。列の数を揃えるか、"
    <> "行の写しを ★ に戻すなら 1 行の書き替え: server.ManualRead(service: \"note_pairs\", query: \"counts\", args: [#(\"title\", \"Option(NoteTitle)\")], returns: \"List(#(NoteId, NoteTitle, Int))\", imports: [\"gen/types/note_id.{type NoteId}\", \"gen/types/note_title.{type NoteTitle}\", \"gleam/option.{type Option}\"], hook: \"read_note_pairs_counts\")(hooks に Hook(name: \"read_note_pairs_counts\", …) を足し ★ に書く)",
  ])
}

/// 列の名が重なる組の読み(行の object で 1 つに潰れる)は exit 4。名の無い字・数は `?column?`、関数は関数の名。`::型` の
/// 式・副問い合わせは名が字から決まらないので見ない
pub fn duplicate_column_names_test() {
  let notes =
    generate("twice", [
      reads([
        row("same", "List(#(String, String))", ""),
        row("literals", "List(#(String, Int))", ""),
        row("calls", "List(#(Int, Int))", ""),
        row("distinct", "List(#(Int, Int, Int))", ""),
      ]),
      sql("same", "SELECT a.id, b.id FROM app.note a, app.note b;\n"),
      sql("literals", "SELECT 'a', 1;\n"),
      sql("calls", "SELECT coalesce(a, 0), coalesce(b, 0) FROM t;\n"),
      sql("distinct", "SELECT count(*), sum(x)::int, (SELECT 1) FROM t;\n"),
    ])
  let twice = fn(query, names, returns) {
    c68
    <> label(query)
    <> " の db/queries/note_pairs/"
    <> query
    <> ".sql の SELECT の列の名 "
    <> names
    <> " が重なる ── 行は列の名で引くので同じ名の列は 1 つに潰れる。`AS <別の名>` を付けるか、"
    <> back(query, returns, "")
  }
  clause(notes, "68")
  |> should.equal([
    twice("same", "id", "List(#(String, String))"),
    twice("literals", "?column?", "List(#(String, Int))"),
    twice("calls", "coalesce", "List(#(Int, Int))"),
  ])
}

/// 名が字から決まらない式(関数の後ろの演算・`CAST`・`EXISTS (…)`・`AT TIME ZONE`・`COLLATE`・`x[1]`)は重なりを見ない
/// ── PostgreSQL は `?column?`・`exists`・`int4`・`timezone`・`x` ほかの名を付け、重ならない(見落としは runtime の `width`
/// が拾う)。関数の後ろが `FILTER (…)` だけなら関数の名、演算の式は `?column?` のまま(柏木 ゲート 2)
pub fn unknown_names_are_not_compared_test() {
  let notes =
    generate("unknown", [
      reads([
        row("arith", "List(#(Int, Int))", ""),
        row("exists", "List(#(Bool, Int))", ""),
        row("casts", "List(#(Int, String))", ""),
        row("zone", "List(#(String, Int))", ""),
        row("collate", "List(#(String, Int))", ""),
        row("subscript", "List(#(String, Int))", ""),
        row("filtered", "List(#(Int, Int))", ""),
        row("operators", "List(#(Int, Int))", ""),
      ]),
      sql("arith", "SELECT count(*) - 1, count(x) FROM t;\n"),
      sql("exists", "SELECT EXISTS (SELECT 1), 1;\n"),
      sql("casts", "SELECT CAST(1 AS int), CAST(2 AS text);\n"),
      sql("zone", "SELECT t.created_at AT TIME ZONE 'UTC', 1 FROM t;\n"),
      sql("collate", "SELECT t.name COLLATE \"C\", 1 FROM t;\n"),
      sql("subscript", "SELECT t.tags[1], 1 FROM t;\n"),
      sql(
        "filtered",
        "SELECT count(*) FILTER (WHERE a), count(*) FILTER (WHERE b) FROM t;\n",
      ),
      sql("operators", "SELECT a + b, c - d FROM t;\n"),
    ])
  let twice = fn(query, names, returns) {
    c68
    <> label(query)
    <> " の db/queries/note_pairs/"
    <> query
    <> ".sql の SELECT の列の名 "
    <> names
    <> " が重なる ── 行は列の名で引くので同じ名の列は 1 つに潰れる。`AS <別の名>` を付けるか、"
    <> back(query, returns, "")
  }
  clause(notes, "68")
  |> should.equal([
    twice("filtered", "count", "List(#(Int, Int))"),
    twice("operators", "?column?", "List(#(Int, Int))"),
  ])
}

/// 数字だけの列の名(`AS "2"`)は exit 4 ── JS の object は数字の鍵を数の順に並べ替え、型が同じ欄の値が入れ替わる。数字で
/// 終わるだけの名は止めない(B1c のゲート 2 の P1-2)
pub fn digit_column_names_test() {
  let notes =
    generate("digits", [
      reads([
        row("digits", "List(#(Int, Int))", ""),
        row("words", "List(#(Int, Int))", ""),
      ]),
      sql("digits", "SELECT 1 AS \"2\", 2 AS \"1\";\n"),
      sql("words", "SELECT 1 AS \"a2\", 2 AS b1;\n"),
    ])
  clause(notes, "68")
  |> should.equal([
    c68
    <> label("digits")
    <> " の db/queries/note_pairs/digits.sql の SELECT の列の名 2・1 が数字だけ ── 行の object は数字の鍵を数の順に並べ替えるので、列の位置で写すと欄がずれる。`AS <字で始まる名>` を付けるか、"
    <> back("digits", "List(#(Int, Int))", ""),
  ])
}

// ── B1b のゲート 2 の P1-2 ─────────────────────────────────────────────────────

const digest_module =
  "//// Entity と同じ名の app の record
import gen/types/note_title.{type NoteTitle}

pub type Note {
  Note(title: NoteTitle, words: Int)
}
"

const entity_module =
  "import gen/types/note_body.{type NoteBody}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}
import yumemi/time.{type Datetime}
import yumemi/verbs

pub type Note {
  Note(id: NoteId, title: NoteTitle, body: NoteBody, created_at: Datetime)
}

pub type Brief {
  Brief(id: NoteId, title: NoteTitle)
}

pub type Mood {
  Calm
  Busy
}

pub fn key(it: Note) -> NoteId {
  it.id
}

pub const collection: String = \"notes\"

pub const auto_key: List(String) = [\"id\"]

pub const verbs: List(verbs.Rule(Nil)) = []
"

/// Entity と同じ名の app の record(`digest.Note`)は record として写す。`entity/` の下の Entity でない型は app の型と
/// 同じに引く(record は写し、sum は sum と言う)── 「imports に entity/note を書く」「Entity を包む」と言わない
pub fn entity_named_record_and_entity_module_types_test() {
  let notes =
    generate("named", [
      #("src/digest.gleam", digest_module),
      #("src/entity/note.gleam", entity_module),
      reads([
        row("digest", "List(digest.Note)", "\"digest\""),
        row("brief", "Option(note.Brief)", "\"entity/note\""),
        row("mood", "note.Mood", "\"entity/note\""),
      ]),
      sql("digest", "SELECT n.title, 1 AS words FROM app.note n;\n"),
      sql("brief", "SELECT n.id, n.title FROM app.note n;\n"),
      sql("mood", "SELECT 'calm' AS mood;\n"),
    ])
  clause(notes, "68")
  |> should.equal([
    c68
    <> label("mood")
    <> " の returns \"note.Mood\" を型から写せない: Mood は構成子が 2 つ以上の sum ── "
    <> back("mood", "note.Mood", "\"entity/note\""),
  ])
}

// ── B1c のゲート 2 の P1-1 ─────────────────────────────────────────────────────

const listed_entity_module =
  "import gen/types/note_body.{type NoteBody}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}
import yumemi/time.{type Datetime}
import yumemi/verbs

pub type Note {
  Note(id: NoteId, title: NoteTitle, body: NoteBody, created_at: Datetime, tags: List(NoteTitle))
}

pub fn key(it: Note) -> NoteId {
  it.id
}

pub const collection: String = \"notes\"

pub const auto_key: List(String) = [\"id\"]

pub const verbs: List(verbs.Rule(Nil)) = []
"

/// Entity の `List` の Property(jsonb の並び)の列は `nonnull` に書かない ── codec は NULL を `[]` に読むので、宣言した
/// 読みも 503 にしない(★ から宣言へ移しても 200 のまま)。ほかの Option でない Property の列は今のまま
pub fn entity_list_column_is_not_nonnull_test() {
  let dir = base <> "/listed"
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(base)
  let assert Ok(_) = simplifile.copy_directory("gen/fixtures/typed_tuple", dir)
  put(dir <> "/src/entity/note.gleam", listed_entity_module)
  put(
    dir <> "/src/server.gleam",
    server_head
      <> row("all", "List(note.Note)", "\"entity/note\"")
      <> server_tail,
  )
  put(
    dir <> "/db/queries/note_pairs/all.sql",
    "SELECT n.id, n.title, n.body_text, n.created_at, n.tags FROM app.note n;\n",
  )
  let assert Ok(#(files, _)) = yumemi_gen.generate(dir)
  list.any(files, fn(file) {
    string.contains(
      file.text,
      "out:['list',['entity','note']],columns:['id','title','body_text','created_at','tags'],nonnull:['id','title','body_text','created_at']},",
    )
  })
  |> should.be_true
}

// ── SELECT の列の名(B1b のゲート 2 の P1-3)────────────────────────────────────────

fn names(sql: String) -> List(typed_read.Column) {
  let assert Ok(columns) = typed_read.select_columns(sql)
  columns
}

/// `::char varying`・`::national character varying`・`::interval second`・`::interval day to second` は型の 1 塊
pub fn spaced_casts_more_test() {
  names(
    "SELECT n.a::char varying, n.b::char varying(20), n.c::national character varying, n.d::interval second, n.e::interval second(3), n.f::interval day to second, n.g::interval FROM t",
  )
  |> should.equal([
    Named("a"),
    Named("b"),
    Named("c"),
    Named("d"),
    Named("e"),
    Named("f"),
    Named("g"),
  ])
}

/// `NOTNULL`・`ISNULL` は AS の無い別名でない(名が分からない式)。AS を付ければその名
pub fn notnull_isnull_test() {
  names(
    "SELECT a NOTNULL, b ISNULL, c NOTNULL AS has_c, d IS NOT NULL is_d FROM t",
  )
  |> should.equal([
    Unnamed("a NOTNULL"),
    Unnamed("b ISNULL"),
    Named("has_c"),
    Named("is_d"),
  ])
}

/// `E'…\'…'` の字は `\'` で閉じない ── 後ろの列が消えない。字の列は 1 列に数える
pub fn escaped_literal_test() {
  names(
    "SELECT E'it\\'s, here' AS text, n.id, e'x\\\\' AS slash, 'a', 1, 'b' label FROM t",
  )
  |> should.equal([
    Named("text"),
    Named("id"),
    Named("slash"),
    Unnamed("''"),
    Unnamed("1"),
    Named("label"),
  ])
}

fn article(n: String) -> String {
  "(article " <> n <> ")"
}
