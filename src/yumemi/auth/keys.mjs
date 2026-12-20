// yumemi yumemi/auth ── ES256 signing key rotation, AES-GCM sealing (AAD = kid),
// IEEE P1363 64-byte JWT signer, and public JWKS projection (spec-05, F12b).
// Note: WebCrypto ECDSA P-256 sign() already outputs raw 64-byte IEEE P1363 (r || s).
// Do NOT convert to ASN.1 DER.
// Note: src/**/*.mjs string literals must stay ASCII/English only (yumemi_019_english_check).

import { dbCacheKey } from '../server/db_isolation.mjs';
import { resolveIdpHost } from './config.mjs';
import { base64url, decodeBase64Any } from './crypto.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

const KEY_CACHE_TTL_MS = 60000;
const PROMOTE_AFTER_MS = 30 * 86400 * 1000;
const NEXT_MIN_AGE_MS = 86400 * 1000;
const MAX_LIVE_KEY_CACHE_ENTRIES = 32;

const liveKeyCache = new Map(); // cacheKey -> { atMs, rows }
const ownerIds = new WeakMap(); // object | function -> integer id
let nextOwnerId = 1;
const importedPrivateKeyCache = new Map();

function resolveCacheKey(db, target, config) {
  const owner =
    db && (typeof db === 'object' || typeof db === 'function')
      ? (db[dbCacheKey] ?? db)
      : db;
  let ownerPart;
  if (typeof owner === 'string' && owner) {
    ownerPart = `url:${owner}`;
  } else if (owner && (typeof owner === 'object' || typeof owner === 'function')) {
    let id = ownerIds.get(owner);
    if (!id) {
      id = nextOwnerId;
      nextOwnerId += 1;
      ownerIds.set(owner, id);
    }
    ownerPart = `ref:${id}`;
  } else {
    ownerPart = 'unknown';
  }
  const hostPart = target ? resolveIdpHost(target, config).toLowerCase() : '';
  const kekPart = String(config?.shortTokens?.kek ?? 'KEK_IDP');
  return `${ownerPart}\0${hostPart}\0${kekPart}`;
}

function setLiveKeyCache(cacheKey, atMs, rows) {
  if (liveKeyCache.size >= MAX_LIVE_KEY_CACHE_ENTRIES && !liveKeyCache.has(cacheKey)) {
    const oldestKey = liveKeyCache.keys().next().value;
    if (oldestKey !== undefined) liveKeyCache.delete(oldestKey);
  }
  liveKeyCache.set(cacheKey, { atMs, rows });
}

export function clearKeyCache() {
  liveKeyCache.clear();
  importedPrivateKeyCache.clear();
}

function logConfigInvalid(reason, extra = {}) {
  try {
    console.error(JSON.stringify({ yumemi: 'auth.config_invalid', reason, ...extra }));
  } catch {}
}

function unavailable(reason) {
  return Object.assign(new Error('unavailable'), {
    status: 503,
    code: 'unavailable',
    reason,
  });
}

function toDate(at) {
  if (at instanceof Date) return at;
  if (typeof at === 'number') return new Date(at);
  if (typeof at === 'string') return new Date(Date.parse(at));
  return new Date();
}

function parsePublicJwk(raw) {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!obj || typeof obj !== 'object') return null;
  // Project only public fields; never expose private parameter `d`.
  return {
    kty: obj.kty,
    crv: obj.crv,
    x: obj.x,
    y: obj.y,
    kid: obj.kid,
    alg: obj.alg,
    use: obj.use,
  };
}

