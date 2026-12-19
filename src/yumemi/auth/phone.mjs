// yumemi yumemi/auth ── Firebase SMS phone verification and check_* re-verification (spec-04).
// Uses auth.day_budget FOR UPDATE row locks in separate statements (no advisory locks).
// Note: string literals in src/**/*.mjs must remain ASCII-only (yumemi_019_english_test).

import { resolveReturnTarget } from './config.mjs';
import {
  checkCodeHmac,
  openReplayHex,
  phoneHmac,
  randomHex,
  sealReplayHex,
  sha256Hex,
  ticketCodeHmac,
  timingSafeEqualHex,
  timingSafeEqualString,
} from './crypto.mjs';
import { resolveHumanWidgetConfig, verifyHumanCheck, zoneDay } from './guard.mjs';
import { appendCookies, resolveBrowser } from './browser.mjs';
import { createFirebaseClient } from './firebase.mjs';
import { firstPartyFormOrigins, renderErrorPage, renderPage } from './ui.mjs';

const TICKET_PATTERN = /^[0-9a-f]{64}$/;
const SIX_DIGITS_PATTERN = /^[0-9]{6}$/;
const PARTY_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const CONTEXT_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const NON_NEG_INT_PATTERN = /^(0|[1-9][0-9]{0,8})$/;
const E164_PATTERN = /^\+[1-9][0-9]{7,14}$/;
const JP_MOBILE_PATTERN = /^\+81[789]0[0-9]{8}$/;
const PHONE_SEPARATORS = /[\s()\-\u2010\u2011\u2012\u2013\u2014\u2015\u2212\u30fc]/g;
const PUBLIC_CODE_PATTERN = /^[a-z][a-z_]*$/;
const PENDING_WAIT_STEPS_MS = [200, 400, 800, 1000];
const PENDING_WAIT_LIMIT_MS = 20000;
const SESSION_INFO_MAX = 4096;

const fail = (status, code, extra = {}) =>
  Object.assign(new Error(code), { status, code, ...extra });

const defaultWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

function partyArgument(value) {
  if (typeof value !== 'string' || !PARTY_PATTERN.test(value)) {
    throw fail(400, 'invalid_argument', { field: 'party' });
  }
  return value;
}

function contextArgument(value) {
  if (typeof value !== 'string' || !CONTEXT_PATTERN.test(value)) {
    throw fail(400, 'invalid_argument', { field: 'context' });
  }
  return value;
}

function validateTicket(raw) {
  if (typeof raw !== 'string' || !TICKET_PATTERN.test(raw)) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }
  return raw;
}

function normalizeOtpCode(raw) {
  if (typeof raw !== 'string') {
    throw fail(400, 'invalid_argument', { field: 'code' });
  }
  const normalized = raw.normalize('NFKC').replace(/\s+/g, '');
  if (!SIX_DIGITS_PATTERN.test(normalized)) {
    throw fail(400, 'invalid_argument', { field: 'code' });
  }
  return normalized;
}

function validateSessionInfo(raw) {
  if (typeof raw !== 'string' || raw.length < 1 || raw.length > SESSION_INFO_MAX) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }
  return raw;
}

export function phoneRequired(target, config) {
  if (!config?.phone) return false;
  const envName = config.phone.requiredEnv;
  if (typeof envName !== 'string' || !envName) return true;
  return target.vars(envName) !== 'off';
}

function allowedPrefixesOf(config) {
  return Array.isArray(config?.phone?.allowedPrefixes)
    ? config.phone.allowedPrefixes.filter((p) => typeof p === 'string' && p.startsWith('+'))
    : [];
}

/**
 * Normalizes a phone number to E.164 (NFKC + domestic JP 0-prefix expansion) and validates prefixes.
 */
