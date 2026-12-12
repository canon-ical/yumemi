//// GENERATED from public/src/blocks/note.gleam [sha256:c8a6749f1a8f] — do not edit

import gen/out/note_read
import gleam/string
import yumemi/front/el
import yumemi/front/html

pub type In =
  note_read.Out

pub fn view(it: In) -> el.Element {
  html.div_([], [
    el.text("id" <> ": " <> string.inspect(it.id)),
    el.text("title" <> ": " <> string.inspect(it.title)),
    el.text("body" <> ": " <> string.inspect(it.body)),
  ])
}
