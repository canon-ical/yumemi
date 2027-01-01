// yumemi yumemi/server — Per-owner encryption keys for `Sealed(String, OwnerKey)` columns on apps
// declaring `pub const seals: List(Seal)` (`for_staff` columns continue using the single KEK in `sealed_ffi.mjs`).
//
// - Each owner (`PerOwner(entity)` row) gets a random 32-byte DEK stored in `framework.<seal>_key`, wrapped
//   with AES-GCM under the KEK. Wrap AAD is `<seal>_key\n<ownerKey>`; `key_id` stores the KEK's `sha256:` fingerprint.
// - Value AAD is `<entityModule>\n<ownerKey>\n<rowKey>` (prevents ciphertext transplantation across owners/entities/rows).
// - Wire format matches `sealed_ffi.mjs`: 1-byte version (`1`), 12-byte nonce, ciphertext + 16-byte tag (stored as hex in `bytea`).
// - KEKs (base64 32 bytes) are read via `Target.secret(kek)`. Wrapping always uses `kek`; unwrapping picks
//   `kek` or `previous` by matching `key_id`.
// - DEK rows are created lazily outside write transactions (autocommit). Races resolve with `ON CONFLICT DO NOTHING`
//   followed by re-reading the winning row.
// - Read fields carry a `SealedValue` wrapper whose `value` stays null until `openOut()` decrypts it inside
//   runtime `invoke`. Gleam code has no decrypt function.
//
// - Key rotation (`rekeySeal`, cron `Rekey(seal:)`): rewraps DEKs wrapped with `previous` under `kek` using
//   per-row CAS inside paged transactions. Safe to interrupt and resume across ticks.
//
// Never log or include keys, plaintexts, wrapped DEKs, or ciphertexts in errors (code/status only).
import { inputOf } from '../sealed_ffi.mjs';
import { List$isEmpty, List$isNonEmpty, List$NonEmpty$first, List$NonEmpty$rest } from '../../gleam.mjs';
import { Option$isNone, Option$isSome, Option$Some$0 } from '../../../gleam_stdlib/gleam/option.mjs';
import { Outcome$isDone, Outcome$Done$0 } from '../step.mjs';

const VERSION=1;
const enc=new TextEncoder(),dec=new TextDecoder();
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const unhex=text=>{
 const clean=String(text).replace(/^\\x/,'');
 if(clean.length%2||/[^0-9a-f]/i.test(clean)) throw fail('sealed_version');
 return Uint8Array.from(clean.match(/../g)??[],h=>parseInt(h,16));
};
const b64=bytes=>btoa(String.fromCharCode(...bytes));
const unb64=text=>Uint8Array.from(atob(String(text)),ch=>ch.charCodeAt(0));

function fail(code,status=503) {
 return Object.assign(new Error(code),{code,status});
}

export const wrapAad=(seal,owner)=>seal+'_key\n'+owner;
export const valueAad=(entity,owner,row)=>entity+'\n'+owner+'\n'+row;

/// Normalizes owner/row keys to match canonical SQL output (`uuid` lowercase dashed, integer decimal with `-0` -> `0`,
/// others unchanged) so write-side AAD and DEK lookups match read-side DB rows.
export function canonicalKey(kind,raw) {
 const text=String(raw);
 switch(kind) {
  case 'uuid': {
   const digits=text.replace(/^\{(.*)\}$/,'$1').replace(/-/g,'').toLowerCase();
   if(!/^[0-9a-f]{32}$/.test(digits)) return text;
   return [digits.slice(0,8),digits.slice(8,12),digits.slice(12,16),digits.slice(16,20),digits.slice(20)].join('-');
  }
  case 'integer': case 'bigint': case 'smallint': {
   const n=/^\s*[+-]?[0-9]+\s*$/.test(text)?Number(text):NaN;
   return Number.isSafeInteger(n)?String(n===0?0:n):text;
  }
  default: return text;
 }
}

// ── Envelope format (1-byte version + 12-byte nonce + ciphertext + 16-byte tag) ──

