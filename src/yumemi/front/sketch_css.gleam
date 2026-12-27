import gleam/dynamic.{type Dynamic}
import gleam/float
import gleam/int
import gleam/list
import gleam/string
import sketch
import sketch/css as sketch_css
import sketch/css/length
import sketch/css/media
import sketch/internals/cache/cache as sketch_style
import yumemi/front/css
import yumemi/front/track

@external(javascript, "./sheet_ffi.mjs", "add")
fn add_rule(name: String, css: String) -> Nil

@external(javascript, "./sheet_ffi.mjs", "start")
fn start_collecting() -> Dynamic

@external(javascript, "./sheet_ffi.mjs", "finish")
fn finish_collecting(previous: Dynamic) -> String

/// The class name of a `css.Class`. The style list is turned into CSS text by sketch and the name is the
/// FNV-1a hash of that text with the class name masked. sketch's own name is a hash of the style's
/// `string.inspect`, which changes when a bundler or minifier renames constructors; the CSS text does not
/// depend on constructor names, so the same style gets the same name under node, a worker or a minified
/// bundle. Adds the rule when a `collect` is in progress.
@internal
pub fn class_name(class: css.Class) -> String {
  case css.class_styles(class) {
    [] -> ""
    _ -> stable_class_name(class)
  }
}

fn stable_class_name(class: css.Class) -> String {
  let #(sheet, raw) =
    css.class_styles(class)
    |> list.flat_map(to_sketch)
    |> sketch_css.class
    |> sketch.class_name(new_sheet())
  let template = string.replace(sketch.render(sheet), raw, "\u{1}")
  let name = "css-" <> stable_hash(template)
  add_rule(name, string.replace(template, "\u{1}", name))
  name
}

/// Collects the CSS of the classes used while rendering `body`. Returns `#(css_text, body_value)`.
@internal
pub fn collect(body: fn() -> a) -> #(String, a) {
  let previous = start_collecting()
  let value = body()
  #(finish_collecting(previous), value)
}

fn new_sheet() -> sketch.StyleSheet {
  let assert Ok(sheet) = sketch.stylesheet(strategy: sketch.Ephemeral)
  sheet
}

/// Applies FNV-1a (32 bit) to the UTF-8 bytes and writes 8 upper-case hex digits. The multiplication is
/// split into a 2^24 term and a 403 term so JS numbers never exceed 2^53.
@internal
pub fn stable_hash(text: String) -> String {
  fnv(<<text:utf8>>, 2_166_136_261)
  |> int.to_base16
  |> string.pad_start(8, "0")
}

fn fnv(bytes: BitArray, hash: Int) -> Int {
  case bytes {
    <<byte, rest:bytes>> -> {
      let low = hash % 256
      let mixed = hash - low + int.bitwise_exclusive_or(low, byte)
      fnv(rest, { mixed % 256 * 16_777_216 + mixed * 403 } % 4_294_967_296)
    }
    _ -> hash
  }
}

/// A colour as CSS text. A malformed `Hex` or `Token` becomes `unset`, so nothing that could leave the declaration is written.
pub fn paint_to_string(paint: css.Paint) -> String {
  case paint {
    css.Hex(value) ->
      case valid_hex(value) {
        True -> string.lowercase(value)
        False -> "unset"
      }
    css.Token(name) ->
      case valid_var_name(name) {
        True -> "var(--" <> name <> ")"
        False -> "unset"
      }
    css.Theme(slot) -> "var(" <> theme_variable(slot) <> ")"
    css.Mix(a:, b:, percent:) ->
      "color-mix(in oklab, "
      <> paint_to_string(a)
      <> " "
      <> int.to_string(int.clamp(percent, 0, 100))
      <> "%, "
      <> paint_to_string(b)
      <> ")"
    css.Transparent -> "transparent"
    css.CurrentColor -> "currentcolor"
  }
}

/// The custom property names of the page colours (written by the framework on the body).
pub fn theme_variable(slot: css.ThemeSlot) -> String {
  case slot {
    css.ThemeBackground -> "--yumemi-theme-bg"
    css.ThemeText -> "--yumemi-theme-text"
    css.ThemeAccent -> "--yumemi-theme-accent"
  }
}

