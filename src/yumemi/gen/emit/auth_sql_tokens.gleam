//// IdP 短命署名トークン・IdentityClient・Viewer SQL 辞書(spec-05、F12b)。

import gleam/list
import gleam/option.{None, Some}
import yumemi/gen/model.{type App}

fn has_identity_clients(auth: model.Auth) -> Bool {
  list.any(auth.clients, fn(client) {
    case client {
      model.IdentityClient(..) -> True
      _ -> False
    }
  })
}

/// 短命署名トークン・IdentityClient・Viewer SQL エントリ `(key, sql)` の一覧。
pub fn entries(app: App) -> List(#(String, String)) {
  case app.server.auth {
    None -> []
    Some(auth) -> {
      let identity_entries = case has_identity_clients(auth) {
        False -> []
        True -> [
          #(
            "auth/access_code_insert",
            "INSERT INTO auth.access_code (
  hash, client_path, party, code_challenge, created_at, expires_at
) VALUES (
  $1, $2, $3, $4, now(), now() + interval '60 seconds'
);",
          ),
          #(
            "auth/access_code_consume",
            "WITH prior AS MATERIALIZED (
  SELECT * FROM auth.access_code
  WHERE hash = $1 AND client_path = $2
  FOR UPDATE
),
used AS (
  UPDATE auth.access_code c
  SET used_at = now()
  FROM prior p
  WHERE c.hash = p.hash AND p.used_at IS NULL
  RETURNING c.hash
)
SELECT p.party,
       p.code_challenge,
       NOT EXISTS (SELECT 1 FROM used) AS reused,
       (p.expires_at > now()) AS live,
       pa.disabled_at,
       pa.revoke_pending_version,
       COALESCE(
         (SELECT b.provider FROM auth.browser b
          WHERE b.party = p.party AND b.revoked_at IS NULL AND b.expires_at > now() AND b.provider IS NOT NULL
          ORDER BY b.created_at DESC LIMIT 1),
         (SELECT i.provider FROM auth.identity i
          WHERE i.party = p.party
          ORDER BY i.last_sign_in_at DESC LIMIT 1),
         'password'
       ) AS provider,
       (SELECT jsonb_agg(jsonb_build_object(
          'source', src.source,
          'provider', src.provider,
          'ciphertext', encode(src.ciphertext, 'hex'),
          'nonce', encode(src.nonce, 'hex'),
          'hmac', src.hmac
        ) ORDER BY src.ord, src.ts DESC, src.provider ASC)
        FROM (
          SELECT 'identity'::text AS source, i.provider, i.email_ciphertext AS ciphertext, i.email_nonce AS nonce, NULL::text AS hmac, 1 AS ord, i.last_sign_in_at AS ts
          FROM auth.identity i
          WHERE i.party = p.party AND i.email_verified = true AND i.email_ciphertext IS NOT NULL AND i.email_nonce IS NOT NULL
          UNION ALL
          SELECT 'email'::text AS source, 'password'::text AS provider, e.email_ciphertext AS ciphertext, e.email_nonce AS nonce, lower(e.email_hmac) AS hmac, 2 AS ord, e.verified_at AS ts
          FROM auth.email e
          WHERE e.party = p.party AND e.verified_at IS NOT NULL AND e.email_ciphertext IS NOT NULL AND e.email_nonce IS NOT NULL
        ) src) AS verified_emails
FROM prior p
JOIN auth.party pa ON pa.id = p.party;",
          ),
        ]
      }

      let token_entries = case auth.short_tokens {
        None -> []
        Some(st) -> {
          let base = [
            #(
              "auth/signing_keys_live",
              "SELECT kid, state, public_jwk, sealed, created_at, promoted_at
FROM auth.signing_key
WHERE state <> 'retired'
ORDER BY created_at ASC;",
            ),
            #(
              "auth/signing_key_insert_current",
              "INSERT INTO auth.signing_key (kid, state, public_jwk, sealed, created_at, promoted_at)
VALUES ($1, 'current', $2::jsonb, $3, $4::timestamptz, $4::timestamptz)
ON CONFLICT (state) WHERE state = 'current' DO NOTHING;",
            ),
            #(
              "auth/signing_key_insert_next_if_absent",
              "INSERT INTO auth.signing_key (kid, state, public_jwk, sealed, created_at)
SELECT $1, 'next', $2::jsonb, $3, $4::timestamptz
WHERE NOT EXISTS (
  SELECT 1 FROM auth.signing_key WHERE state IN ('next', 'previous')
);",
            ),
            #(
              "auth/signing_key_retire_previous",
              "UPDATE auth.signing_key
SET state = 'retired', retired_at = $1::timestamptz
WHERE state = 'previous'
  AND EXISTS (
    SELECT 1 FROM auth.signing_key c
    WHERE c.state = 'current'
      AND c.promoted_at <= $1::timestamptz - interval '15 minutes'
  );",
            ),
            #(
              "auth/signing_key_demote_current",
              "UPDATE auth.signing_key SET state = 'previous' WHERE kid = $1 AND state = 'current';",
            ),
            #(
              "auth/signing_key_promote_next",
              "UPDATE auth.signing_key SET state = 'current', promoted_at = $2::timestamptz WHERE kid = $1 AND state = 'next';",
            ),
            #(
              "auth/proof_insert",
              "INSERT INTO auth.proof (
  hash, grant_id, party, client, entry, refresh_hash, created_at, expires_at
) VALUES (
  $1, $2::uuid, $3, $4, $5, $6, now(), $7::timestamptz
);",
            ),
            #(
              "auth/proof_owner_by_grant",
              "SELECT pr.party, pa.disabled_at
