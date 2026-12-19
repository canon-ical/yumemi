//// IdP 電話確認・check_* 番号再確認 SQL 辞書(spec-04)。
//// advisory transaction lock は Hyperdrive transaction pooling 非対応のため一切使用しない。
//// ロック取得順は常に `auth.party FOR UPDATE` -> `auth.day_budget FOR UPDATE` -> 独立 statement の集計/発行。

import gleam/option.{Some}
import yumemi/gen/model.{type App}

/// 電話確認 SQL エントリ `(key, sql)` の一覧。
/// `app.server.auth` または `auth.phone` が `None` のときは空リストを返す。
pub fn entries(app: App) -> List(#(String, String)) {
  case app.server.auth {
    Some(model.Auth(phone: Some(_), ..)) -> phone_entries()
    _ -> []
  }
}

fn phone_entries() -> List(#(String, String)) {
  [
    // Statement 2: 日次 SMS 予算行の存在確保($1 = day_yyyy_mm_dd)
    #(
      "auth/sms_budget_ensure",
      "INSERT INTO auth.day_budget (day, kind, used, updated_at)
VALUES ($1::date, 'sms', 0, now())
ON CONFLICT (day, kind) DO NOTHING;",
    ),
    // Statement 3: 日次 SMS 予算行の排他ロック($1 = day_yyyy_mm_dd)
    #(
      "auth/sms_budget_lock",
      "SELECT used
FROM auth.day_budget
WHERE day = $1::date AND kind = 'sms'
FOR UPDATE;",
    ),
    // Statement 4: 60 秒以内 AES-GCM replay 検索
    // ($1 = party, $2 = target_hmac, $3 = ticket_hash_or_null, $4 = min_resends_int)
    #(
      "auth/phone_replay_lookup",
      "SELECT
  t.hash,
  t.replay,
  (t.replay IS NULL AND t.code = 'pending') AS pending
FROM auth.ticket t
WHERE t.party = $1
  AND t.channel = 'phone'
  AND t.target = $2
  AND t.used_at IS NULL
  AND t.expires_at > now()
  AND t.sent_at > now() - interval '60 seconds'
  AND ($3::text IS NULL OR t.hash = $3)
  AND t.resends >= $4::integer
  AND (t.replay IS NOT NULL OR t.code = 'pending')
ORDER BY t.sent_at DESC
LIMIT 1;",
    ),
    // 先行リクエストの Firebase 応答待ち中の replay 封印ポーリング($1 = ticket_hash, $2 = party)
    #(
      "auth/phone_replay_poll",
      "SELECT
  replay,
  (used_at IS NULL AND expires_at > now()) AS live
