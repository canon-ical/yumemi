// yumemi yumemi/server/aws ── 口 4 つが共有する「署名して fetch して返りを読む」1 本(0.16)。
// creds = `{keyId, secret, sessionToken?, region, fetch?, now?}`(`fromEnv` の返りに、test が `fetch`・`now` を足す)。
// 失敗(200 番台でない・fetch が落ちた)は `Error` に `code`(AWS の型の名、無ければ `http_<status>`)・`status` を付けて投げる。
// 鍵・session token・署名は message にも log にも出さない。
import { sign } from "./sigv4.mjs";

const decoder = new TextDecoder();

// AWS の誤り(`x-amzn-errortype`、SQS の query 互換の `x-amzn-query-error`、本文の `__type` か `code`、REST の XML の `<Code>`)から型の名を取る
function errorCode(response, parsed, text) {
  const raw =
    response.headers.get("x-amzn-query-error")?.split(";")[0] ||
    response.headers.get("x-amzn-errortype") ||
    (parsed && typeof parsed === "object" ? parsed.__type || parsed.code || parsed.Code : "") ||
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
  const signed = await sign(request, {
    keyId: creds.keyId,
    secret: creds.secret,
    sessionToken: creds.sessionToken,
    region,
    service,
    now: creds.now ? creds.now() : new Date(),
  });
  const doFetch = creds.fetch ?? globalThis.fetch;
  let response;
  try {
    response = await doFetch(request.url, {
      method: request.method,
      headers: { ...request.headers, ...signed },
      body: request.body ?? undefined,
    });
  } catch (cause) {
    throw Object.assign(new Error(`${label} failed (fetch)`, { cause }), { code: "fetch_failed", status: null });
  }
  const text = typeof response.text === "function" ? await response.text() : "";
  let parsed = null;
  if (text !== "") {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = parse === "text" ? text : null;
    }
  }
  if (response.status < 200 || response.status >= 300) {
    const message = parsed && typeof parsed === "object" ? parsed.message || parsed.Message : "";
    throw Object.assign(new Error(`${label} failed (${response.status})${message ? `: ${message}` : ""}`), {
      code: errorCode(response, parsed, text),
      status: response.status,
    });
  }
  if (parse === "text") return text;
  return text === "" ? null : (parsed ?? text);
}

/** 返り値の読み用:endpoint の host から region を取る(`<service>.<region>.amazonaws.com` の形だけ、無ければ undefined)。 */
export function regionOf(host, service) {
  const match = new RegExp(`(?:^|\\.)${service}\\.([a-z0-9-]+)\\.amazonaws\\.com(?:\\.cn)?$`).exec(host);
  return match ? match[1] : undefined;
}
