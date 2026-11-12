// yumemi yumemi/server ── 媒体の置き場と認可(0.16.0、yumemi-016-b11a)。`pub const blobs: server.Blobs` を宣言した app の
// runtime が使う部品。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」「契約の働き 9〜11」。
//
// - 置き場の契約 `BlobStore`(`target.mjs` の `blobs`):Workers は R2 の binding(`r2Store`)、Lambda は S3 の API
//   (`aws/s3.mjs`)。どちらも落ちたら `TargetError('blobs_unavailable')`(503)
// - 記録:★ の口(Attached の port)が `x.blobs.put` で上げると、置き場より先に `framework.blob` に 1 行(key・上げた
//   party(`record_party` のときだけ)・時刻)を書く。行だけ残っても媒体が無いだけで、掃除が消す
// - 付いた印:`Blob` の Args を持つ書きの Service を走らせる前に、その key の行に `attached_at` を立てる(`record_party` なら
//   上げた party と書く party が同じ行だけ)。Service が落ちても印は残る ── 消し過ぎより残し過ぎを取る
// - 掃除:付かないまま `orphan_hours` を過ぎた行を消してから、その key の媒体を置き場から消す(行が先 ── 同じ時に付いた行の
//   媒体を消さない)。起床は冪等キーの掃除と同じ(`cron.mjs` の `purgeIdempotency` が `sweepBlobs` を呼ぶ)
// - 認可の読み:`http.mjs` が `<入口の prefix>/_yumemi/media/<kind>/<id>/<key>` を答える(`BlobAccess` の表、読めなければ 404)
import { TargetError } from './target.mjs';

/** 媒体の読みの口の path(入口の prefix の後) */
export const mediaPath='/_yumemi/media/';
/** 掃除の 1 回の行の数と、1 回の起床で回す回数の上限 */
export const sweepBatch=100;
export const sweepRounds=10;

/** R2 の binding を契約 `BlobStore` に包む。binding が無ければ null */
export function r2Store(binding) {
 if(!binding||typeof binding.get!=='function'||typeof binding.put!=='function') return null;
 return {
  async get(key) {
   const object=await binding.get(key);
   if(!object) return null;
   const body=new Uint8Array(await object.arrayBuffer());
   return {body,contentType:object.httpMetadata?.contentType??null,size:body.byteLength,etag:object.httpEtag??(object.etag?`"${object.etag}"`:null)};
  },
  async put(key,body,{contentType}={}) {
   await binding.put(key,body,contentType?{httpMetadata:{contentType}}:undefined);
  },
  async delete(key) { await binding.delete(key); },
  async list({prefix='',cursor=null,limit=1000}={}) {
   const listed=await binding.list({prefix:prefix||undefined,cursor:cursor||undefined,limit});
   return {
    keys:(listed?.objects??[]).map(o=>({key:o.key,size:o.size,uploaded:o.uploaded instanceof Date?o.uploaded.toISOString():o.uploaded??null})),
    cursor:listed?.truncated?listed.cursor??null:null,
   };
  },
  // R2 の binding は presign を持たない(Workers の直の上げは B11b の multipart)
  presign:null,
 };
}

/** 置き場の口の失敗を `TargetError('blobs_unavailable')` に揃える */
export function guarded(store) {
 const wrap=fn=>async(...args)=>{
  try { return await fn(...args); }
  catch(cause) { if(cause instanceof TargetError) throw cause; throw new TargetError('blobs_unavailable',{cause}); }
 };
 return {
  get:wrap(store.get),put:wrap(store.put),delete:wrap(store.delete),list:wrap(store.list),
  presign:typeof store.presign==='function'?wrap(store.presign):null,
 };
}

/** Target の置き場 `name`。無ければ `TargetError('blobs_unavailable')` */
export function storeOf(t,name) {
 const store=typeof t?.blobs==='function'?t.blobs(name):null;
 if(!store) throw new TargetError('blobs_unavailable');
 return store;
}

