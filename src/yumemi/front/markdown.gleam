//// Markdown at run time. Reads Markdown text stored in the database into a tree (`Block`
//// and `Inline`) and renders it with yumemi elements, because `el` accepts no raw HTML.
////
//// - `Options` selects which syntax is read: `document()` (headings, paragraphs, code blocks,
////   tables, quotes, nested lists, rules and inline code, bold, italics and links), `post()`
////   (a writer's post: two heading levels, line breaks, bold, lists, links) and `outline()`
////   (terms-like text: front matter, three heading levels, lists, no inline syntax).
//// - Syntax that is not read stays as text. Raw HTML is text too and is escaped when rendered.
//// - A link `href` becomes a `Link` only if it passes the `Links` fence.
//// - `Look` chooses a class and attributes per element kind. `view` returns the blocks as one
////   fragment; the wrapping element is up to the app.
//// - Reading time is linear in the text length; nesting of quotes and list items is limited to
////   16 levels, deeper markers stay as text.
////
//// ```gleam
//// markdown.view(body, markdown.document() |> markdown.with_tables(False), markdown.bare())
//// ```
////
//// Reference: <https://yumemi.dev/references/front#interactive>

import gleam/bool
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/front/attr
import yumemi/front/css
import yumemi/front/el.{type Attribute, type Element}
import yumemi/front/html

// ── tree ───────────────────────────────────────────────────────────────────

