// src/yumemi/auth/password_workers.mjs
// Cloudflare Workers 用パスワードハッシュ器(事前抽出された静的 Wasm モジュールを受け取る)
import { timingSafeEqualBytes } from './crypto.mjs';
import {
  currentScheme,
  HARD_MAX_PASSWORD_LENGTH,
  parseArgon2idPhc,
  pepperHmacBytes,
  validatePasswordInput,
  verifyLegacyPbkdf2,
} from './password_shared.mjs';

export function createWorkersPasswordHasher({ argon2id } = {}) {
  if (typeof argon2id !== 'function') {
    throw new TypeError('createWorkersPasswordHasher requires { argon2id }');
  }
  return {
    async hashPassword(password, target, policy) {
      validatePasswordInput(password, policy);
      const message = await pepperHmacBytes(target, password);
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const passwordHash = await argon2id({
        password: message,
        salt,
        parallelism: policy.parallelism,
        iterations: policy.iterations,
        memorySize: policy.memoryKib,
        hashLength: 32,
        outputType: 'encoded',
      });
      return {
        passwordHash,
        passwordScheme: currentScheme(policy),
      };
    },

    async verifyPassword(password, row, target) {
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
        const derived = await argon2id({
          password: message,
          salt: parsed.salt,
          parallelism: parsed.parallelism,
          iterations: parsed.iterations,
          memorySize: parsed.memoryKib,
          hashLength: parsed.hash.byteLength,
          outputType: 'binary',
        });
        const actual = derived instanceof Uint8Array ? derived : new Uint8Array(derived);
        return (
          actual.byteLength === parsed.hash.byteLength &&
          timingSafeEqualBytes(actual, parsed.hash)
        );
      }
      if (storedScheme === null) {
        return verifyLegacyPbkdf2(password, storedHash);
      }
      return false;
    },
  };
}
