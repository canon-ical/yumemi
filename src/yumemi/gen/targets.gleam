//// 指し先の宣言(`server.targets`、0.16.0)の条文 ── 第 58・61・62 条(yumemi-016-c2)・第 60 条(yumemi-016-b4)。`targets` を宣言した app
//// だけを見る。宣言の無い app(`None`、`[Workers]` と読む)は 1 行も出さず、生成物も止まり方も 0.15.0 と変わらない。
//// 設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「新しい条文」。
////
//// - 第 58 条 指し先の宣言(exit 4):`targets` が空、同じ指し先が 2 つ、`FaceEntry` の面が入口に無い。
////   `FaceEntry` の module の file(面の dir からの道 + `.mjs`)が無いのは exit 3(yumemi-016-c8 で道の起点を面の `src/` から
////   面の dir に替えた ── 面の `src/` の `.mjs` は第 5・6 条が止めるので、★ の入口は `src/` の外に置く)
//// - 第 59 条 cron の式は全指し先へ写せる(exit 4、`Lambda` を宣言した app だけ):`server.cron` の Workers の 5 欄の式が
////   5 欄でない、日と曜日の両方が `*` でない、Scheduler に無い綴りと曜日の数・`L`(曜日は SUN〜SAT の名だけ)。文言に写した先の式(`scheduler`)を添える(yumemi-016-c4b)
//// - 第 60 条 指し先で動かない宣言(exit 4、`Lambda` を宣言した app だけ):`durable_objects` の行。Durable Object は Lambda の
////   殻で動かず、`durable_objects` は FW の語から外す(役員 2026-11-12、構成子は 0.17.0 で消す)。`"<gear>:<道>"`(gear の
////   Workers の module)を指す行は止めない(鷹野の裁定 (i)、2026-11-13 ── gear の側で DO を宣言する口は 0.17.0)。gear の
////   Lambda の module を指す形は第 92 条が止める
//// - 第 61 条 `<prefix>/_yumemi/` の下は FW のもの(exit 4):route・alias・attached の path が、どれかの入口の
////   `<prefix>/_yumemi` かその下(health・live・mcp・system/… ほか FW の口)にある。0.15.0 の reader に同じ検査は無かった。
////   見るのは path の字の頭で、穴(`:id`)が `_yumemi` に当たる形は見ない(FW の口は route の照合より先に答える)
//// - 第 62 条 env の名は全指し先で 1 つ(exit 4):宣言が読む env の名が `[A-Z][A-Z0-9_]*` でない。`Lambda` を宣言した
////   app は、Lambda が定義する名(`lambda_defined`)と重なるのも止める

import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/result
import gleam/string
import yumemi/gen/emit/blobs
import yumemi/gen/emit/system
import yumemi/gen/emit/verb
import yumemi/gen/gear
import yumemi/gen/model.{type App}
import yumemi/gen/naming
import yumemi/gen/stop.{type Note, Note}

/// Lambda が定義する env の名(AWS の文書「Defined runtime environment variables」、
/// https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html#configuration-envvars-runtime 、2026-11-12 に写した)。
/// 予約の名(Reserved)と、予約でないが Lambda が値を置く名(Unreserved)の両方。`AWS_` で始まる名は頭で止めるので、
/// ここには `AWS_` で始まらない名だけを置く(`_` で始まる名は `[A-Z][A-Z0-9_]*` の検査が先に止める)。
///
/// Reserved:`_HANDLER`・`_X_AMZN_TRACE_ID`・`AWS_DEFAULT_REGION`・`AWS_REGION`・`AWS_EXECUTION_ENV`・
/// `AWS_LAMBDA_FUNCTION_NAME`・`AWS_LAMBDA_FUNCTION_MEMORY_SIZE`・`AWS_LAMBDA_FUNCTION_VERSION`・
/// `AWS_LAMBDA_INITIALIZATION_TYPE`・`AWS_LAMBDA_LOG_GROUP_NAME`・`AWS_LAMBDA_LOG_STREAM_NAME`・`AWS_ACCESS_KEY`・
/// `AWS_ACCESS_KEY_ID`・`AWS_SECRET_ACCESS_KEY`・`AWS_SESSION_TOKEN`・`AWS_LAMBDA_RUNTIME_API`・`LAMBDA_TASK_ROOT`・
/// `LAMBDA_RUNTIME_DIR`・`AWS_LAMBDA_MAX_CONCURRENCY`・`AWS_LAMBDA_METADATA_API`・`AWS_LAMBDA_METADATA_TOKEN`
/// Unreserved:`LANG`・`PATH`・`LD_LIBRARY_PATH`・`NODE_PATH`・`NODE_OPTIONS`・`PYTHONPATH`・`GEM_PATH`・
/// `AWS_XRAY_CONTEXT_MISSING`・`AWS_XRAY_DAEMON_ADDRESS`・`AWS_LAMBDA_DOTNET_PREJIT`・`TZ`
pub const lambda_defined = [
  "_HANDLER", "_X_AMZN_TRACE_ID", "LAMBDA_TASK_ROOT", "LAMBDA_RUNTIME_DIR",
  "LANG", "PATH", "LD_LIBRARY_PATH", "NODE_PATH", "NODE_OPTIONS", "PYTHONPATH",
  "GEM_PATH", "TZ",
]

