// yumemi yumemi/server — Deterministic seeds for outbox deliveries and cron jobs. Seeds are derived from
// stable identifiers (row id, cron expression, scheduled time, job name) instead of random values per
// attempt, so retries generate identical `new_<entity>()` ids and downstream RPCs can deduplicate.
//
// Derivation: SHA-256 of `"yumemi.seed\n" + use + "\n" + JSON.stringify(parts)`, truncated to 16 bytes
// with UUID v4 version/variant bits set (matching `seededId` in the runtime). The resulting UUID string
// is also stored directly as the audit `request_id`.

/** Derives a deterministic UUID seed from `use` (`outbox` / `cron`) and JSON-serialized `parts` (avoiding delimiter collisions). */
export async function derivedSeed(use, parts) {
 const text='yumemi.seed\n'+use+'\n'+JSON.stringify(parts);
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))).slice(0,16);
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

/**
 * Truncates a scheduled timestamp to the minute and formats it as a UTC ISO string with milliseconds.
 * This normalizes Workers' `scheduledTime` (epoch ms) and EventBridge Scheduler's string (second precision)
 * to the same key/seed, since cron's finest granularity is one minute.
 */
export function scheduledAt(value) {
 const at=new Date(value);
 at.setUTCSeconds(0,0);
 return at.toISOString();
}
