//// アプリの間の読みの入口(B10、`server.systems`)と呼ぶ側の口(`SystemCall`)の生成(0.16.0、yumemi-016-c9)。字だけを返し、
//// 置き場は `back`(Workers の殻 `shell.mjs`・Lambda の殻 `shell.lambda.mjs`・connector の `.gleam`)と `runtime`
//// (connector の表)が持つ。runtime の中身は framework の `server/system.mjs`。設計の正典は tech
//// `_drafts/yumemi-lambda/design.v0.md` の「B10」「契約の働き 7」。
////
//// | 宣言 | Workers | Lambda |
//// |---|---|---|
//// | `systems` の入口 1 つ | `export const <Pascal>=systemEntrypoint(..)`(`WorkerEntrypoint`、口は `<口>(input)`) | `POST <prefix>/_yumemi/system/<名>/<口>`(署名付き) |
//// | `AppSystem`(宣言に依らない) | 今の `export const AppSystem`(変えない) | `POST <prefix>/_yumemi/system/app/<口>`(署名付き) |
//// | connector の `SystemCall` | service binding `<SYSTEM>` の RPC | env `<SYSTEM>_URL` へ署名付きの POST |
////
//// 宣言しない app(`systems` も `SystemCall` も無い)の生成物は 1 字も変わらない(Lambda の殻の `AppSystem` の口は、`Lambda` を
//// 宣言した app にだけ足す)。
////
//// 第 68 条 アプリの間の読みの入口(exit 4):入口の名・口の名が `[a-z][a-z0-9_]*` でない、入口の名が `app`(`AppSystem` の
//// HTTP の名)、同じ入口の名・同じ入口の中の同じ口の名が 2 つ以上、入口の class の名(名の PascalCase)が `AppSystem`・
//// `YumemiLive`・`durable_objects` の class と重なる、口の無い入口、口の Service が無い・読みの Service でない・allow が
//// `System` の句だけでない、返す欄が無い・重なる・Service の `Out` の欄に無い(`Out` が欄を持つ 1 構成子の record でない)。
//// `SystemCall` の `system`・`method` が `[a-z][a-z0-9_]*` でない。条の番号は 0.16.0 の便の merge の順で振り直す。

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

