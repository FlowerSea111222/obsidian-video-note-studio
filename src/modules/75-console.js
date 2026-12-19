/* 任务控制台：右侧常驻面板，显示批量生成/单条生成的队列、进度、失败与日志 */

class VnsConsoleView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return "vns-console"; }
  getDisplayText() { return "任务控制台"; }
  getIcon() { return "activity"; }

  async onOpen() {
    if (!this.plugin._consoleViews) this.plugin._consoleViews = new Set();
    this.plugin._consoleViews.add(this);
    this.render();
  }

  async onClose() {
    if (this.plugin._consoleViews) this.plugin._consoleViews.delete(this);
  }

  /** 状态图标：排队/进行/完成/失败 */
  static stateText(state) {
    if (state === "done") return "完成";
    if (state === "error") return "失败";
    if (state === "running") return "进行中";
    if (state === "skipped") return "跳过";
    return "排队";
  }

  render() {
    const root = this.contentEl;
    if (!root) return;
    root.empty();
    root.addClass("vns-console");

    const job = this.plugin.jobState ? this.plugin.jobState() : null;
    const noteJobs = this.plugin.noteJobState ? this.plugin.noteJobState() : [];
    const activeNotes = noteJobs.filter((r) => r && r.state === "running");
    const head = root.createDiv({ cls: "vns-console-head" });
    const title = head.createDiv({ cls: "vns-console-title" });
    title.setText(job && !job.idle ? job.kind : "任务控制台");
    const openBtn = head.createEl("button", { cls: "vns-console-btn", text: "打开选片界面" });
    openBtn.onclick = () => { try { this.plugin.closeConsole(); this.plugin.openFavGallery(); } catch (e) { /* ignore */ } };

    // 单条视频笔记正在生成时（播放器 / 收藏夹 / 贴链接）也在控制台实时显示；
    // 批量任务运行时只额外显示正在跑的单条，避免把最近完成记录混进批量队列。
    if (activeNotes.length || (!job || job.idle)) this.renderNoteJobs(root, noteJobs);

    // P0：平台健康（有问题的平台排在最上面，带「去修复」）
    let healthRows = [];
    try { healthRows = this.plugin.health ? this.plugin.health.rows() : []; } catch (e) { healthRows = []; }
    if (healthRows.length) {
      const box = root.createDiv({ cls: "vns-health vns-console-health" });
      for (const r of healthRows) {
        const row = box.createDiv({ cls: "vns-health-row" });
        row.createSpan({ cls: "vns-health-dot" });
        row.createSpan({ cls: "vns-health-label", text: r.label });
        row.createSpan({ cls: "vns-health-title", text: r.title });
        row.createSpan({ cls: "vns-health-time", text: PlatformHealth.ago(r.at) });
        const btn = row.createEl("button", { cls: "vns-console-btn", text: "去修复" });
        btn.onclick = () => this.plugin.repairHealth(r.where);
      }
      const clear = box.createEl("button", { cls: "vns-console-btn", text: "已修好，清掉提示" });
      clear.onclick = () => {
        try { for (const r of healthRows) this.plugin.health.clear(r.platform); } catch (e) { /* ignore */ }
        this.render();
      };
    }

    if (!job || job.idle) {
      if (!noteJobs.length) {
        const empty = root.createDiv({ cls: "vns-console-empty" });
        empty.createDiv({ text: "现在没有任务在跑。" });
        empty.createDiv({ cls: "vns-console-hint", text: "在播放器或收藏夹里点「生成笔记」，这里会显示正在生成和最近的每一条进度。" });
      }
      this.renderRecent(root);
      return;
    }

    // ---- 概要 ----
    const elapsed = Math.max(0, Math.round(((job.endedAt || Date.now()) - job.startedAt) / 1000));
    const mins = Math.floor(elapsed / 60);
    const stats = root.createDiv({ cls: "vns-console-stats" });
    const stat = (label, value, tone) => {
      const box = stats.createDiv({ cls: "vns-console-stat" + (tone ? " is-" + tone : "") });
      box.createDiv({ cls: "vns-console-stat-value", text: String(value) });
      box.createDiv({ cls: "vns-console-stat-label", text: label });
    };
    stat("进度", job.total ? `${job.done + job.failed}/${job.total}` : `${job.done}`, "");
    stat("失败", job.failed, job.failed ? "bad" : "");
    stat("用时", mins ? `${mins}分${elapsed % 60}秒` : `${elapsed}秒`, "");
    stat("已花 token", job.tokens ? job.tokens.toLocaleString() : "—", "");

    const bar = root.createDiv({ cls: "vns-console-bar" });
    const fill = bar.createDiv({ cls: "vns-console-bar-fill" });
    const pct = job.total ? Math.min(100, Math.round(((job.done + job.failed) / job.total) * 100)) : 0;
    fill.style.width = pct + "%";
    if (job.failed) fill.addClass("is-bad");

    const actions = root.createDiv({ cls: "vns-console-actions" });
    if (job.running) {
      const stop = actions.createEl("button", { cls: "vns-console-btn", text: "停止" });
      stop.onclick = () => { this.plugin.cancelJob(); };
    }
    if (job.failed) {
      const retry = actions.createEl("button", { cls: "vns-console-btn mod-cta", text: `重试失败的 ${job.failed} 条` });
      retry.onclick = () => { this.plugin.consoleRetryFailed(); };
    }
    const clear = actions.createEl("button", { cls: "vns-console-btn", text: "清空" });
    clear.onclick = () => { this.plugin.clearJob(); };

    // ---- 队列 ----
    const list = root.createDiv({ cls: "vns-console-list" });
    for (const row of job.items) {
      const item = list.createDiv({ cls: "vns-console-item is-" + (row.state || "queued") });
      item.createDiv({ cls: "vns-console-item-title", text: row.title || row.id });
      const meta = item.createDiv({ cls: "vns-console-item-meta" });
      meta.createSpan({ text: VnsConsoleView.stateText(row.state) });
      if (row.stage && row.stage !== VnsConsoleView.stateText(row.state)) meta.createSpan({ text: " · " + row.stage });
      if (row.state === "error" && row.msg) {
        item.createDiv({ cls: "vns-console-item-err", text: row.msg });
      }
      if (row.path) {
        const open = item.createEl("a", { cls: "vns-console-link", text: "打开笔记" });
        open.onclick = (ev) => {
          ev.preventDefault();
          const f = this.app.vault.getAbstractFileByPath(row.path);
          if (f) this.app.workspace.getLeaf(false).openFile(f);
        };
      }
    }

    // ---- 日志 ----
    if (job.log && job.log.length) {
      const box = root.createDiv({ cls: "vns-console-log" });
      const pre = box.createEl("pre");
      pre.setText(job.log.slice(-60).join("\n"));
    }

    this.renderRecent(root);
  }

  renderNoteJobs(root, notes) {
    if (!notes || !notes.length) return;
    const active = notes.filter((r) => r && r.state === "running").length;
    const box = root.createDiv({ cls: "vns-console-live" });
    box.createDiv({ cls: "vns-console-sub", text: active ? `正在生成的视频笔记（${active}）` : "视频笔记生成记录" });
    const list = box.createDiv({ cls: "vns-console-list" });
    for (const row of notes) {
      const item = list.createDiv({ cls: "vns-console-item is-" + (row.state || "running") });
      item.createDiv({ cls: "vns-console-item-title", text: row.title || "视频笔记" });
      const meta = item.createDiv({ cls: "vns-console-item-meta" });
      meta.createSpan({ text: VnsConsoleView.stateText(row.state) });
      if (row.stage && row.stage !== VnsConsoleView.stateText(row.state)) meta.createSpan({ text: " · " + row.stage });
      if (row.source) meta.createSpan({ text: " · " + row.source });
      if (row.state === "error" && row.msg) item.createDiv({ cls: "vns-console-item-err", text: row.msg });
      if (row.path) {
        const open = item.createEl("a", { cls: "vns-console-link", text: "打开笔记" });
        open.onclick = (ev) => {
          ev.preventDefault();
          const f = this.app.vault.getAbstractFileByPath(row.path);
          if (f) this.app.workspace.getLeaf(false).openFile(f);
        };
      }
    }
  }

  renderRecent(root) {
    const notes = this.plugin.recentFavNotes ? this.plugin.recentFavNotes(6) : [];
    if (!notes.length) return;
    const box = root.createDiv({ cls: "vns-console-recent" });
    box.createDiv({ cls: "vns-console-sub", text: "最近生成" });
    for (const n of notes) {
      const row = box.createDiv({ cls: "vns-console-recent-row" });
      const a = row.createEl("a", { text: n.name });
      a.onclick = (ev) => {
        ev.preventDefault();
        const f = this.app.vault.getAbstractFileByPath(n.path);
        if (f) this.app.workspace.getLeaf(false).openFile(f);
      };
    }
  }
}
