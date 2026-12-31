/**
 * Local settings. Cookie values are never stored here; only the bridge token,
 * templates, and non-sensitive preferences live in browser.storage.local.
 */
import { api } from "./browser.js";
import { BUILTIN_TEMPLATES } from "./templates.js";

export const STORAGE_KEYS = {
  settings: "vns.settings",
  draftPrefix: "vns.draft.",
  pendingPrefix: "vns.pending.",
};

export const DEFAULT_SETTINGS = {
  schema: 1,
  // Bridge connection (token is obtained from the Obsidian plugin pairing code)
  bridgeToken: "",
  bridgePort: 0,
  bridgeConnectedAt: 0,
  bridgeClientId: "",
  bridgeClient: null, // session info shown by the plugin (name/version/pairedAt); never a credential
  // Clipping
  defaultTemplateId: "",
  defaultFolder: "Clippings",
  saveMode: "create", // create | overwrite | append
  openAfterSave: true,
  includeHighlights: true,
  downloadImages: false,
  // Cookie capture UI
  preferLoginCookies: true,
  lastCookieCapture: null, // { siteId, siteLabel, names: string[], at } — metadata only
  // Custom templates
  customTemplates: [],
  // Recent clips metadata
  recentClips: [],
  onboardingSeen: false,
  // Highlights / reader
  highlightMode: "append", // append ==highlight== into body | replace body with highlights | off
  readerFontSize: "md", // sm | md | lg
};

// Current settings schema version. Older records (written before the field
// existed, or with a non-numeric value) are treated as schema 0 and upgraded by
// filling in missing fields and repairing invalid ones.
export const SETTINGS_SCHEMA = DEFAULT_SETTINGS.schema;
const SAVE_MODES = ["create", "overwrite", "append"];

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value, fallback) {
  return typeof value === "string" ? value : fallback;
}

