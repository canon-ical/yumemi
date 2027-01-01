// Cron execution helpers for yumemi/server. Generated `gen/shell.mjs` and
// `gen/cron_runtime.mjs` supply schedules and job tables from `src/server.gleam`.
// `env` may be a plain env object or a `Target`; environment variables are read via
// `t.vars`, and `env` is passed through to `sweep` (which wraps it if needed).
// Job state separates `target` from `x.env` (via `target[envOf]`) so `x.env` stays an
// env object while `x.after` uses the execution attached to the Target.
// When `server.targets` is declared, scheduled handlers pass the planned tick time (`at`)
// and cron expression (`schedule`). With a schedule, job seeds are derived from
// `(schedule, at, job[, row.id])` for deterministic retries; without one, each attempt
// generates a random seed. Apps with a `Lambda` target acquire a lease at tick start via
// `takeLease` so duplicate triggers across targets execute each tick at most once.
import { envOf } from './target.mjs';
import { targetOf } from './target/env.mjs';
import { Outcome$isAccepted, Outcome$isDone, Outcome$isFail } from '../step.mjs';
import { derivedSeed, scheduledAt } from './seed.mjs';
import { missingRoot } from './outbox.mjs';
import { sweepBlobs, sweepDeclared } from './blobs.mjs';
import { windowText, windowValue } from './window.mjs';
import { rekeySeal } from './seal.mjs';

const system=[{phases:null,owner:'no_owner'}];

// Derive the job seed from schedule, tick time, job name (and row id for eachDue), or generate a fresh UUID when unscheduled.
const seedOf=(schedule,at,job,row)=>schedule==null
 ?crypto.randomUUID()
 :derivedSeed('cron',row===undefined?[schedule,scheduledAt(at),job]:[schedule,scheduledAt(at),job,row]);

/**
 * Runs a Service once for each row returned by `query` (with `$1 = at`, the scheduled
 * tick time when `server.targets` is declared or invocation time otherwise), passing
 * each row's `id` as the first Arg.
 * Because the enumeration is a snapshot, rows that lose a CAS race (`conflict` or
 * `40001`) are skipped so later rows still run. Business failures (`Fail` outcome,
 * PostgreSQL `P0001`) and rows deleted after enumeration (`not_found` from `loadRoot`)
 * are also skipped with a `{"yumemi":"cron.failed",job,reason,code}` log line.
 * Infrastructure errors are rethrown so the failed scheduled run stays observable.
 * Folded outbox children are committed with the service write, so each success triggers
 * a sweep (hourly sweeps act as recovery).
 */
export async function eachDue({record,query,idKey,db,env,at,run,invoke,sweep,codec,schedule=null,job=record.name}) {
 const t=targetOf(env);
 const rows=await run(db,query,[at]);
 let done=0;
 for(const row of rows) {
  try {
   const args=record.module.Args$Args(codec.parse(idKey,row.id));
   const outcome=await invoke({record,args,db,env:t[envOf],target:t,resolved:null,clauses:system,at,seed:await seedOf(schedule,at,job,row.id)});
   if(Outcome$isAccepted(outcome)||Outcome$isDone(outcome)) {
    done++;
    await sweep(db,env);
   } else if(Outcome$isFail(outcome)) failedLine(job,'fail',null);
  } catch(error) {
   if(error.message==='conflict'||error.code==='40001') continue;
   if(missingRoot(error)) { failedLine(job,'not_found',null); continue; }
   if(error.code==='P0001') {
    failedLine(job,'P0001',typeof error.message==='string'&&/^[a-z][a-z0-9_]*$/.test(error.message)?error.message:null);
    continue;
   }
   throw error;
  }
 }
 return done;
}

// Log one line for a row skipped due to a business failure (never log values or row IDs).
function failedLine(job,reason,code) {
 try { console.error(JSON.stringify({yumemi:'cron.failed',job,reason,code})); } catch {}
}

/** Invokes a Service once with Args produced by a hook. Throws if it does not finish with `Done`. */
export async function hooked({record,args,db,env,at,invoke,schedule=null,job=record.name}) {
 const t=targetOf(env);
 const outcome=await invoke({record,args,db,env:t[envOf],target:t,resolved:null,clauses:system,at,seed:await seedOf(schedule,at,job)});
 if(!Outcome$isDone(outcome)) throw new Error(record.name.replaceAll('_',' ')+' did not complete');
 return outcome;
}

