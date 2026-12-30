import test from "node:test";
import assert from "node:assert/strict";

// settings.js reads `chrome.storage.local` through lib/browser.js at import
// time, so install a minimal in-memory storage before importing it.
const store = new Map();
const listeners = [];
globalThis.chrome = {
  storage: {
    local: {
      async get(keys) {
        if (keys == null) return Object.fromEntries(store);
        if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)]));
        if (typeof keys === "string") return store.has(keys) ? { [keys]: store.get(keys) } : {};
        return {};
      },
      async set(items) {
        for (const [key, value] of Object.entries(items)) store.set(key, value);
      },
      async remove(keys) {
        for (const key of Array.isArray(keys) ? keys : [keys]) store.delete(key);
      },
    },
    onChanged: {
      addListener(fn) {
        listeners.push(fn);
      },
      removeListener(fn) {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      },
    },
  },
};

const {
  DEFAULT_SETTINGS,
  SETTINGS_SCHEMA,
  STORAGE_KEYS,
  getSettings,
  saveSettings,
  resetSettings,
  normalizeSettings,
  onSettingsChanged,
  saveDraft,
  getDraft,
  deleteDraft,
  cleanupDrafts,
  addRecentClip,
  customTemplateList,
  addClipHistory,
  getClipHistory,
  clearClipHistory,
  filterClipHistory,
  exportSettingsSnapshot,
  importSettingsSnapshot,
  __resetSettingsCacheForTests,
} = await import("../src/lib/settings.js");

/** Write a raw value under the settings key, bypassing saveSettings and
 *  storage.onChanged (simulates storage written by another context or a
 *  previous version before this page's cache existed). */
function seed(value) {
  store.set(STORAGE_KEYS.settings, value);
}

function invalidate() {
  __resetSettingsCacheForTests();
}

test("empty storage returns the defaults without sharing mutable references", async () => {
  store.clear(); invalidate();
  const s = await getSettings();
  assert.equal(s.schema, SETTINGS_SCHEMA);
  assert.equal(s.defaultFolder, "Clippings");
  assert.equal(s.saveMode, "create");
  assert.equal(s.openAfterSave, true);
  assert.equal(s.includeHighlights, true);
  assert.equal(s.downloadImages, false);
  assert.equal(s.onboardingSeen, false);
  assert.equal(s.bridgeToken, "");
  assert.equal(s.bridgePort, 0);
  assert.deepEqual(s.customTemplates, []);
  assert.deepEqual(s.recentClips, []);
  s.customTemplates.push({ id: "x" });
  s.recentClips.push({ path: "a.md" });
  assert.equal(DEFAULT_SETTINGS.customTemplates.length, 0);
  assert.equal(DEFAULT_SETTINGS.recentClips.length, 0);
});

test("saveSettings merges a patch onto the defaults and persists the result", async () => {
  store.clear(); invalidate();
  const saved = await saveSettings({ defaultFolder: "笔记/剪藏", saveMode: "append" });
  assert.equal(saved.defaultFolder, "笔记/剪藏");
  assert.equal(saved.saveMode, "append");
  assert.equal(saved.includeHighlights, true);
  const persisted = store.get(STORAGE_KEYS.settings);
  assert.equal(persisted.defaultFolder, "笔记/剪藏");
  assert.equal(persisted.saveMode, "append");
  assert.equal(persisted.schema, SETTINGS_SCHEMA);
});

test("saveSettings ignores a malformed patch instead of wiping the record", async () => {
  store.clear(); invalidate();
  await saveSettings({ defaultFolder: "Notes" });
  const after = await saveSettings(null);
  assert.equal(after.defaultFolder, "Notes");
  assert.equal(store.get(STORAGE_KEYS.settings).defaultFolder, "Notes");
});

test("resetSettings removes the stored record and returns fresh defaults", async () => {
  store.clear(); invalidate();
  await saveSettings({ onboardingSeen: true });
  assert.equal(store.has(STORAGE_KEYS.settings), true);
  const reset = await resetSettings();
  assert.equal(store.has(STORAGE_KEYS.settings), false);
  assert.equal(reset.onboardingSeen, false);
});

test("legacy records without a schema migrate to the current schema and keep unknown keys", async () => {
  store.clear(); invalidate();
  // Written by an older build: no `schema` field, plus a pluginSync block the
  // options page added that is not part of DEFAULT_SETTINGS.
  seed({ defaultFolder: "Legacy", pluginSync: { folder: "Legacy", extraFrontmatter: "", autoTags: true } });
  const s = await getSettings();
  assert.equal(s.schema, SETTINGS_SCHEMA);
  assert.equal(s.defaultFolder, "Legacy");
  assert.equal(s.saveMode, "create");
  assert.equal(s.onboardingSeen, false);
  assert.deepEqual(s.pluginSync, { folder: "Legacy", extraFrontmatter: "", autoTags: true });
});

test("a newer schema number written by a future version is preserved", () => {
  assert.equal(normalizeSettings({ schema: 3 }).schema, 3);
  assert.equal(normalizeSettings({ schema: 0 }).schema, SETTINGS_SCHEMA);
  assert.equal(normalizeSettings({ schema: -1 }).schema, SETTINGS_SCHEMA);
});

