// yumemi 1.0 ── builds the HexDocs HTML (`gleam docs build`) in a child process and scans it.
// One line per finding; an empty string means the documentation is clean.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Hiragana, Katakana and CJK ideographs (the Japanese characters that must not reach the public documentation).
const japanese = /[぀-ゟ゠-ヿ㐀-䶿一-鿿]/;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

export function docs_findings() {
  const root = process.cwd();
  const built = spawnSync("gleam", ["docs", "build"], { cwd: root, encoding: "utf8", timeout: 240000 });
  const findings = [];
  if (built.status !== 0) findings.push(`gleam docs build exited ${built.status}: ${built.stderr.slice(0, 400)}`);
  const warnings = (built.stderr.match(/^warning:/gm) ?? []).length;
  const docs = path.join(root, "build/dev/docs/yumemi");
  if (!fs.existsSync(docs)) return [...findings, "build/dev/docs/yumemi is missing"].join("\n");
  for (const file of walk(docs).sort()) {
    if (!/\.(html|json|js|css)$/.test(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    const match = japanese.exec(text);
    if (match) findings.push(`${path.relative(root, file)}: Japanese character near "${text.slice(Math.max(0, match.index - 20), match.index + 20).replace(/\s+/g, " ")}"`);
  }
  // `yumemi/front/sketch_css` is an internal module, so it must not have a documentation page.
  if (fs.existsSync(path.join(docs, "yumemi/front/sketch_css.html"))) findings.push("yumemi/front/sketch_css is documented");
  for (const needed of ["yumemi/server.html", "yumemi/front/markdown.html", "yumemi/gate.html"]) {
    if (!fs.existsSync(path.join(docs, needed))) findings.push(`${needed} is missing`);
  }
  // Documentation must not link back to hexdocs.pm (the references live on yumemi.dev).
  for (const file of walk(docs)) {
    if (!file.endsWith(".html") || !path.relative(docs, file).startsWith("yumemi")) continue;
    if (/href="https:\/\/hexdocs\.pm\/yumemi/.test(fs.readFileSync(file, "utf8"))) findings.push(`${path.relative(root, file)}: links to hexdocs.pm/yumemi`);
  }
  if (warnings > 0 && built.stderr.includes("src/yumemi")) findings.push("gleam docs build warned about yumemi sources");
  return findings.join("\n");
}
