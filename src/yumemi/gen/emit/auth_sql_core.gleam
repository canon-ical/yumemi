//// IdP コア SQL 辞書(spec-03 / spec-04)。
//// パスワード認証・チケット・ブラウザ・5 引数 auth/hit_take・日次予算・掃除の全コア SQL を出力する。
//// ロック取得順は常に `auth.party FOR UPDATE` -> `auth.day_budget FOR UPDATE` -> 子テーブル。
//// Case R-2(same_email: Merge)および auth/consume_verify_ticket は
//// `i.email_verified = true AND i.email_ciphertext IS NOT NULL`(プロバイダ限定なし)の統合版。

import gleam/int
import gleam/list
import gleam/option.{None, Some}
import yumemi/gen/model.{type App}

fn reset_misses(party_expr: String) -> String {
  "(
  SELECT coalesce(sum(m.attempts - (m.passed_at IS NOT NULL)::int), 0)
  FROM auth.ticket m
  WHERE m.party = " <> party_expr <> "
    AND m.channel = 'email'
    AND m.purpose = 'reset'
    AND m.sent_at > now() - interval '24 hours'
)"
}

fn has_oauth_clients(auth: model.Auth) -> Bool {
  list.any(auth.clients, fn(client) {
    case client {
      model.DcrClient(..) | model.CimdClient(..) | model.StaticClient(..) ->
        True
      model.IdentityClient(..) -> False
    }
  })
}

fn has_identity_clients(auth: model.Auth) -> Bool {
  list.any(auth.clients, fn(client) {
    case client {
      model.IdentityClient(..) -> True
      _ -> False
    }
  })
}

fn has_short_tokens(auth: model.Auth) -> Bool {
  option.is_some(auth.short_tokens)
}

fn has_viewer(auth: model.Auth) -> Bool {
  case auth.short_tokens {
    Some(model.ShortTokens(viewer: Some(_), ..)) -> True
    _ -> False
  }
}

fn retention_days(auth: model.Auth) -> Int {
  int.max(31, auth.session_days + 1)
}

fn conditional_revoke_ctes(
  bp_alias: String,
  oauth: Bool,
  identity: Bool,
  short_tokens: Bool,
  viewer: Bool,
) -> String {
  let oauth_cte = case oauth {
    False -> ""
    True -> ", revoked_codes AS (
  UPDATE auth.oauth_code o
  SET used_at = now()
  FROM " <> bp_alias <> " bp
  WHERE o.party = bp.party AND o.used_at IS NULL
  RETURNING o.hash
)"
  }
  let identity_cte = case identity {
    False -> ""
    True -> ", revoked_access_codes AS (
  UPDATE auth.access_code ac
  SET used_at = now()
  FROM " <> bp_alias <> " bp
  WHERE ac.party = bp.party AND ac.used_at IS NULL
  RETURNING ac.hash
)"
  }
  let proof_cte = case short_tokens {
    False -> ""
    True -> ", revoked_proofs AS (
  UPDATE auth.proof pr
  SET revoked_at = now()
  FROM " <> bp_alias <> " bp
  WHERE pr.party = bp.party AND pr.revoked_at IS NULL
  RETURNING pr.hash
)"
  }
  let viewer_cte = case viewer {
    False -> ""
    True -> ", revoked_viewer_codes AS (
  UPDATE auth.viewer_code vc
  SET used_at = now()
  FROM " <> bp_alias <> " bp
  WHERE vc.party = bp.party AND vc.used_at IS NULL
  RETURNING vc.hash
)"
  }
  oauth_cte <> identity_cte <> proof_cte <> viewer_cte
}

fn conditional_verify_revoke_ctes(
  oauth: Bool,
  identity: Bool,
  short_tokens: Bool,
  viewer: Bool,
) -> String {
  let oauth_cte = case oauth {
    False -> ""
    True ->
      ", revoked_codes AS (
  UPDATE auth.oauth_code o
  SET used_at = now()
  FROM bumped bp
  WHERE bp.bumped_flag AND o.party = bp.party AND o.used_at IS NULL
  RETURNING o.hash
)"
  }
  let identity_cte = case identity {
    False -> ""
    True ->
      ", revoked_access_codes AS (
  UPDATE auth.access_code ac
  SET used_at = now()
  FROM bumped bp
  WHERE bp.bumped_flag AND ac.party = bp.party AND ac.used_at IS NULL
  RETURNING ac.hash
)"
  }
  let proof_cte = case short_tokens {
    False -> ""
    True ->
      ", revoked_proofs AS (
  UPDATE auth.proof pr
  SET revoked_at = now()
  FROM bumped bp
  WHERE bp.bumped_flag AND pr.party = bp.party AND pr.revoked_at IS NULL
  RETURNING pr.hash
)"
  }
  let viewer_cte = case viewer {
    False -> ""
    True ->
      ", revoked_viewer_codes AS (
  UPDATE auth.viewer_code vc
  SET used_at = now()
  FROM bumped bp
  WHERE bp.bumped_flag AND vc.party = bp.party AND vc.used_at IS NULL
  RETURNING vc.hash
)"
  }
  oauth_cte <> identity_cte <> proof_cte <> viewer_cte
}

