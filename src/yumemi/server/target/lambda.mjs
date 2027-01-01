// yumemi yumemi/server — AWS Lambda `Target` implementation and entrypoint wrapper. Dispatches incoming
// events to `app.fetch(request, t)`, `app.deliver(messages, t)`, or `app.scheduled({cron, at}, t)`:
//
// - Function URL (payload 2.0) -> `Request` -> `app.fetch`. Trusts `x-forwarded-host` only when
//   `x-yumemi-origin-secret` matches `YUMEMI_ORIGIN_SECRET`; otherwise returns 403.
// - SQS (`Records[].eventSource === 'aws:sqs'`) -> `app.deliver` -> `{batchItemFailures}`.
// - EventBridge Scheduler (`{"yumemi":"cron","cron":"…","at":"…"}`) -> `app.scheduled`.
// - API Gateway WebSocket (`CONNECT`, `DISCONNECT`, `MESSAGE`) -> `live_socket.mjs`.
// - Unknown events throw (never silently returning 200).
//
// Error handling under `streamifyResponse`: uncaught throws on non-HTTP invokes can silently succeed
// (0-byte payload, dropping SQS batches), and `stream.destroy(err)` crashes Node 24. Therefore the
// streaming wrapper catches all errors: SQS marks the entire batch as failed for retry, Scheduler/unknown
// events log one line and return normally, and HTTP returns 500. Non-streaming handlers rethrow.
// Empty responses write a zero-byte chunk so `HttpResponseStream.from` does not discard status/headers.
// Response body size is left to Lambda (truncating would look like a clean 200). Function URL enforces
// the 6 MB request body limit before invocation.
//
// `after`: queued promises are awaited via `Promise.allSettled` inside the handler (after closing the
// response stream when streaming, or before returning otherwise), because Node 24 does not wait for
// dangling promises after a handler returns.
//
// Raw `process.env` is never passed to the runtime: `x.env` is a frozen string-only copy tagged with
// `targetFor` (so `targetOf(x.env)` unwraps back to this Target). `AWS_SECRET_ACCESS_KEY` and
// `AWS_SESSION_TOKEN` are excluded from both `x.env` and `vars`.
//
// When `faces` is provided, one function serves the app and all front-end faces (`target/faces.mjs`),
// routing in-process `env.APP.fetch` calls directly to `app.fetch(request, t)`.
//
// Does not import `cloudflare:workers`, `target/workers.mjs`, or `worker.mjs`.
import { target, targetFor, envOf, TargetError } from '../target.mjs';
import { recording, conflictRepeated } from '../outbox.mjs';
import { fromEnv } from '../aws/sigv4.mjs';
import { sendMessage } from '../aws/sqs.mjs';
import { getSecretValue } from '../aws/secrets.mjs';
import { scheduledAt } from '../seed.mjs';
import { minuteStart } from '../counter.mjs';
import { s3Store } from '../aws/s3.mjs';
import { guarded } from '../blobs.mjs';
import { cloudfrontCache } from '../aws/cloudfront.mjs';
import { faceRouter } from './faces.mjs';
import { socketSignal, isSocketEvent, socketEvent, endpointName } from '../live_socket.mjs';
import { stripAuthCookies } from '../cookie_strip.mjs';

// Secret cache TTL (ms) per execution environment.
export const secretTtlMs=5*60*1000;
export const originSecretHeader='x-yumemi-origin-secret';
// Temporary execution-role credentials excluded from `x.env` and `vars`
const hidden=new Set(['AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN']);
const encoder=new TextEncoder();

/**
 * Creates a Lambda handler wrapping `{fetch, deliver, scheduled}`.
 * `options`:
 * - `secrets`: secret names fetched from Secrets Manager (other names fall back to `process.env` strings).
 * - `queueUrl`: outbox SQS URL (defaults to `YUMEMI_OUTBOX_QUEUE_URL`; null disables outbox).
 * - `build`: build metadata (`input` is included in error logs).
 * - `crons`: declared cron table (`{workers, scheduler}`); unknown expressions are logged and skipped.
 * - `count`: rate-limit counter `(env, name, key, window) => Promise<number>` (required for `limit`).
 * - `faces`, `statics`: face router and static file manifest (`target/faces.mjs`).
 * - `root`: static bundle root (defaults to `LAMBDA_TASK_ROOT` or cwd).
 * - `sockets`: WebSocket store factory `(env) => {db, run}` (combined with `YUMEMI_LIVE_ENDPOINT`).
 * - `env`, `fetch`, `now`, `log`, `awslambda`: test overrides.
 * Returns a `streamifyResponse` handler when `awslambda.streamifyResponse` is available, else a plain async handler.
 */
