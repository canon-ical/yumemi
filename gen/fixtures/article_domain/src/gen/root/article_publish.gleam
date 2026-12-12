//// GENERATED from service.article_publish [sha256:0ce1e84849db] — do not edit

import article
import gen/allow/article as allow
import staff
import yumemi/step
import yumemi/time.{type Datetime}

pub type Root {
  Root(
    article: article.Article,
    phase: article.Phase,
    at: Datetime,
    seed: String,
  )
}

pub type Service(args, out, err) {
  Service(
    allow: List(allow.Clause),
    logic: fn(staff.Staff, Root, args) -> step.Step(out, err, step.Start),
  )
}
