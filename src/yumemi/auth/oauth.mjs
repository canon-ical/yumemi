// yumemi yumemi/auth ── OAuth 2.1 MCP authorization server (spec-05, F12a).
// Covers RFC 8414 metadata, DCR (public only + IP rate limit), CIMD (strict SSRF guard + 1h cache),
// Static clients (loopback / Fixed / FromEnv / confidential secret), /oauth/authorize,
// /oauth/token (PKCE S256, atomic code consume, reuse/cross-client forced revoke, pendingRevoke),
// and /oauth/revoke (shape filter + 2-arg grant_revoke(token, client.id)).
// Note: src/**/*.mjs string literals must stay ASCII/English only (yumemi_019_english_check).

import {
  AUTH_COOKIE,
  getCookie,
} from './browser.mjs';
import {
  base64url,
  emailHmac,
  proofHash,
  randomBase64url,
  sha256Bytes,
  sha256Hex,
  timingSafeEqualHex,
} from './crypto.mjs';
import { countOauthRegisterHit } from './guard.mjs';
import { pushPendingRevoke } from './revoke.mjs';
import {
  escapeHtml,
  firstPartyFormOrigins,
  renderErrorPage,
  renderPage,
} from './ui.mjs';

export const OAUTH_CORS_HEADERS = Object.freeze({
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
});

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1'];
const STATIC_ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;
const BROWSER_TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const CHALLENGE_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER_SHAPE = /^[A-Za-z0-9._~-]{43,128}$/;
const GRANT_TOKEN_SHAPE = /^(yma|ymr)_[A-Za-z0-9_-]{43}$/;
const CIMD_MAX_BYTES = 16384;
const CIMD_TIMEOUT_MS = 5000;
const STATIC_CACHE_TTL_MS = 60000;
const AUTHORIZE_QUERY_KEYS = [
  'response_type',
  'client_id',
  'redirect_uri',
  'state',
  'code_challenge',
  'code_challenge_method',
  'resource',
];

// Code points for spec-05 default DCR client name so source stays ASCII-only.
const DEFAULT_CLIENT_NAME = String.fromCharCode(
  0x540d,
  0x524d,
  0x306e,
  0x7121,
  0x3044,
  0x30a2,
  0x30d7,
  0x30ea,
);

const staticClientCache = new Map();

export function clearStaticClientCache() {
  staticClientCache.clear();
}

function nowMsOf(context) {
  return typeof context?.now === 'function' ? context.now() : Date.now();
}

function jsonNotFound() {
  return Response.json(
    { code: 'not_found' },
    { status: 404, headers: { 'cache-control': 'no-store' } },
  );
}

function corsOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      ...OAUTH_CORS_HEADERS,
      'cache-control': 'no-store',
    },
  });
}

function oauthJson(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...OAUTH_CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function oauthError(status, error, description, extraHeaders = {}) {
  const body = description ? { error, error_description: description } : { error };
  return oauthJson(body, status, extraHeaders);
}

function oauthEmptyOk() {
  return new Response(null, {
    status: 200,
    headers: {
      'cache-control': 'no-store',
      ...OAUTH_CORS_HEADERS,
    },
  });
}

function see(location) {
  return new Response(null, {
    status: 303,
    headers: {
      location,
      'cache-control': 'no-store',
    },
  });
}

function htmlError(config, status, title, message, extraHtml = '') {
  const rendered = renderErrorPage({
    config,
    status,
    title,
    message,
    screen: status === 503 ? 'error' : 'oauth-refused',
    extraHtml,
  });
  return new Response(rendered.html, {
    status: rendered.status,
    headers: rendered.headers,
  });
}

function unavailableHtml(config) {
  const texts = config?.texts ?? {};
  return htmlError(
    config,
    503,
    texts.error_unavailable_title ?? 'Unavailable',
    texts.error_unavailable ?? 'Service is temporarily unavailable.',
  );
}

function badClientHtml(config) {
  const texts = config?.texts ?? {};
  return htmlError(
    config,
    400,
    texts.consent_refused_title ?? 'Authorization refused',
    texts.consent_bad_client_message ?? 'The client or redirect_uri is invalid.',
  );
}

function noSubjectHtml(config, fullAuthorize) {
  const texts = config?.texts ?? {};
  const switchHref = '/auth/sign-out?redirect_uri=' + encodeURIComponent(fullAuthorize);
  const extraHtml =
    `<p class="link"><a href="${escapeHtml(switchHref)}">` +
    `${escapeHtml(texts.consent_switch_account ?? 'Switch account')}</a></p>`;
  return htmlError(
    config,
    403,
    texts.consent_refused_title ?? 'Authorization refused',
    texts.consent_no_subject_message ?? 'No subject is available for this account.',
    extraHtml,
  );
}

function sanitizeClientName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
}

function expiresIn(expiresAt, nowMs = Date.now()) {
  const ms = typeof expiresAt === 'string' ? Date.parse(expiresAt) : Number(expiresAt);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.floor((ms - nowMs) / 1000));
}

async function challengeOf(verifier) {
  return base64url(await sha256Bytes(verifier));
}

function backUrl(issuer, params) {
  const url = new URL(params.redirect);
  if (typeof params.code === 'string') url.searchParams.set('code', params.code);
  if (typeof params.error === 'string') url.searchParams.set('error', params.error);
  if (typeof params.error_description === 'string') {
    url.searchParams.set('error_description', params.error_description);
  }
  if (typeof params.state === 'string' && params.state.length > 0) {
    url.searchParams.set('state', params.state);
  }
  if (typeof issuer === 'string' && issuer.length > 0) {
    url.searchParams.set('iss', issuer);
  }
  return url.toString();
}

