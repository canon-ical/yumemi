//// Runtime Markdown component (`yumemi/front/markdown`).
//// Three presets: `post()`, `outline()`, and `document()`.
//// The `post()` and `outline()` tables pin down expected block/inline parsing and rendering behavior.

import gleam/list
import gleam/option.{None, Some}
import gleam/string
import gleeunit/should
import yumemi/front/attr
import yumemi/front/css
import yumemi/front/el
import yumemi/front/html
import yumemi/front/markdown.{
  Blanks, Bullets, Code, CodeSpan, Emphasis, Heading, Link, Numbered, Paragraph,
  Plain, Quote, Rule, Strong, Table,
}

fn post(text: String) -> List(markdown.Block) {
  markdown.blocks(text, markdown.post())
}

fn doc(text: String) -> List(markdown.Block) {
  markdown.blocks(text, markdown.document())
}

/// Single-line paragraph helper.
fn line(items: List(markdown.Inline)) -> markdown.Block {
  Paragraph([items])
}

/// Single-line list item helper.
fn item(items: List(markdown.Inline)) -> List(markdown.Block) {
  [Paragraph([items])]
}

fn kinds(blocks: List(markdown.Block)) -> List(String) {
  list.map(blocks, fn(block) {
    case block {
      Heading(..) -> "Heading"
      Paragraph(..) -> "Paragraph"
      Code(..) -> "Code"
      Quote(..) -> "Quote"
      Bullets(..) -> "Bullets"
      Numbered(..) -> "Numbered"
      Table(..) -> "Table"
      Rule -> "Rule"
      Blanks(..) -> "Blanks"
    }
  })
}

fn bare_html(text: String, options: markdown.Options) -> String {
  el.to_string(markdown.view(text, options, markdown.bare()))
}

// ── post(): horizontal rules ───────────────────────────────────────────────

/// Lines containing only `---` (after trimming ASCII spaces, tabs, and CR) are rules.
/// Full-width space is treated as text, not indentation.
pub fn post_rule_is_three_dashes_only_test() {
  list.each(["---", "  ---", "---  ", "\t---\t", "---\r", "  ---  "], fn(text) {
    post(text) |> should.equal([Rule])
  })
  post("　---") |> kinds |> should.equal(["Paragraph"])
  list.each(["***", "___", "----", "--", "--- 字", "字 ---", "-—-"], fn(text) {
    { post(text) == [Rule] } |> should.be_false
  })
  post("- - -") |> should.equal([Bullets([item([Plain("- -")])])])
}

/// Rules split paragraphs and never act as setext heading underlines.
pub fn post_rule_splits_and_never_underlines_test() {
  post("前の文\n---\n後の文")
  |> should.equal([line([Plain("前の文")]), Rule, line([Plain("後の文")])])
  post("## 見出し\n---\n本文")
  |> should.equal([Heading(2, [Plain("見出し")]), Rule, line([Plain("本文")])])
  post("見出しにならない文\n---") |> kinds |> should.equal(["Paragraph", "Rule"])
  post("- 一\n---\n- 二")
  |> should.equal([
    Bullets([item([Plain("一")])]),
    Rule,
    Bullets([item([Plain("二")])]),
  ])
  post("***\n___\n----")
  |> should.equal([Paragraph([[Plain("***")], [Plain("___")], [Plain("----")]])])
}

/// Plain excerpts drop rule lines while preserving count and order of other lines.
pub fn post_plain_drops_rules_and_marks_test() {
  markdown.plain("前\n---\n後", markdown.post()) |> should.equal("前\n後")
  markdown.plain("## 見出し\n  ---  \n**太字**\n----", markdown.post())
  |> should.equal("見出し\n太字\n----")
  markdown.plain("---", markdown.post()) |> should.equal("")
  markdown.plain("## 見出し\n**太字**の文", markdown.post())
  |> should.equal("見出し\n太字の文")
  // Numbered markers stay as text; bullet markers and link syntax are stripped.
  markdown.plain("12. [港](https://e.com/p) へ\n- 一つ目", markdown.post())
  |> should.equal("12. 港 へ\n一つ目")
  markdown.rule("  ---\r", markdown.post()) |> should.be_true
  markdown.rule("----", markdown.post()) |> should.be_false
}

