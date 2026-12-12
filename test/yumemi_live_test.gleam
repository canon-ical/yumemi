//// yumemi-live-1(0.14)── 他人の書き込みを画面に届ける合図の器と札(api の側)。
//// 生成器は registry に合図の宛先の表(`live`、root の Entity を持つ Service -> [Entity, root の行の id の列])を
//// 書き、http_runtime がそれを入口へ渡し、shell が合図の器 `YumemiLive` を export する。★ の宣言と型は増えない。
//// 器・札・socket の口は workerd で回す(`yumemi_live_check.mjs`)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen/emit/back
import yumemi/gen/emit/hash
import yumemi/gen/gear
import yumemi/gen/model
import yumemi/gen/reader
import yumemi/gen/source
import yumemi/gen/stop

@external(javascript, "./yumemi_live_test_ffi.mjs", "live_check")
fn live_check() -> String

fn files_of(units: List(source.Unit)) -> List(#(String, String)) {
  let assert Ok(app) = reader.read(units)
  back.emit(app, units, hash.of(units), [], []).files
  |> list.map(fn(file) { #(file.path, file.text) })
}

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

/// 宛先は root の Entity を持つ Service だけ。作る Service(root の無い `note_create`)と一覧(`note_list`)は表に無い。
/// 0.14.1:読みの行は面の Page で `Live` に置かれた Block の読み(`server.live_reads`)だけ ── 面の無い notes では
/// root を持つ読み `note_read` も表に無く、札を返さない。書きは root を持つもの全部。
pub fn registry_has_the_live_table_test() {
  let assert Ok(units) = source.load("gen/fixtures/notes")
  let files = files_of(units)
  let registry = text_of(files, "src/gen/registry.mjs")
  string.contains(
    registry,
    "export const live = {\n  note_delete: ['note', 'id'],\n  note_edit: ['note', 'id'],\n};\n",
  )
  |> should.be_true
  string.contains(registry, "note_read: [") |> should.be_false
  string.contains(registry, "note_create: [") |> should.be_false
  string.contains(registry, "note_list: [") |> should.be_false
  let http = text_of(files, "src/gen/http_runtime.mjs")
  string.contains(http, "import { registry, live } from './registry.mjs';")
  |> should.be_true
  string.contains(http, "http({Ok,Error,registry,live,attached,")
  |> should.be_true
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(
    shell,
    "export { YumemiLive } from '../../yumemi/yumemi/server/worker.mjs';\n",
  )
  |> should.be_true
}

/// 0.14.1:`server.live_reads` に在る読み(生成器が面の `Live` の Block から足す)だけが表に載る。root の無い読みは
/// 名が在っても載らない。
pub fn registry_lists_only_live_reads_test() {
  let assert Ok(units) = source.load("gen/fixtures/notes")
  let assert Ok(app) = reader.read(units)
  let app =
    model.App(
      ..app,
      server: model.Server(..app.server, live_reads: ["note_read", "note_list"]),
    )
  let registry =
    back.emit(app, units, hash.of(units), [], []).files
    |> list.map(fn(file) { #(file.path, file.text) })
    |> text_of("src/gen/registry.mjs")
  string.contains(
    registry,
    "export const live = {\n  note_delete: ['note', 'id'],\n  note_edit: ['note', 'id'],\n  note_read: ['note', 'id'],\n};\n",
  )
  |> should.be_true
  string.contains(registry, "note_list: [") |> should.be_false
}

/// gear の DO の class に `YumemiLive` の名は使えない(生成の shell が同じ名を export する)── 第 85 条(exit 4)。
/// 0.18.0 で app の `durable_objects` が消え、重なりは gear の toml の `class` で見る。
pub fn the_class_name_is_reserved_test() {
  let base = "build/live_reserved"
  let _ = simplifile.delete(base)
  let assert Ok(_) = simplifile.create_directory_all(base <> "/app")
  let assert Ok(_) = simplifile.create_directory_all(base <> "/lv/src")
  let assert Ok(_) =
    simplifile.write(
      base <> "/app/gleam.toml",
      "name = \"app\"\nversion = \"0.1.0\"\n\n[dependencies]\nlv = { path = \"../lv\" }\n",
    )
  let assert Ok(_) =
    simplifile.write(
      base <> "/lv/gleam.toml",
      "name = \"lv\"\nversion = \"0.1.0\"\n\n[yumemi]\ngear = true\n\n[yumemi.targets.workers]\nmodule = \"live_do\"\ndurable_objects = [{ class = \"YumemiLive\", adapter = \"LiveDo\", methods = [\"get\"] }]\n",
    )
  let assert Ok(_) =
    simplifile.write(
      base <> "/lv/src/live_do.mjs",
      "export class LiveDo { get() { return 1; } }\n",
    )
  let assert Ok(units) = source.load("gen/fixtures/notes")
  let assert Ok(app) = reader.read(units)
  let notes = gear.notes(app, base <> "/app")
  let _ = simplifile.delete(base)
  notes
  |> list.any(fn(note) {
    note.class == stop.Conflict
    && string.contains(
      note.text,
      "durable_objects: the class \"YumemiLive\" collides with the signal's YumemiLive (0.14)",
    )
    && string.contains(note.text, "(article 85)")
  })
  |> should.be_true
}

/// workerd:札・socket の口(署名・期限・party・Origin)・合図・合図の失敗が書きの応答を変えないこと。
/// r2:張った socket が札の期限で閉じる・party の無い札は browser に結ぶ・前の鍵・API key の入口・★ の origin
/// hook・commit の後に投げた書き・DO の fetch が投げた socket。0.14.1:表に無い読み(公開のも)は札の header ごと無い。
/// yumemi-016-c7:期限は器に時計を渡して(`expire(now)`・`publish(now)`)見て、時刻の待ちや秒の閾値で合否を決めない。
pub fn live_on_workerd_test() {
  let out = live_check()
  string.contains(out, "NG ") |> should.be_false
  string.contains(out, "STDERR") |> should.be_false
  string.split(out, "\n") |> list.length |> should.equal(94)
}
