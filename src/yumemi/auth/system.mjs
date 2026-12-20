// yumemi yumemi/auth ── AuthSystem(App -> IdP 内部口)全 17 メソッドと v2 署名 HTTP 受け(spec-04)。
// Workers RPC(`answered`)と署名付き POST(`/auth/_yumemi/system/auth/<method>` および短縮 `/_yumemi/auth/<method>`)の両対応。
// `src/**/*.mjs` の文字列リテラルには日本語を入れない(yumemi_019_english_test)。
import {
  keyMin,
  nonceKeepSeconds,
  verify as verifyV2,
} from '../server/system.mjs';
import {
  decryptEmail,
  emailHmac,
  encryptEmail,
  randomBytes,
} from './crypto.mjs';
import { resolveIdpHost } from './config.mjs';
import { mailFuseOpen } from './guard.mjs';
import { appendMailStopFooter } from './mail.mjs';
import { pushPendingRevoke } from './revoke.mjs';

export const AUTH_SYSTEM_PREFIX = '/auth/_yumemi/system/auth/';
export const AUTH_SYSTEM_SHORT_PREFIX = '/_yumemi/auth/';
const AUTH_KEY_NAME = 'YUMEMI_AUTH_SYSTEM_KEY';
const AUTH_PREVIOUS_KEY_NAME = 'YUMEMI_AUTH_SYSTEM_KEY_PREVIOUS';
const APP_KEY_NAME = 'YUMEMI_APP_SYSTEM_KEY';

const CODE_SHAPE = /^[a-z][a-z0-9_]{0,39}$/;
const FIELD_SHAPE = /^[a-z_]{1,24}$/;
const PARTY_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const EMAIL_PATTERN = /^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+\.[^\s@\u0000-\u001f\u007f]+$/;
const GITHUB_LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHARS = /[\x00-\x1f\x7f]/;
const INITIAL_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const METHOD_NAME = /^[a-z][a-z0-9_]*$/;

const fail = (status, code, extra = {}) =>
  Object.assign(new Error(code), { status, code, ...extra });

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body ?? null), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

const logLine = (value) => {
  try {
    console.error(JSON.stringify(value));
  } catch {}
};

async function readSecretRaw(target, name) {
  try {
    const value = await target.secret(name);
    return typeof value === 'string' && value !== '' ? value : null;
  } catch {
    return undefined;
  }
}

async function assertSystemKeysSeparated(target) {
  const appKey = await readSecretRaw(target, APP_KEY_NAME);
  const authKey = await readSecretRaw(target, AUTH_KEY_NAME);
  if (
    typeof appKey === 'string' &&
    appKey.length > 0 &&
    typeof authKey === 'string' &&
    authKey.length > 0 &&
    appKey === authKey
  ) {
    logLine({ yumemi: 'auth.config_invalid', reason: 'same_system_key' });
    return false;
  }
  return true;
}

function partyArgument(value) {
  if (typeof value !== 'string' || !PARTY_PATTERN.test(value)) {
    throw fail(400, 'invalid_argument', { field: 'party' });
  }
  return value;
}

function normalizeEmail(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function validateEmail(raw) {
  const email = normalizeEmail(raw);
  if (email.length < 3 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw fail(400, 'invalid_argument', { field: 'email' });
  }
  return email;
}

function generateInitialCode() {
  const bytes = randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i += 1) {
    raw += INITIAL_CODE_ALPHABET[bytes[i] & 31];
  }
  return {
    raw,
    formatted: `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`,
  };
}

function phoneRequired(target, config) {
  if (!config?.phone) return false;
  const envName = config.phone.requiredEnv ?? config.phone.required;
  if (typeof envName !== 'string' || !envName) return true;
  return target.vars(envName) !== 'off';
}

function nameOrderOf(config) {
  if (Array.isArray(config?.nameOrder)) return config.nameOrder;
  const flags = config?.names;
  if (Array.isArray(flags)) return flags;
  if (flags && typeof flags === 'object') {
    const out = [];
    if (flags.login) out.push('show_login');
    if (flags.name) out.push('show_name');
    if (flags.email) out.push('show_email');
    return out;
  }
  return [];
}

