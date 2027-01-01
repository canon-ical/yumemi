//// Verifies zero-dependency SigV4 signing and the AWS client modules (`src/yumemi/server/aws/`)
//// via `yumemi_aws_check.mjs` against botocore fixtures (`test/fixtures/sigv4_botocore.json`)
//// and fake fetch responses (never touches AWS).

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_aws_test_ffi.mjs", "aws_check")
fn aws_check() -> String

/// Asserts all 69 checks pass: 12 SigV4 signatures, 3 S3 signatures, 9 presigned URLs, 5 client ports (15),
/// edge cases/errors/`fromEnv` (22), and error redaction/validation (8).
pub fn sigv4_and_the_four_doors_match_botocore_test() {
  let out = aws_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n")
  |> list.length
  |> should.equal(69)
}
