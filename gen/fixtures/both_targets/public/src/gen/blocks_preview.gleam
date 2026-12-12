//// GENERATED from public/src/{layout.gleam,pages/**/page.gleam,blocks/*.gleam} [sha256:530a77c05ebd] — do not edit

import blocks/note
import blocks/status
import gen/out/note_read
import yumemi/front/el
import yumemi/front/html

pub fn view() -> el.Element {
  html.div_([el.attribute("data-yumemi-blocks-preview", "pc")], [
    html.div_([el.attribute("data-yumemi-area", "page")], [
      html.div_([], [
        el.text("blocks/note | of NoteRead | note_read.Out"),
        note.view(
          note_read.Note(id: "id", title: "title", body: "body"),
          note.Arg(id: "preview"),
        ),
      ]),
      html.div_([], [
        el.text("blocks/status | of Nil | Nil"),
        status.view(Nil),
      ]),
    ]),
  ])
}

pub fn render() -> el.Element {
  html.html([], [
    html.head([], []),
    html.body_([], [el.styled(fn() { view() }, "")]),
  ])
}
