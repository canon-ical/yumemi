//// gear の条文(0.16.0、第 53〜57 条、yumemi-016-g1。第 85・86 条と殻への配りは yumemi-016-g3)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の
//// 「新しい条文」「gear ── 印と出どころは kit に揃え…」「gear の JS の走査」。
////
//// gear は `gleam.toml` の `[yumemi] gear = true` を書いた Gleam package で、app の lock(無ければ `gleam.toml` の
//// path を辿った閉包)に載る物を gear と読む。lock の読みは `gen_ffi.mjs` の `locked_packages` の返りに乗せ、読めない
//// package は gear か見分けられないので止める(Hex の package と yumemi の `gleam.toml` が `gleam deps download` の前で
//// 無いのは止めない ── Hex の gear は取ってきた後に第 53 条が止める)。gear を使わない app は 1 行も出さない。
////
//// | 条 | 止めるもの | exit |
//// |---|---|---|
//// | 第 53 条 | gear の source が hex、app の lock の読めない package | 4 |
//// | 第 54 条 | gear の module の `pub const service`・`collection`・`allow` | 4 |
//// | 第 55 条 | gear の指し先(`targets`・指し先ごとの module)が app の宣言した指し先を覆わない、`targets` を書かない gear の Workers の部品、指し先の書き方、gear の DO(`[yumemi.targets.workers]` の `durable_objects`、0.18.0)の項の形と adapter の在処 | 4(module の file が無いのは 3) |
//// | 第 56 条 | gear の JS(と Gleam の `@external`)の import が gear の中・`yumemi/server/target.mjs`・許しの表の外、指し先の外の部品、env の読み(Workers の部品を許す file では env を丸ごと変数に入れる形と `process.env`、契約だけの file では `<式>.env.<名>`・素の `env.<名>`・分割代入・別名・`process.env`)。gear が Gleam で import する gear でない local・git の package にも同じ走査を当てる | 4 |
//// | 第 57 条 | `x.secret("…")`・`x.vars("…")` の引数が字の literal | 4 |
//// | 第 85 条 | app の `"<gear>:<道>"` の道が読めない・file が無い(exit 3)、両方の殻が引く `Hook`・`Fetch`・`Pure` が app の指し先の 1 つだけの module を指す(`<gear>` が lock の gear でないのは第 53 条)、gear の DO の class・adapter の名が gear の間で重なる・`YumemiLive`・`AppSystem`・`systems` の入口の class と重なる(0.18.0) | 4 |
//// | 第 86 条 | 指し先ごとの module の範囲(module の file と、`.gleam` の module ならその `@external` の FFI)の file を、範囲の違う file が import する(Lambda の module → Workers の module、指し先に依らない file → 指し先ごとの module) | 4 |
////
//// 殻への配り(G3):app の `Hook`・`Fetch`・`Pure` の `module` に `"<gear>:<道>"` を書くと、生成物は gear の
//// build(`'../../<gear>/<道>.mjs'`)を import する(`import_path`)。gear の指し先ごとの module は、app の宣言した指し先の殻
//// だけが import する(`shell_modules` ── Workers の module は `shell.mjs`、Lambda の module は `shell.lambda.mjs`)。
//// gear の DO(0.18.0)は gear の `gleam.toml` の `[yumemi.targets.workers]` に `durable_objects = [{ class, adapter, methods }]`
//// で宣言し、Workers を宣言した app の `shell.mjs` だけが adapter を import して `durableObject` で包み、class の名で export
//// する(`objects`)。app の `server.gleam` からは書かない。binding と wrangler の登録は app が手で書く。
////
//// 走査(`scan`・`workers_parts`)は字を読む検査で、別名に入れて呼ぶ形(`const b = env.X; b.get()`)は抜ける。app の ★ の
//// 警告(C4b、条でない exit 0 の行)も同じ `workers_parts` を呼ぶ。
////
//// `yumemi gear check`(G2)は `gleam run -m yumemi/gen/gear -- --gear <gear の dir>` で、gear 1 つに app に依らない条
//// (第 54・56・57 条、第 55 条の指し先の書き方)を当てる(`gear_check`)。gear の lock の package には app の生成と同じ
//// 第 53 条を当てる。exit は生成器と同じ(0・3・4・5)。

import argv

import glance
import gleam/int
import gleam/io
import gleam/list
import gleam/option.{None, Some}
import gleam/result
import gleam/string
import yumemi/gen/kit/lock
import yumemi/gen/model.{type App}
import yumemi/gen/naming
import yumemi/gen/source
import yumemi/gen/stop.{type Note, Note}

