//// 行の写しを生成器が書く読み(B1a、0.16.0、`server.reads` の `Read`)。`returns` が Entity(`List(e.E)`・`Option(e.E)`・
//// `e.E`)の読みは、codec の Entity の decoder(`storage` の写像を通した列)で行を写す ── runtime の読みの表に
//// `'<service>/<query>':{key,args,allow:[],out,columns}` の行を足し、口は `gen/reads/<service>.gleam` に `ManualRead` と
//// 同じ形で並べる。SQL は ★ の `db/queries/<service>/<query>.sql`(`$n` は `args` の並びの順)。
////
//// `args` の型の字は手書きの verb の口と同じ写しの表(`manual_verb.slot_of`)で引く。`List(…)` は jsonb の穴で、中の値型は
//// 要素ごとに hook `encode_<名>` を通す。`yumemi.At`・`yumemi.NewKey` は読みには書けない。
//// `e.E` は 1 行を要り、0 行なら 404 `not_found`。`Option(e.E)` は先頭の 1 行。runtime は先頭の行に decoder の読む列が
//// 揃うかを見て、欠ければ列を名指して落ちる(`SELECT *` の読みもここで止まる)。
//// Entity でない `returns`(アプリの record)は便 B1b の待ちの行(exit 1)。
////
//// 第 68 条 型から写す読み(exit 4、SQL の file が無いのは exit 3):`service` が宣言に無い、Service の query と同じ名・
//// 同じ Service に同じ `query` が 2 つ(`ManualRead` と合わせて)、`query`・`args` の名が口に使えない、`args` の型の字が
//// 写しの表に無い、`returns` の module が `imports` に無い、Entity の decoder が無い・Durable Object に置く Entity、
//// SQL が生成の SQL か root の 1 文を指す、`args` より多い `$n`、SELECT の列が Entity の欄の列と食い違う(欠けた欄・
//// 余った列)、列の名が字から分からない式(`AS` が無い)。`SELECT *`・`t.*` は生成では見ず、runtime が列を見る。
//// 宣言の無い app は 1 行も出さず、生成物も変えない。

import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/emit/codec
import yumemi/gen/emit/manual_verb
import yumemi/gen/model.{type App, type Entity}
import yumemi/gen/reader/server as server_reader
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/storage

/// `returns` の形。`List(e.E)`・`Option(e.E)`・`e.E`
pub type Shape {
  Many
  Maybe
  One
}

/// `returns` の読み。Entity でなければ `Record`(B1b)、Entity の module が `imports` に無ければ `Unimported`
pub type Returns {
  Rows(entity: Entity, shape: Shape)
  Unimported(entity: Entity, written: String)
  Record
}

pub fn returns_of(app: App, read: model.Read) -> Returns {
  let text = string.trim(read.returns)
  let #(inner, shape) = case wrapped(text, "List(") {
    Ok(inner) -> #(inner, Many)
    Error(_) ->
      case wrapped(text, "Option(") {
        Ok(inner) -> #(inner, Maybe)
        Error(_) -> #(text, One)
      }
  }
  let inner = string.trim(inner)
  let #(alias, name) = case string.split_once(inner, ".") {
    Ok(#(alias, name)) -> #(Some(alias), name)
    Error(_) -> #(None, inner)
  }
  case list.find(app.entities, fn(entity) { entity.type_name == name }) {
    Error(_) -> Record
    Ok(entity) ->
      case imported(read.imports, entity, alias, name) {
        True -> Rows(entity: entity, shape: shape)
        False -> Unimported(entity: entity, written: inner)
      }
  }
}

fn wrapped(text: String, head: String) -> Result(String, Nil) {
  case string.starts_with(text, head) && string.ends_with(text, ")") {
    True -> Ok(string.drop_end(string.drop_start(text, string.length(head)), 1))
    False -> Error(Nil)
  }
}

