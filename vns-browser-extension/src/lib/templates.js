/**
 * Templates and Markdown note composition.
 * The syntax is intentionally close to Obsidian Web Clipper:
 *   {{title}}  {{url}}  {{content}}  {{date:YYYY-MM-DD}}  {{tags}}
 * with a small filter pipeline: {{content|trim|slice:0,200}}.
 */

// Frontmatter 与 Video Note Studio 插件生成的笔记保持一致：
// 只有 title / source / author / tags 四个属性（插件 buildNote 的写法）。
const PLUGIN_PROPERTIES = [
  { name: "title", value: "{{title}}" },
  { name: "source", value: "{{url}}" },
  { name: "author", value: "{{author}}" },
];

export const BUILTIN_TEMPLATES = [
  {
    id: "article",
    name: "文章",
    description: "网页文章：标题 / 来源 / 作者 / 标签 + 正文，和插件生成的笔记格式一致。",
    match: ["*"],
    kind: "article",
    folder: "Clippings",
    noteName: "{{title}}",
    properties: PLUGIN_PROPERTIES,
    body: "{{content}}",
    includeHighlights: true,
    builtin: true,
  },
  {
    id: "video",
    name: "视频",
    description: "B站 / YouTube / 抖音 / TikTok 等视频页（也会自动识别其他网站的视频页）。保存后可在插件里运行「补全 Clippings 里的视频剪藏」补时间戳。",
    match: ["*youtube.com*", "*youtu.be*", "*bilibili.com*", "*b23.tv*", "*douyin.com*", "*tiktok.com*"],
    kind: "video",
    folder: "Clippings",
    noteName: "{{title}}",
    properties: PLUGIN_PROPERTIES,
    body: "{{content}}",
    includeHighlights: true,
    builtin: true,
  },
  {
    id: "social",
    name: "社交帖子",
    description: "知乎 / 微博 / 小红书 / X 等帖子：保留作者、时间与正文。",
    match: ["*zhihu.com*", "*weibo.com*", "*weibo.cn*", "*xiaohongshu.com*", "*x.com/*", "*twitter.com/*"],
    kind: "article",
    folder: "Clippings",
    noteName: "{{title}}",
    properties: PLUGIN_PROPERTIES,
    body: "{{content}}",
    includeHighlights: true,
    builtin: true,
  },
];

export const TEMPLATE_VARIABLES = [
  ["{{title}}", "页面标题"],
  ["{{url}}", "页面地址"],
  ["{{content}}", "正文（Markdown）"],
  ["{{author}}", "作者"],
  ["{{published}}", "发布时间"],
  ["{{description}}", "页面描述"],
  ["{{site}}", "站点名称"],
  ["{{domain}}", "域名"],
  ["{{image}}", "封面图地址"],
  ["{{favicon}}", "站点图标地址"],
  ["{{selection}}", "选中的纯文本"],
  ["{{highlights}}", "选中的 Markdown（引用块）"],
  ["{{tags}}", "标签（正文里渲染为 #标签）"],
  ["{{date}} / {{date:YYYY-MM-DD}}", "当前日期，可自定义格式"],
  ["{{time}} / {{datetime}}", "当前时间"],
  ["{{wordCount}}", "字数"],
  ["{{readingMinutes}}", "预计阅读分钟数"],
  ["{{language}}", "页面语言"],
];

const FILTER_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function normalizeTags(input) {
  const raw = Array.isArray(input) ? input.join(",") : String(input == null ? "" : input);
  const parts = raw.split(/[,，;；\n]+|\s+/).map((s) => s.trim().replace(/^#+/, "").replace(/\s+/g, "-")).filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const p of parts) {
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= 30) break;
  }
  return out;
}

