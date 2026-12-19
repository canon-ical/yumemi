//// App 側認証生成物(spec-02)── `app.server.auth != None` のときだけ以下を生成・補完する。
//// `app.server.auth == None` のアプリでは一切発火せず、既存 `gen/fixtures` は 1 バイトも変わらない。
////
//// - `db/framework/credential_floor.sql` / `db/framework/session.sql` (冪等 DDL。既存 uuid `subject_id` を text へ拡張)
//// - 既定 `framework/*` SQL(`credential_floor`, `session_issue`, `session_revoke`, `session_revoke_party`,
////   `session_onboard`, `session_subject_staff`, `session_resolve_staff`, および `SessionMcp` 時の `grant_subjects`, `grant_resolve`)
//// - 未宣言時の `ReadSession` / `SwitchSubject` attached route 自動補完(`with_defaults`)

import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/mcp
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/model.{type App, type Entity, type Prop}
import yumemi/gen/naming
import yumemi/gen/storage
import yumemi/schema

// ── 公開 API ───────────────────────────────────────────────────────────────

pub fn files(app: App) -> List(File) {
  case app.server.auth {
    None -> []
    Some(_) -> [
      File(
        path: "db/framework/credential_floor.sql",
        text: credential_floor_ddl(),
      ),
      File(path: "db/framework/session.sql", text: session_ddl()),
      File(path: "db/framework/auth_task.sql", text: auth_task_ddl()),
    ]
  }
}

pub fn queries(app: App) -> List(#(String, String)) {
  case app.server.auth {
    None -> []
    Some(auth) -> {
      let subjects = subject_metas(app)
      let session_days = auth.session_days
      let base = [
        #("framework/credential_floor", credential_floor_sql()),
        #("framework/session_issue", session_issue_sql(session_days)),
        #("framework/session_revoke", session_revoke_sql()),
        #("framework/session_revoke_party", session_revoke_party_sql()),
        #("framework/session_onboard", session_onboard_sql(subjects)),
        #(
          "framework/session_subject_staff",
          session_subject_staff_sql(subjects),
        ),
        #(
          "framework/session_resolve_staff",
          session_resolve_staff_sql(subjects, session_days),
        ),
        #("framework/auth_task_insert", auth_task_insert_sql()),
        #("framework/auth_task_claim", auth_task_claim_sql()),
        #("framework/auth_task_claim_one", auth_task_claim_one_sql()),
        #("framework/auth_task_done", auth_task_done_sql()),
        #("framework/auth_task_fail", auth_task_fail_sql()),
        #("framework/auth_task_sweep", auth_task_sweep_sql()),
      ]
      case mcp.enabled(app) {
        False -> base
        True ->
          list.append(base, [
            #("framework/grant_subjects", grant_subjects_sql(subjects)),
            #("framework/grant_resolve", grant_resolve_sql(subjects)),
          ])
      }
    }
  }
}

/// `ReadSession` / `SwitchSubject` 未宣言時に既定の attached route と role を合成する。
pub fn with_defaults(app: App) -> App {
  case app.server.auth {
    None -> app
    Some(_) -> {
      let has_read_session =
        list.any(app.server.attached_roles, fn(r) { r.role == "read_session" })
      let has_switch_subject =
        list.any(app.server.attached_roles, fn(r) { r.role == "switch_subject" })
      let subject_count =
        app.entities |> list.filter(fn(e) { e.subject }) |> list.length
      let session_prefixes =
        unique_entry_prefixes(
          app.entries
          |> list.filter(fn(e) {
            e.credential == model.SessionCredential
            || e.credential == model.SessionMcpCredential
          }),
        )
      let switch_prefixes =
        unique_entry_prefixes(
          app.entries
          |> list.filter(fn(e) {
            {
              e.credential == model.SessionCredential
              || e.credential == model.SessionMcpCredential
            }
            && e.services != model.ReadOnlyServices
          }),
        )
      let existing_names = list.map(app.attached, fn(r) { r.name })
      let #(read_routes, read_roles, taken_after_read) = case has_read_session {
        True -> #([], [], existing_names)
        False ->
          synthesize_attached(
            session_prefixes,
            "SessionRead",
            "GET",
            "/session",
            "anyone",
            "read_session",
            existing_names,
          )
      }
      let #(switch_routes, switch_roles, _) = case
        subject_count >= 2 && !has_switch_subject
      {
        False -> #([], [], taken_after_read)
        True ->
          synthesize_attached(
            switch_prefixes,
            "SessionSubject",
            "POST",
            "/session/subject",
            "party",
            "switch_subject",
            taken_after_read,
          )
      }
      case read_routes, switch_routes {
        [], [] -> app
        _, _ ->
          model.App(
            ..app,
            attached: list.flatten([app.attached, read_routes, switch_routes]),
            server: model.Server(
              ..app.server,
              attached_roles: list.flatten([
                app.server.attached_roles,
                read_roles,
                switch_roles,
              ]),
            ),
          )
      }
    }
  }
}

