// yumemi-016-b15a(0.16.0 B15a)── 入口の Args の読み(`http.mjs` の `decodeArg`)を子の node で回す。
// `yumemi_016_b15a_test_ffi.mjs` が `node test/yumemi_016_b15a_check.mjs <which>` で走らせ、1 行 1 件の ok / NG を出す。
// `empty`:`EmptyIsNone` の有無で `''` の読みが分かれる(宣言の無い Service は今までどおり Some(''))。
// `live`:画面の送り(`front/interactive.mjs`)が record の欄を JSON の本文として送る(POST の本文。GET の query は未対応、results の「live」の節)。
// `record`:入れ子の record(`Option`・`List`・入れ子の record を中に持つ)が組め、読めない欄の `field` に欄の道が入る。
//   POST の本文と GET の query の両方。
const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));

const { http } = await import("../build/dev/javascript/yumemi/yumemi/server/http.mjs");

class Ok { constructor(value) { this[0] = value; } }
class Er { constructor(value) { this[0] = value; } }
class None {}
class Some { constructor(value) { this[0] = value; } }
class Args { constructor(...fields) { this.fields = fields; } }
class Meta { constructor(tags, memo, inner, size) { this.tags = tags; this.memo = memo; this.inner = inner; this.size = size; } }
class Inner { constructor(on, note, label) { this.on = on; this.note = note; this.label = label; } }
const c = {
  tag: (value) => value?.tag, None, Some, toList: (items) => items,
  // 生成の codec と同じく、値型の parse が落ちると値型の名を `field` に入れて投げる
  checked: (value) => value, scalar: {},
  parse: (scalar, value) => {
    if (value === "bad") throw Object.assign(new Error("invalid_argument"), { status: 400, field: scalar });
    return value;
  },
  encode: (value) => value ?? null,
};

const path = "service/note_create";
const inner = ["record", path, "Inner", [["on", ["bool"]], ["note", ["option", ["text"]]], ["label", ["option", ["scalar", "label"]]]]];
const meta = ["record", path, "Meta", [["tags", ["list", ["text"]]], ["memo", ["option", ["text"]]], ["inner", inner], ["size", ["integer"]]]];
const args = {
  note_create: [["note", ["option", ["text"]]], ["meta", meta], ["extra", ["option", meta]], ["many", ["list", inner]]],
  note_plain: [["note", ["option", ["text"]]], ["meta", meta], ["extra", ["option", meta]], ["many", ["list", inner]]],
};
const modules = { [path]: { Meta, Inner } };

const build = (emptyIsNone) => http({
  c, registry: [], attached: [], Ok, Error: Er, hosts: {}, runtime: {}, roles: {}, ports: {}, accepted: {}, args, modules,
  ...(emptyIsNone ? { emptyIsNone } : {}),
});

