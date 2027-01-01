// yumemi yumemi/server — Blob storage and authorization for apps declaring `pub const blobs: server.Blobs`.
//
// - Storage contract (`BlobStore` in `target.mjs`): Workers uses R2 bindings (`r2Store`); Lambda uses
//   S3 (`aws/s3.mjs`). Transport failures throw `TargetError('blobs_unavailable')` (503).
// - Recording: when a port calls `x.blobs.put`, a row is inserted into `framework.blob` (key, optional
//   uploading party when `record_party` is enabled, timestamp) before writing to storage.
// - Claiming: inside a write Service's transaction, `claimBlobs` verifies each `Blob` argument key and
//   sets `attached_at` (must exist, be unattached, and within `orphan_hours`; with `record_party`, must
//   belong to the same party and already-attached keys are allowed). Failure raises `blob_not_found` and
//   rolls back the write transaction.
// - Sweeping: deletes rows still unattached past `orphan_hours` first, then deletes their objects from
//   storage (row deletion first avoids deleting objects attached concurrently). Run by `cron.mjs`.
// - Authorized reads: `http.mjs` serves `<prefix>/_yumemi/media/<kind>/<id>/<key>` (returns 404 if denied).
// - Multipart uploads: `x.blobs.upload` creates/records a key, starts a multipart upload, and returns
//   per-part PUT URLs. Lambda/S3 returns presigned UploadPart URLs so bodies bypass the function; Workers/R2
//   routes through `<prefix>/_yumemi/blobs/part?t=<token>` signed with HMAC over key/upload/part/size/exp.
//   `complete` and `abort` only operate on the caller's unattached rows.
// - Detaching: the generator emits `framework/blob_detach` predicates for Entity `Blob` columns so
//   unreferenced attached rows revert to unattached with `created_at = now`, qualifying for sweep after
//   `orphan_hours`.
// - Variants and edge cache (`config.edge`): media reads serve `?v=<name>` from `<key>/<name>` and cache
//   public media at the edge (`edge.mjs`, `http.mjs`). Sweeping deletes variants alongside the original.
//   `x.blobs.purge` evicts cached media for the given rows.
import { TargetError } from './target.mjs';
import { purgeRows } from './edge.mjs';

/** Media read endpoint path (appended to entry prefix). */
export const mediaPath='/_yumemi/media/';
/** Rows per sweep batch and max batches per cron tick. */
export const sweepBatch=100;
export const sweepRounds=10;
/** Multipart part upload endpoint path (appended to entry prefix; Workers only). */
export const partPath='/_yumemi/blobs/part';
/** Part size (all parts except the last; >= 5 MiB per S3/R2 rules) and max part count. */
export const partBytes=10*1024*1024;
export const maxParts=10000;
/** Maximum single presigned PUT size (S3 PutObject limit: 5 GiB). */
export const maxSingleBytes=5*1024*1024*1024;

/**
 * Validates a blob key: non-empty string with no empty, `.`, or `..` path segments. Throws with
 * `code: 'invalid_key'` (not wrapped by `guarded`). Rejecting dot segments prevents S3 URL normalization
 * and literal R2 keys from diverging.
 */
export function checkKey(key) {
 if(!validKey(key)) throw Object.assign(new Error('invalid blob key'),{code:'invalid_key',status:null});
 return key;
}
export const validKey=key=>typeof key==='string'&&key!==''&&!key.split('/').some(part=>part===''||part==='.'||part==='..');

/**
 * Validates a blob upload body: string, `Uint8Array`, or `ArrayBuffer` only. Throws with
 * `code: 'invalid_body'` so callers cannot pass `Blob`/streams that behave inconsistently across S3 and R2.
 */
export function checkBody(body) {
 if(typeof body==='string'||body instanceof Uint8Array) return body;
 if(body instanceof ArrayBuffer) return new Uint8Array(body);
 throw Object.assign(new Error('blob body must be a string, Uint8Array or ArrayBuffer'),{code:'invalid_body',status:null});
}

const argumentError=(message,code)=>Object.assign(new Error(message),{code,status:null});