function hasNameExposure(config, key) {
  return nameOrderOf(config).includes(key);
}

function hasOauthClients(config) {
  return config?.oauth?.enabled === true || config?.hasOauthClients === true;
}

function staticClientsOf(config) {
  if (Array.isArray(config?.oauth?.staticClients)) return config.oauth.staticClients;
  if (Array.isArray(config?.staticClients)) return config.staticClients;
  return [];
}

function bufToHex(value) {
  if (typeof value === 'string') return value.replace(/^\\x/, '');
  if (value instanceof Uint8Array) {
    return Array.from(value, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return null;
}

/**
 * Workers RPC / HTTP 共通の例外正規化ラッパー。
 * 業務 4xx は `{ error, status, field? }`、内部障害 5xx は `{ error: 'upstream_unavailable'|'unavailable', status: 503, connector? }`。
 */
export function normalizeSystemError(method, error) {
  const status = error?.status;
  const rawCode = typeof error?.code === 'string' ? error.code : null;
  if (
    Number.isInteger(status) &&
    status >= 400 &&
    status < 500 &&
    rawCode &&
    CODE_SHAPE.test(rawCode)
  ) {
    return {
      error: rawCode,
      status,
      ...(typeof error?.field === 'string' && FIELD_SHAPE.test(error.field)
        ? { field: error.field }
        : {}),
    };
  }
  if (status === 503 && rawCode === 'revoke_pending') {
    return {
      error: 'revoke_pending',
      status: 503,
      connector: typeof error?.connector === 'string' && error.connector ? error.connector : 'app',
    };
  }
  if (status === 503 && rawCode === 'unavailable') {
    return { error: 'unavailable', status: 503 };
  }
  logLine({
    yumemi: 'system.failed',
    system: 'auth',
    method: METHOD_NAME.test(method ?? '') ? method : null,
    name: typeof error?.name === 'string' ? error.name : null,
    code: typeof error?.code === 'string' ? error.code : null,
  });
  return {
    error: 'upstream_unavailable',
    status: 503,
    connector: typeof error?.connector === 'string' && error.connector ? error.connector : 'auth',
  };
}

export function isAuthSystemPath(pathname) {
  return (
    pathname.startsWith(AUTH_SYSTEM_PREFIX) ||
    pathname.startsWith(AUTH_SYSTEM_SHORT_PREFIX)
  );
}

function extractMethod(pathname) {
  const prefix = pathname.startsWith(AUTH_SYSTEM_PREFIX)
    ? AUTH_SYSTEM_PREFIX
    : pathname.startsWith(AUTH_SYSTEM_SHORT_PREFIX)
      ? AUTH_SYSTEM_SHORT_PREFIX
      : null;
  if (prefix === null) return null;
  const rest = pathname.slice(prefix.length).split('/');
  return { method: rest[0] ?? '', extra: rest.slice(1) };
}

/**
 * AuthSystem 17 メソッドの実装テーブルを構築する。
 */
export function buildAuthSystemMethods({
  config,
  sql,
  db,
  target,
  app,
  passwordHasher,
  mailer,
  systemHooks = {},
  now = Date.now,
}) {
  const requireDb = () => {
    if (!db) throw fail(503, 'unavailable');
    return db;
  };
  const hashInitialCode = async (raw12) => {
    if (!passwordHasher || typeof passwordHasher.hashPassword !== 'function') {
      throw fail(503, 'unavailable');
    }
    const policy = config?.methods?.password;
    if (!policy) throw fail(503, 'unavailable');
    return passwordHasher.hashPassword(raw12, target, policy);
  };
  const isMerge = config?.sameEmail === 'merge';

  return {
    async verification(partyRaw) {
      const party = partyArgument(partyRaw);
      const rows = await requireDb().query(sql['auth/verification'], [party], 'verification');
      const required = phoneRequired(target, config);
      const row = rows?.[0];
      if (!row) {
        return {
          email: false,
          phone: false,
          phone_required: required,
          phone_at: null,
          providers: [],
        };
      }
      return {
        email: row.email === true,
        phone: row.phone === true,
        phone_required: required,
        phone_at: row.phone_at
          ? row.phone_at instanceof Date
            ? row.phone_at.toISOString()
            : String(row.phone_at)
          : null,
        providers: Array.isArray(row.providers) ? row.providers : [],
      };
    },

    async party_of(lookup) {
      if (!lookup || typeof lookup !== 'object' || Array.isArray(lookup)) {
        throw fail(400, 'invalid_argument', { field: 'lookup' });
      }
      let rows = [];
      if (lookup.kind === 'email_verified' || lookup.kind === 'email_any') {
        const email = normalizeEmail(lookup.email);
        if (email.length < 3 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
          return null;
        }
        const hmac = await emailHmac(target, email);
        const key =
          lookup.kind === 'email_verified'
            ? 'auth/party_of_email_verified'
            : 'auth/party_of_email_any';
        rows = await requireDb().query(sql[key], [hmac], key);
      } else if (lookup.kind === 'github_login') {
        const login = typeof lookup.login === 'string' ? lookup.login.trim() : '';
        if (!GITHUB_LOGIN_PATTERN.test(login)) return null;
        rows = await requireDb().query(
          sql['auth/party_of_github_login'],
          [login],
          'party_of_github_login',
        );
      } else {
        throw fail(400, 'invalid_argument', { field: 'lookup' });
      }
      if (!Array.isArray(rows) || rows.length !== 1) return null;
      return { party: rows[0].party, bound: rows[0].bound === true };
    },

    async party_info(partyRaw) {
      const party = partyArgument(partyRaw);
      const rows = await requireDb().query(sql['auth/party_info'], [party], 'party_info');
      const row = rows?.[0];
      if (!row) return null;
      const identities = Array.isArray(row.identities)
        ? row.identities
        : typeof row.identities === 'string'
          ? JSON.parse(row.identities)
          : [];
      const providers = [...identities]
        .sort((a, b) => {
          const ca = String(a.created_at ?? '');
          const cb = String(b.created_at ?? '');
          if (ca !== cb) return ca < cb ? -1 : 1;
          return String(a.provider ?? '').localeCompare(String(b.provider ?? ''));
        })
        .map((i) => i.provider)
        .filter((p) => p === 'google' || p === 'github');

      const showLogin = hasNameExposure(config, 'show_login');
      const showName = hasNameExposure(config, 'show_name');
      const showEmail = hasNameExposure(config, 'show_email');

      const login = showLogin
        ? (identities.find((i) => i.provider === 'github' && typeof i.login === 'string' && i.login)?.login ?? null)
        : null;
      const name = showName
        ? (identities.find((i) => typeof i.name === 'string' && i.name)?.name ?? null)
        : null;

      const pwCt = bufToHex(row.pw_email_ct);
      const pwNonce = bufToHex(row.pw_email_nonce);
      const pwVerified = row.pw_email_verified === true && pwCt !== null && pwNonce !== null;
      const idVerified = identities.find(
        (i) => i.email_verified === true && typeof i.email_ct === 'string' && i.email_ct && typeof i.email_nonce === 'string' && i.email_nonce,
      );
      const emailVerified = pwVerified || Boolean(idVerified);

      let email = null;
      if (showEmail) {
        if (pwVerified) {
          email = await decryptEmail(pwCt, pwNonce, target, row.pw_email_hmac ?? null);
        } else if (idVerified) {
          email = await decryptEmail(idVerified.email_ct, idVerified.email_nonce, target);
        } else if (pwCt !== null && pwNonce !== null) {
          email = await decryptEmail(pwCt, pwNonce, target, row.pw_email_hmac ?? null);
        } else {
          const idAny = identities.find(
            (i) => typeof i.email_ct === 'string' && i.email_ct && typeof i.email_nonce === 'string' && i.email_nonce,
          );
          if (idAny) {
            email = await decryptEmail(idAny.email_ct, idAny.email_nonce, target);
          }
        }
      }

      return {
        providers,
        has_password: row.has_password === true,
        login,
        name,
        email,
        email_verified: emailVerified,
      };
    },

    async names(partiesRaw) {
      if (!Array.isArray(partiesRaw) || partiesRaw.length > 100) {
        throw fail(400, 'invalid_argument', { field: 'parties' });
      }
      const order = nameOrderOf(config);
      if (order.length === 0) return {};
      const validIds = [...new Set(partiesRaw.filter((v) => typeof v === 'string' && PARTY_PATTERN.test(v)))];
      if (validIds.length === 0) return {};
      const rows = await requireDb().query(sql['auth/party_names'], [validIds], 'party_names');
      const out = {};
      for (const row of rows ?? []) {
        for (const key of order) {
          let resolved = null;
          if (key === 'show_login' && typeof row.github_login === 'string' && row.github_login) {
            resolved = row.github_login;
          } else if (key === 'show_name' && typeof row.display_name === 'string' && row.display_name) {
            resolved = row.display_name;
          } else if (key === 'show_email') {
            const pwCt = bufToHex(row.pw_email_ct);
            const pwNonce = bufToHex(row.pw_email_nonce);
            if (row.pw_email_verified === true && pwCt && pwNonce) {
              resolved = await decryptEmail(pwCt, pwNonce, target, row.pw_email_hmac ?? null);
            } else if (row.id_verified_email?.ct && row.id_verified_email?.nonce) {
              resolved = await decryptEmail(
                row.id_verified_email.ct,
                row.id_verified_email.nonce,
                target,
              );
            }
          }
          if (resolved) {
            out[row.party] = resolved;
            break;
          }
        }
      }
      return out;
    },

    async client_names(clientsRaw) {
      if (!Array.isArray(clientsRaw) || clientsRaw.length > 100) {
        throw fail(400, 'invalid_argument', { field: 'clients' });
      }
      if (!hasOauthClients(config)) return {};
      const validIds = [...new Set(clientsRaw.filter((v) => typeof v === 'string' && v.length > 0))];
      if (validIds.length === 0) return {};
      const rows = await requireDb().query(sql['auth/client_names'], [validIds], 'client_names');
      const out = {};
      for (const row of rows ?? []) {
        if (typeof row.id === 'string' && typeof row.name === 'string') {
          out[row.id] = row.name;
        }
      }
      const statics = staticClientsOf(config);
      for (const id of validIds) {
        if (!Object.hasOwn(out, id)) {
          const found = statics.find((c) => c?.id === id && typeof c.name === 'string');
          if (found) out[id] = found.name;
        }
      }
      return out;
    },

    async check_site_key() {
      if (typeof systemHooks.check_site_key === 'function') {
        const res = await systemHooks.check_site_key(target, config);
        if (res !== null && res !== undefined) return res;
      }
      return { site_key: null };
    },

    async invite(emailRaw) {
      const email = validateEmail(emailRaw);
      const hmac = await emailHmac(target, email);
      const d = requireDb();
      const lookupRows = await d.query(sql['auth/invite_lookup'], [hmac, isMerge], 'invite_lookup');
      const existing = lookupRows?.[0];
      if (existing?.party) {
        if (!existing.disabled && existing.reset_required === true) {
          return { party: existing.party, bound: true };
        }
        throw fail(409, 'mail_taken');
      }
      if (existing?.identity_taken === true) {
        throw fail(409, 'mail_taken');
      }
      const { raw, formatted } = generateInitialCode();
      const hashed = await hashInitialCode(raw);
      const encrypted = await encryptEmail(email, target);
      const partyId = crypto.randomUUID();
      try {
        const inserted = await d.query(
          sql['auth/invite_insert'],
          [partyId, hmac, encrypted.ciphertextHex, encrypted.nonceHex, hashed.passwordHash, hashed.passwordScheme],
          'invite_insert',
        );
        return { party: inserted?.[0]?.party ?? partyId, initial_code: formatted };
      } catch (error) {
        if (error?.code === '23505') {
          const retryRows = await d.query(sql['auth/invite_lookup'], [hmac, isMerge], 'invite_lookup');
          const row = retryRows?.[0];
          if (row?.party && !row.disabled && row.reset_required === true) {
            return { party: row.party, bound: true };
          }
          throw fail(409, 'mail_taken');
        }
        throw error;
      }
    },

    async reissue(partyRaw, emailRaw) {
      const party = partyArgument(partyRaw);
      const email = validateEmail(emailRaw);
      const hmac = await emailHmac(target, email);
      const { raw, formatted } = generateInitialCode();
      const hashed = await hashInitialCode(raw);
      const rows = await requireDb().query(
        sql['auth/reissue'],
        [party, hmac, hashed.passwordHash, hashed.passwordScheme],
        'reissue',
      );
      if (!rows?.[0]) throw fail(409, 'mail_taken');
      return { party: rows[0].party, initial_code: formatted };
    },

    async mail(partyRaw, kind, subject, text) {
      const party = partyArgument(partyRaw);
      if (kind !== 'notice' && kind !== 'transactional') {
        throw fail(400, 'invalid_argument', { field: 'kind' });
      }
      const subjectMax = kind === 'notice' ? 100 : 300;
      const textMax = kind === 'notice' ? 2000 : 10000;
      if (
        typeof subject !== 'string' ||
        subject.length < 1 ||
        subject.length > subjectMax ||
        CONTROL_CHARS.test(subject)
      ) {
        throw fail(400, 'invalid_argument', { field: 'subject' });
      }
      if (typeof text !== 'string' || text.length < 1 || text.length > textMax) {
        throw fail(400, 'invalid_argument', { field: 'text' });
      }
      const d = requireDb();
      const rows = await d.query(sql['auth/mail_recipient'], [party], 'mail_recipient');
      const row = rows?.[0];
      if (!row || row.disabled === true) {
        return { sent: false, reason: 'party_inactive' };
      }
      if (kind === 'notice' && row.stopped === true) {
        return { sent: false, reason: 'mail_stopped' };
      }
      const recipient =
        typeof row.recipient === 'string' ? JSON.parse(row.recipient) : row.recipient;
      if (!recipient?.ct || !recipient?.nonce) {
        return { sent: false, reason: 'no_verified_email' };
      }
      if (!config?.mail) {
        return { sent: false, failed: true, reason: 'send_failed' };
      }
      const open = await mailFuseOpen(d, sql, target, config, kind, true, now());
      if (!open) {
        return { sent: false, failed: true, reason: 'daily_budget_exceeded' };
      }
      if (typeof mailer !== 'function') {
        return { sent: false, failed: true, reason: 'send_failed' };
      }
      const to = await decryptEmail(recipient.ct, recipient.nonce, target, recipient.hmac ?? null);
      const idpHost = resolveIdpHost(target, config);
      const bodyText =
        kind === 'notice'
          ? await appendMailStopFooter(text, target, config, idpHost, party)
          : text;
      const from = target.vars(config.mail.fromEnv ?? config.mail.from);
      try {
        await mailer({ to, from, subject, text: bodyText });
        return { sent: true };
      } catch {
        return { sent: false, failed: true, reason: 'send_failed' };
      }
    },

    async check_start(partyRaw, phone, recaptcha, context) {
      partyArgument(partyRaw);
      if (typeof systemHooks.check_start === 'function') {
        const res = await systemHooks.check_start(db, sql, target, config, [
          partyRaw,
          phone,
          recaptcha,
          context,
        ]);
        if (res !== null && res !== undefined) return res;
      }
      throw fail(404, 'not_found');
    },

    async check_finish(partyRaw, ticket, code, context) {
      partyArgument(partyRaw);
      if (typeof systemHooks.check_finish === 'function') {
        const res = await systemHooks.check_finish(db, sql, target, config, [
          partyRaw,
          ticket,
          code,
          context,
        ]);
        if (res !== null && res !== undefined) return res;
      }
      throw fail(404, 'not_found');
    },

    async erase(partyRaw) {
      const party = partyArgument(partyRaw);
      const d = requireDb();
      const rows = await d.query(sql['auth/erase_party'], [party], 'erase_party');
      const row = rows?.[0];
      if (!row) return { erased: false };
      await pushPendingRevoke(d, sql, app, row.party, Number(row.version), {
        credentialsErased: true,
      });
      return { erased: true, party: row.party, version: Number(row.version) };
    },

    async drop(partyRaw) {
      const party = partyArgument(partyRaw);
      const d = requireDb();
      const rows = await d.query(sql['auth/drop_party'], [party], 'drop_party');
      const row = rows?.[0];
      if (!row) return { dropped: false };
      await pushPendingRevoke(d, sql, app, row.party, Number(row.version), {
        credentialsErased: true,
      });
      return { dropped: true, party: row.party, version: Number(row.version) };
    },

    async disable(partyRaw) {
      const party = partyArgument(partyRaw);
      const d = requireDb();
      const rows = await d.query(sql['auth/disable_party'], [party], 'disable_party');
      const row = rows?.[0];
      if (!row) return { disabled: false };
      await pushPendingRevoke(d, sql, app, row.party, Number(row.version));
      return { disabled: true, party: row.party, version: Number(row.version) };
    },

    async unlink(partyRaw, provider) {
      const party = partyArgument(partyRaw);
      if (provider !== 'google' && provider !== 'github') {
        throw fail(400, 'invalid_argument', { field: 'provider' });
      }
      if (typeof systemHooks.unlink === 'function') {
        const res = await systemHooks.unlink(db, sql, app, party, provider);
        if (res !== null && res !== undefined) return res;
      }
      throw fail(404, 'not_found');
    },

    async token(input) {
      if (typeof systemHooks.token === 'function') {
        const res = await systemHooks.token(db, sql, target, config, [input]);
        if (res !== null && res !== undefined) return res;
      }
      throw fail(404, 'not_found');
    },

    async proof_revoke(grantId) {
      if (typeof grantId !== 'string' || !UUID_PATTERN.test(grantId)) {
        throw fail(400, 'invalid_argument', { field: 'grant' });
      }
      if (!config?.shortTokens) return { revoked: 0 };
      if (typeof systemHooks.proof_revoke === 'function') {
        const res = await systemHooks.proof_revoke(db, sql, app, [grantId]);
        if (res !== null && res !== undefined) return res;
      }
      return { revoked: 0 };
    },
  };
}

export const AUTH_SYSTEM_METHODS = Object.freeze([
  'verification',
  'party_of',
  'party_info',
  'names',
  'client_names',
  'check_site_key',
  'invite',
  'reissue',
  'mail',
  'check_start',
  'check_finish',
  'erase',
  'drop',
  'disable',
  'unlink',
  'token',
  'proof_revoke',
]);

async function readVerifyingKeys(target) {
  const current = await readSecretRaw(target, AUTH_KEY_NAME);
  if (!current) return { reason: 'key_missing' };
  if (current.length < keyMin) return { reason: 'key_short' };
  const previous = await readSecretRaw(target, AUTH_PREVIOUS_KEY_NAME);
  if (previous && previous.length >= keyMin) return { keys: [current, previous] };
  if (previous !== null) {
    logLine({
      yumemi: 'system.key_missing',
      binding: AUTH_PREVIOUS_KEY_NAME,
      reason: previous === undefined ? 'unreadable' : 'short',
      system: 'auth',
    });
  }
  return { keys: [current] };
}

/**
 * HTTP 受け口(`/auth/_yumemi/system/auth/<method>` および短縮 `/_yumemi/auth/<method>`)と
 * Workers RPC 用実行器をまとめて返す。
 */
export function createAuthSystem({
  config,
  sql = {},
  passwordHasher = null,
  mailer = null,
  mailerFactory = null,
  app = null,
  appFactory = null,
  systemHooks = {},
  now = Date.now,
}) {
  async function invokeRpc({ target, db, method, args }) {
    if (!(await assertSystemKeysSeparated(target))) {
      return { error: 'unavailable', status: 503 };
    }
    if (!AUTH_SYSTEM_METHODS.includes(method)) {
      return { error: 'not_found', status: 404 };
    }
    const activeApp = app ?? (typeof appFactory === 'function' ? appFactory({ target, config, now }) : null);
    const activeMailer =
      typeof mailer === 'function'
        ? mailer
        : typeof mailerFactory === 'function'
          ? mailerFactory({ target, config })
          : null;
    const table = buildAuthSystemMethods({
      config,
      sql,
      db,
      target,
      app: activeApp,
      passwordHasher,
      mailer: activeMailer,
      systemHooks,
      now,
    });
    try {
      const value = await table[method](...args);
      return value === undefined ? null : value;
    } catch (error) {
      return normalizeSystemError(method, error);
    }
  }

  async function handleFetch(request, target, db) {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return null;
    }
    const parsed = extractMethod(url.pathname);
    if (!parsed) return null;
    const { method, extra } = parsed;

    if (!(await assertSystemKeysSeparated(target))) {
      return jsonResponse({ code: 'unavailable' }, 503);
    }
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { allow: 'POST' } });
    }
    const refused = (reason) => {
      logLine({
        yumemi: 'system.refused',
        system: 'auth',
        method: METHOD_NAME.test(method) ? method : null,
        reason,
      });
      return new Response(null, { status: 401 });
    };

    let bytes;
    try {
      bytes = new Uint8Array(await request.arrayBuffer());
    } catch {
      return refused('unsigned');
    }

    const keys = await readVerifyingKeys(target);
    if (!keys.keys) return refused(keys.reason);

    const at = now();
    const checked = await verifyV2({
      keys: keys.keys,
      host: url.host,
      path: url.pathname,
      headers: request.headers,
      bytes,
      now: at,
    });
    if (!checked.ok) return refused(checked.reason);

    let fresh = false;
    try {
      const taken = await db.query(
        sql['auth/system_nonce_take'],
        [
          checked.nonce,
          new Date(checked.time * 1000).toISOString(),
          new Date(at - nonceKeepSeconds * 1000).toISOString(),
        ],
        'system_nonce_take',
      );
      fresh = Array.isArray(taken) && taken.length > 0;
    } catch (error) {
      logLine({
        yumemi: 'system.failed',
        system: 'auth',
        method: METHOD_NAME.test(method) ? method : null,
        name: typeof error?.name === 'string' ? error.name : null,
        code: typeof error?.code === 'string' ? error.code : null,
      });
      return jsonResponse({ code: 'unavailable' }, 503);
    }
    if (!fresh) return refused('replay');

    if (extra.length !== 0 || !AUTH_SYSTEM_METHODS.includes(method)) {
      return new Response(null, { status: 404 });
    }

    let args;
    try {
      args = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      args = null;
    }
    if (!Array.isArray(args)) {
      return jsonResponse({ code: 'invalid_argument', field: 'body' }, 400);
    }

    const activeApp = app ?? (typeof appFactory === 'function' ? appFactory({ target, config, now }) : null);
    const activeMailer =
      typeof mailer === 'function'
        ? mailer
        : typeof mailerFactory === 'function'
          ? mailerFactory({ target, config })
          : null;
    const table = buildAuthSystemMethods({
      config,
      sql,
      db,
      target,
      app: activeApp,
      passwordHasher,
      mailer: activeMailer,
      systemHooks,
      now,
    });
    try {
      const result = await table[method](...args);
      return jsonResponse(result === undefined ? null : result, 200);
    } catch (error) {
      const norm = normalizeSystemError(method, error);
      // 内部障害は HTTP では `503 {"code":"unavailable"}` だけを返す(spec-04 検証順序 7。RPC の形は `connector` を持つまま)
      if (norm.status >= 500) return jsonResponse({ code: 'unavailable' }, 503);
      return jsonResponse(
        { code: norm.error, ...(norm.field ? { field: norm.field } : {}) },
        norm.status,
      );
    }
  }

  return {
    fetch: handleFetch,
    invokeRpc,
  };
}
