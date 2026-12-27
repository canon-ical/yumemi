//// Page colours: background, background image, text and accent. Colours are `color.Color` values and
//// the image is a `blob.Blob`. An entity property or a service output may carry a `PageTheme`, and a
//// page selects it with `theme: Some(name)`. The framework writes four body custom properties.
////
//// Reference: <https://yumemi.dev/references/front>

import gleam/dynamic/decode
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/blob.{type Blob}
import yumemi/front/color.{type Color}

/// The theme of one page. Fields that are `None` fall back to the shell defaults.
pub type PageTheme {
  PageTheme(
    background: Option(Color),
    background_image: Option(Blob),
    text: Option(Color),
    accent: Option(Color),
  )
}

/// The shell defaults. The three colours are `#rrggbb` literals; the background image is a path under
/// `priv/static` or absent. Build it with `defaults` and `with_background_image`.
pub opaque type Defaults {
  Defaults(
    background: String,
    text: String,
    accent: String,
    background_image: Option(String),
  )
}

/// Defaults of the three colours, without a background image.
pub fn defaults(
  background background: String,
  text text: String,
  accent accent: String,
) -> Defaults {
  Defaults(background:, text:, accent:, background_image: None)
}

/// Sets the default background image, a path under `priv/static`.
pub fn with_background_image(defaults: Defaults, path: String) -> Defaults {
  Defaults(..defaults, background_image: Some(path))
}

pub fn decoder() -> decode.Decoder(PageTheme) {
  use background <- decode.optional_field(
    "background",
    None,
    decode.optional(color.decoder()),
  )
  use background_image <- decode.optional_field(
    "background_image",
    None,
    decode.optional(blob_decoder()),
  )
  use text <- decode.optional_field(
    "text",
    None,
    decode.optional(color.decoder()),
  )
  use accent <- decode.optional_field(
    "accent",
    None,
    decode.optional(color.decoder()),
  )
  decode.success(PageTheme(background:, background_image:, text:, accent:))
}

fn blob_decoder() -> decode.Decoder(Blob) {
  decode.then(decode.string, fn(raw) {
    case blob.parse(raw) {
      Ok(value) -> decode.success(value)
      Error(_) ->
        decode.failure(
          case blob.parse("placeholder") {
            Ok(value) -> value
            Error(_) -> panic as "valid built-in Blob decoder placeholder"
          },
          "Blob",
        )
    }
  })
}

/// The body rule that sets the four custom properties. `image_url` turns a blob into a URL.
@internal
pub fn body_rule(
  value: Option(PageTheme),
  defaults: Defaults,
  image_url: fn(Blob) -> String,
) -> String {
  let #(background, image, text, accent) = resolved(value, defaults, image_url)
  "body {\n"
  <> "  --yumemi-theme-bg: "
  <> background
  <> ";\n"
  <> "  --yumemi-theme-bg-image: "
  <> image
  <> ";\n"
  <> "  --yumemi-theme-text: "
  <> text
  <> ";\n"
  <> "  --yumemi-theme-accent: "
  <> accent
  <> ";\n"
  <> "}"
}

/// Whether the page has a background image (sets `data-yumemi-theme-image` on the body).
@internal
pub fn has_image(value: Option(PageTheme), defaults: Defaults) -> Bool {
  case value {
    Some(PageTheme(background_image: Some(_), ..)) -> True
    _ -> option.is_some(defaults.background_image)
  }
}

fn resolved(
  value: Option(PageTheme),
  defaults: Defaults,
  image_url: fn(Blob) -> String,
) -> #(String, String, String, String) {
  let default_image = case defaults.background_image {
    Some(path) -> css_url(static_href(path))
    None -> "none"
  }
  case value {
    Some(PageTheme(background:, background_image:, text:, accent:)) -> #(
      color_or(background, defaults.background),
      case background_image {
        Some(blob) -> css_url(image_url(blob))
        None -> default_image
      },
      color_or(text, defaults.text),
      color_or(accent, defaults.accent),
    )
    None -> #(
      default_color(defaults.background),
      default_image,
      default_color(defaults.text),
      default_color(defaults.accent),
    )
  }
}

fn color_or(value: Option(Color), default: String) -> String {
  case value {
    Some(value) -> color.to_css(value)
    None -> default_color(default)
  }
}

// The shell default is checked as `#rrggbb` by the generator; here it is parsed again, `unset` if invalid.
fn default_color(raw: String) -> String {
  case color.parse(raw) {
    Ok(value) -> color.to_css(value)
    Error(_) -> "unset"
  }
}

// A static path, with or without a leading slash, written from `/` so it is not relative to the page URL.
fn static_href(path: String) -> String {
  case string.starts_with(path, "/") {
    True -> path
    False -> "/" <> path
  }
}

// `url("..")` with backslash, quote and newline escaped.
fn css_url(raw: String) -> String {
  let escaped =
    raw
    |> string.to_graphemes
    |> list.map(fn(char) {
      case char {
        "\\" -> "\\\\"
        "\"" -> "\\\""
        "\n" | "\r" | "\f" -> "\\a "
        _ -> char
      }
    })
    |> string.concat
  "url(\"" <> escaped <> "\")"
}
