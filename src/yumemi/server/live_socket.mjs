// yumemi yumemi/server ── 合図の Lambda の実装(0.16.0、yumemi-016-c7)。API Gateway の WebSocket の接続を表
// `framework.live_socket`(connection_id, to, party, exp)に 1 行ずつ持つ。札の作りと確かめは Workers と同じ `live.mjs`、
// 入口の socket の口も同じ `http.mjs` の `liveSocket`(Origin・札の署名・期限・party・browser)。違うのは socket の持ち方と
// 送り方だけ。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「契約の働き 6」。
//
// - `$connect`:Function URL と同じ確かめ(CloudFront の秘密の header `x-yumemi-origin-secret` と `x-forwarded-host`)の後、
//   入口の socket の口へ渡す(`signal.connecting` が真の起動は path に依らず socket の口 ── `$connect` の event は path を
//   持たない)。通れば `signal.accept` が行を入れて 200(API Gateway が socket を開く)、外れは 403 ほかで開かない
// - `$disconnect`:行を消す。`$default`(client から来た字)は読まない
// - 合図 `publish(to)`:表を `to` で引き、期限の内の接続へ `1` を POST(`@connections`)。`GoneException` の行は消す。期限の
//   過ぎた行には送らず、接続を DELETE で閉じて行を消す(Workers の alarm の無い器と同じ)
// - 期限:cron の起床ごとに期限の過ぎた行の接続を DELETE で閉じて行を消す(`sweep`、1 回 `sweepLimit` 行まで)。殻は起床の
//   鍵(`takeLease`)の外で呼ぶ ── Workers が鍵を取った起床でも Lambda の表を掃く。閉じる遅れは起床の間隔まで(B5 の毎分の
//   起床がある app は 1 分)。その間も期限の過ぎた接続には合図を送らない
// - 閉じる code:API Gateway の DeleteConnection は close code を選べず 4001 にならない。client は開いた後に閉じた socket を
//   同じ札で張り直し、期限切れの 403 で開けなければ札を取り直す(`front/live_block.mjs`)
// - 殻が表の口(`sockets`)を渡さないか、env `YUMEMI_LIVE_ENDPOINT` が無ければ signal は null(札も合図も無い)
import { postToConnection, deleteConnection } from './aws/apigateway.mjs';

// `@connections` の endpoint の env の名(`https://<api-id>.execute-api.<region>.amazonaws.com/<stage>`)
export const endpointName='YUMEMI_LIVE_ENDPOINT';
// 1 回の掃除で閉じる行の数(残りは次の起床)
export const sweepLimit=500;
// `$connect` の起動の接続を signal に知らせる口
const connect=Symbol('yumemi.live.connect');

const gone=error=>error?.code==='GoneException';

/**
 * Lambda の Target の `signal`。`store()` は表の口 `{db, run}`(生成の殻の `sockets(env)`)、`endpoint` は `@connections` の
 * endpoint、`creds()` は SigV4 の鍵、`now()` は ms。`store` か `endpoint` が無ければ null。
 */
export function socketSignal({store,endpoint,creds,now}) {
 if(typeof store!=='function'||typeof endpoint!=='string'||!endpoint) return null;
 let connection=null;
 const post=id=>postToConnection({endpoint,connectionId:id,data:'1'},creds());
 const close=id=>deleteConnection({endpoint,connectionId:id},creds());
 // 接続を閉じて消す行を集める。閉じ済み(Gone)も消す。他の落ちは行を残し(次の掃除が閉じ直す)、最初の 1 つを返す
 async function closing(ids,drop) {
  let failure=null;
  await Promise.all(ids.map(async id=>{
   try { await close(id); drop.push(id); }
   catch(error) { if(gone(error)) drop.push(id); else failure??=error; }
  }));
  return failure;
 }
 return {
  /** `$connect` の起動か(入口がこの起動の要求を socket の口として読む)。 */
  get connecting() { return connection!==null; },
  [connect](id) { connection=id; },
  /** 確かめた札の接続を 1 行。`$connect` の起動でなければ 426(Function URL では socket を張れない)。 */
  async accept(_request,verified) {
   if(connection===null) return new Response(null,{status:426});
   const {db,run}=store();
   await run(db,'framework/live_socket_put',[connection,verified.to,verified.party??null,verified.exp]);
   return new Response(null,{status:200});
  },
  /** 宛先の期限の内の接続へ `1`。送った数を返す。Gone と期限の過ぎた行は消す。他の落ちは消した後に投げる。 */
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
  /** 期限の過ぎた行の接続を閉じて行を消す(cron の起床ごと)。閉じた数を返す。 */
  async sweep() {
   const {db,run}=store();
   const rows=await run(db,'framework/live_socket_expired',[Math.floor(now()/1000),sweepLimit])??[];
   const drop=[];
   const failure=await closing(rows.map(row=>String(row.connection_id)),drop);
   if(drop.length) await run(db,'framework/live_socket_drop',[drop]);
   if(failure) throw failure;
   return drop.length;
  },
  /** `$disconnect` の行を消す。 */
  async disconnect(id) {
   const {db,run}=store();
   await run(db,'framework/live_socket_drop',[[id]]);
  },
 };
}

/** API Gateway の WebSocket の event か(`$connect`・`$disconnect`・`$default`)。 */
export const isSocketEvent=event=>typeof event?.requestContext?.connectionId==='string'&&['CONNECT','DISCONNECT','MESSAGE'].includes(event.requestContext.eventType);

/**
 * WebSocket の event を答える。返りは API Gateway への `{statusCode}`(`$connect` は 2xx のときだけ開く)。`respond` は
 * Function URL(payload 2.0)の形の event を入口へ渡す殻の口(秘密の header と host の確かめを含む)。落ちは 1 行と 500。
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

// `$connect` → Function URL の形の GET。header の名は小文字に揃え(秘密の header と host を同じ字で引く)、upgrade を足す。
// path は入口が読まない(`signal.connecting` で socket の口)ので決め打ち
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