export function normalizePhone(raw, allowedPrefixes = []) {
  if (typeof raw !== 'string' || raw.length < 1 || raw.length > 40) {
    throw fail(400, 'invalid_phone', { field: 'phone' });
  }
  const cleaned = raw.normalize('NFKC').replace(PHONE_SEPARATORS, '');
  let e164 = '';
  if (cleaned.startsWith('+')) {
    e164 = cleaned;
  } else if (
    cleaned.startsWith('0') &&
    !cleaned.startsWith('00') &&
    allowedPrefixes.length > 0 &&
    allowedPrefixes.every((prefix) => prefix.startsWith('+81'))
  ) {
    e164 = `+81${cleaned.slice(1)}`;
  } else {
    throw fail(400, 'invalid_phone', { field: 'phone' });
  }

  if (!E164_PATTERN.test(e164)) {
    throw fail(400, 'invalid_phone', { field: 'phone' });
  }
  if (
    (e164.startsWith('+8170') || e164.startsWith('+8180') || e164.startsWith('+8190')) &&
    !JP_MOBILE_PATTERN.test(e164)
  ) {
    throw fail(400, 'invalid_phone', { field: 'phone' });
  }
  if (allowedPrefixes.length > 0 && !allowedPrefixes.some((prefix) => e164.startsWith(prefix))) {
    throw fail(400, 'invalid_phone', { field: 'phone' });
  }
  return e164;
}

export async function isTestNumber(target, config, e164) {
  const envName = config?.phone?.testNumbersEnv;
  if (typeof envName !== 'string' || !envName) return false;
  let raw;
  try {
    raw = await target.secret(envName);
  } catch {
    return false;
  }
  if (typeof raw !== 'string' || !raw.trim()) return false;
  const prefixes = allowedPrefixesOf(config);
  for (const part of raw.split(',')) {
    const entry = part.trim();
    if (!entry) continue;
    if (entry === e164 && (prefixes.length === 0 || prefixes.some((p) => entry.startsWith(p)))) {
      return true;
    }
  }
  return false;
}

function resolveDailyCap(target, config) {
  const envName = config?.phone?.dailyBudgetEnv;
  const raw = typeof envName === 'string' && envName ? target.vars(envName) : undefined;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!NON_NEG_INT_PATTERN.test(trimmed)) {
    throw fail(503, 'unavailable', { reason: 'sms_daily_cap_invalid' });
  }
  return Number(trimmed);
}

function smsDay(config, nowMs) {
  return zoneDay(nowMs, config?.mail?.zone ?? 'Asia/Tokyo');
}

function safeLogDeferred(op) {
  try {
    console.error(JSON.stringify({ yumemi: 'idp_deferred', op }));
  } catch {}
}

async function discardTicket(db, sql, ticketHash) {
  try {
    await db.query(sql['auth/discard_ticket'], [ticketHash], 'discard_ticket');
  } catch {
    safeLogDeferred('discard_phone_ticket');
  }
}

async function waitForReplay({
  db,
  sql,
  target,
  party,
  replayRow,
  wait = defaultWait,
}) {
  if (replayRow.replay) {
    const opened = await openReplayHex(target, replayRow.hash, replayRow.replay);
    if (opened?.ticket && opened?.sessionInfo) return opened;
    return null;
  }
  if (!replayRow.pending) return null;

  let elapsed = 0;
  let stepIndex = 0;
  while (elapsed < PENDING_WAIT_LIMIT_MS) {
    const delay = PENDING_WAIT_STEPS_MS[Math.min(stepIndex, PENDING_WAIT_STEPS_MS.length - 1)];
    await wait(delay);
    elapsed += delay;
    stepIndex += 1;
    const rows = await db.query(
      sql['auth/phone_replay_poll'],
      [replayRow.hash, party],
      'phone_replay_poll',
    );
    const row = rows?.[0];
    if (!row || !row.live) return null;
    if (row.replay) {
      const opened = await openReplayHex(target, replayRow.hash, row.replay);
      if (opened?.ticket && opened?.sessionInfo) return opened;
      return null;
    }
  }
  return null;
}

async function sendAndSealPhoneTicket({
  db,
  sql,
  target,
  firebase,
  party,
  ticket,
  ticketHash,
  e164,
  recaptchaToken,
}) {
  const work = (async () => {
    let sessionInfo;
    try {
      sessionInfo = await firebase.sendVerificationCode(e164, recaptchaToken);
    } catch (error) {
      await discardTicket(db, sql, ticketHash);
      throw error;
    }
    try {
      const sessionHmac = await ticketCodeHmac(target, ticketHash, sessionInfo);
      const replayHex = await sealReplayHex(target, ticketHash, { ticket, sessionInfo });
      const updated = await db.query(
        sql['auth/phone_attach_session'],
        [ticketHash, party, sessionHmac, replayHex],
        'phone_attach_session',
      );
      if (!updated?.length) {
        throw fail(400, 'invalid_argument', { field: 'ticket' });
      }
      return sessionInfo;
    } catch (error) {
      await discardTicket(db, sql, ticketHash);
      throw error;
    }
  })();

  if (typeof target?.after === 'function') {
    target.after(work.catch(() => safeLogDeferred('phone_send_seal')));
  }
  return work;
}

