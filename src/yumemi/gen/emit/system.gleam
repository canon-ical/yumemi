//// アプリの間の読みの入口(B10、`server.systems`)と呼ぶ側の口(`SystemCall`)の生成(0.16.0、yumemi-016-c9)。字だけを返し、
//// 置き場は `back`(Workers の殻 `shell.mjs`・Lambda の殻 `shell.lambda.mjs`・connector の `.gleam`)と `runtime`
//// (connector の表)が持つ。runtime の中身は framework の `server/system.mjs`。設計の正典は tech
//// `_drafts/yumemi-lambda/design.v0.md` の「B10」「契約の働き 7」。
////
//// | 宣言 | Workers | Lambda |
//// |---|---|---|
//// | `systems` の入口 1 つ | `export const <Pascal>=systemEntrypoint(..)`(`WorkerEntrypoint`、口は `<口>(input)`)と `POST <prefix>/_yumemi/system/<名>/<口>`(署名付き) | `POST <prefix>/_yumemi/system/<名>/<口>`(署名付き) |
//// | `AppSystem`(`Lambda` を宣言した app) | 今の `export const AppSystem` と `POST <prefix>/_yumemi/system/app/<口>`(署名付き) | `POST <prefix>/_yumemi/system/app/<口>`(署名付き) |
//// | connector の `SystemCall` | service binding `<SYSTEM>` の RPC(無ければ下と同じ) | env `<SYSTEM>_URL` へ署名付きの POST |
////
//// 鍵は入口ごと(r2、ゲート 2 の P0-1):`AppSystem` の HTTP は `YUMEMI_APP_SYSTEM_KEY`、入口 `<名>` は `<NAME>_SYSTEM_KEY`(と
//// それぞれの `_PREVIOUS`)。呼ぶ側の `SystemCall(system: "<名>")` は `<NAME>_SYSTEM_KEY` で署名する。
////
//// やり直しの断り(yumemi-016-c10):署名は v2(要求ごとの nonce を含む)。殻の `systemHttp` に `database`・`observe`・`run` を
//// 渡し、署名の合った要求の nonce を表 `framework.system_nonce` に入れる(DDL と SQL の既定は `emit/system_nonce`、出すのは
//// この口を出す app だけ)。
////
//// 宣言しない app(`systems` も `SystemCall` も `Lambda` も無い)の生成物は 1 字も変わらない(`AppSystem` の HTTP の口は、
//// `Lambda` を宣言した app にだけ足す。Workers の殻にも足すのは、片方の指し先だけを Lambda に切り替えても呼べるようにするため)。
////
//// 第 69 条 アプリの間の読みの入口(exit 4):入口の名・口の名が `[a-z][a-z0-9_]*` でない、入口の名が `app`(`AppSystem` の
//// HTTP の名)、同じ入口の名・同じ入口の中の同じ口の名が 2 つ以上、入口の class の名(名の PascalCase)が `AppSystem`・
//// `YumemiLive`・gear の DO の class(`gear_objects`、0.18.0)・ほかの入口の class と重なる、口の名が `WorkerEntrypoint` の予約の名、口の無い入口、
//// 口の Service が無い・読みの Service でない・allow が `System` の句だけでない、返す欄が無い・重なる・Service の `Out` の欄に
//// 無い(`Out` が欄を持つ 1 構成子の record でない)。`SystemCall` の `system`・`method` が `[a-z][a-z0-9_]*` でない・`system` が
//// `app`・`method` が `WorkerEntrypoint` の予約の名(r3)。入口と `SystemCall` の名から作る env と binding の名(`<NAME>`・
//// `<NAME>_URL`・`<NAME>_SYSTEM_KEY`・その `_PREVIOUS`)が framework の名(`YUMEMI_`・`AWS_`・`LAMBDA_` の頭、`DATABASE_URL`・
//// `OUTBOX` ほか)と重なる・入口と `SystemCall` の間で重なる・app の他の宣言が読む env・binding の名(blobs の store、KEK・seals、
//// `<ENTRY>_HOST` ほか、`targets.declared_env_rows`)と重なる(r3)。

