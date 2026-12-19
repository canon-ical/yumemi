// yumemi yumemi/server/aws ── SES v2 SendEmail(外部 SDK 無し、既存 aws/call.mjs + sigv4.mjs 使用)。
import { call } from './call.mjs';
import { fromEnv } from './sigv4.mjs';
import { formatRfc5322Address } from '../../auth/mail.mjs';

/**
 * SES v2 SendEmail (`POST https://email.<region>.amazonaws.com/v2/email/outbound-emails`, SigV4 service = "ses").
 * `message` = `{ from, to, subject, text }`.
 * リージョンは `sesRegion` (`SES_REGION`) が非空なら優先し、無ければ `creds.region` (`AWS_REGION`) を使う。
 */
export async function sendSesEmail(message, { creds, sesRegion } = {}) {
  const region =
    typeof sesRegion === 'string' && sesRegion.trim() ? sesRegion.trim() : creds.region;
  const toList = Array.isArray(message.to) ? message.to : [message.to];
  const payload = {
    FromEmailAddress: formatRfc5322Address(message.from),
    Destination: {
      ToAddresses: toList,
    },
    Content: {
      Simple: {
        Subject: {
          Data: message.subject,
          Charset: 'UTF-8',
        },
        Body: {
          Text: {
            Data: message.text,
            Charset: 'UTF-8',
          },
        },
      },
    },
  };
  const response = await call(
    {
      method: 'POST',
      url: `https://email.${region}.amazonaws.com/v2/email/outbound-emails`,
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    },
    {
      creds,
      service: 'ses',
      region,
      label: 'ses SendEmail',
    },
  );
  return { messageId: response?.MessageId ?? null };
}

export function createLambdaSesSender(env, target) {
  return async (message) => {
    const creds = fromEnv(env);
    const sesRegion = target.vars('SES_REGION');
    return sendSesEmail(message, { creds, sesRegion });
  };
}
