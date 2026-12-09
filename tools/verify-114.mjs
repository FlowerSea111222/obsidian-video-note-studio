// 真机验证 1.1.14：打开文章笔记 → 右侧自动出现阅读视图，且不抢焦点
const CDP = "http://127.0.0.1:9222";
const timeoutMs = 180000;

const targets = await (await fetch(`${CDP}/json`)).json();
const page = targets.find((t) => t.type === "page" && /app:\/\/obsidian/.test(t.url || ""));
if (!page) { console.log("no obsidian page"); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Runtime.enable");

const expr = `(async () => {
  const out = {};
  const plugin = app.plugins.plugins["video-note-studio"];
  out.version = plugin && plugin.manifest.version;
  out.setting = plugin && plugin.settings.autoOpenPlayerOnNote;

  // 先关掉已有的播放器 / 阅读视图，确保这次是从零自动打开
  for (const leaf of app.workspace.getLeavesOfType("vns-player")) leaf.detach();
  out.leavesAfterClose = app.workspace.getLeavesOfType("vns-player").length;

  const file = app.vault.getAbstractFileByPath("Clippings/curl 的用法指南.md");
  if (!file) return { error: "缺少测试笔记 Clippings/curl 的用法指南.md" };
  out.note = file.path;

  await app.workspace.getLeaf(false).openFile(file);
  // 等自动打开 + 抓正文
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 400));
    if (app.workspace.getLeavesOfType("vns-player").length) break;
  }
  await new Promise((r) => setTimeout(r, 3000));

  const leaves = app.workspace.getLeavesOfType("vns-player");
  out.leavesAfterOpen = leaves.length;
  out.activeFile = app.workspace.getActiveFile() && app.workspace.getActiveFile().path;
  if (leaves.length) {
    const v = leaves[0].view;
    out.viewUrl = v && v.link && v.link.url;
    out.hasReaderBody = !!(v && v.containerEl && v.containerEl.querySelector(".vns-reader-body"));
    const rect = v.containerEl.getBoundingClientRect();
    out.rect = { x: Math.round(rect.x), w: Math.round(rect.width), winW: window.innerWidth };
    out.onRightHalf = rect.x + rect.width / 2 > window.innerWidth / 2;
  }
  return out;
})()`;

const timer = setTimeout(() => { console.log("TIMEOUT"); process.exit(1); }, timeoutMs);
const res = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
clearTimeout(timer);
const r = res.result;
if (r && r.exceptionDetails) { console.log("EVAL ERROR:", JSON.stringify(r.exceptionDetails).slice(0, 900)); process.exit(1); }
console.log(JSON.stringify(r.result.value, null, 2));
ws.close();
