// src/yumemi/auth/password_node.mjs
// Lambda / Node 24 用パスワードハッシュ器(node:crypto 標準 argon2 を使用、外部 npm 依存なし)
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  currentScheme,
  encodeArgon2idPhc,
  HARD_MAX_PASSWORD_LENGTH,
  parseArgon2idPhc,
  pepperHmacBytes,
  validatePasswordInput,
  verifyLegacyPbkdf2,
} from './password_shared.mjs';

function runArgon2id({ message, salt, parallelism, tagLength, memoryKib, iterations }) {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message,
        nonce: salt,
        parallelism,
        tagLength,
        memory: memoryKib,
        passes: iterations,
      },
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(new Uint8Array(derivedKey.buffer, derivedKey.byteOffset, derivedKey.byteLength));
      },
    );
  });
}

export async function hashPassword(password, target, policy) {
  validatePasswordInput(password, policy);
  const message = await pepperHmacBytes(target, password);
  const salt = new Uint8Array(randomBytes(16));
  const hash = await runArgon2id({
    message,
    salt,
    parallelism: policy.parallelism,
    tagLength: 32,
    memoryKib: policy.memoryKib,
    iterations: policy.iterations,
  });
  return {
    passwordHash: encodeArgon2idPhc({
      memoryKib: policy.memoryKib,
      iterations: policy.iterations,
      parallelism: policy.parallelism,
      salt,
      hash,
    }),
    passwordScheme: currentScheme(policy),
  };
}

export async function verifyPassword(password, row, target) {
  if (typeof password !== 'string' || !password || password.length > HARD_MAX_PASSWORD_LENGTH) {
    return false;
  }
  const storedHash = row?.password_hash;
  const storedScheme = row?.password_scheme ?? null;
  if (typeof storedHash !== 'string' || !storedHash) return false;
  if (typeof storedScheme === 'string' && storedScheme.startsWith('argon2id$')) {
    const parsed = parseArgon2idPhc(storedHash);
    if (!parsed) return false;
    const message = await pepperHmacBytes(target, password);
    const actual = await runArgon2id({
      message,
      salt: parsed.salt,
      parallelism: parsed.parallelism,
      tagLength: parsed.hash.length,
      memoryKib: parsed.memoryKib,
      iterations: parsed.iterations,
    });
    return actual.byteLength === parsed.hash.byteLength && timingSafeEqual(actual, parsed.hash);
  }
  if (storedScheme === null) {
    return verifyLegacyPbkdf2(password, storedHash);
  }
  return false;
}

export const nodePasswordHasher = { hashPassword, verifyPassword };
