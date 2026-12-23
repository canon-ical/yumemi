//// `src/server.gleam` の宣言を読む(`yumemi/server` の構成子)。WGy で、手書きの
//// `api/src/gen/http_runtime.mjs` を入力として読むのをやめ、attached と HTTP の上書きをここから取る。
//// 読めない形は `Error(<名指し>)` で返し、reader が exit 4 にする ── 黙って落とすと口が消える。

import glance
import gleam/bool
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/result
import gleam/string
import yumemi/auth_text
import yumemi/gen/glance_util as g
import yumemi/gen/model
import yumemi/gen/naming
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop
import yumemi/schema

pub type Read {
  Read(server: model.Server, attached: List(model.AttachedRoute))
}

pub fn read(units: List(Unit)) -> Result(Read, String) {
  case list.find(units, fn(unit) { unit.path == "server" }) {
    Error(_) -> Ok(Read(server: model.empty_server(), attached: []))
    Ok(unit) -> {
      let module = g.in_order(unit.module)
      use routes <- result.try(items(module, "routes", route_of))
      use aliases <- result.try(items(module, "aliases", alias_of))
      use attached <- result.try(items(module, "attached", attached_of))
      use cron <- result.try(items(module, "cron", cron_of))
      use hooks <- result.try(items(module, "hooks", hook_of))
      use connectors <- result.try(items(module, "connectors", connector_of))
      use storage <- result.try(items(module, "storage", storage_of))
      use read_rows <- result.try(items(module, "reads", manual_read_of))
      let reads =
        list.filter_map(read_rows, fn(row) {
          case row {
            HandRead(read) -> Ok(read)
            TypedRead(_) -> Error(Nil)
          }
        })
      let generated_reads =
        list.filter_map(read_rows, fn(row) {
          case row {
            TypedRead(read) -> Ok(read)
            HandRead(_) -> Error(Nil)
          }
        })
      use roots <- result.try(items(module, "roots", root_shape_of))
      use roles <- result.try(items(module, "attached_roles", attached_role_of))
      use browser <- result.try(browser_of(module))
      use consents <- result.try(
        items(module, "consents", fn(item) {
          g.string_value(item) |> option.to_result("not a String literal")
        }),
      )
      use media <- result.try(media_of(module))
      use targets <- result.try(declared_items(module, "targets", target_of))
      use verbs <- result.try(items(module, "verbs", manual_verb_of))
      use wakes <- result.try(items(module, "wakes", wake_of))
      use quotas <- result.try(items(module, "quotas", quota_of))
      use before <- result.try(items(module, "before", before_of))
      use challenge <- result.try(single(module, "challenge", challenge_of))
      use systems <- result.try(items(module, "systems", system_of))
      use blobs <- result.try(single(module, "blobs", blobs_of))
      use edge <- result.try(single(module, "edge", edge_of))
      use seals <- result.try(items(module, "seals", seal_of))
      use failures <- result.try(items(module, "failures", failure_of))
      use intake <- result.try(items(module, "intake", intake_of))
      use database <- result.try(single(module, "database", database_of))
      use auth <- result.try(auth_of_module(module))
      use subject_free <- result.try(
        items(module, "subject_free", fn(item) {
          g.string_value(item) |> option.to_result("not a String literal")
        }),
      )
      Ok(Read(
        server: model.Server(
          declared: True,
          routes: routes,
          aliases: aliases,
          cron: cron,
          hooks: hooks,
          connectors: connectors,
          storage: storage,
          reads: reads,
          roots: roots,
          attached_roles: roles,
          browser: browser,
          subject_free: subject_free,
          consents: consents,
          media: media,
          counted: [],
          live_reads: [],
          targets: targets,
          generated_reads: generated_reads,
          verbs: verbs,
          wakes: wakes,
          quotas: quotas,
          before: before,
          challenge: challenge,
          systems: systems,
          blobs: blobs,
          edge: edge,
          seals: seals,
          failures: failures,
          intake: intake,
          gear_shells: [],
          gear_objects: [],
          database: database,
          auth: auth,
        ),
        attached: attached,
      ))
    }
  }
}

/// `items` と同じ読みで、const が無いことと空の List を分ける(`targets` ── 無ければ `[Workers]` と読み、空は第 58 条)。
fn declared_items(
  module: glance.Module,
  name: String,
  each: fn(glance.Expression) -> Result(a, String),
) -> Result(Option(List(a)), String) {
  case g.find_constant(module, name) {
    None -> Ok(None)
    Some(_) -> items(module, name, each) |> result.map(Some)
  }
}

fn items(
  module: glance.Module,
  name: String,
  each: fn(glance.Expression) -> Result(a, String),
) -> Result(List(a), String) {
  case g.find_constant(module, name) {
    None -> Ok([])
    Some(constant) ->
      case constant.publicity, constant.value {
        glance.Public, glance.List(elements: elements, rest: None, ..) ->
          list.try_map(elements, fn(item) {
            each(item)
            |> result.map_error(fn(detail) { name <> ": " <> detail })
          })
        glance.Public, _ -> Error(name <> " is not a List literal")
        glance.Private, _ -> Error(name <> " is not pub")
      }
  }
}

/// 1 つの値の const(`pub const challenge: Challenge` など)。無ければ None。
fn single(
  module: glance.Module,
  name: String,
  each: fn(glance.Expression) -> Result(a, String),
) -> Result(option.Option(a), String) {
  case g.find_constant(module, name) {
    None -> Ok(None)
    Some(constant) ->
      case constant.publicity {
        glance.Public ->
          each(constant.value)
          |> result.map(Some)
          |> result.map_error(fn(detail) { name <> ": " <> detail })
        glance.Private -> Error(name <> " is not pub")
      }
  }
}

fn route_of(
  expression: glance.Expression,
) -> Result(model.ServerRoute, String) {
  case g.ctor_name(expression) {
    Some("Route") -> {
      use service <- result.try(text(expression, "service"))
      use method <- result.try(method(expression))
      use path <- result.try(text(expression, "path"))
      Ok(model.OverrideRoute(
        service: service,
        method: method,
        path: path,
        credential: None,
      ))
    }
    Some("RouteVia") -> {
      use service <- result.try(text(expression, "service"))
      use method <- result.try(method(expression))
      use path <- result.try(text(expression, "path"))
      use credential <- result.try(credential(expression))
      Ok(model.OverrideRoute(
        service: service,
        method: method,
        path: path,
        credential: Some(credential),
      ))
    }
    Some("Internal") -> {
      use service <- result.try(text(expression, "service"))
      Ok(model.InternalRoute(service: service))
    }
    _ -> Error("an item that is not Route / RouteVia / Internal")
  }
}

fn alias_of(
  expression: glance.Expression,
) -> Result(model.ServerAlias, String) {
  case g.ctor_name(expression) {
    Some("Alias") -> {
      use name <- result.try(text(expression, "name"))
      use service <- result.try(text(expression, "service"))
      use method <- result.try(method(expression))
      use path <- result.try(text(expression, "path"))
      use credential <- result.try(credential(expression))
      use external_id <- result.try(boolean(expression, "external_id"))
      Ok(model.ServiceAlias(
        name: name,
        service: service,
        method: method,
        path: path,
        credential: credential,
        external_id: external_id,
      ))
    }
    Some("AttachedAlias") -> {
      use name <- result.try(text(expression, "name"))
      use attached <- result.try(text(expression, "attached"))
      use method <- result.try(method(expression))
      use path <- result.try(text(expression, "path"))
      use credential <- result.try(credential(expression))
      use who <- result.try(who(expression))
      Ok(model.AttachedAlias(
        name: name,
        attached: attached,
        method: method,
        path: path,
        credential: credential,
        who: who,
      ))
    }
    _ -> Error("an item that is not Alias / AttachedAlias")
  }
}

fn attached_of(
  expression: glance.Expression,
) -> Result(model.AttachedRoute, String) {
  case g.ctor_name(expression) {
    Some("Attached") -> {
      use name <- result.try(text(expression, "name"))
      use method <- result.try(method(expression))
      use path <- result.try(text(expression, "path"))
      use who <- result.try(who(expression))
      Ok(model.AttachedRoute(
        name: naming.pascal(name),
        method: method,
        path: path,
        who: who,
      ))
    }
    _ -> Error("an item that is not Attached")
  }
}

fn attached_role_of(
  expression: glance.Expression,
) -> Result(model.AttachedRole, String) {
  use role <- result.try(case g.ctor_name(expression) {
    Some("Declare") -> Ok("declare")
    Some("NeedsDeclared") -> Ok("needs_declared")
    Some("ReadSession") -> Ok("read_session")
    Some("SwitchSubject") -> Ok("switch_subject")
    Some("TailPath") -> Ok("tail_path")
    _ ->
      Error(
        "an item that is not Declare / NeedsDeclared / ReadSession / SwitchSubject / TailPath",
      )
  })
  use attached <- result.try(text(expression, "attached"))
  use kind <- result.try(case role {
    "declare" | "needs_declared" -> text(expression, "kind")
    _ -> Ok("")
  })
  Ok(model.AttachedRole(attached: attached, role: role, kind: kind))
}

/// `pub const browser: BrowserCookie`(1 つ)。無ければ None。
fn browser_of(
  module: glance.Module,
) -> Result(option.Option(model.BrowserCookie), String) {
  case g.find_constant(module, "browser") {
    None -> Ok(None)
    Some(constant) ->
      case constant.publicity, g.ctor_name(constant.value) {
        glance.Public, Some("BrowserCookie") -> {
          let value = constant.value
          let named = fn(label) {
            text(value, label) |> result.map_error(fn(e) { "browser: " <> e })
          }
          use cookie <- result.try(named("cookie"))
          // 門と shell は session の読みの `Set-Cookie` をこの名で絞って頁へ通す(016-f2)── session の cookie と同じ名だと
          // session の延長・消去の行まで頁に載る
          use <- bool.guard(
            cookie == "session",
            Error(
              "browser: the cookie name \"session\" is the name of the session cookie (article 72)",
            ),
          )
          use key_binding <- result.try(named("key_binding"))
          use days <- result.try(
            integer(value, "max_age_days")
            |> result.map_error(fn(e) { "browser: " <> e }),
          )
          use declarations <- result.try(
            case g.labelled(value, "declarations") {
              Some(glance.List(elements: elements, rest: None, ..)) ->
                list.try_map(elements, declaration_of)
                |> result.map_error(fn(e) { "browser.declarations: " <> e })
              _ -> Error("browser: declarations is not a List literal")
            },
          )
          Ok(
            Some(model.BrowserCookie(
              cookie: cookie,
              key_binding: key_binding,
              max_age_days: days,
              declarations: declarations,
            )),
          )
        }
        glance.Public, _ -> Error("browser is not a BrowserCookie")
        glance.Private, _ -> Error("browser is not pub")
      }
  }
}

fn declaration_of(
  expression: glance.Expression,
) -> Result(model.Declaration, String) {
  case g.ctor_name(expression) {
    Some("Declaration") -> {
      use kind <- result.try(text(expression, "kind"))
      use claim <- result.try(text(expression, "claim"))
      use days <- result.try(integer(expression, "max_age_days"))
      Ok(model.Declaration(
        kind: kind,
        claim: claim,
        max_age_days: days,
        consent: None,
      ))
    }
    Some("ConsentDeclaration") -> {
      use kind <- result.try(text(expression, "kind"))
      use claim <- result.try(text(expression, "claim"))
      use days <- result.try(integer(expression, "max_age_days"))
      use consent <- result.try(text(expression, "consent"))
      Ok(model.Declaration(
        kind: kind,
        claim: claim,
        max_age_days: days,
        consent: Some(consent),
      ))
    }
    _ -> Error("an item that is not Declaration / ConsentDeclaration")
  }
}

