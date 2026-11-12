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
      use objects <- result.try(items(module, "durable_objects", object_of))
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
          g.string_value(item) |> option.to_result("String の literal でない")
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
      use subject_free <- result.try(
        items(module, "subject_free", fn(item) {
          g.string_value(item) |> option.to_result("String の literal でない")
        }),
      )
      Ok(Read(
        server: model.Server(
          declared: True,
          routes: routes,
          aliases: aliases,
          cron: cron,
          durable_objects: objects,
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
        glance.Public, _ -> Error(name <> " が List の literal でない")
        glance.Private, _ -> Error(name <> " が pub でない")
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
        glance.Private -> Error(name <> " が pub でない")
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
    _ -> Error("Route / RouteVia / Internal でない項")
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
    _ -> Error("Alias / AttachedAlias でない項")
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
    _ -> Error("Attached でない項")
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
        "Declare / NeedsDeclared / ReadSession / SwitchSubject / TailPath でない項",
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
              "browser: cookie の名 \"session\" は session の cookie と同じ名(第 72 条)",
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
              _ -> Error("browser: declarations が List の literal でない")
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
        glance.Public, _ -> Error("browser が BrowserCookie でない")
        glance.Private, _ -> Error("browser が pub でない")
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
    _ -> Error("Declaration / ConsentDeclaration でない項")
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
            _ -> Error("media: variants が List の literal でない")
          })
          Ok(
            Some(model.Media(
              path: path,
              variants: variants,
              theme_background: background,
            )),
          )
        }
        glance.Public, _ -> Error("media が Media でない")
        glance.Private, _ -> Error("media が pub でない")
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
                  |> option.to_result("height は Some(<整数>) / None")
                _ -> Error("height は Some(<整数>) / None")
              }
            _ -> Error("height は Some(<整数>) / None")
          }
        None -> Error("height が無い")
      })
      use fit <- result.try(
        case option.then(g.labelled(expression, "fit"), g.ctor_name) {
          Some("ScaleDown") -> Ok("scale-down")
          Some("Cover") -> Ok("cover")
          Some("Contain") -> Ok("contain")
          _ -> Error("fit は ScaleDown / Cover / Contain")
        },
      )
      Ok(model.MediaVariant(name: name, width: width, height: height, fit: fit))
    }
    _ -> Error("ImageVariant でない項")
  }
}

fn cron_of(expression: glance.Expression) -> Result(model.Cron, String) {
  case g.ctor_name(expression) {
    Some("Cron") -> {
      use schedule <- result.try(text(expression, "schedule"))
      use jobs <- result.try(case g.labelled(expression, "jobs") {
        Some(glance.List(elements: elements, rest: None, ..)) ->
          list.try_map(elements, job_of)
        _ -> Error("Cron.jobs が List の literal でない")
      })
      Ok(model.Cron(schedule: schedule, jobs: jobs))
    }
    _ -> Error("Cron でない項")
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
        _ -> Error("windows が List の literal でない")
      })
      Ok(model.WindowedJob(service: service, windows: windows))
    }
    Some("Rekey") -> {
      use seal <- result.try(text(expression, "seal"))
      Ok(model.RekeyJob(seal: seal))
    }
    _ -> Error("EachDue / Hooked / Windowed / Rekey でない項")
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
        "PreviousDay / PreviousMonth / MonthsBefore / HoursBefore / ScheduledAt でない窓",
      )
  }
}

fn object_of(
  expression: glance.Expression,
) -> Result(model.DurableObject, String) {
  case g.ctor_name(expression) {
    Some("DurableObject") -> {
      use class <- result.try(text(expression, "class"))
      use module <- result.try(text(expression, "module"))
      use adapter <- result.try(text(expression, "adapter"))
      use methods <- result.try(texts(expression, "methods"))
      Ok(model.DurableObject(
        class: class,
        module: module,
        adapter: adapter,
        methods: methods,
      ))
    }
    _ -> Error("DurableObject でない項")
  }
}

