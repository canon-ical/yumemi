//// GENERATED from src/service/note_read.gleam [sha256:8299e258ad28] — do not edit

import gleam/dynamic/decode

pub type NoteId =
  String

pub type NoteTitle =
  String

pub type NoteBody =
  String

pub type Note {
  Note(id: NoteId, title: NoteTitle, body: NoteBody)
}

pub type Out =
  Note

pub fn decoder() -> decode.Decoder(Out) {
  decode.field("id", decode.string, fn(id) {
    decode.field("title", decode.string, fn(title) {
      decode.field("body", decode.string, fn(body) {
        decode.success(Note(id: id, title: title, body: body))
      })
    })
  })
}
