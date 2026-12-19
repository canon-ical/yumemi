//// `src/gen/http_runtime.mjs`(WGy r3)── HTTP の入口の表。検査 1〜10 の機関は yumemi の
//// `yumemi/server/http.mjs`(`http(spec)`)で、ここは宣言から導いた表だけを書く。
////
//// - hosts:入口(`src/entry.gleam`)の名 -> env の `<NAME>_HOST`
//// - args:Service の `Args` の欄の型から decode の語彙(値型・整数・日付・blob・cursor・色・列挙・Option・List)。
////   型から導けない欄は ★ hook `arg_<service>_<key>` / `arg_<key>`(宣言した名がそのまま勝つ)
//// - phaseGates:root を持たず、句が全部 `As<Entity>` で相を絞る Service(主体の相で門を閉じる)
//// - accepted:Accepted の応答の欄(root の Entity の名)
//// - ports:attached の口のうち、機関を framework が持つ役(`attached_roles` の `Declare` /
////   `ReadSession` / `SwitchSubject`)でないものは ★ hook `attached_<name>`
//// - roles / browserCookie:`attached_roles` と `browser` の宣言をそのまま(framework は app の口の名も
////   cookie の名も申告の種類の名も知らない ── WGy r4、0.12)。種類を持つ役は `declare:<kind>` / `needs_declared:<kind>`
//// - pageviews:面の門の数える口(0.12)。入口の名 -> `{only, fields, sink}`。`ToService` の sink は Service が
////   印を root に運ぶか(`Carried(.., "browser", ..)`)を `browser` に持つ ── 運ばない Service では印の cookie を焼かない
//// - emptyIsNone / idempotencyOff / origins:`intake` の宣言(0.16.0 B15)。宣言の無い app には書かない
//// - failures:`failures` の宣言(0.16.0 B13)。符号 -> status、Service -> 符号 -> status、制約名 -> 符号。宣言の無い app には書かない
//// - challenge:`challenge` の宣言(0.16.0 B8)。欄の名・秘密の名・業者を選ぶ env の名。宣言の無い app には書かない
//// - quotas:`quotas` の宣言(0.16.0 B6)。名・対象の Service・party と browser の上限・時刻帯。宣言の無い app には書かない
//// - hooks:業務の行(`args_before` / `api_encode` / `failure_status` / `failure` / `respond` / `route_skip` /
////   `origin` / `early` / `judge` / `raw_body` / `attached_args` / `external_id` / `db_error` / `write_gate`)

import glance
import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/gen/emit/blobs
import yumemi/gen/emit/root
import yumemi/gen/gear
import yumemi/gen/glance_util as g
import yumemi/gen/model.{type App, type Service}
import yumemi/gen/naming
import yumemi/gen/reader
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop

const framework = "../../yumemi/yumemi/server/"

/// 機関を framework の JS が持ち、★ hook `attached_<name>` の要らない役(`attached_roles` の宣言)。
const framework_roles = ["declare", "read_session", "switch_subject"]

const business_hooks = [
  "args_before", "api_encode", "failure_status", "failure", "respond",
  "route_skip", "origin", "origin_always", "early", "judge", "raw_body",
  "attached_args", "external_id", "db_error", "write_gate", "api_key_pattern",
]