FROM auth.ticket
WHERE hash = $1
  AND party = $2
  AND channel = 'phone';",
    ),
    // Statement 5: 初回電話確認 SMS チケット発行・日次予算加算(独立 statement)
    // ($1 = ticket_hash, $2 = party, $3 = target_hmac, $4 = day_yyyy_mm_dd, $5 = cap_int, $6 = is_test_bool)
    #(
      "auth/phone_issue",
      "WITH eligible AS MATERIALIZED (
  SELECT p.id AS party, p.credential_version AS version
  FROM auth.party p
  LEFT JOIN auth.password pw ON pw.party = p.id
  WHERE p.id = $2
    AND p.disabled_at IS NULL
    AND NOT COALESCE(pw.reset_required, false)
    AND (
      EXISTS (SELECT 1 FROM auth.email e WHERE e.party = p.id AND e.verified_at IS NOT NULL AND e.email_ciphertext IS NOT NULL)
      OR EXISTS (SELECT 1 FROM auth.identity i WHERE i.party = p.id)
    )
    AND NOT EXISTS (SELECT 1 FROM auth.phone ph WHERE ph.party = p.id)
), taken AS MATERIALIZED (
  SELECT 1
  FROM auth.phone ph
  WHERE NOT $6::boolean
    AND ph.phone_hmac = $3
    AND ph.party <> $2
), budget AS MATERIALIZED (
  SELECT used
  FROM auth.day_budget
  WHERE day = $4::date AND kind = 'sms'
), sends AS MATERIALIZED (
  SELECT
    COALESCE(sum(1 + resends) FILTER (WHERE party = $2), 0) AS party_day,
    COALESCE(bool_or(sent_at > now() - interval '60 seconds') FILTER (WHERE party = $2), false) AS hot,
    COALESCE(sum(1 + resends) FILTER (WHERE target = $3 AND sent_at > now() - interval '1 hour'), 0) AS number_hour
  FROM auth.ticket
  WHERE channel IN ('phone', 'check')
    AND sent_at > now() - interval '24 hours'
), stale AS (
  DELETE FROM auth.ticket
  WHERE party = $2 AND sent_at <= now() - interval '24 hours'
), issued AS (
  INSERT INTO auth.ticket (
    hash, party, channel, purpose, target, code,
    credential_version, sent_at, expires_at, used_at
  )
  SELECT
    $1, e.party, 'phone', 'verify', $3, 'pending',
    e.version, now(), now() + interval '15 minutes',
    CASE WHEN EXISTS (SELECT 1 FROM taken) THEN now() ELSE NULL END
  FROM eligible e, sends s, budget b
  WHERE s.party_day < 5
    AND NOT s.hot
    AND s.number_hour < 3
    AND b.used < $5::integer
  RETURNING hash
), charged AS (
  UPDATE auth.day_budget
  SET used = used + 1, updated_at = now()
  WHERE day = $4::date
    AND kind = 'sms'
    AND EXISTS (SELECT 1 FROM issued)
)
SELECT
  EXISTS (SELECT 1 FROM eligible) AS eligible,
  EXISTS (SELECT 1 FROM taken) AS taken,
  EXISTS (SELECT 1 FROM issued) AS issued;",
    ),
    // 電話確認 SMS 再送(独立 statement)
    // ($1 = ticket_hash, $2 = party, $3 = target_hmac, $4 = day_yyyy_mm_dd, $5 = cap_int, $6 = is_test_bool)
    #(
      "auth/phone_resend_issue",
      "WITH eligible AS MATERIALIZED (
  SELECT p.id AS party, p.credential_version AS version
  FROM auth.party p
  LEFT JOIN auth.password pw ON pw.party = p.id
  WHERE p.id = $2
    AND p.disabled_at IS NULL
    AND NOT COALESCE(pw.reset_required, false)
    AND (
      EXISTS (SELECT 1 FROM auth.email e WHERE e.party = p.id AND e.verified_at IS NOT NULL AND e.email_ciphertext IS NOT NULL)
      OR EXISTS (SELECT 1 FROM auth.identity i WHERE i.party = p.id)
    )
    AND NOT EXISTS (SELECT 1 FROM auth.phone ph WHERE ph.party = p.id)
), ticket AS MATERIALIZED (
  SELECT t.hash
  FROM auth.ticket t
  JOIN eligible e ON e.party = t.party AND e.version = t.credential_version
  WHERE t.hash = $1
    AND t.party = $2
    AND t.channel = 'phone'
    AND t.target = $3
    AND t.used_at IS NULL
    AND t.expires_at > now()
    AND t.attempts < 5
  FOR UPDATE OF t
), taken AS MATERIALIZED (
  SELECT 1
  FROM auth.phone ph
  WHERE NOT $6::boolean
    AND ph.phone_hmac = $3
    AND ph.party <> $2
), budget AS MATERIALIZED (
  SELECT used
  FROM auth.day_budget
  WHERE day = $4::date AND kind = 'sms'
), sends AS MATERIALIZED (
  SELECT
    COALESCE(sum(1 + resends) FILTER (WHERE party = $2), 0) AS party_day,
    COALESCE(bool_or(sent_at > now() - interval '60 seconds') FILTER (WHERE party = $2), false) AS hot,
    COALESCE(sum(1 + resends) FILTER (WHERE target = $3 AND sent_at > now() - interval '1 hour'), 0) AS number_hour
  FROM auth.ticket
  WHERE channel IN ('phone', 'check')
    AND sent_at > now() - interval '24 hours'
), resent AS (
  UPDATE auth.ticket t
  SET code = 'pending',
      replay = NULL,
      resends = t.resends + 1,
      sent_at = now(),
      expires_at = now() + interval '15 minutes',
      used_at = CASE WHEN EXISTS (SELECT 1 FROM taken) THEN now() ELSE NULL END
  FROM ticket k, sends s, budget b
  WHERE t.hash = k.hash
    AND t.resends < 3
    AND s.party_day < 5
    AND NOT s.hot
    AND s.number_hour < 3
    AND b.used < $5::integer
  RETURNING t.hash
), charged AS (
  UPDATE auth.day_budget
  SET used = used + 1, updated_at = now()
  WHERE day = $4::date
    AND kind = 'sms'
    AND EXISTS (SELECT 1 FROM resent)
)
SELECT
  EXISTS (SELECT 1 FROM eligible) AS eligible,
  EXISTS (SELECT 1 FROM ticket) AS valid,
  EXISTS (SELECT 1 FROM taken) AS taken,
  EXISTS (SELECT 1 FROM resent) AS issued;",
    ),
    // 電話確認チケットへ sessionInfo HMAC と AES-GCM replay 封印を書き戻す
    // ($1 = ticket_hash, $2 = party, $3 = session_hmac, $4 = replay_hex)
    #(
      "auth/phone_attach_session",
      "UPDATE auth.ticket
