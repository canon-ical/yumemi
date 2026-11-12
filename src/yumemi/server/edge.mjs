// yumemi yumemi/server ── 媒体の variant の変換と縁のキャッシュ(0.16.0、yumemi-016-b11c)。`pub const edge: server.Edge` を宣言
// した app の runtime が使う部品。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」の B11c と
// 「契約の働き 9〜11」の縁のキャッシュ。見た目と速さのための働きで、認可は変えない(決まったこと「Lambda で落としてよいのは
// 見た目と速さだけ」)。
//
// - 変換(契約 `Target.transform`):Workers は Images の binding で WebP にする。Lambda は null(変換しない ── `http.mjs` が
//   置き場の変換済みの `<key>/<name>` だけを配り、無ければ原本を配る)
// - 縁のキャッシュ(契約 `Target.cache`、`EdgeCache`):Workers は Cache API(`caches.default`)に置いて引き、purge は Cloudflare の
//   purge by tag(全データセンター)。Lambda は関数の中で引かず(`match`・`put` が null)、応答の `s-maxage` で前の CloudFront に
//   持たせ、purge は `CreateInvalidation`(path、`aws/cloudfront.mjs` の `cloudfrontCache` ── Workers の束に AWS の口を入れない)。
//   purge の設定が無い指し先は null で、縁に置かない(消せない物は置かない)
// - 縁に置く媒体(`http.mjs`):session も印も API key も無い閲覧者が、Service の門と欄の照合を通って読めた媒体だけ。応答に
//   Set-Cookie が載る要求も置かない。置いた後に同じ読みをもう一度走らせ、読めなくなっていれば消す(並んだ非表示の取りこぼし)
import { TargetError } from './target.mjs';
import { canonicalKey } from './seal.mjs';

/** 変換の出力(WebP、品質 80)。musearch `media_runtime.mjs` の variant と同じ */
export const variantType='image/webp';
const variantQuality=80;
/** 置き方を変えたら上げる(古い置き方の縁の物を引かない) */
export const edgeVersion='1';
/** 1 回の purge に載せる tag の数(Cloudflare の上限) */
export const purgeTags=100;
const purgeTimeoutMs=10000;
const encoder=new TextEncoder();

/** Images の binding を契約 `Transform` に包む。binding が無ければ null */
export function imagesTransform(binding) {
 if(!binding||typeof binding.input!=='function') return null;
 return {
  async transform(body,{width,height,fit}) {
   const options={width,fit,...(height==null?{}:{height})};
   const output=await binding.input(new Blob([body]).stream()).transform(options).output({format:variantType,quality:variantQuality});
   const response=await (typeof output?.response==='function'?output.response():output?.response??output);
   return {body:new Uint8Array(await response.arrayBuffer()),contentType:variantType};
  },
 };
}

/**
 * 行の id を列の型の正規の綴り(DB が返す字)に揃える(B11c r2 ── ゲート 2 の P0-1)。`access` は生成の `blobs.access`、`id` は
 * 媒体の path の `<id>` の列の SQL の型(`edge` を宣言した app だけが持つ。無ければ字のまま)。uuid の列は大文字でも同じ行が
 * 読めるので、縁の key・tag・purge を要求や ★ の綴りのままにすると、★ の purge が別の綴りで置いた物に届かない
 */
export function edgeId(access,kind,id) {
 const found=Array.isArray(access)?access.find(a=>a.kind===kind):null;
 return canonicalKey(found?.id??'text',id);
}

/** 縁の物の tag(行ごと)。`kind`・`id` の字を tag に持ち込まない(SHA-256 の先頭 32 桁) */
export async function edgeTag(kind,id) {
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(kind+'\n'+id)));
 return 'y'+edgeVersion+'-'+Array.from(digest.slice(0,16),v=>v.toString(16).padStart(2,'0')).join('');
}