function buildAuthorizeSearch(input) {
  const params = new URLSearchParams();
  for (const key of AUTHORIZE_QUERY_KEYS) {
    const val = input?.[key];
    if (typeof val === 'string' && val.length > 0) {
      params.set(key, val);
    }
  }
  const qs = params.toString();
  return qs ? '?' + qs : '';
}

function buildSignInRedirect(config, issuer, relativeAuthorize, fullAuthorize) {
  if (config?.isSharedHost) {
    return '/auth/sign-in?return=' + encodeURIComponent(relativeAuthorize);
  }
  return '/auth/sign-in?redirect_uri=' + encodeURIComponent(fullAuthorize);
}

function buildSendToRedirect(target, config, relativeAuthorize, fullAuthorize) {
  const sendPath = config.noSubject.path;
  if (config?.isSharedHost) {
    return sendPath + '?return=' + encodeURIComponent(relativeAuthorize);
  }
  const faceHost = String(target.vars(config.brandFaceHostEnv) ?? '').trim();
  return `https://${faceHost}${sendPath}?return=${encodeURIComponent(fullAuthorize)}`;
}

// ── Redirect URI normalization and allowlist matching (RFC 8252 §7.3) ──

export function isCanonicalRedirectUri(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 500) return false;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.href !== raw || url.username || url.password || url.hash) return false;
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname)) return true;
  return false;
}

export function redirectMatchForm(raw) {
  const url = new URL(raw);
  if (url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname)) {
    url.port = '';
  }
  return url.href;
}

export function parseUrlListEnv(value) {
  let list = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('[')) {
      try {
        list = JSON.parse(trimmed);
      } catch {
        list = [];
      }
    } else {
      list = trimmed.split(',');
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0 && isCanonicalRedirectUri(item));
}

export function allowedByList(raw, allowList) {
  if (!isCanonicalRedirectUri(raw)) return false;
  const form = redirectMatchForm(raw);
  return allowList.some((allowed) => redirectMatchForm(allowed) === form);
}

export function isLoopbackOnly(uris) {
  return (
    Array.isArray(uris) &&
    uris.length > 0 &&
    uris.every((u) => {
      try {
        const parsed = new URL(u);
        return parsed.protocol === 'http:' && LOOPBACK_HOSTS.includes(parsed.hostname);
      } catch {
        return false;
      }
    })
  );
}

// ── Client entry and redirect constraints ──

export function entryAllowed(client, entry, config) {
  if (!client || typeof entry !== 'string' || !entry) return false;
  if (client.kind === 'static') {
    const decl = (config?.oauth?.staticClients ?? []).find((c) => c.id === client.id);
    return Boolean(decl && Array.isArray(decl.entries) && decl.entries.includes(entry));
  }
  if (client.kind === 'dcr') {
    return Boolean(config?.oauth?.dcr && config.oauth.dcr.entries.includes(entry));
  }
  if (client.kind === 'cimd') {
    return Boolean(config?.oauth?.cimd && config.oauth.cimd.entries.includes(entry));
  }
  return false;
}

export function clientAllowedRedirect(redirectUri, client, target, config) {
  if (!client || !isCanonicalRedirectUri(redirectUri)) return false;
  const form = redirectMatchForm(redirectUri);
  if (
    !Array.isArray(client.redirect_uris) ||
    !client.redirect_uris.some((u) => {
      try {
        return redirectMatchForm(u) === form;
      } catch {
        return false;
      }
    })
  ) {
    return false;
  }
  if (client.kind === 'dcr') {
    return Boolean(
      config?.oauth?.dcr &&
        allowedByList(redirectUri, parseUrlListEnv(target.vars(config.oauth.dcr.redirectsEnv))),
    );
  }
  if (client.kind === 'cimd') {
    return Boolean(
      config?.oauth?.cimd &&
        allowedByList(redirectUri, parseUrlListEnv(target.vars(config.oauth.cimd.redirectsEnv))),
    );
  }
  return client.kind === 'static';
}

// ── RFC 8414 metadata ──

export function buildMetadata(issuer, config) {
  const staticClients = config?.oauth?.staticClients ?? [];
  const hasConfidentialStatic = staticClients.some((c) => c.secretEnv !== null && c.secretEnv !== undefined);
  const authMethods = hasConfidentialStatic
    ? ['none', 'client_secret_post', 'client_secret_basic']
    : ['none'];
  return {
    issuer,
    authorization_endpoint: issuer + '/oauth/authorize',
    token_endpoint: issuer + '/oauth/token',
    ...(config?.oauth?.dcr ? { registration_endpoint: issuer + '/oauth/register' } : {}),
    revocation_endpoint: issuer + '/oauth/revoke',
    ...(config?.shortTokens ? { jwks_uri: issuer + '/.well-known/jwks.json' } : {}),
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: authMethods,
    revocation_endpoint_auth_methods_supported: authMethods,
    ...(config?.oauth?.cimd ? { client_id_metadata_document_supported: true } : {}),
    scopes_supported: ['offline_access'],
    authorization_response_iss_parameter_supported: true,
  };
}

// ── CIMD SSRF guard and 1-hour DB cache ──

function normalizeDomainEntry(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/^\.+/, '');
}

