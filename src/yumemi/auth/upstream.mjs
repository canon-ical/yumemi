// yumemi yumemi/auth ── Upstream OAuth (Google OIDC / GitHub App), same_email, link/unlink,
// and double-gated staging test upstream (t24_ / t24g_) (spec-04).
// All string literals in this file stay ASCII-only (yumemi_019_english_check).

import {
  appendCookies,
  buildSessionCookie,
  clearAuthCookie,
  clearSessionCookie,
  getCookie,
  issueBrowserAndAppSession,
  resolveBrowser,
  resolveCookieDomain,
} from './browser.mjs';
import { isSameOriginPost, resolveReturnTarget } from './config.mjs';
import {
  appSessionHmac,
  base64url,
  decodeBase64Any,
  emailHmac,
  encryptEmail,
  hmacBytesWithSecret,
  randomBase64url,
  sha256Bytes,
  sha256Hex,
  timingSafeEqualHex,
  timingSafeEqualString,
} from './crypto.mjs';
import { pushPendingRevoke } from './revoke.mjs';
import { escapeHtml, firstPartyFormOrigins, renderErrorPage, renderPage } from './ui.mjs';

export const UPSTREAM_COOKIE = '__Host-auth_up';
export const UPSTREAM_COOKIE_MAX_AGE = 600;

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GITHUB_AUTH_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';
const GITHUB_EMAILS_URL = 'https://api.github.com/user/emails';

const TEST_UPSTREAM_FLAG_ENV = 'YUMEMI_AUTH_TEST_UPSTREAM';
const TEST_UPSTREAM_KEY_ENV = 'YUMEMI_AUTH_TEST_UPSTREAM_KEY';
const T24_GITHUB_RE = /^t24_(0|[1-9][0-9]{0,8})_([0-9a-f]{64})$/;
const T24_GOOGLE_RE = /^t24g_(0|[1-9][0-9]{0,8})\.([A-Za-z0-9_-]{16,64})\.([0-9a-f]{64})$/;
const T24_TEST_KID = 'yumemi-t24g-test';

const EMAIL_PATTERN = /^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+\.[^\s@\u0000-\u001f\u007f]+$/;
const GOOGLE_SUB_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const APP_SESSION_PATTERN = /^[0-9a-f]{32}$/i;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;
const FETCH_TIMEOUT_MS = 10000;
const JWKS_TTL_MS = 3600 * 1000;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

const fail = (status, code, extra = {}) =>
  Object.assign(new Error(code), { status, code, ...extra });

const hexOf = (bytes) =>
  Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

function logUpstream(provider, reason) {
  try {
    console.error(JSON.stringify({ component: 'auth_upstream', provider, reason }));
  } catch {}
}

export function buildUpstreamCookie(rawBind) {
  return `${UPSTREAM_COOKIE}=${rawBind}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${UPSTREAM_COOKIE_MAX_AGE}`;
}

