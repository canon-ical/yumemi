//// Page, layout, frame and area declarations of a face: which blocks sit in which grid
//// areas at which breakpoint. Layout, page, frame and area are opaque; build them with their
//// constructor functions and refine them with `with_*` builders.
////
//// ```gleam
//// let body = front.area("body", css.Stack(gap: css.Rem(1.0)))
//// let sp = front.frame([body]) |> front.with_placements([front.Fixed("body", block, front.Flow)])
//// let layout = front.layout(sp)
//// let page = front.page(layout, sp)
//// ```
////
//// Reference: <https://yumemi.dev/references/front>

import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/front/css
import yumemi/front/sketch_css
import yumemi/front/track

/// A variable a page or layout reads from the request.
pub type Var {
  Var(name: String, from: From)
}

/// Where a variable gets its value.
pub type From {
  Path(String)
  Query(String)
  Session(SessionKey)
  Origin(face: String)
  AuthOrigin
  /// The route spelling of the page being rendered (for example `/rosters/:id`). It never
  /// contains the request URL. Allowed on layouts and pages.
  CurrentRoute
  /// The failure kind: `"forbidden"` (401, 403), `"not_found"` (404 and other 4xx) or
  /// `"unavailable"` (5xx and exceptions). Allowed only on a face's failure page.
  Failure
}

/// Which session value a `Session` variable reads.
pub type SessionKey {
  SubjectHandle
  SubjectId
}

/// The layout shared by the pages of a face.
pub opaque type Layout(service, block) {
  Layout(
    vars: List(Var),
    sp: Frame(service, block),
    pc: Option(Frame(service, block)),
    tablet: Option(Frame(service, block)),
  )
}

/// A layout with the given small-screen frame.
pub fn layout(sp: Frame(service, block)) -> Layout(service, block) {
  Layout(vars: [], sp:, pc: None, tablet: None)
}

/// Sets the variables the layout reads.
pub fn with_layout_vars(
  layout: Layout(service, block),
  vars: List(Var),
) -> Layout(service, block) {
  Layout(..layout, vars:)
}

/// Sets the layout's frame for wide screens.
pub fn with_layout_pc(
  layout: Layout(service, block),
  pc: Frame(service, block),
) -> Layout(service, block) {
  Layout(..layout, pc: Some(pc))
}

/// Sets the layout's frame for tablets.
pub fn with_layout_tablet(
  layout: Layout(service, block),
  tablet: Frame(service, block),
) -> Layout(service, block) {
  Layout(..layout, tablet: Some(tablet))
}

/// One page: a layout and the frames that place the page's blocks.
pub opaque type Page(service, block) {
  Page(
    of: Option(service),
    layout: Layout(service, block),
    theme: Option(String),
    vars: List(Var),
    sp: Frame(service, block),
    pc: Option(Frame(service, block)),
    tablet: Option(Frame(service, block)),
  )
}

/// A page in `layout` with the given small-screen frame.
pub fn page(
  layout: Layout(service, block),
  sp: Frame(service, block),
) -> Page(service, block) {
  Page(of: None, layout:, theme: None, vars: [], sp:, pc: None, tablet: None)
}

/// Names the service that backs the page.
pub fn with_of(
  page: Page(service, block),
  of: service,
) -> Page(service, block) {
  Page(..page, of: Some(of))
}

/// Selects a page theme by the name of the field that carries it.
pub fn with_theme(
  page: Page(service, block),
  theme: String,
) -> Page(service, block) {
  Page(..page, theme: Some(theme))
}

/// Sets the variables the page reads.
pub fn with_vars(
  page: Page(service, block),
  vars: List(Var),
) -> Page(service, block) {
  Page(..page, vars:)
}

/// Sets the page's frame for wide screens.
pub fn with_pc(
  page: Page(service, block),
  pc: Frame(service, block),
) -> Page(service, block) {
  Page(..page, pc: Some(pc))
}

/// Sets the page's frame for tablets.
pub fn with_tablet(
  page: Page(service, block),
  tablet: Frame(service, block),
) -> Page(service, block) {
  Page(..page, tablet: Some(tablet))
}

/// A grid of areas and the blocks placed in them. Empty `cols` and `template` fall back to
/// defaults derived from the areas.
pub opaque type Frame(service, block) {
  Frame(
    areas: List(Area),
    placements: List(Placement(service, block)),
    cols: List(track.Track),
    rows: List(track.Track),
    template: List(List(String)),
    style: List(css.Style),
  )
}