function flag(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

function counter(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function portNumber(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : 0;
}

/**
 * Merge a stored settings record onto DEFAULT_SETTINGS, keeping unknown keys
 * (e.g. pluginSync written by the options page) but validating every known
 * field. Never throws: anything that is not a plain object yields defaults.
 */
export function normalizeSettings(stored) {
  const src = isPlainObject(stored) ? stored : {};
  const next = { ...DEFAULT_SETTINGS, ...src };
  const schema = Number(src.schema);
  // Missing/legacy schema (0, "abc", undefined) → upgrade to current; a newer
  // schema number written by a future version is kept as-is.
  next.schema = Number.isInteger(schema) && schema >= 1 ? schema : SETTINGS_SCHEMA;
  next.bridgeToken = text(next.bridgeToken, "");
  next.bridgePort = portNumber(next.bridgePort);
  next.bridgeConnectedAt = counter(next.bridgeConnectedAt, 0);
  next.bridgeClientId = text(next.bridgeClientId, "");
  next.bridgeClient = isPlainObject(next.bridgeClient)
    ? { id: text(next.bridgeClient.id, "").slice(0, 120), name: text(next.bridgeClient.name, "").slice(0, 120), version: text(next.bridgeClient.version, "").slice(0, 40), pairedAt: counter(next.bridgeClient.pairedAt, 0) }
    : null;
  next.defaultTemplateId = text(next.defaultTemplateId, "");
  next.defaultFolder = text(next.defaultFolder, "").trim() || DEFAULT_SETTINGS.defaultFolder;
  next.saveMode = SAVE_MODES.includes(next.saveMode) ? next.saveMode : DEFAULT_SETTINGS.saveMode;
  next.openAfterSave = flag(next.openAfterSave, DEFAULT_SETTINGS.openAfterSave);
  next.includeHighlights = flag(next.includeHighlights, DEFAULT_SETTINGS.includeHighlights);
  next.downloadImages = flag(next.downloadImages, DEFAULT_SETTINGS.downloadImages);
  next.preferLoginCookies = flag(next.preferLoginCookies, DEFAULT_SETTINGS.preferLoginCookies);
  next.lastCookieCapture = isPlainObject(next.lastCookieCapture) ? next.lastCookieCapture : null;
  next.customTemplates = Array.isArray(next.customTemplates)
    ? next.customTemplates.filter((t) => isPlainObject(t) && typeof t.id === "string" && t.id)
    : [];
  next.recentClips = Array.isArray(next.recentClips) ? next.recentClips.filter(isPlainObject).slice(0, 12) : [];
  next.onboardingSeen = flag(next.onboardingSeen, DEFAULT_SETTINGS.onboardingSeen);
  next.highlightMode = ["append", "replace", "off"].includes(next.highlightMode) ? next.highlightMode : DEFAULT_SETTINGS.highlightMode;
  next.readerFontSize = ["sm", "md", "lg"].includes(next.readerFontSize) ? next.readerFontSize : DEFAULT_SETTINGS.readerFontSize;
  return next;
}

// 同一页面上下文内的内存缓存：每次输入/渲染不再重复读 storage + normalize。
// storage.onChanged 会同步失效（包括其他上下文写入），因此不会读到过期数据。
let settingsCache = null;
// 测试钩子：清掉进程内缓存（生产代码不调用）。
export function __resetSettingsCacheForTests() { settingsCache = null; }


export async function getSettings() {
  if (settingsCache) return settingsCache;
  const raw = await api.storage.local.get(STORAGE_KEYS.settings);
  settingsCache = normalizeSettings(raw ? raw[STORAGE_KEYS.settings] : null);
  return settingsCache;
}

const SYNC_KEY = "vns.settings.sync";
/** A12: mirror the non-secret, syncable subset (templates + preferences) to
 *  storage.sync so Chrome/Firefox profile sync carries it across devices. */
async function pushSyncSnapshot() {
  try {
    if (!api.storage || !api.storage.sync) return;
    const snap = await exportSettingsSnapshot(false);
    await api.storage.sync.set({ [SYNC_KEY]: snap });
  } catch { /* sync is optional (quota / not signed in) */ }
}

/** A12: pull the synced snapshot on startup (only fills when local has no
 *  custom templates yet, so a local import is never clobbered). */
export async function pullSyncSnapshot() {
  try {
    if (!api.storage || !api.storage.sync) return false;
    const raw = await api.storage.sync.get(SYNC_KEY);
    const snap = raw && raw[SYNC_KEY];
    if (!snap || typeof snap !== "object") return false;
    const current = await getSettings();
    const localHasCustom = Array.isArray(current.customTemplates) && current.customTemplates.length > 0;
    if (localHasCustom) return false;
    await importSettingsSnapshot(snap);
    return true;
  } catch { return false; }
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = normalizeSettings({ ...current, ...(isPlainObject(patch) ? patch : {}) });
  settingsCache = next;
  await api.storage.local.set({ [STORAGE_KEYS.settings]: next });
  // A12: mirror to storage.sync; failures are silent (sync is optional).
  if (typeof api.storage.sync !== "undefined") pushSyncSnapshot().catch(() => {});
  return next;
}

export async function resetSettings() {
  settingsCache = { ...DEFAULT_SETTINGS };
  await api.storage.local.remove(STORAGE_KEYS.settings);
  return { ...DEFAULT_SETTINGS };
}

export function onSettingsChanged(callback) {
  const listener = (changes, area) => {
    if (area !== "local" || !changes[STORAGE_KEYS.settings]) return;
    settingsCache = null;
    callback(normalizeSettings(changes[STORAGE_KEYS.settings].newValue));
  };
  api.storage.onChanged.addListener(listener);
  return () => api.storage.onChanged.removeListener(listener);
}

export async function saveDraft(draft) {
  const id = draft.id || crypto.randomUUID();
  const value = { ...draft, id, createdAt: draft.createdAt || Date.now() };
  await api.storage.local.set({ [`${STORAGE_KEYS.draftPrefix}${id}`]: value });
  return value;
}

export async function getDraft(id) {
  const key = `${STORAGE_KEYS.draftPrefix}${id}`;
  const raw = await api.storage.local.get(key);
  return raw ? raw[key] || null : null;
}

export async function deleteDraft(id) {
  await api.storage.local.remove(`${STORAGE_KEYS.draftPrefix}${id}`);
}

export async function cleanupDrafts(maxAgeMs = 24 * 60 * 60 * 1000) {
  const all = await api.storage.local.get(null);
  const now = Date.now();
  const remove = [];
  for (const [key, value] of Object.entries(all || {})) {
    if (key.startsWith(STORAGE_KEYS.draftPrefix) && value && now - Number(value.createdAt || 0) > maxAgeMs) {
      remove.push(key);
    }
  }
  if (remove.length) await api.storage.local.remove(remove);
  return remove.length;
}

export function addRecentClip(settings, clip) {
  const list = Array.isArray(settings.recentClips) ? settings.recentClips : [];
  const next = [
    { title: clip.title || "未命名", path: clip.path || "", url: clip.url || "", folder: clip.folder || "", excerpt: clip.excerpt || "", updated: !!clip.updated, at: Date.now() },
    ...list.filter((c) => c.path !== clip.path || !clip.path),
  ].slice(0, 12);
  return saveSettings({ recentClips: next });
}

/** Dedicated clip history (up to 100 entries), richer than the 12-item recent list. */
const HISTORY_KEY = "vns.clipHistory";
export const CLIP_HISTORY_LIMIT = 100;

export function normalizeClipHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x) => x && typeof x === "object" && (x.path || x.url || x.title)).map((x) => ({
    title: String(x.title || "未命名"), path: String(x.path || ""), url: String(x.url || ""),
    folder: String(x.folder || ""), excerpt: String(x.excerpt || ""), updated: !!x.updated, at: Number(x.at) || 0,
  })).sort((a, b) => b.at - a.at).slice(0, CLIP_HISTORY_LIMIT);
}

