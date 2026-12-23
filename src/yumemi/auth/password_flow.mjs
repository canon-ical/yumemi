// yumemi yumemi/auth ── パスワード認証・確認コード・再設定・パスワード変更・配信停止・whoami(spec-03 / spec-04)。
// 注意: src/**/*.mjs の文字列リテラルに日本語文字を入れない(yumemi_019_english_test)。
// すべてのエラー応答から guard.mjs 内部 reason および mail.mjs cause を排除する(F8 P1-1 / P1-2)。
import { resolveReturnTarget } from './config.mjs';
import {
  decryptEmail,
  emailHmac,
  encryptEmail,
  randomHex,
  sha256Hex,
  ticketCodeHmac,
  timingSafeEqualString,
} from './crypto.mjs';
import {
  countEmailHit,
  mailClosedError,
  mailFuseOpen,
  resolveHumanWidgetConfig,
  verifyHumanCheck,
} from './guard.mjs';
import { renderCodeMail, verifyMailStopToken } from './mail.mjs';
import {
  needsRehash,
  validateNewPassword,
  validatePasswordInput,
} from './password_shared.mjs';
import { ensureRevokeFlushed, pushPendingRevoke } from './revoke.mjs';
import { plausibleViewerHost, resolveViewerDomain } from './viewer.mjs';
import {
  appendCookies,
  buildVerifyCookie,
  clearVerifyCookie,
  getCookie,
  issueBrowserAndAppSession,
  resolveBrowser,
  revokeCurrentBrowser,
  VERIFY_COOKIE,
  VERIFY_COOKIE_MAX_AGE,
} from './browser.mjs';
import {
  firstPartyFormOrigins,
  handleDisallowedGet,
  renderErrorPage,
  renderPage,
} from './ui.mjs';

const EMAIL_PATTERN = /^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+\.[^\s@\u0000-\u001f\u007f]+$/;
const TICKET_PATTERN = /^[0-9a-f]{64}$/;
const SIX_DIGITS_PATTERN = /^[0-9]{6}$/;
const INITIAL_CODE_SEPS = /[\s\-\u2010\u2011\u2012\u2013\u2014\u2015\u2212\u30fc]/g;

const fail = (status, code, extra = {}) =>
  Object.assign(new Error(code), { status, code, ...extra });

function isJsonRequest(request) {
  return (request.headers.get('content-type') ?? '').toLowerCase().includes('application/json');
}

function isFormPost(request) {
  return request.method === 'POST' && !isJsonRequest(request);
}

function jsonResponse(body, status = 200, cookies = []) {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  appendCookies(headers, cookies);
  return new Response(JSON.stringify(body), { status, headers });
}

function htmlResponse(rendered, cookies = []) {
  const headers = new Headers(rendered.headers);
  appendCookies(headers, cookies);
  return new Response(rendered.html, { status: rendered.status, headers });
}

function redirectResponse(location, cookies = []) {
  const headers = new Headers({
    location,
    'cache-control': 'no-store',
  });
  appendCookies(headers, cookies);
  return new Response(null, { status: 303, headers });
}

async function readInput(request) {
  if (isJsonRequest(request)) {
    let data;
    try {
      data = await request.json();
    } catch {
      throw fail(400, 'invalid_argument', { field: 'body' });
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw fail(400, 'invalid_argument', { field: 'body' });
    }
    return data;
  }
  try {
    const form = await request.formData();
    const out = {};
    for (const [k, v] of form.entries()) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    throw fail(400, 'invalid_argument', { field: 'body' });
  }
}

export function normalizeEmail(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export function validateEmail(raw) {
  const email = normalizeEmail(raw);
  if (email.length < 3 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw fail(400, 'invalid_argument', { field: 'email' });
  }
  return email;
}

export function normalizeCode(raw) {
  if (typeof raw !== 'string') throw fail(400, 'invalid_argument', { field: 'code' });
  const normalized = raw.normalize('NFKC').replace(/\s+/g, '');
  if (!SIX_DIGITS_PATTERN.test(normalized)) {
    throw fail(400, 'invalid_argument', { field: 'code' });
  }
  return normalized;
}

export function normalizeInitialCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFKC').toUpperCase().replace(INITIAL_CODE_SEPS, '');
}

export function validateTicket(raw) {
  if (typeof raw !== 'string' || !TICKET_PATTERN.test(raw)) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }
  return raw;
}

function assertVerifyCookie(request, ticket) {
  const cookie = getCookie(request, VERIFY_COOKIE);
  if (!cookie || !TICKET_PATTERN.test(cookie) || !timingSafeEqualString(cookie, ticket)) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }
}