/**
 * Issues or replays an initial phone verification SMS ticket using row-lock serialization.
 */
export async function phoneCode({
  db,
  sql,
  target,
  config,
  firebase,
  party,
  e164,
  targetHmac,
  isTest,
  recaptchaToken,
  nowMs = Date.now(),
  wait = defaultWait,
}) {
  const day = smsDay(config, nowMs);
  const cap = resolveDailyCap(target, config);
  const ticket = randomHex(32);
  const ticketHash = await sha256Hex(ticket);

  const results = await db.transaction([
    { sql: sql['auth/lock_party'], params: [party], key: 'lock_party' },
    { sql: sql['auth/sms_budget_ensure'], params: [day], key: 'sms_budget_ensure' },
    { sql: sql['auth/sms_budget_lock'], params: [day], key: 'sms_budget_lock' },
    { sql: sql['auth/phone_replay_lookup'], params: [party, targetHmac, null, 0], key: 'phone_replay_lookup' },
    { sql: sql['auth/phone_issue'], params: [ticketHash, party, targetHmac, day, cap, isTest], key: 'phone_issue' },
  ]);

  const replayRow = results[3]?.[0] ?? null;
  const issueRow = results[4]?.[0] ?? null;

  if (!issueRow?.eligible) {
    throw fail(403, 'forbidden');
  }

  if (replayRow) {
    const replayed = await waitForReplay({ db, sql, target, party, replayRow, wait });
    if (replayed) {
      return {
        ticket: replayed.ticket,
        phone: e164,
        sessionInfo: replayed.sessionInfo,
        replayed: true,
      };
    }
    throw fail(429, 'too_many_codes');
  }

  if (!issueRow.issued) {
    throw fail(429, 'too_many_codes');
  }
  if (issueRow.taken) {
    throw fail(409, 'phone_taken');
  }

  const sessionInfo = await sendAndSealPhoneTicket({
    db,
    sql,
    target,
    firebase,
    party,
    ticket,
    ticketHash,
    e164,
    recaptchaToken,
  });
  return { ticket, phone: e164, sessionInfo, replayed: false };
}

/**
 * Resends or replays a phone verification SMS ticket using row-lock serialization.
 */
export async function phoneResend({
  db,
  sql,
  target,
  config,
  firebase,
  party,
  ticket,
  e164,
  targetHmac,
  isTest,
  recaptchaToken,
  nowMs = Date.now(),
  wait = defaultWait,
}) {
  const day = smsDay(config, nowMs);
  const cap = resolveDailyCap(target, config);
  const ticketHash = await sha256Hex(ticket);

  const results = await db.transaction([
    { sql: sql['auth/lock_party'], params: [party], key: 'lock_party' },
    { sql: sql['auth/sms_budget_ensure'], params: [day], key: 'sms_budget_ensure' },
    { sql: sql['auth/sms_budget_lock'], params: [day], key: 'sms_budget_lock' },
    {
      sql: sql['auth/phone_replay_lookup'],
      params: [party, targetHmac, ticketHash, 1],
      key: 'phone_replay_lookup',
    },
    {
      sql: sql['auth/phone_resend_issue'],
      params: [ticketHash, party, targetHmac, day, cap, isTest],
      key: 'phone_resend_issue',
    },
  ]);

  const replayRow = results[3]?.[0] ?? null;
  const issueRow = results[4]?.[0] ?? null;

  if (!issueRow?.eligible) {
    throw fail(403, 'forbidden');
  }

  if (replayRow) {
    const replayed = await waitForReplay({ db, sql, target, party, replayRow, wait });
    if (replayed) {
      return {
        ticket: replayed.ticket,
        phone: e164,
        sessionInfo: replayed.sessionInfo,
        replayed: true,
      };
    }
    throw fail(429, 'too_many_codes');
  }

  if (!issueRow.valid) {
    throw fail(400, 'invalid_argument', { field: 'ticket' });
  }
  if (!issueRow.issued) {
    throw fail(429, 'too_many_codes');
  }
  if (issueRow.taken) {
    throw fail(409, 'phone_taken');
  }

  const sessionInfo = await sendAndSealPhoneTicket({
    db,
    sql,
    target,
    firebase,
    party,
    ticket,
    ticketHash,
    e164,
    recaptchaToken,
  });
  return { ticket, phone: e164, sessionInfo, replayed: false };
}

