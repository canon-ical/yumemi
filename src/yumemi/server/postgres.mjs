// yumemi yumemi/server — Standard PostgreSQL driver adapter for apps declaring
// `pub const database = Postgres(env: "…")`. Generated shells use `postgres(name)` in place of
// `driver.mjs` (Neon HTTP) with identical query/transaction interfaces, row shape, and parameter binding:
// - Rows use `pg-types` defaults, keeping `date` (oid 1082) as a string.
// - Parameters use `pg`'s `prepareValue` (matching the Neon driver).
// - Statements always run as single statements in extended protocol (`queryMode: 'extended'`).
//
// Reads the connection string from `env[name]` (accepts either a Hyperdrive binding object with
// `connectionString` or a plain string). Because Workers cannot reuse TCP sockets across requests,
// `postgres()` opens one connection per statement/transaction and closes it afterwards (Hyperdrive pools
// server-side). Lambda reuses connections per execution environment via `postgresPool` / `heldSource`.
//
// Error classification (avoids checking "5-char alphanumeric code", since Node's `EPIPE` is also 5 chars):
// - DB errors: `pg.DatabaseError` whose SQLSTATE is not a connection-dropping code (`dropping`) and not
//   raised while connecting. Rethrown with SQLSTATE/constraint intact.
// - Transport/connection errors: connection setup failures (even with SQLSTATE), disconnects, `EPIPE`,
//   `ECONNRESET`, timeouts, and connection-dropping SQLSTATEs. Tagged with `status: 503` and
//   `connector: 'postgres'`; reads retry once on a fresh connection.
// Failed connections are always discarded rather than reused, so failed transactions roll back server-side.
import pg from 'pg';
import { defaultReadTimeoutMs, failureLine, readOnly, readWithRetry } from './read_retry.mjs';

const { Client, DatabaseError, types: pgTypes } = pg;

/** Connector tag attached to transport errors (`http.mjs` 503 body `connector` field). */
export const connector = 'postgres';

const types = { getTypeParser(oid, format) { if (Number(oid) === 1082) return value => value; return pgTypes.getTypeParser(oid, format); } };

/**
 * SQLSTATEs treated as connection/transport failures (mapped to 503 and retried on reads):
 * class `08` (excluding `08P01`), `57P01` admin_shutdown, `57P02` crash_shutdown, `57P03` cannot_connect_now,
 * `57P05` idle_session_timeout, `25P03` idle_in_transaction_session_timeout, `53300` too_many_connections,
 * plus `28P01`, `28000`, `3D000`, and `58000` (which Hyperdrive can return as post-connect ErrorResponses
 * when credentials are invalid, the database is missing, or the origin is unreachable).
 * `08P01` (protocol_violation) is excluded post-connect because it indicates a SQL parameter count mismatch;
 * connect-time `08P01` is still caught via the `connecting` symbol. `57014` (statement_timeout) remains a DB error.
 */
export function dropping(code) {
 return typeof code === 'string' && ((code.startsWith('08') && code !== '08P01') || ['57P01', '57P02', '57P03', '57P05', '25P03', '53300', '28P01', '28000', '3D000', '58000'].includes(code));
}

/** True if `error` is a statement-level DB error (rethrow with SQLSTATE intact); false for connection failures. */
export function statementError(error) {
 return error instanceof DatabaseError && /^[0-9A-Z]{5}$/.test(error?.code ?? '') && !dropping(error.code) && !error[connecting];
}

const connecting = Symbol('yumemi.postgres.connecting');

/** Tags connection failures with `status: 503` and `connector` (leaves DB errors untouched). */
function marked(error) {
 if (error === null || typeof error !== 'object') error = new Error(String(error));
 if (!statementError(error)) Object.assign(error, { connector, status: 503 });
 return error;
}

