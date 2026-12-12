//// GENERATED from public/src/pages/note/arg_id/page.gleam [sha256:4d04ffe476de] — do not edit

import blocks/note
import gen/load/layout
import gen/out/note_read
import gleam/list
import gleam/option.{type Option, None}
import style
import yumemi/blob.{type Blob}
import yumemi/front/css
import yumemi/front/el
import yumemi/front/html
import yumemi/front/theme

pub type Vars {
  Vars(id: String)
}

pub type Data {
  Data(layout: layout.Data, vars: Vars, note_read: note_read.Out)
}

pub fn load(vars: Vars, note_read: note_read.Out) -> Data {
  Data(layout: layout.load(), vars: vars, note_read: note_read)
}

pub fn render(it: Data) -> el.Element {
  let page_theme = None
  html.html([el.attribute("lang", "ja")], [
    html.head([], [
      html.meta([el.attribute("charset", "utf-8")]),
      html.meta([
        el.attribute("name", "viewport"),
        el.attribute(
          "content",
          "width=device-width, initial-scale=1, viewport-fit=cover",
        ),
      ]),
      html.title([], "both targets fixture"),
      el.element(
        "link",
        [
          el.attribute("rel", "stylesheet"),
          el.attribute("href", "/fixture.css"),
        ],
        [],
      ),
    ]),
    html.body_([theme_image_attribute(page_theme)], [
      el.styled(
        fn() { view(it) },
        theme.body_rule(page_theme, theme_defaults(), theme_image_url),
      ),
    ]),
  ])
}

fn theme_defaults() -> theme.Defaults {
  theme.Defaults(
    background: "#FAF7F0",
    text: "#3D2419",
    accent: "#A93632",
    background_image: None,
  )
}

fn theme_image_attribute(value: Option(theme.PageTheme)) -> el.Attribute {
  case theme.has_image(value, theme_defaults()) {
    True -> el.attribute("data-yumemi-theme-image", "")
    False -> el.no_attribute()
  }
}

fn theme_image_url(value: Blob) -> String {
  blob.to_string(value)
}

pub fn view(it: Data) -> el.Element {
  html.div_([el.attribute("data-yumemi-grid", "layout")], [
    styled_area("page", style.page, page_children(it)),
  ])
}

fn page_children(it: Data) -> List(el.Element) {
  [
    html.div_(
      [el.attribute("data-yumemi-grid", "page:pages/note/arg_id/page")],
      list.flatten([
        [styled_area("page", style.page, page_placement_0(it))],
      ]),
    ),
  ]
}

fn styled_area(
  name: String,
  styles: List(css.Style),
  children: List(el.Element),
) -> el.Element {
  html.div(
    css.class(styles),
    [el.attribute("data-yumemi-area", name)],
    children,
  )
}

fn page_placement_0(it: Data) -> List(el.Element) {
  [note.view(it.note_read, note.Arg(id: it.vars.id))]
}

pub type BlockNote {
  BlockNote(vars: Vars, note_read: note_read.Out)
}

/// The fragment of the `Fixed` Block Note (the shell's `x-yumemi-block: note`).
pub fn block_note(vars: Vars, note_read: note_read.Out) -> el.Element {
  el.styled(
    fn() {
      el.fragment(block_note_view(BlockNote(vars: vars, note_read: note_read)))
    },
    "",
  )
}

fn block_note_view(it: BlockNote) -> List(el.Element) {
  let block_children = {
    [note.view(it.note_read, note.Arg(id: it.vars.id))]
  }
  [
    el.element("yumemi-block", [el.attribute("name", "note")], block_children),
  ]
}