function publicErrorPayload(error) {
  const code =
    typeof error?.code === 'string' && PUBLIC_CODE_PATTERN.test(error.code)
      ? error.code
      : 'unavailable';
  const payload = { code };
  if (typeof error?.field === 'string' && error.field) {
    payload.field = error.field;
  }
  if (typeof error?.connector === 'string' && error.connector) {
    payload.connector = error.connector;
  }
  return payload;
}

function formatErrorForPhoneScreen(error, texts) {
  const code = error?.code ?? 'unavailable';
  const field = error?.field ?? '';
  if (code === 'challenge_failed') {
    return texts.error_human_check ?? 'Human check failed.';
  }
  if (code === 'invalid_phone' || (code === 'invalid_argument' && field === 'phone')) {
    return texts.error_phone_format ?? 'Invalid phone number.';
  }
  if (code === 'invalid_argument' && field === 'code') {
    return texts.error_code_format ?? 'Invalid code format.';
  }
  if (code === 'invalid_ticket' || (code === 'invalid_argument' && field === 'ticket')) {
    return texts.error_phone_ticket_expired ?? 'Verification ticket expired.';
  }
  if (code === 'invalid_code') {
    return texts.error_invalid_code ?? 'Invalid code.';
  }
  if (code === 'too_many_codes') {
    return texts.error_phone_too_many_codes ?? 'Too many SMS codes sent.';
  }
  if (code === 'phone_taken') {
    return texts.error_phone_taken ?? 'Phone number is already in use.';
  }
  if (code === 'forbidden') {
    return texts.error_forbidden ?? 'Sign in required.';
  }
  if (code === 'invalid_argument') {
    return texts.error_invalid_argument ?? 'Invalid input.';
  }
  return texts.error_unavailable ?? 'Service temporarily unavailable.';
}

function resolveHumanCheckSafe(target, config, allowMissing = false) {
  if (!config?.human) return null;
  if (!allowMissing) return resolveHumanWidgetConfig(target, config);
  try {
    return resolveHumanWidgetConfig(target, config);
  } catch {
    return null;
  }
}

function renderPhoneErrorResponse(request, context, screen, error, extra = {}) {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (isFormPost(request)) {
    const texts = context.config?.texts ?? {};
    const rendered = renderPage(screen, context.config, {
      status,
      error: formatErrorForPhoneScreen(error, texts),
      formActionOrigins: firstPartyFormOrigins(context.target, context.config),
      humanCheck: resolveHumanCheckSafe(context.target, context.config, status >= 500),
      ...extra,
    });
    return htmlResponse(rendered);
  }
  return jsonResponse(publicErrorPayload(error), status);
}

async function isPhoneRegistered(db, sql, party) {
  const rows = await db.query(sql['auth/phone_registered'], [party], 'phone_registered');
  return Boolean(rows?.length);
}

function buildFirebaseOpts(context) {
  return {
    idpHost: context.idpHost ?? null,
    ...(context.fetcher !== undefined ? { fetcher: context.fetcher } : {}),
    ...(typeof context.now === 'function' ? { now: context.now } : {}),
  };
}

/**
 * Handles /auth/phone, /auth/phone/verify, and /auth/phone/resend.
 * Returns null for unrelated paths.
 */
