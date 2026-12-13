// 用 GitHub API 建 tag + Release，并上传 Obsidian 需要的三个文件（外加 PDF 引擎包）。
// 用法：node tools/release-github.mjs
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const OWNER = "FlowerSea111222";
const REPO = "obsidian-video-note-studio";
const auth = JSON.parse(readFileSync(join(process.env.USERPROFILE || process.env.HOME, ".dsh", ".dsh-github-connect", "auth.json"), "utf8"));
const TOKEN = auth.token;

const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
const version = manifest.version;

async function api(url, init = {}) {
  const full = url.startsWith("http") ? url : `${API}${url}`;
  const res = await fetch(full, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init.headers || {}) },
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) throw new Error(`${init.method || "GET"} ${full.replace(API, "")} -> ${res.status}: ${String(text).slice(0, 300)}`);
  return json;
}

// Release 说明：取 README「更新日志」里的最近 5 个版本（README 只保留版本数量上限）
const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const logIdx = readme.indexOf("## 更新日志");
const logText = logIdx >= 0 ? readme.slice(logIdx) : "";
const heads = [...logText.matchAll(/^### /gm)];
const lastFiveStart = heads.length > 5 ? heads[heads.length - 5].index : (heads[0] ? heads[0].index : 0);
const lastFive = logText.slice(lastFiveStart).trim();
const body = [
  "把视频 / 网页 / 书变成笔记的 Obsidian 插件。",
  "",
  lastFive,
  "",
  "### 下载",
  "- `main.js` / `manifest.json` / `styles.css`：装到 `<vault>/.obsidian/plugins/video-note-studio/`",
  "- `pdfjs.pack`：PDF 内置阅读器的引擎包，插件会按 `pdfjsPackUrl` 自动下载，也可手动放插件目录",
  "- `hls.light.min.js`（可选）：老内核播放网盘 HLS 的退路；新版 Obsidian 自带 HLS，不放也能用",
].join("\n").trim();

const head = await api(`/git/ref/heads/main`);
const commitSha = head.object.sha;

// 0) versions.json 必须已经有这个版本，否则 Obsidian 装不上「这个版本要 Obsidian 多新」的信息
{
  let versionsRaw = "";
  try {
    const vj = await api(`/contents/versions.json?ref=main`);
    versionsRaw = Buffer.from(vj.content || "", "base64").toString("utf8");
  } catch (e) {
    if (!/404/.test(e.message)) throw e;
  }
  const versions = versionsRaw ? JSON.parse(versionsRaw) : {};
  if (!(version in versions)) {
    throw new Error(
      `versions.json 里没有 ${version}：先跑 node tools/sync-versions.mjs，再 node tools/push-github.mjs --apply，最后再发 Release`,
    );
  }
}

// 1) tag（幂等）
try {
  await api("/git/refs", { method: "POST", body: JSON.stringify({ ref: `refs/tags/${version}`, sha: commitSha }) });
  console.log(`tag ${version} -> ${commitSha.slice(0, 8)}`);
} catch (e) {
  if (!/422|already exists/i.test(e.message)) throw e;
  console.log(`tag ${version} 已存在`);
}

// 2) release（幂等）
let release = null;
try {
  release = await api(`/releases/tags/${version}`);
  console.log(`Release ${version} 已存在 (#${release.id})`);
} catch (e) {
  if (!/404/.test(e.message)) throw e;
  release = await api("/releases", {
    method: "POST",
    body: JSON.stringify({ tag_name: version, target_commitish: "main", name: version, body, draft: false, prerelease: false }),
  });
  console.log(`Release ${version} 已创建 (#${release.id})`);
}

// 3) 资产上传（已存在同名资产则跳过）
const ASSETS = [
  ["main.js", "text/javascript"],
  ["manifest.json", "application/json"],
  ["styles.css", "text/css"],
  ["pdfjs.pack", "application/octet-stream"],
  ["hls.light.min.js", "text/javascript"],
];
const existing = new Set((release.assets || []).map((a) => a.name));
for (const [name, type] of ASSETS) {
  if (existing.has(name)) { console.log(`  跳过 ${name}（已存在）`); continue; }
  const path = join(ROOT, name);
  const size = statSync(path).size;
  const buf = readFileSync(path);
  const uploaded = await api(`https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { "Content-Type": type, "Content-Length": String(buf.length) },
    body: buf,
  });
  console.log(`  上传 ${name} (${size} bytes) -> ${uploaded.browser_download_url || "ok"}`);
}

console.log(`\nRelease: https://github.com/${OWNER}/${REPO}/releases/tag/${version}`);
