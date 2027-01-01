// Target-independent inter-app RPC/HTTP endpoints for yumemi/server: `AppSystem` (called by
// the IdP) and declared read-only system endpoints (`server.systems`).
// The Workers adapter (`worker.mjs`) exposes them as `WorkerEntrypoint` RPCs, and both
// adapters (Workers `handlers` and Lambda `lambdaApp`) also serve
// `POST <prefix>/_yumemi/system/<name>/<method>` (`AppSystem` is named `app`), allowing mixed
// Workers/Lambda deployments. The caller connector `SystemCall` uses the `<SYSTEM>` service
// binding RPC when available, or sends a signed POST to `<SYSTEM>_URL`.
//
// Keys are scoped per endpoint so a caller holding a read endpoint key cannot invoke
// `AppSystem` to mint arbitrary party sessions. `AppSystem` checks only `YUMEMI_APP_SYSTEM_KEY`,
// and endpoint `<name>` checks only `<NAME>_SYSTEM_KEY`. During rotation, each also accepts
// its `_PREVIOUS` key.
//
// Signatures (v2): HMAC-SHA256 using the endpoint key (>= 32 chars) over
// `yumemi-system-v2\n<time>\n<nonce>\nPOST\n<host>\n<path>\n<sha256 hex of body>`.
// `time` is unix seconds in `x-yumemi-system-time`; `nonce` is 16 random bytes (32 hex chars)
// per request in `x-yumemi-system-nonce`; `signature` is `x-yumemi-system-signature: v2=<hex>`.
// `host` is the lowercased URL host (default port omitted), taken from the destination URL by
// the caller and the received request URL by the receiver, preventing cross-environment replay
// when environments share a key. `path` is the URL pathname (no query). Legacy v1 signatures
// without nonces are rejected.
// Requests skewed by more than `skewSeconds` (5 min) are rejected; comparisons are constant-time.
// Accepted nonces are inserted into `framework.system_nonce` (`framework/system_nonce_take`);
// duplicates are rejected as `replay`. The same statement prunes rows older than `nonceKeepSeconds`.
// Refusals return an empty 401 and log `{"yumemi":"system.refused","system","method","reason"}`
// without values. Key loading matches `live.mjs`'s `verifyingKeys`: a missing, short, or
// unreadable current key refuses the request; a bad previous key logs `system.key_missing` and
// continues with only the current key.
//
// Request bodies are JSON argument arrays (`[a, b, ...]`, or `[input]` for `server.systems`).
// Responses are 200 JSON (null if empty). Business failures return 4xx `{code}`; internal errors
// return 503 `{code:"unavailable"}` and log `system.failed`; unknown methods return an empty 404
// to distinguish them from business `not_found`. Workers RPC returns 4xx as `{error, status}` and
// throws on 5xx. The caller connector normalizes both transports identically, throwing on 4xx
// responses without a yumemi `{code}` (e.g. CDN/WAF denials or unknown endpoints) so both RPC
// and HTTP map them to 503 `upstream_unavailable`.
import { envOf } from './target.mjs';
import { Outcome$isFail, Outcome$Fail$0, Outcome$isDone, Outcome$Done$0 } from '../step.mjs';
import { Result$isOk, Result$Error$0 } from '../../gleam.mjs';
import { arrayOf, field0 } from './codec.mjs';

export const systemPath='/_yumemi/system/';
/** HTTP signing key env name for `AppSystem` (shared with the IdP). */
export const appKeyName='YUMEMI_APP_SYSTEM_KEY';
export const timeHeader='x-yumemi-system-time';
export const nonceHeader='x-yumemi-system-nonce';
export const signatureHeader='x-yumemi-system-signature';
/** Maximum allowed clock skew in seconds. */
export const skewSeconds=300;
/** Nonce retention duration in seconds (2x skew so minor clock drift across receivers never prunes active nonces). */
export const nonceKeepSeconds=2*skewSeconds;
/** Minimum signing key length in characters. */
export const keyMin=32;
/** Reserved HTTP name for `AppSystem` (cannot be used in `server.systems` or `SystemCall`). */
export const appSystemName='app';
/** Uppercase env stem for a system name (e.g. `crm_read` -> `CRM_READ`), used for bindings, `<SYSTEM>_URL`, and `<SYSTEM>_SYSTEM_KEY`. */
export const envStem=system=>system.toUpperCase();
/** Current and previous signing key secret names for a system (`YUMEMI_APP_SYSTEM_KEY` for `app`, `<NAME>_SYSTEM_KEY` otherwise). */
export function keyNames(system) {
 const key=system===appSystemName?appKeyName:envStem(system)+'_SYSTEM_KEY';
 return {key,previous:key+'_PREVIOUS'};
}
const scheme='yumemi-system-v2';
const encoder=new TextEncoder();
const hex=bytes=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
const name=/^[a-z][a-z0-9_]*$/;