function addDomainEnv(set, target, envName) {
  if (typeof envName !== 'string' || !envName) return;
  const val = target.vars(envName);
  if (typeof val !== 'string' || !val.trim()) return;
  for (const part of val.split(',')) {
    const norm = normalizeDomainEntry(part);
    if (norm) set.add(norm);
  }
}

function collectRefusedDomains(target, config) {
  const refused = new Set();
  addDomainEnv(refused, target, config?.idpHostEnv);
  if (config?.host?.kind === 'own') {
    addDomainEnv(refused, target, config.host.env);
  } else if (config?.host?.kind === 'shared') {
    addDomainEnv(refused, target, config.host.hostEnv);
  }
  for (const envName of config?.allEntryHostEnvs ?? []) {
    addDomainEnv(refused, target, envName);
  }
  if (config?.cookie?.kind === 'domain') {
    addDomainEnv(refused, target, config.cookie.env);
  }
  addDomainEnv(refused, target, config?.cookieDomainEnv);

  const audience = config?.shortTokens?.exchange?.audience;
  if (audience?.domainEnv) addDomainEnv(refused, target, audience.domainEnv);
  if (audience?.hostEnv) addDomainEnv(refused, target, audience.hostEnv);
  const viewerDomainEnv = config?.shortTokens?.viewer?.domainEnv;
  if (viewerDomainEnv) addDomainEnv(refused, target, viewerDomainEnv);

  for (const envName of config?.oauth?.cimd?.refuseDomainEnvs ?? []) {
    addDomainEnv(refused, target, envName);
  }
  return refused;
}

function isAllowedCimdUrl(url, target, config) {
  if (typeof url !== 'string' || url.length === 0 || url.length > 500) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.href !== url ||
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    parsed.port
  ) {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.includes('.') || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    return null;
  }
  if (
    host.startsWith('[') ||
    host.includes(':') ||
    /^\d+(?:\.\d+){3}$/.test(host) ||
    /\.[0-9]+$/.test(host)
  ) {
    return null;
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return null;
  }
  const refused = collectRefusedDomains(target, config);
  for (const domain of refused) {
    if (host === domain || host.endsWith('.' + domain)) {
      return null;
    }
  }
  return parsed;
}

