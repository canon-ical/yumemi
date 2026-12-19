// yumemi yumemi/server ── Cloudflare の adapter(WGy、0.11.1)。app の生成物 `gen/shell.mjs` が
// fetch / queue の口と、AppSystem(service binding の RPC)、B10 の入口(0.16.0)、Durable Object の class をここから作る。
// cron の式ごとの分岐(scheduled)は `src/server.gleam` の `cron` から生成物に書く。
// 合図の器 `YumemiLive`(0.14)も生成の `shell.mjs` が export する(binding `YUMEMI_LIVE` を足した app だけが使う)。
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { recording, conflictRepeated } from './outbox.mjs';
import { expHeader, partyHeader } from './live.mjs';
import { workersTarget } from './target/workers.mjs';
import { appMethods, rpcResult } from './system.mjs';
import { stripAuthCookies } from './cookie_strip.mjs';

// 生成の `shell.mjs` の scheduled が cron の仕事へ渡す Target を組む口(0.16.0、yumemi-016-c4a)
export { workersTarget };

/**
 * fetch と queue。fetch が 202 を返したか、outbox へ INSERT する文を commit したら(status によらず、
 * 生成の書きも手書きの SQL も)、outbox を送る(同じ invocation の `t.after` = waitUntil)。書きの無い要求では送らない。
 * 0.16.0:指し先の `Target`(`target/workers.mjs` の `workersTarget(env, execution)`)を dispatch(`target`)・sweep・
 * consume に渡す。dispatch には env と execution も今までどおり渡す(★ の hook が `s.env` を読む)。
 * `health`(0.16.0、`server.targets` を宣言した app の生成の `shell.mjs` だけが渡す)は `health.mjs` の口で、
 * `<prefix>/_yumemi/health` の GET を dispatch の前に答える。
 * `system`(0.16.0、yumemi-016-c9 r2。`systems` か `Lambda` を宣言した app の生成の `shell.mjs` だけが渡す)は `system.mjs` の
 * `systemHttp` が返す口で、B10 の入口と `AppSystem` の `POST <prefix>/_yumemi/system/<名>/<口>` を health の次に答える
 * (Lambda の呼ぶ側から Workers の呼ばれる側へ届く。service binding の RPC はそのまま)。
 * `before`(0.16.0、yumemi-016-b7。`before` を宣言した app の生成の `shell.mjs` だけが渡す)は `before.mjs` の `front` が返す口で、
 * system の次、dispatch の前に宣言の順の ★ の前段を呼ぶ。Response で閉じればそれを返し(dispatch も sweep も無い)、
 * Request なら dispatch にその Request を渡す。
 * `stripAuthCookies`(yumemi 認証 F2。auth の `SharedHost` を宣言した app の殻が `true` を渡す、既定 false)は、health・
 * system・before・dispatch のどれよりも前に `cookie_strip.mjs` の `stripAuthCookies` で IdP の `__Host-auth*` を要求から剥がす
 * (★ の `before` と connector に IdP の Cookie を渡さない)。false の app の要求は 1 字も変わらない。
 */
export function handlers({ dispatch, database, observe, sweep, consume, health, system, before, stripAuthCookies: stripCookies = false }) {
 let invocation=0;
 return {
  async fetch(request,env,execution) {
   if(stripCookies) request=stripAuthCookies(request);
   const answered=health?await health(request,()=>database(env,observe)):null;
   if(answered) return answered;
   const called=system?await system(request,workersTarget(env,execution)):null;
   if(called) return called;
   const target=workersTarget(env,execution);
   if(before) {
    const fronted=await before(request,target);
    if(fronted.response) return fronted.response;
    request=fronted.request;
   }
   const db=database(env,observe);
   const writes=recording(db);
   let response;
   try {response=await dispatch({request,env,db:writes.db,invocation:++invocation,execution,target});}
   // `t.after` の無い execution(`waitUntil` が無い)では sweep を始めずに応答を返す(0.16.0、C1 のゲート 2 の P1-1 ──
   // 前は null を呼んで TypeError になり応答が潰れた)。送りの確かさは cron の sweep が持つ
   finally {if(target.after&&(response?.status===202||writes.wrote())) target.after(sweep(db,target));}
   return response;
  },
  async queue(batch,env,execution) {
   const db=database(env,observe);
   const target=workersTarget(env,execution);
   for(const message of batch.messages) {
    try {await consume(message.body,db,target);message.ack();}
    catch(error) {conflictRepeated(error,message.attempts);message.retry();}
   }
  },
 };
}

/**
 * auth の Worker が service binding で呼ぶ口(session の発行・失効・読み)。
 * 0.15.0:MCP の口を持つ app は grant の口も出す(`grant_subjects` / `grant_issue` / `grant_refresh` / `grant_revoke`、IdP の認可サーバーが
 * 呼ぶ)。口の中身は `system.mjs` の `appMethods`(0.16.0、yumemi-016-c9 ── Lambda の殻は同じ口を署名付きの HTTP で答える)。
 */
