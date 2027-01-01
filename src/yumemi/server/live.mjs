// yumemi yumemi/server — Tokens and destinations for live update signals.
// Signal destinations are `<entity>:<id>` pairs derived from a Service's root Entity and root id column.
// The generated `registry.mjs` exports `live` (`Service -> [entityName, rootIdColumn]`). Reads included
// in the table are only those bound to a `Live` Block on some Page (so public reads cannot leak write
// timing of private rows on the same root); writes include all writes touching a root Entity.
//
// - Token: when a listed read Service succeeds, the destination, party, and expiration (1 hour) are signed
//   with HMAC-SHA256 using `YUMEMI_LIVE_KEY` and attached as `x-yumemi-live`. Format: `<payload>.<sig>`
//   (both base64url); payload: `{"to":"<entity>:<id>","party":<party|null>,"exp":<unix_seconds>}`.
//   Unauthenticated (`party == null`) tokens are bound to the browser id via `browser` (first 16 bytes of
//   HMAC over the browser id — the raw id is never embedded); reads without a browser id emit no token.
//   Signature covers `"yumemi-live/1\n" + payload`. Signals carry only `"1"` and never Entity data.
// - Key rotation: only the current key issues tokens; verification accepts both `YUMEMI_LIVE_KEY` and
//   optional `YUMEMI_LIVE_KEY_PREVIOUS`.
// - Expiration: the socket endpoint forwards verified `exp` and `party` to the DO on the internal request.
//   The DO stores them per socket, closes expired sockets via alarm, and refuses to publish to them.
//   On Lambda, API Gateway WebSocket connections are stored in `framework.live_socket` with `exp`, skipped
//   on publish once expired, and closed by cron (`live_socket.mjs`).
// - Publishing: after a write Service commits, the entry invokes `publish()` on DO `YumemiLive` (binding
//   `YUMEMI_LIVE`, `idFromName(to)`) via `t.after` (`waitUntil` on Workers). Fire-and-forget; failures log
//   one line and do not fail the response.
// - If `Target.signal` is null (live unused), no tokens or signals are emitted. If the binding exists but
//   the key is missing, too short, or unreadable, no tokens or signals are emitted and `live.key_missing`
//   is logged (never silently downgrading to unauthenticated).
const keyName='YUMEMI_LIVE_KEY';
const previousKeyName='YUMEMI_LIVE_KEY_PREVIOUS';
// Minimum key length in characters; shorter keys are rejected as missing.
const keyMin=32;
// Token lifetime in seconds
export const ttlSeconds=3600;
// Response header carrying the live token
export const header='x-yumemi-live';
const label='yumemi-live/1\n';
const encoder=new TextEncoder();
// Cache of raw secret -> imported CryptoKey Promise (reused per isolate; cleared on rotation growth)
const keys=new Map();

const base64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function unbase64(raw) {
 if(typeof raw!=='string'||!/^[A-Za-z0-9_-]+$/.test(raw)) return null;
 try { return Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0)); } catch { return null; }
}

