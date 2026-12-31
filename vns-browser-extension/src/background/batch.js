/**
 * Durable batch queue for the browser-extension background worker.
 *
 * Contract (kept small so it can be unit-tested with plain fakes):
 * - startBatchJobs(tabIds, options): resolve after the whole batch settles and
 *   returns the public snapshot. Rejects if another batch is running or no
 *   eligible tab exists.
 * - cancelCurrentBatch(): request cancellation of the running batch. Pending
 *   jobs are marked cancelled immediately; a job already in flight finishes
 *   its current step and then reports "cancelled" instead of "saved"/"failed"
 *   (and never appends to clip history).
 * - retryBatchJob(jobId): re-run a single non-saved item of the stored batch.
 *
 * Dependencies are injected by the caller (see background/index.js) so this
 * module never touches the WebExtension globals directly.
 */
export function createBatchQueue(deps) {
  const {
    api, BATCH_STATE_KEY, getSettings, getTab, isRestrictedUrl, runExtractor, queryHighlights,
    allTemplates, pickTemplate, buildContext, renderString, renderBody, buildNote, sanitizeFilename,
    sendClip, addClipHistory, summarizeClipBatch, notify, newId,
  } = deps;

  const BATCH_CONCURRENCY = 2;
  let batchRunning = false;
  /** Active batches by id → { cancelled: boolean, jobs: object[] }. */
  const runningBatches = new Map();

  async function saveBatchState(state) {
    try { await api.storage.local.set({ [BATCH_STATE_KEY]: state }); } catch { /* ignore */ }
  }
  async function readBatchState() {
    try { const raw = await api.storage.local.get(BATCH_STATE_KEY); return raw[BATCH_STATE_KEY] || null; } catch { return null; }
  }
  const idOf = () => (typeof newId === "function" ? newId() : crypto.randomUUID());

  function isCancelled(batchId) {
    const entry = runningBatches.get(batchId);
    return !!(entry && entry.cancelled);
  }

  async function processBatchJob(job, settings, batchId) {
    if (isCancelled(batchId)) { job.state = "cancelled"; return; }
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
      if (isCancelled(batchId)) { job.state = "cancelled"; return; }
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
  }

  function snapshotOf(jobs, batchId, patch = {}) {
    const savedItems = jobs.map((j) => ({ id: j.id, tabId: j.tabId, title: j.title || "", url: j.url || "", state: j.state, error: j.error || "", path: j.path || "", attempts: j.attempts || 0, content: j.content || "" }));
    return {
      id: batchId,
      createdAt: patch.createdAt || 0,
      updatedAt: Date.now(),
      total: savedItems.length,
      saved: savedItems.filter((it) => it.state === "saved").length,
      failed: savedItems.filter((it) => it.state === "failed").length,
      skipped: patch.skipped || 0,
      state: patch.state || "running",
      summarize: !!patch.summarize,
      summaryPrompt: patch.summaryPrompt || "",
      summary: patch.summary || null,
      items: savedItems,
    };
  }

  async function startBatchJobs(tabIds, options = {}) {
    const previous = await readBatchState();
    if (batchRunning && previous && (previous.state === "queued" || previous.state === "running")) {
      throw new Error("已有批量剪藏任务在运行，请等待完成或先取消");
    }
    const settings = await getSettings();
    if (!settings.bridgeToken) throw new Error("还没有连接 Video Note Studio 插件：先打开扩展面板输入配对码，再批量剪藏");

    // A batch can also be seeded with tab descriptors ({id,url,title}) so that
    // callers (and tests) do not have to re-resolve every tab in the worker.
    let candidates;
    if (Array.isArray(tabIds) && tabIds.length) candidates = tabIds.map((t) => (typeof t === "object" && t ? { ...t } : { id: t }));
    else {
      try { candidates = await api.tabs.query({ active: true, currentWindow: true }); } catch { candidates = []; }
    }
    if (!candidates.length) throw new Error("当前窗口没有标签页");

    const jobs = [];
    let skipped = 0;
    for (const t of candidates) {
      if (!t || t.id == null) continue;
      try {
        const tab = (t.url !== undefined && t.url !== null) ? t : await getTab(t.id);
        if (!tab || !tab.url || isRestrictedUrl(tab.url)) { skipped += 1; continue; }
        jobs.push({ id: "job-" + idOf(), tabId: tab.id, title: tab.title || "", url: tab.url || "", state: "pending", error: "", path: "", attempts: 0, content: "" });
      } catch { skipped += 1; }
    }
    if (!jobs.length) throw new Error("没有可剪藏的普通网页标签");

    const batchId = "batch-" + idOf();
    const batch = snapshotOf(jobs, batchId, {
      createdAt: Date.now(), skipped, summarize: !!(options && options.summarize), summaryPrompt: String((options && options.summaryPrompt) || ""),
    });
    const entry = { cancelled: false, jobs };
    runningBatches.set(batchId, entry);
    batchRunning = true;
    let result = batch;
    try {
      await saveBatchState(batch);
      const queue = jobs.slice();
      const workers = [];
      for (let w = 0; w < Math.min(BATCH_CONCURRENCY, jobs.length); w++) {
        workers.push((async () => {
          while (queue.length) {
            if (entry.cancelled) return;
            const job = queue.shift();
            await processBatchJob(job, settings, batchId);
          }
        })());
      }
      await Promise.all(workers);
      batch.saved = jobs.filter((j) => j.state === "saved").length;
      batch.failed = jobs.filter((j) => j.state === "failed").length;
      batch.state = entry.cancelled || jobs.some((j) => j.state === "cancelled") ? "cancelled" : "done";
      batch.updatedAt = Date.now();
      batch.items = jobs.map((j) => ({ id: j.id, tabId: j.tabId, title: j.title, url: j.url, state: j.state, ok: j.state === "saved", error: j.error || "", path: j.path || "", attempts: j.attempts || 0, content: j.content || "" }));
      if (batch.summarize && batch.state === "done") {
        try { batch.summary = await summarizeClipBatch(batch.items, settings, batch.summaryPrompt || ""); }
        catch (e) { batch.summary = { ok: false, reason: String((e && e.message) || e || "批量摘要失败") }; }
      }
      result = batch;
    } finally {
      runningBatches.delete(batchId);
      batchRunning = false;
    }
    await saveBatchState(result);
    await notify(result.state === "cancelled" ? "批量剪藏已取消" : "批量剪藏完成", `共 ${result.total} 篇，成功 ${result.saved}，失败 ${result.failed}${result.skipped ? `，跳过 ${result.skipped}` : ""}`);
    return publicState(result);
  }

  function publicState(state) {
    if (!state) return { state: null, id: "", total: 0, saved: 0, failed: 0, skipped: 0, items: [] };
    return {
      id: state.id, total: state.total, saved: state.saved, failed: state.failed, skipped: state.skipped,
      state: state.state, updatedAt: state.updatedAt, summary: state.summary || null,
      items: (state.items || []).map((job) => ({
        id: job.id, tabId: job.tabId, title: job.title || "", url: job.url || "", state: job.state,
        error: job.error || "", path: job.path || "", attempts: job.attempts || 0, content: String(job.content || "").slice(0, 0),
      })),
    };
  }

  async function getBatchState() {
    const state = await readBatchState();
    if (!state) return publicState(null);
    return publicState(state);
  }

  async function cancelCurrentBatch() {
    for (const entry of runningBatches.values()) {
      entry.cancelled = true;
      for (const job of entry.jobs) {
        if (job.state === "pending" || job.state === "running") job.state = "cancelled";
      }
    }
    return { ok: true };
  }

  async function retryBatchJob(jobId) {
    const state = await readBatchState();
    if (!state) throw new Error("没有可重试的批量任务");
    if (batchRunning) throw new Error("当前批量任务仍在运行");
    const failed = (state.items || []).find((j) => j.id === jobId && j.state !== "saved");
    if (!failed) throw new Error("找不到可重试的失败项");
    const settings = await getSettings();
    const entry = { cancelled: false, jobs: [failed] };
    runningBatches.set(state.id, entry);
    try {
      await processBatchJob(failed, settings, state.id);
      const merged = snapshotOf(state.items, state.id, {
        createdAt: state.createdAt, skipped: state.skipped, summarize: state.summarize, summaryPrompt: state.summaryPrompt,
        summary: state.summary || null, state: state.state,
      });
      await saveBatchState(merged);
      return publicState(merged);
    } finally {
      runningBatches.delete(state.id);
    }
  }

  return { BATCH_CONCURRENCY, startBatchJobs, getBatchState, cancelCurrentBatch, retryBatchJob };
}
