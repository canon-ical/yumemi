//// 行の写しを生成器が書く読み(B1a・B1b、0.16.0、`server.reads` の `Read`)。`returns` が Entity(`List(e.E)`・`Option(e.E)`・
//// `e.E`)の読みは、codec の Entity の decoder(`storage` の写像を通した列)で行を写す ── runtime の読みの表に
//// `'<service>/<query>':{key,args,allow:[],out,columns}` の行を足し、口は `gen/reads/<service>.gleam` に `ManualRead` と
//// 同じ形で並べる。SQL は ★ の `db/queries/<service>/<query>.sql`(`$n` は `args` の並びの順)。
////
//// `args` の型の字は手書きの verb の口と同じ写しの表(`manual_verb.slot_of`)で引く。`List(…)` は jsonb の穴で、中の値型は
//// 要素ごとに hook `encode_<名>` を通す。`yumemi.At`・`yumemi.NewKey` は読みには書けない。
//// `e.E` は 1 行を要り、0 行なら 404 `not_found`。`Option(e.E)` は先頭の 1 行。runtime は先頭の行に decoder の読む列が
//// 揃うかを見て、欠ければ列を名指して落ちる(`SELECT *` の読みもここで止まる)。
////
//// B1b:`returns` がアプリの record(`src/` の下の構成子 1 つの record、Entity でない)なら欄の名で列を引き、欄の型を
//// 写しの表(値型・`Option`・`List`・`Key(<Entity>)`)で写す。値型(`Option(値型)`・`List(値型)`・素の型)は 1 列で写す。
//// 型は `imports` と、record の module の import・型の別名(`pub type X = …`)を辿って引く。写しは runtime の表の
//// `out` に `['row', r=>…]`(行から値を組む JS の式)で書き、record の module は `gen/runtime.mjs` が import する。
////
//// B1c:組 `#(…)`(字のままと、別名 `pub type X = #(…)` を辿ったもの)は列の位置で写す ── 組の各欄は record の欄と同じ
//// 写しの表、`width` は組の大きさ。Option でない欄・素の値型・組の欄の列が NULL なら黙って値にしない:runtime の表の
//// `nonnull`(列の名か位置)を runtime が見て、列を名指して落ちる(`read.columns` と同じ 503)。`List` の欄の要素の NULL
//// も写しが名指して落ちる。Entity の `Read` も、Option でない Property の列を `nonnull` に書く(codec の decoder は
//// 変えない ── 宣言の無い app の読みは変わらない)。`List` の Property(jsonb の並び)の NULL は codec と同じく `[]`。
////
//// 第 68 条 型から写す読み(exit 4、SQL の file が無いのは exit 3):`service` が宣言に無い、Service の query と同じ名・
//// 同じ Service に同じ `query` が 2 つ(`ManualRead` と合わせて)、`query`・`args` の名が口に使えない、`args` の型の字が
//// 写しの表に無い、`returns` の module が `imports` に無い、Entity の decoder が無い・Durable Object に置く Entity、
//// SQL が生成の SQL か root の 1 文を指す、`args` より多い `$n`、SELECT の列が Entity の欄の列と食い違う(欠けた欄・
//// 余った列)、列の名が字から分からない式(`AS` が無い)。`SELECT *`・`t.*` は生成では見ず、runtime が列を見る。
//// B1b で足したもの:`returns` の型が引けない・写せない(sum・opaque・型の引数を持つ型、Entity を包む別名、中の
//// `Option`・`List`)、record の欄が写せない(入れ子の record・sum・組・Entity、2 段の包み)、SELECT の列が record の欄と
//// 食い違う、値型の読みの SELECT の列が 2 つ以上。
//// B1c で足したもの:組の欄が写せない(入れ子の組・record・sum・Entity、2 段の包み)、SELECT の列の数が組の大きさと
//// 違う、組の読みの SELECT の列の名が重なる(行の object で 1 つに潰れる)・数字だけ(JS が鍵を並べ替える)。
//// 宣言の無い app は 1 行も出さず、生成物も変えない。

import glance
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/result
import gleam/string
import yumemi/gen/emit/codec
import yumemi/gen/emit/manual_verb
import yumemi/gen/glance_util
import yumemi/gen/layout
import yumemi/gen/model.{type App, type Entity}
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/storage

/// `returns` の形。`List(e.E)`・`Option(e.E)`・`e.E`
pub type Shape {
  Many
  Maybe
  One
}

