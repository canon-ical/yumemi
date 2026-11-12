// yumemi-016-b12a(0.16.0 B12a)── `Sealed` の持ち主ごとの鍵・AAD・開く口。`yumemi_016_b12a_test_ffi.mjs` が
// `node test/yumemi_016_b12a_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。DB は偽(DEK の表を Map で持つ)。
// `owner`:持ち主ごとに DEK が別、同じ持ち主は 1 本を使い回す、競りに負けた側は入った行を読み直す。暗号文の形(版・nonce・tag)
// `aad`:Entity・持ち主・行の鍵のどれを替えた暗号文も開かない(閉じたまま投げる)
// `allow`:runtime の `invoke` は読みの Service で allow の句が通ったときだけ開く。句が無い・書きの Service・業務の失敗は閉じたまま
// `previous`:今の KEK と違う key_id の DEK は previous の鍵で開く。previous が無ければ開かない。新しい DEK は今の KEK で包む
// `lambda`:Lambda の Target(Secrets Manager の偽)でも同じに封じて開け、Workers の Target が封じた値を Lambda が開く
// `fixed`:今の形の固定の暗号文(`test/fixtures/seal_b12a.json`、musearch chat_do.mjs の AAD で別に作った)を開く
// `kek`:KEK は Target の `secret` だけで読む(env を直に読まない)。無い KEK は 503 で DEK を作らない
import path from "node:path";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const built = path.join(root, "build/dev/javascript/yumemi/yumemi");
const load = (file) => import(pathToFileURL(path.join(built, file)).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);

const { runtime } = await load("server/runtime.mjs");
const { sealedOwner, sealForOwner, openOut, SealedValue, canonicalKey } = await load("server/seal.mjs");
const { forOwner } = await load("sealed_ffi.mjs");
const { targetOf } = await load("server/target/env.mjs");
const { lambda } = await load("server/target/lambda.mjs");
const step = await load("step.mjs");

const fixture = JSON.parse(fs.readFileSync(path.join(root, "test/fixtures/seal_b12a.json"), "utf8"));
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const kekA = b64(new Uint8Array(32).fill(7));
const kekB = b64(new Uint8Array(32).fill(9));
const SQL = { "framework/seal_chat_get": "G", "framework/seal_chat_put": "P", "verb/create_message": "V", "framework/audit": "A" };
const seals = { chat: { name: "chat", kek: "KEK_A", previous: "KEK_A_PREV" } };
const CHAT1 = "11111111-1111-4111-8111-111111111111";
const CHAT2 = "22222222-2222-4222-8222-222222222222";

/** 偽の DB:DEK の表(持ち主 → {dek, key_id})と、問い合わせの名の並び */
function fakeDb(rows = new Map(), { loseRace = false } = {}) {
  const calls = [];
  return {
    rows,
    calls,
    async query(_sql, params, key) {
      calls.push({ key, params });
      if (key === "framework/seal_chat_get") {
        const row = rows.get(params[0]);
        return row ? [{ dek: row.dek, key_id: row.key_id }] : [];
      }
      if (key === "framework/seal_chat_put") {
        if (loseRace) {
          // 同時のもう 1 本が先に入れた行(別の DEK)
          rows.set(params[0], loseRace);
          return [];
        }
        if (rows.has(params[0])) return [];
        rows.set(params[0], { dek: params[1], key_id: params[2] });
        return [{ chat_id: params[0] }];
      }
      throw new Error("unexpected query " + key);
    },
    async transaction(operations) {
      calls.push({ key: "transaction", operations });
      return operations.map(() => []);
    },
  };
}

const workers = (env) => targetOf(env);
const encode = (value) => (value instanceof SealedValue ? value.value : value);
async function sealed(t, db, owner, row, plain, entity = "message") {
  return sealForOwner({ SQL, db, t, seal: seals.chat, entity, owner, row, request: forOwner(plain) });
}
async function opened(t, db, raw, owner, row, entity = "message") {
  const value = sealedOwner(raw, "chat", entity, owner, row);
  await openOut({ SQL, db, t, seals }, [value]);
  return value.value;
}
const rejects = async (run) => {
  try {
    await run();
    return null;
  } catch (error) {
    return error ?? new Error("rejected without a value");
  }
};

