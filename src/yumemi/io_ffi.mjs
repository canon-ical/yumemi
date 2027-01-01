import {
  List$Empty,
  List$NonEmpty,
  List$NonEmpty$first,
  List$NonEmpty$rest,
  List$isNonEmpty,
} from "../gleam.mjs";

const listOf = (items) => {
  let list = List$Empty();
  for (let i = items.length - 1; i >= 0; i--) list = List$NonEmpty(items[i], list);
  return list;
};

const arrayOf = (value) => {
  if (Array.isArray(value)) return value;
  const out = [];
  for (let cur = value; List$isNonEmpty(cur); cur = List$NonEmpty$rest(cur)) {
    out.push(List$NonEmpty$first(cur));
  }
  return out;
};

export const resolve = (value) => Promise.resolve(value);
export const then = (value, next) => value.then(next);
export const commit = (context, carry) => context.commit(carry);
export const finish = (context) => context.finish();
export const reject = (context, stage) => context.reject(stage);
// Attaches the outcome for idempotency recording. Contexts that do not accept a second argument (e.g. test fakes) simply ignore it.
export const finish_with = (context, outcome) => context.finish(outcome);
export const reject_with = (context, stage, outcome) => context.reject(stage, outcome);

/// The Context contract for arrow reads. The runtime must implement
/// `relation(relation, keys)` and return the decoded target entities, one per
/// key and in key order. The framework never guesses property names, never
/// returns the relation value itself, and never treats a missing capability
/// as "already decoded".
export const relation = async (context, relation, keys) => {
  if (typeof context?.relation !== "function") {
    throw relationError(
      relation,
      "Context does not implement relation(relation, keys)",
    );
  }
  const wanted = arrayOf(keys);
  const rows = await context.relation(relation, wanted);
  if (!Array.isArray(rows)) {
    throw relationError(relation, "relation() must return an array");
  }
  return listOf(rows);
};

export const relationBroken = (relation, keys, found) => {
  const wanted = arrayOf(keys);
  return Promise.reject(
    relationError(
      relation,
      `expected ${wanted.length} target row(s), found ${found}; keys=${JSON.stringify(wanted)}`,
    ),
  );
};

function relationError(relation, detail) {
  const error = new Error(
    `relation ${relation.service}/${relation.arrow} (${relation.from}.${relation.prop} -> ${relation.target}): ${detail}`,
  );
  error.code = "relation_contract";
  error.relation = {
    service: relation.service,
    query: relation.query,
    arrow: relation.arrow,
    from: relation.from,
    prop: relation.prop,
    target: relation.target,
  };
  return error;
}
