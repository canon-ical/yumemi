//// GENERATED from src/components/article_blob_copy.gleam [sha256:66642f30b54d] — do not edit

import yumemi/front/css
import yumemi/front/el
import yumemi/front/live

pub type Args {
  Args(file: String, from: String)
}

pub type Field {
  File
  From
}

pub type Error

pub type When {
  Idle
  Waiting
  Succeeded
  Failed
  Refused(Error)
}

pub type Slot {
  OutKey
}

/// name="blob_copy.<field>", the constraint attributes copied from the Spec, and the value.
pub fn bind(field: Field, value: String) -> el.Attribute {
  case field {
    File -> live.bind("blob_copy", "file", value, [])
    From -> live.bind("blob_copy", "from", value, [])
  }
}

/// A checkbox.
pub fn bind_check(field: Field, checked: Bool) -> el.Attribute {
  live.bind_check("blob_copy", field_name(field), checked)
}

/// The name of a select or radio (choices take attr.value / attr.selected).
pub fn bind_choice(field: Field) -> el.Attribute {
  live.bind_choice("blob_copy", field_name(field))
}

/// A file control (a Blob field). The runtime uploads it before sending and puts the key in the Args.
pub fn bind_file(field: Field) -> el.Attribute {
  live.bind_file("blob_copy", field_name(field))
}

/// data-yumemi-when="blob_copy.<state>" branch.
pub fn when(state: When, children: List(el.Element)) -> el.Element {
  live.when("blob_copy", state_name(state), children)
}

/// data-yumemi-out="blob_copy.<slot>" empty span.
pub fn out(slot: Slot) -> el.Element {
  live.out("blob_copy", slot_name(slot))
}

/// While the last send of this Service has succeeded (`css.State(succeeded, [css.Hide])`).
pub const succeeded: css.Interaction = css.SentOk("blob_copy")

/// The send button. It calls this one Service.
pub fn send(class: css.Class, children: List(el.Element)) -> el.Element {
  live.send("blob_copy", class, children)
}

/// The JSON of `data-yumemi-args` (used by the generated `gen/interactive`).
@internal
pub fn args_json(args: Args) -> String {
  live.json_object([
    #("file", live.json_string(args.file)),
    #("from", live.json_string(args.from)),
  ])
}

fn field_name(field: Field) -> String {
  case field {
    File -> "file"
    From -> "from"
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
    OutKey -> "key"
  }
}
