// ★ src/entity/tag.gleam
//// Entity Tag ── 付箋。Lifecycle は無い。B11b:媒体の欄 3 つ(掃除の生きた参照の述語)
import gen/types/tag_name.{type TagName}
import gleam/option.{type Option}
import yumemi/blob.{type Blob}

pub type Tag {
  Tag(name: TagName, icon: Blob, gallery: List(Blob), thumb: Option(Blob))
}

pub fn key(it: Tag) -> TagName {
  it.name
}

pub const collection: String = "tags"
