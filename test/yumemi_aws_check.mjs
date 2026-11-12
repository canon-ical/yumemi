// yumemi-aws(0.16.0 C3)── SigV4 と AWS の口 4 つ(SQS・Secrets Manager・CloudFront・API Gateway)を、依存なしの runtime で。
// `yumemi_aws_test_ffi.mjs` が `node test/yumemi_aws_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。AWS には触らない(fetch は偽)。
// 署名の値は `test/fixtures/sigv4_botocore.json`(botocore が作った、作り方は `test/fixtures/make_sigv4_botocore.py`)。
// `sign`:12 件の入力を `sign` に渡して、botocore の 3〜4 つの header と同じか(後ろ 5 件は C3 のゲート 2 の P1-4、yumemi-016-b11a)。
// `s3`・`presign`:S3 の署名 3 件と presign の URL 9 件が botocore と同じか(yumemi-016-b11a、6 件目は content-type を署名する PUT ── r2。
// 7〜9 件目は B11b の content-length を署名する PUT と UploadPart の部分の URL)。`ports`:口が組んだ要求(method・URL・header・本文)と
// 署名が、botocore の serializer と署名が出した値と同じか。返りの読みと失敗の写し・`fromEnv` は偽の返りで縛る。
import { readFileSync } from "node:fs";
import { sign, presign, fromEnv, rfc3986 } from "../build/dev/javascript/yumemi/yumemi/server/aws/sigv4.mjs";
import { objectUrl } from "../build/dev/javascript/yumemi/yumemi/server/aws/s3.mjs";
import { sendMessage } from "../build/dev/javascript/yumemi/yumemi/server/aws/sqs.mjs";
import { getSecretValue } from "../build/dev/javascript/yumemi/yumemi/server/aws/secrets.mjs";
import { createInvalidation } from "../build/dev/javascript/yumemi/yumemi/server/aws/cloudfront.mjs";
import { postToConnection, deleteConnection } from "../build/dev/javascript/yumemi/yumemi/server/aws/apigateway.mjs";

const out = [];
const check = (name, ok, detail) => out.push((ok ? "ok " : "NG ") + name + (ok ? "" : " " + JSON.stringify(detail)));
const sorted = (value) => (value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, sorted(value[k])])) : value);
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

const fixture = JSON.parse(readFileSync(new URL("./fixtures/sigv4_botocore.json", import.meta.url), "utf8"));
const NOW = new Date(fixture.ports.sqs.now);

// ── sign:botocore と同じ値 ────────────────────────────────────────────────
for (const item of fixture.sign) {
  const got = await sign(item.request, { ...item.creds, now: new Date(item.now) });
  check(`sign ${item.name}: botocore ${fixture.botocore} と同じ 3〜4 header`, same(got, item.expected), { got, expected: item.expected });
}
{
  const withToken = fixture.sign.find((x) => x.name === "get-query-token");
  const got = await sign(withToken.request, { ...withToken.creds, now: new Date(withToken.now) });
  check("sign: session token は署名する header に入る", /SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token,/.test(got.authorization), got.authorization);
  const noToken = fixture.sign.find((x) => x.name === "get-simple");
  const plain = await sign(noToken.request, { ...noToken.creds, now: new Date(noToken.now) });
  check("sign: session token が無ければ x-amz-security-token を返さず署名にも入れない", !("x-amz-security-token" in plain) && /SignedHeaders=host;x-amz-content-sha256;x-amz-date,/.test(plain.authorization), plain);
}