// ── 持ち主ごとの DEK ────────────────────────────────────────────────────────────
async function owner() {
  const t = workers({ KEK_A: kekA });
  const db = fakeDb();
  const one = await sealed(t, db, CHAT1, "m1", "hello");
  const two = await sealed(t, db, CHAT1, "m2", "again");
  const other = await sealed(t, db, CHAT2, "m3", "hello");
  const puts = db.calls.filter((c) => c.key === "framework/seal_chat_put");
  check("owner: the first value of an owner makes its DEK row once, the next value of the same owner reuses it", puts.length === 2 && puts[0].params[0] === CHAT1 && puts[1].params[0] === CHAT2, puts.map((p) => p.params[0]));
  check("owner: each owner has its own DEK (the wrapped DEKs differ) wrapped under the current KEK", db.rows.get(CHAT1).dek !== db.rows.get(CHAT2).dek && db.rows.get(CHAT1).key_id === db.rows.get(CHAT2).key_id && /^sha256:[0-9a-f]{64}$/.test(db.rows.get(CHAT1).key_id), [...db.rows.values()]);
  const bytes = Buffer.from(one, "hex");
  check("owner: the value's form is version 1 byte + nonce 12 + cipher and tag 16 (the same as sealed_ffi.mjs)", bytes[0] === 1 && bytes.length === 13 + Buffer.byteLength("hello") + 16, { first: bytes[0], length: bytes.length });
  check("owner: the same plaintext of 2 owners seals to different bytes", one !== other);
  check("owner: each value opens under its own owner", (await opened(t, db, one, CHAT1, "m1")) === "hello" && (await opened(t, db, two, CHAT1, "m2")) === "again" && (await opened(t, db, other, CHAT2, "m3")) === "hello");
  // 別の持ち主の DEK では開かない(AAD の持ち主を合わせても、鍵が違う)
  const foreign = await rejects(() => opened(t, db, one, CHAT2, "m1"));
  check("owner: a value of one owner does not open under another owner's DEK", foreign?.code === "sealed_open", foreign?.code);
  // 競りに負けた側:put が 0 行なら、入った行の DEK で封じる(負けた側の DEK で封じた値が開かなくなるのを避ける)
  const winner = new Map();
  const seed = fakeDb(winner);
  await sealed(t, seed, CHAT1, "seed", "x");
  const won = winner.get(CHAT1);
  const racing = fakeDb(new Map(), { loseRace: won });
  const raced = await sealed(t, racing, CHAT1, "m9", "raced");
  check("owner: losing the insert race re-reads the winner's row and seals with the winner's DEK", (await opened(t, seed, raced, CHAT1, "m9")) === "raced" && racing.calls.filter((c) => c.key === "framework/seal_chat_get").length === 2, racing.calls.map((c) => c.key));
  // 鍵・平文を例外に載せない
  const missing = await rejects(() => opened(t, fakeDb(), one, CHAT1, "m1"));
  check("owner: an owner without a DEK row does not open, and the error carries only the code", missing?.code === "sealed_open" && !String(missing?.message).includes("hello"), missing?.message);
}

// ── AAD ────────────────────────────────────────────────────────────────────────
async function aad() {
  const t = workers({ KEK_A: kekA });
  const db = fakeDb();
  const raw = await sealed(t, db, CHAT1, "m1", "secret body");
  check("aad: the right Entity, owner and row open", (await opened(t, db, raw, CHAT1, "m1")) === "secret body");
  const row = await rejects(() => opened(t, db, raw, CHAT1, "m2"));
  check("aad: the value moved to another row does not open", row?.code === "sealed_open", row?.code);
  const entity = await rejects(() => opened(t, db, raw, CHAT1, "m1", "note"));
  check("aad: the value moved to another Entity does not open", entity?.code === "sealed_open", entity?.code);
  // 持ち主の DEK を CHAT2 にも同じ包みで写しても(包みの AAD に持ち主が入るので)開かない
  db.rows.set(CHAT2, db.rows.get(CHAT1));
  const owner = await rejects(() => opened(t, db, raw, CHAT2, "m1"));
  check("aad: a DEK row copied to another owner does not unwrap", owner?.code === "sealed_open", owner?.code);
  const bad = Buffer.from(raw, "hex");
  bad[0] = 2;
  const version = await rejects(() => opened(t, db, bad.toString("hex"), CHAT1, "m1"));
  check("aad: an unknown version byte does not open", version?.code === "sealed_version", version?.code);
  check("aad: bytea from the driver (Uint8Array) and the JSON form (\\x hex) both open", (await opened(t, db, new Uint8Array(Buffer.from(raw, "hex")), CHAT1, "m1")) === "secret body" && (await opened(t, db, "\\x" + raw, CHAT1, "m1")) === "secret body");
}

