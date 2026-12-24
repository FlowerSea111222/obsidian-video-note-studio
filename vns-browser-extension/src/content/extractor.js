/**
 * Injected into the active page (isolated world). Extracts readable content,
 * metadata and the current selection. No network requests, no page mutation.
 */
import { htmlToMarkdown, escapeMarkdownText } from "../lib/markdown.js";

const MAX_CONTENT_CHARS = 180000;
const MAX_SELECTION_CHARS = 20000;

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
    if (!raw.trim() || raw.length > 200000) continue;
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
      /* ignore malformed JSON-LD */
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
    "script", "style", "noscript", "template", "svg", "canvas", "iframe", "video", "audio",
    "form", "button", "input", "select", "textarea", "nav", "footer", "aside", "dialog", "menu",
    "[hidden]", '[aria-hidden="true"]', '[role="navigation"]', '[role="banner"]',
    '[role="complementary"]', ".advertisement", ".advertising", ".ads", ".ad",
    '[class*="advert"]', ".share", ".share-buttons", ".social-share", ".related",
    ".recommend", ".recommended", ".comments", "#comments", ".comment-list",
    ".newsletter", ".subscribe", ".popup", ".modal", ".cookie-banner", ".breadcrumb",
    ".breadcrumbs", ".pagination", ".pager", ".sidebar", ".site-header", ".site-footer",
  ];
  try {
    clone.querySelectorAll(removeSelectors.join(",")).forEach((el) => el.remove());
  } catch {
    /* selector support varies; ignore */
  }
  // Remove elements hidden inline (after cloning, computed styles are unavailable).
  clone.querySelectorAll("[style]").forEach((el) => {
    const style = el.getAttribute("style") || "";
    if (/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(style)) el.remove();
  });
  // Avoid repeating the page title when the article itself starts with it.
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

  const scores = new Map();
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
  // Structural hints.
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
    // Skip elements that contain the whole body or are tiny.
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

/**
 * 自动识别页面类型：视频页还是文章页。
 * 判定信号（任一满足即视为视频页）：
 *  - JSON-LD 的 @type 含 VideoObject；
 *  - og:type / twitter:card 标明 video；
 *  - 页面里有 <video> 或 og:video / twitter:player 这类播放器标记；
 *  - 常见视频站在「视频播放页」URL 上（youtube.com/watch、bilibili.com/video、douyin.com/video…）。
 * 其余情况一律按文章处理。
 */
function detectPageKind(ld, canonical) {
  const ldTypes = [];
  const collectTypes = (v) => {
    if (!v) return;
    if (Array.isArray(v)) { v.forEach(collectTypes); return; }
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
  } catch { /* ignore */ }
  const isVideoPath = (hostname, re) => (host === hostname || host.endsWith(`.${hostname}`)) && re.test(path);
  if (isVideoPath("youtube.com", /^\/(watch|shorts|live|embed)\b/) || host === "youtu.be") return "video";
  if (isVideoPath("bilibili.com", /^\/video\//) || host === "b23.tv") return "video";
  if ((isVideoPath("douyin.com", /^\/video\/|^\/note\//) || isVideoPath("iesdouyin.com", /^\/share\/video\//))) return "video";
  if (isVideoPath("tiktok.com", /^\/@[^/]+\/(video|photo)\//)) return "video";
  if (/^\/(video|videos|v|watch)\b/i.test(path) && document.querySelector("video, [class*='player'], [id*='player']")) return "video";
  return "article";
}

function extractPage(options = {}) {
  const ld = parseJsonLd();
  const canonical = absolute(meta('link[rel="canonical"]'), document.baseURI) || location.href;
  const title =
    meta('meta[property="og:title"]') ||
    meta('meta[name="twitter:title"]') ||
    firstText(["article h1", "main h1", "h1"], 300) ||
    jsonLdValue(ld, ["headline", "name"]) ||
    document.title ||
    location.hostname;
  const author =
    meta('meta[name="author"]') ||
    meta('meta[property="article:author"]') ||
    meta('meta[name="twitter:creator"]') ||
    jsonLdValue(ld, ["author", "creator"]) ||
    firstText(['[rel="author"]', '[itemprop="author"]', ".author", ".byline", ".post-author"], 120);
  const published =
    meta('meta[property="article:published_time"]') ||
    meta('meta[name="pubdate"]') ||
    meta('meta[name="publishdate"]') ||
    meta('meta[name="date"]') ||
    jsonLdValue(ld, ["datePublished", "dateCreated", "uploadDate"]) ||
    firstText(["time[datetime]", "time"], 80);
  const description =
    meta('meta[property="og:description"]') ||
    meta('meta[name="description"]') ||
    meta('meta[name="twitter:description"]') ||
    jsonLdValue(ld, ["description"]) ||
    "";
  const image =
    meta('meta[property="og:image"]') ||
    meta('meta[name="twitter:image"]') ||
    jsonLdValue(ld, ["image", "thumbnailUrl"]) ||
    firstText(["article img", "main img"], 2000);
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
      // Only when there is no article/main candidate at all do we fall back to
      // visible body text. A short <article> is still better than nav/footer.
      const text = String(document.body?.innerText || "").trim();
      if (text) {
        content = text.split(/\n{2,}/).map((p) => escapeMarkdownText(p.replace(/\s+/g, " ").trim())).filter(Boolean).join("\n\n");
      }
    }
  }
  content = String(content || "").trim();
  if (content.length > MAX_CONTENT_CHARS) content = `${content.slice(0, MAX_CONTENT_CHARS)}\n\n…（内容过长，已截断）`;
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
    extractedAt: new Date().toISOString(),
  };
}

function getSelectionInfo() {
  return selectionInfo();
}

/**
 * 元素选择模式：在页面上高亮鼠标悬停的元素，点击后提取该元素的 Markdown（作为剪藏正文）。
 * 只响应一次点击，结束后自动解除监听。
 */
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
        title = (el.querySelector && el.querySelector("h1,h2,h3")) ? String(el.querySelector("h1,h2,h3").textContent || "").trim() : "";
      } catch (err) { markdown = ""; }
      resolve({ markdown: String(markdown || "").trim(), title: title.slice(0, 200), tag: el && el.tagName ? el.tagName.toLowerCase() : "" });
    };
    const onKey = (e) => {
      if (e.key === "Escape") { cleanup(); resolve(null); }
    };
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
  });
}

globalThis.__VNS_EXTRACTOR__ = { extractPage, getSelectionInfo, pickElement };
