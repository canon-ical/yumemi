// yumemi yumemi/server — Read timeouts and single-retry logic shared by `driver.mjs` and `postgres.mjs`.
// Writes (statements containing INSERT/UPDATE/DELETE, etc., and transactions) are never retried so a
// dropped response after commit cannot duplicate writes. Only transport/non-DB failures (timeouts,
// fetch errors, HTTP 5xx) are retried; errors carrying a SQLSTATE are returned immediately (though
// `postgres.mjs` supplies a custom `transient` predicate covering connection-drop SQLSTATEs).

/// Default per-attempt read timeout in ms (overridden by env `DATABASE_READ_TIMEOUT_MS`).
/// Sized to allow heavier analytics/vector queries (`percentile_cont`, `generate_series`, etc.).
export const defaultReadTimeoutMs = 10000;

/// Single-pass SQL lexer for safe keyword/call inspection. Replaces string literals (`'...'`, `E'...'`,
/// `$tag$...$tag$`) with `''`, quoted identifiers (`"..."`) with `"q"`, and comments (`--`, nested `/* */`)
/// with spaces so characters inside literals or comments cannot mask subsequent tokens.
export function strip(text) {
 const s = String(text);
 let out = '';
 let i = 0;
 const word = c => /[A-Za-z0-9_$]/.test(c ?? '');
 while (i < s.length) {
  const c = s[i];
  if (c === '-' && s[i + 1] === '-') {
   while (i < s.length && s[i] !== '\n') i++;
   out += ' ';
  } else if (c === '/' && s[i + 1] === '*') {
   let depth = 0;
   while (i < s.length) {
    if (s[i] === '/' && s[i + 1] === '*') { depth++; i += 2; }
    else if (s[i] === '*' && s[i + 1] === '/') { depth--; i += 2; if (depth === 0) break; }
    else i++;
   }
   out += ' ';
  } else if (c === "'") {
   // E'...' supports backslash escapes when the preceding `e` starts a word
   const escaped = /[eE]/.test(s[i - 1] ?? '') && !word(s[i - 2]);
   if (escaped) out = out.slice(0, -1);
   i++;
   while (i < s.length) {
    if (escaped && s[i] === '\\') { i += 2; continue; }
    if (s[i] === "'") { if (s[i + 1] === "'") { i += 2; continue; } i++; break; }
    i++;
   }
   out += " '' ";
  } else if (c === '"') {
   i++;
   while (i < s.length) {
    if (s[i] === '"') { if (s[i + 1] === '"') { i += 2; continue; } i++; break; }
    i++;
   }
   out += ' "q" ';
  } else if (c === '$' && !word(s[i - 1]) && /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.test(s.slice(i))) {
   const tag = s.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/)[0];
   const close = s.indexOf(tag, i + tag.length);
   i = close < 0 ? s.length : close + tag.length;
   out += " '' ";
  } else {
   out += c;
   i++;
  }
 }
 return out;
}

const writing = /\bfor\s+(?:key\s+)?share\b|\b(insert|update|delete|merge|truncate|create|drop|alter|grant|revoke|copy|call|do|lock|into|vacuum|refresh|nextval|setval|pg_advisory_\w*|pg_try_advisory_\w*|pg_notify|set_config)\b/i;

