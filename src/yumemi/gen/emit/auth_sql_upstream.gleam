//// IdP 上流 OAuth SQL 辞書(spec-04)。
//// Google OIDC / GitHub App の state 束ね・サインイン解決(same_email 真理値表)・
//// link(10 分新鮮度 / 同一ブラウザ束ね)・unlink(最後の有効手段保護と失効)・
//// 別手段ブラウザの app_session_hash 更新を出力する。

import gleam/list
import gleam/option.{None, Some}
import yumemi/gen/model.{type App}

fn has_upstream(auth: model.Auth) -> Bool {
  list.contains(auth.methods, model.GoogleMethod)
  || list.contains(auth.methods, model.GitHubMethod)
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

fn conditional_unlink_revoke_ctes(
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
  FROM bumped bp
  WHERE o.party = bp.party AND o.used_at IS NULL
  RETURNING o.hash
)"
  }
  let identity_cte = case identity {
    False -> ""
    True -> ", revoked_access_codes AS (
  UPDATE auth.access_code ac
  SET used_at = now()
  FROM bumped bp
  WHERE ac.party = bp.party AND ac.used_at IS NULL
  RETURNING ac.hash
)"
  }
  let proof_cte = case short_tokens {
    False -> ""
    True -> ", revoked_proofs AS (
  UPDATE auth.proof pr
  SET revoked_at = now()
  FROM bumped bp
  WHERE pr.party = bp.party AND pr.revoked_at IS NULL
  RETURNING pr.hash
)"
  }
  let viewer_cte = case viewer {
    False -> ""
    True -> ", revoked_viewer_codes AS (
  UPDATE auth.viewer_code vc
  SET used_at = now()
  FROM bumped bp
  WHERE vc.party = bp.party AND vc.used_at IS NULL
  RETURNING vc.hash
)"
  }
  oauth_cte <> identity_cte <> proof_cte <> viewer_cte
}

pub fn entries(app: App) -> List(#(String, String)) {
  case app.server.auth {
    None -> []
    Some(auth) ->
      case has_upstream(auth) {
        False -> []
        True -> {
          let extra_ctes =
            conditional_unlink_revoke_ctes(
              has_oauth_clients(auth),
              has_identity_clients(auth),
              has_short_tokens(auth),
              has_viewer(auth),
            )
          [
            #(
              "auth/upstream_state_insert",
              "INSERT INTO auth.upstream_state (
  hash, provider, intent, verifier, nonce, return_to,
  cookie_hash, browser_hash, created_at, expires_at
)
VALUES (
  $1, $2, $3, $4, $5, $6,
  $7, $8, now(), now() + interval '10 minutes'
);",
            ),
            #(
              "auth/upstream_state_consume",
              "UPDATE auth.upstream_state
SET used_at = now()
WHERE hash = $1
  AND provider = $2
  AND cookie_hash = $3
  AND used_at IS NULL
  AND expires_at > now()
RETURNING intent, verifier, nonce, return_to, browser_hash;",
            ),
            #(
              "auth/upstream_state_discard",
              "UPDATE auth.upstream_state
SET used_at = COALESCE(used_at, now())
WHERE hash = $1
  AND provider = $2
  AND used_at IS NULL;",
            ),
            #(
              "auth/upstream_signin_resolve",
              "WITH existing_row AS MATERIALIZED (
  SELECT i.party, p.disabled_at
  FROM auth.identity i
  JOIN auth.party p ON p.id = i.party
  WHERE i.provider = $1 AND i.provider_uid = $2
), existing_identity AS MATERIALIZED (
  UPDATE auth.identity i
  SET login = $3,
      name = $4,
      email_hmac = $5,
      email_ciphertext = CASE WHEN $6::text IS NULL THEN NULL ELSE decode($6, 'hex') END,
      email_nonce = CASE WHEN $7::text IS NULL THEN NULL ELSE decode($7, 'hex') END,
      email_verified = $8::boolean,
      last_sign_in_at = now()
  FROM existing_row er
  WHERE i.provider = $1
    AND i.provider_uid = $2
    AND er.disabled_at IS NULL
  RETURNING i.party
), merge_candidates AS MATERIALIZED (
  SELECT p.id AS party, p.disabled_at
  FROM auth.party p
  LEFT JOIN auth.password pw ON pw.party = p.id
  WHERE $9::boolean
    AND NOT EXISTS (SELECT 1 FROM existing_row)
    AND (
      EXISTS (
        SELECT 1 FROM auth.email e
        WHERE e.party = p.id
          AND e.email_hmac = $5
          AND e.verified_at IS NOT NULL
          AND e.email_ciphertext IS NOT NULL
          AND NOT COALESCE(pw.reset_required, false)
      )
      OR EXISTS (
        SELECT 1 FROM auth.identity i2
        WHERE i2.party = p.id
          AND i2.email_hmac = $5
          AND i2.email_verified = true
          AND i2.email_ciphertext IS NOT NULL
      )
    )
  LIMIT 2
), chosen_merge AS MATERIALIZED (
  SELECT mc.party, mc.disabled_at
  FROM merge_candidates mc
  WHERE (SELECT count(*) FROM merge_candidates) = 1
    AND NOT EXISTS (
      SELECT 1 FROM auth.identity i3
      WHERE i3.party = mc.party AND i3.provider = $1
    )
), created_party AS (
  INSERT INTO auth.party (id, created_at)
  SELECT $10, now()
  WHERE NOT EXISTS (SELECT 1 FROM existing_row)
    AND NOT EXISTS (SELECT 1 FROM chosen_merge)
  RETURNING id, credential_version, revoke_pending_version
), attached_identity AS (
  INSERT INTO auth.identity (
    provider, provider_uid, party, login, name,
    email_hmac, email_ciphertext, email_nonce, email_verified,
    created_at, last_sign_in_at
  )
  SELECT
    $1, $2, target_party.id, $3, $4,
    $5,
    CASE WHEN $6::text IS NULL THEN NULL ELSE decode($6, 'hex') END,
    CASE WHEN $7::text IS NULL THEN NULL ELSE decode($7, 'hex') END,
    $8::boolean,
    now(), now()
  FROM (
    SELECT party AS id FROM chosen_merge WHERE disabled_at IS NULL
    UNION ALL
    SELECT id FROM created_party
  ) target_party
  RETURNING party
)
SELECT
  r.party,
  r.version,
  r.revoke_pending_version,
  r.disabled,
  r.is_new_party
