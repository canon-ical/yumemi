// yumemi yumemi/server/aws ── AWS Signature Version 4(0.16、Lambda の指し先の口)。WebCrypto(`crypto.subtle`)だけ、依存なし。
// musearch の `api/src/sigv4.mjs`(GET だけ・本文なし・session token なし)に、POST・本文の SHA-256・session token・
// 呼ぶ側が足す header(content-type・x-amz-target)の署名を足した。同じ入力が botocore(`botocore.auth.SigV4Auth`)と
// 同じ `authorization` を出すことを `test/yumemi_aws_check.mjs` が縛る(値は `test/fixtures/make_sigv4_botocore.py` が作る)。
// 鍵は呼ぶ側が渡す。ここは何も log に出さない。

const encoder = new TextEncoder();

const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
const rfc3986 = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const bytesOf = (body) => (body == null ? new Uint8Array(0) : typeof body === "string" ? encoder.encode(body) : body);
const byCode = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);

async function sha256Hex(bytes) {
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}

async function hmac(key, text) {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(text)));
}

/**
 * `request` = `{method, url, headers?, body?}`(body は字か Uint8Array)に署名して、足す header を返す:
 * `authorization`・`x-amz-date`・`x-amz-content-sha256`・(sessionToken があれば)`x-amz-security-token`。
 * 署名する header は、request.headers の全部(名は小文字・値は前後の空白を落として並んだ空白を 1 つに)と、
 * host・x-amz-date・x-amz-content-sha256・x-amz-security-token。呼ぶ側は request.headers と返りを合わせて送る。
 * path は送る形(`new URL(url).pathname`)の各区間をもう一度 RFC 3986 で符号にし(S3 以外の規則)、query は
 * 字に戻して RFC 3986 で符号にし直し、名・値の順に並べる。
 */
export async function sign(request, { keyId, secret, sessionToken, region, service, now = new Date() }) {
  const url = new URL(request.url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const payload = await sha256Hex(bytesOf(request.body));
  const path = (url.pathname || "/").split("/").map(rfc3986).join("/");
  const query = [...url.searchParams]
    .map(([name, value]) => [rfc3986(name), rfc3986(value)])
    .sort(([an, av], [bn, bv]) => byCode([an], [bn]) || byCode([av], [bv]))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  const headers = {};
  for (const [name, value] of Object.entries(request.headers ?? {})) headers[name.toLowerCase()] = String(value).trim().replace(/\s+/g, " ");
  headers.host = url.host;
  headers["x-amz-date"] = amzDate;
  headers["x-amz-content-sha256"] = payload;
  if (sessionToken) headers["x-amz-security-token"] = sessionToken;
  const names = Object.keys(headers).sort();
  const canonical = [
    request.method.toUpperCase(),
    path,
    query,
    names.map((name) => `${name}:${headers[name]}\n`).join(""),
    names.join(";"),
    payload,
  ].join("\n");
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(encoder.encode(canonical))].join("\n");
  let key = encoder.encode(`AWS4${secret}`);
  for (const part of [day, region, service, "aws4_request"]) key = await hmac(key, part);
  const signature = hex(await hmac(key, toSign));
  const out = {
    authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payload,
  };
  if (sessionToken) out["x-amz-security-token"] = sessionToken;
  return out;
}

/**
 * Lambda の実行ロールの一時の鍵を env から読む(`AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`・`AWS_REGION`)。
 * session token が無ければ空(長期の鍵の手元の実行)。鍵か region が無ければ `code: "credentials_missing"` で投げる。
 */
export function fromEnv(env) {
  const keyId = env?.AWS_ACCESS_KEY_ID;
  const secret = env?.AWS_SECRET_ACCESS_KEY;
  const region = env?.AWS_REGION || env?.AWS_DEFAULT_REGION;
  if (!keyId || !secret || !region) {
    throw Object.assign(new Error("AWS credentials missing (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION)"), {
      code: "credentials_missing",
      status: null,
    });
  }
  const creds = { keyId, secret, region };
  if (env.AWS_SESSION_TOKEN) creds.sessionToken = env.AWS_SESSION_TOKEN;
  return creds;
}
