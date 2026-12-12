//// cron の Args の窓(B14、`server.Windowed`)の生成(0.16.0、yumemi-016-b14)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の
//// 「B14 cron の Args の窓」「契約の働き 4」。
////
//// `Windowed(service:, windows:)` の仕事は、窓を Args の欄の順に並べた表を framework の `cron.windowed` へ渡す。窓は runtime が
//// 起床の予定の時刻 `at` から暦で計算する(`yumemi/server/window.mjs`)── 起きた時刻から組まないので、遅れた起床・やり直し・
//// 2 つ目の指し先でも同じ窓になる。`Windowed` を宣言しない app には 1 行も出さない。
////
//// 第 81 条 cron の Args の窓(exit 4):Args の欄と窓が 1 対 1 でない(窓の無い欄・Args に無い欄の窓・同じ欄に 2 つ)、欄の型が窓と
//// 合わない(`PreviousDay` は `Date`、`PreviousMonth` は `Option(Date)`、ほかは `Datetime`)、`months`・`hours` が 1 より小さい、
//// 同じ Service を 2 通りの `Windowed` か `Hooked` と重ねた(仕事の JS の名が重なる)。
//// 第 82 条 窓の時刻帯(exit 4):`zone` が IANA の時刻帯の名でない(時差の字 `+09:00`・略号 `JST`・大小の違う字を含む)。

import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/gen/model.{type App}
import yumemi/gen/stop.{type Note, Note}

@external(javascript, "./window_ffi.mjs", "zone_read")
fn zone_read(name: String) -> String

/// 窓を Service の Args の欄の順に。欄に窓が無ければ落とす(第 81 条が止める)
pub fn ordered(app: App, service: String, windows: List(model.Window)) {
  case list.find(app.services, fn(item) { item.module == service }) {
    Ok(found) ->
      list.filter_map(found.args, fn(field) {
        list.find(windows, fn(window) { arg(window) == field.name })
      })
    Error(_) -> windows
  }
}

/// `cron.windowed` の `windows` の JS の字(`[[arg, kind, zone, n], ..]`)
pub fn literal(windows: List(model.Window)) -> String {
  "["
  <> string.join(
    list.map(windows, fn(window) {
      let #(kind, zone, n) = case window {
        model.PreviousDay(zone: zone, ..) -> #("previous_day", Some(zone), None)
        model.PreviousMonth(zone: zone, ..) -> #(
          "previous_month",
          Some(zone),
          None,
        )
        model.MonthsBefore(months: months, zone: zone, ..) -> #(
          "months_before",
          Some(zone),
          Some(months),
        )
        model.HoursBefore(hours: hours, ..) -> #(
          "hours_before",
          None,
          Some(hours),
        )
        model.ScheduledAt(..) -> #("scheduled_at", None, None)
      }
      "["
      <> quoted(arg(window))
      <> ","
      <> quoted(kind)
      <> ","
      <> option.map(zone, quoted) |> option.unwrap("null")
      <> ","
      <> option.map(n, int.to_string) |> option.unwrap("null")
      <> "]"
    }),
    ",",
  )
  <> "]"
}

fn arg(window: model.Window) -> String {
  case window {
    model.PreviousDay(arg: arg, ..)
    | model.PreviousMonth(arg: arg, ..)
    | model.MonthsBefore(arg: arg, ..)
    | model.HoursBefore(arg: arg, ..)
    | model.ScheduledAt(arg: arg) -> arg
  }
}

fn quoted(text: String) -> String {
  "'" <> text <> "'"
}

// ── 第 81・82 条 ─────────────────────────────────────────────────────────────

/// 第 81・82 条。`Windowed` を宣言しない app は 1 行も出さない。Service が無い `Windowed` は reader の照合
/// (「cron の Service が無い」)が言うので、ここは在る Service だけを見る
pub fn notes(app: App) -> List(Note) {
  let jobs =
    list.flat_map(app.server.cron, fn(row) { row.jobs })
    |> list.unique
  list.flat_map(jobs, fn(job) {
    case job {
      model.WindowedJob(service: service, windows: windows) ->
        case list.find(app.services, fn(item) { item.module == service }) {
          Ok(found) ->
            list.flatten([
              doubled_notes(jobs, job, service),
              field_notes(found, windows),
              list.flat_map(windows, fn(window) {
                window_notes(service, window)
              }),
            ])
          Error(_) -> []
        }
      _ -> []
    }
  })
  |> list.unique
}

fn conflict(service: String, text: String) -> Note {
  Note(
    class: stop.Conflict,
    text: "server.gleam: Windowed(service: \""
      <> service
      <> "\") "
      <> cite(text, "81"),
  )
}