/// `pub const media: Media`(1 つ、0.12)。無ければ None。
fn media_of(
  module: glance.Module,
) -> Result(option.Option(model.Media), String) {
  case g.find_constant(module, "media") {
    None -> Ok(None)
    Some(constant) ->
      case constant.publicity, g.ctor_name(constant.value) {
        glance.Public, Some("Media") -> {
          let value = constant.value
          use path <- result.try(
            text(value, "path") |> result.map_error(fn(e) { "media: " <> e }),
          )
          use background <- result.try(
            text(value, "theme_background")
            |> result.map_error(fn(e) { "media: " <> e }),
          )
          use variants <- result.try(case g.labelled(value, "variants") {
            Some(glance.List(elements: elements, rest: None, ..)) ->
              list.try_map(elements, variant_of)
              |> result.map_error(fn(e) { "media.variants: " <> e })
            _ -> Error("media: variants is not a List literal")
          })
          Ok(
            Some(model.Media(
              path: path,
              variants: variants,
              theme_background: background,
            )),
          )
        }
        glance.Public, _ -> Error("media is not a Media")
        glance.Private, _ -> Error("media is not pub")
      }
  }
}

fn variant_of(
  expression: glance.Expression,
) -> Result(model.MediaVariant, String) {
  case g.ctor_name(expression) {
    Some("ImageVariant") -> {
      use name <- result.try(text(expression, "name"))
      use width <- result.try(integer(expression, "width"))
      use height <- result.try(case g.labelled(expression, "height") {
        Some(item) ->
          case g.ctor_name(item) {
            Some("None") -> Ok(None)
            Some("Some") ->
              case g.args(item) {
                [inner] ->
                  g.int_value(inner)
                  |> option.then(fn(t) { option.from_result(int.parse(t)) })
                  |> option.map(Some)
                  |> option.to_result("height must be Some(<integer>) / None")
                _ -> Error("height must be Some(<integer>) / None")
              }
            _ -> Error("height must be Some(<integer>) / None")
          }
        None -> Error("height is missing")
      })
      use fit <- result.try(
        case option.then(g.labelled(expression, "fit"), g.ctor_name) {
          Some("ScaleDown") -> Ok("scale-down")
          Some("Cover") -> Ok("cover")
          Some("Contain") -> Ok("contain")
          _ -> Error("fit must be ScaleDown / Cover / Contain")
        },
      )
      Ok(model.MediaVariant(name: name, width: width, height: height, fit: fit))
    }
    _ -> Error("an item that is not ImageVariant")
  }
}

fn cron_of(expression: glance.Expression) -> Result(model.Cron, String) {
  case g.ctor_name(expression) {
    Some("Cron") -> {
      use schedule <- result.try(text(expression, "schedule"))
      use jobs <- result.try(case g.labelled(expression, "jobs") {
        Some(glance.List(elements: elements, rest: None, ..)) ->
          list.try_map(elements, job_of)
        _ -> Error("Cron.jobs is not a List literal")
      })
      Ok(model.Cron(schedule: schedule, jobs: jobs))
    }
    _ -> Error("an item that is not Cron")
  }
}

fn job_of(expression: glance.Expression) -> Result(model.CronJob, String) {
  case g.ctor_name(expression) {
    Some("EachDue") -> {
      use service <- result.try(text(expression, "service"))
      use query <- result.try(text(expression, "query"))
      Ok(model.EachDue(service: service, query: query))
    }
    Some("Hooked") -> {
      use service <- result.try(text(expression, "service"))
      use hook <- result.try(text(expression, "hook"))
      Ok(model.HookedJob(service: service, hook: hook))
    }
    Some("Windowed") -> {
      use service <- result.try(text(expression, "service"))
      use windows <- result.try(case g.labelled(expression, "windows") {
        Some(glance.List(elements: elements, rest: None, ..)) ->
          list.try_map(elements, window_of)
        _ -> Error("windows is not a List literal")
      })
      Ok(model.WindowedJob(service: service, windows: windows))
    }
    Some("Rekey") -> {
      use seal <- result.try(text(expression, "seal"))
      Ok(model.RekeyJob(seal: seal))
    }
    _ -> Error("an item that is not EachDue / Hooked / Windowed / Rekey")
  }
}

fn window_of(expression: glance.Expression) -> Result(model.Window, String) {
  let arg = fn() { text(expression, "arg") }
  case g.ctor_name(expression) {
    Some("PreviousDay") -> {
      use arg <- result.try(arg())
      use zone <- result.try(text(expression, "zone"))
      Ok(model.PreviousDay(arg: arg, zone: zone))
    }
    Some("PreviousMonth") -> {
      use arg <- result.try(arg())
      use zone <- result.try(text(expression, "zone"))
      Ok(model.PreviousMonth(arg: arg, zone: zone))
    }
    Some("MonthsBefore") -> {
      use arg <- result.try(arg())
      use months <- result.try(integer(expression, "months"))
      use zone <- result.try(text(expression, "zone"))
      Ok(model.MonthsBefore(arg: arg, months: months, zone: zone))
    }
    Some("HoursBefore") -> {
      use arg <- result.try(arg())
      use hours <- result.try(integer(expression, "hours"))
      Ok(model.HoursBefore(arg: arg, hours: hours))
    }
    Some("ScheduledAt") -> {
      use arg <- result.try(arg())
      Ok(model.ScheduledAt(arg: arg))
    }
    _ ->
      Error(
        "a window that is not PreviousDay / PreviousMonth / MonthsBefore / HoursBefore / ScheduledAt",
      )
  }
}

fn hook_of(expression: glance.Expression) -> Result(model.Hook, String) {
  case g.ctor_name(expression) {
    Some("Hook") -> {
      use name <- result.try(text(expression, "name"))
      use module <- result.try(text(expression, "module"))
      Ok(model.Hook(name: name, module: module))
    }
    _ -> Error("an item that is not Hook")
  }
}

fn connector_of(
  expression: glance.Expression,
) -> Result(model.Connector, String) {
  case g.ctor_name(expression) {
    Some("Connector") -> {
      use name <- result.try(text(expression, "name"))
      use ports <- result.try(case g.labelled(expression, "ports") {
        Some(glance.List(elements: elements, rest: None, ..)) ->
          list.try_map(elements, port_of)
        _ -> Error("ports is not a List literal")
      })
      Ok(model.Connector(name: name, ports: ports))
    }
    _ -> Error("an item that is not Connector")
  }
}

fn port_of(
  expression: glance.Expression,
) -> Result(model.ConnectorPort, String) {
  case g.ctor_name(expression) {
    Some("Call") -> {
      use name <- result.try(text(expression, "name"))
      use op <- result.try(text(expression, "op"))
      Ok(model.CallPort(name: name, op: op))
    }
    Some("Send") -> {
      use name <- result.try(text(expression, "name"))
      use op <- result.try(text(expression, "op"))
      Ok(model.SendPort(name: name, op: op))
    }
    Some("Enqueue") -> {
      use name <- result.try(text(expression, "name"))
      use kind <- result.try(text(expression, "kind"))
      Ok(model.EnqueuePort(name: name, kind: kind))
    }
    Some("Fetch") -> {
      use name <- result.try(text(expression, "name"))
      use module <- result.try(text(expression, "module"))
      use js <- result.try(text(expression, "js"))
      use arity <- result.try(integer(expression, "arity"))
      Ok(model.FetchPort(name: name, module: module, js: js, arity: arity))
    }
    Some("Pure") -> {
      use name <- result.try(text(expression, "name"))
      use module <- result.try(text(expression, "module"))
      use js <- result.try(text(expression, "js"))
      use arity <- result.try(integer(expression, "arity"))
      Ok(model.PurePort(name: name, module: module, js: js, arity: arity))
    }
    Some("SystemCall") -> {
      use name <- result.try(text(expression, "name"))
      use system <- result.try(text(expression, "system"))
      use method <- result.try(text(expression, "method"))
      Ok(model.SystemPort(name: name, system: system, method: method))
    }
    Some("AuthCall") -> {
      use name <- result.try(auth_text_at(expression, "name", 0))
      use method <- result.try(auth_call_method_of(expression))
      Ok(model.AuthCallPort(name: name, method: method))
    }
    Some("AuthTask") -> {
      use name <- result.try(auth_text_at(expression, "name", 0))
      use method <- result.try(auth_task_method_of(expression))
      Ok(model.AuthTaskPort(name: name, method: method))
    }
    _ ->
      Error(
        "a port that is not Call / Send / Enqueue / Fetch / Pure / SystemCall / AuthCall / AuthTask",
      )
  }
}

fn storage_of(expression: glance.Expression) -> Result(model.Storage, String) {
  case g.ctor_name(expression) {
    Some("InSchema") -> {
      use entity <- result.try(text(expression, "entity"))
      use schema <- result.try(text(expression, "schema"))
      Ok(model.InSchema(entity: entity, schema: schema))
    }
    Some("Derived") -> {
      use entity <- result.try(text(expression, "entity"))
      use property <- result.try(text(expression, "property"))
      Ok(model.DerivedProp(entity: entity, property: property))
    }
    Some("ReadFrom") -> {
      use entity <- result.try(text(expression, "entity"))
      use relation <- result.try(text(expression, "relation"))
      Ok(model.ReadFrom(entity: entity, relation: relation))
    }
    Some("Column") -> {
      use entity <- result.try(text(expression, "entity"))
      use property <- result.try(text(expression, "property"))
      use column <- result.try(text(expression, "column"))
      Ok(model.ColumnName(entity: entity, property: property, column: column))
    }
    Some("Text") -> {
      use entity <- result.try(text(expression, "entity"))
      use property <- result.try(text(expression, "property"))
      use values <- result.try(pairs(expression, "values"))
      Ok(model.TextSum(entity: entity, property: property, values: values))
    }
    Some("Split") -> {
      use entity <- result.try(text(expression, "entity"))
      use property <- result.try(text(expression, "property"))
      use columns <- result.try(pairs(expression, "columns"))
      Ok(model.SplitColumns(
        entity: entity,
        property: property,
        columns: columns,
      ))
    }
    Some("Array") -> {
      use entity <- result.try(text(expression, "entity"))
      use property <- result.try(text(expression, "property"))
      use element <- result.try(text(expression, "element"))
      Ok(model.ArrayColumn(entity: entity, property: property, element: element))
    }
    _ ->
      Error(
        "an item that is not InSchema / Derived / ReadFrom / Column / Text / Split / Array",
      )
  }
}

fn root_shape_of(
  expression: glance.Expression,
) -> Result(model.RootShape, String) {
  use service <- result.try(text(expression, "service"))
  case g.ctor_name(expression) {
    Some("Rootless") -> Ok(model.Rootless(service: service))
    Some("OwnRoot") -> Ok(model.OwnRoot(service: service))
    Some("WithVersion") -> Ok(model.WithVersion(service: service))
    Some("RootOf") -> {
      use entity <- result.try(text(expression, "entity"))
      Ok(model.RootOf(service: service, entity: entity))
    }
    Some("Carried") -> {
      use name <- result.try(text(expression, "name"))
      use type_ <- result.try(text(expression, "type_"))
      use import_ <- result.try(text(expression, "import_"))
      Ok(model.Carried(
        service: service,
        name: name,
        type_: type_,
        import_: import_,
      ))
    }
    Some("QueueParty") -> {
      use party <- result.try(text(expression, "party"))
      Ok(model.QueueParty(service: service, party: party))
    }
    _ ->
      Error(
        "an item that is not Rootless / OwnRoot / RootOf / WithVersion / Carried / QueueParty",
      )
  }
}

/// `reads` の 1 項。`ManualRead`(行の写しは ★)と `Read`(行の写しを生成器が書く、B1)が並ぶ。
type ReadRow {
  HandRead(model.ManualRead)
  TypedRead(model.Read)
}

fn manual_read_of(expression: glance.Expression) -> Result(ReadRow, String) {
  case g.ctor_name(expression) {
    Some("ManualRead") -> {
      use service <- result.try(text(expression, "service"))
      use query <- result.try(text(expression, "query"))
      use args <- result.try(pairs(expression, "args"))
      use returns <- result.try(text(expression, "returns"))
      use imports <- result.try(texts(expression, "imports"))
      use hook <- result.try(text(expression, "hook"))
      Ok(
        HandRead(model.ManualRead(
          service: service,
          query: query,
          args: args,
          returns: returns,
          imports: imports,
          hook: hook,
        )),
      )
    }
    Some("Read") -> {
      use service <- result.try(text(expression, "service"))
      use query <- result.try(text(expression, "query"))
      use args <- result.try(pairs(expression, "args"))
      use returns <- result.try(text(expression, "returns"))
      use imports <- result.try(texts(expression, "imports"))
      Ok(
        TypedRead(model.Read(
          service: service,
          query: query,
          args: args,
          returns: returns,
          imports: imports,
        )),
      )
    }
    _ -> Error("an item that is not ManualRead / Read")
  }
}