/// Whether the text is `#` followed by six hex digits.
pub fn valid_hex(value: String) -> Bool {
  case string.to_graphemes(value) {
    ["#", ..digits] ->
      list.length(digits) == 6
      && list.all(digits, fn(digit) {
        string.contains("0123456789abcdefABCDEF", digit)
      })
    _ -> False
  }
}

pub fn to_sketch(style: css.Style) -> List(sketch_css.Style) {
  case style {
    css.Color(value) -> [sketch_css.color(paint_to_string(value))]
    css.Background(value) -> [
      sketch_css.background_color(paint_to_string(value)),
    ]
    css.Border(edge:, width:, style:, color:) -> [
      border(edge, width, style, color),
    ]
    css.Outline(width:, offset:, color:) -> [
      sketch_css.outline_style("solid"),
      sketch_css.outline_width(length_to_string(width)),
      sketch_css.outline_offset(length_to_string(offset)),
      sketch_css.outline_color(paint_to_string(color)),
    ]
    css.Crop(fit:, ratio:) -> [
      sketch_css.object_fit(object_fit(fit)),
      sketch_css.aspect_ratio(aspect_ratio(ratio)),
    ]
    css.Sizing(box:) -> [sketch_css.box_sizing(box_sizing(box))]
    css.Marker(marker:) -> [sketch_css.list_style(list_marker(marker))]
    css.Decoration(line:) -> [
      sketch_css.text_decoration(text_decoration(line)),
    ]
    css.Wrap(wrap:) -> [sketch_css.overflow_wrap(overflow_wrap(wrap))]
    css.Space(property:, value:) -> [space(property, value)]
    css.Text(family:, size:, weight:, line_height:) -> [
      sketch_css.font_family(font_family(family)),
      sketch_css.font_size_(length_to_string(size)),
      sketch_css.font_weight(font_weight(weight)),
      sketch_css.line_height(length_to_string(line_height)),
    ]
    css.Flow(flow) -> flow_style(flow)
    css.TextAlign(align) -> [sketch_css.text_align(text_align(align))]
    css.Center -> [
      sketch_css.margin_left_("auto"),
      sketch_css.margin_right_("auto"),
    ]
    css.OverflowX(overflow:) -> [
      sketch_css.overflow_x(overflow_value(overflow)),
    ]
    css.Spaces(white_space:) -> [
      sketch_css.white_space(white_space_value(white_space)),
    ]
    css.Slant(slant:) -> [sketch_css.font_style(slant_value(slant))]
    css.Hide -> [sketch_css.display("none")]
    css.State(state, styles) -> state_style(state, styles)
    css.Responsive(at, styles) -> {
      let #(hovers, styles) = list.partition(styles, is_hover_capable)
      [
        sketch_css.media(breakpoint(at), list.flat_map(styles, in_media)),
        ..list.flat_map(hovers, fn(style) {
          hover_capable_in(media.to_string(breakpoint(at)) <> " and", style)
        })
      ]
    }
  }
}

fn space(property: css.SpaceProperty, value: css.Length) -> sketch_css.Style {
  case property {
    css.Margin -> sketch_css.margin_(length_to_string(value))
    css.Padding -> sketch_css.padding_(length_to_string(value))
    css.PaddingLeft -> sketch_css.padding_left_(length_to_string(value))
    css.Gap -> sketch_css.gap_(length_to_string(value))
    css.Width -> sketch_css.width_(length_to_string(value))
    css.Height -> sketch_css.height_(length_to_string(value))
    css.Radius -> sketch_css.border_radius_(length_to_string(value))
    css.MinWidth -> sketch_css.min_width_(length_to_string(value))
    css.MinHeight -> sketch_css.min_height_(length_to_string(value))
    css.MaxWidth -> sketch_css.max_width_(length_to_string(value))
  }
}

fn border(
  edge: css.BorderEdge,
  width: css.Length,
  style: css.BorderStyle,
  color: css.Paint,
) -> sketch_css.Style {
  let value =
    length_to_string(width)
    <> " "
    <> border_style(style)
    <> " "
    <> paint_to_string(color)
  case edge {
    css.AllEdges -> sketch_css.border(value)
    css.TopEdge -> sketch_css.border_top(value)
    css.BottomEdge -> sketch_css.border_bottom(value)
    css.LeftEdge -> sketch_css.border_left(value)
    css.RightEdge -> sketch_css.border_right(value)
  }
}

