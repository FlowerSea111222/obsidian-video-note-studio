/* 无副作用的顶层纯工具函数（自动搬出：函数体不含 this.）——按名查找，调用点不变 */

/**
 * 动态内联样式的统一写入口。
 * 只用于必须由 JS 按运行时状态决定的尺寸 / 进度 / 显隐（webview、抽帧区、进度条等），
 * 静态外观一律走 styles.css。集中收口避免散落的 element.style.* 直接赋值。
 * 属性名与值都走变量，便于 Obsidian 官方 no-static-styles-assignment 规则静态分析。
 */
function setElStyle(el, prop, value) {
  if (!el || !el.style) return;
  try { el.style[prop] = value; } catch (e) { /* 忽略无效样式 */ }
}

function writeTmpJson(name, data) {
  if (!nodeFs || !nodePath || !nodeOs) return;
  // 诊断文件只在「开发诊断模式」下落盘：普通用户不产生任何临时文件
  try {
    const on = typeof ACTIVE_PLUGIN !== "undefined" && ACTIVE_PLUGIN && ACTIVE_PLUGIN.settings && ACTIVE_PLUGIN.settings.debugMode === true;
    if (!on) return;
    nodeFs.writeFileSync(nodePath.join(nodeOs.tmpdir(), name), JSON.stringify(data, null, 2));
  } catch (e) { /* 诊断失败不影响主流程 */ }
}

function looksLikeLoginWall(html) {
  const raw = String(html || "");
  if (!raw.trim()) return true;
  let text = "";
  try { text = htmlToText(raw); } catch (e) { text = raw; }
  const dense = String(text).replace(/\s+/g, "");
  if (dense.length < 240) return true;
  return LOGIN_WALL_RE.test(dense.slice(0, 8000));
}