// 媒体の型 → 拡張子(上げた媒体の key の末尾)
const extensions={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp','image/avif':'avif','image/svg+xml':'svg','video/mp4':'mp4','video/quicktime':'mov','application/pdf':'pdf'};
const segment=/^[a-z0-9][a-z0-9_-]*$/;

/** 新しい key(`<prefix>/<uuid>.<ext>`)。prefix は `[a-z0-9][a-z0-9_-]*` の区間の並び(`/` で区切る) */
export function newKey(prefix,contentType,extension) {
 const parts=String(prefix??'').split('/').filter(Boolean);
 if(!parts.length||!parts.every(part=>segment.test(part))) throw Object.assign(new Error('invalid_argument'),{status:400,field:'prefix'});
 const type=String(contentType??'').split(';',1)[0].trim().toLowerCase();
 const ext=extension??extensions[type]??'bin';
 if(!/^[a-z0-9]{1,8}$/.test(ext)) throw Object.assign(new Error('invalid_argument'),{status:400,field:'extension'});
 return parts.join('/')+'/'+crypto.randomUUID()+'.'+ext;
}

/**
 * ★ の口に渡す `x.blobs`。`config` は生成の宣言(`{store, recordParty, orphanHours, access}`)、`s` は要求の state、`t` は Target。
 * `put(body, {contentType, prefix, extension?})` は記録してから置き、key を返す。get・delete・list・presign は置き場のまま。
 */
export function portBlobs(config,s,t,run) {
 const store=()=>guarded(storeOf(t,config.store));
 return {
  async put(body,{contentType,prefix,extension}={}) {
   const key=newKey(prefix,contentType,extension);
   const party=config.recordParty?s.resolved?.party??null:null;
   await run(s.db,'framework/blob_record',[key,party,s.at]);
   await store().put(key,body,{contentType});
   return key;
  },
  get:key=>store().get(key),
  delete:key=>store().delete(key),
  list:options=>store().list(options),
  async presign(method,key,options) {
   const presign=store().presign;
   if(!presign) throw new TargetError('presign_unavailable');
   return presign(method,key,options);
  },
 };
}

/** 書きの Service の Args の `Blob` の key に付いた印を立てる(Service を走らせる前、autocommit の 1 文) */
export async function attachBlobs(config,s,keys,run) {
 if(!keys.length) return;
 const params=[[...new Set(keys)],s.at];
 if(config.recordParty) params.push(s.resolved?.party??null);
 await run(s.db,'framework/blob_attach',params);
}

// 生成の `http_runtime.mjs` が宣言を渡したときに覚える掃除の宣言(1 つの束に 1 つの app)
let declared=null;

/** 掃除の宣言を覚える(`http.mjs` が `spec.blobs` を受けたとき)。 */
export function declareSweep(config,run) {
 declared={config,run};
}

/**
 * 付かないまま `orphan_hours` を過ぎた媒体を消す。行を先に消し(`framework/blob_sweep`、付いていない条件を同じ文で見る)、
 * 消せた key の媒体を置き場から消す。媒体の消しが落ちたら `{"yumemi":"blobs.sweep_failed"}` を 1 行出して残りを続け
 * (置き場に媒体が残るだけで、行は戻さない)、最後に投げる。宣言の無い app では何もしない。
 */
export async function sweepBlobs({db,t,at=new Date().toISOString()}) {
 if(!declared) return 0;
 const {config,run}=declared;
 const before=new Date(Date.parse(at)-config.orphanHours*3600*1000).toISOString();
 const store=guarded(storeOf(t,config.store));
 let removed=0,failure=null;
 for(let round=0;round<sweepRounds;round++) {
  const rows=await run(db,'framework/blob_sweep',[before,sweepBatch]);
  for(const {key} of rows??[]) {
   try { await store.delete(key); removed++; }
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
