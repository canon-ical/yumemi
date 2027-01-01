// yumemi yumemi/server/aws -- CloudFront `CreateInvalidation` (REST/XML) and `cloudfrontCache`
// implementing the `Target.cache` purge contract for Lambda.
// CloudFront is a global service; SigV4 always signs with region `us-east-1` regardless of `creds.region`.
import { call } from "./call.mjs";
import { TargetError } from "../target.mjs";

const xml = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const tag = (text, name) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(text)?.[1];

/**
 * Invalidates edge-cache paths. `paths` must start with `/`; `callerReference` deduplicates retries.
 * Returns `{id, status, createTime}` parsed from the XML response.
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

// Paths per invalidation batch (well under CloudFront's 3,000 limit).
export const purgePaths = 1000;

/**
 * Edge cache adapter backed by CloudFront for Lambda. Returns `null` when `distribution` is empty.
 * Does not read or write in-function (`match`/`put`/`delete` are null, `front` is true so `http.mjs`
 * emits `s-maxage` on public responses). `purge` issues `CreateInvalidation` batches using `creds()`.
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