/// FW の口の置き場(入口の prefix の後ろ)
const reserved = "/_yumemi"

/// 第 58〜62 条。`faces` は見つけた面の (名, package の path)、`exists` は file が在るか。
pub fn notes(
  app: App,
  faces: List(#(String, String)),
  exists: fn(String) -> Bool,
) -> List(Note) {
  case app.server.targets {
    None -> []
    Some(targets) ->
      list.flatten([
        declaration_notes(app, targets, faces, exists),
        cron_notes(app, targets),
        object_notes(app, targets),
        path_notes(app),
        env_notes(app, targets),
      ])
  }
}

// ── 第 58 条 ────────────────────────────────────────────────────────────────

fn declaration_notes(
  app: App,
  targets: List(model.Target),
  faces: List(#(String, String)),
  exists: fn(String) -> Bool,
) -> List(Note) {
  let empty = case targets {
    [] -> [
      conflict(
        58,
        "指し先の宣言",
        "targets が空 ── 指し先を 1 つ以上書く(Workers だけなら [server.Workers]。const を消すと 0.15.0 の生成物に戻り、build.mjs と health も消える)",
      ),
    ]
    _ -> []
  }
  let workers =
    list.count(targets, fn(target) { target == model.WorkersTarget })
  let lambdas =
    list.count(targets, fn(target) {
      case target {
        model.LambdaTarget(..) -> True
        model.WorkersTarget -> False
      }
    })
  let twice =
    [#(workers, "Workers"), #(lambdas, "Lambda")]
    |> list.filter_map(fn(row) {
      case row.0 > 1 {
        True ->
          Ok(conflict(
            58,
            "指し先の宣言",
            "targets に "
              <> row.1
              <> " が 2 つ以上ある ── 指し先は 1 つずつ書く(Lambda の面は 1 つの Lambda(faces: [..]) にまとめる)",
          ))
        False -> Error(Nil)
      }
    })
  let entry_names = list.map(app.entries, fn(entry) { entry.name })
  let face_notes =
    list.flat_map(targets, fn(target) {
      case target {
        model.LambdaTarget(faces: entries) -> entries
        model.WorkersTarget -> []
      }
    })
    |> list.filter_map(fn(face_entry) {
      let model.FaceEntry(face: face, module: module) = face_entry
      let named =
        "FaceEntry(face: \"" <> face <> "\", module: \"" <> module <> "\")"
      case list.contains(entry_names, face) {
        False ->
          Ok(conflict(
            58,
            "指し先の宣言",
            "targets の "
              <> named
              <> " の面 "
              <> face
              <> " が入口に無い ── face は src/entry.gleam の入口の名("
              <> string.join(entry_names, "・")
              <> ")から書く",
          ))
        True ->
          case list.key_find(faces, face) {
            Error(_) ->
              Ok(missing(
                named
                <> " の面 "
                <> face
                <> " の package が無い ── module を探す "
                <> face
                <> "/ が無い。面の package を置くか、FaceEntry を消す(生成の shell.mjs を入口にする)",
              ))
            Ok(path) ->
              case exists(path <> "/" <> module <> ".mjs") {
                True -> Error(Nil)
                False ->
                  Ok(missing(
                    named
                    <> " の file が無い: "
                    <> face
                    <> "/"
                    <> module
                    <> ".mjs ── module は面の dir からの道(拡張子無し、src/ の外)で書き、その file を置く",
                  ))
              }
          }
      }
    })
  list.flatten([empty, twice, face_notes])
}

// ── 第 59 条 ────────────────────────────────────────────────────────────────

/// Workers の式を Scheduler の式へ写せない理由。
pub type Refusal {
  /// 欄の数(5 でない)
  NotFive(fields: Int)
  /// 日と曜日の両方が `*` でない。日だけ・曜日だけに写した 2 つの式を添える
  BothDays(day_only: String, weekday_only: String)
  /// 指し先の間で同じ意味に写せない綴り(Scheduler に無いもの、曜日の数と L)。欄の名と、その欄の 1 つの要素
  Spelling(field: String, element: String, hint: String)
}

/// `Lambda` を宣言したか。
pub fn has_lambda(targets: List(model.Target)) -> Bool {
  list.any(targets, fn(target) {
    case target {
      model.LambdaTarget(..) -> True
      model.WorkersTarget -> False
    }
  })
}

/// Workers の 5 欄の cron の式(分 時 日 月 曜日、UTC)を EventBridge Scheduler の `cron(分 時 日 月 曜日 年)` に写す。
/// 日と曜日のどちらかを `?` にし(両方 `*` なら曜日を `?`)、年の欄 `*` を足す。各欄の要素は両方が同じ意味に読む綴りだけを
/// 通す:`*`・数・`a-b`・`/n`・`,`、月は英字の名(JAN〜DEC)も、日は `L` と `<n>W`。曜日は SUN〜SAT の名だけ(`*`・範囲・`,`・
/// `<名>#<n>`、`#` は欄に 1 つだけ)で、数(`0`〜`7`)と欄の `L` と `/` は通さない ── 数と `L` は指し先で読みがずれると
/// 別の日に走り、外から気づけない(ゲート 2 の P1-1)。
pub fn scheduler(expression: String) -> Result(String, Refusal) {
  let fields =
    expression
    |> string.replace("\t", " ")
    |> string.split(" ")
    |> list.filter(fn(field) { field != "" })
  case fields {
    [minute, hour, day, month, weekday] -> {
      let checked =
        [
          field_check("分", minute, 0, 59, [], False),
          field_check("時", hour, 0, 23, [], False),
          day_check(day),
          field_check("月", month, 1, 12, months, False),
          weekday_check(weekday),
        ]
        |> list.find_map(fn(result) {
          case result {
            Ok(_) -> Error(Nil)
            Error(refusal) -> Ok(refusal)
          }
        })
      case checked {
        Ok(refusal) -> Error(refusal)
        Error(_) -> {
          let form = fn(d, w) {
            "cron(" <> string.join([minute, hour, d, month, w, "*"], " ") <> ")"
          }
          case day == "*", weekday == "*" {
            True, True -> Ok(form("*", "?"))
            False, True -> Ok(form(day, "?"))
            True, False -> Ok(form("?", weekday))
            False, False ->
              Error(BothDays(
                day_only: form(day, "?"),
                weekday_only: form("?", weekday),
              ))
          }
        }
      }
    }
    _ -> Error(NotFive(fields: list.length(fields)))
  }
}

const months = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV",
  "DEC",
]

const weekdays = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]

/// 1 つの欄。要素は `,` で並べ、各要素は `*`・`v`・`v-v` に `/n` を足せる(`no_steps` が True なら `/` を通さない)。
fn field_check(
  name: String,
  field: String,
  low: Int,
  high: Int,
  names: List(String),
  no_steps: Bool,
) -> Result(Nil, Refusal) {
  let hint = range_hint(low, high, names)
  string.split(field, ",")
  |> list.try_each(fn(element) {
    case element_ok(element, low, high, names, no_steps) {
      True -> Ok(Nil)
      False -> Error(Spelling(field: name, element: element, hint: hint))
    }
  })
}

fn range_hint(low: Int, high: Int, names: List(String)) -> String {
  let numbers = int.to_string(low) <> "〜" <> int.to_string(high)
  case names {
    [] -> numbers
    [first, ..] ->
      numbers <> " か " <> first <> "〜" <> result.unwrap(list.last(names), first)
  }
}

fn element_ok(
  element: String,
  low: Int,
  high: Int,
  names: List(String),
  no_steps: Bool,
) -> Bool {
  let #(base, step) = case string.split(element, "/") {
    [base] -> #(base, Ok(None))
    [base, step] ->
      case no_steps, int.parse(step) {
        False, Ok(n) if n > 0 -> #(base, Ok(Some(n)))
        _, _ -> #(base, Error(Nil))
      }
    _ -> #(element, Error(Nil))
  }
  case step {
    Error(_) -> False
    Ok(_) ->
      case base, string.split(base, "-") {
        "*", _ -> True
        _, [one] -> value_ok(one, low, high, names)
        _, [from, to] ->
          value_ok(from, low, high, names) && value_ok(to, low, high, names)
        _, _ -> False
      }
  }
}

