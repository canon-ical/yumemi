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

/**
 * `gleam.toml` の `[dependencies]`(`withDev` なら `[dev-dependencies]` も)の path 依存(名と `base` 基準の絶対 path)。
 * `[dependencies.<名>]` の表も読む。
 */
function pathDependenciesInToml(toml, base, withDev) {
  const found = [];
  let inDependencies = false;
  let table = null;
  for (const line of toml.split(/\r?\n/)) {
    const header = line.match(/^\s*\[+\s*([^\]]+?)\s*\]+\s*(#.*)?$/);
    if (header) {
      const section = header[1].match(/^(dev[-_])?dependencies(?:\.\s*"?([^"]+?)"?)?$/);
      const read = section !== null && (withDev || section[1] === undefined);
      inDependencies = read && section[2] === undefined;
      table = read ? section[2] ?? null : null;
      continue;
    }
    const inline = inDependencies
      ? line.match(/^\s*"?([A-Za-z0-9_]+)"?\s*=\s*\{[^}]*\bpath\s*=\s*"([^"]+)"/)
      : null;
    if (inline) found.push({ name: inline[1], dir: path.resolve(base, inline[2]) });
    const field = table === null ? null : line.match(/^\s*path\s*=\s*"([^"]+)"/);
    if (field) found.push({ name: table, dir: path.resolve(base, field[1]) });
  }
  return found;
}

/**
 * 面が指す yumemi 以外の path 依存の `gleam.toml` の字(名の順)。面の `gleam.toml` と lock の local の package から始め、
 * path 依存の `gleam.toml` の path 依存も辿る。読めない `gleam.toml` があれば null(cache を使わない)。gleam は面の dev 依存は解くが
 * 依存先の dev 依存は解かないので、辿った先の `gleam.toml` は `[dependencies]` だけを見る(F4)。
 */
function localDependencyTomls(sourceFace, toml, manifest) {
  const queue = pathDependenciesInToml(toml, sourceFace, true);
  for (const line of manifest.split(/\r?\n/)) {
    if (!/^\s*(packages\s*=\s*\[\s*)?\{/.test(line) || !/source\s*=\s*"local"/.test(line)) continue;
    const name = line.match(/\bname\s*=\s*"([^"]+)"/)?.[1];
    const dir = line.match(/\bpath\s*=\s*"([^"]+)"/)?.[1];
    if (name !== undefined && dir !== undefined) {
      queue.push({ name, dir: path.resolve(sourceFace, dir.replaceAll("\\\\", "\\")) });
    }
  }
  const seen = new Set();
  const tomls = [];
  while (queue.length > 0) {
    const { name, dir } = queue.shift();
    if (name === "yumemi" || seen.has(dir)) continue;
    seen.add(dir);
    let dependencyToml;
    try {
      dependencyToml = fs.readFileSync(path.join(dir, "gleam.toml"), "utf8");
    } catch {
      return null;
    }
    tomls.push(name + "\n" + dependencyToml);
    queue.push(...pathDependenciesInToml(dependencyToml, dir, false));
  }
  return tomls.sort();
}

export function dependencyCacheDirectory(sourceFace, face) {
  const toml = fs.readFileSync(path.join(sourceFace, "gleam.toml"), "utf8");
  const root = repositoryRoot(sourceFace, toml);
  if (root === null) return null;
  const sourceManifest = path.join(sourceFace, "manifest.toml");
  const manifest = fs.existsSync(sourceManifest)
    ? fs.readFileSync(sourceManifest, "utf8")
    : "";
  const rootToml = fs.readFileSync(path.join(root, "gleam.toml"), "utf8");
  const dependencyTomls = localDependencyTomls(sourceFace, toml, manifest);
  if (dependencyTomls === null) return null;
  // key は面が宣言した字(gleam.toml・manifest.toml)と yumemi の gleam.toml、yumemi 以外の path 依存の gleam.toml の字。面と path 依存の
  // 置き場の path は入れない(F1):入れると同じ宣言の写しが置き場ごとに冷えた cache を持ち、冷えた cache には path 依存の指紋
  // (`<名>.config_fingerprint`)が無く、gleam が版を解き直して Hex の API に問う。gleam(1.19.2)は path 依存の gleam.toml が指紋より
  // 新しいときだけ照らし直し、戻した指紋は写した時刻を持つので照らさない(manifest のまま build する)。そのため path 依存の gleam.toml の
  // 字を key に入れ、字の違う kit・gear は別の cache を使う(F3)。yumemi 以外の path 依存が無い面の key は F1 と同じ
  const hash = createHash("sha256")
    .update(toml)
    .update("\n")
    .update(manifest)
    .update("\n")
    .update(rootToml);
  for (const dependencyToml of dependencyTomls) {
    hash.update("\n").update(dependencyToml);
  }
  const key = hash.digest("hex");
  const safeFace = face.replace(/[^A-Za-z0-9_.-]/g, "_");
  return path.join(process.cwd(), "build/yumemi-gen-front-cache", safeFace, key);
}

/** 作業用の写しの `manifest.toml` の字。無ければ null。 */
function temporaryManifest(tempFace) {
  const manifest = path.join(tempFace, "manifest.toml");
  return fs.existsSync(manifest) ? fs.readFileSync(manifest, "utf8") : null;
}