function generateSixDigitCode() {
  const buf = new Uint32Array(1);
  const limit = 0x100000000 - (0x100000000 % 1000000);
  let value;
  do {
    crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return String(value % 1000000).padStart(6, '0');
}

function readReturnInput(url, input) {
  const redirectUri =
    typeof input?.redirect_uri === 'string' && input.redirect_uri
      ? input.redirect_uri
      : url?.searchParams?.get('redirect_uri') ?? undefined;
  const returnPath =
    typeof input?.return === 'string' && input.return
      ? input.return
      : url?.searchParams?.get('return') ?? undefined;
  return { redirectUri, returnPath };
}

function carryQuery(resolvedTarget, extra = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  if (resolvedTarget) params.set('redirect_uri', resolvedTarget);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function hasValidEmail(target, config) {
  return Boolean(config?.mail);
}

function phoneRequired(target, config) {
  if (!config?.phone?.requiredEnv) return false;
  return target.vars(config.phone.requiredEnv) !== 'off';
}

function safeLogDeferred(op) {
  try {
    console.error(JSON.stringify({ yumemi: 'idp_deferred', op }));
  } catch {}
}

async function deferWork(target, op, workPromise) {
  const safe = Promise.resolve(workPromise).catch(() => {
    safeLogDeferred(op);
  });
  if (typeof target?.after === 'function') {
    target.after(safe);
    return;
  }
  await safe;
}

// 公開してよい code は IdP が自分で付けた snake_case だけ。DB の SQLSTATE(`23505` 等)や
// Node の `ECONNRESET` 等の内部 code は応答へ出さず `unavailable` に丸める。
const PUBLIC_CODE_PATTERN = /^[a-z][a-z_]*$/;

function publicErrorPayload(error) {
  const code =
    typeof error?.code === 'string' && PUBLIC_CODE_PATTERN.test(error.code)
      ? error.code
      : 'unavailable';
  const payload = { code };
  if (typeof error?.field === 'string' && error.field) {
    payload.field = error.field;
  }
  // validateNewPassword の weak のみ公開許可。challenge_failed 等の内部 reason は絶対に展開しない。
  if (code === 'invalid_argument' && error?.field === 'password' && error?.reason === 'weak') {
    payload.reason = 'weak';
  }
  if (typeof error?.connector === 'string' && error.connector) {
    payload.connector = error.connector;
  }
  if (error?.password_changed === true) {
    payload.password_changed = true;
  }
  if (error?.credentials_erased === true) {
    payload.credentials_erased = true;
  }
  return payload;
}

function escapeHtmlBasic(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatErrorForScreen(error, screen, texts, redirectUri) {
  const code = error?.code ?? 'unavailable';
  const field = error?.field ?? '';
  const carry = redirectUri ? `?redirect_uri=${encodeURIComponent(redirectUri)}` : '';
  const withLink = (prefix, linkPath, linkLabel) => ({
    html: `${escapeHtmlBasic(prefix)}<a href="${escapeHtmlBasic(linkPath + carry)}">${escapeHtmlBasic(linkLabel)}</a>`,
  });

  if (code === 'challenge_failed') {
    return texts.error_human_check ?? 'Human check failed.';
  }
  if (code === 'invalid_argument') {
    if (field === 'email') return texts.error_email_format ?? 'Invalid email address.';
    if (field === 'password') {
      return error?.reason === 'weak'
        ? (texts.error_password_weak ?? 'Password is too weak.')
        : (texts.error_password_length ?? 'Invalid password length.');
    }
    if (field === 'code') return texts.error_code_format ?? 'Invalid code format.';
    if (field === 'ticket') {
      if (screen === 'reset-code' || screen === 'reset-password') {
        return texts.error_reset_ticket_expired ?? 'Ticket expired.';
      }
      return texts.error_ticket_expired ?? 'Ticket expired.';
    }
    return texts.error_invalid_argument ?? 'Invalid input.';
  }
  if (code === 'invalid_code') {
    if (screen === 'reset-code') {
      return texts.error_reset_code_or_ticket ?? 'Invalid code.';
    }
    return texts.error_invalid_code ?? 'Invalid code.';
  }
  if (code === 'email_taken') {
    return withLink(
      texts.error_email_taken_prefix ?? 'Email already registered. ',
      '/auth/sign-in',
      texts.error_email_taken_link ?? 'Sign in',
    );
  }
  if (code === 'too_many_codes') {
    if (error?.bound) return texts.error_too_many_codes_bound ?? 'Too many codes sent.';
    return withLink(
      texts.error_too_many_codes_prefix ?? 'Too many codes sent. ',
      '/auth/reset',
      texts.error_too_many_codes_link ?? 'Reset password',
    );
  }
  if (code === 'too_many_requests') return texts.error_too_many_requests ?? 'Too many requests.';
  if (code === 'invalid_credentials') return texts.error_invalid_credentials ?? 'Invalid credentials.';
  if (code === 'forbidden') return texts.error_forbidden ?? 'Forbidden.';
  if (code === 'account_disabled') return texts.error_account_disabled ?? 'Account disabled.';
  if (code === 'not_found') return texts.error_not_found ?? 'Not found.';
  if (code === 'revoke_pending' && error?.password_changed) {
    return texts.error_password_changed_pending ?? 'Password changed; sign out pending.';
  }
  if (code === 'upstream_unavailable' || code === 'revoke_pending') {
    return texts.error_unavailable ?? 'Service temporarily unavailable.';
  }
  return texts.error_unavailable ?? 'Service temporarily unavailable.';
}

// Destination shown on the sign-in screen when the return target is the viewer endpoint
// (`/oauth/viewer?host=<label>&...`). Only a label that passes plausibleViewerHost and a
// domain that resolves from the configured env are ever returned; anything else is null.
function viewerHostOf(context, resolvedTarget) {
  const { target, config, idpHost } = context;
  const viewer = config?.shortTokens?.viewer;
  if (!viewer || typeof resolvedTarget !== 'string' || !resolvedTarget) return null;
  let parsed;
  try {
    parsed = new URL(resolvedTarget, 'https://placeholder.invalid');
  } catch {
    return null;
  }
  const isRelative = resolvedTarget.startsWith('/') && !resolvedTarget.startsWith('//');
  if (isRelative) {
    if (!config?.isSharedHost) return null;
  } else if (
    parsed.protocol !== 'https:' ||
    typeof idpHost !== 'string' ||
    parsed.host.toLowerCase() !== idpHost.toLowerCase()
  ) {
    return null;
  }
  if (parsed.pathname !== '/oauth/viewer') return null;
  const host = parsed.searchParams.get('host');
  if (!plausibleViewerHost(host)) return null;
  let domain = null;
  try {
    domain = resolveViewerDomain(target, viewer);
  } catch {
    domain = null;
  }
  if (!domain) return null;
  return { label: host, domain };
}

function resolvePageState(context, extra = {}, { allowMissingHuman = false } = {}) {
  const { target, config } = context;
  const formActionOrigins = firstPartyFormOrigins(target, config);
  let humanCheck = null;
  if (config?.human) {
    if (allowMissingHuman) {
      try {
        humanCheck = resolveHumanWidgetConfig(target, config);
      } catch {
        humanCheck = null;
      }
    } else {
      humanCheck = resolveHumanWidgetConfig(target, config);
    }
  }
  const redirectUri = extra.redirectUri ?? '';
  return {
    formActionOrigins,
    humanCheck,
    redirectUri,
    target: redirectUri,
    backUrl: redirectUri,
    ...extra,
  };
}

function renderScreenError(context, screen, error, { email, ticket, t, redirectUri, actionPath } = {}) {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  const texts = context.config?.texts ?? {};
  const resolvedRedirect = redirectUri ?? '';
  const state = resolvePageState(
    context,
    {
      status,
      error: formatErrorForScreen(error, screen, texts, resolvedRedirect),
      redirectUri: resolvedRedirect,
      target: resolvedRedirect,
      backUrl: resolvedRedirect,
      ...(email !== undefined ? { email } : {}),
      ...(ticket !== undefined ? { ticket } : {}),
      ...(t !== undefined ? { t } : {}),
      ...(actionPath !== undefined ? { actionPath } : {}),
      viewerHost: screen === 'sign-in' ? viewerHostOf(context, resolvedRedirect) : null,
    },
    { allowMissingHuman: status >= 500 },
  );
  return htmlResponse(renderPage(screen, context.config, state));
}

function respondError(request, context, screen, error, stateExtra = {}) {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (status >= 500 && error?.code !== 'revoke_pending' && error?.code !== 'upstream_unavailable') {
    try {
      console.error(JSON.stringify({ yumemi: 'auth_password.error', status }));
    } catch {}
  }
  if (isFormPost(request)) {
    return renderScreenError(context, screen, error, stateExtra);
  }
  return jsonResponse(publicErrorPayload(error), status);
}

async function lookupEmail(db, sql, target, normalizedEmail) {
  const hmac = await emailHmac(target, normalizedEmail);
  const rows = await db.query(sql['auth/email_lookup'], [hmac], 'email_lookup');
  return rows?.[0] ?? null;
}

async function sendCodeMail(mailer, target, config, to, code) {
  if (!hasValidEmail(target, config) || typeof mailer !== 'function') {
    throw mailClosedError();
  }
  const from = target.vars(config.mail.fromEnv);
  if (typeof from !== 'string' || !from.trim()) {
    throw fail(503, 'unavailable');
  }
  const { subject, text } = renderCodeMail(config, code);
  await mailer({ from: from.trim(), to, subject, text });
}

async function issueEmailCode({
  db,
  sql,
  target,
  config,
  mailer,
  party,
  toEmail,
  pending = null,
  purpose = 'verify',
  fuseKind = 'verify',
  providedTicket = null,
  allowUpstreamMerge = false,
  nowMs = Date.now(),
}) {
  if (!hasValidEmail(target, config)) throw mailClosedError();
  const ticket = providedTicket ?? randomHex(32);
  const ticketHash = await sha256Hex(ticket);
  const code = generateSixDigitCode();
  const codeHash = await ticketCodeHmac(target, ticketHash, code);

  const txResult = await db.transaction([
    { sql: sql['auth/lock_party'], params: [party], key: 'lock_party' },
    {
      sql: sql['auth/issue_email_ticket'],
      params: [
        ticketHash,
        party,
        codeHash,
        pending?.passwordHash ?? null,
        pending?.passwordScheme ?? null,
        purpose,
        Boolean(allowUpstreamMerge),
      ],
      key: 'issue_email_ticket',
    },
  ]);
  const row = txResult?.[1]?.[0];
  if (!row?.eligible) {
    throw fail(purpose === 'reset' ? 401 : 409, purpose === 'reset' ? 'invalid_credentials' : 'email_taken');
  }
  if (!row?.issued) {
    throw fail(429, 'too_many_codes');
  }

  const open = await mailFuseOpen(db, sql, target, config, fuseKind, true, nowMs);
  if (!open) {
    await db.query(sql['auth/discard_ticket'], [ticketHash], 'discard_ticket');
    throw mailClosedError();
  }
  try {
    await sendCodeMail(mailer, target, config, toEmail, code);
  } catch (err) {
    await db.query(sql['auth/discard_ticket'], [ticketHash], 'discard_ticket');
    if (err?.status === 503) throw err;
    throw mailClosedError();
  }
  return ticket;
}

async function resendEmailCode({
  db,
  sql,
  target,
  config,
  mailer,
  ticket,
  purpose = 'verify',
  nowMs = Date.now(),
}) {
  if (!hasValidEmail(target, config)) throw mailClosedError();
  const allowMerge = config?.sameEmail === 'merge';
  const ticketHash = await sha256Hex(ticket);
  const ownerRows = await db.query(
    sql['auth/ticket_owner'],
    [ticketHash, purpose],
    'ticket_owner',
  );
  const owner = ownerRows?.[0];
  if (!owner) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }
  const bound = owner.reset_required === true;
  if (purpose === 'verify' && bound) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }
  const addrRows = await db.query(
    sql['auth/party_email_address'],
    [owner.party, Boolean(allowMerge)],
    'party_email_address',
  );
  const addr = addrRows?.[0];
  if (!addr || addr.disabled || !addr.ciphertext || !addr.nonce) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }

  const code = generateSixDigitCode();
  const codeHash = await ticketCodeHmac(target, ticketHash, code);

  const txResult = await db.transaction([
    { sql: sql['auth/lock_party'], params: [owner.party], key: 'lock_party' },
    {
      sql: sql['auth/resend_email_ticket'],
      params: [ticketHash, owner.party, codeHash, purpose, Boolean(allowMerge)],
      key: 'resend_email_ticket',
    },
  ]);
  const row = txResult?.[1]?.[0];
  if (!row?.valid) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }
  if (!row?.resent) {
    throw fail(429, 'too_many_codes', bound ? { bound: true } : {});
  }

  const fuseKind = purpose === 'reset' && !bound ? 'reset' : 'verify';
  const open = await mailFuseOpen(db, sql, target, config, fuseKind, true, nowMs);
  if (!open) {
    throw mailClosedError();
  }
  const toEmail = await decryptEmail(addr.ciphertext, addr.nonce, target, addr.email_hmac ?? null);
  await sendCodeMail(mailer, target, config, toEmail, code);
  return true;
}

