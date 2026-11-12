// yumemi yumemi/server ── アプリの間の口(0.16.0、yumemi-016-c9)。IdP が app を呼ぶ `AppSystem` と、別のアプリが読みを呼ぶ
// 入口(B10、`server.systems`)を、指し先に依らない部品で持つ。Workers の殻(`worker.mjs`)は `WorkerEntrypoint` に包み、
// 両方の殻(Workers の `handlers`、Lambda の `lambdaApp`)が `POST <prefix>/_yumemi/system/<名>/<口>` の HTTP でも答える
// (`AppSystem` の名は `app`。片方の指し先だけを Lambda に切り替えても呼べる)。呼ぶ側の connector の口 `SystemCall` は、
// service binding `<SYSTEM>` があればその RPC、無ければ env `<SYSTEM>_URL` へ署名付きの POST。設計の正典は tech
// `_drafts/yumemi-lambda/design.v0.md` の「契約の働き 7」「B10」。
//
// 鍵は入口ごとに分ける(yumemi-016-c9 r2、ゲート 2 の P0-1 ── 1 つの鍵だと、読みの入口を呼ぶ app が呼ばれる側の `AppSystem` で
// 任意の party の session を発行できた)。`AppSystem` は `YUMEMI_APP_SYSTEM_KEY`(IdP と同じ値)だけ、入口 `<名>` は
// `<NAME>_SYSTEM_KEY`(呼ぶ側の `SystemCall(system: "<名>")` と同じ値)だけで確かめる。差し替えの間は、それぞれの
// `_PREVIOUS` も受ける。Workers の service binding が入口ごとに能力を分けるのと同じ形。
//
// 署名(v1):その入口の鍵(32 字以上)の HMAC-SHA256 を
// `yumemi-system-v1\n<時刻>\nPOST\n<path>\n<本文の sha256 の hex>` に掛けた hex。時刻は unix の秒で header
// `x-yumemi-system-time`、署名は `x-yumemi-system-signature: v1=<hex>`。path は URL の pathname(query は持たない)。
// 受けは時刻のずれが 5 分(`skewSeconds`)を越えたら断り、比べは字の中身で時間の変わらない形。断りは本文無しの 401 と、
// `{"yumemi":"system.refused","system","method","reason"}` の 1 行(値は出さない)。鍵の受け方は `live.mjs` の `verifyingKeys` と
// 同じ:今の鍵が無い・短い・読めなければ断り、前の鍵が短い・読めなければ `{"yumemi":"system.key_missing",…}` を 1 行出して今の鍵
// だけで続ける。5 分の内の同じ要求のやり直しは断らない
// (nonce の表を持たない)。
//
// 本文は口の引数の並びの JSON(`[a, b, …]`、B10 の口は `[input]`)。応答は 200 で返り値の JSON(無ければ null)。B10 の口の
// 業務の失敗は 4xx の `{code}`、内部の失敗は 503 の `{code:"unavailable"}` と `{"yumemi":"system.failed",…}` の 1 行、知らない口は
// 本文の無い 404(業務の not_found と分ける)。Workers の RPC は同じ結果を、4xx は `{error, status}` の値で、5xx は投げで返す。
// 呼ぶ側の connector も同じ形に揃え、yumemi の `{code}` の付かない 4xx(CloudFront・WAF・Function URL の断り、知らない入口・口)
// は投げる ── 知らない口は RPC でも投げなので、指し先の組み合わせに依らず 503 `upstream_unavailable` になる。
import { envOf } from './target.mjs';

