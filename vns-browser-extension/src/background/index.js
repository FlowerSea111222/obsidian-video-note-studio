/**
 * Background service worker / event page.
 * Handles action commands, context menus, page extraction, and draft handoff
 * to the full-page clip editor. Cookie capture stays in the popup so the
 * permission prompt and the confirmation UI happen in the same user gesture.
 */
import { api, isRestrictedUrl, getActiveTab, getTab } from "../lib/browser.js";
import { cleanupDrafts, saveDraft, deleteDraft, STORAGE_KEYS } from "../lib/settings.js";

const MENU = {
  clipPage: "vns-clip-page",
  clipSelection: "vns-clip-selection",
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
  } else if (info.menuItemId === MENU.captureCookies) {
    await openPopupWindow(target && target.id, "cookies");
  }
});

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
  return undefined;
});

// Keep the event page warm briefly after install so menus are registered.
ensureMenus();
cleanupDrafts().catch(() => {});
