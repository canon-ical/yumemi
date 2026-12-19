// yumemi yumemi/server ── App から IdP(AuthSystem)を呼ぶクライアント(spec-04)。
// Workers Service Binding `env.AUTH` の RPC と、Lambda / HTTP の `yumemi-system-v2` 署名 POST の両対応。
// `src/**/*.mjs` の文字列リテラルには日本語を入れない(yumemi_019_english_test)。
import * as auth from '../auth.mjs';
import { Some, None } from '../../../gleam_stdlib/gleam/option.mjs';
import * as gleam_dict from '../../../gleam_stdlib/gleam/dict.mjs';
import { toList } from '../../gleam.mjs';
import { sign, keyMin } from './system.mjs';

export const authKeyName = 'YUMEMI_AUTH_SYSTEM_KEY';
export const authSystemPath = '/_yumemi/system/auth/';
const codeShape = /^[a-z][a-z0-9_]{0,39}$/;

const toProvider = (raw) =>
  raw === 'google' ? new auth.GoogleProvider() : new auth.GitHubProvider();

const toDict = (obj) => {
  let d = gleam_dict.new$();
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string') d = gleam_dict.insert(d, k, v);
    }
  }
  return d;
};

const chunk100 = (items) => {
  const unique = [...new Set(items.filter((v) => typeof v === 'string' && v.length > 0))];
  const out = [];
  for (let i = 0; i < unique.length; i += 100) out.push(unique.slice(i, i + 100));
  return out;
};

/**
 * Workers Service Binding `AUTH` があれば RPC、無ければ `AUTH_URL` へ v2 署名付き POST を送る低レベル呼び出し器。
 * `auth_task.mjs` からも同じ関数を共用する。
 * 200 は parsed JSON、業務 4xx は `{ __authError: true, error, status, field }`、5xx / ネットワーク異常は throw。
 */
export async function invokeAuthSystem(
  target,
  env,
  method,
  args,
  { fetchImpl, now = Date.now, timeoutMs = 10000 } = {},
) {
  const binding = env?.AUTH;
  if (binding !== null && typeof binding === 'object' && typeof binding.fetch === 'function') {
    if (typeof binding[method] !== 'function') {
      throw Object.assign(new Error('auth method is unknown: ' + method), {
        status: 503,
        connector: 'auth',
      });
    }
    const res = await binding[method](...args);
    if (
      res &&
      typeof res === 'object' &&
      typeof res.error === 'string' &&
      Number.isInteger(res.status)
    ) {
      if (res.status >= 400 && res.status < 500 && codeShape.test(res.error)) {
        return {
          __authError: true,
          error: res.error,
          status: res.status,
          field: res.field ?? null,
        };
      }
      throw Object.assign(new Error(res.error), {
        status: res.status,
        connector: res.connector ?? 'auth',
      });
    }
    return res;
  }
  const baseRaw = target.vars('AUTH_URL');
  if (typeof baseRaw !== 'string' || !baseRaw) {
    throw Object.assign(new Error('AUTH_URL is missing'), { status: 503, connector: 'auth' });
  }
  const base = baseRaw.replace(/\/+$/, '');
  const url = new URL((base.endsWith('/auth') ? base : base + '/auth') + authSystemPath + method);
  if (url.protocol !== 'https:') {
    throw Object.assign(new Error('AUTH_URL is not https'), { status: 503, connector: 'auth' });
  }
  const key = await target.secret(authKeyName);
  if (typeof key !== 'string' || key.length < keyMin) {
    throw Object.assign(new Error('YUMEMI_AUTH_SYSTEM_KEY is missing or too short'), {
      status: 503,
      connector: 'auth',
    });
  }
  const body = JSON.stringify(args);
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    ...(await sign(key, url.host, url.pathname, body, now())),
  };
  const signal =
    typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
  const response = await (fetchImpl ?? globalThis.fetch)(url.href, {
    method: 'POST',
    headers,
    body,
    signal,
    redirect: 'manual',
  });
  let parsed = null;
  try {
    parsed = await response.json();
  } catch {}
  if (response.status === 200) return parsed;
  const code =
    typeof parsed?.code === 'string' && codeShape.test(parsed.code) ? parsed.code : null;
  if (code && response.status >= 400 && response.status < 500) {
    return {
      __authError: true,
      error: code,
      status: response.status,
      field: parsed?.field ?? null,
    };
  }
  throw Object.assign(new Error('auth system call failed: ' + response.status), {
    status: response.status,
    connector: 'auth',
  });
}

const throwUnexpected = (res) => {
  throw Object.assign(new Error('auth rejected: ' + res.error), {
    status: res.status,
    field: res.field,
    connector: 'auth',
  });
};

// isolate 内 Token Exchange キャッシュ: key = "<sha256(subject_token)> <party> <resource>"
const tokenCache = new Map();

