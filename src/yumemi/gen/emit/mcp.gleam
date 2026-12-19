//// MCP の口(0.15.0、y-mcp-a)── `credential: SessionMcp` の入口から呼べる Service の tool の定義と、framework の表
//// `framework.grant` の DDL と SQL、audit の列。設計は tech `_drafts/gleam-framework/88-mcp-entry.v0.md`。
////
//// - `src/gen/mcp-tools.json` ── MCP の入口ごとの tool の配列(契約のファイル)。`src/gen/mcp_tools.mjs` ── runtime が
////   読む定数(Service -> tool の定義、MCP の入口 -> 主体にできる kind)。どちらも MCP の入口がある app だけ
//// - tool の集合は HTTP の route の候補と同じ(runtime は `routesFor(entry)` から引き、ここの定義は中身だけを渡す)。
////   中身は既存の宣言の写し:name は Service の module 名、inputSchema は `Args` の欄の型(HTTP の decode と同じ語彙)、
////   outputSchema は `Out`(欄を持つ record のときだけ)、description は module の `////` の最初の段落(1,000 字で切る)、
////   annotations は HTTP の method(5 語の予約の動詞)と Logic の `call` の有無。書きの tool には任意の `_idempotency_key`
//// - `db/framework/grant.sql` と SQL の既定 `framework/grant_{issue,refresh,refresh_reuse,revoke}`(MCP の入口がある app だけ)。
////   検査 6 の 1 文 `framework/grant_resolve` は session の 1 文と同じ射影を返し、`framework/grant_subjects` は party の
////   主体を app の表から引くので、どちらも ★(無ければ止める)
//// - `db/framework/audit_entry.sql` と SQL の既定 `framework/audit_entry` ── audit の段の行に入口・媒体・client の列
////   (全部の app。DDL を当ててから deploy する ── 当てる前の書きは列が無くて落ちる)

import glance
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/entry as entry_emit
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/glance_util as g
import yumemi/gen/model.{type App, type Service}
import yumemi/gen/naming
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop
import yumemi/schema

/// description の上限(字)
const description_limit = 1000

pub fn enabled(app: App) -> Bool {
  list.any(app.entries, model.entry_mcp)
}

pub fn files(app: App, units: List(Unit)) -> List(File) {
  let audit = File(path: "db/framework/audit_entry.sql", text: audit_ddl())
  case enabled(app) {
    False -> [audit]
    True -> {
      let tools = tool_rows(app, units)
      [
        audit,
        File(path: "db/framework/grant.sql", text: grant_ddl()),
        File(path: "src/gen/mcp-tools.json", text: tools_json(app, tools)),
        File(path: "src/gen/mcp_tools.mjs", text: tools_module(app, tools)),
      ]
    }
  }
}

/// ★ の `framework/grant_resolve`・`framework/grant_subjects` が無ければ止める(どちらも app の主体の表を引くので生成しない)。
/// `app.server.auth != None` のときは既定 SQL が自動導出されるため止めない。
pub fn notes(
  app: App,
  app_queries: List(#(String, String)),
) -> List(stop.Note) {
  let has = fn(key) { list.any(app_queries, fn(query) { query.0 == key }) }
  case enabled(app), app.server.auth {
    False, _ | _, Some(_) -> []
    True, None ->
      [
        #(
          "framework/grant_resolve",
          "the one statement of check 6: the same projection as the session statement (with subject_party and suspended) plus entry, grant_id, client, credential_version, credential_floor, access_expires_at, expires_at and revoked_at",
        ),
        #(
          "framework/grant_subjects",
          "the one statement the consent screen and grant_issue check against: return the party's subjects as rows of {party, kind, id, name?}, with the same conditions as the session's subjects",
        ),
      ]
      |> list.filter(fn(pair) { !has(pair.0) })
      |> list.map(fn(pair) {
        stop.Note(
          class: stop.Conflict,
          text: "mcp: credential: there is a SessionMcp entry but no db/queries/"
            <> pair.0
            <> ".sql — write "
            <> pair.1,
        )
      })
  }
}

