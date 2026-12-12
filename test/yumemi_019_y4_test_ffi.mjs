// yumemi-019-y4 ── 生成した JS を esbuild で束ねる(wrangler の build と同じく、同じ名の宣言が 2 つあれば落ちる)。
// esbuild の build は非同期なので子の node で回す。同じ app の中で解ける相対の import は辿り、それ以外(framework・
// gleam の build の出力)は外に置く。
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/// `dir` の下の `entries`(改行で区切った path)を 1 本ずつ束ね、1 行 1 件の `ok <path>` / `NG <path> ── <誤り>` を返す。
export function bundle(dir, entries) {
  const esbuild = pathToFileURL(path.resolve("node_modules/esbuild/lib/main.js")).href;
  const code = `
import fs from "node:fs";
import path from "node:path";
const esbuild = await import(${JSON.stringify(esbuild)});
const dir = ${JSON.stringify(dir)};
const outside = {
  name: "outside",
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind === "entry-point") return undefined;
      if (args.path.startsWith(".")) {
        const target = path.resolve(args.resolveDir, args.path);
        if (fs.existsSync(target)) return { path: target };
      }
      return { path: args.path, external: true };
    });
  },
};
for (const entry of ${JSON.stringify(entries.split("\n"))}) {
  try {
    await esbuild.build({ entryPoints: [path.join(dir, entry)], bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent", plugins: [outside] });
    console.log("ok " + entry);
  } catch (error) {
    console.log("NG " + entry + " ── " + (error.errors ?? []).map((item) => item.text).join(" / "));
  }
}
`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", timeout: 120000 });
  return `${result.stdout}${result.stderr ? `\nSTDERR ${result.stderr}` : ""}`.trim();
}
