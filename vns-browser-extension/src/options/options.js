import { api } from "../lib/browser.js";
import { applyI18n } from "../lib/i18n.js";
import { getSettings, saveSettings, getClipHistory, clearClipHistory, filterClipHistory, exportSettingsSnapshot, importSettingsSnapshot, pullSyncSnapshot } from "../lib/settings.js";
import {
  allTemplates,
  newTemplate,
  cloneTemplate,
  parsePropertiesText,
  propertiesToText,
} from "../lib/templates.js";
import {
  getBridgeStatus,
  pairBridge,
  disconnectBridge,
  getNoteConfig,
  subscribeBridgeEvents,
} from "../lib/bridge.js";

const $ = (id) => document.getElementById(id);

const state = {
  settings: null,
  bridge: null,
  editingId: null,
  editingTemplate: null,
  section: "connection",
  events: null,
  eventsPort: 0,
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
  const allowed = ["connection", "templates", "clip", "history", "privacy", "about"];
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
    /* ignore */
  }
  if (state.section === "privacy") renderOrigins();
  if (state.section === "history") renderHistory();
}

async function renderConnection() {
  const card = $("connStatus");
  const title = $("connTitle");
  const sub = $("connSub");
  title.textContent = "检测中…";
  sub.textContent = "正在查找本机插件";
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
    title.textContent = "已连接 Video Note Studio";
    sub.textContent = `本机插件运行在 127.0.0.1:${status.port}，可以剪藏和发送 Cookie。`;
    show($("connDetails"), true);
    show($("disconnectBtn"), true);
    const info = status.status || {};
    const cli = info.client;
    const fallback = state.settings && state.settings.bridgeClient;
    const shown = cli && cli.name ? cli : fallback;
    $("detailClient").textContent = shown && shown.name
      ? `${shown.name}${shown.version ? " v" + shown.version : ""}${shown.pairedAt ? " · " + new Date(Number(shown.pairedAt)).toLocaleString() : ""}`
      : "—";
    $("detailVersion").textContent = info.version || "—";
    $("detailPort").textContent = String(status.port || "—");
    $("detailVault").textContent = info.vault || "—";
    const ck = info.cookies || {};
    $("detailCookies").textContent = `${ck.sites || 0} 个站点 / ${ck.total || 0} 个 Cookie`;
    // 插件里配置的大模型状态：扩展的「AI 生成笔记」就是调用它
    let cfg;
    try {
      cfg = await getNoteConfig();
    } catch {
      cfg = null;
    }
    state.noteConfig = cfg;
    $("detailLlm").textContent = cfg ? (cfg.enabled ? (cfg.model || "已配置") : "未配置") : "—";
    show($("llmHint"), !!(cfg && cfg.enabled === false));
    if (cfg && cfg.enabled === false) {
      $("llmHint").textContent = "扩展的「AI 生成笔记」复用插件里配置的大模型：请到 Obsidian → 设置 → Video Note Studio →「模型 API」里填好 Base URL / API Key / 模型。";
    }
    // 与插件同步：默认目录 / 自定义 Frontmatter（插件 extraFrontmatter）写进扩展设置，剪藏时沿用。
    if (cfg) {
      const synced = {
        folder: String(cfg.folder || "Clippings"),
        extraFrontmatter: String(cfg.extraFrontmatter || ""),
        autoTags: cfg.autoTags !== false,
        autoBlock: cfg.autoBlock || null,
        syncedAt: Date.now(),
      };
      const prev = state.settings.pluginSync || {};
      if (prev.folder !== synced.folder || prev.extraFrontmatter !== synced.extraFrontmatter || prev.autoTags !== synced.autoTags) {
        state.settings = await saveSettings({ pluginSync: synced });
        try { renderClipSettings(); } catch { /* ignore */ }
        $("pluginSyncInfo").textContent = `已同步插件设置：默认目录「${synced.folder}」${synced.extraFrontmatter ? "，自定义 Frontmatter " + synced.extraFrontmatter.split(/\r?\n/).filter(Boolean).length + " 行" : ""}`;
      }
    }
  } else {
    show($("llmHint"), false);
    $("detailLlm").textContent = "—";
    card.className = "card conn-status warn";
    title.textContent = "尚未连接";
    if (status.bridge) {
      sub.textContent = status.paired
        ? `发现插件（端口 ${status.port}），但配对令牌已失效。请重新输入配对码。`
        : `发现本机插件（端口 ${status.port}），还需要输入配对码。`;
    } else if (status.error === "LOCALHOST_PERMISSION_DENIED") {
      sub.textContent = "需要允许扩展访问本机 127.0.0.1，才能连接插件。";
    } else {
      sub.textContent = "没有发现本机插件。请确认 Obsidian 正在运行，并在插件设置里开启「浏览器扩展桥接」。";
    }
  }
  renderOrigins();
}