// Allowed identifiers before `(`: SQL keywords (`EXISTS (`, `OVER (`, `AS MATERIALIZED (`, etc.) and
// known side-effect-free built-in functions. Any other call (user functions, schema-qualified calls,
// quoted names) is conservatively treated as writing.
const callable = new Set(`
 select from where and or not in exists any all some values as on using join lateral over filter within group by
 partition order having limit offset between like ilike similar union except intersect when then else case is
 distinct materialized operator array row cast interval numeric decimal varchar char character timestamp
 timestamptz time date bit varbit float real
 coalesce nullif greatest least count sum avg min max bool_and bool_or every string_agg array_agg jsonb_agg
 json_agg jsonb_object_agg json_object_agg percentile_cont percentile_disc mode stddev variance
 row_number rank dense_rank ntile lag lead first_value last_value nth_value cume_dist percent_rank
 now current_date current_timestamp clock_timestamp statement_timestamp transaction_timestamp timezone
 date_trunc date_part date_bin extract age make_date make_time make_timestamp make_timestamptz make_interval
 to_char to_date to_timestamp to_number to_json to_jsonb
 lower upper length char_length octet_length substring substr position strpos trim btrim ltrim rtrim lpad rpad
 concat concat_ws replace split_part left right reverse repeat format initcap translate starts_with md5 encode decode
 regexp_replace regexp_match regexp_matches regexp_split_to_array regexp_split_to_table regexp_like regexp_count
 abs ceil ceiling floor round trunc mod power sqrt ln log exp sign div width_bucket random
 generate_series generate_subscripts unnest array_length array_position array_positions array_remove
 array_append array_prepend array_cat array_to_string string_to_array cardinality array_upper array_lower
 jsonb_build_object jsonb_build_array json_build_object json_build_array jsonb_array_elements
 jsonb_array_elements_text json_array_elements json_array_elements_text jsonb_array_length json_array_length
 jsonb_each jsonb_each_text json_each json_each_text jsonb_object_keys json_object_keys jsonb_typeof json_typeof
 jsonb_extract_path jsonb_extract_path_text jsonb_strip_nulls jsonb_set jsonb_insert jsonb_path_query
 jsonb_path_query_array jsonb_path_query_first jsonb_path_exists jsonb_path_match jsonb_populate_record
 jsonb_populate_recordset jsonb_to_record jsonb_to_recordset jsonb_pretty row_to_json array_to_json
 gen_random_uuid uuid_generate_v4 isfinite num_nonnulls num_nulls
`.trim().split(/\s+/));

// Matches identifiers followed by `(` (calls, type modifiers, column aliases). Type casts after `::`
// and aliases after `AS` are excluded from function checks.
const call = /(::\s*)?((?:(?:[a-z_][a-z0-9_$]*|"q")\s*\.\s*)*)([a-z_][a-z0-9_$]*|"q")\s*\(/gi;

/// Returns true if `text` is a single read-only statement starting with `SELECT`/`WITH`/`VALUES`/`TABLE`,
/// containing no write keywords (including `INTO`, row locks, `nextval`), and calling only allowlisted
/// built-in functions. Ambiguous statements are treated as writes (not retried).
export function readOnly(text) {
 const body = strip(text).trim();
 if (!/^(select|with|values|table)\b/i.test(body)) return false;
 if (body.replace(/;\s*$/, '').includes(';')) return false;
 if (writing.test(body)) return false;
 for (const match of body.matchAll(call)) {
  if (match[1]) continue;
  if (match[2] !== '' || match[3] === '"q"') return false;
  const before = body.slice(0, match.index).trimEnd();
  if (/\bas$/i.test(before)) continue;
  if (!callable.has(match[3].toLowerCase())) return false;
 }
 return true;
}

/// Returns true if `error` lacks a 5-character SQLSTATE (indicating a transport/non-DB failure).
export function transient(error) {
 return !/^[0-9A-Z]{5}$/.test(error?.code ?? '');
}

/// Formats a failure as a single structured JSON log line (Neon HTTP errors carry response text in `message`).
export function failureLine(key, attempt, ms, error, kind = 'read') {
 const body = error?.name === 'AbortError' || error?.name === 'TimeoutError' ? 'timeout' : String(error?.message ?? error);
 return JSON.stringify({
  yumemi: 'driver.failed', kind, key: key ?? null, attempt, ms: Math.round(ms),
  code: error?.code ?? null, status: error?.status ?? null, name: error?.name ?? null, body: body.slice(0, 2000),
 });
}

/// Executes a read with `timeoutMs` and retries once on transient (non-DB) errors.
/// `run(signal)` executes one attempt; each transient failure is logged once. If both attempts fail,
/// the second error is thrown. `transient` overrides the predicate (used by `postgres.mjs`).
export async function readWithRetry(run, { key, timeoutMs = defaultReadTimeoutMs, log = line => console.error(line), now = () => performance.now(), transient: isTransient = transient } = {}) {
 for (let attempt = 1; ; attempt++) {
  const controller = new AbortController();
  let timer;
  const start = now();
  const timeout = new Promise((_, reject) => {
   timer = setTimeout(() => {
    const error = new Error(`read timed out after ${timeoutMs} ms`);
    error.name = 'TimeoutError';
    controller.abort(error);
    reject(error);
   }, timeoutMs);
  });
  try {
   return await Promise.race([run(controller.signal), timeout]);
  } catch (error) {
   if (!isTransient(error)) throw error;
   log(failureLine(key, attempt, now() - start, error));
   if (attempt >= 2) throw error;
  } finally {
   clearTimeout(timer);
  }
 }
}
