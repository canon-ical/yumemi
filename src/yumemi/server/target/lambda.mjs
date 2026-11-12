// yumemi yumemi/server ── 指し先の契約 `Target` の Lambda の実装と殻(0.16.0、yumemi-016-c4a)。1 つの handler が event の形を見て、
// 契約の 3 つの入口(`app.fetch(request, t)`・`app.deliver(messages, t)`・`app.scheduled({cron, at}, t)`)へ振り分ける。
// 設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「契約の働き 1〜5」。
//
// - Function URL(payload 2.0)→ `Request` → `app.fetch` → 返り。元の host は CloudFront が付ける秘密の header
//   `x-yumemi-origin-secret` が秘密 `YUMEMI_ORIGIN_SECRET` と合うときだけ `x-forwarded-host` を信じ、合わなければ 403
// - SQS(`Records[].eventSource === 'aws:sqs'`)→ `app.deliver` → `{batchItemFailures}`(mapping に `ReportBatchItemFailures`)
// - EventBridge Scheduler(入力 `{"yumemi":"cron","cron":"<Workers の式>","at":"<aws.scheduler.scheduled-time>"}`)→ `app.scheduled`
// - どれでもない event は投げる(黙って 200 を返さない)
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
// `cloudflare:workers`・`target/workers.mjs`・`worker.mjs` は import しない(Lambda の束に Workers の実装を入れない)。
import { target, targetFor, TargetError } from '../target.mjs';
import { fromEnv } from '../aws/sigv4.mjs';
import { sendMessage } from '../aws/sqs.mjs';
import { getSecretValue } from '../aws/secrets.mjs';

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
 const shared={env,now,log,secrets,queueUrl,held,known,creds};
 const awslambda=options.awslambda===undefined?globalThis.awslambda:options.awslambda;
 if(awslambda&&typeof awslambda.streamifyResponse==='function') {
  return awslambda.streamifyResponse(async (event,responseStream,context)=>{
   const works=[];
   const t=lambdaTarget(shared,works);
   try {
    if(isHttp(event)) {
     const out=await respond(app,event,t);
     const meta={statusCode:out.status,headers:headerObject(out.headers),cookies:out.headers.getSetCookie()};
     const stream=awslambda.HttpResponseStream.from(responseStream,meta);
     if(out.body) for await (const chunk of out.body) stream.write(chunk);
     stream.end();
    } else {
     const result=await other(app,event,t);
     responseStream.end(result===undefined?'':JSON.stringify(result));
    }
   } finally {await drain(works);}
  });
 }
 return async (event,_context)=>{
  const works=[];
  const t=lambdaTarget(shared,works);
  try {
   if(isHttp(event)) return await toResult(await respond(app,event,t));
   return await other(app,event,t);
  } finally {await drain(works);}
 };
}

/**
 * Lambda の Target(1 回の起動ごと)。after は `works` に溜め、殻が応答の後に待つ(落ちたときの受けは溜めるときに付ける)。
 * secret は表の名を Secrets Manager から読み実行環境の中で 5 分持つ。読みが落ちたときは、前に読めた字があればそれを返し
 * (Lambda は可用性のための待機の側)、値を含まない 1 行を log に出す。limit は今は全部通す(B6 で Postgres に替える)。
 * signal・app・assets・blobs・cache は null。
 */
function lambdaTarget({env,now,log,secrets,queueUrl,held,known,creds},works) {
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
  // B6 で Postgres の 1 文に替える。今は数える所が無いので全部通す
  async limit(_name,_key,_perMinute) {return true;},
  signal:null,
  app:null,
  assets:null,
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

// SQS と Scheduler。返りは handler の返り(SQS は `{batchItemFailures}`、Scheduler は undefined)
async function other(app,event,t) {
 if(isSqs(event)) return deliver(app,event.Records,t);
 if(isCron(event)) {await app.scheduled({cron:event.cron,at:event.at},t);return undefined;}
 throw new Error('yumemi lambda: unknown event (not a Function URL payload 2.0, SQS or yumemi cron event)');
}

// SQS の records → `deliver`。本文の読めない record は配達せずに失敗へ(redrive の後に DLQ へ落ちる)
async function deliver(app,records,t) {
 const messages=[];
 const failed=[];
 for(const record of records) {
  let body;
  try {body=JSON.parse(record.body);} catch {body=null;}
  if(body&&typeof body==='object'&&typeof body.id==='string') messages.push({id:record.messageId,body});
  else failed.push(record.messageId);
 }
 const {retry=[]}=messages.length?(await app.deliver(messages,t))??{}:{};
 return {batchItemFailures:[...failed,...retry].map(itemIdentifier=>({itemIdentifier}))};
}

// ── Function URL ─────────────────────────────────────────────────────────

// event → Request → app.fetch。元の host を確かめられなければ app を呼ばずに 403
async function respond(app,event,t) {
 const headers=event.headers??{};
 const expected=await t.secret('YUMEMI_ORIGIN_SECRET');
 const given=headers[originSecretHeader];
 const host=headers['x-forwarded-host'];
 if(!expected||typeof given!=='string'||!same(given,expected)||typeof host!=='string'||!host) return new Response(null,{status:403});
 return app.fetch(toRequest(event,host),t);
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