/// コア SQL エントリ `(key, sql)` の一覧。
pub fn entries(app: App) -> List(#(String, String)) {
  case app.server.auth {
    None -> []
    Some(auth) -> {
      let oauth = has_oauth_clients(auth)
      let identity = has_identity_clients(auth)
      let tokens = has_short_tokens(auth)
      let viewer = has_viewer(auth)
      let keep = int.to_string(retention_days(auth))
      let revoke_extra =
        conditional_revoke_ctes("bp", oauth, identity, tokens, viewer)
      let verify_revoke_extra =
        conditional_verify_revoke_ctes(oauth, identity, tokens, viewer)

      let base = [
        #(
          "auth/lock_party",
          "SELECT id, credential_version, revoke_pending_version, disabled_at
FROM auth.party
WHERE id = $1
FOR UPDATE;",
        ),
        #(
          "auth/lock_party_by_ticket",
          "SELECT p.id, p.credential_version, p.revoke_pending_version, p.disabled_at
FROM auth.party p
JOIN auth.ticket t ON t.party = p.id
WHERE t.hash = $1 AND t.channel = 'email' AND t.purpose = $2
FOR UPDATE OF p;",
        ),
        #(
          "auth/email_lookup",
          "SELECT
  p.id AS party,
  p.credential_version,
  p.revoke_pending_version,
  p.disabled_at,
  p.mail_stopped_at,
  encode(e.email_ciphertext, 'hex') AS ciphertext,
  encode(e.email_nonce, 'hex') AS nonce,
  lower(e.email_hmac) AS email_hmac,
  e.verified_at,
  pw.password_hash,
  pw.password_scheme,
  coalesce(pw.failed_attempts, 0) AS failed_attempts,
  pw.locked_until,
  coalesce(pw.reset_required, false) AS reset_required,
  pw.initial_code_expires_at
FROM auth.email e
JOIN auth.party p ON p.id = e.party
LEFT JOIN auth.password pw ON pw.party = p.id
WHERE e.email_hmac = $1;",
        ),
        #(
          "auth/signup_merge_lookup",
          "SELECT
  p.id AS party,
  p.disabled_at IS NOT NULL AS disabled,
  EXISTS (SELECT 1 FROM auth.email e WHERE e.party = p.id) AS has_other_email
FROM auth.party p
WHERE EXISTS (
  SELECT 1 FROM auth.identity i
  WHERE i.party = p.id
    AND i.email_hmac = $1
    AND i.email_verified = true
    AND i.email_ciphertext IS NOT NULL
)
LIMIT 2;",
        ),
        #(
          "auth/signup_insert",
          "WITH p AS (
  INSERT INTO auth.party (id, credential_version, created_at)
  VALUES ($1, 0, now())
  RETURNING id
), e AS (
  INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at)
  SELECT id, $2, decode($3, 'hex'), decode($4, 'hex'), NULL, now()
  FROM p
  RETURNING party
)
INSERT INTO auth.password (party, password_hash, password_scheme, updated_at)
SELECT party, $5, $6, now()
FROM e
RETURNING party;",
        ),
        #(
          "auth/signup_reattach",
          "WITH target AS MATERIALIZED (
  SELECT p.id AS party
  FROM auth.email e
  JOIN auth.party p ON p.id = e.party
  LEFT JOIN auth.password pw ON pw.party = p.id
  WHERE e.email_hmac = $1
    AND e.email_ciphertext IS NULL
    AND e.email_nonce IS NULL
    AND (pw.party IS NULL OR pw.password_hash IS NULL)
    AND p.disabled_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM auth.identity i WHERE i.party = p.id)
  FOR UPDATE OF p
), bumped AS (
  UPDATE auth.party p
  SET credential_version = p.credential_version + 1
  FROM target t
  WHERE p.id = t.party
  RETURNING p.id AS party
), restored_email AS (
  UPDATE auth.email e
  SET email_ciphertext = decode($2, 'hex'),
      email_nonce = decode($3, 'hex'),
      verified_at = NULL,
      updated_at = now()
  FROM bumped b
  WHERE e.party = b.party
  RETURNING e.party
), restored_pw AS (
  INSERT INTO auth.password (party, password_hash, password_scheme, failed_attempts, locked_until, reset_required, initial_code_expires_at, updated_at)
  SELECT party, $4, $5, 0, NULL, false, NULL, now()
  FROM restored_email
  ON CONFLICT (party) DO UPDATE
  SET password_hash = EXCLUDED.password_hash,
      password_scheme = EXCLUDED.password_scheme,
      failed_attempts = 0,
      locked_until = NULL,
      reset_required = false,
      initial_code_expires_at = NULL,
      updated_at = now()
  RETURNING party
)
SELECT party FROM restored_pw;",
        ),
        #("auth/issue_email_ticket", "WITH eligible AS MATERIALIZED (
  SELECT p.id AS party, p.credential_version
  FROM auth.party p
  LEFT JOIN auth.email e ON e.party = p.id
  LEFT JOIN auth.password pw ON pw.party = p.id
  WHERE p.id = $2
    AND p.disabled_at IS NULL
    AND (
      ($6 = 'reset' AND e.email_ciphertext IS NOT NULL AND pw.password_hash IS NOT NULL)
      OR (
        $6 = 'verify'
        AND (pw.party IS NULL OR NOT pw.reset_required)
        AND (
          (e.email_ciphertext IS NOT NULL AND e.verified_at IS NULL AND (pw.password_hash IS NOT NULL OR $4::text IS NOT NULL))
          OR (
            $7::boolean
            AND e.party IS NULL
            AND $4::text IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM auth.identity i
              WHERE i.party = p.id AND i.email_verified = true AND i.email_ciphertext IS NOT NULL
            )
          )
        )
      )
    )
), recent AS MATERIALIZED (
  SELECT
    count(*) + coalesce(sum(resends), 0) AS sends,
    coalesce(bool_or(sent_at > now() - interval '60 seconds'), false) AS hot
  FROM auth.ticket
  WHERE party = $2
    AND channel = 'email'
    AND purpose = $6
    AND sent_at > now() - interval '24 hours'
), stale AS (
  DELETE FROM auth.ticket
  WHERE party = $2 AND sent_at <= now() - interval '24 hours'
  RETURNING hash
), issued AS (
  INSERT INTO auth.ticket (
    hash, party, channel, purpose, code, credential_version,
    sent_at, expires_at, pending_password, pending_scheme
  )
  SELECT
    $1, e.party, 'email', $6, $3, e.credential_version,
    now(), now() + interval '15 minutes', $4, $5
  FROM eligible e, recent r
  WHERE (r.sends < 5 OR $6 = 'reset')
    AND NOT r.hot
    AND ($6 <> 'reset' OR " <> reset_misses("$2") <> " < 10)
  RETURNING hash
)
SELECT
  EXISTS (SELECT 1 FROM eligible) AS eligible,
  EXISTS (SELECT 1 FROM issued) AS issued
FROM recent;"),
        #(
          "auth/discard_ticket",
          "UPDATE auth.ticket
SET used_at = coalesce(used_at, now()),
    pending_password = NULL,
    pending_scheme = NULL,
    replay = NULL
