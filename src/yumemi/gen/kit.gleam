//// kit の条文(0.16.0、第 46〜52 条 = design.v0 の K1〜K7)と、kit に当てる ★ の記述面の条文。
////
//// kit は「自分の置き場にあり、yumemi の記述面の条文を ★ と同じに通る Gleam package」で、`gleam.toml` の
//// `[yumemi] kit = true` と lock の source(local か git)で見分ける。面と kit の lock の package を「yumemi の側・kit・
//// 許しの表」の 3 つに分け、どれでもなければ止める(第 46 条)。lock の読みは `kit/lock`、読めない package は止める。
////
//// | 条 | K | 止めるもの | exit |
//// |---|---|---|---|
//// | 第 46 条 | K1 | lock の package が yumemi の側・kit・許しの表のどれでもない、または読めない | 4 |
//// | 第 47 条 | K2 | `[yumemi]` の表を持つ package の source が hex | 4 |
//// | 第 48 条 | K3 | ★ と kit の module が、直接の依存でない package か、yumemi の側の yumemi 以外を import する | 4 |
//// | 第 49 条 | K4 | kit が static_src・static_sheet・css.Token の literal を書く、面の形(components ほか)を持つ | 4 |
//// | 第 50 条 | K5 | kit の `src/<kit>/gen/escapes.gleam` が作り直した中身と違う | 3 |
//// | 第 51 条 | K6 | kit の yumemi の要求が 1 つの minor に収まらない | 4 |
//// | 第 52 条 | K7 | 逃げ道の JS の入力が yumemi の側・kit・面自身の build の外、kit の逃げ道の path の literal | 4 |

import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/result
import gleam/string
import simplifile
import yumemi/gen/emit/front as front_emit
import yumemi/gen/face
import yumemi/gen/kit/guide
import yumemi/gen/kit/lock.{type Lock, type Locked}
import yumemi/gen/reader/front as reader_front
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}

@external(javascript, "../gen_ffi.mjs", "package_info")
fn package_info(
  dir: String,
) -> #(String, Bool, List(String), String, String, String)

@external(javascript, "../gen_ffi.mjs", "module_names")
fn module_names(dir: String) -> #(Bool, List(String))

@external(javascript, "../gen_ffi.mjs", "home_kits")
fn home_kits(home: String) -> List(String)

@external(javascript, "../gen_ffi.mjs", "import_specifiers")
fn import_specifiers(text: String) -> List(String)

@external(javascript, "../gen_ffi.mjs", "path_literals")
fn path_literals(text: String) -> List(String)

@external(javascript, "../gen_ffi.mjs", "format_text")
fn format_text(text: String) -> String

/// package の `gleam.toml` の読み。
pub type Info {
  Info(
    name: String,
    kit: Bool,
    dependencies: List(String),
    yumemi_requirement: String,
    home: String,
    unreadable: String,
  )
}

pub fn info(dir: String) -> Info {
  let #(name, kit, dependencies, yumemi_requirement, home, unreadable) =
    package_info(dir)
  Info(
    name: name,
    kit: kit,
    dependencies: dependencies,
    yumemi_requirement: yumemi_requirement,
    home: home,
    unreadable: unreadable,
  )
}

fn conflict(text: String) -> Note {
  Note(class: stop.Conflict, text: text)
}

// ── 面の段 ────────────────────────────────────────────────────────────────

/// 面に当てる kit の条文:面の lock(第 46・47 条)、面の ★ の import(第 48 条)、面の lock に載る kit の全部
/// (★ の記述面の条文と第 48〜52 条)。止めの文言の案内の 2 段目を、この面の kit と置き場の kit の名で埋める。
pub fn face_notes(package: face.Package) -> List(Note) {
  let lock = lock.read(package.path)
  let face_info = info(package.path)
  let self = face.package_name(package.path)
  let kits = lock.kits(lock)
  list.flatten([
    dependency_notes(package.name, lock),
    import_notes(
      package.name,
      self,
      package.path,
      face_info.dependencies,
      lock,
      package.units,
      True,
    ),
    list.flat_map(kits, fn(kit) { kit_notes(kit, lock, True).0 }),
    // 第 52 条の静的な側を面の逃げ道にも当てる
    script_notes(
      package.name,
      self,
      package.path,
      bundle_accepted(package.path),
      False,
    ),
  ])
  |> list.unique
}

