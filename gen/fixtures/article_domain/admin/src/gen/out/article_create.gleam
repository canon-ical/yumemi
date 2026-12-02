//// GENERATED from src/article/create.gleam [sha256:dd63a517cd54] — 手で編集しない

pub type Slug =
  String

pub type Phase {
  Draft
  Scheduled
  Published
  Retracted
}

pub type Out {
  Out(slug: Slug, phase: Phase)
}