function pdfjsNpmRename(name) {
  const m = /^package\/(.+)$/.exec(name);
  if (!m) return "";
  const p = m[1];
  if (p === "build/pdf.min.mjs") return "pdf.min.mjs";
  if (p === "build/pdf.worker.min.mjs") return "pdf.worker.min.mjs";
  if (p === "build/pdf_viewer.css") return "pdf_viewer.css";
  if (p === "web/pdf_viewer.mjs") return "pdf_viewer.mjs";
  if (/^(cmaps|standard_fonts|wasm|iccs)\//.test(p)) return p;
  return "";
}

function biliQualityLabel(qn) {
  const map = {
    127: "8K 超高清", 126: "杜比视界", 125: "HDR 真彩", 120: "4K 超清",
    116: "1080P60 高帧率", 112: "1080P+ 高码率", 80: "1080P 高清",
    74: "720P60 高帧率", 64: "720P 准高清", 32: "480P 清晰", 16: "360P 流畅", 6: "240P 极速",
  };
  return map[qn] || `画质 ${qn}`;
}

/* 原生提示气泡：设置后由 Obsidian 统一渲染（取代散落的 .title = / setAttribute("title", …)） */
function setVnsTooltip(el, text) {
  if (!el) return;
  try { setTooltip(el, String(text == null ? "" : text)); } catch (e) { try { el.setAttribute("title", String(text || "")); } catch (e2) { /* ignore */ } }
}

function setCtlIcon(el, name) {
  if (!el) return;
  const fallback = name === "pause" ? "⏸" : name === "play" ? "▶"
    : (name === "volume-x" || name === "volume-1") ? "🔈" : name === "volume-2" ? "🔊"
    : name === "minimize" ? "⛶" : name === "maximize" ? "⛶" : name === "chevron-down" ? "▾" : "•";
  try {
    el.empty();
    obsidian.setIcon(el, name);
    if (el.querySelector && !el.querySelector("svg")) el.setText(fallback);
  } catch (e) {
    try { el.setText(fallback); } catch (e2) { /* ignore */ }
  }
}

function vnsButton(parent, label, cls, icon) {
  const b = parent.createEl("button", { cls: `vns-btn ${cls || ""}` });
  if (icon) {
    const ic = b.createSpan({ cls: "vns-btn-icon" });
    setCtlIcon(ic, icon);
  }
  if (label) b.createSpan({ cls: "vns-btn-label", text: label });
  return b;
}

async function copyTextToClipboard(text) {
  const value = String(text == null ? "" : text);
  if (!value) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (e) { /* 掉到兜底 */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    setElStyle(ta, "cssText", "position:fixed;left:-9999px;top:0");
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return !!ok;
  } catch (e) { return false; }
}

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

function extractMainText(html) {
  const raw = String(html || "");
  if (!raw.trim()) return "";
  if (typeof DOMParser === "undefined" || typeof document === "undefined") return "";
  let doc = null;
  try { doc = new DOMParser().parseFromString(raw, "text/html"); } catch (e) { return ""; }
  const body = doc && doc.body;
  if (!body) return "";
  const density = (el) => String(el.textContent || "").replace(/\s+/g, "").length;

  let target = null;
  for (const sel of MAIN_SELECTORS) {
    let el = null;
    try { el = body.querySelector(sel); } catch (e) { el = null; }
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
  let clone = null;
  try { clone = target.cloneNode(true); } catch (e) { return ""; }
  try { Array.from(clone.querySelectorAll(JUNK_SELECTOR)).forEach((n) => { try { n.remove(); } catch (e2) { /* ignore */ } }); } catch (e) { /* ignore */ }
  const text = String(clone.textContent || "");
  const amT = extractArticleMeta(raw);
  const flat = text.replace(/\n{3,}/g, "\n\n").replace(/[ \t\u00a0]+/g, " ").trim();
  const headT = [amT.title, amT.author ? `作者：${amT.author}` : ""].filter(Boolean).join("\n");
  return headT ? `${headT}\n\n${flat}` : flat;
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

function absUrl(u, base) {
  const s = String(u || "").trim();
  if (!s) return s;
  if (/^(data:|blob:|https?:|file:)/i.test(s)) return s;
  try { return new URL(s, base).href; } catch (e) { return s; }
}

/** 打开外链前先过一遍协议：第三方页面里的 file: / 自定义协议不能交给系统执行 */
function safeExternalUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    return /^(https?|mailto):$/i.test(u.protocol) ? u.href : "";
  } catch (e) { return ""; }
}

/** 链接点击：只放行 http / https / mailto，其余一律忽略（不交给系统） */
function openExternalSafe(raw) {
  const url = safeExternalUrl(raw);
  if (!url) return false;
  try {
    const el = require("electron");
    if (el && el.shell && typeof el.shell.openExternal === "function") { el.shell.openExternal(url); return true; }
  } catch (e) { /* 退到 window.open */ }
  try { window.open(url, "_blank"); return true; } catch (e) { return false; }
}

function extractMainHtml(html, baseUrl) {
  const raw = String(html || "");
  if (!raw.trim()) return "";
  if (typeof DOMParser === "undefined" || typeof document === "undefined") return "";
  let doc = null;
  try { doc = new DOMParser().parseFromString(raw, "text/html"); } catch (e) { return ""; }
  const body = doc && doc.body;
  if (!body) return "";
  const density = (el) => String(el.textContent || "").replace(/\s+/g, "").length;

  let target = null;
  for (const sel of MAIN_SELECTORS) {
    let el = null;
    try { el = body.querySelector(sel); } catch (e) { el = null; }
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
  let clone = null;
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

function platformOf(link) {
  const kind = (link && link.kind) || "";
  if (kind === "bilibili") return "bilibili";
  if (kind === "douyin") return "douyin";
  if (kind === "youtube") return "youtube";
  if (kind === "tiktok") return "tiktok";
  if (kind === "weixin") return "weixin";
  if (kind === "file") return "local";
  const u = String((link && link.url) || "");
  if (/bilibili\.com/i.test(u)) return "bilibili";
  if (/douyin\.com|iesdouyin/i.test(u)) return "douyin";
  if (/youtu\.?be/i.test(u)) return "youtube";
  if (/tiktok\.com/i.test(u)) return "tiktok";
  if (/mp\.weixin\.qq\.com/i.test(u)) return "weixin";
  return "";
}

function canonicalUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const link = detectLink(s);
  if (link.kind === "bilibili" && link.id) return biliVideoUrl(link.id, link.page);
  // 同一视频的不同写法归一成同一个 key，否则去重索引会把它们当成两篇
  if (link.kind === "youtube" && link.id) return `https://www.youtube.com/watch?v=${link.id}`;
  if (link.kind === "douyin" && link.id) return `https://www.douyin.com/video/${link.id}`;
  if (link.kind === "tiktok" && link.id) return `https://www.tiktok.com/video/${link.id}`;
  try {
    const u = new URL(s);
    u.hash = "";
    u.hostname = u.hostname.toLowerCase();
    // 只留下能定位视频的参数，其余（t/spm/share_* 等）全部丢掉
    const keep = new Set(["v", "bvid", "aid", "p", "modal_id", "list", "surl"]);
    const kept = [];
    for (const [k, v] of u.searchParams) {
      if (!keep.has(k)) continue;
      // B 站分集：p=1 与没有 p 是同一个视频，归一化掉，否则同一集会有两个索引键
      if (k === "p" && String(v) === "1") continue;
      kept.push([k, v]);
    }
    u.search = "";
    for (const [k, v] of kept) u.searchParams.append(k, v);
    let out = u.toString();
    out = out.replace(/\/+$/, "");
    return out;
  } catch (e) {
    return s.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  }
}

function parseVtt(text) {
  const out = [];
  // 只丢「相邻重复」（滚动字幕同一句连写两帧）；整段去重会把后面真正重复的台词（「对」「好的」）删掉
  let lastLine = "";
  let t = 0;
  const rows = String(text || "").split(/\r?\n/);
  for (let k = 0; k < rows.length; k += 1) {
    const line = rows[k].trim();
    if (line.indexOf("-->") >= 0) {
      const m = VTT_TS.exec(line);
      if (m) t = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
      continue;
    }
    if (!line) continue;
    if (VTT_IDX.test(line) || VTT_META.test(line)) continue;
    let clean = line.indexOf("<") >= 0 ? line.replace(VTT_TAG, "") : line;
    if (clean.indexOf("&") >= 0) clean = decodeEnt(clean);
    clean = clean.trim();
    if (!clean || clean === lastLine) continue;
    lastLine = clean;
    out.push([t, clean]);
  }
  return out;
}

function mergeLines(items, minChars = 24, maxGap = 8, maxChars = 140) {
  const merged = [];
  for (const [start, text] of items) {
    if (merged.length) {
      const [lastStart, lastText] = merged[merged.length - 1];
      const ended = /[。？！?!.；;]$/.test(lastText) && lastText.length >= minChars;
      if (!ended && lastText.length < maxChars && lastText.length < minChars * 4 &&
          start - lastStart <= maxGap && lastText.length + text.length <= maxChars) {
        merged[merged.length - 1] = [lastStart, `${lastText} ${text}`.trim()];
        continue;
      }
    }
    merged.push([start, text]);
  }
  return merged;
}

function extractUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) return s;
  const tail = /[\s，。！？、；：""''（）【】…《》<>]+$/u;
  // 英文标点/括号紧跟在链接后面（Markdown 的 `[标题](url)`、`url, 后面`）不能算进 URL
  const trimAscii = (u) => String(u || "").replace(/[)\],.;!?'"`]+$/g, "").replace(tail, "");
  if (/^(https?:\/\/|obsidian:\/\/|file:\/\/)/i.test(s)) {
    const lead = s.match(/^(https?:\/\/|obsidian:\/\/|file:\/\/)[^\s，。！？、；：""''（）【】…《》<>]+/i);
    return lead ? trimAscii(lead[0]) : trimAscii(s);
  }
  const full = s.match(/https?:\/\/[^\s，。！？、；：""''（）【】…《》<>]+/i);
  if (full) return trimAscii(full[0]);
  const bare = s.match(/(?:v\.douyin\.com|v\.iesdouyin\.com|www\.douyin\.com|douyin\.com|b23\.tv|bili2233\.cn|bili22\.cn|bilibili\.com|youtu\.be|youtube\.com|tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|pan\.baidu\.com|aliyundrive\.com|alipan\.com|pan\.quark\.cn|123pan\.com|pan\.xunlei\.com|cloud\.189\.cn)\/[^\s，。！？、；：""''（）【】…《》<>]+/i);
  if (bare) return `https://${trimAscii(bare[0])}`;
  return trimAscii(s);
}

function transcriptLooksBad(rows, durSec) {
  const sec = Number(durSec) || 0;
  if (!rows || !rows.length) return false;      // 空结果走原来的「0 段」分支，不算这里
  if (sec < 30) return false;                     // 太短的视频，一两段是正常的
  const chars = rows.reduce((n, r) => n + String((r && r[1]) || "").length, 0);
  return rows.length <= 2 && chars < 16;
}

function rewriteHlsPlaylist(text, baseUrl, wrap) {
  const abs = (raw) => {
    try { return wrap(new URL(raw, baseUrl).href); } catch (e) { return raw; }
  };
  return String(text || "").split(/\r?\n/).map((line) => {
    const s = line.trim();
    if (!s) return line;
    if (s.startsWith("#")) return s.replace(/URI="([^"]+)"/g, (m0, uri) => `URI="${abs(uri)}"`);
    return abs(s);
  }).join("\n");
}

function netdiskSite(url) {
  const u = String(url || "");
  if (/pan\.baidu\.com/i.test(u)) return "百度网盘";
  if (/aliyundrive\.com|alipan\.com/i.test(u)) return "阿里云盘";
  if (/pan\.quark\.cn/i.test(u)) return "夸克网盘";
  if (/123pan\.com/i.test(u)) return "123 云盘";
  if (/pan\.xunlei\.com/i.test(u)) return "迅雷云盘";
  if (/cloud\.189\.cn/i.test(u)) return "天翼云盘";
  return "网盘";
}

