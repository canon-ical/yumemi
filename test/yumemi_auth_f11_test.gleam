//// F11 ── yumemi 認証: Firebase SMS 電話確認(day_budget 行ロック・60s replay)・check_* 番号再確認。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleeunit/should

@external(javascript, "./yumemi_auth_f11_check.mjs", "run_section")
fn run_section(section: String) -> String

/// 仕様整合性: auth_sql_phone が必要 SQL 一式を出力し、phone == None は空リスト、
/// normalizePhone(E.164/国内0[789]0/全角/拒否ケース)、Firebase REST ヘッダと 10 分キャッシュ。
pub fn normalize_and_firebase_spec_test() {
  run_section("normalize_and_firebase") |> should.equal("")
}

/// Critical 検出性: 外部 emulator 遮断・pg_advisory_xact_lock 0 件・並行送信上限厳守・
/// 409 phone_taken 時 finally accounts:delete・check_* 拒否と P1-4 throw 契約。
pub fn critical_guards_and_concurrency_test() {
  run_section("critical_pg") |> should.equal("")
}

/// 機能充足性: 60 秒 replay スキップ・再送・PHONE_TEST_NUMBERS 複数 party・
/// PHONE_VERIFICATION=off バイパス・AuthSystem HTTP/RPC check_* 往復。
pub fn phone_flows_and_check_pg_test() {
  run_section("flows_pg") |> should.equal("")
}
