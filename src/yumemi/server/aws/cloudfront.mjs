// yumemi yumemi/server/aws ── CloudFront の `CreateInvalidation`(REST・XML の本文、0.16)と、それで purge する Lambda の縁の
// キャッシュ `cloudfrontCache`(0.16.0 B11c、契約 `Target.cache`)。
// CloudFront は global の service で、署名の region は常に `us-east-1`(creds.region に依らない)。
import { call } from "./call.mjs";
import { TargetError } from "../target.mjs";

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

// 1 つの invalidation に載せる path の数(CloudFront の上限 3000 より小さく)
export const purgePaths = 1000;

/**
 * Lambda の縁のキャッシュ(CloudFront)。`distribution` が在るときだけ返す。関数の中では引かず置かない(`match`・`put`・`delete` は
 * null、`front` が true ── `http.mjs` は公開の応答に `s-maxage` を付ける)。purge は path の `CreateInvalidation`。`creds()` は
 * 署名の鍵(実行ロールの一時の鍵)を返す関数。
 */
export function cloudfrontCache(distribution, creds) {
  if (typeof distribution !== "string" || !distribution) return null;
  return {
    front: true,
    match: null,
    put: null,
    delete: null,
    async purge({ paths }) {
      for (let at = 0; at < paths.length; at += purgePaths) {
        try {
          await createInvalidation({ distributionId: distribution, paths: paths.slice(at, at + purgePaths), callerReference: crypto.randomUUID() }, creds());
        } catch (cause) {
          throw new TargetError("cache_unavailable", { cause });
        }
      }
    },
  };
}