export function clearUpstreamCookie() {
  return `${UPSTREAM_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function isJsonRequest(request) {
  return (request.headers.get('content-type') ?? '').toLowerCase().includes('application/json');
}

function wantsJson(request) {
  if (isJsonRequest(request)) return true;
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  return accept.includes('application/json') && !accept.includes('text/html');
}

function jsonResponse(body, status = 200, cookies = []) {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  appendCookies(headers, cookies);
  return new Response(JSON.stringify(body), { status, headers });
}

function redirectResponse(location, cookies = []) {
  const headers = new Headers({
    location,
    'cache-control': 'no-store',
    'referrer-policy': 'same-origin',
  });
  appendCookies(headers, cookies);
  return new Response(null, { status: 303, headers });
}

function htmlPageResponse(rendered, cookies = []) {
  const headers = new Headers(rendered.headers);
  appendCookies(headers, cookies);
  return new Response(rendered.html, { status: rendered.status, headers });
}

function errorHtmlResponse({ config, status, title, message, screen = 'error', cookies = [], extraHtml = '', formActionOrigins = [] }) {
  const rendered = renderErrorPage({
    config,
    status,
    title,
    message,
    screen,
    extraHtml,
    formActionOrigins,
  });
  return htmlPageResponse(rendered, cookies);
}

function clipControlChars(value, maxLen) {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(CONTROL_CHARS_RE, '').trim();
  if (!cleaned) return null;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

function validNormalizedEmail(raw) {
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toLowerCase();
  if (norm.length < 3 || norm.length > 254 || !EMAIL_PATTERN.test(norm)) return null;
  return norm;
}

function isProviderEnabled(config, provider) {
  if (provider === 'google') return Boolean(config?.methods?.google);
  if (provider === 'github') return Boolean(config?.methods?.github);
  return false;
}

function phoneRequired(target, config) {
  if (!config?.phone) return false;
  const envName = config.phone.requiredEnv ?? config.phone.required;
  if (typeof envName !== 'string' || !envName) return true;
  return target.vars(envName) !== 'off';
}

function appendReturnQuery(basePath, resolvedTarget, config) {
  if (config?.isSharedHost && resolvedTarget.startsWith('/') && !resolvedTarget.startsWith('//')) {
    return `${basePath}?return=${encodeURIComponent(resolvedTarget)}`;
  }
  return `${basePath}?redirect_uri=${encodeURIComponent(resolvedTarget)}`;
}

async function readRequestFields(request, url) {
  const out = {};
  if (request.method === 'POST') {
    const ct = (request.headers.get('content-type') ?? '').toLowerCase();
    if (ct.includes('application/json')) {
      try {
        const parsed = await request.json();
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(out, parsed);
        }
      } catch {}
    } else if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
      try {
        const form = await request.formData();
        for (const [k, v] of form.entries()) {
          if (typeof v === 'string') out[k] = v;
        }
      } catch {}
    }
  }
  return {
    redirectUri:
      typeof out.redirect_uri === 'string' && out.redirect_uri
        ? out.redirect_uri
        : url.searchParams.get('redirect_uri') ?? '',
    returnPath:
      typeof out.return === 'string' && out.return
        ? out.return
        : url.searchParams.get('return') ?? '',
  };
}

function isTestUpstreamCode(code) {
  return typeof code === 'string' && (code.startsWith('t24_') || code.startsWith('t24g_'));
}

async function readTestUpstreamKey(target) {
  if (target?.vars?.(TEST_UPSTREAM_FLAG_ENV) !== '1') return null;
  let key;
  try {
    key = await target.secret(TEST_UPSTREAM_KEY_ENV);
  } catch {
    return null;
  }
  if (typeof key !== 'string' || encoder.encode(key).length < 32) return null;
  return key;
}

async function readRequiredSecret(target, name) {
  let value;
  try {
    value = await target.secret(name);
  } catch {
    throw fail(503, 'unavailable');
  }
  if (typeof value !== 'string' || !value) {
    throw fail(503, 'unavailable');
  }
  return value;
}

function fetchOptions(extra = {}) {
  const signal =
    typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : undefined;
  return {
    redirect: 'manual',
    ...(signal ? { signal } : {}),
    ...extra,
  };
}

// Per-fetcher JWKS cache to prevent cross-mock contamination and keep warm JWKS in isolate.
const jwksCacheByFetcher = new WeakMap();

async function fetchGoogleJwks(fetcher, forceRefresh, nowMs) {
  const cacheKey = typeof fetcher === 'function' ? fetcher : globalThis.fetch;
  let cached = jwksCacheByFetcher.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > nowMs) {
    return cached.keys;
  }
  let response;
  try {
    response = await cacheKey(
      GOOGLE_JWKS_URL,
      fetchOptions({ method: 'GET', headers: { accept: 'application/json' } }),
    );
  } catch {
    logUpstream('google', 'jwks_fetch_error');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  if (response.status !== 200) {
    logUpstream('google', 'jwks_status');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  let body;
  try {
    body = await response.json();
  } catch {
    logUpstream('google', 'jwks_json');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  if (keys.length === 0) {
    logUpstream('google', 'jwks_empty');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  cached = { keys, expiresAt: nowMs + JWKS_TTL_MS };
  jwksCacheByFetcher.set(cacheKey, cached);
  return keys;
}

async function verifyGoogleIdToken({ idToken, clientId, expectedNonce, fetcher, nowMs }) {
  if (typeof idToken !== 'string') {
    logUpstream('google', 'id_token_missing');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    logUpstream('google', 'id_token_shape');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  let header;
  let claims;
  let sigBytes;
  try {
    header = JSON.parse(decoder.decode(decodeBase64Any(parts[0])));
    claims = JSON.parse(decoder.decode(decodeBase64Any(parts[1])));
    sigBytes = decodeBase64Any(parts[2]);
  } catch {
    logUpstream('google', 'id_token_decode');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }

  if (header?.alg !== 'RS256') {
    logUpstream('google', 'id_token_alg');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }

  const kid = typeof header?.kid === 'string' && header.kid ? header.kid : null;
  let jwks = await fetchGoogleJwks(fetcher, false, nowMs);
  let jwk = kid ? jwks.find((k) => k?.kid === kid && k?.kty === 'RSA') : jwks.find((k) => k?.kty === 'RSA');
  if (!jwk && kid) {
    jwks = await fetchGoogleJwks(fetcher, true, nowMs);
    jwk = jwks.find((k) => k?.kid === kid && k?.kty === 'RSA');
  }
  if (!jwk) {
    logUpstream('google', 'jwks_kid_missing');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }

  let verified = false;
  try {
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const signingInput = encoder.encode(`${parts[0]}.${parts[1]}`);
    verified = await crypto.subtle.verify(
      { name: 'RSASSA-PKCS1-v1_5' },
      publicKey,
      sigBytes,
      signingInput,
    );
  } catch {
    logUpstream('google', 'jwks_verify_error');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  if (!verified) {
    logUpstream('google', 'id_token_sig');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }

  const validIss =
    claims?.iss === 'https://accounts.google.com' || claims?.iss === 'accounts.google.com';
  const validAud = claims?.aud === clientId;
  const validNonce =
    typeof claims?.nonce === 'string' &&
    typeof expectedNonce === 'string' &&
    timingSafeEqualString(claims.nonce, expectedNonce);
  const validExp = typeof claims?.exp === 'number' && Number.isFinite(claims.exp) && claims.exp * 1000 > nowMs;
  const validSub = typeof claims?.sub === 'string' && GOOGLE_SUB_PATTERN.test(claims.sub);

  if (!validIss || !validAud || !validNonce || !validExp || !validSub) {
    logUpstream('google', 'id_token_claims');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }

  const email = validNormalizedEmail(claims.email);
  return {
    provider: 'google',
    uid: claims.sub,
    login: null,
    name: clipControlChars(claims.name, 100),
    email,
    emailVerified: email !== null && claims.email_verified === true,
  };
}

// Isolate-local RSA-2048 key pair for signing staging t24g_ test ID tokens
// so t24g_ passes through the exact same RS256 JWKS verification path.
let t24gKeyPromise = null;
function getT24gKeyPair() {
  if (!t24gKeyPromise) {
    t24gKeyPromise = crypto.subtle
      .generateKey(
        {
          name: 'RSASSA-PKCS1-v1_5',
          modulusLength: 2048,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: 'SHA-256',
        },
        true,
        ['sign', 'verify'],
      )
      .then(async (pair) => {
        const pubJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
        return {
          privateKey: pair.privateKey,
          publicJwk: { ...pubJwk, kid: T24_TEST_KID, alg: 'RS256', use: 'sig' },
        };
      });
  }
  return t24gKeyPromise;
}

async function signT24gIdToken({ n, nonce, clientId, nowMs }) {
  const { privateKey } = await getT24gKeyPair();
  const nowSec = Math.floor(nowMs / 1000);
  const headerB64 = base64url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: T24_TEST_KID })));
  const payloadB64 = base64url(
    encoder.encode(
      JSON.stringify({
        iss: 'https://accounts.google.com',
        aud: clientId,
        sub: `t24g-${n}`,
        email: `t24g-${n}@example.com`,
        email_verified: true,
        name: `T24G ${n}`,
        nonce,
        iat: nowSec,
        exp: nowSec + 600,
      }),
    ),
  );
  const signingInput = encoder.encode(`${headerB64}.${payloadB64}`);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, privateKey, signingInput));
  return `${headerB64}.${payloadB64}.${base64url(sig)}`;
}

async function createTestUpstreamFetcher({ provider, code, testKey, googleClientId, nowMs }) {
  if (provider === 'github') {
    const m = T24_GITHUB_RE.exec(code);
    if (!m) return null;
    const [, n, sigHex] = m;
    const expectedHex = hexOf(await hmacBytesWithSecret(testKey, `t24-github:${n}`));
    if (!timingSafeEqualHex(sigHex, expectedHex)) return null;
    const numId = 9000000000 + Number(n);
    const token = `t24_tok_${n}`;
    return async (urlStr) => {
      const targetUrl = String(urlStr);
      if (targetUrl === GITHUB_TOKEN_URL) {
        return Response.json({ access_token: token, token_type: 'bearer' }, { status: 200 });
      }
      if (targetUrl === GITHUB_USER_URL) {
        return Response.json({ id: numId, login: `t24-${n}`, name: null, email: null }, { status: 200 });
      }
      if (targetUrl === GITHUB_EMAILS_URL) {
        return Response.json({ message: 'Forbidden' }, { status: 403 });
      }
      return Response.json({ error: 'unexpected_url' }, { status: 404 });
    };
  }
  if (provider === 'google') {
    const m = T24_GOOGLE_RE.exec(code);
    if (!m) return null;
    const [, n, nonce, sigHex] = m;
    const expectedHex = hexOf(await hmacBytesWithSecret(testKey, `t24-google:${n}:${nonce}`));
    if (!timingSafeEqualHex(sigHex, expectedHex)) return null;
    const { publicJwk } = await getT24gKeyPair();
    const idToken = await signT24gIdToken({ n, nonce, clientId: googleClientId, nowMs });
    return async (urlStr) => {
      const targetUrl = String(urlStr);
      if (targetUrl === GOOGLE_TOKEN_URL) {
        return Response.json({ id_token: idToken, token_type: 'Bearer' }, { status: 200 });
      }
      if (targetUrl === GOOGLE_JWKS_URL) {
        return Response.json({ keys: [publicJwk] }, { status: 200 });
      }
      return Response.json({ error: 'unexpected_url' }, { status: 404 });
    };
  }
  return null;
}

async function exchangeGoogleProfile({ code, verifier, nonce, redirectUri, clientId, clientSecret, fetcher, nowMs }) {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
    grant_type: 'authorization_code',
  });
  let tokenRes;
  try {
    tokenRes = await fetcher(
      GOOGLE_TOKEN_URL,
      fetchOptions({
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: body.toString(),
      }),
    );
  } catch {
    logUpstream('google', 'token_fetch_error');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  if (tokenRes.status !== 200) {
    logUpstream('google', 'token_status');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  let tokenJson;
  try {
    tokenJson = await tokenRes.json();
  } catch {
    logUpstream('google', 'token_json');
    throw fail(502, 'upstream_failed', { provider: 'google' });
  }
  return verifyGoogleIdToken({
    idToken: tokenJson?.id_token,
    clientId,
    expectedNonce: nonce,
    fetcher,
    nowMs,
  });
}

async function exchangeGitHubProfile({ code, verifier, redirectUri, clientId, clientSecret, fetcher }) {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  let tokenRes;
  try {
    tokenRes = await fetcher(
      GITHUB_TOKEN_URL,
      fetchOptions({
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: body.toString(),
      }),
    );
  } catch {
    logUpstream('github', 'token_fetch_error');
    throw fail(502, 'upstream_failed', { provider: 'github' });
  }
  if (tokenRes.status !== 200) {
    logUpstream('github', 'token_status');
    throw fail(502, 'upstream_failed', { provider: 'github' });
  }
  let tokenJson;
  try {
    tokenJson = await tokenRes.json();
  } catch {
    logUpstream('github', 'token_json');
    throw fail(502, 'upstream_failed', { provider: 'github' });
  }
  const accessToken = tokenJson?.access_token;
  if (typeof accessToken !== 'string' || !accessToken || tokenJson?.error) {
    logUpstream('github', 'token_invalid');
    throw fail(502, 'upstream_failed', { provider: 'github' });
  }

  const apiHeaders = {
    authorization: `Bearer ${accessToken}`,
    accept: 'application/vnd.github+json',
    'user-agent': 'yumemi-auth',
  };

  let userRes;
  try {
    userRes = await fetcher(GITHUB_USER_URL, fetchOptions({ method: 'GET', headers: apiHeaders }));
  } catch {
    logUpstream('github', 'user_fetch_error');
    throw fail(502, 'upstream_failed', { provider: 'github' });
  }
  if (userRes.status !== 200) {
    logUpstream('github', 'user_status');
    throw fail(502, 'upstream_failed', { provider: 'github' });
  }
  let userJson;
  try {
    userJson = await userRes.json();
  } catch {
    logUpstream('github', 'user_json');
    throw fail(502, 'upstream_failed', { provider: 'github' });
  }
  if (!Number.isSafeInteger(userJson?.id) || userJson.id <= 0) {
    logUpstream('github', 'user_id_invalid');
    throw fail(502, 'upstream_failed', { provider: 'github' });
  }

  const publicEmail = validNormalizedEmail(userJson.email);
  let email = publicEmail;
  let emailVerified = false;

  try {
    const emailsRes = await fetcher(
      GITHUB_EMAILS_URL,
      fetchOptions({ method: 'GET', headers: apiHeaders }),
    );
    if (emailsRes.status === 200) {
      const list = await emailsRes.json();
      if (Array.isArray(list)) {
        const hits = list.filter((e) => e && e.primary === true && e.verified === true);
        if (hits.length === 1) {
          const verifiedEmail = validNormalizedEmail(hits[0].email);
          if (verifiedEmail) {
            email = verifiedEmail;
            emailVerified = true;
          }
        }
      }
    }
  } catch {
    // Non-fatal: continue sign-in with publicEmail marked email_verified = false (or null).
  }

  return {
    provider: 'github',
    uid: String(userJson.id),
    login: clipControlChars(userJson.login, 39),
    name: clipControlChars(userJson.name, 100),
    email,
    emailVerified,
  };
}

async function prepareEmailColumns(profile, target) {
  if (!profile.email) {
    return {
      emailHmacVal: null,
      emailCtHex: null,
      emailNonceHex: null,
      emailVerified: false,
    };
  }
  const hmac = await emailHmac(target, profile.email);
  const enc = await encryptEmail(profile.email, target);
  return {
    emailHmacVal: hmac,
    emailCtHex: enc.ciphertextHex,
    emailNonceHex: enc.nonceHex,
    emailVerified: profile.emailVerified === true,
  };
}

function buildAuthorizeUrl({ provider, clientId, redirectUri, state, challenge, nonce }) {
  if (provider === 'google') {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      nonce,
      prompt: 'select_account',
    });
    return `${GOOGLE_AUTH_URL}?${params.toString()}`;
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    allow_signup: 'true',
  });
  return `${GITHUB_AUTH_URL}?${params.toString()}`;
}

async function startUpstreamFlow({
  request,
  url,
  context,
  provider,
  intent,
  browserHash = null,
}) {
  const { target, config, sql, db, idpHost } = context;
  const clientIdEnv = provider === 'google' ? 'GOOGLE_CLIENT_ID' : 'GITHUB_CLIENT_ID';
  const clientId = await readRequiredSecret(target, clientIdEnv);
  const returnInput = await readRequestFields(request, url);
  const resolvedTarget = resolveReturnTarget(returnInput, target, config, idpHost);

  const state = randomBase64url(32);
  const verifier = randomBase64url(48);
  const nonce = randomBase64url(16);
  const bind = randomBase64url(32);

  const stateHash = await sha256Hex(state);
  const cookieHash = await sha256Hex(bind);
  const challenge = base64url(await sha256Bytes(verifier));

  await db.query(
    sql['auth/upstream_state_insert'],
    [stateHash, provider, intent, verifier, nonce, resolvedTarget, cookieHash, browserHash],
    'upstream_state_insert',
  );

  const redirectUri = `https://${idpHost}/auth/upstream/${provider}/callback`;
  const authorizeUrl = buildAuthorizeUrl({
    provider,
    clientId,
    redirectUri,
    state,
    challenge,
    nonce,
  });
  const cookie = buildUpstreamCookie(bind);

  if (wantsJson(request)) {
    return jsonResponse({ authorize_url: authorizeUrl }, 200, [cookie]);
  }
  return redirectResponse(authorizeUrl, [cookie]);
}

