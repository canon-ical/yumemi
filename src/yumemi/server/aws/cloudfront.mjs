// yumemi yumemi/server/aws ── CloudFront の `CreateInvalidation`(REST・XML の本文、0.16)。
// CloudFront は global の service で、署名の region は常に `us-east-1`(creds.region に依らない)。
import { call } from "./call.mjs";

const xml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const tag = (text, name) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(text)?.[1];

/**
 * 縁のキャッシュの path を消す。`paths` は `/` で始まる字の並び、`callerReference` は同じ値の再送を 1 回に畳む鍵。
 * 返りは XML から読んだ `{id, status, createTime}`(`Id`・`Status`・`CreateTime`)。
 */
export async function createInvalidation({ distributionId, paths, callerReference }, creds) {
  const body =
    '<InvalidationBatch xmlns="http://cloudfront.amazonaws.com/doc/2020-05-31/">' +
    `<Paths><Quantity>${paths.length}</Quantity><Items>${paths.map((path) => `<Path>${xml(path)}</Path>`).join("")}</Items></Paths>` +
    `<CallerReference>${xml(callerReference)}</CallerReference></InvalidationBatch>`;
  const text = await call(
    {
      method: "POST",
      url: `https://cloudfront.amazonaws.com/2020-05-31/distribution/${encodeURIComponent(distributionId)}/invalidation`,
      headers: {},
      body,
    },
    { creds, service: "cloudfront", region: "us-east-1", label: "cloudfront CreateInvalidation", parse: "text" },
  );
  return { id: tag(text, "Id"), status: tag(text, "Status"), createTime: tag(text, "CreateTime") };
}
