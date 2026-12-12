//// yumemi-019-y4(0.19.0 の便 Y4)── 生成器が exit 0 で通したのに wrangler の build で落ちる形を塞ぐ。
//// wake の Service 名の最後の `_` の後ろと読みが同じ 2 つ(`note_wake` と `memo_wake` の `due`)は、短い仕事の名が
//// どちらも `wakeDue` になり、`cron_runtime.mjs` に同じ関数が 2 つ出ていた(`The symbol "wakeDue" has already been
//// declared`)。ぶつかる仕事だけ Service の名の全体 + 読みの名にする。ぶつからない app の名は変わらない
//// (both_targets の `wakeDue`、`yumemi_016_b5_test` の `publishDue`、fixture の生成物は
//// `gen/scripts/regen-fixture.mjs --check`)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/back
import yumemi/gen/model
import yumemi/gen/stop

const fixture = "gen/fixtures/both_targets"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_019_y4_test_ffi.mjs", "bundle")
fn bundle(dir: String, entries: String) -> String

const bundled = [
  "src/gen/cron_runtime.mjs", "src/gen/shell.mjs", "src/gen/shell.lambda.mjs",
]

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
}

/// 何回出るか
fn count(text: String, part: String) -> Int {
  list.length(string.split(text, part)) - 1
}

fn write(dir: String, path: String, text: String) -> Nil {
  let full = dir <> "/" <> path
  let parent =
    string.split(full, "/")
    |> list.reverse
    |> list.drop(1)
    |> list.reverse
    |> string.join("/")
  let assert Ok(_) = simplifile.create_directory_all(parent)
  let assert Ok(_) = simplifile.write(full, text)
  Nil
}

/// both_targets の写しで生成し、生成物を写しに書いたうえで `bundled` を esbuild で束ねる。`twin` が True なら、`note_wake` と
/// 同じ形の Service `memo_wake`(★ の module と SQL)を足し、`wakes` に `memo_wake` の `due` を足す。
/// (生成物, notes の行, 束ねの出力)
fn generated_and_bundled(
  twin: Bool,
) -> #(List(#(String, String)), List(String), String) {
  let dir = copy_app(fixture)
  case twin {
    True -> {
      let assert Ok(module) =
        simplifile.read(fixture <> "/src/service/note_wake.gleam")
      write(
        dir,
        "src/service/memo_wake.gleam",
        string.replace(module, "note_wake", "memo_wake"),
      )
      ["due.sql", "root.sql"]
      |> list.each(fn(name) {
        let assert Ok(sql) =
          simplifile.read(fixture <> "/db/queries/note_wake/" <> name)
        write(dir, "db/queries/memo_wake/" <> name, sql)
      })
      edit(
        dir,
        "src/server.gleam",
        "  server.Wake(service: \"note_wake\", query: \"due\"),\n",
        "  server.Wake(service: \"note_wake\", query: \"due\"),\n  server.Wake(service: \"memo_wake\", query: \"due\"),\n",
      )
      |> should.be_true
    }
    False -> Nil
  }
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  let files = list.map(files, fn(file) { #(file.path, file.text) })
  list.each(files, fn(file) { write(dir, file.0, file.1) })
  let out = bundle(dir, string.join(bundled, "\n"))
  remove_app(dir)
  #(files, list.map(notes, stop.line), out)
}

/// 名のぶつかる 2 つの wake:仕事は `noteWakeDue` と `memoWakeDue`、両方の殻はその名で import して呼び、生成した cron の JS
/// と殻は esbuild で束ねられる(同じ名の宣言が無い)。
pub fn colliding_wakes_get_distinct_job_names_test() {
  let #(files, notes, out) = generated_and_bundled(True)
  list.filter(notes, fn(line) { !string.starts_with(line, "[exit 0 ") })
  |> should.equal([])
  // 束ねは名の照らしより先に見る(壊した生成器で、esbuild が同じ名の宣言を捕まえることを確かめられるように)
  string.split(out, "\n")
  |> should.equal(list.map(bundled, fn(path) { "ok " <> path }))
  let cron = text_of(files, "src/gen/cron_runtime.mjs")
  count(cron, "export async function noteWakeDue(") |> should.equal(1)
  count(cron, "export async function memoWakeDue(") |> should.equal(1)
  count(cron, "function wakeDue(") |> should.equal(0)
  string.contains(
    cron,
    "query:'note_wake/due',idKey:'note_id',db,env,at,run,invoke:invokeImpl,sweep:sweepImpl,codec:c,schedule,job:'noteWakeDue'});",
  )
  |> should.be_true
  string.contains(
    cron,
    "query:'memo_wake/due',idKey:'note_id',db,env,at,run,invoke:invokeImpl,sweep:sweepImpl,codec:c,schedule,job:'memoWakeDue'});",
  )
  |> should.be_true
  let calls =
    "noteWakeDue(db,t,at,undefined,undefined,controller.cron),memoWakeDue(db,t,at,undefined,undefined,controller.cron)"
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(
    shell,
    "import { noteWakeDue, memoWakeDue } from './cron_runtime.mjs';",
  )
  |> should.be_true
  string.contains(shell, calls) |> should.be_true
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(
    lambda,
    "import { noteWakeDue, memoWakeDue } from './cron_runtime.mjs';",
  )
  |> should.be_true
  string.contains(lambda, string.replace(calls, "controller.cron", "cron"))
  |> should.be_true
}

/// 名を替えるのはぶつかる仕事だけ:1 つだけの wake(both_targets のまま)は短い名 `wakeDue` のままで、cron の JS と両方の殻は
/// commit した fixture と 1 字も変わらず、束ねられる。
pub fn single_wake_keeps_the_fixture_test() {
  let #(files, _, out) = generated_and_bundled(False)
  bundled
  |> list.each(fn(path) {
    let assert Ok(committed) = simplifile.read(fixture <> "/" <> path)
    #(path, text_of(files, path) == committed) |> should.equal(#(path, True))
  })
  count(
    text_of(files, "src/gen/cron_runtime.mjs"),
    "export async function wakeDue(",
  )
  |> should.equal(1)
  string.split(out, "\n")
  |> should.equal(list.map(bundled, fn(path) { "ok " <> path }))
}

/// 長い名でもまだぶつかる仕事(`x_a_b` + `c` と `x_a` + `b_c` はどちらも `xABC`)は exit 4 で止まる。`Rekey` の `rekeyS` と
/// `EachDue(x_rekey, s)` は `EachDue` の方が長い名になって解ける。
pub fn job_names_that_still_collide_stop_test() {
  back.job_names([
    model.EachDue(service: "x_a_b", query: "c"),
    model.EachDue(service: "y_a", query: "b_c"),
  ])
  |> should.equal(["xABC", "yABC"])
  back.job_name_notes([
    model.EachDue(service: "x_a_b", query: "c"),
    model.EachDue(service: "y_a", query: "b_c"),
  ])
  |> should.equal([])
  back.job_name_notes([
    model.EachDue(service: "x_a_b", query: "c"),
    model.EachDue(service: "x_a", query: "b_c"),
  ])
  |> list.map(stop.line)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: cron: two jobs get the same function name in src/gen/cron_runtime.mjs (xABC) — rename one of their Services",
  ])
  back.job_names([
    model.RekeyJob(seal: "s"),
    model.EachDue(service: "x_rekey", query: "s"),
  ])
  |> should.equal(["rekeyS", "xRekeyS"])
}
