//// F5 ── yumemi 認証: 暗号基盤(12 ドメイン分離 HMAC / AES-GCM)・Argon2id 二刀流・静的 Wasm 抽出。
//// 検証観点: 仕様整合性 / Critical 検出性 / 機能充足性。

import gleeunit/should

@external(javascript, "./yumemi_auth_f5_check.mjs", "run_section")
fn run_section(section: String) -> String

/// 仕様整合性: PEPPER 生 32 byte 前処理・Node/Workers 静的 Wasm バイト完全一致と相互検証・レガシー PBKDF2 互換。
pub fn spec_consistency_test() {
  run_section("spec_consistency") |> should.equal("")
}

/// Critical 検出性: 257 文字事前拒否・12 ドメイン分離 HMAC・AES-GCM AAD/改ざん拒否・動的 WebAssembly.compile 不在。
pub fn critical_detection_test() {
  run_section("critical_detection") |> should.equal("")
}

/// 機能充足性: 強度検査境界・needsRehash・メール/replay/鍵封印ラウンドトリップ・emit_auth_wasm 欠落診断。
pub fn functional_completeness_test() {
  run_section("functional_completeness") |> should.equal("")
}
