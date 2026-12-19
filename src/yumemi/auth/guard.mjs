// yumemi yumemi/auth ── 送りの守り(auth.hit 滑り窓・auth.day_budget 優先度別ヒューズ)・HumanCheck 7 口検証(spec-03 / spec-07)。
// Durable Object 不使用、PostgreSQL と WebCrypto / fetch のみで Workers / Lambda 共用。
import { emailHitHmac, phoneHitHmac } from './crypto.mjs';

const fail = (status, code, extra = {}) =>
  Object.assign(new Error(code), { status, code, ...extra });

export const EMAIL_HIT_LIMIT = 5;
export const EMAIL_HIT_WINDOW_SECONDS = 3600;
export const PHONE_HIT_LIMIT = 3;
export const PHONE_HIT_WINDOW_SECONDS = 3600;
export const OAUTH_REGISTER_HIT_LIMIT = 60;
export const OAUTH_REGISTER_HIT_WINDOW_SECONDS = 3600;

export const MAIL_FUSE_RATIO = Object.freeze({
  notice: 50,
  reset: 90,
  transactional: 90,
  verify: 100,
});

export const HUMAN_GATES = Object.freeze([
  'sign_up',
  'sign_in',
  'reset_request',
  'verify_resend',
  'reset_resend',
  'phone_send',
  'phone_resend',
]);

const zoneFormatters = new Map();

/**
 * Intl.DateTimeFormat('en-CA', { timeZone: zone, ... }) による zone 暦日(YYYY-MM-DD)計算。
 */
export function zoneDay(nowMs, zone) {
  let fmt = zoneFormatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    zoneFormatters.set(zone, fmt);
  }
  const parts = {};
  for (const part of fmt.formatToParts(new Date(nowMs))) {
    parts[part.type] = part.value;
  }
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function resolveMailDailyBudget(target, config) {
  const override = target.vars('MAIL_DAILY_BUDGET');
  if (typeof override === 'string' && /^\d+$/.test(override.trim())) {
    const parsed = Number(override.trim());
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
  }
  return config.mail.dailyBudget;
}

export const mailClosedError = () =>
  fail(503, 'upstream_unavailable', { connector: 'mail', fuse: true });

/**
 * 5 引数版 auth/hit_take ($1=scope, $2=key_hmac, $3=now, $4=window_seconds, $5=limit) による滑り窓制限。
 * 同一取引で day_budget_ensure + day_budget_lock で直列化し、上限超過後は auth.hit に記録しない。
 */
export async function countHit(
  db,
  sql,
  { scope, keyHmac, windowSeconds, limit, day, budgetKind = 'mail', nowMs = Date.now() },
) {
  const nowIso = new Date(nowMs).toISOString();
  const results = await db.transaction([
    { sql: sql['auth/day_budget_ensure'], params: [day, budgetKind], key: 'hit_budget_ensure' },
    { sql: sql['auth/day_budget_lock'], params: [day, budgetKind], key: 'hit_budget_lock' },
    {
      sql: sql['auth/hit_take'],
      params: [scope, keyHmac, nowIso, windowSeconds, limit],
      key: `hit_${scope}_take`,
    },
  ]);
  if (!results[2]?.length) {
    throw fail(429, 'too_many_requests');
  }
}

export async function countEmailHit(db, sql, target, config, normalizedEmail, nowMs = Date.now()) {
  if (!config?.mail) throw fail(503, 'unavailable');
  const day = zoneDay(nowMs, config.mail.zone);
  const keyHmac = await emailHitHmac(target, normalizedEmail);
  await countHit(db, sql, {
    scope: 'email_hour',
    keyHmac,
    windowSeconds: EMAIL_HIT_WINDOW_SECONDS,
    limit: EMAIL_HIT_LIMIT,
    day,
    budgetKind: 'mail',
    nowMs,
  });
}

