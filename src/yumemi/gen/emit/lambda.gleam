//// Lambda の殻と deploy の表(0.16.0、yumemi-016-c4b)── `server.targets` に `Lambda` を宣言した app にだけ、back の生成物の
//// 後に次を書く。宣言しない app(`Lambda` の無い app)には何も足さず、back の生成物は 1 字も変わらない。設計の正典は tech
//// `_drafts/yumemi-lambda/design.v0.md` の「生成器の出力」「契約の働き 1・2・4」「新しい条文」。
////
//// | file | 中身 |
//// |---|---|
//// | `src/gen/shell.lambda.mjs` | `export const handler = lambda(app, {build, crons, secrets})`(`back.lambda_shell`) |
//// | `src/gen/targets.json` | deploy の台本が読む表:関数の入口、env の名(字・秘密の別)、cron の式の組、SQS の受け、CloudFront の割り |
//// | `src/gen/build.mjs` | back が書いた版の印の `input` を、生成物と ★ の中身まで含めた hash(`deploy_hash`)に替えて書き直す |
////
//// 版の印の `input`(C2 のゲート 2 の P1-2 の裁定):宣言の字の hash(`back.back_hash`)だけでは、Service の ★ や ★ の JS を
//// 替えた待機の側を見分けられない(障害 F4)。`deploy_hash` は app の ★(`src/**/*.gleam`・`src/**/*.{mjs,js,cjs}`・
//// `db/queries/**/*.sql`)と、この回の app の側の生成物(`src/` の下、`build.mjs`・`targets.json` を除く)を道の順に並べた
//// sha256 の頭 12 桁。`back_hash` は生成物の頭の印にも使うので替えず、この hash は health・`build.mjs`・`targets.json` の
//// `input` にだけ使う。
////
//// ★ の警告(条でない、exit 0):★ の JS が Workers の部品に触れていれば 1 行(`gear.workers_parts` の走査)。★ は利用者の
//// 責任なので止めない。

import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/back
import yumemi/gen/emit/hash
import yumemi/gen/emit/pageview
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/gear
import yumemi/gen/model.{type App}
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/targets