export async function handlePhone(request, url, context) {
  const pathname = url.pathname;
  if (
    pathname !== '/auth/phone' &&
    pathname !== '/auth/phone/verify' &&
    pathname !== '/auth/phone/resend'
  ) {
    return null;
  }

  const { target, config, sql, db, idpHost } = context;
  const nowMs = typeof context.now === 'function' ? context.now() : Date.now();
  const fetcher = context.fetcher ?? globalThis.fetch;

  if (!config?.phone) {
    return jsonResponse({ code: 'not_found' }, 404);
  }

  if ((pathname === '/auth/phone/verify' || pathname === '/auth/phone/resend') && request.method !== 'POST') {
    return jsonResponse({ code: 'not_found' }, 404);
  }

  // GET /auth/phone
  if (pathname === '/auth/phone' && request.method === 'GET') {
    const returnTo = resolveReturnTarget(readReturnInput(url, {}), target, config, idpHost);
    if (!phoneRequired(target, config)) {
      return redirectResponse(returnTo);
    }
    const browser = await resolveBrowser(request, target, db, sql);
    if (!browser) {
      const rendered = renderErrorPage({
        config,
        status: 403,
        title: config.texts?.phone_title,
        message: config.texts?.error_forbidden,
        screen: 'phone',
      });
      return htmlResponse(rendered);
    }
    if (await isPhoneRegistered(db, sql, browser.party)) {
      return redirectResponse(returnTo);
    }
    const firebase = await createFirebaseClient(target, config, buildFirebaseOpts(context));
    const firebaseSiteKey = await firebase.getRecaptchaParam();
    const rendered = renderPage('phone', config, {
      redirectUri: returnTo,
      firebaseSiteKey,
      formActionOrigins: firstPartyFormOrigins(target, config),
      humanCheck: resolveHumanCheckSafe(target, config),
    });
    return htmlResponse(rendered);
  }

  if (pathname === '/auth/phone' && request.method !== 'POST') {
    return jsonResponse({ code: 'not_found' }, 404);
  }

  let input = {};
  let returnTo = resolveReturnTarget(readReturnInput(url, {}), target, config, idpHost);
  let firebaseSiteKey = null;

  // POST /auth/phone
  if (pathname === '/auth/phone') {
    try {
      input = await readInput(request);
      returnTo = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);

      if (!phoneRequired(target, config)) {
        if (isFormPost(request)) return redirectResponse(returnTo);
        return jsonResponse({ phone_required: false }, 200);
      }

      const browser = await resolveBrowser(request, target, db, sql);
      if (!browser) throw fail(403, 'forbidden');

      if (await isPhoneRegistered(db, sql, browser.party)) {
        if (isFormPost(request)) return redirectResponse(returnTo);
        return jsonResponse({ phone: true }, 200);
      }

      await verifyHumanCheck('phone_send', input, target, config, idpHost, fetcher);

      const e164 = normalizePhone(input.phone, allowedPrefixesOf(config));
      const targetHmac = await phoneHmac(target, e164);
      const isTest = await isTestNumber(target, config, e164);
      const firebase = await createFirebaseClient(target, config, buildFirebaseOpts(context));
      firebaseSiteKey = await firebase.getRecaptchaParam();

      const result = await phoneCode({
        db,
        sql,
        target,
        config,
        firebase,
        party: browser.party,
        e164,
        targetHmac,
        isTest,
        recaptchaToken: input.recaptcha,
        nowMs,
      });

      if (isFormPost(request)) {
        const rendered = renderPage('phone-verify', config, {
          ticket: result.ticket,
          phone: result.phone,
          sessionInfo: result.sessionInfo,
          redirectUri: returnTo,
          firebaseSiteKey,
          formActionOrigins: firstPartyFormOrigins(target, config),
          humanCheck: resolveHumanCheckSafe(target, config),
        });
        return htmlResponse(rendered);
      }
      return jsonResponse({ verification: 'phone', ticket: result.ticket }, 200);
    } catch (error) {
      return renderPhoneErrorResponse(request, context, 'phone', error, {
        phone: typeof input.phone === 'string' ? input.phone : '',
        redirectUri: returnTo,
        firebaseSiteKey,
      });
    }
  }

  // POST /auth/phone/resend
  if (pathname === '/auth/phone/resend') {
    let ticket = '';
    let phone = '';
    let sessionInfo = '';
    try {
      input = await readInput(request);
      returnTo = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
      ticket = typeof input.ticket === 'string' ? input.ticket : '';
      phone = typeof input.phone === 'string' ? input.phone : '';
      sessionInfo = typeof input.sessionInfo === 'string' ? input.sessionInfo : '';

      if (!phoneRequired(target, config)) {
        if (isFormPost(request)) return redirectResponse(returnTo);
        return jsonResponse({ phone_required: false }, 200);
      }

      const browser = await resolveBrowser(request, target, db, sql);
      if (!browser) throw fail(403, 'forbidden');

      await verifyHumanCheck('phone_resend', input, target, config, idpHost, fetcher);

      const validTicket = validateTicket(input.ticket);
      const ticketHash = await sha256Hex(validTicket);
      const ticketRows = await db.query(
        sql['auth/phone_ticket_target'],
        [ticketHash, browser.party],
        'phone_ticket_target',
      );
      const ticketRow = ticketRows?.[0];
      if (!ticketRow || !ticketRow.live) {
        throw fail(400, 'invalid_argument', { field: 'ticket' });
      }

      const e164 = normalizePhone(input.phone, allowedPrefixesOf(config));
      const targetHmac = await phoneHmac(target, e164);
      if (!timingSafeEqualHex(targetHmac, ticketRow.target)) {
        throw fail(400, 'invalid_argument', { field: 'ticket' });
      }
      const isTest = await isTestNumber(target, config, e164);
      const firebase = await createFirebaseClient(target, config, buildFirebaseOpts(context));
      firebaseSiteKey = await firebase.getRecaptchaParam();

      const result = await phoneResend({
        db,
        sql,
        target,
        config,
        firebase,
        party: browser.party,
        ticket: validTicket,
        e164,
        targetHmac,
        isTest,
        recaptchaToken: input.recaptcha,
        nowMs,
      });

      if (isFormPost(request)) {
        const rendered = renderPage('phone-verify', config, {
          ticket: result.ticket,
          phone: result.phone,
          sessionInfo: result.sessionInfo,
          redirectUri: returnTo,
          firebaseSiteKey,
          done: 'resend',
          formActionOrigins: firstPartyFormOrigins(target, config),
          humanCheck: resolveHumanCheckSafe(target, config),
        });
        return htmlResponse(rendered);
      }
      return jsonResponse({ sent: true }, 200);
    } catch (error) {
      return renderPhoneErrorResponse(request, context, 'phone-verify', error, {
        ticket,
        phone,
        sessionInfo,
        redirectUri: returnTo,
        firebaseSiteKey,
      });
    }
  }

  // POST /auth/phone/verify
  let ticket = '';
  let phone = '';
  let sessionInfo = '';
  let ticketHash = null;
  let discardOnInvalid = false;
  try {
    input = await readInput(request);
    returnTo = resolveReturnTarget(readReturnInput(url, input), target, config, idpHost);
    ticket = typeof input.ticket === 'string' ? input.ticket : '';
    phone = typeof input.phone === 'string' ? input.phone : '';
    sessionInfo = typeof input.sessionInfo === 'string' ? input.sessionInfo : '';

    if (!phoneRequired(target, config)) {
      if (isFormPost(request)) return redirectResponse(returnTo);
      return jsonResponse({ phone_required: false }, 200);
    }

    const browser = await resolveBrowser(request, target, db, sql);
    if (!browser) throw fail(403, 'forbidden');

    const validTicket = validateTicket(input.ticket);
    const code = normalizeOtpCode(input.code);
    const validSessionInfo = validateSessionInfo(input.sessionInfo);
    ticketHash = await sha256Hex(validTicket);

    const attemptRows = await db.query(
      sql['auth/phone_verify_attempt'],
      [ticketHash, browser.party],
      'phone_verify_attempt',
    );
    const attempt = attemptRows?.[0];
    if (!attempt) {
      throw fail(400, 'invalid_argument', { field: 'ticket' });
    }
    discardOnInvalid = Number(attempt.attempts) >= 5;

    const expectedCode = await ticketCodeHmac(target, ticketHash, validSessionInfo);
    if (!timingSafeEqualHex(expectedCode, attempt.code)) {
      await discardTicket(db, sql, ticketHash);
      throw fail(400, 'invalid_argument', { field: 'ticket' });
    }

    const firebase = await createFirebaseClient(target, config, buildFirebaseOpts(context));
    if (!firebase.emulator && isFormPost(request)) {
      firebaseSiteKey = await firebase.getRecaptchaParam();
    }

    let confirmed;
    try {
      confirmed = await firebase.signInWithPhoneNumber(validSessionInfo, code);
    } catch (error) {
      if (discardOnInvalid || error?.field === 'ticket') {
        await discardTicket(db, sql, ticketHash);
        throw fail(400, 'invalid_argument', { field: 'ticket' });
      }
      throw error;
    }

    try {
      let confirmedE164;
      try {
        confirmedE164 = normalizePhone(confirmed.phoneNumber, allowedPrefixesOf(config));
      } catch {
        await discardTicket(db, sql, ticketHash);
        throw fail(400, 'invalid_argument', { field: 'ticket' });
      }
      const confirmedHmac = await phoneHmac(target, confirmedE164);
      if (!timingSafeEqualHex(confirmedHmac, attempt.target)) {
        await discardTicket(db, sql, ticketHash);
        throw fail(400, 'invalid_argument', { field: 'ticket' });
      }
      const isTest = await isTestNumber(target, config, confirmedE164);
      const consumedRows = await db.query(
        sql['auth/phone_verify_consume'],
        [ticketHash, browser.party, confirmedHmac, isTest],
        'phone_verify_consume',
      );
      const consumed = consumedRows?.[0];
      if (!consumed?.valid) {
        throw fail(400, 'invalid_argument', { field: 'ticket' });
      }
      if (!consumed.inserted && !consumed.already_registered) {
        throw fail(409, 'phone_taken');
      }
    } finally {
      await firebase.discard(confirmed.idToken);
    }

    if (isFormPost(request)) {
      return redirectResponse(returnTo);
    }
    return jsonResponse({ phone: true }, 200);
  } catch (error) {
    return renderPhoneErrorResponse(request, context, 'phone-verify', error, {
      ticket,
      phone,
      sessionInfo,
      redirectUri: returnTo,
      firebaseSiteKey,
    });
  }
}

