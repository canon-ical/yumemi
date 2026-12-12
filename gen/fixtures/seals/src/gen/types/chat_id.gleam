//// GENERATED from types.chat_id [sha256:e68a7747f607] — do not edit

import gleam/result
import types
import yumemi/spec

pub opaque type ChatId {
  ChatId(value: String)
}

pub fn parse(raw: String) -> Result(ChatId, spec.Error) {
  spec.validate(raw, types.chat_id) |> result.map(ChatId)
}

pub fn to_string(value: ChatId) -> String {
  value.value
}
