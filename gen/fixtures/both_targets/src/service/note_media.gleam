//// Service note_media ── 覚え書きの媒体の key を返す。`server.blobs` の `BlobAccess(kind: "note")` が媒体の読みの口
//// `/api/_yumemi/media/note/<id>/<key>` で閲覧者として走らせ、`images` に key が在るときだけ配る。key は `cover.png` に決め打ち。

// ★ src/service/note_media.gleam
import gen/allow/note as allow
import gen/face.{type Face, Public}
import gen/root/note_media.{type Actor, type Root, type Service, Service}
import gen/types/note_id.{type NoteId}
import yumemi/blob.{type Blob}
import yumemi/effect.{type Effect, Read}
import yumemi/step.{type Start, type Step}

pub const effect: Effect = Read

pub const faces: List(Face) = [Public]

pub type Args {
  Args(id: NoteId)
}

pub type Out {
  Out(id: NoteId, images: List(Blob))
}

pub type Error

pub const service: Service(Args, Out, Error) = Service(
  allow: [
    allow.Clause(who: allow.Anyone, at: allow.AnyPhase, owner: allow.NoOwner),
  ],
  logic: logic,
)

pub fn logic(_by: Actor, it: Root, _args: Args) -> Step(Out, Error, Start) {
  let assert Ok(cover) = blob.parse("cover.png")
  step.done(Out(id: it.note.id, images: [cover]))
}
