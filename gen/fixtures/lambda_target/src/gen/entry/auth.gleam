//// GENERATED from framework session contract [sha256:9dbc32404a61] — do not edit

import yumemi/io.{type Promise}

pub type Database

pub type Resolved

@external(javascript, "../runtime.mjs", "resolveSession")
pub fn resolve(database: Database, id: String, at: String) -> Promise(Resolved)
