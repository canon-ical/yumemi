// yumemi yumemi/front -- Fast string head/tail helpers. `gleam_stdlib`'s JS `trim_end` uses a
// regex (`[whitespace]*$`) that is quadratic on long runs of whitespace (~270ms for 30,000 spaces).
// `string.length` and `string.drop_start` use `Intl.Segmenter` and UTF-8 conversion. For hot
// line-by-line paths, ASCII prefixes are counted by code unit (safe unless the following char may
// combine with the last ASCII char).

// Same set as stdlib's `unicode_whitespaces`.
const spaces = new Set([0x20, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x85, 0x2028, 0x2029]);

export function trim_end(text) {
  let end = text.length;
  while (end > 0 && spaces.has(text.charCodeAt(end - 1))) end--;
  return end === text.length ? text : text.slice(0, end);
}

// Whether the next char could combine with the preceding char (code units below U+0300 do not combine).
const joins = (text, index) => index < text.length && text.charCodeAt(index) >= 0x300;

// Counts leading ASCII blanks (space, tab, VT, FF). Returns -1 if another whitespace (e.g. CR) or
// a possibly combining char follows so the caller falls back to grapheme counting.
export function ascii_indent(text) {
  let index = 0;
  for (; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code === 0x20 || code === 0x09 || code === 0x0b || code === 0x0c) continue;
    if (spaces.has(code)) return -1;
    break;
  }
  return joins(text, index) ? -1 : index;
}

// Returns true if the first `count` code units are non-CR ASCII and the next char cannot combine
// (guaranteeing `count` code units equal `count` graphemes).
export function ascii_head(text, count) {
  if (count > text.length) return false;
  for (let index = 0; index < count; index++) {
    const code = text.charCodeAt(index);
    if (code >= 0x80 || code === 0x0d) return false;
  }
  return !joins(text, count);
}

export function drop_units(text, count) {
  return text.slice(count);
}
