//// `Sealed` の持ち主ごとの鍵(0.16.0、yumemi-016-b12a)── `pub const seals: List(server.Seal)` を宣言した app にだけ出す(宣言しない
//// app の生成物は 1 字も変わらない)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の「B12 `Sealed` の持ち主ごとの鍵」。
////
//// - `db/framework/seal_<name>.sql` ── 持ち主ごとの DEK の表 `framework.<name>_key` の DDL。生成器が ▲ として吐き、app の DB に
////   当てるのは DDL の便(鷹野専管)
//// - SQL の既定 `framework/seal_<name>_{get,put}` ── `sql.mjs` に足す(app に ★ があれば勝つ)
//// - `runtime.mjs` の `seals`(名 → kek・previous)── runtime は `yumemi/server/seal.mjs`
//// - verb の穴 `['owner_sealed', prop, [seal, Entity, 持ち主の prop | null]]`(`verb.gleam`)、decoder の
////   `sealedOwner(..)`(`codec.gleam`)
////
//// 第 76 条 封じの宣言(exit 4):`name` が `[a-z_][a-z0-9_]*` でない・重なる、`kek` が空、`previous` が `kek` と同じ、
//// `PerOwner` の `entity` が Entity に無い・key が 1 つでない。env の名の形と重なりは第 62 条が見る
//// 第 77 条 持ち主ごとの欄(exit 4):`Sealed(String, OwnerKey)` の欄の Entity が、どの `seals` の持ち主でもなく持ち主への関係
//// (Option でも List でもない `Held` / `Has`)も持たない・2 つ以上の `seals` に当たる・その欄を 2 つ以上持つ(AAD は欄の名を
//// 持たない)・key が 1 つでない、欄が `Option` か `List`、`seals` を宣言していない
////
//// 鍵の替え(yumemi-016-b12b):cron の `Rekey(seal:)` を宣言した封じにだけ SQL の既定 `framework/seal_<name>_rekey_{page,swap,count}`
//// を足し、`cron_runtime.mjs` の仕事 `rekey<Name>` が framework の `cron.rekey`(`server/seal.mjs` の `rekeySeal`)を呼ぶ。
//// 第 84 条 鍵の替えの宣言(exit 4):`Rekey` の `seal` が `seals` の `name` に無い、その封じが `previous` を持たない(包み直す前の鍵が無い)

import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/result
import gleam/string
import yumemi/gen/digest
import yumemi/gen/emit/types.{type File, File}
import yumemi/gen/model.{type App, type Entity}
import yumemi/gen/stop.{type Note, Note}
import yumemi/schema

/// 宣言した app か
pub fn declared(app: App) -> Bool {
  app.server.seals != []
}

/// 型が `Sealed(String, OwnerKey)` か
pub fn owner_type(type_ref: model.TypeRef) -> Bool {
  case type_ref.name, type_ref.parameters {
    "Sealed", [_, model.NamedShape(name: "OwnerKey", ..)] -> True
    _, _ -> False
  }
}

/// 列 1 本が `Sealed(String, OwnerKey)` か
pub fn owner_field(field: model.FieldDef) -> Bool {
  case field.value {
    model.TypeValue(reference) -> owner_type(reference)
    _ -> False
  }
}

fn owner_props(entity: Entity) -> List(model.Prop) {
  list.filter(entity.props, fn(prop) {
    case prop.kind {
      model.ValueProp(type_ref) -> owner_type(type_ref)
      _ -> False
    }
  })
}

