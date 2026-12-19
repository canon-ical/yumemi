// yumemi yumemi/server ── 指し先の契約 `Target` の Lambda の実装と殻(0.16.0、yumemi-016-c4a)。1 つの handler が event の形を見て、
// 契約の 3 つの入口(`app.fetch(request, t)`・`app.deliver(messages, t)`・`app.scheduled({cron, at}, t)`)へ振り分ける。
// 設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「契約の働き 1〜5」。
//
// - Function URL(payload 2.0)→ `Request` → `app.fetch` → 返り。元の host は CloudFront が付ける秘密の header
//   `x-yumemi-origin-secret` が秘密 `YUMEMI_ORIGIN_SECRET` と合うときだけ `x-forwarded-host` を信じ、合わなければ 403
// - SQS(`Records[].eventSource === 'aws:sqs'`)→ `app.deliver` → `{batchItemFailures}`(mapping に `ReportBatchItemFailures`)
// - EventBridge Scheduler(入力 `{"yumemi":"cron","cron":"<Workers の式>","at":"<aws.scheduler.scheduled-time>"}`)→ `app.scheduled`
// - API Gateway の WebSocket(`requestContext.eventType` が `CONNECT`・`DISCONNECT`・`MESSAGE`)→ 合図の表(`live_socket.mjs`、
//   yumemi-016-c7)。`$connect` は Function URL と同じ確かめの後に `app.fetch` の socket の口
// - どれでもない event は投げる(黙って 200 を返さない)
//
// streamify した handler の失敗(yumemi-016-c4b、PoC P4 ── tech `_drafts/yumemi-lambda/poc-p4.md`):実機では、streamify した
// handler の中の投げは通常の Invoke(SQS・Scheduler)で成功(FunctionError 無し・payload 0 byte)に化け、SQS では投げたバッチが
// 再配達も DLQ も無く消えた。`stream.destroy(err)` は Node 24 で process ごと落ちるので使わない。そこで streamify の殻は投げを
// 外へ出さない:SQS はバッチの全件を `batchItemFailures` に返し(Queue が配り直す)、Scheduler と知らない event は値を含まない
// log の 1 行にして正常に返す(確かさは次の起床と cron の sweep が持つ)。Function URL は 500 を返す。素の handler(test の node)
// は今のまま投げる。
// 本文の無い応答:`HttpResponseStream.from` の後に 1 byte も書かずに閉じると status と header が捨てられて 200 の空になるので、
// 本文が無くても空の chunk を 1 つ書く。本文は `write` が詰まったら `drain` を待ち、stream が途中で閉じるか落ちたら本文の残りを
// 捨てて返る。応答の本文の上限は殻では切らず Lambda の側に任せる(途中で切って閉じると、client からは正しく閉じた 200 と見分け
// られない ── ゲート 2 の P1-4)。要求の本文の上限(event の JSON で 6 MB)は Function URL が殻より先に 413 で断る(PoC P5)
// ので、殻は見ない。
//
// after:`awslambda.streamifyResponse` の在る所(Lambda の Node)では、本文を書き終えて stream を閉じた後に、溜めた仕事を
// `Promise.allSettled` で handler の中で待つ。無い所(test の node)は応答を返す前に待つ。Node.js 24 からは handler が返った後の
// 未解決の Promise を Lambda が待たないので、どちらの形も handler の外へ仕事を投げっぱなしにしない。
//
// 生の env は runtime に渡さない(C2 のゲート 2 の P1-4)。runtime に届くのは Target だけで、`x.env`(Target の `envOf`)は
// `process.env` の字だけの写し。写しは Target を指す印(`targetFor`)を持ち、`target/env.mjs` の `targetOf` が写しを渡されても
// binding の読み(limit を全部通し outbox を無しにする)へ落ちず、この Target を返す。実行ロールの一時の鍵
// (`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`)は写しにも `vars` にも入れない。
//
// 面(yumemi-016-c8):`faces` を渡した殻は、app と全部の面を 1 つの関数で答える。Function URL の要求を host と path で app・面・
// 面の静的な file に振り分け(`target/faces.mjs`)、面から app への呼び(`env.APP.fetch`)を同じ process の `app.fetch(request, t)`
// にする。`faces` の無い殻は全部を app へ渡す(C4b のまま)。
//
// `cloudflare:workers`・`target/workers.mjs`・`worker.mjs` は import しない(Lambda の束に Workers の実装を入れない)。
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

