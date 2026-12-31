/**
 * Web Highlights — pure "pages" model (shared by the highlighter content script
 * and the side-panel / editor UI). Everything lives in the browser:
 * chrome.storage.local key "vns.highlights.<pageKey>" -> { items: [...] }.
 *
 * A highlight is { id, text, quote, start, end, color, note, url, title, createdAt }.
 *   text   — the highlighted text itself (plain text)
 *   quote  — a short context sentence around the highlight (used by templates)
 *   start/end — character offsets inside the page's plain-text content
 *              (optional; when absent, matching falls back to text search)
 */
(function initHighlights(root) {
  "use strict";
  const HIGHLIGHT_KEY_PREFIX = "vns.highlights.";
  const HIGHLIGHT_COLORS = ["yellow", "green", "blue", "pink", "purple"];
  const MAX_HIGHLIGHTS_PER_PAGE = 500;
  const MAX_HIGHLIGHT_TEXT = 4000;
  const MAX_NOTE_TEXT = 4000;
  const MAX_CONTEXT = 600;

  function cleanText(raw, max = MAX_HIGHLIGHT_TEXT) {
    const s = String(raw == null ? "" : raw)
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return s.length > max ? s.slice(0, max) : s;
  }

  /** Short stable key for a page URL (strip hash + tracking params so reloads map to one page). */
  function pageKeyForUrl(url) {
    let u = String(url || "").trim();
    try {
      const parsed = new URL(u);
      parsed.hash = "";
      for (const p of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "spm", "from", "vd_source", "fbclid", "gclid"]) parsed.searchParams.delete(p);
      u = parsed.href;
    } catch {
      u = u.replace(/#.*$/, "");
    }
    let h = 0x811c9dc5;
    for (let i = 0; i < u.length; i++) {
      h ^= u.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return ((h >>> 0).toString(16).padStart(8, "0")) + "-" + u.length.toString(16);
  }

  function storageKeyForUrl(pageKey) {
    return HIGHLIGHT_KEY_PREFIX + String(pageKey || "");
  }

  /** Normalize one highlight record; returns null when unusable. */
  function normalizeHighlight(raw) {
    if (!raw || typeof raw !== "object") return null;
    const text = cleanText(raw.text, MAX_HIGHLIGHT_TEXT);
    if (!text) return null;
    return {
      id: String(raw.id || "").trim() || "h-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
      text,
      quote: cleanText(raw.quote, MAX_CONTEXT),
      // Optional snippet of surrounding page text used by the highlighter to
      // disambiguate repeated quotes when painting marks.
      ...(typeof raw.pageContext === "string" ? { pageContext: raw.pageContext.slice(0, 400) } : {}),
      start: Number.isFinite(Number(raw.start)) && Number(raw.start) >= 0 ? Math.round(Number(raw.start)) : null,
      end: Number.isFinite(Number(raw.end)) && Number(raw.end) >= 0 ? Math.round(Number(raw.end)) : null,
      color: HIGHLIGHT_COLORS.includes(raw.color) ? raw.color : "yellow",
      note: cleanText(raw.note, MAX_NOTE_TEXT),
      url: String(raw.url || "").trim(),
      title: cleanText(raw.title, 300),
      createdAt: Number(raw.createdAt) || Date.now(),
    };
  }

  function normalizeHighlights(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
      const h = normalizeHighlight(item);
      if (!h || seen.has(h.id)) continue;
      seen.add(h.id);
      out.push(h);
      if (out.length >= MAX_HIGHLIGHTS_PER_PAGE) break;
    }
    out.sort((a, b) => a.createdAt - b.createdAt);
    return out;
  }

  /** Add (or update by id) one highlight; newest duplicate text+range is merged. */
  function addHighlight(list, raw) {
    const h = normalizeHighlight(raw);
    const arr = normalizeHighlights(list);
    if (!h) return arr;
    const dupIdx = arr.findIndex((x) => x.id === h.id || (x.text === h.text && x.start === h.start && x.end === h.end && x.color === h.color));
    if (dupIdx >= 0) {
      arr[dupIdx] = { ...arr[dupIdx], ...h, id: arr[dupIdx].id, createdAt: arr[dupIdx].createdAt || h.createdAt };
      return arr;
    }
    arr.push(h);
    arr.sort((a, b) => a.createdAt - b.createdAt);
    return arr.slice(-MAX_HIGHLIGHTS_PER_PAGE);
  }

  function removeHighlight(list, id) {
    return normalizeHighlights(list).filter((x) => x.id !== id);
  }

  function updateHighlightNote(list, id, note) {
    return normalizeHighlights(list).map((x) => (x.id === id ? { ...x, note: cleanText(note, MAX_NOTE_TEXT) } : x));
  }

  /** Obsidian callouts for a highlight. `==text==` is native Obsidian highlight syntax. */
  function highlightToMarkdown(h, index = 0) {
    if (!h) return "";
    const lines = [`> [!quote] 高亮 ${index + 1}${h.title ? "" : ""}`];
    for (const line of String(h.text || "").split("\n")) lines.push(`> ==${line || " "}==`);
    if (h.note) {
      lines.push(">");
      for (const line of String(h.note).split("\n")) lines.push(`> ${line || " "}`);
    }
    return lines.join("\n");
  }

  /** Markdown list body without the callout header — what `{{highlights}}` renders to. */
  function highlightsToMarkdown(list) {
    return normalizeHighlights(list)
      .map((h) => {
        const parts = [`- ==${h.text.replace(/\n+/g, " ")}==`];
        if (h.quote && h.quote !== h.text) parts.push(`  - 上下文：${h.quote.replace(/\n+/g, " ")}`);
        if (h.note) parts.push(`  - 我的想法：${h.note.replace(/\n+/g, " ")}`);
        return parts.join("\n");
      })
      .join("\n");
  }

  /** Apply highlight markup to a plain-text body: wrap exact occurrences in `==...==`. */
  function applyHighlightsToMarkdown(markdown, list) {
    let out = String(markdown == null ? "" : markdown);
    if (!out) return "";
    const items = normalizeHighlights(list);
    for (const h of items) {
      const plain = h.text.replace(/\n+/g, " ");
      if (!plain) continue;
      // Skip when the rendered markdown already contains this highlighted text.
      if (out.includes("==" + plain + "==")) continue;
      let idx = out.indexOf(plain);
      while (idx >= 0) {
        // Avoid matching inside an existing ==highlight== span or URL.
        const before = out.slice(Math.max(0, idx - 2), idx);
        const after = out.slice(idx + plain.length, idx + plain.length + 2);
        if (before === "==" || after === "==" || /https?:\/\/$/.test(out.slice(Math.max(0, idx - 12), idx))) {
          idx = out.indexOf(plain, idx + plain.length);
          continue;
        }
        out = out.slice(0, idx) + "==" + plain + "==" + out.slice(idx + plain.length);
        idx = out.indexOf(plain, idx + plain.length + 4);
        // Only mark each distinct highlight once.
        break;
      }
    }
    return out;
  }

  /** Build a "Replace with highlights" markdown body (only highlights + optional notes). */
  function buildHighlightsOnlyBody(list, heading = "## 我的高亮") {
    const items = normalizeHighlights(list);
    if (!items.length) return "";
    return heading + "\n\n" + items.map((h, i) => highlightToMarkdown(h, i)).join("\n\n") + "\n";
  }

  /** Find all highlight ranges inside plain text (for anchor offsets on re-open). */
  function locateHighlights(plainText, list) {
    const text = String(plainText || "");
    const out = [];
    for (const h of normalizeHighlights(list)) {
      if (Number.isFinite(h.start) && Number.isFinite(h.end) && h.end > h.start && text.slice(h.start, h.end).trim() === h.text.replace(/\n+/g, " ").trim()) {
        out.push({ ...h, start: h.start, end: h.end });
        continue;
      }
      const needle = h.text.replace(/\n+/g, " ").trim();
      if (!needle) continue;
      const idx = text.indexOf(needle);
      if (idx >= 0) out.push({ ...h, start: idx, end: idx + needle.length });
    }
    return out;
  }

  /** Page-level search/filter of highlights. */
  function filterHighlights(list, query = "", color = "") {
    const terms = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    return normalizeHighlights(list).filter((h) => {
      if (color && h.color !== color) return false;
      if (!terms.length) return true;
      const hay = `${h.text}\n${h.quote}\n${h.note}\n${h.title}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }

  function createExcerpt(plainText, start, end, radius = 60) {
    const t = String(plainText || "");
    const s = Math.max(0, start - radius);
    const e = Math.min(t.length, end + radius);
    return (s > 0 ? "…" : "") + t.slice(s, e).replace(/\s+/g, " ").trim() + (e < t.length ? "…" : "");
  }

  root.vnsHighlights = {
    HIGHLIGHT_KEY_PREFIX, HIGHLIGHT_COLORS, MAX_HIGHLIGHTS_PER_PAGE,
    cleanText, pageKeyForUrl, storageKeyForUrl, normalizeHighlight, normalizeHighlights,
    addHighlight, removeHighlight, updateHighlightNote, highlightToMarkdown, highlightsToMarkdown,
    applyHighlightsToMarkdown, buildHighlightsOnlyBody, locateHighlights, filterHighlights, createExcerpt,
  };
})(typeof window !== "undefined" ? window : globalThis);