const sha256Hex = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const decodeJwtPayload = (jwt) => {
  const part = String(jwt).split('.')[1] ?? '';
  const padded = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0))));
};

export function authCall(op, opts = {}) {
  return async (input, x) => {
    const target = { vars: x.vars, secret: x.secret };
    const call = (method, args) => invokeAuthSystem(target, x.env, method, args, opts);
    const partyOf = (p) => x.c.text(p);
    const parseParty = (raw) => x.c.checked(x.c.party.parse(raw), 'party');

    switch (op) {
      case 'verification': {
        const res = await call('verification', [partyOf(input)]);
        if (res?.__authError) return throwUnexpected(res);
        const providers = Array.isArray(res?.providers)
          ? res.providers.filter((p) => p === 'google' || p === 'github').map(toProvider)
          : [];
        return new auth.Verification(
          res?.email === true,
          res?.phone === true,
          res?.phone_required === true,
          res?.phone_at ? new Some(x.c.checked(x.c.time.datetime(res.phone_at), 'phone_at')) : new None(),
          toList(providers),
        );
      }
      case 'party_of': {
        const payload =
          input instanceof auth.ByEmail
            ? { kind: input.verified_only ? 'email_verified' : 'email_any', email: input.email }
            : { kind: 'github_login', login: input.login };
        const res = await call('party_of', [payload]);
        if (res?.__authError) return throwUnexpected(res);
        if (!res || typeof res.party !== 'string') return new None();
        return new Some(new auth.Account(parseParty(res.party), res.bound === true));
      }
      case 'party_info': {
        const res = await call('party_info', [partyOf(input)]);
        if (res?.__authError) return throwUnexpected(res);
        if (!res) return new None();
        const providers = Array.isArray(res.providers)
          ? res.providers.filter((p) => p === 'google' || p === 'github').map(toProvider)
          : [];
        return new Some(
          new auth.PartyInfo(
            toList(providers),
            res.has_password === true,
            typeof res.login === 'string' ? new Some(res.login) : new None(),
            typeof res.name === 'string' ? new Some(res.name) : new None(),
            typeof res.email === 'string' ? new Some(res.email) : new None(),
            res.email_verified === true,
          ),
        );
      }
      case 'names': {
        const ids = [...input].map(partyOf);
        const merged = {};
        for (const batch of chunk100(ids)) {
          const res = await call('names', [batch]);
          if (res?.__authError) return throwUnexpected(res);
          Object.assign(merged, res);
        }
        return toDict(merged);
      }
      case 'client_names': {
        const ids = [...input].map(String);
        const merged = {};
        for (const batch of chunk100(ids)) {
          const res = await call('client_names', [batch]);
          if (res?.__authError) return throwUnexpected(res);
          Object.assign(merged, res);
        }
        return toDict(merged);
      }
      case 'check_site_key': {
        const res = await call('check_site_key', []);
        if (res?.__authError) return throwUnexpected(res);
        return typeof res?.site_key === 'string' && res.site_key
          ? new Some(res.site_key)
          : new None();
      }
      case 'invite': {
        const res = await call('invite', [String(input)]);
        if (res?.__authError) {
          if (res.status === 409 && res.error === 'mail_taken') return new auth.MailTaken();
          return throwUnexpected(res);
        }
        if (res?.bound === true) return new auth.Bound(parseParty(res.party));
        return new auth.Invited(parseParty(res.party), String(res.initial_code));
      }
      case 'reissue': {
        const [party, email] = [...input];
        const res = await call('reissue', [partyOf(party), String(email)]);
        if (res?.__authError) {
          if (res.status === 409 && res.error === 'mail_taken') return new auth.MailTaken();
          return throwUnexpected(res);
        }
        return new auth.Invited(parseParty(res.party), String(res.initial_code));
      }
      case 'mail': {
        const [party, kindVal, subject, text] = [...input];
        const kind = kindVal instanceof auth.Transactional ? 'transactional' : 'notice';
        const res = await call('mail', [partyOf(party), kind, String(subject), String(text)]);
        if (res?.__authError) return throwUnexpected(res);
        if (res?.sent === true) return new auth.MailSent();
        if (res?.failed === true) return new auth.MailFailed(String(res.reason ?? 'send_failed'));
        return new auth.MailSkipped();
      }
      case 'check_start': {
        const [party, phone, recaptcha, context] = [...input];
        const res = await call('check_start', [
          partyOf(party),
          String(phone),
          String(recaptcha),
          String(context),
        ]);
        if (res?.__authError) {
          if (res.error === 'phone_mismatch') return new auth.CheckStartRefused('phone_mismatch');
          if (res.error === 'too_many_codes') return new auth.CheckStartRefused('too_many_codes');
          if (res.status === 403) return new auth.CheckStartRefused('phone_unregistered');
          if (res.error === 'invalid_argument' && res.field === 'phone') {
            return new auth.CheckStartRefused('invalid_phone');
          }
          if (
            res.error === 'invalid_argument' &&
            res.field &&
            res.field !== 'party' &&
            res.field !== 'context'
          ) {
            return new auth.CheckStartRefused('recaptcha_failed');
          }
          return throwUnexpected(res);
        }
        return new auth.CheckSent(String(res.ticket));
      }
      case 'check_finish': {
        const [party, ticket, code, context] = [...input];
        const res = await call('check_finish', [
          partyOf(party),
          String(ticket),
          String(code),
          String(context),
        ]);
        if (res?.__authError) {
          if (res.error === 'phone_mismatch') return new auth.CheckFinishRefused('phone_mismatch');
          if (res.error === 'too_many_codes') return new auth.CheckFinishRefused('too_many_codes');
          if (
            res.error === 'invalid_code' ||
            (res.error === 'invalid_argument' && res.field === 'code')
          ) {
            return new auth.CheckFinishRefused('invalid_code');
          }
          if (res.error === 'invalid_argument' && res.field === 'ticket') {
            return new auth.CheckFinishRefused('invalid_ticket');
          }
          if (res.status === 403) return new auth.CheckFinishRefused('phone_unregistered');
          return throwUnexpected(res);
        }
        return new auth.CheckConfirmed(String(res.phone));
      }
      case 'token': {
        const resource = String(input);
        const medium = x.state?.medium;
        const party = x.state?.resolved?.party;
        if (typeof party !== 'string' || !party) {
          return new auth.TokenExchangeRefused('invalid_request');
        }
        let subjectToken = null;
        let subjectType = null;
        // __Host-auth Cookie は絶対に読まず、medium に応じたトークンだけを抽出する
        if (medium === 'mcp') {
          const m = /^Bearer (yma_[A-Za-z0-9_-]{43})$/.exec(
            x.state?.request?.headers?.get('authorization') ?? '',
          );
          if (m) {
            subjectToken = m[1];
            subjectType = 'urn:ietf:params:oauth:token-type:access_token';
          }
        } else if (medium === 'session') {
          const sid = x.state?.resolved?.id;
          if (typeof sid === 'string' && /^[0-9a-f]{32}$/.test(sid)) {
            subjectToken = sid;
            subjectType = 'urn:yumemi:params:oauth:token-type:app-session';
          }
        }
        if (!subjectToken) return new auth.TokenExchangeRefused('invalid_request');
        const nowMs = (opts.now ?? Date.now)();
        const cacheKey = (await sha256Hex(subjectToken)) + ' ' + party + ' ' + resource;
        const hit = tokenCache.get(cacheKey);
        if (hit && hit.until > nowMs) {
          return new auth.TokenExchanged(
            hit.jwt,
            Math.max(1, Math.floor((hit.expMs - nowMs) / 1000)),
          );
        }
        const entryName =
          typeof x.state?.entry?.name === 'string' ? { entry: x.state.entry.name } : {};
        const res = await call('token', [
          {
            subject_token: subjectToken,
            subject_token_type: subjectType,
            resource,
            ...entryName,
          },
        ]);
        if (res?.__authError) {
          if (res.status === 400) return new auth.TokenExchangeRefused(res.error);
          return throwUnexpected(res);
        }
        const claims = decodeJwtPayload(res.access_token);
        if (claims?.sub !== party || claims?.aud !== resource) {
          throw Object.assign(new Error('exchange answered another subject or audience'), {
            status: 503,
            connector: 'auth',
          });
        }
        const expiresIn = Number(res.expires_in);
        if (expiresIn > 60) {
          tokenCache.set(cacheKey, {
            jwt: res.access_token,
            until: nowMs + (expiresIn - 60) * 1000,
            expMs: nowMs + expiresIn * 1000,
          });
          if (tokenCache.size > 1000) {
            for (const [k, v] of tokenCache) {
              if (v.until <= nowMs) tokenCache.delete(k);
            }
          }
        }
        return new auth.TokenExchanged(res.access_token, expiresIn);
      }
      case 'erase': {
        const res = await call('erase', [partyOf(input)]);
        if (res?.__authError) return throwUnexpected(res);
        if (!res?.erased) return new auth.EraseTargetMissing();
        return new auth.Erased(parseParty(res.party), Number(res.version));
      }
      case 'drop': {
        const res = await call('drop', [partyOf(input)]);
        if (res?.__authError) return throwUnexpected(res);
        if (!res?.dropped) return new auth.DropTargetMissing();
        return new auth.Dropped(parseParty(res.party), Number(res.version));
      }
      case 'disable': {
        const res = await call('disable', [partyOf(input)]);
        if (res?.__authError) return throwUnexpected(res);
        if (!res?.disabled) return new auth.DisableTargetMissing();
        return new auth.Disabled(parseParty(res.party), Number(res.version));
      }
      default:
        throw new Error('unknown authCall op: ' + op);
    }
  };
}
