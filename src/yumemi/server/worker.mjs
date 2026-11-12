// yumemi yumemi/server ── Cloudflare の adapter(WGy、0.11.1)。app の生成物 `gen/shell.mjs` が
// fetch / queue の口と、AppSystem(service binding の RPC)、Durable Object の class をここから作る。
// cron の式ごとの分岐(scheduled)は `src/server.gleam` の `cron` から生成物に書く。
// 合図の器 `YumemiLive`(0.14)も生成の `shell.mjs` が export する(binding `YUMEMI_LIVE` を足した app だけが使う)。
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { recording } from './outbox.mjs';
import { expHeader, partyHeader } from './live.mjs';
import { workersTarget } from './target/workers.mjs';

// 生成の `shell.mjs` の scheduled が cron の仕事へ渡す Target を組む口(0.16.0、yumemi-016-c4a)
export { workersTarget };

/**
 * fetch と queue。fetch が 202 を返したか、outbox へ INSERT する文を commit したら(status によらず、
 * 生成の書きも手書きの SQL も)、outbox を送る(同じ invocation の `t.after` = waitUntil)。書きの無い要求では送らない。
 * 0.16.0:指し先の `Target`(`target/workers.mjs` の `workersTarget(env, execution)`)を dispatch(`target`)・sweep・
 * consume に渡す。dispatch には env と execution も今までどおり渡す(★ の hook が `s.env` を読む)。
 * `health`(0.16.0、`server.targets` を宣言した app の生成の `shell.mjs` だけが渡す)は `health.mjs` の口で、
 * `<prefix>/_yumemi/health` の GET を dispatch の前に答える。
 */
export function handlers({ dispatch, database, observe, sweep, consume, health }) {
 let invocation=0;
 return {
  async fetch(request,env,execution) {
   const answered=health?await health(request,()=>database(env,observe)):null;
   if(answered) return answered;
   const db=database(env,observe);
   const writes=recording(db);
   const target=workersTarget(env,execution);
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
    catch {message.retry();}
   }
  },
 };
}

/**
 * auth の Worker が service binding で呼ぶ口(session の発行・失効・読み)。
 * 0.15.0:MCP の口を持つ app は grant の口も出す(`grant_subjects` / `grant_issue` / `grant_refresh` / `grant_revoke`、IdP の認可サーバーが
 * 呼ぶ)。`mcpEntries` は MCP の入口の名 -> 主体にできる kind の並び(`AnySubject` なら null)。入口でない名・入口の
 * subject の集合の外の kind は断る(同意の画面で選べるのは入口の subject の集合に入る kind だけ)。
 */
export function appSystem({ database, observe, issueSession, revokeParty, resolveSession, run, grantSubjects, issueGrant, refreshGrant, revokeGrant, mcpEntries }) {
 const grants=()=>{ if(!issueGrant||!mcpEntries) throw new Error('この app に MCP の入口が無い'); };
 const kindsOf=entry=>{
  if(!Object.hasOwn(mcpEntries,entry)) throw new Error('MCP の入口でない: '+entry);
  return mcpEntries[entry];
 };
 return class AppSystem extends WorkerEntrypoint {
  // 同意の画面で選ばせる主体(`[{kind, id, name?}]`)。その party の主体のうち、入口の subject の集合に入る kind のもの
  async grant_subjects(party,entry) {grants();return grantSubjects(database(this.env,observe),party,kindsOf(entry));}
  async grant_issue(party,entry,subject_kind,subject_id,client,credential_version,expires_at) {
   grants();
   const kinds=kindsOf(entry);
   if(kinds&&!kinds.includes(subject_kind)) throw new Error('入口の subject の集合の外: '+subject_kind);
   return issueGrant(database(this.env,observe),this.env,{party,entry,subject_kind,subject_id,client,credential_version,expires_at});
  }
  async grant_refresh(refresh_token,expires_at) {grants();return refreshGrant(database(this.env,observe),this.env,refresh_token,expires_at);}
  async grant_revoke(value) {grants();return revokeGrant(database(this.env,observe),this.env,value);}
  async session(party,expires_at,credential_version) {return issueSession(database(this.env,observe),party,expires_at,credential_version);}
  async revoke(party,floor) {return revokeParty(database(this.env,observe),party,floor);}
  async revoke_session(id) {await run(database(this.env,observe),'framework/session_revoke',[id]);}
  async session_read(id) {
   const value=await resolveSession(database(this.env,observe),id,new Date().toISOString());
   return value?{party:value.party}:null;
  }
 };
}

/** Durable Object の class。実装は ★ の adapter が持ち、`methods` の名だけを RPC として外へ出す。 */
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
 publish() {
  const now=Date.now();
  let sent=0;
  for(const socket of this.ctx.getWebSockets()) {
   if(this.expired(socket,now)) { this.close(socket); continue; }
   try { socket.send('1'); sent++; } catch {}
  }
  return sent;
 }
 // 期限の来た socket を閉じ、残りの一番早い期限に次の alarm を置く
 async alarm() {
  const now=Date.now();
  let next=null;
  for(const socket of this.ctx.getWebSockets()) {
   if(this.expired(socket,now)) { this.close(socket); continue; }
   const at=socket.deserializeAttachment().exp*1000;
   if(next===null||at<next) next=at;
  }
  if(next!==null) await this.ctx.storage.setAlarm(next);
 }
 webSocketMessage() {}
 webSocketClose(socket) { try { socket.close(); } catch {} }
 webSocketError(socket) { try { socket.close(); } catch {} }
}
