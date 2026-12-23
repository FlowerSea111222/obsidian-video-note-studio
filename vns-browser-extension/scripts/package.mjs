#!/usr/bin/env node
import AdmZip from "adm-zip";
import { readdir, stat, readFile, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));

async function addDir(zip, dir, rel = "") {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const inner = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await addDir(zip, full, inner);
    } else if (entry.isFile()) {
      // build.json is a local diagnostic stamp, not part of the store package.
      if (inner === "build.json") continue;
      zip.addFile(inner, await readFile(full));
    }
  }
}

for (const [name, label] of [["chrome", "chrome"], ["firefox", "firefox"]]) {
  const dir = path.join(DIST, name);
  if (!existsSync(dir)) {
    console.error(`[package] missing dist/${name}; run npm run build first`);
    process.exit(1);
  }
  const zip = new AdmZip();
  await addDir(zip, dir);
  const out = path.join(DIST, `vns-browser-extension-${label}-${pkg.version}.zip`);
  await rm(out, { force: true });
  await writeFile(out, zip.toBuffer());
  const size = (await stat(out)).size;
  console.log(`[package] ${path.basename(out)} (${(size / 1024).toFixed(1)} KB)`);
}