async function pair() {
  const input = $("pairingCode");
  const code = input.value.trim();
  if (!code) {
    $("pairErrorText").textContent = "请输入插件设置里的配对码";
    show($("pairError"), true);
    input.focus();
    return;
  }
  const btn = $("pairBtn");
  btn.disabled = true;
  btn.textContent = "连接中…";
  show($("pairError"), false);
  try {
    // pairBridge requests localhost permission first, inside this click gesture.
    await pairBridge(code);
    state.settings = await getSettings();
    input.value = "";
    await renderConnection();
    syncEvents(state.bridge);
    toast("已连接 Video Note Studio");
  } catch (e) {
    $("pairErrorText").textContent = String((e && e.message) || e || "连接失败");
    show($("pairError"), true);
    toast("连接失败", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "连接";
  }
}

async function disconnect() {
  await disconnectBridge();
  state.settings = await getSettings();
  if (state.events) { try { state.events.close(); } catch { /* ignore */ } state.events = null; state.eventsPort = 0; }
  await renderConnection();
  toast("已断开连接");
}

// SSE live push on the options page: live status (session / settings sync) is
// refreshed over the stream instead of a polling timer; closed on unload.
function syncEvents(status) {
  if (state.events) {
    if (!status || !status.connected || state.eventsPort !== status.port) {
      try { state.events.close(); } catch { /* ignore */ }
      state.events = null;
      state.eventsPort = 0;
    }
    if (state.events) return;
  }
  if (!status || !status.connected || !state.settings || !state.settings.bridgeToken) return;
  const port = status.port;
  const stream = subscribeBridgeEvents(port, state.settings.bridgeToken, (type) => {
    if (type === "revoked") {
      state.settings = { ...(state.settings || {}), bridgeToken: "" };
      if (state.events) { try { state.events.close(); } catch { /* ignore */ } }
      state.events = null;
      state.eventsPort = 0;
    }
    if (type === "settings-changed" || type === "paired" || type === "revoked") {
      // renderConnection() → syncEvents(): keep the open stream, never open a second one.
      renderConnection().then(() => syncEvents(state.bridge)).catch(() => {});
    }
    else if (type === "clip-saved") toast("剪藏已保存");
  });
  if (!stream) return;
  state.events = stream;
  state.eventsPort = port;
}

function templateBadges(t) {
  const wrap = document.createElement("div");
  wrap.className = "template-meta";
  const add = (text) => {
    const code = document.createElement("code");
    code.textContent = text;
    wrap.appendChild(code);
  };
  add(`目录: ${t.folder || "Clippings"}`);
  add(`文件: ${t.noteName || "{{title}}"}`);
  if (Array.isArray(t.match) && t.match.length) add(`匹配: ${t.match.join(" , ")}`);
  add(`${(t.properties || []).length} 个属性`);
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
    badge.textContent = t.builtin ? "内置" : "自定义";
    name.append(title, badge);
    const desc = document.createElement("div");
    desc.className = "template-desc";
    desc.textContent = t.description || "（没有说明）";
    main.append(name, desc, templateBadges(t));

    const actions = document.createElement("div");
    actions.className = "template-actions";
    const dup = document.createElement("button");
    dup.className = "btn small";
    dup.type = "button";
    dup.textContent = "复制为自定义";
    dup.addEventListener("click", () => openTemplateEditor(cloneTemplate(t), true));
    actions.appendChild(dup);
    if (!t.builtin) {
      const edit = document.createElement("button");
      edit.className = "btn small";
      edit.type = "button";
      edit.textContent = "编辑";
      edit.addEventListener("click", () => openTemplateEditor(t, false));
      const del = document.createElement("button");
      del.className = "btn danger small";
      del.type = "button";
      del.textContent = "删除";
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
  $("templateEditorTitle").textContent = isNew ? "新建 / 复制模板" : "编辑模板";
  $("tplName").value = template.name || "";
  $("tplDesc").value = template.description || "";
  $("tplFolder").value = template.folder || "Clippings";
  $("tplNoteName").value = template.noteName || "{{title}}";
  $("tplMatch").value = Array.isArray(template.match) ? template.match.join("\n") : "";
  $("tplDomains").value = Array.isArray(template.domains) ? template.domains.join("\n") : "";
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
    setTemplateError("请填写模板名称");
    $("tplName").focus();
    return;
  }
  const match = $("tplMatch").value.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const domains = $("tplDomains").value.split(/\n+/).map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 30);
  const data = {
    domains,
    name,
    description: $("tplDesc").value.trim(),
    folder: $("tplFolder").value.trim() || "Clippings",
    noteName: $("tplNoteName").value.trim() || "{{title}}",
    match,
    properties: parsePropertiesText($("tplProperties").value),
    body: $("tplBody").value || "{{content}}",
    includeHighlights: !!$("tplHighlights").checked,
  };
  const current = Array.isArray(state.settings.customTemplates) ? state.settings.customTemplates : [];
  let next;
  const wasEditing = !!state.editingId;
  if (state.editingId) {
    const existing = current.find((t) => t.id === state.editingId);
    if (!existing) {
      setTemplateError("这个模板已经不存在了，请关闭编辑器后重试");
      return;
    }
    next = current.map((t) => (t.id === state.editingId ? { ...t, ...data, updatedAt: new Date().toISOString() } : t));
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
  toast(wasEditing ? "模板已更新" : "模板已保存");
}

async function deleteTemplate(template) {
  if (!window.confirm(`删除自定义模板「${template.name}」？已剪藏好的笔记不会受影响。`)) return;
  const current = Array.isArray(state.settings.customTemplates) ? state.settings.customTemplates : [];
  const next = current.filter((t) => t.id !== template.id);
  state.settings = await saveSettings({ customTemplates: next });
  if (state.editingId === template.id) closeTemplateEditor();
  renderTemplates();
  renderClipSettings();
  toast("模板已删除");
}

function exportTemplates() {
  const current = Array.isArray(state.settings.customTemplates) ? state.settings.customTemplates : [];
  if (!current.length) {
    toast("还没有自定义模板可以导出", "error");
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
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("模板已导出");
}

async function importTemplates(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incoming = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.templates) ? parsed.templates : null;
    if (!incoming) throw new Error("文件里没有 templates 数组");
    const current = Array.isArray(state.settings.customTemplates) ? state.settings.customTemplates : [];
    const existingIds = new Set(current.map((t) => t.id));
    const added = [];
    for (const raw of incoming) {
      if (!raw || typeof raw !== "object" || !raw.name) continue;
      const t = newTemplate({
        ...raw,
        id: raw.id && !existingIds.has(raw.id) ? String(raw.id) : undefined,
        name: String(raw.name).slice(0, 80),
        builtin: false,
      });
      existingIds.add(t.id);
      added.push(t);
    }
    if (!added.length) throw new Error("没有可导入的模板");
    state.settings = await saveSettings({ customTemplates: [...current, ...added] });
    renderTemplates();
    renderClipSettings();
    toast(`已导入 ${added.length} 个模板`);
  } catch (e) {
    toast(`导入失败：${String((e && e.message) || e)}`, "error");
  } finally {
    $("importFile").value = "";
  }
}

