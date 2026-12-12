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
      io.println("Applied the gear articles: " <> dir)
      case notes {
        [] -> Nil
        _ -> io.println_error(stop.report(notes))
      }
      case stop.worst(notes) {
        0 -> Nil
        code -> {
          io.println_error("Exit code: " <> int.to_string(code))
          halt(code)
        }
      }
    }
    _ -> {
      io.println_error(
        "Usage: gleam run -m yumemi/gen/gear -- --gear <gear dir>",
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
            #(
              "AppSystem",
              "the shell's AppSystem (the entry of calls between apps)",
            ),
            #("YumemiLive", "the signal's YumemiLive (0.14)"),
          ],
          list.map(app.server.systems, fn(system) {
            #(
              naming.pascal(system.name),
              "the entry class of " <> system.name <> " in systems",
            )
          }),
        )
      let place = fn(object: model.GearObject) {
        object.gear <> "/gleam.toml: [yumemi.targets.workers] durable_objects"
      }
      let fix =
        "rename the class or adapter in the gear's gleam.toml so each is used once in the app, and match the class_name in the app's wrangler"
      let reserved_notes =
        list.flat_map(all, fn(object) {
          list.filter_map(
            [#("class", object.class), #("adapter", object.adapter)],
            fn(row) {
              case list.key_find(reserved, row.1) {
                Ok(owner) ->
                  Ok(conflict(
                    place(object)
                      <> ": the "
                      <> row.0
                      <> " \""
                      <> row.1
                      <> "\" collides with "
                      <> owner,
                    85,
                    "the shell exports " <> owner <> " under the same name",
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
                "gears "
                  <> string.join(owners, ", ")
                  <> ": the durable_objects class \""
                  <> class
                  <> "\" appears in more than one gear",
                85,
                "the shell exports each class by its name, so a name can be written once",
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
                "the durable_objects adapter \""
                  <> adapter
                  <> "\" comes from different modules: "
                  <> string.join(sources, ", "),
                85,
                "the shell imports each adapter by its name, so one name cannot come from two modules",
                "rename the adapter the gear's Workers module exports, and match the adapter in the gear's gleam.toml",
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
                  <> ": the class \""
                  <> object.class
                  <> "\" has the name of an adapter of gear "
                  <> other.gear,
                85,
                "the shell imports adapters and exports classes, so they cannot share a name",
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
        #("Hook(name: \"" <> hook.name <> "\") in hooks", hook.module)
      }),
      list.flat_map(app.server.connectors, fn(connector) {
        list.filter_map(connector.ports, fn(port) {
          case port {
            model.FetchPort(name: name, module: module, ..) ->
              Ok(#(
                "Fetch(name: \""
                  <> name
                  <> "\") of "
                  <> connector.name
                  <> " in connectors",
                module,
              ))
            model.PurePort(name: name, module: module, ..) ->
              Ok(#(
                "Pure(name: \""
                  <> name
                  <> "\") of "
                  <> connector.name
                  <> " in connectors",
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
        let place = "server.gleam: the module \"" <> module <> "\" of " <> slot
        case list.find(all, fn(package) { package.name == name }) {
          // gear の印はあるが認めない package(Hex・読めない)は package の側の第 53・55 条が止める
          Ok(package) if package.gear ->
            case accepted(package) {
              True -> module_reference_notes(place, package, path, declared)
              False -> []
            }
          _ -> [
            conflict(
              place <> ": " <> name <> " is not a gear in the app's lock",
              53,
              "\"<gear>:<path>\" points at a module of a gear ([yumemi] gear = true) in the app's lock",
              "add the gear to [dependencies] in gleam.toml by path or git, run gleam deps download and generate again (for a module in the app's src/, write it without :)",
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
        place <> ": cannot read the path",
        85,
        "the path in \"<gear>:<path>\" is a path from the gear's src/",
        "write the path from the gear's src/ without an extension (for example \""
          <> package.name
          <> ":egress\")",
      ),
    ]
    True, False, _ -> [
      Note(
        class: stop.Missing,
        text: place
          <> ": no file "
          <> package.name
          <> "/src/"
          <> path
          <> ".mjs (and no .gleam) (article 85) — put the file in the gear, or fix the module path",
      ),
    ]
    True, True, [target] if declared != [target] -> [
      conflict(
        place
          <> ": it is the "
          <> label(target)
          <> " module of gear "
          <> package.name,
        85,
        "the modules of Hook, Fetch and Pure are loaded from files both shells import, so pointing at the "
          <> label(target)
          <> " module puts "
          <> label(target)
          <> " parts into the "
          <> string.join(
          list.map(list.filter(declared, fn(other) { other != target }), label),
          " and ",
        )
          <> " shell",
        "the shell imports a per-target module, so the app does not point at it; point at a shared module of the gear and write the per-target differences inside the gear (the per-target module hands its implementation to the shared file)",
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
        text: "cannot write a temporary dir ("
          <> reason
          <> ") — gear check reads the gear's gleam.toml from a stand-in package in the OS's temporary dir; point TMPDIR at a writable dir and run it again",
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
          <> " has no [yumemi] gear = true (not a gear) — if it is a gear, write gear = true in [yumemi] of gleam.toml",
      ),
    ]
    reason, _ ->
      case self.toml_missing {
        True -> [
          Note(
            class: stop.Missing,
            text: "no gleam.toml (" <> reason <> ") — run it in the gear's dir",
          ),
        ]
        False -> [
          conflict(
            "cannot read gleam.toml (" <> reason <> ")",
            53,
            "a package that cannot be read cannot be told apart from a gear, so it stops",
            "keep gleam.toml in a form gleam can read",
          ),
        ]
      }
  }
}

fn lock_file(present: Bool) -> String {
  case present {
    True -> "manifest.toml"
    False -> "gleam.toml (no lock)"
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
                <> " comes from "
                <> package.source,
              53,
              "a gear never comes from Hex",
              "clone it into your place and add it by path or by your own git ("
                <> package.name
                <> " = { path = \"…\" } or { git = \"…\", ref = \"…\" } in [dependencies] of gleam.toml)",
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
      <> ": cannot read it ("
      <> package.unreadable
      <> ")",
    53,
    "a package that cannot be read cannot be told apart from a gear, so it stops",
    case package.toml_missing {
      True ->
        "run gleam deps download in the dir with manifest.toml and generate again"
      False ->
        "keep the lock and gleam.toml in a form gleam can read, and write a gear's targets with [yumemi] targets or [yumemi.targets.<target>] module"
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
        "a gear's targets are written with [yumemi] targets or [yumemi.targets.<target>] module",
        "write only the line module = \"<path>\" in a [yumemi.targets.<target>] table (the Workers table may also hold durable_objects; the targets are workers and lambda)",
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
    "durable_objects = [{ class = \"<exported name>\", adapter = \"<class in the Workers module>\", methods = [\"<RPC method>\"] }]"
  let shape =
    list.map(package.object_problems, fn(problem) {
      conflict(
        toml <> ": " <> problem,
        55,
        "a gear's Durable Objects are written in [yumemi.targets.workers] as items with 3 keys (class, adapter and methods)",
        "rewrite it as " <> form,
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
                <> ": [yumemi.targets.workers] durable_objects: "
                <> package.name
                <> "/src/"
                <> file
                <> " does not export the adapter \""
                <> adapter
                <> "\" of the class \""
                <> class
                <> "\" by name",
              55,
              "the shell imports the adapter from the Workers module by name",
              "write export class "
                <> adapter
                <> " in the Workers module (export * is not followed; export it by name)",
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
  let fix = "write \"workers\" and \"lambda\" once each"
  case package.targets, package.modules {
    // 両方を書いた gear は、指し先ごとの module の側で読む(走査の直し方が「targets を書く」と食い違わないよう)
    Some(_), [_, ..] -> {
      let #(notes, supported, files) = module_notes(package, toml)
      #(
        [
          conflict(
            toml
              <> ": both [yumemi] targets and [yumemi.targets.<target>] are written",
            55,
            "a gear's targets are written one way",
            "with per-target modules, delete targets from [yumemi] (the targets with a module are the gear's targets)",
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
            toml <> ": [yumemi] targets is empty",
            55,
            "a gear with no targets fits no app",
            "list the targets it runs on; "
              <> fix
              <> " (if it runs on every target, delete the targets line)",
          ),
        ]
        _, [_, ..], _ -> [
          conflict(
            toml
              <> ": [yumemi] targets has an unknown target: "
              <> string.join(
              list.map(unknown, fn(name) { "\"" <> name <> "\"" }),
              ", ",
            ),
            55,
            "the targets are workers and lambda",
            fix,
          ),
        ]
        _, [], False -> [
          conflict(
            toml <> ": [yumemi] targets lists a target twice",
            55,
            "each target is written once",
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
            place <> ": cannot read the path",
            55,
            "module is a path from the gear's src/",
            "write the path from src/ without an extension (for example module = \"egress_do\")",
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
                  <> ": no file "
                  <> package.name
                  <> "/src/"
                  <> module
                  <> ".mjs (and no .gleam) (article 55) — put the file there, or delete the table",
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
          let labels = fn(names) {
            string.join(list.map(names, label), " and ")
          }
          // 直し方は gear の書き方(`[yumemi] targets` か指し先ごとの module)と、app が指し先を書いたかで分ける
          let gear_fix = case package.modules {
            [] ->
              "add "
              <> string.join(
                list.map(missing, fn(target) { "\"" <> target <> "\"" }),
                " and ",
              )
              <> " to the gear's [yumemi] targets (if the gear runs there too), or delete [yumemi] targets and split it into per-target modules with [yumemi.targets.<target>] module = \"…\""
            _ ->
              "add a "
              <> labels(missing)
              <> " module to the gear with "
              <> string.join(
                list.map(missing, fn(target) {
                  "[yumemi.targets." <> target <> "] module = \"…\""
                }),
                " and ",
              )
          }
          let #(app_fact, app_fix) = case cover.written {
            True -> #(
              "the app declares " <> labels(cover.declared),
              "drop "
                <> labels(missing)
                <> " from targets in the app's server.gleam",
            )
            False -> #(
              "the app writes no targets (read as Workers)",
              "write "
                <> labels(targets)
                <> " in targets in the app's server.gleam",
            )
          }
          [
            conflict(
              package.name
                <> "/gleam.toml: gear "
                <> package.name
                <> " runs only on "
                <> labels(targets)
                <> ", and "
                <> app_fact,
              55,
              "an app takes only gears that run on every target it declares",
              gear_fix <> ", or " <> app_fix,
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
      Note(class: stop.Missing, text: package.name <> ": cannot read " <> path),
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
                  <> ": the gear has pub const "
                  <> constant.name,
                54,
                "Entities, Services and Authorization belong to the app",
                "move the declaration pub const "
                  <> constant.name
                  <> " to the app's src/ and keep only functions and types in the gear (the app passes names and settings as arguments)",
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
  let labels = fn(names) { string.join(list.map(names, label), " and ") }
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
          <> "\" does not resolve to a file in the gear (a path with ? or #, a path without an extension, or a file that is not there)",
        86,
        "an import that does not resolve cannot be traced, so it cannot be told whether it leaves the per-target module",
        "import a file in the gear by its path with the extension and without ? or # (a Gleam module is <path>.mjs)",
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
                <> "imports "
                <> edge.to
                <> ", the "
                <> labels(to)
                <> " module",
              86,
              "only the shell of its target imports a per-target module; imported from a shared file, it goes into the other target's shell too",
              "drop this import, and write the per-target differences by importing the shared file from the per-target module and handing it the implementation",
            ))
          _, _ ->
            Ok(conflict(
              place
                <> "the "
                <> labels(from)
                <> " module imports "
                <> edge.to
                <> " of the "
                <> labels(to)
                <> " module",
              86,
              "a per-target module does not import another target's module; doing so puts "
                <> labels(to)
                <> " parts into the "
                <> labels(from)
                <> " shell",
              "move what both use into a shared file and import it from both modules",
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
      Some(gear) -> "in a package gear " <> gear <> " imports, "
      None -> ""
    }
  let workers = list.contains(allowed, "workers")
  let lambda = list.contains(allowed, "lambda")
  let workers_note = fn(what) {
    case via, supported {
      Some(gear), _ ->
        Ok(conflict(
          place <> what <> " is a Workers part",
          56,
          "a package a gear imports in Gleam gets the same scan as the gear",
          "move the Workers parts to the [yumemi.targets.workers] module of gear "
            <> gear
            <> ", or make that package a gear ([yumemi] gear = true) and write its targets",
        ))
      None, None ->
        Ok(conflict(
          place <> what <> " is a Workers part",
          55,
          "a gear without targets is read as running on every declared target",
          "write targets = [\"workers\"] in [yumemi] of the gear's gleam.toml, or move the Workers parts to a module with [yumemi.targets.workers] module = \"…\" and add a Lambda module next to it",
        ))
      None, Some(_) ->
        Ok(conflict(
          place
            <> what
            <> " is a Workers part, and this file is not the Workers module",
          56,
          "only a Workers-only gear or the [yumemi.targets.workers] module may use Workers parts",
          "move the Workers parts to the [yumemi.targets.workers] module, and use the target contract (x.after, x.secret and x.vars) where it does the job",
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
            place <> "the name in " <> found.text <> " is a string literal",
            57,
            "the app's declaration decides the env names",
            "take the name from the app as an argument and write x."
              <> case string.starts_with(found.text, "vars") {
              True -> "vars"
              False -> "secret"
            }
              <> "(name)",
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
                "a Lambda part, and this file is not the Lambda module",
                "only a Lambda-only gear or the [yumemi.targets.lambda] module may use node:*; move it to that module",
              ))
            // gear が import する package の文言(G2 のゲート 2 の P2-2)
            False, Some(gear) ->
              Ok(import_note(
                place,
                found.text,
                "a Lambda part, and a package the gear imports is not a per-target module",
                "move the node:* parts to the [yumemi.targets.lambda] module of gear "
                  <> gear
                  <> ", or make that package a gear ([yumemi] gear = true) and write its targets",
              ))
          }
        Error(why) ->
          Ok(
            import_note(place, found.text, why, case via {
              None ->
                "import only relative paths in the gear, ../yumemi/yumemi/server/target.mjs and the builds of the allow table ("
                <> string.join(lock.allowed, ", ")
                <> "); do not use npm packages"
              Some(gear) ->
                "a package gear "
                <> gear
                <> " imports may also import only relative paths in that package, ../yumemi/yumemi/server/target.mjs and the builds of the allow table ("
                <> string.join(lock.allowed, ", ")
                <> "); do not use npm packages"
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
    "env_whole" ->
      place
      <> found.text
      <> " is put whole into a variable (destructuring or an alias)"
    _ -> place <> found.text <> " reads env"
  }
  case workers && found.text != "process.env", found.kind {
    True, "env" -> Error(Nil)
    True, _ ->
      Ok(conflict(
        fact,
        56,
        "even in a file that may use Workers parts, env is read so that the whole expression shows in the text; put whole into a variable, the scan cannot tell the parts",
        "write the binding in one expression from x.env.<name> (x.env.<name>.get(…) or f(x.env.<name>)); do not put env in a variable",
      ))
    False, _ ->
      Ok(conflict(
        fact,
        56,
        "a gear reads secrets and settings only with x.secret and x.vars; x.env, env and process.env are not the target contract, and reading them knows the app's names",
        "read with x.secret(name) and x.vars(name) and take the name from the app as an argument (if a Workers binding is needed, move that read to the [yumemi.targets.workers] module)",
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
      "?" -> "(not a string literal)"
      _ -> specifier
    }
      <> "\": "
      <> why,
    56,
    "a gear touches only the target contract",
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
    "?", _ ->
      Error(
        "a dynamic import without a string literal, so its target cannot be read",
      )
    _, False ->
      case
        string.starts_with(specifier, "cloudflare:"),
        string.starts_with(specifier, "node:")
      {
        True, _ -> Error("workers")
        _, True -> Error("node")
        _, _ ->
          Error("a bare name (an npm package), or an absolute path or URL")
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
                "points at the build of "
                <> package
                <> " (outside the gear, and neither yumemi/server/target.mjs nor the allow table)",
              )
          }
        _ -> Error("points outside the build")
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

/// 止めの文言:`<file>:<行>: <事実> (article N) — <理由>; <直し方>`。
fn conflict(fact: String, number: Int, why: String, fix: String) -> Note {
  Note(
    class: stop.Conflict,
    text: fact
      <> " (article "
      <> string.inspect(number)
      <> ") — "
      <> why
      <> "; "
      <> fix,
  )
}
