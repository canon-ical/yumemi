//// y-mcp-a(0.15.0)── HTTP の入口を MCP にも写す。`credential: SessionMcp` の入口の `<prefix>/_yumemi/mcp` が、
//// その入口から呼べる Service を宣言を足さずに全部 tool にし、HTTP と同じ検査 7〜10 を通す。
//// 生成・一致・口の確かめは `yumemi_mcp_check.mjs`(article の fixture の写しの admin だけを SessionMcp にする)。

import gleam/list
import gleam/string
import gleeunit/should
import yumemi/gen/emit/mcp

@external(javascript, "./yumemi_mcp_test_ffi.mjs", "mcp_check")
fn mcp_check() -> String

/// 生成(exit 4 / 0、route の表は Session と同じ字)・一致(HTTP と MCP の {class, code, body})・集合・壊して落ちる・口・grant。
pub fn http_and_mcp_answer_the_same_test() {
  let out = mcp_check()
  string.split(out, "\n")
  |> list.filter(fn(line) { !string.starts_with(line, "ok ") })
  |> should.equal([])
  string.split(out, "\n")
  |> list.length
  |> should.equal(67)
}

/// description は `////` の最初の段落(空の `////` 行で切る、行は空白 1 つで繋ぐ)。
pub fn description_is_the_first_paragraph_test() {
  "//// Publish a draft.\n//// It becomes public.\n////\n//// Notes for the designer.\nimport x\n"
  |> mcp.description
  |> should.equal("Publish a draft. It becomes public.")
  "import x\n" |> mcp.description |> should.equal("")
}

/// description は 1,000 字で切る。
pub fn description_is_cut_at_1000_characters_test() {
  { "//// " <> string.repeat("あ", 1200) <> "\n" }
  |> mcp.description
  |> string.length
  |> should.equal(1000)
}