/** Reads a connection string from `env[name]` (supports Hyperdrive binding objects or raw strings). */
export function connectionString(env, name) {
 const value = env?.[name];
 const text = typeof value === 'string' ? value : typeof value?.connectionString === 'string' ? value.connectionString : '';
 if (!text) throw new Error(`${name} is missing (a Hyperdrive binding or a Postgres connection string)`);
 return text;
}

/** Discards a client connection without waiting for graceful close. */
function discard(client) {
 try { client.connection?.stream?.destroy?.(); } catch {}
 client.end().catch(() => {});
}

/** Opens a single `pg.Client`. Any error thrown during `connect()` is tagged as a connection failure. */
function clientConnect(url) {
 return async () => {
  const client = new Client({ connectionString: url, types });
  // Swallow post-connect 'error' events so Node does not crash; the active query surfaces the failure.
  client.on('error', () => {});
  try { await client.connect(); }
  catch (error) { discard(client); if (error && typeof error === 'object') error[connecting] = true; throw error; }
  return client;
 };
}

/**
 * Runs `run(client)` on a connection from `source`, aborting and discarding it if `signal` fires.
 * `kind` (`'read' | 'write' | 'transaction'`) lets `heldSource` ping idle connections before writes.
 */
async function onClient(source, run, signal, kind) {
 const client = await source.connect(kind, signal);
 let broken = false;
 let failure = null;
 const abort = () => { broken = true; discard(client); };
 if (signal) { if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); }
 try {
  return await run(client);
 } catch (error) {
  broken = true;
  failure = error;
  throw error;
 } finally {
  signal?.removeEventListener('abort', abort);
  // Always discard failed connections (even on DB errors, to avoid leaving a half-open transaction).
  source.release(client, broken, failure ?? signal?.reason ?? null);
 }
}

/**
 * Reserved CTE name injected to bypass Hyperdrive query caching. Hand-written SQL in `db/queries`
 * should avoid declaring an unqualified table or CTE with this name.
 */
export const freshName = '_yumemi_fresh';

// Skips leading whitespace and SQL comments (`--` line comments and nested `/* */` blocks).
function skipBlank(s, i) {
 for (;;) {
  while (i < s.length && /\s/.test(s[i])) i++;
  if (s[i] === '-' && s[i + 1] === '-') { while (i < s.length && s[i] !== '\n') i++; continue; }
  if (s[i] === '/' && s[i + 1] === '*') {
   let depth = 0;
   while (i < s.length) {
    if (s[i] === '/' && s[i + 1] === '*') { depth++; i += 2; }
    else if (s[i] === '*' && s[i + 1] === '/') { depth--; i += 2; if (depth === 0) break; }
    else i++;
   }
   continue;
  }
  return i;
 }
}

/**
 * Rewrites cacheable statements (`SELECT`, `WITH`, `VALUES`, `TABLE`) to bypass Hyperdrive's query cache
 * by attaching an unreferenced `_yumemi_fresh as (select random())` CTE. Hyperdrive skips caching when
 * a statement calls a VOLATILE function (comments do not count). PostgreSQL does not evaluate unreferenced
 * SELECT CTEs, so results and types are unchanged. Other statements (writes, `BEGIN`, `COMMIT`, etc.) pass through.
 */
export function uncached(text) {
 const s = String(text);
 const at = skipBlank(s, 0);
 const head = s.slice(at);
 const cte = `${freshName} as (select random())`;
 if (/^(select|values|table)(?![A-Za-z0-9_$])/i.test(head)) return s.slice(0, at) + `with ${cte} ` + head;
 const w = head.match(/^with(?![A-Za-z0-9_$])/i);
 if (!w) return s;
 let i = skipBlank(s, at + w[0].length);
 const r = s.slice(i).match(/^recursive(?![A-Za-z0-9_$])/i);
 const after = r ? i + r[0].length : at + w[0].length;
 return s.slice(0, after) + ` ${cte},` + s.slice(after);
}

/**
 * Builds a database handle over a connection `source` (`connect(kind, signal)` / `release(client, broken, error)`).
 * When `hyperdrive` is true, cacheable statements are rewritten with `uncached()` (after `readOnly()` inspection).
 */