function netdiskShare(raw) {
  const text = String(raw || "");
  const url = extractUrl(text) || text;
  // 网盘的「在线播放」地址把文件路径放在 hash 里（#/video?path=…），不能像分享链接那样把 hash 切掉，
  // 否则路径丢了，页面根本不知道要播哪个文件
  const isPlay = /\/play\/video/i.test(url);
  const m = /[?&#]pwd=([0-9a-zA-Z]{4,8})/i.exec(url)
    || /(?:提取码|密码|pwd)\s*[:：=]?\s*([0-9a-zA-Z]{4,8})/i.exec(text);
  const pwd = m ? m[1] : "";
  // 分享文案里的「通过网盘分享的文件：xxx.mp4」直接给出文件名，省一次页面等待
  const named = /文件\s*[:：]\s*([^\n\r]+?\.(?:mp4|mkv|mov|m4v|avi|ts|flv|webm))/i.exec(text);
  const name = named ? named[1].trim() : "";
  const clean = isPlay ? url : url.split("#")[0];
  if (!pwd || /[?&]pwd=/i.test(clean)) return { url: clean, pwd, name };
  return { url: `${clean}${clean.includes("?") ? "&" : "?"}pwd=${pwd}`, pwd, name };
}

function douyinTitleFromDesc(desc) {
  const rows = String(desc || "").split(/[\n\r]+/).map((x) => x.trim());
  for (const r of rows) {
    if (r.length < 6 || /^https?:/i.test(r)) continue;
    // 去掉话题/艾特标签与夹带的链接，避免把 URL 当标题
    const t = r.replace(/[#@]\S*/g, "").replace(/https?:\/\/\S+/g, "").trim();
    if (t.length >= 6 && !/^https?:\/\//i.test(t)) return t.slice(0, 60);
  }
  return "";
}

function douyinIdOf(rawUrl) {
  const u = String(rawUrl || "");
  if (!/(?:^|[.\/])(?:douyin|iesdouyin)\.com\//i.test(u)) return "";
  let m = u.match(/\/(?:share\/)?(?:video|note|slides)\/(\d{10,})/);
  if (m) return m[1];
  m = u.match(/[?&]modal_id=(\d{10,})/);
  if (m) return m[1];
  m = u.match(/[?&]vid=(\d{10,})/);
  if (m) return m[1];
  return "";
}

function mimeForPath(p) {
  const ext = String(p || "").split(".").pop().toLowerCase();
  const map = {
    mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
    mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg",
  };
  return map[ext] || "application/octet-stream";
}

function detectLink(raw) {
  const path = String(raw || "").trim();
  if (/^(?:\/(?!\/)|file:\/\/|\\\\|[A-Za-z]:[\\/])/i.test(path)) return { kind: "file", id: "", url: path };
  const url = extractUrl(raw);
  // 按 hostname 判定平台：不能用子串，否则 youtube.com/redirect?q=…tiktok… 会被认成 TikTok
  let host = "";
  try { host = new URL(url).hostname.toLowerCase(); } catch (e) {
    const hm = /^([A-Za-z0-9.-]+\.[A-Za-z]{2,})(?:\/|$)/.exec(url);
    host = hm ? hm[1].toLowerCase() : "";
  }
  const on = (d) => host === d || host.endsWith("." + d);
  let m;
  if (on("bilibili.com")) {
    if ((m = url.match(/\/video\/(BV[0-9A-Za-z]{6,})/i))) {
      const id = /^BV/.test(m[1]) ? m[1] : `BV${m[1].slice(2)}`;
      const p = url.match(/[?&]p=(\d+)/);
      return { kind: "bilibili", id, page: p ? +p[1] : 1, url };
    }
    if ((m = url.match(/\/video\/av(\d+)/i))) {
      const p = url.match(/[?&]p=(\d+)/);
      return { kind: "bilibili", id: `av${m[1]}`, page: p ? +p[1] : 1, url };
    }
    // 合集/列表页带 bvid / aid 参数：定位到其中那个视频
    if ((m = url.match(/[?&]bvid=(BV[0-9A-Za-z]{6,})/i))) {
      const id = /^BV/.test(m[1]) ? m[1] : `BV${m[1].slice(2)}`;
      return { kind: "bilibili", id, page: 1, url: `https://www.bilibili.com/video/${id}` };
    }
    if ((m = url.match(/[?&]aid=(\d+)/))) {
      return { kind: "bilibili", id: `av${m[1]}`, page: 1, url: `https://www.bilibili.com/video/av${m[1]}` };
    }
  }
  if (on("youtube.com") || on("youtu.be") || on("youtube-nocookie.com")) {
    if ((m = url.match(/(?:[?&]v=|\/(?:shorts|live|embed|v)\/|\/youtu\.be\/)([0-9A-Za-z_-]{11})/))) {
      return { kind: "youtube", id: m[1], url };
    }
  }
  if (on("tiktok.com")) {
    // 常见形态：/@user/video/<id>、/video/<id>、/photo/<id>、/embed/v2/<id>、/embed/<id>、m.tiktok.com/v/<id>.html
    if ((m = url.match(/\/(?:@[^\/\s]+\/)?(?:video|photo)\/(\d{6,})/i))
      || (m = url.match(/\/(?:embed(?:\/v2)?|v)\/(\d{6,})(?:\.html)?/i))) {
      return { kind: "tiktok", id: m[1], url };
    }
  }
  if (on("douyin.com") || on("iesdouyin.com")) {
    const dyId = douyinIdOf(url);
    if (dyId) return { kind: "douyin", id: dyId, url: `https://www.douyin.com/video/${dyId}`, pageUrl: url };
  }
  if (on("v.douyin.com") || on("v.iesdouyin.com") || on("b23.tv") || on("bili2233.cn") || on("bili22.cn")
    || on("vm.tiktok.com") || on("vt.tiktok.com") || (on("tiktok.com") && /\/t\//.test(url))) {
    return { kind: "short", id: "", url };
  }
  if (on("mp.weixin.qq.com")) return { kind: "weixin", id: "", url };
  if (on("pan.baidu.com") || on("aliyundrive.com") || on("alipan.com") || on("pan.quark.cn")
    || on("123pan.com") || on("pan.xunlei.com") || on("cloud.189.cn")) {
    // 传 raw 不是 url：提取码常常只写在分享文案里（「提取码：abcd」），不在链接上
    const share = netdiskShare(raw);
    return { kind: "netdisk", id: "", url: share.url, pwd: share.pwd, name: share.name };
  }
  if (/^[A-Za-z]:[\\/]/.test(url)) return { kind: "file", id: "", url };
  if (/\.(mp4|webm|mkv|mov|m4v|mp3|m4a|flac|wav|ogg|m3u8|avi|ts|flv)(\?|#|$)/i.test(url)) return { kind: "direct", id: "", url };
  if (/^https?:\/\//i.test(url)) return { kind: "web", id: "", url };
  return { kind: "file", id: "", url };
}

/**
 * 「我的收藏 → YouTube / TikTok」链接解析：把粘贴的文本（每行一个链接 / 整段分享文案）
 * 拆成 [{ raw, url, kind, id }]，只保留目标平台（短链先保留，使用时再展开），按 canonicalUrl 去重。
 */
function webFavLinksFromText(text, platform) {
  const want = platform === "tiktok" ? "tiktok" : "youtube";
  const out = [];
  const seen = new Set();
  for (const line of String(text || "").split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw) continue;
    const url = extractUrl(raw);
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const link = detectLink(url);
    const isShort = link.kind === "short";
    if (!isShort && link.kind !== want) continue;
    if (isShort) {
      // 只接受目标平台自己的短链（YouTube 没有 short 类型；TikTok 是 vm./vt./tiktok.com/t/）
      const okShort = want === "tiktok" ? /tiktok\.com/i.test(url) : /youtu\.be/i.test(url);
      if (!okShort) continue;
    }
    const key = canonicalUrl(link.url || url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ raw, url: link.url || url, kind: link.kind, id: link.id || "" });
  }
  return out;
}

/**
 * 从文本/链接里认出 YouTube 播放列表 ID：
 *  - https://www.youtube.com/playlist?list=PL…（含 &list= / 裸 list=PL… / 裸 ID）
 *  - https://www.youtube.com/watch?v=…&list=PL…（取其中的 list）
 *  - https://www.youtube.com/feed/liked → 赞过的视频（LL）
 */
function youtubePlaylistFromText(text) {
  const s = String(text || "").trim();
  if (!s) return "";
  if (/youtube\.com\/feed\/liked/i.test(s)) return "LL";
  const m = s.match(/(?:^|[?&])list=([A-Za-z0-9_-]{2,})/);
  if (m) return m[1];
  const u = extractUrl(s);
  if (/youtu\.?be|youtube\.com/i.test(u)) {
    const m2 = u.match(/[?&]list=([A-Za-z0-9_-]{2,})/);
    if (m2) return m2[1];
  }
  if (/^(?:PL|UU|OL|LL|WL|RD|FL|UL)[A-Za-z0-9_-]{2,}$/.test(s)) return s;
  return "";
}

function embedFor(link, startAt) {
  const t = Math.max(0, Math.floor(startAt || 0));
  const auto = t > 0 ? 1 : 0;
  if (link.kind === "bilibili") {
    const q = /^av\d+$/i.test(String(link.id || "")) ? `aid=${String(link.id).slice(2)}` : `bvid=${link.id}`;
    return `https://player.bilibili.com/player.html?${q}&page=${link.page || 1}`
      + `&high_quality=1&danmaku=0&autoplay=${auto}${t ? `&t=${t}` : ""}`;
  }
  if (link.kind === "youtube") {
    return `https://www.youtube.com/embed/${link.id}?enablejsapi=1&rel=0`
      + `${t ? `&start=${t}&autoplay=1` : ""}`;
  }
  if (link.kind === "tiktok" && link.id) {
    return `https://www.tiktok.com/embed/v2/${link.id}`;
  }
  if (link.kind === "douyin") {
    return `https://open.douyin.com/player/video?vid=${link.id}&autoplay=${auto}`;
  }
  return null;
}

function tsLink(link, sec, mode) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (mode === "browser") return seekUrl(link, s);
  const u = encodeURIComponent(link.url || "");
  const p = link.kind === "bilibili" && link.page > 1 ? `&p=${link.page}` : "";
  return `obsidian://vns?u=${u}&t=${s}${p}`;
}

function seekUrl(link, sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (link.kind === "bilibili") {
    const base = (link.url || "").split("?")[0];
    return `${base}?t=${s}${link.page > 1 ? `&p=${link.page}` : ""}`;
  }
  if (link.kind === "youtube") return `https://youtu.be/${link.id}?t=${s}`;
  return link.url;
}

async function ensureFolder(app, path) {
  const p = normalizePath(path);
  if (!p) return;
  if (app.vault.getAbstractFileByPath(p)) return;
  try { await app.vault.createFolder(p); } catch (e) { /* exists */ }
}

function uniquePath(app, folder, base, ext = "md") {
  const dir = normalizePath(folder);
  let path = normalizePath(`${dir}/${base}.${ext}`);
  let n = 2;
  while (app.vault.getAbstractFileByPath(path)) {
    path = normalizePath(`${dir}/${base} (${n}).${ext}`);
    n += 1;
  }
  return path;
}

function getSafeStorage() {
  try {
    if (typeof Platform === "object" && Platform && Platform.isDesktopApp === false) return null;
    const electron = require("electron");
    const ss = (electron && electron.safeStorage) ||
      (electron && electron.remote && electron.remote.safeStorage);
    if (!ss || typeof ss.encryptString !== "function" || typeof ss.decryptString !== "function") return null;
    if (typeof ss.isEncryptionAvailable === "function" && !ss.isEncryptionAvailable()) return null;
    return ss;
  } catch (e) {
    return null;
  }
}

function encryptSecret(plain) {
  if (!plain) return "";
  const ss = getSafeStorage();
  if (!ss) return "";
  try {
    const buf = ss.encryptString(String(plain));
    return SECRET_PREFIX + Buffer.from(buf).toString("base64");
  } catch (e) {
    return "";
  }
}

function decryptSecret(enc) {
  if (!isEncryptedSecret(enc)) return null;
  const ss = getSafeStorage();
  if (!ss) return null;
  try {
    return ss.decryptString(Buffer.from(enc.slice(SECRET_PREFIX.length), "base64"));
  } catch (e) {
    return null;
  }
}

// 解密后的值还原成原来的类型（对象字段解析 JSON，解析不了就当空对象）
function secretFromPlain(field, plain) {
  if (!SECRET_OBJECT_FIELDS.has(field)) return plain;
  try { const v = JSON.parse(plain); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
}

// 加密前的值转成字符串（对象字段序列化成 JSON；空对象当「没有值」）
function secretToPlain(field, value) {
  if (!SECRET_OBJECT_FIELDS.has(field)) return value;
  if (!value || typeof value !== "object" || !Object.keys(value).length) return "";
  return JSON.stringify(value);
}

function renderEnvPanel(plugin, host, foldContent) {
  const card = host.createDiv({ cls: "vns-env" });
  // 「可选增强」说明段已删（用户要求）：行内状态文字已经足够，弹窗里的引导文案仍在
  const listEl = card.createDiv({ cls: "vns-env-list" });
  const statusEl = card.createDiv({ cls: "vns-env-status", text: "检测中…" });
  // 本次窗口会话内的失败记录：装坏了的行显示「下载失败」，重新检测成功后自然消失
  const failState = {};
  // 折叠区构建器：row.id → 在折叠容器里 new Setting 的函数（由调用方传入）

  const rerender = async () => {
    statusEl.setText("检测中…（会短暂起子进程）");
    let rows = [];
    try { rows = await plugin.collectEnvStatus(); } catch (e) { rows = []; }
    listEl.empty();
    if (!rows.length) {
      listEl.createDiv({ cls: "vns-env-row", text: "检测失败，点下面「重新检测」再试一次" });
      statusEl.setText("");
      return;
    }
    for (const row of rows) {
      const failed = !!failState[row.id];
      const cls = failed ? "is-bad" : (row.ok ? "is-ok" : (row.optional ? "is-warn" : "is-bad"));
      const el = listEl.createDiv({ cls: `vns-env-row ${cls}` });
      el.createSpan({ cls: "vns-env-dot" });
      const main = el.createDiv({ cls: "vns-env-main" });
      const nameEl = main.createDiv({ cls: "vns-env-name" });
      nameEl.createSpan({ text: row.name });
      // 名称后的折叠箭头（与名称同行）：展开 = 把相关设置项移进来；再点收起
      const buildFold = foldContent && foldContent[row.id];
      let foldEl = null, foldBuilt = false;
      if (buildFold) {
        // 折叠开关：span + role=button + tabIndex（键盘可达），展开状态同步给读屏
        const chev = nameEl.createSpan({ cls: "vns-env-fold-btn" });
        chev.setAttribute("role", "button");
        chev.tabIndex = 0;
        chev.setAttribute("aria-expanded", "false");
        chev.setAttribute("aria-label", "展开相关设置");
        try { setIcon(chev, "chevron-down"); } catch (e) { chev.setText("▾"); }
        foldEl = document.createElement("div");
        foldEl.className = "vns-env-fold";
        setElStyle(foldEl, "display", "none");
        el.insertAdjacentElement("afterend", foldEl);
        const toggleFold = () => {
          if (!foldBuilt) { buildFold(foldEl); foldBuilt = true; }   // 首次展开就地构建相关设置项
          const open = foldEl.classList.toggle("is-open");
          setElStyle(foldEl, "display", open ? "" : "none");
          el.toggleClass("is-open", open);
          chev.setAttribute("aria-expanded", open ? "true" : "false");
          chev.setAttribute("aria-label", open ? "收起相关设置" : "展开相关设置");
        };
        chev.onclick = toggleFold;
        chev.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleFold(); } };
        // 点名称文字也能展开 / 收起（与点箭头同一个开关）
        try {
          setElStyle(main, "cursor", "pointer");
          main.addEventListener("click", (ev) => {
            try { if (ev && ev.target && ev.target.closest && ev.target.closest(".vns-env-fold-btn")) return; } catch (e) { /* ignore */ }
            try { if (ev && ev.target && ev.target.closest && ev.target.closest("button")) return; } catch (e) { /* ignore */ }
            toggleFold();
          });
        } catch (e) { /* ignore */ }
      }
      // 红框位：解释这行是干嘛的小字；没装好时下面再补一行具体的指引/原因
      main.createDiv({ cls: "vns-env-detail", text: row.desc || "" });
      if (!row.ok && row.detail) main.createDiv({ cls: "vns-env-guide", text: row.detail });
      const acts = el.createDiv({ cls: "vns-env-actions" });
      // 蓝框位：安装状态徽标（已安装 / 未安装 / 下载失败）；版本号等细节收进悬停提示。
      // 语义不同的行用配套说法：模型=已下载、账号=已登录、模型路由=已配置
      const okText = { model: "已下载", accounts: "已登录", llm: "已配置" }[row.id] || "已安装";
      const noText = { model: "未下载", accounts: "未登录", llm: "未配置" }[row.id] || "未安装";
      const chip = acts.createSpan({
        cls: failed ? "vns-env-chip is-bad" : (row.ok ? "vns-env-chip is-ok" : "vns-env-chip"),
        text: failed ? "下载失败" : (row.ok ? okText : noText),
      });
      if (row.detail) setVnsTooltip(chip, row.detail);
      const mkAct = (label, cta, fn) => {
        const b = acts.createEl("button", { cls: cta ? "mod-cta" : "", text: label });
        b.onclick = async () => {
          b.disabled = true;
          try { await fn(); }
          catch (e) { failState[row.id] = true; await rerender(); vnsNotice(`操作失败：${(e && e.message) || e}`, 12000); }
          finally { b.disabled = false; }
        };
      };
      if (row.id === "llm" && !row.ok) {
        mkAct("配置模型", true, async () => {
          const ok = await plugin.ensureModel();
          if (ok) await rerender();
        });
      }
      if (row.id === "model" && !row.ok) {
        mkAct("下载模型", true, async () => {
          new VoiceModelSetupModal(plugin.app, plugin, { onDone: () => rerender() }).open();
        });
      }
      if ((row.id === "faster-whisper" || row.id === "opencc") && !row.ok) {
        mkAct("安装依赖", true, async () => {
          const n = vnsNotice("正在安装 faster-whisper + opencc…（1–3 分钟）", 0);
          try {
            await plugin.installAsrDeps(false);
            plugin._asrDepsCheck = null;
          } finally { try { n.hide(); } catch (e) { /* ignore */ } }
          await rerender();
        });
      }
      if (row.id === "ytdlp" && (!row.ok || failed)) {
        mkAct("尝试安装", true, async () => {
          const n = vnsNotice("正在用 pip 安装/更新 yt-dlp…（约 1 分钟）", 0);
          try {
            const out = await plugin.installAsrDeps(false, { ytDlpOnly: true });
            if (out) vnsNotice(String(out).slice(-300), 9000);
          } finally { try { n.hide(); } catch (e) { /* ignore */ } }
          await rerender();
        });
      }
      if (row.id === "pdfjs" && (!row.ok || failed)) {
        mkAct("修复引擎", true, async () => {
          await plugin.repairPdfjs();
          await rerender();
        });
      }
      if (row.id === "localocr" && (!row.ok || failed)) {
        mkAct("安装", true, async () => {
        const n = vnsNotice("正在安装本地 OCR（rapidocr）…（约 1–2 分钟）", 0);
          try {
            await plugin.installOcrDeps();
            plugin._localOcrOk = undefined;
          } finally { try { n.hide(); } catch (e) { /* ignore */ } }
          await rerender();
        });
      }
      if (row.id === "llm" && !row.ok) mkAct("去配置", true, () => plugin.openSettingsTo("api"));
      if (row.id === "python" && !row.ok) mkAct("填 Python 路径", false, () => plugin.openSettingsTo("asr"));
      if (row.id === "accounts") {
        const biliOn = typeof plugin.hasBiliLogin === "function" ? !!plugin.hasBiliLogin() : false;
        const dyOn = typeof plugin.hasDouyinLogin === "function" ? !!plugin.hasDouyinLogin() : false;
        if (!biliOn) mkAct("B站登录", true, () => { try { plugin.openSettingsTo("play"); } catch (e) { /* ignore */ } });
        if (!dyOn) mkAct("抖音登录", true, async () => {
          const r = await plugin.probeDouyinCookies("https://www.douyin.com/user/self?from_tab_name=main", { relogin: false });
          if (r && r.ok) await rerender();
          else vnsNotice("还没登录成功：在登录窗口里完成扫码登录后再试", 5000);
        });
      }
    }
    const missingPdf = rows.filter((r) => r.id === "pdfjs" && !r.ok).length;
    const missingSoft = rows.filter((r) => r.id !== "pdfjs" && !r.ok && !r.optional).length;
    statusEl.setText(missingPdf
      ? "检测完成：PDF 引擎尚未就绪（其余缺的多为可选增强）"
      : (missingSoft
        ? `检测完成：播放 / 笔记 / PDF 核心就绪；还有 ${missingSoft} 项转录 / OCR 增强未安装`
        : "检测完成：播放 / 笔记 / PDF 核心组件都就位"));
  };

  const btn = card.createEl("button", { text: "重新检测" });
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = "检测中…";
    // 把所有探测缓存都清掉再探：以前只清 _asrDepsCheck，用户自己装完 rapidocr 点「重新检测」
    // 仍然显示未安装，只能重启 Obsidian。
    plugin._asrDepsCheck = null;
    plugin._localOcrOk = undefined;
    plugin._localOcrOkAt = 0;
    plugin._ytDlpCheck = null;
    try { await rerender(); } finally { btn.disabled = false; btn.textContent = "重新检测"; }
  };
  // 这个面板只在小窗口里用（用户是主动点开的），直接开探；设置页不再内联它
  Promise.resolve().then(() => rerender()).catch(() => {});
  return { rerender, statusEl };
}

async function fetchLlmModels(settings) {
  const base = String(settings.llmBaseUrl || "").trim().replace(/\/+$/, "");
  if (!base) throw new Error("先在「模型 API」分区填 Base URL");
  const headers = {};
  if (settings.llmApiKey) headers.Authorization = `Bearer ${settings.llmApiKey}`;
  let res;
  try {
    res = await requestUrlTimeout({ url: `${base}/models`, method: "GET", headers, throw: false }, 15000);
  } catch (e) {
    throw new Error(`请求失败（${(e && e.message) || e}）`);
  }
  if (!res || res.status >= 400) throw new Error(`HTTP ${res ? res.status : "无响应"}：服务商未返回模型列表`);
  let body = null;
  try { body = res.json || JSON.parse(res.text || "{}"); } catch (e) { /* ignore */ }
  const arr = body && (Array.isArray(body.data) ? body.data : Array.isArray(body.models) ? body.models : null);
  const ids = (arr || [])
    .map((m) => (typeof m === "string" ? m : (m && (m.id || m.name))))
    .filter((x) => typeof x === "string" && x);
  if (!ids.length) throw new Error("接口返回里没有模型列表（该服务商可能不支持 /models）");
  return Array.from(new Set(ids)).sort();
}

async function pickMagpieModel(base) {
  try {
    const res = await requestUrlTimeout({ url: `${String(base || "").replace(/\/+$/, "")}/models`, method: "GET", throw: false }, 8000);
    if (!res || res.status >= 400) return "";
    let body = null;
    try { body = res.json || JSON.parse(res.text || "{}"); } catch (e) { return ""; }
    const ids = (Array.isArray(body && body.data) ? body.data : [])
      .map((m) => (typeof m === "string" ? m : (m && m.id)))
      .filter(Boolean);
    return ids.find((id) => /deepseek-v4\.1-flash$/i.test(id)) || ids.find((id) => /deepseek/i.test(id)) || ids[0] || "";
  } catch (e) { swallow("magpie 模型列表", e); return ""; }
}

function addTokenUsage(settings, tag, usage, model) {
  if (!usage || typeof usage !== "object") return;
  const blank = () => ({ input: 0, cached: 0, output: 0, calls: 0 });
  const u = settings.tokenUsage || (settings.tokenUsage = { total: blank(), byTag: {}, byModel: {} });
  // 旧版本 / 手改过的 data.json 里账本可能缺字段，缺了就补，别让一次统计把整次生成炸掉
  if (!u.total || typeof u.total !== "object") u.total = blank();
  if (!u.byTag || typeof u.byTag !== "object") u.byTag = {};
  if (!u.byModel || typeof u.byModel !== "object") u.byModel = {};
  const inp = Number(usage.prompt_tokens) || 0;
  const out = Number(usage.completion_tokens) || 0;
  const cached = Number(usage.prompt_cache_hit_tokens ?? (usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens)) || 0;
  const add = (o) => { o.input += inp; o.cached += cached; o.output += out; o.calls += 1; };
  add(u.total);
  add(u.byTag[tag] || (u.byTag[tag] = blank()));
  add(u.byModel[model] || (u.byModel[model] = blank()));
  // 账本随设置落盘；2 秒内连续调用合并成一次写盘
  if (!ACTIVE_PLUGIN) return;
  clearTimeout(ACTIVE_PLUGIN._usageTimer);
  ACTIVE_PLUGIN._usageTimer = setTimeout(() => { try { ACTIVE_PLUGIN.saveSettings().catch((e) => swallow("保存设置", e)); } catch (e) { /* ignore */ } }, 2000);
}

function hashString(s) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
}

function pickRelevantTranscript(rows, question) {
  // 中文按 2 字滑窗、英文/数字按整词切关键词；疑问词 / 口语词（「什么」「时候」…）切完再滤掉
  const STOP = /^(什么|怎么|为什|如何|哪些|哪个|这个|那个|关于|请问|一下|时候|可以|是否|没有|吗|呢|的|了|是|有|和|与|及|或|在|把|被|对|给|从|到)$/;
  const words = new Set();
  for (const w of String(question || "").toLowerCase().match(/[a-z0-9_]{2,}|[\u4e00-\u9fa5]+/g) || []) {
    if (!/[\u4e00-\u9fa5]/.test(w)) { words.add(w); continue; }
    for (let i = 0; i + 2 <= w.length; i += 1) { const g = w.slice(i, i + 2); if (!STOP.test(g)) words.add(g); }
  }
  if (!words.size) return "";
  // 命中数 ≥ 2 的行才算相关（单个 2 字词太容易碰巧撞上）
  const score = rows.map(([t, s]) => {
    const low = String(s).toLowerCase();
    let n = 0;
    for (const w of words) if (low.includes(w)) n += 1;
    return n;
  });
  const hit = score.map((n, i) => (n >= 2 ? i : -1)).filter((i) => i >= 0);
  if (!hit.length) return "";
  const keep = new Set();
  for (const i of hit) for (let j = Math.max(0, i - 1); j <= Math.min(rows.length - 1, i + 1); j += 1) keep.add(j);
  return [...keep].sort((a, b) => a - b).map((i) => `[${fmtTime(rows[i][0])}] ${rows[i][1]}`).join("\n");
}

function summaryCacheKey(settings, meta, body, opts) {
  const tpl = opts && opts.article ? "a" : "v";
  // 实际用哪个模型/路由，键里就写哪个：切模型、切 magpie 后不能还吃旧缓存
  const mode = settings.magpieEnabled ? "m" : "d";
  const model = settings.noteModel || (settings.magpieEnabled ? settings.magpieModel : settings.llmModel) || "";
  const custom = String((opts && opts.article ? settings.promptDeepArticle : settings.promptDeep) || "").trim();
  // deepNotes 关掉后走的是简版模板，结果和深度笔记完全不同，必须算进 key
  const deep = settings.deepNotes !== false ? 1 : 0;
  // 自动标签也会改变输出（多一节「## 标签」），开关必须进 key，否则关掉后还吃老缓存
  const tags = settings.autoTags !== false ? 1 : 0;
  return hashString(JSON.stringify([tpl, mode, model, cheapModel(settings, ""), custom, deep, tags, meta && meta.title, opts && opts.withTimestamps ? 1 : 0, body.length, body]));
}

async function chat(settings, messages, opts = {}) {
  const useMagpie = !!settings.magpieEnabled;
  if (!useMagpie && !settings.llmApiKey) {
    throw new Error("还没配置模型 API Key（设置 → Video Note Studio；或开启「使用 magpie 路由」）");
  }
  const base = useMagpie
    ? (settings.magpieBaseUrl || "http://127.0.0.1:3425/v1")
    : settings.llmBaseUrl;
  const model = useMagpie
    ? (opts.model || settings.magpieModel || "auto/deepseek-v4.1-flash")
    : (opts.model || settings.llmModel);
  const headers = { "Content-Type": "application/json" };
  if (!useMagpie && settings.llmApiKey) headers.Authorization = `Bearer ${settings.llmApiKey}`;

  const url = `${String(base).replace(/\/+$/, "")}/chat/completions`;

  const call = async (modelId, maxTokens) => {
    // 模型接口挂起时命令会永久 pending，加一层超时（requestUrl 本身没有 deadline 参数）
    // 默认放宽到 180s：6000 token 的笔记在慢模型上 120s 不够，会被自己的超时掐断
    const timeoutMs = opts.timeoutMs || 180000;
    let timer = null;
    const res = await Promise.race([
      requestUrl({
        url, method: "POST", throw: false, headers,
        body: JSON.stringify({ model: modelId, messages, temperature: opts.temperature ?? 0.3, max_tokens: maxTokens || opts.maxTokens || 2048 }),
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`模型接口超时（${Math.round(timeoutMs / 1000)}s）`)), timeoutMs);
      }),
    ]).finally(() => { if (timer) clearTimeout(timer); });
    if (res.status >= 400) {
      const hint = useMagpie ? "（magpie 路由不可达？检查本地 magpie 服务是否在运行）" : "";
      throw new Error(`模型接口 ${res.status}${hint}: ${String(res.text || "").slice(0, 200)}`);
    }
    const data = res.json || JSON.parse(res.text || "{}");
    const msg = data.choices && data.choices[0] && data.choices[0].message;
    addTokenUsage(settings, opts.tag || "其他", data.usage, modelId);
    return (msg && msg.content ? msg.content : "").trim();
  };

  try {
    return await call(model);
  } catch (e) {
    const msg = String((e && e.message) || e);
    // ① 限流 / 网关抖动：等一会儿原样重试一次。分段提炼并发 3 批时最容易撞 429，
    //    不重试的话整段会直接失败，用户看到的是「摘要生成失败」
    if (/模型接口 (429|500|502|503|504)\b/.test(msg)) {
      // opts.retryWaitMs 只给测试用（默认仍是 1.5–3 秒随机）
      const wait = opts.retryWaitMs != null ? Number(opts.retryWaitMs) : 1500 + Math.floor(Math.random() * 1500);
      console.debug("[vns] 模型接口限流/抖动，", wait, "ms 后重试一次");
      await new Promise((r) => setTimeout(r, wait));
      try { return await call(model); } catch (e0) { /* 继续往下兜底 */ }
    }
    // ② magpie 里没有这个模型（路由组改名 / 默认值过期）→ 现场从 /v1/models 挑一个能用的再试
    if (useMagpie && /knows no model/i.test(msg)) {
      const alt = await pickMagpieModel(base);
      if (alt && alt !== model) {
        console.debug("[vns] magpie 没有模型", model, "→ 改用", alt);
        try { return await call(alt); } catch (e2) { /* 继续往下兜底 */ }
      }
    }
    // ③ 推理型模型把 max_tokens 全花在思考上（网关报 empty reply + limit）→ 放大额度再来一次
    const lim = msg.match(/limit was (\d+) tokens/i);
    if (lim) {
      const bigger = Math.min(16000, Math.max(4000, Number(lim[1]) * 3));
      console.debug("[vns] 模型额度被推理吃光，放大到", bigger);
      try { return await call(model, bigger); } catch (e3) { /* 继续往下兜底 */ }
    }
    // ④ 主模型挂了就换备用模型试一次；备用也没配就把原始错误抛上去
    const fb = String(settings.fallbackModel || "").trim();
    if (!fb || fb === model) throw e;
    console.debug("[vns] 主模型失败，改用备用模型", fb, msg);
    return await call(fb);
  }
}

