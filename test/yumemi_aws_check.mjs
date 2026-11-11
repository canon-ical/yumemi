// yumemi-aws(0.16.0 C3)── SigV4 と AWS の口 4 つ(SQS・Secrets Manager・CloudFront・API Gateway)を、依存なしの runtime で。
// `yumemi_aws_test_ffi.mjs` が `node test/yumemi_aws_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。AWS には触らない(fetch は偽)。
// 署名の値は `test/fixtures/sigv4_botocore.json`(botocore が作った、作り方は `test/fixtures/make_sigv4_botocore.py`)。
// `sign`:7 件の入力を `sign` に渡して、botocore の 3〜4 つの header と同じか。`ports`:口が組んだ要求(method・URL・header・本文)と
// 署名が、botocore の serializer と署名が出した値と同じか。返りの読みと失敗の写し・`fromEnv` は偽の返りで縛る。
import { readFileSync } from "node:fs";
import { sign, fromEnv } from "../build/dev/javascript/yumemi/yumemi/server/aws/sigv4.mjs";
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
