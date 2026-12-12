//// GENERATED from framework session / credential_floor contract [sha256:6a5b1b1c95d8] — do not edit

import gen/entry/auth.{type Database}
import yumemi/io.{type Promise}

pub type Issued

@external(javascript, "../runtime.mjs", "issueSession")
pub fn session(
  database: Database,
  party: String,
  expires_at: String,
  credential_version: Int,
) -> Promise(Issued)

@external(javascript, "../runtime.mjs", "revokeParty")
pub fn revoke(database: Database, party: String, floor: Int) -> Promise(Int)