import glance
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/gen/glance_util as g
import yumemi/gen/model.{type App}
import yumemi/gen/naming
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}

const framework = "../../yumemi/yumemi/server/"

/// `AppSystem` の HTTP の名(`server/system.mjs` の `appSystemName`)
const app_system = "app"

/// `AppSystem` の HTTP の鍵の名(`server/system.mjs` の `appKeyName`)
pub const app_key = "YUMEMI_APP_SYSTEM_KEY"

/// 鍵の行の注(`targets.json` の env の表)
pub const key_note =
  "a different value per entry; the caller and the callee share only that entry's value"

/// `AppSystem` の鍵の行の注(r3 ── 名は全部の app で同じ `YUMEMI_APP_SYSTEM_KEY` だが、値は揃えない。揃えると、その値を
/// 確かめに持つ app のどれでも他の app の `app/session` を発行できる)
pub const app_key_note =
  "a different value per app (the IdP keeps a key for each calling app)"

/// 入口の鍵の名(`server/system.mjs` の `keyNames`)
pub fn key_name(system: String) -> String {
  case system == app_system {
    True -> app_key
    False -> string.uppercase(system) <> "_SYSTEM_KEY"
  }
}

/// 入口を宣言した app か
pub fn declared(app: App) -> Bool {
  app.server.systems != []
}

/// connector の `SystemCall` の口(入口の名, 口の名, connector の名)。重ねない
pub fn calls(app: App) -> List(#(String, String, String)) {
  app.server.connectors
  |> list.flat_map(fn(connector) {
    list.filter_map(connector.ports, fn(port) {
      case port {
        model.SystemPort(system: system, method: method, ..) ->
          Ok(#(system, method, connector.name))
        _ -> Error(Nil)
      }
    })
  })
  |> list.unique
}

/// runtime の `ctx.call` が引く connector の表の鍵(`system:<入口>/<口>`)
pub fn call_key(system: String, method: String) -> String {
  "system:" <> system <> "/" <> method
}

fn called(app: App) -> List(String) {
  calls(app) |> list.map(fn(call) { call.0 }) |> list.unique
}

/// 入口と `SystemCall` が読む env の (出どころ, 名, "vars" か "secret")。受ける側は入口ごとの鍵と前の鍵、呼ぶ側は呼ぶ先の
/// 入口ごとの `<SYSTEM>_URL` と鍵(重ねない)
pub fn env_rows(app: App) -> List(#(String, String, String)) {
  list.append(
    list.flat_map(app.server.systems, fn(system) {
      let key = key_name(system.name)
      [
        #(
          "systems " <> system.name <> " signing key (32 characters or more)",
          key,
          "secret",
        ),
        #(
          "systems "
            <> system.name
            <> " previous key (optional, accepted only during rotation)",
          key <> "_PREVIOUS",
          "secret",
        ),
      ]
    }),
    list.flat_map(called(app), fn(system) {
      [
        #(
          "connectors SystemCall("
            <> system
            <> ") https URL of the called entry up to its prefix",
          string.uppercase(system) <> "_URL",
          "vars",
        ),
        #(
          "connectors SystemCall("
            <> system
            <> ") signing key (32 characters or more)",
          key_name(system),
          "secret",
        ),
      ]
    }),
  )
}

/// 鍵の行の名(注 `key_note` を添える)
pub fn key_names(app: App) -> List(String) {
  env_rows(app)
  |> list.filter(fn(row) { row.2 == "secret" })
  |> list.map(fn(row) { row.1 })
}

// ── 生成の字 ────────────────────────────────────────────────────────────────

/// 入口の宣言の表(`{<入口>:{<口>:{service,fields}}}`)
fn table(app: App) -> String {
  "const systemTable={"
  <> string.join(
    list.map(app.server.systems, fn(system) {
      system.name
      <> ":{"
      <> string.join(
        list.map(system.methods, fn(method) {
          method.name
          <> ":{service:"
          <> quoted(method.service)
          <> ",fields:["
          <> string.join(list.map(method.fields, quoted), ",")
          <> "]}"
        }),
        ",",
      )
      <> "}"
    }),
    ",",
  )
  <> "};\n"
}

