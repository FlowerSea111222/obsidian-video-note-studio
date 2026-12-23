/**
 * Small, dependency-free HTML -> Markdown converter tuned for web clipping.
 * It intentionally keeps the output readable in Obsidian (GFM + ==highlight==).
 */

const SKIP_TAGS = new Set([
  "script", "style", "noscript", "template", "svg", "canvas", "iframe",
  "video", "audio", "form", "button", "input", "select", "textarea",
  "nav", "footer", "aside", "dialog", "menu",
]);

const BLOCK_TAGS = new Set([
  "p", "div", "section", "article", "main", "header", "figure", "figcaption",
  "details", "summary", "dl", "dt", "dd", "center", "address", "fieldset",
]);

const INLINE_TAGS = new Set([
  "a", "span", "strong", "b", "em", "i", "u", "s", "del", "strike", "mark",
  "code", "kbd", "small", "big", "abbr", "cite", "q", "time", "label",
  "sup", "sub", "font", "bdi", "bdo", "data", "ins",
]);

function absUrl(raw, base) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^(data|javascript|vbscript):/i.test(s)) return "";
  if (/^(mailto:|tel:)/i.test(s)) return s;
  try {
    const u = new URL(s, base || undefined);
    if (!/^https?:$/i.test(u.protocol)) return "";
    return u.href;
  } catch {
    return "";
  }
}

export function escapeMarkdownText(text) {
  return String(text == null ? "" : text)
    .replace(/\\/g, "\\\\")
    .replace(/([`*_[\]<>#~+\-])/g, "\\$1");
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
    "currentSrc", "src", "data-src", "data-original", "data-lazy-src",
    "data-actualsrc", "data-url", "data-echo",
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

/**
 * @param {Element|DocumentFragment} root
 * @param {{baseUrl?: string}} [options]
 */
export function htmlToMarkdown(root, options = {}) {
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
    const items = [...(el.children || [])].filter((c) => c.tagName === "LI");
    const lines = [];
    items.forEach((li, idx) => {
      const nested = [];
      for (const c of li.children || []) {
        if (c.tagName === "UL" || c.tagName === "OL") nested.push(c);
      }
      const body = children(li, { inline: false, listDepth: depth + 1 }, true)
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      const marker = ordered ? `${start + idx}. ` : "- ";
      const indent = "  ".repeat(depth) + " ".repeat(marker.length);
      const bodyLines = body ? body.split("\n") : [""];
      let block = `${"  ".repeat(depth)}${marker}${bodyLines[0]}`;
      for (const line of bodyLines.slice(1)) {
        block += `\n${line.trim() ? indent + line : ""}`;
      }
      for (const sub of nested) {
        const subText = list(sub, depth + 1);
        if (subText) block += `\n${subText}`;
      }
      lines.push(block);
    });
    return `\n\n${lines.join("\n")}\n\n`;
  }

  function table(el) {
    const rows = [];
    const trs = [...el.querySelectorAll("tr")];
    for (const tr of trs) {
      const cells = [...(tr.children || [])].filter((c) => c.tagName === "TH" || c.tagName === "TD");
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
    return `\n\n${line(header)}\n${sep}${body.length ? `\n${body.map(line).join("\n")}` : ""}\n\n`;
  }

  function render(node, ctx = {}) {
    if (!node) return "";
    if (node.nodeType === 3) {
      let text = node.nodeValue || "";
      if (!text) return "";
      if (ctx.inline) return escapeMarkdownText(text.replace(/\s+/g, " "));
      // Block text nodes: preserve single spaces, collapse newlines.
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
      return `\n\n${fence}${lang}\n${text}\n${fence}\n\n`;
    }
    if (tag === "blockquote") {
      const inner = children(node, { inline: false }).trim();
      if (!inner) return "";
      const quoted = inner.split("\n").map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
      return `\n\n${quoted}\n\n`;
    }
    if (tag === "ul" || tag === "ol") return list(node, ctx.listDepth || 0);
    if (tag === "table") return table(node);
    if (tag === "figure") {
      const parts = [];
      for (const child of node.children || []) {
        const md = render(child, { inline: false }).trim();
        if (md) parts.push(md);
      }
      const caption = node.querySelector?.("figcaption");
      let text = parts.join("\n\n");
      if (caption && !parts.some((p) => p.includes(caption.textContent.trim()))) {
        const cap = inline(caption);
        if (cap) text += `\n\n*${cap}*`;
      }
      return `\n\n${text}\n\n`;
    }
    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const text = inline(node);
      if (!text) return "";
      return `\n\n${"#".repeat(level)} ${text}\n\n`;
    }
    if (tag === "p") {
      const text = children(node, { inline: true }).replace(/\s+/g, " ").trim();
      if (!text) return "";
      return `\n\n${text}\n\n`;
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
      // A stray LI (outside a list) still renders as a bullet.
      const text = children(node, { inline: false }, true).trim();
      return text ? `\n\n- ${text}\n\n` : "";
    }
    if (BLOCK_TAGS.has(tag)) {
      const inner = children(node, { inline: false });
      return inner ? `\n\n${inner}\n\n` : "";
    }
    if (INLINE_TAGS.has(tag)) {
      return children(node, { inline: true });
    }
    // Unknown element: keep children; block-ish custom elements get spacing.
    const inner = children(node, ctx);
    return inner;
  }

  let md = render(root, { inline: false });
  if (root && root.nodeType === 1 && INLINE_TAGS.has(root.tagName.toLowerCase())) {
    md = inline(root);
  }
  md = md
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\s+|\s+$/g, "");
  return md;
}

/** Plain text from a DOM node, used for word counts and fallbacks. */
export function textContentOf(node) {
  return String(node?.textContent || "").replace(/\s+/g, " ").trim();
}