test("invalid field types fall back to defaults", async () => {
  store.clear(); invalidate();
  seed({
    schema: "not-a-number",
    bridgeToken: 42,
    bridgePort: "27125x",
    bridgeConnectedAt: -5,
    bridgeClientId: 12,
    defaultTemplateId: 7,
    defaultFolder: "   ",
    saveMode: "destroy",
    openAfterSave: "yes",
    includeHighlights: 0,
    downloadImages: "true",
    preferLoginCookies: null,
    lastCookieCapture: "nope",
    customTemplates: { id: "x" },
    recentClips: "lots",
    onboardingSeen: 1,
  });
  const s = await getSettings();
  assert.equal(s.schema, SETTINGS_SCHEMA);
  assert.equal(s.bridgeToken, "");
  assert.equal(s.bridgePort, 0);
  assert.equal(s.bridgeConnectedAt, 0);
  assert.equal(s.bridgeClientId, "");
  assert.equal(s.defaultTemplateId, "");
  assert.equal(s.defaultFolder, "Clippings");
  assert.equal(s.saveMode, "create");
  assert.equal(s.openAfterSave, true);
  assert.equal(s.includeHighlights, true);
  assert.equal(s.downloadImages, false);
  assert.equal(s.preferLoginCookies, true);
  assert.equal(s.lastCookieCapture, null);
  assert.deepEqual(s.customTemplates, []);
  assert.deepEqual(s.recentClips, []);
  assert.equal(s.onboardingSeen, false);
});

test("valid values survive normalization, including false booleans and port bounds", async () => {
  store.clear(); invalidate();
  const tpl = { id: "my-tpl", name: "我的模板" };
  seed({
    schema: 1,
    bridgeToken: "tok",
    bridgePort: 27126,
    bridgeConnectedAt: 1700000000000,
    bridgeClientId: "ext-id",
    defaultTemplateId: "my-tpl",
    defaultFolder: "Notes",
    saveMode: "overwrite",
    openAfterSave: false,
    includeHighlights: false,
    downloadImages: true,
    preferLoginCookies: false,
    lastCookieCapture: { siteId: "youtube", names: ["sessionid"], at: 1 },
    customTemplates: [tpl, { name: "no id" }, { id: "" }, null, "text"],
    recentClips: [{ title: "A", path: "A.md", url: "", at: 1 }, "bad", 5],
    onboardingSeen: true,
  });
  const s = await getSettings();
  assert.equal(s.bridgeToken, "tok");
  assert.equal(s.bridgePort, 27126);
  assert.equal(s.bridgeConnectedAt, 1700000000000);
  assert.equal(s.bridgeClientId, "ext-id");
  assert.equal(s.defaultTemplateId, "my-tpl");
  assert.equal(s.defaultFolder, "Notes");
  assert.equal(s.saveMode, "overwrite");
  assert.equal(s.openAfterSave, false);
  assert.equal(s.includeHighlights, false);
  assert.equal(s.downloadImages, true);
  assert.equal(s.preferLoginCookies, false);
  assert.deepEqual(s.lastCookieCapture, { siteId: "youtube", names: ["sessionid"], at: 1 });
  assert.deepEqual(s.customTemplates, [tpl]);
  assert.deepEqual(s.recentClips, [{ title: "A", path: "A.md", url: "", at: 1 }]);
  assert.equal(s.onboardingSeen, true);
  for (const badPort of [0, -1, 65536, 1.5, "abc", null]) {
    assert.equal(normalizeSettings({ bridgePort: badPort }).bridgePort, 0, `port ${badPort}`);
  }
});

test("garbage stored records yield defaults instead of throwing", async () => {
  for (const bad of [null, [], "oops", 42, true]) {
    store.clear(); invalidate();
    seed(bad);
    const s = await getSettings();
    assert.equal(s.schema, SETTINGS_SCHEMA);
    assert.equal(s.defaultFolder, "Clippings");
    assert.deepEqual(s.customTemplates, []);
  }
  assert.deepEqual(normalizeSettings(undefined), { ...DEFAULT_SETTINGS });
  assert.deepEqual(normalizeSettings("x"), { ...DEFAULT_SETTINGS });
});

test("onSettingsChanged only reacts to local settings changes and normalizes the new value", () => {
  store.clear(); invalidate();
  const seen = [];
  const off = onSettingsChanged((s) => seen.push(s));
  assert.equal(listeners.length, 1);
  const fire = (changes, area) => listeners.slice().forEach((fn) => fn(changes, area));
  fire({ [STORAGE_KEYS.settings]: { newValue: { saveMode: "append" } } }, "sync");
  fire({ "vns.other": { newValue: 1 } }, "local");
  assert.equal(seen.length, 0);
  fire({ [STORAGE_KEYS.settings]: { newValue: { saveMode: "append" } } }, "local");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].saveMode, "append");
  assert.equal(seen[0].defaultFolder, "Clippings");
  fire({ [STORAGE_KEYS.settings]: { newValue: "corrupt" } }, "local");
  assert.equal(seen.length, 2);
  assert.equal(seen[1].saveMode, "create");
  off();
  assert.equal(listeners.length, 0);
});

