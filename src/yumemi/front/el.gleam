//// The element tree and its server-side rendering to strings. Constructors are hidden: app code can build
//// only the tags of `yumemi/front/html`, the attributes of `yumemi/front/attr`, and the framework words here
//// (`text`, `each`, `none` and the like). The `@internal` functions are for generated code and for yumemi's
//// own `html` and `attr` modules; the generator rejects app code that calls them.
////
//// Reference: <https://yumemi.dev/references/front#elements>

import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/front/css
import yumemi/front/sketch_css

pub opaque type Element {
  Node(
    namespace: String,
    tag: String,
    attributes: List(Attribute),
    children: List(Element),
  )
  Text(content: String)
  /// Generated `<style>` only. `</` and `<!--` inside the content are neutralised on construction.
  RawText(tag: String, attributes: List(Attribute), content: String)
  Fragment(children: List(Element))
}

pub opaque type Attribute {
  Attribute(name: String, value: String)
  /// An attribute that is not written (`attr.disabled(False)`, `attr.data` with a bad name).
  NoAttribute
  /// A bundle that lets generated code (live `bind` and the like) write several attributes with one value.
  Attributes(List(Attribute))
}

pub fn text(content: String) -> Element {
  Text(content)
}

pub fn fragment(children: List(Element)) -> Element {
  Fragment(children)
}

pub fn none() -> Element {
  Fragment([])
}

pub fn each(items: List(a), view: fn(a) -> Element) -> Element {
  Fragment(list.map(items, view))
}

/// Adds `data-yumemi-key` to the root of each item, the key that `Live` blocks use to patch. Without an element
/// root no key is added. Keys must be unique within the list (a message id, for example).
pub fn each_keyed(
  items: List(a),
  key: fn(a) -> String,
  view: fn(a) -> Element,
) -> Element {
  Fragment(list.map(items, fn(item) { keyed(view(item), key(item)) }))
}

fn keyed(element: Element, key: String) -> Element {
  case element {
    Node(namespace:, tag:, attributes:, children:) ->
      Node(
        namespace:,
        tag:,
        attributes: list.append(attributes, [Attribute("data-yumemi-key", key)]),
        children:,
      )
    _ -> element
  }
}

/// The "new content" marker inside a `Live` block. Shown only when a refetch arrived while the reader was not
/// following; pressing it scrolls to the edge. Without JS it stays `hidden`.
pub fn fresh(class: css.Class, children: List(Element)) -> Element {
  element(
    "button",
    [
      Attribute("type", "button"),
      class_attribute(class),
      Attribute("data-yumemi-fresh", ""),
      Attribute("hidden", ""),
    ],
    children,
  )
}

/// Prefix for area overlay ids. Append the exact area name to form the id.
pub const overlay_id_prefix = "yumemi-overlay-"

/// A button that opens the overlay belonging to `area`.
pub fn opener(area: String, child: List(Element)) -> Element {
  element(
    "button",
    [
      Attribute("type", "button"),
      Attribute("data-yumemi-overlay-opener", ""),
      Attribute("popovertarget", overlay_id(area)),
      Attribute("popovertargetaction", "show"),
    ],
    child,
  )
}

/// A button that closes the overlay belonging to `area`.
pub fn closer(area: String, child: List(Element)) -> Element {
  element(
    "button",
    [
      Attribute("type", "button"),
      Attribute("data-yumemi-overlay-closer", ""),
      Attribute("popovertarget", overlay_id(area)),
      Attribute("popovertargetaction", "hide"),
    ],
    child,
  )
}

/// A badge marker whose optional count is always represented by one element.
pub fn badge(count: Option(Int), child: List(Element)) -> Element {
  element(
    "span",
    [
      Attribute("data-yumemi-badge", ""),
      Attribute("data-count", badge_count(count)),
    ],
    child,
  )
}

/// A popover and its controls for one row rendered inside `each`.
///
/// `scope` identifies the `each` call site and `row_key` identifies one row
/// within that scope. A generator should provide stable, distinct tokens for
/// both. The id format is `yumemi-row-overlay-{scope length}-{scope}-{key
/// length}-{key}`. The length fields make the pair unambiguous. The id is
/// constructed here, so callers provide neither an id nor an id attribute.
pub fn each_modal(
  scope: String,
  row_key: String,
  opener_child: List(Element),
  closer_child: List(Element),
  child: List(Element),
) -> Element {
  let id = each_modal_id(scope, row_key)
  let open_button =
    element(
      "button",
      [
        Attribute("data-yumemi-each-modal-opener", ""),
        Attribute("type", "button"),
        Attribute("popovertarget", id),
        Attribute("popovertargetaction", "show"),
      ],
      opener_child,
    )
  let close_button =
    element(
      "button",
      [
        Attribute("data-yumemi-each-modal-closer", ""),
        Attribute("type", "button"),
        Attribute("popovertarget", id),
        Attribute("popovertargetaction", "hide"),
      ],
      closer_child,
    )
  let popover =
    element(
      "div",
      [
        Attribute("id", id),
        Attribute("popover", ""),
        Attribute("data-yumemi-each-modal", ""),
      ],
      [close_button, ..child],
    )
  element("div", [Attribute("data-yumemi-each-modal-host", "")], [
    open_button,
    popover,
  ])
}