/// 呼ぶ側の入口ごとの env の名 `<SYSTEM>_URL`(重ねない)
pub fn url_envs(app: App) -> List(#(String, String)) {
  calls(app)
  |> list.map(fn(call) { #(call.0, string.uppercase(call.0) <> "_URL") })
  |> list.unique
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

/// Workers の殻の import(`worker.mjs` の import の行に足す名と、その後の行)。入口を宣言しない app は空
pub fn workers_imports(app: App) -> #(String, String) {
  case declared(app) {
    False -> #("", "")
    True -> #(
      ", systemEntrypoint",
      "import { systemMethods } from '"
        <> framework
        <> "system.mjs';\n"
        <> methods_text(),
    )
  }
}

/// Workers の殻の export(入口ごとの `WorkerEntrypoint`)。入口を宣言しない app は空
pub fn workers_exports(app: App) -> String {
  case declared(app) {
    False -> ""
    True ->
      table(app)
      <> methods_value()
      <> string.concat(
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
}

/// Lambda の殻の import と口の組み(`AppSystem` は宣言に依らず、B10 の入口は宣言した app だけ)。`mcp` は MCP の入口を持つ app
pub fn lambda_text(app: App, mcp: Bool) -> #(String, String) {
  let deps = case mcp {
    True ->
      "database,observe,issueSession,revokeParty,resolveSession,run,grantSubjects,issueGrant,refreshGrant,revokeGrant,mcpEntries"
    False -> "database,observe,issueSession,revokeParty,resolveSession,run"
  }
  let imports =
    "import { systemHttp, systemMethods, appMethods, lambdaSystems } from '"
    <> framework
    <> "system.mjs';\n"
    <> case mcp {
      True -> "import { entries as mcpEntries } from './mcp_tools.mjs';\n"
      False -> ""
    }
    <> case declared(app) {
      True -> methods_text()
      False -> ""
    }
  let prefixes =
    list.map(app.entries, fn(entry) { entry.prefix })
    |> list.unique
    |> list.map(quoted)
  let body =
    case declared(app) {
      True -> table(app) <> methods_value()
      False -> ""
    }
    <> "const system=systemHttp({prefixes:["
    <> string.join(prefixes, ",")
    <> "],systems:lambdaSystems({app:appMethods({"
    <> deps
    <> "}),methods:"
    <> case declared(app) {
      True -> "systems"
      False -> "null"
    }
    <> ",names:["
    <> string.join(
      list.map(app.server.systems, fn(system) { quoted(system.name) }),
      ",",
    )
    <> "]})});\n"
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

// ── 第 68 条 ────────────────────────────────────────────────────────────────

/// 第 68 条。宣言の無い app は 1 行も出さない
pub fn notes(app: App, units: List(Unit)) -> List(Note) {
  let systems = app.server.systems
  let reserved =
    list.append(
      ["AppSystem", "YumemiLive"],
      list.map(app.server.durable_objects, fn(object) { object.class }),
    )
  let names = list.map(systems, fn(system) { system.name })
  list.flatten([
    list.flat_map(systems, fn(system) {
      let where = "systems の " <> system.name
      let method_names = list.map(system.methods, fn(method) { method.name })
      list.flatten([
        case lower_name(system.name) {
          True -> []
          False -> [where <> " の名が [a-z][a-z0-9_]* でない"]
        },
        case system.name == app_system {
          True -> [
            where
            <> " の名 app は AppSystem の HTTP の名(<prefix>/_yumemi/system/app/…)── 別の名に書き直す",
          ]
          False -> []
        },
        case list.contains(reserved, naming.pascal(system.name)) {
          True -> [
            where
            <> " の class の名 "
            <> naming.pascal(system.name)
            <> " が shell の他の export と重なる ── 別の名に書き直す",
          ]
          False -> []
        },
        case system.methods {
          [] -> [where <> " に口が無い"]
          _ -> []
        },
        list.map(repeated(method_names), fn(name) {
          where <> " の口 " <> name <> " が 2 つ以上ある"
        }),
        list.flat_map(system.methods, fn(method) {
          method_notes(app, units, where <> " の口 " <> method.name, method)
        }),
      ])
    }),
    list.map(repeated(names), fn(name) {
      "systems の入口 " <> name <> " が 2 つ以上ある"
    }),
    list.flat_map(calls(app), fn(call) {
      let where =
        "connectors の "
        <> call.2
        <> " の SystemCall("
        <> call.0
        <> ", "
        <> call.1
        <> ")"
      case lower_name(call.0) && lower_name(call.1) {
        True -> []
        False -> [where <> " の system・method が [a-z][a-z0-9_]* でない"]
      }
    }),
  ])
  |> list.map(fn(text) {
    Note(
      class: stop.Conflict,
      text: "server.gleam: [第 68 条 アプリの間の読みの入口] " <> text,
    )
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
    False -> [where <> " の名が [a-z][a-z0-9_]* でない"]
  }
  let fields = case method.fields {
    [] -> [where <> " に返す欄が無い"]
    _ ->
      list.map(repeated(method.fields), fn(field) {
        where <> " の返す欄 " <> field <> " が 2 つ以上ある"
      })
  }
  let service = case
    list.find(app.services, fn(service) { service.module == method.service })
  {
    Error(_) -> [where <> " の Service " <> method.service <> " が無い"]
    Ok(service) ->
      list.flatten([
        case service.effect {
          model.ReadEffect -> []
          model.WriteEffect -> [
            where <> " の Service " <> method.service <> " が読みの Service でない",
          ]
        },
        // 主体は入口そのもの:runtime は actor の表の `system`(`SystemActor`)で呼ぶので、allow は System の句だけ
        case service.subjects == [model.SubjectSystem] {
          True -> []
          False -> [
            where
            <> " の Service "
            <> method.service
            <> " の allow が System の句だけでない(主体は入口そのもの ── 入口に出す読みは System だけの Service に分ける)",
          ]
        },
        case out_fields(units, method.service) {
          None -> [
            where
            <> " の Service "
            <> method.service
            <> " の Out が欄を持つ 1 構成子の record でない(返す欄を引けない)",
          ]
          Some(labels) ->
            list.filter(method.fields, fn(field) {
              !list.contains(labels, field)
            })
            |> list.map(fn(field) {
              where
              <> " の返す欄 "
              <> field
              <> " が Service "
              <> method.service
              <> " の Out に無い"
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