pub fn text(
  app: App,
  units: List(Unit),
  header: String,
) -> #(String, List(stop.Note)) {
  let hook_names = list.map(app.server.hooks, fn(hook) { hook.name })
  let mcp_enabled = list.any(app.entries, model.entry_mcp)
  let rows =
    app.services
    |> list.map(fn(service) {
      #(
        service,
        list.map(service.args, fn(arg) {
          #(arg, arg_type(app, units, hook_names, service, arg))
        }),
      )
    })
  let missing =
    list.flat_map(rows, fn(row) {
      list.filter_map(row.1, fn(pair) {
        case pair.1 {
          Error(detail) ->
            Ok(
              "http: "
              <> row.0.module
              <> "."
              <> { pair.0 }.name
              <> ": cannot derive a decoder from its type ("
              <> detail
              <> ") — declare hook arg_"
              <> row.0.module
              <> "_"
              <> { pair.0 }.name
              <> " or arg_"
              <> { pair.0 }.name,
            )
          Ok(_) -> Error(Nil)
        }
      })
    })
  let empty_none =
    list.filter_map(app.server.intake, fn(row) {
      case row {
        model.EmptyIsNone(service: name) -> Ok(name)
        _ -> Error(Nil)
      }
    })
    |> list.unique
  let empty_missing =
    list.filter(empty_none, fn(name) {
      !list.any(app.services, fn(service) { service.module == name })
    })
    |> list.map(fn(name) {
      "http: intake EmptyIsNone(service: \"" <> name <> "\"): no such Service"
    })
  // 冪等の記録を外す Service(0.16.0 B15b、`intake` の `Idempotent(enabled: False)`)。`enabled: True` は既定と同じで表に出ない
  let idempotent =
    list.filter_map(app.server.intake, fn(row) {
      case row {
        model.Idempotent(service: name, enabled: enabled) ->
          Ok(#(name, enabled))
        _ -> Error(Nil)
      }
    })
  let idempotency_off =
    idempotent
    |> list.filter(fn(row) { !row.1 })
    |> list.map(fn(row) { row.0 })
    |> list.unique
  let idempotent_notes =
    idempotent
    |> list.map(fn(row) { row.0 })
    |> list.unique
    |> list.filter_map(fn(name) {
      let declared = "http: intake Idempotent(service: \"" <> name <> "\")"
      case list.find(app.services, fn(service) { service.module == name }) {
        Error(_) -> Ok(declared <> ": no such Service")
        Ok(service) ->
          case
            service.effect,
            list.contains(idempotent, #(name, True))
            && list.contains(idempotent, #(name, False))
          {
            _, True ->
              Ok(
                declared
                <> " appears with both enabled: True and enabled: False",
              )
            model.ReadEffect, _ ->
              Ok(
                declared
                <> ": the Service is a read (idempotency records are for write Services only)",
              )
            _, _ -> Error(Nil)
          }
      }
    })
  // 入口ごとの origin(0.16.0 B15b、`intake` の `Origins`)。入口の名 -> env の名
  let origins =
    list.filter_map(app.server.intake, fn(row) {
      case row {
        model.Origins(entry: entry, env: env) -> Ok(#(entry, env))
        _ -> Error(Nil)
      }
    })
  let origin_notes =
    origins
    |> list.map(fn(row) { row.0 })
    |> list.unique
    |> list.filter_map(fn(name) {
      let declared = "http: intake Origins(entry: \"" <> name <> "\")"
      case list.find(app.entries, fn(entry) { entry.name == name }) {
        Error(_) -> Ok(declared <> ": no such entry")
        Ok(entry) ->
          case
            entry.credential,
            list.length(list.filter(origins, fn(row) { row.0 == name }))
          {
            _, count if count > 1 -> Ok(declared <> " appears more than once")
            model.ApiKeyCredential, _ ->
              Ok(
                declared
                <> ": the entry uses an API key and does not look at Origin",
              )
            _, _ -> Error(Nil)
          }
      }
    })
  // 失敗の符号と status・制約名と符号(0.16.0 B13、`failures`)の止め(第 65 条)と、数える口の Service の route(第 66 条)
  let failure_notes = failure_notes(app)
  let counted_route_notes = counted_route_notes(app)
  let attached_names =
    list.map(app.attached, fn(route) { naming.snake(route.name) })
  let framework_attached =
    app.server.attached_roles
    |> list.filter(fn(row) { list.contains(framework_roles, row.role) })
    |> list.map(fn(row) { row.attached })
  let port_missing =
    attached_names
    |> list.filter(fn(name) {
      !list.contains(framework_attached, name)
      && !list.contains(hook_names, "attached_" <> name)
    })
    |> list.map(fn(name) {
      "http: hooks has no hook attached_" <> name <> " for attached " <> name
    })
  let notes =
    list.map(
      list.flatten([
        missing,
        port_missing,
        empty_missing,
        idempotent_notes,
        origin_notes,
        failure_notes,
        counted_route_notes,
      ]),
      fn(text) { stop.Note(class: stop.Conflict, text: text) },
    )
  let enum_modules =
    rows
    |> list.flat_map(fn(row) {
      list.filter_map(row.1, fn(pair) {
        case pair.1 {
          Ok(#(_, modules)) -> Ok(modules)
          Error(_) -> Error(Nil)
        }
      })
    })
    |> list.flatten
    |> list.unique
    |> list.sort(string.compare)
  let used_hooks =
    hook_names
    |> list.filter(fn(name) {
      list.contains(business_hooks, name)
      || string.starts_with(name, "arg_")
      || string.starts_with(name, "attached_")
      || string.starts_with(name, "service_")
    })
  let hook_imports =
    app.server.hooks
    |> list.filter(fn(hook) { list.contains(used_hooks, hook.name) })
    |> list.map(fn(hook) {
      "import { "
      <> camel(hook.name)
      <> " as h_"
      <> camel(hook.name)
      <> " } from '../"
      <> gear.import_path(hook.module)
      <> ".mjs';\n"
    })
    |> string.concat
  let imports =
    string.concat([
      "import { Ok, Error } from '../gleam.mjs';\n",
      "import { registry, live } from './registry.mjs';\n",
      "import { attached } from './attached.mjs';\n",
      "import * as c from './codec.mjs';\n",
      "import * as runtime from './runtime.mjs';\n",
      "import { http } from '" <> framework <> "http.mjs';\n",
      case mcp_enabled {
        True -> "import { tools as mcpTools } from './mcp_tools.mjs';\n"
        False -> ""
      },
      list.map(enum_modules, fn(path) {
        "import * as "
        <> module_alias(path)
        <> " from '../"
        <> path
        <> ".mjs';\n"
      })
        |> string.concat,
      hook_imports,
    ])
  let hosts =
    app.entries
    |> list.map(fn(entry) {
      entry.name <> ":" <> quoted(string.uppercase(entry.name) <> "_HOST")
    })
  let args =
    rows
    |> list.map(fn(row) {
      " "
      <> row.0.module
      <> ":["
      <> string.join(
        list.filter_map(row.1, fn(pair) {
          case pair.1 {
            Ok(#(text, _)) ->
              Ok("[" <> quoted({ pair.0 }.name) <> "," <> text <> "]")
            Error(_) ->
              Ok(
                "["
                <> quoted({ pair.0 }.name)
                <> ",['hook',"
                <> quoted("arg_" <> row.0.module <> "_" <> { pair.0 }.name)
                <> "]]",
              )
          }
        }),
        ",",
      )
      <> "],\n"
    })
  let modules =
    list.map(enum_modules, fn(path) {
      quoted(path) <> ":" <> module_alias(path)
    })
  let gates =
    app.services
    |> list.filter_map(fn(service) { phase_gate(app, service) })
  let accepted =
    app.services
    |> list.filter_map(fn(service) {
      case root.root_for(app, service) {
        Some(entity) -> Ok(service.module <> ":" <> quoted(entity.module))
        None -> Error(Nil)
      }
    })
  let ports =
    attached_names
    |> list.filter(fn(name) { !list.contains(framework_attached, name) })
    |> list.filter(fn(name) { list.contains(hook_names, "attached_" <> name) })
    |> list.map(fn(name) { name <> ":h_" <> camel("attached_" <> name) })
  // DO の器に在る Entity の Service のように、invoke でなく ★ の口で応える Service(`service_<name>`)
  let ports =
    list.append(
      ports,
      app.services
        |> list.filter(fn(service) {
          list.contains(hook_names, "service_" <> service.module)
        })
        |> list.map(fn(service) {
          service.module <> ":h_" <> camel("service_" <> service.module)
        }),
    )
  let hooks =
    used_hooks
    |> list.filter(fn(name) {
      !string.starts_with(name, "attached_")
      && !string.starts_with(name, "service_")
      && name != "api_key_pattern"
    })
    |> list.map(fn(name) { name <> ":h_" <> camel(name) })
  let subjects =
    app.entities
    |> list.filter(fn(entity) { entity.subject })
    |> list.map(fn(entity) { quoted(entity.module) })
  let roles =
    app.server.attached_roles
    |> list.map(fn(row) { row.attached })
    |> list.unique
    |> list.map(fn(name) {
      name
      <> ":["
      <> string.join(
        app.server.attached_roles
          |> list.filter(fn(row) { row.attached == name })
          |> list.map(fn(row) {
            case row.kind {
              "" -> quoted(row.role)
              kind -> quoted(row.role <> ":" <> kind)
            }
          }),
        ",",
      )
      <> "]"
    })
  let browser_cookie = case app.server.browser {
    None -> "null"
    Some(declared) ->
      "{cookie:"
      <> quoted(declared.cookie)
      <> ",binding:"
      <> quoted(declared.key_binding)
      <> ",maxAgeDays:"
      <> int.to_string(declared.max_age_days)
      <> ",declarations:["
      <> string.join(
        list.map(declared.declarations, fn(d) {
          "{kind:"
          <> quoted(d.kind)
          <> ",claim:"
          <> quoted(d.claim)
          <> ",maxAgeDays:"
          <> int.to_string(d.max_age_days)
          // `ConsentDeclaration` の同意の名(0.16.0 B9)。`Declaration` には書かない
          <> case d.consent {
            Some(consent) -> ",consent:" <> quoted(consent)
            None -> ""
          }
          <> "}"
        }),
        ",",
      )
      <> "]}"
  }
  let pageviews =
    list.map(app.server.counted, fn(counted) { pageview_js(app, counted) })
  let body =
    string.concat([
      "const hosts={",
      string.join(hosts, ","),
      "};\n",
      "const args={\n",
      string.concat(args),
      "};\n",
      "const modules={",
      string.join(modules, ","),
      "};\n",
      "const phaseGates={",
      string.join(gates, ","),
      "};\n",
      "const accepted={",
      string.join(accepted, ","),
      "};\n",
      "const ports={",
      string.join(ports, ","),
      "};\n",
      "const hooks={",
      string.join(hooks, ","),
      "};\n",
      "const subjects=[",
      string.join(subjects, ","),
      "];\n",
      "const roles={",
      string.join(roles, ","),
      "};\n",
      "const browserCookie=",
      browser_cookie,
      ";\n",
      "const pageviews={",
      string.join(pageviews, ","),
      "};\n",
      "const subjectFree=[",
      string.join(list.map(app.server.subject_free, quoted), ","),
      "];\n",
      case empty_none {
        [] -> ""
        names ->
          "const emptyIsNone=["
          <> string.join(list.map(names, quoted), ",")
          <> "];\n"
      },
      case idempotency_off {
        [] -> ""
        names ->
          "const idempotencyOff=["
          <> string.join(list.map(names, quoted), ",")
          <> "];\n"
      },
      case origins {
        [] -> ""
        rows ->
          "const origins={"
          <> string.join(
            list.map(rows, fn(row) { row.0 <> ":" <> quoted(row.1) }),
            ",",
          )
          <> "};\n"
      },
      case app.server.failures {
        [] -> ""
        rows -> "const failures=" <> failures_js(rows) <> ";\n"
      },
      case app.server.challenge {
        None -> ""
        Some(challenge) ->
          "const challenge={field:"
          <> quoted(challenge.field)
          <> ",secret:"
          <> quoted(challenge.secret)
          <> ",provider:"
          <> quoted(challenge.provider)
          <> "};\n"
      },
      case app.server.quotas {
        [] -> ""
        rows -> "const quotas=" <> quotas_js(rows) <> ";\n"
      },
      blobs.spec_js(app, units),
      "const keyPattern=",
      case list.contains(hook_names, "api_key_pattern") {
        True -> "h_apiKeyPattern"
        False -> "'[0-9a-f]{64}'"
      },
      ";\n",
      "export const {sessionCookie,cookies,signBrowser,verifyBrowser,host,route,origin,browser,admit,resolve,subject,decode,judge,execute,apiEncode,logicFailureStatus}=http({Ok,Error,registry,live,attached,c,runtime,hosts,args,modules,phaseGates,accepted,ports,hooks,subjects,roles,browserCookie,pageviews,subjectFree,apiKeyPattern:keyPattern",
      // MCP の口(0.15.0)── tool の定義。MCP の入口が無い app の生成物は変えない
      case mcp_enabled {
        True -> ",mcpTools"
        False -> ""
      },
      // 空の字を None と読む Service(0.16.0 B15a)。`intake` の宣言が無い app の生成物は変えない
      case empty_none {
        [] -> ""
        _ -> ",emptyIsNone"
      },
      // 冪等の記録を外す Service と入口ごとの origin(0.16.0 B15b)。宣言が無い app の生成物は変えない
      case idempotency_off {
        [] -> ""
        _ -> ",idempotencyOff"
      },
      case origins {
        [] -> ""
        _ -> ",origins"
      },
      // 失敗の符号と status・制約名と符号(0.16.0 B13)。宣言が無い app の生成物は変えない
      case app.server.failures {
        [] -> ""
        _ -> ",failures"
      },
      // 人の確かめの業者(0.16.0 B8)。宣言が無い app の生成物は変えない
      case app.server.challenge {
        None -> ""
        Some(_) -> ",challenge"
      },
      // 回数の天井(0.16.0 B6)。宣言が無い app の生成物は変えない
      case app.server.quotas {
        [] -> ""
        _ -> ",quotas"
      },
      // 媒体の置き場と認可(0.16.0 B11a)。宣言が無い app の生成物は変えない
      case blobs.declared(app) {
        True -> ",blobs"
        False -> ""
      },
      // 認証宣言(spec-02)。auth == None の app の生成物は 1 バイトも変えない
      case app.server.auth {
        None -> ""
        Some(auth) ->
          ",sessionDays:"
          <> int.to_string(auth.session_days)
          <> ",cookieDomainEnv:"
          <> case auth.cookie {
            model.CookieDomain(env: env) -> quoted(env)
            model.HostOnly -> "null"
          }
          <> ",authHostEnv:"
          <> quoted(case auth.host {
            model.OwnHost(env: env) -> env
            model.SharedHost(entry: entry) -> string.uppercase(entry) <> "_HOST"
          })
      },
      "});\n",
    ])
  #(header <> imports <> body, notes)
}

/// `quotas` の表(0.16.0 B6)。並びは宣言の順(`http.mjs` の `quota` が順に数え、超えた天井で止める)。名・Service・上限・
/// 時刻帯の形は第 71 条が見てある
fn quotas_js(rows: List(model.Quota)) -> String {
  "["
  <> string.join(
    list.map(rows, fn(row) {
      "{name:"
      <> quoted(row.name)
      <> ",services:["
      <> string.join(list.map(row.services, quoted), ",")
      <> "],party:"
      <> int.to_string(row.party)
      <> ",browser:"
      <> int.to_string(row.browser)
      <> ",zone:"
      <> quoted(row.zone)
      <> "}"
    }),
    ",",
  )
  <> "]"
}

/// `failures` の表(0.16.0 B13)。`status` は符号 -> status、`services` は Service -> 符号 -> status(`ServiceStatus`、
/// `status` より先に効く)、`constraints` は DB の制約名 -> 符号。並びは宣言の順。名と符号の形は第 65 条が見てある
fn failures_js(rows: List(model.Failure)) -> String {
  let status =
    list.filter_map(rows, fn(row) {
      case row {
        model.StatusFailure(code: code, status: status) ->
          Ok(quoted(code) <> ":" <> int.to_string(status))
        _ -> Error(Nil)
      }
    })
  let pairs =
    list.filter_map(rows, fn(row) {
      case row {
        model.ServiceStatusFailure(service: service, code: code, status: status) ->
          Ok(#(service, quoted(code) <> ":" <> int.to_string(status)))
        _ -> Error(Nil)
      }
    })
  let services =
    pairs
    |> list.map(fn(pair) { pair.0 })
    |> list.unique
    |> list.map(fn(service) {
      quoted(service)
      <> ":{"
      <> string.join(
        list.filter_map(pairs, fn(pair) {
          case pair.0 == service {
            True -> Ok(pair.1)
            False -> Error(Nil)
          }
        }),
        ",",
      )
      <> "}"
    })
  let constraints =
    list.filter_map(rows, fn(row) {
      case row {
        model.ConstraintFailure(name: name, code: code) ->
          Ok(quoted(name) <> ":" <> quoted(code))
        _ -> Error(Nil)
      }
    })
  "{status:{"
  <> string.join(status, ",")
  <> "},services:{"
  <> string.join(services, ",")
  <> "},constraints:{"
  <> string.join(constraints, ",")
  <> "}}"
}

/// 第 65 条 失敗の符号と status の宣言(exit 4):status が 400〜599 の外、`ServiceStatus` の Service が無い、同じ符号の
/// `Status` が 2 つ・同じ (Service, 符号) の `ServiceStatus` が 2 つ・同じ名の `Constraint` が 2 つ、符号が業務の失敗の綴り
/// (`[a-z][a-z0-9_]*`、runtime が業務の失敗と読む形)でない、制約名が SQL の素の識別子でない・63 byte を超える。
fn failure_notes(app: App) -> List(String) {
  let rows = app.server.failures
  let services = list.map(app.services, fn(service) { service.module })
  let twice = fn(keys: List(a)) {
    list.filter(keys, fn(key) {
      list.length(list.filter(keys, fn(other) { other == key })) > 1
    })
    |> list.unique
  }
  let status_codes =
    list.filter_map(rows, fn(row) {
      case row {
        model.StatusFailure(code: code, ..) -> Ok(code)
        _ -> Error(Nil)
      }
    })
  let service_codes =
    list.filter_map(rows, fn(row) {
      case row {
        model.ServiceStatusFailure(service: service, code: code, ..) ->
          Ok(#(service, code))
        _ -> Error(Nil)
      }
    })
  let constraint_names =
    list.filter_map(rows, fn(row) {
      case row {
        model.ConstraintFailure(name: name, ..) -> Ok(name)
        _ -> Error(Nil)
      }
    })
  let each =
    list.flat_map(rows, fn(row) {
      let #(declared, code, status) = case row {
        model.StatusFailure(code: code, status: status) -> #(
          "Status(code: \"" <> code <> "\")",
          code,
          Some(status),
        )
        model.ServiceStatusFailure(service: service, code: code, status: status) -> #(
          "ServiceStatus(service: \""
            <> service
            <> "\", code: \""
            <> code
            <> "\")",
          code,
          Some(status),
        )
        model.ConstraintFailure(name: name, code: code) -> #(
          "Constraint(name: \"" <> name <> "\")",
          code,
          None,
        )
      }
      let declared = "http: failures " <> declared <> ": "
      list.flatten([
        case status {
          Some(status) if status < 400 || status > 599 -> [
            declared
            <> "status "
            <> int.to_string(status)
            <> " is outside 400–599 (article 65)",
          ]
          _ -> []
        },
        case word(code, "abcdefghijklmnopqrstuvwxyz") {
          True -> []
          False -> [
            declared
            <> "code \""
            <> code
            <> "\" is not [a-z][a-z0-9_]* (article 65) — spell a business failure code that way",
          ]
        },
        case row {
          model.ServiceStatusFailure(service: service, ..) ->
            case list.contains(services, service) {
              True -> []
              False -> [declared <> "no such Service (article 65)"]
            }
          model.ConstraintFailure(name: name, ..) ->
            case
              word(name, "abcdefghijklmnopqrstuvwxyz_"),
              string.byte_size(name) > 63
            {
              False, _ -> [
                declared
                <> "the constraint name is not a plain SQL identifier (article 65)",
              ]
              // PostgreSQL は識別子を 63 byte で切る。`error.constraint` が切った名で来て宣言の名と一致しない
              True, True -> [
                declared
                <> "the constraint name is longer than 63 bytes (article 65) — shorten it; PostgreSQL truncates identifiers at 63 bytes",
              ]
              True, False -> []
            }
          model.StatusFailure(..) -> []
        },
      ])
    })
  list.flatten([
    each,
    list.map(twice(status_codes), fn(code) {
      "http: failures Status(code: \""
      <> code
      <> "\") appears more than once (article 65)"
    }),
    list.map(twice(service_codes), fn(pair) {
      "http: failures ServiceStatus(service: \""
      <> pair.0
      <> "\", code: \""
      <> pair.1
      <> "\") appears more than once (article 65)"
    }),
    list.map(twice(constraint_names), fn(name) {
      "http: failures Constraint(name: \""
      <> name
      <> "\") appears more than once (article 65)"
    }),
  ])
}

/// 頭が `heads` の 1 字、残りが小文字・数字・`_` の名。
fn word(name: String, heads: String) -> Bool {
  case string.to_graphemes(name) {
    [] -> False
    [first, ..rest] ->
      string.contains(heads, first)
      && list.all(rest, fn(char) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", char)
      })
  }
}

/// 第 66 条 数える口の Service は route を持たない(exit 4):門の `pageview` が `ToService` で指す Service を、`routes` の
/// `Route` / `RouteVia` か `aliases` の別名が名指している。数える口の Service は受け口(`<prefix>/_yumemi/pageviews`)だけが
/// 呼び、runtime は route の表から引かない(受け口の bot・先読み・origin の検査を迂回させない)。`Internal` は口を作らない
/// 宣言なので止めない。
fn counted_route_notes(app: App) -> List(String) {
  app.server.counted
  |> list.filter_map(fn(counted) {
    case counted.sink {
      model.ServiceSink(service) -> Ok(#(counted.face, service))
      _ -> Error(Nil)
    }
  })
  |> list.flat_map(fn(pair) {
    let #(face, service) = pair
    let tail =
      "names "
      <> service
      <> ", the counting sink Service of the gate's pageview ("
      <> face
      <> ") (article 66) — only the pageview endpoint calls a counting sink Service; give it no route"
    list.append(
      list.filter_map(app.server.routes, fn(route) {
        case route {
          model.OverrideRoute(service: name, method: method, path: path, ..)
            if name == service
          -> Ok("http: routes " <> method <> " " <> path <> " " <> tail)
          _ -> Error(Nil)
        }
      }),
      list.filter_map(app.server.aliases, fn(alias) {
        case alias {
          model.ServiceAlias(name: name, service: target, ..)
            if target == service
          -> Ok("http: aliases " <> name <> " " <> tail)
          _ -> Error(Nil)
        }
      }),
    )
  })
  |> list.unique
}

fn quoted(text: String) -> String {
  "'" <> text <> "'"
}

fn camel(snake: String) -> String {
  case string.split(snake, "_") {
    [] -> snake
    [first, ..rest] -> first <> string.concat(list.map(rest, naming.pascal))
  }
}

fn module_alias(path: String) -> String {
  "m_" <> string.replace(path, "/", "_")
}

/// root を持たず、句が全部 `As<Entity>` で `Only([..])` の Service ── 主体の相で門を閉じる。
/// `Only` の相は allow の Entity の相なので、`As<X>` の X が allow の Entity そのものの句に限る
/// (WGy r4)。X が別の Entity の句を持つ Service は門を出さず、相は読みの SQL が allow の行で照らす。
fn phase_gate(app: App, service: Service) -> Result(String, Nil) {
  case root.root_for(app, service) {
    Some(_) -> Error(Nil)
    None -> {
      let clauses = case list.key_find(app.clauses, service.module) {
        Ok(found) -> found
        Error(_) -> []
      }
      let phases =
        list.map(clauses, fn(clause) {
          case clause {
            model.Clause(who: who, at: model.OnlyAt(items), ..) ->
              case root.who_is_allow_entity(app, service, who) {
                True -> Ok(items)
                False -> Error(Nil)
              }
            _ -> Error(Nil)
          }
        })
      case clauses != [] && list.all(phases, fn(item) { item != Error(Nil) }) {
        True -> {
          let names =
            phases
            |> list.flat_map(fn(item) {
              case item {
                Ok(items) -> items
                Error(_) -> []
              }
            })
            |> list.map(fn(name) {
              let last = case string.split(name, ".") |> list.last {
                Ok(found) -> found
                Error(_) -> name
              }
              quoted(naming.snake(last))
            })
            |> list.unique
          Ok(service.module <> ":[" <> string.join(names, ",") <> "]")
        }
        False -> Error(Nil)
      }
    }
  }
}

/// Args の欄の型 -> decode の語彙(JS の値の綴り)と、import が要る列挙の module。
fn arg_type(
  app: App,
  units: List(Unit),
  hooks: List(String),
  service: Service,
  arg: model.Arg,
) -> Result(#(String, List(String)), String) {
  let specific = "arg_" <> service.module <> "_" <> arg.name
  let general = "arg_" <> arg.name
  case list.contains(hooks, specific), list.contains(hooks, general) {
    True, _ -> Ok(#("['hook'," <> quoted(specific) <> "]", []))
    _, True -> Ok(#("['hook'," <> quoted(general) <> "]", []))
    _, _ -> shape_type(app, units, "service/" <> service.module, [], arg.type_)
  }
}

/// `home` は module を書かない型(`module: None`)の置き場の path、`trail` は今辿っている record の `<path>.<名>`(再帰を止める)。
fn shape_type(
  app: App,
  units: List(Unit),
  home: String,
  trail: List(String),
  shape: model.TypeShape,
) -> Result(#(String, List(String)), String) {
  case shape {
    model.NamedShape(
      module: Some("gleam/option"),
      name: "Option",
      parameters: [inner],
    )
    | model.NamedShape(module: None, name: "Option", parameters: [inner]) -> {
      use #(text, modules) <- result_try(shape_type(
        app,
        units,
        home,
        trail,
        inner,
      ))
      Ok(#("['option'," <> text <> "]", modules))
    }
    model.NamedShape(module: None, name: "List", parameters: [inner]) -> {
      use #(text, modules) <- result_try(shape_type(
        app,
        units,
        home,
        trail,
        inner,
      ))
      Ok(#("['list'," <> text <> "]", modules))
    }
    model.NamedShape(module: None, name: "Int", ..) -> Ok(#("['integer']", []))
    model.NamedShape(module: None, name: "Float", ..) -> Ok(#("['float']", []))
    model.NamedShape(module: None, name: "Bool", ..) -> Ok(#("['bool']", []))
    model.NamedShape(module: None, name: "String", ..) -> Ok(#("['text']", []))
    model.NamedShape(module: Some("yumemi/time"), name: "Date", ..) ->
      Ok(#("['date']", []))
    model.NamedShape(module: Some("yumemi/time"), name: "Datetime", ..) ->
      Ok(#("['datetime']", []))
    model.NamedShape(module: Some("yumemi/time"), name: "Time", ..) ->
      Ok(#("['time']", []))
    model.NamedShape(module: Some("yumemi/blob"), name: "Blob", ..) ->
      Ok(#("['blob']", []))
    model.NamedShape(module: Some("yumemi/page"), name: "Cursor", ..) ->
      Ok(#("['cursor']", []))
    model.NamedShape(module: Some("yumemi/page"), name: "PageSize", ..) ->
      Ok(#("['integer']", []))
    model.NamedShape(module: Some("yumemi/er"), name: "Key", ..) ->
      Ok(#("['key']", []))
    model.NamedShape(module: Some("yumemi/front/color"), name: "Color", ..) ->
      Ok(#("['color']", []))
    model.NamedShape(module: Some(path), name: name, ..) ->
      case string.starts_with(path, "gen/types/") {
        True -> value_type(app, string.drop_start(path, 10))
        False ->
          case path, name {
            "ledger_store", "LedgerStoreId" | "ledger", "LedgerStoreId" ->
              Ok(#("['scalar','ledger_store_id']", []))
            _, _ -> custom_type(app, units, trail, path, name)
          }
      }
    model.NamedShape(module: None, name: name, ..) ->
      custom_type(app, units, trail, home, name)
    model.TupleShape(_) -> Error("a tuple")
  }
}

fn result_try(
  result: Result(a, e),
  next: fn(a) -> Result(b, e),
) -> Result(b, e) {
  case result {
    Ok(value) -> next(value)
    Error(error) -> Error(error)
  }
}

fn value_type(
  app: App,
  scalar: String,
) -> Result(#(String, List(String)), String) {
  case list.find(app.value_types, fn(value) { value.name == scalar }) {
    Ok(model.ValueType(backing: model.IntValue, ..)) ->
      Ok(#("['int'," <> quoted(scalar) <> "]", []))
    _ -> Ok(#("['scalar'," <> quoted(scalar) <> "]", []))
  }
}

/// custom type -> payload の無い構成子だけの sum は `enum`、構成子が 1 つで欄が全部名付きの record は
/// `['record', module, 構成子の名, [[欄, 型の語彙]…]]`(0.16.0 B15a)。それ以外の sum は導けない。
fn custom_type(
  app: App,
  units: List(Unit),
  trail: List(String),
  path: String,
  name: String,
) -> Result(#(String, List(String)), String) {
  // record の判定は live の送り(`emit/front.gleam` の `arg_wire`)と同じ `reader.record_of`(0.16.0 B15b)
  let record = case reader.record_of(units, path, name) {
    Some(#(unit, glance.CustomType(parameters: [], ..), variant)) ->
      Ok(#(unit, variant))
    Some(_) ->
      Error(Some(path <> "." <> name <> " is a record with type parameters"))
    None -> Error(None)
  }
  case record {
    Error(Some(detail)) -> Error(detail)
    Error(None) -> enum_type(units, path, name)
    Ok(#(unit, variant)) -> {
      let key = path <> "." <> name
      case list.contains(trail, key) {
        True -> Error(key <> " is a record that has itself as a field")
        False -> {
          let fields =
            list.try_map(variant.fields, fn(field) {
              let label = case g.variant_field_label(field) {
                Some(label) -> label
                None -> ""
              }
              let shape =
                reader.shape_in(unit.module, g.variant_field_type(field))
              case shape_type(app, units, path, [key, ..trail], shape) {
                Ok(#(text, modules)) ->
                  Ok(#("[" <> quoted(label) <> "," <> text <> "]", modules))
                Error(detail) -> Error(key <> "." <> label <> ": " <> detail)
              }
            })
          use fields <- result_try(fields)
          Ok(
            #(
              "['record',"
                <> quoted(path)
                <> ","
                <> quoted(variant.name)
                <> ",["
                <> string.join(list.map(fields, fn(field) { field.0 }), ",")
                <> "]]",
              [path, ..list.flat_map(fields, fn(field) { field.1 })],
            ),
          )
        }
      }
    }
  }
}

/// payload の無い構成子だけの sum -> `['enum', module, [snake の名…]]`。
fn enum_type(
  units: List(Unit),
  path: String,
  name: String,
) -> Result(#(String, List(String)), String) {
  case list.find(units, fn(unit) { unit.path == path }) {
    Error(_) -> Error("cannot read the module of " <> path <> "." <> name)
    Ok(unit) ->
      case g.find_custom_type(unit.module, name) {
        None -> Error("no type " <> path <> "." <> name)
        Some(custom) -> {
          let bare =
            list.all(custom.variants, fn(variant: glance.Variant) {
              variant.fields == []
            })
          case bare {
            False ->
              Error(path <> "." <> name <> " has constructors with payloads")
            True -> {
              let values =
                list.map(custom.variants, fn(variant: glance.Variant) {
                  quoted(naming.snake(variant.name))
                })
              Ok(
                #(
                  "['enum',"
                    <> quoted(path)
                    <> ",["
                    <> string.join(values, ",")
                    <> "]]",
                  [path],
                ),
              )
            }
          }
        }
      }
  }
}

/// 数える口の 1 面(`<入口の名>:{only,fields,sink}`、0.12)。
fn pageview_js(app: App, counted: model.Counted) -> String {
  let only =
    list.map(counted.only, fn(when) {
      case when {
        model.WhenDeclared(kind) ->
          "{type:'declared',kind:" <> quoted(kind) <> "}"
        model.WhenSignedIn -> "{type:'signed-in'}"
      }
    })
  let fields =
    list.map(counted.fields, fn(field) {
      case field {
        model.NavKindField -> "{type:'kind'}"
        model.ClientAtField -> "{type:'client_at'}"
        model.PathField -> "{type:'path'}"
        model.PreviousField -> "{type:'previous'}"
        model.ReferrerField -> "{type:'referrer'}"
        model.FromQueryField(name: name, max: max, ..) ->
          "{type:'query',name:"
          <> quoted(name)
          <> ",max:"
          <> int.to_string(max)
          <> "}"
      }
    })
  let sink = case counted.sink {
    model.ServiceSink(service) ->
      "{type:'service',service:"
      <> quoted(service)
      <> ",browser:"
      <> case carries_browser(app, service) {
        True -> "true"
        False -> "false"
      }
      <> "}"
    model.StoreSink(
      resolve: resolve,
      rollup_by: rollup_by,
      exclude_when: exclude,
    ) ->
      "{type:'store',resolve:"
      <> case resolve {
        Some(name) -> quoted(name)
        None -> "null"
      }
      <> ",rollupBy:["
      <> string.join(list.map(rollup_by, quoted), ",")
      <> "],excludeWhen:["
      <> string.join(list.map(exclude, quoted), ",")
      <> "]}"
  }
  quoted(counted.face)
  <> ":{only:["
  <> string.join(only, ",")
  <> "],fields:["
  <> string.join(fields, ",")
  <> "],sink:"
  <> sink
  <> "}"
}

/// Service が印(`Carried(.., "browser", ..)`)を root に運ぶか。
pub fn carries_browser(app: App, service: String) -> Bool {
  list.any(app.server.roots, fn(shape) {
    case shape {
      model.Carried(service: name, name: "browser", ..) -> name == service
      _ -> False
    }
  })
}

/// 数える口の event の欄 `field` の値から、Args の欄 `arg` の型を decode できるか(51 v6 第 36 条)。
/// event の欄の値は文字列で、`kind` は `initial` / `reload` / `spa` の 3 値。文字列から読む語彙(文字列・値型・hook)は
/// どの欄でも通し、`client_at` は日時も、`kind` は 3 値を全部持つ列挙も通す。`Option` は中身を見る。
/// 型から decode を導けない欄は Error(`decode を導けない` の検査が止める)。
pub fn decodes_from_event(
  app: App,
  units: List(Unit),
  service: Service,
  arg: model.Arg,
  field: String,
) -> Result(Bool, Nil) {
  let hook_names = list.map(app.server.hooks, fn(hook) { hook.name })
  case arg_type(app, units, hook_names, service, arg) {
    Error(_) -> Error(Nil)
    Ok(#(text, _)) -> {
      let inner = case string.starts_with(text, "['option',") {
        True -> text |> string.drop_start(10) |> string.drop_end(1)
        False -> text
      }
      Ok(
        inner == "['text']"
        || string.starts_with(inner, "['scalar',")
        || string.starts_with(inner, "['hook',")
        || { field == "client_at" && inner == "['datetime']" }
        || {
          field == "kind"
          && string.starts_with(inner, "['enum',")
          && list.all(["initial", "reload", "spa"], fn(value) {
            string.contains(inner, quoted(value))
          })
        },
      )
    }
  }
}