// ── 0.20.0 の語(便 D1)──────────────────────────────────────────────────────

fn database_of(
  expression: glance.Expression,
) -> Result(model.Database, String) {
  case g.ctor_name(expression) {
    Some("NeonHttp") -> Ok(model.NeonHttpDatabase)
    Some("Postgres") ->
      text(expression, "env")
      |> result.map(fn(env) { model.PostgresDatabase(env: env) })
    _ -> Error("not NeonHttp / Postgres")
  }
  |> result.map_error(fn(detail) {
    detail
    <> " — write database as server.Postgres(env: \"HYPERDRIVE\") with the env name that holds the connection, or server.NeonHttp (deleting the const is the same as NeonHttp)"
  })
}

// ── Auth 宣言(F1) ───────────────────────────────────────────────────────────

fn auth_call_method_of(
  expression: glance.Expression,
) -> Result(model.AuthCallKind, String) {
  use raw <- result.try(auth_field_at(expression, "method", 1))
  case g.ctor_name(raw) {
    Some("Verification") -> Ok(model.AuthVerification)
    Some("PartyOf") -> Ok(model.AuthPartyOf)
    Some("PartyInfo") -> Ok(model.AuthPartyInfo)
    Some("Names") -> Ok(model.AuthNames)
    Some("ClientNames") -> Ok(model.AuthClientNames)
    Some("CheckSiteKey") -> Ok(model.AuthCheckSiteKey)
    Some("Invite") -> Ok(model.AuthInvite)
    Some("Reissue") -> Ok(model.AuthReissue)
    Some("SendMail") -> Ok(model.AuthMail)
    Some("CheckStart") -> Ok(model.AuthCheckStart)
    Some("CheckFinish") -> Ok(model.AuthCheckFinish)
    Some("ExchangeToken") -> Ok(model.AuthExchangeToken)
    Some("EraseCall") -> Ok(model.AuthEraseCall)
    Some("DropCall") -> Ok(model.AuthDropCall)
    Some("DisableCall") -> Ok(model.AuthDisableCall)
    _ ->
      Error(
        "auth method is not one of Verification / PartyOf / PartyInfo / Names / ClientNames / CheckSiteKey / Invite / Reissue / SendMail / CheckStart / CheckFinish / ExchangeToken / EraseCall / DropCall / DisableCall",
      )
  }
}

fn auth_task_method_of(
  expression: glance.Expression,
) -> Result(model.AuthTaskKind, String) {
  use raw <- result.try(auth_field_at(expression, "method", 1))
  case g.ctor_name(raw) {
    Some("Erase") -> Ok(model.AuthErase)
    Some("Drop") -> Ok(model.AuthDrop)
    Some("Disable") -> Ok(model.AuthDisable)
    Some("Unlink") -> Ok(model.AuthUnlink)
    Some("ProofRevoke") -> Ok(model.AuthProofRevoke)
    _ ->
      Error(
        "auth method is not one of Erase / Drop / Disable / Unlink / ProofRevoke",
      )
  }
}

fn auth_of_module(module: glance.Module) -> Result(Option(model.Auth), String) {
  case g.find_constant(module, "auth") {
    None -> Ok(None)
    Some(constant) ->
      case constant.publicity {
        glance.Private -> Error("auth is not pub")
        glance.Public -> {
          let value = resolve_auth_expr(module, constant.value, 2)
          case g.ctor_name(value) {
            Some("Auth") -> auth_of(module, value) |> result.map(Some)
            _ -> Error("auth is not an Auth(..)")
          }
        }
      }
  }
}

/// 同ファイル内の `const` 参照を指定深さ(最大 2)まで解決する。
fn resolve_auth_expr(
  module: glance.Module,
  expression: glance.Expression,
  depth: Int,
) -> glance.Expression {
  case depth <= 0 {
    True -> expression
    False ->
      case expression {
        glance.Variable(name: name, ..) ->
          case g.find_constant(module, name) {
            Some(found) -> resolve_auth_expr(module, found.value, depth - 1)
            None -> expression
          }
        glance.Block(statements: statements, ..) ->
          case list.last(statements) {
            Ok(glance.Expression(expr)) ->
              resolve_auth_expr(module, expr, depth - 1)
            _ -> expression
          }
        _ -> expression
      }
  }
}

fn auth_field_opt(
  expression: glance.Expression,
  label: String,
  index: Int,
) -> Option(glance.Expression) {
  case g.labelled(expression, label) {
    Some(item) -> Some(item)
    None ->
      case expression {
        glance.Call(arguments: arguments, ..) -> {
          let positional =
            arguments
            |> list.filter_map(fn(field) {
              case field {
                glance.UnlabelledField(item: item) -> Ok(item)
                _ -> Error(Nil)
              }
            })
          case list.drop(positional, index) {
            [item, ..] -> Some(item)
            [] -> None
          }
        }
        _ -> None
      }
  }
}

fn auth_field_at(
  expression: glance.Expression,
  label: String,
  index: Int,
) -> Result(glance.Expression, String) {
  auth_field_opt(expression, label, index)
  |> option.to_result(label <> " is missing")
}

fn auth_int_value(expression: glance.Expression) -> Option(Int) {
  g.int_value(expression)
  |> option.then(fn(raw) {
    raw |> string.replace("_", "") |> int.parse |> option.from_result
  })
}

fn auth_text_at(
  expression: glance.Expression,
  label: String,
  index: Int,
) -> Result(String, String) {
  use raw <- result.try(auth_field_at(expression, label, index))
  g.string_value(raw) |> option.to_result(label <> " is not a String literal")
}

fn auth_int_at(
  expression: glance.Expression,
  label: String,
  index: Int,
) -> Result(Int, String) {
  use raw <- result.try(auth_field_at(expression, label, index))
  auth_int_value(raw) |> option.to_result(label <> " is not an Int literal")
}

fn auth_bool_value(expression: glance.Expression) -> Result(Bool, String) {
  case g.ctor_name(expression) {
    Some("True") -> Ok(True)
    Some("False") -> Ok(False)
    _ -> Error("not True / False")
  }
}

fn auth_bool_at(
  expression: glance.Expression,
  label: String,
  index: Int,
) -> Result(Bool, String) {
  use raw <- result.try(auth_field_at(expression, label, index))
  auth_bool_value(raw) |> result.map_error(fn(e) { label <> " is " <> e })
}

fn auth_texts_value(
  expression: glance.Expression,
  label: String,
) -> Result(List(String), String) {
  case expression {
    glance.List(elements: elements, rest: None, ..) ->
      list.try_map(elements, fn(item) {
        g.string_value(item)
        |> option.to_result(label <> ": an item is not a String literal")
      })
    _ -> Error(label <> " is not a List literal")
  }
}

fn auth_texts_at(
  expression: glance.Expression,
  label: String,
  index: Int,
) -> Result(List(String), String) {
  use raw <- result.try(auth_field_at(expression, label, index))
  auth_texts_value(raw, label)
}

fn auth_opt_string_value(
  expression: glance.Expression,
  label: String,
) -> Result(Option(String), String) {
  case g.ctor_name(expression), g.args(expression) {
    Some("None"), _ -> Ok(None)
    Some("Some"), [inner] ->
      g.string_value(inner)
      |> option.map(Some)
      |> option.to_result(label <> " must be Some(<string>) / None")
    _, _ -> Error(label <> " must be Some(<string>) / None")
  }
}

fn auth_opt_string_at(
  expression: glance.Expression,
  label: String,
  index: Int,
) -> Result(Option(String), String) {
  use raw <- result.try(auth_field_at(expression, label, index))
  auth_opt_string_value(raw, label)
}

fn auth_opt_value(
  expression: glance.Expression,
  label: String,
  index: Int,
  each: fn(glance.Expression) -> Result(a, String),
) -> Result(Option(a), String) {
  use raw <- result.try(auth_field_at(expression, label, index))
  case g.ctor_name(raw), g.args(raw) {
    Some("None"), _ -> Ok(None)
    Some("Some"), [inner] -> each(inner) |> result.map(Some)
    _, _ -> Error(label <> " must be Some(..) / None")
  }
}

fn auth_of(
  module: glance.Module,
  expression: glance.Expression,
) -> Result(model.Auth, String) {
  let err = fn(detail) { "auth: " <> detail }
  // 必須選択 same_email の優先検査(Article 93 [=旧 92])。欠けていれば flag を立てて読み進める。
  let #(same_email, same_email_missing) = case
    auth_field_opt(expression, "same_email", 3)
  {
    None -> #(Ok(model.Separate), True)
    Some(raw) -> {
      let resolved = resolve_auth_expr(module, raw, 2)
      case g.ctor_name(resolved) {
        Some("Separate") -> #(Ok(model.Separate), False)
        Some("Merge") -> #(Ok(model.Merge), False)
        _ -> #(Error("same_email must be Separate / Merge"), False)
      }
    }
  }
  use same_email <- result.try(result.map_error(same_email, err))
  use host <- result.try(
    auth_field_at(expression, "host", 0)
    |> result.try(fn(raw) { auth_host_of(resolve_auth_expr(module, raw, 2)) })
    |> result.map_error(err),
  )
  use cookie <- result.try(
    auth_field_at(expression, "cookie", 1)
    |> result.try(fn(raw) { auth_cookie_of(resolve_auth_expr(module, raw, 2)) })
    |> result.map_error(err),
  )
  use methods <- result.try(
    auth_field_at(expression, "methods", 2)
    |> result.try(fn(raw) {
      case resolve_auth_expr(module, raw, 2) {
        glance.List(elements: elements, rest: None, ..) ->
          list.try_map(elements, fn(item) {
            auth_method_of(module, resolve_auth_expr(module, item, 2))
          })
        _ -> Error("methods is not a List literal")
      }
    })
    |> result.map_error(err),
  )
  use phone <- result.try(
    auth_opt_value(expression, "phone", 4, fn(inner) {
      auth_phone_of(resolve_auth_expr(module, inner, 2))
    })
    |> result.map_error(err),
  )
  use mail <- result.try(
    auth_opt_value(expression, "mail", 5, fn(inner) {
      auth_mail_of(resolve_auth_expr(module, inner, 2))
    })
    |> result.map_error(err),
  )
  use human <- result.try(
    auth_opt_value(expression, "human", 6, fn(inner) {
      auth_human_of(module, resolve_auth_expr(module, inner, 2))
    })
    |> result.map_error(err),
  )
  use session_days <- result.try(
    auth_int_at(expression, "session_days", 7) |> result.map_error(err),
  )
  use clients <- result.try(
    auth_field_at(expression, "clients", 8)
    |> result.try(fn(raw) {
      case resolve_auth_expr(module, raw, 2) {
        glance.List(elements: elements, rest: None, ..) ->
          list.try_map(elements, fn(item) {
            auth_client_of(resolve_auth_expr(module, item, 2))
          })
        _ -> Error("clients is not a List literal")
      }
    })
    |> result.map_error(err),
  )
  use no_subject <- result.try(
    auth_field_at(expression, "no_subject", 9)
    |> result.try(fn(raw) {
      auth_no_subject_of(resolve_auth_expr(module, raw, 2))
    })
    |> result.map_error(err),
  )
  use names <- result.try(
    auth_field_at(expression, "names", 10)
    |> result.try(fn(raw) {
      case resolve_auth_expr(module, raw, 2) {
        glance.List(elements: elements, rest: None, ..) ->
          list.try_map(elements, fn(item) {
            auth_name_exposure_of(resolve_auth_expr(module, item, 2))
          })
        _ -> Error("names is not a List literal")
      }
    })
    |> result.map_error(err),
  )
  use brand <- result.try(
    auth_field_at(expression, "brand", 11)
    |> result.try(fn(raw) { auth_brand_of(resolve_auth_expr(module, raw, 2)) })
    |> result.map_error(err),
  )
  use texts <- result.try(
    auth_field_at(expression, "texts", 12)
    |> result.try(fn(raw) { auth_texts_of(module, raw, 2) })
    |> result.map_error(fn(detail) { "auth.texts: " <> detail }),
  )
  use security_txt <- result.try(
    auth_opt_value(expression, "security_txt", 13, fn(inner) {
      auth_security_txt_of(resolve_auth_expr(module, inner, 2))
    })
    |> result.map_error(err),
  )
  use short_tokens <- result.try(
    auth_opt_value(expression, "short_tokens", 14, fn(inner) {
      auth_short_tokens_of(resolve_auth_expr(module, inner, 2))
    })
    |> result.map_error(err),
  )
  Ok(model.Auth(
    host: host,
    cookie: cookie,
    methods: methods,
    same_email: same_email,
    same_email_missing: same_email_missing,
    phone: phone,
    mail: mail,
    human: human,
    session_days: session_days,
    clients: clients,
    no_subject: no_subject,
    names: names,
    brand: brand,
    texts: texts,
    security_txt: security_txt,
    short_tokens: short_tokens,
  ))
}

