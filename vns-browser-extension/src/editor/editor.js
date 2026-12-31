import { api, openOptionsPage } from "../lib/browser.js";
import { applyI18n } from "../lib/i18n.js";
import { createReader } from "./reader.js";
import { getSettings, getDraft, deleteDraft, addRecentClip, addClipHistory, saveDraft, saveSettings } from "../lib/settings.js";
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
import { getBridgeStatus, sendClip, generateNote, generateNoteFromUrl, askNote, getNoteConfig, previewEnrichClippings, runEnrichClippings, appendAnnotation, subscribeBridgeEvents } from "../lib/bridge.js";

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
  readerOpen: false,
  enrichPreviewed: null,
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
        res = await generateNoteFromUrl({ url: pageUrl, title: state.page.title || "", cite: true });
      } catch (e) {
        if (e && (e.code === "UNSUPPORTED_URL" || e.code === "NO_TRANSCRIPT" || e.code === "EMPTY_TRANSCRIPT")) {
          res = await generateNote({ kind, material, title: state.page.title || "", url: pageUrl, cite: true });
        } else {
          throw e;
        }
      }
    } else {
      res = await generateNote({ kind, material, title: state.page.title || "", url: pageUrl, cite: true });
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
    // A7: cite=true asks the plugin to attach numbered source markers; keep
    // its citation block if present so the note carries traceable links.
    const citations = Array.isArray(res && res.citations) ? res.citations : [];
    const bodyWithCites = citations.length
      ? `${body}\n\n## 引用\n\n${citations.map((c) => `- [${c.id}] ${c.label || c.title || ""}${c.url ? ` — ${c.url}` : ""}`).join("\n")}`
      : body;
    // 插件生成的正文整体包在 auto 标记里，扩展这边保持同样的结构。
    const cfg = state.noteConfig;
    const start = cfg && cfg.autoBlock && cfg.autoBlock.start;
    const end = cfg && cfg.autoBlock && cfg.autoBlock.end;
    state.bodyText = start && end ? `${start}\n${bodyWithCites}\n${end}` : bodyWithCites;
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
  const lengthInput = $("aiAskLength");
  let maxLen = Number(lengthInput && lengthInput.value) || 200;
  maxLen = Math.max(50, Math.min(4000, Math.round(maxLen)));
  if (lengthInput) lengthInput.value = String(maxLen);
  state.aiBusy = true;
  btn.disabled = true;
  btn.textContent = "追问中…";
  setSaveStatus("正在让插件里的大模型回答追问…", "");
  try {
    const res = await askNote({
      question,
      material,
      title: state.page.title || "",
      url: state.page.url || state.page.pageUrl || "",
      length: maxLen,
    });
    const answer = String((res && res.markdown) || (res && res.answer) || "").trim();
    if (!answer) throw new Error("大模型没有返回内容");
    // 回答放到「## 追问」小节里（没有就追加），保持正文结构清晰。回答前带 [n] 引用编号与出处。
    const cites = Array.isArray(res && res.citations) ? res.citations : [];
    const answerLine = answer.replace(/\n+/g, " ");
    const section = `## 追问\n\n- 问：${question}\n- 答：${answerLine}${cites.length ? "\n\n  " + cites.map((c) => `[${c.id}] ${c.label || c.title || ""}`).join(" ") : ""}`;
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

/** Target language labels and the heading used for the appended translation section. */
export const TRANSLATE_TARGETS = {
  English: { label: "英文", heading: "English" },
  "简体中文": { label: "简体中文", heading: "中文译文" },
  "日本語": { label: "日本語", heading: "日本語訳" },
  "한국어": { label: "한국어", heading: "한국어 번역" },
  "Français": { label: "法语", heading: "Français" },
  Deutsch: { label: "德语", heading: "Deutsch" },
  "Español": { label: "西班牙语", heading: "Español" },
  "Русский": { label: "俄语", heading: "Русский" },
};

/** 把当前笔记交给模型翻译成所选目标语言（追加到正文末尾对应小节）。 */
async function aiTranslate() {
  if (state.aiBusy) return;
  if (!state.bridge || !state.bridge.connected) {
    toast("请先连接 Video Note Studio 插件", "error");
    return;
  }
  const material = String(state.bodyText || "").trim();
  if (!material) { toast("正文为空，先有内容再翻译", "error"); return; }
  const targetValue = ($("aiTranslateLang") && $("aiTranslateLang").value) || "English";
  const target = TRANSLATE_TARGETS[targetValue] || TRANSLATE_TARGETS.English;
  const btn = $("aiTranslateBtn");
  state.aiBusy = true;
  btn.disabled = true;
  btn.textContent = "翻译中…";
  setSaveStatus(`正在让插件里的大模型翻译笔记为${target.label}…`, "");
  try {
    const prompt = `请把下面这段笔记翻译成自然、准确的${target.label}（${targetValue}）Markdown，保留原来的 ## 小节标题结构与时间戳，不要加解释，只输出译文。\n\n材料：`;
    setSaveStatus(`正在让插件里的大模型翻译笔记为${target.label}…`, "");
    const res = await generateNote({
      kind: state.page.kind === "video" ? "video" : "article",
      material,
      title: state.page.title || "",
      url: state.page.url || state.page.pageUrl || "",
      prompt,
    });
    const translated = String((res && res.markdown) || "").trim();
    if (!translated) throw new Error("大模型没有返回内容");
    const existingHeading = new RegExp("^##\\s+" + target.heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$", "m").test(state.bodyText);
    state.bodyText = existingHeading
      ? `${state.bodyText.trimEnd()}\n\n### ${target.label}译文（${new Date().toLocaleTimeString("zh-CN", { hour12: false })}）\n\n${translated}`
      : `${state.bodyText.trimEnd()}\n\n## ${target.heading}\n\n${translated}`;
    state.bodyDirty = true;
    $("bodyInput").value = state.bodyText;
    updatePreview();
    toast(`${target.label}译文已追加到正文`);
    setSaveStatus(`已把${target.label}译文追加到正文「## ${target.heading}」小节。`, "ok");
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

/** 让插件补全剪藏时间戳：先在面板里预览，再按用户选择的范围执行。 */
function closeEnrichPanel() {
  const panel = $("enrichPanel");
  if (!panel) return;
  panel.hidden = true;
  const run = $("enrichRunBtn");
  if (run) run.disabled = true;
  state.enrichPreviewed = null;
}

function selectedEnrichScope() {
  const cur = $("enrichScopeCurrent");
  return cur && cur.checked ? "current" : "folder";
}

function currentNotePath() {
  return String(state.notePath || (state.draft && state.draft.note && state.draft.note.path) || "").trim();
}

function renderEnrichPreview(data) {
  const list = $("enrichPreviewList");
  if (!list) return;
  list.textContent = "";
  const summary = document.createElement("p");
  summary.className = "note";
  const items = (data && data.items) || [];
  summary.textContent = items.length
    ? `将处理 ${items.length} 篇剪藏${data.skipped ? `（另有 ${data.skipped} 篇跳过）` : ""}`
    : (data && data.reason) || "没有可补全时间戳的剪藏";
  list.appendChild(summary);
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "enrich-row";
    const name = item && (item.title || item.name || item.path);
    if (name) { const strong = document.createElement("strong"); strong.textContent = String(name); row.appendChild(strong); }
    if (item && item.path) { const small = document.createElement("small"); small.textContent = String(item.path); row.appendChild(small); }
    list.appendChild(row);
  }
}

async function previewEnrich() {
  if (!state.bridge || !state.bridge.connected) {
    toast("请先连接 Video Note Studio 插件", "error");
    return;
  }
  const scope = selectedEnrichScope();
  const path = scope === "current" ? currentNotePath() : "";
  const panel = $("enrichPanel");
  const run = $("enrichRunBtn");
  const btn = $("enrichPreviewBtn");
  if (!panel) return;
  panel.hidden = false;
  if (scope === "current" && !path) {
    if (run) run.disabled = true;
    if ($("enrichPreviewList")) $("enrichPreviewList").textContent = "当前笔记尚未保存，不能用于补全；请先保存或改选整个 Clippings 目录。";
    return;
  }
  btn.disabled = true;
  setSaveStatus("正在检查可补全的剪藏…", "");
  try {
    const res = await previewEnrichClippings({ scope, path });
    state.enrichPreviewed = { scope, path, data: res };
    renderEnrichPreview(res);
    const n = res && res.count != null ? res.count : ((res && res.items && res.items.length) || 0);
    if (run) run.disabled = !n;
    setSaveStatus(n ? `预览完成：将处理 ${n} 篇剪藏，确认后点「执行」` : "没有可补全时间戳的剪藏", "");
  } catch (e) {
    const msg = String((e && e.message) || e || "预览失败");
    setSaveStatus(msg, "error");
    toast(msg, "error");
    if (run) run.disabled = true;
  } finally {
    btn.disabled = false;
  }
}

async function runEnrich() {
  const p = state.enrichPreviewed;
  const run = $("enrichRunBtn");
  if (!p) { toast("请先预览要补全的剪藏", "error"); return; }
  if (!run || run.disabled) return;
  run.disabled = true;
  const label = run.textContent;
  run.textContent = "补全中…";
  setSaveStatus("正在让插件补全剪藏时间戳…", "");
  try {
    const res = await runEnrichClippings({ scope: p.scope, path: p.path });
    const msg = (res && res.message) || "已补全剪藏时间戳";
    setSaveStatus(msg, "ok");
    toast(msg);
    closeEnrichPanel();
  } catch (e) {
    const msg = String((e && e.message) || e || "补全失败");
    setSaveStatus(msg, "error");
    toast(msg, "error");
    run.disabled = false;
  } finally {
    run.textContent = label;
  }
}

/** 「补全剪藏时间戳」按钮：展开面板，默认选当前笔记。 */
function enrichFromEditor() {
  if (!state.bridge || !state.bridge.connected) {
    toast("请先连接 Video Note Studio 插件", "error");
    return;
  }
  const panel = $("enrichPanel");
  if (!panel) return;
  panel.hidden = false;
  const cur = $("enrichScopeCurrent");
  if (cur) cur.checked = true;
  const run = $("enrichRunBtn");
  if (run) run.disabled = true;
  state.enrichPreviewed = null;
  const list = $("enrichPreviewList");
  if (list) list.textContent = "先选择范围，再点「刷新预览」查看将处理的笔记；确认后才执行。";
  const preview = $("enrichPreviewBtn");
  if (preview) preview.focus();
}

/** 页面批注：未保存/未连接时先暂存在扩展本地，保存后同步写回。 */
const PENDING_ANNOTATIONS_KEY = "vns.pendingAnnotations";
const pageAnnotation = () => globalThis.vnsAnnotation || window.vnsAnnotation;

const pendingNs = globalThis.vnsPendingAnnotations || window.vnsPendingAnnotations;

async function readPendingAnnotations() {
  try {
    const stored = await api.storage.local.get(PENDING_ANNOTATIONS_KEY);
    return stored ? pendingNs.normalizeList(stored[PENDING_ANNOTATIONS_KEY]) : [];
  } catch { return []; }
}
async function writePendingAnnotations(list) {
  try {
    await api.storage.local.set({ [PENDING_ANNOTATIONS_KEY]: pendingNs.normalizeList(list) });
  } catch { /* ignore */ }
}
async function takePendingAnnotations(notePath, draftKey = "") {
  const list = await readPendingAnnotations();
  return list.filter((item) => pendingNs.matchesPending(item, notePath, draftKey));
}
async function dropPendingAnnotation(entry) {
  const list = await readPendingAnnotations();
  await writePendingAnnotations(pendingNs.removePending(list, entry));
}
function pendingText(count) { return count > 0 ? `还有 ${count} 条批注等待写回 Obsidian（保存笔记时自动写入）` : ""; }
function setPendingAnnotationCount(count) {
  const el = document.getElementById("pendingAnnotationCount");
  if (el) el.textContent = pendingText(count);
  if (count > 0) annotationStatus(pendingText(count));
}
async function prunePendingAnnotations() {
  const list = await readPendingAnnotations();
  if (!list.length) { setPendingAnnotationCount(0); return; }
  const mine = await takePendingAnnotations(currentNotePath(), state.draft && state.draft.id ? String(state.draft.id) : "");
  setPendingAnnotationCount(mine.length);
}
function annotationStatus(message) {
  const el = $("annotationStatus");
  if (el) el.textContent = String(message || "");
}

function renderAnnotationsFromBody() {
  const list = $("annotationList");
  if (!list) return;
  const items = pageAnnotation().listAnnotations(state.bodyText);
  list.textContent = "";
  for (const item of items) {
    const li = document.createElement("li");
    li.textContent = `[${item.anchor}] ${item.text.slice(0, 120)}`;
    list.appendChild(li);
  }
  annotationStatus(items.length ? `正文里有 ${items.length} 条批注` : "还没有批注");
}

/** 写入批注：先更新正文草稿（立即可见），已保存且已连接时同步写入 Obsidian；否则暂存等保存。 */
async function addAnnotation(sourceText = "", presetText = "") {
  const textInput = $("annotationInput");
  const text = String(presetText || (textInput && textInput.value) || "").trim();
  if (!text) { toast("先写批注内容", "error"); annotationStatus("批注内容不能为空"); return; }
  const an = pageAnnotation();
  const anchorInput = $("annotationAnchorInput");
  const anchor = String((anchorInput && anchorInput.value) || "").trim() || an.anchorFor(sourceText || text, (state.page && (state.page.url || state.page.pageUrl)) || "", Date.now());
  const url = (state.page && (state.page.url || state.page.pageUrl)) || "";
  const title = (state.page && state.page.title) || "";
  const quote = an.excerpt(sourceText);
  const path = currentNotePath();
  const draftKey = state.draft && state.draft.id ? String(state.draft.id) : "";
  const out = an.appendAnnotation(state.bodyText, { anchor, text, sourceText: quote, url, title, path, ts: new Date().toISOString() });
  state.bodyText = out.markdown;
  state.bodyDirty = true;
  $("bodyInput").value = state.bodyText;
  updatePreview();
  renderAnnotationsFromBody();
  scheduleDraftSave();
  const bridgeOk = !!(state.bridge && state.bridge.connected);
  let directOk = false;
  if (bridgeOk && path) {
    try {
      const res = await appendAnnotation({ path, anchor, text, url, title, excerpt: quote });
      if (res && res.ok) {
        directOk = true;
        annotationStatus(`批注已写入笔记：${res.path || path}（锚点 ${anchor}）`);
        toast("批注已写入笔记");
      }
    } catch (e) {
      const msg = String((e && e.message) || e || "写入失败");
      annotationStatus("写入 Obsidian 失败：" + msg + "（正文已更新，保存笔记时可再试）");
      toast("批注写入失败，正文已保留", "error");
    }
  }
  if (!directOk) {
    try {
      const stored = await api.storage.local.get(PENDING_ANNOTATIONS_KEY);
      const list = stored && Array.isArray(stored[PENDING_ANNOTATIONS_KEY]) ? stored[PENDING_ANNOTATIONS_KEY] : [];
      await writePendingAnnotations(pendingNs.pushPending(list, { path: path || "", draftKey, anchor, text, url, title, excerpt: quote, ts: Date.now() }));
    } catch { /* ignore */ }
    if (bridgeOk) annotationStatus("批注写入失败，正文已保留（保存笔记时可再试）");
    else annotationStatus(`批注已加到正文（锚点 ${anchor}）；保存笔记并连接插件后写回 Obsidian`);
  }
  if (textInput) textInput.value = "";

}

function annotateSelection() {
  const selected = String((state.page && (state.page.selection || state.page.selectionMarkdown)) || "").trim();
  if (!selected) { toast("这篇剪藏里没有页面选区；先在网页上选中文字再点扩展", "error"); annotationStatus("没有选区可批注"); return; }
  addAnnotation(selected);
}

function composeNote() {
  const ctx = getContext();
  // A2: highlightMode = append (default) | replace (only highlights) | off (no highlights).
  const mode = (state.settings && state.settings.highlightMode) || "append";
  let bodyOverride = state.bodyText;
  let includeHighlights = state.includeHighlights;
  if (state.includeHighlights && state.page && (mode === "replace" || mode === "off")) {
    const list = Array.isArray(state.page.highlightList) ? state.page.highlightList : [];
    if (mode === "replace" && list.length) {
      // Replace the body with the saved highlights only.
      bodyOverride = list.map((h) => {
        const text = String(h.text || "").replace(/\n+/g, " ").trim();
        return "- ==" + text + "==" + (h.note ? " — " + h.note : "");
      }).join("\n");
      includeHighlights = false;
    } else if (mode === "off") {
      includeHighlights = false;
    }
  }
  return buildNote({
    template: state.template,
    context: ctx,
    propertyValues: state.propertyValues,
    tags: state.tags,
    folder: state.folder,
    noteName: state.noteName,
    bodyOverride,
    bodyDirty: true,
    includeHighlights,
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

function renderPreviewNow() {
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

// B1: keep typing at 60fps — parse the preview at most ~150ms after the last
// keystroke (and skip while the tab is hidden). saveNote calls flushPreview()
// first so the saved result never lags behind the textarea.
let previewTimer = 0;
function updatePreview(immediate = false) {
  if (immediate) {
    if (previewTimer) { clearTimeout(previewTimer); previewTimer = 0; }
    renderPreviewNow();
    return;
  }
  if (document.hidden) { renderPreviewNow(); return; }
  // Trailing debounce: keep resetting on every keystroke, render once the
  // typing pauses (or immediately when flushPreview()/saveNote() runs).
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    previewTimer = 0;
    renderPreviewNow();
  }, 150);
}
function flushPreview() {
  if (previewTimer) { clearTimeout(previewTimer); previewTimer = 0; }
  renderPreviewNow();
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
  } catch {
    status = { connected: false, paired: false, bridge: null };
  }
  state.bridge = status;
  if (status.connected) {
    text.textContent = "已连接";
    pill.className = "status-pill ok";
    const who = status.status && status.status.client && status.status.client.name ? ` · 会话：${status.status.client.name}` : "";
    pill.title = `已连接 Video Note Studio（端口 ${status.port}${who}）`;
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
  flushPreview();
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
    state.notePath = path;
    setSaveStatus(`已保存：${path}${res && res.updated ? "（已更新）" : ""}`, "ok");
    await addRecentClip(state.settings, {
      title: note.title,
      path,
      url: note.sourceUrl,
      folder: note.folder,
      updated: !!(res && res.updated),
      excerpt: String(note.body || "").replace(/\s+/g, " ").slice(0, 90),
    });
    try { await addClipHistory({ title: note.title, path, url: note.sourceUrl, folder: note.folder, excerpt: String(note.body || "").replace(/\s+/g, " ").slice(0, 90), updated: !!(res && res.updated) }); } catch { /* history is best-effort */ }
    state.settings = await getSettings();
    if (state.draft && state.draft.id) {
      deleteDraft(state.draft.id).catch(() => {});
      state.draftSaved = true;
    }
    if (res && res.warning) toast(res.warning, "warn");
    else toast("已保存到 Obsidian");
    const annotation = globalThis.vnsAnnotation || window.vnsAnnotation;
    const draftKey = state.draft && state.draft.id ? String(state.draft.id) : "";
    const savedNotePath = path || "";
    const pending = await takePendingAnnotations(savedNotePath, draftKey);
    for (const item of pending) {
      try {
        if (item.draftKey && (!state.draft || String(state.draft.id) !== item.draftKey)) { await dropPendingAnnotation(item); continue; }
        const attached = !!(item.anchor && annotation && annotation.listAnnotations(state.bodyText).some((b) => b.anchor === item.anchor));
        if (attached) {
          // The clip body already carries this annotation block; merely clear
          // the pending entry (no second write through the bridge).
          await dropPendingAnnotation(item);
          continue;
        }
        const out = await appendAnnotation({
          path: savedNotePath || item.path || "",
          anchor: item.anchor || "",
          text: item.text || "",
          url: item.url || note.sourceUrl || "",
          title: note.title || item.title || "",
          excerpt: item.excerpt || "",
        });
        if (out && out.ok) await dropPendingAnnotation(item);
      } catch { /* keep pending annotation for next save */ }
    }
    const remain = await takePendingAnnotations(savedNotePath, draftKey);
    setPendingAnnotationCount(remain.length);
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
  const helpBtn = $("helpBtn");
  if (helpBtn) helpBtn.addEventListener("click", () => { const p = $("helpPanel"); if (p) p.classList.toggle("hidden"); });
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
  $("enrichPreviewBtn").addEventListener("click", previewEnrich);
  $("enrichRunBtn").addEventListener("click", runEnrich);
  $("enrichCloseBtn").addEventListener("click", closeEnrichPanel);
  for (const radio of document.querySelectorAll('input[name="enrichScope"]')) {
    radio.addEventListener("change", () => {
      state.enrichPreviewed = null;
      $("enrichRunBtn").disabled = true;
      $("enrichPreviewList").textContent = "";
      setSaveStatus("范围已更改，请重新点「预览」。", "");
    });
  }
  $("saveBtn").addEventListener("click", saveNote);
  $("annotationSaveBtn").addEventListener("click", () => addAnnotation(""));
  $("annotationSelectionBtn").addEventListener("click", annotateSelection);
  $("annotationInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addAnnotation(""); } });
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
  applyI18n();
  const reader = createReader({ $, state, renderMarkdownPreview, composeNote, saveSettings });
  reader.bindReader();
  bindEvents();
  renderBridge();
  const bridgeEvents = subscribeBridgeEvents(state.settings ? state.settings.bridgePort : 0, state.settings ? state.settings.bridgeToken : "", (type) => {
    if (type === "settings-changed" || type === "paired") {
      getSettings().then((next) => {
        state.settings = next;
        state.templates = allTemplates(next.customTemplates);
        setSaveStatus("插件设置已更新，已重新载入。", "");
      }).catch(() => {});
    } else if (type === "annotation-written") {
      setSaveStatus("批注已写入笔记。", "");
    } else if (type === "revoked") {
      setSaveStatus("插件已重新配对，请在浏览器扩展里重新连接。", "error");
    }
  });
  window.addEventListener("beforeunload", () => { if (bridgeEvents) bridgeEvents.close(); });
  show($("editorMain"), true);
  renderAnnotationsFromBody();
  prunePendingAnnotations();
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
