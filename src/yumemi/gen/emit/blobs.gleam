//// 媒体の置き場と認可(0.16.0、yumemi-016-b11a)── `pub const blobs: server.Blobs` を宣言した app にだけ出す(宣言しない app の
//// 生成物は 1 字も変わらない)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「B11 媒体の一生」「契約の働き 9〜11」。
////
//// - `db/framework/blob.sql` ── 上げた媒体の記録の表の DDL。生成器が ▲ として吐き、app の DB に当てるのは DDL の便(鷹野専管)
//// - SQL の既定 `framework/blob_{attach,record,sweep}` ── `sql.mjs` に足す(app に ★ があれば勝つ)。掃除の時間(`orphan_hours`)は
////   runtime が境の時刻にして渡す
//// - `http_runtime.mjs` の `blobs`(置き場の env の名・記録・時間・認可の表)── runtime は `yumemi/server/blobs.mjs` と `http.mjs`
//// - env の表(`targets.json`)── 置き場の名(Workers は R2 の binding、Lambda は bucket の名)・endpoint・region・鍵
////
//// 第 73 条 媒体の置き場(exit 4):`orphan_hours` が 1 未満、`access` の `kind` が `[a-z][a-z0-9_]*` でない・2 つ以上、
//// `service` が無い・読みの Service でない・Args が無い、`fields` が空・重なる・Service の `Out` の欄に無い(`Out` が欄を持つ
//// 1 構成子の record でない)。置き場の名の形と Lambda の名との重なりは第 62 条(env の名)が見る。

import glance
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/glance_util as g
import yumemi/gen/model.{type App}
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}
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
      [
        // 付いた印。`record_party` なら上げた party と書く party が同じ行だけ
        #(
          "framework/blob_attach",
          "-- GENERATED from framework.blob_attach — 手で編集しない\n"
            <> "UPDATE "
            <> f
            <> ".blob SET attached_at=$2::timestamptz WHERE key=ANY($1::text[]) AND attached_at IS NULL"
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
        // 付かないまま境の時刻より前の行を、古い順に $2 行まで消して key を返す(付いていない条件を同じ文で見る)
        #(
          "framework/blob_sweep",
          "-- GENERATED from framework.blob_sweep — 手で編集しない\n"
            <> "DELETE FROM "
            <> f
            <> ".blob WHERE key IN (SELECT key FROM "
            <> f
            <> ".blob WHERE attached_at IS NULL AND created_at<$1::timestamptz ORDER BY created_at LIMIT $2::int) AND attached_at IS NULL RETURNING key;\n",
        ),
      ]
    }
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
            Some(labels) ->
              list.filter(access.fields, fn(field) {
                !list.contains(labels, field)
              })
              |> list.map(fn(field) {
                where
                <> " の欄 "
                <> field
                <> " が Service "
                <> access.service
                <> " の Out に無い"
              })
          },
        ])
    },
  ])
}

fn record_labels(
  units: List(Unit),
  service: String,
  type_name: String,
) -> Option(List(String)) {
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
          let labels =
            list.filter_map(fields, fn(field) {
              option.to_result(g.variant_field_label(field), Nil)
            })
          case list.length(labels) == list.length(fields) {
            True -> Some(labels)
            False -> None
          }
        }
        _ -> None
      }
  }
}

fn out_fields(units: List(Unit), service: String) -> Option(List(String)) {
  record_labels(units, service, "Out")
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
