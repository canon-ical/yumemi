//// IdP OAuth 2.1 SQL 辞書(spec-05、F12a)。
//// `auth/hit_take` は `auth_sql_core.gleam` の 5 引数版を共用するため、ここには定義しない。
//// `auth/proof_*` の台帳結線 SQL は `auth_sql_tokens.gleam`(F12b)の担当。

import gleam/list
import gleam/option.{None, Some}
import yumemi/gen/model.{type App}

fn has_dcr(auth: model.Auth) -> Bool {
  list.any(auth.clients, fn(client) {
    case client {
      model.DcrClient(..) -> True
      _ -> False
    }
  })
}

fn has_cimd(auth: model.Auth) -> Bool {
  list.any(auth.clients, fn(client) {
    case client {
      model.CimdClient(..) -> True
      _ -> False
    }
  })
}

fn has_static(auth: model.Auth) -> Bool {
  list.any(auth.clients, fn(client) {
    case client {
      model.StaticClient(..) -> True
      _ -> False
    }
  })
}

/// OAuth 2.1 SQL エントリ `(key, sql)` の一覧。
pub fn entries(app: App) -> List(#(String, String)) {
  case app.server.auth {
    None -> []
    Some(auth) -> {
      let dcr = has_dcr(auth)
      let cimd = has_cimd(auth)
      let static = has_static(auth)
      let oauth = dcr || cimd || static

      let always = [
        #(
          "auth/browser_for_oauth",
          "SELECT b.party,
       (b.revoked_at IS NULL AND b.expires_at > now()) AS browser_live,
       p.credential_version,
       p.revoke_pending_version,
       p.disabled_at
FROM auth.browser b
JOIN auth.party p ON p.id = b.party
WHERE b.hash = $1;",
        ),
        #(
          "auth/party_pending_revokes",
          "SELECT id, revoke_pending_version
FROM auth.party
WHERE revoke_pending_version IS NOT NULL
LIMIT 50;",
        ),
      ]

      let dcr_entries = case dcr {
        False -> []
        True -> [
          #(
            "auth/oauth_register_dcr",
            "INSERT INTO auth.oauth_client (
  id, kind, name, redirect_uris, allowed_entries, auth_method, secret_hash, metadata_url, fetched_at, created_at
) VALUES (
  $1, 'dcr', $2, $3::text[], $4::text[], 'none', NULL, NULL, NULL, now()
)
RETURNING id, extract(epoch FROM created_at)::bigint AS issued_at;",
          ),
          #(
            "auth/oauth_dcr_client",
            "SELECT id, kind, name, redirect_uris, allowed_entries, auth_method, secret_hash
FROM auth.oauth_client
WHERE id = $1 AND kind = 'dcr';",
          ),
        ]
      }

      let cimd_entries = case cimd {
        False -> []
        True -> [
          #(
            "auth/oauth_cimd_cached",
            "SELECT id, kind, name, redirect_uris, allowed_entries, auth_method, secret_hash, metadata_url, fetched_at
FROM auth.oauth_client
WHERE id = $1 AND kind = 'cimd' AND fetched_at > now() - interval '1 hour';",
          ),
          #(
            "auth/oauth_upsert_cimd",
            "INSERT INTO auth.oauth_client (
  id, kind, name, redirect_uris, allowed_entries, auth_method, secret_hash, metadata_url, fetched_at, created_at
) VALUES (
  $1, 'cimd', $2, $3::text[], $4::text[], 'none', NULL, $1, now(), now()
)
ON CONFLICT (id) DO UPDATE SET
  kind = 'cimd',
  name = EXCLUDED.name,
  redirect_uris = EXCLUDED.redirect_uris,
  allowed_entries = EXCLUDED.allowed_entries,
  auth_method = 'none',
  secret_hash = NULL,
  metadata_url = EXCLUDED.metadata_url,
  fetched_at = now()
RETURNING id, kind, name, redirect_uris, allowed_entries, auth_method, secret_hash;",
          ),
        ]
      }

      let static_entries = case static {
        False -> []
        True -> [
          #(
            "auth/oauth_upsert_static",
            "INSERT INTO auth.oauth_client (
  id, kind, name, redirect_uris, allowed_entries, auth_method, secret_hash, metadata_url, fetched_at, created_at
) VALUES (
  $1, 'static', $2, $3::text[], $4::text[], $5, $6, NULL, NULL, now()
)
ON CONFLICT (id) DO UPDATE SET
  kind = 'static',
  name = EXCLUDED.name,
  redirect_uris = EXCLUDED.redirect_uris,
  allowed_entries = EXCLUDED.allowed_entries,
  auth_method = EXCLUDED.auth_method,
  secret_hash = EXCLUDED.secret_hash,
  metadata_url = NULL,
  fetched_at = NULL
RETURNING id, kind, name, redirect_uris, allowed_entries, auth_method, secret_hash;",
          ),
        ]
      }

      let oauth_entries = case oauth {
        False -> []
        True -> [
          #(
            "auth/oauth_touch_client",
            "UPDATE auth.oauth_client SET last_used_at = now() WHERE id = $1;",
          ),
          #(
            "auth/oauth_issue_code",
            "WITH issued AS (
  INSERT INTO auth.oauth_code (
    hash, client, party, resource, entry, subject_kind, subject_id,
    redirect_uri, code_challenge, credential_version, created_at, expires_at
  )
  SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, p.credential_version, now(), now() + interval '10 minutes'
  FROM auth.party p
  WHERE p.id = $3
    AND p.credential_version = $10::integer
    AND p.revoke_pending_version IS NULL
    AND p.disabled_at IS NULL
  RETURNING client
),
touched AS (
  UPDATE auth.oauth_client c
  SET last_used_at = now()
  FROM issued i
  WHERE c.id = i.client
)
SELECT client FROM issued;",
          ),
          #(
            "auth/oauth_consume_code",
            "WITH prior AS MATERIALIZED (
  SELECT * FROM auth.oauth_code WHERE hash = $1 FOR UPDATE
),
spent AS (
  UPDATE auth.oauth_code c
  SET used_at = now()
  FROM prior p
  WHERE c.hash = p.hash AND p.used_at IS NULL
  RETURNING c.hash
)
SELECT p.client, p.party, p.resource, p.entry, p.subject_kind, p.subject_id,
       p.redirect_uri, p.code_challenge, p.credential_version, p.grant_id,
       NOT EXISTS (SELECT 1 FROM spent) AS reused,
       (p.expires_at > now()) AS live,
       pa.credential_version AS current_version,
       pa.revoke_pending_version AS pending_version,
       pa.disabled_at
FROM prior p
JOIN auth.party pa ON pa.id = p.party;",
          ),
          #(
            "auth/oauth_code_set_grant",
            "UPDATE auth.oauth_code SET grant_id = $2::uuid WHERE hash = $1;",
          ),
        ]
      }

      list.flatten([
        always,
        dcr_entries,
        cimd_entries,
        static_entries,
        oauth_entries,
      ])
    }
  }
}
