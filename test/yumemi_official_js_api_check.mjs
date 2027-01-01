// Static regression check ensuring `src/**/*.mjs` uses only Gleam's official JavaScript
// externals API (Gleam 1.13+) and never relies on compiler-internal classes, field positions,
// `$const` singletons, internal List/Result methods, or mismatched predicate/accessor pairs.
// Outputs `<file>:<line>: [<rule>] <snippet>`, one per line; empty string when clean.
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

const INTERNAL_IMPORT_NAMES = new Set([
  "Ok",
  "Error",
  "Some",
  "None",
  "List",
  "Empty",
  "NonEmpty",
  "toList",
  "prepend",
  "CustomType",
]);

const BUILTIN_CLASSES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "Object",
  "Array",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Promise",
  "Date",
  "RegExp",
  "Function",
  "URL",
  "URLSearchParams",
  "Headers",
  "Request",
  "Response",
  "Blob",
  "File",
  "TextEncoder",
  "TextDecoder",
  "AbortController",
  "ArrayBuffer",
  "Uint8Array",
  "Int32Array",
  "DataView",
  "Intl.DateTimeFormat",
  "CSSStyleSheet",
  "CustomEvent",
  "Event",
  "DOMParser",
  "HTMLSelectElement",
  "HTMLDialogElement",
  "WebSocket",
  "WebSocketPair",
  "WebSocketRequestResponsePair",
  "HTMLRewriter",
]);

// Explicit per-file allowlist for pure JS / external classes (never Gleam custom types).
const FILE_NEW_ALLOWLIST = {
  "src/yumemi/sealed_ffi.mjs": new Set(["SealRequest"]),
  "src/yumemi/secret_ffi.mjs": new Set(["SecretRequest"]),
  "src/yumemi/server/seal.mjs": new Set(["SealedValue"]),
  "src/yumemi/server/system.mjs": new Set(["Answer"]),
  "src/yumemi/server/target.mjs": new Set(["TargetError"]),
  "src/yumemi/server/blobs.mjs": new Set(["TargetError"]),
  "src/yumemi/server/edge.mjs": new Set(["TargetError"]),
  "src/yumemi/server/aws/cloudfront.mjs": new Set(["TargetError"]),
  "src/yumemi/server/target/env.mjs": new Set(["TargetError"]),
  "src/yumemi/server/target/lambda.mjs": new Set(["TargetError"]),
  "src/yumemi/server/worker.mjs": new Set(["Adapter"]),
  "src/yumemi/server/postgres.mjs": new Set(["Client"]),
};

