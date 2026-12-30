#!/usr/bin/env node
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");

const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));

const ENTRIES = [
  { entry: "background/index.js", out: "background.js" },
  { entry: "popup/popup.js", out: "popup/popup.js" },
  { entry: "editor/annotation.js", out: "editor/annotation.js" },
  { entry: "editor/editor.js", out: "editor/editor.js" },
  { entry: "options/options.js", out: "options/options.js" },
  { entry: "content/extractor.js", out: "content/extractor.js" },
  { entry: "content/highlighter.js", out: "content/highlighter.js" },
];

const STATIC_FILES = [
  "popup/popup.html",
  "popup/popup.css",
  "editor/editor.html",
  "editor/editor.css",
  "options/options.html",
  "options/options.css",
  "ui/theme.css",
  "assets/icon16.png",
  "assets/icon32.png",
  "assets/icon48.png",
  "assets/icon128.png",
  "assets/icon256.png",
];

// A13: locale message catalogs ship as-is (Chrome Firefox both read _locales/).
const LOCALE_FILES = [
  "_locales/zh_CN/messages.json",
  "_locales/en/messages.json",
];
for (const rel of LOCALE_FILES) STATIC_FILES.push(rel);

const BROWSERS = {
  chrome: {
    target: "chrome121",
    extra: "manifest.chrome.extra.json",
    transform(manifest) {
      return manifest;
    },
  },
  firefox: {
    target: "firefox128",
    extra: "manifest.firefox.extra.json",
    transform(manifest) {
      // Firefox MV3 uses an event page (background.scripts). Keep the
      // service_worker key out so AMO does not warn about unsupported keys.
      manifest.background = { scripts: ["background.js"] };
      delete manifest.minimum_chrome_version;
      return manifest;
    },
  },
};

async function buildBrowser(name, config) {
  const outDir = path.join(DIST, name);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(path.join(outDir, "popup"), { recursive: true });
  await mkdir(path.join(outDir, "editor"), { recursive: true });
  await mkdir(path.join(outDir, "options"), { recursive: true });
  await mkdir(path.join(outDir, "content"), { recursive: true });
  await mkdir(path.join(outDir, "assets"), { recursive: true });
  await mkdir(path.join(outDir, "ui"), { recursive: true });

  // Bundle JS entry points.
  for (const { entry, out } of ENTRIES) {
    const outfile = path.join(outDir, out);
    await mkdir(path.dirname(outfile), { recursive: true });
    await build({
      entryPoints: [path.join(SRC, entry)],
      outfile,
      bundle: true,
      format: "iife",
      platform: "browser",
      target: config.target,
      minify: false,
      legalComments: "none",
      logLevel: "warning",
    });
  }

  // Copy static files.
  for (const rel of STATIC_FILES) {
    const from = path.join(SRC, rel);
    if (!existsSync(from)) {
      console.warn(`[build] missing static file: ${rel}`);
      continue;
    }
    const to = path.join(outDir, rel);
    await mkdir(path.dirname(to), { recursive: true });
    await cp(from, to);
  }

  // Build manifest.
  const base = JSON.parse(await readFile(path.join(SRC, "manifest.base.json"), "utf8"));
  const extra = JSON.parse(await readFile(path.join(SRC, config.extra), "utf8"));
  const manifest = config.transform({ ...base, ...extra, version: pkg.version });
  await writeFile(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  // A small build stamp for diagnostics (not exposed to the store UI).
  const files = [];
  for (const { out } of ENTRIES) files.push(out);
  await writeFile(path.join(outDir, "build.json"), `${JSON.stringify({ name, version: pkg.version, builtAt: new Date().toISOString(), entries: files }, null, 2)}\n`, "utf8");

  // Size summary.
  let total = 0;
  for (const rel of [...STATIC_FILES, "manifest.json", ...ENTRIES.map((e) => e.out)]) {
    try {
      total += (await stat(path.join(outDir, rel))).size;
    } catch {
      /* ignore */
    }
  }
  console.log(`[build] ${name}: ${(total / 1024).toFixed(1)} KB -> dist/${name}`);
}

await mkdir(DIST, { recursive: true });
for (const [name, config] of Object.entries(BROWSERS)) {
  await buildBrowser(name, config);
}
console.log("[build] done");
