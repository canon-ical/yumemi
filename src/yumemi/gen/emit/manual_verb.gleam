//// 手書きの SQL の verb の口(B2a、0.16.0、`server.verbs`)── `src/gen/verbs/<service>.gleam`。
//// `ManualVerb` 1 行につき型付きの口 `<name>` を 1 本書き、runtime の verb の表(`gen/runtime.mjs` の `verbs`)に
//// 行 `'<service>/<name>'` を足す。SQL は ★ の `db/queries/<service>/<query>.sql`(`$n` は `args` の並びの順)。
//// 値は生成の verb と同じ `stageVerb` が積むので、同じ transaction に Logic の呼びの順で入る。
////
//// 型の字は「写しの表」(`slot_of`)で Gleam の型と DB の値型に引く。`yumemi.At` は要求の `at`、`yumemi.NewKey` は
//// `new_<entity>()` と同じ通し番号の列(`x.nextId`)の新しい id で、どちらも口の引数に出さない。
////
//// B2b:`Key(<Entity>)`(生成の key の在る Entity の `er.Key`、DB へは key の字)と `List(<表の型>)`(jsonb の穴 `['ja']`、
//// 中の値型は要素ごとに hook `encode_<名>` を通す)を表に足す。`lock: True` の口は runtime が transaction の先頭(先に
//// 積んだ lock の後、他の文の前)に置く。`checks` の名は同じ Service の ★ query `db/queries/<service>/<名>.sql` で、
//// 口の文の直後に確かめの文として積む。確かめが 0 行か、どこかの行の 1 列目が偽・NULL なら、`framework.require_rows` が
//// `<名>` を RAISE(P0001)して transaction ごと取り消し、要求は業務の失敗 `<名>` になる(status は B13 の
//// `failures` の表 → ★ `failure_status` → 422、0.16.0 B8)。確かめの穴は口と同じ値の先頭からその SQL が使う `$n` の数だけ。
////
//// 第 63 条 手書きの verb の口(exit 4、SQL の file が無いのは exit 3):`service` が宣言に無い、同じ Service に
//// 同じ `name` が 2 つ、`args` の型の字が写しの表に無い、名が Gleam の名でない・口の中の名と重なる。B2b で
//// 足したもの:1 つの Service に `lock: True` が 2 つ、`checks` の名が符号にならない・SQL が無い(exit 3)・口の穴より
//// 多い `$n`、`query`・`checks` が生成の SQL(`-- GENERATED`)や root の 1 文(`root.sql`)を指す、生成の口の module で
//// unqualified な型の名・module の名が重なる。C10 で足したもの:`checks` の名が `conflict`(verb の CAS の負けの符号と同じ字で、
//// 確かめの落ちが consumer で業務の失敗に数えられず retry され続ける)。宣言の無い app は 1 行も出さず、生成物も変えない。

import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/hash
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/model.{type App}
import yumemi/gen/stop.{type Note, Note}

