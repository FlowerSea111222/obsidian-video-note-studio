/**
 * Pending page annotations: the editor-local queue of annotations that have
 * not been confirmed by the Obsidian bridge yet. Pure data helpers, unit
 * tested through node:test.
 */
(function initPendingAnnotations(root) {
  "use strict";
  const KEY = "vns.pendingAnnotations";
  const MAX_ITEMS = 100;

  /** Stable identity for a queued annotation (anchor + timestamp + text hash). */
  function pendingKey(entry) {
    if (!entry || typeof entry !== "object") return "";
    const anchor = String(entry.anchor || "").trim();
    const ts = String(entry.ts == null ? "" : entry.ts).trim();
    const text = String(entry.text || "").replace(/\r\n?/g, "\n").trim();
    if (!anchor && !text) return "";
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return anchor + "\u0000" + ts + "\u0000" + h.toString(16);
  }

  /** An annotation belongs to this editor when its draftId matches, or when
   * it targets this note path and carries no draft marker. */
  function matchesPending(entry, notePath, draftKey) {
    if (!entry) return false;
    if (draftKey && entry.draftKey && entry.draftKey === draftKey) return true;
    if (notePath && entry.path === notePath) return true;
    return false;
  }

  function normalizeList(value) {
    return Array.isArray(value) ? value.filter((x) => x && typeof x === "object") : [];
  }

  /** Append, merging entries that describe the same annotation; newest last. */
  function pushPending(list, entry) {
    const arr = normalizeList(list).slice();
    const key = pendingKey(entry);
    if (!key) return arr;
    if (arr.some((item) => pendingKey(item) === key)) return arr;
    arr.push(entry);
    return arr.slice(-MAX_ITEMS);
  }

  /** Remove by content key (never by object identity: storage re-serializes). */
  function removePending(list, entry) {
    const key = pendingKey(entry);
    return normalizeList(list).filter((item) => pendingKey(item) !== key);
  }

  /** A queued item that was confirmed by the bridge on this same save pass. */
  function isConfirmed(entry) {
    return !!(entry && Number(entry.syncedAt) > 0);
  }

  root.vnsPendingAnnotations = { KEY, MAX_ITEMS, pendingKey, matchesPending, normalizeList, pushPending, removePending, isConfirmed };
})(typeof window !== "undefined" ? window : globalThis);
