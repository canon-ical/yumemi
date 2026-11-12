//// 手書きの SQL の verb の口(B2a、0.16.0、`server.verbs`)── `src/gen/verbs/<service>.gleam`。
//// `ManualVerb` 1 行につき型付きの口 `<name>` を 1 本書き、runtime の verb の表(`gen/runtime.mjs` の `verbs`)に
//// 行 `'<service>/<name>'` を足す。SQL は ★ の `db/queries/<service>/<query>.sql`(`$n` は `args` の並びの順)。
//// 値は生成の verb と同じ `stageVerb` が積むので、同じ transaction に Logic の呼びの順で入る。
////
//// 型の字は「写しの表」(`slot_of`)で Gleam の型と DB の値型に引く。`yumemi.At` は要求の `at`、`yumemi.NewKey` は
//// `new_<entity>()` と同じ通し番号の列(`x.nextId`)の新しい id で、どちらも口の引数に出さない。
////
//// 第 63 条 手書きの verb の口(exit 4、SQL の file が無いのは exit 3):`service` が宣言に無い、同じ Service に
//// 同じ `name` が 2 つ、`args` の型の字が写しの表に無い、名が Gleam の名でない・口の中の名と重なる。
//// `lock`・`checks` は B2b(`reader/server.pending_notes`)。宣言の無い app は 1 行も出さず、生成物も変えない。

import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/emit/hash
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/model.{type App}
import yumemi/gen/stop.{type Note, Note}

