/**
 * Background service worker / event page.
 * Handles action commands, context menus, page extraction, and draft handoff
 * to the full-page clip editor. Cookie capture stays in the popup so the
 * permission prompt and the confirmation UI happen in the same user gesture.
 */
import { api, isRestrictedUrl, getActiveTab, getTab } from "../lib/browser.js";
import { cleanupDrafts, saveDraft, getSettings, addClipHistory } from "../lib/settings.js";
import { allTemplates, pickTemplate, buildContext, renderString, renderBody, buildNote, sanitizeFilename } from "../lib/templates.js";
import { sendClip, generateNote } from "../lib/bridge.js";
import { validateMessage } from "../lib/messages.js";
import { createBatchQueue } from "./batch.js";

const MENU = {
  clipPage: "vns-clip-page",
  clipSelection: "vns-clip-selection",
  clipLink: "vns-clip-link",
  clipImage: "vns-clip-image",
  captureCookies: "vns-capture-cookies",
  copyLinkAsData: "vns-copy-link-data",
  copyImageAsData: "vns-copy-image-data",
  copyLinkAsMarkdown: "vns-copy-link-markdown",
  toggleHighlighter: "vns-toggle-highlighter",
  pasteHighlighter: "vns-paste-highlighter",
};

const PICKER_STATE_KEY = "vns.picker.active";
const BATCH_STATE_KEY = "vns.batch.state";

function version() {
  try {
    return api.runtime.getManifest().version;
  } catch {
    return "0.0.0";
  }
}

async function notify(title, message) {
  try {
    await api.notifications.create(`vns-${Date.now()}`, {
      type: "basic",
      iconUrl: api.runtime.getURL("assets/icon128.png"),
      title: String(title || "Video Note Studio").slice(0, 80),
      message: String(message || "").slice(0, 240),
      priority: 1,
    });
  } catch {
    /* notifications are best-effort */
  }
}

async function ensureMenus() {
  try {
    await new Promise((resolve) => {
      try {
        api.contextMenus.removeAll(() => resolve());
      } catch {
        resolve();
      }
    });
    const create = (opts) => api.contextMenus.create(opts);
    create({ id: MENU.clipPage, title: "剪藏此页面为笔记（Video Note Studio）", contexts: ["page", "action"] });
    create({ id: MENU.clipSelection, title: "只剪藏选区为笔记", contexts: ["selection"] });
    create({ id: MENU.clipLink, title: "剪藏链接文字为笔记", contexts: ["link"] });
    create({ id: MENU.clipImage, title: "剪藏此图片为笔记（Video Note Studio）", contexts: ["image"] });
    create({ id: MENU.toggleHighlighter, title: "开启网页高亮 / 关闭网页高亮", contexts: ["page", "action"] });
    create({ id: MENU.pasteHighlighter, title: "把剪贴板里的文字保存为本页高亮", contexts: ["page", "action"] });
    create({ id: "vns-sep-links", type: "separator", contexts: ["link"] });
    create({ id: MENU.copyLinkAsMarkdown, title: "复制为 Markdown 链接 [标题](URL)", contexts: ["link"] });
    create({ id: MENU.copyLinkAsData, title: "复制链接为内嵌文本（离线可读）", contexts: ["link"] });
    create({ id: "vns-sep-image", type: "separator", contexts: ["image"] });
    create({ id: MENU.copyImageAsData, title: "复制图片为内嵌图片（离线可读）", contexts: ["image"] });
    create({ id: MENU.captureCookies, title: "抓取本站登录 Cookie…", contexts: ["page", "frame", "action"] });
  } catch (e) {
    console.warn("[vns] context menus failed", e);
  }
}

// ---------------------------------------------------------------------------
// B3: the extractor and highlighter are injected once per document. When the
// SPA changes the URL in-place we re-inject (only the extraction path does
// this; normal same-document calls skip all injection round trips).
// ---------------------------------------------------------------------------
const injectedDocs = new Map(); // tabId -> url

