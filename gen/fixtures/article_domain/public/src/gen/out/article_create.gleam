//// GENERATED from src/article/create.gleam [sha256:dd63a517cd54] — do not edit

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