/// `returns` の読み。Entity は `Rows`、Entity の module が `imports` に無ければ `Unimported`、ほかは `Typed`(アプリの
/// record・値型・組。`inner` は包みを外した字で、`target` が units で引く)
pub type Returns {
  Rows(entity: Entity, shape: Shape)
  Unimported(entity: Entity, written: String)
  Typed(shape: Shape, inner: String)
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
  // 型の名は `imports` で引く ── Entity と同じ名の app の型(`digest.Note`)は Entity でない(B1b のゲート 2 の P1-2)
  let found = case string.contains(text, "#(") {
    True -> Error(Nil)
    False -> lookup(Scope(None, read_imports(app, read)), alias, name)
  }
  let entity =
    list.find(app.entities, fn(entity) {
      case found {
        Ok(#(path, real)) ->
          path == "entity/" <> entity.module && real == entity.type_name
        Error(_) ->
          entity.type_name == name
          && option.unwrap(alias, entity.module) == entity.module
      }
    })
  case string.contains(text, "#("), found, entity {
    False, Ok(_), Ok(entity) -> Rows(entity: entity, shape: shape)
    False, Error(_), Ok(entity) -> Unimported(entity: entity, written: inner)
    _, _, _ -> Typed(shape: shape, inner: inner)
  }
}

/// 宣言の `imports` の行を glance の import に。置き場を移した Service・Entity の道は内の鍵へ写す(0.17.0、
/// `gen/layout` が手書きの import に掛けるのと同じ規則)
fn read_imports(app: App, read: model.Read) -> List(glance.Import) {
  case
    glance.module(string.join(
      list.map(read.imports, fn(line) { "import " <> line }),
      "\n",
    ))
  {
    Ok(module) ->
      list.map(module.imports, fn(item) {
        layout.key_import(item.definition, app.moved)
      })
    Error(_) -> []
  }
}

fn wrapped(text: String, head: String) -> Result(String, Nil) {
  case string.starts_with(text, head) && string.ends_with(text, ")") {
    True -> Ok(string.drop_end(string.drop_start(text, string.length(head)), 1))
    False -> Error(Nil)
  }
}

/// Service の `Read` のうち口を書くもの(`returns` が Entity か、アプリの record・値型・組)と、口に `Option` の import を
/// 足すか。module が `imports` に無い Entity は口を書かない(第 68 条で止まる)
pub fn mouth_reads(app: App, service: String) -> List(#(model.Read, Bool)) {
  app.server.generated_reads
  |> list.filter(fn(read) { read.service == service })
  |> list.filter_map(fn(read) {
    case returns_of(app, read) {
      Rows(..) | Typed(..) -> Ok(#(read, needs_option(app, read)))
      Unimported(..) -> Error(Nil)
    }
  })
}

/// 口の returns の綴りに `Option` が要るか ── `Option(…)` の returns と、組の欄の `Option(…)`(B1c)。`Option` の import は
/// 生成器が入れる(args の型の import と同じ)
fn needs_option(app: App, read: model.Read) -> Bool {
  case returns_of(app, read) {
    Rows(_, Maybe) | Typed(Maybe, _) -> True
    Typed(..) -> string.contains(read.returns, "#(") && option_written(read)
    _ -> False
  }
}

/// 修飾の無い `Option(` が字に在るか(`option.Option(` は宣言の import で入る)
fn option_written(read: model.Read) -> Bool {
  let parts = string.split(read.returns, "Option(")
  list.take(parts, list.length(parts) - 1)
  |> list.any(fn(before) { !string.ends_with(before, ".") })
}

/// 口の module の入力の hash に足す `Read` の行(宣言を替えれば header の hash が変わる)
pub fn hash_rows(reads: List(model.Read)) -> String {
  reads
  |> list.map(fn(read) {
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
/// `['enc']`)、`List(…)` は `['json', 値型]`。Entity の `out` は `['list'|'option'|'single',['entity','<module>']]`、
/// `columns` は decoder が読む列(hook `decode_<module>` の Entity は書かない)。record・値型・組の `out` は
/// `['row', r=>…]` の写しで、record は `columns` に欄の名、値型は `width:1`(1 列)、組は `width:<組の大きさ>`。
/// `nonnull` は NULL を許さない列(Entity・record は列の名、値型・組は列の位置。B1c)
pub fn runtime_rows(app: App, units: List(Unit)) -> List(String) {
  app.server.generated_reads
  |> list.filter_map(fn(read) {
    case returns_of(app, read) {
      Rows(entity, shape) -> Ok(row(app, read, entity, shape))
      Typed(shape, inner) ->
        case target(app, units, read, inner) {
          Ok(found) ->
            case written(found) {
              True -> Ok(typed_row(app, read, shape, found))
              False -> Error(Nil)
            }
          Error(_) -> Error(Nil)
        }
      _ -> Error(Nil)
    }
  })
}

fn holes(app: App, read: model.Read) -> String {
  list.map(read.args, fn(arg) {
    case manual_verb.slot_of(app, arg.0, arg.1) {
      Ok(manual_verb.Arg(json: True, scalar: Some(name), ..)) ->
        "['json','" <> name <> "']"
      Ok(manual_verb.Arg(json: True, ..)) -> "['json']"
      Ok(manual_verb.Arg(scalar: Some(name), ..)) -> "['enc','" <> name <> "']"
      _ -> "['enc']"
    }
  })
  |> string.join(",")
}

fn row(app: App, read: model.Read, entity: Entity, shape: Shape) -> String {
  let key = read.service <> "/" <> read.query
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
  <> holes(app, read)
  <> "],allow:[],out:['"
  <> head
  <> "',['entity','"
  <> entity.module
  <> "']]"
  <> columns
  <> nonnull(list.map(entity_nonnull(app, entity), quote))
  <> "},\n"
}

/// Entity の Option でない Property の列(decoder が NULL を値にする列)。`Split` の列・payload の列・`Link` は見ない
/// (NULL を持ちうる)。`List` の Property(jsonb の並び)も見ない ── codec は NULL を `[]` に読むので、宣言した読みも
/// 揃える(B1c のゲート 2 の P1-1)。payload を持つ sum は `<prop>_kind`。hook `decode_<module>` の Entity は空
fn entity_nonnull(app: App, entity: Entity) -> List(String) {
  case codec.read_columns(app, entity) {
    None -> []
    Some(pairs) ->
      list.filter_map(pairs, fn(pair) {
        case list.find(entity.props, fn(prop) { prop.name == pair.0 }) {
          Ok(
            model.Prop(optional: False, repeated: False, kind: kind, ..) as prop,
          ) ->
            case storage.split_columns(app, entity, prop.name), kind {
              [_, ..], _ -> Error(Nil)
              _, model.RelProp(kind: model.Link, ..) -> Error(Nil)
              _, model.SumProp(payloads: [_, ..], ..) ->
                case pair.1 == prop.name <> "_kind" {
                  True -> Ok(pair.1)
                  False -> Error(Nil)
                }
              _, _ -> Ok(pair.1)
            }
          _ -> Error(Nil)
        }
      })
      |> list.unique
  }
}

fn quote(text: String) -> String {
  "'" <> text <> "'"
}

fn nonnull(items: List(String)) -> String {
  case items {
    [] -> ""
    _ -> ",nonnull:[" <> string.join(items, ",") <> "]"
  }
}

/// 写しが Option でない並びの要素を持つか(行の写しは要素の NULL を runtime の `n` で名指して落とす)
fn guarded(copy: Copy) -> Bool {
  case copy {
    Listed(Optional(_)) -> False
    Listed(_) -> True
    Optional(inner) -> guarded(inner)
    _ -> False
  }
}

fn lambda(copies: List(Copy)) -> String {
  case list.any(copies, guarded) {
    True -> "(r,n)=>"
    False -> "r=>"
  }
}

fn optional(copy: Copy) -> Bool {
  case copy {
    Optional(_) -> True
    _ -> False
  }
}

/// record・値型・組の読みの行。record は `new <module>.<構成子>(欄ごとの写し)`、値型は行の唯一の列の写し、組は列の
/// 位置ごとの写しの並び(Gleam の組は JS の配列)。`Option(値型)` は先頭の行の列が NULL でも None(行が無いのと同じ)
fn typed_row(
  app: App,
  read: model.Read,
  shape: Shape,
  found: Target,
) -> String {
  let key = read.service <> "/" <> read.query
  let many = case shape {
    Many -> "list"
    Maybe -> "option"
    One -> "single"
  }
  let #(head, item, tail) = case found, shape {
    RecordOf(path, name, fields), _ -> {
      let copies = list.filter_map(fields, fn(field) { field.1 })
      #(
        many,
        lambda(copies)
          <> "new "
          <> record_alias(path)
          <> "."
          <> name
          <> "("
          <> string.join(
          list.map(fields, fn(field) {
            case field.1 {
              Ok(copy) -> js(copy, "r." <> field.0, 0, field.0)
              Error(_) -> "undefined"
            }
          }),
          ",",
        )
          <> ")",
        ",columns:["
          <> string.join(list.map(fields, fn(field) { quote(field.0) }), ",")
          <> "]"
          <> nonnull(
          list.filter_map(fields, fn(field) {
            case field.1 {
              Ok(copy) ->
                case optional(copy) {
                  True -> Error(Nil)
                  False -> Ok(quote(field.0))
                }
              Error(_) -> Error(Nil)
            }
          }),
        ),
      )
    }
    TupleOf(elements), _ -> {
      let copies = list.filter_map(elements, fn(element) { element })
      let indexed = list.index_map(copies, fn(copy, index) { #(index, copy) })
      #(
        many,
        lambda(copies)
          <> "(p=>["
          <> string.join(
          list.map(indexed, fn(pair) {
            let at = int.to_string(pair.0)
            js(pair.1, "p[" <> at <> "]", 0, "#" <> int.to_string(pair.0 + 1))
          }),
          ",",
        )
          <> "])(Object.values(r))",
        ",width:"
          <> int.to_string(list.length(copies))
          <> nonnull(
          list.filter_map(indexed, fn(pair) {
            case optional(pair.1) {
              True -> Error(Nil)
              False -> Ok(int.to_string(pair.0))
            }
          }),
        ),
      )
    }
    Single(copy), Many -> #(
      "list",
      "r=>" <> js(copy, "Object.values(r)[0]", 0, "#1"),
      ",width:1,nonnull:[0]",
    )
    Single(copy), Maybe -> #(
      "one",
      "r=>" <> js(Optional(copy), "Object.values(r)[0]", 0, "#1"),
      ",width:1",
    )
    Single(copy), One -> #(
      "single",
      "r=>" <> js(copy, "Object.values(r)[0]", 0, "#1"),
      ",width:1,nonnull:[0]",
    )
  }
  " '"
  <> key
  <> "':{key:'"
  <> key
  <> "',args:["
  <> holes(app, read)
  <> "],allow:[],out:['"
  <> head
  <> "',['row',"
  <> item
  <> "]]"
  <> tail
  <> "},\n"
}

/// `gen/runtime.mjs` の頭に足す record の module の import(record を返す `Read` が無ければ空)
pub fn runtime_imports(app: App, units: List(Unit)) -> String {
  app.server.generated_reads
  |> list.filter_map(fn(read) {
    case returns_of(app, read) {
      Typed(_, inner) ->
        case target(app, units, read, inner) {
          Ok(RecordOf(path, _, _) as found) ->
            case written(found) {
              True -> Ok(path)
              False -> Error(Nil)
            }
          _ -> Error(Nil)
        }
      _ -> Error(Nil)
    }
  })
  |> list.unique
  |> list.sort(string.compare)
  |> list.map(fn(path) {
    "import * as " <> record_alias(path) <> " from '../" <> path <> ".mjs';\n"
  })
  |> string.concat
}

fn record_alias(path: String) -> String {
  "rec_" <> string.replace(path, "/", "$")
}

// ── 型から写す値(B1b)───────────────────────────────────────────────────────────

/// 1 つの値の写し。`Leaf` は `String`・`Int`・`Float`・`Bool`・`Datetime`・`Date`・`PartyId`・`Key`、`ValueOf` は値型
/// (`int` は Int を背負う値型)。`Optional`・`Listed` は包み(列の値の NULL は None、配列か JSON の字の並びは List)
pub type Copy {
  Leaf(String)
  ValueOf(name: String, int: Bool)
  Optional(Copy)
  Listed(Copy)
}

/// `returns` の中身。`RecordOf` は record の module の道・構成子の名・欄(写せない欄は Error に型の字)、`Single` は値型、
/// `TupleOf` は組の欄(位置の順、写せない欄は Error に型の字と理由。B1c)
pub type Target {
  RecordOf(
    path: String,
    name: String,
    fields: List(#(String, Result(Copy, String))),
  )
  Single(Copy)
  TupleOf(elements: List(Result(Copy, #(String, String))))
}

/// 型の引けなさ。`Unwritable` は写せない理由
pub type Problem {
  Unwritable(String)
}

/// 型を読む場所。`path` は record の module(`None` は宣言の `imports` だけ)、`imports` はその場所の import
type Scope {
  Scope(path: Option(String), imports: List(glance.Import))
}

type Resolved {
  Value(Copy)
  RecordType(
    path: String,
    name: String,
    fields: List(#(String, glance.Type)),
    scope: Scope,
  )
  Elements(types: List(glance.Type), scope: Scope)
}

/// 欄が写せるか(record・組の写しを書くのは全部の欄が写せるときだけ)
fn written(found: Target) -> Bool {
  case found {
    RecordOf(_, _, fields) ->
      list.all(fields, fn(field) { result.is_ok(field.1) })
    TupleOf(elements) -> list.all(elements, result.is_ok)
    Single(_) -> True
  }
}

/// `returns` の包みを外した字を、宣言の `imports` と record の module の import・型の別名を辿って引く
pub fn target(
  app: App,
  units: List(Unit),
  read: model.Read,
  inner: String,
) -> Result(Target, Problem) {
  case parse_type(inner) {
    Error(_) -> Error(Unwritable("cannot parse the type text"))
    Ok(parsed) ->
      case resolve(app, units, Scope(None, read_imports(app, read)), parsed, 0) {
        Error(problem) -> Error(problem)
        Ok(Value(copy)) ->
          case copy {
            Leaf(_) | ValueOf(..) -> Ok(Single(copy))
            _ ->
              Error(Unwritable(
                "only one outer List(…) or Option(…) wrapper (an inner Option or List is not mapped)",
              ))
          }
        Ok(RecordType(path, name, fields, scope)) ->
          Ok(RecordOf(
            path: path,
            name: name,
            fields: list.map(fields, fn(field) {
              #(
                field.0,
                slot(app, units, scope, field.1)
                  |> result.map_error(fn(_) { type_text(field.1) }),
              )
            }),
          ))
        Ok(Elements(types, scope)) ->
          Ok(
            TupleOf(
              list.map(types, fn(type_) {
                slot(app, units, scope, type_)
                |> result.map_error(fn(reason) { #(type_text(type_), reason) })
              }),
            ),
          )
      }
  }
}

/// record・組の欄 1 つの写し。写せなければ理由
fn slot(
  app: App,
  units: List(Unit),
  scope: Scope,
  type_: glance.Type,
) -> Result(Copy, String) {
  case resolve(app, units, scope, type_, 0) {
    Ok(Value(copy)) ->
      case allowed(copy) {
        True -> Ok(copy)
        False -> Error("wrappers go up to Option(…), List(…) and Option(List(…))")
      }
    Ok(RecordType(..)) -> Error("a nested record")
    Ok(Elements(..)) -> Error("a nested tuple")
    Error(Unwritable(reason)) -> Error(reason)
  }
}

/// 欄の包み:素の値・`Option(値)`・`List(値)`・`Option(List(値))`
fn allowed(copy: Copy) -> Bool {
  case copy {
    Leaf(_) | ValueOf(..) -> True
    Optional(Leaf(_)) | Optional(ValueOf(..)) -> True
    Listed(Leaf(_)) | Listed(ValueOf(..)) -> True
    Optional(Listed(Leaf(_))) | Optional(Listed(ValueOf(..))) -> True
    _ -> False
  }
}

fn parse_type(text: String) -> Result(glance.Type, Nil) {
  case glance.module("type T = " <> text) {
    Ok(glance.Module(type_aliases: [alias], ..)) -> Ok(alias.definition.aliased)
    _ -> Error(Nil)
  }
}

fn resolve(
  app: App,
  units: List(Unit),
  scope: Scope,
  type_: glance.Type,
  depth: Int,
) -> Result(Resolved, Problem) {
  case type_, depth > 16 {
    _, True -> Error(Unwritable("the type alias is too deep"))
    glance.TupleType(elements: elements, ..), _ -> Ok(Elements(elements, scope))
    glance.NamedType(name: name, module: None, parameters: parameters, ..), _
      if name == "String" || name == "Int" || name == "Float" || name == "Bool"
    ->
      case parameters {
        [] -> Ok(Value(Leaf(name)))
        _ -> Error(Unwritable(name <> " with type arguments"))
      }
    glance.NamedType(name: "List", module: None, parameters: [inner], ..), _ ->
      wrap_value(app, units, scope, inner, depth, Listed)
    glance.NamedType(name: name, module: module, parameters: parameters, ..), _
    ->
      case lookup(scope, module, name) {
        Error(_) ->
          Error(Unwritable(
            "the module of type " <> type_text(type_) <> " is not in imports",
          ))
        Ok(#(path, real)) ->
          named(app, units, scope, path, real, parameters, type_, depth)
      }
    _, _ -> Error(Unwritable("type " <> type_text(type_) <> " cannot be mapped"))
  }
}

fn wrap_value(
  app: App,
  units: List(Unit),
  scope: Scope,
  inner: glance.Type,
  depth: Int,
  wrap: fn(Copy) -> Copy,
) -> Result(Resolved, Problem) {
  case resolve(app, units, scope, inner, depth + 1) {
    Ok(Value(copy)) -> Ok(Value(wrap(copy)))
    Ok(RecordType(..)) ->
      Error(Unwritable(
        "record " <> type_text(inner) <> " inside a wrapper cannot be mapped",
      ))
    Ok(Elements(..)) ->
      Error(Unwritable(
        "tuple "
        <> type_text(inner)
        <> " inside a wrapper cannot be mapped (a tuple goes only inside an outer List(…) or Option(…))",
      ))
    Error(problem) -> Error(problem)
  }
}

fn named(
  app: App,
  units: List(Unit),
  scope: Scope,
  path: String,
  name: String,
  parameters: List(glance.Type),
  written: glance.Type,
  depth: Int,
) -> Result(Resolved, Problem) {
  case path, name, parameters {
    "gleam/option", "Option", [inner] ->
      wrap_value(app, units, scope, inner, depth, Optional)
    "yumemi/time", "Datetime", [] | "yumemi/time", "Date", [] ->
      Ok(Value(Leaf(name)))
    "yumemi/party", "PartyId", [] -> Ok(Value(Leaf(name)))
    "yumemi/er", "Key", [glance.NamedType(name: target, module: module, ..)] ->
      case lookup(scope, module, target) {
        Ok(#("entity/" <> _, real)) ->
          case list.any(app.entities, fn(entity) { entity.type_name == real }) {
            True -> Ok(Value(Leaf("Key")))
            False -> Error(Unwritable(real <> " inside Key is not an Entity"))
          }
        _ ->
          Error(Unwritable(
            type_text(written) <> " inside Key is not a type of entity/",
          ))
      }
    "gen/types/" <> _, _, [] ->
      case model.value_type_by_name(app.value_types, name) {
        Some(value) ->
          Ok(Value(ValueOf(value.name, value.backing == model.IntValue)))
        None -> Error(Unwritable("value type " <> name <> " is not in types.gleam"))
      }
    "entity/" <> module, _, _ if module != "" ->
      case
        list.any(app.entities, fn(entity) {
          entity.module == module && entity.type_name == name
        })
      {
        True ->
          Error(Unwritable(
            "an alias or field that wraps Entity "
            <> name
            <> " cannot be mapped (write an Entity as e.E in returns)",
          ))
        // `entity/` の下の Entity でない型は app の型と同じに引く(B1b のゲート 2 の P1-2)
        False -> local_type(app, units, path, name, parameters, written, depth)
      }
    _, _, _ -> local_type(app, units, path, name, parameters, written, depth)
  }
}

/// `src/` の下の module の型:別名は辿り、record は欄を引く
fn local_type(
  app: App,
  units: List(Unit),
  path: String,
  name: String,
  parameters: List(glance.Type),
  written: glance.Type,
  depth: Int,
) -> Result(Resolved, Problem) {
  case list.find(units, fn(unit) { unit.path == path }) {
    Error(_) ->
      Error(Unwritable("type " <> type_text(written) <> " is not in src/"))
    Ok(unit) -> {
      let local =
        Scope(
          Some(path),
          list.map(unit.module.imports, fn(item) { item.definition }),
        )
      case
        glance_util.find_type_alias(unit.module, name),
        glance_util.find_custom_type(unit.module, name)
      {
        Some(alias), _ ->
          case alias.parameters, parameters {
            [], [] -> resolve(app, units, local, alias.aliased, depth + 1)
            _, _ ->
              Error(Unwritable(
                "alias " <> name <> " with type parameters cannot be mapped",
              ))
          }
        None, Some(custom) -> record_type(path, custom, local)
        None, None ->
          Error(Unwritable("type " <> name <> " is not in " <> path))
      }
    }
  }
}

/// 構成子 1 つの、欄に全部名のある、型の引数の無い pub の record
fn record_type(
  path: String,
  custom: glance.CustomType,
  scope: Scope,
) -> Result(Resolved, Problem) {
  case custom {
    glance.CustomType(publicity: glance.Private, ..) ->
      Error(Unwritable(custom.name <> " is not pub"))
    glance.CustomType(opaque_: True, ..) ->
      Error(Unwritable(custom.name <> " is opaque"))
    glance.CustomType(parameters: [_, ..], ..) ->
      Error(Unwritable(custom.name <> " has type parameters"))
    glance.CustomType(variants: [variant], ..) -> {
      let fields =
        list.filter_map(variant.fields, fn(field) {
          case field {
            glance.LabelledVariantField(item: item, label: label) ->
              Ok(#(label, item))
            glance.UnlabelledVariantField(..) -> Error(Nil)
          }
        })
      case list.length(fields) == list.length(variant.fields) {
        True ->
          case variant.name == custom.name {
            True -> Ok(RecordType(path, variant.name, fields, scope))
            False ->
              Error(Unwritable(
                "the constructor name "
                <> variant.name
                <> " of "
                <> custom.name
                <> " differs from the type name",
              ))
          }
        False -> Error(Unwritable(custom.name <> " has unlabelled fields"))
      }
    }
    _ -> Error(Unwritable(custom.name <> " is a sum with 2 or more constructors"))
  }
}

/// 型の名の module。`module` は修飾の名(import の別名か道の末尾)、無ければ unqualified の import か record の module の中
fn lookup(
  scope: Scope,
  module: Option(String),
  name: String,
) -> Result(#(String, String), Nil) {
  case module {
    Some(qualifier) ->
      list.find_map(scope.imports, fn(item) {
        case import_alias(item) == qualifier {
          True -> Ok(#(item.module, name))
          False -> Error(Nil)
        }
      })
    None ->
      case
        list.find_map(scope.imports, fn(item) {
          list.find_map(item.unqualified_types, fn(type_) {
            case option.unwrap(type_.alias, type_.name) == name {
              True -> Ok(#(item.module, type_.name))
              False -> Error(Nil)
            }
          })
        })
      {
        Ok(found) -> Ok(found)
        Error(_) ->
          case name, scope.path {
            "Option", _ -> Ok(#("gleam/option", "Option"))
            _, Some(path) -> Ok(#(path, name))
            _, None -> Error(Nil)
          }
      }
  }
}

fn import_alias(item: glance.Import) -> String {
  case item.alias {
    Some(glance.Named(alias)) -> alias
    Some(glance.Discarded(alias)) -> "_" <> alias
    None ->
      case list.last(string.split(item.module, "/")) {
        Ok(last) -> last
        Error(_) -> item.module
      }
  }
}

/// 型の字(第 68 条の文言)
fn type_text(type_: glance.Type) -> String {
  case type_ {
    glance.NamedType(name: name, module: module, parameters: parameters, ..) ->
      option.unwrap(option.map(module, fn(module) { module <> "." }), "")
      <> name
      <> case parameters {
        [] -> ""
        _ -> "(" <> string.join(list.map(parameters, type_text), ", ") <> ")"
      }
    glance.TupleType(elements: elements, ..) ->
      "#(" <> string.join(list.map(elements, type_text), ", ") <> ")"
    glance.FunctionType(parameters: parameters, return: return, ..) ->
      "fn("
      <> string.join(list.map(parameters, type_text), ", ")
      <> ") -> "
      <> type_text(return)
    glance.VariableType(name: name, ..) -> name
    glance.HoleType(name: name, ..) -> name
  }
}

/// 列の値 `value`(JS の式)から Gleam の値を組む JS の式。codec の Entity の decoder と同じ写し。`where` は欄の名か組の
/// 位置(`#1`)── Option でない並びの要素の NULL を runtime の `n` が名指す(B1c)
fn js(copy: Copy, value: String, depth: Int, where: String) -> String {
  let next = "v" <> int.to_string(depth)
  case copy {
    Leaf("Int") | Leaf("Float") -> "Number(" <> value <> ")"
    Leaf("Bool") -> "Boolean(" <> value <> ")"
    Leaf("String") -> "String(" <> value <> ")"
    Leaf("Datetime") ->
      "c.checked(c.time.datetime(String(c.timeText(" <> value <> "))))"
    Leaf("Date") ->
      "c.checked(c.time.date(c.dateText(" <> value <> ").slice(0,10)))"
    Leaf("PartyId") -> "c.checked(c.party.parse(String(" <> value <> ")))"
    Leaf(_) -> "c.er.key(String(" <> value <> "))"
    ValueOf(name, True) -> "c.parse('" <> name <> "',Number(" <> value <> "))"
    ValueOf(name, False) -> "c.parse('" <> name <> "',String(" <> value <> "))"
    Optional(inner) ->
      "c.option("
      <> value
      <> ","
      <> next
      <> "=>"
      <> js(inner, next, depth + 1, where)
      <> ")"
    Listed(inner) -> {
      let element = case inner {
        Optional(_) -> next
        _ -> "n(" <> next <> ",'" <> where <> "[]')"
      }
      "c.toList((Array.isArray("
      <> value
      <> ")?"
      <> value
      <> ":typeof "
      <> value
      <> "==='string'?JSON.parse("
      <> value
      <> "):[]).map("
      <> next
      <> "=>"
      <> js(inner, element, depth + 1, where)
      <> "))"
    }
  }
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
  let #(code, quoted) = lex(string.to_graphemes(sql), [], [])
  let items = depths(code, 0, [])
  case after_word(items, "select", " ") {
    Error(_) -> Error(Nil)
    Ok(rest) -> {
      let listed = until_end(rest, [], "")
      let listed = drop_quantifier(listed)
      Ok(
        split_commas(listed, [], [])
        |> list.map(fn(part) {
          string.trim(string.concat(list.map(part, fn(item) { item.0 })))
        })
        |> list.filter(fn(text) { text != "" })
        |> list.map(column_of(_, quoted)),
      )
    }
  }
}

/// 注記と字を空白 1 つに替え、引用の名 `"…"` を `"<番号>"` に替えた字(名は `quoted` に順に)── 引用の名の中の空白・`,`・
/// `'`・`--` で列を割らない(B1a のゲート 2 の P1-3)。閉じない注記・字・引用は終わりまで外す
fn lex(
  chars: List(String),
  kept: List(String),
  quoted: List(String),
) -> #(List(String), List(String)) {
  case chars {
    [] -> #(list.reverse(kept), list.reverse(quoted))
    ["-", "-", ..rest] ->
      lex(
        list.drop_while(rest, fn(char) { char != "\n" && char != "\r\n" }),
        [" ", ..kept],
        quoted,
      )
    ["/", "*", ..rest] -> lex(block_comment(rest, 1), [" ", ..kept], quoted)
    // `E'…'` は `\'` で字が閉じない(B1b のゲート 2 の P1-3)
    [e, "'", ..rest] if e == "E" || e == "e" ->
      case kept {
        [before, ..] ->
          case word_char(before) || before == "." {
            True -> lex(literal(rest), ["'", "'", e, ..kept], quoted)
            False -> lex(escaped(rest), ["'", "'", ..kept], quoted)
          }
        [] -> lex(escaped(rest), ["'", "'", ..kept], quoted)
      }
    // 字は空の字 `''` 1 つに(列の数を変えない ── `SELECT 'a', 1` は 2 列。B1c)
    ["'", ..rest] -> lex(literal(rest), ["'", "'", ..kept], quoted)
    ["$", ..rest] ->
      case dollar_tag(rest, []) {
        Ok(#(tag, after)) ->
          case string.split_once(string.concat(after), "$" <> tag <> "$") {
            Ok(#(_, tail)) ->
              lex(string.to_graphemes(tail), ["'", "'", ..kept], quoted)
            Error(_) -> #(list.reverse([" ", ..kept]), list.reverse(quoted))
          }
        Error(_) -> lex(rest, ["$", ..kept], quoted)
      }
    ["\"", ..rest] -> {
      let #(name, after) = quoted_name(rest, [])
      let mark = "\"" <> int.to_string(list.length(quoted)) <> "\""
      lex(after, list.append(list.reverse(string.to_graphemes(mark)), kept), [
        name,
        ..quoted
      ])
    }
    [char, ..rest] -> lex(rest, [char, ..kept], quoted)
  }
}

/// `/* */` の後ろ(PostgreSQL の注記は入れ子になる)。注記と字の外し方は `manual_verb.code` と同じ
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
fn literal(chars: List(String)) -> List(String) {
  case chars {
    [] -> []
    ["'", "'", ..rest] -> literal(rest)
    ["'", ..rest] -> rest
    [_, ..rest] -> literal(rest)
  }
}

/// `E'…'` の後ろ(`\` の次の字と `''` は字の中)
fn escaped(chars: List(String)) -> List(String) {
  case chars {
    [] -> []
    ["\\", _, ..rest] -> escaped(rest)
    ["'", "'", ..rest] -> escaped(rest)
    ["'", ..rest] -> rest
    [_, ..rest] -> escaped(rest)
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

/// `"…"` の中身(`""` は名の中の `"`)と後ろ
fn quoted_name(
  chars: List(String),
  kept: List(String),
) -> #(String, List(String)) {
  case chars {
    [] -> #(string.concat(list.reverse(kept)), [])
    ["\"", "\"", ..rest] -> quoted_name(rest, ["\"", ..kept])
    ["\"", ..rest] -> #(string.concat(list.reverse(kept)), rest)
    [char, ..rest] -> quoted_name(rest, [char, ..kept])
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

/// SELECT の列の並びの終わり(深さ 0 の FROM ほかの語か `;`)まで。`last` は直前の深さ 0 の語か記号 ── `IS [NOT] DISTINCT
/// FROM` の FROM では終わらない(B1a のゲート 2 の P1-3)。`SELECT DISTINCT * FROM` は `*` が挟まるので終わる
fn until_end(
  items: List(#(String, Int)),
  kept: List(#(String, Int)),
  last: String,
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
          case
            list.contains(ends, found)
            && !{ found == "from" && last == "distinct" }
          {
            True -> list.reverse(kept)
            False -> until_end(rest, [item, ..kept], found)
          }
        Error(_) -> {
          let last = case
            item.1 == 0 && !is_space(item.0) && !word_char(item.0)
          {
            True -> item.0
            False -> last
          }
          until_end(rest, [item, ..kept], last)
        }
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

/// 1 列の名。`… AS 名`、`[t.]列`、`[t.]列::型`(`::double precision` ほか空白を含む型も)、`CAST([t.]列 AS 型)`、
/// `式 名`(AS の無い別名 ── 式の終わりの後の名)。ほかは名が分からない式。`quoted` は引用の名(`lex`)
fn column_of(text: String, quoted: List(String)) -> Column {
  let tokens = joined_types(top_tokens(text), [])
  let count = list.length(tokens)
  case
    text == "*"
    || string.ends_with(text, ".*")
    && reference(string.drop_end(text, 2))
  {
    True -> Star
    False ->
      case tokens, list.drop(tokens, int.max(count - 2, 0)) {
        [single], _ ->
          case expression_name(single, quoted) {
            Some(name) -> Named(name)
            None -> Unnamed(text)
          }
        [_, _, ..], [before, name] ->
          // `'字' AS 名` は `lex` が字を外すので `AS 名` の 2 塊になる
          case string.lowercase(before) == "as" {
            True ->
              case identifier(name) {
                True -> Named(unquote(name, quoted))
                False -> Unnamed(text)
              }
            False ->
              case
                identifier(name)
                && !list.contains(not_labels, string.lowercase(name))
                && !operator(before)
              {
                True -> Named(unquote(name, quoted))
                False -> Unnamed(text)
              }
          }
        _, _ -> Unnamed(text)
      }
  }
}

/// 名が付く式:`[t.]列`、`式::型`(式が名を持てばその名)、`CAST(式 AS 型)`
fn expression_name(token: String, quoted: List(String)) -> Option(String) {
  case reference(token) {
    True -> Some(last_part(token, quoted))
    False ->
      case string.lowercase(token), string.ends_with(token, ")") {
        "cast(" <> _, True -> {
          let inner = string.drop_end(string.drop_start(token, 5), 1)
          case
            list.split_while(top_tokens(inner), fn(part) {
              string.lowercase(part) != "as"
            })
          {
            // split_while の後ろの頭は AS
            #([single], [_, _, ..]) -> expression_name(single, quoted)
            _ -> None
          }
        }
        _, _ ->
          case top_split(token, "::") {
            Ok(left) -> expression_name(left, quoted)
            Error(_) -> None
          }
      }
  }
}

/// 深さ 0 の最初の `sep` の前
fn top_split(text: String, sep: String) -> Result(String, Nil) {
  let items = depths(string.to_graphemes(text), 0, [])
  find_top(items, sep, [])
}

fn find_top(
  items: List(#(String, Int)),
  sep: String,
  kept: List(String),
) -> Result(String, Nil) {
  case items {
    [] -> Error(Nil)
    [#(char, 0), ..rest] -> {
      let ahead =
        string.concat(
          list.map(list.take(items, string.length(sep)), fn(item) { item.0 }),
        )
      case ahead == sep && kept != [] {
        True -> Ok(string.concat(list.reverse(kept)))
        False -> find_top(rest, sep, [char, ..kept])
      }
    }
    [#(char, _), ..rest] -> find_top(rest, sep, [char, ..kept])
  }
}

/// `::` の後ろの空白を含む型(`double precision`・`timestamp [(n)] with[out] time zone`・`character varying`・
/// `char varying`・`national character varying`・`interval second`・`interval day to second` ほか)を 1 つの塊へ
fn joined_types(tokens: List(String), kept: List(String)) -> List(String) {
  case tokens {
    [] -> list.reverse(kept)
    [token, ..rest] ->
      case string.contains(token, "::") {
        False -> joined_types(rest, [token, ..kept])
        True -> {
          let type_ = case
            list.last(string.split(string.lowercase(token), "::"))
          {
            Ok(last) -> last
            Error(_) -> ""
          }
          let base = case string.split_once(type_, "(") {
            Ok(#(head, _)) -> head
            Error(_) -> type_
          }
          let words = list.map(rest, string.lowercase)
          let take = case base, words {
            "double", ["precision" <> _, ..] -> 1
            "timestamp", ["with", "time", "zone" <> _, ..]
            | "timestamp", ["without", "time", "zone" <> _, ..]
            | "time", ["with", "time", "zone" <> _, ..]
            | "time", ["without", "time", "zone" <> _, ..]
            -> 3
            "national", [_, "varying" <> _, ..] -> 2
            "character", ["varying" <> _, ..]
            | "char", ["varying" <> _, ..]
            | "bit", ["varying" <> _, ..]
            | "national", [_, ..]
            -> 1
            "interval", [field, "to", last, ..] ->
              case interval_field(field) && interval_field(last) {
                True -> 3
                False -> 0
              }
            "interval", [field, ..] ->
              case interval_field(field) {
                True -> 1
                False -> 0
              }
            _, _ -> 0
          }
          joined_types(list.drop(rest, take), [
            string.concat([token, ..list.take(rest, take)]),
            ..kept
          ])
        }
      }
  }
}

/// `interval` の後ろの欄の語(`second(3)` も)
fn interval_field(word: String) -> Bool {
  let base = case string.split_once(word, "(") {
    Ok(#(head, _)) -> head
    Error(_) -> word
  }
  list.contains(["year", "month", "day", "hour", "minute", "second"], base)
}

/// AS の無い別名の前の塊が式の途中(演算子か、後ろに式が続く語)か
fn operator(token: String) -> Bool {
  list.contains(operator_words, string.lowercase(token))
  || case string.last(token) {
    Ok(char) -> string.contains("+-*/<>=~!@#%^&|`?", char)
    Error(_) -> False
  }
}

const operator_words = [
  "and", "or", "not", "is", "isnull", "notnull", "like", "ilike", "in",
  "between", "similar", "to", "escape", "distinct", "from", "any", "all", "some",
  "as", "when", "then", "else", "case", "collate", "at", "time", "zone", "with",
  "without", "over", "filter", "within", "by", "partition", "order", "asc",
  "desc", "nulls", "symmetric", "overlaps", "exists", "array", "interval",
  "date", "timestamp", "row", "operator", "unique", "select",
]

/// AS の無い別名にならない語
const not_labels = [
  "null", "true", "false", "end", "and", "or", "not", "is", "as", "in", "like",
  "ilike", "between", "current_date", "current_time", "current_timestamp",
  "localtime", "localtimestamp", "current_user", "session_user", "user",
  "default", "unknown", "zone", "time", "asc", "desc", "from", "isnull",
  "notnull",
]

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

/// 名の字。引用の名は `lex` が覚えた中身、引用の無い名は小文字
fn unquote(name: String, quoted: List(String)) -> String {
  case string.starts_with(name, "\"") {
    True -> {
      let inner = string.drop_end(string.drop_start(name, 1), 1)
      case int.parse(inner) {
        Ok(index) ->
          case list.drop(quoted, index) {
            [found, ..] -> found
            [] -> inner
          }
        Error(_) -> inner
      }
    }
    False -> string.lowercase(name)
  }
}

fn last_part(text: String, quoted: List(String)) -> String {
  case list.last(string.split(text, ".")) {
    Ok(name) -> unquote(name, quoted)
    Error(_) -> unquote(text, quoted)
  }
}

// ── 第 68 条 ────────────────────────────────────────────────────────────────

/// 口の中で使う名と Gleam の予約語(口の名・引数の名に使うと口が壊れる)
const reserved = [
  "ctx", "query", "step", "then", "as", "assert", "auto", "case", "const",
  "delegate", "derive", "echo", "else", "fn", "if", "implement", "import", "let",
  "macro", "opaque", "panic", "pub", "test", "todo", "type", "use",
]

/// 第 68 条の行。`app_queries` は app の `db/queries/**`(道は `.sql` 無し)、`keyed` は生成の key の在る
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
      "reads Read(service: \""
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
              <> " names a Service that is not declared — write service as the name of a module in src/service/",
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
                  label
                  <> " has the same name as a query of the Service — a read name is unique within its Service",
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
              <> " appears twice in the Service's reads (including ManualRead) — a read name is unique within its Service",
            ),
          ]
          False -> []
        },
        case usable(read.query) {
          True -> []
          False -> [
            conflict(
              label
              <> ": the query cannot be a read name — use a Gleam name of lower-case letters, digits and _ that is not a Gleam keyword, ctx, query, step or then",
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
                <> ": the args name "
                <> arg.0
                <> " cannot be used — use a Gleam name of lower-case letters, digits and _, once per read, that is not a Gleam keyword, ctx, query, step or then",
              ))
          }
        })
          |> list.unique,
        case known, sql {
          True, Error(_) -> [
            Note(
              class: stop.Missing,
              text: located(
                label
                <> " has no SQL: "
                <> place
                <> " — write a statement with holes from $1 in the order of args that SELECTs "
                <> case returns_of(app, read) {
                  Rows(..) | Unimported(..) -> "the columns of the Entity's fields"
                  _ -> "the columns of returns"
                },
              ),
            ),
          ]
          True, Ok(text) ->
            list.append(
              foreign(label, read, text),
              case manual_verb.placeholders(text) > list.length(read.args) {
                True -> [
                  conflict(
                    label
                    <> ": "
                    <> place
                    <> " uses $"
                    <> int.to_string(manual_verb.placeholders(text))
                    <> " — the holes of a read follow the order of args ("
                    <> int.to_string(list.length(read.args))
                    <> " of them)",
                  ),
                ]
                False -> []
              },
            )
          False, _ -> []
        },
      ])
    let typed = case returns_of(app, read) {
      Typed(_, inner) ->
        case target(app, units, read, inner) {
          Error(Unwritable(reason)) -> [
            conflict(
              label
              <> ": returns \""
              <> read.returns
              <> "\" cannot be mapped from its type: "
              <> reason
              <> " — "
              <> back(app, read),
            ),
          ]
          Ok(RecordOf(path, name, fields)) -> {
            let owner = "record " <> path <> "." <> name
            let unwritten =
              list.filter_map(fields, fn(field) {
                case field.1 {
                  Ok(_) -> Error(Nil)
                  Error(text) ->
                    Ok(conflict(
                      label
                      <> ": in returns, the type "
                      <> text
                      <> " of field "
                      <> field.0
                      <> " of "
                      <> owner
                      <> " cannot be mapped (mapped are value types, yumemi time and party, Key(<Entity>), and their Option(…), List(…) and Option(List(…)); nested records, sums, tuples and Entities are not) — "
                      <> back(app, read),
                    ))
                }
              })
            case unwritten, sql {
              [], Ok(text) ->
                compare(
                  label,
                  place,
                  owner,
                  "the record's field name",
                  back(app, read),
                  text,
                  list.map(fields, fn(field) { #(field.0, field.0) }),
                )
              _, _ -> unwritten
            }
          }
          Ok(TupleOf(elements)) -> {
            let unwritten =
              list.index_map(elements, fn(element, index) { #(index, element) })
              |> list.filter_map(fn(pair) {
                case pair.1 {
                  Ok(_) -> Error(Nil)
                  Error(#(text, reason)) ->
                    Ok(conflict(
                      label
                      <> ": in returns, the type "
                      <> text
                      <> " of tuple field "
                      <> int.to_string(pair.0 + 1)
                      <> " cannot be mapped: "
                      <> reason
                      <> " (mapped are value types, yumemi time and party, Key(<Entity>), and their Option(…), List(…) and Option(List(…)); nested tuples, records, sums and Entities are not) — "
                      <> back(app, read),
                    ))
                }
              })
            case unwritten, sql {
              [], Ok(text) ->
                positions(label, place, read, list.length(elements), text, app)
              _, _ -> unwritten
            }
          }
          Ok(Single(_)) ->
            case sql {
              Ok(text) ->
                case select_columns(text) {
                  Ok([_, _, ..] as columns) ->
                    case list.contains(columns, Star) {
                      True -> []
                      False -> [
                        conflict(
                          label
                          <> ": "
                          <> place
                          <> " SELECTs "
                          <> int.to_string(list.length(columns))
                          <> " columns — value type returns \""
                          <> read.returns
                          <> "\" is mapped from one column; use one column, or "
                          <> back(app, read),
                        ),
                      ]
                    }
                  _ -> []
                }
              Error(_) -> []
            }
        }
      Unimported(entity, written) -> [
        conflict(
          label
          <> ": the module of "
          <> written
          <> " in returns is not in imports — write \""
          <> layout.real_of(app.moved, "entity/" <> entity.module)
          <> "\" in imports",
        ),
      ]
      Rows(entity, _) ->
        list.flatten([
          case codec.decodable(app, units, entity) {
            True -> []
            False -> [
              conflict(
                label
                <> ": the decoder of Entity "
                <> entity.type_name
                <> " cannot be derived from the declarations (named at the top of codec.mjs) — declare decode_"
                <> entity.module
                <> " in hooks, or "
                <> back(app, read),
              ),
            ]
          },
          case sql, codec.read_columns(app, entity) {
            Ok(text), Some(expected) ->
              compare(
                label,
                place,
                "Entity " <> entity.type_name,
                "the Entity's field column",
                back(app, read),
                text,
                expected,
              )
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
    <> ": the type \""
    <> arg.1
    <> "\" of args "
    <> arg.0
    <> " is not in the type table — types you can write: "
    <> manual_verb.type_names(app, keyed)
    <> " (yumemi.At and yumemi.NewKey cannot be written in a read)",
  )
}

/// 組の読みの SELECT の列(B1c)。列の数が字から分かれば組の大きさと突き合わせ、列の名が重なれば止める ── 行は列の名を
/// 鍵にした object で来るので、同じ名の列は 1 つに潰れ、位置がずれる。`*` の在る SELECT は runtime が列の数を見る。
/// 数字だけの列の名(`AS "2"`)も止める ── JS の object は数字の鍵を数の順に先へ並べ替えるので、型が同じ欄どうしなら
/// 値が黙って入れ替わる(B1c のゲート 2 の P1-2)
fn positions(
  label: String,
  place: String,
  read: model.Read,
  size: Int,
  sql: String,
  app: App,
) -> List(Note) {
  case select_columns(sql) {
    Error(_) -> []
    Ok(columns) ->
      case list.filter_map(columns, digit_name) {
        [_, ..] as digits -> [
          conflict(
            label
            <> ": column names "
            <> string.join(digits, ", ")
            <> " in the SELECT of "
            <> place
            <> " are only digits — a row object reorders digit keys by number, so mapping by column position shifts the fields; add `AS <a name starting with a letter>`, or "
            <> back(app, read),
          ),
        ]
        [] -> sized(label, place, read, size, columns, app)
      }
  }
}

fn digit_name(column: Column) -> Result(String, Nil) {
  case column {
    Named(name) ->
      case
        name != ""
        && list.all(string.to_graphemes(name), fn(char) {
          string.contains("0123456789", char)
        })
      {
        True -> Ok(name)
        False -> Error(Nil)
      }
    _ -> Error(Nil)
  }
}

fn sized(
  label: String,
  place: String,
  read: model.Read,
  size: Int,
  columns: List(Column),
  app: App,
) -> List(Note) {
  case list.contains(columns, Star), list.length(columns) == size {
    True, _ -> []
    False, False -> [
      conflict(
        label
        <> ": "
        <> place
        <> " SELECTs "
        <> int.to_string(list.length(columns))
        <> " columns — tuple returns \""
        <> read.returns
        <> "\" maps "
        <> int.to_string(size)
        <> " fields by column position; match the number of columns, or "
        <> back(app, read),
      ),
    ]
    False, True -> {
      let names = list.filter_map(columns, row_name)
      case
        list.filter(list.unique(names), fn(name) {
          list.count(names, fn(other) { other == name }) > 1
        })
      {
        [] -> []
        twice -> [
          conflict(
            label
            <> ": column names "
            <> string.join(twice, ", ")
            <> " in the SELECT of "
            <> place
            <> " overlap — rows are looked up by column name, so columns with the same name collapse into one; add `AS <another name>`, or "
            <> back(app, read),
          ),
        ]
      }
    }
  }
}

/// PostgreSQL が列に付ける名(近似):名の在る列はその名、名の無い式は関数の名(後ろは `FILTER (…)`・`OVER …`・
/// `WITHIN GROUP (…)` だけ)・`CASE … END` の `case`・`ARRAY` の `array`・型の付いた字の型の名、字・数と演算の式は
/// `?column?`。名が字から決まらない式は見ない(Error)── `::型` の式・括弧で始まる式(副問い合わせ)・`CAST`・関数の後ろの
/// 演算・語の後ろの括弧(`EXISTS (…)`)・`COLLATE`・`AT TIME ZONE`・`x[1]`・語の後ろの字。見落としは runtime の `width` が拾う
fn row_name(column: Column) -> Result(String, Nil) {
  case column {
    Named(name) -> Ok(name)
    Star -> Error(Nil)
    Unnamed(text) ->
      case top_split(text, "::"), top_tokens(text) {
        Ok(_), _ -> Error(Nil)
        _, [first, "''"] if first != "''" -> Ok(string.lowercase(first))
        _, [first, ..rest] -> {
          let lower = string.lowercase(first)
          let words = list.map(rest, string.lowercase)
          case string.split_once(lower, "(") {
            Ok(#("", _)) | Ok(#("cast", _)) -> Error(Nil)
            Ok(#(head, _)) ->
              case
                reference(head)
                && {
                  string.ends_with(lower, ")") || string.ends_with(lower, "]")
                }
                && call_tail(words)
              {
                True -> Ok(last_part(head, []))
                False -> Error(Nil)
              }
            Error(_) ->
              case lower, words {
                "case", _ ->
                  case list.last(words) {
                    Ok("end") -> Ok("case")
                    _ -> Error(Nil)
                  }
                "array", ["(" <> _] | "array", ["[" <> _] -> Ok("array")
                "array[" <> _, [] -> Ok("array")
                _, [] ->
                  case string.first(lower) {
                    Ok(char) ->
                      case string.contains("0123456789'.-+$~!@", char) {
                        True -> Ok("?column?")
                        False -> Error(Nil)
                      }
                    Error(_) -> Error(Nil)
                  }
                _, ["(" <> _, ..] -> Error(Nil)
                _, _ ->
                  case
                    list.contains(words, "collate")
                    || list.contains(words, "at")
                    || typed_literal([lower, ..words])
                  {
                    True -> Error(Nil)
                    False -> Ok("?column?")
                  }
              }
          }
        }
        _, [] -> Error(Nil)
      }
  }
}

/// 関数の呼びの後ろに続いてよい塊(`FILTER (…)`・`OVER w`・`OVER (…)`・`WITHIN GROUP (…)`)。ほか(演算・`IS`・
/// `COLLATE`・`AT TIME ZONE` ほか)が続けば、列の名は関数の名でない
fn call_tail(words: List(String)) -> Bool {
  case words {
    [] -> True
    ["filter", "(" <> _, ..rest] | ["over", "(" <> _, ..rest] -> call_tail(rest)
    ["within", "group", "(" <> _, ..rest] -> call_tail(rest)
    ["over", name, ..rest] ->
      identifier(name) && !operator(name) && call_tail(rest)
    _ -> False
  }
}

/// 語の後ろに字が続く(`interval '1' day`・`timestamp with time zone '…'`・`LIKE '…'`)── 型の付いた字は名が型から決まり、
/// 演算の語と字からは見分けない
fn typed_literal(words: List(String)) -> Bool {
  case words {
    [word, "''", ..rest] -> identifier(word) || typed_literal(["''", ..rest])
    [_, ..rest] -> typed_literal(rest)
    [] -> False
  }
}

/// SELECT の列と、写しが読む列(Entity の欄の列・record の欄の名)の突き合わせ。`*` の在る SELECT は runtime が見る。
/// `owner` は「Entity Note」「record <module>.<名>」、`hint` は名の無い式に付ける `AS` の名の言い方
fn compare(
  label: String,
  place: String,
  owner: String,
  hint: String,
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
                <> ": the names of columns "
                <> string.join(
                  list.map(unnamed, fn(text) { "`" <> text <> "`" }),
                  ", ",
                )
                <> " in the SELECT of "
                <> place
                <> " cannot be told from the text — add `AS <"
                <> hint
                <> ">`",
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
                      <> ": the SELECT of "
                      <> place
                      <> " lacks columns for the fields of "
                      <> owner
                      <> ": "
                      <> string.join(
                        list.map(missing, fn(pair) {
                          case pair.0 == pair.1 {
                            True -> pair.1
                            False -> pair.1 <> " (field " <> pair.0 <> ")"
                          }
                        }),
                        ", ",
                      )
                      <> " — add the columns, or "
                      <> back,
                    ),
                  ]
                },
                case extra {
                  [] -> []
                  _ -> [
                    conflict(
                      label
                      <> ": the SELECT of "
                      <> place
                      <> " has columns that are not fields of "
                      <> owner
                      <> ": "
                      <> string.join(extra, ", ")
                      <> " — remove the columns, or "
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
  let option = case needs_option(app, read) {
    True -> [#("gleam/option", "Option")]
    False -> []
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
  "move the mapping to ★ with a one-line rewrite: server.ManualRead(service: \""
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
  <> "\") (add Hook(name: \""
  <> hook
  <> "\", …) to hooks and write it in ★)"
}

/// import の行の中身(`<module>[.{…}][ as <名>]`)を、module と入る名(別名か道の末尾)の組ごとに 1 行へ(最初に出た順、
/// 名は和)。同じ module を同じ名で 2 度入れると Gleam の build が落ちるが、別名の違う 2 行は警告で通るので束ねない
/// (束ねると片方の名が消える)。`{…}` の中の `as`(`type Note as N`)は名の側に残す。`emit/reads` の口の import の束ねも引く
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
  let bound = fn(item: #(String, List(String), List(String))) {
    case item.2, list.last(string.split(item.0, "/")) {
      [alias, ..], _ -> #(item.0, alias)
      [], Ok(last) -> #(item.0, last)
      [], Error(_) -> #(item.0, item.0)
    }
  }
  parsed
  |> list.map(bound)
  |> list.unique
  |> list.map(fn(key) {
    let module = key.0
    let same = list.filter(parsed, fn(item) { bound(item) == key })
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
        <> ": the query points at the root statement (db/queries/"
        <> read.service
        <> "/root.sql) — write the read's statement in another file",
      ),
    ]
    False, True -> [
      conflict(
        label
        <> ": the query points at generated SQL (the first line of db/queries/"
        <> read.service
        <> "/"
        <> read.query
        <> ".sql is -- GENERATED) — the generator rewrites generated SQL; write it in a ★ file",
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
  Note(class: stop.Conflict, text: located(text))
}

/// 止めの字:条を「なぜ」の後ろ、直し方(` — ` の後)の前に置く
fn located(text: String) -> String {
  "server.gleam: "
  <> case string.split_once(text, " — ") {
    Ok(#(why, fix)) -> why <> " (article 68) — " <> fix
    Error(_) -> text <> " (article 68)"
  }
}