test("drafts can be saved, read back and deleted", async () => {
  store.clear(); invalidate();
  const saved = await saveDraft({ title: "草稿", markdown: "# 草稿" });
  assert.ok(saved.id);
  assert.ok(saved.createdAt > 0);
  assert.equal(store.has(`${STORAGE_KEYS.draftPrefix}${saved.id}`), true);
  const loaded = await getDraft(saved.id);
  assert.equal(loaded.title, "草稿");
  assert.equal(loaded.markdown, "# 草稿");
  await deleteDraft(saved.id);
  assert.equal(store.has(`${STORAGE_KEYS.draftPrefix}${saved.id}`), false);
});

test("cleanupDrafts removes only expired drafts", async () => {
  store.clear(); invalidate();
  const hour = 60 * 60 * 1000;
  store.set(`${STORAGE_KEYS.draftPrefix}old`, { id: "old", createdAt: Date.now() - 48 * hour });
  store.set(`${STORAGE_KEYS.draftPrefix}fresh`, { id: "fresh", createdAt: Date.now() });
  store.set(`${STORAGE_KEYS.pendingPrefix}keep`, { createdAt: 1 });
  store.set(STORAGE_KEYS.settings, { defaultFolder: "Notes" });
  const removed = await cleanupDrafts();
  assert.equal(removed, 1);
  assert.equal(store.has(`${STORAGE_KEYS.draftPrefix}old`), false);
  assert.equal(store.has(`${STORAGE_KEYS.draftPrefix}fresh`), true);
  assert.equal(store.has(`${STORAGE_KEYS.pendingPrefix}keep`), true);
  assert.equal(store.has(STORAGE_KEYS.settings), true);
});

test("addRecentClip puts the newest clip first, replaces the same path and caps the list", async () => {
  store.clear(); invalidate();
  let s = await addRecentClip(await getSettings(), { title: "A", path: "A.md", url: "https://a" });
  assert.equal(s.recentClips.length, 1);
  assert.equal(s.recentClips[0].title, "A");
  assert.ok(s.recentClips[0].at > 0);
  s = await addRecentClip(s, { title: "B", path: "B.md", url: "https://b" });
  assert.deepEqual(s.recentClips.map((c) => c.title), ["B", "A"]);
  s = await addRecentClip(s, { title: "B2", path: "B.md", url: "https://b" });
  assert.deepEqual(s.recentClips.map((c) => c.title), ["B2", "A"]);
  for (let i = 0; i < 15; i += 1) s = await addRecentClip(s, { title: `N${i}`, path: `N${i}.md` });
  assert.equal(s.recentClips.length, 12);
  assert.equal(s.recentClips[0].title, "N14");
  // A hand-edited record with a non-array recentClips must not crash the call.
  const repaired = await addRecentClip({ ...s, recentClips: "broken" }, { title: "C", path: "C.md" });
  assert.deepEqual(repaired.recentClips.map((c) => c.title), ["C"]);
  assert.deepEqual(customTemplateList({ customTemplates: "nope" }), []);
});


test("clip history stores newest first, dedupes by path, filters by query and exports/imports", async () => {
  await clearClipHistory();
  const a = await addClipHistory({ title: "甲", path: "Clippings/a.md", url: "https://a", folder: "Clippings", excerpt: "讲 Rust 的所有权" });
  assert.equal(a.length, 1);
  const b = await addClipHistory({ title: "乙", path: "Clippings/b.md", url: "https://b", excerpt: "Python 异步" });
  assert.equal(b[0].title, "乙");
  await addClipHistory({ title: "甲更新", path: "Clippings/a.md", url: "https://a", folder: "Clippings", excerpt: "讲 Rust 的所有权，更新" });
  const now = await getClipHistory();
  assert.equal(now.length, 2); assert.equal(now[0].title, "甲更新");
  assert.equal(filterClipHistory(now, "rust").length, 1);
  assert.equal(filterClipHistory(now, "Clippings").length, 2);
  assert.equal(filterClipHistory(now, "乙 clippings").length, 1);
  const snap = await exportSettingsSnapshot(true);
  assert.equal(snap.settings.bridgeToken, undefined);
  assert.equal(snap.clipHistory.length, 2);
  const noHist = await exportSettingsSnapshot(false); assert.equal(noHist.clipHistory, undefined);
  const res = await importSettingsSnapshot({ settings: { defaultFolder: "笔记", saveMode: "append", bridgeToken: "SHOULD_NOT_IMPORT", customTemplates: [{ id: "tpl-x", name: "自定义", body: "x", builtin: true }] }, clipHistory: now });
  assert.ok(res.fields >= 2); assert.equal(res.history, 2);
  const cur = await getSettings(); assert.equal(cur.defaultFolder, "笔记"); assert.equal(cur.saveMode, "append"); assert.equal(cur.bridgeToken, ""); assert.equal(cur.customTemplates.length, 1); assert.equal(cur.customTemplates[0].name, "自定义");
});