@external(javascript, "./gear_ffi.mjs", "scan_js")
fn scan_js(text: String) -> List(#(Int, String, String))

@external(javascript, "./gear_ffi.mjs", "workers_parts")
fn scan_workers(text: String) -> List(#(Int, String))

@external(javascript, "./gear_ffi.mjs", "gleam_externals")
fn gleam_externals(text: String) -> List(#(Int, String))

@external(javascript, "./gear_ffi.mjs", "line_of_byte")
fn line_of_byte(text: String, offset: Int) -> Int

@external(javascript, "./gear_ffi.mjs", "js_files")
fn js_files(dir: String) -> List(String)

@external(javascript, "./gear_ffi.mjs", "read_text")
fn read_text(file: String) -> #(String, Bool)

@external(javascript, "./gear_ffi.mjs", "is_file")
fn is_file(file: String) -> Bool

@external(javascript, "./gear_ffi.mjs", "exported_names")
fn exported_names(text: String) -> List(String)

type Entry =
  #(
    String,
    String,
    String,
    Bool,
    Bool,
    List(String),
    List(#(String, String)),
    String,
    Bool,
    List(String),
    String,
    List(#(String, String, List(String))),
    List(String),
  )

@external(javascript, "./gear_ffi.mjs", "gear_entries")
fn gear_entries(dir: String) -> #(Bool, List(Entry))

@external(javascript, "./gear_ffi.mjs", "gear_self")
fn gear_self(dir: String) -> Result(Entry, String)

@external(javascript, "../gen_ffi.mjs", "absolute")
fn absolute(dir: String) -> String

@external(javascript, "../gen_ffi.mjs", "halt")
fn halt(code: Int) -> Nil

// ── 入口(`yumemi gear check` が gear の dir で呼ぶ)─────────────────────────────────────

pub fn main() {
  case argv.load().arguments {
    ["--gear", dir] -> {
      let dir = absolute(dir)
      let notes = gear_check(dir)
      io.println("gear の条文を当てた: " <> dir)
      case notes {
        [] -> Nil
        _ -> io.println_error(stop.report(notes))
      }
      case stop.worst(notes) {
        0 -> Nil
        code -> {
          io.println_error("停止コード: " <> int.to_string(code))
          halt(code)
        }
      }
    }
    _ -> {
      io.println_error(
        "使い方: gleam run -m yumemi/gen/gear -- --gear <gear の dir>",
      )
      halt(2)
    }
  }
}

// ── 走査 ───────────────────────────────────────────────────────────────────

/// 走査で拾った 1 つ。`kind` は "import"(`text` は指し先、読めなければ "?")・"workers"(Workers の部品)・
/// "env"(`x.env.<名>`・`x.env[…]`・`process.env` の読み)・"name"(`secret("…")`・`vars("…")` の字の literal)。
pub type Finding {
  Finding(line: Int, kind: String, text: String)
}

/// JS の字の走査(注釈と文字列の中身を外した字で読む)。
pub fn scan(text: String) -> List(Finding) {
  scan_js(text)
  |> list.map(fn(row) { Finding(line: row.0, kind: row.1, text: row.2) })
}

/// Workers の部品だけ(`cloudflare:*` の import を含む)を `#(行, 字)` で。app の ★ の警告(条でない exit 0 の行)が呼ぶ。
pub fn workers_parts(text: String) -> List(#(Int, String)) {
  scan_workers(text)
}

// ── 読み ───────────────────────────────────────────────────────────────────

/// app の lock の 1 つの package と、gear の印。
pub type Package {
  Package(
    name: String,
    source: String,
    dir: String,
    /// `[yumemi] gear = true`
    gear: Bool,
    /// `[yumemi] targets = [..]`(書いていなければ None)
    targets: option.Option(List(String)),
    /// 指し先ごとの module(`[yumemi.targets.<指し先>] module = "…"`)
    modules: List(#(String, String)),
    unreadable: String,
    toml_missing: Bool,
    /// lock の requirements(gear 自身なら直接の依存の名)
    requirements: List(String),
    /// `[yumemi.targets.<指し先>]` の表の読めない理由(第 55 条)
    targets_unreadable: String,
    /// gear の DO(0.18.0、`[yumemi.targets.workers]` の `durable_objects`):`#(class, adapter, methods)`。項の形の誤りが
    /// 1 つでもあれば []
    objects: List(#(String, String, List(String))),
    /// `durable_objects` の項の形の誤り(第 55 条)
    object_problems: List(String),
  )
}

/// app の依存の package(lock があれば lock、無ければ `gleam.toml` の path を辿った閉包)。
pub fn packages(app_dir: String) -> #(Bool, List(Package)) {
  let #(present, entries) = gear_entries(app_dir)
  #(present, list.map(entries, package))
}

fn package(entry: Entry) -> Package {
  let #(
    name,
    source,
    dir,
    gear,
    declared,
    targets,
    modules,
    unreadable,
    toml_missing,
    requirements,
    targets_unreadable,
    objects,
    object_problems,
  ) = entry
  Package(
    name: name,
    source: source,
    dir: dir,
    gear: gear,
    targets: case declared {
      True -> Some(targets)
      False -> None
    },
    modules: modules,
    unreadable: unreadable,
    toml_missing: toml_missing,
    requirements: requirements,
    targets_unreadable: targets_unreadable,
    objects: objects,
    object_problems: object_problems,
  )
}

/// gear と認める package:印があり、source が local か git で、読めたもの。
pub fn gears(app_dir: String) -> List(Package) {
  packages(app_dir).1
  |> list.filter(accepted)
}

fn accepted(package: Package) -> Bool {
  package.gear
  && package.unreadable == ""
  && package.targets_unreadable == ""
  && { package.source == "local" || package.source == "git" }
}

// ── app から gear の module を指す・殻へ配る(G3)─────────────────────────────────

/// `"<gear>:<道>"` を `#(gear, 道)` に。`:` の無い module(app の `src/` からの道)は Error(`:` は Gleam の module の道に
/// 出ない字なので取り違えない)。
pub fn reference(module: String) -> Result(#(String, String), Nil) {
  string.split_once(module, ":")
}

/// 生成物が import する道(app の `src/` からの、拡張子の無い道)。`"<gear>:<道>"` は gear の build の
/// `../<gear>/<道>`(`src/gen/` の file から `'../../<gear>/<道>.mjs'`)、それ以外は module のまま(生成物は今と 1 字も
/// 変わらない)。
pub fn import_path(module: String) -> String {
  case reference(module) {
    Ok(#(gear, path)) -> "../" <> gear <> "/" <> path
    Error(_) -> module
  }
}

/// gear と認めた package の dir(入口の前段の第 75 条が `"<gear>:<道>"` の file を読む)。
pub fn gear_dir(app_dir: String, name: String) -> Result(String, Nil) {
  gears(app_dir)
  |> list.find(fn(package) { package.name == name })
  |> result.map(fn(package) { package.dir })
}

/// 殻が import する gear の指し先ごとの module:`#(指し先, "<gear>/<道>")`(gear の名の順)。app の宣言した指し先の殻に
/// だけ配る ── Workers の module は `shell.mjs`、Lambda の module は `shell.lambda.mjs`。指し先ごとの module は module の
/// 上の段で gear の中の共有の file へ実装を渡す(app はその module を指さない ── 第 85 条)。
pub fn shell_modules(app: App, app_dir: String) -> List(#(String, String)) {
  let declared = app_targets(app)
  gears(app_dir)
  |> list.sort(fn(left, right) { string.compare(left.name, right.name) })
  |> list.flat_map(fn(package) {
    list.filter_map(package.modules, fn(row) {
      case list.contains(declared, row.0) {
        True -> Ok(#(row.0, package.name <> "/" <> row.1))
        False -> Error(Nil)
      }
    })
  })
}

/// Workers の殻が export する gear の DO(0.18.0):app の lock の gear の `[yumemi.targets.workers]` の `durable_objects`。
/// 並びは gear の名の順、gear の中は宣言の順。Workers を宣言しない app(Lambda だけ)と、DO を宣言した gear の無い app は []。
/// 項の形の誤り(第 55 条)のある gear の DO は入れない(第 55 条が止める)。
pub fn objects(app: App, app_dir: String) -> List(model.GearObject) {
  case list.contains(app_targets(app), "workers") {
    False -> []
    True ->
      gears(app_dir)
      |> list.sort(fn(left, right) { string.compare(left.name, right.name) })
      |> list.flat_map(fn(package) {
        case list.key_find(package.modules, "workers") {
          Error(_) -> []
          Ok(module) ->
            list.map(package.objects, fn(object) {
              let #(class, adapter, methods) = object
              model.GearObject(
                gear: package.name,
                module: module,
                class: class,
                adapter: adapter,
                methods: methods,
              )
            })
        }
      })
  }
}

/// 第 85 条(0.18.0):gear の DO の名が殻の中で重なる。殻は adapter を import し class を export するので、class が gear の
/// 間で重なる、adapter の名が別の module から来る、ある gear の class が別の gear の adapter と同じ、class・adapter が
/// `YumemiLive`・`AppSystem`・`systems` の入口の class(名の PascalCase)と同じ、を止める。同じ gear の中の重なりは第 55 条。
fn object_conflicts(app: App, app_dir: String) -> List(Note) {
  case objects(app, app_dir) {
    [] -> []
    all -> {
      let reserved =
        list.append(
          [
            #("AppSystem", "殻の AppSystem(アプリの読みの入口)"),
            #("YumemiLive", "合図の器 YumemiLive(0.14)"),
          ],
          list.map(app.server.systems, fn(system) {
            #(
              naming.pascal(system.name),
              "systems の " <> system.name <> " の入口の class",
            )
          }),
        )
      let place = fn(object: model.GearObject) {
        object.gear <> "/gleam.toml: [yumemi.targets.workers] durable_objects"
      }
      let fix =
        "gear の DO の class は殻が export する名なので、app の中で 1 つにする(gear の gleam.toml の class・adapter の名を替え、app の wrangler の class_name も合わせる)"
      let reserved_notes =
        list.flat_map(all, fn(object) {
          list.filter_map(
            [#("class", object.class), #("adapter", object.adapter)],
            fn(row) {
              case list.key_find(reserved, row.1) {
                Ok(owner) ->
                  Ok(conflict(
                    place(object)
                      <> " の "
                      <> row.0
                      <> " \""
                      <> row.1
                      <> "\" が "
                      <> owner
                      <> " と重なる",
                    85,
                    "gear の DO の名",
                    "殻は " <> owner <> " を同じ名で export する",
                    fix,
                  ))
                Error(_) -> Error(Nil)
              }
            },
          )
        })
      let class_notes =
        all
        |> list.map(fn(object) { object.class })
        |> list.unique
        |> list.filter_map(fn(class) {
          let owners =
            list.filter(all, fn(object) { object.class == class })
            |> list.map(fn(object) { object.gear })
            |> list.unique
          case owners {
            [_, _, ..] ->
              Ok(conflict(
                "gear "
                  <> string.join(owners, "・")
                  <> " の durable_objects の class \""
                  <> class
                  <> "\" が重なる",
                85,
                "gear の DO の名",
                "殻は class の名で export するので、同じ名を 2 度は書けない",
                fix,
              ))
            _ -> Error(Nil)
          }
        })
      let adapter_notes =
        all
        |> list.map(fn(object) { object.adapter })
        |> list.unique
        |> list.filter_map(fn(adapter) {
          let sources =
            list.filter(all, fn(object) { object.adapter == adapter })
            |> list.map(fn(object) { object.gear <> "/" <> object.module })
            |> list.unique
          case sources {
            [_, _, ..] ->
              Ok(conflict(
                "durable_objects の adapter \""
                  <> adapter
                  <> "\" が "
                  <> string.join(sources, "・")
                  <> " の別の module から来る",
                85,
                "gear の DO の名",
                "殻は adapter を同じ名で import するので、別の module の同じ名は並べられない",
                "gear の Workers の module が export する adapter の名を替え、gear の gleam.toml の adapter も合わせる",
              ))
            _ -> Error(Nil)
          }
        })
      let crossed_notes =
        list.filter_map(all, fn(object) {
          case
            list.find(all, fn(other) {
              other.gear != object.gear && other.adapter == object.class
            })
          {
            Ok(other) ->
              Ok(conflict(
                place(object)
                  <> " の class \""
                  <> object.class
                  <> "\" が gear "
                  <> other.gear
                  <> " の adapter と同じ名",
                85,
                "gear の DO の名",
                "殻は adapter を import し class を export するので、同じ名は並べられない",
                fix,
              ))
            Error(_) -> Error(Nil)
          }
        })
      list.flatten([reserved_notes, class_notes, adapter_notes, crossed_notes])
    }
  }
}

/// 第 53・85 条:app の `Hook`・`Fetch`・`Pure` の `module` に書いた `"<gear>:<道>"`。module は両方の殻が import する
/// file(`http.mjs`・`runtime.mjs`・`codec.mjs`・`cron_runtime.mjs`・connector)から引くので、指し先ごとの module を指せるのは
/// app の指し先がその 1 つのときだけ。gear の DO は app から指さず、gear の `gleam.toml` で宣言する(0.18.0、`object_notes`)。
fn reference_notes(app: App, app_dir: String) -> List(Note) {
  let rows =
    list.flatten([
      list.map(app.server.hooks, fn(hook) {
        #("hooks の Hook(name: \"" <> hook.name <> "\")", hook.module)
      }),
      list.flat_map(app.server.connectors, fn(connector) {
        list.filter_map(connector.ports, fn(port) {
          case port {
            model.FetchPort(name: name, module: module, ..) ->
              Ok(#(
                "connectors の "
                  <> connector.name
                  <> " の Fetch(name: \""
                  <> name
                  <> "\")",
                module,
              ))
            model.PurePort(name: name, module: module, ..) ->
              Ok(#(
                "connectors の "
                  <> connector.name
                  <> " の Pure(name: \""
                  <> name
                  <> "\")",
                module,
              ))
            _ -> Error(Nil)
          }
        })
      }),
    ])
    |> list.filter(fn(row) { result.is_ok(reference(row.1)) })
  case rows {
    [] -> []
    _ -> {
      let all = packages(app_dir).1
      let declared = app_targets(app)
      list.flat_map(rows, fn(row) {
        let #(slot, module) = row
        let assert Ok(#(name, path)) = reference(module)
        let place = "server.gleam: " <> slot <> " の module \"" <> module <> "\""
        case list.find(all, fn(package) { package.name == name }) {
          // gear の印はあるが認めない package(Hex・読めない)は package の側の第 53・55 条が止める
          Ok(package) if package.gear ->
            case accepted(package) {
              True -> module_reference_notes(place, package, path, declared)
              False -> []
            }
          _ -> [
            conflict(
              place <> " の " <> name <> " は app の lock の gear でない",
              53,
              "gear の出どころ",
              "\"<gear>:<道>\" は app の lock の gear([yumemi] gear = true)の module を指す",
              "gear を gleam.toml の [dependencies] に path か git で足して gleam deps download してから生成し直す(app の src/ の module なら : を付けずに書く)",
            ),
          ]
        }
      })
    }
  }
}

fn module_reference_notes(
  place: String,
  package: Package,
  path: String,
  declared: List(String),
) -> List(Note) {
  let base = package.dir <> "/src/" <> path
  let owner =
    list.filter_map(package.modules, fn(row) {
      case row.1 == path {
        True -> Ok(row.0)
        False -> Error(Nil)
      }
    })
  case
    valid_module(path),
    is_file(base <> ".mjs") || is_file(base <> ".gleam"),
    owner
  {
    False, _, _ -> [
      conflict(
        place <> " の道が読めない",
        85,
        "gear の module の指し方",
        "\"<gear>:<道>\" の道は gear の src/ からの道",
        "拡張子を付けず、gear の src/ からの道で書く(例 \"" <> package.name <> ":egress\")",
      ),
    ]
    True, False, _ -> [
      Note(
        class: stop.Missing,
        text: place
          <> " の file が無い:"
          <> package.name
          <> "/src/"
          <> path
          <> ".mjs(.gleam も無い)(第 85 条 gear の module の指し方)── gear にその file を置くか、module の道を直す",
      ),
    ]
    True, True, [target] if declared != [target] -> [
      conflict(
        place
          <> " は gear "
          <> package.name
          <> " の "
          <> label(target)
          <> " の module",
        85,
        "gear の module の指し方",
        "Hook・Fetch・Pure の module は両方の殻が import する file から引くので、"
          <> label(target)
          <> " の module を指すと "
          <> string.join(
          list.map(list.filter(declared, fn(other) { other != target }), label),
          "・",
        )
          <> " の殻に "
          <> label(target)
          <> " の部品が入る",
        "指し先ごとの module は殻が import するので app からは指さない。app は gear の指し先に依らない module を指し、指し先ごとの違いは gear の中で書く(指し先ごとの module が共有の file へ実装を渡す)",
      ),
    ]
    _, _, _ -> []
  }
}

// ── 条文 ───────────────────────────────────────────────────────────────────

/// app の宣言した指し先と、それを app が書いたか(書いていなければ ["workers"] と読む)。
type Cover {
  Cover(declared: List(String), written: Bool)
}

/// 第 53〜57・85・86 条。`app_dir` の lock の package を読み、gear に条文を当てる。app が `"<gear>:<道>"` で指す module にも
/// 当てる(第 53・85 条)。gear を使わない app は []。
pub fn notes(app: App, app_dir: String) -> List(Note) {
  list.flatten([
    check_targets(
      app_dir,
      option.map(app.server.targets, fn(_) { app_targets(app) }),
    ),
    reference_notes(app, app_dir),
    object_conflicts(app, app_dir),
  ])
}

/// 第 53〜57 条を、app の宣言した指し先("workers"・"lambda")に対して当てる。
pub fn check(app_dir: String, declared: List(String)) -> List(Note) {
  check_targets(app_dir, Some(declared))
}

/// `check` の、app が指し先を書いていない形も持つ口(None は書いていない ── ["workers"] と読み、第 55 条の文言を分ける)。
pub fn check_targets(
  app_dir: String,
  declared: option.Option(List(String)),
) -> List(Note) {
  app_check(
    app_dir,
    Some(case declared {
      Some(declared) -> Cover(declared, True)
      None -> Cover(["workers"], False)
    }),
  )
}

/// `yumemi gear check` の段:gear 1 つ(`dir`)に app に依らない条を当てる(第 54・56・57 条と第 55 条の指し先の書き方 ──
/// Workers の部品があるのに targets を書いていない、を含む)。gear の lock の package には app の生成と同じ第 53 条を当て、
/// gear が Gleam で import する gear でない local・git の package に第 56 条の走査を当てる。
pub fn gear_check(dir: String) -> List(Note) {
  case gear_self(dir) {
    Ok(entry) -> self_check(dir, package(entry))
    // 一時 dir に書けない(G2 のゲート 2 の P2-4)。gear の誤りでないので条は付けず、exit 4 の行にする
    Error(reason) -> [
      Note(
        class: stop.Conflict,
        text: "一時 dir に書けない("
          <> reason
          <> ")── gear check は gear の gleam.toml を OS の一時 dir の仮の package から読む。TMPDIR を書ける dir に向けて打ち直す",
      ),
    ]
  }
}

fn self_check(dir: String, self: Package) -> List(Note) {
  case self.unreadable, self.gear {
    "", True -> {
      let #(present, all) = packages(dir)
      list.append(
        gear_notes(self, all, None),
        list.flat_map(all, package_notes(lock_file(present), all, _, None)),
      )
    }
    "", False -> [
      Note(
        class: stop.Missing,
        text: "gleam.toml: "
          <> self.name
          <> " に [yumemi] gear = true が無い(gear でない)── gear なら gleam.toml の [yumemi] に gear = true を書く",
      ),
    ]
    reason, _ ->
      case self.toml_missing {
        True -> [
          Note(
            class: stop.Missing,
            text: "gleam.toml が無い(" <> reason <> ")── gear の dir で打つ",
          ),
        ]
        False -> [
          conflict(
            "gleam.toml が読めない(" <> reason <> ")",
            53,
            "gear の出どころ",
            "読めない package は gear か見分けられないので止める",
            "gleam.toml は gleam が読める形のまま置く",
          ),
        ]
      }
  }
}

fn lock_file(present: Bool) -> String {
  case present {
    True -> "manifest.toml"
    False -> "gleam.toml(lock 無し)"
  }
}

fn app_check(app_dir: String, cover: option.Option(Cover)) -> List(Note) {
  let #(present, all) = packages(app_dir)
  list.flat_map(all, package_notes(lock_file(present), all, _, cover))
}

/// lock の 1 つの package への第 53〜57 条。`cover` は app の指し先(gear の check では None ── 第 55 条の覆いを見ない)。
fn package_notes(
  file: String,
  all: List(Package),
  package: Package,
  cover: option.Option(Cover),
) -> List(Note) {
  {
    // Hex の package と yumemi は `gleam.toml` が無くても(`gleam deps download` の前)gear でない側に分ける
    let by_name =
      package.source == "hex"
      || { package.name == "yumemi" && package.source == "local" }
    case
      package.unreadable != "" && !{ package.toml_missing && by_name },
      package.gear
    {
      True, _ -> [unreadable_note(file, package)]
      False, False -> []
      False, True ->
        case package.source {
          "local" | "git" -> gear_notes(package, all, cover)
          _ -> [
            conflict(
              file
                <> ": gear "
                <> package.name
                <> " を "
                <> package.source
                <> " から取っている",
              53,
              "gear の出どころ",
              "gear は Hex から取らない",
              "clone して自分の置き場に置き、path か自分の git で足す(gleam.toml の [dependencies] に "
                <> package.name
                <> " = { path = \"…\" } か { git = \"…\", ref = \"…\" })",
            ),
          ]
        }
    }
  }
}

fn unreadable_note(file: String, package: Package) -> Note {
  conflict(
    file
      <> ": "
      <> case package.name {
      "" -> "lock"
      name -> name
    }
      <> " が読めない("
      <> package.unreadable
      <> ")",
    53,
    "gear の出どころ",
    "読めない package は gear か見分けられないので止める",
    case package.toml_missing {
      True -> "manifest.toml のある dir で gleam deps download してから生成し直す"
      False ->
        "lock と gleam.toml は gleam が読める形のまま置き、gear の指し先は [yumemi] targets か [yumemi.targets.<指し先>] module で書く"
    },
  )
}

/// app が宣言した指し先("workers"・"lambda")。宣言が無ければ ["workers"]。
pub fn app_targets(app: App) -> List(String) {
  case app.server.targets {
    None -> ["workers"]
    Some(targets) ->
      list.map(targets, fn(target) {
        case target {
          model.WorkersTarget -> "workers"
          model.LambdaTarget(..) -> "lambda"
        }
      })
      |> list.unique
  }
}

fn label(target: String) -> String {
  case target {
    "workers" -> "Workers"
    "lambda" -> "Lambda"
    other -> other
  }
}

fn gear_notes(
  package: Package,
  all: List(Package),
  cover: option.Option(Cover),
) -> List(Note) {
  case package.targets_unreadable {
    "" -> {
      let #(target_notes, supported, modules) = target_notes(package)
      let #(graph, unresolved) = case modules {
        [] -> #([], [])
        _ -> package_graph(package)
      }
      let ranges = module_ranges(modules, graph)
      list.flatten([
        target_notes,
        case target_notes, cover {
          [], Some(cover) -> cover_notes(package, supported, cover)
          _, _ -> []
        },
        const_notes(package),
        object_notes(package, modules),
        script_notes(package, supported, ranges),
        // 指し先が 1 つの gear はどの file もその指し先の殻にしか入らないので、辿らない
        case supported {
          Some([_]) -> []
          _ -> graph_notes(package, graph, ranges, unresolved)
        },
        helper_notes(package, all, supported),
      ])
    }
    // 指し先の表が読めないときは指し先が分からないので、走査は当てない(第 55 条を直してから)
    reason -> [
      conflict(
        package.name <> "/gleam.toml: " <> reason,
        55,
        "gear の指し先",
        "指し先の書き方は [yumemi] targets か [yumemi.targets.<指し先>] module",
        "[yumemi.targets.<指し先>] の表には module = \"<道>\" の 1 行だけを書く(Workers の表には durable_objects も書ける。指し先は workers・lambda)",
      ),
      ..const_notes(package)
    ]
  }
}

/// 第 55 条(0.18.0):gear の DO の項の形(`object_problems`)と adapter の在処。adapter は `[yumemi.targets.workers]` の
/// module(`files` の Workers の file)が名指しで export する(`export class`・`export const`・`export { … }`。`export *` は
/// 辿らない)。字を読む検査で、迂回を止めるものではない(第 56 条と同じ限り)。module の file が無いときは module の側の
/// 第 55 条が止めるので、在処は見ない。
fn object_notes(
  package: Package,
  files: List(#(String, String)),
) -> List(Note) {
  let toml = package.name <> "/gleam.toml"
  let form =
    "durable_objects = [{ class = \"<export する名>\", adapter = \"<Workers の module の class>\", methods = [\"<RPC の method>\"] }]"
  let shape =
    list.map(package.object_problems, fn(problem) {
      conflict(
        toml <> ": " <> problem,
        55,
        "gear の指し先",
        "gear の DO は [yumemi.targets.workers] に key 3 つ(class・adapter・methods)の項で書く",
        form <> " の形に直す",
      )
    })
  let place = case package.objects, list.key_find(files, "workers") {
    [_, ..], Ok(file) -> {
      let #(text, _) = read_text(package.dir <> "/src/" <> file)
      let names = exported_names(text)
      list.filter_map(package.objects, fn(object) {
        let #(class, adapter, _) = object
        case list.contains(names, adapter) {
          True -> Error(Nil)
          False ->
            Ok(conflict(
              toml
                <> ": [yumemi.targets.workers] durable_objects の class \""
                <> class
                <> "\" の adapter \""
                <> adapter
                <> "\" を "
                <> package.name
                <> "/src/"
                <> file
                <> " が名指しで export していない",
              55,
              "gear の指し先",
              "殻は adapter を Workers の module から名で import する",
              "Workers の module に export class "
                <> adapter
                <> " を書く(export * は辿らない。名指しの export を書く)",
            ))
        }
      })
    }
    _, _ -> []
  }
  list.append(shape, place)
}

/// 第 55 条の書き方の検査と、gear の指し先(None は「宣言した全指し先」)、指し先ごとの module の file(`src` からの道)。
fn target_notes(
  package: Package,
) -> #(List(Note), option.Option(List(String)), List(#(String, String))) {
  let toml = package.name <> "/gleam.toml"
  let fix = "\"workers\"・\"lambda\" で 1 つずつ書く"
  case package.targets, package.modules {
    // 両方を書いた gear は、指し先ごとの module の側で読む(走査の直し方が「targets を書く」と食い違わないよう)
    Some(_), [_, ..] -> {
      let #(notes, supported, files) = module_notes(package, toml)
      #(
        [
          conflict(
            toml <> ": [yumemi] targets と [yumemi.targets.<指し先>] の両方がある",
            55,
            "gear の指し先",
            "指し先の書き方は 1 つ",
            "指し先ごとの module を持つなら [yumemi] の targets を消す(module を書いた指し先がその gear の指し先)",
          ),
          ..notes
        ],
        supported,
        files,
      )
    }
    Some(targets), [] -> {
      let unknown =
        list.filter(targets, fn(target) {
          !list.contains(["workers", "lambda"], target)
        })
      let notes = case targets, unknown, list.unique(targets) == targets {
        [], _, _ -> [
          conflict(
            toml <> ": [yumemi] targets が空",
            55,
            "gear の指し先",
            "空の指し先の gear はどの app にも入らない",
            "動く指し先を " <> fix <> "(全指し先で動くなら targets の行を消す)",
          ),
        ]
        _, [_, ..], _ -> [
          conflict(
            toml
              <> ": [yumemi] targets の "
              <> string.join(
              list.map(unknown, fn(name) { "\"" <> name <> "\"" }),
              "・",
            )
              <> " は知らない指し先",
            55,
            "gear の指し先",
            "指し先は workers と lambda",
            fix,
          ),
        ]
        _, [], False -> [
          conflict(
            toml <> ": [yumemi] targets に同じ指し先が 2 つある",
            55,
            "gear の指し先",
            "指し先は 1 つずつ",
            fix,
          ),
        ]
        _, [], True -> []
      }
      #(notes, Some(targets), [])
    }
    None, [] -> #([], None, [])
    None, _ -> module_notes(package, toml)
  }
}

/// 指し先ごとの module の検査と、gear の指し先・module の file。
fn module_notes(
  package: Package,
  toml: String,
) -> #(List(Note), option.Option(List(String)), List(#(String, String))) {
  let modules = package.modules
  let checked =
    list.map(modules, fn(row) {
      let #(target, module) = row
      let place =
        toml
        <> ": [yumemi.targets."
        <> target
        <> "] module = \""
        <> module
        <> "\""
      case valid_module(module) {
        False -> #(
          Error(conflict(
            place <> " の道が読めない",
            55,
            "gear の指し先",
            "module は gear の src/ からの道",
            "拡張子を付けず、src/ からの道で書く(例 module = \"egress_do\")",
          )),
          target,
        )
        True -> {
          let base = package.dir <> "/src/" <> module
          case is_file(base <> ".mjs"), is_file(base <> ".gleam") {
            True, _ -> #(Ok(module <> ".mjs"), target)
            _, True -> #(Ok(module <> ".gleam"), target)
            False, False -> #(
              Error(Note(
                class: stop.Missing,
                text: place
                  <> " の file が無い:"
                  <> package.name
                  <> "/src/"
                  <> module
                  <> ".mjs(.gleam も無い)(第 55 条 gear の指し先)── その file を置くか、表を消す",
              )),
              target,
            )
          }
        }
      }
    })
  let notes =
    list.filter_map(checked, fn(row) {
      case row.0 {
        Error(note) -> Ok(note)
        Ok(_) -> Error(Nil)
      }
    })
  let files =
    list.filter_map(checked, fn(row) {
      case row.0 {
        Ok(file) -> Ok(#(row.1, file))
        Error(_) -> Error(Nil)
      }
    })
  #(notes, Some(list.map(modules, fn(row) { row.0 })), files)
}

fn valid_module(module: String) -> Bool {
  module != ""
  && !string.starts_with(module, "/")
  && !string.ends_with(module, ".mjs")
  && !string.ends_with(module, ".gleam")
  && !list.any(string.split(module, "/"), fn(part) {
    part == "" || part == "." || part == ".."
  })
}

/// 第 55 条:gear の指し先が app の宣言した指し先を覆うか。
fn cover_notes(
  package: Package,
  supported: option.Option(List(String)),
  cover: Cover,
) -> List(Note) {
  case supported {
    None -> []
    Some(targets) ->
      case
        list.filter(cover.declared, fn(target) {
          !list.contains(targets, target)
        })
      {
        [] -> []
        missing -> {
          let labels = fn(names) { string.join(list.map(names, label), "・") }
          // 直し方は gear の書き方(`[yumemi] targets` か指し先ごとの module)と、app が指し先を書いたかで分ける
          let gear_fix = case package.modules {
            [] ->
              "gear の [yumemi] targets に "
              <> string.join(
                list.map(missing, fn(target) { "\"" <> target <> "\"" }),
                "・",
              )
              <> " を足す(gear がその指し先でも動くなら)か、[yumemi] targets を消して [yumemi.targets.<指し先>] module = \"…\" で指し先ごとの module に分ける"
            _ ->
              "gear に "
              <> string.join(
                list.map(missing, fn(target) {
                  "[yumemi.targets." <> target <> "] module = \"…\""
                }),
                "・",
              )
              <> " で "
              <> labels(missing)
              <> " の module を足す"
          }
          let #(app_fact, app_fix) = case cover.written {
            True -> #(
              "app は " <> labels(cover.declared) <> " を宣言している",
              "app の server.gleam の targets から " <> labels(missing) <> " を外す",
            )
            False -> #(
              "app は targets を書いていない(Workers と読む)",
              "app の server.gleam の targets に " <> labels(targets) <> " を書く",
            )
          }
          [
            conflict(
              package.name
                <> "/gleam.toml: gear "
                <> package.name
                <> " の指し先は "
                <> labels(targets)
                <> " だけで、"
                <> app_fact,
              55,
              "gear の指し先",
              "gear は app の宣言した全指し先で動くものだけを入れる",
              gear_fix <> "か、" <> app_fix,
            ),
          ]
        }
      }
  }
}

