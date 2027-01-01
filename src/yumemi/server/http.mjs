// yumemi yumemi/server ── HTTP の入口の検査 1〜10(WGy r3、0.11.1)。
// host → route → origin → browser → admit → resolve → subject → decode → judge → execute の段を持ち、
// 生成の `gen/entry/http.gleam` が段ごとに呼ぶ。名ごとの表は app の生成物 `gen/http_runtime.mjs` が渡す。
//
// spec の欄:
// - `registry` / `attached` / `c`(生成の codec)/ `runtime`(生成の runtime:resolveSession・resolveApiKey・
//   apiKeyHmac・invoke・run・step)/ `entryCredential`(yumemi/entry の credential)
// - `hosts`: 入口の名 -> env の変数名(`WWW_HOST`)。値は `t.vars`(0.16.0 B15b ── env を直に読まない)
// - `args`: Service -> [[欄, 型の語彙]]。語彙は `decodeArg` を見よ
// - `modules`: 列挙の module の名 -> JS の module(構成子の和)
// - `phaseGates`: root を持たず、主体の相で絞る Service -> 通す相の名
// - `accepted`: Service -> Accepted の応答の欄の名(root の Entity)
// - `attached`: 口の名 -> ★ の実装(framework の session の口は機関が持つ)
// - `roles`: attached の口の名 -> 役の名の並び(`read_session` / `switch_subject` / `tail_path` と、種類を持つ
//   `declare:<kind>` / `needs_declared:<kind>`)。app の `src/server.gleam` の `attached_roles` から。framework は口の名を知らない
// - `browserCookie`: browser の署名 cookie(`{cookie,binding,maxAgeDays,declarations:[{kind,claim,maxAgeDays,consent?}]}`)か null。
//   payload の `id` がユニークの印、申告は種類ごとの `claim` の欄(申告の時刻)。`browser` の宣言から。`consent` は
//   `ConsentDeclaration` の同意の名(0.16.0 B9)── session の主体がいるブラウザの要求では、申告をアカウントの同意だけで読む
//   (検査 9 の頭、`consentDeclared`)。session の読み(`read_session`)は同意を持つアカウントの cookie に申告を焼き直す
// - `pageviews`: 入口の名 -> 数える口(`{only,fields,sink}`)。面の門の `pageview` から(0.12)。受け口は `<prefix>/_yumemi/pageviews`
// - `subjectFree`: 入口の主体の集合の検査を外す Service の名(`subject_free` の宣言から。主体を切り替える前に読む口)
// - `idempotencyOff`: 冪等の記録を引かず書かない Service の名(0.16.0 B15b、`intake` の `Idempotent(enabled: False)`)。
//   `Idempotency-Key`(MCP の `_idempotency_key` も)を持つ要求も、鍵の無い要求と同じに走る。無ければ空
// - `origins`: 入口の名 -> env の名(0.16.0 B15b、`intake` の `Origins`)。在る入口の検査 3 は、App の全 host の origin で
//   なく env の値(`t.vars`。`,` か空白で区切った origin の並び、`https://` の無い項は host と読む)の origin だけを通す。
//   socket の口の Origin もその表。値が無い・空なら書きを全部断る(fail closed)
// - `failures`: 失敗の符号と status・制約名と符号(0.16.0 B13、`failures` の宣言)。`{status: 符号 -> status, services: Service ->
//   符号 -> status, constraints: DB の制約名 -> 符号}`。業務の失敗の status は `services`、`status`、★ の `failure_status`、422 の順で
//   引く。DB の失敗(SQLSTATE 23)の `constraint` が `constraints` に在れば、その符号の業務の失敗に写す(★ の `failure` より先)。無ければ null
// - `hooks`: ★ の業務の行(下の `hook(...)` の名)。どれも無くてよい。`consent_bake(s, kinds)` は session の読みが同意から
//   申告を焼き直す前に呼ばれ(★ の `judge` の後)、偽を返せば焼かない(0.16.0 B9 ── 入口・主体ごとの止め)
// - `challenge`: 人の確かめの業者(0.16.0 B8、`challenge` の宣言)。`{field, secret, provider}` で、`field` は本文で token を
//   運ぶ欄、`secret` は siteverify の鍵の秘密の名(`t.secret`)、`provider` は業者を選ぶ env の名(`t.vars`、値は `turnstile` /
//   `recaptcha`)。要件 `Challenged(action)` を持つ Service の要求は、本文から欄を外して(Args・`rawArgs`・log に token を
//   残さない)、冪等の記録の引きの後・Service の前に siteverify へ送る。通らない・`action` が違う・hostname が入口の host に
//   無い(reCAPTCHA は score が 0.5 より下も)は 400 `invalid_argument`(field は `field`)。siteverify の不通・timeout・
//   読めない応え・鍵の誤りの code・秘密が無い・`provider` の値が知らない名は閉じる側の 503 `upstream_unavailable`
//   (connector `challenge`)と log の 1 行(値・token は出さない)。業者の試験用の鍵は秘密と vars `YUMEMI_CHALLENGE_TEST` で
//   見分ける ── 秘密が業者の公開の試験用の秘密で、かつ指し先に `YUMEMI_CHALLENGE_TEST=1` があるときだけ、hostname を見ず、
//   応えに `action` が無くても通し、reCAPTCHA の score も見ない(通したら log `challenge.test_key` の 1 行)。印が無いのに
//   試験用の秘密なら siteverify へ送らず 503(reason `key`)。試験用の秘密と印は本番に置かない。宣言が無ければ null
// - `quotas`: 回数の天井(0.16.0 B6、`quotas` の宣言)。`[{name, services, party, browser, zone}]`。`services` の要求を、
//   session の party があれば party の鍵(`p:<party>`)と上限 `party`、無ければ browser の印の鍵(`b:<id>`)と上限 `browser`
//   で、時刻帯 `zone` の暦日の窓で数える(`framework/counter_take`、名は `quota:<name>`)。数えた後の数が上限を超えたら 429
//   `quota_exceeded`(本文に `quota` と `reason`)。上限 0 と、party も印も無い要求は数えずに 429。`reason` は使い切った
//   (上限 0 も)なら `exhausted`、party も印も無ければ `unidentified`。数えは冪等の記録の引きと人の確かめの後・Service の前の
//   1 文(読みの Service も。Service の transaction の外)。Service が 5xx で終わった要求は数えを 1 戻し、業務の失敗(4xx)は
//   戻さない。無ければ null
//
// 数える口の Service(`pageviews` の `sink.service`、0.16.0 B13)は route の表(`routesFor`)から引かない ── 受け口だけが呼ぶ。
// route の宣言がその Service を名指すのは生成器が止める(第 66 条)
//
// 冪等キー(0.13):書きの Service(effect が write、`runtime.invoke` で走るもの)への要求が `Idempotency-Key` を
// 持てば、(party, key) で `framework.idempotency` を引く。同じ本文(`request_hash`)の記録があれば記録した応答を
// そのまま返し、違う本文なら 409 `idempotency_conflict`。無ければ Service を走らせ、runtime が書きの transaction の
// 先頭に記録を入れる。並んで来た 2 本目は一意の制約で transaction ごと落ちるので、落ちた後に引き直して 1 本目の
// 応答を返す。キーの無い要求・読みの Service・attached の口・port は今までどおり。
// `request_hash` は env の鍵(`IDEMPOTENCY_HASH_KEY`)の HMAC-SHA256 に版の印 `h1:` を付けたもの(0.13.2)。鍵が
// 無ければキーを持つ書きを 503 で断る(鍵の無い hash に戻らない)。比べは前の鍵(`_PREVIOUS`)と 0.13.1 までの印の無い
// SHA-256 の行にも当てる(残すのは今の鍵の HMAC だけ)。
//
// 合図(0.14):`live`(生成の registry の表、Service -> [Entity, root の行の id の列])に在る読みの Service が通れば、
// 応答に札の header `x-yumemi-live` を付ける(表の読みは面の Page で `Live` に置かれた Block の読みだけ、0.14.1。
// 表に無い読みは header ごと無い)。書きの Service が commit したら、応答の後に(`t.after`、Workers は `waitUntil`)
// 宛先へ合図する(`t.signal`、Workers は DO `YumemiLive`)。入口の prefix + `/_yumemi/live` の GET は socket の口で、札の署名・期限・
// session の party(party の無い札は browser の印)・`Origin` を見てから、札の期限と party を載せて DO へ渡す(外れは
// 403、理由を log に 1 行)。DO は期限の来た socket を閉じる。札・合図は `live.mjs`。Lambda は API Gateway の WebSocket と
// 表 `framework.live_socket`(`live_socket.mjs`、0.16.0)で、確かめはこの口のまま。
//
// MCP の口(0.15.0、y-mcp-a):`credential: SessionMcp` の入口の prefix + `/_yumemi/mcp` は MCP(Streamable HTTP の
// 最小の形 ── 状態なし、POST 1 つに JSON-RPC 1 つ、応答は JSON、GET は 405)の口で、検査 2 の頭で拾う(`mcp.mjs`)。
// 検査は「媒体の段」(1〜6)と「意味の段」(7〜10)に割ってある。口が自分で持つのは 2(tool の名で `routesFor` から引く)・
// 3(飛ばす ── cookie を読まないので CSRF は無い)・5・6(OAuth の Bearer を `framework.grant` の 1 文で引く)だけで、
// 7・8・9・10 は HTTP と同じ `subject` / `decode` / `judge` / `execute` を呼ぶ。応答の写しだけが JSON-RPC になる。
// 媒体(`s.medium`:session・api_key・mcp)と入口・client は audit の列へ(runtime の finish)。
//
// 指し先(0.16.0、yumemi-016-c1):秘密・応答の後の仕事・流量・合図は `s.target`(`target.mjs` の `Target`、`targetIn(s)` で読む)だけを読む。
// 入力に `target` が無ければ(0.15.0 の呼び方・test)env と execution から Workers の Target を組む(`targetOf`)。
// 秘密でない env の字(入口の host・`COOKIE_DOMAIN`・`ISOLATE_MARKER`・MCP の認可サーバー・`Origins` の env)も `t.vars` で
// 読む(0.16.0 B15b)── Target だけを渡し env を渡さない指し先でも入口が引ける。
import * as framework_entry from '../entry.mjs';
import { Credential$isApiKey, Credential$ApiKey$per_minute, Subjects$isAnySubject, Subjects$isSubjects, Subjects$Subjects$0 } from '../entry.mjs';
import { Requirement$isDeclared, Requirement$Declared$kind, Requirement$isChallenged, Requirement$Challenged$action, Requirement$isConsented, Requirement$Consented$kind, Requirement$isConsentedFor, Requirement$ConsentedFor$kind, Requirement$ConsentedFor$subject } from '../require.mjs';
import { arrayOf, construct, field0, listOf } from './codec.mjs';
import * as mcp from './mcp.mjs';
import * as color from '../front/color.mjs';
import * as live from './live.mjs';
import { targetOf } from './target/env.mjs';
import { takeCount, giveCount, dayStart } from './counter.mjs';
import { mediaPath, partPath, storeOf, guarded, portBlobs, claimBlobs, declareSweep, validKey, verifyPart } from './blobs.mjs';
import { cacheOf, transformOf, edgeTag, edgePaths, edgeVersion, edgeId } from './edge.mjs';
import { Outcome$isFail, Outcome$Fail$0, Outcome$isAccepted, Outcome$Done$0 } from '../step.mjs';
import { Option$Some, Option$None } from '../../../gleam_stdlib/gleam/option.mjs';
import { Result$Ok, Result$Error, Result$isError, Result$Error$0 } from '../../gleam.mjs';

// request_hash の鍵の env の名。app は宣言しない(`IDEMPOTENCY_RETENTION_HOURS` と同じ)
const idempotencyHashKey='IDEMPOTENCY_HASH_KEY';
const idempotencyHashKeyPrevious='IDEMPOTENCY_HASH_KEY_PREVIOUS';
// 鍵の最短の長さ(字)。短い鍵は総当たりで割れるので、無いのと同じに断る。browser の鍵も同じ長さ(0.16.0 B15b)
const idempotencyHashKeyMin=32;
const browserKeyMin=32;
// 鍵の値 -> 取り込んだ鍵(の Promise)。isolate の中で使い回す。差し替えの間は今と前の 2 つで、増えすぎたら捨てる
const idempotencyHashKeys=new Map();

// 要求の指し先。入口(`host`)を通らず段を直に呼ぶ道(★ の port・test)でも、初めて読んだときに組んで置く
const targetIn=s=>s.target??=targetOf(s.env,s.execution,{rateLimiter:s.rateLimiter});
// 秘密でない env の字(`t.vars`)。`ISOLATE_MARKER` は test の印で、無ければ付けない
const varsOf=(s,name)=>targetIn(s).vars(name);
const isolateMarked=s=>varsOf(s,'ISOLATE_MARKER')==='1';

// OwnHost 時の AUTH_HOST と COOKIE_DOMAIN の親子関係検査。
// IP リテラル・空文字・先頭/末尾ドット・ポート/パス/空白・無関係ドメイン・接尾辞偽装を拒否する。
export function validOwnHostCookieDomain(authHost, cookieDomain) {
 if(typeof authHost!=='string'||typeof cookieDomain!=='string') return false;
 const host=authHost.trim().toLowerCase();
 const domain=cookieDomain.trim().toLowerCase();
 if(!host||!domain) return false;
 if(/[:/\s]/.test(host)||/[:/\s]/.test(domain)) return false;
 if(host.startsWith('.')||host.endsWith('.')||domain.startsWith('.')||domain.endsWith('.')) return false;
 if(/^\d+(?:\.\d+){3}$/.test(host)||/^\d+(?:\.\d+){3}$/.test(domain)) return false;
 return host===domain||host.endsWith('.'+domain);
}