async function handleUpstreamStart(request, url, context, provider) {
  const { config, idpHost } = context;
  if (!isProviderEnabled(config, provider)) return jsonResponse({ code: 'not_found' }, 404);
  if (!isSameOriginPost(request, idpHost)) return jsonResponse({ code: 'forbidden' }, 403);
  return startUpstreamFlow({ request, url, context, provider, intent: 'signin', browserHash: null });
}

async function handleLinkStart(request, url, context, provider) {
  const { target, config, sql, db, idpHost } = context;
  if (!isProviderEnabled(config, provider)) return jsonResponse({ code: 'not_found' }, 404);
  if (!isSameOriginPost(request, idpHost)) return jsonResponse({ code: 'forbidden' }, 403);

  const texts = config?.texts ?? {};
  const jsonMode = wantsJson(request);
  const browser = await resolveBrowser(request, target, db, sql);
  if (!browser) {
    if (jsonMode) return jsonResponse({ code: 'forbidden' }, 403);
    return errorHtmlResponse({
      config,
      status: 403,
      title: texts.error_unavailable_title ?? 'Forbidden',
      message: texts.error_forbidden ?? 'Forbidden.',
      formActionOrigins: firstPartyFormOrigins(target, config),
    });
  }

  const checkRows = await db.query(
    sql['auth/link_browser_check'],
    [browser.browserHash, provider],
    'link_browser_check',
  );
  const check = checkRows?.[0];
  if (!check) {
    if (jsonMode) return jsonResponse({ code: 'forbidden' }, 403);
    return errorHtmlResponse({
      config,
      status: 403,
      title: texts.error_unavailable_title ?? 'Forbidden',
      message: texts.error_forbidden ?? 'Forbidden.',
      formActionOrigins: firstPartyFormOrigins(target, config),
    });
  }
  if (check.fresh !== true) {
    if (jsonMode) return jsonResponse({ code: 'link_reauth_required' }, 403);
    return errorHtmlResponse({
      config,
      status: 403,
      title: texts.link_fresh_required_title ?? 'Re-authentication required',
      message: texts.link_fresh_required_message ?? 'Please sign in again to link an account.',
      extraHtml: `<p class="link"><a href="/auth/sign-in?redirect_uri=${encodeURIComponent(`https://${idpHost}/auth/link`)}">${escapeHtml(texts.back_to_sign_in ?? 'Sign in')}</a></p>`,
      formActionOrigins: firstPartyFormOrigins(target, config),
    });
  }
  if (check.already_has_provider === true) {
    if (jsonMode) return jsonResponse({ code: 'identity_taken' }, 409);
    return errorHtmlResponse({
      config,
      status: 409,
      title: texts.error_unavailable_title ?? 'Conflict',
      message: texts.error_identity_taken ?? 'Identity already linked.',
      formActionOrigins: firstPartyFormOrigins(target, config),
    });
  }

  return startUpstreamFlow({
    request,
    url,
    context,
    provider,
    intent: 'link',
    browserHash: browser.browserHash,
  });
}