/**
 * Invokes a `server.Windowed` Service once with window Args. `windows` lists
 * `[arg, kind, zone, n]` in Args field order, derived from scheduled time `at`
 * via `window.mjs`. Returns a map from arg name to window text.
 */
export async function windowed({record,windows,db,env,at,invoke,schedule=null,job=record.name}) {
 const report={};
 const values=windows.map(([arg,kind,zone,n])=>{
  const text=windowText(at,[kind,zone,n]);
  report[arg]=text;
  return windowValue(kind,text);
 });
 await hooked({record,args:record.module.Args$Args(...values),db,env,at,invoke,schedule,job});
 return report;
}

/**
 * Rotates envelope encryption keys (`server.Rekey(seal:)`). `seal` is `{name, kek, previous}`.
 * Rewraps DEKs encrypted under `previous` with `kek` (up to 1,000 rows per run) without calling
 * a Service. KEKs are read from Target `secret`. Emits a summary log line
 * `{"yumemi":"cron.rekey",seal,at,rewrapped,failed,remaining,unknown}` with counts only; once
 * `remaining` reaches 0, `previous` can be removed. Missing `kek` or DB errors throw so the
 * run fails visibly while already-rewrapped pages stay committed.
 */
export async function rekey({seal,db,env,at,run,statement}) {
 const report=await rekeySeal({db,run,statement,t:targetOf(env),seal});
 try { console.log(JSON.stringify({yumemi:'cron.rekey',seal:seal.name,at,...report})); } catch {}
 return report;
}

/** Aggregates pageview counts for the previous and current UTC day and their months (`framework.pageview_rollup`). */
export async function rollupPageviews({db,run,at=new Date().toISOString()}) {
 await run(db,'framework/pageview_rollup',[at]);
}

/**
 * Deletes expired idempotency key rows. Retention comes from env `IDEMPOTENCY_RETENTION_HOURS`
 * (positive number, default 24, read via `t.vars`). Called on every scheduled invocation by
 * generated `shell.mjs` (and `shell.lambda.mjs` when `Lambda` is declared, only after acquiring
 * the lease). Retries after retention expires are treated as new requests.
 * When `server.blobs` is declared, also sweeps unattached media blobs during the same run.
 */
export const defaultIdempotencyHours=24;
export async function purgeIdempotency({db,env,run,at=new Date().toISOString()}) {
 const raw=env==null?undefined:targetOf(env).vars('IDEMPOTENCY_RETENTION_HOURS');
 const hours=Number(raw)>0?Number(raw):defaultIdempotencyHours;
 const before=new Date(Date.parse(at)-hours*3600*1000).toISOString();
 await run(db,'framework/idempotency_sweep',[before]);
 if(env!=null&&sweepDeclared()) await sweepBlobs({db,t:targetOf(env),at});
}

/**
 * Acquires the lease for a scheduled `(cron, at)` tick. Inserts into `framework.cron_lease`
 * via `framework/cron_lease_take` (`ON CONFLICT DO NOTHING RETURNING 1`) and returns `true`
 * only for the winning runner. If another target already took the lease, logs
 * `{"yumemi":"cron.skipped","cron","at"}` and returns `false`. DB errors throw so both
 * targets do not run on a partial failure.
 */
export async function takeLease({db,run,cron,at}) {
 const taken=await run(db,'framework/cron_lease_take',[cron,at]);
 if(taken?.length) return true;
 console.log(JSON.stringify({yumemi:'cron.skipped',cron,at}));
 return false;
}

/**
 * Deletes cron leases older than 7 days before `at`. Secondary targets check the lease
 * seconds to minutes later, so 7 days comfortably exceeds default Lambda async retries
 * (up to 6 hours) and Scheduler retries (up to 24 hours).
 */
export const leaseRetentionDays=7;
export async function sweepLeases({db,run,at=new Date().toISOString()}) {
 const before=new Date(Date.parse(at)-leaseRetentionDays*24*3600*1000).toISOString();
 await run(db,'framework/cron_lease_sweep',[before]);
}

/**
 * Deletes counter windows that started more than 2 days before `at` (`framework/counter_sweep`).
 * The longest window is a quota calendar day (at most 25 hours including DST fallback), so
 * windows older than 2 days are closed in every timezone without resetting active quotas.
 * One-minute rate-limit windows share the same table and are cleaned up together.
 */
export const counterRetentionDays=2;
export async function sweepCounters({db,run,at=new Date().toISOString()}) {
 const before=new Date(Date.parse(at)-counterRetentionDays*24*3600*1000).toISOString();
 await run(db,'framework/counter_sweep',[before]);
}