fn hook_of(expression: glance.Expression) -> Result(model.Hook, String) {
  case g.ctor_name(expression) {
    Some("Hook") -> {
      use name <- result.try(text(expression, "name"))
      use module <- result.try(text(expression, "module"))
      Ok(model.Hook(name: name, module: module))
    }
    _ -> Error("Hook でない項")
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
        _ -> Error("ports が List の literal でない")
      })
      Ok(model.Connector(name: name, ports: ports))
    }
    _ -> Error("Connector でない項")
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
    _ -> Error("Call / Send / Enqueue / Fetch / Pure / SystemCall でない口")
  }
}

fn storage_of(expression: glance.Expression) -> Result(model.Storage, String) {
  case g.ctor_name(expression) {
    Some("InObject") -> {
      use entity <- result.try(text(expression, "entity"))
      use object <- result.try(text(expression, "object"))
      Ok(model.InObject(entity: entity, object: object))
    }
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
        "InObject / InSchema / Derived / ReadFrom / Column / Text / Split / Array でない項",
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
        "Rootless / OwnRoot / RootOf / WithVersion / Carried / QueueParty でない項",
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
    _ -> Error("ManualRead / Read でない項")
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
        _ -> Error("Lambda.faces が List の literal でない")
      })
      Ok(model.LambdaTarget(faces: faces))
    }
    _ -> Error("Workers / Lambda でない項")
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
    _ -> Error("FaceEntry でない項")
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
    _ -> Error("ManualVerb でない項")
  }
}

fn wake_of(expression: glance.Expression) -> Result(model.Wake, String) {
  case g.ctor_name(expression) {
    Some("Wake") -> {
      use service <- result.try(text(expression, "service"))
      use query <- result.try(text(expression, "query"))
      Ok(model.Wake(service: service, query: query))
    }
    _ -> Error("Wake でない項")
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
    _ -> Error("Quota でない項")
  }
}

fn before_of(expression: glance.Expression) -> Result(String, String) {
  case g.ctor_name(expression) {
    Some("Before") -> text(expression, "hook")
    _ -> Error("Before でない項")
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
    _ -> Error("Challenge でない")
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
              _ -> Error("SystemMethod でない項")
            }
          })
        _ -> Error("methods が List の literal でない")
      })
      Ok(model.System(name: name, methods: methods))
    }
    _ -> Error("System でない項")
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
              _ -> Error("BlobAccess でない項")
            }
          })
        _ -> Error("access が List の literal でない")
      })
      Ok(model.Blobs(
        store: store,
        record_party: record_party,
        orphan_hours: orphan_hours,
        reclaim: reclaim,
        access: access,
      ))
    }
    _ -> Error("Blobs でない")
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
              |> option.to_result("images は Some(<字>) / None")
            _, _ -> Error("images は Some(<字>) / None")
          }
        None -> Error("images が無い")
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
                _ -> Error("cache は Some(EdgeCache(..)) / None")
              }
            _, _ -> Error("cache は Some(EdgeCache(..)) / None")
          }
        None -> Error("cache が無い")
      })
      Ok(model.Edge(images: images, cache: cache))
    }
    _ -> Error("Edge でない")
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
              |> option.to_result("previous は Some(<字>) / None")
            _, _ -> Error("previous は Some(<字>) / None")
          }
        None -> Error("previous が無い")
      })
      use dek <- result.try(case g.labelled(expression, "dek") {
        Some(item) ->
          case g.ctor_name(item) {
            Some("PerOwner") -> {
              use entity <- result.try(text(item, "entity"))
              Ok(model.PerOwner(entity: entity))
            }
            _ -> Error("dek は PerOwner")
          }
        None -> Error("dek が無い")
      })
      Ok(model.Seal(name: name, kek: kek, previous: previous, dek: dek))
    }
    _ -> Error("Seal でない項")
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
    _ -> Error("Status / ServiceStatus / Constraint でない項")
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
    _ -> Error("EmptyIsNone / Idempotent / Origins でない項")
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
              _, _ -> Error(label <> " の組が String の literal でない")
            }
          _ -> Error(label <> " の項が 2 つ組でない")
        }
      })
    _ -> Error(label <> " が List の literal でない")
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
      |> option.to_result(label <> " が Int の literal でない")
    None -> Error(label <> " が無い")
  }
}

