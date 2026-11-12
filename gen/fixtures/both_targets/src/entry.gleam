// ★ src/entry.gleam ── 人が来る入口の群。public は面 public(頁)を持ち、ops は面を持たない(同じ prefix の API だけ)。
import yumemi/entry.{
  type Entry, All, AllPages, Anonymous, AnySubject, Http, NoPages,
}

pub type Subject {
  Guest
}

pub type Host {
  PublicHost
  OpsHost
}

pub const entries: List(Entry(Subject, Host)) = [
  Http(
    name: "public",
    hosts: [PublicHost],
    prefix: "/api",
    admit: Anonymous,
    subject: AnySubject,
    services: All,
    pages: AllPages,
  ),
  Http(
    name: "ops",
    hosts: [OpsHost],
    prefix: "/api",
    admit: Anonymous,
    subject: AnySubject,
    services: All,
    pages: NoPages,
  ),
]