WHERE hash = $1;",
        ),
        #(
          "auth/verify_attempt",
          "UPDATE auth.ticket
SET attempts = attempts + 1
WHERE hash = $1
  AND channel = 'email'
  AND purpose = 'verify'
  AND passed_at IS NULL
  AND used_at IS NULL
  AND expires_at > now()
  AND attempts < 5
RETURNING party, code, attempts;",
        ),
        #("auth/consume_verify_ticket", "WITH locked_party AS MATERIALIZED (
  SELECT p.id AS party, p.credential_version
  FROM auth.party p
  JOIN auth.ticket t ON t.party = p.id
  WHERE t.hash = $1
    AND t.channel = 'email'
    AND t.purpose = 'verify'
    AND p.disabled_at IS NULL
  FOR UPDATE OF p
), ticket AS MATERIALIZED (
  SELECT t.hash, t.party, t.credential_version, t.pending_password, t.pending_scheme
  FROM auth.ticket t
  JOIN locked_party lp ON lp.party = t.party AND lp.credential_version = t.credential_version
  LEFT JOIN auth.email e ON e.party = lp.party
  LEFT JOIN auth.password pw ON pw.party = lp.party
  WHERE t.hash = $1
    AND t.channel = 'email'
    AND t.purpose = 'verify'
    AND t.used_at IS NULL
    AND t.expires_at > now()
    AND (pw.party IS NULL OR NOT pw.reset_required)
    AND NOT EXISTS (
      SELECT 1 FROM auth.email ev
      WHERE ev.party = lp.party AND ev.verified_at IS NOT NULL
    )
    AND (
      (e.email_ciphertext IS NOT NULL AND e.verified_at IS NULL)
      OR (
        $2::boolean
        AND e.party IS NULL
        AND t.pending_password IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM auth.identity i
          WHERE i.party = lp.party AND i.email_verified = true AND i.email_ciphertext IS NOT NULL
        )
      )
    )
  FOR UPDATE OF t
), upserted_email AS (
  INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at)
  SELECT
    t.party,
    coalesce(e.email_hmac, id_mail.email_hmac),
    coalesce(e.email_ciphertext, id_mail.email_ciphertext),
    coalesce(e.email_nonce, id_mail.email_nonce),
    now(),
    now()
  FROM ticket t
  LEFT JOIN auth.email e ON e.party = t.party
  LEFT JOIN LATERAL (
    SELECT i.email_hmac, i.email_ciphertext, i.email_nonce
    FROM auth.identity i
    WHERE i.party = t.party AND i.email_verified = true AND i.email_ciphertext IS NOT NULL
    ORDER BY i.last_sign_in_at DESC, i.provider ASC
    LIMIT 1
  ) id_mail ON true
  WHERE coalesce(e.email_hmac, id_mail.email_hmac) IS NOT NULL
  ON CONFLICT (party) DO UPDATE
    SET verified_at = now(), updated_at = now()
    WHERE auth.email.email_ciphertext IS NOT NULL AND auth.email.verified_at IS NULL
  RETURNING party
), upserted_pw AS (
  INSERT INTO auth.password (party, password_hash, password_scheme, failed_attempts, locked_until, reset_required, initial_code_expires_at, updated_at)
  SELECT t.party, t.pending_password, t.pending_scheme, 0, NULL, false, NULL, now()
  FROM ticket t
  JOIN upserted_email ue ON ue.party = t.party
  WHERE t.pending_password IS NOT NULL
  ON CONFLICT (party) DO UPDATE
    SET password_hash = EXCLUDED.password_hash,
        password_scheme = EXCLUDED.password_scheme,
        failed_attempts = 0,
        locked_until = NULL,
        reset_required = false,
        initial_code_expires_at = NULL,
        updated_at = now()
  RETURNING party
), bumped AS (
  UPDATE auth.party p
  SET credential_version = CASE WHEN t.pending_password IS NULL THEN p.credential_version ELSE p.credential_version + 1 END,
      revoke_pending_version = CASE WHEN t.pending_password IS NULL THEN p.revoke_pending_version ELSE p.credential_version + 1 END
  FROM ticket t
  JOIN upserted_email ue ON ue.party = t.party
  WHERE p.id = t.party
  RETURNING p.id AS party, p.credential_version AS version, p.revoke_pending_version, (t.pending_password IS NOT NULL) AS bumped_flag
), revoked_browsers AS (
  UPDATE auth.browser b
  SET revoked_at = now()
  FROM bumped bp
  WHERE bp.bumped_flag AND b.party = bp.party AND b.revoked_at IS NULL
  RETURNING b.hash
), spent_tickets AS (
  UPDATE auth.ticket v
  SET used_at = coalesce(v.used_at, now()),
      pending_password = NULL,
      pending_scheme = NULL
  FROM bumped bp
  WHERE v.party = bp.party AND v.channel = 'email'
  RETURNING v.hash
)" <> verify_revoke_extra <> "
SELECT party, version, revoke_pending_version
FROM bumped;"),
        #(
          "auth/ticket_owner",
          "SELECT
  t.party,
  coalesce(pw.reset_required, false) AS reset_required
FROM auth.ticket t
JOIN auth.party p ON p.id = t.party
LEFT JOIN auth.password pw ON pw.party = p.id
WHERE t.hash = $1
  AND t.channel = 'email'
  AND t.purpose = $2
  AND p.disabled_at IS NULL;",
        ),
        #(
          "auth/party_email_address",
          "SELECT
  p.disabled_at IS NOT NULL AS disabled,
  p.mail_stopped_at IS NOT NULL AS stopped,
  coalesce(
    encode(e.email_ciphertext, 'hex'),
    CASE WHEN $2::boolean THEN encode(id_mail.email_ciphertext, 'hex') END
  ) AS ciphertext,
  coalesce(
    encode(e.email_nonce, 'hex'),
    CASE WHEN $2::boolean THEN encode(id_mail.email_nonce, 'hex') END
  ) AS nonce,
  CASE
    WHEN e.email_ciphertext IS NOT NULL THEN lower(e.email_hmac)
    ELSE NULL
  END AS email_hmac,
  CASE
    WHEN e.email_ciphertext IS NOT NULL THEN e.verified_at IS NOT NULL
    WHEN $2::boolean AND id_mail.email_ciphertext IS NOT NULL THEN true
    ELSE false
  END AS verified
