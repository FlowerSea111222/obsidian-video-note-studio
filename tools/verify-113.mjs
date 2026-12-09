// 真机验证 1.1.13：文章笔记 frontmatter 只留四项 + 点 source 在右侧分栏开阅读视图
const CDP = "http://127.0.0.1:9222";
const URL_ARTICLE = "https://www.ruanyifeng.com/blog/2019/09/curl-reference.html";
const timeoutMs = 240000;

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

  // 清掉旧的测试笔记，保证这次生成的是新格式
  for (const p of ["Clippings/curl 的用法指南.md"]) {
    const f = app.vault.getAbstractFileByPath(p);
    if (f) await app.vault.delete(f);
  }

  const file = await plugin.importLink(${JSON.stringify(URL_ARTICLE)});
  out.path = file && file.path;
  const text = await app.vault.read(file);
  const fm = (text.match(/^---\\n([\\s\\S]*?)\\n---/) || [])[1] || "";
  out.frontmatter = fm;
  out.keys = fm.split("\\n").filter((l) => /^[A-Za-z_][\\w-]*:/.test(l)).map((l) => l.split(":")[0]);

  // 打开笔记，让属性面板渲染出来（等属性面板真的切到这篇笔记再点）
  await app.workspace.getLeaf(false).openFile(file);
  let prop = null;
  for (let i = 0; i < 30; i += 1) {
    await new Promise((r) => setTimeout(r, 300));
    const el = document.querySelector('.metadata-property[data-property-key="source"]');
    if (el && el.textContent.includes("ruanyifeng")) { prop = el; break; }
  }
  out.propFound = !!prop;
  out.propText = prop ? prop.textContent.slice(0, 120) : "";
  const before = app.workspace.getLeavesOfType("vns-player").length;
  out.playerLeavesBefore = before;

  if (prop) {
    const valueEl = prop.querySelector(".metadata-property-value a") || prop.querySelector(".metadata-property-value") || prop;
    valueEl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  }
  await new Promise((r) => setTimeout(r, 6000));

  const leaves = app.workspace.getLeavesOfType("vns-player");
  out.playerLeavesAfter = leaves.length;
  if (leaves.length) {
    const leaf = leaves[0];
    out.viewUrl = leaf.view && leaf.view.link && leaf.view.link.url;
    out.hasReaderBody = !!(leaf.view && leaf.view.containerEl && leaf.view.containerEl.querySelector(".vns-reader-body"));
    const rect = leaf.view && leaf.view.containerEl ? leaf.view.containerEl.getBoundingClientRect() : null;
    out.rect = rect ? { x: Math.round(rect.x), w: Math.round(rect.width), winW: window.innerWidth } : null;
    out.onRightHalf = rect ? rect.x + rect.width / 2 > window.innerWidth / 2 : null;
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
