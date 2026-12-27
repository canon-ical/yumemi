//// The gate of a face: one declaration in `src/gate.gleam` decides which requests pass, where
//// failures are sent, which headers are added and which page views are counted.
////
//// A gate points at pages with `Match` instead of listing every page: `Prefix("/me")` covers `/me`
//// and everything under it, `Every` covers the whole face, and `except` removes pages from a rule.
//// Paths are page route spellings (`:x` for a path variable).
////
//// ```gleam
//// pub fn gate() -> gate.Gate {
////   gate.new(gate.sign_in("/auth/sign-in"))
////   |> gate.with_rules([
////     gate.rule([gate.Every], [
////       gate.SignedIn(gate.RedirectBack(location: "/auth/sign-in", param: "back")),
////     ])
////     |> gate.except([gate.Exact("/welcome")]),
////   ])
//// }
//// ```
////
//// Reference: <https://yumemi.dev/references/front#gate>

import gleam/option

/// The gate of a face. Build it with `new` and the `with_*` builders.
pub opaque type Gate {
  Gate(
    sign_in: SignIn,
    rules: List(Rule),
    redirects: List(Redirect),
    csp: List(Csp),
    pageview: Pageview,
  )
}

/// A gate that sends unauthenticated requests to `sign_in` and has no rules, redirects, CSP
/// or page-view counting.
pub fn new(sign_in: SignIn) -> Gate {
  Gate(sign_in:, rules: [], redirects: [], csp: [], pageview: NoPageview)
}

/// Sets the rules, evaluated in order; the response of the first failing check wins.
pub fn with_rules(gate: Gate, rules: List(Rule)) -> Gate {
  Gate(..gate, rules:)
}

/// Sets the conditional redirects applied after the gate passed; the first match wins.
pub fn with_redirects(gate: Gate, redirects: List(Redirect)) -> Gate {
  Gate(..gate, redirects:)
}

/// Sets the per-page Content-Security-Policy directives.
pub fn with_csp(gate: Gate, csp: List(Csp)) -> Gate {
  Gate(..gate, csp:)
}

/// Sets the page-view counter.
pub fn with_pageview(gate: Gate, pageview: Pageview) -> Gate {
  Gate(..gate, pageview:)
}

/// Where unauthenticated requests are sent. The origin comes from the env
/// `PUBLIC_IDP_ORIGIN`, or `fallback_origin` when that is empty.
pub opaque type SignIn {
  SignIn(path: String, fallback_origin: String)
}

/// A sign-in page at `path`.
pub fn sign_in(path: String) -> SignIn {
  SignIn(path:, fallback_origin: "")
}

/// Sets the origin used when `PUBLIC_IDP_ORIGIN` is empty.
pub fn with_fallback_origin(
  sign_in: SignIn,
  fallback_origin: String,
) -> SignIn {
  SignIn(..sign_in, fallback_origin:)
}

/// Which pages a rule, redirect or CSP covers.
pub type Match {
  /// A page route exactly (`/claim/:code`).
  Exact(path: String)
  /// The page at `path` and every page below it.
  Prefix(path: String)
  /// Every page of the face.
  Every
}

/// Checks applied to a set of pages.
pub opaque type Rule {
  Rule(pages: List(Match), except: List(Match), checks: List(Check))
}

/// A rule that applies `checks` to `pages`.
pub fn rule(pages: List(Match), checks: List(Check)) -> Rule {
  Rule(pages:, except: [], checks:)
}

/// Excludes pages from a rule.
pub fn except(rule: Rule, except: List(Match)) -> Rule {
  Rule(..rule, except:)
}

/// One check of a rule.
pub type Check {
  /// The session is readable and not anonymous.
  SignedIn(fail: Fail)
  /// The session declares `kind` (the browser cookie holds a valid declaration).
  Declared(kind: String, fail: Fail)
  /// The session subject's kind (snake_case) is one of `kinds`.
  SubjectKind(kinds: List(String), fail: Fail)
  /// The party holds the consent `kind`.
  Consented(kind: String, fail: Fail)
}