FROM auth.proof pr
JOIN auth.party pa ON pa.id = pr.party
WHERE pr.grant_id = $1::uuid
ORDER BY pr.created_at DESC
LIMIT 1;",
            ),
            #(
              "auth/proof_revoke_grant",
              "UPDATE auth.proof
SET revoked_at = now()
WHERE grant_id = $1::uuid AND revoked_at IS NULL
RETURNING hash;",
            ),
            #(
              "auth/proof_revoke_party",
              "UPDATE auth.proof
SET revoked_at = now()
WHERE party = $1 AND revoked_at IS NULL;",
            ),
            #(
              "auth/proof_revoke_by_refresh",
              "UPDATE auth.proof
SET revoked_at = now()
WHERE revoked_at IS NULL
  AND grant_id IN (SELECT grant_id FROM auth.proof WHERE refresh_hash = $1);",
            ),
            #(
              "auth/proof_revoke_by_client_token",
              "UPDATE auth.proof
SET revoked_at = now()
WHERE revoked_at IS NULL
  AND client = $2
  AND grant_id IN (
    SELECT grant_id FROM auth.proof
    WHERE (hash = $1 OR refresh_hash = $1) AND client = $2
  );",
            ),
            #(
              "auth/mint_insert",
              "INSERT INTO auth.mint (jti, party, client, aud, kid, at)
VALUES ($1::uuid, $2, $3, $4, $5, now());",
            ),
          ]

          let exchange_entries = case st.exchange {
            None -> []
            Some(_) -> [
              #(
                "auth/exchange_lookup_proof",
                "SELECT pr.client, pa.id AS party
FROM auth.proof pr
JOIN auth.party pa ON pa.id = pr.party
WHERE pr.hash = $1
  AND pr.revoked_at IS NULL
  AND pr.expires_at > now()
  AND pa.disabled_at IS NULL
  AND pa.revoke_pending_version IS NULL;",
              ),
              #(
                "auth/exchange_lookup_session",
                "SELECT $2::text AS client, pa.id AS party
FROM auth.browser b
JOIN auth.party pa ON pa.id = b.party
WHERE b.app_session_hash = $1
  AND b.revoked_at IS NULL
  AND b.expires_at > now()
  AND pa.disabled_at IS NULL
  AND pa.revoke_pending_version IS NULL
ORDER BY b.created_at DESC
LIMIT 1;",
              ),
              #(
                "auth/party_claims_for_jwt",
                "SELECT
  (SELECT i.login FROM auth.identity i
   WHERE i.party = $1 AND i.provider = 'github' AND i.login IS NOT NULL AND i.login <> ''
   LIMIT 1) AS github_login,
  (SELECT i.name FROM auth.identity i
   WHERE i.party = $1 AND i.name IS NOT NULL AND i.name <> ''
   ORDER BY CASE WHEN i.provider = 'github' THEN 0 ELSE 1 END, i.last_sign_in_at DESC
   LIMIT 1) AS display_name,
  COALESCE(
    (SELECT jsonb_build_object('ciphertext', encode(e.email_ciphertext, 'hex'), 'nonce', encode(e.email_nonce, 'hex'), 'hmac', lower(e.email_hmac))
     FROM auth.email e
     WHERE e.party = $1 AND e.verified_at IS NOT NULL AND e.email_ciphertext IS NOT NULL AND e.email_nonce IS NOT NULL),
    (SELECT jsonb_build_object('ciphertext', encode(i.email_ciphertext, 'hex'), 'nonce', encode(i.email_nonce, 'hex'))
     FROM auth.identity i
     WHERE i.party = $1 AND i.email_verified = true AND i.email_ciphertext IS NOT NULL AND i.email_nonce IS NOT NULL
     ORDER BY CASE WHEN i.provider = 'github' THEN 0 ELSE 1 END, i.last_sign_in_at DESC
     LIMIT 1)
  ) AS verified_email;",
              ),
            ]
          }

          let viewer_entries = case st.viewer {
            None -> []
            Some(_) -> [
              #(
                "auth/viewer_code_insert",
                "INSERT INTO auth.viewer_code (
  hash, party, host, code_challenge, created_at, expires_at
) VALUES (
  $1, $2, $3, $4, now(), now() + interval '60 seconds'
);",
              ),
              #(
                "auth/viewer_code_consume",
                "WITH prior AS MATERIALIZED (
  SELECT * FROM auth.viewer_code WHERE hash = $1 FOR UPDATE
),
used AS (
  UPDATE auth.viewer_code c
  SET used_at = now()
  FROM prior p
  WHERE c.hash = p.hash AND p.used_at IS NULL
  RETURNING c.hash
)
SELECT p.party,
       p.host,
       p.code_challenge,
       NOT EXISTS (SELECT 1 FROM used) AS reused,
       (p.expires_at > now()) AS live,
       pa.disabled_at,
       pa.revoke_pending_version,
       (SELECT COALESCE(NULLIF(i.login, ''), NULLIF(i.name, ''))
        FROM auth.identity i
        WHERE i.party = p.party
        ORDER BY CASE WHEN i.provider = 'github' THEN 0 ELSE 1 END, i.last_sign_in_at DESC
        LIMIT 1) AS display_name
FROM prior p
JOIN auth.party pa ON pa.id = p.party;",
              ),
            ]
          }

          list.flatten([base, exchange_entries, viewer_entries])
        }
      }

      list.append(identity_entries, token_entries)
    }
  }
}
