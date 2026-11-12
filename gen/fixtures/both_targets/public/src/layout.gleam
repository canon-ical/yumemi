import gen/blocks
import gen/service
import gleam/option.{None}
import style
import yumemi/front.{type Layout, Area, Frame, Layout}
import yumemi/front/css

pub const public: Layout(service.Service, blocks.Block) = Layout(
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
    placements: [],
    cols: [],
    rows: [],
    template: [],
  ),
  pc: None,
  tablet: None,
)
