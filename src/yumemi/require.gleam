//// Requirements a service places on a request, evaluated after the arguments are decoded.
////
//// Declaration and consent kinds are named by the app and must be listed in the
//// browser cookie declarations and the consents of `src/server.gleam`.
////
//// Reference: <https://yumemi.dev/references/services>

/// One requirement of a service.
pub type Requirement(args) {
  /// The browser cookie holds a valid declaration `kind`; otherwise 403 `declaration_missing`.
  Declared(kind: String)
  /// The session party holds the consent `kind`; otherwise 403 `consent_missing`.
  Consented(kind: String)
  /// The party holds the consent `kind` for the target `subject(args)`.
  ConsentedFor(kind: String, subject: fn(args) -> String)
  /// Lets only requests through that passed the human check. `action` is matched against the
  /// action the provider returns. Failing is 400 `invalid_argument`; an unreachable provider is 503.
  Challenged(action: String)
}