/// 面の lock に載る kit の名(案内の 2 段目)。
pub fn face_kit_names(package: face.Package) -> List(String) {
  lock.read(package.path)
  |> lock.kits
  |> list.map(fn(kit) { kit.name })
}

/// 置き場の kit の名(面の `[yumemi] home`、無ければ `YUMEMI_HOME`)。
pub fn home_kit_names(package: face.Package) -> List(String) {
  home_kits(info(package.path).home)
}

/// 面の束ね(第 52 条)で通す package の名:面自身と、yumemi の側・kit・許しの表。
pub fn bundle_accepted(face_dir: String) -> List(String) {
  [face.package_name(face_dir), ..lock.accepted(lock.read(face_dir))]
}

// ── 第 46・47 条(K1・K2)──────────────────────────────────────────────────

/// 第 46・47 条:lock(無ければ path を辿った閉包)の package を 3 つに分け、どれでもないもの・読めないものを止める。
pub fn dependency_notes(where: String, lock: Lock) -> List(Note) {
  let side = lock.yumemi_side(lock)
  let file = case lock.present {
    True -> where <> "/manifest.toml: "
    False -> where <> "/gleam.toml (no lock): "
  }
  list.filter_map(lock.packages, fn(locked) {
    let in_side = list.contains(side, locked.name)
    let in_allowed = list.contains(lock.allowed, locked.name)
    // Hex の package と yumemi は名で分ける(どちらも kit にならず、`[yumemi]` の表で分け方が変わらない)。package の
    // `gleam.toml` が無くても(`gleam deps download` の前、写した面の lock が指す yumemi の path が無い)、名が yumemi の側か
    // 許しの表なら分け方は同じ。それ以外の読めない物(source・行・表の型・kit と git の package の toml)は全部止める
    let by_name =
      locked.source == "hex"
      || { locked.name == "yumemi" && locked.source == "local" }
    let unreadable =
      locked.unreadable != ""
      && !{ locked.toml_missing && by_name && { in_side || in_allowed } }
    case
      unreadable,
      locked.kit && locked.source == "hex",
      lock.is_kit(locked),
      locked.name
    {
      True, _, _, _ ->
        Ok(conflict(
          file
          <> name_or_entry(locked)
          <> ": cannot be read ("
          <> locked.unreadable
          <> "); a package that cannot be read cannot be sorted (article 46) — "
          <> case locked.toml_missing {
            // kit・git の package の `gleam.toml` は `build/packages` に取ってくるまで無い
            True ->
              "run gleam deps download in the dir with manifest.toml, then generate again"
            False -> "keep the lock as gleam wrote it"
          },
        ))
      _, True, _, _ ->
        Ok(conflict(
          file
          <> locked.name
          <> " has a [yumemi] table but comes from Hex (article 47) — do not take a kit from Hex; clone it into your place and add it by path or your own git: yumemi kit add <url>",
        ))
      _, _, True, _ -> Error(Nil)
      _, _, _, "yumemi" ->
        case lock.side_source_ok(locked) {
          True -> Error(Nil)
          False ->
            Ok(outside(file, locked, "yumemi comes from neither hex nor a path"))
        }
      _, _, _, _ ->
        case
          { in_side && locked.source == "hex" }
          || { in_allowed && locked.source == "hex" }
        {
          True -> Error(Nil)
          False -> Ok(outside(file, locked, ""))
        }
    }
  })
}

fn name_or_entry(locked: Locked) -> String {
  case locked.name {
    "" -> "lock"
    name -> name
  }
}

