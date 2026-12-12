//// GENERATED from src/server.gleam (media) [sha256:5f0b1a77a1d0] — do not edit
//// Image variants and their URLs (`/media/<key>?v=<name>`). The page's theme background image is `w1600`.

import gleam/list
import gleam/string
import gleam/uri
import yumemi/blob.{type Blob}
import yumemi/front/el

pub type Variant {
  /// 1600, scale-down
  W1600
}

/// The variant used for the page's theme background image.
pub const theme_background: Variant = W1600

pub fn name(variant: Variant) -> String {
  case variant {
    W1600 -> "w1600"
  }
}

/// The src of `el.img`.
pub fn src(blob: Blob, variant: Variant) -> el.Src {
  el.media_src(url(blob, variant))
}

/// Splits the blob key on `/` and percent-encodes each segment (`+` too, as `%2B`).
pub fn url(blob: Blob, variant: Variant) -> String {
  let key =
    blob.to_string(blob)
    |> string.split(on: "/")
    |> list.map(fn(segment) {
      uri.percent_encode(segment) |> string.replace(each: "+", with: "%2B")
    })
    |> string.join(with: "/")
  "/media/" <> key <> "?v=" <> name(variant)
}
