// yumemi yumemi/auth ── メール送信(Workers send_email / RFC 5322・2047 MIME)・伏せ字ログ・配信停止トークン検証(spec-03 / spec-04)。
// `cloudflare:email` はトップレベル静的 import 禁止(Node 24 / Lambda ロード時クラッシュ防止のため動的 import のみ)。
import { mailStopMac, timingSafeEqualString } from './crypto.mjs';

const encoder = new TextEncoder();

const CONTROL_CHARS = /[\x00-\x1f\x7f]/;
const PARTY_ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const STOP_MAC_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SAFE_ERROR_CODE_PATTERN = /^(?:E_[A-Z_]{1,80}|[A-Za-z0-9_]{1,80})$/;

const unavailable = (reason) =>
  Object.assign(new Error('unavailable'), { status: 503, code: 'unavailable', reason });

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/**
 * from ヘッダ値の制御文字・空値検査。違反時は 503 unavailable を投げる。
 */
export function validateFromAddress(rawFrom) {
  if (typeof rawFrom !== 'string') throw unavailable('mail_from_invalid');
  const trimmed = rawFrom.trim();
  if (!trimmed || CONTROL_CHARS.test(trimmed)) throw unavailable('mail_from_invalid');
  return trimmed;
}

export function extractEnvelopeAddress(fromHeader) {
  const safe = validateFromAddress(fromHeader);
  const match = /<([^<>@\s]+@[^<>@\s]+)>\s*$/.exec(safe);
  const addr = (match ? match[1] : safe).trim();
  if (!/^[^<>@\s]+@[^<>@\s]+$/.test(addr)) throw unavailable('mail_from_invalid');
  return addr;
}

/**
 * RFC 2047 Base64 ヘッダエンコーダ。
 * UTF-8 コードポイント境界ごとに最大 45 bytes(Base64 60 字、全体 72 字 <= 75 字上限)へ分割して折り返す。
 */
export function encodeRfc2047Text(text) {
  const value = String(text ?? '');
  if (/^[\x20-\x7e]*$/.test(value) && !value.includes('=?') && value.length <= 66) {
    return value;
  }
  const chunks = [];
  let currentBytes = [];
  for (const ch of value) {
    const chBytes = encoder.encode(ch);
    if (currentBytes.length + chBytes.length > 45 && currentBytes.length > 0) {
      chunks.push(new Uint8Array(currentBytes));
      currentBytes = [];
    }
    for (let i = 0; i < chBytes.length; i += 1) {
      currentBytes.push(chBytes[i]);
    }
  }
  if (currentBytes.length > 0) chunks.push(new Uint8Array(currentBytes));
  return chunks.map((bytes) => `=?UTF-8?B?${bytesToBase64(bytes)}?=`).join('\r\n ');
}