/** Reads and imports a signing key via `t.secret`. Returns `{key}` or `{missing}` (`absent` | `short` | `unreadable`). */
export async function keyOf(t,name=keyName) {
 let value;
 try { value=await t.secret(name); }
 catch { return {missing:'unreadable'}; }
 if(value===null) return {missing:'absent'};
 if(value.length<keyMin) return {missing:'short'};
 let key=keys.get(value);
 if(!key) {
  if(keys.size>=4) keys.clear();
  key=crypto.subtle.importKey('raw',encoder.encode(value),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  keys.set(value,key);
  key.catch(()=>keys.delete(value));
 }
 return {key:await key};
}

/**
 * Returns the list of keys for verification (current, plus previous if valid). Returns `{missing}` if the
 * current key is unavailable. Logs one line and falls back to current only if the previous key is unusable.
 */
export async function verifyingKeys(t,service) {
 const current=await keyOf(t);
 if(current.missing) return current;
 const previous=await keyOf(t,previousKeyName);
 if(previous.key) return {keys:[current.key,previous.key]};
 if(previous.missing!=='absent') keyLog(previous.missing,service,previousKeyName);
 return {keys:[current.key]};
}

/** Logs a missing/invalid key event (binding name and reason only, never the value). */
export function keyLog(reason,service,binding=keyName) {
 try { console.error(JSON.stringify({yumemi:'live.key_missing',binding,reason,service:service??null})); } catch {}
}

/** Formats `<entity>:<id>`, or null if the Service is unlisted or the root row/id is absent. */
export function destination(table,service,row) {
 const entry=table?.[service];
 if(!entry||!row) return null;
 const [entity,column]=entry;
 const id=row[column];
 if(id===undefined||id===null||id==='') return null;
 return entity+':'+String(id);
}

// Derives the browser tag embedded in unauthenticated tokens (first 16 bytes of HMAC; raw id stays out of URLs).
async function browserMark(key,id) {
 return base64(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode('yumemi-live/browser\n'+id))).slice(0,16));
}

/**
 * Issues a token signed with the current key. `now` is in epoch seconds.
 * When `party` is null, binds the token to `browser` (returns null if no browser id is given).
 */
export async function issue(key,to,party,browser,now) {
 const value=party==null?{to,party:null,browser:browser?await browserMark(key,browser):null,exp:now+ttlSeconds}:{to,party,exp:now+ttlSeconds};
 if(party==null&&!value.browser) return null;
 const payload=base64(encoder.encode(JSON.stringify(value)));
 const signature=new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(label+payload)));
 return payload+'.'+base64(signature);
}

/**
 * Verifies a token. Returns `{to, party, exp}` or `{reason}` (`token` malformed, `signature` invalid,
 * `expired`, `party` session mismatch, `browser` browser tag mismatch on an unauthenticated token).
 * `now` is in epoch seconds.
 */
export async function verify(keys,token,party,browser,now) {
 if(typeof token!=='string'||token.length>2048) return {reason:'token'};
 const parts=token.split('.');
 if(parts.length!==2) return {reason:'token'};
 const [payload,signed]=parts;
 const signature=unbase64(signed);
 if(!unbase64(payload)||!signature) return {reason:'token'};
 let key=null;
 for(const candidate of keys) {
  if(await crypto.subtle.verify('HMAC',candidate,signature,encoder.encode(label+payload))) { key=candidate; break; }
 }
 if(!key) return {reason:'signature'};
 let value;
 try { value=JSON.parse(new TextDecoder().decode(unbase64(payload))); } catch { return {reason:'token'}; }
 if(!value||typeof value!=='object'||typeof value.to!=='string'||!Number.isSafeInteger(value.exp)) return {reason:'token'};
 if(value.exp<=now) return {reason:'expired'};
 if((value.party??null)!==(party??null)) return {reason:'party'};
 if(value.party==null&&(typeof value.browser!=='string'||!browser||await browserMark(key,browser)!==value.browser)) return {reason:'browser'};
 return {to:value.to,party:value.party??null,exp:value.exp};
}

/**
 * Builds the internal WebSocket upgrade request forwarded to the destination DO with verified `exp`
 * (seconds) and `party` headers. The DO is only reachable through its binding.
 */
export function socketRequest(verified) {
 const headers=new Headers({upgrade:'websocket',[expHeader]:String(verified.exp)});
 if(verified.party!=null) headers.set(partyHeader,verified.party);
 return new Request('https://yumemi-live.internal/socket',{headers});
}
export const expHeader='x-yumemi-live-exp';
export const partyHeader='x-yumemi-live-party';

/** Publishes a live signal after verifying key availability. Never throws; logs one line on failure. */
export async function publish(t,to,service) {
 try {
  const current=await keyOf(t);
  if(current.missing) { keyLog(current.missing,service); return; }
  await t.signal.publish(to);
 } catch(error) {
  try { console.error(JSON.stringify({yumemi:'live.publish_failed',service:service??null,name:error?.name??null})); } catch {}
 }
}