export function appSystem(deps) {
 const methods=appMethods(deps);
 class AppSystem extends WorkerEntrypoint {}
 for(const name of Object.keys(methods(null))) {
  Object.defineProperty(AppSystem.prototype,name,{value(...args){return methods(this.env)[name](...args);},writable:true,configurable:true});
 }
 return AppSystem;
}

/**
 * アプリの間の読みの入口(B10、0.16.0、yumemi-016-c9)。`server.systems` の 1 つを `WorkerEntrypoint` にする。呼ぶ側は service
 * binding の RPC で `<口>(input)` を呼ぶ。`methods` は `system.mjs` の `systemMethods` が返す口の表を組む関数。返りは 200 の
 * 本文、4xx は `{error, status}`、5xx は投げ(`rpcResult`)。
 */
export function systemEntrypoint(methods,system,names) {
 class Entry extends WorkerEntrypoint {}
 for(const name of names) {
  Object.defineProperty(Entry.prototype,name,{async value(input){return rpcResult(await methods(system,this.env,workersTarget(this.env,this.ctx))[name](input));},writable:true,configurable:true});
 }
 return Entry;
}

/** Durable Object の class。実装は gear の adapter(gear の `gleam.toml` の `durable_objects`、0.18.0)が持ち、`methods` の名だけを RPC として外へ出す。 */
const adapterOf=Symbol('adapter');
export function durableObject(Adapter, methods) {
 class Object_ extends DurableObject {
  constructor(ctx,env) { super(ctx,env); Object.defineProperty(this,adapterOf,{value:new Adapter(ctx,env)}); }
 }
 for(const name of methods) {
  Object.defineProperty(Object_.prototype,name,{value(...args){return this[adapterOf][name](...args);},writable:true,configurable:true});
 }
 return Object_;
}

/**
 * 合図の器(0.14)。宛先(`<entity>:<id>`)ごとに 1 つ(`idFromName`)。値を storage に持たず(使うのは alarm だけ)、
 * Hibernation WebSocket で繋がっている socket を持つ。`fetch` は socket の受けで、入口の socket の口が札(署名・
 * Origin・party)を確かめた後の内部の要求だけが来る。要求の `x-yumemi-live-exp`(札の期限、秒)と party を socket の
 * attachment に持ち、期限の無い・過ぎた要求は 403。期限の来た socket は alarm が閉じる(close code 4001 `expired`)。
 * `publish()` は期限の内の socket に `1` の 1 語を送り(期限の過ぎた socket には送らず閉じる)、送った数を返す。
 * ping には pong を runtime が返す(DO を起こさない)。socket から来た他の字は読まない。
 * 時計:`publish(now)`・`expire(now)` は時刻(ms)を受ける(既定と alarm は今の時刻)。試験は時計を渡して、期限の前と後を
 * 実時間の経過に依らずに確かめる(yumemi-016-c7)。
 */
export class YumemiLive extends DurableObject {
 constructor(ctx,env) {
  super(ctx,env);
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
 }
 async fetch(request) {
  if((request.headers.get('upgrade')??'').toLowerCase()!=='websocket') return new Response(null,{status:426});
  const raw=request.headers.get(expHeader)??'';
  const exp=/^[1-9][0-9]{0,15}$/.test(raw)?Number(raw):NaN;
  if(!Number.isSafeInteger(exp)||exp*1000<=Date.now()) return new Response(null,{status:403});
  const [client,server]=Object.values(new WebSocketPair());
  this.ctx.acceptWebSocket(server);
  server.serializeAttachment({exp,party:request.headers.get(partyHeader)});
  await this.schedule(exp*1000);
  return new Response(null,{status:101,webSocket:client});
 }
 // 次の alarm を `at`(ms)より遅くしない
 async schedule(at) {
  const current=await this.ctx.storage.getAlarm();
  if(current===null||at<current) await this.ctx.storage.setAlarm(at);
 }
 // 期限が過ぎたか(attachment の無い socket も過ぎたと見る)
 expired(socket,now) {
  let exp;
  try { exp=socket.deserializeAttachment()?.exp; } catch {}
  return !Number.isSafeInteger(exp)||exp*1000<=now;
 }
 close(socket) { try { socket.close(4001,'expired'); } catch {} }
 publish(now=Date.now()) {
  let sent=0;
  for(const socket of this.ctx.getWebSockets()) {
   if(this.expired(socket,now)) { this.close(socket); continue; }
   try { socket.send('1'); sent++; } catch {}
  }
  return sent;
 }
 async alarm() { await this.expire(Date.now()); }
 // 期限の来た socket を閉じ、残りの一番早い期限に次の alarm を置く。閉じた数と次の alarm(ms か null)を返す
 async expire(now) {
  let next=null;
  let closed=0;
  for(const socket of this.ctx.getWebSockets()) {
   if(this.expired(socket,now)) { this.close(socket); closed++; continue; }
   const at=socket.deserializeAttachment().exp*1000;
   if(next===null||at<next) next=at;
  }
  if(next!==null) await this.ctx.storage.setAlarm(next);
  return {closed,next};
 }
 webSocketMessage() {}
 webSocketClose(socket) { try { socket.close(); } catch {} }
 webSocketError(socket) { try { socket.close(); } catch {} }
}