function fillTemplateSelect(select, selected) {
  select.textContent = "";
  const auto = document.createElement("option");
  auto.value = "";
  auto.textContent = "自动匹配（推荐）";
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
  addGroup("自定义模板", custom);
  addGroup("内置模板", builtin);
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
  if ($("highlightModeSelect")) $("highlightModeSelect").value = state.settings.highlightMode || "append";
  if ($("readerFontSizeSelect")) $("readerFontSizeSelect").value = state.settings.readerFontSize || "md";
}

async function saveClipSettings() {
  state.settings = await saveSettings({
    defaultTemplateId: $("defaultTemplateSelect").value,
    defaultFolder: $("defaultFolderInput").value.trim() || "Clippings",
    saveMode: $("saveModeSelect").value,
    openAfterSave: !!$("openAfterSaveCheck").checked,
    includeHighlights: !!$("includeHighlightsCheck").checked,
    preferLoginCookies: !!$("preferLoginCookiesCheck").checked,
    downloadImages: !!$("downloadImagesCheck").checked,
    ...($("highlightModeSelect") ? { highlightMode: $("highlightModeSelect").value } : {}),
    ...($("readerFontSizeSelect") ? { readerFontSize: $("readerFontSizeSelect").value } : {}),
  });
  renderClipSettings();
  toast("偏好已保存");
}

