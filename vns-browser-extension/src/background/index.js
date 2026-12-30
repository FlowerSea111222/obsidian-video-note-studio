/**
 * Background service worker / event page.
 * Handles action commands, context menus, page extraction, and draft handoff
 * to the full-page clip editor. Cookie capture stays in the popup so the
 * permission prompt and the confirmation UI happen in the same user gesture.
 */
import { api, isRestrictedUrl, getActiveTab, getTab } from "../lib/browser.js";
import { cleanupDrafts, saveDraft, deleteDraft, getSettings, addClipHistory } from "../lib/settings.js";
import { allTemplates, pickTemplate, buildContext, renderString, renderBody, buildNote, sanitizeFilename } from "../lib/templates.js";
import { sendClip, generateNote } from "../lib/bridge.js";

const MENU = {
  clipPage: "vns-clip-page",
  clipSelection: "vns-clip-selection",
  clipLink: "vns-clip-link",
  clipImage: "vns-clip-image",
  captureCookies: "vns-capture-cookies",
};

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
    const create = (props) => {
      try {
        api.contextMenus.create(props);
      } catch {
        /* ignore duplicate ids during hot reload */
      }
    };
    create({
      id: MENU.clipPage,
      title: "剪藏当前页面到 Video Note Studio",
      contexts: ["page", "frame", "link", "image"],
    });
    create({
      id: MENU.clipSelection,
      title: "剪藏选中文本到 Video Note Studio",
      contexts: ["selection"],
    });
    create({
      id: MENU.clipLink,
      title: "剪藏此链接为笔记（Video Note Studio）",
      contexts: ["link"],
    });
    create({
      id: MENU.clipImage,
      title: "剪藏此图片为笔记（Video Note Studio）",
      contexts: ["image"],
    });
    create({ id: MENU.captureCookies, title: "抓取本站登录 Cookie…", contexts: ["page", "frame", "action"] });
  } catch (e) {
    console.warn("[vns] context menus failed", e);
  }
}

async function runExtractor(tabId, options) {
  await api.scripting.executeScript({ target: { tabId }, files: ["content/extractor.js"] });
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
  // Always extract the full page plus the current selection. The editor can
  // then switch between "full page" and "selection only" without re-injecting.
  const page = await runExtractor(tab.id, { selectionOnly: false });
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
    await api.windows.create({ url, type: "popup", width: 430, height: 660, focused: true });
  } catch {
    await api.tabs.create({ url });
  }
}

async function safeOpenEditor(tab, selectionOnly) {
  try {
    await openClipEditor(tab, selectionOnly);
  } catch (e) {
    const message = String((e && e.message) || e || "剪藏失败");
    await notify("没有剪藏成功", message);
  }
}

api.runtime.onInstalled.addListener(async (details) => {
  await ensureMenus();
  cleanupDrafts().catch(() => {});
  if (details && details.reason === "install") {
    try {
      await api.tabs.create({ url: api.runtime.getURL("options/options.html?welcome=1") });
    } catch {
      /* ignore */
    }
  }
});

api.runtime.onStartup.addListener(() => {
  ensureMenus();
  cleanupDrafts().catch(() => {});
});

api.contextMenus.onClicked.addListener(async (info, tab) => {
  const target = tab || (await getActiveTab());
  if (info.menuItemId === MENU.clipPage) {
    await safeOpenEditor(target, false);
  } else if (info.menuItemId === MENU.clipSelection) {
    await safeOpenEditor(target, true);
  } else if (info.menuItemId === MENU.clipLink) {
    await safeClipLink(target, info);
  } else if (info.menuItemId === MENU.clipImage) {
    await safeClipImage(target, info);
  } else if (info.menuItemId === MENU.captureCookies) {
    await openPopupWindow(target && target.id, "cookies");
  }
});

/**
 * 右键「剪藏此链接为笔记」：新建一篇草稿，page 内容就是链接本身（标题/URL/正文一行链接），
 * 打开编辑器让用户补全并保存。
 */
async function safeClipLink(tab, info) {
  try {
    const url = String((info && info.linkUrl) || "").trim();
    if (!url) throw new Error("没有链接地址");
    const page = {
      url,
      pageUrl: (tab && tab.url) || url,
      title: String((info && info.linkText) || url).slice(0, 300),
      content: `[${String((info && info.linkText) || url)}](${url})`,
      contentMarkdown: `[${String((info && info.linkText) || url)}](${url})`,
      kind: "article",
      extractedAt: new Date().toISOString(),
    };
    const draft = await saveDraft({
      id: crypto.randomUUID(),
      tabId: tab && tab.id,
      url,
      page,
      selectionOnly: false,
    });
    await api.tabs.create({ url: api.runtime.getURL(`editor/editor.html?draft=${encodeURIComponent(draft.id)}`) });
  } catch (e) {
    await notify("剪藏链接失败", String((e && e.message) || e || "剪藏链接失败"));
  }
}

/** 右键「剪藏此图片为笔记」：草稿里放图片 Markdown，编辑器里可直接保存。 */
async function safeClipImage(tab, info) {
  try {
    const src = String((info && info.srcUrl) || "").trim();
    if (!src) throw new Error("没有图片地址");
    const alt = String((info && info.linkText) || (tab && tab.title) || "图片").slice(0, 120);
    const page = {
      url: (tab && tab.url) || src,
      pageUrl: (tab && tab.url) || src,
      title: alt,
      content: `![${alt}](${src})`,
      contentMarkdown: `![${alt}](${src})`,
      kind: "article",
      extractedAt: new Date().toISOString(),
    };
    const draft = await saveDraft({
      id: crypto.randomUUID(),
      tabId: tab && tab.id,
      url: page.url,
      page,
      selectionOnly: false,
    });
    await api.tabs.create({ url: api.runtime.getURL(`editor/editor.html?draft=${encodeURIComponent(draft.id)}`) });
  } catch (e) {
    await notify("剪藏图片失败", String((e && e.message) || e || "剪藏图片失败"));
  }
}