fn auth_host_of(
  expression: glance.Expression,
) -> Result(model.AuthHost, String) {
  case g.ctor_name(expression) {
    Some("OwnHost") ->
      auth_text_at(expression, "env", 0) |> result.map(model.OwnHost)
    Some("SharedHost") ->
      auth_text_at(expression, "entry", 0) |> result.map(model.SharedHost)
    _ -> Error("host must be OwnHost / SharedHost")
  }
}

fn auth_cookie_of(
  expression: glance.Expression,
) -> Result(model.AuthCookie, String) {
  case g.ctor_name(expression) {
    Some("CookieDomain") ->
      auth_text_at(expression, "env", 0) |> result.map(model.CookieDomain)
    Some("HostOnly") -> Ok(model.HostOnly)
    _ -> Error("cookie must be CookieDomain / HostOnly")
  }
}

fn default_password_policy() -> model.PasswordPolicy {
  model.PasswordPolicy(
    memory_kib: 19_456,
    iterations: 2,
    parallelism: 1,
    lock_failures: 5,
    lock_seconds: 900,
    min_length: 6,
    max_length: 256,
    require_letter_and_digit: True,
  )
}

fn auth_method_of(
  module: glance.Module,
  expression: glance.Expression,
) -> Result(model.AuthMethod, String) {
  case g.ctor_name(expression) {
    Some("Password") -> {
      use policy_expr <- result.try(auth_field_at(expression, "policy", 0))
      use policy <- result.try(auth_password_policy_of(module, policy_expr, 2))
      Ok(model.PasswordMethod(policy: policy))
    }
    Some("Google") -> Ok(model.GoogleMethod)
    Some("GitHub") -> Ok(model.GitHubMethod)
    _ -> Error("method must be Password / Google / GitHub")
  }
}

fn auth_password_policy_of(
  module: glance.Module,
  expression: glance.Expression,
  depth: Int,
) -> Result(model.PasswordPolicy, String) {
  case expression {
    glance.FieldAccess(label: "default_password", ..)
    | glance.Variable(name: "default_password", ..) ->
      Ok(default_password_policy())
    glance.RecordUpdate(record: record, fields: fields, ..) -> {
      use base <- result.try(case depth <= 0 {
        True -> Error("PasswordPolicy update depth exceeded")
        False -> auth_password_policy_of(module, record, depth - 1)
      })
      list.try_fold(fields, base, fn(acc, field) {
        case field {
          glance.RecordUpdateField(label: label, item: Some(item)) ->
            apply_password_field(acc, label, item)
          _ -> Error("PasswordPolicy record update field is invalid")
        }
      })
    }
    glance.Variable(name: name, ..) ->
      case depth > 0, g.find_constant(module, name) {
        True, Some(found) ->
          auth_password_policy_of(module, found.value, depth - 1)
        _, _ -> Error("PasswordPolicy could not resolve " <> name)
      }
    glance.Call(..) ->
      case g.ctor_name(expression) {
        Some("PasswordPolicy") -> {
          use memory_kib <- result.try(auth_int_at(expression, "memory_kib", 0))
          use iterations <- result.try(auth_int_at(expression, "iterations", 1))
          use parallelism <- result.try(auth_int_at(
            expression,
            "parallelism",
            2,
          ))
          use lock_failures <- result.try(auth_int_at(
            expression,
            "lock_failures",
            3,
          ))
          use lock_seconds <- result.try(auth_int_at(
            expression,
            "lock_seconds",
            4,
          ))
          use min_length <- result.try(auth_int_at(expression, "min_length", 5))
          use max_length <- result.try(auth_int_at(expression, "max_length", 6))
          use req <- result.try(auth_bool_at(
            expression,
            "require_letter_and_digit",
            7,
          ))
          Ok(model.PasswordPolicy(
            memory_kib: memory_kib,
            iterations: iterations,
            parallelism: parallelism,
            lock_failures: lock_failures,
            lock_seconds: lock_seconds,
            min_length: min_length,
            max_length: max_length,
            require_letter_and_digit: req,
          ))
        }
        _ -> Error("policy must be PasswordPolicy or default_password")
      }
    _ -> Error("policy must be PasswordPolicy or default_password")
  }
}

fn apply_password_field(
  policy: model.PasswordPolicy,
  label: String,
  item: glance.Expression,
) -> Result(model.PasswordPolicy, String) {
  let int_val = fn() {
    auth_int_value(item)
    |> option.to_result(label <> " is not an Int literal")
  }
  case label {
    "memory_kib" ->
      int_val()
      |> result.map(fn(v) { model.PasswordPolicy(..policy, memory_kib: v) })
    "iterations" ->
      int_val()
      |> result.map(fn(v) { model.PasswordPolicy(..policy, iterations: v) })
    "parallelism" ->
      int_val()
      |> result.map(fn(v) { model.PasswordPolicy(..policy, parallelism: v) })
    "lock_failures" ->
      int_val()
      |> result.map(fn(v) { model.PasswordPolicy(..policy, lock_failures: v) })
    "lock_seconds" ->
      int_val()
      |> result.map(fn(v) { model.PasswordPolicy(..policy, lock_seconds: v) })
    "min_length" ->
      int_val()
      |> result.map(fn(v) { model.PasswordPolicy(..policy, min_length: v) })
    "max_length" ->
      int_val()
      |> result.map(fn(v) { model.PasswordPolicy(..policy, max_length: v) })
    "require_letter_and_digit" ->
      auth_bool_value(item)
      |> result.map(fn(v) {
        model.PasswordPolicy(..policy, require_letter_and_digit: v)
      })
    _ -> Error("unknown PasswordPolicy field: " <> label)
  }
}

fn auth_phone_of(expression: glance.Expression) -> Result(model.Phone, String) {
  case g.ctor_name(expression) {
    Some("FirebasePhone") -> {
      use project_id <- result.try(auth_text_at(expression, "project_id", 0))
      use api_key <- result.try(auth_text_at(expression, "api_key", 1))
      use daily_budget <- result.try(auth_text_at(expression, "daily_budget", 2))
      use allowed_prefixes <- result.try(auth_texts_at(
        expression,
        "allowed_prefixes",
        3,
      ))
      use required <- result.try(auth_text_at(expression, "required", 4))
      use after_email <- result.try(auth_bool_at(expression, "after_email", 5))
      use test_numbers <- result.try(auth_opt_string_at(
        expression,
        "test_numbers",
        6,
      ))
      Ok(model.FirebasePhone(
        project_id: project_id,
        api_key: api_key,
        daily_budget: daily_budget,
        allowed_prefixes: allowed_prefixes,
        required: required,
        after_email: after_email,
        test_numbers: test_numbers,
      ))
    }
    _ -> Error("phone must be Some(FirebasePhone(..)) / None")
  }
}

fn auth_mail_of(expression: glance.Expression) -> Result(model.Mail, String) {
  case g.ctor_name(expression) {
    Some("Mail") -> {
      use binding <- result.try(auth_text_at(expression, "binding", 0))
      use from <- result.try(auth_text_at(expression, "from", 1))
      use daily_budget <- result.try(auth_int_at(expression, "daily_budget", 2))
      use zone <- result.try(auth_text_at(expression, "zone", 3))
      Ok(model.Mail(
        binding: binding,
        from: from,
        daily_budget: daily_budget,
        zone: zone,
      ))
    }
    _ -> Error("mail must be Some(Mail(..)) / None")
  }
}

fn every_send_gates() -> List(model.HumanGate) {
  [
    model.SignUpGate,
    model.SignInGate,
    model.ResetRequestGate,
    model.VerifyResendGate,
    model.ResetResendGate,
    model.PhoneSendGate,
    model.PhoneResendGate,
  ]
}

fn auth_human_of(
  module: glance.Module,
  expression: glance.Expression,
) -> Result(model.HumanCheck, String) {
  case g.ctor_name(expression) {
    Some("HumanCheck") -> {
      use on_raw <- result.try(auth_field_at(expression, "on", 0))
      use on <- result.try(auth_human_gates_of(module, on_raw, 2))
      use site_key <- result.try(auth_text_at(expression, "site_key", 1))
      Ok(model.HumanCheck(on: on, site_key: site_key))
    }
    _ -> Error("human must be Some(HumanCheck(..)) / None")
  }
}

fn auth_human_gates_of(
  module: glance.Module,
  expression: glance.Expression,
  depth: Int,
) -> Result(List(model.HumanGate), String) {
  case expression {
    glance.FieldAccess(label: "every_send", ..)
    | glance.Variable(name: "every_send", ..) -> Ok(every_send_gates())
    glance.List(elements: elements, rest: None, ..) ->
      list.try_map(elements, fn(item) {
        case g.ctor_name(resolve_auth_expr(module, item, 2)) {
          Some("SignUpGate") -> Ok(model.SignUpGate)
          Some("SignInGate") -> Ok(model.SignInGate)
          Some("ResetRequestGate") -> Ok(model.ResetRequestGate)
          Some("VerifyResendGate") -> Ok(model.VerifyResendGate)
          Some("ResetResendGate") -> Ok(model.ResetResendGate)
          Some("PhoneSendGate") -> Ok(model.PhoneSendGate)
          Some("PhoneResendGate") -> Ok(model.PhoneResendGate)
          _ -> Error("human.on item is not a HumanGate constructor")
        }
      })
    glance.Variable(name: name, ..) ->
      case depth > 0, g.find_constant(module, name) {
        True, Some(found) -> auth_human_gates_of(module, found.value, depth - 1)
        _, _ -> Error("human.on could not resolve " <> name)
      }
    _ -> Error("human.on must be server.every_send or a List of HumanGate")
  }
}

fn auth_client_of(
  expression: glance.Expression,
) -> Result(model.OAuthClient, String) {
  case g.ctor_name(expression) {
    Some("Dcr") -> {
      use entries <- result.try(auth_texts_at(expression, "entries", 0))
      use redirects <- result.try(auth_text_at(expression, "redirects", 1))
      Ok(model.DcrClient(entries: entries, redirects: redirects))
    }
    Some("Cimd") -> {
      use entries <- result.try(auth_texts_at(expression, "entries", 0))
      use redirects <- result.try(auth_text_at(expression, "redirects", 1))
      use refuse_domains <- result.try(auth_texts_at(
        expression,
        "refuse_domains",
        2,
      ))
      Ok(model.CimdClient(
        entries: entries,
        redirects: redirects,
        refuse_domains: refuse_domains,
      ))
    }
    Some("Static") -> {
      use id <- result.try(auth_text_at(expression, "id", 0))
      use name <- result.try(auth_text_at(expression, "name", 1))
      use redirects <- result.try(
        auth_field_at(expression, "redirects", 2)
        |> result.try(auth_static_redirects_of),
      )
      use secret <- result.try(auth_opt_string_at(expression, "secret", 3))
      use entries <- result.try(auth_texts_at(expression, "entries", 4))
      Ok(model.StaticClient(
        id: id,
        name: name,
        redirects: redirects,
        secret: secret,
        entries: entries,
      ))
    }
    Some("IdentityClient") -> {
      use path <- result.try(auth_text_at(expression, "path", 0))
      use client_id <- result.try(auth_text_at(expression, "client_id", 1))
      use client_secret <- result.try(auth_text_at(
        expression,
        "client_secret",
        2,
      ))
      use redirect_uri <- result.try(auth_text_at(expression, "redirect_uri", 3))
      Ok(model.IdentityClient(
        path: path,
        client_id: client_id,
        client_secret: client_secret,
        redirect_uri: redirect_uri,
      ))
    }
    _ -> Error("client must be Dcr / Cimd / Static / IdentityClient")
  }
}

