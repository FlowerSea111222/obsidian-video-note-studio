// 用 GitHub API 建 tag + Release，并上传 Obsidian 需要的三个文件（外加 PDF 引擎包）。
// 用法：node tools/release-github.mjs
import { existsSync, readFileSync, statSync } from "node:fs";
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
const pkgRoot = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
if (pkgRoot.version !== version) throw new Error(`package.json ${pkgRoot.version} 与 manifest.json ${version} 不一致`);
const extPkg = JSON.parse(readFileSync(join(ROOT, "vns-browser-extension", "package.json"), "utf8"));
const releaseVersion = version + "-ext-" + extPkg.version;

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
const lastFiveStart = heads[0] ? heads[0].index : 0;
const lastFiveEnd = heads.length > 5 ? heads[5].index : logText.length;
const lastFive = logText.slice(lastFiveStart, lastFiveEnd).trim();
const body = [
  "把视频 / 网页 / 书变成笔记的 Obsidian 插件。",
  "",
  lastFive,
  "",
  "### 安装",
  "- 下载 `main.js` / `manifest.json` / `styles.css`，装到 `<vault>/.obsidian/plugins/video-note-studio/`",
  "- `pdfjs.pack`（PDF 引擎）与 `hls.light.min.js`（老内核 HLS 退路）在仓库根目录，社区安装时会自动按需下载并做 SHA-256 校验，也可手动放进插件目录",
].join("\n").trim();

// 用法：node tools/release-github.mjs [--sha <提交>] [--skip-ci] [--ci-timeout 分钟]
const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
const skipCi = argv.includes("--skip-ci");
const ciTimeoutMin = Number(argOf("--ci-timeout", "15")) || 15;
const wantSha = argOf("--sha", "");