SET code = $3,
    replay = $4
WHERE hash = $1
  AND party = $2
  AND channel = 'phone'
  AND used_at IS NULL
RETURNING hash;",
    ),
    // 電話確認 OTP 検証の試行回数加算(replay を消去し再利用を防ぐ)
    // ($1 = ticket_hash, $2 = party)
    #(
      "auth/phone_verify_attempt",
      "UPDATE auth.ticket
SET attempts = attempts + 1,
    replay = NULL
WHERE hash = $1
  AND party = $2
  AND channel = 'phone'
  AND used_at IS NULL
  AND expires_at > now()
  AND attempts < 5
RETURNING code, attempts, target;",
    ),
    // 電話確認完了: auth.phone 登録と phone ticket 一括消費
    // ($1 = ticket_hash, $2 = party, $3 = target_hmac, $4 = is_test_bool)
    #(
      "auth/phone_verify_consume",
      "WITH locked_party AS MATERIALIZED (
  SELECT id
  FROM auth.party
  WHERE id = $2
    AND disabled_at IS NULL
  FOR UPDATE
), ticket AS MATERIALIZED (
  SELECT t.hash, t.party
  FROM auth.ticket t
  JOIN locked_party lp ON lp.id = t.party
  WHERE t.hash = $1
    AND t.party = $2
    AND t.channel = 'phone'
    AND t.target = $3
    AND t.used_at IS NULL
    AND t.expires_at > now()
  FOR UPDATE OF t
), existing AS MATERIALIZED (
  SELECT 1
  FROM auth.phone ph
  WHERE ph.party = $2
), inserted AS (
  INSERT INTO auth.phone (phone_hmac, party, verified_at)
  SELECT
    CASE WHEN $4::boolean THEN $3 || ':' || $2 ELSE $3 END,
    t.party,
    now()
  FROM ticket t
  WHERE NOT EXISTS (SELECT 1 FROM existing)
  ON CONFLICT DO NOTHING
  RETURNING phone_hmac
), spent AS (
  UPDATE auth.ticket v
  SET used_at = COALESCE(v.used_at, now()),
      replay = NULL
  FROM ticket t
  WHERE v.party = t.party
    AND v.channel = 'phone'
    AND (EXISTS (SELECT 1 FROM inserted) OR EXISTS (SELECT 1 FROM existing))
  RETURNING v.hash
)
SELECT
  EXISTS (SELECT 1 FROM ticket) AS valid,
  EXISTS (SELECT 1 FROM existing) AS already_registered,
  EXISTS (SELECT 1 FROM inserted) AS inserted;",
    ),
    // 電話登録済み判定($1 = party)
    #(
      "auth/phone_registered",
      "SELECT 1 AS ok
FROM auth.phone
WHERE party = $1;",
    ),
    // 再送時の既存チケット情報取得($1 = ticket_hash, $2 = party)
    #(
      "auth/phone_ticket_target",
      "SELECT
  target,
  resends,
  (used_at IS NULL AND expires_at > now()) AS live