fn auth_static_redirects_of(
  expression: glance.Expression,
) -> Result(model.StaticRedirects, String) {
  case g.ctor_name(expression) {
    Some("Loopback") -> Ok(model.LoopbackRedirects)
    Some("FromEnv") ->
      auth_text_at(expression, "env", 0) |> result.map(model.FromEnvRedirects)
    Some("RedirectUris") ->
      auth_texts_at(expression, "uris", 0)
      |> result.map(model.FixedRedirectUris)
    _ -> Error("redirects must be Loopback / FromEnv / RedirectUris")
  }
}

fn auth_no_subject_of(
  expression: glance.Expression,
) -> Result(model.NoSubject, String) {
  case g.ctor_name(expression) {
    Some("Refuse") -> Ok(model.RefuseNoSubject)
    Some("SendTo") ->
      auth_text_at(expression, "path", 0) |> result.map(model.SendToNoSubject)
    _ -> Error("no_subject must be Refuse / SendTo")
  }
}

fn auth_name_exposure_of(
  expression: glance.Expression,
) -> Result(model.NameExposure, String) {
  case g.ctor_name(expression) {
    Some("ShowLogin") -> Ok(model.ShowLogin)
    Some("ShowName") -> Ok(model.ShowName)
    Some("ShowEmail") -> Ok(model.ShowEmail)
    _ -> Error("names item must be ShowLogin / ShowName / ShowEmail")
  }
}

fn auth_brand_of(expression: glance.Expression) -> Result(model.Brand, String) {
  case g.ctor_name(expression) {
    Some("Brand") -> {
      use name <- result.try(auth_text_at(expression, "name", 0))
      use face <- result.try(auth_text_at(expression, "face", 1))
      use logo <- result.try(auth_opt_string_at(expression, "logo", 2))
      Ok(model.Brand(name: name, face: face, logo: logo))
    }
    Some("GateBrand") -> {
      use name <- result.try(auth_text_at(expression, "name", 0))
      use face <- result.try(auth_text_at(expression, "face", 1))
      use logo <- result.try(auth_opt_string_at(expression, "logo", 2))
      use css <- result.try(auth_opt_string_at(expression, "css", 3))
      Ok(model.GateBrand(name: name, face: face, logo: logo, css: css))
    }
    _ -> Error("brand must be Brand(..) / GateBrand(..)")
  }
}

fn auth_security_txt_of(
  expression: glance.Expression,
) -> Result(model.SecurityTxt, String) {
  case g.ctor_name(expression) {
    Some("SecurityTxt") -> {
      use contact <- result.try(auth_text_at(expression, "contact", 0))
      use expires <- result.try(auth_text_at(expression, "expires", 1))
      use languages <- result.try(auth_text_at(expression, "languages", 2))
      Ok(model.SecurityTxt(
        contact: contact,
        expires: expires,
        languages: languages,
      ))
    }
    _ -> Error("security_txt must be Some(SecurityTxt(..)) / None")
  }
}

fn auth_short_tokens_of(
  expression: glance.Expression,
) -> Result(model.ShortTokens, String) {
  case g.ctor_name(expression) {
    Some("ShortTokens") -> {
      use kek <- result.try(auth_text_at(expression, "kek", 0))
      use exchange <- result.try(auth_opt_value(
        expression,
        "exchange",
        1,
        auth_token_exchange_of,
      ))
      use viewer <- result.try(auth_opt_value(
        expression,
        "viewer",
        2,
        auth_viewer_token_of,
      ))
      Ok(model.ShortTokens(kek: kek, exchange: exchange, viewer: viewer))
    }
    _ -> Error("short_tokens must be Some(ShortTokens(..)) / None")
  }
}

fn auth_token_exchange_of(
  expression: glance.Expression,
) -> Result(model.TokenExchange, String) {
  case g.ctor_name(expression) {
    Some("TokenExchange") -> {
      use typ <- result.try(auth_text_at(expression, "typ", 0))
      use ttl_seconds <- result.try(auth_int_at(expression, "ttl_seconds", 1))
      use actor <- result.try(auth_text_at(expression, "actor", 2))
      use audience <- result.try(
        auth_field_at(expression, "audience", 3)
        |> result.try(auth_audience_of),
      )
      Ok(model.TokenExchange(
        typ: typ,
        ttl_seconds: ttl_seconds,
        actor: actor,
        audience: audience,
      ))
    }
    _ -> Error("exchange must be Some(TokenExchange(..)) / None")
  }
}

fn auth_audience_of(
  expression: glance.Expression,
) -> Result(model.AudiencePattern, String) {
  case g.ctor_name(expression) {
    Some("HttpsSubdomain") -> {
      use domain_env <- result.try(auth_text_at(expression, "domain_env", 0))
      use label <- result.try(
        auth_field_at(expression, "label", 1)
        |> result.try(auth_subdomain_shape_of),
      )
      Ok(model.HttpsSubdomain(domain_env: domain_env, label: label))
    }
    Some("HttpsHostFromEnv") ->
      auth_text_at(expression, "host_env", 0)
      |> result.map(model.HttpsHostFromEnv)
    _ -> Error("audience must be HttpsSubdomain / HttpsHostFromEnv")
  }
}

fn auth_subdomain_shape_of(
  expression: glance.Expression,
) -> Result(model.SubdomainShape, String) {
  case g.ctor_name(expression) {
    Some("DnsLabel") -> Ok(model.DnsLabel)
    Some("LowerAlnum") ->
      auth_int_at(expression, "length", 0) |> result.map(model.LowerAlnum)
    _ -> Error("label must be DnsLabel / LowerAlnum")
  }
}

fn auth_viewer_token_of(
  expression: glance.Expression,
) -> Result(model.ViewerToken, String) {
  case g.ctor_name(expression) {
    Some("ViewerToken") -> {
      use domain_env <- result.try(auth_text_at(expression, "domain_env", 0))
      use callback_path <- result.try(auth_text_at(
        expression,
        "callback_path",
        1,
      ))
      use typ <- result.try(auth_text_at(expression, "typ", 2))
      use ttl_seconds <- result.try(auth_int_at(expression, "ttl_seconds", 3))
      Ok(model.ViewerToken(
        domain_env: domain_env,
        callback_path: callback_path,
        typ: typ,
        ttl_seconds: ttl_seconds,
      ))
    }
    _ -> Error("viewer must be Some(ViewerToken(..)) / None")
  }
}

const texts_error =
  "write auth_text.ja or Texts(..auth_text.ja, ..) with literal fields"