/// A frame with the given areas and no placements.
pub fn frame(areas: List(Area)) -> Frame(service, block) {
  Frame(areas:, placements: [], cols: [], rows: [], template: [], style: [])
}

/// Sets the blocks placed in the areas.
pub fn with_placements(
  frame: Frame(service, block),
  placements: List(Placement(service, block)),
) -> Frame(service, block) {
  Frame(..frame, placements:)
}

/// Sets the column tracks.
pub fn with_cols(
  frame: Frame(service, block),
  cols: List(track.Track),
) -> Frame(service, block) {
  Frame(..frame, cols:)
}

/// Sets the row tracks.
pub fn with_rows(
  frame: Frame(service, block),
  rows: List(track.Track),
) -> Frame(service, block) {
  Frame(..frame, rows:)
}

/// Sets the grid template: one list of area names per row.
pub fn with_template(
  frame: Frame(service, block),
  template: List(List(String)),
) -> Frame(service, block) {
  Frame(..frame, template:)
}

/// Applies styles to the grid element itself (`data-yumemi-grid`). Columns, rows and gap
/// come from the other fields, so use the styles for anything else.
pub fn with_style(
  frame: Frame(service, block),
  style: List(css.Style),
) -> Frame(service, block) {
  Frame(..frame, style:)
}

/// The styles applied to the grid element of a frame.
@internal
pub fn frame_style(frame: Frame(service, block)) -> List(css.Style) {
  frame.style
}

/// The column tracks written on a frame (before defaults are applied).
@internal
pub fn frame_cols(frame: Frame(service, block)) -> List(track.Track) {
  frame.cols
}

/// The row tracks written on a frame.
@internal
pub fn frame_rows(frame: Frame(service, block)) -> List(track.Track) {
  frame.rows
}

/// The template written on a frame (before defaults are applied).
@internal
pub fn frame_template(frame: Frame(service, block)) -> List(List(String)) {
  frame.template
}

/// The variables of a layout.
@internal
pub fn layout_vars(layout: Layout(service, block)) -> List(Var) {
  layout.vars
}

/// The variables of a page.
@internal
pub fn page_vars(page: Page(service, block)) -> List(Var) {
  page.vars
}

/// The pin of an area.
@internal
pub fn area_pin(area: Area) -> css.Pin {
  area.pin
}

/// The default column tracks of a small screen.
pub const default_sp_cols: List(track.Track) = [track.Fr(1)]

/// The default column tracks of wide screens.
pub const default_wide_cols: List(track.Track) = [
  track.Fr(1),
  track.Minmax(min: track.RemSize(12.0), max: track.RemSize(20.0)),
]

/// The column tracks of a frame at a breakpoint, with defaults for empty `cols`.
pub fn resolved_cols(
  frame: Frame(service, block),
  at: css.Breakpoint,
) -> List(track.Track) {
  case frame.cols {
    [] ->
      case at {
        css.SP -> default_sp_cols
        css.PC -> default_wide_cols
        css.Tablet -> default_wide_cols
      }
    cols -> cols
  }
}

/// The grid template of a frame at a breakpoint, with defaults for an empty template.
pub fn resolved_template(
  sp: Frame(service, block),
  frame: Frame(service, block),
  at: css.Breakpoint,
) -> List(List(String)) {
  case frame.template {
    [] ->
      case at {
        css.SP -> list.map(frame.areas, fn(area) { [area.name] })
        css.PC -> default_wide_template(sp.areas, frame.areas)
        css.Tablet -> default_wide_template(sp.areas, frame.areas)
      }
    template -> template
  }
}

fn default_wide_template(
  sp_areas: List(Area),
  wide_areas: List(Area),
) -> List(List(String)) {
  let extra_areas =
    list.filter(wide_areas, fn(area) {
      case area_name_in(sp_areas, area.name) {
        True -> False
        False -> True
      }
    })
  let extra_names = list.map(extra_areas, fn(area) { area.name })
  let columns = list.length(extra_names) + 1
  list.map(sp_areas, fn(area) {
    let adjacent = extra_areas_after(wide_areas, area.name, extra_names, False)
    pad_row([area.name, ..adjacent], columns, area.name)
  })
}