fn unique_entry_prefixes(
  entries: List(model.Entry),
) -> List(#(String, String)) {
  list.fold(entries, [], fn(acc: List(#(String, String)), entry) {
    case list.any(acc, fn(pair) { pair.0 == entry.prefix }) {
      True -> acc
      False -> list.append(acc, [#(entry.prefix, entry.name)])
    }
  })
}

fn synthesize_attached(
  prefixes: List(#(String, String)),
  base_name: String,
  method: String,
  suffix: String,
  who: String,
  role: String,
  taken: List(String),
) -> #(List(model.AttachedRoute), List(model.AttachedRole), List(String)) {
  list.index_fold(prefixes, #([], [], taken), fn(acc, pair, index) {
    let #(routes, roles, used) = acc
    let #(prefix, entry_name) = pair
    let candidate = case index {
      0 -> base_name
      _ -> base_name <> naming.pascal(entry_name)
    }
    let name = case list.contains(used, candidate) {
      True -> "Yumemi" <> candidate
      False -> candidate
    }
    let route =
      model.AttachedRoute(
        name: name,
        method: method,
        path: prefix <> suffix,
        who: who,
      )
    let attached_role =
      model.AttachedRole(attached: naming.snake(name), role: role, kind: "")
    #(list.append(routes, [route]), list.append(roles, [attached_role]), [
      name,
      ..used
    ])
  })
}

// ── DDL ────────────────────────────────────────────────────────────────────

fn generated_ddl(name: String, body: String) -> String {
  "-- GENERATED from yumemi framework."
  <> name
  <> " [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

pub fn credential_floor_ddl() -> String {
  let f = schema.framework
  generated_ddl(
    "credential_floor",
    "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- Per-party minimum active credential version. Sessions and MCP grants below this floor are rejected.
CREATE SCHEMA IF NOT EXISTS "
      <> f
      <> ";

CREATE TABLE IF NOT EXISTS "
      <> f
      <> ".credential_floor (
  party text NOT NULL,
  version integer NOT NULL CHECK (version >= 0),
  CONSTRAINT credential_floor_pkey PRIMARY KEY (party)
);
",
  )
}

pub fn session_ddl() -> String {
  let f = schema.framework
  generated_ddl(
    "session",
    "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- Browser sessions issued by the IdP through AppSystem.session.
CREATE SCHEMA IF NOT EXISTS "
      <> f
      <> ";

CREATE TABLE IF NOT EXISTS "
      <> f
      <> ".session (
  id text NOT NULL CHECK (id ~ '^[0-9a-f]{32}$'),
  party text NOT NULL,
  subject_kind text,
  subject_id text,
  credential_version integer NOT NULL CHECK (credential_version >= 0),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT session_pkey PRIMARY KEY (id),
  CONSTRAINT session_subject_pair CHECK ((subject_kind IS NULL) = (subject_id IS NULL))
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = '"
      <> f
      <> "'
      AND table_name = 'session'
      AND column_name = 'subject_id'
      AND data_type <> 'text'
  ) THEN
    ALTER TABLE "
      <> f
      <> ".session
      ALTER COLUMN subject_id TYPE text USING subject_id::text;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS session_party ON "
      <> f
      <> ".session (party);
",
  )
}

pub fn auth_task_ddl() -> String {
  let f = schema.framework
  generated_ddl(
    "auth_task",
    "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- Reliable App -> IdP destructive tasks staged in the same transaction as the App write.
CREATE SCHEMA IF NOT EXISTS "
      <> f
      <> ";

CREATE TABLE IF NOT EXISTS "
      <> f
      <> ".auth_task (
  id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('erase', 'drop', 'disable', 'unlink', 'proof_revoke')),
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_at timestamptz NOT NULL,
  claimed_until timestamptz,
  done_at timestamptz,
  failed_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL,
  CONSTRAINT auth_task_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS auth_task_due
  ON "
      <> f
      <> ".auth_task (next_at)
  WHERE done_at IS NULL AND failed_at IS NULL;

CREATE INDEX IF NOT EXISTS auth_task_created_at
  ON "
      <> f
      <> ".auth_task (created_at);
",
  )
}

// ── Subject メタデータ導出 ─────────────────────────────────────────────────