/// An image. The source can only come from `gen/media.src` (a blob variant) or `el.static_src` (a file under `priv/static`).
pub fn img(
  class: css.Class,
  src: Src,
  alt: String,
  attributes: List(Attribute),
) -> Element {
  element(
    "img",
    [class_attribute(class), ..attributes]
      |> list.append([Attribute("src", src.url), Attribute("alt", alt)]),
    [],
  )
}

/// Where an image lives. Only `gen/media.src` and `el.static_src` build one.
pub opaque type Src {
  Src(url: String)
}

/// A file under `priv/static`. The path must be a string literal; same fence as `static_sheet`.
pub fn static_src(path: String) -> Src {
  Src(static_path(path))
}

/// A `Src` for a URL assembled by generated code (`gen/media.src`).
@internal
pub fn media_src(url: String) -> Src {
  Src(url)
}

/// A place in a layout block for the message shown after a reload or move. The runtime writes its text content
/// once.
pub fn notice(class: css.Class) -> Element {
  element(
    "p",
    [
      class_attribute(class),
      Attribute("data-yumemi-notice", ""),
      Attribute("role", "status"),
      Attribute("hidden", ""),
    ],
    [],
  )
}

/// A `<dialog>`, for a confirmation step and the like (invoker commands). `key` must be a literal.
pub fn dialog(
  key: String,
  class: css.Class,
  attributes: List(Attribute),
  children: List(Element),
) -> Element {
  element(
    "dialog",
    [class_attribute(class), ..attributes]
      |> list.append([Attribute("id", dialog_id(key))]),
    children,
  )
}

/// A button that opens a `dialog` (`command="show-modal"`). Browsers without invoker commands are covered by the runtime.
pub fn dialog_opener(
  key: String,
  class: css.Class,
  children: List(Element),
) -> Element {
  dialog_button("show-modal", key, class, children)
}

/// A button that closes a `dialog` (`command="close"`).
pub fn dialog_closer(
  key: String,
  class: css.Class,
  children: List(Element),
) -> Element {
  dialog_button("close", key, class, children)
}

fn dialog_button(
  command: String,
  key: String,
  class: css.Class,
  children: List(Element),
) -> Element {
  element(
    "button",
    [
      class_attribute(class),
      Attribute("type", "button"),
      Attribute("command", command),
      Attribute("commandfor", dialog_id(key)),
    ],
    children,
  )
}

fn dialog_id(key: String) -> String {
  "yumemi-dialog-" <> key
}

/// The escape hatch for raw CSS: loads a `.css` file under `priv/static` with `<link>`. The generator checks
/// the file and counts the rules it contains.
pub fn stylesheet(sheet: Sheet) -> Element {
  element(
    "link",
    [Attribute("rel", "stylesheet"), Attribute("href", sheet.href)],
    [],
  )
}

/// The location of a `.css` file under `priv/static`; only `el.static_sheet` builds one.
pub opaque type Sheet {
  Sheet(href: String)
}

/// A `.css` file under `priv/static`. The path must be a string literal and may start with `/` or not.
pub fn static_sheet(path: String) -> Sheet {
  Sheet(static_path(path))
}

/// A path inside `priv/static`. Characters that leave the origin (`//`, `\`, `:`) or a `..` segment give a `/`
/// that points at nothing; the generator checks literals and the runtime refuses to read outside as well.
fn static_path(path: String) -> String {
  let path = case string.starts_with(path, "/") {
    True -> path
    False -> "/" <> path
  }
  case
    string.contains(path, "//")
    || string.contains(path, "\\")
    || string.contains(path, ":")
    || list.contains(string.split(path, "/"), "..")
  {
    True -> "/"
    False -> path
  }
}

fn badge_count(count: Option(Int)) -> String {
  case count {
    None -> ""
    Some(value) -> int.to_string(value)
  }
}

fn overlay_id(area: String) -> String {
  overlay_id_prefix <> area
}

fn each_modal_id(scope: String, row_key: String) -> String {
  "yumemi-row-overlay-"
  <> int.to_string(string.length(scope))
  <> "-"
  <> scope
  <> "-"
  <> int.to_string(string.length(row_key))
  <> "-"
  <> row_key
}

// Functions called by generated code and by html / attr only.

