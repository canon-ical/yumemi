//// 媒体の置き場と認可(0.16.0、yumemi-016-b11a)── `pub const blobs: server.Blobs` を宣言した app にだけ出す(宣言しない app の
//// 生成物は 1 字も変わらない)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」「契約の働き 9〜11」。
////
//// - `db/framework/blob.sql` ── 上げた媒体の記録の表の DDL。生成器が ▲ として吐き、app の DB に当てるのは DDL の便(鷹野専管)
//// - SQL の既定 `framework/blob_{attach,pending,record,sweep}` ── `sql.mjs` に足す(app に ★ があれば勝つ)。掃除の時間
////   (`orphan_hours`)は runtime が境の時刻にして渡す
//// - 外れた媒体(B11b):Entity の `Blob`・`List(Blob)`・`Option(Blob)` の欄から「key がどこかの行に在る」述語を組み、
////   `framework/blob_detach`(付いた行のうち参照の無い行の印を戻す)と `framework/blob_sweep` の「参照の無い」に使う。
////   `Blob` の欄の無い app は述語も `blob_detach` も出さない(B11a の掃除のまま ── Entity の外の ★ の表の参照を消さない)
//// - `http_runtime.mjs` の `blobs`(置き場の env の名・記録・時間・認可の表)── runtime は `yumemi/server/blobs.mjs` と `http.mjs`
//// - env の表(`targets.json`)── 置き場の名(Workers は R2 の binding、Lambda は bucket の名)・endpoint・region・鍵
////
//// 第 73 条 媒体の置き場(exit 4):`orphan_hours` が 1 未満、`access` の `kind` が `[a-z][a-z0-9_]*` でない・2 つ以上、
//// `service` が無い・読みの Service でない・allow が System だけ・どの入口にも口を持たない・Args が無い、`fields` が空・
//// 重なる・Service の `Out` の欄に無い(`Out` が欄を持つ 1 構成子の record でない)・型が `Blob`・`List(Blob)`・
//// `Option(Blob)` でない。置き場の名の形と Lambda の名との重なりは第 62 条(env の名)が見る。

import glance
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/entry
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/glance_util as g
import yumemi/gen/model.{type App}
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

pub fn queries(app: App) -> List(#(String, String)) {
  case app.server.blobs {
    None -> []
    Some(blobs) -> {
      let f = schema.framework
      let live = live_sql(app)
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

/// Entity の `Blob` の欄 1 つ(B11b):表(schema 付き)・列・並びか
pub type BlobColumn {
  BlobColumn(table: String, column: String, shape: ColumnShape)
}

pub type ColumnShape {
  /// `Blob`・`Option(Blob)`(text の列)
  Single
  /// `List(Blob)`(既定は jsonb の配列)
  JsonArray
  /// `List(Blob)` を `storage` で SQL の配列(`text[]`)にした列
  SqlArray
}

/// Entity の `Blob` の欄(宣言の順)
pub fn columns(app: App) -> List(BlobColumn) {
  list.flat_map(app.entities, fn(entity) {
    list.filter_map(entity.fields, fn(field) {
      case field.value {
        model.TypeValue(model.TypeRef(
          module: Some("yumemi/blob"),
          name: "Blob",
          parameters: [],
        )) ->
          Ok(
            BlobColumn(
              table: entity.schema <> "." <> entity.table,
              column: field.column,
              shape: case field.repeated, storage.sql_type(app, field) {
                False, _ -> Single
                True, Some(kind) ->
                  case string.ends_with(kind, "[]") {
                    True -> SqlArray
                    False -> JsonArray
                  }
                True, None -> JsonArray
              },
            ),
          )
        _ -> Error(Nil)
      }
    })
  })
}

/// 「`b.key` がどこかの Entity の行の `Blob` の欄に在る」の SQL(欄が無ければ None)。`b` は `framework.blob` の別名
pub fn live_sql(app: App) -> Option(String) {
  case columns(app) {
    [] -> None
    found ->
      Some(string.join(
        list.map(found, fn(column) {
          let name = "t.\"" <> column.column <> "\""
          "EXISTS(SELECT 1 FROM "
          <> column.table
          <> " t WHERE "
          <> case column.shape {
            Single -> name <> "=b.key"
            JsonArray -> name <> " @> jsonb_build_array(b.key)"
            SqlArray -> "b.key=ANY(" <> name <> ")"
          }
          <> ")"
        }),
        " OR ",
      ))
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
pub fn spec_js(app: App) -> String {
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
      <> case live_sql(app) {
        Some(_) -> ",detach:true"
        None -> ""
      }
      <> ",access:["
      <> string.join(
        list.map(blobs.access, fn(access) {
          "{kind:"
          <> quoted(access.kind)
          <> ",service:"
          <> quoted(access.service)
          <> ",fields:["
          <> string.join(list.map(access.fields, quoted), ",")
          <> "]}"
        }),
        ",",
      )
      <> "]};\n"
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
    }
  }
}

/// 第 73 条
pub fn notes(app: App, units: List(Unit)) -> List(Note) {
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
      list.append(hours, access)
      |> list.unique
      |> list.map(fn(text) {
        Note(
          class: stop.Conflict,
          text: "server.gleam: [第 73 条 媒体の置き場] blobs の " <> text,
        )
      })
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
