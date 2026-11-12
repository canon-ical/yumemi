// yumemi-016-f4(0.16.0 の便 F4)── 生成器の依存の cache(F3 のゲート 2 の P1-1・P1-2)。
// P1-1:面の lock が kit に追いついていないとき、gleam が解き直した build の packages を預けない(2 回目も通る)。生成器と同じ順
// (key → 書き直し → 戻す → gleam build → 預ける)を本物の gleam で回す。依存はすべて local で、proxy は死なせる(Hex に問わない)。
// P1-2:辿った kit の `[dev-dependencies]` の path 依存は key に入れない(その dir が無くても null にならない)。
// r2(F4 のゲート 2 の P1-1):解き直しが落ちた build(Hex に届かない代わりに、build の間だけ gear を退ける)と、落ちた build は預けない。
// 1 行 1 件の ok / NG。写しと cache は `build/f4-fx`(git の外)。`F4_GEN_FFI` で比べる gen_ffi.mjs を差し替えられる(直す前の形を見る)。
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "f4-fx");
const ffiPath = process.env.F4_GEN_FFI ?? path.join(root, "build/dev/javascript/yumemi/yumemi/gen_ffi.mjs");
const ffi = await import(pathToFileURL(ffiPath).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);
const dead = "http://127.0.0.1:9";

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
// cache は cwd の build/yumemi-gen-front-cache に出る
process.chdir(work);

function pkg(dir, name, deps, src = null) {
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "gleam.toml"), `name = "${name}"\nversion = "0.1.0"\ntarget = "javascript"\n${deps}`);
  if (src !== null) fs.writeFileSync(path.join(dir, "src", name + ".gleam"), src);
}

const yumemi = path.join(work, "yumemi");
pkg(yumemi, "yumemi", "", "pub fn y() { 0 }\n");
const faceDeps = `\n[dependencies]\nyumemi = { path = "${yumemi}" }\nkit = { path = "../kit" }\n`;
const faceSrc = "import kit\nimport yumemi\npub fn main() { kit.x() + yumemi.y() }\n";
const kitPlain = (d) => ({ deps: `description = "${d}"\n`, src: "pub fn x() { 1 }\n" });
const kitGear = (d) => ({ deps: `description = "${d}"\n\n[dependencies]\ngear = { path = "../gear" }\n`, src: "import gear\npub fn x() { gear.g() }\n" });

/** `places/<name>` に面・kit・gear を置き、面の dir を返す。`manifest` を渡せば面の lock にする。 */
function place(name, kit, manifest = null) {
  const dir = path.join(work, "places", name);
  pkg(path.join(dir, "public"), "public", faceDeps, faceSrc);
  pkg(path.join(dir, "kit"), "kit", kit.deps, kit.src);
  pkg(path.join(dir, "gear"), "gear", "", "pub fn g() { 2 }\n");
  if (manifest !== null) fs.writeFileSync(path.join(dir, "public/manifest.toml"), manifest);
  return path.join(dir, "public");
}

function gleamBuild(cwd) {
  const r = spawnSync("gleam", ["build", "--target", "javascript"], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, HTTPS_PROXY: dead, https_proxy: dead, HTTP_PROXY: dead, http_proxy: dead },
  });
  const all = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  return {
    status: r.status,
    resolving: (all.match(/Resolving versions/g) ?? []).length,
    error: all.split("\n").filter((l) => /error|Unknown/i.test(l)).slice(0, 2).join(" | ").slice(0, 200),
  };
}

let n = 0;
/** 生成器の道を 1 回(`compileCurrentOutDecoders`・`bundleOne` と同じ順)。`away` を渡せば、その dir を build の間だけ退ける。 */
function gen(face, away = null) {
  const temp = path.join(work, "tmp", String(++n), "public");
  fs.mkdirSync(temp, { recursive: true });
  fs.cpSync(path.join(face, "src"), path.join(temp, "src"), { recursive: true });
  const cacheDir = ffi.dependencyCacheDirectory(face, "public");
  ffi.prepareTemporaryPackage(face, temp);
  const warm = cacheDir !== null && fs.existsSync(path.join(cacheDir, "packages"));
  const before = ffi.restoreDependencyCache(temp, cacheDir);
  if (away !== null) fs.renameSync(away, away + ".away");
  const r = gleamBuild(temp);
  if (away !== null) fs.renameSync(away + ".away", away);
  ffi.persistDependencyCache(temp, cacheDir, before, r.status);
  const kept = cacheDir !== null && fs.existsSync(path.join(cacheDir, "packages"));
  return { ...r, warm, kept, show: `exit=${r.status} warm=${warm} kept=${kept} resolving=${r.resolving} ${r.error}` };
}

// 面の lock の種:kit が gear を持たない形を、直に gleam build して作る
const ref = place("ref", kitPlain("a"));
const refBuild = gleamBuild(ref);
const manifestPlain = fs.existsSync(path.join(ref, "manifest.toml")) ? fs.readFileSync(path.join(ref, "manifest.toml"), "utf8") : "";
check("seed: the face lock without gear is built", refBuild.status === 0 && manifestPlain.includes('name = "kit"') && !manifestPlain.includes('name = "gear"'), JSON.stringify(refBuild));

