//// gear の条文(0.16.0、第 53〜57 条、yumemi-016-g1)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の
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
//// | 第 55 条 | gear の指し先(`targets`・指し先ごとの module)が app の宣言した指し先を覆わない、`targets` を書かない gear の Workers の部品、指し先の書き方 | 4(module の file が無いのは 3) |
//// | 第 56 条 | gear の JS(と Gleam の `@external`)の import が gear の中・`yumemi/server/target.mjs`・許しの表の外、指し先の外の部品、`x.env`・`process.env` の読み。gear が Gleam で import する gear でない local・git の package にも同じ走査を当てる | 4 |
//// | 第 57 条 | `x.secret("…")`・`x.vars("…")` の引数が字の literal | 4 |
////
//// 走査(`scan`・`workers_parts`)は字を読む検査で、別名に入れて呼ぶ形(`const b = env.X; b.get()`)は抜ける。app の ★ の
//// 警告(C4b、第 60 条)も同じ `workers_parts` を呼ぶ。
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
import gleam/string
import yumemi/gen/kit/lock
import yumemi/gen/model.{type App}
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
  )

@external(javascript, "./gear_ffi.mjs", "gear_entries")
fn gear_entries(dir: String) -> #(Bool, List(Entry))

@external(javascript, "./gear_ffi.mjs", "gear_self")
fn gear_self(dir: String) -> Entry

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

/// Workers の部品だけ(`cloudflare:*` の import を含む)を `#(行, 字)` で。app の ★ の警告(第 60 条)が呼ぶ。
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
  )
}

/// gear と認める package:印があり、source が local か git で、読めたもの。
pub fn gears(app_dir: String) -> List(Package) {
  packages(app_dir).1
  |> list.filter(fn(package) {
    package.gear
    && package.unreadable == ""
    && package.targets_unreadable == ""
    && { package.source == "local" || package.source == "git" }
  })
}

// ── 条文 ───────────────────────────────────────────────────────────────────

/// app の宣言した指し先と、それを app が書いたか(書いていなければ ["workers"] と読む)。
type Cover {
  Cover(declared: List(String), written: Bool)
}

/// 第 53〜57 条。`app_dir` の lock の package を読み、gear に条文を当てる。gear を使わない app は []。
pub fn notes(app: App, app_dir: String) -> List(Note) {
  check_targets(
    app_dir,
    option.map(app.server.targets, fn(_) { app_targets(app) }),
  )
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
  let self = package(gear_self(dir))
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
      list.flatten([
        target_notes,
        case target_notes, cover {
          [], Some(cover) -> cover_notes(package, supported, cover)
          _, _ -> []
        },
        const_notes(package),
        script_notes(package, supported, modules),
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
        "[yumemi.targets.<指し先>] の表には module = \"<道>\" の 1 行だけを書く(指し先は workers・lambda)",
      ),
      ..const_notes(package)
    ]
  }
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

/// 第 55〜57 条の走査。`supported` は gear の指し先、`modules` は指し先ごとの module の file。
fn script_notes(
  package: Package,
  supported: option.Option(List(String)),
  modules: List(#(String, String)),
) -> List(Note) {
  // file ごとに許す指し先の部品:指し先が 1 つの gear は全 file でその指し先の、指し先ごとの module はその指し先の
  let allowed = fn(file) {
    case supported, modules {
      Some([only]), _ -> [only]
      _, _ ->
        list.filter_map(modules, fn(row) {
          case row.1 == file {
            True -> Ok(row.0)
            False -> Error(Nil)
          }
        })
    }
  }
  scan_package(package, fn(file, found) {
    finding_note(package, None, supported, file, allowed(file), found)
  })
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
    "env" ->
      Ok(conflict(
        place <> found.text <> " は env の読み",
        56,
        "gear の JS は契約だけを触る",
        "gear は秘密と設定を x.secret・x.vars だけで読む。x.env・process.env は契約の口でなく、読めばアプリの名を知る",
        "x.secret(name)・x.vars(name) で読み、名はアプリから引数で受け取る",
      ))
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
          case lambda {
            True -> Error(Nil)
            False ->
              Ok(import_note(
                place,
                found.text,
                "Lambda の部品で、この file は Lambda の module でない",
                "node:* を使えるのは Lambda だけの gear か [yumemi.targets.lambda] の module。その module へ移す",
              ))
          }
        Error(why) ->
          Ok(import_note(
            place,
            found.text,
            why,
            "gear の中の相対の道・../yumemi/yumemi/server/target.mjs・許しの表("
              <> string.join(lock.allowed, "・")
              <> ")の build だけを import する。npm の package は使わない",
          ))
      }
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
