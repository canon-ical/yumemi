//// 媒体の置き場と認可(0.16.0、yumemi-016-b11a)── `pub const blobs: server.Blobs` を宣言した app にだけ出す(宣言しない app の
//// 生成物は 1 字も変わらない)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」「契約の働き 9〜11」。
////
//// - `db/framework/blob.sql` ── 上げた媒体の記録の表の DDL。生成器が ▲ として吐き、app の DB に当てるのは DDL の便(鷹野専管)
//// - SQL の既定 `framework/blob_{attach,pending,record,sweep}` ── `sql.mjs` に足す(app に ★ があれば勝つ)。掃除の時間
////   (`orphan_hours`)は runtime が境の時刻にして渡す
//// - 外れた媒体(B11b):`reclaim: True` を宣言した app だけ、Entity の欄の型(`Blob`・`List`・`Option`・1 構成子の record・
////   alias、入れ子も)から「key がどこかの行に在る」述語を組み(text の列は `=`、jsonb の列と text の列の record は型紙の
////   `@>`、`text[]` は `ANY`)、
////   `framework/blob_detach`(付いた行のうち参照の無い行の印を戻す)と `framework/blob_sweep` の「参照の無い」に使う。
////   `reclaim: False`・`Blob` の欄の無い app は述語も `blob_detach` も出さない(B11a の掃除のまま ── ★ の表の参照を消さない)
//// - `http_runtime.mjs` の `blobs`(置き場の env の名・記録・時間・認可の表)── runtime は `yumemi/server/blobs.mjs` と `http.mjs`
//// - env の表(`targets.json`)── 置き場の名(Workers は R2 の binding、Lambda は bucket の名)・endpoint・region・鍵
////
//// 第 73 条 媒体の置き場(exit 4):`orphan_hours` が 1 未満、`access` の `kind` が `[a-z][a-z0-9_]*` でない・2 つ以上、
//// `service` が無い・読みの Service でない・allow が System だけ・どの入口にも口を持たない・Args が無い、`fields` が空・
//// 重なる・Service の `Out` の欄に無い(`Out` が欄を持つ 1 構成子の record でない)・型が `Blob`・`List(Blob)`・
//// `Option(Blob)` でない。置き場の名の形と Lambda の名との重なりは第 62 条(env の名)が見る。
////
//// 第 83 条 媒体の変換と縁のキャッシュ(exit 4、B11c):`edge` を宣言したのに `blobs` が無い、`images` を書いたのに `media` の
//// variant が無い、`images`・`cache` の `env` の名が `[A-Z][A-Z0-9_]*` でない、`cache` の `seconds` が 60〜2592000(30 日)の外。
//// 条でない警告の行(exit 0):`targets` に `Lambda` を持つ app の `edge` は、Lambda で落とすもの(変換、関数の中の縁のキャッシュ)を
//// 1 行で出す(決まったこと「落としてよいのは見た目と速さだけ、落としたものは health と警告の行に出す」)。
////
//// 第 78 条 媒体の戻し(exit 4、B11b r2):`reclaim: True` で、Entity の欄の `Blob` の在る所を述語にできない ── 構成子が
//// 2 つ以上・欄に名の無い・opaque・型引数のある型や組の中、自分を欄に持つ record の中、text の列に key の字でも JSON の
//// object でもなく入る(alias の `List` は SQL の配列の字)、`storage` の `Split` の列の奥・`Text`、Durable Object の器の Entity。

import glance
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/entry
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/emit/verb
import yumemi/gen/glance_util as g
import yumemi/gen/model.{type App}
import yumemi/gen/naming
import yumemi/gen/reader
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/storage
import yumemi/schema

/// 宣言した app か
pub fn declared(app: App) -> Bool {
  option.is_some(app.server.blobs)
}

pub fn files(app: App) -> List(File) {
  case declared(app) {
    True -> [File(path: "db/framework/blob.sql", text: ddl())]
    False -> []
  }
}

