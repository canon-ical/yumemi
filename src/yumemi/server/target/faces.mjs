// yumemi yumemi/server ── Lambda の 1 つの関数に入れた面(0.16.0、yumemi-016-c8)。設計の正典は tech
// `_drafts/yumemi-lambda/design.v0.md` の「契約の働き 7」「契約の働き 9〜11」。
//
// - 振り分け:要求の host を入口の `<NAME>_HOST`(`t.vars`)と宣言の順に比べ、先に当たった入口を取る(app の `http.mjs` の host の
//   照合と同じ)。`media.path` と、その入口の `<prefix>` で始まる path は app。それ以外は入口の面。当たる入口が無い host と、面を
//   持たない入口は app(app が今までどおり答える ── 知らない host は app の 404)
// - 静的な file:面へ渡す前に、GET と HEAD の path を生成器の表(道 → content-type と hash)で引く。表にある道だけを関数の束の
//   `<root>/static/<面>/<道>` から読んで返す(Workers の assets と同じく worker より先)。表の hash を ETag にし、hash の無い行
//   (束ねた後に書き替わる `_yumemi/client.mjs`)は byte の sha256 から引く。`If-None-Match` が合えば 304。表にあって束に無い file は
//   値を含まない log の 1 行にして面へ渡す
// - 面 → app:面の入口に渡す env は `x.env` と同じ字だけの写しに `APP: {fetch: request => app.fetch(request, t)}` を差したもの。
//   service binding の代わりに同じ process の中で呼ぶ(面の生成物は変えない)。第 3 引数は `waitUntil` を `t.after` に写す
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { envOf } from '../target.mjs';

const cacheControl='public, max-age=0, must-revalidate';

/**
 * 振り分けの口 `(request, t, app) => Promise<Response>` を返す。
 * - `faces`:生成の殻の表。`routes` は入口の宣言の順の `{host: '<NAME>_HOST', prefix, face: 面の名 | null}`、`media` は
 *   `server.media` の path(無ければ null)、`modules` は面の名 → 面の入口の module(`default` か名前の `fetch` を持つ)
 * - `statics`:面の名 → `[道, content-type, hash | null]` の並び
 * - `root`:関数の束の根(殻が `LAMBDA_TASK_ROOT` か cwd を渡す)、`log`:1 行を受ける関数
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

// path が prefix そのものか、その下か。空の prefix と `/` は全部
const under=(pathname,prefix)=>!prefix||prefix==='/'||pathname===prefix||pathname.startsWith(prefix+'/');

const decoded=pathname=>{try {return decodeURIComponent(pathname);} catch {return null;}};

// 束の file を読んで返す。読めなければ null
async function serve(request,full,{type,hash}) {
 let bytes;
 try {bytes=await fs.readFile(full);} catch {return null;}
 const etag=`"${hash??crypto.createHash('sha256').update(bytes).digest('hex').slice(0,12)}"`;
 const headers={'content-type':type,etag,'cache-control':cacheControl};
 if(matches(request.headers.get('if-none-match'),etag)) return new Response(null,{status:304,headers});
 return new Response(request.method==='HEAD'?null:bytes,{status:200,headers:{...headers,'content-length':String(bytes.length)}});
}

const matches=(given,etag)=>typeof given==='string'&&given.split(',').map(item=>item.trim().replace(/^W\//,'')).some(item=>item==='*'||item===etag);
