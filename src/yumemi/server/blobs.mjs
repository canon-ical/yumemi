// yumemi yumemi/server ── 媒体の置き場と認可(0.16.0、yumemi-016-b11a)。`pub const blobs: server.Blobs` を宣言した app の
// runtime が使う部品。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」「契約の働き 9〜11」。
//
// - 置き場の契約 `BlobStore`(`target.mjs` の `blobs`):Workers は R2 の binding(`r2Store`)、Lambda は S3 の API
//   (`aws/s3.mjs`)。どちらも落ちたら `TargetError('blobs_unavailable')`(503)
// - 記録:★ の口(Attached の port)が `x.blobs.put` で上げると、置き場より先に `framework.blob` に 1 行(key・上げた
//   party(`record_party` のときだけ)・時刻)を書く。行だけ残っても媒体が無いだけで、掃除が消す
// - 付いた印:`Blob` の Args を持つ書きの Service の書きの transaction の中で、その key の行を確かめて `attached_at` を立てる
//   (在る・まだ付いていない・`orphan_hours` の内。`record_party` なら上げた party と書く party が同じで、付いた key も通す。
//   外れれば業務の失敗 `blob_not_found` で書きごと取り消す)。書きが落ちれば印も立たない(`claimBlobs`)
// - 掃除:付かないまま `orphan_hours` を過ぎた行を消してから、その key の媒体を置き場から消す(行が先 ── 同じ時に付いた行の
//   媒体を消さない)。起床は冪等キーの掃除と同じ(`cron.mjs` の `purgeIdempotency` が `sweepBlobs` を呼ぶ)
// - 認可の読み:`http.mjs` が `<入口の prefix>/_yumemi/media/<kind>/<id>/<key>` を答える(`BlobAccess` の表、読めなければ 404)
import { TargetError } from './target.mjs';

/** 媒体の読みの口の path(入口の prefix の後) */
export const mediaPath='/_yumemi/media/';
/** 掃除の 1 回の行の数と、1 回の起床で回す回数の上限 */
export const sweepBatch=100;
export const sweepRounds=10;

/**
 * 置き場の key の形(B11a r2 ── ゲート 2 の P1-4):空でない字で、`/` で割った区間に空・`.`・`..` が無い。外れれば
 * `code: 'invalid_key'` で投げる(`guarded` は包まない)。S3 の URL は `.`・`..` の区間を畳んで別の object を指し、R2 の
 * binding は字のまま扱うので、2 つの指し先で読む物が違わないよう両方の口で断る
 */
export function checkKey(key) {
 if(!validKey(key)) throw Object.assign(new Error('invalid blob key'),{code:'invalid_key',status:null});
 return key;
}
export const validKey=key=>typeof key==='string'&&key!==''&&!key.split('/').some(part=>part===''||part==='.'||part==='..');

/**
 * 置き場へ置く本文の形(B11a r2 ── ゲート 2 の P2):字・`Uint8Array`・`ArrayBuffer` だけ。外れれば `code: 'invalid_body'` で
 * 投げる(`Blob`・stream を S3 の口が黙って 0 byte にし、R2 の binding だけが受ける ── Workers だけで通る ★ を作らない)
 */
export function checkBody(body) {
 if(typeof body==='string'||body instanceof Uint8Array) return body;
 if(body instanceof ArrayBuffer) return new Uint8Array(body);
 throw Object.assign(new Error('blob body must be a string, Uint8Array or ArrayBuffer'),{code:'invalid_body',status:null});
}

// 呼び手の誤り(口の落ちでない)── `guarded` は包まずそのまま投げる。どれも status は null:★ の口の `x.blobs` の誤りは ★ の
// 誤りなので、要求は内部の失敗の 503 `unavailable` と log の 1 行(code だけ、値は出さない)で終わる(B11a r3 ── ゲート 2 の
// 2 回目の P2-2。`aws/apigateway.mjs` の `invalid_body` と同じ)
const argumentCodes=new Set(['invalid_key','invalid_body','invalid_method','invalid_expires','content_type_missing']);

/** R2 の binding を契約 `BlobStore` に包む。binding が無ければ null */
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
  // R2 の binding は presign を持たない(Workers の直の上げは B11b の multipart)
  presign:null,
 };
}

/** 置き場の口の失敗を `TargetError('blobs_unavailable')` に揃える(key・本文・presign の引数の誤りは口の落ちでないのでそのまま) */
export function guarded(store) {
 const wrap=fn=>async(...args)=>{
  try { return await fn(...args); }
  catch(cause) { if(cause instanceof TargetError||argumentCodes.has(cause?.code)) throw cause; throw new TargetError('blobs_unavailable',{cause}); }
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
   checkBody(body);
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

/**
 * 書きの Service の Args の `Blob` の key に付いた印を、Service の書きの transaction の中で立てる(B11a r2 ── ゲート 2 の P1-1、
 * musearch の `claimPostBlobsStatements` と同じ形)。`s.db` を包み、次に commit する transaction の lock の文の後に
 * `framework/blob_attach` の 1 文を足す。その文は行を `FOR UPDATE` で引き、全部の key が「在る・まだ付いていない・
 * `orphan_hours` の内」(`record_party` なら「在る・上げた party と書く party が同じ・付いているか `orphan_hours` の内」──
 * B11a r3、編集の画面の送り直し)を満たすときだけ `attached_at` を立て(付いた時刻は最初のまま)、外れれば
 * RAISE(P0001 `blob_not_found`)で transaction ごと取り消す ── 書きが落ちれば印も立たず、key を知るだけでは他人の媒体を
 * 自分の行に付けられない。足すのは 1 回 commit するまで(40001 のやり直し・★ の `db_error` の走らせ直しも同じ包みを通る)。
 * 足した文の返りは取り除いて返す(runtime は返りを文の順で読む)。返りの `close()` で包みを止める(Service が返った後)。
 * 断り(`reject`)の transaction は包みを通さない ── 包む前の db を `s.unclaimedDb` に置き、runtime の `reject` がそれで組む
 * (B11a r3 ── ゲート 2 の 2 回目の P1-2。断りで印が立つと同じ key の送り直しが `blob_not_found` になり、上げ直すしかない)。
 * `statement` は生成の runtime の `statement(key, params)`。
 */
export function claimBlobs(config,s,keys,statement) {
 const db=s.db;
 let open=true;
 const params=[[...new Set(keys)],s.at,new Date(Date.parse(s.at)-config.orphanHours*3600*1000).toISOString()];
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

// 生成の `http_runtime.mjs` が宣言を渡したときに覚える掃除の宣言(1 つの束に 1 つの app)
let declared=null;

/** 掃除の宣言を覚える(`http.mjs` が `spec.blobs` を受けたとき)。 */
export function declareSweep(config,run) {
 declared={config,run};
}

/** 掃除の宣言を覚えたか(宣言の無い app の起床は Target を組まない) */
export const sweepDeclared=()=>declared!==null;

/**
 * 付かないまま `orphan_hours` を過ぎた媒体を消す。行を先に消し(`framework/blob_sweep`、付いていない条件を同じ文で見る)、
 * 消せた key の媒体を置き場から消す。媒体の消しが落ちたら `{"yumemi":"blobs.sweep_failed"}` を 1 行出して残りを続け
 * (置き場に媒体が残るだけで、行は戻さない)、最後に投げる。log の行に key は出さないので、消せなかった媒体は行も log も
 * 無く二度と追えない(置き場の側の生涯の決まりで消す)。
 * 宣言の無い app では何もしない。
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
