//// GENERATED from entity declarations [sha256:ee800727ee5e] — do not edit

import gen/draft/note as draft_note
import gen/types/note_body.{type NoteBody}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}
import yumemi/io.{type Context, type Promise}
import yumemi/verb.{type Verb}

@external(javascript, "./operations_ffi.mjs", "stage")
fn stage(ctx: Context, name: String, input: a) -> Promise(b)

pub fn create_note(
  input: draft_note.NoteDraft,
) -> Verb(draft_note.NoteCreated) {
  verb.staged(fn(ctx) { stage(ctx, "create_note", input) })
}

pub fn update_note_body(id: NoteId, body: NoteBody) -> Verb(Nil) {
  verb.staged(fn(ctx) { stage(ctx, "update_note_body", #(id, body)) })
}

pub fn retitle_note(id: NoteId, title: NoteTitle) -> Verb(Nil) {
  verb.staged(fn(ctx) { stage(ctx, "retitle_note", #(id, title)) })
}

pub fn delete_note(id: NoteId) -> Verb(Nil) {
  verb.staged(fn(ctx) { stage(ctx, "delete_note", id) })
}