export const systemPath='/_yumemi/system/';
/** `AppSystem` の HTTP の鍵の名(IdP と揃える) */
export const appKeyName='YUMEMI_APP_SYSTEM_KEY';
export const timeHeader='x-yumemi-system-time';
export const signatureHeader='x-yumemi-system-signature';
/** 時刻のずれの上限(秒) */
export const skewSeconds=300;
/** 鍵の最短の字数 */
export const keyMin=32;
/** `AppSystem` の HTTP の名(`server.systems` にも `SystemCall` にも使えない ── 第 69 条) */
export const appSystemName='app';
/** 入口の名の env の頭(`crm_read` → `CRM_READ`)。binding の名・`<SYSTEM>_URL`・`<SYSTEM>_SYSTEM_KEY` に使う */
export const envStem=system=>system.toUpperCase();
/** 入口の鍵の名(今と前)。`AppSystem` は `YUMEMI_APP_SYSTEM_KEY`、入口 `<名>` は `<NAME>_SYSTEM_KEY` */
export function keyNames(system) {
 const key=system===appSystemName?appKeyName:envStem(system)+'_SYSTEM_KEY';
 return {key,previous:key+'_PREVIOUS'};
}
const scheme='yumemi-system-v1';
const encoder=new TextEncoder();
const hex=bytes=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
const name=/^[a-z][a-z0-9_]*$/;

async function hmac(key,text) {
 const imported=await crypto.subtle.importKey('raw',encoder.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',imported,encoder.encode(text)));
}

/** 署名する字。`body` は字か bytes */
export async function canonical(time,path,body) {
 const bytes=typeof body==='string'?encoder.encode(body):body;
 return [scheme,String(time),'POST',path,hex(await crypto.subtle.digest('SHA-256',bytes))].join('\n');
}

/** 要求の header(`{time, signature}`)。`now` は ms */
export async function sign(key,path,body,now=Date.now()) {
 const time=Math.floor(now/1000);
 return {[timeHeader]:String(time),[signatureHeader]:'v1='+await hmac(key,await canonical(time,path,body))};
}

// 長さの漏れの外は、字の中身で時間の変わらない比べ
function same(a,b) {
 const x=encoder.encode(a);
 const y=encoder.encode(b);
 if(x.length!==y.length) return false;
 let diff=0;
 for(let i=0;i<x.length;i++) diff|=x[i]^y[i];
 return diff===0;
}

/**
 * 要求の署名を確かめる。返りは `{ok: true}` か `{ok: false, reason}`(`key_missing`・`key_short`・`unsigned`・`stale`・
 * `mismatch`)。`keys` は今の鍵と前の鍵(無ければ null)、`bytes` は本文、`now` は ms。今の鍵が無い・短いと断る(前の鍵だけでは
 * 通さない)。前の鍵は 32 字以上のときだけ使う(短い前の鍵の 1 行は `verifyingKeys` が出す)。
 */
export async function verify({keys,path,headers,bytes,now=Date.now()}) {
 const [current,...rest]=keys;
 if(typeof current!=='string'||current==='') return {ok:false,reason:'key_missing'};
 if(current.length<keyMin) return {ok:false,reason:'key_short'};
 const usable=[current,...rest.filter(key=>typeof key==='string'&&key.length>=keyMin)];
 const time=headers.get(timeHeader)??'';
 const given=/^v1=([0-9a-f]{64})$/.exec(headers.get(signatureHeader)??'')?.[1];
 if(!/^[0-9]{1,12}$/.test(time)||!given) return {ok:false,reason:'unsigned'};
 if(Math.abs(Math.floor(now/1000)-Number(time))>skewSeconds) return {ok:false,reason:'stale'};
 const text=await canonical(time,path,bytes);
 let ok=false;
 for(const key of usable) ok=same(await hmac(key,text),given)||ok;
 return ok?{ok:true}:{ok:false,reason:'mismatch'};
}

const line=value=>{ try { console.error(JSON.stringify(value)); } catch {} };

// 秘密の読み。無い・空は null、読めないは undefined
async function secretOf(t,secret) {
 try { const value=await t.secret(secret); return typeof value==='string'&&value!==''?value:null; }
 catch { return undefined; }
}

/**
 * 入口の鍵の受け方(`live.mjs` の `verifyingKeys` と同じ)。返りは `{keys}`(今の鍵と、使える前の鍵)か `{reason}`(今の鍵が
 * 無い・読めないは `key_missing`、短いは `key_short`)。前の鍵が短い・読めなければ 1 行出して今の鍵だけで続ける。
 */
export async function verifyingKeys(t,system) {
 const names=keyNames(system);
 const current=await secretOf(t,names.key);
 if(!current) return {reason:'key_missing'};
 if(current.length<keyMin) return {reason:'key_short'};
 const previous=await secretOf(t,names.previous);
 if(previous&&previous.length>=keyMin) return {keys:[current,previous]};
 if(previous!==null) line({yumemi:'system.key_missing',binding:names.previous,reason:previous===undefined?'unreadable':'short',system});
 return {keys:[current]};
}
const json=(body,status=200)=>new Response(JSON.stringify(body??null),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});

