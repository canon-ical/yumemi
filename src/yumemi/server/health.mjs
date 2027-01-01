// yumemi yumemi/server — Target-independent `<prefix>/_yumemi/health` handler used by generated
// shells when `server.targets` is declared (shared between Workers and Lambda shells).
//
// - Responds to GET only. Runs `SELECT 1` with a 2-second timeout; returns 200 on success and 503 on error/timeout.
//   Runs before host/auth checks (no authentication required) so routers/DNS failover can probe it directly.
// - Body: `{"target":"workers","yumemi":"0.16.0","input":"<hash>","db":"ok"}` (`db` is `ok`, `error`, or `timeout`).
//   Includes only `yumemi` and `input` from build metadata (`build.mjs`), never secrets, rows, or DB error messages.
// - Deploy scripts can compare `input` against the local build output to detect a stale standby target.
// - When `server.edge` is declared, Lambda adds dropped capabilities to `dropped` (e.g. `["transform","cache"]`).
//   Workers and apps without `server.edge` omit the field.
import { droppedOn } from './blobs.mjs';
export const healthPath='/_yumemi/health';
const timeoutMs=2000;

/**
 * Returns a handler for `GET <prefix>/_yumemi/health`. The returned function accepts `(request, open)`
 * and returns `null` for non-matching requests. `open()` returns a DB handle with `query(text, params, key)`
 * and is called only for matching health requests. `target` is the target name.
 */
export function health({build,target,prefixes}) {
 const paths=new Set(prefixes.map(prefix=>prefix+healthPath));
 return async(request,open)=>{
  if(request.method!=='GET') return null;
  let pathname;
  try { pathname=new URL(request.url).pathname; } catch { return null; }
  if(!paths.has(pathname)) return null;
  const db=await probe(open);
  const dropped=droppedOn(target);
  return new Response(JSON.stringify({target,yumemi:build.yumemi,input:build.input,db,...(dropped.length?{dropped}:{})}),{
   status:db==='ok'?200:503,
   headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'},
  });
 };
}

// Runs `SELECT 1` with `timeoutMs`. Never exposes DB error details (connection errors may contain secrets).
async function probe(open) {
 let timer;
 const timeout=new Promise(resolve=>{ timer=setTimeout(()=>resolve('timeout'),timeoutMs); });
 const query=Promise.resolve().then(()=>open().query('SELECT 1',[],'framework/health')).then(()=>'ok',()=>'error');
 try { return await Promise.race([query,timeout]); }
 finally { clearTimeout(timer); }
}