// sms の暦日は spec-04 の SMS 日次上限と同じ zone(`config.mail?.zone ?? "Asia/Tokyo"`)で引き、同じ day_budget 行を直列化に使う。
export async function countPhoneHit(db, sql, target, config, normalizedE164, nowMs = Date.now()) {
  const zone = config?.mail?.zone ?? 'Asia/Tokyo';
  const day = zoneDay(nowMs, zone);
  const keyHmac = await phoneHitHmac(target, normalizedE164);
  try {
    await countHit(db, sql, {
      scope: 'phone_hour',
      keyHmac,
      windowSeconds: PHONE_HIT_WINDOW_SECONDS,
      limit: PHONE_HIT_LIMIT,
      day,
      budgetKind: 'sms',
      nowMs,
    });
  } catch (error) {
    if (error?.status === 429) throw fail(429, 'too_many_codes');
    throw error;
  }
}

export async function countOauthRegisterHit(db, sql, keyHmac, config, nowMs = Date.now()) {
  const zone = config?.mail?.zone ?? 'UTC';
  const day = zoneDay(nowMs, zone);
  await countHit(db, sql, {
    scope: 'oauth_register',
    keyHmac,
    windowSeconds: OAUTH_REGISTER_HIT_WINDOW_SECONDS,
    limit: OAUTH_REGISTER_HIT_LIMIT,
    day,
    budgetKind: 'mail',
    nowMs,
  });
}

/**
 * 優先度別メール日次ヒューズ(notice: 50%, reset/transactional: 90%, verify: 100%)。
 * take === false の場合は auth/day_budget_peek を使い used を加算しない(/auth/reset 先頭確認用)。
 */
export async function mailFuseOpen(
  db,
  sql,
  target,
  config,
  fuseKind,
  take = true,
  nowMs = Date.now(),
) {
  const ratio = MAIL_FUSE_RATIO[fuseKind];
  if (!Number.isInteger(ratio)) throw new Error(`unknown mail fuse kind: ${fuseKind}`);
  if (!config?.mail) throw fail(503, 'unavailable');
  const budget = resolveMailDailyBudget(target, config);
  const day = zoneDay(nowMs, config.mail.zone);
  if (!take) {
    const rows = await db.query(sql['auth/day_budget_peek'], [day, 'mail'], 'mail_fuse_peek');
    const used = Number(rows?.[0]?.used ?? 0);
    const open = used * 100 < budget * ratio;
    if (!open) {
      console.log(
        JSON.stringify({
          component: 'mail_guard',
          scope: 'fuse',
          status: 'closed',
          kind: fuseKind,
          peek: true,
        }),
      );
    }
    return open;
  }
  const results = await db.transaction([
    { sql: sql['auth/day_budget_ensure'], params: [day, 'mail'], key: 'mail_fuse_ensure' },
    { sql: sql['auth/day_budget_take'], params: [day, 'mail', budget, ratio], key: 'mail_fuse_take' },
  ]);
  const open = Boolean(results[1]?.length);
  if (!open) {
    console.log(
      JSON.stringify({
        component: 'mail_guard',
        scope: 'fuse',
        status: 'closed',
        kind: fuseKind,
      }),
    );
  }
  return open;
}

// ── HumanCheck 7 口検証(Turnstile / reCAPTCHA siteverify) ──

const CHALLENGE_TIMEOUT_MS = 5000;
const CHALLENGE_TOKEN_MAX = 4096;
const RECAPTCHA_SCORE_MIN = 0.5;
const CHALLENGE_BROKEN_CODES = [
  'missing-input-secret',
  'invalid-input-secret',
  'bad-request',
  'internal-error',
];

const CHALLENGE_PROVIDERS = {
  turnstile: {
    url: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
    formField: 'cf-turnstile-response',
    isTestSecret: (key) => /^[123]x0{10,}/.test(key),
    isTestSiteKey: (key) => /^[123]x0{10,}/.test(key),
  },
  recaptcha: {
    url: 'https://www.google.com/recaptcha/api/siteverify',
    formField: 'g-recaptcha-response',
    isTestSecret: (key) => key === '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe',
    isTestSiteKey: (key) => key === '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI',
  },
};

function logChallenge(event, gate, provider, reason) {
  try {
    console.error(JSON.stringify({ yumemi: event, gate, provider, reason }));
  } catch {}
}