FROM auth.ticket
WHERE hash = $1
  AND party = $2
  AND channel = 'phone';",
    ),
    // check_start: 登録済み番号再確認 SMS チケット発行・日次予算加算(独立 statement)
    // ($1 = ticket_hash, $2 = party, $3 = target_hmac, $4 = day_yyyy_mm_dd, $5 = cap_int)
    #(
      "auth/check_issue",
      "WITH eligible AS MATERIALIZED (
  SELECT p.id AS party, p.credential_version AS version, ph.phone_hmac
  FROM auth.party p
  JOIN auth.phone ph ON ph.party = p.id
  WHERE p.id = $2
    AND p.disabled_at IS NULL
), matched AS MATERIALIZED (
  SELECT 1
  FROM eligible e
  WHERE e.phone_hmac = $3
     OR e.phone_hmac = $3 || ':' || e.party
), budget AS MATERIALIZED (
  SELECT used FROM auth.day_budget WHERE day = $4::date AND kind = 'sms'
), sends AS MATERIALIZED (
  SELECT
    COALESCE(sum(1 + resends) FILTER (WHERE party = $2), 0) AS party_day,
    COALESCE(bool_or(sent_at > now() - interval '60 seconds') FILTER (WHERE party = $2), false) AS hot,
    COALESCE(sum(1 + resends) FILTER (WHERE target = $3 AND sent_at > now() - interval '1 hour'), 0) AS number_hour
  FROM auth.ticket
  WHERE channel IN ('phone', 'check')
    AND sent_at > now() - interval '24 hours'
), stale AS (
  DELETE FROM auth.ticket WHERE party = $2 AND sent_at <= now() - interval '24 hours'
), issued AS (
  INSERT INTO auth.ticket (
    hash, party, channel, purpose, target, code,
    credential_version, sent_at, expires_at, used_at
  )
  SELECT
    $1, e.party, 'check', 'verify', $3, 'pending',
    e.version, now(), now() + interval '15 minutes',
    CASE WHEN NOT EXISTS (SELECT 1 FROM matched) THEN now() ELSE NULL END
  FROM eligible e, sends s, budget b
  WHERE s.party_day < 5
    AND NOT s.hot
    AND s.number_hour < 3
    AND b.used < $5::integer
  RETURNING hash
), charged AS (
  UPDATE auth.day_budget
  SET used = used + 1, updated_at = now()
  WHERE day = $4::date
    AND kind = 'sms'
    AND EXISTS (SELECT 1 FROM issued)
)
SELECT
  EXISTS (SELECT 1 FROM eligible) AS eligible,
  EXISTS (SELECT 1 FROM matched) AS matched,
  EXISTS (SELECT 1 FROM issued) AS issued;",
    ),
    // check_start チケットへ context 束縛 HMAC を書き戻す
    // ($1 = ticket_hash, $2 = party, $3 = check_hmac)
    #(
      "auth/check_attach_session",
      "UPDATE auth.ticket
SET code = $3
WHERE hash = $1
  AND party = $2
  AND channel = 'check'
  AND used_at IS NULL
RETURNING hash;",
    ),
    // check_finish 試行回数加算($1 = ticket_hash, $2 = party)
    #(
      "auth/check_attempt",
      "UPDATE auth.ticket
SET attempts = attempts + 1
WHERE hash = $1
  AND party = $2
  AND channel = 'check'
  AND used_at IS NULL
  AND expires_at > now()
  AND attempts < 5
RETURNING code, attempts, target;",
    ),
    // check_finish: チケット消費と登録済み番号の最終照合($1 = ticket_hash, $2 = party)
    #(
      "auth/check_consume",
      "WITH ticket AS MATERIALIZED (
  SELECT t.hash, t.party, t.target
  FROM auth.ticket t
  WHERE t.hash = $1
    AND t.party = $2
    AND t.channel = 'check'
    AND t.used_at IS NULL
    AND t.expires_at > now()
  FOR UPDATE OF t
), spent AS (
  UPDATE auth.ticket v
  SET used_at = now()
  FROM ticket k
  WHERE v.hash = k.hash
  RETURNING v.hash
)
SELECT
  EXISTS (SELECT 1 FROM spent) AS valid,
  EXISTS (SELECT 1 FROM auth.phone ph WHERE ph.party = $2) AS has_phone,
  EXISTS (
    SELECT 1
    FROM ticket k
    JOIN auth.phone ph ON ph.party = k.party
    WHERE ph.phone_hmac = k.target
       OR ph.phone_hmac = k.target || ':' || k.party
  ) AS matched;",
    ),
  ]
}
