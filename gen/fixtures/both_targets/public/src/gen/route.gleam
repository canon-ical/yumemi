//// GENERATED from public/src/pages/**/page.gleam [sha256:4fded901feda] — do not edit

/// The closed enum of the face's Pages (the targets of `live.GoTo` in interactive Components).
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