export function lambda(app,options={}) {
 const env=options.env??process.env;
 const now=options.now??Date.now;
 const secrets=new Set(options.secrets??[]);
 const queueUrl=options.queueUrl??(typeof env.YUMEMI_OUTBOX_QUEUE_URL==='string'&&env.YUMEMI_OUTBOX_QUEUE_URL?env.YUMEMI_OUTBOX_QUEUE_URL:null);
 const log=options.log??(line=>console.error(line));
 // Cached secrets per execution environment (`name -> {at, value}`). Errors are not cached.
 const held=new Map();
 // Last known good secret value (`name -> string|null`), served stale if Secrets Manager fails.
 const known=new Map();
 const creds=()=>({...fromEnv(env),...(options.fetch?{fetch:options.fetch}:{}),now:()=>new Date(now())});
 const shared={env,now,log,secrets,queueUrl,held,known,creds,count:options.count??null,sockets:options.sockets??null};
 const route=options.faces?faceRouter(options.faces,options.statics,{root:options.root??(typeof env.LAMBDA_TASK_ROOT==='string'&&env.LAMBDA_TASK_ROOT?env.LAMBDA_TASK_ROOT:process.cwd()),log}):null;
 const crons=Array.isArray(options.crons)?new Set(options.crons.map(cron=>cron.workers)):null;
 // Structured error log (omits messages, bodies, and secrets).
 const failed=(entry,error,extra={})=>{
  try { log(JSON.stringify({yumemi:'lambda.failed',entry,...extra,name:typeof error?.name==='string'?error.name:null,code:typeof error?.code==='string'?error.code:null,input:options.build?.input??null})); } catch {}
 };
 const awslambda=options.awslambda===undefined?globalThis.awslambda:options.awslambda;
 if(awslambda&&typeof awslambda.streamifyResponse==='function') {
  return awslambda.streamifyResponse(async (event,responseStream,context)=>{
   const works=[];
   const t=lambdaTarget(shared,works);
   try {
    if(isHttp(event)) {
     let out;
     try {out=await respond(app,event,t,route);}
     catch(error) {failed('http',error);out=new Response(null,{status:error instanceof TargetError?error.status:500});}
     const meta={statusCode:out.status,headers:headerObject(out.headers),cookies:out.headers.getSetCookie()};
     const stream=awslambda.HttpResponseStream.from(responseStream,meta);
     // Write at least 0 bytes so `HttpResponseStream.from` does not drop status/headers.
     stream.write(new Uint8Array(0));
     if(out.body) await pour(out.body,stream);
     if(!closed(stream)) stream.end();
    } else {
     let result;
     try {result=await other(app,event,t,crons);}
     catch(error) {
      if(isSqs(event)) {
       failed('sqs',error,{records:event.Records.length});
       result={batchItemFailures:event.Records.map(record=>({itemIdentifier:record.messageId}))};
      } else {
       failed(isCron(event)?'cron':'unknown',error,error?.[unknownCron]===true?{reason:'unknown_cron'}:{});
       result=undefined;
      }
     }
     responseStream.end(result===undefined?'':JSON.stringify(result));
    }
   } finally {await drain(works);}
  });
 }
 return async (event,_context)=>{
  const works=[];
  const t=lambdaTarget(shared,works);
  try {
   if(isHttp(event)) return await toResult(await respond(app,event,t,route));
   return await other(app,event,t,crons);
  } finally {await drain(works);}
 };
}

// Pipes a ReadableStream to `responseStream`, honoring backpressure (`drain`) and stopping if closed.
async function pour(body,stream) {
 const reader=body.getReader();
 try {
  for(;;) {
   const {done,value}=await reader.read();
   if(done) return;
   if(closed(stream)) {reader.cancel().catch(()=>{});return;}
   const chunk=typeof value==='string'?encoder.encode(value):value;
   if(stream.write(chunk)===false&&typeof stream.once==='function') {
    await drained(stream);
    if(closed(stream)) {reader.cancel().catch(()=>{});return;}
   }
  }
 } finally {reader.releaseLock?.();}
}