/// 第 54 条:gear の module の `pub const service`・`collection`・`allow`。
fn const_notes(package: Package) -> List(Note) {
  case source.load(package.dir) {
    Error(source.ParseFailed(path: path, detail: detail)) -> [
      Note(
        class: stop.Syntax,
        text: package.name <> ": " <> path <> ": " <> detail,
      ),
    ]
    Error(source.ReadFailed(path: path)) -> [
      Note(class: stop.Missing, text: package.name <> ": 読めない: " <> path),
    ]
    Ok(units) ->
      list.flat_map(units, fn(unit) {
        unit.module.constants
        |> list.sort(fn(left, right) {
          int.compare(
            left.definition.location.start,
            right.definition.location.start,
          )
        })
        |> list.filter_map(fn(definition) {
          let constant = definition.definition
          case
            constant.publicity,
            list.contains(["service", "collection", "allow"], constant.name)
          {
            glance.Public, True ->
              Ok(conflict(
                package.name
                  <> "/src/"
                  <> unit.path
                  <> ".gleam:"
                  <> string.inspect(line_of_byte(
                  unit.text,
                  constant.location.start,
                ))
                  <> ": gear が pub const "
                  <> constant.name
                  <> " を持っている",
                54,
                "gear が持てないもの",
                "Entity・Service・Authorization はアプリにだけ置く",
                "pub const "
                  <> constant.name
                  <> " の宣言をアプリの src/ へ移し、gear は関数と型だけを持つ(名や設定はアプリから引数で渡す)",
              ))
            _, _ -> Error(Nil)
          }
        })
      })
  }
}

