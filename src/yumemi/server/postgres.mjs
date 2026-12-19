// yumemi yumemi/server ── 普通の Postgres の口(0.20.0、D1)。`src/server.gleam` の `pub const database = Postgres(env: "…")` を
// 宣言した app の生成物(`gen/shell.mjs`)が `postgres(name)` で `database(env, observe)` を作り、`driver.mjs`(Neon の HTTP)の
// 代わりに使う。返す口(`query(text, params, key)`・`transaction(operations)`)、行の形、穴の渡し方は `driver.mjs` と同じ:
// - 行は `pg-types` の既定で読み、date(oid 1082)だけ字のまま(`driver.mjs` と同じ `types`)。Neon の driver も同じ
//   `pg-types` の parser を同じ表で引く
// - 穴は `pg` の `prepareValue`(配列 → `{…}` の字、object → JSON の字、Date → ISO の字、null → NULL)。Neon の driver は
//   同じ関数の写しを持つ
// - 文は 1 つ(extended protocol、`queryMode: 'extended'`)。Neon の HTTP と同じく、穴の無い文も 1 文だけ
//
// 接続は env の `name` から引く。値が object なら `connectionString`(Workers の Hyperdrive の binding)、字ならそのまま
// 接続文字列(Lambda・node)。Workers は TCP の接続を要求をまたいで使えないので、この口は接続を持ち越さない ── 文ごと
// (transaction は 1 つごと)に 1 本つなぎ、終わったら閉じる。Hyperdrive が DB の側の pool を持つので、Worker から
// Hyperdrive への 1 本は安い。応答の後の仕事(`t.after` の sweep)・queue・cron・`AppSystem`・health の db も、文ごとに
// 新しい接続を使うので閉じた接続を使わない。同じ要求の中で並んだ読みは別々の接続で走る。
// 接続の持ち方は `connect`・`release` で替えられる(`postgresDatabase`)── Lambda の pool は D2 がここに載せる。
//
// 失敗の見分け(`driver.mjs` の `transport` / `read_retry.mjs` の `transient` の「code が 5 文字の英数字か」は使わない ──
// node の `EPIPE` も 5 文字で DB のエラーに化ける):
// - DB のエラー = `pg` の `DatabaseError`(サーバの ErrorResponse)で、code が接続を落とす SQLSTATE(`dropping`)で
//   ないもの。code・constraint ほかを持ったままそのまま投げる(業務の失敗・制約の違反は app が読む)
// - それ以外は接続の失敗:つなげない(つなぐ途中の失敗は SQLSTATE を持っても ── 認証・接続数の上限)、socket の
//   切断・`EPIPE`・`ECONNRESET`、`pg` の「Connection terminated」、時間切れ、サーバが接続を落とした SQLSTATE。
//   `status: 503`・`connector: 'postgres'` を付けて投げる。読みだけ 1 回、新しい接続でやり直す
// 失敗した接続(DB のエラーも)は次の文に使わず捨てる。transaction の途中の失敗は接続を捨てるので、サーバが
// rollback し、1 行も残らない。
import pg from 'pg';
import { defaultReadTimeoutMs, failureLine, readOnly, readWithRetry } from './read_retry.mjs';

const { Client, DatabaseError, types: pgTypes } = pg;

/** 失敗に付ける connector の名(`http.mjs` の 503 の本文の `connector`) */
export const connector = 'postgres';

const types = { getTypeParser(oid, format) { if (Number(oid) === 1082) return value => value; return pgTypes.getTypeParser(oid, format); } };

/**
 * サーバが接続を落とすときの SQLSTATE。接続の失敗に数える(503、読みはやり直す)。
 * class 08(connection_exception)、57P01 admin_shutdown(`pg_terminate_backend`・サーバの停止)、57P02 crash_shutdown、
 * 57P03 cannot_connect_now(起動中・復旧中)、57P05 idle_session_timeout、25P03 idle_in_transaction_session_timeout、
 * 53300 too_many_connections。57014 query_canceled(statement_timeout)は文の失敗で、Neon の HTTP と同じく DB のエラーのまま
 */
export function dropping(code) {
 return typeof code === 'string' && (code.startsWith('08') || ['57P01', '57P02', '57P03', '57P05', '25P03', '53300'].includes(code));
}

/** DB のエラー(文の失敗、SQLSTATE を持ってそのまま投げる)か。それ以外は接続の失敗 */
export function statementError(error) {
 return error instanceof DatabaseError && /^[0-9A-Z]{5}$/.test(error?.code ?? '') && !dropping(error.code) && !error[connecting];
}

const connecting = Symbol('yumemi.postgres.connecting');