type SubjectMeta {
  SubjectMeta(
    module: String,
    kind: String,
    rel: String,
    id_col: String,
    party_col: String,
    active_sql: String,
    phase_expr: String,
    handle_expr: String,
    name_expr: String,
  )
}

fn subject_metas(app: App) -> List(SubjectMeta) {
  app.entities
  |> list.filter(fn(e) { e.subject })
  |> list.sort(fn(a, b) { string.compare(a.module, b.module) })
  |> list.map(fn(e) { derive_meta(app, e) })
}

fn derive_meta(app: App, e: Entity) -> SubjectMeta {
  let rel = storage.read_table(app, e)
  let id_col = e.key_column
  let party_prop = find_party_prop(e)
  let party_col = col_of(app, e, party_prop)
  let #(active_sql, phase_expr) = phase_parts(app, e)
  let handle_expr = derive_handle_expr(app, e)
  let name_expr = derive_name_expr(app, e, handle_expr)
  SubjectMeta(
    module: e.module,
    kind: e.module,
    rel: rel,
    id_col: id_col,
    party_col: party_col,
    active_sql: active_sql,
    phase_expr: phase_expr,
    handle_expr: handle_expr,
    name_expr: name_expr,
  )
}

fn find_party_prop(e: Entity) -> String {
  let party_props =
    list.filter(e.props, fn(prop) {
      case prop.kind {
        model.ValueProp(type_ref: model.TypeRef(name: "PartyId", ..)) -> True
        _ -> False
      }
    })
  case list.find(party_props, fn(p) { p.name == "party" }) {
    Ok(p) -> p.name
    Error(_) ->
      case party_props {
        [first, ..] -> first.name
        [] -> "party"
      }
  }
}

fn col_of(app: App, e: Entity, prop_name: String) -> String {
  let override =
    list.find_map(app.server.storage, fn(row) {
      case row {
        model.ColumnName(entity: mod, property: p, column: c)
          if mod == e.module && p == prop_name
        -> Ok(c)
        _ -> Error(Nil)
      }
    })
  case override {
    Ok(c) -> c
    Error(_) ->
      case list.find(e.fields, fn(f) { f.name == prop_name }) {
        Ok(f) -> f.column
        Error(_) -> prop_name
      }
  }
}

fn phase_parts(app: App, e: Entity) -> #(String, String) {
  case e.phases {
    [] -> #("TRUE", "NULL::text")
    phases -> {
      let snake_phases = list.map(phases, naming.snake)
      let p_col = col_of(app, e, "phase")
      let has_onboard_or_retiring =
        list.any(snake_phases, fn(p) { p == "onboarded" || p == "retiring" })
      let live_phases = case
        has_onboard_or_retiring,
        list.contains(snake_phases, "retired")
      {
        True, _ ->
          list.filter(snake_phases, fn(p) {
            p == "onboarded" || p == "retiring"
          })
        False, True -> list.filter(snake_phases, fn(p) { p != "retired" })
        False, False -> snake_phases
      }
      let literals = live_phases |> list.map(sql_literal) |> string.join(", ")
      let expr = "e." <> p_col <> "::text"
      #(expr <> " IN (" <> literals <> ")", expr)
    }
  }
}

fn is_string_prop(app: App, prop: Prop) -> Bool {
  case prop.repeated, prop.kind {
    False, model.ValueProp(type_ref: tr) ->
      case tr.name, tr.module {
        "String", _ -> True
        _, Some(mod) ->
          case string.starts_with(mod, "gen/types/") {
            True -> {
              let scalar = string.drop_start(mod, 10)
              list.any(app.value_types, fn(vt) {
                vt.name == scalar && vt.backing == model.StringValue
              })
            }
            False -> False
          }
        _, None ->
          list.any(app.value_types, fn(vt) {
            vt.type_name == tr.name && vt.backing == model.StringValue
          })
      }
    _, _ -> False
  }
}

fn string_col_expr(app: App, e: Entity, prop_name: String) -> Option(String) {
  case list.find(e.props, fn(p) { p.name == prop_name }) {
    Ok(prop) ->
      case is_string_prop(app, prop) {
        True -> Some("e." <> col_of(app, e, prop.name) <> "::text")
        False -> None
      }
    Error(_) -> None
  }
}

fn derive_handle_expr(app: App, e: Entity) -> String {
  case e.path_key_props {
    [single] ->
      case string_col_expr(app, e, single) {
        Some(expr) -> expr
        None ->
          case string_col_expr(app, e, "handle") {
            Some(expr) -> expr
            None -> "NULL::text"
          }
      }
    _ ->
      case string_col_expr(app, e, "handle") {
        Some(expr) -> expr
        None -> "NULL::text"
      }
  }
}

