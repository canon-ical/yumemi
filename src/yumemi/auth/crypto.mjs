// src/yumemi/auth/crypto.mjs
// IdP 暗号基盤: 秘密鍵検証・定時間比較・SHA-256・全 12 ドメイン分離 HMAC・AES-256-GCM 封印/復号
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export const SECRET_MIN_LENGTH = 32;

const unavailable = (reason) =>
  Object.assign(new Error('unavailable'), { status: 503, code: 'unavailable', reason });

export const hex = (bytes) =>
  Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

export function unhex(value) {
  if (typeof value !== 'string' || value.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(value)) {
    throw new Error('invalid hex string');
  }
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function base64NoPad(bytes) {
  let binary = '';
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < view.length; i += 1) binary += String.fromCharCode(view[i]);
  return btoa(binary).replace(/=+$/, '');
}

export const base64url = (bytes) =>
  base64NoPad(bytes).replace(/\+/g, '-').replace(/\//g, '_');

export function decodeBase64Any(text) {
  if (typeof text !== 'string' || !text) throw new Error('empty base64');
  const normalized = text.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 === 1) {
    throw new Error('malformed base64');
  }
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export const randomBytes = (byteLength) =>
  crypto.getRandomValues(new Uint8Array(byteLength));

export const randomHex = (byteLength) =>
  hex(randomBytes(byteLength));

export const randomBase64url = (byteLength) =>
  base64url(randomBytes(byteLength));

export const randomToken = (byteLength = 32) =>
  randomBase64url(byteLength);

export function timingSafeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  let diff = a.length ^ b.length;
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function timingSafeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return timingSafeEqualBytes(encoder.encode(a), encoder.encode(b));
}

export function timingSafeEqualHex(a, b) {
  if (
    typeof a !== 'string' ||
    typeof b !== 'string' ||
    a.length % 2 !== 0 ||
    b.length % 2 !== 0 ||
    !/^[0-9a-f]*$/i.test(a) ||
    !/^[0-9a-f]*$/i.test(b)
  ) {
    return false;
  }
  return timingSafeEqualBytes(unhex(a), unhex(b));
}

export async function sha256Bytes(value) {
  const data = typeof value === 'string' ? encoder.encode(value) : value;
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

export const sha256Hex = async (value) => hex(await sha256Bytes(value));

export async function readSecretMin32(target, name) {
  let value;
  try {
    value = await target.secret(name);
  } catch {
    throw unavailable(`secret_unreadable:${name}`);
  }
  if (typeof value !== 'string' || value.length < SECRET_MIN_LENGTH) {
    throw unavailable(`secret_invalid:${name}`);
  }
  return value;
}

const hmacKeyCache = new Map();
const aesKeyCache = new Map();

async function importHmacKey(rawSecret) {
  let key = hmacKeyCache.get(rawSecret);
  if (!key) {
    if (hmacKeyCache.size > 64) hmacKeyCache.clear();
    key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(rawSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    hmacKeyCache.set(rawSecret, key);
  }
  return key;
}

async function importAesKey(target, name) {
  let raw;
  try {
    raw = await target.secret(name);
  } catch {
    throw unavailable(`kek_unreadable:${name}`);
  }
  if (typeof raw !== 'string' || !raw) throw unavailable(`kek_missing:${name}`);
  let key = aesKeyCache.get(raw);
  if (!key) {
    let bytes;
    try {
      bytes = decodeBase64Any(raw);
    } catch {
      throw unavailable(`kek_malformed:${name}`);
    }
    if (bytes.length !== 32) throw unavailable(`kek_length:${name}`);
    if (aesKeyCache.size > 32) aesKeyCache.clear();
    key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
    aesKeyCache.set(raw, key);
  }
  return key;
}

export async function hmacBytesWithSecret(rawSecret, message) {
  const key = await importHmacKey(rawSecret);
  const data = typeof message === 'string' ? encoder.encode(message) : message;
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}

// ── ドメイン分離 HMAC 公開関数群(spec-03 / spec-04 / spec-05 共通正典) ──

export async function pepperHmacBytes(target, password) {
  const secret = await readSecretMin32(target, 'PEPPER');
  return hmacBytesWithSecret(secret, password);
}

export async function ticketCodeHmac(target, ticketHash, code) {
  const secret = await readSecretMin32(target, 'PEPPER');
  return hex(await hmacBytesWithSecret(secret, `verify-code:${ticketHash}:${code}`));
}

export async function checkCodeHmac(target, ticketHash, context, sessionInfo) {
  const secret = await readSecretMin32(target, 'PEPPER');
  return hex(
    await hmacBytesWithSecret(secret, `verify-code:${ticketHash}:check:${context}:${sessionInfo}`),
  );
}

export async function emailHmac(target, normalizedEmail) {
  const secret = await readSecretMin32(target, 'EMAIL_HMAC');
  return hex(await hmacBytesWithSecret(secret, normalizedEmail));
}

export async function mailStopMac(target, partyId) {
  const secret = await readSecretMin32(target, 'EMAIL_HMAC');
  return base64url(await hmacBytesWithSecret(secret, `mail-stop:${partyId}`));
}

export async function emailHitHmac(target, normalizedEmail) {
  const secret = await readSecretMin32(target, 'EMAIL_HMAC');
  return hex(await hmacBytesWithSecret(secret, `mail-guard:${normalizedEmail}`));
}

export async function phoneHmac(target, normalizedE164) {
  const secret = await readSecretMin32(target, 'PHONE_HMAC');
  return hex(await hmacBytesWithSecret(secret, normalizedE164));
}

export async function phoneHitHmac(target, normalizedE164) {
  const secret = await readSecretMin32(target, 'PHONE_HMAC');
  return hex(await hmacBytesWithSecret(secret, `phone-guard:${normalizedE164}`));
}

export async function proofHash(target, value) {
  const secret = await readSecretMin32(target, 'PROOF_HMAC');
  return hex(await hmacBytesWithSecret(secret, value));
}

export const browserHmac = (target, rawCookieToken) =>
  proofHash(target, rawCookieToken);

export const appSessionHmac = (target, appSessionId) =>
  proofHash(target, `app-session:${appSessionId}`);

export const proofHmac = (target, oauthToken) =>
  proofHash(target, oauthToken);

export const staticSecretHmac = (target, clientSecret) =>
  proofHash(target, `static-secret:${clientSecret}`);

// ── AES-GCM メール暗号化/復号および汎用 AAD 封印 ──

const EMAIL_AAD = encoder.encode('email');

export async function encryptEmail(normalizedEmail, target) {
  const key = await importAesKey(target, 'KEK_IDP');
  const nonce = randomBytes(12);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: EMAIL_AAD },
      key,
      encoder.encode(normalizedEmail),
    ),
  );
  return { ciphertextHex: hex(encrypted), nonceHex: hex(nonce) };
}