pub fn queries(app: App) -> List(#(String, String)) {
  let f = schema.framework
  let audit = #(
    "framework/audit_entry",
    "-- GENERATED from framework.audit_entry — do not edit\n"
      <> "INSERT INTO "
      <> f
      <> ".audit(request_id,stage,service,party,result,at,entry,medium,client) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9);\n",
  )
  case enabled(app) {
    False -> [audit]
    True -> [
      audit,
      #(
        "framework/grant_issue",
        "-- GENERATED from framework.grant_issue — do not edit\n"
          <> "WITH f AS (\n INSERT INTO "
          <> f
          <> ".credential_floor(party,version) VALUES($2,0)\n ON CONFLICT(party) DO UPDATE SET version=credential_floor.version RETURNING version\n)\n"
          <> "INSERT INTO "
          <> f
          <> ".\"grant\"(id,party,entry,subject_kind,subject_id,client,credential_version,access_hash,access_expires_at,refresh_hash,expires_at,created_at)\n"
          <> "SELECT $1::uuid,$2,$3,$4,$5,$6,$7::integer,$8,$9::timestamptz,$10,$11::timestamptz,$12::timestamptz FROM f WHERE $7::integer>=f.version\n"
          <> "RETURNING id;\n",
      ),
      // 回した refresh の像は `grant_refresh_used` に残す(再利用の検知、`grant_refresh_reuse`)
      #(
        "framework/grant_refresh",
        "-- GENERATED from framework.grant_refresh — do not edit\n"
          <> "WITH g AS (\n UPDATE "
          <> f
          <> ".\"grant\" g SET access_hash=$2,access_expires_at=$3::timestamptz,refresh_hash=$4,expires_at=$5::timestamptz,used_at=$6::timestamptz\n"
          <> " WHERE g.refresh_hash=$1 AND g.revoked_at IS NULL AND g.expires_at>$6::timestamptz\n"
          <> "  AND g.credential_version>=COALESCE((SELECT version FROM "
          <> f
          <> ".credential_floor WHERE party=g.party),0)\n"
          <> " RETURNING g.id,g.entry,g.client\n), u AS (\n INSERT INTO "
          <> f
          <> ".grant_refresh_used(refresh_hash,grant_id,used_at) SELECT $1,id,$6::timestamptz FROM g\n)\n"
          <> "SELECT id,entry,client FROM g;\n",
      ),
      // 使い済みの refresh がもう一度来た:その grant を取り消す(OAuth 2.1 の再利用の検知)
      #(
        "framework/grant_refresh_reuse",
        "-- GENERATED from framework.grant_refresh_reuse — do not edit\n"
          <> "UPDATE "
          <> f
          <> ".\"grant\" g SET revoked_at=$2::timestamptz FROM "
          <> f
          <> ".grant_refresh_used u\n"
          <> "WHERE u.refresh_hash=$1 AND g.id=u.grant_id AND g.revoked_at IS NULL\n"
          <> "RETURNING g.id;\n",
      ),
      #(
        "framework/grant_revoke",
        "-- GENERATED from framework.grant_revoke — do not edit\n"
          <> "UPDATE "
          <> f
          <> ".\"grant\" SET revoked_at=$2::timestamptz\n"
          <> "WHERE (id::text=$1 OR access_hash=$1 OR refresh_hash=$1) AND revoked_at IS NULL\n"
          <> "RETURNING id;\n",
      ),
      #(
        "framework/grant_revoke_client",
        "-- GENERATED from framework.grant_revoke_client — do not edit\n"
          <> "UPDATE "
          <> f
          <> ".\"grant\"\n"
          <> "SET revoked_at = $2::timestamptz\n"
          <> "WHERE (access_hash = $1 OR refresh_hash = $1)\n"
          <> "  AND client = $3\n"
          <> "  AND revoked_at IS NULL\n"
          <> "RETURNING id;\n",
      ),
    ]
  }
}

// ── DDL ─────────────────────────────────────────────────────────────────

