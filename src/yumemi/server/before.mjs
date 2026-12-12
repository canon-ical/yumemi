// yumemi yumemi/server ── 入口の前段(0.16.0、yumemi-016-b7)。`server.gleam` の `pub const before: List(Before)` を宣言した
// app の生成の殻(Workers の `shell.mjs`・Lambda の `shell.lambda.mjs`)が、宣言の順に並べた ★ の関数を `front` に渡し、
// `worker.mjs` の `handlers`・`target/lambda.mjs` の `lambdaApp` の `before` の口にする。殻は health・`AppSystem` と B10 の
// 入口の HTTP の口の次、dispatch の前に呼ぶ。
//
// ★ の関数は `(request, x) => Promise<Request|Response>`。Response を返せばそこで閉じ(残りの前段と dispatch を呼ばない)、
// Request を返せば次の前段(最後なら dispatch)へその Request を渡す。`x` は契約の `after`・`secret`・`vars` だけ(`Target`
// そのものと指し先の名は渡さない ── ★ に指し先の分岐を書かせない)。`after` は待つ所が無ければ待たずに流す(runtime の
// ★ の `x.after` と同じ)。Request でも Response でもない返りは投げる(黙って次へ渡さない)。

/** 前段の ★ の関数の並び(`[[名, 関数], ..]`)から、`(request, t) => Promise<{request}|{response}>` を返す。 */
export function front(hooks) {
 return async (request,t)=>{
  const x={
   after:work=>{ if(t.after) t.after(work); else Promise.resolve(work).catch(()=>{}); },
   secret:name=>t.secret(name),
   vars:name=>t.vars(name),
  };
  let current=request;
  for(const [name,hook] of hooks) {
   const out=await hook(current,x);
   if(out instanceof Response) return {response:out};
   if(out instanceof Request) { current=out; continue; }
   throw new TypeError('before step '+name+' returned a value that is neither a Request nor a Response');
  }
  return {request:current};
 };
}
