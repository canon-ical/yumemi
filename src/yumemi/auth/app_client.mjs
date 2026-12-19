// yumemi yumemi/auth ── IdP から App(AppSystem)を呼ぶクライアント(F6 ゲート 2 P1-1 対応)。
// Workers は `env.APP` service binding RPC、Lambda は `APP_URL` + `YUMEMI_APP_SYSTEM_KEY` の
// `yumemi-system-v2` 署名付き HTTP POST(`server/system.mjs` の規約に完全準拠)で呼ぶ。
// `src/**/*.mjs` の文字列リテラルには日本語を入れない(yumemi_019_english_test)。
import {
  appKeyName,
  appSystemName,
  keyMin,
  sign,
  systemPath,
} from '../server/system.mjs';
import { envOf } from '../server/target.mjs';

const AUTH_KEY_NAME = 'YUMEMI_AUTH_SYSTEM_KEY';

const failApp = (message, status = 503) =>
  Object.assign(new Error(message), {
    status,
    code: status === 503 ? 'upstream_unavailable' : 'unavailable',
    connector: 'app',
  });

/**
 * `AppSystem` のメソッド(session / revoke / revoke_session / session_read /
 * grant_subjects / grant_issue / grant_refresh / grant_revoke)を呼ぶクライアントを返す。
 */
export function createAppClient(
  target,
  env = target?.[envOf],
  { fetchImpl, now = Date.now, timeoutMs = 10000 } = {},
) {
  async function call(method, args) {
    const binding = env?.APP;
    if (binding !== null && typeof binding === 'object' && typeof binding.fetch === 'function') {
      if (typeof binding[method] !== 'function') {
        throw failApp('app system method is unknown: ' + method, 503);
      }
      try {
        return await binding[method](...args);
      } catch (cause) {
        const err = failApp('app system rpc failed', 503);
        err.cause = cause;
        throw err;
      }
    }

    const baseRaw = target?.vars?.('APP_URL');
    if (typeof baseRaw !== 'string' || !baseRaw.trim()) {
      throw failApp('APP_URL is missing', 503);
    }
    let url;
    try {
      url = new URL(baseRaw.trim().replace(/\/+$/, '') + systemPath + appSystemName + '/' + method);
    } catch {
      throw failApp('APP_URL is invalid', 503);
    }
    if (url.protocol !== 'https:') {
      throw failApp('APP_URL is not https', 503);
    }

    let key;
    let authKey;
    try {
      key = await target.secret(appKeyName);
      authKey = await target.secret(AUTH_KEY_NAME);
    } catch {
      throw failApp('app system key is unreadable', 503);
    }
    if (typeof key !== 'string' || key.length < keyMin) {
      throw failApp('YUMEMI_APP_SYSTEM_KEY is missing or too short', 503);
    }
    if (typeof authKey === 'string' && authKey.length > 0 && key === authKey) {
      try {
        console.error(JSON.stringify({ yumemi: 'auth.config_invalid', reason: 'same_system_key' }));
      } catch {}
      throw failApp('system keys must differ', 503);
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
    if (response.status !== 200) {
      throw failApp('app system call failed: ' + response.status, 503);
    }
    try {
      return await response.json();
    } catch {
      throw failApp('app system response is not valid json', 503);
    }
  }

  return {
    session: (party, expiresAt, credentialVersion) =>
      call('session', [party, expiresAt, credentialVersion]),
    revoke: (party, floor) => call('revoke', [party, floor]),
    revoke_session: (id) => call('revoke_session', [id]),
    session_read: (id) => call('session_read', [id]),
    grant_subjects: (party, entry) => call('grant_subjects', [party, entry]),
    grant_issue: (party, entry, subjectKind, subjectId, client, credentialVersion, expiresAt) =>
      call('grant_issue', [
        party,
        entry,
        subjectKind,
        subjectId,
        client,
        credentialVersion,
        expiresAt,
      ]),
    grant_refresh: (refreshToken, expiresAt) =>
      call('grant_refresh', [refreshToken, expiresAt]),
    grant_revoke: (value, client = null) =>
      client === null || client === undefined
        ? call('grant_revoke', [value])
        : call('grant_revoke', [value, client]),
  };
}

export function defaultAppClientFactory({ target, now, fetcher }) {
  return createAppClient(target, target?.[envOf], {
    ...(fetcher !== undefined ? { fetchImpl: fetcher } : {}),
    ...(typeof now === 'function' ? { now } : {}),
  });
}