/** Validates a multipart upload id and 1-based part number (`code: 'invalid_part'`). */
export function checkPart(upload,part) {
 if(typeof upload!=='string'||upload===''||upload.length>1024) throw argumentError('multipart upload id must be a non-empty string','invalid_part');
 if(!Number.isSafeInteger(part)||part<1||part>maxParts) throw argumentError('multipart part number must be 1..10000','invalid_part');
}

/** Validates multipart completion parts: non-empty, strictly ascending part numbers in 1..10000, non-empty etags (<= 256 chars). */
export function checkParts(parts) {
 if(!Array.isArray(parts)||parts.length===0||parts.length>maxParts) throw argumentError('multipart parts must be a non-empty list','invalid_part');
 let last=0;
 return parts.map(item=>{
  const part=item?.part,etag=item?.etag;
  if(!Number.isSafeInteger(part)||part<=last||part>maxParts||typeof etag!=='string'||etag===''||etag.length>256) throw argumentError('multipart parts must be ascending {part, etag}','invalid_part');
  last=part;
  return {part,etag};
 });
}

// Caller-error codes rethrown unwrapped by `guarded`. All carry `status: null` so they surface as 503 `unavailable`
// with a single log line (code only, no values).
const argumentCodes=new Set(['invalid_key','invalid_body','invalid_method','invalid_expires','content_type_missing','invalid_part','invalid_length','invalid_size','presign_put_key','invalid_purge']);

/** Wraps an R2 binding as a `BlobStore`. Returns null if absent. */
export function r2Store(binding) {
 if(!binding||typeof binding.get!=='function'||typeof binding.put!=='function') return null;
 return {
  async get(key) {
   const object=await binding.get(checkKey(key));
   if(!object) return null;
   const body=new Uint8Array(await object.arrayBuffer());
   return {body,contentType:object.httpMetadata?.contentType??null,size:body.byteLength,etag:object.httpEtag??(object.etag?`"${object.etag}"`:null)};
  },
  async put(key,body,{contentType}={}) {
   await binding.put(checkKey(key),checkBody(body),contentType?{httpMetadata:{contentType}}:undefined);
  },
  async delete(key) { await binding.delete(checkKey(key)); },
  async list({prefix='',cursor=null,limit=1000}={}) {
   const listed=await binding.list({prefix:prefix||undefined,cursor:cursor||undefined,limit});
   return {
    keys:(listed?.objects??[]).map(o=>({key:o.key,size:o.size,uploaded:o.uploaded instanceof Date?o.uploaded.toISOString():o.uploaded??null})),
    cursor:listed?.truncated?listed.cursor??null:null,
   };
  },
  // R2 bindings lack presigning; multipart parts are uploaded through the entrypoint (`partPath`).
  presign:null,
  ...(typeof binding.createMultipartUpload==='function'&&typeof binding.resumeMultipartUpload==='function'?{
   async createMultipart(key,{contentType}={}) {
    const upload=await binding.createMultipartUpload(checkKey(key),contentType?{httpMetadata:{contentType}}:undefined);
    return String(upload.uploadId);
   },
   presignPart:null,
   async uploadPart(key,upload,part,body) {
    checkPart(upload,part);
    const uploaded=await binding.resumeMultipartUpload(checkKey(key),upload).uploadPart(part,checkBody(body));
    return String(uploaded.etag);
   },
   async completeMultipart(key,upload,parts) {
    checkPart(upload,1);
    await binding.resumeMultipartUpload(checkKey(key),upload).complete(checkParts(parts).map(({part,etag})=>({partNumber:part,etag})));
   },
   async abortMultipart(key,upload) {
    checkPart(upload,1);
    await binding.resumeMultipartUpload(checkKey(key),upload).abort();
   },
  }:{}),
 };
}

/** Wraps storage errors as `TargetError('blobs_unavailable')`, passing caller-argument errors through unchanged. */
export function guarded(store) {
 const wrap=fn=>async(...args)=>{
  try { return await fn(...args); }
  catch(cause) { if(cause instanceof TargetError||argumentCodes.has(cause?.code)) throw cause; throw new TargetError('blobs_unavailable',{cause}); }
 };
 return {
  get:wrap(store.get),put:wrap(store.put),delete:wrap(store.delete),list:wrap(store.list),
  ...Object.fromEntries(['presign','createMultipart','presignPart','uploadPart','completeMultipart','abortMultipart']
   .map(name=>[name,typeof store[name]==='function'?wrap(store[name]):null])),
 };
}

