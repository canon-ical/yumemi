// Service execution runtime for yumemi/server.
// Loads the root, resolves the actor, and interprets the Service's `step` program against a
// context providing verb staging, reads, relations, connector calls, commit (outbox), enqueue,
// reject, and finish.
//
// Generated `gen/runtime.mjs` passes per-name tables to `runtime(spec)`, injecting app-supplied
// hooks only for hand-written verbs, reads, and connectors.
//
// `spec` fields:
// - `SQL`, `c` (generated codec), `step` (framework step module)
// - `roots`: service -> `{ sql, params, values }` (`params` for `-- root:` SQL placeholders,
//   `values` for Root fields: `entity:<module>`, `phase:<module>`, `version`, `carried:<name>`;
//   the runtime appends `at` and `seed`)
// - `actors`: service -> `{ kind: 'direct' | 'sum' | 'party' | 'system' | 'any', ... }`
// - `verbs`: generated verb -> `async (input, x) => { key, params, created?, before? }`.
//   `server.verbs` entries share this table under `<service>/<name>` (`at` is request time,
//   `id` uses `x.nextId`). `lock: true` statements are placed ahead of non-lock statements in
//   the transaction. `checks: [[key, code, holes]]` run immediately after the verb via
//   `framework.require_rows`, rolling back with business failure `<code>` on 0 rows or false/NULL.
//   The table is not scoped to the calling Service so Services can import verbs from other Services.
// - `manualVerbs`: set of hand-written verb names plus app hook `stage(name, input, x)`
// - `reads`: `<service>/<name>` -> `{ key, params(input, x), decode(rows, x) }` or `{ hook }`
// - `connectors`: name -> `async (input, x)` (overridden by `state.connectors[name]` if present)
// - `folds`: kind -> `(carry, root) => payload`; `enqueues`: kind -> `(input) => payload`
// - `boundaries`: Services where commit is an interpreter boundary only (e.g. delivery consumers)
// - `relationDecoders`: Entity module -> decoder
// - `subjects`: Entity modules that become the session subject when created for the session party
// - `connectorNames`: connector key -> diagnostic label
// - `apiKeyLabel` / `claimLabel`: HMAC domain-separation labels
//
// Idempotency: when `state.idempotency` (`{party, key, hash, encode(outcome)}`) is present,
// `framework/idempotency_record` is prepended to the write transaction (after any lock statements)
// so nothing is recorded for failed/read-only requests. For ordered entities whose `order` is only
// known via `RETURNING`, a placeholder token is recorded and patched in the same transaction so
// retries always return the DB-assigned order.
//
// MCP grants: access and refresh tokens are never stored in plaintext; lookups use `SECRET_HMAC`
// digests (`yumemi.mcp.access:` / `yumemi.mcp.refresh:`). `framework/grant_resolve` returns the
// session projection plus grant metadata; `grantLive` re-validates revocation, expiry, suspension,
// `credential_floor`, and subject ownership. Access tokens last at most 1 hour (capped by grant expiry).
//
// Targets: secrets (`SECRET_HMAC`, `Sealed` keys) are read via `Target.secret`. If `state.target`
// is absent, a Workers Target is wrapped from `state.env`. App hooks receive `x.after`, `x.secret`,
// and `x.vars` alongside `x.env`. `secret.lookup(value, label)` and `x.lookup(label, value)` derive
// label-scoped `SECRET_HMAC` digests.
//
// Audit: when `framework/audit_entry` is present in `SQL`, stage rows include entry name, medium
// (`session`, `api_key`, `mcp`), and client id; otherwise `framework/audit` is used.
import * as step from '../step.mjs';
import { Page$Page } from '../page.mjs';
import { value as secretValue, labelOf as secretLabel } from '../secret_ffi.mjs';
import { encrypt as seal } from '../sealed_ffi.mjs';
import { construct, listOf } from './codec.mjs';
import { sealForOwner, openOut, canonicalKey } from './seal.mjs';
import { targetOf } from './target/env.mjs';

// Tracks whether the short-`SECRET_HMAC` warning has already been emitted in this isolate.
const shortHmac={warned:false};