fn text(
  expression: glance.Expression,
  label: String,
) -> Result(String, String) {
  case g.labelled(expression, label) {
    Some(value) ->
      g.string_value(value)
      |> option.to_result(label <> " が String の literal でない")
    None -> Error(label <> " が無い")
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
        |> option.to_result(label <> " の項が String の literal でない")
      })
    _ -> Error(label <> " が List の literal でない")
  }
}

fn constructor(
  expression: glance.Expression,
  label: String,
) -> Result(String, String) {
  case g.labelled(expression, label) {
    Some(value) -> g.ctor_name(value) |> option.to_result(label <> " の構成子が読めない")
    None -> Error(label <> " が無い")
  }
}

fn method(expression: glance.Expression) -> Result(String, String) {
  use name <- result.try(constructor(expression, "method"))
  case name {
    "Get" | "Post" | "Put" | "Delete" -> Ok(string.uppercase(name))
    _ -> Error("method が Get / Post / Put / Delete でない: " <> name)
  }
}

fn credential(expression: glance.Expression) -> Result(String, String) {
  use name <- result.try(constructor(expression, "credential"))
  case name {
    "Session" -> Ok("session")
    "ApiKey" -> Ok("api_key")
    _ -> Error("credential が Session / ApiKey でない: " <> name)
  }
}