@external(javascript, "./lambda_ffi.mjs", "star_scripts")
pub fn star_scripts(app_dir: String) -> List(#(String, String))

@external(javascript, "../../gen_ffi.mjs", "json_string")
fn json_string(text: String) -> String

/// 版の印(`build.mjs` の `yumemi`)と揃える
const release = "0.16.0"

/// CloudFront が origin へ付ける秘密の header と、その値の秘密の名(`target/lambda.mjs` と同じ)
const origin_header = "x-yumemi-origin-secret"

const origin_secret = "YUMEMI_ORIGIN_SECRET"

const queue_url = "YUMEMI_OUTBOX_QUEUE_URL"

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
/// `generated` はこの回の back の外の生成物(面のものも混じる ── `src/` の下だけを hash に入れる)、`stars` は ★ の JS
/// (`star_scripts`)、`label` は警告の頭に出す app の名(app の dir の名)。
pub fn emit(
  app: App,
  units: List(Unit),
  hashes: hash.Hashes,
  app_queries: List(#(String, String)),
  generated: List(File),
  back_files: List(File),
  stars: List(#(String, String)),
  label: String,
) -> #(List(File), List(Note)) {
  case app.server.targets {
    Some(declared) ->
      case targets.has_lambda(declared) {
        True -> {
          let header = back.back_hash(units, hashes)
          let crons = crons(app)
          let shell =
            File(
              path: "src/gen/shell.lambda.mjs",
              text: back.lambda_shell(
                app,
                header,
                list.map(crons, fn(cron) { #(cron.0, cron.1) }),
                secrets(app),
              ),
            )
          let others =
            list.filter(back_files, fn(file) {
              file.path != "src/gen/build.mjs"
            })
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
                  text: targets_json(app, units, declared, input, crons),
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

// ── 版の印の hash ─────────────────────────────────────────────────────────────

/// health・`build.mjs`・`targets.json` の `input`。★ の 3 種と、`src/` の下の生成物(`build.mjs`・`targets.json` を除く)を
/// 道の順に「印 道\n中身」で並べた sha256 の頭 12 桁。
pub fn deploy_hash(
  units: List(Unit),
  stars: List(#(String, String)),
  app_queries: List(#(String, String)),
  generated: List(File),
) -> String {
  let star_gleam =
    list.map(units, fn(unit) { #("src/" <> unit.path <> ".gleam", unit.text) })
  let star_js = list.map(stars, fn(star) { #("src/" <> star.0, star.1) })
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
    section("★", list.flatten([star_gleam, star_js, star_sql])),
    section("gen", made),
  ])
  |> string.join("\n\u{0}\n")
  |> digest.short
}

// ── cron ─────────────────────────────────────────────────────────────────────

/// (Workers の式, Scheduler の式, 出どころ)。`server.cron` の式(写せない式は第 59 条が止めるので外す)と、framework の
/// 数える口の集計の式(器 `Store` に数える面のある app だけ、`0 1 * * *`)。
pub fn crons(app: App) -> List(#(String, String, String)) {
  let declared =
    app.server.cron
    |> list.map(fn(cron) { #(cron.schedule, "server.cron") })
  let framework = case pageview.stored(app) {
    True -> [#(pageview.rollup_schedule, "framework: 数える口の集計")]
    False -> []
  }
  list.append(declared, framework)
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

/// (名, "vars" か "secret", 出どころ)。app の宣言が読む名(第 62 条と同じ表)と、framework が持つ 2 つの名。
pub fn env_table(app: App) -> List(#(String, String, String)) {
  list.append(
    targets.env_rows(app)
      |> list.map(fn(row) { #(row.1, row.2, row.0) }),
    [
      #(
        queue_url,
        "vars",
        "framework: outbox を送る SQS の queue の URL(無ければ outbox は送らず、cron の sweep の側に残る)",
      ),
      #(
        origin_secret,
        "secret",
        "framework: CloudFront が origin へ付ける " <> origin_header <> " の値",
      ),
    ],
  )
  |> list.fold([], fn(rows, row) {
    case
      list.any(rows, fn(seen: #(String, String, String)) { seen.0 == row.0 })
    {
      True -> rows
      False -> list.append(rows, [row])
    }
  })
}

/// Secrets Manager から読む名(`env_table` の秘密)
pub fn secrets(app: App) -> List(String) {
  env_table(app)
  |> list.filter(fn(row) { row.1 == "secret" })
  |> list.map(fn(row) { row.0 })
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
) -> String {
  let prefixes =
    list.map(app.entries, fn(entry) { entry.prefix }) |> list.unique
  let receives = back.queue_kinds(app, units) != []
  let paths =
    list.flatten([
      list.map(prefixes, fn(prefix) {
        Fields([
          #("pattern", Text(prefix <> "/*")),
          #("origin", Text("lambda")),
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
          #("pattern", Text(prefix <> "/_yumemi/live")),
          #("origin", Text("live")),
        ])
      }),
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
          Fields([
            #("name", Text(row.0)),
            #("kind", Text(row.1)),
            #("source", Text(row.2)),
          ])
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
    #("statics", Items([])),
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
          Items([
            Text(
              "viewerRequest の Function を全ての behavior の viewer-request に付け、x-forwarded-host を viewer の Host から毎回上書きする。viewer の x-forwarded-host をそのまま origin へ通すと、利用者が app のどの <NAME>_HOST でも名乗れる",
            ),
          ]),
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

/// ★ の JS が Workers の部品に触れていれば 1 行(exit 0)。最初の 1 か所を「字(道:行)」で名指し、残りを数える。
pub fn star_notes(stars: List(#(String, String)), label: String) -> List(Note) {
  let found =
    list.flat_map(stars, fn(star) {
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
