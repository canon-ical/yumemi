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
    True -> [#(pageview.rollup_schedule, "framework: 数える口の集計")]
    False -> []
  }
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
      "Postgres の接続の字(driver.mjs が env から直に読む。無ければ全部の要求が落ちる)",
      "接続の字に password を含む。Lambda の env に素で載る(Secrets Manager へ移すのは後の便)",
    ),
    row(
      "DATABASE_READ_TIMEOUT_MS",
      "vars",
      "読みの timeout の ms(任意、無ければ driver の既定)",
    ),
    row("DLEAM_SQL_ENDPOINT", "vars", "SQL の HTTP の送り先(任意、無ければ接続の字の host)"),
    row(
      "SECRET_HMAC",
      "secret",
      "API key・claim・grant の token の digest の HMAC の鍵",
    ),
    row("COOKIE_DOMAIN", "vars", "session と browser の cookie の Domain"),
    row(
      "IDEMPOTENCY_HASH_KEY",
      "secret",
      "冪等キーの request_hash の鍵(32 字以上、鍵付きの書きに要る)",
    ),
    row("IDEMPOTENCY_HASH_KEY_PREVIOUS", "secret", "冪等キーの前の鍵(任意、差し替えの間だけ)"),
    row("IDEMPOTENCY_RETENTION_HOURS", "vars", "冪等キーを持つ時間(任意、正の数、既定 24)"),
    row("YUMEMI_LIVE_KEY", "secret", "live の札の HMAC の鍵(32 字以上)"),
    row("YUMEMI_LIVE_KEY_PREVIOUS", "secret", "live の札の前の鍵(任意、差し替えの間だけ)"),
    EnvRow(
      "YUMEMI_LIVE_ENDPOINT",
      "vars",
      "framework",
      "live の API Gateway の WebSocket の @connections の endpoint(https://<api-id>.execute-api.<region>.amazonaws.com/<stage>、任意、無ければ札も合図も無い)",
      "実行ロールに execute-api:ManageConnections が要る",
    ),
    row(
      "MCP_AUTHORIZATION_SERVER",
      "vars",
      "MCP の口の metadata が名指す認可サーバーの URL(任意、IdP が無ければ空)",
    ),
    row("ISOLATE_MARKER", "vars", "test の印(任意、1 のときだけ効く。本番には置かない)"),
    row(
      queue_url,
      "vars",
      "outbox を送る SQS の queue の URL(無ければ outbox は送らず、cron の sweep の側に残る)",
    ),
    row(
      origin_secret,
      "secret",
      "CloudFront が origin へ付ける " <> origin_header <> " の値",
    ),
    EnvRow(
      system.app_key,
      "secret",
      "framework",
      "AppSystem の HTTP(<prefix>/_yumemi/system/app/…、IdP が呼ぶ)の署名の HMAC の鍵(32 字以上)",
      system.app_key_note,
    ),
    EnvRow(
      system.app_key <> "_PREVIOUS",
      "secret",
      "framework",
      "上の署名の前の鍵(任意、差し替えの間だけ受ける)",
      system.app_key_note,
    ),
  ]
}

/// app の宣言が読む名(第 62 条と同じ表)と、framework が決め打ちで読む名。同じ名は先の行(app の宣言)を残す。
pub fn env_table(app: App) -> List(EnvRow) {
  list.append(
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
    framework_env(),
  )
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
  // CloudFront の behavior は上から先に当たるので、狭い順:live → media → 長い prefix
  let paths =
    list.flatten([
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
                Text("paths は上から先に当たる(狭い順に並べてある)。behavior はこの順に作る"),
                Text(
                  "viewerRequest の Function を全ての behavior の viewer-request に付け、x-forwarded-host を viewer の Host から毎回上書きする。viewer の x-forwarded-host をそのまま origin へ通すと、利用者が app のどの <NAME>_HOST でも名乗れる",
                ),
              ],
              case faces {
                [] -> []
                _ -> [
                  Text(
                    "faces の module は面の dir で gleam build した後の面の入口(殻が相対の道で import する)。statics の from を関数の束の to に置く(殻は LAMBDA_TASK_ROOT の下の to から読む)",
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
        // 走査の字が `(` で終わる呼び(`env.MEDIA.get(`)は、その `(` に場所を入れる(design.v0 の文例の形)
        case string.ends_with(part.1, "(") {
          True -> part.1 <> place
          False -> part.1 <> "(" <> place
        }
      })
    })
  case found {
    [] -> []
    [first, ..rest] -> [
      Note(
        class: stop.Warning,
        text: label
          <> ": ★ が Workers の部品に触れている ── "
          <> first
          <> case rest {
          [] -> ""
          _ -> "ほか " <> int.to_string(list.length(rest)) <> " か所"
        }
          <> "。Lambda では動かない",
      ),
    ]
  }
}
