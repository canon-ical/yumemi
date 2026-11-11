#!/usr/bin/env python3
"""
test/fixtures/sigv4_botocore.json を作り直す script(runtime の依存ではない、手元でだけ走らせる)。

    python3 -m venv ~/.cache/yumemi-c3-venv && ~/.cache/yumemi-c3-venv/bin/pip install botocore
    ~/.cache/yumemi-c3-venv/bin/python test/fixtures/make_sigv4_botocore.py > test/fixtures/sigv4_botocore.json

署名の値は botocore(`botocore.auth.SigV4Auth`)が出す。時刻は固定し、鍵は test 用の偽の値。
`sign`:署名の入力(method・url・header・本文)を手で並べた件。x-amz-content-sha256 は署名する header に入れて渡す。
`ports`:SQS・Secrets Manager・CloudFront・API Gateway の口 4 つ。要求の組み立て(URL・header・本文)も
botocore の serializer(`botocore.serialize`)が出した値で、口の test は「送った要求がこれと同じ」「署名がこれと同じ」を縛る。
JSON の protocol の本文だけ、key の順を保ったまま空白なしに直す(口は `JSON.stringify` で書くので)。
"""
import datetime
import json
import sys
from unittest import mock

import botocore
import botocore.auth
import botocore.session
from botocore.awsrequest import AWSRequest
from botocore.credentials import Credentials
from botocore.serialize import create_serializer

NOW = datetime.datetime(2026, 10, 9, 3, 4, 5, 678000)
KEY_ID = "AKIATESTYUMEMIC30001"
SECRET = "test-yumemi-c3-secret-do-not-log/0123456789abcdef"
TOKEN = (
    "IQoJb3JpZ2luX2VjEPr//////////wEaDmFwLW5vcnRoZWFzdC0xIkcwRQIhAKtestSessionTokenForYumemiC3"
    "+/=/ZZZZ0123456789abcdefghijklmnopqrstuvwxyz=="
)

session = botocore.session.get_session()


def sign(method, url, headers, body, region, service, token):
    """botocore で署名して、口が返すのと同じ 4 つの header を取る。"""
    body_bytes = body.encode("utf-8") if isinstance(body, str) else (body or b"")
    import hashlib

    request_headers = dict(headers)
    request_headers["x-amz-content-sha256"] = hashlib.sha256(body_bytes).hexdigest()
    request = AWSRequest(method=method, url=url, headers=request_headers, data=body_bytes or None)
    credentials = Credentials(KEY_ID, SECRET, token)
    with mock.patch.object(botocore.auth, "get_current_datetime", lambda remove_tzinfo=True: NOW):
        botocore.auth.SigV4Auth(credentials, service, region).add_auth(request)
    out = {
        "authorization": request.headers["Authorization"],
        "x-amz-date": request.headers["X-Amz-Date"],
        "x-amz-content-sha256": request.headers["x-amz-content-sha256"],
    }
    if token:
        out["x-amz-security-token"] = request.headers["X-Amz-Security-Token"]
    return out


def sign_case(name, method, url, headers, body, region, service, token):
    return {
        "name": name,
        "request": {"method": method, "url": url, "headers": headers, "body": body},
        "creds": {"keyId": KEY_ID, "secret": SECRET, "sessionToken": token, "region": region, "service": service},
        "now": NOW.isoformat(timespec="milliseconds") + "Z",
        "expected": sign(method, url, headers, body, region, service, token),
    }


def serialize(service, protocol_name, operation, params):
    model = session.get_service_model(service)
    request = create_serializer(model.protocol).serialize_to_request(params, model.operation_model(operation))
    return request


def compact_json(raw):
    return json.dumps(json.loads(raw), separators=(",", ":"), ensure_ascii=False)


def port_case(name, service, region, endpoint_url, operation, params, token, fix_body=None, signing_name=None):
    request = serialize(service, None, operation, params)
    method = request["method"]
    url = endpoint_url.rstrip("/") + request["url_path"]
    body = request["body"]
    if isinstance(body, bytes):
        body = body.decode("utf-8")
    if fix_body:
        body = fix_body(body)
    headers = {k.lower(): v for k, v in request["headers"].items()}
    headers.pop("user-agent", None)
    headers.pop("content-length", None)
    if body == "" or body is None:
        headers.pop("content-type", None)
    signing = signing_name or service
    return {
        "name": name,
        "request": {"method": method, "url": url, "headers": headers, "body": body or ""},
        "creds": {"keyId": KEY_ID, "secret": SECRET, "sessionToken": token, "region": region, "service": signing},
        "now": NOW.isoformat(timespec="milliseconds") + "Z",
        "expected": sign(method, url, headers, body or "", region, signing, token),
    }


