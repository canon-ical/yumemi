// yumemi yumemi/auth ── IdP ブラウザセッション(__Host-auth)と App session の対発行・解決・失効(spec-02 / spec-03)。
import { appSessionHmac, browserHmac, randomBase64url } from './crypto.mjs';
import { ensureRevokeFlushed } from './revoke.mjs';

export const AUTH_COOKIE = '__Host-auth';
export const SESSION_COOKIE = 'session';
export const VERIFY_COOKIE = '__Host-auth_verify';
export const VERIFY_COOKIE_MAX_AGE = 900;

const BROWSER_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const APP_SESSION_PATTERN = /^[0-9a-f]{32}$/i;

const fail = (status, code, extra = {}) =>
  Object.assign(new Error(code), { status, code, ...extra });

export function parseCookies(request) {
  const header = request?.headers?.get('cookie') ?? '';
  const out = new Map();
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name && !out.has(name)) {
      out.set(name, value);
    }
  }
  return out;
}

export function getCookie(request, name) {
  return parseCookies(request).get(name) ?? null;
}

export function resolveCookieDomain(target, config) {
  if (config?.cookie?.kind !== 'domain' || !config.cookie.env) return null;
  const raw = target?.vars?.(config.cookie.env);
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed || null;
}

export function buildAuthCookie(rawToken, maxAgeSeconds) {
  return `${AUTH_COOKIE}=${rawToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`;
}

export function buildSessionCookie(appSessionId, maxAgeSeconds, cookieDomain = null) {
  const domainAttr = cookieDomain ? ` Domain=${cookieDomain};` : '';
  return `${SESSION_COOKIE}=${appSessionId}; Path=/;${domainAttr} HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`;
}

export function buildVerifyCookie(ticket, maxAgeSeconds = VERIFY_COOKIE_MAX_AGE) {
  return `${VERIFY_COOKIE}=${ticket}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`;
}

export function clearAuthCookie() {
  return `${AUTH_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function clearSessionCookie(cookieDomain = null) {
  const domainAttr = cookieDomain ? ` Domain=${cookieDomain};` : '';
  return `${SESSION_COOKIE}=; Path=/;${domainAttr} HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function clearVerifyCookie() {
  return `${VERIFY_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function appendCookies(headers, cookies) {
  for (const cookie of cookies) {
    if (typeof cookie === 'string' && cookie) {
      headers.append('set-cookie', cookie);
    }
  }
  return headers;
}

/**
 * __Host-auth cookie を Auth DB で解決する(AppSystem.session_read は一切呼ばない)。
 */
export async function resolveBrowser(request, target, db, sql) {
  const raw = getCookie(request, AUTH_COOKIE);
  if (!raw || !BROWSER_TOKEN_PATTERN.test(raw)) return null;
  const hash = await browserHmac(target, raw);
  const rows = await db.query(sql['auth/browser_resolve'], [hash], 'browser_resolve');
  const row = rows?.[0];
  if (!row) return null;
  return {
    browserHash: hash,
    party: row.party,
    appSessionHash: row.app_session_hash ?? null,
    provider: row.provider ?? null,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    credentialVersion: Number(row.credential_version),
    revokePendingVersion:
      row.revoke_pending_version === null || row.revoke_pending_version === undefined
        ? null
        : Number(row.revoke_pending_version),
  };
}

/**
 * App session と IdP __Host-auth を対で発行する。
 * revoke_pending_version が残っていれば先に押し切り、失敗時は 503 revoke_pending で新セッションを出さない。
 */
export async function issueBrowserAndAppSession({
  db,
  sql,
  target,
  config,
  app,
  party,
  credentialVersion,
  revokePendingVersion = null,
  provider = 'password',
  nowMs = Date.now(),
}) {
  await ensureRevokeFlushed(db, sql, app, party, revokePendingVersion);

  if (!app || typeof app.session !== 'function') {
    throw fail(503, 'upstream_unavailable', { connector: 'app' });
  }
  const sessionDays = Number.isInteger(config?.sessionDays) ? config.sessionDays : 30;
  const maxAgeSeconds = sessionDays * 86400;
  const expiresAt = new Date(nowMs + maxAgeSeconds * 1000).toISOString();

  let appSessionId;
  try {
    appSessionId = await app.session(party, expiresAt, Number(credentialVersion));
  } catch (cause) {
    throw fail(503, 'upstream_unavailable', {
      connector: typeof cause?.connector === 'string' && cause.connector ? cause.connector : 'app',
    });
  }
  if (typeof appSessionId !== 'string' || !APP_SESSION_PATTERN.test(appSessionId)) {
    throw fail(401, 'invalid_credentials');
  }

  const rawBrowserToken = randomBase64url(32);
  const bHash = await browserHmac(target, rawBrowserToken);
  const appHash = await appSessionHmac(target, appSessionId);
  const issuedRows = await db.query(
    sql['auth/browser_issue'],
    [bHash, party, appHash, provider, expiresAt, Number(credentialVersion)],
    'browser_issue',
  );
  if (!issuedRows?.length) {
    throw fail(401, 'invalid_credentials');
  }

  const cookieDomain = resolveCookieDomain(target, config);
  return {
    party,
    appSessionId,
    rawBrowserToken,
    expiresAt,
    maxAgeSeconds,
    cookies: [
      buildAuthCookie(rawBrowserToken, maxAgeSeconds),
      buildSessionCookie(appSessionId, maxAgeSeconds, cookieDomain),
    ],
  };
}

/**
 * 現在の __Host-auth ブラウザセッションを失効させ、消去用 Set-Cookie 2 本を返す。
 */
export async function revokeCurrentBrowser(request, target, config, db, sql) {
  const raw = getCookie(request, AUTH_COOKIE);
  if (raw && BROWSER_TOKEN_PATTERN.test(raw)) {
    const hash = await browserHmac(target, raw);
    await db.query(sql['auth/browser_revoke'], [hash], 'browser_revoke');
  }
  const cookieDomain = resolveCookieDomain(target, config);
  return [clearAuthCookie(), clearSessionCookie(cookieDomain)];
}
