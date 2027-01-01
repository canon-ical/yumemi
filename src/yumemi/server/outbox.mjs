// yumemi yumemi/server ── outbox の送り(sweep)と受け(consume)(WGy、0.11.1)。
// 0.11.6:sweep は行を送る前に `framework/outbox_claim`(条件付き UPDATE)で取る。重なった sweep は同じ行を
// 取れず、送らない。0.16.0:送りは指し先の `outbox.send`(`Target`、Workers は binding `OUTBOX`)。`sweep(db, t)` /
// `consume(message, db, t)` の `t` は Target か env(0.15.0 の生成物の scheduled・cron は env を渡す。env なら Workers の
// Target に包む)。指し先に `outbox` が無ければ sweep は行を取らずに返す(行は残り、配達の口のある sweep が送る)。
// `recording(db)` は要求の中で outbox へ INSERT する文が commit されたかを数える(fetch の口が使う)。
// 0.16.0(yumemi-016-c5):受けの seed は試行ごとに引かず、outbox の行の id から導く(`seed.mjs`)── Queue のやり直しでも
// `new_<entity>()` の id が同じ(B3 のゲート 2 の P1-1)。
import { strip } from './read_retry.mjs';
import { envOf } from './target.mjs';
import { targetOf } from './target/env.mjs';
import { derivedSeed } from './seed.mjs';
import { Outcome$isFail } from '../step.mjs';

// outbox へ INSERT する文か(生成の outbox_parent / outbox_child も、手書きの SQL の `WITH … INSERT` も)。
// 注釈と文字列の中の字は数えない。引用識別子(`"framework"."outbox"`)は見ない
const insertsOutbox=text=>/\binsert\s+into\s+framework\s*\.\s*outbox\b/i.test(strip(text??''));

/**
 * db を包み、outbox へ INSERT する文が成功で返ったか(commit されたか)を `wrote()` で返す。
 * 失敗した文・rollback した transaction は数えない。読みしか無い要求では何も足さない(文の字を見るだけ)。
 */
export function recording(db) {
 let wrote=false;
 const tracked=Object.assign(Object.create(db),{
  async query(text,params,key) { const rows=await db.query(text,params,key); if(insertsOutbox(text)) wrote=true; return rows; },
  async transaction(operations) { const result=await db.transaction(operations); if(operations.some(x=>insertsOutbox(x.sql))) wrote=true; return result; },
 });
 return {db:tracked,wrote:()=>wrote};
}

// 表(kind の集合・id の codec・consumer の対応)は app の生成物 `gen/queue_runtime.mjs` が渡す。
//
// - `kinds`: 送る kind の名(`framework/outbox_sweep` の `$1`)
// - `ids`: kind -> { id: <scalar の名>, versioned?: true }。versioned は Args が (id, version)、それ以外は (id, event)
// - `consumers`: kind -> { base, module, root, actor, party?, field }。root の 1 文を持たない consumer は、
//   base の Service の root を読み、`field` の Entity と相だけを写して自分の Root を作る。`party` は借りた root を
//   読む session の party(app の `server.roots` の `QueueParty`)。無ければ party 無しで読む
// - `registry`(byName)/ `codec` / `runtime`(run・invoke・loadRoot・makeContext・step)は app の生成物の
//   module 名前空間。生成物どうしが循環して import するので、中身は呼ばれた時に読む
/** root の行が無い(`runtime.mjs` の `loadRoot` の `not_found`)。cron の `eachDue` も同じ判定で行を飛ばす */
export const missingRoot=error=>error?.message==='not_found'&&error?.status===404;

// 受けが CAS の負け(P0001 の `conflict`)で投げた error → その行の `{kind, id}`(yumemi-016-c10)
const conflicted=new WeakMap();
/**
 * `conflict` の受けを何回目の配達から log に出すか(Workers の Queue の `attempts`、SQS の `ApproximateReceiveCount` は 1 から)。
 * 3 にしたのは、Queues の `max_retries` の既定 3 では配達が 4 回で DLQ へ落ち、毎時の sweep が送り直すと数が 1 に戻るから
 * (5 だと既定の設定で 1 度も出ない)
 */
export const conflictRepeatedFrom=3;
/**
 * 殻の受け(Workers の `queue`、Lambda の `deliver`)が consume の投げを retry に回す前に呼ぶ。投げが CAS の負けの `conflict` で、
 * 配達の回数 `attempts` が `conflictRepeatedFrom` 以上なら `{"yumemi":"outbox.conflict_repeated",kind,id,attempts}` を 1 行
 * (値は出さない)。行は done にしない(retry に回る ── C9 のゲート 2 の P1-A:版付きの kind・消えた親の下の子は、log を
 * 出さずに DLQ と毎時の sweep を回り続けた)
 */
