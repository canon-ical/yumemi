import yumemi/front.{type Page, Area, CurrentRoute, Failure, Fixed, Flow, Frame, Page, Var}
import yumemi/front/css
import gen/blocks
import gen/service
import gleam/option.{None}
import layout
import style

pub const page: Page(service.Service, blocks.Block) = Page(
  of: None,
  layout: layout.public,
  theme: None,
  vars: [Var("failure", Failure), Var("route", CurrentRoute)],
  sp: Frame(
    areas: [
      Area(name: "page", flow: css.Stack(gap: style.s2), pin: css.NoPin, style: style.page),
    ],
    placements: [Fixed(area: "page", block: blocks.FailureNote, cell: Flow)],
    cols: [],
    rows: [],
    template: [],
  ),
  pc: None,
  tablet: None,
)