export function http(spec) {
 const { c, registry, attached } = spec;
 const hook=(name)=>spec.hooks?.[name];
 const encoder=new TextEncoder();
 const cookieSeconds=(spec.sessionDays??30)*86400;
 const cookieDomainEnv=spec.cookieDomainEnv===undefined?'COOKIE_DOMAIN':spec.cookieDomainEnv;
 const bc=spec.browserCookie??null;
 const browserSeconds=(bc?.maxAgeDays??0)*86400;
 const roleOf=(name,role)=>(spec.roles?.[name]??[]).includes(role);
 // `declare:<kind>` / `needs_declared:<kind>` の種類の並び
 const roleKinds=(name,role)=>(spec.roles?.[name]??[]).filter(x=>x.startsWith(role+':')).map(x=>x.slice(role.length+1));
 const maxBlobBytes=20*1024*1024;
 // 媒体の置き場と認可(0.16.0 B11a、`server.blobs`)。宣言の無い app は null で、媒体の読みの口も付いた印も掃除も無い
 const blobs=spec.blobs??null;
 if(blobs) declareSweep(blobs,spec.runtime.run);
 function domainAttr(envOrTarget) {
  if(cookieDomainEnv===null) return '';
  const domain=targetOf(envOrTarget).vars(cookieDomainEnv);
  return typeof domain==='string'&&domain?` Domain=${domain};`:'';
 }
 // `env` は env か Target(★ は env を渡す)。`COOKIE_DOMAIN` は `t.vars`、未設定・空文字・HostOnly(null)時は Domain 属性を省略
 function sessionCookie(id,env,clear=false) {
  return `session=${id}; Path=/;${domainAttr(env)} HttpOnly; Secure; SameSite=Lax; Max-Age=${clear?0:cookieSeconds}`;
 }
 function cookies(header) {
  return Object.fromEntries((header??'').split(';').map(s=>s.trim()).filter(Boolean).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)];}));
 }
 const base64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const bytes=raw=>Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0));
 // browser の鍵(`t.secret`)。無い・32 字より短いなら投げる(署名は 503、確かめは印なし)。`env` は env か Target(★ は env を渡す)
 async function browserKey(env) {
  const value=await targetOf(env).secret(bc.binding);
  if(value===null) throw Object.assign(new Error('browser key is missing'),{browserKey:'absent'});
  if(value.length<browserKeyMin) throw Object.assign(new Error('browser key is too short'),{browserKey:'short'});
  return crypto.subtle.importKey('raw',encoder.encode(value),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 }
 // payload は `{id, <申告の claim>: 時刻, ..}`。`claims` は申告の claim の名 -> 時刻(印だけなら空)
 async function signBrowser(env,id,claims={}) {
  if(!bc) throw new Error('there is no browser declaration');
  const payload=base64(encoder.encode(JSON.stringify({id,...claims})));
  let key;
  // 鍵が無い・短いので署名できない(応答は 503)。理由と binding の名を 1 行(値は出さない、0.16.0 B13 ── B15b のゲート 2 P1-1)
  try { key=await browserKey(env); }
  catch(error) {
   if(error?.browserKey) try { console.error(JSON.stringify({yumemi:'browser.key_missing',binding:bc.binding,reason:error.browserKey})); } catch {}
   throw error;
  }
  return payload+'.'+base64(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(payload))));
 }
 // 署名が合い印(`id`)の形が正しければ `{id, claims, declared}`。`declared` は申告の種類 -> true で、申告の時刻が
 // その種類の `maxAgeDays` より古い・未来の申告は「申告なし」と読む(cookie が有効でも)。印は cookie の Max-Age が持つ
 async function verifyBrowser(env,raw,at) {
  if(!raw||!bc) return null;
  try {
   const [payload,signature,extra]=raw.split('.');
   if(extra!==undefined||!signature||!await crypto.subtle.verify('HMAC',await browserKey(env),bytes(signature),encoder.encode(payload))) return null;
   const value=JSON.parse(new TextDecoder().decode(bytes(payload)));
   if(!value||typeof value!=='object'||!/^[0-9a-f]{32}$/.test(value.id)) return null;
   const now=Date.parse(at),claims={},declared={};
   for(const d of bc.declarations??[]) {
    const time=typeof value[d.claim]==='string'?Date.parse(value[d.claim]):NaN;
    if(!Number.isFinite(time)||time>now) continue;
    claims[d.claim]=value[d.claim];
    if(now-time<=d.maxAgeDays*86400*1000) declared[d.kind]=true;
   }
   return {id:value.id,claims,declared};
  } catch { return null; }
 }
 const newBrowserId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
 function browserSetCookie(s,signed) {
  return `${bc.cookie}=${signed}; Path=/;${domainAttr(targetIn(s))} HttpOnly; Secure; SameSite=Lax; Max-Age=${browserSeconds}`;
 }
 const declaredOf=s=>s.browser?.declared??{};
 const credentialOf=entry=>entry?(spec.entryCredential??framework_entry.credential)(entry):null;
 // MCP の口があるか(`credential: SessionMcp`、0.15.0)。HTTP の側は Session の入口と同じ
 const isMcpEntry=entry=>Boolean(entry)&&(spec.entryMcp??framework_entry.mcp)(entry);
 function isApiKeyEntry(entry) {
  const value=credentialOf(entry);
  return value!==null&&c.tag(value)==='api_key';
 }
 function apiKeyLimit(entry) {
  const value=credentialOf(entry);
  return Number(Credential$isApiKey(value)?Credential$ApiKey$per_minute(value):(value?.per_minute??0));
 }
 // `detail` は本文に足す欄(`declaration_missing` の `declaration`、`consent_missing` の `consent`)
 const fail=(message,status,field,detail)=>{throw Object.assign(new Error(message),{status,field,detail});};
 const invalid=field=>fail('invalid_argument',400,field);
 async function applyApiRateLimit(s) {
  const limit=apiKeyLimit(s.entry);
  if(!Number.isFinite(limit)||limit<=0) return;
  let allowed;
  try { allowed=await targetIn(s).limit('api_key',s.apiKeyDigest,limit); }
  catch(error) { throw Object.assign(new Error('upstream_unavailable',{cause:error}),{status:503,connector:'rate_limit'}); }
  if(!allowed) fail('rate_limited',429);
 }

 // ── Args の decode(型の語彙)───────────────────────────────────────────
 // `['scalar', name]` 値型、`['int', name]` 整数の値型(query の数字の綴りも受ける)、`['bool']`、`['integer']`、
 // `['date' | 'datetime' | 'time']`、`['blob']`、`['cursor']`、`['enum', module, [値…]]`、`['option', 型]`、
 // `['list', 型]`、`['text']`(素の String)、`['key']`(Entity の鍵)、`['hook', 名]`(★ の decoder)、
 // `['record', module, 構成子の名, [[欄, 型]…]]`(0.16.0 B15a。JSON の object を受け、欄を型の順に読んで構成子へ渡す。
 // 欄の型は同じ語彙 ── `Option`・`List`・値型・入れ子の record。読めない欄は `field` に `欄.欄` の道を入れた invalid_argument)
 // `emptyIsNone`(0.16.0 B15a、`intake` の `EmptyIsNone`)に名の在る Service は、`Option(_)` に来た空の字 `''` を None と読む
 // (欄の中の record の `Option` も)。無い Service の `''` は今までどおり Some('')
 function integerRaw(raw,field) {
  const value=typeof raw==='number'?raw:typeof raw==='string'&&/^-?(?:0|[1-9][0-9]*)$/.test(raw)?Number(raw):NaN;
  if(!Number.isSafeInteger(value)) invalid(field);
  return value;
 }
 // GET の query から来た欄(0.11.2 H2)は綴りが文字列 ── `bool` は `true` / `false`、`float` は数の綴りを読む。
 // body(POST / PUT / DELETE の JSON)から来た欄は今までどおり JSON の型で読む。
 function hasRecord(type) {
  return type[0]==='record'||((type[0]==='option'||type[0]==='list')&&hasRecord(type[1]));
 }
 function queryRaw(type,raw) {
  if(typeof raw!=='string') return raw;
  const head=type[0]==='option'?type[1][0]:type[0];
  // record(と record を持つ List)は JSON の本文を 1 つの欄に持つ。読めない綴りはそのまま(decode が invalid_argument にする)
  if(head==='record'||(head==='list'&&hasRecord(type[0]==='option'?type[1][1]:type[1]))) {
   try { return JSON.parse(raw); } catch { return raw; }
  }
  if(head==='bool') return raw==='true'?true:raw==='false'?false:raw;
  if(head==='float'&&/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][-+]?[0-9]+)?$/.test(raw)) return Number(raw);
  return raw;
 }
 function decodeArg(type,raw,field,s,empty=false) {
  const [head,a,b,d]=type;
  switch(head) {
   case 'option': return raw===undefined||raw===null||(empty&&raw==='')?Option$None():Option$Some(decodeArg(a,raw,field,s,empty));
   case 'list': if(!Array.isArray(raw)) invalid(field); return listOf(raw.map(item=>decodeArg(a,item,field,s,empty)));
   case 'record': {
    if(raw===null||typeof raw!=='object'||Array.isArray(raw)) invalid(field);
    const make=construct(spec.modules[a],b);
    if(!make) invalid(field);
    return make(...d.map(([key,item])=>{
     try { return decodeArg(item,raw[key],field+'.'+key,s,empty); }
     // 値型の parse(`c.parse`)は値型の名を `field` に入れて投げるので、欄の道で上書きしてから印を立てる
     catch(error) { if(error.message==='invalid_argument'&&!error.nested) { error.field=field+'.'+key; error.nested=true; } throw error; }
    }));
   }
   case 'scalar': if(typeof raw!=='string') invalid(field); return c.parse(a,raw);
   case 'int': return c.checked(c.scalar[a].parse(integerRaw(raw,field)),field);
   case 'integer': return integerRaw(raw,field);
   case 'float': if(typeof raw!=='number') invalid(field); return raw;
   case 'bool': if(typeof raw!=='boolean') invalid(field); return raw;
   case 'text': if(typeof raw!=='string') invalid(field); return raw;
   case 'date': if(typeof raw!=='string') invalid(field); return c.checked(c.time.date(raw),field);
   case 'datetime': if(typeof raw!=='string') invalid(field); return c.checked(c.time.datetime(raw),field);
   case 'time': if(typeof raw!=='string') invalid(field); return c.checked(c.time.time(raw),field);
   case 'blob': {
    if(typeof raw!=='string') invalid(field);
    const value=c.checked(c.blob.parse(raw),field);
    // 付いた印を立てる key(B11a)。宣言の無い app は集めない
    if(blobs&&s) (s.blobKeys??=[]).push(raw);
    return value;
   }
   case 'cursor': if(typeof raw!=='string') invalid(field); return c.checked(c.page.cursor(raw),field);
   case 'key': if(typeof raw!=='string'||!raw) invalid(field); return c.er.key(raw);
   case 'color': if(typeof raw!=='string') invalid(field); return c.checked(color.parse(raw),field);
   case 'enum': {
    if(typeof raw!=='string'||!b.includes(raw)) invalid(field);
    const name=raw.split('_').map(x=>x.slice(0,1).toUpperCase()+x.slice(1)).join('');
    const make=construct(spec.modules[a],name);
    if(!make) invalid(field);
    return make();
   }
   case 'hook': {
    const decode=hook(a);
    if(!decode) throw new Error('arg decoder hook is missing: '+a);
    return decode(raw,{c,s,fail,invalid,decodeArg:(t,r)=>decodeArg(t,r,field,s,empty)});
   }
  }
  throw new Error('invalid arg type: '+head);
 }
 function decodeArgs(record,raw,s) {
  // 表に無い record(test の fixture が registry に足す口)は欄の名の値型で読む
  const types=spec.args[record.name]??record.args??(record.fields??[]).map(key=>[key,c.scalar[key]?['scalar',key]:['text']]);
  const before=hook('args_before');
  if(before) before(record.name,raw,{c,s,fail,invalid});
  const empty=(spec.emptyIsNone??[]).includes(record.name);
  return types.map(([key,type])=>{
   try { return decodeArg(type,s.queryKeys?.has(key)?queryRaw(type,raw[key]):raw[key],key,s,empty); }
   catch(error) { if(error.message==='invalid_argument'&&!error.nested) error.field=key; throw error; }
  });
 }

 // ── 応答 ──────────────────────────────────────────────────────────────
 function response(s,body,status=200) {
  const headers=new Headers({'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-control-path':s.trace.join(',')});
  if(status===401) headers.set('www-authenticate','Bearer');
  for(const cookie of s.setCookies) headers.append('set-cookie',cookie);
  if(isolateMarked(s)) headers.set('x-isolate-marker',String(s.invocation??1));
  if(s.liveToken&&status===200) headers.set(live.header,s.liveToken);
  return new Response(JSON.stringify(body??null),{status,headers});
 }
 function emptyResponse(s,status=202) {
  const headers=new Headers({'cache-control':'no-store','x-control-path':s.trace.join(',')});
  for(const cookie of s.setCookies) headers.append('set-cookie',cookie);
  if(isolateMarked(s)) headers.set('x-isolate-marker',String(s.invocation??1));
  return new Response(null,{status,headers});
 }
 function apiEncode(name,value) {
  const encoded=c.encode(value);
  return hook('api_encode')?.(name,encoded)??encoded;
 }
 // 表の引き(`failures`、0.16.0 B13)。符号は宣言の名なので、Object の継ぎの名(`constructor` など)を引かない
 const own=(table,key)=>table&&typeof key==='string'&&Object.hasOwn(table,key)?table[key]:undefined;
 function failureStatus(service,code) {
  return own(own(spec.failures?.services,service),code)??own(spec.failures?.status,code)??hook('failure_status')?.(service,code)??422;
 }
 const allowed=['not_found','forbidden','unauthorized','rate_limited','quota_exceeded','suspended','declaration_missing','consent_missing','invalid_argument','conflict'];
 function failure(s,error) {
  // 数える口の受け口は、どの段で落ちても本体無しの 202(送り手に理由を返さない)。想定外の失敗だけ log へ
  if(s.pageview) { pageviewLog(s,error); return emptyResponse(s,202); }
  // socket の口は、門の段(session・入口)の拒否も 403 と log の 1 行。DB に届かないなどの 5xx は下の道
  if(s.live&&error?.status!==undefined&&error.status<500) return liveRefused(s,error.message);
  if(error.connector) return response(s,{code:'upstream_unavailable',connector:error.connector},503);
  // DB の制約の違反(SQLSTATE 23)を宣言した符号の業務の失敗に写す(0.16.0 B13、`Constraint`)。★ の `failure` より先
  const mapped=typeof error?.code==='string'&&error.code.startsWith('23')?own(spec.failures?.constraints,error.constraint):undefined;
  if(mapped) return response(s,{code:mapped},failureStatus(s.record?.name,mapped));
  const custom=hook('failure')?.(s,error,{response});
  if(custom) return custom;
  // 業務の失敗(logic の Fail と同じ綴り、status 422 か 400)はその名で、それ以外の内部の失敗は unavailable
  // PostgreSQL の RAISE(P0001)の文言も業務の失敗の名
  const business=typeof error.message==='string'&&/^[a-z][a-z0-9_]*$/.test(error.message)&&(error.status===422||error.status===400||error.code==='P0001');
  const name=allowed.includes(error.message)||business?error.message:'unavailable';
  const detail=name==='declaration_missing'||name==='consent_missing'||name==='quota_exceeded'?(error.detail??{}):{};
  // RAISE(P0001)の業務の失敗も `failures` の表を引く(0.16.0 B8 ── B2b のゲート 2 P1-1)。先に付いた `status` が先
  const status=error.status??(name==='unavailable'?503:error.code==='P0001'?failureStatus(s.record?.name,name):422);
  if(name==='unavailable'&&status>=500) unavailableLog(s,error);
  return response(s,{code:name,...(name==='invalid_argument'?{field:error.field??'body'}:{}),...detail},status);
 }
 // 0.13.1(穴 6):内部の失敗を unavailable に畳む前に 1 行出す。SQLSTATE と、PostgreSQL が添える制約・表・列の名
 // (一意の制約の違反 23505 なら制約の名)。値を含む `detail` は出さない。応答は今までどおり 503 unavailable。
 // `message` は文言に値を含まない SQLSTATE の類(接続・制約・transaction・SQL・資源・上限・中断)のときだけ。22(データの
 // 例外)は入力の値を(`invalid input syntax for type uuid: "…"`)、JS の例外は入力の切れ端を(JSON.parse など)文言に
 // 含むことがあるので出さない(review P1-3)。codec の `unnamed_type`(0.16.0 R0)も出す ── 文言は class の名と
 // 欄の名だけで値を含まない(R0 のゲート 2 の P1-2)
 const quietSqlstate=/^(08|23|25|40|42|53|54|57)[0-9A-Z]{3}$/;
 const quietCodes=new Set(['unnamed_type']);
 function unavailableLog(s,error) {
  try {
   const code=typeof error?.code==='string'?error.code:null;
   console.error(JSON.stringify({yumemi:'request.unavailable',service:s.record?.name??null,code:error?.code??null,
    constraint:error?.constraint??null,table:error?.table??null,column:error?.column??null,name:error?.name??null,
    message:code&&(quietSqlstate.test(code)||quietCodes.has(code))?String(error?.message??'').slice(0,500):null}));
  } catch {}
 }
 function failed(s,outcome) {
  const code=c.tag(Outcome$Fail$0(outcome));
  const encoded=apiEncode(s.record.name,Outcome$Fail$0(outcome));
  return response(s,{...(typeof encoded==='object'&&encoded?encoded:{}),code},failureStatus(s.record.name,code));
 }
 function outcomeResponse(s,outcome) {
  const custom=hook('respond')?.(s,outcome,{response,emptyResponse,c});
  if(custom) return custom;
  if(Outcome$isFail(outcome)) return failed(s,outcome);
  if(Outcome$isAccepted(outcome)) return response(s,{[spec.accepted[s.record.name]??'id']:c.text(s.args.id)},202);
  return response(s,apiEncode(s.record.name,Outcome$Done$0(outcome)));
 }

 const check=(stage,number,fn)=>async s=>{
  s.trace.push(stage+':'+number);
  try { await fn(s);return s.earlyResponse?Result$Error(s.earlyResponse):Result$Ok(s); } catch(error) {return Result$Error(failure(s,error));}
 };
 async function host(input,entries) {
  const s={...input,entries:arrayOf(entries),trace:[],setCookies:[],at:input.at??new Date().toISOString(),seed:crypto.randomUUID()};
  return check('entry',1,s=>{
   s.url=new URL(s.request.url);
   // 生成の `hosts` は入口の名 -> env の `<NAME>_HOST`(0.12.2)。Host の variant の名で引くと、variant が入口の名と
   // 違う app(`ApiHost` と入口 `api`)では env に届かず全要求が 404 だった。Host の variant を 1 つも持たない入口は、
   // 今までどおりどの host にも出ず、Origin にも入らない
   const hostFor=entry=>{
    const variable=arrayOf(entry.hosts).length?spec.hosts[entry.name]:undefined;
    return variable?varsOf(s,variable):undefined;
   };
   s.hosts=s.entries.map(hostFor).filter(Boolean);
   s.entry=s.entries.find(e=>hostFor(e)===s.url.host);
   if(!s.entry) fail('not_found',404);
   s.cookies=cookies(s.request.headers.get('cookie'));
  })(s);
 }
 // 検査 2 の候補(0.15.0 で切り出した)。System の Service を除き、入口の媒体(API key か否か)を合わせ、
 // `services: ReadOnly` なら書きを除いて、path の具体の深い順に並べる。HTTP の照合と MCP の `tools/list`・
 // `tools/call` がこの 1 本を呼ぶ ── HTTP で 404 の Service は MCP でも無い tool、HTTP にある Service は必ず tool
 const targets=new Map([...registry,...attached].map(r=>[r.name,r]));
 const depth=r=>r.path.split('/').filter(x=>x&&!x.startsWith(':')).length;
 // 数える口の Service(0.16.0 B13)。受け口(`pageviewService`)だけが呼び、HTTP の照合と MCP の tool に出さない(別名の行も)
 const countedOnly=new Set(Object.values(spec.pageviews??{}).filter(p=>p?.sink?.type==='service').map(p=>p.sink.service));
 function routesFor(entry) {
  const apiEntry=isApiKeyEntry(entry);
  const readOnly=c.tag(entry.services)==='read_only';
  // path の無い行(`Internal` の Service)は口を持たない ── 外さないと `depth` が投げて入口の全要求が 503 になる
  return [...registry.filter(r=>!r.module||!arrayOf(r.module.service.allow).some(x=>c.tag(x.who)==='system')).filter(r=>!countedOnly.has(r.target??r.name)),...attached]
   .filter(r=>typeof r.path==='string')
   .filter(r=>apiEntry===(r.credential==='api_key'))
   .filter(r=>!readOnly||(r.module?c.tag(r.module.effect)==='read':r.method==='GET'))
   .sort((a,b)=>depth(b)-depth(a));
 }
 // 別名の route(`target` を持つ)は元の Service の record に route の欄を重ねる
 const routeRecord=r=>{
  if(!r.target) return r;
  const target=targets.get(r.target);
  return {...target,...r,name:target.name,routeName:r.name};
 };
 const route=check('entry',2,async s=>{
  // 数える口の受け口(0.12):入口の prefix + `/_yumemi/pageviews` の POST。面の門が `pageview` を宣言した入口だけ
  const counted=spec.pageviews?.[s.entry.name];
  if(counted&&s.request.method==='POST'&&s.url.pathname===s.entry.prefix+'/_yumemi/pageviews') {
   s.pageview=counted;
   s.record={name:'_yumemi_pageviews',method:'POST',path:s.url.pathname,who:'anyone'};
   s.pathArgs={};
   return;
  }
  // socket の口(0.14):入口の prefix + `/_yumemi/live` の GET。API key の入口には無い(札は session の party に結ぶ)。
  // Lambda の `$connect`(0.16.0、yumemi-016-c7)は event に path が無いので、その起動の要求は path に依らず socket の口で、
  // 他の Service には届けない
  const connecting=targetIn(s).signal?.connecting===true;
  if(s.request.method==='GET'&&(connecting||s.url.pathname===s.entry.prefix+'/_yumemi/live')&&!isApiKeyEntry(s.entry)) {
   s.live=true;
   s.record={name:'_yumemi_live',method:'GET',path:s.url.pathname,who:'anyone'};
   s.pathArgs={};
   return;
  }
  if(connecting) fail('not_found',404);
  // 媒体の読みの口(0.16.0 B11a):入口の prefix + `/_yumemi/media/<kind>/<id>/<key>` の GET と HEAD。`server.blobs` を宣言した
  // app だけ。key は残り全部(`/` を含む)。区間を戻せない path は 404(存在を漏らさない)。`s.record` は `kind` の読みの
  // Service の record(この入口に口の在る ── 直に呼べる Service だけ)で、`<id>` は Args の 1 つ目の欄の path の穴。検査 7〜9 と
  // 天井は Service を直に呼ぶときと同じに当たる(入口・相・申告・同意・★ の `judge`、B11a r2 ── ゲート 2 の P0-1)
  if(blobs&&['GET','HEAD'].includes(s.request.method)&&s.url.pathname.startsWith(s.entry.prefix+mediaPath)) {
   const match=/^([^/]+)\/([^/]+)\/(.+)$/.exec(s.url.pathname.slice((s.entry.prefix+mediaPath).length));
   let parts=null;
   try { parts=match&&match.slice(1).map(decodeURIComponent); } catch {}
   if(!parts) fail('not_found',404);
   const access=blobs.access.find(a=>a.kind===parts[0]);
   const record=access&&routesFor(s.entry).find(r=>r.name===access.service&&r.module&&!r.target);
   const types=record&&(spec.args[record.name]??record.args??[]);
   if(!record||c.tag(record.module.effect)!=='read'||!types.length||!validKey(parts[2])||hook('route_skip')?.(record,s)) fail('not_found',404);
   // variant(B11c、`server.edge` を宣言した app だけ):`?v=<name>` は `media` の variant の名。知らない名は 404。宣言の無い app は
   // 今までどおり query を読まない
   const edge=blobs.edge??null;
   let variant=null;
   if(edge&&s.url.searchParams.has('v')) {
    const name=s.url.searchParams.get('v');
    if(!Object.hasOwn(edge.variants,name)) fail('not_found',404);
    variant={name,...edge.variants[name]};
   }
   // id は列の型の正規の綴り(縁の key・tag・purge を ★ の purge と同じ字に、B11c r2 ── ゲート 2 の P0-1)。`canonical` は要求の
   // path の kind と id の区間がその綴りの符号そのものか(前の CloudFront は届いた path のままで持つので、Lambda はそのときだけ置く)
   const id=edgeId(blobs.access,parts[0],parts[1]);
   s.media={access,key:parts[2],kind:parts[0],id,variant,canonical:match[1]===encodeURIComponent(parts[0])&&match[2]===encodeURIComponent(id)};
   s.record=record;
   s.pathArgs={[types[0][0]]:match[2]};
   // 縁のキャッシュ(B11c):関数の中の縁(Workers の Cache API)に在れば、session・DB・置き場を通さずに返す。縁に在るのは
   // session も印も無い閲覧者が読めた媒体だけ(`mediaRead`)なので、誰に返しても読める物の外は出ない。Range は引かない
   if(edge?.cache&&!s.request.headers.has('range')) s.earlyResponse=await edgeHit(s);
   return;
  }
  // 部分の上げの口(0.16.0 B11b):入口の prefix + `/_yumemi/blobs/part?t=<札>` の PUT。`server.blobs` を宣言した app だけ。
  // 札(`x.blobs.upload` が作る)が key・upload・部分の番号・大きさ・期限を持つので、Service の record は無い(検査 8・9 は飛ばす)。
  // 置き場が部分を受けない(Lambda の S3 ── 部分は presign の URL へ直に上げる)なら 404
  if(blobs&&s.request.method==='PUT'&&s.url.pathname===s.entry.prefix+partPath) {
   s.blobPart=true;
   s.record={name:'_yumemi_blob_part',method:'PUT',path:s.url.pathname,who:'anyone'};
   s.pathArgs={};
   return;
  }
  // MCP の口(0.15.0)。口の中で媒体の段(5・6)を持ち、tool の呼び出しは検査 7〜10 の同じ関数を通す
  if(isMcpEntry(s.entry)&&(s.url.pathname===s.entry.prefix+mcp.path||s.url.pathname===s.entry.prefix+mcp.path+'/metadata')) {
   s.earlyResponse=await mcpEndpoint(s);
   return;
  }
  for(const r of routesFor(s.entry)) {
   const tail=roleOf(r.name,'tail_path');
   if(tail ? !['GET','HEAD'].includes(s.request.method) : r.method!==s.request.method) continue;
   const names=[];
   // `tail_path` の口は最後の穴が `/` を含む残り全部を取る(`/media/:key` -> `^/media/(.+)$`)
   const pattern='^'+r.path.replace(/:([a-z_]+)/g,(m,name,at,path)=>{names.push(name);return tail&&at+m.length===path.length?'(.+)':'([^/]+)';})+'$';
   const match=s.url.pathname.match(new RegExp(pattern));
   if(match) {
    if(hook('route_skip')?.(r,s)) continue;
    s.record=routeRecord(r);
    s.pathArgs=Object.fromEntries(names.map((n,i)=>[n,match[i+1]]));return;
   }
  }
  fail('not_found',404);
 });
 // 入口が `Origins` で宣言した origin の並び(0.16.0 B15b)。宣言の無い入口は null。env の値が無い・空なら空の並び(全部断る)
 // 比べは scheme と host の小文字・既定の port(`:443`・`:80`)を除いた origin で揃える(0.16.0 B13 ── B15b のゲート 2 P1-3)
 function entryOrigins(s) {
  const variable=s.entry?spec.origins?.[s.entry.name]:undefined;
  if(!variable) return null;
  return (varsOf(s,variable)??'').split(/[\s,]+/).filter(Boolean).map(item=>originOf(/^https?:\/\//i.test(item)?item:'https://'+item)).filter(Boolean);
 }
 // URL として読める origin の正規の形(`URL.origin`)。読めない・`null` の Origin は null
 function originOf(value) {
  if(typeof value!=='string'||!value) return null;
  try { const url=new URL(value); return /^https?:$/.test(url.protocol)?url.origin:null; } catch { return null; }
 }
 // 宣言した origin の並びに要求の Origin が在るか。`log` なら外れたとき要求の origin と入口の名を 1 行(秘密の値は無い。
 // socket の口は `liveRefused` が理由 `origin` と要求の origin の 1 行を出すので出さない)
 function declaredOriginPasses(s,allowed,log) {
  const raw=s.request.headers.get('origin');
  const found=originOf(raw);
  if(found&&allowed.includes(found)) return true;
  if(log) try { console.error(JSON.stringify({yumemi:'origin.refused',entry:s.entry?.name??null,origin:originLogged(s)})); } catch {}
  return false;
 }
 // log に載せる要求の Origin(200 字まで、無ければ null)
 function originLogged(s) {
  const raw=s.request.headers.get('origin');
  return raw===null?null:String(raw).slice(0,200);
 }
 const origin=check('entry',3,s=>{
  if(isApiKeyEntry(s.entry)) return;
  const expected=hook('origin')?.(s);
  if(['POST','PUT','DELETE'].includes(s.request.method)) {
   if(expected) {
    if(s.request.headers.get('origin')!==expected) fail('forbidden',403);
   } else {
    const declared=entryOrigins(s);
    if(declared?!declaredOriginPasses(s,declared,true):!s.hosts.map(h=>'https://'+h).includes(s.request.headers.get('origin'))) fail('forbidden',403);
   }
  } else if(expected&&s.request.headers.get('origin')!==expected&&hook('origin_always')?.(s)) fail('forbidden',403);
 });
 const browser=check('resolve',4,async s=>{
  if(hook('early')?.(s)) {s.earlyResponse=emptyResponse(s,202);return;}
  s.browser=bc?await verifyBrowser(targetIn(s),s.cookies[bc.cookie],s.at):null;
 });
 const admit=check('resolve',5,async s=>{
  s.medium=isApiKeyEntry(s.entry)?'api_key':'session';
  if(isApiKeyEntry(s.entry)) {
   const authorization=s.request.headers.get('authorization')??'';
   const match=new RegExp('^Bearer ('+spec.apiKeyPattern+')$').exec(authorization);
   if(!match) fail('unauthorized',401);
   s.apiKeyDigest=await spec.runtime.apiKeyHmac(targetIn(s),match[1]);
   // 数えが DB の行の指し先(Lambda)は鍵が引けてから数える(検査 6)── 知らない鍵は数えずに 401
   if(!targetIn(s).limitAfterResolve) await applyApiRateLimit(s);
   return;
  }
  if(!s.cookies.session&&c.tag(s.entry.admit)==='authenticated') fail('forbidden',403);
 });
 const resolve=check('resolve',6,async s=>{
  if(isApiKeyEntry(s.entry)) {
   s.resolved=await spec.runtime.resolveApiKey(s.db,s.apiKeyDigest,s.at);
   if(!s.resolved) fail('unauthorized',401);
   if(targetIn(s).limitAfterResolve) await applyApiRateLimit(s);
   return;
  }
  s.resolved=await spec.runtime.resolveSession(s.db,s.cookies.session,s.at);
  if(s.cookies.session&&!s.resolved) s.setCookies.push(sessionCookie('',targetIn(s),true));
  if(s.resolved?.extended) s.setCookies.push(sessionCookie(s.cookies.session,targetIn(s)));
  if(!s.resolved&&c.tag(s.entry.admit)==='authenticated') fail('forbidden',403);
 });
 const subject=check('resolve',7,s=>{
  if(s.record?.entry&&s.record.entry!==s.entry.name) fail('forbidden',403);
  // 面を 2 つ以上・入口の全部でなく宣言した Service は、許す入口の集合(`entries`、0.11.5)の外で 403
  if(s.record?.entries&&!s.record.entries.includes(s.entry.name)) fail('forbidden',403);
  // Service routes are the only routes whose subject must match the entry's
  // declared subject set.  The attached session routes intentionally expose
  // the current session before a face switch.
  if(s.record?.module&&!(spec.subjectFree??[]).includes(s.record.name)&&s.resolved?.subject_kind&&Subjects$isSubjects(s.entry.subject)&&!arrayOf(Subjects$Subjects$0(s.entry.subject)).some(x=>c.tag(x)===s.resolved.subject_kind)) fail('forbidden',403);
 });
 // 媒体の差はここの頭だけ:HTTP は query・JSON の本文・path の穴を 1 つの object(`raw`)に畳み、MCP は
 // `tools/call` の `arguments` がその object と同じ形(`s.mcp.arguments`、JSON の型のまま ── query の綴りの読みは無い)。
 // 上げ口(`upload_file`)の bytes は `s.mcp.blob`。そこから後(Args の decode)は同じ
 const decode=check('decode',8,async s=>{
  if(s.pageview||s.live||s.blobPart) return;
  if(s.mcp) return decodeMcp(s);
  // 媒体の読みは path の id だけを Args にする(query は読まない)。読めない id は 404(r1 と同じ)
  if(s.media) {
   s.queryKeys=null;
   try { return await decodeRaw(s,{[Object.keys(s.pathArgs)[0]]:decodeURIComponent(Object.values(s.pathArgs)[0])}); }
   catch(error) { if(error?.message==='invalid_argument') fail('not_found',404); throw error; }
  }
  let body={};
  if(['POST','PUT','DELETE'].includes(s.request.method)) {
   const contentType=(s.request.headers.get('content-type')??'').split(';',1)[0].trim().toLowerCase();
   if(!s.record.module&&hook('raw_body')?.(s,contentType)) {
    const length=Number(s.request.headers.get('content-length'));
    if(Number.isFinite(length)&&length>maxBlobBytes) fail('invalid_argument',400,'body');
    let raw;
    try {raw=await s.request.arrayBuffer();} catch {fail('invalid_argument',400,'body');}
    if(raw.byteLength>maxBlobBytes) fail('invalid_argument',400,'body');
    s.blobRaw=raw;
    s.blobContentType=contentType;
    s.args={};
    return;
   }
   try {const raw=await s.request.text();body=raw?JSON.parse(raw):{};if(!body||typeof body!=='object'||Array.isArray(body)) throw 0;}
   catch {fail('invalid_argument',400,'body');}
   body=takeChallenge(s,body);
  }
  let path;
  try {path=Object.fromEntries(Object.entries(s.pathArgs).map(([k,v])=>[k,decodeURIComponent(v)]));} catch {fail('invalid_argument',400,'path');}
  const raw={...Object.fromEntries(s.url.searchParams),...body,...path};
  s.queryKeys=['POST','PUT','DELETE'].includes(s.request.method)?null:new Set([...s.url.searchParams.keys()].filter(key=>!(key in path)));
  await decodeRaw(s,raw);
 });
 function decodeMcp(s) {
  const blob=s.mcp.blob;
  if(blob) {
   if(s.record.module||!hook('raw_body')?.(s,blob.contentType)) fail('invalid_argument',400,'content_type');
   if(blob.bytes.byteLength>maxBlobBytes) fail('invalid_argument',400,'content');
   s.blobRaw=blob.bytes.buffer.slice(blob.bytes.byteOffset,blob.bytes.byteOffset+blob.bytes.byteLength);
   s.blobContentType=blob.contentType;
   s.args={};
   return;
  }
  s.queryKeys=null;
  return decodeRaw(s,takeChallenge(s,{...s.mcp.arguments}));
 }
 async function decodeRaw(s,raw) {
  s.rawArgs=raw;
  if(!s.record.module) {
   if(roleOf(s.record.name,'switch_subject')) {
    const kinds=spec.subjects;
    if(!kinds.includes(raw.kind)) fail('invalid_argument',400,'kind');
    const declared=s.entry?.subject;
    const ok=Subjects$isAnySubject(declared)||c.tag(declared)==='any_subject'||(Subjects$isSubjects(declared)&&arrayOf(Subjects$Subjects$0(declared)).some(x=>c.tag(x)===raw.kind));
    if(!ok) fail('forbidden',403);
    c.parse(raw.kind+'_id',raw.id);
   }
   hook('attached_args')?.(s,raw,{c,fail});
   s.args=raw;return;
  }
  if(s.record.externalId) await hook('external_id')(s,raw,{c,fail,run:spec.runtime.run});
  s.args=s.record.module.Args$Args(...decodeArgs(s.record,raw,s));
 }
 // 要件(0.12):申告は browser の署名 cookie、同意は session の party の同意。`ConsentedFor` は対象を Args と突き合わせる。
 // 満たさない最初の要件を返す(全部満たせば null)。数える口の `ToService` も同じ関数で Service の要件を見る
 function unmetRequirement(s,module,args) {
  for(const req of arrayOf(module?.requires)) {
   if(Requirement$isDeclared(req)) {
    const kind=Requirement$Declared$kind(req);
    if(!declaredOf(s)[kind]) return {code:'declaration_missing',detail:{declaration:kind}};
    continue;
   }
   // 人の確かめ(0.16.0 B8)は要件の検査の後に `challenged` が siteverify で見る。数える口の event は token を運ばないので満たさない
   if(Requirement$isChallenged(req)) { if(s.pageview) return {code:'invalid_argument',detail:{}}; continue; }
   if(Requirement$isConsentedFor(req)) {
    const kind=Requirement$ConsentedFor$kind(req);
    const subject=Requirement$ConsentedFor$subject(req)(args);
    if(!(s.resolved?.consents??[]).some(x=>x.kind===kind&&x.subject===subject)) return {code:'consent_missing',detail:{consent:kind}};
    continue;
   }
   if(Requirement$isConsented(req)) {
    const kind=Requirement$Consented$kind(req);
    if(!(s.resolved?.consents??[]).some(x=>x.kind===kind)) return {code:'consent_missing',detail:{consent:kind}};
   }
  }
  return null;
 }
 // 0.16.0 B9:`consent` を持つ申告は、session の主体がいるブラウザの要求(API key・MCP でない)ならアカウントの同意だけで決める
 // ── 同意を持てば満たし、持たなければ cookie の申告があっても満たさない。匿名は cookie の申告だけ。cookie の読み
 // (`{id, claims, declared}`、cookie が無ければ id は null で欄は空)は写しにして `s.browserHeld` に残す ── 焼き直しは
 // 申告の有無も印も欄もここから取る(★ が `s.browser` を替えても今の印と他の申告の欄を保つ、016-b9 r2 ゲート 2 P1-2)。
 // ★ の `judge` はこの後に走るので、入口ごとの例外は ★ が上書きできる
 function consentDeclared(s) {
  const consented=(bc?.declarations??[]).filter(d=>d.consent);
  if(!consented.length||!s.resolved||isApiKeyEntry(s.entry)||s.medium==='mcp') return;
  s.browserHeld={id:s.browser?.id??null,claims:{...(s.browser?.claims??{})},declared:{...declaredOf(s)}};
  const declared={...s.browserHeld.declared};
  for(const d of consented) {
   if((s.resolved.consents??[]).some(x=>x.kind===d.consent)) declared[d.kind]=true;
   else delete declared[d.kind];
  }
  s.browser=s.browser?{...s.browser,claims:{...s.browser.claims},declared}:Object.keys(declared).length?{id:null,claims:{},declared}:null;
 }
 // session の読みの応答に、アカウントが同意を持ち cookie が持たない申告を焼き直す(印は今のものを保ち、無ければ作る)。
 // 見るのは ★ の `judge` の前の値(同意と `s.browserHeld`)── ★ が入口ごとに満たした申告は焼かない。★ の
 // `consent_bake(s, kinds)` が在れば焼く申告の種類の名で呼び、偽を返せば焼かない(入口ごとの止め、ゲート 2 P1-3)。
 // 署名を行より先にする ── 鍵が無ければ行を書かずに抜ける(ゲート 2 P1-1)。焼けなければ(DB・鍵)応答はそのままにして
 // 1 行(値は出さない)
 async function consentBake(s) {
  const held=s.browserHeld;
  if(!held) return;
  const kinds=(bc.declarations??[]).filter(d=>d.consent&&!held.declared[d.kind]&&(s.resolved.consents??[]).some(x=>x.kind===d.consent));
  if(!kinds.length) return;
  const bake=hook('consent_bake');
  if(bake&&!await bake(s,kinds.map(d=>d.kind))) return;
  const id=held.id??newBrowserId(),claims={...held.claims};
  for(const d of kinds) claims[d.claim]=s.at;
  let signed;
  try {
   signed=await signBrowser(targetIn(s),id,claims);
   for(const d of kinds) await spec.runtime.run(s.db,'framework/browser',[id,s.at,d.kind]);
  } catch(error) {
   // 鍵の外れは `signBrowser` が `browser.key_missing` の 1 行を出してある
   if(!error?.browserKey) try { console.error(JSON.stringify({yumemi:'browser.consent_bake_failed',declarations:kinds.map(d=>d.kind)})); } catch {}
   return;
  }
  s.setCookies.push(browserSetCookie(s,signed));
 }
 const judge=check('judge',9,s=>{
  const resolved=s.resolved,who=new Set(['anyone']);
  if(s.pageview||s.live||s.blobPart) return;
  consentDeclared(s);
  hook('judge')?.(s,{fail});
  if(resolved) who.add('party');
  if(resolved?.subject_kind) { who.add('as_'+resolved.subject_kind); who.add(resolved.subject_kind); }
  const write=s.record.module?c.tag(s.record.module.effect)==='write':s.record.method!=='GET';
  const matched=s.record.module?arrayOf(s.record.module.service.allow).filter(x=>who.has(c.tag(x.who))):who.has(s.record.who)?[{who:s.record.who}]:[];
  if(!matched.length) fail('forbidden',403);
  const gate=spec.phaseGates[s.record.name];
  if(gate&&!gate.includes(resolved?.phase)) fail('forbidden',403);
  for(const kind of roleKinds(s.record.name,'needs_declared')) if(!declaredOf(s)[kind]) fail('declaration_missing',403,undefined,{declaration:kind});
  if(write&&resolved?.suspended) fail('suspended',403);
  if(write&&s.record.module&&hook('write_gate')?.(s,matched.map(x=>c.tag(x.who)))) fail('forbidden',403);
  const unmet=unmetRequirement(s,s.record.module,s.args);
  if(unmet) fail(unmet.code,403,undefined,unmet.detail);
  s.clauses=s.record.module?matched.map(x=>({phases:c.tag(x.at)==='any_phase'?null:arrayOf(field0(x.at)).map(c.tag),owner:c.tag(x.owner)})):[];
 });
 async function execute(s) {
  return await quotaReturned(s,await executed(s));
 }
 async function executed(s) {
  s.trace.push('execute:10');
  try {
   if(s.pageview) return await pageview(s);
   if(s.live) return await liveSocket(s);
   if(s.media) return await mediaRead(s);
   if(s.blobPart) return await blobPart(s);
   const declares=roleKinds(s.record.name,'declare');
   if(declares.length) {
    // 申告を印の上の欄として焼く。印が無ければ作り、他の種類の申告の欄はそのまま残す
    const id=s.browser?.id??newBrowserId();
    const claims={...(s.browser?.claims??{})};
    const declared={...declaredOf(s)};
    for(const kind of declares) {
     const d=(bc?.declarations??[]).find(x=>x.kind===kind);
     if(!d) throw new Error('the browser declaration has no kind: '+kind);
     claims[d.claim]=s.at;
     declared[kind]=true;
     await spec.runtime.run(s.db,'framework/browser',[id,s.at,kind]);
    }
    s.setCookies.push(browserSetCookie(s,await signBrowser(targetIn(s),id,claims)));
    return response(s,{declared});
   }
   if(roleOf(s.record.name,'read_session')) {
    const r=s.resolved,declared=declaredOf(s);
    await consentBake(s);
    // 同意は party が持つ種類を全部返す(種類の名を framework は知らない)
    return response(s,r?{party:r.party,subject:r.subject_kind?{kind:r.subject_kind,id:r.subject_id,handle:r.handle,phase:r.phase}:null,subjects:r.subjects,consents:Object.fromEntries((r.consents??[]).map(x=>[x.kind,true])),suspended:r.suspended,declared}:{anonymous:true,declared});
   }
   if(roleOf(s.record.name,'switch_subject')) {
    const rows=await spec.runtime.run(s.db,'framework/session_subject_staff',[s.resolved.id,s.resolved.party,s.args.kind,s.args.id]);
    if(!rows.length) fail('not_found',404);
    return response(s,{subject:{kind:rows[0].subject_kind,id:rows[0].subject_id}});
   }
   const port=spec.ports[s.record.name];
   if(port) { await challenged(s); await quota(s); return await port(s,{c,response,emptyResponse,fail,run:spec.runtime.run,...(blobs?{blobs:portBlobs(blobs,s,targetIn(s),spec.runtime.run)}:{})}); }
   if(hook('early')?.(s)) return emptyResponse(s,202);
   const keyed=await idempotencyOf(s);
   if(keyed===idempotencyUnkeyed) return response(s,{code:'unavailable'},503);
   if(keyed) {
    const prior=await idempotentReplay(s,keyed);
    if(prior) return prior;
    s.idempotency=keyed;
   }
   // 人の確かめは記録の引きの後 ── 同じ鍵の送り直しは使い済みの token でも記録した応答を返す(Service は走らない)
   await challenged(s);
   // 回数の天井は確かめの後 ── 送り直し(記録の応答)と通らない token の要求は数えない
   await quota(s);
   // 書きの Service の Args の媒体に付いた印(B11a r2)。Service の書きの transaction の中で確かめて立てる ── 書きが落ちれば
   // 印も立たず、確かめが外れれば業務の失敗 `blob_not_found` で書きごと取り消す。Service が落ちたときは包みを残す(★ の
   // db_error の走らせ直しも印を立てる)
   const claim=blobs&&s.blobKeys?.length&&c.tag(s.record.module.effect)==='write'?claimBlobs(blobs,s,s.blobKeys,spec.runtime.statement):null;
   // 書きの transaction が commit したら印を立てる(runtime の finish が呼ぶ。★ の db_error が写しで走らせ直しても元の s)
   s.afterCommit=()=>{s.liveCommitted=true;};
   let outcome;
   try { outcome=await spec.runtime.invoke(s); }
   finally { livePublish(s,outcome); }
   claim?.close();
   if(!(Outcome$isFail(outcome))) await liveIssue(s);
   if(keyed) return await idempotentOutcome(s,keyed,outcome);
   return outcomeResponse(s,outcome);
  } catch(error) {
   // 並んで来た 2 本目(一意の制約で落ちた)・commit の後に先に記録が入った要求は、引き直して 1 本目の応答
   if(s.idempotency) { const prior=await idempotentReplay(s,s.idempotency,true); if(prior) { s.quotaReplayed=true; return prior; } }
   const recovered=await hook('db_error')?.(s,error,{response,c,run:spec.runtime.run,invoke:spec.runtime.invoke,outcomeResponse});
   livePublish(s);
   if(recovered) return recovered;
   return failure(s,error);
  }
 }
 // ── 媒体の読み(0.16.0 B11a)──────────────────────────────────────────────────
 // `BlobAccess(kind, service, fields)` の `kind` の行を引く:`service`(読みの Service)を `:id` で閲覧者として走らせ、返りの
 // `fields` のどれか(字か字の並び)に要求の key が在るときだけ置き場から返す。Service の record・Args・allow の句は検査 2・8・9 が
 // 置いた(入口・相・申告・同意・★ の `judge` は直に呼ぶときと同じ 403)。人の確かめと天井もここで同じに当たる。種類が無い・
 // Service の業務の失敗・欄に無い・置き場に無いは、どれも同じ 404(読む権利の無い媒体の在る無しを漏らさない)。置き場と DB の落ちは 503。
 // 応答は API の origin の上で文書として走らせない(`content-security-policy` の sandbox・`nosniff`、B11a r2 ── ゲート 2 の P1-2)
 async function mediaRead(s) {
  const hidden=()=>response(s,{code:'not_found'},404);
  const {access,key}=s.media;
  await challenged(s);
  await quota(s);
  let outcome;
  try {
   outcome=await spec.runtime.invoke(s);
  } catch(error) {
   const status=error?.status;
   if(error?.message==='invalid_argument'||error?.code==='P0001'||error?.code==='22P02'||(Number.isInteger(status)&&status>=400&&status<500)) return hidden();
   throw error;
  }
  if(!holdsKey(s,outcome)) return hidden();
  const store=guarded(storeOf(targetIn(s),blobs.store));
  const {object,exact}=s.media.variant?await variantOf(s,store,key,s.media.variant):{object:await store.get(key),exact:true};
  if(!object) return hidden();
  // 縁に置くのは、session も印も API key も Set-Cookie も無い要求が読めた媒体だけ(誰が読んでも同じ答え)。人の確かめを要る
  // Service と、variant の代わりに原本を配った応答は置かない。置いた後の読み直しが要るので、応答の後の仕事の無い指し先も置かない。
  // 前の縁(CloudFront)は届いた path で持つので、kind と id が正規の綴りでない path は置かない(purge の path が届かない)
  const t=targetIn(s);
  const edged=exact&&blobs.edge?.cache&&t.after&&publicViewer(s)?cacheOf(t,blobs.edge.cache.env):null;
  const cache=edged&&(!edged.front||s.media.canonical)?edged:null;
  const headers=mediaHeaders(s,object.contentType,object.size,object.etag);
  if(!exact) headers.set('x-yumemi-variant','original');
  if(cache) {
   headers.set('cache-control','public, max-age=60'+(cache.front?', s-maxage='+blobs.edge.cache.seconds:''));
   headers.delete('vary');
   headers.set('x-yumemi-edge','miss');
   if(cache.put&&s.request.method==='GET') t.after(edgePut(s,cache,object));
   else if(cache.front) t.after(recheck(s,cache));
  }
  for(const cookie of s.setCookies) headers.append('set-cookie',cookie);
  return mediaAnswer(s,headers,object.body,object.etag);
 }
 // 読みの Service の返り `outcome` の `fields` のどれか(字か字の並び)に要求の key が在るか
 function holdsKey(s,outcome) {
  if(Outcome$isFail(outcome)||Outcome$isAccepted(outcome)) return false;
  const encoded=apiEncode(s.record.name,Outcome$Done$0(outcome));
  const source=encoded&&typeof encoded==='object'?encoded:{};
  return s.media.access.fields.some(field=>{
   const value=Object.hasOwn(source,field)?source[field]:undefined;
   return value===s.media.key||(Array.isArray(value)&&value.includes(s.media.key));
  });
 }
 // 媒体の応答の header(閉じた形 ── B11a r2)。`cache-control` は閲覧者ごと(縁に置く応答は `mediaRead` が public に替える)
 function mediaHeaders(s,contentType,size,etag) {
  const headers=new Headers({'content-type':contentType||'application/octet-stream','cache-control':'private, max-age=60','vary':'Cookie',
   'content-security-policy':"default-src 'none'; sandbox",'x-content-type-options':'nosniff','x-control-path':s.trace.join(',')});
  if(size!==null&&size!==undefined) headers.set('content-length',String(size));
  if(etag) headers.set('etag',etag);
  return headers;
 }
 // 200・HEAD・`If-None-Match` の 304
 function mediaAnswer(s,headers,body,etag) {
  if(etag&&s.request.headers.get('if-none-match')===etag) { headers.delete('content-length'); return new Response(null,{status:304,headers}); }
  return new Response(s.request.method==='HEAD'?null:body,{status:200,headers});
 }
 // ── 変換と縁のキャッシュ(0.16.0 B11c)───────────────────────────────────────
 // variant は置き場の `<key>/<name>`。在ればそれを配る。無ければ、変換の在る指し先(Workers の Images)は原本を WebP にして
 // 置いてから配り、無い指し先(Lambda)・画像でない原本・変換の落ちは原本を配る(`exact: false` ── 縁に置かない)。置き場の落ちは 503
 async function variantOf(s,store,key,variant) {
  const variantKey=key+'/'+variant.name;
  const stored=await store.get(variantKey);
  if(stored) return {object:stored,exact:true};
  const original=await store.get(key);
  if(!original) return {object:null,exact:false};
  const transform=transformOf(targetIn(s),blobs.edge.images);
  if(!transform||!/^image\//i.test(original.contentType??'')) return {object:original,exact:false};
  let made;
  try { made=await transform.transform(original.body,variant); }
  catch(error) { edgeLog('media.transform_failed',error); return {object:original,exact:false}; }
  await store.put(variantKey,made.body,{contentType:made.contentType});
  return {object:(await store.get(variantKey))??{body:made.body,contentType:made.contentType,size:made.body.byteLength,etag:null},exact:true};
 }
 // 誰が読んでも同じ答えになる閲覧者か:session の party も API key も印(申告・同意の欄)も無く、応答に Set-Cookie も無く、
 // 人の確かめを要る Service でない
 function publicViewer(s) {
  return !s.resolved&&!s.browser&&!isApiKeyEntry(s.entry)&&!s.setCookies.length&&!challengeOf(s.record);
 }
 // 縁の物の URL(入口の origin と path、variant の名と置き方の版)。kind・id・key の区間は符号にし直して揃える(id は列の型の
 // 正規の綴り ── 大文字の uuid で読んでも小文字の行の tag と同じ物に置く)
 function edgeUrl(s) {
  const {kind,id,key,variant}=s.media;
  const path=[kind,id,...key.split('/')].map(encodeURIComponent).join('/');
  return s.url.origin+s.entry.prefix+mediaPath+path+'?y='+edgeVersion+'&v='+encodeURIComponent(variant?.name??'');
 }
 // 検査 2 の縁の引き。在れば応答(`x-yumemi-edge: hit`)、無い・引けない・関数の中の縁の無い指し先は null(いつもの道)
 async function edgeHit(s) {
  const cache=cacheOf(targetIn(s),blobs.edge.cache.env);
  if(!cache?.match) return null;
  let hit=null;
  try { hit=await cache.match(edgeUrl(s)); }
  catch(error) { edgeLog('media.edge_match_failed',error); return null; }
  if(!hit) return null;
  const length=hit.headers.get('content-length');
  const headers=mediaHeaders(s,hit.headers.get('content-type'),length,hit.headers.get('etag'));
  headers.set('cache-control','public, max-age=60');
  headers.delete('vary');
  headers.set('x-yumemi-edge','hit');
  const answer=mediaAnswer(s,headers,hit.body,hit.headers.get('etag'));
  if(!answer.body) await hit.body?.cancel?.();
  return answer;
 }
 // 関数の中の縁に置き(行の tag を付ける ── purge は行ごと)、置いた後に読み直す
 async function edgePut(s,cache,object) {
  try {
   const headers=new Headers({'content-type':object.contentType||'application/octet-stream','content-length':String(object.size),
    'cache-control':'public, max-age='+blobs.edge.cache.seconds,'cache-tag':await edgeTag(s.media.kind,s.media.id)});
   if(object.etag) headers.set('etag',object.etag);
   await cache.put(edgeUrl(s),new Response(object.body,{status:200,headers}));
  } catch(error) { edgeLog('media.edge_put_failed',error); return; }
  await recheck(s,cache);
 }
 // 置いた後の読み直し(既存アプリの `recheckAfterPut` と同じ考え):読んでから置くまでの間に行が非表示になり、その purge が置くより
 // 先に終わると、置いた物は誰にも消されず縁に残る。置いた後に同じ読みを走らせ、読めない・落ちたならその場の縁から消し(Workers)、
 // 前の縁(CloudFront)は行の path を purge する
 async function recheck(s,cache) {
  let still=false;
  try { still=holdsKey(s,await spec.runtime.invoke(s)); } catch {}
  if(still) return;
  try {
   if(cache.delete) await cache.delete(edgeUrl(s));
   if(cache.front) await cache.purge({tags:[await edgeTag(s.media.kind,s.media.id)],paths:edgePaths(s.entries.map(entry=>entry.prefix),mediaPath,s.media.kind,s.media.id)});
   edgeLog('media.edge_rechecked',null);
  } catch(error) { edgeLog('media.edge_recheck_failed',error); }
 }
 // 縁と変換の 1 行(key・id・値は出さない)
 function edgeLog(kind,error) {
  try { console.error(JSON.stringify({yumemi:kind,code:error?.code??null,name:error?.name??null})); } catch {}
 }
 // ── 部分の上げ(0.16.0 B11b)──────────────────────────────────────────────────
 // 札を確かめ(形・署名・期限、外れれば 403)、本文が札の大きさちょうど(外れれば 400 ── `content-length` で読む前に断る)なら
 // 置き場の multipart に置いて `{part, etag}` と header `ETag` を返す。置き場が部分を受けない指し先は 404
 async function blobPart(s) {
  const t=targetIn(s);
  const claim=await verifyPart(t,s.url.searchParams.get('t'),s.at);
  if(!claim) fail('forbidden',403);
  const store=guarded(storeOf(t,blobs.store));
  if(!store.uploadPart) fail('not_found',404);
  const length=s.request.headers.get('content-length');
  if(length!==null&&Number(length)!==claim.bytes) fail('invalid_argument',400,'body');
  let body;
  try { body=new Uint8Array(await s.request.arrayBuffer()); } catch { fail('invalid_argument',400,'body'); }
  if(body.byteLength!==claim.bytes) fail('invalid_argument',400,'body');
  const etag=await store.uploadPart(claim.key,claim.upload,claim.part,body);
  const res=response(s,{part:claim.part,etag});
  res.headers.set('etag',etag);
  return res;
 }
 // ── 回数の天井(0.16.0 B6)──────────────────────────────────────────────────
 // 宣言の順に数え、超えた天井で止める(後の天井は数えない)。数えは autocommit の 1 文で、Service の transaction の外 ──
 // 読みの Service を書きの transaction にせず、同じ人の並んだ要求が行の lock を Service の間じゅう待たない。
 // 429 の本文の `reason` は、使い切った(上限 0 も)なら `exhausted`、party も印も無ければ `unidentified`(ゲート 2 P1-1)
 async function quota(s) {
  for(const q of spec.quotas??[]) {
   if(!q.services.includes(s.record.name)) continue;
   const party=s.resolved?.party;
   const holder=party?{key:'p:'+party,limit:q.party}:s.browser?.id?{key:'b:'+s.browser.id,limit:q.browser}:null;
   // party も印も無い要求は誰の数えにも載らないので通さない(cookie を落とせば天井を外れる、を作らない)
   if(!holder) fail('quota_exceeded',429,undefined,{quota:q.name,reason:'unidentified'});
   if(holder.limit<=0) fail('quota_exceeded',429,undefined,{quota:q.name,reason:'exhausted'});
   const counted={name:'quota:'+q.name,key:holder.key,window:dayStart(Date.parse(s.at),q.zone)};
   const n=await takeCount({db:s.db,run:spec.runtime.run,...counted});
   if(n>holder.limit) fail('quota_exceeded',429,undefined,{quota:q.name,reason:'exhausted'});
   (s.quotaTaken??=[]).push(counted);
  }
 }
 // 一時の失敗は数えを 1 戻す(ゲート 2 P1-3)── Service が 5xx(DB・connector の失敗、`unavailable`)で終わった要求と、
 // 並んだ同じ冪等キーの 2 本目(1 本目の記録の応答)。冪等の記録が残らない 5xx の後に同じ鍵で送り直しても二重に数えない。
 // 業務の失敗(4xx)は戻さない(落ちる要求を只にしない)。戻しの 1 文が落ちたら log の 1 行で、応答はそのまま
 async function quotaReturned(s,res) {
  const taken=s.quotaTaken;
  if(!taken?.length||!(res?.status>=500||s.quotaReplayed)) return res;
  s.quotaTaken=null;
  for(const counted of taken) {
   try { await giveCount({db:s.db,run:spec.runtime.run,...counted}); }
   catch { try { console.error(JSON.stringify({yumemi:'quota.give_failed',service:s.record?.name??null,quota:counted.name})); } catch {} }
  }
  return res;
 }
 // ── 人の確かめ(0.16.0 B8)──────────────────────────────────────────────────
 // 要求 -> 本文から外した token。`s` に置かない ── ★ の hook・log・写しの `s` に token が届かない
 const challengeTokens=new WeakMap();
 const challengeTokenMax=2048;
 const challengeTimeoutMs=5000;
 // reCAPTCHA の score の下限(Google の既定の目安)。Turnstile は score を返さない
 const challengeScoreMin=0.5;
 // 業者の名 -> siteverify の URL と試験用の鍵の見分け。Turnstile の試験用の秘密は `1x…`・`2x…`・`3x…`、reCAPTCHA は公開の 1 つ
 const challengeProviders={
  turnstile:{url:'https://challenges.cloudflare.com/turnstile/v0/siteverify',test:key=>/^[123]x0{10,}/.test(key)},
  recaptcha:{url:'https://www.google.com/recaptcha/api/siteverify',test:key=>key==='6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe'},
 };
 // siteverify が「こちらの鍵・構成が壊れている」と返す code(token の誤りでなく)── 閉じる側で 503
 const challengeBroken=['missing-input-secret','invalid-input-secret','bad-request','internal-error'];
 const challengeOf=record=>arrayOf(record?.module?.requires).find(Requirement$isChallenged)??null;
 // 要件 `Challenged` を持つ Service の要求だけ、本文(MCP は arguments)から欄 `field` を外して控える。他は触らない
 function takeChallenge(s,raw) {
  if(!spec.challenge||!challengeOf(s.record)) return raw;
  const {[spec.challenge.field]:token,...rest}=raw;
  challengeTokens.set(s,token);
  return rest;
 }
 function challengeLog(s,event,provider,reason) {
  try { console.error(JSON.stringify({yumemi:event,service:s.record?.name??null,provider,reason})); } catch {}
 }
 // 送りと読み。落ちたら理由だけを返す(例外の文言は URL や本文の切れ端を含みうるので出さない)
 async function siteverify(url,secret,token) {
  let answer;
  try { answer=await fetch(url,{method:'POST',body:new URLSearchParams({secret,response:token}),signal:AbortSignal.timeout(challengeTimeoutMs)}); }
  catch(error) { return {reason:error?.name==='TimeoutError'?'timeout':'unreachable'}; }
  if(!answer.ok) return {reason:'status_'+answer.status};
  try { return {result:await answer.json()}; } catch(error) { return {reason:error?.name==='TimeoutError'?'timeout':'unreadable'}; }
 }
 async function challenged(s) {
  const req=challengeOf(s.record);
  if(!req) return;
  const token=challengeTokens.get(s);
  challengeTokens.delete(s);
  const name=spec.challenge?varsOf(s,spec.challenge.provider):undefined;
  const provider=typeof name==='string'&&Object.hasOwn(challengeProviders,name)?challengeProviders[name]:null;
  const known=provider?name:null;
  const closed=reason=>{
   challengeLog(s,'challenge.unavailable',known,reason);
   throw Object.assign(new Error('upstream_unavailable'),{status:503,connector:'challenge'});
  };
  const rejected=reason=>{
   challengeLog(s,'challenge.rejected',known,reason);
   fail('invalid_argument',400,spec.challenge.field);
  };
  if(!spec.challenge) closed('undeclared');
  if(!provider) closed(name?'provider_unknown':'provider_missing');
  let secret;
  try { secret=await targetIn(s).secret(spec.challenge.secret); } catch { closed('secret_unreadable'); }
  if(typeof secret!=='string'||!secret) closed('secret_missing');
  // 試験用の秘密はどの token も通しうるので、明示の印のある指し先でだけ認める(秘密 1 つの置き間違いで開かない)
  const test=provider.test(secret);
  if(test&&varsOf(s,'YUMEMI_CHALLENGE_TEST')!=='1') closed('key');
  if(typeof token!=='string'||!token||token.length>challengeTokenMax) rejected('token_missing');
  const {result,reason}=await siteverify(provider.url,secret,token);
  if(reason) closed(reason);
  if(!result||typeof result!=='object'||typeof result.success!=='boolean') closed('unreadable');
  const codes=Array.isArray(result['error-codes'])?result['error-codes']:[];
  if(!result.success) { if(codes.some(code=>challengeBroken.includes(code))) closed('key'); rejected('token'); }
  // 試験用の鍵の応えは `action` を載せず、hostname も入口の host でない(Turnstile は example.com)
  const action=Requirement$Challenged$action(req);
  if(result.action!==action&&!(test&&(result.action===undefined||result.action===''))) rejected('action');
  const hostname=typeof result.hostname==='string'?result.hostname.toLowerCase():null;
  if(!test&&!(s.hosts??[]).some(host=>host.toLowerCase().replace(/:[0-9]+$/,'')===hostname)) rejected('hostname');
  if(name==='recaptcha'&&!test&&!(typeof result.score==='number'&&result.score>=challengeScoreMin)) rejected('score');
  if(test) challengeLog(s,'challenge.test_key',known);
 }
 // ── 合図(0.14)────────────────────────────────────────────────────────────
 const effectOf=s=>s.record?.module?c.tag(s.record.module.effect):null;
 // 表に在る読みの Service が通ったら札を作って `s.liveToken` に置く(`response` が 200 の応答に header で付ける)。binding が
 // 無ければ何もしない。鍵が無ければ札を付けず 1 行。API key の入口には付けない(socket の口が無い)
 async function liveIssue(s) {
  if(effectOf(s)!=='read'||!targetIn(s).signal||isApiKeyEntry(s.entry)) return;
  const to=live.destination(spec.live,s.record.name,s.row);
  if(!to) return;
  try {
   const current=await live.keyOf(targetIn(s));
   if(current.missing) { live.keyLog(current.missing,s.record.name); return; }
   // session の無い読みは browser の印に結ぶ。印の無い読みには札を付けない(誰でも使える札にしない)
   s.liveToken=await live.issue(current.key,to,s.resolved?.party==null?null:String(s.resolved.party),s.browser?.id??null,Math.floor(Date.parse(s.at)/1000))??undefined;
  } catch { live.keyLog('unreadable',s.record.name); }
 }
 // 書きの Service の transaction が commit していたら、応答の後に宛先へ合図する(業務の失敗の応答では撃たない)。
 // 1 要求で 1 回。`t.signal` か `t.after` が無ければ撃たない(Workers は binding か `waitUntil` が無いとき)。鍵の確かめと
 // 合図は `t.after` の中で、落ちても投げない
 function livePublish(s,outcome) {
  try {
   if(!s.liveCommitted||s.livePublished||effectOf(s)!=='write'||!targetIn(s).signal) return;
   if(Outcome$isFail(outcome)) return;
   const to=live.destination(spec.live,s.record.name,s.row);
   if(!to||!targetIn(s).after) return;
   s.livePublished=true;
   targetIn(s).after(live.publish(targetIn(s),to,s.record.name));
  } catch {}
 }
 // socket の口。upgrade・binding・鍵・Origin・札(署名・期限・party)を見て、通れば宛先の DO へ要求を渡す
 async function liveSocket(s) {
  if((s.request.headers.get('upgrade')??'').toLowerCase()!=='websocket') return liveRefused(s,'upgrade');
  if(!targetIn(s).signal) return liveRefused(s,'binding');
  const current=await live.verifyingKeys(targetIn(s),null);
  if(current.missing) { live.keyLog(current.missing,null); return liveRefused(s,'key'); }
  // Origin は面の host(この入口の host)だけ。cross-site の WebSocket の乗っ取りを塞ぐ。★ の origin の hook が在ればその値、
  // 入口が `Origins` を宣言していればその並び(0.16.0 B15b)
  const expected=hook('origin')?.(s);
  const declared=expected?null:entryOrigins(s);
  if(declared?!declaredOriginPasses(s,declared,false):!(expected?[expected]:['https://'+s.url.host]).includes(s.request.headers.get('origin'))) return liveRefused(s,'origin',{origin:originLogged(s)});
  const verified=await live.verify(current.keys,s.url.searchParams.get('token'),s.resolved?.party==null?null:String(s.resolved.party),s.browser?.id??null,Math.floor(Date.parse(s.at)/1000));
  if(!verified.to) return liveRefused(s,verified.reason);
  // 札の期限と party を DO へ渡す(DO が期限で閉じる。張った後も札の期限が上限)
  return targetIn(s).signal.accept(s.request,verified);
 }
 // 外れは 403。理由を 1 行(札・鍵・宛先の値は出さない。Origin の外れは要求の Origin も)
 function liveRefused(s,reason,extra={}) {
  try { console.error(JSON.stringify({yumemi:'live.refused',reason,entry:s.entry?.name??null,...extra})); } catch {}
  return response(s,{code:'forbidden'},403);
 }
 // ── 冪等キー(0.13)─────────────────────────────────────────────────────
 // キーは 1〜255 字の印字できる ASCII(client は UUID を作る)。外れたキーは 400(field `idempotency_key`)
 const idempotencyKeyShape=/^[\x21-\x7e]{1,255}$/;
 // 本文の比べは Service の名と、query・本文・path の穴を合わせた欄(decode の段の `raw`)を鍵の順に並べた JSON
 function canonical(value) {
  if(Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object') return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
  return JSON.stringify(value??null);
 }
 async function sha256(text) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 }
 // 記録の持ち主。session・API key の party、無ければ browser の印、どちらも無ければ匿名の 1 つの枠
 function idempotencyParty(s) {
  if(s.resolved?.party) return String(s.resolved.party);
  if(s.browser?.id) return 'browser:'+s.browser.id;
  return 'anonymous';
 }
 async function idempotencyOf(s) {
  // MCP の `arguments._idempotency_key` も口がこの header に入れてある(`mcpCall`)── ★ の hook が外せば、どちらも鍵無し
  const key=s.request.headers.get('idempotency-key');
  if(key===null||!s.record?.module||c.tag(s.record.module.effect)!=='write') return null;
  // `Idempotent(enabled: False)` の Service は記録を引かず書かない(鍵の形も見ない ── 鍵の無い要求と同じ。0.16.0 B15b)
  if((spec.idempotencyOff??[]).includes(s.record.name)) return null;
  if(typeof key!=='string'||!idempotencyKeyShape.test(key)) fail('invalid_argument',400,'idempotency_key');
  const current=await idempotencyHashKeyOf(targetIn(s),idempotencyHashKey);
  if(current.missing) {
   idempotencyKeyLog(s,idempotencyHashKey,current.missing);
   return idempotencyUnkeyed;
  }
  const input=s.record.name+'\n'+canonical(s.rawArgs??{});
  const hash=await hmacHash(current.key,input);
  // 記録の値と同じ本文か。今の鍵、前の鍵(差し替えの間)、0.13.1 までの印の無い SHA-256 の行(比べるだけ)の順。
  // 知らない形の値は比べられないので違う本文(409、2 件目の書きにはしない)
  async function same(stored) {
   if(typeof stored!=='string') return false;
   if(stored===hash) return true;
   if(stored.startsWith(hmacMark)) {
    const previous=await idempotencyHashKeyOf(targetIn(s),idempotencyHashKeyPrevious);
    if(previous.key) return stored===await hmacHash(previous.key,input);
    if(previous.missing!=='absent') idempotencyKeyLog(s,idempotencyHashKeyPrevious,previous.missing);
    return false;
   }
   if(/^[0-9a-f]{64}$/.test(stored)) return stored===await sha256(input);
   return false;
  }
  return {party:idempotencyParty(s),key,hash,same,recorded:null,encode:outcome=>storedResponse(outcomeResponse(s,outcome))};
 }
 // 鍵の無い書きの印(`execute` が 503 `unavailable` で断る)
 const idempotencyUnkeyed=Symbol('yumemi.idempotency.unkeyed');
 const hmacMark='h1:';
 async function hmacHash(key,text) {
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(text)));
  return hmacMark+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 }
 // 指し先の鍵(`t.secret`、0.16.0)。`{key}` か `{missing}`
 // (`absent` 無い・`short` 32 字より短い・`unreadable` 読めない ── Workers は `.get()` が落ちた・字でない)
 async function idempotencyHashKeyOf(t,name) {
  let value;
  try { value=await t.secret(name); }
  catch { return {missing:'unreadable'}; }
  if(value===null) return {missing:'absent'};
  if(value.length<idempotencyHashKeyMin) return {missing:'short'};
  let key=idempotencyHashKeys.get(value);
  if(!key) {
   if(idempotencyHashKeys.size>=4) idempotencyHashKeys.clear();
   key=crypto.subtle.importKey('raw',encoder.encode(value),{name:'HMAC',hash:'SHA-256'},false,['sign']);
   idempotencyHashKeys.set(value,key);
   key.catch(()=>idempotencyHashKeys.delete(value));
  }
  return {key:await key};
 }
 // 鍵の不足を 1 行。binding の名と理由だけ(値・HMAC の入力は出さない)
 function idempotencyKeyLog(s,binding,reason) {
  try { console.error(JSON.stringify({yumemi:'idempotency.key_missing',binding,reason,service:s.record?.name??null})); } catch {}
 }
 async function storedResponse(r) {
  return {status:r.status,type:r.headers.get('content-type'),body:r.status===204||r.body===null?null:await r.clone().text()};
 }
 function replayedResponse(s,stored) {
  const headers=new Headers({'cache-control':'no-store','x-control-path':s.trace.join(','),'idempotency-replayed':'true'});
  if(stored.type) headers.set('content-type',stored.type);
  if(stored.status===401) headers.set('www-authenticate','Bearer');
  for(const cookie of s.setCookies) headers.append('set-cookie',cookie);
  if(isolateMarked(s)) headers.set('x-isolate-marker',String(s.invocation??1));
  return new Response(stored.body??null,{status:stored.status,headers});
 }
 // 記録があれば応答(同じ本文は記録の応答、違う本文は 409)、無ければ null。`quiet` は失敗の後の引き直しで、
 // 引けなければ(DB に届かない)元の失敗を返すよう null
 async function idempotentReplay(s,keyed,quiet=false) {
  let rows;
  try { rows=await spec.runtime.run(s.db,'framework/idempotency_find',[keyed.party,keyed.key]); }
  catch(error) { if(quiet) return null; throw error; }
  const row=rows?.[0];
  if(!row) return null;
  if(!await keyed.same(row.request_hash)) return response(s,{code:'idempotency_conflict'},409);
  const stored=typeof row.result==='string'?JSON.parse(row.result):row.result;
  return replayedResponse(s,stored);
 }
 async function idempotentOutcome(s,keyed,outcome) {
  // 書きの無い結果(業務の失敗で何も書かなかった)は記録が無い。並んで来た 1 本目が先に書いていれば、その応答
  if(!keyed.recorded) return await idempotentReplay(s,keyed,true)??outcomeResponse(s,outcome);
  const final=outcomeResponse(s,outcome);
  const stored=await storedResponse(final);
  // 記録は transaction の前に組んだ応答。生成の並びの order は runtime が同じ transaction で記録に埋める(r2)。
  // それ以外に DB が RETURNING で埋めた欄(★ の returned)で応答が変わったときだけ、記録を後から直す。直しが
  // 落ちても書きは済んでいるので応答は返す(再投稿は直す前の記録)
  if(stored.body!==keyed.recorded.body||stored.status!==keyed.recorded.status) {
   try { await spec.runtime.run(s.db,'framework/idempotency_repair',[keyed.party,keyed.key,JSON.stringify(stored)]); }
   catch(error) { console.error('yumemi idempotency: repair failed',s.record.name,error?.code??error?.message); }
  }
  return final;
 }
 // ── 数える口の受け口(0.12)──────────────────────────────────────────────
 // 二重計数の 1〜6 のうち、ここが持つのは bot と監視(3)・先読み(4)と、欄の検査・数える条件・印の発行。
 // id の再送(2)・連打 60 件/分(5)・2 tab の同時(6)は器(`Store`)なら framework の SQL 関数が印の行ロックで持つ。
 // `ToService` の逃げ道は検査を通した event を app の Service へ渡す(2・5・6 は Service の側)。Service の `requires` は
 // ここで評価し、満たさない event は Service に届かない。句(`anyone` / `party`)の外も同じ。`phaseGates`・`suspended`・
 // hook の `judge` / `write_gate` は見ない。応答は常に 202
 const botAgent=/bot|crawl|spider|slurp|headless|lighthouse|monitor|uptime|pingdom|preview|facebookexternalhit|curl|wget|python-requests|go-http-client/i;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 function automated(request) {
  if(request.cf?.verifiedBotCategory) return true;
  if(/prefetch|prerender/i.test(request.headers.get('sec-purpose')??request.headers.get('purpose')??'')) return true;
  return botAgent.test(request.headers.get('user-agent')??'');
 }
 // 想定外の失敗(SQL・Service の例外・設定の不足)だけを log に出す。検査の段の拒否(`fail` の status を持つ)と、
 // Service の業務の失敗(PostgreSQL の RAISE、P0001)は数えない event として黙って落とす
 function pageviewLog(s,error) {
  if(error?.status!==undefined||error?.code==='P0001') return;
  console.error('yumemi pageview: event dropped',s.entry?.name??null,error);
 }
 const textField=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max?value:null;
 // path は URL の pathname だけ(0.16.0 B15b)── `path` に `?`・`#` を持つ event は数えず、`referrer_path` に持てばその欄だけ落とす
 // (送り手の `pageview.mjs` は pathname を送るので持たない。Service の `Path` の値型は `?`・`#` を通すので、受け口で落とす)
 const pathField=value=>{const v=textField(value,2048);return v&&v.startsWith('/')&&!v.startsWith('//')&&!/[\\?#\u0000-\u001f]/.test(v)?v:null;};
 // 宣言した欄だけを取り出す。id は常に。形の外れた欄は落とし、必須の欄(id・kind・path)が外れたら null
 function pageviewEvent(config,raw) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.id!=='string'||!uuid.test(raw.id)) return null;
  const event={id:raw.id};
  for(const field of config.fields) {
   switch(field.type) {
    case 'kind': if(!['initial','reload','spa'].includes(raw.kind)) return null; event.kind=raw.kind; break;
    case 'client_at': { const at=textField(raw.client_at,40); if(!at||!Number.isFinite(Date.parse(at))) return null; event.client_at=new Date(Date.parse(at)).toISOString(); break; }
    case 'path': { const path=pathField(raw.path); if(!path) return null; event.path=path; break; }
    case 'previous': if(typeof raw.prev==='string'&&uuid.test(raw.prev)) event.prev=raw.prev; break;
    case 'referrer': {
     if(event.prev||raw.prev) break;
     const path=pathField(raw.referrer_path);
     if(path) event.referrer_path=path;
     else if(typeof raw.referrer_host==='string'&&/^[a-z0-9.-]{1,253}(:[0-9]{1,5})?$/i.test(raw.referrer_host)) event.referrer_host=raw.referrer_host.toLowerCase();
     break;
    }
    case 'query': { const v=raw[field.name]; if(typeof v==='string'&&new RegExp('^[a-z0-9_]{1,'+field.max+'}$').test(v)) event[field.name]=v; break; }
   }
  }
  return event;
 }
 function pageviewOnly(s,config) {
  return config.only.every(when=>when.type==='declared'?declaredOf(s)[when.kind]===true:Boolean(s.resolved));
 }
 async function mintBrowser(s) {
  s.browser={id:newBrowserId(),claims:{},declared:{}};
  s.setCookies.push(browserSetCookie(s,await signBrowser(targetIn(s),s.browser.id)));
 }
 async function pageview(s) {
  const config=s.pageview;
  if(automated(s.request)) return emptyResponse(s,202);
  let raw;
  try { raw=JSON.parse(await s.request.text()); } catch { return emptyResponse(s,202); }
  const event=pageviewEvent(config,raw);
  if(!event||!pageviewOnly(s,config)) return emptyResponse(s,202);
  try {
   if(config.sink.type==='service') await pageviewService(s,config.sink,event);
   else await pageviewStore(s,config,event);
  } catch(error) { pageviewLog(s,error); }
  return emptyResponse(s,202);
 }
 // 逃げ道 `ToService`:句と Service の `requires` を通った event だけを Service へ。印の cookie は Service が印を root に
 // 運ぶ(`Carried(.., "browser", ..)`)ときだけ、Service に届く event で焼く
 async function pageviewService(s,sink,event) {
  const record=registry.find(r=>r.name===sink.service);
  if(!record) throw new Error('no Service for the counting sink: '+sink.service);
  const passed={...s,record,queryKeys:null};
  passed.args=record.module.Args$Args(...decodeArgs(record,event,passed));
  passed.clauses=arrayOf(record.module.service.allow).filter(x=>['anyone','party'].includes(c.tag(x.who))&&(c.tag(x.who)==='anyone'||s.resolved))
   .map(x=>({phases:c.tag(x.at)==='any_phase'?null:arrayOf(field0(x.at)).map(c.tag),owner:c.tag(x.owner)}));
  if(!passed.clauses.length||unmetRequirement(s,record.module,passed.args)) return;
  if(sink.browser&&bc&&!s.browser) { await mintBrowser(s); passed.browser=s.browser; }
  await spec.runtime.invoke(passed);
 }
 // 器 `Store`:印は器の行の単位なので、数える条件を満たした最初の event で印の無い browser に印だけの cookie を焼く
 async function pageviewStore(s,config,event) {
  const sink=config.sink;
  if(bc&&!s.browser) await mintBrowser(s);
  if(!s.browser) throw new Error('the counting sink Store has no browser declaration');
  let dims={},excluded=false;
  if(sink.resolve) {
   const record=registry.find(r=>r.name===sink.resolve);
   if(!record) throw new Error('no resolve Service for the counting sink: '+sink.resolve);
   const passed={...s,record,queryKeys:null};
   passed.args=record.module.Args$Args(...decodeArgs(record,{path:event.path},passed));
   passed.clauses=[{phases:null,owner:'no_owner'}];
   const outcome=await spec.runtime.invoke(passed);
   if(Outcome$isFail(outcome)) return;
   const out=c.encode(Outcome$Done$0(outcome))??{};
   for(const name of sink.rollupBy) if(out[name]!==undefined&&out[name]!==null) dims[name]=String(out[name]);
   excluded=sink.excludeWhen.some(name=>out[name]===true);
  }
  const extra=Object.fromEntries(config.fields.filter(f=>f.type==='query'&&event[f.name]!==undefined).map(f=>[f.name,event[f.name]]));
  // 器の fields は Path を必ず持つ(第 37 条)ので path は event に在る
  await spec.runtime.run(s.db,'framework/pageview_record',[
   event.id,s.browser.id,s.entry.name,s.at,event.kind??'initial',event.path,event.prev??null,event.referrer_path??null,
   event.referrer_host??null,event.client_at??null,s.resolved?.party??null,JSON.stringify(extra),JSON.stringify(dims),excluded,
  ]);
 }
 // ── MCP の口(0.15.0)──────────────────────────────────────────────────────
 // 入口の tool の集合。`routesFor(entry)` の Service のうち、path がこの入口の prefix の下(より長い prefix を持つ
 // 別の入口の下でない)のもの。同じ Service の route が 2 本あれば先の 1 本(深い順)。framework の tool は付属の口が
 // 候補に在るときだけ(`upload_file` は raw_body で受ける `POST <..>/blobs`、`current_subject` は `read_session` の口)。
 // ★ の `route_skip` が外す route は HTTP の照合と同じに外す(HTTP で 404 の route を tool にしない)
 const under=(path,prefix)=>!prefix||path===prefix||path.startsWith(prefix.endsWith('/')?prefix:prefix+'/');
 function toolsOf(entry,entries,s) {
  const longer=arrayOf(entries).filter(e=>e!==entry&&e.prefix.length>entry.prefix.length&&under(e.prefix,entry.prefix)).map(e=>e.prefix);
  const tools=new Map();
  for(const r of routesFor(entry)) {
   if(!under(r.path,entry.prefix)||longer.some(p=>under(r.path,p))||hook('route_skip')?.(r,s)) continue;
   if(r.module) {
    const record=routeRecord(r);
    if(!tools.has(record.name)) tools.set(record.name,{name:record.name,record,service:true});
   } else if(roleOf(r.name,'read_session')) {
    if(!tools.has('current_subject')) tools.set('current_subject',{name:'current_subject',record:r});
   } else if(r.method==='POST'&&/\/blobs$/.test(r.path)&&hook('raw_body')) {
    if(!tools.has('upload_file')) tools.set('upload_file',{name:'upload_file',record:r,upload:true});
   }
  }
  return tools;
 }
 // `tools/list` に並べるか。入口の subject で通る句(`anyone`・`party`・`as_<kind>`・`<kind>`)を持つ Service で、
 // 許す入口(`entry` / `entries`)にこの入口が入るもの。並べない tool も名前で呼べ、HTTP と同じ検査 7・9 で弾く
 function listed(entry,tool) {
  if(!tool.service) return true;
  const r=tool.record;
  if(r.entry&&r.entry!==entry.name) return false;
  if(r.entries&&!r.entries.includes(entry.name)) return false;
  const any=Subjects$isAnySubject(entry.subject)||c.tag(entry.subject)==='any_subject';
  const kinds=any||!Subjects$isSubjects(entry.subject)?[]:arrayOf(Subjects$Subjects$0(entry.subject)).map(c.tag);
  return arrayOf(r.module.service.allow).some(x=>{
   const who=c.tag(x.who);
   if(who==='anyone'||who==='party') return true;
   const kind=who.startsWith('as_')?who.slice(3):who;
   return any?who!=='system':kinds.includes(kind);
  });
 }
 function toolDefinition(tool) {
  if(!tool.service) return mcp.frameworkTools[tool.name];
  return {name:tool.name,inputSchema:{type:'object'},...(spec.mcpTools?.[tool.name]??{})};
 }
 // 検査 5・6(媒体の段)。Bearer 無しは、`Authenticated` の入口なら 401、`Anonymous` なら匿名で続行。形の外れ・
 // grant の行が無い(失効・取り消し・期限・credential_floor)・grant の入口の名が違う、は 401。cookie は読まない
 async function mcpAdmit(s) {
  s.trace.push('resolve:5');
  s.cookies={};
  s.browser=null;
  s.medium='mcp';
  const authorization=s.request.headers.get('authorization');
  if(authorization===null) {
   if(c.tag(s.entry.admit)==='authenticated') return false;
   s.resolved=null;
   return true;
  }
  const match=mcp.accessPattern.exec(authorization);
  if(!match) return false;
  s.trace.push('resolve:6');
  const digest=await spec.runtime.grantHmac(targetIn(s),match[1]);
  const resolved=await spec.runtime.resolveGrant(s.db,digest,s.at);
  if(!resolved||resolved.entry!==s.entry.name) return false;
  s.resolved=resolved;
  s.client=resolved.client??null;
  s.grant=resolved.grant_id??null;
  return true;
 }
 // MCP の POST の本文の上限(review P1-5)。どの tool かは本文を読むまで分からないので、読む上限は `upload_file` の
 // 上限(`maxBlobBytes` の base64 と JSON-RPC の包みの分)。読んだ後、`upload_file` の呼び出しでなければ HTTP の本文の上限
 // (`maxBlobBytes`、上げ口と同じ値)。`content-length` で読む前に断り、無い・偽る本文は読みながら上限で切る。超えたら 413
 const mcpEnvelopeBytes=64*1024;
 const mcpUploadBytes=Math.ceil(maxBlobBytes/3)*4+mcpEnvelopeBytes;
 const mcpTooLarge=s=>mcp.error(s,null,-32600,'request too large',413);
 async function mcpBody(request) {
  if(!request.body) return {text:'',bytes:0};
  const reader=request.body.getReader();
  const chunks=[];
  let bytes=0;
  for(;;) {
   const {done,value}=await reader.read();
   if(done) break;
   bytes+=value.byteLength;
   if(bytes>mcpUploadBytes) { reader.cancel().catch(()=>{}); return null; }
   chunks.push(value);
  }
  const joined=new Uint8Array(bytes);
  let at=0;
  for(const chunk of chunks) { joined.set(chunk,at); at+=chunk.byteLength; }
  return {text:new TextDecoder().decode(joined),bytes};
 }
 async function mcpEndpoint(s) {
  if(s.url.pathname.endsWith('/metadata')) {
   const authServer=varsOf(s,mcp.authorizationServerEnv)||(spec.authHostEnv&&varsOf(s,spec.authHostEnv)?'https://'+varsOf(s,spec.authHostEnv):'');
   return s.request.method==='GET'?mcp.metadata(s,authServer):mcp.notAllowed(s,'GET');
  }
  if(s.request.method!=='POST') return mcp.notAllowed(s,'POST');
  const length=Number(s.request.headers.get('content-length'));
  if(Number.isFinite(length)&&length>mcpUploadBytes) return mcpTooLarge(s);
  try { if(!await mcpAdmit(s)) return mcp.challenge(s); }
  catch(error) { return error?.status===401||error?.status===403?mcp.challenge(s):failure(s,error); }
  let body;
  try { body=await mcpBody(s.request); } catch { return mcp.error(s,null,-32700,'parse error',400); }
  if(!body) return mcpTooLarge(s);
  let message;
  try { message=JSON.parse(body.text); } catch { return mcp.error(s,null,-32700,'parse error',400); }
  if(!message||typeof message!=='object'||Array.isArray(message)||message.jsonrpc!=='2.0'||typeof message.method!=='string')
   return mcp.error(s,message?.id,-32600,'invalid request',400);
  const {id,method,params}=message;
  if(body.bytes>maxBlobBytes&&!(method==='tools/call'&&params?.name==='upload_file')) return mcpTooLarge(s);
  s.mcpBodyBytes=body.bytes;
  if(id===undefined) return mcp.accepted(s);
  switch(method) {
   case 'initialize': return mcp.initialize(s,id,params,spec.version??'0.15.0');
   case 'ping': return mcp.result(s,id,{});
   case 'tools/list': {
    const tools=[...toolsOf(s.entry,s.entries,s).values()].filter(tool=>listed(s.entry,tool)).map(toolDefinition);
    return mcp.result(s,id,{tools});
   }
   case 'tools/call': {
    if(!params||typeof params.name!=='string') return mcp.error(s,id,-32602,'invalid params');
    return mcp.result(s,id,await mcpCall(s,params.name,params.arguments??{}));
   }
  }
  return mcp.error(s,id,-32601,'method not found');
 }
 // 1 本の tool の呼び出し。HTTP の route の照合の代わりに名で引き、検査 7・8・9 と 10 は HTTP と同じ関数を通す。
 // 結果は HTTP の応答(成功も失敗も)をそのまま tool の結果へ写す
 async function mcpCall(s,name,args) {
  const tool=toolsOf(s.entry,s.entries,s).get(name);
  if(!tool) return mcp.missing();
  const t={...s,trace:[...s.trace],setCookies:[],record:tool.record,pathArgs:{}};
  if(!tool.upload&&(s.mcpBodyBytes??0)>maxBlobBytes) return mcp.toolResult(failure(t,Object.assign(new Error('invalid_argument'),{status:400,field:'body'})));
  if(!args||typeof args!=='object'||Array.isArray(args)) return mcp.toolResult(failure(t,Object.assign(new Error('invalid_argument'),{status:400,field:'body'})));
  const {[mcp.idempotencyArgument]:idempotencyKey,...rest}=args;
  // 冪等の鍵は HTTP の `Idempotency-Key` header と同じ置き場に入れてから検査 7 以降(★ の hook を含む)へ渡す ── hook が
  // HTTP の鍵を外せば MCP の鍵も同じに外れる(m013-md の `secret_once`、review P1-1)。MCP の POST 自体に付いた
  // header は鍵にしない。null・無しは鍵無し、header に置けない値(文字列でない・改行を含む)は空の header ── 書きなら 400
  // `idempotency_key`(`idempotencyOf`、HTTP の空の header と同じ)。本文はもう読んであるので、本文の無い Request に替える
  const headers=new Headers(s.request.headers);
  headers.delete('idempotency-key');
  if(idempotencyKey!==undefined&&idempotencyKey!==null) {
   try { if(typeof idempotencyKey!=='string') throw 0; headers.set('idempotency-key',idempotencyKey); }
   catch { headers.set('idempotency-key',''); }
  }
  t.request=new Request(s.request.url,{method:s.request.method,headers});
  t.mcp={arguments:rest};
  if(tool.upload) {
   const bytes=mcp.bytesOf(args.content);
   if(!bytes) return mcp.toolResult(failure(t,Object.assign(new Error('invalid_argument'),{status:400,field:'content'})));
   t.mcp.blob={bytes,contentType:String(args.content_type??'').split(';',1)[0].trim().toLowerCase()};
  }
  for(const stage of [subject,decode,judge]) {
   const passed=await stage(t);
   if(Result$isError(passed)) return mcp.toolResult(Result$Error$0(passed));
  }
  const response=await execute(t);
  // 読みは audit に残さない(HTTP と同じ)。MCP の読みは grant の id と tool 名を Workers Logs に 1 行
  if(t.record.module&&c.tag(t.record.module.effect)==='read')
   try { console.log(JSON.stringify({yumemi:'mcp.read',grant:t.grant??null,tool:name,entry:t.entry.name,status:response.status})); } catch {}
  return mcp.toolResult(response);
 }
 return {sessionCookie,cookies,signBrowser,verifyBrowser,host,route,origin,browser,admit,resolve,subject,decode,judge,execute,apiEncode,routesFor,
  logicFailureStatus:failureStatus,failure,response,emptyResponse,outcomeResponse};
}
