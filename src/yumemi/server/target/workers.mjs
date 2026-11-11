// yumemi yumemi/server ── 指し先の契約 `Target` の Workers の実装(0.16.0、yumemi-016-c1)。今の振る舞いのまま、env と
// execution(`waitUntil`)を Target の欄へ写す。欄の読み(秘密・vars・outbox・limit・signal・app・assets)は binding の形の
// env の読みそのもので、指し先に依らない `target/env.mjs` に置く(yumemi-016-c2、C1 のゲート 2 の P1-4 ── runtime が
// この module を import すると Lambda の束に Workers の実装が入る)。runtime は `target/env.mjs` だけを import し、
// この module は Workers の殻(`worker.mjs`)だけが import する。`cloudflare:workers` は import しない。
import { envTarget } from './env.mjs';

export { bound, targetOf } from './env.mjs';

/** Workers の Target。`options.rateLimiter` は `target/env.mjs` の `envTarget` を見よ。 */
export function workersTarget(env,execution,options={}) {
 return envTarget(env,execution,options);
}
