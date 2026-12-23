//// yumemi の生成器。`gleam run -m yumemi/gen -- <app dir> <out dir>`
////
//// 出すのは生成束 ── `src/gen/types/*`、`src/gen/query.gleam` と
//// `src/gen/query/{from,field}.gleam`、`src/gen/reads/*`、`src/gen/root/*`、
//// `db/queries/<service>/<name>.sql`(読み)、verb / phase、`src/gen/allow/*`(root が指す allow)。
//// 出力先が app そのものか app を含む dir(app が `<root>/api` にあれば `<root>/api` か `<root>`)なら、生成物を在るべき場所に
//// 置く ── back は app の下、面は面の package の下(`place`)。このとき `db/queries` へは既に在る
//// `-- GENERATED` の file だけを書く(生成器だけが出す SQL は `src/gen/sql.mjs` に束ねる ── `into_app`)。
//// 出力先が別の dir なら、back は `<out>/src/gen/..`、面は `<out>/<面>/..` に並べる。
////
//// **出力が揃わなかったら 0 で終わらない。**理由は 20 の exit code 表で分類し(`stop`)、
//// stderr と `_diagnostics.txt` の両方に同じ1行で出す。ファイル自体は書いてから止まる
//// ── 何が出て何が欠けたかを、次の便が現物で見られるようにするため。

import argv
import gleam/int
import gleam/io
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/result
import gleam/string
import simplifile
import yumemi/gen/database
import yumemi/gen/emit/allow as allow_emit
import yumemi/gen/emit/auth_app
import yumemi/gen/emit/auth_idp
import yumemi/gen/emit/auth_notes
import yumemi/gen/emit/auth_ui
import yumemi/gen/emit/back
import yumemi/gen/emit/before as before_emit
import yumemi/gen/emit/draft
import yumemi/gen/emit/entry
import yumemi/gen/emit/front as front_emit
import yumemi/gen/emit/hash
import yumemi/gen/emit/lambda as lambda_emit
import yumemi/gen/emit/manual_verb
import yumemi/gen/emit/phase
import yumemi/gen/emit/query
import yumemi/gen/emit/reads
import yumemi/gen/emit/root
import yumemi/gen/emit/seals
import yumemi/gen/emit/sql
import yumemi/gen/emit/static as static_emit
import yumemi/gen/emit/system as system_emit
import yumemi/gen/emit/typed_read
import yumemi/gen/emit/types
import yumemi/gen/emit/verb
import yumemi/gen/emit/wake as wake_emit
import yumemi/gen/emit/window as window_emit
import yumemi/gen/face
import yumemi/gen/gear
import yumemi/gen/kit
import yumemi/gen/kit/guide
import yumemi/gen/layout
import yumemi/gen/model
import yumemi/gen/reader
import yumemi/gen/reader/allow as allow_reader
import yumemi/gen/reader/cms
import yumemi/gen/reader/front
import yumemi/gen/reader/server as server_reader
import yumemi/gen/source
import yumemi/gen/static_source
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/targets

