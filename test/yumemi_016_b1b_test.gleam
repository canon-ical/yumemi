//// 0.16.0 B1b ── 行の写しを生成器が書く読み(`server.reads` の `Read`、returns がアプリの record と値型)、第 68 条の
//// B1b の行、組の B1c の待ちの行、読みどうしの import の束ね(B1a のゲート 2 の P1-2)、SELECT の列の名の読み(同 P1-3)。
//// 生成・build・偽の要求は `yumemi_016_b1b_check.mjs`(1 行 1 件の ok / NG)。止めは `gen/fixtures/typed_record` を
//// `build/b1b/<case>/` に写して宣言・SQL を 1 か所ずつ替え、生成器の notes を見る。基点との全 fixture の 1 字比べは便の results。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/typed_read.{Named, Star, Unnamed}
import yumemi/gen/stop.{type Note}

@external(javascript, "./yumemi_016_b1b_test_ffi.mjs", "b1b_check")
fn b1b_check() -> String

fn lines_with(prefix: String) -> List(String) {
  b1b_check()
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
  all_ok(
    lines_with("generate: ")
      |> list.append(lines_with("build: "))
      |> list.append(lines_with("hash: ")),
    7,
  )
}

pub fn requests_copy_records_and_values_test() {
  all_ok(lines_with("request: "), 5)
}

pub fn none_single_and_columns_test() {
  all_ok(
    lines_with("none: ")
      |> list.append(lines_with("single: "))
      |> list.append(lines_with("columns: ")),
    5,
  )
}

/// Option でない欄・素の値型の列・並びの要素の NULL は、欄か列の位置を名指して 503(B1c、B1b のゲート 2 の P1-1)
pub fn nulls_fail_naming_the_field_test() {
  all_ok(lines_with("null: "), 6)
}

/// B1a のゲート 2 の P1-2:全部の読みを `ManualRead` に戻しても、同じ module の import を 1 行へ束ねて build が通る
pub fn every_read_back_to_manual_read_builds_test() {
  all_ok(lines_with("back: "), 2)
}

pub fn undeclared_apps_unchanged_test() {
  all_ok(lines_with("unchanged: "), 3)
}

// ── 第 68 条・B1c ─────────────────────────────────────────────────────────────

const base = "build/b1b"

const server_head =
  "import yumemi/server\n\npub const reads: List(server.ManualRead) = [\n"

const server_tail =
  "\n]\n\npub const storage: List(server.Storage) = [server.Column(entity: \"note\", property: \"body\", column: \"body_text\")]\n\npub const hooks: List(server.Hook) = [server.Hook(name: \"encode_note_id\", module: \"hooks\")]\n\npub const roots: List(server.RootShape) = [server.Rootless(service: \"note_stats\")]\n"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

/// `gen/fixtures/typed_record` の写しに `files`(道, 中身)を置いて生成し、notes を返す
fn generate(name: String, files: List(#(String, String))) -> List(Note) {
  let dir = base <> "/" <> name
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(base)
  let assert Ok(_) = simplifile.copy_directory("gen/fixtures/typed_record", dir)
  list.each(files, fn(file) { put(dir <> "/" <> file.0, file.1) })
  let assert Ok(#(_, notes)) = yumemi_gen.generate(dir)
  notes
}

fn reads(rows: List(String)) -> #(String, String) {
  #("src/server.gleam", server_head <> string.join(rows, ",\n") <> server_tail)
}

fn row(query: String, returns: String, imports: String) -> String {
  "  server.Read(service: \"note_stats\", query: \""
  <> query
  <> "\", args: [], returns: \""
  <> returns
  <> "\", imports: ["
  <> imports
  <> "])"
}

fn sql(query: String, text: String) -> #(String, String) {
  #("db/queries/note_stats/" <> query <> ".sql", text)
}

fn clause(notes: List(Note), number: String) -> List(String) {
  notes
  |> list.filter(fn(note) { string.contains(note.text, article(number)) })
  |> list.map(fn(note) { stop.line(note) })
}

fn waiting(notes: List(Note)) -> List(String) {
  notes
  |> list.filter(fn(note) { string.contains(note.text, "0.16.0 flight B1") })
  |> list.map(fn(note) { stop.line(note) })
}

const c68 = "[exit 4 contradiction] server.gleam: "

fn label(query: String) -> String {
  "reads Read(service: \"note_stats\", query: \"" <> query <> "\")"
}

fn back(query: String, returns: String, imports: String) -> String {
  "move the mapping to ★ with a one-line rewrite: server.ManualRead(service: \"note_stats\", query: \""
  <> query
  <> "\", args: [], returns: \""
  <> returns
  <> "\", imports: ["
  <> imports
  <> "], hook: \"read_note_stats_"
  <> query
  <> "\") (add Hook(name: \"read_note_stats_"
  <> query
  <> "\", …) to hooks and write it in ★)"
}