api.commands.onCommand.addListener(async (command) => {
  const tab = await getActiveTab();
  if (command === "clip-page") {
    await safeOpenEditor(tab, false);
  } else if (command === "capture-cookies") {
    await openPopupWindow(tab && tab.id, "cookies");
  }
});

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return undefined;
  if (message.type === "vns.ping") {
    sendResponse({ ok: true, version: version() });
    return undefined;
  }
  if (message.type === "vns.clipPage") {
    (async () => {
      try {
        const tab = message.tabId != null ? await getTab(message.tabId) : await getActiveTab();
        const draftId = await openClipEditor(tab, !!message.selectionOnly);
        sendResponse({ ok: true, draftId });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e || "剪藏失败") });
      }
    })();
    return true;
  }
  if (message.type === "vns.deleteDraft" && message.draftId) {
    deleteDraft(message.draftId).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === "vns.openPopup") {
    openPopupWindow(message.tabId, message.view || "cookies").then(
      () => sendResponse({ ok: true }),
      (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }),
    );
    return true;
  }
  if (message.type === "vns.clipAllTabs") {
    clipAllTabs(message.tabIds || null, { summarize: !!message.summarize, summaryPrompt: message.summaryPrompt || "" }).then(
      (summary) => sendResponse({ ok: true, ...summary, items: (summary.items || []).map((it) => { const copy = { ...it }; delete copy.content; return copy; }) }),
      (e) => sendResponse({ ok: false, error: String((e && e.message) || e || "批量剪藏失败") }),
    );
    return true;
  }
  if (message.type === "vns.pickElement") {
    pickElementToDraft(message.tabId).then(
      (res) => sendResponse(res),
      (e) => sendResponse({ ok: false, error: String((e && e.message) || e || "选择页面区域失败") }),
    );
    return true;
  }
  return undefined;
});

/** 让用户在页面上点选一个区域，提取它的 Markdown，作为新草稿打开编辑器。 */
async function pickElementToDraft(tabId) {
  const tab = tabId != null ? await getTab(tabId) : await getActiveTab();
  if (!tab || isRestrictedUrl(tab.url)) throw new Error("当前页面不能选择区域（浏览器内部页面 / 本地文件）");
  await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/extractor.js"] });
  const results = await api.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => globalThis.__VNS_EXTRACTOR__ && globalThis.__VNS_EXTRACTOR__.pickElement
      ? globalThis.__VNS_EXTRACTOR__.pickElement()
      : Promise.resolve(null),
  });
  const picked = results && results[0] ? results[0].result : null;
  if (!picked || !picked.markdown) return { ok: false, cancelled: true, error: "没有选中内容" };
  const page = await runExtractor(tab.id, { selectionOnly: false });
  page.content = picked.markdown;
  page.contentMarkdown = picked.markdown;
  if (picked.title) page.title = picked.title;
  page.kind = page.kind || "article";
  const draft = await saveDraft({
    id: crypto.randomUUID(),
    tabId: tab.id,
    url: page.url || tab.url || "",
    page,
    selectionOnly: false,
  });
  await api.tabs.create({ url: api.runtime.getURL(`editor/editor.html?draft=${encodeURIComponent(draft.id)}`) });
  return { ok: true, draftId: draft.id };
}

/**
 * 批量剪藏：把窗口里所有普通网页标签都提取一遍，逐个通过本机插件保存到 Clippings。
 * 没有连接插件时全部跳过并提示（不落本地草稿，避免留一堆垃圾）。
 * 返回 { total, saved, skipped, failed, items:[{title,url,path,error,reason}] }。
 */
async function clipAllTabs(tabIds, options = {}) {
  let tabs = Array.isArray(tabIds) ? tabIds.map((id) => ({ id })) : (await api.tabs.query({ currentWindow: true }));
  const summary = { total: 0, saved: 0, skipped: 0, failed: 0, items: [] };
  if (!tabs.length) throw new Error("当前窗口没有标签页");
  let settings = await getSettings();
  if (!settings.bridgeToken) {
    throw new Error("还没有连接 Video Note Studio 插件：先打开扩展面板输入配对码，再批量剪藏");
  }
  for (const t of tabs) {
    let tab = t && t.id != null ? await getTab(t.id) : null;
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
  // 批量剪藏 + AI 摘要一键流程：已连接插件且模型可用时，为成功后笔记各生成一份简短摘要，写入同目录的「批量摘要」笔记。
  if (options && options.summarize) {
    summary.summary = await summarizeClipBatch(summary.items, settings, options.summaryPrompt || "");
  }
  return summary;
}

/** 为批量剪藏里成功的网页调用插件已配置的大模型生成摘要；失败不影响已保存的剪藏。 */
async function summarizeClipBatch(items, settings, extraPrompt = "") {
  const okItems = (items || []).filter((it) => it.ok && it.content);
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

// Keep the event page warm briefly after install so menus are registered.
ensureMenus();
cleanupDrafts().catch(() => {});
