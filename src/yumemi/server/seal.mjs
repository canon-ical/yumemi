// yumemi yumemi/server ── `Sealed` の持ち主ごとの鍵(0.16.0、yumemi-016-b12a)。`pub const seals: List(Seal)` を宣言した app の
// `Sealed(String, OwnerKey)` の欄だけが通る(`for_staff` は今までどおり `sealed_ffi.mjs` の KEK 1 本)。設計の正典は tech
// `_drafts/yumemi-lambda/design.v0.md` の「B12 `Sealed` の持ち主ごとの鍵」「契約の働き 5」。
//
// - DEK は持ち主(`PerOwner(entity)` の行)ごとに 32 byte の乱数。`framework.<seal>_key`(持ち主 1 行に 1 行)に KEK の AES-GCM で
//   包んで置く。包みの AAD は `<seal>_key\n<持ち主の鍵>`(別の持ち主の行へ写すと開かない)。key_id は包んだ KEK の `sha256:` 指紋
// - 値の暗号文の AAD は `<Entity の module>\n<持ち主の鍵>\n<行の鍵>`(別の持ち主・別の Entity・別の行へ写すと開かない)
// - 形は `sealed_ffi.mjs` と同じ並び:版の 1 byte(1)・nonce 12 byte・暗号文と tag 16 byte。列は bytea(穴へは hex)
// - KEK は Target の `secret(kek)` で読む(env・binding を直に読まない)。値は base64 の 32 byte。包むのは常に `kek`、開くのは
//   包みの key_id で `kek` か `previous` を選ぶ(`previous` は key_id が `kek` と違うときだけ読む)
// - DEK の行は最初に要るとき作る(書きの transaction の外、autocommit の 1 文)。同時の 2 本は `ON CONFLICT DO NOTHING` で 1 本だけ
//   入り、負けた側は入った行を読み直して使う(musearch `muse_key.mjs` と同じ手順)
// - 読みの欄は `SealedValue`(暗号文と AAD の材料を閉じ込めた値)。codec の `encode` は `{value}` 1 欄の object を中の値に写すので、
//   開いていなければ null、開けば平文になる。開くのは runtime の `invoke` だけ(`openOut`)── Gleam に開く関数は無い
//
// - 鍵の替え(0.16.0、yumemi-016-b12b ── cron の `Rekey(seal:)`):`previous` で包んだ DEK を開いて `kek` で包み直す(`rekeySeal`)。
//   行ごとに古い dek と key_id を条件にした CAS の 1 文で、1 頁を 1 つの transaction に入れる。どの時点で落ちても各行は古い包み
//   (`previous` で開く)か新しい包み(`kek` で開く)のどちらかで、次の起床が残りを拾う。済んだ行は key_id が替わって候補から抜ける
//
// 鍵・平文・包み・暗号文を `console.*`・例外の message に載せない。例外は code(と status)だけ。
import { inputOf } from '../sealed_ffi.mjs';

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

/// 持ち主・行の鍵を、DB が返す字に揃える(`kind` は列の SQL の型)。読みの decoder は DB の字で AAD を組むので、書きも同じ字で
/// AAD と DEK の引きをする ── 入力の字のままだと、大文字の uuid で封じた値と DEK は小文字の行の字で開かない。
/// uuid は小文字の 8-4-4-4-12、integer は 10 進(`-0` は `0`)、他(text)は入力の字のまま。揃えられない字はそのまま(DB が断る)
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

// ── 封じる形(版 1 byte + nonce 12 + 暗号文と tag 16)──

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

/// 列の値を bytes に。bytea の行(Uint8Array・Buffer・ArrayBuffer)か、`\x` の付いた(付かない)hex の字を受ける。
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

/// 包む鍵(`kek`)。無ければ閉じる側(503 `seal_kek_missing`)── DEK を作らず、開かない。
async function currentKek(t,seal) {
 const found=await loadKek(t,seal.kek);
 if(!found) throw fail('seal_kek_missing');
 return found;
}

/// 包みの key_id に合う鍵を `kek` と `previous` から選ぶ。どちらとも合わなければ `key_id_mismatch`。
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

/// 持ち主の DEK を引く(無ければ作る)。`db` は `query(sql,params,key)` を持つもの(書きの transaction の外)。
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

/// 書き:`sealed.for_owner(value)` の値を持ち主の DEK で封じ、穴へ置く hex を返す。
export async function sealForOwner({SQL,db,t,seal,entity,owner,row,request}) {
 const plain=inputOf(request);
 const dek=await dekFor({SQL,db,t,seal,owner:String(owner),create:true});
 return hex(await sealBytes(dek,enc.encode(plain),valueAad(entity,String(owner),String(row))));
}

// ── 読みの値 ──

const held=new WeakMap();

/// 読みの欄の値。`value` は開くまで null。暗号文と AAD の材料は外から見えない。
export class SealedValue {
 constructor() { this.value=null; Object.seal(this); }
}

/// codec の decoder が呼ぶ(`sealedOwner(r.<列>, '<seal>', '<Entity>', r.<持ち主の列>, r.<鍵の列>)`)。列が NULL なら null。
export function sealedOwner(raw,seal,entity,owner,row) {
 if(raw==null) return null;
 const value=new SealedValue();
 held.set(value,{raw,seal,entity,owner:String(owner),row:String(row)});
 return value;
}

/// 値を開く。開けない(鍵が無い・AAD が違う・版が違う)ときは投げる。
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

/// Service の返り(`Out`)の中の `SealedValue` を全部開く。runtime の `invoke` が、読みの Service の allow が通ったときだけ呼ぶ。
export async function openOut(context,out) {
 const found=[];
 const seen=new Set();
 const walk=value=>{
  if(value==null||typeof value!=='object'||seen.has(value)) return;
  seen.add(value);
  if(value instanceof SealedValue) { found.push(value); return; }
  if(typeof value[Symbol.iterator]==='function'&&!(typeof value==='string')) { for(const item of value) walk(item); return; }
  for(const key of Object.keys(value)) walk(value[key]);
 };
 walk(out);
 for(const value of found) await openValue(context,value);
}

// ── 鍵の替え(cron の `Rekey`)──

/// 1 頁の行の数と、1 回の起床で見る頁の数(起床 1 回で最大 1,000 行。DB の往復は頁ごとに読み 1・書きの transaction 1)
export const rekeyPageRows=100;
export const rekeyPages=10;

/// `previous` で包んだ DEK を `kek` で包み直す。`run(db,key,params)` は読みの 1 文、`statement(key,params)` は transaction の文。
/// SQL は `framework/seal_<name>_rekey_{page,swap,count}`(生成器が `Rekey` を宣言した封じにだけ出す)。返りは
/// `{rewrapped, failed, remaining, unknown}`:包み直した行・`previous` の key_id なのに開けなかった行(飛ばして残す)・
/// まだ `kek` でない行・`kek` とも `previous` とも違う key_id の行。`previous` が無い(宣言・秘密の値のどちらか)なら何も書かない
export async function rekeySeal({db,run,statement,t,seal,pageRows=rekeyPageRows,pages=rekeyPages}) {
 const current=await currentKek(t,seal);
 let previous=seal.previous?await loadKek(t,seal.previous):null;
 if(previous&&previous.id===current.id) previous=null;
 const key=suffix=>'framework/seal_'+seal.name+'_rekey_'+suffix;
 let rewrapped=0,failed=0;
 for(let page=0;previous&&page<pages;page++) {
  // 開けなかった行は key_id が残るので、その数だけ飛ばす(済んだ行は key_id が替わって抜ける)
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
