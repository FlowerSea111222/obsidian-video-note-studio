(() => {
  // src/lib/markdown.js
  var SKIP_TAGS = /* @__PURE__ */ new Set([
    "script",
    "style",
    "noscript",
    "template",
    "svg",
    "canvas",
    "iframe",
    "video",
    "audio",
    "form",
    "button",
    "input",
    "select",
    "textarea",
    "nav",
    "footer",
    "aside",
    "dialog",
    "menu"
  ]);
  var BLOCK_TAGS = /* @__PURE__ */ new Set([
    "p",
    "div",
    "section",
    "article",
    "main",
    "header",
    "figure",
    "figcaption",
    "details",
    "summary",
    "dl",
    "dt",
    "dd",
    "center",
    "address",
    "fieldset"
  ]);
  var INLINE_TAGS = /* @__PURE__ */ new Set([
    "a",
    "span",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "del",
    "strike",
    "mark",
    "code",
    "kbd",
    "small",
    "big",
    "abbr",
    "cite",
    "q",
    "time",
    "label",
    "sup",
    "sub",
    "font",
    "bdi",
    "bdo",
    "data",
    "ins"
  ]);
  function absUrl(raw, base) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^(data|javascript|vbscript):/i.test(s)) return "";
    if (/^(mailto:|tel:)/i.test(s)) return s;
    try {
      const u = new URL(s, base || void 0);
      if (!/^https?:$/i.test(u.protocol)) return "";
      return u.href;
    } catch {
      return "";
    }
  }
  function escapeMarkdownText(text) {
    return String(text == null ? "" : text).replace(/\\/g, "\\\\").replace(/([`*_[\]<>#~+\-])/g, "\\$1");
  }
  function escapeTableCell(text) {
    return String(text || "").replace(/\|/g, "\\|").replace(/\n+/g, " ").trim();
  }
  function fenceFor(text) {
    let max = 0;
    const runs = String(text).match(/`+/g) || [];
    for (const r of runs) max = Math.max(max, r.length);
    return "`".repeat(Math.max(3, max + 1));
  }
  function codeLanguage(el) {
    const cls = `${el.getAttribute("class") || ""} ${el.querySelector?.("code")?.getAttribute("class") || ""}`;
    const m = cls.match(/(?:language|lang|highlight-source)-([a-z0-9_+#.-]+)/i);
    if (m) return m[1].toLowerCase().replace(/[^a-z0-9_+#.-]/g, "");
    return "";
  }
  function imageSource(img, base) {
    const attrs = [
      "currentSrc",
      "src",
      "data-src",
      "data-original",
      "data-lazy-src",
      "data-actualsrc",
      "data-url",
      "data-echo"
    ];
    for (const a of attrs) {
      const raw = a === "currentSrc" ? img.currentSrc : img.getAttribute(a);
      const url = absUrl(raw, base);
      if (url) return url;
    }
    const srcset = img.getAttribute("srcset") || img.getAttribute("data-srcset") || "";
    if (srcset) {
      const first = srcset.split(",")[0].trim().split(/\s+/)[0];
      return absUrl(first, base);
    }
    return "";
  }
  function isHidden(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute("hidden")) return true;
    if (el.getAttribute("aria-hidden") === "true") return true;
    const style = el.getAttribute("style") || "";
    if (/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(style)) return true;
    return false;
  }
  function htmlToMarkdown(root, options = {}) {
    if (!root) return "";
    const base = options.baseUrl || root.baseURI || root.ownerDocument?.baseURI || "";
    const doc = root.ownerDocument || (root.nodeType === 9 ? root : null);
    function children(node, ctx, skipLists = false) {
      let out = "";
      const kids = node.childNodes || [];
      for (const child of kids) {
        if (skipLists && child.nodeType === 1 && (child.tagName === "UL" || child.tagName === "OL")) continue;
        out += render(child, ctx);
      }
      return out;
    }
    function inline(node) {
      return children(node, { inline: true }).replace(/\s+/g, " ").trim();
    }
    function list(el, depth) {
      const ordered = el.tagName === "OL";
      const start = ordered ? Number(el.getAttribute("start") || 1) || 1 : 1;
      const items = [...el.children || []].filter((c) => c.tagName === "LI");
      const lines = [];
      items.forEach((li, idx) => {
        const nested = [];
        for (const c of li.children || []) {
          if (c.tagName === "UL" || c.tagName === "OL") nested.push(c);
        }
        const body = children(li, { inline: false, listDepth: depth + 1 }, true).replace(/\n{3,}/g, "\n\n").trim();
        const marker = ordered ? `${start + idx}. ` : "- ";
        const indent = "  ".repeat(depth) + " ".repeat(marker.length);
        const bodyLines = body ? body.split("\n") : [""];
        let block = `${"  ".repeat(depth)}${marker}${bodyLines[0]}`;
        for (const line of bodyLines.slice(1)) {
          block += `
${line.trim() ? indent + line : ""}`;
        }
        for (const sub of nested) {
          const subText = list(sub, depth + 1);
          if (subText) block += `
${subText}`;
        }
        lines.push(block);
      });
      return `

${lines.join("\n")}

`;
    }
    function table(el) {
      const rows = [];
      const trs = [...el.querySelectorAll("tr")];
      for (const tr of trs) {
        const cells = [...tr.children || []].filter((c) => c.tagName === "TH" || c.tagName === "TD");
        if (!cells.length) continue;
        rows.push(cells.map((c) => escapeTableCell(inline(c))));
      }
      if (!rows.length) return "";
      const width = Math.max(...rows.map((r) => r.length));
      const norm = rows.map((r) => [...r, ...Array(Math.max(0, width - r.length)).fill("")]);
      const header = norm[0];
      const body = norm.slice(1);
      const line = (cells) => `| ${cells.join(" | ")} |`;
      const sep = `| ${Array(width).fill("---").join(" | ")} |`;
      return `

${line(header)}
${sep}${body.length ? `
${body.map(line).join("\n")}` : ""}

`;
    }
    function render(node, ctx = {}) {
      if (!node) return "";
      if (node.nodeType === 3) {
        let text = node.nodeValue || "";
        if (!text) return "";
        if (ctx.inline) return escapeMarkdownText(text.replace(/\s+/g, " "));
        return escapeMarkdownText(text.replace(/\s+/g, " "));
      }
      if (node.nodeType !== 1) return "";
      const tag = node.tagName.toLowerCase();
      if (SKIP_TAGS.has(tag)) return "";
      if (isHidden(node)) return "";
      if (node.getAttribute("role") === "navigation" || node.getAttribute("role") === "banner") return "";
      if (tag === "br") return "\n";
      if (tag === "hr") return "\n\n---\n\n";
      if (tag === "img") {
        const src = imageSource(node, base);
        if (!src) return "";
        const alt = escapeMarkdownText(node.getAttribute("alt") || "").replace(/[[\]]/g, "");
        return `![${alt}](${src.replace(/\)/g, "%29")})`;
      }
      if (tag === "a") {
        const href = absUrl(node.getAttribute("href"), base);
        const text = inline(node);
        if (!href) return text;
        if (!text) return `<${href}>`;
        return `[${text}](${href.replace(/\)/g, "%29")})`;
      }
      if (tag === "code") {
        if (ctx.inBlockCode) return node.textContent || "";
        const text = node.textContent || "";
        if (!text) return "";
        const ticks = "`".repeat(Math.max(1, (text.match(/`+/g) || []).reduce((m, r) => Math.max(m, r.length), 0) + 1));
        const pad = /^`|`$/.test(text) ? " " : "";
        return `${ticks}${pad}${text}${pad}${ticks}`;
      }
      if (tag === "pre") {
        const text = (node.textContent || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
        if (!text.trim()) return "";
        const lang = codeLanguage(node);
        const fence = fenceFor(text);
        return `

${fence}${lang}
${text}
${fence}

`;
      }
      if (tag === "blockquote") {
        const inner2 = children(node, { inline: false }).trim();
        if (!inner2) return "";
        const quoted = inner2.split("\n").map((line) => line.trim() ? `> ${line}` : ">").join("\n");
        return `

${quoted}

`;
      }
      if (tag === "ul" || tag === "ol") return list(node, ctx.listDepth || 0);
      if (tag === "table") return table(node);
      if (tag === "figure") {
        const parts = [];
        for (const child of node.children || []) {
          const md2 = render(child, { inline: false }).trim();
          if (md2) parts.push(md2);
        }
        const caption = node.querySelector?.("figcaption");
        let text = parts.join("\n\n");
        if (caption && !parts.some((p) => p.includes(caption.textContent.trim()))) {
          const cap = inline(caption);
          if (cap) text += `

*${cap}*`;
        }
        return `

${text}

`;
      }
      if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        const text = inline(node);
        if (!text) return "";
        return `

${"#".repeat(level)} ${text}

`;
      }
      if (tag === "p") {
        const text = children(node, { inline: true }).replace(/\s+/g, " ").trim();
        if (!text) return "";
        return `

${text}

`;
      }
      if (tag === "strong" || tag === "b") {
        const text = inline(node);
        return text ? `**${text}**` : "";
      }
      if (tag === "em" || tag === "i") {
        const text = inline(node);
        return text ? `*${text}*` : "";
      }
      if (tag === "del" || tag === "s" || tag === "strike") {
        const text = inline(node);
        return text ? `~~${text}~~` : "";
      }
      if (tag === "mark") {
        const text = inline(node);
        return text ? `==${text}==` : "";
      }
      if (tag === "kbd") {
        const text = node.textContent || "";
        return text ? `\`${text}\`` : "";
      }
      if (tag === "sup") {
        const text = inline(node);
        return text ? `^${text}^` : "";
      }
      if (tag === "sub") {
        const text = inline(node);
        return text ? `~${text}~` : "";
      }
      if (tag === "li") {
        const text = children(node, { inline: false }, true).trim();
        return text ? `

- ${text}

` : "";
      }
      if (BLOCK_TAGS.has(tag)) {
        const inner2 = children(node, { inline: false });
        return inner2 ? `

${inner2}

` : "";
      }
      if (INLINE_TAGS.has(tag)) {
        return children(node, { inline: true });
      }
      const inner = children(node, ctx);
      return inner;
    }
    let md = render(root, { inline: false });
    if (root && root.nodeType === 1 && INLINE_TAGS.has(root.tagName.toLowerCase())) {
      md = inline(root);
    }
    md = md.replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
    return md;
  }

  // src/content/extractor.js
  var MAX_CONTENT_CHARS = 18e4;
  var MAX_SELECTION_CHARS = 2e4;
  function meta(selector) {
    const el = document.querySelector(selector);
    return el ? String(el.getAttribute("content") || el.getAttribute("href") || "").trim() : "";
  }
  function firstText(selectors, limit = 300) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const text = String(el.textContent || "").replace(/\s+/g, " ").trim();
      if (text) return text.slice(0, limit);
    }
    return "";
  }
  function absolute(raw, base) {
    const s = String(raw || "").trim();
    if (!s) return "";
    try {
      return new URL(s, base || document.baseURI).href;
    } catch {
      return "";
    }
  }
  function parseJsonLd() {
    const out = [];
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      const raw = script.textContent || "";
      if (!raw.trim() || raw.length > 2e5) continue;
      try {
        const parsed = JSON.parse(raw);
        const push = (v) => {
          if (!v) return;
          if (Array.isArray(v)) v.forEach(push);
          else if (typeof v === "object") {
            out.push(v);
            if (v["@graph"]) push(v["@graph"]);
          }
        };
        push(parsed);
      } catch {
      }
    }
    return out;
  }
  function jsonLdValue(objs, keys) {
    for (const obj of objs) {
      for (const key of keys) {
        const v = obj[key];
        if (typeof v === "string" && v.trim()) return v.trim();
        if (v && typeof v === "object") {
          if (typeof v.name === "string" && v.name.trim()) return v.name.trim();
          if (Array.isArray(v) && v.length) {
            const first = v[0];
            if (typeof first === "string") return first;
            if (first && typeof first.url === "string") return first.url;
            if (first && typeof first.name === "string") return first.name;
          }
        }
      }
    }
    return "";
  }
  function countWords(text) {
    const s = String(text || "");
    const cjk = (s.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
    const latin = (s.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, " ").match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
    return cjk + latin;
  }
  function cleanClone(root, title) {
    const clone = root.cloneNode(true);
    const removeSelectors = [
      "script",
      "style",
      "noscript",
      "template",
      "svg",
      "canvas",
      "iframe",
      "video",
      "audio",
      "form",
      "button",
      "input",
      "select",
      "textarea",
      "nav",
      "footer",
      "aside",
      "dialog",
      "menu",
      "[hidden]",
      '[aria-hidden="true"]',
      '[role="navigation"]',
      '[role="banner"]',
      '[role="complementary"]',
      ".advertisement",
      ".advertising",
      ".ads",
      ".ad",
      '[class*="advert"]',
      ".share",
      ".share-buttons",
      ".social-share",
      ".related",
      ".recommend",
      ".recommended",
      ".comments",
      "#comments",
      ".comment-list",
      ".newsletter",
      ".subscribe",
      ".popup",
      ".modal",
      ".cookie-banner",
      ".breadcrumb",
      ".breadcrumbs",
      ".pagination",
      ".pager",
      ".sidebar",
      ".site-header",
      ".site-footer"
    ];
    try {
      clone.querySelectorAll(removeSelectors.join(",")).forEach((el) => el.remove());
    } catch {
    }
    clone.querySelectorAll("[style]").forEach((el) => {
      const style = el.getAttribute("style") || "";
      if (/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(style)) el.remove();
    });
    const firstHeading = clone.querySelector("h1");
    if (firstHeading && title && firstHeading.textContent.replace(/\s+/g, " ").trim().toLowerCase() === title.toLowerCase()) {
      firstHeading.remove();
    }
    return clone;
  }
  function pickContentRoot() {
    const isNoise = (el) => {
      const tag = el.tagName;
      if (["NAV", "HEADER", "FOOTER", "ASIDE", "FORM"].includes(tag)) return true;
      const role = el.getAttribute("role") || "";
      if (["navigation", "banner", "complementary", "contentinfo"].includes(role)) return true;
      return false;
    };
    const scores = /* @__PURE__ */ new Map();
    const add = (el, score) => {
      if (!el || el.nodeType !== 1 || isNoise(el)) return;
      scores.set(el, (scores.get(el) || 0) + score);
    };
    const blocks = document.querySelectorAll("p, pre, blockquote, li, td, dd");
    for (const el of blocks) {
      if (isNoise(el)) continue;
      const text = String(el.textContent || "").replace(/\s+/g, " ").trim();
      if (text.length < 20) continue;
      const commas = (text.match(/[,，。；;、]/g) || []).length;
      const score = 1 + commas + Math.min(4, text.length / 120);
      add(el.parentElement, score);
      add(el.parentElement?.parentElement, score / 2);
    }
    for (const el of document.querySelectorAll("article, main, [role='main']")) {
      add(el, 8);
    }
    for (const el of document.querySelectorAll("[class], [id]")) {
      const sig = `${el.getAttribute("class") || ""} ${el.getAttribute("id") || ""}`.toLowerCase();
      if (/(article|content|post|entry|markdown|prose|rich_media|js_content|story|main)/.test(sig)) add(el, 4);
      if (/(comment|share|sidebar|footer|header|nav|advert|recommend|related)/.test(sig)) add(el, -6);
    }
    let best = null;
    let bestScore = 0;
    for (const [el, score] of scores) {
      const textLen = String(el.textContent || "").trim().length;
      if (textLen < 120) continue;
      if (el === document.body || el === document.documentElement) continue;
      if (score > bestScore) {
        best = el;
        bestScore = score;
      }
    }
    if (best) return best;
    return document.querySelector("article, main, [role='main']") || document.body;
  }
  function selectionInfo() {
    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return { text: "", markdown: "" };
    const text = String(sel.toString() || "").replace(/\s+/g, " ").trim().slice(0, MAX_SELECTION_CHARS);
    if (!text) return { text: "", markdown: "" };
    let markdown = "";
    try {
      const range = sel.getRangeAt(0);
      const holder = document.createElement("div");
      holder.appendChild(range.cloneContents());
      markdown = htmlToMarkdown(holder, { baseUrl: document.baseURI }).slice(0, MAX_SELECTION_CHARS);
    } catch {
      markdown = "";
    }
    if (!markdown) markdown = text;
    return { text, markdown };
  }
  function detectPageKind(ld, canonical) {
    const ldTypes = [];
    const collectTypes = (v) => {
      if (!v) return;
      if (Array.isArray(v)) {
        v.forEach(collectTypes);
        return;
      }
      if (typeof v !== "object") return;
      const t = v["@type"];
      if (typeof t === "string") ldTypes.push(t);
      else if (Array.isArray(t)) t.forEach((x) => typeof x === "string" && ldTypes.push(x));
      if (v["@graph"]) collectTypes(v["@graph"]);
      if (v.video) collectTypes(v.video);
    };
    collectTypes(ld);
    if (ldTypes.some((t) => /video/i.test(t))) return "video";
    const ogType = String(meta('meta[property="og:type"]') || "").toLowerCase();
    if (ogType.includes("video")) return "video";
    if (meta('meta[property="og:video"]') || meta('meta[property="og:video:url"]') || meta('meta[name="twitter:player"]')) return "video";
    if (document.querySelector("video")) return "video";
    let host = "";
    let path = "";
    try {
      const u = new URL(canonical || location.href);
      host = u.hostname.replace(/^www\./, "").toLowerCase();
      path = u.pathname;
    } catch {
    }
    const isVideoPath = (hostname, re) => (host === hostname || host.endsWith(`.${hostname}`)) && re.test(path);
    if (isVideoPath("youtube.com", /^\/(watch|shorts|live|embed)\b/) || host === "youtu.be") return "video";
    if (isVideoPath("bilibili.com", /^\/video\//) || host === "b23.tv") return "video";
    if (isVideoPath("douyin.com", /^\/video\/|^\/note\//) || isVideoPath("iesdouyin.com", /^\/share\/video\//)) return "video";
    if (isVideoPath("tiktok.com", /^\/@[^/]+\/(video|photo)\//)) return "video";
    if (/^\/(video|videos|v|watch)\b/i.test(path) && document.querySelector("video, [class*='player'], [id*='player']")) return "video";
    return "article";
  }
  function extractPage(options = {}) {
    const ld = parseJsonLd();
    const canonical = absolute(meta('link[rel="canonical"]'), document.baseURI) || location.href;
    const title = meta('meta[property="og:title"]') || meta('meta[name="twitter:title"]') || firstText(["article h1", "main h1", "h1"], 300) || jsonLdValue(ld, ["headline", "name"]) || document.title || location.hostname;
    const author = meta('meta[name="author"]') || meta('meta[property="article:author"]') || meta('meta[name="twitter:creator"]') || jsonLdValue(ld, ["author", "creator"]) || firstText(['[rel="author"]', '[itemprop="author"]', ".author", ".byline", ".post-author"], 120);
    const published = meta('meta[property="article:published_time"]') || meta('meta[name="pubdate"]') || meta('meta[name="publishdate"]') || meta('meta[name="date"]') || jsonLdValue(ld, ["datePublished", "dateCreated", "uploadDate"]) || firstText(["time[datetime]", "time"], 80);
    const description = meta('meta[property="og:description"]') || meta('meta[name="description"]') || meta('meta[name="twitter:description"]') || jsonLdValue(ld, ["description"]) || "";
    const image = meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]') || jsonLdValue(ld, ["image", "thumbnailUrl"]) || firstText(["article img", "main img"], 2e3);
    const site = meta('meta[property="og:site_name"]') || meta('meta[name="application-name"]') || location.hostname;
    const favicon = absolute(meta('link[rel~="icon"]'), document.baseURI) || absolute("/favicon.ico", location.origin);
    const language = document.documentElement.lang || navigator.language || "";
    const selection = selectionInfo();
    let content = "";
    let usedSelection = false;
    if (options.selectionOnly && selection.markdown) {
      content = selection.markdown;
      usedSelection = true;
    } else {
      const root = pickContentRoot();
      const clone = cleanClone(root, title);
      content = htmlToMarkdown(clone, { baseUrl: document.baseURI });
      if (root === document.body && String(content || "").replace(/\s+/g, "").length < 120) {
        const text = String(document.body?.innerText || "").trim();
        if (text) {
          content = text.split(/\n{2,}/).map((p) => escapeMarkdownText(p.replace(/\s+/g, " ").trim())).filter(Boolean).join("\n\n");
        }
      }
    }
    content = String(content || "").trim();
    if (content.length > MAX_CONTENT_CHARS) content = `${content.slice(0, MAX_CONTENT_CHARS)}

\u2026\uFF08\u5185\u5BB9\u8FC7\u957F\uFF0C\u5DF2\u622A\u65AD\uFF09`;
    const wordCount = countWords(content);
    const readingMinutes = Math.max(1, Math.round(wordCount / 300));
    return {
      url: canonical,
      pageUrl: location.href,
      title,
      author: author.replace(/^by\s+/i, ""),
      published,
      description,
      image: absolute(image, document.baseURI),
      site,
      favicon,
      language,
      content,
      contentMarkdown: content,
      selection: selection.text,
      selectionMarkdown: selection.markdown,
      selectionOnly: usedSelection,
      highlights: usedSelection ? "" : selection.markdown,
      wordCount,
      readingMinutes,
      kind: detectPageKind(ld, canonical),
      excerpt: (description || content.replace(/[#>*_`\-\[\]]/g, "").replace(/\s+/g, " ").trim()).slice(0, 240),
      extractedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  function getSelectionInfo() {
    return selectionInfo();
  }
  function pickElement() {
    return new Promise((resolve) => {
      let current = null;
      const overlay = document.createElement("div");
      overlay.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #3b82f6;background:rgba(59,130,246,.14);border-radius:3px;transition:all .05s;";
      document.documentElement.appendChild(overlay);
      const onMove = (e) => {
        const el = e.target;
        if (!el || el === overlay || overlay.contains(el)) return;
        current = el;
        const r = el.getBoundingClientRect();
        overlay.style.left = r.left + "px";
        overlay.style.top = r.top + "px";
        overlay.style.width = r.width + "px";
        overlay.style.height = r.height + "px";
      };
      const cleanup = () => {
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("keydown", onKey, true);
        overlay.remove();
      };
      const onClick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const el = current || e.target;
        cleanup();
        let markdown = "";
        let title = "";
        try {
          markdown = htmlToMarkdown(el, { baseUrl: document.baseURI });
          title = el.querySelector && el.querySelector("h1,h2,h3") ? String(el.querySelector("h1,h2,h3").textContent || "").trim() : "";
        } catch (err) {
          markdown = "";
        }
        resolve({ markdown: String(markdown || "").trim(), title: title.slice(0, 200), tag: el && el.tagName ? el.tagName.toLowerCase() : "" });
      };
      const onKey = (e) => {
        if (e.key === "Escape") {
          cleanup();
          resolve(null);
        }
      };
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKey, true);
    });
  }
  globalThis.__VNS_EXTRACTOR__ = { extractPage, getSelectionInfo, pickElement };
})();
