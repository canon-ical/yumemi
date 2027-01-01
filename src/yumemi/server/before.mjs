// yumemi yumemi/server — Request pre-processing hooks. Generated shells (Workers `shell.mjs`,
// Lambda `shell.lambda.mjs`) pass the hooks declared in `server.gleam`'s `pub const before: List(Before)`
// in declaration order to `front`, wiring the result as `before` in `worker.mjs`'s `handlers` or
// `target/lambda.mjs`'s `lambdaApp`. The shell invokes it after health, `AppSystem`, and inter-app
// HTTP endpoints, and before dispatch.
//
// Each hook has signature `(request, x) => Promise<Request|Response>`. Returning a Response short-circuits
// (skipping remaining hooks and dispatch); returning a Request passes it to the next hook (or dispatch).
// `x` exposes only `after`, `secret`, and `vars` (never the raw `Target` or target name, so hooks stay
// target-agnostic). `after` runs fire-and-forget when no waitUntil context exists, matching runtime hooks.
// Returning anything other than a Request or Response throws a TypeError.

/** Builds `(request, t) => Promise<{request}|{response}>` from an ordered list of `[name, hook]` pairs. */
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