/// 入口の口を組む部品(両方の殻で同じ)。`database`・`observe` は殻が先に持つ
fn methods_text() -> String {
  "import * as systemRegistry from './registry.mjs';\n"
  <> "import * as systemCodec from './codec.mjs';\n"
  <> "import { decode as systemDecode, apiEncode as systemEncode, logicFailureStatus as systemFailureStatus } from './http_runtime.mjs';\n"
  <> "import { invoke as systemInvoke, step as systemStep } from './runtime.mjs';\n"
}

fn methods_value() -> String {
  "const systems=systemMethods({table:systemTable,registry:systemRegistry,invoke:systemInvoke,step:systemStep,c:systemCodec,decode:systemDecode,apiEncode:systemEncode,failureStatus:systemFailureStatus,database,observe});\n"
}

/// 殻の HTTP の口(`systemHttp`)の組み。`with_app` は `AppSystem` の HTTP を足すか(`Lambda` を宣言した app)
fn http_value(app: App, mcp: Bool, with_app: Bool) -> String {
  let deps = case mcp {
    True ->
      "database,observe,issueSession,revokeParty,resolveSession,run,grantSubjects,issueGrant,refreshGrant,revokeGrant,mcpEntries"
    False -> "database,observe,issueSession,revokeParty,resolveSession,run"
  }
  let prefixes =
    list.map(app.entries, fn(entry) { entry.prefix })
    |> list.unique
    |> list.map(quoted)
  "const system=systemHttp({prefixes:["
  <> string.join(prefixes, ",")
  <> "],systems:httpSystems({app:"
  <> case with_app {
    True -> "appMethods({" <> deps <> "})"
    False -> "null"
  }
  <> ",methods:"
  <> case declared(app) {
    True -> "systems"
    False -> "null"
  }
  <> ",names:["
  <> string.join(
    list.map(app.server.systems, fn(system) { quoted(system.name) }),
    ",",
  )
  <> "]}),database,observe,run});\n"
}

fn http_import(app: App, with_app: Bool) -> String {
  "import { systemHttp, httpSystems"
  <> case declared(app) {
    True -> ", systemMethods"
    False -> ""
  }
  <> case with_app {
    True -> ", appMethods"
    False -> ""
  }
  <> " } from '"
  <> framework
  <> "system.mjs';\n"
}

/// Workers の殻の字(`worker.mjs` の import の行に足す名、その後の import、`observe` の後に置く組み、`handlers` に足す欄)。
/// B10 の入口は宣言した app、`AppSystem` の HTTP は `Lambda` を宣言した app(`with_app`)だけ。どちらも無い app は空
pub fn workers_text(
  app: App,
  mcp: Bool,
  with_app: Bool,
) -> #(String, String, String, String) {
  case declared(app) || with_app {
    False -> #("", "", "", "")
    True -> #(
      case declared(app) {
        True -> ", systemEntrypoint"
        False -> ""
      },
      http_import(app, with_app)
        <> case declared(app) {
        True -> methods_text()
        False -> ""
      },
      case declared(app) {
        True -> table(app) <> methods_value()
        False -> ""
      }
        <> http_value(app, mcp, with_app),
      ",system",
    )
  }
}

/// Workers の殻の export(入口ごとの `WorkerEntrypoint`)。入口を宣言しない app は空
pub fn workers_exports(app: App) -> String {
  string.concat(
    list.map(app.server.systems, fn(system) {
      "export const "
      <> naming.pascal(system.name)
      <> "=systemEntrypoint(systems,"
      <> quoted(system.name)
      <> ",["
      <> string.join(
        list.map(system.methods, fn(method) { quoted(method.name) }),
        ",",
      )
      <> "]);\n"
    }),
  )
}

