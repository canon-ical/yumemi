//// app を引かない頁。
import gen/blocks
import gen/service
import gleam/option.{None}
import layout
import style
import yumemi/front.{type Page, Area, Fixed, Flow, Frame, Page}
import yumemi/front/css

pub const page: Page(service.Service, blocks.Block) = Page(
  of: None,
  layout: layout.public,
  theme: None,
  vars: [],
  sp: Frame(
    areas: [
      Area(
        name: "page",
        flow: css.Stack(gap: css.Px(0.0)),
        pin: css.NoPin,
        style: style.page,
      ),
    ],
    placements: [Fixed(area: "page", block: blocks.Status, cell: Flow)],
    cols: [],
    rows: [],
    template: [],
  ),
  pc: None,
  tablet: None,
)