/// `imports` の行が Entity の module を `alias` で入れるか(`entity/note`・`entity/note as n`)、型の名を unqualified で
/// 入れるか(`entity/note.{type Note}`)
fn imported(
  imports: List(String),
  entity: Entity,
  alias: Option(String),
  name: String,
) -> Bool {
  let path = "entity/" <> entity.module
  list.any(imports, fn(line) {
    let line = string.trim(line)
    let #(module, rest) = case string.split_once(line, ".{") {
      Ok(#(module, rest)) -> #(module, Some(rest))
      Error(_) -> #(line, None)
    }
    let #(module, renamed) = case string.split_once(module, " as ") {
      Ok(#(module, renamed)) -> #(
        string.trim(module),
        Some(string.trim(renamed)),
      )
      Error(_) -> #(string.trim(module), None)
    }
    case module == path, alias {
      False, _ -> False
      True, Some(alias) -> option.unwrap(renamed, entity.module) == alias
      True, None ->
        case rest {
          Some(names) -> string.contains(names, "type " <> name)
          None -> False
        }
    }
  })
}

/// Service の `Read` のうち `returns` が Entity のもの(口と runtime の行を書く)
pub fn entity_reads(
  app: App,
  service: String,
) -> List(#(model.Read, Entity, Shape)) {
  app.server.generated_reads
  |> list.filter(fn(read) { read.service == service })
  |> list.filter_map(fn(read) {
    case returns_of(app, read) {
      Rows(entity, shape) -> Ok(#(read, entity, shape))
      _ -> Error(Nil)
    }
  })
}

/// 口の module の入力の hash に足す `Read` の行(宣言を替えれば header の hash が変わる)
pub fn hash_rows(reads: List(#(model.Read, Entity, Shape))) -> String {
  reads
  |> list.map(fn(item) {
    let read = item.0
    string.join(
      [
        read.service,
        read.query,
        string.join(list.map(read.args, fn(arg) { arg.0 <> ":" <> arg.1 }), ","),
        read.returns,
        string.join(read.imports, ","),
      ],
      "|",
    )
  })
  |> string.join("\n")
}

/// runtime の読みの表の行(`emit/runtime` の `reads` に足す)。穴は `args` の順に `['enc', 値型]`(`Key` と素の型は
/// `['enc']`)、`List(…)` は `['json', 値型]`。`out` は `['list'|'option'|'single',['entity','<module>']]`、`columns` は
/// decoder が読む列(hook `decode_<module>` の Entity は書かない)
pub fn runtime_rows(app: App) -> List(String) {
  app.server.generated_reads
  |> list.filter_map(fn(read) {
    case returns_of(app, read) {
      Rows(entity, shape) -> Ok(row(app, read, entity, shape))
      _ -> Error(Nil)
    }
  })
}

fn row(app: App, read: model.Read, entity: Entity, shape: Shape) -> String {
  let key = read.service <> "/" <> read.query
  let args =
    list.map(read.args, fn(arg) {
      case manual_verb.slot_of(app, arg.0, arg.1) {
        Ok(manual_verb.Arg(json: True, scalar: Some(name), ..)) ->
          "['json','" <> name <> "']"
        Ok(manual_verb.Arg(json: True, ..)) -> "['json']"
        Ok(manual_verb.Arg(scalar: Some(name), ..)) ->
          "['enc','" <> name <> "']"
        _ -> "['enc']"
      }
    })
  let head = case shape {
    Many -> "list"
    Maybe -> "option"
    One -> "single"
  }
  let columns = case codec.read_columns(app, entity) {
    Some(pairs) -> {
      let names =
        list.map(pairs, fn(pair) { "'" <> pair.1 <> "'" })
        |> list.unique
      ",columns:[" <> string.join(names, ",") <> "]"
    }
    None -> ""
  }
  " '"
  <> key
  <> "':{key:'"
  <> key
  <> "',args:["
  <> string.join(args, ",")
  <> "],allow:[],out:['"
  <> head
  <> "',['entity','"
  <> entity.module
  <> "']]"
  <> columns
  <> "},\n"
}

// ── SELECT の列の名 ─────────────────────────────────────────────────────────────

/// SELECT の 1 列。`Named` は列の名(引用の無い名は小文字)、`Star` は `*`・`t.*`、`Unnamed` は名が字から分からない式
pub type Column {
  Named(String)
  Star
  Unnamed(String)
}

/// SQL の最初の深さ 0 の SELECT の列。SELECT が深さ 0 に無ければ Error(生成では見ない)
pub fn select_columns(sql: String) -> Result(List(Column), Nil) {
  let items = depths(string.to_graphemes(manual_verb.code(sql)), 0, [])
  case after_word(items, "select", " ") {
    Error(_) -> Error(Nil)
    Ok(rest) -> {
      let listed = until_end(rest, [])
      let listed = drop_quantifier(listed)
      Ok(
        split_commas(listed, [], [])
        |> list.map(fn(part) {
          string.trim(string.concat(list.map(part, fn(item) { item.0 })))
        })
        |> list.filter(fn(text) { text != "" })
        |> list.map(column_of),
      )
    }
  }
}

/// 字ごとの括弧の深さ。`(` と `)` は外の深さ
fn depths(
  chars: List(String),
  depth: Int,
  kept: List(#(String, Int)),
) -> List(#(String, Int)) {
  case chars {
    [] -> list.reverse(kept)
    ["(", ..rest] -> depths(rest, depth + 1, [#("(", depth), ..kept])
    [")", ..rest] -> {
      let outer = int.max(depth - 1, 0)
      depths(rest, outer, [#(")", outer), ..kept])
    }
    [char, ..rest] -> depths(rest, depth, [#(char, depth), ..kept])
  }
}

fn word_char(char: String) -> Bool {
  string.contains(
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_$\"",
    char,
  )
}

/// 深さ 0 の語(英字・数字・`_`・`$`・`"` の続き)の頭なら、その語と後ろ
fn word_at(
  items: List(#(String, Int)),
  previous: String,
) -> Result(#(String, List(#(String, Int))), Nil) {
  case items {
    [#(char, 0), ..] ->
      case word_char(char) && !word_char(previous) && previous != "." {
        True -> {
          let run =
            list.take_while(items, fn(item) { word_char(item.0) && item.1 == 0 })
          Ok(#(
            string.lowercase(string.concat(list.map(run, fn(item) { item.0 }))),
            list.drop(items, list.length(run)),
          ))
        }
        False -> Error(Nil)
      }
    _ -> Error(Nil)
  }
}

/// 深さ 0 の語 `word` の後ろ
fn after_word(
  items: List(#(String, Int)),
  word: String,
  previous: String,
) -> Result(List(#(String, Int)), Nil) {
  case word_at(items, previous) {
    Ok(#(found, rest)) if found == word -> Ok(rest)
    Ok(#(found, rest)) ->
      after_word(rest, word, string.slice(found, string.length(found) - 1, 1))
    Error(_) ->
      case items {
        [] -> Error(Nil)
        [item, ..rest] -> after_word(rest, word, item.0)
      }
  }
}

/// SELECT の列の並びの終わり(深さ 0 の FROM ほかの語か `;`)まで
fn until_end(
  items: List(#(String, Int)),
  kept: List(#(String, Int)),
) -> List(#(String, Int)) {
  let previous = case kept {
    [item, ..] -> item.0
    [] -> " "
  }
  case items {
    [] -> list.reverse(kept)
    [#(";", 0), ..] -> list.reverse(kept)
    [item, ..rest] ->
      case word_at(items, previous) {
        Ok(#(found, _)) ->
          case list.contains(ends, found) {
            True -> list.reverse(kept)
            False -> until_end(rest, [item, ..kept])
          }
        Error(_) -> until_end(rest, [item, ..kept])
      }
  }
}

const ends = [
  "from", "into", "where", "group", "having", "window", "union", "intersect",
  "except", "order", "limit", "offset", "fetch", "for",
]

/// 頭の `DISTINCT`(`ON (…)` を含む)・`ALL` を外す
fn drop_quantifier(items: List(#(String, Int))) -> List(#(String, Int)) {
  let trimmed = list.drop_while(items, fn(item) { is_space(item.0) })
  case word_at(trimmed, " ") {
    Ok(#("all", rest)) -> rest
    Ok(#("distinct", rest)) -> {
      let rest = list.drop_while(rest, fn(item) { is_space(item.0) })
      case word_at(rest, " ") {
        Ok(#("on", after)) -> {
          let after = list.drop_while(after, fn(item) { is_space(item.0) })
          case after {
            [#("(", 0), ..inner] ->
              list.drop_while(inner, fn(item) { item.1 > 0 }) |> list.drop(1)
            _ -> after
          }
        }
        _ -> rest
      }
    }
    _ -> trimmed
  }
}

fn is_space(char: String) -> Bool {
  string.trim(char) == ""
}

fn split_commas(
  items: List(#(String, Int)),
  current: List(#(String, Int)),
  parts: List(List(#(String, Int))),
) -> List(List(#(String, Int))) {
  case items {
    [] -> list.reverse([list.reverse(current), ..parts])
    [#(",", 0), ..rest] ->
      split_commas(rest, [], [list.reverse(current), ..parts])
    [item, ..rest] -> split_commas(rest, [item, ..current], parts)
  }
}

/// 1 列の名。`… AS 名`、`[t.]列`、`[t.]列::型`、`[t.]列 名`(AS の無い別名)。ほかは名が分からない式
fn column_of(text: String) -> Column {
  let tokens = top_tokens(text)
  let last_two = list.drop(tokens, int.max(list.length(tokens) - 2, 0))
  case
    text == "*"
    || string.ends_with(text, ".*")
    && reference(string.drop_end(text, 2))
  {
    True -> Star
    False ->
      case tokens, last_two {
        [_, _, _, ..], [as_, name] ->
          case string.lowercase(as_) == "as" && identifier(name) {
            True -> Named(unquote(name))
            False -> Unnamed(text)
          }
        [single], _ ->
          case reference(single) {
            True -> Named(last_part(single))
            False ->
              case string.split_once(single, "::") {
                Ok(#(left, _)) ->
                  case reference(left) {
                    True -> Named(last_part(left))
                    False -> Unnamed(text)
                  }
                Error(_) -> Unnamed(text)
              }
          }
        [left, name], _ ->
          case
            reference(left)
            && identifier(name)
            && string.lowercase(name) != "as"
          {
            True -> Named(unquote(name))
            False -> Unnamed(text)
          }
        _, _ -> Unnamed(text)
      }
  }
}

/// 深さ 0 の空白で割った字の塊(括弧の中の空白では割らない)
fn top_tokens(text: String) -> List(String) {
  depths(string.to_graphemes(text), 0, [])
  |> list.fold([[]], fn(tokens, item) {
    case is_space(item.0) && item.1 == 0, tokens {
      True, [[], ..] -> tokens
      True, _ -> [[], ..tokens]
      False, [current, ..rest] -> [[item.0, ..current], ..rest]
      False, [] -> [[item.0]]
    }
  })
  |> list.filter(fn(token) { token != [] })
  |> list.map(fn(token) { string.concat(list.reverse(token)) })
  |> list.reverse
}

/// `名` か `t.名`(`.` で繋いだ名)
fn reference(text: String) -> Bool {
  case string.split(text, ".") {
    [] -> False
    parts -> list.all(parts, identifier)
  }
}

fn identifier(text: String) -> Bool {
  case string.to_graphemes(text) {
    ["\"", ..rest] ->
      list.length(rest) >= 2
      && string.ends_with(text, "\"")
      && !string.contains(string.drop_end(string.drop_start(text, 1), 1), "\"")
    [first, ..rest] ->
      string.contains(
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_",
        first,
      )
      && list.all(rest, fn(char) {
        string.contains(
          "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_$",
          char,
        )
      })
    [] -> False
  }
}

fn unquote(name: String) -> String {
  case string.starts_with(name, "\"") {
    True -> string.drop_end(string.drop_start(name, 1), 1)
    False -> string.lowercase(name)
  }
}

fn last_part(text: String) -> String {
  case list.last(string.split(text, ".")) {
    Ok(name) -> unquote(name)
    Error(_) -> unquote(text)
  }
}

// ── 第 68 条 ────────────────────────────────────────────────────────────────

/// 口の中で使う名と Gleam の予約語(口の名・引数の名に使うと口が壊れる)
const reserved = [
  "ctx", "query", "step", "then", "as", "assert", "auto", "case", "const",
  "delegate", "derive", "echo", "else", "fn", "if", "implement", "import", "let",
  "macro", "opaque", "panic", "pub", "test", "todo", "type", "use",
]

/// 第 68 条と B1b の待ちの行。`app_queries` は app の `db/queries/**`(道は `.sql` 無し)、`keyed` は生成の key の在る
/// Entity の型名(第 63 条と同じ判定)
pub fn notes(
  app: App,
  units: List(Unit),
  app_queries: List(#(String, String)),
  keyed: List(String),
) -> List(Note) {
  let services = list.map(app.services, fn(service) { service.module })
  list.flat_map(app.server.generated_reads, fn(read) {
    let label =
      "reads の Read(service: \""
      <> read.service
      <> "\", query: \""
      <> read.query
      <> "\")"
    let place = "db/queries/" <> read.service <> "/" <> read.query <> ".sql"
    let known = list.contains(services, read.service)
    let names = list.map(read.args, fn(arg) { arg.0 })
    let twice =
      list.count(app.server.generated_reads, fn(other) {
        other.service == read.service && other.query == read.query
      })
      + list.count(app.server.reads, fn(other) {
        other.service == read.service && other.query == read.query
      })
      > 1
    let sql = list.key_find(app_queries, read.service <> "/" <> read.query)
    let declared =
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
        case
          list.find(app.services, fn(service) { service.module == read.service })
        {
          Ok(service) ->
            case
              list.any(service.queries, fn(query) { query.name == read.query })
            {
              True -> [
                conflict(
                  label <> " は Service の query と同じ名 ── 読みの口の名は Service の中で 1 つ",
                ),
              ]
              False -> []
            }
          Error(_) -> []
        },
        case twice {
          True -> [
            conflict(
              label
              <> " が同じ Service の reads に 2 つある(ManualRead を含む)── 読みの口の名は Service の中で 1 つ",
            ),
          ]
          False -> []
        },
        case usable(read.query) {
          True -> []
          False -> [
            conflict(
              label
              <> " の query が口の名に使えない ── 小文字・数字・_ の Gleam の名で、Gleam の予約語と ctx・query・step・then でないもの",
            ),
          ]
        },
        list.filter_map(read.args, fn(arg) {
          case manual_verb.slot_of(app, arg.0, arg.1) {
            Ok(manual_verb.Arg(..)) ->
              case manual_verb.keys_declared(arg.1, keyed) {
                True -> Error(Nil)
                False -> Ok(type_note(app, label, arg, keyed))
              }
            _ -> Ok(type_note(app, label, arg, keyed))
          }
        }),
        list.filter_map(read.args, fn(arg) {
          case
            usable(arg.0) && list.count(names, fn(name) { name == arg.0 }) == 1
          {
            True -> Error(Nil)
            False ->
              Ok(conflict(
                label
                <> " の args の名 "
                <> arg.0
                <> " が使えない ── 小文字・数字・_ の Gleam の名で、1 つの口に 1 回、Gleam の予約語と ctx・query・step・then でないもの",
              ))
          }
        })
          |> list.unique,
        case known, sql {
          True, Error(_) -> [
            Note(
              class: stop.Missing,
              text: clause()
                <> label
                <> " の SQL が無い: "
                <> place
                <> " ── $1 から args の並びの順に穴を書き、Entity の欄の列を SELECT する文を置く",
            ),
          ]
          True, Ok(text) ->
            list.append(
              foreign(label, read, text),
              case manual_verb.placeholders(text) > list.length(read.args) {
                True -> [
                  conflict(
                    label
                    <> " の "
                    <> place
                    <> " が $"
                    <> int.to_string(manual_verb.placeholders(text))
                    <> " を使う ── 読みの穴は args の並び("
                    <> int.to_string(list.length(read.args))
                    <> " 個)の順",
                  ),
                ]
                False -> []
              },
            )
          False, _ -> []
        },
      ])
    let typed = case returns_of(app, read) {
      Record -> [
        server_reader.pending_note(
          "server.gleam: "
            <> label
            <> " の returns \""
            <> read.returns
            <> "\"(Entity でない record)",
          "B1b",
        ),
      ]
      Unimported(entity, written) -> [
        conflict(
          label
          <> " の returns の "
          <> written
          <> " の module が imports に無い ── imports に \"entity/"
          <> entity.module
          <> "\" を書く",
        ),
      ]
      Rows(entity, _) ->
        list.flatten([
          case storage.in_object(app, entity.module) {
            True -> [
              conflict(
                label
                <> " の Entity "
                <> entity.type_name
                <> " は Durable Object に置く(InObject)── 器の Entity は SQL で読めない",
              ),
            ]
            False -> []
          },
          case codec.decodable(app, units, entity) {
            True -> []
            False -> [
              conflict(
                label
                <> " の Entity "
                <> entity.type_name
                <> " の decoder が宣言から導けない(codec.mjs の頭に名指し)── hooks に decode_"
                <> entity.module
                <> " を宣言するか、"
                <> back(app, read),
              ),
            ]
          },
          case sql, codec.read_columns(app, entity) {
            Ok(text), Some(expected) ->
              compare(label, place, entity, back(app, read), text, expected)
            _, _ -> []
          },
        ])
    }
    list.append(declared, typed)
  })
}

fn type_note(
  app: App,
  label: String,
  arg: #(String, String),
  keyed: List(String),
) -> Note {
  conflict(
    label
    <> " の args の "
    <> arg.0
    <> " の型 \""
    <> arg.1
    <> "\" が写しの表に無い ── 書ける型: "
    <> manual_verb.type_names(app, keyed)
    <> "(yumemi.At・yumemi.NewKey は読みに書けない)",
  )
}

/// SELECT の列と、decoder が読む列(Entity の欄の列)の突き合わせ。`*` の在る SELECT は runtime が見る
fn compare(
  label: String,
  place: String,
  entity: Entity,
  back: String,
  sql: String,
  expected: List(#(String, String)),
) -> List(Note) {
  case select_columns(sql) {
    Error(_) -> []
    Ok(columns) ->
      case list.contains(columns, Star) {
        True -> []
        False -> {
          let unnamed =
            list.filter_map(columns, fn(column) {
              case column {
                Unnamed(text) -> Ok(text)
                _ -> Error(Nil)
              }
            })
          let named =
            list.filter_map(columns, fn(column) {
              case column {
                Named(name) -> Ok(name)
                _ -> Error(Nil)
              }
            })
          case unnamed {
            [_, ..] -> [
              conflict(
                label
                <> " の "
                <> place
                <> " の SELECT の列 "
                <> string.join(
                  list.map(unnamed, fn(text) { "`" <> text <> "`" }),
                  "・",
                )
                <> " の名が字から分からない ── `AS <Entity の欄の列>` を付ける",
              ),
            ]
            [] -> {
              let missing =
                list.filter(expected, fn(pair) { !list.contains(named, pair.1) })
              let wanted = list.map(expected, fn(pair) { pair.1 })
              let extra =
                list.filter(named, fn(name) { !list.contains(wanted, name) })
                |> list.unique
              list.flatten([
                case missing {
                  [] -> []
                  _ -> [
                    conflict(
                      label
                      <> " の "
                      <> place
                      <> " の SELECT に Entity "
                      <> entity.type_name
                      <> " の欄の列が無い: "
                      <> string.join(
                        list.map(missing, fn(pair) {
                          case pair.0 == pair.1 {
                            True -> pair.1
                            False -> pair.1 <> "(欄 " <> pair.0 <> ")"
                          }
                        }),
                        "・",
                      )
                      <> " ── 列を足すか、"
                      <> back,
                    ),
                  ]
                },
                case extra {
                  [] -> []
                  _ -> [
                    conflict(
                      label
                      <> " の "
                      <> place
                      <> " の SELECT に Entity "
                      <> entity.type_name
                      <> " の欄でない列がある: "
                      <> string.join(extra, "・")
                      <> " ── 列を外すか、"
                      <> back,
                    ),
                  ]
                },
              ])
            }
          }
        }
      }
  }
}

/// `ManualRead` に戻す 1 行の書き替え。`ManualRead` の口は args の型の字と `imports` をそのまま書くので、args は写しの表の
/// Gleam の綴り(`yumemi.Datetime` は `Datetime`)にし、生成の口が入れていた import(args の型と `Option(e.E)` の
/// `Option`)を `imports` に足して module ごとに 1 行へ束ねる(そのまま貼って build が通る形)
fn back(app: App, read: model.Read) -> String {
  let hook = "read_" <> read.service <> "_" <> read.query
  let slots =
    list.map(read.args, fn(arg) {
      case manual_verb.slot_of(app, arg.0, arg.1) {
        Ok(manual_verb.Arg(gleam: gleam, imports: imports, ..)) -> #(
          #(arg.0, gleam),
          imports,
        )
        _ -> #(arg, [])
      }
    })
  let option = case returns_of(app, read) {
    Rows(_, Maybe) -> [#("gleam/option", "Option")]
    _ -> []
  }
  let imports =
    list.append(
      read.imports,
      list.map(
        list.append(option, list.flat_map(slots, fn(slot) { slot.1 })),
        fn(pair) { pair.0 <> ".{type " <> pair.1 <> "}" },
      ),
    )
    |> merge_imports
  "行の写しを ★ に戻すなら 1 行の書き替え: server.ManualRead(service: \""
  <> read.service
  <> "\", query: \""
  <> read.query
  <> "\", args: ["
  <> string.join(
    list.map(slots, fn(slot) {
      "#(\"" <> slot.0.0 <> "\", \"" <> slot.0.1 <> "\")"
    }),
    ", ",
  )
  <> "], returns: \""
  <> read.returns
  <> "\", imports: ["
  <> string.join(list.map(imports, fn(line) { "\"" <> line <> "\"" }), ", ")
  <> "], hook: \""
  <> hook
  <> "\")(hooks に Hook(name: \""
  <> hook
  <> "\", …) を足し ★ に書く)"
}

/// import の行の中身(`<module>[.{…}][ as <名>]`)を module ごとに 1 行へ(最初に出た順、名は和、別名は最初のもの)。
/// `{…}` の中の `as`(`type Note as N`)は名の側に残す。`emit/reads` の口の import の束ねも引く
pub fn merge_imports(lines: List(String)) -> List(String) {
  let parsed =
    list.map(lines, fn(line) {
      let #(head, names) = case string.split_once(string.trim(line), ".{") {
        Ok(#(module, after)) ->
          case string.split_once(after, "}") {
            Ok(#(inside, rest)) -> #(module <> rest, string.split(inside, ","))
            Error(_) -> #(module, [after])
          }
        Error(_) -> #(string.trim(line), [])
      }
      let #(module, alias) = case string.split_once(head, " as ") {
        Ok(#(module, alias)) -> #(string.trim(module), [string.trim(alias)])
        Error(_) -> #(string.trim(head), [])
      }
      #(
        module,
        list.map(names, string.trim) |> list.filter(fn(name) { name != "" }),
        alias,
      )
    })
  parsed
  |> list.map(fn(item) { item.0 })
  |> list.unique
  |> list.map(fn(module) {
    let same = list.filter(parsed, fn(item) { item.0 == module })
    let names = list.flat_map(same, fn(item) { item.1 }) |> list.unique
    let alias = list.flat_map(same, fn(item) { item.2 })
    module
    <> case names {
      [] -> ""
      _ -> ".{" <> string.join(names, ", ") <> "}"
    }
    <> case alias {
      [first, ..] -> " as " <> first
      [] -> ""
    }
  })
}

/// SQL が生成の SQL(1 行目が `-- GENERATED`)か root の 1 文(`root.sql`)
fn foreign(label: String, read: model.Read, text: String) -> List(Note) {
  case
    read.query == "root",
    string.starts_with(string.trim_start(text), "-- GENERATED")
  {
    True, _ -> [
      conflict(
        label
        <> " の query が root の 1 文(db/queries/"
        <> read.service
        <> "/root.sql)を指す ── 読みの文は別の file に書く",
      ),
    ]
    False, True -> [
      conflict(
        label
        <> " の query が生成の SQL(db/queries/"
        <> read.service
        <> "/"
        <> read.query
        <> ".sql の 1 行目が -- GENERATED)を指す ── 生成の SQL は生成器が書き替える。★ の file に書く",
      ),
    ]
    False, False -> []
  }
}

fn usable(text: String) -> Bool {
  case string.to_graphemes(text) {
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz", first)
      && list.all(rest, fn(char) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", char)
      })
      && !list.contains(reserved, text)
    [] -> False
  }
}

fn conflict(text: String) -> Note {
  Note(class: stop.Conflict, text: clause() <> text)
}

fn clause() -> String {
  "server.gleam: [第 68 条 型から写す読み] "
}
