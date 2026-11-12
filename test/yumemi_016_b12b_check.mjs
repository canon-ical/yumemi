// yumemi-016-b12b(0.16.0 B12b)── 鍵の替え `Rekey` と照合の値 `secret.lookup`。`yumemi_016_b12b_test_ffi.mjs` が
// `node test/yumemi_016_b12b_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。DB は偽(DEK の表を Map で持ち、SQL は名で引く)。
// `rekey`:包み直しの前後で全部開く、頁と起床の上限、開けない行は飛ばして残す、どちらの鍵とも違う行は数えるだけ、previous が無ければ書かない
// `crash`:頁の途中で落ちた起床の後も全部開き、次の起床が残りを拾う。済んだ後の起床は何も書かない。同時の 2 本でも 1 行 1 回
// `cron`:framework の `cron.rekey` が生成の runtime の `run`・`statement` で回り、log の 1 行は数だけ
// `lambda`:Lambda の Target(Secrets Manager の偽)で包み直した DEK を Workers が今の鍵だけで開く
// `lookup`:label で値が変わり、同じ入力で同じ。読みの穴と ★ の `x.lookup` が同じ値。Workers と Lambda で同じ。claim の像は前のまま
import path from "node:path";
import { createHmac } from "node:crypto";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const built = path.join(root, "build/dev/javascript/yumemi/yumemi");
const load = (file) => import(pathToFileURL(path.join(built, file)).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

const { runtime } = await load("server/runtime.mjs");
const { sealedOwner, sealForOwner, openOut, rekeySeal, rekeyPageRows, rekeyPages } = await load("server/seal.mjs");
const cron = await load("server/cron.mjs");
const { forOwner } = await load("sealed_ffi.mjs");
const { hmac, lookup } = await load("secret_ffi.mjs");
const { targetOf } = await load("server/target/env.mjs");
const { lambda } = await load("server/target/lambda.mjs");

const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const kekA = b64(new Uint8Array(32).fill(7));
const kekB = b64(new Uint8Array(32).fill(9));
const seals = { chat: { name: "chat", kek: "KEK_A", previous: "KEK_A_PREV" } };
// 生成の `sql.mjs` の鍵(字は偽の DB が使わない ── 名で引く)
const SQL = Object.fromEntries(["get", "put", "rekey_page", "rekey_swap", "rekey_count"].map((name) => [`framework/seal_chat_${name}`, name]));
const owners = (n) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
const c = { tag: (value) => value?.tag, encode: (value) => value ?? null, unwrap: (value) => value };
const { run, statement } = runtime({ SQL, c, manualVerbs: { names: new Set() }, verbs: {}, roots: {}, actors: {}, seals });

/**
 * 偽の DB:DEK の表(持ち主 → {dek, key_id})。`crashAfter` を置くと、次の transaction はその数の文だけ書いて落ちる
 * (Postgres の transaction は全部か無しだが、行ごとの冪等を見るために、途中まで書いて落ちる最悪の形にする)
 */
function fakeDb(rows = new Map()) {
  const calls = [];
  const db = {
    rows,
    calls,
    crashAfter: null,
    async query(_sql, params, key) {
      calls.push({ key, params });
      switch (key) {
        case "framework/seal_chat_get": {
          const row = rows.get(params[0]);
          return row ? [{ dek: row.dek, key_id: row.key_id }] : [];
        }
        case "framework/seal_chat_put":
          if (rows.has(params[0])) return [];
          rows.set(params[0], { dek: params[1], key_id: params[2] });
          return [{ chat_id: params[0] }];
        case "framework/seal_chat_rekey_page": {
          const [keyId, limit, offset] = params;
          return [...rows.entries()]
            .filter(([, row]) => row.key_id === keyId)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .slice(offset, offset + limit)
            .map(([owner, row]) => ({ owner, dek: "\\x" + row.dek, key_id: row.key_id }));
        }
        case "framework/seal_chat_rekey_swap": {
          const [owner, dek, keyId, oldDek, oldKeyId] = params;
          const row = rows.get(owner);
          if (!row || row.dek !== oldDek || row.key_id !== oldKeyId) return [];
          rows.set(owner, { dek, key_id: keyId });
          return [{ chat_id: owner }];
        }
        case "framework/seal_chat_rekey_count": {
          const [current, previous] = params;
          const all = [...rows.values()];
          return [{ remaining: all.filter((r) => r.key_id !== current).length, unknown: all.filter((r) => r.key_id !== current && (previous === null || r.key_id !== previous)).length }];
        }
        default:
          throw new Error("unexpected query " + key);
      }
    },
    async transaction(operations) {
      calls.push({ key: "transaction", size: operations.length });
      const results = [];
      for (const [index, operation] of operations.entries()) {
        if (db.crashAfter !== null && index >= db.crashAfter) {
          db.crashAfter = null;
          throw Object.assign(new Error("connection lost"), { code: "08006" });
        }
        results.push(await db.query(operation.sql, operation.params, operation.key));
      }
      return results;
    },
  };
  return db;
}

const workers = (env) => targetOf(env);
const rejects = async (work) => {
  try {
    await work();
    return null;
  } catch (error) {
    return error ?? new Error("rejected without a value");
  }
};
/** 持ち主ごとに値を 1 つ封じる。返りは [持ち主, 行, 暗号文] の並び */
async function sealAll(t, db, list) {
  const values = [];
  for (const [index, owner] of list.entries()) {
    const row = `m${index + 1}`;
    values.push([owner, row, await sealForOwner({ SQL, db, t, seal: seals.chat, entity: "message", owner, row, request: forOwner("plain " + owner) })]);
  }
  return values;
}
/** 全部の値を開けた数(開けない値は数えない) */
async function openCount(t, db, values) {
  let opened = 0;
  for (const [owner, row, raw] of values) {
    const value = sealedOwner(raw, "chat", "message", owner, row);
    try {
      await openOut({ SQL, db, t, seals }, [value]);
      if (value.value === "plain " + owner) opened++;
    } catch {}
  }
  return opened;
}
const keyIds = (db) => [...db.rows.values()].map((row) => row.key_id);
const snapshot = (db) => JSON.stringify([...db.rows.entries()].sort());

// ── 包み直し ──────────────────────────────────────────────────────────────────
async function rekey() {
  const old = workers({ KEK_A: kekA });
  const rotated = workers({ KEK_A: kekB, KEK_A_PREV: kekA });
  const after = workers({ KEK_A: kekB });
  const db = fakeDb();
  const values = await sealAll(old, db, owners(25));
  const oldId = db.rows.get(owners(1)[0]).key_id;
  check("rekey: before rekeying, every value opens with the new KEK and previous", (await openCount(rotated, db, values)) === 25);
  // 1 回目の起床(頁 4 行 × 3 頁)
  const first = await rekeySeal({ db, run, statement, t: rotated, seal: seals.chat, pageRows: 4, pages: 3 });
  const newId = keyIds(db).find((id) => id !== oldId);
  check("rekey: one wake rewraps at most pages × rows (4 × 3) and reports what remains", first.rewrapped === 12 && first.failed === 0 && first.remaining === 13 && first.unknown === 0, first);
  check("rekey: the rewrapped rows carry the current KEK's key_id, the rest keep the old one", keyIds(db).filter((id) => id === newId).length === 12 && keyIds(db).filter((id) => id === oldId).length === 13);
  check("rekey: half way through, every value still opens (old rows with previous, new rows with the current KEK)", (await openCount(rotated, db, values)) === 25);
  check("rekey: half way through, without previous only the rewrapped rows open", (await openCount(after, db, values)) === 12);
  // 1 頁は読み 1 文と書きの transaction 1 つ
  const pages = db.calls.filter((call) => call.key === "framework/seal_chat_rekey_page").length;
  const transactions = db.calls.filter((call) => call.key === "transaction");
  check("rekey: each page is one read and one write transaction of one CAS per row", pages === 3 && transactions.length === 3 && transactions.every((call) => call.size === 4), { pages, transactions });
  const second = await rekeySeal({ db, run, statement, t: rotated, seal: seals.chat });
  check("rekey: the next wake picks up the rest", second.rewrapped === 13 && second.remaining === 0 && keyIds(db).every((id) => id === newId), second);
  check("rekey: after rekeying, every value opens with the current KEK alone (previous can be removed)", (await openCount(after, db, values)) === 25);
  // 済んだ後の起床は何も書かない
  const before = snapshot(db);
  const mark = db.calls.length;
  const third = await rekeySeal({ db, run, statement, t: rotated, seal: seals.chat });
  const late = db.calls.slice(mark).map((call) => call.key);
  check("rekey: a wake after all rows are rewrapped writes nothing (one empty page read and the count)", third.rewrapped === 0 && third.remaining === 0 && snapshot(db) === before && late.join(",") === "framework/seal_chat_rekey_page,framework/seal_chat_rekey_count", { third, late });
  // previous の秘密が無い・previous が今の鍵と同じ ── 頁を読まず書かない
  for (const [label, t] of [["no previous secret", after], ["previous equal to the KEK", workers({ KEK_A: kekB, KEK_A_PREV: kekB })]]) {
    const quiet = fakeDb(new Map(db.rows));
    const report = await rekeySeal({ db: quiet, run, statement, t, seal: seals.chat });
    check(`rekey: with ${label} nothing is read page by page or written`, report.rewrapped === 0 && quiet.calls.every((call) => call.key === "framework/seal_chat_rekey_count"), quiet.calls.map((call) => call.key));
  }
  const declaredNone = await rekeySeal({ db: fakeDb(new Map(db.rows)), run, statement, t: rotated, seal: { ...seals.chat, previous: null } });
  check("rekey: a seal declared without previous writes nothing", declaredNone.rewrapped === 0, declaredNone);
  // 開けない行(previous の key_id なのに包みが壊れた)は飛ばして残し、どちらの鍵とも違う行は数えるだけ
  const mixed = fakeDb();
  const mixedValues = await sealAll(old, mixed, owners(9));
  const [brokenOwner] = owners(3).slice(2);
  const broken = mixed.rows.get(brokenOwner);
  mixed.rows.set(brokenOwner, { ...broken, dek: broken.dek.slice(0, -2) + (broken.dek.endsWith("00") ? "01" : "00") });
  mixed.rows.set("ffffffff-0000-4000-8000-000000000000", { dek: "01" + "00".repeat(60), key_id: "sha256:" + "f".repeat(64) });
  const skipped = await rekeySeal({ db: mixed, run, statement, t: rotated, seal: seals.chat, pageRows: 2, pages: 10 });
  check("rekey: a row that does not unwrap is skipped (counted as failed) and the rows after it are still rewrapped", skipped.rewrapped === 8 && skipped.failed === 1 && skipped.remaining === 2 && skipped.unknown === 1, skipped);
  check("rekey: the skipped row keeps its old wrap, and a row of an unknown key_id is left as it was", mixed.rows.get(brokenOwner).key_id === oldId && mixed.rows.get("ffffffff-0000-4000-8000-000000000000").key_id === "sha256:" + "f".repeat(64));
  check("rekey: every other value opens with the current KEK alone", (await openCount(after, mixed, mixedValues)) === 8);
  const again = await rekeySeal({ db: mixed, run, statement, t: rotated, seal: seals.chat, pageRows: 2, pages: 10 });
  check("rekey: the next wake skips the broken row again and rewraps nothing", again.rewrapped === 0 && again.failed === 1 && again.remaining === 2, again);
  // 既定の上限
  check("rekey: the default limit is 100 rows × 10 pages per wake", rekeyPageRows === 100 && rekeyPages === 10);
  const missing = await rejects(() => rekeySeal({ db: fakeDb(), run, statement, t: workers({ KEK_A_PREV: kekA }), seal: seals.chat }));
  check("rekey: without the current KEK the job stops with 503 seal_kek_missing", missing?.code === "seal_kek_missing" && missing?.status === 503, missing?.code);
}

// ── 途中で落ちる・同時の 2 本 ─────────────────────────────────────────────────────
async function crash() {
  const old = workers({ KEK_A: kekA });
  const rotated = workers({ KEK_A: kekB, KEK_A_PREV: kekA });
  const after = workers({ KEK_A: kekB });
  const db = fakeDb();
  const values = await sealAll(old, db, owners(10));
  const oldId = db.rows.get(owners(1)[0]).key_id;
  // 2 頁目の transaction が 2 行書いたところで落ちる
  let transactions = 0;
  const transaction = db.transaction;
  db.transaction = async (operations) => {
    if (++transactions === 2) db.crashAfter = 2;
    return transaction(operations);
  };
  const error = await rejects(() => rekeySeal({ db, run, statement, t: rotated, seal: seals.chat, pageRows: 4, pages: 3 }));
  db.transaction = transaction;
  const moved = keyIds(db).filter((id) => id !== oldId).length;
  check("crash: the wake that fails half way through a page throws (the scheduled run shows the failure)", error?.message === "connection lost" && moved === 6, { error: error?.message, moved });
  check("crash: after the failed wake every value opens with the current KEK and previous", (await openCount(rotated, db, values)) === 10);
  const next = await rekeySeal({ db, run, statement, t: rotated, seal: seals.chat, pageRows: 4, pages: 3 });
  check("crash: the next wake rewraps the rest", next.rewrapped === 4 && next.remaining === 0, next);
  check("crash: every value then opens with the current KEK alone", (await openCount(after, db, values)) === 10);
  // 頁を読んでから書くまでに別の起床が先に包み直した行は CAS が 0 行で、潰さない(同時の 2 本は 1 行を 1 回だけ書く)
  const both = fakeDb();
  const bothValues = await sealAll(old, both, owners(30));
  const [one, two] = await Promise.all([
    rekeySeal({ db: both, run, statement, t: rotated, seal: seals.chat, pageRows: 5, pages: 10 }),
    rekeySeal({ db: both, run, statement, t: rotated, seal: seals.chat, pageRows: 5, pages: 10 }),
  ]);
  check("crash: two wakes at once rewrap each row once between them and every value opens with the current KEK alone", one.rewrapped + two.rewrapped === 30 && (await openCount(after, both, bothValues)) === 30, { one, two });
}

// ── framework の cron の仕事 ─────────────────────────────────────────────────────
async function cronJob() {
  const old = workers({ KEK_A: kekA });
  const db = fakeDb();
  const values = await sealAll(old, db, owners(3));
  const lines = [];
  const log = console.log;
  console.log = (line) => lines.push(String(line));
  let report;
  try {
    report = await cron.rekey({ seal: seals.chat, db, env: { KEK_A: kekB, KEK_A_PREV: kekA }, at: "2026-11-13T16:00:00.000Z", run, statement });
  } finally {
    console.log = log;
  }
  check("cron: cron.rekey takes an env, reads the KEKs through the Target and returns the counts", report?.rewrapped === 3 && report?.remaining === 0 && (await openCount(workers({ KEK_A: kekB }), db, values)) === 3, report);
  const line = lines.find((text) => text.includes("cron.rekey"));
  const parsed = line ? JSON.parse(line) : null;
  check("cron: one log line with the seal, the wake time and the counts only", JSON.stringify(parsed) === JSON.stringify({ yumemi: "cron.rekey", seal: "chat", at: "2026-11-13T16:00:00.000Z", rewrapped: 3, failed: 0, remaining: 0, unknown: 0 }), lines);
  const leaked = lines.some((text) => /sha256:|[0-9a-f]{40,}|plain /.test(text));
  check("cron: the log carries no key_id, wrap or plaintext", !leaked, lines);
}

// ── Lambda の Target ───────────────────────────────────────────────────────────
function lambdaOf(secrets) {
  const SECRET = "origin-secret-0123456789";
  const reads = [];
  const fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    if (init.headers["x-amz-target"] === "secretsmanager.GetSecretValue") {
      reads.push(body.SecretId);
      if (!(body.SecretId in secrets)) return new Response(JSON.stringify({ __type: "ResourceNotFoundException" }), { status: 400 });
      return new Response(JSON.stringify({ Name: body.SecretId, SecretString: secrets[body.SecretId] }), { status: 200 });
    }
    return new Response("{}", { status: 500 });
  };
  let target;
  const app = { async fetch(_request, t) { target = t; return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); }, async deliver() { return { retry: [] }; }, async scheduled() {} };
  const env = { AWS_ACCESS_KEY_ID: "ASIAEXAMPLE", AWS_SECRET_ACCESS_KEY: "aws-secret-example", AWS_SESSION_TOKEN: "tok", AWS_REGION: "ap-northeast-1", YUMEMI_ORIGIN_SECRET: SECRET, API_HOST: "www.example.com" };
  const handler = lambda(app, { env, secrets: Object.keys(secrets), fetch, now: () => Date.parse("2026-11-13T00:00:00Z"), awslambda: null });
  return {
    reads,
    async target() {
      await handler({
        version: "2.0", routeKey: "$default", rawPath: "/api/x", rawQueryString: "",
        headers: { host: "abc.lambda-url.ap-northeast-1.on.aws", "x-forwarded-host": "www.example.com", "x-yumemi-origin-secret": SECRET },
        requestContext: { http: { method: "GET", path: "/api/x", protocol: "HTTP/1.1", sourceIp: "203.0.113.1" }, domainName: "abc.lambda-url.ap-northeast-1.on.aws" },
        isBase64Encoded: false,
      }, {});
      return target;
    },
  };
}
async function lambdaTarget() {
  const db = fakeDb();
  const values = await sealAll(workers({ KEK_A: kekA }), db, owners(5));
  const shell = lambdaOf({ KEK_A: kekB, KEK_A_PREV: kekA });
  const t = await shell.target();
  const report = await rekeySeal({ db, run, statement, t, seal: seals.chat });
  check("lambda: rekeying on Lambda reads kek and previous from Secrets Manager", report.rewrapped === 5 && shell.reads.includes("KEK_A") && shell.reads.includes("KEK_A_PREV"), { report, reads: shell.reads });
  check("lambda: DEKs rewrapped on Lambda open on Workers with the current KEK alone", (await openCount(workers({ KEK_A: kekB }), db, values)) === 5);
  // Workers で包み直した表と Lambda で包み直した表は、同じ鍵の版になる
  const other = fakeDb();
  await sealAll(workers({ KEK_A: kekA }), other, owners(2));
  await rekeySeal({ db: other, run, statement, t: workers({ KEK_A: kekB, KEK_A_PREV: kekA }), seal: seals.chat });
  check("lambda: Workers and Lambda rewrap to the same key_id", keyIds(other)[0] === keyIds(db)[0]);
}