export function postgresDatabase(source, { observe = () => {}, timeoutMs = defaultReadTimeoutMs, hyperdrive = false } = {}) {
 const statementOf = (text, params) => ({ text: hyperdrive ? uncached(text) : text, values: params ?? [], queryMode: 'extended' });
 const once = (text, params) => onClient(source, client => client.query(statementOf(text, params)).then(result => result.rows), null, 'write');
 const read = (text, params, key) => readWithRetry(signal => onClient(source, client => client.query(statementOf(text, params)).then(result => result.rows), signal, 'read'), { key, timeoutMs, transient: error => !statementError(error) });
 const logged = (key, start, error, kind) => { if (!statementError(error)) console.error(failureLine(key, 1, performance.now() - start, error, kind)); return error; };
 return {
  connector,
  async query(text, params, key) {
   const start = performance.now();
   const reading = readOnly(text);
   try { return await (reading ? read(text, params, key) : once(text, params)); }
   catch (error) { throw marked(reading ? error : logged(key, start, error, 'write')); }
   finally { observe({ kind: 'read', key, statements: 1, ms: performance.now() - start }); }
  },
  async transaction(operations) {
   if (!operations.length) return [];
   const start = performance.now();
   try {
    return await onClient(source, async client => {
     await client.query('BEGIN');
     const results = [];
     for (const operation of operations) results.push((await client.query(statementOf(operation.sql, operation.params))).rows);
     await client.query('COMMIT');
     return results;
    }, null, 'transaction');
   } catch (error) {
    throw marked(logged(operations.map(x => x.key).filter(Boolean).join(',') || null, start, error, 'transaction'));
   } finally {
    observe({ kind: 'transaction', statements: operations.length, ms: performance.now() - start });
   }
  },
 };
}

/**
 * Returns a `database(env, observe)` factory for Workers/per-statement mode (one connection per query/transaction).
 * Enables `uncached()` automatically when `env[name]` is a Hyperdrive binding object.
 */
export function postgres(name) {
 return function database(env, observe = () => {}) {
  const url = connectionString(env, name);
  const hyperdrive = typeof env?.[name] === 'object' && env[name] !== null;
  const connect = clientConnect(url);
  const timeoutMs = Number(env.DATABASE_READ_TIMEOUT_MS) > 0 ? Number(env.DATABASE_READ_TIMEOUT_MS) : defaultReadTimeoutMs;
  return postgresDatabase({
   connect,
   release(client, broken) { if (broken) discard(client); else client.end().catch(() => {}); },
  }, { observe, timeoutMs, hyperdrive });
 };
}

// ── Lambda: connection reuse per execution environment ──────────────────────────────────────────────

/** Timeout (ms) for the `SELECT 1` liveness ping on reused connections before writes. */
export const pingTimeoutMs = 2000;

/**
 * Max connections held per execution environment. Defaults to 1 (standard Lambda runs one invocation per
 * environment); scales up to `AWS_LAMBDA_MAX_CONCURRENCY` on Lambda Managed Instances.
 */
export function poolSize(env) {
 const n = Number(env?.AWS_LAMBDA_MAX_CONCURRENCY);
 return Number.isSafeInteger(n) && n > 0 ? n : 1;
}

/**
 * Connection-reusing source for `postgresDatabase`. Holds up to `max` idle connections and queues waiters
 * (respecting read abort signals).
 *
 * Reused connections may be dropped while frozen or idle:
 * - Connections emitting `end`/`error` while idle are immediately discarded.
 * - Before writes/transactions, reused connections are pinged with `SELECT 1` (`pingMs` timeout) and replaced
 *   on failure, so writes only run on verified or freshly opened connections.
 * - Reads skip the ping and rely on `readWithRetry` if stale.
 * - Transport failures discard all idle connections as well (likely a shared network/server drop).
 * - Idle sockets are `unref()`ed so they do not keep the event loop alive.
 * Avoids named prepared statements, `SET`, and session advisory locks for transaction-mode pooler compatibility.
 */
