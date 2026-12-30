/**
 * Pure helpers for page annotations stored inside clipped notes.
 * Every annotation is a self-contained block with a stable anchor + source link;
 * the same anchor updates the same block instead of duplicating it.
 */
(function (root) {
  function cleanText(raw, max = 4000) {

    return String(raw == null ? "" : raw)

      .replace(/\r\n?/g, "\n")

      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ") // eslint-disable-line no-control-regex -- 剥离批注文本里的控制字符

      .replace(/<!--/g, "&lt;!--")

      .replace(/-->/g, "--&gt;")

      .trim()

      .slice(0, max);

  }

  function excerpt(raw, max = 240) {
    return cleanText(raw, max * 2).replace(/\s+/g, " ").slice(0, max);
  }

  function anchorFor(selection, url, now) {
    let h = 0x811c9dc5;
    const s = String(selection || "").trim() + "\u0000" + String(url || "").trim();
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return "a-" + ("0000000" + h.toString(16)).slice(-8) + "-" + Number(now || Date.now()).toString(36);
  }

  /** Append (or update) one annotation block in markdown. Returns { markdown, appended }. */
  function appendAnnotation(markdown, { anchor, text, sourceText = "", url = "", title = "", path = "", ts = "" } = {}) {
    const src = String(markdown || "");
    const clean = cleanText(text);
    const key = String(anchor || "").trim().slice(0, 80) || anchorFor(sourceText || clean, url, Date.now());
    if (!clean) return { markdown: src, anchor: key, appended: "empty" };
    const when = ts || new Date().toISOString();
    const start = `<!-- vns:annotation:start anchor="${key}"`;
    const endMarker = "<!-- vns:annotation:end -->";
    const label = String(title || "").trim() || String(url || "").trim() || "我的批注";
    const body = clean.split("\n").join("\n> ");
    const quote = excerpt(sourceText);
    const blockInner = ["> " + body];
    if (quote) blockInner.push("> — 摘自：" + quote);
    if (url) blockInner.push("> 来源：[" + label.replace(/\]/g, "\\]") + "](" + String(url).replace(/\s/g, "%20") + "#vns-anchor-" + key + ")");

    const from = src.indexOf(start);
    if (from >= 0) {
      const lineEnd = src.indexOf("-->", from);
      const to = lineEnd >= 0 ? src.indexOf(endMarker, lineEnd) : -1;
      if (to >= 0) {
        const existing = src.slice(from, to + endMarker.length);
        // 同一锚点再次批注：保留已有内容，新内容追加在块内的结束标记之前（与 72-extension-bridge.js 的后端规则一致）。
        const endPos = existing.lastIndexOf(endMarker);
        const inner = ["> " + body];
        if (quote) inner.push("> — 摘自：" + quote);
        const updated = existing.slice(0, endPos).replace(/\s+$/, "") + "\n\n" + inner.join("\n") + "\n" + endMarker;
        return { markdown: src.slice(0, from) + updated + src.slice(to + endMarker.length), anchor: key, appended: "same-block" };
      }
    }
    const block = [
      "",
      `<!-- vns:annotation:start anchor="${key}" path="${path}" ts="${when}" -->`,
      "",
      "> [!quote] 我的批注",
      ...blockInner,
      "",
      endMarker,
      "",
    ].join("\n");
    if (!src.trim()) return { markdown: `# 批注\n${block}`, anchor: key, appended: "new" };
    const heading = /^## 批注\s*$/m.test(src) ? "" : "\n## 批注\n";
    return { markdown: src.trimEnd() + heading + block, anchor: key, appended: "new" };
  }

  /** Read annotation blocks back out of a note. */
  function listAnnotations(markdown) {
    const out = [];
    const src = String(markdown || "");
    const startRe = /<!-- vns:annotation:start anchor="([^"]*)"(?: path="([^"]*)")?(?: ts="([^"]*)")? -->/g;
    const endTag = "<!-- vns:annotation:end -->";
    let m;
    while ((m = startRe.exec(src)) !== null) {
      const to = src.indexOf(endTag, startRe.lastIndex);
      if (to < 0) break;
      const body = src.slice(startRe.lastIndex, to)
        .replace(/^\s*>\s?\[!quote\]\s*我的批注\s*\n?/i, "")
        .replace(/^>\s?/gm, "")
        .trim();
      const quoteAt = body.indexOf("— 摘自：");
      const text = quoteAt >= 0 ? body.slice(0, quoteAt).trim() : body;
      out.push({ anchor: m[1], path: m[2] || "", ts: m[3] || "", text });
      startRe.lastIndex = to + endTag.length;
    }
    return out;
  }

  root.vnsAnnotation = { cleanText, excerpt, anchorFor, appendAnnotation, listAnnotations };
})(typeof window !== "undefined" ? window : globalThis);
