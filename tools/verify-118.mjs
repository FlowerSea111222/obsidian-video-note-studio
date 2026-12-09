// 真机验证 1.1.18：收藏笔记（buildFavNote）不再写 ## 概要，概要仍在面板数据里
const CDP = "http://127.0.0.1:9222";
const timeoutMs = 120000;

const targets = await (await fetch(`${CDP}/json`)).json();
const page = targets.find((t) => t.type === "page" && /app:\/\/obsidian/.test(t.url || ""));
if (!page) { console.log("no obsidian page"); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
await new Promise((r) => ws.addEventListener("open", r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Runtime.enable");

const expr = `(async () => {
  const out = {};
  const plugin = app.plugins.plugins["video-note-studio"];
  out.version = plugin && plugin.manifest.version;
  const summary = "## 概要\\n这是概要OVERVIEW_ONLY\\n\\n## 章节\\n- [00:10] 开头\\n\\n## 要点\\n- 一条要点\\n\\n## 金句\\n> 原话";
  const md = plugin.buildFavNote(
    { id: "7703506018650574121", author: "作者", type: "video", desc: "文案内容" },
    { title: "收藏笔记", summary },
  );
  out.headings = md.split("\\n").filter((l) => /^## /.test(l)).map((l) => l.trim());
  out.hasOverviewInBody = md.includes("## 概要") || md.includes("OVERVIEW_ONLY");
  // 面板数据：同一篇收藏笔记的 .vns/panels 里应该仍有 overview
  const link = { kind: "douyin", id: "7703506018650574121", url: "https://www.douyin.com/video/7703506018650574121" };
  const panel = await plugin.loadPanelData(link);
  out.panelOverview = panel && panel.overview ? String(panel.overview).slice(0, 30) : "(没有面板数据，属正常：这篇可能还没生成过)";
  return out;
})()`;

const timer = setTimeout(() => { console.log("TIMEOUT"); process.exit(1); }, timeoutMs);
const res = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
clearTimeout(timer);
const r = res.result;
if (r && r.exceptionDetails) { console.log("EVAL ERROR:", JSON.stringify(r.exceptionDetails).slice(0, 900)); process.exit(1); }
console.log(JSON.stringify(r.result.value, null, 2));
ws.close();
