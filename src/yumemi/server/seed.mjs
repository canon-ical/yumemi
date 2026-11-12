// yumemi yumemi/server ── 決まった seed(0.16.0、yumemi-016-c5)。outbox の受けと cron の仕事は、試行ごとに seed を引かず、
// 行の id や起床(cron の式・予定の時刻・仕事の名)から導く ── Queue・cron のやり直しで `new_<entity>()` の id が
// ずれない(boundary の Service がその id を RPC に載せても、受け手が重複を除ける。B3 のゲート 2 の P1-1)。
//
// 導き方:`yumemi.seed` の印・用途(`outbox` / `cron`)と部品の JSON を改行で繋いだ字の SHA-256 の頭 16 byte に、
// runtime の `seededId` と同じ版の bit(4)と variant の bit(10)を立てた UUID の形の字。同じ入力なら同じ seed。
// audit の `request_id`(uuid)にもそのまま入る。

/** `use`(`outbox` / `cron`)と部品の並びから seed を導く。部品は JSON で並べる(区切りの字の衝突を避ける)。 */
export async function derivedSeed(use, parts) {
 const text='yumemi.seed\n'+use+'\n'+JSON.stringify(parts);
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))).slice(0,16);
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

/**
 * 予定の時刻を分に切り捨て、ISO の字(ms 付き、UTC)に揃える。Workers の `scheduledTime`(ms の数)と Scheduler の字(秒まで)が
 * 同じ字になり、どちらかが秒・ms でずれても同じ起床の鍵・seed になる(cron の最小の粒は分、yumemi-016-c5 r2)。
 */
export function scheduledAt(value) {
 const at=new Date(value);
 at.setUTCSeconds(0,0);
 return at.toISOString();
}