fn auth_texts_of(
  module: glance.Module,
  expression: glance.Expression,
  depth: Int,
) -> Result(auth_text.Texts, String) {
  case expression {
    glance.FieldAccess(label: "ja", ..) | glance.Variable(name: "ja", ..) ->
      Ok(auth_text.ja)
    glance.RecordUpdate(record: record, fields: fields, ..) -> {
      use base <- result.try(case depth <= 0 {
        True -> Error(texts_error)
        False -> auth_texts_of(module, record, depth - 1)
      })
      list.try_fold(fields, base, fn(acc, field) {
        case field {
          glance.RecordUpdateField(label: label, item: Some(item)) ->
            apply_texts_field(acc, label, item)
          _ -> Error(texts_error)
        }
      })
    }
    glance.Variable(name: name, ..) ->
      case depth > 0, g.find_constant(module, name) {
        True, Some(found) -> auth_texts_of(module, found.value, depth - 1)
        _, _ -> Error(texts_error)
      }
    glance.Call(arguments: arguments, ..) ->
      case g.ctor_name(expression) {
        Some("Texts") -> {
          let labels =
            list.filter_map(arguments, fn(field) {
              case field {
                glance.LabelledField(label: label, item: item, ..) ->
                  Ok(#(label, item))
                _ -> Error(Nil)
              }
            })
          case list.length(labels) == list.length(arguments) {
            True ->
              list.try_fold(labels, auth_text.ja, fn(acc, pair) {
                apply_texts_field(acc, pair.0, pair.1)
              })
            False -> Error(texts_error)
          }
        }
        _ -> Error(texts_error)
      }
    _ -> Error(texts_error)
  }
}

fn decode_gleam_string(raw: String) -> Result(String, String) {
  decode_gleam_chars(string.to_graphemes(raw), [])
}

fn decode_gleam_chars(
  chars: List(String),
  acc: List(String),
) -> Result(String, String) {
  case chars {
    [] -> Ok(acc |> list.reverse |> string.concat)
    ["\\", "n", ..rest] -> decode_gleam_chars(rest, ["\n", ..acc])
    ["\\", "r", ..rest] -> decode_gleam_chars(rest, ["\r", ..acc])
    ["\\", "t", ..rest] -> decode_gleam_chars(rest, ["\t", ..acc])
    ["\\", "f", ..rest] -> decode_gleam_chars(rest, ["\f", ..acc])
    ["\\", "e", ..rest] -> decode_gleam_chars(rest, ["\u{001b}", ..acc])
    ["\\", "\"", ..rest] -> decode_gleam_chars(rest, ["\"", ..acc])
    ["\\", "\\", ..rest] -> decode_gleam_chars(rest, ["\\", ..acc])
    ["\\", "u", "{", ..rest] ->
      case string.split_once(string.concat(rest), "}") {
        Ok(#(hex, after)) ->
          case int.base_parse(hex, 16) {
            Ok(code) ->
              case string.utf_codepoint(code) {
                Ok(cp) ->
                  decode_gleam_chars(string.to_graphemes(after), [
                    string.from_utf_codepoints([cp]),
                    ..acc
                  ])
                Error(_) -> Error("invalid unicode escape \\u{" <> hex <> "}")
              }
            Error(_) -> Error("invalid unicode escape \\u{" <> hex <> "}")
          }
        Error(_) -> Error("unterminated unicode escape")
      }
    ["\\", other, ..] -> Error("unsupported string escape \\" <> other)
    ["\\"] -> Error("trailing backslash in string literal")
    [ch, ..rest] -> decode_gleam_chars(rest, [ch, ..acc])
  }
}

fn decoded_string_value(
  expression: glance.Expression,
  label: String,
) -> Result(String, String) {
  case g.string_value(expression) {
    Some(raw) -> decode_gleam_string(raw)
    None -> Error(label <> " is not a String literal")
  }
}

fn decoded_opt_string_value(
  expression: glance.Expression,
  label: String,
) -> Result(Option(String), String) {
  case g.ctor_name(expression), g.args(expression) {
    Some("None"), _ -> Ok(None)
    Some("Some"), [inner] ->
      decoded_string_value(inner, label) |> result.map(Some)
    _, _ -> Error(label <> " must be Some(<string>) / None")
  }
}

fn auth_pairs_value(
  expression: glance.Expression,
  label: String,
) -> Result(List(#(String, String)), String) {
  case expression {
    glance.List(elements: elements, rest: None, ..) ->
      list.try_map(elements, fn(item) {
        case item {
          glance.Tuple(elements: [left, right], ..) -> {
            use a <- result.try(decoded_string_value(left, label))
            use b <- result.try(decoded_string_value(right, label))
            Ok(#(a, b))
          }
          _ -> Error(label <> ": an item is not a 2-tuple")
        }
      })
    _ -> Error(label <> " is not a List literal")
  }
}

fn auth_reasons_value(
  expression: glance.Expression,
) -> Result(List(auth_text.ReasonBanner), String) {
  case expression {
    glance.List(elements: elements, rest: None, ..) ->
      list.try_map(elements, fn(item) {
        case g.ctor_name(item) {
          Some("ReasonBanner") -> {
            use key_expr <- result.try(auth_field_at(item, "key", 0))
            use key <- result.try(decoded_string_value(key_expr, "key"))
            use msg_expr <- result.try(auth_field_at(item, "message", 1))
            use message <- result.try(decoded_string_value(msg_expr, "message"))
            use hide_expr <- result.try(auth_field_at(item, "hide_links", 2))
            use hide_links <- result.try(case hide_expr {
              glance.List(elements: els, rest: None, ..) ->
                list.try_map(els, fn(el) {
                  decoded_string_value(el, "hide_links")
                })
              _ -> Error("hide_links is not a List literal")
            })
            Ok(auth_text.ReasonBanner(
              key: key,
              message: message,
              hide_links: hide_links,
            ))
          }
          _ -> Error("reasons item must be ReasonBanner(..)")
        }
      })
    _ -> Error("reasons is not a List literal")
  }
}

fn apply_texts_field(
  texts: auth_text.Texts,
  label: String,
  item: glance.Expression,
) -> Result(auth_text.Texts, String) {
  let str = fn() { decoded_string_value(item, label) }
  case label {
    "lang" -> str() |> result.map(fn(v) { auth_text.Texts(..texts, lang: v) })
    "sign_up_title" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, sign_up_title: v) })
    "sign_up_submit" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, sign_up_submit: v) })
    "sign_up_to_sign_in" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, sign_up_to_sign_in: v) })
    "sign_in_title" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, sign_in_title: v) })
    "sign_in_submit" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, sign_in_submit: v) })
    "sign_in_to_sign_up" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, sign_in_to_sign_up: v) })
    "sign_in_to_reset" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, sign_in_to_reset: v) })
    "sign_in_lead" ->
      decoded_opt_string_value(item, label)
      |> result.map(fn(v) { auth_text.Texts(..texts, sign_in_lead: v) })
    "viewer_sign_in_lead" ->
      decoded_opt_string_value(item, label)
      |> result.map(fn(v) { auth_text.Texts(..texts, viewer_sign_in_lead: v) })
    "sign_in_with_google" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, sign_in_with_google: v) })
    "sign_in_with_github" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, sign_in_with_github: v) })
    "sign_out_title" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, sign_out_title: v) })
    "sign_out_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, sign_out_submit: v) })
    "verify_title" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, verify_title: v) })
    "verify_lead" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, verify_lead: v) })
    "verify_submit" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, verify_submit: v) })
    "resend_submit" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, resend_submit: v) })
    "reset_request_title" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_request_title: v) })
    "reset_request_lead" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_request_lead: v) })
    "reset_request_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_request_submit: v) })
    "reset_code_title" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_code_title: v) })
    "reset_code_lead" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_code_lead: v) })
    "reset_code_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_code_submit: v) })
    "reset_code_to_request" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_code_to_request: v) })
    "reset_password_title" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_password_title: v) })
    "reset_password_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, reset_password_submit: v) })
    "change_password_title" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, change_password_title: v) })
    "change_password_submit" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, change_password_submit: v)
      })
    "change_password_done" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, change_password_done: v) })
    "back_to_sign_in" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, back_to_sign_in: v) })
    "back_to_app" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, back_to_app: v) })
    "phone_title" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, phone_title: v) })
    "phone_lead" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, phone_lead: v) })
    "phone_submit" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, phone_submit: v) })
    "phone_sms_note" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, phone_sms_note: v) })
    "phone_verify_lead" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, phone_verify_lead: v) })
    "phone_verify_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, phone_verify_submit: v) })
    "phone_back_to_input" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, phone_back_to_input: v) })
    "recaptcha_legal_html" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, recaptcha_legal_html: v) })
    "mail_stop_title" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, mail_stop_title: v) })
    "mail_stop_lead" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, mail_stop_lead: v) })
    "mail_stop_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, mail_stop_submit: v) })
    "mail_stop_done" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, mail_stop_done: v) })
    "link_title" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, link_title: v) })
    "link_google_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, link_google_submit: v) })
    "link_github_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, link_github_submit: v) })
    "unlink_google_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, unlink_google_submit: v) })
    "unlink_github_submit" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, unlink_github_submit: v) })
    "link_fresh_required_title" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, link_fresh_required_title: v)
      })
    "link_fresh_required_message" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, link_fresh_required_message: v)
      })
    "link_retry_title" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, link_retry_title: v) })
    "link_retry_message" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, link_retry_message: v) })
    "consent_title" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, consent_title: v) })
    "consent_lead" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, consent_lead: v) })
    "consent_subject_label" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, consent_subject_label: v) })
    "consent_choose_below" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, consent_choose_below: v) })
    "consent_default_can" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, consent_default_can: v) })
    "consent_loopback_warning" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, consent_loopback_warning: v)
      })
    "consent_revoke_note" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, consent_revoke_note: v) })
    "consent_unfamiliar_note" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, consent_unfamiliar_note: v)
      })
    "consent_allow_one" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, consent_allow_one: v) })
    "consent_allow_as" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, consent_allow_as: v) })
    "consent_deny" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, consent_deny: v) })
    "consent_refused_title" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, consent_refused_title: v) })
    "consent_no_subject_message" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, consent_no_subject_message: v)
      })
    "consent_bad_client_message" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, consent_bad_client_message: v)
      })
    "consent_switch_account" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, consent_switch_account: v)
      })
    "access_refused_title" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, access_refused_title: v) })
    "access_bad_entry_message" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, access_bad_entry_message: v)
      })
    "viewer_bad_entry_message" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, viewer_bad_entry_message: v)
      })
    "email_label" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, email_label: v) })
    "password_label" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, password_label: v) })
    "new_password_label" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, new_password_label: v) })
    "old_password_label" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, old_password_label: v) })
    "password_hint" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, password_hint: v) })
    "code_label" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, code_label: v) })
    "phone_label" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, phone_label: v) })
    "sending_title" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, sending_title: v) })
    "sending_sms_note" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, sending_sms_note: v) })
    "notice_password_reset" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, notice_password_reset: v) })
    "notice_code_resent" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, notice_code_resent: v) })
    "notice_linked" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, notice_linked: v) })
    "notice_unlinked" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, notice_unlinked: v) })
    "footer_note" ->
      decoded_opt_string_value(item, label)
      |> result.map(fn(v) { auth_text.Texts(..texts, footer_note: v) })
    "entry_labels" ->
      auth_pairs_value(item, label)
      |> result.map(fn(v) { auth_text.Texts(..texts, entry_labels: v) })
    "entry_capabilities" ->
      auth_pairs_value(item, label)
      |> result.map(fn(v) { auth_text.Texts(..texts, entry_capabilities: v) })
    "subject_labels" ->
      auth_pairs_value(item, label)
      |> result.map(fn(v) { auth_text.Texts(..texts, subject_labels: v) })
    "reasons" ->
      auth_reasons_value(item)
      |> result.map(fn(v) { auth_text.Texts(..texts, reasons: v) })
    "error_human_check" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_human_check: v) })
    "error_phone_format" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_phone_format: v) })
    "error_email_format" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_email_format: v) })
    "error_password_length" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_password_length: v) })
    "error_password_weak" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_password_weak: v) })
    "error_code_format" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_code_format: v) })
    "error_ticket_expired" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_ticket_expired: v) })
    "error_phone_ticket_expired" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_phone_ticket_expired: v)
      })
    "error_reset_code_or_ticket" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_reset_code_or_ticket: v)
      })
    "error_reset_ticket_expired" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_reset_ticket_expired: v)
      })
    "error_invalid_argument" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_invalid_argument: v)
      })
    "error_email_taken_prefix" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_email_taken_prefix: v)
      })
    "error_email_taken_link" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_email_taken_link: v)
      })
    "error_too_many_codes_bound" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_too_many_codes_bound: v)
      })
    "error_too_many_codes_prefix" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_too_many_codes_prefix: v)
      })
    "error_too_many_codes_link" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_too_many_codes_link: v)
      })
    "error_phone_too_many_codes" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_phone_too_many_codes: v)
      })
    "error_too_many_requests" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_too_many_requests: v)
      })
    "error_invalid_credentials" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_invalid_credentials: v)
      })
    "error_forbidden" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_forbidden: v) })
    "error_invalid_code" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_invalid_code: v) })
    "error_not_found" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_not_found: v) })
    "error_phone_taken" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_phone_taken: v) })
    "error_account_disabled" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_account_disabled: v)
      })
    "error_upstream_retry" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_upstream_retry: v) })
    "error_upstream_failed" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_upstream_failed: v) })
    "error_identity_taken" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_identity_taken: v) })
    "error_last_credential" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_last_credential: v) })
    "error_password_changed_pending" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_password_changed_pending: v)
      })
    "error_unavailable_title" ->
      str()
      |> result.map(fn(v) {
        auth_text.Texts(..texts, error_unavailable_title: v)
      })
    "error_unavailable" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, error_unavailable: v) })
    "code_mail_subject" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, code_mail_subject: v) })
    "code_mail_body" ->
      str() |> result.map(fn(v) { auth_text.Texts(..texts, code_mail_body: v) })
    "mail_stop_footer" ->
      str()
      |> result.map(fn(v) { auth_text.Texts(..texts, mail_stop_footer: v) })
    _ -> Error("unknown Texts field: " <> label)
  }
}

// ── 0.16.0 の語(便 D0)──────────────────────────────────────────────────────

fn target_of(expression: glance.Expression) -> Result(model.Target, String) {
  case g.ctor_name(expression) {
    Some("Workers") -> Ok(model.WorkersTarget)
    Some("Lambda") -> {
      use faces <- result.try(case g.labelled(expression, "faces") {
        Some(glance.List(elements: elements, rest: None, ..)) ->
          list.try_map(elements, face_entry_of)
        _ -> Error("Lambda.faces is not a List literal")
      })
      Ok(model.LambdaTarget(faces: faces))
    }
    _ -> Error("an item that is not Workers / Lambda")
  }
}

fn face_entry_of(
  expression: glance.Expression,
) -> Result(model.FaceEntry, String) {
  case g.ctor_name(expression) {
    Some("FaceEntry") -> {
      use face <- result.try(text(expression, "face"))
      use module <- result.try(text(expression, "module"))
      Ok(model.FaceEntry(face: face, module: module))
    }
    _ -> Error("an item that is not FaceEntry")
  }
}

fn manual_verb_of(
  expression: glance.Expression,
) -> Result(model.ManualVerb, String) {
  case g.ctor_name(expression) {
    Some("ManualVerb") -> {
      use service <- result.try(text(expression, "service"))
      use name <- result.try(text(expression, "name"))
      use query <- result.try(text(expression, "query"))
      use args <- result.try(pairs(expression, "args"))
      use lock <- result.try(boolean(expression, "lock"))
      use checks <- result.try(texts(expression, "checks"))
      Ok(model.ManualVerb(
        service: service,
        name: name,
        query: query,
        args: args,
        lock: lock,
        checks: checks,
      ))
    }
    _ -> Error("an item that is not ManualVerb")
  }
}

fn wake_of(expression: glance.Expression) -> Result(model.Wake, String) {
  case g.ctor_name(expression) {
    Some("Wake") -> {
      use service <- result.try(text(expression, "service"))
      use query <- result.try(text(expression, "query"))
      Ok(model.Wake(service: service, query: query))
    }
    _ -> Error("an item that is not Wake")
  }
}

fn quota_of(expression: glance.Expression) -> Result(model.Quota, String) {
  case g.ctor_name(expression) {
    Some("Quota") -> {
      use name <- result.try(text(expression, "name"))
      use services <- result.try(texts(expression, "services"))
      use party <- result.try(integer(expression, "party"))
      use browser <- result.try(integer(expression, "browser"))
      use zone <- result.try(text(expression, "zone"))
      Ok(model.Quota(
        name: name,
        services: services,
        party: party,
        browser: browser,
        zone: zone,
      ))
    }
    _ -> Error("an item that is not Quota")
  }
}