pub fn queries(app: App, units: List(Unit)) -> List(#(String, String)) {
  case app.server.blobs {
    None -> []
    Some(blobs) -> {
      let f = schema.framework
      let live = live_sql(app, units)
      [
        // 付いた印(B11a r2)。書きの Service の transaction の中の 1 文:$1 の key の行を `FOR UPDATE` で引き、全部が在る・
        // まだ付いていない・境の時刻 $3 より後に上げた、のときだけ `attached_at` を立てる。1 つでも外れれば RAISE(P0001
        // `blob_not_found`)で transaction ごと取り消す。$1 は重ねない。
        // `record_party` なら(B11a r3 ── ゲート 2 の 2 回目の P1-1、案 a)上げた party が書く party $4 と同じことを見て、
        // 付いた key も通す(編集の画面が既にある画像をまとめて送り直す)。期限は付いていない key だけに当て、付いた時刻は
        // 最初のまま。`record_party` でなければ持ち主を確かめられないので、付いた key は今のまま断る
        #(
          "framework/blob_attach",
          "-- GENERATED from framework.blob_attach — 手で編集しない\n"
            <> "WITH held AS (SELECT key FROM "
            <> f
            <> case blobs.record_party {
            True ->
              ".blob WHERE key=ANY($1::text[]) AND party=$4::text AND (attached_at IS NOT NULL OR created_at>$3::timestamptz)"
            False ->
              ".blob WHERE key=ANY($1::text[]) AND attached_at IS NULL AND created_at>$3::timestamptz"
          }
            <> " FOR UPDATE), attached AS (UPDATE "
            <> f
            <> case blobs.record_party {
            True ->
              ".blob SET attached_at=COALESCE(attached_at,$2::timestamptz)"
            False -> ".blob SET attached_at=$2::timestamptz"
          }
            <> " WHERE key IN (SELECT key FROM held) RETURNING key)\n"
            <> "SELECT "
            <> f
            <> ".require_rows(CASE WHEN count(*)=cardinality($1::text[]) THEN 1 ELSE 0 END,'blob_not_found') FROM attached;\n",
        ),
        // 終え・やめ(B11b の `x.blobs.complete`・`abort`)が引く「付いていない・境の時刻 $2 より後」の行(`record_party` なら
        // 上げた party $3 と同じ)
        #(
          "framework/blob_pending",
          "-- GENERATED from framework.blob_pending — 手で編集しない\n"
            <> "SELECT key FROM "
            <> f
            <> ".blob WHERE key=$1 AND attached_at IS NULL AND created_at>$2::timestamptz"
            <> case blobs.record_party {
            True -> " AND party=$3::text"
            False -> ""
          }
            <> ";\n",
        ),
        #(
          "framework/blob_record",
          "-- GENERATED from framework.blob_record — 手で編集しない\n"
            <> "INSERT INTO "
            <> f
            <> ".blob(key,party,created_at) VALUES($1,$2,$3::timestamptz);\n",
        ),
        // 付かないまま境の時刻より前の行を、古い順に $2 行まで消して key を返す(付いていない条件を同じ文で見る)。
        // Entity に `Blob` の欄があれば(B11b)、どこかの行に key の在る行は消さない
        #(
          "framework/blob_sweep",
          "-- GENERATED from framework.blob_sweep — 手で編集しない\n"
            <> "DELETE FROM "
            <> f
            <> ".blob WHERE key IN (SELECT key FROM "
            <> f
            <> case live {
            Some(referenced) ->
              ".blob b WHERE attached_at IS NULL AND created_at<$1::timestamptz AND NOT ("
              <> referenced
              <> ")"
            None ->
              ".blob WHERE attached_at IS NULL AND created_at<$1::timestamptz"
          }
            <> " ORDER BY created_at LIMIT $2::int) AND attached_at IS NULL RETURNING key;\n",
        ),
      ]
      |> list.append(case live {
        None -> []
        // 外れた印を戻す(B11b):付いた行のうち、どの Entity の `Blob` の欄にも key の無い行を $2 行まで、`attached_at` を
        // NULL・`created_at` を今 $1 にする(`orphan_hours` の後の起床で、まだ参照が無ければ `blob_sweep` が消す)。並んだ書きの
        // 付いた印(`FOR UPDATE`)とは `SKIP LOCKED` で譲り合う
        Some(referenced) -> [
          #(
            "framework/blob_detach",
            "-- GENERATED from framework.blob_detach — 手で編集しない\n"
              <> "UPDATE "
              <> f
              <> ".blob SET attached_at=NULL, created_at=$1::timestamptz WHERE key IN (SELECT key FROM "
              <> f
              <> ".blob b WHERE attached_at IS NOT NULL AND NOT ("
              <> referenced
              <> ") ORDER BY attached_at LIMIT $2::int FOR UPDATE SKIP LOCKED) RETURNING key;\n",
          ),
        ]
      })
      |> list.sort(fn(a, b) { string.compare(a.0, b.0) })
    }
  }
}

/// Entity の `Blob` の在る所 1 つ(B11b):表(schema 付き)・列・列の中の形
pub type BlobColumn {
  BlobColumn(table: String, column: String, shape: ColumnShape)
}

pub type ColumnShape {
  /// `Blob`・`Option(Blob)`・`Blob` の alias(text の列)、`storage` の `SplitColumns` で record の欄から割った列
  Single
  /// jsonb の列の中の型紙(`List(Blob)` は `[key]`、record は `{"<欄>": …}`)。`@>` で key を探す(B11b r2)
  Json(Template)
  /// text の列に入った record(driver が object を JSON の字にする ── 同じ module の record の欄は text の列)。
  /// `::jsonb` にして型紙の `@>` で探す
  TextJson(Template)
  /// `List(Blob)` を `storage` で SQL の配列(`text[]`)にした列
  SqlArray
}

/// jsonb の値の中で key の在る所(B11b r2)。`Key` は key の字、`Member` は object の欄、`Each` は配列の要素。`Option` は
/// 値か null なので型紙に出ない
pub type Template {
  Key
  Member(label: String, inner: Template)
  Each(inner: Template)
}

