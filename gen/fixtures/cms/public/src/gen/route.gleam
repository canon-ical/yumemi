//// GENERATED from public/src/pages/**/page.gleam [sha256:1601ec0a328e] — do not edit

/// The closed enum of the face's Pages (the targets of `live.GoTo` in interactive Components).
pub type Route {
  ArticleArgSlug
  Status
}

pub type PageRoute {
  PageRoute(route: Route, path: String)
}

pub const routes: List(PageRoute) = [
  PageRoute(route: ArticleArgSlug, path: "/article/:slug"),
  PageRoute(route: Status, path: "/status"),
]
