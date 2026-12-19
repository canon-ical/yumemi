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
// 接続の持ち方は `connect`・`release` で替えられる(`postgresDatabase`)。Lambda は実行環境の中で接続を持ち越す
// (`postgresPool`・`heldSource`、0.20.0 D2 ── 下の節)。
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
 * class 08(connection_exception、08P01 を除く)、57P01 admin_shutdown(`pg_terminate_backend`・サーバの停止)、57P02 crash_shutdown、
 * 57P03 cannot_connect_now(起動中・復旧中)、57P05 idle_session_timeout、25P03 idle_in_transaction_session_timeout、
 * 53300 too_many_connections。28P01 invalid_password・28000 invalid_authorization_specification・3D000 invalid_catalog_name
 * (DB が無い)も ── 直の `pg` ではつなぐ途中に来る(`connecting` の印で既に接続の失敗)が、Hyperdrive はつないだ後の
 * ErrorResponse で返す(0.20.0 D2 r2、D3 の実機)。DB に届かない設定の誤りで、文の失敗でない(読みは 1 回やり直す)。
 * 58000 system_error も ── origin の DB が止まって名前が引けない時、Hyperdrive がつないだ後の文に返す
 * (`Server connection attempt failed: …`、D2 r3、D3 の 2 回目の実機)。class 58 の他(58P01 undefined_file ほか)は DB の中の
 * 失敗なので足さない。
 * 08P01 protocol_violation は外す:つないだ後に来るのは文の Bind の誤り(穴の数が SQL と合わない ── `bind message supplies 1
 * parameters, but prepared statement requires 0`)で、app の SQL の誤り。接続の失敗に数えるとやり直しと 503 で隠れる(D2 r3)。
 * つなぐ途中の 08P01 は `connecting` の印で今どおり接続の失敗。
 * 57014 query_canceled(statement_timeout)は文の失敗で、Neon の HTTP と同じく DB のエラーのまま
 */