/// Entity の `Blob` の在る所(宣言の順)と、述語を組めない欄(第 78 条の字)。Entity の型を source から辿る ── record
/// (1 構成子・欄が全部名付き、別 module も)・その `List`・`Option`・入れ子・alias の中の `Blob` を拾う。表に列を持たない
/// `Derived` の Property は見ない
pub fn columns(
  app: App,
  units: List(Unit),
) -> #(List(BlobColumn), List(String)) {
  let found =
    list.flat_map(app.entities, fn(entity) {
      let path = "entity/" <> entity.module
      let annotated = case list.find(units, fn(unit) { unit.path == path }) {
        Error(_) -> []
        Ok(unit) ->
          case g.find_custom_type(unit.module, entity.type_name) {
            Some(glance.CustomType(variants: [variant], ..)) ->
              list.filter_map(variant.fields, fn(field) {
                case g.variant_field_label(field) {
                  Some(label) ->
                    Ok(#(
                      label,
                      reader.shape_in(unit.module, g.variant_field_type(field)),
                    ))
                  None -> Error(Nil)
                }
              })
            _ -> []
          }
      }
      let derived = storage.derived(app, entity)
      list.filter_map(entity.props, fn(prop) {
        // 関係(`Has`・`Held`・`Link`・`Multi`)の列は相手の key
        case
          prop.kind,
          list.contains(derived, prop.name),
          list.key_find(annotated, prop.name)
        {
          model.RelProp(..), _, _ -> Error(Nil)
          _, False, Ok(shape) -> Ok(#(entity, prop, shape))
          _, _, _ -> Error(Nil)
        }
      })
      |> list.map(fn(item) {
        let #(entity, prop, shape) = item
        let where = path <> " の欄 " <> prop.name
        case templates(units, path, [], shape) {
          Error(reason) -> #([], [where <> " の " <> reason])
          Ok([]) -> #([], [])
          Ok(found) -> placed(app, entity, prop, where, found)
        }
      })
    })
  #(
    list.flat_map(found, fn(item) { item.0 }),
    list.flat_map(found, fn(item) { item.1 }),
  )
}

/// 型紙を列に置く:`storage` の `SplitColumns`・`Array` と、列の SQL の型(text は key の字そのもの、jsonb は型紙)を見る
fn placed(
  app: App,
  entity: model.Entity,
  prop: model.Prop,
  where: String,
  found: List(Template),
) -> #(List(BlobColumn), List(String)) {
  let table = entity.schema <> "." <> entity.table
  let row =
    list.find(app.server.storage, fn(row) {
      case row {
        model.SplitColumns(entity: module, property: property, ..)
        | model.ArrayColumn(entity: module, property: property, ..)
        | model.TextSum(entity: module, property: property, ..) ->
          module == entity.module && property == prop.name
        _ -> False
      }
    })
  let field =
    list.find(entity.fields, fn(field) {
      field.name == entity.name <> naming.pascal(prop.name)
    })
  case storage.in_object(app, entity.module), row, field, prop.kind {
    True, _, _, _ -> #([], [
      where <> " の Blob(Durable Object の器の Entity は PostgreSQL の述語が見られない)",
    ])
    _, _, _, model.SumProp(..) -> #([], [
      where <> " の Blob(構成子が 2 つ以上の型の中)",
    ])
    _, Ok(model.SplitColumns(columns: split, ..)), _, _ ->
      list.map(found, fn(template) {
        case template {
          Member(label: label, inner: Key) ->
            case list.key_find(split, label) {
              Ok(column) -> #([BlobColumn(table, column, Single)], [])
              // 割らない欄は書かれない
              Error(_) -> #([], [])
            }
          Member(label: label, ..) -> #([], [
            where
            <> " の欄 "
            <> label
            <> " の Blob(storage の Split の列には JSON の字で入る)",
          ])
          _ -> #([], [
            where <> " の Blob(storage の Split が 1 構成子の record の欄でない)",
          ])
        }
      })
      |> list.fold(#([], []), fn(acc, item) {
        #(list.append(acc.0, item.0), list.append(acc.1, item.1))
      })
    _, Ok(model.ArrayColumn(..)), Ok(field), _ ->
      case found, verb.sql_type_field(app, field) {
        [Each(Key)], "text[]" -> #(
          [BlobColumn(table, field.column, SqlArray)],
          [],
        )
        _, _ -> #([], [
          where <> " の Blob(storage の Array の列が text[] の key の並びでない)",
        ])
      }
    _, Ok(_), _, _ -> #([], [where <> " の Blob(storage の Text の列)"])
    _, Error(_), Ok(field), _ ->
      case verb.sql_type_field(app, field), found {
        "text", [Key] -> #([BlobColumn(table, field.column, Single)], [])
        // 一番外が record(object)なら JSON の字。`List`(SQL の配列の字になる)・key の字と混ざる形は見られない
        "text", _ ->
          case
            list.all(found, fn(template) {
              case template {
                Member(..) -> True
                _ -> False
              }
            })
          {
            True -> #(
              list.map(found, fn(template) {
                BlobColumn(table, field.column, TextJson(template))
              }),
              [],
            )
            False -> #([], [
              where <> " の Blob(text の列に key の字でも JSON の object でもなく入る)",
            ])
          }
        "jsonb", _ -> #(
          list.map(found, fn(template) {
            BlobColumn(table, field.column, Json(template))
          }),
          [],
        )
        kind, _ -> #([], [
          where <> " の Blob(" <> kind <> " の列に key の字そのものでなく入る)",
        ])
      }
    _, _, Error(_), _ -> #([], [where <> " の Blob(列が無い)"])
  }
}

