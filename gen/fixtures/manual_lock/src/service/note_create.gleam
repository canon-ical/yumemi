//// Service note_create ── 覚え書きを 1 件足し、note_edit に宣言した口 `tag` を import して札を入れる(B2b、
//// 2 つ以上の Service が呼ぶ口は 1 つの Service に宣言して他から import する)。

// ★ src/service/note_create.gleam
import gen/allow/note as allow
import gen/draft/note.{type NoteCreated, NoteDraft} as note_draft
import gen/face.{type Face, Api}
import gen/key
import gen/root/note_create.{type Actor, type Root, type Service, Service}
import gen/types/note_body.{type NoteBody}
import gen/types/note_title.{type NoteTitle}
import gen/verb
import gen/verbs/note_edit as edit_mouths
import gleam/option.{None}
import yumemi/effect.{type Effect, Write}
import yumemi/step.{type Start, type Step}

pub const effect: Effect = Write

pub const faces: List(Face) = [Api]

pub type Args {
  Args(title: NoteTitle, body: NoteBody)
}

pub type Error

pub const service: Service(Args, NoteCreated, Error) =
  Service(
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
  use _ <- step.apply(edit_mouths.tag(key.note(created.id), ["new"], None))
  step.done(created)
}
