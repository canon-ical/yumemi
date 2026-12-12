//// GENERATED from entity.note [sha256:ee800727ee5e] — do not edit

import gen/types/note_body.{type NoteBody}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}

pub type NoteDraft {
  NoteDraft(title: NoteTitle, body: NoteBody)
}

pub type NoteCreated {
  NoteCreated(id: NoteId, title: NoteTitle, body: NoteBody)
}