const FILE_INSTANCEOF_ALLOWLIST = {
  "src/yumemi/sealed_ffi.mjs": new Set(["SealRequest"]),
  "src/yumemi/secret_ffi.mjs": new Set(["SecretRequest"]),
  "src/yumemi/server/seal.mjs": new Set(["SealedValue"]),
  "src/yumemi/server/system.mjs": new Set(["Answer"]),
  "src/yumemi/server/target.mjs": new Set(["TargetError"]),
  "src/yumemi/server/blobs.mjs": new Set(["TargetError"]),
  "src/yumemi/server/edge.mjs": new Set(["TargetError"]),
  "src/yumemi/server/aws/cloudfront.mjs": new Set(["TargetError"]),
  "src/yumemi/server/target/env.mjs": new Set(["TargetError"]),
  "src/yumemi/server/target/lambda.mjs": new Set(["TargetError"]),
  "src/yumemi/server/postgres.mjs": new Set(["DatabaseError"]),
  // Guarded diagnostic boundary preventing key leakage on non-Gleam plain objects.
  "src/yumemi/server/codec.mjs": new Set(["prelude.CustomType"]),
};

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "typeof",
  "void",
  "delete",
  "in",
  "instanceof",
  "new",
  "of",
  "await",
  "yield",
  "else",
  "do",
]);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function lineAt(source, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

function snippetAt(lines, line) {
  return (lines[line - 1] ?? "").trim().slice(0, 120);
}

// Replaces comments with spaces while keeping newlines and string literals intact.
export function stripComments(source) {
  const out = [];
  const n = source.length;
  let i = 0;
  let lastWord = "";
  let lastSig = "";
  const templateDepths = [];

  const canStartRegex = () => {
    if (lastSig === "") return true;
    if ("([{:;,?!=&|^+-*%<>~".includes(lastSig)) return true;
    if (REGEX_PRECEDING_KEYWORDS.has(lastWord)) return true;
    return false;
  };

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === "/" && next === "/") {
      while (i < n && source[i] !== "\n") {
        out.push(" ");
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out.push(" ", " ");
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        out.push(source[i] === "\n" ? "\n" : " ");
        i++;
      }
      if (i < n) {
        out.push(" ", " ");
        i += 2;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out.push(ch);
      i++;
      while (i < n && source[i] !== quote) {
        if (source[i] === "\\" && i + 1 < n) {
          out.push(source[i], source[i + 1]);
          i += 2;
        } else {
          out.push(source[i]);
          i++;
        }
      }
      if (i < n) {
        out.push(source[i]);
        i++;
      }
      lastWord = "";
      lastSig = quote;
      continue;
    }
    if (ch === "`") {
      out.push(ch);
      i++;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          out.push(source[i], source[i + 1]);
          i += 2;
        } else if (source[i] === "$" && source[i + 1] === "{") {
          out.push("$", "{");
          i += 2;
          templateDepths.push(0);
          lastWord = "";
          lastSig = "{";
          break;
        } else if (source[i] === "`") {
          out.push("`");
          i++;
          lastWord = "";
          lastSig = "`";
          break;
        } else {
          out.push(source[i]);
          i++;
        }
      }
      continue;
    }
    if (ch === "}" && templateDepths.length > 0 && templateDepths[templateDepths.length - 1] === 0) {
      templateDepths.pop();
      out.push("}");
      i++;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          out.push(source[i], source[i + 1]);
          i += 2;
        } else if (source[i] === "$" && source[i + 1] === "{") {
          out.push("$", "{");
          i += 2;
          templateDepths.push(0);
          lastWord = "";
          lastSig = "{";
          break;
        } else if (source[i] === "`") {
          out.push("`");
          i++;
          lastWord = "";
          lastSig = "`";
          break;
        } else {
          out.push(source[i]);
          i++;
        }
      }
      continue;
    }
    if (ch === "/" && canStartRegex()) {
      out.push(ch);
      i++;
      let inClass = false;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          out.push(source[i], source[i + 1]);
          i += 2;
        } else if (source[i] === "[") {
          inClass = true;
          out.push("[");
          i++;
        } else if (source[i] === "]") {
          inClass = false;
          out.push("]");
          i++;
        } else if (source[i] === "/" && !inClass) {
          out.push("/");
          i++;
          while (i < n && /[a-z]/i.test(source[i])) {
            out.push(source[i]);
            i++;
          }
          break;
        } else if (source[i] === "\n") {
          out.push("\n");
          i++;
          break;
        } else {
          out.push(source[i]);
          i++;
        }
      }
      lastWord = "";
      lastSig = "/";
      continue;
    }

    if (ch === "{" && templateDepths.length > 0) templateDepths[templateDepths.length - 1]++;
    else if (ch === "}" && templateDepths.length > 0) templateDepths[templateDepths.length - 1]--;

    if (/[A-Za-z0-9_$]/.test(ch)) {
      let word = ch;
      out.push(ch);
      i++;
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) {
        word += source[i];
        out.push(source[i]);
        i++;
      }
      lastWord = word;
      lastSig = word[word.length - 1];
      continue;
    }

    out.push(ch);
    if (!/\s/.test(ch)) {
      lastWord = "";
      lastSig = ch;
    }
    i++;
  }
  return out.join("");
}

