//// GENERATED from src/components/article_manage.gleam [sha256:d264a74b27e6] — do not edit

import yumemi/front/css
import yumemi/front/el
import yumemi/front/live

pub type Args {
  Args(
    slug: String,
    title: String,
    body: String,
    category: String,
    tags: List(String),
  )
}

pub type Field {
  Slug
  Title
  Body
  Category
  Tags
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
  OutSlug
  OutPhase
}

/// name="article_create.<field>", the constraint attributes copied from the Spec, and the value.
pub fn bind(field: Field, value: String) -> el.Attribute {
  case field {
    Slug ->
      live.bind("article_create", "slug", value, [
        live.MinLength(1),
        live.Required,
        live.MaxLength(64),
        live.Pattern("[a-z0-9]+(-[a-z0-9]+)*"),
      ])
    Title ->
      live.bind("article_create", "title", value, [
        live.MinLength(1),
        live.Required,
        live.MaxLength(120),
      ])
    Body -> live.bind("article_create", "body", value, [])
    Category -> live.bind("article_create", "category", value, [])
    Tags -> live.bind("article_create", "tags", value, [])
  }
}

/// A checkbox.
pub fn bind_check(field: Field, checked: Bool) -> el.Attribute {
  live.bind_check("article_create", field_name(field), checked)
}

/// The name of a select or radio (choices take attr.value / attr.selected).
pub fn bind_choice(field: Field) -> el.Attribute {
  live.bind_choice("article_create", field_name(field))
}

/// A file control (a Blob field). The runtime uploads it before sending and puts the key in the Args.
pub fn bind_file(field: Field) -> el.Attribute {
  live.bind_file("article_create", field_name(field))
}

/// data-yumemi-when="article_create.<state>" branch.
pub fn when(state: When, children: List(el.Element)) -> el.Element {
  live.when("article_create", state_name(state), children)
}

/// data-yumemi-out="article_create.<slot>" empty span.
pub fn out(slot: Slot) -> el.Element {
  live.out("article_create", slot_name(slot))
}

/// While the last send of this Service has succeeded (`css.State(succeeded, [css.Hide])`).
pub const succeeded: css.Interaction = css.SentOk("article_create")

/// The send button. It calls this one Service.
pub fn send(class: css.Class, children: List(el.Element)) -> el.Element {
  live.send("article_create", class, children)
}

/// The JSON of `data-yumemi-args` (used by the generated `gen/interactive`).
@internal
pub fn args_json(args: Args) -> String {
  live.json_object([
    #("slug", live.json_string(args.slug)),
    #("title", live.json_string(args.title)),
    #("body", live.json_string(args.body)),
    #("category", live.json_string(args.category)),
    #("tags", live.json_list(args.tags, live.json_string)),
  ])
}

fn field_name(field: Field) -> String {
  case field {
    Slug -> "slug"
    Title -> "title"
    Body -> "body"
    Category -> "category"
    Tags -> "tags"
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
    OutSlug -> "slug"
    OutPhase -> "phase"
  }
}
