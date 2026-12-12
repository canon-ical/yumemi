//// GENERATED from admin/src/pages/**/page.gleam [sha256:a2a327ea7269] — do not edit

/// The closed enum of the face's Pages (the targets of `live.GoTo` in interactive Components).
pub type Route {
  Home
}

pub type PageRoute {
  PageRoute(route: Route, path: String)
}

pub const routes: List(PageRoute) = [
  PageRoute(route: Home, path: "/home"),
]
