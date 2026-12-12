//// 0.17.0:Service と Entity の置き場。`src/service/**`・`src/entity/**` の外(ドメインの dir、`article.gleam` +
//// `article/publish.gleam`)に置いた Service と Entity を中身で見分け、読んだ直後に「内の鍵」(`service/<名>`・
//// `entity/<名>`、旧い並びの道と同じ形)へ写す。生成器の中は鍵で回り、書き出す生成物の中で module の在処を指す
//// 字だけを出口(`relocate`)で本当の道へ戻す。旧い並びだけの app では写しも戻しも空になる。
////
//// | 置き場 | Service | Entity |
//// |---|---|---|
//// | `service/**` | 全部(今と同じ) | ── |
//// | `entity/**` | ── | 全部(今と同じ) |
//// | それ以外(予約を除く) | `pub const service` の注釈が `Service(…)` | `pub fn key` か `pub fn path_key` の第 1 引数がその module の型 |
////
//// 名は旧い並びなら道の最後の 1 節(今の式)、新しい並びの Service は道の `/` を `_`、新しい並びの Entity は
//// src 直下だけに置けて道がそのまま名。
////
//// | 条 | 当たる形 | exit |
//// |---|---|---|
//// | 第 87 条 | 1 つの module が Service と Entity の両方の印を持つ。予約の道が印を持つ | 4 |
//// | 第 88 条 | `entity/` の外で `/` を含む道が Entity の印を持つ | 4 |
//// | 第 89 条 | 2 つの道が同じ Service の名、または同じ Entity の名になる(どちらかが新しい並び) | 4 |
//// | 第 90 条 | Entity でも Service でもない module が `/` を含む道で `collection`・`manual_verbs`・`handwritten_verbs` を持つ | 4 |

import glance
import gleam/list
import gleam/option.{None, Some}
import gleam/result
import gleam/string
import yumemi/gen/emit/types
import yumemi/gen/glance_util as g
import yumemi/gen/model
import yumemi/gen/source.{type Unit, Unit}
import yumemi/gen/stop.{type Note, Note}

pub type Kind {
  ServiceUnit(name: String)
  EntityUnit(name: String)
  Other
}