/// A parsed text. `meta` holds the front matter `key: value` pairs in written order.
pub type Document {
  Document(meta: List(#(String, String)), blocks: List(Block))
}

/// A block of a document.
pub type Block {
  /// A heading; the level is mapped from the number of `#` by `Options.headings` (1 to 6).
  Heading(level: Int, inlines: List(Inline))
  /// A paragraph. With `BreakLines` each written line is kept (rendered with `br`); with
  /// `JoinLines` the lines are joined into one.
  Paragraph(lines: List(List(Inline)))
  /// A fenced code block. `lang` is the first word of the opening line, or "". The text is verbatim.
  Code(lang: String, text: String)
  Quote(blocks: List(Block))
  /// A bullet list. Each item is a list of blocks.
  Bullets(items: List(List(Block)))
  /// A numbered list; `start` is the number of the first item.
  Numbered(start: Int, items: List(List(Block)))
  /// A table; cells are inline sequences.
  Table(header: List(List(Inline)), rows: List(List(List(Inline))))
  Rule
  /// A run of blank lines (`Options.count_blanks`); `count` is the number of lines.
  Blanks(count: Int)
}

/// An inline element.
pub type Inline {
  Plain(String)
  Strong(List(Inline))
  Emphasis(List(Inline))
  CodeSpan(String)
  Link(href: String, label: List(Inline))
}

// ── options ────────────────────────────────────────────────────────────────

/// How text is read. Start from `document()`, `post()` or `outline()` and refine with `with_*`.
pub opaque type Options {
  Options(
    front_matter: Bool,
    trim_lines: Bool,
    count_blanks: Bool,
    headings: List(#(Int, Int)),
    rules: Rules,
    bullets: List(String),
    number_marks: List(String),
    number_start: Bool,
    nesting: Bool,
    code_blocks: Bool,
    quotes: Bool,
    tables: Bool,
    line_breaks: LineBreaks,
    marks: List(Mark),
    links: Links,
  )
}

/// Reads a leading `---` block as front matter into `Document.meta`.
pub fn with_front_matter(options: Options, front_matter: Bool) -> Options {
  Options(..options, front_matter:)
}

/// Trims leading and trailing blanks of each line before reading (so nesting is not read).
pub fn with_trim_lines(options: Options, trim_lines: Bool) -> Options {
  Options(..options, trim_lines:)
}

/// Returns runs of blank lines as `Blanks(count)` instead of dropping them.
pub fn with_count_blanks(options: Options, count_blanks: Bool) -> Options {
  Options(..options, count_blanks:)
}

/// Maps the number of `#` to a heading level. Other numbers stay paragraph text.
pub fn with_headings(options: Options, headings: List(#(Int, Int))) -> Options {
  Options(..options, headings:)
}

/// Sets which lines are horizontal rules.
pub fn with_rules(options: Options, rules: Rules) -> Options {
  Options(..options, rules:)
}

/// Sets the bullet markers (`"-"`, `"*"`, `"+"`).
pub fn with_bullets(options: Options, bullets: List(String)) -> Options {
  Options(..options, bullets:)
}

/// Sets the marks that follow a list number (`"."`, `")"`). Empty disables numbered lists.
pub fn with_number_marks(
  options: Options,
  number_marks: List(String),
) -> Options {
  Options(..options, number_marks:)
}

/// Keeps the written start number of a numbered list; otherwise it starts at 1.
pub fn with_number_start(options: Options, number_start: Bool) -> Options {
  Options(..options, number_start:)
}

/// Reads list item contents as blocks (indented nesting, code, blank lines between items).
pub fn with_nesting(options: Options, nesting: Bool) -> Options {
  Options(..options, nesting:)
}

/// Reads fenced code blocks.
pub fn with_code_blocks(options: Options, code_blocks: Bool) -> Options {
  Options(..options, code_blocks:)
}

/// Reads `>` quotes.
pub fn with_quotes(options: Options, quotes: Bool) -> Options {
  Options(..options, quotes:)
}

/// Reads `|` tables.
pub fn with_tables(options: Options, tables: Bool) -> Options {
  Options(..options, tables:)
}

/// Sets how line breaks inside a paragraph are read.
pub fn with_line_breaks(options: Options, line_breaks: LineBreaks) -> Options {
  Options(..options, line_breaks:)
}

/// Sets the inline marks that are read.
pub fn with_marks(options: Options, marks: List(Mark)) -> Options {
  Options(..options, marks:)
}

/// Sets the fence that links must pass.
pub fn with_links(options: Options, links: Links) -> Options {
  Options(..options, links:)
}

/// Which lines are horizontal rules.
pub type Rules {
  NoRules
  /// A line of exactly `---` (blanks trimmed). `***`, `___` and `----` are text.
  OnlyDashes
  /// A line of three or more of one of `-`, `*`, `_`, blanks ignored.
  ThematicBreaks
}

/// How line breaks inside a paragraph are read.
pub type LineBreaks {
  /// Keeps the breaks (rendered with `br`); inline syntax is read per line.
  BreakLines
  /// Joins the lines with `separator` before reading (`"\n"` looks like a space, `""` closes up).
  JoinLines(separator: String)
}

/// An inline mark.
pub type Mark {
  /// `**bold**`: non-empty, no blank at either end, not nested.
  StrongMark
  /// `*italic*`.
  EmphasisMark
  /// Code in backticks (matching counts) and `<code>…</code>`.
  CodeMark
  /// A backslash keeps the next character as text.
  EscapeMark
  /// Turns `&lt;`, `&gt;`, `&amp;`, `&quot;` and numeric references back into characters.
  EntityMark
  /// `<http…>` autolinks (through the `links` fence).
  AutolinkMark
}

/// The fence a link must pass. A `[text](URL)` that fails stays as text.
pub type Links {
  NoLinks
  /// Only `http://` and `https://` URLs without blanks, `"`, `<` or `>`.
  WebLinks
  /// URLs that pass `attr.safe_url` (http, https, mailto, tel and scheme-less relative URLs).
  SafeLinks
}

/// The document reading: headings h1 to h6, paragraphs (lines joined), code blocks, tables,
/// quotes, nested bullet and numbered lists, rules, and inline code, bold, italics, links,
/// autolinks, escapes and character references.
pub fn document() -> Options {
  Options(
    front_matter: False,
    trim_lines: False,
    count_blanks: False,
    headings: [#(1, 1), #(2, 2), #(3, 3), #(4, 4), #(5, 5), #(6, 6)],
    rules: ThematicBreaks,
    bullets: ["-", "*", "+"],
    number_marks: [".", ")"],
    number_start: True,
    nesting: True,
    code_blocks: True,
    quotes: True,
    tables: True,
    line_breaks: JoinLines("\n"),
    marks: [
      EscapeMark,
      CodeMark,
      StrongMark,
      EmphasisMark,
      AutolinkMark,
      EntityMark,
    ],
    links: SafeLinks,
  )
}

/// The reading for a writer's post: `#` and `##` become level 2, `###` level 3, blank runs are
/// counted, paragraph line breaks become `br`, `-`/`*` bullets and `1.` numbers (one line per item),
/// a line of `---` is a rule, and inline text reads only bold and `http(s)` links.
pub fn post() -> Options {
  Options(
    front_matter: False,
    trim_lines: False,
    count_blanks: True,
    headings: [#(1, 2), #(2, 2), #(3, 3)],
    rules: OnlyDashes,
    bullets: ["-", "*"],
    number_marks: ["."],
    number_start: True,
    nesting: False,
    code_blocks: False,
    quotes: False,
    tables: False,
    line_breaks: BreakLines,
    marks: [StrongMark],
    links: WebLinks,
  )
}

/// The reading for terms-like text: front matter, trimmed lines, `#` to `###` as levels 1 to 3,
/// `-` bullets and `1.` numbers (the start number is not kept), paragraph lines closed up into one.
/// Inline syntax is not read.
pub fn outline() -> Options {
  Options(
    front_matter: True,
    trim_lines: True,
    count_blanks: False,
    headings: [#(1, 1), #(2, 2), #(3, 3)],
    rules: NoRules,
    bullets: ["-"],
    number_marks: ["."],
    number_start: False,
    nesting: False,
    code_blocks: False,
    quotes: False,
    tables: False,
    line_breaks: JoinLines(""),
    marks: [],
    links: NoLinks,
  )
}

// ── Parsing API ───────────────────────────────────────────────────────────

/// Reads a text into a document. Carriage returns are dropped.
pub fn parse(text: String, options: Options) -> Document {
  let lines =
    text
    |> string.replace("\r", "")
    |> string.split("\n")
  let #(meta, lines) = case options.front_matter {
    True -> front_matter(lines)
    False -> #([], lines)
  }
  let lines = case options.trim_lines {
    True -> list.map(lines, trim)
    False -> lines
  }
  Document(meta: meta, blocks: read(lines, options, 0, []))
}

/// Reads a text into blocks, discarding front matter.
pub fn blocks(text: String, options: Options) -> List(Block) {
  parse(text, options).blocks
}

/// A front-matter field. For repeated names the first non-empty value wins.
pub fn field(document: Document, name: String) -> Result(String, Nil) {
  list.find_map(document.meta, fn(pair) {
    case pair.0 == name && pair.1 != "" {
      True -> Ok(pair.1)
      False -> Error(Nil)
    }
  })
}

/// Reads inline syntax.
pub fn inlines(text: String, options: Options) -> List(Inline) {
  scan_all(string.to_graphemes(text), Scope(options, True, True))
}

/// The text of inlines without markers: a link gives its label, code its content.
pub fn inline_text(items: List(Inline)) -> String {
  list.map(items, fn(item) {
    case item {
      Plain(value) | CodeSpan(value) -> value
      Strong(children) | Emphasis(children) -> inline_text(children)
      Link(_, label) -> inline_text(label)
    }
  })
  |> string.concat
}

/// Whether the line is a rule under `Options.rules`.
pub fn rule(line: String, options: Options) -> Bool {
  is_rule(trim(string.replace(line, "\r", "")), options.rules)
}

/// The text without markers, for list excerpts. It works line by line and keeps the order; only rule
/// lines are dropped. Heading `#`, bullet markers and inline syntax are removed; numbered markers
/// (`1. `) stay. Code blocks are read as lines.
pub fn plain(text: String, options: Options) -> String {
  string.split(text, "\n")
  |> list.filter(fn(line) { !rule(line, options) })
  |> list.map(plain_line(_, options))
  |> string.join("\n")
}

fn plain_line(line: String, options: Options) -> String {
  let clean = clean_line(line, options)
  case heading_of(clean, options) {
    Ok(#(_, text)) -> inline_text(inlines(text, options))
    Error(_) ->
      case marker_of(clean, options) {
        Ok(Marker(indent: 0, ordered: False, ..) as marker) ->
          inline_text(inlines(item_text(clean, marker), options))
        Ok(Marker(indent: 0, ordered: True, width: width, ..) as marker) ->
          string.slice(clean, 0, width)
          <> inline_text(inlines(item_text(clean, marker), options))
        _ -> inline_text(inlines(line, options))
      }
  }
}

fn clean_line(line: String, options: Options) -> String {
  let line = string.replace(line, "\r", "")
  case options.trim_lines {
    True -> trim(line)
    False -> trim_end(line)
  }
}

// ── Front matter ──────────────────────────────────────────────────────────

fn front_matter(
  lines: List(String),
) -> #(List(#(String, String)), List(String)) {
  case lines {
    [first, ..rest] ->
      case trim(first) == "---" {
        True ->
          case list.split_while(rest, fn(line) { trim(line) != "---" }) {
            #(head, [_, ..body]) -> #(list.filter_map(head, meta_pair), body)
            #(_, []) -> #([], lines)
          }
        False -> #([], lines)
      }
    [] -> #([], [])
  }
}

fn meta_pair(line: String) -> Result(#(String, String), Nil) {
  case string.split_once(line, ":") {
    Ok(#(key, value)) -> Ok(#(trim(key), trim(value)))
    Error(_) -> Error(Nil)
  }
}

// ── Blocks ────────────────────────────────────────────────────────────────

/// Reads a sequence of blocks. `depth` is the number of enclosing quote and list-item levels.
fn read(
  lines: List(String),
  o: Options,
  depth: Int,
  acc: List(Block),
) -> List(Block) {
  case lines {
    [] -> list.reverse(acc)
    [line, ..rest] ->
      case is_blank(line) {
        True ->
          case o.count_blanks {
            True -> {
              let #(count, after) = take_blanks(lines, 0)
              read(after, o, depth, [Blanks(count), ..acc])
            }
            False -> read(rest, o, depth, acc)
          }
        False -> {
          let #(block, after) = block_at(line, rest, o, depth)
          read(after, o, depth, [block, ..acc])
        }
      }
  }
}

/// The nesting limit (quotes and list items). Deeper `>` and list markers are read as text.
const max_depth: Int = 16

/// Drops the same blanks as `string.trim_end`. The JS stdlib uses a regular expression `[blank]*$` that is quadratic
/// on a long run of blanks (270 ms for 30,000), so this reads from the end.
@external(javascript, "./text_ffi.mjs", "trim_end")
fn trim_end(text: String) -> String {
  string.trim_end(text)
}

/// The leading indentation (same count as the `string.length` difference); counts code units when the head is ASCII blanks.
fn indent_of(line: String) -> Int {
  case ascii_indent(line) {
    -1 -> string.length(line) - string.length(string.trim_start(line))
    count -> count
  }
}

@external(javascript, "./text_ffi.mjs", "ascii_indent")
fn ascii_indent(_text: String) -> Int {
  -1
}

/// Same as `string.drop_start`; drops by code unit when the head is ASCII (the stdlib converts the whole line to UTF-8).
fn drop(text: String, count: Int) -> String {
  case count > 0 && ascii_head(text, count) {
    True -> drop_units(text, count)
    False -> string.drop_start(text, count)
  }
}

@external(javascript, "./text_ffi.mjs", "ascii_head")
fn ascii_head(_text: String, _count: Int) -> Bool {
  False
}

@external(javascript, "./text_ffi.mjs", "drop_units")
fn drop_units(text: String, count: Int) -> String {
  string.drop_start(text, count)
}

/// Same as `string.trim` (the tail uses `trim_end`).
fn trim(text: String) -> String {
  trim_end(string.trim_start(text))
}

fn is_blank(line: String) -> Bool {
  trim(line) == ""
}

fn take_blanks(lines: List(String), count: Int) -> #(Int, List(String)) {
  case lines {
    [line, ..rest] ->
      case is_blank(line) {
        True -> take_blanks(rest, count + 1)
        False -> #(count, lines)
      }
    [] -> #(count, lines)
  }
}

/// Reads one block that starts at a non-blank line.
fn block_at(
  line: String,
  rest: List(String),
  o: Options,
  depth: Int,
) -> #(Block, List(String)) {
  let clean = trim_end(line)
  case fence_open(line, o) {
    Ok(lang) -> {
      let #(body, after) = take_fenced(rest, [])
      #(Code(lang, string.join(body, "\n")), after)
    }
    Error(_) ->
      case heading_of(clean, o) {
        Ok(#(level, text)) -> #(Heading(level, inlines(text, o)), rest)
        Error(_) ->
          case is_rule(trim(clean), o.rules) {
            True -> #(Rule, rest)
            False ->
              case quote_start(line, o, depth) {
                True -> {
                  let #(quoted, after) = take_quote([line, ..rest], [])
                  #(Quote(read(quoted, o, depth + 1, [])), after)
                }
                False ->
                  case table_start([line, ..rest], o) {
                    True -> take_table(line, rest, o)
                    False ->
                      case list_start(clean, o, depth) {
                        Ok(marker) ->
                          take_list([line, ..rest], marker, o, depth)
                        Error(_) -> take_paragraph([line, ..rest], [], o, depth)
                      }
                  }
              }
          }
      }
  }
}

/// Whether a block starts at this line (closes a paragraph, stops an item continuation).
fn starts_block(lines: List(String), o: Options, depth: Int) -> Bool {
  case lines {
    [] -> False
    [line, ..] -> {
      let clean = trim_end(line)
      result_ok(fence_open(line, o))
      || result_ok(heading_of(clean, o))
      || is_rule(trim(clean), o.rules)
      || quote_start(line, o, depth)
      || table_start(lines, o)
      || result_ok(list_start(clean, o, depth))
    }
  }
}

fn result_ok(value: Result(a, b)) -> Bool {
  case value {
    Ok(_) -> True
    Error(_) -> False
  }
}

/// A line starting with a code fence (blanks allowed before it). The language is the first word.
fn fence_open(line: String, o: Options) -> Result(String, Nil) {
  case o.code_blocks, string.trim_start(line) {
    True, "```" <> rest ->
      case string.split(trim(rest), " ") {
        [first, ..] -> Ok(first)
        [] -> Ok("")
      }
    _, _ -> Error(Nil)
  }
}

/// Up to the closing fence line; to the end when there is none.
fn take_fenced(
  lines: List(String),
  acc: List(String),
) -> #(List(String), List(String)) {
  case lines {
    [] -> #(list.reverse(acc), [])
    [line, ..rest] ->
      case string.starts_with(string.trim_start(line), "```") {
        True -> #(list.reverse(acc), rest)
        False -> take_fenced(rest, [line, ..acc])
      }
  }
}

/// The number of leading `#` (when mapped), a blank, then the text. Returns `#(level, text)`.
fn heading_of(clean: String, o: Options) -> Result(#(Int, String), Nil) {
  let count = count_hashes(clean, 0)
  use <- bool.guard(count == 0, Error(Nil))
  case list.key_find(o.headings, count) {
    Ok(level) -> {
      let rest = drop(clean, count)
      case string.starts_with(rest, " ") {
        True ->
          case trim(rest) {
            "" -> Error(Nil)
            text -> Ok(#(level, text))
          }
        False -> Error(Nil)
      }
    }
    Error(_) -> Error(Nil)
  }
}

fn count_hashes(text: String, count: Int) -> Int {
  case text {
    "#" <> rest -> count_hashes(rest, count + 1)
    _ -> count
  }
}

fn is_rule(trimmed: String, rules: Rules) -> Bool {
  case rules {
    NoRules -> False
    OnlyDashes -> trimmed == "---"
    ThematicBreaks -> {
      // Three or more of a single marker after dropping spaces (without splitting into graphemes).
      let compact = string.replace(trimmed, " ", "")
      list.any(["-", "*", "_"], fn(char) {
        string.starts_with(compact, string.repeat(char, 3))
        && string.replace(compact, char, "") == ""
      })
    }
  }
}

/// Whether the line starts a quote. At `max_depth` levels it is not read (stays text).
fn quote_start(line: String, o: Options, depth: Int) -> Bool {
  o.quotes
  && depth < max_depth
  && string.starts_with(string.trim_start(line), ">")
}

fn take_quote(
  lines: List(String),
  acc: List(String),
) -> #(List(String), List(String)) {
  case lines {
    [line, ..rest] ->
      case string.trim_start(line) {
        ">" <> inner -> {
          let inner = case inner {
            " " <> more -> more
            _ -> inner
          }
          take_quote(rest, [inner, ..acc])
        }
        _ -> #(list.reverse(acc), lines)
      }
    [] -> #(list.reverse(acc), [])
  }
}

fn take_paragraph(
  lines: List(String),
  acc: List(String),
  o: Options,
  depth: Int,
) -> #(Block, List(String)) {
  let done = fn(after) {
    let lines = list.reverse(acc)
    let block = case o.line_breaks {
      BreakLines -> Paragraph(list.map(lines, inlines(_, o)))
      JoinLines(separator) ->
        Paragraph([inlines(string.join(lines, separator), o)])
    }
    #(block, after)
  }
  case lines {
    [] -> done([])
    [line, ..rest] ->
      case is_blank(line) || { acc != [] && starts_block(lines, o, depth) } {
        True -> done(lines)
        False -> take_paragraph(rest, [trim_end(line), ..acc], o, depth)
      }
  }
}

// ── Tables ────────────────────────────────────────────────────────────────

fn table_start(lines: List(String), o: Options) -> Bool {
  case o.tables, lines {
    True, [head, separator, ..] ->
      string.starts_with(trim(head), "|") && is_separator(separator)
    _, _ -> False
  }
}

fn is_separator(line: String) -> Bool {
  let trimmed = trim(line)
  string.starts_with(trimmed, "|")
  && string.contains(trimmed, "-")
  && list.all(string.to_graphemes(trimmed), fn(char) {
    char == "|" || char == "-" || char == ":" || char == " "
  })
}

fn take_table(
  head: String,
  rest: List(String),
  o: Options,
) -> #(Block, List(String)) {
  let rest = list.drop(rest, 1)
  let #(rows, after) =
    list.split_while(rest, fn(line) { string.starts_with(trim(line), "|") })
  #(Table(row_cells(head, o), list.map(rows, row_cells(_, o))), after)
}

/// Splits a line on `|` into cells. A `|` inside code and `\|` do not split.
fn row_cells(line: String, o: Options) -> List(List(Inline)) {
  let trimmed = trim(line)
  let inner = case trimmed {
    "|" <> more -> more
    _ -> trimmed
  }
  let inner = case
    string.ends_with(inner, "|") && !string.ends_with(inner, "\\|")
  {
    True -> string.drop_end(inner, 1)
    False -> inner
  }
  split_cells(string.to_graphemes(inner), "", False, [])
  |> list.map(fn(cell) { inlines(trim(cell), o) })
}

fn split_cells(
  chars: List(String),
  buffer: String,
  in_code: Bool,
  acc: List(String),
) -> List(String) {
  case chars {
    [] -> list.reverse([buffer, ..acc])
    ["\\", "|", ..rest] -> split_cells(rest, buffer <> "|", in_code, acc)
    ["`", ..rest] -> split_cells(rest, buffer <> "`", !in_code, acc)
    ["|", ..rest] ->
      case in_code {
        True -> split_cells(rest, buffer <> "|", in_code, acc)
        False -> split_cells(rest, "", in_code, [buffer, ..acc])
      }
    [char, ..rest] -> split_cells(rest, buffer <> char, in_code, acc)
  }
}

// ── Lists ─────────────────────────────────────────────────────────────────

/// The marker at the head of a line. `indent` is the blanks before the marker, `width` the marker plus one blank (up to the item text).
type Marker {
  Marker(indent: Int, width: Int, ordered: Bool, number: Int)
}

/// Whether the line starts a list. At `max_depth` levels it is not read (stays text).
fn list_start(clean: String, o: Options, depth: Int) -> Result(Marker, Nil) {
  case depth < max_depth {
    True -> marker_of(clean, o)
    False -> Error(Nil)
  }
}

fn marker_of(clean: String, o: Options) -> Result(Marker, Nil) {
  let stripped = string.trim_start(clean)
  let indent = indent_of(clean)
  case o.nesting || indent == 0 {
    False -> Error(Nil)
    True ->
      case
        list.any(o.bullets, fn(mark) {
          string.starts_with(stripped, mark <> " ")
        })
      {
        True -> Ok(Marker(indent, 2, False, 0))
        False -> number_marker(stripped, indent, o)
      }
  }
}

fn number_marker(
  stripped: String,
  indent: Int,
  o: Options,
) -> Result(Marker, Nil) {
  // Skip splitting lines that do not start with a digit. Numbers are up to 9 digits: inspect only the first 10 chars.
  use <- bool.guard(!starts_with_digit(stripped), Error(Nil))
  let digits =
    take_digits(string.to_graphemes(string.slice(stripped, 0, 10)), "")
  let size = string.length(digits)
  case size >= 1 && size <= 9 {
    False -> Error(Nil)
    True -> {
      let after = drop(stripped, size)
      case
        list.find(o.number_marks, fn(mark) {
          string.starts_with(after, mark <> " ")
        }),
        int.parse(digits)
      {
        Ok(mark), Ok(number) ->
          Ok(Marker(indent, size + string.length(mark) + 1, True, number))
        _, _ -> Error(Nil)
      }
    }
  }
}

fn starts_with_digit(text: String) -> Bool {
  case text {
    "0" <> _
    | "1" <> _
    | "2" <> _
    | "3" <> _
    | "4" <> _
    | "5" <> _
    | "6" <> _
    | "7" <> _
    | "8" <> _
    | "9" <> _ -> True
    _ -> False
  }
}

fn take_digits(chars: List(String), acc: String) -> String {
  case chars {
    [char, ..rest] ->
      case string.contains("0123456789", char) {
        True -> take_digits(rest, acc <> char)
        False -> acc
      }
    [] -> acc
  }
}

/// The text of a one-line item (after the marker, blanks trimmed at both ends).
fn item_text(clean: String, marker: Marker) -> String {
  trim(drop(clean, marker.indent + marker.width))
}

fn take_list(
  lines: List(String),
  marker: Marker,
  o: Options,
  depth: Int,
) -> #(Block, List(String)) {
  let #(items, after) = case o.nesting {
    True -> {
      let #(items, after) = collect_items(lines, marker, o, depth, [])
      #(list.map(items, read(_, o, depth + 1, [])), after)
    }
    False -> flat_items(lines, marker, o, [])
  }
  let start = case o.number_start {
    True -> marker.number
    False -> 1
  }
  case marker.ordered {
    True -> #(Numbered(start, items), after)
    False -> #(Bullets(items), after)
  }
}

/// One line per item, while lines of the same kind of marker (bullet or number) continue.
fn flat_items(
  lines: List(String),
  marker: Marker,
  o: Options,
  acc: List(List(Block)),
) -> #(List(List(Block)), List(String)) {
  case lines {
    [line, ..rest] -> {
      let clean = trim_end(line)
      case marker_of(clean, o) {
        Ok(found) if found.ordered == marker.ordered -> {
          let text = item_text(clean, found)
          flat_items(rest, marker, o, [[Paragraph([inlines(text, o)])], ..acc])
        }
        _ -> #(list.reverse(acc), lines)
      }
    }
    [] -> #(list.reverse(acc), [])
  }
}

