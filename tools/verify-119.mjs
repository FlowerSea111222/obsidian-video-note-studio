// 真机验证 1.1.19：设置页只剩「需要额外下载 / 安装资源」的说明
const CDP = "http://127.0.0.1:9222";
const timeoutMs = 60000;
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
  app.setting.open();
  await new Promise((r) => setTimeout(r, 400));
  app.setting.openTabById("video-note-studio");
  await new Promise((r) => setTimeout(r, 1500));
  const root = document.querySelector(".vns-settings");
  if (!root) return { error: "设置页没渲染出来" };
  const visits = (el) => { let n = el, vis = true; while (n && n !== document.body) { if (n.style && n.style.display === "none") vis = false; n = n.parentElement; } return vis; };
  out.descTotal = root.querySelectorAll(".setting-item-description").length;
  out.descVisible = [...root.querySelectorAll(".setting-item-description")].filter(visits).map((e) => e.textContent.trim().slice(0, 60));
  out.subTotal = root.querySelectorAll(".vns-set-sub-desc").length;
  out.subVisible = [...root.querySelectorAll(".vns-set-sub-desc")].filter(visits).map((e) => e.textContent.trim().slice(0, 60));
  out.secretState = root.querySelectorAll(".vns-secret-state").length;
  app.setting.close();
  return out;
})()`;

const timer = setTimeout(() => { console.log("TIMEOUT"); process.exit(1); }, timeoutMs);
const res = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
clearTimeout(timer);
const r = res.result;
if (r && r.exceptionDetails) { console.log("EVAL ERROR:", JSON.stringify(r.exceptionDetails).slice(0, 900)); process.exit(1); }
console.log(JSON.stringify(r.result.value, null, 2));
ws.close();
