//// A colour type. Only `#rrggbb` parses, and output is rebuilt from the r, g and b numbers, so a
//// string that came from the database never reaches CSS verbatim.
////
//// Reference: <https://yumemi.dev/references/front#elements>

import gleam/dynamic/decode
import gleam/int
import gleam/list
import gleam/string

/// A validated colour, held as lowercase `#rrggbb` rebuilt from its numbers.
pub opaque type Color {
  Color(value: String)
}

/// Accepts only `#` followed by six hex digits. Upper case is the same value as lower case.
pub fn parse(raw: String) -> Result(Color, Nil) {
  case string.to_graphemes(raw) {
    ["#", r1, r2, g1, g2, b1, b2] -> {
      use red <- result_try(channel(r1, r2))
      use green <- result_try(channel(g1, g2))
      use blue <- result_try(channel(b1, b2))
      Ok(Color("#" <> hex(red) <> hex(green) <> hex(blue)))
    }
    _ -> Error(Nil)
  }
}

fn result_try(
  value: Result(a, Nil),
  next: fn(a) -> Result(b, Nil),
) -> Result(b, Nil) {
  case value {
    Ok(value) -> next(value)
    Error(_) -> Error(Nil)
  }
}

fn channel(high: String, low: String) -> Result(Int, Nil) {
  case digit(high), digit(low) {
    Ok(high), Ok(low) -> Ok(high * 16 + low)
    _, _ -> Error(Nil)
  }
}

fn digit(char: String) -> Result(Int, Nil) {
  let digits = string.to_graphemes("0123456789abcdef")
  let char = string.lowercase(char)
  list.index_fold(digits, Error(Nil), fn(found, candidate, index) {
    case candidate == char {
      True -> Ok(index)
      False -> found
    }
  })
}

/// Lowercase `#rrggbb`, rebuilt from the numbers; the string given to `parse` is not echoed.
pub fn to_css(color: Color) -> String {
  color.value
}

/// The string for storage and transfer (same as `to_css`).
pub fn to_string(color: Color) -> String {
  to_css(color)
}

fn hex(value: Int) -> String {
  let text = string.lowercase(int.to_base16(int.clamp(value, 0, 255)))
  case string.length(text) {
    1 -> "0" <> text
    _ -> text
  }
}

pub fn decoder() -> decode.Decoder(Color) {
  let placeholder = Color("#000000")
  decode.new_primitive_decoder("Color", fn(value) {
    case decode.run(value, decode.string) {
      Ok(raw) ->
        case parse(raw) {
          Ok(color) -> Ok(color)
          Error(_) -> Error(placeholder)
        }
      Error(_) -> Error(placeholder)
    }
  })
}