// ── 開く口は allow が通った読みだけ ──────────────────────────────────────────────
class Out {
  constructor(body, label) {
    this.body = body;
    this.label = label;
  }
}
class Root {
  constructor(...values) {
    this.values = values;
  }
}
const c = {
  tag: (value) => value?.tag,
  checked: (value) => value,
  time: { datetime: (value) => value },
  encode: (value) => (value && typeof value === "object" && "key" in value ? value.key : value ?? null),
  unwrap: (value) => value,
  party: { parse: (raw) => raw },
};
function invoker({ effect = "read", logic } = {}) {
  const rt = runtime({ SQL, c, manualVerbs: { names: new Set() }, verbs: {}, roots: {}, actors: {}, seals });
  const record = (name) => ({ name, module: { effect: { tag: effect }, logic, service: { allow: [] } }, root: { Root } });
  return { rt, record };
}
async function allow() {
  const t = workers({ KEK_A: kekA });
  const db = fakeDb();
  const raw = await sealed(t, db, CHAT1, "m1", "for the party");
  const fresh = () => sealedOwner(raw, "chat", "message", CHAT1, "m1");
  const run = async ({ effect = "read", clauses, failing = false }) => {
    const value = fresh();
    const logic = () => (failing ? step.fail("no") : step.done(new Out(value, "x")));
    const { rt, record } = invoker({ effect, logic });
    const outcome = await rt.invoke({ record: record("message_read"), db, target: t, clauses, resolved: null, at: "2026-11-13T00:00:00Z", seed: "s", args: null });
    return { outcome, value };
  };
  const passed = await run({ clauses: [{ phases: null, owner: "no_owner" }] });
  check("allow: a read Service whose allow passed opens the value (the response field is the plaintext)", passed.outcome instanceof step.Done && encode(passed.outcome[0].body) === "for the party", passed.value.value);
  const none = await run({ clauses: [] });
  check("allow: a read with no allow clause returns the value closed (the response field is null)", none.outcome instanceof step.Done && none.value.value === null && JSON.stringify({ body: none.value }) === '{"body":{"value":null}}');
  const absent = await run({ clauses: undefined });
  check("allow: an invoke without clauses (not through a gate) returns the value closed", absent.value.value === null);
  const write = await run({ effect: "write", clauses: [{ phases: null, owner: "no_owner" }] });
  check("allow: a write Service does not open the value it returns", write.value.value === null);
  const failed = await run({ clauses: [{ phases: null, owner: "no_owner" }], failing: true });
  check("allow: a business failure opens nothing", failed.outcome instanceof step.Fail && failed.value.value === null);
  // 応答の写し(framework の codec の encode)── 閉じた値は null、開いた値は平文
  const { codec } = await load("server/codec.mjs");
  const { Some, None } = await load("../../gleam_stdlib/gleam/option.mjs");
  const { List } = await load("../gleam.mjs");
  const real = codec({ scalar: {}, integerKeys: new Set(), Some, None, List, time: {} });
  check("allow: the framework codec encodes a closed value as null and an opened value as its plaintext", JSON.stringify(real.encode({ body: none.value })) === '{"body":null}' && JSON.stringify(real.encode({ body: passed.value })) === '{"body":"for the party"}', [real.encode({ body: none.value }), real.encode({ body: passed.value })]);
  // ★ の読み(runtime の外)で得た値は開かない:sealedOwner の値に開く口は無く、encode は null
  const hookValue = fresh();
  check("allow: a value read outside invoke stays closed (no open function is exported to Gleam; the value's only field is null)", hookValue.value === null && Object.keys(hookValue).join(",") === "value");
  // seals の無い spec(宣言しない app)は開く段を通らない ── DB を引かない
  const plainRt = runtime({ SQL, c, manualVerbs: { names: new Set() }, verbs: {}, roots: {}, actors: {} });
  const quiet = fakeDb();
  const v = fresh();
  await plainRt.invoke({ record: { name: "message_read", module: { effect: { tag: "read" }, logic: () => step.done(new Out(v, "x")), service: { allow: [] } }, root: { Root } }, db: quiet, target: t, clauses: [{ phases: null, owner: "no_owner" }], resolved: null, at: "2026-11-13T00:00:00Z", seed: "s", args: null });
  check("allow: a spec without seals never opens and never reads the DEK table", v.value === null && quiet.calls.length === 0, quiet.calls);
}

