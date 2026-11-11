import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { toList } from "../gleam.mjs";

/** 起動の cwd から見た絶対 path(`gleam run` の cwd は起こした package の dir)。 */
export function absolute(dir) {
  return path.resolve(dir);
}

export function halt(code) {
  if (globalThis.process && typeof globalThis.process.exit === "function") {
    globalThis.process.exit(code);
  }
  return undefined;
}

export function format_gleam(outDir, files) {
  const paths = files?.toArray ? files.toArray() : files;
  const absolutePaths = paths.map((file) => path.resolve(outDir, file));
  if (absolutePaths.length === 0) return "";

  let formatted;
  try {
    formatted = spawnSync("gleam", ["format", ...absolutePaths], {
      cwd: path.resolve(outDir),
      encoding: "utf8",
    });
  } catch (error) {
    return `spawn error: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (formatted.status === 0) return "";
  const detail = (formatted.error?.message || formatted.stderr || formatted.stdout || "")
    .trim()
    .split("\n")
    .slice(-6)
    .join(" ");
  return `status=${formatted.status}: ${detail || "no formatter output"}`;
}

function copyDirectoryContents(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const name of fs.readdirSync(source)) {
    if (name === "build" || name === "node_modules" || name === ".git") continue;
    fs.cpSync(path.join(source, name), path.join(destination, name), {
      recursive: true,
      force: true,
    });
  }
}

function packageName(toml) {
  return toml.match(/^name\s*=\s*"([^"]+)"/m)?.[1] ?? "public";
}

function repositoryRoot(faceDir, toml) {
  const dependency = toml.match(
    /^\s*yumemi\s*=\s*\{\s*path\s*=\s*"([^"]+)"\s*\}\s*$/m,
  );
  return dependency ? path.resolve(faceDir, dependency[1]) : null;
}

function dependencyCacheDirectory(sourceFace, face) {
  const toml = fs.readFileSync(path.join(sourceFace, "gleam.toml"), "utf8");
  const root = repositoryRoot(sourceFace, toml);
  if (root === null) return null;
  const sourceManifest = path.join(sourceFace, "manifest.toml");
  const manifest = fs.existsSync(sourceManifest)
    ? fs.readFileSync(sourceManifest, "utf8")
    : "";
  const rootToml = fs.readFileSync(path.join(root, "gleam.toml"), "utf8");
  const key = createHash("sha256")
    .update(path.resolve(sourceFace))
    .update("\n")
    .update(toml)
    .update("\n")
    .update(manifest)
    .update("\n")
    .update(rootToml)
    .digest("hex");
  const safeFace = face.replace(/[^A-Za-z0-9_.-]/g, "_");
  return path.join(process.cwd(), "build/yumemi-gen-front-cache", safeFace, key);
}

function restoreDependencyCache(tempFace, cacheDir) {
  if (cacheDir === null) return;
  const cachedPackages = path.join(cacheDir, "packages");
  if (!fs.existsSync(cachedPackages)) return;
  fs.cpSync(
    cachedPackages,
    path.join(tempFace, "build/packages"),
    { recursive: true, force: true },
  );
}

function persistDependencyCache(tempFace, cacheDir) {
  if (cacheDir === null) return;
  const builtPackages = path.join(tempFace, "build/packages");
  if (!fs.existsSync(builtPackages)) return;
  const cachedPackages = path.join(cacheDir, "packages");
  fs.mkdirSync(cacheDir, { recursive: true });
  // git 依存の `.git` は読み取り専用(0444)の file を持つ。写すと 2 回目の上書き(out decoder の build の後と runtime の build の後)が
  // EACCES で落ちるので、`.git` は cache に写さない。cache は毎回作り直す(前の巡の file を上書きしない)。
  fs.rmSync(cachedPackages, { recursive: true, force: true });
  fs.cpSync(builtPackages, cachedPackages, {
    recursive: true,
    force: true,
    filter: (source) => path.basename(source) !== ".git",
  });
}

function manifestForPathDependency(manifest, root) {
  const newline = manifest.includes("\r\n") ? "\r\n" : "\n";
  const lines = manifest.split(/\r?\n/);
  const kept = [];
  let inPackages = false;
  const packageVersion =
    fs.readFileSync(path.join(root, "gleam.toml"), "utf8")
      .match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  if (!packageVersion) {
    throw new Error("yumemi path dependency has no package version");
  }
  const localPath = root.replaceAll("\\", "\\\\");
  const packageNameField = /\bname\s*=\s*"yumemi"/;
  for (const line of lines) {
    if (/^\s*packages\s*=\s*\[/.test(line)) {
      inPackages = !/]\s*$/.test(line);
      kept.push(line);
      continue;
    }
    if (inPackages && /^\s*\]\s*,?\s*$/.test(line)) {
      inPackages = false;
      kept.push(line);
      continue;
    }
    if (
      inPackages
      && /^\s*\{/.test(line)
      && packageNameField.test(line)
    ) {
      let localPackage = line
        .replace(/version\s*=\s*"[^"]+"/, 'version = "' + packageVersion + '"')
        .replace(/,\s*otp_app\s*=\s*"[^"]+"/, "")
        .replace(/source\s*=\s*"[^"]+"/, 'source = "local"')
        .replace(/,\s*outer_checksum\s*=\s*"[^"]+"/, "");
      if (/path\s*=\s*"[^"]+"/.test(localPackage)) {
        localPackage = localPackage.replace(
          /path\s*=\s*"[^"]+"/,
          'path = "' + localPath + '"',
        );
      } else {
        localPackage = localPackage.replace(
          /\s*}\s*,?\s*$/,
          ', path = "' + localPath + '" },',
        );
      }
      kept.push(localPackage);
      continue;
    }
    if (!inPackages && /^\s*yumemi\s*=\s*\{/.test(line)) {
      const indentation = line.match(/^\s*/)?.[0] ?? "";
      kept.push(indentation + 'yumemi = { path = "' + localPath + '" }');
      continue;
    }
    kept.push(line);
  }
  return kept.join(newline);
}

/** TOML の basic string に入れる path(`\\` を重ねる)。 */
function tomlPath(value) {
  return value.replaceAll("\\", "\\\\");
}

/** 行の中の `path = "<相対>"` を `base` 基準の絶対にする。絶対なら触らない。 */
function absolutePathInLine(line, base) {
  return line.replace(/(\bpath\s*=\s*")([^"]+)(")/, (whole, head, value, tail) =>
    path.isAbsolute(value) ? whole : head + tomlPath(path.resolve(base, value)) + tail,
  );
}

/** 面の `gleam.toml` の `[dependencies]`・`[dev-dependencies]` の path 依存を `base`(元の面)基準の絶対にする。 */
function gleamTomlWithAbsolutePaths(toml, base) {
  const newline = toml.includes("\r\n") ? "\r\n" : "\n";
  let inDependencies = false;
  return toml
    .split(/\r?\n/)
    .map((line) => {
      const header = line.match(/^\s*\[+\s*([^\]]+?)\s*\]+\s*(#.*)?$/);
      if (header) {
        inDependencies = /^(dev-)?dependencies(\.|$)/.test(header[1]);
        return line;
      }
      return inDependencies ? absolutePathInLine(line, base) : line;
    })
    .join(newline);
}

/** `manifest.toml` の local の package の `path` と `[requirements]` の path 依存を `base`(元の面)基準の絶対にする。 */
function manifestWithAbsolutePaths(manifest, base) {
  const newline = manifest.includes("\r\n") ? "\r\n" : "\n";
  let inPackages = false;
  let inRequirements = false;
  return manifest
    .split(/\r?\n/)
    .map((line) => {
      if (/^\s*packages\s*=\s*\[/.test(line)) {
        inPackages = !/]\s*$/.test(line);
        return /^\s*packages\s*=\s*\[\s*\{/.test(line) && /source\s*=\s*"local"/.test(line)
          ? absolutePathInLine(line, base)
          : line;
      }
      if (inPackages && /^\s*\]\s*,?\s*$/.test(line)) {
        inPackages = false;
        return line;
      }
      const header = line.match(/^\s*\[+\s*([^\]]+?)\s*\]+\s*(#.*)?$/);
      if (header) {
        inRequirements = header[1] === "requirements";
        return line;
      }
      if (inPackages && /^\s*\{/.test(line) && /source\s*=\s*"local"/.test(line)) {
        return absolutePathInLine(line, base);
      }
      return inRequirements ? absolutePathInLine(line, base) : line;
    })
    .join(newline);
}

export function prepareTemporaryPackage(sourceFace, tempFace) {
  const tomlPath = path.join(tempFace, "gleam.toml");
  const toml = fs.readFileSync(path.join(sourceFace, "gleam.toml"), "utf8");
  const root = repositoryRoot(sourceFace, toml);
  // temp build は面を別の dir に写すので、相対の path 依存(yumemi 以外の kit・gear の local)は元の面基準の絶対にする。元の面の file は書き換えない。
  const rewritten = gleamTomlWithAbsolutePaths(
    root === null
      ? toml
      : toml.replace(
          /yumemi\s*=\s*\{\s*path\s*=\s*"[^"]+"\s*\}/,
          `yumemi = { path = "${root.replaceAll('\\', '\\\\')}" }`,
        ),
    sourceFace,
  );
  fs.writeFileSync(tomlPath, rewritten);
  const sourceManifest = path.join(sourceFace, "manifest.toml");
  const tempManifest = path.join(tempFace, "manifest.toml");
  if (!fs.existsSync(sourceManifest)) {
    fs.rmSync(tempManifest, { force: true });
  } else {
    const manifest = fs.readFileSync(sourceManifest, "utf8");
    fs.writeFileSync(
      tempManifest,
      manifestWithAbsolutePaths(
        root === null ? manifest : manifestForPathDependency(manifest, root),
        sourceFace,
      ),
    );
  }
  return rewritten;
}

function diagnosticOutput(processResult, tempRoot) {
  const parts = [];
  if (processResult.error) {
    parts.push(processResult.error.message || String(processResult.error));
  }
  if (processResult.stdout) parts.push(processResult.stdout);
  if (processResult.stderr) parts.push(processResult.stderr);
  return parts
    .join("\n")
    .replaceAll(tempRoot, "<bundle-temp>")
    .trimEnd();
}

function diagnosticDetail(processResult, tempRoot, outputFace, face, stage) {
  const output = diagnosticOutput(processResult, tempRoot);
  const detail = output
    .split("\n")
    .slice(-12)
    .join(" ")
    .replace(/\s+/g, " ");
  const fileName = face + "-" + stage + ".txt";
  const relativePath = "_diagnostics/" + fileName;
  fs.mkdirSync(path.join(outputFace, "_diagnostics"), { recursive: true });
  fs.writeFileSync(
    path.join(outputFace, relativePath),
    (output || "No diagnostic output was produced.") + "\n",
  );
  return detail + "; 全文=" + relativePath;
}

function retainPackageContext(outputFace, face, stage, tempFace) {
  const diagnosticDir = path.join(outputFace, "_diagnostics");
  fs.mkdirSync(diagnosticDir, { recursive: true });
  for (const name of ["gleam.toml", "manifest.toml"]) {
    const source = path.join(tempFace, name);
    if (!fs.existsSync(source)) continue;
    fs.copyFileSync(
      source,
      path.join(diagnosticDir, face + "-" + stage + "-" + name),
    );
  }
}

function compileCurrentOutDecoders(sourceFace, outputFace, tempRoot, face) {
  const outDir = path.join(outputFace, "src/gen/out");
  if (!fs.existsSync(outDir)) return { error: null, modules: 0 };

  const tempFace = path.join(tempRoot, `${face}-out-check`);
  fs.mkdirSync(tempFace, { recursive: true });
  fs.copyFileSync(
    path.join(sourceFace, "gleam.toml"),
    path.join(tempFace, "gleam.toml"),
  );
  const tempOutDir = path.join(tempFace, "src/gen/out");
  copyDirectoryContents(outDir, tempOutDir);
  const modules = fs.readdirSync(tempOutDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".gleam"))
    .map((entry) => entry.name.slice(0, -".gleam".length))
    .filter((name) => {
      const source = fs.readFileSync(path.join(tempOutDir, `${name}.gleam`), "utf8");
      return source.includes("pub fn decoder() -> decode.Decoder(Out)");
    })
    .sort();
  const imports = modules
    .map((name, index) => `import gen/out/${name} as client_out_${index}`)
    .join("\n");
  const calls = modules
    .map((_, index) => `  let _ = client_out_${index}.decoder()`)
    .join("\n");
  const probe = `${imports}\n\npub fn check() -> Nil {\n${calls}\n  Nil\n}\n`;
  fs.writeFileSync(path.join(tempFace, "src/client_probe.gleam"), probe);
  const dependencyCache = dependencyCacheDirectory(sourceFace, face);
  const toml = prepareTemporaryPackage(sourceFace, tempFace);
  restoreDependencyCache(tempFace, dependencyCache);
  const build = spawnSync("gleam", ["build", "--target", "javascript"], {
    cwd: tempFace,
    encoding: "utf8",
  });
  persistDependencyCache(tempFace, dependencyCache);
  if (build.status !== 0) {
    retainPackageContext(outputFace, face, "out-decoder", tempFace);
    const detail = diagnosticDetail(build, tempRoot, outputFace, face, "out-decoder");
    return {
      error: `${face}: client Out decoder 用 Gleam build に失敗した (status=${build.status}): ${detail}`,
      modules: modules.length,
      name: packageName(toml),
    };
  }
  return { error: null, modules: modules.length, name: packageName(toml) };
}

const ESBUILD_MISSING = "面の node_modules に esbuild が無い";

/** 面の lockfile が入れた esbuild(`<面>/node_modules/.bin/esbuild`)。無ければ null。 */
function faceEsbuild(sourceFace) {
  const bin = path.join(sourceFace, "node_modules/.bin/esbuild");
  return fs.existsSync(bin) ? bin : null;
}

function bundleOne(outDir, appDir, face, output = face) {
  const cwd = process.cwd();
  const appPath = path.resolve(cwd, appDir);
  const sourceFace = fs.existsSync(path.join(appPath, face))
    ? path.join(appPath, face)
    : path.resolve(path.dirname(appPath), face);
  const outputFace = path.resolve(outDir, output);
  const sourcePath = path.join(
    outputFace,
    "priv/static/_yumemi/client.mjs",
  );
  if (!fs.existsSync(sourcePath)) return null;
  // client の束ねは面の lockfile が固定した esbuild で行う(51 v6 第 42 条)。npx でその場の版を取らない。
  const esbuildBin = faceEsbuild(sourceFace);
  if (esbuildBin === null) {
    fs.rmSync(sourcePath, { force: true });
    return `${face}: ${ESBUILD_MISSING} (${path.join(sourceFace, "node_modules/.bin/esbuild")})。面の package.json の devDependencies に esbuild を足し、面で npm ci する`;
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "yumemi-gen-front-"));
  try {
    const outCheck = compileCurrentOutDecoders(sourceFace, outputFace, tempRoot, face);
    if (outCheck.error !== null) {
      fs.rmSync(sourcePath, { force: true });
      return outCheck.error;
    }

    const tempFace = path.join(tempRoot, face);
    copyDirectoryContents(sourceFace, tempFace);
    copyDirectoryContents(outputFace, tempFace);
    const rewritten = prepareTemporaryPackage(sourceFace, tempFace);
    const dependencyCache = dependencyCacheDirectory(sourceFace, face);
    restoreDependencyCache(tempFace, dependencyCache);
    const name = packageName(rewritten);
    const source = fs.readFileSync(sourcePath, "utf8");
    const runtimeBuild = spawnSync("gleam", ["build", "--target", "javascript"], {
      cwd: tempFace,
      encoding: "utf8",
    });
    persistDependencyCache(tempFace, dependencyCache);
    if (runtimeBuild.status !== 0) {
      fs.rmSync(sourcePath, { force: true });
      const detail = diagnosticDetail(
        runtimeBuild,
        tempRoot,
        outputFace,
        face,
        "runtime",
      );
      return `${face}: client runtime 用 Gleam build に失敗した (status=${runtimeBuild.status}): ${detail}`;
    }

    const buildRoot = path.join(tempFace, "build/dev/javascript");
    const entry = path.join(tempRoot, "client-entry.mjs");
    const entryText = source
      .replaceAll("__YUMEMI_BUILD__", buildRoot)
      .replaceAll("__YUMEMI_FACE__", name);
    fs.writeFileSync(entry, entryText);
    const bundled = path.join(tempRoot, "client-bundled.mjs");
    const esbuild = spawnSync(
      esbuildBin,
      [
        entry,
        "--bundle",
        "--format=esm",
        "--log-override:import-is-undefined=error",
        `--outfile=${bundled}`,
      ],
      { cwd: tempRoot, encoding: "utf8" },
    );
    if (esbuild.status !== 0 || !fs.existsSync(bundled)) {
      fs.rmSync(sourcePath, { force: true });
      const detail = diagnosticDetail(
        esbuild,
        tempRoot,
        outputFace,
        face,
        "esbuild",
      );
      return `${face}: client bundle 用 esbuild に失敗した (status=${esbuild.status}): ${detail || "bundle output missing"}`;
    }

    const header = source.split("\n", 1)[0];
    let body = fs.readFileSync(bundled, "utf8");
    if (body.startsWith(header)) body = body.slice(header.length).replace(/^\n/, "");
    fs.writeFileSync(sourcePath, `${header}\n${body}`);
    console.log(
      `${face}: client Out decoder build PASS (${outCheck.modules} modules); runtime build and esbuild PASS`,
    );
    return null;
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

export function bundle_front(outDir, appDir, faces) {
  const errors = [];
  const pairs = faces?.toArray ? faces.toArray() : faces;
  // 要素は面の名か [面の名, 出力先からの面の dir](出力先が app を含むとき、面は面の package に書く)
  for (const pair of pairs) {
    const [face, output] = typeof pair === "string" ? [pair, pair] : pair;
    const result = bundleOne(outDir, appDir, face, output);
    if (result) errors.push(result);
  }
  return toList(errors);
}

// ── back の生成物(WGy)────────────────────────────────────────────────────────
import { foldable as foldableSource } from "./server/contracts.mjs";

/** registry の `folded` を生成時に決める(framework の判定をそのまま使う ── 実行時には呼ばない)。 */
export function foldable(source, kinds) {
  return foldableSource(source, [...kinds]);
}

/** Service の source が `step.call_write(queue.<kind>(` で呼ぶ kind(出てきた順、重複なし)。 */
export function queue_calls(source) {
  const found = [];
  for (const match of source.matchAll(/step\.call_write\(\s*queue\.(\w+)\(/g)) {
    if (!found.includes(match[1])) found.push(match[1]);
  }
  return toList(found);
}

export function json_string(text) {
  return JSON.stringify(text);
}

/** `<dir>/**\/*.sql` を `<相対の道(.sql 無し)>` と本文の組で返す。無い dir は空。 */
export function sql_files(dir) {
  const found = [];
  const walk = (current, prefix) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full, prefix + entry.name + "/");
      else if (entry.name.endsWith(".sql"))
        found.push([prefix + entry.name.slice(0, -4), fs.readFileSync(full, "utf8")]);
    }
  };
  walk(dir, "");
  return toList(found);
}

// 出力先が app そのものか(symlink と `..` を解いて比べる)。出力先がまだ無ければ app ではない。
export function holds_dir(outer, inner) {
  try {
    const relative = path.relative(fs.realpathSync(outer), fs.realpathSync(inner));
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  } catch {
    return false;
  }
}

export function relative_dir(from, to) {
  return path.relative(fs.realpathSync(from), fs.realpathSync(to)).split(path.sep).join("/");
}

// ── 版の照合(0.12 段 C、51 v6 第 41 条)──────────────────────────────────────────

/** TOML の値(文字列・真偽・数・配列)を `text` の `index` から 1 つ読む。読めなければ null。`{ value, end }`。 */
function readTomlValue(text, index) {
  let i = index;
  while (text[i] === " " || text[i] === "\t") i += 1;
  const quote = text[i];
  if (quote === '"' || quote === "'") {
    let value = "";
    i += 1;
    while (i < text.length && text[i] !== quote) {
      if (quote === '"' && text[i] === "\\") {
        const next = text[i + 1];
        if (next === "u" || next === "U") {
          const width = next === "u" ? 4 : 8;
          value += String.fromCodePoint(parseInt(text.slice(i + 2, i + 2 + width), 16));
          i += 2 + width;
          continue;
        }
        value += { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" }[next] ?? next;
        i += 2;
        continue;
      }
      value += text[i];
      i += 1;
    }
    return i < text.length ? { value, end: i + 1 } : null;
  }
  if (quote === "[") {
    const items = [];
    i += 1;
    for (;;) {
      while (/[\s,]/.test(text[i] ?? "")) i += 1;
      if (text[i] === "]") return { value: items, end: i + 1 };
      const item = readTomlValue(text, i);
      if (item === null) return null;
      items.push(item.value);
      i = item.end;
    }
  }
  const bare = text.slice(i).match(/^[^\s,\]}#]+/)?.[0];
  if (!bare) return null;
  const value = bare === "true" ? true : bare === "false" ? false : /^[+-]?\d+(\.\d+)?$/.test(bare) ? Number(bare) : bare;
  return { value, end: i + bare.length };
}

/** `{ name = "x", version = "1", ... }` の 1 行(manifest.toml の package)を key の object にする。読めなければ null。 */
function readInlineTable(line) {
  const open = line.indexOf("{");
  if (open < 0) return null;
  const table = {};
  let i = open + 1;
  for (;;) {
    while (/[\s,]/.test(line[i] ?? "")) i += 1;
    if (line[i] === "}") return table;
    const key = line.slice(i).match(/^[A-Za-z0-9_-]+/)?.[0];
    if (!key) return null;
    i += key.length;
    while (line[i] === " " || line[i] === "\t") i += 1;
    if (line[i] !== "=") return null;
    const read = readTomlValue(line, i + 1);
    if (read === null) return null;
    table[key] = read.value;
    i = read.end;
  }
}

/** package の `gleam.toml` の `[yumemi]` の表。`kit`・`gear`(真偽)・`from`(文字)・`targets`(文字の並び)だけを、あるものだけ返す。 */
function yumemiTable(tomlFile) {
  let text;
  try { text = fs.readFileSync(tomlFile, "utf8"); } catch (_error) { return {}; }
  const table = {};
  let inTable = false;
  for (const line of text.split(/\r?\n/)) {
    const header = line.match(/^\s*\[+\s*([^\]]+?)\s*\]+\s*(#.*)?$/);
    if (header) {
      inTable = header[1] === "yumemi" && !/^\s*\[\[/.test(line);
      continue;
    }
    if (!inTable) continue;
    const key = line.match(/^\s*([A-Za-z0-9_-]+)\s*=/);
    if (!key) continue;
    const read = readTomlValue(line, line.indexOf("=") + 1);
    if (read === null) continue;
    const { value } = read;
    if ((key[1] === "kit" || key[1] === "gear") && typeof value === "boolean") table[key[1]] = value;
    else if (key[1] === "from" && typeof value === "string") table.from = value;
    else if (key[1] === "targets" && Array.isArray(value) && value.every((item) => typeof item === "string")) table.targets = value;
  }
  return table;
}

/**
 * lock(`<dir>/manifest.toml`)の全 package を `{name, version, source, path?, repo?, commit?, yumemi}` の並びで返す(lock の順)。
 * `source` は "hex" | "git" | "local"。`path` は local の package の dir(lock の相対を `dir` 基準の絶対にしたもの)、
 * `repo`・`commit` は git の package。`yumemi` はその package の `gleam.toml` の `[yumemi]` の表(`kit`・`gear`・`from`・`targets`、
 * 書いたものだけ)。`gleam.toml` は local なら `path`、hex・git なら `<dir>/build/packages/<name>/` にある物を読む(無ければ空の表)。
 * lock が無い・読めないなら []。kit の検査(K1・K2)と gear の検査(第 53・55 条)はこの 1 つの読みに乗る。
 */
export function locked_packages(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, "manifest.toml"), "utf8"); } catch (_error) { return []; }
  const found = [];
  let inPackages = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*packages\s*=\s*\[/.test(line)) {
      inPackages = true;
      if (!/^\s*packages\s*=\s*\[\s*\{/.test(line)) continue;
    } else if (inPackages && /^\s*\]/.test(line)) {
      inPackages = false;
      continue;
    } else if (!inPackages || !/^\s*\{/.test(line)) {
      continue;
    }
    const entry = readInlineTable(line);
    if (entry === null || typeof entry.name !== "string") continue;
    const source = entry.source === "git" || entry.source === "local" ? entry.source : "hex";
    const locked = { name: entry.name, version: typeof entry.version === "string" ? entry.version : "", source };
    let tomlDir = path.join(dir, "build/packages", entry.name);
    if (source === "local" && typeof entry.path === "string") {
      locked.path = path.resolve(dir, entry.path);
      tomlDir = locked.path;
    }
    if (source === "git") {
      if (typeof entry.repo === "string") locked.repo = entry.repo;
      if (typeof entry.commit === "string") locked.commit = entry.commit;
    }
    locked.yumemi = yumemiTable(path.join(tomlDir, "gleam.toml"));
    found.push(locked);
  }
  return found;
}

/** manifest.toml の yumemi の行の版。lock が無い・yumemi の行が無いなら ""。 */
export function locked_yumemi(dir) {
  return locked_packages(dir).find((locked) => locked.name === "yumemi")?.version ?? "";
}

/**
 * 走っている生成器の版。自分の package(yumemi の root で `gleam run`)なら gleam.toml の版、app から依存として
 * 走るなら起こした package の manifest.toml が lock した版(その lock の yumemi を gleam が組んで走らせている)。
 */
export function running_yumemi() {
  const here = path.dirname(new URL(import.meta.url).pathname);
  const root = path.resolve(here, "../../../../..");
  let toml = "";
  try { toml = fs.readFileSync(path.join(root, "gleam.toml"), "utf8"); } catch (_error) { return ""; }
  const name = toml.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
  if (name === "yumemi") return toml.match(/^version\s*=\s*"([^"]+)"/m)?.[1] ?? "";
  return locked_yumemi(root);
}
