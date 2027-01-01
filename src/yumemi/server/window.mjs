// yumemi yumemi/server ── cron の Args の窓(0.16.0、yumemi-016-b14)。`server.Windowed` の窓を、起床の予定の時刻 `at` から
// 暦で計算する。起きた時刻ではなく予定の時刻から引くので、遅れた起床・やり直しの起床・2 つ目の指し先の起床でも同じ窓になる。
// 暦の区切りは `zone`(IANA の名)の壁時計。夏時間の境で壁時計の時刻が無い(進む)ときは後ろへずらし、2 度ある(戻る)ときは
// 早い方を取る(Temporal の `compatible` と同じ)。
//
// 窓の字:`previous_day` は `YYYY-MM-DD`、`previous_month` は `YYYY-MM-01` か null(予定の時刻が月の 1 日でない)、
// `months_before`・`hours_before`・`scheduled_at` は ISO の時刻(`toISOString`)。

import { Option$Some, Option$None } from '../../../gleam_stdlib/gleam/option.mjs';
import * as time from '../time.mjs';
import { Result$isOk, Result$Ok$0 } from '../../gleam.mjs';

const formats=new Map();
function formatOf(zone) {
 let format=formats.get(zone);
 if(format===undefined) {
  format=new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  formats.set(zone,format);
 }
 return format;
}

/** `ms`(UTC の ms)の `zone` の壁時計。ms の端数はそのまま持つ */
export function wallOf(ms,zone) {
 const parts={};
 for(const part of formatOf(zone).formatToParts(new Date(ms))) parts[part.type]=part.value;
 return {year:Number(parts.year),month:Number(parts.month),day:Number(parts.day),hour:Number(parts.hour),minute:Number(parts.minute),second:Number(parts.second),ms:((ms%1000)+1000)%1000};
}

const wallMs=w=>Date.UTC(w.year,w.month-1,w.day,w.hour,w.minute,w.second,w.ms);
const offsetAt=(ms,zone)=>wallMs(wallOf(ms,zone))-ms;

/** `zone` の壁時計 `w` の時刻(UTC の ms)。無い時刻は後ろへ、2 度ある時刻は早い方 */
export function instantOf(w,zone) {
 const local=wallMs(w);
 const before=offsetAt(local-86400000,zone);
 const after=offsetAt(local+86400000,zone);
 const hits=[...new Set([before,after])].map(offset=>local-offset).filter(ms=>wallMs(wallOf(ms,zone))===local).sort((a,b)=>a-b);
 return hits.length>0?hits[0]:local-before;
}

const pad=n=>String(n).padStart(2,'0');
const dateText=(year,month,day)=>{
 const value=new Date(Date.UTC(year,month-1,day));
 return `${String(value.getUTCFullYear()).padStart(4,'0')}-${pad(value.getUTCMonth()+1)}-${pad(value.getUTCDate())}`;
};
const lastDay=(year,month)=>new Date(Date.UTC(year,month,0)).getUTCDate();

/**
 * 窓 1 つの字。`window` は `[kind, zone|null, n|null]`(生成の `cron_runtime.mjs` が宣言から書く)。
 * `at` は予定の時刻(ISO の字)
 */
export function windowText(at,[kind,zone,n]) {
 const ms=Date.parse(at);
 if(Number.isNaN(ms)) throw new Error(`yumemi: cron window: at is not a time: ${at}`);
 switch(kind) {
  case 'previous_day': {
   const w=wallOf(ms,zone);
   return dateText(w.year,w.month,w.day-1);
  }
  case 'previous_month': {
   const w=wallOf(ms,zone);
   return w.day===1?dateText(w.year,w.month-1,1):null;
  }
  case 'months_before': {
   const w=wallOf(ms,zone);
   const index=w.year*12+(w.month-1)-n;
   const year=Math.floor(index/12),month=index-year*12+1;
   return new Date(instantOf({...w,year,month,day:Math.min(w.day,lastDay(year,month))},zone)).toISOString();
  }
  case 'hours_before':
   return new Date(ms-n*3600000).toISOString();
  case 'scheduled_at':
   return new Date(ms).toISOString();
  default:
   throw new Error(`yumemi: cron window: unknown kind: ${kind}`);
 }
}

/** 窓の字を Args の欄の値に(`previous_day` は `Date`、`previous_month` は `Option(Date)`、ほかは `Datetime`)。型は生成器が第 81 条で見た */
export function windowValue(kind,text) {
 const checked=result=>{
  if(!Result$isOk(result)) throw new Error(`yumemi: cron window: not a ${kind} value: ${text}`);
  return Result$Ok$0(result);
 };
 switch(kind) {
  case 'previous_day': return checked(time.date(text));
  case 'previous_month': return text===null?Option$None():Option$Some(checked(time.date(text)));
  default: return checked(time.datetime(text));
 }
}
