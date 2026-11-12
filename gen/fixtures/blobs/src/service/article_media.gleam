//// Service read ── 記事の媒体の key を返す(yumemi-016-b11a の fixture)。`server.blobs` の `BlobAccess(kind: "article")` が
//// 媒体の読みの口 `/_yumemi/media/article/<slug>/<key>` で閲覧者として走らせ、`images` に key が在るときだけ配る。

// ★ src/service/article_media.gleam
import entity/article
import yumemi/blob.{type Blob}
import yumemi/effect.{type Effect, Read}
import yumemi/step.{type Start, type Step}
import gen/allow/article as allow
import gen/face.{type Face, Public}
import gen/root/article_media.{type Actor, type Root, type Service, Service}
import gen/types/slug.{type Slug}

pub const effect: Effect = Read

pub const faces: List(Face) = [Public]

pub type Args {
  Args(slug: Slug)
}

pub type Out {
  Out(slug: Slug, images: List(Blob))
}

pub type Error

pub const service: Service(Args, Out, Error) = Service(
  allow: [
    allow.Clause(
      who: allow.Anyone,
      at: allow.Only([article.Published]),
      owner: allow.NoOwner,
    ),
  ],
  logic: logic,
)

pub fn logic(_by: Actor, it: Root, _args: Args) -> Step(Out, Error, Start) {
  step.done(Out(slug: it.article.slug, images: []))
}