async function renderPageUrl(tabId) {
  try {
    const r = await api.scripting.executeScript({
      target: { tabId },
      func: () => String(location.href || ""),
    });
    const v = Array.isArray(r) ? r[0] : null;
    return (v && v.result) || "";
  } catch {
    return "";
  }
}

async function ensureExtractorInjected(tabId) {
  if (injectedDocs.has(tabId)) {
    const nowUrl = await renderPageUrl(tabId);
    if (!nowUrl || nowUrl === injectedDocs.get(tabId)) return;
    // The document navigated (SPA route change): the isolated-world global is gone.
    injectedDocs.delete(tabId);
  }
  await api.scripting.executeScript({ target: { tabId }, files: ["content/extractor.js"] });
  injectedDocs.set(tabId, await renderPageUrl(tabId));
}

async function runExtractor(tabId, options) {
  await ensureExtractorInjected(tabId);
  const results = await api.scripting.executeScript({
    target: { tabId },
    func: (opts) => {
      if (!globalThis.__VNS_EXTRACTOR__) throw new Error("extractor missing");
      return globalThis.__VNS_EXTRACTOR__.extractPage(opts || {});
    },
    args: [options || {}],
  });
  const first = Array.isArray(results) ? results[0] : null;
  if (!first || first.result == null) throw new Error("页面没有返回可剪藏的内容");
  return first.result;
}

async function openClipEditor(tab, selectionOnly = false) {
  if (!tab || tab.id == null) throw new Error("找不到当前标签页");
  if (isRestrictedUrl(tab.url)) {
    throw new Error("浏览器内部页面、扩展商店和本地文件不能剪藏，请切换到普通网页");
  }
  const page = await runExtractor(tab.id, { selectionOnly: false });
  // Attach the page's saved highlights so templates can use {{highlights}}.
  try {
    const hl = await queryHighlights(tab.id, "read");
    if (hl && hl.pageKey) {
      const raw = await api.storage.local.get("vns.highlights." + hl.pageKey);
      const list = Array.isArray(raw && raw["vns.highlights." + hl.pageKey]) ? raw["vns.highlights." + hl.pageKey] : [];
      if (list.length) {
        page.highlightList = list;
        if (page.selectionMarkdown) page.highlights = page.selectionMarkdown;
        else page.highlights = list.map((h) => `- ==${String(h.text || "").replace(/\n+/g, " ")}==${h.note ? " — " + h.note : ""}`).join("\n");
      }
    }
  } catch { /* highlights are optional */ }
  const draft = await saveDraft({
    id: crypto.randomUUID(),
    tabId: tab.id,
    url: page.url || tab.url || "",
    page,
    selectionOnly: !!selectionOnly && !!page.selectionMarkdown,
  });
  await api.tabs.create({ url: api.runtime.getURL(`editor/editor.html?draft=${encodeURIComponent(draft.id)}`) });
  return draft.id;
}

async function openPopupWindow(tabId, view = "cookies") {
  const query = new URLSearchParams();
  query.set("view", view);
  if (tabId != null) query.set("tabId", String(tabId));
  const url = api.runtime.getURL(`popup/popup.html?${query.toString()}`);
  try {
    await api.tabs.create({ url });
  } catch {
    /* ignore */
  }
}

async function safeOpenEditor(tab, selectionOnly = false) {
  try {
    return await openClipEditor(tab, selectionOnly);
  } catch (e) {
    await notify("无法剪藏这个页面", String((e && e.message) || e || "请切换到普通网页后重试"));
    return null;
  }
}

async function safeClipLink(info, tab) {
  try {
    if (!info || !info.linkUrl) return;
    await openClipEditor({ ...tab, url: info.linkUrl }, false);
  } catch (e) {
    await notify("无法剪藏链接", String((e && e.message) || e));
  }
}