/// Entity の欄が使う封じ:(封じ, 持ち主への関係の Property)。持ち主が Entity 自身なら関係は None。当たりが 1 つでなければ Error
pub fn seal_of(
  app: App,
  entity: Entity,
) -> Result(#(model.Seal, Option(String)), Nil) {
  let found =
    list.flat_map(app.server.seals, fn(seal) {
      let model.PerOwner(entity: owner) = seal.dek
      case owner == entity.module {
        True -> [#(seal, None)]
        False ->
          list.filter_map(entity.props, fn(prop) {
            case prop.kind, prop.optional, prop.repeated {
              model.RelProp(kind: model.Held, target_module: target, ..),
                False,
                False
              | model.RelProp(kind: model.Has, target_module: target, ..),
                False,
                False
              if target == owner
              -> Ok(#(seal, Some(prop.name)))
              _, _, _ -> Error(Nil)
            }
          })
      }
    })
  case found {
    [one] -> Ok(one)
    _ -> Error(Nil)
  }
}

pub fn files(app: App) -> List(File) {
  list.map(app.server.seals, fn(seal) {
    File(path: "db/framework/seal_" <> seal.name <> ".sql", text: ddl(seal))
  })
}

fn owner_column(seal: model.Seal) -> String {
  let model.PerOwner(entity: owner) = seal.dek
  owner <> "_id"
}

/// header の hash は DDL の本文から(app の入力は封じの名と持ち主だけ)。
fn ddl(seal: model.Seal) -> String {
  let body = ddl_body(seal)
  "-- GENERATED from yumemi framework.seal_key [sha256:"
  <> digest.short(body)
  <> "] — do not edit\n"
  <> body
}

fn ddl_body(seal: model.Seal) -> String {
  let f = schema.framework
  let model.PerOwner(entity: owner) = seal.dek
  let table = seal.name <> "_key"
  let column = owner_column(seal)
  "-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One DEK row per owner row (Entity `" <> owner <> "`) of seal `" <> seal.name <> "`.
-- The DEK is 32 random bytes wrapped with AES-GCM under the KEK (`" <> seal.kek <> "`) (version 1 byte, nonce 12 bytes, ciphertext and tag); the AAD is
-- `" <> seal.name <> "_key` and the owner's key. key_id is the `sha256:` fingerprint of the wrapping KEK. The runtime creates the row when it first seals (outside the write
-- transaction), so there is no foreign key to the owner's table (so the owner and the sealed value can be made in the same request).
CREATE SCHEMA IF NOT EXISTS " <> f <> ";

CREATE TABLE IF NOT EXISTS " <> f <> "." <> table <> " (
  " <> column <> " text NOT NULL,
  dek bytea NOT NULL CHECK (octet_length(dek) BETWEEN 16 AND 256),
  key_id text NOT NULL CHECK (char_length(key_id) BETWEEN 1 AND 80),
  CONSTRAINT " <> table <> "_pkey PRIMARY KEY (" <> column <> ")
);
"
}

/// cron の `Rekey(seal:)` の封じの名(宣言の順、重なりは 1 つ)
pub fn rekeyed(app: App) -> List(String) {
  list.flat_map(app.server.cron, fn(cron) {
    list.filter_map(cron.jobs, fn(job) {
      case job {
        model.RekeyJob(seal: seal) -> Ok(seal)
        _ -> Error(Nil)
      }
    })
  })
  |> list.unique
}

pub fn queries(app: App) -> List(#(String, String)) {
  let f = schema.framework
  let rekeyed = rekeyed(app)
  list.flat_map(app.server.seals, fn(seal) {
    let table = f <> "." <> seal.name <> "_key"
    let column = owner_column(seal)
    let rekey = case list.contains(rekeyed, seal.name) {
      True -> rekey_queries(seal, table, column)
      False -> []
    }
    // 持ち主の鍵の穴に型を付けない ── 既にある表の列(musearch の `framework.chat_key` は uuid)にも text の列にも合う
    list.append([
      #(
        "framework/seal_" <> seal.name <> "_get",
        "-- GENERATED from framework.seal_get — do not edit\n"
          <> "SELECT encode(dek,'hex') AS dek, key_id FROM "
          <> table
          <> " WHERE "
          <> column
          <> "=$1;\n",
      ),
      // 同時の 2 本は 1 本だけ入る。負けた側(0 行)は get で入った行を読み直す
      #(
        "framework/seal_" <> seal.name <> "_put",
        "-- GENERATED from framework.seal_put — do not edit\n"
          <> "INSERT INTO "
          <> table
          <> "("
          <> column
          <> ",dek,key_id) VALUES($1,decode($2,'hex'),$3) ON CONFLICT ("
          <> column
          <> ") DO NOTHING RETURNING "
          <> column
          <> ";\n",
      ),
    ], rekey)
  })
}