/// 型の中の `Blob` の型紙(codec の `encode` と同じ JSON の形)。組めない形は Error(理由)。`home` は module を書かない型の
/// 置き場の path、`trail` は辿っている record の `<path>.<名>`
fn templates(
  units: List(Unit),
  home: String,
  trail: List(String),
  shape: model.TypeShape,
) -> Result(List(Template), String) {
  case shape {
    model.NamedShape(module: Some("yumemi/blob"), name: "Blob", ..) -> Ok([Key])
    model.NamedShape(
      module: Some("gleam/option"),
      name: "Option",
      parameters: [inner],
    )
    | model.NamedShape(module: None, name: "Option", parameters: [inner]) ->
      templates(units, home, trail, inner)
    model.NamedShape(module: None, name: "List", parameters: [inner]) ->
      templates(units, home, trail, inner)
      |> result_map(list.map(_, Each))
    model.TupleShape(_) -> blobless(units, home, shape, "組の中の Blob")
    model.NamedShape(module: module, name: name, parameters: parameters) -> {
      let path = option.unwrap(module, home)
      let key = path <> "." <> name
      let unit = list.find(units, fn(unit) { unit.path == path })
      let alias = case unit {
        Ok(unit) -> g.find_type_alias(unit.module, name)
        Error(_) -> None
      }
      case unit, alias, reader.record_of(units, path, name) {
        Ok(unit),
          Some(glance.TypeAlias(parameters: [], aliased: aliased, ..)),
          _
        -> templates(units, path, trail, reader.shape_in(unit.module, aliased))
        _, Some(_), _ ->
          blobless(units, home, shape, "型引数のある alias " <> key <> " の中の Blob")
        _, None, Some(#(unit, glance.CustomType(parameters: [], ..), variant))
        ->
          case list.contains(trail, key) {
            True ->
              blobless(
                units,
                home,
                shape,
                "自分を欄に持つ record " <> key <> " の中の Blob",
              )
            False -> {
              let fields =
                list.try_map(variant.fields, fn(field) {
                  let label = option.unwrap(g.variant_field_label(field), "")
                  templates(
                    units,
                    unit.path,
                    [key, ..trail],
                    reader.shape_in(unit.module, g.variant_field_type(field)),
                  )
                  |> result_map(fn(found) { #(label, found) })
                })
              case fields {
                Error(reason) -> Error(reason)
                // 欄が `key` か `value` の 1 つだけの record は codec が中の値に潰す
                Ok([#("key", found)]) | Ok([#("value", found)]) -> Ok(found)
                Ok(fields) ->
                  Ok(
                    list.flat_map(fields, fn(field) {
                      list.map(field.1, Member(js_label(field.0), _))
                    }),
                  )
              }
            }
          }
        _, None, _ ->
          blobless(
            units,
            home,
            model.NamedShape(
              module: Some(path),
              name: name,
              parameters: parameters,
            ),
            "record でない型 " <> key <> "(構成子が 2 つ以上・欄に名の無い・opaque・型引数)の中の Blob",
          )
      }
    }
  }
}

/// `shape` が `Blob` を持たなければ空、持てば Error(reason)
fn blobless(
  units: List(Unit),
  home: String,
  shape: model.TypeShape,
  reason: String,
) -> Result(List(Template), String) {
  case mentions(units, home, [], shape) {
    True -> Error(reason)
    False -> Ok([])
  }
}

/// 型のどこかに `Blob` が在るか(型引数・alias・custom type の欄を辿る)
fn mentions(
  units: List(Unit),
  home: String,
  seen: List(String),
  shape: model.TypeShape,
) -> Bool {
  case shape {
    model.NamedShape(module: Some("yumemi/blob"), name: "Blob", ..) -> True
    model.TupleShape(items) -> list.any(items, mentions(units, home, seen, _))
    // framework の型(`er.Key(E)`・`Sealed` ほか)の型引数は値を持たない
    model.NamedShape(module: Some("yumemi/" <> _), ..) -> False
    model.NamedShape(module: module, name: name, parameters: parameters) ->
      list.any(parameters, mentions(units, home, seen, _))
      || {
        let path = option.unwrap(module, home)
        let key = path <> "." <> name
        case
          list.contains(seen, key),
          list.find(units, fn(unit) { unit.path == path })
        {
          False, Ok(unit) -> {
            let seen = [key, ..seen]
            let inside = fn(annotation) {
              mentions(
                units,
                path,
                seen,
                reader.shape_in(unit.module, annotation),
              )
            }
            case
              g.find_type_alias(unit.module, name),
              g.find_custom_type(unit.module, name)
            {
              Some(alias), _ -> inside(alias.aliased)
              None, Some(custom) ->
                list.any(custom.variants, fn(variant) {
                  list.any(variant.fields, fn(field) {
                    inside(g.variant_field_type(field))
                  })
                })
              None, None -> False
            }
          }
          _, _ -> False
        }
      }
  }
}

/// Gleam の JavaScript が record の欄の名を `$` で避ける名(codec の `encode` は JavaScript の欄の名で書く)
fn js_label(label: String) -> String {
  case label {
    "then" | "constructor" | "prototype" -> label <> "$"
    _ -> label
  }
}

fn result_map(result: Result(a, e), f: fn(a) -> b) -> Result(b, e) {
  case result {
    Ok(value) -> Ok(f(value))
    Error(error) -> Error(error)
  }
}

/// 「`b.key` がどこかの Entity の行の `Blob` の欄に在る」の SQL。`reclaim: True` を宣言し、欄が在り、第 78 条に当たらない
/// app だけ(それ以外は None ── 戻しを出さず、掃除は付かない媒体だけ)。`b` は `framework.blob` の別名
pub fn live_sql(app: App, units: List(Unit)) -> Option(String) {
  case app.server.blobs, columns(app, units) {
    Some(model.Blobs(reclaim: True, ..)), #([_, ..] as found, []) ->
      Some(string.join(
        list.map(found, fn(column) {
          let name = "t.\"" <> column.column <> "\""
          "EXISTS(SELECT 1 FROM "
          <> column.table
          <> " t WHERE "
          <> case column.shape {
            Single -> name <> "=b.key"
            Json(template) -> name <> " @> " <> json_of(template)
            TextJson(template) -> name <> "::jsonb @> " <> json_of(template)
            SqlArray -> "b.key=ANY(" <> name <> ")"
          }
          <> ")"
        }),
        " OR ",
      ))
    _, _ -> None
  }
}

/// 型紙の jsonb(key は `b.key`)
fn json_of(template: Template) -> String {
  case template {
    Key -> "to_jsonb(b.key)"
    Each(Key) -> "jsonb_build_array(b.key)"
    Each(inner) -> "jsonb_build_array(" <> json_of(inner) <> ")"
    Member(label, Key) -> "jsonb_build_object('" <> label <> "',b.key)"
    Member(label, inner) ->
      "jsonb_build_object('" <> label <> "'," <> json_of(inner) <> ")"
  }
}

/// header の hash は DDL の本文から(app の入力に依らない、framework の版で変わる)。
pub fn ddl() -> String {
  let body = ddl_body()
  "-- GENERATED from yumemi framework.blob [sha256:"
  <> digest.short(body)
  <> "] — 手で編集しない\n"
  <> body
}

fn ddl_body() -> String {
  let f = schema.framework
  "-- ▲ app の DB に当てるのは DDL の便。上げた媒体 1 つに 1 行(key・上げた party・上げた時刻・付いた時刻)。
-- ★ の口の `x.blobs.put` が置き場より先に書き、`Blob` の Args を持つ書きの Service が付いた印を立て、cron が付かないまま
-- `orphan_hours` を過ぎた行と媒体を消す。`blobs` を宣言した app を deploy する前に当てる。
CREATE SCHEMA IF NOT EXISTS " <> f <> ";

CREATE TABLE IF NOT EXISTS " <> f <> ".blob (
  key text NOT NULL,
  party text,
  created_at timestamptz NOT NULL,
  attached_at timestamptz,
  CONSTRAINT blob_pkey PRIMARY KEY (key)
);
-- 付かない行を古い順に引く(`framework/blob_sweep`)
CREATE INDEX IF NOT EXISTS blob_unattached ON " <> f <> ".blob (created_at) WHERE attached_at IS NULL;
"
}

/// `http_runtime.mjs` の `blobs` の定義(宣言の無い app は空の字)
pub fn spec_js(app: App, units: List(Unit)) -> String {
  case app.server.blobs {
    None -> ""
    Some(blobs) ->
      "const blobs={store:"
      <> quoted(blobs.store)
      <> ",recordParty:"
      <> case blobs.record_party {
        True -> "true"
        False -> "false"
      }
      <> ",orphanHours:"
      <> int.to_string(blobs.orphan_hours)
      <> case live_sql(app, units) {
        Some(_) -> ",detach:true"
        None -> ""
      }
      <> edge_js(app)
      <> ",access:["
      <> string.join(
        list.map(blobs.access, fn(access) {
          "{kind:"
          <> quoted(access.kind)
          <> ",service:"
          <> quoted(access.service)
          <> ",fields:["
          <> string.join(list.map(access.fields, quoted), ",")
          <> "]"
          <> case app.server.edge {
            Some(_) -> ",id:" <> quoted(id_kind(app, units, access.service))
            None -> ""
          }
          <> "}"
        }),
        ",",
      )
      <> "]};\n"
  }
}

/// `blobs` の宣言の表の `edge`(B11c)。宣言の無い app は空の字(B11a・B11b の字のまま)。`variants` は `media` の variant を
/// 名 → `{width, height, fit}` にした表(`?v=<name>` の照合と変換の引数)
fn edge_js(app: App) -> String {
  case app.server.edge {
    None -> ""
    Some(edge) ->
      ",edge:{images:"
      <> case edge.images {
        Some(name) -> quoted(name)
        None -> "null"
      }
      <> ",cache:"
      <> case edge.cache {
        Some(cache) ->
          "{env:"
          <> quoted(cache.env)
          <> ",seconds:"
          <> int.to_string(cache.seconds)
          <> "}"
        None -> "null"
      }
      <> ",variants:{"
      <> case app.server.media {
        Some(media) ->
          string.join(
            list.map(media.variants, fn(variant) {
              variant.name
              <> ":{width:"
              <> int.to_string(variant.width)
              <> ",height:"
              <> case variant.height {
                Some(height) -> int.to_string(height)
                None -> "null"
              }
              <> ",fit:"
              <> quoted(variant.fit)
              <> "}"
            }),
            ",",
          )
        None -> ""
      }
      <> "}}"
  }
}

/// env の表の行(出どころ, 名, "vars" か "secret")
pub fn env_rows(app: App) -> List(#(String, String, String)) {
  case app.server.blobs {
    None -> []
    Some(blobs) -> {
      let store = blobs.store
      [
        // 出どころの字は第 69 条の重なりの文にも出る(「blobs の store の env・binding の名と重なる」)。Workers は R2 の binding、
        // Lambda は S3 の bucket の名
        #("blobs の store", store, "vars"),
        #(
          "blobs の endpoint(Lambda、任意 ── R2 の S3 互換の口 https://<account>.r2.cloudflarestorage.com ほか、無ければ AWS の S3)",
          store <> "_ENDPOINT",
          "vars",
        ),
        #(
          "blobs の署名の region(Lambda、任意 ── 既定は AWS_REGION、R2 は auto)",
          store <> "_REGION",
          "vars",
        ),
        #(
          "blobs の鍵の id(Lambda、任意 ── R2 の API token の鍵。無ければ実行ロールの鍵)",
          store <> "_ACCESS_KEY_ID",
          "secret",
        ),
        #(
          "blobs の鍵の秘密(Lambda、任意 ── 鍵の id と対で置く)",
          store <> "_SECRET_ACCESS_KEY",
          "secret",
        ),
      ]
      |> list.append(case app.server.edge {
        // 縁のキャッシュの purge(B11c、Lambda は CloudFront の distribution)。Workers の `<env>_ZONE`・`<env>_TOKEN` と
        // Images の binding は Lambda の env に要らないので表に出さない
        Some(model.Edge(cache: Some(cache), ..)) -> [
          #(
            "edge の cache の distribution(Lambda、任意 ── CloudFront の distribution の ID。無ければ縁に置かない)",
            cache.env <> "_DISTRIBUTION",
            "vars",
          ),
        ]
        _ -> []
      })
    }
  }
}

