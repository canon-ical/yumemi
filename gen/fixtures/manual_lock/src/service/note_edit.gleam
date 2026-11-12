//// Service note_edit ── 覚え書きの題と本文を直し、札を 1 行入れて確かめ、最後に行を掴む口を呼ぶ(B2b)。
//// 掴む口 `hold` は Logic の最後に呼んでも transaction の先頭に積まれる。

// ★ src/service/note_edit.gleam
import gen/allow/note as allow
import gen/face.{type Face, Api}
import gen/key
import gen/root/note_edit.{type Actor, type Root, type Service, Service}
import gen/types/note_body.{type NoteBody}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}
import gen/verb
import gen/verbs/note_edit as manual
import gleam/option.{None, Some}
import yumemi/effect.{type Effect, Write}
import yumemi/step.{type Start, type Step}

pub const effect: Effect = Write

pub const faces: List(Face) = [Api]

pub type Args {
  Args(id: NoteId, title: NoteTitle, body: NoteBody)
}

pub type Out {
  Out(id: NoteId)
}

pub type Error

pub const service: Service(Args, Out, Error) =
  Service(
    allow: [
      allow.Clause(who: allow.Anyone, at: allow.AnyPhase, owner: allow.NoOwner),
    ],
    logic: logic,
  )

pub fn logic(_by: Actor, it: Root, args: Args) -> Step(Out, Error, Start) {
  let note = key.note(it.note.id)
  use _ <- step.apply(verb.edit_note(it.note.id, args.title, args.body))
  use _ <- step.apply(manual.tag(note, ["red", "blue"], Some([it.note.id])))
  use _ <- step.apply(manual.tag(note, [], None))
  use _ <- step.apply(manual.hold(note))
  step.done(Out(id: it.note.id))
}
