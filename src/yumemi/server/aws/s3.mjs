// yumemi yumemi/server/aws ── S3 の口(0.16.0、yumemi-016-b11a)。媒体の置き場の契約 `blobs`(get・put・delete・list と presign)を
// S3 の REST(`GetObject`・`PutObject`・`DeleteObject`・`ListObjectsV2`)で持つ。SigV4 は `sigv4.mjs`(S3 の規則 ── path を
// 正規化しない)。endpoint を渡せば path-style(`<endpoint>/<bucket>/<key>`、R2 の S3 互換の口や S3 の互換の置き場)、無ければ
// AWS の virtual-hosted(`https://<bucket>.s3.<region>.amazonaws.com/<key>`、us-east-1 は `s3.amazonaws.com`)。URL の形は
// botocore(`addressing_style` の virtual・path)と同じで、presign の値は `test/fixtures/sigv4_botocore.json` が縛る。
// creds = `{keyId, secret, sessionToken?, region, fetch?, now?}`(`call.mjs` と同じ)。失敗は `Error` に `code`(S3 の誤りの
// `<Code>`、無ければ `http_<status>`)・`status` を付けて投げる。鍵・token・署名は message に入れない(S3 の誤りの message も足さない)。
import { sign, presign, rfc3986 } from "./sigv4.mjs";
import { checkKey, checkBody, checkPart, checkParts } from "../blobs.mjs";

const fail = (message, code, status, cause) => Object.assign(new Error(message, cause === undefined ? undefined : { cause }), { code, status });

/** key を区間ごとに RFC 3986 で符号にする(`/` はそのまま、botocore の `percent_encode(key, safe="/~")` と同じ) */
export const encodeKey = (key) => key.split("/").map(rfc3986).join("/");

/** bucket と key の URL。`key` が無ければ bucket の根(ListObjectsV2) */
export function objectUrl({ bucket, endpoint, region }, key) {
  const path = key === undefined ? "" : encodeKey(key);
  if (endpoint) return `${endpoint.replace(/\/+$/, "")}/${bucket}${key === undefined ? "" : "/" + path}`;
  const host = region === "us-east-1" ? "s3.amazonaws.com" : `s3.${region}.amazonaws.com`;
  return `https://${bucket}.${host}/${path}`;
}

const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unxml = (text) => text.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-fA-F]+|#[0-9]+);/g, (m, name) => (name[0] === "#" ? String.fromCodePoint(name[1] === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : entities[name]));
const tag = (xml, name) => {
  const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return match ? unxml(match[1]) : null;
};

/**
 * S3 の置き場。`options` = `{bucket, endpoint?, region}`(region は署名の region。R2 は `auto`)、`creds` は上の形。
 * 返りは契約 `BlobStore`(`target.mjs`)。
 */
