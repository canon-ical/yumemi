//// Entry declarations: the hosts, URL prefix, admission rule, subjects and credential of
//// one HTTP entry point of an app. Deployment values are resolved by the adapter.
////
//// One host belongs to exactly one entry. `prefix` is the literal head of the URL (`/api`,
//// `/api/store`); nothing is implied.
////
//// ```gleam
//// entry.http("web", [Host], "/api")
//// |> entry.with_admit(entry.Authenticated)
//// |> entry.with_services(entry.All)
//// ```
////
//// Reference: <https://yumemi.dev/references/services#entry>

/// Whether anonymous requests are let through.
pub type Admit {
  Anonymous
  Authenticated
}

/// Which services an entry exposes.
pub type Services {
  ReadOnly
  All
}

/// Whether the entry serves pages.
pub type Pages {
  AllPages
  NoPages
}

/// The subjects an entry accepts.
pub type Subjects(subject) {
  Subjects(List(subject))
  AnySubject
}

/// The medium that carries the subject.
pub type Credential {
  /// A session cookie.
  Session
  /// An `Authorization: Bearer` API key; `per_minute` is the request limit per key and minute.
  ApiKey(per_minute: Int)
  /// Like `Session` for HTTP; additionally serves an MCP endpoint at `<prefix>/_yumemi/mcp`
  /// that reads only OAuth bearer tokens.
  SessionMcp
}

/// One HTTP entry of an app. Build it with `http` or `http_api`.
pub opaque type Entry(subject, host) {
  Http(
    name: String,
    hosts: List(host),
    prefix: String,
    admit: Admit,
    subject: Subjects(subject),
    services: Services,
    pages: Pages,
  )
  HttpApi(
    name: String,
    hosts: List(host),
    prefix: String,
    admit: Admit,
    subject: Subjects(subject),
    services: Services,
    credential: Credential,
    pages: Pages,
  )
}

/// A session-cookie entry. It admits authenticated requests only, any subject, all
/// pages, and read-only services until refined with the `with_*` builders.
pub fn http(
  name: String,
  hosts: List(host),
  prefix: String,
) -> Entry(subject, host) {
  Http(
    name:,
    hosts:,
    prefix:,
    admit: Authenticated,
    subject: AnySubject,
    services: ReadOnly,
    pages: AllPages,
  )
}

/// An entry that names its credential explicitly. Same defaults as `http`.
pub fn http_api(
  name: String,
  hosts: List(host),
  prefix: String,
  credential: Credential,
) -> Entry(subject, host) {
  HttpApi(
    name:,
    hosts:,
    prefix:,
    admit: Authenticated,
    subject: AnySubject,
    services: ReadOnly,
    credential:,
    pages: AllPages,
  )
}

/// Sets whether anonymous requests are admitted.
pub fn with_admit(
  entry: Entry(subject, host),
  admit: Admit,
) -> Entry(subject, host) {
  case entry {
    Http(..) -> Http(..entry, admit:)
    HttpApi(..) -> HttpApi(..entry, admit:)
  }
}

/// Sets the subjects the entry accepts.
pub fn with_subjects(
  entry: Entry(subject, host),
  subject: Subjects(subject),
) -> Entry(subject, host) {
  case entry {
    Http(..) -> Http(..entry, subject:)
    HttpApi(..) -> HttpApi(..entry, subject:)
  }
}

/// Sets which services the entry exposes.
pub fn with_services(
  entry: Entry(subject, host),
  services: Services,
) -> Entry(subject, host) {
  case entry {
    Http(..) -> Http(..entry, services:)
    HttpApi(..) -> HttpApi(..entry, services:)
  }
}

/// Sets whether the entry serves pages.
pub fn with_pages(
  entry: Entry(subject, host),
  pages: Pages,
) -> Entry(subject, host) {
  case entry {
    Http(..) -> Http(..entry, pages:)
    HttpApi(..) -> HttpApi(..entry, pages:)
  }
}

/// The credential of an entry. `http` entries use `Session`.
pub fn credential(entry: Entry(subject, host)) -> Credential {
  case entry {
    Http(..) -> Session
    HttpApi(credential: value, ..) -> value
  }
}

/// Whether the entry has an MCP endpoint (`credential: SessionMcp`).
pub fn mcp(entry: Entry(subject, host)) -> Bool {
  case credential(entry) {
    SessionMcp -> True
    Session | ApiKey(..) -> False
  }
}

/// Whether the entry serves pages.
pub fn pages(entry: Entry(subject, host)) -> Pages {
  case entry {
    Http(pages: value, ..) -> value
    HttpApi(pages: value, ..) -> value
  }
}