const closed=stream=>stream.destroyed===true||stream.writableEnded===true;

const drained=stream=>new Promise(resolve=>{
 if(closed(stream)) {resolve();return;}
 const done=()=>{stream.off?.('drain',done);stream.off?.('close',done);stream.off?.('error',done);resolve();};
 stream.once('drain',done);
 stream.once('close',done);
 stream.once('error',done);
});

/**
 * Builds `{fetch, deliver, scheduled}` from the parts supplied by generated `shell.lambda.mjs`.
 * Matches `worker.mjs`'s `handlers` order: strips auth cookies (if enabled), answers `health`, `system`,
 * and `before` hooks before dispatch, schedules outbox `sweep` via `t.after` on 202 or outbox writes,
 * logs repeated CAS conflicts in `deliver`, and truncates `at` to the minute in `scheduled`.
 */
export function lambdaApp({dispatch,database,observe,sweep,consume,health,scheduled,system,before,stripAuthCookies: stripCookies = false}) {
 let invocation=0;
 return {
  async fetch(request,t) {
   if(stripCookies) request=stripAuthCookies(request);
   const env=t[envOf];
   const answered=health?await health(request,()=>database(env,observe)):null;
   if(answered) return answered;
   const called=system?await system(request,t):null;
   if(called) return called;
   if(before) {
    const fronted=await before(request,t);
    if(fronted.response) return fronted.response;
    request=fronted.request;
   }
   const db=database(env,observe);
   const writes=recording(db);
   let response;
   try {response=await dispatch({request,env,db:writes.db,invocation:++invocation,execution:null,target:t});}
   finally {if(response?.status===202||writes.wrote()) t.after(sweep(db,t));}
   return response;
  },
  async deliver(messages,t) {
   const db=database(t[envOf],observe);
   const retry=[];
   for(const message of messages) {
    try {await consume(message.body,db,t);}
    catch(error) {conflictRepeated(error,message.attempts);retry.push(message.id);}
   }
   return {retry};
  },
  async scheduled({cron,at},t) {
   const db=database(t[envOf],observe);
   const settled=await Promise.allSettled(await scheduled(cron,db,t,at==null?undefined:scheduledAt(at)));
   const failure=settled.find(result=>result.status==='rejected');
   if(failure) throw failure.reason;
  },
 };
}

/**
 * Constructs a per-invocation Lambda `Target`. `after` collects work drained after the response;
 * `secret` caches Secrets Manager values for 5 minutes and serves stale values on outage with a log line;
 * `limit` counts 1-minute windows in Postgres; `blobs` targets S3 (or S3-compatible R2 via `<store>_ENDPOINT`,
 * `<store>_REGION`, and optional key-pair secrets); `signal` uses API Gateway WebSocket + `framework.live_socket`;
 * `cache` uses CloudFront invalidation (`<name>_DISTRIBUTION`); `app`, `assets`, and `transform` are null.
 */
