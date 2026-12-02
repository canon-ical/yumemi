// 0.16.1 ── Service と Entity を中身で見分け、ドメインを先に置く並び(`article.gleam` + `article/publish.gleam`)を受ける。
// `yumemi_0161_layout_test_ffi.mjs` が `node test/yumemi_0161_layout_check.mjs` で走らせ、1 行 1 件の ok / NG を出す。
//
// 1. same:`gen/fixtures/article`(旧い並び)と `gen/fixtures/article_domain`(同じ app を新しい並びへ移したもの)を `gen.generate`
//    に掛け、file の道の集合が同じ。各 file で article_domain 側の字を「本当の道 → 鍵」に戻し、`sha256:` の 16 進を伏せると byte で同じ
// 2. paths:article_domain の生成物の `.gleam` に `import entity/`・`import service/`、`.mjs` に `'../entity/`・`'../service/` が無い
// 3. reads:Service が他の Service を import する形(`import article/read`)の `readAliases` が旧い並びの `import service/article_read`
//    と同じ(runtime の `reads_reached` が字でなく import を引く)
// 4. typed:`gen/fixtures/typed_read` を新しい並び(`note.gleam` + `note/list.gleam`、server.gleam の `imports: ["note"]`)へ写し、
//    生成(exit 0)・`gleam build`・`gen/registry.mjs` と `gen/names.mjs` の node の import が通る。旧い字 `imports: ["entity/note"]` の
//    ままでも生成物は同じ(hash の他)
//    article の fixture は 0.16.0 でも api の package として compile しない(`yumemi/idp` が無い、`Http` に `pages` が無い、★ の
//    Service の本文)ので、build と JS の import は compile の通る typed_read の写しで見る
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";
import { primeFingerprint } from "./yumemi_hex_quiet.mjs";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers")
      return { url: "data:text/javascript,export class DurableObject {} export class WorkerEntrypoint {}", shortCircuit: true };
    return next(specifier, context);
  },
});

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const work = path.join(root, "build", "0161-layout");
const gleamBuild = path.join(root, "build/dev/javascript/yumemi/yumemi");
const out = [];
const check = (name, ok, detail = "") => out.push(`${ok ? "ok" : "NG"} ${name}${ok || detail === "" ? "" : ` ── ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
const gen = await import(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href);

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const copy = (fixture, dir) => {
  fs.cpSync(path.join(root, "gen/fixtures", fixture), dir, { recursive: true, filter: (s) => !/[\\/](build|node_modules)$/.test(s) });
  return dir;
};
const generate = (dir) => {
  const made = gen.generate(dir);
  if (!made.isOk()) return { ok: false, files: new Map(), notes: [], error: JSON.stringify(made[0]) };
  return { ok: true, files: new Map(made[0][0].toArray().map((file) => [file.path, file.text])), notes: made[0][1].toArray().map((note) => note.text) };
};

// 鍵 -> 本当の道(article_domain の移し)
const articleMoved = [
  ...["article", "category", "staff", "tag"].map((name) => [`entity/${name}`, name]),
  ...["create", "publish", "list", "read", "retract", "title", "blob_save"].map((verb) => [`service/article_${verb}`, `article/${verb}`]),
  ["service/widget_list", "widget/list"],
];
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// design §4 の relocate の表の逆
function back(file, text, moved) {
  for (const [key, real] of moved) {
    text = text.replaceAll(`src/${real}.gleam`, `src/${key}.gleam`);
    if (file.endsWith(".gleam")) {
      // 最後の節が名と違う Service の import には relocate が ` as <名>` を足す。その分だけ外す
      const name = key.split("/").pop();
      const added = name === real.split("/").pop() ? "" : `(?: as ${escape(name)})?`;
      text = text.replace(new RegExp(`^import ${escape(real)}(?=[.\\s]|$)([^\\n]*?)${added}$`, "gm"), `import ${key}$1`);
    }
    if (file.endsWith(".mjs")) text = text.replace(new RegExp(`(['"](?:\\.\\./)+)${escape(real)}\\.mjs(['"])`, "g"), `$1${key}.mjs$2`);
  }
  return text;
}
const mask = (text) => text.replace(/sha256:[0-9a-f]+/g, "sha256:#");
const stale = (files) =>
  [...files].filter(([file, text]) =>
    (file.endsWith(".gleam") && /^import (entity|service)\//m.test(text)) || (file.endsWith(".mjs") && /['"](\.\.\/)+(entity|service)\//.test(text)))
    .map(([file]) => file);

// ── 1. same ─────────────────────────────────────────────────────────────────────
// 2 つを同じ名の dir(`article`)に置く ── 面の生成物の頭は app の dir の名を書く
const oldApp = copy("article", path.join(work, "old/article"));
const newApp = copy("article_domain", path.join(work, "new/article"));
const before = generate(oldApp);
const after = generate(newApp);
check("same: both layouts generate", before.ok && after.ok, `${before.error ?? ""} ${after.error ?? ""}`);
check("same: the notes are the same lines", JSON.stringify(before.notes.map(mask)) === JSON.stringify(after.notes.map(mask)), { before: before.notes, after: after.notes });
const beforePaths = [...before.files.keys()].sort();
const afterPaths = [...after.files.keys()].sort();
check("same: the set of file paths is the same", beforePaths.length > 0 && JSON.stringify(beforePaths) === JSON.stringify(afterPaths), { only_old: beforePaths.filter((p) => !after.files.has(p)), only_new: afterPaths.filter((p) => !before.files.has(p)) });
const differ = beforePaths.filter((file) => after.files.has(file) && mask(before.files.get(file)) !== mask(back(file, after.files.get(file), articleMoved)));
check("same: every file is byte-identical after mapping the real paths back to the keys and masking sha256", differ.length === 0, differ);
const moved = beforePaths.filter((file) => after.files.has(file) && mask(before.files.get(file)) !== mask(after.files.get(file)));
check("same: the new layout does change the import paths (the comparison is not empty)", moved.includes("src/gen/registry.mjs") && moved.includes("src/gen/query.gleam"), moved);

// ── 2. paths ────────────────────────────────────────────────────────────────────
check("paths: no import entity/ or service/ in .gleam, no '../entity/' or '../service/' in .mjs", stale(after.files).length === 0, stale(after.files));
const registry = after.files.get("src/gen/registry.mjs") ?? "";
check("paths: the registry imports the Service at its real path ('../article/publish.mjs', '../widget/list.mjs')", registry.includes("'../article/publish.mjs'") && registry.includes("'../widget/list.mjs'"), registry.slice(0, 800));
const query = after.files.get("src/gen/query.gleam") ?? "";
check("paths: gen/query.gleam imports the Entity at src root (import article, import tag)", /^import article$/m.test(query) && /^import tag$/m.test(query), query.slice(0, 600));
const verb = after.files.get("src/gen/verb.gleam") ?? "";
check("paths: an aliased import keeps its alias (import category as entity_category)", /^import category as entity_category$/m.test(verb), verb.slice(0, 400));
const header = after.files.get("public/src/gen/out/article_publish.gleam")?.split("\n")[0] ?? "";
check("paths: the face's header names the Service by its real source (src/article/publish.gleam)", header.includes("from src/article/publish.gleam "), header);

// ── 3. reads ────────────────────────────────────────────────────────────────────
const aliases = (files) => /const readAliases=\{\n([\s\S]*?)\};/.exec(files.get("src/gen/runtime.mjs") ?? "")?.[1] ?? null;
{
  const oldReads = copy("article", path.join(work, "reads-old/article"));
  const newReads = copy("article_domain", path.join(work, "reads-new/article"));
  const add = (file, line) => {
    const text = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, text.replace("import gleam/option.{type Option}\n", `import gleam/option.{type Option}\n${line}\n`));
  };
  add(path.join(oldReads, "src/service/article_blob_save.gleam"), "import service/article_read");
  add(path.join(newReads, "src/article/blob_save.gleam"), "import article/read");
  const a = generate(oldReads);
  const b = generate(newReads);
  check("reads: a Service importing another Service gets that Service's reads in readAliases (both layouts the same)",
    a.ok && b.ok && aliases(a.files) === aliases(b.files) && (aliases(b.files) ?? "").includes(" article_blob_save:['article_read'],\n"), { old: aliases(a.files), new: aliases(b.files) });
  check("reads: without that import, readAliases has no article_blob_save row", !(aliases(before.files) ?? "x").includes("article_blob_save"), aliases(before.files));
}

// ── 4. typed ────────────────────────────────────────────────────────────────────
function run(command, args, cwd, log) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 300000 });
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(work, log), text);
  return { status: result.status, text };
}
const typedMoved = [["entity/note", "note"], ["service/note_list", "note/list"]];
/** typed_read を新しい並びへ移した写し。`server` は server.gleam の imports に書く字 */
function typedDomain(dir, server) {
  copy("typed_read", dir);
  fs.mkdirSync(path.join(dir, "src/note"), { recursive: true });
  fs.renameSync(path.join(dir, "src/entity/note.gleam"), path.join(dir, "src/note.gleam"));
  fs.renameSync(path.join(dir, "src/service/note_list.gleam"), path.join(dir, "src/note/list.gleam"));
  fs.rmSync(path.join(dir, "src/entity"), { recursive: true });
  fs.rmSync(path.join(dir, "src/service"), { recursive: true });
  const list = path.join(dir, "src/note/list.gleam");
  fs.writeFileSync(list, fs.readFileSync(list, "utf8").replace(/^import entity\/note$/m, "import note"));
  const serverFile = path.join(dir, "src/server.gleam");
  fs.writeFileSync(serverFile, fs.readFileSync(serverFile, "utf8").replaceAll('imports: ["entity/note"]', `imports: [${JSON.stringify(server)}]`));
  return dir;
}
{
  const typedOld = generate(copy("typed_read", path.join(work, "typed-old/typed_read")));
  const typedNew = generate(typedDomain(path.join(work, "typed-new/typed_read"), "note"));
  const typedKeep = generate(typedDomain(path.join(work, "typed-keep/typed_read"), "entity/note"));
  const same = (a, b) => a.ok && b.ok && JSON.stringify([...a.files.keys()].sort()) === JSON.stringify([...b.files.keys()].sort())
    && [...a.files.keys()].every((file) => mask(a.files.get(file)) === mask(back(file, b.files.get(file), typedMoved)));
  check("typed: the new layout of typed_read generates the same files as the old (but the import paths and sha256)", same(typedOld, typedNew), `${typedOld.error ?? ""} ${typedNew.error ?? ""}`);
  check("typed: server.gleam's old string imports: [\"entity/note\"] still generates the same files after moving the Entity", same(typedOld, typedKeep) && [...typedNew.files.keys()].every((file) => mask(typedNew.files.get(file)) === mask(typedKeep.files.get(file))), typedKeep.error ?? typedKeep.notes);
  check("typed: the read mouths import the Entity at its real path (import note.{type Note})", /^import note\.\{type Note\}$/m.test(typedKeep.files.get("src/gen/reads/note_list.gleam") ?? ""), (typedKeep.files.get("src/gen/reads/note_list.gleam") ?? "").slice(0, 500));
}
const face = path.join(root, "gen/fixtures/article/public");
const absolute = (text) => text.replaceAll('path = "../../../.."', `path = ${JSON.stringify(root)}`);
const app = typedDomain(path.join(work, "typed-build/typed_read"), "note");
fs.writeFileSync(path.join(app, "gleam.toml"), absolute(fs.readFileSync(path.join(face, "gleam.toml"), "utf8")).replace('name = "public"', 'name = "typed_read"'));
fs.writeFileSync(path.join(app, "manifest.toml"), absolute(fs.readFileSync(path.join(face, "manifest.toml"), "utf8")));
const runner = path.join(work, "gen-run.mjs");
fs.writeFileSync(runner, `import { main } from ${JSON.stringify(pathToFileURL(path.join(gleamBuild, "gen.mjs")).href)};\nmain();\n`);
const generated = run(process.execPath, [runner, app, app], root, "typed-gen.txt");
check("typed: the new layout generates in place (exit 0)", generated.status === 0, generated.text.slice(-600));
const written = new Map();
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) walk(full);
  else written.set(path.relative(app, full), fs.readFileSync(full, "utf8"));
});
walk(path.join(app, "src/gen"));
check("typed: no import entity/ or service/, no '../entity/' or '../service/' in what was written", written.size > 0 && stale(written).length === 0, stale(written));
primeFingerprint(app);
const built = run("gleam", ["build", "--target", "javascript"], app, "typed-build.txt");
check("typed: gleam build of the new layout passes", built.status === 0, built.text.slice(-900));
const javascript = path.join(app, "build/dev/javascript/typed_read");
for (const file of ["gen/registry.mjs", "gen/names.mjs"]) {
  let error = "";
  try {
    await import(pathToFileURL(path.join(javascript, file)).href);
  } catch (caught) {
    error = String(caught?.stack ?? caught).slice(0, 600);
  }
  check(`typed: node imports the built ${file}`, error === "" && fs.existsSync(path.join(javascript, "note/list.mjs")), error);
}

console.log(out.join("\n"));
