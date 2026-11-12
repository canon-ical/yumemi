// ★ src/server.gleam ── 行の写しを生成器が書く読み(B1b、0.16.0)。returns がアプリの record(`digest.Digest`、別名
// `digest.Row` も)と値型(素の型・Option(値型)・List(値型))。record は欄の名で列を引き、値型は 1 列を写す。
// `imports` は returns の綴りが要る import だけ ── args の型と `Option` の import は生成器が入れる
import yumemi/server

pub const reads: List(server.ManualRead) = [
  server.Read(
    service: "note_stats",
    query: "digests",
    args: [#("title", "Option(NoteTitle)")],
    returns: "List(digest.Row)",
    imports: ["digest"],
  ),
  server.Read(
    service: "note_stats",
    query: "latest_digest",
    args: [],
    returns: "Option(Digest)",
    imports: ["digest.{type Digest}"],
  ),
  server.Read(
    service: "note_stats",
    query: "count",
    args: [],
    returns: "Int",
    imports: [],
  ),
  server.Read(
    service: "note_stats",
    query: "titles",
    args: [#("ids", "List(NoteId)")],
    returns: "List(NoteTitle)",
    imports: ["gen/types/note_title.{type NoteTitle}"],
  ),
  server.Read(
    service: "note_stats",
    query: "first_title",
    args: [],
    returns: "Option(note_title.NoteTitle)",
    imports: ["gen/types/note_title"],
  ),
  server.Read(
    service: "note_stats",
    query: "newest",
    args: [],
    returns: "Datetime",
    imports: ["yumemi/time.{type Datetime}"],
  ),
]

pub const storage: List(server.Storage) = [
  server.Column(entity: "note", property: "body", column: "body_text"),
]

pub const hooks: List(server.Hook) = [
  server.Hook(name: "encode_note_id", module: "hooks"),
]

pub const roots: List(server.RootShape) = [
  server.Rootless(service: "note_stats"),
]
