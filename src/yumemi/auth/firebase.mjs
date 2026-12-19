// yumemi yumemi/auth ── Firebase Identity Toolkit REST v1 client (spec-04).
// Enforces loopback-only emulator guard and never puts API keys in URLs or logs.
// Note: string literals in src/**/*.mjs must remain ASCII-only (yumemi_019_english_test).

import { resolveIdpHost } from './config.mjs';

const CLIENT_VERSION = 'Chrome/JsCore/12.19.0/FirebaseCore-web';
const REQUEST_TIMEOUT_MS = 10000;
// BRIEF F11 specifies a 10-minute cache for getRecaptchaParam.
export const RECAPTCHA_CACHE_TTL_MS = 10 * 60 * 1000;

const LOOPBACK_HOST_PATTERN = /^(?:127\.0\.0\.1|localhost):([0-9]{1,5})$/;
const IDP_HOST_PATTERN = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?::[0-9]{1,5})?$/i;
const GOOGLE_ERROR_CODE = /^[A-Z_]+/;

const recaptchaCache = new Map();

const fail = (status, code, extra = {}) =>
  Object.assign(new Error(code), { status, code, ...extra });

function readNonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function isValidLoopbackHost(host) {
  const match = LOOPBACK_HOST_PATTERN.exec(host);
  if (!match) return false;
  const port = Number(match[1]);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function logFirebaseError(status, detail = {}) {
  try {
    console.error(JSON.stringify({ component: 'firebase', status, ...detail }));
  } catch {}
}

export function clearRecaptchaCache() {
  recaptchaCache.clear();
}

/**
 * Resolves and validates Firebase configuration, enforcing production emulator guards.
 * Throws 503 unavailable before any outbound network call when misconfigured.
 */
export async function firebaseConfig(target, config, idpHostOverride = null) {
  const phone = config?.phone;
  if (!phone) throw fail(503, 'unavailable', { reason: 'phone_not_configured' });

  const projectEnv = phone.projectIdEnv;
  const apiKeyEnv = phone.apiKeyEnv;
  if (!projectEnv || !apiKeyEnv) {
    throw fail(503, 'unavailable', { reason: 'firebase_env_missing' });
  }

  const project = readNonEmpty(target.vars(projectEnv));
  if (!project) {
    throw fail(503, 'unavailable', { reason: 'firebase_project_missing' });
  }

  const authEmulatorHost = readNonEmpty(target.vars('FIREBASE_AUTH_EMULATOR_HOST'));
  const genericEmulatorHost = readNonEmpty(target.vars('FIREBASE_EMULATOR_HOST'));
  const emulatorHost = authEmulatorHost ?? genericEmulatorHost;
  const demo = project.startsWith('demo-');

  // Guard 1: reject any emulator host for non-demo projects or non-loopback hosts.
  if (emulatorHost !== null) {
    if (
      !demo ||
      (authEmulatorHost !== null && !isValidLoopbackHost(authEmulatorHost)) ||
      (genericEmulatorHost !== null && !isValidLoopbackHost(genericEmulatorHost))
    ) {
      logFirebaseError('emulator_refused');
      throw fail(503, 'unavailable', { reason: 'firebase_emulator_refused' });
    }
  }

  // Guard 2: reject demo-* projects without an emulator host.
  if (emulatorHost === null && demo) {
    logFirebaseError('demo_without_emulator');
    throw fail(503, 'unavailable', { reason: 'firebase_demo_without_emulator' });
  }

  let apiKey = null;
  try {
    apiKey = readNonEmpty(await target.secret(apiKeyEnv));
  } catch {
    throw fail(503, 'unavailable', { reason: 'firebase_api_key_unreadable' });
  }
  if (!apiKey) {
    throw fail(503, 'unavailable', { reason: 'firebase_api_key_missing' });
  }

  const rawIdpHost = readNonEmpty(idpHostOverride) ?? readNonEmpty(resolveIdpHost(target, config));
  const idpHost = rawIdpHost && IDP_HOST_PATTERN.test(rawIdpHost) ? rawIdpHost : null;

  const base =
    emulatorHost !== null
      ? `http://${emulatorHost}/identitytoolkit.googleapis.com`
      : 'https://identitytoolkit.googleapis.com';

  return {
    project,
    apiKey,
    base,
    emulator: emulatorHost !== null,
    locale: readNonEmpty(config?.texts?.lang) ?? 'ja',
    idpHost,
    challengeField: readNonEmpty(config?.human?.field) ?? 'turnstile',
  };
}

function buildHeaders(cfg, extra = {}) {
  const headers = {
    'x-goog-api-key': cfg.apiKey,
    'x-client-version': CLIENT_VERSION,
    ...extra,
  };
  if (cfg.idpHost) {
    headers.origin = `https://${cfg.idpHost}`;
    headers.referer = `https://${cfg.idpHost}/`;
  }
  return headers;
}

export function mapFirebaseError(rawMessage, challengeField = 'turnstile') {
  const codeMatch = typeof rawMessage === 'string' ? GOOGLE_ERROR_CODE.exec(rawMessage.trim()) : null;
  const googleCode = codeMatch ? codeMatch[0] : '';

  if (googleCode === 'INVALID_CODE' || googleCode === 'MISSING_CODE') {
    return fail(400, 'invalid_code', { field: 'code' });
  }
  if (
    googleCode === 'SESSION_EXPIRED' ||
    googleCode === 'INVALID_SESSION_INFO' ||
    googleCode === 'MISSING_SESSION_INFO'
  ) {
    return fail(400, 'invalid_argument', { field: 'ticket' });
  }
  if (googleCode === 'TOO_MANY_ATTEMPTS_TRY_LATER' || googleCode === 'QUOTA_EXCEEDED') {
    return fail(429, 'too_many_codes');
  }
  if (
    googleCode === 'CAPTCHA_CHECK_FAILED' ||
    googleCode === 'MISSING_RECAPTCHA_TOKEN' ||
    googleCode === 'INVALID_RECAPTCHA_TOKEN' ||
    googleCode === 'INVALID_APP_CREDENTIAL' ||
    googleCode === 'MISSING_APP_CREDENTIAL'
  ) {
    return fail(400, 'invalid_argument', { field: challengeField });
  }
  if (googleCode === 'INVALID_PHONE_NUMBER' || googleCode === 'MISSING_PHONE_NUMBER') {
    return fail(400, 'invalid_argument', { field: 'phone' });
  }
  return fail(503, 'upstream_unavailable', { connector: 'firebase' });
}

async function requestJson(fetcher, url, init, challengeField) {
  let response;
  try {
    response = await fetcher(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    logFirebaseError('transport_failed');
    throw fail(503, 'upstream_unavailable', { connector: 'firebase' });
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    logFirebaseError('invalid_json', { http_status: response.status });
    throw fail(503, 'upstream_unavailable', { connector: 'firebase' });
  }

  if (!response.ok) {
    const rawMessage = body?.error?.message;
    const mapped = mapFirebaseError(rawMessage, challengeField);
    if (mapped.status >= 500) {
      const codeMatch = typeof rawMessage === 'string' ? GOOGLE_ERROR_CODE.exec(rawMessage.trim()) : null;
      logFirebaseError('upstream_error', {
        http_status: response.status,
        google_code: codeMatch ? codeMatch[0] : 'UNKNOWN',
      });
    }
    throw mapped;
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    logFirebaseError('unexpected_body');
    throw fail(503, 'upstream_unavailable', { connector: 'firebase' });
  }
  return body;
}

export async function createFirebaseClient(
  target,
  config,
  { idpHost = null, fetcher = globalThis.fetch, now = Date.now } = {},
) {
  const cfg = await firebaseConfig(target, config, idpHost);
  const activeFetcher = typeof fetcher === 'function' ? fetcher : globalThis.fetch;
  const activeNow = typeof now === 'function' ? now : Date.now;
  const cacheKey = `${cfg.base}/${cfg.project}`;

  async function discard(idToken) {
    if (!readNonEmpty(idToken)) return;
    try {
      const response = await activeFetcher(`${cfg.base}/v1/accounts:delete`, {
        method: 'POST',
        headers: buildHeaders(cfg, {
          'content-type': 'application/json; charset=utf-8',
        }),
        body: JSON.stringify({ idToken }),
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        logFirebaseError('firebase_delete failed', { http_status: response.status });
      }
    } catch {
      logFirebaseError('firebase_delete failed');
    }
  }

  return {
    config: cfg,
    emulator: cfg.emulator,

    async getRecaptchaParam() {
      if (cfg.emulator) return null;
      const currentMs = activeNow();
      const cached = recaptchaCache.get(cacheKey);
      if (cached && cached.expiresAt > currentMs) {
        return cached.siteKey;
      }
      const body = await requestJson(
        activeFetcher,
        `${cfg.base}/v1/recaptchaParams`,
        {
          method: 'GET',
          headers: buildHeaders(cfg),
        },
        cfg.challengeField,
      );
      const siteKey = readNonEmpty(body.recaptchaSiteKey);
      if (!siteKey) {
        logFirebaseError('missing_site_key');
        throw fail(503, 'upstream_unavailable', { connector: 'firebase' });
      }
      if (recaptchaCache.size > 32) recaptchaCache.clear();
      recaptchaCache.set(cacheKey, {
        siteKey,
        expiresAt: currentMs + RECAPTCHA_CACHE_TTL_MS,
      });
      return siteKey;
    },

    async sendVerificationCode(phoneNumber, recaptchaToken) {
      const token = cfg.emulator
        ? (readNonEmpty(recaptchaToken) ?? 'emulator')
        : readNonEmpty(recaptchaToken);
      if (!token) {
        throw fail(400, 'invalid_argument', { field: cfg.challengeField });
      }
      const body = await requestJson(
        activeFetcher,
        `${cfg.base}/v1/accounts:sendVerificationCode`,
        {
          method: 'POST',
          headers: buildHeaders(cfg, {
            'content-type': 'application/json; charset=utf-8',
            'X-Firebase-Locale': cfg.locale,
          }),
          body: JSON.stringify({
            phoneNumber,
            recaptchaToken: token,
            clientType: 'CLIENT_TYPE_WEB',
            captchaResponse: 'NO_RECAPTCHA',
            recaptchaVersion: 'RECAPTCHA_ENTERPRISE',
          }),
        },
        cfg.challengeField,
      );
      const sessionInfo = readNonEmpty(body.sessionInfo);
      if (!sessionInfo) {
        logFirebaseError('missing_session_info');
        throw fail(503, 'upstream_unavailable', { connector: 'firebase' });
      }
      return sessionInfo;
    },

    async signInWithPhoneNumber(sessionInfo, code) {
      const body = await requestJson(
        activeFetcher,
        `${cfg.base}/v1/accounts:signInWithPhoneNumber`,
        {
          method: 'POST',
          headers: buildHeaders(cfg, {
            'content-type': 'application/json; charset=utf-8',
          }),
          body: JSON.stringify({ sessionInfo, code }),
        },
        cfg.challengeField,
      );
      const phoneNumber = readNonEmpty(body.phoneNumber);
      const idToken = readNonEmpty(body.idToken);
      if (!phoneNumber || !idToken) {
        logFirebaseError('missing_signin_result');
        // A sign-in that returned an idToken created a Firebase user; delete it before failing.
        await discard(idToken);
        throw fail(503, 'upstream_unavailable', { connector: 'firebase' });
      }
      return { phoneNumber, idToken };
    },

    discard,
  };
}