fn value_ok(value: String, low: Int, high: Int, names: List(String)) -> Bool {
  case int.parse(value) {
    Ok(n) -> n >= low && n <= high && string.length(value) <= 2
    Error(_) -> list.contains(names, string.uppercase(value))
  }
}

/// 日の欄:数 1〜31 の要素に、`L`(月の最後の日)と `<n>W`(n に近い平日)を足す。
fn day_check(field: String) -> Result(Nil, Refusal) {
  let hint = "1〜31・L・<n>W"
  string.split(field, ",")
  |> list.try_each(fn(element) {
    let ok = case element, string.ends_with(element, "W") {
      "L", _ -> True
      _, True -> value_ok(string.drop_end(element, 1), 1, 31, [])
      _, False -> element_ok(element, 1, 31, [], False)
    }
    case ok {
      True -> Ok(Nil)
      False -> Error(Spelling(field: "日", element: element, hint: hint))
    }
  })
}

/// 曜日の欄:SUN〜SAT の名だけ。`*`・`名-名`・`,` と `<名>#<n>`(n は 1〜5、欄に 1 つだけ)。数・`L`・`/` は通さない。
fn weekday_check(field: String) -> Result(Nil, Refusal) {
  let hint = "SUN〜SAT の名(範囲 MON-FRI・並び MON,WED・第 n 週の FRI#2。数 0〜7・L・/ は使えない)"
  let elements = string.split(field, ",")
  let hashes =
    list.count(elements, fn(element) { string.contains(element, "#") })
  let name = fn(value) { list.contains(weekdays, string.uppercase(value)) }
  list.try_each(elements, fn(element) {
    let ok = case
      element,
      string.split(element, "#"),
      string.split(element, "-")
    {
      "*", _, _ -> True
      _, [day, nth], _ ->
        hashes == 1
        && list.length(elements) == 1
        && name(day)
        && case int.parse(nth) {
          Ok(n) -> n >= 1 && n <= 5
          Error(_) -> False
        }
      _, [_], [one] -> name(one)
      _, [_], [from, to] -> name(from) && name(to)
      _, _, _ -> False
    }
    case ok {
      True -> Ok(Nil)
      False -> Error(Spelling(field: "曜日", element: element, hint: hint))
    }
  })
}