/** cache を戻し、build の前の作業用の写しの `manifest.toml` の字を返す(`persistDependencyCache` に渡す)。 */
export function restoreDependencyCache(tempFace, cacheDir) {
  const manifest = temporaryManifest(tempFace);
  if (cacheDir === null) return manifest;
  const cachedPackages = path.join(cacheDir, "packages");
  if (!fs.existsSync(cachedPackages)) return manifest;
  fs.cpSync(
    cachedPackages,
    path.join(tempFace, "build/packages"),
    { recursive: true, force: true },
  );
  return manifest;
}

export function persistDependencyCache(tempFace, cacheDir, manifestBefore, buildStatus) {
  if (cacheDir === null) return;
  // build の間に gleam が版を解き直して作業用の写しの manifest.toml を書き換えたら(面の lock が kit に追いついていない)、預けない。
  // 解き直した manifest は写しにしか残らず、預けた packages を次に戻すと gleam は古い lock のまま build して落ちる(F4)
  if (temporaryManifest(tempFace) !== manifestBefore) return;
  // build が落ちた回と、`build/packages/packages.toml` が無い回(gleam が解き直しと download を終えていない)も預けない。gleam は
  // 解き直す前に path 依存の指紋(`<名>.config_fingerprint`)を書くので、解き直しが Hex に届かずに落ちても指紋だけが残り、預けると
  // 次の生成は解き直さずに古い lock のまま build して落ち続ける(F4 r2)
  if (buildStatus !== 0) return;
  const builtPackages = path.join(tempFace, "build/packages");
  if (!fs.existsSync(path.join(builtPackages, "packages.toml"))) return;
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
  return detail + "; full output=" + relativePath;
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
  const manifestBefore = restoreDependencyCache(tempFace, dependencyCache);
  const build = spawnSync("gleam", ["build", "--target", "javascript"], {
    cwd: tempFace,
    encoding: "utf8",
  });
  persistDependencyCache(tempFace, dependencyCache, manifestBefore, build.status);
  if (build.status !== 0) {
    retainPackageContext(outputFace, face, "out-decoder", tempFace);
    const detail = diagnosticDetail(build, tempRoot, outputFace, face, "out-decoder");
    return {
      error: `${face}: Gleam build for the client Out decoder failed (status=${build.status}): ${detail}`,
      modules: modules.length,
      name: packageName(toml),
    };
  }
  return { error: null, modules: modules.length, name: packageName(toml) };
}

const ESBUILD_MISSING = "esbuild is not in the face's node_modules";

/** 面の lockfile が入れた esbuild(`<面>/node_modules/.bin/esbuild`)。無ければ null。 */
function faceEsbuild(sourceFace) {
  const bin = path.join(sourceFace, "node_modules/.bin/esbuild");
  return fs.existsSync(bin) ? bin : null;
}

/**
 * 第 52 条:束ねたときの入力(esbuild の metafile)が、入口と、build の下の `accepted` の package(面自身・yumemi の側・kit・
 * 許しの表)と Gleam の prelude だけか。外(`node_modules` の npm、別の面、build の外)の入力の path を返す。
 * symlink の npm は `--preserve-symlinks` で `node_modules/<pkg>` の形のまま出るので、実体の path に紛れない。
 */
function bundleOutsiders(metafile, cwd, entry, buildRoot, accepted) {
  const meta = JSON.parse(fs.readFileSync(metafile, "utf8"));
  const outsiders = [];
  for (const input of Object.keys(meta.inputs ?? {})) {
    const full = path.resolve(cwd, input);
    if (full === entry) continue;
    const relative = path.relative(buildRoot, full);
    const parts = relative.split(path.sep);
    const inside = relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
    if (inside && parts.length === 1 && (parts[0] === "prelude.mjs" || parts[0] === "gleam.mjs")) continue;
    if (inside && parts.length > 1 && accepted.includes(parts[0])) continue;
    outsiders.push(inside ? relative.split(path.sep).join("/") : input);
  }
  return outsiders;
}

/** `dir` の lock の、yumemi から requirements を辿った閉包(yumemi 以外は source が hex のもの)。 */
function yumemiClosure(dir) {
  const locked = locked_packages(dir);
  const byName = new Map(locked.map((entry) => [entry.name, entry]));
  const seen = new Set();
  const queue = ["yumemi"];
  while (queue.length > 0) {
    const name = queue.shift();
    const entry = byName.get(name);
    if (seen.has(name) || entry === undefined) continue;
    if (name !== "yumemi" && entry.source !== "hex") continue;
    seen.add(name);
    queue.push(...(entry.requirements ?? []));
  }
  return [...seen];
}

