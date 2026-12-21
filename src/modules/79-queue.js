/* ============================ 跨收藏夹统一队列（1.9.22） ============================
 * 把「抖音收藏缓存 + B站收藏夹」里还没生成笔记的条目排成一条队列：串行、每条之间限速，
 * 每条状态落盘 .vns/batch-queue.json —— 暂停 / 关掉 Obsidian 后还能「继续」，失败的可以重试。
 * ========================================================================== */

class VnsQueueModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.items = [];
    this.selected = new Set();
    this.rowByKey = new Map();
    this.notes = [];
    this.errors = [];
    this.loading = false;
    this.lastState = null;
    this._timer = null;
    this._closed = false;
  }

  async onOpen() {
    this._closed = false;
    try { this.modalEl.addClass("vns-q-modal"); } catch (e) { /* ignore */ }
    try { this.titleEl.setText("批量队列"); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-q");

    const head = c.createDiv({ cls: "vns-q-head" });
    const titles = head.createDiv({ cls: "vns-q-titles" });
    titles.createEl("h3", { text: "跨收藏夹统一队列" });
    titles.createDiv({ cls: "vns-q-sub", text: "抖音 + B站收藏里的视频排成一条队列，串行限速生成笔记；暂停或重启后可继续" });
    this.statsEl = head.createSpan({ cls: "vns-q-stats" });

    this.bannerEl = c.createDiv({ cls: "vns-q-banner" });

    const bar = c.createDiv({ cls: "vns-q-bar" });
    this.modeSel = bar.createEl("select", { cls: "dropdown", attr: { "aria-label": "抖音条目的生成模式" } });
    this.modeSel.createEl("option", { text: "轻量（文案 + 本地转录）", attr: { value: "light" } });
    this.modeSel.createEl("option", { text: "重量（下载 + 转录）", attr: { value: "heavy" } });
    this.modeSel.value = "light";
    this.modeSel.onchange = () => { /* 启动时读取 */ };
    const selAll = bar.createEl("button", { cls: "vns-btn", text: "全选未生成", attr: { type: "button" } });
    selAll.onclick = () => { for (const it of this.items) if (!it.done) this.selected.add(it.key); this.renderList(); };
    const clearBtn = bar.createEl("button", { cls: "vns-btn", text: "清空", attr: { type: "button" } });
    clearBtn.onclick = () => { this.selected.clear(); this.renderList(); };
    const refreshBtn = bar.createEl("button", { cls: "vns-btn", text: "刷新列表", attr: { type: "button" } });
    refreshBtn.onclick = () => { this.loadSources(true).catch(() => {}); };

    this.statusEl = c.createDiv({ cls: "vns-q-status", text: "准备中…" });
    this.listEl = c.createDiv({ cls: "vns-q-list" });

    const foot = c.createDiv({ cls: "vns-q-foot" });
    this.startBtn = foot.createEl("button", { cls: "vns-btn is-accent", text: "开始队列", attr: { type: "button" } });
    this.pauseBtn = foot.createEl("button", { cls: "vns-btn", text: "暂停", attr: { type: "button" } });
    this.pauseBtn.disabled = true;
    this.startBtn.onclick = () => this.startNew();
    this.pauseBtn.onclick = () => {
      if (this.plugin.queuePause()) this.setStatus("已请求暂停：当前这条跑完后停下（未完成的可稍后继续）");
    };

    const onChange = (state) => { if (!this._closed) this.onQueueChange(state); };
    this._onChange = onChange;
    this.plugin._queueOnChange = onChange;

    // 打开时先看有没有上次没跑完的队列
    try { this.lastState = await this.plugin.loadQueueState(); } catch (e) { this.lastState = null; }
    this.renderBanner();
    this.updateLiveUI();
    this._timer = setInterval(() => { if (!this._closed) this.updateLiveUI(); }, 900);
    await this.loadSources(false);
    // 默认主动开始：读完收藏夹列表后不再干等（有上次未完成 → 自动继续；否则自动开始所有未生成条目）
    if (this._closed) return;
    const snap = this.plugin.queueSnapshot();
    if (snap.running) { this.setStatus("队列正在运行中…"); return; }
    const st = this.lastState;
    const pending = st && st.items ? queueResumable(st.items) : [];
    if (pending.length) {
      this.setStatus(`自动继续上次队列（${pending.length} 条未完成）…`);
      this._autoTimer = setTimeout(() => {
        if (this._closed) return;
        this.plugin.queueResume({}).catch((e) => this.setStatus("继续失败：" + ((e && e.message) || e)));
      }, 800);
    } else if (this.selected.size) {
      this.setStatus(`自动开始队列：${this.selected.size} 条未生成（间隔 ${this.plugin.settings.queueDelaySec || 2} 秒）…`);
      this._autoTimer = setTimeout(() => { if (!this._closed) this.startNew(); }, 800);
    }
  }

  onClose() {
    this._closed = true;
    if (this._autoTimer) { clearTimeout(this._autoTimer); this._autoTimer = null; }
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    if (this.plugin._queueOnChange === this._onChange) this.plugin._queueOnChange = null;
    this.rowByKey.clear();
    this.contentEl.empty();
  }

  setStatus(text) {
    if (this._closed || !this.statusEl) return;
    this.statusEl.setText(String(text || ""));
  }

  async loadSources(force) {
    if (this.loading) return;
    this.loading = true;
    try {
      if (this.listEl) this.listEl.empty();
      this.rowByKey.clear();
      this.setStatus(force ? "正在刷新收藏夹列表…" : "正在读取收藏夹：抖音读本地缓存，B站登录后联网取…");
      let src = null;
      try {
        src = await this.plugin.collectQueueSources({
          forceBili: !!force,
          onProgress: (t) => { if (!this._closed) this.setStatus(String(t || "")); },
        });
      } catch (e) { src = { douyin: [], bili: [], notes: [], errors: ["读取失败：" + ((e && e.message) || e)] }; }
      if (this._closed) return;
      this.items = [].concat(src.douyin || [], src.bili || []);
      this.notes = src.notes || [];
      this.errors = src.errors || [];
      // 默认勾选所有「还没生成笔记」的
      this.selected = new Set(this.items.filter((it) => !it.done).map((it) => it.key));
      this.renderList();
      this.updateLiveUI();
      const msg = [];
      if (this.errors.length) msg.push("注意：" + this.errors[0]);
      else if (this.notes.length) msg.push(this.notes.join("；"));
      const undone = this.items.filter((it) => !it.done).length;
      this.setStatus((msg.length ? msg.join(" ｜ ") + " ｜ " : "") + `共 ${this.items.length} 条，未生成 ${undone} 条`);
    } finally {
      this.loading = false;
    }
  }

  renderList() {
    const box = this.listEl;
    if (!box) return;
    box.empty();
    this.rowByKey.clear();
    if (!this.items.length) {
      box.createDiv({ cls: "vns-q-empty", text: "列表是空的：先在「我的收藏」里打开一次收藏夹（会缓存），或登录 B站 后刷新" });
      return;
    }
    const stateMap = new Map();
    const st = this.liveState();
    if (st && st.items) for (const x of st.items) stateMap.set(x.key, x);
    for (const it of this.items) {
      const row = box.createDiv({ cls: "vns-q-row" });
      const cb = row.createEl("input", { attr: { type: "checkbox", "aria-label": "选中 " + (it.title || it.id) } });
      cb.checked = this.selected.has(it.key);
      cb.onchange = () => { if (cb.checked) this.selected.add(it.key); else this.selected.delete(it.key); this.updateLiveUI(); };
      const main = row.createDiv({ cls: "vns-q-row-main" });
      const line = main.createDiv({ cls: "vns-q-row-line" });
      line.createSpan({ cls: "vns-q-badge " + (it.platform === "bili" ? "is-bili" : "is-dy"), text: it.platform === "bili" ? "B站" : "抖音" });
      line.createSpan({ cls: "vns-q-title", text: it.title || it.id, });
      if (it.done) line.createSpan({ cls: "vns-q-tag is-done", text: "已生成" });
      if (it.folder) main.createDiv({ cls: "vns-q-folder", text: "收藏夹：" + it.folder });
      const live = stateMap.get(it.key);
      const stateEl = row.createSpan({ cls: "vns-q-state", text: live ? this.stateText(live) : (it.done ? "已生成" : "") });
      this.rowByKey.set(it.key, { row, stateEl, cb });
    }
  }

  stateText(x) {
    if (!x) return "";
    if (x.state === "done") return "完成" + (x.path ? "：" + kbShortPath(x.path) : "");
    if (x.state === "error") return "失败：" + String(x.msg || "").slice(0, 30);
    if (x.state === "running") return "处理中…";
    return "";
  }

  liveState() {
    const snap = this.plugin.queueSnapshot();
    return (snap && snap.state) || this.lastState || null;
  }

  onQueueChange(state) {
    this.lastState = state || null;
    this.renderBanner();
    this.updateLiveUI();
  }

  updateLiveUI() {
    if (this._closed) return;
    const snap = this.plugin.queueSnapshot();
    const st = this.liveState();
    const stats = st && st.items ? queueStats(st.items) : null;
    if (this.statsEl) {
      if (snap.running) this.statsEl.setText(`队列运行中：完成 ${stats.done}/${stats.total}${stats.error ? ` · 失败 ${stats.error}` : ""}${stats.pending ? ` · 待处理 ${stats.pending}` : ""}`);
      else if (stats && stats.total) this.statsEl.setText(`上次队列：完成 ${stats.done}/${stats.total}${stats.pending ? ` · 待继续 ${stats.pending}` : ""}${stats.error ? ` · 失败 ${stats.error}` : ""}`);
      else this.statsEl.setText("没有进行中的队列");
    }
    if (this.startBtn) {
      this.startBtn.textContent = this.selected.size ? `开始队列（已选 ${this.selected.size}）` : "开始队列";
      this.startBtn.disabled = !!snap.running || !this.selected.size;
    }
    if (this.pauseBtn) {
      this.pauseBtn.disabled = !snap.running || snap.paused;
      this.pauseBtn.textContent = snap.paused ? "暂停中…" : "暂停";
    }
    if (st && st.items) {
      for (const x of st.items) {
        const r = this.rowByKey.get(x.key);
        if (!r) continue;
        r.row.toggleClass("is-running", x.state === "running");
        r.row.toggleClass("is-done", x.state === "done");
        r.row.toggleClass("is-error", x.state === "error");
        r.stateEl.textContent = this.stateText(x);
      }
    }
  }

  renderBanner() {
    const box = this.bannerEl;
    if (!box) return;
    box.empty();
    const snap = this.plugin.queueSnapshot();
    if (snap.running) return;  // 正在跑就不必提示续跑
    const st = this.lastState;
    if (!st || !st.items || !st.items.length) return;
    const pending = queueResumable(st.items);
    const errors = queueRetryable(st.items);
    if (!pending.length && !errors.length) return;
    box.addClass("is-on");
    box.createSpan({ cls: "vns-q-banner-text", text: `上次队列还剩 ${pending.length} 条未完成${errors.length ? `、${errors.length} 条失败` : ""}` });
    const acts = box.createDiv({ cls: "vns-q-banner-acts" });
    if (pending.length) {
      const b = acts.createEl("button", { cls: "vns-btn is-accent", text: `继续队列（${pending.length}）`, attr: { type: "button" } });
      b.onclick = () => { this.setStatus("继续上次队列…"); this.plugin.queueResume({}).catch((e) => this.setStatus("继续失败：" + ((e && e.message) || e))); };
    }
    if (errors.length) {
      const b = acts.createEl("button", { cls: "vns-btn", text: `重试失败（${errors.length}）`, attr: { type: "button" } });
      b.onclick = () => { this.setStatus("重试失败的条目…"); this.plugin.queueResume({ retryErrors: true }).catch((e) => this.setStatus("重试失败：" + ((e && e.message) || e))); };
    }
    const d = acts.createEl("button", { cls: "vns-btn is-ghost", text: "丢弃记录", attr: { type: "button" } });
    d.onclick = () => { this.plugin.queueDiscard().then(() => { this.lastState = { v: 1, updated: 0, mode: "light", items: [] }; this.renderBanner(); this.updateLiveUI(); this.setStatus("已丢弃上次队列记录"); }).catch(() => {}); };
  }

  startNew() {
    const snap = this.plugin.queueSnapshot();
    if (snap.running) { this.setStatus("队列还在运行中"); return; }
    const picked = this.items.filter((it) => this.selected.has(it.key) && !it.done);
    if (!picked.length) { this.setStatus("没有可开始的条目：勾选「未生成」的视频，或先点「全选未生成」"); return; }
    const mode = this.modeSel ? (this.modeSel.value === "heavy" ? "heavy" : "light") : "light";
    const list = picked.map((it) => ({ key: it.key, platform: it.platform, id: it.id, title: it.title, folder: it.folder, item: it.item }));
    this.setStatus(`开始队列：${list.length} 条（间隔 ${this.plugin.settings.queueDelaySec || 2} 秒）`);
    this.plugin.queueStart(list, mode, {}).catch((e) => this.setStatus("队列失败：" + ((e && e.message) || e)));
  }
}
