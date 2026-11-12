// yumemi yumemi/server ── binding の形の env を `Target` に包む互換の口(0.16.0、yumemi-016-c1 の Workers の実装を
// yumemi-016-c2 で移した)。env と execution(`waitUntil`)を Target の欄へ写す。runtime(`http`・`runtime`・`outbox`・`cron`)
// は Target の代わりに env を渡された時(0.15.0 の生成物の scheduled の sweep・cron の仕事、`AppSystem`、★ の
// `signBrowser(env, ..)` ほか)にここで包む。指し先に依らない置き場で、Workers の殻(`target/workers.mjs`・`worker.mjs`)を
// import しない ── Lambda の束に Workers の実装を入れないため。`cloudflare:workers` も import しない。
//
// - after:`execution.waitUntil`。execution に `waitUntil` が無ければ null(呼ぶ側は仕事を始めない)
// - secret:env の値が字ならそれ、`.get()` があれば呼ぶ(Secret Store の binding)。無い・空は null、`.get()` が落ちた・
//   字でない値は `TargetError('secret_unreadable')`
// - vars:env の字(wrangler の vars の数・真偽は字にする)。それ以外は undefined
// - outbox:binding `OUTBOX` の `.send`。limit:Rate Limiting の binding(`RATELIMITS`・`API_RATE_LIMIT`・`ratelimits` の順に
//   探す。無ければ数えず通す)。signal:DO の binding `YUMEMI_LIVE`。app:service binding `APP`。assets:`ASSETS`
// - blobs:置き場の名の R2 の binding(yumemi-016-b11a)。無ければ null
// - cache:Cache API と Cloudflare の purge、transform:Images の binding(yumemi-016-b11c)。設定・binding が無ければ null
import { target, targetFor, isTarget, TargetError } from '../target.mjs';
import { socketRequest } from '../live.mjs';
import { r2Store, guarded } from '../blobs.mjs';
import { workersCache, imagesTransform } from '../edge.mjs';

const bindingOf=(env,name,method)=>{
 const binding=env?.[name];
 return binding&&typeof binding[method]==='function'?binding:null;
};

/**
 * env を包んだ Target(Workers の Target もこれ)。`options.rateLimiter` は Rate Limiting の binding を差す口(dispatch の
 * 入力の `rateLimiter`、★ の test が使う)で、在れば env の binding より先に使う。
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

/** binding `YUMEMI_LIVE` が在るか(DO の namespace の形)。 */
export function bound(env) {
 const ns=env?.YUMEMI_LIVE;
 return Boolean(ns)&&typeof ns.idFromName==='function'&&typeof ns.get==='function';
}

/**
 * Target ならそのまま、env なら Target に包む。0.15.0 の生成物(`shell.mjs` の scheduled の sweep・cron の仕事・
 * `AppSystem`)と ★(`signBrowser(env, ..)` ほか)は env を渡すので、その呼び方を変えずに受ける。
 * Target が `x.env` に見せる写し(Lambda の `process.env` の写し)は、包まずに元の Target を返す(印 `targetFor`)。
 */
export function targetOf(value,execution,options) {
 if(isTarget(value)) return value;
 const origin=value?.[targetFor];
 return isTarget(origin)?origin:envTarget(value,execution,options);
}
