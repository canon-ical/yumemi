//// Opaque request to seal plaintext at the storage boundary. There is no plaintext encoder.
////
//// Reference: <https://yumemi.dev/references/model#primitives>

/// Phantom key type of values sealed for staff.
pub type StaffKey

/// A value sealed at the storage boundary under a key of type `key`.
pub type Sealed(value, key)

/// Seals `value` for staff.
@external(javascript, "./sealed_ffi.mjs", "forStaff")
pub fn for_staff(value: String) -> Sealed(String, StaffKey)

/// Phantom key type of values sealed under a per-owner data key. The runtime opens such a
/// value only when the allow rule of the reading service passes.
pub type OwnerKey

/// Seals `value` under the data key of the owner row (see `server.seal`).
@external(javascript, "./sealed_ffi.mjs", "forOwner")
pub fn for_owner(value: String) -> Sealed(String, OwnerKey)