fn derive_name_expr(app: App, e: Entity, handle_expr: String) -> String {
  case
    list.find_map(["name", "nickname", "display_name", "title"], fn(candidate) {
      case string_col_expr(app, e, candidate) {
        Some(expr) -> Ok(expr)
        None -> Error(Nil)
      }
    })
  {
    Ok(expr) -> expr
    Error(_) -> handle_expr
  }
}

fn sql_literal(text: String) -> String {
  "'" <> string.replace(text, "'", "''") <> "'"
}

// ── 既定 SQL テンプレート ──────────────────────────────────────────────────

fn credential_floor_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.credential_floor — do not edit
INSERT INTO " <> f <> ".credential_floor(party,version) VALUES($1,$2::integer)
ON CONFLICT(party) DO UPDATE SET version=GREATEST(credential_floor.version,EXCLUDED.version)
RETURNING version;
"
}

fn session_issue_sql(session_days: Int) -> String {
  let f = schema.framework
  let s = int.to_string(session_days)
  "-- GENERATED from framework.session_issue — do not edit
WITH f AS (
  INSERT INTO " <> f <> ".credential_floor(party,version) VALUES($1,0)
  ON CONFLICT(party) DO UPDATE SET version=credential_floor.version
  RETURNING version
)
INSERT INTO " <> f <> ".session(id,party,credential_version,created_at,expires_at)
SELECT $2,$1,$3::integer,now(),LEAST($4::timestamptz,now()+interval '" <> s <> " days')
FROM f WHERE $3::integer>=f.version
RETURNING id;
"
}

fn session_revoke_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.session_revoke — do not edit
UPDATE " <> f <> ".session SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL;
"
}

fn session_revoke_party_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.session_revoke_party — do not edit
UPDATE " <> f <> ".session SET revoked_at=now()
WHERE party=$1 AND revoked_at IS NULL AND credential_version<$2::integer;
"
}

fn session_onboard_sql(subjects: List(SubjectMeta)) -> String {
  let f = schema.framework
  case subjects {
    [] ->
      "-- GENERATED from framework.session_onboard — do not edit
SELECT 1 WHERE false AND $1::text IS NOT NULL AND $2::text IS NOT NULL AND $3::text IS NOT NULL;
"
    _ -> {
      let unions =
        subjects
        |> list.map(fn(s) {
          "  SELECT "
          <> sql_literal(s.kind)
          <> "::text AS kind, e."
          <> s.id_col
          <> "::text AS id
  FROM "
          <> s.rel
          <> " e
  WHERE e."
          <> s.id_col
          <> "::text = $3::text AND e."
          <> s.party_col
          <> " = $2"
        })
        |> string.join("\n  UNION ALL\n")
      "-- GENERATED from framework.session_onboard — do not edit
WITH target AS (
" <> unions <> "
  LIMIT 1
), changed AS (
  UPDATE " <> f <> ".session s
  SET subject_kind = t.kind, subject_id = t.id
  FROM target t
  WHERE s.id = $1 AND s.party = $2 AND s.revoked_at IS NULL AND s.expires_at > now()
  RETURNING s.id
)
SELECT " <> f <> ".require_rows(count(*), 'conflict') FROM changed;
"
    }
  }
}

fn session_subject_staff_sql(subjects: List(SubjectMeta)) -> String {
  let f = schema.framework
  case subjects {
    [] ->
      "-- GENERATED from framework.session_subject_staff — do not edit
SELECT NULL::text AS subject_kind, NULL::text AS subject_id WHERE false AND $1::text IS NOT NULL AND $2::text IS NOT NULL AND $3::text IS NOT NULL AND $4::text IS NOT NULL;
"
    _ -> {
      let unions =
        subjects
        |> list.map(fn(s) {
          "  SELECT "
          <> sql_literal(s.kind)
          <> "::text AS kind, e."
          <> s.id_col
          <> "::text AS id
  FROM "
          <> s.rel
          <> " e
  WHERE $3 = "
          <> sql_literal(s.kind)
          <> " AND e."
          <> s.id_col
          <> "::text = $4::text AND e."
          <> s.party_col
          <> " = $2 AND "
          <> s.active_sql
        })
        |> string.join("\n  UNION ALL\n")
      "-- GENERATED from framework.session_subject_staff — do not edit
WITH target AS (
" <> unions <> "
)
UPDATE " <> f <> ".session s
SET subject_kind = t.kind, subject_id = t.id
FROM target t
WHERE s.id = $1 AND s.party = $2 AND s.revoked_at IS NULL AND s.expires_at > now()
RETURNING s.subject_kind, s.subject_id;
"
    }
  }
}

