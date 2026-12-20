// yumemi yumemi/auth ── 設定検証・OwnHost/COOKIE_DOMAIN 検査・MCP リソース導出・
// 同一オリジン POST 検査・戻り先検証・security.txt(spec-01 / spec-02 / spec-03 / spec-05)。

export const SECRET_MIN_LENGTH = 32;

const unavailable = (reason, extra = {}) =>
  Object.assign(new Error('unavailable'), {
    status: 503,
    code: 'unavailable',
    reason,
    ...extra,
  });

function logConfigInvalid(reason, extra = {}) {
  try {
    console.error(JSON.stringify({ yumemi: 'auth.config_invalid', reason, ...extra }));
  } catch {}
}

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

export function isValidKek32(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    return decodeBase64Any(raw).length === 32;
  } catch {
    return false;
  }
}

export function validOwnHostCookieDomain(authHost, cookieDomain) {
  if (typeof authHost !== 'string' || typeof cookieDomain !== 'string') return false;
  const host = authHost.trim().toLowerCase();
  const domain = cookieDomain.trim().toLowerCase();
  if (!host || !domain) return false;
  if (/[:/\s]/.test(host) || /[:/\s]/.test(domain)) return false;
  if (
    host.startsWith('.') ||
    host.endsWith('.') ||
    domain.startsWith('.') ||
    domain.endsWith('.')
  ) {
    return false;
  }
  if (/^\d+(?:\.\d+){3}$/.test(host) || /^\d+(?:\.\d+){3}$/.test(domain)) return false;
  return host === domain || host.endsWith('.' + domain);
}

export function resolveIdpHost(target, config) {
  const envName = config?.idpHostEnv ?? (config?.host?.kind === 'own' ? config.host.env : config?.host?.hostEnv);
  if (!envName) return '';
  const value = target.vars(envName);
  return typeof value === 'string' ? value.trim() : '';
}

async function readSecretRaw(target, name) {
  try {
    return await target.secret(name);
  } catch {
    logConfigInvalid('secret_unreadable', { name });
    throw unavailable('secret_unreadable', { name });
  }
}

function assertMin32(value, name, required) {
  if (value === null || value === undefined || value === '') {
    if (required) {
      logConfigInvalid('secret_missing', { name });
      throw unavailable('secret_missing', { name });
    }
    return null;
  }
  if (typeof value !== 'string' || value.length < SECRET_MIN_LENGTH) {
    logConfigInvalid('secret_too_short', { name });
    throw unavailable('secret_too_short', { name });
  }
  return value;
}

function assertKek32(value, name) {
  if (!isValidKek32(value)) {
    logConfigInvalid('kek_invalid', { name });
    throw unavailable('kek_invalid', { name });
  }
}

export async function validateAuthConfig(target, config) {
  const idpHost = resolveIdpHost(target, config);

  // OwnHost + CookieDomain 親子関係検査
  if (config?.host?.kind === 'own' && config?.cookie?.kind === 'domain') {
    const cookieDomain = target.vars(config.cookie.env);
    if (!validOwnHostCookieDomain(idpHost, cookieDomain)) {
      logConfigInvalid('cookie_domain_mismatch');
      throw unavailable('cookie_domain_mismatch');
    }
  }

  // 必須秘密鍵の最小長(32 文字以上)検査
  const requiredSecrets = ['PEPPER', 'EMAIL_HMAC', 'PROOF_HMAC'];
  if (config?.phone) requiredSecrets.push('PHONE_HMAC');
  for (const name of requiredSecrets) {
    const val = await readSecretRaw(target, name);
    assertMin32(val, name, true);
  }

  // KEK (base64 / base64url 復号後 32 byte 固定)検査
  const kekIdp = await readSecretRaw(target, 'KEK_IDP');
  assertKek32(kekIdp, 'KEK_IDP');
  if (config?.shortTokens?.kek && config.shortTokens.kek !== 'KEK_IDP') {
    const tokenKek = await readSecretRaw(target, config.shortTokens.kek);
    assertKek32(tokenKek, config.shortTokens.kek);
  }

  // システム鍵の最小長および値分離検査
  const appKey = assertMin32(
    await readSecretRaw(target, 'YUMEMI_APP_SYSTEM_KEY'),
    'YUMEMI_APP_SYSTEM_KEY',
    false,
  );
  const authKey = assertMin32(
    await readSecretRaw(target, 'YUMEMI_AUTH_SYSTEM_KEY'),
    'YUMEMI_AUTH_SYSTEM_KEY',
    false,
  );
  assertMin32(
    await readSecretRaw(target, 'YUMEMI_APP_SYSTEM_KEY_PREVIOUS'),
    'YUMEMI_APP_SYSTEM_KEY_PREVIOUS',
    false,
  );
  assertMin32(
    await readSecretRaw(target, 'YUMEMI_AUTH_SYSTEM_KEY_PREVIOUS'),
    'YUMEMI_AUTH_SYSTEM_KEY_PREVIOUS',
    false,
  );
  if (appKey !== null && authKey !== null && appKey === authKey) {
    logConfigInvalid('same_system_key');
    throw unavailable('same_system_key');
  }

  return idpHost;
}

