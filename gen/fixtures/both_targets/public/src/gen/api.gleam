//// GENERATED from src/entry.gleam [sha256:66216e65f97e] — do not edit

import gen/service
import yumemi/front

pub type Method {
  Get
}

pub type Attached =
  Nil

pub type AttachedRoute {
  AttachedRoute(entry: Attached, method: Method, path: String)
}

pub const attached: List(AttachedRoute) = []

pub type Target =
  front.Target(service.Service, Attached)

pub type Route {
  Route(service: service.Service, method: Method, path: String)
}

pub const routes: List(Route) = [
  Route(service: service.NoteRead, method: Get, path: "/api/notes/:id"),
]
