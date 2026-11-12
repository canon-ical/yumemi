//// GENERATED from entity.tag [sha256:8b283d62177c] — 手で編集しない

import entity/tag as entity_tag
import gen/types/tag_name.{type TagName}
import gleam/option.{type Option}
import yumemi/blob.{type Blob}

pub type TagDraft {
  TagDraft(
    name: TagName,
    icon: Blob,
    gallery: List(Blob),
    thumb: Option(Blob),
    cover: entity_tag.Cover,
    covers: List(entity_tag.Cover),
    banner: Option(Banner),
  )
}

pub type TagCreated {
  TagCreated(
    name: TagName,
    icon: Blob,
    gallery: List(Blob),
    thumb: Option(Blob),
    cover: entity_tag.Cover,
    covers: List(entity_tag.Cover),
    banner: Option(Banner),
  )
}