/**
 * HTTP の口(Lambda の `lambdaApp` と Workers の `handlers` が使う)。`systems` は名 → `(t) => 口の表`(口は引数を受けて
 * `Answer` か値を返す。`AppSystem` は値)。返る口は `(request, t)` を受け、`<prefix>/_yumemi/system/` の外の要求には null。
 * POST の外は 405、署名の合わない要求は 401。鍵はその名の鍵(`keyNames`)だけで、知らない名は確かめる鍵が無いので 401
 * (reason `unknown`)。知らない口は本文の無い 404(署名を確かめた後)。`now` は test が差す時計(ms)。
 */
export function systemHttp({prefixes,systems,now=Date.now}) {
 return async(request,t)=>{
  let pathname;
  try { pathname=new URL(request.url).pathname; } catch { return null; }
  const prefix=prefixes.find(prefix=>pathname.startsWith(prefix+systemPath));
  if(prefix===undefined) return null;
  const [system,method,...rest]=pathname.slice(prefix.length+systemPath.length).split('/');
  if(request.method!=='POST') return new Response(null,{status:405,headers:{allow:'POST'}});
  const refused=reason=>{line({yumemi:'system.refused',system:name.test(system??'')?system:null,method:name.test(method??'')?method:null,reason});return new Response(null,{status:401});};
  if(!name.test(system??'')||!Object.hasOwn(systems,system)) return refused('unknown');
  let bytes;
  try { bytes=new Uint8Array(await request.arrayBuffer()); } catch { return refused('unsigned'); }
  const keys=await verifyingKeys(t,system);
  if(!keys.keys) return refused(keys.reason);
  const checked=await verify({keys:keys.keys,path:pathname,headers:request.headers,bytes,now:now()});
  if(!checked.ok) return refused(checked.reason);
  const table=systems[system](t);
  if(rest.length!==0||!name.test(method??'')||!Object.hasOwn(table,method)) return new Response(null,{status:404});
  let args;
  try { args=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); } catch { args=null; }
  if(!Array.isArray(args)) return json({code:'invalid_argument',field:'body'},400);
  try {
   const result=await table[method](...args);
   if(result instanceof Answer) return json(result.body,result.status);
   return json(result===undefined?null:result);
  } catch(error) {
   line({yumemi:'system.failed',system,method,name:typeof error?.name==='string'?error.name:null,code:typeof error?.code==='string'?error.code:null});
   return json({code:'unavailable'},503);
  }
 };
}

/** B10 の口の返り(status と本文)。HTTP はそのまま、Workers の RPC は 4xx を `{error, status}` に写す */
export class Answer {
 constructor(status,body) { this.status=status; this.body=body; }
}

/**
 * B10 の入口(`server.systems`)の口を走らせる部品。生成の殻が app の部品を渡す。
 * - `table`:入口の名 → 口の名 → `{service, fields}`(宣言のまま)
 * - `registry`(`byName`)・`invoke`(runtime)・`step`(Fail・Done を見る)・`c`(codec の `tag`)
 * - `decode`・`apiEncode`・`failureStatus`:生成の `http_runtime.mjs` の口(Args の decode と Out の写しは HTTP と同じ関数)
 * 主体は入口そのもの(Service の allow の `System` の句、`SystemActor`)。読みの Service だけ。
 * 返る `methods(name, env, t)` は口の表(口は `input` を受けて `Answer` を返す)。
 */