fn extra_areas_after(
  areas: List(Area),
  target: String,
  extra_names: List(String),
  started: Bool,
) -> List(String) {
  case areas {
    [] -> []
    [area, ..rest] ->
      case started {
        True ->
          case area_name_in_names(extra_names, area.name) {
            True -> [
              area.name,
              ..extra_areas_after(rest, target, extra_names, True)
            ]
            False -> []
          }
        False ->
          case area.name == target {
            True -> extra_areas_after(rest, target, extra_names, True)
            False -> extra_areas_after(rest, target, extra_names, False)
          }
      }
  }
}

fn pad_row(row: List(String), columns: Int, name: String) -> List(String) {
  case list.length(row) >= columns {
    True -> row
    False -> pad_row(list.append(row, [name]), columns, name)
  }
}

fn area_name_in(areas: List(Area), name: String) -> Bool {
  list.any(areas, fn(area) { area.name == name })
}

fn area_name_in_names(names: List(String), name: String) -> Bool {
  list.any(names, fn(candidate) { candidate == name })
}

/// A named area of a frame.
pub opaque type Area {
  Area(name: String, flow: css.Flow, pin: css.Pin, style: List(css.Style))
}

/// An area named `name` whose blocks flow as `flow`; not pinned and unstyled.
pub fn area(name: String, flow: css.Flow) -> Area {
  Area(name:, flow:, pin: css.NoPin, style: [])
}

/// Pins the area (top, bottom, overlay and so on).
pub fn with_pin(area: Area, pin: css.Pin) -> Area {
  Area(..area, pin:)
}

/// Sets the styles of the area.
pub fn with_area_style(area: Area, style: List(css.Style)) -> Area {
  Area(..area, style:)
}

/// The CSS declarations of an area's `flow`. Each variant states its direction completely, so
/// a wide frame that changes the flow does not inherit the direction of the small-screen rule.
pub fn area_flow_css(flow: css.Flow) -> List(String) {
  case flow {
    css.Stack(gap:) -> [
      "display: flex;",
      "flex-direction: column;",
      "align-items: stretch;",
      "gap: " <> length_css(gap) <> ";",
    ]
    css.Row(gap:, wrap:) -> [
      "display: flex;",
      "flex-direction: row;",
      "flex-wrap: "
        <> case wrap {
        True -> "wrap"
        False -> "nowrap"
      }
        <> ";",
      "gap: " <> length_css(gap) <> ";",
    ]
    css.Grid(cols:, gap:) -> [
      "display: grid;",
      "grid-template-columns: repeat("
        <> int.to_string(cols)
        <> ", minmax(0, 1fr));",
      "gap: " <> length_css(gap) <> ";",
    ]
    css.GridTracks(cols:, gap:) -> [
      "display: grid;",
      "grid-template-columns: "
        <> string.join(list.map(cols, track.to_css), " ")
        <> ";",
      "gap: " <> length_css(gap) <> ";",
    ]
    css.Scroller -> [
      "display: flex;",
      "flex-direction: row;",
      "overflow-x: auto;",
    ]
  }
}

fn length_css(value: css.Length) -> String {
  sketch_css.length_to_string(value)
}

/// A block placed in an area.
pub type Placement(service, block) {
  Fixed(area: String, block: block, cell: Cell)
  Widget(area: String, of: service, render: Render(block))
  /// Like `Fixed`, but when a write commits to the root entity of the block's read, only this
  /// block is fetched again and applied. Allowed in a page's placements only, not in a layout's.
  Live(area: String, block: block, cell: Cell, edge: Edge)
}

/// The edge where new content enters a live block. `Bottom` follows when the reader is at the
/// bottom and otherwise stays and shows a fresh marker; `Top` and `Anywhere` stay.
pub type Edge {
  Bottom
  Top
  Anywhere
}

/// A grid position.
pub type Cell {
  Flow
  Span(cols: Int, rows: Int)
  At(col: Int, row: Int, span: CellSpan)
}

/// A span of columns and rows.
pub type CellSpan {
  CellSpan(cols: Int, rows: Int)
}

/// A service or an attached route.
pub type Target(service, attached) {
  Of(service)
  Entry(attached)
}

/// How a widget renders: one block, or one block chosen by a field's kind.
pub type Render(block) {
  One(block: block)
  ByKind(by: String, table: List(#(String, block)))
}
