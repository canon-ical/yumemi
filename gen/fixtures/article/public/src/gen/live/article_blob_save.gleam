//// GENERATED from src/components/blob_save.gleam [sha256:4b0ae04257af] — do not edit

import gleam/option.{type Option}
import yumemi/front/css
import yumemi/front/el
import yumemi/front/live

pub type Args {
  Args(slug: String, blob: String, existing: Option(String))
}

pub type Field {
  Slug
  Blob
  Existing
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
  OutSaved
}

/// name="article_blob_save.<field>", the constraint attributes copied from the Spec, and the value.
pub fn bind(field: Field, value: String) -> el.Attribute {
  case field {
    Slug ->
      live.bind("article_blob_save", "slug", value, [
        live.MinLength(1),
        live.Required,
        live.MaxLength(64),
        live.Pattern("[a-z0-9]+(-[a-z0-9]+)*"),
      ])
    Blob -> live.bind("article_blob_save", "blob", value, [])
    Existing -> live.bind("article_blob_save", "existing", value, [])
  }
}

/// A checkbox.
pub fn bind_check(field: Field, checked: Bool) -> el.Attribute {
  live.bind_check("article_blob_save", field_name(field), checked)
}

/// The name of a select or radio (choices take attr.value / attr.selected).
pub fn bind_choice(field: Field) -> el.Attribute {
  live.bind_choice("article_blob_save", field_name(field))
}

/// A file control (a Blob field). The runtime uploads it before sending and puts the key in the Args.
pub fn bind_file(field: Field) -> el.Attribute {
  live.bind_file("article_blob_save", field_name(field))
}

/// data-yumemi-when="article_blob_save.<state>" branch.
pub fn when(state: When, children: List(el.Element)) -> el.Element {
  live.when("article_blob_save", state_name(state), children)
}

/// data-yumemi-out="article_blob_save.<slot>" empty span.
pub fn out(slot: Slot) -> el.Element {
  live.out("article_blob_save", slot_name(slot))
}

/// While the last send of this Service has succeeded (`css.State(succeeded, [css.Hide])`).
pub const succeeded: css.Interaction = css.SentOk("article_blob_save")

/// The send button. It calls this one Service.
pub fn send(class: css.Class, children: List(el.Element)) -> el.Element {
  live.send("article_blob_save", class, children)
}

/// The JSON of `data-yumemi-args` (used by the generated `gen/interactive`).
@internal
pub fn args_json(args: Args) -> String {
  live.json_object([
    #("slug", live.json_string(args.slug)),
    #("blob", live.json_string(args.blob)),
    #("existing", live.json_option(args.existing, live.json_string)),
  ])
}

fn field_name(field: Field) -> String {
  case field {
    Slug -> "slug"
    Blob -> "blob"
    Existing -> "existing"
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
    OutSaved -> "saved"
  }
}