async function renderOrigins() {
  const wrap = $("grantedOrigins");
  wrap.textContent = "";
  let origins;
  try {
    const perms = await api.permissions.getAll();
    origins = (perms && perms.origins ? perms.origins : []).filter((o) => /^https?:\/\//i.test(o));
  } catch {
    origins = [];
  }
  if (!origins.length) {
    const empty = document.createElement("div");
    empty.className = "origin-empty";
    empty.textContent = "尚未授予任何站点权限。抓取 Cookie 或剪藏时才会按站点询问。";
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
      toast("没有需要撤销的站点权限");
      return;
    }
    if (!window.confirm(`撤销 ${origins.length} 项站点权限？下次抓取或剪藏会重新询问。`)) return;
    await api.permissions.remove({ origins });
    await renderOrigins();
    toast("已撤销站点权限");
  } catch {
    toast("撤销失败", "error");
  }
}

let historyCache = [];

function renderHistoryList(items) {
  const list = $("historyList");
  if (!list) return;
  list.textContent = "";
  if (!items.length) {
    const li = document.createElement("li");
    li.className = "card-sub";
    li.textContent = historyCache.length ? "没有匹配的剪藏。" : "还没有剪藏历史；保存一篇剪藏后会出现在这里。";
    list.appendChild(li);
    return;
  }
  for (const item of items) {
    const li = document.createElement("li");
    li.className = "history-item";
    const title = document.createElement("div");
    title.className = "history-title";
    title.textContent = item.title || "未命名";
    const meta = document.createElement("div");
    meta.className = "history-meta small muted";
    const when = item.at ? new Date(item.at).toLocaleString() : "";
    meta.textContent = [item.path, when].filter(Boolean).join(" · ");
    const excerpt = document.createElement("div");
    excerpt.className = "history-excerpt small";
    excerpt.textContent = item.excerpt || "";
    const row = document.createElement("div");
    row.className = "row wrap";
    row.style.gap = "6px";
    if (item.url) {
      const open = document.createElement("button");
      open.className = "btn ghost small";
      open.type = "button";
      open.textContent = "打开来源";
      open.addEventListener("click", () => api.tabs.create({ url: item.url }));
      row.appendChild(open);
    }
    const copy = document.createElement("button");
    copy.className = "btn ghost small";
    copy.type = "button";
    copy.textContent = "复制路径";
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(item.path || item.title || ""); toast("已复制笔记路径"); } catch { toast("复制失败", "error"); }
    });
    row.appendChild(copy);
    const titleRow = document.createElement("div");
    titleRow.className = "row";
    titleRow.style.gap = "8px";
    titleRow.appendChild(title);
    li.appendChild(titleRow);
    li.appendChild(meta);
    li.appendChild(excerpt);
    li.appendChild(row);
    list.appendChild(li);
  }
}

async function renderHistory() {
  try { historyCache = await getClipHistory(); } catch { historyCache = []; }
  const query = $("historySearchInput") ? $("historySearchInput").value : "";
  const items = filterClipHistory(historyCache, query);
  if ($("historyCount")) $("historyCount").textContent = historyCache.length ? `共 ${historyCache.length} 条，匹配 ${items.length} 条` : "暂无剪藏历史";
  renderHistoryList(items);
}