/// 鍵の替えの 3 文(yumemi-016-b12b)。頁は `previous` の key_id の行を持ち主の順に(`$3` は開けずに残した行の数で、その分を
/// 飛ばす)、持ち主は DB の字(`::text`)で返す ── 包みの AAD は書きと同じ字。swap は持ち主・古い dek・古い key_id を条件にした
/// CAS(読んでから消された行・別の起床が先に包み直した行は 0 行)。count は残りの行と、どちらの key_id とも違う行
fn rekey_queries(
  seal: model.Seal,
  table: String,
  column: String,
) -> List(#(String, String)) {
  let key = "framework/seal_" <> seal.name <> "_rekey_"
  [
    #(
      key <> "page",
      "-- GENERATED from framework.seal_rekey_page — do not edit\n"
        <> "SELECT "
        <> column
        <> "::text AS owner, encode(dek,'hex') AS dek, key_id FROM "
        <> table
        <> " WHERE key_id=$1 ORDER BY "
        <> column
        <> " LIMIT $2 OFFSET $3;\n",
    ),
    #(
      key <> "swap",
      "-- GENERATED from framework.seal_rekey_swap — do not edit\n"
        <> "UPDATE "
        <> table
        <> " SET dek=decode($2,'hex'), key_id=$3 WHERE "
        <> column
        <> "=$1 AND dek=decode($4,'hex') AND key_id=$5 RETURNING "
        <> column
        <> ";\n",
    ),
    #(
      key <> "count",
      "-- GENERATED from framework.seal_rekey_count — do not edit\n"
        <> "SELECT count(*) FILTER (WHERE key_id<>$1)::integer AS remaining, "
        <> "count(*) FILTER (WHERE key_id<>$1 AND ($2::text IS NULL OR key_id<>$2))::integer AS unknown FROM "
        <> table
        <> ";\n",
    ),
  ]
}

/// `cron_runtime.mjs` の仕事が framework に渡す封じの字(`{name,kek,previous}`)。`seals` に無い名は None(第 84 条が止める)
pub fn seal_js(app: App, name: String) -> Option(String) {
  list.find(app.server.seals, fn(seal) { seal.name == name })
  |> option.from_result
  |> option.map(seal_literal)
}

fn seal_literal(seal: model.Seal) -> String {
  "{name:"
  <> quoted(seal.name)
  <> ",kek:"
  <> quoted(seal.kek)
  <> ",previous:"
  <> case seal.previous {
    Some(previous) -> quoted(previous)
    None -> "null"
  }
  <> "}"
}

/// `runtime.mjs` の spec の `seals` の欄(宣言の無い app は空の字)
pub fn spec_js(app: App) -> String {
  case app.server.seals {
    [] -> ""
    seals ->
      "const seals={"
      <> string.join(
        list.map(seals, fn(seal) { seal.name <> ":" <> seal_literal(seal) }),
        ",",
      )
      <> "};\n"
  }
}

/// verb の穴の 3 つ目(`[seal, Entity, 持ち主の prop | null, 持ち主の列の型, 行の鍵の列の型]`)。`kind` は Property の名から
/// 列の SQL の型。runtime は型で持ち主・行の鍵を DB が返す字に揃えてから AAD と DEK の引きに使う(uuid は小文字)
pub fn token_js(
  app: App,
  entity: Entity,
  kind: fn(String) -> String,
) -> String {
  case seal_of(app, entity) {
    Ok(#(seal, owner)) ->
      "["
      <> quoted(seal.name)
      <> ","
      <> quoted(entity.module)
      <> ","
      <> case owner {
        Some(prop) -> quoted(prop)
        None -> "null"
      }
      <> ","
      <> quoted(kind(option.unwrap(owner, entity.key_prop)))
      <> ","
      <> quoted(kind(entity.key_prop))
      <> "]"
    Error(_) -> "null"
  }
}

/// decoder の式(`raw` は欄の列の JS の式、`column` は Property の列)。当たる封じが無ければ Error
pub fn decoder_js(
  app: App,
  entity: Entity,
  raw: String,
  column: fn(String) -> String,
) -> Result(String, String) {
  case seal_of(app, entity), entity.key_props {
    Ok(#(seal, owner)), [key] -> {
      let owner_raw = case owner {
        Some(prop) -> "r." <> column(prop)
        None -> "r." <> column(key)
      }
      Ok(
        "sealedOwner("
        <> raw
        <> ","
        <> quoted(seal.name)
        <> ","
        <> quoted(entity.module)
        <> ","
        <> owner_raw
        <> ",r."
        <> column(key)
        <> ")",
      )
    }
    _, _ -> Error(entity.module <> ": Sealed(String, OwnerKey) does not match exactly one seal")
  }
}

/// decoder が `sealedOwner` を使う app か(codec の import)
pub fn used(app: App) -> Bool {
  list.any(app.entities, fn(entity) { owner_props(entity) != [] })
}

fn quoted(text: String) -> String {
  "'"
  <> text
  |> string.replace("\\", "\\\\")
  |> string.replace("'", "\\'")
  <> "'"
}

fn snake_name(name: String) -> Bool {
  case string.to_graphemes(name) {
    [] -> False
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz_", first)
      && list.all(rest, fn(c) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", c)
      })
  }
}

