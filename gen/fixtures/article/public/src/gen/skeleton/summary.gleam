//// GENERATED from public/src/blocks/summary.gleam [sha256:f6d93a54bcf3] — do not edit

import gen/out/article_read
import gleam/string
import yumemi/front/el
import yumemi/front/html

pub type In =
  article_read.Out

pub fn view(it: In) -> el.Element {
  html.div_([], [
    el.text("article" <> ": " <> string.inspect(it.article)),
    el.text("category" <> ": " <> string.inspect(it.category)),
    el.text("tags" <> ": " <> string.inspect(it.tags)),
    el.text("theme" <> ": " <> string.inspect(it.theme)),
  ])
}