// ── post(): headings, bullets, numbers, bold, links ───────────────────────

/// `#` and `##` map to level 2, `###` to level 3; `####`, `#text`, and empty markers stay plain text.
/// `* ` also starts a bullet; numbered lists keep their starting number.
pub fn post_headings_lists_and_numbers_test() {
  post(
    "## 見出し\n前**太字**後\n- 箇条\n[リンク](https://example.com/a)\n# 一つの見出し\n### 小見出し\n* 星\n3. 番号",
  )
  |> should.equal([
    Heading(2, [Plain("見出し")]),
    line([Plain("前"), Strong([Plain("太字")]), Plain("後")]),
    Bullets([item([Plain("箇条")])]),
    line([Link("https://example.com/a", [Plain("リンク")])]),
    Heading(2, [Plain("一つの見出し")]),
    Heading(3, [Plain("小見出し")]),
    Bullets([item([Plain("星")])]),
    Numbered(3, [item([Plain("番号")])]),
  ])
  post("# 大きい見出し\n### 小さい見出し\n* 星の箇条\n* 星の二つ目\n1. 番号\n2. 番号の二つ目\n\n12. 途中から")
  |> should.equal([
    Heading(2, [Plain("大きい見出し")]),
    Heading(3, [Plain("小さい見出し")]),
    Bullets([item([Plain("星の箇条")]), item([Plain("星の二つ目")])]),
    Numbered(1, [item([Plain("番号")]), item([Plain("番号の二つ目")])]),
    Blanks(1),
    Numbered(12, [item([Plain("途中から")])]),
  ])
}

/// Spaces after markers, trailing spaces, and CR are trimmed; leading spaces are kept (indented markers stay text).
pub fn post_spaces_and_carriage_returns_test() {
  post("##   空白の多い見出し  \n-  字下げの箇条\t\n**太字** \r\n[リ](https://e.com/x)\r")
  |> should.equal([
    Heading(2, [Plain("空白の多い見出し")]),
    Bullets([item([Plain("字下げの箇条")])]),
    Paragraph([[Strong([Plain("太字")])], [Link("https://e.com/x", [Plain("リ")])]]),
  ])
  post("  - 字下げの箇条")
  |> should.equal([line([Plain("  - 字下げの箇条")])])
}

/// Unsupported syntax remains plain text (tables, quotes, code, italics, strikethrough, raw HTML,
/// nesting, 4 `#`, `javascript:` URLs, URLs with spaces, 10-digit numbers).
pub fn post_leaves_other_marks_as_text_test() {
  let text =
    "| 表 | 表 |\n> 引用\n**閉じない\n`コード`\n*斜体*\n~~消し~~\n[外](javascript:alert(1))\n[空白](https://e.com/a b)\n#### 四つ\n#見出しでない\n-箇条でない\n## \n- \n<b>直書き</b>\n1.番号でない\n1234567890. 桁が多い"
  post(text)
  |> should.equal([
    Paragraph(
      string.split(text, "\n")
      |> list.map(fn(row) { [Plain(string.trim_end(row))] }),
    ),
  ])
  bare_html("<b>直書き</b>", markdown.post())
  |> should.equal("<p>&lt;b&gt;直書き&lt;/b&gt;</p>")
}

/// Links inside bold and bold inside links are parsed. Bold with leading/trailing spaces stays text;
/// image syntax is not parsed as a link.
pub fn post_strong_and_links_nest_once_test() {
  let url = "https://example.com/a"
  post("**太字の中の[リンク](" <> url <> ")だ**\n[リンクの中の**太字**](" <> url <> ")")
  |> should.equal([
    Paragraph([
      [Strong([Plain("太字の中の"), Link(url, [Plain("リンク")]), Plain("だ")])],
      [Link(url, [Plain("リンクの中の"), Strong([Plain("太字")])])],
    ]),
  ])
  post("** 空白 **\n**空白 **\n****")
  |> should.equal([
    Paragraph([[Plain("** 空白 **")], [Plain("**空白 **")], [Plain("****")]]),
  ])
  post("前 **字** 後")
  |> should.equal([line([Plain("前 "), Strong([Plain("字")]), Plain(" 後")])])
  post("![](blob:a.png) と [写](https://e.com/p.png)")
  |> should.equal([
    line([
      Plain("![](blob:a.png) と "),
      Link("https://e.com/p.png", [Plain("写")]),
    ]),
  ])
  // Labels containing `[` or `]` are not parsed as links.
  post("【告知】[限定]の案内") |> should.equal([line([Plain("【告知】[限定]の案内")])])
  post("[【告知】](" <> url <> ")[限定]の案内")
  |> should.equal([
    line([Link(url, [Plain("【告知】")]), Plain("[限定]の案内")]),
  ])
}

