//// Declarations for the back side of an app: routes, aliases, cron jobs, hooks, connectors,
//// storage mappings, blobs, seals and the other framework-level tables that the code generator
//// reads from `src/server.gleam`.
////
//// Every configuration record is opaque: build it with its constructor function and refine it
//// with `with_*` builders, so that new options never break existing apps.
////
//// ```gleam
//// pub fn routes() -> List(server.Route) {
////   [
////     server.route("file_delete", server.Post, "/api/files/:id/delete"),
////     server.route("public_feed", server.Get, "/v1/feed")
////       |> server.with_route_credential(server.ApiKey),
////     server.internal("session_sweep"),
////   ]
//// }
//// ```
////
//// Reference: <https://yumemi.dev/references/server>

import gleam/option.{type Option, None, Some}

/// HTTP method of a route.
pub type Method {
  Get
  Post
  Put
  Delete
}

/// Credential a route accepts. Same two values as the entry's credential.
pub type Credential {
  Session
  ApiKey
}

/// Who may call an attached route: `Anyone` lets anonymous callers through,
/// `Party` requires a signed-in party.
pub type Who {
  Anyone
  Party
}

/// Overrides the derived (method, path) of a service, or marks a service as internal.
pub opaque type Route {
  Route(service: String, method: Method, path: String)
  RouteVia(
    service: String,
    method: Method,
    path: String,
    credential: Credential,
  )
  Internal(service: String)
}

/// Overrides the (method, path) of `service`; the credential stays the session.
pub fn route(service: String, method: Method, path: String) -> Route {
  Route(service:, method:, path:)
}

/// A service without an HTTP route (queue, cron or service-to-service calls only).
pub fn internal(service: String) -> Route {
  Internal(service:)
}

/// Sets the credential a route accepts. An internal route is returned unchanged.
pub fn with_route_credential(route: Route, credential: Credential) -> Route {
  case route {
    Route(service:, method:, path:) | RouteVia(service:, method:, path:, ..) ->
      RouteVia(service:, method:, path:, credential:)
    Internal(..) -> route
  }
}

/// A second route for a service (or for an attached route).
pub opaque type Alias {
  Alias(
    name: String,
    service: String,
    method: Method,
    path: String,
    credential: Credential,
    external_id: Bool,
  )
  AttachedAlias(
    name: String,
    attached: String,
    method: Method,
    path: String,
    credential: Credential,
    who: Who,
  )
}

/// A second route of `service` named `name`.
pub fn alias(
  name: String,
  service: String,
  method: Method,
  path: String,
) -> Alias {
  Alias(
    name:,
    service:,
    method:,
    path:,
    credential: Session,
    external_id: False,
  )
}

/// A second route of the attached route `attached`.
pub fn attached_alias(
  name: String,
  attached: String,
  method: Method,
  path: String,
) -> Alias {
  AttachedAlias(
    name:,
    attached:,
    method:,
    path:,
    credential: Session,
    who: Anyone,
  )
}

/// Sets the credential an alias accepts.
pub fn with_alias_credential(alias: Alias, credential: Credential) -> Alias {
  case alias {
    Alias(..) -> Alias(..alias, credential:)
    AttachedAlias(..) -> AttachedAlias(..alias, credential:)
  }
}

/// For a service alias: treat the path variable `:external_id` as an external
/// id and look the row up by it. Attached aliases are returned unchanged.
pub fn with_external_id(alias: Alias, external_id: Bool) -> Alias {
  case alias {
    Alias(..) -> Alias(..alias, external_id:)
    AttachedAlias(..) -> alias
  }
}

/// For an attached alias: who may call it. Service aliases are returned unchanged.
pub fn with_alias_who(alias: Alias, who: Who) -> Alias {
  case alias {
    Alias(..) -> alias
    AttachedAlias(..) -> AttachedAlias(..alias, who:)
  }
}

/// An HTTP route that is not a service (session, blob, media, socket, ...).
pub opaque type Attached {
  Attached(name: String, method: Method, path: String, who: Who)
}

/// An attached route that anyone may call.
pub fn attached(name: String, method: Method, path: String) -> Attached {
  Attached(name:, method:, path:, who: Anyone)
}

/// Sets who may call an attached route.
pub fn with_who(attached: Attached, who: Who) -> Attached {
  Attached(..attached, who:)
}