fn session_resolve_staff_sql(
  subjects: List(SubjectMeta),
  session_days: Int,
) -> String {
  let f = schema.framework
  let s_days = int.to_string(session_days)
  let h_sec = int.to_string(session_days * 86_400 / 2)
  let max_days = int.to_string(session_days * 6)
  case subjects {
    [] -> "-- GENERATED from framework.session_resolve_staff — do not edit
WITH original AS MATERIALIZED (
  SELECT s.*
  FROM " <> f <> ".session s
  LEFT JOIN " <> f <> ".credential_floor f ON f.party = s.party
  WHERE s.id = $1
    AND s.revoked_at IS NULL
    AND s.expires_at > $2::timestamptz
    AND s.created_at + interval '" <> max_days <> " days' > $2::timestamptz
    AND s.credential_version >= COALESCE(f.version, 0)
), resolved AS MATERIALIZED (
  SELECT s.*,
    (s.expires_at < $2::timestamptz + make_interval(secs => " <> h_sec <> ")) AS extend
  FROM original s
), changed AS (
  UPDATE " <> f <> ".session s
  SET expires_at = LEAST($2::timestamptz + interval '" <> s_days <> " days', s.created_at + interval '" <> max_days <> " days')
  FROM resolved r
  WHERE $3::boolean AND r.extend AND s.id = r.id AND s.revoked_at IS NULL AND s.expires_at > $2::timestamptz
  RETURNING s.expires_at
)
SELECT r.id, r.party, NULL::text AS subject_party,
  NULL::text AS subject_kind, NULL::text AS subject_id, NULL::text AS handle, NULL::text AS phase,
  COALESCE(c.expires_at, r.expires_at) AS expires_at, r.created_at,
  ($3::boolean AND r.extend AND c.expires_at IS NULL) AS retry,
  (r.extend AND c.expires_at IS NOT NULL) AS extended,
  false AS suspended,
  '[]'::jsonb AS consents,
  '[]'::jsonb AS subjects
FROM resolved r LEFT JOIN changed c ON true;
"
    [one] -> "-- GENERATED from framework.session_resolve_staff — do not edit
WITH original AS MATERIALIZED (
  SELECT s.*
  FROM " <> f <> ".session s
  LEFT JOIN " <> f <> ".credential_floor f ON f.party = s.party
  WHERE s.id = $1
    AND s.revoked_at IS NULL
    AND s.expires_at > $2::timestamptz
    AND s.created_at + interval '" <> max_days <> " days' > $2::timestamptz
    AND s.credential_version >= COALESCE(f.version, 0)
), available AS MATERIALIZED (
  SELECT " <> sql_literal(one.kind) <> "::text AS kind,
    e." <> one.id_col <> "::text AS id,
    e." <> one.party_col <> " AS party,
    " <> one.handle_expr <> " AS handle,
    " <> one.phase_expr <> " AS phase,
    to_jsonb(e) AS row_json
  FROM " <> one.rel <> " e
  JOIN original s ON e." <> one.party_col <> " = s.party
  WHERE " <> one.active_sql <> "
), explicit AS MATERIALIZED (
  SELECT " <> sql_literal(one.kind) <> "::text AS kind,
    e." <> one.id_col <> "::text AS id,
    e." <> one.party_col <> " AS party,
    " <> one.handle_expr <> " AS handle,
    " <> one.phase_expr <> " AS phase,
    " <> one.active_sql <> " AS active,
    to_jsonb(e) AS row_json
  FROM " <> one.rel <> " e
  JOIN original s ON s.subject_kind = " <> sql_literal(one.kind) <> " AND s.subject_id::text = e." <> one.id_col <> "::text
), auto_pick AS MATERIALIZED (
  SELECT a.*
  FROM available a
  WHERE (SELECT count(*) FROM available) = 1
), chosen AS MATERIALIZED (
  SELECT
    CASE
      WHEN s.subject_kind IS NOT NULL THEN CASE WHEN ex.active THEN ex.kind ELSE NULL END
      ELSE ap.kind
    END AS next_kind,
    CASE
      WHEN s.subject_kind IS NOT NULL THEN CASE WHEN ex.active THEN ex.id ELSE NULL END
      ELSE ap.id
    END AS next_id,
    CASE
      WHEN s.subject_kind IS NOT NULL THEN ex.party
      ELSE ap.party
    END AS subject_party,
    CASE
      WHEN s.subject_kind IS NOT NULL THEN CASE WHEN ex.active THEN ex.handle ELSE NULL END
      ELSE ap.handle
    END AS handle,
    CASE
      WHEN s.subject_kind IS NOT NULL THEN CASE WHEN ex.active THEN ex.phase ELSE NULL END
      ELSE ap.phase
    END AS phase,
    CASE
      WHEN s.subject_kind IS NOT NULL THEN CASE WHEN ex.active THEN ex.row_json ELSE NULL END
      ELSE ap.row_json
    END AS entity_json
  FROM original s
  LEFT JOIN explicit ex ON true
  LEFT JOIN auto_pick ap ON s.subject_kind IS NULL
), resolved AS MATERIALIZED (
  SELECT s.*, ch.subject_party, ch.next_kind, ch.next_id, ch.handle, ch.phase, ch.entity_json,
    (s.expires_at < $2::timestamptz + make_interval(secs => " <> h_sec <> ")) AS extend,
    (s.subject_kind IS NOT NULL AND ch.next_kind IS NULL) AS clear_subject,
    (s.subject_kind IS NULL AND ch.next_kind IS NOT NULL) AS set_subject
  FROM original s CROSS JOIN chosen ch
), changed AS (
  UPDATE " <> f <> ".session s
  SET subject_kind = r.next_kind,
      subject_id = r.next_id,
      expires_at = CASE WHEN r.extend THEN LEAST($2::timestamptz + interval '" <> s_days <> " days', s.created_at + interval '" <> max_days <> " days') ELSE s.expires_at END
  FROM resolved r
  WHERE $3::boolean
    AND (r.extend OR r.clear_subject OR r.set_subject)
    AND (r.subject_party IS NULL OR r.subject_party = r.party)
    AND s.id = r.id
    AND s.revoked_at IS NULL
    AND s.expires_at > $2::timestamptz
    AND (s.subject_kind, s.subject_id) IS NOT DISTINCT FROM (r.subject_kind, r.subject_id)
  RETURNING s.subject_kind, s.subject_id, s.expires_at
)
SELECT r.id, r.party, r.subject_party,
  r.next_kind AS subject_kind, r.next_id AS subject_id, r.handle, r.phase,
  COALESCE(c.expires_at, r.expires_at) AS expires_at, r.created_at,
  r.entity_json AS " <> one.module <> ",
  ($3::boolean AND (r.extend OR r.clear_subject OR r.set_subject) AND c.expires_at IS NULL AND (r.subject_party IS NULL OR r.subject_party = r.party)) AS retry,
  (r.extend AND c.expires_at IS NOT NULL) AS extended,
  false AS suspended,
  '[]'::jsonb AS consents,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('kind', a.kind, 'id', a.id, 'handle', a.handle, 'phase', a.phase))
    FROM available a
  ), '[]'::jsonb) AS subjects
