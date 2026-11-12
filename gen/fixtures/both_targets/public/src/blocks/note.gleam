//// Note Block ── note_read の Out(覚え書き)の題と本文だけを描く純粋な view。
import gen/out/note_read
import yumemi/front/el

pub type In =
  note_read.Out

pub type Arg {
  Arg(id: String)
}

pub fn view(it: In, arg: Arg) -> el.Element {
  el.fragment([
    el.text("note " <> arg.id <> ": "),
    el.text(it.title),
    el.text(" / "),
    el.text(it.body),
  ])
}