// ── 照合の値 ───────────────────────────────────────────────────────────────────
const HMAC_KEY = "s".repeat(40);
const expected = (label, value) => createHmac("sha256", HMAC_KEY).update("yumemi.lookup\n" + label + "\n" + value).digest("hex");
/** 読みの穴に置いた像(読みの 1 文の穴の 1 つ目)と、★ の `x.lookup` の値 */
async function viaRead(target, request) {
  const seen = [];
  const db = {
    async query(_sql, params, key) {
      seen.push({ key, params });
      throw Object.assign(new Error("stop"), { stop: true });
    },
  };
  const rt = runtime({
    SQL: { "customer_find/by_phone": "SELECT 1" },
    c,
    manualVerbs: { names: new Set() },
    verbs: {},
    roots: {},
    actors: {},
    claimLabel: "claim:",
    reads: { "customer_find/by_phone": { key: "customer_find/by_phone", args: [["secret", null]], out: ["list", null] } },
  });
  const ctx = rt.makeContext({ record: { name: "customer_find" }, db, target, at: "2026-11-13T00:00:00Z", seed: "s", env: {} });
  const error = await rejects(() => ctx.read("by_phone", request, "customer_find"));
  if (!error?.stop) throw error ?? new Error("the read did not reach the DB");
  return { hole: seen[0].params[0] };
}
async function lookupCheck() {
  const t = workers({ SECRET_HMAC: HMAC_KEY });
  const phone = "+819012345678";
  const a = (await viaRead(t, lookup(phone, "customer.phone"))).hole;
  const again = (await viaRead(t, lookup(phone, "customer.phone"))).hole;
  const b = (await viaRead(t, lookup(phone, "reservation.phone"))).hole;
  check("lookup: the same value and label give the same lookup value", a === again && /^[0-9a-f]{64}$/.test(a), a);
  check("lookup: another label gives another value for the same input", a !== b);
  check("lookup: the value is HMAC-SHA256(SECRET_HMAC, 'yumemi.lookup\\n' + label + '\\n' + value) in hex", a === expected("customer.phone", phone) && b === expected("reservation.phone", phone));
  check("lookup: another input under the same label gives another value", (await viaRead(t, lookup("+819012345679", "customer.phone"))).hole !== a);
  // claim の像(`secret.hmac`)は前と同じ ── label の無い値は claimLabel の像
  const claim = (await viaRead(t, hmac(phone))).hole;
  check("lookup: secret.hmac keeps the claim image (HMAC of claimLabel + value), different from any lookup value", claim === createHmac("sha256", HMAC_KEY).update("claim:" + phone).digest("hex") && claim !== a);
  // Workers の binding(`.get()`)と Lambda(Secrets Manager)で同じ
  const bound = workers({ SECRET_HMAC: { get: async () => HMAC_KEY } });
  const shell = lambdaOf({ SECRET_HMAC: HMAC_KEY });
  const onLambda = (await viaRead(await shell.target(), lookup(phone, "customer.phone"))).hole;
  check("lookup: Workers (plain secret and Secret Store binding) and Lambda (Secrets Manager) give the same value", (await viaRead(bound, lookup(phone, "customer.phone"))).hole === a && onLambda === a && shell.reads.includes("SECRET_HMAC"), { onLambda, reads: shell.reads });
  // label の形
  const bad = ["", "Customer.phone", "customer..phone", "customer.phone\n", "a b", ".x"].filter((label) => {
    try {
      lookup(phone, label);
      return true;
    } catch {
      return false;
    }
  });
  check("lookup: a label that is not dotted [a-z][a-z0-9_]* words throws", bad.length === 0, bad);
  check("lookup: the request cannot be serialized (no plaintext in JSON)", (() => { try { JSON.stringify(lookup(phone, "customer.phone")); return false; } catch { return true; } })());
  const missing = await rejects(() => viaRead(workers({}), lookup(phone, "customer.phone")));
  check("lookup: without SECRET_HMAC the read stops and the plaintext is not in the error", missing && !String(missing.message).includes(phone), missing?.message);
}