/// What a cron schedule runs.
pub type Job {
  /// Calls the service once per row of the listing query `<service>/<query>`
  /// (`$1` is the start time).
  EachDue(service: String, query: String)
  /// A hook builds the args and the service is called once.
  Hooked(service: String, hook: String)
  /// Computes windows from the scheduled time into the args and calls the
  /// service once.
  Windowed(service: String, windows: List(Window))
  /// Re-wraps the data keys of the named seal with the current key.
  Rekey(seal: String)
}

/// One args field of a `Windowed` job; `zone` is the time zone that cuts the calendar.
pub type Window {
  /// The previous day (`Date`).
  PreviousDay(arg: String, zone: String)
  /// The first of the previous month when the scheduled time is the first of a
  /// month, otherwise `None` (`Option(Date)`).
  PreviousMonth(arg: String, zone: String)
  /// The same time `months` months earlier (`DateTime`).
  MonthsBefore(arg: String, months: Int, zone: String)
  /// The time `hours` hours earlier (`DateTime`).
  HoursBefore(arg: String, hours: Int)
  /// The scheduled time itself (`DateTime`).
  ScheduledAt(arg: String)
}

/// A schedule expression and the jobs it runs.
pub opaque type Cron {
  Cron(schedule: String, jobs: List(Job))
}

/// `schedule` is a wrangler cron expression.
pub fn cron(schedule: String, jobs: List(Job)) -> Cron {
  Cron(schedule:, jobs:)
}

/// A function written by hand that generated code may call.
pub opaque type Hook {
  Hook(name: String, module: String)
}

/// `module` is the path of the hand-written module under `src/`; `name` is the
/// function it exports.
pub fn hook(name: String, module: String) -> Hook {
  Hook(name:, module:)
}

/// A foreign-function connector: the typed wrapper lives in hand-written code,
/// the generated module only declares the ports.
pub opaque type Connector {
  Connector(name: String, ports: List(Port))
}

/// A connector named `name` with the given ports.
pub fn connector(name: String, ports: List(Port)) -> Connector {
  Connector(name:, ports:)
}

/// One port of a connector.
pub type Port {
  /// `call` of the framework operations (a read boundary). `op` is the operation name.
  Call(name: String, op: String)
  /// `call` of the framework operations (a write boundary) for notifications whose reply is unused.
  Send(name: String, op: String)
  /// `enqueue` of the framework operations (a write boundary). `kind` is the queue kind.
  Enqueue(name: String, kind: String)
  /// A hand-written JS function taking the context first and returning a promise (a read boundary).
  Fetch(name: String, module: String, js: String, arity: Int)
  /// A hand-written pure JS function.
  Pure(name: String, module: String, js: String, arity: Int)
  /// Calls a method of another app's system entry (a read boundary).
  SystemCall(name: String, system: String, method: String)
}