/// What a failed check answers.
pub type Fail {
  /// Redirects to sign-in with `status` (302 or 303); with `back`, the request URL is attached.
  ToSignIn(status: Int, back: Bool)
  /// Stops with `status` and a plain-text body.
  Deny(status: Int, body: String)
  /// Redirects with 302 to a path in the face.
  RedirectTo(location: String)
  /// Redirects with 302 to `location`, attaching the request path and search, URL-encoded, as the
  /// query `param`. Nothing is attached when the request is not a path in the face.
  RedirectBack(location: String, param: String)
}

/// A conditional redirect applied once the gate passed.
pub opaque type Redirect {
  Redirect(pages: List(Match), when: When, to: To)
}

/// Redirects `pages` to `to` when `when` holds.
pub fn redirect(pages: List(Match), when: When, to: To) -> Redirect {
  Redirect(pages:, when:, to:)
}

/// The condition of a redirect.
pub type When {
  /// The session declares `kind`.
  WhenDeclared(kind: String)
  /// The session is readable and not anonymous.
  WhenSignedIn
}

/// The target of a redirect.
pub type To {
  /// 302 to the value of the query `param`, or `fallback` when it is not a path in the face.
  SafeParam(param: String, fallback: String)
  /// 302 to a fixed path.
  Fixed(location: String)
  /// 302 to a fixed path, keeping the request query.
  FixedKeep(location: String)
}

/// The Content-Security-Policy of some pages. Directives of several `Csp` values that cover
/// the same page are concatenated in declaration order.
pub opaque type Csp {
  Csp(pages: List(Match), directives: List(Directive))
}

/// Adds `directives` to the CSP of `pages`.
pub fn csp(pages: List(Match), directives: List(Directive)) -> Csp {
  Csp(pages:, directives:)
}

/// One CSP directive; hosts are `[a-z0-9.-]+` with an optional leading `*.`.
pub type Directive {
  FrameSrc(hosts: List(String))
  ImgSrc(hosts: List(String))
  ConnectSrc(hosts: List(String))
  MediaSrc(hosts: List(String))
}

/// The page-view counter. The gate adds a `<meta name="yumemi-pageview">` to 200 HTML responses of
/// the covered pages that satisfy every `only` condition.
pub opaque type Pageview {
  NoPageview
  Pageview(
    pages: List(Match),
    only: List(When),
    fields: List(Field),
    sink: Sink,
  )
}

/// Counts no page views.
pub fn no_pageview() -> Pageview {
  NoPageview
}

/// Counts page views of `pages`, sending `fields` to `sink`. The counter is a no-op for the
/// builders below when applied to `no_pageview()`.
pub fn pageview(
  pages: List(Match),
  fields: List(Field),
  sink: Sink,
) -> Pageview {
  Pageview(pages:, only: [], fields:, sink:)
}

/// Restricts counting to requests that satisfy every condition.
pub fn with_only(pageview: Pageview, only: List(When)) -> Pageview {
  case pageview {
    NoPageview -> NoPageview
    Pageview(..) -> Pageview(..pageview, only:)
  }
}

/// A field sent with a page-view event.
pub type Field {
  /// `initial`, `reload` or `spa`.
  NavKind
  /// The client time of sending (informational).
  ClientAt
  /// The path of the counted page.
  Path
  /// The id of the previous event in the same tab.
  Previous
  /// Without a previous event: the referrer path when same-origin, else its host.
  Referrer
  /// Sends the query `param` as the field `name` when it matches `pattern`.
  FromQuery(name: String, param: String, pattern: QueryPattern)
}

/// How a query value is matched.
pub type QueryPattern {
  /// `[a-z0-9_]{1,max}` with `max` from 1 to 64.
  Slug(max: Int)
}

/// Where page-view events go.
pub type Sink {
  /// The framework store. `resolve` names a service that maps the event path to business
  /// dimensions, `rollup_by` the output fields that split the aggregates, `exclude_when`
  /// boolean output fields that drop an event from the numbers.
  Store(
    resolve: option.Option(String),
    rollup_by: List(String),
    exclude_when: List(String),
  )
  /// Hands checked events to an app service.
  ToService(service: String)
}
