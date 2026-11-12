//// Service note_list ── 題で絞った覚え書きの並び、渡した id のうち新しい 1 件、鍵の 1 件を、型から写す読み
//// (`server.reads` の `Read`、B1a)で引く。

// ★ src/service/note_list.gleam
import entity/note
import gen/allow/note as allow
import gen/face.{type Face, Api}
import gen/key
import gen/reads/note_list as reads
import gen/root/note_list.{type Actor, type Root, type Service, Service}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}
import gleam/option.{type Option}
import yumemi/effect.{type Effect, Read}
import yumemi/step.{type Start, type Step}

pub const effect: Effect = Read

pub const faces: List(Face) = [Api]

pub type Args {
  Args(id: NoteId, title: Option(NoteTitle))
}

pub type Out {
  Out(recent: List(note.Note), latest: Option(note.Note), one: note.Note)
}

pub type Error

pub const service: Service(Args, Out, Error) = Service(
  allow: [
    allow.Clause(who: allow.Anyone, at: allow.AnyPhase, owner: allow.NoOwner),
  ],
  logic: logic,
)

pub fn logic(_by: Actor, it: Root, args: Args) -> Step(Out, Error, Start) {
  use recent <- reads.recent(title: args.title)
  use latest <- reads.latest(ids: [args.id], after: it.at)
  use one <- reads.one(note: key.note(args.id))
  step.done(Out(recent: recent, latest: latest, one: one))
}