/// 鍵 -> 本当の道。鍵と道が同じもの(旧い並び)は入れない
pub type Layout {
  Layout(moved: List(#(String, String)))
}

/// 見分けた 1 つの unit。`key` は内の鍵(Service・Entity でなければ道のまま)
type Seen {
  Seen(path: String, kind: Kind, key: String)
}

/// `source.load` に `classify` を通したもの。test が `reader.read` を直に呼ぶ形のため
pub fn load(app_dir: String) -> Result(#(List(Unit), Layout), LoadError) {
  use units <- result.try(
    source.load(app_dir) |> result.map_error(SourceFailed),
  )
  classify(units) |> result.map_error(Classified)
}

pub type LoadError {
  SourceFailed(source.Error)
  Classified(Note)
}

/// 全 unit を見分け、Service と Entity を鍵へ写す。第 87〜90 条に当たれば、当たった全部を 1 つの Note に並べる
pub fn classify(units: List(Unit)) -> Result(#(List(Unit), Layout), Note) {
  let seen = list.map(units, see)
  let problems =
    list.flatten([
      list.flat_map(units, mark_problems),
      name_problems(seen),
      list.flat_map(units, outer_problems(_, seen)),
    ])
  case problems {
    [_, ..] ->
      Error(Note(class: stop.Conflict, text: string.join(problems, "\n")))
    [] -> {
      let moved =
        list.filter_map(seen, fn(item) {
          case item.key == item.path {
            True -> Error(Nil)
            False -> Ok(#(item.key, item.path))
          }
        })
      let layout = Layout(moved: moved)
      let units =
        list.map(units, fn(unit) {
          let unit = Unit(..unit, module: key_imports(unit.module, moved))
          case list.find(moved, fn(pair) { pair.1 == unit.path }) {
            Ok(#(key, _)) -> Unit(..unit, path: key)
            Error(_) -> unit
          }
        })
      Ok(#(units, layout))
    }
  }
}

/// 鍵の本当の道。動いていなければ鍵をそのまま返す
pub fn real(layout: Layout, key: String) -> String {
  real_of(layout.moved, key)
}

pub fn real_of(moved: List(#(String, String)), key: String) -> String {
  list.key_find(moved, key) |> result.unwrap(key)
}

/// import の module が動いた module の本当の道なら鍵へ替える。鍵の最後の節が本当の道の最後の節と違い、別名が
/// 無ければ別名に本当の道の最後の節を入れて修飾の名を保つ。glance の積んだ順はそのまま
pub fn key_imports(
  module: glance.Module,
  moved: List(#(String, String)),
) -> glance.Module {
  case moved {
    [] -> module
    _ ->
      glance.Module(
        ..module,
        imports: list.map(module.imports, fn(definition) {
          glance.Definition(
            ..definition,
            definition: key_import(definition.definition, moved),
          )
        }),
      )
  }
}

pub fn key_import(
  item: glance.Import,
  moved: List(#(String, String)),
) -> glance.Import {
  case list.find(moved, fn(pair) { pair.1 == item.module }) {
    Error(_) -> item
    Ok(#(key, path)) -> {
      let alias = case item.alias, last(key) == last(path) {
        None, False -> Some(glance.Named(last(path)))
        alias, _ -> alias
      }
      glance.Import(..item, module: key, alias: alias)
    }
  }
}

/// `server.gleam` の `Read`・`ManualRead` の `imports`(手書きの import の字)も鍵へ写す。生成器は宣言の import と自分の
/// import を module の字で束ねる(`emit/reads` の `merge`)ので、本当の道のまま残すと同じ module を 2 度入れる
pub fn key_reads(app: model.App) -> model.App {
  case app.moved {
    [] -> app
    moved ->
      model.App(
        ..app,
        server: model.Server(
          ..app.server,
          reads: list.map(app.server.reads, fn(read) {
            model.ManualRead(
              ..read,
              imports: list.map(read.imports, key_import_text(_, moved)),
            )
          }),
          generated_reads: list.map(app.server.generated_reads, fn(read) {
            model.Read(
              ..read,
              imports: list.map(read.imports, key_import_text(_, moved)),
            )
          }),
        ),
      )
  }
}

/// import の字(`import` の後、`note`・`note.{type Note}`・`article/read as r`)の module を鍵へ。規則は `key_import` と同じ
pub fn key_import_text(line: String, moved: List(#(String, String))) -> String {
  let #(module, rest) = split_module(string.to_graphemes(line), "")
  case list.find(moved, fn(pair) { pair.1 == module }) {
    Error(_) -> line
    Ok(#(key, path)) ->
      case last(key) == last(path) || string.contains(rest, " as ") {
        True -> key <> rest
        False -> key <> rest <> " as " <> last(path)
      }
  }
}

fn split_module(chars: List(String), acc: String) -> #(String, String) {
  case chars {
    [] -> #(acc, "")
    [char, ..rest] ->
      case char == "." || char == " " || char == "\t" {
        True -> #(acc, string.concat(chars))
        False -> split_module(rest, acc <> char)
      }
  }
}

/// unit の種(§2)。予約の道と両方の印は `Other`(止めは `mark_problems`)
pub fn kind(unit: Unit) -> Kind {
  see(unit).kind
}

fn see(unit: Unit) -> Seen {
  let path = unit.path
  case
    string.starts_with(path, "service/"),
    string.starts_with(path, "entity/")
  {
    True, _ -> Seen(path, ServiceUnit(last(path)), path)
    _, True -> Seen(path, EntityUnit(last(path)), path)
    False, False ->
      case reserved(path) {
        True -> Seen(path, Other, path)
        False -> {
          let module = g.in_order(unit.module)
          case service_mark(module), entity_mark(module) {
            True, False -> {
              let name = string.replace(path, "/", "_")
              Seen(path, ServiceUnit(name), "service/" <> name)
            }
            False, True ->
              case string.contains(path, "/") {
                True -> Seen(path, Other, path)
                False -> Seen(path, EntityUnit(path), "entity/" <> path)
              }
            _, _ -> Seen(path, Other, path)
          }
        }
      }
  }
}

const reserved_paths = [
  "types", "server", "entry", "layout", "style", "failure", "shell", "gate",
]

const reserved_heads = ["gen/", "pages/", "blocks/", "components/"]

fn reserved(path: String) -> Bool {
  list.contains(reserved_paths, path)
  || list.any(reserved_heads, string.starts_with(path, _))
}

/// `pub const service` の注釈が `Service(…)`(修飾は問わない)
fn service_mark(module: glance.Module) -> Bool {
  case g.find_constant(module, "service") {
    Some(glance.Constant(
      publicity: glance.Public,
      annotation: Some(glance.NamedType(name: "Service", ..)),
      ..,
    )) -> True
    _ -> False
  }
}

/// `pub fn key` か `pub fn path_key` の第 1 引数の注釈が修飾の無い型で、その名の custom type が同じ module に在る
fn entity_mark(module: glance.Module) -> Bool {
  list.any(["key", "path_key"], fn(name) {
    case g.find_function(module, name) {
      Some(glance.Function(
        publicity: glance.Public,
        parameters: [
          glance.FunctionParameter(
            type_: Some(glance.NamedType(name: type_name, module: None, ..)),
            ..,
          ),
          ..
        ],
        ..,
      )) -> g.find_custom_type(module, type_name) != None
      _ -> False
    }
  })
}

/// 第 87 条・第 88 条
fn mark_problems(unit: Unit) -> List(String) {
  let path = unit.path
  case
    string.starts_with(path, "service/") || string.starts_with(path, "entity/")
  {
    True -> []
    False -> {
      let module = g.in_order(unit.module)
      let marks =
        list.flatten([
          case service_mark(module) {
            True -> ["a Service mark (pub const service: Service(…))"]
            False -> []
          },
          case entity_mark(module) {
            True -> [
              "an Entity mark (the first argument of pub fn key / path_key is a type of this module)",
            ]
            False -> []
          },
        ])
      case reserved(path), marks {
        _, [] -> []
        True, _ -> [
          "src/"
          <> path
          <> ".gleam: a module on a reserved path has "
          <> string.join(marks, " and ")
          <> " (article 87) — put Services and Entities outside the reserved paths (types, server, entry, layout, style, failure, shell, gate, and under gen/, pages/, blocks/ and components/)",
        ]
        False, [_, _] -> [
          "src/"
          <> path
          <> ".gleam: one module has both "
          <> string.join(marks, " and ")
          <> " (article 87) — put the Service and the Entity in separate modules",
        ]
        False, [_] ->
          case entity_mark(module) && string.contains(path, "/") {
            True -> [
              "src/"
              <> path
              <> ".gleam: has "
              <> string.join(marks, "")
              <> " but is not directly under src (article 88) — put an Entity directly under src or in src/entity/",
            ]
            False -> []
          }
        False, _ -> []
      }
    }
  }
}

/// 第 89 条。2 つの道が同じ名になり、どちらかが新しい並び(旧い並びどうしは今と同じに扱う)
fn name_problems(seen: List(Seen)) -> List(String) {
  let services =
    list.filter_map(seen, fn(item) {
      case item.kind {
        ServiceUnit(name) -> Ok(#(name, item))
        _ -> Error(Nil)
      }
    })
  let entities =
    list.filter_map(seen, fn(item) {
      case item.kind {
        EntityUnit(name) -> Ok(#(name, item))
        _ -> Error(Nil)
      }
    })
  list.append(clashes(services, "Service"), clashes(entities, "Entity"))
}

fn clashes(named: List(#(String, Seen)), what: String) -> List(String) {
  named
  |> list.map(fn(pair) { pair.0 })
  |> list.unique
  |> list.filter_map(fn(name) {
    let same =
      list.filter_map(named, fn(pair) {
        case pair.0 == name {
          True -> Ok(pair.1)
          False -> Error(Nil)
        }
      })
    case same, list.any(same, fn(item) { item.key != item.path }) {
      [_, _, ..], True ->
        Ok(
          what
          <> " name "
          <> name
          <> " is given by two or more paths: "
          <> string.join(
            list.map(same, fn(item) { "src/" <> item.path <> ".gleam" }),
            ", ",
          )
          <> " (article 89) — move one of the modules",
        )
      _, _ -> Error(Nil)
    }
  })
}

/// 第 90 条
fn outer_problems(unit: Unit, seen: List(Seen)) -> List(String) {
  let path = unit.path
  let other = case list.find(seen, fn(item) { item.path == path }) {
    Ok(Seen(kind: Other, ..)) -> True
    _ -> False
  }
  case
    other
    && string.contains(path, "/")
    && !reserved(path)
    && !string.starts_with(path, "service/")
    && !string.starts_with(path, "entity/")
  {
    False -> []
    True -> {
      let module = g.in_order(unit.module)
      let found =
        list.filter(
          ["collection", "manual_verbs", "handwritten_verbs"],
          fn(name) {
            case g.find_constant(module, name) {
              Some(glance.Constant(publicity: glance.Public, ..)) -> True
              _ -> False
            }
          },
        )
      case found {
        [] -> []
        _ -> [
          "src/"
          <> path
          <> ".gleam: a module that is neither an Entity nor a Service has pub const "
          <> string.join(found, ", ")
          <> " but is not directly under src (article 90) — put it directly under src",
        ]
      }
    }
  }
}

/// 印の取りこぼしの警告(exit 0)。`service/`・`entity/` と予約の道の外で `pub const effect` を持つのに Service の印が
/// 無い module は、普通の module として読んだことを名指す(`pub const service` の注釈が無い・型の別名で書いたもの)。
/// `classify` の後の units に掛ける(移したものは鍵の道なので当たらない)。当たる module が無い app は 1 行も出さない
pub fn unmarked_notes(units: List(Unit)) -> List(Note) {
  list.filter_map(units, fn(unit) {
    let path = unit.path
    let outside =
      !string.starts_with(path, "service/")
      && !string.starts_with(path, "entity/")
      && !reserved(path)
    let module = g.in_order(unit.module)
    let effect = case g.find_constant(module, "effect") {
      Some(glance.Constant(publicity: glance.Public, ..)) -> True
      _ -> False
    }
    case outside && effect && !service_mark(module) {
      False -> Error(Nil)
      True ->
        Ok(Note(
          class: stop.Warning,
          text: "src/"
            <> path
            <> ".gleam: has pub const effect but no Service mark, so it was read as a plain module, not a Service — to make it a Service, annotate pub const service: Service(…) (a type alias or a missing annotation is not a mark)",
        ))
    }
  })
}

/// 止めと警告の文言の中の、移した module の鍵の道を本当の道へ戻す(`service/article_publish` -> `article/publish`、
/// `src/entity/article.gleam` -> `src/article.gleam`)。鍵の前後が道の字(英小文字・数字・`_`、後ろは `/` も)に続く所は
/// 替えない。旧い並びだけの app(`moved == []`)は素通し
pub fn relocate_notes(notes: List(Note), layout: Layout) -> List(Note) {
  case layout.moved {
    [] -> notes
    moved -> list.map(notes, relocate_note(_, moved))
  }
}

pub fn relocate_note(note: Note, moved: List(#(String, String))) -> Note {
  case moved {
    [] -> note
    _ ->
      Note(
        ..note,
        text: list.fold(moved, note.text, fn(text, pair) {
          replace_bounded(text, pair.0, pair.1)
        }),
      )
  }
}

fn replace_bounded(text: String, key: String, real: String) -> String {
  case string.split(text, key) {
    [] | [_] -> text
    [first, ..pieces] ->
      list.fold(pieces, first, fn(acc, piece) {
        let before = case string.last(acc) {
          Ok(char) -> path_char(char)
          Error(_) -> False
        }
        let after = case string.first(piece) {
          Ok(char) -> path_char(char) || char == "/"
          Error(_) -> False
        }
        case before || after {
          True -> acc <> key <> piece
          False -> acc <> real <> piece
        }
      })
  }
}

fn path_char(char: String) -> Bool {
  string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", char)
}

fn last(path: String) -> String {
  case list.last(string.split(path, "/")) {
    Ok(segment) -> segment
    Error(_) -> path
  }
}

// ── 出口 ─────────────────────────────────────────────────────────────────────

/// 書く前の生成物の中で、module の在処を指す字だけを鍵から本当の道へ戻す
pub fn relocate(files: List(types.File), layout: Layout) -> List(types.File) {
  case layout.moved {
    [] -> files
    moved ->
      list.map(files, fn(file) {
        types.File(..file, text: relocate_text(file.path, file.text, moved))
      })
  }
}

fn relocate_text(
  path: String,
  text: String,
  moved: List(#(String, String)),
) -> String {
  let text =
    list.fold(moved, text, fn(text, pair) {
      let #(key, real) = pair
      string.replace(
        text,
        "src/" <> key <> ".gleam",
        "src/" <> real <> ".gleam",
      )
    })
  case string.ends_with(path, ".gleam"), string.ends_with(path, ".mjs") {
    True, _ ->
      string.split(text, "\n")
      |> list.map(relocate_import_line(_, moved))
      |> string.join("\n")
    _, True -> relocate_js(text, moved)
    _, _ -> text
  }
}

/// 行頭の `import <鍵>` の後が `.`・空白・行末のものを本当の道へ
fn relocate_import_line(
  line: String,
  moved: List(#(String, String)),
) -> String {
  case string.starts_with(line, "import ") {
    False -> line
    True ->
      case list.find(moved, fn(pair) { imports_key(line, pair.0) }) {
        Error(_) -> line
        Ok(#(key, real)) -> {
          let rest = string.drop_start(line, string.length("import " <> key))
          let line = "import " <> real <> rest
          case last(key) == last(real) || string.contains(line, " as ") {
            True -> line
            False -> line <> " as " <> last(key)
          }
        }
      }
  }
}

fn imports_key(line: String, key: String) -> Bool {
  let head = "import " <> key
  case string.starts_with(line, head) {
    False -> False
    True ->
      case string.first(string.drop_start(line, string.length(head))) {
        Error(_) -> True
        Ok(".") | Ok(" ") | Ok("\t") | Ok("\r") -> True
        Ok(_) -> False
      }
  }
}

/// `'` か `"` の後の 1 つ以上の `../` に `<鍵>.mjs` が続く字の、鍵を本当の道へ
fn relocate_js(text: String, moved: List(#(String, String))) -> String {
  list.fold(moved, text, fn(text, pair) {
    let #(key, real) = pair
    let tail = key <> ".mjs"
    case string.contains(text, tail) {
      False -> text
      True ->
        list.fold(["'", "\""], text, fn(text, quote) {
          relocate_quoted(text, quote, tail, real <> ".mjs")
        })
    }
  })
}

fn relocate_quoted(
  text: String,
  quote: String,
  tail: String,
  replacement: String,
) -> String {
  // `<quote>../` で割り、各片の頭の `../` の段を数えて、その後が `<tail><quote>` なら替える
  case string.split(text, quote <> "../") {
    [] | [_] -> text
    [first, ..pieces] ->
      first
      <> string.concat(
        list.map(pieces, fn(piece) {
          let #(ups, rest) = drop_ups(piece, "../")
          let rest = case string.starts_with(rest, tail <> quote) {
            True -> replacement <> string.drop_start(rest, string.length(tail))
            False -> rest
          }
          quote <> ups <> rest
        }),
      )
  }
}

fn drop_ups(piece: String, ups: String) -> #(String, String) {
  case string.starts_with(piece, "../") {
    True -> drop_ups(string.drop_start(piece, 3), ups <> "../")
    False -> #(ups, piece)
  }
}

/// 戻した後に、移した module の旧い道(鍵)が生成物に残っていれば生成器の不足として止める
pub fn leftovers(files: List(types.File), layout: Layout) -> List(Note) {
  case layout.moved {
    [] -> []
    moved ->
      list.filter_map(files, fn(file) {
        let left = case
          string.ends_with(file.path, ".gleam"),
          string.ends_with(file.path, ".mjs")
        {
          True, _ ->
            list.filter(moved, fn(pair) {
              list.any(string.split(file.text, "\n"), imports_key(_, pair.0))
            })
          _, True ->
            list.filter(moved, fn(pair) {
              string.contains(file.text, "../" <> pair.0 <> ".mjs")
            })
          _, _ -> []
        }
        case left {
          [] -> Error(Nil)
          _ ->
            Ok(Note(
              class: stop.NotImplemented,
              text: file.path
                <> ": old paths of moved modules remain: "
                <> string.join(list.map(left, fn(pair) { pair.0 }), ", ")
                <> " — the copy of the output does not cover this form",
            ))
        }
      })
  }
}
