//// yumemi 認証 IdP 生成器(spec-01 / spec-02 / spec-03 / spec-05)。
//// `app.server.auth == None` のときは空リスト `[]` を返し、既存アプリに 1 バイトも影響しない。
////
//// 出力ファイル(`auth != None`):
//// - `db/auth/auth.sql` (コア 12 表、冪等 DDL)
//// - `db/auth/oauth.sql` (`clients != []` 時。`IdentityClient` 宣言時のみ `auth.access_code`、確定 Static は初期 UPSERT)
//// - `db/auth/short_tokens.sql` (`short_tokens != None` 時。4 表、冪等 DDL)
//// - `src/gen/auth/config.mjs` (flat snake_case texts + spec-05 正規化スキーマ)
//// - `src/gen/auth/sql.mjs` (`auth_sql_{core,upstream,phone,oauth,tokens}` を結合)
//// - `src/gen/auth/shell.mjs` (Workers 殻、`../../../yumemi/yumemi/...`、0.20.0 DB ドライバ追従 + `guardedDatabase`)
//// - `src/gen/auth/shell.lambda.mjs` (`Lambda` 宣言時、0.20.0 Lambda DB ドライバ追従 + `guardedDatabase`)
//// - `src/gen/auth/build.mjs` (`targets != None` 時)
//// - `src/gen/auth/targets.json` (常時)

import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/auth_text
import yumemi/gen/database
import yumemi/gen/digest
import yumemi/gen/emit/auth_sql_core
import yumemi/gen/emit/auth_sql_oauth
import yumemi/gen/emit/auth_sql_phone
import yumemi/gen/emit/auth_sql_tokens
import yumemi/gen/emit/auth_sql_upstream
import yumemi/gen/emit/auth_ui
import yumemi/gen/emit/back
import yumemi/gen/emit/hash
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/face
import yumemi/gen/model.{type App}
import yumemi/gen/source.{type Unit}
import yumemi/gen/targets

@external(javascript, "../../gen_ffi.mjs", "json_string")
fn json_string(text: String) -> String

/// `src/gen/auth/*` は `src/gen/*` より 1 階層深いため、yumemi への相対道は `../` が 3 回。
const server_root = "../../../yumemi/yumemi/server/"

const auth_root = "../../../yumemi/yumemi/auth/"

const release = "0.16.0"

const cron_schedule = "0 * * * *"

const cron_scheduler = "cron(0 * * * ? *)"

pub fn emit(
  app: App,
  units: List(Unit),
  hashes: hash.Hashes,
  app_pkg: String,
) -> List(File) {
  emit_with_ui(app, units, hashes, app_pkg, None)
}

pub fn emit_with_ui(
  app: App,
  units: List(Unit),
  hashes: hash.Hashes,
  app_pkg: String,
  ui: option.Option(auth_ui.BrandUi),
) -> List(File) {
  case app.server.auth {
    None -> []
    Some(auth) -> {
      let resolved_ui = case ui {
        Some(built) -> built
        None -> auth_ui.default_for_brand(auth.brand)
      }
      let header = back.back_hash(units, hashes)
      let all_entries = face.http_entries(units)
      let workers = workers_enabled(app)
      let lambda = lambda_enabled(app)
      let declared_targets = case app.server.targets {
        Some(ts) -> ts
        None -> [model.WorkersTarget]
      }
      let ddl_files =
        list.flatten([
          [File(path: "db/auth/auth.sql", text: auth_sql_ddl())],
          case auth.clients {
            [] -> []
            _ -> [
              File(path: "db/auth/oauth.sql", text: oauth_sql_ddl(auth.clients)),
            ]
          },
          case auth.short_tokens {
            None -> []
            Some(_) -> [
              File(
                path: "db/auth/short_tokens.sql",
                text: short_tokens_sql_ddl(),
              ),
            ]
          },
        ])
      let code_files =
        list.flatten([
          [
            File(
              path: "src/gen/auth/config.mjs",
              text: config_mjs(app, auth, all_entries, resolved_ui),
            ),
            File(path: "src/gen/auth/sql.mjs", text: sql_mjs(app)),
            File(
              path: "src/gen/auth/targets.json",
              text: targets_json(
                app,
                auth,
                all_entries,
                declared_targets,
                header,
                app_pkg,
                workers,
                lambda,
              ),
            ),
          ],
          case app.server.targets {
            Some(ts) -> [build_mjs(ts, header)]
            None -> []
          },
          case workers {
            True -> [
              File(
                path: "src/gen/auth/shell.mjs",
                text: workers_shell_mjs(app, auth, header),
              ),
            ]
            False -> []
          },
          case lambda {
            True -> [
              File(
                path: "src/gen/auth/shell.lambda.mjs",
                text: lambda_shell_mjs(
                  app,
                  auth,
                  all_entries,
                  declared_targets,
                  header,
                ),
              ),
            ]
            False -> []
          },
        ])
      list.append(ddl_files, code_files)
    }
  }
}

fn workers_enabled(app: App) -> Bool {
  case app.server.targets {
    None -> True
    Some(ts) -> list.contains(ts, model.WorkersTarget)
  }
}

fn lambda_enabled(app: App) -> Bool {
  case app.server.targets {
    None -> False
    Some(ts) -> targets.has_lambda(ts)
  }
}

// ── SQL DDL 出力 ─────────────────────────────────────────────────────────────