// 子进程环境：不再读取 process.env（Obsidian 目录扫描把 process.env 列为「读取系统身份信息」警告）。
// 返回 undefined 时 spawn 会继承父进程环境；macOS 上 GUI 启动的 Obsidian PATH 常缺 Homebrew，
// 由 resolveExecutableBin() 在 spawn 前把裸命令名解析成已知目录里的绝对路径来解决。
function externalProcessEnv() {
  return undefined;
}

// 把裸命令名（如 "ffmpeg"、"yt-dlp"）解析成已知绝对目录里的可执行文件；找不到就原样返回走 PATH。
function resolveExecutableBin(bin) {
  try {
    const name = String(bin || "");
    if (!name || name.includes("/") || name.includes("\\") || !nodeFs || !nodePath || !nodeOs) return bin;
    const dirs = ["/opt/homebrew/bin", "/usr/local/bin", nodePath.join(nodeOs.homedir(), ".local", "bin")];
    for (const dir of dirs) {
      const cand = nodePath.join(dir, name);
      try { if (nodeFs.existsSync(cand)) return cand; } catch (e) { /* ignore */ }
    }
  } catch (e) { /* ignore */ }
  return bin;
}

function runProcess(bin, args, cwd, timeoutMs, env) {  return new Promise((resolve, reject) => {
    if (!cp) return reject(new Error("当前环境不能启动外部进程（仅桌面版支持）"));
    let out = "";
    let err = "";
    let timer = null;
    const p = cp.spawn(resolveExecutableBin(bin), args, { cwd, windowsHide: true, env: env ?? externalProcessEnv() });
    LIVE_PROCS.add(p);
    const done = () => { LIVE_PROCS.delete(p); if (timer) clearTimeout(timer); };
    if (timeoutMs) {
      timer = setTimeout(() => {
        try { p.kill(); } catch (e) { /* ignore */ }
        done();
        reject(new Error(`外部进程超时（${Math.round(timeoutMs / 1000)}s）`));
      }, timeoutMs);
    }
    p.stdout.on("data", (d) => { out += d.toString("utf8"); });
    p.stderr.on("data", (d) => { err += d.toString("utf8"); });
    p.on("error", (e) => { done(); reject(new Error(`无法运行 ${bin}：${e.message}`)); });
    p.on("close", (code) => {
      done();
      if (code === 0) resolve(out);
      else reject(new Error((err || `退出码 ${code}`).replace(/Cookie:[^\r\n]*/gi, "Cookie: [已隐藏]").trim().slice(-800)));
    });
  });
}