pub fn fixture_passes_test() {
  let notes = generate("pass", [])
  clause(notes, "68") |> should.equal([])
  waiting(notes) |> should.equal([])
  stop.worst(notes) |> should.equal(0)
}

const odd_module =
  "//// 写せない欄の record
import gen/types/note_id.{type NoteId}

pub type Inner {
  Inner(a: Int)
}

pub type Kind {
  Small
  Big
}

pub type Bad {
  Bad(id: NoteId, inner: Inner, kind: Kind, pair: #(Int, Int), nested: List(List(Int)))
}

pub type Pair =
  #(Int, Int)
"

/// record の欄が入れ子の record・sum・組・2 段の包みなら、欄ごとに名指して exit 4、`ManualRead` に戻す 1 行を添える
pub fn unwritable_fields_test() {
  let notes =
    generate("fields", [
      #("src/odd.gleam", odd_module),
      reads([row("bad", "List(odd.Bad)", "\"odd\"")]),
      sql("bad", "SELECT 1 AS id FROM app.note;\n"),
    ])
  let field = fn(name, type_) {
    c68
    <> label("bad")
    <> ": in returns, the type "
    <> type_
    <> " of field "
    <> name
    <> " of record odd.Bad cannot be mapped (mapped are value types, yumemi time and party, Key(<Entity>), and their Option(…), List(…) and Option(List(…)); nested records, sums, tuples and Entities are not) (article 68) — "
    <> back("bad", "List(odd.Bad)", "\"odd\"")
  }
  clause(notes, "68")
  |> should.equal([
    field("inner", "Inner"),
    field("kind", "Kind"),
    field("pair", "#(Int, Int)"),
    field("nested", "List(List(Int))"),
  ])
  stop.worst(notes) |> should.equal(4)
}

/// returns が sum・中に包みを持つ・module が imports に無い型なら、理由を添えて exit 4
pub fn unwritable_returns_test() {
  let notes =
    generate("returns", [
      #("src/odd.gleam", odd_module),
      reads([
        row("kind", "odd.Kind", "\"odd\""),
        row("nested", "Option(List(Int))", ""),
        row("unknown", "List(gone.Thing)", ""),
      ]),
      sql("kind", "SELECT 1;\n"),
      sql("nested", "SELECT 1;\n"),
      sql("unknown", "SELECT 1;\n"),
    ])
  clause(notes, "68")
  |> should.equal([
    c68
      <> label("kind")
      <> ": returns \"odd.Kind\" cannot be mapped from its type: Kind is a sum with 2 or more constructors (article 68) — "
      <> back("kind", "odd.Kind", "\"odd\""),
    c68
      <> label("nested")
      <> ": returns \"Option(List(Int))\" cannot be mapped from its type: only one outer List(…) or Option(…) wrapper (an inner Option or List is not mapped) (article 68) — "
      <> back("nested", "Option(List(Int))", "\"gleam/option.{type Option}\""),
    c68
      <> label("unknown")
      <> ": returns \"List(gone.Thing)\" cannot be mapped from its type: the module of type gone.Thing is not in imports (article 68) — "
      <> back("unknown", "List(gone.Thing)", ""),
  ])
}

/// 組は字の `#(…)` でも別名(`pub type Pair = #(Int, Int)`)でも便 B1c で入った ── 待ちの行は出ない
pub fn tuples_generate_test() {
  let notes =
    generate("tuples", [
      #("src/odd.gleam", odd_module),
      reads([
        row("pairs", "List(#(String, Int))", ""),
        row("aliased", "List(odd.Pair)", "\"odd\""),
      ]),
      sql("pairs", "SELECT 'a' AS label, 1 AS n;\n"),
      sql("aliased", "SELECT 1 AS a, 2 AS b;\n"),
    ])
  waiting(notes) |> should.equal([])
  clause(notes, "68") |> should.equal([])
  stop.worst(notes) |> should.equal(0)
}

/// 値型の読みは 1 列で写す。SELECT の列が 2 つ以上なら exit 4(名の無い式の 1 列は通る)
pub fn value_read_takes_one_column_test() {
  let notes =
    generate("width", [
      sql("count", "SELECT count(*), 1 AS other FROM app.note;\n"),
    ])
  clause(notes, "68")
  |> should.equal([
    c68
    <> label("count")
    <> ": db/queries/note_stats/count.sql SELECTs 2 columns (article 68) — value type returns \"Int\" is mapped from one column; use one column, or "
    <> back("count", "Int", ""),
  ])
}

/// SELECT の列と record の欄の名の食い違い。欠けた欄と余った列を別の行で名指す
pub fn record_columns_differ_test() {
  let notes =
    generate("columns", [
      sql(
        "digests",
        "SELECT n.id, n.title, n.created_at, n.words, n.score, n.pinned, n.tag, n.rank, n.related, n.note, n.seen_on, n.owner, n.body\nFROM app.note n WHERE $1::text IS NULL;\n",
      ),
    ])
  let to_back =
    back("digests", "List(digest.Row)", "")
    |> string.replace(
      "args: [], returns: \"List(digest.Row)\", imports: []",
      "args: [#(\"title\", \"Option(NoteTitle)\")], returns: \"List(digest.Row)\", imports: [\"digest\", \"gleam/option.{type Option}\", \"gen/types/note_title.{type NoteTitle}\"]",
    )
  clause(notes, "68")
  |> should.equal([
    c68
      <> label("digests")
      <> ": the SELECT of db/queries/note_stats/digests.sql lacks columns for the fields of record digest.Digest: labels (article 68) — add the columns, or "
      <> to_back,
    c68
      <> label("digests")
      <> ": the SELECT of db/queries/note_stats/digests.sql has columns that are not fields of record digest.Digest: body (article 68) — remove the columns, or "
      <> to_back,
  ])
}

// ── SELECT の列の名(B1a のゲート 2 の P1-3)────────────────────────────────────────

fn names(sql: String) -> List(typed_read.Column) {
  let assert Ok(columns) = typed_read.select_columns(sql)
  columns
}

/// 深さ 0 の `IS [NOT] DISTINCT FROM` の FROM で列の並びを切らない
pub fn is_distinct_from_test() {
  names(
    "SELECT a IS DISTINCT FROM b AS same, c IS NOT DISTINCT FROM d AS other FROM t",
  )
  |> should.equal([Named("same"), Named("other")])
}

/// 空白を含む `::型`(`double precision`・`timestamp [(n)] with[out] time zone`・`character varying(n)`)
pub fn spaced_casts_test() {
  names(
    "SELECT n.x::double precision, n.y::timestamp with time zone, n.z::timestamp(3) without time zone, n.w::character varying(20) FROM t",
  )
  |> should.equal([Named("x"), Named("y"), Named("z"), Named("w")])
}

/// `CAST(… AS …)` は中の列の名(外に AS の無い別名があればその名)
pub fn cast_test() {
  names(
    "SELECT CAST(n.x AS text), CAST(n.y AS double precision), CAST(n.z AS int) label FROM t",
  )
  |> should.equal([Named("x"), Named("y"), Named("label")])
}

/// 式に AS の無い別名(式の終わりの後の名)。演算子の後の名・名にならない語は別名でない
pub fn bare_alias_test() {
  names(
    "SELECT upper(n.x) label, count(*) total, CASE WHEN a THEN 1 ELSE 2 END kind, a + b, NOT flag, x IS NULL FROM t",
  )
  |> should.equal([
    Named("label"),
    Named("total"),
    Named("kind"),
    Unnamed("a + b"),
    Unnamed("NOT flag"),
    Unnamed("x IS NULL"),
  ])
}

/// 空白・`,`・`'`・`--`・`""` を含む引用の名で列を割らない
pub fn quoted_names_test() {
  names(
    "SELECT n.a AS \"a b\", n.b AS \"x,y\", n.c AS \"it's\", n.d AS \"p--q\", n.\"we\"\"ird\" FROM t",
  )
  |> should.equal([
    Named("a b"),
    Named("x,y"),
    Named("it's"),
    Named("p--q"),
    Named("we\"ird"),
  ])
}

/// 基点(B1a)で通っていた形:`SELECT DISTINCT *` は `*`(FROM で切る)、字に AS を付けた列はその名(柏木のゲート 2 の P2)
pub fn distinct_star_and_literal_alias_test() {
  names("SELECT DISTINCT * FROM t WHERE a IS DISTINCT FROM b")
  |> should.equal([Star])
  names("SELECT 'note' AS kind, $$x$$ AS raw, n.id FROM t")
  |> should.equal([Named("kind"), Named("raw"), Named("id")])
}

/// import の束ねは module と入る名の組ごと ── 同じ名の 2 行(build が落ちる)は 1 行へ、別名の違う行(警告で通る)は
/// 束ねずに残す(柏木のゲート 2 の P2)
pub fn merge_imports_keeps_other_aliases_test() {
  typed_read.merge_imports([
    "entity/note", "entity/note.{type Note}", "entity/note as n",
    "gleam/option.{type Option}", "gleam/option.{None, Some}",
  ])
  |> should.equal([
    "entity/note.{type Note}", "entity/note as n",
    "gleam/option.{type Option, None, Some}",
  ])
}

fn article(n: String) -> String {
  "(article " <> n <> ")"
}
