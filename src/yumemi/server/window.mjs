// yumemi yumemi/server — Calendar window calculation for `server.Windowed` cron Args. Windows are
// derived from the scheduled timestamp `at` (not wall-clock execution time) so delayed runs, retries,
// and secondary targets compute identical windows. Boundaries use IANA timezone `zone`; DST gaps shift
// forward and DST overlaps choose the earlier instant (matching Temporal's `compatible` disambiguation).
//
// Formats: `previous_day` -> `YYYY-MM-DD`; `previous_month` -> `YYYY-MM-01` or null (when not the 1st);
// `months_before`, `hours_before`, `scheduled_at` -> ISO timestamp (`toISOString`).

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

/** Wall-clock fields of UTC timestamp `ms` in timezone `zone` (preserving millisecond remainder). */
export function wallOf(ms,zone) {
 const parts={};
 for(const part of formatOf(zone).formatToParts(new Date(ms))) parts[part.type]=part.value;
 return {year:Number(parts.year),month:Number(parts.month),day:Number(parts.day),hour:Number(parts.hour),minute:Number(parts.minute),second:Number(parts.second),ms:((ms%1000)+1000)%1000};
}

const wallMs=w=>Date.UTC(w.year,w.month-1,w.day,w.hour,w.minute,w.second,w.ms);
const offsetAt=(ms,zone)=>wallMs(wallOf(ms,zone))-ms;

/** Converts wall-clock fields `w` in `zone` to UTC ms (gaps shift forward; overlaps pick the earlier instant). */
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
 * Computes one window value string. `window` is `[kind, zone|null, n|null]` and `at` is an ISO timestamp.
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

/** Parses a window string into its Args value (`Date` for `previous_day`, `Option(Date)` for `previous_month`, else `Datetime`). */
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