function bundleOne(outDir, appDir, face, output = face, accepted = null) {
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
    return `${face}: ${ESBUILD_MISSING} (${path.join(sourceFace, "node_modules/.bin/esbuild")}) — add esbuild to devDependencies in the face's package.json and run npm ci in the face`;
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
    const manifestBefore = restoreDependencyCache(tempFace, dependencyCache);
    const name = packageName(rewritten);
    const source = fs.readFileSync(sourcePath, "utf8");
    const runtimeBuild = spawnSync("gleam", ["build", "--target", "javascript"], {
      cwd: tempFace,
      encoding: "utf8",
    });
    persistDependencyCache(tempFace, dependencyCache, manifestBefore, runtimeBuild.status);
    if (runtimeBuild.status !== 0) {
      fs.rmSync(sourcePath, { force: true });
      const detail = diagnosticDetail(
        runtimeBuild,
        tempRoot,
        outputFace,
        face,
        "runtime",
      );
      return `${face}: Gleam build for the client runtime failed (status=${runtimeBuild.status}): ${detail}`;
    }

    const buildRoot = path.join(tempFace, "build/dev/javascript");
    const entry = path.join(tempRoot, "client-entry.mjs");
    const entryText = source
      .replaceAll("__YUMEMI_BUILD__", buildRoot)
      .replaceAll("__YUMEMI_FACE__", name);
    fs.writeFileSync(entry, entryText);
    const bundled = path.join(tempRoot, "client-bundled.mjs");
    const metafile = path.join(tempRoot, "client-meta.json");
    const esbuild = spawnSync(
      esbuildBin,
      [
        entry,
        "--bundle",
        "--format=esm",
        "--log-override:import-is-undefined=error",
        "--preserve-symlinks",
        // ブラウザに届く物から source の注釈と build の道の印(`// public/build/…`)を落とす(0.17.1)。
        // `--minify-whitespace` は名を変えず、esbuild が道の印を出さなくなり、残る注釈も出さない。`--legal-comments=none` は `@license` 系も落とす
        "--minify-whitespace",
        "--legal-comments=none",
        `--metafile=${metafile}`,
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
      return `${face}: esbuild for the client bundle failed (status=${esbuild.status}): ${detail || "bundle output missing"}`;
    }

    // 第 52 条:入力が yumemi の側・kit・許しの表・面自身の build の外なら束ねた物を出さない(見分けられない入力も外として止める)
    // lock の無い面は、生成器が渡す yumemi の側が yumemi の直接の依存までしか見えない。temp build で Gleam が解いた lock から
    // yumemi の閉包(Hex のもの)だけを足す
    const outsiders = bundleOutsiders(metafile, tempRoot, entry, buildRoot, [name, ...(accepted ?? []), ...yumemiClosure(tempFace)]);
    if (outsiders.length > 0) {
      fs.rmSync(sourcePath, { force: true });
      return `${face}: escape JS bundled into client.mjs comes from outside yumemi's side, the kits, the allow table and the face's own build: ${outsiders.slice(0, 8).join(", ")}${outsiders.length > 8 ? ` and ${outsiders.length - 8} more` : ""} (article 52) — do not use npm packages or the build of another face`;
    }
    // 0.17.1:1 行目の `// GENERATED …` も注釈なので書き戻さない(この行を読む生成器・test は無い。上書きの判定は SQL の `-- GENERATED` と
    // `src/` の `//// GENERATED` だけで、client.mjs は毎回束ね直して書く)
    fs.writeFileSync(sourcePath, fs.readFileSync(bundled, "utf8"));
    console.log(
      `${face}: client Out decoder build PASS (${outCheck.modules} modules); runtime build and esbuild PASS`,
    );
    return null;
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

export function bundle_front(outDir, appDir, faces, accepted) {
  const errors = [];
  const pairs = faces?.toArray ? faces.toArray() : faces;
  // 面ごとの、束ねてよい package の名(第 52 条)。渡されなかった面は面自身の build と prelude だけを通す(fail closed)
  const acceptedByFace = new Map(
    (accepted?.toArray ? accepted.toArray() : accepted ?? []).map(([face, names]) => [face, names?.toArray ? names.toArray() : names]),
  );
  // 要素は面の名か [面の名, 出力先からの面の dir](出力先が app を含むとき、面は面の package に書く)
  for (const pair of pairs) {
    const [face, output] = typeof pair === "string" ? [pair, pair] : pair;
    const result = bundleOne(outDir, appDir, face, output, acceptedByFace.get(face) ?? []);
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

// ── 版の照合(0.12 段 C、51 v6 第 41 条)と lock の読み(0.16.0 K1・K2)──────────────────────

/** TOML の読みの失敗。読めない物は黙って落とさず、この例外で呼び手へ理由を返す(K1 が止める)。 */
export class TomlUnreadable extends Error {}

/** `#` から行末までと空白(改行を含む)を飛ばした位置。 */
function skipBlank(text, index, newlines = true) {
  let i = index;
  for (;;) {
    const char = text[i];
    if (char === " " || char === "\t" || (newlines && (char === "\n" || char === "\r"))) i += 1;
    else if (newlines && char === "#") {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else return i;
  }
}

/** TOML の key(bare か quote 付き)を 1 つ読む。`{ key, end }`。 */
function readTomlKey(text, index) {
  const quote = text[index];
  if (quote === '"' || quote === "'") {
    const read = readTomlValue(text, index);
    return { key: read.value, end: read.end };
  }
  const bare = text.slice(index).match(/^[A-Za-z0-9_-]+/)?.[0];
  if (!bare) throw new TomlUnreadable(`cannot read a key (${JSON.stringify(text.slice(index, index + 20))})`);
  return { key: bare, end: index + bare.length };
}

/**
 * TOML の値(文字列・真偽・数・配列・inline table)を `text` の `index` から 1 つ読む。`{ value, end }`。
 * 読めなければ `TomlUnreadable` を投げる(壊れた `\u` も含めて、黙って null や別の値にしない)。
 */
function readTomlValue(text, index) {
  let i = skipBlank(text, index, false);
  const quote = text[i];
  if (quote === '"' || quote === "'") {
    if (text.startsWith(quote.repeat(3), i)) {
      // 複数行の文字列(gleam.toml の description ほか)。中身は読まず、閉じの位置だけを確かめる
      const close = text.indexOf(quote.repeat(3), i + 3);
      if (close < 0) throw new TomlUnreadable("a multi-line string is not closed");
      let end = close + 3;
      while (text[end] === quote) end += 1;
      return { value: text.slice(i + 3, end - 3), end };
    }
    let value = "";
    i += 1;
    while (i < text.length && text[i] !== quote) {
      if (text[i] === "\n") throw new TomlUnreadable("a string is not closed within its line");
      if (quote === '"' && text[i] === "\\") {
        const next = text[i + 1];
        if (next === "u" || next === "U") {
          const width = next === "u" ? 4 : 8;
          const digits = text.slice(i + 2, i + 2 + width);
          const code = /^[0-9A-Fa-f]+$/.test(digits) && digits.length === width ? parseInt(digits, 16) : NaN;
          if (!(code >= 0 && code <= 0x10ffff)) throw new TomlUnreadable(`a broken \\${next} escape (${JSON.stringify(digits)})`);
          value += String.fromCodePoint(code);
          i += 2 + width;
          continue;
        }
        const escaped = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\" }[next];
        if (escaped === undefined) throw new TomlUnreadable(`an unknown escape \\${next}`);
        value += escaped;
        i += 2;
        continue;
      }
      value += text[i];
      i += 1;
    }
    if (i >= text.length) throw new TomlUnreadable("a string is not closed");
    return { value, end: i + 1 };
  }
  if (quote === "[") {
    const items = [];
    i += 1;
    for (;;) {
      i = skipBlank(text, i);
      if (text[i] === "]") return { value: items, end: i + 1 };
      const item = readTomlValue(text, i);
      items.push(item.value);
      i = skipBlank(text, item.end);
      if (text[i] === ",") i += 1;
      else if (text[i] !== "]") throw new TomlUnreadable(`cannot read an array separator (${JSON.stringify(text.slice(i, i + 20))})`);
    }
  }
  if (quote === "{") {
    const table = {};
    i += 1;
    for (;;) {
      i = skipBlank(text, i, false);
      if (text[i] === "}") return { value: table, end: i + 1 };
      const { key, end } = readTomlKey(text, i);
      i = skipBlank(text, end, false);
      if (text[i] !== "=") throw new TomlUnreadable(`no = after ${key}`);
      if (Object.hasOwn(table, key)) throw new TomlUnreadable(`${key} appears twice`);
      const read = readTomlValue(text, i + 1);
      table[key] = read.value;
      i = skipBlank(text, read.end, false);
      if (text[i] === ",") i += 1;
      else if (text[i] !== "}") throw new TomlUnreadable(`cannot read an inline table separator (${JSON.stringify(text.slice(i, i + 20))})`);
    }
  }
  const bare = text.slice(i).match(/^[^\s,\]}#]+/)?.[0];
  if (!bare) throw new TomlUnreadable(`cannot read a value (${JSON.stringify(text.slice(i, i + 20))})`);
  if (bare === "true" || bare === "false") return { value: bare === "true", end: i + bare.length };
  if (/^[+-]?\d+(\.\d+)?$/.test(bare)) return { value: Number(bare), end: i + bare.length };
  throw new TomlUnreadable(`cannot read a value (${JSON.stringify(bare)})`);
}

/** 行の残りが空白・`,`・comment だけか(1 行に 2 つの値を並べた形を読み落とさない)。 */
function restIsBlank(text, index) {
  const i = skipBlank(text, index, false);
  return i >= text.length || text[i] === "\n" || text[i] === "\r" || text[i] === "#";
}

/**
 * TOML の file を表ごとの `key = value` に読む(`[table]` の見出しと、その下の key。値は `readTomlValue`、複数行の配列も読む)。
 * `{ "<table>": { key: value } }`(見出しの前は "")。見出しの名は key の quote と `.` の前後の空白を外して `.` でつなぐ
 * (`[dependencies."x"]`・`[dependencies . x]` は `dependencies.x`)。`[[x]]` の表は `"[[x]]"` の名で最後の 1 つ。読めなければ `TomlUnreadable`。
 */
export function readTomlTables(text) {
  const tables = { "": {} };
  let current = tables[""];
  let i = 0;
  while (i < text.length) {
    i = skipBlank(text, i);
    if (i >= text.length) break;
    if (text[i] === "[") {
      // 見出しも Gleam と同じに読む(quote 付きの key を別の名にすると、path 依存が [dependencies] の外に出て hex に落ちる)
      const array = text[i + 1] === "[";
      const keys = [];
      let j = i + (array ? 2 : 1);
      for (;;) {
        const { key, end } = readTomlKey(text, skipBlank(text, j, false));
        keys.push(key);
        j = skipBlank(text, end, false);
        if (text[j] !== ".") break;
        j += 1;
      }
      if (text[j] !== "]" || (array && text[j + 1] !== "]")) throw new TomlUnreadable(`cannot read a table header (${JSON.stringify(text.slice(i, i + 30))})`);
      const name = array ? `[[${keys.join(".")}]]` : keys.join(".");
      if (!array && Object.hasOwn(tables, name)) throw new TomlUnreadable(`[${name}] appears twice`);
      tables[name] = {};
      current = tables[name];
      i = j + (array ? 2 : 1);
      if (!restIsBlank(text, i)) throw new TomlUnreadable(`extra text on the [${name}] line`);
      continue;
    }
    const { key, end } = readTomlKey(text, i);
    let j = skipBlank(text, end, false);
    if (text[j] === ".") throw new TomlUnreadable(`dotted keys (${key}.…) are not read`);
    if (text[j] !== "=") throw new TomlUnreadable(`no = after ${key}`);
    if (Object.hasOwn(current, key)) throw new TomlUnreadable(`${key} appears twice`);
    const read = readTomlValue(text, j + 1);
    current[key] = read.value;
    if (!restIsBlank(text, read.end)) throw new TomlUnreadable(`extra text after the value of ${key} (two values on one line)`);
    i = read.end;
  }
  return tables;
}

/** package の `gleam.toml` を読む。`{ name, kit, yumemi, dependencies, yumemiRequirement, tables }`。読めなければ `TomlUnreadable`。 */
function readPackageToml(tomlFile) {
  let text;
  try { text = fs.readFileSync(tomlFile, "utf8"); } catch (_error) {
    const missing = new TomlUnreadable(`${tomlFile} is missing`);
    missing.missingToml = true;
    throw missing;
  }
  const tables = readTomlTables(text);
  const name = tables[""].name;
  if (typeof name !== "string") throw new TomlUnreadable(`${tomlFile} has no name`);
  // `[yumemi]` の表:`kit`・`gear`(真偽)・`from`・`home`(文字)・`targets`(文字の並び)。型が違えば読めない物として返す
  const yumemi = {};
  for (const [key, value] of Object.entries(tables.yumemi ?? {})) {
    if (key === "kit" || key === "gear") {
      if (typeof value !== "boolean") throw new TomlUnreadable(`${key} in [yumemi] is not true / false (${JSON.stringify(value)})`);
      yumemi[key] = value;
    } else if (key === "from" || key === "home") {
      if (typeof value !== "string") throw new TomlUnreadable(`${key} in [yumemi] is not a string`);
      yumemi[key] = value;
    } else if (key === "targets") {
      if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) throw new TomlUnreadable("targets in [yumemi] is not a list of strings");
      yumemi.targets = value;
    }
  }
  // 直接の依存(`[dependencies]` の key と `[dependencies.<name>]` の表)と、yumemi の要求(文字ならその字、表なら "path" / "git")
  const dependencies = Object.keys(tables.dependencies ?? {});
  for (const table of Object.keys(tables)) {
    const sub = table.match(/^dependencies\.(.+)$/)?.[1];
    if (sub !== undefined) dependencies.push(sub);
  }
  const requirement = tables.dependencies?.yumemi ?? tables["dependencies.yumemi"];
  const yumemiRequirement = requirement === undefined
    ? ""
    : typeof requirement === "string"
      ? requirement
      : typeof requirement === "object" && requirement !== null && typeof requirement.path === "string"
        ? "path"
        : typeof requirement === "object" && requirement !== null && typeof requirement.git === "string"
          ? "git"
          : typeof requirement === "object" && requirement !== null && typeof requirement.version === "string"
            ? requirement.version
            : (() => { throw new TomlUnreadable("cannot read yumemi in [dependencies]"); })();
  return { name, kit: yumemi.kit === true, yumemi, dependencies, yumemiRequirement, tables };
}

const LOCK_SOURCES = ["hex", "git", "local"];

/**
 * lock(`<dir>/manifest.toml`)の全 package を `{name, version, source, path?, repo?, commit?, requirements, yumemi, dependencies, yumemiRequirement}`
 * の並びで返す(lock の順)。`source` は "hex" | "git" | "local"。`path` は local の package の dir(lock の相対を `dir` 基準の絶対にしたもの)、
 * `repo`・`commit` は git の package。`yumemi` はその package の `gleam.toml` の `[yumemi]` の表(`kit`・`gear`・`from`・`home`・`targets`、
 * 書いたものだけ)。`gleam.toml` は local なら `path`、hex・git なら `<dir>/build/packages/<name>/` にある物を読む。
 * **読めない物は落とさず、`unreadable`(理由)を持つ要素として返す**(K1 が止める ── Y0 の柏木 P1-3 の fail open を閉じた)。
 * lock の file そのものが読めなければ(在るのに開けない、`packages = [ … ]` が無い ── `[[packages]]` の形を含む)、名の無い
 * 1 つの `unreadable`。lock が無いなら []。
 */
export function locked_packages(dir) {
  const unreadableLock = (reason) => [{ name: "", version: "", source: "", requirements: [], yumemi: {}, dependencies: [], yumemiRequirement: "", unreadable: `cannot read manifest.toml: ${reason}` }];
  let text;
  try { text = fs.readFileSync(path.join(dir, "manifest.toml"), "utf8"); } catch (error) {
    if (error?.code === "ENOENT") return [];
    return unreadableLock(error?.code ?? String(error));
  }
  let packages;
  try {
    const tables = readTomlTables(text);
    packages = tables[""].packages;
    // gleam が書く lock は package が無くても `packages = []` を持つ。無い lock を空として通さない
    if (packages === undefined) throw new TomlUnreadable("no packages = [ … ] (keep the lock as gleam wrote it)");
    if (!Array.isArray(packages)) throw new TomlUnreadable("packages is not an array");
  } catch (error) {
    if (!(error instanceof TomlUnreadable)) throw error;
    return unreadableLock(error.message);
  }
  return packages.map((entry, index) => {
    const name = typeof entry?.name === "string" ? entry.name : "";
    const locked = {
      name,
      version: typeof entry?.version === "string" ? entry.version : "",
      source: typeof entry?.source === "string" ? entry.source : "",
      requirements: [],
      yumemi: {},
      dependencies: [],
      yumemiRequirement: "",
    };
    const unreadable = (reason) => ({ ...locked, unreadable: reason });
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return unreadable(`entry ${index + 1} of packages is not a table`);
    if (name === "") return unreadable(`entry ${index + 1} of packages has no name`);
    if (locked.version === "") return unreadable("no version");
    if (!LOCK_SOURCES.includes(entry.source)) return unreadable(entry.source === undefined ? "no source" : `unknown source (${JSON.stringify(entry.source)})`);
    if (!Array.isArray(entry.requirements) || !entry.requirements.every((item) => typeof item === "string")) return unreadable("requirements is not a list of strings");
    locked.requirements = entry.requirements;
    let tomlDir = path.join(dir, "build/packages", name);
    if (locked.source === "local") {
      if (typeof entry.path !== "string") return unreadable("a local package has no path");
      locked.path = path.resolve(dir, entry.path);
      tomlDir = locked.path;
    }
    if (locked.source === "git") {
      if (typeof entry.repo !== "string" || typeof entry.commit !== "string") return unreadable("a git package has no repo or commit");
      locked.repo = entry.repo;
      locked.commit = entry.commit;
    }
    try {
      const toml = readPackageToml(path.join(tomlDir, "gleam.toml"));
      locked.yumemi = toml.yumemi;
      locked.dependencies = toml.dependencies;
      locked.yumemiRequirement = toml.yumemiRequirement;
      return locked;
    } catch (error) {
      if (!(error instanceof TomlUnreadable)) throw error;
      return { ...unreadable(error.message), missingToml: error.missingToml === true };
    }
  });
}

/** manifest.toml の yumemi の行の版。lock が無い・yumemi の行が無いなら ""(読めない行があっても、yumemi の行の版は返す)。 */
export function locked_yumemi(dir) {
  return locked_packages(dir).find((locked) => locked.name === "yumemi")?.version ?? "";
}

/**
 * lock の無い面の依存(`gleam.toml` の `[dependencies]` から path 依存を辿った閉包)を `locked_packages` と同じ形で返す。
 * Hex の package の依存は lock が無いと見えないので `requirements` は空、git の package は clone が無いので `unreadable`。
 */
export function unlocked_packages(dir) {
  const found = [];
  const seen = new Set();
  let root;
  try { root = readPackageToml(path.join(dir, "gleam.toml")); } catch (error) {
    if (!(error instanceof TomlUnreadable)) throw error;
    return [{ name: "", version: "", source: "", requirements: [], yumemi: {}, dependencies: [], yumemiRequirement: "", unreadable: error.message }];
  }
  // 読めた `gleam.toml` の表から辿る(読み直して読めなければ hex に落とす向きを作らない)
  const walk = (packageDir, { tables, dependencies: names }) => {
    for (const name of names) {
      if (seen.has(name)) continue;
      seen.add(name);
      const spec = tables.dependencies?.[name] ?? tables[`dependencies.${name}`];
      const base = { name, version: "", requirements: [], yumemi: {}, dependencies: [], yumemiRequirement: "" };
      if (spec !== null && typeof spec === "object" && typeof spec.path === "string") {
        const local = path.resolve(packageDir, spec.path);
        try {
          const toml = readPackageToml(path.join(local, "gleam.toml"));
          found.push({ ...base, source: "local", path: local, requirements: toml.dependencies, yumemi: toml.yumemi, dependencies: toml.dependencies, yumemiRequirement: toml.yumemiRequirement });
          // yumemi の側の依存は yumemi の版が受け持つ(lock が無いと Hex の閉包は見えない)ので、path を辿るのは yumemi の外だけ
          if (name !== "yumemi") walk(local, toml);
        } catch (error) {
          if (!(error instanceof TomlUnreadable)) throw error;
          found.push({ ...base, source: "local", path: local, unreadable: error.message });
        }
      } else if (spec !== null && typeof spec === "object" && typeof spec.git === "string") {
        found.push({ ...base, source: "git", repo: spec.git, unreadable: "no lock, so the contents of the git package cannot be seen — run gleam build in the face to write manifest.toml" });
      } else {
        found.push({ ...base, source: "hex" });
      }
    }
  };
  walk(dir, root);
  return found;
}

/** Gleam へ渡す形:`#(name, version, source, dir, kit, requirements, dependencies, yumemi_requirement, unreadable, toml_missing)`。 */
function lockTuples(entries, dir) {
  return toList(entries.map((entry) => [
    entry.name,
    entry.version,
    entry.source,
    entry.path ?? path.join(dir, "build/packages", entry.name),
    entry.yumemi?.kit === true,
    toList(entry.requirements ?? []),
    toList(entry.dependencies ?? []),
    entry.yumemiRequirement ?? "",
    entry.unreadable ?? "",
    entry.missingToml === true,
  ]));
}

/** 面か kit の依存の全 package(lock があれば lock、無ければ path を辿った閉包)と、lock の有無。 */
export function lock_entries(dir) {
  const locked = fs.existsSync(path.join(dir, "manifest.toml"));
  return [locked, lockTuples(locked ? locked_packages(dir) : unlocked_packages(dir), dir)];
}

/** package の `gleam.toml`:`#(name, kit, dependencies, yumemi_requirement, home, unreadable)`。 */
export function package_info(dir) {
  try {
    const toml = readPackageToml(path.join(dir, "gleam.toml"));
    return [toml.name, toml.kit, toList(toml.dependencies), toml.yumemiRequirement, toml.yumemi.home ?? "", ""];
  } catch (error) {
    if (!(error instanceof TomlUnreadable)) throw error;
    return ["", false, toList([]), "", "", error.message];
  }
}

/** `<dir>/src` の下の Gleam の module の名(`a/b`)。dir が無ければ null 相当の空と false。 */
export function module_names(dir) {
  const src = path.join(dir, "src");
  if (!fs.existsSync(src)) return [false, toList([])];
  const found = [];
  const walk = (current, prefix) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(current, entry.name), prefix + entry.name + "/");
      else if (entry.name.endsWith(".gleam")) found.push(prefix + entry.name.slice(0, -".gleam".length));
    }
  };
  walk(src, "");
  return [true, toList(found.sort())];
}

/** 置き場(`<home>/kits/*`)の kit の名。`home` が "" なら `YUMEMI_HOME`、それも無ければ空。`~` は HOME に展開する。 */
export function home_kits(home) {
  const chosen = home !== "" ? home : (process.env.YUMEMI_HOME ?? "");
  if (chosen === "") return toList([]);
  const dir = path.join(chosen.replace(/^~(?=$|\/)/, os.homedir()), "kits");
  try {
    return toList(fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort());
  } catch (_error) {
    return toList([]);
  }
}

// JS の comment(`//` と `/*` から `*/` まで)を空白に替えた字(字の literal の中の `//` は残す)。
function withoutComments(text) {
  let result = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === '"' || char === "'" || char === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== char) j += text[j] === "\\" ? 2 : 1;
      result += text.slice(i, j + 1);
      i = j + 1;
    } else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (char === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 2;
      result += " ";
    } else {
      result += char;
      i += 1;
    }
  }
  return result;
}