fn who(expression: glance.Expression) -> Result(String, String) {
  use name <- result.try(constructor(expression, "who"))
  case name {
    "Anyone" -> Ok("anyone")
    "Party" -> Ok("party")
    _ -> Error("who が Anyone / Party でない: " <> name)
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
    _ -> Error(label <> " が True / False でない")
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
    |> list.map(fn(name) { "routes に Service が無い: " <> name })
  let duplicate_routes =
    route_names
    |> list.filter(fn(name) {
      list.length(list.filter(route_names, fn(other) { other == name })) > 1
    })
    |> list.unique
    |> list.map(fn(name) { "routes に同じ Service が 2 行: " <> name })
  let unknown_aliases =
    list.filter_map(app.server.aliases, fn(alias) {
      case alias {
        model.ServiceAlias(name: name, service: service, ..) ->
          case list.contains(services, service) {
            True -> Error(Nil)
            False -> Ok("aliases " <> name <> " の Service が無い: " <> service)
          }
        model.AttachedAlias(name: name, attached: target, ..) ->
          case list.contains(attached, target) {
            True -> Error(Nil)
            False -> Ok("aliases " <> name <> " の attached が無い: " <> target)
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
          // 鍵の替えは Service を呼ばない。`seal` の照合は生成と一緒に便 B12b が入れる
          model.RekeyJob(..) -> #(None, None)
        }
        case service {
          None -> Error(Nil)
          Some(service) ->
            case list.contains(services, service), hook {
              False, _ ->
                Ok("cron " <> cron.schedule <> " の Service が無い: " <> service)
              True, Some(name) ->
                case list.contains(hook_names, name) {
                  True -> Error(Nil)
                  False ->
                    Ok(
                      "cron "
                      <> cron.schedule
                      <> " の hook が hooks に無い: "
                      <> name,
                    )
                }
              True, None -> Error(Nil)
            }
        }
      })
    })
  let classes =
    list.map(app.server.durable_objects, fn(object) { object.class })
  let unknown_storage =
    list.filter_map(app.server.storage, fn(row) {
      let #(entity, property) = storage_target(row)
      case list.find(app.entities, fn(found) { found.module == entity }) {
        Error(_) -> Ok("storage の Entity が無い: " <> entity)
        Ok(found) ->
          case row, property {
            model.InObject(object: object, ..), _ ->
              case list.contains(classes, object) {
                True -> Error(Nil)
                False ->
                  Ok(
                    "storage "
                    <> entity
                    <> " の器が durable_objects に無い: "
                    <> object,
                  )
              }
            _, Some(name) ->
              case list.any(found.props, fn(prop) { prop.name == name }) {
                True -> Error(Nil)
                False -> Ok("storage " <> entity <> " に Property が無い: " <> name)
              }
            _, None -> Error(Nil)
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
          False -> [label <> " の Service が無い"]
        },
        case list.contains(hook_names, read.hook) {
          True -> []
          False -> [label <> " の hook が hooks に無い: " <> read.hook]
        },
        case
          list.find(app.services, fn(service) { service.module == read.service })
        {
          Ok(service) ->
            case list.any(service.queries, fn(q) { q.name == read.query }) {
              True -> [label <> " は Service の query と同じ名"]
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
        False -> Ok("roots の Service が無い: " <> shape.service)
      }
    })
  let unknown_roles =
    list.filter_map(app.server.attached_roles, fn(row) {
      case list.contains(attached, row.attached) {
        False -> Ok("attached_roles の attached が無い: " <> row.attached)
        True -> Error(Nil)
      }
    })
  let unknown_subject_free =
    list.filter_map(app.server.subject_free, fn(name) {
      case list.contains(services, name) {
        True -> Error(Nil)
        False -> Ok("subject_free の Service が無い: " <> name)
      }
    })
  // 合図の器(0.14)の class の名は生成の shell.mjs が export するので、★ の器には使えない
  let reserved_objects =
    list.filter_map(classes, fn(class) {
      case class == "YumemiLive" {
        True -> Ok("durable_objects の class の名 YumemiLive は合図の器の名(0.14)")
        False -> Error(Nil)
      }
    })
  list.flatten([
    reserved_objects,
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
          <> ": 面が門の pageview("
          <> row.0
          <> ")の数える口の Service "
          <> row.1
          <> " を呼んでいる ── 数える口の Service は受け口だけが呼び、api の route を持たない(実行時に 404、第 67 条)",
      )
    })
  })
  |> list.unique
}

/// 0.16.0 の語のうち、宣言の型と読みだけが入り、生成がまだ入っていないもの(便 D0)。宣言したアプリは exit 1 で止め、
/// 語と、生成が入る便の名(design.v0「便の割り ── yumemi 0.16.0 の便」)を名指しする ── 黙って通すと、宣言が何も起こさない。
/// 語の便が生成を入れたら、その語の行をここから外す。
pub fn pending_notes(app: model.App) -> List(stop.Note) {
  let server = app.server
  let targets = option.unwrap(server.targets, [])
  let face_entries =
    list.any(targets, fn(target) {
      case target {
        model.LambdaTarget(faces: [_, ..]) -> True
        _ -> False
      }
    })
  let jobs = list.flat_map(server.cron, fn(cron) { cron.jobs })
  let windowed =
    list.any(jobs, fn(job) {
      case job {
        model.WindowedJob(..) -> True
        _ -> False
      }
    })
  let rekey =
    list.any(jobs, fn(job) {
      case job {
        model.RekeyJob(..) -> True
        _ -> False
      }
    })
  [
    #(face_entries, "targets の FaceEntry", "C8"),
    #(rekey, "cron の Rekey", "B12b"),
    #(windowed, "cron の Windowed", "B14"),
  ]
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
    text: where <> " を宣言した ── 生成器の不足:0.16.0 の便 " <> flight <> " で入る",
  )
}

