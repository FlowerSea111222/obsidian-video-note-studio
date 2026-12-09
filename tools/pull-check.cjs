const fs = require("fs"), path = require("path"), crypto = require("crypto"), os = require("os");
const ROOT = process.cwd();
const auth = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".dsh", ".dsh-github-connect", "auth.json"), "utf8"));
const OWNER = "FlowerSea111222", REPO = "obsidian-video-note-studio";
async function api(p) {
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}${p}`, { headers: { Authorization: `Bearer ${auth.token}`, Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error(`${p} -> ${res.status}`);
  return res.json();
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
  const remote = new Map(tree.tree.filter((e) => e.type === "blob").map((e) => [e.path, e.sha]));
  const local = walk(ROOT);
  const localMap = new Map(local.map((f) => [f.rel, blobSha(fs.readFileSync(f.full))]));
  const remoteNewer = [...remote].filter(([p, sha]) => localMap.has(p) && localMap.get(p) !== sha);
  const remoteOnly = [...remote.keys()].filter((p) => !localMap.has(p));
  const localOnly = [...localMap.keys()].filter((p) => !remote.has(p));
  console.log("远端 HEAD:", head.object.sha.slice(0, 8));
  console.log("不同（远端为准）:", remoteNewer.length, remoteNewer.map(([p]) => p).slice(0, 20));
  console.log("仅远端有:", remoteOnly.length, remoteOnly.slice(0, 20));
  console.log("仅本地有:", localOnly.length, localOnly.slice(0, 20));
})();
