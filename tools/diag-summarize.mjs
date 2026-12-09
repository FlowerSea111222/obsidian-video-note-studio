// 诊断：文章导入时 summarize 收到了什么 opts、模型调用是否成功
const CDP = "http://127.0.0.1:9222";
const targets = await (await fetch(`${CDP}/json`)).json();
const page = targets.find((t) => t.type === "page" && /app:\/\/obsidian/.test(t.url || ""));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
await new Promise((r) => ws.addEventListener("open", r));
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Runtime.enable");

const expr = `(async () => {
  const plugin = app.plugins.plugins["video-note-studio"];
  const out = { version: plugin.manifest.version, hasLlm: plugin.hasLlm(), autoSummarize: plugin.settings.autoSummarize, deepNotes: plugin.settings.deepNotes };
  const caps = [];
  const orig = plugin.summarize.bind(plugin);
  plugin.summarize = async (meta, text, opts) => {
    const rec = { opts: opts || null, textLen: String(text || "").length };
    try {
      const r = await orig(meta, text, opts);
      rec.ok = true; rec.summaryLen = String(r || "").length; rec.head = String(r || "").split("\\n").filter((l) => l.startsWith("##")).slice(0, 6).join(" | ");
      return r;
    } catch (e) {
      rec.ok = false; rec.error = String((e && e.message) || e);
      throw e;
    } finally { caps.push(rec); }
  };
  try {
    const file = await plugin.importLink("https://www.ruanyifeng.com/blog/2019/09/curl-reference.html");
    out.note = file.path;
  } catch (e) { out.importError = String(e && e.message); }
  plugin.summarize = orig;
  out.calls = caps;
  return out;
})()`;

const res = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
const r = res.result;
if (r && r.exceptionDetails) { console.log("EVAL ERROR:", JSON.stringify(r.exceptionDetails).slice(0, 800)); process.exit(1); }
console.log(JSON.stringify(r.result.value, null, 2));
ws.close();
