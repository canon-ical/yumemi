// yumemi yumemi/server ── Service を 1 回走らせる機関(WGy r3、0.11.1)。
// root を読み、actor を決め、logic の手順書(step)を ctx の上で解釈する。ctx は verb の stage、読み、関係、
// connector の call、commit(outbox)、enqueue、reject、finish を持つ。
//
// 名ごとの表は app の生成物 `gen/runtime.mjs` が渡す(`runtime(spec)`)。表は宣言から導いたもので、
// 手書きの SQL に依る行(手書きの verb・読み・connector の実装)は宣言した ★ hook を表に差す。
//
// spec の欄:
// - `SQL` / `c`(生成の codec)/ `step`(framework の step)
// - `roots`: service -> { sql, params, values }。params は root の SQL の穴(`-- root:` の契約)、values は
//   Root の欄の並び(`entity:<module>` / `phase:<module>` / `version` / `carried:<name>`、末尾の at と seed は機関が足す)
// - `actors`: service -> { kind: 'direct' | 'sum' | 'party' | 'system' | 'any', ... }
// - `verbs`: 生成の verb -> async (input, x) => { key, params, created?, before? }。`server.verbs` の口(B2a)も
//   `<service>/<name>` の名で同じ表に入り、同じ `stageVerb` が積む(`at` は要求の at、`id` は `x.nextId` の通し番号)。
//   B2b:`lock:true` の口の文は transaction の先頭(先に積んだ lock の後、他の文の前)に置く。`checks:[[key,符号,穴の数]]`
//   は口の文の直後に積む確かめの文で、確かめの SQL を `framework.require_rows` で包む(0 行か 1 列目が偽・NULL の行が
//   あれば符号を RAISE して transaction ごと取り消し、要求は業務の失敗 `<符号>`)。`verbs` の表は要求の Service と
//   照らさない ── 口の `<service>` は宣言した Service で、他の Service が `gen/verbs/<service>` を import して呼ぶ(B2b)
// - `manualVerbs`: 手書きの verb の名の集合と ★ hook(`stage(name, input, x)`)
// - `reads`: `<service>/<name>` -> { key, params(input, x), decode(rows, x) } または { hook }
// - `connectors`: 口の名 -> async (input, x)(★ の実装)。`state.connectors[name]` が在ればそちらが勝つ
// - `folds`: kind -> (carry, root) => payload。`enqueues`: kind -> (input) => payload
// - `boundaries`: commit が解釈の境だけの Service(受け手へ送り終えてから outbox を閉じる consumer)
// - `relationDecoders`: Entity の module -> decoder
// - `subjects`: session の主体になる Entity の module(作った行の party が session の party なら session に結ぶ)
// - `connectorNames`: 口の名 -> 診断に出す connector の名
// - `apiKeyLabel` / `claimLabel`: HMAC の label(★ の const)
//
// 冪等キー(0.13):入口が `state.idempotency`(`{party,key,hash,encode(outcome)}`)を置いた要求は、書きの
// transaction の先頭に `framework/idempotency_record`(結果の応答)を足す。記録は書きと同じ transaction で、
// 書きの無い要求(業務の失敗・読みだけ)は記録しない。commit した後に `recorded` に記録した応答を置く。
// 並びの Entity を作る書き(生成の verb の `created` の 5 つ目が埋めの SQL)は、order が RETURNING まで分からない
// ので、記録の本文の order を印にして組み、作る文の後に印を作った行の order に替える 1 文を同じ transaction に足す
// ── commit した時点で記録が応答と同じになり、commit の後に応答を失っても再投稿は DB の order を返す(0.13 r2)。
//
// grant(0.15.0、y-mcp-a):MCP の口の主体は `framework.grant` の 1 行。access token・refresh token は平文を持たず、
// `SECRET_HMAC` の HMAC の像(label `yumemi.mcp.access:` / `yumemi.mcp.refresh:`)で引く。検査 6 は ★ の
// `framework/grant_resolve`(access の像, at)の 1 文で、session の 1 文と同じ射影に `entry`・`grant_id`・`client`・
// `credential_version`・`credential_floor`・`access_expires_at`・`expires_at`・`revoked_at` を足した行を返す。
// 機関は行の欄でもう一度確かめる(取り消し・期限・credential_floor ── 欠けた欄は通さない)。入口の名の照合は入口の段。
// 発行・回転・取り消しは `issueGrant` / `refreshGrant` / `revokeGrant`(`AppSystem` の `grant_issue` ほかが呼ぶ)。
// access の寿命は 1 時間(grant の期限を越えない)、grant の期限は呼び手(IdP の `policy.session_seconds`)が渡す。
//
// 指し先(0.16.0、yumemi-016-c1):秘密は `Target` の `secret` で読む(`SECRET_HMAC`・`Sealed` の鍵)。state の `target`
// (入口が置く)が無ければ state の env から Workers の Target を組む(cron の仕事・0.15.0 の呼び方)。★ の `x` には
// `x.after`(応答の後の仕事、待つ所が無ければ待たずに流す)・`x.secret`・`x.vars` を足す。`x.env` は残す。
// 照合の値(0.16.0、yumemi-016-b12b):読みの穴の `secret.lookup(value, label)` は `SECRET_HMAC` の label ごとの像。★ の verb は
// 同じ値を `x.lookup(label, value)` で作る。
//
// audit(0.15.0):`framework/audit_entry` が SQL に在れば(生成の既定)、段ごとの 1 行に入口の名・媒体
// (`session`・`api_key`・`mcp`)・client の id を足す。無ければ今までの `framework/audit`。
import * as step from '../step.mjs';
import { Page$Page } from '../page.mjs';
import { value as secretValue, labelOf as secretLabel } from '../secret_ffi.mjs';
import { encrypt as seal } from '../sealed_ffi.mjs';
import { construct, listOf } from './codec.mjs';
import { sealForOwner, openOut, canonicalKey } from './seal.mjs';
import { targetOf } from './target/env.mjs';

// `SECRET_HMAC` が短いときの警告を出したか(isolate に 1 つ。`runtime(spec)` を何度呼んでも 1 度)
const shortHmac={warned:false};