fn outside(file: String, locked: Locked, why: String) -> Note {
  conflict(
    file
    <> locked.name
    <> " (source "
    <> locked.source
    <> case why {
      "" -> ""
      _ -> ", " <> why
    }
    <> ") is none of yumemi's side, a kit and the allow table (article 46) — to make it a kit, take it into your place and pass the kit articles (yumemi kit add <url>); to use a general package, bring it to yumemi (the allow table: "
    <> string.join(lock.allowed, ", ")
    <> "); "
    <> guide.steps(),
  )
}

// ── 第 48 条(K3)──────────────────────────────────────────────────────────

/// gleam_stdlib・gleam_json・gleam_time・yumemi の module(package の src が手元に無いとき ── `gleam deps download` の前 ── の代わり)。
fn known_module(package: String, module: String) -> Bool {
  case package {
    "gleam_stdlib" ->
      list.contains(
        [
          "gleam/bit_array", "gleam/bool", "gleam/bytes_builder",
          "gleam/bytes_tree", "gleam/dict", "gleam/dynamic",
          "gleam/dynamic/decode", "gleam/float", "gleam/function", "gleam/int",
          "gleam/io", "gleam/iterator", "gleam/list", "gleam/option",
          "gleam/order", "gleam/pair", "gleam/queue", "gleam/regex",
          "gleam/result", "gleam/set", "gleam/string", "gleam/string_builder",
          "gleam/string_tree", "gleam/uri",
        ],
        module,
      )
    "gleam_json" -> module == "gleam/json"
    "gleam_time" ->
      list.contains(
        ["gleam/time/calendar", "gleam/time/duration", "gleam/time/timestamp"],
        module,
      )
    "yumemi" -> string.starts_with(module, "yumemi/")
    _ -> False
  }
}

/// lock の package ごとの module の表(src が読める物)と、読めない package の名。
fn owners(lock: Lock) -> #(List(#(String, String)), List(String)) {
  list.fold(lock.packages, #([], []), fn(acc, locked) {
    case module_names(locked.dir) {
      #(True, modules) -> #(
        list.append(
          acc.0,
          list.map(modules, fn(module) { #(module, locked.name) }),
        ),
        acc.1,
      )
      #(False, _) -> #(acc.0, [locked.name, ..acc.1])
    }
  })
}

/// 第 48 条:`units`(package `self` の module)の import が、自分の module か、直接の依存に書いた yumemi・kit・許しの表の
/// package の module か。`face` なら `gen/` の module(生成物)も自分の物。
pub fn import_notes(
  where: String,
  self: String,
  self_dir: String,
  direct: List(String),
  lock: Lock,
  units: List(Unit),
  face: Bool,
) -> List(Note) {
  let own = case module_names(self_dir) {
    #(_, modules) -> modules
  }
  let #(table, unlisted) = owners(lock)
  let side = lock.yumemi_side(lock)
  let kit_names = list.map(lock.kits(lock), fn(kit) { kit.name })
  let by_name = fn(name) {
    list.find(lock.packages, fn(locked) { locked.name == name })
  }
  list.flat_map(units, fn(unit) {
    unit.module.imports
    |> list.map(fn(definition) { definition.definition.module })
    |> list.unique
    |> list.filter_map(fn(module) {
      let mine =
        list.contains(own, module)
        || { face && string.starts_with(module, "gen/") }
      let owner = case mine {
        True -> Ok(self)
        False ->
          case list.key_find(table, module) {
            Ok(name) -> Ok(name)
            Error(_) ->
              list.find(unlisted, fn(name) { known_module(name, module) })
          }
      }
      let line = fn(why) {
        Ok(conflict(
          where
          <> "/"
          <> unit.path
          <> ": "
          <> module
          <> " is imported ("
          <> why
          <> ") (article 48) — import only kits written as direct dependencies and packages in the allow table; "
          <> guide.steps(),
        ))
      }
      case owner {
        Ok(name) if name == self -> Error(Nil)
        Ok(name) -> {
          let source = case by_name(name) {
            Ok(locked) -> locked.source
            Error(_) -> ""
          }
          case list.contains(direct, name) {
            False -> line(name <> " is not a direct dependency")
            True ->
              case name {
                "yumemi" -> Error(Nil)
                _ ->
                  case
                    list.contains(kit_names, name),
                    list.contains(lock.allowed, name) && source == "hex",
                    list.contains(side, name)
                  {
                    True, _, _ -> Error(Nil)
                    _, True, _ -> Error(Nil)
                    _, _, True ->
                      line(
                        name
                        <> " is a package of yumemi's side; ★ and kits import only yumemi",
                      )
                    _, _, _ ->
                      line(
                        name
                        <> " is neither a kit nor a package in the allow table",
                      )
                  }
              }
          }
        }
        Error(_) ->
          line("the lock does not say which package the module belongs to")
      }
    })
  })
}