// ── AuthSystem delegation hooks (F9 Gate 2 P1-4: always throw errors, never return {error,status}) ──

export async function systemCheckSiteKey(target, config, opts = {}) {
  if (!config?.phone || !phoneRequired(target, config)) {
    return { site_key: null };
  }
  const firebase = await createFirebaseClient(target, config, opts);
  if (firebase.emulator) {
    return { site_key: null };
  }
  const siteKey = await firebase.getRecaptchaParam();
  return { site_key: siteKey };
}

export async function systemCheckStart(db, sql, target, config, args, opts = {}) {
  const [partyRaw, phoneRaw, recaptchaRaw, contextRaw] = Array.isArray(args) ? args : [];
  const party = partyArgument(partyRaw);
  const ctx = contextArgument(contextRaw);
  if (!config?.phone || !phoneRequired(target, config)) {
    throw fail(404, 'not_found');
  }
  if (!db) throw fail(503, 'unavailable');

  const e164 = normalizePhone(phoneRaw, allowedPrefixesOf(config));
  const firebase = await createFirebaseClient(target, config, opts);
  if (!firebase.emulator) {
    if (typeof recaptchaRaw !== 'string' || !recaptchaRaw.trim()) {
      throw fail(400, 'recaptcha_failed', { field: firebase.config.challengeField });
    }
  }

  const nowMs = typeof opts.now === 'function' ? opts.now() : Date.now();
  const day = smsDay(config, nowMs);
  const cap = resolveDailyCap(target, config);
  const targetHmac = await phoneHmac(target, e164);
  const rawTicket = randomHex(32);
  const ticketHash = await sha256Hex(rawTicket);

  const results = await db.transaction([
    { sql: sql['auth/lock_party'], params: [party], key: 'lock_party' },
    { sql: sql['auth/sms_budget_ensure'], params: [day], key: 'sms_budget_ensure' },
    { sql: sql['auth/sms_budget_lock'], params: [day], key: 'sms_budget_lock' },
    { sql: sql['auth/check_issue'], params: [ticketHash, party, targetHmac, day, cap], key: 'check_issue' },
  ]);

  const row = results[3]?.[0] ?? null;
  if (!row?.eligible) {
    throw fail(403, 'phone_unregistered');
  }
  if (!row.issued) {
    throw fail(429, 'too_many_codes');
  }
  if (!row.matched) {
    throw fail(400, 'phone_mismatch');
  }

  let sessionInfo;
  try {
    sessionInfo = await firebase.sendVerificationCode(e164, recaptchaRaw);
  } catch (error) {
    await discardTicket(db, sql, ticketHash);
    if (error?.code === 'invalid_argument' && error?.field === 'phone') {
      throw fail(400, 'invalid_phone', { field: 'phone' });
    }
    if (error?.code === 'invalid_argument' && error?.field === firebase.config.challengeField) {
      throw fail(400, 'recaptcha_failed', { field: firebase.config.challengeField });
    }
    throw error;
  }

  try {
    const checkDigest = await checkCodeHmac(target, ticketHash, ctx, sessionInfo);
    const updated = await db.query(
      sql['auth/check_attach_session'],
      [ticketHash, party, checkDigest],
      'check_attach_session',
    );
    if (!updated?.length) {
      throw fail(400, 'invalid_ticket', { field: 'ticket' });
    }
  } catch (error) {
    await discardTicket(db, sql, ticketHash);
    throw error;
  }

  return { ticket: `${rawTicket}.${sessionInfo}` };
}