export function runtime(spec) {
 const { SQL, c } = spec;
 const statement=(key,params)=>({key,sql:SQL[key],params});
 const run=(db,key,params)=>db.query(SQL[key],params,key);

 // 40001(serialization_failure)と 40P01(deadlock_detected)は transaction ごとやり直す(どちらも全体が取り消し
 // 済み)。40P01 は lock の文が 2 つ以上入る要求(import した lock の口と自分の lock の口)の掴む順の食い違い(B2b r2)
 async function transactionWithRetry(db,operations) {
  let attempt=0;
  while(true) {
   try { return await db.transaction(operations); }
   catch(error) {
    if((error?.code!=='40001'&&error?.code!=='40P01')||attempt++>=2) throw error;
   }
  }
 }
 function relationCapability(db,state) {
  return async (relation,keys) => {
   // root の 1 文が矢印の先を畳んで持っていれば(`to_jsonb(..) AS <prop>`)、引き直さない
   const row=state?.row;
   const folded=row&&keys.length===1?row[relation.prop]:null;
   const decodeFolded=spec.relationDecoders[relation.target];
   if(folded!=null&&decodeFolded) {
    const value=typeof folded==='string'?JSON.parse(folded):folded;
    if(String(value?.id??'')===String(keys[0])) return [decodeFolded(value)];
   }
   const key=`${relation.service}/${relation.query}`;
   const sql=SQL[key];
   if(!sql) throw new Error(`generated SQL is missing: ${key}`);
   const decode=spec.relationDecoders[relation.target];
   if(!decode) throw new Error(`decoder is missing for target ${relation.target}`);
   const rows=await db.query(sql,[JSON.stringify(keys)],key);
   return rows.map(decode);
  };
 }
 async function seededId(seed, ordinal) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(seed+':'+ordinal))).slice(0,16);
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 }
 // `env` は env か Target(`AppSystem` と ★ は env を渡す)。鍵が 32 字より短くても断らない ── 断ると鍵を
 // 替えるしかなく、保存した HMAC の像(API key・MCP の grant・claim code)が全部引けなくなる。isolate ごとに 1 度だけ
 // 名と長さの警告を 1 行出す(値は出さない、B15b のゲート 2 の P1-2。印は module の `shortHmac`)
 async function labeledHmac(env,label,plain) {
  const raw=await targetOf(env).secret('SECRET_HMAC');
  if(raw===null) throw new Error('HMAC key is missing');
  if(String(raw).length<32&&!shortHmac.warned) {
   shortHmac.warned=true;
   try { console.warn(JSON.stringify({component:'secret_short',name:'SECRET_HMAC',length:String(raw).length,minimum:32})); } catch {}
  }
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(raw),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(String(label)+String(plain))));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 }
 const apiKeyHmac=(env,plain)=>labeledHmac(env,spec.apiKeyLabel,plain);
 const claimHmac=(env,plain)=>labeledHmac(env,spec.claimLabel,plain);
 // 照合の値(0.16.0、yumemi-016-b12b ── `secret.lookup(value, label)`)。鍵は同じ `SECRET_HMAC`、label は改行で区切って
 // API key・claim の label と重ならない形にする(label は `[a-z][a-z0-9_]*` を `.` で繋いだ字で、改行を含まない)
 const lookupHmac=(env,label,plain)=>labeledHmac(env,'yumemi.lookup\n'+label+'\n',plain);

 // ── session と API key(framework の SQL)──────────────────────────────
 async function resolveSession(db,id,at) {
  if(!id) return null;
  let rows=await run(db,'framework/session_resolve_staff',[id,at,true]);
  if(rows[0]?.retry) rows=await run(db,'framework/session_resolve_staff',[id,at,false]);
  const value=rows[0]??null;
  if(value?.subject_party && value.subject_party!==value.party) throw Object.assign(new Error('forbidden'),{status:403});
  return value;
 }
 async function resolveApiKey(db,digest,at) {
  if(typeof digest!=='string'||!digest) return null;
  const rows=await run(db,'framework/api_key_resolve',[digest,at]);
  return rows[0]??null;
 }
 // ── grant(0.15.0)───────────────────────────────────────────────────
 const grantAccessLabel='yumemi.mcp.access:';
 const grantRefreshLabel='yumemi.mcp.refresh:';
 const grantAccessSeconds=3600;
 const grantHmac=(env,plain)=>labeledHmac(env,grantAccessLabel,plain);
 const grantRefreshHmac=(env,plain)=>labeledHmac(env,grantRefreshLabel,plain);
 const token=prefix=>prefix+btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const refreshShape=/^ymr_[A-Za-z0-9_-]{43}$/;
 const accessShape=/^yma_[A-Za-z0-9_-]{43}$/;
 const timeOf=value=>value instanceof Date?value.getTime():Date.parse(value);
 const accessExpiry=(at,expiresAt)=>new Date(Math.min(timeOf(at)+grantAccessSeconds*1000,timeOf(expiresAt))).toISOString();
 // 行の欄で確かめ直す。欠けた欄・読めない時刻は通さない(★ の 1 文が条件を落としても効かない grant を通さない)。
 // `revoked_at`・`credential_floor` は NULL を許す(取り消していない・floor の行が無い)が、列そのものが無い行は通さない。
 // `suspended` は真偽値、`subject_party`(主体の行の party)は字でなければ通さない ── 列が無いのを「停止していない」
 // 「食い違いを見ない」と読まない(review P1-2)。grant の主体は必ず在るので、主体の行が引けない(NULL)のも通さない
 const grantColumns=['revoked_at','credential_floor','suspended','subject_party'];
 function grantLive(row,at) {
  if(!row||grantColumns.some(column=>!Object.hasOwn(row,column))||row.revoked_at!=null) return false;
  if(typeof row.suspended!=='boolean'||typeof row.subject_party!=='string'||typeof row.party!=='string') return false;
  const now=timeOf(at);
  if(!(timeOf(row.access_expires_at)>now)||!(timeOf(row.expires_at)>now)) return false;
  const version=Number(row.credential_version),floor=Number(row.credential_floor??0);
  return Number.isInteger(version)&&Number.isInteger(floor)&&version>=floor&&typeof row.entry==='string';
 }
 async function resolveGrant(db,digest,at) {
  if(typeof digest!=='string'||!digest) return null;
  const rows=await run(db,'framework/grant_resolve',[digest,at]);
  const value=rows[0]??null;
  if(!grantLive(value,at)) return null;
  if(value.subject_party!==value.party) throw Object.assign(new Error('forbidden'),{status:403});
  return value;
 }
 // 主体の候補(同意の画面と発行の照合)。★ `framework/grant_subjects`(party)の行 `{party, kind, id, name?}` のうち、
 // party がこの party で、kind が `kinds`(入口の subject の集合、`AnySubject` は null)に入るもの。★ が条件を落としても
 // 他の party の主体は出さない(`party` の列が無い・違う行は落とす)。name は字のときだけ
 async function grantSubjects(db,party,kinds) {
  if(typeof party!=='string'||!party) throw new Error('invalid grant input');
  const rows=await run(db,'framework/grant_subjects',[party]);
  return rows.filter(row=>row&&row.party===party&&typeof row.kind==='string'&&row.kind&&(typeof row.id==='string'?row.id!=='':Number.isInteger(row.id))&&(!kinds||kinds.includes(row.kind)))
   .map(row=>({kind:row.kind,id:String(row.id),...(typeof row.name==='string'&&row.name?{name:row.name}:{})}));
 }
 // 発行。主体(`subject_kind` / `subject_id`)は同意の画面で選んだ 1 つで、以後動かない。credential_floor より古い版なら null。
 // 主体がその party のものかを ★ `framework/grant_subjects` で確かめる(IdP に頼らない、review P1-2)── 違えば throw
 async function issueGrant(db,env,input,at=new Date().toISOString()) {
  const {party,entry,subject_kind,subject_id,client,credential_version,expires_at}=input??{};
  for(const value of [party,entry,subject_kind,subject_id,client]) if(typeof value!=='string'||!value) throw new Error('invalid grant input');
  if(!Number.isInteger(credential_version)||credential_version<0||!(timeOf(expires_at)>timeOf(at))) throw new Error('invalid grant input');
  if(!(await grantSubjects(db,party,[subject_kind])).some(x=>x.id===subject_id)) throw new Error('the subject does not belong to that party: '+subject_kind);
  const id=crypto.randomUUID(),access=token('yma_'),refresh=token('ymr_');
  const accessExpiresAt=accessExpiry(at,expires_at);
  const rows=await run(db,'framework/grant_issue',[id,party,entry,subject_kind,subject_id,client,credential_version,
   await grantHmac(env,access),accessExpiresAt,await grantRefreshHmac(env,refresh),new Date(timeOf(expires_at)).toISOString(),at]);
  if(!rows[0]) return null;
  return {grant:id,access_token:access,refresh_token:refresh,access_expires_at:accessExpiresAt,expires_at:new Date(timeOf(expires_at)).toISOString()};
 }
 // 回転。古い refresh は 1 回で効かなくなり(像を `framework.grant_refresh_used` に残す)、access・refresh を作り直して
 // grant の期限を `expires_at` に延ばす(取り消し・期限切れ・credential_floor より古い grant は null)。
 // 使い済みの refresh がもう一度来たら、盗まれた写しか正しい client かを分けられないので grant ごと取り消して null
 // (OAuth 2.1 の再利用の検知、review P1-4)。同じ refresh で並んだ 2 本目も再利用として取り消しになる
 async function refreshGrant(db,env,refresh,expiresAt,at=new Date().toISOString()) {
  if(typeof refresh!=='string'||!refreshShape.test(refresh)||!(timeOf(expiresAt)>timeOf(at))) return null;
  const access=token('yma_'),next=token('ymr_');
  const accessExpiresAt=accessExpiry(at,expiresAt);
  const spent=await grantRefreshHmac(env,refresh);
  const rows=await run(db,'framework/grant_refresh',[spent,await grantHmac(env,access),accessExpiresAt,
   await grantRefreshHmac(env,next),new Date(timeOf(expiresAt)).toISOString(),at]);
  const row=rows[0];
  if(!row) {
   const reused=await run(db,'framework/grant_refresh_reuse',[spent,at]);
   if(reused[0]) { try { console.error(JSON.stringify({yumemi:'grant.refresh_reused',grant:reused[0].id})); } catch {} }
   return null;
  }
  return {grant:row.id,entry:row.entry,client:row.client,access_token:access,refresh_token:next,access_expires_at:accessExpiresAt,expires_at:new Date(timeOf(expiresAt)).toISOString()};
 }
 // 取り消し。grant の id か、その access / refresh token(RFC 7009 の取り消しの口から)。取り消した grant の id か null
 async function revokeGrant(db,env,value,at=new Date().toISOString(),client=null) {
  if(typeof value!=='string'||!value) return null;
  if(client!==null&&client!==undefined) {
   if(typeof client!=='string'||!client) return null;
   const key=accessShape.test(value)?await grantHmac(env,value):refreshShape.test(value)?await grantRefreshHmac(env,value):null;
   if(!key) return null;
   const rows=await run(db,'framework/grant_revoke_client',[key,at,client]);
   return rows[0]?.id??null;
  }
  const key=accessShape.test(value)?await grantHmac(env,value):refreshShape.test(value)?await grantRefreshHmac(env,value):value;
  const rows=await run(db,'framework/grant_revoke',[key,at]);
  return rows[0]?.id??null;
 }
 async function issueSession(db,party,expiresAt,version) {
  if(typeof party!=='string'||!party||!Number.isInteger(version)||version<0||!Number.isFinite(Date.parse(expiresAt))) throw new Error('invalid session input');
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  return (await run(db,'framework/session_issue',[party,id,version,expiresAt]))[0]?.id??null;
 }
 async function revokeParty(db,party,floor) {
  if(!Number.isInteger(floor)||floor<0) throw new Error('invalid floor');
  const [row]=await run(db,'framework/credential_floor',[party,floor]);
  // The floor commits before this query starts. Never merge these transactions.
  await run(db,'framework/session_revoke_party',[party,row.version]);
  return row.version;
 }

 // ── connector の診断 ─────────────────────────────────────────────────
 function safeErrorKind(cause) {
  const name=typeof cause?.name==='string'?cause.name:'';
  return new Set(['AbortError','Error','TimeoutError','TypeError']).has(name)?name:'Error';
 }
 function safeStack(cause) {
  return String(cause?.stack??'').split('\n').slice(1).flatMap(line=>{
   const match=/^\s*at\s+(?:(.*?)\s+\()?((?:file|https?):[^)\s]+|[^)\s]+):(\d+):\d+\)?$/.exec(line);
   if(!match)return [];
   const fn=/^(?:async )?[A-Za-z_$][\w.$]*$/.test(match[1]??'')?match[1]:'<anonymous>';
   const base=match[2].split(/[?#]/,1)[0].split('/').at(-1);
   const file=/^[A-Za-z0-9_.-]+\.(?:mjs|cjs|js)$/.test(base)?base:'runtime';
   return [{function:fn,file,line:Number(match[3])}];
  }).slice(0,8);
 }
 function connectorFailureDiagnostic(name,cause) {
  const connector=spec.connectorNames?.[name]??name;
  const diagnostic={component:'connector_failure',connector,name:safeErrorKind(cause),frames:safeStack(cause)};
  // status は Error の `status`(aws の口は `sqs SendMessage failed (403): …` で持つ)から取る。持たない口の
  // `<名> fetch failed (NNN)` の message だけ、今までどおり字から拾う
  const reason=/^([\w.]+) fetch failed \((\d{3})\)$/.exec(String(cause?.message??''));
  // 取るのは失敗の status(400〜599)だけ。aws の口の `read_failed` は 2xx の応答の status を持つ(C4a)
  const failed=value=>Number.isInteger(value)&&value>=400&&value<=599;
  const status=failed(cause?.status)?cause.status:reason&&failed(Number(reason[2]))?Number(reason[2]):null;
  if(status!==null) { diagnostic.reason='http_status'; diagnostic.status=status; }
  return diagnostic;
 }

 // ── actor ─────────────────────────────────────────────────────────────
 function subjectValue(resolved,kind) {
  if(resolved?.subject_kind!==kind) return null;
  const row=resolved?.[kind];
  return row?spec.relationDecoders[kind](row):null;
 }
 function actorFor(record,resolved,model) {
  const plan=spec.actors[record.name];
  // 表に無い record(test の fixture が registry に足す口)は主体を持たない値で通す
  if(!plan) return resolved?.party?{party:c.checked(c.party.parse(resolved.party))}:{};
  const party=()=>c.checked(c.party.parse(resolved?.party));
  switch(plan.kind) {
   case 'system': return plan.module.SystemActor$SystemActor();
   case 'party': return plan.module.PartyActor$PartyActor(party());
   case 'any': return plan.module.Actor$AnyActor();
   case 'direct': {
    // 主体の admission は入口(http_runtime)の段。queue の consumer は actor を後から差す
    return subjectValue(resolved,plan.subject)??model??null;
   }
   case 'sum': {
    for(const [kind,ctor] of plan.variants) {
     const value=subjectValue(resolved,kind);
     if(value) {
      const make=construct(plan.module,ctor);
      if(!make) throw new Error('missing actor constructor: '+ctor);
      return make(value);
     }
    }
    if(plan.party&&resolved?.party) return plan.module.Actor$AuthenticatedActor(party());
    if(plan.any) return plan.module.Actor$AnyActor();
    return null;
   }
  }
  throw new Error('invalid actor plan: '+record.name);
 }

 // ── root ──────────────────────────────────────────────────────────────
 function rootParam(token,state) {
  const {args,resolved,clauses}=state;
  const [head,name,extra]=token.split(':');
  switch(head) {
   case 'clauses': return [JSON.stringify(clauses)];
   case 'party': return [resolved?.party??null];
   case 'subject': return [resolved?.subject_id??null];
   case 'arg': return [c.text(c.unwrap(args[name]))];
   case 'tag': return [c.tag(args[name])];
   case 'arg_or_subject': return [args[name]?c.text(c.unwrap(args[name])):resolved?.subject_id??null];
   case 'cursor': return spec.cursorArgs(c.unwrap(args[name]),extra);
   case 'fold': return [];
  }
  throw new Error('invalid root param: '+token);
 }
 function rootValue(token,state) {
  const {row,resolved}=state;
  const [head,name]=token.split(':');
  switch(head) {
   case 'entity': return spec.relationDecoders[name](row);
   case 'phase': return c.phase(spec.phaseModules[name],row.phase);
   case 'version': return Number(row.version??1);
   case 'carried': return spec.carried[name](state);
   case 'subject_entity': return spec.relationDecoders[name](resolved?.[name]??row);
  }
  throw new Error('invalid root value: '+token);
 }
 async function loadRoot(state) {
  const {record,resolved,db,at,seed}=state;
  const shape=spec.roots[record.name]??{sql:null,params:[],values:[]};
  let row=null;
  if(shape.sql) {
   const params=shape.params.flatMap(token=>rootParam(token,state));
   row=(await run(db,shape.sql,params))[0];
   if(!row) throw Object.assign(new Error('not_found'),{status:404});
  }
  state.row=row;
  // `fold:<読み>=<列>` ── root の 1 文が読みの行を畳んで持つ(その読みは引き直さない)
  state.folds=Object.fromEntries(shape.params.filter(token=>token.startsWith('fold:')).map(token=>token.slice(5).split('=')));
  const atValue=c.checked(c.time.datetime(at));
  const values=shape.values.map(token=>rootValue(token,{...state,row}));
  state.root=record.root.Root$Root(...values,atValue,seed);
  state.actor=actorFor(record,resolved,null);
  return state;
 }

 // ── 値の写し(表の語彙)──────────────────────────────────────────────
 // 穴へ: `enc` は codec の encode、値型に ★ の encoder(`encoders[<scalar>]`)が在ればそれを通す
 function encodeValue(value,scalar) {
  const raw=c.encode(value);
  const encoder=scalar&&spec.encoders?.[scalar];
  if(raw==null||!encoder) return raw;
  return encoder(raw);
 }
 // jsonb の穴。None は SQL の NULL(jsonb の null ではない)
 function json(value) {
  const raw=c.encode(value);
  return raw==null?null:JSON.stringify(raw);
 }
 // 値型の並びの jsonb の穴(B2b の `List(<値型>)`)。要素ごとに `encodeValue` と同じ ★ の encoder を通す
 function jsonEach(value,scalar) {
  const raw=c.encode(value);
  const encoder=spec.encoders?.[scalar];
  if(raw==null) return null;
  return JSON.stringify(encoder&&Array.isArray(raw)?raw.map(item=>item==null?item:encoder(item)):raw);
 }
 // 行から: 読みの戻りの形(`out`)を解釈する
 function at(row,path) { return path?row?.[path]:row; }
 function decodeItem(item,row) {
  const [head,a,b]=item;
  switch(head) {
   case 'entity': {
    // 宣言から導けない decoder(chunk の Embedding ほか)の欄は値を持たない
    const decode=spec.relationDecoders[a];
    return decode?decode(at(row,b)):null;
   }
   case 'phase': return c.phase(spec.phaseModules[a],at(row,b).phase);
   case 'tuple': return a.map(part=>decodeItem(part,row));
   case 'children': return listOf((typeof row?.[b]==='string'?JSON.parse(row[b]):(row?.[b]??[])).map(r=>decodeItem(a,r)));
   case 'number': return Number(row?.[a]??0);
   case 'int': return Number(row?.[a]);
   case 'bool': return Boolean(row?.[a]);
   case 'text': return String(row?.[a]);
   case 'sum': return c.phase(spec.phaseModules[a],row?.[b]);
   case 'value': return c.parse(a,spec.decoders?.[a]?spec.decoders[a](row?.[b]):row?.[b]);
   case 'option': return c.option(row?.[b]??null,()=>decodeItem(a,row));
   // `Read` の record・値型・組(B1b・B1c):生成器が returns の型から書いた写し(行 -> 値)。`present` は Option でない
   // 並びの要素の NULL を名指して落とす
   case 'row': return a(row,present);
  }
  throw new Error('invalid read shape: '+head);
 }
 function present(value,where) {
  if(value==null) throw Object.assign(new Error('read: '+where+' has a NULL item'),{nullAt:where});
  return value;
 }
 function cursorText(keyset,row) {
  return btoa(JSON.stringify(keyset.columns.map(([column,kind])=>{
   const value=row[column];
   if(value==null) return null;
   if(kind==='timestamptz') return c.timeText(value);
   if(kind==='date') return c.dateText(value).slice(0,10);
   return value;
  })));
 }
 // size は頁の大きさ(既定は keyset の定数の size、穴の size は `pageSize`)
 function decodeRows(out,rows,keyset,size=keyset?.size) {
  const [head,item]=out;
  switch(head) {
   case 'list': return listOf(rows.map(row=>decodeItem(item,row)));
   case 'option': return c.option(rows[0]??null,row=>decodeItem(item,row));
   case 'one': return decodeItem(item,rows[0]??{});
   // `Read` の `e.E`(B1a):1 行を要る。0 行は root の 1 文と同じ 404
   case 'single': {
    if(!rows[0]) throw Object.assign(new Error('not_found'),{status:404});
    return decodeItem(item,rows[0]);
   }
   case 'page': {
    const visible=rows.slice(0,size),last=visible.at(-1);
    const cursor=rows.length>size?c.checked(c.page.cursor(cursorText(keyset,last))):null;
    return Page$Page(listOf(visible.map(row=>decodeItem(item,row))),c.option(cursor));
   }
  }
  throw new Error('invalid read out: '+head);
 }
 function cursorParams(raw,keyset) {
  const width=keyset.columns.length;
  if(raw==null) return keyset.uniform?Array(width).fill(null):[false,...Array(width).fill(null)];
  let parts;
  try {
   parts=JSON.parse(atob(c.text(c.unwrap(raw))));
   if(!Array.isArray(parts)||parts.length!==width) throw 0;
  } catch { throw Object.assign(new Error('invalid_argument'),{status:400,field:'cursor'}); }
  return keyset.uniform?parts:[true,...parts];
 }
 // 読みの穴の値の並び(args の順)
 const argValues=(entry,input)=>entry.args.length===0?[]:entry.args.length===1?[input]:[...input];
 // 頁の大きさ。size が穴(keyset の `sizeArg` は args の番号、0.12.2)なら、`readParams` が SQL の `LIMIT $n + 1` に
 // 渡すのと同じ値。定数の size は keyset の size のまま。穴の size が 1 未満なら 400(field は穴の名 `sizeField`)
 function pageSize(entry,input) {
  const index=entry.keyset?.sizeArg;
  if(index==null) return entry.keyset?.size;
  const size=Number(encodeValue(argValues(entry,input)[index],entry.args[index][1]));
  if(!(size>=1)) throw Object.assign(new Error('invalid_argument'),{status:400,field:entry.keyset.sizeField??'size'});
  return size;
 }
 async function readParams(entry,input,state,x) {
  const values=argValues(entry,input);
  const params=[];
  for(const [index,[kind,scalar]] of entry.args.entries()) {
   const value=values[index];
   if(kind==='cursor') params.push(...cursorParams(c.unwrap(value),entry.keyset));
   // `Read` の `List(<値型>)`(B1a)は要素ごとに ★ の encoder を通す(手書きの verb の `['ja', i, 値型]` と同じ値)
   else if(kind==='json') params.push(scalar?jsonEach(value,scalar):json(value));
   else if(kind==='secret') {
    // 秘密は平文で SQL に渡さない ── HMAC の像だけを穴へ、後の verb(同じ要求の中)は x.memo.secret で引く
    const label=secretLabel(value);
    const digest=label===null?await x.claimHmac(secretValue(value)):await x.lookup(label,secretValue(value));
    x.memo.secret=digest;
    params.push(digest);
   }
   else params.push(encodeValue(value,scalar));
  }
  for(const extra of entry.allow??[]) {
   if(extra==='clauses') params.push(JSON.stringify(state.clauses));
   if(extra==='party') params.push(state.resolved?.party??null);
   if(extra==='subject') params.push(state.resolved?.subject_id??null);
  }
  return params;
 }
 // 確かめの文(B2b の `checks`)。★ の SQL を副問い合わせに包み、0 行か 1 列目が偽・NULL の行があれば符号を RAISE
 // (P0001)── transaction ごと取り消し、入口は業務の失敗 `<符号>` にする。符号は宣言で `[a-z][a-z0-9_]*` に限ってある
 function checkStatement(key,code,params) {
  const inner=String(SQL[key]??'').trim().replace(/;\s*$/,'');
  if(!inner) throw new Error('check SQL is missing: '+key);
  const sql="SELECT framework.require_rows(CASE WHEN count(*)>0 AND bool_and(to_jsonb(checked.ok) IS NOT NULL AND to_jsonb(checked.ok)<>'false'::jsonb) THEN 1 ELSE 0 END,'"+code+"')\nFROM (\n"+inner+"\n) AS checked(ok)";
  return {key,sql,params};
 }
 // lock の文の後、他の文の前の位置(lock が無ければ先頭)
 const afterLocks=pending=>{ const index=pending.findIndex(operation=>!operation.lock); return index<0?pending.length:index; };
 // verb: 表の穴の並び(`params`)を input から作る
 async function stageVerb(name,verb,input,x) {
  const values=verb.tuple?[...input]:[input];
  let id=null;
  const params=[];
  const owned=[];
  for(const [kind,a,b] of verb.params) {
   switch(kind) {
    case 'id': id=await x.nextId(); params.push(id); break;
    case 'a': params.push(encodeValue(values[a],b)); break;
    case 'f': params.push(encodeValue(input[a],b)); break;
    case 'at': params.push(x.at); break;
    case 'ja': params.push(b?jsonEach(values[a],b):json(values[a])); break;
    case 'jf': params.push(json(input[a])); break;
    case 'sealed': {
     const kek=await x.secret(b);
     if(kek===null) throw new Error('sealing key is missing');
     const sealed=await seal(input[a],kek);
     x.memo.sealed={...x.memo.sealed,[a]:sealed};
     params.push(sealed.hex);
     break;
    }
    case 'sealed_key': params.push(x.memo.sealed?.[a]?.key_id); break;
    // 持ち主ごとの鍵(0.16.0 B12a):行の鍵(`id`)が決まってから封じる ── 穴の位置だけ取っておく
    case 'owner_sealed': owned.push([params.length,a,b]); params.push(null); break;
    case 'from': case 'to': {
     const transition=verb.transitions[c.tag(values[a])];
     if(!transition) throw new Error('invalid transition: '+name);
     params.push(transition[kind==='from'?0:1]);
     break;
    }
    default: throw new Error('invalid verb param: '+kind);
   }
  }
  for(const [index,prop,[sealName,entity,ownerProp,ownerKind,rowKind]] of owned) {
   const sealDecl=spec.seals?.[sealName];
   if(!sealDecl||id===null) throw new Error('invalid sealed owner: '+name);
   // 持ち主・行の鍵は列の型で DB が返す字に揃える(読みの decoder の AAD と同じ字)
   const owner=canonicalKey(ownerKind,ownerProp===null?id:c.encode(input[ownerProp]));
   // KEK は Target の `secret` だけで読む(`x.secret` は Target の secret)
   params[index]=await sealForOwner({SQL,db:x.state.unclaimedDb??x.db,t:{secret:x.secret},seal:sealDecl,entity,owner,row:canonicalKey(rowKind,id),request:input[prop]});
  }
  const out={key:verb.key,params};
  if(verb.before) out.before=verb.before.map(([key,tokens])=>({key,params:tokens.map(([kind,a,b])=>kind==='f'?encodeValue(input[a],b):encodeValue(values[a],b))}));
  if(verb.created) {
   const [module,ctor,fields,scalar,orderFill]=verb.created;
   const make=construct(spec.drafts[module],ctor);
   if(!make) throw new Error('missing draft constructor: '+module+'.'+ctor);
   out.created=make(...fields.map(field=>field==='id'?c.parse(scalar,id):field==='=order'?c.parse('order',0):input[field]));
   if(orderFill&&SQL[orderFill]) out.orderFill={key:orderFill,id};
   if(spec.subjects?.includes(module)) { out.subject=id; out.party=c.text(input.party); }
  }
  return out;
 }

 // 読みの口は名だけを運ぶ。Service の表に無い名は、表の中で 1 本だけの名ならそれを引く
 function uniqueRead(name) {
  const found=Object.keys(spec.reads).filter(key=>key.endsWith('/'+name));
  return found.length===1?spec.reads[found[0]]:undefined;
 }
 // ── ctx ───────────────────────────────────────────────────────────────
 function makeContext(state) {
  const {record,db,root,at,seed}=state;
  const pending=[];
  let committed=Boolean(state.eventId);
  let ordinal=0;
  const t=state.target??targetOf(state.env,state.execution);
  const x={c,state,at,seed,env:state.env,db,pending,statement,
   nextId:()=>seededId(seed,ordinal++),
   seededId,run:(key,params)=>run(db,key,params),
   apiKeyHmac:plain=>apiKeyHmac(t,plain),claimHmac:plain=>claimHmac(t,plain),lookup:(label,plain)=>lookupHmac(t,label,plain),
   after:work=>{ if(t.after) t.after(work); else Promise.resolve(work).catch(()=>{}); },
   secret:name=>t.secret(name),vars:name=>t.vars(name),
   memo:{}};
  const created=[];
  const ctx={pending,root,async stage(name,input) {
   if(name.startsWith('auth_task:')) {
    if(!spec.authTask) throw new Error('authTask runtime is not configured');
    return spec.authTask.stage(name.slice(10),input,x);
   }
   if(spec.manualVerbs.names.has(name)) return spec.manualVerbs.stage(name,input,x);
   const verb=spec.verbs[name];
   if(!verb) throw new Error('unregistered verb: '+name);
   const out=await stageVerb(name,verb,input,x);
   for(const before of out.before??[]) pending.push(statement(before.key,before.params));
   const operation=statement(out.key,out.params);
   if(out.created!==undefined) { operation.created=out.created; if(out.orderFill) operation.orderFill=out.orderFill; created.push(out); }
   const checks=(verb.checks??[]).map(([key,code,holes])=>checkStatement(key,code,out.params.slice(0,holes)));
   if(verb.lock) {
    operation.lock=true;
    for(const check of checks) check.lock=true;
    pending.splice(afterLocks(pending),0,operation,...checks);
   } else pending.push(operation,...checks);
   if(out.subject&&out.party===state.resolved?.party) ctx.onboard=out.subject;
   return out.created;
  },async read(name,input,owner) {
   // 生成の読みの口は持ち主の Service を添える(`read_of`、0.12.1)── 他の Service の読みを同じ名で 2 本 import
   // しても、その Service の表を直に引く。持ち主の表に無ければ名だけの道に落とさず止める(同じ名の別の読みを引かない)。
   // 添えの無い口(0.12.0 までの生成物・手書きの FFI)は今までどおり、自分の表、import した Service の表
   // (`readAliases`)、表の中で 1 本だけの名の順に引く
   const entry=owner?spec.reads[owner+'/'+name]
    :[record.name,...(spec.readAliases?.[record.name]??[])].map(owner=>spec.reads[owner+'/'+name]).find(Boolean)??uniqueRead(name);
   if(!entry) throw new Error('unregistered read: '+(owner??record.name)+'/'+name);
   if(entry.hook) return entry.hook(input,x);
   // 畳みは root の Service 自身の読みにだけ掛かる
   const folded=!owner||owner===record.name?state.folds?.[name]:undefined;
   if(folded&&state.row) {
    const raw=state.row[folded];
    const value=typeof raw==='string'&&/^[\[{]/.test(raw)?JSON.parse(raw):raw;
    const label=entry.out[0]==='one'?entry.out[1][1]:null;
    return decodeRows(entry.out,Array.isArray(value)?value:[{[label]:value}],entry.keyset);
   }
   // size は SQL より先に見る(1 未満を DB へ流さない)
   const size=pageSize(entry,input);
   const rows=await run(db,entry.key,await readParams(entry,input,state,x));
   // `Read`(B1a)の行に decoder の読む列が欠ければ、欠けた値を返さずに列を名指して落ちる(`SELECT *` もここで見る)
   const missing=rows.length?(entry.columns??[]).filter(column=>!(column in rows[0])):[];
   if(missing.length) {
    // 入口の log は SQL の符号の無い失敗の文言を伏せるので、ここで読みと列を名指す(値は出さない)
    const message='read '+entry.key+': the row has no column '+missing.join(', ');
    try { console.error(JSON.stringify({yumemi:'read.columns',read:entry.key,missing,message})); } catch {}
    throw new Error(message);
   }
   // 値型の `Read`(B1b)は行の唯一の列を写す ── 列の数が違えば(`SELECT *` の読みも)列を名指して落ちる
   const width=entry.width&&rows.length?Object.keys(rows[0]):null;
   if(width&&width.length!==entry.width) {
    const message='read '+entry.key+': the row has '+width.length+' columns ('+width.join(', ')+'), the read copies '+entry.width;
    try { console.error(JSON.stringify({yumemi:'read.columns',read:entry.key,columns:width,message})); } catch {}
    throw new Error(message);
   }
   // `Read` の Option でない欄・素の値型・組の欄の列(B1c、`nonnull` は列の名か位置)が NULL なら、黙って 0・"null"・
   // false・[] にせず列を名指して落ちる。見るのは写す行(並びは全部、ほかは先頭)
   if(entry.nonnull&&rows.length) {
    const nulls=[...new Set((entry.out[0]==='list'?rows:rows.slice(0,1)).flatMap(row=>entry.nonnull.filter(column=>
     (typeof column==='number'?Object.values(row)[column]:row[column])==null).map(column=>
     typeof column==='number'?'#'+(column+1)+' '+Object.keys(row)[column]:column)))];
    if(nulls.length) {
     const message='read '+entry.key+': the column '+nulls.join(', ')+' is NULL, the read copies it to a value that is not an Option';
     try { console.error(JSON.stringify({yumemi:'read.columns',read:entry.key,null:nulls,message})); } catch {}
     throw new Error(message);
    }
   }
   try {
    return decodeRows(entry.out,rows,entry.keyset,size);
   } catch(cause) {
    if(!cause?.nullAt) throw cause;
    const message='read '+entry.key+': the column '+cause.nullAt+' holds a NULL item, the read copies it to a value that is not an Option';
    try { console.error(JSON.stringify({yumemi:'read.columns',read:entry.key,null:[cause.nullAt],message})); } catch {}
    throw new Error(message);
   }
  },relation:relationCapability(db,state),async newId(scalar) {
   // 通し番号は verb の `auto_key` と同じ(`x.nextId`)── 別に数えると同じ id が 2 度出る
   return c.parse(scalar,await x.nextId());
  },async call(name,input) {
   try {
    if(state.connectors?.[name]) return await state.connectors[name](input);
    const connector=spec.connectors[name];
    if(!connector) throw new Error('unregistered connector');
    return await connector(input,x);
   } catch(cause) {
    const diagnostic=connectorFailureDiagnostic(name,cause);
    try { console.error(JSON.stringify(diagnostic)); } catch {}
    throw Object.assign(new Error('upstream_unavailable',{cause}),{status:503,connector:diagnostic.connector});
   }
  },async commit(carry) {
   if(spec.boundaries.has(record.name)) {
    // The commit is an interpreter boundary only.  Recipient RPCs must run
    // before the originating outbox row is marked done; Queue retry then
    // resumes the same event after a partial delivery failure.
    committed=true;
    return true;
   }
   const parent=crypto.randomUUID(),value=c.encode(carry),fold=record.folded;
   const accepted=step.Outcome$Accepted();
   state.committedCarry=value;
   pending.push(statement('framework/outbox_parent',[parent,record.name+':1',JSON.stringify({service:record.name,carry:value,args:c.encode(state.args)}),state.eventId??null,at,!!fold]));
   if(fold) for(const kind of fold.kinds) {
    const payload=spec.folds[kind](value,root);
    pending.push(statement('framework/outbox_child',[crypto.randomUUID(),kind,JSON.stringify(payload),parent,at]));
   }
   await ctx.finish(accepted);
   committed=true;
   return false;
  },async enqueue(kind,input) {
   if(!committed) throw new Error('write connector before commit');
   const payload=spec.enqueues[kind](c.encode(input));
   await db.transaction([statement('framework/outbox_child',[crypto.randomUUID(),kind,JSON.stringify(payload),state.eventId,at])]);
  },async reject(stageRejected,outcome) {
   // 断りの verb だけの transaction。冪等の記録(`state.idempotency` は同じもの)は断りの応答でここに入る。
   // Queue の受け(`state.eventId`)は outbox の行の done も同じ transaction に入れる(0.16.0、yumemi-016-c9 ── 断りで終わった
   // 受けを sweep が送り直さない)。断りの verb 自身の checks の RAISE(P0001)は 503 に包まずそのまま投げる(r2 ── 業務の失敗。
   // Queue の受けは done にし、HTTP は P0001 の写しで答える)。ただし CAS の負けの `conflict` は、Queue の受けでは done にせず
   // retry に回る(r3 ── 分けるのは `outbox.mjs` の `settled`)。媒体の付いた印の包み(`blobs.mjs` の `claimBlobs`)は通さない
   // (0.16.0、yumemi-016-b11a r3 ── 断りの verb の書きで印を立てない。包みの外の db は `state.unclaimedDb`)
   const isolated=makeContext({...state,db:state.unclaimedDb??state.db,eventId:state.eventId??null,seed:await seededId(state.seed,'reject')});
   try {await stageRejected(isolated);await isolated.finish(outcome);}
   catch(cause) {
    if(cause?.code==='P0001') throw cause;
    throw Object.assign(new Error('upstream_unavailable',{cause}),{status:503,connector:cause.connector??state.db?.connector??'neon'});
   }
  },async finish(outcome) {
   if(!pending.length&&!state.eventId) return;
   // 結果(`outcome`)を添えない finish(★ の器・古い生成物)は記録しない ── キーの無い要求と同じ振る舞い
   const keyed=state.idempotency;
   let recording=null,marks=[];
   if(keyed&&!keyed.recorded&&pending.length&&outcome!==undefined) {
    recording=await keyed.encode(outcome);
    [recording,marks]=await orderMarked(pending,keyed,outcome,recording);
    const fills=marks.map(mark=>statement(mark.operation.orderFill.key,[keyed.party,keyed.key,mark.quoted,mark.operation.orderFill.id,mark.placeholder]));
    // lock の文(B2b)があればその後ろ ── lock は transaction の最初の文のまま
    pending.splice(afterLocks(pending),0,statement('framework/idempotency_record',[keyed.party,keyed.key,keyed.hash,JSON.stringify(recording),at]));
    pending.push(...fills);
   }
   if(ctx.onboard) pending.push(statement('framework/session_onboard',[state.resolved.id,state.resolved.party,ctx.onboard]));
   if(state.eventId) pending.push(statement('framework/outbox_done',[state.eventId]));
   // 0.15.0:入口の名・媒体・client の列(`framework/audit_entry` が SQL に在るとき)
   const audited=SQL['framework/audit_entry']!==undefined;
   for(const stage of ['entry','resolve','decode','judge','execute','commit'])
    pending.push(audited
     ?statement('framework/audit_entry',[seed,stage,record.name,state.resolved?.party??null,'ok',at,state.entry?.name??null,state.medium??null,state.client??null])
     :statement('framework/audit',[seed,stage,record.name,state.resolved?.party??null,'ok',at]));
   const result=await transactionWithRetry(db,pending);
   // 入口の合図(0.14)の印。commit した後に 1 回(写しの state でも入口の元の要求に立つ)
   state.afterCommit?.();
   if(spec.authTask&&SQL['framework/auth_task_claim_one']&&state.authTaskIds?.length&&t.after) {
    const ids=[...state.authTaskIds];
    state.authTaskIds.length=0;
    t.after(spec.authTask.flush({db:state.unclaimedDb??db,target:t,env:state.env,run,ids}));
   }
   for(let index=0;index<pending.length;index++) {
    const operation=pending[index],value=operation.created;
    if(!value) continue;
    const rows=Array.isArray(result?.[index])?result[index]:[];
    if(Array.isArray(value)) {
     const byId=new Map(rows.map(row=>[row.id,row]));
     for(const item of value) {
      const row=byId.get(c.text(item.id));
      if(row?.order!==undefined) item.order=c.parse('order',Number(row.order));
     }
    } else {
     const row=rows[0];
     const returned=operation.returned??created.find(entry=>entry.created===value)?.returned;
     if(returned) returned(value,row);
     else if(row?.order!==undefined&&'order' in value) value.order=c.parse('order',Number(row.order));
    }
   }
   // `recorded` は commit の後に置く。落ちた transaction の記録は取り消されているので、★ の db_error が同じ要求で
   // Service を走らせ直したとき、その書きの transaction にも記録を入れる。印は埋めの文が DB の order に替えたので、
   // ここでも RETURNING の order に替えた本文を置く(入口が応答と比べて、同じなら直さない)。RETURNING に order の
   // 列が無かった(値が元のまま)ときは印の本文のまま置き、入口が応答で直す
   if(recording) {
    let body=recording.body;
    if(marks.every(mark=>mark.value.order!==mark.original))
     for(const mark of marks) body=body.split(mark.quoted).join(JSON.stringify(c.encode(mark.value.order)));
    keyed.recorded={...recording,body};
   }
   pending.length=0;
  }};
  return ctx;
 }
 // 並びの Entity を作った書きの記録:作った値の order を印(`yumemi-idempotency-order:<UUID>` の字)に替えて組み直し、
 // 印の外の字が order を置いた記録と同じとき(★ の api_encode・respond が order を加工していない)だけ印の記録を使う。
 // 応答に出ない(印が本文に無い)作った値は埋めない。返すのは [記録, 埋める印]
 async function orderMarked(pending,keyed,outcome,plain) {
  const marks=[];
  for(const operation of pending) {
   const value=operation.created;
   if(!operation.orderFill||!value||Array.isArray(value)||operation.returned||typeof value!=='object'||!('order' in value)) continue;
   const token='yumemi-idempotency-order:'+crypto.randomUUID();
   marks.push({operation,value,original:value.order,token,quoted:JSON.stringify(token),placeholder:JSON.stringify(c.encode(value.order))});
  }
  if(!marks.length) return [plain,[]];
  let marked=null;
  for(const mark of marks) mark.value.order=mark.token;
  try { marked=await keyed.encode(outcome); } catch(_error) { marked=null; }
  finally { for(const mark of marks) mark.value.order=mark.original; }
  if(!marked||marked.status!==plain.status||typeof marked.body!=='string') return [plain,[]];
  const shown=marks.filter(mark=>marked.body.includes(mark.quoted));
  let back=marked.body;
  for(const mark of marks) back=back.split(mark.quoted).join(mark.placeholder);
  if(!shown.length||back!==plain.body) return [plain,[]];
  return [marked,shown];
 }
 async function invoke(state) {
  await loadRoot(state);
  const context=makeContext(state);
  const outcome=await step.interpret(state.record.module.logic(state.actor,state.root,state.args),context);
  // 持ち主ごとの鍵(0.16.0 B12a):返りの `Sealed(String, OwnerKey)` は、読みの Service の allow が通ったとき(入口の門・System の
  // 入口・cron が置いた句が 1 つ以上)だけ開く。書きの Service・句の無い呼び(★ の読み、門を通らない invoke)は閉じたまま返り、
  // 応答の欄は null。業務の失敗・受け付けの返りは開かない
  if(spec.seals&&c.tag(state.record.module.effect)==='read'&&Array.isArray(state.clauses)&&state.clauses.length
   &&!step.Outcome$isFail(outcome)&&!step.Outcome$isAccepted(outcome))
   await openOut({SQL,db:state.unclaimedDb??state.db,t:targetOf(state.target??state.env,state.execution),seals:spec.seals},outcome);
  return outcome;
 }
 return {statement,run,step,seededId,labeledHmac,apiKeyHmac,claimHmac,resolveSession,resolveApiKey,issueSession,revokeParty,
  grantHmac,resolveGrant,grantSubjects,issueGrant,refreshGrant,revokeGrant,
  connectorFailureDiagnostic,actorFor,loadRoot,makeContext,invoke};
}