async function hasVerifiedPhone(db, sql, party) {
  if (!sql['auth/verification']) return false;
  const rows = await db.query(sql['auth/verification'], [party], 'verification');
  return Boolean(rows?.[0]?.phone);
}

// ── 各エンドポイント処理 ─────────────────────────────────────────────────────

async function handleSignUp(request, url, context) {
  const { target, config, sql, db, idpHost, passwordHasher, mailer } = context;
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  const policy = config.methods.password;
  let input = {};
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let emailForState = '';
  try {
    input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    emailForState = typeof input.email === 'string' ? input.email.trim() : '';

    await verifyHumanCheck('sign_up', input, target, config, idpHost, context.fetcher);
    const email = validateEmail(input.email);
    emailForState = email;
    validateNewPassword(input.password, policy);

    await countEmailHit(db, sql, target, config, email, nowMs);

    const eHmac = await emailHmac(target, email);
    const encrypted = await encryptEmail(email, target);
    const hashed = await passwordHasher.hashPassword(input.password, target, policy);
    const allowMerge = config.sameEmail === 'merge';

    // same_email: Merge の逆方向 Case R-2 / R-3 先行確認(プロバイダ限定なし)
    if (allowMerge) {
      const existingEmailRows = await db.query(
        sql['auth/email_lookup'],
        [eHmac],
        'email_lookup',
      );
      if (!existingEmailRows?.length) {
        const mergeRows = await db.query(
          sql['auth/signup_merge_lookup'],
          [eHmac],
          'signup_merge_lookup',
        );
        if (mergeRows?.length === 1) {
          const candidate = mergeRows[0];
          if (candidate.disabled || candidate.has_other_email) {
            throw fail(409, 'email_taken');
          }
          // Case R-2: コード通過前には auth.email / auth.password へ一切書かず auth.ticket にのみ保留
          const ticket = await issueEmailCode({
            db,
            sql,
            target,
            config,
            mailer,
            party: candidate.party,
            toEmail: email,
            pending: hashed,
            purpose: 'verify',
            fuseKind: 'verify',
            allowUpstreamMerge: true,
            nowMs,
          });
          const cookie = buildVerifyCookie(ticket, VERIFY_COOKIE_MAX_AGE);
          if (isFormPost(request)) {
            return redirectResponse(
              `/auth/verify${carryQuery(resolvedTarget, { ticket })}`,
              [cookie],
            );
          }
          return jsonResponse({ verification: 'email', ticket }, 200, [cookie]);
        }
      }
    }

    const newParty = crypto.randomUUID();
    let party = newParty;
    let pending = null;
    try {
      await db.query(
        sql['auth/signup_insert'],
        [
          newParty,
          eHmac,
          encrypted.ciphertextHex,
          encrypted.nonceHex,
          hashed.passwordHash,
          hashed.passwordScheme,
        ],
        'signup_insert',
      );
    } catch (err) {
      if (err?.code !== '23505') throw err;
      // 第 1 段: erase 済み同一 party 復帰(reattach)
      const reattached = await db.query(
        sql['auth/signup_reattach'],
        [
          eHmac,
          encrypted.ciphertextHex,
          encrypted.nonceHex,
          hashed.passwordHash,
          hashed.passwordScheme,
        ],
        'signup_reattach',
      );
      if (reattached?.length) {
        party = reattached[0].party;
      } else {
        // 第 2 段: 先取り未確認かつ非招待の行への保留(Case R-5)
        const existing = await lookupEmail(db, sql, target, email);
        if (
          !existing ||
          existing.disabled_at !== null ||
          existing.verified_at !== null ||
          existing.reset_required === true ||
          !existing.password_hash ||
          !existing.ciphertext
        ) {
          throw fail(409, 'email_taken');
        }
        party = existing.party;
        pending = hashed;
      }
    }

    const ticket = await issueEmailCode({
      db,
      sql,
      target,
      config,
      mailer,
      party,
      toEmail: email,
      pending,
      purpose: 'verify',
      fuseKind: 'verify',
      allowUpstreamMerge: false,
      nowMs,
    });
    const cookie = buildVerifyCookie(ticket, VERIFY_COOKIE_MAX_AGE);
    if (isFormPost(request)) {
      return redirectResponse(
        `/auth/verify${carryQuery(resolvedTarget, { ticket })}`,
        [cookie],
      );
    }
    return jsonResponse({ verification: 'email', ticket }, 200, [cookie]);
  } catch (error) {
    return respondError(request, context, 'sign-up', error, {
      email: emailForState,
      redirectUri: resolvedTarget,
    });
  }
}

