// F1 の計測:gleam.tsv(shim)と proxy.tsv(proxy)を id で突き合わせ、Hex に問った gleam の起動を数える。
// 使い方:node tally.mjs <log の dir> [--all]。format・test の起動は既定で省く。
import fs from "node:fs";
import path from "node:path";

const [dir, flag] = process.argv.slice(2);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const short = (text) => text.replaceAll(root, "R").replace(/\/tmp\/yumemi-gen-front-\w+/g, "<gen-temp>");
const asked = new Map();
for (const line of fs.readFileSync(path.join(dir, "proxy.tsv"), "utf8").split("\n").filter(Boolean)) {
  const [, id, , target] = line.split("\t");
  asked.set(id, [...(asked.get(id) ?? []), target]);
}
const rows = [];
for (const line of fs.readFileSync(path.join(dir, "gleam.tsv"), "utf8").split("\n").filter(Boolean)) {
  const [id, cwd, args, fp, preset, parent] = line.split("\t");
  const verb = args.split(" ").slice(0, 2).join(" ");
  if (flag !== "--all" && /^(format|test|export|--version)/.test(verb)) continue;
  const caller = short(parent).match(/(test\/\S+\.mjs|build\/[^/ ]+\/[^ ]+\.mjs|gleam run[^|]*|yumemi\/\S+)/)?.[0] ?? short(parent).slice(0, 60);
  rows.push({ id, cwd: short(cwd), verb, fp, preset: preset.replace("preset=", "") !== "", caller, hex: asked.has(id) ? asked.get(id).length : 0 });
}
const total = rows.filter((row) => row.hex > 0).length;
console.log(`gleam の起動 ${rows.length}(format・test を除く)、うち proxy に問いが来た起動 ${total}、CONNECT の数 ${[...asked.values()].flat().length}`);
console.log("| 問い | cwd(写しの dir) | 呼び | 指紋 | 呼び手 |");
console.log("|---|---|---|---|---|");
for (const row of rows) {
  console.log(`| ${row.hex > 0 ? (row.preset ? "問い(呼び手の死んだ proxy)" : "**問い**") : "─"} | \`${row.cwd}\` | ${row.verb} | ${row.fp} | \`${row.caller}\` |`);
}
