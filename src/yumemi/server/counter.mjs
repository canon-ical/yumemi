// yumemi yumemi/server ── 窓ごとの数え `framework.counter`(0.16.0、yumemi-016-b6)。回数の天井(`server.quotas`、`http.mjs` の
// 検査 10 の頭)と Lambda の流量の制限(`target/lambda.mjs` の `limit`)が同じ 1 文(`framework/counter_take`)を使う。
// 設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「B6 回数の天井」「契約の働き 8」。
//
// 行は (name, key, window_start) で、`window_start` は窓の始まりの時刻。名は使い手の頭で分ける(回数の天井は `quota:<名>`、
// 流量は `limit:<名>`)── 宣言の名が framework の名と重なっても行が混ざらない。上限を超えた要求も 1 足す(数えは 1 文で、
// 足す前に読まない)。回数の天井は Service が 5xx で終わった要求の数えを 1 戻す(`giveCount`、`framework/counter_give`)。
// 古い窓の行は cron の掃除が消す(`cron.mjs` の `sweepCounters`)。

/** (name, key, window_start) の行に 1 足し、足した後の数を返す。`window` は ISO の時刻の字。 */
export async function takeCount({db,run,name,key,window}) {
 const rows=await run(db,'framework/counter_take',[name,key,window]);
 const n=Number(rows?.[0]?.n);
 if(!Number.isSafeInteger(n)) throw new Error('counter: no count');
 return n;
}

/** `takeCount` で足した (name, key, window_start) の行から 1 引く(0 より下には引かない)。 */
export async function giveCount({db,run,name,key,window}) {
 await run(db,'framework/counter_give',[name,key,window]);
}

/** `ms`(epoch ms)を含む 1 分の窓の始まり(ISO の字、秒と ms は 0)。 */
export function minuteStart(ms) {
 return new Date(Math.floor(ms/60000)*60000).toISOString();
}

// 時刻帯の名 -> 字に割る書式(isolate の中で使い回す)
const formats=new Map();
function formatOf(zone) {
 let format=formats.get(zone);
 if(!format) {
  format=new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  formats.set(zone,format);
 }
 return format;
}
// `ms` の時刻帯 `zone` での暦の欄
function partsOf(ms,zone) {
 const parts={};
 for(const part of formatOf(zone).formatToParts(new Date(ms))) parts[part.type]=Number(part.value);
 return parts;
}
// `ms` での時刻帯 `zone` の UTC からのずれ(ms、秒の端は落とす)
function offsetOf(ms,zone) {
 const p=partsOf(ms,zone);
 return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-Math.floor(ms/1000)*1000;
}

/**
 * `ms` を含む時刻帯 `zone`(IANA の名)の暦日の始まり(その日の 0 時、ISO の字)。同じ暦日の時刻からは同じ字。
 * 0 時が夏時刻の切り替えで飛ぶ日も、暦日ごとに 1 つに決まる字(その日の最初の時刻とは限らない ── America/Santiago の
 * 2026-09-06 は前日の 23:00 の字)。使うのは暦日ごとに 1 つに決まることだけ。
 */
export function dayStart(ms,zone) {
 const p=partsOf(ms,zone);
 const midnight=Date.UTC(p.year,p.month-1,p.day);
 let start=midnight-offsetOf(midnight,zone);
 const second=offsetOf(start,zone);
 if(midnight-second!==start) start=midnight-second;
 return new Date(start).toISOString();
}
