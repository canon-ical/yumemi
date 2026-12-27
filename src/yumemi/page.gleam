//// Keyset pagination; transformations preserve the cursor.
////
//// Reference: <https://yumemi.dev/references/services#queries>

import gleam/list
import gleam/option.{type Option}

/// An opaque position in a keyset-paginated result.
pub opaque type Cursor {
  Cursor(value: String)
}

/// One page of items and the cursor of the next page, if any.
pub type Page(item) {
  Page(items: List(item), next: Option(Cursor))
}

/// Wraps a cursor string; an empty string is rejected.
pub fn cursor(raw: String) -> Result(Cursor, Nil) {
  case raw {
    "" -> Error(Nil)
    _ -> Ok(Cursor(raw))
  }
}

/// The cursor string.
pub fn cursor_to_string(value: Cursor) -> String {
  value.value
}

/// Maps the items and keeps the cursor.
pub fn map(page: Page(a), transform: fn(a) -> b) -> Page(b) {
  Page(items: list.map(page.items, transform), next: page.next)
}
