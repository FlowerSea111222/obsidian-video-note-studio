import { api, openOptionsPage, isRestrictedUrl } from "../lib/browser.js";
import { getSettings, getDraft, deleteDraft, addRecentClip, saveDraft } from "../lib/settings.js";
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
import { getBridgeStatus, sendClip, generateNote, generateNoteFromUrl, getNoteConfig, enrichClippings } from "../lib/bridge.js";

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
  aiBusy: false,
  noteConfig: null,
};

/** 把模型输出的「## 小节」拆开（与插件 splitSections 同样的规则）。 */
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

/** 草稿自动保存：把当前编辑状态（属性 / 标签 / 目录 / 文件名 / 正文）写回 storage 里的草稿。 */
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
        savedAt: Date.now(),
      },
    }).then((saved) => {
      state.draft = { ...draft, ...saved, id: draft.id };
    }).catch(() => {});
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

/**
 * AI 生成笔记：把页面正文作为材料，交给插件里配置好的大模型，
 * 用与插件完全相同的提示词/小节/标签规则生成笔记，并把「## 标签」小节
 * 写进 tags、正文写进 bodyInput。
 */
async function aiGenerate() {
  if (state.aiBusy) return;
  if (!state.bridge || !state.bridge.connected) {
    toast("请先连接 Video Note Studio 插件（右上角状态 → 输入配对码）", "error");
    setSaveStatus("AI 生成笔记需要先在设置里用配对码连接本机插件。", "error");
    openOptionsPage();
    return;
  }
  const material = String((state.selectionOnly && state.page.selectionMarkdown) || state.page.content || state.page.contentMarkdown || "").trim();
  if (!material) {
    toast("当前页面没有可用的正文内容", "error");
    return;
  }
  const btn = $("aiBtn");
  state.aiBusy = true;
  btn.disabled = true;
  btn.textContent = "AI 生成中…";
  setSaveStatus("正在调用插件里配置的大模型生成笔记…", "");
  try {
    const kind = state.page.kind === "video" ? "video" : "article";
    const pageUrl = state.page.url || state.page.pageUrl || "";
    let res;
    // 视频页优先让插件自己取字幕 / 转录（和插件「生成笔记」同一套提示词与格式），
    // 取不到字幕（或不是视频）再退回用页面正文生成。
    if (kind === "video" && pageUrl) {
      try {
        setSaveStatus("正在让插件读取视频字幕 / 转录并生成笔记…", "");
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
    const markdown = String((res && res.markdown) || "").trim();
    if (!markdown) throw new Error("大模型没有返回内容");
    const sec = splitNoteSections(markdown);
    const tagText = String(sec.map["标签"] || sec.map["tags"] || sec.map["Tags"] || "").trim();
    const tags = normalizeTags(tagText, 6);
    if (tags.length) {
      state.tags = tags.join(", ");
      $("tagsInput").value = state.tags;
    }
    // 正文：和插件一样，跳过「概要」「标签」小节（标签进 frontmatter）。
    const parts = [];
    for (const name of sec.order) {
      if (/^概\s*要$/.test(name)) continue;
      if (/^(标\s*签|tags?)$/i.test(name)) continue;
      const text = String(sec.map[name] || "").trim();
      if (!text) continue;
      parts.push(`## ${name}`, "", text, "");
    }
    const body = parts.length ? parts.join("\n").trim() : markdown;
    // 插件生成的正文整体包在 auto 标记里，扩展这边保持同样的结构。
    const cfg = state.noteConfig;
    const start = cfg && cfg.autoBlock && cfg.autoBlock.start;
    const end = cfg && cfg.autoBlock && cfg.autoBlock.end;
    state.bodyText = start && end ? `${start}\n${body}\n${end}` : body;
    state.bodyDirty = true;
    $("bodyInput").value = state.bodyText;
    updatePreview();
    const model = (res && res.model) || "";
    toast(`AI 笔记已生成${model ? `（${model}）` : ""}`);
    setSaveStatus(`已用插件里的大模型生成笔记${model ? `（${model}）` : ""}。可以继续手动编辑，或直接保存。`, "ok");
  } catch (e) {
    const msg = String((e && e.message) || e || "AI 生成失败");
    setSaveStatus(msg, "error");
    toast(msg, "error");
  } finally {
    state.aiBusy = false;
    btn.disabled = false;
    btn.textContent = "AI 生成笔记";
  }
}

/**
 * 对当前笔记向模型追问：把笔记正文（+ 页面信息）作为材料，用 custom prompt 让
 * 插件里配置的大模型回答，并把回答追加到正文末尾的「## 追问」或作为说明显示。
 * 走同一个 /v1/note 桥接（prompt 覆盖默认模板）。
 */
async function aiAsk() {
  if (state.aiBusy) return;
  if (!state.bridge || !state.bridge.connected) {
    toast("请先连接 Video Note Studio 插件", "error");
    return;
  }
  const question = String(($("aiQuestionInput") && $("aiQuestionInput").value) || "").trim();
  if (!question) { toast("先写要追问的问题", "error"); return; }
  const material = String(state.bodyText || state.page.content || state.page.contentMarkdown || "").trim();
  if (!material) { toast("正文为空，先有内容再追问", "error"); return; }
  const btn = $("aiAskBtn");
  state.aiBusy = true;
  btn.disabled = true;
  btn.textContent = "追问中…";
  setSaveStatus("正在让插件里的大模型回答追问…", "");
  try {
    const prompt = [
      "请只根据给定材料回答下面的问题，结论先行，再给依据，简洁分点，不超过 200 字；材料里没有就直说没有。",
      "",
      "问题：" + question,
    ].join("\n");
    const res = await generateNote({
      kind: state.page.kind === "video" ? "video" : "article",
      material,
      title: state.page.title || "",
      url: state.page.url || state.page.pageUrl || "",
      prompt,
    });
    const answer = String((res && res.markdown) || "").trim();
    if (!answer) throw new Error("大模型没有返回内容");
    // 回答放到「## 追问」小节里（没有就追加），保持正文结构清晰。
    const section = `## 追问\n\n- 问：${question}\n- 答：${answer.replace(/\n+/g, " ")}`;
    if (/^##\s*追问\s*$/m.test(state.bodyText)) {
      state.bodyText = `${state.bodyText}\n\n- 问：${question}\n- 答：${answer.replace(/\n+/g, " ")}`;
    } else {
      state.bodyText = `${state.bodyText.trimEnd()}\n\n${section}`;
    }
    state.bodyDirty = true;
    $("bodyInput").value = state.bodyText;
    updatePreview();
    $("aiQuestionInput").value = "";
    toast("追问已追加到正文");
    setSaveStatus("已把追问回答追加到正文「## 追问」小节。", "ok");
  } catch (e) {
    const msg = String((e && e.message) || e || "追问失败");
    setSaveStatus(msg, "error");
    toast(msg, "error");
  } finally {
    state.aiBusy = false;
    btn.disabled = false;
    btn.textContent = "AI 追问";
  }
}

/** 把当前笔记交给模型翻译成英文（追加到正文末尾「## English」小节）。 */
async function aiTranslate() {
  if (state.aiBusy) return;
  if (!state.bridge || !state.bridge.connected) {
    toast("请先连接 Video Note Studio 插件", "error");
    return;
  }
  const material = String(state.bodyText || "").trim();
  if (!material) { toast("正文为空，先有内容再翻译", "error"); return; }
  const btn = $("aiTranslateBtn");
  state.aiBusy = true;
  btn.disabled = true;
  btn.textContent = "翻译中…";
  setSaveStatus("正在让插件里的大模型翻译笔记…", "");
  try {
    const prompt = "请把下面这段中文笔记翻译成自然、准确的英文 Markdown，保留原来的 ## 小节标题结构与时间戳，不要加解释，只输出译文。\n\n材料：";
    const res = await generateNote({
      kind: state.page.kind === "video" ? "video" : "article",
      material,
      title: state.page.title || "",
      url: state.page.url || state.page.pageUrl || "",
      prompt,
    });
    const translated = String((res && res.markdown) || "").trim();
    if (!translated) throw new Error("大模型没有返回内容");
    state.bodyText = `${state.bodyText.trimEnd()}\n\n## English\n\n${translated}`;
    state.bodyDirty = true;
    $("bodyInput").value = state.bodyText;
    updatePreview();
    toast("英文译文已追加到正文");
    setSaveStatus("已把英文译文追加到正文「## English」小节。", "ok");
  } catch (e) {
    const msg = String((e && e.message) || e || "翻译失败");
    setSaveStatus(msg, "error");
    toast(msg, "error");
  } finally {
    state.aiBusy = false;
    btn.disabled = false;
    btn.textContent = "AI 翻译";
  }
}

/** 让插件补全 Clippings 目录里视频剪藏的「## 时间戳」小节（最多 15 篇）。 */
async function enrichFromEditor() {
  if (!state.bridge || !state.bridge.connected) {
    toast("请先连接 Video Note Studio 插件", "error");
    return;
  }
  const btn = $("enrichBtn");
  btn.disabled = true;
  btn.textContent = "补全中…";
  setSaveStatus("正在让插件补全 Clippings 里的视频剪藏时间戳…", "");
  try {
    const res = await enrichClippings();
    const msg = (res && res.message) || "已补全 Clippings 目录里的视频剪藏时间戳";
    setSaveStatus(msg, "ok");
    toast(msg);
  } catch (e) {
    const msg = String((e && e.message) || e || "补全失败");
    setSaveStatus(msg, "error");
    toast(msg, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "补全剪藏时间戳";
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
    extraFrontmatter: (state.settings && state.settings.pluginSync && state.settings.pluginSync.extraFrontmatter) || "",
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
  $("siteBadge").textContent = site ? site.short : "—";
  $("siteBadge").style.background = site ? site.accent : "var(--surface-3)";
  $("siteBadge").style.color = site && site.id === "tiktok" ? "#0b1b1c" : "#fff";
  $("pageTitle").textContent = page.title || "未命名页面";
  $("pageUrl").textContent = page.url || page.pageUrl || "";
  const kindEl = $("pageKind");
  if (kindEl) kindEl.textContent = page.kind === "video" ? "已识别为视频" : "已识别为文章";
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

/** 根据连接状态和插件里是否配置了大模型，刷新 AI 按钮与提示。 */
function refreshAiUi() {
  const btn = $("aiBtn");
  const hint = $("aiHint");
  if (!btn) return;
  const connected = !!(state.bridge && state.bridge.connected);
  const cfg = state.noteConfig;
  if (!connected) {
    btn.disabled = true;
    btn.title = "先连接 Video Note Studio 插件（输入配对码）后才能调用插件里的大模型";
    if (hint) {
      hint.textContent = "连接本机 Video Note Studio 插件后，这里可以调用插件里配置的大模型生成笔记。";
      hint.classList.remove("hidden");
    }
    return;
  }
  if (cfg && cfg.enabled === false) {
    btn.disabled = true;
    btn.title = "插件里还没有配置大模型";
    if (hint) {
      hint.textContent = "Video Note Studio 插件里还没有配置大模型：到 Obsidian → 设置 → Video Note Studio →「模型 API」里填好 Base URL / API Key / 模型，再来生成。";
      hint.classList.remove("hidden");
    }
    return;
  }
  btn.disabled = false;
  btn.title = "调用 Video Note Studio 插件里配置的大模型生成笔记（与插件同款提示词）";
  if (hint) {
    const model = cfg && cfg.model ? `（${cfg.model}）` : "";
    hint.textContent = `AI 生成笔记会通过本机插件调用你配置的大模型${model}，提示词与笔记格式和插件完全一致；页面正文会发送给你自己配置的模型服务。`;
    hint.classList.remove("hidden");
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
  // 草稿自动保存：任何一个编辑输入变化后都延迟写回草稿，关掉编辑器再打开能恢复。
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
    toast("已按模板重新生成正文");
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
  state.template = pickTemplate(state.templates, state.page.url, state.settings.defaultTemplateId, state.page.kind || "");
  state.context = buildContext(state.page);
  state.selectionOnly = !!draft.selectionOnly && !!state.page.selectionMarkdown;
  state.includeHighlights = state.settings.includeHighlights !== false;
  state.tags = "";
  state.folderDirty = false;
  state.noteNameDirty = false;
  state.bodyDirty = false;
  // 草稿里有上次未保存的编辑（自动保存）：恢复模板选择和这些输入
  const edits = draft.edits;
  if (edits && edits.templateId) {
    const found = state.templates.find((t) => t.id === edits.templateId);
    if (found) state.template = found;
  }
  applyTemplateDefaults(true);
  let restored = false;
  if (edits) {
    if (typeof edits.tags === "string") state.tags = edits.tags;
    if (typeof edits.folder === "string" && edits.folder) { state.folder = edits.folder; state.folderDirty = true; }
    if (typeof edits.noteName === "string" && edits.noteName) { state.noteName = edits.noteName; state.noteNameDirty = true; }
    if (typeof edits.bodyText === "string" && edits.bodyText) { state.bodyText = edits.bodyText; state.bodyDirty = true; }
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
  setSaveStatus(restored
    ? "已恢复上次未保存的编辑内容（自动保存的草稿）。"
    : (state.settings.openAfterSave !== false
      ? "保存后会写入 Obsidian 并自动打开笔记。"
      : "保存后会写入 Obsidian。"), "");
}

init().catch((e) => {
  console.error("[vns] editor init failed", e);
  showLoadError(String((e && e.message) || e || "编辑器初始化失败"));
});
