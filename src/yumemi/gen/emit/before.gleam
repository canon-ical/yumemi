//// 入口の前段(B7、`server.before`)の生成(0.16.0、yumemi-016-b7)。字だけを返し、置き場は `back`(Workers の殻 `shell.mjs`・
//// Lambda の殻 `shell.lambda.mjs`)が持つ。runtime の中身は framework の `server/before.mjs` の `front`。設計の正典は tech
//// `_drafts/yumemi-lambda/design.v0.md` の「B7 入口の前段と shell の外の export」「契約の働き 1」。
////
//// 殻は宣言の順に ★ の関数を import し(`hooks` の名の camelCase を `before<n>` の別名で)、`front([[名, 関数], ..])` を
//// `handlers`・`lambdaApp` の `before` の口に渡す。どちらの殻も health・system の次、dispatch の前に呼ぶ(同じ `front`)。
//// `before` を宣言しない app の殻は 1 字も変わらず、★ の file も読まない。
////
//// 第 74 条 入口の前段(exit 4):`before` の `hook` が `hooks` に無い、同じ `hook` を 2 度並べた。
//// 第 75 条 入口の前段の ★:`hooks` の `module` の file `src/<module>.mjs` が無い(exit 3)、その file が関数の名(`hook` の
//// camelCase、cron の ★ と同じ写し)を export しない(exit 4)。辿れない `export * from '<package>'` を持つ file は名が
//// 見つからなくても止めない(読めない所を止めると、在る関数まで止める)。

import gleam/int
import gleam/list
import gleam/result
import gleam/string
import yumemi/gen/gear
import yumemi/gen/model.{type App}
import yumemi/gen/naming
import yumemi/gen/stop.{type Note, Note}

const framework = "../../yumemi/yumemi/server/"

/// (file が在るか, export する名, 辿れない `export *` が在るか)
@external(javascript, "./before_ffi.mjs", "module_exports")
fn module_exports(
  app_dir: String,
  module: String,
) -> #(Bool, List(String), Bool)

/// 前段を宣言したか
pub fn declared(app: App) -> Bool {
  app.server.before != []
}

/// ★ の JS の関数の名(`hooks` の名の camelCase。cron の ★ と同じ写し)
pub fn function_name(hook: String) -> String {
  case string.split(hook, "_") {
    [] -> hook
    [first, ..rest] -> first <> string.concat(list.map(rest, naming.pascal))
  }
}

fn module_of(app: App, hook: String) -> Result(String, Nil) {
  list.find(app.server.hooks, fn(found) { found.name == hook })
  |> result.map(fn(found) { found.module })
}

/// 殻の import と `handlers` / `lambdaApp` に足す口(`,before:front([..])`)。宣言しない app は空
pub fn shell_text(app: App) -> #(String, String) {
  case declared(app) {
    False -> #("", "")
    True -> {
      let rows =
        list.index_map(app.server.before, fn(hook, index) { #(hook, index) })
      #(
        "import { front } from '"
          <> framework
          <> "before.mjs';\n"
          <> string.concat(
          list.map(rows, fn(row) {
            let #(hook, index) = row
            "import { "
            <> function_name(hook)
            <> " as before"
            <> int.to_string(index)
            <> " } from '../"
            <> gear.import_path(result.unwrap(module_of(app, hook), ""))
            <> ".mjs';\n"
          }),
        ),
        ",before:front(["
          <> string.join(
          list.map(rows, fn(row) {
            let #(hook, index) = row
            "['" <> hook <> "',before" <> int.to_string(index) <> "]"
          }),
          ",",
        )
          <> "])",
      )
    }
  }
}

// ── 第 74・75 条 ─────────────────────────────────────────────────────────────

/// 第 74・75 条。`app_dir` は app の dir(★ の file を読む ── 宣言しない app は読まない)
pub fn notes(app: App, app_dir: String) -> List(Note) {
  let hooks = app.server.before
  let doubled =
    list.filter(list.unique(hooks), fn(hook) {
      list.length(list.filter(hooks, fn(other) { other == hook })) > 1
    })
    |> list.map(fn(hook) {
      Note(
        class: stop.Conflict,
        text: "server.gleam: before lists \""
          <> hook
          <> "\" twice (article 74) — a step is called once",
      )
    })
  let stars =
    list.unique(hooks)
    |> list.flat_map(fn(hook) {
      case module_of(app, hook) {
        Error(_) -> [
          Note(
            class: stop.Conflict,
            text: "server.gleam: before \""
              <> hook
              <> "\" is not in hooks (article 74) — declare the ★ function in hooks with Hook(name:, module:)",
          ),
        ]
        Ok(module) -> star_notes(app_dir, hook, module)
      }
    })
  list.append(doubled, stars)
}

fn star_notes(app_dir: String, hook: String, module: String) -> List(Note) {
  // `"<gear>:<道>"` は gear の `src/<道>.mjs` を読む(G3)。lock の gear でなければ gear の第 53 条が止めるので、ここは見ない
  case gear.reference(module) {
    Error(_) ->
      exported_notes(app_dir, hook, module, "src/" <> module <> ".mjs")
    Ok(#(name, path)) ->
      case gear.gear_dir(app_dir, name) {
        Ok(dir) ->
          exported_notes(dir, hook, path, name <> "/src/" <> path <> ".mjs")
        Error(_) -> []
      }
  }
}

fn exported_notes(
  app_dir: String,
  hook: String,
  module: String,
  file: String,
) -> List(Note) {
  let name = function_name(hook)
  case module_exports(app_dir, module) {
    #(False, _, _) -> [
      Note(
        class: stop.Missing,
        text: "server.gleam: before \""
          <> hook
          <> "\": the module file "
          <> file
          <> " does not exist (article 75)",
      ),
    ]
    #(True, names, open) ->
      case list.contains(names, name), open {
        True, _ | False, True -> []
        False, False -> [
          Note(
            class: stop.Conflict,
            text: "server.gleam: before \""
              <> hook
              <> "\": "
              <> file
              <> " does not export the function "
              <> name
              <> " (article 75)"
              <> case names {
              [] -> ""
              _ -> " — it exports " <> string.join(names, ", ")
            },
          ),
        ]
      }
  }
}
