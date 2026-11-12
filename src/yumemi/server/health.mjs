// yumemi yumemi/server ── 各入口の `<prefix>/_yumemi/health`(0.16.0、yumemi-016-c2)。`server.targets` を宣言した app の
// 殻(生成の `shell.mjs`)だけが使う。指し先に依らない(Workers の殻も Lambda の殻も同じ口を呼ぶ)。
//
// - GET だけを答える。`SELECT 1` を 2 秒で切り、通れば 200、落ちた・切れたら 503。router(DNS の failover ほか)は
//   これを見て利用者が書く。入口の検査(host・認証)の前に答える ── 認証は無い
// - 本文は `{"target":"workers","yumemi":"0.16.0","input":"<hash>","db":"ok"}`(`db` は `ok`・`error`・`timeout`)。
//   版の印(生成の `build.mjs`)の `yumemi` と `input` だけを載せ、秘密も行も DB の失敗の字も載せない
// - 待機の側が古い版のまま眠っていないかは、この `input` と手元の生成物の `input` を比べて見る(deploy の台本の仕事)
// - `server.edge` を宣言した app の Lambda は、落とした働きの名を `dropped` に足す(B11c、`["transform","cache"]` ── 変換と関数の
//   中の縁のキャッシュ)。宣言の無い app・Workers の本文は変わらない
import { droppedOn } from './blobs.mjs';
export const healthPath='/_yumemi/health';
const timeoutMs=2000;

/**
 * `<prefix>/_yumemi/health` の GET を答える口を返す。返る口は `(request, open)` を受け、答えない要求には null。
 * `open()` は DB(`query(text, params, key)` を持つ)を返す ── health の要求にだけ開く。`target` は指し先の名。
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

// `SELECT 1` を `timeoutMs` で切る。DB の失敗の中身は返さない(接続の字に秘密が載ることがある)
async function probe(open) {
 let timer;
 const timeout=new Promise(resolve=>{ timer=setTimeout(()=>resolve('timeout'),timeoutMs); });
 const query=Promise.resolve().then(()=>open().query('SELECT 1',[],'framework/health')).then(()=>'ok',()=>'error');
 try { return await Promise.race([query,timeout]); }
 finally { clearTimeout(timer); }
}
