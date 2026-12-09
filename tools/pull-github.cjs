const fs = require("fs"), path = require("path"), crypto = require("crypto"), os = require("os");
const ROOT = process.cwd();
const auth = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".dsh", ".dsh-github-connect", "auth.json"), "utf8"));
const OWNER = "FlowerSea111222", REPO = "obsidian-video-note-studio", APPLY = process.argv.includes("--apply");
async function api(p, raw) {
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}${p}`, { headers: { Authorization: `Bearer ${auth.token}`, Accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json" } });
  if (!res.ok) throw new Error(`${p} -> ${res.status}`);
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
}
const SKIP_DIRS = new Set(["node_modules", ".git", "_refs", "_test", "pdfjs", ".vns", ".tmp"]);
const SKIP = new Set(["main.js", "pdfjs.pack", "pdfjs-bundle.b64"]);
function walk(dir, out = []) {
  for (const n of fs.readdirSync(dir)) {
    const full = path.join(dir, n), rel = path.relative(ROOT, full).split(path.sep).join("/");
    if (fs.statSync(full).isDirectory()) { if (!SKIP_DIRS.has(n)) walk(full, out); }
    else if (!SKIP.has(rel) && !/(\.bak-|\.log$|\.p-pdf|\.dsh-pilot)/.test(rel)) out.push({ rel, full });
  }
  return out;
}
const blobSha = (b) => crypto.createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
(async () => {
  const head = await api("/git/ref/heads/main");
  const tree = await api(`/git/trees/${head.object.sha}?recursive=1`);
  const remote = tree.tree.filter((e) => e.type === "blob" && !SKIP.has(e.path) && !/^\.smoke/.test(e.path));
  const local = new Map(walk(ROOT).map((f) => [f.rel, blobSha(fs.readFileSync(f.full))]));
  const todo = remote.filter((e) => local.get(e.path) !== e.sha);
  console.log(`远端 ${head.object.sha.slice(0, 8)}，需要更新 ${todo.length} 个文件`);
  for (const e of todo) console.log(`  ${local.has(e.path) ? "M" : "A"} ${e.path}`);
  if (!APPLY) { console.log("\n（dry run；加 --apply 真正写入）"); return; }
  for (const e of todo) {
    const buf = await api(`/git/blobs/${e.sha}`, true);
    const full = path.join(ROOT, e.path);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, buf);
    console.log(`  写入 ${e.path} (${buf.length} bytes)`);
  }
  console.log("拉取完成");
})();