/// 第 59 条の文言。`expression` は Workers の式。
pub fn refusal_text(expression: String, refusal: Refusal) -> String {
  "server.cron の式 \""
  <> expression
  <> "\" "
  <> case refusal {
    NotFive(fields: n) ->
      "が 5 欄でない("
      <> int.to_string(n)
      <> " 欄)── Workers の 5 欄(分 時 日 月 曜日、UTC)で書く。写した先の式: 無し(Scheduler は cron(分 時 日 月 曜日 年) の 6 欄)"
    BothDays(day_only: day_only, weekday_only: weekday_only) ->
      "は日と曜日の両方が * でない ── Scheduler は日と曜日の片方を ? にするので写せない。日だけなら "
      <> day_only
      <> "、曜日だけなら "
      <> weekday_only
      <> " に写る(Workers の式もそのどちらかに書き直す)"
    Spelling(field: field, element: element, hint: hint) ->
      "の"
      <> field
      <> "の欄の "
      <> element
      <> " は指し先の間で同じ意味に写せない綴り ── "
      <> field
      <> "の欄は "
      <> hint
      <> " で書く。写した先の式: 無し"
  }
}

fn cron_notes(app: App, targets: List(model.Target)) -> List(Note) {
  case has_lambda(targets) {
    False -> []
    True ->
      app.server.cron
      |> list.map(fn(cron) { cron.schedule })
      |> list.unique
      |> list.filter_map(fn(expression) {
        case scheduler(expression) {
          Ok(_) -> Error(Nil)
          Error(refusal) ->
            Ok(conflict(59, "cron の式", refusal_text(expression, refusal)))
        }
      })
  }
}