// ── 書きの段:verb の穴 `owner_sealed` ─────────────────────────────────────────
async function stage() {
  const t = workers({ KEK_A: kekA });
  const db = fakeDb();
  const verbs = {
    // 生成の `gen/runtime.mjs` の create_message と同じ形(fixture gen/fixtures/seals)。本文の穴は id の後に封じる
    create_message: { key: "verb/create_message", tuple: false, params: [["owner_sealed", "body", ["chat", "message", "chat", "uuid", "uuid"]], ["id"], ["f", "chat", null]] },
    create_chat_note: { key: "verb/create_message", tuple: false, params: [["id"], ["owner_sealed", "body", ["chat", "chat", null, "uuid", "uuid"]]] },
  };
  const rt = runtime({ SQL, c, manualVerbs: { names: new Set() }, verbs, roots: {}, actors: {}, seals });
  const ctx = rt.makeContext({ record: { name: "message_send" }, db, target: t, at: "2026-11-13T00:00:00Z", seed: "seed-1", env: {} });
  await ctx.stage("create_message", { chat: { key: CHAT1 }, body: forOwner("staged body") });
  const op = ctx.pending.find((o) => o.key === "verb/create_message");
  const [hexBody, id, chat] = op.params;
  check("stage: the owner_sealed hole is the sealed hex, sealed after the row id is known (even when the hole comes first)", typeof hexBody === "string" && /^01[0-9a-f]+$/.test(hexBody) && typeof id === "string" && chat === CHAT1, op.params);
  check("stage: the staged value opens with AAD message / the chat key / the new row id", (await opened(t, db, hexBody, CHAT1, id)) === "staged body");
  check("stage: the DEK row is written outside the write transaction (autocommit), not in the pending statements", db.calls.some((c) => c.key === "framework/seal_chat_put") && !ctx.pending.some((o) => String(o.key).startsWith("framework/seal_")));
  await ctx.stage("create_chat_note", { body: forOwner("self owned") });
  const self = ctx.pending.filter((o) => o.key === "verb/create_message")[1];
  check("stage: an Entity that owns itself seals under its own row id", (await opened(t, db, self.params[1], self.params[0], self.params[0], "chat")) === "self owned", self.params);
  const noKek = runtime({ SQL, c, manualVerbs: { names: new Set() }, verbs, roots: {}, actors: {}, seals });
  const emptyDb = fakeDb();
  const ctx2 = noKek.makeContext({ record: { name: "message_send" }, db: emptyDb, target: workers({}), at: "2026-11-13T00:00:00Z", seed: "seed-2", env: {} });
  const error = await rejects(() => ctx2.stage("create_message", { chat: { key: CHAT1 }, body: forOwner("x") }));
  check("kek: without the KEK the write stops with 503 seal_kek_missing and makes no DEK row", error?.code === "seal_kek_missing" && error?.status === 503 && !emptyDb.calls.some((c) => c.key === "framework/seal_chat_put"), { code: error?.code, calls: emptyDb.calls.map((c) => c.key) });
}