// Replaces comments, string literals, template text, and regex bodies with spaces while keeping line numbers.
export function jsCodeView(source) {
  const out = [];
  const n = source.length;
  let i = 0;
  let lastWord = "";
  let lastSig = "";
  const templateDepths = [];

  const canStartRegex = () => {
    if (lastSig === "") return true;
    if ("([{:;,?!=&|^+-*%<>~".includes(lastSig)) return true;
    if (REGEX_PRECEDING_KEYWORDS.has(lastWord)) return true;
    return false;
  };

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === "/" && next === "/") {
      while (i < n && source[i] !== "\n") {
        out.push(" ");
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out.push(" ", " ");
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        out.push(source[i] === "\n" ? "\n" : " ");
        i++;
      }
      if (i < n) {
        out.push(" ", " ");
        i += 2;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out.push(quote);
      i++;
      while (i < n && source[i] !== quote) {
        if (source[i] === "\\" && i + 1 < n) {
          out.push(" ", source[i + 1] === "\n" ? "\n" : " ");
          i += 2;
        } else {
          out.push(source[i] === "\n" ? "\n" : " ");
          i++;
        }
      }
      if (i < n) {
        out.push(quote);
        i++;
      }
      lastWord = "";
      lastSig = quote;
      continue;
    }
    if (ch === "`") {
      out.push("`");
      i++;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          out.push(" ", source[i + 1] === "\n" ? "\n" : " ");
          i += 2;
        } else if (source[i] === "$" && source[i + 1] === "{") {
          out.push("$", "{");
          i += 2;
          templateDepths.push(0);
          lastWord = "";
          lastSig = "{";
          break;
        } else if (source[i] === "`") {
          out.push("`");
          i++;
          lastWord = "";
          lastSig = "`";
          break;
        } else {
          out.push(source[i] === "\n" ? "\n" : " ");
          i++;
        }
      }
      continue;
    }
    if (ch === "}" && templateDepths.length > 0 && templateDepths[templateDepths.length - 1] === 0) {
      templateDepths.pop();
      out.push("}");
      i++;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          out.push(" ", source[i + 1] === "\n" ? "\n" : " ");
          i += 2;
        } else if (source[i] === "$" && source[i + 1] === "{") {
          out.push("$", "{");
          i += 2;
          templateDepths.push(0);
          lastWord = "";
          lastSig = "{";
          break;
        } else if (source[i] === "`") {
          out.push("`");
          i++;
          lastWord = "";
          lastSig = "`";
          break;
        } else {
          out.push(source[i] === "\n" ? "\n" : " ");
          i++;
        }
      }
      continue;
    }
    if (ch === "/" && canStartRegex()) {
      out.push("/");
      i++;
      let inClass = false;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          out.push(" ", source[i + 1] === "\n" ? "\n" : " ");
          i += 2;
        } else if (source[i] === "[") {
          inClass = true;
          out.push(" ");
          i++;
        } else if (source[i] === "]") {
          inClass = false;
          out.push(" ");
          i++;
        } else if (source[i] === "/" && !inClass) {
          out.push("/");
          i++;
          while (i < n && /[a-z]/i.test(source[i])) {
            out.push(source[i]);
            i++;
          }
          break;
        } else if (source[i] === "\n") {
          out.push("\n");
          i++;
          break;
        } else {
          out.push(" ");
          i++;
        }
      }
      lastWord = "";
      lastSig = "/";
      continue;
    }

    if (ch === "{" && templateDepths.length > 0) templateDepths[templateDepths.length - 1]++;
    else if (ch === "}" && templateDepths.length > 0) templateDepths[templateDepths.length - 1]--;

    if (/[A-Za-z0-9_$]/.test(ch)) {
      let word = ch;
      out.push(ch);
      i++;
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) {
        word += source[i];
        out.push(source[i]);
        i++;
      }
      lastWord = word;
      lastSig = word[word.length - 1];
      continue;
    }

    out.push(ch);
    if (!/\s/.test(ch)) {
      lastWord = "";
      lastSig = ch;
    }
    i++;
  }
  return out.join("");
}