@internal
pub fn element(
  tag: String,
  attributes: List(Attribute),
  children: List(Element),
) -> Element {
  Node("", tag, attributes, children)
}

@internal
pub fn namespaced(
  namespace: String,
  tag: String,
  attributes: List(Attribute),
  children: List(Element),
) -> Element {
  Node(namespace, tag, attributes, children)
}

/// `<style>`. The content is raw text, so escaping does not protect it; `</` and `<!--` are broken so it cannot leave the element.
@internal
pub fn raw_text(
  tag: String,
  attributes: List(Attribute),
  content: String,
) -> Element {
  RawText(tag, attributes, neutralize(content))
}

@internal
pub fn attribute(name: String, value: String) -> Attribute {
  Attribute(name, value)
}

/// The place of a named escape hatch (called only by generated `gen/escapes`). The runtime calls `mount` on connect.
@internal
pub fn escape_point(
  name: String,
  attributes: List(Attribute),
  fallback: List(Element),
) -> Element {
  element(
    "yumemi-escape",
    list.append(attributes, [Attribute("name", name)]),
    fallback,
  )
}

/// Bundles several attributes into one attribute (live `bind` of generated code and the like).
@internal
pub fn attributes(attributes: List(Attribute)) -> Attribute {
  Attributes(attributes)
}

@internal
pub fn no_attribute() -> Attribute {
  NoAttribute
}

/// Turns a `css.Class` into a class attribute; the class name is obtained by adding the rule to the stylesheet of the page being rendered.
@internal
pub fn class_attribute(class: css.Class) -> Attribute {
  Attribute("class", sketch_css.class_name(class))
}

/// Renders a page body and writes the CSS of the classes used (and `extra_css`) in a `<style>` at the head of the body.
/// Returns a fragment of the `<style>` and the body content.
@internal
pub fn styled(body: fn() -> Element, extra_css: String) -> Element {
  let #(css, child) = sketch_css.collect(body)
  let css = case css, extra_css {
    "", extra -> extra
    css, "" -> css
    css, extra -> css <> "\n\n" <> extra
  }
  case css {
    "" -> child
    _ -> Fragment([RawText("style", [], neutralize(css)), child])
  }
}

// Name checks.

/// `[a-z][a-z0-9-]*`. The names of `attr.data` and `attr.aria` are bound to it; a bad name writes no attribute.
pub fn is_name(name: String) -> Bool {
  case string.to_graphemes(name) {
    [first, ..] as chars -> is_lower(first) && list.all(chars, is_name_char)
    [] -> False
  }
}

fn is_name_char(char: String) -> Bool {
  is_lower(char) || string.contains("0123456789-", char)
}

fn is_lower(char: String) -> Bool {
  string.contains("abcdefghijklmnopqrstuvwxyz", char)
}

pub fn is_custom_element_name(tag: String) -> Bool {
  is_name(tag) && string.contains(tag, "-") && !is_reserved(tag)
}

fn is_reserved(tag: String) -> Bool {
  case tag {
    "annotation-xml"
    | "color-profile"
    | "font-face"
    | "font-face-src"
    | "font-face-uri"
    | "font-face-format"
    | "font-face-name"
    | "missing-glyph" -> True
    _ -> False
  }
}

// Rendering to strings.

/// The element as HTML text (for tests and block lists).
pub fn to_string(element: Element) -> String {
  render(element, "")
}

/// Adds `<!doctype html>` and wraps in html and body (the same rule as lustre's `to_document_string`).
@internal
pub fn to_document_string(element: Element) -> String {
  "<!doctype html>\n" <> render(wrap_document(element), "")
}

fn render(element: Element, parent_namespace: String) -> String {
  case element {
    Text(content) -> escape(content)
    Fragment(children) -> render_all(children, parent_namespace)
    RawText(tag:, attributes:, content:) ->
      "<"
      <> tag
      <> render_attributes(attributes)
      <> ">"
      <> content
      <> "</"
      <> tag
      <> ">"
    Node(namespace:, tag:, attributes:, children:) -> {
      let #(attributes, children) =
        textarea_value(namespace, tag, attributes, children)
      let xmlns = case namespace != "" && namespace != parent_namespace {
        True -> " xmlns=\"" <> escape(namespace) <> "\""
        False -> ""
      }
      let open = "<" <> tag <> xmlns <> render_attributes(attributes) <> ">"
      case namespace == "" && is_void(tag) {
        True -> open
        False ->
          open
          <> leading_newline(tag, children)
          <> render_all(children, namespace)
          <> "</"
          <> tag
          <> ">"
      }
    }
  }
}

fn render_all(children: List(Element), namespace: String) -> String {
  children
  |> list.map(render(_, namespace))
  |> string.concat
}