// 秘密を実行環境の中で持つ長さ(ms)。値が替わったら、この長さの内に効く
export const secretTtlMs=5*60*1000;
export const originSecretHeader='x-yumemi-origin-secret';
// x.env にも vars にも見せない env(実行ロールの一時の鍵)
const hidden=new Set(['AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN']);
const encoder=new TextEncoder();

/**
 * Lambda の handler を返す。`app` は契約の 3 つの入口 `{fetch, deliver, scheduled}`。
 * `options`:
 * - `secrets`:Secrets Manager から読む秘密の名の並び(生成器の `targets.json` の `secrets`)。無い名は `process.env` の字
 * - `queueUrl`:outbox を送る SQS の queue の URL。無ければ env `YUMEMI_OUTBOX_QUEUE_URL`、それも無ければ outbox は null
 * - `build`:版の印(生成の `build.mjs`)。失敗の log の行に `input` を載せる
 * - `crons`:Scheduler の予定の表(生成の `targets.json` の `crons`、`{workers, scheduler}`)。在れば、表に無い式の event は
 *   `scheduled` を呼ばずに log の 1 行にする(古い版の予定の残り)
 * - `count`:`limit` の数え(yumemi-016-b6)。`(env, name, key, window) => Promise<number>` で、生成の殻が `framework/counter_take`
 *   の 1 文を渡す(`env` は `x.env` の写し、`window` は 1 分の窓の始まりの ISO の字)。無ければ `limit` は投げる(数えずに通さない)
 * - `faces`・`statics`:面の振り分けの表と静的な file の表(yumemi-016-c8、`target/faces.mjs` の `faceRouter`)。無ければ全部を app へ
 * - `root`:静的な file を読む関数の束の根(既定は env `LAMBDA_TASK_ROOT`、無ければ cwd)
 * - `sockets`:合図の表の口(yumemi-016-c7)。`(env) => {db, run}` で、生成の殻が渡す。在って env `YUMEMI_LIVE_ENDPOINT` も在れば
 *   signal は API Gateway の WebSocket(`live_socket.mjs`)、どちらか無ければ null
 * - `env`(既定 `process.env`)・`fetch`・`now`(ms を返す関数)・`log`(1 行を受ける関数、既定 `console.error`)・
 *   `awslambda`(既定 `globalThis.awslambda`):test が差す口
 * `awslambda` が在れば `awslambda.streamifyResponse(async (event, responseStream, context) => ..)` を返し、無ければ
 * `async (event, context) => 返り` を返す。
 */
