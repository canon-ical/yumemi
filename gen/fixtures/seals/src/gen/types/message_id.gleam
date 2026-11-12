//// GENERATED from types.message_id [sha256:e68a7747f607] — 手で編集しない

import gleam/result
import types
import yumemi/spec

pub opaque type MessageId {
  MessageId(value: String)
}

pub fn parse(raw: String) -> Result(MessageId, spec.Error) {
  spec.validate(raw, types.message_id) |> result.map(MessageId)
}

pub fn to_string(value: MessageId) -> String {
  value.value
}