async function sealBytes(key,plain,aad) {
 const nonce=crypto.getRandomValues(new Uint8Array(12));
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:enc.encode(aad)},key,plain));
 const out=new Uint8Array(13+cipher.length);out[0]=VERSION;out.set(nonce,1);out.set(cipher,13);
 return out;
}

async function openBytes(key,sealed,aad) {
 if(sealed.length<29||sealed[0]!==VERSION) throw fail('sealed_version');
 try {
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:sealed.slice(1,13),additionalData:enc.encode(aad)},key,sealed.slice(13)));
 } catch { throw fail('sealed_open'); }
}

/// Converts a `bytea` column value (`Uint8Array`, `ArrayBuffer`, or optional `\x`-prefixed hex string) to bytes.
export function sealedBytes(value) {
 if(value instanceof Uint8Array) return value;
 if(value instanceof ArrayBuffer) return new Uint8Array(value);
 if(typeof value==='string') return unhex(value);
 throw fail('sealed_version');
}

// ── KEK ──

async function loadKek(t,name) {
 const text=await t.secret(name);
 if(text===null||text===undefined) return null;
 let raw;
 try { raw=unb64(text); } catch { throw fail('seal_kek_invalid'); }
 if(raw.length!==32) { raw.fill(0); throw fail('seal_kek_invalid'); }
 const id='sha256:'+hex(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)));
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 raw.fill(0);
 return {id,key};
}

/// Loads the active wrapping key (`kek`). Fails closed with 503 `seal_kek_missing` if absent.
async function currentKek(t,seal) {
 const found=await loadKek(t,seal.kek);
 if(!found) throw fail('seal_kek_missing');
 return found;
}

/// Selects the key matching `keyId` from `kek` or `previous`, or throws `key_id_mismatch`.
async function kekFor(t,seal,current,keyId) {
 if(String(keyId)===current.id) return current;
 const previous=seal.previous?await loadKek(t,seal.previous):null;
 if(previous&&String(keyId)===previous.id) return previous;
 throw fail('key_id_mismatch');
}

