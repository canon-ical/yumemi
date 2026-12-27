//// Interpreter capabilities supplied by the generated runtime or a test. Most of this module is
//// plumbing for generated code.
////
//// Reference: <https://yumemi.dev/references/services#generated-io>

import gleam/list
import gleam/option.{type Option, None, Some}

/// The capability bundle the runtime passes to generated code.
pub type Context

/// A JavaScript promise.
pub type Promise(value)

@external(javascript, "./io_ffi.mjs", "resolve")
pub fn resolve(value: value) -> Promise(value)

@external(javascript, "./io_ffi.mjs", "then")
pub fn then(value: Promise(a), next: fn(a) -> Promise(b)) -> Promise(b)

@external(javascript, "./io_ffi.mjs", "commit")
pub fn commit(context: Context, carry: carry) -> Promise(Bool)

@external(javascript, "./io_ffi.mjs", "finish")
pub fn finish(context: Context) -> Promise(Nil)

@external(javascript, "./io_ffi.mjs", "reject")
pub fn reject(
  context: Context,
  stage: fn(Context) -> Promise(value),
) -> Promise(Nil)

/// Like `finish`, with the outcome (`step.Outcome`) that will be returned. For a request with an
/// idempotency key the runtime records the response in the same transaction as the write.
/// A context that ignores the attachment behaves like `finish`.
@external(javascript, "./io_ffi.mjs", "finish_with")
pub fn finish_with(context: Context, outcome: outcome) -> Promise(Nil)

/// Like `reject`, with the refusal (`step.Fail`) that will be returned; the idempotency record is
/// written in the refusing verb's transaction.
@external(javascript, "./io_ffi.mjs", "reject_with")
pub fn reject_with(
  context: Context,
  stage: fn(Context) -> Promise(value),
  outcome: outcome,
) -> Promise(Nil)

/// One declared arrow, copied by the generator into `gen/reads/<service>.gleam`.
/// The runtime resolves the related rows by the names written here and never guesses names.
@internal
pub type Relation {
  Relation(
    /// The service module, e.g. "article_read".
    service: String,
    /// The generated SQL name, e.g. "to_author".
    query: String,
    /// The arrow name, e.g. "ArticleToAuthor".
    arrow: String,
    /// The root entity module, e.g. "article".
    from: String,
    /// The relation property name, e.g. "author".
    prop: String,
    /// The target entity module, e.g. "author".
    target: String,
  )
}

/// The context contract: `context.relation(relation, keys)` returns the decoded related rows with the
/// same length and order as `keys`. A missing key is never skipped; the runtime fails instead.
///
/// A sketch of the one function the runtime provides, in JavaScript:
/// ```js
/// function relationCapability(db, sqlMap, decoders) {
///   return async (relation, keys) => {
///     const sql = sqlMap[`${relation.service}/${relation.query}`];
///     if (!sql) throw new Error(`generated SQL is missing: ${relation.service}/${relation.query}`);
///     const decode = decoders[relation.target];
///     if (!decode) throw new Error(`decoder is missing for target ${relation.target}`);
///     const rows = await db.query(sql, [JSON.stringify(keys)], `${relation.service}/${relation.query}`);
///     return rows.map(decode);
///   };
/// }
/// ```
@external(javascript, "./io_ffi.mjs", "relation")
fn relation_rows(
  context: Context,
  relation: Relation,
  keys: List(String),
) -> Promise(List(value))

/// A required relation (`Has` / `Held`). A missing target is a broken foreign key and fails as a contract violation.
pub fn relation_one(
  context: Context,
  relation: Relation,
  key: String,
) -> Promise(value) {
  use rows <- then(relation_rows(context, relation, [key]))
  case rows {
    [one] -> resolve(one)
    _ -> relation_broken(relation, [key], list.length(rows))
  }
}

/// An optional relation (`Link`, `Option(Has)`, `Option(Held)`). Without a key it returns `None` without reading.
pub fn relation_option(
  context: Context,
  relation: Relation,
  key: Option(String),
) -> Promise(Option(value)) {
  case key {
    None -> resolve(None)
    Some(key) -> {
      use rows <- then(relation_rows(context, relation, [key]))
      case rows {
        [one] -> resolve(Some(one))
        _ -> relation_broken(relation, [key], list.length(rows))
      }
    }
  }
}

/// A many relation (`Multi`). Returns rows in key order; with no keys it returns an empty list without reading.
pub fn relation_many(
  context: Context,
  relation: Relation,
  keys: List(String),
) -> Promise(List(value)) {
  case keys {
    [] -> resolve([])
    _ -> {
      use rows <- then(relation_rows(context, relation, keys))
      case list.length(rows) == list.length(keys) {
        True -> resolve(rows)
        False -> relation_broken(relation, keys, list.length(rows))
      }
    }
  }
}

@external(javascript, "./io_ffi.mjs", "relationBroken")
fn relation_broken(
  relation: Relation,
  keys: List(String),
  found: Int,
) -> Promise(value)