export function systemMethods({table,registry,invoke,step,c,decode,apiEncode,failureStatus,database,observe}) {
 async function run(system,method,input,env,t) {
  const {service,fields}=table[system][method];
  const record=registry.byName[service];
  if(!record?.module||c.tag(record.module.effect)!=='read') throw new Error('system method is not a read service: '+service);
  const clauses=[...record.module.service.allow].filter(x=>c.tag(x.who)==='system')
   .map(x=>({phases:c.tag(x.at)==='any_phase'?null:[...x.at[0]].map(c.tag),owner:c.tag(x.owner)}));
  if(!clauses.length) return new Answer(403,{code:'forbidden'});
  if(input===null||typeof input!=='object'||Array.isArray(input)) return new Answer(400,{code:'invalid_argument',field:'body'});
  const at=new Date().toISOString();
  const db=database(env,observe);
  // Args の decode は HTTP の段の関数。媒体は MCP の `arguments` と同じ形(JSON の型のまま)
  const s={record,mcp:{arguments:input},db,env,target:t,trace:[],setCookies:[],at,seed:crypto.randomUUID(),resolved:null};
  const decoded=await decode(s);
  if(!decoded.isOk()) {
   const response=decoded[0];
   if(response.status>=500) throw new Error('system method decode failed');
   return new Answer(response.status,await response.json());
  }
  let outcome;
  try { outcome=await invoke({record,args:s.args,db,env,target:t,resolved:null,clauses,at,seed:s.seed}); }
  catch(error) {
   const status=error?.status;
   const code=typeof error?.message==='string'&&name.test(error.message)?error.message:null;
   if(code&&(error?.code==='P0001'||(Number.isInteger(status)&&status>=400&&status<500))) return new Answer(error?.code==='P0001'?failureStatus(record.name,code):status,{code});
   throw error;
  }
  if(outcome instanceof step.Fail) {
   const code=c.tag(outcome[0]);
   return new Answer(failureStatus(record.name,code),{code});
  }
  if(!(outcome instanceof step.Done)) throw new Error('system method did not complete: '+service);
  const encoded=apiEncode(record.name,outcome[0]);
  const source=encoded&&typeof encoded==='object'?encoded:{};
  return new Answer(200,Object.fromEntries(fields.map(field=>[field,source[field]??null])));
 }
 return (system,env,t)=>Object.fromEntries(Object.keys(table[system]).map(method=>[method,input=>run(system,method,input,env,t)]));
}

/** Workers の RPC の返り:200 は本文、4xx は `{error, status}`、5xx は投げ */
export function rpcResult(answer) {
 if(!(answer instanceof Answer)) return answer;
 if(answer.status===200) return answer.body;
 if(answer.status<500) return {error:answer.body?.code??'unavailable',status:answer.status};
 throw new Error('system method failed: '+answer.status);
}

/**
 * `AppSystem` の口(auth の Worker・IdP が呼ぶ session の発行・失効・読みと MCP の grant)。`env` は Workers の env か
 * Lambda の Target の写し(`t[envOf]`)。`mcpEntries` は MCP の入口の名 -> 主体にできる kind の並び(`AnySubject` なら null)。
 * 入口でない名・入口の subject の集合の外の kind は断る(同意の画面で選べるのは入口の subject の集合に入る kind だけ)。
 */
export function appMethods({database,observe,issueSession,revokeParty,resolveSession,run,grantSubjects,issueGrant,refreshGrant,revokeGrant,mcpEntries}) {
 const grants=()=>{ if(!issueGrant||!mcpEntries) throw new Error('この app に MCP の入口が無い'); };
 const kindsOf=entry=>{
  if(!Object.hasOwn(mcpEntries,entry)) throw new Error('MCP の入口でない: '+entry);
  return mcpEntries[entry];
 };
 return env=>({
  // 同意の画面で選ばせる主体(`[{kind, id, name?}]`)。その party の主体のうち、入口の subject の集合に入る kind のもの
  async grant_subjects(party,entry) {grants();return grantSubjects(database(env,observe),party,kindsOf(entry));},
  async grant_issue(party,entry,subject_kind,subject_id,client,credential_version,expires_at) {
   grants();
   const kinds=kindsOf(entry);
   if(kinds&&!kinds.includes(subject_kind)) throw new Error('入口の subject の集合の外: '+subject_kind);
   return issueGrant(database(env,observe),env,{party,entry,subject_kind,subject_id,client,credential_version,expires_at});
  },
  async grant_refresh(refresh_token,expires_at) {grants();return refreshGrant(database(env,observe),env,refresh_token,expires_at);},
  async grant_revoke(value) {grants();return revokeGrant(database(env,observe),env,value);},
  async session(party,expires_at,credential_version) {return issueSession(database(env,observe),party,expires_at,credential_version);},
  async revoke(party,floor) {return revokeParty(database(env,observe),party,floor);},
  async revoke_session(id) {await run(database(env,observe),'framework/session_revoke',[id]);},
  async session_read(id) {
   const value=await resolveSession(database(env,observe),id,new Date().toISOString());
   return value?{party:value.party}:null;
  },
 });
}

