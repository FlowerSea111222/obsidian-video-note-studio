/**
 * Pure Web-Highlights helpers shared by the highlighter content script and its
 * unit tests. No DOM / WebExtension dependencies: everything here operates on
 * plain records and text strings.
 */
(function initHighlightLocator(root) {
  "use strict";
  const EXCERPT_BEFORE = 40;
  const EXCERPT_AFTER = 40;

  /**
   * Flatten a list of text segments the way the page reader sees them: every
   * segment is joined with a newline. Returns the concatenated text and the
   * (start, end) offset of every segment, used to map a flat match back onto
   * DOM nodes.
   * @param {string[]} segments
   * @returns {{ text: string, starts: number[], ends: number[] }}
   */
  function flattenSegments(segments) {
    const parts = [];
    const starts = [];
    const ends = [];
    let pos = 0;
    for (const raw of segments || []) {
      const s = String(raw == null ? "" : raw);
      starts.push(pos);
      parts.push(s);
      pos += s.length;
      ends.push(pos);
      parts.push("\n");
      pos += 1;
    }
    return { text: parts.join(""), starts, ends };
  }

  /**
   * Normalize a recorded highlight into the shape the locator needs.
   * @param {object} h
   */
  function contextOf(h) {
    const raw = String((h && h.pageContext) || "");
    if (!raw) return { before: "", after: "" };
    try {
      const o = JSON.parse(raw);
      return { before: String(o.before || ""), after: String(o.after || "") };
    } catch { return { before: "", after: "" }; }
  }

  /**
   * Locate a highlight inside a page's flat text.
   * Resolution order: recorded page offsets (verified against text) → exact
   * text search with context scoring → first occurrence fallback. When several
   * identical matches exist the one whose surrounding characters best match
   * the saved context wins, so repeated quotes do not always snap to the first.
   * @param {string} pageText
   * @param {{ text?: string, start?: number, end?: number, pageContext?: string }} h
   * @returns {{ start: number, end: number } | null}
   */
  function locateInText(pageText, h) {
    const text = String(pageText || "");
    const needle = String((h && h.text) || "").replace(/\n+/g, " ").trim();
    if (!needle) return null;
    const ctx = contextOf(h);
    const hasStart = Number.isFinite(h && h.start);
    if (hasStart && text.slice(h.start, h.start + needle.length) === needle) {
      return { start: h.start, end: h.start + needle.length };
    }
    const hits = [];
    let from = 0;
    while (hits.length < 200) {
      const idx = text.indexOf(needle, from);
      if (idx < 0) break;
      hits.push(idx);
      from = idx + 1;
    }
    if (!hits.length) {
      // Whitespace-tolerant fallback for reflowed pages.
      const re = new RegExp(needle.split(/\s+/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
      const m = re.exec(text);
      if (!m) return null;
      return { start: m.index, end: m.index + m[0].length };
    }
    if (hits.length === 1) return { start: hits[0], end: hits[0] + needle.length };
    let best = hits[0];
    let bestScore = -1;
    for (const idx of hits) {
      const before = text.slice(Math.max(0, idx - EXCERPT_BEFORE), idx);
      const after = text.slice(idx + needle.length, idx + needle.length + EXCERPT_AFTER);
      let score = 0;
      if (ctx.before && before.endsWith(ctx.before)) score += 2;
      else if (ctx.before) score += commonSuffix(before, ctx.before);
      if (ctx.after && after.startsWith(ctx.after)) score += 2;
      else if (ctx.after) score += commonPrefix(after, ctx.after);
      if (score > bestScore) { best = idx; bestScore = score; }
    }
    return { start: best, end: best + needle.length };
  }

  function commonSuffix(a, b) {
    let n = 0;
    while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
    return n / Math.max(a.length, b.length, 1);
  }
  function commonPrefix(a, b) {
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
    return n / Math.max(a.length, b.length, 1);
  }

  /**
   * Build the persisted context string around a flat offset.
   * @param {string} pageText
   * @param {number} start
   * @param {number} end
   * @returns {string}
   */
  function buildPageContext(pageText, start, end) {
    const text = String(pageText || "");
    if (!Number.isFinite(start)) return "";
    return JSON.stringify({ before: text.slice(Math.max(0, start - EXCERPT_BEFORE), start), after: text.slice(end, end + EXCERPT_AFTER) });
  }

  root.vnsHighlightLocator = { flattenSegments, locateInText, buildPageContext, contextOf, EXCERPT_BEFORE, EXCERPT_AFTER };
})(typeof window !== "undefined" ? window : globalThis);