export function dropping(code) {
 return typeof code === 'string' && ((code.startsWith('08') && code !== '08P01') || ['57P01', '57P02', '57P03', '57P05', '25P03', '53300', '28P01', '28000', '3D000', '58000'].includes(code));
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

/**
 * 文を 1 本の接続で走らせる。`signal` が来たら接続を切る(時間切れの読み)。`kind` は `read`・`write`・`transaction` で、
 * 接続を持ち越す口(`heldSource`)が、持ち越した接続を書きに渡す前に確かめるかを決めるのに使う(文ごとの口は見ない)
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
  // 失敗した接続は捨てる(DB のエラーでも ── transaction の途中なら rollback を待たず切る)
  source.release(client, broken, failure ?? signal?.reason ?? null);
 }
}

/**
 * 読みのキャッシュを避けるために足す CTE の名。生成の SQL はこの名を使わない。利用者の SQL(`db/queries` は手書き)が修飾なしの
 * 表の名・CTE の名にこれを使うと、Hyperdrive の binding の時だけ CTE が表を覆うか名が重なる(42712)── README がこの名を yumemi の物と書く
 */
export const freshName = '_yumemi_fresh';

// 頭の空白と注釈(`--` の行、入れ子の block の注釈)を飛ばした所(`read_retry.mjs` の `strip` と同じ読み方)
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
 * Hyperdrive の読みのキャッシュ(既定で on、書いても消えない)を避ける形に文を替える(0.20.0 D2 r2)。Hyperdrive は VOLATILE の
 * 関数を**呼ぶ**文をキャッシュしない(注釈の中の名は数えない ── D3 の実機で、注釈の `random()` では古い値が出た)。結果が
 * キャッシュされうる文(頭の空白・注釈の後が `SELECT`・`WITH`・`VALUES`・`TABLE`)にだけ、使わない CTE
 * `_yumemi_fresh as (select random())` を足す。PostgreSQL は参照の無い SELECT の CTE を実行しないので、行・列・型は変わらない:
 * - `SELECT`・`VALUES`・`TABLE` → 頭に `with _yumemi_fresh as (select random()) ` を付ける
 * - `WITH`(`WITH RECURSIVE` も)→ `with` / `with recursive` の後に `_yumemi_fresh as (select random()),` を差す(データを書く CTE の
 *   列にも、RECURSIVE の列にも、参照の無い普通の CTE は並べてよい)
 * - それ以外(書き・`BEGIN`・`COMMIT`・括弧で始まる文)は替えない
 * 字の見分けは頭の空白・注釈を飛ばすだけ(文字列・引用識別子より前に来る物は空白と注釈しか無い)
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
 * `connect(kind, signal)` は 1 本の `pg.Client`(つないだ物)を返し、`release(client, broken, error)` は使い終えた接続を返す
 * (`broken` は失敗・時間切れの後 ── 次の文に使わない。`error` はその失敗)。`kind` は `read`・`write`・`transaction`、`signal` は
 * 読みの時間切れ(空きを待つ間に来たら待ちをやめる)。Workers の既定は文ごとに 1 本(`postgres(name)`、引数を見ない)、
 * Lambda は実行環境の中で持ち越す(`postgresPool(name)`)。`hyperdrive` が真なら、結果がキャッシュされうる文を `uncached` で
 * 替えて送る(transaction の中の読みも ── Hyperdrive が transaction の中の読みをキャッシュしないと書いた文書を見ていない。足しても
 * 実行されず害が無い)。読みの見分け(`readOnly`)は替える前の字で見る。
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
 * 宣言の env の名から `database(env, observe)` を作る(生成の `shell.mjs` が `const database=postgres('<name>')` で使う)。
 * 文ごとに 1 本つなぎ、使い終えたら閉じる(要求をまたいで接続を持たない)。値が Hyperdrive の binding(object)の時だけ、
 * 読みのキャッシュを避ける形(`uncached`)で送る。字の接続文字列は替えない。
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

// ── Lambda:実行環境の中で接続を持ち越す(0.20.0、D2)─────────────────────────────────────────────────

/** 持ち越した接続を書きに渡す前の確かめ(`SELECT 1`)を待つ上限(ms)。越えたらその接続を捨てて新しくつなぐ */
export const pingTimeoutMs = 2000;

/**
 * 実行環境の中で持つ接続の上限。Lambda の実行環境は 1 度に 1 つの起動しか走らせないので 1 本(Supabase の接続プールの文書も
 * serverless では 1 実行環境 1 本を薦める ── 実行環境の数がそのまま DB の側の接続の数になる)。1 つの実行環境が起動を並べて
 * 走らせる形(Lambda Managed Instances、env `AWS_LAMBDA_MAX_CONCURRENCY`)だけ、並ぶ起動の数まで
 */
export function poolSize(env) {
 const n = Number(env?.AWS_LAMBDA_MAX_CONCURRENCY);
 return Number.isSafeInteger(n) && n > 0 ? n : 1;
}

/**
 * 接続を持ち越す口(`postgresDatabase` の source)。`open()` は 1 本つないで返す。上限 `max` 本までつなぎ、使い終えた接続は
 * 次の文に回す。上限まで貸していれば空きを待つ(読みの時間切れが来たら待ちをやめる)。
 *
 * 持ち越した接続は、凍った(実行環境が止まった)間・使っていない間に、サーバ(`pg_terminate_backend`・`idle_session_timeout`)や
 * 接続プール(Supavisor ほか)や途中の網に切られていることがある。切れた接続に書きを打つと、届いたか分からない失敗になる:
 * - 使っていない間に切れたと分かった接続(`end`・`error` が来た)は、その時に捨てる
 * - 書き・transaction に渡す前に、持ち越した接続で `SELECT 1` を 1 回打つ。答えが来なければ(失敗・`pingTimeoutMs` を越えた)
 *   その接続を捨てて新しい接続に替える。書きの文は確かめの通った接続か、つないだばかりの接続にしか載らない
 * - 読みは確かめない。切れていれば読みの 1 回のやり直し(`readWithRetry`)が新しい接続で読む
 * - 失敗(DB のエラーも)・時間切れの接続は捨てる。接続の失敗(DB の外)の後は、使っていない接続も全部捨てる(同じ網の切れを
 *   持っている見込みが高い)
 * - 使っていない接続の socket は `unref` する(Lambda の event loop・node の process を接続が引き留めない)
 * 名前付きの prepared statement・`SET`・session の advisory lock は使わない(transaction mode の接続プールの下で動く)。
 */
export function heldSource(open, { max = 1, pingMs = pingTimeoutMs } = {}) {
 const idle = [];
 const waiting = [];
 let count = 0;
 const live = client => client._queryable !== false && client._ending !== true && client.connection?.stream?.destroyed !== true;
 const socketOf = client => client.connection?.stream;
 const rest = client => { try { socketOf(client)?.unref?.(); } catch {} };
 const wake = client => { try { socketOf(client)?.ref?.(); } catch {} };
 // 使っていない接続が切れた(サーバ・プールが閉じた、socket が落ちた)── その時に捨てる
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
 // 持ち越した接続が答えるか(`SELECT 1`、`pingMs` まで)
 const answers = client => new Promise(resolve => {
  const timer = setTimeout(() => resolve(false), pingMs);
  client.query('SELECT 1').then(() => { clearTimeout(timer); resolve(true); }, () => { clearTimeout(timer); resolve(false); });
 });
 // 枠を 1 つ取る(使っていない接続か、新しくつなぐ枠)。同期で取るので、並んだ要求が同じ枠を取らない
 const reserve = () => {
  if (idle.length) return idle.pop();
  count++;
  return null;
 };
 const fill = async (held, kind) => {
  if (held) {
   wake(held);
   if (live(held) && (kind === 'read' || await answers(held))) return held;
   // 確かめが通らない ── 捨てて、同じ枠で新しくつなぐ。他の使っていない接続も同じ切れの見込み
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
  /** 今つないでいる本数と使っていない本数(試験が見る) */
  get size() { return { open: count, idle: idle.length, waiting: waiting.length }; },
 };
}

/**
 * 宣言の env の名から `database(env, observe)` を作る、接続を持ち越す形(生成の `shell.lambda.mjs` が
 * `const database=postgresPool('<name>')` で使う)。env の値は接続文字列の字(Lambda の env、`x.env` の写し)。接続は
 * この関数の中に接続文字列ごとに持ち、要求・`t.after` の仕事・SQS・Scheduler・WebSocket・`count`・`sockets`・health が
 * 同じ接続を順に使う(`heldSource`)。上限は `poolSize(env)`。返す関数の `sources`(接続文字列 → source)は試験が本数を見る口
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