/** Looks up the Target's blob store `name`. Throws `TargetError('blobs_unavailable')` if missing. */
export function storeOf(t,name) {
 const store=typeof t?.blobs==='function'?t.blobs(name):null;
 if(!store) throw new TargetError('blobs_unavailable');
 return store;
}

// Media type -> file extension used for generated blob keys
const extensions={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp','image/avif':'avif','image/svg+xml':'svg','video/mp4':'mp4','video/quicktime':'mov','application/pdf':'pdf'};
const segment=/^[a-z0-9][a-z0-9_-]*$/;

/** Generates a new key `<prefix>/<uuid>.<ext>`. Segments in `prefix` must match `[a-z0-9][a-z0-9_-]*`. */
export function newKey(prefix,contentType,extension) {
 const parts=String(prefix??'').split('/').filter(Boolean);
 if(!parts.length||!parts.every(part=>segment.test(part))) throw Object.assign(new Error('invalid_argument'),{status:400,field:'prefix'});
 const type=String(contentType??'').split(';',1)[0].trim().toLowerCase();
 const ext=extension??extensions[type]??'bin';
 if(!/^[a-z0-9]{1,8}$/.test(ext)) throw Object.assign(new Error('invalid_argument'),{status:400,field:'extension'});
 return parts.join('/')+'/'+crypto.randomUUID()+'.'+ext;
}

/**
 * Builds `x.blobs` passed to application ports. `config` is `{store, recordParty, orphanHours, access}`.
 * - `put(body, {contentType, prefix, extension?})`: records the row, writes to storage, and returns the key.
 * - `presign('GET', key, {expires?})`: presigned read URL (Lambda only).
 * - `presign('PUT', {contentType, prefix, extension?, size, expires?})`: generates and records a key and
 *   returns `{key, url, headers}` signed for exact content type and length (Lambda only). Rejects caller-supplied keys.
 * - `upload({contentType, prefix, extension?, size, expires?})`: generates/records a key, starts a multipart
 *   upload, and returns `{key, upload, partBytes, parts: [{part, url, bytes}]}`. Clients PUT exact byte slices
 *   directly to S3 (Lambda) or the entrypoint part endpoint (Workers), collecting ETags for `complete`.
 * - `complete({key, upload, parts})` / `abort({key, upload})`: allowed only for the caller's unattached rows
 *   within `orphan_hours` (otherwise 404 `not_found`).
 * - `purge([{kind, id}])`: evicts edge-cached media for the given rows; no-ops when unconfigured.
 */
export function portBlobs(config,s,t,run) {
 const store=()=>guarded(storeOf(t,config.store));
 const party=()=>config.recordParty?s.resolved?.party??null:null;
 const record=key=>run(s.db,'framework/blob_record',[key,party(),s.at]);
 async function pending(key) {
  checkKey(key);
  const params=[key,orphanBound(s.at,config.orphanHours)];
  if(config.recordParty) params.push(party());
  const rows=await run(s.db,'framework/blob_pending',params);
  if(!rows?.length) throw Object.assign(new Error('not_found'),{status:404});
 }
 return {
  async put(body,{contentType,prefix,extension}={}) {
   const key=newKey(prefix,contentType,extension);
   checkBody(body);
   await record(key);
   await store().put(key,body,{contentType});
   return key;
  },
  get:key=>store().get(key),
  delete:key=>store().delete(key),
  list:options=>store().list(options),
  async presign(method,key,options) {
   const presign=store().presign;
   if(!presign) throw new TargetError('presign_unavailable');
   if(method!=='PUT') return presign(method,key,options);
   if(typeof key==='string') throw argumentError('presign PUT makes its own key: presign(\'PUT\', {contentType, prefix, size})','presign_put_key');
   const {contentType,prefix,extension,size,expires}=key??{};
   checkSize(size,maxSingleBytes);
   checkType(contentType);
   const made=newKey(prefix,contentType,extension);
   await record(made);
   return {key:made,url:await presign('PUT',made,{expires,contentType,length:size}),headers:{'content-type':contentType}};
  },
  async upload({contentType,prefix,extension,size,expires=3600}={}) {
   checkSize(size,partBytes*maxParts);
   checkType(contentType);
   const key=newKey(prefix,contentType,extension);
   const target=store();
   if(!target.createMultipart||!(target.presignPart||target.uploadPart)) throw new TargetError('multipart_unavailable');
   if(!Number.isInteger(expires)||expires<1||expires>604800) throw argumentError('upload expires must be 1..604800 seconds','invalid_expires');
   await record(key);
   const upload=await target.createMultipart(key,{contentType});
   const count=Math.max(1,Math.ceil(size/partBytes));
   const parts=[];
   for(let part=1;part<=count;part++) {
    const bytes=part<count?partBytes:size-(count-1)*partBytes;
    const url=target.presignPart
     ?await target.presignPart(key,upload,part,{expires,length:bytes})
     :new URL(s.entry.prefix+partPath+'?t='+await signPart(t,{key,upload,part,bytes,expires:Math.floor(Date.parse(s.at)/1000)+expires}),s.url.origin).toString();
    parts.push({part,url,bytes});
   }
   return {key,upload,partBytes,parts};
  },
  async complete({key,upload,parts}={}) {
   await pending(key);
   await store().completeMultipart(key,upload,parts);
   return {key};
  },
  async abort({key,upload}={}) {
   await pending(key);
   await store().abortMultipart(key,upload);
  },
  purge:rows=>purgeRows(t,config.edge,s.entries.map(entry=>entry.prefix),mediaPath,rows,config.access),
 };
}

const orphanBound=(at,hours)=>new Date(Date.parse(at)-hours*3600*1000).toISOString();

function checkType(contentType) {
 if(typeof contentType!=='string'||!contentType.trim()) throw argumentError('the upload needs a contentType','content_type_missing');
}
function checkSize(size,limit) {
 if(!Number.isSafeInteger(size)||size<1||size>limit) throw argumentError('blob size must be 1..'+limit+' bytes','invalid_size');
}

// ── Signed multipart part tokens (Workers) ────────────────────────────────
// Format: base64url(JSON [key, upload, part, bytes, expires]) + '.' + base64url(HMAC-SHA256(SECRET_HMAC, label + body)).
// Grants permission to upload that exact part and byte length before expiration, mirroring S3 presigned URLs.
const partLabel='yumemi.blob.part:';
const encoder=new TextEncoder();
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const unbase64url=text=>Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0));
async function partKey(t) {
 const raw=await t.secret('SECRET_HMAC');
 if(raw===null||raw===undefined||raw==='') throw new TargetError('blobs_unavailable');
 return crypto.subtle.importKey('raw',encoder.encode(String(raw)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
/** Signs a part upload token (`expires` is Unix epoch seconds). */
export async function signPart(t,{key,upload,part,bytes,expires}) {
 const body=base64url(encoder.encode(JSON.stringify([key,upload,part,bytes,expires])));
 const signature=new Uint8Array(await crypto.subtle.sign('HMAC',await partKey(t),encoder.encode(partLabel+body)));
 return body+'.'+base64url(signature);
}
/** Verifies a part upload token against `at` (ISO timestamp). Returns null if malformed, invalid, or expired. */
export async function verifyPart(t,token,at) {
 if(typeof token!=='string'||token.length>4096) return null;
 const [body,signature,...rest]=token.split('.');
 if(!body||!signature||rest.length) return null;
 let claim,mac;
 try { claim=JSON.parse(new TextDecoder().decode(unbase64url(body))); mac=unbase64url(signature); } catch { return null; }
 if(!(await crypto.subtle.verify('HMAC',await partKey(t),mac,encoder.encode(partLabel+body)))) return null;
 if(!Array.isArray(claim)||claim.length!==5) return null;
 const [key,upload,part,bytes,expires]=claim;
 if(!validKey(key)||typeof upload!=='string'||!Number.isSafeInteger(part)||!Number.isSafeInteger(bytes)||!Number.isSafeInteger(expires)) return null;
 if(expires<=Math.floor(Date.parse(at)/1000)) return null;
 return {key,upload,part,bytes};
}

/**
 * Claims `Blob` argument keys inside a write Service's transaction. Wraps `s.db` so the next committed
 * transaction injects `framework/blob_attach` right after lock statements. The statement locks rows
 * `FOR UPDATE` and marks `attached_at` only if every key exists, is unattached, and is within
 * `orphan_hours` (with `record_party`, same party and already-attached keys are permitted to support
 * edits). Any violation raises P0001 `blob_not_found`, rolling back the entire transaction.
 * The injected statement's result is spliced out before returning. `close()` disables the wrapper
 * once the Service finishes. Rejection transactions bypass the wrapper via `s.unclaimedDb` so rejected
 * writes do not consume uploaded blobs.
 */
export function claimBlobs(config,s,keys,statement) {
 const db=s.db;
 let open=true;
 const params=[[...new Set(keys)],s.at,orphanBound(s.at,config.orphanHours)];
 if(config.recordParty) params.push(s.resolved?.party??null);
 s.unclaimedDb=db;
 s.db=Object.assign(Object.create(db),{
  async transaction(operations) {
   if(!open||!operations.length) return db.transaction(operations);
   const first=operations.findIndex(operation=>!operation.lock);
   const at=first<0?operations.length:first;
   const result=await db.transaction([...operations.slice(0,at),statement('framework/blob_attach',params),...operations.slice(at)]);
   open=false;
   if(Array.isArray(result)) result.splice(at,1);
   return result;
  },
 });
 return {close() { open=false; }};
}

// Registered blob sweep config (one app per bundle)
let declared=null;

/** Registers the blob sweep config (called when `http.mjs` receives `spec.blobs`). */
export function declareSweep(config,run) {
 declared={config,run};
}

/** True if a blob sweep config has been registered. */
export const sweepDeclared=()=>declared!==null;

/**
 * Capabilities dropped on `target` (`'workers'` | `'lambda'`), reported under `dropped` in health responses.
 * Returns `['transform']` / `['cache']` on Lambda when `edge` declares them; empty otherwise.
 */
export function droppedOn(target) {
 const edge=declared?.config.edge;
 if(!edge||target!=='lambda') return [];
 return [...(edge.images?['transform']:[]),...(edge.cache?['cache']:[])];
}

/**
 * Detaches unreferenced blobs (when `config.detach` is enabled) and sweeps rows that remained unattached
 * past `orphan_hours`. Rows are deleted first via `framework/blob_sweep`, then their storage objects
 * (and variants) are deleted. Deletion failures log `{"yumemi":"blobs.sweep_failed"}` without keys,
 * continue processing remaining rows, and rethrow the first error. No-ops when no sweep is registered.
 */
export async function sweepBlobs({db,t,at=new Date().toISOString()}) {
 if(!declared) return 0;
 const {config,run}=declared;
 const before=orphanBound(at,config.orphanHours);
 const store=guarded(storeOf(t,config.store));
 if(config.detach) {
  for(let round=0;round<sweepRounds;round++) {
   const rows=await run(db,'framework/blob_detach',[at,sweepBatch]);
   if((rows?.length??0)<sweepBatch) break;
  }
 }
 let removed=0,failure=null;
 for(let round=0;round<sweepRounds;round++) {
  const rows=await run(db,'framework/blob_sweep',[before,sweepBatch]);
  for(const {key} of rows??[]) {
   // Delete variants (`<key>/<name>`) alongside the original. Deleting missing keys succeeds.
   try { for(const name of Object.keys(config.edge?.variants??{})) await store.delete(key+'/'+name); await store.delete(key); removed++; }
   catch(error) {
    failure??=error;
    try { console.error(JSON.stringify({yumemi:'blobs.sweep_failed',code:error?.code??null})); } catch {}
   }
  }
  if((rows?.length??0)<sweepBatch) break;
 }
 if(failure) throw failure;
 return removed;
}
