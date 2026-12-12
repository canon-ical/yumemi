// gear の読みと JS の走査(0.16.0、yumemi-016-g1)。設計の正典は tech `_drafts/yumemi-lambda/design.v0.md` の
// 「gear ── 印と出どころは kit に揃え…」「gear の JS の走査」。
//
// - 読み:app の lock の package を `gen_ffi.mjs` の `locked_packages`(lock の無い app は `unlocked_packages`)で受け、
//   `[yumemi] gear`・`targets` はその返りに乗せる(読み直さない)。返りに無い指し先ごとの表
//   (`[yumemi.targets.<指し先>]` の `module = "…"` と、Workers の表の `durable_objects`、0.18.0)だけを、gear の
//   `gleam.toml` から `readTomlTables` で読み直す(読めない形は止める)。
//   `yumemi gear check` の gear 自身は、1 行の仮の package から `unlocked_packages` を呼んで同じ読みに乗せる(G2)
// - 走査:注釈と文字列の中身を空白にした字(行は元のまま)で、import の出どころ・Workers の部品・`x.env` と
//   `process.env` の読み(G2、G1 のゲート 2 の P1-4)・素の `env.<名>` と env を丸ごと変数に入れる形(分割代入・別名、G3、
//   G2 のゲート 2 の P1-1 の裁定 (a))・`x.secret("…")` / `x.vars("…")` の字の literal を拾う。**字を読む検査で、迂回を止める
//   ものではない** ── 別名に入れて呼ぶ形(`const b = env.X; b.get()`)・`x["secret"]("A")`・`f(x.env)` は抜ける
// - `scan_js`・`workers_parts` は app の ★ の警告(C4b、条でない exit 0 の行)も呼ぶ

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Error as GleamError, Ok, toList } from "../../gleam.mjs";
import { locked_packages, package_info, readTomlTables, TomlUnreadable, unlocked_packages } from "../gen_ffi.mjs";

// ── 走査 ───────────────────────────────────────────────────────────────────

// この語の後の `/` は正規表現の始まり(それ以外の語・数・`)`・`]` の後は割り算)
const REGEX_AFTER_WORDS = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);

/**
 * JS の字の「骨」:注釈と、文字列・template の字の部分・正規表現の中身を空白にした字(改行は残すので、長さと行は元と同じ)。
 * 引用符と template の `${ … }` の中の式は残す。
 */
export function js_code_view(source) {
  const out = source.split("");
  const n = source.length;
  const blank = (from, to) => {
    for (let k = from; k < to && k < n; k += 1) if (out[k] !== "\n") out[k] = " ";
  };
  const templates = []; // `${` を開いた時の `{` の深さ
  let depth = 0;
  let last = ""; // 直前の意味のある字(語なら語)
  let i = 0;
  // template の字の部分を `start` から読み、閉じの後か `${` の後の位置を返す
  const template = (start) => {
    let j = start;
    while (j < n) {
      if (source[j] === "\\") { j += 2; continue; }
      if (source[j] === "`") { blank(start, j); last = "\""; return j + 1; }
      if (source[j] === "$" && source[j + 1] === "{") {
        blank(start, j);
        templates.push(depth);
        depth += 1;
        last = "{";
        return j + 2;
      }
      j += 1;
    }
    blank(start, n);
    return n;
  };
  while (i < n) {
    const char = source[i];
    const next = source[i + 1];
    if (char === "/" && next === "/") {
      let j = source.indexOf("\n", i);
      if (j < 0) j = n;
      blank(i, j);
      i = j;
      continue;
    }
    if (char === "/" && next === "*") {
      const close = source.indexOf("*/", i + 2);
      const end = close < 0 ? n : close + 2;
      blank(i, end);
      i = end;
      continue;
    }
    if (char === "\"" || char === "'") {
      let j = i + 1;
      while (j < n && source[j] !== char && source[j] !== "\n") j += source[j] === "\\" ? 2 : 1;
      blank(i + 1, j);
      i = j + 1;
      last = "\"";
      continue;
    }
    if (char === "`") {
      i = template(i + 1);
      continue;
    }
    if (char === "{") { depth += 1; last = "{"; i += 1; continue; }
    if (char === "}") {
      depth -= 1;
      if (templates.length > 0 && templates[templates.length - 1] === depth) {
        templates.pop();
        i = template(i + 1);
        continue;
      }
      last = "}";
      i += 1;
      continue;
    }
    if (char === "/") {
      const regex = last === "" || (/^[A-Za-z_$]/.test(last) ? REGEX_AFTER_WORDS.has(last) : !/^[0-9)\]"]/.test(last));
      if (regex) {
        let j = i + 1;
        let inClass = false;
        while (j < n && source[j] !== "\n") {
          if (source[j] === "\\") { j += 2; continue; }
          if (source[j] === "[") inClass = true;
          else if (source[j] === "]") inClass = false;
          else if (source[j] === "/" && !inClass) break;
          j += 1;
        }
        blank(i + 1, j);
        i = j + 1;
        while (i < n && /[a-z]/.test(source[i])) i += 1;
        last = "\"";
        continue;
      }
      last = "/";
      i += 1;
      continue;
    }
    if (/[A-Za-z_$0-9]/.test(char)) {
      let j = i + 1;
      while (j < n && /[A-Za-z_$0-9]/.test(source[j])) j += 1;
      last = source.slice(i, j);
      i = j;
      continue;
    }
    if (!/\s/.test(char)) last = char;
    i += 1;
  }
  return out.join("");
}

