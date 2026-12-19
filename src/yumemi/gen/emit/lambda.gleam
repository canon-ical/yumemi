//// Lambda の殻と deploy の表(0.16.0、yumemi-016-c4b)── `server.targets` に `Lambda` を宣言した app にだけ、back の生成物の
//// 後に次を書く。宣言しない app(`Lambda` の無い app)には何も足さず、back の生成物は 1 字も変わらない。設計の正典は tech
//// `_drafts/yumemi-lambda/design.v0.md` の「生成器の出力」「契約の働き 1・2・4」「新しい条文」。
////
//// | file | 中身 |
//// |---|---|
//// | `src/gen/shell.lambda.mjs` | `export const handler = lambda(app, {build, crons, secrets, count, sockets})`(`back.lambda_shell`)。面を持つ app は `faces`・`statics` も渡す(下) |
//// | `db/framework/live_socket.sql` | 合図の接続の表の DDL(`emit/live_socket`、yumemi-016-c7。SQL の既定は back の `sql.mjs`) |
//// | `src/gen/targets.json` | deploy の台本が読む表:関数の入口、env の名(字・秘密の別、framework か app の宣言か)、cron の式の組、SQS の受け、面の入口の module と静的な file の dir、CloudFront の割り |
//// | `src/gen/build.mjs` | back が書いた版の印の `input` を、生成物と ★ の中身まで含めた hash(`deploy_hash`)に替えて書き直す |
////
//// 版の印の `input`(C2 のゲート 2 の P1-2 の裁定):宣言の字の hash(`back.back_hash`)だけでは、Service の ★ や ★ の JS を
//// 替えた待機の側を見分けられない(障害 F4)。`deploy_hash` は yumemi の `release`、app の ★(`src/**/*.gleam`、`src/` の下の
//// 生成の印の無い file を拡張子によらず全部、`db/queries/**/*.sql`)、`manifest.toml`(依存の版)と、この回の app の側の生成物
//// (`src/` の下、`build.mjs`・`targets.json` を除く)を道の順に並べた sha256 の頭 12 桁。`back_hash` は生成物の頭の印にも
//// 使うので替えず、この hash は health・`build.mjs`・`targets.json` の `input` にだけ使う。
////
//// 面(yumemi-016-c8、design.v0「契約の働き 7」「契約の働き 9〜11」):app と全部の面を 1 つの関数に入れる。殻は host と path で
//// 振り分ける(`<prefix>` と `media.path` で始まる path は app、それ以外は host の入口の面 ── `target/faces.mjs`)。面の入口は生成の
//// `<面>/src/gen/shell.mjs`、`FaceEntry(face:, module:)` を宣言した面は ★ の `<面の dir>/<module>.mjs`。束の形:殻は app の build
//// (`<app>/build/dev/javascript/<app>/gen/`)から面の build(`<面の dir>/build/dev/javascript/<面の package>/gen/shell.mjs`)か
//// ★ の module を相対の道で import する ── 面ごとに `gleam build` してから殻を束ねれば、面の依存は面の build から引かれる。静的な file は
//// 面の `priv/static` を関数の束の `static/<面>/` に置き(`targets.json` の `statics`)、殻は生成器が書く表(道 → content-type と
//// hash)にある道だけを返す。束ねた後に書き替わる `_yumemi/client.mjs` の hash は空で、殻が byte から引く。面を持たない app の
//// 殻は C4b のまま。
////
//// ★ の警告(条でない、exit 0):★ の JS が Workers の部品に触れていれば 1 行(`gear.workers_parts` の走査)。★ は利用者の
//// 責任なので止めない。

import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/order
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/back
import yumemi/gen/emit/hash
import yumemi/gen/emit/live_socket
import yumemi/gen/emit/pageview
import yumemi/gen/emit/system
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/emit/wake
import yumemi/gen/gear
import yumemi/gen/model.{type App}
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/targets

