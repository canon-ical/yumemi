//// Service note_pairs ── 題ごとの数・ラベルの組・要約の組・持ち主の組・表の全部の列を、型から写す読み
//// (`server.reads` の `Read`、組 `#(…)`、B1c)で引く。

// ★ src/service/note_pairs.gleam
import entity/note.{type Note}
import gen/allow/note as allow
import gen/face.{type Face, Api}
import gen/reads/note_pairs as reads
import gen/root/note_pairs.{type Actor, type Root, type Service, Service}
import gen/types/note_id.{type NoteId}
import gen/types/note_rank.{type NoteRank}
import gen/types/note_title.{type NoteTitle}
import gleam/option.{type Option}
import pair
import yumemi/effect.{type Effect, Read}
import yumemi/er.{type Key}
import yumemi/party.{type PartyId}
import yumemi/step.{type Start, type Step}
import yumemi/time.{type Date, type Datetime}

pub const effect: Effect = Read

pub const faces: List(Face) = [Api]

pub type Args {
  Args(id: NoteId, title: Option(NoteTitle))
}

pub type Out {
  Out(
    counts: List(#(NoteId, NoteTitle, Int)),
    labelled: Option(pair.Labelled),
    summary: #(Int, Option(Datetime), Bool, Float),
    owners: List(#(Key(Note), Date, Option(PartyId), NoteRank)),
    everything: List(#(String, Int)),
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
  use counts <- reads.counts(title: args.title)
  use labelled <- reads.labelled()
  use summary <- reads.summary()
  use owners <- reads.owners()
  use everything <- reads.everything()
  step.done(Out(
    counts: counts,
    labelled: labelled,
    summary: summary,
    owners: owners,
    everything: everything,
  ))
}
