//// GENERATED from src/service/note_create.gleam [sha256:976217ad4839] — 手で編集しない

pub type NoteId =
  String

pub type NoteTitle =
  String

pub type NoteBody =
  String

pub type NoteCreated {
  NoteCreated(id: NoteId, title: NoteTitle, body: NoteBody)
}

pub type Out =
  NoteCreated