/// Where an entity lives and how its properties map to columns.
pub type Storage {
  /// Places the entity's table in a schema other than `app`.
  InSchema(entity: String, schema: String)
  /// A property that is not a column of the table; a read query supplies it.
  Derived(entity: String, property: String)
  /// Reads the entity from a relation (view) instead of the table.
  ReadFrom(entity: String, relation: String)
  /// Renames the column of a property.
  Column(entity: String, property: String, column: String)
  /// Stores a payload-free sum type as one text column; `values` maps constructor to column value.
  Text(entity: String, property: String, values: List(#(String, String)))
  /// Splits a record property across columns; `columns` maps record field to column.
  Split(entity: String, property: String, columns: List(#(String, String)))
  /// Stores a `List` as a PostgreSQL array; `element` is the SQL element type.
  Array(entity: String, property: String, element: String)
}

/// A read served by a hand-written SQL file `db/queries/<service>/<query>.sql`.
/// Without a hook the row mapping is generated from `returns`.
pub opaque type ManualRead {
  ManualRead(
    service: String,
    query: String,
    args: List(#(String, String)),
    returns: String,
    imports: List(String),
    hook: String,
  )
  Read(
    service: String,
    query: String,
    args: List(#(String, String)),
    returns: String,
    imports: List(String),
  )
}

/// A read of `service` served by `query`, returning `returns` (a Gleam type spelling).
pub fn read(service: String, query: String, returns: String) -> ManualRead {
  Read(service:, query:, args: [], returns:, imports: [])
}

/// Sets the `#(name, type)` arguments of a read.
pub fn with_read_args(
  read: ManualRead,
  args: List(#(String, String)),
) -> ManualRead {
  case read {
    ManualRead(..) -> ManualRead(..read, args:)
    Read(..) -> Read(..read, args:)
  }
}

/// Sets the imports that the type spelling of a read needs.
pub fn with_read_imports(
  read: ManualRead,
  imports: List(String),
) -> ManualRead {
  case read {
    ManualRead(..) -> ManualRead(..read, imports:)
    Read(..) -> Read(..read, imports:)
  }
}

/// Maps rows with the named hook instead of generating the mapping.
pub fn with_read_hook(read: ManualRead, hook: String) -> ManualRead {
  case read {
    ManualRead(..) -> ManualRead(..read, hook:)
    Read(service:, query:, args:, returns:, imports:) ->
      ManualRead(service:, query:, args:, returns:, imports:, hook:)
  }
}

/// A write served by a hand-written SQL file `db/queries/<service>/<name>.sql`.
pub opaque type ManualVerb {
  ManualVerb(
    service: String,
    name: String,
    query: String,
    args: List(#(String, String)),
    lock: Bool,
    checks: List(String),
  )
}

/// A verb `name` of `service` served by `query`.
pub fn manual_verb(service: String, name: String, query: String) -> ManualVerb {
  ManualVerb(service:, name:, query:, args: [], lock: False, checks: [])
}

/// Sets the `#(name, type)` arguments of a verb.
pub fn with_verb_args(
  verb: ManualVerb,
  args: List(#(String, String)),
) -> ManualVerb {
  ManualVerb(..verb, args:)
}

/// Places the verb's statement first in the transaction when `lock` is true.
pub fn with_verb_lock(verb: ManualVerb, lock: Bool) -> ManualVerb {
  ManualVerb(..verb, lock:)
}

/// Sets the names of the check queries that run in the same transaction.
pub fn with_verb_checks(verb: ManualVerb, checks: List(String)) -> ManualVerb {
  ManualVerb(..verb, checks:)
}

/// Overrides the shape of a service's root.
pub type RootShape {
  /// The root holds no entity row.
  Rootless(service: String)
  /// The root is the session subject's row.
  OwnRoot(service: String)
  /// The root is the row of `entity`; the key is the `id` arg.
  RootOf(service: String, entity: String)
  /// The root carries the row's `version` column as `version: Int`.
  WithVersion(service: String)
  /// The root carries a value the entry provides (for example `browser`).
  Carried(service: String, name: String, type_: String, import_: String)
  /// A queue consumer reads the borrowed root as the session party `party`.
  QueueParty(service: String, party: String)
}

/// The role of an attached route whose logic the framework owns.
pub type AttachedRole {
  /// Burns the declaration `kind` into the browser cookie.
  Declare(attached: String, kind: String)
  /// Closes with 403 `declaration_missing` unless the declaration `kind` is present.
  NeedsDeclared(attached: String, kind: String)
  /// Returns the session contents.
  ReadSession(attached: String)
  /// Switches the session subject.
  SwitchSubject(attached: String)
  /// Takes the rest of the path, slashes included, for GET and HEAD.
  TailPath(attached: String)
}

/// The signed browser cookie: its name, the binding that holds the HMAC key,
/// the lifetime in days and the declarations written on top of it.
pub opaque type BrowserCookie {
  BrowserCookie(
    cookie: String,
    key_binding: String,
    max_age_days: Int,
    declarations: List(Declaration),
  )
}

/// A browser cookie without declarations.
pub fn browser_cookie(
  cookie: String,
  key_binding: String,
  max_age_days: Int,
) -> BrowserCookie {
  BrowserCookie(cookie:, key_binding:, max_age_days:, declarations: [])
}

/// Sets the declarations carried on the cookie.
pub fn with_declarations(
  cookie: BrowserCookie,
  declarations: List(Declaration),
) -> BrowserCookie {
  BrowserCookie(..cookie, declarations:)
}

/// A declaration a browser makes: `kind` names it, `claim` is the payload field
/// that holds its time, `max_age_days` is its validity.
pub opaque type Declaration {
  Declaration(
    kind: String,
    claim: String,
    max_age_days: Int,
    consent: Option(String),
  )
}

/// A declaration of `kind`.
pub fn declaration(
  kind: String,
  claim: String,
  max_age_days: Int,
) -> Declaration {
  Declaration(kind:, claim:, max_age_days:, consent: None)
}

/// Also satisfies the declaration when the session subject holds `consent`.
pub fn with_consent(declaration: Declaration, consent: String) -> Declaration {
  Declaration(..declaration, consent: Some(consent))
}

/// The table of image variants.
pub opaque type Media {
  Media(path: String, variants: List(Variant), theme_background: String)
}

/// A media table served under `path` with the given variants.
pub fn media(path: String, variants: List(Variant)) -> Media {
  Media(path:, variants:, theme_background: "")
}

/// Names the variant used for the page-colour background image.
pub fn with_theme_background(media: Media, theme_background: String) -> Media {
  Media(..media, theme_background:)
}

/// One image variant. `name` matches `[a-z][a-z0-9_]*`.
pub opaque type Variant {
  ImageVariant(name: String, width: Int, height: Option(Int), fit: Fit)
}

/// A variant `name` scaled to `width`.
pub fn image_variant(name: String, width: Int) -> Variant {
  ImageVariant(name:, width:, height: None, fit: ScaleDown)
}

/// Sets the variant height; without it only the width is constrained.
pub fn with_height(variant: Variant, height: Int) -> Variant {
  ImageVariant(..variant, height: Some(height))
}

/// Sets how the image fits the variant box.
pub fn with_fit(variant: Variant, fit: Fit) -> Variant {
  ImageVariant(..variant, fit:)
}

/// How an image fits its variant box.
pub type Fit {
  ScaleDown
  Cover
  Contain
}

/// The deployment target.
pub type Target {
  Workers
  /// `faces` lists the faces whose entry is a hand-written module.
  Lambda(faces: List(FaceEntry))
}

/// A face whose entry is a hand-written module.
pub opaque type FaceEntry {
  FaceEntry(face: String, module: String)
}

/// `face` is the entry name, `module` the path under the face directory (no extension).
pub fn face_entry(face: String, module: String) -> FaceEntry {
  FaceEntry(face:, module:)
}

/// A per-row time wake-up: calls `service` once per row of `query`.
pub opaque type Wake {
  Wake(service: String, query: String)
}

/// A wake-up of `service` driven by the listing `query`.
pub fn wake(service: String, query: String) -> Wake {
  Wake(service:, query:)
}

/// A per-party, per-calendar-day call limit. A limit of 0 refuses that subject.
pub opaque type Quota {
  Quota(
    name: String,
    services: List(String),
    party: Int,
    browser: Int,
    zone: String,
  )
}

/// A quota named `name` over `services`, counted per calendar day in `zone`.
pub fn quota(name: String, services: List(String), zone: String) -> Quota {
  Quota(name:, services:, party: 0, browser: 0, zone:)
}

/// Sets the per-party daily limit.
pub fn with_party_limit(quota: Quota, party: Int) -> Quota {
  Quota(..quota, party:)
}

/// Sets the per-browser daily limit, for requests without a party.
pub fn with_browser_limit(quota: Quota, browser: Int) -> Quota {
  Quota(..quota, browser:)
}

/// A hook run before dispatch.
pub type Before {
  Before(hook: String)
}

/// The human-verification provider.
pub opaque type Challenge {
  Challenge(field: String, secret: String, provider: String)
}

/// `field` carries the token in the request body, `secret` names the env secret
/// that holds the siteverify key, `provider` names the env that selects the vendor.
pub fn challenge(field: String, secret: String, provider: String) -> Challenge {
  Challenge(field:, secret:, provider:)
}

/// A read entry that another app may call.
pub opaque type System {
  System(name: String, methods: List(SystemMethod))
}

/// A system entry named `name` exposing the given methods.
pub fn system(name: String, methods: List(SystemMethod)) -> System {
  System(name:, methods:)
}

/// One method of a system entry.
pub opaque type SystemMethod {
  SystemMethod(name: String, service: String, fields: List(String))
}

/// A method `name` that reads `service` and returns the listed `fields`.
pub fn system_method(
  name: String,
  service: String,
  fields: List(String),
) -> SystemMethod {
  SystemMethod(name:, service:, fields:)
}

/// Blob storage and authorisation.
pub opaque type Blobs {
  Blobs(
    store: String,
    record_party: Bool,
    orphan_hours: Int,
    reclaim: Bool,
    access: List(BlobAccess),
  )
}

/// Blob storage in the env binding `store`; orphans live 24 hours by default.
pub fn blobs(store: String) -> Blobs {
  Blobs(
    store:,
    record_party: False,
    orphan_hours: 24,
    reclaim: False,
    access: [],
  )
}

/// Records the uploading party on each blob.
pub fn with_record_party(blobs: Blobs, record_party: Bool) -> Blobs {
  Blobs(..blobs, record_party:)
}

/// Hours after which an unattached blob is deleted.
pub fn with_orphan_hours(blobs: Blobs, orphan_hours: Int) -> Blobs {
  Blobs(..blobs, orphan_hours:)
}

/// Reclaims blobs that no entity row references any more.
pub fn with_reclaim(blobs: Blobs, reclaim: Bool) -> Blobs {
  Blobs(..blobs, reclaim:)
}

/// Sets the per-kind authorisation reads.
pub fn with_blob_access(blobs: Blobs, access: List(BlobAccess)) -> Blobs {
  Blobs(..blobs, access:)
}

/// The authorisation read of one blob kind.
pub opaque type BlobAccess {
  BlobAccess(kind: String, service: String, fields: List(String))
}

/// `kind` is the URL segment, `service` reads the row as the viewer, `fields`
/// are the row fields that may hold the blob key.
pub fn blob_access(
  kind: String,
  service: String,
  fields: List(String),
) -> BlobAccess {
  BlobAccess(kind:, service:, fields:)
}

/// Variant transformation and edge caching for media.
pub opaque type Edge {
  Edge(images: Option(String), cache: Option(EdgeCache))
}

/// An edge without image transformation or caching.
pub fn edge() -> Edge {
  Edge(images: None, cache: None)
}

/// Names the Workers Images binding used to transform variants on the fly.
pub fn with_images(edge: Edge, images: String) -> Edge {
  Edge(..edge, images: Some(images))
}

/// Sets the edge cache for public media.
pub fn with_edge_cache(edge: Edge, cache: EdgeCache) -> Edge {
  Edge(..edge, cache: Some(cache))
}

/// The edge cache: `env` is the prefix of the purge settings, `seconds` the lifetime.
pub opaque type EdgeCache {
  EdgeCache(env: String, seconds: Int)
}

/// An edge cache configured by the env prefix `env`.
pub fn edge_cache(env: String, seconds: Int) -> EdgeCache {
  EdgeCache(env:, seconds:)
}

/// Per-owner encryption keys for `Sealed` values.
pub opaque type Seal {
  Seal(name: String, kek: String, previous: Option(String), dek: SealKey)
}

/// A seal named `name` whose current key-encryption key is the env secret `kek`.
pub fn seal(name: String, kek: String, dek: SealKey) -> Seal {
  Seal(name:, kek:, previous: None, dek:)
}

/// Names the previous KEK while a key rotation is in progress.
pub fn with_previous_kek(seal: Seal, previous: String) -> Seal {
  Seal(..seal, previous: Some(previous))
}

/// How the data-encryption key is held.
pub type SealKey {
  /// One DEK per row of `entity`, wrapped by the KEK.
  PerOwner(entity: String)
}

/// Maps failure codes to HTTP statuses and constraint names to codes.
pub type Failure {
  /// Returns failures with `code` as HTTP status `status`.
  Status(code: String, status: Int)
  /// Like `Status` but only for one service; takes precedence over `Status`.
  ServiceStatus(service: String, code: String, status: Int)
  /// Maps a violated database constraint to a failure code.
  Constraint(name: String, code: String)
}

/// Overrides of how the entry treats input.
pub type Intake {
  /// Reads an empty string `''` in an `Option(_)` arg of `service` as `None`.
  EmptyIsNone(service: String)
  /// Turns idempotency recording of `service` on or off.
  Idempotent(service: String, enabled: Bool)
  /// Reads the origin table of `entry` from the env `env`.
  Origins(entry: String, env: String)
}

/// The database connection.
pub type Database {
  /// Neon over HTTP (`POST /sql`, env `DATABASE_URL`). The default.
  NeonHttp
  /// A PostgreSQL wire connection; `env` names the env that holds the
  /// connection string (a Hyperdrive binding on Workers).
  Postgres(env: String)
}