pub fn main() {
  case argv.load().arguments {
    // 0.16.0:kit の段。kit に条文を当て、`src/<kit>/gen/escapes.gleam` を書き直す(k1b の `yumemi kit check` が呼ぶ)
    ["--kit", kit_dir] -> run_kit(absolute(kit_dir))
    [app_dir, out_dir] ->
      // 面は app の隣の dir から探すので、`cd api && gleam run -m yumemi/gen -- . ..` の相対 path は先に絶対 path にする
      case run(absolute(app_dir), absolute(out_dir)) {
        Ok(#(count, [])) ->
          io.println(
            "Wrote " <> int.to_string(count) <> " files -> " <> out_dir,
          )
        Ok(#(count, notes)) -> {
          io.println(
            "Wrote " <> int.to_string(count) <> " files -> " <> out_dir,
          )
          io.println_error(stop.report(notes))
          let code = stop.worst(notes)
          io.println_error("Exit code: " <> int.to_string(code))
          halt(code)
        }
        Error(note) -> {
          io.println_error(stop.line(note))
          let code = stop.code(note.class)
          io.println_error("Exit code: " <> int.to_string(code))
          halt(code)
        }
      }
    _ -> {
      io.println_error(
        "Usage: gleam run -m yumemi/gen -- <app dir> <out dir>\n      gleam run -m yumemi/gen -- --kit <kit dir>",
      )
      halt(2)
    }
  }
}

/// kit の段の入口。exit の意味は面の生成と同じ(0・3・4・5)。
fn run_kit(kit_dir: String) -> Nil {
  case kit.run_kit(kit_dir) {
    Ok(done) -> {
      let _ = case done.written {
        [] -> Nil
        written -> {
          let _ = format_gleam(kit_dir, written)
          Nil
        }
      }
      io.println(
        "Wrote "
        <> int.to_string(list.length(done.written))
        <> " files -> "
        <> kit_dir
        <> case done.removed {
          True ->
            " (removed src/" <> done.name <> "/gen/escapes.gleam: no escapes)"
          False -> ""
        },
      )
      io.println_error(stop.report(done.notes))
      let code = stop.worst(done.notes)
      case code {
        0 -> Nil
        _ -> {
          io.println_error("Exit code: " <> int.to_string(code))
          halt(code)
        }
      }
    }
    Error(note) -> {
      io.println_error(stop.line(note))
      let code = stop.code(note.class)
      io.println_error("Exit code: " <> int.to_string(code))
      halt(code)
    }
  }
}

@external(javascript, "./gen_ffi.mjs", "locked_yumemi")
fn locked_yumemi(dir: String) -> String

@external(javascript, "./gen_ffi.mjs", "running_yumemi")
fn running_yumemi() -> String

/// 第 41 条:生成器が読み書きする package(app と面)の yumemi の lock が、走っている生成器の版と違えば名指して
/// 止める。lock(manifest.toml)の無い package は照合しない。生成器の触らない package(認証だけの package の類)は
/// 見ない(Y1 鷹野の裁き 2、段 D まで照合の外)。
pub fn lock_notes(running: String, packages: List(String)) -> List(Note) {
  case running {
    "" -> []
    _ ->
      packages
      |> list.filter_map(fn(dir) {
        case locked_yumemi(dir) {
          "" -> Error(Nil)
          locked if locked == running -> Error(Nil)
          locked ->
            Ok(Note(
              class: stop.Conflict,
              text: dir
                <> "/manifest.toml: the locked yumemi "
                <> locked
                <> " differs from the running generator "
                <> running
                <> " (article 41) — keep one version, the app's lock; run gleam update yumemi in that package",
            ))
        }
      })
  }
}

@external(javascript, "./gen_ffi.mjs", "halt")
fn halt(code: Int) -> Nil

@external(javascript, "./gen_ffi.mjs", "absolute")
fn absolute(path: String) -> String

@external(javascript, "./gen_ffi.mjs", "bundle_front")
fn bundle_front(
  out_dir: String,
  app_dir: String,
  faces: List(#(String, String)),
  accepted: List(#(String, List(String))),
) -> List(String)

/// `inner` が `outer` そのものかその下の dir か(実体の path で比べる)。
@external(javascript, "./gen_ffi.mjs", "holds_dir")
fn holds_dir(outer: String, inner: String) -> Bool

/// `from` から `to` への相対 path(同じ dir なら "")。
@external(javascript, "./gen_ffi.mjs", "relative_dir")
fn relative_dir(from: String, to: String) -> String

@external(javascript, "./gen_ffi.mjs", "sql_files")
fn sql_files(dir: String) -> List(#(String, String))

@external(javascript, "./gen_ffi.mjs", "format_gleam")
fn format_gleam(out_dir: String, files: List(String)) -> String

@external(javascript, "./gen_ffi.mjs", "emit_auth_wasm")
fn emit_auth_wasm(out_dir: String, app_dir: String) -> String

/// 生成束と、止まる理由。理由が1つでもあれば呼び手は非 0 で終わる。
pub fn generate(
  app_dir: String,
) -> Result(#(List(types.File), List(Note)), Note) {
  generate_with_faces(app_dir)
  |> result.map(fn(made) { #(made.0, made.1) })
}

/// `generate` に、見つけた面の (名, package の path) を添える(`place` が面の置き場に使う)。
fn generate_with_faces(
  app_dir: String,
) -> Result(
  #(List(types.File), List(Note), List(#(String, String)), Bool),
  Note,
) {
  use units <- result.try(
    source.load(app_dir)
    |> result.map_error(fn(error) {
      case error {
        source.ParseFailed(path: path, detail: detail) ->
          Note(class: stop.Syntax, text: path <> ": " <> detail)
        source.ReadFailed(path: path) ->
          Note(class: stop.Missing, text: path <> ": cannot be read")
      }
    }),
  )
  // 0.17.0:Service と Entity を中身で見分け、置き場を移したものを内の鍵へ写す(旧い並びだけの app は何も替えない)
  use #(units, placed) <- result.try(layout.classify(units))
  // 0.17.0:ここから先の止め(Error の 1 行)と notes の文言は、移した module の鍵の道を本当の道へ戻して出す
  generate_placed(app_dir, units, placed)
  |> result.map_error(fn(note) { layout.relocate_note(note, placed.moved) })
}

fn generate_placed(
  app_dir: String,
  units: List(source.Unit),
  placed: layout.Layout,
) -> Result(
  #(List(types.File), List(Note), List(#(String, String)), Bool),
  Note,
) {
  use app <- result.try(reader.read(units) |> result.map_error(read_note))
  let app =
    model.App(..app, moved: placed.moved)
    |> layout.key_reads
    |> auth_app.with_defaults
  use discovered <- result.try(
    face.discover(app_dir, units)
    |> result.map_error(source_note),
  )
  use static_sources <- result.try(static_sources_for_faces(
    app_dir,
    discovered.packages,
  ))
  use front_models <- result.try(
    list.try_map(discovered.packages, fn(package) {
      front.read_with_package_and_entries(
        package.name,
        face.package_name(package.path),
        package.units,
        app.services,
        app.entries,
      )
      |> result.map(fn(model) { #(package, model) })
      |> result.map_error(front_note)
    }),
  )
  // 札を出す読み(0.14.1):どこかの面の Page で `Live` に置かれた Block の読みの Service だけ
  let live_reads =
    list.flat_map(front_models, fn(item) { front_emit.live_reads(app, item.1) })
    |> list.unique
  // 面の門の数える口を back の入口の表(`http_runtime.mjs` の `pageviews`)へ渡す(0.12)
  let app =
    model.App(
      ..app,
      server: model.Server(
        ..app.server,
        counted: list.filter_map(front_models, fn(item) {
          let #(package, model_) = item
          case front_emit.gate(app, units, package, model_).pageview {
            Some(pageview) ->
              Ok(model.Counted(
                face: package.name,
                only: pageview.only,
                fields: pageview.fields,
                sink: pageview.sink,
              ))
            None -> Error(Nil)
          }
        }),
        live_reads: live_reads,
        // 0.16.0 G3:殻が import する gear の指し先ごとの module。gear の無い app は []
        gear_shells: gear.shell_modules(app, app_dir),
        // 0.18.0:Workers の殻が export する gear の DO(gear の gleam.toml の durable_objects)。宣言の無い app は []
        gear_objects: gear.objects(app, app_dir),
      ),
    )
  let hashes = hash.of(units)
  let app_queries = sql_files(app_dir <> "/db/queries")
  // 生成の key.gleam を書く Entity(第 63 条の `Key(<Entity>)`・第 64 条は同じ判定を引く、B2a のゲート 2 の P1-2)
  let keyed = back.keyed_entities(app)
  let keyed_names = list.map(keyed, fn(item) { { item.0 }.type_name })
  let allow_usages = allow_reader.read(units)
  let entry_output = entry.emit(app, hashes)
  let lock =
    lock_notes(running_yumemi(), [
      app_dir,
      ..list.map(discovered.packages, fn(package) { package.path })
    ])
  let front_notes =
    list.append(
      list.append(lock, discovered.notes),
      list.flat_map(front_models, fn(item) {
        let #(package, model) = item
        list.flatten([
          front.notes(model, app.services),
          front_emit.route_notes(app, package.name, model, hashes),
          front_emit.gate_notes(app, units, package, model),
          front_emit.interactive_notes(app, units, package, model, hashes),
          front_emit.surface_notes(app, units, package, model),
          front_emit.live_notes(app, package, model),
          // 0.16.0:kit の条文(第 46〜52 条)と、kit に当てる ★ の記述面の条文
          kit.face_notes(package),
        ])
        // 止めの文言の案内の 2 段目を、この面の kit と置き場の kit の名で埋める
        |> guide.fill(kit.face_kit_names(package), kit.home_kit_names(package))
      }),
    )
  let front_notes =
    list.append(front_notes, front_emit.decoder_notes(app, units))
  let collision_notes =
    list.map(query.collisions(app), fn(entry) {
      let #(module, name) = entry
      Note(
        class: stop.Conflict,
        text: module
          <> ": the name "
          <> name
          <> " collides — rename one; constructors share one namespace per module",
      )
    })
  let notes =
    list.flatten([
      // 0.17.0:外で `pub const effect` を持つのに Service の印が無い module(exit 0)。当たらない app は 1 行も出さない
      layout.unmarked_notes(units),
      front_notes,
      verb.notes(app),
      reader.missing_key_notes(units),
      reader.entry_notes(app),
      server_reader.notes(app),
      // 0.16.0 B9:面が数える口の Service を呼ぶ形(第 67 条)
      server_reader.counted_call_notes(
        app,
        list.map(front_models, fn(item) {
          let #(package, model) = item
          #(
            package.name,
            list.append(
              model.services,
              list.flat_map(model.components, fn(component) {
                list.append(
                  list.map(component.calls, front.call_target_name),
                  case component.reloads {
                    Some(reloads) -> [reloads.read]
                    None -> []
                  },
                )
              }),
            ),
          )
        }),
      ),
      // 0.16.0:手書きの verb の口(第 63 条)と生成の key.gleam の名(第 64 条)。宣言の無い app は 1 行も出さない
      manual_verb.notes(app, app_queries, keyed_names),
      // 0.16.0:型から写す読み(第 68 条)と、Entity でない returns の B1b の待ちの行。宣言の無い app は 1 行も出さない
      typed_read.notes(app, units, app_queries, keyed_names),
      reader.key_name_notes(app, keyed),
      // 0.16.0:アプリの間の読みの入口(第 69 条、yumemi-016-c9)。宣言の無い app は 1 行も出さない。名から作る env・
      // binding の名は、他の宣言が読む名(`targets.declared_env_rows`)とも突き合わせる(r3)
      system_emit.notes(app, units, targets.declared_env_rows(app)),
      targets.notes(
        app,
        list.map(discovered.packages, fn(package) {
          #(package.name, package.path)
        }),
        fn(path) { simplifile.is_file(path) == Ok(True) },
      ),
      // 0.20.0:DB の口の宣言(第 91 条)。`database` を宣言しない app は 1 行も出さない
      database.notes(app),
      // F1:認証の宣言(第 92〜104 条)。`auth` 未宣言かつ AuthCall/AuthTask 無しの app は 1 行も出さない
      auth_notes.notes(
        app,
        auth_notes.Context(
          units: units,
          entry_pages: face.http_entries(units)
            |> list.map(fn(e) { #(e.name, e.pages) }),
          face_dirs: list.map(discovered.packages, fn(package) {
            #(package.name, package.path)
          }),
          face_page_routes: list.map(front_models, fn(item) {
            let #(package, model) = item
            #(package.name, list.map(model.pages, fn(page) { page.url }))
          }),
          face_units: list.map(discovered.packages, fn(package) {
            #(package.name, package.units)
          }),
          app_queries: app_queries,
          file_exists: fn(path) { simplifile.is_file(path) == Ok(True) },
          read_file: fn(path) {
            simplifile.read(path) |> result.replace_error(Nil)
          },
        ),
      ),
      // 0.16.0:gear の条文(第 53〜57 条)。gear を使わない app は 1 行も出さない
      gear.notes(app, app_dir),
      // 0.16.0:入口の前段(第 74・75 条、yumemi-016-b7)。`before` を宣言しない app は ★ を読まず 1 行も出さない
      before_emit.notes(app, app_dir),
      // 0.16.0 B12a:持ち主ごとの鍵(第 76・77 条)。`seals` も `OwnerKey` の欄も無い app は 1 行も出さない
      seals.notes(app),
      // 0.16.0:行ごとの時刻の起床(第 79・80 条、yumemi-016-b5)。`wakes` を宣言しない app は 1 行も出さない
      wake_emit.notes(app, app_queries),
      // 0.16.0:cron の Args の窓(第 81・82 条、yumemi-016-b14)。`Windowed` を宣言しない app は 1 行も出さない
      window_emit.notes(app),
      cms.notes(app, units),
      collision_notes,
      root.notes(app),
      allow_emit.notes(app, allow_usages),
      sql.notes(app, hashes),
      entry_output.notes,
    ])
  let made =
    list.flatten([
      types.emit(app.value_types, hashes.types),
      draft.emit(app, hashes),
      query.emit(app, hashes.entities),
      entry_output.files,
      list.flat_map(front_models, fn(item) {
        let #(package, model) = item
        let static_files = case static_sources {
          Some(sources) ->
            static_emit.emit_present(package.name, sources, package.units)
          None -> []
        }
        list.append(
          front_emit.emit(app, units, package, model, hashes),
          static_files,
        )
      }),
      reads.emit(app, hashes),
      sql.emit(app, hashes),
      phase.emit(app, hashes.entities),
      verb.emit(app, hashes),
      manual_verb.emit(app, hashes),
      verb.sql(app, hashes),
      root.emit(app, hashes),
      allow_emit.emit(app, allow_usages, units),
      seals.files(app),
    ])
  let back_output = back.emit(app, units, hashes, app_queries, made)
  // IdP の生成物(`auth` を宣言した app だけ)。Lambda の版の印へは「この回に生成器が書く道」として渡す ── 渡さないと、
  // 前の回に書いた `src/gen/auth/*` が ★ に数えられ、続けて 2 回 gen すると印が替わる
  // GateBrand のロゴ・CSS が読めないときは止める(Brand は従来どおり既定の見た目へ落とす)
  use auth_ui_opt <- result.try(case app.server.auth {
    None -> Ok(None)
    Some(auth) ->
      case
        list.find(front_models, fn(item) { { item.0 }.name == auth.brand.face })
      {
        Ok(#(pkg, fmodel)) ->
          case
            auth_ui.build_for_brand(auth.brand, fmodel.shell, pkg.path),
            auth.brand
          {
            Ok(built), _ -> Ok(Some(built))
            Error(reason), model.GateBrand(..) ->
              Error(Note(
                class: stop.Missing,
                text: "src/server.gleam: " <> reason,
              ))
            Error(_), model.Brand(..) -> Ok(None)
          }
        Error(_) ->
          case auth.brand {
            model.GateBrand(css: Some(_), ..)
            | model.GateBrand(logo: Some(_), ..) ->
              Error(Note(
                class: stop.Missing,
                text: "src/server.gleam: GateBrand face `"
                  <> auth.brand.face
                  <> "` was not found, so its logo / css cannot be read",
              ))
            _ -> Ok(None)
          }
      }
  })
  let auth_files = case app.server.auth {
    None -> []
    Some(_) ->
      auth_idp.emit_with_ui(
        app,
        units,
        hashes,
        face.package_name(app_dir),
        auth_ui_opt,
      )
  }
  let needs_auth_wasm = case app.server.auth {
    None -> False
    Some(auth) -> {
      let has_workers = case app.server.targets {
        None -> True
        Some(ts) -> list.contains(ts, model.WorkersTarget)
      }
      has_workers && auth_idp.has_password_method(auth)
    }
  }
  // 0.16.0:`Lambda` を宣言した app だけ、Lambda の殻・deploy の表を足し、版の印の input を ★ まで含めた hash にする
  // (yumemi-016-c4b)。宣言しない app は back の生成物をそのまま返す
  let #(back_files, lambda_notes) =
    lambda_emit.emit(
      app,
      units,
      hashes,
      app_queries,
      list.append(made, auth_files),
      back_output.files,
      lambda_stars(app, app_dir),
      dir_name(app_dir),
      lambda_faces(app, app_dir, discovered.packages),
    )
  let back_output = back.Output(files: back_files, notes: back_output.notes)
  // 0.17.0:生成物の中の在処の字だけを、内の鍵から本当の道へ戻す(`_diagnostics.txt` には掛けない)
  let written =
    layout.relocate(list.flatten([made, back_output.files, auth_files]), placed)
  // 移した module の止めと警告の文言は本当の道で出す(`leftovers` は鍵の道そのものを名指すので戻さない)
  let notes =
    list.flatten([
      layout.relocate_notes(
        list.flatten([notes, back_output.notes, lambda_notes]),
        placed,
      ),
      layout.leftovers(written, placed),
    ])
  let diagnostics = case notes {
    [] -> []
    _ -> [
      types.File(
        path: "_diagnostics.txt",
        text: stop.report(notes)
          <> "\nExit code: "
          <> int.to_string(stop.worst(notes))
          <> "\n",
      ),
    ]
  }
  Ok(#(
    list.flatten([written, diagnostics]),
    notes,
    list.map(discovered.packages, fn(package) { #(package.name, package.path) }),
    needs_auth_wasm,
  ))
}

/// ★ の JS(`Lambda` を宣言した app だけ読む ── 宣言しない app の生成は今までと同じ file しか読まない)
fn lambda_stars(app: model.App, app_dir: String) -> List(#(String, String)) {
  case app.server.targets {
    Some(declared) ->
      case targets.has_lambda(declared) {
        True -> lambda_emit.star_scripts(app_dir)
        False -> []
      }
    None -> []
  }
}

/// Lambda の 1 つの関数に入れる面(`Lambda` を宣言した app だけ面の `priv/static` を読む、yumemi-016-c8)
fn lambda_faces(
  app: model.App,
  app_dir: String,
  packages: List(face.Package),
) -> List(lambda_emit.Face) {
  case app.server.targets {
    Some(declared) ->
      case targets.has_lambda(declared) {
        True ->
          list.map(packages, fn(package) {
            lambda_emit.Face(
              name: package.name,
              dir: relative_dir(app_dir, package.path),
              package: face.package_name(package.path),
              statics: lambda_emit.static_files(package.path),
            )
          })
        False -> []
      }
    None -> []
  }
}

/// 警告の頭に出す app の名(app の dir を解いてから最後の名 ── `.` も `api` になる)
fn dir_name(dir: String) -> String {
  lambda_emit.app_label(dir)
}

fn read_note(error: reader.Error) -> Note {
  case error {
    reader.NoTypesModule ->
      Note(class: stop.Missing, text: "src/types.gleam: the file is missing")
    reader.NoKeyFunction(module: module) ->
      Note(
        class: stop.Missing,
        text: module
          <> ": no key function — put declarations of types outside the ER in src/types.gleam (src/entity/** holds Entities only)",
      )
    reader.NoEntityType(module: module) ->
      Note(
        class: stop.Missing,
        text: module <> ": cannot read the Entity record type",
      )
    reader.Unsupported(where: where, detail: detail) ->
      Note(class: stop.Conflict, text: where <> ": " <> detail)
    reader.Vocabulary(where: where, detail: detail) ->
      Note(class: stop.Vocabulary, text: where <> ": " <> detail)
    reader.Internal(where: where, detail: detail) ->
      Note(class: stop.NotImplemented, text: where <> ": " <> detail)
  }
}

fn source_note(error: source.Error) -> Note {
  case error {
    source.ParseFailed(path: path, detail: detail) ->
      Note(class: stop.Syntax, text: path <> ": " <> detail)
    source.ReadFailed(path: path) ->
      Note(class: stop.Missing, text: path <> ": cannot be read")
  }
}

fn static_sources_for_faces(
  app_dir: String,
  packages: List(face.Package),
) -> Result(Option(static_source.Present), Note) {
  case packages {
    [] -> Ok(None)
    _ ->
      static_source.load_present(app_dir)
      |> result.map(Some)
      |> result.map_error(static_source.note)
  }
}

fn front_note(error: front.Error) -> Note {
  case error {
    front.Unsupported(where: where, detail: detail) ->
      Note(class: stop.Conflict, text: where <> ": " <> detail)
  }
}

fn run(app_dir: String, out_dir: String) -> Result(#(Int, List(Note)), Note) {
  use #(generated, notes, face_dirs, needs_auth_wasm) <- result.try(
    generate_with_faces(app_dir),
  )
  let in_place = holds_dir(out_dir, app_dir)
  let placement = case in_place {
    True ->
      Placement(
        app: relative_dir(out_dir, app_dir),
        faces: list.map(face_dirs, fn(face) {
          #(face.0, relative_dir(out_dir, face.1))
        }),
      )
    False -> Placement(app: "", faces: [])
  }
  let faces =
    generated
    |> list.filter_map(fn(file) {
      case string.ends_with(file.path, "/priv/static/_yumemi/client.mjs") {
        True -> first_segment(file.path)
        False -> Error(Nil)
      }
    })
    |> list.unique
    |> list.map(fn(face) { #(face, face_dir(placement, face)) })
  let files =
    into_app(generated, in_place, fn(path) {
      case simplifile.read(out_dir <> "/" <> place(placement, path)) {
        Ok(text) -> string.starts_with(text, "-- GENERATED")
        Error(_) -> False
      }
    })
    |> list.map(fn(file) {
      types.File(..file, path: place(placement, file.path))
    })
  use _ <- result.try(
    simplifile.create_directory_all(out_dir)
    |> result.map_error(io_note),
  )
  use _ <- result.try(
    list.try_each(files, fn(file) {
      let full = out_dir <> "/" <> file.path
      let dir = parent(full)
      use _ <- result.try(simplifile.create_directory_all(dir))
      simplifile.write(full, file.text)
    })
    |> result.map_error(io_note),
  )
  let gleam_files =
    files
    |> list.filter_map(fn(file) {
      case string.ends_with(file.path, ".gleam") {
        True -> Ok(file.path)
        False -> Error(Nil)
      }
    })
  use _ <- result.try(case format_gleam(out_dir, gleam_files) {
    "" -> Ok(Nil)
    detail ->
      Error(Note(
        class: stop.NotImplemented,
        text: "gleam format failed: " <> detail,
      ))
  })
  // 第 52 条:束ねたときの入力は、面自身と yumemi の側・kit・許しの表の build の中だけ
  let accepted =
    list.map(face_dirs, fn(face) { #(face.0, kit.bundle_accepted(face.1)) })
  let bundle_errors = bundle_front(out_dir, app_dir, faces, accepted)
  let wasm_notes = case needs_auth_wasm {
    False -> []
    True -> {
      let wasm_out = case placement.app {
        "" -> out_dir
        rel -> out_dir <> "/" <> rel
      }
      case emit_auth_wasm(wasm_out, app_dir) {
        "" -> []
        detail -> [Note(class: stop.Missing, text: detail)]
      }
    }
  }
  let all_notes = list.flatten([notes, wasm_notes, bundle_notes(bundle_errors)])
  use _ <- result.try(case wasm_notes, bundle_errors {
    [], [] -> Ok(Nil)
    _, _ ->
      simplifile.write(
        out_dir <> "/_diagnostics.txt",
        stop.report(all_notes)
          <> "\nExit code: "
          <> int.to_string(stop.worst(all_notes))
          <> "\n",
      )
      |> result.map_error(io_note)
  })
  Ok(#(list.length(files), all_notes))
}

pub fn bundle_notes(errors: List(String)) -> List(Note) {
  list.map(errors, fn(error) {
    let class = case
      value_source_bundle_error(error),
      string.contains(error, "esbuild is not in the face's node_modules"),
      string.contains(error, "(article 52)")
    {
      True, _, _ -> stop.ValueSource
      _, True, _ -> stop.Missing
      _, _, True -> stop.Conflict
      False, False, False -> stop.NotImplemented
    }
    Note(class: class, text: error)
  })
}

fn value_source_bundle_error(error: String) -> Bool {
  string.contains(error, "/src/gen/load/")
  && {
    string.contains(error, "view(Nil)")
    || string.contains(error, "space_title.view(it.space_list)")
  }
}

/// 生成物の置き場。`app` は出力先から app への相対(別の dir に出すなら "")、`faces` は面の名から
/// 面の package への相対(別の dir に出すなら空 ── 面は `<out>/<面>/..`)。
pub type Placement {
  Placement(app: String, faces: List(#(String, String)))
}

/// 生成束の path(back は app からの相対、面は `<面>/..`)を、出力先からの相対に直す。
pub fn place(placement: Placement, path: String) -> String {
  case path {
    "_diagnostics.txt" -> path
    _ -> {
      let face = case string.split_once(path, "/") {
        Ok(#(first, rest)) ->
          list.key_find(placement.faces, first)
          |> result.map(fn(dir) { join(dir, rest) })
        Error(_) -> Error(Nil)
      }
      case face {
        Ok(placed) -> placed
        Error(_) -> join(placement.app, path)
      }
    }
  }
}

fn face_dir(placement: Placement, face: String) -> String {
  list.key_find(placement.faces, face) |> result.unwrap(face)
}

fn join(dir: String, path: String) -> String {
  case dir {
    "" -> path
    _ -> dir <> "/" <> path
  }
}

fn first_segment(path: String) -> Result(String, Nil) {
  case string.split(path, "/") {
    [first, ..] -> Ok(first)
    [] -> Error(Nil)
  }
}

/// 出力先が app そのもののとき、`db/queries/**` へは既に在る file だけを書く(WGy r4、鷹野の裁定 1 (c))。
/// 生成器だけが出す SQL は `src/gen/sql.mjs` に束ねてあるので、app の `db/queries` には増やさない。
/// 既に在る file のうち上書きするのは `-- GENERATED` を名乗るもの(`generated` が真)だけで、★ の手書きは
/// そのまま残す(`back` の `bundle` と同じ規則 ── app の SQL が勝つのは ★ だけ)。出力先が別の dir なら全部を書く。
pub fn into_app(
  files: List(types.File),
  app: Bool,
  generated: fn(String) -> Bool,
) -> List(types.File) {
  case app {
    False -> files
    True ->
      list.filter(files, fn(file) {
        !string.starts_with(file.path, "db/queries/") || generated(file.path)
      })
  }
}

fn io_note(error: simplifile.FileError) -> Note {
  Note(
    class: stop.NotImplemented,
    text: "cannot write: " <> string.inspect(error),
  )
}

fn parent(path: String) -> String {
  let parts = string.split(path, "/")
  case list.length(parts) {
    0 | 1 -> "."
    length ->
      parts
      |> list.take(length - 1)
      |> string.join("/")
  }
}