function findMatching(text, openIndex, openChar, closeChar) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === openChar) depth++;
    else if (text[i] === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Extracts the statement/block guarded by an `if (...)` condition (excluding any `else` branch).
function extractIfConsequent(code, afterCondIndex) {
  let i = afterCondIndex;
  while (i < code.length && /\s/.test(code[i])) i++;
  if (i >= code.length) return null;
  if (code[i] === "{") {
    const end = findMatching(code, i, "{", "}");
    return end >= 0 ? { start: i, text: code.slice(i, end + 1) } : null;
  }
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  const start = i;
  for (; i < code.length; i++) {
    const ch = code[i];
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
    else if (ch === "{") brace++;
    else if (ch === "}") {
      if (brace === 0) break;
      brace--;
    } else if (ch === ";" && paren === 0 && bracket === 0 && brace === 0) {
      i++;
      break;
    }
  }
  return { start, text: code.slice(start, i) };
}

// Extracts positive `<Type>$is<Ctor>(<var>)` predicates from a condition when not negated or OR-combined.
function positivePredicates(condition) {
  // Skip conditions with top-level `||` since a single positive predicate is not guaranteed to hold.
  let depth = 0;
  for (let i = 0; i < condition.length - 1; i++) {
    const ch = condition[i];
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    else if (depth === 0 && ch === "|" && condition[i + 1] === "|") return [];
  }
  const preds = [];
  const re = /([A-Z][A-Za-z0-9]*)\$is([A-Z][A-Za-z0-9]*)\(\s*([A-Za-z_$][\w.$]*)\s*\)/g;
  for (const m of condition.matchAll(re)) {
    const before = condition.slice(0, m.index).trimEnd();
    if (before.endsWith("!")) continue;
    preds.push({ type: m[1], ctor: m[2], variable: m[3] });
  }
  return preds;
}

function checkMismatchInRegion(file, lines, code, regionStart, regionText, pred, violations) {
  const escapedVar = pred.variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const accessorRe = new RegExp(
    `\\b${pred.type}\\$([A-Z][A-Za-z0-9]*)\\$[A-Za-z0-9_]+\\(\\s*${escapedVar}\\s*\\)`,
    "g",
  );
  for (const m of regionText.matchAll(accessorRe)) {
    if (m[1] !== pred.ctor) {
      const line = lineAt(code, regionStart + m.index);
      violations.push(
        `${file}:${line}: [R8_ACCESSOR_MISMATCH] ${pred.type}$is${pred.ctor}(${pred.variable}) paired with ${pred.type}$${m[1]}$...: ${snippetAt(lines, line)}`,
      );
    }
  }
}

export function scanFile(file, source) {
  const violations = [];
  const lines = source.split("\n");
  const noComments = stripComments(source);
  const code = jsCodeView(source);

  // R1_INTERNAL_IMPORT: named imports of compiler-internal symbols from gleam/prelude/option.mjs.
  const importRe = /\bimport\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g;
  for (const m of noComments.matchAll(importRe)) {
    const specifier = m[3];
    if (!/(?:^|\/)(?:gleam|prelude|option)\.mjs$/.test(specifier)) continue;
    const names = m[1]
      .split(",")
      .map((part) => part.trim().split(/\s+as\s+/)[0].trim())
      .filter(Boolean);
    const bad = names.filter((name) => INTERNAL_IMPORT_NAMES.has(name));
    if (bad.length > 0) {
      const line = lineAt(noComments, m.index);
      violations.push(
        `${file}:${line}: [R1_INTERNAL_IMPORT] ${bad.join(", ")} from ${specifier}: ${snippetAt(lines, line)}`,
      );
    }
  }

  // R2_CONST_EXPORT: compiler-internal `$const` singleton references.
  for (const m of code.matchAll(/\b[A-Za-z0-9_$]*\$const\b/g)) {
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R2_CONST_EXPORT] ${m[0]}: ${snippetAt(lines, line)}`);
  }

  // R3_LIST_RESULT_METHODS: non-official List/Result helper calls and `toList(...)`.
  for (const m of code.matchAll(/\.\s*(toArray|fromArray|isOk|isResult|atLeastLength|hasLength|countLength)\s*\(/g)) {
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R3_LIST_RESULT_METHODS] .${m[1]}(): ${snippetAt(lines, line)}`);
  }
  for (const m of code.matchAll(/\btoList\s*\(/g)) {
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R3_LIST_RESULT_METHODS] toList(): ${snippetAt(lines, line)}`);
  }

  // R4_GLEAM_NEW: `new <Ctor>(...)` outside built-in and explicitly allowed JS classes.
  const allowedNew = FILE_NEW_ALLOWLIST[file];
  for (const m of code.matchAll(/\bnew\s+([A-Za-z_$][\w$.[\]]*)\s*\(/g)) {
    const target = m[1];
    if (BUILTIN_CLASSES.has(target) || allowedNew?.has(target)) continue;
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R4_GLEAM_NEW] new ${target}(...): ${snippetAt(lines, line)}`);
  }

  // R5_GLEAM_INSTANCEOF: `instanceof <Ctor>` outside built-in and explicitly allowed JS classes.
  const allowedInstanceof = FILE_INSTANCEOF_ALLOWLIST[file];
  for (const m of code.matchAll(/\binstanceof\s+([A-Za-z_$][\w$.]*)/g)) {
    const target = m[1];
    if (BUILTIN_CLASSES.has(target)) continue;
    if (allowedInstanceof?.has(target)) {
      if (file === "src/yumemi/server/codec.mjs" && target === "prelude.CustomType") {
        const line = lineAt(code, m.index);
        const lineText = (lines[line - 1] ?? "").replace(/\s+/g, "");
        if (!lineText.includes("typeofprelude.CustomType==='function'&&")) {
          violations.push(
            `${file}:${line}: [R5_GLEAM_INSTANCEOF] prelude.CustomType missing typeof guard: ${snippetAt(lines, line)}`,
          );
        }
      }
      continue;
    }
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R5_GLEAM_INSTANCEOF] instanceof ${target}: ${snippetAt(lines, line)}`);
  }

  // R6_GLEAM_INDEX_ZERO: positional `[0]` reads on Gleam custom-type values.
  for (const m of code.matchAll(/\b(decoded|result|outcome|option|arg|key|declared)\s*(\?\.)?\[\s*0\s*\]/g)) {
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R6_GLEAM_INDEX_ZERO] ${m[0]}: ${snippetAt(lines, line)}`);
  }
  for (const m of code.matchAll(/\.\s*(at|subject|theme)\s*(\?\.)?\[\s*0\s*\]/g)) {
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R6_GLEAM_INDEX_ZERO] ${m[0]}: ${snippetAt(lines, line)}`);
  }

  // R7_LIST_SPREAD_FOROF: direct spread or `for..of` on known Gleam List fields.
  const gleamListField =
    "(?:[A-Za-z_$][\\w$]*(?:\\?\\.|\\.))*(?:service\\.allow|route\\.routes|api\\.routes|entry\\.hosts|module\\??\\.requires)\\b";
  for (const m of code.matchAll(new RegExp(`\\.\\.\\.\\s*\\(?\\s*${gleamListField}`, "g"))) {
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R7_LIST_SPREAD_FOROF] ${m[0].trim()}: ${snippetAt(lines, line)}`);
  }
  for (const m of code.matchAll(
    new RegExp(`\\bfor\\s*\\(\\s*(?:const|let|var)\\s+[A-Za-z_$][\\w$]*\\s+of\\s+\\(?\\s*${gleamListField}`, "g"),
  )) {
    const line = lineAt(code, m.index);
    violations.push(`${file}:${line}: [R7_LIST_SPREAD_FOROF] ${m[0].trim()}: ${snippetAt(lines, line)}`);
  }

  // R8_ACCESSOR_MISMATCH: `<Type>$is<C1>(v)` paired with `<Type>$<C2>$<field>(v)` where C1 !== C2.
  for (const m of code.matchAll(/\bif\s*\(/g)) {
    const openParen = m.index + m[0].length - 1;
    const closeParen = findMatching(code, openParen, "(", ")");
    if (closeParen < 0) continue;
    const cond = code.slice(openParen + 1, closeParen);
    const preds = positivePredicates(cond);
    if (preds.length === 0) continue;
    const consequent = extractIfConsequent(code, closeParen + 1);
    if (!consequent) continue;
    for (const pred of preds) {
      checkMismatchInRegion(file, lines, code, consequent.start, consequent.text, pred, violations);
    }
  }
  // Also check inline `<Type>$is<C1>(v) && ...` and `<Type>$is<C1>(v) ? <consequent> : ...`.
  for (const m of code.matchAll(/([A-Z][A-Za-z0-9]*)\$is([A-Z][A-Za-z0-9]*)\(\s*([A-Za-z_$][\w.$]*)\s*\)/g)) {
    const before = code.slice(Math.max(0, m.index - 10), m.index).trimEnd();
    if (before.endsWith("!")) continue;
    const pred = { type: m[1], ctor: m[2], variable: m[3] };
    let i = m.index + m[0].length;
    while (i < code.length && /\s/.test(code[i])) i++;
    if (code[i] === "&" && code[i + 1] === "&") {
      const start = i + 2;
      let end = start;
      let paren = 0;
      let bracket = 0;
      let brace = 0;
      for (; end < code.length; end++) {
        const ch = code[end];
        if (ch === "(") paren++;
        else if (ch === ")") {
          if (paren === 0) break;
          paren--;
        } else if (ch === "[") bracket++;
        else if (ch === "]") {
          if (bracket === 0) break;
          bracket--;
        } else if (ch === "{") brace++;
        else if (ch === "}") {
          if (brace === 0) break;
          brace--;
        } else if (paren === 0 && bracket === 0 && brace === 0 && (ch === ";" || ch === "," || (ch === "|" && code[end + 1] === "|"))) {
          break;
        }
      }
      checkMismatchInRegion(file, lines, code, start, code.slice(start, end), pred, violations);
    } else if (code[i] === "?" && code[i + 1] !== "." && code[i + 1] !== "?") {
      const start = i + 1;
      let end = start;
      let paren = 0;
      let bracket = 0;
      let brace = 0;
      let ternary = 0;
      for (; end < code.length; end++) {
        const ch = code[end];
        if (ch === "(") paren++;
        else if (ch === ")") {
          if (paren === 0) break;
          paren--;
        } else if (ch === "[") bracket++;
        else if (ch === "]") {
          if (bracket === 0) break;
          bracket--;
        } else if (ch === "{") brace++;
        else if (ch === "}") {
          if (brace === 0) break;
          brace--;
        } else if (paren === 0 && bracket === 0 && brace === 0) {
          if (ch === "?" && code[end + 1] !== "." && code[end + 1] !== "?") ternary++;
          else if (ch === ":") {
            if (ternary === 0) break;
            ternary--;
          } else if (ch === ";") break;
        }
      }
      checkMismatchInRegion(file, lines, code, start, code.slice(start, end), pred, violations);
    }
  }

  return violations;
}