/** 接続の失敗に 503 と connector を付ける(DB のエラーはそのまま) */
function marked(error) {
 if (error === null || typeof error !== 'object') error = new Error(String(error));
 if (!statementError(error)) Object.assign(error, { connector, status: 503 });
 return error;
}

/** env の `name` から接続文字列を引く(Hyperdrive の binding は `connectionString`、字はそのまま) */
export function connectionString(env, name) {
 const value = env?.[name];
 const text = typeof value === 'string' ? value : typeof value?.connectionString === 'string' ? value.connectionString : '';
 if (!text) throw new Error(`${name} is missing (a Hyperdrive binding or a Postgres connection string)`);
 return text;
}

/** 接続を捨てる(次の文に使わない)。socket を壊し、待たない */
function discard(client) {
 try { client.connection?.stream?.destroy?.(); } catch {}
 client.end().catch(() => {});
}

/** 1 本つないで返す。つなぐ途中の失敗は、SQLSTATE を持っても接続の失敗 */
function clientConnect(url) {
 return async () => {
  const client = new Client({ connectionString: url, types });
  // 接続が切れた後の 'error' を拾う(拾わないと node は process ごと落ちる)。失敗は走っている文が投げる
  client.on('error', () => {});
  try { await client.connect(); }
  catch (error) { discard(client); if (error && typeof error === 'object') error[connecting] = true; throw error; }
  return client;
 };
}

/** 文を 1 本の接続で走らせる。`signal` が来たら接続を切る(時間切れの読み) */
async function onClient(source, run, signal) {
 const client = await source.connect();
 let broken = false;
 const abort = () => { broken = true; discard(client); };
 if (signal) { if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); }
 try {
  return await run(client);
 } catch (error) {
  broken = true;
  throw error;
 } finally {
  signal?.removeEventListener('abort', abort);
  // 失敗した接続は捨てる(DB のエラーでも ── transaction の途中なら rollback を待たず切る)
  source.release(client, broken);
 }
}

/**
 * 送る文の頭に付ける注釈。Hyperdrive の読みのキャッシュ(既定で on、60 秒、書いても消えない)は、文の字に VOLATILE・STABLE の
 * 関数の名が在る読みをキャッシュしない(字の照らしなので注釈の中の名も効く)。キャッシュを切り忘れた設定でも、書いた直後の
 * 読みに古い値が出ないよう、口が送る文の全部に付ける(読みの見分け `readOnly` は付ける前の字で見る)。DB には注釈で、意味は変わらない
 */
export const fresh = '/* yumemi: random() */ ';

const statementOf = (text, params) => ({ text: fresh + text, values: params ?? [], queryMode: 'extended' });

/**
 * `connect()` は 1 本の `pg.Client`(つないだ物)を返し、`release(client, broken)` は使い終えた接続を返す(`broken` は
 * 失敗・時間切れの後 ── 次の文に使わない)。Workers の既定は文ごとに 1 本(`postgres(name)`)。
 */
export function postgresDatabase(source, { observe = () => {}, timeoutMs = defaultReadTimeoutMs } = {}) {
 const once = (text, params) => onClient(source, client => client.query(statementOf(text, params)).then(result => result.rows));
 const read = (text, params, key) => readWithRetry(signal => onClient(source, client => client.query(statementOf(text, params)).then(result => result.rows), signal), { key, timeoutMs, transient: error => !statementError(error) });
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
     await client.query(fresh + 'BEGIN');
     const results = [];
     for (const operation of operations) results.push((await client.query(statementOf(operation.sql, operation.params))).rows);
     await client.query(fresh + 'COMMIT');
     return results;
    });
   } catch (error) {
    throw marked(logged(operations.map(x => x.key).filter(Boolean).join(',') || null, start, error, 'transaction'));
   } finally {
    observe({ kind: 'transaction', statements: operations.length, ms: performance.now() - start });
   }
  },
 };
}

/**
 * 宣言の env の名から `database(env, observe)` を作る(生成の `shell.mjs` が `const database=postgres('<name>')` で使う)。
 * 文ごとに 1 本つなぎ、使い終えたら閉じる(要求をまたいで接続を持たない)。
 */
export function postgres(name) {
 return function database(env, observe = () => {}) {
  const url = connectionString(env, name);
  const connect = clientConnect(url);
  const timeoutMs = Number(env.DATABASE_READ_TIMEOUT_MS) > 0 ? Number(env.DATABASE_READ_TIMEOUT_MS) : defaultReadTimeoutMs;
  return postgresDatabase({
   connect,
   release(client, broken) { if (broken) discard(client); else client.end().catch(() => {}); },
  }, { observe, timeoutMs });
 };
}