async function handleSignIn(request, url, context) {
  const { target, config, sql, db, idpHost, app, passwordHasher, mailer } = context;
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  const policy = config.methods.password;
  let input = {};
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let emailForState = '';
  try {
    input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    emailForState = typeof input.email === 'string' ? input.email.trim() : '';

    await verifyHumanCheck('sign_in', input, target, config, idpHost, context.fetcher);
    const email = validateEmail(input.email);
    emailForState = email;
    validatePasswordInput(input.password, policy);

    const row = await lookupEmail(db, sql, target, email);
    if (!row || !row.password_hash) {
      await passwordHasher.hashPassword('dummy-password', target, policy);
      throw fail(401, 'invalid_credentials');
    }

    // 押し切り未完了の revoke があればパスワード検証前に完了させる(失敗時は 503 revoke_pending)
    await ensureRevokeFlushed(db, sql, app, row.party, row.revoke_pending_version);

    if (row.locked_until && Date.parse(row.locked_until) > nowMs) {
      throw fail(401, 'invalid_credentials');
    }

    const bound = row.reset_required === true;
    if (bound && !(row.initial_code_expires_at && Date.parse(row.initial_code_expires_at) > nowMs)) {
      throw fail(401, 'invalid_credentials');
    }

    const candidate = bound ? normalizeInitialCode(input.password) : input.password;
    const valid = await passwordHasher.verifyPassword(candidate, row, target);
    if (!valid) {
      await db.query(
        sql['auth/signin_failed'],
        [row.party, Number(row.credential_version), policy.lockFailures, policy.lockSeconds],
        'signin_failed',
      );
      throw fail(401, 'invalid_credentials');
    }

    if (row.disabled_at !== null) {
      throw fail(403, 'account_disabled');
    }

    if (!bound && needsRehash(row.password_scheme ?? null, policy)) {
      const rehashed = await passwordHasher.hashPassword(input.password, target, policy);
      await db.query(
        sql['auth/signin_rehash'],
        [
          row.party,
          Number(row.credential_version),
          rehashed.passwordHash,
          rehashed.passwordScheme,
          row.password_scheme ?? null,
        ],
        'signin_rehash',
      );
    }

    if (Number(row.failed_attempts) > 0 || row.locked_until !== null) {
      await db.query(
        sql['auth/signin_clear_failures'],
        [row.party, Number(row.credential_version)],
        'signin_clear_failures',
      );
    }

    // 分岐 A: 運営招待の初期コード通過(reset_required = true)
    if (bound) {
      await countEmailHit(db, sql, target, config, email, nowMs);
      const toEmail = await decryptEmail(row.ciphertext, row.nonce, target, row.email_hmac ?? null);
      let ticket;
      try {
        ticket = await issueEmailCode({
          db,
          sql,
          target,
          config,
          mailer,
          party: row.party,
          toEmail,
          purpose: 'reset',
          fuseKind: 'verify',
          nowMs,
        });
      } catch (err) {
        if (err?.code === 'too_many_codes') err.bound = true;
        throw err;
      }
      const cookie = buildVerifyCookie(ticket, VERIFY_COOKIE_MAX_AGE);
      if (isFormPost(request)) {
        return redirectResponse(
          `/auth/reset/code${carryQuery(resolvedTarget, { ticket })}`,
          [cookie],
        );
      }
      return jsonResponse({ verification: 'email', purpose: 'reset', ticket }, 200, [cookie]);
    }

    // 分岐 B: メール未確認アカウント
    if (row.verified_at === null) {
      await countEmailHit(db, sql, target, config, email, nowMs);
      const toEmail = await decryptEmail(row.ciphertext, row.nonce, target, row.email_hmac ?? null);
      const ticket = await issueEmailCode({
        db,
        sql,
        target,
        config,
        mailer,
        party: row.party,
        toEmail,
        purpose: 'verify',
        fuseKind: 'verify',
        nowMs,
      });
      const cookie = buildVerifyCookie(ticket, VERIFY_COOKIE_MAX_AGE);
      if (isFormPost(request)) {
        return redirectResponse(
          `/auth/verify${carryQuery(resolvedTarget, { ticket })}`,
          [cookie],
        );
      }
      return jsonResponse({ verification: 'email', ticket }, 200, [cookie]);
    }

    // 分岐 C: 確認済み通常サインイン
    const issued = await issueBrowserAndAppSession({
      db,
      sql,
      target,
      config,
      app,
      party: row.party,
      credentialVersion: Number(row.credential_version),
      // 手順 3 の ensureRevokeFlushed で押し切り済み。同じ版で app.revoke を二度呼ばない
      revokePendingVersion: null,
      provider: 'password',
      nowMs,
    });
    if (isFormPost(request)) {
      return redirectResponse(resolvedTarget, issued.cookies);
    }
    return jsonResponse({ party: issued.party }, 200, issued.cookies);
  } catch (error) {
    return respondError(request, context, 'sign-in', error, {
      email: emailForState,
      redirectUri: resolvedTarget,
    });
  }
}

