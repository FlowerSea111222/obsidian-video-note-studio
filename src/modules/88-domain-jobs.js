/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：任务状态 / 任务中心（控制台）。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsJobDomain = {
  /** 当前任务状态；没有任务时返回 { idle: true } */
  jobState() {
    return this._job || { idle: true };
  },

  /* ---- 单条视频笔记的生成进度：任务控制台实时显示（批量任务走 _job，互不覆盖） ---- */
  noteJobStart(id, title, stage, source) {
    if (!this._noteJobs) this._noteJobs = new Map();
    const key = String(id || "") || `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this._noteJobs.set(key, {
      id: key,
      title: String(title || "视频笔记"),
      state: "running",
      stage: String(stage || "准备中"),
      source: String(source || ""),
      msg: "",
      path: "",
      startedAt: Date.now(),
      endedAt: 0,
    });
    this.refreshConsole();
    return key;
  },

  noteJobUpdate(id, patch) {
    const row = this._noteJobs && this._noteJobs.get(String(id || ""));
    if (!row || !patch) return;
    Object.assign(row, patch);
    this.refreshConsole();
  },

  noteJobFinish(id, patch) {
    const row = this._noteJobs && this._noteJobs.get(String(id || ""));
    if (!row) return;
    const p = patch || {};
    Object.assign(row, p);
    row.state = p.state === "error" ? "error" : "done";
    row.endedAt = Date.now();
    if (!p.stage) row.stage = row.state === "done" ? "完成" : "失败";
    this.refreshConsole();
  },

  noteJobState() {
    if (!this._noteJobs) this._noteJobs = new Map();
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const [k, r] of this._noteJobs) {
      if (!r || (r.state !== "running" && (r.endedAt || r.startedAt || 0) < cutoff)) this._noteJobs.delete(k);
    }
    const rows = Array.from(this._noteJobs.values());
    rows.sort((a, b) => {
      const ar = a.state === "running" ? 0 : 1;
      const br = b.state === "running" ? 0 : 1;
      if (ar !== br) return ar - br;
      return ar === 0 ? (a.startedAt || 0) - (b.startedAt || 0) : (b.endedAt || 0) - (a.endedAt || 0);
    });
    return rows;
  },

  /** 开一个任务。list 传收藏条目数组（可以是快照），names 传标题列表 */
  jobStart(opts) {
    const o = opts || {};
    const list = Array.isArray(o.list) ? o.list : [];
    this._job = {
      id: "job-" + Date.now(),
      kind: o.kind || "批量生成",
      total: o.total != null ? Number(o.total) : list.length,
      done: 0,
      failed: 0,
      tokens: 0,
      running: true,
      startedAt: Date.now(),
      endedAt: 0,
      cancelled: false,
      mode: o.mode || "",
      items: list.map((it, i) => ({
        id: String((it && (it.id || it.bvid || it.aid || it.key)) || ""),
        title: (o.names && o.names[i]) || (it && (it.title || it.desc)) || "",
        state: "queued",
        stage: "",
        msg: "",
        path: "",
        item: it,
      })),
      log: [],
    };
    this.jobLog(`${this._job.kind}开始，共 ${this._job.total} 条`);
    this.refreshConsole();
    try {
      this.setStatusBar(`${this._job.kind}：0/${this._job.total} · 点这里看进度`, () => this.openConsole());
    } catch (e) { /* 状态栏可能还没建好 */ }
    return this._job;
  },

  jobUpdate(id, patch) {
    const j = this._job;
    if (!j || !patch) return;
    const row = j.items.find((x) => x.id === String(id));
    if (row) {
      const before = row.state;
      Object.assign(row, patch);
      if (patch.state === "done" && before !== "done") j.done += 1;
      if (patch.state === "error" && before !== "error") j.failed += 1;
    }
    this.refreshConsole();
  },

  jobLog(text) {
    const j = this._job;
    if (!j) return;
    const t = new Date();
    const hh = String(t.getHours()).padStart(2, "0");
    const mm = String(t.getMinutes()).padStart(2, "0");
    const ss = String(t.getSeconds()).padStart(2, "0");
    j.log.push(`[${hh}:${mm}:${ss}] ${text}`);
    if (j.log.length > 300) j.log.splice(0, j.log.length - 300);
    this.refreshConsole();
  },

  jobEnd(extra) {
    const j = this._job;
    if (!j) return;
    j.running = false;
    j.endedAt = Date.now();
    if (extra && typeof extra.tokens === "number") j.tokens = extra.tokens;
    this.jobLog(`结束：成功 ${j.done} 篇${j.failed ? `，失败 ${j.failed} 篇` : ""}`);
    this.refreshConsole();
    try {
      this.setStatusBar(`${j.kind}：完成 ${j.done}${j.failed ? `/失败 ${j.failed}` : ""} · 点这里看详情`, () => this.openConsole());
    } catch (e) { /* ignore */ }
  },

  cancelJob() {
    const j = this._job;
    if (!j) return;
    j.cancelled = true;
    if (this._queueRun) this._queueRun.cancelled = true;
    if (this._galleryModal) this._galleryModal.cancelled = true;
    if (this._biliFavModal) this._biliFavModal.cancelled = true;
    this.jobLog("收到停止请求");
  },

  clearJob() {
    this._job = null;
    if (this._noteJobs) {
      for (const [k, r] of this._noteJobs) if (!r || r.state !== "running") this._noteJobs.delete(k);
    }
    this.refreshConsole();
  },

  refreshConsole() {
    const set = this._taskCenterModals;
    if (!set) return;
    for (const v of Array.from(set)) {
      try { if (v && !v._closed && v.render) v.render(); } catch (e) { /* 弹窗可能已关闭 */ }
    }
  },

  /** 打开任务中心（任务进度/失败清单弹窗） */
  async openConsole() {
    return this.openTaskCenter("tasks");
  },

  closeConsole() {
    if (this._taskCenterModal) { try { this._taskCenterModal.close(); } catch (e) { /* ignore */ } }
  },

  /** 控制台的「重试失败的 N 条」：用快照重跑 */
  async consoleRetryFailed() {
    const j = this._job;
    if (!j || j.running) return;
    const rows = j.items.filter((x) => x.state === "error" && x.item);
    if (!rows.length) return;
    j.running = true;
    j.cancelled = false;
    j.failed = 0;
    j.endedAt = 0;
    for (const r of rows) { r.state = "queued"; r.stage = ""; r.msg = ""; }
    this.jobLog(`重试失败的 ${rows.length} 条`);
    for (const r of rows) {
      if (j.cancelled) break;
      this.jobUpdate(r.id, { state: "running", stage: "重新生成" });
      try {
        const isBili = !!(r.item && (r.item.__vnsBili || r.item.bvid));
        if (isBili) {
          const file = await this.biliFavNote(r.item, r.item.__folder || "未分类", { force: true });
          const path = (file && file.path) || "";
          if (path) {
            this.jobUpdate(r.id, { state: "done", stage: "完成", path });
            const bm = this._biliFavModal;
            if (bm) {
              if (r.item.bvid) bm.done[r.item.bvid] = { p: path, at: Date.now() };
              try { if (typeof bm.refreshCardDone === "function") bm.refreshCardDone(r.item.bvid); } catch (e) { /* ignore */ }
              try { if (typeof bm.updateSelInfo === "function") bm.updateSelInfo(); } catch (e) { /* ignore */ }
            }
          } else {
            this.jobUpdate(r.id, { state: "error", stage: "", msg: "没有生成笔记（没有文案或抓取失败）" });
          }
        } else {
          const path = await this.importFavItem(r.item, j.mode || "light", { summarize: this.settings.autoSummarize });
          if (path) {
            this.jobUpdate(r.id, { state: "done", stage: "完成", path });
            if (this._galleryModal && this._galleryModal.index) {
              this._galleryModal.index[r.id] = path;
              try { await this.saveFavIndex(this._galleryModal.index); } catch (e) { /* ignore */ }
            }
          } else {
            this.jobUpdate(r.id, { state: "error", stage: "", msg: "没有生成笔记（没有文案或抓取失败）" });
          }
        }
      } catch (e) {
        this.jobUpdate(r.id, { state: "error", stage: "", msg: (e && e.message) || String(e) });
      }
    }
    this.jobEnd();
  }
};