export async function getClipHistory() {
  const stored = await api.storage.local.get(HISTORY_KEY);
  return normalizeClipHistory(stored && stored[HISTORY_KEY]);
}

export async function addClipHistory(clip) {
  const list = await getClipHistory();
  const next = [{
    title: clip.title || "未命名", path: clip.path || "", url: clip.url || "", folder: clip.folder || "",
    excerpt: clip.excerpt || "", updated: !!clip.updated, at: Date.now(),
  }, ...list.filter((c) => !clip.path || c.path !== clip.path)].slice(0, CLIP_HISTORY_LIMIT);
  await api.storage.local.set({ [HISTORY_KEY]: next });
  return next;
}

export async function clearClipHistory() {
  await api.storage.local.set({ [HISTORY_KEY]: [] });
}

/** Filter history by a query against title/path/url/excerpt/folder. All terms must match (AND). */
export function filterClipHistory(list, query = "") {
  const terms = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return list.slice();
  return (list || []).filter((c) => {
    const hay = `${c.title} ${c.path} ${c.url} ${c.excerpt || ""} ${c.folder || ""}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

/** Exportable settings snapshot (templates, defaults, clip options; no tokens/cookies/history unless requested). */
export async function exportSettingsSnapshot(includeHistory = false) {
  const s = await getSettings();
  const snap = {
    app: "vns-browser-extension", version: 1, exportedAt: new Date().toISOString(),
    settings: {
      defaultTemplateId: s.defaultTemplateId, defaultFolder: s.defaultFolder, saveMode: s.saveMode,
      openAfterSave: s.openAfterSave, includeHighlights: s.includeHighlights, downloadImages: s.downloadImages,
      preferLoginCookies: s.preferLoginCookies, customTemplates: s.customTemplates, onboardingSeen: s.onboardingSeen,
      highlightMode: s.highlightMode, readerFontSize: s.readerFontSize,
    },
  };
  if (includeHistory) snap.clipHistory = await getClipHistory();
  return snap;
}

/** Import settings snapshot: merges whitelisted fields only; never imports bridge tokens. Returns count of applied fields. */
export async function importSettingsSnapshot(snapshot) {
  const raw = snapshot && typeof snapshot === "object" && snapshot.settings ? snapshot.settings : snapshot;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("设置文件格式不正确");
  const patch = {};
  for (const k of ["defaultTemplateId", "defaultFolder", "includeHighlights", "downloadImages", "preferLoginCookies", "openAfterSave", "onboardingSeen"]) {
    if (typeof raw[k] === typeof DEFAULT_SETTINGS[k]) patch[k] = raw[k];
  }
  if (SAVE_MODES.includes(raw.saveMode)) patch.saveMode = raw.saveMode;
  for (const k of ["highlightMode", "readerFontSize"]) {
    if (typeof raw[k] === "string" && raw[k] !== DEFAULT_SETTINGS[k]) patch[k] = raw[k];
  }
  if (Array.isArray(raw.customTemplates)) {
    patch.customTemplates = raw.customTemplates.filter((t) => t && typeof t === "object" && typeof t.name === "string").slice(0, 60).map((t) => ({ ...t, builtin: false }));
  }
  let historyImported = 0;
  if (Array.isArray(snapshot && snapshot.clipHistory)) {
    const hist = normalizeClipHistory(snapshot.clipHistory);
    await api.storage.local.set({ [HISTORY_KEY]: hist });
    historyImported = hist.length;
  }
  if (Object.keys(patch).length) await saveSettings(patch);
  return { fields: Object.keys(patch).length, history: historyImported };
}

export function customTemplateList(settings) {
  return Array.isArray(settings.customTemplates) ? settings.customTemplates : [];
}

export function builtinIds() {
  return new Set(BUILTIN_TEMPLATES.map((t) => t.id));
}
