// yumemi yumemi/server ── framework.auth_task Outbox 再送機構(spec-02 / spec-04)。
// Queues(OUTBOX)や step.commit(202 Accepted)を使わず、書き込みと同一取引に INSERT し HTTP 200 を維持する。
// `src/**/*.mjs` の文字列リテラルには日本語を入れない(yumemi_019_english_test)。
import * as auth from '../auth.mjs';
import { invokeAuthSystem } from './auth_client.mjs';

const LEASE_MS = 60 * 1000;
const ABANDON_MS = 24 * 3600 * 1000;
const CLAIM_LIMIT = 50;
const MAX_BATCHES_PER_WAKE = 10;

const fromProvider = (value) =>
  value instanceof auth.GoogleProvider ? 'google' : 'github';

function payloadFor(method, input, x) {
  switch (method) {
    case 'erase':
    case 'drop':
    case 'disable':
      return { party: x.c.text(input) };
    case 'unlink': {
      const [party, provider] = [...input];
      return { party: x.c.text(party), provider: fromProvider(provider) };
    }
    case 'proof_revoke':
      return { grant_id: String(input) };
    default:
      throw new Error('unknown auth_task method: ' + method);
  }
}

/**
 * Write Service の step.apply から呼ばれ、業務書き込みと同一 DB トランザクションへ
 * `framework.auth_task` 行を積む(HTTP 200 Done(Out) を維持)。
 */
export async function stageAuthTask(method, input, x) {
  const payload = payloadFor(method, input, x);
  const taskId = await x.nextId();
  x.pending.push(
    x.statement('framework/auth_task_insert', [
      taskId,
      method,
      JSON.stringify(payload),
      x.at,
    ]),
  );
  if (!Array.isArray(x.state.authTaskIds)) x.state.authTaskIds = [];
  x.state.authTaskIds.push(taskId);
  return undefined;
}

function argsFromPayload(method, raw) {
  const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
  switch (method) {
    case 'erase':
    case 'drop':
    case 'disable':
      return [String(p.party)];
    case 'unlink':
      return [String(p.party), String(p.provider)];
    case 'proof_revoke':
      return [String(p.grant_id)];
    default:
      throw new Error('unknown auth_task method: ' + method);
  }
}

/**
 * 指数バックオフ秒数: attempts = 0,1,2,3,4,5,6+ に対し 1, 2, 4, 8, 16, 32, 60 分(3600 秒上限)。
 */
export function backoffSeconds(attempts) {
  return Math.min(3600, 60 * 2 ** Math.min(Math.max(0, attempts), 6));
}

async function deliverOne(row, { db, target, env, run, now = Date.now, opts = {} }) {
  let errCode = null;
  let permanent = false;
  try {
    const args = argsFromPayload(row.method, row.payload);
    const res = await invokeAuthSystem(target, env, row.method, args, { ...opts, now });
    if (!res?.__authError) {
      await run(db, 'framework/auth_task_done', [row.id, new Date(now()).toISOString()]);
      return true;
    }
    errCode = `${res.status}:${res.error}`;
    // 400(引数不正)と 409(last_credential 等)は再送しても通らないため即座に failed_at に落とす
    permanent = res.status === 400 || res.status === 409;
  } catch (error) {
    errCode = String(error?.code ?? error?.message ?? 'network_error')
      .replace(/[\r\n]/g, ' ')
      .slice(0, 200);
  }
  const nowMs = now();
  const nowIso = new Date(nowMs).toISOString();
  const createdMs =
    row.created_at instanceof Date ? row.created_at.getTime() : Date.parse(row.created_at);
  const expired = Number.isFinite(createdMs) && nowMs - createdMs >= ABANDON_MS;
  if (permanent || expired) {
    await run(db, 'framework/auth_task_fail', [row.id, nowIso, errCode, nowIso]);
    try {
      console.error(
        JSON.stringify({
          yumemi: 'auth_task.abandoned',
          id: row.id,
          method: row.method,
          attempts: Number(row.attempts) + 1,
          reason: permanent ? 'permanent_rejection' : 'expired_24h',
          last_error: errCode,
        }),
      );
    } catch {}
    return false;
  }
  const nextIso = new Date(nowMs + backoffSeconds(Number(row.attempts)) * 1000).toISOString();
  await run(db, 'framework/auth_task_fail', [row.id, nextIso, errCode, null]);
  return false;
}

/** コミット直後に t.after(waitUntil / Lambda works)から呼ぶ即時 1 回試行 */
export async function flushAuthTasks({ db, target, env, run, ids, now = Date.now, opts = {} }) {
  for (const id of ids) {
    const nowMs = now();
    const rows = await run(db, 'framework/auth_task_claim_one', [
      id,
      new Date(nowMs).toISOString(),
      new Date(nowMs + LEASE_MS).toISOString(),
    ]);
    if (rows[0]) await deliverOne(rows[0], { db, target, env, run, now, opts });
  }
}

/** App の Workers scheduled / Lambda scheduled が毎回の起床で呼ぶ再送 + 掃除 */
export async function sweepAuthTasks({
  db,
  target,
  env,
  run,
  at = new Date().toISOString(),
  now = Date.now,
  opts = {},
}) {
  let processed = 0;
  for (let batch = 0; batch < MAX_BATCHES_PER_WAKE; batch += 1) {
    const nowMs = now();
    const claimed = await run(db, 'framework/auth_task_claim', [
      new Date(nowMs).toISOString(),
      new Date(nowMs + LEASE_MS).toISOString(),
      CLAIM_LIMIT,
    ]);
    if (!claimed.length) break;
    for (const row of claimed) {
      await deliverOne(row, { db, target, env, run, now, opts });
      processed += 1;
    }
    if (claimed.length < CLAIM_LIMIT) break;
  }
  const cutoffIso = new Date(Date.parse(at) - 7 * 86400 * 1000).toISOString();
  await run(db, 'framework/auth_task_sweep', [cutoffIso]);
  return processed;
}
