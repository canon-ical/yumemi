// yumemi yumemi/auth ── 標準 HTML 全 13 画面レンダラ・SHA-256 CSP・二重押し防止 script・
// `?render=explicit` reCAPTCHA 単一ロード(spec-03 / spec-05)。
// 注意: src/**/*.mjs の文字列リテラルに日本語文字を入れない(yumemi_019_english_test)。
// すべての表示文面は config.texts.<snake_case> から受け取る。

export const SENDING_INLINE_SCRIPT =
  "(function(){var overlay=document.getElementById('sending');if(!overlay)return;var note=overlay.querySelector('.sending-note'),main=document.querySelector('main'),active=null,timer=null;var release=function(){if(timer){clearTimeout(timer);timer=null;}overlay.hidden=true;if(main)main.inert=false;active=null;};window.yumemiSendingRelease=release;document.addEventListener('submit',function(event){if(active){event.preventDefault();event.stopImmediatePropagation();return;}var action=event.target.getAttribute('action')||'';active=event.target;if(note)note.hidden=!(action==='/auth/phone'||action==='/auth/phone/resend');overlay.hidden=false;if(main)main.inert=true;timer=setTimeout(release,30000);},true);window.addEventListener('pageshow',release);})();";

export const RECAPTCHA_INLINE_SCRIPT =
  "(function(){var ready=function(fn){if(window.grecaptcha&&typeof window.grecaptcha.ready==='function')window.grecaptcha.ready(fn);};window.addEventListener('load',function(){ready(function(){document.querySelectorAll('.yumemi-human-recaptcha[data-sitekey]').forEach(function(el){if(el.dataset.rendered)return;el.dataset.rendered='1';grecaptcha.render(el,{sitekey:el.dataset.sitekey});});});});document.querySelectorAll('form[data-recaptcha]').forEach(function(form){var widget,watch,done=false;var stop=function(){if(watch){clearInterval(watch);watch=null;}};var release=function(){stop();if(window.yumemiSendingRelease)window.yumemiSendingRelease();};var watchChallenge=function(){var shown=false,hiddenAt=0;stop();watch=setInterval(function(){var frame=document.querySelector('iframe[src*=\"/recaptcha/api2/bframe\"]');var visible=!!frame&&getComputedStyle(frame).visibility==='visible';if(visible){shown=true;hiddenAt=0;}else if(shown){if(!hiddenAt)hiddenAt=Date.now();else if(!done&&Date.now()-hiddenAt>1500)release();}},300);};form.addEventListener('submit',function(event){if(!window.grecaptcha||typeof window.grecaptcha.ready!=='function')return;event.preventDefault();done=false;grecaptcha.ready(function(){try{if(widget===undefined){var slot=document.createElement('div');form.appendChild(slot);widget=grecaptcha.render(slot,{sitekey:form.dataset.recaptcha,size:'invisible',callback:function(token){done=true;stop();form.elements.recaptcha.value=token;form.submit();},'error-callback':release,'expired-callback':release});}else grecaptcha.reset(widget);grecaptcha.execute(widget);watchChallenge();}catch(e){release();}});});});})();";

export const SENDING_SCRIPT_SRC = "'sha256-lOYoQk9S0smta7Z5cCD07yU+Plm+YtkLw4SDbgsJA8Y='";
export const RECAPTCHA_SCRIPT_SRC = "'sha256-V1MZLDNeDoqE2X0Des031tn6/nWyllWAMlrtx5qWLdQ='";

const TURNSTILE_HOST = 'https://challenges.cloudflare.com';
const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
const RECAPTCHA_API_SCRIPT_URL = 'https://www.google.com/recaptcha/api.js?render=explicit';
const RECAPTCHA_SCRIPT_HOSTS = 'https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/';
const RECAPTCHA_FRAME_HOSTS = 'https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/';
const RECAPTCHA_CONNECT_HOSTS = 'https://www.google.com/recaptcha/';
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1'];
// Upstream OAuth origins: the start routes answer 303 to these, and CSP form-action covers redirects.
const GOOGLE_AUTH_ORIGIN = 'https://accounts.google.com';
const GITHUB_AUTH_ORIGIN = 'https://github.com';

// U+300C / U+300D bracket characters constructed via code points to keep source ASCII-only.
const OPEN_CORNER_BRACKET = String.fromCharCode(0x300c);
const CLOSE_CORNER_BRACKET = String.fromCharCode(0x300d);

export const GET_DISALLOWED_PATHS = new Set([
  '/auth/reset/password',
  '/auth/phone/verify',
  '/auth/verify/resend',
  '/auth/reset/resend',
  '/auth/phone/resend',
]);

export function isGetDisallowedPath(pathname) {
  return GET_DISALLOWED_PATHS.has(pathname);
}

