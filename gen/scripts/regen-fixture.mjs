// fixture の生成し直し(0.19.0)。`gen/fixtures/<名>` を `build/regen/<名>` に写し、面の gleam.toml の yumemi を作業木の
// path に替え、面に esbuild を繋いで、compile 済みの生成器(`build/dev/javascript/yumemi/yumemi/gen.mjs`)で生成する。
// 写しの生成物のうち commit した fixture と字が違う file・新しい file を fixture へ戻し、その path を 1 行ずつ出す。
// 戻さない物は `test/yumemi_standard_failure_check.mjs`(0.19.0)の比べと同じ:`build`・`node_modules`・`gleam.toml`・
// `src/gen/reads/*.gleam`(0.14.1 より前から生成器の出力と字が違う)。esbuild の symlink は写しの中だけに張り、fixture には
// 張らない(0.17.1 の EEXIST)。
//
// 使い方: node gen/scripts/regen-fixture.mjs <名> [<名> …](先に `gleam build --target javascript`)
//         --check を付けると戻さず、違う file を出すだけ(違いがあれば exit 1)
//         env `YUMEMI_GEN_ROOT` に別の yumemi の木(build 済み)を渡すと、その生成器と yumemi で生成する(旧い版との照らし。
//         写しは `build/regen-<木の dir 名>`)。面のある fixture は、写しの面の `manifest.toml` の yumemi の版が渡した木の版と
//         違うと第 41 条で exit 4(NG)になり比べない。写しは fixture(今の生成物)から作るので、旧い生成器が書かなかった
//         file も「同じ」に見える ── 旧い版と照らすときは lock の版を揃え、書かれた file を確かめる
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const names = args.filter((arg) => arg !== "--check");
if (names.length === 0) {
  console.error("使い方: node gen/scripts/regen-fixture.mjs [--check] <名> [<名> …]");
  process.exit(2);
}

const skip = (relative) => /(^|\/)(build|node_modules)(\/|$)/.test(relative) || relative.endsWith("gleam.toml") || relative.startsWith("src/gen/reads/");
function files(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    const relative = path.relative(base, full);
    if (skip(relative)) return [];
    return entry.isDirectory() ? files(full, base) : [relative];
  });
}

const genRoot = process.env.YUMEMI_GEN_ROOT ? path.resolve(process.env.YUMEMI_GEN_ROOT) : root;
const work = path.join(root, "build", genRoot === root ? "regen" : `regen-${path.basename(genRoot)}`);
fs.mkdirSync(work, { recursive: true });
const runner = path.join(work, "gen-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(genRoot, "build/dev/javascript/yumemi/yumemi/gen.mjs")).href)};\nmain();\n`);
let differs = 0;
for (const name of names) {
  const fixture = path.join(root, "gen/fixtures", name);
  const app = path.join(work, name);
  fs.rmSync(app, { recursive: true, force: true });
  fs.cpSync(fixture, app, { recursive: true });
  for (const entry of fs.readdirSync(app, { withFileTypes: true })) {
    const toml = path.join(app, entry.name, "gleam.toml");
    if (!entry.isDirectory() || !fs.existsSync(toml)) continue;
    const text = fs.readFileSync(toml, "utf8");
    if (!text.includes('path = "../../../.."')) continue;
    const face = path.join(app, entry.name);
    fs.rmSync(path.join(face, "build"), { recursive: true, force: true });
    fs.rmSync(path.join(face, "node_modules"), { recursive: true, force: true });
    fs.mkdirSync(path.join(face, "node_modules/.bin"), { recursive: true });
    fs.symlinkSync(path.join(root, "node_modules/.bin/esbuild"), path.join(face, "node_modules/.bin/esbuild"));
    fs.symlinkSync(path.join(root, "node_modules/esbuild"), path.join(face, "node_modules/esbuild"));
    fs.writeFileSync(toml, text.replace('path = "../../../.."', `path = ${JSON.stringify(genRoot)}`));
  }
  const result = spawnSync(process.execPath, [runner, app, app], { cwd: root, encoding: "utf8", timeout: 300000 });
  const log = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, `gen-${name}.txt`), log);
  if (result.status !== 0) {
    console.log(`NG ${name}: generator exit ${result.status} ── ${log.slice(-400)}`);
    differs += 1;
    continue;
  }
  const before = files(fixture);
  for (const file of files(app).sort()) {
    const next = fs.readFileSync(path.join(app, file));
    const known = before.includes(file);
    if (known && fs.readFileSync(path.join(fixture, file)).equals(next)) continue;
    differs += 1;
    console.log(`${known ? "changed" : "new"} ${name}/${file}`);
    if (checkOnly) continue;
    fs.mkdirSync(path.dirname(path.join(fixture, file)), { recursive: true });
    fs.writeFileSync(path.join(fixture, file), next);
  }
  for (const file of before) if (!fs.existsSync(path.join(app, file))) console.log(`not generated ${name}/${file}`);
}
process.exit(checkOnly && differs > 0 ? 1 : 0);