function runProcessBinary(bin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!cp) return reject(new Error("当前环境不能启动外部进程（仅桌面版支持）"));
    const bufs = [];
    let err = "";
    let timer = null;
    const p = cp.spawn(resolveExecutableBin(bin), args, { windowsHide: true, env: externalProcessEnv() });
    LIVE_PROCS.add(p);
    const done = () => { LIVE_PROCS.delete(p); if (timer) clearTimeout(timer); };
    if (timeoutMs) {
      timer = setTimeout(() => {
        try { p.kill(); } catch (e) { /* ignore */ }
        done();
        reject(new Error(`外部进程超时（${Math.round(timeoutMs / 1000)}s）`));
      }, timeoutMs);
    }
    p.stdout.on("data", (d) => bufs.push(d));
    p.stderr.on("data", (d) => { err += d.toString("utf8"); });
    p.on("error", (e) => { done(); reject(new Error(`无法运行 ${bin}：${e.message}`)); });
    p.on("close", (code) => {
      done();
      if (code === 0) resolve(Buffer.concat(bufs));
      else reject(new Error((err || `退出码 ${code}`).replace(/Cookie:[^\r\n]*/gi, "Cookie: [已隐藏]").trim().slice(-800)));
    });
  });
}

function frameHash(raw) {
  if (!raw || raw.length < 64) return [];
  const px = Array.from(raw.slice(0, 64));
  const mean = px.reduce((s, v) => s + v, 0) / 64;
  return px.map((v) => (v >= mean ? 1 : 0));
}

