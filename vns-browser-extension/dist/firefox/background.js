(() => {
  // src/lib/browser.js
  var root = typeof globalThis !== "undefined" ? globalThis : self;
  var api = root.browser ?? root.chrome;
  var isFirefox = !!(root.browser && !root.chrome);
  var runtimeId = api?.runtime?.id || "unknown";
  async function getActiveTab() {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    return tabs && tabs[0] ? tabs[0] : null;
  }
  async function getTab(tabId) {
    if (tabId == null) return null;
    try {
      return await api.tabs.get(Number(tabId));
    } catch {
      return null;
    }
  }
  function isRestrictedUrl(url) {
    const u = String(url || "");
    return !u || /^(chrome|edge|about|brave|opera|vivaldi|view-source|moz-extension|chrome-extension|devtools|file):/i.test(u) || /^https?:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|addons\.mozilla\.org)/i.test(u);
  }

  // src/lib/templates.js
  var PLUGIN_PROPERTIES = [
    { name: "title", value: "{{title}}" },
    { name: "source", value: "{{url}}" },
    { name: "author", value: "{{author}}" }
  ];
  var BUILTIN_TEMPLATES = [
    {
      id: "article",
      name: "\u6587\u7AE0",
      description: "\u7F51\u9875\u6587\u7AE0\uFF1A\u6807\u9898 / \u6765\u6E90 / \u4F5C\u8005 / \u6807\u7B7E + \u6B63\u6587\uFF0C\u548C\u63D2\u4EF6\u751F\u6210\u7684\u7B14\u8BB0\u683C\u5F0F\u4E00\u81F4\u3002",
      match: ["*"],
      kind: "article",
      folder: "Clippings",
      noteName: "{{title}}",
      properties: PLUGIN_PROPERTIES,
      body: "{{content}}",
      includeHighlights: true,
      builtin: true
    },
    {
      id: "video",
      name: "\u89C6\u9891",
      description: "B\u7AD9 / YouTube / \u6296\u97F3 / TikTok \u7B49\u89C6\u9891\u9875\uFF08\u4E5F\u4F1A\u81EA\u52A8\u8BC6\u522B\u5176\u4ED6\u7F51\u7AD9\u7684\u89C6\u9891\u9875\uFF09\u3002\u4FDD\u5B58\u540E\u53EF\u5728\u63D2\u4EF6\u91CC\u8FD0\u884C\u300C\u8865\u5168 Clippings \u91CC\u7684\u89C6\u9891\u526A\u85CF\u300D\u8865\u65F6\u95F4\u6233\u3002",
      match: ["*youtube.com*", "*youtu.be*", "*bilibili.com*", "*b23.tv*", "*douyin.com*", "*tiktok.com*"],
      kind: "video",
      folder: "Clippings",
      noteName: "{{title}}",
      properties: PLUGIN_PROPERTIES,
      body: "{{content}}",
      includeHighlights: true,
      builtin: true
    },
    {
      id: "social",
      name: "\u793E\u4EA4\u5E16\u5B50",
      description: "\u77E5\u4E4E / \u5FAE\u535A / \u5C0F\u7EA2\u4E66 / X \u7B49\u5E16\u5B50\uFF1A\u4FDD\u7559\u4F5C\u8005\u3001\u65F6\u95F4\u4E0E\u6B63\u6587\u3002",
      match: ["*zhihu.com*", "*weibo.com*", "*weibo.cn*", "*xiaohongshu.com*", "*x.com/*", "*twitter.com/*"],
      kind: "article",
      folder: "Clippings",
      noteName: "{{title}}",
      properties: PLUGIN_PROPERTIES,
      body: "{{content}}",
      includeHighlights: true,
      builtin: true
    }
  ];
  var FILTER_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;
  function normalizeTags(input) {
    const raw = Array.isArray(input) ? input.join(",") : String(input == null ? "" : input);
    const parts = raw.split(/[,，;；\n]+|\s+/).map((s) => s.trim().replace(/^#+/, "").replace(/\s+/g, "-")).filter(Boolean);
    const seen = /* @__PURE__ */ new Set();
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
  function formatDate(date, format = "YYYY-MM-DD") {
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
      s: String(d.getSeconds())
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
      case "trim":
        return s.trim();
      case "lower":
        return s.toLowerCase();
      case "upper":
        return s.toUpperCase();
      case "capitalize":
        return s ? s[0].toUpperCase() + s.slice(1) : s;
      case "slice": {
        const start = Number(args[0]) || 0;
        const end = args.length > 1 && args[1] !== "" ? Number(args[1]) : void 0;
        return s.slice(start, end);
      }
      case "truncate": {
        const n = Number(args[0]) || 200;
        return s.length > n ? `${s.slice(0, n)}\u2026` : s;
      }
      case "default":
        return s.trim() ? s : args[0] || "";
      case "replace":
        return args.length >= 2 ? s.split(args[0]).join(args[1]) : s;
      case "prefix":
        return args[0] ? args[0] + s : s;
      case "suffix":
        return args[0] ? s + args[0] : s;
      case "strip":
        return s.replace(/[#>*_`~\-\[\]()]/g, " ").replace(/\s+/g, " ").trim();
      case "urlencode":
        return encodeURIComponent(s);
      default:
        return s;
    }
  }
  function resolveVariable(name, context) {
    const raw = String(name || "").trim();
    if (!raw) return "";
    const colon = raw.indexOf(":");
    if (colon > 0) {
      const head = raw.slice(0, colon).trim();
      const fmt = raw.slice(colon + 1).trim();
      if (head === "date") return formatDate(context.__now || /* @__PURE__ */ new Date(), fmt || "YYYY-MM-DD");
      if (head === "time") return formatDate(context.__now || /* @__PURE__ */ new Date(), fmt || "HH:mm");
      if (head === "datetime") return formatDate(context.__now || /* @__PURE__ */ new Date(), fmt || "YYYY-MM-DD HH:mm");
    }
    if (raw === "tags") {
      const tags = normalizeTags(context.tags);
      return tags.map((t) => `#${t}`).join(" ");
    }
    const v = context[raw];
    return v == null ? "" : String(v);
  }
  function renderString(template, context) {
    return String(template == null ? "" : template).replace(FILTER_RE, (_, expr) => {
      const parts = [];
      let cur = "";
      let quote = "";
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
        if (ch === "|") {
          parts.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      parts.push(cur.trim());
      let value = resolveVariable(parts[0], context);
      for (const filter of parts.slice(1)) {
        if (filter) value = applyFilter(value, filter);
      }
      return value;
    });
  }
  function buildContext(page, extras = {}) {
    const url = String(page.url || page.pageUrl || "");
    let domain = "";
    try {
      domain = new URL(url).hostname.replace(/^www\./, "");
    } catch {
    }
    const now = extras.__now instanceof Date ? extras.__now : /* @__PURE__ */ new Date();
    const ctx = {
      title: page.title || "\u672A\u547D\u540D\u9875\u9762",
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
      tags: "",
      date: formatDate(now, "YYYY-MM-DD"),
      time: formatDate(now, "HH:mm"),
      datetime: formatDate(now, "YYYY-MM-DD HH:mm"),
      wordCount: String(page.wordCount || 0),
      readingMinutes: String(page.readingMinutes || 0),
      language: page.language || "",
      excerpt: page.excerpt || "",
      __now: now,
      ...extras
    };
    return ctx;
  }
  function templateMatches(template, url) {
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
        }
        continue;
      }
      const re = new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      if (re.test(u)) return true;
    }
    return false;
  }
  function allTemplates(customTemplates) {
    return [...Array.isArray(customTemplates) ? customTemplates : [], ...BUILTIN_TEMPLATES];
  }
  function pickTemplate(templates, url, preferredId = "", pageType = "") {
    const list = templates && templates.length ? templates : BUILTIN_TEMPLATES;
    const preferred = preferredId ? list.find((t) => t.id === preferredId) : null;
    if (preferred && (templateMatches(preferred, url) || pageType && preferred.kind === pageType)) return preferred;
    if (pageType === "video" || pageType === "article") {
      const byKind = list.find((t) => t.kind === pageType);
      if (byKind && (templateMatches(byKind, url) || byKind.id === pageType)) return byKind;
    }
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
  function sanitizeFilename(name, fallback = "\u672A\u547D\u540D\u526A\u85CF") {
    let s = String(name == null ? "" : name).replace(/[\\/:*?"<>|#^\[\]\u0000-\u001f]/g, " ").replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 120).trim();
    if (!s || s === "." || s === "..") s = fallback || "\u672A\u547D\u540D\u526A\u85CF";
    return s;
  }
  function sanitizeFolder(folder, fallback = "Clippings") {
    const raw = String(folder == null ? "" : folder).replace(/\\/g, "/");
    const segs = [];
    for (const part of raw.split("/")) {
      const s = part.replace(/[:*?"<>|#^\[\]\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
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
  function renderHighlights(markdown) {
    const text = String(markdown || "").trim();
    if (!text) return "";
    return text.split(/\n{2,}/).map((block) => {
      const lines = block.split(/\n/);
      return lines.map((line) => line.trim() ? `> ${line}` : ">").join("\n");
    }).join("\n>\n");
  }
  function renderFrontmatter(properties, tags, extraFrontmatter = "") {
    const lines = ["---"];
    const seen = /* @__PURE__ */ new Set();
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
  function renderBody(template, context, extras = {}) {
    let body = renderString(template.body || "{{content}}", context);
    const highlights = String(context.highlights || "").trim();
    if (extras.includeHighlights !== false && template.includeHighlights !== false && highlights && !templateUsesHighlights(template)) {
      body = `${body.trimEnd()}

## \u9AD8\u4EAE

${renderHighlights(highlights)}`;
    }
    return body.trim();
  }
  function buildNote(args) {
    const template = args.template || BUILTIN_TEMPLATES[0];
    const tags = normalizeTags(args.tags != null ? args.tags : args.context.tags);
    const context = { ...args.context, tags };
    const properties = [];
    for (const def of template.properties || []) {
      const name = String(def.name || "").trim();
      if (!name || name === "tags") continue;
      const raw = args.propertyValues && Object.prototype.hasOwnProperty.call(args.propertyValues, name) ? args.propertyValues[name] : def.value;
      let value = String(raw == null ? "" : raw);
      if (!args.propertyValues || !Object.prototype.hasOwnProperty.call(args.propertyValues, name)) {
        value = renderString(value, context);
      }
      properties.push({ name, value });
    }
    const folder = sanitizeFolder(args.folder != null ? args.folder : renderString(template.folder || "Clippings", context), "Clippings");
    const noteName = sanitizeFilename(
      args.noteName != null ? args.noteName : renderString(template.noteName || "{{title}}", context),
      context.title || "\u672A\u547D\u540D\u526A\u85CF"
    );
    let body;
    if (args.bodyOverride != null && args.bodyDirty) {
      body = String(args.bodyOverride).trim();
    } else {
      body = renderBody(template, context, { includeHighlights: args.includeHighlights });
      if (args.bodyOverride != null && !args.bodyDirty) body = String(args.bodyOverride).trim();
    }
    const frontmatter = renderFrontmatter(properties, tags, args.extraFrontmatter || "");
    const markdown = `${frontmatter}

${body}
`;
    return {
      markdown,
      body,
      properties,
      tags,
      folder,
      noteName,
      filename: `${noteName}.md`,
      sourceUrl: context.url || "",
      title: context.title || noteName
    };
  }

  // src/lib/settings.js
  var STORAGE_KEYS = {
    settings: "vns.settings",
    draftPrefix: "vns.draft.",
    pendingPrefix: "vns.pending."
  };
  var DEFAULT_SETTINGS = {
    schema: 1,
    // Bridge connection (token is obtained from the Obsidian plugin pairing code)
    bridgeToken: "",
    bridgePort: 0,
    bridgeConnectedAt: 0,
    bridgeClientId: "",
    // Clipping
    defaultTemplateId: "",
    defaultFolder: "Clippings",
    saveMode: "create",
    // create | overwrite | append
    openAfterSave: true,
    includeHighlights: true,
    downloadImages: false,
    // Cookie capture UI
    preferLoginCookies: true,
    lastCookieCapture: null,
    // { siteId, siteLabel, names: string[], at } — metadata only
    // Custom templates
    customTemplates: [],
    // Recent clips metadata
    recentClips: [],
    onboardingSeen: false
  };
  async function getSettings() {
    const raw = await api.storage.local.get(STORAGE_KEYS.settings);
    const stored = raw && raw[STORAGE_KEYS.settings] ? raw[STORAGE_KEYS.settings] : {};
    return { ...DEFAULT_SETTINGS, ...stored };
  }
  async function saveSettings(patch) {
    const current = await getSettings();
    const next = { ...current, ...patch };
    await api.storage.local.set({ [STORAGE_KEYS.settings]: next });
    return next;
  }
  async function saveDraft(draft) {
    const id = draft.id || crypto.randomUUID();
    const value = { ...draft, id, createdAt: draft.createdAt || Date.now() };
    await api.storage.local.set({ [`${STORAGE_KEYS.draftPrefix}${id}`]: value });
    return value;
  }
  async function deleteDraft(id) {
    await api.storage.local.remove(`${STORAGE_KEYS.draftPrefix}${id}`);
  }
  async function cleanupDrafts(maxAgeMs = 24 * 60 * 60 * 1e3) {
    const all = await api.storage.local.get(null);
    const now = Date.now();
    const remove = [];
    for (const [key, value] of Object.entries(all || {})) {
      if (key.startsWith(STORAGE_KEYS.draftPrefix) && value && now - Number(value.createdAt || 0) > maxAgeMs) {
        remove.push(key);
      }
    }
    if (remove.length) await api.storage.local.remove(remove);
    return remove.length;
  }

  // src/lib/sites.js
  var MULTI_PART_SUFFIXES = /* @__PURE__ */ new Set([
    "com.cn",
    "net.cn",
    "org.cn",
    "gov.cn",
    "edu.cn",
    "ac.cn",
    "com.hk",
    "com.tw",
    "com.mo",
    "co.uk",
    "org.uk",
    "ac.uk",
    "co.jp",
    "ne.jp",
    "or.jp",
    "com.au",
    "net.au",
    "org.au",
    "com.sg",
    "com.my",
    "co.kr",
    "com.br",
    "com.mx"
  ]);
  var SITE_PROFILES = [
    {
      id: "youtube",
      label: "YouTube",
      short: "YT",
      accent: "#ff0033",
      hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
      cookieDomains: ["youtube.com", "google.com"],
      loginNames: [
        "SID",
        "HSID",
        "SSID",
        "APISID",
        "SAPISID",
        "LOGIN_INFO",
        "__Secure-1PSID",
        "__Secure-3PSID",
        "__Secure-1PAPISID",
        "__Secure-3PAPISID",
        "__Secure-1PSIDTS",
        "__Secure-3PSIDTS",
        "__Secure-1PSIDCC",
        "__Secure-3PSIDCC",
        "SIDCC",
        "OSID",
        "__Secure-OSID",
        "__Secure-1PSIDRTS",
        "__Secure-3PSIDRTS"
      ],
      templates: ["video"],
      note: "YouTube \u767B\u5F55\u6001\u901A\u5E38\u540C\u65F6\u5B58\u5728 youtube.com \u4E0E google.com \u4E24\u4E2A\u57DF\u3002"
    },
    {
      id: "bilibili",
      label: "\u54D4\u54E9\u54D4\u54E9",
      short: "B\u7AD9",
      accent: "#00aeec",
      hosts: ["bilibili.com", "b23.tv"],
      cookieDomains: ["bilibili.com"],
      loginNames: [
        "SESSDATA",
        "bili_jct",
        "DedeUserID",
        "DedeUserID__ckMd5",
        "sid",
        "buvid3",
        "buvid4",
        "b_nut",
        "CURRENT_FNVAL",
        "rpdid",
        "b_lsid",
        "_uuid",
        "buvid_fp",
        "buvid_fp_plain",
        "fingerprint3",
        "fingerprint4",
        "CURRENT_QUALITY"
      ],
      templates: ["video"],
      note: "SESSDATA / bili_jct / DedeUserID \u662F B\u7AD9\u767B\u5F55\u7684\u6838\u5FC3 Cookie\u3002"
    },
    {
      id: "douyin",
      label: "\u6296\u97F3",
      short: "\u6296",
      accent: "#fe2c55",
      hosts: ["douyin.com", "iesdouyin.com"],
      cookieDomains: ["douyin.com", "iesdouyin.com"],
      loginNames: [
        "sessionid",
        "sessionid_ss",
        "sid_tt",
        "sid_guard",
        "uid_tt",
        "uid_tt_ss",
        "passport_csrf_token",
        "passport_csrf_token_default",
        "ttwid",
        "odin_tt",
        "s_v_web_id",
        "msToken",
        "__ac_nonce",
        "__ac_signature",
        "tt_scid",
        "tt_anti_crawler",
        "multi_sids",
        "passport_auth_status",
        "passport_auth_status_ss"
      ],
      templates: ["video", "social"],
      note: "\u6296\u97F3\u7F51\u9875\u7248\u767B\u5F55\u4E3B\u8981\u770B sessionid / sessionid_ss / sid_tt / ttwid\u3002"
    },
    {
      id: "tiktok",
      label: "TikTok",
      short: "TT",
      accent: "#25f4ee",
      hosts: ["tiktok.com"],
      cookieDomains: ["tiktok.com"],
      loginNames: [
        "sessionid",
        "sessionid_ss",
        "sid_tt",
        "sid_guard",
        "uid_tt",
        "uid_tt_ss",
        "tt_chain_token",
        "ttwid",
        "msToken",
        "passport_csrf_token",
        "passport_csrf_token_default",
        "s_v_web_id",
        "odin_tt",
        "multi_sids",
        "passport_auth_status",
        "passport_auth_status_ss",
        "cmpl_token",
        "tt_webid",
        "tt_webid_v2",
        "webid"
      ],
      templates: ["video", "social"],
      note: "TikTok \u767B\u5F55\u4E3B\u8981\u770B sessionid / sessionid_ss / sid_tt\u3002"
    },
    {
      id: "zhihu",
      label: "\u77E5\u4E4E",
      short: "\u77E5",
      accent: "#0066ff",
      hosts: ["zhihu.com"],
      cookieDomains: ["zhihu.com"],
      loginNames: [
        "z_c0",
        "d_c0",
        "_xsrf",
        "__zse_ck",
        "BEC",
        "KLBRSID",
        "tfstk",
        "captcha_session_v2",
        "q_c1",
        "l_c0",
        "n_c0",
        "unlock_ticket"
      ],
      templates: ["article", "social"],
      note: "z_c0 \u662F\u77E5\u4E4E\u767B\u5F55\u6001\u7684\u6838\u5FC3 Cookie\u3002"
    },
    {
      id: "baidu",
      label: "\u767E\u5EA6\u7F51\u76D8",
      short: "\u76D8",
      accent: "#2932e1",
      hosts: ["pan.baidu.com", "yun.baidu.com", "baidu.com"],
      cookieDomains: ["baidu.com", "baidupcs.com"],
      loginNames: [
        "BDUSS",
        "BDUSS_BFESS",
        "BDUSS_ZT",
        "STOKEN",
        "STOKEN_BFESS",
        "PANWEB",
        "PCSESSID",
        "PANPSC",
        "BAIDUID",
        "BAIDUID_BFESS",
        "ndut",
        "H_PS_PSSID",
        "BIDUPSID",
        "PSTM",
        "ZFY"
      ],
      templates: ["article"],
      note: "\u767E\u5EA6\u7F51\u76D8\u767B\u5F55\u4E3B\u8981\u770B BDUSS / STOKEN / PANWEB / PCSESSID\u3002"
    },
    {
      id: "weixin",
      label: "\u5FAE\u4FE1\u516C\u4F17\u53F7",
      short: "\u5FAE",
      accent: "#07c160",
      hosts: ["mp.weixin.qq.com", "weixin.qq.com"],
      cookieDomains: ["weixin.qq.com", "mp.weixin.qq.com"],
      loginNames: [
        "slave_sid",
        "slave_user",
        "data_ticket",
        "bizuin",
        "rand_info",
        "pass_ticket",
        "wap_sid2",
        "appmsg_token",
        "rewardsn",
        "wxtokenkey",
        "wxuin",
        "key",
        "uin",
        "uuid",
        "ticket",
        "cert"
      ],
      templates: ["article"],
      note: "\u516C\u4F17\u53F7\u540E\u53F0\u767B\u5F55\u6001\u4E3B\u8981\u770B slave_sid / slave_user / data_ticket\u3002"
    },
    {
      id: "weibo",
      label: "\u5FAE\u535A",
      short: "\u535A",
      accent: "#e6162d",
      hosts: ["weibo.com", "weibo.cn"],
      cookieDomains: ["weibo.com", "weibo.cn"],
      loginNames: [
        "SUB",
        "SUBP",
        "SSOLoginState",
        "ALF",
        "WBPSESS",
        "XSRF-TOKEN",
        "SINAGLOBAL",
        "ULV",
        "UOR",
        "_s_tentry",
        "login_sid_t"
      ],
      templates: ["social"],
      note: "\u5FAE\u535A\u767B\u5F55\u4E3B\u8981\u770B SUB / SUBP\u3002"
    },
    {
      id: "xiaohongshu",
      label: "\u5C0F\u7EA2\u4E66",
      short: "\u7EA2",
      accent: "#ff2442",
      hosts: ["xiaohongshu.com", "xhslink.com"],
      cookieDomains: ["xiaohongshu.com"],
      loginNames: [
        "web_session",
        "a1",
        "webId",
        "gid",
        "xsecappid",
        "customerClientId",
        "websectiga",
        "sec_poison_id",
        "abRequestId"
      ],
      templates: ["social"],
      note: "\u5C0F\u7EA2\u4E66\u767B\u5F55\u4E3B\u8981\u770B web_session / a1 / webId\u3002"
    },
    {
      id: "x",
      label: "X / Twitter",
      short: "X",
      accent: "#111111",
      hosts: ["x.com", "twitter.com"],
      cookieDomains: ["x.com", "twitter.com"],
      loginNames: ["auth_token", "ct0", "twid", "guest_id", "guest_id_ads", "guest_id_marketing", "personalization_id", "kdt", "lang"],
      templates: ["social"],
      note: "X \u767B\u5F55\u4E3B\u8981\u770B auth_token / ct0 / twid\u3002"
    }
  ];
  function normalizeHost(hostname) {
    return String(hostname || "").trim().toLowerCase().replace(/\.$/, "").replace(/^\./, "");
  }
  function hostMatches(hostname, suffix) {
    const h = normalizeHost(hostname);
    const s = normalizeHost(suffix);
    return h === s || h.endsWith(`.${s}`);
  }
  function registrableDomain(hostname) {
    const host = normalizeHost(hostname);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host === "localhost" || host.includes(":")) return host;
    const parts = host.split(".").filter(Boolean);
    if (parts.length <= 2) return parts.join(".");
    const last2 = parts.slice(-2).join(".");
    const last3 = parts.slice(-3).join(".");
    return MULTI_PART_SUFFIXES.has(last2) ? last3 : last2;
  }
  function siteForHostname(hostname) {
    const host = normalizeHost(hostname);
    for (const site of SITE_PROFILES) {
      if (site.hosts.some((h) => hostMatches(host, h))) return site;
    }
    return null;
  }
  function siteForUrl(url) {
    try {
      const u = new URL(url);
      const known = siteForHostname(u.hostname);
      if (known) return known;
      const host = normalizeHost(u.hostname);
      const domain = registrableDomain(host);
      return {
        id: "generic",
        label: host,
        short: host.slice(0, 2).toUpperCase(),
        accent: "#64748b",
        hosts: [host],
        cookieDomains: [domain],
        loginNames: [],
        templates: ["article"],
        generic: true,
        hostname: host,
        note: "\u8FD9\u662F\u901A\u7528\u7F51\u7AD9\uFF1A\u9ED8\u8BA4\u6309 Cookie \u540D\u79F0\uFF08session / token / sid / auth \u7B49\uFF09\u5224\u65AD\u767B\u5F55\u76F8\u5173\u9879\u3002"
      };
    } catch {
      return null;
    }
  }

  // src/lib/bridge.js
  var BRIDGE_PROTOCOL = 1;
  var BRIDGE_APP_ID = "video-note-studio";
  var BRIDGE_PORTS = Array.from({ length: 10 }, (_, i) => 27125 + i);
  var BRIDGE_PORT_OVERRIDE = 0;
  var BridgeError = class extends Error {
    constructor(message, code = "BRIDGE_ERROR", details = null) {
      super(message);
      this.name = "BridgeError";
      this.code = code;
      this.details = details;
    }
  };
  async function fetchJson(port, path, { method = "GET", token = "", body = null, timeout = 6e3 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const headers = { Accept: "application/json" };
      if (body != null) headers["Content-Type"] = "application/json";
      if (token) headers.Authorization = `Bearer ${token}`;
      let res;
      try {
        res = await fetch(`http://127.0.0.1:${port}${path}`, {
          method,
          headers,
          body: body != null ? JSON.stringify(body) : void 0,
          signal: controller.signal,
          cache: "no-store",
          credentials: "omit"
        });
      } catch (e) {
        if (e && e.name === "AbortError") throw new BridgeError("\u672C\u673A\u63D2\u4EF6\u6CA1\u6709\u54CD\u5E94\uFF08\u8D85\u65F6\uFF09", "TIMEOUT");
        throw new BridgeError("\u65E0\u6CD5\u8FDE\u63A5\u672C\u673A Video Note Studio \u63D2\u4EF6", "UNREACHABLE");
      }
      let data = null;
      const text = await res.text();
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        const code = data && data.code ? data.code : res.status === 401 ? "UNAUTHORIZED" : `HTTP_${res.status}`;
        const msg = data && data.error ? data.error : res.status === 401 ? "\u914D\u5BF9\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u8F93\u5165\u914D\u5BF9\u7801" : `\u63D2\u4EF6\u8FD4\u56DE\u9519\u8BEF\uFF08${res.status}\uFF09`;
        throw new BridgeError(msg, code, data);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }
  async function pingBridge(port, timeout = 900) {
    const data = await fetchJson(port, "/v1/ping", { timeout });
    if (!data || data.app !== BRIDGE_APP_ID || Number(data.protocol) !== BRIDGE_PROTOCOL) {
      throw new BridgeError("\u8BE5\u7AEF\u53E3\u4E0D\u662F Video Note Studio \u63D2\u4EF6", "NOT_VNS");
    }
    return data;
  }
  async function discoverBridge(preferredPort = 0, timeout = 900) {
    const ports = [];
    if (BRIDGE_PORT_OVERRIDE) {
      ports.push(BRIDGE_PORT_OVERRIDE);
      return await pingBridge(BRIDGE_PORT_OVERRIDE, timeout).then((info) => ({ port: BRIDGE_PORT_OVERRIDE, info }));
    }
    if (preferredPort) ports.push(Number(preferredPort));
    for (const p of BRIDGE_PORTS) if (!ports.includes(p)) ports.push(p);
    const attempts = ports.map((port) => pingBridge(port, timeout).then((info) => ({ port, info })));
    try {
      return await Promise.any(attempts);
    } catch {
      throw new BridgeError("\u6CA1\u6709\u53D1\u73B0\u672C\u673A Video Note Studio \u63D2\u4EF6\u3002\u8BF7\u786E\u8BA4 Obsidian \u6B63\u5728\u8FD0\u884C\uFF0C\u4E14\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u7684\u300C\u6D4F\u89C8\u5668\u6269\u5C55\u6865\u63A5\u300D\u5DF2\u5F00\u542F\u3002", "BRIDGE_NOT_FOUND");
    }
  }
  async function authedRequest(path, options = {}) {
    const settings = await getSettings();
    const preferredPort = 0;
    if (!settings.bridgeToken) throw new BridgeError("\u8FD8\u6CA1\u6709\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6", "NOT_PAIRED");
    let port = preferredPort || Number(settings.bridgePort) || 0;
    try {
      if (!port) {
        const bridge = await discoverBridge(0);
        port = bridge.port;
        await saveSettings({ bridgePort: port });
      }
      return await fetchJson(port, path, { ...options, token: settings.bridgeToken });
    } catch (e) {
      if (e.code === "UNAUTHORIZED") {
        await saveSettings({ bridgeToken: "", bridgeConnectedAt: 0 });
        throw new BridgeError("\u914D\u5BF9\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u8F93\u5165\u914D\u5BF9\u7801", "UNAUTHORIZED");
      }
      if (e.code === "UNREACHABLE" || e.code === "TIMEOUT") {
        try {
          const bridge = await discoverBridge(0);
          if (bridge.port !== port) {
            await saveSettings({ bridgePort: bridge.port });
            return await fetchJson(bridge.port, path, { ...options, token: settings.bridgeToken });
          }
        } catch {
        }
      }
      throw e;
    }
  }
  async function collectClipImages(markdown, limit = 40) {
    const text = String(markdown || "");
    const urls = [];
    const re = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;
    let m;
    while ((m = re.exec(text)) && urls.length < limit) {
      const u = m[1];
      if (!urls.includes(u)) urls.push(u);
    }
    const images = [];
    for (const url of urls) {
      try {
        const res = await fetch(url, { credentials: "omit", cache: "force-cache" });
        if (!res.ok) continue;
        const blob = await res.blob();
        if (blob.size > 2 * 1024 * 1024) continue;
        const mime = blob.type || "image/png";
        const buf = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let i = 0; i < buf.length; i += 32768) binary += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));
        const filename = decodeURIComponent(url.split("?")[0].split("#")[0].split("/").pop() || "image");
        images.push({ url, filename: filename.slice(0, 120), mime, base64: btoa(binary) });
      } catch {
      }
    }
    return images;
  }
  async function sendClip(note) {
    const settings = await getSettings();
    let images = [];
    if (settings.downloadImages && note && note.markdown) {
      images = await collectClipImages(note.markdown);
    }
    return authedRequest("/v1/clips", {
      method: "POST",
      body: {
        title: note.title || "",
        folder: note.folder || "",
        filename: note.filename || "",
        markdown: note.markdown || "",
        sourceUrl: note.sourceUrl || "",
        mode: note.mode || "create",
        open: note.open !== false,
        images
      }
    });
  }

  // src/background/index.js
  var MENU = {
    clipPage: "vns-clip-page",
    clipSelection: "vns-clip-selection",
    clipLink: "vns-clip-link",
    clipImage: "vns-clip-image",
    captureCookies: "vns-capture-cookies"
  };
  function version() {
    try {
      return api.runtime.getManifest().version;
    } catch {
      return "0.0.0";
    }
  }
  async function notify(title, message) {
    try {
      await api.notifications.create(`vns-${Date.now()}`, {
        type: "basic",
        iconUrl: api.runtime.getURL("assets/icon128.png"),
        title: String(title || "Video Note Studio").slice(0, 80),
        message: String(message || "").slice(0, 240),
        priority: 1
      });
    } catch {
    }
  }
  async function ensureMenus() {
    try {
      await new Promise((resolve) => {
        try {
          api.contextMenus.removeAll(() => resolve());
        } catch {
          resolve();
        }
      });
      const create = (props) => {
        try {
          api.contextMenus.create(props);
        } catch {
        }
      };
      create({
        id: MENU.clipPage,
        title: "\u526A\u85CF\u5F53\u524D\u9875\u9762\u5230 Video Note Studio",
        contexts: ["page", "frame", "link", "image"]
      });
      create({
        id: MENU.clipSelection,
        title: "\u526A\u85CF\u9009\u4E2D\u6587\u672C\u5230 Video Note Studio",
        contexts: ["selection"]
      });
      create({
        id: MENU.clipLink,
        title: "\u526A\u85CF\u6B64\u94FE\u63A5\u4E3A\u7B14\u8BB0\uFF08Video Note Studio\uFF09",
        contexts: ["link"]
      });
      create({
        id: MENU.clipImage,
        title: "\u526A\u85CF\u6B64\u56FE\u7247\u4E3A\u7B14\u8BB0\uFF08Video Note Studio\uFF09",
        contexts: ["image"]
      });
      create({ id: MENU.captureCookies, title: "\u6293\u53D6\u672C\u7AD9\u767B\u5F55 Cookie\u2026", contexts: ["page", "frame", "action"] });
    } catch (e) {
      console.warn("[vns] context menus failed", e);
    }
  }
  async function runExtractor(tabId, options) {
    await api.scripting.executeScript({ target: { tabId }, files: ["content/extractor.js"] });
    const results = await api.scripting.executeScript({
      target: { tabId },
      func: (opts) => {
        if (!globalThis.__VNS_EXTRACTOR__) throw new Error("extractor missing");
        return globalThis.__VNS_EXTRACTOR__.extractPage(opts || {});
      },
      args: [options || {}]
    });
    const first = Array.isArray(results) ? results[0] : null;
    if (!first || first.result == null) throw new Error("\u9875\u9762\u6CA1\u6709\u8FD4\u56DE\u53EF\u526A\u85CF\u7684\u5185\u5BB9");
    return first.result;
  }
  async function openClipEditor(tab, selectionOnly = false) {
    if (!tab || tab.id == null) throw new Error("\u627E\u4E0D\u5230\u5F53\u524D\u6807\u7B7E\u9875");
    if (isRestrictedUrl(tab.url)) {
      throw new Error("\u6D4F\u89C8\u5668\u5185\u90E8\u9875\u9762\u3001\u6269\u5C55\u5546\u5E97\u548C\u672C\u5730\u6587\u4EF6\u4E0D\u80FD\u526A\u85CF\uFF0C\u8BF7\u5207\u6362\u5230\u666E\u901A\u7F51\u9875");
    }
    const page = await runExtractor(tab.id, { selectionOnly: false });
    const draft = await saveDraft({
      id: crypto.randomUUID(),
      tabId: tab.id,
      url: page.url || tab.url || "",
      page,
      selectionOnly: !!selectionOnly && !!page.selectionMarkdown
    });
    await api.tabs.create({ url: api.runtime.getURL(`editor/editor.html?draft=${encodeURIComponent(draft.id)}`) });
    return draft.id;
  }
  async function openPopupWindow(tabId, view = "cookies") {
    const query = new URLSearchParams();
    query.set("view", view);
    if (tabId != null) query.set("tabId", String(tabId));
    const url = api.runtime.getURL(`popup/popup.html?${query.toString()}`);
    try {
      await api.windows.create({ url, type: "popup", width: 430, height: 660, focused: true });
    } catch {
      await api.tabs.create({ url });
    }
  }
  async function safeOpenEditor(tab, selectionOnly) {
    try {
      await openClipEditor(tab, selectionOnly);
    } catch (e) {
      const message = String(e && e.message || e || "\u526A\u85CF\u5931\u8D25");
      await notify("\u6CA1\u6709\u526A\u85CF\u6210\u529F", message);
    }
  }
  api.runtime.onInstalled.addListener(async (details) => {
    await ensureMenus();
    cleanupDrafts().catch(() => {
    });
    if (details && details.reason === "install") {
      try {
        await api.tabs.create({ url: api.runtime.getURL("options/options.html?welcome=1") });
      } catch {
      }
    }
  });
  api.runtime.onStartup.addListener(() => {
    ensureMenus();
    cleanupDrafts().catch(() => {
    });
  });
  api.contextMenus.onClicked.addListener(async (info, tab) => {
    const target = tab || await getActiveTab();
    if (info.menuItemId === MENU.clipPage) {
      await safeOpenEditor(target, false);
    } else if (info.menuItemId === MENU.clipSelection) {
      await safeOpenEditor(target, true);
    } else if (info.menuItemId === MENU.clipLink) {
      await safeClipLink(target, info);
    } else if (info.menuItemId === MENU.clipImage) {
      await safeClipImage(target, info);
    } else if (info.menuItemId === MENU.captureCookies) {
      await openPopupWindow(target && target.id, "cookies");
    }
  });
  async function safeClipLink(tab, info) {
    try {
      const url = String(info && info.linkUrl || "").trim();
      if (!url) throw new Error("\u6CA1\u6709\u94FE\u63A5\u5730\u5740");
      const page = {
        url,
        pageUrl: tab && tab.url || url,
        title: String(info && info.linkText || url).slice(0, 300),
        content: `[${String(info && info.linkText || url)}](${url})`,
        contentMarkdown: `[${String(info && info.linkText || url)}](${url})`,
        kind: "article",
        extractedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      const draft = await saveDraft({
        id: crypto.randomUUID(),
        tabId: tab && tab.id,
        url,
        page,
        selectionOnly: false
      });
      await api.tabs.create({ url: api.runtime.getURL(`editor/editor.html?draft=${encodeURIComponent(draft.id)}`) });
    } catch (e) {
      await notify("\u526A\u85CF\u94FE\u63A5\u5931\u8D25", String(e && e.message || e || "\u526A\u85CF\u94FE\u63A5\u5931\u8D25"));
    }
  }
  async function safeClipImage(tab, info) {
    try {
      const src = String(info && info.srcUrl || "").trim();
      if (!src) throw new Error("\u6CA1\u6709\u56FE\u7247\u5730\u5740");
      const alt = String(info && info.linkText || tab && tab.title || "\u56FE\u7247").slice(0, 120);
      const page = {
        url: tab && tab.url || src,
        pageUrl: tab && tab.url || src,
        title: alt,
        content: `![${alt}](${src})`,
        contentMarkdown: `![${alt}](${src})`,
        kind: "article",
        extractedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      const draft = await saveDraft({
        id: crypto.randomUUID(),
        tabId: tab && tab.id,
        url: page.url,
        page,
        selectionOnly: false
      });
      await api.tabs.create({ url: api.runtime.getURL(`editor/editor.html?draft=${encodeURIComponent(draft.id)}`) });
    } catch (e) {
      await notify("\u526A\u85CF\u56FE\u7247\u5931\u8D25", String(e && e.message || e || "\u526A\u85CF\u56FE\u7247\u5931\u8D25"));
    }
  }
  api.commands.onCommand.addListener(async (command) => {
    const tab = await getActiveTab();
    if (command === "clip-page") {
      await safeOpenEditor(tab, false);
    } else if (command === "capture-cookies") {
      await openPopupWindow(tab && tab.id, "cookies");
    }
  });
  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== "object") return void 0;
    if (message.type === "vns.ping") {
      sendResponse({ ok: true, version: version() });
      return void 0;
    }
    if (message.type === "vns.clipPage") {
      (async () => {
        try {
          const tab = message.tabId != null ? await getTab(message.tabId) : await getActiveTab();
          const draftId = await openClipEditor(tab, !!message.selectionOnly);
          sendResponse({ ok: true, draftId });
        } catch (e) {
          sendResponse({ ok: false, error: String(e && e.message || e || "\u526A\u85CF\u5931\u8D25") });
        }
      })();
      return true;
    }
    if (message.type === "vns.deleteDraft" && message.draftId) {
      deleteDraft(message.draftId).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;
    }
    if (message.type === "vns.openPopup") {
      openPopupWindow(message.tabId, message.view || "cookies").then(
        () => sendResponse({ ok: true }),
        (e) => sendResponse({ ok: false, error: String(e && e.message || e) })
      );
      return true;
    }
    if (message.type === "vns.clipAllTabs") {
      clipAllTabs(message.tabIds || null).then(
        (summary) => sendResponse({ ok: true, ...summary }),
        (e) => sendResponse({ ok: false, error: String(e && e.message || e || "\u6279\u91CF\u526A\u85CF\u5931\u8D25") })
      );
      return true;
    }
    if (message.type === "vns.pickElement") {
      pickElementToDraft(message.tabId).then(
        (res) => sendResponse(res),
        (e) => sendResponse({ ok: false, error: String(e && e.message || e || "\u9009\u62E9\u9875\u9762\u533A\u57DF\u5931\u8D25") })
      );
      return true;
    }
    return void 0;
  });
  async function pickElementToDraft(tabId) {
    const tab = tabId != null ? await getTab(tabId) : await getActiveTab();
    if (!tab || isRestrictedUrl(tab.url)) throw new Error("\u5F53\u524D\u9875\u9762\u4E0D\u80FD\u9009\u62E9\u533A\u57DF\uFF08\u6D4F\u89C8\u5668\u5185\u90E8\u9875\u9762 / \u672C\u5730\u6587\u4EF6\uFF09");
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/extractor.js"] });
    const results = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => globalThis.__VNS_EXTRACTOR__ && globalThis.__VNS_EXTRACTOR__.pickElement ? globalThis.__VNS_EXTRACTOR__.pickElement() : Promise.resolve(null)
    });
    const picked = results && results[0] ? results[0].result : null;
    if (!picked || !picked.markdown) return { ok: false, cancelled: true, error: "\u6CA1\u6709\u9009\u4E2D\u5185\u5BB9" };
    const page = await runExtractor(tab.id, { selectionOnly: false });
    page.content = picked.markdown;
    page.contentMarkdown = picked.markdown;
    if (picked.title) page.title = picked.title;
    page.kind = page.kind || "article";
    const draft = await saveDraft({
      id: crypto.randomUUID(),
      tabId: tab.id,
      url: page.url || tab.url || "",
      page,
      selectionOnly: false
    });
    await api.tabs.create({ url: api.runtime.getURL(`editor/editor.html?draft=${encodeURIComponent(draft.id)}`) });
    return { ok: true, draftId: draft.id };
  }
  async function clipAllTabs(tabIds) {
    let tabs = Array.isArray(tabIds) ? tabIds.map((id) => ({ id })) : await api.tabs.query({ currentWindow: true });
    const summary = { total: 0, saved: 0, skipped: 0, failed: 0, items: [] };
    if (!tabs.length) throw new Error("\u5F53\u524D\u7A97\u53E3\u6CA1\u6709\u6807\u7B7E\u9875");
    let settings = await getSettings();
    if (!settings.bridgeToken) {
      throw new Error("\u8FD8\u6CA1\u6709\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6\uFF1A\u5148\u6253\u5F00\u6269\u5C55\u9762\u677F\u8F93\u5165\u914D\u5BF9\u7801\uFF0C\u518D\u6279\u91CF\u526A\u85CF");
    }
    for (const t of tabs) {
      let tab = t && t.id != null ? await getTab(t.id) : null;
      if (!tab || !tab.url || isRestrictedUrl(tab.url)) {
        summary.skipped += 1;
        continue;
      }
      summary.total += 1;
      try {
        const page = await runExtractor(tab.id, { selectionOnly: false });
        const site = siteForUrl(page.url || tab.url || "");
        const templates = allTemplates(settings.customTemplates);
        const template = pickTemplate(templates, page.url || tab.url || "", settings.defaultTemplateId, page.kind || "");
        const context = buildContext(page);
        const folder = renderString(template.folder || settings.defaultFolder || "Clippings", context);
        const noteName = sanitizeFilename(renderString(template.noteName || "{{title}}", context) || "\u672A\u547D\u540D\u526A\u85CF", "\u672A\u547D\u540D\u526A\u85CF");
        const body = renderBody(template, context, { includeHighlights: settings.includeHighlights !== false });
        const note = buildNote({
          template,
          context,
          tags: "",
          folder,
          noteName,
          bodyOverride: body,
          bodyDirty: true
        });
        const res = await sendClip({
          ...note,
          mode: settings.saveMode || "create",
          open: false
        });
        summary.saved += 1;
        summary.items.push({ ok: true, title: page.title || tab.title || "", url: page.url || tab.url || "", path: res && res.path || "" });
      } catch (e) {
        summary.failed += 1;
        summary.items.push({ ok: false, title: tab.title || "", url: tab.url || "", error: String(e && e.message || e || "\u526A\u85CF\u5931\u8D25") });
        if (e && (e.code === "NOT_PAIRED" || e.code === "UNAUTHORIZED")) {
          throw e;
        }
      }
    }
    return summary;
  }
  ensureMenus();
  cleanupDrafts().catch(() => {
  });
})();