async function unwrapDek(t,seal,owner,row) {
 const current=await currentKek(t,seal);
 const wrapping=await kekFor(t,seal,current,row.key_id);
 const raw=await openBytes(wrapping.key,sealedBytes(row.dek),wrapAad(seal.name,owner));
 try { return await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']); }
 finally { raw.fill(0); }
}

/// Fetches an owner's DEK (creating it if `create` is true). `db` must run outside the write transaction.
async function dekFor({SQL,db,t,seal,owner,create}) {
 const getKey='framework/seal_'+seal.name+'_get',putKey='framework/seal_'+seal.name+'_put';
 const [found]=await db.query(SQL[getKey],[owner],getKey);
 if(found) return unwrapDek(t,seal,owner,found);
 if(!create) return null;
 const current=await currentKek(t,seal);
 const fresh=crypto.getRandomValues(new Uint8Array(32));
 try {
  const wrapped=await sealBytes(current.key,fresh,wrapAad(seal.name,owner));
  let inserted;
  try { inserted=await db.query(SQL[putKey],[owner,hex(wrapped),current.id],putKey); }
  catch(error) { throw Object.assign(fail('seal_key_write'),{sqlstate:typeof error?.code==='string'?error.code:undefined}); }
  if(inserted.length) return await crypto.subtle.importKey('raw',fresh,'AES-GCM',false,['encrypt','decrypt']);
 } finally { fresh.fill(0); }
 const [winner]=await db.query(SQL[getKey],[owner],getKey);
 if(!winner) throw fail('seal_key_write');
 return unwrapDek(t,seal,owner,winner);
}

/// Encrypts `sealed.for_owner(value)` under the owner's DEK and returns hex suitable for a `bytea` parameter.
export async function sealForOwner({SQL,db,t,seal,entity,owner,row,request}) {
 const plain=inputOf(request);
 const dek=await dekFor({SQL,db,t,seal,owner:String(owner),create:true});
 return hex(await sealBytes(dek,enc.encode(plain),valueAad(entity,String(owner),String(row))));
}

// ── Decrypted value wrapper ──

const held=new WeakMap();

/// Wrapper whose `value` stays null until decrypted. Ciphertext and AAD inputs remain private in a `WeakMap`.
export class SealedValue {
 constructor() { this.value=null; Object.seal(this); }
}

/// Called by generated decoders (`sealedOwner(col, seal, entity, owner, row)`). Returns null for SQL NULL.
export function sealedOwner(raw,seal,entity,owner,row) {
 if(raw==null) return null;
 const value=new SealedValue();
 held.set(value,{raw,seal,entity,owner:String(owner),row:String(row)});
 return value;
}

/// Decrypts a `SealedValue` in place. Throws on missing key, AAD mismatch, or version mismatch.
async function openValue({SQL,db,t,seals},value) {
 const item=held.get(value);
 if(!item) return;
 const seal=seals[item.seal];
 if(!seal) throw fail('seal_unknown');
 const dek=await dekFor({SQL,db,t,seal,owner:item.owner,create:false});
 if(!dek) throw fail('sealed_open');
 const plain=await openBytes(dek,sealedBytes(item.raw),valueAad(item.entity,item.owner,item.row));
 try { value.value=dec.decode(plain); } finally { plain.fill(0); }
 held.delete(value);
}

/// Decrypts every `SealedValue` inside a Service output object. Called by `invoke` after read authorization passes.
export async function openOut(context,out) {
 const found=[];
 const seen=new Set();
 const walk=value=>{
  if(value==null||typeof value!=='object'||seen.has(value)) return;
  seen.add(value);
  if(value instanceof SealedValue) { found.push(value); return; }
  if(Outcome$isDone(value)) { walk(Outcome$Done$0(value)); return; }
  if(Option$isNone(value)||List$isEmpty(value)) return;
  if(Option$isSome(value)) { walk(Option$Some$0(value)); return; }
  if(List$isNonEmpty(value)) {
   for(let cur=value;List$isNonEmpty(cur);cur=List$NonEmpty$rest(cur)) walk(List$NonEmpty$first(cur));
   return;
  }
  if(Array.isArray(value)) { for(const item of value) walk(item); return; }
  for(const key of Object.keys(value)) walk(value[key]);
 };
 walk(out);
 for(const value of found) await openValue(context,value);
}

// ── Key rotation (cron `Rekey`) ──

/// Rows per page and pages per cron tick (up to 1,000 rows per tick).
export const rekeyPageRows=100;
export const rekeyPages=10;

/// Rewraps DEKs encrypted with `previous` under `kek` using `framework/seal_<name>_rekey_{page,swap,count}`.
/// Returns `{rewrapped, failed, remaining, unknown}`. No-ops when `previous` is absent or matches `kek`.
export async function rekeySeal({db,run,statement,t,seal,pageRows=rekeyPageRows,pages=rekeyPages}) {
 const current=await currentKek(t,seal);
 let previous=seal.previous?await loadKek(t,seal.previous):null;
 if(previous&&previous.id===current.id) previous=null;
 const key=suffix=>'framework/seal_'+seal.name+'_rekey_'+suffix;
 let rewrapped=0,failed=0;
 for(let page=0;previous&&page<pages;page++) {
  // Failed rows retain their old key_id, so offset past them to keep paging forward.
  const rows=await run(db,key('page'),[previous.id,pageRows,failed]);
  if(!rows.length) break;
  const swaps=[];
  for(const row of rows) {
   const owner=String(row.owner);
   let raw=null;
   try {
    raw=await openBytes(previous.key,sealedBytes(row.dek),wrapAad(seal.name,owner));
    const wrapped=await sealBytes(current.key,raw,wrapAad(seal.name,owner));
    swaps.push(statement(key('swap'),[owner,hex(wrapped),current.id,hex(sealedBytes(row.dek)),String(row.key_id)]));
   } catch { failed++; }
   finally { raw?.fill(0); }
  }
  if(swaps.length) {
   const results=await db.transaction(swaps);
   for(const result of results??[]) if(Array.isArray(result)&&result.length) rewrapped++;
  }
  if(rows.length<pageRows) break;
 }
 const [count]=await run(db,key('count'),[current.id,previous?.id??null]);
 return {rewrapped,failed,remaining:Number(count?.remaining??0),unknown:Number(count?.unknown??0)};
}