FROM resolved r LEFT JOIN changed c ON true;
"
    many -> {
      let subject_unions =
        many
        |> list.map(fn(s) {
          "  SELECT " <> sql_literal(s.kind) <> "::text AS kind,
    e." <> s.id_col <> "::text AS id,
    e." <> s.party_col <> " AS party,
    " <> s.handle_expr <> " AS handle,
    " <> s.phase_expr <> " AS phase,
    " <> s.active_sql <> " AS active
  FROM " <> s.rel <> " e
  JOIN original s ON s.subject_kind = " <> sql_literal(s.kind) <> " AND s.subject_id::text = e." <> s.id_col <> "::text"
        })
        |> string.join("\n  UNION ALL\n")
      let entity_cols =
        many
        |> list.map(fn(s) {
          "  (SELECT to_jsonb(e) FROM "
          <> s.rel
          <> " e WHERE r.next_kind = "
          <> sql_literal(s.kind)
          <> " AND e."
          <> s.id_col
          <> "::text = r.next_id) AS "
          <> s.module
          <> ",\n"
        })
        |> string.concat
      let avail_unions =
        many
        |> list.map(fn(s) {
          "      SELECT jsonb_build_object('kind', "
          <> sql_literal(s.kind)
          <> ", 'id', e."
          <> s.id_col
          <> "::text, 'handle', "
          <> s.handle_expr
          <> ", 'phase', "
          <> s.phase_expr
          <> ") AS subject
      FROM "
          <> s.rel
          <> " e
      WHERE e."
          <> s.party_col
          <> " = r.party AND "
          <> s.active_sql
        })
        |> string.join("\n      UNION ALL\n")
      "-- GENERATED from framework.session_resolve_staff — do not edit
WITH original AS MATERIALIZED (
  SELECT s.*
  FROM " <> f <> ".session s
  LEFT JOIN " <> f <> ".credential_floor f ON f.party = s.party
  WHERE s.id = $1
    AND s.revoked_at IS NULL
    AND s.expires_at > $2::timestamptz
    AND s.created_at + interval '" <> max_days <> " days' > $2::timestamptz
    AND s.credential_version >= COALESCE(f.version, 0)
), subject AS MATERIALIZED (
" <> subject_unions <> "
), resolved AS MATERIALIZED (
  SELECT s.*, t.party AS subject_party,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.kind END AS next_kind,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.id END AS next_id,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.handle END AS handle,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.phase END AS phase,
    (s.expires_at < $2::timestamptz + make_interval(secs => " <> h_sec <> ")) AS extend,
    (s.subject_kind IS NOT NULL AND (t.id IS NULL OR NOT t.active)) AS clear_subject
  FROM original s LEFT JOIN subject t ON true
), changed AS (
  UPDATE " <> f <> ".session s
  SET subject_kind = r.next_kind,
      subject_id = r.next_id,
      expires_at = CASE WHEN r.extend THEN LEAST($2::timestamptz + interval '" <> s_days <> " days', s.created_at + interval '" <> max_days <> " days') ELSE s.expires_at END
  FROM resolved r
  WHERE $3::boolean
    AND (r.extend OR r.clear_subject)
    AND (r.subject_party IS NULL OR r.subject_party = r.party)
    AND s.id = r.id
    AND s.revoked_at IS NULL
    AND s.expires_at > $2::timestamptz
    AND (s.subject_kind, s.subject_id) IS NOT DISTINCT FROM (r.subject_kind, r.subject_id)
  RETURNING s.subject_kind, s.subject_id, s.expires_at
)
SELECT r.id, r.party, r.subject_party,
  r.next_kind AS subject_kind, r.next_id AS subject_id, r.handle, r.phase,
  COALESCE(c.expires_at, r.expires_at) AS expires_at, r.created_at,
" <> entity_cols <> "  ($3::boolean AND (r.extend OR r.clear_subject) AND c.expires_at IS NULL AND (r.subject_party IS NULL OR r.subject_party = r.party)) AS retry,
  (r.extend AND c.expires_at IS NOT NULL) AS extended,
  false AS suspended,
  '[]'::jsonb AS consents,
  COALESCE((
    SELECT jsonb_agg(avail.subject)
    FROM (
" <> avail_unions <> "
    ) avail
  ), '[]'::jsonb) AS subjects
FROM resolved r LEFT JOIN changed c ON true;
"
    }
  }
}

