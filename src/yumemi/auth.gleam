//// App の Service が使う AuthCall / AuthTask の公開型。

import gleam/option.{type Option}
import yumemi/party.{type PartyId}
import yumemi/time.{type Datetime}

/// 上流プロバイダの識別子。
pub type UpstreamProvider {
  GoogleProvider
  GitHubProvider
}

pub fn provider_to_string(provider: UpstreamProvider) -> String {
  case provider {
    GoogleProvider -> "google"
    GitHubProvider -> "github"
  }
}

pub fn provider_from_string(raw: String) -> Result(UpstreamProvider, Nil) {
  case raw {
    "google" -> Ok(GoogleProvider)
    "github" -> Ok(GitHubProvider)
    _ -> Error(Nil)
  }
}

/// `Verification`: party の本人確認状態。番号やアドレスの平文・末尾は一切含まない。
pub type Verification {
  Verification(
    email: Bool,
    phone: Bool,
    phone_required: Bool,
    phone_at: Option(Datetime),
    providers: List(UpstreamProvider),
  )
}

/// メール確認済み(または上流確認済み)であり、電話確認が必須なら電話も確認済みか。
pub fn verified(state: Verification) -> Bool {
  state.email && { state.phone || !state.phone_required }
}

/// `PartyOf` の検索キー。未確認の上流公開プロフィール欄はどちらでも検索対象外。
pub type PartyLookup {
  ByEmail(email: String, verified_only: Bool)
  ByGitHubLogin(login: String)
}

/// `PartyOf` の結果。`bound` は運営招待の初期コード縛り中(`reset_required = true`)を表す。
pub type Account {
  Account(party: PartyId, bound: Bool)
}

/// `PartyInfo` の結果。`login`・`name`・`email` は `server.Auth.names` に宣言された欄だけが `Some` になり、未宣言欄は常に `None`。
pub type PartyInfo {
  PartyInfo(
    providers: List(UpstreamProvider),
    has_password: Bool,
    login: Option(String),
    name: Option(String),
    email: Option(String),
    email_verified: Bool,
  )
}

/// `Invite` / `Reissue` の結果。`initial_code` は `XXXX-XXXX-XXXX`(14 字)。`Reissue` は `Bound` を返さない。
pub type Invitation {
  Invited(party: PartyId, initial_code: String)
  Bound(party: PartyId)
  MailTaken
}

/// `Mail` の種別(鷹野[PDM]裁定 1)。
pub type MailKind {
  /// お知らせ: 上限 件名 100 字・本文 2,000 字、末尾に配信停止 URL を自動付与、停止者・未確認者はスキップ、日次ヒューズ 50%。
  Notice
  /// 契約・規約通知: 上限 件名 300 字・本文 10,000 字、配信停止 URL 無し、停止者にも送信、`auth.email` 無ければ `auth.identity` の確認済みメールへ送信、日次ヒューズ 90%。
  Transactional
}

/// `Mail` の結果。ヒューズ閉鎖や送信失敗も例外 503 でバッチ全体を落とさず `MailFailed(reason)` で返し、呼び出し側 Service が記録・再試行を選べる。
pub type MailResult {
  MailSent
  MailSkipped
  MailFailed(reason: String)
}

/// `CheckStart` の結果。`ticket` は `<64桁hex>.<sessionInfo>` を連結した不透明トークン。
/// `code` は `"phone_mismatch"` | `"too_many_codes"` | `"phone_unregistered"` | `"invalid_phone"` | `"recaptcha_failed"`。
pub type CheckStart {
  CheckSent(ticket: String)
  CheckStartRefused(code: String)
}

/// `CheckFinish` の結果。`phone` は正規化済み E.164 番号(`+81...`)。
/// `code` は `"phone_mismatch"` | `"too_many_codes"` | `"invalid_code"` | `"invalid_ticket"` | `"phone_unregistered"`。
pub type CheckFinish {
  CheckConfirmed(phone: String)
  CheckFinishRefused(code: String)
}

/// `ExchangeToken`(RFC 8693)の結果。
pub type ExchangeResult {
  TokenExchanged(jwt: String, expires_in: Int)
  TokenExchangeRefused(code: String)
}

/// `allow: [System]` 専用同期破壊口の結果。
pub type EraseResult {
  Erased(party: PartyId, version: Int)
  EraseTargetMissing
}

pub type DropResult {
  Dropped(party: PartyId, version: Int)
  DropTargetMissing
}

pub type DisableResult {
  Disabled(party: PartyId, version: Int)
  DisableTargetMissing
}
