// yumemi yumemi/server — Target contract (`Target`). The runtime (`http.mjs`, `runtime.mjs`, `live.mjs`,
// `cron.mjs`, `outbox.mjs`) reads platform capabilities exclusively from this object rather than touching
// Workers bindings directly. Concrete implementations live in `target/<name>.mjs` (e.g. `target/workers.mjs`,
// `target/lambda.mjs`), and `target/env.mjs` provides a target-independent compatibility wrapper.
//
// Application hooks and gears receive only `x.after`, `x.secret`, and `x.vars` — never the raw `Target`
// or target name — so user code stays portable across targets. `x.env` is kept for compatibility.

/** @typedef {object} Target
 * @property {((work: Promise<unknown>) => void)|null} after   Best-effort post-response work (does not
 *   guarantee durability). Null when the runtime has no `waitUntil` support; callers skip starting work.
 * @property {(name: string) => Promise<string|null>} secret   Returns null if absent; throws
 *   `TargetError('secret_unreadable')` if unreadable. Callers enforce minimum key lengths.
 * @property {(name: string) => string|undefined} vars         Non-secret environment variables.
 * @property {{send(message: {id: string}): Promise<void>}|null} outbox   Outbox delivery (carries row id only).
 * @property {(name: string, key: string, perMinute: number) => Promise<boolean>} limit   Whether `key` is
 *   within its per-minute limit. Always true when no limiter is configured.
 * @property {boolean} [limitAfterResolve]   If true, API key rate limits are counted only after key lookup
 *   (Lambda stores counters in Postgres, so unknown keys should not insert rows). Defaults to false.
 * @property {{publish(to: string): Promise<number>, accept(request: Request, verified: object): Promise<Response>}|null} signal
 *   Live signal socket acceptance and publishing. Null disables tokens and signals.
 * @property {{fetch(request: Request): Promise<Response>}|null} app      Face -> app dispatch.
 * @property {{fetch(request: Request): Promise<Response|null>}|null} assets   Static file server.
 * @property {((store: string) => BlobStore|null)|null} blobs   Blob store factory keyed by declared env name
 *   (R2 binding on Workers, S3 bucket on Lambda with optional `<store>_ENDPOINT`). Null if unconfigured.
 *   Transport errors throw `TargetError('blobs_unavailable')`.
 * @property {((name: string) => EdgeCache|null)|null} cache   Edge cache factory keyed by declared prefix.
 *   Workers uses Cache API + Cloudflare purge (`<name>_ZONE`, `<name>_TOKEN`); Lambda uses CloudFront
 *   (`<name>_DISTRIBUTION`). Null when purge is unconfigured (nothing is cached at the edge).
 * @property {((binding: string) => Transform|null)|null} transform   Media transform factory. Workers uses
 *   the Images binding; Lambda is null (serves pre-generated variants only).
 */
/** @typedef {object} EdgeCache Edge cache contract (`edge.mjs`).
 * @property {boolean} front   Whether an upstream edge (CloudFront) caches using `s-maxage`.
 * @property {((url: string) => Promise<Response|null>)|null} match   In-function cache lookup (null if absent).
 * @property {((url: string, response: Response) => Promise<void>)|null} put
 * @property {((url: string) => Promise<unknown>)|null} delete   Evict one entry from the local edge cache.
 * @property {(targets: {tags: string[], paths: string[]}) => Promise<void>} purge   Purge across all edges.
 *   Workers uses row tags; Lambda uses row path prefixes (`<prefix>/_yumemi/media/<kind>/<id>/*`).
 *   Throws `TargetError('cache_unavailable')` on failure.
 */
/** @typedef {object} Transform Media transform contract.
 * @property {(body: Uint8Array, variant: {width: number, height: number|null, fit: string}) => Promise<{body: Uint8Array, contentType: string}>} transform
 */
/** @typedef {object} BlobStore Blob storage contract.
 * @property {(key: string) => Promise<{body: Uint8Array, contentType: string|null, size: number, etag: string|null}|null>} get   Null if missing.
 * @property {(key: string, body: Uint8Array|string, options?: {contentType?: string}) => Promise<void>} put
 * @property {(key: string) => Promise<void>} delete   Succeeds even if the key does not exist.
 * @property {(options?: {prefix?: string, cursor?: string|null, limit?: number}) => Promise<{keys: Array<{key: string, size: number, uploaded: string|null}>, cursor: string|null}>} list
 * @property {((method: 'GET'|'PUT', key: string, options?: {expires?: number}) => Promise<string>)|null} presign
 *   Presigned URL (Lambda/S3 only; null on Workers R2 bindings). PUT signs `contentType` and optional `length`.
 * Multipart uploads (`blobs.mjs`'s `x.blobs.upload`, `complete`, `abort`; `parts` is `[{part, etag}]`):
 * @property {((key: string, options?: {contentType?: string}) => Promise<string>)|null} createMultipart   Returns upload id.
 * @property {((key: string, upload: string, part: number, options: {expires?: number, length: number}) => Promise<string>)|null} presignPart
 *   Presigned PUT URL for a part (exact byte length). Lambda/S3 only so bodies bypass the function.
 * @property {((key: string, upload: string, part: number, body: Uint8Array) => Promise<string>)|null} uploadPart
 *   Uploads a part and returns its etag. Workers/R2 only, used by `/_yumemi/blobs/part`.
 * @property {((key: string, upload: string, parts: Array<{part: number, etag: string}>) => Promise<void>)|null} completeMultipart
 * @property {((key: string, upload: string) => Promise<void>)|null} abortMultipart   Succeeds even if the upload does not exist (S3).
 */
// Entrypoints returned by runtime `app(spec)` (invoked identically on all targets):
// fetch(request: Request, t: Target) -> Promise<Response>
// scheduled(event: {cron: string, at: string /* ISO scheduled time */}, t: Target) -> Promise<void>
// deliver(messages: Array<{id: string, body: {id: string}}>, t: Target) -> Promise<{retry: string[]}>

// Marker symbol distinguishing a Target object from a legacy raw `env` object.
const mark=Symbol.for('yumemi.target');
// Internal symbol exposing the target's `env` view for `x.env` compatibility.
export const envOf=Symbol.for('yumemi.target.env');
// Non-enumerable back-reference from an `x.env` copy to its owning Target (so `targetOf(x.env)`
// returns the original Target instead of wrapping the copy as a legacy Workers env).
export const targetFor=Symbol.for('yumemi.target.for');

/** Freezes and marks a Target object. `env` is the value exposed as `x.env`. */
export function target(fields,env) {
 return Object.freeze({blobs:null,cache:null,transform:null,...fields,[mark]:true,[envOf]:env});
}

/** Returns true if `value` is a marked Target. */
export const isTarget=value=>Boolean(value)&&value[mark]===true;

/**
 * Error thrown when a Target capability fails. Matches the shape of DB transport errors
 * (`connector: 'neon' | 'postgres'`, `status: 503`) so `http.mjs` handles it uniformly.
 */
export class TargetError extends Error {
 constructor(code,options) {
  super(code,options);
  this.name='TargetError';
  this.code=code;
  this.status=503;
  this.connector='target';
 }
}