async function exportAllSettings() {
  const includeHistory = !!($("exportHistoryCheck") && $("exportHistoryCheck").checked);
  const snap = await exportSettingsSnapshot(includeHistory);
  const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "vns-extension-settings.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("设置已导出");
}

async function importAllSettings(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const res = await importSettingsSnapshot(parsed);
    state.settings = await getSettings();
    renderTemplates();
    renderClipSettings();
    renderHistory();
    toast(`已导入设置（${res.fields} 个字段${res.history ? "，历史 " + res.history + " 条" : ""}）`);
  } catch (e) {
    toast(String((e && e.message) || e || "导入失败"), "error");
  }
}

async function clearLocalData() {
  if (!window.confirm("清除扩展本地数据？这会删除自定义模板、配对令牌、偏好和临时草稿；Cookie 从未保存在扩展里。此操作不可撤销。")) return;
  await api.storage.local.clear();
  state.settings = await getSettings();
  closeTemplateEditor();
  renderTemplates();
  renderClipSettings();
  await renderConnection();
  historyCache = [];
  if (state.section === "history") renderHistory();
  toast("已清除扩展本地数据");
}

async function closeSelf() {
  try {
    const tab = await api.tabs.getCurrent();
    if (tab && tab.id != null) {
      await api.tabs.remove(tab.id);
      return;
    }
  } catch {
    /* ignore */
  }
  window.close();
}

function bindEvents() {
  for (const btn of document.querySelectorAll(".nav-item")) {
    btn.addEventListener("click", () => switchSection(btn.dataset.section));
  }
  // B4: searching a 100-entry history on every keystroke re-renders the whole
  // list; debounce 120ms so fast typing only renders once it pauses.
  let historySearchTimer = 0;
  $("historySearchInput").addEventListener("input", () => {
    clearTimeout(historySearchTimer);
    historySearchTimer = setTimeout(() => {
      historySearchTimer = 0;
      renderHistoryList(filterClipHistory(historyCache, $("historySearchInput").value));
    }, 120);
  });
  $("historyRefreshBtn").addEventListener("click", renderHistory);
  $("historyClearBtn").addEventListener("click", async () => {
    if (!window.confirm("清空剪藏历史？只删除扩展里的标题/路径/网址/摘要记录，不会删除 Obsidian 里的笔记。")) return;
    await clearClipHistory(); historyCache = []; renderHistory(); toast("剪藏历史已清空");
  });
  $("exportAllBtn").addEventListener("click", exportAllSettings);
  if ($("syncNowBtn")) $("syncNowBtn").addEventListener("click", async () => {
    state.settings = await saveSettings({});
    toast("已把模板与偏好同步到浏览器账号");
  });
  $("importAllFile").addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; if (f) importAllSettings(f); e.target.value = ""; });
  $("reconnectBtn").addEventListener("click", renderConnection);
  $("disconnectBtn").addEventListener("click", disconnect);
  $("pairBtn").addEventListener("click", pair);
  $("pairingCode").addEventListener("keydown", (e) => {
    if (e.key === "Enter") pair();
  });
  $("newTemplateBtn").addEventListener("click", () => {
    openTemplateEditor(newTemplate({
      name: "新模板",
      description: "",
      match: ["*"],
      folder: state.settings.defaultFolder || "Clippings",
      noteName: "{{title}}",
      properties: [
        { name: "title", value: "{{title}}" },
        { name: "source", value: "{{url}}" },
        { name: "created", value: "{{date}}" },
      ],
      body: "{{content}}",
      includeHighlights: true,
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
  // A12: pull a synced snapshot on a fresh device (no-op when local templates exist).
  await pullSyncSnapshot();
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
  applyI18n();
  syncEvents(state.bridge);
  window.addEventListener("beforeunload", () => {
    if (state.events) { try { state.events.close(); } catch { /* ignore */ } }
  });
}

init().catch((e) => {
  console.error("[vns] options init failed", e);
  toast("设置页初始化失败", "error");
});
