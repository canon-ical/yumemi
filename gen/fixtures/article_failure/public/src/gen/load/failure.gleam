//// GENERATED from public/src/failure.gleam [sha256:195d081ce050] — do not edit

import blocks/failure_note
import blocks/feed
import blocks/site_header
import gen/load/layout
import gen/out/widget_list
import gleam/list
import gleam/option.{type Option, None, Some}
import style
import yumemi/blob.{type Blob}
import yumemi/front/css
import yumemi/front/el
import yumemi/front/html
import yumemi/front/theme

pub type Vars {
  Vars(failure: String, route: String, www_origin: String, auth_origin: String)
}

pub type Data {
  Data(layout: layout.Data, vars: Vars)
}

pub fn load(vars: Vars, widget_list: Option(widget_list.Out)) -> Data {
  Data(layout: layout.load(widget_list), vars: vars)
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
      html.title([], "yumemi front fixture"),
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
    styled_area("header", style.bar, layout_placement_0(it)),
    styled_area(
      "page",
      style.page,
      list.flatten([layout_placement_1(it), page_children(it)]),
    ),
    styled_area("footer", style.bar, []),
  ])
}

fn page_children(it: Data) -> List(el.Element) {
  [
    html.div_(
      [el.attribute("data-yumemi-grid", "page:failure")],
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

fn layout_placement_0(_it: Data) -> List(el.Element) {
  [site_header.view(Nil)]
}

fn layout_placement_1(it: Data) -> List(el.Element) {
  case it.layout.widget_list {
    Some(out) -> [feed.view(out)]
    None -> []
  }
}

fn page_placement_0(it: Data) -> List(el.Element) {
  [
    failure_note.view(
      Nil,
      failure_note.Arg(failure: it.vars.failure, route: it.vars.route),
    ),
  ]
}

pub fn render_bare(it: Data) -> el.Element {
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
      html.title([], "yumemi front fixture"),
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
        fn() { bare_view(it) },
        theme.body_rule(page_theme, theme_defaults(), theme_image_url),
      ),
    ]),
  ])
}

fn bare_view(it: Data) -> el.Element {
  html.div_([el.attribute("data-yumemi-failure", "bare")], page_children(it))
}
