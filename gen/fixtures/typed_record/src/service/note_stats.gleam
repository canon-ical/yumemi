//// Service note_stats ── 覚え書きの要約の並び・最新の要約・数・題の並び・最初の題・最新の時刻を、型から写す読み
//// (`server.reads` の `Read`、B1b)で引く。

// ★ src/service/note_stats.gleam
import digest.{type Digest}
import gen/allow/note as allow
import gen/face.{type Face, Api}
import gen/reads/note_stats as reads
import gen/root/note_stats.{type Actor, type Root, type Service, Service}
import gen/types/note_id.{type NoteId}
import gen/types/note_title.{type NoteTitle}
import gleam/option.{type Option}
import yumemi/effect.{type Effect, Read}
import yumemi/step.{type Start, type Step}
import yumemi/time.{type Datetime}

pub const effect: Effect = Read

pub const faces: List(Face) = [Api]

pub type Args {
  Args(id: NoteId, title: Option(NoteTitle))
}

pub type Out {
  Out(
    digests: List(Digest),
    latest: Option(Digest),
    count: Int,
    titles: List(NoteTitle),
    first_title: Option(NoteTitle),
    newest: Datetime,
  )
}

pub type Error

pub const service: Service(Args, Out, Error) =
  Service(
    allow: [
      allow.Clause(who: allow.Anyone, at: allow.AnyPhase, owner: allow.NoOwner),
    ],
    logic: logic,
  )

pub fn logic(_by: Actor, _it: Root, args: Args) -> Step(Out, Error, Start) {
  use digests <- reads.digests(title: args.title)
  use latest <- reads.latest_digest()
  use count <- reads.count()
  use titles <- reads.titles(ids: [args.id])
  use first_title <- reads.first_title()
  use newest <- reads.newest()
  step.done(Out(
    digests: digests,
    latest: latest,
    count: count,
    titles: titles,
    first_title: first_title,
    newest: newest,
  ))
}