function brightMaskXor(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return 1;
  let on = 0;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] > 215;
    const y = b[i] > 215;
    if (x) on += 1;
    if (x !== y) diff += 1;
  }
  return on ? diff / on : 0;
}

async function mapLimit(items, limit, worker) {
  const out = new Array(items.length);
  let cursor = 0;
  const n = Math.max(1, Math.min(limit, items.length));
  const runners = [];
  for (let k = 0; k < n; k += 1) {
    runners.push((async () => {
      while (true) {
        const i = cursor;
        cursor += 1;
        if (i >= items.length) return;
        out[i] = await worker(items[i], i);
      }
    })());
  }
  await Promise.all(runners);
  return out;
}

function makeHostThrottle(minGapMs) {
  const last = new Map();
  return async function throttle(url) {
    let host = "default";
    try { host = new URL(String(url)).host || "default"; } catch (e) { /* ignore */ }
    const prev = last.get(host) || 0;
    const wait = prev + minGapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last.set(host, Date.now());
  };
}

async function writeTextAtomic(adapter, path, text) {
  const tmp = `${path}.tmp`;
  await adapter.write(tmp, text);
  try {
    if (typeof adapter.rename === "function") { await adapter.rename(tmp, path); return; }
  } catch (e) { /* 某些适配器不支持 rename，退化成覆盖写 */ }
  await adapter.write(path, text);
  try { if (await adapter.exists(tmp)) await adapter.remove(tmp); } catch (e) { /* ignore */ }
}