const head = await api(`/git/ref/heads/main`);
let commitSha = wantSha || head.object.sha;
// /actions/runs?head_sha= 只认完整 40 位 sha，短 sha 会静默返回空列表（门禁就永远等不到）
if (!/^[0-9a-f]{40}$/i.test(commitSha)) {
  const full = await api(`/commits/${commitSha}`);
  commitSha = full.sha;
}
if (wantSha) console.log(`用指定提交发版：${commitSha.slice(0, 8)}（不是 main 头）`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * CI 门禁：等这个提交的 GitHub Actions 跑完，全绿才发 Release。
 *
 * 为什么要有：1.9.5~1.9.9 期间 CI 一直是红的（README 事实块被 CRLF 检出算歪），
 * 但发版脚本照发不误——「CI 红着也能发版」比没有 CI 更糟，会让人习惯性忽略红灯。
 */
async function waitForCI(sha) {
  if (skipCi) { console.log("--skip-ci：跳过 CI 门禁（确定要发就发）"); return; }

  let hasWorkflow;
  try {
    const wf = await api("/actions/workflows");
    hasWorkflow = (wf.total_count || 0) > 0;
  } catch (e) {
    if (/403|404/.test(e.message)) hasWorkflow = false;
    else throw e;
  }
  if (!hasWorkflow) { console.log("仓库没配 GitHub Actions，跳过 CI 门禁"); return; }

  const startedAt = Date.now();
  const deadline = startedAt + ciTimeoutMin * 60 * 1000;
  let told = false;
  while (Date.now() < deadline) {
    const runs = await api(`/actions/runs?head_sha=${sha}&per_page=20`);
    const mine = (runs.workflow_runs || []).filter((r) => r.head_sha === sha);
    if (mine.length) {
      const running = mine.filter((r) => r.status !== "completed");
      if (running.length) {
        if (!told) {
          console.log(`等 CI：${running.map((r) => `#${r.run_number}`).join("、")} 还在跑…`);
          told = true;
        }
        await sleep(12000);
        continue;
      }
      const bad = mine.filter((r) => r.conclusion !== "success" && r.conclusion !== "skipped" && r.conclusion !== "neutral");
      if (bad.length) {
        throw new Error(
          `CI 没过，先修再发：\n` +
            bad.map((r) => `  #${r.run_number} ${r.name} → ${r.conclusion}\n  ${r.html_url}`).join("\n") +
            `\n\n确实要绕过就加 --skip-ci。`,
        );
      }
      console.log(`CI 通过：${mine.map((r) => `#${r.run_number} ${r.name}`).join("、")}`);
      return;
    }
    if (!told) { console.log(`等 CI 启动（提交 ${sha.slice(0, 8)}）…`); told = true; }
    await sleep(8000);
  }
  throw new Error(`等了 ${ciTimeoutMin} 分钟 CI 还没跑完：https://github.com/${OWNER}/${REPO}/actions?query=${sha}`);
}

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

// 0.5) CI 门禁：本次提交的 Actions 必须全绿
await waitForCI(commitSha);

// 1) tag（幂等）
try {
  await api("/git/refs", { method: "POST", body: JSON.stringify({ ref: `refs/tags/${releaseVersion}`, sha: commitSha }) });
  console.log(`tag ${releaseVersion} -> ${commitSha.slice(0, 8)}`);
} catch (e) {
  if (!/422|already exists/i.test(e.message)) throw e;
  console.log(`tag ${releaseVersion} 已存在`);
}

// 2) release（幂等）
let release;
try {
  release = await api(`/releases/tags/${releaseVersion}`);
  console.log(`Release ${releaseVersion} 已存在 (#${release.id})`);
} catch (e) {
  if (!/404/.test(e.message)) throw e;
  release = await api("/releases", {
    method: "POST",
    body: JSON.stringify({ tag_name: releaseVersion, target_commitish: "main", name: releaseVersion, body, draft: false, prerelease: false }),
  });
  console.log(`Release ${releaseVersion} 已创建 (#${release.id})`);
}

// 3) 资产上传（已存在同名资产则跳过）
// 社区目录只认这三个根级资产；pdfjs.pack / hls.light.min.js 留在仓库供手动安装与按需下载，
// 不作为 Release 资产上传（否则复审会报「Release contains extra unsupported files」）。
const ASSETS = [
  ["main.js", "text/javascript"],
  ["manifest.json", "application/json"],
  ["styles.css", "text/css"],
];
const extDist = join(ROOT, "vns-browser-extension", "dist");
for (const [outName, fn] of [
  ["vns-extension-chrome-" + extPkg.version + ".zip", "vns-browser-extension-chrome-" + extPkg.version + ".zip"],
  ["vns-extension-firefox-" + extPkg.version + ".zip", "vns-browser-extension-firefox-" + extPkg.version + ".zip"],
  ["vns-extension-source-" + extPkg.version + ".zip", "vns-browser-extension-source-" + extPkg.version + ".zip"],
]) {
  const f = join(extDist, fn);
  if (existsSync(f)) ASSETS.push([outName, "application/zip", f]);
}
const existing = new Map((release.assets || []).map((a) => [a.name, a]));
const replaceAssets = argv.includes("--replace-assets");
for (const asset of ASSETS) {
  const outName = asset.length > 2 ? asset[0] : asset[0];
  const type = asset[1];
  const path = asset.length > 2 ? asset[2] : join(ROOT, outName);
  const size = statSync(path).size;
  const buf = readFileSync(path);
  const old = existing.get(outName);
  if (old) {
    if (!replaceAssets) { console.log(`  跳过 ${outName}（已存在）`); continue; }
    // Rebuilding the same version: replace the old asset so Obsidian installs
    // the exact bytes that match the pushed source (re-upload after delete).
    if (old.size === size) {
      try {
        const oldRes = await fetch(old.browser_download_url, { redirect: "follow" });
        if (oldRes.ok && Buffer.compare(Buffer.from(await oldRes.arrayBuffer()), buf) === 0) {
          console.log(`  跳过 ${outName}（内容一致）`);
          continue;
        }
      } catch { /* fall through to replace */ }
    }
    await api(`/releases/assets/${old.id}`, { method: "DELETE" });
  }
  const uploaded = await api(`https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(outName)}`, {
    method: "POST",
    headers: { "Content-Type": type, "Content-Length": String(buf.length) },
    body: buf,
  });
  console.log(`  ${old ? "替换" : "上传"} ${outName} (${size} bytes) -> ${uploaded.browser_download_url || "ok"}`);
}

console.log(`\nRelease: https://github.com/${OWNER}/${REPO}/releases/tag/${releaseVersion}`);