/// Lambda の殻の import と口の組み(`AppSystem` は宣言に依らず、B10 の入口は宣言した app だけ)。`mcp` は MCP の入口を持つ app
pub fn lambda_text(app: App, mcp: Bool) -> #(String, String) {
  let imports =
    http_import(app, True)
    <> case mcp {
      True -> "import { entries as mcpEntries } from './mcp_tools.mjs';\n"
      False -> ""
    }
    <> case declared(app) {
      True -> methods_text()
      False -> ""
    }
  let body =
    case declared(app) {
      True -> table(app) <> methods_value()
      False -> ""
    }
    <> http_value(app, mcp, True)
  #(imports, body)
}

/// runtime の connector の表の行(`'system:<入口>/<口>':systemCall(..)`)と名の表の行、import。`SystemCall` の無い app は空
pub fn runtime_text(app: App) -> #(String, String, String) {
  case calls(app) {
    [] -> #("", "", "")
    all -> #(
      "import { systemCall } from '" <> framework <> "system.mjs';\n",
      string.concat(
        list.map(all, fn(call) {
          " "
          <> quoted(call_key(call.0, call.1))
          <> ":systemCall("
          <> quoted(call.0)
          <> ","
          <> quoted(call.1)
          <> "),\n"
        }),
      ),
      string.concat(
        list.map(all, fn(call) {
          "," <> quoted(call_key(call.0, call.1)) <> ":" <> quoted(call.2)
        }),
      ),
    )
  }
}

/// connector の `.gleam` の口 1 つ(`call` は operations の `call`)
pub fn port_text(name: String, system: String, method: String) -> String {
  "pub fn "
  <> name
  <> "(input: a) -> connector.Read(b) {\n  connector.read(fn(ctx) { call(ctx, \""
  <> call_key(system, method)
  <> "\", input) })\n}"
}

fn quoted(text: String) -> String {
  "'" <> text <> "'"
}

// ── 第 69 条 ────────────────────────────────────────────────────────────────

/// `WorkerEntrypoint` の予約の口の名(RPC の口に使うと、生成の `defineProperty` が上書きするか、RPC の stub が別の意味に取る)
const reserved_methods = [
  "fetch", "connect", "constructor", "then", "dup", "queue", "scheduled", "tail",
  "trace", "email", "test", "alarm", "ctx", "env",
]

/// framework が決め打ちで読む env と binding の名(`lambda.gleam` の `framework_env`、Workers の binding)。`YUMEMI_`・`AWS_`・
/// `LAMBDA_` の頭は名の頭で止める
const reserved_envs = [
  "DATABASE_URL", "DATABASE_READ_TIMEOUT_MS", "DLEAM_SQL_ENDPOINT",
  "SECRET_HMAC", "COOKIE_DOMAIN", "IDEMPOTENCY_HASH_KEY",
  "IDEMPOTENCY_HASH_KEY_PREVIOUS", "IDEMPOTENCY_RETENTION_HOURS",
  "MCP_AUTHORIZATION_SERVER", "ISOLATE_MARKER", "OUTBOX", "RATELIMITS",
  "API_RATE_LIMIT", "ASSETS",
]

const reserved_heads = ["YUMEMI_", "AWS_", "LAMBDA_"]

/// 名から作る env と binding の名(入口は鍵と前の鍵、`SystemCall` は binding・URL・鍵)
fn derived(name: String, call: Bool) -> List(String) {
  let key = key_name(name)
  case call {
    True -> [string.uppercase(name), string.uppercase(name) <> "_URL", key]
    False -> [key, key <> "_PREVIOUS"]
  }
}