/// Turns markers of the same depth into one list. Item contents are the lines with the marker width of indentation removed.
fn collect_items(
  lines: List(String),
  marker: Marker,
  o: Options,
  depth: Int,
  acc: List(List(String)),
) -> #(List(List(String)), List(String)) {
  case lines {
    [line, ..rest] ->
      case marker_of(trim_end(line), o) {
        Ok(found)
          if found.indent == marker.indent && found.ordered == marker.ordered
        -> {
          let first = drop(string.trim_start(line), found.width)
          let #(more, after) =
            take_item_body(rest, marker.indent + found.width, o, depth, [])
          collect_items(
            skip_blank_before_marker(after, marker, o),
            marker,
            o,
            depth,
            [[first, ..more], ..acc],
          )
        }
        _ -> #(list.reverse(acc), lines)
      }
    [] -> #(list.reverse(acc), [])
  }
}

/// A blank line between items is skipped only when the next line is a marker of the same depth.
fn skip_blank_before_marker(
  lines: List(String),
  marker: Marker,
  o: Options,
) -> List(String) {
  case lines {
    [line, ..rest] ->
      case is_blank(line) {
        True ->
          case next_nonblank(rest) {
            Ok(next) ->
              case marker_of(trim_end(next), o) {
                Ok(found)
                  if found.indent == marker.indent
                  && found.ordered == marker.ordered
                -> skip_blank_before_marker(rest, marker, o)
                _ -> lines
              }
            Error(_) -> lines
          }
        False -> lines
      }
    [] -> []
  }
}

