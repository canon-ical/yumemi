//// 行ごとの時刻の起床(B5、`server.wakes`)の生成(0.16.0、yumemi-016-b5)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の
//// 「B5 行ごとの時刻の起床」「契約の働き 4」。
////
//// `Wake(service:, query:)` は FW の決め打ちの毎分の式 `* * * * *` の `EachDue` に写す。正本は Postgres の行と時刻で、粒度は 1 分。
//// 写した式は `server.cron` の表に混ぜて殻・仕事・deploy の表(`targets.json`)まで同じ道で流す ── Workers の Cron Triggers の式と
//// Scheduler の `cron(* * * * ? *)` が 1 つずつ足り、両方の指し先で起きても C5 の鍵(`framework/cron_lease`)で 1 回だけ走る。
//// `server.cron` に同じ式があればその行の仕事に足し、式を重ねない。`wakes` を宣言しない app の表は `server.cron` のまま。
////
//// 第 79 条 行ごとの時刻の起床(exit 4):`wakes` の `service` が Service に無い、同じ `(service, query)` を 2 度並べた。
//// `server.cron` の `EachDue` が `wakes` と同じ読みなら警告(exit 0)── 毎分の起床が同じ行を拾うので、その行は要らない。
//// 第 80 条 行ごとの時刻の起床の読み(exit 3):読みが無い ── ★ の SQL `db/queries/<service>/<query>.sql` も、Service の module の
//// `pub const <query>: q.Select`(生成の SQL、musearch の `store_blog_release.due`)も無い。

import gleam/list
import yumemi/gen/model.{type App}
import yumemi/gen/stop.{type Note, Note}

/// FW の決め打ちの式(Workers の 5 欄、UTC)。利用者に書かせない(design.v0 B5)。
pub const schedule = "* * * * *"

/// `server.cron` に `wakes` を混ぜた表。`wakes` が無ければ `server.cron` そのまま。
pub fn cron(app: App) -> List(model.Cron) {
  case jobs(app) {
    [] -> app.server.cron
    woken -> {
      let has_minute =
        list.any(app.server.cron, fn(row) { row.schedule == schedule })
      case has_minute {
        True ->
          list.map(app.server.cron, fn(row) {
            case row.schedule == schedule {
              True ->
                model.Cron(
                  schedule: schedule,
                  jobs: list.append(
                    row.jobs,
                    list.filter(woken, fn(job) { !list.contains(row.jobs, job) }),
                  ),
                )
              False -> row
            }
          })
        False ->
          list.append(app.server.cron, [
            model.Cron(schedule: schedule, jobs: woken),
          ])
      }
    }
  }
}

fn jobs(app: App) -> List(model.CronJob) {
  app.server.wakes
  |> list.map(fn(wake) {
    model.EachDue(service: wake.service, query: wake.query)
  })
  |> list.unique
}

// ── 第 79・80 条 ─────────────────────────────────────────────────────────────

/// 第 79・80 条。`app_queries` は app の `db/queries/**`(道は `.sql` 無し)。`wakes` を宣言しない app は 1 行も出さない
pub fn notes(app: App, app_queries: List(#(String, String))) -> List(Note) {
  let wakes = app.server.wakes
  let services = list.map(app.services, fn(service) { service.module })
  let declared = fn(wake: model.Wake) {
    list.any(app.services, fn(service) {
      service.module == wake.service
      && list.any(service.queries, fn(named) { named.name == wake.query })
    })
  }
  let doubled =
    list.filter(list.unique(wakes), fn(wake) {
      list.length(list.filter(wakes, fn(other) { other == wake })) > 1
    })
    |> list.map(fn(wake) {
      Note(
        class: stop.Conflict,
        text: "server.gleam: wakes lists "
          <> label(wake)
          <> " twice (article 79) — a read is run once",
      )
    })
  let per_wake =
    list.unique(wakes)
    |> list.flat_map(fn(wake) {
      case list.contains(services, wake.service) {
        False -> [
          Note(
            class: stop.Conflict,
            text: "server.gleam: wakes "
              <> label(wake)
              <> " names no Service: "
              <> wake.service
              <> " (article 79)",
          ),
        ]
        True ->
          case
            declared(wake)
            || list.any(app_queries, fn(pair) {
              pair.0 == wake.service <> "/" <> wake.query
            })
          {
            True -> []
            False -> [
              Note(
                class: stop.Missing,
                text: "server.gleam: wakes "
                  <> label(wake)
                  <> " has no SQL: db/queries/"
                  <> wake.service
                  <> "/"
                  <> wake.query
                  <> ".sql (or pub const "
                  <> wake.query
                  <> ": q.Select in the Service's module) (article 80) — hole $1 is the wake's scheduled time; return the id column for each row",
              ),
            ]
          }
      }
    })
  let absorbed =
    list.flat_map(app.server.cron, fn(row) {
      list.filter_map(row.jobs, fn(job) {
        case job {
          model.EachDue(service: service, query: query) ->
            case
              row.schedule != schedule
              && list.contains(
                wakes,
                model.Wake(service: service, query: query),
              )
            {
              True ->
                Ok(Note(
                  class: stop.Warning,
                  text: "server.gleam: cron \""
                    <> row.schedule
                    <> "\" EachDue(service: \""
                    <> service
                    <> "\", query: \""
                    <> query
                    <> "\") is the same read as wakes (article 79) — the per-minute wake picks up the same rows; remove that row",
                ))
              False -> Error(Nil)
            }
          _ -> Error(Nil)
        }
      })
    })
  list.flatten([doubled, per_wake, absorbed])
}

fn label(wake: model.Wake) -> String {
  "Wake(service: \"" <> wake.service <> "\", query: \"" <> wake.query <> "\")"
}