/// 第 55〜57 条の走査。`supported` は gear の指し先、`ranges` は指し先ごとの module の範囲(`module_ranges`)。
fn script_notes(
  package: Package,
  supported: option.Option(List(String)),
  ranges: List(#(String, String)),
) -> List(Note) {
  // file ごとに許す指し先の部品:指し先が 1 つの gear は全 file でその指し先の、指し先ごとの module の範囲はその指し先の
  let allowed = fn(file) {
    case supported {
      Some([only]) -> [only]
      _ -> owners(ranges, file)
    }
  }
  scan_package(package, fn(file, found) {
    finding_note(package, None, supported, file, allowed(file), found)
  })
}

// ── 指し先ごとの module の範囲と import の辿り(G3)───────────────────────────────

/// gear の中の file から file への import(`to` は gear の `src/` からの道)。`external` は Gleam の `@external` の指し先。
type Edge {
  Edge(line: Int, to: String, external: Bool)
}

/// gear の中を指すのに file に解けない相対の import `#(file, 行, 指し先)`(yumemi-016-b4、G3 のゲート 2 の P1-2)。
type Unresolved {
  Unresolved(file: String, line: Int, specifier: String)
}

/// package の `src/` の file ごとの import(gear の中の相対の道と、同じ package の Gleam の module の import だけ)と、
/// gear の中を指すのに file に解けない相対の import。JS の file は字の走査の import、`.gleam` は `@external` と `import`。
fn package_graph(
  package: Package,
) -> #(List(#(String, List(Edge))), List(Unresolved)) {
  let scripts = js_files(package.dir)
  let units = case source.load(package.dir) {
    Ok(units) -> units
    Error(_) -> []
  }
  let modules = list.map(units, fn(unit) { unit.path })
  // 相対の import の 1 つを辺か、解けない import に。gear の外を指す道と相対でない指し先は第 56 条が見るので、どちらにもしない
  let local = fn(file, line, specifier, external) {
    case local_file(package.name, file, specifier, scripts, modules) {
      Ok(to) -> Ok(Ok(Edge(line, to, external)))
      Error(True) -> Ok(Error(Unresolved(file, line, specifier)))
      Error(False) -> Error(Nil)
    }
  }
  let rows =
    list.append(
      list.map(scripts, fn(file) {
        let #(text, _) = read_text(package.dir <> "/src/" <> file)
        #(
          file,
          scan(text)
            |> list.filter_map(fn(found) {
              case found.kind {
                "import" -> local(file, found.line, found.text, False)
                _ -> Error(Nil)
              }
            }),
        )
      }),
      list.map(units, fn(unit) {
        let file = unit.path <> ".gleam"
        let externals =
          gleam_externals(unit.text)
          |> list.filter_map(fn(row) { local(file, row.0, row.1, True) })
        let imports =
          list.filter_map(unit.module.imports, fn(definition) {
            let import_ = definition.definition
            case list.contains(modules, import_.module) {
              True ->
                Ok(
                  Ok(Edge(
                    line_of_byte(unit.text, import_.location.start),
                    import_.module <> ".gleam",
                    False,
                  )),
                )
              False -> Error(Nil)
            }
          })
        #(file, list.append(externals, imports))
      }),
    )
  #(
    list.map(rows, fn(row) { #(row.0, result.values(row.1)) }),
    list.flat_map(rows, fn(row) {
      list.filter_map(row.1, fn(found) {
        case found {
          Error(unresolved) -> Ok(unresolved)
          Ok(_) -> Error(Nil)
        }
      })
    }),
  )
}

