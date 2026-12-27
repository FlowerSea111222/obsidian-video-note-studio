/* ============================ 知识库：跨视频笔记与逐字稿的检索 + 问答 ============================
 * 入口：命令 `知识库：搜索与问答` / 「全部功能」面板。索引由 main.js 的 kbSyncIndex 维护（.vns/kb-index.json），
 * 这里只负责界面：搜索框 → 结果列表（高亮摘要 / 打开笔记 / ▶ 跳到视频时间点），以及「问模型」综合回答。
 * ========================================================================== */

class VnsKnowledgeModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.stats = null;
    this.results = [];
    this.query = "";
    this.index = null;
    this.busy = false;
    this.answering = false;
    this.lastAnswer = null;
    this.askedQuery = "";
    this.limit = 12;
    this._lastQuery = "";
    this._closed = false;
  }

  async onOpen() {
    this._closed = false;
    try { this.modalEl.addClass("vns-kb-modal"); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-kb");

    // 标题交给原生 Modal.titleEl（.modal-title）；副标题留在内容区（原生标题是单行）
    try { this.titleEl.setText("知识库"); } catch (e) { /* ignore */ }
    c.createDiv({ cls: "vns-kb-sub", text: "跨视频笔记与逐字稿检索 · 可让模型综合回答并定位到视频时间点" });
    const head = c.createDiv({ cls: "vns-kb-head" });
    const tools = head.createDiv({ cls: "vns-kb-tools" });
    this.scopeEl = tools.createSpan({ cls: "vns-kb-scope" });
    this.rebuildBtn = tools.createEl("button", { cls: "vns-btn is-ghost", text: "重建索引", attr: { type: "button", "aria-label": "重建知识库索引" } });
    this.rebuildBtn.onclick = () => this.rebuild();

    this.filters = c.createEl("fieldset", { cls: "vns-kb-filters" });
    const select = (name) => {
      const label = this.filters.createEl("label", { text: name });
      return label.createEl("select", { cls: "dropdown", attr: { "aria-label": name } });
    };
    this.course = select("课程");
    this.folder = select("文件夹（含子目录）");
    this.filters.onchange = () => this.changeScope();
    const reset = this.filters.createEl("button", { text: "重置", attr: { type: "button" } });
    reset.onclick = () => {
      this.course.value = this.folder.value = "";
      this.changeScope();
    };
    const row = c.createDiv({ cls: "vns-kb-row" });
    this.input = row.createEl("input", {
      cls: "vns-kb-input",
      attr: { type: "search", maxlength: "300", placeholder: "搜主题 / 关键词，或直接问一个问题…（Enter 检索，Shift+Enter 问模型）", "aria-label": "知识库搜索与提问" },
    });
    try { this.input.value = String(this.plugin._kbLastQuery || ""); } catch (e) { /* ignore */ }
    this.searchBtn = row.createEl("button", { cls: "vns-btn", text: "检索", attr: { type: "button" } });
    this.askBtn = row.createEl("button", { cls: "vns-btn is-accent", text: "问模型", attr: { type: "button", "aria-label": "让模型根据检索到的片段综合回答" } });
    this.searchBtn.onclick = () => this.runSearch();
    this.askBtn.onclick = () => this.runAsk();
    this.input.addEventListener("keydown", (ev) => {
      if (ev.isComposing) return;
      if (ev.key === "Enter") {
        ev.preventDefault();
        if (ev.shiftKey) this.runAsk();
        else this.runSearch();
      }
    });

    this.statusEl = c.createDiv({ cls: "vns-kb-status" });
    this.answerEl = c.createDiv({ cls: "vns-kb-answer" });
    this.resultsEl = c.createDiv({ cls: "vns-kb-results" });
    this.setStatus("索引加载中…");
    try { this.input.focus(); } catch (e) { /* ignore */ }
    await this.ensureIndex(false);
  }

  onClose() {
    this._closed = true;
  }

  setStatus(text) {
    if (this._closed || !this.statusEl) return;
    this.statusEl.setText(String(text || ""));
  }

  selectedScope() {
    return { course: this.course.value, folder: this.folder.value };
  }

  changeScope() {
    this.results = [];
    this.lastAnswer = null;
    this.answerEl.empty();
    this.resultsEl.empty();
    this.setStatus("");
    this.showStats();
    if (this.input.value.trim()) this.runSearch();
  }

  updateFilters(index) {
    this.index = index;
    const courses = new Map();
    const folders = new Map();
    for (const doc of Object.values(index.docs)) {
      const parts = (doc.path || "").split("/").slice(0, -1);
      const leaf = parts.at(-1) || "";
      if (doc.course && !courses.has(doc.course)) {
        courses.set(doc.course, leaf.includes(" · ") ? leaf : doc.course);
      }
      for (let i = 1; i <= parts.length; i++) {
        const path = parts.slice(0, i).join("/");
        folders.set(path, path);
      }
    }
    const fill = (select, items, all) => {
      const previous = select.value;
      select.empty();
      select.createEl("option", { text: all, value: "" });
      if (previous && !items.has(previous)) items.set(previous, previous + "（已移除）");
      for (const [value, text] of [...items].sort((a, b) => a[1].localeCompare(b[1], "zh"))) {
        select.createEl("option", { text, value });
      }
      select.value = previous;
    };
    fill(this.course, courses, "全部课程");
    fill(this.folder, folders, "全部文件夹");
  }

  showStats() {
    if (!this.scopeEl) return;
    const s = this.index ? kbIndexStats(this.plugin.kbFilteredIndex(this.index, this.selectedScope())) : this.stats || {};
    const bits = [`${Number(s.notes) || 0} 篇笔记`, `${Number(s.transcripts) || 0} 份逐字稿`, `${Number(s.chunks) || 0} 个片段`];
    try {
      if (this.plugin.settings.kbIncludeAll) bits.push("含普通笔记");
      if (this.plugin.settings.kbSemantic) bits.push("语义：开");
    } catch (e) { /* ignore */ }
    if (s.built) bits.push("更新于 " + kbFormatStamp(s.built));
    this.scopeEl.setText(bits.join(" · "));
  }

  async ensureIndex(force) {
    const request = this._idxReq = Symbol();
    try {
      if (force) this.setStatus("正在重建索引…");
      else if (!this.stats) this.setStatus("正在同步索引…");
      const stats = await this.plugin.kbSyncIndex({
        force,
        onProgress: (p) => {
          if (this._closed || this._idxReq !== request || !p) return;
          if (p.phase === "notes" && p.total) this.setStatus(`建立索引：笔记 ${p.done}/${p.total}…`);
          else if (p.phase === "panels" && p.total) this.setStatus(`建立索引：逐字稿 ${p.done}/${p.total}…`);
          else this.setStatus(p.text || "建立索引…");
        },
      });
      if (this._closed || this._idxReq !== request) return;
      this.stats = stats;
      try {
        const idx = await this.plugin.kbLoadIndex();
        if (idx && idx.docs) this.updateFilters(idx);
      } catch (e) { /* ignore */ }
      this.showStats();
    } catch (e) {
      this.setStatus("索引失败：" + ((e && e.message) || e));
    }
  }

  async rebuild() {
    if (this.busy || this.answering) return;
    this.busy = true;
    this.rebuildBtn.disabled = true;
    this.filters.disabled = true;
    try {
      await this.ensureIndex(true);
      this.results = [];
      if (this.resultsEl) this.resultsEl.empty();
      if (this.answerEl) this.answerEl.empty();
      this.setStatus("索引已重建");
    } finally {
      this.filters.disabled = false;
      this.busy = false;
      this.rebuildBtn.disabled = false;
    }
  }

  async runSearch(more) {
    const q = String((this.input && this.input.value) || "").trim();
    if (!q) { try { this.input.focus(); } catch (e) { /* ignore */ } return; }
    if (this.busy || this.answering) return;
    if (!more || this._lastQuery !== q) { this.limit = 12; this._lastQuery = q; }
    this.busy = true;
    this.query = q;
    try { this.plugin._kbLastQuery = q; } catch (e) { /* ignore */ }
    this.searchBtn.disabled = true;
    try {
      await this.ensureIndex(false);
      if (this._closed) return;
      this.filters.disabled = true;
      this.setStatus(more ? "加载更多…" : "检索中…");
      const oldProg = this.plugin._kbVecProgress;
      this.plugin._kbVecProgress = (p) => { if (!this._closed && p && p.total) this.setStatus(`语义向量：embedding ${p.done}/${p.total}…`); };
      let res = null;
      try { res = await this.plugin.kbSearch(q, { ...this.selectedScope(), limit: this.limit, noSync: true }); }
      finally { this.plugin._kbVecProgress = oldProg; }
      if (this._closed) return;
      if (res && res.stats) { this.stats = res.stats; this.showStats(); }
      this.results = (res && res.results) || [];
      this.renderResults();
      const sem = res && res.semantic;
      let tail = "";
      if (sem && sem.ok === false) tail = `（语义检索不可用：${String(sem.error || "").slice(0, 44)}；已用关键词）`;
      else if (sem && sem.ok) tail = "（关键词 + 语义）";
      this.setStatus(this.results.length
        ? `找到 ${this.results.length} 条相关片段${tail}${this.results.length >= this.limit ? "（可点下方「显示更多」）" : ""}`
        : `没有找到相关片段：换个说法，或先「重建索引」${tail}`);
    } catch (e) {
      this.setStatus("检索失败：" + ((e && e.message) || e));
    } finally {
      this.filters.disabled = false;
      this.busy = false;
      this.searchBtn.disabled = false;
    }
  }

  async runAsk() {
    const q = String((this.input && this.input.value) || "").trim();
    if (!q) { try { this.input.focus(); } catch (e) { /* ignore */ } return; }
    if (this.answering || this.busy) return;
    if (!this.plugin.hasLlm || !this.plugin.hasLlm()) {
      this.setStatus("问模型需要先配置模型（设置 → 模型 API，或开启 magpie 路由）");
      return;
    }
    this.answering = true;
    this.askedQuery = q;
    this.askBtn.disabled = true;
    this.askBtn.textContent = "回答中…";
    if (this.answerEl) this.answerEl.empty();
    try { this.plugin._kbLastQuery = q; } catch (e) { /* ignore */ }
    try {
      await this.ensureIndex(false);
      if (this._closed) return;
      this.filters.disabled = true;
      this.setStatus("检索相关片段…");
      const oldProg = this.plugin._kbVecProgress;
      this.plugin._kbVecProgress = (p) => { if (!this._closed && p && p.total) this.setStatus(`语义向量：embedding ${p.done}/${p.total}…`); };
      let res = null;
      try { res = await this.plugin.kbAsk(q, { ...this.selectedScope(), onStatus: (t) => this.setStatus(t), noSync: true }); }
      finally { this.plugin._kbVecProgress = oldProg; }
      if (this._closed) return;
      if (res && res.stats) { this.stats = res.stats; this.showStats(); }
      this.results = (res && res.hits) || [];
      this.lastAnswer = res;
      this.renderAnswer(res);
      this.renderResults();
      this.setStatus(res && res.hits && res.hits.length ? `已基于 ${res.hits.length} 条片段回答` : "没有检索到相关资料");
    } catch (e) {
      this.renderAnswerError((e && e.message) || e);
      this.setStatus("回答失败");
    } finally {
      this.filters.disabled = false;
      this.answering = false;
      this.askBtn.disabled = false;
      this.askBtn.textContent = "问模型";
    }
  }

  renderAnswer(res) {
    const c = this.answerEl;
    if (!c) return;
    c.empty();
    if (!res || !res.answer) {
      c.createDiv({ cls: "vns-kb-answer-empty", text: "模型没有返回内容" });
      return;
    }
    const head = c.createDiv({ cls: "vns-kb-answer-head" });
    head.createSpan({ cls: "vns-kb-answer-q", text: "问：" + (res.query || this.askedQuery) });
    const acts = head.createDiv({ cls: "vns-kb-answer-acts" });
    const copyBtn = acts.createEl("button", { cls: "vns-btn is-ghost", text: "复制回答", attr: { type: "button" } });
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(res.answer);
        copyBtn.textContent = "已复制";
        setTimeout(() => { try { copyBtn.textContent = "复制回答"; } catch (e) { /* ignore */ } }, 1200);
      } catch (e) { vnsNotice("复制失败：" + ((e && e.message) || e), 5000); }
    };
    const insBtn = acts.createEl("button", { cls: "vns-btn is-ghost", text: "插入当前笔记", attr: { type: "button" } });
    insBtn.onclick = () => this.insertAnswer(res);
    const body = c.createDiv({ cls: "vns-kb-answer-body" });
    try { MarkdownRenderer.render(this.app, res.answer, body, "", this.plugin); }
    catch (e) { body.setText(res.answer); }
    const cites = c.createDiv({ cls: "vns-kb-cites" });
    cites.createDiv({ cls: "vns-kb-cites-head", text: "资料来源" });
    (res.hits || []).forEach((h, i) => this.appendSourceRow(cites, i + 1, h));
  }

  renderAnswerError(msg) {
    const c = this.answerEl;
    if (!c) return;
    c.empty();
    const box = c.createDiv({ cls: "vns-kb-answer-error", text: "回答失败：" + String(msg || "未知错误") });
    return box;
  }

  async insertAnswer(res) {
    try {
      await this.plugin.kbAppendToActiveNote(`### 问：${res.query || this.askedQuery}\n\n${res.answer}\n`);
      vnsNotice("已插入当前笔记", 4000);
    } catch (e) {
      vnsNotice("插入失败：" + ((e && e.message) || e), 6000);
    }
  }

  appendSourceRow(box, n, hit) {
    const row = box.createDiv({ cls: "vns-kb-source" });
    row.createSpan({ cls: "vns-kb-src-n", text: `[${n}]` });
    const main = row.createDiv({ cls: "vns-kb-src-main" });
    const title = main.createEl("button", { cls: "vns-kb-src-title", text: hit.title || hit.path || "未命名", attr: { type: "button" } });
    title.onclick = () => this.plugin.kbOpenHit(hit);
    const meta = [hit.platform, hit.author ? "@" + hit.author : "", hit.heading].filter(Boolean).join(" · ");
    if (meta) main.createSpan({ cls: "vns-kb-src-meta", text: meta });
    if (hit.ts != null && hit.url) {
      const play = row.createEl("button", { cls: "vns-kb-play", text: "▶ " + fmtTime(hit.ts), attr: { type: "button" } });
      setVnsTooltip(play, "在播放器里跳到这个时间");
      play.onclick = () => this.plugin.kbOpenHit(hit, { jump: true });
    }
  }

  renderResults() {
    const box = this.resultsEl;
    if (!box) return;
    box.empty();
    if (!this.results.length) return;
    box.createDiv({ cls: "vns-kb-results-head", text: `相关片段（${this.results.length}）` });
    for (const hit of this.results) this.renderHit(box, hit);
    if (this.results.length >= (this.limit || 12)) {
      const more = box.createEl("button", { cls: "vns-btn vns-kb-more", text: "显示更多（+12）", attr: { type: "button" } });
      more.onclick = () => { this.runSearch(true); };
    }
  }

  renderHit(box, hit) {
    const item = box.createDiv({ cls: "vns-kb-hit" });
    if (hit.kind === "transcript") item.addClass("is-transcript");
    const head = item.createDiv({ cls: "vns-kb-hit-head" });
    const title = head.createEl("button", { cls: "vns-kb-hit-title", text: hit.title || hit.path || "未命名", attr: { type: "button" } });
    title.onclick = () => this.plugin.kbOpenHit(hit);
    const bits = [];
    if (hit.platform) bits.push(hit.platform);
    if (hit.author) bits.push("@" + hit.author);
    if (hit.heading) bits.push(hit.heading);
    if (hit.path) bits.push(kbShortPath(hit.path));
    if (bits.length) head.createSpan({ cls: "vns-kb-hit-meta", text: bits.join(" · ") });
    const body = item.createDiv({ cls: "vns-kb-hit-body" });
    const snip = hit.snippet || { text: hit.text || "", marks: [] };
    let last = 0;
    for (const mark of snip.marks || []) {
      const s = Math.max(0, Number(mark[0]) || 0);
      const e = Math.min(snip.text.length, Number(mark[1]) || 0);
      if (s > last) body.appendText(snip.text.slice(last, s));
      if (e > s) body.createEl("mark", { text: snip.text.slice(s, e) });
      last = Math.max(last, e);
    }
    if (last < snip.text.length) body.appendText(snip.text.slice(last));
    const actions = item.createDiv({ cls: "vns-kb-hit-actions" });
    if (hit.path) {
      const open = actions.createEl("button", { cls: "vns-btn is-ghost", text: "打开笔记", attr: { type: "button" } });
      open.onclick = () => this.plugin.kbOpenHit(hit);
    } else if (hit.url) {
      const play = actions.createEl("button", { cls: "vns-btn is-ghost", text: "播放视频", attr: { type: "button" } });
      play.onclick = () => this.plugin.kbOpenHit(hit);
    }
    if (hit.ts != null && hit.url) {
      const play = actions.createEl("button", { cls: "vns-btn is-ghost", text: "▶ " + fmtTime(hit.ts) + " 播放", attr: { type: "button" } });
      play.onclick = () => this.plugin.kbOpenHit(hit, { jump: true });
    }
  }
}