async function handleLinkPage(request, url, context) {
  const { target, config, sql, db, idpHost } = context;
  const hasAnyUpstream = isProviderEnabled(config, 'google') || isProviderEnabled(config, 'github');
  if (!hasAnyUpstream) return jsonResponse({ code: 'not_found' }, 404);

  const browser = await resolveBrowser(request, target, db, sql);
  if (!browser) {
    const selfUrl = `https://${idpHost}/auth/link`;
    return redirectResponse(`/auth/sign-in?redirect_uri=${encodeURIComponent(selfUrl)}`);
  }

  const returnInput = await readRequestFields(request, url);
  const resolvedTarget = resolveReturnTarget(returnInput, target, config, idpHost);
  const rows = await db.query(sql['auth/link_list'], [browser.party], 'link_list');
  const row = rows?.[0];
  if (!row) {
    const selfUrl = `https://${idpHost}/auth/link`;
    return redirectResponse(`/auth/sign-in?redirect_uri=${encodeURIComponent(selfUrl)}`);
  }
  const providers = Array.isArray(row.providers) ? row.providers : [];
  const linked = {
    google: providers.includes('google'),
    github: providers.includes('github'),
  };
  const hasValidPassword = row.has_valid_password === true;
  const effectiveCount =
    (hasValidPassword ? 1 : 0) + (linked.google ? 1 : 0) + (linked.github ? 1 : 0);

  const rendered = renderPage('link', config, {
    linked,
    hasPassword: hasValidPassword,
    canUnlink: effectiveCount >= 2,
    done: url.searchParams.get('done') ?? '',
    redirectUri: returnInput.redirectUri || returnInput.returnPath || '',
    target: resolvedTarget,
    formActionOrigins: firstPartyFormOrigins(target, config),
  });
  return htmlPageResponse(rendered);
}