fn generated_sql(name: String, body: String) -> String {
  "-- GENERATED from yumemi auth."
  <> name
  <> " [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

fn sql_literal(text: String) -> String {
  "'" <> string.replace(text, "'", "''") <> "'"
}

fn sql_text_array(items: List(String)) -> String {
  "ARRAY[" <> string.join(list.map(items, sql_literal), ", ") <> "]::text[]"
}

/// `db/auth/auth.sql` — コア 12 表(spec-01 / spec-03 完全一致)。
pub fn auth_sql_ddl() -> String {
  generated_sql(
    "auth",
    "-- Apply this to the Auth database before you deploy this version; yumemi does not run it.
-- The Auth database MUST be physically separated from the App database (or use a role without USAGE on app/framework schemas).
CREATE SCHEMA IF NOT EXISTS auth;

-- 1. Account root and per-party credential floor version.
CREATE TABLE IF NOT EXISTS auth.party (
  id text NOT NULL,
  credential_version integer NOT NULL DEFAULT 0,
  revoke_pending_version integer,
  disabled_at timestamptz,
  mail_stopped_at timestamptz,
  created_at timestamptz NOT NULL,
  CONSTRAINT auth_party_pkey PRIMARY KEY (id),
  CONSTRAINT auth_party_id_check CHECK (length(id) BETWEEN 1 AND 128),
  CONSTRAINT auth_party_version_check CHECK (credential_version >= 0),
  CONSTRAINT auth_party_revoke_pending_check CHECK (
    revoke_pending_version IS NULL
    OR (revoke_pending_version >= 0 AND revoke_pending_version <= credential_version)
  )
);

COMMENT ON TABLE auth.party IS 'IdP account root, credential_version counter, pending App revocation floor, disablement and notice opt-out.';

-- 2. Password-side email lookup HMAC and AES-GCM encrypted address (nullable after erasure for reattach).
CREATE TABLE IF NOT EXISTS auth.email (
  party text NOT NULL,
  email_hmac text NOT NULL,
  email_ciphertext bytea,
  email_nonce bytea,
  verified_at timestamptz,
  updated_at timestamptz NOT NULL,
  CONSTRAINT auth_email_pkey PRIMARY KEY (party),
  CONSTRAINT auth_email_hmac_key UNIQUE (email_hmac),
  CONSTRAINT auth_email_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT auth_email_hmac_check CHECK (email_hmac ~ '^[0-9a-f]{64}$'),
  CONSTRAINT auth_email_cipher_pair_check CHECK ((email_ciphertext IS NULL) = (email_nonce IS NULL))
);

COMMENT ON TABLE auth.email IS 'Primary email HMAC index and AES-GCM encrypted address; ciphertext/nonce become NULL on erase while keeping email_hmac for same-party reattach.';

-- 3. Password / initial invitation code hash, lockout counters and bound-invitation state.
CREATE TABLE IF NOT EXISTS auth.password (
  party text NOT NULL,
  password_hash text,
  password_scheme text,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  reset_required boolean NOT NULL DEFAULT false,
  initial_code_expires_at timestamptz,
  updated_at timestamptz NOT NULL,
  CONSTRAINT auth_password_pkey PRIMARY KEY (party),
  CONSTRAINT auth_password_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT auth_password_hash_not_empty CHECK (password_hash IS NULL OR password_hash <> ''),
  CONSTRAINT auth_password_scheme_pair CHECK (password_hash IS NOT NULL OR password_scheme IS NULL),
  CONSTRAINT auth_password_failed_attempts_check CHECK (failed_attempts >= 0),
  CONSTRAINT auth_password_reset_required_pair CHECK (reset_required = (initial_code_expires_at IS NOT NULL)),
  CONSTRAINT auth_password_reset_required_hash CHECK (NOT reset_required OR password_hash IS NOT NULL)
);

COMMENT ON TABLE auth.password IS 'Argon2id (or legacy PBKDF2) password digest, brute-force lockout state, and operator-invited initial code binding.';

-- 4. Upstream OAuth identities (Google OIDC / GitHub App). One party may hold at most one identity per provider.
CREATE TABLE IF NOT EXISTS auth.identity (
  provider text NOT NULL,
  provider_uid text NOT NULL,
  party text NOT NULL,
  login text,
  name text,
  email_hmac text,
  email_ciphertext bytea,
  email_nonce bytea,
  email_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  last_sign_in_at timestamptz NOT NULL,
  CONSTRAINT auth_identity_pkey PRIMARY KEY (provider, provider_uid),
  CONSTRAINT auth_identity_party_provider_key UNIQUE (party, provider),
  CONSTRAINT auth_identity_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT auth_identity_provider_check CHECK (provider IN ('google', 'github')),
  CONSTRAINT auth_identity_uid_check CHECK (length(provider_uid) BETWEEN 1 AND 128),
  CONSTRAINT auth_identity_login_check CHECK (login IS NULL OR length(login) <= 100),
  CONSTRAINT auth_identity_name_check CHECK (name IS NULL OR length(name) <= 100),
  CONSTRAINT auth_identity_email_hmac_check CHECK (email_hmac IS NULL OR email_hmac ~ '^[0-9a-f]{64}$'),
  CONSTRAINT auth_identity_cipher_pair_check CHECK ((email_ciphertext IS NULL) = (email_nonce IS NULL)),
  CONSTRAINT auth_identity_email_pair_check CHECK ((email_hmac IS NULL) = (email_ciphertext IS NULL)),
  CONSTRAINT auth_identity_verified_email_check CHECK (NOT email_verified OR email_hmac IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS auth_identity_party
  ON auth.identity (party);

CREATE INDEX IF NOT EXISTS auth_identity_email_hmac
  ON auth.identity (email_hmac)
  WHERE email_hmac IS NOT NULL;

CREATE INDEX IF NOT EXISTS auth_identity_github_login
  ON auth.identity (lower(login))
  WHERE provider = 'github' AND login IS NOT NULL;

COMMENT ON TABLE auth.identity IS 'Upstream OAuth bindings and encrypted upstream email addresses.';

-- 5. Verified phone number HMAC index (no plaintext or reversible ciphertext is stored).
CREATE TABLE IF NOT EXISTS auth.phone (
  phone_hmac text NOT NULL,
  party text NOT NULL,
  verified_at timestamptz NOT NULL,
  CONSTRAINT auth_phone_pkey PRIMARY KEY (phone_hmac),
  CONSTRAINT auth_phone_party_key UNIQUE (party),
  CONSTRAINT auth_phone_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT auth_phone_hmac_check CHECK (phone_hmac ~ '^[0-9a-f]{64}(:.+)?$')
);

COMMENT ON TABLE auth.phone IS 'Verified E.164 phone HMACs; staging test numbers append :<party> to lift the 1-number-1-party uniqueness.';

-- 6. Verification, password-reset, SMS and phone-recheck tickets.
CREATE TABLE IF NOT EXISTS auth.ticket (
  hash text NOT NULL,
  party text NOT NULL,
  channel text NOT NULL,
  purpose text NOT NULL DEFAULT 'verify',
  target text,
  code text NOT NULL,
  credential_version integer NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  resends integer NOT NULL DEFAULT 0,
  sent_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  passed_at timestamptz,
  pending_password text,
  pending_scheme text,
  replay text,
  CONSTRAINT auth_ticket_pkey PRIMARY KEY (hash),
  CONSTRAINT auth_ticket_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT auth_ticket_hash_check CHECK (hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT auth_ticket_channel_check CHECK (channel IN ('email', 'phone', 'check')),
  CONSTRAINT auth_ticket_purpose_check CHECK (purpose IN ('verify', 'reset')),
  CONSTRAINT auth_ticket_target_check CHECK ((channel = 'email') = (target IS NULL)),
  CONSTRAINT auth_ticket_version_check CHECK (credential_version >= 0),
  CONSTRAINT auth_ticket_attempts_check CHECK (attempts BETWEEN 0 AND 5),
  CONSTRAINT auth_ticket_resends_check CHECK (resends BETWEEN 0 AND 3),
  CONSTRAINT auth_ticket_passed_check CHECK (passed_at IS NULL OR purpose = 'reset'),
  CONSTRAINT auth_ticket_pending_pair_check CHECK ((pending_password IS NULL) = (pending_scheme IS NULL)),
  CONSTRAINT auth_ticket_pending_channel_check CHECK (channel = 'email' OR pending_password IS NULL),
  CONSTRAINT auth_ticket_reset_shape_check CHECK (purpose = 'verify' OR (channel = 'email' AND pending_password IS NULL)),
  CONSTRAINT auth_ticket_replay_channel_check CHECK (channel = 'phone' OR replay IS NULL)
);

CREATE INDEX IF NOT EXISTS auth_ticket_party_sent
  ON auth.ticket (party, channel, sent_at);

CREATE INDEX IF NOT EXISTS auth_ticket_phone_sent
  ON auth.ticket (sent_at)
  WHERE channel IN ('phone', 'check');

CREATE INDEX IF NOT EXISTS auth_ticket_expires
  ON auth.ticket (expires_at);

COMMENT ON TABLE auth.ticket IS '15-minute verification/reset/SMS tickets with attempt/resend caps, pending unverified password replacement, and 60s SMS replay seal.';

-- 7. IdP browser sessions (__Host-auth cookie HMACs and paired App session HMACs).
CREATE TABLE IF NOT EXISTS auth.browser (
  hash text NOT NULL,
  party text NOT NULL,
  app_session_hash text,
  provider text,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT auth_browser_pkey PRIMARY KEY (hash),
  CONSTRAINT auth_browser_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT auth_browser_hash_check CHECK (hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT auth_browser_app_session_check CHECK (app_session_hash IS NULL OR app_session_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT auth_browser_provider_check CHECK (provider IS NULL OR provider IN ('password', 'google', 'github'))
);

CREATE INDEX IF NOT EXISTS auth_browser_party
  ON auth.browser (party);

CREATE INDEX IF NOT EXISTS auth_browser_app_session
  ON auth.browser (app_session_hash)
  WHERE app_session_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS auth_browser_expires
  ON auth.browser (expires_at);

COMMENT ON TABLE auth.browser IS 'IdP-owned browser sessions (__Host-auth) paired with App session HMACs.';

-- 8. 10-minute single-use upstream OAuth PKCE / nonce / cookie-bound state rows.
CREATE TABLE IF NOT EXISTS auth.upstream_state (
  hash text NOT NULL,
  provider text NOT NULL,
  intent text NOT NULL DEFAULT 'signin',
  verifier text NOT NULL,
  nonce text NOT NULL,
  return_to text NOT NULL,
  cookie_hash text NOT NULL,
  browser_hash text,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CONSTRAINT auth_upstream_state_pkey PRIMARY KEY (hash),
  CONSTRAINT auth_upstream_state_hash_check CHECK (hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT auth_upstream_state_provider_check CHECK (provider IN ('google', 'github')),
  CONSTRAINT auth_upstream_state_intent_check CHECK (intent IN ('signin', 'link')),
  CONSTRAINT auth_upstream_state_cookie_check CHECK (cookie_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT auth_upstream_state_browser_check CHECK (
    (intent = 'signin' AND browser_hash IS NULL)
    OR (intent = 'link' AND browser_hash ~ '^[0-9a-f]{64}$')
  )
);

CREATE INDEX IF NOT EXISTS auth_upstream_state_expires
  ON auth.upstream_state (expires_at);

COMMENT ON TABLE auth.upstream_state IS 'Single-use upstream OAuth states bound to __Host-auth_up and (for link) the initiating __Host-auth session.';

-- 9. Sliding-window rate-limit event log (per-address / per-number).
CREATE TABLE IF NOT EXISTS auth.hit (
  id bigint GENERATED ALWAYS AS IDENTITY,
  scope text NOT NULL,
  key_hmac text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT auth_hit_pkey PRIMARY KEY (id),
  CONSTRAINT auth_hit_key_hmac_check CHECK (key_hmac ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS auth_hit_scope_key_at
  ON auth.hit (scope, key_hmac, at);

CREATE INDEX IF NOT EXISTS auth_hit_at
  ON auth.hit (at);

COMMENT ON TABLE auth.hit IS 'Sliding-window rate-limit timestamps keyed by domain-separated HMACs.';

-- 10. Daily mail / SMS budget counters and row-level serialization locks.
CREATE TABLE IF NOT EXISTS auth.day_budget (
  day date NOT NULL,
  kind text NOT NULL,
  used integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL,
  CONSTRAINT auth_day_budget_pkey PRIMARY KEY (day, kind),
  CONSTRAINT auth_day_budget_kind_check CHECK (kind IN ('mail', 'sms')),
  CONSTRAINT auth_day_budget_used_check CHECK (used >= 0)
);

COMMENT ON TABLE auth.day_budget IS 'Calendar-day outbound mail and SMS counters in auth.mail.zone / UTC, also used as FOR UPDATE serialization rows.';

-- 11. Replay-protection nonces for signed AuthSystem HTTP calls (Lambda / cross-origin).
CREATE TABLE IF NOT EXISTS auth.system_nonce (
  nonce text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT auth_system_nonce_pkey PRIMARY KEY (nonce),
  CONSTRAINT auth_system_nonce_check CHECK (nonce ~ '^[0-9a-f]{32}$')
);

CREATE INDEX IF NOT EXISTS auth_system_nonce_at
  ON auth.system_nonce (at);

COMMENT ON TABLE auth.system_nonce IS 'Single-use nonces for yumemi-system-v2 signed AuthSystem HTTP requests.';

-- 12. Cron wake lease shared between Workers and Lambda scheduled handlers.
CREATE TABLE IF NOT EXISTS auth.cron_lease (
  cron text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT auth_cron_lease_pkey PRIMARY KEY (cron, at)
);

CREATE INDEX IF NOT EXISTS auth_cron_lease_at
  ON auth.cron_lease (at);

COMMENT ON TABLE auth.cron_lease IS 'Ensures each scheduled wake runs at most once across Workers and Lambda.';
",
  )
}

/// `db/auth/oauth.sql` — 2〜3 表 + 確定 Static client 初期 UPSERT(spec-05 完全一致)。
pub fn oauth_sql_ddl(clients: List(model.OAuthClient)) -> String {
  let has_identity =
    list.any(clients, fn(client) {
      case client {
        model.IdentityClient(..) -> True
        _ -> False
      }
    })
  let base =
    "-- Apply this to the Auth database before you deploy the IdP; yumemi does not run it.
-- OAuth 2.1 clients (static / DCR / CIMD) and one-time PKCE authorization codes.
CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.oauth_client (
  id text NOT NULL,
  kind text NOT NULL,
  name text NOT NULL,
  redirect_uris text[] NOT NULL,
  allowed_entries text[] NOT NULL,
  auth_method text NOT NULL DEFAULT 'none',
  secret_hash text,
  metadata_url text,
  fetched_at timestamptz,
  created_at timestamptz NOT NULL,
  last_used_at timestamptz,
  CONSTRAINT oauth_client_pkey PRIMARY KEY (id),
  CONSTRAINT oauth_client_id_len CHECK (length(id) BETWEEN 1 AND 500),
  CONSTRAINT oauth_client_kind CHECK (kind IN ('static', 'dcr', 'cimd')),
  CONSTRAINT oauth_client_name_len CHECK (length(name) BETWEEN 1 AND 100),
  CONSTRAINT oauth_client_redirect_uris_len CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10),
  CONSTRAINT oauth_client_allowed_entries_len CHECK (cardinality(allowed_entries) >= 1),
  CONSTRAINT oauth_client_auth_method CHECK (auth_method IN ('none', 'client_secret_post', 'client_secret_basic')),
  CONSTRAINT oauth_client_secret_pair CHECK ((auth_method = 'none') = (secret_hash IS NULL)),
  CONSTRAINT oauth_client_cimd_url CHECK ((kind = 'cimd') = (metadata_url IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS auth_oauth_client_dcr_sweep
  ON auth.oauth_client (created_at, last_used_at)
  WHERE kind = 'dcr';

CREATE TABLE IF NOT EXISTS auth.oauth_code (
  hash text NOT NULL,
  client text NOT NULL,
  party text NOT NULL,
  resource text NOT NULL,
  entry text NOT NULL,
  subject_kind text NOT NULL,
  subject_id text NOT NULL,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  credential_version integer NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  grant_id uuid,
  CONSTRAINT oauth_code_pkey PRIMARY KEY (hash),
  CONSTRAINT oauth_code_client_fkey FOREIGN KEY (client) REFERENCES auth.oauth_client(id) ON DELETE CASCADE,
  CONSTRAINT oauth_code_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT oauth_code_hash_hex CHECK (hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT oauth_code_challenge_shape CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  CONSTRAINT oauth_code_version_nonneg CHECK (credential_version >= 0)
);

CREATE INDEX IF NOT EXISTS auth_oauth_code_party
  ON auth.oauth_code (party)
  WHERE used_at IS NULL;

CREATE INDEX IF NOT EXISTS auth_oauth_code_expires
  ON auth.oauth_code (expires_at);
"
  let access_code = case has_identity {
    False -> ""
    True ->
      "
-- One-time 60-second PKCE authorization codes for IdentityClient endpoints.
CREATE TABLE IF NOT EXISTS auth.access_code (
  hash text NOT NULL,
  client_path text NOT NULL,
  party text NOT NULL,
  code_challenge text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CONSTRAINT access_code_pkey PRIMARY KEY (hash),
  CONSTRAINT access_code_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT access_code_hash_hex CHECK (hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT access_code_challenge_shape CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$')
);

CREATE INDEX IF NOT EXISTS auth_access_code_expires
  ON auth.access_code (expires_at);
"
  }
  let seeds =
    clients
    |> list.filter_map(fn(client) {
      case client {
        model.StaticClient(
          id: id,
          name: name,
          redirects: redirects,
          secret: None,
          entries: entries,
        ) ->
          case redirects {
            model.LoopbackRedirects ->
              Ok(static_client_upsert(
                id,
                name,
                ["http://127.0.0.1/callback", "http://localhost/callback"],
                entries,
              ))
            model.FixedRedirectUris(uris: uris) ->
              Ok(static_client_upsert(id, name, uris, entries))
            model.FromEnvRedirects(..) -> Error(Nil)
          }
        _ -> Error(Nil)
      }
    })
    |> string.join("\n")
  let seed_block = case seeds {
    "" -> ""
    _ -> "\n" <> seeds
  }
  generated_sql("oauth", base <> access_code <> seed_block)
}

fn static_client_upsert(
  id: String,
  name: String,
  uris: List(String),
  entries: List(String),
) -> String {
  "INSERT INTO auth.oauth_client (
  id, kind, name, redirect_uris, allowed_entries, auth_method, secret_hash, metadata_url, fetched_at, created_at
) VALUES (
  " <> sql_literal(id) <> ", 'static', " <> sql_literal(name) <> ", " <> sql_text_array(
    uris,
  ) <> ", " <> sql_text_array(entries) <> ", 'none', NULL, NULL, NULL, now()
)
ON CONFLICT (id) DO UPDATE SET
  kind = 'static',
  name = EXCLUDED.name,
  redirect_uris = EXCLUDED.redirect_uris,
  allowed_entries = EXCLUDED.allowed_entries,
  auth_method = 'none',
  secret_hash = NULL,
  metadata_url = NULL,
  fetched_at = NULL;
"
}

/// `db/auth/short_tokens.sql` — 4 表(spec-05 完全一致)。
pub fn short_tokens_sql_ddl() -> String {
  generated_sql(
    "short_tokens",
    "-- Apply this to the Auth database before you deploy the IdP; yumemi does not run it.
-- ES256 signing keys (sealed with AES-GCM, AAD = kid), access token proof ledger, minted JWT log, and viewer codes.
CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.signing_key (
  kid text NOT NULL,
  state text NOT NULL,
  public_jwk jsonb NOT NULL,
  sealed text NOT NULL,
  created_at timestamptz NOT NULL,
  promoted_at timestamptz,
  retired_at timestamptz,
  CONSTRAINT signing_key_pkey PRIMARY KEY (kid),
  CONSTRAINT signing_key_state CHECK (state IN ('next', 'current', 'previous', 'retired'))
);

CREATE UNIQUE INDEX IF NOT EXISTS auth_signing_key_one_current
  ON auth.signing_key (state)
  WHERE state = 'current';

CREATE TABLE IF NOT EXISTS auth.proof (
  hash text NOT NULL,
  grant_id uuid NOT NULL,
  party text NOT NULL,
  client text NOT NULL,
  entry text NOT NULL,
  refresh_hash text,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT proof_pkey PRIMARY KEY (hash),
  CONSTRAINT proof_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT proof_hash_hex CHECK (hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT proof_refresh_hash_hex CHECK (refresh_hash IS NULL OR refresh_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS auth_proof_grant
  ON auth.proof (grant_id);

CREATE INDEX IF NOT EXISTS auth_proof_party
  ON auth.proof (party);

CREATE INDEX IF NOT EXISTS auth_proof_refresh
  ON auth.proof (refresh_hash)
  WHERE refresh_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS auth_proof_expires
  ON auth.proof (expires_at);

CREATE TABLE IF NOT EXISTS auth.mint (
  jti uuid NOT NULL,
  party text NOT NULL,
  client text NOT NULL,
  aud text NOT NULL,
  kid text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT mint_pkey PRIMARY KEY (jti)
);

CREATE INDEX IF NOT EXISTS auth_mint_at
  ON auth.mint (at);

CREATE TABLE IF NOT EXISTS auth.viewer_code (
  hash text NOT NULL,
  party text NOT NULL,
  host text NOT NULL,
  code_challenge text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CONSTRAINT viewer_code_pkey PRIMARY KEY (hash),
  CONSTRAINT viewer_code_party_fkey FOREIGN KEY (party) REFERENCES auth.party(id) ON DELETE CASCADE,
  CONSTRAINT viewer_code_hash_hex CHECK (hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT viewer_code_host_len CHECK (length(host) BETWEEN 1 AND 63),
  CONSTRAINT viewer_code_challenge_shape CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$')
);

CREATE INDEX IF NOT EXISTS auth_viewer_code_expires
  ON auth.viewer_code (expires_at);
",
  )
}

// ── JSON レンダラ ────────────────────────────────────────────────────────────

type Json {
  Text(String)
  Flag(Bool)
  Number(Int)
  Null
  Items(List(Json))
  Fields(List(#(String, Json)))
}

fn render_json(value: Json, indent: String) -> String {
  let inner = indent <> "  "
  case value {
    Text(text) -> json_string(text)
    Flag(True) -> "true"
    Flag(False) -> "false"
    Number(n) -> int.to_string(n)
    Null -> "null"
    Items([]) -> "[]"
    Items(items) ->
      "[\n"
      <> string.join(
        list.map(items, fn(item) { inner <> render_json(item, inner) }),
        ",\n",
      )
      <> "\n"
      <> indent
      <> "]"
    Fields([]) -> "{}"
    Fields(fields) ->
      "{\n"
      <> string.join(
        list.map(fields, fn(field) {
          inner <> json_string(field.0) <> ": " <> render_json(field.1, inner)
        }),
        ",\n",
      )
      <> "\n"
      <> indent
      <> "}"
  }
}

fn opt_text(value: option.Option(String)) -> Json {
  case value {
    Some(text) -> Text(text)
    None -> Null
  }
}

fn host_env_of(name: String) -> String {
  string.uppercase(name) <> "_HOST"
}

fn idp_host_env(auth: model.Auth) -> String {
  case auth.host {
    model.OwnHost(env: env) -> env
    model.SharedHost(entry: entry) -> host_env_of(entry)
  }
}

fn all_pages_entry_names(entries: List(face.HttpEntry)) -> List(String) {
  entries
  |> list.filter_map(fn(entry) {
    case entry.pages {
      face.AllPages -> Ok(entry.name)
      face.UndeclaredPages | face.NoPages -> Error(Nil)
    }
  })
}

// ── `src/gen/auth/config.mjs` ────────────────────────────────────────────────

fn config_mjs(
  app: App,
  auth: model.Auth,
  all_entries: List(face.HttpEntry),
  ui: auth_ui.BrandUi,
) -> String {
  let is_shared = case auth.host {
    model.SharedHost(..) -> True
    model.OwnHost(..) -> False
  }
  let host_json = case auth.host {
    model.OwnHost(env: env) ->
      Fields([#("kind", Text("own")), #("env", Text(env))])
    model.SharedHost(entry: entry) ->
      Fields([
        #("kind", Text("shared")),
        #("entry", Text(entry)),
        #("hostEnv", Text(host_env_of(entry))),
      ])
  }
  let cookie_json = case auth.cookie {
    model.CookieDomain(env: env) ->
      Fields([#("kind", Text("domain")), #("env", Text(env))])
    model.HostOnly -> Fields([#("kind", Text("host_only"))])
  }
  let cookie_domain_env = case auth.cookie {
    model.CookieDomain(env: env) -> Text(env)
    model.HostOnly -> Null
  }
  let password_json =
    list.find_map(auth.methods, fn(method) {
      case method {
        model.PasswordMethod(policy: p) -> Ok(p)
        _ -> Error(Nil)
      }
    })
    |> fn(found) {
      case found {
        Ok(p) ->
          Fields([
            #("memoryKib", Number(p.memory_kib)),
            #("iterations", Number(p.iterations)),
            #("parallelism", Number(p.parallelism)),
            #("lockFailures", Number(p.lock_failures)),
            #("lockSeconds", Number(p.lock_seconds)),
            #("minLength", Number(p.min_length)),
            #("maxLength", Number(p.max_length)),
            #("requireLetterAndDigit", Flag(p.require_letter_and_digit)),
          ])
        Error(_) -> Null
      }
    }
  let has_google = list.contains(auth.methods, model.GoogleMethod)
  let has_github = list.contains(auth.methods, model.GitHubMethod)
  let phone_json = case auth.phone {
    None -> Null
    Some(model.FirebasePhone(
      project_id: project_id,
      api_key: api_key,
      daily_budget: daily_budget,
      allowed_prefixes: allowed_prefixes,
      required: required,
      after_email: after_email,
      test_numbers: test_numbers,
    )) ->
      Fields([
        #("kind", Text("firebase")),
        #("projectIdEnv", Text(project_id)),
        #("apiKeyEnv", Text(api_key)),
        #("dailyBudgetEnv", Text(daily_budget)),
        #("allowedPrefixes", Items(list.map(allowed_prefixes, Text))),
        #("requiredEnv", Text(required)),
        #("afterEmail", Flag(after_email)),
        #("testNumbersEnv", opt_text(test_numbers)),
      ])
  }
  let mail_json = case auth.mail {
    None -> Null
    Some(model.Mail(
      binding: binding,
      from: from,
      daily_budget: daily_budget,
      zone: zone,
    )) ->
      Fields([
        #("binding", Text(binding)),
        #("fromEnv", Text(from)),
        #("dailyBudget", Number(daily_budget)),
        #("zone", Text(zone)),
      ])
  }
  let human_json = case auth.human {
    None -> Null
    Some(model.HumanCheck(on: on, site_key: site_key)) -> {
      let #(secret_env, provider_env, field_name) = case app.server.challenge {
        Some(ch) -> #(Text(ch.secret), Text(ch.provider), Text(ch.field))
        None -> #(Null, Null, Null)
      }
      Fields([
        #("on", Items(list.map(on, fn(gate) { Text(human_gate_name(gate)) }))),
        #("siteKeyEnv", Text(site_key)),
        #("secretEnv", secret_env),
        #("providerEnv", provider_env),
        #("field", field_name),
      ])
    }
  }
  let session_entries =
    app.entries
    |> list.filter_map(fn(entry) {
      case entry.credential {
        model.SessionCredential | model.SessionMcpCredential -> Ok(entry.name)
        model.ApiKeyCredential -> Error(Nil)
      }
    })
  let all_entry_host_envs =
    list.map(app.entries, fn(entry) { host_env_of(entry.name) })
  let face_host_envs =
    all_pages_entry_names(all_entries)
    |> list.map(host_env_of)
  let mcp_entries =
    app.entries
    |> list.filter_map(fn(entry) {
      case entry.credential {
        model.SessionMcpCredential ->
          Ok(
            Fields([
              #("entry", Text(entry.name)),
              #("hostEnv", Text(host_env_of(entry.name))),
              #("prefix", Text(entry.prefix)),
            ]),
          )
        _ -> Error(Nil)
      }
    })
  let dcr_json =
    list.find_map(auth.clients, fn(client) {
      case client {
        model.DcrClient(entries: entries, redirects: redirects) ->
          Ok(
            Fields([
              #("entries", Items(list.map(entries, Text))),
              #("redirectsEnv", Text(redirects)),
            ]),
          )
        _ -> Error(Nil)
      }
    })
    |> option.from_result
    |> option.unwrap(Null)
  let cimd_json =
    list.find_map(auth.clients, fn(client) {
      case client {
        model.CimdClient(
          entries: entries,
          redirects: redirects,
          refuse_domains: refuse_domains,
        ) ->
          Ok(
            Fields([
              #("entries", Items(list.map(entries, Text))),
              #("redirectsEnv", Text(redirects)),
              #("refuseDomainEnvs", Items(list.map(refuse_domains, Text))),
            ]),
          )
        _ -> Error(Nil)
      }
    })
    |> option.from_result
    |> option.unwrap(Null)
  let static_clients =
    list.filter_map(auth.clients, fn(client) {
      case client {
        model.StaticClient(
          id: id,
          name: name,
          redirects: redirects,
          secret: secret,
          entries: entries,
        ) ->
          Ok(
            Fields([
              #("id", Text(id)),
              #("name", Text(name)),
              #("redirects", static_redirects_json(redirects)),
              #("secretEnv", opt_text(secret)),
              #("entries", Items(list.map(entries, Text))),
            ]),
          )
        _ -> Error(Nil)
      }
    })
  let oauth_enabled =
    dcr_json != Null || cimd_json != Null || static_clients != []
  let identity_clients =
    list.filter_map(auth.clients, fn(client) {
      case client {
        model.IdentityClient(
          path: path,
          client_id: client_id,
          client_secret: client_secret,
          redirect_uri: redirect_uri,
        ) ->
          Ok(#(
            path,
            Fields([
              #("path", Text(path)),
              #("clientIdEnv", Text(client_id)),
              #("clientSecretEnv", Text(client_secret)),
              #("redirectUriEnv", Text(redirect_uri)),
            ]),
          ))
        _ -> Error(Nil)
      }
    })
  let has_viewer = case auth.short_tokens {
    Some(model.ShortTokens(viewer: Some(_), ..)) -> True
    _ -> False
  }
  let short_tokens_json = case auth.short_tokens {
    None -> Null
    Some(model.ShortTokens(kek: kek, exchange: exchange, viewer: viewer)) ->
      Fields([
        #("kek", Text(kek)),
        #("exchange", case exchange {
          None -> Null
          Some(model.TokenExchange(
            typ: typ,
            ttl_seconds: ttl_seconds,
            actor: actor,
            audience: audience,
          )) ->
            Fields([
              #("typ", Text(typ)),
              #("ttlSeconds", Number(ttl_seconds)),
              #("actor", Text(actor)),
              #("audience", audience_json(audience)),
            ])
        }),
        #("viewer", case viewer {
          None -> Null
          Some(model.ViewerToken(
            domain_env: domain_env,
            callback_path: callback_path,
            typ: typ,
            ttl_seconds: ttl_seconds,
          )) ->
            Fields([
              #("domainEnv", Text(domain_env)),
              #("callbackPath", Text(callback_path)),
              #("typ", Text(typ)),
              #("ttlSeconds", Number(ttl_seconds)),
            ])
        }),
      ])
  }
  let security_txt_json = case auth.security_txt {
    None -> Null
    Some(model.SecurityTxt(
      contact: contact,
      expires: expires,
      languages: languages,
    )) ->
      Fields([
        #("contact", Text(contact)),
        #("expires", Text(expires)),
        #("languages", Text(languages)),
      ])
  }
  let no_subject_json = case auth.no_subject {
    model.RefuseNoSubject -> Fields([#("kind", Text("refuse"))])
    model.SendToNoSubject(path: path) ->
      Fields([#("kind", Text("send_to")), #("path", Text(path))])
  }
  let config_json =
    Fields([
      #("host", host_json),
      #("isSharedHost", Flag(is_shared)),
      #("idpHostEnv", Text(idp_host_env(auth))),
      #("cookie", cookie_json),
      #("cookieDomainEnv", cookie_domain_env),
      #(
        "methods",
        Fields([
          #("password", password_json),
          #("google", Flag(has_google)),
          #("github", Flag(has_github)),
        ]),
      ),
      #(
        "sameEmail",
        Text(case auth.same_email {
          model.Separate -> "separate"
          model.Merge -> "merge"
        }),
      ),
      #("phone", phone_json),
      #("mail", mail_json),
      #("human", human_json),
      #("sessionDays", Number(auth.session_days)),
      #("noSubject", no_subject_json),
      #(
        "names",
        Fields([
          #("login", Flag(list.contains(auth.names, model.ShowLogin))),
          #("name", Flag(list.contains(auth.names, model.ShowName))),
          #("email", Flag(list.contains(auth.names, model.ShowEmail))),
        ]),
      ),
      #(
        "nameOrder",
        Items(
          list.map(auth.names, fn(exposure) {
            Text(case exposure {
              model.ShowLogin -> "show_login"
              model.ShowName -> "show_name"
              model.ShowEmail -> "show_email"
            })
          }),
        ),
      ),
      #(
        "brand",
        Fields([
          #("name", Text(auth.brand.name)),
          #("face", Text(auth.brand.face)),
          #("logo", opt_text(auth.brand.logo)),
        ]),
      ),
      #("brandFaceHostEnv", Text(host_env_of(auth.brand.face))),
      #("faceHostEnvs", Items(list.map(face_host_envs, Text))),
      #("sessionEntries", Items(list.map(session_entries, Text))),
      #("allEntryHostEnvs", Items(list.map(all_entry_host_envs, Text))),
      #("mcpEntries", Items(mcp_entries)),
      #(
        "oauth",
        Fields([
          #("enabled", Flag(oauth_enabled)),
          #("dcr", dcr_json),
          #("cimd", cimd_json),
          #("staticClients", Items(static_clients)),
        ]),
      ),
      #(
        "identityClients",
        Items(list.map(identity_clients, fn(item) { item.1 })),
      ),
      #(
        "identityClientPaths",
        Items(list.map(identity_clients, fn(item) { Text(item.0) })),
      ),
      #("hasViewer", Flag(has_viewer)),
      #("shortTokens", short_tokens_json),
      #("securityTxt", security_txt_json),
      #(
        "ui",
        Fields(
          list.append(
            [
              #("pageCss", Text(ui.page_css)),
              #("styleSrc", Text(ui.style_src)),
              #("brandHeaderHtml", Text(ui.brand_header_html)),
            ],
            case ui.layout {
              "" -> []
              layout -> [
                #("layout", Text(layout)),
                #("brandLogoHtml", Text(ui.brand_logo_html)),
              ]
            },
          ),
        ),
      ),
      #("texts", texts_json(auth.texts)),
    ])
  "//// GENERATED from server.auth — do not edit\n"
  <> "export const config = "
  <> render_json(config_json, "")
  <> ";\n"
}

fn human_gate_name(gate: model.HumanGate) -> String {
  case gate {
    model.SignUpGate -> "sign_up"
    model.SignInGate -> "sign_in"
    model.ResetRequestGate -> "reset_request"
    model.VerifyResendGate -> "verify_resend"
    model.ResetResendGate -> "reset_resend"
    model.PhoneSendGate -> "phone_send"
    model.PhoneResendGate -> "phone_resend"
  }
}

fn static_redirects_json(redirects: model.StaticRedirects) -> Json {
  case redirects {
    model.LoopbackRedirects -> Fields([#("kind", Text("loopback"))])
    model.FromEnvRedirects(env: env) ->
      Fields([#("kind", Text("from_env")), #("env", Text(env))])
    model.FixedRedirectUris(uris: uris) ->
      Fields([#("kind", Text("uris")), #("uris", Items(list.map(uris, Text)))])
  }
}

fn audience_json(audience: model.AudiencePattern) -> Json {
  case audience {
    model.HttpsSubdomain(domain_env: domain_env, label: label) ->
      Fields([
        #("kind", Text("https_subdomain")),
        #("domainEnv", Text(domain_env)),
        #("label", case label {
          model.DnsLabel -> Fields([#("kind", Text("dns_label"))])
          model.LowerAlnum(length: length) ->
            Fields([
              #("kind", Text("lower_alnum")),
              #("length", Number(length)),
            ])
        }),
      ])
    model.HttpsHostFromEnv(host_env: host_env) ->
      Fields([#("kind", Text("https_host")), #("hostEnv", Text(host_env))])
  }
}

fn texts_json(t: auth_text.Texts) -> Json {
  Fields([
    #("lang", Text(t.lang)),
    #("sign_up_title", Text(t.sign_up_title)),
    #("sign_up_submit", Text(t.sign_up_submit)),
    #("sign_up_to_sign_in", Text(t.sign_up_to_sign_in)),
    #("sign_in_title", Text(t.sign_in_title)),
    #("sign_in_submit", Text(t.sign_in_submit)),
    #("sign_in_to_sign_up", Text(t.sign_in_to_sign_up)),
    #("sign_in_to_reset", Text(t.sign_in_to_reset)),
    #("sign_in_lead", opt_text(t.sign_in_lead)),
    #("viewer_sign_in_lead", opt_text(t.viewer_sign_in_lead)),
    #("sign_in_with_google", Text(t.sign_in_with_google)),
    #("sign_in_with_github", Text(t.sign_in_with_github)),
    #("sign_out_title", Text(t.sign_out_title)),
    #("sign_out_submit", Text(t.sign_out_submit)),
    #("verify_title", Text(t.verify_title)),
    #("verify_lead", Text(t.verify_lead)),
    #("verify_submit", Text(t.verify_submit)),
    #("resend_submit", Text(t.resend_submit)),
    #("reset_request_title", Text(t.reset_request_title)),
    #("reset_request_lead", Text(t.reset_request_lead)),
    #("reset_request_submit", Text(t.reset_request_submit)),
    #("reset_code_title", Text(t.reset_code_title)),
    #("reset_code_lead", Text(t.reset_code_lead)),
    #("reset_code_submit", Text(t.reset_code_submit)),
    #("reset_code_to_request", Text(t.reset_code_to_request)),
    #("reset_password_title", Text(t.reset_password_title)),
    #("reset_password_submit", Text(t.reset_password_submit)),
    #("change_password_title", Text(t.change_password_title)),
    #("change_password_submit", Text(t.change_password_submit)),
    #("change_password_done", Text(t.change_password_done)),
    #("back_to_sign_in", Text(t.back_to_sign_in)),
    #("back_to_app", Text(t.back_to_app)),
    #("phone_title", Text(t.phone_title)),
    #("phone_lead", Text(t.phone_lead)),
    #("phone_submit", Text(t.phone_submit)),
    #("phone_sms_note", Text(t.phone_sms_note)),
    #("phone_verify_lead", Text(t.phone_verify_lead)),
    #("phone_verify_submit", Text(t.phone_verify_submit)),
    #("phone_back_to_input", Text(t.phone_back_to_input)),
    #("recaptcha_legal_html", Text(t.recaptcha_legal_html)),
    #("mail_stop_title", Text(t.mail_stop_title)),
    #("mail_stop_lead", Text(t.mail_stop_lead)),
    #("mail_stop_submit", Text(t.mail_stop_submit)),
    #("mail_stop_done", Text(t.mail_stop_done)),
    #("link_title", Text(t.link_title)),
    #("link_google_submit", Text(t.link_google_submit)),
    #("link_github_submit", Text(t.link_github_submit)),
    #("unlink_google_submit", Text(t.unlink_google_submit)),
    #("unlink_github_submit", Text(t.unlink_github_submit)),
    #("link_fresh_required_title", Text(t.link_fresh_required_title)),
    #("link_fresh_required_message", Text(t.link_fresh_required_message)),
    #("link_retry_title", Text(t.link_retry_title)),
    #("link_retry_message", Text(t.link_retry_message)),
    #("consent_title", Text(t.consent_title)),
    #("consent_lead", Text(t.consent_lead)),
    #("consent_subject_label", Text(t.consent_subject_label)),
    #("consent_choose_below", Text(t.consent_choose_below)),
    #("consent_default_can", Text(t.consent_default_can)),
    #("consent_loopback_warning", Text(t.consent_loopback_warning)),
    #("consent_revoke_note", Text(t.consent_revoke_note)),
    #("consent_unfamiliar_note", Text(t.consent_unfamiliar_note)),
    #("consent_allow_one", Text(t.consent_allow_one)),
    #("consent_allow_as", Text(t.consent_allow_as)),
    #("consent_deny", Text(t.consent_deny)),
    #("consent_refused_title", Text(t.consent_refused_title)),
    #("consent_no_subject_message", Text(t.consent_no_subject_message)),
    #("consent_bad_client_message", Text(t.consent_bad_client_message)),
    #("consent_switch_account", Text(t.consent_switch_account)),
    #("access_refused_title", Text(t.access_refused_title)),
    #("access_bad_entry_message", Text(t.access_bad_entry_message)),
    #("viewer_bad_entry_message", Text(t.viewer_bad_entry_message)),
    #("email_label", Text(t.email_label)),
    #("password_label", Text(t.password_label)),
    #("new_password_label", Text(t.new_password_label)),
    #("old_password_label", Text(t.old_password_label)),
    #("password_hint", Text(t.password_hint)),
    #("code_label", Text(t.code_label)),
    #("phone_label", Text(t.phone_label)),
    #("sending_title", Text(t.sending_title)),
    #("sending_sms_note", Text(t.sending_sms_note)),
    #("notice_password_reset", Text(t.notice_password_reset)),
    #("notice_code_resent", Text(t.notice_code_resent)),
    #("notice_linked", Text(t.notice_linked)),
    #("notice_unlinked", Text(t.notice_unlinked)),
    #("footer_note", opt_text(t.footer_note)),
    #(
      "entry_labels",
      Fields(list.map(t.entry_labels, fn(pair) { #(pair.0, Text(pair.1)) })),
    ),
    #(
      "entry_capabilities",
      Fields(
        list.map(t.entry_capabilities, fn(pair) { #(pair.0, Text(pair.1)) }),
      ),
    ),
    #(
      "subject_labels",
      Fields(list.map(t.subject_labels, fn(pair) { #(pair.0, Text(pair.1)) })),
    ),
    #(
      "reasons",
      Items(
        list.map(t.reasons, fn(reason) {
          Fields([
            #("key", Text(reason.key)),
            #("message", Text(reason.message)),
            #("hide_links", Items(list.map(reason.hide_links, Text))),
          ])
        }),
      ),
    ),
    #("error_human_check", Text(t.error_human_check)),
    #("error_phone_format", Text(t.error_phone_format)),
    #("error_email_format", Text(t.error_email_format)),
    #("error_password_length", Text(t.error_password_length)),
    #("error_password_weak", Text(t.error_password_weak)),
    #("error_code_format", Text(t.error_code_format)),
    #("error_ticket_expired", Text(t.error_ticket_expired)),
    #("error_phone_ticket_expired", Text(t.error_phone_ticket_expired)),
    #("error_reset_code_or_ticket", Text(t.error_reset_code_or_ticket)),
    #("error_reset_ticket_expired", Text(t.error_reset_ticket_expired)),
    #("error_invalid_argument", Text(t.error_invalid_argument)),
    #("error_email_taken_prefix", Text(t.error_email_taken_prefix)),
    #("error_email_taken_link", Text(t.error_email_taken_link)),
    #("error_too_many_codes_bound", Text(t.error_too_many_codes_bound)),
    #("error_too_many_codes_prefix", Text(t.error_too_many_codes_prefix)),
    #("error_too_many_codes_link", Text(t.error_too_many_codes_link)),
    #("error_phone_too_many_codes", Text(t.error_phone_too_many_codes)),
    #("error_too_many_requests", Text(t.error_too_many_requests)),
    #("error_invalid_credentials", Text(t.error_invalid_credentials)),
    #("error_forbidden", Text(t.error_forbidden)),
    #("error_invalid_code", Text(t.error_invalid_code)),
    #("error_not_found", Text(t.error_not_found)),
    #("error_phone_taken", Text(t.error_phone_taken)),
    #("error_account_disabled", Text(t.error_account_disabled)),
    #("error_upstream_retry", Text(t.error_upstream_retry)),
    #("error_upstream_failed", Text(t.error_upstream_failed)),
    #("error_identity_taken", Text(t.error_identity_taken)),
    #("error_last_credential", Text(t.error_last_credential)),
    #("error_password_changed_pending", Text(t.error_password_changed_pending)),
    #("error_unavailable_title", Text(t.error_unavailable_title)),
    #("error_unavailable", Text(t.error_unavailable)),
    #("code_mail_subject", Text(t.code_mail_subject)),
    #("code_mail_body", Text(t.code_mail_body)),
    #("mail_stop_footer", Text(t.mail_stop_footer)),
  ])
}

// ── `src/gen/auth/sql.mjs` ───────────────────────────────────────────────────

fn sql_mjs(app: App) -> String {
  let entries =
    list.flatten([
      auth_sql_core.entries(app),
      auth_sql_upstream.entries(app),
      auth_sql_phone.entries(app),
      auth_sql_oauth.entries(app),
      auth_sql_tokens.entries(app),
    ])
  "//// GENERATED from yumemi auth SQL dictionaries — do not edit\n"
  <> "export const SQL = "
  <> render_json(
    Fields(list.map(entries, fn(entry) { #(entry.0, Text(entry.1)) })),
    "",
  )
  <> ";\n"
}

// ── `src/gen/auth/shell.mjs` & `shell.lambda.mjs` ────────────────────────────

fn app_schemas(app: App) -> List(String) {
  let extra =
    app.server.storage
    |> list.filter_map(fn(item) {
      case item {
        model.InSchema(schema: schema, ..)
          if schema != "auth" && schema != "app" && schema != "framework"
        -> Ok(schema)
        _ -> Error(Nil)
      }
    })
  list.flatten([["app", "framework"], extra]) |> list.unique
}

fn isolation_sql(app: App) -> String {
  let list_sql =
    app_schemas(app)
    |> list.map(sql_literal)
    |> string.join(", ")
  "SELECT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname IN ("
  <> list_sql
  <> ") AND has_schema_privilege(n.oid, 'USAGE')) AS forbidden;"
}

fn binding_name_js(app: App) -> String {
  case app.server.database {
    Some(model.PostgresDatabase(env: env)) -> json_string(env)
    Some(model.NeonHttpDatabase) | None -> "null"
  }
}

fn raw_database_import(line: String) -> String {
  line
  |> string.replace(
    "import { database } from ",
    "import { database as rawDatabase } from ",
  )
  |> string.replace("const database=", "const rawDatabase=")
}

pub fn has_password_method(auth: model.Auth) -> Bool {
  list.any(auth.methods, fn(method) {
    case method {
      model.PasswordMethod(..) -> True
      _ -> False
    }
  })
}

fn workers_shell_mjs(app: App, auth: model.Auth, header: String) -> String {
  let db_line = raw_database_import(database.import_line(app, server_root))
  let has_pw = has_password_method(auth)
  let pw_imports = case has_pw {
    False -> ""
    True ->
      "import { argon2id, argon2Verify } from './argon2_wasm.mjs';\n"
      <> "import { createWorkersPasswordHasher } from '"
      <> auth_root
      <> "password_workers.mjs';\n"
  }
  let pw_decl = case has_pw {
    False -> ""
    True ->
      "const passwordHasher = createWorkersPasswordHasher({ argon2id, argon2Verify });\n"
  }
  let pw_arg = case has_pw {
    False -> ""
    True -> ", passwordHasher"
  }
  "//// GENERATED from server.auth [sha256:"
  <> header
  <> "] — do not edit\n"
  <> "import { WorkerEntrypoint } from 'cloudflare:workers';\n"
  <> "import { authHandlers, authSystem } from '"
  <> auth_root
  <> "shell.mjs';\n"
  <> "import { guardedDatabase } from '"
  <> server_root
  <> "db_isolation.mjs';\n"
  <> pw_imports
  <> db_line
  <> "import { config } from './config.mjs';\n"
  <> "import { SQL } from './sql.mjs';\n"
  <> "const observe = event => console.log(JSON.stringify({ component: 'auth_database', ...event }));\n"
  <> "const database = guardedDatabase(rawDatabase, { side: 'auth', sql: "
  <> json_string(isolation_sql(app))
  <> ", bindingName: "
  <> binding_name_js(app)
  <> " });\n"
  <> pw_decl
  <> "const handlers = authHandlers({ config, sql: SQL, database, observe"
  <> pw_arg
  <> " });\n"
  <> "export const AuthSystem = authSystem({ WorkerEntrypoint, config, sql: SQL, database, observe"
  <> pw_arg
  <> " });\n"
  <> "export default handlers;\n"
}

fn lambda_shell_mjs(
  app: App,
  auth: model.Auth,
  all_entries: List(face.HttpEntry),
  declared_targets: List(model.Target),
  header: String,
) -> String {
  let db_line =
    raw_database_import(database.lambda_import_line(app, server_root))
  let env_rows = auth_env_rows(app, auth, all_entries, declared_targets)
  let secrets =
    env_rows
    |> list.filter(fn(row) { row.1 == "secret" })
    |> list.map(fn(row) { Text(row.0) })
  "//// GENERATED from server.auth [sha256:"
  <> header
  <> "] — do not edit\n"
  <> "import { authLambda } from '"
  <> auth_root
  <> "shell_lambda.mjs';\n"
  <> "import { guardedDatabase } from '"
  <> server_root
  <> "db_isolation.mjs';\n"
  <> db_line
  <> "import { config } from './config.mjs';\n"
  <> "import { SQL } from './sql.mjs';\n"
  <> "import { build } from './build.mjs';\n"
  <> "const observe = event => console.log(JSON.stringify({ component: 'auth_database', ...event }));\n"
  <> "const database = guardedDatabase(rawDatabase, { side: 'auth', sql: "
  <> json_string(isolation_sql(app))
  <> ", bindingName: "
  <> binding_name_js(app)
  <> " });\n"
  <> "const crons = [{ workers: "
  <> json_string(cron_schedule)
  <> ", scheduler: "
  <> json_string(cron_scheduler)
  <> " }];\n"
  <> "const secrets = "
  <> render_json(Items(secrets), "")
  <> ";\n"
  <> "export const handler = authLambda({ config, sql: SQL, database, observe }, { build, crons, secrets });\n"
}

fn build_mjs(declared_targets: List(model.Target), header: String) -> File {
  let target_names =
    list.map(declared_targets, fn(target) {
      case target {
        model.WorkersTarget -> Text("workers")
        model.LambdaTarget(..) -> Text("lambda")
      }
    })
  File(
    path: "src/gen/auth/build.mjs",
    text: "//// GENERATED from server.auth [sha256:"
      <> header
      <> "] — do not edit\n"
      <> "export const build = { yumemi: "
      <> json_string(release)
      <> ", input: "
      <> json_string(header)
      <> ", targets: "
      <> render_json(Items(target_names), "")
      <> " };\n",
  )
}

// ── `src/gen/auth/targets.json` ──────────────────────────────────────────────

fn auth_env_rows(
  app: App,
  auth: model.Auth,
  all_entries: List(face.HttpEntry),
  declared_targets: List(model.Target),
) -> List(#(String, String, String, String)) {
  let has_lambda = targets.has_lambda(declared_targets)
  let db_rows = case app.server.database {
    Some(model.PostgresDatabase(env: env)) -> [
      #(
        env,
        "vars",
        "app",
        "the Auth Postgres connection string of database Postgres(env:) (MUST be a separate database or separate role without privileges on app/framework schemas)",
      ),
    ]
    Some(model.NeonHttpDatabase) | None -> [
      #(
        "DATABASE_URL",
        "vars",
        "framework",
        "the Auth Postgres connection string (MUST be a separate database or separate role without privileges on app/framework schemas)",
      ),
    ]
  }
  let base_rows = [
    #(
      "DATABASE_READ_TIMEOUT_MS",
      "vars",
      "framework",
      "optional read timeout in ms",
    ),
    #(
      "APP_URL",
      "vars",
      "framework",
      "https URL of the App up to an entry prefix (used when service binding APP is absent)",
    ),
    #(
      "YUMEMI_APP_SYSTEM_KEY",
      "secret",
      "framework",
      "HMAC key for calling AppSystem over HTTP (32+ chars)",
    ),
    #(
      "YUMEMI_AUTH_SYSTEM_KEY",
      "secret",
      "framework",
      "HMAC key for verifying AuthSystem HTTP calls (32+ chars; must differ from YUMEMI_APP_SYSTEM_KEY)",
    ),
    #(
      "YUMEMI_AUTH_SYSTEM_KEY_PREVIOUS",
      "secret",
      "framework",
      "optional previous key during rotation",
    ),
    ..case has_lambda {
      True -> [
        #(
          "YUMEMI_ORIGIN_SECRET",
          "secret",
          "framework",
          "CloudFront x-yumemi-origin-secret header value (Lambda only)",
        ),
      ]
      False -> []
    }
  ]
  let core_secrets = [
    #(
      "PEPPER",
      "secret",
      "framework",
      "HMAC-SHA256 key for password and verification code digests (32+ chars)",
    ),
    #(
      "EMAIL_HMAC",
      "secret",
      "framework",
      "HMAC-SHA256 key for email lookup, rate-limit keys and mail-stop MACs (32+ chars)",
    ),
    #(
      "KEK_IDP",
      "secret",
      "framework",
      "base64/base64url 32-byte AES-GCM key for email ciphertext and SMS replay sealing",
    ),
    #(
      "PROOF_HMAC",
      "secret",
      "framework",
      "HMAC-SHA256 key for __Host-auth browser cookies, app_session_hash and OAuth proofs (32+ chars)",
    ),
  ]
  let host_rows =
    list.flatten([
      [#(idp_host_env(auth), "vars", "app", "host of the IdP")],
      list.map(all_pages_entry_names(all_entries), fn(name) {
        #(
          host_env_of(name),
          "vars",
          "app",
          "host of AllPages entry " <> name <> " (return URL check)",
        )
      }),
      case auth.cookie {
        model.CookieDomain(env: env) -> [
          #(env, "vars", "app", "Domain attribute of session cookie"),
        ]
        model.HostOnly -> []
      },
    ])
  let upstream_rows =
    list.flatten([
      case list.contains(auth.methods, model.GoogleMethod) {
        True -> [
          #("GOOGLE_CLIENT_ID", "secret", "app", "Google OIDC client id"),
          #(
            "GOOGLE_CLIENT_SECRET",
            "secret",
            "app",
            "Google OIDC client secret",
          ),
        ]
        False -> []
      },
      case list.contains(auth.methods, model.GitHubMethod) {
        True -> [
          #("GITHUB_CLIENT_ID", "secret", "app", "GitHub App client id"),
          #("GITHUB_CLIENT_SECRET", "secret", "app", "GitHub App client secret"),
        ]
        False -> []
      },
      case
        list.contains(auth.methods, model.GoogleMethod)
        || list.contains(auth.methods, model.GitHubMethod)
      {
        True -> [
          #(
            "YUMEMI_AUTH_TEST_UPSTREAM",
            "vars",
            "framework",
            "optional test flag (do not set in production)",
          ),
          #(
            "YUMEMI_AUTH_TEST_UPSTREAM_KEY",
            "secret",
            "framework",
            "optional test upstream signing key (32+ chars; do not set in production)",
          ),
        ]
        False -> []
      },
    ])
  let mail_rows = case auth.mail {
    None -> []
    Some(model.Mail(from: from, ..)) ->
      list.flatten([
        [#(from, "vars", "app", "sender address for auth mail")],
        [
          #(
            "MAIL_DAILY_BUDGET",
            "vars",
            "framework",
            "optional override for daily mail budget",
          ),
        ],
        case has_lambda {
          True -> [
            #(
              "SES_REGION",
              "vars",
              "framework",
              "optional AWS region for SES v2 (default AWS_REGION)",
            ),
          ]
          False -> []
        },
      ])
  }
  let human_rows = case auth.human, app.server.challenge {
    Some(model.HumanCheck(site_key: site_key, ..)), Some(ch) -> [
      #(site_key, "vars", "app", "site key of auth.human"),
      #(ch.secret, "secret", "app", "secret of challenge"),
      #(ch.provider, "vars", "app", "provider of challenge"),
      #(
        "YUMEMI_CHALLENGE_TEST",
        "vars",
        "framework",
        "optional challenge test flag (do not set in production)",
      ),
    ]
    Some(model.HumanCheck(site_key: site_key, ..)), None -> [
      #(site_key, "vars", "app", "site key of auth.human"),
    ]
    None, _ -> []
  }
  let phone_rows = case auth.phone {
    None -> []
    Some(model.FirebasePhone(
      project_id: project_id,
      api_key: api_key,
      daily_budget: daily_budget,
      required: required,
      test_numbers: test_numbers,
      ..,
    )) ->
      list.flatten([
        [
          #(
            "PHONE_HMAC",
            "secret",
            "framework",
            "HMAC-SHA256 key for verified phone digests (32+ chars)",
          ),
          #(project_id, "vars", "app", "Firebase project id"),
          #(api_key, "secret", "app", "Firebase Web API key"),
          #(daily_budget, "vars", "app", "daily SMS budget"),
          #(required, "vars", "app", "whether phone verification is required"),
        ],
        case test_numbers {
          Some(name) -> [
            #(name, "secret", "app", "Firebase test phone numbers"),
          ]
          None -> []
        },
      ])
  }
  let client_rows =
    list.flat_map(auth.clients, fn(client) {
      case client {
        model.DcrClient(redirects: redirects, ..) -> [
          #(redirects, "vars", "app", "allowed redirect URIs for DCR"),
        ]
        model.CimdClient(
          redirects: redirects,
          refuse_domains: refuse_domains,
          ..,
        ) -> [
          #(redirects, "vars", "app", "allowed redirect URIs for CIMD"),
          ..list.map(refuse_domains, fn(d) {
            #(d, "vars", "app", "refused domain list for CIMD SSRF guard")
          })
        ]
        model.StaticClient(redirects: redirects, secret: secret, ..) ->
          list.flatten([
            case redirects {
              model.FromEnvRedirects(env: env) -> [
                #(env, "vars", "app", "redirect URIs for static OAuth client"),
              ]
              _ -> []
            },
            case secret {
              Some(env) -> [
                #(env, "secret", "app", "secret for static OAuth client"),
              ]
              None -> []
            },
          ])
        model.IdentityClient(
          client_id: client_id,
          client_secret: client_secret,
          redirect_uri: redirect_uri,
          ..,
        ) -> [
          #(client_id, "vars", "app", "client_id for IdentityClient"),
          #(client_secret, "secret", "app", "client_secret for IdentityClient"),
          #(redirect_uri, "vars", "app", "redirect_uri for IdentityClient"),
        ]
      }
    })
  let mcp_override_rows = case auth.clients {
    [] -> []
    _ -> [
      #(
        "MCP_RESOURCES",
        "vars",
        "framework",
        "optional override map of resource URL to SessionMcp entry name",
      ),
    ]
  }
  let token_rows = case auth.short_tokens {
    None -> []
    Some(model.ShortTokens(kek: kek, exchange: exchange, viewer: viewer)) ->
      list.flatten([
        case kek == "KEK_IDP" {
          True -> []
          False -> [
            #(
              kek,
              "secret",
              "app",
              "base64/base64url 32-byte AES-GCM key for ES256 JWK sealing",
            ),
          ]
        },
        case exchange {
          Some(model.TokenExchange(
            audience: model.HttpsSubdomain(domain_env: domain_env, ..),
            ..,
          )) -> [
            #(domain_env, "vars", "app", "base domain for token exchange aud"),
          ]
          Some(model.TokenExchange(
            audience: model.HttpsHostFromEnv(host_env: host_env),
            ..,
          )) -> [#(host_env, "vars", "app", "host for token exchange aud")]
          None -> []
        },
        case viewer {
          Some(model.ViewerToken(domain_env: domain_env, ..)) -> [
            #(domain_env, "vars", "app", "base domain for viewer tokens"),
          ]
          None -> []
        },
      ])
  }
  list.flatten([
    db_rows,
    base_rows,
    core_secrets,
    host_rows,
    upstream_rows,
    mail_rows,
    human_rows,
    phone_rows,
    client_rows,
    mcp_override_rows,
    token_rows,
  ])
  |> list.fold([], fn(acc, row) {
    case
      list.any(acc, fn(seen: #(String, String, String, String)) {
        seen.0 == row.0
      })
    {
      True -> acc
      False -> list.append(acc, [row])
    }
  })
}

fn targets_json(
  app: App,
  auth: model.Auth,
  all_entries: List(face.HttpEntry),
  declared_targets: List(model.Target),
  input: String,
  app_pkg: String,
  workers: Bool,
  lambda: Bool,
) -> String {
  let env_rows = auth_env_rows(app, auth, all_entries, declared_targets)
  let send_email_bindings = case auth.mail {
    Some(model.Mail(binding: binding, ..)) -> [Text(binding)]
    None -> []
  }
  let routes = case auth.host {
    model.OwnHost(env: env) -> [Text("<" <> env <> ">/*")]
    model.SharedHost(entry: entry) -> {
      let host = "<" <> host_env_of(entry) <> ">"
      list.flatten([
        [
          Text(host <> "/auth/*"),
          Text(host <> "/oauth/*"),
          Text(host <> "/.well-known/oauth-authorization-server"),
        ],
        case auth.short_tokens {
          Some(_) -> [Text(host <> "/.well-known/jwks.json")]
          None -> []
        },
        case auth.security_txt {
          Some(_) -> [Text(host <> "/.well-known/security.txt")]
          None -> []
        },
      ])
    }
  }
  let iam_items = case auth.mail, lambda {
    Some(_), True -> [
      Fields([
        #("action", Text("ses:SendEmail")),
        #("resource", Text("*")),
        #(
          "note",
          Text("outbound verification and notification emails via SES v2"),
        ),
      ]),
    ]
    _, _ -> []
  }
  let base = [
    #("yumemi", Text(release)),
    #("input", Text(input)),
    #(
      "targets",
      Items(
        list.map(declared_targets, fn(target) {
          case target {
            model.WorkersTarget -> Text("workers")
            model.LambdaTarget(..) -> Text("lambda")
          }
        }),
      ),
    ),
  ]
  let workers_field = case workers {
    True -> [
      #(
        "workers",
        Fields([
          #(
            "main",
            Text("build/dev/javascript/" <> app_pkg <> "/gen/auth/shell.mjs"),
          ),
          #("exports", Items([Text("AuthSystem")])),
          #(
            "serviceBindings",
            Items([
              Fields([
                #("binding", Text("APP")),
                #("entrypoint", Text("AppSystem")),
                #("note", Text("App Worker's AppSystem entrypoint")),
              ]),
            ]),
          ),
          #("sendEmailBindings", Items(send_email_bindings)),
          #("routes", Items(routes)),
          #("crons", Items([Text(cron_schedule)])),
        ]),
      ),
    ]
    False -> []
  }
  let function_field = case lambda {
    True -> [
      #(
        "function",
        Fields([
          #("module", Text("src/gen/auth/shell.lambda.mjs")),
          #("export", Text("handler")),
          #("runtime", Text("nodejs24.x")),
          #("invokeMode", Text("RESPONSE_STREAM")),
          #("authType", Text("NONE")),
        ]),
      ),
    ]
    False -> []
  }
  let tail = [
    #("iam", Items(iam_items)),
    #(
      "crons",
      Items([
        Fields([
          #("workers", Text(cron_schedule)),
          #("scheduler", Text(cron_scheduler)),
          #("timezone", Text("UTC")),
          #("source", Text("auth sweep and signing key rotation")),
          #(
            "input",
            Fields([
              #("yumemi", Text("cron")),
              #("cron", Text(cron_schedule)),
              #("at", Text("<aws.scheduler.scheduled-time>")),
            ]),
          ),
        ]),
      ]),
    ),
    #(
      "env",
      Items(
        list.map(env_rows, fn(row) {
          Fields([
            #("name", Text(row.0)),
            #("kind", Text(row.1)),
            #("by", Text(row.2)),
            #("source", Text(row.3)),
          ])
        }),
      ),
    ),
  ]
  Fields(list.flatten([base, workers_field, function_field, tail]))
  |> render_json("")
  <> "\n"
}