fn generated(name: String, body: String) -> String {
  "-- GENERATED from yumemi framework."
  <> name
  <> " [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

pub fn grant_ddl() -> String {
  let f = schema.framework
  generated(
    "grant",
    "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One row per OAuth grant of the MCP endpoint (0.15.0).
-- Tokens are kept as HMAC images (`SECRET_HMAC`), never in plain text. The subject (party, subject) is the one chosen on the consent screen and does not change.
-- Only rows with revoked_at NULL, within their expiries (access and grant), and credential_version at or above credential_floor are in effect.
CREATE SCHEMA IF NOT EXISTS "
      <> f
      <> ";

CREATE TABLE IF NOT EXISTS "
      <> f
      <> ".\"grant\" (
  id uuid NOT NULL,
  party text NOT NULL,
  entry text NOT NULL,
  subject_kind text NOT NULL,
  subject_id text NOT NULL,
  client text NOT NULL,
  credential_version integer NOT NULL CHECK (credential_version >= 0),
  access_hash text NOT NULL,
  access_expires_at timestamptz NOT NULL,
  refresh_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT grant_pkey PRIMARY KEY (id),
  CONSTRAINT grant_access_hash_key UNIQUE (access_hash),
  CONSTRAINT grant_refresh_hash_key UNIQUE (refresh_hash)
);
-- Listing and revoking per party
CREATE INDEX IF NOT EXISTS grant_party ON "
      <> f
      <> ".\"grant\" (party);

-- Images of rotated (used) refresh tokens. If one is presented again, the grant is revoked (OAuth 2.1 reuse detection). Deleted with the grant.
CREATE TABLE IF NOT EXISTS "
      <> f
      <> ".grant_refresh_used (
  refresh_hash text NOT NULL,
  grant_id uuid NOT NULL,
  used_at timestamptz NOT NULL,
  CONSTRAINT grant_refresh_used_pkey PRIMARY KEY (refresh_hash),
  CONSTRAINT grant_refresh_used_grant_fkey FOREIGN KEY (grant_id) REFERENCES "
      <> f
      <> ".\"grant\" (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS grant_refresh_used_grant ON "
      <> f
      <> ".grant_refresh_used (grant_id);
",
  )
}

pub fn audit_ddl() -> String {
  let f = schema.framework
  generated(
    "audit_entry",
    "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- Entry, medium and client columns on audit rows (0.15.0).
-- medium is session, api_key or mcp; client is the MCP client id (NULL otherwise). Rows of queue consumers have NULL in all 3 columns.
-- Apply before you deploy the 0.15.0 Worker (the generated `framework/audit_entry` writes these columns).
ALTER TABLE "
      <> f
      <> ".audit ADD COLUMN IF NOT EXISTS entry text;
ALTER TABLE "
      <> f
      <> ".audit ADD COLUMN IF NOT EXISTS medium text;
ALTER TABLE "
      <> f
      <> ".audit ADD COLUMN IF NOT EXISTS client text;
",
  )
}

// ── tool の定義 ──────────────────────────────────────────────────────────

