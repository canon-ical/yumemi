//// yumemi-aws(0.16.0 C3)── SigV4 と AWS の口 4 つ(SQS `SendMessage`・Secrets Manager `GetSecretValue`・CloudFront `CreateInvalidation`・
//// API Gateway `@connections`)を、SDK を入れずに runtime(`src/yumemi/server/aws/`)に置く。確かめは `yumemi_aws_check.mjs`:
//// 署名は botocore が前もって作った値(`test/fixtures/sigv4_botocore.json`)と同じか、口が組んだ要求と署名が botocore の serializer と
//// 署名と同じか、返りの読みと失敗の写し。AWS には触らない(fetch は偽)。

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_aws_test_ffi.mjs", "aws_check")
fn aws_check() -> String

/// 12 件の署名(B11a で P1-4 の 5 件を足した)と S3 の署名 3 件・presign 9 件(B11a、6 件目は r2 の content-type を署名する PUT。
/// 7〜9 件目は B11b の content-length を署名する PUT と UploadPart の部分の URL)、口 5 つ(15 件)、口の細部・失敗の写し・
/// fromEnv の 22 件、失敗の写しの直し(C4a)の 8 件の計 69 件が全部 ok。
pub fn sigv4_and_the_four_doors_match_botocore_test() {
  let out = aws_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n")
  |> list.length
  |> should.equal(69)
}
