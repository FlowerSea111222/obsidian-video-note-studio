/**
 * Thin cross-browser WebExtension API layer.
 * Chrome 121+ exposes promise-returning chrome.* APIs; Firefox exposes browser.*.
 * Everything else in the extension imports `api` from here.
 */
const root = typeof globalThis !== "undefined" ? globalThis : self;

export const api = root.browser ?? root.chrome;
export const isFirefox = !!(root.browser && !root.chrome);
export const runtimeId = api?.runtime?.id || "unknown";

export function extensionUrl(path) {
  return api.runtime.getURL(path);
}

export function lastErrorMessage() {
  return api?.runtime?.lastError?.message || "";
}

/** Await a callback-style API call if it returns undefined. */
export function callApi(fn, thisArg, ...args) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      const err = api?.runtime?.lastError;
      if (err) reject(new Error(err.message));
      else resolve(value);
    };
    let ret;
    try {
      ret = fn.apply(thisArg, [...args, done]);
    } catch (e) {
      reject(e);
      return;
    }
    if (ret && typeof ret.then === "function") {
      ret.then((v) => done(v), (e) => {
        if (settled) return;
        settled = true;
        reject(e);
      });
    }
  });
}

/** Open an extension page in a new browser tab. */
export async function openExtensionPage(path) {
  return api.tabs.create({ url: api.runtime.getURL(path) });
}

export async function openOptionsPage(query = "") {
  const url = api.runtime.getURL(`options/options.html${query ? `?${query}` : ""}`);
  try {
    await api.tabs.create({ url });
  } catch {
    if (api.runtime.openOptionsPage) await api.runtime.openOptionsPage();
  }
}

export async function getActiveTab() {
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  return tabs && tabs[0] ? tabs[0] : null;
}

export async function getTab(tabId) {
  if (tabId == null) return null;
  try {
    return await api.tabs.get(Number(tabId));
  } catch {
    return null;
  }
}

export function isWebUrl(url) {
  return /^https?:\/\//i.test(String(url || ""));
}

export function isRestrictedUrl(url) {
  const u = String(url || "");
  return !u || /^(chrome|edge|about|brave|opera|vivaldi|view-source|moz-extension|chrome-extension|devtools|file):/i.test(u) ||
    /^https?:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|addons\.mozilla\.org)/i.test(u);
}
