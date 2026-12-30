/* 正文抽取 / HTML 解码 / 实体转义（纯函数）。
 * 从 src/modules/10-utils.js / 11-utils-small.js 抽到 lib，纳入 tsc --checkJs 类型检查；行为不变。 */

function decodeEnt(str) {
  return String(str)
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function htmlToText(html) {
  let s = String(html || "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, "");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote)>/gi, "\n\n");
  s = s.replace(/<li[^>]*>/gi, "- ");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEnt(s);
  s = s.replace(/[ \t\u00a0]+/g, " ");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

function extractArticleMeta(html) {
  const raw = String(html || "");
  const empty = { title: "", author: "", published: "" };
  if (!raw.trim()) return empty;
  const pick = (re) => { const m = raw.match(re); return m ? decodeEnt(m[1]).trim() : ""; };
  const textOf = (re) => {
    const m = raw.match(re);
    if (!m) return "";
    return decodeEnt(String(m[1]).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  };
  const title = pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)
    || pick(/<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)/i)
    || textOf(/<[^>]+id=["']activity-name["'][^>]*>([\s\S]*?)<\//i)
    || textOf(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
    || pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const author = pick(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)/i)
    || pick(/<meta[^>]+property=["']article:author["'][^>]+content=["']([^"']+)/i)
    || textOf(/<[^>]+id=["']js_name["'][^>]*>([\s\S]*?)<\//i)
    || textOf(/<[^>]+class=["'][^"']*(?:author-name|article-author|author__name|byline)[^"']*["'][^>]*>([\s\S]*?)<\//i)
    || pick(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i);
  const published = pick(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)/i)
    || pick(/<meta[^>]+itemprop=["']datePublished["'][^>]+content=["']([^"']+)/i)
    || pick(/<time[^>]+datetime=["']([^"']+)/i);
  return { title, author, published };
}

function extractMainText(html) {
  const raw = String(html || "");
  if (!raw.trim()) return "";
  if (typeof DOMParser === "undefined" || typeof document === "undefined") return "";
  let doc;
  try { doc = new DOMParser().parseFromString(raw, "text/html"); } catch (e) { return ""; }
  const body = doc && doc.body;
  if (!body) return "";
  const density = (el) => String(el.textContent || "").replace(/\s+/g, "").length;

  let target = null;
  for (const sel of MAIN_SELECTORS) {
    let el = null;
    try { el = body.querySelector(sel); } catch (e) { /* 非法选择器当没找到 */ }
    if (el && density(el) > 200) { target = el; break; }
  }
  if (!target) {
    let best = null;
    let bestScore = 0;
    const cands = [body].concat(Array.from(body.querySelectorAll("article, main, div, section")));
    for (const el of cands) {
      const text = density(el);
      if (text < 200) continue;
      let linkLen = 0;
      for (const a of Array.from(el.querySelectorAll("a"))) linkLen += String(a.textContent || "").length;
      const score = text - linkLen * 2;
      if (score > bestScore) { bestScore = score; best = el; }
    }
    target = best;
  }
  if (!target) return "";
  /** @type {any} */
  let clone;
  try { clone = target.cloneNode(true); } catch (e) { return ""; }
  try { Array.from(clone.querySelectorAll(JUNK_SELECTOR)).forEach((n) => { try { n.remove(); } catch (e2) { /* ignore */ } }); } catch (e) { /* ignore */ }
  const text = String(clone.textContent || "");
  const amT = extractArticleMeta(raw);
  const flat = text.replace(/\n{3,}/g, "\n\n").replace(/[ \t\u00a0]+/g, " ").trim();
  const headT = [amT.title, amT.author ? `作者：${amT.author}` : ""].filter(Boolean).join("\n");
  return headT ? `${headT}\n\n${flat}` : flat;
}

function absUrl(u, base) {
  const s = String(u || "").trim();
  if (!s) return s;
  if (/^(data:|blob:|https?:|file:)/i.test(s)) return s;
  try { return new URL(s, base).href; } catch (e) { return s; }
}

function extractMainHtml(html, baseUrl) {
  const raw = String(html || "");
  if (!raw.trim()) return "";
  if (typeof DOMParser === "undefined" || typeof document === "undefined") return "";
  let doc;
  try { doc = new DOMParser().parseFromString(raw, "text/html"); } catch (e) { return ""; }
  const body = doc && doc.body;
  if (!body) return "";
  const density = (el) => String(el.textContent || "").replace(/\s+/g, "").length;

  let target = null;
  for (const sel of MAIN_SELECTORS) {
    let el = null;
    try { el = body.querySelector(sel); } catch (e) { /* 非法选择器当没找到 */ }
    if (el && density(el) > 200) { target = el; break; }
  }
  if (!target) {
    let best = null;
    let bestScore = 0;
    const cands = [body].concat(Array.from(body.querySelectorAll("article, main, div, section")));
    for (const el of cands) {
      const text = density(el);
      if (text < 200) continue;
      let linkLen = 0;
      for (const a of Array.from(el.querySelectorAll("a"))) linkLen += String(a.textContent || "").length;
      const score = text - linkLen * 2;
      if (score > bestScore) { bestScore = score; best = el; }
    }
    target = best;
  }
  if (!target) return "";
  /** @type {any} */
  let clone;
  try { clone = target.cloneNode(true); } catch (e) { return ""; }
  try { Array.from(clone.querySelectorAll(JUNK_SELECTOR)).forEach((n) => { try { n.remove(); } catch (e2) { /* ignore */ } }); } catch (e) { /* ignore */ }
  // 结构性标签一律去掉，避免外部页面影响 Obsidian 自身的样式与行为
  try {
    Array.from(clone.querySelectorAll("script,style,noscript,iframe,object,embed,link,meta,base,form,input,textarea,select,button,svg,video,audio,canvas,math,template"))
      .forEach((n) => { try { n.remove(); } catch (e2) { /* ignore */ } });
  } catch (e) { /* ignore */ }
  // 白名单清洗：只保留文章类标签与少量属性，其余标签解包（保留子内容）、其余属性丢弃。
  // 黑名单只能挡住已知的危险写法，第三方页面的新标签/新属性会漏；白名单默认全拒绝。
  try {
    const KEEP_TAGS = new Set([
      "ARTICLE", "MAIN", "SECTION", "DIV", "P", "H1", "H2", "H3", "H4", "H5", "H6",
      "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE", "TABLE", "THEAD", "TBODY", "TFOOT",
      "TR", "TD", "TH", "CAPTION", "COLGROUP", "COL", "A", "IMG", "FIGURE", "FIGCAPTION",
      "STRONG", "B", "EM", "I", "U", "S", "DEL", "INS", "MARK", "SUB", "SUP", "SMALL", "HR", "BR",
      "SPAN", "DL", "DT", "DD", "TIME", "ABBR", "CITE", "Q", "DETAILS", "SUMMARY", "KBD", "SAMP", "VAR", "WBR",
    ]);
    const ATTR_ALLOW = {
      A: ["href", "title"],
      IMG: ["src", "alt", "title", "width", "height"],
      TD: ["colspan", "rowspan"],
      TH: ["colspan", "rowspan"],
      COL: ["span"],
      COLGROUP: ["span"],
    };
    for (const el of Array.from(clone.querySelectorAll("*"))) {
      const tag = String(el.tagName || "").toUpperCase();
      if (!KEEP_TAGS.has(tag)) {
        // 未知/布局标签解包：孩子提上来，标签本身去掉
        try {
          const parent = el.parentNode;
          if (parent) { while (el.firstChild) parent.insertBefore(el.firstChild, el); parent.removeChild(el); }
        } catch (e2) { /* ignore */ }
        continue;
      }
      const allow = ATTR_ALLOW[tag] || [];
      for (const attr of Array.from(el.attributes || [])) {
        const name = String(attr.name || "").toLowerCase();
        if (allow.indexOf(name) < 0) { try { el.removeAttribute(attr.name); } catch (e2) { /* ignore */ } }
      }
      const href = el.getAttribute && el.getAttribute("href");
      if (href) {
        if (/^\s*(javascript|data):/i.test(href)) el.removeAttribute("href");
        else if (!href.startsWith("#")) {
          const abs = absUrl(href, baseUrl);
          if (/^https?:/i.test(abs)) el.setAttribute("href", abs); else el.removeAttribute("href");
        }
      }
      const src = el.getAttribute && el.getAttribute("src");
      if (src) {
        if (/^\s*(javascript|data):/i.test(src)) el.removeAttribute("src");
        else {
          const abs = absUrl(src, baseUrl);
          // 只放行远程 http(s) 图片；懒加载 + 不带 Referer，减少追踪像素与流量
          if (/^https?:/i.test(abs)) {
            el.setAttribute("src", abs);
            el.setAttribute("loading", "lazy");
            el.setAttribute("referrerpolicy", "no-referrer");
            el.setAttribute("decoding", "async");
          } else el.removeAttribute("src");
        }
      }
    }
  } catch (e) { /* ignore */ }
  const am = extractArticleMeta(raw);
  const headParts = [];
  if (am.title) headParts.push(`<h1 class="vns-doc-title">${escapeHtml(am.title)}</h1>`);
  const byline = [am.author, am.published ? String(am.published).slice(0, 10) : ""].filter(Boolean).join(" · ");
  if (byline) headParts.push(`<div class="vns-doc-byline">${escapeHtml(byline)}</div>`);
  return (headParts.join("") + String(clone.innerHTML || "").trim()).trim();
}

function escapeHtml(t) {
  return String(t || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 只转义 & < >，保留引号原样（字幕 VTT 等纯文本场景用） */
function escapeHtmlText(t) {
  return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/* 常见站点的正文容器：命中就用它，避免把导航/推荐/评论一起抄进笔记 */
const MAIN_SELECTORS = [
  "#js_content",              // 微信公众号
  "#content_views",           // CSDN
  ".rich_media_content",      // 公众号旧版
  "#article_content",         // CSDN 旧版
  "article",
  "[itemprop='articleBody']",
  ".article-content",
  ".article_content",
  ".post-content",
  ".entry-content",
  ".markdown-body",           // GitHub / 掘金
  ".RichText",
  "main",
];

const JUNK_SELECTOR = [
  "script", "style", "noscript", "iframe", "form", "nav", "header", "footer", "aside", "svg", "button",
  "[class*=comment]", "[id*=comment]", "[class*=related]", "[class*=recommend]", "[class*=sidebar]",
  "[class*=share]", "[class*=advert]", "[class*=reward]", "[class*=subscribe]", "[class*=breadcrumb]",
  "[class*=toolbar]", "[class*=pagination]", "[class*=pager]", "[class*=footer]", "[class*=header]",
  "[class*=copyright]", "[class*=follow]", "[class*=qrcode]", "[class*=app-download]",
].join(",");

module.exports = {
  decodeEnt, htmlToText, extractArticleMeta, extractMainText, absUrl, extractMainHtml, escapeHtml, escapeHtmlText, MAIN_SELECTORS, JUNK_SELECTOR,
};
