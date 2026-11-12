//// GENERATED from entity.tag [sha256:b807a1318060] — 手で編集しない

import gen/types/tag_name.{type TagName}
import gleam/option.{type Option}
import yumemi/blob.{type Blob}

pub type TagDraft {
  TagDraft(name: TagName, icon: Blob, gallery: List(Blob), thumb: Option(Blob))
}

pub type TagCreated {
  TagCreated(
    name: TagName,
    icon: Blob,
    gallery: List(Blob),
    thumb: Option(Blob),
  )
}