FROM auth.party p
LEFT JOIN auth.email e ON e.party = p.id
LEFT JOIN LATERAL (
  SELECT i.email_ciphertext, i.email_nonce
  FROM auth.identity i
  WHERE i.party = p.id AND i.email_verified = true AND i.email_ciphertext IS NOT NULL
  ORDER BY i.last_sign_in_at DESC, i.provider ASC
  LIMIT 1
) id_mail ON true
WHERE p.id = $1;",
        ),
        #("auth/resend_email_ticket", "WITH ticket AS MATERIALIZED (
  SELECT t.hash
  FROM auth.ticket t
  JOIN auth.party p ON p.id = t.party AND p.credential_version = t.credential_version
  LEFT JOIN auth.email e ON e.party = p.id
  WHERE t.hash = $1
    AND t.party = $2
    AND t.channel = 'email'
    AND t.purpose = $4
    AND t.used_at IS NULL
    AND t.passed_at IS NULL
    AND t.expires_at > now()
    AND t.attempts < 5
    AND p.disabled_at IS NULL
    AND (
      ($4 = 'reset' AND e.email_ciphertext IS NOT NULL)
      OR (
        $4 = 'verify'
        AND (
          (e.email_ciphertext IS NOT NULL AND e.verified_at IS NULL)
          OR (
            $5::boolean
            AND e.party IS NULL
            AND t.pending_password IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM auth.identity i
              WHERE i.party = p.id AND i.email_verified = true AND i.email_ciphertext IS NOT NULL
            )
          )
        )
      )
    )
  FOR UPDATE OF t
), recent AS MATERIALIZED (
  SELECT
    count(*) + coalesce(sum(resends), 0) AS sends,
    coalesce(bool_or(sent_at > now() - interval '60 seconds'), false) AS hot
  FROM auth.ticket
  WHERE party = $2
    AND channel = 'email'
    AND purpose = $4
    AND sent_at > now() - interval '24 hours'
), resent AS (
  UPDATE auth.ticket t
  SET code = $3,
      resends = t.resends + 1,
      sent_at = now(),
      expires_at = now() + interval '15 minutes'
  FROM ticket k, recent r
  WHERE t.hash = k.hash
    AND t.resends < 3
    AND (r.sends < 5 OR $4 = 'reset')
    AND NOT r.hot
    AND ($4 <> 'reset' OR " <> reset_misses("$2") <> " < 10)
  RETURNING t.hash
)
SELECT
  EXISTS (SELECT 1 FROM ticket) AS valid,
  EXISTS (SELECT 1 FROM resent) AS resent
FROM recent;"),
        #(
          "auth/signin_failed",
          "UPDATE auth.password pw
SET failed_attempts = pw.failed_attempts + 1,
    locked_until = CASE
      WHEN pw.failed_attempts + 1 >= $3::integer THEN now() + make_interval(secs => $4::integer)
      ELSE pw.locked_until
    END,
    updated_at = now()
FROM auth.party p
WHERE pw.party = $1
  AND p.id = pw.party
  AND p.credential_version = $2::integer
  AND (pw.locked_until IS NULL OR pw.locked_until <= now());",
        ),
        #(
          "auth/signin_clear_failures",
          "UPDATE auth.password pw
SET failed_attempts = 0,
    locked_until = NULL,
    updated_at = now()
FROM auth.party p
WHERE pw.party = $1
  AND p.id = pw.party
  AND p.credential_version = $2::integer;",
        ),
        #(
          "auth/signin_rehash",
          "UPDATE auth.password pw
SET password_hash = $3,
    password_scheme = $4,
    updated_at = now()
FROM auth.party p
WHERE pw.party = $1
  AND p.id = pw.party
  AND p.credential_version = $2::integer
  AND pw.password_scheme IS NOT DISTINCT FROM $5;",
        ),
        #("auth/reset_attempt", "UPDATE auth.ticket t
SET attempts = t.attempts + 1
FROM auth.party p
WHERE t.hash = $1
  AND p.id = t.party
  AND p.disabled_at IS NULL
  AND t.channel = 'email'
  AND t.purpose = 'reset'
  AND t.passed_at IS NULL
  AND t.used_at IS NULL
  AND t.expires_at > now()
  AND t.attempts < 5
  AND " <> reset_misses("t.party") <> " < 10
RETURNING t.party, t.code, t.attempts;"),
        #(
          "auth/pass_reset_code",
          "UPDATE auth.ticket t
SET passed_at = now(),
    expires_at = now() + interval '15 minutes'
FROM auth.party p
WHERE t.hash = $1
  AND t.channel = 'email'
  AND t.purpose = 'reset'
  AND t.passed_at IS NULL
  AND t.used_at IS NULL
  AND t.expires_at > now()
  AND p.id = t.party
  AND p.disabled_at IS NULL
  AND p.credential_version = t.credential_version
