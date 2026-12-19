//// F8 ── yumemi 認証: メール送信(Workers/Lambda SES v2)・guard.mjs 7 口・sweep.mjs。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleeunit/should

@external(javascript, "./yumemi_auth_f8_check.mjs", "run_section")
fn run_section(section: String) -> String

/// 仕様整合性: RFC 2047 UTF-8 境界折り返し・MIME 生成・SES v2 URL/SigV4/JSON・zoneDay・動的 cloudflare:email。
pub fn spec_consistency_test() {
  run_section("spec_consistency") |> should.equal("")
}

/// Critical 検出性: 日次ヒューズ 50%/90%/100%・peek 非加算・hit 滑り窓・HumanCheck 7 口・伏せ字ログ・配信停止署名・CRLF 拒否。
pub fn critical_detection_test() {
  run_section("critical_detection") |> should.equal("")
}

/// 機能充足性: sweepAuth の期限切れのみ削除・有効行保護・cron_lease 重複スキップ・保持日数 Math.max(31, sessionDays + 1)。
pub fn functional_completeness_test() {
  run_section("functional_completeness") |> should.equal("")
}
