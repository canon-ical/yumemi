// ★ src/server.gleam ── 手書きの SQL の verb の口(B2a、0.16.0)。SQL は db/queries/<service>/<query>.sql。
// `yumemi.At` は要求の at、`yumemi.NewKey` は新しい id で、口の引数に出ない。同じ名は Service ごとに別の口
import yumemi/server

pub const verbs: List(server.ManualVerb) = [
  server.ManualVerb(
    service: "note_edit",
    name: "touch",
    query: "touch",
    args: [
      #("id", "NoteId"),
      #("at", "yumemi.At"),
      #("title", "NoteTitle"),
      #("mark", "yumemi.NewKey"),
      #("memo", "Option(String)"),
      #("count", "Int"),
    ],
    lock: False,
    checks: [],
  ),
  server.ManualVerb(
    service: "note_edit",
    name: "stamp",
    query: "stamp",
    args: [#("entry", "yumemi.NewKey"), #("id", "NoteId"), #("at", "yumemi.At")],
    lock: False,
    checks: [],
  ),
  server.ManualVerb(
    service: "note_create",
    name: "stamp",
    query: "stamp",
    args: [#("at", "yumemi.At"), #("entry", "yumemi.NewKey")],
    lock: False,
    checks: [],
  ),
]
