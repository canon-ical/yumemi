// yumemi yumemi/server/aws ── AWS Signature Version 4(0.16、Lambda の指し先の口)。WebCrypto(`crypto.subtle`)だけ、依存なし。
// musearch の `api/src/sigv4.mjs`(GET だけ・本文なし・session token なし)に、POST・本文の SHA-256・session token・
// 呼ぶ側が足す header(content-type・x-amz-target)の署名を足した。同じ入力が botocore(`botocore.auth.SigV4Auth`)と
// 同じ `authorization` を出すことを `test/yumemi_aws_check.mjs` が縛る(値は `test/fixtures/make_sigv4_botocore.py` が作る)。
// 正規化の規則と S3 の presign は yumemi-016-b11a で botocore に揃えた(`presign` の値も同じ fixture が縛る)。
// 鍵は呼ぶ側が渡す。ここは何も log に出さない。

const encoder = new TextEncoder();

const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
/** RFC 3986 の符号(英数と `-_.~` の外を全部)。S3 の key の区間の符号に口が使う */
export const rfc3986 = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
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
 * 署名する header は、request.headers のうち botocore が外す 4 つ(`user-agent`・`expect`・`transfer-encoding`・
 * `x-amzn-trace-id`)を除いた全部(名は小文字・値は前後の空白を落として並んだ空白を 1 つに)と、
 * host・x-amz-date・x-amz-content-sha256・x-amz-security-token。呼ぶ側は request.headers と返りを合わせて送る。
 * 正規化の規則は botocore に揃える(yumemi-016-b11a、C3 のゲート 2 の P1-4):path は S3 以外では空の区間(`//`)を畳み、
 * 各区間をもう一度 RFC 3986 で符号にする。S3(`service: "s3"`)は送る形のまま。query は送る形の字のまま(`+`・`*`・`%7E` を
 * 符号にし直さない)、名・値の順に並べる。
 */
export async function sign(request, { keyId, secret, sessionToken, region, service, now = new Date() }) {
  const url = new URL(request.url);
  const amzDate = stamp(now);
  const payload = await sha256Hex(bytesOf(request.body));
  const headers = {};
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    const lower = name.toLowerCase();
    if (!unsigned.has(lower)) headers[lower] = String(value).trim().replace(/\s+/g, " ");
  }
  headers.host = url.host;
  headers["x-amz-date"] = amzDate;
  headers["x-amz-content-sha256"] = payload;
  if (sessionToken) headers["x-amz-security-token"] = sessionToken;
  const { names, signature, scope } = await signed({ method: request.method, url, headers, payload, keyId, secret, region, service, amzDate });
  const out = {
    authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payload,
  };
  if (sessionToken) out["x-amz-security-token"] = sessionToken;
  return out;
}

/**
 * S3 の presign(yumemi-016-b11a)。`url` は object の URL(key は区間ごとに RFC 3986 で符号にした形、`/` はそのまま)で、
 * 返りは期限付きの URL の字。署名するのは host と `headers`(上げる人が同じ値で送る header ── PUT の `content-type`、
 * B11a r2)で、本文は `UNSIGNED-PAYLOAD`。query の並びと符号は botocore の `generate_presigned_url`(`S3SigV4QueryAuth`)と
 * 同じ:X-Amz-Algorithm・Credential・Date・Expires・SignedHeaders・(sessionToken があれば)Security-Token、最後に
 * X-Amz-Signature。`expires` は秒(1〜604800)。`url` に query があれば(UploadPart の `uploadId`・`partNumber`)その後ろに足す。
 */
export async function presign({ method, url: raw, expires, headers: extra = {} }, { keyId, secret, sessionToken, region, now = new Date() }) {
  if (!Number.isInteger(expires) || expires < 1 || expires > 604800) throw Object.assign(new Error("presign expires must be 1..604800 seconds"), { code: "invalid_expires", status: null });
  const url = new URL(raw);
  const amzDate = stamp(now);
  const scope = `${amzDate.slice(0, 8)}/${region}/s3/aws4_request`;
  const headers = { host: url.host };
  for (const [name, value] of Object.entries(extra)) {
    const lower = name.toLowerCase();
    if (!unsigned.has(lower)) headers[lower] = String(value).trim().replace(/\s+/g, " ");
  }
  const params = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${keyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", Object.keys(headers).sort().join(";")],
  ];
  if (sessionToken) params.push(["X-Amz-Security-Token", sessionToken]);
  // URL の query(UploadPart の `uploadId`・`partNumber`、B11b)は送る形のまま先に置き、署名の欄を後ろに足す(botocore と同じ)
  const own = url.search.slice(1);
  url.search = (own ? own + "&" : "") + params.map(([name, value]) => `${rfc3986(name)}=${rfc3986(value)}`).join("&");
  const { signature } = await signed({ method, url, headers, payload: "UNSIGNED-PAYLOAD", keyId, secret, region, service: "s3", amzDate });
  return `${url.toString()}&X-Amz-Signature=${signature}`;
}

// botocore が署名から外す header(`SIGNED_HEADERS_BLACKLIST`)
const unsigned = new Set(["expect", "transfer-encoding", "user-agent", "x-amzn-trace-id"]);

const stamp = (now) => now.toISOString().replace(/[:-]|\.\d{3}/g, "");

// 正規化した path。S3 は送る形のまま、ほかは空の区間と `.` を畳み(botocore の `remove_dot_segments`)、各区間を符号にし直す
function canonicalPath(url, service) {
  const raw = url.pathname || "/";
  if (service === "s3") return raw;
  const parts = raw.split("/").filter((part) => part !== "" && part !== ".");
  return "/" + parts.map(rfc3986).join("/") + (raw.endsWith("/") && parts.length ? "/" : "");
}

// 正規化した query。送る形の字のまま `&` で割り、名・値の順に並べる(botocore の `_canonical_query_string_url`)
function canonicalQuery(url) {
  const raw = url.search.slice(1);
  if (!raw) return "";
  return raw
    .split("&")
    .map((pair) => {
      const at = pair.indexOf("=");
      return at < 0 ? [pair, ""] : [pair.slice(0, at), pair.slice(at + 1)];
    })
    .sort(([an, av], [bn, bv]) => byCode([an], [bn]) || byCode([av], [bv]))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
}

async function signed({ method, url, headers, payload, keyId, secret, region, service, amzDate }) {
  const day = amzDate.slice(0, 8);
  const names = Object.keys(headers).sort();
  const canonical = [
    method.toUpperCase(),
    canonicalPath(url, service),
    canonicalQuery(url),
    names.map((name) => `${name}:${headers[name]}\n`).join(""),
    names.join(";"),
    payload,
  ].join("\n");
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(encoder.encode(canonical))].join("\n");
  let key = encoder.encode(`AWS4${secret}`);
  for (const part of [day, region, service, "aws4_request"]) key = await hmac(key, part);
  return { names, scope, signature: hex(await hmac(key, toSign)) };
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
