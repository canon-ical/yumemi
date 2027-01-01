// HTTP entry check pipeline (stages 1–10) for yumemi/server:
// host -> route -> origin -> browser -> admit -> resolve -> subject -> decode -> judge -> execute.
// Generated `gen/entry/http.gleam` calls each stage in order using tables from `gen/http_runtime.mjs`.
//
// `spec` fields:
// - `registry`, `attached`, `c` (generated codec), `runtime` (`resolveSession`, `resolveApiKey`,
//   `apiKeyHmac`, `invoke`, `run`, `step`), `entryCredential` (`yumemi/entry` `credential`)
// - `hosts`: entry name -> env variable name (`WWW_HOST`), read via `t.vars`
// - `args`: Service -> `[[field, typeSpec]]` (see `decodeArg` for vocabulary)
// - `modules`: enum module name -> JS module namespace
// - `phaseGates`: rootless Services gated by subject phase -> allowed phase names
// - `accepted`: Service -> field name in Accepted responses (root entity id)
// - `roles`: attached endpoint name -> role tags (`read_session`, `switch_subject`, `tail_path`,
//   `declare:<kind>`, `needs_declared:<kind>`)
// - `browserCookie`: signed browser cookie config (`{cookie, binding, maxAgeDays, declarations}`),
//   or null. Each declaration may specify `consent` (`ConsentDeclaration`); for signed-in browser
//   requests, consented declarations are resolved solely from account consents (`consentDeclared`)
//   and baked back into the cookie on `read_session`.
// - `pageviews`: entry name -> pageview tracking config (`{only, fields, sink}`) at `<prefix>/_yumemi/pageviews`
// - `subjectFree`: Services exempt from the entry's subject-set check (used before switching subjects)
// - `idempotencyOff`: Services that bypass idempotency lookup/recording (`Idempotent(enabled: False)`)
// - `origins`: entry name -> env variable name (`Origins`), comma/whitespace-separated origins (or hosts)
//   checked instead of all app hosts; missing/empty rejects all writes (fail closed)
// - `failures`: `{status, services, constraints}` mapping business failure codes to HTTP statuses and
//   PostgreSQL SQLSTATE 23 constraint names to business failure codes
// - `hooks`: optional app hooks (`consent_bake(s, kinds)` can return false to skip baking a declaration)
// - `challenge`: human verification config (`{field, secret, provider}` for `turnstile` / `recaptcha`).
//   For `Challenged(action)` Services, strips `field` before decoding/logging and verifies it against
//   siteverify after idempotency replay and before execution. Invalid tokens/action/hostname/score return
//   400 `invalid_argument`; provider/secret/network failures fail closed with 503 `upstream_unavailable`
//   (connector `'challenge'`). Public test keys are accepted only when `YUMEMI_CHALLENGE_TEST=1` is set
//   (logging `challenge.test_key`); otherwise they fail closed with 503.
// - `quotas`: `[{name, services, party, browser, zone}]` calendar-day request quotas counted via
//   `framework/counter_take` outside the Service transaction (`p:<party>` or `b:<id>`). Exceeding the
//   limit or having neither party nor browser marker returns 429 `quota_exceeded`. 5xx outcomes and
//   idempotency replays decrement the count back by 1; 4xx business failures do not.
//
// Pageview sink Services (`pageviews.*.sink.service`) are excluded from `routesFor` and invoked only
// by the pageview endpoint.
//
// Idempotency: write Services carrying `Idempotency-Key` check `framework.idempotency` by `(party, key)`.
// Matching `request_hash` replays the stored response; mismatched body returns 409 `idempotency_conflict`.
// Hashes use HMAC-SHA256 under `IDEMPOTENCY_HASH_KEY` (prefixed `h1:`); missing/short keys fail closed
// with 503. Comparison also accepts `_PREVIOUS` during rotation and legacy unprefixed SHA-256 rows.
//
// Live signals: read Services listed in `live` attach `x-yumemi-live` when a destination applies;
// committed write Services publish signals post-commit via `t.after` and `t.signal`.
// `GET <prefix>/_yumemi/live` validates upgrade, key, Origin, and token before forwarding to the target.
//
// MCP: `SessionMcp` entries serve stateless Streamable HTTP at `<prefix>/_yumemi/mcp` (`mcp.mjs`),
// handling stages 2/3/5/6 directly via Bearer grants while reusing HTTP stages 7–10 (`subject`,
// `decode`, `judge`, `execute`).
//
// Targets: secrets, background work (`after`), rate limits, signals, and non-secret env vars (`t.vars`)
// are read through `s.target` (`targetIn(s)`), wrapping `s.env`/`s.execution` when omitted.
import * as framework_entry from '../entry.mjs';
import { Credential$isApiKey, Credential$ApiKey$per_minute, Subjects$isAnySubject, Subjects$isSubjects, Subjects$Subjects$0 } from '../entry.mjs';
import { Requirement$isDeclared, Requirement$Declared$kind, Requirement$isChallenged, Requirement$Challenged$action, Requirement$isConsented, Requirement$Consented$kind, Requirement$isConsentedFor, Requirement$ConsentedFor$kind, Requirement$ConsentedFor$subject } from '../require.mjs';
import { arrayOf, construct, field0, listOf } from './codec.mjs';
import * as mcp from './mcp.mjs';
import * as color from '../front/color.mjs';
import * as live from './live.mjs';
import { targetOf } from './target/env.mjs';
import { takeCount, giveCount, dayStart } from './counter.mjs';
import { mediaPath, partPath, storeOf, guarded, portBlobs, claimBlobs, declareSweep, validKey, verifyPart } from './blobs.mjs';
import { cacheOf, transformOf, edgeTag, edgePaths, edgeVersion, edgeId } from './edge.mjs';
import { Outcome$isFail, Outcome$Fail$0, Outcome$isAccepted, Outcome$Done$0 } from '../step.mjs';
import { Option$Some, Option$None } from '../../../gleam_stdlib/gleam/option.mjs';
import { Result$Ok, Result$Error, Result$isError, Result$Error$0 } from '../../gleam.mjs';

// Env variable names for `request_hash` HMAC keys (implicit, like `IDEMPOTENCY_RETENTION_HOURS`).
const idempotencyHashKey='IDEMPOTENCY_HASH_KEY';
const idempotencyHashKeyPrevious='IDEMPOTENCY_HASH_KEY_PREVIOUS';
// Minimum key length (chars) for idempotency hash and browser signing keys; shorter keys fail closed.
const idempotencyHashKeyMin=32;
const browserKeyMin=32;
// Cache of imported CryptoKey promises keyed by raw secret (kept small across rotations).
const idempotencyHashKeys=new Map();

// Lazily wrap `env`/`execution` into a `Target` when a stage is invoked directly (e.g. ports or tests).
const targetIn=s=>s.target??=targetOf(s.env,s.execution,{rateLimiter:s.rateLimiter});
// Non-secret env vars via `t.vars`; `ISOLATE_MARKER` is an opt-in test header flag.
const varsOf=(s,name)=>targetIn(s).vars(name);
const isolateMarked=s=>varsOf(s,'ISOLATE_MARKER')==='1';

// Validates that `cookieDomain` is `authHost` or a parent domain in `OwnHost` mode.
// Rejects IP literals, empty strings, leading/trailing dots, ports/paths/whitespace, unrelated domains, and suffix spoofing.
export function validOwnHostCookieDomain(authHost, cookieDomain) {
 if(typeof authHost!=='string'||typeof cookieDomain!=='string') return false;
 const host=authHost.trim().toLowerCase();
 const domain=cookieDomain.trim().toLowerCase();
 if(!host||!domain) return false;
 if(/[:/\s]/.test(host)||/[:/\s]/.test(domain)) return false;
 if(host.startsWith('.')||host.endsWith('.')||domain.startsWith('.')||domain.endsWith('.')) return false;
 if(/^\d+(?:\.\d+){3}$/.test(host)||/^\d+(?:\.\d+){3}$/.test(domain)) return false;
 return host===domain||host.endsWith('.'+domain);
}

