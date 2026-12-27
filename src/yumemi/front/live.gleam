//// Declarations of interactive components. An app declares `calls`, `after_send` and an optional
//// `reloads`; the view only receives args and returns an element. State and events live in form
//// controls and custom states that the client runtime toggles. The `@internal` functions are called
//// by generated code only.
////
//// Reference: <https://yumemi.dev/references/front#interactive>

import gleam/float
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/front/css
import yumemi/front/el.{type Attribute, type Element}

/// Where a write goes after it succeeded or failed.
pub opaque type After(route) {
  After(ok: Then(route), error: Then(route))
}

/// A destination for the `ok` and `error` outcomes of a send.
pub fn after(ok ok: Then(route), error error: Then(route)) -> After(route) {
  After(ok:, error:)
}

/// A destination: stay, reload the page, or go to a page of the face. A notice, when given, is
/// shown once after the reload or move. The path variables of a `GoTo` are filled from the
/// output fields of the same name.
pub type Then(route) {
  Stay
  ReloadPage(notice: Option(String))
  GoTo(route: route, notice: Option(String))
}

/// Calls `read` again with the current args when one of the fields `on` of its service changes.
pub opaque type Reloads(service, field) {
  Reloads(read: service, on: List(field))
}

/// Reloads `read` when one of the fields `on` changes.
pub fn reloads(
  read read: service,
  on on: List(field),
) -> Reloads(service, field) {
  Reloads(read:, on:)
}

/// A constraint attribute of a control, mapped from a `Spec` by the generator.
@internal
pub type Constraint {
  MinLength(Int)
  MaxLength(Int)
  Required
  Pattern(String)
}

/// The name, constraint attributes and value of a control.
@internal
pub fn bind(
  service: String,
  field: String,
  value: String,
  constraints: List(Constraint),
) -> Attribute {
  el.attributes([
    el.attribute("name", service <> "." <> field),
    el.attribute("value", value),
    ..list.map(constraints, constraint_attribute)
  ])
}

/// A checkbox: `checked` and name.
@internal
pub fn bind_check(service: String, field: String, checked: Bool) -> Attribute {
  el.attributes([
    el.attribute("name", service <> "." <> field),
    case checked {
      True -> el.attribute("checked", "")
      False -> el.no_attribute()
    },
  ])
}

/// The name of a select or radio; the options are written with `attr.value` and `attr.selected`.
@internal
pub fn bind_choice(service: String, field: String) -> Attribute {
  el.attribute("name", service <> "." <> field)
}

/// A file control for a `Blob` arg. The runtime uploads the file before sending and puts the key in the args.
@internal
pub fn bind_file(service: String, field: String) -> Attribute {
  el.attributes([
    el.attribute("name", service <> "." <> field),
    el.attribute("type", "file"),
  ])
}

fn constraint_attribute(constraint: Constraint) -> Attribute {
  case constraint {
    MinLength(value) -> el.attribute("minlength", int_text(value))
    MaxLength(value) -> el.attribute("maxlength", int_text(value))
    Required -> el.attribute("required", "")
    Pattern(value) -> el.attribute("pattern", value)
  }
}

fn int_text(value: Int) -> String {
  int.to_string(value)
}

/// A branch tagged `data-yumemi-when="<service>.<state>"`; the generated CSS shows it by `:state()`.
/// It is wrapped in a `<span>` (`display: contents`) because a `<div>` would close an enclosing `<p>`.
@internal
pub fn when(
  service: String,
  state: String,
  children: List(Element),
) -> Element {
  el.element(
    "span",
    [el.attribute("data-yumemi-when", service <> "." <> state)],
    children,
  )
}

/// An empty `<span data-yumemi-out="<service>.<slot>">`; the runtime fills its text on `Done`.
@internal
pub fn out(service: String, slot: String) -> Element {
  el.element(
    "span",
    [el.attribute("data-yumemi-out", service <> "." <> slot)],
    [],
  )
}

/// The send button; it calls exactly this service.
@internal
pub fn send(
  service: String,
  class: css.Class,
  children: List(Element),
) -> Element {
  el.element(
    "button",
    [
      el.class_attribute(class),
      el.attribute("type", "submit"),
      el.attribute("formnovalidate", ""),
      el.attribute("data-yumemi-send", service),
    ],
    children,
  )
}

/// The shell of an interactive component: a form and a fieldset inside the tag (the module name
/// with `_` turned into `-`), with the initial args as JSON in `data-yumemi-args`.
///
/// The form uses `method="dialog"` so that a submit the runtime did not intercept (no JS, still
/// loading, JS failure) sends nothing out; a form without a method would put the body in the URL.
@internal
pub fn component(tag: String, args_json: String, view: Element) -> Element {
  el.element(
    tag,
    [
      el.attribute("data-yumemi-island", ""),
      el.attribute("data-yumemi-args", args_json),
    ],
    [
      el.element("form", [el.attribute("method", "dialog")], [
        el.element("fieldset", [], [view]),
      ]),
    ],
  )
}

/// A JSON string literal.
@internal
pub fn json_string(value: String) -> String {
  "\""
  <> {
    value
    |> string.to_utf_codepoints
    |> list.map(fn(point) {
      case string.utf_codepoint_to_int(point) {
        0x22 -> "\\\""
        0x5C -> "\\\\"
        0x0A -> "\\n"
        0x0D -> "\\r"
        0x09 -> "\\t"
        code if code < 0x20 -> "\\u" <> string.pad_start(int_hex(code), 4, "0")
        _ -> string.from_utf_codepoints([point])
      }
    })
    |> string.concat
  }
  <> "\""
}

fn int_hex(value: Int) -> String {
  let digits = "0123456789abcdef"
  case value < 16 {
    True -> string.slice(digits, value, 1)
    False -> int_hex(value / 16) <> string.slice(digits, value % 16, 1)
  }
}

/// A JSON boolean.
@internal
pub fn json_bool(value: Bool) -> String {
  case value {
    True -> "true"
    False -> "false"
  }
}

/// A JSON integer.
@internal
pub fn json_int(value: Int) -> String {
  int.to_string(value)
}

/// A JSON float.
@internal
pub fn json_float(value: Float) -> String {
  float.to_string(value)
}

/// `null` for `None`, the encoding of `x` for `Some(x)`.
@internal
pub fn json_option(value: Option(a), encode: fn(a) -> String) -> String {
  case value {
    None -> "null"
    Some(item) -> encode(item)
  }
}

/// A JSON array.
@internal
pub fn json_list(values: List(a), encode: fn(a) -> String) -> String {
  "[" <> string.join(list.map(values, encode), ",") <> "]"
}

/// A JSON object from `#(name, json_value)` pairs.
@internal
pub fn json_object(fields: List(#(String, String))) -> String {
  "{"
  <> string.join(
    list.map(fields, fn(field) { json_string(field.0) <> ":" <> field.1 }),
    ",",
  )
  <> "}"
}
