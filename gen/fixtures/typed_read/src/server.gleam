// ★ src/server.gleam ── 行の写しを生成器が書く読み(B1a、0.16.0)。returns の 3 つの形(List・Option・1 行)を 1 つずつ。
// 本文の列は `body_text`(`Column`)で、写しは codec の Entity の decoder が列の名で引く。`one` は `SELECT n.*` で、
// 列の揃いは runtime が見る。hook `encode_note_id` は `List(NoteId)` の要素にも通る。`imports` は returns の Entity の
// module だけ ── args の型と `Option` の import は生成器が入れる
import yumemi/server

pub const reads: List(server.ManualRead) = [
  server.Read(
    service: "note_list",
    query: "recent",
    args: [#("title", "Option(NoteTitle)")],
    returns: "List(note.Note)",
    imports: ["entity/note"],
  ),
  server.Read(
    service: "note_list",
    query: "latest",
    args: [#("ids", "List(NoteId)"), #("after", "yumemi.Datetime")],
    returns: "Option(note.Note)",
    imports: ["entity/note"],
  ),
  server.Read(
    service: "note_list",
    query: "one",
    args: [#("note", "Key(Note)")],
    returns: "note.Note",
    imports: ["entity/note"],
  ),
]

pub const storage: List(server.Storage) = [
  server.Column(entity: "note", property: "body", column: "body_text"),
]

pub const hooks: List(server.Hook) = [
  server.Hook(name: "encode_note_id", module: "hooks"),
]

// Args の id は鍵の 1 件の読みに渡すだけで、root の行は持たない
pub const roots: List(server.RootShape) = [server.Rootless(service: "note_list")]