fn before_of(expression: glance.Expression) -> Result(String, String) {
  case g.ctor_name(expression) {
    Some("Before") -> text(expression, "hook")
    _ -> Error("an item that is not Before")
  }
}

fn challenge_of(
  expression: glance.Expression,
) -> Result(model.Challenge, String) {
  case g.ctor_name(expression) {
    Some("Challenge") -> {
      use field <- result.try(text(expression, "field"))
      use secret <- result.try(text(expression, "secret"))
      use provider <- result.try(text(expression, "provider"))
      Ok(model.Challenge(field: field, secret: secret, provider: provider))
    }
    _ -> Error("not a Challenge")
  }
}

fn system_of(expression: glance.Expression) -> Result(model.System, String) {
  case g.ctor_name(expression) {
    Some("System") -> {
      use name <- result.try(text(expression, "name"))
      use methods <- result.try(case g.labelled(expression, "methods") {
        Some(glance.List(elements: elements, rest: None, ..)) ->
          list.try_map(elements, fn(item) {
            case g.ctor_name(item) {
              Some("SystemMethod") -> {
                use method <- result.try(text(item, "name"))
                use service <- result.try(text(item, "service"))
                use fields <- result.try(texts(item, "fields"))
                Ok(model.SystemMethod(
                  name: method,
                  service: service,
                  fields: fields,
                ))
              }
              _ -> Error("an item that is not SystemMethod")
            }
          })
        _ -> Error("methods is not a List literal")
      })
      Ok(model.System(name: name, methods: methods))
    }
    _ -> Error("an item that is not System")
  }
}

fn blobs_of(expression: glance.Expression) -> Result(model.Blobs, String) {
  case g.ctor_name(expression) {
    Some("Blobs") -> {
      use store <- result.try(text(expression, "store"))
      use record_party <- result.try(boolean(expression, "record_party"))
      use orphan_hours <- result.try(integer(expression, "orphan_hours"))
      use reclaim <- result.try(boolean(expression, "reclaim"))
      use access <- result.try(case g.labelled(expression, "access") {
        Some(glance.List(elements: elements, rest: None, ..)) ->
          list.try_map(elements, fn(item) {
            case g.ctor_name(item) {
              Some("BlobAccess") -> {
                use kind <- result.try(text(item, "kind"))
                use service <- result.try(text(item, "service"))
                use fields <- result.try(texts(item, "fields"))
                Ok(model.BlobAccess(
                  kind: kind,
                  service: service,
                  fields: fields,
                ))
              }
              _ -> Error("an item that is not BlobAccess")
            }
          })
        _ -> Error("access is not a List literal")
      })
      Ok(model.Blobs(
        store: store,
        record_party: record_party,
        orphan_hours: orphan_hours,
        reclaim: reclaim,
        access: access,
      ))
    }
    _ -> Error("not a Blobs")
  }
}

fn edge_of(expression: glance.Expression) -> Result(model.Edge, String) {
  case g.ctor_name(expression) {
    Some("Edge") -> {
      use images <- result.try(case g.labelled(expression, "images") {
        Some(item) ->
          case g.ctor_name(item), g.args(item) {
            Some("None"), _ -> Ok(None)
            Some("Some"), [inner] ->
              g.string_value(inner)
              |> option.map(Some)
              |> option.to_result("images must be Some(<string>) / None")
            _, _ -> Error("images must be Some(<string>) / None")
          }
        None -> Error("images is missing")
      })
      use cache <- result.try(case g.labelled(expression, "cache") {
        Some(item) ->
          case g.ctor_name(item), g.args(item) {
            Some("None"), _ -> Ok(None)
            Some("Some"), [inner] ->
              case g.ctor_name(inner) {
                Some("EdgeCache") -> {
                  use env <- result.try(text(inner, "env"))
                  use seconds <- result.try(integer(inner, "seconds"))
                  Ok(Some(model.EdgeCache(env: env, seconds: seconds)))
                }
                _ -> Error("cache must be Some(EdgeCache(..)) / None")
              }
            _, _ -> Error("cache must be Some(EdgeCache(..)) / None")
          }
        None -> Error("cache is missing")
      })
      Ok(model.Edge(images: images, cache: cache))
    }
    _ -> Error("not an Edge")
  }
}

fn seal_of(expression: glance.Expression) -> Result(model.Seal, String) {
  case g.ctor_name(expression) {
    Some("Seal") -> {
      use name <- result.try(text(expression, "name"))
      use kek <- result.try(text(expression, "kek"))
      use previous <- result.try(case g.labelled(expression, "previous") {
        Some(item) ->
          case g.ctor_name(item), g.args(item) {
            Some("None"), _ -> Ok(None)
            Some("Some"), [inner] ->
              g.string_value(inner)
              |> option.map(Some)
              |> option.to_result("previous must be Some(<string>) / None")
            _, _ -> Error("previous must be Some(<string>) / None")
          }
        None -> Error("previous is missing")
      })
      use dek <- result.try(case g.labelled(expression, "dek") {
        Some(item) ->
          case g.ctor_name(item) {
            Some("PerOwner") -> {
              use entity <- result.try(text(item, "entity"))
              Ok(model.PerOwner(entity: entity))
            }
            _ -> Error("dek must be PerOwner")
          }
        None -> Error("dek is missing")
      })
      Ok(model.Seal(name: name, kek: kek, previous: previous, dek: dek))
    }
    _ -> Error("an item that is not Seal")
  }
}

fn failure_of(expression: glance.Expression) -> Result(model.Failure, String) {
  case g.ctor_name(expression) {
    Some("Status") -> {
      use code <- result.try(text(expression, "code"))
      use status <- result.try(integer(expression, "status"))
      Ok(model.StatusFailure(code: code, status: status))
    }
    Some("ServiceStatus") -> {
      use service <- result.try(text(expression, "service"))
      use code <- result.try(text(expression, "code"))
      use status <- result.try(integer(expression, "status"))
      Ok(model.ServiceStatusFailure(
        service: service,
        code: code,
        status: status,
      ))
    }
    Some("Constraint") -> {
      use name <- result.try(text(expression, "name"))
      use code <- result.try(text(expression, "code"))
      Ok(model.ConstraintFailure(name: name, code: code))
    }
    _ -> Error("an item that is not Status / ServiceStatus / Constraint")
  }
}

fn intake_of(expression: glance.Expression) -> Result(model.Intake, String) {
  case g.ctor_name(expression) {
    Some("EmptyIsNone") -> {
      use service <- result.try(text(expression, "service"))
      Ok(model.EmptyIsNone(service: service))
    }
    Some("Idempotent") -> {
      use service <- result.try(text(expression, "service"))
      use enabled <- result.try(boolean(expression, "enabled"))
      Ok(model.Idempotent(service: service, enabled: enabled))
    }
    Some("Origins") -> {
      use entry <- result.try(text(expression, "entry"))
      use env <- result.try(text(expression, "env"))
      Ok(model.Origins(entry: entry, env: env))
    }
    _ -> Error("an item that is not EmptyIsNone / Idempotent / Origins")
  }
}

fn pairs(
  expression: glance.Expression,
  label: String,
) -> Result(List(#(String, String)), String) {
  case g.labelled(expression, label) {
    Some(glance.List(elements: elements, rest: None, ..)) ->
      list.try_map(elements, fn(item) {
        case item {
          glance.Tuple(elements: [left, right], ..) ->
            case g.string_value(left), g.string_value(right) {
              Some(a), Some(b) -> Ok(#(a, b))
              _, _ -> Error(label <> ": a tuple is not of String literals")
            }
          _ -> Error(label <> ": an item is not a 2-tuple")
        }
      })
    _ -> Error(label <> " is not a List literal")
  }
}

fn integer(
  expression: glance.Expression,
  label: String,
) -> Result(Int, String) {
  case g.labelled(expression, label) {
    Some(value) ->
      g.int_value(value)
      |> option.then(fn(found) { option.from_result(int.parse(found)) })
      |> option.to_result(label <> " is not an Int literal")
    None -> Error(label <> " is missing")
  }
}

fn text(
  expression: glance.Expression,
  label: String,
) -> Result(String, String) {
  case g.labelled(expression, label) {
    Some(value) ->
      g.string_value(value)
      |> option.to_result(label <> " is not a String literal")
    None -> Error(label <> " is missing")
  }
}

fn texts(
  expression: glance.Expression,
  label: String,
) -> Result(List(String), String) {
  case g.labelled(expression, label) {
    Some(glance.List(elements: elements, rest: None, ..)) ->
      list.try_map(elements, fn(item) {
        g.string_value(item)
        |> option.to_result(label <> ": an item is not a String literal")
      })
    _ -> Error(label <> " is not a List literal")
  }
}

fn constructor(
  expression: glance.Expression,
  label: String,
) -> Result(String, String) {
  case g.labelled(expression, label) {
    Some(value) ->
      g.ctor_name(value)
      |> option.to_result(label <> ": cannot read the constructor")
    None -> Error(label <> " is missing")
  }
}

fn method(expression: glance.Expression) -> Result(String, String) {
  use name <- result.try(constructor(expression, "method"))
  case name {
    "Get" | "Post" | "Put" | "Delete" -> Ok(string.uppercase(name))
    _ -> Error("method is not Get / Post / Put / Delete: " <> name)
  }
}

fn credential(expression: glance.Expression) -> Result(String, String) {
  use name <- result.try(constructor(expression, "credential"))
  case name {
    "Session" -> Ok("session")
    "ApiKey" -> Ok("api_key")
    _ -> Error("credential is not Session / ApiKey: " <> name)
  }
}

fn who(expression: glance.Expression) -> Result(String, String) {
  use name <- result.try(constructor(expression, "who"))
  case name {
    "Anyone" -> Ok("anyone")
    "Party" -> Ok("party")
    _ -> Error("who is not Anyone / Party: " <> name)
  }
}

fn boolean(
  expression: glance.Expression,
  label: String,
) -> Result(Bool, String) {
  use name <- result.try(constructor(expression, label))
  case name {
    "True" -> Ok(True)
    "False" -> Ok(False)
    _ -> Error(label <> " is not True / False")
  }
}

/// 名が Service / attached に無い行、同じ Service の上書きが 2 行ある、を exit 4 で名指しする。
pub fn notes(app: model.App) -> List(stop.Note) {
  let services = list.map(app.services, fn(service) { service.module })
  let attached = list.map(app.attached, fn(route) { naming.snake(route.name) })
  let route_names =
    list.map(app.server.routes, fn(route) {
      case route {
        model.OverrideRoute(service: name, ..) -> name
        model.InternalRoute(service: name) -> name
      }
    })
  let unknown_routes =
    route_names
    |> list.filter(fn(name) { !list.contains(services, name) })
    |> list.map(fn(name) { "routes: no such Service: " <> name })
  let duplicate_routes =
    route_names
    |> list.filter(fn(name) {
      list.length(list.filter(route_names, fn(other) { other == name })) > 1
    })
    |> list.unique
    |> list.map(fn(name) { "routes: the same Service in 2 rows: " <> name })
  let unknown_aliases =
    list.filter_map(app.server.aliases, fn(alias) {
      case alias {
        model.ServiceAlias(name: name, service: service, ..) ->
          case list.contains(services, service) {
            True -> Error(Nil)
            False -> Ok("aliases " <> name <> ": no such Service: " <> service)
          }
        model.AttachedAlias(name: name, attached: target, ..) ->
          case list.contains(attached, target) {
            True -> Error(Nil)
            False -> Ok("aliases " <> name <> ": no such attached: " <> target)
          }
      }
    })
  let hook_names = list.map(app.server.hooks, fn(hook) { hook.name })
  let unknown_jobs =
    list.flat_map(app.server.cron, fn(cron) {
      list.filter_map(cron.jobs, fn(job) {
        let #(service, hook) = case job {
          model.EachDue(service: service, ..)
          | model.WindowedJob(service: service, ..) -> #(Some(service), None)
          model.HookedJob(service: service, hook: hook) -> #(
            Some(service),
            Some(hook),
          )
          // 鍵の替えは Service を呼ばない。`seal` の照合は第 84 条(`emit/seals.gleam`)
          model.RekeyJob(..) -> #(None, None)
        }
        case service {
          None -> Error(Nil)
          Some(service) ->
            case list.contains(services, service), hook {
              False, _ ->
                Ok("cron " <> cron.schedule <> ": no such Service: " <> service)
              True, Some(name) ->
                case list.contains(hook_names, name) {
                  True -> Error(Nil)
                  False ->
                    Ok(
                      "cron "
                      <> cron.schedule
                      <> ": the hook is not in hooks: "
                      <> name,
                    )
                }
              True, None -> Error(Nil)
            }
        }
      })
    })
  let unknown_storage =
    list.filter_map(app.server.storage, fn(row) {
      let #(entity, property) = storage_target(row)
      case list.find(app.entities, fn(found) { found.module == entity }) {
        Error(_) -> Ok("storage: no such Entity: " <> entity)
        Ok(found) ->
          case property {
            Some(name) ->
              case list.any(found.props, fn(prop) { prop.name == name }) {
                True -> Error(Nil)
                False ->
                  Ok("storage " <> entity <> ": no such Property: " <> name)
              }
            None -> Error(Nil)
          }
      }
    })
  let storage_conflicts = storage_notes(app)
  let unknown_reads =
    list.flat_map(app.server.reads, fn(read) {
      let label = "reads " <> read.service <> "/" <> read.query
      list.flatten([
        case list.contains(services, read.service) {
          True -> []
          False -> [label <> ": no such Service"]
        },
        case list.contains(hook_names, read.hook) {
          True -> []
          False -> [label <> ": the hook is not in hooks: " <> read.hook]
        },
        case
          list.find(app.services, fn(service) { service.module == read.service })
        {
          Ok(service) ->
            case list.any(service.queries, fn(q) { q.name == read.query }) {
              True -> [label <> " has the same name as a query of the Service"]
              False -> []
            }
          Error(_) -> []
        },
      ])
    })
  let unknown_roots =
    list.filter_map(app.server.roots, fn(shape) {
      case list.contains(services, shape.service) {
        True -> Error(Nil)
        False -> Ok("roots: no such Service: " <> shape.service)
      }
    })
  let unknown_roles =
    list.filter_map(app.server.attached_roles, fn(row) {
      case list.contains(attached, row.attached) {
        False -> Ok("attached_roles: no such attached: " <> row.attached)
        True -> Error(Nil)
      }
    })
  let unknown_subject_free =
    list.filter_map(app.server.subject_free, fn(name) {
      case list.contains(services, name) {
        True -> Error(Nil)
        False -> Ok("subject_free: no such Service: " <> name)
      }
    })
  list.flatten([
    unknown_subject_free,
    unknown_roles,
    unknown_roots,
    unknown_reads,
    unknown_routes,
    duplicate_routes,
    unknown_aliases,
    unknown_jobs,
    unknown_storage,
    storage_conflicts,
  ])
  |> list.map(fn(text) {
    stop.Note(class: stop.Conflict, text: "server.gleam: " <> text)
  })
  |> list.append(pending_notes(app))
}