// ── 第 60 条 ────────────────────────────────────────────────────────────────

fn object_notes(app: App, targets: List(model.Target)) -> List(Note) {
  case has_lambda(targets) {
    False -> []
    True ->
      list.filter_map(app.server.durable_objects, fn(object) {
        case gear.reference(object.module) {
          Ok(_) -> Error(Nil)
          Error(_) ->
            Ok(conflict(
              60,
              "指し先で動かない宣言",
              "durable_objects の DurableObject(class: \""
                <> object.class
                <> "\") が app の module \""
                <> object.module
                <> "\" を指す ── Lambda を宣言した app は durable_objects を書けない(Durable Object は Lambda の殻で動かない。"
                <> "durable_objects は 0.16.0 で FW の語から外れ、構成子は 0.17.0 で消す)。器の行は Postgres の表に移し、"
                <> "Workers だけで動かす DO は gear の Workers の module に置いて module: \"<gear>:<道>\" で指す",
            ))
        }
      })
  }
}

// ── 第 61 条 ────────────────────────────────────────────────────────────────

fn path_notes(app: App) -> List(Note) {
  let routes =
    list.flatten([
      list.filter_map(app.server.routes, fn(route) {
        case route {
          model.OverrideRoute(service: service, path: path, ..) ->
            Ok(#("routes の " <> service, path))
          model.InternalRoute(..) -> Error(Nil)
        }
      }),
      list.map(app.server.aliases, fn(alias) {
        case alias {
          model.ServiceAlias(name: name, path: path, ..) -> #(
            "aliases の " <> name,
            path,
          )
          model.AttachedAlias(name: name, path: path, ..) -> #(
            "aliases の " <> name,
            path,
          )
        }
      }),
      list.map(app.attached, fn(route) {
        #("attached の " <> naming.snake(route.name), route.path)
      }),
    ])
  list.filter_map(routes, fn(row) {
    let #(what, path) = row
    case
      list.find(app.entries, fn(entry) {
        let root = entry.prefix <> reserved
        path == root || string.starts_with(path, root <> "/")
      })
    {
      Ok(entry) ->
        Ok(conflict(
          61,
          "FW の口",
          what
            <> " の path "
            <> path
            <> " が入口 "
            <> entry.name
            <> " の "
            <> entry.prefix
            <> reserved
            <> "/ の下にある ── "
            <> entry.prefix
            <> reserved
            <> "/ の下(health・live・mcp・system/… ほか)は FW の口なので、path をその外へ移す",
        ))
      Error(_) -> Error(Nil)
    }
  })
}

// ── 第 62 条 ────────────────────────────────────────────────────────────────