RETURNING t.party;",
        ),
        #("auth/reset_set_password", "WITH locked_party AS MATERIALIZED (
  SELECT p.id, p.credential_version, p.disabled_at
  FROM auth.party p
  JOIN auth.ticket t ON t.party = p.id
  WHERE t.hash = $1 AND t.channel = 'email' AND t.purpose = 'reset'
  FOR UPDATE OF p
), ticket AS MATERIALIZED (
  SELECT t.hash, t.party, t.credential_version
  FROM auth.ticket t
  JOIN locked_party p ON p.id = t.party
  WHERE t.hash = $1
    AND t.channel = 'email'
    AND t.purpose = 'reset'
    AND t.passed_at IS NOT NULL
    AND t.used_at IS NULL
    AND t.expires_at > now()
    AND p.disabled_at IS NULL
  FOR UPDATE OF t
), bp AS (
  UPDATE auth.party p
  SET credential_version = p.credential_version + 1,
      revoke_pending_version = p.credential_version + 1
  FROM ticket t
  JOIN auth.password pw ON pw.party = t.party
  WHERE p.id = t.party
    AND p.credential_version = t.credential_version
    AND pw.password_hash IS NOT NULL
  RETURNING p.id AS party, p.credential_version AS version
), updated_pw AS (
  UPDATE auth.password pw
  SET password_hash = $2,
      password_scheme = $3,
      failed_attempts = 0,
      locked_until = NULL,
      reset_required = false,
      initial_code_expires_at = NULL,
      updated_at = now()
  FROM bp
  WHERE pw.party = bp.party
  RETURNING pw.party
), verified_email AS (
  UPDATE auth.email e
  SET verified_at = coalesce(e.verified_at, now()),
      updated_at = now()
  FROM bp
  WHERE e.party = bp.party AND e.email_ciphertext IS NOT NULL
  RETURNING e.party
), revoked_browsers AS (
  UPDATE auth.browser b
  SET revoked_at = now()
  FROM bp
  WHERE b.party = bp.party AND b.revoked_at IS NULL
  RETURNING b.hash
), spent_tickets AS (
  UPDATE auth.ticket v
  SET used_at = coalesce(v.used_at, now()),
      pending_password = NULL,
      pending_scheme = NULL,
      replay = NULL
  FROM bp
  WHERE v.party = bp.party AND v.used_at IS NULL
  RETURNING v.hash
)" <> revoke_extra <> "
SELECT
  EXISTS (SELECT 1 FROM ticket) AS ticket_valid,
  bp.party,
  bp.version
FROM (VALUES (1)) AS one(n)
LEFT JOIN bp ON true;"),
        #(
          "auth/password_credential",
          "SELECT
  p.id AS party,
  p.credential_version,
  p.revoke_pending_version,
  p.disabled_at,
  pw.password_hash,
  pw.password_scheme,
  pw.reset_required
FROM auth.party p
JOIN auth.password pw ON pw.party = p.id
WHERE p.id = $1 AND p.disabled_at IS NULL;",
        ),
        #("auth/change_password", "WITH locked_party AS MATERIALIZED (
  SELECT id
  FROM auth.party
  WHERE id = $1 AND disabled_at IS NULL
  FOR UPDATE
), bp AS (
  UPDATE auth.party p
  SET credential_version = p.credential_version + 1,
      revoke_pending_version = p.credential_version + 1
  FROM locked_party lp
  JOIN auth.password pw ON pw.party = lp.id
  WHERE p.id = lp.id
    AND p.credential_version = $2::integer
    AND pw.password_hash IS NOT NULL
    AND NOT pw.reset_required
  RETURNING p.id AS party, p.credential_version AS version
), updated_pw AS (
  UPDATE auth.password pw
  SET password_hash = $3,
      password_scheme = $4,
      failed_attempts = 0,
      locked_until = NULL,
      updated_at = now()
  FROM bp
  WHERE pw.party = bp.party
  RETURNING pw.party
), revoked_browsers AS (
  UPDATE auth.browser b
  SET revoked_at = now()
  FROM bp
  WHERE b.party = bp.party AND b.revoked_at IS NULL
  RETURNING b.hash
), spent_tickets AS (
  UPDATE auth.ticket v
  SET used_at = coalesce(v.used_at, now()),
      pending_password = NULL,
      pending_scheme = NULL,
      replay = NULL
  FROM bp
  WHERE v.party = bp.party AND v.used_at IS NULL
  RETURNING v.hash
)" <> revoke_extra <> "
SELECT party, version FROM bp;"),
        #("auth/revoke_party_all", "WITH locked_party AS MATERIALIZED (
  SELECT id FROM auth.party WHERE id = $1 FOR UPDATE
), bp AS (
  UPDATE auth.party p
  SET credential_version = p.credential_version + 1,
      revoke_pending_version = p.credential_version + 1,
      disabled_at = CASE WHEN $2::boolean THEN coalesce(p.disabled_at, now()) ELSE p.disabled_at END
  FROM locked_party lp
  WHERE p.id = lp.id
  RETURNING p.id AS party, p.credential_version AS version
), revoked_browsers AS (
  UPDATE auth.browser b
  SET revoked_at = now()
  FROM bp
  WHERE b.party = bp.party AND b.revoked_at IS NULL
  RETURNING b.hash
), spent_tickets AS (
  UPDATE auth.ticket v
  SET used_at = coalesce(v.used_at, now()),
      pending_password = NULL,
      pending_scheme = NULL,
      replay = NULL
  FROM bp
  WHERE v.party = bp.party AND v.used_at IS NULL
  RETURNING v.hash
)" <> revoke_extra <> "
SELECT party, version FROM bp;"),
        #(
          "auth/clear_revoke_pending",
          "UPDATE auth.party
SET revoke_pending_version = CASE
  WHEN revoke_pending_version <= $2::integer THEN NULL
  ELSE revoke_pending_version
END
WHERE id = $1;",
        ),
        #(
          "auth/browser_issue",
          "INSERT INTO auth.browser (hash, party, app_session_hash, provider, created_at, expires_at)
SELECT $1, p.id, $3, $4, now(), $5::timestamptz
FROM auth.party p
WHERE p.id = $2
  AND p.credential_version = $6::integer
  AND p.disabled_at IS NULL
RETURNING hash;",
        ),
        #(
          "auth/browser_resolve",
          "SELECT
  b.party,
  b.app_session_hash,
  b.provider,
  b.created_at,
  b.expires_at,
  p.credential_version,
  p.revoke_pending_version
FROM auth.browser b
JOIN auth.party p ON p.id = b.party
WHERE b.hash = $1
  AND b.revoked_at IS NULL
  AND b.expires_at > now()
  AND p.disabled_at IS NULL;",
        ),
        #(
          "auth/browser_revoke",
          "UPDATE auth.browser
SET revoked_at = now()
WHERE hash = $1 AND revoked_at IS NULL;",
        ),
        #(
          "auth/mail_stop",
          "UPDATE auth.party
SET mail_stopped_at = coalesce(mail_stopped_at, now())
WHERE id = $1
RETURNING id;",
        ),
        #(
          "auth/day_budget_ensure",
          "INSERT INTO auth.day_budget (day, kind, used, updated_at)