export function runtime(spec) {
 const { SQL, c } = spec;
 const statement=(key,params)=>({key,sql:SQL[key],params});
 const run=(db,key,params)=>db.query(SQL[key],params,key);

 // Retry the full transaction on `40001` (serialization_failure) or `40P01` (deadlock_detected,
 // e.g. multiple lock statements acquired in different orders across composed verbs).
 async function transactionWithRetry(db,operations) {
  let attempt=0;
  while(true) {
   try { return await db.transaction(operations); }
   catch(error) {
    if((error?.code!=='40001'&&error?.code!=='40P01')||attempt++>=2) throw error;
   }
  }
 }
 function relationCapability(db,state) {
  return async (relation,keys) => {
   // Reuse the folded relation from the root query (`to_jsonb(..) AS <prop>`) when available.
   const row=state?.row;
   const folded=row&&keys.length===1?row[relation.prop]:null;
   const decodeFolded=spec.relationDecoders[relation.target];
   if(folded!=null&&decodeFolded) {
    const value=typeof folded==='string'?JSON.parse(folded):folded;
    if(String(value?.id??'')===String(keys[0])) return [decodeFolded(value)];
   }
   const key=`${relation.service}/${relation.query}`;
   const sql=SQL[key];
   if(!sql) throw new Error(`generated SQL is missing: ${key}`);
   const decode=spec.relationDecoders[relation.target];
   if(!decode) throw new Error(`decoder is missing for target ${relation.target}`);
   const rows=await db.query(sql,[JSON.stringify(keys)],key);
   return rows.map(decode);
  };
 }
 async function seededId(seed, ordinal) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(seed+':'+ordinal))).slice(0,16);
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 }
 // `env` may be a plain env or a `Target`. Keys shorter than 32 chars still run (refusing would
 // invalidate stored API key, MCP grant, and claim digests), emitting a single warning per isolate
 // with only the name and length (never the value).
 async function labeledHmac(env,label,plain) {
  const raw=await targetOf(env).secret('SECRET_HMAC');
  if(raw===null) throw new Error('HMAC key is missing');
  if(String(raw).length<32&&!shortHmac.warned) {
   shortHmac.warned=true;
   try { console.warn(JSON.stringify({component:'secret_short',name:'SECRET_HMAC',length:String(raw).length,minimum:32})); } catch {}
  }
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(raw),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(String(label)+String(plain))));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 }
 const apiKeyHmac=(env,plain)=>labeledHmac(env,spec.apiKeyLabel,plain);
 const claimHmac=(env,plain)=>labeledHmac(env,spec.claimLabel,plain);
 // `secret.lookup(value, label)` digest using `SECRET_HMAC`, newline-delimited so it cannot
 // collide with API key or claim labels (labels are dot-separated `[a-z][a-z0-9_]*`).
 const lookupHmac=(env,label,plain)=>labeledHmac(env,'yumemi.lookup\n'+label+'\n',plain);

 // ── Sessions and API keys (framework SQL) ────────────────────────────
 async function resolveSession(db,id,at) {
  if(!id) return null;
  let rows=await run(db,'framework/session_resolve_staff',[id,at,true]);
  if(rows[0]?.retry) rows=await run(db,'framework/session_resolve_staff',[id,at,false]);
  const value=rows[0]??null;
  if(value?.subject_party && value.subject_party!==value.party) throw Object.assign(new Error('forbidden'),{status:403});
  return value;
 }
 async function resolveApiKey(db,digest,at) {
  if(typeof digest!=='string'||!digest) return null;
  const rows=await run(db,'framework/api_key_resolve',[digest,at]);
  return rows[0]??null;
 }
 // ── grant(0.15.0)───────────────────────────────────────────────────
 const grantAccessLabel='yumemi.mcp.access:';
 const grantRefreshLabel='yumemi.mcp.refresh:';
 const grantAccessSeconds=3600;
 const grantHmac=(env,plain)=>labeledHmac(env,grantAccessLabel,plain);
 const grantRefreshHmac=(env,plain)=>labeledHmac(env,grantRefreshLabel,plain);
 const token=prefix=>prefix+btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const refreshShape=/^ymr_[A-Za-z0-9_-]{43}$/;
 const accessShape=/^yma_[A-Za-z0-9_-]{43}$/;
 const timeOf=value=>value instanceof Date?value.getTime():Date.parse(value);
 const accessExpiry=(at,expiresAt)=>new Date(Math.min(timeOf(at)+grantAccessSeconds*1000,timeOf(expiresAt))).toISOString();
 // Re-validate grant columns defensively in case app SQL omits a filter. `revoked_at` and
 // `credential_floor` may be NULL, but missing columns, non-boolean `suspended`, non-string
 // `subject_party`, or unparseable timestamps are always rejected.
 const grantColumns=['revoked_at','credential_floor','suspended','subject_party'];
 function grantLive(row,at) {
  if(!row||grantColumns.some(column=>!Object.hasOwn(row,column))||row.revoked_at!=null) return false;
  if(typeof row.suspended!=='boolean'||typeof row.subject_party!=='string'||typeof row.party!=='string') return false;
  const now=timeOf(at);
  if(!(timeOf(row.access_expires_at)>now)||!(timeOf(row.expires_at)>now)) return false;
  const version=Number(row.credential_version),floor=Number(row.credential_floor??0);
  return Number.isInteger(version)&&Number.isInteger(floor)&&version>=floor&&typeof row.entry==='string';
 }
 async function resolveGrant(db,digest,at) {
  if(typeof digest!=='string'||!digest) return null;
  const rows=await run(db,'framework/grant_resolve',[digest,at]);
  const value=rows[0]??null;
  if(!grantLive(value,at)) return null;
  if(value.subject_party!==value.party) throw Object.assign(new Error('forbidden'),{status:403});
  return value;
 }
 // Candidate subjects from app-supplied `framework/grant_subjects`. Filters defensively on
 // matching `party` and allowed `kinds` (`null` for `AnySubject`); includes `name` only when string.
 async function grantSubjects(db,party,kinds) {
  if(typeof party!=='string'||!party) throw new Error('invalid grant input');
  const rows=await run(db,'framework/grant_subjects',[party]);
  return rows.filter(row=>row&&row.party===party&&typeof row.kind==='string'&&row.kind&&(typeof row.id==='string'?row.id!=='':Number.isInteger(row.id))&&(!kinds||kinds.includes(row.kind)))
   .map(row=>({kind:row.kind,id:String(row.id),...(typeof row.name==='string'&&row.name?{name:row.name}:{})}));
 }
 // Issue a grant bound permanently to the chosen `(subject_kind, subject_id)`. Returns null if
 // `credential_version` is below the floor; throws if the subject does not belong to `party`.
 async function issueGrant(db,env,input,at=new Date().toISOString()) {
  const {party,entry,subject_kind,subject_id,client,credential_version,expires_at}=input??{};
  for(const value of [party,entry,subject_kind,subject_id,client]) if(typeof value!=='string'||!value) throw new Error('invalid grant input');
  if(!Number.isInteger(credential_version)||credential_version<0||!(timeOf(expires_at)>timeOf(at))) throw new Error('invalid grant input');
  if(!(await grantSubjects(db,party,[subject_kind])).some(x=>x.id===subject_id)) throw new Error('the subject does not belong to that party: '+subject_kind);
  const id=crypto.randomUUID(),access=token('yma_'),refresh=token('ymr_');
  const accessExpiresAt=accessExpiry(at,expires_at);
  const rows=await run(db,'framework/grant_issue',[id,party,entry,subject_kind,subject_id,client,credential_version,
   await grantHmac(env,access),accessExpiresAt,await grantRefreshHmac(env,refresh),new Date(timeOf(expires_at)).toISOString(),at]);
  if(!rows[0]) return null;
  return {grant:id,access_token:access,refresh_token:refresh,access_expires_at:accessExpiresAt,expires_at:new Date(timeOf(expires_at)).toISOString()};
 }
 // Rotate a refresh token once (recording its digest in `framework.grant_refresh_used`) and extend
 // grant expiry. Reusing a spent refresh token revokes the entire grant and returns null (OAuth 2.1
 // reuse detection, including concurrent duplicate refreshes).
 async function refreshGrant(db,env,refresh,expiresAt,at=new Date().toISOString()) {
  if(typeof refresh!=='string'||!refreshShape.test(refresh)||!(timeOf(expiresAt)>timeOf(at))) return null;
  const access=token('yma_'),next=token('ymr_');
  const accessExpiresAt=accessExpiry(at,expiresAt);
  const spent=await grantRefreshHmac(env,refresh);
  const rows=await run(db,'framework/grant_refresh',[spent,await grantHmac(env,access),accessExpiresAt,
   await grantRefreshHmac(env,next),new Date(timeOf(expiresAt)).toISOString(),at]);
  const row=rows[0];
  if(!row) {
   const reused=await run(db,'framework/grant_refresh_reuse',[spent,at]);
   if(reused[0]) { try { console.error(JSON.stringify({yumemi:'grant.refresh_reused',grant:reused[0].id})); } catch {} }
   return null;
  }
  return {grant:row.id,entry:row.entry,client:row.client,access_token:access,refresh_token:next,access_expires_at:accessExpiresAt,expires_at:new Date(timeOf(expiresAt)).toISOString()};
 }
 // Revoke a grant by id, access token, or refresh token (RFC 7009). Returns the revoked grant id or null.
 async function revokeGrant(db,env,value,at=new Date().toISOString(),client=null) {
  if(typeof value!=='string'||!value) return null;
  if(client!==null&&client!==undefined) {
   if(typeof client!=='string'||!client) return null;
   const key=accessShape.test(value)?await grantHmac(env,value):refreshShape.test(value)?await grantRefreshHmac(env,value):null;
   if(!key) return null;
   const rows=await run(db,'framework/grant_revoke_client',[key,at,client]);
   return rows[0]?.id??null;
  }
  const key=accessShape.test(value)?await grantHmac(env,value):refreshShape.test(value)?await grantRefreshHmac(env,value):value;
  const rows=await run(db,'framework/grant_revoke',[key,at]);
  return rows[0]?.id??null;
 }
 async function issueSession(db,party,expiresAt,version) {
  if(typeof party!=='string'||!party||!Number.isInteger(version)||version<0||!Number.isFinite(Date.parse(expiresAt))) throw new Error('invalid session input');
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  return (await run(db,'framework/session_issue',[party,id,version,expiresAt]))[0]?.id??null;
 }
 async function revokeParty(db,party,floor) {
  if(!Number.isInteger(floor)||floor<0) throw new Error('invalid floor');
  const [row]=await run(db,'framework/credential_floor',[party,floor]);
  // The floor commits before this query starts. Never merge these transactions.
  await run(db,'framework/session_revoke_party',[party,row.version]);
  return row.version;
 }

 // ── Connector diagnostics ────────────────────────────────────────────
 function safeErrorKind(cause) {
  const name=typeof cause?.name==='string'?cause.name:'';
  return new Set(['AbortError','Error','TimeoutError','TypeError']).has(name)?name:'Error';
 }
 function safeStack(cause) {
  return String(cause?.stack??'').split('\n').slice(1).flatMap(line=>{
   const match=/^\s*at\s+(?:(.*?)\s+\()?((?:file|https?):[^)\s]+|[^)\s]+):(\d+):\d+\)?$/.exec(line);
   if(!match)return [];
   const fn=/^(?:async )?[A-Za-z_$][\w.$]*$/.test(match[1]??'')?match[1]:'<anonymous>';
   const base=match[2].split(/[?#]/,1)[0].split('/').at(-1);
   const file=/^[A-Za-z0-9_.-]+\.(?:mjs|cjs|js)$/.test(base)?base:'runtime';
   return [{function:fn,file,line:Number(match[3])}];
  }).slice(0,8);
 }
 function connectorFailureDiagnostic(name,cause) {
  const connector=spec.connectorNames?.[name]??name;
  const diagnostic={component:'connector_failure',connector,name:safeErrorKind(cause),frames:safeStack(cause)};
  // Prefer numeric HTTP error status (400..599) from `cause.status`; fall back to `<name> fetch failed (NNN)`.
  const reason=/^([\w.]+) fetch failed \((\d{3})\)$/.exec(String(cause?.message??''));
  // Ignore 2xx statuses (which some AWS `read_failed` errors attach).
  const failed=value=>Number.isInteger(value)&&value>=400&&value<=599;
  const status=failed(cause?.status)?cause.status:reason&&failed(Number(reason[2]))?Number(reason[2]):null;
  if(status!==null) { diagnostic.reason='http_status'; diagnostic.status=status; }
  return diagnostic;
 }

 // ── actor ─────────────────────────────────────────────────────────────
 function subjectValue(resolved,kind) {
  if(resolved?.subject_kind!==kind) return null;
  const row=resolved?.[kind];
  return row?spec.relationDecoders[kind](row):null;
 }
 function actorFor(record,resolved,model) {
  const plan=spec.actors[record.name];
  // Records absent from the generated table (e.g. test fixtures) get an actor without a subject.
  if(!plan) return resolved?.party?{party:c.checked(c.party.parse(resolved.party))}:{};
  const party=()=>c.checked(c.party.parse(resolved?.party));
  switch(plan.kind) {
   case 'system': return plan.module.SystemActor$SystemActor();
   case 'party': return plan.module.PartyActor$PartyActor(party());
   case 'any': return plan.module.Actor$AnyActor();
   case 'direct': {
    // Subject admission runs at the HTTP entry layer; queue consumers attach their actor later.
    return subjectValue(resolved,plan.subject)??model??null;
   }
   case 'sum': {
    for(const [kind,ctor] of plan.variants) {
     const value=subjectValue(resolved,kind);
     if(value) {
      const make=construct(plan.module,ctor);
      if(!make) throw new Error('missing actor constructor: '+ctor);
      return make(value);
     }
    }
    if(plan.party&&resolved?.party) return plan.module.Actor$AuthenticatedActor(party());
    if(plan.any) return plan.module.Actor$AnyActor();
    return null;
   }
  }
  throw new Error('invalid actor plan: '+record.name);
 }

 // ── root ──────────────────────────────────────────────────────────────
 function rootParam(token,state) {
  const {args,resolved,clauses}=state;
  const [head,name,extra]=token.split(':');
  switch(head) {
   case 'clauses': return [JSON.stringify(clauses)];
   case 'party': return [resolved?.party??null];
   case 'subject': return [resolved?.subject_id??null];
   case 'arg': return [c.text(c.unwrap(args[name]))];
   case 'tag': return [c.tag(args[name])];
   case 'arg_or_subject': return [args[name]?c.text(c.unwrap(args[name])):resolved?.subject_id??null];
   case 'cursor': return spec.cursorArgs(c.unwrap(args[name]),extra);
   case 'fold': return [];
  }
  throw new Error('invalid root param: '+token);
 }
 function rootValue(token,state) {
  const {row,resolved}=state;
  const [head,name]=token.split(':');
  switch(head) {
   case 'entity': return spec.relationDecoders[name](row);
   case 'phase': return c.phase(spec.phaseModules[name],row.phase);
   case 'version': return Number(row.version??1);
   case 'carried': return spec.carried[name](state);
   case 'subject_entity': return spec.relationDecoders[name](resolved?.[name]??row);
  }
  throw new Error('invalid root value: '+token);
 }
 async function loadRoot(state) {
  const {record,resolved,db,at,seed}=state;
  const shape=spec.roots[record.name]??{sql:null,params:[],values:[]};
  let row=null;
  if(shape.sql) {
   const params=shape.params.flatMap(token=>rootParam(token,state));
   row=(await run(db,shape.sql,params))[0];
   if(!row) throw Object.assign(new Error('not_found'),{status:404});
  }
  state.row=row;
  // `fold:<read>=<column>`: root query already folded this read, so skip querying it again.
  state.folds=Object.fromEntries(shape.params.filter(token=>token.startsWith('fold:')).map(token=>token.slice(5).split('=')));
  const atValue=c.checked(c.time.datetime(at));
  const values=shape.values.map(token=>rootValue(token,{...state,row}));
  state.root=record.root.Root$Root(...values,atValue,seed);
  state.actor=actorFor(record,resolved,null);
  return state;
 }

 // ── Value encoding/decoding helpers ──────────────────────────────────
 // Encoding: apply codec `encode`, then an optional app-supplied scalar encoder.
 function encodeValue(value,scalar) {
  const raw=c.encode(value);
  const encoder=scalar&&spec.encoders?.[scalar];
  if(raw==null||!encoder) return raw;
  return encoder(raw);
 }
 // jsonb parameter: encode `None` as SQL NULL rather than JSON `null`.
 function json(value) {
  const raw=c.encode(value);
  return raw==null?null:JSON.stringify(raw);
 }
 // jsonb parameter for `List(<scalar>)`, applying any app-supplied scalar encoder to each element.
 function jsonEach(value,scalar) {
  const raw=c.encode(value);
  const encoder=spec.encoders?.[scalar];
  if(raw==null) return null;
  return JSON.stringify(encoder&&Array.isArray(raw)?raw.map(item=>item==null?item:encoder(item)):raw);
 }
 // Decoding: interpret a read's declared output shape (`out`).
 function at(row,path) { return path?row?.[path]:row; }
 function decodeItem(item,row) {
  const [head,a,b]=item;
  switch(head) {
   case 'entity': {
    // Fields whose decoder cannot be derived (e.g. vector embeddings) carry no value here.
    const decode=spec.relationDecoders[a];
    return decode?decode(at(row,b)):null;
   }
   case 'phase': return c.phase(spec.phaseModules[a],at(row,b).phase);
   case 'tuple': return a.map(part=>decodeItem(part,row));
   case 'children': return listOf((typeof row?.[b]==='string'?JSON.parse(row[b]):(row?.[b]??[])).map(r=>decodeItem(a,r)));
   case 'number': return Number(row?.[a]??0);
   case 'int': return Number(row?.[a]);
   case 'bool': return Boolean(row?.[a]);
   case 'text': return String(row?.[a]);
   case 'sum': return c.phase(spec.phaseModules[a],row?.[b]);
   case 'value': return c.parse(a,spec.decoders?.[a]?spec.decoders[a](row?.[b]):row?.[b]);
   case 'option': return c.option(row?.[b]??null,()=>decodeItem(a,row));
   // Generated row mapper for record, scalar, or tuple reads; `present` rejects NULL in non-Option list items.
   case 'row': return a(row,present);
  }
  throw new Error('invalid read shape: '+head);
 }
 function present(value,where) {
  if(value==null) throw Object.assign(new Error('read: '+where+' has a NULL item'),{nullAt:where});
  return value;
 }
 function cursorText(keyset,row) {
  return btoa(JSON.stringify(keyset.columns.map(([column,kind])=>{
   const value=row[column];
   if(value==null) return null;
   if(kind==='timestamptz') return c.timeText(value);
   if(kind==='date') return c.dateText(value).slice(0,10);
   return value;
  })));
 }
 // `size` defaults to the static keyset size, or the validated parameter value from `pageSize`.
 function decodeRows(out,rows,keyset,size=keyset?.size) {
  const [head,item]=out;
  switch(head) {
   case 'list': return listOf(rows.map(row=>decodeItem(item,row)));
   case 'option': return c.option(rows[0]??null,row=>decodeItem(item,row));
   case 'one': return decodeItem(item,rows[0]??{});
   // Single-entity read requires 1 row; 0 rows maps to 404 like a root lookup.
   case 'single': {
    if(!rows[0]) throw Object.assign(new Error('not_found'),{status:404});
    return decodeItem(item,rows[0]);
   }
   case 'page': {
    const visible=rows.slice(0,size),last=visible.at(-1);
    const cursor=rows.length>size?c.checked(c.page.cursor(cursorText(keyset,last))):null;
    return Page$Page(listOf(visible.map(row=>decodeItem(item,row))),c.option(cursor));
   }
  }
  throw new Error('invalid read out: '+head);
 }
 function cursorParams(raw,keyset) {
  const width=keyset.columns.length;
  if(raw==null) return keyset.uniform?Array(width).fill(null):[false,...Array(width).fill(null)];
  let parts;
  try {
   parts=JSON.parse(atob(c.text(c.unwrap(raw))));
   if(!Array.isArray(parts)||parts.length!==width) throw 0;
  } catch { throw Object.assign(new Error('invalid_argument'),{status:400,field:'cursor'}); }
  return keyset.uniform?parts:[true,...parts];
 }
 // Read parameter values in `args` order.
 const argValues=(entry,input)=>entry.args.length===0?[]:entry.args.length===1?[input]:[...input];
 // Page size from static keyset config or validated parameter (`LIMIT $n + 1`); values < 1 return 400.
 function pageSize(entry,input) {
  const index=entry.keyset?.sizeArg;
  if(index==null) return entry.keyset?.size;
  const size=Number(encodeValue(argValues(entry,input)[index],entry.args[index][1]));
  if(!(size>=1)) throw Object.assign(new Error('invalid_argument'),{status:400,field:entry.keyset.sizeField??'size'});
  return size;
 }
 async function readParams(entry,input,state,x) {
  const values=argValues(entry,input);
  const params=[];
  for(const [index,[kind,scalar]] of entry.args.entries()) {
   const value=values[index];
   if(kind==='cursor') params.push(...cursorParams(c.unwrap(value),entry.keyset));
   // `List(<scalar>)` parameters apply any app-supplied scalar encoder to each element.
   else if(kind==='json') params.push(scalar?jsonEach(value,scalar):json(value));
   else if(kind==='secret') {
    // Never pass raw secrets to SQL; bind only the HMAC digest and stash it in `x.memo.secret` for follow-up verbs.
    const label=secretLabel(value);
    const digest=label===null?await x.claimHmac(secretValue(value)):await x.lookup(label,secretValue(value));
    x.memo.secret=digest;
    params.push(digest);
   }
   else params.push(encodeValue(value,scalar));
  }
  for(const extra of entry.allow??[]) {
   if(extra==='clauses') params.push(JSON.stringify(state.clauses));
   if(extra==='party') params.push(state.resolved?.party??null);
   if(extra==='subject') params.push(state.resolved?.subject_id??null);
  }
  return params;
 }
 // Wraps a verb check query in `framework.require_rows`, raising `P0001` with `<code>` (business failure,
 // full rollback) if it returns 0 rows or any false/NULL value in the first column.
 function checkStatement(key,code,params) {
  const inner=String(SQL[key]??'').trim().replace(/;\s*$/,'');
  if(!inner) throw new Error('check SQL is missing: '+key);
  const sql="SELECT framework.require_rows(CASE WHEN count(*)>0 AND bool_and(to_jsonb(checked.ok) IS NOT NULL AND to_jsonb(checked.ok)<>'false'::jsonb) THEN 1 ELSE 0 END,'"+code+"')\nFROM (\n"+inner+"\n) AS checked(ok)";
  return {key,sql,params};
 }
 // Insertion index immediately after any leading lock statements.
 const afterLocks=pending=>{ const index=pending.findIndex(operation=>!operation.lock); return index<0?pending.length:index; };
 // Stages a generated verb by mapping `input` onto its SQL parameter tuple.
 async function stageVerb(name,verb,input,x) {
  const values=verb.tuple?[...input]:[input];
  let id=null;
  const params=[];
  const owned=[];
  for(const [kind,a,b] of verb.params) {
   switch(kind) {
    case 'id': id=await x.nextId(); params.push(id); break;
    case 'a': params.push(encodeValue(values[a],b)); break;
    case 'f': params.push(encodeValue(input[a],b)); break;
    case 'at': params.push(x.at); break;
    case 'ja': params.push(b?jsonEach(values[a],b):json(values[a])); break;
    case 'jf': params.push(json(input[a])); break;
    case 'sealed': {
     const kek=await x.secret(b);
     if(kek===null) throw new Error('sealing key is missing');
     const sealed=await seal(input[a],kek);
     x.memo.sealed={...x.memo.sealed,[a]:sealed};
     params.push(sealed.hex);
     break;
    }
    case 'sealed_key': params.push(x.memo.sealed?.[a]?.key_id); break;
    // Per-owner envelope sealing: wait until the row `id` is assigned, then seal after the loop.
    case 'owner_sealed': owned.push([params.length,a,b]); params.push(null); break;
    case 'from': case 'to': {
     const transition=verb.transitions[c.tag(values[a])];
     if(!transition) throw new Error('invalid transition: '+name);
     params.push(transition[kind==='from'?0:1]);
     break;
    }
    default: throw new Error('invalid verb param: '+kind);
   }
  }
  for(const [index,prop,[sealName,entity,ownerProp,ownerKind,rowKind]] of owned) {
   const sealDecl=spec.seals?.[sealName];
   if(!sealDecl||id===null) throw new Error('invalid sealed owner: '+name);
   // Canonicalize owner/row keys to DB text form to match the read-time AAD.
   const owner=canonicalKey(ownerKind,ownerProp===null?id:c.encode(input[ownerProp]));
   // Always read the KEK through the Target's `secret` capability.
   params[index]=await sealForOwner({SQL,db:x.state.unclaimedDb??x.db,t:{secret:x.secret},seal:sealDecl,entity,owner,row:canonicalKey(rowKind,id),request:input[prop]});
  }
  const out={key:verb.key,params};
  if(verb.before) out.before=verb.before.map(([key,tokens])=>({key,params:tokens.map(([kind,a,b])=>kind==='f'?encodeValue(input[a],b):encodeValue(values[a],b))}));
  if(verb.created) {
   const [module,ctor,fields,scalar,orderFill]=verb.created;
   const make=construct(spec.drafts[module],ctor);
   if(!make) throw new Error('missing draft constructor: '+module+'.'+ctor);
   out.created=make(...fields.map(field=>field==='id'?c.parse(scalar,id):field==='=order'?c.parse('order',0):input[field]));
   if(orderFill&&SQL[orderFill]) out.orderFill={key:orderFill,id};
   if(spec.subjects?.includes(module)) { out.subject=id; out.party=c.text(input.party); }
  }
  return out;
 }

 // Fallback lookup when a read is invoked by name only and appears once across the table.
 function uniqueRead(name) {
  const found=Object.keys(spec.reads).filter(key=>key.endsWith('/'+name));
  return found.length===1?spec.reads[found[0]]:undefined;
 }
 // ── ctx ───────────────────────────────────────────────────────────────
 function makeContext(state) {
  const {record,db,root,at,seed}=state;
  const pending=[];
  let committed=Boolean(state.eventId);
  let ordinal=0;
  const t=state.target??targetOf(state.env,state.execution);
  const x={c,state,at,seed,env:state.env,db,pending,statement,
   nextId:()=>seededId(seed,ordinal++),
   seededId,run:(key,params)=>run(db,key,params),
   apiKeyHmac:plain=>apiKeyHmac(t,plain),claimHmac:plain=>claimHmac(t,plain),lookup:(label,plain)=>lookupHmac(t,label,plain),
   after:work=>{ if(t.after) t.after(work); else Promise.resolve(work).catch(()=>{}); },
   secret:name=>t.secret(name),vars:name=>t.vars(name),
   memo:{}};
  const created=[];
  const ctx={pending,root,async stage(name,input) {
   if(name.startsWith('auth_task:')) {
    if(!spec.authTask) throw new Error('authTask runtime is not configured');
    return spec.authTask.stage(name.slice(10),input,x);
   }
   if(spec.manualVerbs.names.has(name)) return spec.manualVerbs.stage(name,input,x);
   const verb=spec.verbs[name];
   if(!verb) throw new Error('unregistered verb: '+name);
   const out=await stageVerb(name,verb,input,x);
   for(const before of out.before??[]) pending.push(statement(before.key,before.params));
   const operation=statement(out.key,out.params);
   if(out.created!==undefined) { operation.created=out.created; if(out.orderFill) operation.orderFill=out.orderFill; created.push(out); }
   const checks=(verb.checks??[]).map(([key,code,holes])=>checkStatement(key,code,out.params.slice(0,holes)));
   if(verb.lock) {
    operation.lock=true;
    for(const check of checks) check.lock=true;
    pending.splice(afterLocks(pending),0,operation,...checks);
   } else pending.push(operation,...checks);
   if(out.subject&&out.party===state.resolved?.party) ctx.onboard=out.subject;
   return out.created;
  },async read(name,input,owner) {
   // When the read carries its owning Service (`read_of`), look it up directly and fail rather than
   // falling back to another Service's read of the same name. Legacy name-only calls search the
   // current Service, imported aliases (`readAliases`), and then unique names across the table.
   const entry=owner?spec.reads[owner+'/'+name]
    :[record.name,...(spec.readAliases?.[record.name]??[])].map(owner=>spec.reads[owner+'/'+name]).find(Boolean)??uniqueRead(name);
   if(!entry) throw new Error('unregistered read: '+(owner??record.name)+'/'+name);
   if(entry.hook) return entry.hook(input,x);
   // Folded reads only apply to the root Service's own reads.
   const folded=!owner||owner===record.name?state.folds?.[name]:undefined;
   if(folded&&state.row) {
    const raw=state.row[folded];
    const value=typeof raw==='string'&&/^[\[{]/.test(raw)?JSON.parse(raw):raw;
    const label=entry.out[0]==='one'?entry.out[1][1]:null;
    return decodeRows(entry.out,Array.isArray(value)?value:[{[label]:value}],entry.keyset);
   }
   // Validate page size before issuing SQL so values < 1 never hit the DB.
   const size=pageSize(entry,input);
   const rows=await run(db,entry.key,await readParams(entry,input,state,x));
   // Fail explicitly if any column expected by the read decoder is missing (including `SELECT *`).
   const missing=rows.length?(entry.columns??[]).filter(column=>!(column in rows[0])):[];
   if(missing.length) {
    // Entry logs redact messages without SQLSTATE, so log the read key and missing column names here (no values).
    const message='read '+entry.key+': the row has no column '+missing.join(', ');
    try { console.error(JSON.stringify({yumemi:'read.columns',read:entry.key,missing,message})); } catch {}
    throw new Error(message);
   }
   // Scalar reads expect an exact column count; reject mismatches explicitly.
   const width=entry.width&&rows.length?Object.keys(rows[0]):null;
   if(width&&width.length!==entry.width) {
    const message='read '+entry.key+': the row has '+width.length+' columns ('+width.join(', ')+'), the read copies '+entry.width;
    try { console.error(JSON.stringify({yumemi:'read.columns',read:entry.key,columns:width,message})); } catch {}
    throw new Error(message);
   }
   // Reject NULLs in non-Option columns rather than silently coercing them to 0, "null", false, or [].
   if(entry.nonnull&&rows.length) {
    const nulls=[...new Set((entry.out[0]==='list'?rows:rows.slice(0,1)).flatMap(row=>entry.nonnull.filter(column=>
     (typeof column==='number'?Object.values(row)[column]:row[column])==null).map(column=>
     typeof column==='number'?'#'+(column+1)+' '+Object.keys(row)[column]:column)))];
    if(nulls.length) {
     const message='read '+entry.key+': the column '+nulls.join(', ')+' is NULL, the read copies it to a value that is not an Option';
     try { console.error(JSON.stringify({yumemi:'read.columns',read:entry.key,null:nulls,message})); } catch {}
     throw new Error(message);
    }
   }
   try {
    return decodeRows(entry.out,rows,entry.keyset,size);
   } catch(cause) {
    if(!cause?.nullAt) throw cause;
    const message='read '+entry.key+': the column '+cause.nullAt+' holds a NULL item, the read copies it to a value that is not an Option';
    try { console.error(JSON.stringify({yumemi:'read.columns',read:entry.key,null:[cause.nullAt],message})); } catch {}
    throw new Error(message);
   }
  },relation:relationCapability(db,state),async newId(scalar) {
   // Share the ordinal counter with verb `auto_key` (`x.nextId`) so IDs never collide.
   return c.parse(scalar,await x.nextId());
  },async call(name,input) {
   try {
    if(state.connectors?.[name]) return await state.connectors[name](input);
    const connector=spec.connectors[name];
    if(!connector) throw new Error('unregistered connector');
    return await connector(input,x);
   } catch(cause) {
    const diagnostic=connectorFailureDiagnostic(name,cause);
    try { console.error(JSON.stringify(diagnostic)); } catch {}
    throw Object.assign(new Error('upstream_unavailable',{cause}),{status:503,connector:diagnostic.connector});
   }
  },async commit(carry) {
   if(spec.boundaries.has(record.name)) {
    // The commit is an interpreter boundary only.  Recipient RPCs must run
    // before the originating outbox row is marked done; Queue retry then
    // resumes the same event after a partial delivery failure.
    committed=true;
    return true;
   }
   const parent=crypto.randomUUID(),value=c.encode(carry),fold=record.folded;
   const accepted=step.Outcome$Accepted();
   state.committedCarry=value;
   pending.push(statement('framework/outbox_parent',[parent,record.name+':1',JSON.stringify({service:record.name,carry:value,args:c.encode(state.args)}),state.eventId??null,at,!!fold]));
   if(fold) for(const kind of fold.kinds) {
    const payload=spec.folds[kind](value,root);
    pending.push(statement('framework/outbox_child',[crypto.randomUUID(),kind,JSON.stringify(payload),parent,at]));
   }
   await ctx.finish(accepted);
   committed=true;
   return false;
  },async enqueue(kind,input) {
   if(!committed) throw new Error('write connector before commit');
   const payload=spec.enqueues[kind](c.encode(input));
   await db.transaction([statement('framework/outbox_child',[crypto.randomUUID(),kind,JSON.stringify(payload),state.eventId,at])]);
  },async reject(stageRejected,outcome) {
   // Isolated transaction for rejection verbs plus any idempotency record. Queue deliveries mark
   // the outbox row done in the same transaction. Business errors (`P0001`) propagate unwrapped so
   // callers handle them normally (CAS `conflict` retries in `outbox.mjs`). Bypass blob claiming
   // (`state.unclaimedDb`) so rejected writes never mark blobs as attached.
   const isolated=makeContext({...state,db:state.unclaimedDb??state.db,eventId:state.eventId??null,seed:await seededId(state.seed,'reject')});
   try {await stageRejected(isolated);await isolated.finish(outcome);}
   catch(cause) {
    if(cause?.code==='P0001') throw cause;
    throw Object.assign(new Error('upstream_unavailable',{cause}),{status:503,connector:cause.connector??state.db?.connector??'neon'});
   }
  },async finish(outcome) {
   if(!pending.length&&!state.eventId) return;
   // Calls to `finish()` without an `outcome` skip idempotency recording.
   const keyed=state.idempotency;
   let recording=null,marks=[];
   if(keyed&&!keyed.recorded&&pending.length&&outcome!==undefined) {
    recording=await keyed.encode(outcome);
    [recording,marks]=await orderMarked(pending,keyed,outcome,recording);
    const fills=marks.map(mark=>statement(mark.operation.orderFill.key,[keyed.party,keyed.key,mark.quoted,mark.operation.orderFill.id,mark.placeholder]));
    // Insert after any leading lock statements so locks remain first in the transaction.
    pending.splice(afterLocks(pending),0,statement('framework/idempotency_record',[keyed.party,keyed.key,keyed.hash,JSON.stringify(recording),at]));
    pending.push(...fills);
   }
   if(ctx.onboard) pending.push(statement('framework/session_onboard',[state.resolved.id,state.resolved.party,ctx.onboard]));
   if(state.eventId) pending.push(statement('framework/outbox_done',[state.eventId]));
   // Use `framework/audit_entry` (with entry, medium, and client columns) when present in `SQL`.
   const audited=SQL['framework/audit_entry']!==undefined;
   for(const stage of ['entry','resolve','decode','judge','execute','commit'])
    pending.push(audited
     ?statement('framework/audit_entry',[seed,stage,record.name,state.resolved?.party??null,'ok',at,state.entry?.name??null,state.medium??null,state.client??null])
     :statement('framework/audit',[seed,stage,record.name,state.resolved?.party??null,'ok',at]));
   const result=await transactionWithRetry(db,pending);
   // Mark post-commit live signal flag once per request (persists even if a db_error hook clones `state`).
   state.afterCommit?.();
   if(spec.authTask&&SQL['framework/auth_task_claim_one']&&state.authTaskIds?.length&&t.after) {
    const ids=[...state.authTaskIds];
    state.authTaskIds.length=0;
    t.after(spec.authTask.flush({db:state.unclaimedDb??db,target:t,env:state.env,run,ids}));
   }
   for(let index=0;index<pending.length;index++) {
    const operation=pending[index],value=operation.created;
    if(!value) continue;
    const rows=Array.isArray(result?.[index])?result[index]:[];
    if(Array.isArray(value)) {
     const byId=new Map(rows.map(row=>[row.id,row]));
     for(const item of value) {
      const row=byId.get(c.text(item.id));
      if(row?.order!==undefined) item.order=c.parse('order',Number(row.order));
     }
    } else {
     const row=rows[0];
     const returned=operation.returned??created.find(entry=>entry.created===value)?.returned;
     if(returned) returned(value,row);
     else if(row?.order!==undefined&&'order' in value) value.order=c.parse('order',Number(row.order));
    }
   }
   // Record `keyed.recorded` only after commit so a retry inside an error hook still records on its
   // new transaction. Substitute the DB-assigned `order` into the cached body when returned; otherwise
   // keep the placeholder so the HTTP layer repairs it from the final response.
   if(recording) {
    let body=recording.body;
    if(marks.every(mark=>mark.value.order!==mark.original))
     for(const mark of marks) body=body.split(mark.quoted).join(JSON.stringify(c.encode(mark.value.order)));
    keyed.recorded={...recording,body};
   }
   pending.length=0;
  }};
  return ctx;
 }
 // Replaces each newly created ordered entity's `order` with a placeholder UUID token before
 // encoding the idempotency record. Uses the marked recording only when the encoded response
 // differs solely at those tokens (i.e. custom encoders did not transform `order`).
 async function orderMarked(pending,keyed,outcome,plain) {
  const marks=[];
  for(const operation of pending) {
   const value=operation.created;
   if(!operation.orderFill||!value||Array.isArray(value)||operation.returned||typeof value!=='object'||!('order' in value)) continue;
   const token='yumemi-idempotency-order:'+crypto.randomUUID();
   marks.push({operation,value,original:value.order,token,quoted:JSON.stringify(token),placeholder:JSON.stringify(c.encode(value.order))});
  }
  if(!marks.length) return [plain,[]];
  let marked=null;
  for(const mark of marks) mark.value.order=mark.token;
  try { marked=await keyed.encode(outcome); } catch(_error) { marked=null; }
  finally { for(const mark of marks) mark.value.order=mark.original; }
  if(!marked||marked.status!==plain.status||typeof marked.body!=='string') return [plain,[]];
  const shown=marks.filter(mark=>marked.body.includes(mark.quoted));
  let back=marked.body;
  for(const mark of marks) back=back.split(mark.quoted).join(mark.placeholder);
  if(!shown.length||back!==plain.body) return [plain,[]];
  return [marked,shown];
 }
 async function invoke(state) {
  await loadRoot(state);
  const context=makeContext(state);
  const outcome=await step.interpret(state.record.module.logic(state.actor,state.root,state.args),context);
  // Open `Sealed(String, OwnerKey)` values only for authorized read Services (at least one
  // allow clause). Writes, direct internal calls without clauses, and Fail/Accepted outcomes
  // leave sealed fields closed (serialized as null).
  if(spec.seals&&c.tag(state.record.module.effect)==='read'&&Array.isArray(state.clauses)&&state.clauses.length
   &&!step.Outcome$isFail(outcome)&&!step.Outcome$isAccepted(outcome))
   await openOut({SQL,db:state.unclaimedDb??state.db,t:targetOf(state.target??state.env,state.execution),seals:spec.seals},outcome);
  return outcome;
 }
 return {statement,run,step,seededId,labeledHmac,apiKeyHmac,claimHmac,resolveSession,resolveApiKey,issueSession,revokeParty,
  grantHmac,resolveGrant,grantSubjects,issueGrant,refreshGrant,revokeGrant,
  connectorFailureDiagnostic,actorFor,loadRoot,makeContext,invoke};
}