/// 宣言が読む env の名と、その出どころ(文言に載せる)。FW が決め打ちで読む名(`COOKIE_DOMAIN`・`DATABASE_URL` ほか)は
/// 宣言に依らず綴りも決まっているので見ない。
pub fn env_names(app: App) -> List(#(String, String)) {
  declared_env_rows(app) |> list.map(fn(row) { #(row.0, row.1) })
}

/// `env_names` に読み方を添えた (出どころ, 名, "vars" か "secret")。runtime が `x.vars` で読む名は字、`x.secret` で読む名は
/// 秘密(Lambda の殻は秘密を Secrets Manager から読む)。`targets.json` の env の表が使う(yumemi-016-c4b)。宣言があるときだけ
/// FW が決め打ちの名で読む env(`challenge` の試験の印、0.16.0 B8)も足す ── 名は決まっているので第 62 条は見ない。
pub fn env_rows(app: App) -> List(#(String, String, String)) {
  list.flatten([
    declared_env_rows(app),
    // 入口ごとの鍵と、呼ぶ先の入口の prefix までの URL と鍵(B10、yumemi-016-c9。r2 で鍵を入口ごとに分けた)
    system.env_rows(app),
    case app.server.challenge {
      Some(_) -> [
        #(
          "challenge の試験の印(任意、1 のときだけ業者の公開の試験用の秘密を認める。本番に置かない)",
          "YUMEMI_CHALLENGE_TEST",
          "vars",
        ),
      ]
      None -> []
    },
  ])
}

/// `env_rows` のうち B10(`systems`・`SystemCall`)と FW の決め打ちの名(B8 の `YUMEMI_CHALLENGE_TEST`)の外の宣言が読む名。
/// 第 69 条が名から作る env・binding の名との重なりを見る(yumemi-016-c9 r3)
pub fn declared_env_rows(app: App) -> List(#(String, String, String)) {
  let server = app.server
  list.flatten([
    list.map(app.entries, fn(entry) {
      #(
        "入口 " <> entry.name <> " の host(入口の名の大文字 + _HOST)",
        string.uppercase(entry.name) <> "_HOST",
        "vars",
      )
    }),
    case server.browser {
      Some(browser) -> [
        #("browser の key_binding", browser.key_binding, "secret"),
      ]
      None -> []
    },
    list.map(verb.kek_bindings(app), fn(name) {
      #("Sealed の KEK(鍵の型の名から)", name, "secret")
    }),
    list.flat_map(server.seals, fn(seal) {
      [
        #("seals の " <> seal.name <> " の kek", seal.kek, "secret"),
        ..case seal.previous {
          Some(previous) -> [
            #("seals の " <> seal.name <> " の previous", previous, "secret"),
          ]
          None -> []
        }
      ]
    }),
    case server.challenge {
      Some(challenge) -> [
        #("challenge の secret", challenge.secret, "secret"),
        #("challenge の provider", challenge.provider, "vars"),
      ]
      None -> []
    },
    list.filter_map(server.intake, fn(row) {
      case row {
        model.Origins(entry: entry, env: env) ->
          Ok(#("intake の Origins(" <> entry <> ")", env, "vars"))
        _ -> Error(Nil)
      }
    }),
    blobs.env_rows(app),
  ])
}

fn env_notes(app: App, targets: List(model.Target)) -> List(Note) {
  let lambda =
    list.any(targets, fn(target) {
      case target {
        model.LambdaTarget(..) -> True
        model.WorkersTarget -> False
      }
    })
  env_names(app)
  |> list.filter_map(fn(row) {
    let #(source, name) = row
    case env_name(name), lambda && lambda_name(name) {
      False, _ ->
        Ok(conflict(
          62,
          "env の名",
          source
            <> " の env の名 "
            <> name
            <> " が [A-Z][A-Z0-9_]* でない ── 英大文字で始め、英大文字・数字・_ だけで書き直す(どの指し先でも同じ名で読む)",
        ))
      True, True ->
        Ok(conflict(
          62,
          "env の名",
          source
            <> " の env の名 "
            <> name
            <> " が Lambda の定める名(AWS_ で始まる名・"
            <> string.join(lambda_defined, "・")
            <> ")と重なる ── 別の名に書き直す(Lambda では値を置けないか、runtime の値に替わる)",
        ))
      True, False -> Error(Nil)
    }
  })
  |> list.unique
}

/// `[A-Z][A-Z0-9_]*` か。
pub fn env_name(name: String) -> Bool {
  case string.to_graphemes(name) {
    [] -> False
    [first, ..rest] ->
      upper(first)
      && list.all(rest, fn(char) { upper(char) || digit(char) || char == "_" })
  }
}

/// Lambda が定義する名か(`AWS_` で始まる名と `lambda_defined`)。
pub fn lambda_name(name: String) -> Bool {
  string.starts_with(name, "AWS_") || list.contains(lambda_defined, name)
}

fn upper(char: String) -> Bool {
  string.contains("ABCDEFGHIJKLMNOPQRSTUVWXYZ", char)
}

fn digit(char: String) -> Bool {
  string.contains("0123456789", char)
}

fn conflict(number: Int, title: String, text: String) -> Note {
  Note(class: stop.Conflict, text: clause(number, title) <> text)
}

fn missing(text: String) -> Note {
  Note(class: stop.Missing, text: clause(58, "指し先の宣言") <> "targets の " <> text)
}

fn clause(number: Int, title: String) -> String {
  "server.gleam: [第 " <> string.inspect(number) <> " 条 " <> title <> "] "
}