async function handleSignOut(request, url, context) {
  const { target, config, sql, db, idpHost } = context;
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let hasExplicitReturn =
    Boolean(url.searchParams.get('redirect_uri')) || Boolean(url.searchParams.get('return'));
  try {
    let input = {};
    if (request.method === 'POST') {
      input = await readInput(request);
      const returnInput = readReturnInput(url, input);
      hasExplicitReturn = Boolean(returnInput.redirectUri || returnInput.returnPath);
      resolvedTarget = resolveReturnTarget(returnInput, target, config, idpHost);
    }
    const browser = await resolveBrowser(request, target, db, sql);
    if (!browser) throw fail(403, 'forbidden');
    const clearCookies = await revokeCurrentBrowser(request, target, config, db, sql);
    if (isFormPost(request)) {
      const dest =
        config.isSharedHost && !hasExplicitReturn ? '/auth/sign-in' : resolvedTarget;
      return redirectResponse(dest, clearCookies);
    }
    return jsonResponse({ anonymous: true }, 200, clearCookies);
  } catch (error) {
    return respondError(request, context, 'sign-out', error, {
      redirectUri: resolvedTarget,
    });
  }
}

async function handleVerify(request, url, context) {
  const { target, config, sql, db, idpHost, app } = context;
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let ticketForState = '';
  try {
    const input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    const ticket = validateTicket(input.ticket);
    ticketForState = ticket;
    assertVerifyCookie(request, ticket);
    const code = normalizeCode(input.code);
    const ticketHash = await sha256Hex(ticket);

    const attemptRows = await db.query(
      sql['auth/verify_attempt'],
      [ticketHash],
      'verify_attempt',
    );
    const attempt = attemptRows?.[0];
    if (!attempt) {
      throw fail(400, 'invalid_argument', { field: 'ticket' });
    }

    const expected = await ticketCodeHmac(target, ticketHash, code);
    if (!timingSafeEqualString(expected, attempt.code)) {
      if (Number(attempt.attempts) >= 5) {
        await db.query(sql['auth/discard_ticket'], [ticketHash], 'discard_ticket');
        throw fail(400, 'invalid_argument', { field: 'ticket' });
      }
      throw fail(400, 'invalid_code');
    }

    const allowMerge = config.sameEmail === 'merge';
    const txResult = await db.transaction([
      { sql: sql['auth/lock_party'], params: [attempt.party], key: 'lock_party' },
      {
        sql: sql['auth/consume_verify_ticket'],
        params: [ticketHash, Boolean(allowMerge)],
        key: 'consume_verify_ticket',
      },
    ]);
    const consumed = txResult?.[1]?.[0];
    if (!consumed) {
      throw fail(400, 'invalid_argument', { field: 'ticket' });
    }

    // 先取り奪還 R-5 / Case R-2 Merge で版が上がった場合は App へ押し切ってから新セッション issued
    const issued = await issueBrowserAndAppSession({
      db,
      sql,
      target,
      config,
      app,
      party: consumed.party,
      credentialVersion: Number(consumed.version),
      revokePendingVersion: consumed.revoke_pending_version,
      provider: 'password',
      nowMs,
    });
    const cookies = [...issued.cookies, clearVerifyCookie()];

    const needPhone =
      Boolean(config.phone?.afterEmail) &&
      phoneRequired(target, config) &&
      !(await hasVerifiedPhone(db, sql, consumed.party));
    if (needPhone) {
      if (isFormPost(request)) {
        return redirectResponse(`/auth/phone${carryQuery(resolvedTarget)}`, cookies);
      }
      return jsonResponse({ party: issued.party, verification: 'phone' }, 200, cookies);
    }

    if (isFormPost(request)) {
      return redirectResponse(resolvedTarget, cookies);
    }
    return jsonResponse({ party: issued.party }, 200, cookies);
  } catch (error) {
    return respondError(request, context, 'verify', error, {
      ticket: ticketForState,
      redirectUri: resolvedTarget,
    });
  }
}

