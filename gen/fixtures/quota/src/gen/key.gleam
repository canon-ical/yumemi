//// GENERATED from entity declarations [sha256:947a509f0f1c] — do not edit

import entity/note
import gen/types/note_id.{type NoteId}
import yumemi/er.{type Key}
import yumemi/io.{type Context, type Promise}

@external(javascript, "./operations_ffi.mjs", "new_id")
fn seeded_new_id(context: Context, scalar: String) -> Promise(id)

pub fn note(id: NoteId) -> Key(note.Note) {
  er.key(note_id.to_string(id))
}

pub fn new_note() -> fn(Context) -> Promise(NoteId) {
  fn(context) { seeded_new_id(context, "note_id") }
}