fn next_nonblank(lines: List(String)) -> Result(String, Nil) {
  case lines {
    [] -> Error(Nil)
    [line, ..rest] ->
      case is_blank(line) {
        True -> next_nonblank(rest)
        False -> Ok(line)
      }
  }
}

/// The continuation of an item: blank lines and lines indented to the text start (`content_indent`) or more, with the
/// indentation removed. An unindented line after a blank line ends the item; an unindented line after a text line continues it unless it starts a block.
fn take_item_body(
  lines: List(String),
  content_indent: Int,
  o: Options,
  depth: Int,
  acc: List(String),
) -> #(List(String), List(String)) {
  case lines {
    [] -> #(list.reverse(acc), [])
    [line, ..rest] ->
      case is_blank(line) {
        True ->
          case next_nonblank(rest) {
            Ok(next) ->
              case indent_of(next) >= content_indent {
                True ->
                  take_item_body(rest, content_indent, o, depth, ["", ..acc])
                False -> #(list.reverse(acc), lines)
              }
            Error(_) -> #(list.reverse(acc), lines)
          }
        False ->
          case indent_of(line) >= content_indent {
            True ->
              take_item_body(rest, content_indent, o, depth, [
                drop(line, content_indent),
                ..acc
              ])
            False ->
              case starts_block(lines, o, depth), acc {
                True, _ | _, [] -> #(list.reverse(acc), lines)
                False, [previous, ..] ->
                  case is_blank(previous) {
                    True -> #(list.reverse(acc), lines)
                    False ->
                      take_item_body(rest, content_indent, o, depth, [
                        string.trim_start(line),
                        ..acc
                      ])
                  }
              }
          }
      }
  }
}

// ── Inlines ───────────────────────────────────────────────────────────────

/// Where reading is. Bold is not read inside bold and links are not read inside link text (the text always shrinks, so reading terminates).
type Scope {
  Scope(options: Options, strong: Bool, link: Bool)
}

/// Memory for one `scan` (a nested `scan` of inner text starts fresh). It remembers the result of searching ahead for a
/// closing mark so the same place is not reread for each opening mark: a run of unclosed openers (`[`, `<code>`, `<http`,
/// backticks) would otherwise read to the end of the line for each mark and be quadratic. Positions count graphemes that
/// `scan` read, and only places that do not split a `\` and its next character are read, so a result seen ahead is the same from anywhere between.
type Seen {
  Seen(
    /// No closing mark ahead: `**`, `*`, `</code>`
    no_strong: Bool,
    no_emphasis: Bool,
    no_code_tag: Bool,
    /// No run of backticks of this length or longer ahead (0 means unknown)
    no_ticks: Int,
    /// The first character met after a link URL (the closing `)` or a character that decides the fence), and the closing `)`
    url: Ahead,
    url_close: Ahead,
    /// The first character met after an autolink (the closing `>`, a blank, or a character that decides the fence), and the closing `>` or blank
    autolink: Ahead,
    autolink_close: Ahead,
  )
}

/// The memory of the first character met ahead. Reading from `from`, the position of the first hit is `at` (-1 when none) and
/// the character is `char` (`escaped` when it follows a `\`). From anywhere between `from` and `at` the first hit is the same character.
type Ahead {
  Unknown
  Ahead(from: Int, at: Int, char: String, escaped: Bool)
}

fn fresh() -> Seen {
  Seen(
    no_strong: False,
    no_emphasis: False,
    no_code_tag: False,
    no_ticks: 0,
    url: Unknown,
    url_close: Unknown,
    autolink: Unknown,
    autolink_close: Unknown,
  )
}

fn has(scope: Scope, mark: Mark) -> Bool {
  list.contains(scope.options.marks, mark)
}

fn flush(acc: List(Inline), buffer: String) -> List(Inline) {
  case buffer {
    "" -> acc
    _ -> [Plain(buffer), ..acc]
  }
}

/// Reads a sequence of characters from the head (inner text too).
fn scan_all(chars: List(String), scope: Scope) -> List(Inline) {
  scan(chars, 0, "", [], scope, fresh())
}