/// 引数 1 つの写し。`Arg` は口の引数(Gleam の型・import・encode の値型の名・jsonb の穴か)、`At`・`NewKey` は
/// runtime が入れる
pub type Slot {
  Arg(
    name: String,
    gleam: String,
    imports: List(#(String, String)),
    scalar: Option(String),
    json: Bool,
  )
  At
  NewKey
}

/// verb の CAS の負けの符号(`framework.require_rows(…,'conflict')` の P0001)。`checks` の名に使えない(yumemi-016-c10)
const conflict_code = "conflict"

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

/// 写しの表。型の字 -> 引数の写し。表に無ければ Error。`Key(<Entity>)` は Entity の型名なら通す(生成の key の在る
/// Entity かは第 63 条が `keyed` で見る)
pub fn slot_of(app: App, name: String, type_: String) -> Result(Slot, Nil) {
  case type_ {
    "yumemi.At" -> Ok(At)
    "yumemi.NewKey" -> Ok(NewKey)
    _ ->
      case wrapped(type_, "Option(") {
        Ok(inner) ->
          case plain(app, inner) {
            Ok(#(gleam, imports, scalar, json)) ->
              Ok(Arg(
                name: name,
                gleam: "Option(" <> gleam <> ")",
                imports: [#("gleam/option", "Option"), ..imports],
                scalar: scalar,
                json: json,
              ))
            Error(_) -> Error(Nil)
          }
        Error(_) ->
          case plain(app, type_) {
            Ok(#(gleam, imports, scalar, json)) ->
              Ok(Arg(
                name: name,
                gleam: gleam,
                imports: imports,
                scalar: scalar,
                json: json,
              ))
            Error(_) -> Error(Nil)
          }
      }
  }
}

/// `<head>…)` の中身
fn wrapped(type_: String, head: String) -> Result(String, Nil) {
  case string.starts_with(type_, head) && string.ends_with(type_, ")") {
    True ->
      Ok(string.drop_end(string.drop_start(type_, string.length(head)), 1))
    False -> Error(Nil)
  }
}

/// `List(…)` は jsonb の穴(中身は 1 つの型、Option と List の入れ子は無し)。中の値型の名も持ち、runtime は要素ごとに
/// hook `encode_<名>` を通す(単独の値型と同じ値が DB へ渡る、B2b のゲート 2 の P1-5)
fn plain(
  app: App,
  type_: String,
) -> Result(#(String, List(#(String, String)), Option(String), Bool), Nil) {
  case wrapped(type_, "List(") {
    Ok(inner) ->
      case one_type(app, inner) {
        Ok(#(gleam, imports, scalar)) ->
          Ok(#("List(" <> gleam <> ")", imports, scalar, True))
        Error(_) -> Error(Nil)
      }
    Error(_) ->
      case one_type(app, type_) {
        Ok(#(gleam, imports, scalar)) -> Ok(#(gleam, imports, scalar, False))
        Error(_) -> Error(Nil)
      }
  }
}

/// `Key(<Entity>)` は `yumemi/er.Key` と `entity/<module>` の型。DB へは key の字(`er.key` に入れた字)を渡す
fn one_type(
  app: App,
  type_: String,
) -> Result(#(String, List(#(String, String)), Option(String)), Nil) {
  case wrapped(type_, "Key(") {
    Ok(inner) ->
      case list.find(app.entities, fn(entity) { entity.type_name == inner }) {
        Ok(entity) ->
          Ok(#(
            type_,
            [#("yumemi/er", "Key"), #("entity/" <> entity.module, inner)],
            None,
          ))
        Error(_) -> Error(Nil)
      }
    Error(_) -> base(app, type_)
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

/// 写しの表の型の字(第 63 条の文言に並べる)。`keyed` は生成の key の在る Entity の型名
fn table_text(app: App, keyed: List(String)) -> String {
  type_names(app, keyed) <> "; also yumemi.At and yumemi.NewKey"
}

/// 写しの表の型の字と包み(B1a の `Read` の args も同じ表を引く)
pub fn type_names(app: App, keyed: List(String)) -> String {
  list.flatten([
    ["String", "Int", "Float", "Bool"],
    list.map(framework_types, fn(row) { row.0 }),
    list.map(app.value_types, fn(value) { value.type_name }),
    list.map(keyed, fn(name) { "Key(" <> name <> ")" }),
  ])
  |> string.join(", ")
  <> "; each may be wrapped in Option(…), List(…) or Option(List(…))"
}

/// 型の字に出る `Key(<Entity>)` の Entity がどれも生成の key の在る Entity か(B1a の `Read` の args も引く)
pub fn keys_declared(type_: String, keyed: List(String)) -> Bool {
  keys_known(type_, keyed)
}

/// 型の字に出る `Key(<Entity>)` の Entity がどれも生成の key の在る Entity か
fn keys_known(type_: String, keyed: List(String)) -> Bool {
  case string.split(type_, "Key(") {
    [_, ..rest] ->
      list.all(rest, fn(part) {
        case string.split_once(part, ")") {
          Ok(#(name, _)) -> list.contains(keyed, name)
          Error(_) -> False
        }
      })
    [] -> True
  }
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

/// 生成の口の module の import(module, unqualified な型の名)
fn service_imports(
  app: App,
  verbs: List(model.ManualVerb),
) -> List(#(String, String)) {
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
}

/// 口の module の入力の hash:Service(と types・entities)の hash に、その Service の `server.verbs` の行を足す
/// (B2a のゲート 2 の P1-4。宣言を替えれば hash が変わる)
fn verbs_hash(service_hash: String, verbs: List(model.ManualVerb)) -> String {
  digest.short(
    service_hash
    <> "\n"
    <> string.join(
      list.map(verbs, fn(verb) {
        string.join(
          [
            verb.service,
            verb.name,
            verb.query,
            string.join(
              list.map(verb.args, fn(arg) { arg.0 <> ":" <> arg.1 }),
              ",",
            ),
            case verb.lock {
              True -> "lock"
              False -> ""
            },
            string.join(verb.checks, ","),
          ],
          "|",
        )
      }),
      "\n",
    ),
  )
}

fn one(
  app: App,
  service: String,
  verbs: List(model.ManualVerb),
  input_hash: String,
) -> File {
  let imports = service_imports(app, verbs)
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
    text: "//// GENERATED from service."
      <> service
      <> " + server.verbs("
      <> service
      <> ") [sha256:"
      <> verbs_hash(input_hash, verbs)
      <> "] — do not edit\n\n"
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
/// 口の引数は `['a', 何番目, 値型]`(`List(…)` は `['ja', 何番目]`、中が値型なら `['ja', 何番目, 値型]`)、`At` は `['at']`、`NewKey` は `['id']`(`x.nextId`)。
/// `lock: True` は `lock:true`、`checks` は `checks:[['<service>/<名>','<名>',穴の数]]`(宣言の無い口は B2a の行のまま)。
/// `queries` は app の `db/queries/**`(確かめの SQL の `$n` を数える)
pub fn runtime_table(
  app: App,
  queries: List(#(String, String)),
) -> List(#(String, String)) {
  list.map(app.server.verbs, fn(verb) {
    let slots = slots(app, verb)
    let #(params, _) =
      list.fold(slots, #([], 0), fn(carry, slot) {
        let #(params, index) = carry
        case slot {
          Arg(json: True, scalar: scalar, ..) -> #(
            [
              "['ja',"
                <> int.to_string(index)
                <> case scalar {
                Some(name) -> ",'" <> name <> "'"
                None -> ""
              }
                <> "]",
              ..params
            ],
            index + 1,
          )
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
    let lock = case verb.lock {
      True -> ",lock:true"
      False -> ""
    }
    let checks = case verb.checks {
      [] -> ""
      names ->
        ",checks:["
        <> string.join(
          list.map(names, fn(name) {
            let holes = case
              list.key_find(queries, verb.service <> "/" <> name)
            {
              Ok(text) -> int.min(placeholders(text), list.length(slots))
              Error(_) -> 0
            }
            "['"
            <> verb.service
            <> "/"
            <> name
            <> "','"
            <> name
            <> "',"
            <> int.to_string(holes)
            <> "]"
          }),
          ",",
        )
        <> "]"
    }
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
        <> "]"
        <> lock
        <> checks
        <> "}",
    )
  })
}

/// 注記と字を空白 1 つに替えた SQL(B1a の `Read` が SELECT の列の名を読む)
pub fn code(sql: String) -> String {
  code_only(string.to_graphemes(sql), []) |> string.concat
}

/// SQL の字に出る `$n` の最大(無ければ 0)。注記(`--` の行・`/* */`)と字(`'…'`・`$tag$…$tag$`)の中は数えない
/// ── ★ SQL は頭の注記に `$n` を書く慣例(B2b のゲート 2 の P1-2)。確かめの SQL の穴は先頭から詰めて書く
pub fn placeholders(sql: String) -> Int {
  code_only(string.to_graphemes(sql), [])
  |> string.concat
  |> string.split("$")
  |> list.drop(1)
  |> list.fold(0, fn(top, part) {
    let digits =
      part
      |> string.to_graphemes
      |> list.take_while(fn(char) { string.contains("0123456789", char) })
      |> string.concat
    case int.parse(digits) {
      Ok(n) -> int.max(top, n)
      Error(_) -> top
    }
  })
}

/// 注記と字を空白 1 つに替えた SQL。閉じない注記・字は終わりまで外す
fn code_only(chars: List(String), kept: List(String)) -> List(String) {
  case chars {
    [] -> list.reverse(kept)
    ["-", "-", ..rest] ->
      code_only(
        list.drop_while(rest, fn(char) { char != "\n" && char != "\r\n" }),
        [" ", ..kept],
      )
    ["/", "*", ..rest] -> code_only(block_comment(rest, 1), [" ", ..kept])
    ["'", ..rest] -> code_only(quoted(rest), [" ", ..kept])
    ["$", ..rest] ->
      case dollar_tag(rest, []) {
        Ok(#(tag, after)) ->
          case string.split_once(string.concat(after), "$" <> tag <> "$") {
            Ok(#(_, tail)) ->
              code_only(string.to_graphemes(tail), [" ", ..kept])
            Error(_) -> list.reverse([" ", ..kept])
          }
        Error(_) -> code_only(rest, ["$", ..kept])
      }
    [char, ..rest] -> code_only(rest, [char, ..kept])
  }
}

/// `/* */` の後ろ(PostgreSQL の注記は入れ子になる)
fn block_comment(chars: List(String), depth: Int) -> List(String) {
  case chars {
    [] -> []
    ["*", "/", ..rest] if depth == 1 -> rest
    ["*", "/", ..rest] -> block_comment(rest, depth - 1)
    ["/", "*", ..rest] -> block_comment(rest, depth + 1)
    [_, ..rest] -> block_comment(rest, depth)
  }
}

/// `'…'` の後ろ(`''` は字の中の `'`)
fn quoted(chars: List(String)) -> List(String) {
  case chars {
    [] -> []
    ["'", "'", ..rest] -> quoted(rest)
    ["'", ..rest] -> rest
    [_, ..rest] -> quoted(rest)
  }
}

/// `$` の後ろが `tag$`(tag は空か、数字で始まらない英字・数字・`_`)なら tag とその後ろ。`$1` は Error
fn dollar_tag(
  chars: List(String),
  tag: List(String),
) -> Result(#(String, List(String)), Nil) {
  case chars {
    ["$", ..rest] -> Ok(#(string.concat(list.reverse(tag)), rest))
    [char, ..rest] ->
      case
        string.contains(
          "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_",
          char,
        )
        || { tag != [] && string.contains("0123456789", char) }
      {
        True -> dollar_tag(rest, [char, ..tag])
        False -> Error(Nil)
      }
    [] -> Error(Nil)
  }
}

// ── 第 63 条 ────────────────────────────────────────────────────────────────

/// 第 63 条。`app_queries` は app の `db/queries/**`(道は `.sql` 無し)、`keyed` は生成の key の在る Entity の型名
/// (`emit/back.keyed_entities`、生成の key.gleam と同じ判定)
pub fn notes(
  app: App,
  app_queries: List(#(String, String)),
  keyed: List(String),
) -> List(Note) {
  let services = list.map(app.services, fn(service) { service.module })
  let per_verb =
    list.flat_map(app.server.verbs, fn(verb) {
      let label =
        "verbs ManualVerb(service: \""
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
              <> " names a Service that is not declared — write service as the name of a module in src/service/",
            ),
          ]
        },
        case twice {
          True -> [
            conflict(
              label
              <> " appears twice in the same Service — a verb name is unique within its Service",
            ),
          ]
          False -> []
        },
        case usable(verb.name) {
          True -> []
          False -> [
            conflict(
              label
              <> ": the name cannot be a verb name — use a Gleam name of lower-case letters, digits and _ that is not a Gleam keyword, ctx, stage or verb",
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
              text: located(
                label
                <> " has no SQL: db/queries/"
                <> verb.service
                <> "/"
                <> verb.query
                <> ".sql — write it with holes from $1 in the order of args",
              ),
            ),
          ]
          False -> []
        },
        list.filter_map(verb.args, fn(arg) {
          case slot_of(app, arg.0, arg.1), keys_known(arg.1, keyed) {
            Ok(_), True -> Error(Nil)
            _, _ ->
              Ok(conflict(
                label
                <> ": the type \""
                <> arg.1
                <> "\" of args "
                <> arg.0
                <> " is not in the type table — types you can write: "
                <> table_text(app, keyed),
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
                <> ": the args name "
                <> arg.0
                <> " cannot be used — use a Gleam name of lower-case letters, digits and _, once per verb, that is not a Gleam keyword, ctx, stage or verb",
              ))
          }
        })
          |> list.unique,
        // B2b:lock は 1 つの Service に 1 つ
        case
          verb.lock
          && list.count(app.server.verbs, fn(other) {
            other.service == verb.service && other.lock
          })
          > 1
        {
          True -> [
            conflict(
              label
              <> " has lock: True twice in the same Service — a Service has one statement at the head of its transaction",
            ),
          ]
          False -> []
        },
        case known {
          True ->
            foreign(label <> " query", verb.service, verb.query, app_queries)
          False -> []
        },
        list.flat_map(verb.checks, fn(name) {
          let place = "db/queries/" <> verb.service <> "/" <> name <> ".sql"
          case gleam_name(name) && name != conflict_code, known {
            False, _ if name == conflict_code -> [
              conflict(
                label
                <> ": the checks name \"conflict\" cannot be used (it is the code of a lost CAS of the verb, so a failed check is not counted as a business failure and is retried forever) — use another name",
              ),
            ]
            False, _ -> [
              conflict(
                label
                <> ": the checks name \""
                <> name
                <> "\" cannot be a failure code — use a name of lower-case letters, digits and _ (it becomes the business failure code when the check fails)",
              ),
            ]
            True, False -> []
            True, True ->
              case list.key_find(app_queries, verb.service <> "/" <> name) {
                Error(_) -> [
                  Note(
                    class: stop.Missing,
                    text: located(
                      label
                      <> " checks has no SQL: "
                      <> place
                      <> " — write a statement that uses the verb's $1… from the start and returns the rows to check",
                    ),
                  ),
                ]
                Ok(text) ->
                  list.append(
                    foreign(label <> " checks", verb.service, name, app_queries),
                    case placeholders(text) > list.length(verb.args) {
                      True -> [
                        conflict(
                          label
                          <> ": checks "
                          <> place
                          <> " uses $"
                          <> int.to_string(placeholders(text))
                          <> " — the holes of a check start from the head of the verb's args ("
                          <> int.to_string(list.length(verb.args))
                          <> " of them)",
                        ),
                      ]
                      False -> []
                    },
                  )
              }
          }
        }),
      ])
    })
  list.append(per_verb, clashes(app, services))
}

/// `query`・`checks` が ★ の SQL でない:生成の SQL(1 行目が `-- GENERATED`)か root の 1 文(`root.sql`)を指す
fn foreign(
  what: String,
  service: String,
  query: String,
  app_queries: List(#(String, String)),
) -> List(Note) {
  let generated = case list.key_find(app_queries, service <> "/" <> query) {
    Ok(text) -> string.starts_with(string.trim_start(text), "-- GENERATED")
    Error(_) -> False
  }
  case query == "root", generated {
    True, _ -> [
      conflict(
        what
        <> " \""
        <> query
        <> "\" points at the root statement (db/queries/"
        <> service
        <> "/root.sql) — write the hand-written verb's statement in another file",
      ),
    ]
    False, True -> [
      conflict(
        what
        <> " \""
        <> query
        <> "\" points at generated SQL (the first line of db/queries/"
        <> service
        <> "/"
        <> query
        <> ".sql is -- GENERATED) — the generator rewrites generated SQL; write it in a ★ file",
      ),
    ]
    False, False -> []
  }
}

/// 生成の口の module(`src/gen/verbs/<service>.gleam`)で unqualified な型の名か module の名が重なる形(build で落ちる)
fn clashes(app: App, services: List(String)) -> List(Note) {
  app.server.verbs
  |> list.map(fn(verb) { verb.service })
  |> list.unique
  |> list.filter(fn(service) { list.contains(services, service) })
  |> list.sort(string.compare)
  |> list.flat_map(fn(service) {
    let imports =
      service_imports(
        app,
        list.filter(app.server.verbs, fn(verb) { verb.service == service }),
      )
    let modules =
      imports
      |> list.map(fn(pair) { pair.0 })
      |> list.unique
    let overlap = fn(pairs: List(#(String, String)), word: String) {
      pairs
      |> list.map(fn(pair) { pair.0 })
      |> list.unique
      |> list.sort(string.compare)
      |> list.filter_map(fn(name) {
        let owners =
          pairs
          |> list.filter(fn(pair) { pair.0 == name })
          |> list.map(fn(pair) { pair.1 })
          |> list.unique
          |> list.sort(string.compare)
        case owners {
          [_, _, ..] ->
            Ok(conflict(
              "verbs Service \""
              <> service
              <> "\": the generated module src/gen/verbs/"
              <> service
              <> ".gleam has overlapping "
              <> word
              <> " "
              <> name
              <> " ("
              <> string.join(owners, ", ")
              <> ") — rename the value type or Entity, or move the overlapping types to another Service's verbs",
            ))
          _ -> Error(Nil)
        }
      })
    }
    list.append(
      overlap(list.map(imports, fn(pair) { #(pair.1, pair.0) }), "type name"),
      overlap(
        list.map(modules, fn(module) { #(last(module), module) }),
        "module name",
      ),
    )
  })
}

fn last(path: String) -> String {
  case list.last(string.split(path, "/")) {
    Ok(name) -> name
    Error(_) -> path
  }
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
  Note(class: stop.Conflict, text: located(text))
}

/// 止めの字:条を「なぜ」の後ろ、直し方(` — ` の後)の前に置く
fn located(text: String) -> String {
  "server.gleam: "
  <> case string.split_once(text, " — ") {
    Ok(#(why, fix)) -> why <> " (article 63) — " <> fix
    Error(_) -> text <> " (article 63)"
  }
}