fn overflow_value(value: css.Overflow) -> String {
  case value {
    css.OverflowAuto -> "auto"
    css.OverflowHidden -> "hidden"
    css.OverflowVisible -> "visible"
    css.OverflowScroll -> "scroll"
  }
}

fn white_space_value(value: css.WhiteSpace) -> String {
  case value {
    css.SpaceNormal -> "normal"
    css.Pre -> "pre"
    css.PreWrap -> "pre-wrap"
    css.PreLine -> "pre-line"
    css.NoWrap -> "nowrap"
  }
}

fn slant_value(value: css.FontSlant) -> String {
  case value {
    css.Upright -> "normal"
    css.Italic -> "italic"
  }
}

fn text_align(value: css.TextAlignment) -> String {
  case value {
    css.TextStart -> "start"
    css.TextCenter -> "center"
    css.TextEnd -> "end"
  }
}

fn border_style(value: css.BorderStyle) -> String {
  case value {
    css.Solid -> "solid"
    css.Dashed -> "dashed"
    css.Dotted -> "dotted"
  }
}

fn object_fit(value: css.ObjectFit) -> String {
  case value {
    css.Cover -> "cover"
    css.Contain -> "contain"
    css.Fill -> "fill"
    css.ScaleDown -> "scale-down"
    css.FitNone -> "none"
  }
}

fn box_sizing(value: css.BoxSizing) -> String {
  case value {
    css.BorderBox -> "border-box"
    css.ContentBox -> "content-box"
  }
}

fn list_marker(value: css.ListMarker) -> String {
  case value {
    css.NoMarker -> "none"
  }
}

fn text_decoration(value: css.TextDecoration) -> String {
  case value {
    css.NoDecoration -> "none"
    css.Underline -> "underline"
  }
}

fn overflow_wrap(value: css.OverflowWrap) -> String {
  case value {
    css.Anywhere -> "anywhere"
    css.BreakWord -> "break-word"
    css.WrapNormal -> "normal"
  }
}

fn aspect_ratio(value: css.Ratio) -> String {
  float.to_string(value.width) <> " / " <> float.to_string(value.height)
}

fn flow_style(flow: css.Flow) -> List(sketch_css.Style) {
  case flow {
    css.Stack(gap:) -> [
      sketch_css.display("flex"),
      sketch_css.flex_direction("column"),
      sketch_css.gap_(length_to_string(gap)),
    ]
    css.Row(gap:, wrap:) -> [
      sketch_css.display("flex"),
      sketch_css.flex_direction("row"),
      sketch_css.gap_(length_to_string(gap)),
      sketch_css.flex_wrap(case wrap {
        True -> "wrap"
        False -> "nowrap"
      }),
    ]
    css.Grid(cols:, gap:) -> [
      sketch_css.display("grid"),
      sketch_css.grid_template_columns(
        "repeat(" <> int.to_string(cols) <> ", minmax(0, 1fr))",
      ),
      sketch_css.gap_(length_to_string(gap)),
    ]
    css.GridTracks(cols:, gap:) -> [
      sketch_css.display("grid"),
      sketch_css.grid_template_columns(
        cols
        |> list.map(track.to_css)
        |> string.join(" "),
      ),
      sketch_css.gap_(length_to_string(gap)),
    ]
    css.Scroller -> [
      sketch_css.display("flex"),
      sketch_css.overflow_x("auto"),
    ]
  }
}

/// Of the `aria-current` values only `false` means "not current" (WAI-ARIA); `step`, `location`, `true` and
/// the like count as current too, not just `page`.
const current_selector = "[aria-current]:not([aria-current=\"false\"])"

fn state_style(
  state: css.Interaction,
  styles: List(css.Style),
) -> List(sketch_css.Style) {
  let styles = list.flat_map(styles, to_sketch)
  case state {
    css.Hover -> [sketch_css.hover(styles)]
    css.Focus -> [sketch_css.focus(styles)]
    css.FocusVisible -> [sketch_css.focus_visible(styles)]
    css.HoverCapable -> [
      sketch_style.Media(hover_capable_query, [sketch_css.hover(styles)]),
    ]
    css.Disabled -> [sketch_css.disabled(styles)]
    css.Current -> [sketch_css.selector(current_selector, styles)]
    css.Waiting -> component_state("waiting", styles)
    css.Succeeded -> component_state("ok", styles)
    css.Failed -> component_state("error", styles)
    css.SentOk(service) -> sent_ok_state(service, styles)
    css.ThemeImage -> [sketch_css.selector(theme_image_selector, styles)]
  }
}

