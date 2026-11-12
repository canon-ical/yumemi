// yumemi yumemi/server ── cron の回し方(WGy、0.11.1)。式と仕事の表は app の生成物 `gen/shell.mjs` /
// `gen/cron_runtime.mjs` が `src/server.gleam` の `cron` から書く。
// 0.16.0:`env` は env か指し先の `Target`(`target.mjs`)。env の字は `t.vars` で読み、sweep へはそのまま渡す(sweep が包む)。
// 仕事の state には Target(`target`)と、`x.env` に見せる env(Target の `envOf`)を分けて渡す(yumemi-016-c4a ── Target を
// env の欄に入れると `x.env` が Target になる。生成の scheduled が execution を持つ Target を渡せば `x.after` が待たれる)。
import { envOf } from './target.mjs';
import { targetOf } from './target/env.mjs';
import { Accepted, Done } from '../step.mjs';

const system=[{phases:null,owner:'no_owner'}];

/**
 * 列挙の読み(`query`、`$1` = 起動時刻)の行ごとに Service を 1 回ずつ呼ぶ。行の `id` を Args の 1 つ目へ。
 * 列挙は snapshot なので、同時の編集で CAS に負けた行は飛ばし、後の行にも機会を残す。基盤の失敗は
 * 投げ直して、scheduled の起動を観測できるようにする。畳んだ子(folded)は同じ commit で書かれるので、
 * 成功のたびに sweep で送る(毎時の sweep が回復の道)。
 */
export async function eachDue({record,query,idKey,db,env,at,run,invoke,sweep,codec}) {
 const t=targetOf(env);
 const rows=await run(db,query,[at]);
 let done=0;
 for(const row of rows) {
  try {
   const args=new record.module.Args(codec.parse(idKey,row.id));
   const outcome=await invoke({record,args,db,env:t[envOf],target:t,resolved:null,clauses:system,at,seed:crypto.randomUUID()});
   if(outcome instanceof Accepted||outcome instanceof Done) {
    done++;
    await sweep(db,env);
   }
  } catch(error) {
   if(error.message==='conflict'||error.code==='40001') continue;
   throw error;
  }
 }
 return done;
}

/** hook が作った Args で Service を 1 回呼ぶ。Done で終わらなければ投げる。 */
export async function hooked({record,args,db,env,at,invoke}) {
 const t=targetOf(env);
 const outcome=await invoke({record,args,db,env:t[envOf],target:t,resolved:null,clauses:system,at,seed:crypto.randomUUID()});
 if(!(outcome instanceof Done)) throw new Error(record.name.replaceAll('_',' ')+' did not complete');
 return outcome;
}

/** 数える口の器の集計(0.12)。前の日と当日(UTC)の日と、その月を畳み直す(`framework.pageview_rollup`)。 */
export async function rollupPageviews({db,run,at=new Date().toISOString()}) {
 await run(db,'framework/pageview_rollup',[at]);
}

/**
 * 冪等キーの古い行を消す(0.13)。保持期間は env `IDEMPOTENCY_RETENTION_HOURS`(正の数、既定 24、`t.vars` で読む)。
 * 生成の `shell.mjs` の scheduled が式によらず起動のたびに呼ぶ。期間を過ぎた後の再投稿は新しい要求になる。
 */
export const defaultIdempotencyHours=24;
export async function purgeIdempotency({db,env,run,at=new Date().toISOString()}) {
 const raw=env==null?undefined:targetOf(env).vars('IDEMPOTENCY_RETENTION_HOURS');
 const hours=Number(raw)>0?Number(raw):defaultIdempotencyHours;
 const before=new Date(Date.parse(at)-hours*3600*1000).toISOString();
 await run(db,'framework/idempotency_sweep',[before]);
}
