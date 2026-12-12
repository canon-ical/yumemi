//// GENERATED from types.slug [sha256:e68a7747f607] — do not edit

import gleam/result
import types
import yumemi/spec

pub opaque type Slug {
  Slug(value: String)
}

pub fn parse(raw: String) -> Result(Slug, spec.Error) {
  spec.validate(raw, types.slug) |> result.map(Slug)
}

pub fn to_string(value: Slug) -> String {
  value.value
}
