// yumemi yumemi/server — Lambda implementation of live signals backed by API Gateway WebSocket and
// `framework.live_socket` `(connection_id, to, party, exp)`. Token issuance/verification (`live.mjs`)
// and socket request checks (`http.mjs` `liveSocket`) are shared with Workers; only connection storage
// and delivery differ.
//
// - `$connect`: after origin-secret and `x-forwarded-host` validation, routes to the socket endpoint
//   (when `signal.connecting` is true, regardless of path, because `$connect` events carry no path).
//   On success, `signal.accept` inserts the row and returns 200; failures return 403/etc.
// - `$disconnect`: deletes the row. `$default` (client-sent messages) is ignored.
// - `publish(to)`: posts `'1'` to non-expired connections for `to` via `@connections`. Removes rows that
//   return `GoneException`. Expired rows are closed via `DeleteConnection` and deleted without sending.
// - Expiration: each cron tick calls `sweep()` (up to `sweepLimit` rows) outside the cron lease so
//   Lambda's table is swept even when Workers wins the lease.
// - Close code: API Gateway `DeleteConnection` cannot emit close code 4001; clients reconnect with the
//   same token on close and refresh the token if rejected with 403 (`front/live_block.mjs`).
// - Returns null when the shell provides no `sockets` store or `YUMEMI_LIVE_ENDPOINT` is unset.
import { postToConnection, deleteConnection } from './aws/apigateway.mjs';

// Env var holding the `@connections` endpoint (`https://<api-id>.execute-api.<region>.amazonaws.com/<stage>`)
export const endpointName='YUMEMI_LIVE_ENDPOINT';
// Max connections closed per sweep (remaining rows wait for the next tick)
export const sweepLimit=500;
// Internal symbol marking the connection id for a `$connect` invocation
const connect=Symbol('yumemi.live.connect');

const gone=error=>error?.code==='GoneException';

/**
 * Lambda Target `signal` implementation. `store()` returns `{db, run}`, `endpoint` is the `@connections`
 * URL, `creds()` returns SigV4 credentials, and `now()` returns epoch ms. Returns null if `store` or
 * `endpoint` is missing.
 */
export function socketSignal({store,endpoint,creds,now}) {
 if(typeof store!=='function'||typeof endpoint!=='string'||!endpoint) return null;
 let connection=null;
 const post=id=>postToConnection({endpoint,connectionId:id,data:'1'},creds());
 const close=id=>deleteConnection({endpoint,connectionId:id},creds());
 // Closes connections and collects ids to delete. Already-gone connections are also dropped;
 // other errors leave the row for the next sweep and return the first error.
 async function closing(ids,drop) {
  let failure=null;
  await Promise.all(ids.map(async id=>{
   try { await close(id); drop.push(id); }
   catch(error) { if(gone(error)) drop.push(id); else failure??=error; }
  }));
  return failure;
 }
 return {
  /** True during a `$connect` invocation (signals the entrypoint to treat the request as a socket connect). */
  get connecting() { return connection!==null; },
  [connect](id) { connection=id; },
  /** Records a verified connection row. Returns 426 outside a `$connect` invocation. */
  async accept(_request,verified) {
   if(connection===null) return new Response(null,{status:426});
   const {db,run}=store();
   await run(db,'framework/live_socket_put',[connection,verified.to,verified.party??null,verified.exp]);
   return new Response(null,{status:200});
  },
  /** Sends `'1'` to live connections for `to` and returns the sent count. Drops gone/expired rows before rethrowing any failure. */
  async publish(to) {
   const {db,run}=store();
   const rows=await run(db,'framework/live_socket_to',[to])??[];
   const at=Math.floor(now()/1000);
   const drop=[];
   const expired=[];
   let sent=0;
   let failure=null;
   await Promise.all(rows.map(async row=>{
    const id=String(row.connection_id);
    if(!(Number(row.exp)>at)) { expired.push(id); return; }
    try { await post(id); sent++; }
    catch(error) { if(gone(error)) drop.push(id); else failure??=error; }
   }));
   failure=await closing(expired,drop)??failure;
   if(drop.length) await run(db,'framework/live_socket_drop',[drop]);
   if(failure) throw failure;
   return sent;
  },
  /** Closes and deletes expired connection rows (called per cron tick). Returns the dropped count. */
  async sweep() {
   const {db,run}=store();
   const rows=await run(db,'framework/live_socket_expired',[Math.floor(now()/1000),sweepLimit])??[];
   const drop=[];
   const failure=await closing(rows.map(row=>String(row.connection_id)),drop);
   if(drop.length) await run(db,'framework/live_socket_drop',[drop]);
   if(failure) throw failure;
   return drop.length;
  },
  /** Deletes the row for a `$disconnect` event. */
  async disconnect(id) {
   const {db,run}=store();
   await run(db,'framework/live_socket_drop',[[id]]);
  },
 };
}

/** Returns true if `event` is an API Gateway WebSocket event (`$connect`, `$disconnect`, or `$default`). */
export const isSocketEvent=event=>typeof event?.requestContext?.connectionId==='string'&&['CONNECT','DISCONNECT','MESSAGE'].includes(event.requestContext.eventType);

/**
 * Handles a WebSocket event and returns `{statusCode}` for API Gateway (`$connect` opens only on 2xx).
 * `respond` invokes the HTTP entrypoint with a Function URL payload 2.0 event (including secret header
 * and host checks). Unexpected errors log one line and return 500.
 */
export async function socketEvent(event,t,respond,log=line=>console.error(line)) {
 const {eventType,connectionId}=event.requestContext;
 try {
  if(eventType==='CONNECT') {
   if(!t.signal) return {statusCode:403};
   t.signal[connect](connectionId);
   const response=await respond(connectEvent(event));
   return {statusCode:response.status};
  }
  if(eventType==='DISCONNECT') await t.signal?.disconnect(connectionId);
  return {statusCode:200};
 } catch(error) {
  try { log(JSON.stringify({yumemi:'live.socket_failed',event:eventType,name:typeof error?.name==='string'?error.name:null,code:typeof error?.code==='string'?error.code:null})); } catch {}
  return {statusCode:500};
 }
}

// Converts `$connect` into a Function URL GET event. Lowercases header names and adds `upgrade: websocket`.
// The path is a placeholder because the entrypoint routes via `signal.connecting`.
function connectEvent(event) {
 const headers={};
 for(const [name,value] of Object.entries(event.headers??{})) if(value!==undefined&&value!==null) headers[name.toLowerCase()]=String(value);
 headers.upgrade='websocket';
 const query=new URLSearchParams();
 const multi=event.multiValueQueryStringParameters;
 if(multi&&typeof multi==='object') { for(const [name,values] of Object.entries(multi)) for(const value of values??[]) query.append(name,value); }
 else for(const [name,value] of Object.entries(event.queryStringParameters??{})) query.append(name,value);
 return {version:'2.0',requestContext:{http:{method:'GET',path:'/_yumemi/live'}},rawPath:'/_yumemi/live',rawQueryString:query.toString(),headers};
}
