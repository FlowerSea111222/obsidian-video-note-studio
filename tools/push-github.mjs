// 把本地插件工程推回 GitHub（本机没有 git，走 Git Data API）。
// 用法：
//   node tools/push-github.mjs                 # 只打印计划，不写远端
//   node tools/push-github.mjs --apply         # 真正提交（若计划里要删除远端文件则中止）
//   node tools/push-github.mjs --apply --allow-delete  # 明确确认要同步删除远端文件
// 删除保护：远端有而本地没有的文件只有在显式加 --allow-delete 时才会删除，避免本地误删/漏文件把仓库删空。
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const OWNER = "FlowerSea111222";
const REPO = "obsidian-video-note-studio";
const BRANCH = "main";
const APPLY = process.argv.includes("--apply");
const ALLOW_DELETE = process.argv.includes("--allow-delete");

const auth = JSON.parse(readFileSync(join(process.env.USERPROFILE || process.env.HOME, ".dsh", ".dsh-github-connect", "auth.json"), "utf8"));
const TOKEN = auth.token;
if (!TOKEN) throw new Error("没有 GitHub token");

const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
async function api(path, init = {}) {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init.headers || {}) },
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* binary or empty */ }
  if (!res.ok) throw new Error(`${init.method || "GET"} ${path} -> ${res.status}: ${String(text).slice(0, 300)}`);
  return json;
}

// .gitignore 里声明的构建产物 / 运行时产物，不进仓库
const SKIP_DIRS = new Set(["node_modules", ".git", "_refs", "_test", "pdfjs", ".vns", ".dsh-pilot", "__pycache__", ".alma-snapshots"]);
// 根目录的 main.js / pdfjs.pack 是**分发产物**，要随发版同步到仓库根（社区目录要求根目录与版本一致；
// 它们不在 .gitignore 里，但历史上被跳过过——现在显式允许）。只跳过 pdfjs-bundle.b64（中间文件）与 .p-pdf 临时脚本。
const SKIP_ROOT = new Set(["pdfjs-bundle.b64"]);
// .tmp- 是本地临时脚本（抓包 / 一次性验证），不进仓库
const SKIP_RE = new RegExp(String.raw`(\.bak(-|$)|\.log$|\.DS_Store$|^\.smoke|\.p-pdf|^\.tmp-|^tools/(verify-|diag-)|^vns-browser-extension/dist/|^vns-browser-extension/docs/screenshots/)`);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(ROOT, full).split(sep).join("/");
    if (statSync(full).isDirectory()) {
      if (SKIP_DIRS.has(name)) continue;
      walk(full, out);
    } else {
      if (SKIP_ROOT.has(rel) || SKIP_RE.test(rel)) continue;
      out.push({ rel, full });
    }
  }
  return out;
}

const blobSha = (buf) => createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");

const head = await api(`/git/ref/heads/${BRANCH}`);
const headSha = head.object.sha;
const baseTree = await api(`/git/trees/${headSha}?recursive=1`);
const remote = new Map((baseTree.tree || []).filter((e) => e.type === "blob").map((e) => [e.path, e.sha]));

const local = walk(ROOT);
const changed = [];
const added = [];
for (const f of local) {
  const buf = readFileSync(f.full);
  const sha = blobSha(buf);
  const rsha = remote.get(f.rel);
  if (!rsha) added.push({ ...f, buf, sha });
  else if (rsha !== sha) changed.push({ ...f, buf, sha });
}
// 本地删掉的已跟踪文件也同步删掉（git push 的语义；否则仓库会一直残留旧脚本）。
// 忽略目录（node_modules/.vns/pdfjs 等）不动；磁盘上仍存在的文件（哪怕被本脚本跳过）也不删。
const deletions = [];
for (const p of remote.keys()) {
  if (p.split("/").some((seg) => SKIP_DIRS.has(seg))) continue;
  if (existsSync(join(ROOT, p))) continue;
  deletions.push(p);
}

console.log(`分支 ${BRANCH} 当前提交 ${headSha.slice(0, 8)}`);
console.log(`本地文件 ${local.length} 个，远端 blob ${remote.size} 个`);
console.log(`改动 ${changed.length} 个：`);
for (const f of changed) console.log(`  M ${f.rel} (${f.buf.length} bytes)`);
console.log(`新增 ${added.length} 个：`);
for (const f of added) console.log(`  A ${f.rel} (${f.buf.length} bytes)`);
if (deletions.length) {
  console.log(`删除 ${deletions.length} 个：`);
  for (const p of deletions) console.log(`  D ${p}`);
}

if (!APPLY) {
  console.log("\n（dry run，未写远端；加 --apply 真正提交）");
  process.exit(0);
}
if (!changed.length && !added.length && !deletions.length) {
  console.log("没有改动，跳过提交");
  process.exit(0);
}
if (deletions.length && !ALLOW_DELETE) {
  console.error(`\n拒绝提交：计划会删除远端 ${deletions.length} 个文件（见上方 D 列表）。`);
  console.error("请确认这些文件确实该删；确认后加 --allow-delete 重新执行：node tools/push-github.mjs --apply --allow-delete");
  process.exit(1);
}

const entries = [];
for (const f of [...changed, ...added]) {
  const blob = await api("/git/blobs", { method: "POST", body: JSON.stringify({ content: f.buf.toString("base64"), encoding: "base64" }) });
  entries.push({ path: f.rel, mode: "100644", type: "blob", sha: blob.sha });
}
for (const p of deletions) entries.push({ path: p, mode: "100644", type: "blob", sha: null });
const tree = await api("/git/trees", { method: "POST", body: JSON.stringify({ base_tree: headSha, tree: entries }) });
const version = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")).version;
// 提交信息按当前版本的更新日志生成，别再手写死（以前那串写死了，会跟着版本漂）
const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const top = new RegExp(`^### ${version.replace(/\./g, "\\.")}[\\s\\S]*?(?=^### )`, "m").exec(readme.slice(readme.indexOf("## 更新日志")));
const bullets = (top ? top[0] : "").split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l.startsWith("> ") || l.startsWith("- "))
  .map((l) => (l.startsWith("> ") ? l.slice(2) : l))
  .slice(0, 8);
const message = [`release: ${version}`, "", ...bullets].join("\n").trim();
const commit = await api("/git/commits", {
  method: "POST",
  body: JSON.stringify({ message, tree: tree.sha, parents: [headSha] }),
});
await api(`/git/refs/heads/${BRANCH}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha, force: false }) });
console.log(`已提交 ${commit.sha.slice(0, 8)} → ${BRANCH}`);