async function run(h, name, request) {
  const s = { request, url: new URL(request.url), env: {}, trace: [], setCookies: [], pathArgs: {},
    record: { name, module: { Args } } };
  const outcome = await h.decode(s);
  if (outcome instanceof Ok) return { status: 200, args: s.args.fields };
  const response = outcome[0];
  return { status: response.status, body: JSON.parse(await response.text()) };
}
const post = (h, name, body) => run(h, name, new Request("https://api.test/api/notes", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const get = (h, name, query) => run(h, name, new Request("https://api.test/api/notes?" + new URLSearchParams(query)));

const good = { tags: ["a", "b"], memo: "m", inner: { on: true, note: "n" }, size: 3 };
const isNone = (value) => value instanceof None;
const isSome = (value, inside) => value instanceof Some && value[0] === inside;

async function empty() {
  const h = build(["note_create"]);
  const blank = { tags: [], memo: "", inner: { on: false, note: "" }, size: 0 };
  let got = await post(h, "note_create", { note: "", meta: blank, extra: "", many: [] });
  check("declared: '' in a top-level Option is None", got.status === 200 && isNone(got.args[0]), got);
  check("declared: '' in an Option field of a record is None", got.status === 200 && isNone(got.args[1].memo), got);
  check("declared: '' in an Option field of a nested record is None", got.status === 200 && isNone(got.args[1].inner.note), got);
  check("declared: '' in Option(record) is None", got.status === 200 && isNone(got.args[2]), got);
  got = await post(h, "note_create", { note: "x", meta: good, many: [] });
  check("declared: a non-empty string is still Some", got.status === 200 && isSome(got.args[0], "x") && isSome(got.args[1].memo, "m"), got);
  check("declared: an absent Option is None", got.status === 200 && isNone(got.args[2]), got);
  got = await get(h, "note_create", { note: "", meta: JSON.stringify(good), many: "[]" });
  check("declared: '' in a GET query is None", got.status === 200 && isNone(got.args[0]), got);
  got = await post(h, "note_plain", { note: "", meta: { ...blank }, extra: null, many: [] });
  check("undeclared Service in the same app keeps '' as Some('')", got.status === 200 && isSome(got.args[0], "") && isSome(got.args[1].memo, ""), got);
  const bare = build(null);
  got = await post(bare, "note_create", { note: "", meta: { ...blank }, many: [] });
  check("no declaration at all: '' stays Some('')", got.status === 200 && isSome(got.args[0], "") && isSome(got.args[1].inner.note, ""), got);
  got = await post(bare, "note_create", { note: "", meta: good, extra: "", many: [] });
  check("no declaration: '' for Option(record) is still invalid_argument", got.status === 400 && got.body.code === "invalid_argument" && got.body.field === "extra", got);
}

async function record() {
  const h = build(null);
  let got = await post(h, "note_create", { note: "x", meta: good, extra: { ...good, memo: null }, many: [{ on: true, note: "k" }, { on: false }] });
  const [note, built, extra, many] = got.args ?? [];
  check("POST: a nested record is built", got.status === 200 && built instanceof Meta && built.inner instanceof Inner && built.size === 3, got);
  check("POST: List and Option inside the record are read", got.status === 200 && built.tags.length === 2 && built.tags[1] === "b" && isSome(built.memo, "m") && isSome(built.inner.note, "n") && built.inner.on === true, got);
  check("POST: Option(record) is Some(record) and null inside is None", got.status === 200 && extra instanceof Some && extra[0] instanceof Meta && isNone(extra[0].memo), got);
  check("POST: List(record) is a list of records", got.status === 200 && many.length === 2 && many[0] instanceof Inner && isSome(many[0].note, "k") && isNone(many[1].note), got);
  const bad = async (label, body, field) => {
    const result = await post(h, "note_create", { note: "x", meta: good, many: [], ...body });
    check(label, result.status === 400 && result.body.code === "invalid_argument" && result.body.field === field, result);
  };
  await bad("POST: a field of the wrong type names the field path", { meta: { ...good, size: "x" } }, "meta.size");
  await bad("POST: a missing required field names the field path", { meta: { memo: null, inner: { on: true }, size: 1 } }, "meta.tags");
  await bad("POST: a field of a nested record names the whole path", { meta: { ...good, inner: { on: "yes", note: null } } }, "meta.inner.on");
  await bad("POST: an Option field that holds the wrong type is invalid", { meta: { ...good, memo: 5 } }, "meta.memo");
  await bad("POST: a string for a record is invalid at the field", { meta: "oops" }, "meta");
  await bad("POST: an array for a record is invalid at the field", { meta: [] }, "meta");
  await bad("POST: null for a required record is invalid at the field", { meta: null }, "meta");
  await bad("POST: a bad item of List(record) is invalid at the field path", { many: [{ on: 1 }] }, "many.on");
  await bad("POST: a value type whose parse fails inside a record names the field path", { meta: { ...good, inner: { on: true, label: "bad" } } }, "meta.inner.label");
  await bad("POST: a value type whose parse fails in List(record) names the field path", { many: [{ on: true, label: "bad" }] }, "many.label");
  // GET の query は JSON の本文を 1 つの欄に持つ
  got = await get(h, "note_create", { note: "x", meta: JSON.stringify(good), extra: JSON.stringify(good), many: JSON.stringify([{ on: true, note: "k" }]) });
  check("GET: a record in the query is read from JSON", got.status === 200 && got.args[1] instanceof Meta && got.args[1].inner.on === true && got.args[2] instanceof Some && got.args[3].length === 1 && got.args[3][0] instanceof Inner, got);
  got = await get(h, "note_create", { note: "x", meta: "oops", many: "[]" });
  check("GET: a query that is not JSON is invalid at the field", got.status === 400 && got.body.code === "invalid_argument" && got.body.field === "meta", got);
  got = await get(h, "note_create", { note: "x", meta: JSON.stringify({ ...good, size: "x" }), many: "[]" });
  check("GET: a bad field inside the query JSON names the field path", got.status === 400 && got.body.field === "meta.size", got);
  // 既存の読みは変えない:top-level の欄の失敗は今までどおり欄の名
  got = await post(h, "note_create", { note: 1, meta: good, many: [] });
  check("a top-level field still reports its own name", got.status === 400 && got.body.field === "note", got);
}

async function live() {
  const { internals } = await import("../src/yumemi/front/interactive.mjs");
  const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url, init }); return new Response("{}", { status: 200 }); };
  const wire = { json: "json", option: { option: "json" } };
  // 画面の欄(文字列)-> 送る値
  const object = internals.wireValue(wire.json, '{"tags":["a"],"inner":{"on":true}}');
  check("live: a record field (JSON text) is sent as an object", typeof object === "object" && object.inner.on === true && object.tags[0] === "a", object);
  check("live: an empty Option(record) field is null", internals.wireValue(wire.option, "") === null, null);
  check("live: List(record) field is sent as an array", Array.isArray(internals.wireValue(wire.json, '[{"on":true}]')), null);
  check("live: text that is not JSON is sent as a string (the back answers invalid_argument)", internals.wireValue(wire.json, "oops") === "oops", null);
  await internals.call({ method: "POST", path: "/api/notes", args: [{ name: "meta" }] }, { meta: { tags: ["a"] } }, undefined, undefined);
  check("live POST: a record is in the JSON body as an object", sent[0].init.body === '{"meta":{"tags":["a"]}}', sent[0].init.body);
}

const which = process.argv[2];
if (which === "empty") await empty();
else if (which === "record") await record();
else if (which === "live") await live();
else check("known case", false, which);
console.log(out.join("\n"));
