// yumemi yumemi/server/aws ── 口 4 つが共有する「署名して fetch して返りを読む」1 本(0.16)。
// creds = `{keyId, secret, sessionToken?, region, fetch?, now?}`(`fromEnv` の返りに、test が `fetch`・`now` を足す)。
// 失敗(200 番台でない・fetch が落ちた・本文が読めない・送る本文の形が違う)は `Error` に `code`(AWS の型の名、無ければ
// `http_<status>`)・`status` を付けて投げる。鍵・session token・署名は message にも log にも出さない ── AWS の誤りの message は
// 署名の合わない時に正規化した要求(`x-amz-security-token:<値>` の行)を返すので、鍵と token を伏せ、長さで切ってから足す。
import { sign } from "./sigv4.mjs";

// AWS の message を足す長さの上限(字)
const messageLimit = 200;
// 410 は header が無くても `GoneException`(API Gateway の `@connections` は本文 `{"message":"Gone"}` か空のことがある)
const fixedCodes = { 410: "GoneException" };

const fail = (message, code, status, cause) => Object.assign(new Error(message, cause === undefined ? undefined : { cause }), { code, status });
const isBody = (body) => body == null || typeof body === "string" || body instanceof Uint8Array;

// AWS の message から鍵と session token を伏せ、長さで切る(伏せてから切るので、切れ端に値が残らない)
function redact(message, creds) {
  let text = String(message);
  for (const value of [creds.sessionToken, creds.secret]) if (value) text = text.split(value).join("[redacted]");
  return text.length > messageLimit ? `${text.slice(0, messageLimit)}…` : text;
}

// AWS の誤り(410 は固定、`x-amzn-errortype`、SQS の query 互換の `x-amzn-query-error`、本文の `__type` か `code`、REST の XML の `<Code>`)から型の名を取る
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
 * 署名して送り、200 番台なら本文を JSON に読んだ値(空なら `null`、JSON でなければ字)を返す。
 * `request` = `{method, url, headers?, body?}`、`service` は署名の service、`region` は署名の region(口が URL から決める)。
 * `label` は失敗の message に入れる口の名。`parse: "text"` は本文を字のまま返す(CloudFront の XML)。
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

/** 署名の region を endpoint の host から取る(`<service>.<region>.amazonaws.com` の形だけ、無ければ undefined)。 */
export function regionOf(host, service) {
  const match = new RegExp(`(?:^|\\.)${service}\\.([a-z0-9-]+)\\.amazonaws\\.com(?:\\.cn)?$`).exec(host);
  return match ? match[1] : undefined;
}