export function http(spec) {
 const { c, registry, attached } = spec;
 const hook=(name)=>spec.hooks?.[name];
 const encoder=new TextEncoder();
 const cookieSeconds=(spec.sessionDays??30)*86400;
 const cookieDomainEnv=spec.cookieDomainEnv===undefined?'COOKIE_DOMAIN':spec.cookieDomainEnv;
 const bc=spec.browserCookie??null;
 const browserSeconds=(bc?.maxAgeDays??0)*86400;
 const roleOf=(name,role)=>(spec.roles?.[name]??[]).includes(role);
 // Kinds registered for `declare:<kind>` / `needs_declared:<kind>`.
 const roleKinds=(name,role)=>(spec.roles?.[name]??[]).filter(x=>x.startsWith(role+':')).map(x=>x.slice(role.length+1));
 const maxBlobBytes=20*1024*1024;
 // Media blob store/access config (`server.blobs`); null disables media routes, claims, and sweeping.
 const blobs=spec.blobs??null;
 if(blobs) declareSweep(blobs,spec.runtime.run);
 function domainAttr(envOrTarget) {
  if(cookieDomainEnv===null) return '';
  const domain=targetOf(envOrTarget).vars(cookieDomainEnv);
  return typeof domain==='string'&&domain?` Domain=${domain};`:'';
 }
 // `env` may be a plain env or a `Target`. Omits `Domain` when `COOKIE_DOMAIN` is unset, empty, or HostOnly (null).
 function sessionCookie(id,env,clear=false) {
  return `session=${id}; Path=/;${domainAttr(env)} HttpOnly; Secure; SameSite=Lax; Max-Age=${clear?0:cookieSeconds}`;
 }
 function cookies(header) {
  return Object.fromEntries((header??'').split(';').map(s=>s.trim()).filter(Boolean).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)];}));
 }
 const base64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const bytes=raw=>Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0));
 // Browser cookie signing key via `t.secret`; missing or <32-char keys throw (503 on sign, ignored on verify).
 async function browserKey(env) {
  const value=await targetOf(env).secret(bc.binding);
  if(value===null) throw Object.assign(new Error('browser key is missing'),{browserKey:'absent'});
  if(value.length<browserKeyMin) throw Object.assign(new Error('browser key is too short'),{browserKey:'short'});
  return crypto.subtle.importKey('raw',encoder.encode(value),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 }
 // Payload is `{id, <claim>: timestamp, ...}`; `claims` maps declaration claim names to timestamps.
 async function signBrowser(env,id,claims={}) {
  if(!bc) throw new Error('there is no browser declaration');
  const payload=base64(encoder.encode(JSON.stringify({id,...claims})));
  let key;
  // Log missing/short key reason and binding name without exposing key material.
  try { key=await browserKey(env); }
  catch(error) {
   if(error?.browserKey) try { console.error(JSON.stringify({yumemi:'browser.key_missing',binding:bc.binding,reason:error.browserKey})); } catch {}
   throw error;
  }
  return payload+'.'+base64(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(payload))));
 }
 // Returns `{id, claims, declared}` when the signature and `id` are valid.
 // Expired or future-dated declaration timestamps are treated as undeclared even if the cookie is still valid.
 async function verifyBrowser(env,raw,at) {
  if(!raw||!bc) return null;
  try {
   const [payload,signature,extra]=raw.split('.');
   if(extra!==undefined||!signature||!await crypto.subtle.verify('HMAC',await browserKey(env),bytes(signature),encoder.encode(payload))) return null;
   const value=JSON.parse(new TextDecoder().decode(bytes(payload)));
   if(!value||typeof value!=='object'||!/^[0-9a-f]{32}$/.test(value.id)) return null;
   const now=Date.parse(at),claims={},declared={};
   for(const d of bc.declarations??[]) {
    const time=typeof value[d.claim]==='string'?Date.parse(value[d.claim]):NaN;
    if(!Number.isFinite(time)||time>now) continue;
    claims[d.claim]=value[d.claim];
    if(now-time<=d.maxAgeDays*86400*1000) declared[d.kind]=true;
   }
   return {id:value.id,claims,declared};
  } catch { return null; }
 }
 const newBrowserId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
 function browserSetCookie(s,signed) {
  return `${bc.cookie}=${signed}; Path=/;${domainAttr(targetIn(s))} HttpOnly; Secure; SameSite=Lax; Max-Age=${browserSeconds}`;
 }
 const declaredOf=s=>s.browser?.declared??{};
 const credentialOf=entry=>entry?(spec.entryCredential??framework_entry.credential)(entry):null;
 // True when the entry exposes an MCP endpoint (`credential: SessionMcp`); HTTP behaves like a Session entry.
 const isMcpEntry=entry=>Boolean(entry)&&(spec.entryMcp??framework_entry.mcp)(entry);
 function isApiKeyEntry(entry) {
  const value=credentialOf(entry);
  return value!==null&&c.tag(value)==='api_key';
 }
 function apiKeyLimit(entry) {
  const value=credentialOf(entry);
  return Number(Credential$isApiKey(value)?Credential$ApiKey$per_minute(value):(value?.per_minute??0));
 }
 // Extra JSON fields included for `declaration_missing`, `consent_missing`, and `quota_exceeded`.
 const fail=(message,status,field,detail)=>{throw Object.assign(new Error(message),{status,field,detail});};
 const invalid=field=>fail('invalid_argument',400,field);
 async function applyApiRateLimit(s) {
  const limit=apiKeyLimit(s.entry);
  if(!Number.isFinite(limit)||limit<=0) return;
  let allowed;
  try { allowed=await targetIn(s).limit('api_key',s.apiKeyDigest,limit); }
  catch(error) { throw Object.assign(new Error('upstream_unavailable',{cause:error}),{status:503,connector:'rate_limit'}); }
  if(!allowed) fail('rate_limited',429);
 }

 // ── Argument decoding vocabulary ─────────────────────────────────────
 // Supported specs: `['scalar', name]`, `['int', name]`, `['bool']`, `['integer']`, `['float']`,
 // `['date' | 'datetime' | 'time']`, `['blob']`, `['cursor']`, `['key']`, `['color']`,
 // `['enum', module, values]`, `['option', type]`, `['list', type]`, `['text']`,
 // `['hook', name]`, and `['record', module, ctor, [[field, type], ...]]` (nested errors report `field.subfield`).
 // Services listed in `emptyIsNone` treat `''` as `None` for `Option(_)` fields (including nested records).
 function integerRaw(raw,field) {
  const value=typeof raw==='number'?raw:typeof raw==='string'&&/^-?(?:0|[1-9][0-9]*)$/.test(raw)?Number(raw):NaN;
  if(!Number.isSafeInteger(value)) invalid(field);
  return value;
 }
 // GET query parameters arrive as strings: parse `bool`, `float`, and JSON-encoded records/lists accordingly.
 // Request body fields retain their native JSON types.
 function hasRecord(type) {
  return type[0]==='record'||((type[0]==='option'||type[0]==='list')&&hasRecord(type[1]));
 }
 function queryRaw(type,raw) {
  if(typeof raw!=='string') return raw;
  const head=type[0]==='option'?type[1][0]:type[0];
  // Records (and lists containing records) carry JSON text in query parameters; unparseable text fails in decode.
  if(head==='record'||(head==='list'&&hasRecord(type[0]==='option'?type[1][1]:type[1]))) {
   try { return JSON.parse(raw); } catch { return raw; }
  }
  if(head==='bool') return raw==='true'?true:raw==='false'?false:raw;
  if(head==='float'&&/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][-+]?[0-9]+)?$/.test(raw)) return Number(raw);
  return raw;
 }
 function decodeArg(type,raw,field,s,empty=false) {
  const [head,a,b,d]=type;
  switch(head) {
   case 'option': return raw===undefined||raw===null||(empty&&raw==='')?Option$None():Option$Some(decodeArg(a,raw,field,s,empty));
   case 'list': if(!Array.isArray(raw)) invalid(field); return listOf(raw.map(item=>decodeArg(a,item,field,s,empty)));
   case 'record': {
    if(raw===null||typeof raw!=='object'||Array.isArray(raw)) invalid(field);
    const make=construct(spec.modules[a],b);
    if(!make) invalid(field);
    return make(...d.map(([key,item])=>{
     try { return decodeArg(item,raw[key],field+'.'+key,s,empty); }
     // Replace scalar name set by `c.parse` with the dotted field path before marking as nested.
     catch(error) { if(error.message==='invalid_argument'&&!error.nested) { error.field=field+'.'+key; error.nested=true; } throw error; }
    }));
   }
   case 'scalar': if(typeof raw!=='string') invalid(field); return c.parse(a,raw);
   case 'int': return c.checked(c.scalar[a].parse(integerRaw(raw,field)),field);
   case 'integer': return integerRaw(raw,field);
   case 'float': if(typeof raw!=='number') invalid(field); return raw;
   case 'bool': if(typeof raw!=='boolean') invalid(field); return raw;
   case 'text': if(typeof raw!=='string') invalid(field); return raw;
   case 'date': if(typeof raw!=='string') invalid(field); return c.checked(c.time.date(raw),field);
   case 'datetime': if(typeof raw!=='string') invalid(field); return c.checked(c.time.datetime(raw),field);
   case 'time': if(typeof raw!=='string') invalid(field); return c.checked(c.time.time(raw),field);
   case 'blob': {
    if(typeof raw!=='string') invalid(field);
    const value=c.checked(c.blob.parse(raw),field);
    // Record blob keys so write transactions can claim them atomically.
    if(blobs&&s) (s.blobKeys??=[]).push(raw);
    return value;
   }
   case 'cursor': if(typeof raw!=='string') invalid(field); return c.checked(c.page.cursor(raw),field);
   case 'key': if(typeof raw!=='string'||!raw) invalid(field); return c.er.key(raw);
   case 'color': if(typeof raw!=='string') invalid(field); return c.checked(color.parse(raw),field);
   case 'enum': {
    if(typeof raw!=='string'||!b.includes(raw)) invalid(field);
    const name=raw.split('_').map(x=>x.slice(0,1).toUpperCase()+x.slice(1)).join('');
    const make=construct(spec.modules[a],name);
    if(!make) invalid(field);
    return make();
   }
   case 'hook': {
    const decode=hook(a);
    if(!decode) throw new Error('arg decoder hook is missing: '+a);
    return decode(raw,{c,s,fail,invalid,decodeArg:(t,r)=>decodeArg(t,r,field,s,empty)});
   }
  }
  throw new Error('invalid arg type: '+head);
 }
 function decodeArgs(record,raw,s) {
  // Records absent from `spec.args` (e.g. test fixtures) decode fields by matching scalar names or as text.
  const types=spec.args[record.name]??record.args??(record.fields??[]).map(key=>[key,c.scalar[key]?['scalar',key]:['text']]);
  const before=hook('args_before');
  if(before) before(record.name,raw,{c,s,fail,invalid});
  const empty=(spec.emptyIsNone??[]).includes(record.name);
  return types.map(([key,type])=>{
   try { return decodeArg(type,s.queryKeys?.has(key)?queryRaw(type,raw[key]):raw[key],key,s,empty); }
   catch(error) { if(error.message==='invalid_argument'&&!error.nested) error.field=key; throw error; }
  });
 }

 // ── Responses ────────────────────────────────────────────────────────
 function response(s,body,status=200) {
  const headers=new Headers({'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-control-path':s.trace.join(',')});
  if(status===401) headers.set('www-authenticate','Bearer');
  for(const cookie of s.setCookies) headers.append('set-cookie',cookie);
  if(isolateMarked(s)) headers.set('x-isolate-marker',String(s.invocation??1));
  if(s.liveToken&&status===200) headers.set(live.header,s.liveToken);
  return new Response(JSON.stringify(body??null),{status,headers});
 }
 function emptyResponse(s,status=202) {
  const headers=new Headers({'cache-control':'no-store','x-control-path':s.trace.join(',')});
  for(const cookie of s.setCookies) headers.append('set-cookie',cookie);
  if(isolateMarked(s)) headers.set('x-isolate-marker',String(s.invocation??1));
  return new Response(null,{status,headers});
 }
 function apiEncode(name,value) {
  const encoded=c.encode(value);
  return hook('api_encode')?.(name,encoded)??encoded;
 }
 // Safe own-property lookup for declared failure codes (avoids hitting `Object.prototype` keys).
 const own=(table,key)=>table&&typeof key==='string'&&Object.hasOwn(table,key)?table[key]:undefined;
 function failureStatus(service,code) {
  return own(own(spec.failures?.services,service),code)??own(spec.failures?.status,code)??hook('failure_status')?.(service,code)??422;
 }
 const allowed=['not_found','forbidden','unauthorized','rate_limited','quota_exceeded','suspended','declaration_missing','consent_missing','invalid_argument','conflict'];
 function failure(s,error) {
  // Pageview endpoints always reply with empty 202 regardless of errors; log unexpected failures only.
  if(s.pageview) { pageviewLog(s,error); return emptyResponse(s,202); }
  // WebSocket entry turns 4xx gate errors into 403 plus a log line; 5xx falls through below.
  if(s.live&&error?.status!==undefined&&error.status<500) return liveRefused(s,error.message);
  if(error.connector) return response(s,{code:'upstream_unavailable',connector:error.connector},503);
  // Map PostgreSQL constraint violations (SQLSTATE 23xxx) to declared business failure codes before app hooks.
  const mapped=typeof error?.code==='string'&&error.code.startsWith('23')?own(spec.failures?.constraints,error.constraint):undefined;
  if(mapped) return response(s,{code:mapped},failureStatus(s.record?.name,mapped));
  const custom=hook('failure')?.(s,error,{response});
  if(custom) return custom;
  // Expose snake_case names for business failures (422/400 or PostgreSQL `P0001`); collapse others to `unavailable`.
  const business=typeof error.message==='string'&&/^[a-z][a-z0-9_]*$/.test(error.message)&&(error.status===422||error.status===400||error.code==='P0001');
  const name=allowed.includes(error.message)||business?error.message:'unavailable';
  const detail=name==='declaration_missing'||name==='consent_missing'||name==='quota_exceeded'?(error.detail??{}):{};
  // Look up declared failure status for `P0001` business failures unless an explicit status was already attached.
  const status=error.status??(name==='unavailable'?503:error.code==='P0001'?failureStatus(s.record?.name,name):422);
  if(name==='unavailable'&&status>=500) unavailableLog(s,error);
  return response(s,{code:name,...(name==='invalid_argument'?{field:error.field??'body'}:{}),...detail},status);
 }
 // Log metadata for 503 `unavailable` errors without leaking data values. Only include `message` for
 // SQLSTATE classes whose text never embeds input values (omitting 22xxx data exceptions and JS parse
 // errors) or codec `unnamed_type` (which names only the class and field names).
 const quietSqlstate=/^(08|23|25|40|42|53|54|57)[0-9A-Z]{3}$/;
 const quietCodes=new Set(['unnamed_type']);
 function unavailableLog(s,error) {
  try {
   const code=typeof error?.code==='string'?error.code:null;
   console.error(JSON.stringify({yumemi:'request.unavailable',service:s.record?.name??null,code:error?.code??null,
    constraint:error?.constraint??null,table:error?.table??null,column:error?.column??null,name:error?.name??null,
    message:code&&(quietSqlstate.test(code)||quietCodes.has(code))?String(error?.message??'').slice(0,500):null}));
  } catch {}
 }
 function failed(s,outcome) {
  const code=c.tag(Outcome$Fail$0(outcome));
  const encoded=apiEncode(s.record.name,Outcome$Fail$0(outcome));
  return response(s,{...(typeof encoded==='object'&&encoded?encoded:{}),code},failureStatus(s.record.name,code));
 }
 function outcomeResponse(s,outcome) {
  const custom=hook('respond')?.(s,outcome,{response,emptyResponse,c});
  if(custom) return custom;
  if(Outcome$isFail(outcome)) return failed(s,outcome);
  if(Outcome$isAccepted(outcome)) return response(s,{[spec.accepted[s.record.name]??'id']:c.text(s.args.id)},202);
  return response(s,apiEncode(s.record.name,Outcome$Done$0(outcome)));
 }

 const check=(stage,number,fn)=>async s=>{
  s.trace.push(stage+':'+number);
  try { await fn(s);return s.earlyResponse?Result$Error(s.earlyResponse):Result$Ok(s); } catch(error) {return Result$Error(failure(s,error));}
 };
 async function host(input,entries) {
  const s={...input,entries:arrayOf(entries),trace:[],setCookies:[],at:input.at??new Date().toISOString(),seed:crypto.randomUUID()};
  return check('entry',1,s=>{
   s.url=new URL(s.request.url);
   // Look up `spec.hosts` by entry name (not Host variant name). Entries with no Host variants
   // are omitted from both matching and default Origin checks.
   const hostFor=entry=>{
    const variable=arrayOf(entry.hosts).length?spec.hosts[entry.name]:undefined;
    return variable?varsOf(s,variable):undefined;
   };
   s.hosts=s.entries.map(hostFor).filter(Boolean);
   s.entry=s.entries.find(e=>hostFor(e)===s.url.host);
   if(!s.entry) fail('not_found',404);
   s.cookies=cookies(s.request.headers.get('cookie'));
  })(s);
 }
 // Shared route candidate list for HTTP matching and MCP `tools/list` / `tools/call`:
 // excludes System and pageview-sink Services, matches credential medium, respects `ReadOnly`,
 // and sorts by descending static path depth.
 const targets=new Map([...registry,...attached].map(r=>[r.name,r]));
 const depth=r=>r.path.split('/').filter(x=>x&&!x.startsWith(':')).length;
 // Pageview sink Services are callable only via the pageview endpoint, never as HTTP routes or MCP tools.
 const countedOnly=new Set(Object.values(spec.pageviews??{}).filter(p=>p?.sink?.type==='service').map(p=>p.sink.service));
 function routesFor(entry) {
  const apiEntry=isApiKeyEntry(entry);
  const readOnly=c.tag(entry.services)==='read_only';
  // Exclude pathless (`Internal`) routes before sorting by `depth`.
  return [...registry.filter(r=>!r.module||!arrayOf(r.module.service.allow).some(x=>c.tag(x.who)==='system')).filter(r=>!countedOnly.has(r.target??r.name)),...attached]
   .filter(r=>typeof r.path==='string')
   .filter(r=>apiEntry===(r.credential==='api_key'))
   .filter(r=>!readOnly||(r.module?c.tag(r.module.effect)==='read':r.method==='GET'))
   .sort((a,b)=>depth(b)-depth(a));
 }
 // Alias routes (`target` set) overlay route fields onto the target Service record.
 const routeRecord=r=>{
  if(!r.target) return r;
  const target=targets.get(r.target);
  return {...target,...r,name:target.name,routeName:r.name};
 };
 const route=check('entry',2,async s=>{
  // Pageview ingestion endpoint (`POST <prefix>/_yumemi/pageviews`).
  const counted=spec.pageviews?.[s.entry.name];
  if(counted&&s.request.method==='POST'&&s.url.pathname===s.entry.prefix+'/_yumemi/pageviews') {
   s.pageview=counted;
   s.record={name:'_yumemi_pageviews',method:'POST',path:s.url.pathname,who:'anyone'};
   s.pathArgs={};
   return;
  }
  // Live WebSocket endpoint (`GET <prefix>/_yumemi/live`), unavailable on API key entries.
  // Lambda `$connect` events carry no path, so `signal.connecting === true` routes directly here.
  const connecting=targetIn(s).signal?.connecting===true;
  if(s.request.method==='GET'&&(connecting||s.url.pathname===s.entry.prefix+'/_yumemi/live')&&!isApiKeyEntry(s.entry)) {
   s.live=true;
   s.record={name:'_yumemi_live',method:'GET',path:s.url.pathname,who:'anyone'};
   s.pathArgs={};
   return;
  }
  if(connecting) fail('not_found',404);
  // Media read endpoint (`GET`/`HEAD <prefix>/_yumemi/media/<kind>/<id>/<key>`) for `server.blobs`.
  // Resolves to the backing read Service so normal entry, phase, declaration, consent, judge, and
  // quota checks run identically. Undecodable paths return 404 to avoid leaking existence.
  if(blobs&&['GET','HEAD'].includes(s.request.method)&&s.url.pathname.startsWith(s.entry.prefix+mediaPath)) {
   const match=/^([^/]+)\/([^/]+)\/(.+)$/.exec(s.url.pathname.slice((s.entry.prefix+mediaPath).length));
   let parts=null;
   try { parts=match&&match.slice(1).map(decodeURIComponent); } catch {}
   if(!parts) fail('not_found',404);
   const access=blobs.access.find(a=>a.kind===parts[0]);
   const record=access&&routesFor(s.entry).find(r=>r.name===access.service&&r.module&&!r.target);
   const types=record&&(spec.args[record.name]??record.args??[]);
   if(!record||c.tag(record.module.effect)!=='read'||!types.length||!validKey(parts[2])||hook('route_skip')?.(record,s)) fail('not_found',404);
   // Optional `?v=<name>` variant selection when `server.edge` is declared; unknown names return 404.
   const edge=blobs.edge??null;
   let variant=null;
   if(edge&&s.url.searchParams.has('v')) {
    const name=s.url.searchParams.get('v');
    if(!Object.hasOwn(edge.variants,name)) fail('not_found',404);
    variant={name,...edge.variants[name]};
   }
   // Canonicalize `id` so edge cache keys, tags, and purges match; track whether the request path was already canonical.
   const id=edgeId(blobs.access,parts[0],parts[1]);
   s.media={access,key:parts[2],kind:parts[0],id,variant,canonical:match[1]===encodeURIComponent(parts[0])&&match[2]===encodeURIComponent(id)};
   s.record=record;
   s.pathArgs={[types[0][0]]:match[2]};
   // Edge cache lookup (only public anonymous-readable entries are ever stored; skip Range requests).
   if(edge?.cache&&!s.request.headers.has('range')) s.earlyResponse=await edgeHit(s);
   return;
  }
  // Multipart part upload endpoint (`PUT <prefix>/_yumemi/blobs/part?t=<token>`) authenticated by the upload token.
  if(blobs&&s.request.method==='PUT'&&s.url.pathname===s.entry.prefix+partPath) {
   s.blobPart=true;
   s.record={name:'_yumemi_blob_part',method:'PUT',path:s.url.pathname,who:'anyone'};
   s.pathArgs={};
   return;
  }
  // MCP endpoint: handles credential stages 5–6 locally and delegates tool calls to stages 7–10.
  if(isMcpEntry(s.entry)&&(s.url.pathname===s.entry.prefix+mcp.path||s.url.pathname===s.entry.prefix+mcp.path+'/metadata')) {
   s.earlyResponse=await mcpEndpoint(s);
   return;
  }
  for(const r of routesFor(s.entry)) {
   const tail=roleOf(r.name,'tail_path');
   if(tail ? !['GET','HEAD'].includes(s.request.method) : r.method!==s.request.method) continue;
   const names=[];
   // `tail_path` lets the final parameter match the remainder including slashes (`/media/:key`).
   const pattern='^'+r.path.replace(/:([a-z_]+)/g,(m,name,at,path)=>{names.push(name);return tail&&at+m.length===path.length?'(.+)':'([^/]+)';})+'$';
   const match=s.url.pathname.match(new RegExp(pattern));
   if(match) {
    if(hook('route_skip')?.(r,s)) continue;
    s.record=routeRecord(r);
    s.pathArgs=Object.fromEntries(names.map((n,i)=>[n,match[i+1]]));return;
   }
  }
  fail('not_found',404);
 });
 // Declared `Origins` list for the entry (normalized via `URL.origin`); empty env fails closed.
 function entryOrigins(s) {
  const variable=s.entry?spec.origins?.[s.entry.name]:undefined;
  if(!variable) return null;
  return (varsOf(s,variable)??'').split(/[\s,]+/).filter(Boolean).map(item=>originOf(/^https?:\/\//i.test(item)?item:'https://'+item)).filter(Boolean);
 }
 // Returns normalized `URL.origin` for http/https origins, or null for invalid / opaque `null` origins.
 function originOf(value) {
  if(typeof value!=='string'||!value) return null;
  try { const url=new URL(value); return /^https?:$/.test(url.protocol)?url.origin:null; } catch { return null; }
 }
 // Checks whether the request Origin matches `allowed`; optionally logs `origin.refused` on mismatch.
 function declaredOriginPasses(s,allowed,log) {
  const raw=s.request.headers.get('origin');
  const found=originOf(raw);
  if(found&&allowed.includes(found)) return true;
  if(log) try { console.error(JSON.stringify({yumemi:'origin.refused',entry:s.entry?.name??null,origin:originLogged(s)})); } catch {}
  return false;
 }
 // Origin value for logs (truncated to 200 chars, or null).
 function originLogged(s) {
  const raw=s.request.headers.get('origin');
  return raw===null?null:String(raw).slice(0,200);
 }
 const origin=check('entry',3,s=>{
  if(isApiKeyEntry(s.entry)) return;
  const expected=hook('origin')?.(s);
  if(['POST','PUT','DELETE'].includes(s.request.method)) {
   if(expected) {
    if(s.request.headers.get('origin')!==expected) fail('forbidden',403);
   } else {
    const declared=entryOrigins(s);
    if(declared?!declaredOriginPasses(s,declared,true):!s.hosts.map(h=>'https://'+h).includes(s.request.headers.get('origin'))) fail('forbidden',403);
   }
  } else if(expected&&s.request.headers.get('origin')!==expected&&hook('origin_always')?.(s)) fail('forbidden',403);
 });
 const browser=check('resolve',4,async s=>{
  if(hook('early')?.(s)) {s.earlyResponse=emptyResponse(s,202);return;}
  s.browser=bc?await verifyBrowser(targetIn(s),s.cookies[bc.cookie],s.at):null;
 });
 const admit=check('resolve',5,async s=>{
  s.medium=isApiKeyEntry(s.entry)?'api_key':'session';
  if(isApiKeyEntry(s.entry)) {
   const authorization=s.request.headers.get('authorization')??'';
   const match=new RegExp('^Bearer ('+spec.apiKeyPattern+')$').exec(authorization);
   if(!match) fail('unauthorized',401);
   s.apiKeyDigest=await spec.runtime.apiKeyHmac(targetIn(s),match[1]);
   // When rate limiting is DB-backed (Lambda), check after resolving the key so unknown keys return 401 uncounted.
   if(!targetIn(s).limitAfterResolve) await applyApiRateLimit(s);
   return;
  }
  if(!s.cookies.session&&c.tag(s.entry.admit)==='authenticated') fail('forbidden',403);
 });
 const resolve=check('resolve',6,async s=>{
  if(isApiKeyEntry(s.entry)) {
   s.resolved=await spec.runtime.resolveApiKey(s.db,s.apiKeyDigest,s.at);
   if(!s.resolved) fail('unauthorized',401);
   if(targetIn(s).limitAfterResolve) await applyApiRateLimit(s);
   return;
  }
  s.resolved=await spec.runtime.resolveSession(s.db,s.cookies.session,s.at);
  if(s.cookies.session&&!s.resolved) s.setCookies.push(sessionCookie('',targetIn(s),true));
  if(s.resolved?.extended) s.setCookies.push(sessionCookie(s.cookies.session,targetIn(s)));
  if(!s.resolved&&c.tag(s.entry.admit)==='authenticated') fail('forbidden',403);
 });
 const subject=check('resolve',7,s=>{
  if(s.record?.entry&&s.record.entry!==s.entry.name) fail('forbidden',403);
  // Services declared for specific entries only return 403 elsewhere.
  if(s.record?.entries&&!s.record.entries.includes(s.entry.name)) fail('forbidden',403);
  // Service routes are the only routes whose subject must match the entry's
  // declared subject set.  The attached session routes intentionally expose
  // the current session before a face switch.
  if(s.record?.module&&!(spec.subjectFree??[]).includes(s.record.name)&&s.resolved?.subject_kind&&Subjects$isSubjects(s.entry.subject)&&!arrayOf(Subjects$Subjects$0(s.entry.subject)).some(x=>c.tag(x)===s.resolved.subject_kind)) fail('forbidden',403);
 });
 // Transport adapter: HTTP merges query, JSON body, and path params into `raw`; MCP passes `arguments` directly.
 const decode=check('decode',8,async s=>{
  if(s.pageview||s.live||s.blobPart) return;
  if(s.mcp) return decodeMcp(s);
  // Media reads decode only the path id (ignoring query parameters); invalid ids return 404.
  if(s.media) {
   s.queryKeys=null;
   try { return await decodeRaw(s,{[Object.keys(s.pathArgs)[0]]:decodeURIComponent(Object.values(s.pathArgs)[0])}); }
   catch(error) { if(error?.message==='invalid_argument') fail('not_found',404); throw error; }
  }
  let body={};
  if(['POST','PUT','DELETE'].includes(s.request.method)) {
   const contentType=(s.request.headers.get('content-type')??'').split(';',1)[0].trim().toLowerCase();
   if(!s.record.module&&hook('raw_body')?.(s,contentType)) {
    const length=Number(s.request.headers.get('content-length'));
    if(Number.isFinite(length)&&length>maxBlobBytes) fail('invalid_argument',400,'body');
    let raw;
    try {raw=await s.request.arrayBuffer();} catch {fail('invalid_argument',400,'body');}
    if(raw.byteLength>maxBlobBytes) fail('invalid_argument',400,'body');
    s.blobRaw=raw;
    s.blobContentType=contentType;
    s.args={};
    return;
   }
   try {const raw=await s.request.text();body=raw?JSON.parse(raw):{};if(!body||typeof body!=='object'||Array.isArray(body)) throw 0;}
   catch {fail('invalid_argument',400,'body');}
   body=takeChallenge(s,body);
  }
  let path;
  try {path=Object.fromEntries(Object.entries(s.pathArgs).map(([k,v])=>[k,decodeURIComponent(v)]));} catch {fail('invalid_argument',400,'path');}
  const raw={...Object.fromEntries(s.url.searchParams),...body,...path};
  s.queryKeys=['POST','PUT','DELETE'].includes(s.request.method)?null:new Set([...s.url.searchParams.keys()].filter(key=>!(key in path)));
  await decodeRaw(s,raw);
 });
 function decodeMcp(s) {
  const blob=s.mcp.blob;
  if(blob) {
   if(s.record.module||!hook('raw_body')?.(s,blob.contentType)) fail('invalid_argument',400,'content_type');
   if(blob.bytes.byteLength>maxBlobBytes) fail('invalid_argument',400,'content');
   s.blobRaw=blob.bytes.buffer.slice(blob.bytes.byteOffset,blob.bytes.byteOffset+blob.bytes.byteLength);
   s.blobContentType=blob.contentType;
   s.args={};
   return;
  }
  s.queryKeys=null;
  return decodeRaw(s,takeChallenge(s,{...s.mcp.arguments}));
 }
 async function decodeRaw(s,raw) {
  s.rawArgs=raw;
  if(!s.record.module) {
   if(roleOf(s.record.name,'switch_subject')) {
    const kinds=spec.subjects;
    if(!kinds.includes(raw.kind)) fail('invalid_argument',400,'kind');
    const declared=s.entry?.subject;
    const ok=Subjects$isAnySubject(declared)||c.tag(declared)==='any_subject'||(Subjects$isSubjects(declared)&&arrayOf(Subjects$Subjects$0(declared)).some(x=>c.tag(x)===raw.kind));
    if(!ok) fail('forbidden',403);
    c.parse(raw.kind+'_id',raw.id);
   }
   hook('attached_args')?.(s,raw,{c,fail});
   s.args=raw;return;
  }
  if(s.record.externalId) await hook('external_id')(s,raw,{c,fail,run:spec.runtime.run});
  s.args=s.record.module.Args$Args(...decodeArgs(s.record,raw,s));
 }
 // Evaluates `requires` clauses (`Declared`, `Challenged`, `Consented`, `ConsentedFor`), returning
 // the first unmet requirement or null. Shared with pageview `ToService` ingestion.
 function unmetRequirement(s,module,args) {
  for(const req of arrayOf(module?.requires)) {
   if(Requirement$isDeclared(req)) {
    const kind=Requirement$Declared$kind(req);
    if(!declaredOf(s)[kind]) return {code:'declaration_missing',detail:{declaration:kind}};
    continue;
   }
   // `Challenged` is verified by `challenged` after this check; pageview events carry no token so they fail closed.
   if(Requirement$isChallenged(req)) { if(s.pageview) return {code:'invalid_argument',detail:{}}; continue; }
   if(Requirement$isConsentedFor(req)) {
    const kind=Requirement$ConsentedFor$kind(req);
    const subject=Requirement$ConsentedFor$subject(req)(args);
    if(!(s.resolved?.consents??[]).some(x=>x.kind===kind&&x.subject===subject)) return {code:'consent_missing',detail:{consent:kind}};
    continue;
   }
   if(Requirement$isConsented(req)) {
    const kind=Requirement$Consented$kind(req);
    if(!(s.resolved?.consents??[]).some(x=>x.kind===kind)) return {code:'consent_missing',detail:{consent:kind}};
   }
  }
  return null;
 }
 // For signed-in browser requests (not API key or MCP), declarations tied to a `consent` are
 // resolved strictly from account consents. Snapshots the raw cookie state in `s.browserHeld` so
 // `consentBake` preserves existing markers/claims even if a hook modifies `s.browser`.
 function consentDeclared(s) {
  const consented=(bc?.declarations??[]).filter(d=>d.consent);
  if(!consented.length||!s.resolved||isApiKeyEntry(s.entry)||s.medium==='mcp') return;
  s.browserHeld={id:s.browser?.id??null,claims:{...(s.browser?.claims??{})},declared:{...declaredOf(s)}};
  const declared={...s.browserHeld.declared};
  for(const d of consented) {
   if((s.resolved.consents??[]).some(x=>x.kind===d.consent)) declared[d.kind]=true;
   else delete declared[d.kind];
  }
  s.browser=s.browser?{...s.browser,claims:{...s.browser.claims},declared}:Object.keys(declared).length?{id:null,claims:{},declared}:null;
 }
 // On `read_session`, bakes consented declarations missing from the cookie (unless suppressed by
 // the `consent_bake` hook). Signs before writing DB rows so missing keys abort cleanly; failures
 // are logged without breaking the response.
 async function consentBake(s) {
  const held=s.browserHeld;
  if(!held) return;
  const kinds=(bc.declarations??[]).filter(d=>d.consent&&!held.declared[d.kind]&&(s.resolved.consents??[]).some(x=>x.kind===d.consent));
  if(!kinds.length) return;
  const bake=hook('consent_bake');
  if(bake&&!await bake(s,kinds.map(d=>d.kind))) return;
  const id=held.id??newBrowserId(),claims={...held.claims};
  for(const d of kinds) claims[d.claim]=s.at;
  let signed;
  try {
   signed=await signBrowser(targetIn(s),id,claims);
   for(const d of kinds) await spec.runtime.run(s.db,'framework/browser',[id,s.at,d.kind]);
  } catch(error) {
   // `signBrowser` already logs `browser.key_missing` for missing/short key errors.
   if(!error?.browserKey) try { console.error(JSON.stringify({yumemi:'browser.consent_bake_failed',declarations:kinds.map(d=>d.kind)})); } catch {}
   return;
  }
  s.setCookies.push(browserSetCookie(s,signed));
 }
 const judge=check('judge',9,s=>{
  const resolved=s.resolved,who=new Set(['anyone']);
  if(s.pageview||s.live||s.blobPart) return;
  consentDeclared(s);
  hook('judge')?.(s,{fail});
  if(resolved) who.add('party');
  if(resolved?.subject_kind) { who.add('as_'+resolved.subject_kind); who.add(resolved.subject_kind); }
  const write=s.record.module?c.tag(s.record.module.effect)==='write':s.record.method!=='GET';
  const matched=s.record.module?arrayOf(s.record.module.service.allow).filter(x=>who.has(c.tag(x.who))):who.has(s.record.who)?[{who:s.record.who}]:[];
  if(!matched.length) fail('forbidden',403);
  const gate=spec.phaseGates[s.record.name];
  if(gate&&!gate.includes(resolved?.phase)) fail('forbidden',403);
  for(const kind of roleKinds(s.record.name,'needs_declared')) if(!declaredOf(s)[kind]) fail('declaration_missing',403,undefined,{declaration:kind});
  if(write&&resolved?.suspended) fail('suspended',403);
  if(write&&s.record.module&&hook('write_gate')?.(s,matched.map(x=>c.tag(x.who)))) fail('forbidden',403);
  const unmet=unmetRequirement(s,s.record.module,s.args);
  if(unmet) fail(unmet.code,403,undefined,unmet.detail);
  s.clauses=s.record.module?matched.map(x=>({phases:c.tag(x.at)==='any_phase'?null:arrayOf(field0(x.at)).map(c.tag),owner:c.tag(x.owner)})):[];
 });
 async function execute(s) {
  return await quotaReturned(s,await executed(s));
 }
 async function executed(s) {
  s.trace.push('execute:10');
  try {
   if(s.pageview) return await pageview(s);
   if(s.live) return await liveSocket(s);
   if(s.media) return await mediaRead(s);
   if(s.blobPart) return await blobPart(s);
   const declares=roleKinds(s.record.name,'declare');
   if(declares.length) {
    // Persist declarations on the browser marker cookie, creating one if absent and preserving other claims.
    const id=s.browser?.id??newBrowserId();
    const claims={...(s.browser?.claims??{})};
    const declared={...declaredOf(s)};
    for(const kind of declares) {
     const d=(bc?.declarations??[]).find(x=>x.kind===kind);
     if(!d) throw new Error('the browser declaration has no kind: '+kind);
     claims[d.claim]=s.at;
     declared[kind]=true;
     await spec.runtime.run(s.db,'framework/browser',[id,s.at,kind]);
    }
    s.setCookies.push(browserSetCookie(s,await signBrowser(targetIn(s),id,claims)));
    return response(s,{declared});
   }
   if(roleOf(s.record.name,'read_session')) {
    const r=s.resolved,declared=declaredOf(s);
    await consentBake(s);
    // Return all consent kinds held by the party (the framework does not enumerate app-defined kinds).
    return response(s,r?{party:r.party,subject:r.subject_kind?{kind:r.subject_kind,id:r.subject_id,handle:r.handle,phase:r.phase}:null,subjects:r.subjects,consents:Object.fromEntries((r.consents??[]).map(x=>[x.kind,true])),suspended:r.suspended,declared}:{anonymous:true,declared});
   }
   if(roleOf(s.record.name,'switch_subject')) {
    const rows=await spec.runtime.run(s.db,'framework/session_subject_staff',[s.resolved.id,s.resolved.party,s.args.kind,s.args.id]);
    if(!rows.length) fail('not_found',404);
    return response(s,{subject:{kind:rows[0].subject_kind,id:rows[0].subject_id}});
   }
   const port=spec.ports[s.record.name];
   if(port) { await challenged(s); await quota(s); return await port(s,{c,response,emptyResponse,fail,run:spec.runtime.run,...(blobs?{blobs:portBlobs(blobs,s,targetIn(s),spec.runtime.run)}:{})}); }
   if(hook('early')?.(s)) return emptyResponse(s,202);
   const keyed=await idempotencyOf(s);
   if(keyed===idempotencyUnkeyed) return response(s,{code:'unavailable'},503);
   if(keyed) {
    const prior=await idempotentReplay(s,keyed);
    if(prior) return prior;
    s.idempotency=keyed;
   }
   // Verify challenges after idempotency lookup so retries with a used token still replay the stored response.
   await challenged(s);
   // Charge quotas after challenge verification so replays and failed challenges are not counted.
   await quota(s);
   // Claim referenced media blobs inside the write transaction (missing blobs roll back with `blob_not_found`).
   const claim=blobs&&s.blobKeys?.length&&c.tag(s.record.module.effect)==='write'?claimBlobs(blobs,s,s.blobKeys,spec.runtime.statement):null;
   // Flag post-commit live publishing on the original `s` even if a `db_error` hook clones state.
   s.afterCommit=()=>{s.liveCommitted=true;};
   let outcome;
   try { outcome=await spec.runtime.invoke(s); }
   finally { livePublish(s,outcome); }
   claim?.close();
   if(!(Outcome$isFail(outcome))) await liveIssue(s);
   if(keyed) return await idempotentOutcome(s,keyed,outcome);
   return outcomeResponse(s,outcome);
  } catch(error) {
   // On unique-violation races or post-commit record conflicts, re-read and return the winning response.
   if(s.idempotency) { const prior=await idempotentReplay(s,s.idempotency,true); if(prior) { s.quotaReplayed=true; return prior; } }
   const recovered=await hook('db_error')?.(s,error,{response,c,run:spec.runtime.run,invoke:spec.runtime.invoke,outcomeResponse});
   livePublish(s);
   if(recovered) return recovered;
   return failure(s,error);
  }
 }
 // ── Media reads (`server.blobs`) ─────────────────────────────────────
 // Invokes the `BlobAccess` read Service for `:id` as the viewer and serves the object only if its
 // `fields` contain the requested key. Entry/phase/declaration/consent/judge/challenge/quota checks
 // match calling the Service directly. Business errors, missing keys, and missing objects all return
 // 404 to avoid leaking existence; store/DB failures return 503. Responses are sandboxed with CSP and `nosniff`.
 async function mediaRead(s) {
  const hidden=()=>response(s,{code:'not_found'},404);
  const {access,key}=s.media;
  await challenged(s);
  await quota(s);
  let outcome;
  try {
   outcome=await spec.runtime.invoke(s);
  } catch(error) {
   const status=error?.status;
   if(error?.message==='invalid_argument'||error?.code==='P0001'||error?.code==='22P02'||(Number.isInteger(status)&&status>=400&&status<500)) return hidden();
   throw error;
  }
  if(!holdsKey(s,outcome)) return hidden();
  const store=guarded(storeOf(targetIn(s),blobs.store));
  const {object,exact}=s.media.variant?await variantOf(s,store,key,s.media.variant):{object:await store.get(key),exact:true};
  if(!object) return hidden();
  // Cache only responses readable by anonymous public viewers (no session, browser marker, API key,
  // Set-Cookie, or challenge), with an exact variant and an `after` hook for post-put rechecking.
  // Front CDNs (CloudFront) key on the raw path, so skip caching non-canonical paths so purges match.
  const t=targetIn(s);
  const edged=exact&&blobs.edge?.cache&&t.after&&publicViewer(s)?cacheOf(t,blobs.edge.cache.env):null;
  const cache=edged&&(!edged.front||s.media.canonical)?edged:null;
  const headers=mediaHeaders(s,object.contentType,object.size,object.etag);
  if(!exact) headers.set('x-yumemi-variant','original');
  if(cache) {
   headers.set('cache-control','public, max-age=60'+(cache.front?', s-maxage='+blobs.edge.cache.seconds:''));
   headers.delete('vary');
   headers.set('x-yumemi-edge','miss');
   if(cache.put&&s.request.method==='GET') t.after(edgePut(s,cache,object));
   else if(cache.front) t.after(recheck(s,cache));
  }
  for(const cookie of s.setCookies) headers.append('set-cookie',cookie);
  return mediaAnswer(s,headers,object.body,object.etag);
 }
 // Checks whether the read Service outcome exposes `s.media.key` in any declared `access.fields`.
 function holdsKey(s,outcome) {
  if(Outcome$isFail(outcome)||Outcome$isAccepted(outcome)) return false;
  const encoded=apiEncode(s.record.name,Outcome$Done$0(outcome));
  const source=encoded&&typeof encoded==='object'?encoded:{};
  return s.media.access.fields.some(field=>{
   const value=Object.hasOwn(source,field)?source[field]:undefined;
   return value===s.media.key||(Array.isArray(value)&&value.includes(s.media.key));
  });
 }
 // Default private media response headers (`mediaRead` switches to public when edge-cacheable).
 function mediaHeaders(s,contentType,size,etag) {
  const headers=new Headers({'content-type':contentType||'application/octet-stream','cache-control':'private, max-age=60','vary':'Cookie',
   'content-security-policy':"default-src 'none'; sandbox",'x-content-type-options':'nosniff','x-control-path':s.trace.join(',')});
  if(size!==null&&size!==undefined) headers.set('content-length',String(size));
  if(etag) headers.set('etag',etag);
  return headers;
 }
 // Handles 200, HEAD, and `If-None-Match` 304 responses.
 function mediaAnswer(s,headers,body,etag) {
  if(etag&&s.request.headers.get('if-none-match')===etag) { headers.delete('content-length'); return new Response(null,{status:304,headers}); }
  return new Response(s.request.method==='HEAD'?null:body,{status:200,headers});
 }
 // ── Variant transforms and edge caching (`server.edge`) ──────────────
 // Variants are stored at `<key>/<name>`. If absent, transforms via the target capability (e.g.
 // Workers Images) and stores WebP; otherwise falls back to the original (`exact: false`, uncached).
 async function variantOf(s,store,key,variant) {
  const variantKey=key+'/'+variant.name;
  const stored=await store.get(variantKey);
  if(stored) return {object:stored,exact:true};
  const original=await store.get(key);
  if(!original) return {object:null,exact:false};
  const transform=transformOf(targetIn(s),blobs.edge.images);
  if(!transform||!/^image\//i.test(original.contentType??'')) return {object:original,exact:false};
  let made;
  try { made=await transform.transform(original.body,variant); }
  catch(error) { edgeLog('media.transform_failed',error); return {object:original,exact:false}; }
  await store.put(variantKey,made.body,{contentType:made.contentType});
  return {object:(await store.get(variantKey))??{body:made.body,contentType:made.contentType,size:made.body.byteLength,etag:null},exact:true};
 }
 // True when the response is safe to cache publicly (no session, marker, API key, Set-Cookie, or challenge).
 function publicViewer(s) {
  return !s.resolved&&!s.browser&&!isApiKeyEntry(s.entry)&&!s.setCookies.length&&!challengeOf(s.record);
 }
 // Canonical cache key URL with re-encoded segments so mixed-case IDs map to the same entry and tag.
 function edgeUrl(s) {
  const {kind,id,key,variant}=s.media;
  const path=[kind,id,...key.split('/')].map(encodeURIComponent).join('/');
  return s.url.origin+s.entry.prefix+mediaPath+path+'?y='+edgeVersion+'&v='+encodeURIComponent(variant?.name??'');
 }
 // Stage-2 edge cache lookup; returns a `x-yumemi-edge: hit` response on hit, or null to proceed normally.
 async function edgeHit(s) {
  const cache=cacheOf(targetIn(s),blobs.edge.cache.env);
  if(!cache?.match) return null;
  let hit=null;
  try { hit=await cache.match(edgeUrl(s)); }
  catch(error) { edgeLog('media.edge_match_failed',error); return null; }
  if(!hit) return null;
  const length=hit.headers.get('content-length');
  const headers=mediaHeaders(s,hit.headers.get('content-type'),length,hit.headers.get('etag'));
  headers.set('cache-control','public, max-age=60');
  headers.delete('vary');
  headers.set('x-yumemi-edge','hit');
  const answer=mediaAnswer(s,headers,hit.body,hit.headers.get('etag'));
  if(!answer.body) await hit.body?.cancel?.();
  return answer;
 }
 // Writes an object to the in-region edge cache with a row tag, then rechecks authorization.
 async function edgePut(s,cache,object) {
  try {
   const headers=new Headers({'content-type':object.contentType||'application/octet-stream','content-length':String(object.size),
    'cache-control':'public, max-age='+blobs.edge.cache.seconds,'cache-tag':await edgeTag(s.media.kind,s.media.id)});
   if(object.etag) headers.set('etag',object.etag);
   await cache.put(edgeUrl(s),new Response(object.body,{status:200,headers}));
  } catch(error) { edgeLog('media.edge_put_failed',error); return; }
  await recheck(s,cache);
 }
 // Post-put authorization recheck: if the row became private between read and put and the purge ran
 // before put completed, delete the in-region cache entry and purge front CDN paths immediately.
 async function recheck(s,cache) {
  let still=false;
  try { still=holdsKey(s,await spec.runtime.invoke(s)); } catch {}
  if(still) return;
  try {
   if(cache.delete) await cache.delete(edgeUrl(s));
   if(cache.front) await cache.purge({tags:[await edgeTag(s.media.kind,s.media.id)],paths:edgePaths(s.entries.map(entry=>entry.prefix),mediaPath,s.media.kind,s.media.id)});
   edgeLog('media.edge_rechecked',null);
  } catch(error) { edgeLog('media.edge_recheck_failed',error); }
 }
 // Log edge/transform events without keys, IDs, or values.
 function edgeLog(kind,error) {
  try { console.error(JSON.stringify({yumemi:kind,code:error?.code??null,name:error?.name??null})); } catch {}
 }
 // ── Multipart part uploads ───────────────────────────────────────────
 // Verifies the upload token (403 on failure) and exact byte length (400), uploads the part, and
 // returns `{part, etag}` plus an `ETag` header. Returns 404 when the store lacks multipart upload.
 async function blobPart(s) {
  const t=targetIn(s);
  const claim=await verifyPart(t,s.url.searchParams.get('t'),s.at);
  if(!claim) fail('forbidden',403);
  const store=guarded(storeOf(t,blobs.store));
  if(!store.uploadPart) fail('not_found',404);
  const length=s.request.headers.get('content-length');
  if(length!==null&&Number(length)!==claim.bytes) fail('invalid_argument',400,'body');
  let body;
  try { body=new Uint8Array(await s.request.arrayBuffer()); } catch { fail('invalid_argument',400,'body'); }
  if(body.byteLength!==claim.bytes) fail('invalid_argument',400,'body');
  const etag=await store.uploadPart(claim.key,claim.upload,claim.part,body);
  const res=response(s,{part:claim.part,etag});
  res.headers.set('etag',etag);
  return res;
 }
 // ── Request quotas ───────────────────────────────────────────────────
 // Counts declared quotas in order using autocommit statements outside the Service transaction
 // (so reads stay non-transactional and concurrent requests don't serialize on locks).
 async function quota(s) {
  for(const q of spec.quotas??[]) {
   if(!q.services.includes(s.record.name)) continue;
   const party=s.resolved?.party;
   const holder=party?{key:'p:'+party,limit:q.party}:s.browser?.id?{key:'b:'+s.browser.id,limit:q.browser}:null;
   // Reject unidentified requests so dropping cookies cannot bypass quotas.
   if(!holder) fail('quota_exceeded',429,undefined,{quota:q.name,reason:'unidentified'});
   if(holder.limit<=0) fail('quota_exceeded',429,undefined,{quota:q.name,reason:'exhausted'});
   const counted={name:'quota:'+q.name,key:holder.key,window:dayStart(Date.parse(s.at),q.zone)};
   const n=await takeCount({db:s.db,run:spec.runtime.run,...counted});
   if(n>holder.limit) fail('quota_exceeded',429,undefined,{quota:q.name,reason:'exhausted'});
   (s.quotaTaken??=[]).push(counted);
  }
 }
 // Refund quota on transient 5xx failures and idempotency replays (never on 4xx business failures).
 async function quotaReturned(s,res) {
  const taken=s.quotaTaken;
  if(!taken?.length||!(res?.status>=500||s.quotaReplayed)) return res;
  s.quotaTaken=null;
  for(const counted of taken) {
   try { await giveCount({db:s.db,run:spec.runtime.run,...counted}); }
   catch { try { console.error(JSON.stringify({yumemi:'quota.give_failed',service:s.record?.name??null,quota:counted.name})); } catch {} }
  }
  return res;
 }
 // ── Human verification (challenge) ───────────────────────────────────
 // Keep extracted tokens in a WeakMap so hooks, logs, and cloned state never see them.
 const challengeTokens=new WeakMap();
 const challengeTokenMax=2048;
 const challengeTimeoutMs=5000;
 // Minimum reCAPTCHA score (Google's default threshold); Turnstile does not return a score.
 const challengeScoreMin=0.5;
 // Provider siteverify URLs and public test-key detectors.
 const challengeProviders={
  turnstile:{url:'https://challenges.cloudflare.com/turnstile/v0/siteverify',test:key=>/^[123]x0{10,}/.test(key)},
  recaptcha:{url:'https://www.google.com/recaptcha/api/siteverify',test:key=>key==='6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe'},
 };
 // Provider error codes indicating broken server configuration (mapped to fail-closed 503).
 const challengeBroken=['missing-input-secret','invalid-input-secret','bad-request','internal-error'];
 const challengeOf=record=>arrayOf(record?.module?.requires).find(Requirement$isChallenged)??null;
 // Extract and remove the challenge field for `Challenged` Services only.
 function takeChallenge(s,raw) {
  if(!spec.challenge||!challengeOf(s.record)) return raw;
  const {[spec.challenge.field]:token,...rest}=raw;
  challengeTokens.set(s,token);
  return rest;
 }
 function challengeLog(s,event,provider,reason) {
  try { console.error(JSON.stringify({yumemi:event,service:s.record?.name??null,provider,reason})); } catch {}
 }
 // Send siteverify request; return only a reason code on failure (never log exception text).
 async function siteverify(url,secret,token) {
  let answer;
  try { answer=await fetch(url,{method:'POST',body:new URLSearchParams({secret,response:token}),signal:AbortSignal.timeout(challengeTimeoutMs)}); }
  catch(error) { return {reason:error?.name==='TimeoutError'?'timeout':'unreachable'}; }
  if(!answer.ok) return {reason:'status_'+answer.status};
  try { return {result:await answer.json()}; } catch(error) { return {reason:error?.name==='TimeoutError'?'timeout':'unreadable'}; }
 }
 async function challenged(s) {
  const req=challengeOf(s.record);
  if(!req) return;
  const token=challengeTokens.get(s);
  challengeTokens.delete(s);
  const name=spec.challenge?varsOf(s,spec.challenge.provider):undefined;
  const provider=typeof name==='string'&&Object.hasOwn(challengeProviders,name)?challengeProviders[name]:null;
  const known=provider?name:null;
  const closed=reason=>{
   challengeLog(s,'challenge.unavailable',known,reason);
   throw Object.assign(new Error('upstream_unavailable'),{status:503,connector:'challenge'});
  };
  const rejected=reason=>{
   challengeLog(s,'challenge.rejected',known,reason);
   fail('invalid_argument',400,spec.challenge.field);
  };
  if(!spec.challenge) closed('undeclared');
  if(!provider) closed(name?'provider_unknown':'provider_missing');
  let secret;
  try { secret=await targetIn(s).secret(spec.challenge.secret); } catch { closed('secret_unreadable'); }
  if(typeof secret!=='string'||!secret) closed('secret_missing');
  // Public test keys pass every token, so accept them only when `YUMEMI_CHALLENGE_TEST=1` is explicitly set.
  const test=provider.test(secret);
  if(test&&varsOf(s,'YUMEMI_CHALLENGE_TEST')!=='1') closed('key');
  if(typeof token!=='string'||!token||token.length>challengeTokenMax) rejected('token_missing');
  const {result,reason}=await siteverify(provider.url,secret,token);
  if(reason) closed(reason);
  if(!result||typeof result!=='object'||typeof result.success!=='boolean') closed('unreadable');
  const codes=Array.isArray(result['error-codes'])?result['error-codes']:[];
  if(!result.success) { if(codes.some(code=>challengeBroken.includes(code))) closed('key'); rejected('token'); }
  // Test-key responses omit `action` and use a placeholder hostname (e.g. `example.com`).
  const action=Requirement$Challenged$action(req);
  if(result.action!==action&&!(test&&(result.action===undefined||result.action===''))) rejected('action');
  const hostname=typeof result.hostname==='string'?result.hostname.toLowerCase():null;
  if(!test&&!(s.hosts??[]).some(host=>host.toLowerCase().replace(/:[0-9]+$/,'')===hostname)) rejected('hostname');
  if(name==='recaptcha'&&!test&&!(typeof result.score==='number'&&result.score>=challengeScoreMin)) rejected('score');
  if(test) challengeLog(s,'challenge.test_key',known);
 }
 // ── Live signals ─────────────────────────────────────────────────────
 const effectOf=s=>s.record?.module?c.tag(s.record.module.effect):null;
 // Issues `x-yumemi-live` for listed read Services when a signal target is configured (skipped on API key entries).
 async function liveIssue(s) {
  if(effectOf(s)!=='read'||!targetIn(s).signal||isApiKeyEntry(s.entry)) return;
  const to=live.destination(spec.live,s.record.name,s.row);
  if(!to) return;
  try {
   const current=await live.keyOf(targetIn(s));
   if(current.missing) { live.keyLog(current.missing,s.record.name); return; }
   // Bind anonymous reads to the browser marker; skip issuing a token if neither party nor marker exists.
   s.liveToken=await live.issue(current.key,to,s.resolved?.party==null?null:String(s.resolved.party),s.browser?.id??null,Math.floor(Date.parse(s.at)/1000))??undefined;
  } catch { live.keyLog('unreadable',s.record.name); }
 }
 // Publishes a live signal post-commit via `t.after` (once per request, skipped on business failures).
 function livePublish(s,outcome) {
  try {
   if(!s.liveCommitted||s.livePublished||effectOf(s)!=='write'||!targetIn(s).signal) return;
   if(Outcome$isFail(outcome)) return;
   const to=live.destination(spec.live,s.record.name,s.row);
   if(!to||!targetIn(s).after) return;
   s.livePublished=true;
   targetIn(s).after(live.publish(targetIn(s),to,s.record.name));
  } catch {}
 }
 // WebSocket upgrade handler: verifies upgrade header, signal binding, keys, Origin, and token.
 async function liveSocket(s) {
  if((s.request.headers.get('upgrade')??'').toLowerCase()!=='websocket') return liveRefused(s,'upgrade');
  if(!targetIn(s).signal) return liveRefused(s,'binding');
  const current=await live.verifyingKeys(targetIn(s),null);
  if(current.missing) { live.keyLog(current.missing,null); return liveRefused(s,'key'); }
  // Restrict WebSocket Origin to the entry host (or the `origin` hook / declared `Origins`) to block CSWSH.
  const expected=hook('origin')?.(s);
  const declared=expected?null:entryOrigins(s);
  if(declared?!declaredOriginPasses(s,declared,false):!(expected?[expected]:['https://'+s.url.host]).includes(s.request.headers.get('origin'))) return liveRefused(s,'origin',{origin:originLogged(s)});
  const verified=await live.verify(current.keys,s.url.searchParams.get('token'),s.resolved?.party==null?null:String(s.resolved.party),s.browser?.id??null,Math.floor(Date.parse(s.at)/1000));
  if(!verified.to) return liveRefused(s,verified.reason);
  // Forward token expiry and party so the Durable Object closes the socket when expired.
  return targetIn(s).signal.accept(s.request,verified);
 }
 // Reject with 403 and log a reason code (never log tokens, keys, or destinations).
 function liveRefused(s,reason,extra={}) {
  try { console.error(JSON.stringify({yumemi:'live.refused',reason,entry:s.entry?.name??null,...extra})); } catch {}
  return response(s,{code:'forbidden'},403);
 }
 // ── Idempotency keys ─────────────────────────────────────────────────
 // Printable ASCII, 1–255 characters; invalid keys return 400 (`field: 'idempotency_key'`).
 const idempotencyKeyShape=/^[\x21-\x7e]{1,255}$/;
 // Canonical JSON over Service name and merged query/body/path inputs (sorted keys).
 function canonical(value) {
  if(Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object') return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
  return JSON.stringify(value??null);
 }
 async function sha256(text) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 }
 // Owner key for idempotency records: party, browser marker, or shared anonymous bucket.
 function idempotencyParty(s) {
  if(s.resolved?.party) return String(s.resolved.party);
  if(s.browser?.id) return 'browser:'+s.browser.id;
  return 'anonymous';
 }
 async function idempotencyOf(s) {
  // MCP's `arguments._idempotency_key` is mapped into this header by `mcpCall` so hooks handle both identically.
  const key=s.request.headers.get('idempotency-key');
  if(key===null||!s.record?.module||c.tag(s.record.module.effect)!=='write') return null;
  // Services with `Idempotent(enabled: False)` ignore idempotency keys completely.
  if((spec.idempotencyOff??[]).includes(s.record.name)) return null;
  if(typeof key!=='string'||!idempotencyKeyShape.test(key)) fail('invalid_argument',400,'idempotency_key');
  const current=await idempotencyHashKeyOf(targetIn(s),idempotencyHashKey);
  if(current.missing) {
   idempotencyKeyLog(s,idempotencyHashKey,current.missing);
   return idempotencyUnkeyed;
  }
  const input=s.record.name+'\n'+canonical(s.rawArgs??{});
  const hash=await hmacHash(current.key,input);
  // Compare against current key, previous key (during rotation), and legacy unprefixed SHA-256 hashes.
  // Unknown hash formats fail to match (409 conflict rather than risking duplicate writes).
  async function same(stored) {
   if(typeof stored!=='string') return false;
   if(stored===hash) return true;
   if(stored.startsWith(hmacMark)) {
    const previous=await idempotencyHashKeyOf(targetIn(s),idempotencyHashKeyPrevious);
    if(previous.key) return stored===await hmacHash(previous.key,input);
    if(previous.missing!=='absent') idempotencyKeyLog(s,idempotencyHashKeyPrevious,previous.missing);
    return false;
   }
   if(/^[0-9a-f]{64}$/.test(stored)) return stored===await sha256(input);
   return false;
  }
  return {party:idempotencyParty(s),key,hash,same,recorded:null,encode:outcome=>storedResponse(outcomeResponse(s,outcome))};
 }
 // Sentinel returned when a keyed write lacks a valid `IDEMPOTENCY_HASH_KEY` (fails closed with 503).
 const idempotencyUnkeyed=Symbol('yumemi.idempotency.unkeyed');
 const hmacMark='h1:';
 async function hmacHash(key,text) {
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(text)));
  return hmacMark+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 }
 // Reads a target secret returning `{key}` or `{missing: 'absent' | 'short' | 'unreadable'}`.
 async function idempotencyHashKeyOf(t,name) {
  let value;
  try { value=await t.secret(name); }
  catch { return {missing:'unreadable'}; }
  if(value===null) return {missing:'absent'};
  if(value.length<idempotencyHashKeyMin) return {missing:'short'};
  let key=idempotencyHashKeys.get(value);
  if(!key) {
   if(idempotencyHashKeys.size>=4) idempotencyHashKeys.clear();
   key=crypto.subtle.importKey('raw',encoder.encode(value),{name:'HMAC',hash:'SHA-256'},false,['sign']);
   idempotencyHashKeys.set(value,key);
   key.catch(()=>idempotencyHashKeys.delete(value));
  }
  return {key:await key};
 }
 // Log only binding name and reason (never key material or HMAC input).
 function idempotencyKeyLog(s,binding,reason) {
  try { console.error(JSON.stringify({yumemi:'idempotency.key_missing',binding,reason,service:s.record?.name??null})); } catch {}
 }
 async function storedResponse(r) {
  return {status:r.status,type:r.headers.get('content-type'),body:r.status===204||r.body===null?null:await r.clone().text()};
 }
 function replayedResponse(s,stored) {
  const headers=new Headers({'cache-control':'no-store','x-control-path':s.trace.join(','),'idempotency-replayed':'true'});
  if(stored.type) headers.set('content-type',stored.type);
  if(stored.status===401) headers.set('www-authenticate','Bearer');
  for(const cookie of s.setCookies) headers.append('set-cookie',cookie);
  if(isolateMarked(s)) headers.set('x-isolate-marker',String(s.invocation??1));
  return new Response(stored.body??null,{status:stored.status,headers});
 }
 // Returns stored response on matching hash, 409 on mismatch, or null if absent.
 // `quiet` returns null on DB errors so the caller surfaces the original failure.
 async function idempotentReplay(s,keyed,quiet=false) {
  let rows;
  try { rows=await spec.runtime.run(s.db,'framework/idempotency_find',[keyed.party,keyed.key]); }
  catch(error) { if(quiet) return null; throw error; }
  const row=rows?.[0];
  if(!row) return null;
  if(!await keyed.same(row.request_hash)) return response(s,{code:'idempotency_conflict'},409);
  const stored=typeof row.result==='string'?JSON.parse(row.result):row.result;
  return replayedResponse(s,stored);
 }
 async function idempotentOutcome(s,keyed,outcome) {
  // When nothing was written (e.g. business failure), check for a winning concurrent write before responding.
  if(!keyed.recorded) return await idempotentReplay(s,keyed,true)??outcomeResponse(s,outcome);
  const final=outcomeResponse(s,outcome);
  const stored=await storedResponse(final);
  // Generated ordered-entity `order` values are patched in-transaction. Repair the stored record
  // only when other `RETURNING` fields changed the final response; swallow repair errors after commit.
  if(stored.body!==keyed.recorded.body||stored.status!==keyed.recorded.status) {
   try { await spec.runtime.run(s.db,'framework/idempotency_repair',[keyed.party,keyed.key,JSON.stringify(stored)]); }
   catch(error) { console.error('yumemi idempotency: repair failed',s.record.name,error?.code??error?.message); }
  }
  return final;
 }
 // ── Pageview tracking ────────────────────────────────────────────────
 // Filters bots/monitors and prefetch/prerender requests, validates declared fields, and mints a
 // browser marker when needed. Built-in `Store` handles idempotency, rate limits, and tab races in
 // SQL; `ToService` delegates to an app Service after checking allow clauses and `requires`. Always replies 202.
 const botAgent=/bot|crawl|spider|slurp|headless|lighthouse|monitor|uptime|pingdom|preview|facebookexternalhit|curl|wget|python-requests|go-http-client/i;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 function automated(request) {
  if(request.cf?.verifiedBotCategory) return true;
  if(/prefetch|prerender/i.test(request.headers.get('sec-purpose')??request.headers.get('purpose')??'')) return true;
  return botAgent.test(request.headers.get('user-agent')??'');
 }
 // Log only unexpected errors; expected gate rejections and `P0001` business failures are dropped silently.
 function pageviewLog(s,error) {
  if(error?.status!==undefined||error?.code==='P0001') return;
  console.error('yumemi pageview: event dropped',s.entry?.name??null,error);
 }
 const textField=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max?value:null;
 // Accept URL pathnames only (reject `?`, `#`, backslashes, and control characters).
 const pathField=value=>{const v=textField(value,2048);return v&&v.startsWith('/')&&!v.startsWith('//')&&!/[\\?#\u0000-\u001f]/.test(v)?v:null;};
 // Extract declared fields only (`id` is always required); return null if a required field is invalid.
 function pageviewEvent(config,raw) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.id!=='string'||!uuid.test(raw.id)) return null;
  const event={id:raw.id};
  for(const field of config.fields) {
   switch(field.type) {
    case 'kind': if(!['initial','reload','spa'].includes(raw.kind)) return null; event.kind=raw.kind; break;
    case 'client_at': { const at=textField(raw.client_at,40); if(!at||!Number.isFinite(Date.parse(at))) return null; event.client_at=new Date(Date.parse(at)).toISOString(); break; }
    case 'path': { const path=pathField(raw.path); if(!path) return null; event.path=path; break; }
    case 'previous': if(typeof raw.prev==='string'&&uuid.test(raw.prev)) event.prev=raw.prev; break;
    case 'referrer': {
     if(event.prev||raw.prev) break;
     const path=pathField(raw.referrer_path);
     if(path) event.referrer_path=path;
     else if(typeof raw.referrer_host==='string'&&/^[a-z0-9.-]{1,253}(:[0-9]{1,5})?$/i.test(raw.referrer_host)) event.referrer_host=raw.referrer_host.toLowerCase();
     break;
    }
    case 'query': { const v=raw[field.name]; if(typeof v==='string'&&new RegExp('^[a-z0-9_]{1,'+field.max+'}$').test(v)) event[field.name]=v; break; }
   }
  }
  return event;
 }
 function pageviewOnly(s,config) {
  return config.only.every(when=>when.type==='declared'?declaredOf(s)[when.kind]===true:Boolean(s.resolved));
 }
 async function mintBrowser(s) {
  s.browser={id:newBrowserId(),claims:{},declared:{}};
  s.setCookies.push(browserSetCookie(s,await signBrowser(targetIn(s),s.browser.id)));
 }
 async function pageview(s) {
  const config=s.pageview;
  if(automated(s.request)) return emptyResponse(s,202);
  let raw;
  try { raw=JSON.parse(await s.request.text()); } catch { return emptyResponse(s,202); }
  const event=pageviewEvent(config,raw);
  if(!event||!pageviewOnly(s,config)) return emptyResponse(s,202);
  try {
   if(config.sink.type==='service') await pageviewService(s,config.sink,event);
   else await pageviewStore(s,config,event);
  } catch(error) { pageviewLog(s,error); }
  return emptyResponse(s,202);
 }
 // `ToService`: invoke the configured Service after allow-clause and `requires` checks; mint a browser cookie only if requested.
 async function pageviewService(s,sink,event) {
  const record=registry.find(r=>r.name===sink.service);
  if(!record) throw new Error('no Service for the counting sink: '+sink.service);
  const passed={...s,record,queryKeys:null};
  passed.args=record.module.Args$Args(...decodeArgs(record,event,passed));
  passed.clauses=arrayOf(record.module.service.allow).filter(x=>['anyone','party'].includes(c.tag(x.who))&&(c.tag(x.who)==='anyone'||s.resolved))
   .map(x=>({phases:c.tag(x.at)==='any_phase'?null:arrayOf(field0(x.at)).map(c.tag),owner:c.tag(x.owner)}));
  if(!passed.clauses.length||unmetRequirement(s,record.module,passed.args)) return;
  if(sink.browser&&bc&&!s.browser) { await mintBrowser(s); passed.browser=s.browser; }
  await spec.runtime.invoke(passed);
 }
 // Built-in `Store`: mint a browser marker cookie on the first qualifying event.
 async function pageviewStore(s,config,event) {
  const sink=config.sink;
  if(bc&&!s.browser) await mintBrowser(s);
  if(!s.browser) throw new Error('the counting sink Store has no browser declaration');
  let dims={},excluded=false;
  if(sink.resolve) {
   const record=registry.find(r=>r.name===sink.resolve);
   if(!record) throw new Error('no resolve Service for the counting sink: '+sink.resolve);
   const passed={...s,record,queryKeys:null};
   passed.args=record.module.Args$Args(...decodeArgs(record,{path:event.path},passed));
   passed.clauses=[{phases:null,owner:'no_owner'}];
   const outcome=await spec.runtime.invoke(passed);
   if(Outcome$isFail(outcome)) return;
   const out=c.encode(Outcome$Done$0(outcome))??{};
   for(const name of sink.rollupBy) if(out[name]!==undefined&&out[name]!==null) dims[name]=String(out[name]);
   excluded=sink.excludeWhen.some(name=>out[name]===true);
  }
  const extra=Object.fromEntries(config.fields.filter(f=>f.type==='query'&&event[f.name]!==undefined).map(f=>[f.name,event[f.name]]));
  // `Store` configurations always include the `path` field.
  await spec.runtime.run(s.db,'framework/pageview_record',[
   event.id,s.browser.id,s.entry.name,s.at,event.kind??'initial',event.path,event.prev??null,event.referrer_path??null,
   event.referrer_host??null,event.client_at??null,s.resolved?.party??null,JSON.stringify(extra),JSON.stringify(dims),excluded,
  ]);
 }
 // ── MCP endpoint ─────────────────────────────────────────────────────
 // Collects tools from `routesFor(entry)` scoped to this entry's prefix (excluding routes nested
 // under a longer-prefixed entry or skipped by `route_skip`). Adds `upload_file` and `current_subject`
 // when the corresponding attached endpoints exist.
 const under=(path,prefix)=>!prefix||path===prefix||path.startsWith(prefix.endsWith('/')?prefix:prefix+'/');
 function toolsOf(entry,entries,s) {
  const longer=arrayOf(entries).filter(e=>e!==entry&&e.prefix.length>entry.prefix.length&&under(e.prefix,entry.prefix)).map(e=>e.prefix);
  const tools=new Map();
  for(const r of routesFor(entry)) {
   if(!under(r.path,entry.prefix)||longer.some(p=>under(r.path,p))||hook('route_skip')?.(r,s)) continue;
   if(r.module) {
    const record=routeRecord(r);
    if(!tools.has(record.name)) tools.set(record.name,{name:record.name,record,service:true});
   } else if(roleOf(r.name,'read_session')) {
    if(!tools.has('current_subject')) tools.set('current_subject',{name:'current_subject',record:r});
   } else if(r.method==='POST'&&/\/blobs$/.test(r.path)&&hook('raw_body')) {
    if(!tools.has('upload_file')) tools.set('upload_file',{name:'upload_file',record:r,upload:true});
   }
  }
  return tools;
 }
 // Determines whether a tool appears in `tools/list` based on entry scope and allow clauses.
 // Unlisted tools remain callable by name and are enforced by stages 7 and 9.
 function listed(entry,tool) {
  if(!tool.service) return true;
  const r=tool.record;
  if(r.entry&&r.entry!==entry.name) return false;
  if(r.entries&&!r.entries.includes(entry.name)) return false;
  const any=Subjects$isAnySubject(entry.subject)||c.tag(entry.subject)==='any_subject';
  const kinds=any||!Subjects$isSubjects(entry.subject)?[]:arrayOf(Subjects$Subjects$0(entry.subject)).map(c.tag);
  return arrayOf(r.module.service.allow).some(x=>{
   const who=c.tag(x.who);
   if(who==='anyone'||who==='party') return true;
   const kind=who.startsWith('as_')?who.slice(3):who;
   return any?who!=='system':kinds.includes(kind);
  });
 }
 function toolDefinition(tool) {
  if(!tool.service) return mcp.frameworkTools[tool.name];
  return {name:tool.name,inputSchema:{type:'object'},...(spec.mcpTools?.[tool.name]??{})};
 }
 // Stages 5–6 for MCP: validates OAuth Bearer grant against this entry without reading cookies.
 async function mcpAdmit(s) {
  s.trace.push('resolve:5');
  s.cookies={};
  s.browser=null;
  s.medium='mcp';
  const authorization=s.request.headers.get('authorization');
  if(authorization===null) {
   if(c.tag(s.entry.admit)==='authenticated') return false;
   s.resolved=null;
   return true;
  }
  const match=mcp.accessPattern.exec(authorization);
  if(!match) return false;
  s.trace.push('resolve:6');
  const digest=await spec.runtime.grantHmac(targetIn(s),match[1]);
  const resolved=await spec.runtime.resolveGrant(s.db,digest,s.at);
  if(!resolved||resolved.entry!==s.entry.name) return false;
  s.resolved=resolved;
  s.client=resolved.client??null;
  s.grant=resolved.grant_id??null;
  return true;
 }
 // Stream MCP POST body with an upload-sized ceiling (base64 + envelope) while reading,
 // then enforce `maxBlobBytes` for non-`upload_file` calls; oversize bodies return 413.
 const mcpEnvelopeBytes=64*1024;
 const mcpUploadBytes=Math.ceil(maxBlobBytes/3)*4+mcpEnvelopeBytes;
 const mcpTooLarge=s=>mcp.error(s,null,-32600,'request too large',413);
 async function mcpBody(request) {
  if(!request.body) return {text:'',bytes:0};
  const reader=request.body.getReader();
  const chunks=[];
  let bytes=0;
  for(;;) {
   const {done,value}=await reader.read();
   if(done) break;
   bytes+=value.byteLength;
   if(bytes>mcpUploadBytes) { reader.cancel().catch(()=>{}); return null; }
   chunks.push(value);
  }
  const joined=new Uint8Array(bytes);
  let at=0;
  for(const chunk of chunks) { joined.set(chunk,at); at+=chunk.byteLength; }
  return {text:new TextDecoder().decode(joined),bytes};
 }
 async function mcpEndpoint(s) {
  if(s.url.pathname.endsWith('/metadata')) {
   const authServer=varsOf(s,mcp.authorizationServerEnv)||(spec.authHostEnv&&varsOf(s,spec.authHostEnv)?'https://'+varsOf(s,spec.authHostEnv):'');
   return s.request.method==='GET'?mcp.metadata(s,authServer):mcp.notAllowed(s,'GET');
  }
  if(s.request.method!=='POST') return mcp.notAllowed(s,'POST');
  const length=Number(s.request.headers.get('content-length'));
  if(Number.isFinite(length)&&length>mcpUploadBytes) return mcpTooLarge(s);
  try { if(!await mcpAdmit(s)) return mcp.challenge(s); }
  catch(error) { return error?.status===401||error?.status===403?mcp.challenge(s):failure(s,error); }
  let body;
  try { body=await mcpBody(s.request); } catch { return mcp.error(s,null,-32700,'parse error',400); }
  if(!body) return mcpTooLarge(s);
  let message;
  try { message=JSON.parse(body.text); } catch { return mcp.error(s,null,-32700,'parse error',400); }
  if(!message||typeof message!=='object'||Array.isArray(message)||message.jsonrpc!=='2.0'||typeof message.method!=='string')
   return mcp.error(s,message?.id,-32600,'invalid request',400);
  const {id,method,params}=message;
  if(body.bytes>maxBlobBytes&&!(method==='tools/call'&&params?.name==='upload_file')) return mcpTooLarge(s);
  s.mcpBodyBytes=body.bytes;
  if(id===undefined) return mcp.accepted(s);
  switch(method) {
   case 'initialize': return mcp.initialize(s,id,params,spec.version??'0.15.0');
   case 'ping': return mcp.result(s,id,{});
   case 'tools/list': {
    const tools=[...toolsOf(s.entry,s.entries,s).values()].filter(tool=>listed(s.entry,tool)).map(toolDefinition);
    return mcp.result(s,id,{tools});
   }
   case 'tools/call': {
    if(!params||typeof params.name!=='string') return mcp.error(s,id,-32602,'invalid params');
    return mcp.result(s,id,await mcpCall(s,params.name,params.arguments??{}));
   }
  }
  return mcp.error(s,id,-32601,'method not found');
 }
 // Executes one MCP tool call, reusing HTTP stages 7–10 and mapping the HTTP response to a tool result.
 async function mcpCall(s,name,args) {
  const tool=toolsOf(s.entry,s.entries,s).get(name);
  if(!tool) return mcp.missing();
  const t={...s,trace:[...s.trace],setCookies:[],record:tool.record,pathArgs:{}};
  if(!tool.upload&&(s.mcpBodyBytes??0)>maxBlobBytes) return mcp.toolResult(failure(t,Object.assign(new Error('invalid_argument'),{status:400,field:'body'})));
  if(!args||typeof args!=='object'||Array.isArray(args)) return mcp.toolResult(failure(t,Object.assign(new Error('invalid_argument'),{status:400,field:'body'})));
  const {[mcp.idempotencyArgument]:idempotencyKey,...rest}=args;
  // Move `arguments._idempotency_key` into the `Idempotency-Key` header before stages 7–10 so hooks
  // treat HTTP and MCP identically (ignoring any header sent directly on the MCP POST). Non-string or
  // invalid values become `''` so writes reject them with 400 `idempotency_key`.
  const headers=new Headers(s.request.headers);
  headers.delete('idempotency-key');
  if(idempotencyKey!==undefined&&idempotencyKey!==null) {
   try { if(typeof idempotencyKey!=='string') throw 0; headers.set('idempotency-key',idempotencyKey); }
   catch { headers.set('idempotency-key',''); }
  }
  t.request=new Request(s.request.url,{method:s.request.method,headers});
  t.mcp={arguments:rest};
  if(tool.upload) {
   const bytes=mcp.bytesOf(args.content);
   if(!bytes) return mcp.toolResult(failure(t,Object.assign(new Error('invalid_argument'),{status:400,field:'content'})));
   t.mcp.blob={bytes,contentType:String(args.content_type??'').split(';',1)[0].trim().toLowerCase()};
  }
  for(const stage of [subject,decode,judge]) {
   const passed=await stage(t);
   if(Result$isError(passed)) return mcp.toolResult(Result$Error$0(passed));
  }
  const response=await execute(t);
  // Read calls skip audit rows (matching HTTP); log grant id and tool name for observability.
  if(t.record.module&&c.tag(t.record.module.effect)==='read')
   try { console.log(JSON.stringify({yumemi:'mcp.read',grant:t.grant??null,tool:name,entry:t.entry.name,status:response.status})); } catch {}
  return mcp.toolResult(response);
 }
 return {sessionCookie,cookies,signBrowser,verifyBrowser,host,route,origin,browser,admit,resolve,subject,decode,judge,execute,apiEncode,routesFor,
  logicFailureStatus:failureStatus,failure,response,emptyResponse,outcomeResponse};
}
