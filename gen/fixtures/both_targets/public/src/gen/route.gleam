//// GENERATED from public/src/pages/**/page.gleam [sha256:4fded901feda] — 手で編集しない

/// 面の Page の閉じた enum(interactive Component の `live.GoTo` の行き先)。
pub type Route {
  NoteArgId
  Status
}

pub type PageRoute {
  PageRoute(route: Route, path: String)
}

pub const routes: List(PageRoute) = [
  PageRoute(route: NoteArgId, path: "/note/:id"),
  PageRoute(route: Status, path: "/status"),
]