/// Blank lines are preserved as counts (including leading and trailing runs).
pub fn post_counts_blank_lines_test() {
  post("\n---\n\n") |> should.equal([Blanks(1), Rule, Blanks(2)])
  post("一\n\n\n\n二")
  |> should.equal([line([Plain("一")]), Blanks(3), line([Plain("二")])])
  post("") |> should.equal([Blanks(1)])
}

// ── post() rendering ───────────────────────────────────────────────────────

/// Line breaks render as `br`, blank runs as `aria-hidden` spacers, start numbers as `li[value]`,
/// and link attributes come from `Look`.
pub fn post_renders_breaks_blanks_and_numbers_test() {
  let look =
    markdown.look()
    |> markdown.with_link(
      markdown.part(css.class([]))
      |> markdown.with_attributes([attr.rel("nofollow ugc noopener")]),
    )
    |> markdown.with_spaces(markdown.KeepSpaces)
  el.to_string(markdown.view(
    "一行目\n  二行目  の  字\n\n3. 三\n4. 四\n[港](https://e.com/p)",
    markdown.post(),
    look,
  ))
  |> should.equal(
    "<p>一行目<br>\u{a0}\u{a0}二行目\u{a0}\u{a0}の\u{a0}\u{a0}字</p><p aria-hidden=\"true\">\u{a0}</p><ol><li value=\"3\">三</li><li>四</li></ol><p><a href=\"https://e.com/p\" rel=\"nofollow ugc noopener\">港</a></p>",
  )
}

// ── outline() ──────────────────────────────────────────────────────────────

/// Front matter `status`, 3 heading levels, joined paragraph lines, bullets and numbers; no inline parsing.
pub fn outline_reads_front_matter_and_joins_lines_test() {
  let document =
    markdown.parse(
      "---\nstatus: 下書き\n---\n# 題\n\n## 第1条\n本文の\n続き\n\n- 一\n- 二\n1. 甲\n2. 乙\n### 小見出し\n",
      markdown.outline(),
    )
  markdown.field(document, "status") |> should.equal(Ok("下書き"))
  document.blocks
  |> should.equal([
    Heading(1, [Plain("題")]),
    Heading(2, [Plain("第1条")]),
    line([Plain("本文の続き")]),
    Bullets([item([Plain("一")]), item([Plain("二")])]),
    Numbered(1, [item([Plain("甲")]), item([Plain("乙")])]),
    Heading(3, [Plain("小見出し")]),
  ])
  let plain = markdown.parse("準備中です。", markdown.outline())
  markdown.field(plain, "status") |> should.equal(Error(Nil))
  plain.blocks |> should.equal([line([Plain("準備中です。")])])
}

/// Lines are trimmed before parsing, start numbers are not kept, and inline syntax stays literal.
/// Unclosed front matter is treated as body text; empty fields are ignored.
pub fn outline_trims_lines_and_reads_no_inline_marks_test() {
  markdown.blocks(
    "  # 題  \n   - 一\n  3. 三\n**太字** と [リンク](https://e.com/)",
    markdown.outline(),
  )
  |> should.equal([
    Heading(1, [Plain("題")]),
    Bullets([item([Plain("一")])]),
    Numbered(1, [item([Plain("三")])]),
    line([Plain("**太字** と [リンク](https://e.com/)")]),
  ])
  let open = markdown.parse("---\nstatus: x\n本文", markdown.outline())
  open.meta |> should.equal([])
  open.blocks |> kinds |> should.equal(["Paragraph"])
  let empty =
    markdown.parse("---\nstatus:\nstatus: 二つ目\n---\n本文", markdown.outline())
  markdown.field(empty, "status") |> should.equal(Ok("二つ目"))
}