export async function loadSigningKek(target, config) {
  const kekName = config?.shortTokens?.kek;
  if (typeof kekName !== 'string' || !kekName) {
    logConfigInvalid('invalid_short_tokens_kek');
    throw unavailable('invalid_short_tokens_kek');
  }
  let rawText;
  try {
    rawText = await target.secret(kekName);
  } catch {
    logConfigInvalid('invalid_short_tokens_kek');
    throw unavailable('invalid_short_tokens_kek');
  }
  let rawBytes = null;
  if (typeof rawText === 'string' && rawText.trim().length > 0) {
    try {
      rawBytes = decodeBase64Any(rawText);
    } catch {
      rawBytes = null;
    }
  }
  if (!rawBytes || rawBytes.length !== 32) {
    logConfigInvalid('invalid_short_tokens_kek');
    throw unavailable('invalid_short_tokens_kek');
  }
  return crypto.subtle.importKey('raw', rawBytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function generateSealedKey(target, config) {
  const kekKey = await loadSigningKek(target, config);
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const priv = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const kid = crypto.randomUUID();
  const publicJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: priv.x,
    y: priv.y,
    kid,
    alg: 'ES256',
    use: 'sig',
  };
  const privateJwk = {
    kty: priv.kty,
    crv: priv.crv,
    x: priv.x,
    y: priv.y,
    d: priv.d,
  };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(kid) },
    kekKey,
    encoder.encode(JSON.stringify(privateJwk)),
  );
  const sealed = base64url(iv) + '.' + base64url(new Uint8Array(cipher));
  return { kid, publicJwk, sealed };
}

async function unsealPrivateKey(target, config, row) {
  const kekKey = await loadSigningKek(target, config);
  const cacheKey = `${config.shortTokens.kek}:${row.kid}:${row.sealed}`;
  const cached = importedPrivateKeyCache.get(cacheKey);
  if (cached) return cached;

  const dot = typeof row.sealed === 'string' ? row.sealed.indexOf('.') : -1;
  if (dot <= 0) {
    throw unavailable('malformed_signing_key');
  }
  const iv = decodeBase64Any(row.sealed.slice(0, dot));
  const cipher = decodeBase64Any(row.sealed.slice(dot + 1));
  if (iv.length !== 12) {
    throw unavailable('malformed_signing_key');
  }
  let plain;
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: encoder.encode(row.kid) },
      kekKey,
      cipher,
    );
  } catch {
    throw unavailable('signing_key_decrypt_failed');
  }
  const jwk = JSON.parse(decoder.decode(plain));
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  if (importedPrivateKeyCache.size > 32) importedPrivateKeyCache.clear();
  importedPrivateKeyCache.set(cacheKey, key);
  return key;
}

async function loadLiveRows(db, sql) {
  const rows = await db.query(sql['auth/signing_keys_live'], [], 'signing_keys_live');
  return Array.isArray(rows) ? rows : [];
}

export async function ensureSigningKeys(db, sql, target, config, at = new Date()) {
  const atDate = toDate(at);
  const atMs = atDate.getTime();
  const atIso = atDate.toISOString();

  const cacheKey = resolveCacheKey(db, target, config);
  const hit = liveKeyCache.get(cacheKey);
  if (hit && atMs >= hit.atMs && atMs - hit.atMs < KEY_CACHE_TTL_MS) {
    return hit.rows;
  }

  let rows = await loadLiveRows(db, sql);
  if (!rows.some((r) => r.state === 'current')) {
    const generated = await generateSealedKey(target, config);
    await db.query(
      sql['auth/signing_key_insert_current'],
      [generated.kid, JSON.stringify(generated.publicJwk), generated.sealed, atIso],
      'signing_key_insert_current',
    );
    rows = await loadLiveRows(db, sql);
  }
  if (!rows.some((r) => r.state === 'next' || r.state === 'previous')) {
    const generated = await generateSealedKey(target, config);
    await db.query(
      sql['auth/signing_key_insert_next_if_absent'],
      [generated.kid, JSON.stringify(generated.publicJwk), generated.sealed, atIso],
      'signing_key_insert_next_if_absent',
    );
    rows = await loadLiveRows(db, sql);
  }

  setLiveKeyCache(cacheKey, atMs, rows);
  return rows;
}