async function handleUpstreamCallback(request, url, context, provider) {
  const { target, config, sql, db, idpHost, app } = context;
  if (!isProviderEnabled(config, provider)) return jsonResponse({ code: 'not_found' }, 404);

  const texts = config?.texts ?? {};
  const clearCookie = clearUpstreamCookie();
  const jsonMode = wantsJson(request);
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  const formActionOrigins = firstPartyFormOrigins(target, config);

  const stateParam = url.searchParams.get('state') ?? '';
  const codeParam = url.searchParams.get('code') ?? '';
  const errorParam = url.searchParams.get('error') ?? '';
  const bindCookie = getCookie(request, UPSTREAM_COOKIE) ?? '';

  const stateInvalidResponse = () => {
    if (jsonMode) return jsonResponse({ code: 'upstream_state_invalid' }, 400, [clearCookie]);
    return errorHtmlResponse({
      config,
      status: 400,
      title: texts.error_unavailable_title ?? 'Error',
      message: texts.error_upstream_retry ?? 'Please try again.',
      cookies: [clearCookie],
      formActionOrigins,
    });
  };

  const upstreamFailedResponse = () => {
    if (jsonMode) return jsonResponse({ code: 'upstream_failed', provider }, 502, [clearCookie]);
    return errorHtmlResponse({
      config,
      status: 502,
      title: texts.error_unavailable_title ?? 'Error',
      message: texts.error_upstream_failed ?? 'Upstream authentication failed.',
      cookies: [clearCookie],
      formActionOrigins,
    });
  };

  if (errorParam || !stateParam || !codeParam || !bindCookie) {
    if (stateParam) {
      try {
        const stateHash = await sha256Hex(stateParam);
        await db.query(
          sql['auth/upstream_state_discard'],
          [stateHash, provider],
          'upstream_state_discard',
        );
      } catch {}
    }
    return stateInvalidResponse();
  }

  const stateHash = await sha256Hex(stateParam);
  const cookieHash = await sha256Hex(bindCookie);
  const consumed = await db.query(
    sql['auth/upstream_state_consume'],
    [stateHash, provider, cookieHash],
    'upstream_state_consume',
  );
  const stateRow = consumed?.[0];
  if (!stateRow) {
    return stateInvalidResponse();
  }

  // For intent === 'link', verify the initiating __Host-auth browser session
  // BEFORE calling any upstream endpoint.
  let linkBrowser = null;
  if (stateRow.intent === 'link') {
    const current = await resolveBrowser(request, target, db, sql);
    if (
      !current ||
      typeof stateRow.browser_hash !== 'string' ||
      !timingSafeEqualHex(current.browserHash, stateRow.browser_hash)
    ) {
      if (jsonMode) return jsonResponse({ code: 'link_session_mismatch' }, 400, [clearCookie]);
      return errorHtmlResponse({
        config,
        status: 400,
        title: texts.link_retry_title ?? 'Link failed',
        message: texts.link_retry_message ?? 'Please sign in and try linking again.',
        cookies: [clearCookie],
        formActionOrigins,
      });
    }
    linkBrowser = current;
  }

  // Double-gated staging test upstream check BEFORE contacting real provider APIs.
  let activeFetcher = typeof context.fetcher === 'function' ? context.fetcher : globalThis.fetch;
  const isTestCode = isTestUpstreamCode(codeParam);
  let googleClientId = null;
  let googleClientSecret = null;
  let githubClientId = null;
  let githubClientSecret = null;

  if (isTestCode) {
    const testKey = await readTestUpstreamKey(target);
    if (!testKey) {
      return jsonResponse({ code: 'not_found' }, 404, [clearCookie]);
    }
    if (provider === 'google') {
      googleClientId = await readRequiredSecret(target, 'GOOGLE_CLIENT_ID');
    }
    const testFetcher = await createTestUpstreamFetcher({
      provider,
      code: codeParam,
      testKey,
      googleClientId,
      nowMs,
    });
    if (!testFetcher) {
      logUpstream(provider, 'test_code_invalid');
      return upstreamFailedResponse();
    }
    activeFetcher = testFetcher;
  }

  const callbackUrl = `https://${idpHost}/auth/upstream/${provider}/callback`;
  let profile;
  try {
    if (provider === 'google') {
      if (googleClientId === null) {
        googleClientId = await readRequiredSecret(target, 'GOOGLE_CLIENT_ID');
      }
      googleClientSecret = await readRequiredSecret(target, 'GOOGLE_CLIENT_SECRET');
      profile = await exchangeGoogleProfile({
        code: codeParam,
        verifier: stateRow.verifier,
        nonce: stateRow.nonce,
        redirectUri: callbackUrl,
        clientId: googleClientId,
        clientSecret: googleClientSecret,
        fetcher: activeFetcher,
        nowMs,
      });
    } else {
      githubClientId = await readRequiredSecret(target, 'GITHUB_CLIENT_ID');
      githubClientSecret = await readRequiredSecret(target, 'GITHUB_CLIENT_SECRET');
      profile = await exchangeGitHubProfile({
        code: codeParam,
        verifier: stateRow.verifier,
        redirectUri: callbackUrl,
        clientId: githubClientId,
        clientSecret: githubClientSecret,
        fetcher: activeFetcher,
      });
    }
  } catch (error) {
    if (error?.status === 502 && error?.code === 'upstream_failed') {
      return upstreamFailedResponse();
    }
    throw error;
  }

  const emailCols = await prepareEmailColumns(profile, target);

  if (stateRow.intent === 'link') {
    const attached = await db.query(
      sql['auth/link_attach'],
      [
        profile.provider,
        profile.uid,
        linkBrowser.party,
        profile.login,
        profile.name,
        emailCols.emailHmacVal,
        emailCols.emailCtHex,
        emailCols.emailNonceHex,
        emailCols.emailVerified,
      ],
      'link_attach',
    );
    if (!attached?.[0]) {
      if (jsonMode) return jsonResponse({ code: 'identity_taken' }, 409, [clearCookie]);
      return errorHtmlResponse({
        config,
        status: 409,
        title: texts.error_unavailable_title ?? 'Conflict',
        message: texts.error_identity_taken ?? 'Identity already linked.',
        cookies: [clearCookie],
        formActionOrigins,
      });
    }
    if (jsonMode) {
      return jsonResponse({ linked: true, provider: profile.provider }, 200, [clearCookie]);
    }
    return redirectResponse('/auth/link?done=linked', [clearCookie]);
  }

  // intent === 'signin'
  const allowMerge =
    config?.sameEmail === 'merge' &&
    emailCols.emailVerified === true &&
    emailCols.emailHmacVal !== null;
  const freshPartyId = crypto.randomUUID();
  const params = [
    profile.provider,
    profile.uid,
    profile.login,
    profile.name,
    emailCols.emailHmacVal,
    emailCols.emailCtHex,
    emailCols.emailNonceHex,
    emailCols.emailVerified,
    allowMerge,
    freshPartyId,
  ];

  let resolvedRows;
  try {
    resolvedRows = await db.query(sql['auth/upstream_signin_resolve'], params, 'upstream_signin_resolve');
  } catch (error) {
    if (error?.code === '23505') {
      resolvedRows = await db.query(
        sql['auth/upstream_signin_resolve'],
        params,
        'upstream_signin_resolve',
      );
    } else {
      throw error;
    }
  }
  const resolved = resolvedRows?.[0];
  if (!resolved) {
    return upstreamFailedResponse();
  }
  if (resolved.disabled === true) {
    if (jsonMode) return jsonResponse({ code: 'account_disabled' }, 403, [clearCookie]);
    return errorHtmlResponse({
      config,
      status: 403,
      title: texts.error_unavailable_title ?? 'Disabled',
      message: texts.error_account_disabled ?? 'Account is disabled.',
      cookies: [clearCookie],
      formActionOrigins,
    });
  }

  let issued;
  try {
    issued = await issueBrowserAndAppSession({
      db,
      sql,
      target,
      config,
      app,
      party: resolved.party,
      credentialVersion: Number(resolved.version),
      revokePendingVersion:
        resolved.revoke_pending_version === null || resolved.revoke_pending_version === undefined
          ? null
          : Number(resolved.revoke_pending_version),
      provider: profile.provider,
      nowMs,
    });
  } catch (error) {
    if (error?.status === 401) {
      return upstreamFailedResponse();
    }
    throw error;
  }

  const cookies = [...issued.cookies, clearCookie];
  const needsPhone =
    resolved.is_new_party === true &&
    config?.phone?.afterEmail === true &&
    phoneRequired(target, config);

  if (jsonMode) {
    return jsonResponse(
      needsPhone
        ? { party: resolved.party, verification: 'phone' }
        : { party: resolved.party, signed_in: true },
      200,
      cookies,
    );
  }
  const destination = needsPhone
    ? appendReturnQuery('/auth/phone', stateRow.return_to, config)
    : stateRow.return_to;
  return redirectResponse(destination, cookies);
}

