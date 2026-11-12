//// Entity Note ── 覚え書き 1 件。主体も相も持たない。id は作るときに実行側が採番する(`auto_key`)。

// ★ src/entity/note.gleam
import gen/types/note_body.{type NoteBody}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}
import yumemi/verbs

pub type Note {
  Note(id: NoteId, title: NoteTitle, body: NoteBody)
}

pub fn key(it: Note) -> NoteId {
  it.id
}

pub const collection: String = "notes"

pub const auto_key: List(String) = ["id"]

pub const verbs: List(verbs.Rule(Nil)) = [
  verbs.Update(name: "retitle", fields: ["title"], at: verbs.AnyPhase),
]
