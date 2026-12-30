#!/usr/bin/env node
/**
 * Source archive for Firefox AMO review (and for handing the extension to a
 * maintainer). It contains everything needed to run `npm install && npm run
 * build`, but excludes node_modules, dist, screenshots and local test output.
 */
import AdmZip from "adm-zip";
import { readdir, readFile, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
const OUT = path.join(ROOT, "dist", `vns-browser-extension-source-${pkg.version}.zip`);

const SKIP_DIRS = new Set(["node_modules", "dist"]);
const SKIP_FILES = new Set([".DS_Store"]);

async function addDir(zip, dir, rel = "") {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const inner = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      // Screenshots are listing assets, not needed to rebuild the extension.
      if (inner === "store/screenshots" || inner === "docs/screenshots") continue;
      await addDir(zip, full, inner);
    } else if (entry.isFile()) {
      if (SKIP_FILES.has(entry.name)) continue;
      // Keep the source archive lean: packaged QA screenshots/results and temp logs are not needed to rebuild.
      if (/^(qa-.*\.(png|json|log)|e2e-.*\.(png|log)|.*\.tmp|.*\.log)$/i.test(inner)) continue;
      if (inner.startsWith("store/") && /\.(png|jpg|jpeg)$/i.test(inner)) continue;
      if (inner.startsWith("docs/") && /\.(png|jpg|jpeg)$/i.test(inner)) continue;
      zip.addFile(inner, await readFile(full));
    }
  }
}

if (!existsSync(path.join(ROOT, "src"))) {
  console.error("[source] missing src/");
  process.exit(1);
}
const zip = new AdmZip();
await addDir(zip, ROOT);
await rm(OUT, { force: true });
await writeFile(OUT, zip.toBuffer());
console.log(`[source] ${path.basename(OUT)}`);