export function heldSource(open, { max = 1, pingMs = pingTimeoutMs } = {}) {
 const idle = [];
 const waiting = [];
 let count = 0;
 const live = client => client._queryable !== false && client._ending !== true && client.connection?.stream?.destroyed !== true;
 const socketOf = client => client.connection?.stream;
 const rest = client => { try { socketOf(client)?.unref?.(); } catch {} };
 const wake = client => { try { socketOf(client)?.ref?.(); } catch {} };
 // Discard an idle connection as soon as the server/pooler/socket closes it.
 const forget = client => {
  const at = idle.indexOf(client);
  if (at < 0) return;
  idle.splice(at, 1);
  count--;
  discard(client);
  next();
 };
 const closeIdle = () => {
  for (const client of idle.splice(0)) { count--; discard(client); }
 };
 // Liveness check (`SELECT 1` within `pingMs`) on a reused connection
 const answers = client => new Promise(resolve => {
  const timer = setTimeout(() => resolve(false), pingMs);
  client.query('SELECT 1').then(() => { clearTimeout(timer); resolve(true); }, () => { clearTimeout(timer); resolve(false); });
 });
 // Synchronously claims an idle connection or increments `count` so concurrent callers cannot double-book.
 const reserve = () => {
  if (idle.length) return idle.pop();
  count++;
  return null;
 };
 const fill = async (held, kind) => {
  if (held) {
   wake(held);
   if (live(held) && (kind === 'read' || await answers(held))) return held;
   // Ping failed: discard this connection and all other idle ones, then open a fresh connection in this slot.
   discard(held);
   closeIdle();
   next();
  }
  try {
   const client = await open();
   client.on('end', () => forget(client));
   client.on('error', () => forget(client));
   return client;
  } catch (error) {
   count--;
   next();
   throw error;
  }
 };
 function next() {
  while (waiting.length && (idle.length || count < max)) {
   const waiter = waiting.shift();
   waiter.signal?.removeEventListener('abort', waiter.abort);
   fill(reserve(), waiter.kind).then(waiter.resolve, waiter.reject);
  }
 }
 return {
  connect(kind, signal) {
   if (signal?.aborted) return Promise.reject(signal.reason);
   if (idle.length || count < max) return fill(reserve(), kind);
   return new Promise((resolve, reject) => {
    const waiter = { kind, signal, resolve, reject, abort: () => {
     const at = waiting.indexOf(waiter);
     if (at >= 0) waiting.splice(at, 1);
     reject(signal.reason);
    } };
    signal?.addEventListener('abort', waiter.abort, { once: true });
    waiting.push(waiter);
   });
  },
  release(client, broken, error) {
   if (broken || !live(client)) {
    count--;
    discard(client);
    if (!statementError(error)) closeIdle();
   } else {
    rest(client);
    idle.push(client);
   }
   next();
  },
  /** Current connection counts (exposed for tests). */
  get size() { return { open: count, idle: idle.length, waiting: waiting.length }; },
 };
}

/**
 * Returns a connection-reusing `database(env, observe)` factory for Lambda (`shell.lambda.mjs`).
 * Pools are keyed by connection string and shared across requests, `t.after`, SQS, Scheduler, WebSocket,
 * counters, and health checks. Exposes `.sources` for tests.
 */
export function postgresPool(name) {
 const pools = new Map();
 return Object.assign(function database(env, observe = () => {}) {
  const url = connectionString(env, name);
  let source = pools.get(url);
  if (!source) {
   source = heldSource(clientConnect(url), { max: poolSize(env) });
   pools.set(url, source);
  }
  const timeoutMs = Number(env.DATABASE_READ_TIMEOUT_MS) > 0 ? Number(env.DATABASE_READ_TIMEOUT_MS) : defaultReadTimeoutMs;
  return postgresDatabase(source, { observe, timeoutMs });
 }, { sources: pools });
}
