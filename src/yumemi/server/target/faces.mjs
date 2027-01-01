// yumemi yumemi/server — Router for serving front-end faces bundled inside a single Lambda function.
//
// - Dispatch: matches the request host against each entry's `<NAME>_HOST` (`t.vars`) in declaration order.
//   Paths under `media.path` or the entry's `<prefix>` go to the app; other paths go to the entry's face.
//   Unknown hosts or entries without a face fall through to the app.
// - Static files: before invoking a face, GET/HEAD paths are checked against the generated manifest
//   (`path -> content-type, hash`). Matching files are read from `<root>/static/<face>/<path>` with ETag
//   from the manifest hash (or sha256 when unhashed, e.g. rewritten `_yumemi/client.mjs`) and 304 support.
//   Manifest entries missing on disk log one line (without values) and fall through to the face.
// - Face -> app calls: passes a string-only copy of `x.env` with `APP.fetch` wired to the in-process
//   `app.fetch(request, t)`, and maps `waitUntil` onto `t.after`.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { envOf } from '../target.mjs';

const cacheControl='public, max-age=0, must-revalidate';

/**
 * Returns a router function `(request, t, app) => Promise<Response>`.
 * - `faces`: `{routes: [{host, prefix, face}], media, modules}` emitted by the shell generator.
 * - `statics`: map of face name -> `[[path, contentType, hash | null]]`.
 * - `root`: bundle root (`LAMBDA_TASK_ROOT` or cwd); `log`: single-line logger.
 */
export function faceRouter(faces,statics,{root,log=line=>console.error(line)}) {
 const routes=Array.isArray(faces?.routes)?faces.routes:[];
 const media=typeof faces?.media==='string'&&faces.media?faces.media:null;
 const modules=faces?.modules??{};
 const tables=new Map(Object.entries(statics??{}).map(([face,rows])=>[face,new Map(rows.map(([at,type,hash])=>[at,{type,hash}]))]));
 return async function route(request,t,app) {
  const url=new URL(request.url);
  if(media&&under(url.pathname,media)) return app.fetch(request,t);
  const entry=routes.find(row=>{const host=t.vars(row.host);return typeof host==='string'&&host!==''&&host===url.host;});
  if(!entry||!entry.face||under(url.pathname,entry.prefix)) return app.fetch(request,t);
  if(request.method==='GET'||request.method==='HEAD') {
   const at=decoded(url.pathname);
   const file=at===null?undefined:tables.get(entry.face)?.get(at);
   if(file) {
    const served=await serve(request,path.join(root,'static',entry.face,at),file);
    if(served) return served;
    try { log(JSON.stringify({yumemi:'static.missing',face:entry.face,path:at})); } catch {}
   }
  }
  const module=modules[entry.face];
  const face=typeof module?.default?.fetch==='function'?module.default:module;
  if(typeof face?.fetch!=='function') throw new Error(`yumemi lambda: the face ${entry.face} has no fetch`);
  const env={...t[envOf],APP:{fetch:inner=>app.fetch(inner,t)}};
  return face.fetch(request,env,{waitUntil:work=>t.after(work),passThroughOnException(){}});
 };
}

// True if `pathname` equals `prefix` or sits beneath it. Empty prefix and `/` match everything.
const under=(pathname,prefix)=>!prefix||prefix==='/'||pathname===prefix||pathname.startsWith(prefix+'/');

const decoded=pathname=>{try {return decodeURIComponent(pathname);} catch {return null;}};

// Reads a bundled static file and builds a Response (with ETag/304), or returns null if unreadable.
async function serve(request,full,{type,hash}) {
 let bytes;
 try {bytes=await fs.readFile(full);} catch {return null;}
 const etag=`"${hash??crypto.createHash('sha256').update(bytes).digest('hex').slice(0,12)}"`;
 const headers={'content-type':type,etag,'cache-control':cacheControl};
 if(matches(request.headers.get('if-none-match'),etag)) return new Response(null,{status:304,headers});
 return new Response(request.method==='HEAD'?null:bytes,{status:200,headers:{...headers,'content-length':String(bytes.length)}});
}

const matches=(given,etag)=>typeof given==='string'&&given.split(',').map(item=>item.trim().replace(/^W\//,'')).some(item=>item==='*'||item===etag);
