// yumemi yumemi/server — Media variant transforms and edge caching for apps declaring
// `pub const edge: server.Edge`. These are presentation/performance optimizations that never affect
// authorization (only presentation and caching may be degraded on Lambda).
//
// - Transform (`Target.transform`): Workers converts to WebP via the Images binding. Lambda is null
//   (no on-the-fly conversion; `http.mjs` serves pre-generated `<key>/<name>` variants or falls back to original).
// - Edge cache (`Target.cache`, `EdgeCache`): Workers uses Cache API (`caches.default`) with Cloudflare
//   purge-by-tag. Lambda does not cache inside the function (`match`/`put` are null), relying on CloudFront
//   via `s-maxage` and invalidating by path via `CreateInvalidation` (`aws/cloudfront.mjs`).
//   Targets without purge configuration return null and do not cache at the edge.
// - Cacheable media (`http.mjs`): only media served to anonymous viewers (no session, browser token, or
//   API key) that passed Service gate and field checks, and without `Set-Cookie`. After caching, the read
//   is re-run once and evicted if no longer readable (mitigating concurrent unpublish races).
import { TargetError } from './target.mjs';
import { canonicalKey } from './seal.mjs';

/** Transform output format (WebP, quality 80). */
export const variantType='image/webp';
const variantQuality=80;
/** Bump when the cache layout changes to avoid reading stale entries. */
export const edgeVersion='1';
/** Max tags per purge request (Cloudflare limit). */
export const purgeTags=100;
const purgeTimeoutMs=10000;
const encoder=new TextEncoder();

/** Wraps a Cloudflare Images binding as a `Transform`. Returns null if absent. */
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
 * Normalizes a row id to its canonical SQL spelling (matching what the DB returns).
 * `access` is the generated `blobs.access` table carrying the `<id>` column's SQL type when `edge` is
 * declared (otherwise left as-is). UUID columns accept uppercase input, so without normalization an
 * edge key/tag purge would miss entries cached under a different casing.
 */
export function edgeId(access,kind,id) {
 const found=Array.isArray(access)?access.find(a=>a.kind===kind):null;
 return canonicalKey(found?.id??'text',id);
}

/** Per-row edge cache tag. Uses the first 32 hex chars of SHA-256 so raw `kind`/`id` never appear in tags. */
export async function edgeTag(kind,id) {
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(kind+'\n'+id)));
 return 'y'+edgeVersion+'-'+Array.from(digest.slice(0,16),v=>v.toString(16).padStart(2,'0')).join('');
}

/** Per-entry path prefixes for a row's media. CloudFront invalidation only allows trailing `*`, so the whole row subtree is invalidated. */
export const edgePaths=(prefixes,mediaPath,kind,id)=>[...new Set(prefixes)].map(prefix=>prefix+mediaPath+encodeURIComponent(kind)+'/'+encodeURIComponent(id)+'/*');

/**
 * Workers edge cache adapter. Returns a cache only when `<name>_ZONE` (32 hex chars), secret
 * `<name>_TOKEN` (string or Secret Store binding), and `caches.default` are all present; otherwise null.
 * `fetcher` and `caches` may be overridden in tests.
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

/** Looks up the Target's edge cache for declared env prefix `name`. Returns null if absent/unconfigured. */
export function cacheOf(t,name) {
 return typeof t?.cache==='function'?t.cache(name):null;
}

/** Looks up the Target's media transform for declared binding `binding`. Returns null on Lambda or when unbound. */
export function transformOf(t,binding) {
 return typeof t?.transform==='function'&&binding?t.transform(binding):null;
}

/**
 * Purges edge cache entries for the given rows (`x.blobs.purge`). `rows` is `[{kind, id}]` and `prefixes`
 * lists entry prefixes. Workers purges by row tag; Lambda invalidates by row path prefix per entry.
 * No-ops when purge is unconfigured. Returns the number of rows purged. IDs are canonicalized using
 * `access` so tags and paths match the cached entries.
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