VALUES ($1::date, $2, 0, now())
ON CONFLICT (day, kind) DO NOTHING;",
        ),
        #(
          "auth/day_budget_lock",
          "SELECT used
FROM auth.day_budget
WHERE day = $1::date AND kind = $2
FOR UPDATE;",
        ),
        #(
          "auth/day_budget_peek",
          "SELECT coalesce(
  (SELECT used FROM auth.day_budget WHERE day = $1::date AND kind = $2),
  0
) AS used;",
        ),
        #(
          "auth/day_budget_take",
          "UPDATE auth.day_budget
SET used = used + 1,
    updated_at = now()
WHERE day = $1::date
  AND kind = $2
  AND used * 100 < $3::bigint * $4::bigint
RETURNING used;",
        ),
        #(
          "auth/hit_take",
          "WITH pruned AS (
  DELETE FROM auth.hit
  WHERE scope = $1
    AND key_hmac = $2
    AND at <= $3::timestamptz - make_interval(secs => $4::integer)
  RETURNING id
), counted AS MATERIALIZED (
  SELECT count(*) AS n
  FROM auth.hit
  WHERE scope = $1
    AND key_hmac = $2
    AND at > $3::timestamptz - make_interval(secs => $4::integer)
)
INSERT INTO auth.hit (scope, key_hmac, at)
SELECT $1, $2, $3::timestamptz
FROM counted
WHERE n < $5::integer
RETURNING id;",
        ),
        #(
          "auth/cron_lease_take",
          "INSERT INTO auth.cron_lease (cron, at)
VALUES ($1, $2::timestamptz)
ON CONFLICT (cron, at) DO NOTHING
RETURNING 1;",
        ),
        #(
          "auth/sweep_tickets",
          "DELETE FROM auth.ticket WHERE expires_at < $1::timestamptz - interval '1 day';",
        ),
        #(
          "auth/sweep_browsers",
          "DELETE FROM auth.browser WHERE expires_at < $1::timestamptz - interval '1 day';",
        ),
        #(
          "auth/sweep_upstream_states",
          "DELETE FROM auth.upstream_state WHERE expires_at < $1::timestamptz - interval '1 day';",
        ),
        #(
          "auth/sweep_hits",
          "DELETE FROM auth.hit WHERE at < $1::timestamptz - interval '2 hours';",
        ),
        #(
          "auth/sweep_day_budgets",
          "DELETE FROM auth.day_budget WHERE day < ($1::timestamptz - interval '14 days')::date;",
        ),
        #(
          "auth/sweep_system_nonces",
          "DELETE FROM auth.system_nonce WHERE at < $1::timestamptz - interval '10 minutes';",
        ),
        #(
          "auth/sweep_cron_leases",
          "DELETE FROM auth.cron_lease WHERE at < $1::timestamptz - interval '7 days';",
        ),
      ]

      let oauth_sweeps = case oauth {
        False -> []
        True -> [
          #(
            "auth/sweep_oauth_codes",
            "DELETE FROM auth.oauth_code WHERE expires_at < $1::timestamptz - interval '1 day';",
          ),
          #("auth/sweep_oauth_dcr_clients", "DELETE FROM auth.oauth_client
WHERE kind = 'dcr'
  AND created_at < $1::timestamptz - interval '24 hours'
  AND (last_used_at IS NULL OR last_used_at < $1::timestamptz - interval '" <> keep <> " days');"),
        ]
      }
      let identity_sweeps = case identity {
        False -> []
        True -> [
          #(
            "auth/sweep_access_codes",
            "DELETE FROM auth.access_code WHERE expires_at < $1::timestamptz - interval '1 day';",
          ),
        ]
      }
      let token_sweeps = case tokens {
        False -> []
        True -> [
          #(
            "auth/sweep_proofs",
            "DELETE FROM auth.proof WHERE expires_at < $1::timestamptz - interval '"
              <> keep
              <> " days';",
          ),
          #(
            "auth/sweep_mints",
            "DELETE FROM auth.mint WHERE at < $1::timestamptz - interval '90 days';",
          ),
        ]
      }
      let viewer_sweeps = case viewer {
        False -> []
        True -> [
          #(
            "auth/sweep_viewer_codes",
            "DELETE FROM auth.viewer_code WHERE expires_at < $1::timestamptz - interval '1 day';",
          ),
        ]
      }

      let system_revoke_extra =
        conditional_revoke_ctes("bumped", oauth, identity, tokens, viewer)
      let system_entries = [
        #(
          "auth/system_nonce_take",
          "WITH swept AS (
  DELETE FROM auth.system_nonce WHERE at < $3::timestamptz
)
INSERT INTO auth.system_nonce (nonce, at)
VALUES ($1, $2::timestamptz)
ON CONFLICT (nonce) DO NOTHING
RETURNING 1;",
        ),
        #(
          "auth/verification",
          "SELECT
  (
    EXISTS (
      SELECT 1 FROM auth.email e
      WHERE e.party = p.id
        AND e.verified_at IS NOT NULL
        AND e.email_ciphertext IS NOT NULL
    )
    OR EXISTS (
      SELECT 1 FROM auth.identity i
      WHERE i.party = p.id
    )
  ) AS email,
  (ph.party IS NOT NULL) AS phone,
  ph.verified_at AS phone_at,
  ARRAY(
    SELECT i.provider
    FROM auth.identity i
    WHERE i.party = p.id
    ORDER BY i.created_at ASC, i.provider ASC
  ) AS providers
FROM auth.party p
LEFT JOIN auth.phone ph ON ph.party = p.id
WHERE p.id = $1
  AND p.disabled_at IS NULL;",
        ),
        #(
          "auth/party_of_email_verified",
          "SELECT p.id AS party, COALESCE(pw.reset_required, false) AS bound
FROM auth.party p
LEFT JOIN auth.password pw ON pw.party = p.id
WHERE p.disabled_at IS NULL
  AND (
    EXISTS (
      SELECT 1 FROM auth.email e
      WHERE e.party = p.id
        AND e.email_hmac = $1
        AND e.verified_at IS NOT NULL
        AND e.email_ciphertext IS NOT NULL
    )
    OR EXISTS (
      SELECT 1 FROM auth.identity i
      WHERE i.party = p.id
        AND i.email_hmac = $1
        AND i.email_verified = true
        AND i.email_ciphertext IS NOT NULL
    )
  )
