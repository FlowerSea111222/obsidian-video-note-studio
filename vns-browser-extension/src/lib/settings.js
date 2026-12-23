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
  // Clipping
  defaultTemplateId: "",
  defaultFolder: "Clippings",
  saveMode: "create", // create | overwrite | append
  openAfterSave: true,
  includeHighlights: true,
  downloadImages: false,
  // AI 生成笔记：通过本机插件调用插件里配置的大模型（提示词、模型、密钥都在插件里）
  aiEnabled: false,
  // Cookie capture UI
  preferLoginCookies: true,
  lastCookieCapture: null, // { siteId, siteLabel, names: string[], at } — metadata only
  // Custom templates
  customTemplates: [],
  // Recent clips metadata
  recentClips: [],
  onboardingSeen: false,
};

export async function getSettings() {
  const raw = await api.storage.local.get(STORAGE_KEYS.settings);
  const stored = raw && raw[STORAGE_KEYS.settings] ? raw[STORAGE_KEYS.settings] : {};
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await api.storage.local.set({ [STORAGE_KEYS.settings]: next });
  return next;
}

export async function resetSettings() {
  await api.storage.local.remove(STORAGE_KEYS.settings);
  return { ...DEFAULT_SETTINGS };
}

export function onSettingsChanged(callback) {
  const listener = (changes, area) => {
    if (area !== "local" || !changes[STORAGE_KEYS.settings]) return;
    callback({ ...DEFAULT_SETTINGS, ...(changes[STORAGE_KEYS.settings].newValue || {}) });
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
    { title: clip.title || "未命名", path: clip.path || "", url: clip.url || "", at: Date.now() },
    ...list.filter((c) => c.path !== clip.path || !clip.path),
  ].slice(0, 12);
  return saveSettings({ recentClips: next });
}

export function customTemplateList(settings) {
  return Array.isArray(settings.customTemplates) ? settings.customTemplates : [];
}

export function builtinIds() {
  return new Set(BUILTIN_TEMPLATES.map((t) => t.id));
}
