// ★ src/entity/tag.gleam
//// Entity Tag ── 付箋。Lifecycle は無い。B11b:媒体の欄(掃除の生きた参照の述語)。r2 で record・`List(record)`・alias の欄
import gen/types/tag_name.{type TagName}
import gleam/option.{type Option}
import yumemi/blob.{type Blob}

pub type Tag {
  Tag(
    name: TagName,
    icon: Blob,
    gallery: List(Blob),
    thumb: Option(Blob),
    cover: Cover,
    covers: List(Cover),
    banner: Option(Banner),
  )
}

/// 表紙(record の欄の `Blob`、jsonb の `{"image": key, "alt": …}`)
pub type Cover {
  Cover(image: Blob, alt: String)
}

pub type Banner =
  Blob

pub fn key(it: Tag) -> TagName {
  it.name
}

pub const collection: String = "tags"