/// 引数 1 つの写し。`Arg` は口の引数(Gleam の型・import・encode の値型の名)、`At`・`NewKey` は runtime が入れる
pub type Slot {
  Arg(
    name: String,
    gleam: String,
    imports: List(#(String, String)),
    scalar: Option(String),
  )
  At
  NewKey
}

/// 写しの表に載る yumemi の型(型の字, Gleam の型, module)
const framework_types = [
  #("yumemi.Datetime", "Datetime", "yumemi/time"),
  #("yumemi.Date", "Date", "yumemi/time"),
  #("yumemi.PartyId", "PartyId", "yumemi/party"),
]

/// 口の中で使う名と Gleam の予約語(口の名・引数の名に使うと口が壊れる)
const reserved = [
  "ctx", "stage", "verb", "as", "assert", "auto", "case", "const", "delegate",
  "derive", "echo", "else", "fn", "if", "implement", "import", "let", "macro",
  "opaque", "panic", "pub", "test", "todo", "type", "use",
]

/// 写しの表。型の字 -> 引数の写し。表に無ければ Error
pub fn slot_of(app: App, name: String, type_: String) -> Result(Slot, Nil) {
  case type_ {
    "yumemi.At" -> Ok(At)
    "yumemi.NewKey" -> Ok(NewKey)
    _ ->
      case
        string.starts_with(type_, "Option(") && string.ends_with(type_, ")")
      {
        True -> {
          let inner = string.drop_end(string.drop_start(type_, 7), 1)
          case base(app, inner) {
            Ok(#(gleam, imports, scalar)) ->
              Ok(Arg(
                name: name,
                gleam: "Option(" <> gleam <> ")",
                imports: [#("gleam/option", "Option"), ..imports],
                scalar: scalar,
              ))
            Error(_) -> Error(Nil)
          }
        }
        False ->
          case base(app, type_) {
            Ok(#(gleam, imports, scalar)) ->
              Ok(Arg(name: name, gleam: gleam, imports: imports, scalar: scalar))
            Error(_) -> Error(Nil)
          }
      }
  }
}

fn base(
  app: App,
  type_: String,
) -> Result(#(String, List(#(String, String)), Option(String)), Nil) {
  case type_ {
    "String" | "Int" | "Float" | "Bool" -> Ok(#(type_, [], None))
    _ ->
      case list.find(framework_types, fn(row) { row.0 == type_ }) {
        Ok(#(_, gleam, module)) -> Ok(#(gleam, [#(module, gleam)], None))
        Error(_) ->
          case model.value_type_by_name(app.value_types, type_) {
            Some(value) ->
              Ok(#(
                value.type_name,
                [#("gen/types/" <> value.name, value.type_name)],
                Some(value.name),
              ))
            None -> Error(Nil)
          }
      }
  }
}

/// 写しの表の型の字(第 63 条の文言に並べる)
fn table_text(app: App) -> String {
  list.flatten([
    ["String", "Int", "Float", "Bool"],
    list.map(framework_types, fn(row) { row.0 }),
    list.map(app.value_types, fn(value) { value.type_name }),
  ])
  |> string.join("・")
  <> "(Option(…) で包んでよい)・yumemi.At・yumemi.NewKey"
}

fn slots(app: App, verb: model.ManualVerb) -> List(Slot) {
  list.filter_map(verb.args, fn(arg) { slot_of(app, arg.0, arg.1) })
}

fn visible(slots: List(Slot)) -> List(Slot) {
  list.filter(slots, fn(slot) {
    case slot {
      Arg(..) -> True
      _ -> False
    }
  })
}

// ── 生成物 ──────────────────────────────────────────────────────────────────

pub fn emit(app: App, hashes: hash.Hashes) -> List(File) {
  app.server.verbs
  |> list.map(fn(verb) { verb.service })
  |> list.unique
  |> list.sort(string.compare)
  |> list.map(fn(service) {
    let verbs =
      list.filter(app.server.verbs, fn(verb) { verb.service == service })
    one(app, service, verbs, hash.service(hashes, service))
  })
}

fn one(
  app: App,
  service: String,
  verbs: List(model.ManualVerb),
  input_hash: String,
) -> File {
  let imports =
    verbs
    |> list.flat_map(fn(verb) {
      list.flat_map(visible(slots(app, verb)), fn(slot) {
        case slot {
          Arg(imports: imports, ..) -> imports
          _ -> []
        }
      })
    })
    |> list.append([
      #("yumemi/io", "Context"),
      #("yumemi/io", "Promise"),
      #("yumemi/verb", "Verb"),
    ])
    |> list.unique
  let modules =
    imports
    |> list.map(fn(pair) { pair.0 })
    |> list.unique
    |> list.sort(string.compare)
  let import_lines =
    list.map(modules, fn(module) {
      let names =
        imports
        |> list.filter(fn(pair) { pair.0 == module })
        |> list.map(fn(pair) { "type " <> pair.1 })
        |> list.sort(string.compare)
      "import " <> module <> ".{" <> string.join(names, ", ") <> "}\n"
    })
  let functions =
    list.map(verbs, fn(verb) {
      let args = visible(slots(app, verb))
      let names =
        list.filter_map(args, fn(slot) {
          case slot {
            Arg(name: name, ..) -> Ok(name)
            _ -> Error(Nil)
          }
        })
      let input = case names {
        [] -> "Nil"
        [single] -> single
        many -> "#(" <> string.join(many, ", ") <> ")"
      }
      "\n/// db/queries/"
      <> service
      <> "/"
      <> verb.query
      <> ".sql\npub fn "
      <> verb.name
      <> "("
      <> string.join(
        list.filter_map(args, fn(slot) {
          case slot {
            Arg(name: name, gleam: gleam, ..) -> Ok(name <> ": " <> gleam)
            _ -> Error(Nil)
          }
        }),
        ", ",
      )
      <> ") -> Verb(Nil) {\n  verb.staged(fn(ctx) { stage(ctx, \""
      <> key(verb)
      <> "\", "
      <> input
      <> ") })\n}\n"
    })
  File(
    path: "src/gen/verbs/" <> service <> ".gleam",
    text: "//// GENERATED from server.verbs("
      <> service
      <> ") [sha256:"
      <> input_hash
      <> "] — 手で編集しない\n\n"
      <> string.concat(import_lines)
      <> "\n@external(javascript, \"../operations_ffi.mjs\", \"stage\")\n"
      <> "fn stage(ctx: Context, name: String, input: a) -> Promise(b)\n"
      <> string.concat(functions),
  )
}

/// runtime の verb の表の名。Service ごとに名前空間を分け、生成の verb の名とも重ならない
fn key(verb: model.ManualVerb) -> String {
  verb.service <> "/" <> verb.name
}

/// runtime の verb の表の行(`emit/runtime` の `verbs` に足す)。穴の並びは `args` の順、
/// 口の引数は `['a', 何番目, 値型]`、`At` は `['at']`、`NewKey` は `['id']`(`x.nextId`)
pub fn runtime_table(app: App) -> List(#(String, String)) {
  list.map(app.server.verbs, fn(verb) {
    let slots = slots(app, verb)
    let #(params, _) =
      list.fold(slots, #([], 0), fn(carry, slot) {
        let #(params, index) = carry
        case slot {
          Arg(scalar: scalar, ..) -> #(
            [
              "['a',"
                <> int.to_string(index)
                <> ","
                <> case scalar {
                Some(name) -> "'" <> name <> "'"
                None -> "null"
              }
                <> "]",
              ..params
            ],
            index + 1,
          )
          At -> #(["['at']", ..params], index)
          NewKey -> #(["['id']", ..params], index)
        }
      })
    let tuple = list.length(visible(slots)) > 1
    #(
      "'" <> key(verb) <> "'",
      "{key:'"
        <> verb.service
        <> "/"
        <> verb.query
        <> "',tuple:"
        <> case tuple {
        True -> "true"
        False -> "false"
      }
        <> ",params:["
        <> string.join(list.reverse(params), ",")
        <> "]}",
    )
  })
}

// ── 第 63 条 ────────────────────────────────────────────────────────────────

/// 第 63 条。`app_queries` は app の `db/queries/**`(道は `.sql` 無し)
pub fn notes(app: App, app_queries: List(#(String, String))) -> List(Note) {
  let services = list.map(app.services, fn(service) { service.module })
  list.flat_map(app.server.verbs, fn(verb) {
    let label =
      "verbs の ManualVerb(service: \""
      <> verb.service
      <> "\", name: \""
      <> verb.name
      <> "\")"
    let known = list.contains(services, verb.service)
    let twice =
      list.count(app.server.verbs, fn(other) {
        other.service == verb.service && other.name == verb.name
      })
      > 1
    let names = list.map(verb.args, fn(arg) { arg.0 })
    list.flatten([
      case known {
        True -> []
        False -> [
          conflict(
            label
            <> " の Service が宣言に無い ── service は src/service/ の module の名で書く",
          ),
        ]
      },
      case twice {
        True -> [
          conflict(label <> " が同じ Service に 2 つある ── 口の名は Service の中で 1 つ"),
        ]
        False -> []
      },
      case usable(verb.name) {
        True -> []
        False -> [
          conflict(
            label
            <> " の name が口の名に使えない ── 小文字・数字・_ の Gleam の名で、Gleam の予約語と ctx・stage・verb でないもの",
          ),
        ]
      },
      case
        known
        && !list.any(app_queries, fn(pair) {
          pair.0 == verb.service <> "/" <> verb.query
        })
      {
        True -> [
          Note(
            class: stop.Missing,
            text: clause()
              <> label
              <> " の SQL が無い: db/queries/"
              <> verb.service
              <> "/"
              <> verb.query
              <> ".sql ── $1 から args の並びの順に穴を書いて置く",
          ),
        ]
        False -> []
      },
      list.filter_map(verb.args, fn(arg) {
        case slot_of(app, arg.0, arg.1) {
          Ok(_) -> Error(Nil)
          Error(_) ->
            Ok(conflict(
              label
              <> " の args の "
              <> arg.0
              <> " の型 \""
              <> arg.1
              <> "\" が写しの表に無い ── 書ける型: "
              <> table_text(app),
            ))
        }
      }),
      list.filter_map(verb.args, fn(arg) {
        case
          usable(arg.0) && list.count(names, fn(name) { name == arg.0 }) == 1
        {
          True -> Error(Nil)
          False ->
            Ok(conflict(
              label
              <> " の args の名 "
              <> arg.0
              <> " が使えない ── 小文字・数字・_ の Gleam の名で、1 つの口に 1 回、Gleam の予約語と ctx・stage・verb でないもの",
            ))
        }
      })
        |> list.unique,
    ])
  })
}

fn usable(text: String) -> Bool {
  gleam_name(text) && !list.contains(reserved, text)
}

fn gleam_name(text: String) -> Bool {
  case string.to_graphemes(text) {
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz", first)
      && list.all(rest, fn(char) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", char)
      })
    [] -> False
  }
}

fn conflict(text: String) -> Note {
  Note(class: stop.Conflict, text: clause() <> text)
}

fn clause() -> String {
  "server.gleam: [第 63 条 手書きの verb の口] "
}
