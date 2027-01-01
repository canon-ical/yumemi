// yumemi yumemi/server — Target-independent compatibility wrapper adapting a binding-style `env`
// and `execution` (`waitUntil`) into a `Target`. Used when runtime functions receive a raw `env`
// instead of a `Target` (e.g. legacy scheduled sweeps, `AppSystem`, or direct helpers). Kept separate
// from `target/workers.mjs` and `worker.mjs` so Lambda bundles never pull in Workers-only code.
// Does not import `cloudflare:workers`.
//
// - `after`: `execution.waitUntil`, or null if unavailable.
// - `secret`: returns string values directly or calls `.get()` on Secret Store bindings. Missing/empty
//   returns null; rejected `.get()` or non-string values throw `TargetError('secret_unreadable')`.
// - `vars`: string env vars (numbers/booleans are stringified); otherwise undefined.
// - `outbox`: `OUTBOX.send`. `limit`: first Rate Limiting binding among `RATELIMITS`, `API_RATE_LIMIT`,
//   `ratelimits` (allows all when absent). `signal`: DO binding `YUMEMI_LIVE`. `app`: `APP`. `assets`: `ASSETS`.
// - `blobs`: R2 binding by store name (null if absent).
// - `cache`: Cache API + Cloudflare purge; `transform`: Images binding (null if unconfigured).
import { target, targetFor, isTarget, TargetError } from '../target.mjs';
import { socketRequest } from '../live.mjs';
import { r2Store, guarded } from '../blobs.mjs';
import { workersCache, imagesTransform } from '../edge.mjs';

const bindingOf=(env,name,method)=>{
 const binding=env?.[name];
 return binding&&typeof binding[method]==='function'?binding:null;
};

/**
 * Wraps `env` as a `Target` (also used by `workersTarget`). If `options.rateLimiter` is provided,
 * it takes precedence over bindings on `env`.
 */
export function envTarget(env,execution,options={}) {
 const outbox=bindingOf(env,'OUTBOX','send');
 const app=bindingOf(env,'APP','fetch');
 const assets=bindingOf(env,'ASSETS','fetch');
 const live=bound(env)?env.YUMEMI_LIVE:null;
 const stub=to=>live.get(live.idFromName(to));
 return target({
  after:typeof execution?.waitUntil==='function'?work=>execution.waitUntil(work):null,
  async secret(name) {
   const binding=env?.[name];
   if(binding===undefined||binding===null||binding==='') return null;
   if(typeof binding==='string') return binding;
   if(typeof binding.get!=='function') throw new TargetError('secret_unreadable');
   let value;
   try { value=await binding.get(); }
   catch(cause) { throw new TargetError('secret_unreadable',{cause}); }
   if(value===undefined||value===null||value==='') return null;
   if(typeof value!=='string') throw new TargetError('secret_unreadable');
   return value;
  },
  vars(name) {
   const value=env?.[name];
   return typeof value==='string'?value:typeof value==='number'||typeof value==='boolean'?String(value):undefined;
  },
  outbox:outbox&&{send:message=>outbox.send(message)},
  async limit(_name,key,_perMinute) {
   const binding=options.rateLimiter??env?.RATELIMITS??env?.API_RATE_LIMIT??env?.ratelimits;
   if(!binding||typeof binding.limit!=='function') return true;
   const result=await binding.limit({key});
   return !(result===false||result?.success===false);
  },
  signal:live&&{
   publish:to=>stub(to).publish(),
   accept:(_request,verified)=>stub(verified.to).fetch(socketRequest(verified)),
  },
  app:app&&{fetch:request=>app.fetch(request)},
  assets:assets&&{fetch:request=>assets.fetch(request)},
  blobs(store) { const r2=r2Store(env?.[store]); return r2&&guarded(r2); },
  cache:name=>workersCache(env,name),
  transform:binding=>imagesTransform(env?.[binding]),
 },env);
}

/** Returns true if `env.YUMEMI_LIVE` looks like a Durable Object namespace. */
export function bound(env) {
 const ns=env?.YUMEMI_LIVE;
 return Boolean(ns)&&typeof ns.idFromName==='function'&&typeof ns.get==='function';
}

/**
 * Returns `value` directly if it is already a `Target`, unwraps the original `Target` if `value` is
 * an `x.env` copy carrying `targetFor`, or wraps a legacy `env` with `envTarget`.
 */
export function targetOf(value,execution,options) {
 if(isTarget(value)) return value;
 const origin=value?.[targetFor];
 return isTarget(origin)?origin:envTarget(value,execution,options);
}