/// 第 73・78・83 条と、Lambda で落とすものの警告の行(B11c)
pub fn notes(app: App, units: List(Unit)) -> List(Note) {
  list.append(store_notes(app, units), edge_notes(app))
}

/// 第 83 条(B11c)と、`targets` に `Lambda` を持つ app の警告の行
fn edge_notes(app: App) -> List(Note) {
  case app.server.edge {
    None -> []
    Some(edge) -> {
      let variants = case app.server.media {
        Some(media) -> media.variants
        None -> []
      }
      let names =
        list.flatten([
          case edge.images {
            Some(name) -> [#("images", name)]
            None -> []
          },
          case edge.cache {
            Some(cache) -> [#("cache の env", cache.env)]
            None -> []
          },
        ])
      let conflicts =
        list.flatten([
          case app.server.blobs {
            None -> ["blobs が無い(edge は blobs の媒体の読みの口に足す)"]
            Some(_) -> []
          },
          case edge.images, variants {
            Some(_), [] -> [
              "images を書いたのに media の variant が無い(変換する形が無い)",
            ]
            _, _ -> []
          },
          list.filter_map(names, fn(item) {
            case env_name(item.1) {
              True -> Error(Nil)
              False ->
                Ok(item.0 <> " \"" <> item.1 <> "\" が [A-Z][A-Z0-9_]* でない")
            }
          }),
          case edge.cache {
            Some(cache) if cache.seconds < 60 || cache.seconds > 2_592_000 -> [
              "cache の seconds が 60〜2592000(30 日)の外",
            ]
            _ -> []
          },
        ])
        |> list.map(fn(text) {
          Note(
            class: stop.Conflict,
            text: "server.gleam: [第 83 条 媒体の変換と縁のキャッシュ] edge の " <> text,
          )
        })
      let lambda =
        list.any(option.unwrap(app.server.targets, []), fn(target) {
          case target {
            model.LambdaTarget(..) -> True
            _ -> False
          }
        })
      let dropped =
        list.flatten([
          case edge.images {
            Some(_) -> [
              "媒体の変換(Images)── 変換済みの variant(置き場の <key>/<name>)だけを配り、無ければ原本を配る",
            ]
            None -> []
          },
          case edge.cache {
            Some(cache) -> [
              "関数の中の縁のキャッシュ(Cache API)── 公開の媒体は応答の s-maxage で CloudFront に持たせ、purge は CreateInvalidation(env "
              <> cache.env
              <> "_DISTRIBUTION、無ければ縁に置かない)",
            ]
            None -> []
          },
        ])
      let warning = case lambda, dropped {
        True, [_, ..] -> [
          Note(
            class: stop.Warning,
            text: "server.gleam: edge ── Lambda では "
              <> string.join(dropped, "、")
              <> " を落とす(health の dropped にも出る)",
          ),
        ]
        _, _ -> []
      }
      list.append(conflicts, warning)
    }
  }
}

fn env_name(text: String) -> Bool {
  case string.to_graphemes(text) {
    [first, ..rest] ->
      string.contains("ABCDEFGHIJKLMNOPQRSTUVWXYZ", first)
      && list.all(rest, fn(c) {
        string.contains("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_", c)
      })
    [] -> False
  }
}

/// 第 73・78 条
fn store_notes(app: App, units: List(Unit)) -> List(Note) {
  case app.server.blobs {
    None -> []
    Some(blobs) -> {
      let hours = case blobs.orphan_hours < 1 {
        True -> [
          "orphan_hours が 1 未満(付かない媒体を消すまでの時間は 1 時間以上)",
        ]
        False -> []
      }
      let kinds = list.map(blobs.access, fn(access) { access.kind })
      let access =
        list.flat_map(blobs.access, fn(access) {
          access_notes(app, units, access, kinds)
        })
      // 第 78 条(B11b r2):戻す app で、付いた印は立つのに述語が見られない `Blob` の在る欄。黙って掃除が消す形を残さない
      let reclaim = case blobs.reclaim {
        True -> columns(app, units).1
        False -> []
      }
      list.append(hours, access)
      |> list.unique
      |> list.map(fn(text) {
        Note(
          class: stop.Conflict,
          text: "server.gleam: [第 73 条 媒体の置き場] blobs の " <> text,
        )
      })
      |> list.append(
        list.map(list.unique(reclaim), fn(text) {
          Note(
            class: stop.Conflict,
            text: "server.gleam: [第 78 条 媒体の戻し] blobs の reclaim: "
              <> text
              <> " ── 外れた媒体の述語が見られないので、付いた媒体を戻して消してしまう(型を record・List・Option・alias に"
              <> "直すか、reclaim: False)",
          )
        }),
      )
    }
  }
}

fn access_notes(
  app: App,
  units: List(Unit),
  access: model.BlobAccess,
  kinds: List(String),
) -> List(String) {
  let where = "access の \"" <> access.kind <> "\""
  list.flatten([
    case lower_name(access.kind) {
      True -> []
      False -> [where <> " の kind が [a-z][a-z0-9_]* でない"]
    },
    case list.count(kinds, fn(kind) { kind == access.kind }) > 1 {
      True -> [where <> " の kind が 2 つ以上ある"]
      False -> []
    },
    case access.fields {
      [] -> [where <> " の fields が空"]
      fields ->
        list.filter(fields, fn(field) {
          list.count(fields, fn(other) { other == field }) > 1
        })
        |> list.unique
        |> list.map(fn(field) { where <> " の欄 " <> field <> " が 2 つ以上ある" })
    },
    case
      list.find(app.services, fn(service) { service.module == access.service })
    {
      Error(_) -> [where <> " の Service " <> access.service <> " が無い"]
      Ok(service) ->
        list.flatten([
          case service.effect {
            model.ReadEffect -> []
            model.WriteEffect -> [
              where <> " の Service " <> access.service <> " が読みの Service でない",
            ]
          },
          // 媒体の口は Service の record を入口の口の表から引く(B11a r2)ので、口を持たない Service・allow が System
          // だけの Service はどの入口でも 404 になる(B11a r3 ── ゲート 2 の 2 回目の P2-1)
          case
            service.subjects != []
            && list.all(service.subjects, fn(subject) {
              subject == model.SubjectSystem
            })
          {
            True -> [
              where
              <> " の Service "
              <> access.service
              <> " の allow が System だけ(媒体の口は閲覧者として呼ぶ)",
            ]
            False ->
              case
                list.any(entry.routes(app), fn(route) {
                  route.service == access.service
                })
              {
                True -> []
                False -> [
                  where
                  <> " の Service "
                  <> access.service
                  <> " がどの入口にも口を持たない(媒体の口は入口の口の Service を引く)",
                ]
              }
          },
          case has_args(units, access.service) {
            True -> []
            False -> [
              where
              <> " の Service "
              <> access.service
              <> " の Args が欄を持たない(1 つ目の欄に URL の id を入れる)",
            ]
          },
          case out_fields(units, access.service) {
            None -> [
              where
              <> " の Service "
              <> access.service
              <> " の Out が欄を持つ 1 構成子の record でない(key の欄を引けない)",
            ]
            Some(labelled) ->
              list.filter_map(access.fields, fn(field) {
                case list.key_find(labelled, field) {
                  Error(_) ->
                    Ok(
                      where
                      <> " の欄 "
                      <> field
                      <> " が Service "
                      <> access.service
                      <> " の Out に無い",
                    )
                  Ok(shape) ->
                    case blob_field(shape) {
                      True -> Error(Nil)
                      False ->
                        Ok(
                          where
                          <> " の欄 "
                          <> field
                          <> " の型が Blob・List(Blob)・Option(Blob) でない(Service "
                          <> access.service
                          <> " の Out)",
                        )
                    }
                }
              })
          },
        ])
    },
  ])
}

/// Service の module の 1 構成子の record `type_name` の欄の名と型(欄の名の無い欄があれば None)
fn record_labels(
  units: List(Unit),
  service: String,
  type_name: String,
) -> Option(List(#(String, model.TypeShape))) {
  case list.find(units, fn(unit) { unit.path == "service/" <> service }) {
    Error(_) -> None
    Ok(unit) ->
      case g.find_custom_type(unit.module, type_name) {
        Some(glance.CustomType(
          variants: [glance.Variant(fields: fields, ..)],
          ..,
        ))
          if fields != []
        -> {
          let labelled =
            list.filter_map(fields, fn(field) {
              case g.variant_field_label(field) {
                Some(label) ->
                  Ok(#(
                    label,
                    reader.shape_in(unit.module, g.variant_field_type(field)),
                  ))
                None -> Error(Nil)
              }
            })
          case list.length(labelled) == list.length(fields) {
            True -> Some(labelled)
            False -> None
          }
        }
        _ -> None
      }
  }
}

/// 媒体の path の `<id>`(読みの Service の Args の 1 つ目の欄)の列の SQL の型(B11c r2 ── ゲート 2 の P0-1)。`edge` を
/// 宣言した app の `access` に `id` として載せ、runtime は縁の key・tag・purge の id をこの型の正規の綴りに揃える
/// (`seal.mjs` の `canonicalKey`)。uuid の値型・`Int`・`Range`・uuid の key を指す `Key` の外は `text`(字のまま)
fn id_kind(app: App, units: List(Unit), service: String) -> String {
  case record_labels(units, service, "Args") {
    Some([#(_, shape), ..]) -> shape_kind(app, shape)
    _ -> "text"
  }
}

fn shape_kind(app: App, shape: model.TypeShape) -> String {
  case shape {
    model.NamedShape(module: None, name: "Int", ..) -> "integer"
    model.NamedShape(
      module: Some("yumemi/er"),
      name: "Key",
      parameters: [model.NamedShape(name: entity, ..)],
    ) ->
      case model.entity_by_name(app.entities, entity) {
        Some(found) ->
          case
            found.key_columns,
            list.find(found.fields, fn(field) {
              field.column == found.key_column
            })
          {
            [_], Ok(field) -> verb.sql_type_field(app, field)
            _, _ -> "text"
          }
        None -> "text"
      }
    model.NamedShape(module: Some(path), ..) ->
      case
        string.starts_with(path, "gen/types/"),
        list.find(app.value_types, fn(value) {
          value.name == string.drop_start(path, 10)
        })
      {
        True, Ok(value_type) ->
          case value_type.spec {
            "Uuid" -> "uuid"
            "Range" -> "integer"
            _ -> "text"
          }
        _, _ -> "text"
      }
    _ -> "text"
  }
}

fn out_fields(
  units: List(Unit),
  service: String,
) -> Option(List(#(String, model.TypeShape))) {
  record_labels(units, service, "Out")
}

/// key を持つ欄の型:`Blob`・`List(Blob)`・`Option(Blob)`(B11a r2 ── ゲート 2 の P1-5)
fn blob_field(shape: model.TypeShape) -> Bool {
  case shape {
    model.NamedShape(module: None, name: "List", parameters: [inner])
    | model.NamedShape(
        module: Some("gleam/option"),
        name: "Option",
        parameters: [inner],
      )
    | model.NamedShape(module: None, name: "Option", parameters: [inner]) ->
      blob(inner)
    _ -> blob(shape)
  }
}

fn blob(shape: model.TypeShape) -> Bool {
  case shape {
    model.NamedShape(module: Some("yumemi/blob"), name: "Blob", parameters: []) ->
      True
    _ -> False
  }
}

fn has_args(units: List(Unit), service: String) -> Bool {
  option.is_some(record_labels(units, service, "Args"))
}

fn lower_name(text: String) -> Bool {
  case string.to_graphemes(text) {
    [] -> False
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz", first)
      && list.all(rest, fn(char) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", char)
      })
  }
}

fn quoted(text: String) -> String {
  "'"
  <> text
  |> string.replace("\\", "\\\\")
  |> string.replace("'", "\\'")
  <> "'"
}
