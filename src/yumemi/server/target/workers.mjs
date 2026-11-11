// yumemi yumemi/server ── 指し先の契約 `Target` の Workers の実装(0.16.0、yumemi-016-c1)。今の振る舞いのまま、env と
// execution(`waitUntil`)を Target の欄へ写す。`cloudflare:workers` は import しない(DO・`WorkerEntrypoint` は `worker.mjs`)。
//
// - after:`execution.waitUntil`。execution に `waitUntil` が無ければ null(呼ぶ側は仕事を始めない)
// - secret:env の値が字ならそれ、`.get()` があれば呼ぶ(Secret Store の binding)。無い・空は null、`.get()` が落ちた・
//   字でない値は `TargetError('secret_unreadable')`
// - vars:env の字(wrangler の vars の数・真偽は字にする)。それ以外は undefined
// - outbox:binding `OUTBOX` の `.send`。limit:Rate Limiting の binding(`RATELIMITS`・`API_RATE_LIMIT`・`ratelimits` の順に
//   探す。無ければ数えず通す)。signal:DO の binding `YUMEMI_LIVE`。app:service binding `APP`。assets:`ASSETS`
import { target, isTarget, TargetError } from '../target.mjs';
import { socketRequest } from '../live.mjs';

const bindingOf=(env,name,method)=>{
 const binding=env?.[name];
 return binding&&typeof binding[method]==='function'?binding:null;
};

/**
 * Workers の Target。`options.rateLimiter` は Rate Limiting の binding を差す口(dispatch の入力の `rateLimiter`、★ の test が
 * 使う)で、在れば env の binding より先に使う。
 */
export function workersTarget(env,execution,options={}) {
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
 },env);
}

/** binding `YUMEMI_LIVE` が在るか(DO の namespace の形)。 */
export function bound(env) {
 const ns=env?.YUMEMI_LIVE;
 return Boolean(ns)&&typeof ns.idFromName==='function'&&typeof ns.get==='function';
}

/**
 * Target ならそのまま、env なら Workers の Target に包む。0.15.0 の生成物(`shell.mjs` の scheduled の sweep・cron の仕事・
 * `AppSystem`)と ★(`signBrowser(env, ..)` ほか)は env を渡すので、その呼び方を変えずに受ける。
 */
export function targetOf(value,execution,options) {
 return isTarget(value)?value:workersTarget(value,execution,options);
}