/**
 * 殻の HTTP の `systems`:`AppSystem`(`app`、`Lambda` を宣言した app だけ。無ければ null)と B10 の入口を、Target の env
 * (Workers は env、Lambda は字だけの写し)で開く
 */
export function httpSystems({app,methods,names}) {
 return {
  ...(app?{[appSystemName]:t=>app(t[envOf])}:{}),
  ...Object.fromEntries(names.map(system=>[system,t=>methods(system,t[envOf],t)])),
 };
}

/**
 * 呼ぶ側の connector の口(`SystemCall`)。返る関数は runtime の `ctx.call` が `(input, x)` で呼ぶ。input は codec の encode で
 * JSON に落とし、`x.env` に service binding `<SYSTEM>`(object)があればその RPC、無ければ `x.vars('<SYSTEM>_URL')`(呼ぶ先の
 * 入口の prefix までの `https:` の URL)の `/_yumemi/system/<名>/<口>` へ、`x.secret('<SYSTEM>_SYSTEM_KEY')` で署名した POST
 * (redirect は追わない ── `redirect:'manual'` で 3xx をそのまま受けて投げる。workerd は `'error'` を受けない、r3)。返りは
 * 200 の本文、yumemi の `{code}` の付いた 4xx は `{error, status}`(業務の 401 も ── 署名の断りの 401 は本文が無いので
 * `{code}` の有無で分かれる、r3。Workers の RPC と揃う)、`{code}` の無い 4xx・3xx・5xx・届かないは投げ(runtime が 503
 * `upstream_unavailable` に写す)。`fetchImpl`・`now` は test が差す口。
 */
export function systemCall(system,method,{fetchImpl,now=Date.now,timeoutMs=10000}={}) {
 if(system===appSystemName) throw new Error('SystemCall cannot call AppSystem');
 const stem=envStem(system);
 return async(input,x)=>{
  const value=x.c?.encode?x.c.encode(input):input;
  const binding=x.env?.[stem];
  if(binding!==null&&typeof binding==='object') {
   if(typeof binding[method]!=='function') throw new Error('system method is unknown: '+system+'/'+method);
   return rpcResult(await binding[method](value));
  }
  const base=x.vars(stem+'_URL');
  if(typeof base!=='string'||!base) throw new Error('system is unreachable: '+stem+'_URL is missing');
  const url=new URL(base.replace(/\/+$/,'')+systemPath+system+'/'+method);
  if(url.protocol!=='https:') throw new Error('system is unreachable: '+stem+'_URL is not https');
  const key=await x.secret(keyNames(system).key);
  if(typeof key!=='string'||key.length<keyMin) throw new Error('system key is missing or too short');
  const body=JSON.stringify([value]);
  const headers={'content-type':'application/json; charset=utf-8',...await sign(key,url.pathname,body,now())};
  const signal=typeof AbortSignal?.timeout==='function'?AbortSignal.timeout(timeoutMs):undefined;
  const response=await (fetchImpl??globalThis.fetch)(url.href,{method:'POST',headers,body,signal,redirect:'manual'});
  let parsed=null;
  try { parsed=await response.json(); } catch {}
  if(response.status===200) return parsed;
  const code=typeof parsed?.code==='string'&&name.test(parsed.code)?parsed.code:null;
  if(code&&response.status>=400&&response.status<500) return {error:code,status:response.status};
  throw Object.assign(new Error('system call failed: '+response.status),{status:response.status});
 };
}
