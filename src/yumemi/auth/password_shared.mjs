// src/yumemi/auth/password_shared.mjs
// Target 共通パスワード処理: 入力検証・pepper 生 32 byte 前処理・PHC 整形/解析・レガシー PBKDF2 検証
import {
  base64NoPad,
  decodeBase64Any,
  pepperHmacBytes,
  timingSafeEqualBytes,
  unhex,
} from './crypto.mjs';

const encoder = new TextEncoder();
export const HARD_MAX_PASSWORD_LENGTH = 256;
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

const fail = (status, code, extra = {}) =>
  Object.assign(new Error(code), { status, code, ...extra });

export const currentScheme = (policy) =>
  `argon2id$v=19$m=${policy.memoryKib},t=${policy.iterations},p=${policy.parallelism}`;

export function validatePasswordInput(password, policy) {
  const max = Math.min(HARD_MAX_PASSWORD_LENGTH, policy?.maxLength ?? HARD_MAX_PASSWORD_LENGTH);
  if (typeof password !== 'string' || password.length === 0 || password.length > max) {
    throw fail(400, 'invalid_argument', { field: 'password' });
  }
}

export function validateNewPassword(password, policy) {
  // NFKC 変換は行わず、入力文字列をそのまま検査・ハッシュ計算へ渡す
  validatePasswordInput(password, policy);
  if (password.trim().length === 0 || CONTROL_CHARS.test(password)) {
    throw fail(400, 'invalid_argument', { field: 'password', reason: 'invalid' });
  }
  const length = [...password].length;
  const tooShort = length < policy.minLength;
  const missingClasses =
    policy.requireLetterAndDigit && (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password));
  if (tooShort || missingClasses) {
    throw fail(400, 'invalid_argument', { field: 'password', reason: 'weak' });
  }
}

export function needsRehash(storedScheme, policyOrScheme) {
  const expected =
    typeof policyOrScheme === 'string' ? policyOrScheme : currentScheme(policyOrScheme);
  return storedScheme !== expected;
}

const PHC_PATTERN =
  /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

export function parseArgon2idPhc(phc) {
  if (typeof phc !== 'string') return null;
  const match = PHC_PATTERN.exec(phc);
  if (!match) return null;
  const memoryKib = Number(match[1]);
  const iterations = Number(match[2]);
  const parallelism = Number(match[3]);
  if (
    !Number.isInteger(memoryKib) || memoryKib < 4096 || memoryKib > 1048576 ||
    !Number.isInteger(iterations) || iterations < 1 || iterations > 32 ||
    !Number.isInteger(parallelism) || parallelism < 1 || parallelism > 16
  ) {
    return null;
  }
  try {
    const salt = decodeBase64Any(match[4]);
    const hash = decodeBase64Any(match[5]);
    if (salt.length < 8 || salt.length > 64 || hash.length < 16 || hash.length > 64) return null;
    return { memoryKib, iterations, parallelism, salt, hash };
  } catch {
    return null;
  }
}

export const encodeArgon2idPhc = ({ memoryKib, iterations, parallelism, salt, hash }) =>
  `$argon2id$v=19$m=${memoryKib},t=${iterations},p=${parallelism}$${base64NoPad(salt)}$${base64NoPad(hash)}`;

export async function verifyLegacyPbkdf2(password, storedHash) {
  if (typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4) return false;
  const [name, iterRaw, saltHex, expectedHex] = parts;
  const iterations = Number(iterRaw);
  if (
    name !== 'pbkdf2-sha256' ||
    !Number.isInteger(iterations) ||
    iterations < 1 ||
    iterations > 100000 ||
    !saltHex ||
    !expectedHex ||
    !/^[0-9a-f]+$/i.test(saltHex) ||
    saltHex.length % 2 !== 0 ||
    !/^[0-9a-f]{64}$/i.test(expectedHex)
  ) {
    return false;
  }
  const salt = unhex(saltHex);
  const expected = unhex(expectedHex);
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      key,
      256,
    ),
  );
  return timingSafeEqualBytes(derived, expected);
}

export { pepperHmacBytes };
