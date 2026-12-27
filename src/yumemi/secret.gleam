//// Opaque HMAC value for secrets stored by the application.
//// The plaintext is accepted only at this boundary and cannot be encoded back.
////
//// Reference: <https://yumemi.dev/references/model#primitives>

/// An HMAC image of a secret value. It has no Gleam-level constructor or decoder.
pub type Secret

/// Wraps `value` so the storage boundary stores only its HMAC.
@external(javascript, "./secret_ffi.mjs", "hmac")
pub fn hmac(value: String) -> Secret

/// A lookup value: placed in a read's args, the runtime passes the HMAC-SHA256 image
/// under the contract secret `SECRET_HMAC`. Each `label` yields a different value, so the same
/// input never matches across uses. `label` is dotted `[a-z][a-z0-9_]*` words
/// (`customer.phone`); anything else throws.
@external(javascript, "./secret_ffi.mjs", "lookup")
pub fn lookup(value: String, label: String) -> Secret