async function handleUnlink(request, url, context, provider) {
  const { target, config, sql, db, idpHost, app } = context;
  if (!isProviderEnabled(config, provider)) return jsonResponse({ code: 'not_found' }, 404);
  if (!isSameOriginPost(request, idpHost)) return jsonResponse({ code: 'forbidden' }, 403);

  const texts = config?.texts ?? {};
  const jsonMode = wantsJson(request);
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  const formActionOrigins = firstPartyFormOrigins(target, config);

  const browser = await resolveBrowser(request, target, db, sql);
  if (!browser) {
    if (jsonMode) return jsonResponse({ code: 'forbidden' }, 403);
    return errorHtmlResponse({
      config,
      status: 403,
      title: texts.error_unavailable_title ?? 'Forbidden',
      message: texts.error_forbidden ?? 'Forbidden.',
      formActionOrigins,
    });
  }

  const rows = await db.query(
    sql['auth/unlink_identity'],
    [browser.party, provider],
    'unlink_identity',
  );
  const row = rows?.[0];
  if (!row || row.existed !== true) {
    if (jsonMode) return jsonResponse({ unlinked: false }, 200);
    return redirectResponse('/auth/link');
  }
  if (row.allowed !== true) {
    if (jsonMode) return jsonResponse({ code: 'last_credential' }, 409);
    return errorHtmlResponse({
      config,
      status: 409,
      title: texts.error_unavailable_title ?? 'Conflict',
      message: texts.error_last_credential ?? 'Cannot remove the last sign-in method.',
      formActionOrigins,
    });
  }

  const newVersion = Number(row.version);
  await pushPendingRevoke(db, sql, app, browser.party, newVersion);
  const cookieDomain = resolveCookieDomain(target, config);

  if (browser.provider === provider) {
    const clearCookies = [clearAuthCookie(), clearSessionCookie(cookieDomain)];
    if (jsonMode) return jsonResponse({ unlinked: true, signed_out: true }, 200, clearCookies);
    return redirectResponse('/auth/sign-in?done=unlinked', clearCookies);
  }

  // Keep the current browser signed in by re-issuing an App session at newVersion
  // (pushPendingRevoke above has already flushed newVersion).
  if (!app || typeof app.session !== 'function') {
    throw fail(503, 'upstream_unavailable', { connector: 'app' });
  }
  const sessionDays = Number.isInteger(config?.sessionDays) ? config.sessionDays : 30;
  const maxAgeSeconds = sessionDays * 86400;
  const expiresAt = new Date(nowMs + maxAgeSeconds * 1000).toISOString();
  let appSessionId;
  try {
    appSessionId = await app.session(browser.party, expiresAt, newVersion);
  } catch (cause) {
    throw fail(503, 'upstream_unavailable', {
      connector: typeof cause?.connector === 'string' && cause.connector ? cause.connector : 'app',
    });
  }
  if (typeof appSessionId !== 'string' || !APP_SESSION_PATTERN.test(appSessionId)) {
    throw fail(503, 'upstream_unavailable', { connector: 'app' });
  }
  const newAppHash = await appSessionHmac(target, appSessionId);
  await db.query(
    sql['auth/browser_update_session'],
    [browser.browserHash, newAppHash, expiresAt],
    'browser_update_session',
  );
  const sessionCookie = buildSessionCookie(appSessionId, maxAgeSeconds, cookieDomain);
  if (jsonMode) {
    return jsonResponse({ unlinked: true, signed_out: false }, 200, [sessionCookie]);
  }
  return redirectResponse('/auth/link?done=unlinked', [sessionCookie]);
}

