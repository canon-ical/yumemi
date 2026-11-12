// yumemi-016-c4b ── app の ★ の JS(`src/**/*.{mjs,js,cjs}` のうち生成の印 `//// GENERATED` を持たない file)を読む。
// 版の印の hash(`emit/lambda`)と、★ が Workers の部品に触れている警告が使う。道は `src/` からの道で、名の順に並べる。
import fs from "node:fs";
import path from "node:path";
import { toList } from "../../../gleam.mjs";

const scripts = /\.(mjs|js|cjs)$/;

export function star_scripts(appDir) {
  const src = path.join(appDir, "src");
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "build") walk(full);
      } else if (entry.isFile() && scripts.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8");
        if (!text.startsWith("//// GENERATED")) found.push([path.relative(src, full).split(path.sep).join("/"), text]);
      }
    }
  };
  walk(src);
  found.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return toList(found);
}
