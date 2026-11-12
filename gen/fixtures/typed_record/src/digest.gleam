//// アプリの record ── 覚え書きの要約 1 行(B1b の `Read` の returns)。欄の名は SQL の列の名と同じで、欄の型は
//// 写しの表(値型・yumemi の時刻と party・Key(<Entity>) と、その Option・List・Option(List))。`Row` は別名で、
//// returns に書いても同じ record を写す。

// ★ src/digest.gleam
import entity/note.{type Note}
import gen/types/note_id.{type NoteId}
import gen/types/note_rank.{type NoteRank}
import gen/types/note_title.{type NoteTitle}
import gleam/option.{type Option}
import yumemi/er.{type Key}
import yumemi/party.{type PartyId}
import yumemi/time.{type Date, type Datetime}

pub type Digest {
  Digest(
    id: NoteId,
    title: NoteTitle,
    created_at: Datetime,
    words: Int,
    score: Float,
    pinned: Bool,
    tag: Option(String),
    rank: NoteRank,
    related: List(NoteId),
    note: Key(Note),
    seen_on: Option(Date),
    labels: Option(List(String)),
    owner: Option(PartyId),
  )
}

pub type Row =
  Digest