export async function handleUpstream(request, url, context) {
  const { pathname } = url;
  if (pathname === '/auth/link' && request.method === 'GET') {
    return handleLinkPage(request, url, context);
  }
  const startMatch = /^\/auth\/upstream\/([^/]+)\/start$/.exec(pathname);
  if (startMatch) {
    if (request.method !== 'POST') return null;
    return handleUpstreamStart(request, url, context, startMatch[1]);
  }
  const cbMatch = /^\/auth\/upstream\/([^/]+)\/callback$/.exec(pathname);
  if (cbMatch) {
    if (request.method !== 'GET') return null;
    return handleUpstreamCallback(request, url, context, cbMatch[1]);
  }
  const linkStartMatch = /^\/auth\/link\/([^/]+)\/start$/.exec(pathname);
  if (linkStartMatch) {
    if (request.method !== 'POST') return null;
    return handleLinkStart(request, url, context, linkStartMatch[1]);
  }
  const unlinkMatch = /^\/auth\/unlink\/([^/]+)$/.exec(pathname);
  if (unlinkMatch) {
    if (request.method !== 'POST') return null;
    return handleUnlink(request, url, context, unlinkMatch[1]);
  }
  return null;
}

/**
 * AuthSystem.unlink hook (F9 P1-4 strict contract: MUST throw on 4xx/5xx refusals).
 */
export async function systemUnlink(db, sql, app, party, provider) {
  if (!db) throw fail(503, 'unavailable');
  if (provider !== 'google' && provider !== 'github') {
    throw fail(400, 'invalid_argument', { field: 'provider' });
  }
  const rows = await db.query(sql['auth/unlink_identity'], [party, provider], 'unlink_identity');
  const row = rows?.[0];
  if (!row || row.existed !== true) {
    return { unlinked: false };
  }
  if (row.allowed !== true) {
    throw fail(409, 'last_credential');
  }
  const version = Number(row.version);
  await pushPendingRevoke(db, sql, app, party, version);
  return { unlinked: true, party, version };
}