/** 位置 `index` の行(1 から)。 */
function lineAt(source, index) {
  let line = 1;
  for (let k = 0; k < index && k < source.length; k += 1) if (source[k] === "\n") line += 1;
  return line;
}

/** 骨の `quote` の位置から始まる字の literal の中身(元の字)。template に `${` があれば読めない印 "?"(`raw` なら元の字のまま)。 */
function literalAt(source, view, quote, raw = false) {
  const mark = view[quote];
  const close = view.indexOf(mark, quote + 1);
  const text = source.slice(quote + 1, close < 0 ? source.length : close);
  return mark === "`" && text.includes("${") && !raw ? "?" : text;
}

// Workers の binding の口(KV・R2・D1・Queues・DO・Rate Limiting・Workflows・Service binding・Analytics Engine)。
// 一覧の正は design.v0「gear の JS の走査」(G2 で G1 のゲート 2 の P1-5 の 6 つを足した)
const WORKERS_METHODS = "get|put|delete|list|send|sendBatch|limit|idFromName|idFromString|fetch|run|input|prepare|batch|head|getWithMetadata|newUniqueId|writeDataPoint";
const MEMBER = String.raw`\s*(?:\?\.|\.)\s*`;

/**
 * JS の字を走査し、`[行, 種, 字]` の並びを返す(位置の順)。種は
 * - "import":静的・動的な import と require の指し先(字の literal でない指し先は "?")
 * - "workers":Workers の部品(`env` の欄に続く binding の口、大域の `caches.default`・`caches.open(`・`new WebSocketPair`・
 *   `new HTMLRewriter`、`request.cf`)
 * - "env":`x.env.<名>`・`x.env[…]`・素の `env.<名>`・`process.env` の読み(binding の口に続く `x.env.X.get(` は "workers" の
 *   側で 1 つ)
 * - "env_whole":env を丸ごと変数に入れる形(`const { A } = x.env`・`const e = x.env`・`= env`)。字は `x.env`・`env`
 * - "name":`x.secret("…")`・`x.vars("…")` の引数が字の literal(アプリの名を知っている)
 */
export function scan_js(source) {
  return toList(scan(source).map((found) => [found.line, found.kind, found.text]));
}

/** Workers の部品だけ(`cloudflare:*` の import を含む)を `[行, 字]` で。app の ★ の警告(C4b)が呼ぶ。 */
export function workers_parts(source) {
  return toList(
    scan(source)
      .filter((found) => found.kind === "workers" || (found.kind === "import" && found.text.startsWith("cloudflare:")))
      .map((found) => [found.line, found.kind === "import" ? `import "${found.text}"` : found.text]),
  );
}

