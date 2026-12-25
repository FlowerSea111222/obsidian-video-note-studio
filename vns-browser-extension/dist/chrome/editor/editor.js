(() => {
  // src/lib/browser.js
  var root = typeof globalThis !== "undefined" ? globalThis : self;
  var api = root.browser ?? root.chrome;
  var isFirefox = !!(root.browser && !root.chrome);
  var runtimeId = api?.runtime?.id || "unknown";
  async function openOptionsPage(query = "") {
    const url = api.runtime.getURL(`options/options.html${query ? `?${query}` : ""}`);
    try {
      await api.tabs.create({ url });
    } catch {
      if (api.runtime.openOptionsPage) await api.runtime.openOptionsPage();
    }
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
  function findTemplate(templates, id) {
    return (templates || []).find((t) => t.id === id) || BUILTIN_TEMPLATES[0];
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
  async function getDraft(id) {
    const key = `${STORAGE_KEYS.draftPrefix}${id}`;
    const raw = await api.storage.local.get(key);
    return raw ? raw[key] || null : null;
  }
  async function deleteDraft(id) {
    await api.storage.local.remove(`${STORAGE_KEYS.draftPrefix}${id}`);
  }
  function addRecentClip(settings, clip) {
    const list = Array.isArray(settings.recentClips) ? settings.recentClips : [];
    const next = [
      { title: clip.title || "\u672A\u547D\u540D", path: clip.path || "", url: clip.url || "", at: Date.now() },
      ...list.filter((c) => c.path !== clip.path || !clip.path)
    ].slice(0, 12);
    return saveSettings({ recentClips: next });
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

  // src/lib/preview.js
  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/\u0000/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function safeUrl(raw) {
    const s = String(raw || "").trim().replace(/^<|>$/g, "");
    if (/^(https?:|mailto:)/i.test(s)) return s;
    return "";
  }
  function inline(text) {
    let s = escapeHtml(text);
    const stash = [];
    const hold = (html) => {
      stash.push(html);
      return `\0${stash.length - 1}\0`;
    };
    s = s.replace(/`([^`]+)`/g, (_, code) => hold(`<code>${code}</code>`));
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, url) => {
      const href = safeUrl(url.replace(/&amp;/g, "&"));
      if (!href || !/^https?:/i.test(href)) return alt;
      return hold(`<img src="${escapeHtml(href)}" alt="${alt}" loading="lazy">`);
    });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
      const href = safeUrl(url.replace(/&amp;/g, "&"));
      if (!href) return label;
      return hold(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
    });
    s = s.replace(/&lt;(https?:\/\/[^&\s]+)&gt;/g, (_, url) => hold(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`));
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    s = s.replace(/==([^=]+)==/g, "<mark>$1</mark>");
    s = s.replace(/\\([\\`*_[\]<>#|~.-])/g, (_, ch) => hold(escapeHtml(ch)));
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => stash[Number(i)] || "");
    return s;
  }
  function parseFrontmatter(markdown) {
    const m = String(markdown || "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (!m) return { props: [], body: String(markdown || "") };
    const props = [];
    let current = null;
    for (const line of m[1].split(/\r?\n/)) {
      if (/^\s+-\s+/.test(line) && current) {
        const value = line.replace(/^\s+-\s+/, "").trim().replace(/^"|"$/g, "");
        current.values.push(value);
        continue;
      }
      const idx = line.indexOf(":");
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      const raw = line.slice(idx + 1).trim();
      current = { key, values: [], scalar: raw.replace(/^"|"$/g, "") };
      props.push(current);
    }
    return { props, body: String(markdown || "").slice(m[0].length) };
  }
  function renderTable(lines) {
    if (lines.length < 2) return `<p>${inline(lines.join(" "))}</p>`;
    const split = (line) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
    const head = split(lines[0]);
    const body = lines.slice(2).map(split);
    const html = [`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>`];
    for (const row of body) html.push(`<tr>${row.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`);
    html.push("</tbody></table>");
    return html.join("");
  }
  function renderBlocks(markdown) {
    const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i += 1;
        continue;
      }
      const fence = line.match(/^(`{3,}|~{3,})(.*)$/);
      if (fence) {
        const marker = fence[1][0].repeat(fence[1].length);
        const lang = fence[2].trim();
        const buf2 = [];
        i += 1;
        while (i < lines.length && !lines[i].startsWith(marker)) {
          buf2.push(lines[i]);
          i += 1;
        }
        i += 1;
        out.push(`<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ""}>${escapeHtml(buf2.join("\n"))}</code></pre>`);
        continue;
      }
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
        i += 1;
        continue;
      }
      if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
        out.push("<hr>");
        i += 1;
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const buf2 = [line, lines[i + 1]];
        i += 2;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
          buf2.push(lines[i]);
          i += 1;
        }
        out.push(renderTable(buf2));
        continue;
      }
      if (/^\s*>/.test(line)) {
        const buf2 = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) {
          buf2.push(lines[i].replace(/^\s*>\s?/, ""));
          i += 1;
        }
        out.push(`<blockquote>${renderBlocks(buf2.join("\n"))}</blockquote>`);
        continue;
      }
      if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
        const ordered = /^\s*\d+\.\s+/.test(line);
        const items = [];
        while (i < lines.length && /^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) {
          const item = lines[i].replace(/^\s*(?:[-*+]|\d+\.)\s+/, "");
          items.push(item);
          i += 1;
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) {
            items[items.length - 1] += ` ${lines[i].trim()}`;
            i += 1;
          }
        }
        const tag = ordered ? "ol" : "ul";
        out.push(`<${tag}>${items.map((it) => `<li>${inline(it)}</li>`).join("")}</${tag}>`);
        continue;
      }
      const buf = [line];
      i += 1;
      while (i < lines.length && lines[i].trim() && !/^(#{1,6})\s+|^\s*>|^\s*(?:[-*+]|\d+\.)\s+|^`{3,}|^\s*\|.*\|\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i += 1;
      }
      out.push(`<p>${inline(buf.join("\n"))}</p>`);
    }
    return out.join("\n");
  }
  function renderMarkdownPreview(markdown) {
    const { props, body } = parseFrontmatter(markdown);
    let fm = "";
    if (props.length) {
      fm = `<div class="preview-fm"><div class="preview-fm-title">\u5C5E\u6027</div>${props.map((p) => {
        const val = p.values.length ? p.values.join(", ") : p.scalar;
        return `<div class="preview-fm-row"><span>${escapeHtml(p.key)}</span><b>${escapeHtml(val)}</b></div>`;
      }).join("")}</div>`;
    }
    return `${fm}<div class="preview-body">${renderBlocks(body)}</div>`;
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
  async function getBridgeStatus(settingsOverride = null) {
    const settings = settingsOverride || await getSettings();
    const preferredPort = 0;
    let bridge = null;
    try {
      bridge = await discoverBridge(preferredPort || settings.bridgePort || 0);
    } catch (e) {
      return { connected: false, paired: !!settings.bridgeToken, bridge: null, error: e.code || "BRIDGE_NOT_FOUND" };
    }
    if (!preferredPort) await saveSettings({ bridgePort: bridge.port });
    if (!settings.bridgeToken) {
      return { connected: false, paired: false, bridge: bridge.info, port: bridge.port };
    }
    try {
      const status = await fetchJson(bridge.port, "/v1/status", { token: settings.bridgeToken });
      return { connected: true, paired: true, bridge: bridge.info, port: bridge.port, status };
    } catch (e) {
      if (e.code === "UNAUTHORIZED") {
        return { connected: false, paired: false, bridge: bridge.info, port: bridge.port, error: "UNAUTHORIZED" };
      }
      return { connected: false, paired: !!settings.bridgeToken, bridge: bridge.info, port: bridge.port, error: e.code || "ERROR" };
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
  async function getNoteConfig() {
    const settings = await getSettings();
    let bridge = null;
    try {
      bridge = await discoverBridge(settings.bridgePort || 0);
    } catch (e) {
      throw new BridgeError(e.message, e.code || "BRIDGE_NOT_FOUND");
    }
    const data = await fetchJson(bridge.port, "/v1/note-config", { timeout: 6e3 });
    return data || { ok: true, enabled: false };
  }
  async function generateNote({ kind = "article", material = "", title = "", url = "", prompt = "" } = {}, timeout = 13e4) {
    return await authedRequest("/v1/note", {
      method: "POST",
      body: { kind: kind === "video" ? "video" : "article", material, title, url, prompt },
      timeout
    });
  }
  async function generateNoteFromUrl({ url = "", title = "" } = {}, timeout = 18e4) {
    return await authedRequest("/v1/note-url", { method: "POST", body: { url, title }, timeout });
  }
  async function enrichClippings(timeout = 12e4) {
    return await authedRequest("/v1/enrich", { method: "POST", body: {}, timeout });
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

  // src/editor/editor.js
  var $ = (id) => document.getElementById(id);
  var state = {
    draft: null,
    page: null,
    settings: null,
    templates: [],
    template: null,
    context: null,
    propertyValues: {},
    tags: "",
    folder: "",
    noteName: "",
    bodyText: "",
    bodyDirty: false,
    folderDirty: false,
    noteNameDirty: false,
    selectionOnly: false,
    includeHighlights: true,
    saving: false,
    bridge: null,
    draftSaved: false,
    aiBusy: false,
    noteConfig: null
  };
  function splitNoteSections(markdown) {
    const src = String(markdown || "").replace(/\r\n/g, "\n");
    const order = [];
    const map = {};
    const headingRe = /^##\s+(.+?)\s*$/;
    let fence = "";
    let last = null;
    let buf = [];
    const flush = () => {
      if (last !== null) map[last] = buf.join("\n").trim();
      buf = [];
    };
    for (const line of src.split("\n")) {
      const f = /^\s*(```+|~~~+)/.exec(line);
      if (f) {
        const marker = f[1][0] === "`" ? "```" : "~~~";
        if (!fence) fence = marker;
        else if (marker === fence) fence = "";
      }
      if (!fence) {
        const m = headingRe.exec(line);
        if (m) {
          flush();
          last = m[1].trim();
          order.push(last);
          continue;
        }
      }
      if (last !== null) buf.push(line);
    }
    flush();
    return { order, map };
  }
  function toast(message, type = "ok") {
    const el = $("toast");
    el.textContent = message;
    el.className = `toast show${type === "error" ? " error" : ""}`;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      el.className = "toast";
    }, 2600);
  }
  function show(el, visible) {
    if (el) el.classList.toggle("hidden", !visible);
  }
  function setSaveStatus(text, type = "") {
    const el = $("saveStatus");
    el.textContent = text;
    el.className = `save-status small${type ? ` ${type}` : " muted"}`;
  }
  function scheduleDraftSave() {
    if (!state.draft || !state.draft.id) return;
    clearTimeout(scheduleDraftSave._timer);
    scheduleDraftSave._timer = setTimeout(() => {
      const draft = state.draft;
      if (!draft) return;
      saveDraft({
        ...draft,
        edits: {
          tags: state.tags,
          folder: state.folder,
          noteName: state.noteName,
          bodyText: state.bodyText,
          propertyValues: state.propertyValues,
          templateId: state.template ? state.template.id : "",
          selectionOnly: state.selectionOnly,
          includeHighlights: state.includeHighlights,
          savedAt: Date.now()
        }
      }).then((saved) => {
        state.draft = { ...draft, ...saved, id: draft.id };
      }).catch(() => {
      });
    }, 700);
  }
  function showLoadError(message) {
    $("loadErrorText").textContent = message;
    show($("loadError"), true);
    show($("editorMain"), false);
  }
  function setSaveBusy(busy) {
    const btn = $("saveBtn");
    btn.disabled = busy;
    btn.textContent = busy ? "\u6B63\u5728\u4FDD\u5B58\u2026" : "\u4FDD\u5B58\u5230 Video Note Studio";
    state.saving = busy;
  }
  function getContext() {
    const ctx = { ...state.context };
    const pv = state.propertyValues || {};
    if (Object.prototype.hasOwnProperty.call(pv, "title")) ctx.title = pv.title;
    if (Object.prototype.hasOwnProperty.call(pv, "author")) ctx.author = pv.author;
    if (Object.prototype.hasOwnProperty.call(pv, "published")) ctx.published = pv.published;
    if (Object.prototype.hasOwnProperty.call(pv, "description")) ctx.description = pv.description;
    if (Object.prototype.hasOwnProperty.call(pv, "source")) ctx.url = pv.source;
    if (state.selectionOnly && state.page.selectionMarkdown) {
      ctx.content = state.page.selectionMarkdown;
      ctx.highlights = "";
    } else {
      ctx.content = state.page.content || state.page.contentMarkdown || "";
      ctx.highlights = state.page.highlights || state.page.selectionMarkdown || "";
    }
    ctx.tags = normalizeTags(state.tags).join(", ");
    return ctx;
  }
  function regenerateBody(updateTextarea = true) {
    const ctx = getContext();
    state.bodyText = renderBody(state.template, ctx, { includeHighlights: state.includeHighlights });
    state.bodyDirty = false;
    if (updateTextarea) $("bodyInput").value = state.bodyText;
  }
  async function aiGenerate() {
    if (state.aiBusy) return;
    if (!state.bridge || !state.bridge.connected) {
      toast("\u8BF7\u5148\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6\uFF08\u53F3\u4E0A\u89D2\u72B6\u6001 \u2192 \u8F93\u5165\u914D\u5BF9\u7801\uFF09", "error");
      setSaveStatus("AI \u751F\u6210\u7B14\u8BB0\u9700\u8981\u5148\u5728\u8BBE\u7F6E\u91CC\u7528\u914D\u5BF9\u7801\u8FDE\u63A5\u672C\u673A\u63D2\u4EF6\u3002", "error");
      openOptionsPage();
      return;
    }
    const material = String(state.selectionOnly && state.page.selectionMarkdown || state.page.content || state.page.contentMarkdown || "").trim();
    if (!material) {
      toast("\u5F53\u524D\u9875\u9762\u6CA1\u6709\u53EF\u7528\u7684\u6B63\u6587\u5185\u5BB9", "error");
      return;
    }
    const btn = $("aiBtn");
    state.aiBusy = true;
    btn.disabled = true;
    btn.textContent = "AI \u751F\u6210\u4E2D\u2026";
    setSaveStatus("\u6B63\u5728\u8C03\u7528\u63D2\u4EF6\u91CC\u914D\u7F6E\u7684\u5927\u6A21\u578B\u751F\u6210\u7B14\u8BB0\u2026", "");
    try {
      const kind = state.page.kind === "video" ? "video" : "article";
      const pageUrl = state.page.url || state.page.pageUrl || "";
      let res;
      if (kind === "video" && pageUrl) {
        try {
          setSaveStatus("\u6B63\u5728\u8BA9\u63D2\u4EF6\u8BFB\u53D6\u89C6\u9891\u5B57\u5E55 / \u8F6C\u5F55\u5E76\u751F\u6210\u7B14\u8BB0\u2026", "");
          res = await generateNoteFromUrl({ url: pageUrl, title: state.page.title || "" });
        } catch (e) {
          if (e && (e.code === "UNSUPPORTED_URL" || e.code === "NO_TRANSCRIPT" || e.code === "EMPTY_TRANSCRIPT")) {
            res = await generateNote({ kind, material, title: state.page.title || "", url: pageUrl });
          } else {
            throw e;
          }
        }
      } else {
        res = await generateNote({ kind, material, title: state.page.title || "", url: pageUrl });
      }
      const markdown = String(res && res.markdown || "").trim();
      if (!markdown) throw new Error("\u5927\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u5185\u5BB9");
      const sec = splitNoteSections(markdown);
      const tagText = String(sec.map["\u6807\u7B7E"] || sec.map["tags"] || sec.map["Tags"] || "").trim();
      const tags = normalizeTags(tagText, 6);
      if (tags.length) {
        state.tags = tags.join(", ");
        $("tagsInput").value = state.tags;
      }
      const parts = [];
      for (const name of sec.order) {
        if (/^概\s*要$/.test(name)) continue;
        if (/^(标\s*签|tags?)$/i.test(name)) continue;
        const text = String(sec.map[name] || "").trim();
        if (!text) continue;
        parts.push(`## ${name}`, "", text, "");
      }
      const body = parts.length ? parts.join("\n").trim() : markdown;
      const cfg = state.noteConfig;
      const start = cfg && cfg.autoBlock && cfg.autoBlock.start;
      const end = cfg && cfg.autoBlock && cfg.autoBlock.end;
      state.bodyText = start && end ? `${start}
${body}
${end}` : body;
      state.bodyDirty = true;
      $("bodyInput").value = state.bodyText;
      updatePreview();
      const model = res && res.model || "";
      toast(`AI \u7B14\u8BB0\u5DF2\u751F\u6210${model ? `\uFF08${model}\uFF09` : ""}`);
      setSaveStatus(`\u5DF2\u7528\u63D2\u4EF6\u91CC\u7684\u5927\u6A21\u578B\u751F\u6210\u7B14\u8BB0${model ? `\uFF08${model}\uFF09` : ""}\u3002\u53EF\u4EE5\u7EE7\u7EED\u624B\u52A8\u7F16\u8F91\uFF0C\u6216\u76F4\u63A5\u4FDD\u5B58\u3002`, "ok");
    } catch (e) {
      const msg = String(e && e.message || e || "AI \u751F\u6210\u5931\u8D25");
      setSaveStatus(msg, "error");
      toast(msg, "error");
    } finally {
      state.aiBusy = false;
      btn.disabled = false;
      btn.textContent = "AI \u751F\u6210\u7B14\u8BB0";
    }
  }
  async function aiAsk() {
    if (state.aiBusy) return;
    if (!state.bridge || !state.bridge.connected) {
      toast("\u8BF7\u5148\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6", "error");
      return;
    }
    const question = String($("aiQuestionInput") && $("aiQuestionInput").value || "").trim();
    if (!question) {
      toast("\u5148\u5199\u8981\u8FFD\u95EE\u7684\u95EE\u9898", "error");
      return;
    }
    const material = String(state.bodyText || state.page.content || state.page.contentMarkdown || "").trim();
    if (!material) {
      toast("\u6B63\u6587\u4E3A\u7A7A\uFF0C\u5148\u6709\u5185\u5BB9\u518D\u8FFD\u95EE", "error");
      return;
    }
    const btn = $("aiAskBtn");
    state.aiBusy = true;
    btn.disabled = true;
    btn.textContent = "\u8FFD\u95EE\u4E2D\u2026";
    setSaveStatus("\u6B63\u5728\u8BA9\u63D2\u4EF6\u91CC\u7684\u5927\u6A21\u578B\u56DE\u7B54\u8FFD\u95EE\u2026", "");
    try {
      const prompt = [
        "\u8BF7\u53EA\u6839\u636E\u7ED9\u5B9A\u6750\u6599\u56DE\u7B54\u4E0B\u9762\u7684\u95EE\u9898\uFF0C\u7ED3\u8BBA\u5148\u884C\uFF0C\u518D\u7ED9\u4F9D\u636E\uFF0C\u7B80\u6D01\u5206\u70B9\uFF0C\u4E0D\u8D85\u8FC7 200 \u5B57\uFF1B\u6750\u6599\u91CC\u6CA1\u6709\u5C31\u76F4\u8BF4\u6CA1\u6709\u3002",
        "",
        "\u95EE\u9898\uFF1A" + question
      ].join("\n");
      const res = await generateNote({
        kind: state.page.kind === "video" ? "video" : "article",
        material,
        title: state.page.title || "",
        url: state.page.url || state.page.pageUrl || "",
        prompt
      });
      const answer = String(res && res.markdown || "").trim();
      if (!answer) throw new Error("\u5927\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u5185\u5BB9");
      const section = `## \u8FFD\u95EE

- \u95EE\uFF1A${question}
- \u7B54\uFF1A${answer.replace(/\n+/g, " ")}`;
      if (/^##\s*追问\s*$/m.test(state.bodyText)) {
        state.bodyText = `${state.bodyText}

- \u95EE\uFF1A${question}
- \u7B54\uFF1A${answer.replace(/\n+/g, " ")}`;
      } else {
        state.bodyText = `${state.bodyText.trimEnd()}

${section}`;
      }
      state.bodyDirty = true;
      $("bodyInput").value = state.bodyText;
      updatePreview();
      $("aiQuestionInput").value = "";
      toast("\u8FFD\u95EE\u5DF2\u8FFD\u52A0\u5230\u6B63\u6587");
      setSaveStatus("\u5DF2\u628A\u8FFD\u95EE\u56DE\u7B54\u8FFD\u52A0\u5230\u6B63\u6587\u300C## \u8FFD\u95EE\u300D\u5C0F\u8282\u3002", "ok");
    } catch (e) {
      const msg = String(e && e.message || e || "\u8FFD\u95EE\u5931\u8D25");
      setSaveStatus(msg, "error");
      toast(msg, "error");
    } finally {
      state.aiBusy = false;
      btn.disabled = false;
      btn.textContent = "AI \u8FFD\u95EE";
    }
  }
  async function aiTranslate() {
    if (state.aiBusy) return;
    if (!state.bridge || !state.bridge.connected) {
      toast("\u8BF7\u5148\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6", "error");
      return;
    }
    const material = String(state.bodyText || "").trim();
    if (!material) {
      toast("\u6B63\u6587\u4E3A\u7A7A\uFF0C\u5148\u6709\u5185\u5BB9\u518D\u7FFB\u8BD1", "error");
      return;
    }
    const btn = $("aiTranslateBtn");
    state.aiBusy = true;
    btn.disabled = true;
    btn.textContent = "\u7FFB\u8BD1\u4E2D\u2026";
    setSaveStatus("\u6B63\u5728\u8BA9\u63D2\u4EF6\u91CC\u7684\u5927\u6A21\u578B\u7FFB\u8BD1\u7B14\u8BB0\u2026", "");
    try {
      const prompt = "\u8BF7\u628A\u4E0B\u9762\u8FD9\u6BB5\u4E2D\u6587\u7B14\u8BB0\u7FFB\u8BD1\u6210\u81EA\u7136\u3001\u51C6\u786E\u7684\u82F1\u6587 Markdown\uFF0C\u4FDD\u7559\u539F\u6765\u7684 ## \u5C0F\u8282\u6807\u9898\u7ED3\u6784\u4E0E\u65F6\u95F4\u6233\uFF0C\u4E0D\u8981\u52A0\u89E3\u91CA\uFF0C\u53EA\u8F93\u51FA\u8BD1\u6587\u3002\n\n\u6750\u6599\uFF1A";
      const res = await generateNote({
        kind: state.page.kind === "video" ? "video" : "article",
        material,
        title: state.page.title || "",
        url: state.page.url || state.page.pageUrl || "",
        prompt
      });
      const translated = String(res && res.markdown || "").trim();
      if (!translated) throw new Error("\u5927\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u5185\u5BB9");
      state.bodyText = `${state.bodyText.trimEnd()}

## English

${translated}`;
      state.bodyDirty = true;
      $("bodyInput").value = state.bodyText;
      updatePreview();
      toast("\u82F1\u6587\u8BD1\u6587\u5DF2\u8FFD\u52A0\u5230\u6B63\u6587");
      setSaveStatus("\u5DF2\u628A\u82F1\u6587\u8BD1\u6587\u8FFD\u52A0\u5230\u6B63\u6587\u300C## English\u300D\u5C0F\u8282\u3002", "ok");
    } catch (e) {
      const msg = String(e && e.message || e || "\u7FFB\u8BD1\u5931\u8D25");
      setSaveStatus(msg, "error");
      toast(msg, "error");
    } finally {
      state.aiBusy = false;
      btn.disabled = false;
      btn.textContent = "AI \u7FFB\u8BD1";
    }
  }
  async function enrichFromEditor() {
    if (!state.bridge || !state.bridge.connected) {
      toast("\u8BF7\u5148\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6", "error");
      return;
    }
    const btn = $("enrichBtn");
    btn.disabled = true;
    btn.textContent = "\u8865\u5168\u4E2D\u2026";
    setSaveStatus("\u6B63\u5728\u8BA9\u63D2\u4EF6\u8865\u5168 Clippings \u91CC\u7684\u89C6\u9891\u526A\u85CF\u65F6\u95F4\u6233\u2026", "");
    try {
      const res = await enrichClippings();
      const msg = res && res.message || "\u5DF2\u8865\u5168 Clippings \u76EE\u5F55\u91CC\u7684\u89C6\u9891\u526A\u85CF\u65F6\u95F4\u6233";
      setSaveStatus(msg, "ok");
      toast(msg);
    } catch (e) {
      const msg = String(e && e.message || e || "\u8865\u5168\u5931\u8D25");
      setSaveStatus(msg, "error");
      toast(msg, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "\u8865\u5168\u526A\u85CF\u65F6\u95F4\u6233";
    }
  }
  function composeNote() {
    const ctx = getContext();
    return buildNote({
      template: state.template,
      context: ctx,
      propertyValues: state.propertyValues,
      tags: state.tags,
      folder: state.folder,
      noteName: state.noteName,
      bodyOverride: state.bodyText,
      bodyDirty: true,
      includeHighlights: state.includeHighlights,
      extraFrontmatter: state.settings && state.settings.pluginSync && state.settings.pluginSync.extraFrontmatter || ""
    });
  }
  function applyTemplateDefaults(resetAll) {
    const template = state.template;
    const ctx = getContext();
    const values = {};
    for (const def of template.properties || []) {
      if (!def || !def.name) continue;
      values[def.name] = renderString(def.value, ctx);
    }
    state.propertyValues = values;
    if (resetAll || !state.folderDirty) {
      const syncedFolder = state.settings && state.settings.pluginSync && state.settings.pluginSync.folder;
      state.folder = renderString(template.folder || syncedFolder || state.settings.defaultFolder || "Clippings", ctx);
      state.folderDirty = false;
    }
    if (resetAll || !state.noteNameDirty) {
      state.noteName = renderString(template.noteName || "{{title}}", ctx);
      state.noteNameDirty = false;
    }
    if (resetAll) {
      state.bodyDirty = false;
      regenerateBody(false);
    } else if (!state.bodyDirty) {
      regenerateBody(false);
    }
  }
  function renderPageHeader() {
    const page = state.page;
    const site = siteForUrl(page.url);
    $("siteBadge").textContent = site ? site.short : "\u2014";
    $("siteBadge").style.background = site ? site.accent : "var(--surface-3)";
    $("siteBadge").style.color = site && site.id === "tiktok" ? "#0b1b1c" : "#fff";
    $("pageTitle").textContent = page.title || "\u672A\u547D\u540D\u9875\u9762";
    $("pageUrl").textContent = page.url || page.pageUrl || "";
    const kindEl = $("pageKind");
    if (kindEl) kindEl.textContent = page.kind === "video" ? "\u5DF2\u8BC6\u522B\u4E3A\u89C6\u9891" : "\u5DF2\u8BC6\u522B\u4E3A\u6587\u7AE0";
    $("wordCount").textContent = `${page.wordCount || 0} \u5B57`;
    $("readTime").textContent = `\u7EA6 ${page.readingMinutes || 1} \u5206\u949F`;
    if (page.selectionMarkdown) {
      show($("selectionBox"), true);
      $("selectionText").textContent = page.selection || page.selectionMarkdown;
      $("selectionLength").textContent = `${page.selection.length || page.selectionMarkdown.length} \u5B57`;
    } else {
      show($("selectionBox"), false);
    }
  }
  function renderTemplateOptions() {
    const select = $("templateSelect");
    select.textContent = "";
    const custom = state.templates.filter((t) => !t.builtin);
    const builtin = state.templates.filter((t) => t.builtin);
    const addGroup = (label, list) => {
      if (!list.length) return;
      const group = document.createElement("optgroup");
      group.label = label;
      for (const t of list) {
        const opt = document.createElement("option");
        opt.value = t.id;
        opt.textContent = t.name;
        group.appendChild(opt);
      }
      select.appendChild(group);
    };
    addGroup("\u81EA\u5B9A\u4E49\u6A21\u677F", custom);
    addGroup("\u5185\u7F6E\u6A21\u677F", builtin);
    select.value = state.template.id;
  }
  function renderProperties() {
    const wrap = $("properties");
    wrap.textContent = "";
    let count = 0;
    for (const def of state.template.properties || []) {
      if (!def || !def.name || def.name === "tags") continue;
      count += 1;
      const row = document.createElement("div");
      row.className = "property-row";
      const label = document.createElement("label");
      label.textContent = def.name;
      label.title = def.name;
      const input = document.createElement("input");
      input.className = "input";
      input.type = "text";
      input.spellcheck = false;
      input.autocomplete = "off";
      input.value = state.propertyValues[def.name] != null ? state.propertyValues[def.name] : "";
      input.dataset.prop = def.name;
      input.setAttribute("aria-label", `\u5C5E\u6027 ${def.name}`);
      input.addEventListener("input", () => {
        state.propertyValues[def.name] = input.value;
        if (!state.bodyDirty) regenerateBody(true);
        if (!state.noteNameDirty && (def.name === "title" || def.name === "source")) {
          state.noteName = renderString(state.template.noteName || "{{title}}", getContext());
          $("noteNameInput").value = state.noteName;
        }
        updatePreview();
      });
      row.append(label, input);
      wrap.appendChild(row);
    }
    show($("propertiesEmpty"), count === 0);
  }
  function renderOptions() {
    $("folderInput").value = state.folder;
    $("noteNameInput").value = state.noteName;
    $("tagsInput").value = state.tags;
    const hasSelection = !!(state.page.selectionMarkdown || state.page.selection);
    show($("selectionOnlyWrap"), hasSelection);
    show($("highlightsWrap"), hasSelection);
    $("selectionOnlyCheck").checked = state.selectionOnly;
    $("highlightsCheck").checked = state.includeHighlights;
    $("highlightsCheck").disabled = state.selectionOnly;
  }
  function updatePreview() {
    const note = composeNote();
    const parsed = new DOMParser().parseFromString(renderMarkdownPreview(note.markdown), "text/html");
    $("preview").replaceChildren(...Array.from(parsed.body.childNodes));
    $("sourcePreview").textContent = note.markdown;
    $("pathPreview").textContent = `${note.folder}/${note.filename}`;
    $("pathPreview").title = `${note.folder}/${note.filename}`;
    const useSource = $("sourceToggle").checked;
    show($("preview"), !useSource);
    show($("sourcePreview"), useSource);
  }
  function refreshAll() {
    renderOptions();
    $("bodyInput").value = state.bodyText;
    updatePreview();
  }
  async function renderBridge() {
    const pill = $("statusBtn");
    const text = $("statusText");
    text.textContent = "\u68C0\u6D4B\u4E2D";
    pill.className = "status-pill";
    let status;
    try {
      status = await getBridgeStatus(state.settings);
    } catch (e) {
      status = { connected: false, paired: false, bridge: null };
    }
    state.bridge = status;
    if (status.connected) {
      text.textContent = "\u5DF2\u8FDE\u63A5";
      pill.className = "status-pill ok";
      pill.title = `\u5DF2\u8FDE\u63A5 Video Note Studio\uFF08\u7AEF\u53E3 ${status.port}\uFF09`;
    } else {
      text.textContent = status.bridge ? "\u672A\u914D\u5BF9" : "\u63D2\u4EF6\u672A\u8FD0\u884C";
      pill.className = "status-pill warn";
      pill.title = "\u5728\u8BBE\u7F6E\u91CC\u8F93\u5165\u914D\u5BF9\u7801\u5373\u53EF\u8FDE\u63A5";
    }
    if (status.connected) {
      try {
        state.noteConfig = await getNoteConfig();
      } catch {
        state.noteConfig = null;
      }
    } else {
      state.noteConfig = null;
    }
    refreshAiUi();
  }
  function refreshAiUi() {
    const btn = $("aiBtn");
    const hint = $("aiHint");
    if (!btn) return;
    const connected = !!(state.bridge && state.bridge.connected);
    const cfg = state.noteConfig;
    if (!connected) {
      btn.disabled = true;
      btn.title = "\u5148\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6\uFF08\u8F93\u5165\u914D\u5BF9\u7801\uFF09\u540E\u624D\u80FD\u8C03\u7528\u63D2\u4EF6\u91CC\u7684\u5927\u6A21\u578B";
      if (hint) {
        hint.textContent = "\u8FDE\u63A5\u672C\u673A Video Note Studio \u63D2\u4EF6\u540E\uFF0C\u8FD9\u91CC\u53EF\u4EE5\u8C03\u7528\u63D2\u4EF6\u91CC\u914D\u7F6E\u7684\u5927\u6A21\u578B\u751F\u6210\u7B14\u8BB0\u3002";
        hint.classList.remove("hidden");
      }
      return;
    }
    if (cfg && cfg.enabled === false) {
      btn.disabled = true;
      btn.title = "\u63D2\u4EF6\u91CC\u8FD8\u6CA1\u6709\u914D\u7F6E\u5927\u6A21\u578B";
      if (hint) {
        hint.textContent = "Video Note Studio \u63D2\u4EF6\u91CC\u8FD8\u6CA1\u6709\u914D\u7F6E\u5927\u6A21\u578B\uFF1A\u5230 Obsidian \u2192 \u8BBE\u7F6E \u2192 Video Note Studio \u2192\u300C\u6A21\u578B API\u300D\u91CC\u586B\u597D Base URL / API Key / \u6A21\u578B\uFF0C\u518D\u6765\u751F\u6210\u3002";
        hint.classList.remove("hidden");
      }
      return;
    }
    btn.disabled = false;
    btn.title = "\u8C03\u7528 Video Note Studio \u63D2\u4EF6\u91CC\u914D\u7F6E\u7684\u5927\u6A21\u578B\u751F\u6210\u7B14\u8BB0\uFF08\u4E0E\u63D2\u4EF6\u540C\u6B3E\u63D0\u793A\u8BCD\uFF09";
    if (hint) {
      const model = cfg && cfg.model ? `\uFF08${cfg.model}\uFF09` : "";
      hint.textContent = `AI \u751F\u6210\u7B14\u8BB0\u4F1A\u901A\u8FC7\u672C\u673A\u63D2\u4EF6\u8C03\u7528\u4F60\u914D\u7F6E\u7684\u5927\u6A21\u578B${model}\uFF0C\u63D0\u793A\u8BCD\u4E0E\u7B14\u8BB0\u683C\u5F0F\u548C\u63D2\u4EF6\u5B8C\u5168\u4E00\u81F4\uFF1B\u9875\u9762\u6B63\u6587\u4F1A\u53D1\u9001\u7ED9\u4F60\u81EA\u5DF1\u914D\u7F6E\u7684\u6A21\u578B\u670D\u52A1\u3002`;
      hint.classList.remove("hidden");
    }
  }
  async function saveNote() {
    if (state.saving) return;
    const note = composeNote();
    if (!String(note.body || "").trim()) {
      setSaveStatus("\u6B63\u6587\u662F\u7A7A\u7684\uFF0C\u5148\u5199\u70B9\u5185\u5BB9\u518D\u4FDD\u5B58\u3002", "error");
      return;
    }
    setSaveBusy(true);
    setSaveStatus("\u6B63\u5728\u4FDD\u5B58\u5230 Video Note Studio\u2026", "");
    try {
      const res = await sendClip({
        ...note,
        mode: state.settings.saveMode || "create",
        open: state.settings.openAfterSave !== false
      });
      const path = res && res.path || `${note.folder}/${note.filename}`;
      setSaveStatus(`\u5DF2\u4FDD\u5B58\uFF1A${path}${res && res.updated ? "\uFF08\u5DF2\u66F4\u65B0\uFF09" : ""}`, "ok");
      await addRecentClip(state.settings, { title: note.title, path, url: note.sourceUrl });
      state.settings = await getSettings();
      if (state.draft && state.draft.id) {
        deleteDraft(state.draft.id).catch(() => {
        });
        state.draftSaved = true;
      }
      toast("\u5DF2\u4FDD\u5B58\u5230 Obsidian");
    } catch (e) {
      const msg = String(e && e.message || e || "\u4FDD\u5B58\u5931\u8D25");
      setSaveStatus(msg, "error");
      toast("\u4FDD\u5B58\u5931\u8D25", "error");
    } finally {
      setSaveBusy(false);
    }
  }
  async function copyMarkdown() {
    const note = composeNote();
    try {
      await navigator.clipboard.writeText(note.markdown);
      toast("Markdown \u5DF2\u590D\u5236");
      setSaveStatus("\u5DF2\u590D\u5236 Markdown\uFF0C\u53EF\u4EE5\u7C98\u8D34\u5230\u4EFB\u610F\u7B14\u8BB0\u91CC\u3002", "ok");
    } catch {
      toast("\u590D\u5236\u5931\u8D25", "error");
    }
  }
  function downloadMarkdown() {
    const note = composeNote();
    const blob = new Blob([note.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = note.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
    toast("\u5DF2\u4E0B\u8F7D .md \u6587\u4EF6");
    setSaveStatus(`\u5DF2\u4E0B\u8F7D\uFF1A${note.filename}`, "ok");
  }
  async function openInObsidian() {
    const note = composeNote();
    const qs = [];
    const add = (key, value) => {
      if (value == null) qs.push(key);
      else qs.push(`${key}=${encodeURIComponent(value)}`);
    };
    add("file", `${note.folder}/${note.noteName}`);
    if (state.settings.saveMode === "append") add("append", "true");
    else if (state.settings.saveMode === "overwrite") add("overwrite", "true");
    const vault = state.bridge && state.bridge.status ? state.bridge.status.vault : "";
    if (vault) add("vault", vault);
    if (state.settings.openAfterSave === false) add("silent", "true");
    let usedClipboard = false;
    if (note.markdown.length > 6e3) {
      try {
        await navigator.clipboard.writeText(note.markdown);
        usedClipboard = true;
      } catch {
        usedClipboard = false;
      }
    }
    if (usedClipboard) {
      qs.push("clipboard");
      add("content", "\u526A\u85CF\u5185\u5BB9\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F\u3002\u5982\u679C Obsidian \u65E0\u6CD5\u8BFB\u53D6\u526A\u8D34\u677F\uFF0C\u8BF7\u56DE\u5230\u6269\u5C55\u70B9\u300C\u590D\u5236 Markdown\u300D\u3002");
    } else {
      add("content", note.markdown);
    }
    const uri = `obsidian://new?${qs.join("&")}`;
    if (uri.length > 12e3) {
      const ok = window.confirm("\u8FD9\u7BC7\u526A\u85CF\u6BD4\u8F83\u957F\uFF0CObsidian URI \u53EF\u80FD\u56E0\u4E3A\u5730\u5740\u8FC7\u957F\u800C\u5931\u8D25\u3002\n\n\u5EFA\u8BAE\u6539\u7528\u300C\u4FDD\u5B58\u5230 Video Note Studio\u300D\u6216\u300C\u4E0B\u8F7D .md\u300D\u3002\u4ECD\u7136\u5C1D\u8BD5\u7528 URI \u6253\u5F00\u5417\uFF1F");
      if (!ok) return;
    }
    const a = document.createElement("a");
    a.href = uri;
    a.textContent = "Open in Obsidian";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setSaveStatus(usedClipboard ? "\u5DF2\u628A Markdown \u590D\u5236\u5230\u526A\u8D34\u677F\u5E76\u8BF7\u6C42 Obsidian \u6253\u5F00\uFF1B\u82E5\u6CA1\u6709\u53CD\u5E94\uFF0C\u8BF7\u6539\u7528\u300C\u4FDD\u5B58\u5230 Video Note Studio\u300D\u3002" : "\u5DF2\u8BF7\u6C42 Obsidian \u6253\u5F00\u3002\u82E5\u6CA1\u6709\u53CD\u5E94\uFF0C\u8BF7\u6539\u7528\u300C\u4FDD\u5B58\u5230 Video Note Studio\u300D\u3002", "");
  }
  async function closeSelf() {
    try {
      const tab = await api.tabs.getCurrent();
      if (tab && tab.id != null) {
        await api.tabs.remove(tab.id);
        return;
      }
    } catch {
    }
    window.close();
  }
  function bindEvents() {
    $("optionsBtn").addEventListener("click", () => openOptionsPage());
    $("statusBtn").addEventListener("click", () => openOptionsPage());
    $("closeErrorBtn").addEventListener("click", closeSelf);
    $("cancelBtn").addEventListener("click", closeSelf);
    for (const el of document.querySelectorAll("input, textarea, select")) {
      el.addEventListener("input", scheduleDraftSave);
      el.addEventListener("change", scheduleDraftSave);
    }
    $("templateSelect").addEventListener("change", (e) => {
      state.template = findTemplate(state.templates, e.target.value);
      state.folderDirty = false;
      state.noteNameDirty = false;
      state.bodyDirty = false;
      applyTemplateDefaults(true);
      renderProperties();
      refreshAll();
    });
    $("folderInput").addEventListener("input", (e) => {
      state.folder = e.target.value;
      state.folderDirty = true;
      updatePreview();
    });
    $("noteNameInput").addEventListener("input", (e) => {
      state.noteName = e.target.value;
      state.noteNameDirty = true;
      updatePreview();
    });
    $("tagsInput").addEventListener("input", (e) => {
      state.tags = e.target.value;
      updatePreview();
    });
    $("bodyInput").addEventListener("input", (e) => {
      state.bodyText = e.target.value;
      state.bodyDirty = true;
      updatePreview();
    });
    $("selectionOnlyCheck").addEventListener("change", (e) => {
      state.selectionOnly = !!e.target.checked;
      state.bodyDirty = false;
      regenerateBody(true);
      renderOptions();
      updatePreview();
    });
    $("highlightsCheck").addEventListener("change", (e) => {
      state.includeHighlights = !!e.target.checked;
      state.bodyDirty = false;
      regenerateBody(true);
      updatePreview();
    });
    $("regenerateBtn").addEventListener("click", () => {
      state.bodyDirty = false;
      regenerateBody(true);
      updatePreview();
      toast("\u5DF2\u6309\u6A21\u677F\u91CD\u65B0\u751F\u6210\u6B63\u6587");
    });
    $("sourceToggle").addEventListener("change", updatePreview);
    $("aiBtn").addEventListener("click", aiGenerate);
    $("aiAskBtn").addEventListener("click", aiAsk);
    $("aiTranslateBtn").addEventListener("click", aiTranslate);
    $("enrichBtn").addEventListener("click", enrichFromEditor);
    $("saveBtn").addEventListener("click", saveNote);
    $("copyBtn").addEventListener("click", copyMarkdown);
    $("downloadBtn").addEventListener("click", downloadMarkdown);
    $("obsidianBtn").addEventListener("click", openInObsidian);
    api.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes["vns.settings"]) return;
      getSettings().then((s) => {
        state.settings = s;
        renderBridge();
      }).catch(() => {
      });
    });
  }
  async function init() {
    const params = new URLSearchParams(location.search);
    const id = params.get("draft");
    if (!id) {
      showLoadError("\u7F3A\u5C11\u526A\u85CF\u8349\u7A3F\u3002\u8BF7\u4ECE\u7F51\u9875\u5DE5\u5177\u680F\u91CD\u65B0\u6253\u5F00\u526A\u85CF\u9762\u677F\u3002");
      return;
    }
    const draft = await getDraft(id);
    if (!draft || !draft.page) {
      showLoadError("\u8349\u7A3F\u5DF2\u8FC7\u671F\u6216\u4E0D\u5B58\u5728\u3002\u8BF7\u56DE\u5230\u7F51\u9875\uFF0C\u91CD\u65B0\u70B9\u51FB\u300C\u526A\u85CF\u4E3A\u7B14\u8BB0\u300D\u3002");
      return;
    }
    state.draft = draft;
    state.page = draft.page;
    state.settings = await getSettings();
    state.templates = allTemplates(state.settings.customTemplates);
    state.template = pickTemplate(state.templates, state.page.url, state.settings.defaultTemplateId, state.page.kind || "");
    state.context = buildContext(state.page);
    state.selectionOnly = !!draft.selectionOnly && !!state.page.selectionMarkdown;
    state.includeHighlights = state.settings.includeHighlights !== false;
    state.tags = "";
    state.folderDirty = false;
    state.noteNameDirty = false;
    state.bodyDirty = false;
    const edits = draft.edits;
    if (edits && edits.templateId) {
      const found = state.templates.find((t) => t.id === edits.templateId);
      if (found) state.template = found;
    }
    applyTemplateDefaults(true);
    let restored = false;
    if (edits) {
      if (typeof edits.tags === "string") state.tags = edits.tags;
      if (typeof edits.folder === "string" && edits.folder) {
        state.folder = edits.folder;
        state.folderDirty = true;
      }
      if (typeof edits.noteName === "string" && edits.noteName) {
        state.noteName = edits.noteName;
        state.noteNameDirty = true;
      }
      if (typeof edits.bodyText === "string" && edits.bodyText) {
        state.bodyText = edits.bodyText;
        state.bodyDirty = true;
      }
      if (edits.propertyValues && typeof edits.propertyValues === "object") {
        state.propertyValues = { ...state.propertyValues, ...edits.propertyValues };
      }
      if (typeof edits.selectionOnly === "boolean" && state.page.selectionMarkdown) state.selectionOnly = edits.selectionOnly;
      if (typeof edits.includeHighlights === "boolean") state.includeHighlights = edits.includeHighlights;
      restored = true;
    }
    if (state.selectionOnly && state.page.selectionMarkdown && !state.bodyDirty) {
      state.bodyText = renderBody(state.template, getContext(), { includeHighlights: state.includeHighlights });
    }
    renderPageHeader();
    renderTemplateOptions();
    renderProperties();
    renderOptions();
    $("bodyInput").value = state.bodyText;
    updatePreview();
    bindEvents();
    renderBridge();
    show($("editorMain"), true);
    setSaveStatus(restored ? "\u5DF2\u6062\u590D\u4E0A\u6B21\u672A\u4FDD\u5B58\u7684\u7F16\u8F91\u5185\u5BB9\uFF08\u81EA\u52A8\u4FDD\u5B58\u7684\u8349\u7A3F\uFF09\u3002" : state.settings.openAfterSave !== false ? "\u4FDD\u5B58\u540E\u4F1A\u5199\u5165 Obsidian \u5E76\u81EA\u52A8\u6253\u5F00\u7B14\u8BB0\u3002" : "\u4FDD\u5B58\u540E\u4F1A\u5199\u5165 Obsidian\u3002", "");
  }
  init().catch((e) => {
    console.error("[vns] editor init failed", e);
    showLoadError(String(e && e.message || e || "\u7F16\u8F91\u5668\u521D\u59CB\u5316\u5931\u8D25"));
  });
})();
