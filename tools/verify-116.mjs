// 真机验证 1.1.16：模板里写几节，笔记里就出现几节（自定义小节 + 顺序 + 空小节省略）
const CDP = "http://127.0.0.1:9222";
const timeoutMs = 300000;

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
  const old = plugin.settings.promptDeepArticle;

  // 三节：概要 / 我自己的第三节 / 行动清单；模板要求模型按此输出
  plugin.settings.promptDeepArticle = "只输出下面三节，按顺序，不要别的内容：\\n## 概要\\n一句话概括\\n## 我自己的第三节\\n- 自定义小节内容\\n## 行动清单\\n- 做一件小事";
  await plugin.saveSettings();

  try {
    const file = await plugin.importLink("https://www.ruanyifeng.com/blog/2019/09/curl-reference.html");
    const text = await app.vault.read(file);
    out.note = file.path;
    out.headings = text.split("\\n").filter((l) => /^## /.test(l)).map((l) => l.trim());
    out.hasCustom = text.includes("## 我自己的第三节");
    out.hasBody = text.includes("## 正文");
  } catch (e) {
    out.error = String((e && e.message) || e);
  } finally {
    plugin.settings.promptDeepArticle = old;
    await plugin.saveSettings();
    out.restored = plugin.settings.promptDeepArticle === old;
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