export async function rotateSigningKeys(db, sql, target, config, at = new Date()) {
  const atDate = toDate(at);
  const atMs = atDate.getTime();
  const atIso = atDate.toISOString();
  const cacheKey = resolveCacheKey(db, target, config);

  // 1. Retire `previous` once `current` has been promoted for >= 15 minutes.
  await db.query(
    sql['auth/signing_key_retire_previous'],
    [atIso],
    'signing_key_retire_previous',
  );

  // 2. Clear cache entry and reload live keys; auto-create if `current` is absent.
  liveKeyCache.delete(cacheKey);
  let rows = await loadLiveRows(db, sql);
  const current = rows.find((r) => r.state === 'current');
  if (!current) {
    await ensureSigningKeys(db, sql, target, config, atDate);
    return 'created';
  }

  const next = rows.find((r) => r.state === 'next');
  const previous = rows.find((r) => r.state === 'previous');

  // 3. Promote `next` -> `current` and demote `current` -> `previous` after 30 days
  // (provided `next` has been published in JWKS for at least 24 hours).
  if (current && next && !previous) {
    const promotedMs = Date.parse(current.promoted_at ?? current.created_at);
    const nextCreatedMs = Date.parse(next.created_at);
    if (
      Number.isFinite(promotedMs) &&
      Number.isFinite(nextCreatedMs) &&
      atMs >= promotedMs + PROMOTE_AFTER_MS &&
      atMs >= nextCreatedMs + NEXT_MIN_AGE_MS
    ) {
      if (typeof db.transaction === 'function') {
        // Operation shape `{ sql, params, key }` is the driver contract (server/driver.mjs, server/postgres.mjs).
        await db.transaction([
          {
            sql: sql['auth/signing_key_demote_current'],
            params: [current.kid],
            key: 'signing_key_demote_current',
          },
          {
            sql: sql['auth/signing_key_promote_next'],
            params: [next.kid, atIso],
            key: 'signing_key_promote_next',
          },
        ]);
      } else {
        await db.query(
          sql['auth/signing_key_demote_current'],
          [current.kid],
          'signing_key_demote_current',
        );
        await db.query(
          sql['auth/signing_key_promote_next'],
          [next.kid, atIso],
          'signing_key_promote_next',
        );
      }
      liveKeyCache.delete(cacheKey);
      return 'promoted';
    }
  }

  // 4. Refill `next` once `previous` has been retired and no `next` exists.
  rows = await loadLiveRows(db, sql);
  if (!rows.some((r) => r.state === 'next' || r.state === 'previous')) {
    const generated = await generateSealedKey(target, config);
    await db.query(
      sql['auth/signing_key_insert_next_if_absent'],
      [generated.kid, JSON.stringify(generated.publicJwk), generated.sealed, atIso],
      'signing_key_insert_next_if_absent',
    );
    liveKeyCache.delete(cacheKey);
    return 'next';
  }

  return 'kept';
}

export async function signJwt(db, sql, target, config, header, payload, at = new Date()) {
  const rows = await ensureSigningKeys(db, sql, target, config, at);
  const current = rows.find((r) => r.state === 'current');
  if (!current) {
    throw unavailable('missing_current_signing_key');
  }
  const key = await unsealPrivateKey(target, config, current);
  const jwtHeader = {
    alg: 'ES256',
    typ: header.typ,
    kid: current.kid,
  };
  const signingInput =
    base64url(encoder.encode(JSON.stringify(jwtHeader))) +
    '.' +
    base64url(encoder.encode(JSON.stringify(payload)));
  // WebCrypto ECDSA P-256 outputs IEEE P1363 raw 64-byte (r || s).
  const sigBytes = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      encoder.encode(signingInput),
    ),
  );
  if (sigBytes.length !== 64) {
    throw new Error('unexpected ECDSA signature length');
  }
  return {
    jwt: signingInput + '.' + base64url(sigBytes),
    kid: current.kid,
  };
}

export async function livePublicJwks(db, sql, target, config, at = new Date()) {
  const rows = await ensureSigningKeys(db, sql, target, config, at);
  return {
    keys: rows.map((r) => parsePublicJwk(r.public_jwk)).filter(Boolean),
  };
}