export function conflictRepeated(error,attempts) {
 const row=error!==null&&typeof error==='object'?conflicted.get(error):undefined;
 if(!row||!Number.isInteger(attempts)||attempts<conflictRepeatedFrom) return false;
 try { console.error(JSON.stringify({yumemi:'outbox.conflict_repeated',kind:row.kind,id:row.id,attempts})); } catch {}
 return true;
}

export function outbox({ kinds, ids, consumers, registry, codec, runtime }) {
 const run=(...args)=>runtime.run(...args);
 async function sweep(db,target) {
  const t=targetOf(target);
  if(!t.outbox) return 0;
  const rows=await run(db,'framework/outbox_sweep',[kinds]);
  let sent=0;
  for(const row of rows) {
   // 送る前に sent_at を進める。先に取った sweep があれば 0 行で、この sweep は送らない
   const claimed=await run(db,'framework/outbox_claim',[row.id]);
   if(!claimed?.length) continue;
   await t.outbox.send({id:row.id});
   sent++;
  }
  return sent;
 }
 async function consume(message,db,target,connectors) {
  const t=targetOf(target);
  const env=t[envOf];
  const row=(await run(db,'framework/outbox_get',[message.id]))[0];
  const { invoke, loadRoot, makeContext, step } = runtime;
  const byName = registry.byName;
  const id_codec=ids[row?.kind];
  if(!row||!id_codec) return;
  const consumer=consumers[row.kind];
  const record=consumer
   ? {...byName[consumer.base],name:row.kind,module:consumer.module,root:consumer.root,fields:['id','event'],folded:null}
   : byName[row.kind];
  const payload=row.payload;
  if(!payload||typeof payload.id!=='string') throw new Error('invalid outbox payload');
  const id=codec.parse(id_codec.id,payload.id);
  const seed=await derivedSeed('outbox',[row.id]);
  let args;
  if(id_codec.versioned) {
   if(!Number.isInteger(payload.version)) throw new Error('invalid outbox payload');
   args=record.module.Args$Args(id,payload.version);
  } else args=record.module.Args$Args(id,codec.parse('event_id',row.id));
  if(consumer) {
   const baseRecord=byName[consumer.base];
   const resolved=consumer.party?{party:consumer.party}:null;
   const state={record:baseRecord,args,db,env,target:t,connectors,resolved,clauses:[{phases:null,owner:'no_owner'}],at:new Date().toISOString(),seed,eventId:row.id};
   return settled(row,async()=>{
    await loadRoot(state);
    const loaded=state.root;
    state.record=record;
    state.root=record.root.Root$Root(loaded[consumer.field],loaded.phase,loaded.at,loaded.seed);
    state.actor=consumer.actor();
    const context=makeContext(state);
    return step.interpret(record.module.logic(state.actor,state.root,args),context);
   });
  }
  await settled(row,()=>invoke({record,args,db,env,target:t,connectors,resolved:null,clauses:[{phases:null,owner:'no_owner'}],at:new Date().toISOString(),seed,eventId:row.id}));
  // 業務の失敗(logic の Fail・`step.reject`・PostgreSQL の RAISE の P0001)で終わった受けは、行を done にして log を 1 行出し、
  // 投げない(0.16.0、yumemi-016-c9 ── maintainer decision)。Queue は ack し、sweep は送り直さない(前は Queue の retry と毎時の sweep で
  // 回り続け、決まった seed の下では断りの行の主キーがぶつかって 503 → DLQ を毎時くり返した)。`reject` は断りの verb と
  // 同じ transaction で done を入れる(`runtime.mjs`)ので、ここの done は 0 行の UPDATE。root の行が消えている受け(`loadRoot` の
  // `not_found`)も業務の失敗に数える(r2、maintainer decision ── 前は 404 が retry → DLQ → 毎時の sweep を繰り返した)。DB・connector の
  // 失敗は今までどおり投げて再試行に回す。verb の CAS の負け(`framework.require_rows(…,'conflict')` の P0001 の `conflict`)は
  // 業務の失敗に数えず投げる(r3、maintainer decision ── 同時の書きで負けた受けを捨てない。retry で新しい root から読み直す。cron の
  // `eachDue` が `conflict` を次の起床に残すのと揃える)
  async function settled(row,work) {
   let outcome;
   try { outcome=await work(); }
   catch(error) {
    if(missingRoot(error)) { await failed(row,'not_found',null); return undefined; }
    if(error?.code==='P0001'&&error.message==='conflict') { conflicted.set(error,{kind:row.kind,id:row.id}); throw error; }
    if(error?.code!=='P0001') throw error;
    await failed(row,'P0001',typeof error.message==='string'&&/^[a-z][a-z0-9_]*$/.test(error.message)?error.message:null);
    return undefined;
   }
   if(Outcome$isFail(outcome)) await failed(row,'fail',null);
   return outcome;
  }
  async function failed(row,reason,code) {
   await run(db,'framework/outbox_done',[row.id]);
   try { console.error(JSON.stringify({yumemi:'outbox.failed',kind:row.kind,id:row.id,reason,code})); } catch {}
  }
 }
 return { sweep, consume };
}