fn grant_subjects_sql(subjects: List(SubjectMeta)) -> String {
  case subjects {
    [] ->
      "-- GENERATED from framework.grant_subjects — do not edit
SELECT NULL::text AS party, NULL::text AS kind, NULL::text AS id, NULL::text AS name WHERE false AND $1::text IS NOT NULL;
"
    _ -> {
      let unions =
        subjects
        |> list.map(fn(s) {
          "SELECT e."
          <> s.party_col
          <> " AS party, "
          <> sql_literal(s.kind)
          <> "::text AS kind, e."
          <> s.id_col
          <> "::text AS id, "
          <> s.name_expr
          <> " AS name
FROM "
          <> s.rel
          <> " e
WHERE e."
          <> s.party_col
          <> " = $1 AND "
          <> s.active_sql
        })
        |> string.join("\nUNION ALL\n")
      "-- GENERATED from framework.grant_subjects — do not edit
" <> unions <> ";
"
    }
  }
}

fn grant_resolve_sql(subjects: List(SubjectMeta)) -> String {
  let f = schema.framework
  let subject_cte = case subjects {
    [] ->
      "  SELECT NULL::text AS kind, NULL::text AS id, NULL::text AS party, NULL::text AS handle, NULL::text AS phase, false AS active WHERE false"
    _ ->
      subjects
      |> list.map(fn(s) { "  SELECT " <> sql_literal(s.kind) <> "::text AS kind,
    e." <> s.id_col <> "::text AS id,
    e." <> s.party_col <> " AS party,
    " <> s.handle_expr <> " AS handle,
    " <> s.phase_expr <> " AS phase,
    " <> s.active_sql <> " AS active
  FROM " <> s.rel <> " e
  JOIN g ON g.subject_kind = " <> sql_literal(s.kind) <> " AND g.subject_id = e." <> s.id_col <> "::text" })
      |> string.join("\n  UNION ALL\n")
  }
  let entity_cols =
    subjects
    |> list.map(fn(s) {
      "  (SELECT to_jsonb(e) FROM "
      <> s.rel
      <> " e WHERE r.next_kind = "
      <> sql_literal(s.kind)
      <> " AND e."
      <> s.id_col
      <> "::text = r.next_id) AS "
      <> s.module
      <> ",\n"
    })
    |> string.concat
  let avail_unions = case subjects {
    [] -> "      SELECT NULL::jsonb AS subject WHERE false"
    _ ->
      subjects
      |> list.map(fn(s) {
        "      SELECT jsonb_build_object('kind', "
        <> sql_literal(s.kind)
        <> ", 'id', e."
        <> s.id_col
        <> "::text, 'handle', "
        <> s.handle_expr
        <> ", 'phase', "
        <> s.phase_expr
        <> ") AS subject
      FROM "
        <> s.rel
        <> " e
      WHERE e."
        <> s.party_col
        <> " = r.party AND "
        <> s.active_sql
      })
      |> string.join("\n      UNION ALL\n")
  }
  "-- GENERATED from framework.grant_resolve — do not edit
WITH g AS MATERIALIZED (
  SELECT g.*, f.version AS credential_floor
  FROM " <> f <> ".\"grant\" g
  LEFT JOIN " <> f <> ".credential_floor f ON f.party = g.party
  WHERE g.access_hash = $1
    AND g.revoked_at IS NULL
    AND g.access_expires_at > $2::timestamptz
    AND g.expires_at > $2::timestamptz
    AND g.credential_version >= COALESCE(f.version, 0)
), subject AS MATERIALIZED (
" <> subject_cte <> "
), resolved AS MATERIALIZED (
  SELECT g.*,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.party END AS subject_party,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.kind END AS next_kind,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.id END AS next_id,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.handle END AS handle,
    CASE WHEN t.id IS NULL OR NOT t.active THEN NULL ELSE t.phase END AS phase
  FROM g LEFT JOIN subject t ON true
)
SELECT r.id, r.party, r.subject_party,
  r.next_kind AS subject_kind, r.next_id AS subject_id, r.handle, r.phase,
  r.expires_at, r.created_at,
" <> entity_cols <> "  false AS retry,
  false AS extended,
  false AS suspended,
  '[]'::jsonb AS consents,
  COALESCE((
    SELECT jsonb_agg(avail.subject)
    FROM (
" <> avail_unions <> "
    ) avail
  ), '[]'::jsonb) AS subjects,
  r.entry, r.id AS grant_id, r.client, r.credential_version, r.credential_floor,
  r.access_expires_at, r.revoked_at
FROM resolved r;
"
}

// ── `framework.auth_task` SQL(spec-02) ─────────────────────────────────────

fn auth_task_insert_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.auth_task_insert — do not edit
INSERT INTO " <> f <> ".auth_task(id,method,payload,attempts,next_at,created_at)
VALUES($1::uuid,$2,$3::jsonb,0,$4::timestamptz,$4::timestamptz);
"
}

fn auth_task_claim_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.auth_task_claim — do not edit
WITH due AS (
  SELECT id
  FROM " <> f <> ".auth_task
  WHERE done_at IS NULL
    AND failed_at IS NULL
    AND next_at <= $1::timestamptz
    AND (claimed_until IS NULL OR claimed_until <= $1::timestamptz)
  ORDER BY next_at ASC, created_at ASC
  LIMIT $3::integer
  FOR UPDATE SKIP LOCKED
)
UPDATE " <> f <> ".auth_task t
SET claimed_until = $2::timestamptz
FROM due
WHERE t.id = due.id
RETURNING t.id, t.method, t.payload, t.attempts, t.created_at;
"
}