FROM (
  SELECT
    p.id AS party,
    p.credential_version AS version,
    p.revoke_pending_version,
    (p.disabled_at IS NOT NULL) AS disabled,
    false AS is_new_party
  FROM auth.party p
  WHERE p.id = COALESCE(
    (SELECT party FROM existing_row),
    (SELECT party FROM chosen_merge)
  )
  UNION ALL
  SELECT
    cp.id AS party,
    cp.credential_version AS version,
    cp.revoke_pending_version,
    false AS disabled,
    true AS is_new_party
  FROM created_party cp
  JOIN attached_identity ai ON ai.party = cp.id
) r
LIMIT 1;",
            ),
            #(
              "auth/link_browser_check",
              "SELECT
  b.party,
  (b.created_at > now() - interval '10 minutes') AS fresh,
  EXISTS (
    SELECT 1 FROM auth.identity i WHERE i.party = b.party AND i.provider = $2
  ) AS already_has_provider
FROM auth.browser b
JOIN auth.party p ON p.id = b.party
WHERE b.hash = $1
  AND b.revoked_at IS NULL
  AND b.expires_at > now()
  AND p.disabled_at IS NULL;",
            ),
            #(
              "auth/link_list",
              "SELECT
  ARRAY(
    SELECT i.provider
    FROM auth.identity i
    WHERE i.party = p.id
    ORDER BY i.created_at ASC, i.provider ASC
  ) AS providers,
  EXISTS (
    SELECT 1
    FROM auth.password pw
    JOIN auth.email e ON e.party = pw.party
    WHERE pw.party = p.id
      AND pw.password_hash IS NOT NULL
      AND NOT pw.reset_required
      AND e.verified_at IS NOT NULL
      AND e.email_ciphertext IS NOT NULL
  ) AS has_valid_password
FROM auth.party p
WHERE p.id = $1
  AND p.disabled_at IS NULL;",
            ),
            #(
              "auth/link_attach",
              "INSERT INTO auth.identity (
  provider, provider_uid, party, login, name,
  email_hmac, email_ciphertext, email_nonce, email_verified,
  created_at, last_sign_in_at
)
VALUES (
  $1, $2, $3, $4, $5,
  $6,
  CASE WHEN $7::text IS NULL THEN NULL ELSE decode($7, 'hex') END,
  CASE WHEN $8::text IS NULL THEN NULL ELSE decode($8, 'hex') END,
  $9::boolean,
  now(), now()
)
ON CONFLICT DO NOTHING
RETURNING party;",
            ),
            #(
              "auth/browser_update_session",
              "UPDATE auth.browser
SET app_session_hash = $2,
    expires_at = $3::timestamptz
WHERE hash = $1
  AND revoked_at IS NULL
RETURNING party;",
            ),
            #(
              "auth/unlink_identity",
              "WITH locked AS MATERIALIZED (
  SELECT p.id AS party
  FROM auth.party p
  WHERE p.id = $1
  FOR UPDATE
), target_ident AS MATERIALIZED (
  SELECT i.provider
  FROM auth.identity i
  JOIN locked l ON l.party = i.party
  WHERE i.provider = $2
  FOR UPDATE OF i
), remaining AS MATERIALIZED (
  SELECT
    (
      EXISTS (
        SELECT 1
        FROM auth.password pw
        JOIN auth.email e ON e.party = pw.party
        WHERE pw.party = $1
          AND pw.password_hash IS NOT NULL
          AND NOT pw.reset_required
          AND e.verified_at IS NOT NULL
          AND e.email_ciphertext IS NOT NULL
      )
      OR EXISTS (
        SELECT 1
        FROM auth.identity i2
        WHERE i2.party = $1
          AND i2.provider <> $2
      )
    ) AS has_other_method
  FROM target_ident
), removed AS (
  DELETE FROM auth.identity i
  USING remaining r
  WHERE i.party = $1
    AND i.provider = $2
    AND r.has_other_method
  RETURNING i.party
), bumped AS (
  UPDATE auth.party p
  SET credential_version = p.credential_version + 1,
      revoke_pending_version = p.credential_version + 1
  FROM removed rm
  WHERE p.id = rm.party
  RETURNING p.id AS party, p.credential_version AS version
), browsers AS (
  UPDATE auth.browser b
  SET revoked_at = now()
  FROM bumped bp
  WHERE b.party = bp.party
    AND b.provider = $2
    AND b.revoked_at IS NULL
), tickets AS (
  UPDATE auth.ticket tk
  SET used_at = COALESCE(tk.used_at, now()),
      pending_password = NULL,
      pending_scheme = NULL,
      replay = NULL
  FROM bumped bp
  WHERE tk.party = bp.party AND tk.used_at IS NULL
)" <> extra_ctes <> "
SELECT
  EXISTS (SELECT 1 FROM target_ident) AS existed,
  COALESCE((SELECT has_other_method FROM remaining), true) AS allowed,
  (SELECT version FROM bumped) AS version;",
            ),
          ]
        }
      }
  }
}
