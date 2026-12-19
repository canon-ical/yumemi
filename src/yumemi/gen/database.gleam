//// DB の口の宣言(`server.database`、0.20.0、D1・D2)の条文 ── 第 91 条。`database` を宣言しない app は 1 行も出さず、
//// 生成物も止まり方も 0.19.0 と変わらない。
////
//// - 第 91 条 DB の口の宣言(exit 4):`Postgres(env)` の env の名が `[A-Z][A-Z0-9_]*` でない。名が framework の読む名・予約の頭
////   (`system.framework_name`:`SECRET_HMAC`・`OUTBOX` ほか、`YUMEMI_`・`AWS_`・`LAMBDA_` の頭。ただし `DATABASE_URL` は使える
////   ── Postgres を宣言した app では Neon の口がそれを読まない)と重なる、`Lambda` を宣言した app で Lambda が定義する名
////   (`targets.lambda_defined`)と重なる、app の他の宣言が読む・作る名(`targets.declared_env_rows`、第 69 条の入口と
////   `SystemCall` の名)と重なる(D2、D1 のゲート 2 の P1-2)
////
//// 生成の殻が import する DB の口もここで決める(`NeonHttp`・宣言無し → `driver.mjs` の `database`、`Postgres(env)` → Workers の
//// `shell.mjs` は `postgres.mjs` の `postgres(env)`(文ごとに 1 本)、Lambda の `shell.lambda.mjs` は `postgresPool(env)`
//// (実行環境の中で接続を持ち越す、D2))。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/gen/emit/system
import yumemi/gen/model.{type App}
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/targets

/// framework の名のうち `Postgres(env)` に使ってよい名(Lambda の人が接続文字列に自然に付ける名)
const allowed = "DATABASE_URL"

/// 第 91 条
pub fn notes(app: App) -> List(Note) {
  case app.server.database {
    Some(model.PostgresDatabase(env: env)) -> {
      let what = "the env name " <> env <> " of database Postgres(env:)"
      case targets.env_name(env) {
        False -> [
          conflict(
            what <> " is not [A-Z][A-Z0-9_]*",
            "rewrite it to the name of the Hyperdrive binding or the connection string secret, with upper-case letters, digits and _ (for example HYPERDRIVE)",
          ),
        ]
        True -> overlaps(app, env, what)
      }
    }
    Some(model.NeonHttpDatabase) | None -> []
  }
}

/// 名の重なり(D2)。framework の名と頭、Lambda が定義する名(`Lambda` を宣言した app)、app の他の宣言の名
fn overlaps(app: App, env: String, what: String) -> List(Note) {
  let framework = case env != allowed && system.framework_name(env) {
    True -> [
      conflict(
        what
          <> " is a name the framework reads or reserves (SECRET_HMAC, OUTBOX, ASSETS and the rest, or a name starting with YUMEMI_, AWS_ or LAMBDA_)",
        "rename it (DATABASE_URL may be used)",
      ),
    ]
    False -> []
  }
  let lambda = case
    lambda_declared(app)
    && !system.framework_name(env)
    && targets.lambda_name(env)
  {
    True -> [
      conflict(
        what
          <> " collides with a name Lambda defines ("
          <> string.join(targets.lambda_defined, ", ")
          <> ")",
        "rename it (on Lambda its value cannot be set, or the runtime's value replaces it)",
      ),
    ]
    False -> []
  }
  let declared =
    list.append(
      targets.declared_env_rows(app) |> list.map(fn(row) { #(row.1, row.0) }),
      system.owners(app),
    )
    |> list.filter(fn(row) { row.0 == env })
    |> list.map(fn(row) { row.1 })
    |> list.unique
    |> list.map(fn(source) {
      conflict(
        what <> " is also the env or binding name of " <> source,
        "rename one of them",
      )
    })
  list.flatten([framework, lambda, declared])
}

fn lambda_declared(app: App) -> Bool {
  case app.server.targets {
    Some(targets) ->
      list.any(targets, fn(target) {
        case target {
          model.LambdaTarget(..) -> True
          model.WorkersTarget -> False
        }
      })
    None -> False
  }
}

/// 殻が `database` を得る import の行(`framework` は FW の server の道の頭)。宣言の無い app は 0.19.0 と同じ字
pub fn import_line(app: App, framework: String) -> String {
  case app.server.database {
    Some(model.PostgresDatabase(env: env)) ->
      "import { postgres } from '"
      <> framework
      <> "postgres.mjs';\nconst database=postgres("
      <> string.inspect(env)
      <> ");\n"
    Some(model.NeonHttpDatabase) | None ->
      "import { database } from '" <> framework <> "driver.mjs';\n"
  }
}

/// Lambda の殻(`shell.lambda.mjs`)が `database` を得る import の行。`Postgres(env)` は実行環境の中で接続を持ち越す
/// `postgresPool(env)`。宣言の無い app は Workers の殻と同じ字(0.19.0 と同じ)
pub fn lambda_import_line(app: App, framework: String) -> String {
  case app.server.database {
    Some(model.PostgresDatabase(env: env)) ->
      "import { postgresPool } from '"
      <> framework
      <> "postgres.mjs';\nconst database=postgresPool("
      <> string.inspect(env)
      <> ");\n"
    Some(model.NeonHttpDatabase) | None -> import_line(app, framework)
  }
}

fn conflict(fact: String, fix: String) -> Note {
  Note(
    class: stop.Conflict,
    text: "server.gleam: " <> fact <> " (article 91) — " <> fix,
  )
}
