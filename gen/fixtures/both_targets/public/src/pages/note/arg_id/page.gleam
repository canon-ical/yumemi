//// 覚え書きの頁。面の生成の shell が app の note_read を `env.APP.fetch` で引き、block Note に描く。
import gen/blocks
import gen/service
import gleam/option.{None, Some}
import layout
import style
import yumemi/front.{type Page, Area, Fixed, Flow, Frame, Page, Path, Var}
import yumemi/front/css

pub const page: Page(service.Service, blocks.Block) = Page(
  of: Some(service.NoteRead),
  layout: layout.public,
  theme: None,
  vars: [Var("id", from: Path("id"))],
  sp: Frame(
    areas: [
      Area(
        name: "page",
        flow: css.Stack(gap: css.Px(0.0)),
        pin: css.NoPin,
        style: style.page,
      ),
    ],
    placements: [Fixed(area: "page", block: blocks.Note, cell: Flow)],
    cols: [],
    rows: [],
    template: [],
  ),
  pc: None,
  tablet: None,
)
