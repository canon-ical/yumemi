//// 0.17.1 ── ブラウザに届く client.mjs から、source の注釈と build の道の印(`// public/build/…`)と
//// 1 行目の `// GENERATED …` を落とす(束ねの esbuild に `--minify-whitespace --legal-comments=none`)。
//// 照らしは esbuild に再び通して入力と同じかを見る(字の中の `//` で誤検知しない)。

import gleeunit/should

@external(javascript, "./yumemi_0171_test_ffi.mjs", "client_comment_free")
fn client_comment_free(file: String) -> String

@external(javascript, "./yumemi_0171_test_ffi.mjs", "detector_self_check")
fn detector_self_check() -> String

/// 照らしは字の中の `//` を通し、行・ブロックの注釈を落とす。
pub fn detector_tells_strings_from_comments_test() {
  detector_self_check() |> should.equal("")
}

/// 作り直した fixture の client.mjs(cms)に注釈が無い。
pub fn cms_client_has_no_comments_test() {
  client_comment_free("gen/fixtures/cms/public/priv/static/_yumemi/client.mjs")
  |> should.equal("")
}

/// 作り直した fixture の client.mjs(article)に注釈が無い。
pub fn article_client_has_no_comments_test() {
  client_comment_free(
    "gen/fixtures/article/public/priv/static/_yumemi/client.mjs",
  )
  |> should.equal("")
}

/// 作り直した fixture の client.mjs(article_domain)に注釈が無い。
pub fn article_domain_client_has_no_comments_test() {
  client_comment_free(
    "gen/fixtures/article_domain/public/priv/static/_yumemi/client.mjs",
  )
  |> should.equal("")
}
