/**
 * A13: i18n for the extension UI. Chrome/Firefox resolve manifest messages
 * and locale catalogs under src/_locales natively.
 * natively for manifest strings and the browser i18n message API for page text.
 * This module abstracts the safe lookup and applies [data-i18n] attributes;
 * every key lives in src/_locales/{zh_CN,en}/messages.json.
 */
const root = typeof globalThis !== "undefined" ? globalThis : self;

function i18nApi() {
  try {
    return (root.browser && root.browser.i18n) || (root.chrome && root.chrome.i18n) || null;
  } catch { return null; }
}

export function locale() {
  try {
    const api = i18nApi();
    return (api && api.getUILanguage && api.getUILanguage()) || "zh-CN";
  } catch { return "zh-CN"; }
}

/** Look up a message key; returns the key itself when localization is unavailable (tests / unstaged pages). */
export function t(key, fallback) {
  try {
    const api = i18nApi();
    const msg = api && api.getMessage ? api.getMessage(key) : "";
    if (msg) return msg;
  } catch { /* fall through */ }
  return typeof fallback === "string" ? fallback : key;
}

/** Apply [data-i18n="key"] (textContent) and [data-i18n-attr="key:")]
 *  attributes to the first matching elements. Returns count updated. */
export function applyI18n(rootEl) {
  const scope = rootEl || (typeof document !== "undefined" ? document : null);
  if (!scope || typeof scope.querySelectorAll !== "function") return 0;
  let n = 0;
  scope.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const msg = t(key, null);
    if (msg) { el.textContent = msg; n += 1; }
  });
  scope.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    const msg = t(key, null);
    if (msg) { el.setAttribute("title", msg); n += 1; }
  });
  return n;
}