export async function systemCheckFinish(db, sql, target, config, args, opts = {}) {
  const [partyRaw, ticketRaw, codeRaw, contextRaw] = Array.isArray(args) ? args : [];
  const party = partyArgument(partyRaw);
  const ctx = contextArgument(contextRaw);
  if (!config?.phone || !phoneRequired(target, config)) {
    throw fail(404, 'not_found');
  }
  if (!db) throw fail(503, 'unavailable');

  if (typeof ticketRaw !== 'string' || ticketRaw.length <= 65 || ticketRaw[64] !== '.') {
    throw fail(400, 'invalid_ticket', { field: 'ticket' });
  }
  const rawTicket = ticketRaw.slice(0, 64);
  const sessionInfo = ticketRaw.slice(65);
  if (!TICKET_PATTERN.test(rawTicket) || sessionInfo.length < 1 || sessionInfo.length > SESSION_INFO_MAX) {
    throw fail(400, 'invalid_ticket', { field: 'ticket' });
  }

  let code;
  try {
    code = normalizeOtpCode(codeRaw);
  } catch {
    throw fail(400, 'invalid_code', { field: 'code' });
  }

  const ticketHash = await sha256Hex(rawTicket);
  const attemptRows = await db.query(
    sql['auth/check_attempt'],
    [ticketHash, party],
    'check_attempt',
  );
  const attempt = attemptRows?.[0];
  if (!attempt) {
    throw fail(400, 'invalid_ticket', { field: 'ticket' });
  }

  const expectedDigest = await checkCodeHmac(target, ticketHash, ctx, sessionInfo);
  if (!timingSafeEqualHex(expectedDigest, attempt.code)) {
    await discardTicket(db, sql, ticketHash);
    throw fail(400, 'invalid_ticket', { field: 'ticket' });
  }

  const firebase = await createFirebaseClient(target, config, opts);
  let confirmed;
  try {
    confirmed = await firebase.signInWithPhoneNumber(sessionInfo, code);
  } catch (error) {
    if (Number(attempt.attempts) >= 5 || error?.field === 'ticket') {
      await discardTicket(db, sql, ticketHash);
      throw fail(400, 'invalid_ticket', { field: 'ticket' });
    }
    throw error;
  }

  let confirmedE164;
  try {
    try {
      confirmedE164 = normalizePhone(confirmed.phoneNumber, allowedPrefixesOf(config));
    } catch {
      await discardTicket(db, sql, ticketHash);
      throw fail(400, 'phone_mismatch');
    }
    const confirmedHmac = await phoneHmac(target, confirmedE164);
    if (!timingSafeEqualHex(confirmedHmac, attempt.target)) {
      await discardTicket(db, sql, ticketHash);
      throw fail(400, 'phone_mismatch');
    }

    const consumedRows = await db.query(
      sql['auth/check_consume'],
      [ticketHash, party],
      'check_consume',
    );
    const consumed = consumedRows?.[0];
    if (!consumed?.valid) {
      throw fail(400, 'invalid_ticket', { field: 'ticket' });
    }
    if (!consumed.has_phone) {
      throw fail(403, 'phone_unregistered');
    }
    if (!consumed.matched) {
      throw fail(400, 'phone_mismatch');
    }
  } finally {
    await firebase.discard(confirmed.idToken);
  }

  return { phone: confirmedE164 };
}

export { timingSafeEqualString };
