//// GENERATED from src/components/tag_filter.gleam [sha256:2061651af7cb] — do not edit

import gleam/option.{type Option}
import yumemi/front/css
import yumemi/front/el
import yumemi/front/live

pub type Args {
  Args(widget: Option(String), slug: Option(String))
}

pub type Field {
  Widget
  Slug
}

pub type Error

pub type When {
  Idle
  Waiting
  Succeeded
  Failed
  Refused(Error)
}

pub type Slot

/// name="widget_list.<field>", the constraint attributes copied from the Spec, and the value.
pub fn bind(field: Field, value: String) -> el.Attribute {
  case field {
    Widget -> live.bind("widget_list", "widget", value, [])
    Slug -> live.bind("widget_list", "slug", value, [])
  }
}

/// A checkbox.
pub fn bind_check(field: Field, checked: Bool) -> el.Attribute {
  live.bind_check("widget_list", field_name(field), checked)
}

/// The name of a select or radio (choices take attr.value / attr.selected).
pub fn bind_choice(field: Field) -> el.Attribute {
  live.bind_choice("widget_list", field_name(field))
}

/// A file control (a Blob field). The runtime uploads it before sending and puts the key in the Args.
pub fn bind_file(field: Field) -> el.Attribute {
  live.bind_file("widget_list", field_name(field))
}

/// data-yumemi-when="widget_list.<state>" branch.
pub fn when(state: When, children: List(el.Element)) -> el.Element {
  live.when("widget_list", state_name(state), children)
}

/// data-yumemi-out="widget_list.<slot>" empty span.
pub fn out(slot: Slot) -> el.Element {
  live.out("widget_list", slot_name(slot))
}

/// While the last send of this Service has succeeded (`css.State(succeeded, [css.Hide])`).
pub const succeeded: css.Interaction = css.SentOk("widget_list")

/// The send button. It calls this one Service.
pub fn send(class: css.Class, children: List(el.Element)) -> el.Element {
  live.send("widget_list", class, children)
}

/// The JSON of `data-yumemi-args` (used by the generated `gen/interactive`).
@internal
pub fn args_json(args: Args) -> String {
  live.json_object([
    #("widget", live.json_option(args.widget, live.json_string)),
    #("slug", live.json_option(args.slug, live.json_string)),
  ])
}

fn field_name(field: Field) -> String {
  case field {
    Widget -> "widget"
    Slug -> "slug"
  }
}

fn state_name(state: When) -> String {
  case state {
    Idle -> "idle"
    Waiting -> "waiting"
    Succeeded -> "succeeded"
    Failed -> "failed"
    Refused(error) -> "refused-" <> error_code(error)
  }
}

fn error_code(error: Error) -> String {
  case error {
    _ -> ""
  }
}

fn slot_name(slot: Slot) -> String {
  case slot {
    _ -> ""
  }
}
