//// Service note_create ── 覚え書きを 1 件足す。誰でも書ける。id は渡さない(Note の `auto_key`)。
//// 人の確かめ(業者の widget の action `note_create`)を通った要求だけ(0.16.0 B8)。

// ★ src/service/note_create.gleam
import gen/allow/note as allow
import gen/draft/note.{type NoteCreated, NoteDraft} as note_draft
import gen/face.{type Face, Api}
import gen/root/note_create.{type Actor, type Root, type Service, Service}
import gen/types/note_body.{type NoteBody}
import gen/types/note_title.{type NoteTitle}
import gen/verb
import yumemi/effect.{type Effect, Write}
import yumemi/require.{type Requirement, Challenged}
import yumemi/step.{type Start, type Step}

pub const effect: Effect = Write

pub const faces: List(Face) = [Api]

pub const requires: List(Requirement(Args)) = [Challenged(action: "note_create")]

pub type Args {
  Args(title: NoteTitle, body: NoteBody)
}

pub type Error

pub const service: Service(Args, NoteCreated, Error) = Service(
  allow: [
    allow.Clause(who: allow.Anyone, at: allow.AnyPhase, owner: allow.NoOwner),
  ],
  logic: logic,
)

pub fn logic(
  _by: Actor,
  it: Root,
  args: Args,
) -> Step(NoteCreated, Error, Start) {
  use created <- step.apply(
    verb.create_note(NoteDraft(
      title: args.title,
      body: args.body,
      created_at: it.at,
    )),
  )
  step.done(created)
}
