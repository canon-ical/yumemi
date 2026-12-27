//// Names of the database schemas. The generator and the runtime read them from here only.
////
//// Reference: <https://yumemi.dev/references/server>

/// The schema that holds the tables of the app's entities.
pub const app = "app"

/// The schema that holds framework tables (session, outbox, cursor).
pub const framework = "framework"
