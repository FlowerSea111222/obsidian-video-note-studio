/* 领域方法拆分（从 src/modules/70-player-favs.js 的 VideoPlayerView 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：截帧 / 生成笔记 / Canvas。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsPlayerNoteDomain = {
  async captureTimestamp() {
    if (!this.link) { vnsNotice("先加载一个视频"); return; }
    const link = this.link;
    const current = this.currentTime();
    const fullscreen = this.stage?.ownerDocument.fullscreenElement;
    const stamp = await this.plugin.askTime(current, this.currentDuration(), fullscreen);
    if (!stamp) return;
    const t = stamp.time;
    const url = tsLink(link, t, "inapp");
    const line = `- [${fmtTime(t)}](${url}) ${stamp.description}`;
    await this.plugin.insertIntoActiveNote(line, link);
    this.plugin.recordHabit("timestamp");
    vnsNotice(`已插入时间戳 ${fmtTime(t)}`);
  },

  noteJobKey(url = this.link?.url || this.urlInput?.value) {
    return canonicalUrl(extractUrl(url));
  },

  /** 同一分集只运行一个生成任务，切集后各自更新状态。 */
  async _runNoteJob(title, run, url) {
    const key = this.noteJobKey(url);
    if (this.noteJobs.has(key)) return;
    const job = { sharedCost: this.noteJobs.size > 0 };
    for (const active of this.noteJobs.values()) active.sharedCost = true;
    this.noteJobs.set(key, job);
    const isCurrent = () => this.noteJobKey() === key;
    const startedAt = Date.now();
    const tot0 = JSON.parse(JSON.stringify((this.plugin.settings.tokenUsage || {}).total || {}));
    // 任务控制台（右侧边栏）实时显示当前这条视频笔记的生成进度
    const liveId = `player:${key}`;
    const videoTitle = (this.link && (this.link.title || this.link.id)) || (this.urlInput && this.urlInput.value) || extractUrl(url) || url || "";
    this.plugin.noteJobStart(liveId, `${title}：${String(videoTitle).slice(0, 80)}`, "准备中", "播放器");
    let liveDone = false;
    const finishLive = (patch) => {
      if (liveDone) return;
      liveDone = true;
      try { this.plugin.noteJobFinish(liveId, patch); } catch (e) { /* ignore */ }
    };
    this.updateNoteBtn();
    this.beginProgress(title);
    this._statusNoteJob = job;
    this.plugin.setStatusBar(`${title}中…（可切到别的笔记，进度在底部状态栏）`, () => {
      try { this.app.workspace.revealLeaf(this.leaf); } catch (e) { /* ignore */ }
    });
    try {
      const file = await run((ev) => {
        const stage = (ev && (ev.stage || ev.message)) || "处理中";
        const pct = ev && ev.total ? ` ${Math.min(100, Math.round(((ev.done || 0) * 100) / ev.total))}%` : "";
        try { this.plugin.noteJobUpdate(liveId, { stage: stage + pct }); } catch (e) { /* ignore */ }
        if (isCurrent()) {
          if (!this._prog) this.beginProgress(title);
          this.updateProgress(ev);
        }
        if (this._statusNoteJob !== job) return;
        this.plugin.setStatusBar(`${title}中 · ${stage}${pct}`);
      });
      if (file?.path) {
        finishLive({ state: "done", stage: "完成", path: file.path });
        if (isCurrent()) {
          this.notePath = file.path;
          this.endProgress(`笔记生成好了：${file.path}`);
        }
        await this.plugin.stampNoteCost(file.path, startedAt, job.sharedCost ? null : tot0);
        vnsNotice(`笔记生成好了：${file.path}\n（本次用时写在笔记底部）`, 7000);
      } else {
        finishLive({ state: "error", msg: "没有生成笔记" });
        if (isCurrent()) {
          this.endProgress(file
            ? `已有笔记：${this.notePath || ""}`
            : "没能生成笔记：先确认链接能打开、抖音已登录，再试一次");
        }
      }
    } catch (e) {
      const msg = (e && e.message) || String(e);
      finishLive({ state: "error", msg });
      if (isCurrent()) this.endProgress(`${title}没成：${msg}`);
      vnsNotice(`${title}没成：${msg}\n下一步：点底部状态栏回到播放器重试，或者把模式切成「轻量」再试一次。`, 12000);
    } finally {
      if (!liveDone) finishLive({ state: "error", msg: "生成中断" });
      this.noteJobs.delete(key);
      this.updateNoteBtn();
      if (this._statusNoteJob === job) {
        this._statusNoteJob = null;
        this.plugin.setStatusBar("");
      }
    }
  },

  /** 转录 / AI 笔记（默认那条路）。已有笔记时按钮变成「重新生成笔记」，走原地更新 */
  async runGenerateNote() {
    const link = this.link;
    const url = link ? link.url : this.urlInput && this.urlInput.value;
    if (!url || !String(url).trim()) { vnsNotice("先加载一个视频，或粘贴一个链接", 5000); return; }
    const existing = this.notePath || (this.link ? this.plugin.lookupNote(url) : "");
    const force = !!existing;
    if (force) vnsNotice("已有笔记：这次只更新自动区段，你手写的内容会保留", 6000);
    return this._runNoteJob(force ? "重新生成笔记" : "生成笔记", (onProgress) =>
      this.plugin.generateNoteAuto(link, url, this, onProgress, force ? { force: true } : null), url);
  },

  /** 读画面文字：没有音轨 / 转录失败的视频，用关键帧 + 本地 OCR（0 token） */
  async runVisualNote() {
    if (!this.link) { vnsNotice("先加载一个视频", 5000); return; }
    return this._runNoteJob("读画面文字", (onProgress) =>
      this.plugin.generateVisualNote(this.link, { player: this, onProgress }));
  },

  /** 字幕转写：画面里烧着字幕的视频，逐帧抄字幕 → 伪逐字稿 → 笔记 */
  async runSubtitleNote() {
    if (!this.link) { vnsNotice("先加载一个视频", 5000); return; }
    return this._runNoteJob("字幕转写", (onProgress) =>
      this.plugin.generateSubtitleNote(this.link, { player: this, onProgress }));
  },

  /** 截当前帧存成库内图片，带时间戳写进绑定笔记（图表/公式/画面很难用文字记） */
  async captureFrame() {
    if (!this.link) { vnsNotice("先加载一个视频"); return; }
    if (!this.videoEl || !this.videoEl.videoWidth) { vnsNotice("只有原生播放器里的视频能截帧（B站原页/嵌入页不行）", 6000); return; }
    const t = this.currentTime();
    try {
      const canvas = document.createElement("canvas");
      canvas.width = this.videoEl.videoWidth;
      canvas.height = this.videoEl.videoHeight;
      canvas.getContext("2d").drawImage(this.videoEl, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/png");
      const path = await this.plugin.saveFrameImage(this.link, t, dataUrl);
      const url = tsLink(this.link, t, "inapp");
      const line = `![[${path}]]\n- [${fmtTime(t)}](${url}) 截图`;
      await this.plugin.insertIntoActiveNote(line, this.link);
      this.plugin.recordHabit("frame");
      vnsNotice(`已插入截图 ${fmtTime(t)} → ${path}`, 5000);
    } catch (e) {
      vnsNotice(`截帧失败：${(e && e.message) || e}`, 8000);
    }
  },

  async generateCanvas() {
    const raw = this.link ? this.link.url : String(this.urlInput.value || "").trim();
    if (!raw) { vnsNotice("先加载视频或粘贴链接"); return; }
    this.setStatus("生成 Canvas…");
    try {
      const boundPath = this.notePath || (this.link && this.plugin.lookupNote(this.link.url));
      let file = boundPath ? this.app.vault.getAbstractFileByPath(normalizePath(boundPath)) : null;
      if (!(file instanceof TFile)) file = await this.plugin.importLink(raw, { player: this });
      if (!(file instanceof TFile)) throw new Error("没有可用于拆解的笔记");
      const canvasPath = await this.plugin.ensureNoteCanvas(file, raw);
      const canvasFile = this.app.vault.getAbstractFileByPath(normalizePath(canvasPath));
      if (canvasFile instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(canvasFile);
      this.setStatus("Canvas 已生成");
    } catch (e) {
      this.setStatus("Canvas 生成失败");
      this.plugin.fail(e);
    }
  }
};