export function official_js_api_violations() {
  const out = [];
  for (const full of walk(path.join(root, "src")).sort()) {
    if (!full.endsWith(".mjs")) continue;
    const file = path.relative(root, full);
    const source = fs.readFileSync(full, "utf8");
    out.push(...scanFile(file, source));
  }
  return out.join("\n");
}

export function detector_self_check() {
  const expectRule = (label, source, rule, file = "self.mjs") => {
    const found = scanFile(file, source);
    if (!found.some((line) => line.includes(`[${rule}]`))) {
      return `self-check failed (${label}): expected ${rule}, got ${JSON.stringify(found)}`;
    }
    return "";
  };
  const expectClean = (label, source, file = "self.mjs") => {
    const found = scanFile(file, source);
    if (found.length > 0) {
      return `self-check failed (${label}): expected clean, got ${JSON.stringify(found)}`;
    }
    return "";
  };

  const checks = [
    expectRule("R1 toList import", `import { toList } from "../gleam.mjs";\n`, "R1_INTERNAL_IMPORT"),
    expectRule("R1 Some import", `import { Some, None } from "../../gleam_stdlib/gleam/option.mjs";\n`, "R1_INTERNAL_IMPORT"),
    expectRule("R1 aliased Error import", `import { Error as GleamError } from "../gleam.mjs";\n`, "R1_INTERNAL_IMPORT"),
    expectRule("R2 $const export", `export const x = Option$None$const;\n`, "R2_CONST_EXPORT"),
    expectRule("R3 toArray", `export const x = items.toArray();\n`, "R3_LIST_RESULT_METHODS"),
    expectRule("R3 isOk", `export const x = res.isOk();\n`, "R3_LIST_RESULT_METHODS"),
    expectRule("R3 toList call", `export const x = c.toList([1, 2]);\n`, "R3_LIST_RESULT_METHODS"),
    expectRule("R4 Gleam new", `export const x = new record.module.Args(1);\n`, "R4_GLEAM_NEW"),
    expectRule("R5 Gleam instanceof", `export const x = v instanceof step.Done;\n`, "R5_GLEAM_INSTANCEOF"),
    expectRule(
      "R5 codec.mjs unguarded CustomType",
      `const x = value instanceof prelude.CustomType;\n`,
      "R5_GLEAM_INSTANCEOF",
      "src/yumemi/server/codec.mjs",
    ),
    expectRule("R6 outcome[0]", `export const x = outcome[0];\n`, "R6_GLEAM_INDEX_ZERO"),
    expectRule("R6 x.at[0]", `export const x = clause.at[0];\n`, "R6_GLEAM_INDEX_ZERO"),
    expectRule("R7 spread allow", `export const x = [...record.module.service.allow];\n`, "R7_LIST_SPREAD_FOROF"),
    expectRule("R7 spread requires", `export const x = [...(record?.module?.requires ?? [])];\n`, "R7_LIST_SPREAD_FOROF"),
    expectRule("R7 for-of routes", `for (const r of route.routes) {}\n`, "R7_LIST_SPREAD_FOROF"),
    expectRule("R7 for-of requires", `for (const req of module?.requires ?? []) {}\n`, "R7_LIST_SPREAD_FOROF"),
    expectRule("R8 if mismatch", `if (Outcome$isFail(o)) { return Outcome$Done$0(o); }\n`, "R8_ACCESSOR_MISMATCH"),
    expectRule("R8 && mismatch", `const x = Subjects$isAnySubject(s) && Subjects$Subjects$0(s);\n`, "R8_ACCESSOR_MISMATCH"),
    expectRule("R8 ternary mismatch", `const x = Requirement$isDeclared(r) ? Requirement$Consented$kind(r) : null;\n`, "R8_ACCESSOR_MISMATCH"),
    expectClean(
      "comments and strings ignored",
      [
        `// import { toList } from "../gleam.mjs"; new record.Args(); Option$None$const; outcome[0]; [...service.allow]`,
        `/* v instanceof Some; res.isOk(); if (Outcome$isFail(o)) Outcome$Done$0(o); */`,
        `export const msg = "new Args() Option$None$const items.toArray() outcome[0]";`,
        `export const tpl = \`new Foo() \${new URL("https://example.test").host}\`;`,
        `export const re = /Option\\$None\\$const|toList\\(/;`,
      ].join("\n"),
    ),
    expectClean(
      "official API and built-ins pass",
      [
        `import { List$Empty, List$NonEmpty, Result$isOk, Result$Ok$0 } from "../gleam.mjs";`,
        `import { Option$None, Option$Some, Option$isSome, Option$Some$0 } from "../../gleam_stdlib/gleam/option.mjs";`,
        `export const e = new Error("ok");`,
        `export const m = new Map();`,
        `export const ok = (o) => { if (Outcome$isFail(o)) return Outcome$Fail$0(o); return Outcome$Done$0(o); };`,
        `export const req = (r) => Requirement$isConsentedFor(r) ? Requirement$ConsentedFor$kind(r) : Requirement$Consented$kind(r);`,
        `for (const r of arrayOf(module?.requires)) {}`,
      ].join("\n"),
    ),
    expectClean(
      "codec.mjs guarded CustomType passes",
      `const f = typeof prelude.CustomType === 'function' && value instanceof prelude.CustomType ? 'a' : 'b';\n`,
      "src/yumemi/server/codec.mjs",
    ),
  ];

  return checks.find(Boolean) ?? "";
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  console.log(detector_self_check() || "self check ok");
  const violations = official_js_api_violations();
  console.log(violations || "0 violations");
}