/// 条を「なぜ」の後ろ、直し方(` — ` の後)の前に置く
fn cite(text: String, article: String) -> String {
  case string.split_once(text, " — ") {
    Ok(#(why, fix)) -> why <> " (article " <> article <> ") — " <> fix
    Error(_) -> text <> " (article " <> article <> ")"
  }
}

/// 同じ Service の `Windowed` を 2 通り・`Hooked` と重ねた(仕事の JS の名が 1 つの Service に 1 つ)
fn doubled_notes(
  jobs: List(model.CronJob),
  job: model.CronJob,
  service: String,
) -> List(Note) {
  let others =
    list.filter(jobs, fn(other) {
      other != job
      && case other {
        model.WindowedJob(service: name, ..)
        | model.HookedJob(service: name, ..) -> name == service
        _ -> False
      }
    })
  case others {
    [] -> []
    _ -> [
      conflict(
        service,
        "overlaps a Windowed with a different window or a Hooked (a Service has one window) — for the same window, list it the same way for each wake expression",
      ),
    ]
  }
}

/// Args の欄と窓が 1 対 1 か、欄の型が窓と合うか
fn field_notes(
  service: model.Service,
  windows: List(model.Window),
) -> List(Note) {
  let name = service.module
  let names = list.map(windows, arg)
  let doubled =
    list.unique(names)
    |> list.filter(fn(field) {
      list.length(list.filter(names, fn(other) { other == field })) > 1
    })
    |> list.map(fn(field) {
      conflict(name, "field " <> field <> " has 2 windows")
    })
  let unknown =
    list.unique(names)
    |> list.filter(fn(field) {
      !list.any(service.args, fn(declared) { declared.name == field })
    })
    |> list.map(fn(field) {
      conflict(
        name,
        "window field " <> field <> " is not in the Service's Args",
      )
    })
  let missing =
    list.filter(service.args, fn(declared) {
      !list.contains(names, declared.name)
    })
    |> list.map(fn(declared) {
      conflict(
        name,
        "Args field "
          <> declared.name
          <> " has no window (Windowed fills every Args field with a window) — keep Hooked if a field cannot be made from a window",
      )
    })
  let typed =
    list.unique(windows)
    |> list.filter_map(fn(window) {
      case
        list.find(service.args, fn(declared) { declared.name == arg(window) })
      {
        Ok(declared) ->
          case shape_fits(window, declared.type_) {
            True -> Error(Nil)
            False ->
              Ok(conflict(
                name,
                "field "
                  <> declared.name
                  <> " does not fit the window's type (PreviousDay is Date, PreviousMonth is Option(Date), and MonthsBefore, HoursBefore and ScheduledAt are Datetime, all from yumemi/time)",
              ))
          }
        Error(_) -> Error(Nil)
      }
    })
  list.flatten([doubled, unknown, missing, typed])
}

fn time_shape(shape: model.TypeShape, name: String) -> Bool {
  case shape {
    model.NamedShape(module: Some("yumemi/time"), name: found, parameters: []) ->
      found == name
    _ -> False
  }
}

fn shape_fits(window: model.Window, shape: model.TypeShape) -> Bool {
  case window, shape {
    model.PreviousDay(..), _ -> time_shape(shape, "Date")
    model.PreviousMonth(..),
      model.NamedShape(
        module: Some("gleam/option"),
        name: "Option",
        parameters: [inner],
      )
    -> time_shape(inner, "Date")
    model.PreviousMonth(..), _ -> False
    _, _ -> time_shape(shape, "Datetime")
  }
}

/// `months`・`hours` の下限(第 81 条)と時刻帯の名(第 82 条)
fn window_notes(service: String, window: model.Window) -> List(Note) {
  let count = case window {
    model.MonthsBefore(arg: field, months: months, ..) if months < 1 -> [
      conflict(
        service,
        "field "
          <> field
          <> ": months of MonthsBefore is less than 1: "
          <> int.to_string(months),
      ),
    ]
    model.HoursBefore(arg: field, hours: hours) if hours < 1 -> [
      conflict(
        service,
        "field "
          <> field
          <> ": hours of HoursBefore is less than 1: "
          <> int.to_string(hours),
      ),
    ]
    _ -> []
  }
  let zone = case window {
    model.PreviousDay(arg: field, zone: zone)
    | model.PreviousMonth(arg: field, zone: zone)
    | model.MonthsBefore(arg: field, zone: zone, ..) ->
      zone_notes(service, field, zone)
    model.HoursBefore(..) | model.ScheduledAt(..) -> []
  }
  list.append(count, zone)
}

fn zone_notes(service: String, field: String, zone: String) -> List(Note) {
  let head =
    "server.gleam: Windowed(service: \""
    <> service
    <> "\") field "
    <> field
    <> " zone \""
    <> zone
    <> "\" "
  case zone_read(zone) {
    read if read == zone -> []
    "" -> [
      Note(
        class: stop.Conflict,
        text: head
          <> "is not an IANA time zone name (article 82) — write it like \"Asia/Tokyo\"; offsets and abbreviations are not accepted",
      ),
    ]
    read -> [
      Note(
        class: stop.Conflict,
        text: head
          <> "is not the canonical IANA time zone name (article 82) — write \""
          <> read
          <> "\"",
      ),
    ]
  }
}