// ── S3 の署名と presign(yumemi-016-b11a):botocore と同じ値 ─────────────────
for (const item of fixture.s3) {
  const got = await sign(item.request, { ...item.creds, now: new Date(item.now) });
  check(`s3 ${item.name}: botocore ${fixture.botocore} の S3SigV4Auth と同じ header`, same(got, item.expected), { got, expected: item.expected });
}
for (const item of fixture.presign) {
  const { method, bucket, key, expires, endpoint, contentType, contentLength, uploadId, part } = item.input;
  // UploadPart(B11b)は query に uploadId・partNumber、PUT の大きさは content-length を署名する
  const url = objectUrl({ bucket, endpoint, region: item.creds.region }, key) + (uploadId ? `?uploadId=${rfc3986(uploadId)}&partNumber=${part}` : "");
  const headers = { ...(contentType ? { "content-type": contentType } : {}), ...(contentLength !== undefined ? { "content-length": String(contentLength) } : {}) };
  const got = await presign({ method, url, expires, headers }, { ...item.creds, now: new Date(item.now) });
  check(`presign ${item.name}: botocore ${fixture.botocore} の generate_presigned_url と同じ URL`, got === item.expected, { got, expected: item.expected });
}

// ── 口 4 つ:偽の fetch ─────────────────────────────────────────────────────
function recorder(respond) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return respond(calls.length);
  };
  return { calls, fetch };
}
const reply = (status, body = "", headers = {}) => new Response(status === 204 || status === 205 || status === 304 ? null : body, { status, headers });
const credsFor = (item, fetch) => ({ keyId: item.creds.keyId, secret: item.creds.secret, sessionToken: item.creds.sessionToken, region: item.creds.region, now: () => NOW, fetch });
const decode = (body) => (typeof body === "string" ? body : new TextDecoder().decode(body));

async function port(key, run, answer) {
  const item = fixture.ports[key];
  const rec = recorder(() => answer);
  const result = await run(credsFor(item, rec.fetch));
  const call = rec.calls[0];
  check(`${key}: 1 回だけ送り、method・URL が botocore の serializer と同じ`, rec.calls.length === 1 && call.init.method === item.request.method && call.url === item.request.url, { calls: rec.calls.length, method: call.init.method, url: call.url, want: [item.request.method, item.request.url] });
  check(`${key}: 本文が botocore の serializer と同じ(同じ字)`, decode(call.init.body ?? "") === item.request.body, { got: call.init.body, want: item.request.body });
  const sent = Object.fromEntries(Object.entries(call.init.headers).map(([k, v]) => [k.toLowerCase(), v]));
  check(`${key}: 送った header は botocore の署名が出した値と同じ(authorization・x-amz-date・x-amz-content-sha256・x-amz-security-token と、serializer の header)`, same(sent, { ...item.request.headers, ...item.expected }), { sent, want: { ...item.request.headers, ...item.expected } });
  return result;
}

const queueUrl = "https://sqs.ap-northeast-1.amazonaws.com/123456789012/yumemi-outbox-test";
const sqsResult = await port("sqs", (c) => sendMessage({ queueUrl, body: '{"id":"01J9ZYUMEMI"}' }, c), reply(200, '{"MD5OfMessageBody":"abc","MessageId":"m-1"}', { "content-type": "application/x-amz-json-1.0" }));
check("sqs: 返りは JSON を読んだ値", same(sqsResult, { MD5OfMessageBody: "abc", MessageId: "m-1" }), sqsResult);

const secret = await port("secrets", (c) => getSecretValue({ name: "yumemi/test-secret" }, c), reply(200, '{"ARN":"arn:aws:secretsmanager:ap-northeast-1:1:secret:x","Name":"yumemi/test-secret","SecretString":"s3cr3t","VersionId":"v1"}'));
check("secrets: 返りは JSON を読んだ値(SecretString)", secret.SecretString === "s3cr3t" && secret.Name === "yumemi/test-secret", secret);

const cf = await port(
  "cloudfront",
  (c) => createInvalidation({ distributionId: "E2YUMEMITEST01", paths: ["/media/a.png", "/index.html"], callerReference: "yumemi-test-20261009T030405Z" }, c),
  reply(201, '<?xml version="1.0"?><Invalidation xmlns="http://cloudfront.amazonaws.com/doc/2020-05-31/"><Id>I2YUMEMI</Id><Status>InProgress</Status><CreateTime>2026-10-09T03:04:06.000Z</CreateTime><InvalidationBatch/></Invalidation>'),
);
check("cloudfront: 返りは XML から読んだ {id, status, createTime}", same(cf, { id: "I2YUMEMI", status: "InProgress", createTime: "2026-10-09T03:04:06.000Z" }), cf);

