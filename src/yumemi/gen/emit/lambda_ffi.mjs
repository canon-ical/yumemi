// yumemi-016-c4b ── app の ★ の file を読む。版の印の hash(`emit/lambda`)と、★ が Workers の部品に触れている警告が使う。
// 読むのは `src/` の下の生成の印 `//// GENERATED` を持たない file(拡張子によらない。`.gleam` は reader の unit が持つので外す。
// `node_modules`・`build` は外す)と、app の `manifest.toml`(依存の版)。道は app の dir からの道(`src/hooks.mjs`・`manifest.toml`)
// で、名の順に並べる。JS(`.mjs`・`.js`・`.cjs`)と `manifest.toml` は字のまま、ほかは `sha256:<hex>`(byte の hash)を返す。
import crypto from "node:crypto";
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
      } else if (entry.isFile() && !entry.name.endsWith(".gleam")) {
        const bytes = fs.readFileSync(full);
        if (bytes.subarray(0, 14).toString("utf8") === "//// GENERATED") continue;
        const text = scripts.test(entry.name) ? bytes.toString("utf8") : `sha256:${crypto.createHash("sha256").update(bytes).digest("hex")}`;
        found.push([path.relative(appDir, full).split(path.sep).join("/"), text]);
      }
    }
  };
  walk(src);
  try {
    found.push(["manifest.toml", fs.readFileSync(path.join(appDir, "manifest.toml"), "utf8")]);
  } catch {}
  found.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return toList(found);
}

// 警告の頭に出す app の名:道を解いてから最後の名(`cd api && gleam run -m yumemi/gen -- . ..` の `.` は `api`)
export function app_label(dir) {
  return path.basename(path.resolve(dir)) || "app";
}