async function handleVerifyResend(request, url, context) {
  const { target, config, sql, db, idpHost, mailer } = context;
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let ticketForState = '';
  try {
    const input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    await verifyHumanCheck('verify_resend', input, target, config, idpHost, context.fetcher);
    const ticket = validateTicket(input.ticket);
    ticketForState = ticket;
    assertVerifyCookie(request, ticket);

    await resendEmailCode({
      db,
      sql,
      target,
      config,
      mailer,
      ticket,
      purpose: 'verify',
      nowMs,
    });

    const cookie = buildVerifyCookie(ticket, VERIFY_COOKIE_MAX_AGE);
    if (isFormPost(request)) {
      return redirectResponse(
        `/auth/verify${carryQuery(resolvedTarget, { ticket, done: 'resend' })}`,
        [cookie],
      );
    }
    return jsonResponse({ sent: true }, 200, [cookie]);
  } catch (error) {
    return respondError(request, context, 'verify', error, {
      ticket: ticketForState,
      redirectUri: resolvedTarget,
    });
  }
}

async function handleResetRequest(request, url, context) {
  const { target, config, sql, db, idpHost, mailer } = context;
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  const actionPath = url.pathname === '/auth/reset/request' ? '/auth/reset/request' : '/auth/reset';
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let emailForState = '';
  try {
    const input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    emailForState = typeof input.email === 'string' ? input.email.trim() : '';

    await verifyHumanCheck('reset_request', input, target, config, idpHost, context.fetcher);
    const email = validateEmail(input.email);
    emailForState = email;

    // 在否牽引の前に非加算 peek ヒューズ検査
    const fuseOpen = await mailFuseOpen(db, sql, target, config, 'reset', false, nowMs);
    if (!fuseOpen) throw mailClosedError();

    // 在否に関わらず 1 時間 5 回枠を消費
    await countEmailHit(db, sql, target, config, email, nowMs);

    const ticket = randomHex(32);
    const row = await lookupEmail(db, sql, target, email);
    if (
      row &&
      row.disabled_at === null &&
      row.password_hash !== null &&
      !row.reset_required &&
      row.ciphertext &&
      row.nonce
    ) {
      const work = (async () => {
        const toEmail = await decryptEmail(row.ciphertext, row.nonce, target, row.email_hmac ?? null);
        await issueEmailCode({
          db,
          sql,
          target,
          config,
          mailer,
          party: row.party,
          toEmail,
          purpose: 'reset',
          fuseKind: 'reset',
          providedTicket: ticket,
          nowMs,
        });
      })();
      await deferWork(target, 'reset_request', work);
    }

    const cookie = buildVerifyCookie(ticket, VERIFY_COOKIE_MAX_AGE);
    if (isFormPost(request)) {
      return redirectResponse(
        `/auth/reset/code${carryQuery(resolvedTarget, { ticket })}`,
        [cookie],
      );
    }
    return jsonResponse({ accepted: true, purpose: 'reset', ticket }, 200, [cookie]);
  } catch (error) {
    return respondError(request, context, 'reset', error, {
      email: emailForState,
      redirectUri: resolvedTarget,
      actionPath,
    });
  }
}

async function handleResetResend(request, url, context) {
  const { target, config, sql, db, idpHost, mailer } = context;
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let ticketForState = '';
  try {
    const input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    await verifyHumanCheck('reset_resend', input, target, config, idpHost, context.fetcher);
    const ticket = validateTicket(input.ticket);
    ticketForState = ticket;
    assertVerifyCookie(request, ticket);

    // /auth/reset/resend では countEmailHit を絶対に呼ばない(在否漏洩オラクル防止)
    await deferWork(
      target,
      'reset_resend',
      resendEmailCode({
        db,
        sql,
        target,
        config,
        mailer,
        ticket,
        purpose: 'reset',
        nowMs,
      }),
    );

    const cookie = buildVerifyCookie(ticket, VERIFY_COOKIE_MAX_AGE);
    if (isFormPost(request)) {
      return redirectResponse(
        `/auth/reset/code${carryQuery(resolvedTarget, { ticket, done: 'resend' })}`,
        [cookie],
      );
    }
    return jsonResponse({ sent: true }, 200, [cookie]);
  } catch (error) {
    return respondError(request, context, 'reset-code', error, {
      ticket: ticketForState,
      redirectUri: resolvedTarget,
    });
  }
}