/// 第 67 条 面は数える口の Service を呼ばない(exit 4、0.16.0 B9 ── B13 のゲート 2 の P1-2):どこかの面の門の `pageview` が
/// `ToService` で指す Service を、面(`faces` の名と、その面の Page・Layout・Block・Widget・Component が使う Service の名)が読み・書きで
/// 呼んでいる。数える口の Service は受け口(`<prefix>/_yumemi/pageviews`)だけが呼び、runtime の route の表に無い ── 面の api の
/// route は生成を通っても実行時に 404 になる。route の宣言の側は第 66 条(`emit/http.gleam`)が止める。
pub fn counted_call_notes(
  app: model.App,
  faces: List(#(String, List(String))),
) -> List(stop.Note) {
  let counted =
    app.server.counted
    |> list.filter_map(fn(counted) {
      case counted.sink {
        model.ServiceSink(service) -> Ok(#(counted.face, naming.snake(service)))
        _ -> Error(Nil)
      }
    })
  faces
  |> list.flat_map(fn(face) {
    let #(name, used) = face
    let used = list.map(used, naming.snake)
    counted
    |> list.filter(fn(row) { list.contains(used, row.1) })
    |> list.map(fn(row) {
      stop.Note(
        class: stop.Conflict,
        text: name
          <> ": the face calls "
          <> row.1
          <> ", the counting sink Service of the gate's pageview ("
          <> row.0
          <> "), which has no api route (404 at run time) (article 67) — do not call it from a face; only the pageview endpoint calls a counting sink Service",
      )
    })
  })
  |> list.unique
}

/// 0.16.0 の語のうち、宣言の型と読みだけが入り、生成がまだ入っていないもの(便 D0)。宣言したアプリは exit 1 で止め、
/// 語と、生成が入る便の名(design.v0「便の割り ── yumemi 0.16.0 の便」)を名指しする ── 黙って通すと、宣言が何も起こさない。
/// 語の便が生成を入れたら、その語の行をここから外す。
pub fn pending_notes(_app: model.App) -> List(stop.Note) {
  // 0.16.0 の語は全部生成に入った(最後は B12b の Rekey と C8 の FaceEntry)。次の版で生成しない語を足すときの置き場
  []
  |> list.filter_map(fn(row) {
    let #(declared, word, flight) = row
    case declared {
      True -> Ok(pending_note("server.gleam: " <> word, flight))
      False -> Error(Nil)
    }
  })
}

/// 「生成器の不足:0.16.0 の便 <名> で入る」の 1 行(exit 1)。`where` は宣言の置き場と語。要件の `Challenged` も使う。
pub fn pending_note(where: String, flight: String) -> stop.Note {
  stop.Note(
    class: stop.NotImplemented,
    text: where
      <> ": the generator cannot write it yet; it comes in 0.16.0 flight "
      <> flight,
  )
}

/// `InSchema`・`Derived`(0.14.5)と `ReadFrom`(0.14.6)の宣言の食い違い。名の無い Entity / Property は `unknown_storage` が言うので、
/// ここは在る Entity だけを見る。
///
/// - `InSchema`:schema の名が SQL の素の識別子(`[a-z_][a-z0-9_]*`)でない・`framework`(framework の持ち物)・
///   同じ Entity に 2 つ
/// - `Derived`:同じ Property に `Column` / `Text` / `Split` / `Array` / `Derived` を重ねる・
///   関係の Property(列 `<prop>_id` を生成の読みが辿る)・key / auto_key / put の鍵 / 並びの列 / `version` /
///   Lifecycle の相・verb の宣言(`Update` の欄、`DeleteWhere` の欄)で書く Property
/// - `ReadFrom`(0.14.6):relation の名が SQL の素の識別子でない・同じ Entity に 2 つ
///
/// `InObject` は 0.18.0 で消えた(0.16.0 B4 から reader が止めていた)。
fn storage_notes(app: model.App) -> List(String) {
  let rows = app.server.storage
  list.flat_map(app.entities, fn(entity) {
    let module = entity.module
    let schemas =
      list.filter_map(rows, fn(row) {
        case row {
          model.InSchema(entity: name, schema: schema) if name == module ->
            Ok(schema)
          _ -> Error(Nil)
        }
      })
    let schema_notes =
      list.flatten([
        list.filter_map(schemas, fn(name) {
          case plain_identifier(name), name == schema.framework {
            False, _ ->
              Ok(
                "storage "
                <> module
                <> ": the InSchema schema is not a plain SQL identifier: "
                <> name,
              )
            True, True ->
              Ok(
                "storage "
                <> module
                <> ": InSchema schema "
                <> name
                <> " belongs to the framework",
              )
            True, False -> Error(Nil)
          }
        }),
        case schemas {
          [_, _, ..] -> ["storage " <> module <> " has more than one InSchema"]
          _ -> []
        },
      ])
    let derived =
      list.filter_map(rows, fn(row) {
        case row {
          model.DerivedProp(entity: name, property: property)
            if name == module
          -> Ok(property)
          _ -> Error(Nil)
        }
      })
    let derived_notes =
      list.flat_map(list.unique(derived), fn(property) {
        let label = "storage " <> module <> " Derived " <> property
        let others =
          list.filter(rows, fn(row) {
            case row {
              model.ColumnName(entity: name, property: other, ..)
              | model.TextSum(entity: name, property: other, ..)
              | model.SplitColumns(entity: name, property: other, ..)
              | model.ArrayColumn(entity: name, property: other, ..)
              | model.DerivedProp(entity: name, property: other) ->
                name == module && other == property
              _ -> False
            }
          })
        let written =
          list.filter_map(entity.verbs, fn(rule) {
            case rule {
              model.UpdateRule(name: verb, fields: fields, ..) ->
                case list.contains(fields, property) {
                  True -> Ok("verb Update " <> verb)
                  False -> Error(Nil)
                }
              model.DeleteWhereRule(field: field) if field == property ->
                Ok("verb DeleteWhere")
              _ -> Error(Nil)
            }
          })
        let ordered = case entity.ordered_by {
          Some(order) ->
            order.field == property || list.contains(order.within, property)
          None -> False
        }
        let kind = list.find(entity.props, fn(prop) { prop.name == property })
        let relation = case kind {
          Ok(model.Prop(kind: model.RelProp(..), ..)) -> True
          _ -> False
        }
        let phase = case model.field_for_prop(entity, property) {
          Some(model.FieldDef(value: model.PhaseValue(_), ..)) -> True
          _ -> False
        }
        list.flatten([
          case others {
            [_, _, ..] -> [
              label
              <> " overlaps Column / Text / Split / Array / Derived (a Property without a table column has no column mapping)",
            ]
            _ -> []
          },
          case relation {
            True -> [
              label
              <> " is a relation Property (generated reads follow column "
              <> property
              <> "_id)",
            ]
            False -> []
          },
          case
            list.contains(entity.key_props, property)
            || list.contains(entity.auto_key, property)
          {
            True -> [label <> " is a key (it needs a table column)"]
            False -> []
          },
          case list.contains(entity.upsert_key, property) {
            True -> [label <> " is a put key (it needs a table column)"]
            False -> []
          },
          case ordered {
            True -> [label <> " is an ordering (OrderedBy) column"]
            False -> []
          },
          case property == "version" || phase {
            True -> [
              label
              <> " is a column the verb writes (version / Lifecycle phase)",
            ]
            False -> []
          },
          list.map(written, fn(by) {
            label
            <> " is written by "
            <> by
            <> " (a verb cannot write a Property without a table column)"
          }),
        ])
      })
    let relations =
      list.filter_map(rows, fn(row) {
        case row {
          model.ReadFrom(entity: name, relation: relation) if name == module ->
            Ok(relation)
          _ -> Error(Nil)
        }
      })
    let read_notes =
      list.flatten([
        list.filter_map(relations, fn(name) {
          case plain_identifier(name) {
            False ->
              Ok(
                "storage "
                <> module
                <> ": the ReadFrom relation is not a plain SQL identifier: "
                <> name,
              )
            True -> Error(Nil)
          }
        }),
        case relations {
          [_, _, ..] -> ["storage " <> module <> " has more than one ReadFrom"]
          _ -> []
        },
      ])
    list.flatten([schema_notes, derived_notes, read_notes])
  })
}

/// SQL の素の識別子(引用符の要らない小文字の名)。
fn plain_identifier(name: String) -> Bool {
  case string.to_graphemes(name) {
    [] -> False
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz_", first)
      && list.all(rest, fn(char) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", char)
      })
  }
}

fn storage_target(row: model.Storage) -> #(String, option.Option(String)) {
  case row {
    model.InSchema(entity: entity, ..) | model.ReadFrom(entity: entity, ..) -> #(
      entity,
      None,
    )
    model.DerivedProp(entity: entity, property: property)
    | model.ColumnName(entity: entity, property: property, ..)
    | model.TextSum(entity: entity, property: property, ..)
    | model.SplitColumns(entity: entity, property: property, ..)
    | model.ArrayColumn(entity: entity, property: property, ..) -> #(
      entity,
      Some(property),
    )
  }
}