export function lambda(app,options={}) {
 const env=options.env??process.env;
 const now=options.now??Date.now;
 const secrets=new Set(options.secrets??[]);
 const queueUrl=options.queueUrl??(typeof env.YUMEMI_OUTBOX_QUEUE_URL==='string'&&env.YUMEMI_OUTBOX_QUEUE_URL?env.YUMEMI_OUTBOX_QUEUE_URL:null);
 const log=options.log??(line=>console.error(line));
 // 実行環境の中で持つ秘密(名 → {at, value: Promise<string|null>})。読めなかった値は持たない
 const held=new Map();
 // 最後に読めた値(名 → string|null)。Secrets Manager が落ちたとき、字を持っていれば 5 分を越えてもそれを返す
 const known=new Map();
 const creds=()=>({...fromEnv(env),...(options.fetch?{fetch:options.fetch}:{}),now:()=>new Date(now())});
 const shared={env,now,log,secrets,queueUrl,held,known,creds,count:options.count??null,sockets:options.sockets??null};
 const route=options.faces?faceRouter(options.faces,options.statics,{root:options.root??(typeof env.LAMBDA_TASK_ROOT==='string'&&env.LAMBDA_TASK_ROOT?env.LAMBDA_TASK_ROOT:process.cwd()),log}):null;
 const crons=Array.isArray(options.crons)?new Set(options.crons.map(cron=>cron.workers)):null;
 // 失敗の 1 行。値(message・本文・秘密)は載せず、入口・名(字のときだけ)・code・殻が付ける reason・版の印だけ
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
     // 1 byte も書かずに閉じると status と header が捨てられる(PoC P4)。本文があっても害は無い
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

// 本文を stream へ。`write` が false なら `drain`(か close・error)まで次を書かない。stream が途中で閉じるか落ちたら(client が
// 切った・runtime が閉じた)、本文の残りを捨てて返る(閉じた stream の `drain` は来ないので、待つと timeout まで残る)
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
 * 生成の `shell.lambda.mjs` が渡す部品から、契約の 3 つの入口 `{fetch, deliver, scheduled}` を組む(yumemi-016-c4b)。
 * Workers の `worker.mjs` の `handlers` と同じ順で動く:fetch は health を先に答え、202 か outbox へ書いた要求の後に sweep を
 * `t.after` に渡す。deliver は message ごとに consume し、投げた message を `retry` に返す(CAS の負けの `conflict` が続く
 * message は `outbox.mjs` の `conflictRepeated` が SQS の `ApproximateReceiveCount` で 1 行出す、yumemi-016-c10)。scheduled は生成の
 * `scheduled(cron, db, t, at)` が返す仕事を全部待ち、落ちた仕事があれば最初の 1 つを投げる(殻が log の 1 行にする)。
 * `at` は Scheduler の予定の時刻を分に切り捨てて ISO の ms 付きに揃えた字(Workers の `scheduledTime` と同じ字、yumemi-016-c5 r2)。生成の
 * scheduled は async で、起床の鍵を取れなければ空の仕事を返す(`Lambda` を宣言した app の殻)。
 * DB は `database(x.env, observe)` で、`x.env` は Target の字だけの写し。dispatch には env の欄にも同じ写しを渡す。
 * `system`(yumemi-016-c9)は `system.mjs` の `systemHttp` が返す口で、`AppSystem` と B10 の入口の
 * `POST <prefix>/_yumemi/system/<名>/<口>` を health の次、dispatch の前に答える(答えない要求には null)。
 * `before`(yumemi-016-b7)は `before.mjs` の `front` が返す口で、Workers の `handlers` と同じく system の次、dispatch の前に
 * 宣言の順の ★ の前段を呼ぶ(Response で閉じればそれを返し、Request なら dispatch にその Request を渡す)。
 * `stripAuthCookies`(yumemi 認証 F2)は Workers の `handlers` と同じ口で、`true` なら health の前に IdP の `__Host-auth*` を
 * 要求から剥がす(面から app への `app.fetch` も同じ入口を通る)。既定 false。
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
 * Lambda の Target(1 回の起動ごと)。after は `works` に溜め、殻が応答の後に待つ(落ちたときの受けは溜めるときに付ける)。
 * secret は表の名を Secrets Manager から読み実行環境の中で 5 分持つ。読みが落ちたときは、前に読めた字があればそれを返し
 * (Lambda は可用性のための待機の側)、値を含まない 1 行を log に出す。limit は Postgres の 1 文で 1 分の窓を数える(B6)。
 * blobs は S3 の API(yumemi-016-b11a):bucket は env `<store>` の字、endpoint は `<store>_ENDPOINT`(任意 ── R2 の S3 互換の口
 * `https://<account>.r2.cloudflarestorage.com` ほか、path-style)、署名の region は `<store>_REGION`(任意、既定は `AWS_REGION`。
 * R2 は `auto`)、鍵は秘密 `<store>_ACCESS_KEY_ID`・`<store>_SECRET_ACCESS_KEY`(任意 ── 両方在れば R2 の API token の鍵、無ければ
 * 実行ロールの一時の鍵)。bucket の字が無ければ null。signal は API Gateway の WebSocket と表 `framework.live_socket`
 * (yumemi-016-c7、`live_socket.mjs`)。app・assets・cache は null(面 → app の呼びは面の env の `APP` に差す、yumemi-016-c8 の
 * `target/faces.mjs`)。
 */
function lambdaTarget({env,now,log,secrets,queueUrl,held,known,creds,count,sockets},works) {
 const copy={};
 for(const [name,value] of Object.entries(env)) if(typeof value==='string'&&!hidden.has(name)) copy[name]=value;
 const t=target({
  // 受けを今付ける(drain までに I/O を挟むと、早く落ちた仕事が unhandledRejection で process を落とす)
  after(work) {const p=Promise.resolve(work);p.catch(()=>{});works.push(p);},
  async secret(name) {
   if(!secrets.has(name)) return typeof env[name]==='string'&&env[name]!==''&&!hidden.has(name)?env[name]:null;
   const at=now();
   const cached=held.get(name);
   if(cached&&at-cached.at<secretTtlMs) return cached.value;
   const value=readSecret(name,creds).then(read=>{known.set(name,read);return read;},error=>{
    // 読めなかった値は持たない(次の呼びで読み直す)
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
  // この鍵のこの 1 分の数(`framework/counter_take`、名は `limit:<名>`)が上限の内か(yumemi-016-b6)。Workers の Rate Limiting と
  // 違い厳密で、上限を超えた要求も 1 文書く。数えが無い・落ちたら投げる(入口が 503 `rate_limit` にする ── 数えずに通さない)
  async limit(name,key,perMinute) {
   if(typeof count!=='function') throw new TargetError('limit_unavailable');
   return await count(copy,'limit:'+name,key,minuteStart(now()))<=perMinute;
  },
  // 数えが DB の行なので、API key の入口は鍵が引けた要求だけを数える(知らない鍵で行を増やさない、ゲート 2 P1-4)
  limitAfterResolve:true,
  signal:socketSignal({store:typeof sockets==='function'?()=>sockets(copy):null,endpoint:copy[endpointName],creds,now}),
  app:null,
  assets:null,
  blobs(store) {
   const bucket=copy[store];
   if(typeof bucket!=='string'||!bucket) return null;
   const endpoint=copy[store+'_ENDPOINT']||undefined;
   // 鍵は要るときに読む(秘密は Secrets Manager の読みが async)。置き場の鍵が片方だけなら読めないとして断る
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
  // 縁のキャッシュは前の CloudFront(`<name>_DISTRIBUTION`、実行ロールの鍵で CreateInvalidation)。変換は落とす(yumemi-016-b11c)
  cache:name=>cloudfrontCache(copy[name+'_DISTRIBUTION'],creds),
  transform:null,
 },copy);
 Object.defineProperty(copy,targetFor,{value:t});
 Object.freeze(copy);
 return t;
}

// Secrets Manager の `GetSecretValue`。無い秘密は null、`SecretString` の無い(binary の)秘密・object でない本文・読めない時は
// secret_unreadable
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

// 溜めた仕事を全部待つ(待つ間に足された仕事も)。落ちた仕事は捨てる(after は確かさを担わない)
async function drain(works) {
 while(works.length) await Promise.allSettled(works.splice(0));
}

// ── event の振り分け ─────────────────────────────────────────────────────

const isHttp=event=>event?.version==='2.0'&&typeof event.requestContext?.http?.method==='string';
const isSqs=event=>Array.isArray(event?.Records)&&event.Records.length>0&&event.Records.every(record=>record?.eventSource==='aws:sqs');
const isCron=event=>event?.yumemi==='cron'&&typeof event.cron==='string'&&typeof event.at==='string';

// 表に無い式の投げの印。失敗の log の `reason` はこの印のときだけ載せる(仕事が投げたものの `.reason` は載せない)
const unknownCron=Symbol('yumemi.unknown_cron');

// SQS と Scheduler。返りは handler の返り(SQS は `{batchItemFailures}`、Scheduler は undefined)。`crons` が在れば、表に無い式の
// Scheduler の event は投げる(streamify の殻は log の 1 行にする)
async function other(app,event,t,crons) {
 if(isSqs(event)) return deliver(app,event.Records,t);
 if(isCron(event)) {
  if(crons&&!crons.has(event.cron)) throw Object.assign(new Error('yumemi lambda: a cron expression not in the crons table'),{[unknownCron]:true});
  // 期限の過ぎた socket の掃除は起床の鍵の外で、どの式の起床でも(yumemi-016-c7)。落ちは仕事の落ちの後に投げる
  const [done,swept]=await Promise.allSettled([app.scheduled({cron:event.cron,at:event.at},t),t.signal?.sweep()]);
  if(done.status==='rejected') throw done.reason;
  if(swept.status==='rejected') throw swept.reason;
  return undefined;
 }
 // API Gateway の WebSocket(yumemi-016-c7)。`$connect` は Function URL と同じ確かめで入口の socket の口へ
 if(isSocketEvent(event)) return socketEvent(event,t,http=>respond(app,http,t));
 throw new Error('yumemi lambda: unknown event (not a Function URL payload 2.0, SQS or yumemi cron event)');
}

// SQS の records → `deliver`。本文の読めない record は配達せずに失敗へ(redrive の後に DLQ へ落ちる)
async function deliver(app,records,t) {
 const messages=[];
 const failed=[];
 for(const record of records) {
  let body;
  try {body=JSON.parse(record.body);} catch {body=null;}
  // 配達の回数(`ApproximateReceiveCount`、1 から)。`conflict` が続く受けの 1 行に使う(yumemi-016-c10)
  const attempts=Number(record.attributes?.ApproximateReceiveCount);
  if(body&&typeof body==='object'&&typeof body.id==='string') messages.push({id:record.messageId,body,...(Number.isInteger(attempts)?{attempts}:{})});
  else failed.push(record.messageId);
 }
 const {retry=[]}=messages.length?(await app.deliver(messages,t))??{}:{};
 return {batchItemFailures:[...failed,...retry].map(itemIdentifier=>({itemIdentifier}))};
}

// ── Function URL ─────────────────────────────────────────────────────────

// event → Request → app.fetch(面を持つ殻は `route` が app・面・静的な file へ振り分ける)。元の host を確かめられなければ app を
// 呼ばずに 403
async function respond(app,event,t,route) {
 const headers=event.headers??{};
 const expected=await t.secret('YUMEMI_ORIGIN_SECRET');
 const given=headers[originSecretHeader];
 const host=headers['x-forwarded-host'];
 if(!expected||typeof given!=='string'||!same(given,expected)||typeof host!=='string'||!host) return new Response(null,{status:403});
 const request=toRequest(event,host);
 return route?route(request,t,app):app.fetch(request,t);
}

/** Function URL(payload 2.0)の event を `Request` に写す。`host` は確かめた元の host。秘密の header は落とす。 */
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

/** `Response` を Function URL の返り(payload 2.0)に写す。`set-cookie` は `cookies` の配列へ、本文は字なら字、それ以外は base64。 */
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

// 字として返せる本文か(content-type が字の形で、UTF-8 として読める)。空の本文は字
const textual=/^(text\/|application\/(json|javascript|xml|x-www-form-urlencoded|[\w.+-]+\+(json|xml))|image\/svg\+xml)/i;
function textOf(type,bytes) {
 if(bytes.length===0) return '';
 if(!textual.test(type??'')) return null;
 try {return new TextDecoder('utf-8',{fatal:true}).decode(bytes);} catch {return null;}
}

// 長さの漏れの外は、字の中身で時間の変わらない比べ
function same(a,b) {
 const x=encoder.encode(a);
 const y=encoder.encode(b);
 if(x.length!==y.length) return false;
 let diff=0;
 for(let i=0;i<x.length;i++) diff|=x[i]^y[i];
 return diff===0;
}