function lambdaTarget({env,now,log,secrets,queueUrl,held,known,creds,count,sockets},works) {
 const copy={};
 for(const [name,value] of Object.entries(env)) if(typeof value==='string'&&!hidden.has(name)) copy[name]=value;
 const t=target({
  // Attach a catch immediately so early rejections do not trigger unhandledRejection before `drain`.
  after(work) {const p=Promise.resolve(work);p.catch(()=>{});works.push(p);},
  async secret(name) {
   if(!secrets.has(name)) return typeof env[name]==='string'&&env[name]!==''&&!hidden.has(name)?env[name]:null;
   const at=now();
   const cached=held.get(name);
   if(cached&&at-cached.at<secretTtlMs) return cached.value;
   const value=readSecret(name,creds).then(read=>{known.set(name,read);return read;},error=>{
    // Evict failed reads so the next call retries immediately.
    if(held.get(name)?.value===value) held.delete(name);
    const last=known.get(name);
    if(typeof last!=='string') throw error;
    try { log(JSON.stringify({yumemi:'secret.stale',name,reason:error?.cause?.code??error?.code??null})); } catch {}
    return last;
   });
   held.set(name,{at,value});
   return value;
  },
  vars(name) {return Object.hasOwn(copy,name)?copy[name]:undefined;},
  outbox:queueUrl&&{
   async send(message) {
    try {await sendMessage({queueUrl,body:JSON.stringify({id:message.id})},creds());}
    catch(cause) {throw new TargetError('outbox_unsendable',{cause});}
   },
  },
  // Counts requests in the current 1-minute window (`framework/counter_take`, prefixed `limit:`).
  // Fails closed (503) if no counter is configured or the query errors.
  async limit(name,key,perMinute) {
   if(typeof count!=='function') throw new TargetError('limit_unavailable');
   return await count(copy,'limit:'+name,key,minuteStart(now()))<=perMinute;
  },
  // Wait to count API key rate limits until after lookup so unknown keys do not create counter rows.
  limitAfterResolve:true,
  signal:socketSignal({store:typeof sockets==='function'?()=>sockets(copy):null,endpoint:copy[endpointName],creds,now}),
  app:null,
  assets:null,
  blobs(store) {
   const bucket=copy[store];
   if(typeof bucket!=='string'||!bucket) return null;
   const endpoint=copy[store+'_ENDPOINT']||undefined;
   // Resolve credentials lazily (Secrets Manager is async); reject if only one of the pair is set.
   const opened=(async()=>{
    const [keyId,secret]=await Promise.all([t.secret(store+'_ACCESS_KEY_ID'),t.secret(store+'_SECRET_ACCESS_KEY')]);
    if(Boolean(keyId)!==Boolean(secret)) throw new TargetError('blobs_unavailable');
    const base=creds();
    const own=keyId?{keyId,secret,sessionToken:undefined}:{};
    const region=copy[store+'_REGION']||base.region;
    return s3Store({bucket,endpoint,region},{...base,...own,region});
   })();
   opened.catch(()=>{});
   const lazy=name=>async(...args)=>(await opened)[name](...args);
   return guarded({get:lazy('get'),put:lazy('put'),delete:lazy('delete'),list:lazy('list'),presign:lazy('presign')});
  },
  // Edge cache uses CloudFront invalidation (`<name>_DISTRIBUTION`). Transforms are unavailable on Lambda.
  cache:name=>cloudfrontCache(copy[name+'_DISTRIBUTION'],creds),
  transform:null,
 },copy);
 Object.defineProperty(copy,targetFor,{value:t});
 Object.freeze(copy);
 return t;
}

// Fetches a secret string via Secrets Manager `GetSecretValue`. Missing returns null; binary/invalid throws `secret_unreadable`.
async function readSecret(name,creds) {
 let result;
 try {result=await getSecretValue({name},creds());}
 catch(cause) {
  if(cause?.code==='ResourceNotFoundException') return null;
  throw new TargetError('secret_unreadable',{cause});
 }
 if(!result||typeof result!=='object') throw new TargetError('secret_unreadable');
 const value=result?.SecretString;
 if(value===undefined||value===null||value==='') {
  if(result?.SecretBinary!==undefined) throw new TargetError('secret_unreadable');
  return null;
 }
 if(typeof value!=='string') throw new TargetError('secret_unreadable');
 return value;
}

// Awaits all queued `after` work (including items added while draining). Rejections are ignored.
async function drain(works) {
 while(works.length) await Promise.allSettled(works.splice(0));
}

// ── Event dispatch ───────────────────────────────────────────────────────

const isHttp=event=>event?.version==='2.0'&&typeof event.requestContext?.http?.method==='string';
const isSqs=event=>Array.isArray(event?.Records)&&event.Records.length>0&&event.Records.every(record=>record?.eventSource==='aws:sqs');
const isCron=event=>event?.yumemi==='cron'&&typeof event.cron==='string'&&typeof event.at==='string';

// Marker symbol so error logs include `reason: 'unknown_cron'` only for undeclared cron expressions.
const unknownCron=Symbol('yumemi.unknown_cron');

// Dispatches SQS, Scheduler, and WebSocket events. Throws on undeclared cron expressions when `crons` is set.
async function other(app,event,t,crons) {
 if(isSqs(event)) return deliver(app,event.Records,t);
 if(isCron(event)) {
  if(crons&&!crons.has(event.cron)) throw Object.assign(new Error('yumemi lambda: a cron expression not in the crons table'),{[unknownCron]:true});
  // Sweep expired WebSocket connections outside the cron lease on every tick.
  const [done,swept]=await Promise.allSettled([app.scheduled({cron:event.cron,at:event.at},t),t.signal?.sweep()]);
  if(done.status==='rejected') throw done.reason;
  if(swept.status==='rejected') throw swept.reason;
  return undefined;
 }
 // API Gateway WebSocket events (`$connect` validates origin secret and host like Function URLs).
 if(isSocketEvent(event)) return socketEvent(event,t,http=>respond(app,http,t));
 throw new Error('yumemi lambda: unknown event (not a Function URL payload 2.0, SQS or yumemi cron event)');
}