fn auth_task_claim_one_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.auth_task_claim_one — do not edit
UPDATE " <> f <> ".auth_task
SET claimed_until = $3::timestamptz
WHERE id = $1::uuid
  AND done_at IS NULL
  AND failed_at IS NULL
  AND (claimed_until IS NULL OR claimed_until <= $2::timestamptz)
RETURNING id, method, payload, attempts, created_at;
"
}

fn auth_task_done_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.auth_task_done — do not edit
UPDATE " <> f <> ".auth_task
SET done_at = $2::timestamptz, claimed_until = NULL
WHERE id = $1::uuid AND done_at IS NULL;
"
}

fn auth_task_fail_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.auth_task_fail — do not edit
UPDATE " <> f <> ".auth_task
SET attempts = attempts + 1,
    next_at = $2::timestamptz,
    claimed_until = NULL,
    last_error = $3,
    failed_at = $4::timestamptz
WHERE id = $1::uuid AND done_at IS NULL;
"
}

fn auth_task_sweep_sql() -> String {
  let f = schema.framework
  "-- GENERATED from framework.auth_task_sweep — do not edit
DELETE FROM " <> f <> ".auth_task
WHERE (done_at IS NOT NULL AND done_at < $1::timestamptz)
   OR (failed_at IS NOT NULL AND failed_at < $1::timestamptz - interval '23 days');
"
}