// ── document() ─────────────────────────────────────────────────────────────

/// Headings h1-h6, joined paragraph lines, italics, code spans, relative/auto links, escapes, and entities.
pub fn document_reads_headings_and_inline_marks_test() {
  doc("# 一\n###### 六\n####### 七つは字")
  |> should.equal([
    Heading(1, [Plain("一")]),
    Heading(6, [Plain("六")]),
    line([Plain("####### 七つは字")]),
  ])
  doc(
    "*斜体* と **太字** と `a | b` と [文書](/docs/intro) と <https://gleam.run>\n\\*字\\* &lt;b&gt; &#124;",
  )
  |> should.equal([
    line([
      Emphasis([Plain("斜体")]),
      Plain(" と "),
      Strong([Plain("太字")]),
      Plain(" と "),
      CodeSpan("a | b"),
      Plain(" と "),
      Link("/docs/intro", [Plain("文書")]),
      Plain(" と "),
      Link("https://gleam.run", [Plain("https://gleam.run")]),
      Plain("\n*字* <b> |"),
    ]),
  ])
  // `javascript:` fails the URL fence and stays literal text (no `<a>` element).
  doc("[外](javascript:alert(1)) と <code>x</code> と ``a ` b``")
  |> should.equal([
    line([
      Plain("[外](javascript:alert(1)) と "),
      CodeSpan("x"),
      Plain(" と "),
      CodeSpan("a ` b"),
    ]),
  ])
}

/// Fenced code blocks (with language), nested quotes, tables (`|` inside code does not split), and 3 rule forms.
pub fn document_reads_code_quotes_tables_and_rules_test() {
  doc(
    "```gleam\npub fn main() {\n  io.println(\"<hi>\")\n}\n```\n\n> 引用の\n> 続き\n>\n> - 中の箇条\n\n| 名 | 型 |\n|:---|---:|\n| `a | b` | Int |\n| x \\| y | **z** |\n\n***\n- - -\n___",
  )
  |> should.equal([
    Code("gleam", "pub fn main() {\n  io.println(\"<hi>\")\n}"),
    Quote([
      line([Plain("引用の\n続き")]),
      Bullets([item([Plain("中の箇条")])]),
    ]),
    Table([[Plain("名")], [Plain("型")]], [
      [[CodeSpan("a | b")], [Plain("Int")]],
      [[Plain("x | y")], [Strong([Plain("z")])]],
    ]),
    Rule,
    Rule,
    Rule,
  ])
  doc("```\n閉じない") |> should.equal([Code("", "閉じない")])
}

/// Nested bullets/numbers, blank lines between items, code blocks inside items, and `)` numbering.
pub fn document_reads_nested_lists_test() {
  doc("- 一\n  - 一の一\n  - 一の二\n\n- 二\n  ```sh\n  gleam run\n  ```\n3) 三\n4) 四")
  |> should.equal([
    Bullets([
      [
        line([Plain("一")]),
        Bullets([item([Plain("一の一")]), item([Plain("一の二")])]),
      ],
      [line([Plain("二")]), Code("sh", "gleam run")],
    ]),
    Numbered(3, [item([Plain("三")]), item([Plain("四")])]),
  ])
}

/// Rendering: heading tags by level, code `data-lang`, table `scope="col"`, `em` italics, and unwrapped first item paragraphs.
pub fn document_renders_with_the_look_test() {
  bare_html(
    "##### 五\n\n- *斜体*\n  - 中\n\n```gleam\nlet x = \"<\"\n```\n\n| a |\n|---|\n| 1 |",
    markdown.document(),
  )
  |> should.equal(
    "<h5>五</h5><ul><li><em>斜体</em><ul><li>中</li></ul></li></ul><pre data-lang=\"gleam\"><code>let x = &quot;&lt;&quot;</code></pre><table><thead><tr><th scope=\"col\">a</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>",
  )
  let frame = markdown.part(css.class([css.OverflowX(css.OverflowAuto)]))
  let look =
    markdown.look()
    |> markdown.with_heading(fn(level) {
      markdown.part(css.class([]))
      |> markdown.with_attributes([attr.data("level", string.inspect(level))])
    })
    |> markdown.with_code_frame(Some(frame))
    |> markdown.with_table_frame(None)
  let html =
    el.to_string(markdown.view("# 題\n\n```\nx\n```", markdown.document(), look))
  string.starts_with(html, "<h1 data-level=\"1\">題</h1><div class=\"css-")
  |> should.be_true
  string.ends_with(html, "\"><pre><code>x</code></pre></div>") |> should.be_true
}