// ── P1-1:面の lock が kit に追いついていない(kit が gear を足したのに lock は gear を持たない)────────────────────
const stale = place("stale", kitGear("b"), manifestPlain);
const staleFirst = gen(stale);
check("stale: the first generation resolves again and passes", staleFirst.status === 0 && staleFirst.resolving > 0, staleFirst.show);
check("stale: the packages built on a resolved lock are not kept in the cache", !staleFirst.kept, staleFirst.show);
const staleSecond = gen(stale);
check("stale: the second generation passes too", staleSecond.status === 0, staleSecond.show);

// ── 面の lock が kit と合っていれば、預けて 2 回目は温まった cache を使う(F1 の効き目)──────────────────────────
const fresh = place("fresh", kitPlain("a"), manifestPlain);
const freshFirst = gen(fresh);
check("fresh: the first generation keeps its packages in the cache", freshFirst.status === 0 && freshFirst.kept, freshFirst.show);
const freshSecond = gen(fresh);
check("fresh: the second generation uses the warm cache without resolving", freshSecond.status === 0 && freshSecond.warm && freshSecond.resolving === 0, freshSecond.show);

// ── r2:解き直しが落ちた回は預けない ──────────────────────────────────────────────────────────────────
// gleam は解き直す前に kit の指紋を書く。解き直しが落ちると指紋だけが残り(packages.toml は無い)、預けると次の生成は解き直さずに
// 古い lock のまま build して `Unknown module` で落ち続ける。Hex に届かない回の代わりに、1 回目の build の間だけ gear を退ける
const broken = place("broken", kitGear("c"), manifestPlain);
const brokenFirst = gen(broken, path.join(work, "places/broken/gear"));
check("broken: the first generation fails while resolving", brokenFirst.status !== 0 && brokenFirst.resolving > 0, brokenFirst.show);
check("broken: the fingerprints of a failed resolution are not kept in the cache", !brokenFirst.kept, brokenFirst.show);
const brokenSecond = gen(broken);
check("broken: the second generation resolves again and passes", brokenSecond.status === 0 && brokenSecond.resolving > 0, brokenSecond.show);
const brokenThird = gen(broken);
check("broken: the third generation passes too", brokenThird.status === 0, brokenThird.show);

// 面の lock が合っていても、build が落ちた回(面の src の誤り)は預けない
const failing = place("failing", kitPlain("d"), manifestPlain);
fs.writeFileSync(path.join(failing, "src/public.gleam"), "import kit\nimport yumemi\npub fn main() { kit.x() + yumemi.nope() }\n");
const failingFirst = gen(failing);
check("failing: a build that fails on the face source is not kept", failingFirst.status !== 0 && !failingFirst.kept, failingFirst.show);
fs.writeFileSync(path.join(failing, "src/public.gleam"), faceSrc);
const failingSecond = gen(failing);
check("failing: once the source is fixed, the build is kept", failingSecond.status === 0 && failingSecond.kept, failingSecond.show);

// ── P1-2:辿った kit の `[dev-dependencies]` は辿らない、面の `[dev-dependencies]` は今のまま辿る ─────────────────
const key = (face) => ffi.dependencyCacheDirectory(face, "public");
function keyPlace(name, kitDeps, faceExtra = "") {
  const dir = path.join(work, "keys", name);
  pkg(path.join(dir, "kit"), "kit", kitDeps);
  pkg(path.join(dir, "public"), "public", faceDeps + faceExtra);
  return path.join(dir, "public");
}
const devInline = keyPlace("dev-inline", '\n[dev-dependencies]\nhelper = { path = "../helper" }\n');
check("dev: a kit dev dependency whose dir is missing → the cache is still used (not null)", key(devInline) !== null, `${key(devInline)}`);
const devTable = keyPlace("dev-table", '\n[dev-dependencies.helper]\npath = "../helper"\n');
check("dev: a kit [dev-dependencies.helper] table whose dir is missing → not null", key(devTable) !== null, `${key(devTable)}`);
const devKitDeps = '\n[dev-dependencies]\nhelper = { path = "../helper" }\n\n[dependencies]\ngear = { path = "../gear" }\n';
const devGear = keyPlace("dev-gear", devKitDeps);
pkg(path.join(work, "keys/dev-gear/gear"), "gear", "");
const devGearBefore = key(devGear);
pkg(path.join(work, "keys/dev-gear/gear"), "gear", 'description = "g2"\n');
check("dev: the kit [dependencies] after its [dev-dependencies] are still followed", devGearBefore !== null && key(devGear) !== null && devGearBefore !== key(devGear), `${devGearBefore} ${key(devGear)}`);
const faceDev = keyPlace("face-dev", "", '\n[dev-dependencies]\nhelper = { path = "../helper" }\n');
check("dev: a face dev dependency whose dir is missing → no cache (null), as before", key(faceDev) === null, `${key(faceDev)}`);

console.log(out.join("\n"));