/// Inside a page with a background image; the framework sets the marker on the body.
const theme_image_selector = ":is([data-yumemi-theme-image] *)"

/// A custom state of an ancestor interactive component. Browsers with `:state()` get
/// `:state(x)` inside `@supports selector(:state(x))`; others get the `data-yumemi-state` attribute that the
/// runtime mirrors (two rules).
fn component_state(
  name: String,
  styles: List(sketch_css.Style),
) -> List(sketch_css.Style) {
  [
    sketch_style.Media("@supports selector(:state(" <> name <> "))", [
      sketch_css.selector(state_selector(name), styles),
    ]),
    sketch_style.Media("@supports not selector(:state(" <> name <> "))", [
      sketch_css.selector(state_attribute_selector(name), styles),
    ]),
  ]
}

/// The last send of the named service succeeded. The runtime sets both `ok` and `sent-<service>` on the host.
/// No rule is written for a name that is not a snake-case service name.
fn sent_ok_state(
  service: String,
  styles: List(sketch_css.Style),
) -> List(sketch_css.Style) {
  case is_service_name(service) {
    False -> []
    True -> [
      sketch_style.Media("@supports selector(:state(ok))", [
        sketch_css.selector(sent_ok_selector(service), styles),
      ]),
      sketch_style.Media("@supports not selector(:state(ok))", [
        sketch_css.selector(sent_ok_attribute_selector(service), styles),
      ]),
    ]
  }
}

fn sent_ok_selector(service: String) -> String {
  ":is(:state(ok):state(sent-" <> service <> ") *)"
}

fn sent_ok_attribute_selector(service: String) -> String {
  ":is([data-yumemi-state~=\"ok\"][data-yumemi-state~=\"sent-"
  <> service
  <> "\"] *)"
}

fn is_service_name(service: String) -> Bool {
  service != ""
  && list.all(string.to_graphemes(service), fn(char) {
    string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", char)
  })
}

fn state_selector(name: String) -> String {
  ":is(:state(" <> name <> ") *)"
}

fn state_attribute_selector(name: String) -> String {
  ":is([data-yumemi-state~=\"" <> name <> "\"] *)"
}

/// A state inside `Responsive`. sketch drops at-rules inside a media query, so two selectors are listed
/// instead of wrapping in `@supports` (`:is()` keeps the rule even when it contains an unreadable selector).
fn component_state_in_media(
  state: css.Interaction,
  styles: List(css.Style),
) -> List(sketch_css.Style) {
  let styles = list.flat_map(styles, to_sketch)
  case state {
    css.SentOk(service) ->
      case is_service_name(service) {
        False -> []
        True -> [
          sketch_css.selector(sent_ok_selector(service), styles),
          sketch_css.selector(sent_ok_attribute_selector(service), styles),
        ]
      }
    _ -> {
      let name = case state {
        css.Waiting -> "waiting"
        css.Succeeded -> "ok"
        _ -> "error"
      }
      [
        sketch_css.selector(state_selector(name), styles),
        sketch_css.selector(state_attribute_selector(name), styles),
      ]
    }
  }
}

/// A media query for hover-capable devices only. sketch's `media.Query` has no `hover`, so the sketch
/// `Media` is built from text (same shape as `css.media`; inside the `@media` the class `:hover` is used,
/// with the same specificity as `Hover`).
const hover_capable_query = "@media (hover: hover)"

fn is_hover_capable(style: css.Style) -> Bool {
  case style {
    css.State(css.HoverCapable, _) -> True
    _ -> False
  }
}

fn in_media(style: css.Style) -> List(sketch_css.Style) {
  case style {
    css.State(css.Waiting as state, styles)
    | css.State(css.Succeeded as state, styles)
    | css.State(css.Failed as state, styles)
    | css.State(css.SentOk(..) as state, styles) ->
      component_state_in_media(state, styles)
    _ -> to_sketch(style)
  }
}

/// `HoverCapable` inside `Responsive`. sketch drops a media query inside a media query, so the width
/// media and `(hover: hover)` are joined with `and` into one.
fn hover_capable_in(
  prefix: String,
  style: css.Style,
) -> List(sketch_css.Style) {
  case style {
    css.State(css.HoverCapable, styles) -> [
      sketch_style.Media(prefix <> " (hover: hover)", [
        sketch_css.hover(list.flat_map(styles, to_sketch)),
      ]),
    ]
    _ -> to_sketch(style)
  }
}

