// yumemi yumemi/auth ── cron リース付き期限切れ行一括掃除(spec-03 / spec-05 / spec-07)。

import { rotateSigningKeys } from './keys.mjs';

export const CORE_SWEEP_KEYS = Object.freeze([
  'auth/sweep_tickets',
  'auth/sweep_browsers',
  'auth/sweep_upstream_states',
  'auth/sweep_hits',
  'auth/sweep_day_budgets',
  'auth/sweep_system_nonces',
  'auth/sweep_cron_leases',
]);

/**
 * DCR クライアントおよび auth.proof の保持日数(spec-05 / spec-07)。
 * sessionDays + 1 と 31 日のうち大きい方。
 * 実行時の保持日数は生成 SQL(`auth/sweep_oauth_dcr_clients`・`auth/sweep_proofs` の `<RETENTION_DAYS>`)に焼き込まれ、
 * sweepAuth は `$1 = at` だけを渡す。この関数は生成側と同じ式の写しで、掃除の実行には使わない。
 */
export function dcrRetentionDays(config) {
  const days = Number.isInteger(config?.sessionDays) ? config.sessionDays : 30;
  return Math.max(31, days + 1);
}

export function sweepKeysForConfig(config) {
  const keys = [...CORE_SWEEP_KEYS];
  if (config?.oauth?.enabled) {
    keys.push('auth/sweep_oauth_codes', 'auth/sweep_oauth_dcr_clients');
  }
  if (Array.isArray(config?.identityClients) && config.identityClients.length > 0) {
    keys.push('auth/sweep_access_codes');
  }
  if (config?.shortTokens != null) {
    keys.push('auth/sweep_proofs', 'auth/sweep_mints');
    if (config.hasViewer || config.shortTokens.viewer != null) {
      keys.push('auth/sweep_viewer_codes');
    }
  }
  return keys;
}

export async function takeAuthCronLease(db, sql, cronExpr, scheduledAtIso) {
  const rows = await db.query(
    sql['auth/cron_lease_take'],
    [cronExpr, scheduledAtIso],
    'auth_cron_lease_take',
  );
  if (rows?.length) return true;
  console.log(JSON.stringify({ yumemi: 'auth_cron.skipped', cron: cronExpr, at: scheduledAtIso }));
  return false;
}

export async function sweepAuthDatabase(db, sql, config, atIso = new Date().toISOString()) {
  const executed = [];
  for (const key of sweepKeysForConfig(config)) {
    if (sql?.[key]) {
      await db.query(sql[key], [atIso], key);
      executed.push(key);
    }
  }
  return executed;
}

export async function sweepAuth({
  db,
  sql,
  target,
  config,
  cron = '0 * * * *',
  at = new Date().toISOString(),
  rotateKeys = null,
}) {
  const atIso = at instanceof Date ? at.toISOString() : String(at);
  const acquired = await takeAuthCronLease(db, sql, cron, atIso);
  if (!acquired) return { skipped: true, executed: [] };
  const executed = await sweepAuthDatabase(db, sql, config, atIso);
  if (config?.shortTokens != null) {
    const atDate = new Date(Date.parse(atIso));
    try {
      if (typeof rotateKeys === 'function') {
        await rotateKeys(db, target, config, atDate);
      } else if (sql?.['auth/signing_keys_live']) {
        await rotateSigningKeys(db, sql, target, config, atDate);
      }
    } catch (error) {
      try {
        console.error(
          JSON.stringify({
            yumemi: 'auth_cron.key_rotation_failed',
            cron,
            at: atIso,
            reason: typeof error?.reason === 'string' ? error.reason : 'error',
          }),
        );
      } catch {}
    }
  }
  return { skipped: false, executed };
}

export { sweepAuth as runAuthScheduled };