/// `InSchema`・`Derived`(0.14.5)と `ReadFrom`(0.14.6)の宣言の食い違い。名の無い Entity / Property は `unknown_storage` が言うので、
/// ここは在る Entity だけを見る。
///
/// - `InSchema`:schema の名が SQL の素の識別子(`[a-z_][a-z0-9_]*`)でない・`framework`(framework の持ち物)・
///   同じ Entity に 2 つ・`InObject` の Entity(PG の表が無い)
/// - `Derived`:同じ Property に `Column` / `Text` / `Split` / `Array` / `Derived` を重ねる・`InObject` の Entity・
///   関係の Property(列 `<prop>_id` を生成の読みが辿る)・key / auto_key / put の鍵 / 並びの列 / `version` /
///   Lifecycle の相・verb の宣言(`Update` の欄、`DeleteWhere` の欄)で書く Property
/// - `ReadFrom`(0.14.6):relation の名が SQL の素の識別子でない・同じ Entity に 2 つ・`InObject` の Entity
fn storage_notes(app: model.App) -> List(String) {
  let rows = app.server.storage
  list.flat_map(app.entities, fn(entity) {
    let module = entity.module
    let in_object =
      list.any(rows, fn(row) {
        case row {
          model.InObject(entity: name, ..) -> name == module
          _ -> False
        }
      })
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
                <> " の InSchema の schema が SQL の素の識別子でない: "
                <> name,
              )
            True, True ->
              Ok(
                "storage "
                <> module
                <> " の InSchema の schema "
                <> name
                <> " は framework の持ち物",
              )
            True, False -> Error(Nil)
          }
        }),
        case schemas {
          [_, _, ..] -> ["storage " <> module <> " に InSchema が 2 つ以上"]
          _ -> []
        },
        case schemas, in_object {
          [_, ..], True -> [
            "storage " <> module <> " は InObject(PG の表が無い)なのに InSchema がある",
          ]
          _, _ -> []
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
        let label = "storage " <> module <> " の Derived " <> property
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
                  True -> Ok("verb の Update " <> verb)
                  False -> Error(Nil)
                }
              model.DeleteWhereRule(field: field) if field == property ->
                Ok("verb の DeleteWhere")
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
              <> " に Column / Text / Split / Array / Derived を重ねている(表の列に持たない Property に列の写像は無い)",
            ]
            _ -> []
          },
          case in_object {
            True -> [label <> " は InObject の Entity(PG の表が無い)"]
            False -> []
          },
          case relation {
            True -> [
              label <> " は関係の Property(列 " <> property <> "_id を生成の読みが辿る)",
            ]
            False -> []
          },
          case
            list.contains(entity.key_props, property)
            || list.contains(entity.auto_key, property)
          {
            True -> [label <> " は key(表の列に要る)"]
            False -> []
          },
          case list.contains(entity.upsert_key, property) {
            True -> [label <> " は put の鍵(表の列に要る)"]
            False -> []
          },
          case ordered {
            True -> [label <> " は並び(OrderedBy)の列"]
            False -> []
          },
          case property == "version" || phase {
            True -> [label <> " は verb が書く列(version / Lifecycle の相)"]
            False -> []
          },
          list.map(written, fn(by) {
            label <> " を " <> by <> " で書こうとしている(表の列に持たない Property は verb で書けない)"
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
                <> " の ReadFrom の relation が SQL の素の識別子でない: "
                <> name,
              )
            True -> Error(Nil)
          }
        }),
        case relations {
          [_, _, ..] -> ["storage " <> module <> " に ReadFrom が 2 つ以上"]
          _ -> []
        },
        case relations, in_object {
          [_, ..], True -> [
            "storage " <> module <> " は InObject(PG の表が無い)なのに ReadFrom がある",
          ]
          _, _ -> []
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
    model.InObject(entity: entity, ..)
    | model.InSchema(entity: entity, ..)
    | model.ReadFrom(entity: entity, ..) -> #(entity, None)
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
