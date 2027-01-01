// yumemi yumemi/server/aws -- Shared sign-fetch-parse helper for AWS API clients.
// `creds` = `{keyId, secret, sessionToken?, region, fetch?, now?}` (from `fromEnv`, optionally with
// injected `fetch`/`now` for tests). Failures (non-2xx, fetch error, unreadable body, invalid body
// type) throw an `Error` with `code` (AWS error type or `http_<status>`) and `status`. Credentials,
// session tokens, and signatures are never included in messages or logs; AWS error messages (which
// can echo canonicalized requests containing `x-amz-security-token`) are redacted before truncation.
import { sign } from "./sigv4.mjs";

// Maximum length (characters) of an appended AWS error message.
const messageLimit = 200;
// Treat HTTP 410 as `GoneException` even without error headers (API Gateway `@connections` may omit them).
const fixedCodes = { 410: "GoneException" };

const fail = (message, code, status, cause) => Object.assign(new Error(message, cause === undefined ? undefined : { cause }), { code, status });
const isBody = (body) => body == null || typeof body === "string" || body instanceof Uint8Array;

// Redact secret and session token from AWS messages before truncating so partial values never leak.
function redact(message, creds) {
  let text = String(message);
  for (const value of [creds.sessionToken, creds.secret]) if (value) text = text.split(value).join("[redacted]");
  return text.length > messageLimit ? `${text.slice(0, messageLimit)}…` : text;
}

// Extract AWS error code from fixed status mapping, `x-amzn-query-error`, `x-amzn-errortype`, JSON `__type`/`code`/`Code`, or XML `<Code>`.
function errorCode(response, parsed, text) {
  const raw =
    fixedCodes[response.status] ||
    response.headers.get("x-amzn-query-error")?.split(";")[0] ||
    response.headers.get("x-amzn-errortype") ||
    (parsed && typeof parsed === "object" ? [parsed.__type, parsed.code, parsed.Code].find((x) => typeof x === "string" && x) : "") ||
    /<Code>([^<]+)<\/Code>/.exec(text)?.[1] ||
    "";
  const name = String(raw).split(":")[0].split("#").pop();
  return name || `http_${response.status}`;
}

/**
 * Signs and sends an HTTP request, returning parsed JSON on 2xx (`null` if empty, raw text if not
 * JSON). `request` = `{method, url, headers?, body?}`. `service` and `region` control SigV4 signing;
 * `label` prefixes error messages. Pass `parse: "text"` to return the raw body (e.g. CloudFront XML).
 */
export async function call(request, { creds, service, region = creds.region, label, parse = "json" }) {
  if (!isBody(request.body)) throw fail(`${label} failed (body must be a string or Uint8Array)`, "invalid_body", null);
  let signed;
  try {
    signed = await sign(request, {
      keyId: creds.keyId,
      secret: creds.secret,
      sessionToken: creds.sessionToken,
      region,
      service,
      now: creds.now ? creds.now() : new Date(),
    });
  } catch (cause) {
    throw fail(`${label} failed (sign)`, "sign_failed", null, cause);
  }
  const doFetch = creds.fetch ?? globalThis.fetch;
  let response;
  try {
    response = await doFetch(request.url, {
      method: request.method,
      headers: { ...request.headers, ...signed },
      body: request.body ?? undefined,
    });
  } catch (cause) {
    throw fail(`${label} failed (fetch)`, "fetch_failed", null, cause);
  }
  let text = "";
  try {
    if (typeof response.text === "function") text = await response.text();
  } catch (cause) {
    throw fail(`${label} failed (read ${response.status})`, "read_failed", response.status, cause);
  }
  let parsed = null;
  if (text !== "") {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = parse === "text" ? text : null;
    }
  }
  if (response.status < 200 || response.status >= 300) {
    const message = parsed && typeof parsed === "object" ? [parsed.message, parsed.Message].find((x) => typeof x === "string" && x) : "";
    throw fail(`${label} failed (${response.status})${message ? `: ${redact(message, creds)}` : ""}`, errorCode(response, parsed, text), response.status);
  }
  if (parse === "text") return text;
  return text === "" ? null : (parsed ?? text);
}

/** Extracts the signing region from `<service>.<region>.amazonaws.com`, or `undefined`. */
export function regionOf(host, service) {
  const match = new RegExp(`(?:^|\\.)${service}\\.([a-z0-9-]+)\\.amazonaws\\.com(?:\\.cn)?$`).exec(host);
  return match ? match[1] : undefined;
}
