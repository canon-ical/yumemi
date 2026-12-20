// yumemi yumemi/auth ── Isolated IdentityClient endpoints (GET <path>, POST <path>/token) (spec-05, F12b).
// Complete 1-file isolation: oauth.mjs, exchange.mjs, viewer.mjs, upstream.mjs, password_flow.mjs
// must NEVER import this module.
// Browser/server-only endpoints: NEVER emit CORS headers, and OPTIONS returns 404.
// Note: src/**/*.mjs string literals must stay ASCII/English only (yumemi_019_english_check).

import {
  base64url,
  decryptEmail,
  randomBase64url,
  sha256Bytes,
  sha256Hex,
  timingSafeEqualBytes,
} from './crypto.mjs';
import { isCanonicalRedirectUri, requireBrowserForOAuth } from './oauth.mjs';
import { renderErrorPage } from './ui.mjs';

const STATE_RE = /^[A-Za-z0-9_-]{22,128}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

function jsonNotFound() {
  return Response.json(
    { code: 'not_found' },
    { status: 404, headers: { 'cache-control': 'no-store' } },
  );
}

function accessJson(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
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

function htmlError(config, status, title, message) {
  const rendered = renderErrorPage({
    config,
    status,
    title,
    message,
    screen: status === 503 ? 'error' : 'identity-refused',
  });
  return new Response(rendered.html, {
    status: rendered.status,
    headers: rendered.headers,
  });
}

async function challengeOf(verifier) {
  return base64url(await sha256Bytes(verifier));
}

async function sameSecretSha256(given, expected) {
  const [a, b] = await Promise.all([sha256Bytes(given), sha256Bytes(expected)]);
  return timingSafeEqualBytes(a, b);
}

function buildSignInRedirect(config, issuer, relativePath) {
  if (config?.isSharedHost) {
    return '/auth/sign-in?return=' + encodeURIComponent(relativePath);
  }
  return '/auth/sign-in?redirect_uri=' + encodeURIComponent(issuer + relativePath);
}

function pickVerifiedEmailEntry(verifiedEmails, provider) {
  const list = Array.isArray(verifiedEmails)
    ? verifiedEmails
    : typeof verifiedEmails === 'string'
      ? JSON.parse(verifiedEmails)
      : [];
  if (!Array.isArray(list) || list.length === 0) return null;

  const usable = (item) =>
    item &&
    typeof item.ciphertext === 'string' &&
    item.ciphertext.length > 0 &&
    typeof item.nonce === 'string' &&
    item.nonce.length > 0;

  if (provider === 'google' || provider === 'github') {
    const exact = list.find(
      (item) => item?.source === 'identity' && item?.provider === provider && usable(item),
    );
    if (exact) return exact;
  }
  const primary = list.find((item) => item?.source === 'email' && usable(item));
  if (primary) return primary;

  const anyIdentity = list.find((item) => item?.source === 'identity' && usable(item));
  if (anyIdentity) return anyIdentity;

  return null;
}

async function handleAuthorizeGet(request, url, context, decl) {
  const { db, sql, target, config, app } = context;
  const texts = config?.texts ?? {};
  const issuer = 'https://' + context.idpHost;

  const refuse = () =>
    htmlError(
      config,
      400,
      texts.access_refused_title ?? 'Authorization refused',
      texts.access_bad_entry_message ?? 'Invalid access request.',
    );

  const expectedId = target.vars(decl.clientIdEnv);
  const expectedRedirect = target.vars(decl.redirectUriEnv);
  if (
    typeof expectedId !== 'string' ||
    !expectedId ||
    typeof expectedRedirect !== 'string' ||
    !expectedRedirect ||
    !isCanonicalRedirectUri(expectedRedirect)
  ) {
    return refuse();
  }

  const clientId = url.searchParams.get('client_id');
  const redirectUri = url.searchParams.get('redirect_uri');
  const method = url.searchParams.get('code_challenge_method');
  const state = url.searchParams.get('state');
  const challenge = url.searchParams.get('code_challenge');

  if (
    clientId !== expectedId ||
    redirectUri !== expectedRedirect ||
    method !== 'S256' ||
    typeof state !== 'string' ||
    !STATE_RE.test(state) ||
    typeof challenge !== 'string' ||
    !CHALLENGE_RE.test(challenge)
  ) {
    return refuse();
  }

  let identity;
  try {
    identity = await requireBrowserForOAuth(request, db, sql, app, target);
  } catch (error) {
    if (error?.status === 503) {
      return htmlError(
        config,
        503,
        texts.error_unavailable_title ?? 'Unavailable',
        texts.error_unavailable ?? 'Service is temporarily unavailable.',
      );
    }
    throw error;
  }
  if (!identity) {
    return see(buildSignInRedirect(config, issuer, decl.path + url.search));
  }

  const code = randomBase64url(32);
  const codeHash = await sha256Hex(code);
  await db.query(
    sql['auth/access_code_insert'],
    [codeHash, decl.path, identity.party, challenge],
    'access_code_insert',
  );

  const back = new URL(expectedRedirect);
  back.searchParams.set('code', code);
  back.searchParams.set('state', state);
  return see(back.toString());
}

async function handleTokenPost(request, context, decl) {
  const { db, sql, target } = context;

  const expectedId = target.vars(decl.clientIdEnv);
  const expectedRedirect = target.vars(decl.redirectUriEnv);
  if (
    typeof expectedId !== 'string' ||
    !expectedId ||
    typeof expectedRedirect !== 'string' ||
    !expectedRedirect ||
    !isCanonicalRedirectUri(expectedRedirect)
  ) {
    return accessJson({ error: 'invalid_client' }, 401);
  }

  const input = Object.fromEntries(
    await request.formData().catch(() => []),
  );
  const str = (name) => (typeof input[name] === 'string' ? input[name] : '');

  if (str('client_id') !== expectedId) {
    return accessJson({ error: 'invalid_client' }, 401);
  }

  let expectedSecret;
  try {
    expectedSecret = await target.secret(decl.clientSecretEnv);
  } catch {
    expectedSecret = null;
  }
  if (typeof expectedSecret !== 'string' || !expectedSecret) {
    try {
      console.error(
        JSON.stringify({
          yumemi: 'auth.identity_client',
          reason: 'secret_missing',
          secret: decl.clientSecretEnv,
        }),
      );
    } catch {}
    return accessJson({ error: 'temporarily_unavailable' }, 503);
  }

  const givenSecret = str('client_secret');
  if (!givenSecret || !(await sameSecretSha256(givenSecret, expectedSecret))) {
    return accessJson({ error: 'invalid_client' }, 401);
  }
  if (str('grant_type') !== 'authorization_code') {
    return accessJson({ error: 'unsupported_grant_type' }, 400);
  }
  if (str('redirect_uri') !== expectedRedirect) {
    return accessJson({ error: 'invalid_grant' }, 400);
  }

  const code = str('code');
  const verifier = str('code_verifier');
  if (!code || code.length > 200) {
    return accessJson({ error: 'invalid_request' }, 400);
  }

  const codeHash = await sha256Hex(code);
  const rows = await db.query(
    sql['auth/access_code_consume'],
    [codeHash, decl.path],
    'access_code_consume',
  );
  const row = rows?.[0];
  if (
    !row ||
    row.reused === true ||
    !row.live ||
    row.disabled_at !== null ||
    row.revoke_pending_version !== null
  ) {
    return accessJson({ error: 'invalid_grant' }, 400);
  }
  if (!VERIFIER_RE.test(verifier) || (await challengeOf(verifier)) !== row.code_challenge) {
    return accessJson({ error: 'invalid_grant' }, 400);
  }

  const provider =
    typeof row.provider === 'string' && row.provider ? row.provider : 'password';
  const entry = pickVerifiedEmailEntry(row.verified_emails, provider);
  if (entry) {
    const mail = (await decryptEmail(entry.ciphertext, entry.nonce, target, entry.hmac ?? null))
      .trim()
      .toLowerCase();
    if (mail) {
      return accessJson({
        sub: row.party,
        provider,
        email: mail,
        email_verified: true,
      });
    }
  }

  return accessJson({
    sub: row.party,
    provider,
    email: null,
    email_verified: false,
  });
}

export function matchIdentityClient(pathname, identityClients) {
  if (!Array.isArray(identityClients)) return null;
  for (const decl of identityClients) {
    if (!decl || typeof decl.path !== 'string') continue;
    if (pathname === decl.path) return { decl, kind: 'authorize' };
    if (pathname === decl.path + '/token') return { decl, kind: 'token' };
  }
  return null;
}

export async function handleIdentityClient(request, url, context) {
  const matched = matchIdentityClient(url.pathname, context?.config?.identityClients);
  if (!matched) return null;

  if (matched.kind === 'authorize') {
    if (request.method !== 'GET') return jsonNotFound();
    return handleAuthorizeGet(request, url, context, matched.decl);
  }

  if (request.method !== 'POST') return jsonNotFound();
  return handleTokenPost(request, context, matched.decl);
}