/** ★ の verb が `x.lookup` で作る値と読みの穴の値 */
async function starLookup() {
  const t = workers({ SECRET_HMAC: HMAC_KEY });
  const phone = "+819012345678";
  const hole = (await viaRead(t, lookup(phone, "customer.phone"))).hole;
  let made = null;
  const rt = runtime({
    SQL: {},
    c,
    manualVerbs: { names: new Set(["create_manual_customer"]), async stage(_name, input, x) { made = await x.lookup("customer.phone", input); } },
    verbs: {},
    roots: {},
    actors: {},
  });
  const ctx = rt.makeContext({ record: { name: "customer_add" }, db: fakeDb(), target: t, at: "2026-11-13T00:00:00Z", seed: "s", env: {} });
  await ctx.stage("create_manual_customer", phone);
  check("star: x.lookup(label, value) in a hand-written verb gives the same value as the read hole", made === hole && made === expected("customer.phone", phone), made);
}

const which = process.argv[2];
const table = { rekey, crash, cron: cronJob, lambda: lambdaTarget, lookup: lookupCheck, star: starLookup };
try {
  if (!table[which]) throw new Error("unknown check " + which);
  await table[which]();
} catch (error) {
  out.push(`NG ${which} threw ${String(error?.stack ?? error).slice(0, 600)}`);
}
console.log(out.join("\n"));