export function handleDisallowedGet(request, url) {
  if (request.method === 'GET' && isGetDisallowedPath(url.pathname)) {
    return Response.json(
      { code: 'not_found' },
      { status: 404, headers: { 'cache-control': 'no-store' } },
    );
  }
  return null;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function replaceVars(template, vars) {
  let out = String(template ?? '');
  for (const [key, val] of Object.entries(vars)) {
    out = out.replaceAll(`{${key}}`, String(val ?? ''));
  }
  return out;
}

function replaceVarsHtml(template, vars) {
  const escaped = escapeHtml(template);
  let out = escaped;
  for (const [key, rawHtml] of Object.entries(vars)) {
    out = out.replaceAll(`{${key}}`, String(rawHtml ?? ''));
  }
  return out;
}

export function firstPartyFormOrigins(target, config) {
  const origins = [];
  for (const hostEnv of config?.faceHostEnvs ?? []) {
    const host = target.vars(hostEnv);
    if (typeof host === 'string' && host.trim()) {
      const origin = `https://${host.trim()}`;
      if (!origins.includes(origin)) origins.push(origin);
    }
  }
  return origins;
}

function uniqueStrings(list) {
  const out = [];
  for (const item of list) {
    if (typeof item === 'string' && item && !out.includes(item)) out.push(item);
  }
  return out;
}

export function buildPageHeaders({
  styleSrc,
  sendingScriptSrc = SENDING_SCRIPT_SRC,
  recaptchaScriptSrc = RECAPTCHA_SCRIPT_SRC,
  hasForm = true,
  useTurnstile = false,
  useRecaptcha = false,
  formActionOrigins = [],
} = {}) {
  const scriptParts = [];
  const frameParts = [];
  const connectParts = [];

  if (useTurnstile) {
    scriptParts.push(TURNSTILE_HOST);
    frameParts.push(TURNSTILE_HOST);
    connectParts.push(TURNSTILE_HOST);
  }
  if (hasForm) {
    scriptParts.push(sendingScriptSrc);
  }
  if (useRecaptcha) {
    scriptParts.push(recaptchaScriptSrc, RECAPTCHA_SCRIPT_HOSTS);
    frameParts.push(RECAPTCHA_FRAME_HOSTS);
    connectParts.push(RECAPTCHA_CONNECT_HOSTS);
  }

  const formActions = ["'self'", ...uniqueStrings(formActionOrigins)].join(' ');
  const directives = [
    "default-src 'none'",
    ...(scriptParts.length ? [`script-src ${scriptParts.join(' ')}`] : []),
    ...(frameParts.length ? [`frame-src ${frameParts.join(' ')}`] : []),
    ...(connectParts.length ? [`connect-src ${connectParts.join(' ')}`] : []),
    ...(styleSrc ? [`style-src ${styleSrc}`] : []),
    "img-src 'self'",
    `form-action ${formActions}`,
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ];

  return {
    'cache-control': 'no-store',
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': directives.join('; '),
    'referrer-policy': 'same-origin',
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
  };
}

function isLoopbackOnly(uris) {
  return (
    Array.isArray(uris) &&
    uris.length > 0 &&
    uris.every((u) => {
      try {
        const parsed = new URL(u);
        return parsed.protocol === 'http:' && LOOPBACK_HOSTS.includes(parsed.hostname);
      } catch {
        return false;
      }
    })
  );
}

function buildDenyUrl(issuer, redirectUri, state) {
  const url = new URL(redirectUri);
  url.searchParams.set('error', 'access_denied');
  if (typeof state === 'string' && state.length > 0) {
    url.searchParams.set('state', state);
  }
  if (typeof issuer === 'string' && issuer.length > 0) {
    url.searchParams.set('iss', issuer);
  }
  return url.toString();
}

function linkWithRedirect(path, redirectUri) {
  if (typeof redirectUri === 'string' && redirectUri.length > 0) {
    return `${path}?redirect_uri=${encodeURIComponent(redirectUri)}`;
  }
  return path;
}

function hiddenInput(name, value) {
  return `<input type="hidden" name="${escapeAttr(name)}" value="${escapeAttr(value ?? '')}">`;
}

function passwordPolicyAttrs(policy, texts) {
  const minLength = Number.isInteger(policy?.minLength) ? policy.minLength : 6;
  const maxLength = Number.isInteger(policy?.maxLength) ? policy.maxLength : 256;
  const requireBoth = Boolean(policy?.requireLetterAndDigit);
  const hint = texts?.password_hint ?? '';
  let patternAttr = '';
  let titleAttr = '';
  let hintHtml = '';
  if (requireBoth) {
    patternAttr = ` pattern="(?=.*[A-Za-z])(?=.*[0-9]).{${minLength},${maxLength}}"`;
    if (hint) {
      titleAttr = ` title="${escapeAttr(hint)}"`;
      hintHtml = `<span class="hint">${escapeHtml(hint)}</span>`;
    }
  } else if (minLength > 1) {
    patternAttr = ` pattern=".{${minLength},${maxLength}}"`;
  }
  return {
    attrs: ` minlength="${minLength}" maxlength="${maxLength}"${patternAttr}${titleAttr}`,
    hintHtml,
  };
}

function renderHumanWidget(humanCheck, gate) {
  if (!humanCheck || !humanCheck.siteKey) return { html: '', useTurnstile: false, useRecaptcha: false };
  const on = Array.isArray(humanCheck.on) ? humanCheck.on : [];
  if (!on.includes(gate)) return { html: '', useTurnstile: false, useRecaptcha: false };
  if (humanCheck.provider === 'turnstile') {
    return {
      html: `<div class="cf-turnstile" data-sitekey="${escapeAttr(humanCheck.siteKey)}"></div>`,
      useTurnstile: true,
      useRecaptcha: false,
    };
  }
  if (humanCheck.provider === 'recaptcha') {
    return {
      html: `<div class="yumemi-human-recaptcha" data-sitekey="${escapeAttr(humanCheck.siteKey)}"></div>`,
      useTurnstile: false,
      useRecaptcha: true,
    };
  }
  return { html: '', useTurnstile: false, useRecaptcha: false };
}

function resolveReasonBanner(texts, reasonKey) {
  if (typeof reasonKey !== 'string' || !reasonKey) return null;
  const reasons = Array.isArray(texts?.reasons) ? texts.reasons : [];
  return reasons.find((item) => item && item.key === reasonKey) ?? null;
}

function isLinkHidden(hideLinks, targetPath) {
  if (!Array.isArray(hideLinks) || hideLinks.length === 0) return false;
  if (targetPath === '/auth/reset' || targetPath === '/auth/reset/request') {
    return hideLinks.includes('/auth/reset') || hideLinks.includes('/auth/reset/request');
  }
  return hideLinks.includes(targetPath);
}

function resolveDoneNotice(screen, doneKey, texts) {
  if (typeof doneKey !== 'string' || !doneKey) return '';
  if (screen === 'sign-in' && doneKey === 'reset') return texts?.notice_password_reset ?? '';
  if ((screen === 'verify' || screen === 'reset-code') && doneKey === 'resend') {
    return texts?.notice_code_resent ?? '';
  }
  if (screen === 'link' && doneKey === 'linked') return texts?.notice_linked ?? '';
  if (screen === 'link' && doneKey === 'unlinked') return texts?.notice_unlinked ?? '';
  return '';
}

// Own-property lookup so keys like `constructor` / `toString` never resolve to Object.prototype members.
function ownString(table, key) {
  if (!table || typeof table !== 'object' || typeof key !== 'string') return undefined;
  if (!Object.prototype.hasOwnProperty.call(table, key)) return undefined;
  const value = table[key];
  return typeof value === 'string' ? value : undefined;
}

function formatSubject(subject, texts) {
  const kindLabel = ownString(texts?.subject_labels, subject?.kind);
  const name = typeof subject?.name === 'string' && subject.name.length > 0 ? subject.name : '';
  if (kindLabel) {
    return name ? `${kindLabel}${OPEN_CORNER_BRACKET}${name}${CLOSE_CORNER_BRACKET}` : kindLabel;
  }
  return name || String(subject?.kind ?? '');
}

function brandHeaderOf(config) {
  if (config?.ui?.brandHeaderHtml) return config.ui.brandHeaderHtml;
  const name = config?.brand?.name ?? '';
  return `<header class="band"><span class="brand-title">${escapeHtml(name)}</span></header>`;
}

function renderDocument({
  config,
  title,
  screen,
  bodyHtml,
  hasForm = true,
  useTurnstile = false,
  useRecaptcha = false,
  formActionOrigins = [],
  status = 200,
}) {
  const texts = config?.texts ?? {};
  const lang = texts.lang || 'ja';
  const brandName = config?.brand?.name ?? '';
  const pageCss = config?.ui?.pageCss ?? '';
  const styleSrc = config?.ui?.styleSrc ?? '';
  const sendingScriptSrc = config?.ui?.sendingScriptSrc ?? SENDING_SCRIPT_SRC;
  const recaptchaScriptSrc = config?.ui?.recaptchaScriptSrc ?? RECAPTCHA_SCRIPT_SRC;

  const pageTitle = title ? `${title} - ${brandName}` : brandName;
  const styleTag = `<style>${pageCss}</style>`;

  const externalScripts = [];
  if (useTurnstile) {
    externalScripts.push(`<script src="${TURNSTILE_SCRIPT_URL}" async defer></script>`);
  }
  if (useRecaptcha) {
    externalScripts.push(`<script src="${RECAPTCHA_API_SCRIPT_URL}" async defer></script>`);
  }

  const sendingHtml = hasForm
    ? `<div id="sending" class="sending" hidden role="status" aria-live="polite"><div class="sending-box"><span class="sending-spin" aria-hidden="true"></span><p class="sending-title">${escapeHtml(texts.sending_title)}</p><p class="sending-note" hidden>${escapeHtml(texts.sending_sms_note)}</p></div></div><script>${SENDING_INLINE_SCRIPT}</script>`
    : '';
  const recaptchaInline = useRecaptcha ? `<script>${RECAPTCHA_INLINE_SCRIPT}</script>` : '';

  const html =
    `<!doctype html><html lang="${escapeAttr(lang)}"><head>` +
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${escapeHtml(pageTitle)}</title>${styleTag}</head>` +
    `<body>${brandHeaderOf(config)}<main class="content" data-screen="${escapeAttr(screen)}">${bodyHtml}</main>` +
    `${sendingHtml}${externalScripts.join('')}${recaptchaInline}</body></html>`;

  const headers = buildPageHeaders({
    styleSrc,
    sendingScriptSrc,
    recaptchaScriptSrc,
    hasForm,
    useTurnstile,
    useRecaptcha,
    formActionOrigins,
  });

  return { status, headers, html };
}

function footerNoteHtml(screen, texts) {
  if (screen === 'mail-stop') return '';
  const note = texts?.footer_note;
  if (typeof note !== 'string' || note.length === 0) return '';
  return `<p class="age">${escapeHtml(note)}</p>`;
}

function errorHtml(error) {
  if (!error) return '';
  if (typeof error === 'object' && error.html) {
    return `<p role="alert" class="error">${error.html}</p>`;
  }
  return `<p role="alert" class="error">${escapeHtml(error)}</p>`;
}

function noticeHtml(message) {
  if (!message) return '';
  return `<p role="status" class="notice">${escapeHtml(message)}</p>`;
}

export function renderErrorPage({
  config,
  status = 400,
  title,
  message,
  screen = 'error',
  extraHtml = '',
  formActionOrigins = [],
}) {
  const texts = config?.texts ?? {};
  const heading = title ?? texts.error_unavailable_title ?? '';
  const body =
    `<h1>${escapeHtml(heading)}</h1>` +
    (message ? `<p role="alert" class="error">${escapeHtml(message)}</p>` : '') +
    footerNoteHtml(screen, texts) +
    extraHtml;
  return renderDocument({
    config,
    title: heading,
    screen,
    bodyHtml: body,
    hasForm: false,
    useTurnstile: false,
    useRecaptcha: false,
    formActionOrigins,
    status,
  });
}

export function renderPage(screen, config, state = {}) {
  const texts = config?.texts ?? {};
  const brandName = config?.brand?.name ?? '';
  const redirectUri = typeof state.redirectUri === 'string' ? state.redirectUri : '';
  const formActionOrigins = Array.isArray(state.formActionOrigins) ? state.formActionOrigins : [];
  const humanCheck = state.humanCheck ?? null;
  const firebaseSiteKey =
    typeof state.firebaseSiteKey === 'string' && state.firebaseSiteKey.length > 0
      ? state.firebaseSiteKey
      : '';
  const methods = config?.methods ?? {};
  const passwordPolicy = methods.password ?? null;
  const hasPassword = passwordPolicy !== null && passwordPolicy !== undefined;
  const hasGoogle = Boolean(methods.google);
  const hasGitHub = Boolean(methods.github);
  const status = state.status ?? 200;

  let title = '';
  let body = '';
  let hasForm = true;
  let useTurnstile = false;
  let useRecaptcha = false;
  let effectiveFormOrigins = formActionOrigins;

  const trackWidget = (widget) => {
    if (widget.useTurnstile) useTurnstile = true;
    if (widget.useRecaptcha) useRecaptcha = true;
    return widget.html;
  };

  if (screen === 'sign-up') {
    title = texts.sign_up_title ?? '';
    const pw = passwordPolicyAttrs(passwordPolicy, texts);
    const widget = trackWidget(renderHumanWidget(humanCheck, 'sign_up'));
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      footerNoteHtml(screen, texts) +
      errorHtml(state.error) +
      `<form method="post" action="/auth/sign-up">` +
      `<div class="field"><label for="email">${escapeHtml(texts.email_label)}</label>` +
      `<input id="email" name="email" type="email" autocomplete="email" required value="${escapeAttr(state.email ?? '')}"></div>` +
      `<div class="field"><label for="password">${escapeHtml(texts.password_label)}</label>` +
      `<input id="password" name="password" type="password" autocomplete="new-password" required${pw.attrs}>${pw.hintHtml}</div>` +
      hiddenInput('redirect_uri', redirectUri) +
      widget +
      `<p class="submit"><button type="submit">${escapeHtml(texts.sign_up_submit)}</button></p>` +
      `</form>` +
      `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/sign-in', redirectUri))}">${escapeHtml(texts.sign_up_to_sign_in)}</a></p>`;
  } else if (screen === 'sign-in') {
    title = texts.sign_in_title ?? '';
    const reasonBanner = resolveReasonBanner(texts, state.reason);
    const doneMessage = resolveDoneNotice(screen, state.done, texts);
    const leadHtml = texts.sign_in_lead ? `<p>${escapeHtml(texts.sign_in_lead)}</p>` : '';
    const bannerHtml = state.error
      ? errorHtml(state.error)
      : reasonBanner
        ? errorHtml(reasonBanner.message)
        : '';
    const hideLinks = reasonBanner?.hide_links ?? [];
    const parts = [
      `<h1>${escapeHtml(title)}</h1>`,
      leadHtml,
      footerNoteHtml(screen, texts),
      noticeHtml(doneMessage),
      bannerHtml,
    ];
    if (hasPassword) {
      const widget = trackWidget(renderHumanWidget(humanCheck, 'sign_in'));
      parts.push(
        `<form method="post" action="/auth/sign-in">` +
          `<div class="field"><label for="email">${escapeHtml(texts.email_label)}</label>` +
          `<input id="email" name="email" type="email" autocomplete="email" required value="${escapeAttr(state.email ?? '')}"></div>` +
          `<div class="field"><label for="password">${escapeHtml(texts.password_label)}</label>` +
          `<input id="password" name="password" type="password" autocomplete="current-password" required></div>` +
          hiddenInput('redirect_uri', redirectUri) +
          widget +
          `<p class="submit"><button type="submit">${escapeHtml(texts.sign_in_submit)}</button></p>` +
          `</form>`,
      );
    }
    if (hasPassword && (hasGoogle || hasGitHub)) {
      parts.push('<hr class="divider">');
    }
    if (hasGoogle) {
      parts.push(
        `<form method="post" action="/auth/upstream/google/start">` +
          hiddenInput('redirect_uri', redirectUri) +
          `<p class="submit submit-secondary"><button type="submit">${escapeHtml(texts.sign_in_with_google)}</button></p>` +
          `</form>`,
      );
    }
    if (hasGitHub) {
      parts.push(
        `<form method="post" action="/auth/upstream/github/start">` +
          hiddenInput('redirect_uri', redirectUri) +
          `<p class="submit submit-secondary"><button type="submit">${escapeHtml(texts.sign_in_with_github)}</button></p>` +
          `</form>`,
      );
    }
    if (hasPassword) {
      if (!isLinkHidden(hideLinks, '/auth/sign-up')) {
        parts.push(
          `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/sign-up', redirectUri))}">${escapeHtml(texts.sign_in_to_sign_up)}</a></p>`,
        );
      }
      if (!isLinkHidden(hideLinks, '/auth/reset')) {
        parts.push(
          `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/reset', redirectUri))}">${escapeHtml(texts.sign_in_to_reset)}</a></p>`,
        );
      }
    }
    hasForm = hasPassword || hasGoogle || hasGitHub;
    effectiveFormOrigins = uniqueStrings([
      ...formActionOrigins,
      ...(hasGoogle ? [GOOGLE_AUTH_ORIGIN] : []),
      ...(hasGitHub ? [GITHUB_AUTH_ORIGIN] : []),
    ]);
    body = parts.join('');
  } else if (screen === 'sign-out') {
    title = texts.sign_out_title ?? '';
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      footerNoteHtml(screen, texts) +
      errorHtml(state.error) +
      `<form method="post" action="/auth/sign-out">` +
      hiddenInput('redirect_uri', redirectUri) +
      `<p class="submit"><button type="submit">${escapeHtml(texts.sign_out_submit)}</button></p>` +
      `</form>`;
  } else if (screen === 'verify') {
    title = texts.verify_title ?? '';
    const doneMessage = resolveDoneNotice(screen, state.done, texts);
    const widget = trackWidget(renderHumanWidget(humanCheck, 'verify_resend'));
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      `<p>${escapeHtml(texts.verify_lead)}</p>` +
      footerNoteHtml(screen, texts) +
      noticeHtml(doneMessage) +
      errorHtml(state.error) +
      `<form method="post" action="/auth/verify">` +
      `<div class="field"><label for="code">${escapeHtml(texts.code_label)}</label>` +
      `<input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" required></div>` +
      hiddenInput('ticket', state.ticket ?? '') +
      hiddenInput('redirect_uri', redirectUri) +
      `<p class="submit"><button type="submit">${escapeHtml(texts.verify_submit)}</button></p>` +
      `</form>` +
      `<form method="post" action="/auth/verify/resend">` +
      hiddenInput('ticket', state.ticket ?? '') +
      hiddenInput('redirect_uri', redirectUri) +
      widget +
      `<p class="submit submit-secondary"><button type="submit">${escapeHtml(texts.resend_submit)}</button></p>` +
      `</form>` +
      `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/sign-in', redirectUri))}">${escapeHtml(texts.back_to_sign_in)}</a></p>`;
  } else if (screen === 'reset') {
    title = texts.reset_request_title ?? '';
    const actionPath =
      state.actionPath === '/auth/reset/request' ? '/auth/reset/request' : '/auth/reset';
    const widget = trackWidget(renderHumanWidget(humanCheck, 'reset_request'));
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      `<p>${escapeHtml(texts.reset_request_lead)}</p>` +
      footerNoteHtml(screen, texts) +
      errorHtml(state.error) +
      `<form method="post" action="${escapeAttr(actionPath)}">` +
      `<div class="field"><label for="email">${escapeHtml(texts.email_label)}</label>` +
      `<input id="email" name="email" type="email" autocomplete="email" required value="${escapeAttr(state.email ?? '')}"></div>` +
      hiddenInput('redirect_uri', redirectUri) +
      widget +
      `<p class="submit"><button type="submit">${escapeHtml(texts.reset_request_submit)}</button></p>` +
      `</form>` +
      `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/sign-in', redirectUri))}">${escapeHtml(texts.back_to_sign_in)}</a></p>`;
  } else if (screen === 'reset-code') {
    title = texts.reset_code_title ?? '';
    const doneMessage = resolveDoneNotice(screen, state.done, texts);
    const widget = trackWidget(renderHumanWidget(humanCheck, 'reset_resend'));
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      `<p>${escapeHtml(texts.reset_code_lead)}</p>` +
      footerNoteHtml(screen, texts) +
      noticeHtml(doneMessage) +
      errorHtml(state.error) +
      `<form method="post" action="/auth/reset/code">` +
      `<div class="field"><label for="code">${escapeHtml(texts.code_label)}</label>` +
      `<input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" required></div>` +
      hiddenInput('ticket', state.ticket ?? '') +
      hiddenInput('redirect_uri', redirectUri) +
      `<p class="submit"><button type="submit">${escapeHtml(texts.reset_code_submit)}</button></p>` +
      `</form>` +
      `<form method="post" action="/auth/reset/resend">` +
      hiddenInput('ticket', state.ticket ?? '') +
      hiddenInput('redirect_uri', redirectUri) +
      widget +
      `<p class="submit submit-secondary"><button type="submit">${escapeHtml(texts.resend_submit)}</button></p>` +
      `</form>` +
      `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/reset', redirectUri))}">${escapeHtml(texts.reset_code_to_request)}</a></p>` +
      `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/sign-in', redirectUri))}">${escapeHtml(texts.back_to_sign_in)}</a></p>`;
  } else if (screen === 'reset-password') {
    title = texts.reset_password_title ?? '';
    const pw = passwordPolicyAttrs(passwordPolicy, texts);
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      footerNoteHtml(screen, texts) +
      errorHtml(state.error) +
      `<form method="post" action="/auth/reset/password">` +
      `<div class="field"><label for="password">${escapeHtml(texts.new_password_label)}</label>` +
      `<input id="password" name="password" type="password" autocomplete="new-password" required${pw.attrs}>${pw.hintHtml}</div>` +
      hiddenInput('ticket', state.ticket ?? '') +
      hiddenInput('redirect_uri', redirectUri) +
      `<p class="submit"><button type="submit">${escapeHtml(texts.reset_password_submit)}</button></p>` +
      `</form>` +
      `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/sign-in', redirectUri))}">${escapeHtml(texts.back_to_sign_in)}</a></p>`;
  } else if (screen === 'password') {
    title = texts.change_password_title ?? '';
    if (state.done === true) {
      hasForm = false;
      // The caller passes the resolved return target (resolveReturnTarget); the raw redirect_uri is never an href.
      const backHref = state.backUrl || '/';
      body =
        `<h1>${escapeHtml(title)}</h1>` +
        footerNoteHtml(screen, texts) +
        noticeHtml(texts.change_password_done) +
        `<p class="link"><a href="${escapeAttr(backHref)}">${escapeHtml(texts.back_to_app)}</a></p>`;
    } else {
      const pw = passwordPolicyAttrs(passwordPolicy, texts);
      body =
        `<h1>${escapeHtml(title)}</h1>` +
        footerNoteHtml(screen, texts) +
        errorHtml(state.error) +
        `<form method="post" action="/auth/password">` +
        `<div class="field"><label for="old_password">${escapeHtml(texts.old_password_label)}</label>` +
        `<input id="old_password" name="old_password" type="password" autocomplete="current-password" required></div>` +
        `<div class="field"><label for="password">${escapeHtml(texts.new_password_label)}</label>` +
        `<input id="password" name="password" type="password" autocomplete="new-password" required${pw.attrs}>${pw.hintHtml}</div>` +
        hiddenInput('redirect_uri', redirectUri) +
        `<p class="submit"><button type="submit">${escapeHtml(texts.change_password_submit)}</button></p>` +
        `</form>`;
    }
  } else if (screen === 'mail-stop') {
    // footer_note must NEVER be rendered on /auth/mail/stop.
    title = texts.mail_stop_title ?? '';
    if (state.done === true) {
      hasForm = false;
      body = `<h1>${escapeHtml(title)}</h1>` + noticeHtml(texts.mail_stop_done);
    } else {
      const lead = replaceVars(texts.mail_stop_lead, { brand: brandName });
      body =
        `<h1>${escapeHtml(title)}</h1>` +
        `<p>${escapeHtml(lead)}</p>` +
        errorHtml(state.error) +
        `<form method="post" action="/auth/mail/stop">` +
        hiddenInput('t', state.t ?? '') +
        `<p class="submit"><button type="submit">${escapeHtml(texts.mail_stop_submit)}</button></p>` +
        `</form>`;
    }
  } else if (screen === 'phone') {
    title = texts.phone_title ?? '';
    const widget = trackWidget(renderHumanWidget(humanCheck, 'phone_send'));
    if (firebaseSiteKey) useRecaptcha = true;
    const recaptchaAttr = firebaseSiteKey ? ` data-recaptcha="${escapeAttr(firebaseSiteKey)}"` : '';
    const legalHtml = texts.recaptcha_legal_html
      ? `<p class="fine">${texts.recaptcha_legal_html}</p>`
      : '';
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      `<p>${escapeHtml(texts.phone_lead)}</p>` +
      footerNoteHtml(screen, texts) +
      errorHtml(state.error) +
      `<form method="post" action="/auth/phone"${recaptchaAttr}>` +
      `<div class="field"><label for="phone">${escapeHtml(texts.phone_label)}</label>` +
      `<input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required value="${escapeAttr(state.phone ?? '')}"></div>` +
      hiddenInput('redirect_uri', redirectUri) +
      hiddenInput('recaptcha', '') +
      widget +
      `<p class="submit"><button type="submit">${escapeHtml(texts.phone_submit)}</button></p>` +
      `</form>` +
      `<p class="fine">${escapeHtml(texts.phone_sms_note)}</p>` +
      legalHtml;
  } else if (screen === 'phone-verify') {
    title = texts.phone_title ?? '';
    const widget = trackWidget(renderHumanWidget(humanCheck, 'phone_resend'));
    if (firebaseSiteKey) useRecaptcha = true;
    const recaptchaAttr = firebaseSiteKey ? ` data-recaptcha="${escapeAttr(firebaseSiteKey)}"` : '';
    const legalHtml = texts.recaptcha_legal_html
      ? `<p class="fine">${texts.recaptcha_legal_html}</p>`
      : '';
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      `<p>${escapeHtml(texts.phone_verify_lead)}</p>` +
      footerNoteHtml(screen, texts) +
      errorHtml(state.error) +
      `<form method="post" action="/auth/phone/verify">` +
      `<div class="field"><label for="code">${escapeHtml(texts.code_label)}</label>` +
      `<input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" required></div>` +
      hiddenInput('ticket', state.ticket ?? '') +
      hiddenInput('phone', state.phone ?? '') +
      hiddenInput('sessionInfo', state.sessionInfo ?? '') +
      hiddenInput('redirect_uri', redirectUri) +
      `<p class="submit"><button type="submit">${escapeHtml(texts.phone_verify_submit)}</button></p>` +
      `</form>` +
      `<form method="post" action="/auth/phone/resend"${recaptchaAttr}>` +
      hiddenInput('ticket', state.ticket ?? '') +
      hiddenInput('phone', state.phone ?? '') +
      hiddenInput('sessionInfo', state.sessionInfo ?? '') +
      hiddenInput('redirect_uri', redirectUri) +
      hiddenInput('recaptcha', '') +
      widget +
      `<p class="submit submit-secondary"><button type="submit">${escapeHtml(texts.resend_submit)}</button></p>` +
      `</form>` +
      `<p class="link"><a href="${escapeAttr(linkWithRedirect('/auth/phone', redirectUri))}">${escapeHtml(texts.phone_back_to_input)}</a></p>` +
      legalHtml;
  } else if (screen === 'link') {
    title = texts.link_title ?? '';
    const doneMessage = resolveDoneNotice(screen, state.done, texts);
    const linked = state.linked ?? {};
    const methodCount =
      (hasPassword && state.hasPassword !== false ? 1 : 0) +
      (hasGoogle && linked.google ? 1 : 0) +
      (hasGitHub && linked.github ? 1 : 0);
    const canUnlink =
      typeof state.canUnlink === 'boolean' ? state.canUnlink : methodCount >= 2;
    const parts = [
      `<h1>${escapeHtml(title)}</h1>`,
      footerNoteHtml(screen, texts),
      noticeHtml(doneMessage),
      errorHtml(state.error),
    ];
    let emittedForm = false;
    const linkOrigins = [];
    const providers = [
      {
        enabled: hasGoogle,
        key: 'google',
        isLinked: Boolean(linked.google),
        authOrigin: GOOGLE_AUTH_ORIGIN,
        linkLabel: texts.link_google_submit,
        unlinkLabel: texts.unlink_google_submit,
      },
      {
        enabled: hasGitHub,
        key: 'github',
        isLinked: Boolean(linked.github),
        authOrigin: GITHUB_AUTH_ORIGIN,
        linkLabel: texts.link_github_submit,
        unlinkLabel: texts.unlink_github_submit,
      },
    ];
    for (const provider of providers) {
      if (!provider.enabled) continue;
      if (!provider.isLinked) {
        emittedForm = true;
        linkOrigins.push(provider.authOrigin);
        parts.push(
          `<form method="post" action="/auth/link/${provider.key}/start">` +
            hiddenInput('redirect_uri', redirectUri) +
            `<p class="submit submit-secondary"><button type="submit">${escapeHtml(provider.linkLabel)}</button></p>` +
            `</form>`,
        );
      } else if (canUnlink) {
        emittedForm = true;
        parts.push(
          `<form method="post" action="/auth/unlink/${provider.key}">` +
            hiddenInput('redirect_uri', redirectUri) +
            `<p class="submit submit-secondary"><button type="submit">${escapeHtml(provider.unlinkLabel)}</button></p>` +
            `</form>`,
        );
      }
    }
    // The caller passes the resolved return target (resolveReturnTarget); the raw redirect_uri is never an href.
    const backHref = state.target || state.backUrl || '/';
    parts.push(
      `<p class="link"><a href="${escapeAttr(backHref)}">${escapeHtml(texts.back_to_app)}</a></p>`,
    );
    hasForm = emittedForm;
    effectiveFormOrigins = uniqueStrings([...formActionOrigins, ...linkOrigins]);
    body = parts.join('');
  } else if (screen === 'oauth-consent') {
    title = replaceVars(texts.consent_title ?? '', { brand: brandName });
    const client = state.client ?? {};
    const clientName = client.name ?? '';
    const entry = state.entry ?? '';
    const entryLabel = ownString(texts.entry_labels, entry) ?? entry;
    const capabilityTemplate =
      ownString(texts.entry_capabilities, entry) ?? texts.consent_default_can ?? '';
    const capabilityText = replaceVars(capabilityTemplate, { entry: entryLabel, brand: brandName });
    const redirectHost = (() => {
      try {
        return new URL(redirectUri).host;
      } catch {
        return '';
      }
    })();
    const redirectOrigin = (() => {
      try {
        return new URL(redirectUri).origin;
      } catch {
        return '';
      }
    })();
    effectiveFormOrigins = uniqueStrings([
      ...formActionOrigins,
      ...(redirectOrigin ? [redirectOrigin] : []),
    ]);
    const subjects = Array.isArray(state.subjects) ? state.subjects : [];
    const leadHtml = replaceVarsHtml(texts.consent_lead ?? '', {
      brand: escapeHtml(brandName),
      client: `<strong>${escapeHtml(clientName)}</strong>`,
      host: escapeHtml(redirectHost),
      entry: escapeHtml(entryLabel),
    });
    const subjectSummary =
      subjects.length === 1
        ? escapeHtml(formatSubject(subjects[0], texts))
        : escapeHtml(texts.consent_choose_below ?? '');
    const loopbackHtml = isLoopbackOnly(client.redirect_uris)
      ? `<p class="notice">${escapeHtml(texts.consent_loopback_warning)}</p>`
      : '';
    const forms = subjects.map((subject) => {
      const label =
        subjects.length === 1
          ? texts.consent_allow_one
          : replaceVars(texts.consent_allow_as ?? '', { subject: formatSubject(subject, texts) });
      return (
        `<form method="post" action="/oauth/authorize">` +
        hiddenInput('response_type', 'code') +
        hiddenInput('client_id', client.id ?? state.clientId ?? '') +
        hiddenInput('redirect_uri', redirectUri) +
        hiddenInput('state', state.oauthState ?? state.state ?? '') +
        hiddenInput('code_challenge', state.codeChallenge ?? '') +
        hiddenInput('code_challenge_method', 'S256') +
        hiddenInput('resource', state.resource ?? '') +
        hiddenInput('subject_kind', subject.kind ?? '') +
        hiddenInput('subject_id', subject.id ?? '') +
        `<p class="submit"><button type="submit">${escapeHtml(label)}</button></p>` +
        `</form>`
      );
    });
    const denyUrl = redirectUri
      ? buildDenyUrl(state.issuer ?? '', redirectUri, state.oauthState ?? state.state ?? '')
      : '#';
    hasForm = forms.length > 0;
    body =
      `<h1>${escapeHtml(title)}</h1>` +
      `<p>${leadHtml}</p>` +
      footerNoteHtml(screen, texts) +
      `<p class="notice">${escapeHtml(texts.consent_subject_label)}${subjectSummary}<br>${escapeHtml(capabilityText)}</p>` +
      loopbackHtml +
      `<p>${escapeHtml(texts.consent_revoke_note)}</p>` +
      `<p class="fine">${escapeHtml(texts.consent_unfamiliar_note)}</p>` +
      forms.join('') +
      `<p class="link"><a href="${escapeAttr(denyUrl)}">${escapeHtml(texts.consent_deny)}</a></p>`;
  } else {
    throw new Error(`unknown auth screen: ${screen}`);
  }

  return renderDocument({
    config,
    title,
    screen,
    bodyHtml: body,
    hasForm,
    useTurnstile,
    useRecaptcha,
    formActionOrigins: effectiveFormOrigins,
    status,
  });
}
