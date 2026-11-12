//// Service note_wake ── 起床(`server.wakes`)が System として、題が pending の覚え書きの題を woken に替える。

// ★ src/service/note_wake.gleam
import gen/allow/note as allow
import gen/face.{type Face}
import gen/root/note_wake.{type Root, type Service, Service}
import gen/types/note_id.{type NoteId}
import gen/types/note_title
import gen/verb
import yumemi/effect.{type Effect, Write}
import yumemi/step.{type Start, type Step}

pub const effect: Effect = Write

pub const faces: List(Face) = []

pub type Args {
  Args(id: NoteId)
}

pub type Out {
  Out(id: NoteId)
}

pub type Error

pub const service: Service(Args, Out, Error) = Service(
  allow: [
    allow.Clause(who: allow.System, at: allow.AnyPhase, owner: allow.NoOwner),
  ],
  logic: logic,
)

pub fn logic(_by: allow.SystemActor, it: Root, _args: Args) -> Step(Out, Error, Start) {
  let assert Ok(woken) = note_title.parse("woken")
  use _ <- step.apply(verb.retitle_note(it.note.id, woken))
  step.done(Out(id: it.note.id))
}