/// 相対の指し先を、`file` の dir から当てた gear の `src/` からの道に。`.mjs` の file が無く同じ名の Gleam の module があれば、
/// その `.gleam`(build で `.mjs` になる)。解けないとき、gear の中を指す道(`?`・`#` の付いた道、拡張子の無い道、在らない
/// file)は Error(True)、相対でない指し先と gear の外を指す道と gear の build の `gleam.mjs` は Error(False)。
fn local_file(
  gear: String,
  file: String,
  specifier: String,
  scripts: List(String),
  modules: List(String),
) -> Result(String, Bool) {
  case
    string.starts_with(specifier, "./") || string.starts_with(specifier, "../")
  {
    False -> Error(False)
    True -> {
      let folder =
        string.split(file, "/")
        |> list.reverse
        |> list.drop(1)
      case resolve(list.append(folder, [gear]), string.split(specifier, "/")) {
        // gear の build の頭の `gleam.mjs` は Gleam の prelude の写しで、指し先の部品を持たない
        Ok([package, "gleam.mjs"]) if package == gear -> Error(False)
        Ok([package, first, ..rest]) if package == gear -> {
          let path = string.join([first, ..rest], "/")
          case list.contains(scripts, path), string.ends_with(path, ".mjs") {
            True, _ -> Ok(path)
            False, True -> {
              let module = string.drop_end(path, 4)
              case list.contains(modules, module) {
                True -> Ok(module <> ".gleam")
                False -> Error(True)
              }
            }
            False, False -> Error(True)
          }
        }
        _ -> Error(False)
      }
    }
  }
}