type J {
  JObj(List(#(String, J)))
  JArr(List(J))
  JStr(String)
  JInt(Int)
  JBool(Bool)
}

fn encode(value: J) -> String {
  case value {
    JObj(fields) ->
      "{"
      <> list.map(fields, fn(field) {
        encode(JStr(field.0)) <> ":" <> encode(field.1)
      })
      |> string.join(",")
      <> "}"
    JArr(items) -> "[" <> list.map(items, encode) |> string.join(",") <> "]"
    JStr(text) -> "\"" <> escape(text) <> "\""
    JInt(number) -> int.to_string(number)
    JBool(True) -> "true"
    JBool(False) -> "false"
  }
}

fn escape(text: String) -> String {
  text
  |> string.to_utf_codepoints
  |> list.map(fn(point) {
    case string.utf_codepoint_to_int(point) {
      0x22 -> "\\\""
      0x5C -> "\\\\"
      0x0A -> "\\n"
      0x0D -> "\\r"
      0x09 -> "\\t"
      0x2028 -> "\\u2028"
      0x2029 -> "\\u2029"
      code if code < 0x20 ->
        "\\u" <> string.pad_start(int.to_base16(code), 4, "0")
      _ -> string.from_utf_codepoints([point])
    }
  })
  |> string.concat
}

type Tool {
  Tool(service: String, entries: List(String), definition: J)
}

/// MCP の入口の route(`entry.routes`)の Service ごとに 1 本。method は route のもの
fn tool_rows(app: App, units: List(Unit)) -> List(Tool) {
  let mcp_entries =
    app.entries |> list.filter(model.entry_mcp) |> list.map(fn(e) { e.name })
  let routes =
    entry_emit.routes(app)
    |> list.filter(fn(route) { list.contains(mcp_entries, route.face) })
  routes
  |> list.map(fn(route) { route.service })
  |> list.unique
  |> list.sort(string.compare)
  |> list.filter_map(fn(name) {
    case list.find(app.services, fn(service) { service.module == name }) {
      Error(_) -> Error(Nil)
      Ok(service) -> {
        let mine = list.filter(routes, fn(route) { route.service == name })
        let method = case mine {
          [first, ..] -> first.method
          [] -> "POST"
        }
        Ok(Tool(
          service: name,
          entries: mine |> list.map(fn(route) { route.face }) |> list.unique,
          definition: definition(app, units, service, method),
        ))
      }
    }
  })
}

fn definition(
  app: App,
  units: List(Unit),
  service: Service,
  method: String,
) -> J {
  let unit =
    list.find(units, fn(unit) { unit.path == "service/" <> service.module })
  let text = case unit {
    Ok(unit) -> unit.text
    Error(_) -> ""
  }
  let write = method != "GET"
  let fields =
    list.flatten([
      [#("name", JStr(service.module))],
      case description(text) {
        "" -> []
        line -> [#("description", JStr(line))]
      },
      [#("inputSchema", input_schema(app, units, service, write))],
      case unit {
        Ok(unit) ->
          case output_schema(unit) {
            Some(schema) -> [#("outputSchema", schema)]
            None -> []
          }
        Error(_) -> []
      },
      [#("annotations", annotations(service, method, text))],
    ])
  JObj(fields)
}

/// module の `////` の最初の段落(空の `////` 行か `////` でない行で切る)。行は空白 1 つで繋ぎ、1,000 字で切る
pub fn description(text: String) -> String {
  text
  |> string.split("\n")
  |> list.drop_while(fn(line) { !string.starts_with(line, "////") })
  |> list.take_while(fn(line) {
    string.starts_with(line, "////")
    && string.trim(string.drop_start(line, 4)) != ""
  })
  |> list.map(fn(line) { string.trim(string.drop_start(line, 4)) })
  |> string.join(" ")
  |> string.slice(0, description_limit)
}

/// HTTP の method から(20 の段 4 の 5 語の予約)。`openWorldHint` は Logic に `call`(Connector)を含む Service だけ
fn annotations(service: Service, method: String, text: String) -> J {
  let verb = case list.last(string.split(service.module, "_")) {
    Ok(word) -> word
    Error(_) -> ""
  }
  let #(read_only, destructive, idempotent) = case method, verb {
    "GET", _ -> #(True, False, True)
    "POST", "create" -> #(False, False, False)
    "PUT", _ -> #(False, True, True)
    "DELETE", _ -> #(False, True, True)
    _, _ -> #(False, True, False)
  }
  let open =
    string.contains(text, "step.call(")
    || string.contains(text, "step.call_write(")
  JObj([
    #("readOnlyHint", JBool(read_only)),
    #("destructiveHint", JBool(destructive)),
    #("idempotentHint", JBool(idempotent)),
    #("openWorldHint", JBool(open)),
  ])
}

fn input_schema(
  app: App,
  units: List(Unit),
  service: Service,
  write: Bool,
) -> J {
  let properties =
    list.map(service.args, fn(arg) {
      #(arg.name, shape_schema(app, units, service, arg.type_))
    })
  let required =
    service.args
    |> list.filter(fn(arg) { !optional(arg.type_) })
    |> list.map(fn(arg) { JStr(arg.name) })
  let properties = case write {
    True ->
      list.append(properties, [
        #(
          "_idempotency_key",
          JObj([
            #("type", JStr("string")),
            #(
              "description",
              JStr(
                "Optional. The same key with the same arguments runs the write once (1-255 printable ASCII).",
              ),
            ),
          ]),
        ),
      ])
    False -> properties
  }
  JObj([
    #("type", JStr("object")),
    #("properties", JObj(properties)),
    #("required", JArr(required)),
  ])
}

fn optional(shape: model.TypeShape) -> Bool {
  case shape {
    model.NamedShape(module: Some("gleam/option"), name: "Option", ..)
    | model.NamedShape(module: None, name: "Option", ..) -> True
    _ -> False
  }
}

fn typed(name: String) -> J {
  JObj([#("type", JStr(name))])
}

fn formatted(format: String) -> J {
  JObj([#("type", JStr("string")), #("format", JStr(format))])
}

/// HTTP の decode(`http_runtime.mjs` の args)と同じ語彙を JSON Schema へ。導けない型は制約なし(`{}`)
fn shape_schema(
  app: App,
  units: List(Unit),
  service: Service,
  shape: model.TypeShape,
) -> J {
  case shape {
    model.NamedShape(
      module: Some("gleam/option"),
      name: "Option",
      parameters: [inner],
    )
    | model.NamedShape(module: None, name: "Option", parameters: [inner]) ->
      shape_schema(app, units, service, inner)
    model.NamedShape(module: None, name: "List", parameters: [inner]) ->
      JObj([
        #("type", JStr("array")),
        #("items", shape_schema(app, units, service, inner)),
      ])
    model.NamedShape(module: None, name: "Int", ..) -> typed("integer")
    model.NamedShape(module: None, name: "Float", ..) -> typed("number")
    model.NamedShape(module: None, name: "Bool", ..) -> typed("boolean")
    model.NamedShape(module: None, name: "String", ..) -> typed("string")
    model.NamedShape(module: Some("yumemi/time"), name: "Date", ..) ->
      formatted("date")
    model.NamedShape(module: Some("yumemi/time"), name: "Datetime", ..) ->
      formatted("date-time")
    model.NamedShape(module: Some("yumemi/time"), name: "Time", ..) ->
      typed("string")
    model.NamedShape(module: Some("yumemi/blob"), name: "Blob", ..) ->
      JObj([
        #("type", JStr("string")),
        #("description", JStr("a blob key from upload_file")),
      ])
    model.NamedShape(module: Some("yumemi/page"), name: "Cursor", ..) ->
      typed("string")
    model.NamedShape(module: Some("yumemi/page"), name: "PageSize", ..) ->
      JObj([#("type", JStr("integer")), #("minimum", JInt(1))])
    model.NamedShape(module: Some("yumemi/er"), name: "Key", ..) ->
      typed("string")
    model.NamedShape(module: Some("yumemi/front/color"), name: "Color", ..) ->
      typed("string")
    model.NamedShape(module: Some(path), name: name, ..) ->
      case string.starts_with(path, "gen/types/") {
        True -> value_schema(app, string.drop_start(path, 10))
        False -> enum_schema(units, path, name)
      }
    model.NamedShape(module: None, name: name, ..) ->
      enum_schema(units, "service/" <> service.module, name)
    model.TupleShape(_) -> JObj([])
  }
}

fn value_schema(app: App, scalar: String) -> J {
  case list.find(app.value_types, fn(value) { value.name == scalar }) {
    Ok(model.ValueType(range: Some(#(min, max)), ..)) ->
      JObj([
        #("type", JStr("integer")),
        #("minimum", JInt(min)),
        #("maximum", JInt(max)),
      ])
    Ok(model.ValueType(backing: model.IntValue, ..)) -> typed("integer")
    Ok(model.ValueType(spec: "Uuid", ..)) -> formatted("uuid")
    Ok(model.ValueType(spec: "Url", ..)) -> formatted("uri")
    _ -> typed("string")
  }
}

/// payload の無い構成子だけの sum -> 綴り(snake)の enum。それ以外は制約なし
fn enum_schema(units: List(Unit), path: String, name: String) -> J {
  case list.find(units, fn(unit) { unit.path == path }) {
    Error(_) -> JObj([])
    Ok(unit) ->
      case g.find_custom_type(unit.module, name) {
        None -> JObj([])
        Some(custom) ->
          case
            list.all(custom.variants, fn(variant: glance.Variant) {
              variant.fields == []
            })
          {
            False -> JObj([])
            True ->
              JObj([
                #("type", JStr("string")),
                #(
                  "enum",
                  JArr(
                    list.map(custom.variants, fn(variant: glance.Variant) {
                      JStr(naming.snake(variant.name))
                    }),
                  ),
                ),
              ])
          }
      }
  }
}

/// `Out` が欄を持つ 1 構成子の record なら object。欄の型は確かなもの(Int・Float・Bool・String・List・Option)だけを縛る
fn output_schema(unit: Unit) -> Option(J) {
  case g.find_custom_type(unit.module, "Out") {
    Some(custom) ->
      case custom.variants {
        [glance.Variant(fields: fields, ..)] if fields != [] -> {
          let labelled =
            list.filter_map(fields, fn(field) {
              case field {
                glance.LabelledVariantField(item: item, label: label) ->
                  Ok(#(label, item))
                glance.UnlabelledVariantField(..) -> Error(Nil)
              }
            })
          case list.length(labelled) == list.length(fields) {
            False -> None
            True ->
              Some(
                JObj([
                  #("type", JStr("object")),
                  #(
                    "properties",
                    JObj(
                      list.map(labelled, fn(pair) {
                        #(pair.0, out_type(pair.1))
                      }),
                    ),
                  ),
                  #(
                    "required",
                    JArr(
                      labelled
                      |> list.filter(fn(pair) { !out_optional(pair.1) })
                      |> list.map(fn(pair) { JStr(pair.0) }),
                    ),
                  ),
                ]),
              )
          }
        }
        _ -> None
      }
    None -> None
  }
}

fn out_optional(item: glance.Type) -> Bool {
  case item {
    glance.NamedType(name: "Option", ..) -> True
    _ -> False
  }
}

fn out_type(item: glance.Type) -> J {
  case item {
    glance.NamedType(name: "Int", module: None, ..) -> typed("integer")
    glance.NamedType(name: "Float", module: None, ..) -> typed("number")
    glance.NamedType(name: "Bool", module: None, ..) -> typed("boolean")
    glance.NamedType(name: "String", module: None, ..) -> typed("string")
    glance.NamedType(name: "List", module: None, parameters: [inner], ..) ->
      JObj([#("type", JStr("array")), #("items", out_type(inner))])
    glance.NamedType(name: "Option", parameters: [inner], ..) -> out_type(inner)
    _ -> JObj([])
  }
}

// ── 生成物 ──────────────────────────────────────────────────────────────

fn tools_json(app: App, tools: List(Tool)) -> String {
  let body =
    app.entries
    |> list.filter(model.entry_mcp)
    |> list.map(fn(entry) {
      #(
        entry.name,
        JArr(
          tools
          |> list.filter(fn(tool) { list.contains(tool.entries, entry.name) })
          |> list.map(fn(tool) { tool.definition }),
        ),
      )
    })
  encode(JObj(body)) <> "\n"
}

fn tools_module(app: App, tools: List(Tool)) -> String {
  let entries =
    app.entries
    |> list.filter(model.entry_mcp)
    |> list.map(fn(entry) {
      #(entry.name, case entry.subject {
        model.AnyEntrySubject -> "null"
        model.NamedEntrySubjects(names) ->
          encode(JArr(list.map(names, fn(name) { JStr(naming.snake(name)) })))
      })
    })
  let body =
    "// Service -> the MCP tool definition (name, description, inputSchema, outputSchema, annotations). The set is routesFor of the runtime.\n"
    <> "export const tools={\n"
    <> list.map(tools, fn(tool) {
      " " <> tool.service <> ":" <> encode(tool.definition) <> ",\n"
    })
    |> string.concat
    <> "};\n"
    <> "// MCP entry -> the kinds a grant's subject can be (null for AnySubject). Checked by grant_issue of AppSystem.\n"
    <> "export const entries={"
    <> list.map(entries, fn(pair) { pair.0 <> ":" <> pair.1 })
    |> string.join(",")
    <> "};\n"
  "//// GENERATED from entry.entries / service declarations (MCP tools) [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}
