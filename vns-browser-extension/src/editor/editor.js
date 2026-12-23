import { api, openOptionsPage, isRestrictedUrl } from "../lib/browser.js";
import { getSettings, getDraft, deleteDraft, addRecentClip } from "../lib/settings.js";
import {
  allTemplates,
  pickTemplate,
  findTemplate,
  buildContext,
  renderString,
  renderBody,
  buildNote,
  normalizeTags,
} from "../lib/templates.js";
import { siteForUrl } from "../lib/sites.js";
import { renderMarkdownPreview } from "../lib/preview.js";
import { getBridgeStatus, sendClip } from "../lib/bridge.js";

const $ = (id) => document.getElementById(id);

const state = {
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

function setSaveStatus(text, type = "") {
  const el = $("saveStatus");
  el.textContent = text;
  el.className = `save-status small${type ? ` ${type}` : " muted"}`;
}

function showLoadError(message) {
  $("loadErrorText").textContent = message;
  show($("loadError"), true);
  show($("editorMain"), false);
}

function setSaveBusy(busy) {
  const btn = $("saveBtn");
  btn.disabled = busy;
  btn.textContent = busy ? "正在保存…" : "保存到 Video Note Studio";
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
    state.folder = renderString(template.folder || state.settings.defaultFolder || "Clippings", ctx);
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
  $("siteBadge").textContent = site ? site.short : "—";
  $("siteBadge").style.background = site ? site.accent : "var(--surface-3)";
  $("siteBadge").style.color = site && site.id === "tiktok" ? "#0b1b1c" : "#fff";
  $("pageTitle").textContent = page.title || "未命名页面";
  $("pageUrl").textContent = page.url || page.pageUrl || "";
  $("wordCount").textContent = `${page.wordCount || 0} 字`;
  $("readTime").textContent = `约 ${page.readingMinutes || 1} 分钟`;
  if (page.selectionMarkdown) {
    show($("selectionBox"), true);
    $("selectionText").textContent = page.selection || page.selectionMarkdown;
    $("selectionLength").textContent = `${page.selection.length || page.selectionMarkdown.length} 字`;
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
  addGroup("自定义模板", custom);
  addGroup("内置模板", builtin);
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
    input.setAttribute("aria-label", `属性 ${def.name}`);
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
  // Parse the escaped preview into DOM nodes instead of assigning innerHTML.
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
  text.textContent = "检测中";
  pill.className = "status-pill";
  let status;
  try {
    status = await getBridgeStatus(state.settings);
  } catch (e) {
    status = { connected: false, paired: false, bridge: null };
  }
  state.bridge = status;
  if (status.connected) {
    text.textContent = "已连接";
    pill.className = "status-pill ok";
    pill.title = `已连接 Video Note Studio（端口 ${status.port}）`;
  } else {
    text.textContent = status.bridge ? "未配对" : "插件未运行";
    pill.className = "status-pill warn";
    pill.title = "在设置里输入配对码即可连接";
  }
}

async function saveNote() {
  if (state.saving) return;
  const note = composeNote();
  if (!String(note.body || "").trim()) {
    setSaveStatus("正文是空的，先写点内容再保存。", "error");
    return;
  }
  setSaveBusy(true);
  setSaveStatus("正在保存到 Video Note Studio…", "");
  try {
    const res = await sendClip({
      ...note,
      mode: state.settings.saveMode || "create",
      open: state.settings.openAfterSave !== false,
    });
    const path = (res && res.path) || `${note.folder}/${note.filename}`;
    setSaveStatus(`已保存：${path}${res && res.updated ? "（已更新）" : ""}`, "ok");
    await addRecentClip(state.settings, { title: note.title, path, url: note.sourceUrl });
    state.settings = await getSettings();
    if (state.draft && state.draft.id) {
      deleteDraft(state.draft.id).catch(() => {});
      state.draftSaved = true;
    }
    toast("已保存到 Obsidian");
  } catch (e) {
    const msg = String((e && e.message) || e || "保存失败");
    setSaveStatus(msg, "error");
    toast("保存失败", "error");
  } finally {
    setSaveBusy(false);
  }
}

async function copyMarkdown() {
  const note = composeNote();
  try {
    await navigator.clipboard.writeText(note.markdown);
    toast("Markdown 已复制");
    setSaveStatus("已复制 Markdown，可以粘贴到任意笔记里。", "ok");
  } catch {
    toast("复制失败", "error");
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
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("已下载 .md 文件");
  setSaveStatus(`已下载：${note.filename}`, "ok");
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

  // Long Markdown does not fit in a URI on Windows. Use the official Web
  // Clipper pattern: copy the note to the clipboard and pass &clipboard, with
  // a short content fallback in case Obsidian cannot read the clipboard.
  let usedClipboard = false;
  if (note.markdown.length > 6000) {
    try {
      await navigator.clipboard.writeText(note.markdown);
      usedClipboard = true;
    } catch {
      usedClipboard = false;
    }
  }
  if (usedClipboard) {
    qs.push("clipboard");
    add("content", "剪藏内容已复制到剪贴板。如果 Obsidian 无法读取剪贴板，请回到扩展点「复制 Markdown」。");
  } else {
    add("content", note.markdown);
  }
  const uri = `obsidian://new?${qs.join("&")}`;
  if (uri.length > 12000) {
    const ok = window.confirm("这篇剪藏比较长，Obsidian URI 可能因为地址过长而失败。\n\n建议改用「保存到 Video Note Studio」或「下载 .md」。仍然尝试用 URI 打开吗？");
    if (!ok) return;
  }
  const a = document.createElement("a");
  a.href = uri;
  a.textContent = "Open in Obsidian";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setSaveStatus(usedClipboard
    ? "已把 Markdown 复制到剪贴板并请求 Obsidian 打开；若没有反应，请改用「保存到 Video Note Studio」。"
    : "已请求 Obsidian 打开。若没有反应，请改用「保存到 Video Note Studio」。", "");
}

async function closeSelf() {
  try {
    const tab = await api.tabs.getCurrent();
    if (tab && tab.id != null) {
      await api.tabs.remove(tab.id);
      return;
    }
  } catch {
    /* fall through */
  }
  window.close();
}

function bindEvents() {
  $("optionsBtn").addEventListener("click", () => openOptionsPage());
  $("statusBtn").addEventListener("click", () => openOptionsPage());
  $("closeErrorBtn").addEventListener("click", closeSelf);
  $("cancelBtn").addEventListener("click", closeSelf);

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
    toast("已按模板重新生成正文");
  });
  $("sourceToggle").addEventListener("change", updatePreview);

  $("saveBtn").addEventListener("click", saveNote);
  $("copyBtn").addEventListener("click", copyMarkdown);
  $("downloadBtn").addEventListener("click", downloadMarkdown);
  $("obsidianBtn").addEventListener("click", openInObsidian);

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes["vns.settings"]) return;
    getSettings().then((s) => {
      state.settings = s;
      renderBridge();
    }).catch(() => {});
  });
}