const ptc = await port("post_to_connection", (c) => postToConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod", connectionId: "Jh7f3AbCdEfG=", data: "1" }, c), reply(200, ""));
check("apigateway: postToConnection の返りは null(本文が空)", ptc === null, ptc);
const dc = await port("delete_connection", (c) => deleteConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod", connectionId: "Jh7f3AbCdEfG=" }, c), reply(204, ""));
check("apigateway: deleteConnection の返りは null", dc === null, dc);

// ── 口の細部 ─────────────────────────────────────────────────────────────
{
  // endpoint の末尾の `/` は無視、path の接続 ID は符号にする(`=`・`/`・`+`)
  const rec = recorder(() => reply(200, ""));
  await postToConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod/", connectionId: "a/b+c=", data: new Uint8Array([49]) }, credsFor(fixture.ports.post_to_connection, rec.fetch));
  check("apigateway: 末尾の / を畳み、接続 ID を符号にして送る(Uint8Array の本文もそのまま)", rec.calls[0].url === "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod/@connections/a%2Fb%2Bc%3D" && rec.calls[0].init.body instanceof Uint8Array, rec.calls[0]);
  // 署名の region は endpoint の host から(creds.region と違えば endpoint が勝つ)、sqs は queueUrl の host から
  const c1 = { ...credsFor(fixture.ports.post_to_connection, rec.fetch), region: "us-east-1" };
  await postToConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod", connectionId: "x", data: "1" }, c1);
  check("apigateway: 署名の region は endpoint の host", /Credential=[^/]+\/20261009\/ap-northeast-1\/execute-api\/aws4_request/.test(rec.calls[1].init.headers.authorization), rec.calls[1].init.headers.authorization);
  const c2 = { ...credsFor(fixture.ports.sqs, rec.fetch), region: "us-west-2" };
  await sendMessage({ queueUrl, body: "x" }, c2);
  check("sqs: 送り先と署名の region は queueUrl の host", rec.calls[2].url === "https://sqs.ap-northeast-1.amazonaws.com/" && /\/20261009\/ap-northeast-1\/sqs\/aws4_request/.test(rec.calls[2].init.headers.authorization), rec.calls[2]);
  const c3 = { ...credsFor(fixture.ports.cloudfront, rec.fetch), region: "ap-northeast-1" };
  await createInvalidation({ distributionId: "E1", paths: ["/a&b<c>.png"], callerReference: "r&1" }, c3);
  check("cloudfront: creds.region が何でも署名は us-east-1、path と参照の XML は逃がす", /\/20261009\/us-east-1\/cloudfront\/aws4_request/.test(rec.calls[3].init.headers.authorization) && rec.calls[3].init.body.includes("<Path>/a&amp;b&lt;c&gt;.png</Path>") && rec.calls[3].init.body.includes("<CallerReference>r&amp;1</CallerReference>"), rec.calls[3]);
}

// ── 失敗の写し:Error に code・status ──────────────────────────────────────
async function fails(run, answer) {
  const rec = recorder(() => answer);
  try {
    await run(credsFor(fixture.ports.sqs, rec.fetch));
    return null;
  } catch (error) {
    return error;
  }
}
{
  let e = await fails((c) => sendMessage({ queueUrl, body: "x" }, c), reply(400, '{"__type":"com.amazon.coral.service#UnknownOperationException","message":"nope"}', { "x-amzn-query-error": "AWS.SimpleQueueService.NonExistentQueue;Sender" }));
  check("sqs: 失敗は Error に code(query 互換の型の名)・status", e instanceof Error && e.code === "AWS.SimpleQueueService.NonExistentQueue" && e.status === 400 && /400/.test(e.message), e && { code: e.code, status: e.status, message: e.message });
  e = await fails((c) => getSecretValue({ name: "n" }, c), reply(400, '{"__type":"ResourceNotFoundException","Message":"Secrets Manager can\'t find the specified secret."}'));
  check("secrets: 失敗は code(本文の __type)・status と AWS の message", e?.code === "ResourceNotFoundException" && e.status === 400 && e.message.includes("can't find"), e && { code: e.code, status: e.status, message: e.message });
  e = await fails((c) => createInvalidation({ distributionId: "E1", paths: ["/a"], callerReference: "r" }, c), reply(403, '<?xml version="1.0"?><ErrorResponse><Error><Type>Sender</Type><Code>AccessDenied</Code><Message>User is not authorized</Message></Error></ErrorResponse>'));
  check("cloudfront: 失敗は code(XML の <Code>)・status", e?.code === "AccessDenied" && e.status === 403, e && { code: e.code, status: e.status });
  e = await fails((c) => postToConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod", connectionId: "x", data: "1" }, c), reply(410, '{"message":"Gone"}', { "x-amzn-errortype": "GoneException" }));
  check("apigateway: 410 は code GoneException・status 410", e?.code === "GoneException" && e.status === 410, e && { code: e.code, status: e.status });
  e = await fails((c) => deleteConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod", connectionId: "x" }, c), reply(500, "<html>boom</html>"));
  check("apigateway: 型の名の無い失敗は code http_<status>", e?.code === "http_500" && e.status === 500, e && { code: e.code, status: e.status });
  const c = credsFor(fixture.ports.sqs, async () => {
    throw new TypeError("network down");
  });
  e = await sendMessage({ queueUrl, body: "x" }, c).then(() => null, (x) => x);
  check("fetch が落ちたら code fetch_failed・status null(原因は cause)", e?.code === "fetch_failed" && e.status === null && e.cause instanceof TypeError, e && { code: e.code, status: e.status });
  // 鍵と署名は message に出さない
  const leaked = [fixture.ports.sqs.creds.secret, fixture.ports.sqs.creds.sessionToken, fixture.ports.sqs.expected.authorization].some((s) => e.message.includes(s));
  check("失敗の message に鍵・session token・署名を入れない", !leaked, e.message);
}

// ── 失敗の写し(C4a、C3 のゲート 2 の P1-1〜3)──────────────────────────────
{
  // 署名の合わない 403:AWS の message は正規化した要求(`x-amz-security-token:<値>` の行)を返す
  const creds = fixture.ports.sqs.creds;
  const canonical = `The request signature we calculated does not match the signature you provided. The Canonical String for this request should have been\n'POST\n/\n\ncontent-type:application/x-amz-json-1.0\nhost:sqs.ap-northeast-1.amazonaws.com\nx-amz-date:20261009T030405Z\nx-amz-security-token:${creds.sessionToken}\n'`;
  let e = await fails((c) => sendMessage({ queueUrl, body: "x" }, c), reply(403, JSON.stringify({ __type: "com.amazon.coral.service#InvalidSignatureException", message: canonical })));
  check("403 の誤りの message に session token・鍵を出さない(伏せる)", e?.code === "InvalidSignatureException" && e.status === 403 && !e.message.includes(creds.sessionToken) && !e.message.includes(creds.secret), e && { code: e.code, message: e.message });
  e = await fails((c) => sendMessage({ queueUrl, body: "x" }, c), reply(403, JSON.stringify({ __type: "InvalidSignatureException", message: `x-amz-security-token:${creds.sessionToken} secret=${creds.secret}` })));
  check("短い message の中の session token・鍵も伏せる(切りでなく伏せで消える)", !e.message.includes(creds.sessionToken) && !e.message.includes(creds.secret) && e.message.split("[redacted]").length === 3, e && { message: e.message });
  e = await fails((c) => sendMessage({ queueUrl, body: "x" }, c), reply(400, JSON.stringify({ __type: "X", message: "a".repeat(5000) })));
  check("AWS の message は長さで切る(200 字)", e?.code === "X" && e.message.length < 300, e && { length: e.message.length });
  // 410 は header が無くても GoneException(本文が message だけ・空)
  e = await fails((c) => postToConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod", connectionId: "x", data: "1" }, c), reply(410, '{"message":"Gone"}'));
  check("apigateway: 410 は header が無くても GoneException", e?.code === "GoneException" && e.status === 410, e && { code: e.code, status: e.status });
  e = await fails((c) => deleteConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod", connectionId: "x" }, c), reply(410, ""));
  check("apigateway: 本文の空の 410 も GoneException", e?.code === "GoneException" && e.status === 410, e && { code: e.code, status: e.status });
  // 本文の読みが途中で落ちる
  const broken = { status: 200, headers: new Headers(), text: async () => { throw new TypeError("terminated"); } };
  e = await fails((c) => sendMessage({ queueUrl, body: "x" }, c), broken);
  check("本文の読みが落ちたら code read_failed・status(原因は cause)", e?.code === "read_failed" && e.status === 200 && e.cause instanceof TypeError, e && { code: e.code, status: e.status });
  // 字でも Uint8Array でもない data は送らずに落とす
  const rec = recorder(() => reply(200, ""));
  e = await postToConnection({ endpoint: "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod", connectionId: "x", data: { n: 1 } }, credsFor(fixture.ports.post_to_connection, rec.fetch)).then(() => null, (x) => x);
  check("apigateway: 字でも Uint8Array でもない data は code invalid_body・status null で送らない", e?.code === "invalid_body" && e.status === null && rec.calls.length === 0, e && { code: e.code, status: e.status, calls: rec.calls.length });
  // 字でない __type・message は型の名・message に使わない
  e = await fails((c) => sendMessage({ queueUrl, body: "x" }, c), reply(500, JSON.stringify({ __type: { a: 1 }, message: { b: 2 } })));
  check("字でない __type・message は使わず http_<status>", e?.code === "http_500" && !e.message.includes("[object Object]"), e && { code: e.code, message: e.message });
}

// ── fromEnv:Lambda の実行ロールの一時の鍵 ──────────────────────────────
{
  const env = { AWS_ACCESS_KEY_ID: "ASIAFROMENV", AWS_SECRET_ACCESS_KEY: "sec", AWS_SESSION_TOKEN: "tok", AWS_REGION: "ap-northeast-1" };
  check("fromEnv: 4 つの env を {keyId, secret, sessionToken, region} に読む", same(fromEnv(env), { keyId: "ASIAFROMENV", secret: "sec", region: "ap-northeast-1", sessionToken: "tok" }), fromEnv(env));
  const { AWS_SESSION_TOKEN, ...noToken } = env;
  check("fromEnv: session token が無ければ sessionToken を持たない", !("sessionToken" in fromEnv(noToken)), fromEnv(noToken));
  const e = (() => {
    try {
      fromEnv({ AWS_REGION: "ap-northeast-1" });
    } catch (x) {
      return x;
    }
  })();
  check("fromEnv: 鍵が無ければ code credentials_missing で投げる(値は message に入れない)", e?.code === "credentials_missing" && e.status === null, e && { code: e.code });
  // fromEnv の鍵で実際に session token が署名に入って送られる
  const rec = recorder(() => reply(200, "{}"));
  await sendMessage({ queueUrl, body: "x" }, { ...fromEnv(env), fetch: rec.fetch });
  const h = rec.calls[0].init.headers;
  check("fromEnv の鍵で送ると x-amz-security-token を付け、署名にも入る", h["x-amz-security-token"] === "tok" && /SignedHeaders=[^,]*x-amz-security-token/.test(h.authorization), h);
}

console.log(out.join("\n"));
