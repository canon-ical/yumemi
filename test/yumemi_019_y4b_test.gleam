//// yumemi-019-y4b(0.19.0 の便 Y4b)── 生成器が exit 0 で通したのに、束ねる段(wrangler・esbuild)で同じ名の宣言・export が
//// 2 つになって落ちる形を、生成器の側で名を替えて塞ぐ。
//// - `codec.mjs`:Entity の名が `tag` だと `export { …, tag, … }` と `export const {…,tag,…}=base` が重なっていた。codec が
////   自分で持つ名に当たる module だけ `module_` を前に付ける(`runtime.mjs` の `phaseModules` も同じ名を引く)
//// - `cron_runtime.mjs`:hook の import の名が仕事の名と重なっていた(`Hooked(article_list, list_article)` の仕事も hook も
////   `listArticle`)。当たる hook だけ `hook_` を前に付けた別名で import する
//// - 殻:仕事の名が殻の名と重なっていた(`Hooked(idempotency_purge, ..)` の仕事 `purgeIdempotency` と framework の
////   `purgeIdempotency`)。当たる仕事だけ `job_` を前に付けた別名で import する
//// - JS で束縛の名にできない語(`package`・`class` …)の Entity も、`codec.mjs` では `module_` を前に付ける
//// 当たらない app の生成物は変わらない(fixture は `gen/scripts/regen-fixture.mjs --check`)。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen
import yumemi/gen/emit/back
import yumemi/gen/emit/codec
import yumemi/gen/model
import yumemi/gen/reader
import yumemi/gen/source
import yumemi/gen/stop

/// Entity `tag`(と `article`・`category`・`staff`)を持ち、cron に `Hooked(article_list, list_args)` を持つ app
const fixture = "gen/fixtures/lambda_target"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_s1_test_ffi.mjs", "edit")
fn edit(dir: String, path: String, from: String, to: String) -> Bool

@external(javascript, "./yumemi_019_y4_test_ffi.mjs", "bundle")
fn bundle(dir: String, entries: String) -> String

const bundled = [
  "src/gen/codec.mjs", "src/gen/runtime.mjs", "src/gen/cron_runtime.mjs",
  "src/gen/shell.mjs", "src/gen/shell.lambda.mjs",
]