async function handleResetCode(request, url, context) {
  const { target, config, sql, db, idpHost } = context;
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let ticketForState = '';
  try {
    const input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    const ticket = validateTicket(input.ticket);
    ticketForState = ticket;
    assertVerifyCookie(request, ticket);
    const code = normalizeCode(input.code);
    const ticketHash = await sha256Hex(ticket);

    // デッドロック防止: 第 1 文で auth.party を FOR UPDATE ロックし、第 2 文で試行 +1 & 24h 誤り 10 検査
    const txResult = await db.transaction([
      {
        sql: sql['auth/lock_party_by_ticket'],
        params: [ticketHash, 'reset'],
        key: 'lock_party_by_ticket',
      },
      {
        sql: sql['auth/reset_attempt'],
        params: [ticketHash],
        key: 'reset_attempt',
      },
    ]);
    const attempt = txResult?.[1]?.[0];
    if (!attempt) {
      throw fail(400, 'invalid_code');
    }

    const expected = await ticketCodeHmac(target, ticketHash, code);
    if (!timingSafeEqualString(expected, attempt.code)) {
      if (Number(attempt.attempts) >= 5) {
        await db.query(sql['auth/discard_ticket'], [ticketHash], 'discard_ticket');
      }
      throw fail(400, 'invalid_code');
    }

    const passedRows = await db.query(
      sql['auth/pass_reset_code'],
      [ticketHash],
      'pass_reset_code',
    );
    if (!passedRows?.length) {
      throw fail(400, 'invalid_code');
    }

    const cookie = buildVerifyCookie(ticket, VERIFY_COOKIE_MAX_AGE);
    if (isFormPost(request)) {
      const state = resolvePageState(context, {
        ticket,
        redirectUri: resolvedTarget,
        target: resolvedTarget,
        backUrl: resolvedTarget,
      });
      return htmlResponse(renderPage('reset-password', config, state), [cookie]);
    }
    return jsonResponse({ code_passed: true }, 200, [cookie]);
  } catch (error) {
    return respondError(request, context, 'reset-code', error, {
      ticket: ticketForState,
      redirectUri: resolvedTarget,
    });
  }
}

async function handleResetPassword(request, url, context) {
  const { target, config, sql, db, idpHost, app, passwordHasher } = context;
  const policy = config.methods.password;
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  let ticketForState = '';
  try {
    const input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    const ticket = validateTicket(input.ticket);
    ticketForState = ticket;
    assertVerifyCookie(request, ticket);
    validateNewPassword(input.password, policy);

    const hashed = await passwordHasher.hashPassword(input.password, target, policy);
    const ticketHash = await sha256Hex(ticket);
    const rows = await db.query(
      sql['auth/reset_set_password'],
      [ticketHash, hashed.passwordHash, hashed.passwordScheme],
      'reset_set_password',
    );
    const row = rows?.[0];
    if (!row?.ticket_valid) {
      throw fail(400, 'invalid_argument', { field: 'ticket' });
    }
    if (!row?.party) {
      throw fail(409, 'credential_conflict');
    }

    await pushPendingRevoke(db, sql, app, row.party, Number(row.version), {
      passwordChanged: true,
    });

    const clearCookie = clearVerifyCookie();
    if (isFormPost(request)) {
      return redirectResponse(
        `/auth/sign-in${carryQuery(resolvedTarget, { done: 'reset' })}`,
        [clearCookie],
      );
    }
    return jsonResponse({ password_changed: true }, 200, [clearCookie]);
  } catch (error) {
    return respondError(request, context, 'reset-password', error, {
      ticket: ticketForState,
      redirectUri: resolvedTarget,
    });
  }
}

async function handleChangePassword(request, url, context) {
  const { target, config, sql, db, idpHost, app, passwordHasher } = context;
  const policy = config.methods.password;
  let resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  try {
    const input = await readInput(request);
    resolvedTarget = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);

    const browser = await resolveBrowser(request, target, db, sql);
    if (!browser) throw fail(403, 'forbidden');

    validatePasswordInput(input.old_password, policy);
    validateNewPassword(input.password, policy);

    const credRows = await db.query(
      sql['auth/password_credential'],
      [browser.party],
      'password_credential',
    );
    const cred = credRows?.[0];
    if (!cred || !cred.password_hash || cred.reset_required) {
      throw fail(401, 'invalid_credentials');
    }

    const oldValid = await passwordHasher.verifyPassword(input.old_password, cred, target);
    if (!oldValid) {
      throw fail(401, 'invalid_credentials');
    }

    const hashed = await passwordHasher.hashPassword(input.password, target, policy);
    const rows = await db.query(
      sql['auth/change_password'],
      [browser.party, Number(cred.credential_version), hashed.passwordHash, hashed.passwordScheme],
      'change_password',
    );
    const changed = rows?.[0];
    if (!changed) {
      throw fail(409, 'credential_conflict');
    }

    const clearCookies = await revokeCurrentBrowser(request, target, config, db, sql);
    await pushPendingRevoke(db, sql, app, changed.party, Number(changed.version), {
      passwordChanged: true,
    });

    if (isFormPost(request)) {
      const state = resolvePageState(context, {
        done: true,
        redirectUri: resolvedTarget,
        target: resolvedTarget,
        backUrl: resolvedTarget,
      });
      return htmlResponse(renderPage('password', config, state), clearCookies);
    }
    return jsonResponse({ password_changed: true }, 200, clearCookies);
  } catch (error) {
    return respondError(request, context, 'password', error, {
      redirectUri: resolvedTarget,
    });
  }
}

async function handleWhoami(request, context) {
  if (request.method !== 'GET') return jsonResponse({ code: 'not_found' }, 404);
  const browser = await resolveBrowser(request, context.target, context.db, context.sql);
  if (!browser) return jsonResponse({ anonymous: true }, 200);
  return jsonResponse({ party: browser.party }, 200);
}

