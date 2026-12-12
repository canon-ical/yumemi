//// GENERATED from src/service/note_media.gleam [sha256:29343a6d9251] — do not edit

import yumemi/blob.{type Blob}

pub type NoteId =
  String

pub type Out {
  Out(id: NoteId, images: List(Blob))
}
