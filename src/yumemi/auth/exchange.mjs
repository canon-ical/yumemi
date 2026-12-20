// yumemi yumemi/auth ── JWKS endpoint, RFC 8693 Token Exchange, and ProofRevoke (spec-05, F12b).
// Important (F9 gate 2 P1-4): systemToken / systemProofRevoke MUST throw Error with
// { status, code, field? } on business refusal (4xx) or unavailability (503) — never return { error, status }.
// Never import the IdentityClient module here (it must stay removable as one file).
// Note: src/**/*.mjs string literals must stay ASCII/English only (yumemi_019_english_check).

import { resolveIdpHost } from './config.mjs';
import { decryptEmail, proofHash } from './crypto.mjs';
import { livePublicJwks, signJwt } from './keys.mjs';
import { OAUTH_CORS_HEADERS } from './oauth.mjs';

const DNS_DOMAIN_RE =
  /^(?=.{3,200}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const ACCESS_TOKEN_SHAPE = /^yma_[A-Za-z0-9_-]{43}$/;
const APP_SESSION_SHAPE = /^[0-9a-f]{32}$/;
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TOKEN_TYPE_ACCESS = 'urn:ietf:params:oauth:token-type:access_token';
const TOKEN_TYPE_APP_SESSION = 'urn:yumemi:params:oauth:token-type:app-session';
const TOKEN_TYPE_JWT = 'urn:ietf:params:oauth:token-type:jwt';

function fail(status, code, extra = {}) {
  return Object.assign(new Error(code), { status, code, ...extra });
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

function nowMsOf(context) {
  return typeof context?.now === 'function' ? context.now() : Date.now();
}

function clip100(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
}

function validateAudience(resource, exchange, target) {
  if (typeof resource !== 'string' || resource.length === 0 || resource.length > 500) {
    throw fail(400, 'invalid_target');
  }
  const aud = exchange.audience;
  if (aud?.kind === 'https_subdomain') {
    const domain = target.vars(aud.domainEnv);
    if (typeof domain !== 'string' || !DNS_DOMAIN_RE.test(domain.toLowerCase())) {
      throw fail(503, 'unavailable', { reason: 'invalid_audience_domain' });
    }
    const labelRe =
      aud.label?.kind === 'lower_alnum'
        ? `[a-z0-9]{${aud.label.length}}`
        : '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
    const escapedDomain = domain.toLowerCase().replaceAll('.', '\\.');
    if (!new RegExp(`^https://${labelRe}\\.${escapedDomain}$`).test(resource)) {
      throw fail(400, 'invalid_target');
    }
    return;
  }
  if (aud?.kind === 'https_host') {
    const host = target.vars(aud.hostEnv);
    if (typeof host !== 'string' || !host || /[:/\s]/.test(host)) {
      throw fail(503, 'unavailable', { reason: 'invalid_audience_host' });
    }
    if (resource !== `https://${host.toLowerCase()}`) {
      throw fail(400, 'invalid_target');
    }
    return;
  }
  throw fail(503, 'unavailable', { reason: 'unknown_audience_pattern' });
}

export async function handleJwks(request, url, context) {
  if (url.pathname !== '/.well-known/jwks.json') return null;
  const { db, sql, target, config } = context;
  if (config?.shortTokens == null) return jsonNotFound();
  if (request.method === 'OPTIONS') return corsOptions();
  if (request.method !== 'GET') return jsonNotFound();

  try {
    const body = await livePublicJwks(db, sql, target, config, new Date(nowMsOf(context)));
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
        ...OAUTH_CORS_HEADERS,
      },
    });
  } catch (error) {
    if (error?.status === 503) {
      return new Response(
        JSON.stringify({ error: 'temporarily_unavailable' }),
        {
          status: 503,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            ...OAUTH_CORS_HEADERS,
          },
        },
      );
    }
    throw error;
  }
}

