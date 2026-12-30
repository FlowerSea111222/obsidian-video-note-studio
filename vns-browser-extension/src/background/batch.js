/** A6/B9: batch clipping queue (concurrency bound, cancel, retry, persisted state).
 *  Extracted from background/index.js; dependencies are injected by the caller
 *  so this module stays testable in isolation.
 */
export function createBatchQueue(deps) {
  const {
    api, BATCH_STATE_KEY, getSettings, getTab, isRestrictedUrl, runExtractor, queryHighlights,
    allTemplates, pickTemplate, buildContext, renderString, renderBody, buildNote, sanitizeFilename,
    sendClip, addClipHistory, summarizeClipBatch, notify,
  } = deps;
// ---------------------------------------------------------------------------
// A6: batch clipping queue. Jobs live in session storage so closing the popup
// does not lose progress; the background process keeps running with
// BATCH_CONCURRENCY workers. Each job can be cancelled and retried.
// ---------------------------------------------------------------------------
const BATCH_CONCURRENCY = 2;
let batchRunning = false;
let batchAbort = null;
const batchCancel = new Set();
const batchItemsCache = new Map();

async function saveBatchState(state) {
  try { await api.storage.local.set({ [BATCH_STATE_KEY]: state }); } catch { /* ignore */ }
}
async function readBatchState() {
  try { const raw = await api.storage.local.get(BATCH_STATE_KEY); return raw[BATCH_STATE_KEY] || null; } catch { return null; }
}

function batchPublicItem(job) {
  return { id: job.id, tabId: job.tabId, title: job.title || "", url: job.url || "", state: job.state, error: job.error || "", path: job.path || "", attempts: job.attempts || 0, content: String(job.content || "").slice(0, 0) };
}
function batchPublicState(state) {
  if (!state) return { state: null, id: "", total: 0, saved: 0, failed: 0, skipped: 0, items: [] };
  return {
    id: state.id, total: state.total, saved: state.saved, failed: state.failed, skipped: state.skipped,
    state: state.state, updatedAt: state.updatedAt, summary: state.summary || null,
    items: (state.items || []).map(batchPublicItem),
  };
}

async function processBatchJob(job, settings, batchId) {
  if (batchCancel.has(job.id) || batchAbort === batchId) { job.state = "cancelled"; return; }
  job.state = "running";
  job.attempts = (job.attempts || 0) + 1;
  try {
    const tab = await getTab(job.tabId);
    if (!tab || !tab.url || isRestrictedUrl(tab.url)) throw new Error("页面已关闭或不可剪藏");
    const page = await runExtractor(job.tabId, { selectionOnly: false });
    // Page highlights flow into the batch note just like the single-clip path.
    try {
      const hl = await queryHighlights(job.tabId, "read");
      if (hl && Array.isArray(hl.highlightList) && hl.highlightList.length) {
        page.highlightList = hl.highlightList;
        if (!page.highlights) page.highlights = hl.highlightList.map((h) => `- ==${String(h.text || "").replace(/\n+/g, " ")}==${h.note ? " — " + h.note : ""}`).join("\n");
      }
    } catch { /* highlights are optional */ }
    const templates = allTemplates(settings.customTemplates);
    const template = pickTemplate(templates, page.url || tab.url || "", settings.defaultTemplateId, page.kind || "");
    const context = buildContext(page);
    const folder = renderString(template.folder || settings.defaultFolder || "Clippings", context);
    const noteName = sanitizeFilename(renderString(template.noteName || "{{title}}", context) || "未命名剪藏", "未命名剪藏");
    const body = renderBody(template, context, { includeHighlights: settings.includeHighlights !== false });
    const note = buildNote({ template, context, tags: "", folder, noteName, bodyOverride: body, bodyDirty: true });
    const res = await sendClip({ ...note, mode: settings.saveMode || "create", open: false });
    job.state = "saved";
    job.path = (res && res.path) || "";
    job.content = String(page.content || page.contentMarkdown || "").slice(0, 8000);
    try { await addClipHistory({ title: page.title || tab.title || "", url: page.url || tab.url || "", path: job.path || "", folder, excerpt: String(note.body || "").replace(/\s+/g, " ").slice(0, 100), updated: !!(res && res.updated) }); } catch { /* ignore */ }
  } catch (e) {
    job.state = "failed";
    job.error = String((e && e.message) || e || "剪藏失败");
    job.code = (e && e.code) || "";
  }
  if (batchItemsCache.has(batchId)) batchItemsCache.get(batchId).set(job.id, job);
  // Persist progress so a popup that was closed/reopened sees live job states.
  try {
    const persisted = await readBatchState();
    if (persisted && persisted.id === batchId) {
      const savedItems = Array.isArray(persisted.items) ? persisted.items : [];
      const idx = savedItems.findIndex((it) => it.id === job.id);
      const pub = { id: job.id, tabId: job.tabId, title: job.title || "", url: job.url || "", state: job.state, error: job.error || "", path: job.path || "", attempts: job.attempts || 0 };
      if (idx >= 0) savedItems[idx] = { ...savedItems[idx], ...pub };
      else savedItems.push(pub);
      persisted.items = savedItems;
      persisted.saved = savedItems.filter((it) => it.state === "saved").length;
      persisted.failed = savedItems.filter((it) => it.state === "failed").length;
      persisted.updatedAt = Date.now();
      await saveBatchState(persisted);
    }
  } catch { /* progress persistence is best-effort */ }
}

async function startBatchJobs(tabIds, options = {}) {
  const state = await readBatchState();
  if (batchRunning && state && (state.state === "queued" || state.state === "running")) {
    throw new Error("已有批量剪藏任务在运行，请等待完成或先取消");
  }
  const settings = await getSettings();
  if (!settings.bridgeToken) throw new Error("还没有连接 Video Note Studio 插件：先打开扩展面板输入配对码，再批量剪藏");
  let tabs;
  if (Array.isArray(tabIds) && tabIds.length) tabs = tabIds.map((id) => ({ id }));
  else {
    try { tabs = await api.tabs.query({ active: true, currentWindow: true }); } catch { tabs = []; }
  }
  if (!tabs.length) throw new Error("当前窗口没有标签页");
  const jobs = [];
  let skipped = 0;
  for (const t of tabs) {
    if (!t || t.id == null) continue;
    try {
      const tab = await getTab(t.id);
      if (!tab || !tab.url || isRestrictedUrl(tab.url)) { skipped += 1; continue; }
      jobs.push({ id: "job-" + crypto.randomUUID(), tabId: tab.id, title: tab.title || "", url: tab.url || "", state: "pending", error: "", path: "", attempts: 0, content: "" });
    } catch { skipped += 1; }
  }
  if (!jobs.length) throw new Error("没有可剪藏的普通网页标签");
  const batch = { id: "batch-" + crypto.randomUUID(), createdAt: Date.now(), updatedAt: Date.now(), total: jobs.length, saved: 0, failed: 0, skipped, state: "running", items: jobs, summarize: !!(options && options.summarize), summaryPrompt: String((options && options.summaryPrompt) || ""), summary: null };
  batchItemsCache.set(batch.id, new Map(jobs.map((j) => [j.id, j])));
  await saveBatchState(batch);
  // The first BATCH_CONCURRENCY jobs run right here in the worker; the rest
  // are drained as each completes so the popup stays responsive.
  batchRunning = true;
  batchAbort = null;
  batchCancel.clear();
  try {
    const queue = jobs.slice();
    const workers = [];
    for (let w = 0; w < BATCH_CONCURRENCY; w++) {
      workers.push((async () => {
        while (queue.length) {
          if (batchAbort === batch.id) { batch.state = "cancelled"; return; }
          const job = queue.shift();
          await processBatchJob(job, settings, batch.id);
        }
      })());
    }
    await Promise.all(workers);
    batch.saved = jobs.filter((j) => j.state === "saved").length;
    batch.failed = jobs.filter((j) => j.state === "failed").length;
    batch.state = batchAbort === batch.id || jobs.some((j) => j.state === "cancelled") ? "cancelled" : "done";
    batch.updatedAt = Date.now();
    batch.items = jobs.map((j) => ({ id: j.id, tabId: j.tabId, title: j.title, url: j.url, state: j.state, error: j.error || "", path: j.path || "", attempts: j.attempts || 0, content: j.content || "" }));
    if (batch.summarize && batch.state === "done") {
      try { batch.summary = await summarizeClipBatch(batch.items, settings, batch.summaryPrompt || ""); }
      catch (e) { batch.summary = { ok: false, reason: String((e && e.message) || e || "批量摘要失败") }; }
    }
    await saveBatchState(batch);
    await notify(batch.state === "cancelled" ? "批量剪藏已取消" : "批量剪藏完成", `共 ${batch.total} 篇，成功 ${batch.saved}，失败 ${batch.failed}${batch.skipped ? `，跳过 ${batch.skipped}` : ""}`);
    batchItemsCache.delete(batch.id);
    return batchPublicState(batch);
  } finally {
    batchRunning = false;
    batchAbort = null;
    batchCancel.clear();
  }
}

async function getBatchState() {
  const state = await readBatchState();
  if (!state) return batchPublicState(null);
  return batchPublicState(state);
}

async function cancelCurrentBatch() {
  batchAbort = "__all__";
  for (const m of batchItemsCache.values()) for (const job of m.values()) { if (job.state === "pending" || job.state === "running") job.state = "cancelled"; }
  return { ok: true };
}

async function retryBatchJob(jobId) {
  const state = await readBatchState();
  if (!state) throw new Error("没有可重试的批量任务");
  if (batchRunning) throw new Error("当前批量任务仍在运行");
  const failed = (state.items || []).find((j) => j.id === jobId && j.state !== "saved");
  if (!failed) throw new Error("找不到可重试的失败项");
  const jobs = [failed];
  const settings = await getSettings();
  batchItemsCache.set(state.id, new Map(jobs.map((j) => [j.id, j])));
  await processBatchJob(failed, settings, state.id);
  state.updatedAt = Date.now();
  state.saved = (state.items || []).filter((j) => j.state === "saved").length;
  state.failed = (state.items || []).filter((j) => j.state === "failed").length;
  await saveBatchState(state);
  batchItemsCache.delete(state.id);
  return batchPublicState(state);
}

  return {
    BATCH_CONCURRENCY, startBatchJobs, getBatchState, cancelCurrentBatch, retryBatchJob,
  };
}
