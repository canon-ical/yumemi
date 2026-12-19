//// DB の口の宣言(`server.database`、0.20.0、D1)の条文 ── 第 91 条。`database` を宣言しない app は 1 行も出さず、
//// 生成物も止まり方も 0.19.0 と変わらない。
////
//// - 第 91 条 DB の口の宣言(exit 4):`Postgres(env)` の env の名が `[A-Z][A-Z0-9_]*` でない、`Postgres` と `Lambda` の指し先を
////   一緒に宣言した(Lambda の配線は次の便 ── それまでは止める)
////
//// 生成の殻(`shell.mjs`)が import する DB の口もここで決める(`NeonHttp`・宣言無し → `driver.mjs` の `database`、
//// `Postgres(env)` → `postgres.mjs` の `postgres(env)`)。

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/gen/model.{type App}
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/targets

/// 第 91 条
pub fn notes(app: App) -> List(Note) {
  case app.server.database {
    Some(model.PostgresDatabase(env: env)) -> {
      let name = case targets.env_name(env) {
        True -> []
        False -> [
          conflict(
            "the env name "
              <> env
              <> " of database Postgres(env:) is not [A-Z][A-Z0-9_]*",
            "rewrite it to the name of the Hyperdrive binding or the connection string secret, with upper-case letters, digits and _ (for example HYPERDRIVE)",
          ),
        ]
      }
      let lambda = case lambda_declared(app) {
        True -> [
          conflict(
            "database Postgres(env: \""
              <> env
              <> "\") is not wired for the Lambda target in this yumemi",
            "remove Lambda from targets, or keep Lambda and delete the database const (Neon HTTP) until a later yumemi wires Postgres on Lambda",
          ),
        ]
        False -> []
      }
      list.append(name, lambda)
    }
    Some(model.NeonHttpDatabase) | None -> []
  }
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

fn conflict(fact: String, fix: String) -> Note {
  Note(
    class: stop.Conflict,
    text: "server.gleam: " <> fact <> " (article 91) — " <> fix,
  )
}