async function init() {
  const params = new URLSearchParams(location.search);
  const id = params.get("draft");
  if (!id) {
    showLoadError("缺少剪藏草稿。请从网页工具栏重新打开剪藏面板。");
    return;
  }
  const draft = await getDraft(id);
  if (!draft || !draft.page) {
    showLoadError("草稿已过期或不存在。请回到网页，重新点击「剪藏为笔记」。");
    return;
  }
  state.draft = draft;
  state.page = draft.page;
  state.settings = await getSettings();
  state.templates = allTemplates(state.settings.customTemplates);
  state.template = pickTemplate(state.templates, state.page.url, state.settings.defaultTemplateId);
  state.context = buildContext(state.page);
  state.selectionOnly = !!draft.selectionOnly && !!state.page.selectionMarkdown;
  state.includeHighlights = state.settings.includeHighlights !== false;
  state.tags = "";
  state.folderDirty = false;
  state.noteNameDirty = false;
  state.bodyDirty = false;
  applyTemplateDefaults(true);

  renderPageHeader();
  renderTemplateOptions();
  renderProperties();
  renderOptions();
  $("bodyInput").value = state.bodyText;
  updatePreview();
  bindEvents();
  renderBridge();
  show($("editorMain"), true);
  setSaveStatus(state.settings.openAfterSave !== false
    ? "保存后会写入 Obsidian 并自动打开笔记。"
    : "保存后会写入 Obsidian。", "");
}

init().catch((e) => {
  console.error("[vns] editor init failed", e);
  showLoadError(String((e && e.message) || e || "编辑器初始化失败"));
});
