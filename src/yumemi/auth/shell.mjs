// yumemi yumemi/auth ── IdP 基盤ディスパッチャ(Workers / Lambda 共用、spec-03 / spec-05)。
// 後続便(F6・F9・F10・F11・F12a・F12b)が `routes` 拡張点へハンドラを差し込める構造。
// `cloudflare:workers` は import しない(Node テストと Lambda 束の両方でそのまま動く)。

import { envTarget } from '../server/target/env.mjs';
import { envOf, isTarget } from '../server/target.mjs';
import {
  handleSecurityTxt,
  isSameOriginPost,
  resolveMcpResources,
  validateAuthConfig,
} from './config.mjs';

const SYSTEM_PREFIX = '/auth/_yumemi/system/auth/';

const ROUTE_ORDER = [
  'identity',
  'jwks',
  'viewer',
  'oauth',
  'upstream',
  'phone',
  'password',
  'extra',
];

function jsonError(status, code) {
  return Response.json(
    { code },
    { status, headers: { 'cache-control': 'no-store' } },
  );
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isJsonRequest(request) {
  return (request.headers.get('content-type') ?? '').toLowerCase().includes('application/json');
}

function htmlError(status, title, message, lang = 'ja') {
  const html =
    `<!doctype html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>` +
    `<body><main><h1>${escapeHtml(title)}</h1><p role="alert" class="error">${escapeHtml(message)}</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function unavailableResponse(request, config) {
  const acceptsHtml = (request.headers.get('accept') ?? '').toLowerCase().includes('text/html');
  if (request.method === 'GET' && acceptsHtml) {
    return htmlError(
      503,
      config?.texts?.error_unavailable_title ?? 'Unavailable',
      config?.texts?.error_unavailable ?? 'Service is temporarily unavailable.',
      config?.texts?.lang ?? 'ja',
    );
  }
  return jsonError(503, 'unavailable');
}

function forbiddenResponse(request, config) {
  if (request.method === 'POST' && !isJsonRequest(request)) {
    return htmlError(
      403,
      config?.texts?.error_unavailable_title ?? 'Forbidden',
      config?.texts?.error_forbidden ?? 'Forbidden.',
      config?.texts?.lang ?? 'ja',
    );
  }
  return jsonError(403, 'forbidden');
}

function requiresSameOrigin(pathname) {
  if (pathname.startsWith(SYSTEM_PREFIX)) return false;
  if (pathname.startsWith('/auth/')) return true;
  if (pathname === '/oauth/authorize') return true;
  return false;
}

export function authHandlers({
  config,
  sql = {},
  database,
  observe = () => {},
  app = null,
  passwordHasher = null,
  routes = {},
  system = null,
  sweep = null,
}) {
  const resolveTarget = (maybeTarget, ctx) =>
    isTarget(maybeTarget) ? maybeTarget : envTarget(maybeTarget, ctx);

  const openDb = (target) => {
    if (typeof database !== 'function') return null;
    const rawEnv = target[envOf];
    return database(rawEnv, observe);
  };

  async function dispatch(request, target) {
    let idpHost;
    try {
      idpHost = await validateAuthConfig(target, config);
    } catch (error) {
      if (error?.status === 503) return unavailableResponse(request, config);
      throw error;
    }

    const url = new URL(request.url);
    if (!idpHost || url.host.toLowerCase() !== idpHost.toLowerCase()) {
      return jsonError(404, 'not_found');
    }

    const security = handleSecurityTxt(request, url, idpHost, config.securityTxt);
    if (security) return security;

    if (request.method === 'POST' && requiresSameOrigin(url.pathname)) {
      if (!isSameOriginPost(request, idpHost)) {
        return forbiddenResponse(request, config);
      }
    }

    const db = openDb(target);
    const context = {
      target,
      config,
      sql,
      db,
      idpHost,
      observe,
      app,
      passwordHasher,
      resources: resolveMcpResources(target, config),
    };

    if (url.pathname.startsWith(SYSTEM_PREFIX)) {
      if (typeof system?.fetch === 'function') {
        try {
          return await system.fetch(request, target, db);
        } catch (error) {
          if (error?.status === 503) return unavailableResponse(request, config);
          throw error;
        }
      }
      return jsonError(404, 'not_found');
    }

    for (const slot of ROUTE_ORDER) {
      const handler = routes?.[slot];
      if (typeof handler !== 'function') continue;
      try {
        const response = await handler(request, url, context);
        if (response) return response;
      } catch (error) {
        if (error?.status === 503) return unavailableResponse(request, config);
        throw error;
      }
    }

    if (typeof routes === 'function') {
      try {
        const response = await routes(request, url, context);
        if (response) return response;
      } catch (error) {
        if (error?.status === 503) return unavailableResponse(request, config);
        throw error;
      }
    }

    return jsonError(404, 'not_found');
  }

  return {
    async fetch(request, envOrTarget, ctx) {
      return dispatch(request, resolveTarget(envOrTarget, ctx));
    },
    async deliver() {
      return { retry: [] };
    },
    async scheduled(controller, envOrTarget, ctx) {
      if (typeof sweep !== 'function') return;
      const target = resolveTarget(envOrTarget, ctx);
      const db = openDb(target);
      const at =
        typeof controller?.at === 'string'
          ? controller.at
          : new Date(controller?.scheduledTime ?? Date.now()).toISOString();
      await sweep({
        cron: controller?.cron ?? '',
        at,
        db,
        target,
        config,
        sql,
        app,
      });
    },
  };
}