export async function decryptEmail(ciphertextHex, nonceHex, target, expectedEmailHmac = null) {
  const key = await importAesKey(target, 'KEK_IDP');
  const iv = unhex(nonceHex);
  const ct = unhex(ciphertextHex);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: EMAIL_AAD },
      key,
      ct,
    );
    return decoder.decode(plain);
  } catch (err) {
    if (
      typeof expectedEmailHmac === 'string' &&
      /^[0-9a-f]{64}$/.test(expectedEmailHmac.toLowerCase())
    ) {
      const expected = expectedEmailHmac.toLowerCase();
      let plain;
      try {
        const legacyPlain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv },
          key,
          ct,
        );
        plain = decoder.decode(legacyPlain);
      } catch {
        throw err;
      }
      const got = await emailHmac(target, plain);
      if (timingSafeEqualHex(got, expected)) {
        return plain;
      }
    }
    throw err;
  }
}

export async function sealReplayHex(target, ticketHash, valueObj) {
  const key = await importAesKey(target, 'KEK_IDP');
  const nonce = randomBytes(12);
  const aad = encoder.encode(`phone-replay:${ticketHash}`);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: aad },
      key,
      encoder.encode(JSON.stringify(valueObj)),
    ),
  );
  return hex(nonce) + hex(encrypted);
}

export async function openReplayHex(target, ticketHash, sealedHex) {
  if (typeof sealedHex !== 'string' || sealedHex.length <= 24) return null;
  try {
    const key = await importAesKey(target, 'KEK_IDP');
    const aad = encoder.encode(`phone-replay:${ticketHash}`);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unhex(sealedHex.slice(0, 24)), additionalData: aad },
      key,
      unhex(sealedHex.slice(24)),
    );
    return JSON.parse(decoder.decode(plain));
  } catch {
    return null;
  }
}

export async function sealText(target, kekEnvName, aadText, plainText) {
  const key = await importAesKey(target, kekEnvName);
  const nonce = randomBytes(12);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(aadText) },
      key,
      encoder.encode(plainText),
    ),
  );
  return `${base64url(nonce)}.${base64url(encrypted)}`;
}

export async function openText(target, kekEnvName, aadText, sealed) {
  if (typeof sealed !== 'string') throw new Error('sealed value must be a string');
  const dot = sealed.indexOf('.');
  if (dot <= 0) throw new Error('malformed sealed token');
  const nonce = decodeBase64Any(sealed.slice(0, dot));
  if (nonce.length !== 12) throw new Error('invalid AES-GCM nonce length');
  const body = decodeBase64Any(sealed.slice(dot + 1));
  const key = await importAesKey(target, kekEnvName);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(aadText) },
    key,
    body,
  );
  return decoder.decode(plain);
}