LIMIT 2;",
        ),
        #(
          "auth/party_of_email_any",
          "SELECT p.id AS party, COALESCE(pw.reset_required, false) AS bound
FROM auth.party p
LEFT JOIN auth.password pw ON pw.party = p.id
WHERE p.disabled_at IS NULL
  AND (
    EXISTS (
      SELECT 1 FROM auth.email e
      WHERE e.party = p.id
        AND e.email_hmac = $1
    )
    OR EXISTS (
      SELECT 1 FROM auth.identity i
      WHERE i.party = p.id
        AND i.email_hmac = $1
        AND i.email_verified = true
        AND i.email_ciphertext IS NOT NULL
    )
  )
LIMIT 2;",
        ),
        #(
          "auth/party_of_github_login",
          "SELECT p.id AS party, COALESCE(pw.reset_required, false) AS bound
FROM auth.identity i
JOIN auth.party p ON p.id = i.party
LEFT JOIN auth.password pw ON pw.party = p.id
WHERE i.provider = 'github'
  AND i.login IS NOT NULL
  AND lower(i.login) = lower($1)
  AND p.disabled_at IS NULL
LIMIT 2;",
        ),
        #(
          "auth/party_info",
          "SELECT
  p.id AS party,
  (pw.password_hash IS NOT NULL AND NOT pw.reset_required) AS has_password,
  encode(e.email_ciphertext, 'hex') AS pw_email_ct,
  encode(e.email_nonce, 'hex') AS pw_email_nonce,
  lower(e.email_hmac) AS pw_email_hmac,
  (e.verified_at IS NOT NULL AND e.email_ciphertext IS NOT NULL) AS pw_email_verified,
  COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'provider', i.provider,
        'login', i.login,
        'name', i.name,
        'email_ct', encode(i.email_ciphertext, 'hex'),
        'email_nonce', encode(i.email_nonce, 'hex'),
        'email_verified', i.email_verified,
        'created_at', i.created_at,
        'last_sign_in_at', i.last_sign_in_at
      )
      ORDER BY i.last_sign_in_at DESC, i.created_at ASC, i.provider ASC
    )
    FROM auth.identity i
    WHERE i.party = p.id
  ), '[]'::jsonb) AS identities
FROM auth.party p
LEFT JOIN auth.password pw ON pw.party = p.id
LEFT JOIN auth.email e ON e.party = p.id
WHERE p.id = $1
  AND p.disabled_at IS NULL;",
        ),
        #(
          "auth/party_names",
          "SELECT
  p.id AS party,
  encode(e.email_ciphertext, 'hex') AS pw_email_ct,
  encode(e.email_nonce, 'hex') AS pw_email_nonce,
  lower(e.email_hmac) AS pw_email_hmac,
  (e.verified_at IS NOT NULL AND e.email_ciphertext IS NOT NULL) AS pw_email_verified,
  (
    SELECT i.login
    FROM auth.identity i
    WHERE i.party = p.id AND i.provider = 'github' AND i.login IS NOT NULL AND i.login <> ''
    LIMIT 1
  ) AS github_login,
  (
    SELECT i.name
    FROM auth.identity i
    WHERE i.party = p.id AND i.name IS NOT NULL AND i.name <> ''
    ORDER BY i.last_sign_in_at DESC, i.provider ASC
    LIMIT 1
  ) AS display_name,
  (
    SELECT jsonb_build_object('ct', encode(i.email_ciphertext, 'hex'), 'nonce', encode(i.email_nonce, 'hex'))
    FROM auth.identity i
    WHERE i.party = p.id AND i.email_verified = true AND i.email_ciphertext IS NOT NULL
    ORDER BY i.last_sign_in_at DESC, i.provider ASC
    LIMIT 1
  ) AS id_verified_email
FROM auth.party p
LEFT JOIN auth.email e ON e.party = p.id
WHERE p.id = ANY($1::text[])
  AND p.disabled_at IS NULL;",
        ),
        #(
          "auth/client_names",
          "SELECT id, name
FROM auth.oauth_client
WHERE id = ANY($1::text[]);",
        ),
        #(
          "auth/invite_lookup",
          "SELECT
  e.party,
  p.disabled_at IS NOT NULL AS disabled,
  COALESCE(pw.reset_required, false) AS reset_required,
  EXISTS (
    SELECT 1 FROM auth.identity i
    JOIN auth.party ip ON ip.id = i.party
    WHERE $2::boolean
      AND i.email_hmac = $1
      AND i.email_verified = true
      AND i.email_ciphertext IS NOT NULL
  ) AS identity_taken
