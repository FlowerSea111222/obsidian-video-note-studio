// 真机验证 1.1.15：视频 / 文章模板两套，文章笔记只吃文章模板（用「要点」里的标记判断，笔记只写要点+正文）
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
  const oldArticle = plugin.settings.promptDeepArticle;
  const oldVideo = plugin.settings.promptDeep;

  plugin.settings.promptDeep = "只输出下面这一节，不要别的内容：\\n## 要点\\n- VIDEO_MARKER_456";
  plugin.settings.promptDeepArticle = "只输出下面这一节，不要别的内容：\\n## 要点\\n- ARTICLE_MARKER_123";
  await plugin.saveSettings();

  try {
    const file = await plugin.importLink("https://www.ruanyifeng.com/blog/2019/09/curl-reference.html");
    const text = await app.vault.read(file);
    out.note = file.path;
    out.usedArticleTemplate = text.includes("ARTICLE_MARKER_123");
    out.usedVideoTemplate = text.includes("VIDEO_MARKER_456");
    out.hasBody = text.includes("\\n## 正文\\n");
  } catch (e) {
    out.error = String((e && e.message) || e);
  } finally {
    plugin.settings.promptDeep = oldVideo;
    plugin.settings.promptDeepArticle = oldArticle;
    await plugin.saveSettings();
    out.restored = plugin.settings.promptDeep === oldVideo && plugin.settings.promptDeepArticle === oldArticle;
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