queue_url = "https://sqs.ap-northeast-1.amazonaws.com/123456789012/yumemi-outbox-test"
connection_id = "Jh7f3AbCdEfG="

cases = {
    "sign": [
        sign_case("get-simple", "GET", "https://relay-test.lambda-url.ap-northeast-1.on.aws/", {}, "", "ap-northeast-1", "lambda", None),
        sign_case(
            "get-query-unsorted",
            "GET",
            "https://relay-test.lambda-url.ap-northeast-1.on.aws/path/to?z=1&a=%E3%81%82%20b&m=x~y&a=0",
            {},
            "",
            "ap-northeast-1",
            "lambda",
            None,
        ),
        sign_case(
            "post-body",
            "POST",
            "https://example.us-east-1.amazonaws.com/",
            {"content-type": "application/json"},
            '{"a":1,"b":"two"}',
            "us-east-1",
            "execute-api",
            None,
        ),
        sign_case(
            "post-body-utf8-token",
            "POST",
            "https://example.ap-northeast-1.amazonaws.com/",
            {"content-type": "application/json", "x-amz-target": "Svc.Op"},
            '{"text":"こんにちは 世界 🌸"}',
            "ap-northeast-1",
            "example",
            TOKEN,
        ),
        sign_case(
            "get-query-token",
            "GET",
            "https://relay-test.lambda-url.ap-northeast-1.on.aws/x?b=2&a=1",
            {},
            "",
            "ap-northeast-1",
            "lambda",
            TOKEN,
        ),
        sign_case(
            "delete-escaped-path",
            "DELETE",
            "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod/@connections/Jh7f%3D",
            {},
            "",
            "ap-northeast-1",
            "execute-api",
            TOKEN,
        ),
        sign_case(
            "header-spaces",
            "POST",
            "https://example.ap-northeast-1.amazonaws.com/",
            {"content-type": "application/json", "x-amz-target": "Svc.Op", "x-custom": "a   b  c"},
            "{}",
            "ap-northeast-1",
            "example",
            None,
        ),
    ],
    "ports": {
        "sqs": port_case(
            "sqs-send-message",
            "sqs",
            "ap-northeast-1",
            "https://sqs.ap-northeast-1.amazonaws.com/",
            "SendMessage",
            {"QueueUrl": queue_url, "MessageBody": '{"id":"01J9ZYUMEMI"}'},
            TOKEN,
            fix_body=compact_json,
        ),
        "secrets": port_case(
            "secrets-get-secret-value",
            "secretsmanager",
            "ap-northeast-1",
            "https://secretsmanager.ap-northeast-1.amazonaws.com/",
            "GetSecretValue",
            {"SecretId": "yumemi/test-secret"},
            TOKEN,
            fix_body=compact_json,
        ),
        "cloudfront": port_case(
            "cloudfront-create-invalidation",
            "cloudfront",
            "us-east-1",
            "https://cloudfront.amazonaws.com/",
            "CreateInvalidation",
            {
                "DistributionId": "E2YUMEMITEST01",
                "InvalidationBatch": {
                    "Paths": {"Quantity": 2, "Items": ["/media/a.png", "/index.html"]},
                    "CallerReference": "yumemi-test-20261009T030405Z",
                },
            },
            TOKEN,
        ),
        "post_to_connection": port_case(
            "apigateway-post-to-connection",
            "apigatewaymanagementapi",
            "ap-northeast-1",
            "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod",
            "PostToConnection",
            {"ConnectionId": connection_id, "Data": b"1"},
            TOKEN,
            signing_name="execute-api",
        ),
        "delete_connection": port_case(
            "apigateway-delete-connection",
            "apigatewaymanagementapi",
            "ap-northeast-1",
            "https://abc123.execute-api.ap-northeast-1.amazonaws.com/prod",
            "DeleteConnection",
            {"ConnectionId": connection_id},
            TOKEN,
            signing_name="execute-api",
        ),
    },
}

json.dump({"botocore": botocore.__version__, **cases}, sys.stdout, indent=2, ensure_ascii=False)
sys.stdout.write("\n")
