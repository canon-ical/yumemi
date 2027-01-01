// yumemi yumemi/server — Windowed counters backed by `framework.counter`. Both request quotas
// (`server.quotas`, checked in `http.mjs`) and Lambda rate limiting (`target/lambda.mjs`'s `limit`)
// share the same statement (`framework/counter_take`).
//
// Rows are keyed by `(name, key, window_start)`. Names are prefixed by caller (`quota:<name>`,
// `limit:<name>`) so user declarations never collide with framework counters. Over-limit requests still
// increment the counter (a single atomic statement with no pre-read). Quotas decrement back on 5xx
// Service responses via `giveCount` (`framework/counter_give`). Expired window rows are removed by
// cron cleanup (`cron.mjs`'s `sweepCounters`).

/** Increments `(name, key, window_start)` by 1 and returns the new count. `window` is an ISO timestamp string. */
export async function takeCount({db,run,name,key,window}) {
 const rows=await run(db,'framework/counter_take',[name,key,window]);
 const n=Number(rows?.[0]?.n);
 if(!Number.isSafeInteger(n)) throw new Error('counter: no count');
 return n;
}

/** Decrements `(name, key, window_start)` incremented by `takeCount` by 1 (clamped at 0). */
export async function giveCount({db,run,name,key,window}) {
 await run(db,'framework/counter_give',[name,key,window]);
}

/** Start of the 1-minute window containing `ms` (epoch ms), as an ISO string with seconds and ms zeroed. */
export function minuteStart(ms) {
 return new Date(Math.floor(ms/60000)*60000).toISOString();
}

// Cache of timezone name -> Intl.DateTimeFormat (reused within an isolate)
const formats=new Map();
function formatOf(zone) {
 let format=formats.get(zone);
 if(!format) {
  format=new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  formats.set(zone,format);
 }
 return format;
}
// Calendar fields for `ms` in timezone `zone`
function partsOf(ms,zone) {
 const parts={};
 for(const part of formatOf(zone).formatToParts(new Date(ms))) parts[part.type]=Number(part.value);
 return parts;
}
// UTC offset (ms, truncated to whole seconds) of timezone `zone` at `ms`
function offsetOf(ms,zone) {
 const p=partsOf(ms,zone);
 return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-Math.floor(ms/1000)*1000;
}

/**
 * Start of the calendar day containing `ms` in IANA timezone `zone` (ISO string). Instants on the same
 * calendar day yield the same string. When midnight is skipped by a DST transition, this still produces
 * one deterministic string per calendar day (not necessarily the first instant of that day — e.g.
 * 2026-09-06 in America/Santiago maps to 23:00 on the previous day). Only uniqueness per calendar day is required.
 */
export function dayStart(ms,zone) {
 const p=partsOf(ms,zone);
 const midnight=Date.UTC(p.year,p.month-1,p.day);
 let start=midnight-offsetOf(midnight,zone);
 const second=offsetOf(start,zone);
 if(midnight-second!==start) start=midnight-second;
 return new Date(start).toISOString();
}