async function handleMailStop(request, url, context) {
  const { target, config, sql, db } = context;
  const texts = config?.texts ?? {};
  const formActionOrigins = firstPartyFormOrigins(target, config);
  if (request.method === 'GET') {
    const rawToken = url.searchParams.get('t') ?? '';
    const party = await verifyMailStopToken(target, rawToken);
    if (!party) {
      return htmlResponse(
        renderErrorPage({
          config,
          status: 404,
          title: texts.mail_stop_title,
          message: texts.error_not_found,
          screen: 'mail-stop',
          formActionOrigins,
        }),
      );
    }
    // GET では確認画面を表示するだけで、絶対に DB の mail_stopped_at を更新しない
    return htmlResponse(
      renderPage('mail-stop', config, {
        t: rawToken,
        formActionOrigins,
      }),
    );
  }
  if (request.method === 'POST') {
    let input = {};
    try {
      input = await readInput(request);
    } catch (error) {
      return respondError(request, context, 'mail-stop', error, {});
    }
    const rawToken = typeof input.t === 'string' ? input.t : '';
    const party = await verifyMailStopToken(target, rawToken);
    if (!party) {
      if (isFormPost(request)) {
        return htmlResponse(
          renderErrorPage({
            config,
            status: 404,
            title: texts.mail_stop_title,
            message: texts.error_not_found,
            screen: 'mail-stop',
            formActionOrigins,
          }),
        );
      }
      return jsonResponse({ code: 'not_found' }, 404);
    }
    const rows = await db.query(sql['auth/mail_stop'], [party], 'mail_stop');
    if (!rows?.length) {
      if (isFormPost(request)) {
        return htmlResponse(
          renderErrorPage({
            config,
            status: 404,
            title: texts.mail_stop_title,
            message: texts.error_not_found,
            screen: 'mail-stop',
            formActionOrigins,
          }),
        );
      }
      return jsonResponse({ code: 'not_found' }, 404);
    }
    if (isFormPost(request)) {
      return htmlResponse(
        renderPage('mail-stop', config, {
          done: true,
          formActionOrigins,
        }),
      );
    }
    return jsonResponse({ stopped: true }, 200);
  }
  return null;
}

function handleGetScreen(url, context, screen, extra = {}) {
  const { target, config, idpHost } = context;
  const resolvedTarget = resolveReturnTarget(readReturnInput(url, null), target, config, idpHost);
  const state = resolvePageState(context, {
    redirectUri: resolvedTarget,
    target: resolvedTarget,
    backUrl: resolvedTarget,
    ticket: url.searchParams.get('ticket') ?? '',
    reason: url.searchParams.get('reason') ?? '',
    done: url.searchParams.get('done') ?? '',
    viewerHost: screen === 'sign-in' ? viewerHostOf(context, resolvedTarget) : null,
    ...extra,
  });
  return htmlResponse(renderPage(screen, config, state));
}

export async function handlePassword(request, url, context) {
  const disallowed = handleDisallowedGet(request, url);
  if (disallowed) return disallowed;

  const pathname = url.pathname;
  const hasPassword = Boolean(context.config?.methods?.password);
  const hasMail = Boolean(context.config?.mail);

  if (pathname === '/auth/whoami') {
    return handleWhoami(request, context);
  }
  if (pathname === '/auth/sign-out') {
    if (request.method === 'GET') return handleGetScreen(url, context, 'sign-out');
    if (request.method === 'POST') return handleSignOut(request, url, context);
    return null;
  }
  if (pathname === '/auth/sign-in') {
    if (request.method === 'GET') return handleGetScreen(url, context, 'sign-in');
    if (request.method === 'POST') {
      if (!hasPassword) return jsonResponse({ code: 'not_found' }, 404);
      return handleSignIn(request, url, context);
    }
    return null;
  }
  if (pathname === '/auth/mail/stop') {
    if (!hasMail) return jsonResponse({ code: 'not_found' }, 404);
    return handleMailStop(request, url, context);
  }

  // 以下は Password 方式宣言時のみ有効
  const passwordOnly =
    pathname === '/auth/sign-up' ||
    pathname === '/auth/verify' ||
    pathname === '/auth/verify/resend' ||
    pathname === '/auth/reset' ||
    pathname === '/auth/reset/request' ||
    pathname === '/auth/reset/code' ||
    pathname === '/auth/reset/resend' ||
    pathname === '/auth/reset/password' ||
    pathname === '/auth/password';
  if (!passwordOnly) return null;
  if (!hasPassword) return jsonResponse({ code: 'not_found' }, 404);

  if (pathname === '/auth/sign-up') {
    if (request.method === 'GET') return handleGetScreen(url, context, 'sign-up');
    if (request.method === 'POST') return handleSignUp(request, url, context);
  } else if (pathname === '/auth/verify') {
    if (request.method === 'GET') return handleGetScreen(url, context, 'verify');
    if (request.method === 'POST') return handleVerify(request, url, context);
  } else if (pathname === '/auth/verify/resend' && request.method === 'POST') {
    return handleVerifyResend(request, url, context);
  } else if (pathname === '/auth/reset' || pathname === '/auth/reset/request') {
    if (request.method === 'GET') {
      return handleGetScreen(url, context, 'reset', { actionPath: pathname });
    }
    if (request.method === 'POST') return handleResetRequest(request, url, context);
  } else if (pathname === '/auth/reset/code') {
    if (request.method === 'GET') return handleGetScreen(url, context, 'reset-code');
    if (request.method === 'POST') return handleResetCode(request, url, context);
  } else if (pathname === '/auth/reset/resend' && request.method === 'POST') {
    return handleResetResend(request, url, context);
  } else if (pathname === '/auth/reset/password' && request.method === 'POST') {
    return handleResetPassword(request, url, context);
  } else if (pathname === '/auth/password') {
    if (request.method === 'GET') return handleGetScreen(url, context, 'password');
    if (request.method === 'POST') return handleChangePassword(request, url, context);
  }
  return null;
}