/// Reads left to right. An opening mark that does not close is emitted as text and reading resumes after it. `pos` is the
/// position of the head of `chars`. Calls itself in tail position only (in JS only a self tail call becomes a loop and does not grow the stack).
fn scan(
  chars: List(String),
  pos: Int,
  buffer: String,
  acc: List(Inline),
  scope: Scope,
  seen: Seen,
) -> List(Inline) {
  case chars {
    [] -> list.reverse(flush(acc, buffer))
    ["\\", next, ..rest] ->
      case has(scope, EscapeMark) {
        True -> scan(rest, pos + 2, buffer <> next, acc, scope, seen)
        False -> scan([next, ..rest], pos + 1, buffer <> "\\", acc, scope, seen)
      }
    // Do not parse image syntax (`![`) as a link.
    ["!", "[", ..rest] -> scan(rest, pos + 2, buffer <> "![", acc, scope, seen)
    ["`", ..rest] ->
      case has(scope, CodeMark) {
        True -> {
          let #(ticks, after_ticks) = take_ticks(rest, 1)
          let opened = pos + ticks
          let found = case seen.no_ticks > 0 && ticks >= seen.no_ticks {
            True -> Error(Nil)
            False ->
              split_count(
                after_ticks,
                list.repeat("`", ticks),
                has(scope, EscapeMark),
              )
          }
          case found {
            Ok(#(inner, after, count)) ->
              scan(
                after,
                opened + count + ticks,
                "",
                [
                  CodeSpan(pipe_entity(trim_code(string.concat(inner)))),
                  ..flush(acc, buffer)
                ],
                scope,
                seen,
              )
            Error(_) -> {
              let no_ticks = case seen.no_ticks {
                0 -> ticks
                known -> int.min(known, ticks)
              }
              scan(
                after_ticks,
                opened,
                buffer <> string.repeat("`", ticks),
                acc,
                scope,
                Seen(..seen, no_ticks: no_ticks),
              )
            }
          }
        }
        False -> scan(rest, pos + 1, buffer <> "`", acc, scope, seen)
      }
    ["*", "*", ..rest] ->
      case scope.strong && has(scope, StrongMark) {
        True -> {
          let found = case seen.no_strong {
            True -> Error(Nil)
            False -> split_count(rest, ["*", "*"], has(scope, EscapeMark))
          }
          case found {
            Ok(#(inner, after, count)) -> {
              let text = string.concat(inner)
              case inner != [] && trim(text) == text {
                True ->
                  scan(
                    after,
                    pos + 2 + count + 2,
                    "",
                    [
                      Strong(scan_all(inner, Scope(..scope, strong: False))),
                      ..flush(acc, buffer)
                    ],
                    scope,
                    seen,
                  )
                False -> scan(rest, pos + 2, buffer <> "**", acc, scope, seen)
              }
            }
            Error(_) ->
              scan(
                rest,
                pos + 2,
                buffer <> "**",
                acc,
                scope,
                Seen(..seen, no_strong: True),
              )
          }
        }
        False ->
          case has(scope, EmphasisMark) {
            True -> scan(rest, pos + 2, buffer <> "**", acc, scope, seen)
            False ->
              scan(["*", ..rest], pos + 1, buffer <> "*", acc, scope, seen)
          }
      }
    ["*", next, ..rest] if next != " " && next != "*" ->
      case has(scope, EmphasisMark) {
        True -> {
          let found = case seen.no_emphasis {
            True -> Error(Nil)
            False -> split_count([next, ..rest], ["*"], has(scope, EscapeMark))
          }
          case found {
            Ok(#(inner, after, count)) ->
              scan(
                after,
                pos + 1 + count + 1,
                "",
                [Emphasis(scan_all(inner, scope)), ..flush(acc, buffer)],
                scope,
                seen,
              )
            Error(_) ->
              scan(
                [next, ..rest],
                pos + 1,
                buffer <> "*",
                acc,
                scope,
                Seen(..seen, no_emphasis: True),
              )
          }
        }
        False -> scan([next, ..rest], pos + 1, buffer <> "*", acc, scope, seen)
      }
    ["[", ..rest] ->
      case scope.link && scope.options.links != NoLinks {
        True -> {
          let #(found, seen) = anchor(rest, pos + 1, scope, seen)
          case found {
            Ok(#(label, href, after, at)) ->
              scan(
                after,
                at,
                "",
                [
                  Link(href, scan_all(label, Scope(..scope, link: False))),
                  ..flush(acc, buffer)
                ],
                scope,
                seen,
              )
            Error(_) -> scan(rest, pos + 1, buffer <> "[", acc, scope, seen)
          }
        }
        False -> scan(rest, pos + 1, buffer <> "[", acc, scope, seen)
      }
    ["<", "c", "o", "d", "e", ">", ..rest] ->
      case has(scope, CodeMark) {
        True -> {
          let found = case seen.no_code_tag {
            True -> Error(Nil)
            False -> split_count(rest, code_close, has(scope, EscapeMark))
          }
          case found {
            Ok(#(inner, after, count)) ->
              scan(
                after,
                pos + 6 + count + 7,
                "",
                [
                  CodeSpan(pipe_entity(string.concat(inner))),
                  ..flush(acc, buffer)
                ],
                scope,
                seen,
              )
            Error(_) ->
              scan(
                rest,
                pos + 6,
                buffer <> "<code>",
                acc,
                scope,
                Seen(..seen, no_code_tag: True),
              )
          }
        }
        False ->
          scan(
            ["c", "o", "d", "e", ">", ..rest],
            pos + 1,
            buffer <> "<",
            acc,
            scope,
            seen,
          )
      }
    ["<", "h", "t", "t", "p", ..rest] -> {
      let after_angle = ["h", "t", "t", "p", ..rest]
      case has(scope, AutolinkMark) && scope.link {
        True -> {
          let #(found, seen) = autolink(after_angle, pos + 1, scope, seen)
          case found {
            Ok(#(href, after, at)) ->
              scan(
                after,
                at,
                "",
                [Link(href, [Plain(href)]), ..flush(acc, buffer)],
                scope,
                seen,
              )
            Error(_) ->
              scan(after_angle, pos + 1, buffer <> "<", acc, scope, seen)
          }
        }
        False -> scan(after_angle, pos + 1, buffer <> "<", acc, scope, seen)
      }
    }
    ["&", ..rest] ->
      case has(scope, EntityMark) {
        True ->
          case entity(rest) {
            Ok(#(text, after, count)) ->
              scan(after, pos + 1 + count, buffer <> text, acc, scope, seen)
            Error(_) -> scan(rest, pos + 1, buffer <> "&", acc, scope, seen)
          }
        False -> scan(rest, pos + 1, buffer <> "&", acc, scope, seen)
      }
    [char, ..rest] -> scan(rest, pos + 1, buffer <> char, acc, scope, seen)
  }
}

const code_close: List(String) = ["<", "/", "c", "o", "d", "e", ">"]

fn take_ticks(chars: List(String), count: Int) -> #(Int, List(String)) {
  case chars {
    ["`", ..rest] -> take_ticks(rest, count + 1)
    _ -> #(count, chars)
  }
}

/// Inside a table `|` is written `&#124;` (also inside code) and is turned back into `|` inside code.
fn pipe_entity(text: String) -> String {
  string.replace(text, "&#124;", "|")
}

/// Exactly one blank is dropped on each side of code (so code containing a backtick can be written).
fn trim_code(text: String) -> String {
  case
    string.starts_with(text, " ")
    && string.ends_with(text, " ")
    && trim(text) != ""
  {
    True -> text |> drop(1) |> string.drop_end(1)
    False -> text
  }
}

/// After `[`: `text](URL)`. The text may not be only blanks and contains no `[` or `]`. The URL must pass the `links` fence.
/// `pos` is the position of the head of `rest`. Returns `#(text, URL, after the close, its position)`.
fn anchor(
  rest: List(String),
  pos: Int,
  scope: Scope,
  seen: Seen,
) -> #(Result(#(List(String), String, List(String), Int), Nil), Seen) {
  case label_of(rest, has(scope, EscapeMark), [], 0) {
    Error(_) -> #(Error(Nil), seen)
    Ok(#(label, after, count)) ->
      case trim(string.concat(label)) != "" {
        False -> #(Error(Nil), seen)
        True -> {
          let #(found, seen) = url_of(after, pos + count + 2, scope, seen)
          case found {
            Ok(#(href, tail, at)) -> #(Ok(#(label, href, tail, at)), seen)
            Error(_) -> #(Error(Nil), seen)
          }
        }
      }
  }
}

/// The link text: before the first `](`. Text containing `[` or `]` is not a link, so reading stops when one is met
/// (otherwise a run of `[` would read to the end of the line per mark). Returns `#(text, after the `(`, count)`.
fn label_of(
  chars: List(String),
  escapes: Bool,
  acc: List(String),
  count: Int,
) -> Result(#(List(String), List(String), Int), Nil) {
  case chars, escapes {
    ["]", "(", ..rest], _ -> Ok(#(list.reverse(acc), rest, count))
    ["\\", next, ..rest], True ->
      case bracket(next) {
        True -> Error(Nil)
        False -> label_of(rest, escapes, [next, "\\", ..acc], count + 2)
      }
    [char, ..rest], _ ->
      case bracket(char) {
        True -> Error(Nil)
        False -> label_of(rest, escapes, [char, ..acc], count + 1)
      }
    [], _ -> Error(Nil)
  }
}

fn bracket(char: String) -> Bool {
  string.contains(char, "[") || string.contains(char, "]")
}

/// The URL after `(`: before the first `)`. Fails when it does not pass the `links` fence; a URL known ahead to fail is dropped
/// without reading to the close (`Seen.url`). `start` is the position of the head of `chars`. Returns `#(URL, after the close, its position)`.
fn url_of(
  chars: List(String),
  start: Int,
  scope: Scope,
  seen: Seen,
) -> #(Result(#(String, List(String), Int), Nil), Seen) {
  let escapes = has(scope, EscapeMark)
  let close = fn(char, escaped) { char == ")" && !escaped }
  let accept = fn(at) {
    let #(url, tail, after) = cut(chars, start, at)
    let href = case scope.options.links {
      SafeLinks -> trim(string.concat(url))
      _ -> string.concat(url)
    }
    case link_allowed(href, scope) {
      True -> Ok(#(href, tail, after))
      False -> Error(Nil)
    }
  }
  case scope.options.links {
    NoLinks -> #(Error(Nil), seen)
    WebLinks ->
      case web_prefix(chars, escapes, ")") {
        Near -> #(near(chars, start, ")", escapes, accept), seen)
        Fails -> #(Error(Nil), seen)
        Fits -> {
          let ahead =
            look_ahead(chars, start, escapes, seen.url, fn(char, escaped) {
              close(char, escaped) || string.contains(forbidden, char)
            })
          let seen = Seen(..seen, url: ahead)
          case ahead {
            Ahead(at: at, char: ")", escaped: False, ..) -> #(accept(at), seen)
            _ -> #(Error(Nil), seen)
          }
        }
      }
    SafeLinks -> {
      let ahead =
        look_ahead(chars, start, escapes, seen.url, fn(char, escaped) {
          close(char, escaped) || special(char)
        })
      let seen = Seen(..seen, url: ahead)
      case ahead {
        Ahead(at: at, char: ")", escaped: False, ..) -> #(accept(at), seen)
        Ahead(at: at, char: char, ..) if at >= 0 ->
          case scheme_ok(chars, start, at, char, "", 0) {
            False -> #(Error(Nil), seen)
            True -> {
              let ahead =
                look_ahead(chars, start, escapes, seen.url_close, close)
              let seen = Seen(..seen, url_close: ahead)
              case ahead {
                Ahead(at: at, ..) if at >= 0 -> #(accept(at), seen)
                _ -> #(Error(Nil), seen)
              }
            }
          }
        _ -> #(Error(Nil), seen)
      }
    }
  }
}

/// The autolink after `<` (from `http`): before the first `>`. No blanks and it passes the `links` fence. One known ahead to fail
/// is not read to the close (`Seen.autolink`). `start` is the position of the head of `chars`.
fn autolink(
  chars: List(String),
  start: Int,
  scope: Scope,
  seen: Seen,
) -> #(Result(#(String, List(String), Int), Nil), Seen) {
  let escapes = has(scope, EscapeMark)
  let close = fn(char, escaped) {
    { char == ">" && !escaped } || string.contains(char, " ")
  }
  let accept = fn(at) {
    let #(url, tail, after) = cut(chars, start, at)
    let href = string.concat(url)
    case !string.contains(href, " ") && link_allowed(href, scope) {
      True -> Ok(#(href, tail, after))
      False -> Error(Nil)
    }
  }
  case scope.options.links {
    NoLinks -> #(Error(Nil), seen)
    WebLinks ->
      case web_prefix(chars, escapes, ">") {
        Near -> #(near(chars, start, ">", escapes, accept), seen)
        Fails -> #(Error(Nil), seen)
        Fits -> {
          let ahead =
            look_ahead(chars, start, escapes, seen.autolink, fn(char, escaped) {
              close(char, escaped) || string.contains(forbidden, char)
            })
          let seen = Seen(..seen, autolink: ahead)
          case ahead {
            Ahead(at: at, char: ">", escaped: False, ..) -> #(accept(at), seen)
            _ -> #(Error(Nil), seen)
          }
        }
      }
    SafeLinks -> {
      let ahead =
        look_ahead(chars, start, escapes, seen.autolink, fn(char, escaped) {
          close(char, escaped) || special(char)
        })
      let seen = Seen(..seen, autolink: ahead)
      case ahead {
        Ahead(at: at, char: ">", escaped: False, ..) -> #(accept(at), seen)
        Ahead(at: at, char: char, ..) if at >= 0 ->
          case
            !string.contains(char, " ")
            && scheme_ok(chars, start, at, char, "", 0)
          {
            False -> #(Error(Nil), seen)
            True -> {
              let ahead =
                look_ahead(chars, start, escapes, seen.autolink_close, close)
              let seen = Seen(..seen, autolink_close: ahead)
              case ahead {
                Ahead(at: at, char: ">", escaped: False, ..) -> #(
                  accept(at),
                  seen,
                )
                _ -> #(Error(Nil), seen)
              }
            }
          }
        _ -> #(Error(Nil), seen)
      }
    }
  }
}

/// Splits into the URL (head up to before `at`) and the close at `at`. Returns `#(URL, after the close, its position)`.
fn cut(
  chars: List(String),
  start: Int,
  at: Int,
) -> #(List(String), List(String), Int) {
  let size = at - start
  #(list.take(chars, size), list.drop(chars, size + 1), at + 1)
}

/// The head of a URL under the `http(s)://` fence. If the close is within the first 9 characters it is `Near` (short, read to the close);
/// otherwise the first 8 characters decide (a URL not starting `http://` or `https://` fails the fence).
type Prefix {
  Near
  Fits
  Fails
}

fn web_prefix(chars: List(String), escapes: Bool, close: String) -> Prefix {
  case split_at(list.take(chars, 9), [close], escapes) {
    Ok(_) -> Near
    Error(_) -> {
      let head = string.lowercase(string.concat(list.take(chars, 8)))
      case
        string.starts_with(head, "http://")
        || string.starts_with(head, "https://")
      {
        True -> Fits
        False -> Fails
      }
    }
  }
}

/// Splits a URL whose close is near and passes it to `accept`.
fn near(
  chars: List(String),
  start: Int,
  close: String,
  escapes: Bool,
  accept: fn(Int) -> Result(a, Nil),
) -> Result(a, Nil) {
  case split_count(chars, [close], escapes) {
    Ok(#(_, _, count)) -> accept(start + count)
    Error(_) -> Error(Nil)
  }
}

/// Whether it contains a character that ends the scheme of `attr.safe_url`.
fn special(char: String) -> Bool {
  string.contains(char, ":")
  || string.contains(char, "/")
  || string.contains(char, "?")
  || string.contains(char, "#")
}

/// From the head of a URL to the first character that contains a separator (`char`, at `at`): whether `attr.safe_url` accepts it. The
/// characters before the separator contain none. With seven ASCII characters that are neither blank nor control before it, the scheme
/// would be seven or more characters (the allowed schemes are at most six), so if `:` comes first in `char` the URL is refused without reading all of it. Until then
/// the preceding characters are collected and `attr.safe_url` is asked as is (leading blanks fall away as at the URL head).
fn scheme_ok(
  chars: List(String),
  pos: Int,
  at: Int,
  char: String,
  before: String,
  plain: Int,
) -> Bool {
  case plain >= 7, chars {
    True, _ -> !colon_first(char)
    False, [head, ..rest] if pos < at ->
      scheme_ok(rest, pos + 1, at, char, before <> head, case printable(head) {
        True -> plain + 1
        False -> plain
      })
    False, _ -> attr.safe_url(string.trim_start(before) <> char)
  }
}

/// One ASCII character that is neither blank nor control (`!` to `~`).
fn printable(char: String) -> Bool {
  case string.to_utf_codepoints(char) {
    [point] -> {
      let code = string.utf_codepoint_to_int(point)
      code >= 0x21 && code <= 0x7e
    }
    _ -> False
  }
}

/// Among the separators (`:`, `/`, `?`, `#`), `:` comes first.
fn colon_first(char: String) -> Bool {
  let first =
    string.to_utf_codepoints(char)
    |> list.map(fn(point) { string.from_utf_codepoints([point]) })
    |> list.find(special)
  first == Ok(":")
}

fn link_allowed(href: String, scope: Scope) -> Bool {
  case scope.options.links {
    NoLinks -> False
    WebLinks -> web_url(href)
    SafeLinks -> attr.safe_url(href)
  }
}

/// Characters follow `http://` or `https://`, with no blank, `"`, `<` or `>`.
fn web_url(href: String) -> Bool {
  let rest = case string.lowercase(href) {
    "https://" <> rest -> Ok(rest)
    "http://" <> rest -> Ok(rest)
    _ -> Error(Nil)
  }
  case rest {
    Ok("") | Error(_) -> False
    Ok(_) ->
      list.all(string.to_graphemes(href), fn(char) {
        !string.contains(forbidden, char)
      })
  }
}

const forbidden: String =
  " \t\n\r\u{0B}\u{0C}\u{A0}\u{3000}\u{2028}\u{2029}\u{FEFF}\"<>"

/// Turns `&lt;`, `&gt;`, `&amp;`, `&quot;` and `&#number;` back into characters. Returns `#(text, after, characters read)`.
fn entity(chars: List(String)) -> Result(#(String, List(String), Int), Nil) {
  case split_at(list.take(chars, 8), [";"], False) {
    Ok(#(name, _)) -> {
      let count = list.length(name) + 1
      let after = list.drop(chars, count)
      case string.concat(name) {
        "lt" -> Ok(#("<", after, count))
        "gt" -> Ok(#(">", after, count))
        "amp" -> Ok(#("&", after, count))
        "quot" -> Ok(#("\"", after, count))
        "#" <> digits ->
          case int.parse(digits) {
            Ok(code) ->
              case string.utf_codepoint(code) {
                Ok(point) ->
                  Ok(#(string.from_utf_codepoints([point]), after, count))
                Error(_) -> Error(Nil)
              }
            Error(_) -> Error(Nil)
          }
        _ -> Error(Nil)
      }
    }
    Error(_) -> Error(Nil)
  }
}

/// Splits at the first place where `marker` (a list of characters) appears: the part before and the part after the marker. With `escapes`, a character after `\` is not seen as the marker.
fn split_at(
  chars: List(String),
  marker: List(String),
  escapes: Bool,
) -> Result(#(List(String), List(String)), Nil) {
  case split_count(chars, marker, escapes) {
    Ok(#(before, after, _)) -> Ok(#(before, after))
    Error(_) -> Error(Nil)
  }
}

/// Like `split_at`, and also returns the number of characters before.
fn split_count(
  chars: List(String),
  marker: List(String),
  escapes: Bool,
) -> Result(#(List(String), List(String), Int), Nil) {
  split_loop(chars, marker, escapes, [], 0)
}

fn split_loop(
  chars: List(String),
  marker: List(String),
  escapes: Bool,
  before: List(String),
  count: Int,
) -> Result(#(List(String), List(String), Int), Nil) {
  case starts_with_list(chars, marker) {
    True ->
      Ok(#(list.reverse(before), list.drop(chars, list.length(marker)), count))
    False ->
      case chars, escapes {
        [], _ -> Error(Nil)
        ["\\", next, ..rest], True ->
          split_loop(rest, marker, escapes, [next, "\\", ..before], count + 2)
        [char, ..rest], _ ->
          split_loop(rest, marker, escapes, [char, ..before], count + 1)
      }
  }
}

fn starts_with_list(chars: List(String), marker: List(String)) -> Bool {
  case chars, marker {
    _, [] -> True
    [char, ..rest], [mark, ..more] if char == mark ->
      starts_with_list(rest, more)
    _, _ -> False
  }
}

/// The first character ahead that hits `stop` (the memory when usable). `pos` is the position of the head of `chars`.
fn look_ahead(
  chars: List(String),
  pos: Int,
  escapes: Bool,
  memo: Ahead,
  stop: fn(String, Bool) -> Bool,
) -> Ahead {
  let known = case memo {
    Ahead(from: from, at: at, ..) -> from <= pos && { at < 0 || pos <= at }
    Unknown -> False
  }
  case known {
    True -> memo
    False -> find(chars, pos, pos, escapes, stop)
  }
}

fn find(
  chars: List(String),
  from: Int,
  pos: Int,
  escapes: Bool,
  stop: fn(String, Bool) -> Bool,
) -> Ahead {
  case chars, escapes {
    [], _ -> Ahead(from: from, at: -1, char: "", escaped: False)
    ["\\", next, ..rest], True ->
      case stop("\\", False) {
        True -> Ahead(from: from, at: pos, char: "\\", escaped: False)
        False ->
          case stop(next, True) {
            True -> Ahead(from: from, at: pos + 1, char: next, escaped: True)
            False -> find(rest, from, pos + 2, escapes, stop)
          }
      }
    [char, ..rest], _ ->
      case stop(char, False) {
        True -> Ahead(from: from, at: pos, char: char, escaped: False)
        False -> find(rest, from, pos + 1, escapes, stop)
      }
  }
}

// ── Rendering ─────────────────────────────────────────────────────────────

/// The class and attributes of one element kind.
pub opaque type Part {
  Part(class: css.Class, attributes: List(Attribute))
}

/// A part with the given class and no attributes.
pub fn part(class: css.Class) -> Part {
  Part(class:, attributes: [])
}

/// Sets the attributes of a part.
pub fn with_attributes(part: Part, attributes: List(Attribute)) -> Part {
  Part(..part, attributes:)
}

/// The `Part` of each element kind. Start from `bare()` or `look()` and replace what you need.
pub opaque type Look {
  Look(
    heading: fn(Int) -> Part,
    paragraph: Part,
    blank: Part,
    code: Part,
    code_frame: Option(Part),
    quote: Part,
    bullets: Part,
    numbered: Part,
    item: Part,
    table: Part,
    table_frame: Option(Part),
    header_cell: Part,
    cell: Part,
    rule: Part,
    strong: Part,
    emphasis: Part,
    code_span: Part,
    link: Part,
    spaces: Spaces,
  )
}

/// A look with no classes or attributes; same as `bare()`.
pub fn look() -> Look {
  bare()
}

/// Sets the heading of each level (1 to 6); tags are `h1` to `h6`.
pub fn with_heading(look: Look, heading: fn(Int) -> Part) -> Look {
  Look(..look, heading:)
}

/// Sets the paragraph part.
pub fn with_paragraph(look: Look, paragraph: Part) -> Look {
  Look(..look, paragraph:)
}

/// Sets the part of one blank line (`Blanks`): an `aria-hidden` `p` holding one U+00A0.
pub fn with_blank(look: Look, blank: Part) -> Look {
  Look(..look, blank:)
}

/// Sets the `pre` of a code block (with `code` inside); the language goes to `data-lang`.
pub fn with_code(look: Look, code: Part) -> Look {
  Look(..look, code:)
}

/// Wraps the code `pre` in a `div` with this part; `None` does not wrap.
pub fn with_code_frame(look: Look, code_frame: Option(Part)) -> Look {
  Look(..look, code_frame:)
}

/// Sets the quote part.
pub fn with_quote(look: Look, quote: Part) -> Look {
  Look(..look, quote:)
}

/// Sets the bullet list part.
pub fn with_bullet_list(look: Look, bullets: Part) -> Look {
  Look(..look, bullets:)
}

/// Sets the numbered list part.
pub fn with_numbered(look: Look, numbered: Part) -> Look {
  Look(..look, numbered:)
}

/// Sets the list item part.
pub fn with_item(look: Look, item: Part) -> Look {
  Look(..look, item:)
}

/// Sets the table part.
pub fn with_table(look: Look, table: Part) -> Look {
  Look(..look, table:)
}

/// Wraps the table in a `div` with this part; `None` does not wrap.
pub fn with_table_frame(look: Look, table_frame: Option(Part)) -> Look {
  Look(..look, table_frame:)
}

/// Sets the header cell part (`th`, `scope="col"`).
pub fn with_header_cell(look: Look, header_cell: Part) -> Look {
  Look(..look, header_cell:)
}

/// Sets the body cell part.
pub fn with_cell(look: Look, cell: Part) -> Look {
  Look(..look, cell:)
}

/// Sets the rule part.
pub fn with_rule(look: Look, rule: Part) -> Look {
  Look(..look, rule:)
}

/// Sets the bold part.
pub fn with_strong(look: Look, strong: Part) -> Look {
  Look(..look, strong:)
}

/// Sets the italic part.
pub fn with_emphasis(look: Look, emphasis: Part) -> Look {
  Look(..look, emphasis:)
}

/// Sets the inline code part.
pub fn with_code_span(look: Look, code_span: Part) -> Look {
  Look(..look, code_span:)
}

/// Sets the link `a` part (`href` comes from the tree; put `rel` and the like here).
pub fn with_link(look: Look, link: Part) -> Look {
  Look(..look, link:)
}

/// Sets how runs of spaces are rendered.
pub fn with_spaces(look: Look, spaces: Spaces) -> Look {
  Look(..look, spaces:)
}

/// How runs of spaces are rendered.
pub type Spaces {
  /// Characters as written; HTML folds runs of blanks into one.
  CollapseSpaces
  /// Turns leading spaces and runs of two or more inside a line into U+00A0, keeping the look.
  KeepSpaces
}

fn no_part() -> Part {
  Part(class: css.class([]), attributes: [])
}

/// A look with no classes or attributes.
pub fn bare() -> Look {
  Look(
    heading: fn(_) { no_part() },
    paragraph: no_part(),
    blank: no_part(),
    code: no_part(),
    code_frame: None,
    quote: no_part(),
    bullets: no_part(),
    numbered: no_part(),
    item: no_part(),
    table: no_part(),
    table_frame: None,
    header_cell: no_part(),
    cell: no_part(),
    rule: no_part(),
    strong: no_part(),
    emphasis: no_part(),
    code_span: no_part(),
    link: no_part(),
    spaces: CollapseSpaces,
  )
}

/// Reads a text and renders it as one fragment of blocks; the wrapping element is up to the app.
pub fn view(text: String, options: Options, look: Look) -> Element {
  el.fragment(render(blocks(text, options), look))
}

/// Renders a parsed tree.
pub fn render(items: List(Block), look: Look) -> List(Element) {
  list.flat_map(items, render_block(_, look))
}

fn render_block(block: Block, look: Look) -> List(Element) {
  case block {
    Heading(level, inlines) -> {
      let part = look.heading(level)
      let make = case level {
        1 -> html.h1
        2 -> html.h2
        3 -> html.h3
        4 -> html.h4
        5 -> html.h5
        _ -> html.h6
      }
      [make(part.class, part.attributes, render_inlines(inlines, look))]
    }
    Paragraph(lines) -> [
      html.p(
        look.paragraph.class,
        look.paragraph.attributes,
        lines_view(lines, look),
      ),
    ]
    Blanks(count) ->
      list.repeat(
        html.p(
          look.blank.class,
          [attr.aria_hidden(True), ..look.blank.attributes],
          [el.text("\u{a0}")],
        ),
        count,
      )
    Code(lang, text) -> {
      let lang_attribute = case lang {
        "" -> []
        _ -> [attr.data("lang", lang)]
      }
      let pre =
        html.pre(
          look.code.class,
          list.append(look.code.attributes, lang_attribute),
          [html.code_([], [el.text(text)])],
        )
      [framed(pre, look.code_frame)]
    }
    Quote(items) -> [
      html.blockquote(
        look.quote.class,
        look.quote.attributes,
        render(items, look),
      ),
    ]
    Bullets(items) -> [
      html.ul(
        look.bullets.class,
        look.bullets.attributes,
        list.map(items, item_view(_, [], look)),
      ),
    ]
    Numbered(start, items) -> [
      html.ol(
        look.numbered.class,
        look.numbered.attributes,
        // Start number is carried on the first `li`'s `value` attribute.
        list.index_map(items, fn(item, index) {
          case index, start {
            0, 1 -> item_view(item, [], look)
            0, _ -> item_view(item, [attr.value(int.to_string(start))], look)
            _, _ -> item_view(item, [], look)
          }
        }),
      ),
    ]
    Table(header, rows) -> {
      let head =
        html.thead_([], [
          html.tr_(
            [],
            list.map(header, fn(cell) {
              html.th(
                look.header_cell.class,
                [attr.scope("col"), ..look.header_cell.attributes],
                render_inlines(cell, look),
              )
            }),
          ),
        ])
      let body =
        html.tbody_(
          [],
          list.map(rows, fn(row) {
            html.tr_(
              [],
              list.map(row, fn(cell) {
                html.td(
                  look.cell.class,
                  look.cell.attributes,
                  render_inlines(cell, look),
                )
              }),
            )
          }),
        )
      [
        framed(
          html.table(look.table.class, look.table.attributes, [head, body]),
          look.table_frame,
        ),
      ]
    }
    Rule -> [html.hr(look.rule.class, look.rule.attributes)]
  }
}

fn framed(element: Element, frame: Option(Part)) -> Element {
  case frame {
    Some(part) -> html.div(part.class, part.attributes, [element])
    None -> element
  }
}

/// When the first block of an item is a paragraph, drops the paragraph `p` and places the text directly (a one-line item is just text inside `li`).
fn item_view(item: List(Block), extra: List(Attribute), look: Look) -> Element {
  let children = case item {
    [Paragraph(lines), ..rest] ->
      list.append(lines_view(lines, look), render(rest, look))
    _ -> render(item, look)
  }
  html.li(look.item.class, list.append(look.item.attributes, extra), children)
}

/// Renders each line and puts a `br` between lines.
fn lines_view(lines: List(List(Inline)), look: Look) -> List(Element) {
  list.index_map(lines, fn(line, index) {
    case index {
      0 -> render_inlines(line, look)
      _ -> [html.br_([]), ..render_inlines(line, look)]
    }
  })
  |> list.flatten
}

/// Renders inline content. Text always goes through `el.text`, so it is escaped.
pub fn render_inlines(items: List(Inline), look: Look) -> List(Element) {
  list.index_map(items, fn(item, index) { inline_view(item, index == 0, look) })
}

fn inline_view(item: Inline, at_line_start: Bool, look: Look) -> Element {
  case item {
    Plain(value) ->
      el.text(case look.spaces {
        CollapseSpaces -> value
        KeepSpaces -> keep_spaces(value, at_line_start)
      })
    Strong(children) ->
      html.strong(
        look.strong.class,
        look.strong.attributes,
        render_inlines(children, look),
      )
    Emphasis(children) ->
      html.em(
        look.emphasis.class,
        look.emphasis.attributes,
        render_inlines(children, look),
      )
    CodeSpan(value) ->
      html.code(look.code_span.class, look.code_span.attributes, [
        el.text(value),
      ])
    Link(href, label) ->
      html.a(
        look.link.class,
        [attr.href(href), ..look.link.attributes],
        render_inlines(label, look),
      )
  }
}

/// HTML folds runs of blanks into one and drops leading blanks. Leading runs and runs of two or more inside a line become
/// U+00A0 (a single blank stays). Full-width blanks are never folded, so they are left alone.
fn keep_spaces(text: String, at_line_start: Bool) -> String {
  let graphemes = string.to_graphemes(text)
  let #(lead, rest) = case at_line_start {
    True -> list.split_while(graphemes, fn(char) { char == " " })
    False -> #([], graphemes)
  }
  let acc = case lead {
    [] -> []
    many -> [string.repeat(nbsp, list.length(many))]
  }
  keep_runs(rest, acc)
  |> list.reverse
  |> string.concat
}

fn keep_runs(graphemes: List(String), acc: List(String)) -> List(String) {
  case graphemes {
    [] -> acc
    _ -> {
      let #(spaces, after_spaces) =
        list.split_while(graphemes, fn(char) { char == " " })
      let #(word, rest) =
        list.split_while(after_spaces, fn(char) { char != " " })
      let acc = case spaces {
        [] -> acc
        [_] -> [" ", ..acc]
        many -> [string.repeat(nbsp, list.length(many)), ..acc]
      }
      let acc = case word {
        [] -> acc
        _ -> [string.concat(word), ..acc]
      }
      keep_runs(rest, acc)
    }
  }
}

const nbsp: String = "\u{a0}"