export async function systemToken(db, sql, target, config, args = [], opts = {}) {
  const input = Array.isArray(args) ? args[0] : args;
  const ex = config?.shortTokens?.exchange;
  if (!ex) {
    throw fail(404, 'not_found');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw fail(400, 'invalid_request');
  }

  const resource = input.resource;
  validateAudience(resource, ex, target);

  const subjectToken = input.subject_token;
  const subjectTokenType = input.subject_token_type;

  let rows;
  if (subjectTokenType === TOKEN_TYPE_ACCESS) {
    if (typeof subjectToken !== 'string' || !ACCESS_TOKEN_SHAPE.test(subjectToken)) {
      throw fail(400, 'invalid_grant');
    }
    const pHash = await proofHash(target, subjectToken);
    rows = await db.query(
      sql['auth/exchange_lookup_proof'],
      [pHash],
      'exchange_lookup_proof',
    );
  } else if (subjectTokenType === TOKEN_TYPE_APP_SESSION) {
    if (typeof subjectToken !== 'string' || !APP_SESSION_SHAPE.test(subjectToken)) {
      throw fail(400, 'invalid_grant');
    }
    const sHash = await proofHash(target, 'app-session:' + subjectToken);
    const sessionEntries = Array.isArray(config?.sessionEntries) ? config.sessionEntries : [];
    const clientName =
      typeof input.entry === 'string' && sessionEntries.includes(input.entry)
        ? input.entry
        : (sessionEntries[0] ?? 'session');
    rows = await db.query(
      sql['auth/exchange_lookup_session'],
      [sHash, clientName],
      'exchange_lookup_session',
    );
  } else {
    throw fail(400, 'invalid_request');
  }

  const row = rows?.[0];
  if (!row) {
    throw fail(400, 'invalid_grant');
  }

  const extraClaims = {};
  const names = config?.names ?? {};
  if (names.login || names.name || names.email) {
    const claimRows = await db.query(
      sql['auth/party_claims_for_jwt'],
      [row.party],
      'party_claims_for_jwt',
    );
    const claimRow = claimRows?.[0];
    if (claimRow) {
      if (names.login && typeof claimRow.github_login === 'string' && claimRow.github_login) {
        extraClaims.login = claimRow.github_login;
      }
      if (names.name && typeof claimRow.display_name === 'string' && claimRow.display_name) {
        const clipped = clip100(claimRow.display_name);
        if (clipped) extraClaims.name = clipped;
      }
      if (names.email && claimRow.verified_email) {
        const ve =
          typeof claimRow.verified_email === 'string'
            ? JSON.parse(claimRow.verified_email)
            : claimRow.verified_email;
        if (ve?.ciphertext && ve?.nonce) {
          const decrypted = await decryptEmail(ve.ciphertext, ve.nonce, target, ve.hmac ?? null);
          const normalized = decrypted.trim().toLowerCase();
          if (normalized) {
            extraClaims.email = normalized;
            extraClaims.email_verified = true;
          }
        }
      }
    }
  }

  const nowMs = typeof opts.now === 'function' ? opts.now() : Date.now();
  const idpHost = resolveIdpHost(target, config);
  const iat = Math.floor(nowMs / 1000);
  const ttl = Number(ex.ttlSeconds);
  const jti = crypto.randomUUID();
  const payload = {
    iss: `https://${idpHost}`,
    sub: row.party,
    aud: resource,
    iat,
    nbf: iat,
    exp: iat + ttl,
    jti,
    client_id: row.client,
    act: { sub: ex.actor },
    ...extraClaims,
  };

  const { jwt, kid } = await signJwt(
    db,
    sql,
    target,
    config,
    { typ: ex.typ },
    payload,
    new Date(nowMs),
  );

  await db.query(
    sql['auth/mint_insert'],
    [jti, row.party, row.client, resource, kid],
    'mint_insert',
  );

  return {
    access_token: jwt,
    issued_token_type: TOKEN_TYPE_JWT,
    token_type: 'N_A',
    expires_in: ttl,
  };
}

export async function systemProofRevoke(db, sql, _app, args = []) {
  const grantId = Array.isArray(args) ? args[0] : args;
  if (typeof grantId !== 'string' || !UUID_SHAPE.test(grantId)) {
    throw fail(400, 'invalid_argument', { field: 'grant' });
  }
  if (!sql?.['auth/proof_revoke_grant']) {
    return { revoked: 0 };
  }
  const rows = await db.query(
    sql['auth/proof_revoke_grant'],
    [grantId],
    'proof_revoke_grant',
  );
  return { revoked: Array.isArray(rows) ? rows.length : 0 };
}