export function formatRfc5322Address(rawFrom) {
  const trimmed = validateFromAddress(rawFrom);
  const match = /^(.+?)\s*<([^<>@\s]+@[^<>@\s]+)>\s*$/.exec(trimmed);
  if (!match) {
    if (!/^[^<>@\s]+@[^<>@\s]+$/.test(trimmed)) throw unavailable('mail_from_invalid');
    return trimmed;
  }
  const rawName = match[1].trim().replace(/^"(.*)"$/, '$1');
  const addr = match[2].trim();
  if (/^[A-Za-z0-9 !#$%&'*+/=?^_`{|}~-]+$/.test(rawName)) {
    return `"${rawName}" <${addr}>`;
  }
  // atext 外の印字可能 ASCII(`,` `.` `"` 等)は quoted-string に包む(素のままだと `Acme, Inc` が 2 つの宛名に割れる)
  if (/^[\x20-\x7e]+$/.test(rawName) && !rawName.includes('=?')) {
    return `"${rawName.replace(/["\\]/g, '\\$&')}" <${addr}>`;
  }
  return `${encodeRfc2047Text(rawName)} <${addr}>`;
}

function wrapBase64Body(text) {
  const bytes = encoder.encode(String(text ?? '').replace(/\r?\n/g, '\r\n'));
  const b64 = bytesToBase64(bytes);
  const lines = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

export function buildMimeMessage({
  from,
  to,
  subject,
  text,
  date = new Date(),
  id = crypto.randomUUID(),
}) {
  const envelopeFrom = extractEnvelopeAddress(from);
  const recipient = String(to ?? '').trim();
  if (!recipient || CONTROL_CHARS.test(recipient)) throw unavailable('mail_to_invalid');
  const domain = envelopeFrom.split('@')[1] || 'localhost';
  const messageId = `<${id}@${domain}>`;
  return [
    `Message-ID: ${messageId}`,
    `Date: ${date.toUTCString()}`,
    `From: ${formatRfc5322Address(from)}`,
    `To: ${recipient}`,
    `Subject: ${encodeRfc2047Text(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Body(text),
    '',
  ].join('\r\n');
}

/**
 * Workers send_email 呼び出し。
 * まず MessageBuilder 形式オブジェクトで送り、EmailMessage 要求エラー時のみ動的 import('cloudflare:email') に切り替える。
 */
export async function sendWorkersEmail(env, bindingName, message) {
  const binding = env?.[bindingName];
  if (!binding || typeof binding.send !== 'function') {
    throw Object.assign(new Error('mail binding missing'), { code: 'E_MAIL_BINDING_MISSING' });
  }
  validateFromAddress(message?.from);
  try {
    return await binding.send(message);
  } catch (error) {
    if (!/EmailMessage/i.test(String(error?.message ?? ''))) throw error;
    const { EmailMessage } = await import('cloudflare:email');
    const rawMime = buildMimeMessage(message);
    const mimeMsg = new EmailMessage(extractEnvelopeAddress(message.from), message.to, rawMime);
    return binding.send(mimeMsg);
  }
}

export function createWorkersEmailSender(env, bindingName) {
  return (message) => sendWorkersEmail(env, bindingName, message);
}

/**
 * 送信失敗エラーから URL・メール local-part・32 桁以上 hex・電話番号・6 桁確認コードを完全除去する。
 */
export function sanitizeMailFailure(error) {
  const detail = String(error?.message ?? 'mail failure')
    .replace(/https?:\/\/[^\s"'<>]+/g, '[url]')
    .replace(/[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@([A-Za-z0-9.-]+)/g, '[address@$1]')
    .replace(/\b[a-f0-9]{32,}\b/gi, '[opaque]')
    .replace(/\+?[0-9][0-9 ().-]{5,}[0-9]/g, '[number]')
    .replace(/\b[0-9]{6}\b/g, '[code]')
    .slice(0, 400);
  const rawCode = typeof error?.code === 'string' ? error.code : '';
  return {
    error_code: SAFE_ERROR_CODE_PATTERN.test(rawCode) ? rawCode : null,
    error_message: detail,
  };
}

export function createRecordedMailer(rawSend) {
  return async (message) => {
    const context = {
      component: 'auth_mail',
      recipient_domain: String(message?.to ?? '').split('@').at(-1) ?? null,
    };
    try {
      const result = await rawSend(message);
      console.log(
        JSON.stringify({
          ...context,
          at: new Date().toISOString(),
          status: 'accepted',
          message_id: result?.messageId ?? result?.MessageId ?? null,
        }),
      );
      return result;
    } catch (cause) {
      console.error(
        JSON.stringify({
          ...context,
          at: new Date().toISOString(),
          status: 'failed',
          ...sanitizeMailFailure(cause),
        }),
      );
      throw Object.assign(new Error('upstream_unavailable', { cause }), {
        status: 503,
        code: 'upstream_unavailable',
        connector: 'mail',
      });
    }
  };
}

/**
 * 配信停止トークン `<partyId>.<mac>` を検証し、正当な場合のみ partyId を返す。
 */
export async function verifyMailStopToken(target, token) {
  if (typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0 || dot >= token.length - 1) return null;
  const partyId = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  if (!PARTY_ID_PATTERN.test(partyId) || !STOP_MAC_PATTERN.test(mac)) return null;
  const expected = await mailStopMac(target, partyId);
  return timingSafeEqualString(mac, expected) ? partyId : null;
}

export async function createMailStopUrl(target, idpHost, partyId) {
  const mac = await mailStopMac(target, partyId);
  return `https://${idpHost}/auth/mail/stop?t=${partyId}.${mac}`;
}

/**
 * 確認コードメールの件名・本文を展開する(config.texts は flat snake_case)。
 */
export function renderCodeMail(config, code) {
  const brand = config?.brand?.name ?? '';
  const subject = String(config?.texts?.code_mail_subject ?? '').replaceAll('{brand}', brand);
  const text = String(config?.texts?.code_mail_body ?? '')
    .replaceAll('{brand}', brand)
    .replaceAll('{code}', String(code ?? ''));
  return { subject, text };
}

/**
 * Notice メール本文末尾に配信停止フッターを自動付与する。
 */
export async function appendMailStopFooter(text, target, config, idpHost, partyId) {
  const footer = String(config?.texts?.mail_stop_footer ?? '');
  const url = await createMailStopUrl(target, idpHost, partyId);
  return `${text}\n\n${footer}${url}`;
}