/// ★ の file(app の dir からの道, 中身)。`src/` の下の生成の印の無い file(`.gleam` を除く、JS は字・ほかは
/// `sha256:<hex>`)と `manifest.toml`。
@external(javascript, "./lambda_ffi.mjs", "star_scripts")
pub fn star_scripts(app_dir: String) -> List(#(String, String))

/// 警告の頭に出す app の名(道を解いてから最後の名)
@external(javascript, "./lambda_ffi.mjs", "app_label")
pub fn app_label(dir: String) -> String

@external(javascript, "../../gen_ffi.mjs", "json_string")
fn json_string(text: String) -> String

/// 版の印(`build.mjs` の `yumemi`)と揃える
const release = "0.16.0"

/// CloudFront が origin へ付ける秘密の header と、その値の秘密の名(`target/lambda.mjs` と同じ)
const origin_header = "x-yumemi-origin-secret"

const origin_secret = "YUMEMI_ORIGIN_SECRET"

const queue_url = "YUMEMI_OUTBOX_QUEUE_URL"

/// 面の静的な file(`<面の dir>/priv/static` の下、`/` から始まる道, byte の sha256 の頭 12 桁)
@external(javascript, "./lambda_ffi.mjs", "static_files")
pub fn static_files(face_dir: String) -> List(#(String, String))

/// Lambda の 1 つの関数に入れる面(yumemi-016-c8)。`name` は面(= 入口)の名、`dir` は app の dir から面の package への道、
/// `package` は面の `gleam.toml` の名、`statics` はこの回の面の `priv/static` の file(`static_files`)
pub type Face {
  Face(
    name: String,
    dir: String,
    package: String,
    statics: List(#(String, String)),
  )
}

/// 束ねた後に中身が替わる生成の静的な file(gen の `bundle_front` が esbuild の束で書き替える)。表の hash は空にする
const rebundled = "/_yumemi/client.mjs"

/// viewer-request の CloudFront Function(`cloudfront-js-2.0`)。viewer の Host を `x-forwarded-host` に毎回上書きする
/// (viewer が送った `x-forwarded-host` は捨てる)。PoC P5 で確かめた形
pub const viewer_request =
  "function handler(event) {
  var request = event.request;
  var host = request.headers.host;
  if (host) request.headers['x-forwarded-host'] = { value: host.value };
  else delete request.headers['x-forwarded-host'];
  return request;
}
"

/// back の生成物(`back_files`)に Lambda の殻を足す。`Lambda` を宣言しない app は `back_files` をそのまま返す。
/// `generated` はこの回の back の外の生成物(面のものも混じる ── `src/` の下だけを hash に入れる)、`stars` は ★ の file
/// (`star_scripts`)、`label` は警告の頭に出す app の名(`app_label`)。
pub fn emit(
  app: App,
  units: List(Unit),
  hashes: hash.Hashes,
  app_queries: List(#(String, String)),
  generated: List(File),
  back_files: List(File),
  stars: List(#(String, String)),
  label: String,
  faces: List(Face),
) -> #(List(File), List(Note)) {
  case app.server.targets {
    Some(declared) ->
      case targets.has_lambda(declared) {
        True -> {
          let header = back.back_hash(units, hashes)
          let crons = crons(app)
          let faces = face_statics(faces, generated)
          let shell =
            File(
              path: "src/gen/shell.lambda.mjs",
              text: back.lambda_shell(
                app,
                header,
                list.map(crons, fn(cron) { #(cron.0, cron.1) }),
                secrets(app),
              )
                |> with_faces(app, declared, faces),
            )
          let others =
            list.filter(back_files, fn(file) {
              file.path != "src/gen/build.mjs"
            })
            |> list.append(live_socket.files())
          let input =
            deploy_hash(units, stars, app_queries, [
              shell,
              ..list.append(generated, others)
            ])
          let files =
            list.flatten([
              others,
              [
                back.build_file(declared, header, input),
                shell,
                File(
                  path: "src/gen/targets.json",
                  text: targets_json(app, units, declared, input, crons, faces),
                ),
              ],
            ])
          #(files, star_notes(stars, label))
        }
        False -> #(back_files, [])
      }
    None -> #(back_files, [])
  }
}

// ── 面(yumemi-016-c8)──────────────────────────────────────────────────────────

/// 面ごとの静的な file に、この回の生成物(`<面>/priv/static/` の下)を重ねる。生成物の hash は字の sha256 の頭 12 桁で、
/// 束ねた後に書き替わる `_yumemi/client.mjs` は空。道の順に並べる
fn face_statics(faces: List(Face), generated: List(File)) -> List(Face) {
  list.map(faces, fn(face) {
    let head = face.name <> "/priv/static"
    let made =
      list.filter_map(generated, fn(file) {
        case string.split_once(file.path, head) {
          Ok(#("", rest)) ->
            case string.starts_with(rest, "/") {
              True ->
                Ok(
                  #(rest, case rest == rebundled {
                    True -> ""
                    False -> digest.short(file.text)
                  }),
                )
              False -> Error(Nil)
            }
          _ -> Error(Nil)
        }
      })
    let on_disk =
      list.filter_map(face.statics, fn(row) {
        case list.key_find(made, row.0), row.0 == rebundled {
          Ok(_), _ -> Error(Nil)
          Error(_), True -> Ok(#(row.0, ""))
          Error(_), False -> Ok(row)
        }
      })
    Face(
      ..face,
      statics: list.append(on_disk, made)
        |> list.sort(fn(a, b) { string.compare(a.0, b.0) }),
    )
  })
}

/// 面の入口の module の、app の dir からの道(`targets.json` の `faces` の `module`)。`FaceEntry` を宣言した面は ★ の
/// `<面の dir>/<module>.mjs`(面の dir からの道、`src/` の外 ── gleam の build に写らないので面の dir の file を指す)、無ければ
/// 面の build の生成の shell
fn face_build_path(declared: List(model.Target), face: Face) -> String {
  let entry =
    list.flat_map(declared, fn(target) {
      case target {
        model.LambdaTarget(faces: entries) -> entries
        model.WorkersTarget -> []
      }
    })
    |> list.find(fn(entry) { entry.face == face.name })
  case entry {
    Ok(model.FaceEntry(module: module, ..)) ->
      face.dir <> "/" <> module <> ".mjs"
    Error(_) ->
      face.dir <> "/build/dev/javascript/" <> face.package <> "/gen/shell.mjs"
  }
}

/// 殻(`<app>/build/dev/javascript/<app>/gen/shell.lambda.mjs`)から面の入口の module への import の道
fn face_import(declared: List(model.Target), face: Face) -> String {
  "../../../../../" <> face_build_path(declared, face)
}

fn face_binding(face: Face) -> String {
  "face_" <> string.replace(face.name, "-", "_")
}

/// 面を持つ app の殻に、面の import と振り分けの表(`faces`)・静的な file の表(`statics`)を足し、`lambda` に渡す。面を
/// 持たない app の殻は変えない
fn with_faces(
  shell: String,
  app: App,
  declared: List(model.Target),
  faces: List(Face),
) -> String {
  case faces {
    [] -> shell
    _ -> {
      let imports =
        list.map(faces, fn(face) {
          "import * as "
          <> face_binding(face)
          <> " from "
          <> quoted(face_import(declared, face))
          <> ";\n"
        })
        |> string.concat
      let names = list.map(faces, fn(face) { face.name })
      // 入口の宣言の順(app の `http.mjs` の host の照合と同じく、先に当たった入口を取る)
      let routes =
        list.map(app.entries, fn(entry) {
          "{host:"
          <> quoted(string.uppercase(entry.name) <> "_HOST")
          <> ",prefix:"
          <> quoted(entry.prefix)
          <> ",face:"
          <> case list.contains(names, entry.name) {
            True -> quoted(entry.name)
            False -> "null"
          }
          <> "}"
        })
      let media = case app.server.media {
        Some(media) -> quoted(trim_slash(media.path))
        None -> "null"
      }
      let modules =
        list.map(faces, fn(face) {
          quoted(face.name) <> ":" <> face_binding(face)
        })
      let statics =
        list.map(faces, fn(face) {
          quoted(face.name)
          <> ":["
          <> string.join(
            list.map(face.statics, fn(row) {
              "["
              <> quoted(row.0)
              <> ","
              <> quoted(content_type(row.0))
              <> ","
              <> case row.1 {
                "" -> "null"
                hash -> quoted(hash)
              }
              <> "]"
            }),
            ",",
          )
          <> "]"
        })
      let assert Ok(#(head, rest)) = string.split_once(shell, "const observe=")
      let assert Ok(#(body, _)) =
        string.split_once(
          rest,
          "export const handler=lambda(app,{build,crons,secrets,count,sockets});\n",
        )
      head
      <> imports
      <> "const observe="
      <> body
      <> "const faces={routes:["
      <> string.join(routes, ",")
      <> "],media:"
      <> media
      <> ",modules:{"
      <> string.join(modules, ",")
      <> "}};\n"
      <> "const statics={"
      <> string.join(statics, ",")
      <> "};\n"
      <> "export const handler=lambda(app,{build,crons,secrets,count,sockets,faces,statics});\n"
    }
  }
}

fn quoted(text: String) -> String {
  "'"
  <> text
  |> string.replace("\\", "\\\\")
  |> string.replace("'", "\\'")
  <> "'"
}

/// 静的な file の content-type(拡張子から。知らない拡張子は `application/octet-stream`)。字の形には `charset=utf-8` を付ける
pub fn content_type(path: String) -> String {
  let name = case list.last(string.split(path, "/")) {
    Ok(name) -> name
    Error(_) -> path
  }
  let extension = case string.split(name, ".") {
    [_, _, ..] as parts ->
      case list.last(parts) {
        Ok(last) -> string.lowercase(last)
        Error(_) -> ""
      }
    _ -> ""
  }
  case extension {
    "html" | "htm" -> "text/html; charset=utf-8"
    "css" -> "text/css; charset=utf-8"
    "js" | "mjs" | "cjs" -> "text/javascript; charset=utf-8"
    "json" | "map" -> "application/json; charset=utf-8"
    "webmanifest" -> "application/manifest+json; charset=utf-8"
    "txt" -> "text/plain; charset=utf-8"
    "md" -> "text/markdown; charset=utf-8"
    "csv" -> "text/csv; charset=utf-8"
    "xml" -> "application/xml; charset=utf-8"
    "svg" -> "image/svg+xml"
    "png" -> "image/png"
    "jpg" | "jpeg" -> "image/jpeg"
    "gif" -> "image/gif"
    "webp" -> "image/webp"
    "avif" -> "image/avif"
    "ico" -> "image/x-icon"
    "woff" -> "font/woff"
    "woff2" -> "font/woff2"
    "ttf" -> "font/ttf"
    "otf" -> "font/otf"
    "pdf" -> "application/pdf"
    "wasm" -> "application/wasm"
    "mp4" -> "video/mp4"
    "webm" -> "video/webm"
    "mp3" -> "audio/mpeg"
    "wav" -> "audio/wav"
    _ -> "application/octet-stream"
  }
}

// ── 版の印の hash ─────────────────────────────────────────────────────────────

/// health・`build.mjs`・`targets.json` の `input`。yumemi の `release`、★(Gleam・`src/` の下の生成の印の無い file・SQL)と
/// `manifest.toml`、`src/` の下の生成物(`build.mjs`・`targets.json` を除く)を道の順に「印 道\n中身」で並べた sha256 の頭 12 桁。
/// ★ の file のうち、この回に生成器が書く道(印の無い `targets.json` ほか)は ★ でなく生成物の側で数える。
pub fn deploy_hash(
  units: List(Unit),
  stars: List(#(String, String)),
  app_queries: List(#(String, String)),
  generated: List(File),
) -> String {
  let star_gleam =
    list.map(units, fn(unit) { #("src/" <> unit.path <> ".gleam", unit.text) })
  let written =
    list.map(generated, fn(file) { file.path })
    |> list.append(["src/gen/build.mjs", "src/gen/targets.json"])
  let star_files =
    list.filter(stars, fn(star) { !list.contains(written, star.0) })
  let star_sql =
    list.map(app_queries, fn(query) {
      #("db/queries/" <> query.0 <> ".sql", query.1)
    })
  let made =
    generated
    |> list.filter(fn(file) {
      string.starts_with(file.path, "src/")
      && file.path != "src/gen/build.mjs"
      && file.path != "src/gen/targets.json"
    })
    |> list.map(fn(file) { #(file.path, file.text) })
  let section = fn(mark, rows: List(#(String, String))) {
    rows
    |> list.sort(fn(a, b) { string.compare(a.0, b.0) })
    |> list.map(fn(row) { mark <> " " <> row.0 <> "\n" <> row.1 })
  }
  list.flatten([
    ["yumemi " <> release],
    section("★", list.flatten([star_gleam, star_files, star_sql])),
    section("gen", made),
  ])
  |> string.join("\n\u{0}\n")
  |> digest.short
}

// ── cron ─────────────────────────────────────────────────────────────────────

/// (Workers の式, Scheduler の式, 出どころ)。`server.cron` の式(写せない式は第 59 条が止めるので外す)と、行ごとの時刻の
/// 起床の毎分の式(`wakes` を宣言した app だけ、`* * * * *`、yumemi-016-b5)と、framework の数える口の集計の式(器 `Store` に
/// 数える面のある app だけ、`0 1 * * *`)。同じ式は先の行だけを残す(`server.cron` に毎分の式があれば `wakes` の行を重ねない)。
pub fn crons(app: App) -> List(#(String, String, String)) {
  let declared =
    app.server.cron
    |> list.map(fn(cron) { #(cron.schedule, "server.cron") })
  let woken = case app.server.wakes {
    [] -> []
    _ -> [#(wake.schedule, "server.wakes")]
  }
  let framework = case pageview.stored(app) {
    True -> [#(pageview.rollup_schedule, "framework: counting sink rollup")]
    False -> []
  }
  let base =
    list.flatten([declared, woken, framework])
    |> list.fold([], fn(rows, row) {
      case
        list.any(rows, fn(seen: #(String, String, String)) { seen.0 == row.0 })
      {
        True -> rows
        False ->
          case targets.scheduler(row.0) {
            Ok(scheduler) -> list.append(rows, [#(row.0, scheduler, row.1)])
            Error(_) -> rows
          }
      }
    })
  case app.server.auth {
    Some(_) ->
      case
        list.any(base, fn(row: #(String, String, String)) {
          row.0 == "* * * * *"
        })
      {
        True -> base
        False ->
          list.append(base, [
            #("* * * * *", "cron(* * * * ? *)", "framework: auth_task retry"),
          ])
      }
    None -> base
  }
}

// ── env の表 ──────────────────────────────────────────────────────────────────

/// 1 行:名、置き場(`vars` は Lambda の env の字、`secret` は Secrets Manager)、誰が読むか(`framework` か `app`)、出どころ、
/// 注(無ければ "")。
pub type EnvRow {
  EnvRow(name: String, kind: String, by: String, source: String, note: String)
}

/// framework の runtime が名を決め打ちで読む env(`server/*.mjs` の `t.vars`・`t.secret`・`env.<名>`)。app の宣言に依らず
/// 全部を載せる(任意の名は出どころにそう書く)。Workers だけの binding(`YUMEMI_LIVE`・`OUTBOX`・`MEDIA` ほか)と、Lambda が
/// 定義する名(`AWS_REGION` ほか)は載せない。
fn framework_env() -> List(EnvRow) {
  let row = fn(name, kind, source) {
    EnvRow(name, kind, "framework", source, "")
  }
  [
    EnvRow(
      "DATABASE_URL",
      "vars",
      "framework",
      "the Postgres connection string (driver.mjs reads it from env directly; without it every request fails)",
      "the connection string holds the password and sits in the Lambda env in the clear (moving it to Secrets Manager is later work)",
    ),
    row(
      "DATABASE_READ_TIMEOUT_MS",
      "vars",
      "the read timeout in ms (optional; the driver's default without it)",
    ),
    row(
      "DLEAM_SQL_ENDPOINT",
      "vars",
      "where SQL over HTTP is sent (optional; the host of the connection string without it)",
    ),
    row(
      "SECRET_HMAC",
      "secret",
      "the HMAC key for the token digests of API keys, claims and grants",
    ),
    row(
      "COOKIE_DOMAIN",
      "vars",
      "the Domain of the session and browser cookies",
    ),
    row(
      "IDEMPOTENCY_HASH_KEY",
      "secret",
      "the key for the idempotency key's request_hash (32 characters or more; needed for keyed writes)",
    ),
    row(
      "IDEMPOTENCY_HASH_KEY_PREVIOUS",
      "secret",
      "the previous idempotency key (optional; only while rotating)",
    ),
    row(
      "IDEMPOTENCY_RETENTION_HOURS",
      "vars",
      "how long idempotency keys are kept (optional; a positive number; 24 by default)",
    ),
    row(
      "YUMEMI_LIVE_KEY",
      "secret",
      "the HMAC key for live tokens (32 characters or more)",
    ),
    row(
      "YUMEMI_LIVE_KEY_PREVIOUS",
      "secret",
      "the previous key for live tokens (optional; only while rotating)",
    ),
    EnvRow(
      "YUMEMI_LIVE_ENDPOINT",
      "vars",
      "framework",
      "the @connections endpoint of the live API Gateway WebSocket (https://<api-id>.execute-api.<region>.amazonaws.com/<stage>; optional; without it there is no token and no signal)",
      "the execution role needs execute-api:ManageConnections",
    ),
    row(
      "MCP_AUTHORIZATION_SERVER",
      "vars",
      "the URL of the authorization server the MCP endpoint's metadata names (optional; empty without an IdP)",
    ),
    row(
      "ISOLATE_MARKER",
      "vars",
      "the test marker (optional; works only at 1; do not set it in production)",
    ),
    row(
      queue_url,
      "vars",
      "the URL of the SQS queue the outbox is sent to (without it the outbox is not sent and stays for the cron sweep)",
    ),
    row(
      origin_secret,
      "secret",
      "the value of "
        <> origin_header
        <> " that CloudFront adds toward the origin",
    ),
    EnvRow(
      system.app_key,
      "secret",
      "framework",
      "the HMAC key for signing AppSystem HTTP (<prefix>/_yumemi/system/app/…, called by the IdP) (32 characters or more)",
      system.app_key_note,
    ),
    EnvRow(
      system.app_key <> "_PREVIOUS",
      "secret",
      "framework",
      "the previous key for the signature above (optional; accepted only while rotating)",
      system.app_key_note,
    ),
  ]
}

/// `database: Postgres(env)` を宣言した app(0.20.0、D2):宣言した名の行(接続文字列、`postgres.mjs` の `postgresPool` が読む)を
/// app の行の後に足し、framework の行から Neon の HTTP の口(`driver.mjs`)だけが読む `DATABASE_URL`・`DLEAM_SQL_ENDPOINT` を
/// 落とす(Postgres を宣言した app の束に `driver.mjs` は入らない。名に `DATABASE_URL` を宣言したら、その名は宣言の行になる)。
/// 宣言の無い app・`NeonHttp` は 0.19.0 と同じ表。
fn database_env(app: App) -> #(List(EnvRow), List(String)) {
  case app.server.database {
    Some(model.PostgresDatabase(env: env)) -> #(
      [
        EnvRow(
          env,
          "vars",
          "app",
          "the Postgres connection string of database Postgres(env:) (postgres.mjs reads it and keeps its connections within the execution environment; without it every request fails)",
          "the connection string holds the password and sits in the Lambda env in the clear (moving it to Secrets Manager is later work)",
        ),
      ],
      ["DATABASE_URL", "DLEAM_SQL_ENDPOINT"],
    )
    Some(model.NeonHttpDatabase) | None -> #([], [])
  }
}

/// `auth` 宣言時に App 側の `targets.json` へ追加する framework env 行(`spec-01`)。
fn auth_framework_env(app: App) -> List(EnvRow) {
  case app.server.auth {
    None -> []
    Some(_) -> [
      EnvRow(
        "AUTH_URL",
        "vars",
        "framework",
        "https origin of the IdP (used when service binding AUTH is absent, e.g. on Lambda)",
        "",
      ),
      EnvRow(
        "YUMEMI_AUTH_SYSTEM_KEY",
        "secret",
        "framework",
        "HMAC key for signing AuthSystem HTTP requests to the IdP (32 characters or more; must differ from YUMEMI_APP_SYSTEM_KEY)",
        "",
      ),
    ]
  }
}

/// app の宣言が読む名(第 62 条と同じ表)と、framework が決め打ちで読む名。同じ名は先の行(app の宣言)を残す。
pub fn env_table(app: App) -> List(EnvRow) {
  let #(database_rows, unused) = database_env(app)
  list.flatten([
    targets.env_rows(app)
      |> list.map(fn(row) {
        EnvRow(
          row.1,
          row.2,
          "app",
          row.0,
          case list.contains(system.key_names(app), row.1) {
            True -> system.key_note
            False -> ""
          },
        )
      }),
    database_rows,
    auth_framework_env(app),
    framework_env()
      |> list.filter(fn(row) { !list.contains(unused, row.name) }),
  ])
  |> list.fold([], fn(rows, row: EnvRow) {
    case list.any(rows, fn(seen: EnvRow) { seen.name == row.name }) {
      True -> rows
      False -> list.append(rows, [row])
    }
  })
}

/// Secrets Manager から読む名(`env_table` の秘密)
pub fn secrets(app: App) -> List(String) {
  env_table(app)
  |> list.filter(fn(row) { row.kind == "secret" })
  |> list.map(fn(row) { row.name })
}

// ── targets.json ──────────────────────────────────────────────────────────────

type Json {
  Text(String)
  Flag(Bool)
  Number(Int)
  Items(List(Json))
  Fields(List(#(String, Json)))
}

fn targets_json(
  app: App,
  units: List(Unit),
  declared: List(model.Target),
  input: String,
  crons: List(#(String, String, String)),
  faces: List(Face),
) -> String {
  // 長い prefix から(`/api/admin` を `/api` より先に)
  let prefixes =
    list.map(app.entries, fn(entry) { entry.prefix })
    |> list.unique
    |> list.sort(fn(a, b) {
      case int.compare(string.length(b), string.length(a)) {
        order.Eq -> string.compare(a, b)
        other -> other
      }
    })
  let receives = back.queue_kinds(app, units) != []
  // CloudFront の behavior は上から先に当たるので、狭い順:auth(SharedHost 時) → live → media → 長い prefix → *
  let auth_paths = case app.server.auth {
    Some(auth) ->
      case auth.host {
        model.SharedHost(..) ->
          list.flatten([
            [
              Fields([#("pattern", Text("/auth/*")), #("origin", Text("auth"))]),
              Fields([#("pattern", Text("/oauth/*")), #("origin", Text("auth"))]),
              Fields([
                #("pattern", Text("/.well-known/oauth-authorization-server")),
                #("origin", Text("auth")),
              ]),
            ],
            case auth.short_tokens {
              Some(_) -> [
                Fields([
                  #("pattern", Text("/.well-known/jwks.json")),
                  #("origin", Text("auth")),
                ]),
              ]
              None -> []
            },
            case auth.security_txt {
              Some(_) -> [
                Fields([
                  #("pattern", Text("/.well-known/security.txt")),
                  #("origin", Text("auth")),
                ]),
              ]
              None -> []
            },
          ])
        model.OwnHost(..) -> []
      }
    None -> []
  }
  let paths =
    list.flatten([
      auth_paths,
      list.map(prefixes, fn(prefix) {
        Fields([
          #("pattern", Text(prefix <> "/_yumemi/live")),
          #("origin", Text("live")),
        ])
      }),
      case app.server.media {
        Some(media) -> [
          Fields([
            #("pattern", Text(trim_slash(media.path) <> "/*")),
            #("origin", Text("media")),
          ]),
        ]
        None -> []
      },
      list.map(prefixes, fn(prefix) {
        Fields([
          #("pattern", Text(prefix <> "/*")),
          #("origin", Text("lambda")),
        ])
      }),
      // 面を持つ app は残り全部(面の頁と静的な file)も同じ関数へ(yumemi-016-c8)。CloudFront の既定の behavior
      case faces {
        [] -> []
        _ -> [
          Fields([#("pattern", Text("*")), #("origin", Text("lambda"))]),
        ]
      },
    ])
  Fields([
    #("yumemi", Text(release)),
    #("input", Text(input)),
    #(
      "targets",
      Items(
        list.map(declared, fn(target) {
          case target {
            model.WorkersTarget -> Text("workers")
            model.LambdaTarget(..) -> Text("lambda")
          }
        }),
      ),
    ),
    #(
      "function",
      Fields([
        #("module", Text("src/gen/shell.lambda.mjs")),
        #("export", Text("handler")),
        #("runtime", Text("nodejs24.x")),
        #("invokeMode", Text("RESPONSE_STREAM")),
        #("authType", Text("NONE")),
      ]),
    ),
    #(
      "env",
      Items(
        list.map(env_table(app), fn(row) {
          Fields(
            list.append(
              [
                #("name", Text(row.name)),
                #("kind", Text(row.kind)),
                #("by", Text(row.by)),
                #("source", Text(row.source)),
              ],
              case row.note {
                "" -> []
                note -> [#("note", Text(note))]
              },
            ),
          )
        }),
      ),
    ),
    #(
      "crons",
      Items(
        list.map(crons, fn(cron) {
          Fields([
            #("workers", Text(cron.0)),
            #("scheduler", Text(cron.1)),
            #("timezone", Text("UTC")),
            #("source", Text(cron.2)),
            #(
              "input",
              Fields([
                #("yumemi", Text("cron")),
                #("cron", Text(cron.0)),
                #("at", Text("<aws.scheduler.scheduled-time>")),
              ]),
            ),
          ])
        }),
      ),
    ),
    #(
      "queue",
      Fields([
        #("receives", Flag(receives)),
        #("env", Text(queue_url)),
        #("reportBatchItemFailures", Flag(True)),
        #("maximumConcurrency", Number(2)),
      ]),
    ),
    #(
      "faces",
      Items(
        list.map(faces, fn(face) {
          Fields([
            #("face", Text(face.name)),
            #("dir", Text(face.dir)),
            #("module", Text(face_build_path(declared, face))),
          ])
        }),
      ),
    ),
    #(
      "statics",
      Items(
        list.map(faces, fn(face) {
          Fields([
            #("face", Text(face.name)),
            #("from", Text(face.dir <> "/priv/static")),
            #("to", Text("static/" <> face.name)),
            #("files", Number(list.length(face.statics))),
          ])
        }),
      ),
    ),
    #(
      "cloudfront",
      Fields([
        #("paths", Items(paths)),
        #(
          "originHeader",
          Fields([
            #("name", Text(origin_header)),
            #("secret", Text(origin_secret)),
          ]),
        ),
        #("originRequestPolicy", Text("AllViewerExceptHostHeader")),
        #(
          "viewerRequest",
          Fields([
            #("runtime", Text("cloudfront-js-2.0")),
            #("code", Text(viewer_request)),
          ]),
        ),
        #(
          "notes",
          Items(
            list.append(
              [
                Text(
                  "paths match from the top (they are listed narrowest first); create the behaviors in this order",
                ),
                Text(
                  "attach the viewerRequest Function to viewer-request of every behavior; it overwrites x-forwarded-host from the viewer's Host every time. If the viewer's x-forwarded-host reached the origin as is, a user could claim any <NAME>_HOST of the app",
                ),
              ],
              case faces {
                [] -> []
                _ -> [
                  Text(
                    "the module of faces is the face's entrance after gleam build in the face's dir (the shell imports it by a relative path); put the from of statics at to in the function bundle (the shell reads from to under LAMBDA_TASK_ROOT)",
                  ),
                ]
              },
            ),
          ),
        ),
      ]),
    ),
  ])
  |> render("")
  <> "\n"
}

fn trim_slash(path: String) -> String {
  case string.ends_with(path, "/") {
    True -> trim_slash(string.drop_end(path, 1))
    False -> path
  }
}

fn render(value: Json, indent: String) -> String {
  let inner = indent <> "  "
  case value {
    Text(text) -> json_string(text)
    Flag(True) -> "true"
    Flag(False) -> "false"
    Number(n) -> int.to_string(n)
    Items([]) -> "[]"
    Items(items) ->
      "[\n"
      <> string.join(
        list.map(items, fn(item) { inner <> render(item, inner) }),
        ",\n",
      )
      <> "\n"
      <> indent
      <> "]"
    Fields([]) -> "{}"
    Fields(fields) ->
      "{\n"
      <> string.join(
        list.map(fields, fn(field) {
          inner <> json_string(field.0) <> ": " <> render(field.1, inner)
        }),
        ",\n",
      )
      <> "\n"
      <> indent
      <> "}"
  }
}

// ── ★ の警告 ─────────────────────────────────────────────────────────────────

/// ★ の JS(`src/` の下の `.mjs`・`.js`・`.cjs`)が Workers の部品に触れていれば 1 行(exit 0)。最初の 1 か所を
/// 「字(`src/` からの道:行)」で名指し、残りを数える。
pub fn star_notes(stars: List(#(String, String)), label: String) -> List(Note) {
  let found =
    stars
    |> list.filter_map(fn(star) {
      case string.split_once(star.0, "src/") {
        Ok(#("", rest)) ->
          case list.any([".mjs", ".js", ".cjs"], string.ends_with(rest, _)) {
            True -> Ok(#(rest, star.1))
            False -> Error(Nil)
          }
        _ -> Error(Nil)
      }
    })
    |> list.flat_map(fn(star) {
      gear.workers_parts(star.1)
      |> list.map(fn(part) {
        let place = star.0 <> ":" <> int.to_string(part.0) <> ")"
        // 走査の字が `(` で終わる呼び(`env.MEDIA.get(`)は、その `(` を落として場所を括弧で添える(Y3 design §2.2 の 8 の形)
        case string.ends_with(part.1, "(") {
          True -> string.drop_end(part.1, 1) <> " (" <> place
          False -> part.1 <> " (" <> place
        }
      })
    })
  case found {
    [] -> []
    [first, ..rest] -> [
      Note(
        class: stop.Warning,
        text: label
          <> ": ★ touches Workers parts: "
          <> first
          <> case rest {
          [] -> ""
          _ -> " and " <> int.to_string(list.length(rest)) <> " more places"
        }
          <> " — this does not run on Lambda",
      ),
    ]
  }
}