// ── kit の段(第 1〜8・23〜25 条と第 48〜52 条)───────────────────────────────

/// kit 1 つに当てる条文。`owner` は kit の module の持ち主を引く lock(面の段は面の lock、kit の段は kit の lock)。
/// `compare` なら `src/<kit>/gen/escapes.gleam` を作り直して比べる(第 50 条、面の段)。返すのは止めと、逃げ道の名。
pub fn kit_notes(
  kit: Locked,
  owner: Lock,
  compare: Bool,
) -> #(List(Note), List(String)) {
  check(
    kit.name,
    kit.dir,
    kit.dependencies,
    kit.yumemi_requirement,
    owner,
    compare,
  )
}

/// `src/<kit>/gen/escapes.gleam` の module の道。
pub fn generated_module(kit: String) -> String {
  kit <> "/gen/escapes"
}

pub fn check(
  name: String,
  dir: String,
  dependencies: List(String),
  yumemi_requirement: String,
  owner: Lock,
  compare: Bool,
) -> #(List(Note), List(String)) {
  case source.load(dir) {
    Error(source.ParseFailed(path: path, detail: detail)) -> #(
      [Note(class: stop.Syntax, text: name <> ": " <> path <> ": " <> detail)],
      [],
    )
    Error(source.ReadFailed(path: path)) -> #(
      [
        Note(
          class: stop.Missing,
          text: name <> ": " <> path <> ": cannot be read",
        ),
      ],
      [],
    )
    Ok(all_units) -> {
      // 生成物は ★ の条文に掛けない ── 代わりに第 50 条で作り直して比べる(印を信じない)
      let units =
        list.filter(all_units, fn(unit) { unit.path != generated_module(name) })
      let package =
        face.Package(name: name, path: dir, pages: face.NoPages, units: units)
      let escapes = escape_names(dir)
      let notes =
        list.flatten([
          list.flat_map(units, reader_front.kit_unit_notes(name, _)),
          front_emit.kit_package_notes(package),
          import_notes(name, name, dir, dependencies, owner, units, False),
          form_notes(name, dir, units),
          case compare {
            True -> generated_notes(name, dir, escapes)
            False -> []
          },
          version_notes(name, yumemi_requirement),
          script_notes(name, name, dir, [name, ..lock.accepted(owner)], True),
        ])
      #(notes, escapes)
    }
  }
}

@external(javascript, "../gen_ffi.mjs", "escape_names")
fn escape_names(dir: String) -> List(String)