async function hmac(key,text) {
 const imported=await crypto.subtle.importKey('raw',encoder.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',imported,encoder.encode(text)));
}

/** Builds the canonical string to sign. `host` is the URL host (`hostOf`), and `body` is a string or bytes. */
export async function canonical(time,nonce,host,path,body) {
 const bytes=typeof body==='string'?encoder.encode(body):body;
 return [scheme,String(time),nonce,'POST',String(host).toLowerCase(),path,hex(await crypto.subtle.digest('SHA-256',bytes))].join('\n');
}

/** Extracts the canonical host for signing (lowercased, default ports 443/80 stripped). */
export const hostOf=url=>new URL(url).host;

/** Generates a fresh per-request nonce (16 random bytes as hex). */
export const freshNonce=()=>hex(crypto.getRandomValues(new Uint8Array(16)));

/** Returns signing headers (`time`, `nonce`, `signature`). `now` is ms; `nonce` may be injected by tests. */
export async function sign(key,host,path,body,now=Date.now(),nonce=freshNonce()) {
 const time=Math.floor(now/1000);
 return {[timeHeader]:String(time),[nonceHeader]:nonce,[signatureHeader]:'v2='+await hmac(key,await canonical(time,nonce,host,path,body))};
}

// Constant-time byte comparison once lengths match.
function same(a,b) {
 const x=encoder.encode(a);
 const y=encoder.encode(b);
 if(x.length!==y.length) return false;
 let diff=0;
 for(let i=0;i<x.length;i++) diff|=x[i]^y[i];
 return diff===0;
}

/**
 * Verifies request signature headers. Returns `{ok: true, time, nonce}` (time in seconds) or
 * `{ok: false, reason}` (`key_missing`, `key_short`, `unsigned`, `stale`, `mismatch`).
 * v1 signatures or missing nonces return `unsigned`. Replay rejection is handled via the nonce
 * table in `systemHttp`. A missing or short current key refuses the request even if a valid
 * previous key is supplied; previous keys shorter than 32 characters are ignored.
 */
export async function verify({keys,host,path,headers,bytes,now=Date.now()}) {
 const [current,...rest]=keys;
 if(typeof current!=='string'||current==='') return {ok:false,reason:'key_missing'};
 if(current.length<keyMin) return {ok:false,reason:'key_short'};
 const usable=[current,...rest.filter(key=>typeof key==='string'&&key.length>=keyMin)];
 const time=headers.get(timeHeader)??'';
 const nonce=headers.get(nonceHeader)??'';
 const given=/^v2=([0-9a-f]{64})$/.exec(headers.get(signatureHeader)??'')?.[1];
 if(!/^[0-9]{1,12}$/.test(time)||!/^[0-9a-f]{32}$/.test(nonce)||!given) return {ok:false,reason:'unsigned'};
 if(Math.abs(Math.floor(now/1000)-Number(time))>skewSeconds) return {ok:false,reason:'stale'};
 if(typeof host!=='string'||host==='') return {ok:false,reason:'mismatch'};
 const text=await canonical(time,nonce,host,path,bytes);
 let ok=false;
 for(const key of usable) ok=same(await hmac(key,text),given)||ok;
 return ok?{ok:true,time:Number(time),nonce}:{ok:false,reason:'mismatch'};
}

const line=value=>{ try { console.error(JSON.stringify(value)); } catch {} };

// Reads a secret: missing/empty returns null, unreadable returns undefined.
async function secretOf(t,secret) {
 try { const value=await t.secret(secret); return typeof value==='string'&&value!==''?value:null; }
 catch { return undefined; }
}

/**
 * Loads signing keys for a system (matching `live.mjs`'s `verifyingKeys`). Returns `{keys}`
 * (current plus usable previous key) or `{reason}` (`key_missing` or `key_short`). Logs and
 * ignores a short or unreadable previous key.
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
 * Inserts a nonce into `framework.system_nonce` (`framework/system_nonce_take`) and prunes
 * rows older than `nonceKeepSeconds`. Returns `true` only when the nonce was newly inserted.
 */
export async function takeNonce({db,run,nonce,time,now}) {
 const taken=await run(db,'framework/system_nonce_take',[nonce,new Date(time*1000).toISOString(),new Date(now-nonceKeepSeconds*1000).toISOString()]);
 return Array.isArray(taken)&&taken.length>0;
}

/**
 * HTTP handler for inter-app system endpoints (shared by `lambdaApp` and Workers `handlers`).
 * `systems` maps name -> `(t) => methods`, where each method returns an `Answer` or JSON value.
 * Returns `null` for requests outside `<prefix>/_yumemi/system/`. Non-POST requests return 405;
 * invalid signatures, unknown systems, and replayed nonces return 401; nonce DB failures return
 * 503 `{code:"unavailable"}`; unknown methods return an empty 404 after signature and nonce checks.
 * `now` may be injected in tests.
 */
export function systemHttp({prefixes,systems,database,observe,run,now=Date.now}) {
 if(typeof database!=='function'||typeof run!=='function') throw new Error('systemHttp needs database and run (the nonce table)');
 return async(request,t)=>{
  let pathname,host;
  try { ({pathname,host}=new URL(request.url)); } catch { return null; }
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
  const at=now();
  const checked=await verify({keys:keys.keys,host,path:pathname,headers:request.headers,bytes,now:at});
  if(!checked.ok) return refused(checked.reason);
  let fresh;
  try { fresh=await takeNonce({db:database(t[envOf],observe),run,nonce:checked.nonce,time:checked.time,now:at}); }
  catch(error) {
   line({yumemi:'system.failed',system,method:name.test(method??'')?method:null,name:typeof error?.name==='string'?error.name:null,code:typeof error?.code==='string'?error.code:null});
   return json({code:'unavailable'},503);
  }
  if(!fresh) return refused('replay');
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

/** Status and JSON body wrapper for `server.systems` methods (mapped to `{error, status}` on 4xx in Workers RPC). */
export class Answer {
 constructor(status,body) { this.status=status; this.body=body; }
}

/**
 * Builds callable handlers for declared read-only `server.systems` endpoints:
 * - `table`: system name -> method name -> `{service, fields}`
 * - `registry` (`byName`), `invoke`, `step`, `c` (codec `tag`)
 * - `decode`, `apiEncode`, `failureStatus`: shared with generated `http_runtime.mjs`
 *
 * Calls execute as `SystemActor` (requiring a `System` allow clause on the read Service).
 * Returns `(system, env, t) => methods`, where each method takes `input` and returns an `Answer`.
 */
export function systemMethods({table,registry,invoke,step,c,decode,apiEncode,failureStatus,database,observe}) {
 async function run(system,method,input,env,t) {
  const {service,fields}=table[system][method];
  const record=registry.byName[service];
  if(!record?.module||c.tag(record.module.effect)!=='read') throw new Error('system method is not a read service: '+service);
  const clauses=arrayOf(record.module.service.allow).filter(x=>c.tag(x.who)==='system')
   .map(x=>({phases:c.tag(x.at)==='any_phase'?null:arrayOf(field0(x.at)).map(c.tag),owner:c.tag(x.owner)}));
  if(!clauses.length) return new Answer(403,{code:'forbidden'});
  if(input===null||typeof input!=='object'||Array.isArray(input)) return new Answer(400,{code:'invalid_argument',field:'body'});
  const at=new Date().toISOString();
  const db=database(env,observe);
  // Reuse HTTP argument decoding with JSON-typed input (same shape as MCP `arguments`).
  const s={record,mcp:{arguments:input},db,env,target:t,trace:[],setCookies:[],at,seed:crypto.randomUUID(),resolved:null};
  const decoded=await decode(s);
  if(!Result$isOk(decoded)) {
   const response=Result$Error$0(decoded);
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
  if(Outcome$isFail(outcome)) {
   const code=c.tag(Outcome$Fail$0(outcome));
   return new Answer(failureStatus(record.name,code),{code});
  }
  if(!Outcome$isDone(outcome)) throw new Error('system method did not complete: '+service);
  const encoded=apiEncode(record.name,Outcome$Done$0(outcome));
  const source=encoded&&typeof encoded==='object'?encoded:{};
  return new Answer(200,Object.fromEntries(fields.map(field=>[field,source[field]??null])));
 }
 return (system,env,t)=>Object.fromEntries(Object.keys(table[system]).map(method=>[method,input=>run(system,method,input,env,t)]));
}

/** Converts an `Answer` for Workers RPC: 200 returns the body, 4xx returns `{error, status}`, 5xx throws. */
export function rpcResult(answer) {
 if(!(answer instanceof Answer)) return answer;
 if(answer.status===200) return answer.body;
 if(answer.status<500) return {error:answer.body?.code??'unavailable',status:answer.status};
 throw new Error('system method failed: '+answer.status);
}

/**
 * `AppSystem` methods invoked by the auth Worker / IdP for sessions and MCP grants.
 * `env` is the Workers env or Lambda Target env view (`t[envOf]`). `mcpEntries` maps MCP entry
 * names to allowed subject kinds (`null` for `AnySubject`); unknown entries or disallowed subject
 * kinds throw.
 */
export function appMethods({database,observe,issueSession,revokeParty,resolveSession,run,grantSubjects,issueGrant,refreshGrant,revokeGrant,mcpEntries}) {
 const grants=()=>{ if(!issueGrant||!mcpEntries) throw new Error('this app has no MCP entry'); };
 const kindsOf=entry=>{
  if(!Object.hasOwn(mcpEntries,entry)) throw new Error('not an MCP entry: '+entry);
  return mcpEntries[entry];
 };
 return env=>({
  // Candidate subjects for the consent screen (`[{kind, id, name?}]`), restricted to the entry's subject set.
  async grant_subjects(party,entry) {grants();return grantSubjects(database(env,observe),party,kindsOf(entry));},
  async grant_issue(party,entry,subject_kind,subject_id,client,credential_version,expires_at) {
   grants();
   const kinds=kindsOf(entry);
   if(kinds&&!kinds.includes(subject_kind)) throw new Error('outside the entry\'s subject set: '+subject_kind);
   return issueGrant(database(env,observe),env,{party,entry,subject_kind,subject_id,client,credential_version,expires_at});
  },
  async grant_refresh(refresh_token,expires_at) {grants();return refreshGrant(database(env,observe),env,refresh_token,expires_at);},
  async grant_revoke(value,client=null) {grants();return revokeGrant(database(env,observe),env,value,new Date().toISOString(),client);},
  async session(party,expires_at,credential_version) {return issueSession(database(env,observe),party,expires_at,credential_version);},
  async revoke(party,floor) {return revokeParty(database(env,observe),party,floor);},
  async revoke_session(id) {await run(database(env,observe),'framework/session_revoke',[id]);},
  async session_read(id) {
   const value=await resolveSession(database(env,observe),id,new Date().toISOString());
   return value?{party:value.party}:null;
  },
 });
}

/** Combines `AppSystem` (as `app`, when configured) and declared `server.systems` endpoints for the HTTP handler. */
export function httpSystems({app,methods,names}) {
 return {
  ...(app?{[appSystemName]:t=>app(t[envOf])}:{}),
  ...Object.fromEntries(names.map(system=>[system,t=>methods(system,t[envOf],t)])),
 };
}

/**
 * Caller connector for `SystemCall`. Returns `(input, x) => result` invoked by `ctx.call`.
 * Uses the `<SYSTEM>` service binding RPC when present and shaped like a service binding
 * (having a `fetch` function, avoiding collisions with R2/KV/DO bindings), otherwise sends an
 * HMAC-signed HTTPS POST to `x.vars('<SYSTEM>_URL')/_yumemi/system/<system>/<method>` using
 * `x.secret('<SYSTEM>_SYSTEM_KEY')` and `redirect: 'manual'`.
 * Returns the 200 JSON body, or `{error, status}` for 4xx responses carrying a yumemi `{code}`;
 * all other 4xx, 3xx, 5xx, and network errors throw (mapped to 503 `upstream_unavailable` by runtime).
 * `fetchImpl` and `now` may be injected in tests.
 */
export function systemCall(system,method,{fetchImpl,now=Date.now,timeoutMs=10000}={}) {
 if(system===appSystemName) throw new Error('SystemCall cannot call AppSystem');
 const stem=envStem(system);
 return async(input,x)=>{
  const value=x.c?.encode?x.c.encode(input):input;
  const binding=x.env?.[stem];
  if(binding!==null&&typeof binding==='object'&&typeof binding.fetch==='function') {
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
  const headers={'content-type':'application/json; charset=utf-8',...await sign(key,url.host,url.pathname,body,now())};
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
