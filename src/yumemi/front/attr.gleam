//// Typed attributes. Names are fixed; only `data` and `aria` build a name from a value (the name must
//// be `[a-z][a-z0-9-]*`, otherwise the attribute is not written). There is no way to pass an arbitrary name,
//// `class`, `style` or `on*`. Names and argument order follow lustre's `attribute`.
////
//// Reference: <https://yumemi.dev/references/front#elements>

import gleam/int
import gleam/list
import gleam/string
import yumemi/front/el.{type Attribute}

pub type Role {
  Alert
  Button
  Dialog
  Group
  List
  Listitem
  Radio
  Radiogroup
  Status
  Textbox
  Toolbar
}

/// The permission words of an iframe `sandbox`: the 12 words of the HTML spec that Chromium's `sandbox.supports`
/// accepts. Raw strings are not accepted.
pub type Sandbox {
  AllowDownloads
  AllowForms
  AllowModals
  AllowOrientationLock
  AllowPointerLock
  AllowPopups
  AllowPopupsToEscapeSandbox
  AllowPresentation
  AllowSameOrigin
  AllowScripts
  AllowTopNavigation
  AllowTopNavigationByUserActivation
}

/// An attribute that writes nothing.
pub fn none() -> Attribute {
  el.no_attribute()
}

fn string(name: String, value: String) -> Attribute {
  el.attribute(name, value)
}

fn flag(name: String, on: Bool) -> Attribute {
  case on {
    True -> el.attribute(name, "")
    False -> el.no_attribute()
  }
}

fn named(prefix: String, name: String, value: String) -> Attribute {
  case el.is_name(name) {
    True -> el.attribute(prefix <> name, value)
    False -> el.no_attribute()
  }
}

/// `data-<name>`. Written only when the name is `[a-z][a-z0-9-]*`, so a bad name never breaks the page.
///
/// Names starting with `yumemi` are not written: `data-yumemi-*` marks belong to the framework and runtime.
pub fn data(name: String, value: String) -> Attribute {
  case string.starts_with(name, "yumemi") {
    True -> el.no_attribute()
    False -> named("data-", name, value)
  }
}

/// `aria-<name>`; names are handled as in `data`.
pub fn aria(name: String, value: String) -> Attribute {
  named("aria-", name, value)
}

fn url(name: String, value: String) -> Attribute {
  case safe_url(value) {
    True -> el.attribute(name, value)
    False -> el.no_attribute()
  }
}