fn text_of(files: List(#(String, String)), path: String) -> String {
  let assert Ok(#(_, text)) = list.find(files, fn(file) { file.0 == path })
  text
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

/// lambda_target の写しを `change` で替えて生成し、生成物を写しに書いたうえで `bundled` を esbuild で束ねる。
/// (生成物, exit 0 でない notes の行, 束ねの出力)
fn generated_and_bundled(
  change: fn(String) -> Nil,
) -> #(List(#(String, String)), List(String), String) {
  let dir = copy_app(fixture)
  change(dir)
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  let files = list.map(files, fn(file) { #(file.path, file.text) })
  list.each(files, fn(file) { write(dir, file.0, file.1) })
  let out = bundle(dir, string.join(bundled, "\n"))
  remove_app(dir)
  #(
    files,
    list.map(notes, stop.line)
      |> list.filter(fn(line) { !string.starts_with(line, "[exit 0 ") }),
    out,
  )
}

fn all_bundled(out: String) -> Nil {
  string.split(out, "\n")
  |> should.equal(list.map(bundled, fn(path) { "ok " <> path }))
}

/// Entity `tag`:`codec.mjs` は Entity の module を `module_tag` の名で import・export し、`runtime.mjs` の `phaseModules` も
/// `c.module_tag` を引く。codec と runtime は esbuild で束ねられ、生成物は commit した fixture と 1 字も変わらない。
pub fn tag_entity_codec_bundles_test() {
  let #(files, notes, out) = generated_and_bundled(fn(_) { Nil })
  notes |> should.equal([])
  // 束ねは字の照らしより先に見る(壊した生成器で、esbuild が同じ名の export を捕まえることを確かめられるように)
  all_bundled(out)
  let codec = text_of(files, "src/gen/codec.mjs")
  string.contains(codec, "import * as module_tag from '../entity/tag.mjs';\n")
  |> should.be_true
  string.contains(
    codec,
    "export { Some, None, toList, article, category, staff, module_tag, widget, party, time, page, er, blob };\n",
  )
  |> should.be_true
  string.contains(codec, " return new module_tag.Tag(\n") |> should.be_true
  string.contains(
    text_of(files, "src/gen/runtime.mjs"),
    "const phaseModules={article:c.article,category:c.category,staff:c.staff,tag:c.module_tag};\n",
  )
  |> should.be_true
  bundled
  |> list.each(fn(path) {
    let assert Ok(committed) = simplifile.read(fixture <> "/" <> path)
    #(path, text_of(files, path) == committed) |> should.equal(#(path, True))
  })
}

/// hook の名が仕事の名と同じ(`Hooked(article_list, list_article)` は仕事も hook も `listArticle`):hook は
/// `hook_listArticle` の別名で import して呼び、仕事の export の名(殻の import、seed に入る `job`)は `listArticle` のまま。
pub fn hook_named_like_its_job_bundles_test() {
  let #(files, notes, out) =
    generated_and_bundled(fn(dir) {
      edit(
        dir,
        "src/server.gleam",
        "hook: \"list_args\"",
        "hook: \"list_article\"",
      )
      |> should.be_true
      edit(
        dir,
        "src/server.gleam",
        "hook: \"list_args\"",
        "hook: \"list_article\"",
      )
      |> should.be_true
      edit(
        dir,
        "src/server.gleam",
        "Hook(name: \"list_args\"",
        "Hook(name: \"list_article\"",
      )
      |> should.be_true
      edit(
        dir,
        "src/hooks.mjs",
        "export function listArgs(",
        "export function listArticle(",
      )
      |> should.be_true
    })
  notes |> should.equal([])
  all_bundled(out)
  let cron = text_of(files, "src/gen/cron_runtime.mjs")
  string.contains(
    cron,
    "import { listArticle as hook_listArticle } from '../hooks.mjs';\n",
  )
  |> should.be_true
  string.contains(
    cron,
    " const {args,report}=hook_listArticle(at,record.module,c);\n",
  )
  |> should.be_true
  string.contains(cron, "export async function listArticle(") |> should.be_true
  string.contains(cron, "job:'listArticle'") |> should.be_true
  string.contains(
    text_of(files, "src/gen/shell.mjs"),
    "import { listArticle } from './cron_runtime.mjs';\n",
  )
  |> should.be_true
}

/// 仕事の名が殻の名と同じ(`Hooked(idempotency_purge, list_args)` の仕事 `purgeIdempotency` と、殻が framework から import する
/// `purgeIdempotency`):殻は仕事を `job_purgeIdempotency` の別名で import して呼ぶ。cron の export の名は替えない。
pub fn job_named_like_the_shell_bundles_test() {
  let #(files, notes, out) =
    generated_and_bundled(fn(dir) {
      let assert Ok(module) =
        simplifile.read(fixture <> "/src/service/article_list.gleam")
      write(dir, "src/service/idempotency_purge.gleam", module)
      edit(
        dir,
        "src/server.gleam",
        "    server.Hooked(service: \"article_list\", hook: \"list_args\"),\n",
        "    server.Hooked(service: \"article_list\", hook: \"list_args\"),\n    server.Hooked(service: \"idempotency_purge\", hook: \"list_args\"),\n",
      )
      |> should.be_true
    })
  notes |> should.equal([])
  all_bundled(out)
  string.contains(
    text_of(files, "src/gen/cron_runtime.mjs"),
    "export async function purgeIdempotency(",
  )
  |> should.be_true
  let import_line =
    "import { listArticle, purgeIdempotency as job_purgeIdempotency } from './cron_runtime.mjs';\n"
  let shell = text_of(files, "src/gen/shell.mjs")
  string.contains(shell, import_line) |> should.be_true
  string.contains(
    shell,
    "job_purgeIdempotency(db,t,at,undefined,controller.cron)",
  )
  |> should.be_true
  let lambda = text_of(files, "src/gen/shell.lambda.mjs")
  string.contains(lambda, import_line) |> should.be_true
  string.contains(lambda, "job_purgeIdempotency(db,t,at,undefined,cron)")
  |> should.be_true
}

/// `cron_runtime.mjs` が自分で import する名(`byName`)になる仕事は exit 4 で止まる(別名にすると殻・seed の仕事の名が替わる)。
pub fn job_named_like_cron_runtime_stops_test() {
  back.job_name_notes([model.EachDue(service: "x_by", query: "name")])
  |> list.map(stop.line)
  |> should.equal([
    "[exit 4 contradiction] server.gleam: cron: a job gets the function name byName, which src/gen/cron_runtime.mjs already uses — rename its Service",
  ])
  back.job_name_notes([model.EachDue(service: "x_by", query: "names")])
  |> should.equal([])
}

/// JS で束縛の名にできない語の Entity(`staff` を `package` と名乗らせる):`codec.mjs` は `module_package` の名で import する
/// (`import * as package` は module の strict mode で構文の誤り)。当たらない名(`article`)はそのまま。
pub fn entity_named_like_a_js_word_test() {
  let assert Ok(units) = source.load(fixture)
  let assert Ok(app) = reader.read(units)
  let renamed =
    model.App(
      ..app,
      entities: list.map(app.entities, fn(entity) {
        case entity.module == "staff" {
          True -> model.Entity(..entity, module: "package")
          False -> entity
        }
      }),
    )
  codec.module_alias(renamed, "package") |> should.equal("module_package")
  codec.module_alias(renamed, "tag") |> should.equal("module_tag")
  codec.module_alias(renamed, "article") |> should.equal("article")
  let text = codec.text(renamed, units, "x")
  string.contains(
    text,
    "import * as module_package from '../entity/package.mjs';\n",
  )
  |> should.be_true
  string.contains(text, "import * as package ") |> should.be_false
}
