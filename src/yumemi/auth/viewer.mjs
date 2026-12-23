// yumemi yumemi/auth ── Viewer Token endpoints (GET /oauth/viewer, POST /oauth/viewer/token) (spec-05, F12b).
// Browser/server-only endpoints: NEVER emit CORS headers, and OPTIONS returns 404.
// Never import the IdentityClient module here (it must stay removable as one file).
// Note: src/**/*.mjs string literals must stay ASCII/English only (yumemi_019_english_check).

import { base64url, randomBase64url, sha256Bytes, sha256Hex } from './crypto.mjs';
import { signJwt } from './keys.mjs';
import { requireBrowserForOAuth } from './oauth.mjs';
import { renderErrorPage } from './ui.mjs';

const DNS_DOMAIN_RE =
  /^(?=.{3,200}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const VIEWER_HOST_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const STATE_RE = /^[A-Za-z0-9_-]{22,64}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

export function plausibleViewerHost(host) {
  return (
    typeof host === 'string' &&
    host.length >= 1 &&
    host.length <= 63 &&
    VIEWER_HOST_RE.test(host)
  );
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

function viewerJson(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function viewerError(status, error, description) {
  const body = description ? { error, error_description: description } : { error };
  return viewerJson(body, status);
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
    screen: status === 503 ? 'error' : 'viewer-refused',
  });
  return new Response(rendered.html, {
    status: rendered.status,
    headers: rendered.headers,
  });
}

function clip100(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
}

async function challengeOf(verifier) {
  return base64url(await sha256Bytes(verifier));
}

export function resolveViewerDomain(target, viewer) {
  const domain = target.vars(viewer.domainEnv);
  if (typeof domain !== 'string' || !DNS_DOMAIN_RE.test(domain.toLowerCase())) {
    return null;
  }
  return domain.toLowerCase();
}

function buildSignInRedirect(config, issuer, relativePath) {
  if (config?.isSharedHost) {
    return '/auth/sign-in?return=' + encodeURIComponent(relativePath);
  }
  return '/auth/sign-in?redirect_uri=' + encodeURIComponent(issuer + relativePath);
}

async function handleViewerGet(request, url, context, viewer) {
  const { db, sql, target, config, app } = context;
  const texts = config?.texts ?? {};
  const issuer = 'https://' + context.idpHost;

  const domain = resolveViewerDomain(target, viewer);
  if (!domain) {
    return htmlError(
      config,
      503,
      texts.error_unavailable_title ?? 'Unavailable',
      texts.error_unavailable ?? 'Service is temporarily unavailable.',
    );
  }

  const host = url.searchParams.get('host');
  const state = url.searchParams.get('state');
  const challenge = url.searchParams.get('challenge') ?? url.searchParams.get('code_challenge');
  const methodOk =
    !url.searchParams.has('code_challenge_method') ||
    url.searchParams.get('code_challenge_method') === 'S256';

  if (
    !plausibleViewerHost(host) ||
    typeof state !== 'string' ||
    !STATE_RE.test(state) ||
    typeof challenge !== 'string' ||
    !CHALLENGE_RE.test(challenge) ||
    !methodOk
  ) {
    return htmlError(
      config,
      400,
      texts.access_refused_title ?? 'Authorization refused',
      texts.viewer_bad_entry_message ?? 'Invalid viewer request.',
    );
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
    return see(buildSignInRedirect(config, issuer, '/oauth/viewer' + url.search));
  }

  const code = randomBase64url(32);
  const codeHash = await sha256Hex(code);
  await db.query(
    sql['auth/viewer_code_insert'],
    [codeHash, identity.party, host, challenge],
    'viewer_code_insert',
  );

  const back = new URL(`https://${host}.${domain}${viewer.callbackPath}`);
  back.searchParams.set('code', code);
  back.searchParams.set('state', state);
  return see(back.toString());
}

async function handleViewerToken(request, context, viewer) {
  const { db, sql, target, config } = context;
  const issuer = 'https://' + context.idpHost;

  const domain = resolveViewerDomain(target, viewer);
  if (!domain) {
    return viewerError(503, 'temporarily_unavailable');
  }

  let input;
  try {
    const formData = await request.formData();
    input = Object.fromEntries(formData.entries());
  } catch {
    return viewerError(400, 'invalid_request', 'body must be form encoded');
  }

  const code = input.code;
  if (typeof code !== 'string' || !code || code.length > 200) {
    return viewerError(400, 'invalid_request', 'code is required');
  }
  const host = input.host;
  if (!plausibleViewerHost(host)) {
    return viewerError(400, 'invalid_request', 'host is not valid');
  }
  const rawVerifier = input.verifier ?? input.code_verifier;
  const verifier = typeof rawVerifier === 'string' ? rawVerifier : '';

  const codeHash = await sha256Hex(code);
  const rows = await db.query(
    sql['auth/viewer_code_consume'],
    [codeHash],
    'viewer_code_consume',
  );
  const row = rows?.[0];
  if (
    !row ||
    row.reused === true ||
    !row.live ||
    row.disabled_at !== null ||
    row.revoke_pending_version !== null ||
    row.host !== host
  ) {
    return viewerError(400, 'invalid_grant', 'code is invalid');
  }
  if (!VERIFIER_RE.test(verifier) || (await challengeOf(verifier)) !== row.code_challenge) {
    return viewerError(400, 'invalid_grant', 'code is invalid');
  }

  const nowMs = nowMsOf(context);
  const iat = Math.floor(nowMs / 1000);
  const ttl = Number(viewer.ttlSeconds);
  const jti = crypto.randomUUID();
  const aud = `https://${row.host}.${domain}`;

  // Viewer JWT intentionally omits `client_id` and `act`.
  const payload = {
    iss: issuer,
    aud,
    sub: row.party,
    iat,
    nbf: iat,
    exp: iat + ttl,
    jti,
  };
  if ((config?.names?.login || config?.names?.name) && typeof row.display_name === 'string') {
    const clipped = clip100(row.display_name);
    if (clipped) payload.name = clipped;
  }

  const { jwt, kid } = await signJwt(
    db,
    sql,
    target,
    config,
    { typ: viewer.typ },
    payload,
    new Date(nowMs),
  );

  await db.query(
    sql['auth/mint_insert'],
    [jti, row.party, 'viewer', aud, kid],
    'mint_insert',
  );

  return viewerJson({
    token: jwt,
    expires_in: ttl,
    sub: row.party,
  });
}

export async function handleViewer(request, url, context) {
  const pathname = url.pathname;
  if (pathname !== '/oauth/viewer' && pathname !== '/oauth/viewer/token') {
    return null;
  }
  const viewer = context?.config?.shortTokens?.viewer;
  if (!viewer) return jsonNotFound();

  if (pathname === '/oauth/viewer') {
    if (request.method !== 'GET') return jsonNotFound();
    return handleViewerGet(request, url, context, viewer);
  }

  if (request.method !== 'POST') return jsonNotFound();
  try {
    return await handleViewerToken(request, context, viewer);
  } catch (error) {
    if (error?.status === 503) {
      return viewerError(503, 'temporarily_unavailable');
    }
    throw error;
  }
}