// Converts SQS records for `app.deliver`; malformed bodies are returned as failed items.
async function deliver(app,records,t) {
 const messages=[];
 const failed=[];
 for(const record of records) {
  let body;
  try {body=JSON.parse(record.body);} catch {body=null;}
  // 1-based receive count used to log repeated CAS conflicts
  const attempts=Number(record.attributes?.ApproximateReceiveCount);
  if(body&&typeof body==='object'&&typeof body.id==='string') messages.push({id:record.messageId,body,...(Number.isInteger(attempts)?{attempts}:{})});
  else failed.push(record.messageId);
 }
 const {retry=[]}=messages.length?(await app.deliver(messages,t))??{}:{};
 return {batchItemFailures:[...failed,...retry].map(itemIdentifier=>({itemIdentifier}))};
}

// ── Function URL ─────────────────────────────────────────────────────────

// Converts an event to a Request and dispatches to `route` or `app.fetch`. Returns 403 if origin verification fails.
async function respond(app,event,t,route) {
 const headers=event.headers??{};
 const expected=await t.secret('YUMEMI_ORIGIN_SECRET');
 const given=headers[originSecretHeader];
 const host=headers['x-forwarded-host'];
 if(!expected||typeof given!=='string'||!same(given,expected)||typeof host!=='string'||!host) return new Response(null,{status:403});
 const request=toRequest(event,host);
 return route?route(request,t,app):app.fetch(request,t);
}

/** Converts a Function URL (payload 2.0) event into a `Request` using the verified `host`, stripping the origin secret header. */
export function toRequest(event,host) {
 const http=event.requestContext.http;
 const method=http.method.toUpperCase();
 const query=event.rawQueryString?`?${event.rawQueryString}`:'';
 const url=`https://${host}${event.rawPath??http.path??'/'}${query}`;
 const headers=new Headers();
 for(const [name,value] of Object.entries(event.headers??{})) {
  const lower=name.toLowerCase();
  if(lower===originSecretHeader||lower==='host'||value===undefined||value===null) continue;
  headers.set(lower,String(value));
 }
 if(Array.isArray(event.cookies)&&event.cookies.length) headers.set('cookie',event.cookies.join('; '));
 const init={method,headers};
 if(event.body!==undefined&&event.body!==null&&method!=='GET'&&method!=='HEAD') {
  init.body=event.isBase64Encoded?Buffer.from(event.body,'base64'):event.body;
 }
 return new Request(url,init);
}

/** Converts a `Response` into a Function URL (payload 2.0) result (`set-cookie` goes into `cookies`; binary bodies are base64). */
export async function toResult(response) {
 const bytes=new Uint8Array(await response.arrayBuffer());
 const out={statusCode:response.status,headers:headerObject(response.headers),cookies:response.headers.getSetCookie()};
 const text=textOf(response.headers.get('content-type'),bytes);
 if(text!==null) {out.body=text;out.isBase64Encoded=false;}
 else {out.body=Buffer.from(bytes).toString('base64');out.isBase64Encoded=true;}
 return out;
}

const headerObject=headers=>{
 const out={};
 for(const [name,value] of headers) if(name!=='set-cookie') out[name]=value;
 return out;
};

// Decodes body as text if content-type is textual and valid UTF-8 (empty body counts as text).
const textual=/^(text\/|application\/(json|javascript|xml|x-www-form-urlencoded|[\w.+-]+\+(json|xml))|image\/svg\+xml)/i;
function textOf(type,bytes) {
 if(bytes.length===0) return '';
 if(!textual.test(type??'')) return null;
 try {return new TextDecoder('utf-8',{fatal:true}).decode(bytes);} catch {return null;}
}

// Constant-time byte comparison for equal-length strings.
function same(a,b) {
 const x=encoder.encode(a);
 const y=encoder.encode(b);
 if(x.length!==y.length) return false;
 let diff=0;
 for(let i=0;i<x.length;i++) diff|=x[i]^y[i];
 return diff===0;
}
