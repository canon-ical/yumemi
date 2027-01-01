// yumemi yumemi/server ── cron の回し方(WGy、0.11.1)。式と仕事の表は app の生成物 `gen/shell.mjs` /
// `gen/cron_runtime.mjs` が `src/server.gleam` の `cron` から書く。
// 0.16.0:`env` は env か指し先の `Target`(`target.mjs`)。env の字は `t.vars` で読み、sweep へはそのまま渡す(sweep が包む)。
// 仕事の state には Target(`target`)と、`x.env` に見せる env(Target の `envOf`)を分けて渡す(yumemi-016-c4a ── Target を
// env の欄に入れると `x.env` が Target になる。生成の scheduled が execution を持つ Target を渡せば `x.after` が待たれる)。
// 0.16.0(yumemi-016-c5):`server.targets` を宣言した app の生成の scheduled は、起床の予定の時刻(`at`)と式(`schedule`)を
// 仕事まで渡す。式が在れば仕事の seed は (式, at, 仕事の名[, 行の id]) から導く(`seed.mjs`、やり直しで同じ id)。式の無い
// 呼び(宣言しない app・契約の外の呼び)は今までどおり試行ごとの seed。`Lambda` を宣言した app は起床の頭で
// `takeLease` を取り、取れなければその起床の仕事を全部飛ばす(両方の指し先が同じ式で起きても 1 回だけ走る)。
import { envOf } from './target.mjs';
import { targetOf } from './target/env.mjs';
import { Outcome$isAccepted, Outcome$isDone, Outcome$isFail } from '../step.mjs';
import { derivedSeed, scheduledAt } from './seed.mjs';
import { missingRoot } from './outbox.mjs';
import { sweepBlobs, sweepDeclared } from './blobs.mjs';
import { windowText, windowValue } from './window.mjs';
import { rekeySeal } from './seal.mjs';

const system=[{phases:null,owner:'no_owner'}];

// 仕事の seed。式が在れば起床と仕事の名(eachDue は行の id も)から導き、無ければ試行ごと
const seedOf=(schedule,at,job,row)=>schedule==null
 ?crypto.randomUUID()
 :derivedSeed('cron',row===undefined?[schedule,scheduledAt(at),job]:[schedule,scheduledAt(at),job,row]);

/**
 * 列挙の読み(`query`、`$1` = `at`。`server.targets` を宣言した app は起床の予定の時刻、ほかは起動時刻)の行ごとに
 * Service を 1 回ずつ呼ぶ。行の `id` を Args の 1 つ目へ。
 * 列挙は snapshot なので、同時の編集で CAS に負けた行は飛ばし、後の行にも機会を残す。業務の失敗(logic の Fail・
 * PostgreSQL の RAISE の P0001)で終わった行と、列挙の後に root の行が消えた行(`loadRoot` の `not_found`、r2)も飛ばして残りの行を
 * 回し、`{"yumemi":"cron.failed",job,reason,code}` を 1 行出す(0.16.0、yumemi-016-c9 ── 前は投げ直し、その起床の残りの行が
 * 走らなかった)。基盤の失敗は
 * 投げ直して、scheduled の起動を観測できるようにする。畳んだ子(folded)は同じ commit で書かれるので、
 * 成功のたびに sweep で送る(毎時の sweep が回復の道)。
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

// 業務の失敗で飛ばした行の 1 行(値・行の id は出さない)
function failedLine(job,reason,code) {
 try { console.error(JSON.stringify({yumemi:'cron.failed',job,reason,code})); } catch {}
}

/** hook が作った Args で Service を 1 回呼ぶ。Done で終わらなければ投げる。 */
export async function hooked({record,args,db,env,at,invoke,schedule=null,job=record.name}) {
 const t=targetOf(env);
 const outcome=await invoke({record,args,db,env:t[envOf],target:t,resolved:null,clauses:system,at,seed:await seedOf(schedule,at,job)});
 if(!Outcome$isDone(outcome)) throw new Error(record.name.replaceAll('_',' ')+' did not complete');
 return outcome;
}

