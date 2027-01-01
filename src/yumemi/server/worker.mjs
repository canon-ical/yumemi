// yumemi yumemi/server — Cloudflare Workers adapter. Generated `gen/shell.mjs` files build `fetch`,
// `queue`, `AppSystem` (service-binding RPC), inter-app entrypoints, and Durable Object classes here.
// Per-cron `scheduled` branches are emitted from `src/server.gleam`. The `YumemiLive` DO is exported
// by `shell.mjs` when `YUMEMI_LIVE` is bound.
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { recording, conflictRepeated } from './outbox.mjs';
import { expHeader, partyHeader } from './live.mjs';
import { workersTarget } from './target/workers.mjs';
import { appMethods, rpcResult } from './system.mjs';
import { stripAuthCookies } from './cookie_strip.mjs';

// Re-exported for generated `shell.mjs` scheduled handlers to construct a Workers Target.
export { workersTarget };

/**
 * Builds Workers `fetch` and `queue` handlers. If `fetch` returns 202 or commits an INSERT to the outbox
 * (regardless of status), `sweep` is scheduled via `t.after` (`waitUntil`). Read-only requests skip sweeping.
 *
 * Passes `workersTarget(env, execution)` as `target` to `dispatch`, `sweep`, and `consume` while also
 * forwarding `env` and `execution` to `dispatch` for legacy `s.env` access.
 * - `health`: optional `health.mjs` handler for `GET <prefix>/_yumemi/health` (runs before dispatch).
 * - `system`: optional `system.mjs` `systemHttp` handler for `POST <prefix>/_yumemi/system/<name>/<op>`.
 * - `before`: optional `before.mjs` `front` handler running request hooks after `system` and before `dispatch`.
 * - `stripAuthCookies`: when true (SharedHost auth setups), strips IdP `__Host-auth*` cookies before
 *   `health`, `system`, `before`, and `dispatch`. Defaults to false.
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
   // Skip sweeping when `t.after` is absent (no `waitUntil`); cron sweep provides the durability fallback.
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
 * `WorkerEntrypoint` called by the auth Worker over a service binding (session issue/revoke/read).
 * Apps with MCP endpoints also expose `grant_subjects`, `grant_issue`, `grant_refresh`, and `grant_revoke`.
 * Method implementations live in `system.mjs`'s `appMethods` (shared with Lambda's signed HTTP endpoint).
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
 * Exposes one entry from `server.systems` as a `WorkerEntrypoint` for inter-app RPC over service bindings.
 * Returns 200 bodies directly, 4xx as `{error, status}`, and throws on 5xx (`rpcResult`).
 */
export function systemEntrypoint(methods,system,names) {
 class Entry extends WorkerEntrypoint {}
 for(const name of names) {
  Object.defineProperty(Entry.prototype,name,{async value(input){return rpcResult(await methods(system,this.env,workersTarget(this.env,this.ctx))[name](input));},writable:true,configurable:true});
 }
 return Entry;
}

/** Wraps a gear Durable Object adapter class, exposing only `methods` as RPC entrypoints. */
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
 * Live signal Durable Object (one instance per `<entity>:<id>` via `idFromName`). Uses Hibernation
 * WebSockets with no persistent storage other than alarms. `fetch` accepts internal upgrades already
 * verified by the entrypoint (signature, Origin, party), stores `x-yumemi-live-exp` (seconds) and `party`
 * as the socket attachment, and rejects missing/expired deadlines with 403. Alarms close expired sockets
 * with code 4001 (`expired`). `publish(now)` sends `'1'` to live sockets, closes expired ones, and returns
 * the sent count. Auto-responds `ping` -> `pong` without waking the DO and ignores other messages.
 * `publish(now)` and `expire(now)` accept an injectable timestamp (ms) for deterministic testing.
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
 // Ensures the next alarm fires no later than `at` (ms)
 async schedule(at) {
  const current=await this.ctx.storage.getAlarm();
  if(current===null||at<current) await this.ctx.storage.setAlarm(at);
 }
 // True if expired (sockets without a valid attachment are treated as expired)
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
 // Closes expired sockets and schedules the next alarm for the earliest remaining expiration.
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