/// `render` and `render_inlines` convert a parsed tree directly into elements.
pub fn render_takes_a_tree_test() {
  markdown.render([Heading(2, [Plain("題")]), Blanks(2)], markdown.bare())
  |> list.map(el.to_string)
  |> should.equal([
    "<h2>題</h2>",
    "<p aria-hidden=\"true\">\u{a0}</p>",
    "<p aria-hidden=\"true\">\u{a0}</p>",
  ])
  markdown.render_inlines(
    [Plain("<"), Link("/a", [Plain("b")])],
    markdown.bare(),
  )
  |> list.map(el.to_string)
  |> should.equal(["&lt;", "<a href=\"/a\">b</a>"])
  markdown.inline_text(markdown.inlines(
    "**太** [リ](https://e.com) `c`",
    markdown.document(),
  ))
  |> should.equal("太 リ c")
}

/// Options can be customized (e.g. disabling tables or restricting links to `WebLinks`).
pub fn options_can_be_changed_test() {
  markdown.blocks(
    "| a |\n|---|",
    markdown.document() |> markdown.with_tables(False),
  )
  |> should.equal([line([Plain("| a |\n|---|")])])
  markdown.blocks(
    "[文書](/docs) [外](https://e.com)",
    markdown.document() |> markdown.with_links(markdown.WebLinks),
  )
  |> should.equal([
    line([Plain("[文書](/docs) "), Link("https://e.com", [Plain("外")])]),
  ])
}

// ── Tags and styles ────────────────────────────────────────────────────────

pub fn document_tags_test() {
  [
    html.em_([], [el.text("a")]),
    html.i_([], []),
    html.h5_([], []),
    html.h6_([], []),
    html.kbd_([], []),
    html.del_([], []),
    html.sup_([], []),
    html.caption_([], []),
  ]
  |> list.map(el.to_string)
  |> should.equal([
    "<em>a</em>",
    "<i></i>",
    "<h5></h5>",
    "<h6></h6>",
    "<kbd></kbd>",
    "<del></del>",
    "<sup></sup>",
    "<caption></caption>",
  ])
}

pub fn document_styles_test() {
  let #(css_text, _) =
    el.styled(
      fn() {
        html.div(
          css.class([
            css.Center,
            css.OverflowX(css.OverflowAuto),
            css.Spaces(css.PreWrap),
            css.Slant(css.Italic),
            css.Border(
              edge: css.LeftEdge,
              width: css.Px(4.0),
              style: css.Solid,
              color: css.Hex("#123456"),
            ),
            css.Border(
              edge: css.RightEdge,
              width: css.Px(1.0),
              style: css.Dashed,
              color: css.CurrentColor,
            ),
          ]),
          [],
          [],
        )
      },
      "",
    )
    |> el.to_string
    |> fn(text) { #(text, Nil) }
  [
    "margin-left: auto;",
    "margin-right: auto;",
    "overflow-x: auto;",
    "white-space: pre-wrap;",
    "font-style: italic;",
    "border-left: 4.0px solid #123456;",
    "border-right: 1.0px dashed currentcolor;",
  ]
  |> list.each(fn(rule) { string.contains(css_text, rule) |> should.be_true })
}

// ── Hostile / untrusted input ──────────────────────────────────────────────

/// Pathological ~30KB inputs that would previously overflow the stack (deep code spans, quotes,
/// single-line nested lists) or trigger quadratic backtracking (unclosed `[`, `<code>`, `<http`,
/// rejected URLs, long runs of spaces).
fn hostile() -> List(#(String, String)) {
  [
    #("code spans", string.repeat("`a` ", 7500)),
    #("code spans of two", string.repeat("`` x ` ", 4285)),
    #("nested quotes", string.repeat(">", 30_000) <> " x"),
    #("nested bullets on a line", string.repeat("- ", 15_000) <> "x"),
    #("nested numbers on a line", string.repeat("1. ", 10_000) <> "x"),
    #("quote and list", string.repeat("> - ", 7500) <> "x"),
    #(
      "nested bullets indented",
      list.repeat("- x", 170)
        |> list.index_map(fn(item, depth) { string.repeat("  ", depth) <> item })
        |> string.join("\n"),
    ),
    #("brackets", string.repeat("[", 30_000)),
    #("open links", string.repeat("[a](", 7500)),
    #("open links closed late", string.repeat("[a](", 7499) <> ")"),
    #("web links with a space", string.repeat("[a](http://x", 2499) <> " )"),
    #("links with a long scheme", string.repeat("[a](x", 5999) <> ":)"),
    #("open code tags", string.repeat("<code>", 5000)),
    #("open autolinks", string.repeat("<http", 6000)),
    #("autolinks with a space", string.repeat("<http://x", 3332) <> " >"),
    #("autolinks with a long scheme", string.repeat("<httpx:", 4284) <> ">"),
    #("spaces in a line", "x" <> string.repeat(" ", 29_998) <> "x"),
    #("lazy items", string.repeat("- a\nb\n", 5000)),
  ]
}