export function resolveHumanWidgetConfig(target, config) {
  const human = config?.human;
  if (!human) return null;
  if (!human.providerEnv || !human.siteKeyEnv) {
    throw fail(503, 'upstream_unavailable', { connector: 'challenge' });
  }
  const providerName = target.vars(human.providerEnv);
  if (providerName !== 'turnstile' && providerName !== 'recaptcha') {
    throw fail(503, 'upstream_unavailable', { connector: 'challenge' });
  }
  const siteKey = target.vars(human.siteKeyEnv);
  if (typeof siteKey !== 'string' || !siteKey) {
    throw fail(503, 'upstream_unavailable', { connector: 'challenge' });
  }
  return { provider: providerName, siteKey, on: human.on, field: human.field };
}

/**
 * HumanCheck 7 口検証。
 * config.human は auth_idp.gleam の正規形 { on, siteKeyEnv, secretEnv, providerEnv, field }。
 * broken_key / 設定不備 / テスト鍵フラグ無しは 503 upstream_unavailable、
 * token 不正 / 欠落 / hostname 不一致 / score 不足は 400 challenge_failed。
 */
export async function verifyHumanCheck(gate, input, target, config, idpHost, fetcher = fetch) {
  const human = config?.human;
  if (!human || !Array.isArray(human.on) || !human.on.includes(gate)) return;

  const fieldName = human.field || 'turnstile';
  const providerName = human.providerEnv ? target.vars(human.providerEnv) : undefined;
  const provider =
    typeof providerName === 'string' && Object.hasOwn(CHALLENGE_PROVIDERS, providerName)
      ? CHALLENGE_PROVIDERS[providerName]
      : null;

  const closed = (reason) => {
    logChallenge('auth_challenge.unavailable', gate, provider ? providerName : null, reason);
    throw fail(503, 'upstream_unavailable', { connector: 'challenge', reason });
  };
  const rejected = (reason) => {
    logChallenge('auth_challenge.rejected', gate, providerName, reason);
    throw fail(400, 'challenge_failed', { field: fieldName, reason });
  };

  if (!human.providerEnv || !human.secretEnv || !human.siteKeyEnv) closed('undeclared');
  if (!provider) closed(providerName ? 'provider_unknown' : 'provider_missing');

  const siteKey = target.vars(human.siteKeyEnv);
  if (typeof siteKey !== 'string' || !siteKey) closed('site_key_missing');

  let secret;
  try {
    secret = await target.secret(human.secretEnv);
  } catch {
    closed('secret_unreadable');
  }
  if (typeof secret !== 'string' || !secret) closed('secret_missing');

  const isTest = provider.isTestSecret(secret) || provider.isTestSiteKey(siteKey);
  if (isTest && target.vars('YUMEMI_CHALLENGE_TEST') !== '1') {
    closed('test_key_without_flag');
  }

  const token = input?.[fieldName] ?? input?.[provider.formField];
  if (typeof token !== 'string' || !token || token.length > CHALLENGE_TOKEN_MAX) {
    rejected('token_missing');
  }

  let response;
  try {
    response = await fetcher(provider.url, {
      method: 'POST',
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(CHALLENGE_TIMEOUT_MS),
    });
  } catch (error) {
    closed(error?.name === 'TimeoutError' ? 'timeout' : 'unreachable');
  }
  if (!response.ok) closed(`status_${response.status}`);

  let result;
  try {
    result = await response.json();
  } catch {
    closed('unreadable');
  }
  if (!result || typeof result !== 'object' || typeof result.success !== 'boolean') {
    closed('unreadable');
  }

  const codes = Array.isArray(result['error-codes']) ? result['error-codes'] : [];
  if (!result.success) {
    if (codes.some((code) => CHALLENGE_BROKEN_CODES.includes(code))) closed('broken_key');
    rejected('token_invalid');
  }

  const expectedHost = String(idpHost ?? '')
    .toLowerCase()
    .replace(/:[0-9]+$/, '');
  const actualHost = typeof result.hostname === 'string' ? result.hostname.toLowerCase() : null;
  if (!isTest && actualHost !== expectedHost) {
    rejected('hostname_mismatch');
  }
  if (providerName === 'recaptcha' && !isTest && result.score !== undefined) {
    if (typeof result.score !== 'number' || result.score < RECAPTCHA_SCORE_MIN) {
      rejected('low_score');
    }
  }
  if (isTest) {
    logChallenge('auth_challenge.test_key', gate, providerName, 'accepted');
  }
}
