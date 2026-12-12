//// GENERATED from public/src/pages/status/page.gleam [sha256:540a7041c046] — do not edit

import blocks/status
import gen/load/layout
import gleam/list
import gleam/option.{type Option, None}
import style
import yumemi/blob.{type Blob}
import yumemi/front/css
import yumemi/front/el
import yumemi/front/html
import yumemi/front/theme

pub type Vars {
  Vars
}

pub type Data {
  Data(layout: layout.Data, vars: Vars)
}

pub fn load(vars: Vars) -> Data {
  Data(layout: layout.load(), vars: vars)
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
      [el.attribute("data-yumemi-grid", "page:pages/status/page")],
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

fn page_placement_0(_it: Data) -> List(el.Element) {
  [status.view(Nil)]
}

pub type BlockStatus {
  BlockStatus(vars: Vars)
}

/// The fragment of the `Fixed` Block Status (the shell's `x-yumemi-block: status`).
pub fn block_status(vars: Vars) -> el.Element {
  el.styled(
    fn() { el.fragment(block_status_view(BlockStatus(vars: vars))) },
    "",
  )
}

fn block_status_view(_it: BlockStatus) -> List(el.Element) {
  let block_children = {
    [status.view(Nil)]
  }
  [
    el.element("yumemi-block", [el.attribute("name", "status")], block_children),
  ]
}