/** 行の媒体の path の頭(入口ごと)。CloudFront の invalidation は `*` を最後にしか置けないので、行の下を全部消す */
export const edgePaths=(prefixes,mediaPath,kind,id)=>[...new Set(prefixes)].map(prefix=>prefix+mediaPath+encodeURIComponent(kind)+'/'+encodeURIComponent(id)+'/*');

/**
 * Workers の縁のキャッシュ。`env` の `<name>_ZONE`(32 桁の hex)と秘密 `<name>_TOKEN`(字か Secret Store の binding)が在り、
 * `caches.default` が在るときだけ返す。無ければ null(縁に置かない)。`fetcher` と `caches` は test が差す口。
 */
export function workersCache(env,name,{fetcher=globalThis.fetch,caches=globalThis.caches}={}) {
 const zone=env?.[name+'_ZONE'];
 const token=env?.[name+'_TOKEN'];
 const cache=caches?.default;
 if(typeof zone!=='string'||!/^[0-9a-f]{32}$/.test(zone)||!token||!cache) return null;
 async function bearer() {
  const value=typeof token==='string'?token:typeof token.get==='function'?await token.get():null;
  if(typeof value!=='string'||!value) throw new TargetError('cache_unavailable');
  return value;
 }
 return {
  front:false,
  match:async url=>(await cache.match(new Request(url)))??null,
  put:(url,response)=>cache.put(new Request(url),response),
  delete:url=>cache.delete(new Request(url)),
  async purge({tags}) {
   for(let at=0;at<tags.length;at+=purgeTags) {
    let response,body=null;
    try {
     response=await fetcher('https://api.cloudflare.com/client/v4/zones/'+zone+'/purge_cache',{
      method:'POST',
      headers:{authorization:'Bearer '+await bearer(),'content-type':'application/json'},
      body:JSON.stringify({tags:tags.slice(at,at+purgeTags)}),
      signal:AbortSignal.timeout(purgeTimeoutMs),
     });
     body=await response.json().catch(()=>null);
    } catch(cause) {
     if(cause instanceof TargetError) throw cause;
     throw new TargetError('cache_unavailable',{cause});
    }
    if(!response.ok||body?.success!==true) throw Object.assign(new TargetError('cache_unavailable'),{upstream:response.status});
   }
  },
 };
}

/** Target の縁のキャッシュ(宣言の `env`)。無い・組めない指し先は null */
export function cacheOf(t,name) {
 return typeof t?.cache==='function'?t.cache(name):null;
}

/** Target の変換(宣言の `images`)。無い指し先(Lambda)・binding の無い Workers は null */
export function transformOf(t,binding) {
 return typeof t?.transform==='function'&&binding?t.transform(binding):null;
}

/**
 * 行の媒体を縁から消す(★ の口の `x.blobs.purge`)。`rows` は `[{kind, id}]`、`prefixes` は入口の prefix の並び。Workers は
 * 行の tag、Lambda は行の path の頭(入口ごと)。purge の設定が無い指し先は何もしない(縁に置いていない)。返りは消した行の数。
 * id は `access` の列の型で正規の綴りに揃えてから tag と path にする(縁に置くときと同じ綴り)。
 */
export async function purgeRows(t,edge,prefixes,mediaPath,rows,access) {
 const cache=edge?.cache?cacheOf(t,edge.cache.env):null;
 if(!cache) return 0;
 const list=(Array.isArray(rows)?rows:[rows]).map(row=>{
  if(typeof row?.kind!=='string'||!row.kind||row.id===undefined||row.id===null||String(row.id)==='') throw Object.assign(new Error('purge rows must be [{kind, id}]'),{code:'invalid_purge',status:null});
  return {kind:row.kind,id:edgeId(access,row.kind,String(row.id))};
 });
 if(!list.length) return 0;
 await cache.purge({
  tags:[...new Set(await Promise.all(list.map(row=>edgeTag(row.kind,row.id))))],
  paths:[...new Set(list.flatMap(row=>edgePaths(prefixes,mediaPath,row.kind,row.id)))],
 });
 return list.length;
}