export function s3Store(options, creds) {
  const { bucket, region } = options;
  if (typeof bucket !== "string" || !bucket) throw fail("s3 bucket missing", "bucket_missing", null);
  async function send(method, url, { headers = {}, body } = {}) {
    let signed;
    try {
      signed = await sign({ method, url, headers, body }, { keyId: creds.keyId, secret: creds.secret, sessionToken: creds.sessionToken, region, service: "s3", now: creds.now ? creds.now() : new Date() });
    } catch (cause) {
      throw fail("s3 failed (sign)", "sign_failed", null, cause);
    }
    try {
      return await (creds.fetch ?? globalThis.fetch)(url, { method, headers: { ...headers, ...signed }, body: body ?? undefined });
    } catch (cause) {
      throw fail("s3 failed (fetch)", "fetch_failed", null, cause);
    }
  }
  async function refused(label, response) {
    let text = "";
    try {
      text = await response.text();
    } catch {}
    throw fail(`s3 ${label} failed (${response.status})`, tag(text, "Code") || `http_${response.status}`, response.status);
  }
  return {
    async get(key) {
      const response = await send("GET", objectUrl(options, checkKey(key)));
      if (response.status === 404) {
        try {
          await response.arrayBuffer();
        } catch {}
        return null;
      }
      if (response.status !== 200) return refused("get", response);
      let body;
      try {
        body = new Uint8Array(await response.arrayBuffer());
      } catch (cause) {
        throw fail("s3 get failed (read)", "read_failed", response.status, cause);
      }
      return { body, contentType: response.headers.get("content-type"), size: body.byteLength, etag: response.headers.get("etag") };
    },
    async put(key, body, { contentType } = {}) {
      const headers = contentType ? { "content-type": contentType } : {};
      const response = await send("PUT", objectUrl(options, checkKey(key)), { headers, body: checkBody(body) });
      if (response.status < 200 || response.status >= 300) return refused("put", response);
    },
    async delete(key) {
      const response = await send("DELETE", objectUrl(options, checkKey(key)));
      // 無い object の DELETE も 204(S3 の決まり)。R2 の S3 互換の口も同じ
      if (response.status !== 204 && response.status !== 200 && response.status !== 404) return refused("delete", response);
    },
    async list({ prefix = "", cursor = null, limit = 1000 } = {}) {
      const query = [["list-type", "2"]];
      if (prefix) query.push(["prefix", prefix]);
      if (cursor) query.push(["continuation-token", cursor]);
      query.push(["max-keys", String(limit)]);
      const url = objectUrl(options) + "?" + query.map(([name, value]) => `${name}=${rfc3986(value)}`).join("&");
      const response = await send("GET", url);
      if (response.status !== 200) return refused("list", response);
      const xml = await response.text();
      const keys = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, item]) => ({
        key: tag(item, "Key"),
        size: Number(tag(item, "Size") ?? 0),
        uploaded: tag(item, "LastModified"),
      }));
      return { keys, cursor: tag(xml, "IsTruncated") === "true" ? tag(xml, "NextContinuationToken") : null };
    },
    // PUT は `contentType` を署名する header に入れる(上げる人は同じ `content-type` で送る ── 別の型を置けない、B11a r2)。
    // `length` を渡せば `content-length` も署名する(上げる人はその大きさちょうどしか置けない、B11b。botocore の `ContentLength`)
    async presign(method, key, { expires = 900, contentType, length } = {}) {
      if (method !== "GET" && method !== "PUT") throw fail("s3 presign method must be GET or PUT", "invalid_method", null);
      if (method === "PUT" && (typeof contentType !== "string" || !contentType.trim())) throw fail("s3 presign PUT needs a contentType", "content_type_missing", null);
      const headers = method === "PUT" ? { "content-type": contentType, ...lengthHeader(length) } : {};
      return presign({ method, url: objectUrl(options, checkKey(key)), expires, headers }, { keyId: creds.keyId, secret: creds.secret, sessionToken: creds.sessionToken, region, now: creds.now ? creds.now() : new Date() });
    },
    // ── multipart(B11b)── 始め(CreateMultipartUpload)・部分の URL(UploadPart の presign、本文は関数を通らない)・
    // 終え(CompleteMultipartUpload)・やめ(AbortMultipartUpload)。部分を関数で受けて置く口(`uploadPart`)は持たない
    async createMultipart(key, { contentType } = {}) {
      const headers = contentType ? { "content-type": contentType } : {};
      const response = await send("POST", objectUrl(options, checkKey(key)) + "?uploads", { headers });
      if (response.status !== 200) return refused("create multipart", response);
      const upload = tag(await response.text(), "UploadId");
      if (!upload) throw fail("s3 create multipart failed (no UploadId)", "upload_missing", response.status);
      return upload;
    },
    // 部分 `part`(1..10000)の PUT の URL。`length` の大きさちょうどを署名する(上げる人は別の大きさを置けない)
    async presignPart(key, upload, part, { expires = 900, length } = {}) {
      checkPart(upload, part);
      const url = objectUrl(options, checkKey(key)) + `?uploadId=${rfc3986(upload)}&partNumber=${part}`;
      return presign({ method: "PUT", url, expires, headers: lengthHeader(length) }, { keyId: creds.keyId, secret: creds.secret, sessionToken: creds.sessionToken, region, now: creds.now ? creds.now() : new Date() });
    },
    uploadPart: null,
    // `parts` = `[{part, etag}]`(番号の昇順)。S3 は 200 の本文に `<Error>` を返すことがある(その時も落ちとして投げる)
    async completeMultipart(key, upload, parts) {
      checkPart(upload, 1);
      const body = '<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' + checkParts(parts).map(({ part, etag }) => `<Part><ETag>${xml(etag)}</ETag><PartNumber>${part}</PartNumber></Part>`).join("") + "</CompleteMultipartUpload>";
      const response = await send("POST", objectUrl(options, checkKey(key)) + `?uploadId=${rfc3986(upload)}`, { headers: { "content-type": "application/xml" }, body });
      if (response.status !== 200) return refused("complete multipart", response);
      const text = await response.text();
      if (/<Error>/.test(text)) throw fail("s3 complete multipart failed (200 with an error)", tag(text, "Code") || "http_200_error", 200);
    },
    async abortMultipart(key, upload) {
      checkPart(upload, 1);
      const response = await send("DELETE", objectUrl(options, checkKey(key)) + `?uploadId=${rfc3986(upload)}`);
      // 無い upload(終えた・やめた後)も成功に畳む
      if (response.status !== 204 && response.status !== 200 && response.status !== 404) return refused("abort multipart", response);
    },
  };
}

const xml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const lengthHeader = (length) => {
  if (length === undefined) return {};
  if (!Number.isSafeInteger(length) || length < 0) throw fail("s3 presign length must be a byte count", "invalid_length", null);
  return { "content-length": String(length) };
};