async function readResponseBounded(response, maxBytes) {
  if (!response?.body || typeof response.body.getReader !== 'function') {
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(chunk);
    }
  } catch {
    try {
      await reader.cancel();
    } catch {}
    return null;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function fetchCimd(url, target, config, fetchImpl = globalThis.fetch) {
  const cimd = config?.oauth?.cimd;
  if (!cimd) return null;
  const parsed = isAllowedCimdUrl(url, target, config);
  if (!parsed) return null;

  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'manual',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(CIMD_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!response || response.status !== 200) return null;

  const bytes = await readResponseBounded(response, CIMD_MAX_BYTES);
  if (!bytes) return null;

  let doc;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  if (doc.client_id !== url) return null;

  const cimdAllowList = parseUrlListEnv(target.vars(cimd.redirectsEnv));
  if (
    !Array.isArray(doc.redirect_uris) ||
    doc.redirect_uris.length < 1 ||
    doc.redirect_uris.length > 10 ||
    !doc.redirect_uris.every((r) => typeof r === 'string' && allowedByList(r, cimdAllowList))
  ) {
    return null;
  }
  if ((doc.token_endpoint_auth_method ?? 'none') !== 'none') return null;
  if (doc.grant_types !== undefined) {
    if (
      !Array.isArray(doc.grant_types) ||
      !doc.grant_types.every((g) => g === 'authorization_code' || g === 'refresh_token')
    ) {
      return null;
    }
  }
  if (doc.response_types !== undefined) {
    if (!Array.isArray(doc.response_types) || !doc.response_types.every((r) => r === 'code')) {
      return null;
    }
  }

  const name = sanitizeClientName(doc.client_name) || parsed.host;
  return {
    id: url,
    kind: 'cimd',
    name,
    redirect_uris: [...new Set(doc.redirect_uris)],
    allowed_entries: [...cimd.entries],
    auth_method: 'none',
    secret_hash: null,
  };
}

// ── Static / DCR / CIMD resolution and authentication ──

function configUnavailable(reason) {
  return Object.assign(new Error(reason), {
    status: 503,
    code: 'unavailable',
    reason,
  });
}

export async function resolveStaticClient(db, sql, decl, target, nowMs = Date.now()) {
  let uris;
  if (decl.redirects?.kind === 'loopback') {
    uris = ['http://127.0.0.1/callback', 'http://localhost/callback'];
  } else if (decl.redirects?.kind === 'uris') {
    uris = Array.isArray(decl.redirects.uris) ? decl.redirects.uris : [];
  } else if (decl.redirects?.kind === 'from_env') {
    uris = parseUrlListEnv(target.vars(decl.redirects.env));
    if (uris.length < 1 || uris.length > 10) {
      throw configUnavailable('static_redirects_invalid');
    }
  } else {
    throw configUnavailable('static_redirects_unknown');
  }
  const uniqueUris = [...new Set(uris)];

  let secretHash = null;
  let authMethod = 'none';
  if (decl.secretEnv !== null && decl.secretEnv !== undefined) {
    let expectedSecret;
    try {
      expectedSecret = await target.secret(decl.secretEnv);
    } catch {
      throw configUnavailable('static_secret_unreadable');
    }
    if (typeof expectedSecret !== 'string' || expectedSecret.length === 0) {
      throw configUnavailable('static_secret_missing');
    }
    secretHash = await proofHash(target, 'static-secret:' + expectedSecret);
    authMethod = 'client_secret_basic';
  }

  const sig = JSON.stringify([decl.id, decl.name, uniqueUris, decl.entries, authMethod, secretHash]);
  const cached = staticClientCache.get(decl.id);
  if (cached && cached.sig === sig && nowMs - cached.at < STATIC_CACHE_TTL_MS) {
    return cached.row;
  }

  const rows = await db.query(
    sql['auth/oauth_upsert_static'],
    [decl.id, decl.name, uniqueUris, decl.entries, authMethod, secretHash],
    'oauth_upsert_static',
  );
  const row = rows?.[0] ?? {
    id: decl.id,
    kind: 'static',
    name: decl.name,
    redirect_uris: uniqueUris,
    allowed_entries: [...decl.entries],
    auth_method: authMethod,
    secret_hash: secretHash,
  };
  staticClientCache.set(decl.id, { sig, at: nowMs, row });
  return row;
}

export async function resolveClient(db, sql, clientId, target, config, fetchImpl, nowMs = Date.now()) {
  if (typeof clientId !== 'string' || clientId.length === 0) return null;

  if (clientId.startsWith('https://')) {
    const cimd = config?.oauth?.cimd;
    if (!cimd) return null;
    if (!isAllowedCimdUrl(clientId, target, config)) return null;
    const cimdAllowList = parseUrlListEnv(target.vars(cimd.redirectsEnv));
    const cachedRows = await db.query(
      sql['auth/oauth_cimd_cached'],
      [clientId],
      'oauth_cimd_cached',
    );
    const cached = cachedRows?.[0];
    if (
      cached &&
      Array.isArray(cached.redirect_uris) &&
      cached.redirect_uris.length > 0 &&
      cached.redirect_uris.every((u) => allowedByList(u, cimdAllowList))
    ) {
      return { ...cached, allowed_entries: [...cimd.entries] };
    }
    const fetched = await fetchCimd(clientId, target, config, fetchImpl ?? globalThis.fetch);
    if (!fetched) return null;
    const saved = await db.query(
      sql['auth/oauth_upsert_cimd'],
      [fetched.id, fetched.name, fetched.redirect_uris, cimd.entries],
      'oauth_upsert_cimd',
    );
    return saved?.[0] ?? fetched;
  }

  if (!STATIC_ID_SHAPE.test(clientId)) return null;

  const staticDecl = (config?.oauth?.staticClients ?? []).find((c) => c.id === clientId);
  if (staticDecl) {
    return resolveStaticClient(db, sql, staticDecl, target, nowMs);
  }

  if (config?.oauth?.dcr) {
    const rows = await db.query(sql['auth/oauth_dcr_client'], [clientId], 'oauth_dcr_client');
    return rows?.[0] ?? null;
  }
  return null;
}

export async function authenticateClient(request, input, db, sql, target, config, fetchImpl, nowMs = Date.now()) {
  let id = typeof input?.client_id === 'string' ? input.client_id : undefined;
  let givenSecret = typeof input?.client_secret === 'string' ? input.client_secret : undefined;

  const authHeader = request.headers.get('authorization') ?? '';
  if (/^Basic /i.test(authHeader)) {
    let headerId;
    let headerSecret;
    try {
      const decoded = atob(authHeader.slice(6).trim());
      const colon = decoded.indexOf(':');
      if (colon < 0) return { error: oauthError(401, 'invalid_client', 'invalid authorization header') };
      headerId = decodeURIComponent(decoded.slice(0, colon));
      headerSecret = decodeURIComponent(decoded.slice(colon + 1));
    } catch {
      return { error: oauthError(401, 'invalid_client', 'invalid authorization header') };
    }
    if (input?.client_id !== undefined && input.client_id !== headerId) {
      return { error: oauthError(400, 'invalid_request', 'client_id mismatch') };
    }
    id = headerId;
    givenSecret = headerSecret;
  }

  const client = await resolveClient(db, sql, id, target, config, fetchImpl, nowMs);
  if (!client) {
    return { error: oauthError(401, 'invalid_client', 'unknown client') };
  }
  if (client.auth_method === 'none') {
    return { client };
  }
  if (typeof givenSecret !== 'string' || givenSecret.length === 0 || !client.secret_hash) {
    return { error: oauthError(401, 'invalid_client', 'client secret is required') };
  }
  const givenHash = await proofHash(target, 'static-secret:' + givenSecret);
  if (!timingSafeEqualHex(givenHash, client.secret_hash)) {
    return { error: oauthError(401, 'invalid_client', 'client authentication failed') };
  }
  return { client };
}

// ── Browser session verification with pendingRevoke flush ──

export async function requireBrowserForOAuth(request, db, sql, app, target) {
  const raw = getCookie(request, AUTH_COOKIE);
  if (!raw || !BROWSER_TOKEN_SHAPE.test(raw)) return null;
  const bHash = await proofHash(target, raw);
  const rows = await db.query(sql['auth/browser_for_oauth'], [bHash], 'browser_for_oauth');
  const row = rows?.[0];
  if (!row || row.disabled_at !== null) return null;
  if (row.revoke_pending_version !== null && row.revoke_pending_version !== undefined) {
    await pushPendingRevoke(db, sql, app, row.party, Number(row.revoke_pending_version));
    if (!row.browser_live) return null;
  }
  if (!row.browser_live) return null;
  return {
    party: row.party,
    version: Number(row.credential_version),
  };
}

// ── Endpoint handlers ──

async function handleRegister(request, context) {
  const { db, sql, target, config } = context;
  const dcr = config.oauth.dcr;

  let body;
  try {
    body = await request.json();
  } catch {
    return oauthError(400, 'invalid_client_metadata', 'body must be a JSON object');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return oauthError(400, 'invalid_client_metadata', 'body must be a JSON object');
  }

  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 10) {
    return oauthError(400, 'invalid_redirect_uri', 'redirect_uris is required');
  }
  const allowList = parseUrlListEnv(target.vars(dcr.redirectsEnv));
  if (!uris.every((u) => typeof u === 'string' && allowedByList(u, allowList))) {
    return oauthError(400, 'invalid_redirect_uri', 'redirect_uri is not allowed');
  }

  const method = body.token_endpoint_auth_method ?? 'none';
  if (method !== 'none') {
    return oauthError(400, 'invalid_client_metadata', 'only public clients (none) are supported');
  }
  if (body.grant_types !== undefined) {
    if (
      !Array.isArray(body.grant_types) ||
      body.grant_types.length === 0 ||
      !body.grant_types.every((g) => g === 'authorization_code' || g === 'refresh_token')
    ) {
      return oauthError(400, 'invalid_client_metadata', 'grant_types is not supported');
    }
  }
  if (body.response_types !== undefined) {
    if (
      !Array.isArray(body.response_types) ||
      body.response_types.length === 0 ||
      !body.response_types.every((r) => r === 'code')
    ) {
      return oauthError(400, 'invalid_client_metadata', 'response_types is not supported');
    }
  }

  const clientIp =
    request.headers.get('cf-connecting-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local';
  const keyHmac = await emailHmac(target, 'oauth-register:' + clientIp);
  try {
    await countOauthRegisterHit(db, sql, keyHmac, config, nowMsOf(context));
  } catch (error) {
    if (error?.status === 429) {
      return oauthError(429, 'temporarily_unavailable', 'too many client registrations', {
        'retry-after': '60',
      });
    }
    throw error;
  }

  const name = sanitizeClientName(body.client_name) || DEFAULT_CLIENT_NAME;
  const staticIds = new Set((config.oauth.staticClients ?? []).map((c) => c.id));
  let id = 'dcr_' + randomBase64url(18);
  while (staticIds.has(id)) {
    id = 'dcr_' + randomBase64url(18);
  }
  const uniqueUris = [...new Set(uris)];

  const rows = await db.query(
    sql['auth/oauth_register_dcr'],
    [id, name, uniqueUris, dcr.entries],
    'oauth_register_dcr',
  );
  const row = rows?.[0];
  const issuedAt = row?.issued_at !== undefined
    ? Number(row.issued_at)
    : Math.floor(nowMsOf(context) / 1000);

  return oauthJson(
    {
      client_id: id,
      client_id_issued_at: issuedAt,
      client_name: name,
      redirect_uris: uniqueUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    201,
  );
}

async function validateAuthorizationInput(input, context) {
  const { db, sql, target, config, resources, fetcher } = context;
  const issuer = 'https://' + context.idpHost;
  const clientId = typeof input?.client_id === 'string' ? input.client_id : '';
  const redirectUri = typeof input?.redirect_uri === 'string' ? input.redirect_uri : '';

  const client = await resolveClient(db, sql, clientId, target, config, fetcher, nowMsOf(context));
  if (!client || !clientAllowedRedirect(redirectUri, client, target, config)) {
    return { errorResponse: badClientHtml(config) };
  }

  const state = typeof input?.state === 'string' ? input.state : '';
  if (state.length > 500) {
    return {
      errorResponse: see(backUrl(issuer, {
        redirect: redirectUri,
        error: 'invalid_request',
        error_description: 'state is too long',
      })),
    };
  }
  if (input?.response_type !== 'code') {
    return {
      errorResponse: see(backUrl(issuer, {
        redirect: redirectUri,
        state,
        error: 'unsupported_response_type',
      })),
    };
  }
  if (input?.code_challenge_method !== 'S256') {
    return {
      errorResponse: see(backUrl(issuer, {
        redirect: redirectUri,
        state,
        error: 'invalid_request',
        error_description: 'code_challenge_method must be S256',
      })),
    };
  }
  const challenge = typeof input?.code_challenge === 'string' ? input.code_challenge : '';
  if (!CHALLENGE_SHAPE.test(challenge)) {
    return {
      errorResponse: see(backUrl(issuer, {
        redirect: redirectUri,
        state,
        error: 'invalid_request',
        error_description: 'code_challenge is invalid',
      })),
    };
  }
  const resource = typeof input?.resource === 'string' ? input.resource : '';
  const entry = resources.get(resource);
  if (!entry || !entryAllowed(client, entry, config)) {
    return {
      errorResponse: see(backUrl(issuer, {
        redirect: redirectUri,
        state,
        error: 'invalid_target',
      })),
    };
  }

  return {
    asked: {
      client,
      redirect: redirectUri,
      state,
      challenge,
      resource,
      entry,
    },
  };
}

function isAuthorizeSameOriginPost(request, issuer) {
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite !== null) {
    return secFetchSite === 'same-origin';
  }
  const origin = request.headers.get('origin');
  return typeof origin === 'string' && origin.toLowerCase() === issuer.toLowerCase();
}

async function handleAuthorizeGet(request, url, context) {
  const { db, sql, target, config, app } = context;
  const issuer = 'https://' + context.idpHost;
  const input = Object.fromEntries(url.searchParams.entries());

  let validated;
  try {
    validated = await validateAuthorizationInput(input, context);
  } catch (error) {
    if (error?.status === 503) return unavailableHtml(config);
    throw error;
  }
  if (validated.errorResponse) return validated.errorResponse;
  const { asked } = validated;

  const relativeAuthorize = '/oauth/authorize' + buildAuthorizeSearch(input);
  const fullAuthorize = issuer + relativeAuthorize;

  let identity;
  try {
    identity = await requireBrowserForOAuth(request, db, sql, app, target);
  } catch (error) {
    if (error?.status === 503) return unavailableHtml(config);
    throw error;
  }
  if (!identity) {
    return see(buildSignInRedirect(config, issuer, relativeAuthorize, fullAuthorize));
  }

  let subjects;
  try {
    const raw = await app.grant_subjects(identity.party, asked.entry);
    subjects = Array.isArray(raw) ? raw : [];
  } catch (error) {
    return unavailableHtml(config);
  }

  if (subjects.length === 0) {
    if (config?.noSubject?.kind === 'send_to') {
      return see(buildSendToRedirect(target, config, relativeAuthorize, fullAuthorize));
    }
    return noSubjectHtml(config, fullAuthorize);
  }

  const rendered = renderPage('oauth-consent', config, {
    client: asked.client,
    entry: asked.entry,
    redirectUri: asked.redirect,
    oauthState: asked.state,
    codeChallenge: asked.challenge,
    resource: asked.resource,
    subjects,
    issuer,
    formActionOrigins: firstPartyFormOrigins(target, config),
  });
  return new Response(rendered.html, {
    status: rendered.status,
    headers: rendered.headers,
  });
}

async function handleAuthorizePost(request, context) {
  const { db, sql, target, config, app } = context;
  const issuer = 'https://' + context.idpHost;
  const texts = config?.texts ?? {};

  if (!isAuthorizeSameOriginPost(request, issuer)) {
    return htmlError(
      config,
      403,
      texts.consent_refused_title ?? 'Authorization refused',
      texts.consent_bad_client_message ?? 'Cross-origin authorization POST is refused.',
    );
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return badClientHtml(config);
  }
  const input = Object.fromEntries(formData.entries());

  let validated;
  try {
    validated = await validateAuthorizationInput(input, context);
  } catch (error) {
    if (error?.status === 503) return unavailableHtml(config);
    throw error;
  }
  if (validated.errorResponse) return validated.errorResponse;
  const { asked } = validated;

  const relativeAuthorize = '/oauth/authorize' + buildAuthorizeSearch(input);
  const fullAuthorize = issuer + relativeAuthorize;

  let identity;
  try {
    identity = await requireBrowserForOAuth(request, db, sql, app, target);
  } catch (error) {
    if (error?.status === 503) return unavailableHtml(config);
    throw error;
  }
  if (!identity) {
    return see(buildSignInRedirect(config, issuer, relativeAuthorize, fullAuthorize));
  }

  let subjects;
  try {
    const raw = await app.grant_subjects(identity.party, asked.entry);
    subjects = Array.isArray(raw) ? raw : [];
  } catch {
    return unavailableHtml(config);
  }

  if (subjects.length === 0 && config?.noSubject?.kind === 'send_to') {
    return see(buildSendToRedirect(target, config, relativeAuthorize, fullAuthorize));
  }

  let subject;
  if (
    input.subject_kind === undefined &&
    input.subject_id === undefined &&
    subjects.length === 1
  ) {
    subject = subjects[0];
  } else {
    subject = subjects.find(
      (s) => s.kind === input.subject_kind && s.id === input.subject_id,
    );
  }
  if (!subject) {
    return noSubjectHtml(config, fullAuthorize);
  }

  const code = randomBase64url(32);
  const codeHash = await sha256Hex(code);
  const issuedRows = await db.query(
    sql['auth/oauth_issue_code'],
    [
      codeHash,
      asked.client.id,
      identity.party,
      asked.resource,
      asked.entry,
      subject.kind,
      subject.id,
      asked.redirect,
      asked.challenge,
      identity.version,
    ],
    'oauth_issue_code',
  );
  if (!issuedRows?.length) {
    return noSubjectHtml(config, fullAuthorize);
  }

  return see(backUrl(issuer, {
    redirect: asked.redirect,
    state: asked.state,
    code,
  }));
}

async function readFormInput(request) {
  try {
    const formData = await request.formData();
    return Object.fromEntries(formData.entries());
  } catch {
    return null;
  }
}

async function handleToken(request, context) {
  const { db, sql, target, config, app, resources, fetcher } = context;
  const nowMs = nowMsOf(context);
  const input = await readFormInput(request);
  if (!input) {
    return oauthError(400, 'invalid_request', 'body must be form encoded');
  }

  const auth = await authenticateClient(request, input, db, sql, target, config, fetcher, nowMs);
  if (auth.error) return auth.error;
  const { client } = auth;

  if (input.resource !== undefined) {
    const askedEntry = resources.get(input.resource);
    if (!askedEntry || !entryAllowed(client, askedEntry, config)) {
      return oauthError(400, 'invalid_target', 'resource is not allowed for this client');
    }
  }

  const sessionDays = Number.isInteger(config?.sessionDays) ? config.sessionDays : 30;
  const grantEnd = new Date(nowMs + sessionDays * 86400 * 1000).toISOString();

  if (input.grant_type === 'authorization_code') {
    if (typeof input.code !== 'string' || input.code.length === 0 || input.code.length > 200) {
      return oauthError(400, 'invalid_request', 'code is required');
    }
    const codeHash = await sha256Hex(input.code);
    const rows = await db.query(sql['auth/oauth_consume_code'], [codeHash], 'oauth_consume_code');
    const row = rows?.[0];
    if (!row) {
      return oauthError(400, 'invalid_grant', 'code is invalid');
    }
    if (row.reused === true) {
      if (row.grant_id !== null && row.grant_id !== undefined) {
        await app.grant_revoke(row.grant_id);
        if (config?.shortTokens != null && sql?.['auth/proof_revoke_grant']) {
          await db.query(sql['auth/proof_revoke_grant'], [row.grant_id], 'proof_revoke_grant');
        }
      }
      return oauthError(400, 'invalid_grant', 'code is invalid');
    }
    if (row.pending_version !== null && row.pending_version !== undefined) {
      await pushPendingRevoke(db, sql, app, row.party, Number(row.pending_version));
      return oauthError(400, 'invalid_grant', 'credential changed');
    }
    if (
      !row.live ||
      row.disabled_at !== null ||
      row.client !== client.id ||
      row.redirect_uri !== input.redirect_uri
    ) {
      return oauthError(400, 'invalid_grant', 'code is invalid');
    }
    if (
      typeof input.code_verifier !== 'string' ||
      !VERIFIER_SHAPE.test(input.code_verifier) ||
      (await challengeOf(input.code_verifier)) !== row.code_challenge
    ) {
      return oauthError(400, 'invalid_grant', 'code_verifier does not match');
    }
    if (
      (input.resource !== undefined && input.resource !== row.resource) ||
      !entryAllowed(client, row.entry, config)
    ) {
      return oauthError(400, 'invalid_target', 'resource does not match');
    }
    if (Number(row.current_version) !== Number(row.credential_version)) {
      return oauthError(400, 'invalid_grant', 'credential changed');
    }

    const issued = await app.grant_issue(
      row.party,
      row.entry,
      row.subject_kind,
      row.subject_id,
      client.id,
      Number(row.credential_version),
      grantEnd,
    );
    if (!issued) {
      return oauthError(400, 'invalid_grant', 'grant was refused');
    }
    await db.query(sql['auth/oauth_code_set_grant'], [codeHash, issued.grant], 'oauth_code_set_grant');
    if (config?.shortTokens != null && sql?.['auth/proof_insert']) {
      const pHash = await proofHash(target, issued.access_token);
      const rHash =
        typeof issued.refresh_token === 'string' && issued.refresh_token.length > 0
          ? await proofHash(target, issued.refresh_token)
          : null;
      await db.query(
        sql['auth/proof_insert'],
        [pHash, issued.grant, row.party, client.id, row.entry, rHash, issued.access_expires_at],
        'proof_insert',
      );
    }
    return oauthJson({
      access_token: issued.access_token,
      token_type: 'Bearer',
      expires_in: expiresIn(issued.access_expires_at, nowMs),
      refresh_token: issued.refresh_token,
    });
  }

  if (input.grant_type === 'refresh_token') {
    if (
      typeof input.refresh_token !== 'string' ||
      input.refresh_token.length === 0 ||
      input.refresh_token.length > 200
    ) {
      return oauthError(400, 'invalid_request', 'refresh_token is required');
    }

    const pendingRows = await db.query(
      sql['auth/party_pending_revokes'],
      [],
      'party_pending_revokes',
    );
    for (const pending of pendingRows ?? []) {
      await pushPendingRevoke(db, sql, app, pending.id, Number(pending.revoke_pending_version));
    }

    const issued = await app.grant_refresh(input.refresh_token, grantEnd);
    if (!issued) {
      if (
        config?.shortTokens != null &&
        sql?.['auth/proof_revoke_by_refresh'] &&
        /^ymr_[A-Za-z0-9_-]{43}$/.test(input.refresh_token)
      ) {
        const rHash = await proofHash(target, input.refresh_token);
        await db.query(sql['auth/proof_revoke_by_refresh'], [rHash], 'proof_revoke_by_refresh');
      }
      return oauthError(400, 'invalid_grant', 'refresh_token is invalid');
    }
    if (issued.client !== client.id) {
      await app.grant_revoke(issued.grant);
      if (config?.shortTokens != null && sql?.['auth/proof_revoke_grant']) {
        await db.query(sql['auth/proof_revoke_grant'], [issued.grant], 'proof_revoke_grant');
      }
      return oauthError(400, 'invalid_grant', 'refresh_token is invalid');
    }
    if (
      !entryAllowed(client, issued.entry, config) ||
      (input.resource !== undefined && resources.get(input.resource) !== issued.entry)
    ) {
      await app.grant_revoke(issued.grant);
      if (config?.shortTokens != null && sql?.['auth/proof_revoke_grant']) {
        await db.query(sql['auth/proof_revoke_grant'], [issued.grant], 'proof_revoke_grant');
      }
      return oauthError(400, 'invalid_target', 'resource does not match');
    }

    if (config?.shortTokens != null && sql?.['auth/proof_owner_by_grant']) {
      const ownerRows = await db.query(
        sql['auth/proof_owner_by_grant'],
        [issued.grant],
        'proof_owner',
      );
      if (!ownerRows?.[0] || ownerRows[0].disabled_at !== null) {
        await app.grant_revoke(issued.grant);
        if (sql?.['auth/proof_revoke_grant']) {
          await db.query(sql['auth/proof_revoke_grant'], [issued.grant], 'proof_revoke_grant');
        }
        return oauthError(400, 'invalid_grant', 'refresh_token is invalid');
      }
      if (sql?.['auth/proof_revoke_grant']) {
        await db.query(sql['auth/proof_revoke_grant'], [issued.grant], 'proof_revoke_grant');
      }
      if (sql?.['auth/proof_insert']) {
        const pHash = await proofHash(target, issued.access_token);
        const rHash =
          typeof issued.refresh_token === 'string' && issued.refresh_token.length > 0
            ? await proofHash(target, issued.refresh_token)
            : null;
        await db.query(
          sql['auth/proof_insert'],
          [
            pHash,
            issued.grant,
            ownerRows[0].party,
            client.id,
            issued.entry,
            rHash,
            issued.access_expires_at,
          ],
          'proof_insert',
        );
      }
    }

    await db.query(sql['auth/oauth_touch_client'], [client.id], 'oauth_touch_client');
    return oauthJson({
      access_token: issued.access_token,
      token_type: 'Bearer',
      expires_in: expiresIn(issued.access_expires_at, nowMs),
      refresh_token: issued.refresh_token,
    });
  }

  return oauthError(400, 'unsupported_grant_type', 'grant_type is not supported');
}

async function handleRevoke(request, context) {
  const { db, sql, target, config, app, fetcher } = context;
  const nowMs = nowMsOf(context);
  const input = await readFormInput(request);
  if (!input) {
    return oauthError(400, 'invalid_request', 'body must be form encoded');
  }

  const auth = await authenticateClient(request, input, db, sql, target, config, fetcher, nowMs);
  if (auth.error) return auth.error;
  const { client } = auth;

  if (typeof input.token !== 'string' || input.token.length === 0) {
    return oauthError(400, 'invalid_request', 'token is required');
  }
  if (!GRANT_TOKEN_SHAPE.test(input.token)) {
    return oauthEmptyOk();
  }
  const revokedGrantId = await app.grant_revoke(input.token, client.id);
  if (config?.shortTokens != null) {
    if (typeof revokedGrantId === 'string' && revokedGrantId && sql?.['auth/proof_revoke_grant']) {
      await db.query(sql['auth/proof_revoke_grant'], [revokedGrantId], 'proof_revoke_grant');
    }
    if (sql?.['auth/proof_revoke_by_client_token']) {
      const tokHash = await proofHash(target, input.token);
      await db.query(
        sql['auth/proof_revoke_by_client_token'],
        [tokHash, client.id],
        'proof_revoke_by_client_token',
      );
    }
  }
  return oauthEmptyOk();
}

export async function handleOauth(request, url, context) {
  const { config, resources } = context;
  const pathname = url.pathname;
  const enabled = Boolean(config?.oauth?.enabled) && resources instanceof Map && resources.size > 0;
  const issuer = 'https://' + context.idpHost;

  if (pathname === '/.well-known/oauth-authorization-server') {
    if (!enabled) return jsonNotFound();
    if (request.method === 'OPTIONS') return corsOptions();
    if (request.method === 'GET') {
      return oauthJson(buildMetadata(issuer, config), 200, {
        'cache-control': 'public, max-age=300',
      });
    }
    return jsonNotFound();
  }

  if (pathname === '/oauth/register') {
    if (!enabled || !config?.oauth?.dcr) return jsonNotFound();
    if (request.method === 'OPTIONS') return corsOptions();
    if (request.method !== 'POST') return jsonNotFound();
    try {
      return await handleRegister(request, context);
    } catch (error) {
      if (error?.status === 503) {
        return oauthError(503, 'temporarily_unavailable', 'service is temporarily unavailable');
      }
      throw error;
    }
  }

  if (pathname === '/oauth/authorize') {
    if (!enabled) return jsonNotFound();
    if (request.method !== 'GET' && request.method !== 'POST') return jsonNotFound();
    // Browser-only endpoint: every 503 (DB or App) closes with the HTML refusal page, never JSON.
    try {
      return request.method === 'GET'
        ? await handleAuthorizeGet(request, url, context)
        : await handleAuthorizePost(request, context);
    } catch (error) {
      if (error?.status === 503) return unavailableHtml(config);
      throw error;
    }
  }

  if (pathname === '/oauth/token') {
    if (!enabled) return jsonNotFound();
    if (request.method === 'OPTIONS') return corsOptions();
    if (request.method !== 'POST') return jsonNotFound();
    try {
      return await handleToken(request, context);
    } catch (error) {
      if (error?.status === 503) {
        return oauthError(503, 'temporarily_unavailable', 'service is temporarily unavailable');
      }
      throw error;
    }
  }

  if (pathname === '/oauth/revoke') {
    if (!enabled) return jsonNotFound();
    if (request.method === 'OPTIONS') return corsOptions();
    if (request.method !== 'POST') return jsonNotFound();
    try {
      return await handleRevoke(request, context);
    } catch (error) {
      if (error?.status === 503) {
        return oauthError(503, 'temporarily_unavailable', 'service is temporarily unavailable');
      }
      throw error;
    }
  }

  return null;
}