/**
 * 窓の Args で Service を 1 回呼ぶ(0.16.0、yumemi-016-b14 ── `server.Windowed`)。`windows` は Args の欄の順の
 * `[arg, kind, zone, n]`。窓は予定の時刻 `at` から引く(`window.mjs`)。返りは欄の名ごとの窓の字(hook の `report` と同じ置き場)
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
 * 封じの鍵の替え(0.16.0、yumemi-016-b12b ── `server.Rekey(seal:)`)。`seal` は `{name, kek, previous}`。`previous` で包んだ DEK を
 * `kek` で包み直す(`seal.mjs` の `rekeySeal`、起床 1 回で最大 1,000 行)。Service は呼ばない。KEK は Target の `secret` で読む。
 * 終わりに `{"yumemi":"cron.rekey",seal,at,rewrapped,failed,remaining,unknown}` を 1 行出す(数だけ。`remaining` が 0 になれば
 * `previous` の秘密を外してよい)。`kek` が無い・DB の失敗は投げる(scheduled の失敗として見える。書いた頁は残り、次の起床が続きを拾う)
 */
export async function rekey({seal,db,env,at,run,statement}) {
 const report=await rekeySeal({db,run,statement,t:targetOf(env),seal});
 try { console.log(JSON.stringify({yumemi:'cron.rekey',seal:seal.name,at,...report})); } catch {}
 return report;
}

/** 数える口の器の集計(0.12)。前の日と当日(UTC)の日と、その月を畳み直す(`framework.pageview_rollup`)。 */
export async function rollupPageviews({db,run,at=new Date().toISOString()}) {
 await run(db,'framework/pageview_rollup',[at]);
}

/**
 * 冪等キーの古い行を消す(0.13)。保持期間は env `IDEMPOTENCY_RETENTION_HOURS`(正の数、既定 24、`t.vars` で読む)。
 * 生成の `shell.mjs` の scheduled が式によらず起動のたびに呼ぶ(`Lambda` を宣言した app は `shell.lambda.mjs` も呼び、
 * どちらも起床の鍵を取った起床だけ)。期間を過ぎた後の再投稿は新しい要求になる。
 * 0.16.0(yumemi-016-b11a):`server.blobs` を宣言した app は、同じ起床で付かない媒体も消す(`blobs.mjs` の `sweepBlobs`。
 * 宣言の無い app では何もしない)。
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
 * 起床の鍵(0.16.0、yumemi-016-c5)。`Lambda` を宣言した app の生成の scheduled が起床の頭で 1 回呼ぶ。(式, 予定の時刻)の
 * 1 行を `framework.cron_lease` に入れ(`framework/cron_lease_take`、`ON CONFLICT DO NOTHING RETURNING 1`)、入れられた起床だけが
 * true。先に取った指し先があれば false で、`{"yumemi":"cron.skipped","cron","at"}` を 1 行 log に出す。DB の失敗は投げる
 * (その起床の仕事は走らない。片方だけの失敗で両方が走るのを避け、落ちは scheduled の失敗として見える)。
 */
export async function takeLease({db,run,cron,at}) {
 const taken=await run(db,'framework/cron_lease_take',[cron,at]);
 if(taken?.length) return true;
 console.log(JSON.stringify({yumemi:'cron.skipped',cron,at}));
 return false;
}

/**
 * 古い起床の鍵を消す(0.16.0、yumemi-016-c5)。予定の時刻が `at` の 7 日より前の行。同じ起床を 2 つ目の指し先が引くのは
 * 数秒〜数分の後で、Lambda の非同期の再試行(既定で最大 6 時間)と Scheduler の再試行(既定で最大 24 時間)より長く持つ。
 * 生成の scheduled が冪等キーの掃除(`purgeIdempotency`)と同じ起床で呼ぶ。
 */
export const leaseRetentionDays=7;
export async function sweepLeases({db,run,at=new Date().toISOString()}) {
 const before=new Date(Date.parse(at)-leaseRetentionDays*24*3600*1000).toISOString();
 await run(db,'framework/cron_lease_sweep',[before]);
}

/**
 * 古い数えの窓を消す(0.16.0、yumemi-016-b6)。窓の始まりが `at` の 2 日より前の行(`framework/counter_sweep`)。いちばん長い
 * 窓は回数の天井の暦日で、始まりから終わりまでは夏時刻の日でも 25 時間 ── 2 日より前に始まった窓はどの時刻帯でも閉じている
 * (今の窓を消すと数えが 0 に戻り、天井の 2 倍まで通る)。1 分の窓(Lambda の流量)も同じ表なので同じ起床で消える。
 * 生成の scheduled が冪等キーの掃除(`purgeIdempotency`)と同じ起床で呼ぶ(`server.quotas` か `Lambda` を宣言した app)。
 */
export const counterRetentionDays=2;
export async function sweepCounters({db,run,at=new Date().toISOString()}) {
 const before=new Date(Date.parse(at)-counterRetentionDays*24*3600*1000).toISOString();
 await run(db,'framework/counter_sweep',[before]);
}
