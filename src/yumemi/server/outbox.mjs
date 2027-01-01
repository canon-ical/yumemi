// Outbox sender (`sweep`) and consumer (`consume`) for yumemi/server.
// `sweep` claims each row via conditional UPDATE (`framework/outbox_claim`) before sending
// so overlapping sweeps never double-send. Delivery uses `target.outbox.send` (e.g. Workers
// binding `OUTBOX`). Both `sweep(db, t)` and `consume(message, db, t)` accept a `Target` or
// a raw env object (wrapped as a Workers Target for compatibility with 0.15.0 generated callers).
// If the target has no `outbox`, `sweep` leaves rows untouched without claiming them.
// `recording(db)` tracks whether an outbox INSERT committed during a request.
// Consumer seeds are derived from the outbox row id (`seed.mjs`) so queue retries produce
// identical generated entity ids.
import { strip } from './read_retry.mjs';
import { envOf } from './target.mjs';
import { targetOf } from './target/env.mjs';
import { derivedSeed } from './seed.mjs';
import { Outcome$isFail } from '../step.mjs';

// Detects INSERT statements targeting `framework.outbox` (both generated and hand-written SQL),
// ignoring comments and string literals (quoted identifiers like `"framework"."outbox"` are not matched).
const insertsOutbox=text=>/\binsert\s+into\s+framework\s*\.\s*outbox\b/i.test(strip(text??''));

/**
 * Wraps `db` and reports via `wrote()` whether any INSERT into `framework.outbox` succeeded
 * (committed). Failed statements and rolled-back transactions are not counted; read-only
 * requests incur only the regex check.
 */
export function recording(db) {
 let wrote=false;
 const tracked=Object.assign(Object.create(db),{
  async query(text,params,key) { const rows=await db.query(text,params,key); if(insertsOutbox(text)) wrote=true; return rows; },
  async transaction(operations) { const result=await db.transaction(operations); if(operations.some(x=>insertsOutbox(x.sql))) wrote=true; return result; },
 });
 return {db:tracked,wrote:()=>wrote};
}

// Dispatch tables supplied by generated `gen/queue_runtime.mjs`:
//
// - `kinds`: outbox kinds to sweep (`$1` for `framework/outbox_sweep`)
// - `ids`: kind -> `{ id: <scalar name>, versioned?: true }`; versioned consumers receive `(id, version)`, others receive `(id, event)`
// - `consumers`: kind -> `{ base, module, root, actor, party?, field }`; consumers without their own root SQL
//   load the base Service's root and copy `field` and phase into their Root. `party` sets the session party
//   when reading the borrowed root (`QueueParty`), or null when omitted.
// - `registry` (`byName`), `codec`, and `runtime` (`run`, `invoke`, `loadRoot`, `makeContext`, `step`) are
//   generated module namespaces, read lazily at call time to tolerate circular imports.
/** Returns true when an error is a 404 `not_found` from `loadRoot` (shared with `cron.eachDue`). */
export const missingRoot=error=>error?.message==='not_found'&&error?.status===404;

// Maps a CAS conflict error (`P0001` with message `'conflict'`) back to its outbox `{kind, id}`.
const conflicted=new WeakMap();
/**
 * Attempt count at which repeated `conflict` deliveries are logged (1-based `attempts` on
 * Workers Queues or `ApproximateReceiveCount` on SQS). Set to 3 because Queues' default
 * `max_retries` is 3 (DLQ after 4 deliveries, and hourly sweeps reset the counter to 1).
 */
export const conflictRepeatedFrom=3;
/**
 * Called by queue adapters before retrying a failed delivery. When the error is a CAS
 * `conflict` and `attempts >= conflictRepeatedFrom`, logs
 * `{"yumemi":"outbox.conflict_repeated",kind,id,attempts}` without marking the row done
 * so it remains eligible for retry.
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
   // Advance `sent_at` before sending; 0 rows means another sweep already claimed this row.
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
  // Consumers ending in a business failure (`Fail` outcome, `step.reject`, PostgreSQL `P0001`,
  // or `not_found` from `loadRoot`) mark the row done and log one line instead of throwing,
  // avoiding endless retry/DLQ/sweep loops. `step.reject` already marks the row done in its
  // own transaction, so the UPDATE here is a no-op. DB/connector errors and CAS conflicts
  // (`P0001` with message `'conflict'`) are rethrown for retry against a fresh root, matching
  // `cron.eachDue`.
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