/// 第 49 条:kit の形。kit が持てるのは部品の関数・Style・Gleam の補助・逃げ道で、Page・Layout・Block・Component・shell・門は持てない。
fn form_notes(name: String, dir: String, units: List(Unit)) -> List(Note) {
  let shapes =
    ["src/components", "src/pages", "src/blocks"]
    |> list.filter(fn(path) {
      simplifile.is_directory(dir <> "/" <> path) |> result.unwrap(False)
    })
    |> list.append(
      [
        "src/layout.gleam",
        "src/shell.gleam",
        "src/gate.gleam",
        "src/style.gleam",
      ]
      |> list.filter(fn(path) {
        simplifile.is_file(dir <> "/" <> path) |> result.unwrap(False)
      }),
    )
    |> list.map(fn(path) {
      conflict(
        name
        <> "/"
        <> path
        <> ": the kit has the forms of a face (article 49) — put Page, Layout, Block, Component, shell and gate in the app's face; a kit holds part functions that take values and return el.Element, Styles and escapes",
      )
    })
  // 置き場は units でなく src の全部の module で見る(`source.load` は `src/gen/` の生成の印のある file を読まずに外すので、
  // 印を手で書いた module が ★ の条文の外に出る。kit の生成物は `src/<kit>/gen/` の下だけ)
  let #(_, modules) = module_names(dir)
  let placed =
    modules
    |> list.filter(fn(module) {
      module != name && !string.starts_with(module, name <> "/")
    })
    |> list.map(fn(module) {
      conflict(
        name
        <> "/src/"
        <> module
        <> ".gleam: a kit module is outside src/"
        <> name
        <> "/ (article 49) — put kit modules in src/<kit name>/…; Gleam module names share one space across packages",
      )
    })
  let uses =
    list.flat_map(units, fn(unit) {
      reader_front.kit_form_uses(unit)
      |> list.map(fn(found) {
        conflict(
          name
          <> "/"
          <> unit.path
          <> ": the kit writes "
          <> found
          <> " (article 49) — priv/static and CSS variable names belong to the face; take images as el.Src and colors as css.Paint arguments",
        )
      })
    })
  list.flatten([shapes, placed, uses])
}

/// 作り直した `src/<kit>/gen/escapes.gleam`(gleam format を通した字)。逃げ道が無ければ None。
pub fn generated_text(
  name: String,
  escapes: List(String),
) -> option.Option(String) {
  case escapes {
    [] -> None
    _ -> Some(format_text(front_emit.kit_escapes_text(name, escapes)))
  }
}

pub fn generated_path(name: String, dir: String) -> String {
  dir <> "/src/" <> name <> "/gen/escapes.gleam"
}

/// 第 50 条:kit の生成物を作り直し、置いてある物と比べる(生成の印の行を信じない)。
fn generated_notes(
  name: String,
  dir: String,
  escapes: List(String),
) -> List(Note) {
  let path = generated_path(name, dir)
  let found = simplifile.read(path)
  let missing = fn(text) {
    [
      Note(
        class: stop.Missing,
        text: name
          <> "/src/"
          <> name
          <> "/gen/escapes.gleam: "
          <> text
          <> " (article 50) — run yumemi kit check in the kit to generate again",
      ),
    ]
  }
  case generated_text(name, escapes), found {
    None, Error(_) -> []
    None, Ok(_) -> missing("generated files remain though there are no escapes")
    Some(_), Error(_) -> missing("the generated file is missing")
    Some(expected), Ok(text) if expected == text -> []
    Some(_), Ok(_) -> missing("differs from what the generator writes now")
  }
}

/// 第 51 条:kit の yumemi の要求は 1 つの minor に収める(`>= 0.16.0 and < 0.17.0`、`~> 0.16.0`、`0.16.0`)。
/// path・git の yumemi(手元の開発の形)と、yumemi に依存しない kit は照合しない(版は面の lock の第 41 条が受ける)。
fn version_notes(name: String, requirement: String) -> List(Note) {
  case requirement {
    "" | "path" | "git" -> []
    _ ->
      case one_minor(requirement) {
        True -> []
        False -> [
          conflict(
            name
            <> "/gleam.toml: the yumemi requirement \""
            <> requirement
            <> "\" spans more than one minor (article 51) — write a kit's yumemi requirement as \">= 0.16.0 and < 0.17.0\"; to move up, run yumemi kit check in the kit with the new version",
          ),
        ]
      }
  }
}