/// Whether the value is a URL with scheme http, https, mailto or tel, or a relative URL without a scheme. The
/// scheme ends at the first `:`; a `/`, `?` or `#` before it makes the URL relative. Leading and trailing
/// blanks and control characters, and inner tabs and newlines, are dropped first as the HTML URL parser does.
pub fn safe_url(value: String) -> Bool {
  let cleaned =
    value
    |> string.to_graphemes
    |> list.filter(fn(char) { char != "\t" && char != "\n" && char != "\r" })
    |> string.concat
    |> string.trim_start
    |> trim_end
  case string.split_once(cleaned, ":") {
    Error(_) -> True
    Ok(#(scheme, _)) ->
      case
        string.contains(scheme, "/")
        || string.contains(scheme, "?")
        || string.contains(scheme, "#")
      {
        True -> True
        False ->
          case string.lowercase(scheme) {
            "http" | "https" | "mailto" | "tel" -> True
            _ -> False
          }
      }
  }
}

/// Same as `string.trim_end`; avoids the quadratic cost of the JS stdlib regular expression on long runs of blanks.
@external(javascript, "./text_ffi.mjs", "trim_end")
fn trim_end(text: String) -> String {
  string.trim_end(text)
}

pub fn role(role: Role) -> Attribute {
  string("role", case role {
    Alert -> "alert"
    Button -> "button"
    Dialog -> "dialog"
    Group -> "group"
    List -> "list"
    Listitem -> "listitem"
    Radio -> "radio"
    Radiogroup -> "radiogroup"
    Status -> "status"
    Textbox -> "textbox"
    Toolbar -> "toolbar"
  })
}

pub fn type_(value: String) -> Attribute {
  string("type", value)
}

/// `href`. Written only for http, https, mailto, tel or relative URLs, because escaping does not stop a
/// `javascript:` URL; this is the fence for URLs that come from the database.
pub fn href(value: String) -> Attribute {
  url("href", value)
}

pub fn value(value: String) -> Attribute {
  string("value", value)
}

pub fn name(value: String) -> Attribute {
  string("name", value)
}

/// `src`, with the same fence as `href`.
pub fn src(value: String) -> Attribute {
  url("src", value)
}

pub fn alt(value: String) -> Attribute {
  string("alt", value)
}

pub fn id(value: String) -> Attribute {
  string("id", value)
}

pub fn method(value: String) -> Attribute {
  string("method", value)
}

/// `action`, with the same fence as `href` (a submit would run a `javascript:` URL).
pub fn action(value: String) -> Attribute {
  url("action", value)
}

pub fn for(value: String) -> Attribute {
  string("for", value)
}

pub fn placeholder(value: String) -> Attribute {
  string("placeholder", value)
}

pub fn rel(value: String) -> Attribute {
  string("rel", value)
}

pub fn accept(values: List(String)) -> Attribute {
  string("accept", string.join(values, ","))
}

pub fn target(value: String) -> Attribute {
  string("target", value)
}

pub fn title(value: String) -> Attribute {
  string("title", value)
}

pub fn inputmode(value: String) -> Attribute {
  string("inputmode", value)
}

pub fn referrerpolicy(value: String) -> Attribute {
  string("referrerpolicy", value)
}

/// `sandbox`. Joins the permission words in written order with spaces, dropping duplicates. An empty list gives
/// an empty `sandbox`, which forbids everything. Combining `AllowScripts` and `AllowSameOrigin` for a frame on
/// the same origin lets its scripts remove the sandbox (an HTML spec caveat); use the pair for components of
/// another origin only.
pub fn sandbox(allows: List(Sandbox)) -> Attribute {
  string(
    "sandbox",
    allows
      |> list.unique
      |> list.map(sandbox_token)
      |> string.join(" "),
  )
}

fn sandbox_token(allow: Sandbox) -> String {
  case allow {
    AllowDownloads -> "allow-downloads"
    AllowForms -> "allow-forms"
    AllowModals -> "allow-modals"
    AllowOrientationLock -> "allow-orientation-lock"
    AllowPointerLock -> "allow-pointer-lock"
    AllowPopups -> "allow-popups"
    AllowPopupsToEscapeSandbox -> "allow-popups-to-escape-sandbox"
    AllowPresentation -> "allow-presentation"
    AllowSameOrigin -> "allow-same-origin"
    AllowScripts -> "allow-scripts"
    AllowTopNavigation -> "allow-top-navigation"
    AllowTopNavigationByUserActivation ->
      "allow-top-navigation-by-user-activation"
  }
}

pub fn loading(value: String) -> Attribute {
  string("loading", value)
}

pub fn label(value: String) -> Attribute {
  string("label", value)
}

pub fn scope(value: String) -> Attribute {
  string("scope", value)
}

pub fn min(value: String) -> Attribute {
  string("min", value)
}

pub fn aria_label(value: String) -> Attribute {
  string("aria-label", value)
}

pub fn aria_controls(value: String) -> Attribute {
  string("aria-controls", value)
}

pub fn aria_haspopup(value: String) -> Attribute {
  string("aria-haspopup", value)
}

pub fn rows(value: Int) -> Attribute {
  string("rows", int.to_string(value))
}

pub fn width(value: Int) -> Attribute {
  string("width", int.to_string(value))
}

pub fn height(value: Int) -> Attribute {
  string("height", int.to_string(value))
}

pub fn minlength(value: Int) -> Attribute {
  string("minlength", int.to_string(value))
}

pub fn maxlength(value: Int) -> Attribute {
  string("maxlength", int.to_string(value))
}

pub fn disabled(on: Bool) -> Attribute {
  flag("disabled", on)
}

pub fn selected(on: Bool) -> Attribute {
  flag("selected", on)
}

pub fn checked(on: Bool) -> Attribute {
  flag("checked", on)
}

pub fn hidden(on: Bool) -> Attribute {
  flag("hidden", on)
}

pub fn required(on: Bool) -> Attribute {
  flag("required", on)
}

pub fn readonly(on: Bool) -> Attribute {
  flag("readonly", on)
}

pub fn aria_expanded(on: Bool) -> Attribute {
  string("aria-expanded", bool_string(on))
}

pub fn aria_hidden(on: Bool) -> Attribute {
  string("aria-hidden", bool_string(on))
}

fn bool_string(on: Bool) -> String {
  case on {
    True -> "true"
    False -> "false"
  }
}

/// SVG attributes (only the four an icon needs).
pub fn view_box(value: String) -> Attribute {
  string("viewBox", value)
}

pub fn fill(value: String) -> Attribute {
  string("fill", value)
}

pub fn focusable(on: Bool) -> Attribute {
  string("focusable", bool_string(on))
}

pub fn d(value: String) -> Attribute {
  string("d", value)
}