/// 第 76 条・第 77 条・第 84 条
pub fn notes(app: App) -> List(Note) {
  list.append(seal_notes(app), rekey_notes(app))
}

/// 第 84 条 鍵の替えの宣言
fn rekey_notes(app: App) -> List(Note) {
  list.filter_map(rekeyed(app), fn(name) {
    let found = case list.find(app.server.seals, fn(seal) { seal.name == name }) {
      Error(_) -> Ok("seals has no name \"" <> name <> "\"")
      Ok(model.Seal(previous: None, ..)) ->
        Ok("seal " <> name <> " has no previous (no key to rewrap from)")
      Ok(_) -> Error(Nil)
    }
    result.map(found, fn(text) {
      Note(
        class: stop.Conflict,
        text: "server.gleam: Rekey(seal: \""
          <> name
          <> "\"): "
          <> text
          <> " (article 84)",
      )
    })
  })
}

fn seal_notes(app: App) -> List(Note) {
  let names = list.map(app.server.seals, fn(seal) { seal.name })
  let declarations =
    list.flat_map(app.server.seals, fn(seal) {
      let model.PerOwner(entity: owner) = seal.dek
      let name = case snake_name(seal.name) {
        True -> []
        False -> ["name \"" <> seal.name <> "\" is not a name of the form [a-z_][a-z0-9_]*"]
      }
      let twice = case list.count(names, fn(other) { other == seal.name }) > 1 {
        True -> ["name \"" <> seal.name <> "\" appears more than once"]
        False -> []
      }
      let kek = case seal.kek == "", seal.previous {
        True, _ -> [seal.name <> " has an empty kek"]
        False, Some(previous) if previous == seal.kek -> [
          seal.name <> " has previous equal to kek \"" <> seal.kek <> "\"",
        ]
        False, _ -> []
      }
      let entity = case
        list.find(app.entities, fn(entity) { entity.module == owner })
      {
        Error(_) -> [
          seal.name <> ": PerOwner(entity: \"" <> owner <> "\") is not an Entity",
        ]
        Ok(found) ->
          case found.key_props {
            [_] -> []
            _ -> [seal.name <> ": owner " <> owner <> " does not have exactly one key"]
          }
      }
      list.flatten([name, twice, kek, entity])
    })
    |> list.unique
    |> list.map(fn(text) {
      Note(
        class: stop.Conflict,
        text: "server.gleam: seals: " <> text <> " (article 76)",
      )
    })
  let fields =
    list.flat_map(app.entities, fn(entity) {
      case owner_props(entity) {
        [] -> []
        props -> {
          let shape =
            list.filter_map(props, fn(prop) {
              case prop.optional || prop.repeated {
                True ->
                  Ok(prop.name <> " is an Option or a List (a per-owner field is one value)")
                False -> Error(Nil)
              }
            })
          let count = case props {
            [_, _, ..] -> [
              "more than one Sealed(String, OwnerKey) field (the AAD does not carry the field name)",
            ]
            _ -> []
          }
          let seal = case app.server.seals, seal_of(app, entity) {
            [], _ -> ["seals is not declared"]
            _, Ok(_) -> []
            _, Error(_) -> [
              "does not match exactly one seal (a seal matches when its PerOwner entity is this Entity, or the target of a Held / Has relation that is neither Option nor List)",
            ]
          }
          let key = case entity.key_props {
            [_] -> []
            _ -> ["does not have exactly one key (the AAD is the row's one key)"]
          }
          list.flatten([shape, count, seal, key])
          |> list.map(fn(text) {
            Note(
              class: stop.Conflict,
              text: "entity/"
                <> entity.module
                <> ".gleam: "
                <> text
                <> " (article 77)",
            )
          })
        }
      }
    })
  list.append(declarations, fields)
}