// ── 持ち主・行の鍵を DB の返す字に揃える(r2、ゲート 2 の P0-1)──────────────────────
/** uuid の列の偽の DB(musearch の `framework.chat_key`):引きは大文字と小文字を区別せず、行は小文字の字で持つ */
function uuidColumnDb() {
  const db = fakeDb();
  const query = db.query;
  db.query = (sql, params, key) => query(sql, [String(params[0]).toLowerCase(), ...params.slice(1)], key);
  return db;
}
async function canonical() {
  const t = workers({ KEK_A: kekA });
  const UPPER = "ABCDEF12-3456-4ABC-8DEF-0123456789AB";
  const lower = UPPER.toLowerCase();
  const verbs = { create_message: { key: "verb/create_message", tuple: false, params: [["id"], ["f", "chat", null], ["owner_sealed", "body", ["chat", "message", "chat", "uuid", "uuid"]]] } };
  for (const [label, makeDb] of [["text column", () => fakeDb()], ["uuid column", uuidColumnDb]]) {
    const db = makeDb();
    const rt = runtime({ SQL, c, manualVerbs: { names: new Set() }, verbs, roots: {}, actors: {}, seals });
    const ctx = rt.makeContext({ record: { name: "message_send" }, db, target: t, at: "2026-11-13T00:00:00Z", seed: "seed-case", env: {} });
    // 最初の封じが大文字の uuid、次が小文字(柏木の probe_poison と同じ順)
    await ctx.stage("create_message", { chat: { key: UPPER }, body: forOwner("first upper") });
    await ctx.stage("create_message", { chat: { key: lower }, body: forOwner("then lower") });
    const [up, low] = ctx.pending.filter((o) => o.key === "verb/create_message");
    check(`canonical (${label}): the DEK row is keyed by the lowercase chat id, one row for both spellings`, db.rows.size === 1 && db.rows.has(lower), [...db.rows.keys()]);
    check(`canonical (${label}): the chat column still gets the input text (the DB casts it to uuid)`, up.params[1] === UPPER && low.params[1] === lower);
    // 読みの decoder は DB の返す字(小文字)で AAD を組む
    const open = (raw, row) => opened(t, db, raw, lower, row).catch((error) => `threw ${error?.code ?? error}`);
    const first = await open(up.params[2], up.params[0]);
    check(`canonical (${label}): a value written with an uppercase uuid opens with the lowercase row text`, first === "first upper", first);
    const second = await open(low.params[2], low.params[0]);
    check(`canonical (${label}): a later lowercase write opens with the same DEK`, second === "then lower", second);
    // 1 つの読みで両方の行を返しても開く(悪い行が 1 つで全体が 503 にならない)
    const both = [sealedOwner(up.params[2], "chat", "message", lower, up.params[0]), sealedOwner(low.params[2], "chat", "message", lower, low.params[0])];
    await openOut({ SQL, db, t, seals }, both);
    check(`canonical (${label}): one read returning both rows opens both`, both[0].value === "first upper" && both[1].value === "then lower");
  }
  // 古い token(列の型が無い)は字のまま ── 今の小文字の暗号文はそのまま開く
  const plainVerbs = { create_message: { key: "verb/create_message", tuple: false, params: [["id"], ["f", "chat", null], ["owner_sealed", "body", ["chat", "message", "chat"]]] } };
  const db = fakeDb();
  const rt = runtime({ SQL, c, manualVerbs: { names: new Set() }, verbs: plainVerbs, roots: {}, actors: {}, seals });
  const ctx = rt.makeContext({ record: { name: "message_send" }, db, target: t, at: "2026-11-13T00:00:00Z", seed: "seed-old", env: {} });
  await ctx.stage("create_message", { chat: { key: CHAT2 }, body: forOwner("lowercase as before") });
  const op = ctx.pending.find((o) => o.key === "verb/create_message");
  check("canonical: a lowercase uuid seals and opens as before", (await opened(t, db, op.params[2], CHAT2, op.params[0])) === "lowercase as before" && db.rows.has(CHAT2));
  const t2 = workers({ KEK_A: fixture.kek });
  const fixedDb = fakeDb(new Map([[fixture.owner, { dek: fixture.dek, key_id: fixture.key_id }]]));
  check("canonical: the committed fixture owner is already canonical (lowercase), so the fixed ciphertext keeps opening", canonicalKey("uuid", fixture.owner) === fixture.owner && (await opened(t2, fixedDb, fixture.body, fixture.owner, fixture.row, fixture.entity)) === fixture.plain);
  // 型ごとの字
  const cases = [
    ["uuid", UPPER, lower],
    ["uuid", `{${UPPER}}`, lower],
    ["uuid", UPPER.replace(/-/g, ""), lower],
    ["uuid", "not-a-uuid", "not-a-uuid"],
    ["integer", "-0", "0"],
    ["integer", "+7", "7"],
    ["integer", 42, "42"],
    ["integer", "x7", "x7"],
    ["text", "AbC", "AbC"],
    [undefined, "AbC", "AbC"],
  ];
  const wrong = cases.filter(([kind, raw, want]) => canonicalKey(kind, raw) !== want).map(([kind, raw, want]) => ({ kind, raw, want, got: canonicalKey(kind, raw) }));
  check("canonical: canonicalKey lowercases uuid, writes integers in decimal, and leaves text as typed", wrong.length === 0, wrong);
}