pub fn one_minor(requirement: String) -> Bool {
  let parts =
    requirement
    |> string.split(" ")
    |> list.filter(fn(part) { part != "" })
  case parts {
    [exact] -> version(exact) != Error(Nil)
    ["==", exact] -> version(exact) != Error(Nil)
    ["~>", low] ->
      case string.split(low, ".") {
        [_, _, _] -> version(low) != Error(Nil)
        _ -> False
      }
    [">=", low, "and", "<", high] ->
      case version(low), version(high) {
        Ok(#(major, minor, _)), Ok(#(high_major, high_minor, high_patch)) ->
          major == high_major
          && {
            { high_minor == minor && high_patch > 0 }
            || { high_minor == minor + 1 && high_patch == 0 }
          }
        _, _ -> False
      }
    _ -> False
  }
}

fn version(text: String) -> Result(#(Int, Int, Int), Nil) {
  case string.split(text, ".") {
    [major, minor, patch] -> {
      use major <- result.try(int.parse(major))
      use minor <- result.try(int.parse(minor))
      use patch <- result.try(int.parse(patch))
      Ok(#(major, minor, patch))
    }
    _ -> Error(Nil)
  }
}

// ── 第 52 条(K7)の静的な側 ────────────────────────────────────────────────

/// 第 52 条の静的な側:逃げ道(`src/escapes/*.mjs` と `lib/*.mjs`)の import の指し先が、build の上で
/// `accepted` の package(自分・yumemi の側・kit・許しの表)の中に収まるか。bare な npm の名と、字の literal でない
/// 動的な import は止める。`kit` なら path の形の字の literal も止める(アプリの path は置く側が data-* で渡す)。
/// 束ねたときの入力(esbuild の metafile)は `gen_ffi.mjs` の束ねが同じ線で見る。
pub fn script_notes(
  name: String,
  self: String,
  dir: String,
  accepted: List(String),
  kit: Bool,
) -> List(Note) {
  let files =
    list.append(
      list_mjs(dir <> "/src/escapes")
        |> list.map(fn(file) { #("escapes", file) }),
      list_mjs(dir <> "/src/escapes/lib")
        |> list.map(fn(file) { #("escapes/lib", file) }),
    )
  list.flat_map(files, fn(pair) {
    let #(folder, file) = pair
    let where = name <> "/src/" <> folder <> "/" <> file
    case simplifile.read(dir <> "/src/" <> folder <> "/" <> file) {
      Error(_) -> []
      Ok(text) -> {
        let imports =
          import_specifiers(text)
          |> list.filter_map(fn(specifier) {
            case import_target(self, folder, specifier) {
              Ok(package) ->
                case list.contains(accepted, package) {
                  True -> Error(Nil)
                  False ->
                    Ok(script_note(
                      where,
                      specifier
                        <> " points to "
                        <> package
                        <> " (outside yumemi's side, the kits, the allow table and its own build)",
                    ))
                }
              Error(why) -> Ok(script_note(where, specifier <> ": " <> why))
            }
          })
        let paths = case kit {
          False -> []
          True ->
            path_literals(text)
            |> list.map(fn(literal) {
              conflict(
                where
                <> ": a kit escape has the path literal \""
                <> literal
                <> "\" (article 52) — a kit does not know the app's routes; pass the path with data-* from where it is placed",
              )
            })
        }
        list.append(imports, paths)
      }
    }
  })
}

fn script_note(where: String, why: String) -> Note {
  conflict(
    where
    <> ": an import in escape JS: "
    <> why
    <> " (article 52) — an escape reads only its own package and the builds of yumemi's side, the kits and the allow table; do not use npm packages",
  )
}

/// build(`build/dev/javascript/<package>/<folder>/<file>`)の上で、import の指し先がどの package の dir か。
fn import_target(
  self: String,
  folder: String,
  specifier: String,
) -> Result(String, String) {
  case
    string.starts_with(specifier, "./") || string.starts_with(specifier, "../")
  {
    False ->
      case specifier {
        "?" ->
          Error(
            "a dynamic import without a string literal, so its target cannot be read",
          )
        _ -> Error("a bare name (an npm package) or an absolute path")
      }
    True -> {
      let base = list.append([self], string.split(folder, "/"))
      case resolve(list.reverse(base), string.split(specifier, "/")) {
        Ok([package, _, ..]) -> Ok(package)
        Ok(["prelude.mjs"]) -> Ok("gleam")
        _ -> Error("points outside the build")
      }
    }
  }
}

/// 逆順の dir(`reversed`)に `parts` をつなげ、`..` を畳む。build の根より上へ出たら Error。
fn resolve(
  reversed: List(String),
  parts: List(String),
) -> Result(List(String), Nil) {
  case parts {
    [] -> Ok(list.reverse(reversed))
    [".", ..rest] | ["", ..rest] -> resolve(reversed, rest)
    ["..", ..rest] ->
      case reversed {
        [] -> Error(Nil)
        [_, ..up] -> resolve(up, rest)
      }
    [part, ..rest] -> resolve([part, ..reversed], rest)
  }
}

fn list_mjs(dir: String) -> List(String) {
  case simplifile.read_directory(dir) {
    Ok(entries) ->
      entries
      |> list.filter(fn(entry) {
        string.ends_with(entry, ".mjs")
        && simplifile.is_file(dir <> "/" <> entry) |> result.unwrap(False)
      })
      |> list.sort(string.compare)
    Error(_) -> []
  }
}

// ── kit の段の入口(`gleam run -m yumemi/gen -- --kit <dir>`)──────────────────────

/// kit の段の結果:書いた file(`src/<kit>/gen/escapes.gleam`、逃げ道が無ければ無し)と止め。
pub type KitRun {
  KitRun(name: String, written: List(String), removed: Bool, notes: List(Note))
}

/// kit に条文を当て、`src/<kit>/gen/escapes.gleam` を書き直す。kit の印(`[yumemi] kit = true`)が無ければ止める(exit 3)。
pub fn run_kit(dir: String) -> Result(KitRun, Note) {
  let kit_info = info(dir)
  use _ <- result.try(case kit_info.unreadable, kit_info.kit {
    "", True -> Ok(Nil)
    "", False ->
      Error(Note(
        class: stop.Missing,
        text: dir
          <> "/gleam.toml: no kit mark — write kit = true in the [yumemi] table; scaffold a kit with yumemi kit new",
      ))
    why, _ ->
      Error(Note(
        class: stop.Conflict,
        text: dir <> "/gleam.toml: cannot be read (" <> why <> ") (article 46)",
      ))
  })
  let name = kit_info.name
  let kit_lock = lock.read(dir)
  let #(notes, escapes) =
    check(
      name,
      dir,
      kit_info.dependencies,
      kit_info.yumemi_requirement,
      kit_lock,
      False,
    )
  let notes =
    list.flatten([
      dependency_notes(name, kit_lock),
      notes,
      [kit_line(name, dir, escapes)],
    ])
    |> list.unique
  let path = generated_path(name, dir)
  case generated_text(name, escapes) {
    Some(text) -> {
      let _ = simplifile.create_directory_all(dir <> "/src/" <> name <> "/gen")
      case simplifile.write(path, text) {
        Ok(_) ->
          Ok(KitRun(name: name, written: [path], removed: False, notes: notes))
        Error(error) ->
          Error(Note(
            class: stop.NotImplemented,
            text: "cannot write " <> path <> ": " <> string.inspect(error),
          ))
      }
    }
    None ->
      case simplifile.is_file(path) |> result.unwrap(False) {
        True -> {
          let _ = simplifile.delete(path)
          Ok(KitRun(name: name, written: [], removed: True, notes: notes))
        }
        False ->
          Ok(KitRun(name: name, written: [], removed: False, notes: notes))
      }
  }
}

/// kit の逃げ道の行(exit 0 の警告)。
fn kit_line(name: String, dir: String, escapes: List(String)) -> Note {
  let #(lib_files, lib_lines) = front_emit.escape_lib_lines(dir)
  Note(
    class: stop.Warning,
    text: name
      <> ": escape hatches — "
      <> int.to_string(list.length(escapes))
      <> " escape kinds, helper JS in "
      <> int.to_string(lib_files)
      <> " files with "
      <> int.to_string(lib_lines)
      <> " lines; bring what could be a word to yumemi",
  )
}