/// 入口と `SystemCall` の名から作る env と binding の名と、その持ち主 (名, "systems <名>" か "SystemCall <名>")。第 69 条が
/// 重なりと framework の名を見る。第 91 条(`database.gleam`)も `Postgres(env)` の名との重なりを見る
pub fn owners(app: App) -> List(#(String, String)) {
  let names = list.map(app.server.systems, fn(system) { system.name })
  list.append(
    list.flat_map(
      list.filter(list.unique(names), fn(name) { name != app_system }),
      fn(name) {
        list.map(derived(name, False), fn(env) { #(env, "systems " <> name) })
      },
    ),
    list.flat_map(
      list.filter(called(app), fn(name) { name != app_system }),
      fn(name) {
        list.map(derived(name, True), fn(env) { #(env, "SystemCall " <> name) })
      },
    ),
  )
}

/// framework が決め打ちで読む env と binding の名(`reserved_envs`)か、framework の頭(`YUMEMI_`・`AWS_`・`LAMBDA_`)で始まるか
pub fn framework_name(env: String) -> Bool {
  list.contains(reserved_envs, env)
  || list.any(reserved_heads, fn(head) { string.starts_with(env, head) })
}

/// 第 69 条。宣言の無い app は 1 行も出さない。`declared` は app の他の宣言が読む env・binding の (出どころ, 名, 読み方)
/// (`targets.declared_env_rows`。`targets` がこの module を import するので引数で受ける)
pub fn notes(
  app: App,
  units: List(Unit),
  declared: List(#(String, String, String)),
) -> List(Note) {
  let systems = app.server.systems
  let reserved =
    list.append(
      ["AppSystem", "YumemiLive"],
      list.map(app.server.gear_objects, fn(object) { object.class }),
    )
  let names = list.map(systems, fn(system) { system.name })
  let owners = owners(app)
  list.flatten([
    list.flat_map(systems, fn(system) {
      let where = "systems " <> system.name
      let method_names = list.map(system.methods, fn(method) { method.name })
      list.flatten([
        case lower_name(system.name) {
          True -> []
          False -> [where <> ": the name is not [a-z][a-z0-9_]*"]
        },
        case system.name == app_system {
          True -> [
            where
            <> ": the name app is the HTTP name of AppSystem (<prefix>/_yumemi/system/app/…) — rename it",
          ]
          False -> []
        },
        case
          list.contains(reserved, naming.pascal(system.name))
          || list.any(systems, fn(other) {
            other.name != system.name
            && naming.pascal(other.name) == naming.pascal(system.name)
          })
        {
          True -> [
            where
            <> ": the class name "
            <> naming.pascal(system.name)
            <> " overlaps another export of the shell — rename it",
          ]
          False -> []
        },
        case system.methods {
          [] -> [where <> " has no methods"]
          _ -> []
        },
        list.map(repeated(method_names), fn(name) {
          where <> ": method " <> name <> " appears more than once"
        }),
        list.filter(method_names, fn(name) {
          list.contains(reserved_methods, name)
        })
          |> list.unique
          |> list.map(fn(name) {
            where
            <> ": method name "
            <> name
            <> " is a reserved name of WorkerEntrypoint — rename it"
          }),
        list.flat_map(system.methods, fn(method) {
          method_notes(app, units, where <> " method " <> method.name, method)
        }),
      ])
    }),
    list.map(repeated(names), fn(name) {
      "systems entry " <> name <> " appears more than once"
    }),
    list.flat_map(calls(app), fn(call) {
      let where =
        "connectors "
        <> call.2
        <> " SystemCall("
        <> call.0
        <> ", "
        <> call.1
        <> ")"
      list.flatten([
        case lower_name(call.0) && lower_name(call.1) {
          True -> []
          False -> [where <> ": system or method is not [a-z][a-z0-9_]*"]
        },
        case call.0 == app_system {
          True -> [
            where
            <> ": system app is AppSystem (the session issuing endpoint of another app) — only read entries can be called",
          ]
          False -> []
        },
        // 呼ばれる側はこの名の口を宣言できない(r3)
        case list.contains(reserved_methods, call.1) {
          True -> [
            where
            <> ": method "
            <> call.1
            <> " is a reserved name of WorkerEntrypoint (the callee cannot declare it) — rename it",
          ]
          False -> []
        },
      ])
    }),
    list.filter_map(owners, fn(owner) {
      case framework_name(owner.0) {
        True ->
          Ok(
            owner.1
            <> ": the name makes "
            <> owner.0
            <> ", which overlaps a framework env or binding name — rename it",
          )
        False -> Error(Nil)
      }
    })
      |> list.unique,
    // app の他の宣言が読む名との重なり(r3 ── 例:R2 の binding `FILES` と `SystemCall(files, …)` は binding の RPC に取られる)
    list.flat_map(owners, fn(owner) {
      list.filter_map(declared, fn(row) {
        case row.1 == owner.0 {
          True ->
            Ok(
              owner.1
              <> ": the name makes "
              <> owner.0
              <> ", which overlaps the env or binding name of "
              <> row.0
              <> " — rename one of them",
            )
          False -> Error(Nil)
        }
      })
    })
      |> list.unique,
    list.map(owners, fn(owner) { owner.0 })
      |> repeated
      |> list.map(fn(env) {
        "env or binding name "
        <> env
        <> " is made by both "
        <> string.join(
          list.filter(owners, fn(owner) { owner.0 == env })
            |> list.map(fn(owner) { owner.1 })
            |> list.unique,
          " and ",
        )
        <> " — rename one of them"
      }),
  ])
  |> list.map(fn(text) {
    let text = case string.split_once(text, " — ") {
      Ok(#(why, fix)) -> why <> " (article 69) — " <> fix
      Error(_) -> text <> " (article 69)"
    }
    Note(class: stop.Conflict, text: "server.gleam: " <> text)
  })
}

fn method_notes(
  app: App,
  units: List(Unit),
  where: String,
  method: model.SystemMethod,
) -> List(String) {
  let name = case lower_name(method.name) {
    True -> []
    False -> [where <> ": the name is not [a-z][a-z0-9_]*"]
  }
  let fields = case method.fields {
    [] -> [where <> " returns no fields"]
    _ ->
      list.map(repeated(method.fields), fn(field) {
        where <> ": returned field " <> field <> " appears more than once"
      })
  }
  let service = case
    list.find(app.services, fn(service) { service.module == method.service })
  {
    Error(_) -> [where <> ": Service " <> method.service <> " does not exist"]
    Ok(service) ->
      list.flatten([
        case service.effect {
          model.ReadEffect -> []
          model.WriteEffect -> [
            where <> ": Service " <> method.service <> " is not a read Service",
          ]
        },
        // 主体は入口そのもの:runtime は actor の表の `system`(`SystemActor`)で呼ぶので、allow は System の句だけ
        case service.subjects == [model.SubjectSystem] {
          True -> []
          False -> [
            where
            <> ": the allow of Service "
            <> method.service
            <> " is not only System clauses (the subject is the entry itself) — move a read the entry exposes into a Service allowed to System only",
          ]
        },
        case out_fields(units, method.service) {
          None -> [
            where
            <> ": the Out of Service "
            <> method.service
            <> " is not a one-constructor record with fields (the returned fields cannot be looked up)",
          ]
          Some(labels) ->
            list.filter(method.fields, fn(field) {
              !list.contains(labels, field)
            })
            |> list.map(fn(field) {
              where
              <> ": returned field "
              <> field
              <> " is not in the Out of Service "
              <> method.service
            })
        },
      ])
  }
  list.flatten([name, fields, service])
}

/// Service の `Out` が欄を持つ 1 構成子の record なら欄の名
fn out_fields(
  units: List(Unit),
  service: String,
) -> option.Option(List(String)) {
  case list.find(units, fn(unit) { unit.path == "service/" <> service }) {
    Error(_) -> None
    Ok(unit) ->
      case g.find_custom_type(unit.module, "Out") {
        Some(glance.CustomType(
          variants: [glance.Variant(fields: fields, ..)],
          ..,
        ))
          if fields != []
        -> {
          let labels =
            list.filter_map(fields, fn(field) {
              option.to_result(g.variant_field_label(field), Nil)
            })
          case list.length(labels) == list.length(fields) {
            True -> Some(labels)
            False -> None
          }
        }
        _ -> None
      }
  }
}

fn repeated(items: List(String)) -> List(String) {
  items
  |> list.filter(fn(item) {
    list.length(list.filter(items, fn(other) { other == item })) > 1
  })
  |> list.unique
}

fn lower_name(text: String) -> Bool {
  case string.to_graphemes(text) {
    [] -> False
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz", first)
      && list.all(rest, fn(char) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", char)
      })
  }
}
