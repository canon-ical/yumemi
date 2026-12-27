//// Opaque storage reference. Existence is checked by the storage boundary.
////
//// Reference: <https://yumemi.dev/references/model#primitives>

/// A reference to a stored object.
pub opaque type Blob {
  Blob(key: String)
}

/// Wraps a storage key; an empty string is rejected.
pub fn parse(raw: String) -> Result(Blob, Nil) {
  case raw {
    "" -> Error(Nil)
    _ -> Ok(Blob(raw))
  }
}

/// The storage key.
pub fn to_string(value: Blob) -> String {
  value.key
}
