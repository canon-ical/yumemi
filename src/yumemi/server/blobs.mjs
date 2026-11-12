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
// - 大きな上げ(B11b):★ の口の `x.blobs.upload` が key を作って記録し、multipart を始めて部分ごとの PUT の URL を返す。
//   Lambda(S3)は UploadPart を presign した URL で本文は関数を通らない。Workers(R2 の binding は presign を持たない)は
//   入口の `<prefix>/_yumemi/blobs/part?t=<札>`(`http.mjs`)で、札は key・upload・番号・大きさ・期限への HMAC。どちらも部分の
//   大きさちょうどしか置けない。`x.blobs.complete`・`x.blobs.abort` は自分の付いていない行だけを終える・やめる
// - 外れた媒体(B11b):Entity の `Blob` の欄を生成器が述語にし(`framework/blob_detach`)、付いた行のうち生きた参照の無い行の
//   印を戻して時刻を今にする。戻した行は `orphan_hours` の後、まだ参照が無ければ掃除が消す
// - 変換と縁のキャッシュ(B11c、`config.edge`):媒体の読みの口の `?v=<name>` の variant を置き場の `<key>/<name>` に置いて配り、
//   公開の媒体を縁に置く(`edge.mjs`・`http.mjs`)。掃除は原本と一緒に variant も消す。★ の口の `x.blobs.purge` が行の媒体を
//   縁から消す
import { TargetError } from './target.mjs';
import { purgeRows } from './edge.mjs';

/** 媒体の読みの口の path(入口の prefix の後) */
export const mediaPath='/_yumemi/media/';
/** 掃除の 1 回の行の数と、1 回の起床で回す回数の上限 */
export const sweepBatch=100;
export const sweepRounds=10;
/** 部分の上げの口の path(入口の prefix の後、Workers だけ) */
export const partPath='/_yumemi/blobs/part';
/** 部分の大きさ(最後の外は同じ大きさ ── S3 と R2 の決まりで 5 MiB 以上)と、部分の数の上限(S3 と R2 の決まり) */
export const partBytes=10*1024*1024;
export const maxParts=10000;
/** presign の 1 回の PUT の大きさの上限(S3 の PutObject の上限 5 GiB) */
export const maxSingleBytes=5*1024*1024*1024;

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

const argumentError=(message,code)=>Object.assign(new Error(message),{code,status:null});

/** multipart の upload id と部分の番号の形(B11b)。外れれば `code: 'invalid_part'` */
export function checkPart(upload,part) {
 if(typeof upload!=='string'||upload===''||upload.length>1024) throw argumentError('multipart upload id must be a non-empty string','invalid_part');
 if(!Number.isSafeInteger(part)||part<1||part>maxParts) throw argumentError('multipart part number must be 1..10000','invalid_part');
}

/** 終えるときの部分の並び(B11b):1 つ以上、番号は 1..10000 の昇順で重ならず、etag は空でない字(256 字まで) */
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

// 呼び手の誤り(口の落ちでない)── `guarded` は包まずそのまま投げる。どれも status は null:★ の口の `x.blobs` の誤りは ★ の
// 誤りなので、要求は内部の失敗の 503 `unavailable` と log の 1 行(code だけ、値は出さない)で終わる(B11a r3 ── ゲート 2 の
// 2 回目の P2-2。`aws/apigateway.mjs` の `invalid_body` と同じ)
const argumentCodes=new Set(['invalid_key','invalid_body','invalid_method','invalid_expires','content_type_missing','invalid_part','invalid_length','invalid_size','presign_put_key','invalid_purge']);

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
  // R2 の binding は presign を持たない。大きな上げは multipart の部分を入口の口(`partPath`)で受けて置く(B11b)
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