function scan(source) {
  const view = js_code_view(source);
  const found = [];
  const add = (index, kind, text) => found.push({ index, line: lineAt(source, index), kind, text });
  // import:`import … from "x"`・`export … from "x"`・`import "x"`・`import("x")`・`require("x")`
  // 行は指し先の字の位置で数える(`;` を書かない JS で `export const a = 1` から後ろの `from "x"` までを 1 つに拾っても、
  // 行が `export` の行にならない)
  for (const match of view.matchAll(/(?<![\w$.])(?:import|export)\s+[^'"`;()]*?(?<![\w$])from\s*(['"`])/g)) {
    add(match.index + match[0].length - 1, "import", literalAt(source, view, match.index + match[0].length - 1));
  }
  for (const match of view.matchAll(/(?<![\w$.])import\s*(['"`])/g)) {
    add(match.index, "import", literalAt(source, view, match.index + match[0].length - 1));
  }
  for (const match of view.matchAll(/(?<![\w$.])(?:import|require)\s*\(\s*/g)) {
    const at = match.index + match[0].length;
    // 字の literal 1 つだけの引数(`import("x")`)だけを読む。`import("x" + y)`・`import(y)` は指し先が読めない印 "?"
    const close = /['"`]/.test(view[at] ?? "") ? view.indexOf(view[at], at + 1) : -1;
    const whole = close >= 0 && /^\s*[,)]/.test(view.slice(close + 1));
    add(match.index, "import", whole ? literalAt(source, view, at) : "?");
  }
  // Workers の部品:`env.X.get(`・`env["X"].get(`・`env.X.get?.(`(`x.env.X…`・`this.env.X…` も)
  const bindings = new Set(); // 部品の頭の `env` の位置(下の env の読みと 2 つに数えない)
  for (const match of view.matchAll(new RegExp(String.raw`(?<![\w$])env(?:${MEMBER}[A-Za-z_$][\w$]*|\s*(?:\?\.)?\s*\[[^\]\n]*\])${MEMBER}(?:${WORKERS_METHODS})\s*(?:\?\.)?\s*\(`, "g"))) {
    bindings.add(match.index);
    add(match.index, "workers", source.slice(match.index, match.index + match[0].length).replace(/\s+/g, ""));
  }
  // 大域の `caches.default`・`caches.open(`・`new WebSocketPair`・`new HTMLRewriter`(名だけでは拾わない ── `const caches =
  // new Map()`・引数の `caches`・`{ HTMLRewriter: 1 }` は通す。欄の `x.caches.default` は見ない。`globalThis.`・`self.` を前に
  // 付けた形は拾う)
  for (const match of view.matchAll(new RegExp(String.raw`(?<![\w$])(?:(?:globalThis|self)${MEMBER})?caches${MEMBER}(default(?![\w$])|open\s*\()`, "g"))) {
    if (/\.\s*$/.test(view.slice(0, match.index))) continue;
    add(match.index, "workers", match[1] === "default" ? "caches.default" : "caches.open(");
  }
  for (const match of view.matchAll(/(?<![\w$.])new\s+(?:(?:globalThis|self)\s*\.\s*)?(WebSocketPair|HTMLRewriter)(?![\w$])/g)) {
    add(match.index, "workers", `new ${match[1]}`);
  }
  for (const match of view.matchAll(new RegExp(String.raw`(?<![\w$])(?:request|req)${MEMBER}cf(?![\w$])`, "g"))) {
    if (/\.\s*$/.test(view.slice(0, match.index))) continue;
    add(match.index, "workers", source.slice(match.index, match.index + match[0].length).replace(/\s+/g, ""));
  }
  // env の読み:`x.env.<名>`・`x.env[…]`・素の `env.<名>`・`process.env`。gear は秘密と設定を `x.secret`・`x.vars` だけで読む
  // (G1 のゲート 2 の P1-4)。どの file で止めるかは gear.gleam が決める(Workers の部品を許す file では `process.env` だけ)
  for (const match of view.matchAll(new RegExp(String.raw`(?<![\w$])process${MEMBER}env(?![\w$])`, "g"))) {
    add(match.index, "env", "process.env");
  }
  for (const match of view.matchAll(new RegExp(String.raw`(?<=[\w$\])]\s*)(?:\?\.|\.)\s*(env)(?:${MEMBER}[A-Za-z_$][\w$]*|\s*(?:\?\.)?\s*\[[^\]\n]*\])`, "g"))) {
    const at = match.index + match[0].indexOf("env", 1);
    if (bindings.has(at)) continue;
    const head = view.slice(0, match.index).match(/([A-Za-z_$][\w$]*)\s*$/);
    if (head?.[1] === "process") continue;
    const start = chainStart(view, match.index);
    add(start, "env", source.slice(start, match.index + match[0].length).replace(/\s+/g, ""));
  }
  for (const match of view.matchAll(new RegExp(String.raw`(?<![\w$.])env(?:${MEMBER}[A-Za-z_$][\w$]*|\s*(?:\?\.)?\s*\[[^\]\n]*\])`, "g"))) {
    if (bindings.has(match.index)) continue;
    add(match.index, "env", source.slice(match.index, match.index + match[0].length).replace(/\s+/g, ""));
  }
  // env を丸ごと変数に入れる形:`=` の右が `<語>.env`・`env` で終わり、欄も呼びも続かない(分割代入・別名・既定の引数)
  for (const match of view.matchAll(/(?<![=!<>])=(?![=>])\s*/g)) {
    const at = match.index + match[0].length;
    const whole = view.slice(at).match(/^(?:[A-Za-z_$][\w$]*\s*(?:\?\.|\.)\s*)*env(?![\w$])/);
    if (!whole || /^\s*(?:\?\.|\.|\[|\(|`)/.test(view.slice(at + whole[0].length))) continue;
    const text = source.slice(at, at + whole[0].length).replace(/\s+/g, "");
    if (text === "process.env" || text === "process?.env") continue;
    add(at, "env_whole", text);
  }
  // アプリの名:`.secret("…")`・`.vars("…")`(`?.secret(`・`.secret?.(` も)。`${}` を持つ template は元の字のまま見せる
  for (const match of view.matchAll(new RegExp(String.raw`(?:\?\.|\.)\s*(secret|vars)\s*(?:\?\.)?\s*\(\s*(['"\`])`, "g"))) {
    const quote = match.index + match[0].length - 1;
    const literal = literalAt(source, view, quote, true);
    add(match.index, "name", `${match[1]}(${view[quote]}${literal}${view[quote]})`);
  }
  return found.sort((left, right) => left.index - right.index);
}

/**
 * `end`(`.env` の `.` の位置)の前に続く式の頭の始まり:`a.b`・`a?.b`・`f()`・`a[0]`・`import.meta` を辿る。`foo().env.A` を
 * `.env.A`、`import.meta.env.X` を `meta.env.X` と切らない(G2 のゲート 2 の P2-3)。
 */
function chainStart(view, end) {
  const skip = (at) => {
    while (at > 0 && /\s/.test(view[at - 1])) at -= 1;
    return at;
  };
  let start = end;
  for (;;) {
    let at = skip(start);
    const last = view[at - 1];
    if (last === ")" || last === "]") {
      const open = last === ")" ? "(" : "[";
      let depth = 0;
      let k = at - 1;
      for (; k >= 0; k -= 1) {
        if (view[k] === last) depth += 1;
        else if (view[k] === open && --depth === 0) break;
      }
      if (k < 0) return start;
      start = k;
      continue;
    }
    if (last === undefined || !/[\w$]/.test(last)) return start;
    while (at > 0 && /[\w$]/.test(view[at - 1])) at -= 1;
    start = at;
    const dot = skip(start);
    if (view[dot - 1] !== ".") return start;
    start = view[dot - 2] === "?" ? dot - 2 : dot - 1;
  }
}

/** Gleam の字の骨:`//` の注釈と文字列の中身を空白にした字(行は元のまま)。 */
function gleamCodeView(source) {
  const out = source.split("");
  const n = source.length;
  let i = 0;
  while (i < n) {
    if (source[i] === "/" && source[i + 1] === "/") {
      while (i < n && source[i] !== "\n") { out[i] = " "; i += 1; }
      continue;
    }
    if (source[i] === "\"") {
      let j = i + 1;
      while (j < n && source[j] !== "\"") j += source[j] === "\\" ? 2 : 1;
      for (let k = i + 1; k < j && k < n; k += 1) if (out[k] !== "\n") out[k] = " ";
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return out.join("");
}

/** Gleam の `@external(javascript, "<指し先>", …)` の指し先を `[行, 指し先]` で(注釈の中は読まない)。 */
export function gleam_externals(source) {
  const view = gleamCodeView(source);
  const found = [];
  for (const match of view.matchAll(/@external\s*\(\s*javascript\s*,\s*"/g)) {
    const quote = match.index + match[0].length - 1;
    const close = view.indexOf("\"", quote + 1);
    found.push([lineAt(source, match.index), source.slice(quote + 1, close < 0 ? source.length : close)]);
  }
  return toList(found);
}

/** byte の位置(glance の Span)の行(1 から)。 */
export function line_of_byte(text, offset) {
  return lineAt(Buffer.from(text, "utf8").subarray(0, offset).toString("utf8"), Number.MAX_SAFE_INTEGER);
}

// ── 読み ───────────────────────────────────────────────────────────────────

const JS_EXTENSIONS = [".mjs", ".js", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx"];

/** `<dir>/src` の下の JS の file(`src` からの道、並べた順)。Gleam が束に写す拡張子を全部見る。 */
export function js_files(dir) {
  const found = [];
  const walk = (current, prefix) => {
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch (_error) { return; }
    for (const entry of entries) {
      if (entry.isDirectory()) walk(path.join(current, entry.name), prefix + entry.name + "/");
      else if (JS_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) found.push(prefix + entry.name);
    }
  };
  walk(path.join(dir, "src"), "");
  return toList(found.sort());
}

/** 字の file(読めなければ "" と false)。 */
export function read_text(file) {
  try { return [fs.readFileSync(file, "utf8"), true]; } catch (_error) { return ["", false]; }
}

/** file が在るか。 */
export function is_file(file) {
  try { return fs.statSync(file).isFile(); } catch (_error) { return false; }
}

const TARGET_NAMES = ["workers", "lambda"];

const JS_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

// 殻の `import { <adapter> }`・`export const <class>=` に書けない語(ES の予約語と strict mode の語)
const JS_RESERVED = new Set([
  "await", "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "enum",
  "export", "extends", "false", "finally", "for", "function", "if", "implements", "import", "in", "instanceof", "interface",
  "let", "new", "null", "package", "private", "protected", "public", "return", "static", "super", "switch", "this", "throw",
  "true", "try", "typeof", "var", "void", "while", "with", "yield", "arguments", "eval", "undefined", "NaN", "Infinity",
]);

const OBJECT_KEYS = ["class", "adapter", "methods"];

// 殻の頂の名(`handlers`・`appSystem`・`durableObject`・`database`・`run` など)は全部小文字始まり。class・adapter を大文字始まりに限れば重ならない
const OBJECT_NAME = /^[A-Z][A-Za-z0-9_$]*$/;

/** 殻の名に書ける JS の識別子か(予約語でない)。 */
function jsName(value) {
  return typeof value === "string" && JS_IDENTIFIER.test(value) && !JS_RESERVED.has(value);
}

/**
 * `[yumemi.targets.workers]` の `durable_objects`(0.18.0)の項を読む。`{ objects: [[class, adapter, methods]], problems }`。
 * 項の形の誤り(第 55 条)は 1 つずつ `problems` に入れ、1 つでもあれば `objects` は空(誤りを直すまで殻へ出さない)。
 */
function gearObjects(items) {
  const problems = [];
  const objects = [];
  const where = (index) => `item ${index + 1} of [yumemi.targets.workers] durable_objects`;
  items.forEach((item, index) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      problems.push(`${where(index)} is not an inline table (write { class = "…", adapter = "…", methods = ["…"] })`);
      return;
    }
    const before = problems.length;
    for (const key of Object.keys(item)) {
      if (!OBJECT_KEYS.includes(key)) problems.push(`${where(index)} has an unknown key ${key} (the keys are class, adapter and methods)`);
    }
    for (const key of OBJECT_KEYS) {
      if (!Object.hasOwn(item, key)) problems.push(`${where(index)} has no ${key} (class, adapter and methods are all needed)`);
    }
    for (const key of ["class", "adapter"]) {
      if (!Object.hasOwn(item, key)) continue;
      if (!jsName(item[key])) problems.push(`the ${key} ${JSON.stringify(item[key])} of ${where(index)} is not a JS identifier`);
      else if (!OBJECT_NAME.test(item[key])) problems.push(`the ${key} ${JSON.stringify(item[key])} of ${where(index)} does not start with an upper-case letter (class and adapter names start with an upper-case letter so they do not collide with the shell's own names)`);
    }
    if (Object.hasOwn(item, "methods")) {
      const methods = item.methods;
      if (!Array.isArray(methods) || !methods.every((name) => typeof name === "string")) {
        problems.push(`the methods of ${where(index)} are not a list of strings`);
      } else if (methods.length === 0) {
        problems.push(`the methods of ${where(index)} are empty (write at least one method to expose over RPC)`);
      } else {
        for (const name of methods.filter((name) => !JS_IDENTIFIER.test(name))) problems.push(`${JSON.stringify(name)} in the methods of ${where(index)} is not a JS identifier`);
        if (methods.includes("constructor")) problems.push(`the methods of ${where(index)} include constructor (constructor cannot be exposed over RPC)`);
        const seen = new Set();
        for (const name of methods) {
          if (seen.has(name)) problems.push(`the methods of ${where(index)} list ${JSON.stringify(name)} twice`);
          seen.add(name);
        }
      }
    }
    if (problems.length === before) objects.push([item.class, item.adapter, item.methods]);
  });
  const classes = new Set();
  for (const [name] of objects) {
    if (classes.has(name)) problems.push(`[yumemi.targets.workers] durable_objects lists the class ${JSON.stringify(name)} twice`);
    classes.add(name);
  }
  for (const [name] of objects) {
    if (objects.some(([, adapter]) => adapter === name)) problems.push(`[yumemi.targets.workers] durable_objects has ${JSON.stringify(name)} as both a class and an adapter (the shell imports adapters and exports classes, so they cannot share a name)`);
  }
  return { objects: problems.length === 0 ? objects : [], problems };
}

/**
 * gear の `gleam.toml` の指し先ごとの表(`[yumemi.targets.<指し先>]`)。`gen_ffi.mjs` の `readTomlTables` で読み(複数行の
 * 配列と inline table を読むため、0.18.0)、読める key は `module = "<道>"`(両方の表)と `durable_objects`(Workers の表
 * だけ、inline table の配列)。`yumemi.` で始まる他の見出し・`[[yumemi…]]` の表・他の key・`[yumemi]` の
 * `durable_objects` は読めない物として `{ unreadable }` を返す。`{ modules, objects, problems }`(`objects`・`problems` は
 * `gearObjects`)。
 */
function targetModules(tomlFile) {
  const empty = { modules: [], objects: [], problems: [] };
  let tables;
  try {
    tables = readTomlTables(fs.readFileSync(tomlFile, "utf8"));
  } catch (error) {
    if (error instanceof TomlUnreadable) return { unreadable: error.message };
    return empty;
  }
  if (Object.hasOwn(tables.yumemi ?? {}, "durable_objects")) {
    return { unreadable: "durable_objects cannot be written in [yumemi] (only inside [yumemi.targets.workers])" };
  }
  const modules = [];
  let objects = { objects: [], problems: [] };
  for (const [name, table] of Object.entries(tables)) {
    if (name.startsWith("[[yumemi.") || name === "[[yumemi]]") {
      return { unreadable: `${name} is a heading that cannot be read (write durable_objects inside [yumemi.targets.workers] as an array of inline tables)` };
    }
    if (!name.startsWith("yumemi.")) continue;
    const target = name.match(/^yumemi\.targets\.([a-z]+)$/)?.[1];
    if (target === undefined || !TARGET_NAMES.includes(target)) return { unreadable: `[${name}] is a heading that cannot be read (the headings are [yumemi.targets.workers] and [yumemi.targets.lambda])` };
    for (const key of Object.keys(table)) {
      if (key === "module") continue;
      if (key === "durable_objects" && target === "lambda") {
        return { unreadable: "durable_objects cannot be written in [yumemi.targets.lambda] (only the Workers shell exports Durable Objects; write them inside [yumemi.targets.workers] only)" };
      }
      if (key === "durable_objects") continue;
      return { unreadable: `cannot read a line of [yumemi.targets.${target}] (write only module = "<path>" and, in the Workers table, durable_objects): ${key}` };
    }
    if (!Object.hasOwn(table, "module")) return { unreadable: `[yumemi.targets.${target}] has no module` };
    if (typeof table.module !== "string") return { unreadable: `cannot read a line of [yumemi.targets.${target}] (module is a string "<path>"): module` };
    modules.push([target, table.module]);
    if (Object.hasOwn(table, "durable_objects")) {
      if (!Array.isArray(table.durable_objects)) {
        return { unreadable: "durable_objects in [yumemi.targets.workers] is not an array (durable_objects = [{ class = \"…\", adapter = \"…\", methods = [\"…\"] }])" };
      }
      objects = gearObjects(table.durable_objects);
    }
  }
  return { modules, objects: objects.objects, problems: objects.problems };
}

/**
 * JS の字が名指しで export する名(`export class X`・`export const X`・`export { a, b as X }`・`export { X } from '…'`)。
 * `export *` は辿らない。注釈と文字列の中は読まない(`js_code_view`)。字を読む検査で、迂回を止めるものではない。
 */
export function exported_names(source) {
  const view = js_code_view(source);
  const found = [];
  for (const match of view.matchAll(/(?<![\w$.])export\s+(?:class|const)\s+([A-Za-z_$][\w$]*)/g)) found.push(match[1]);
  for (const match of view.matchAll(/(?<![\w$.])export\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(",")) {
      const names = part.trim().split(/\s+as\s+/);
      const name = names[names.length - 1].trim();
      if (name !== "") found.push(name);
    }
  }
  return toList([...new Set(found)]);
}

/**
 * lock の 1 行を Gleam へ渡す形:`#(name, source, dir, gear, targets を書いた, targets, 指し先ごとの module, unreadable,
 * toml_missing, requirements, 指し先の表の読めない理由)`。指し先ごとの module の表が読めないのは、gear だと分かった後の
 * 書き方の誤りなので `unreadable`(第 53 条)と分けて返す(第 55 条、G1 のゲート 2 の P2-5)。0.18.0 で末尾に gear の DO
 * (`[class, adapter, methods]` の並び)と、その項の形の誤り(第 55 条)を足した。
 */
function entryTuple(entry, dir) {
  const packageDir = entry.path ?? path.join(dir, "build/packages", entry.name);
  const gear = entry.yumemi?.gear === true;
  const unreadable = entry.unreadable ?? "";
  let modules = [];
  let objects = [];
  let problems = [];
  let targetsUnreadable = "";
  if (gear && unreadable === "") {
    const read = targetModules(path.join(packageDir, "gleam.toml"));
    if (read.unreadable !== undefined) targetsUnreadable = read.unreadable;
    else {
      modules = read.modules;
      objects = read.objects.map(([name, adapter, methods]) => [name, adapter, toList(methods)]);
      problems = read.problems;
    }
  }
  const targets = entry.yumemi?.targets;
  return [
    entry.name,
    entry.source,
    packageDir,
    gear,
    Array.isArray(targets),
    toList(Array.isArray(targets) ? targets : []),
    toList(modules),
    unreadable,
    entry.missingToml === true,
    toList(entry.requirements ?? []),
    targetsUnreadable,
    toList(objects),
    toList(problems),
  ];
}

/**
 * app の依存の package(lock があれば lock、無ければ `gleam.toml` の path を辿った閉包。`gleam.toml` も無ければ空)を
 * `#(lock がある, [entryTuple の形])` で。
 */
export function gear_entries(dir) {
  const present = fs.existsSync(path.join(dir, "manifest.toml"));
  const entries = present
    ? locked_packages(dir)
    : fs.existsSync(path.join(dir, "gleam.toml"))
      ? unlocked_packages(dir)
      : [];
  return [present, toList(entries.map((entry) => entryTuple(entry, dir)))];
}

/**
 * `yumemi gear check` の gear 自身(`dir` の `gleam.toml`)を `entryTuple` の形で。`[yumemi]` の読みを増やさないよう、
 * gear を path で持つ 1 行の仮の package を OS の一時 dir に置いて `unlocked_packages` に読ませ、その最初の 1 つ(gear)を返す。
 * `requirements` は gear の直接の依存の名。一時 dir が作れなければ Error(理由)(G2 のゲート 2 の P2-4 ── stack を出して
 * exit 1 で終わらず、gear.gleam が exit 4 の行にする)。
 */
export function gear_self(dir) {
  const root = path.resolve(dir);
  const [name, , , , , unreadable] = package_info(root);
  if (unreadable !== "") {
    return new Ok(entryTuple({ name, source: "local", path: root, unreadable, missingToml: !fs.existsSync(path.join(root, "gleam.toml")) }, root));
  }
  let temp;
  try {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "yumemi-gear-check-"));
  } catch (error) {
    return new GleamError(`${os.tmpdir()}: ${error?.code ?? error?.message ?? String(error)}`);
  }
  try {
    fs.writeFileSync(
      path.join(temp, "gleam.toml"),
      `name = "yumemi_gear_check"\nversion = "0.0.0"\n\n[dependencies]\n${JSON.stringify(name)} = { path = ${JSON.stringify(root)} }\n`,
    );
    return new Ok(entryTuple(unlocked_packages(temp)[0], root));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
