(() => {
  // src/lib/browser.js
  var root = typeof globalThis !== "undefined" ? globalThis : self;
  var api = root.browser ?? root.chrome;
  var isFirefox = !!(root.browser && !root.chrome);
  var runtimeId = api?.runtime?.id || "unknown";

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
  function allTemplates(customTemplates) {
    return [...Array.isArray(customTemplates) ? customTemplates : [], ...BUILTIN_TEMPLATES];
  }
  function newTemplate(partial = {}) {
    const id = partial.id || `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    return {
      id,
      name: partial.name || "\u81EA\u5B9A\u4E49\u6A21\u677F",
      description: partial.description || "",
      match: Array.isArray(partial.match) ? partial.match : String(partial.match || "").split(/\n+/).map((s) => s.trim()).filter(Boolean),
      folder: partial.folder || "Clippings",
      noteName: partial.noteName || "{{title}}",
      properties: Array.isArray(partial.properties) ? partial.properties : [],
      body: partial.body || "{{content}}",
      includeHighlights: partial.includeHighlights !== false,
      builtin: false,
      createdAt: partial.createdAt || (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  function cloneTemplate(template, overrides = {}) {
    return newTemplate({
      ...template,
      id: void 0,
      name: `${template.name} \u526F\u672C`,
      builtin: false,
      ...overrides
    });
  }
  function parsePropertiesText(text) {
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
  function propertiesToText(properties) {
    return (properties || []).map((p) => `${p.name}: ${p.value}`).join("\n");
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
  async function pairBridge(code) {
    const clean = String(code || "").trim();
    if (!clean) throw new BridgeError("\u8BF7\u8F93\u5165\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u7684\u914D\u5BF9\u7801", "EMPTY_CODE");
    const settings = await getSettings();
    const preferredPort = 0;
    let bridge = null;
    const candidatePort = preferredPort || Number(settings.bridgePort) || 0;
    if (candidatePort > 0) {
      try {
        bridge = { port: candidatePort, info: await pingBridge(candidatePort) };
      } catch {
        bridge = null;
      }
    }
    if (!bridge) bridge = await discoverBridge(0);
    let data;
    try {
      data = await fetchJson(bridge.port, "/v1/pair", {
        method: "POST",
        body: {
          code: clean,
          client: {
            name: "Video Note Studio \u6D4F\u89C8\u5668\u6269\u5C55",
            version: api.runtime.getManifest().version,
            id: api.runtime.id
          }
        }
      });
    } catch (e) {
      if (e.code === "NOT_VNS") {
        throw new BridgeError("\u53D1\u73B0\u7684\u672C\u673A\u7AEF\u53E3\u4E0D\u662F Video Note Studio \u63D2\u4EF6\uFF0C\u8BF7\u68C0\u67E5\u662F\u5426\u6709\u5176\u4ED6\u7A0B\u5E8F\u5360\u7528 27125-27134", "NOT_VNS");
      }
      if (e.code === "BAD_PAIRING_CODE") throw new BridgeError("\u914D\u5BF9\u7801\u4E0D\u6B63\u786E\uFF0C\u8BF7\u56DE\u5230\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u91CD\u65B0\u590D\u5236", "BAD_PAIRING_CODE");
      throw e;
    }
    if (!data || !data.token) throw new BridgeError("\u63D2\u4EF6\u6CA1\u6709\u8FD4\u56DE\u914D\u5BF9\u4EE4\u724C", "BAD_RESPONSE");
    await saveSettings({
      bridgeToken: data.token,
      bridgePort: preferredPort || bridge.port,
      bridgeConnectedAt: Date.now(),
      bridgeClientId: api.runtime.id
    });
    return { token: data.token, port: bridge.port, bridge: bridge.info, status: data.status || null };
  }
  async function disconnectBridge() {
    await saveSettings({ bridgeToken: "", bridgePort: 0, bridgeConnectedAt: 0 });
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

  // src/options/options.js
  var $ = (id) => document.getElementById(id);
  var state = {
    settings: null,
    bridge: null,
    editingId: null,
    editingTemplate: null,
    section: "connection"
  };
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
  function switchSection(name) {
    const allowed = ["connection", "templates", "clip", "privacy", "about"];
    state.section = allowed.includes(name) ? name : "connection";
    for (const btn of document.querySelectorAll(".nav-item")) {
      btn.classList.toggle("active", btn.dataset.section === state.section);
    }
    for (const sec of document.querySelectorAll(".section")) {
      sec.classList.toggle("hidden", sec.id !== `section-${state.section}`);
    }
    try {
      history.replaceState(null, "", `#${state.section}`);
    } catch {
    }
    if (state.section === "privacy") renderOrigins();
  }
  async function renderConnection() {
    const card = $("connStatus");
    const title = $("connTitle");
    const sub = $("connSub");
    const dot = $("connDot");
    title.textContent = "\u68C0\u6D4B\u4E2D\u2026";
    sub.textContent = "\u6B63\u5728\u67E5\u627E\u672C\u673A\u63D2\u4EF6";
    card.className = "card conn-status";
    show($("connDetails"), false);
    show($("disconnectBtn"), false);
    let status;
    try {
      status = await getBridgeStatus(state.settings);
    } catch (e) {
      status = { connected: false, paired: false, bridge: null, error: e.code || "ERROR" };
    }
    state.bridge = status;
    if (status.connected) {
      card.className = "card conn-status ok";
      title.textContent = "\u5DF2\u8FDE\u63A5 Video Note Studio";
      sub.textContent = `\u672C\u673A\u63D2\u4EF6\u8FD0\u884C\u5728 127.0.0.1:${status.port}\uFF0C\u53EF\u4EE5\u526A\u85CF\u548C\u53D1\u9001 Cookie\u3002`;
      show($("connDetails"), true);
      show($("disconnectBtn"), true);
      const info = status.status || {};
      $("detailVersion").textContent = info.version || "\u2014";
      $("detailPort").textContent = String(status.port || "\u2014");
      $("detailVault").textContent = info.vault || "\u2014";
      const ck = info.cookies || {};
      $("detailCookies").textContent = `${ck.sites || 0} \u4E2A\u7AD9\u70B9 / ${ck.total || 0} \u4E2A Cookie`;
      let cfg = null;
      try {
        cfg = await getNoteConfig();
      } catch {
        cfg = null;
      }
      state.noteConfig = cfg;
      $("detailLlm").textContent = cfg ? cfg.enabled ? cfg.model || "\u5DF2\u914D\u7F6E" : "\u672A\u914D\u7F6E" : "\u2014";
      show($("llmHint"), !!(cfg && cfg.enabled === false));
      if (cfg && cfg.enabled === false) {
        $("llmHint").textContent = "\u6269\u5C55\u7684\u300CAI \u751F\u6210\u7B14\u8BB0\u300D\u590D\u7528\u63D2\u4EF6\u91CC\u914D\u7F6E\u7684\u5927\u6A21\u578B\uFF1A\u8BF7\u5230 Obsidian \u2192 \u8BBE\u7F6E \u2192 Video Note Studio \u2192\u300C\u6A21\u578B API\u300D\u91CC\u586B\u597D Base URL / API Key / \u6A21\u578B\u3002";
      }
      if (cfg) {
        const synced = {
          folder: String(cfg.folder || "Clippings"),
          extraFrontmatter: String(cfg.extraFrontmatter || ""),
          autoTags: cfg.autoTags !== false,
          autoBlock: cfg.autoBlock || null,
          syncedAt: Date.now()
        };
        const prev = state.settings.pluginSync || {};
        if (prev.folder !== synced.folder || prev.extraFrontmatter !== synced.extraFrontmatter || prev.autoTags !== synced.autoTags) {
          state.settings = await saveSettings({ pluginSync: synced });
          try {
            renderClipSettings();
          } catch (e) {
          }
          $("pluginSyncInfo").textContent = `\u5DF2\u540C\u6B65\u63D2\u4EF6\u8BBE\u7F6E\uFF1A\u9ED8\u8BA4\u76EE\u5F55\u300C${synced.folder}\u300D${synced.extraFrontmatter ? "\uFF0C\u81EA\u5B9A\u4E49 Frontmatter " + synced.extraFrontmatter.split(/\r?\n/).filter(Boolean).length + " \u884C" : ""}`;
        }
      }
    } else {
      show($("llmHint"), false);
      $("detailLlm").textContent = "\u2014";
      card.className = "card conn-status warn";
      title.textContent = "\u5C1A\u672A\u8FDE\u63A5";
      if (status.bridge) {
        sub.textContent = status.paired ? `\u53D1\u73B0\u63D2\u4EF6\uFF08\u7AEF\u53E3 ${status.port}\uFF09\uFF0C\u4F46\u914D\u5BF9\u4EE4\u724C\u5DF2\u5931\u6548\u3002\u8BF7\u91CD\u65B0\u8F93\u5165\u914D\u5BF9\u7801\u3002` : `\u53D1\u73B0\u672C\u673A\u63D2\u4EF6\uFF08\u7AEF\u53E3 ${status.port}\uFF09\uFF0C\u8FD8\u9700\u8981\u8F93\u5165\u914D\u5BF9\u7801\u3002`;
      } else if (status.error === "LOCALHOST_PERMISSION_DENIED") {
        sub.textContent = "\u9700\u8981\u5141\u8BB8\u6269\u5C55\u8BBF\u95EE\u672C\u673A 127.0.0.1\uFF0C\u624D\u80FD\u8FDE\u63A5\u63D2\u4EF6\u3002";
      } else {
        sub.textContent = "\u6CA1\u6709\u53D1\u73B0\u672C\u673A\u63D2\u4EF6\u3002\u8BF7\u786E\u8BA4 Obsidian \u6B63\u5728\u8FD0\u884C\uFF0C\u5E76\u5728\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u5F00\u542F\u300C\u6D4F\u89C8\u5668\u6269\u5C55\u6865\u63A5\u300D\u3002";
      }
    }
    renderOrigins();
  }
  async function pair() {
    const input = $("pairingCode");
    const code = input.value.trim();
    if (!code) {
      $("pairErrorText").textContent = "\u8BF7\u8F93\u5165\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u7684\u914D\u5BF9\u7801";
      show($("pairError"), true);
      input.focus();
      return;
    }
    const btn = $("pairBtn");
    btn.disabled = true;
    btn.textContent = "\u8FDE\u63A5\u4E2D\u2026";
    show($("pairError"), false);
    try {
      await pairBridge(code);
      state.settings = await getSettings();
      input.value = "";
      await renderConnection();
      toast("\u5DF2\u8FDE\u63A5 Video Note Studio");
    } catch (e) {
      $("pairErrorText").textContent = String(e && e.message || e || "\u8FDE\u63A5\u5931\u8D25");
      show($("pairError"), true);
      toast("\u8FDE\u63A5\u5931\u8D25", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "\u8FDE\u63A5";
    }
  }
  async function disconnect() {
    await disconnectBridge();
    state.settings = await getSettings();
    await renderConnection();
    toast("\u5DF2\u65AD\u5F00\u8FDE\u63A5");
  }
  function templateBadges(t) {
    const wrap = document.createElement("div");
    wrap.className = "template-meta";
    const add = (text) => {
      const code = document.createElement("code");
      code.textContent = text;
      wrap.appendChild(code);
    };
    add(`\u76EE\u5F55: ${t.folder || "Clippings"}`);
    add(`\u6587\u4EF6: ${t.noteName || "{{title}}"}`);
    if (Array.isArray(t.match) && t.match.length) add(`\u5339\u914D: ${t.match.join(" , ")}`);
    add(`${(t.properties || []).length} \u4E2A\u5C5E\u6027`);
    return wrap;
  }
  function renderTemplates() {
    const list = $("templateList");
    list.textContent = "";
    const templates = allTemplates(state.settings.customTemplates);
    for (const t of templates) {
      const item = document.createElement("div");
      item.className = "card template-item";
      const main = document.createElement("div");
      main.className = "template-main";
      const name = document.createElement("div");
      name.className = "template-name";
      const title = document.createElement("span");
      title.textContent = t.name;
      const badge = document.createElement("span");
      badge.className = `badge ${t.builtin ? "" : "accent"}`;
      badge.textContent = t.builtin ? "\u5185\u7F6E" : "\u81EA\u5B9A\u4E49";
      name.append(title, badge);
      const desc = document.createElement("div");
      desc.className = "template-desc";
      desc.textContent = t.description || "\uFF08\u6CA1\u6709\u8BF4\u660E\uFF09";
      main.append(name, desc, templateBadges(t));
      const actions = document.createElement("div");
      actions.className = "template-actions";
      const dup = document.createElement("button");
      dup.className = "btn small";
      dup.type = "button";
      dup.textContent = "\u590D\u5236\u4E3A\u81EA\u5B9A\u4E49";
      dup.addEventListener("click", () => openTemplateEditor(cloneTemplate(t), true));
      actions.appendChild(dup);
      if (!t.builtin) {
        const edit = document.createElement("button");
        edit.className = "btn small";
        edit.type = "button";
        edit.textContent = "\u7F16\u8F91";
        edit.addEventListener("click", () => openTemplateEditor(t, false));
        const del = document.createElement("button");
        del.className = "btn danger small";
        del.type = "button";
        del.textContent = "\u5220\u9664";
        del.addEventListener("click", () => deleteTemplate(t));
        actions.append(edit, del);
      }
      item.append(main, actions);
      list.appendChild(item);
    }
  }
  function setTemplateError(message) {
    const box = $("tplError");
    if (!message) {
      show(box, false);
      return;
    }
    $("tplErrorText").textContent = message;
    show(box, true);
  }
  function openTemplateEditor(template, isNew) {
    state.editingId = isNew ? null : template.id;
    state.editingTemplate = template;
    $("templateEditorTitle").textContent = isNew ? "\u65B0\u5EFA / \u590D\u5236\u6A21\u677F" : "\u7F16\u8F91\u6A21\u677F";
    $("tplName").value = template.name || "";
    $("tplDesc").value = template.description || "";
    $("tplFolder").value = template.folder || "Clippings";
    $("tplNoteName").value = template.noteName || "{{title}}";
    $("tplMatch").value = Array.isArray(template.match) ? template.match.join("\n") : "";
    $("tplProperties").value = propertiesToText(template.properties);
    $("tplBody").value = template.body || "{{content}}";
    $("tplHighlights").checked = template.includeHighlights !== false;
    setTemplateError("");
    show($("templateEditor"), true);
    $("templateEditor").scrollIntoView({ behavior: "smooth", block: "start" });
    $("tplName").focus();
  }
  function closeTemplateEditor() {
    state.editingId = null;
    state.editingTemplate = null;
    show($("templateEditor"), false);
    setTemplateError("");
  }
  async function saveTemplate() {
    const name = $("tplName").value.trim();
    if (!name) {
      setTemplateError("\u8BF7\u586B\u5199\u6A21\u677F\u540D\u79F0");
      $("tplName").focus();
      return;
    }
    const match = $("tplMatch").value.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const data = {
      name,
      description: $("tplDesc").value.trim(),
      folder: $("tplFolder").value.trim() || "Clippings",
      noteName: $("tplNoteName").value.trim() || "{{title}}",
      match,
      properties: parsePropertiesText($("tplProperties").value),
      body: $("tplBody").value || "{{content}}",
      includeHighlights: !!$("tplHighlights").checked
    };
    const current = Array.isArray(state.settings.customTemplates) ? state.settings.customTemplates : [];
    let next;
    const wasEditing = !!state.editingId;
    if (state.editingId) {
      const existing = current.find((t) => t.id === state.editingId);
      if (!existing) {
        setTemplateError("\u8FD9\u4E2A\u6A21\u677F\u5DF2\u7ECF\u4E0D\u5B58\u5728\u4E86\uFF0C\u8BF7\u5173\u95ED\u7F16\u8F91\u5668\u540E\u91CD\u8BD5");
        return;
      }
      next = current.map((t) => t.id === state.editingId ? { ...t, ...data, updatedAt: (/* @__PURE__ */ new Date()).toISOString() } : t);
    } else {
      const created = newTemplate(data);
      let id = created.id;
      while (current.some((t) => t.id === id)) id = newTemplate({}).id;
      created.id = id;
      next = [...current, created];
    }
    state.settings = await saveSettings({ customTemplates: next });
    closeTemplateEditor();
    renderTemplates();
    renderClipSettings();
    toast(wasEditing ? "\u6A21\u677F\u5DF2\u66F4\u65B0" : "\u6A21\u677F\u5DF2\u4FDD\u5B58");
  }
  async function deleteTemplate(template) {
    if (!window.confirm(`\u5220\u9664\u81EA\u5B9A\u4E49\u6A21\u677F\u300C${template.name}\u300D\uFF1F\u5DF2\u526A\u85CF\u597D\u7684\u7B14\u8BB0\u4E0D\u4F1A\u53D7\u5F71\u54CD\u3002`)) return;
    const current = Array.isArray(state.settings.customTemplates) ? state.settings.customTemplates : [];
    const next = current.filter((t) => t.id !== template.id);
    state.settings = await saveSettings({ customTemplates: next });
    if (state.editingId === template.id) closeTemplateEditor();
    renderTemplates();
    renderClipSettings();
    toast("\u6A21\u677F\u5DF2\u5220\u9664");
  }
  function exportTemplates() {
    const current = Array.isArray(state.settings.customTemplates) ? state.settings.customTemplates : [];
    if (!current.length) {
      toast("\u8FD8\u6CA1\u6709\u81EA\u5B9A\u4E49\u6A21\u677F\u53EF\u4EE5\u5BFC\u51FA", "error");
      return;
    }
    const blob = new Blob([JSON.stringify({ app: "vns-browser-extension", version: 1, templates: current }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vns-clipper-templates.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
    toast("\u6A21\u677F\u5DF2\u5BFC\u51FA");
  }
  async function importTemplates(file) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const incoming = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.templates) ? parsed.templates : null;
      if (!incoming) throw new Error("\u6587\u4EF6\u91CC\u6CA1\u6709 templates \u6570\u7EC4");
      const current = Array.isArray(state.settings.customTemplates) ? state.settings.customTemplates : [];
      const existingIds = new Set(current.map((t) => t.id));
      const added = [];
      for (const raw of incoming) {
        if (!raw || typeof raw !== "object" || !raw.name) continue;
        const t = newTemplate({
          ...raw,
          id: raw.id && !existingIds.has(raw.id) ? String(raw.id) : void 0,
          name: String(raw.name).slice(0, 80),
          builtin: false
        });
        existingIds.add(t.id);
        added.push(t);
      }
      if (!added.length) throw new Error("\u6CA1\u6709\u53EF\u5BFC\u5165\u7684\u6A21\u677F");
      state.settings = await saveSettings({ customTemplates: [...current, ...added] });
      renderTemplates();
      renderClipSettings();
      toast(`\u5DF2\u5BFC\u5165 ${added.length} \u4E2A\u6A21\u677F`);
    } catch (e) {
      toast(`\u5BFC\u5165\u5931\u8D25\uFF1A${String(e && e.message || e)}`, "error");
    } finally {
      $("importFile").value = "";
    }
  }
  function fillTemplateSelect(select, selected) {
    select.textContent = "";
    const auto = document.createElement("option");
    auto.value = "";
    auto.textContent = "\u81EA\u52A8\u5339\u914D\uFF08\u63A8\u8350\uFF09";
    select.appendChild(auto);
    const templates = allTemplates(state.settings.customTemplates);
    const custom = templates.filter((t) => !t.builtin);
    const builtin = templates.filter((t) => t.builtin);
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
    select.value = selected || "";
  }
  function renderClipSettings() {
    fillTemplateSelect($("defaultTemplateSelect"), state.settings.defaultTemplateId || "");
    $("defaultFolderInput").value = state.settings.defaultFolder || "Clippings";
    $("saveModeSelect").value = state.settings.saveMode || "create";
    $("openAfterSaveCheck").checked = state.settings.openAfterSave !== false;
    $("includeHighlightsCheck").checked = state.settings.includeHighlights !== false;
    $("preferLoginCookiesCheck").checked = state.settings.preferLoginCookies !== false;
    $("downloadImagesCheck").checked = !!state.settings.downloadImages;
  }
  async function saveClipSettings() {
    state.settings = await saveSettings({
      defaultTemplateId: $("defaultTemplateSelect").value,
      defaultFolder: $("defaultFolderInput").value.trim() || "Clippings",
      saveMode: $("saveModeSelect").value,
      openAfterSave: !!$("openAfterSaveCheck").checked,
      includeHighlights: !!$("includeHighlightsCheck").checked,
      preferLoginCookies: !!$("preferLoginCookiesCheck").checked,
      downloadImages: !!$("downloadImagesCheck").checked
    });
    renderClipSettings();
    toast("\u504F\u597D\u5DF2\u4FDD\u5B58");
  }
  async function renderOrigins() {
    const wrap = $("grantedOrigins");
    wrap.textContent = "";
    let origins = [];
    try {
      const perms = await api.permissions.getAll();
      origins = (perms && perms.origins ? perms.origins : []).filter((o) => /^https?:\/\//i.test(o));
    } catch {
      origins = [];
    }
    if (!origins.length) {
      const empty = document.createElement("div");
      empty.className = "origin-empty";
      empty.textContent = "\u5C1A\u672A\u6388\u4E88\u4EFB\u4F55\u7AD9\u70B9\u6743\u9650\u3002\u6293\u53D6 Cookie \u6216\u526A\u85CF\u65F6\u624D\u4F1A\u6309\u7AD9\u70B9\u8BE2\u95EE\u3002";
      wrap.appendChild(empty);
      return;
    }
    for (const origin of origins) {
      const chip = document.createElement("span");
      chip.className = `origin-chip${/127\.0\.0\.1|localhost/i.test(origin) ? " local" : ""}`;
      chip.textContent = origin;
      wrap.appendChild(chip);
    }
  }
  async function revokeSitePermissions() {
    try {
      const perms = await api.permissions.getAll();
      const origins = (perms && perms.origins ? perms.origins : []).filter((o) => /^https?:\/\//i.test(o) && !/127\.0\.0\.1|localhost/i.test(o));
      if (!origins.length) {
        toast("\u6CA1\u6709\u9700\u8981\u64A4\u9500\u7684\u7AD9\u70B9\u6743\u9650");
        return;
      }
      if (!window.confirm(`\u64A4\u9500 ${origins.length} \u9879\u7AD9\u70B9\u6743\u9650\uFF1F\u4E0B\u6B21\u6293\u53D6\u6216\u526A\u85CF\u4F1A\u91CD\u65B0\u8BE2\u95EE\u3002`)) return;
      await api.permissions.remove({ origins });
      await renderOrigins();
      toast("\u5DF2\u64A4\u9500\u7AD9\u70B9\u6743\u9650");
    } catch (e) {
      toast("\u64A4\u9500\u5931\u8D25", "error");
    }
  }
  async function clearLocalData() {
    if (!window.confirm("\u6E05\u9664\u6269\u5C55\u672C\u5730\u6570\u636E\uFF1F\u8FD9\u4F1A\u5220\u9664\u81EA\u5B9A\u4E49\u6A21\u677F\u3001\u914D\u5BF9\u4EE4\u724C\u3001\u504F\u597D\u548C\u4E34\u65F6\u8349\u7A3F\uFF1BCookie \u4ECE\u672A\u4FDD\u5B58\u5728\u6269\u5C55\u91CC\u3002\u6B64\u64CD\u4F5C\u4E0D\u53EF\u64A4\u9500\u3002")) return;
    await api.storage.local.clear();
    state.settings = await getSettings();
    closeTemplateEditor();
    renderTemplates();
    renderClipSettings();
    await renderConnection();
    toast("\u5DF2\u6E05\u9664\u6269\u5C55\u672C\u5730\u6570\u636E");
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
    for (const btn of document.querySelectorAll(".nav-item")) {
      btn.addEventListener("click", () => switchSection(btn.dataset.section));
    }
    $("reconnectBtn").addEventListener("click", renderConnection);
    $("disconnectBtn").addEventListener("click", disconnect);
    $("pairBtn").addEventListener("click", pair);
    $("pairingCode").addEventListener("keydown", (e) => {
      if (e.key === "Enter") pair();
    });
    $("newTemplateBtn").addEventListener("click", () => {
      openTemplateEditor(newTemplate({
        name: "\u65B0\u6A21\u677F",
        description: "",
        match: ["*"],
        folder: state.settings.defaultFolder || "Clippings",
        noteName: "{{title}}",
        properties: [
          { name: "title", value: "{{title}}" },
          { name: "source", value: "{{url}}" },
          { name: "created", value: "{{date}}" }
        ],
        body: "{{content}}",
        includeHighlights: true
      }), true);
    });
    $("tplSaveBtn").addEventListener("click", saveTemplate);
    $("tplCancelBtn").addEventListener("click", closeTemplateEditor);
    $("importTemplatesBtn").addEventListener("click", () => $("importFile").click());
    $("importFile").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) importTemplates(file);
    });
    $("exportTemplatesBtn").addEventListener("click", exportTemplates);
    $("saveClipSettingsBtn").addEventListener("click", saveClipSettings);
    $("revokeSitesBtn").addEventListener("click", revokeSitePermissions);
    $("clearDataBtn").addEventListener("click", clearLocalData);
    $("closeBtn").addEventListener("click", closeSelf);
  }
  async function init() {
    state.settings = await getSettings();
    const version = api.runtime.getManifest().version;
    $("versionBadge").textContent = `v${version}`;
    $("aboutVersion").textContent = version;
    const params = new URLSearchParams(location.search);
    if (params.get("welcome") === "1") show($("welcomeBanner"), true);
    const hash = location.hash.replace(/^#/, "");
    switchSection(params.get("section") || hash || "connection");
    bindEvents();
    renderTemplates();
    renderClipSettings();
    await renderConnection();
    renderOrigins();
  }
  init().catch((e) => {
    console.error("[vns] options init failed", e);
    toast("\u8BBE\u7F6E\u9875\u521D\u59CB\u5316\u5931\u8D25", "error");
  });
})();
