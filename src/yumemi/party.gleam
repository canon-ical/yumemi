//// An IdP-issued identifier, not an application entity or foreign key.
////
//// Reference: <https://yumemi.dev/references/model#primitives>

/// The identifier of a party.
pub opaque type PartyId {
  PartyId(value: String)
}

/// Wraps an identifier; an empty string is rejected.
pub fn parse(raw: String) -> Result(PartyId, Nil) {
  case raw {
    "" -> Error(Nil)
    _ -> Ok(PartyId(raw))
  }
}

/// The identifier string.
pub fn to_string(value: PartyId) -> String {
  value.value
}
