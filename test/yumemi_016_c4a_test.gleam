//// yumemi-016-c4a(0.16.0 の便 C4a)── Lambda の殻と Target(`src/yumemi/server/target/lambda.mjs`)。確かめは
//// `yumemi_016_c4a_check.mjs`:Function URL・SQS・Scheduler の偽の event を契約の 3 つの入口へ写すこと、origin の秘密、
//// after が handler の返りより前に終わること、秘密の 5 分の持ち、x.env の写し、cron の仕事の state、Lambda の束の import の木。
//// AWS には触らない(fetch は偽)。

import gleam/list
import gleam/string
import gleeunit/should

@external(javascript, "./yumemi_016_c4a_test_ffi.mjs", "c4a_check")
fn c4a_check() -> String

/// import の木・Function URL・origin・SQS と Scheduler と知らない event・after・Target・cron・秘密の古い値の計 51 件が全部 ok。
pub fn lambda_shell_and_target_test() {
  let out = c4a_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n")
  |> list.length
  |> should.equal(51)
}
