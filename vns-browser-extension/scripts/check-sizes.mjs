#!/usr/bin/env node
/** C7: release gate — fail when a shipped archive or a source file grows past
 *  a sane budget, so a change cannot silently bloat the extension in a store.
 *  Thresholds are generous; they only catch accidental regressions. */
import { statSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
const BUDGETS = [
  { file: "dist/vns-browser-extension-chrome-" + pkg.version + ".zip", maxBytes: 180 * 1024, label: "chrome zip" },
  { file: "dist/vns-browser-extension-firefox-" + pkg.version + ".zip", maxBytes: 180 * 1024, label: "firefox zip" },
];
const SRC_MAX_LINES = 1600;
let failed = false;
for (const b of BUDGETS) {
  try {
    const n = statSync(path.join(ROOT, b.file)).size;
    const ok = n <= b.maxBytes;
    console.log((ok ? "ok  " : "OVER") + " " + b.label + ": " + n + " B (budget " + b.maxBytes + " B)");
    if (!ok) failed = true;
  } catch { console.log("skip " + b.label + " (not packaged yet: run npm run package)"); }
}
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (e.name.endsWith(".js")) {
      const lines = readFileSync(full, "utf8").split("\n").length;
      if (lines > SRC_MAX_LINES) { console.log("OVER source lines: " + path.relative(ROOT, full) + " (" + lines + ")"); failed = true; }
    }
  }
}
walk(path.join(ROOT, "src"));
if (failed) { console.error("size gate failed"); process.exit(1); }
console.log("size gate passed");
