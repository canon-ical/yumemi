//// yumemi-016-i1(0.16.0 の便 I1)── 両方の指し先の通し。`gen/fixtures/both_targets`(指し先 [Workers, Lambda]・面 public・読みと
//// 書きの Service・行ごとの起床・媒体・前段・縁)の committed の生成物を写しの木で build し、同じ要求の並びを Workers(workerd の上の
//// app・面・縁の Worker)と Lambda(生成の `shell.lambda.mjs` に偽の event)に流して応答を突き合わせる。中身は
//// `yumemi_016_i1_check.mjs`(子の node)。fixture の wrangler.jsonc の `routes` と生成の振り分け(`target/faces.mjs`)の突き合わせも
//// そこ。ここでは check の行が全部 ok であることと、committed の生成物が今の生成器の出力と 1 字も違わないことを見る。

import gleam/list
import gleam/string
import gleeunit/should
import simplifile
import yumemi/gen as yumemi_gen

const fixture = "gen/fixtures/both_targets"

@external(javascript, "./yumemi_s1_test_ffi.mjs", "copy_app")
fn copy_app(from: String) -> String

@external(javascript, "./yumemi_s1_test_ffi.mjs", "remove_app")
fn remove_app(dir: String) -> Nil

@external(javascript, "./yumemi_016_i1_test_ffi.mjs", "i1_check")
fn i1_check() -> String

/// 並び(読み・書き・起床・面の頁・静的な file・媒体・前段・health)の status と本文が両方の指し先で一致し、起床は両方で起きても
/// 1 回だけ、wrangler の routes と生成の振り分けが同じ所へ送る(計 60 件)。
pub fn both_targets_answer_the_same_test() {
  let out = i1_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n") |> list.length |> should.equal(60)
}

/// committed の生成物(app の `src/gen/**`・`db/**` と面の `src/gen/**`・`priv/static/_yumemi/**`)は今の生成器の出力と同じ。
/// 生成し直さずに直した file があれば落ちる。`.gleam` は `gleam run -m yumemi/gen` が書いた後に整形する(import の順が変わる)ので
/// 在ることだけを見て、ほか(`.mjs`・`.json`・`.sql`・`.css`)は 1 字で比べる。`db/queries/verb/` は main が書かない(文は `sql.mjs`
/// に入る、notes の fixture と同じ)ので外す。生成が止めや警告の行を変えないことも見る。
pub fn regenerated_fixture_matches_test() {
  let dir = copy_app(fixture)
  let assert Ok(#(files, notes)) = yumemi_gen.generate(dir)
  remove_app(dir)
  { list.length(files) > 50 } |> should.be_true
  files
  |> list.filter(fn(file) { !string.starts_with(file.path, "db/queries/verb/") })
  |> list.each(fn(file) {
    let assert Ok(committed) = simplifile.read(fixture <> "/" <> file.path)
    case string.ends_with(file.path, ".gleam") {
      True -> Nil
      False -> #(file.path, file.text) |> should.equal(#(file.path, committed))
    }
  })
  // 止めは無く、警告は面の逃げ道の数と edge の落とし(Lambda)の 2 行だけ
  list.length(notes) |> should.equal(2)
}
