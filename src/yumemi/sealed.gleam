//// Opaque request to seal plaintext at the storage boundary. No plaintext encoder.

pub type StaffKey

pub type Sealed(value, key)

@external(javascript, "./sealed_ffi.mjs", "forStaff")
pub fn for_staff(value: String) -> Sealed(String, StaffKey)

/// 持ち主ごとの鍵(0.16.0、B12a)。`server.seals` の `Seal(dek: PerOwner(entity:))` の持ち主の行の DEK で封じる。
/// 欄は `Sealed(String, OwnerKey)`。AAD は runtime が Entity の名と持ち主・行の鍵から組み、読みの Service の allow が通ったときだけ
/// runtime が開く(開く関数は出さない)
pub type OwnerKey

@external(javascript, "./sealed_ffi.mjs", "forOwner")
pub fn for_owner(value: String) -> Sealed(String, OwnerKey)
