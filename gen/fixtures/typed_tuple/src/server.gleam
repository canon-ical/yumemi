// ★ src/server.gleam ── 行の写しを生成器が書く読み(B1c、0.16.0)。returns が組 `#(…)`(字のままと、別名
// `pair.Labelled`)。組は列の位置で写し、欄の型は record の欄と同じ写しの表(値型・Option・List・Key・時刻・party)。
// 組の欄の `Option` の import は生成器が入れる
import yumemi/server

pub const reads: List(server.ManualRead) = [
  server.Read(
    service: "note_pairs",
    query: "counts",
    args: [#("title", "Option(NoteTitle)")],
    returns: "List(#(NoteId, NoteTitle, Int))",
    imports: [
      "gen/types/note_id.{type NoteId}",
      "gen/types/note_title.{type NoteTitle}",
    ],
  ),
  server.Read(
    service: "note_pairs",
    query: "labelled",
    args: [],
    returns: "Option(pair.Labelled)",
    imports: ["pair"],
  ),
  server.Read(
    service: "note_pairs",
    query: "summary",
    args: [],
    returns: "#(Int, Option(Datetime), Bool, Float)",
    imports: ["yumemi/time.{type Datetime}"],
  ),
  server.Read(
    service: "note_pairs",
    query: "owners",
    args: [],
    returns: "List(#(Key(Note), Date, Option(PartyId), NoteRank))",
    imports: [
      "entity/note.{type Note}",
      "gen/types/note_rank.{type NoteRank}",
      "yumemi/er.{type Key}",
      "yumemi/party.{type PartyId}",
      "yumemi/time.{type Date}",
    ],
  ),
  server.Read(
    service: "note_pairs",
    query: "everything",
    args: [],
    returns: "List(#(String, Int))",
    imports: [],
  ),
]

pub const storage: List(server.Storage) = [
  server.Column(entity: "note", property: "body", column: "body_text"),
]

pub const hooks: List(server.Hook) = [
  server.Hook(name: "encode_note_id", module: "hooks"),
]

pub const roots: List(server.RootShape) = [
  server.Rootless(service: "note_pairs"),
]
