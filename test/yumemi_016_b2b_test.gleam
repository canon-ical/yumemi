//// 0.16.0 B2b ── 手書きの SQL の verb の口の `lock`・`checks`、写しの表の `Key(<Entity>)` と `List(…)`、B2a のゲート 2 の
//// P1-2・P1-4・P1-5・P2-1。生成・build・偽の要求は `yumemi_016_b2b_check.mjs`(1 行 1 件の ok / NG)。止めは
//// `gen/fixtures/manual_lock` を `build/b2b/<case>/` に写して宣言を 1 か所ずつ替え、生成器の notes を見る。
//// 基点との全 fixture の 1 字比べは便の results。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/manual_verb
import yumemi/gen/stop.{type Note}

@external(javascript, "./yumemi_016_b2b_test_ffi.mjs", "b2b_check")
fn b2b_check() -> String

fn lines_with(prefix: String) -> List(String) {
  b2b_check()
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

pub fn generated_mouths_with_key_and_list_test() {
  all_ok(lines_with("generate: ") |> list.append(lines_with("build: ")), 7)
}

pub fn lock_first_and_checks_after_the_mouth_test() {
  all_ok(lines_with("request: ") |> list.append(lines_with("stage: ")), 8)
}

pub fn failed_check_is_a_business_failure_test() {
  all_ok(lines_with("failure: "), 3)
}

/// lock の文が 2 つ入る要求の deadlock(40P01)は 40001 と同じくやり直す(ゲート 2 の P1-3)
pub fn deadlock_is_retried_test() {
  all_ok(lines_with("retry: "), 1)
}

pub fn mouth_imported_from_another_service_test() {
  all_ok(lines_with("import: "), 1)
}

pub fn header_hash_follows_server_verbs_test() {
  all_ok(lines_with("hash: "), 1)
}

pub fn undeclared_apps_unchanged_test() {
  all_ok(lines_with("unchanged: "), 4)
}

// ── 第 63 条・第 64 条 ────────────────────────────────────────────────────────

const base = "build/b2b"

const server_head =
  "import yumemi/server\n\npub const verbs: List(server.ManualVerb) = [\n"

fn put(path: String, text: String) -> Nil {
  let parts = string.split(path, "/")
  let dir = list.take(parts, list.length(parts) - 1) |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(dir)
  let assert Ok(_) = simplifile.write(path, text)
  Nil
}

/// `gen/fixtures/manual_lock` の写しに `files`(道, 中身)を置き、`gone` の道を消して生成し、notes を返す
fn generate_without(
  name: String,
  files: List(#(String, String)),
  gone: List(String),
) -> List(Note) {
  let dir = base <> "/" <> name
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(base)
  let assert Ok(_) = simplifile.copy_directory("gen/fixtures/manual_lock", dir)
  list.each(files, fn(file) { put(dir <> "/" <> file.0, file.1) })
  list.each(gone, fn(path) {
    let _ = simplifile.delete(dir <> "/" <> path)
    Nil
  })
  let assert Ok(#(_, notes)) = yumemi_gen.generate(dir)
  notes
}

fn generate(name: String, files: List(#(String, String))) -> List(Note) {
  generate_without(name, files, [])
}

fn verbs(rows: List(String)) -> #(String, String) {
  #("src/server.gleam", server_head <> string.join(rows, ",\n") <> "\n]\n")
}

fn row(
  name: String,
  query: String,
  args: String,
  lock: Bool,
  checks: String,
) -> String {
  "  server.ManualVerb(service: \"note_edit\", name: \""
  <> name
  <> "\", query: \""
  <> query
  <> "\", args: ["
  <> args
  <> "], lock: "
  <> case lock {
    True -> "True"
    False -> "False"
  }
  <> ", checks: ["
  <> checks
  <> "])"
}

fn clause(notes: List(Note), number: String) -> List(String) {
  notes
  |> list.filter(fn(note) { string.contains(note.text, article(number)) })
  |> list.map(fn(note) { stop.line(note) })
}

const c63 = "[exit 4 contradiction] server.gleam: "

fn label(name: String) -> String {
  "verbs ManualVerb(service: \"note_edit\", name: \"" <> name <> "\")"
}

pub fn fixture_passes_test() {
  let notes = generate("pass", [])
  clause(notes, "63") |> should.equal([])
  clause(notes, "64") |> should.equal([])
  notes
  |> list.filter(fn(note) { string.contains(note.text, "B2") })
  |> should.equal([])
  stop.worst(notes) |> should.equal(0)
}

pub fn two_locks_in_a_service_test() {
  let notes =
    generate("two_locks", [
      verbs([
        row("hold", "hold", "#(\"note\", \"Key(Note)\")", True, ""),
        row("hold_again", "hold", "#(\"note\", \"Key(Note)\")", True, ""),
      ]),
    ])
  clause(notes, "63")
  |> should.equal([
    c63
      <> label("hold")
      <> " has lock: True twice in the same Service (article 63) — a Service has one statement at the head of its transaction",
    c63
      <> label("hold_again")
      <> " has lock: True twice in the same Service (article 63) — a Service has one statement at the head of its transaction",
  ])
  stop.worst(notes) |> should.equal(4)
}

pub fn check_sql_missing_test() {
  let notes =
    generate("check_sql", [
      verbs([
        row("hold", "hold", "#(\"note\", \"Key(Note)\")", True, "\"nowhere\""),
      ]),
    ])
  clause(notes, "63")
  |> should.equal([
    "[exit 3 missing declaration] server.gleam: "
    <> label("hold")
    <> " checks has no SQL: db/queries/note_edit/nowhere.sql (article 63) — write a statement that uses the verb's $1… from the start and returns the rows to check",
  ])
  stop.worst(notes) |> should.equal(3)
}

pub fn check_name_and_holes_test() {
  let notes =
    generate("check_name", [
      verbs([
        row("hold", "hold", "#(\"note\", \"Key(Note)\")", True, "\"Gone\""),
        // tag_missing は $2 まで使う。口の args は 1 つ
        row(
          "tag",
          "tag",
          "#(\"note\", \"Key(Note)\")",
          False,
          "\"tag_missing\"",
        ),
      ]),
    ])
  clause(notes, "63")
  |> should.equal([
    c63
      <> label("hold")
      <> ": the checks name \"Gone\" cannot be a failure code (article 63) — use a name of lower-case letters, digits and _ (it becomes the business failure code when the check fails)",
    c63
      <> label("tag")
      <> ": checks db/queries/note_edit/tag_missing.sql uses $2 (article 63) — the holes of a check start from the head of the verb's args (1 of them)",
  ])
}

/// 確かめの `$n` は注記と字の外だけを数える(ゲート 2 の P1-2)。★ SQL の頭の注記の `$1 … $2 …` と字の中の `$3` で
/// 数えが増えない
pub fn placeholders_skip_comments_and_strings_test() {
  manual_verb.placeholders(
    "-- ★ 掴んだ行が在るかの確かめ。$1 note の id・$2 札の並び\nSELECT true FROM app.note n WHERE n.id=$1::uuid;",
  )
  |> should.equal(1)
  manual_verb.placeholders(
    "SELECT n.title<>'$3 は字' AND n.body<>'it''s $4' FROM app.note n WHERE n.id=$1::uuid",
  )
  |> should.equal(1)
  manual_verb.placeholders(
    "SELECT /* $5 /* $6 */ $7 */ $$ $8 $$, $tag$ $9 '$tag$ FROM app.note n WHERE n.id=$1::uuid AND n.tags=$2::jsonb",
  )
  |> should.equal(2)
  manual_verb.placeholders("SELECT $1::uuid -- $9\r\n  , $2::int")
  |> should.equal(2)
}

/// 頭の注記に口の args より大きい `$n` を書いた確かめも通り、表の穴の数は本文の `$n` の数
pub fn check_with_comment_and_string_holes_test() {
  let dir = base <> "/check_comment"
  let _ = simplifile.delete(dir)
  let assert Ok(_) = simplifile.create_directory_all(base)
  let assert Ok(_) = simplifile.copy_directory("gen/fixtures/manual_lock", dir)
  let #(path, text) =
    verbs([
      row("hold", "hold", "#(\"note\", \"Key(Note)\")", True, "\"note_seen\""),
    ])
  put(dir <> "/" <> path, text)
  put(
    dir <> "/db/queries/note_edit/note_seen.sql",
    "-- ★ 掴んだ行が在るかの確かめ。$1 note の id・$2 札の並び\nSELECT n.title<>'$3' FROM app.note n WHERE n.id=$1::uuid;\n",
  )
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  clause(notes, "63") |> should.equal([])
  let assert Ok(table) =
    list.find(files, fn(file) { string.ends_with(file.path, "gen/runtime.mjs") })
  string.contains(table.text, "checks:[['note_edit/note_seen','note_seen',1]]")
  |> should.be_true
}

pub fn query_on_root_or_generated_sql_test() {
  let notes =
    generate("foreign", [
      verbs([
        row("hold", "root", "#(\"id\", \"NoteId\")", True, "\"made\""),
      ]),
      #(
        "db/queries/note_edit/made.sql",
        "-- GENERATED from entity.note [sha256:000000000000] — do not edit\nSELECT 1 WHERE $1::uuid IS NOT NULL;\n",
      ),
    ])
  clause(notes, "63")
  |> should.equal([
    c63
      <> label("hold")
      <> " query \"root\" points at the root statement (db/queries/note_edit/root.sql) (article 63) — write the hand-written verb's statement in another file",
    c63
      <> label("hold")
      <> " checks \"made\" points at generated SQL (the first line of db/queries/note_edit/made.sql is -- GENERATED) (article 63) — the generator rewrites generated SQL; write it in a ★ file",
  ])
}

pub fn key_of_an_unknown_entity_test() {
  let notes =
    generate("key_unknown", [
      verbs([
        row(
          "hold",
          "hold",
          "#(\"note\", \"Key(Memo)\"), #(\"ids\", \"List(Option(NoteId))\")",
          True,
          "",
        ),
      ]),
    ])
  let table =
    "String, Int, Float, Bool, yumemi.Datetime, yumemi.Date, yumemi.PartyId, NoteId, NoteTitle, NoteBody, Key(Note); each may be wrapped in Option(…), List(…) or Option(List(…)); also yumemi.At and yumemi.NewKey"
  clause(notes, "63")
  |> should.equal([
    c63
      <> label("hold")
      <> ": the type \"Key(Memo)\" of args note is not in the type table (article 63) — types you can write: "
      <> table,
    c63
      <> label("hold")
      <> ": the type \"List(Option(NoteId))\" of args ids is not in the type table (article 63) — types you can write: "
      <> table,
  ])
}

const types_with =
  "import yumemi/spec.{type Spec, Text, Uuid}

pub const note_id: Spec = Uuid

pub const note_title: Spec = Text(min: 1, max: 80)

pub const note_body: Spec = Text(min: 1, max: 2000)

pub const verb: Spec = Text(min: 1, max: 10)

pub const party_id: Spec = Text(min: 1, max: 40)
"

/// 値型 `Verb` は framework の `Verb` と module `verb` に、app の `PartyId` は `yumemi.PartyId` と重なる
pub fn unqualified_names_overlap_test() {
  let notes =
    generate("overlap", [
      #("src/types.gleam", types_with),
      verbs([
        row(
          "hold",
          "hold",
          "#(\"note\", \"Verb\"), #(\"by\", \"PartyId\"), #(\"party\", \"yumemi.PartyId\")",
          True,
          "",
        ),
      ]),
    ])
  let head =
    c63
    <> "verbs Service \"note_edit\": the generated module src/gen/verbs/note_edit.gleam has overlapping "
  let tail =
    ") (article 63) — rename the value type or Entity, or move the overlapping types to another Service's verbs"
  clause(notes, "63")
  |> should.equal([
    head <> "type name PartyId (gen/types/party_id, yumemi/party" <> tail,
    head <> "type name Verb (gen/types/verb, yumemi/verb" <> tail,
    head <> "module name verb (gen/types/verb, yumemi/verb" <> tail,
  ])
  stop.worst(notes) |> should.equal(4)
}

const c64 = "[exit 4 contradiction] src/gen/key.gleam: "

/// key の値型の型名が `yumemi/er` の `Key`・`yumemi/io` の `Context`(Uuid の key があるとき)と重なる
pub fn key_type_names_overlap_test() {
  let notes =
    generate("key_types", [
      #(
        "src/types.gleam",
        "import yumemi/spec.{type Spec, Text, Uuid}

pub const note_id: Spec = Uuid

pub const note_title: Spec = Text(min: 1, max: 80)

pub const note_body: Spec = Text(min: 1, max: 2000)

pub const key: Spec = Text(min: 1, max: 10)

pub const context: Spec = Uuid
",
      ),
      entity("memo", "Memo", "key", "Key"),
      entity("tally", "Tally", "context", "Context"),
    ])
  clause(notes, "64")
  |> should.equal([
    c64
      <> "the type name Key is shared by yumemi/er, gen/types/key (article 64) — rename the value type of the key",
    c64
      <> "the type name Context is shared by yumemi/io, gen/types/context (article 64) — rename the value type of the key",
  ])
}

/// 第 64 条は key.gleam を出す app(`server.gleam` を宣言した app)だけに当てる(B2a のゲート 2 の P2-1)
pub fn key_names_only_for_declared_apps_test() {
  let clash = [entity("new_note", "NewNote", "note_id", "NoteId")]
  generate("new_x_declared", clash)
  |> clause("64")
  |> should.equal([
    c64
    <> "the function name new_note is shared by new_note, note (article 64) — rename the Entity module",
  ])
  generate_without("new_x_undeclared", clash, ["src/server.gleam"])
  |> clause("64")
  |> should.equal([])
}

const entity_template =
  "import gen/types/KEYMOD.{type KEYTYPE}
import yumemi/verbs

pub type TYPE {
  TYPE(id: KEYTYPE)
}

pub fn key(it: TYPE) -> KEYTYPE {
  it.id
}

pub const collection: String = \"COLLECTION\"

pub const verbs: List(verbs.Rule(Nil)) = []
"

fn entity(
  module: String,
  type_name: String,
  key_module: String,
  key_type: String,
) -> #(String, String) {
  #(
    "src/entity/" <> module <> ".gleam",
    entity_template
      |> string.replace("KEYMOD", key_module)
      |> string.replace("KEYTYPE", key_type)
      |> string.replace("TYPE", type_name)
      |> string.replace("COLLECTION", module <> "s"),
  )
}

fn article(n: String) -> String {
  "(article " <> n <> ")"
}