/** 逃げ道の JS の静的な import の指し先(`import … from "x"`・`export … from "x"`・`import("x")`・`import "x"`)。comment の中は読まない。 */
export function import_specifiers(source) {
  const text = withoutComments(source);
  const found = [];
  const patterns = [
    /\bimport\s+[^'"`;()]*?\bfrom\s*(['"`])([^'"`]+)\1/g,
    /\bexport\s+[^'"`;()]*?\bfrom\s*(['"`])([^'"`]+)\1/g,
    /\bimport\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g,
    /\bimport\s*(['"`])([^'"`]+)\1/g,
    /\brequire\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g,
  ];
  for (const pattern of patterns) for (const match of text.matchAll(pattern)) found.push(match[2]);
  // 字の literal でない動的な import(`import(x)`)は指し先が読めないので、読めない印 "?" を返す
  if (/\bimport\s*\(\s*[^'"`\s)]/.test(text) || /\brequire\s*\(\s*[^'"`\s)]/.test(text)) found.push("?");
  return toList([...new Set(found)]);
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

/** 字の literal のうち path の形(`/` に英字が続く)の物(kit の逃げ道はアプリの path を持たない、第 52 条)。 */
export function path_literals(source) {
  const text = withoutComments(source);
  const found = [];
  for (const match of text.matchAll(/(['"`])(\/[A-Za-z][^'"`\n]*)\1/g)) found.push(match[2]);
  return toList([...new Set(found)]);
}

/** `text` を `gleam format --stdin` に通した字。失敗したら元の字。 */
export function format_text(text) {
  const formatted = spawnSync("gleam", ["format", "--stdin"], { input: text, encoding: "utf8" });
  return formatted.status === 0 ? formatted.stdout : text;
}

/** 行の数(末尾の改行は数えない)。 */
export function line_count(text) {
  if (text === "") return 0;
  return text.replace(/\n$/, "").split("\n").length;
}

/** `name` の環境変数(無ければ "")。 */
export function env(name) {
  return process.env[name] ?? "";
}

/** `<dir>/src/escapes/*.mjs` の逃げ道の名(`[a-z][a-z0-9_]*` の物だけ、並べた順)。 */
export function escape_names(dir) {
  try {
    return toList(
      fs.readdirSync(path.join(dir, "src/escapes"), { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs"))
        .map((entry) => entry.name.slice(0, -".mjs".length))
        .filter((name) => /^[a-z][a-z0-9_]*$/.test(name))
        .sort(),
    );
  } catch (_error) {
    return toList([]);
  }
}

// 回数の天井の時刻帯(0.16.0 B6、第 71 条)。IANA の `Area/Location` の形か `UTC` で、この node の ICU が知る名だけ真。
// ずれの字(`+09:00`)と略称(`JST`)は形で断る(Intl はずれの字も受けるので先に形を見る)。Intl は大文字小文字を見ずに
// 正しい綴りへ寄せるので、寄せた名と大文字小文字だけが違う綴り(`Asia/tokyo`・`ASIA/TOKYO`)は断る。ICU が別の名へ寄せる
// 別名(`US/Eastern` -> `America/New_York`)は寄せた先と比べられないので、頭の大文字の形だけを見る
export function iana_zone(name) {
  if (name !== "UTC" && !/^[A-Z][A-Za-z_-]*(?:\/[A-Za-z0-9_+-]+)+$/.test(name)) return false;
  try {
    const resolved = new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
    return resolved === name || resolved.toLowerCase() !== name.toLowerCase();
  } catch {
    return false;
  }
}

// Workers 用 Argon2id の静的 Wasm 抽出(spec-03)。hash-wasm から argon2.wasm と blake2b.wasm を書き出す。
export function emit_auth_wasm(outDir, appDir) {
  const candidates = [
    path.resolve(appDir, "node_modules/hash-wasm"),
    path.resolve(path.dirname(path.resolve(appDir)), "node_modules/hash-wasm"),
    path.resolve(process.cwd(), "node_modules/hash-wasm"),
  ];
  const pkgDir = candidates.find((dir) => fs.existsSync(path.join(dir, "package.json")));
  if (!pkgDir) {
    return 'server.gleam: auth declares Password on Workers, which requires npm package "hash-wasm" (4.12.0) in node_modules — run npm install hash-wasm@4.12.0';
  }
  let source;
  try {
    source = fs.readFileSync(path.join(pkgDir, "dist/index.esm.js"), "utf8");
  } catch (error) {
    return `hash-wasm/dist/index.esm.js is unreadable: ${error instanceof Error ? error.message : String(error)}`;
  }
  const destDir = path.resolve(outDir, "src/gen/auth");
  fs.mkdirSync(destDir, { recursive: true });
  const modules = [];
  for (const match of source.matchAll(/var name(\$\w+) = "(argon2|blake2b)";\r?\nvar data\1 = "([A-Za-z0-9+/=]+)";/g)) {
    const modName = match[2];
    const bytes = Buffer.from(match[3], "base64");
    if (!WebAssembly.validate(bytes)) {
      return `hash-wasm packaged invalid Wasm bytes for ${modName}`;
    }
    fs.writeFileSync(path.join(destDir, `${modName}.wasm`), bytes);
    modules.push(modName);
    source = source.replace(match[0], match[0].replace(match[3], ""));
  }
  if (modules.sort().join(",") !== "argon2,blake2b") {
    return `hash-wasm/dist/index.esm.js did not contain expected argon2 and blake2b Wasm modules (found: ${modules.join(",")})`;
  }
  const cacheTarget = "const wasmModuleCache = new Map();";
  if (source.split(cacheTarget).length !== 2) {
    return "hash-wasm/dist/index.esm.js has an unexpected wasmModuleCache layout";
  }
  source = source.replace(
    cacheTarget,
    'const wasmModuleCache = new Map([["argon2", Promise.resolve(argon2Module)], ["blake2b", Promise.resolve(blake2bModule)]]);',
  );
  const loaderRe = /const asm = decodeBase64\(binary\.data\);\r?\n\s*const promise = WebAssembly\.compile\(asm\);\r?\n\s*wasmModuleCache\.set\(binary\.name, promise\);/g;
  const replaced = source.replace(loaderRe, 'throw new Error("Unbundled Wasm module: " + binary.name);');
  if (replaced === source || replaced.includes("WebAssembly.compile(")) {
    return "hash-wasm/dist/index.esm.js still contains dynamic WebAssembly.compile(";
  }
  const header =
    "// GENERATED from yumemi auth.argon2_wasm — do not edit\n" +
    'import argon2Module from "./argon2.wasm";\n' +
    'import blake2bModule from "./blake2b.wasm";\n';
  fs.writeFileSync(path.join(destDir, "argon2_wasm.mjs"), header + replaced);
  return "";
}

export function sha256_base64(text) {
  return createHash("sha256").update(text, "utf8").digest("base64");
}
