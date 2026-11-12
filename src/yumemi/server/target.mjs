// yumemi yumemi/server ── 指し先の契約 `Target`(0.16.0、yumemi-016-c1)。runtime(`http.mjs`・`runtime.mjs`・`live.mjs`・
// `cron.mjs`・`outbox.mjs`)は指し先の部品(Workers の `waitUntil`・binding の `.get()`・Rate Limiting・DO の stub・Queue)を
// 直に掴まず、この 1 つの値だけを読む。指し先ごとの実装は `target/<指し先>.mjs` が組む(Workers は `target/workers.mjs`)。
// runtime が env を渡されたときに包む互換の口は `target/env.mjs`(指し先に依らない、yumemi-016-c2)。
// 設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「指し先の契約」「契約の働き 1〜8」。
//
// ★ と gear に渡すのは `x.after`・`x.secret`・`x.vars`(runtime の ctx の `x`)だけで、`Target` そのものと指し先の名は
// 渡さない(★ に指し先の分岐を書かせない)。`x.env` は 0.16.0 でも残す(Workers では今の env)。

/** @typedef {object} Target
 * @property {((work: Promise<unknown>) => void)|null} after   応答の後の仕事(速さのための仕事で、確かさは担わない)。
 *   待つ所の無い指し先(`waitUntil` の無い execution)は null ── 呼ぶ側は仕事を始める前に見て、null なら始めない
 * @property {(name: string) => Promise<string|null>} secret   無い→null、読めない→TargetError('secret_unreadable')。
 *   短い鍵を断る検査は呼ぶ側が持つ
 * @property {(name: string) => string|undefined} vars         秘密でない env の字
 * @property {{send(message: {id: string}): Promise<void>}|null} outbox   outbox の行の配達(行の id だけを送る)
 * @property {(name: string, key: string, perMinute: number) => Promise<boolean>} limit   この鍵のこの 1 分が上限の内か。
 *   数える所の無い指し先は常に true
 * @property {boolean} [limitAfterResolve]   API key の入口の `limit` を鍵が引けてから数える指し先か(Lambda ── 数えが DB の
 *   行なので、知らない鍵の要求で行を増やさない。yumemi-016-b6)。無ければ鍵を引く前に数える(Workers の binding)
 * @property {{publish(to: string): Promise<number>, accept(request: Request, verified: object): Promise<Response>}|null} signal
 *   合図(`live.mjs` の札を確かめた後の socket の受けと、宛先への合図)。null なら札も合図も無い
 * @property {{fetch(request: Request): Promise<Response>}|null} app      面 → app
 * @property {{fetch(request: Request): Promise<Response|null>}|null} assets   静的な file
 * @property {((store: string) => BlobStore|null)|null} blobs   媒体の置き場(yumemi-016-b11a)。`store` は宣言の置き場の env の名。
 *   Workers は R2 の binding `<store>`、Lambda は S3 の bucket(env `<store>` の字、`<store>_ENDPOINT` で R2 の S3 互換の口へも
 *   向けられる)。置き場が無ければ null。落ちた口は `TargetError('blobs_unavailable')`
 * @property {null} cache     B11c で定める
 */
/** @typedef {object} BlobStore 媒体の置き場の契約(yumemi-016-b11a)
 * @property {(key: string) => Promise<{body: Uint8Array, contentType: string|null, size: number, etag: string|null}|null>} get   無ければ null
 * @property {(key: string, body: Uint8Array|string, options?: {contentType?: string}) => Promise<void>} put
 * @property {(key: string) => Promise<void>} delete   無い key も成功
 * @property {(options?: {prefix?: string, cursor?: string|null, limit?: number}) => Promise<{keys: Array<{key: string, size: number, uploaded: string|null}>, cursor: string|null}>} list
 * @property {((method: 'GET'|'PUT', key: string, options?: {expires?: number}) => Promise<string>)|null} presign   期限付きの URL。
 *   Lambda(S3)だけ、Workers(R2 の binding)は null。PUT は `contentType` と(渡せば)`length` を署名する
 * multipart(yumemi-016-b11b、`blobs.mjs` の `x.blobs.upload`・`complete`・`abort` が使う。`parts` は `[{part, etag}]`):
 * @property {((key: string, options?: {contentType?: string}) => Promise<string>)|null} createMultipart   upload id を返す
 * @property {((key: string, upload: string, part: number, options: {expires?: number, length: number}) => Promise<string>)|null} presignPart
 *   部分の PUT の URL(大きさちょうどを署名)。Lambda(S3)だけ ── 本文は関数を通らない
 * @property {((key: string, upload: string, part: number, body: Uint8Array) => Promise<string>)|null} uploadPart
 *   部分を置いて etag を返す。Workers(R2 の binding)だけ ── 入口の部分の口(`/_yumemi/blobs/part`)が使う
 * @property {((key: string, upload: string, parts: Array<{part: number, etag: string}>) => Promise<void>)|null} completeMultipart
 * @property {((key: string, upload: string) => Promise<void>)|null} abortMultipart   無い upload も成功(S3)
 */
// runtime の app(spec) が返す入口(どの指し先も同じ関数を呼ぶ。C2 の便で足す)
// fetch(request: Request, t: Target) -> Promise<Response>
// scheduled(event: {cron: string, at: string /* 予定の時刻、ISO */}, t: Target) -> Promise<void>
// deliver(messages: Array<{id: string, body: {id: string}}>, t: Target) -> Promise<{retry: string[]}>

// Target の印。指し先の実装は `target()` で包んで返す(runtime は印で env と Target を見分ける ── 0.15.0 の生成物の
// `shell.mjs` は scheduled の sweep・cron の仕事へ env を渡すので、その呼び方を変えずに受ける)
const mark=Symbol.for('yumemi.target');
// x.env の互換(0.16.0)。指し先が ★ に見せる env(Workers は今の env)。契約の欄ではなく、runtime の内側だけが読む
export const envOf=Symbol.for('yumemi.target.env');
// x.env の写しから元の Target へ戻る印(0.16.0、yumemi-016-c4a)。Lambda の `x.env` は `process.env` の字だけの写しで、runtime が
// それを `targetOf` に渡しても binding の読みに落ちず元の Target を返す(C2 のゲート 2 の P1-4)。列挙されない欄に置く
export const targetFor=Symbol.for('yumemi.target.for');

/** 指し先の実装が組んだ欄に印を付けて返す。`env` は `x.env` に見せる値。 */
export function target(fields,env) {
 return Object.freeze({blobs:null,cache:null,...fields,[mark]:true,[envOf]:env});
}

/** Target か(印で見る)。 */
export const isTarget=value=>Boolean(value)&&value[mark]===true;

/**
 * 契約の口が落ちたときの失敗。DB の外の失敗(`driver.mjs` の `connector:'neon', status:503`)と同じ形にして、入口の
 * 失敗の写し(`http.mjs` の `failure`)を変えない。`code` は `secret_unreadable` ほか。
 */
export class TargetError extends Error {
 constructor(code,options) {
  super(code,options);
  this.name='TargetError';
  this.code=code;
  this.status=503;
  this.connector='target';
 }
}
