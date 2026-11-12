// yumemi-016-b7 ── 入口の前段の ★ の module(`src/<module>.mjs`)が export する名を字で読む(第 75 条)。拾う形は
// `export (async) function(*) 名`・`export const|let|var|class 名`・`export { a, b as 名 }`(`from` 付きも)。
// `export * from './x.mjs'` は道の相対の file を辿る(2 度は読まない)。相対でない `export * from '<package>'` は辿れないので
// `open` を立てる(名が見つからなくても止めない)。注釈(`/* */`・行の `//`)は外してから読む。字の中の `export` は拾いうる
// (字の検査の網で、構文は解かない)。
import fs from "node:fs";
import path from "node:path";
import { toList } from "../../../gleam.mjs";

const strip = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|[^:'"`\\])\/\/.*$/, "$1"))
    .join("\n");

const named = (spec) => {
  const parts = spec.trim().split(/\s+as\s+/);
  return parts[parts.length - 1].trim();
};

/// (file が在るか, 名の一覧, 辿れない `export *` が在るか)
export function module_exports(appDir, module) {
  const first = path.join(appDir, "src", `${module}.mjs`);
  if (!fs.existsSync(first) || !fs.statSync(first).isFile()) return [false, toList([]), false];
  const names = new Set();
  const seen = new Set();
  let open = false;
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    let text;
    try {
      text = strip(fs.readFileSync(file, "utf8"));
    } catch {
      open = true;
      return;
    }
    for (const m of text.matchAll(/\bexport\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    for (const m of text.matchAll(/\bexport\s+(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    for (const m of text.matchAll(/\bexport\s*\{([^}]*)\}/g))
      for (const spec of m[1].split(",")) if (spec.trim() !== "") names.add(named(spec));
    for (const m of text.matchAll(/\bexport\s*\*\s*from\s*(['"])([^'"]+)\1/g)) {
      const target = m[2];
      if (target.startsWith("./") || target.startsWith("../")) {
        const next = path.resolve(path.dirname(file), target);
        if (fs.existsSync(next)) visit(next);
        else open = true;
      } else open = true;
    }
  };
  visit(first);
  return [true, toList([...names].sort()), open];
}
