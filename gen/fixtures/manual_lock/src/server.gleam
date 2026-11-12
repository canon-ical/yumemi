// ★ src/server.gleam ── 手書きの SQL の verb の口の lock・checks・Key・List(B2b、0.16.0)。
// `hold` は transaction の先頭に置く lock の文で、確かめ `note_gone` を後ろに積む。`tag` は Key と jsonb の並びを渡し、
// 確かめ `tag_missing` を積む。note_create は note_edit の口 `tag` を import して呼ぶ(口は 1 つの Service に宣言する)。
// hook `encode_note_id` は単独の NoteId にも `List(NoteId)` の要素にも通る
import yumemi/server

pub const verbs: List(server.ManualVerb) = [
  server.ManualVerb(
    service: "note_edit",
    name: "tag",
    query: "tag",
    args: [
      #("note", "Key(Note)"),
      #("tags", "List(String)"),
      #("ids", "Option(List(NoteId))"),
      #("at", "yumemi.At"),
    ],
    lock: False,
    checks: ["tag_missing"],
  ),
  server.ManualVerb(
    service: "note_edit",
    name: "hold",
    query: "hold",
    args: [#("note", "Key(Note)")],
    lock: True,
    checks: ["note_gone"],
  ),
]

pub const hooks: List(server.Hook) = [
  server.Hook(name: "encode_note_id", module: "hooks"),
]
