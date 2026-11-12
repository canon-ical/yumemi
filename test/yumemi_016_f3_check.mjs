// yumemi-016-f3(0.16.0 の便 F3)── 生成器の依存の cache の key(`dependencyCacheDirectory`)に、yumemi 以外の path 依存の
// `gleam.toml` の字が入る(F1 のゲート 2 の P1-1)。gleam を回さず、key の dir だけを比べる(Hex に問わない)。
// 1 行 1 件の ok / NG。写しは `build/f3-fx`(git の外)。
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "f3-fx");
const ffi = await import(pathToFileURL(path.join(root, "build/dev/javascript/yumemi/yumemi/gen_ffi.mjs")).href);
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${detail}`}`);
const key = (face) => ffi.dependencyCacheDirectory(face, "public");

/** `dir` に gleam.toml を書く(src は要らない:key は toml の字しか読まない)。 */
function write(dir, toml, manifest = null) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "gleam.toml"), toml);
  if (manifest !== null) fs.writeFileSync(path.join(dir, "manifest.toml"), manifest);
}

const kitToml = (description, extra = "") =>
  `name = "kit"\nversion = "0.1.0"\ndescription = "${description}"\ntarget = "javascript"\n\n[dependencies]\ngleam_stdlib = ">= 0.44.0 and < 2.0.0"\n${extra}`;
// 面の字は置き場によらず同じ(yumemi は root の絶対 path、kit は相対)
const faceToml = (dependency = 'kit = { path = "../kit" }') =>
  `name = "public"\nversion = "0.1.0"\ntarget = "javascript"\n\n[dependencies]\nyumemi = { path = "${root}" }\ngleam_stdlib = ">= 0.44.0 and < 2.0.0"\n${dependency}\n`;
const faceManifest = `packages = [\n  { name = "kit", version = "0.1.0", build_tools = ["gleam"], requirements = ["gleam_stdlib"], source = "local", path = "../kit" },\n]\n\n[requirements]\nkit = { path = "../kit" }\n`;

/** `place` に面と kit を置き、面の dir を返す。 */
function place(name, kit, face = faceToml(), manifest = faceManifest) {
  const dir = path.join(work, name);
  write(path.join(dir, "kit"), kit);
  write(path.join(dir, "public"), face, manifest);
  return path.join(dir, "public");
}

fs.rmSync(work, { recursive: true, force: true });

// ── 字の同じ 2 つの面が、gleam.toml の違う 2 つの kit を指す ───────────────────────────
const a = place("a", kitToml("a"));
const b = place("b", kitToml("b"));
check("differ: same face text, different kit gleam.toml → different cache", key(a) !== null && key(b) !== null && key(a) !== key(b), `${key(a)} ${key(b)}`);

// ── 同じ中身なら置き場が違っても同じ cache(F1 の効き目)──────────────────────────────
const c = place("c", kitToml("a"));
check("share: same face and kit text in another place → same cache", key(a) === key(c), `${key(a)} ${key(c)}`);
const nested = place("deep/er/d", kitToml("a"));
check("share: a deeper place with the same texts → same cache", key(nested) === key(a), `${key(nested)} ${key(a)}`);

// ── 同じ置き場で kit の gleam.toml を書き換えると cache が替わる ─────────────────────────
const before = key(c);
fs.writeFileSync(path.join(work, "c/kit/gleam.toml"), kitToml("a", 'gleam_json = ">= 3.1.0 and < 4.0.0"\n'));
const after = key(c);
check("rewrite: editing the kit gleam.toml in place → different cache", before !== after && after !== null, `${before} ${after}`);
fs.writeFileSync(path.join(work, "c/kit/gleam.toml"), kitToml("a"));
check("rewrite: restoring the kit gleam.toml → the first cache again", key(c) === before, `${key(c)} ${before}`);

// ── kit の path 依存(gear)も辿る ────────────────────────────────────────────────
const e = place("e", kitToml("a", 'gear = { path = "../gear" }\n'));
write(path.join(work, "e/gear"), 'name = "gear"\nversion = "0.1.0"\n');
const eBefore = key(e);
fs.writeFileSync(path.join(work, "e/gear/gleam.toml"), 'name = "gear"\nversion = "0.2.0"\n');
check("transitive: editing a path dependency of the kit → different cache", eBefore !== null && key(e) !== null && eBefore !== key(e), `${eBefore} ${key(e)}`);

// ── lock だけが指す local の package も key に入る ───────────────────────────────────
const f = place("f", kitToml("a"), faceToml(""));
const fBefore = key(f);
fs.writeFileSync(path.join(work, "f/kit/gleam.toml"), kitToml("f"));
check("lock: a local package only in manifest.toml → its gleam.toml is in the key", fBefore !== null && fBefore !== key(f), `${fBefore} ${key(f)}`);

// ── `[dependencies.<名>]` の表の path 依存 ────────────────────────────────────────────
const g = place("g", kitToml("a"), faceToml("") + '\n[dependencies.kit]\npath = "../kit"\n', "");
const gBefore = key(g);
fs.writeFileSync(path.join(work, "g/kit/gleam.toml"), kitToml("g"));
check("table: a [dependencies.kit] path dependency → its gleam.toml is in the key", gBefore !== null && gBefore !== key(g), `${gBefore} ${key(g)}`);

// ── 読めない path 依存の gleam.toml は cache を使わない(fail closed)──────────────────
const h = place("h", kitToml("a"));
fs.rmSync(path.join(work, "h/kit"), { recursive: true, force: true });
check("closed: a path dependency without gleam.toml → no cache (null)", key(h) === null, `${key(h)}`);
const i = place("i", kitToml("a"), faceToml(""));
fs.rmSync(path.join(work, "i/kit"), { recursive: true, force: true });
check("closed: a local package in manifest.toml without gleam.toml → no cache (null)", key(i) === null, `${key(i)}`);

// ── yumemi 以外の path 依存が無い面の key は F1 と同じ ────────────────────────────────
const plain = path.join(work, "plain/public");
const plainToml = faceToml("");
const plainManifest = 'packages = [\n  { name = "yumemi", version = "0.1.0", build_tools = ["gleam"], requirements = [], source = "local", path = "' + root + '" },\n]\n';
write(plain, plainToml, plainManifest);
const f1Key = createHash("sha256")
  .update(plainToml)
  .update("\n")
  .update(plainManifest)
  .update("\n")
  .update(fs.readFileSync(path.join(root, "gleam.toml"), "utf8"))
  .digest("hex");
check("plain: a face whose only path dependency is yumemi keeps the F1 key", key(plain) === path.join(process.cwd(), "build/yumemi-gen-front-cache/public", f1Key), `${key(plain)} ${f1Key}`);

console.log(out.join("\n"));