/// Hostile texts must come back (no stack overflow, no endless loop) with a non-empty rendering. Linear
/// reading time is a property of the algorithm, so no timing is asserted.
pub fn hostile_text_returns_test() {
  use #(name, text) <- list.each(hostile())
  use options <- list.each([
    markdown.document(),
    markdown.post(),
    markdown.outline(),
  ])
  let html = markdown.view(text, options, markdown.bare()) |> el.to_string
  case html != "" {
    True -> Nil
    False -> panic as { name <> " rendered nothing" }
  }
}

fn quotes(depth: Int, inner: List(markdown.Block)) -> List(markdown.Block) {
  case depth {
    0 -> inner
    _ -> [Quote(quotes(depth - 1, inner))]
  }
}

fn bullets(depth: Int, inner: List(markdown.Block)) -> List(markdown.Block) {
  case depth {
    0 -> inner
    _ -> [Bullets([bullets(depth - 1, inner)])]
  }
}

pub fn nesting_stops_at_sixteen_test() {
  // Nesting stops at depth 16; deeper `>` and bullet markers stay literal text.
  doc(string.repeat(">", 16) <> " x")
  |> should.equal(quotes(16, [line([Plain("x")])]))
  doc(string.repeat(">", 20) <> " x")
  |> should.equal(quotes(16, [line([Plain(">>>> x")])]))
  doc(string.repeat("- ", 16) <> "x")
  |> should.equal(bullets(16, [line([Plain("x")])]))
  doc(string.repeat("- ", 20) <> "x")
  |> should.equal(bullets(16, [line([Plain("- - - - x")])]))
  // `post()` disables nesting, so deeper markers stay inside the first item.
  post(string.repeat("- ", 20) <> "x")
  |> should.equal([Bullets([[line([Plain(string.repeat("- ", 19) <> "x")])]])])
}

pub fn links_decided_ahead_read_as_before_test() {
  // Long invalid schemes are rejected without scanning to the close; shorter later schemes still parse.
  doc(string.repeat("[a](x", 3) <> ":)")
  |> should.equal([line([Plain("[a](x[a](x[a](x:)")])])
  doc("[a](ht[b](tel:1)")
  |> should.equal([line([Plain("[a](ht"), Link("tel:1", [Plain("b")])])])
  doc("<httpx:<http://e>")
  |> should.equal([
    line([Plain("<httpx:"), Link("http://e", [Plain("http://e")])]),
  ])
  // A later link whose close precedes the space that rejects an earlier URL still parses.
  post("[a](http://x [b](http://y) z)")
  |> should.equal([
    line([
      Plain("[a](http://x "),
      Link("http://y", [Plain("b")]),
      Plain(" z)"),
    ]),
  ])
}