/**
 * EPUB 章节标题：优先 <h1>~<h3>，其次 <title>，再退正文第一行。
 * 都不行才用 zip 里的文件名（ch01.xhtml 这种当笔记标题很难看）。
 */
function epubChapterTitle(html) {
  const raw = String(html || "");
  const pick = (re) => {
    const m = re.exec(raw);
    if (!m) return "";
    const text = htmlToText(m[1]).replace(/\s+/g, " ").trim();
    return text.slice(0, 60);
  };
  return pick(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)
    || pick(/<title[^>]*>([\s\S]*?)<\/title>/i)
    || "";
}

function parseEpub(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const dec = new TextDecoder("utf-8");
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("不是合法的 EPUB（找不到 zip 目录）");
  const count = view.getUint16(eocd + 10, true);
  let off = view.getUint32(eocd + 16, true);
  const files = [];
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(off, true) !== 0x02014b50) break;
    const method = view.getUint16(off + 10, true);
    const csize = view.getUint32(off + 20, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOff = view.getUint32(off + 42, true);
    const name = dec.decode(bytes.subarray(off + 46, off + 46 + nameLen));
    files.push({ name, method, csize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  const readEntry = (entry) => {
    const lo = entry.localOff;
    const nameLen = view.getUint16(lo + 26, true);
    const extraLen = view.getUint16(lo + 28, true);
    const start = lo + 30 + nameLen + extraLen;
    const raw = bytes.subarray(start, start + entry.csize);
    if (entry.method === 0) return new TextDecoder("utf-8").decode(raw);
    return require("zlib").inflateRawSync(raw).toString("utf8");
  };
  const chapters = [];
  for (const f of files) {
    if (!/\.x?html?$/i.test(f.name)) continue;
    try {
      const html = readEntry(f);
      const text = htmlToText(html);
      if (text.length <= 200) continue;
      const firstLine = (text.split(/\r?\n/).find((l) => l.trim()) || "").trim().slice(0, 60);
      chapters.push({ name: epubChapterTitle(html) || firstLine || f.name, text, _path: f.name });
    } catch (e) { /* 跳过坏条目 */ }
  }
  // 按压缩包里的路径排（保留书的顺序），再把内部字段去掉
  chapters.sort((a, b) => a._path.localeCompare(b._path, undefined, { numeric: true }));
  return chapters.map((c) => ({ name: c.name, text: c.text }));
}

function splitChapters(text) {
  const parts = String(text).split(/\n(?=#{1,2}\s|第[一二三四五六七八九十百零\d]+[章回节]\s?)/);
  return parts.filter((p) => p.trim().length > 200).map((p) => {
    const first = p.trim().split(/\r?\n/)[0].replace(/^#+\s*/, "").slice(0, 60);
    return { name: first || "章节", text: p.trim() };
  });
}

/** B站分集下拉/卡片上的标签：P{page} {part} · {时长}（part/duration 可能缺） */
function biliPartLabel(part) {
  const page = Math.max(1, Math.floor(Number(part && part.page) || 1));
  const title = String((part && part.part) || "").trim();
  const dur = Math.max(0, Math.floor(Number(part && part.duration) || 0));
  return `P${page}${title ? " " + title : ""}${dur > 0 ? " · " + fmtTime(dur) : ""}`;
}