/// 指し先ごとの module の範囲 `#(指し先, file)`(G1 のゲート 2 の P1-7 の決め):module の file と、`.gleam` の module なら
/// その `@external` が指す gear の中の JS(FFI)。module が Gleam で import する module と、JS の module が import する
/// file は範囲に入れない(指し先に依らない file として契約だけを触る)。
fn module_ranges(
  modules: List(#(String, String)),
  graph: List(#(String, List(Edge))),
) -> List(#(String, String)) {
  list.flat_map(modules, fn(row) {
    let #(target, file) = row
    let ffi = case string.ends_with(file, ".gleam") {
      True ->
        list.key_find(graph, file)
        |> result.unwrap([])
        |> list.filter_map(fn(edge) {
          case edge.external {
            True -> Ok(#(target, edge.to))
            False -> Error(Nil)
          }
        })
      False -> []
    }
    [#(target, file), ..ffi]
  })
  |> list.unique
}

/// file を範囲に持つ指し先(範囲の外は [])。
fn owners(ranges: List(#(String, String)), file: String) -> List(String) {
  list.filter_map(ranges, fn(row) {
    case row.1 == file {
      True -> Ok(row.0)
      False -> Error(Nil)
    }
  })
}

/// 第 86 条:指し先ごとの module の範囲の file を、範囲の違う file が import している(G1 のゲート 2 の P1-2)。Lambda の
/// module が Workers の module を、指し先に依らない file が指し先ごとの module を import すると、その file を引く殻に
/// ほかの指し先の部品が入る。辿りは 1 段ずつ見る(Lambda の module → 共有の file → Workers の module は、共有の file の
/// import で止まる)。gear の中を指すのに file に解けない相対の import(`./w.mjs?v=1`・`./w.mjs#a`・`./w`・在らない file)は
/// 辿れず、node は `?` と `#` を落として読むので範囲を越えうる ── 見分けられないものは止める(fail closed、yumemi-016-b4)。
fn graph_notes(
  package: Package,
  graph: List(#(String, List(Edge))),
  ranges: List(#(String, String)),
  unresolved: List(Unresolved),
) -> List(Note) {
  let labels = fn(names) { string.join(list.map(names, label), "・") }
  let unresolved_notes =
    list.map(unresolved, fn(found) {
      conflict(
        package.name
          <> "/src/"
          <> found.file
          <> ":"
          <> string.inspect(found.line)
          <> ": import \""
          <> found.specifier
          <> "\" が gear の中の file に解けない(? や # の付いた道、拡張子の無い道、在らない file)",
        86,
        "指し先ごとの module の import",
        "解けない import は辿れず、指し先ごとの module の範囲を越えていないか見分けられない",
        "import は gear の中に在る file の道を拡張子まで書き、? と # を付けない(Gleam の module は <道>.mjs)",
      )
    })
  let crossing =
    list.flat_map(graph, fn(node) {
      let #(file, edges) = node
      let from = owners(ranges, file)
      list.filter_map(edges, fn(edge) {
        let to = owners(ranges, edge.to)
        let place =
          package.name
          <> "/src/"
          <> file
          <> ":"
          <> string.inspect(edge.line)
          <> ": "
        case to, from {
          [], _ -> Error(Nil)
          _, _ if to == from -> Error(Nil)
          _, [] ->
            Ok(conflict(
              place
                <> edge.to
                <> " を import している。"
                <> edge.to
                <> " は "
                <> labels(to)
                <> " の module",
              86,
              "指し先ごとの module の import",
              "指し先ごとの module はその指し先の殻だけが import する。指し先に依らない file から import すると、ほかの指し先の殻にも入る",
              "この import を外す。指し先ごとの違いは、指し先ごとの module の側から共有の file を import して実装を渡す形で書く",
            ))
          _, _ ->
            Ok(conflict(
              place
                <> labels(from)
                <> " の module が "
                <> labels(to)
                <> " の module の "
                <> edge.to
                <> " を import している",
              86,
              "指し先ごとの module の import",
              "指し先ごとの module はほかの指し先の module を import しない。import すると "
                <> labels(from)
                <> " の殻に "
                <> labels(to)
                <> " の部品が入る",
              "両方で使う部分を指し先に依らない file に分け、両方の module からそれを import する",
            ))
        }
      })
    })
  list.append(unresolved_notes, crossing)
}

/// gear が Gleam で import する、gear でない local・git の package(依存を辿った閉包。Hex・gear・yumemi で辿るのを止める)に、
/// 第 56 条の走査を当てる(G1 のゲート 2 の P1-3、鷹野の裁定、fail closed)。部品を許すのは指し先が 1 つの gear のその指し先
/// だけ(指し先ごとの module を持つ gear の依存は、どの指し先で読まれるか分からない)。読めない package は第 53 条が止める。
fn helper_notes(
  gear: Package,
  all: List(Package),
  supported: option.Option(List(String)),
) -> List(Note) {
  let allowed = case supported {
    Some([only]) -> [only]
    _ -> []
  }
  reach(gear.requirements, all, [])
  |> list.sort(string.compare)
  |> list.filter_map(fn(name) { list.find(all, fn(row) { row.name == name }) })
  |> list.flat_map(fn(helper) {
    scan_package(helper, fn(file, found) {
      finding_note(helper, Some(gear.name), supported, file, allowed, found)
    })
  })
}

/// `names` から requirements を辿って届く、gear でない local・git の package の名。
fn reach(
  names: List(String),
  all: List(Package),
  seen: List(String),
) -> List(String) {
  case names {
    [] -> seen
    [name, ..rest] ->
      case
        list.contains(seen, name),
        list.find(all, fn(row) { row.name == name })
      {
        False, Ok(row) ->
          case
            !row.gear
            && row.unreadable == ""
            && row.name != "yumemi"
            && { row.source == "local" || row.source == "git" }
          {
            True ->
              reach(list.append(rest, row.requirements), all, [name, ..seen])
            False -> reach(rest, all, seen)
          }
        _, _ -> reach(rest, all, seen)
      }
  }
}

/// package の `src/` の JS と Gleam の `@external` を走査し、見つけた物を `note` で条文にする。
fn scan_package(
  package: Package,
  note: fn(String, Finding) -> Result(Note, Nil),
) -> List(Note) {
  let scripts =
    js_files(package.dir)
    |> list.flat_map(fn(file) {
      let #(text, _) = read_text(package.dir <> "/src/" <> file)
      scan(text)
      |> list.filter_map(fn(found) { note(file, found) })
    })
  let externals = case source.load(package.dir) {
    Error(_) -> []
    Ok(units) ->
      list.flat_map(units, fn(unit) {
        let file = unit.path <> ".gleam"
        gleam_externals(unit.text)
        |> list.filter_map(fn(row) {
          note(file, Finding(line: row.0, kind: "import", text: row.1))
        })
      })
  }
  list.append(scripts, externals)
}

/// 走査で拾った 1 つを条文に。`via` は gear が import する package を見ているときの gear の名(第 56 条だけを当て、第 57 条は
/// 当てない)。
fn finding_note(
  package: Package,
  via: option.Option(String),
  supported: option.Option(List(String)),
  file: String,
  allowed: List(String),
  found: Finding,
) -> Result(Note, Nil) {
  let place =
    package.name
    <> "/src/"
    <> file
    <> ":"
    <> string.inspect(found.line)
    <> ": "
    <> case via {
      Some(gear) -> "gear " <> gear <> " が import する package の "
      None -> ""
    }
  let workers = list.contains(allowed, "workers")
  let lambda = list.contains(allowed, "lambda")
  let workers_note = fn(what) {
    case via, supported {
      Some(gear), _ ->
        Ok(conflict(
          place <> what <> " は Workers の部品",
          56,
          "gear の JS は契約だけを触る",
          "gear が Gleam で import する package も gear と同じ走査を受ける",
          "Workers の部品を gear "
            <> gear
            <> " の [yumemi.targets.workers] の module へ移すか、その package を gear にして([yumemi] gear = true)指し先を書く",
        ))
      None, None ->
        Ok(conflict(
          place <> what <> " は Workers の部品",
          55,
          "gear の指し先",
          "targets を書かない gear は宣言した全指し先で動くと読む",
          "gear の gleam.toml の [yumemi] に targets = [\"workers\"] を書くか、Workers の部品を [yumemi.targets.workers] module = \"…\" の module へ移し、Lambda の module を並べる",
        ))
      None, Some(_) ->
        Ok(conflict(
          place <> what <> " は Workers の部品で、この file は Workers の module でない",
          56,
          "gear の JS は契約だけを触る",
          "Workers の部品を使えるのは Workers だけの gear か [yumemi.targets.workers] の module",
          "Workers の部品を [yumemi.targets.workers] の module へ移し、契約の口(x.after・x.secret・x.vars)で書けるものはそれで書く",
        ))
    }
  }
  case found.kind {
    "workers" ->
      case workers {
        True -> Error(Nil)
        False -> workers_note(found.text)
      }
    "env" | "env_whole" -> env_note(place, found, workers)
    "name" ->
      case via {
        Some(_) -> Error(Nil)
        None ->
          Ok(conflict(
            place <> found.text <> " の名が字の literal",
            57,
            "gear はアプリの名を知らない",
            "env の名はアプリの宣言が決める",
            "名はアプリから引数で受け取り、x."
              <> case string.starts_with(found.text, "vars") {
              True -> "vars"
              False -> "secret"
            }
              <> "(name) と書く",
          ))
      }
    _ ->
      case import_class(package.name, file, found.text) {
        Ok(Nil) -> Error(Nil)
        Error("workers") ->
          case workers {
            True -> Error(Nil)
            False -> workers_note("import \"" <> found.text <> "\"")
          }
        Error("node") ->
          case lambda, via {
            True, _ -> Error(Nil)
            False, None ->
              Ok(import_note(
                place,
                found.text,
                "Lambda の部品で、この file は Lambda の module でない",
                "node:* を使えるのは Lambda だけの gear か [yumemi.targets.lambda] の module。その module へ移す",
              ))
            // gear が import する package の文言(G2 のゲート 2 の P2-2)
            False, Some(gear) ->
              Ok(import_note(
                place,
                found.text,
                "Lambda の部品で、gear が import する package は指し先ごとの module でない",
                "node:* の部品を gear "
                  <> gear
                  <> " の [yumemi.targets.lambda] の module へ移すか、その package を gear にして([yumemi] gear = true)指し先を書く",
              ))
          }
        Error(why) ->
          Ok(
            import_note(place, found.text, why, case via {
              None ->
                "gear の中の相対の道・../yumemi/yumemi/server/target.mjs・許しの表("
                <> string.join(lock.allowed, "・")
                <> ")の build だけを import する。npm の package は使わない"
              Some(gear) ->
                "gear "
                <> gear
                <> " が import する package も、import できるのはその package の中の相対の道・../yumemi/yumemi/server/target.mjs・許しの表("
                <> string.join(lock.allowed, "・")
                <> ")の build だけ。npm の package は使わない"
            }),
          )
      }
  }
}

/// env の読み(第 56 条)。G2 のゲート 2 の P1-1 の裁定 (a):Workers の部品を許す file(Workers だけの gear・workers の module)
/// では `<式>.env.<名>`・素の `env.<名>` を止めない(DO の namespace・鍵の binding は `x.secret` で読めない)。env を丸ごと
/// 変数に入れる形はそこでも止め、直し方は「口まで 1 続きで呼ぶ」。契約だけの file は全部の形と `process.env` を止め、
/// 直し方は「x.secret・x.vars で読む」。`process.env` はどの file でも止める。
fn env_note(place: String, found: Finding, workers: Bool) -> Result(Note, Nil) {
  let fact = case found.kind {
    "env_whole" -> place <> found.text <> " を丸ごと変数に入れている(分割代入・別名)"
    _ -> place <> found.text <> " は env の読み"
  }
  case workers && found.text != "process.env", found.kind {
    True, "env" -> Error(Nil)
    True, _ ->
      Ok(conflict(
        fact,
        56,
        "gear の JS は契約だけを触る",
        "Workers の部品を許す file でも、env は口まで字で見える形で読む。丸ごと変数に入れると走査が部品を見分けられない",
        "x.env.<名> から口まで 1 続きで呼ぶ(x.env.<名>.get(…)・f(x.env.<名>) の形)。env を変数に入れない",
      ))
    False, _ ->
      Ok(conflict(
        fact,
        56,
        "gear の JS は契約だけを触る",
        "gear は秘密と設定を x.secret・x.vars だけで読む。x.env・env・process.env は契約の口でなく、読めばアプリの名を知る",
        "x.secret(name)・x.vars(name) で読み、名はアプリから引数で受け取る(Workers の binding が要るなら、その読みを [yumemi.targets.workers] の module へ移す)",
      ))
  }
}

fn import_note(
  place: String,
  specifier: String,
  why: String,
  fix: String,
) -> Note {
  conflict(
    place
      <> "import \""
      <> case specifier {
      "?" -> "(字の literal でない)"
      _ -> specifier
    }
      <> "\" は "
      <> why,
    56,
    "gear の JS は契約だけを触る",
    "gear が触るのは指し先の契約だけ",
    fix,
  )
}

/// import の出どころの分け。通すなら Ok、止めるなら理由("workers"・"node" は指し先の部品)。gear の `src/<file>` は
/// build で `<gear>/<file>` に置かれるので、相対の道を build の root からの道に直して見る。
fn import_class(
  gear: String,
  file: String,
  specifier: String,
) -> Result(Nil, String) {
  case
    specifier,
    string.starts_with(specifier, "./") || string.starts_with(specifier, "../")
  {
    "?", _ -> Error("字の literal でない動的な import で、指し先が読めない")
    _, False ->
      case
        string.starts_with(specifier, "cloudflare:"),
        string.starts_with(specifier, "node:")
      {
        True, _ -> Error("workers")
        _, True -> Error("node")
        _, _ -> Error("bare な名(npm の package)か絶対の path・URL")
      }
    _, True -> {
      let folder =
        string.split(file, "/")
        |> list.reverse
        |> list.drop(1)
      case resolve(list.append(folder, [gear]), string.split(specifier, "/")) {
        Ok([package, _, ..]) if package == gear -> Ok(Nil)
        Ok(["yumemi", "yumemi", "server", "target.mjs"]) -> Ok(Nil)
        Ok(["prelude.mjs"]) -> Ok(Nil)
        Ok([package, _, ..]) ->
          case list.contains(lock.allowed, package) {
            True -> Ok(Nil)
            False ->
              Error(
                package
                <> " の build を指す(gear の外で、yumemi/server/target.mjs でも許しの表でもない)",
              )
          }
        _ -> Error("build の外を指す")
      }
    }
  }
}

/// 逆順の道 `base` に `parts` を当てた、build の root からの道(root の外へ出たら Error)。
fn resolve(
  base: List(String),
  parts: List(String),
) -> Result(List(String), Nil) {
  case parts {
    [] -> Ok(list.reverse(base))
    [".", ..rest] | ["", ..rest] -> resolve(base, rest)
    ["..", ..rest] ->
      case base {
        [] -> Error(Nil)
        [_, ..up] -> resolve(up, rest)
      }
    [part, ..rest] -> resolve([part, ..base], rest)
  }
}

/// 止めの文言:`<file>:<行>: <事実>(第 N 条 <題>、<理由>)── <直し方>`。
fn conflict(
  fact: String,
  number: Int,
  title: String,
  why: String,
  fix: String,
) -> Note {
  Note(
    class: stop.Conflict,
    text: fact
      <> "(第 "
      <> string.inspect(number)
      <> " 条 "
      <> title
      <> "、"
      <> why
      <> ")── "
      <> fix,
  )
}
