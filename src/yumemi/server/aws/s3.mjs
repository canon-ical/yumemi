// yumemi yumemi/server/aws -- S3 storage adapter implementing the `blobs` contract (`get`, `put`,
// `delete`, `list`, `presign`, and multipart uploads) over S3 REST (`GetObject`, `PutObject`,
// `DeleteObject`, `ListObjectsV2`). Signs with `sigv4.mjs` without normalizing S3 paths.
// Uses path-style URLs (`<endpoint>/<bucket>/<key>`) when `endpoint` is provided (e.g. R2 or
// S3-compatible stores), and AWS virtual-hosted URLs otherwise (`s3.amazonaws.com` for `us-east-1`).
// Matches botocore addressing and presign output (verified against `test/fixtures/sigv4_botocore.json`).
// `creds` = `{keyId, secret, sessionToken?, region, fetch?, now?}`. Errors carry `code` (S3 `<Code>`
// or `http_<status>`) and `status`; credentials, tokens, signatures, and S3 error messages are omitted.
import { sign, presign, rfc3986 } from "./sigv4.mjs";
import { checkKey, checkBody, checkPart, checkParts } from "../blobs.mjs";

const fail = (message, code, status, cause) => Object.assign(new Error(message, cause === undefined ? undefined : { cause }), { code, status });

/** RFC 3986 percent-encodes each path segment, keeping `/` (matches botocore `percent_encode(key, safe="/~")`). */
export const encodeKey = (key) => key.split("/").map(rfc3986).join("/");

/** Builds the URL for a bucket and optional key (bucket root when omitted, e.g. for `ListObjectsV2`). */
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
 * Creates an S3 `BlobStore` (`target.mjs`). `options` = `{bucket, endpoint?, region}` (use `"auto"` for R2).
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
      // Deleting a missing object returns 204 on S3 and R2; treat 200/204/404 as success.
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
    // PUT signs `content-type` (so uploaders cannot substitute another type) and, when provided,
    // `content-length` (so uploaders must match the exact byte count, matching botocore `ContentLength`).
    async presign(method, key, { expires = 900, contentType, length } = {}) {
      if (method !== "GET" && method !== "PUT") throw fail("s3 presign method must be GET or PUT", "invalid_method", null);
      if (method === "PUT" && (typeof contentType !== "string" || !contentType.trim())) throw fail("s3 presign PUT needs a contentType", "content_type_missing", null);
      const headers = method === "PUT" ? { "content-type": contentType, ...lengthHeader(length) } : {};
      return presign({ method, url: objectUrl(options, checkKey(key)), expires, headers }, { keyId: creds.keyId, secret: creds.secret, sessionToken: creds.sessionToken, region, now: creds.now ? creds.now() : new Date() });
    },
    // ── Multipart uploads ── CreateMultipartUpload, presigned UploadPart URLs (body bypasses the
    // function), CompleteMultipartUpload, and AbortMultipartUpload. Direct `uploadPart` is unsupported.
    async createMultipart(key, { contentType } = {}) {
      const headers = contentType ? { "content-type": contentType } : {};
      const response = await send("POST", objectUrl(options, checkKey(key)) + "?uploads", { headers });
      if (response.status !== 200) return refused("create multipart", response);
      const upload = tag(await response.text(), "UploadId");
      if (!upload) throw fail("s3 create multipart failed (no UploadId)", "upload_missing", response.status);
      return upload;
    },
    // Presigned PUT URL for part `part` (1..10000), signing exact `content-length` when provided.
    async presignPart(key, upload, part, { expires = 900, length } = {}) {
      checkPart(upload, part);
      const url = objectUrl(options, checkKey(key)) + `?uploadId=${rfc3986(upload)}&partNumber=${part}`;
      return presign({ method: "PUT", url, expires, headers: lengthHeader(length) }, { keyId: creds.keyId, secret: creds.secret, sessionToken: creds.sessionToken, region, now: creds.now ? creds.now() : new Date() });
    },
    uploadPart: null,
    // `parts` = `[{part, etag}]` (ascending). S3 can return an `<Error>` inside a 200 body; treat it as a failure.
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
      // Treat already completed/aborted uploads as success.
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
