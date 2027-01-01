// yumemi yumemi/server — Cloudflare Workers implementation of the `Target` contract. Maps `env` and
// `execution` (`waitUntil`) onto `Target` fields via the target-independent `target/env.mjs`.
// The runtime imports only `target/env.mjs` so Lambda bundles never pull in Workers-specific code;
// only the Workers shell (`worker.mjs`) imports this module. Does not import `cloudflare:workers`.
import { envTarget } from './env.mjs';

export { bound, targetOf } from './env.mjs';

/** Builds a Workers Target. See `envTarget` in `target/env.mjs` for `options.rateLimiter`. */
export function workersTarget(env,execution,options={}) {
 return envTarget(env,execution,options);
}