/** 置き場の口の失敗を `TargetError('blobs_unavailable')` に揃える(key・本文・presign の引数の誤りは口の落ちでないのでそのまま) */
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
 * - `put(body, {contentType, prefix, extension?})` は記録してから置き、key を返す。get・delete・list は置き場のまま
 * - `presign('GET', key, {expires?})` は期限付きの読みの URL(Lambda だけ)
 * - `presign('PUT', {contentType, prefix, extension?, size, expires?})` は key を作って記録してから、その key・その型・その大きさ
 *   ちょうどの PUT の URL を返す(`{key, url, headers}`、Lambda だけ)。key を渡す形(`presign('PUT', key)`)は断る(B11b ──
 *   B11a のゲート 2 の P1-3。★ が渡した key に上書きさせない・記録の無い媒体を作らない)
 * - `upload({contentType, prefix, extension?, size, expires?})` は大きな上げ(B11b)。key を作って記録し、multipart を始めて
 *   `{key, upload, partBytes, parts: [{part, url, bytes}]}` を返す。上げる人は部分ごとに `url` へ `bytes` ちょうどの本文を PUT し、
 *   応答の `ETag` を集めて ★ の終えの口へ送る。Lambda は S3 へ直に(関数を通らない)、Workers は入口の部分の口へ
 * - `complete({key, upload, parts: [{part, etag}]})` と `abort({key, upload})` は、自分の(`recordParty` なら同じ party の)
 *   付いていない `orphan_hours` の内の行だけ。外れれば 404 `not_found`
 * - `purge([{kind, id}])` は行の媒体を縁のキャッシュから消す(B11c、`edge` の `cache` を宣言した app。行を非表示にした・媒体を
 *   外した書きの後に呼ぶ)。purge の設定の無い指し先・宣言の無い app は何もしない。返りは消した行の数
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

// ── 部分の上げの口の札(Workers、B11b)──────────────────────────────────────
// 札 = base64url(JSON [key, upload, part, bytes, expires]) + '.' + base64url(HMAC-SHA256(SECRET_HMAC, label + 前半))。
// S3 の presign の URL と同じく、持つ人だけがその部分をその大きさちょうどで期限までに置ける
const partLabel='yumemi.blob.part:';
const encoder=new TextEncoder();
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const unbase64url=text=>Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0));
async function partKey(t) {
 const raw=await t.secret('SECRET_HMAC');
 if(raw===null||raw===undefined||raw==='') throw new TargetError('blobs_unavailable');
 return crypto.subtle.importKey('raw',encoder.encode(String(raw)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
/** 札を作る(`claim` = `{key, upload, part, bytes, expires}`、expires は UNIX 秒) */
export async function signPart(t,{key,upload,part,bytes,expires}) {
 const body=base64url(encoder.encode(JSON.stringify([key,upload,part,bytes,expires])));
 const signature=new Uint8Array(await crypto.subtle.sign('HMAC',await partKey(t),encoder.encode(partLabel+body)));
 return body+'.'+base64url(signature);
}
/** 札を確かめる。形・署名・期限のどれかが外れれば null。`at` は要求の時刻(ISO) */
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

// 生成の `http_runtime.mjs` が宣言を渡したときに覚える掃除の宣言(1 つの束に 1 つの app)
let declared=null;

/** 掃除の宣言を覚える(`http.mjs` が `spec.blobs` を受けたとき)。 */
export function declareSweep(config,run) {
 declared={config,run};
}

/** 掃除の宣言を覚えたか(宣言の無い app の起床は Target を組まない) */
export const sweepDeclared=()=>declared!==null;

/**
 * 指し先 `target`(`'workers'`・`'lambda'`)で落とす働きの名(B11c、health の本文の `dropped`)。`edge` を宣言した app の Lambda
 * だけが返す:`images` なら `transform`(変換しない)、`cache` なら `cache`(関数の中の縁 ── 公開の媒体は前の CloudFront が持つ)。
 * 宣言の無い app・Workers は空
 */
export function droppedOn(target) {
 const edge=declared?.config.edge;
 if(!edge||target!=='lambda') return [];
 return [...(edge.images?['transform']:[]),...(edge.cache?['cache']:[])];
}

/**
 * 外れた媒体の印を戻してから(B11b、`config.detach` ── Entity に `Blob` の欄の在る app だけ)、付かないまま `orphan_hours` を
 * 過ぎた媒体を消す。戻しは `framework/blob_detach`(付いた行のうち、どの Entity の `Blob` の欄にも key が無い行の
 * `attached_at` を NULL・`created_at` を今に)を満ちる限り回す ── 行から外した媒体・消した行の媒体は、戻してから
 * `orphan_hours` の後の起床で消える(戻した後に同じ key を書けば、また付く)。消しの文も生きた参照の在る key を消さない。
 * 行を先に消し(`framework/blob_sweep`、付いていない条件を同じ文で見る)、
 * 消せた key の媒体を置き場から消す。媒体の消しが落ちたら `{"yumemi":"blobs.sweep_failed"}` を 1 行出して残りを続け
 * (置き場に媒体が残るだけで、行は戻さない)、最後に投げる。log の行に key は出さないので、消せなかった媒体は行も log も
 * 無く二度と追えない(置き場の側の生涯の決まりで消す)。
 * 宣言の無い app では何もしない。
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
   // variant(B11c、置き場の `<key>/<name>`)を原本と一緒に消す。無い key の消しも成功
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