// ── previous の鍵 ──────────────────────────────────────────────────────────────
async function previous() {
  const old = workers({ KEK_A: kekA });
  const db = fakeDb();
  const raw = await sealed(old, db, CHAT1, "m1", "before rotation");
  const oldKeyId = db.rows.get(CHAT1).key_id;
  const rotated = workers({ KEK_A: kekB, KEK_A_PREV: kekA });
  check("previous: after the KEK is replaced, a DEK wrapped by the old KEK opens with previous", (await opened(rotated, db, raw, CHAT1, "m1")) === "before rotation");
  const gone = await rejects(() => opened(workers({ KEK_A: kekB }), db, raw, CHAT1, "m1"));
  check("previous: without previous it does not open (key_id_mismatch, 503)", gone?.code === "key_id_mismatch" && gone?.status === 503, gone?.code);
  await sealed(rotated, db, CHAT2, "m2", "after rotation");
  check("previous: a new DEK is wrapped by the current KEK, not by previous", db.rows.get(CHAT2).key_id !== oldKeyId && db.rows.get(CHAT1).key_id === oldKeyId);
  // 既にある DEK(古い鍵で包んだ)にも今の KEK の下で値を足せる(包み直しは B12b)
  const more = await sealed(rotated, db, CHAT1, "m3", "added later");
  check("previous: an owner whose DEK is wrapped by previous still seals new values with that DEK", (await opened(rotated, db, more, CHAT1, "m3")) === "added later" && db.rows.get(CHAT1).key_id === oldKeyId);
}

// ── Lambda の Target(Secrets Manager の偽)─────────────────────────────────────
async function lambdaTarget() {
  const SECRET = "origin-secret-0123456789";
  const secrets = { KEK_A: kekB, KEK_A_PREV: kekA };
  const reads = [];
  const fetch = async (_url, init) => {
    const target = init.headers["x-amz-target"];
    const body = JSON.parse(init.body);
    if (target === "secretsmanager.GetSecretValue") {
      reads.push(body.SecretId);
      if (!(body.SecretId in secrets)) return new Response(JSON.stringify({ __type: "ResourceNotFoundException" }), { status: 400 });
      return new Response(JSON.stringify({ Name: body.SecretId, SecretString: secrets[body.SecretId] }), { status: 200 });
    }
    return new Response("{}", { status: 500 });
  };
  let t;
  const app = { async fetch(_request, target) { t = target; return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); }, async deliver() { return { retry: [] }; }, async scheduled() {} };
  const env = { AWS_ACCESS_KEY_ID: "ASIAEXAMPLE", AWS_SECRET_ACCESS_KEY: "aws-secret-example", AWS_SESSION_TOKEN: "tok", AWS_REGION: "ap-northeast-1", YUMEMI_ORIGIN_SECRET: SECRET, API_HOST: "www.example.com" };
  const handler = lambda(app, { env, secrets: ["KEK_A", "KEK_A_PREV"], fetch, now: () => Date.parse("2026-11-13T00:00:00Z"), awslambda: null });
  await handler({
    version: "2.0", routeKey: "$default", rawPath: "/api/x", rawQueryString: "",
    headers: { host: "abc.lambda-url.ap-northeast-1.on.aws", "x-forwarded-host": "www.example.com", "x-yumemi-origin-secret": SECRET },
    requestContext: { http: { method: "GET", path: "/api/x", protocol: "HTTP/1.1", sourceIp: "203.0.113.1" }, domainName: "abc.lambda-url.ap-northeast-1.on.aws" },
    isBase64Encoded: false,
  }, {});
  check("lambda: the Lambda handler gave a Target", typeof t?.secret === "function");
  const db = fakeDb();
  const sealedOnLambda = await sealed(t, db, CHAT1, "m1", "on lambda");
  check("lambda: the KEK is read from Secrets Manager through secret(kek), and the value opens", reads.includes("KEK_A") && (await opened(t, db, sealedOnLambda, CHAT1, "m1")) === "on lambda", reads);
  const same = workers({ KEK_A: kekB });
  check("lambda: a value sealed on Lambda opens on Workers with the same KEK value", (await opened(same, db, sealedOnLambda, CHAT1, "m1")) === "on lambda");
  const wdb = fakeDb();
  const onWorkers = await sealed(workers({ KEK_A: kekA }), wdb, CHAT2, "m2", "on workers");
  check("lambda: a value sealed on Workers under the old KEK opens on Lambda with previous from Secrets Manager", (await opened(t, wdb, onWorkers, CHAT2, "m2")) === "on workers" && reads.includes("KEK_A_PREV"), reads);
  // Workers の binding(`.get()` の秘密)も同じ
  const bound = workers({ KEK_A: { get: async () => kekB } });
  check("lambda: a Workers secret binding with get() reads the same KEK", (await opened(bound, db, sealedOnLambda, CHAT1, "m1")) === "on lambda");
}

