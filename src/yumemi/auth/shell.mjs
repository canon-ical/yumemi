// yumemi yumemi/auth ── IdP 基盤ディスパッチャ(Workers / Lambda 共用、spec-03 / spec-05)。
// 全コア部品(ui / password_flow / guard / mail / sweep / browser / revoke)および
// Wave 6/7 初期フック 6 本を静的 import で配線する。
// `cloudflare:workers` は import しない(Node テストと Lambda 束の両方でそのまま動く)。

import { envTarget } from '../server/target/env.mjs';
import { envOf, isTarget } from '../server/target.mjs';
import {
  handleSecurityTxt,
  isSameOriginPost,
  resolveMcpResources,
  validateAuthConfig,
} from './config.mjs';
import { resolveBrowser } from './browser.mjs';
import { ensureRevokeFlushed, pushPendingRevoke } from './revoke.mjs';
import { verifyHumanCheck } from './guard.mjs';
import { createRecordedMailer, createWorkersEmailSender } from './mail.mjs';
import { sweepAuth } from './sweep.mjs';
import { handleDisallowedGet, renderErrorPage } from './ui.mjs';
import { handlePassword } from './password_flow.mjs';
import { handleUpstream, systemUnlink } from './upstream.mjs';
import {
  handlePhone,
  systemCheckFinish,
  systemCheckSiteKey,
  systemCheckStart,
} from './phone.mjs';
import { handleOauth } from './oauth.mjs';
import { handleJwks, systemProofRevoke, systemToken } from './exchange.mjs';
import { handleViewer } from './viewer.mjs';
import { handleIdentityClient } from './identity_client.mjs';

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

const DEFAULT_ROUTES = {
  identity: handleIdentityClient,
  jwks: handleJwks,
  viewer: handleViewer,
  oauth: handleOauth,
  upstream: handleUpstream,
  phone: handlePhone,
  password: handlePassword,
};

export const SYSTEM_HOOKS = Object.freeze({
  unlink: systemUnlink,
  check_site_key: systemCheckSiteKey,
  check_start: systemCheckStart,
  check_finish: systemCheckFinish,
  token: systemToken,
  proof_revoke: systemProofRevoke,
});

export { resolveBrowser, ensureRevokeFlushed, pushPendingRevoke, verifyHumanCheck };

function jsonError(status, code) {
  return Response.json(
    { code },
    { status, headers: { 'cache-control': 'no-store' } },
  );
}

function isJsonRequest(request) {
  return (request.headers.get('content-type') ?? '').toLowerCase().includes('application/json');
}

function htmlError(status, title, message, config) {
  const rendered = renderErrorPage({
    config,
    status,
    title,
    message,
    screen: 'error',
  });
  return new Response(rendered.html, {
    status: rendered.status,
    headers: rendered.headers,
  });
}

function unavailableResponse(request, config) {
  const acceptsHtml = (request.headers.get('accept') ?? '').toLowerCase().includes('text/html');
  if (request.method === 'GET' && acceptsHtml) {
    return htmlError(
      503,
      config?.texts?.error_unavailable_title ?? 'Unavailable',
      config?.texts?.error_unavailable ?? 'Service is temporarily unavailable.',
      config,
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
      config,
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

function defaultWorkersMailerFactory({ target, config }) {
  if (!config?.mail?.binding) return null;
  const rawEnv = target[envOf];
  return createRecordedMailer(createWorkersEmailSender(rawEnv, config.mail.binding));
}

export function authHandlers({
  config,
  sql = {},
  database,
  observe = () => {},
  app = null,
  passwordHasher = null,
  mailer = null,
  mailerFactory = defaultWorkersMailerFactory,
  routes = {},
  system = null,
  sweep = sweepAuth,
  now = null,
  fetcher = undefined,
}) {
  const resolveTarget = (maybeTarget, ctx) =>
    isTarget(maybeTarget) ? maybeTarget : envTarget(maybeTarget, ctx);

  const openDb = (target) => {
    if (typeof database !== 'function') return null;
    const rawEnv = target[envOf];
    return database(rawEnv, observe);
  };

  const mergedRoutes =
    typeof routes === 'function'
      ? routes
      : {
          ...DEFAULT_ROUTES,
          ...routes,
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

    const disallowedGet = handleDisallowedGet(request, url);
    if (disallowedGet) return disallowedGet;

    if (request.method === 'POST' && requiresSameOrigin(url.pathname)) {
      if (!isSameOriginPost(request, idpHost)) {
        return forbiddenResponse(request, config);
      }
    }

    const db = openDb(target);
    const activeMailer =
      typeof mailer === 'function'
        ? mailer
        : typeof mailerFactory === 'function'
          ? mailerFactory({ target, config })
          : null;

    const context = {
      target,
      config,
      sql,
      db,
      idpHost,
      observe,
      app,
      passwordHasher,
      mailer: activeMailer,
      resources: resolveMcpResources(target, config),
      systemHooks: SYSTEM_HOOKS,
      ...(typeof now === 'function' ? { now } : {}),
      ...(fetcher !== undefined ? { fetcher } : {}),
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

    if (typeof mergedRoutes === 'function') {
      try {
        const response = await mergedRoutes(request, url, context);
        if (response) return response;
      } catch (error) {
        if (error?.status === 503) return unavailableResponse(request, config);
        throw error;
      }
    } else {
      for (const slot of ROUTE_ORDER) {
        const handler = mergedRoutes?.[slot];
        if (typeof handler !== 'function') continue;
        try {
          const response = await handler(request, url, context);
          if (response) return response;
        } catch (error) {
          if (error?.status === 503) return unavailableResponse(request, config);
          throw error;
        }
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
