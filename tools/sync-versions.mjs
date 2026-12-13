// 维护 Obsidian 的 versions.json：{ 插件版本: 需要的最低 Obsidian 版本 }
// 用法：node tools/sync-versions.mjs
// 只做本地文件维护（不联网）：把 manifest.json 的当前版本补进去，并按语义版本倒序重排。
// 为什么需要它：Obsidian 用 versions.json 判断「这个插件版本要 Obsidian 多新」，
// 之前靠手改，结果 1.6.5～1.9.9 一共 11 个版本都漏了。
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VERSIONS = join(ROOT, "versions.json");
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
const version = manifest.version;
const minApp = String(manifest.minAppVersion || "1.5.0");

let map = {};
try {
  map = JSON.parse(readFileSync(VERSIONS, "utf8")) || {};
} catch (e) {
  map = {};
  if (e.code !== "ENOENT") throw e;
}

const before = map[version];
map[version] = minApp;

function cmp(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pb[i] - pa[i];
  return 0;
}
const onlySemver = (k) => /^\d+\.\d+\.\d+$/.test(k);
const sorted = {};
for (const k of Object.keys(map).filter(onlySemver).sort(cmp)) sorted[k] = map[k];

writeFileSync(VERSIONS, JSON.stringify(sorted, null, 2) + "\n");
console.log(
  before === minApp
    ? `versions.json 已包含 ${version} → ${minApp}（共 ${Object.keys(sorted).length} 条）`
    : `versions.json 写入 ${version} → ${minApp}（共 ${Object.keys(sorted).length} 条）`,
);