fn breakpoint(value: css.Breakpoint) -> media.Query {
  case value {
    css.SP -> media.max_width(length.px(767))
    css.PC -> media.min_width(length.px(1024))
    css.Tablet ->
      media.and(
        media.min_width(length.px(768)),
        media.max_width(length.px(1023)),
      )
  }
}

/// A length as CSS text. `Px` and `Rem` use the same text as sketch's `length.to_string` (`8.0px`), so output
/// does not change.
pub fn length_to_string(value: css.Length) -> String {
  case value {
    css.Px(value) -> float.to_string(value) <> "px"
    css.Rem(value) -> float.to_string(value) <> "rem"
    css.Var(name) ->
      case valid_var_name(name) {
        True -> "var(--" <> name <> ")"
        False -> "unset"
      }
    css.Env(edge) -> "env(safe-area-inset-" <> safe_area(edge) <> ", 0px)"
    css.Dvh(value) -> float.to_string(value) <> "dvh"
  }
}

/// Whether a `Var` name is non-empty and only `[a-z0-9-]`.
pub fn valid_var_name(name: String) -> Bool {
  name != ""
  && list.all(string.to_utf_codepoints(name), fn(codepoint) {
    let code = string.utf_codepoint_to_int(codepoint)
    { code >= 97 && code <= 122 } || { code >= 48 && code <= 57 } || code == 45
  })
}

fn safe_area(edge: css.SafeArea) -> String {
  case edge {
    css.SafeTop -> "top"
    css.SafeRight -> "right"
    css.SafeBottom -> "bottom"
    css.SafeLeft -> "left"
  }
}

/// A font family list as CSS text. `Named` text passes the `valid_font_family` fence.
pub fn font_family(value: css.FontFamily) -> String {
  case value {
    css.System -> "system-ui"
    css.SansSerif -> "sans-serif"
    css.Serif -> "serif"
    css.Monospace -> "monospace"
    css.Named(value) ->
      case valid_font_family(value) {
        True -> value
        False -> "unset"
      }
  }
}

/// Whether a `Named` comma-separated list consists only of `var(--<name>)`, quoted names, or unquoted names
/// (`[A-Za-z0-9_-]` words joined by single spaces). Otherwise `unset`, as with `Hex` and `Token`: a value from
/// the database never writes characters that leave the declaration.
pub fn valid_font_family(value: String) -> Bool {
  value
  |> string.split(",")
  |> list.all(fn(item) { font_family_item(string.trim(item)) })
}

fn font_family_item(item: String) -> Bool {
  case item {
    "var(--" <> rest ->
      case string.ends_with(rest, ")") {
        True -> valid_var_name(string.drop_end(rest, 1))
        False -> False
      }
    "\"" <> rest -> quoted_font_name(rest, "\"")
    "'" <> rest -> quoted_font_name(rest, "'")
    _ ->
      item != ""
      && list.all(string.split(item, " "), fn(word) {
        word != ""
        && list.all(string.to_utf_codepoints(word), fn(codepoint) {
          let code = string.utf_codepoint_to_int(codepoint)
          { code >= 97 && code <= 122 }
          || { code >= 65 && code <= 90 }
          || { code >= 48 && code <= 57 }
          || code == 45
          || code == 95
        })
      })
  }
}

/// A quoted name: non-empty, without quotes, backslash, `;`, `{`, `}`, `<`, `>`, `(`, `)`, `/`, `*` or control characters.
fn quoted_font_name(rest: String, quote: String) -> Bool {
  case string.ends_with(rest, quote) {
    False -> False
    True -> {
      let name = string.drop_end(rest, 1)
      name != ""
      && list.all(string.to_utf_codepoints(name), fn(codepoint) {
        let code = string.utf_codepoint_to_int(codepoint)
        code >= 32
        && code != 127
        && !list.contains(
          [34, 39, 92, 59, 123, 125, 60, 62, 40, 41, 47, 42],
          code,
        )
      })
    }
  }
}

fn font_weight(value: css.FontWeight) -> String {
  case value {
    css.Normal -> "400"
    css.Medium -> "500"
    css.SemiBold -> "600"
    css.Bold -> "700"
  }
}