FROM (VALUES (1)) v
LEFT JOIN auth.email e ON e.email_hmac = $1
LEFT JOIN auth.party p ON p.id = e.party
LEFT JOIN auth.password pw ON pw.party = e.party;",
        ),
        #(
          "auth/invite_insert",
          "WITH p AS (
  INSERT INTO auth.party (id, created_at)
  VALUES ($1, now())
  RETURNING id
), em AS (
  INSERT INTO auth.email (party, email_hmac, email_ciphertext, email_nonce, verified_at, updated_at)
  SELECT id, $2, decode($3, 'hex'), decode($4, 'hex'), NULL, now() FROM p
  RETURNING party
)
INSERT INTO auth.password (
  party, password_hash, password_scheme, failed_attempts, locked_until,
  reset_required, initial_code_expires_at, updated_at
)
SELECT party, $5, $6, 0, NULL, true, now() + interval '7 days', now() FROM em
RETURNING party;",
        ),
        #(
          "auth/reissue",
          "WITH target AS MATERIALIZED (
  SELECT p.id AS party
  FROM auth.party p
  JOIN auth.email e ON e.party = p.id
  JOIN auth.password pw ON pw.party = p.id
  WHERE p.id = $1
    AND p.disabled_at IS NULL
    AND e.email_hmac = $2
    AND pw.reset_required = true
  FOR UPDATE OF p, pw
), bumped AS (
  UPDATE auth.party p
  SET credential_version = p.credential_version + 1
  FROM target t
  WHERE p.id = t.party
  RETURNING p.id
), updated AS (
  UPDATE auth.password pw
  SET password_hash = $3,
      password_scheme = $4,
      initial_code_expires_at = now() + interval '7 days',
      failed_attempts = 0,
      locked_until = NULL,
      updated_at = now()
  FROM bumped b
  WHERE pw.party = b.id
  RETURNING pw.party
), spent AS (
  UPDATE auth.ticket tk
  SET used_at = COALESCE(tk.used_at, now()),
      pending_password = NULL,
      pending_scheme = NULL
  FROM updated u
  WHERE tk.party = u.party
    AND tk.channel = 'email'
    AND tk.used_at IS NULL
  RETURNING tk.hash
)
SELECT party FROM updated;",
        ),
        #(
          "auth/mail_recipient",
          "SELECT
  p.disabled_at IS NOT NULL AS disabled,
  p.mail_stopped_at IS NOT NULL AS stopped,
  COALESCE(
    CASE
      WHEN e.verified_at IS NOT NULL AND e.email_ciphertext IS NOT NULL AND e.email_nonce IS NOT NULL
      THEN jsonb_build_object('ct', encode(e.email_ciphertext, 'hex'), 'nonce', encode(e.email_nonce, 'hex'), 'hmac', lower(e.email_hmac))
    END,
    (
      SELECT jsonb_build_object('ct', encode(i.email_ciphertext, 'hex'), 'nonce', encode(i.email_nonce, 'hex'))
      FROM auth.identity i
      WHERE i.party = p.id
        AND i.email_verified = true
        AND i.email_ciphertext IS NOT NULL
        AND i.email_nonce IS NOT NULL
      ORDER BY i.last_sign_in_at DESC, i.provider ASC
      LIMIT 1
    )
  ) AS recipient
FROM auth.party p
LEFT JOIN auth.email e ON e.party = p.id
WHERE p.id = $1;",
        ),
        #(
          "auth/day_budget_take_mail",
          "INSERT INTO auth.day_budget (day, kind, used, updated_at)
SELECT $1::date, 'mail', 1, now()
WHERE $2::bigint * $3::bigint > 0
ON CONFLICT (day, kind) DO UPDATE
SET used = auth.day_budget.used + 1,
    updated_at = now()
WHERE auth.day_budget.used * 100 < $2::bigint * $3::bigint
RETURNING used;",
        ),
        #("auth/erase_party", "WITH locked AS MATERIALIZED (
  SELECT id FROM auth.party WHERE id = $1 FOR UPDATE
), bumped AS (
  UPDATE auth.party p
  SET credential_version = p.credential_version + 1,
      revoke_pending_version = p.credential_version + 1
  FROM locked l
  WHERE p.id = l.id
  RETURNING p.id AS party, p.credential_version AS version
), pw AS (
  UPDATE auth.password w
  SET password_hash = NULL,
      password_scheme = NULL,
      failed_attempts = 0,
      locked_until = NULL,
      reset_required = false,
      initial_code_expires_at = NULL,
      updated_at = now()
  FROM bumped b
  WHERE w.party = b.party
), em AS (
  UPDATE auth.email e
  SET email_ciphertext = NULL,
      email_nonce = NULL,
      verified_at = NULL,
      updated_at = now()
  FROM bumped b
  WHERE e.party = b.party
), ph AS (
  DELETE FROM auth.phone WHERE party IN (SELECT party FROM bumped)
), idents AS (
  DELETE FROM auth.identity WHERE party IN (SELECT party FROM bumped)
), tickets AS (
  DELETE FROM auth.ticket WHERE party IN (SELECT party FROM bumped)
), browsers AS (
  UPDATE auth.browser
  SET revoked_at = now()
  WHERE party IN (SELECT party FROM bumped) AND revoked_at IS NULL
)" <> system_revoke_extra <> "
SELECT party, version FROM bumped;"),
        #("auth/drop_party", "WITH locked AS MATERIALIZED (
  SELECT id FROM auth.party WHERE id = $1 FOR UPDATE
), bumped AS (
  UPDATE auth.party p
  SET credential_version = p.credential_version + 1,
      revoke_pending_version = p.credential_version + 1
  FROM locked l
  WHERE p.id = l.id
  RETURNING p.id AS party, p.credential_version AS version
), pw AS (
  DELETE FROM auth.password WHERE party IN (SELECT party FROM bumped)
), em AS (
  DELETE FROM auth.email WHERE party IN (SELECT party FROM bumped)
), ph AS (
  DELETE FROM auth.phone WHERE party IN (SELECT party FROM bumped)
), idents AS (
  DELETE FROM auth.identity WHERE party IN (SELECT party FROM bumped)
), tickets AS (
  DELETE FROM auth.ticket WHERE party IN (SELECT party FROM bumped)
), browsers AS (
  UPDATE auth.browser
  SET revoked_at = now()
  WHERE party IN (SELECT party FROM bumped) AND revoked_at IS NULL
)" <> system_revoke_extra <> "
SELECT party, version FROM bumped;"),
        #("auth/disable_party", "WITH locked AS MATERIALIZED (
  SELECT id FROM auth.party WHERE id = $1 FOR UPDATE
), bumped AS (
  UPDATE auth.party p
  SET disabled_at = COALESCE(p.disabled_at, now()),
      credential_version = p.credential_version + 1,
      revoke_pending_version = p.credential_version + 1
  FROM locked l
  WHERE p.id = l.id
  RETURNING p.id AS party, p.credential_version AS version
), tickets AS (
  UPDATE auth.ticket
  SET used_at = COALESCE(used_at, now()),
      pending_password = NULL,
      pending_scheme = NULL,
      replay = NULL
  WHERE party IN (SELECT party FROM bumped) AND used_at IS NULL
), browsers AS (
  UPDATE auth.browser
  SET revoked_at = now()
  WHERE party IN (SELECT party FROM bumped) AND revoked_at IS NULL
)" <> system_revoke_extra <> "
SELECT party, version FROM bumped;"),
      ]

      list.flatten([
        base,
        system_entries,
        oauth_sweeps,
        identity_sweeps,
        token_sweeps,
        viewer_sweeps,
      ])
    }
  }
}