export function formatDate(date, format = "YYYY-MM-DD") {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  const pad = (n, len = 2) => String(n).padStart(len, "0");
  const map = {
    YYYY: String(d.getFullYear()),
    YY: String(d.getFullYear()).slice(-2),
    MM: pad(d.getMonth() + 1),
    M: String(d.getMonth() + 1),
    DD: pad(d.getDate()),
    D: String(d.getDate()),
    HH: pad(d.getHours()),
    H: String(d.getHours()),
    mm: pad(d.getMinutes()),
    m: String(d.getMinutes()),
    ss: pad(d.getSeconds()),
    s: String(d.getSeconds()),
  };
  return String(format || "YYYY-MM-DD").replace(/YYYY|YY|MM|M|DD|D|HH|H|mm|m|ss|s/g, (t) => map[t] ?? t);
}

function parseFilterArgs(expr) {
  const out = [];
  let cur = "";
  let quote = "";
  let depth = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (quote) {
      if (ch === "\\" && i + 1 < expr.length) {
        cur += expr[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = "";
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim() || out.length) out.push(cur.trim());
  return out;
}

function applyFilter(value, expr) {
  const s = String(value == null ? "" : value);
  const idx = expr.indexOf(":");
  const name = (idx >= 0 ? expr.slice(0, idx) : expr).trim().toLowerCase();
  const argRaw = idx >= 0 ? expr.slice(idx + 1) : "";
  const args = parseFilterArgs(argRaw);
  switch (name) {
    case "trim": return s.trim();
    case "lower": return s.toLowerCase();
    case "upper": return s.toUpperCase();
    case "capitalize": return s ? s[0].toUpperCase() + s.slice(1) : s;
    case "slice": {
      const start = Number(args[0]) || 0;
      const end = args.length > 1 && args[1] !== "" ? Number(args[1]) : undefined;
      return s.slice(start, end);
    }
    case "truncate": {
      const n = Number(args[0]) || 200;
      return s.length > n ? `${s.slice(0, n)}…` : s;
    }
    case "default": return s.trim() ? s : (args[0] || "");
    case "replace": return args.length >= 2 ? s.split(args[0]).join(args[1]) : s;
    case "prefix": return args[0] ? args[0] + s : s;
    case "suffix": return args[0] ? s + args[0] : s;
    case "strip": return s.replace(/[#>*_`~\-[\]()]/g, " ").replace(/\s+/g, " ").trim();
    case "urlencode": return encodeURIComponent(s);
    case "regex": {
      // regex:pattern,replacement 或 regex:/pattern/flags,replacement；非法表达式回退为原样。
      if (args.length < 2) return s;
      const pat = args[0];
      const repl = args.slice(1).join(",");
      const m = pat.match(/^\/(.*)\/([a-z]*)$/);
      try { return s.replace(m ? new RegExp(m[1], m[2]) : new RegExp(pat, "g"), repl); } catch { return s; }
    }
    default: return s;
  }
}

function resolveVariable(name, context) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  // date:FORMAT / time:FORMAT
  const colon = raw.indexOf(":");
  if (colon > 0) {
    const head = raw.slice(0, colon).trim();
    const fmt = raw.slice(colon + 1).trim();
    if (head === "date") return formatDate(context.__now || new Date(), fmt || "YYYY-MM-DD");
    if (head === "time") return formatDate(context.__now || new Date(), fmt || "HH:mm");
    if (head === "datetime") return formatDate(context.__now || new Date(), fmt || "YYYY-MM-DD HH:mm");
  }
  if (raw === "tags") {
    const tags = normalizeTags(context.tags);
    return tags.map((t) => `#${t}`).join(" ");
  }
  const v = context[raw];
  return v == null ? "" : String(v);
}

/** Evaluate one conditional block expression: comparisons == != > < >= <= contains with && / || / !. */
function evalCondition(expr, context) {
  const raw = String(expr || "").trim();
  if (!raw) return false;
  for (const piece of raw.split("||")) {
    let ok = true;
    for (const atom of piece.split("&&")) {
      if (!evalAtom(atom, context)) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

function evalAtom(atom, context) {
  const s = atom.trim();
  if (/^!/.test(s)) return !evalAtom(s.slice(1), context);
  const cmp = s.match(/^(.*?)\s+(==|!=|>=|<=|>|<|contains)\s+(.*)$/);
  if (cmp) {
    const left = parseOperand(cmp[1], context);
    const right = parseOperand(cmp[3], context);
    switch (cmp[2]) {
      case "==": return String(left) === String(right);
      case "!=": return String(left) !== String(right);
      case "contains": return String(left).includes(String(right));
      default: {
        const a = Number(left);
        const b = Number(right);
        return cmp[2] === ">" ? a > b : cmp[2] === "<" ? a < b : cmp[2] === ">=" ? a >= b : a <= b;
      }
    }
  }
  const val = parseOperand(s, context);
  return !(val === "" || val === "false" || val === "0");
}

function parseOperand(raw, context) {
  const s = raw.trim();
  const q = s.match(/^(['"])(.*)\1$/);
  if (q) return q[2];
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  let value = resolveVariable(s, context);
  if (!value && s.includes("|")) {
    const parts = s.split("|").map((x) => x.trim());
    value = resolveVariable(parts[0], context);
    for (const f of parts.slice(1)) value = applyFilter(value, f);
  }
  return value;
}

/** Conditional blocks: {{#if expr}}...{{else}}...{{/if}} and {{#unless expr}}...{{/unless}} (innermost first). */
function applyConditionals(text, context) {
  let out = String(text);
  const block = /\{\{#(if|unless)\s+([^}]+)\}\}([\s\S]*?)\{\{\/(if|unless)\}\}/;
  for (let guard = 0; guard < 200; guard += 1) {
    const m = out.match(block);
    if (!m) break;
    const pass = m[1] === "unless" ? !evalCondition(m[2], context) : evalCondition(m[2], context);
    const parts = m[3].split(/\{\{else\}\}/);
    const chosen = pass ? parts[0] : (parts[1] == null ? "" : parts[1]);
    out = out.slice(0, m.index) + chosen + out.slice(m.index + m[0].length);
  }
  return out;
}

export /* B7: template compile cache. The {{var|filter}} expression is parsed once per
 * template string and cached (bounded), so repeated renders skip the scanner. */
const templateCache = new Map();
const TEMPLATE_CACHE_MAX = 256;

function parseVariableExpr(expr) {
  const cached = templateCache.get(expr);
  if (cached) return cached;
  const parts = [];
  let cur = "";
  let quote = "";
  let inRegex = false;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "/" && /regex\s*:\s*$/.test(cur)) inRegex = !inRegex;
    if (ch === "\\" && inRegex) { cur += ch; if (i + 1 < expr.length) { cur += expr[i + 1]; i += 1; } continue; }
    if (ch === "|" && !inRegex) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  parts.push(cur.trim());
  if (templateCache.size >= TEMPLATE_CACHE_MAX) templateCache.clear();
  templateCache.set(expr, parts);
  return parts;
}

function renderStringInner(template, context) {
  return applyConditionals(String(template == null ? "" : template), context).replace(FILTER_RE, (_, expr) => {
    const parts = parseVariableExpr(expr);
    let value = resolveVariable(parts[0], context);
    for (const filter of parts.slice(1)) {
      if (filter) value = applyFilter(value, filter);
    }
    return value;
  });
}

export function renderString(template, context) {
  return renderStringInner(template, context);
}

export function compileTemplate(template) {
  const text = String(template == null ? "" : template);
  return { raw: text, render: (ctx) => renderStringInner(text, ctx) };
}



export function buildContext(page, extras = {}) {
  const url = String(page.url || page.pageUrl || "");
  let domain = "";
  try {
    domain = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* ignore */
  }
  const now = extras.__now instanceof Date ? extras.__now : new Date();
  const ctx = {
    title: page.title || "未命名页面",
    url,
    content: page.content || page.contentMarkdown || "",
    author: page.author || "",
    published: page.published || "",
    description: page.description || "",
    site: page.site || domain,
    domain,
    image: page.image || "",
    favicon: page.favicon || "",
    selection: page.selection || "",
    selectionMarkdown: page.selectionMarkdown || "",
    highlights: page.highlights || page.selectionMarkdown || "",
    highlightCount: String(Array.isArray(page.highlightList) ? page.highlightList.length : 0),
    hasHighlights: Array.isArray(page.highlightList) ? (page.highlightList.length > 0 ? "true" : "") : (page.highlights ? "true" : ""),
    tags: "",
    date: formatDate(now, "YYYY-MM-DD"),
    time: formatDate(now, "HH:mm"),
    datetime: formatDate(now, "YYYY-MM-DD HH:mm"),
    wordCount: String(page.wordCount || 0),
    readingMinutes: String(page.readingMinutes || 0),
    language: page.language || "",
    excerpt: page.excerpt || "",
    __now: now,
    ...extras,
  };
  return ctx;
}

export function templateMatches(template, url) {
  const patterns = Array.isArray(template.match) ? template.match : [];
  if (!patterns.length) return false;
  const u = String(url || "");
  for (const pattern of patterns) {
    const p = String(pattern || "").trim();
    if (!p) continue;
    if (p === "*") return true;
    if (p.startsWith("/") && p.lastIndexOf("/") > 0) {
      try {
        const end = p.lastIndexOf("/");
        if (new RegExp(p.slice(1, end), p.slice(end + 1)).test(u)) return true;
      } catch {
        /* ignore bad regex */
      }
      continue;
    }
    const re = new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
    if (re.test(u)) return true;
  }
  return false;
}

export function allTemplates(customTemplates) {
  return [...(Array.isArray(customTemplates) ? customTemplates : []), ...BUILTIN_TEMPLATES];
}

export function findTemplate(templates, id) {
  return (templates || []).find((t) => t.id === id) || BUILTIN_TEMPLATES[0];
}

export function pickTemplate(templates, url, preferredId = "", pageType = "") {
  const list = templates && templates.length ? templates : BUILTIN_TEMPLATES;
  const domainHit = pickDomainTemplate(list, url);
  if (domainHit) return domainHit;
  const preferred = preferredId ? list.find((t) => t.id === preferredId) : null;
  // A user-selected default wins only when it matches this URL (or its type);
  // otherwise fall through to automatic matching so a "video" default does not
  // capture articles.
  if (preferred && (templateMatches(preferred, url) || (pageType && preferred.kind === pageType))) return preferred;
  // Auto-detected page type beats URL patterns: a video page on an unknown host
  // still gets the video template, an article on youtube.com still gets article.
  if (pageType === "video" || pageType === "article") {
    const byKind = list.find((t) => t.kind === pageType);
    if (byKind && (templateMatches(byKind, url) || byKind.id === pageType)) return byKind;
  }
  // Prefer specific URL patterns over the catch-all "*" template.
  const specificity = (t) => {
    const patterns = Array.isArray(t.match) ? t.match : [];
    if (!patterns.length) return 0;
    let score = 0;
    for (const p of patterns) {
      if (p === "*") continue;
      score = Math.max(score, String(p).replace(/\*/g, "").length + 1);
    }
    return score;
  };
  const ordered = [...list].sort((a, b) => specificity(b) - specificity(a));
  for (const t of ordered) {
    if (templateMatches(t, url)) return t;
  }
  return list.find((t) => t.id === "article") || list[0];
}

/** 按域名覆盖模板：template.domains 形如 ["zhihu.com", "*.mp.weixin.qq.com"]，命中时优先于内置/默认模板。 */
export function templateDomainMatches(template, url) {
  const domains = Array.isArray(template && template.domains) ? template.domains : [];
  if (!domains.length) return false;
  let host = "";
  try { host = new URL(String(url || "")).hostname.toLowerCase(); } catch { return false; }
  return domains.some((d) => {
    const want = String(d || "").trim().toLowerCase();
    if (!want) return false;
    if (want.startsWith("*.")) { const base = want.slice(2); return host === base || host.endsWith("." + base); }
    return host === want || host.endsWith("." + want);
  });
}

/** 域名覆盖优先（与模板选择、pageType 无关），没有命中则返回 null。 */
export function pickDomainTemplate(templates, url) {
  const list = templates && templates.length ? templates : BUILTIN_TEMPLATES;
  for (const t of list) if (templateDomainMatches(t, url)) return t;
  return null;
}

export function sanitizeFilename(name, fallback = "未命名剪藏") {
  let s = String(name == null ? "" : name)
    .replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 120)
    .trim();
  if (!s || s === "." || s === "..") s = fallback || "未命名剪藏";
  return s;
}

export function sanitizeFolder(folder, fallback = "Clippings") {
  const raw = String(folder == null ? "" : folder).replace(/\\/g, "/");
  const segs = [];
  for (const part of raw.split("/")) {
    const s = part.replace(/[:*?"<>|#^[\]\p{Cc}]/gu, " ").replace(/\s+/g, " ").trim();
    if (!s || s === "." || s === "..") continue;
    segs.push(s.slice(0, 80));
  }
  const out = segs.join("/").replace(/^\/+|\/+$/g, "");
  return out || fallback || "Clippings";
}

function yamlKey(name) {
  const s = String(name || "").trim();
  if (!/^[A-Za-z0-9_\-\u3400-\u9fff][A-Za-z0-9_\-\u3400-\u9fff ]*$/.test(s)) return "";
  return s;
}

function yamlScalar(value) {
  return JSON.stringify(String(value == null ? "" : value));
}

export function renderHighlights(markdown) {
  const text = String(markdown || "").trim();
  if (!text) return "";
  return text.split(/\n{2,}/).map((block) => {
    const lines = block.split(/\n/);
    return lines.map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
  }).join("\n>\n");
}

export function renderFrontmatter(properties, tags, extraFrontmatter = "") {
  const lines = ["---"];
  const seen = new Set();
  for (const prop of properties || []) {
    const key = yamlKey(prop.name);
    if (!key || key === "tags" || seen.has(key)) continue;
    const value = prop.value;
    if (Array.isArray(value)) {
      if (!value.length) continue;
      lines.push(`${key}:`);
      for (const v of value) lines.push(`  - ${yamlScalar(v)}`);
    } else if (value != null && String(value).trim() !== "") {
      lines.push(`${key}: ${yamlScalar(value)}`);
    } else {
      continue;
    }
    seen.add(key);
  }
  // 与插件设置「自定义 Frontmatter」同规则：每行 `键: 值`（或 `键=值`），已有同名属性不覆盖。
  for (const raw of String(extraFrontmatter || "").split(/\r?\n/)) {
    const line = String(raw || "").trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.search(/[:=]/);
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    const val = line.slice(i + 1).trim();
    if (!/^[\w\u4e00-\u9fff][\w\u4e00-\u9fff.-]*$/.test(key)) continue;
    if (seen.has(key) || key === "tags") continue;
    seen.add(key);
    lines.push(val === "" ? `${key}:` : `${key}: ${val}`);
  }
  const tagList = normalizeTags(tags);
  if (tagList.length) {
    lines.push("tags:");
    for (const t of tagList) lines.push(`  - ${yamlScalar(t)}`);
  }
  lines.push("---");
  return lines.join("\n");
}

function templateUsesHighlights(template) {
  return /\{\{\s*(?:[^|}]*\|)*[^|}]*highlights/i.test(String(template.body || ""));
}

export function renderBody(template, context, extras = {}) {
  let body = renderString(template.body || "{{content}}", context);
  const highlights = String(context.highlights || "").trim();
  if (extras.includeHighlights !== false && template.includeHighlights !== false && highlights && !templateUsesHighlights(template)) {
    body = `${body.trimEnd()}\n\n## 高亮\n\n${renderHighlights(highlights)}`;
  }
  return body.trim();
}

/**
 * Build the final Markdown note.
 * @param {object} args
 * @param {object} args.template
 * @param {object} args.context
 * @param {Record<string,string>} [args.propertyValues]
 * @param {string|string[]} [args.tags]
 * @param {string} [args.folder]
 * @param {string} [args.noteName]
 * @param {string} [args.bodyOverride] - use an edited body verbatim
 * @param {boolean} [args.bodyDirty]
 */
export function buildNote(args) {
  const template = args.template || BUILTIN_TEMPLATES[0];
  const tags = normalizeTags(args.tags != null ? args.tags : args.context.tags);
  const context = { ...args.context, tags };
  const properties = [];
  for (const def of template.properties || []) {
    const name = String(def.name || "").trim();
    if (!name || name === "tags") continue;
    const raw = args.propertyValues && Object.prototype.hasOwnProperty.call(args.propertyValues, name)
      ? args.propertyValues[name]
      : def.value;
    let value = String(raw == null ? "" : raw);
    // Only template-defined values contain placeholders. User-typed values are literal.
    if (!args.propertyValues || !Object.prototype.hasOwnProperty.call(args.propertyValues, name)) {
      value = renderString(value, context);
    }
    properties.push({ name, value });
  }
  const folder = sanitizeFolder(args.folder != null ? args.folder : renderString(template.folder || "Clippings", context), "Clippings");
  const noteName = sanitizeFilename(
    args.noteName != null ? args.noteName : renderString(template.noteName || "{{title}}", context),
    context.title || "未命名剪藏",
  );
  let body;
  if (args.bodyOverride != null && args.bodyDirty) {
    body = String(args.bodyOverride).trim();
  } else {
    body = renderBody(template, context, { includeHighlights: args.includeHighlights });
    if (args.bodyOverride != null && !args.bodyDirty) body = String(args.bodyOverride).trim();
  }
  const frontmatter = renderFrontmatter(properties, tags, args.extraFrontmatter || "");
  const markdown = `${frontmatter}\n\n${body}\n`;
  return {
    markdown,
    body,
    properties,
    tags,
    folder,
    noteName,
    filename: `${noteName}.md`,
    sourceUrl: context.url || "",
    title: context.title || noteName,
  };
}

export function newTemplate(partial = {}) {
  const id = partial.id || `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    name: partial.name || "自定义模板",
    description: partial.description || "",
    match: Array.isArray(partial.match) ? partial.match : String(partial.match || "").split(/\n+/).map((s) => s.trim()).filter(Boolean),
    domains: Array.isArray(partial.domains) ? partial.domains.map((d) => String(d).trim().toLowerCase()).filter(Boolean) : String(partial.domains || "").split(/\n+/).map((s) => s.trim().toLowerCase()).filter(Boolean),
    folder: partial.folder || "Clippings",
    noteName: partial.noteName || "{{title}}",
    properties: Array.isArray(partial.properties) ? partial.properties : [],
    body: partial.body || "{{content}}",
    includeHighlights: partial.includeHighlights !== false,
    builtin: false,
    createdAt: partial.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function cloneTemplate(template, overrides = {}) {
  return newTemplate({
    ...template,
    id: undefined,
    name: `${template.name} 副本`,
    builtin: false,
    ...overrides,
  });
}

/** Convert "key: value" lines (template editor) to properties. */
export function parsePropertiesText(text) {
  const out = [];
  for (const line of String(text || "").split(/\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf(":");
    if (idx <= 0) continue;
    out.push({ name: trimmed.slice(0, idx).trim(), value: trimmed.slice(idx + 1).trim() });
  }
  return out;
}

export function propertiesToText(properties) {
  return (properties || []).map((p) => `${p.name}: ${p.value}`).join("\n");
}
