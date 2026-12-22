// K1a:sample の 5 面(読むだけ、生成物を書かない)に kit の条文(第 46・47・48 条と第 52 条の静的な側、第 2・5・6 条)を当て、止めを数える。
// 使い方:gleam build の後に `node gen/scripts/k1a-sample.mjs [<sample の dir>]`。
import { toList } from "../../build/dev/javascript/yumemi/gleam.mjs";
import * as source from "../../build/dev/javascript/yumemi/yumemi/gen/source.mjs";
import * as face from "../../build/dev/javascript/yumemi/yumemi/gen/face.mjs";
import * as kit from "../../build/dev/javascript/yumemi/yumemi/gen/kit.mjs";
import * as lock from "../../build/dev/javascript/yumemi/yumemi/gen/kit/lock.mjs";
import * as front from "../../build/dev/javascript/yumemi/yumemi/gen/emit/front.mjs";
const base = process.argv[2] ?? process.env.SAMPLE_APP_DIR;
if (!base) {
  console.error("usage: node gen/scripts/k1a-sample.mjs <sample app dir>  (or set SAMPLE_APP_DIR)");
  process.exit(2);
}
let total = 0;
for (const name of ["admin", "console", "muse_editor", "muse_link", "www"]) {
  const dir = `${base}/${name}`;
  const loaded = source.load(dir);
  if (!loaded.isOk()) { console.log(name, "load failed", JSON.stringify(loaded)); continue; }
  const pkg = new face.Package(name, dir, new face.UndeclaredPages(), loaded[0]);
  const read = lock.read(dir);
  const pkgs = read.packages.toArray();
  const side = lock.yumemi_side(read).toArray();
  const unreadable = pkgs.filter((p) => p.unreadable !== "").map((p) => `${p.name}(${p.unreadable})`);
  const notes = kit.face_notes(pkg).toArray().map((n) => n.text);
  const k = (c) => notes.filter((t) => t.includes(c));
  // 第 2・5・6 条は kit の形で当てるので、面の段(surface_notes)と同じに面の src/gen/(生成器の出力先)の .mjs を外して数える
  const art56 = front.kit_package_notes(pkg).toArray().map((n) => n.text).filter((t) => !t.startsWith(`${name}/src/gen/`));
  console.log(`== ${name}: lock ${pkgs.length} packages [${pkgs.map((p) => p.name + ":" + p.source).join(" ")}]`);
  console.log(`   yumemi side: ${side.join(" ")}`);
  console.log(`   unreadable: ${unreadable.length} ${unreadable.join(" ")}`);
  console.log(`   第 46 条 ${k("第 46 条").length} / 第 47 条 ${k("第 47 条").length} / 第 48 条 ${k("第 48 条").length} / 第 52 条(静的) ${k("第 52 条").length} / 第 2・5・6 条 ${art56.length}`);
  for (const t of [...notes, ...art56]) console.log("   - " + t.slice(0, 260));
  total += notes.length + art56.length;
}
console.log(`total new stops: ${total}`);