// ── 今の形の固定の暗号文 ────────────────────────────────────────────────────────
async function fixed() {
  const t = workers({ KEK_A: fixture.kek });
  const db = fakeDb(new Map([[fixture.owner, { dek: fixture.dek, key_id: fixture.key_id }]]));
  const plain = await opened(t, db, fixture.body, fixture.owner, fixture.row, fixture.entity);
  check("fixed: the fixed ciphertext of the current form (musearch chat_do.mjs AAD) opens to its plaintext", plain === fixture.plain, plain);
  const bytes = Buffer.from(fixture.body.slice(2), "hex");
  check("fixed: the fixture is the form of sealed_ffi.mjs (version 1, nonce 12, tag 16)", bytes[0] === 1 && bytes.length === 13 + Buffer.byteLength(fixture.plain) + 16);
  const moved = await rejects(() => opened(t, db, fixture.body, fixture.owner, fixture.owner, fixture.entity));
  check("fixed: the fixed ciphertext moved to another row does not open", moved?.code === "sealed_open");
}

// ── KEK は secret だけ ──────────────────────────────────────────────────────────
async function kek() {
  const source = fs.readFileSync(path.join(root, "src/yumemi/server/seal.mjs"), "utf8").replace(/\/\/.*$/gm, "");
  check("kek: seal.mjs reads the KEK only through the Target's secret (no env, no binding)", !/\benv\b/.test(source) && !/process\./.test(source) && /t\.secret\(/.test(source));
  const asked = [];
  const t = { secret: async (name) => { asked.push(name); return name === "KEK_A" ? kekA : null; } };
  const db = fakeDb();
  const raw = await sealed(t, db, CHAT1, "m1", "x");
  await opened(t, db, raw, CHAT1, "m1");
  check("kek: the names asked are the declared kek (and previous only when the key_id differs)", asked.every((name) => name === "KEK_A"), asked);
  const bad = await rejects(() => sealed({ secret: async () => b64(new Uint8Array(16)) }, fakeDb(), CHAT1, "m1", "x"));
  check("kek: a KEK that is not 32 bytes stops with 503 seal_kek_invalid", bad?.code === "seal_kek_invalid" && bad?.status === 503, bad?.code);
}

const which = process.argv[2];
const table = { owner, aad, allow, stage, previous, lambda: lambdaTarget, fixed, kek, canonical };
try {
  if (!table[which]) throw new Error("unknown check " + which);
  await table[which]();
} catch (error) {
  out.push(`NG ${which} threw ${String(error?.stack ?? error).slice(0, 600)}`);
}
console.log(out.join("\n"));