// Item-10: images cannot be extracted as HTML, so we fetch them inside the
// extension (with the extension's host permissions, on demand) and write a
// note whose body embeds the image either as an Obsidian local attachment
// path (the plugin downloads it) or as a data URL when the fetch fails.
async function fetchImageAsDataUrl(url, maxBytes = 3 * 1024 * 1024) {
  const res = await fetch(url, { method: "GET", credentials: "omit" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get("content-type") || "image/png";
  const blob = await res.blob();
  if (blob.size > maxBytes) {
    const err = new Error(`图片 ${Math.round(blob.size / 1024)} KB 超过 ${Math.round(maxBytes / 1048576)} MB 上限`);
    err.code = "TOO_LARGE";
    throw err;
  }
  const buf = await blob.arrayBuffer();
  let bin = "";
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return { dataUrl: `data:${type};base64,${btoa(bin)}`, size: blob.size, type };
}

function imageExtFromType(type) {
  const m = /^image\/([a-z0-9.+-]+)/i.exec(String(type || ""));
  const ext = m ? m[1].toLowerCase().replace("jpeg", "jpg").replace("svg+xml", "svg") : "png";
  return ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"].includes(ext) ? ext : "png";
}

async function safeClipImage(info, tab) {
  try {
    const src = info && info.srcUrl;
    if (!src) throw new Error("没有图片地址");
    let dataUrl = "";
    let size = 0;
    if (/^data:image\//i.test(src)) {
      dataUrl = src;
      size = Math.round(src.length * 0.75);
    } else if (/^https?:/i.test(src)) {
      try {
        const got = await fetchImageAsDataUrl(src, 3 * 1024 * 1024);
        dataUrl = got.dataUrl;
        size = got.size;
      } catch { /* 3rd-party hotlink or >3MB: no data URL, the plugin will try to download it */ }
    }
    const title = (tab && (tab.title || "图片剪藏")) || "图片剪藏";
      const body = dataUrl ? `![${title}](${dataUrl})` : `![${title}](${src})`;
    const markdown = `---\nsource: ${src}\n---\n\n# ${title}\n\n${body}\n${size ? `\n<!-- image ${size} bytes -->\n` : ""}`;
      const folder = "Clippings";
    const filename = `${sanitizeFilename(title, "image clip")}-${Date.now()}.md`;
    const res = await sendClip({ title, folder, filename, markdown, sourceUrl: src, mode: "create", open: false });
    await notify("图片剪藏已保存", String((res && res.path) || `${folder}/${filename}`));
    try { await addClipHistory({ title, path: (res && res.path) || "", url: src, folder, excerpt: title.slice(0, 90) }); } catch { /* ignore */ }
  } catch (e) {
    await notify("无法剪藏图片", String((e && e.message) || e));
  }
}

async function safeClipSelection(info, tab) {
  try {
    const text = String((info && (info.selectionText || "")) || "").trim();
    if (!text) return;
    const title = (tab && (tab.title || "选区剪藏")) || "选区剪藏";
    const url = (tab && (tab.url || "")) || "";
    const markdown = `---\nsource: ${url}\n---\n\n# ${title}\n\n> ${text.split("\n").join("\n> ")}\n`;
    const folder = "Clippings";
    const filename = `${sanitizeFilename(title, "selection clip")}-${Date.now()}.md`;
    const res = await sendClip({ title, folder, filename, markdown, sourceUrl: url, mode: "create", open: false });
    await notify("选区剪藏已保存", String((res && res.path) || `${folder}/${filename}`));
    try { await addClipHistory({ title, path: (res && res.path) || "", url, folder, excerpt: text.slice(0, 90) }); } catch { /* ignore */ }
  } catch (e) {
    await notify("无法剪藏选区", String((e && e.message) || e));
  }
}

async function safeCopyText(text, okMessage, errorTitle) {
  try {
    await api.clipboard.writeText(String(text || ""));
    await notify(okMessage, String(text || "").slice(0, 80));
  } catch (e) {
    await notify(errorTitle, String((e && e.message) || e));
  }
}

async function copyLinkData(info, tab) {
  const url = info && info.linkUrl;
  if (!url) return;
  const title = (info.linkText || (tab && tab.title) || "链接").trim();
  const md = `[${title.replace(/[[\]()]/g, "")}](${url})`;
  await safeCopyText(md, "已复制链接为 Markdown", "无法复制链接");
}

async function copyLinkAsData(info) {
  const url = info && info.linkUrl;
  if (!url) return;
  const title = info && info.linkText ? info.linkText : "链接文本";
  if (!/^https?:/i.test(url)) { await safeCopyText(url, "已复制链接", "无法复制"); return; }
  try {
    const res = await fetch(url, { method: "GET", credentials: "omit" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const clean = text.replace(/^\uFEFF/, "");
    const whole = `# ${clean}\n\n来源：${url}\n\n${title}`;
    await safeCopyText(whole.slice(0, 120000), `已复制内嵌文本（${Math.round(whole.length / 1024)} KB）`, "无法读取链接");
  } catch (e) {
    await notify("无法读取链接内容，已改为复制链接", String((e && e.message) || e));
    await safeCopyText(url, "已复制链接", "无法复制链接");
  }
}

async function copyImageAsData(info, tab) {
  const src = info && info.srcUrl;
  if (!src) return;
  if (/^data:image\//i.test(src)) { await safeCopyText(src, "已复制图片数据（内嵌）", "无法复制图片"); return; }
  if (!/^https?:/i.test(src)) { await safeCopyText(src, "已复制图片地址", "无法复制图片"); return; }
  try {
    const got = await fetchImageAsDataUrl(src, 4 * 1024 * 1024);
    const alt = String((tab && tab.title) || "image").replace(/[[\]]/g, "");
    await safeCopyText(`![${alt}](${got.dataUrl})`, `已复制内嵌图片（${Math.round(got.size / 1024)} KB）`, "无法复制图片");
  } catch (e) {
    await notify("无法读取图片内容，已改为复制图片地址", String((e && e.message) || e));
    await safeCopyText(src, "已复制图片地址", "无法复制图片");
  }
}

// ---- Lazy-image extraction (item 5) ---------------------------------------
async function extractImageCandidates(tabId) {
  try {
    const r = await api.scripting.executeScript({
      target: { tabId },
      func: () => {
        const out = [];
        for (const img of document.images || []) {
          const attrs = ["data-src", "data-original", "data-lazy-src", "data-lazyload", "data-actualsrc", "data-echo", "data-url"];
          let src = "";
          for (const a of attrs) { const v = img.getAttribute(a); if (v && !/^(about:|javascript:|data:)/i.test(v.trim())) { src = v.trim(); break; } }
          if (!src && img.currentSrc) src = img.currentSrc;
          if (!src && img.src) src = img.src;
          if (src && /^(https?:|data:image|blob:)/i.test(src)) out.push({ alt: (img.getAttribute("alt") || "").trim(), src });
        }
        return out;
      },
    });
    return (Array.isArray(r) && r[0] && r[0].result) || null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Highlight bridge (content/highlighter.js)
// ---------------------------------------------------------------------------
async function injectHighlighter(tabId) {
  const key = "vns.hlInjected." + tabId;
  const url = await renderPageUrl(tabId);
  const stored = await api.storage.session.get(key).catch(() => null);
  if (stored && stored[key] === url && url) return;
  await api.scripting.executeScript({ target: { tabId }, files: ["content/highlighter.js"] });
  try { await api.storage.session.set({ [key]: url }); } catch { /* ignore */ }
}

async function queryHighlights(tabId, op, extra = {}) {
  try {
    await injectHighlighter(tabId);
    const results = await api.scripting.executeScript({
      target: { tabId },
      func: (msg) => {
        const h = globalThis.__VNS_HIGHLIGHTER__;
        if (!h || !h.onMessage) return { ok: false, error: "highlighter missing" };
        return new Promise((resolve) => {
          try { h.onMessage(msg, {}, resolve); } catch (e) { resolve({ ok: false, error: String((e && e.message) || e) }); }
        });
      },
      args: [{ type: "vns.highlights", op, ...extra }],
    });
    const first = Array.isArray(results) ? results[0] : null;
    return (first && first.result && typeof first.result === "object") ? first.result : { ok: false, error: "页面没有返回高亮数据" };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

async function toggleHighlighterOnTab(tabId) {
  if (!tabId) return { ok: false, error: "没有活动标签页" };
  return queryHighlights(tabId, "toggle");
}

async function pasteHighlighterOnTab(tabId) {
  let text = "";
  try { text = await api.clipboard.readText(); } catch { text = ""; }
  text = String(text || "").trim();
  if (!text) { await notify("剪贴板是空的", "先复制一段文字，再使用「把剪贴板里的文字保存为本页高亮」"); return; }
  const r = await queryHighlights(tabId, "add", { text, color: "yellow", quote: "", note: "" });
  if (r && r.ok) await notify("已保存高亮", text.slice(0, 60));
  else await notify("无法保存高亮", String((r && r.error) || "页面不可用"));
}

/**
 * 批量剪藏：把窗口里所有普通网页标签都提取一遍，逐个通过本机插件保存到 Clippings。
 * 没有连接插件时全部跳过并提示（不落本地草稿，避免留一堆垃圾）。
 * 返回 { total, saved, skipped, failed, items:[{title,url,path,error,reason}] }。
 */
async function clipAllTabs(tabIds, options = {}) {
  const tabs = Array.isArray(tabIds) ? tabIds.map((id) => ({ id })) : (await api.tabs.query({ currentWindow: true }));
  const summary = { total: 0, saved: 0, skipped: 0, failed: 0, items: [] };
  if (!tabs.length) throw new Error("当前窗口没有标签页");
  const settings = await getSettings();
  if (!settings.bridgeToken) {
    throw new Error("还没有连接 Video Note Studio 插件：先打开扩展面板输入配对码，再批量剪藏");
  }
  for (const t of tabs) {
    const tab = t && t.id != null ? await getTab(t.id) : null;
    if (!tab || !tab.url || isRestrictedUrl(tab.url)) {
      summary.skipped += 1;
      continue;
    }
    summary.total += 1;
    try {
      const page = await runExtractor(tab.id, { selectionOnly: false });
      const templates = allTemplates(settings.customTemplates);
      const template = pickTemplate(templates, page.url || tab.url || "", settings.defaultTemplateId, page.kind || "");
      const context = buildContext(page);
      const folder = renderString(template.folder || settings.defaultFolder || "Clippings", context);
      const noteName = sanitizeFilename(renderString(template.noteName || "{{title}}", context) || "未命名剪藏", "未命名剪藏");
      const body = renderBody(template, context, { includeHighlights: settings.includeHighlights !== false });
      const note = buildNote({
        template,
        context,
        tags: "",
        folder,
        noteName,
        bodyOverride: body,
        bodyDirty: true,
      });
      const res = await sendClip({
        ...note,
        mode: settings.saveMode || "create",
        open: false,
      });
      summary.saved += 1;
      const summaryItem = { ok: true, title: page.title || tab.title || "", url: page.url || tab.url || "", path: (res && res.path) || "", content: String(page.content || page.contentMarkdown || "").slice(0, 8000) };
      summary.items.push(summaryItem);
      try { await addClipHistory({ title: page.title || tab.title || "", url: page.url || tab.url || "", path: (res && res.path) || "", folder, excerpt: String(note.body || "").replace(/\s+/g, " ").slice(0, 100), updated: !!(res && res.updated) }); } catch { /* history is best-effort */ }
    } catch (e) {
      summary.failed += 1;
      summary.items.push({ ok: false, title: tab.title || "", url: tab.url || "", error: String((e && e.message) || e || "剪藏失败") });
      if (e && (e.code === "NOT_PAIRED" || e.code === "UNAUTHORIZED")) {
        throw e;
      }
    }
  }
  if (options && options.summarize) {
    summary.summary = await summarizeClipBatch(summary.items, settings, options.summaryPrompt || "");
  }
  return summary;
}

/** 为批量剪藏里成功的网页调用插件已配置的大模型生成摘要；失败不影响已保存的剪藏。 */
async function summarizeClipBatch(items, settings, extraPrompt = "") {
  const okItems = (items || []).filter((it) => (it.ok === true || it.state === "saved") && it.content);
  if (!okItems.length) return { ok: false, skipped: true, reason: "没有可总结的剪藏" };
  const parts = ["请根据下面每篇剪藏的内容各写 2-3 句中文摘要，再给整批一个不超过 3 条的要点总览。每篇用「### 标题」开头，末尾附来源链接。只根据材料，不编造。"];
  if (extraPrompt) parts.push(String(extraPrompt).slice(0, 1000));
  for (const [idx, it] of okItems.entries()) {
    parts.push("", `#### 第 ${idx + 1} 篇：${it.title || "未命名"}`, `来源：${it.url || ""}`, String(it.content || "").slice(0, 3000));
  }
  try {
    const res = await generateNote({ kind: "article", material: parts.join("\n"), title: "批量剪藏摘要", url: "", prompt: "请按上面要求为这批剪藏生成中文摘要。" });
    const markdown = String((res && res.markdown) || "").trim();
    if (!markdown) return { ok: false, reason: "模型没有返回摘要" };
    const folder = settings.defaultFolder || "Clippings";
    const clip = await sendClip({
      title: "批量剪藏摘要", folder: `${folder}/批量摘要`, filename: `批量剪藏摘要-${new Date().toISOString().slice(0, 10)}.md`,
      markdown: `# 批量剪藏摘要\n\n${markdown}\n`, sourceUrl: "vns://batch-summary", mode: "create", open: false,
    });
    if (clip && clip.path) { try { await addClipHistory({ title: "批量剪藏摘要", path: clip.path, url: "vns://batch-summary", folder: `${folder}/批量摘要`, excerpt: markdown.replace(/\s+/g, " ").slice(0, 90) }); } catch { /* ignore */ } }
    return { ok: true, count: okItems.length, path: (clip && clip.path) || "" };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e || "摘要生成失败") };
  }
}

// A6/B9 queue lives in background/batch.js; wire its dependencies here.
const batchQueue = createBatchQueue({
  api, BATCH_STATE_KEY, getSettings, getTab, isRestrictedUrl, runExtractor, queryHighlights,
  allTemplates, pickTemplate, buildContext, renderString, renderBody, buildNote, sanitizeFilename,
  sendClip, addClipHistory, summarizeClipBatch, notify,
  newId: () => crypto.randomUUID(),
});
const BATCH_CONCURRENCY = batchQueue.BATCH_CONCURRENCY;
const startBatchJobs = batchQueue.startBatchJobs;
const getBatchState = batchQueue.getBatchState;
const cancelCurrentBatch = batchQueue.cancelCurrentBatch;
const retryBatchJob = batchQueue.retryBatchJob;

// Keep the event page warm briefly after install so menus are registered.
ensureMenus();
cleanupDrafts().catch(() => {});



if (api.commands && api.commands.onCommand && api.commands.onCommand.addListener) {
  api.commands.onCommand.addListener(async (command, tab) => {
    if (command === "clip-page") {
      const target = tab || (await getActiveTab());
      if (target) await safeOpenEditor(target, false);
      return;
    }
    if (!tab) return;
    if (command === "clip-selection") {
      await safeOpenEditor(tab, true);
      return;
    }
    if (command === "capture-cookies") {
      await openPopupWindow(tab.id, "cookies");
      return;
    }
    if (command === "toggle-highlighter") {
      await toggleHighlighterOnTab(tab.id);
      return;
    }
  });
}

if (api.contextMenus && api.contextMenus.onClicked && api.contextMenus.onClicked.addListener) {
  api.contextMenus.onClicked.addListener(async (info, tab) => {
  const id = info && info.menuItemId;
  if (id === MENU.clipPage) await safeOpenEditor(tab, false);
  else if (id === MENU.clipSelection) await safeClipSelection(info, tab);
  else if (id === MENU.clipLink) await safeClipLink(info, tab);
  else if (id === MENU.clipImage) await safeClipImage(info, tab);
  else if (id === MENU.copyLinkAsMarkdown) await copyLinkData(info, tab);
  else if (id === MENU.copyLinkAsData) await copyLinkAsData(info, tab);
  else if (id === MENU.copyImageAsData) await copyImageAsData(info, tab);
  else if (id === MENU.toggleHighlighter) {
    const res = await toggleHighlighterOnTab(tab && tab.id);
    if (!res || !res.ok) await notify("网页高亮不可用", String((res && res.error) || "请切换到普通网页"));
    else await notify(res.active ? "网页高亮已开启" : "网页高亮已关闭", res.active ? "选中文字即可保存高亮（Ctrl+Alt+H），Ctrl+Alt+L 查看本页列表" : "已关闭当前页的高亮工具栏");
  } else if (id === MENU.pasteHighlighter) {
    await pasteHighlighterOnTab(tab && tab.id);
  }
  });
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;
  const check = validateMessage(msg);
  if (!check.ok) return false;
  const type = msg.type;
  const fromTab = sender && sender.tab && sender.tab.id != null ? sender.tab.id : null;
  const reply = (promise) => {
    promise.then((res) => sendResponse(res)).catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  };
  switch (type) {
    case "vns.clip.open":
      return reply((async () => {
        const tab = fromTab != null ? await getTab(fromTab) : await getActiveTab();
        const id = await openClipEditor(tab, !!msg.selectionOnly);
        return { ok: true, draftId: id };
      })());
    case "vns.clipPage":
      return reply((async () => {
        const tab = msg.tabId != null ? await getTab(msg.tabId) : (fromTab != null ? await getTab(fromTab) : await getActiveTab());
        const id = await openClipEditor(tab, !!msg.selectionOnly);
        return { ok: true, draftId: id };
      })());
    case "vns.clipAllTabs":
      return reply((async () => {
        const tabIds = Array.isArray(msg.tabIds) && msg.tabIds.length ? msg.tabIds : null;
        const summary = await clipAllTabs(tabIds, msg.options || {});
        return summary;
      })());
    case "vns.pickElement":
      return reply((async () => {
        try {
          const _activeTab = fromTab != null ? null : await getActiveTab();
          const tabId = fromTab != null ? fromTab : (_activeTab || {}).id;
          await api.scripting.executeScript({
            target: { tabId },
            func: () => { globalThis.__VNS_PICKER__ = true; if (document.body) document.body.style.cursor = "crosshair"; },
          });
          await api.storage.local.set({ [PICKER_STATE_KEY]: { tabId, at: Date.now() } });
          return { ok: true };
        } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
      })());
    case "vns.clip.link":
      return reply((async () => {
        const tab = fromTab != null ? await getTab(fromTab) : await getActiveTab();
        await safeClipLink({ linkUrl: msg.url }, tab);
        return { ok: true };
      })());
    case "vns.clip.image":
      return reply((async () => {
        const tab = fromTab != null ? await getTab(fromTab) : await getActiveTab();
        await safeClipImage({ srcUrl: msg.src }, tab);
        return { ok: true };
      })());
    case "vns.picker.start": {
      return reply((async () => {
        try {
          const _activeTab = fromTab != null ? null : await getActiveTab();
          const tabId = fromTab != null ? fromTab : (_activeTab || {}).id;
          await api.scripting.executeScript({
            target: { tabId },
            func: () => { globalThis.__VNS_PICKER__ = true; document.body.style.cursor = "crosshair"; },
          });
          await api.storage.local.set({ [PICKER_STATE_KEY]: { tabId, at: Date.now() } });
          return { ok: true };
        } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
      })());
    }
    case "vns.picker.cancel":
      return reply((async () => {
        try {
          const _activeTab = fromTab != null ? null : await getActiveTab();
      const tabId = fromTab != null ? fromTab : (_activeTab || {}).id;
          await api.scripting.executeScript({ target: { tabId }, func: () => { globalThis.__VNS_PICKER__ = false; if (document.body) document.body.style.cursor = ""; } });
          return { ok: true };
        } catch { return { ok: true }; }
      })());
    case "vns.clip.all":
      return reply((async () => {
        const tabIds = Array.isArray(msg.tabIds) ? msg.tabIds : null;
        // B9/A6: always use the concurrent, cancellable batch queue (2 workers,
        // per-job cancel/retry, progress in storage). The popup then polls state.
        return startBatchJobs(tabIds, { summarize: !!msg.summarize, summaryPrompt: msg.summaryPrompt || "" });
      })());
    case "vns.clip.all.state":
      return reply(getBatchState());
    case "vns.clip.all.cancel":
      return reply(cancelCurrentBatch());
    case "vns.clip.all.retry":
      return reply(retryBatchJob(msg.jobId));
    case "vns.highlights.toggle":
      return reply((async () => {
        const _activeTab = fromTab != null ? null : await getActiveTab();
      const tabId = fromTab != null ? fromTab : (_activeTab || {}).id;
        return toggleHighlighterOnTab(tabId);
      })());
    case "vns.highlights.read":
      return reply((async () => {
        const _activeTab = fromTab != null ? null : await getActiveTab();
      const tabId = fromTab != null ? fromTab : (_activeTab || {}).id;
        return queryHighlights(tabId, "read");
      })());
    case "vns.highlights.add":
    case "vns.highlights.delete":
    case "vns.highlights.clear":
    case "vns.highlights.refresh":
    case "vns.highlights.list":
    case "vns.highlights.picker":
      return reply((async () => {
        const _activeTab = fromTab != null ? null : await getActiveTab();
      const tabId = fromTab != null ? fromTab : (_activeTab || {}).id;
        const op = type.split(".").pop();
        return queryHighlights(tabId, op, { text: msg.text || "", color: msg.color || "yellow", quote: msg.quote || "", note: msg.note || "", id: msg.id || "" });
      })());
    case "vns.highlights.paste":
      return reply((async () => {
        const _activeTab = fromTab != null ? null : await getActiveTab();
      const tabId = fromTab != null ? fromTab : (_activeTab || {}).id;
        await pasteHighlighterOnTab(tabId);
        return { ok: true };
      })());
    case "vns.images.candidates": {
      return reply((async () => {
        const _activeTab = fromTab != null ? null : await getActiveTab();
        const tabId = fromTab != null ? fromTab : (_activeTab || {}).id;
        return { ok: true, images: await extractImageCandidates(tabId) };
      })());
    }
    default:
      return false;
  }
});

export const __batch = {
  BATCH_CONCURRENCY,
  clipAllTabs,
  startBatchJobs,
  getBatchState,
  cancelCurrentBatch,
  retryBatchJob,
  summarizeClipBatch,
  imageExtFromType,
  buildContextFor: buildContext,
  version,
  renderPageUrl,
  ensureExtractorInjected,
};