export function resolveMcpResources(target, config) {
  const out = new Map();
  if (!config?.oauth?.enabled) return out;
  const mcpEntries = Array.isArray(config.mcpEntries) ? config.mcpEntries : [];
  const validEntries = new Set(mcpEntries.map((item) => item.entry));

  const raw = target.vars('MCP_RESOURCES');
  if (raw !== undefined) {
    let parsed = raw;
    if (typeof raw === 'string') {
      if (!raw.trim()) return out;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return out;
      }
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [url, entry] of Object.entries(parsed)) {
        if (typeof url === 'string' && typeof entry === 'string' && validEntries.has(entry)) {
          out.set(url, entry);
        }
      }
    }
    return out;
  }

  for (const item of mcpEntries) {
    const host = target.vars(item.hostEnv);
    if (typeof host === 'string' && host.trim()) {
      out.set(`https://${host.trim()}${item.prefix}/_yumemi/mcp`, item.entry);
    }
  }
  return out;
}

export function isSameOriginPost(request, idpHost) {
  const expectedOrigin = `https://${idpHost.toLowerCase()}`;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');

  if (secFetchSite !== null && secFetchSite !== '' && secFetchSite !== 'same-origin') {
    return false;
  }
  if (origin !== null) {
    return origin.toLowerCase() === expectedOrigin;
  }
  return secFetchSite === 'same-origin';
}

export function isSafeRelativeReturn(raw) {
  if (typeof raw !== 'string' || raw.length < 1 || raw.length > 2000) return false;
  if (!raw.startsWith('/') || raw.startsWith('//')) return false;
  if (/[\\\u0000-\u0020\u007f]/.test(raw)) return false;
  if (raw === '/auth' || raw.startsWith('/auth/') || raw.startsWith('/auth?')) return false;
  return true;
}

export function resolveReturnTarget({ redirectUri, returnPath } = {}, target, config, idpHost) {
  const brandHost = target.vars(config.brandFaceHostEnv)?.trim() || idpHost;
  const fallback = config.isSharedHost ? '/' : `https://${brandHost}/`;

  if (typeof redirectUri === 'string' && redirectUri.trim()) {
    if (config.isSharedHost && isSafeRelativeReturn(redirectUri.trim())) {
      return redirectUri.trim();
    }
    let parsed;
    try {
      parsed = new URL(redirectUri.trim());
    } catch {
      parsed = null;
    }
    if (parsed && parsed.protocol === 'https:') {
      const allowedFaceHosts = (config.faceHostEnvs ?? [])
        .map((envName) => target.vars(envName)?.trim()?.toLowerCase())
        .filter(Boolean);
      const targetHost = parsed.host.toLowerCase();
      const isFirstPartyFace = allowedFaceHosts.includes(targetHost);
      const allowedIdpPaths = [
        '/oauth/authorize',
        '/auth/link',
        ...(config.hasViewer ? ['/oauth/viewer'] : []),
        ...(config.identityClientPaths ?? []),
      ];
      const isAllowedIdpEndpoint =
        targetHost === idpHost.toLowerCase() && allowedIdpPaths.includes(parsed.pathname);

      if (isFirstPartyFace || isAllowedIdpEndpoint) {
        parsed.username = '';
        parsed.password = '';
        return parsed.toString();
      }
    }
  }

  if (isSafeRelativeReturn(returnPath)) {
    return config.isSharedHost ? returnPath : `https://${brandHost}${returnPath}`;
  }

  return fallback;
}

export function handleSecurityTxt(request, url, idpHost, securityTxtConfig) {
  if (!securityTxtConfig) return null;
  if (url.pathname !== '/.well-known/security.txt') return null;
  if (url.host.toLowerCase() !== idpHost.toLowerCase()) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return Response.json(
      { code: 'not_found' },
      { status: 404, headers: { 'cache-control': 'no-store' } },
    );
  }
  const body =
    `Contact: ${securityTxtConfig.contact}\n` +
    `Expires: ${securityTxtConfig.expires}\n` +
    `Preferred-Languages: ${securityTxtConfig.languages}\n` +
    `Canonical: https://${idpHost}/.well-known/security.txt\n`;
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}
