//// GENERATED from src/components/article_manage.gleam [sha256:457d64aa5779] — do not edit

import yumemi/front/css
import yumemi/front/el
import yumemi/front/live

pub type Args {
  Args(slug: String)
}

pub type Field {
  Slug
}

pub type Error {
  AlreadyPublished
  AlreadyRetracted
}

pub type When {
  Idle
  Waiting
  Succeeded
  Failed
  Refused(Error)
}

pub type Slot {
  OutSlug
  OutTitle
  OutBody
  OutVersion
  OutOrder
  OutCategory
  OutTags
}

/// name="article_publish.<field>", the constraint attributes copied from the Spec, and the value.
pub fn bind(field: Field, value: String) -> el.Attribute {
  case field {
    Slug ->
      live.bind("article_publish", "slug", value, [
        live.MinLength(1),
        live.Required,
        live.MaxLength(64),
        live.Pattern("[a-z0-9]+(-[a-z0-9]+)*"),
      ])
  }
}

/// A checkbox.
pub fn bind_check(field: Field, checked: Bool) -> el.Attribute {
  live.bind_check("article_publish", field_name(field), checked)
}

/// The name of a select or radio (choices take attr.value / attr.selected).
pub fn bind_choice(field: Field) -> el.Attribute {
  live.bind_choice("article_publish", field_name(field))
}

/// A file control (a Blob field). The runtime uploads it before sending and puts the key in the Args.
pub fn bind_file(field: Field) -> el.Attribute {
  live.bind_file("article_publish", field_name(field))
}

/// data-yumemi-when="article_publish.<state>" branch.
pub fn when(state: When, children: List(el.Element)) -> el.Element {
  live.when("article_publish", state_name(state), children)
}

/// data-yumemi-out="article_publish.<slot>" empty span.
pub fn out(slot: Slot) -> el.Element {
  live.out("article_publish", slot_name(slot))
}

/// While the last send of this Service has succeeded (`css.State(succeeded, [css.Hide])`).
pub const succeeded: css.Interaction = css.SentOk("article_publish")

/// The send button. It calls this one Service.
pub fn send(class: css.Class, children: List(el.Element)) -> el.Element {
  live.send("article_publish", class, children)
}

/// The JSON of `data-yumemi-args` (used by the generated `gen/interactive`).
@internal
pub fn args_json(args: Args) -> String {
  live.json_object([
    #("slug", live.json_string(args.slug)),
  ])
}

fn field_name(field: Field) -> String {
  case field {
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
    AlreadyPublished -> "already-published"
    AlreadyRetracted -> "already-retracted"
  }
}

fn slot_name(slot: Slot) -> String {
  case slot {
    OutSlug -> "slug"
    OutTitle -> "title"
    OutBody -> "body"
    OutVersion -> "version"
    OutOrder -> "order"
    OutCategory -> "category"
    OutTags -> "tags"
  }
}