/// A textarea ignores the `value` attribute (its initial value is its content). A `value` (live `bind`,
/// `attr.value`) is moved to the content when there is none and dropped from the attributes; otherwise an empty
/// textarea would render and a send would overwrite the initial value with "". Written content wins.
fn textarea_value(
  namespace: String,
  tag: String,
  attributes: List(Attribute),
  children: List(Element),
) -> #(List(Attribute), List(Element)) {
  case namespace, tag {
    "", "textarea" -> {
      let flat = flatten_attributes(attributes)
      let value =
        list.fold(flat, None, fn(found, attribute) {
          case attribute {
            Attribute("value", value) -> Some(value)
            _ -> found
          }
        })
      case value {
        None -> #(attributes, children)
        Some(value) -> #(
          list.filter(flat, fn(attribute) {
            case attribute {
              Attribute("value", _) -> False
              _ -> True
            }
          }),
          case children {
            [] -> [Text(value)]
            _ -> children
          },
        )
      }
    }
    _, _ -> #(attributes, children)
  }
}

/// The HTML parser drops one newline right after textarea, pre and listing. If the text starts with a newline, one is added so it is not lost.
fn leading_newline(tag: String, children: List(Element)) -> String {
  case tag, children {
    "textarea", [Text(content), ..]
    | "pre", [Text(content), ..]
    | "listing", [Text(content), ..]
    ->
      case string.starts_with(content, "\n") {
        True -> "\n"
        False -> ""
      }
    _, _ -> ""
  }
}

fn is_void(tag: String) -> Bool {
  case tag {
    "area"
    | "base"
    | "br"
    | "col"
    | "embed"
    | "hr"
    | "img"
    | "input"
    | "link"
    | "meta"
    | "param"
    | "source"
    | "track"
    | "wbr" -> True
    _ -> False
  }
}

/// Sorted by name; for a duplicated name the later one is kept (the same value a parser would read from lustre's
/// output). Only class values are joined with blanks; an empty class is not written.
fn render_attributes(attributes: List(Attribute)) -> String {
  attributes
  |> flatten_attributes
  |> list.filter_map(fn(attribute) {
    case attribute {
      Attribute("class", "") | Attribute("", _) | NoAttribute | Attributes(_) ->
        Error(Nil)
      Attribute(name, value) -> Ok(#(name, value))
    }
  })
  |> last_wins
  |> list.sort(fn(a, b) { string.compare(a.0, b.0) })
  |> list.map(fn(pair) {
    case pair.1 {
      "" -> " " <> pair.0
      value -> " " <> pair.0 <> "=\"" <> escape(value) <> "\""
    }
  })
  |> string.concat
}

fn flatten_attributes(attributes: List(Attribute)) -> List(Attribute) {
  list.flat_map(attributes, fn(attribute) {
    case attribute {
      Attributes(inner) -> flatten_attributes(inner)
      _ -> [attribute]
    }
  })
}

/// Keeps only the first occurrence when scanning from the back (class values are joined); does not rely on a stable order.
fn last_wins(pairs: List(#(String, String))) -> List(#(String, String)) {
  list.fold(list.reverse(pairs), [], fn(kept, pair) {
    case list.key_find(kept, pair.0), pair.0 {
      Ok(later), "class" -> list.key_set(kept, "class", pair.1 <> " " <> later)
      Ok(_), _ -> kept
      Error(_), _ -> [pair, ..kept]
    }
  })
}

/// Body and attribute escaping use the same five characters (as houdini). HTML needs `& < >` in text and `& "` in attributes; this is a superset.
@internal
pub fn escape(content: String) -> String {
  content
  |> string.replace("&", "&amp;")
  |> string.replace("<", "&lt;")
  |> string.replace(">", "&gt;")
  |> string.replace("\"", "&quot;")
  |> string.replace("'", "&#39;")
}

fn neutralize(content: String) -> String {
  content
  |> string.replace("</", "<\\/")
  |> string.replace("<!--", "<\\!--")
}

type DocumentKind {
  Html
  HeadOnly
  BodyOnly
  HeadAndBody
  Other
}

fn document_kind(element: Element) -> DocumentKind {
  case element {
    Node(tag: "html", ..) -> Html
    Node(tag: "head", ..) -> HeadOnly
    Node(tag: "body", ..) -> BodyOnly
    Fragment([child]) -> document_kind(child)
    Fragment([head, body]) ->
      case document_kind(head), document_kind(body) {
        HeadOnly, BodyOnly -> HeadAndBody
        _, _ -> Other
      }
    _ -> Other
  }
}

fn wrap_document(element: Element) -> Element {
  case document_kind(element) {
    Html -> element
    HeadOnly | BodyOnly | HeadAndBody -> Node("", "html", [], [element])
    Other -> Node("", "html", [], [Node("", "body", [], [element])])
  }
}
