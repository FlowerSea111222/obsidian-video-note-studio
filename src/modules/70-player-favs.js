/* 播放器视图 + 收藏中心 + B 站收藏夹弹窗（纯搬迁） */

class VideoPlayerView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.link = null;
    this.notePath = null;
    this.noteJobs = new Map();
    this.videoEl = null;
    this.iframeEl = null;
    this.webviewEl = null;
    this.webviewWarnEl = null;
    this.lastKnownTime = 0;
    this.timer = null;
    this.onMessage = this.onMessage.bind(this);
  }

  getViewType() { return VIEW_TYPE_PLAYER; }
  getDisplayText() { return this.link ? (this.link.title || this.link.url) : "Video Note Studio"; }
  getIcon() { return "play-circle"; }

  async onOpen() {
    this.registerDomEvent(window, "message", this.onMessage);
    // 长按快进/快退松手要恢复：keyup / blur 挂在播放器所在窗口（弹出窗口里全局 window 是主窗口的，收不到）
    const hostDoc = (this.containerEl && this.containerEl.ownerDocument) || document;
    const hostWin = (hostDoc && hostDoc.defaultView) || (this.containerEl && this.containerEl.win) || window;
    this.registerDomEvent(hostWin, "keyup", (ev) => { if (this._keyCtl) this._keyCtl.onKeyUp(ev); });
    this.registerDomEvent(hostWin, "blur", () => { if (this._keyCtl) this._keyCtl.cancel(); });
    this.render();
    const pending = this.plugin.pendingUrl;
    if (pending) { this.plugin.pendingUrl = null; await this.load(pending); }
  }

  async onClose() {
    this.destroyPlayerChrome();
    this.destroyWebviewControls();
    this.hideQualityMenu();
    if (this.webviewEl) { try { this.webviewEl.remove(); } catch (e) { /* ignore */ } this.webviewEl = null; }
  }

  onMessage(ev) {
    try {
      const data = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
      if (data && data.info && typeof data.info.currentTime === "number") {
        this.lastKnownTime = data.info.currentTime;
        this.updateClock();
      }
    } catch (e) { /* 非 JSON 消息忽略 */ }
  }

  render() {
    const root = this.contentEl;
    root.empty();
    root.addClass("vns-root");
    // 给外层 .workspace-leaf-content 打标记：样式里不用 :has(.vns-root) 选择器
    // （Obsidian 样式检查警告 :has 选择器有性能问题），改用这个类收紧 view-header 行距。
    try {
      const hostLeaf = this.containerEl && this.containerEl.closest ? this.containerEl.closest(".workspace-leaf-content") : null;
      if (hostLeaf) hostLeaf.classList.add("vns-view-host");
    } catch (e) { /* ignore */ }

    const toolbar = root.createDiv({ cls: "vns-toolbar" });
    const btn = (parent, label, fn, cls, icon) => {
      const b = vnsButton(parent, label, cls, icon);
      b.addEventListener("click", fn);
      return b;
    };

    // 来源：只放与输入有关的控件
    const inputRow = toolbar.createDiv({ cls: "vns-input-row" });
    this.urlInput = inputRow.createEl("input", {
      cls: "vns-url", type: "text",
      placeholder: "粘贴视频 / 网页链接，或选择本地文件…",
    });
    this.urlInput.addEventListener("keydown", (e) => { if (e.key === "Enter") this.load(this.urlInput.value); });
    const sourceBtns = inputRow.createDiv({ cls: "vns-btn-group" });
    btn(sourceBtns, "播放", () => this.load(this.urlInput.value), "is-accent", "play");
    btn(sourceBtns, "本地", () => this.plugin.pickLocalVideo((sel) => this.loadLocalPicked(sel)), "", "folder-open");
    // 清除：纯图标按钮，用原生 .clickable-icon（透明底 + 悬停高亮）
    const clearBtn = sourceBtns.createEl("button", { cls: "clickable-icon" });
    clearBtn.setAttribute("aria-label", "清除");
    clearBtn.title = "清除当前视频";
    setCtlIcon(clearBtn, "x");
    clearBtn.addEventListener("click", () => this.clearAll());

    // 播放器（紧贴输入区下方，尽量上移）——视频标题等信息改为贴在播放器下方，不再单独占一行
    this.stageWrap = root.createDiv({ cls: "vns-stage-wrap" });
    this.stage = this.stageWrap.createDiv({ cls: "vns-stage" });
    this.showEmpty("粘贴链接或选择本地视频开始");

    // ─── 播放器下方：操作按钮行 ───
    this.actionBar = root.createDiv({ cls: "vns-actionbar" });
    const actionBtn = (label, fn, cls, icon) => {
      const b = vnsButton(this.actionBar, label, cls, icon);
      b.addEventListener("click", fn);
      return b;
    };
    actionBtn("打时间戳", () => this.captureTimestamp(), "is-accent", "timer");
    // 生成笔记：转录 / 画面 / 字幕三种来源合成一个按钮，默认走「转录 + AI 笔记」；
    // 另外两种在命令面板（读画面文字 / 字幕转写），没有音轨时这里也会提示
    this.noteBtn = actionBtn("生成笔记", () => this.runGenerateNote(), "", "file-plus");
    actionBtn("生成 Canvas", () => this.generateCanvas(), "", "layout-grid");
    // 生成的按钮统一靠左：右侧留给属性/状态（垫一个把剩下的空间吃掉）
    this.actionBar.createDiv({ cls: "vns-actionbar-spacer" });


    // B站登录按钮仅在未登录时提示；已登录不显示。
    // 放在操作条最右侧（原来绝对定位浮在概要面板右下角，会压住内容）
    this.biliLoginBtn = vnsButton(this.actionBar, "B站登录", "", "log-in");
    this.biliLoginBtn.title = "扫码登录后，播放器使用你的账号清晰度（具体画质取决于视频与账号权限）";
    this.biliLoginBtn.addEventListener("click", () => this.openBiliLogin());
    this._syncBiliLoginBtn();
    this.episodeSelect = this.actionBar.createEl("select", { cls: "dropdown vns-ctl-parts", attr: { "aria-label": "选择分集" } });
    this.episodeSelect.hidden = true;
    this.episodeSelect.addEventListener("change", () => this.load(this.episodeSelect.value).catch((e) => this.plugin.fail(e)));

    // ─── 播放器下方空白区：显示当前视频笔记的「概要 / 要点」 ───
    this.summaryPanel = root.createDiv({ cls: "vns-summary" });
    this.summaryPanel.createDiv({ cls: "vns-summary-empty", text: "概要会显示在这里（生成笔记后自动载入）" });

    // 状态行：工具类操作（提取、加载、生成）的结果在这里说清楚，
    // 需要人注意的再另发 Notice。只在有内容时占高度。
    this.statusEl = root.createDiv({ cls: "vns-player-status is-empty", attr: { role: "status", "aria-busy": "false" } });
    this.createTranscriptPanel(root);
    // 底部时间状态栏已移除（用户不需要时间显示）
  }

  /** 舞台空状态（图标由 .vns-empty::before 画，这里只统一入口） */
  showEmpty(text) {
    if (!this.stage) return;
    this.stage.empty();
    this.stage.createDiv({ cls: "vns-empty", text });
  }

  /** 「生成笔记」按钮跟着状态变：已有笔记时显示「重新生成笔记」（点下去走原地更新） */
  updateNoteBtn() {
    if (!this.noteBtn) return;
    this.noteBtn.disabled = this.noteJobs.has(this.noteJobKey());
    let has = false;
    try {
      has = !!(this.notePath || (this.link && this.plugin.lookupNote(this.link.url)));
    } catch (e) { has = !!this.notePath; }
    const label = this.noteBtn.querySelector && this.noteBtn.querySelector(".vns-btn-label");
    const text = has ? "重新生成笔记" : "生成笔记";
    if (label && label.textContent !== text) label.setText(text);
    this.noteBtn.title = has
      ? "已有笔记：只更新自动区段，手写内容保留（覆盖前会备份）"
      : "转录 / 字幕 → AI 笔记";
  }

  bindGeneratedNote(link, path) {
    if (this.link && canonicalUrl(this.link.url) !== canonicalUrl(link.url)) return;
    this.link ||= link;
    this.notePath = path;
    this.loadSummaryPanel().catch(() => {});
    this.syncSubtitleTrack().catch(() => {});
  }

  createTranscriptPanel(root) {
    const panel = this.transcriptPanel = root.createEl("aside", { cls: "vns-transcript", attr: { "aria-label": "逐字稿" } });
    const grip = panel.createDiv({ cls: "vns-grip", attr: {
      role: "separator", tabindex: "0", "aria-orientation": "vertical", "aria-label": "调整逐字稿宽度",
      "aria-valuemin": "24", "aria-valuemax": "60", "aria-valuenow": "35",
    } });
    const resize = (value) => {
      this.transcriptWidth = Math.min(60, Math.max(24, value));
      root.style.setProperty("--vns-side", this.transcriptWidth + "%");
      grip.setAttribute("aria-valuenow", String(Math.round(this.transcriptWidth)));
    };
    const saveWidth = () => {
      this.plugin.settings.transcriptWidth = this.transcriptWidth;
      this.plugin.saveSettings();
    };
    resize(Number(this.plugin.settings.transcriptWidth) || 35);
    grip.onpointerdown = (e) => {
      if (e.button === 0) grip.setPointerCapture(e.pointerId);
    };
    grip.onpointermove = (e) => {
      if (!grip.hasPointerCapture(e.pointerId)) return;
      const rect = root.getBoundingClientRect();
      resize(100 * (rect.right - e.clientX) / rect.width);
    };
    grip.onlostpointercapture = saveWidth;
    grip.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      resize(this.transcriptWidth + (e.key === "ArrowLeft" ? 2 : -2));
      saveWidth();
    };
    const head = panel.createDiv({ cls: "vns-transcript-bar" });
    head.createEl("strong", { text: "逐字稿" });
    this.resumeBtn = head.createEl("button", { text: "回到当前句" });
    this.resumeBtn.onclick = () => this.resumeTranscript();
    const icon = (host, name, label, click) => {
      const btn = host.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
      setIcon(btn, name);
      btn.onclick = click;
    };
    icon(head, "x", "收起逐字稿", () => this.toggleTranscript(false));
    const bar = panel.createDiv({ cls: "vns-transcript-bar" });
    const input = this.transcriptSearch = bar.createEl("input", { attr: { type: "search", placeholder: "搜索字幕", "aria-label": "搜索字幕" } });
    this.matchCount = bar.createSpan({ attr: { "aria-live": "polite" } });
    icon(bar, "chevron-up", "上一个匹配", () => this.moveMatch(-1));
    icon(bar, "chevron-down", "下一个匹配", () => this.moveMatch(1));
    input.oninput = () => this.scheduleTranscriptSearch();
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        // 防抖还没跑就先搜一次（会跳到第一个匹配），再决定是否前进
        if (!this.flushTranscriptSearch()) this.moveMatch(e.shiftKey ? -1 : 1);
      }
    };
    const box = this.transcriptBox = panel.createDiv({ cls: "vns-transcript-scroll", attr: { tabindex: "0" } });
    const pause = () => { this.followPaused = true; this.resumeBtn.hidden = false; };
    box.onwheel = pause;
    box.ontouchmove = pause;
    box.onpointerdown = (e) => { if (e.target === box) pause(); };
    box.onkeydown = (e) => {
      // 行内按 Enter/空格是「跳这句」，由行自己的 handler 处理；别再冒泡到这里把跟随又暂停掉
      if (e.target?.closest?.(".vns-ts-row")) return;
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) pause();
    };
    this.toggleTranscript(!!this.plugin.settings.transcriptOpen, false);
  }

  toggleTranscript(open, persist = true) {
    this.transcriptPanel.hidden = !open;
    this.contentEl.toggleClass("vns-side-open", open);
    this.transcriptBtn?.setAttribute("aria-pressed", String(open));
    if (persist) {
      this.plugin.settings.transcriptOpen = open;
      this.plugin.saveSettings();
    }
    this.placeTranscript();
  }

  placeTranscript() {
    const open = !this.transcriptPanel.hidden;
    if (this.transcriptList) {
      this.transcriptHeading.hidden = open;
      (open ? this.transcriptBox : this.summaryPanel).appendChild(this.transcriptList);
    }
    // 开关/重挂面板不再清空搜索框；有搜索词且命中已失效（列表重建）时才重跑一次
    const query = this.transcriptSearch?.value.trim();
    if (query && (!this.matches?.length || !this.matches.every((m) => m.isConnected))) {
      this.matchIndex = -1;
      this.searchTranscript();
    }
  }

  resumeTranscript() {
    this.followPaused = false;
    this.resumeBtn.hidden = true;
    this._tsHighlighted?.removeClass("is-current");
    this._tsHighlighted = null;
    this.followTranscript(this.currentTime());
    if (!this._tsHighlighted) this.transcriptBox.scrollTop = 0;
  }

  /** 输入防抖：连续打字只搜一次（每敲一下全量重建高亮在长逐字稿上会卡） */
  scheduleTranscriptSearch() {
    if (this._tsSearchTimer) clearTimeout(this._tsSearchTimer);
    this._tsSearchTimer = setTimeout(() => {
      this._tsSearchTimer = null;
      this.searchTranscript();
    }, 150);
  }

  /** 把还在排队的防抖搜索立刻执行；返回是否执行了 */
  flushTranscriptSearch() {
    if (!this._tsSearchTimer) return false;
    clearTimeout(this._tsSearchTimer);
    this._tsSearchTimer = null;
    this.searchTranscript();
    return true;
  }

  searchTranscript() {
    const query = this.transcriptSearch.value.trim();
    this.matches = [];
    this.matchCount.setText("");
    for (const span of this._tsSpans || this.transcriptList?.querySelectorAll(".vns-ts-text") || []) {
      const text = span.textContent;
      if (span.childElementCount) span.setText(text);
      if (!query) continue;
      const parts = transcriptSearchParts(text, query);
      if (!parts) continue;
      span.empty();
      parts.forEach((part, i) => {
        if (i % 2) this.matches.push(span.createEl("mark", { text: part }));
        else span.append(part);
      });
    }
    if (!query) { this.resumeTranscript(); return; }
    this.followPaused = true;
    this.resumeBtn.hidden = false;
    this.matchIndex = -1;
    this.moveMatch(1);
  }

  moveMatch(step) {
    const count = this.matches.length;
    if (!count) { if (this.transcriptSearch.value.trim()) this.matchCount.setText("0/0"); return; }
    this.followPaused = true;
    this.resumeBtn.hidden = false;
    this.matches[this.matchIndex]?.removeClass("is-hit");
    this.matchIndex = (this.matchIndex + step + count) % count;
    const hit = this.matches[this.matchIndex];
    hit.addClass("is-hit");
    this.matchCount.setText((this.matchIndex + 1) + "/" + count);
    const box = this.transcriptBox;
    box.scrollTop += hit.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2;
  }

  async loadSummaryPanel() {
    this.updateNoteBtn();
    if (!this.summaryPanel) return;
    const link = this.link;
    const request = this._summaryRequest = Symbol();
    if (this._tsSearchTimer) { clearTimeout(this._tsSearchTimer); this._tsSearchTimer = null; }
    this.summaryPanel.empty();
    this.transcriptList = null;
    this._tsStarts = null;
    this._tsSpans = null;
    this.matches = [];
    this.matchCount?.setText("");
    if (this.transcriptSearch) this.transcriptSearch.value = ""; // 换视频/重载：搜索框和高亮归零
    this.transcriptBox.empty();
    this.transcriptBox.scrollTop = 0;
    this.transcriptBox.createDiv({ cls: "vns-summary-empty", text: "暂无逐字稿，可先获取字幕或生成笔记。" });
    this.placeTranscript();
    this._tsHighlighted = null;
    if (!link) {
      this.summaryPanel.createDiv({ cls: "vns-summary-empty", text: "播放视频后，这里显示概要和时间戳" });
      return;
    }
    const path = this.notePath || this.plugin.lookupNote(link.url);
    let data = await this.plugin.loadPanelData(link);
    let noteFile = null;
    if (path) {
      const f = this.app.vault.getAbstractFileByPath(normalizePath(path));
      if (f instanceof TFile) noteFile = f;
    }
    // 兼容旧笔记：面板数据不存在时，从笔记里解析
    if (!data && noteFile) {
      const md = await this.app.vault.read(noteFile);
      // 解析逻辑抽到 panelDataFromNote（可单测），这里只做兜底编排
      const parsed = panelDataFromNote(md);
      const overview = parsed.overview;
      let transcript = parsed.transcript;
      // 只有旧笔记才有「## 章节」；新笔记的层级信息在「## 要点」里，而 要点 上面已经当时间戳读了，
      // 再拿来当章节就会在面板里出现两遍同样的行
      const outline = parsed.outline;
      if (overview || transcript.length || outline.length) data = { overview, outline, transcript };
    }
    // 旧面板数据里没有章节大纲：从笔记正文的「## 章节」补一份
    // （新格式正文里的章节已去掉时间戳，解析结果为空，不影响显示）
    if (data && !(data.outline || []).length && noteFile) {
      try {
        const md2 = await this.app.vault.read(noteFile);
        const sec = md2.match(/##\s*章节\s*\n([\s\S]*?)(?=\n##\s|$)/);
        const rows2 = sec ? this.plugin.parseFavPoints(sec[1]) : [];
        if (rows2.length) data.outline = rows2;
      } catch (e) {
        console.debug("[vns] 章节回填失败", e && e.message);
      }
    }
    if (!(data?.transcript || []).length) {
      const transcript = parseVtt(await this.plugin.readSubtitleVtt(link));
      if (transcript.length) data = { ...data, transcript };
    }
    if (this.link !== link || this._summaryRequest !== request) return;
    if (!data || (!data.overview && !(data.outline || []).length && !(data.transcript || []).length)) {
      this.summaryPanel.createDiv({
        cls: "vns-summary-empty",
        text: noteFile
          ? "这篇笔记还没有概要和时间戳。要补上：重新点「生成笔记」（配好模型 API 才有概要，视频需要字幕或本地转录）"
          : "还没有这篇视频的笔记。点上方「生成笔记」，完成后这里会出现概要和时间戳",
      });
      return;
    }

    if (data.overview) {
      const head = this.summaryPanel.createDiv({ cls: "vns-summary-head" });
      head.createSpan({ cls: "vns-summary-title", text: "概要" });
      if (noteFile) {
        const linkEl = head.createEl("button", { cls: "vns-summary-open", text: "打开笔记", attr: { type: "button" } });
        linkEl.addEventListener("click", () => this.app.workspace.getLeaf("tab").openFile(noteFile));
      }
      // 这篇是怎么生成出来的：平台字幕 / 本地转录 / 复用缓存 / 画面识别 / 字幕识别
      if (data.source) head.createSpan({ cls: "vns-summary-src", text: `来自${data.source}` });
      this.summaryPanel.createDiv({ cls: "vns-summary-body" }).createEl("p", { text: data.overview });
    }

    const drawRows = (titleText, rowsIn, kind) => {
      const rows2 = rowsIn || [];
      if (!rows2.length) return;
      const heading = this.summaryPanel.createDiv({ cls: "vns-summary-title vns-summary-title-gap", text: titleText });
      const list = this.summaryPanel.createDiv({ cls: "vns-ts-list" });
      if (kind) list.dataset.vnsKind = kind;
      if (kind === "transcript") {
        this.transcriptBox.empty();
        this.transcriptList = list;
        this.transcriptHeading = heading;
        list.addEventListener("copy", (event) => {
          const selection = list.ownerDocument.getSelection();
          if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed) return;
          const range = selection.getRangeAt(0);
          if (!list.contains(range.commonAncestorContainer)) return;
          // 按行截取选区，保留首尾的部分文字，跳过时间按钮。
          const lines = [];
          for (const span of list.querySelectorAll(".vns-ts-text")) {
            if (!range.intersectsNode(span)) continue;
            const part = range.cloneRange();
            if (!span.contains(range.startContainer)) part.setStart(span, 0);
            if (!span.contains(range.endContainer)) part.setEnd(span, span.childNodes.length);
            if (!part.collapsed) lines.push(part.toString());
          }
          if (!lines.length) return;
          event.clipboardData.setData("text/plain", lines.join("\n"));
          event.preventDefault();
        });
      }
      for (const [t, text2] of rows2) {
        const row = list.createDiv({ cls: "vns-ts-row" });
        row.dataset.vnsStart = String(t);   // 供播放时跟随高亮
        const stamp = row.createEl("button", { cls: "vns-ts-time", text: fmtTime(t), attr: { type: "button" } });
        stamp.setAttribute("aria-label", `跳到 ${fmtTime(t)} ${String(text2).slice(0, 40)}`);
        row.setAttribute("role", "button");
        row.tabIndex = 0;
        row.onclick = (ev) => {
          if (!stamp.contains(ev.target) && row.ownerDocument.getSelection()?.isCollapsed !== false) stamp.click();
        };
        row.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); stamp.click(); }
        });
        stamp.addEventListener("click", (ev) => {
          ev.preventDefault();
          this.seek(t);
          if (kind === "transcript") this.resumeTranscript();
          if (this.videoEl) this.videoEl.play().catch(() => {});
        });
        row.createSpan({ cls: "vns-ts-text", text: String(text2) });
      }
      if (kind === "transcript") {
        // 播放跟随每 500ms 跑一次：时间戳和文本节点在这缓存，避免每次 Array.from + map 全表扫描
        this._tsStarts = rows2.map((r) => String(r[0]));
        this._tsSpans = Array.from(list.querySelectorAll(".vns-ts-text"));
      }
    };
    // 带时间戳的内容统一放播放器下方：章节大纲 + 逐字稿，正文不再重复
    drawRows("章节", data.outline, "outline");
    drawRows("时间戳", data.transcript, "transcript");
    this.placeTranscript();
  }

  /** 播放到哪一句就把那一行点亮（逐字稿跟随），只在换行时动 DOM */
  followTranscript(sec) {
    const rows = this.transcriptList?.children;
    if (!rows?.length) return;
    const idx = transcriptRowAt(this._tsStarts, sec);
    const row = idx >= 0 ? rows[idx] : null;
    if (this._tsHighlighted === row) return;
    this._tsHighlighted?.removeClass("is-current");
    this._tsHighlighted = row;
    row?.addClass("is-current");
    const selection = row?.ownerDocument.getSelection();
    if (this.followPaused || (selection && !selection.isCollapsed && this.transcriptList.contains(selection.anchorNode))) return;
    const box = this.transcriptPanel.hidden ? this.summaryPanel : this.transcriptBox;
    if (!row) {
      box.scrollTop = 0;
      return;
    }
    const top = row.offsetTop;
    const height = row.offsetHeight;
    if (top < box.scrollTop || top + height > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(0, top - (box.clientHeight - height) / 2);
    }
  }

  /** 同步 B站登录按钮显隐：已登录时完全隐藏，不打扰 */
  _syncBiliLoginBtn() {
    if (!this.biliLoginBtn) return;
    const logged = !!this.plugin.hasBiliLogin();
    this.biliLoginBtn.style.display = logged ? "none" : "";
  }

  /** 视频信息行已移除（用户要求直接删掉，不做展示），保留空方法兼容调用点 */
  updateMeta(link) {
    this._syncBiliLoginBtn();
  }

  openBiliLogin() {
    new BiliLoginModal(this.app, this.plugin, async (loggedIn) => {
      this._syncBiliLoginBtn();
      if (loggedIn && this.link && this.link.kind === "bilibili") this.attach(this.link, this.currentTime());
    }).open();
  }

  /** 播放器内的状态行：只在有话要说时占一行高度，有内容时对读屏播报。
   *  媒体类状态（缓冲、加载中）走 aria-live=off，避免读屏反复打断。 */
  setStatus(text) {
    console.debug("[vns]", text);
    if (!this.statusEl) {
      if (!this.contentEl) return;
      this.statusEl = this.contentEl.createDiv({
        cls: "vns-player-status",
        attr: { role: "status" },
      });
    }
    const msg = String(text || "").trim();
    this.statusEl.setText(msg);
    this.statusEl.toggleClass("is-empty", !msg);
    this.statusEl.setAttribute("aria-busy", msg ? "true" : "false");
  }

  clearAll() {
    this.destroyPlayerChrome();
    this.hideQualityMenu();
    // 停掉正在播放的视频 / iframe
    if (this.videoEl) {
      try { this.videoEl.pause(); this.videoEl.removeAttribute("src"); this.videoEl.load(); } catch (e) { /* ignore */ }
      this.videoEl = null;
    }
    if (this.audioEl) {
      try { this.audioEl.pause(); this.audioEl.removeAttribute("src"); this.audioEl.load(); } catch (e) { /* ignore */ }
      this.audioEl = null;
    }
    if (this.iframeEl) { this.iframeEl.src = "about:blank"; this.iframeEl = null; }
    if (this.webviewEl) { try { this.webviewEl.remove(); } catch (e) { /* ignore */ } this.webviewEl = null; }
    this.destroyWebviewControls();
    if (this.stage) this.stage.removeClass("is-webview");
    this.webviewWarnEl = null;

    // 重置状态
    this._loadRequest = null;
    this.link = null;
    if (this.episodeSelect) this.episodeSelect.hidden = true;
    this.notePath = null;
    this.lastKnownTime = 0;

    // 清空 UI
    if (this.urlInput) this.urlInput.value = "";
    if (this.stage) this.showEmpty("粘贴链接或选择本地视频开始");
    this.updateMeta(null);
    this.loadSummaryPanel().catch(() => {});
    this.updateClock();
    this.setStatus("已清除");
  }

  async load(input, startAt, opts) {
    const raw = String(input || "").trim();
    if (!raw) return;
    const request = this._loadRequest = Symbol();
    this._forceReader = !!(opts && opts.reader);
    this.plugin.recordHabit("player-load");
    let link = detectLink(raw);
    // 库内相对路径（本地视频笔记的 source / 时间戳协议链接）：先按库内文件打开，别当成直链 URL
    if (link.kind === "direct" && !/^https?:\/\//i.test(raw)) {
      const vf = this.app.vault.getAbstractFileByPath(normalizePath(raw));
      if (vf instanceof TFile) return this.loadFile(vf, startAt);
    }
    // 抖音链接会被 detectLink 规范化成 https://www.douyin.com/video/<id>，这里不要用原始分享链接覆盖它
    // 网盘链接同上：detectLink 已经把提取码拼进 ?pwd=，覆盖回原链接会丢提取码
    if (link.kind !== "douyin" && link.kind !== "netdisk") link.url = link.kind === "file" ? raw : extractUrl(raw);
    if (link.kind === "file") {
      if (raw.startsWith("/") || /^file:\/\//i.test(raw)) return this.loadLocalPath(raw, startAt);
      const f = this.app.vault.getAbstractFileByPath(normalizePath(raw));
      if (f instanceof TFile) return this.loadFile(f, startAt);
      // 不在库里：按磁盘绝对路径打开（file:// 与 app://local/ 会被 Obsidian 拦，统一走本机媒体服务）
      if (/^[A-Za-z]:[\\/]/.test(raw)) return this.loadLocalPath(raw, startAt);
      vnsNotice("找不到这个本地文件：可以点「本地」从磁盘选，或把完整路径粘到地址栏");
      return;
    }
    if (link.kind === "short") {
      this.setStatus("解析分享短链…");
      try {
        // 注意传抠出来的短链（link.url），不能传 raw：raw 可能是整段分享文案
        link = await this.plugin.resolveShortLink(link.url);
      } catch (e) {
        vnsNotice(e.message, 8000);
        this.showEmpty(e.message);
        return;
      }
    }
    await this.fillMeta(link);
    if (this._loadRequest === request) this.attach(link, startAt);
  }

  /** 本地 Markdown / 纯文本：在播放器里按阅读模式渲染 */
  async showLocalDoc(rawPath) {
    const fsMod = nodeFs;
    const abs = String(rawPath || "").trim().replace(/^file:\/\/\/?/i, "");
    // 从视频切到文档：先停掉旧播放器（视频/音频/tick/PDF 任务），否则旧视频会在后台继续出声
    this.destroyPlayerChrome();
    this.videoEl = null;
    this.audioEl = null;
    this.iframeEl = null;
    this.webviewEl = null;
    let text = "";
    try {
      text = fsMod.readFileSync(abs, "utf8");
    } catch (e) {
      // 库里文件传进来的可能是 app:// 资源地址，改走 vault 读取
      try {
        const p = decodeURI(String(abs).replace(/^app:\/\/local\//i, ""));
        const t = this.app.vault.getAbstractFileByPath(normalizePath(p));
        if (t instanceof TFile) text = await this.app.vault.read(t);
      } catch (e2) { /* ignore */ }
    }
    if (!text) { vnsNotice(`读不到这个文件：${abs}`, 8000); return; }
    const title = abs.split(/[\\/]/).pop().replace(/^app:\/\/local\//i, "");
    const ext = String(title).split(".").pop().toLowerCase();
    this.link = { kind: "file", id: abs, url: abs, title };
    if (this.episodeSelect) this.episodeSelect.hidden = true;
    this.contentEl.addClass("vns-reader");
    this.contentEl.addClass("vns-reader-doc");
    this.contentEl.style.setProperty("--vns-reader-font", (Number(this.plugin.settings.readerFontSize) || 15) + "px");
    this.contentEl.style.setProperty("--vns-reader-width", (Number(this.plugin.settings.readerWidth) || 760) + "px");
    this.urlInput.value = abs;
    this.stage.empty();
    const wrap = this.stage.createDiv({ cls: "vns-doc" });
    const body = wrap.createDiv({ cls: "vns-doc-body" });
    if (text.length > 400000) text = text.slice(0, 400000) + "\n\n…（文件较大，只显示前 40 万字符）";
    if (ext === "md" || ext === "markdown") {
      try { await MarkdownRenderer.render(this.app, text, body, abs, this); }
      catch (e) { body.setText(text); }
    } else {
      body.addClass("is-plain");
      body.setText(text);
    }
    this.loadSummaryPanel().catch(() => {});
    this.setStatus("本地文档：" + title);
  }

  /** 本地 PDF：默认在插件自己的渲染进程里用 pdf.js 直接画（不走 webview） */
  async showLocalPdf(absPath) {
    const abs = String(absPath || "").trim().replace(/^file:\/\/\/?/i, "");
    const title = abs.split(/[\\/]/).pop() || "PDF";
    this.destroyPlayerChrome();
    this.videoEl = null;
    this.audioEl = null;
    this.iframeEl = null;
    this.webviewEl = null;
    this.link = { kind: "file", id: abs, url: abs, title };
    if (this.episodeSelect) this.episodeSelect.hidden = true;
    this.contentEl.addClass("vns-reader");
    this.contentEl.addClass("vns-reader-doc");
    this.urlInput.value = abs;
    this.stage.empty();

    if (this.plugin.settings.pdfEmbedded === false) {
      // 关掉内置阅读器：复制到库内，交给 Obsidian 自己的 PDF 阅读器
      const hint = this.stage.createDiv({ cls: "vns-doc" });
      const body = hint.createDiv({ cls: "vns-doc-body" });
      body.createEl("h3", { text: title });
      body.createEl("p", { text: "已复制到「本地文件」并用 Obsidian 自带的 PDF 阅读器打开（在主窗口标签页里，可批注/搜索）。" });
      this.importPdfToVault(abs, title);
      return;
    }

    const wrap = this.stage.createDiv({ cls: "vns-pdf-doc" });
    // 第一次打开 PDF：说清楚「现在可以选中复制了」，不然用户不会去找
    if (!this.plugin.settings.pdfSelHint) {
      this.plugin.settings.pdfSelHint = true;
      this.plugin.saveSettings().catch(() => {});
      vnsNotice("PDF 可以直接拖选文字：选中后按 Ctrl+C，或点选区旁浮出的「复制」", 9000);
    }
    const bar = wrap.createDiv({ cls: "vns-pdf-bar" });    const mkBtn = (label, fn, tip, extraCls) => {
      const b = bar.createEl("button", { cls: `vns-pdf-btn ${extraCls || ""}`.trim(), text: label });
      if (tip) b.title = tip;
      b.onclick = (ev) => { ev.preventDefault(); fn(); };
      return b;
    };
    const prevBtn = mkBtn("‹", () => { if (state.doc) { state.page = clampPage(state.page - 1); draw(); } }, "上一页");
    const pageNoEl = bar.createEl("input", { cls: "vns-pdf-page-no", attr: { type: "number", min: "1", value: "1" } });
    const countEl = bar.createEl("span", { cls: "vns-pdf-count", text: "/ 1" });
    const nextBtn = mkBtn("›", () => { if (state.doc) { state.page = clampPage(state.page + 1); draw(); } }, "下一页");
    mkBtn("−", () => zoomBy(1 / 1.2), "缩小");
    const zoomEl = bar.createEl("span", { cls: "vns-pdf-zoom", text: "100%" });
    mkBtn("+", () => zoomBy(1.2), "放大");
    mkBtn("适宽", () => { state.fit = "width"; draw(); }, "适合宽度");
    mkBtn("整页", () => { state.fit = "page"; draw(); }, "整页显示");
    const copyBtn = mkBtn("复制本页", () => copyPage(), "把本页文字复制到剪贴板", "is-copy");
    const selCopyBtn = mkBtn("复制所选", () => copySelection(), "复制当前选中的文字（选中后也可以直接按 Ctrl+C）", "is-copy");
    const ocrBtn = mkBtn("OCR 本页", () => ocrPage(), "扫描件没有文字层时，用本地 OCR 把这一页识别成文字并复制", "is-copy");
    const ocrAllBtn = mkBtn("OCR 整本", () => ocrWhole(), "逐页本地 OCR（0 token），完成后把全文复制到剪贴板；再点一次可停止", "is-copy");
    const copyAllBtn = mkBtn("复制全文", () => copyAll(), "把整份 PDF 的文字复制到剪贴板", "is-copy");
    const searchBtn = mkBtn("搜索", () => runSearch(), "在当前 PDF 里全文搜索（扫描件需要先 OCR）");
    const outlineBtn = mkBtn("目录", () => showOutline(), "显示 PDF 自带的目录大纲");
    bar.createEl("span", { cls: "vns-pdf-title", text: title });
    const scroll = wrap.createDiv({ cls: "vns-pdf-scroll" });
    const pageEl = scroll.createDiv({ cls: "vns-pdf-page" });
    // 搜索/目录结果都落在这个可折叠面板里
    const sideEl = wrap.createDiv({ cls: "vns-pdf-side" });
    sideEl.style.display = "none";

    const state = { doc: null, page: 1, zoom: 1, fit: "width", busy: false, pdfjs: null, base: "", renderTask: null, drawToken: 0 };
    // 挂到视图上：销毁/切换内容时要能取消还在跑的渲染任务
    this._pdfState = state;
    const clampPage = (n) => Math.min(Math.max(1, n), state.doc ? state.doc.numPages : 1);
    const zoomBy = (f) => { state.zoom = Math.min(4, Math.max(0.3, state.zoom * f)); draw(); };

    const pageText = async (p) => {
      const page = await state.doc.getPage(p);
      const tc = await page.getTextContent();
      let out = "";
      for (const it of tc.items || []) {
        out += it.str || "";
        if (it.hasEOL) out += "\n";
      }
      return out;
    };
    const jumpToPage = (p) => { if (state.doc) { state.page = clampPage(p); draw(); } };

    /** 侧栏面板（搜索 / 目录共用） */
    const sideHead = (titleText, onClose) => {
      sideEl.empty();
      sideEl.style.display = "block";
      const head = sideEl.createDiv({ cls: "vns-pdf-side-head" });
      head.createSpan({ text: titleText });
      const close = head.createEl("button", { cls: "vns-pdf-btn", text: "关闭" });
      close.onclick = onClose;
      return sideEl;
    };

    /** 目录大纲：pdf.js 的 getOutline() 直接给树 */
    const showOutline = async () => {
      if (!state.doc) return;
      let outline = null;
      try { outline = await state.doc.getOutline(); } catch (e) { outline = null; }
      const panel = sideHead("目录", () => { sideEl.style.display = "none"; });
      if (!outline || !outline.length) {
        panel.createDiv({ cls: "vns-pdf-side-empty", text: "这份 PDF 没有目录大纲" });
        return;
      }
      const render = (items, depth) => {
        for (const it of items) {
          const row = panel.createEl("button", { cls: "vns-pdf-side-row", text: it.title || "(未命名)", attr: { type: "button" } });
          row.style.paddingLeft = `${8 + depth * 12}px`;
          row.onclick = async () => {
            try {
              const dest = typeof it.dest === "string" ? await state.doc.getDestination(it.dest) : it.dest;
              if (!dest || !dest[0]) return;
              const idx = await state.doc.getPageIndex(dest[0]);
              jumpToPage(idx + 1);
            } catch (e) {
              vnsNotice("这个目录项指向的位置无法解析（PDF 内部链接损坏），请直接翻到对应页", 5000);
              console.debug("[vns] outline dest", e && e.message);
            }
          };
          if (it.items && it.items.length) render(it.items, depth + 1);
        }
      };
      render(outline, 0);
    };

    /** 全文搜索：逐页取文字层匹配，结果点一下就跳页 */
    const runSearch = async () => {
      if (!state.doc) return;
      new UrlModal(this.app, (kw) => { if (kw) doSearch(kw); }, "", "在 PDF 里搜索", "搜索").open();
    };

    const doSearch = async (kw) => {
      // 取消令牌：连搜两次时，旧扫描完成后不得覆盖新结果
      const searchToken = (this._pdfSearchToken = (this._pdfSearchToken || 0) + 1);
      const panel = sideHead(`搜索「${kw}」`, () => { sideEl.style.display = "none"; });
      panel.createDiv({ cls: "vns-pdf-side-empty", text: "正在扫描…" });
      const hits = [];
      const needle = kw.toLowerCase();
      try {
        // pageText 纯读文本、无副作用，各页彼此独立：并发 4 页取文本，
        // 300 页 PDF 从 300 次串行往返降到约 75 轮
        const pages = [];
        for (let p = 1; p <= state.doc.numPages; p += 1) pages.push(p);
        const texts = await mapLimit(pages, 4, (p) => pageText(p));
        for (let i = 0; i < pages.length; i += 1) {
          const raw = texts[i];          // 只取一遍：原文做预览，小写副本做匹配
          const text = raw.toLowerCase();
          if (text.indexOf(needle) < 0) continue;
          // 摘出命中附近的一小段当预览
          const at = text.indexOf(needle);
          const from = Math.max(0, at - 30);
          hits.push({ p: pages[i], preview: raw.slice(from, from + 90).replace(/\s+/g, " ") });
        }
      } catch (e) {
        if (searchToken !== this._pdfSearchToken) return;   // 已被新搜索顶替
        panel.empty();
        const head = sideHead(`搜索「${kw}」`, () => { sideEl.style.display = "none"; });
        head.createDiv({ cls: "vns-pdf-side-empty", text: "搜索出错：" + ((e && e.message) || e) });
        return;
      }
      if (searchToken !== this._pdfSearchToken) return;   // 已被新搜索顶替
      const head = sideHead(`搜索「${kw}」（${hits.length} 页）`, () => { sideEl.style.display = "none"; });
      if (!hits.length) {
        head.createDiv({ cls: "vns-pdf-side-empty", text: "没有匹配。扫描件需要先「OCR 本页」才有文字层。" });
        return;
      }
      for (const h of hits) {
        const row = head.createEl("button", { cls: "vns-pdf-side-row", attr: { type: "button" } });
        row.createSpan({ cls: "vns-pdf-side-page", text: `P${h.p}` });
        row.createSpan({ text: h.preview || "" });
        row.onclick = () => jumpToPage(h.p);
      }
    };

    const doCopy = async (text, what) => {      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
        else throw new Error("no clipboard api");
        vnsNotice(`已复制${what}（${text.length} 字）`, 4000);
      } catch (e) {
        // 兜底：临时 textarea + execCommand
        try {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.cssText = "position:fixed;left:-9999px";
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          ta.remove();
          if (!ok) throw new Error("execCommand 失败");
          vnsNotice(`已复制${what}（${text.length} 字）`, 4000);
        } catch (e2) {
          vnsNotice("复制失败：" + ((e2 && e2.message) || e2), 8000);
        }
      }
    };
    const copyPage = async () => {
      if (!state.doc) return;
      try {
        copyBtn.disabled = true;
        const text = (await pageText(state.page)).trim();
        if (!text) { vnsNotice("这一页没有可复制的文字（可能是扫描图片）", 6000); return; }
        await doCopy(text, `第 ${state.page} 页文字`);
      } finally { copyBtn.disabled = false; }
    };
    const copyAll = async () => {
      if (!state.doc) return;
      if (copyAllBtn.disabled) return;
      copyAllBtn.disabled = true;
      copyAllBtn.setText("抽取中…");
      try {
        // 与搜索同理：并发 4 页取文本，mapLimit 保证按页码顺序拼接
        const pages = [];
        for (let p = 1; p <= state.doc.numPages; p += 1) pages.push(p);
        const texts = await mapLimit(pages, 4, (p) => pageText(p));
        let text = "";
        for (const t of texts) text += t + "\n\n";
        text = text.trim();
        if (!text) { vnsNotice("这份 PDF 没有可复制的文字（可能是扫描图片）", 6000); return; }
        await doCopy(text, `全文（${state.doc.numPages} 页）`);
      } finally {
        copyAllBtn.disabled = false;
        copyAllBtn.setText("复制全文");
      }
    };
    /** 扫描件兜底：把当前页画布交给 OCR，结果直接进剪贴板（本地 OCR 优先，0 token） */
    const ocrPage = async () => {
      try {
        ocrBtn.disabled = true;
        ocrBtn.setText("识别中…");
        const canvas = pageEl.querySelector("canvas");
        if (!canvas) throw new Error("这一页还没渲染好");
        const dataUrl = canvas.toDataURL("image/png");
        const b64 = String(dataUrl).split(",")[1] || "";
        // 只走本地 OCR（0 token）：1.8.16 起不再有「读不出就发给视觉模型」的兜底
        const text = await this.plugin.ocrDataUrlLocal(b64);
        if (!text) {
          vnsNotice("这一页本地 OCR 没读出文字：先在 设置 → 转录与环境 → 环境体检与安装 → 本地 OCR 装一下，或换一页清晰的", 10000);
          return;
        }
        await doCopy(text, `第 ${state.page} 页 OCR 文字`);
      } catch (e) {
        vnsNotice("OCR 失败：" + ((e && e.message) || e), 10000);
      } finally {
        ocrBtn.disabled = false;
        ocrBtn.setText("OCR 本页");
      }
    };

    /** 把某一页离屏渲染成 PNG，再交给本地 OCR（不打扰当前正在看的那一页） */
    const ocrPageText = async (p) => {
      const page = await state.doc.getPage(p);
      const vp = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, background: "#ffffff" }).promise;
      const b64 = String(canvas.toDataURL("image/png")).split(",")[1] || "";
      return await this.plugin.ocrDataUrlLocal(b64);
    };

    /** 整本 OCR：逐页识别，进度写在按钮上；再点一次 = 停止（已识别的部分照样复制） */
    const ocrWhole = async () => {
      if (!state.doc) return;
      if (state.ocrAllBusy) { state.ocrAllCancel = true; return; }
      const total = state.doc.numPages;
      state.ocrAllBusy = true;
      state.ocrAllCancel = false;
      ocrAllBtn.disabled = false;
      ocrAllBtn.setText("停止");
      const parts = [];
      let failedPages = 0;
      try {
        for (let p = 1; p <= total; p += 1) {
          if (state.ocrAllCancel) break;
          ocrAllBtn.setText(`OCR ${p}/${total}`);
          try {
            const text = (await ocrPageText(p)) || "";
            if (String(text).trim()) parts.push(`## 第 ${p} 页\n\n${String(text).trim()}`);
            else failedPages += 1;
          } catch (e) {
            failedPages += 1;
            console.debug("[vns] 整本 OCR 第", p, "页失败", e && e.message);
          }
        }
        if (!parts.length) {
          vnsNotice(`整本 OCR 没读出文字：${total} 页里有 ${failedPages} 页空白或失败`, 10000);
          return;
        }
        await doCopy(parts.join("\n\n"), `整本 OCR（${parts.length}/${total} 页${failedPages ? `，${failedPages} 页没读出` : ""}）`);
      } finally {
        state.ocrAllBusy = false;
        ocrAllBtn.setText("OCR 整本");
      }
    };

    /* ---- 选中即复制：拖选文字后在选区旁浮出「复制 / 复制整页」气泡 ---- */
    // 播放器可能在独立窗口（popout）里，那个窗口有自己的 document/window
    const selDoc = (this.contentEl && this.contentEl.ownerDocument) || document;
    const selWin = selDoc.defaultView || window;
    const selBar = selDoc.createElement("div");
    selBar.className = "vns-pdf-selbar";
    selBar.style.display = "none";
    const selInfo = selDoc.createElement("span");
    selInfo.className = "vns-pdf-selinfo";
    selBar.appendChild(selInfo);
    const mkSelBtn = (label, title, fn) => {
      const b = selDoc.createElement("button");
      b.textContent = label;
      b.title = title;
      b.onmousedown = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
      b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(); };
      selBar.appendChild(b);
      return b;
    };
    mkSelBtn("复制", "复制选中的文字（也可直接按 Ctrl+C）", () => copySelection());
    mkSelBtn("复制整页", "复制本页全部文字", () => copyPage());
    selDoc.body.appendChild(selBar);
    const hideSelBar = () => { selBar.style.display = "none"; };
    const selectionInPage = () => {
      const sel = selWin.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const text = String(sel.toString() || "");
      if (!text.trim()) return null;
      const anchor = sel.anchorNode;
      const el = anchor && (anchor.nodeType === 3 ? anchor.parentElement : anchor);
      if (!el || !el.closest || !el.closest(".vns-pdf-page")) return null;
      return { sel, text };
    };
    const showSelBar = () => {
      const hit = selectionInPage();
      if (!hit) { hideSelBar(); return; }
      let r = null;
      try { r = hit.sel.getRangeAt(0).getBoundingClientRect(); } catch (e) { r = null; }
      if (!r || (!r.width && !r.height)) { hideSelBar(); return; }
      selInfo.textContent = `${hit.text.replace(/\s+/g, " ").trim().length} 字`;
      selBar.style.display = "flex";
      const bw = selBar.offsetWidth || 168;
      const bh = selBar.offsetHeight || 30;
      const vw = selWin.innerWidth || 1200;
      const vh = selWin.innerHeight || 800;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - bw / 2), Math.max(8, vw - bw - 8));
      // 0.9.42：优先放在选区「下方」。Obsidian 1.15 自带的选择工具栏永远贴在选区上方，
      // 以前气泡也在上方 → 被完全盖住，看起来就像「选中了没有任何复制入口」。
      const below = r.bottom + 8;
      const above = r.top - bh - 8;
      const top = below + bh <= vh - 8 ? below : (above >= 8 ? above : Math.min(vh - bh - 8, below));
      selBar.style.left = Math.round(left) + "px";
      selBar.style.top = Math.round(Math.max(8, top)) + "px";
    };
    const copySelection = async () => {
      const hit = selectionInPage();
      if (!hit) { vnsNotice("先在 PDF 上拖选一段文字，再复制", 4000); return; }
      await doCopy(hit.text, "所选文字");
      hideSelBar();
    };
    let selTimer = 0;
    const onSelChange = () => {
      clearTimeout(selTimer);
      selTimer = setTimeout(() => { try { showSelBar(); } catch (e) { /* ignore */ } }, 120);
    };
    const onPageMouseUp = () => { setTimeout(() => { try { showSelBar(); } catch (e) { /* ignore */ } }, 10); };
    const onDocMouseDown = (ev) => { if (!selBar.contains(ev.target)) hideSelBar(); };
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") { hideSelBar(); return; }
      const mod = ev.ctrlKey || ev.metaKey;
      if (!mod || String(ev.key || "").toLowerCase() !== "c") return;
      // 选中了 PDF 文字就自己接管 Ctrl+C（Electron 的原生复制偶尔会被 Obsidian 的
      // 编辑器命令抢走，导致「选中了却复制不出来」）
      const hit = selectionInPage();
      if (!hit) return;
      ev.preventDefault();
      ev.stopPropagation();
      copySelection();
    };
    const onScrollHide = () => hideSelBar();
    pageEl.addEventListener("mouseup", onPageMouseUp);
    scroll.addEventListener("scroll", onScrollHide);
    selDoc.addEventListener("mouseup", onPageMouseUp);
    selDoc.addEventListener("mousedown", onDocMouseDown, true);
    selDoc.addEventListener("selectionchange", onSelChange);
    selDoc.addEventListener("keydown", onKeyDown, true);
    if (this._pdfSelCleanup) { try { this._pdfSelCleanup(); } catch (e) { /* ignore */ } }
    this._pdfSelCleanup = () => {
      hideSelBar();
      try { selBar.remove(); } catch (e) { /* ignore */ }
      try { pageEl.removeEventListener("mouseup", onPageMouseUp); } catch (e) { /* ignore */ }
      try { scroll.removeEventListener("scroll", onScrollHide); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("mouseup", onPageMouseUp); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("mousedown", onDocMouseDown, true); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("selectionchange", onSelChange); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("keydown", onKeyDown, true); } catch (e) { /* ignore */ }
    };

    const draw = async () => {
      if (!state.doc) return;
      // 取消上一次还没画完的渲染：连续缩放/翻页时不必等旧帧画完。
      // （旧实现用 state.busy 直接 return，连按 + 时第 2、3 次会被丢弃，
      //   画面停在第一次的缩放值上，看起来像"卡住后跳一下"。）
      if (state.renderTask) {
        try { state.renderTask.cancel(); } catch (e) { /* 已结束 */ }
        state.renderTask = null;
      }
      const token = (state.drawToken = (state.drawToken || 0) + 1);
      const alive = () => token === state.drawToken;   // 已被更新的请求顶替
      state.busy = true;
      try {
        const page = await state.doc.getPage(state.page);
        if (!alive()) return;
        const vp1 = page.getViewport({ scale: 1 });
        const availW = Math.max(200, scroll.clientWidth - 32);
        const availH = Math.max(200, scroll.clientHeight - 32);
        const baseScale = state.fit === "page"
          ? Math.min(availW / vp1.width, availH / vp1.height)
          : availW / vp1.width;
        const scale = Math.max(0.2, baseScale * state.zoom);
        const vp = page.getViewport({ scale });
        pageEl.empty();
        pageEl.style.width = Math.floor(vp.width) + "px";
        pageEl.style.height = Math.floor(vp.height) + "px";
        const ratio = window.devicePixelRatio || 1;
        const canvas = pageEl.createEl("canvas");
        canvas.width = Math.floor(vp.width * ratio);
        canvas.height = Math.floor(vp.height * ratio);
        canvas.style.width = Math.floor(vp.width) + "px";
        canvas.style.height = Math.floor(vp.height) + "px";
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(ratio, ratio);
        const task = page.render({ canvasContext: ctx, viewport: vp, background: "#ffffff", intent: "display" });
        state.renderTask = task;
        await task.promise;
        // 只清自己的引用：期间可能已被新请求接管，别把新任务弄丢
        if (state.renderTask === task) state.renderTask = null;
        if (!alive()) return;   // 渲染期间又来了新请求，旧帧直接丢弃
        try {
          const { TextLayerBuilder } = await this.plugin.loadPdfViewer(state.base);
          const layer = new TextLayerBuilder({
            pdfPage: page,
            onAppend: (div) => {
              div.style.setProperty("--scale-factor", String(scale));
              div.style.width = Math.floor(vp.width) + "px";
              div.style.height = Math.floor(vp.height) + "px";
              pageEl.appendChild(div);
            },
          });
          await layer.render({ viewport: vp });
        } catch (e) { console.debug("[vns] PDF 文本层失败", e.message); }
        // 文本层是不是真的生成了：扫描件没有文字层，那就只能看、选不出字
        const spanCount = pageEl.querySelectorAll(".textLayer span").length;
        if (!spanCount) {
          pageEl.createDiv({
            cls: "vns-pdf-notext",
            text: "这一页是图片（没有文字层），拖选拿不到字 —— 可以点上方「OCR 本页」识别成文字",
          });
        }
        // 诊断探针：尺寸/字号/文本层条数写进 .vns/pdf-probe.json，下次出问题可以直接看数据
        try {
          const first = pageEl.querySelector(".textLayer span");
          this.plugin.writePdfProbe({
            at: new Date().toISOString(),
            file: title,
            page: state.page,
            scale: Number(scale.toFixed(3)),
            dpr: ratio,
            spans: spanCount,
            fontHeight: first ? (first.style.getPropertyValue("--font-height") || "") : "",
            fontSize: first ? (selWin.getComputedStyle ? selWin.getComputedStyle(first).fontSize : "") : "",
            textLayerCss: !!selDoc.querySelector("style[data-vns-pdfviewer]"),
          }).catch(() => {});
        } catch (e) { /* 探针失败不影响阅读 */ }
        zoomEl.setText(Math.round(scale * 100) + "%");
        pageNoEl.value = String(state.page);
        countEl.setText("/ " + state.doc.numPages);
        prevBtn.disabled = state.page <= 1;
        nextBtn.disabled = state.page >= state.doc.numPages;
        this.setStatus("PDF：" + title);
      } catch (e) {
        // 被新请求顶替，或被 cancel() 打断，都不算错误
        if (!alive()) return;
        if (e && (e.name === "RenderingCancelledException" || /cancel/i.test(String(e.message || "")))) return;
        this.setStatus("这页渲染失败：" + ((e && e.message) || e));
      } finally {
        // 只有最新那次请求才复位 busy，否则旧 draw 会把新 draw 的状态清掉
        if (alive()) state.busy = false;
      }
    };
    pageNoEl.onchange = () => { state.page = clampPage(Number(pageNoEl.value) || 1); draw(); };

    if (this._pdfResize) window.removeEventListener("resize", this._pdfResize);
    this._pdfResize = () => { if (state.fit !== "zoom") setTimeout(() => draw(), 200); };
    window.addEventListener("resize", this._pdfResize);

    try {
      this.setStatus("正在加载 PDF：" + title);
      state.base = await this.plugin.pdfAssetBase();
      state.pdfjs = await this.plugin.loadPdfjs(state.base);
      // 直接把字节交给 pdf.js：本地 PDF 走 /local 代理时会撞上跨源读取限制，
      // 小文件读进内存更快也更稳；超大文件（>80MB）才退回 URL 流式读
      let pdfData = null;
      try {
        const st = nodeFs.statSync(abs);
        if (st && st.size <= 80 * 1024 * 1024) pdfData = new Uint8Array(nodeFs.readFileSync(abs));
      } catch (e) { pdfData = null; }
      const pdfUrl = pdfData ? "" : await this.plugin.localMediaUrl(abs);
      state.doc = await state.pdfjs.getDocument({
        ...(pdfData ? { data: pdfData } : { url: pdfUrl }),
        cMapUrl: state.base + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: state.base + "standard_fonts/",
        wasmUrl: state.base + "wasm/",
        ...(this.plugin.settings.pdfColor === "noicc" ? {} : { iccUrl: state.base + "iccs/" }),
        isEvalSupported: false,
      }).promise;
      countEl.setText("/ " + state.doc.numPages);
      await draw();
    } catch (e) {
      this.pdfFallbackChoice(abs, title, "内置阅读器打不开：" + ((e && e.message) || e));
    }
  }

  /** 内嵌阅读器不可用时的退路：复制到库内 或 系统程序打开 */
  pdfFallbackChoice(abs, title, reason) {
    this.stage.empty();
    const wrap = this.stage.createDiv({ cls: "vns-doc" });
    const body = wrap.createDiv({ cls: "vns-doc-body" });
    body.createEl("h3", { text: title });
    body.createEl("p", { text: (reason ? reason + "。" : "") + "PDF 可以这样打开：" });
    const row = body.createDiv({ cls: "vns-doc-row" });
    const b1 = row.createEl("button", { cls: "vns-btn mod-cta", text: "复制到库内并用 Obsidian 打开" });
    b1.onclick = () => this.importPdfToVault(abs, title);
    const b2 = row.createEl("button", { cls: "vns-btn", text: "用系统程序打开" });
    b2.onclick = () => this.openWithSystem(abs);
  }

  /** 复制到库内再交给 Obsidian 的 PDF 阅读器 */
  async importPdfToVault(absPath, title) {
    const fsMod = nodeFs;
    try {
      const st = fsMod.statSync(absPath);
      if (st.size > 80 * 1024 * 1024) { vnsNotice("文件超过 80 MB，建议用系统程序打开", 8000); return; }
      const folder = "本地文件";
      await ensureFolder(this.app, folder);
      const base = String(title || "文档").replace(/\.pdf$/i, "");
      const dest = uniquePath(this.app, folder, base, "pdf");
      await this.app.vault.createBinary(dest, fsMod.readFileSync(absPath));
      const f = this.app.vault.getAbstractFileByPath(dest);
      vnsNotice("已复制到 " + dest + "，正在打开…", 5000);
      if (f instanceof TFile) this.app.workspace.getLeaf(false).openFile(f);
      this.setStatus("已复制并打开：" + dest);
    } catch (e) {
      vnsNotice("复制失败：" + ((e && e.message) || e), 9000);
    }
  }

  /** 交给系统默认程序（只读打开，不复制） */
  openWithSystem(absPath) {
    try {
      const electron = require("electron");
      if (electron.shell && electron.shell.openPath) {
        electron.shell.openPath(absPath);
        this.setStatus("已交给系统程序打开");
      } else {
        vnsNotice("拿不到系统打开能力，请手动打开：" + absPath, 9000);
      }
    } catch (e) {
      vnsNotice("打不开：" + ((e && e.message) || e), 8000);
    }
  }

  /** 打开磁盘上的文件（不在 vault 里）：音视频播放，文档/PDF 用阅读视图 */
  async loadLocalPath(rawPath, startAt) {
    let abs = String(rawPath || "").trim();
    if (/^file:\/\//i.test(abs)) {
      try { abs = require("url").fileURLToPath(abs); }
      catch (e) { vnsNotice("本地文件地址无效"); return; }
    }
    if (!abs) { vnsNotice("没有路径"); return; }
    const ext = abs.split(".").pop().toLowerCase();
    if (DOC_TEXT_EXT.includes(ext)) return this.showLocalDoc(abs);
    if (ext === "pdf") return this.showLocalPdf(abs);
    if (ext === "epub") {
      vnsNotice("EPUB 用命令「拆书：书籍转章节笔记」导入（会按章节拆成笔记）", 9000);
      return;
    }
    if (DOC_EXT.includes(ext)) {
      vnsNotice("这个格式暂不支持直接打开（doc/docx/rtf）：先另存为 md 或 pdf 再试", 9000);
      return;
    }
    this.setStatus("准备本地文件…");
    try {
      const url = await this.plugin.localMediaUrl(abs);
      const title = abs.split(/[\\/]/).pop();
      this.attach({ kind: "file", id: abs, url: abs, title, localStream: url }, startAt);
      this.setStatus("本地文件：" + title);
    } catch (e) {
      const msg = (e && e.message) || String(e);
      this.setStatus("打不开：" + msg);
      vnsNotice(`打不开这个文件：${msg}`, 9000);
      this.showEmpty("文件不可读：" + msg);
    }
  }

  /** 「本地」按钮的回调：库内 TFile 或磁盘路径，按扩展名分发 */
  loadLocalPicked(sel, startAt) {
    if (!sel) return;
    const ext = String(sel.isExternal ? sel.path : (sel.extension || "")).split(".").pop().toLowerCase();
    if (ext === "md" || ext === "markdown") {
      // 库内 md 直接交给 Obsidian 打开；磁盘 md 在播放器里渲染
      if (!sel.isExternal && sel instanceof TFile) { this.app.workspace.getLeaf(false).openFile(sel); return; }
      return this.showLocalDoc(sel.path);
    }
    if (sel.isExternal) return this.loadLocalPath(sel.path, startAt);
    if (sel instanceof TFile) {
      if (ext === "pdf") return this.showLocalPdf(this.app.vault.adapter.getFullPath(sel.path));
      if (DOC_EXT.includes(ext) && !VIDEO_EXT.includes(ext)) return this.showLocalDoc(this.app.vault.getResourcePath(sel));
      return this.loadFile(sel, startAt);
    }
  }

  loadFile(file, startAt) {
    const link = { kind: "file", id: file.path, url: file.path, title: file.basename, file };
    this.attach(link, startAt);
  }

  async fillMeta(link) {
    try {
      const meta = await this.plugin.fetchMeta(link);
      Object.assign(link, meta);
    } catch (e) { /* 元数据拿不到不影响播放 */ }
  }

  /**
   * 网盘在线播放地址 → 插件自绘播放器：
   * 隐藏 webview 跑一次播放页拿到 m3u8 → 经本机 /hls 代理 → hls.js 喂给 <video>。
   * 成功的话倍速/进度/时间戳/转写和本地文件完全一样；失败退回内嵌浏览器。
   */
  async tryNetdiskNative(link, startAt, kind) {
    this.setStatus("解析网盘播放流…");
    // 每次尝试重新取分区里的百度 Cookie：用户可能刚在内嵌页面登录/换号
    try { this.plugin.resetBaiduCookieCache && this.plugin.resetBaiduCookieCache(); } catch (e) { /* ignore */ }
    const mode = kind || "play";
    this.showStageHint(mode === "share"
      ? "网盘分享链接：先看是不是你自己的分享，再在你网盘里找到这个文件取播放地址…"
      : "网盘播放页：正在取播放地址（要跑一次百度页面）…");
    const token = (this._netdiskToken = (this._netdiskToken || 0) + 1);
    try {
      let minted = null;
      let title = "";
      if (mode === "share") {
        // 只有本人的分享才能在自己网盘里定位到原文件；不是就返回 null，退回内嵌浏览器
        const hit = await this.plugin.resolveBaiduShareToHls(link.url, link.name);
        if (token !== this._netdiskToken || this.link !== link) return;
        if (!hit) throw new Error("这条分享不是你自己的（或找不到同名文件），只能在内嵌浏览器里看");
        minted = { url: hit.playlistUrl, text: hit.text };
        title = hit.name;
      } else {
        if (!this.plugin.baiduPlayPath(link.url)) throw new Error("这个网盘地址里没有文件路径（#/video?path=…）");
        minted = await this.plugin.mintBaiduHls(link.url);
        if (token !== this._netdiskToken || this.link !== link) return;
      }
      if (!minted || !minted.text) throw new Error("没取到播放地址（这个账号可能没有该文件的播放权限）");
      const src = await this.plugin.publishHls(minted.url, minted.text);
      // 标题用文件名：fetchMeta 对网盘只能给个占位名（页面是 JS 壳）
      if (!title) title = this.plugin.baiduPlayPath(link.url).split("/").pop() || "";
      if (!title) title = link.title || "网盘视频";
      link.mediaUrl = minted.url;
      link.title = title;
      this.updateMeta(link);
      this.mountNativePlayer(src, { startAt, title, hls: true });
      this.setStatus(mode === "share" ? "网盘直连播放（分享链接）" : "网盘直连播放");
      this.loadSummaryPanel().catch(() => {});
    } catch (e) {
      if (token !== this._netdiskToken || this.link !== link) return;
      // 不是本人分享这种「正常回落」不用报错打扰，直接进内嵌浏览器
      if (mode !== "share") vnsNotice(`网盘直连播放失败：${(e && e.message) || e}`, 9000);
      this.mountWebview(link, startAt);
    }
  }

  /** 播放器占据舞台时的单行提示（原生播放器没有 webview 那行 hint） */
  showStageHint(text) {
    if (!this.stage) return;
    this.webviewWarnEl = this.stage.createDiv({ cls: "vns-webview-hint", text });
  }

  attach(link, startAt) {
    this.link = link;
    if (this.episodeSelect) this.episodeSelect.hidden = true;
    this.notePath = null;
    this.lastKnownTime = 0;
    this._netdiskToken = (this._netdiskToken || 0) + 1;   // 作废上一次还没回来的网盘取流
    this.destroyHls();
    if (this.timer) clearInterval(this.timer);
    this.destroyPlayerChrome();
    this.resetStageAspect();
    this.stage.empty();
    this.stage.removeClass("is-webview");
    // 阅读模式：公众号 / 普通网页 —— 整块工作区只放原文，只保留底部三个按钮
    // （对应 styles.css 的 .vns-reader；抖音有沉浸模式、网盘后续单独处理）
    this.contentEl.toggleClass("vns-reader", ["weixin", "web"].includes(link.kind));
    this.contentEl.removeClass("vns-reader-doc");
    // 阅读模式底部按钮要避开 Obsidian 自己的状态栏（它盖在内容最底部）
    try {
      const sbEl = document.querySelector(".status-bar");
      const sbH = sbEl ? Math.round(sbEl.getBoundingClientRect().height) : 0;
      this.contentEl.style.setProperty("--vns-statusbar", (sbH > 0 ? sbH : 0) + "px");
    } catch (e) { /* ignore */ }



    this.webviewEl = null;
    this.webviewWarnEl = null;
    this.videoEl = null;
    this.audioEl = null;
    this.iframeEl = null;
    this.setStatus("加载中…");
    this.updateMeta(link);
    this.loadSummaryPanel().catch(() => {});
    this.hideQualityMenu();

    if (link.kind === "file") {
      const path0 = String(link.url || link.file?.path || "");
      const ext0 = path0.split(".").pop().toLowerCase();
      const vf0 = link.file || (path0 ? this.app.vault.getAbstractFileByPath(normalizePath(path0)) : null);
      const abs0 = vf0 instanceof TFile ? this.app.vault.adapter.getFullPath(vf0.path) : path0;
      if (ext0 === "pdf") {
        this.loadLocalPath(abs0, startAt);
        return;
      }
      if (DOC_TEXT_EXT.includes(ext0)) {
        this.loadLocalPath(abs0, startAt);
        return;
      }
      if (link.localStream) {
        this.urlInput.value = link.url;
        this.mountNativePlayer(link.localStream, { startAt, title: link.title });
        return;
      }
      const f = link.file || this.app.vault.getAbstractFileByPath(normalizePath(link.url));
      if (f instanceof TFile) {
        this.urlInput.value = f.path;
        this.mountNativePlayer(this.app.vault.getResourcePath(f), { startAt, title: link.title });
        return;
      }
      // 磁盘上的文件（不在 vault 里）：交给本机媒体服务
      if (/^[A-Za-z]:[\\/]/.test(String(link.url || ""))) { this.loadLocalPath(link.url, startAt); return; }
      this.showEmpty("文件不可读");
      this.setStatus("文件不可读");
      return;
    }

    if (link.kind === "douyin") {
      this.urlInput.value = link.url;
      // 抖音一律走直链原生播放：内嵌浏览器裁切 / 沉浸那套已移除
      this.loadDouyinNative(link, startAt);
      return;
    }

    // 网盘分享页是 JS 渲染的文件列表，没有「正文」可读：抓 HTML 只会得到空壳，
    // 所以不走阅读视图，直接进内嵌浏览器（链接里已带 ?pwd=，页面会自己解锁）
    if (link.kind === "netdisk") {
      this.urlInput.value = link.url;
      // 网盘自己的「在线播放」地址（/play/video#/video?path=…）：能换成 HLS 就进插件播放器，
      // 拿不到再退回内嵌浏览器。分享链接没有权限直接取流，仍然走内嵌浏览器。
      // 固定走插件播放器直连（设置页不再提供开关）
      if (this.plugin.isBaiduPlayUrl(link.url)) { this.tryNetdiskNative(link, startAt, "play"); return; }
      if (this.plugin.isBaiduShareUrl(link.url)) { this.tryNetdiskNative(link, startAt, "share"); return; }
      this.mountWebview(link, startAt);
      return;
    }

    if (["web", "weixin"].includes(link.kind)) {
      this.urlInput.value = link.url;
      // 默认只显示正文；想要原网页就在设置里切回「原网页」
      // 从笔记里点 source 进来时强制正文（opts.reader），不受设置影响
      if (this._forceReader || (this.plugin.settings.readerMode || "body") === "body") {
        this._forceReader = false;
        this.mountReaderBody(link);
        return;
      }
      if (this.plugin.settings.webviewPages !== false) {
        this.mountWebview(link, startAt);
        return;
      }
    }

    if (link.kind === "bilibili") this.refreshEpisodeSelect(link).catch(() => {});
    if (link.kind === "bilibili") {
      this.urlInput.value = link.url;
      this.loadBilibili(link, startAt);
      return;
    }

    if (link.kind === "direct") {
      this.urlInput.value = link.url;
      this.mountNativePlayer(link.url, { startAt, title: link.title });
      return;
    }

    const src = embedFor(link, startAt);
    this.urlInput.value = link.url;
    if (!src) {
      this.showEmpty(`${link.kind} 类型的链接无法内嵌播放，可「生成笔记」后跳浏览器观看`);
      this.setStatus("不支持内嵌播放");
      return;
    }
    this.mountIframe(src);
    this.setStatus("就绪");
  }

  /** 抖音：直链原生播放（0.9.9）；解析失败或用户点「抖音原页」时回退内嵌原页 */
  async loadDouyinNative(link, startAt) {
    const raw = String((link && link.url) || "");
    const m = raw.match(/(?:video|note)\/(\d{6,})/);
    const id = m ? m[1] : (raw.match(/(\d{6,})/) || [])[1];
    this.douyinUrls = null;
    this.douyinUrlIdx = 0;
    this._douyinReResolved = false;
    if (!id) {
      vnsNotice("抖音链接里没有作品 id，无法解析直链", 6000);
      this.setStatus("链接里没有作品 id");
      return;
    }
    this.setStatus("获取抖音直链…");
    let r = {};
    try { r = await this.plugin.resolveDouyinPlay(id); } catch (e) { r = { err: String((e && e.message) || e) }; }
    const urls = ((r && r.urls) || []).filter(Boolean);
    this.douyinUrls = urls.slice(0, 6);
    this.douyinUrlIdx = 0;
    if (!this.douyinUrls.length) {
      console.debug("[vns] 抖音直链解析失败", r && r.err);
      this.setStatus("抖音直链取不到");
      vnsNotice(`抖音直链取不到${(r && r.err) ? `（${r.err}）` : ""}，可到浏览器里看`, 8000);
      this.showEmpty("抖音直链没取到：先在抖音里登录一次再试，或直接到浏览器打开这条视频。");
      const openBtn = this.stage.createEl("button", { cls: "vns-empty-btn", text: "在浏览器打开" });
      openBtn.addEventListener("click", () => openExternalSafe(link.url));
      return;
    }
    this.mountNativePlayer(this.douyinUrls[0], {
      startAt,
      title: link.title,
      poster: this.plugin.coverUrlFor(link.id),
    });
    this.loadSummaryPanel().catch(() => {});
    this.setStatus("直链播放");
  }

  /** 抖音直链失效：换下一条；全部用完返回 false */
  retryDouyinUrl() {
    if (!(this.douyinUrls && this.douyinUrls.length)) return false;
    if (this.douyinUrlIdx + 1 >= this.douyinUrls.length) return false;
    this.douyinUrlIdx += 1;
    const at = this.currentTime() || 0;
    const base = this._nativeOpts || {};
    this.mountNativePlayer(this.douyinUrls[this.douyinUrlIdx], {
      startAt: at > 1 ? at : undefined,
      title: this.link && this.link.title,
      poster: base.poster || "",
      extraButtons: base.extraButtons || [],
    });
    return true;
  }

  /** 当前音量（原生播放器；webview 模式返回 1 不影响） */
  volumeNow() {
    return this.videoEl ? this.videoEl.volume : 1;
  }

  /** 创建自绘竖向音量条（纯 div，外观完全可控，不受原生控件样式干扰）
   *  返回 { root, setValue, getValue }；onInput(pct0to100) 在拖动时回调 */
  makeVolTrack(container, onInput) {
    const root = container.createDiv({ cls: "vns-vtrack" });
    root.createDiv({ cls: "vns-vtrack-rail" });
    const fill = root.createDiv({ cls: "vns-vtrack-fill" });
    const knob = root.createDiv({ cls: "vns-vtrack-knob" });
    let pct = 100;
    const H = 56;
    // 自绘滑块按 slider 角色补齐键盘 / 读屏语义；指针事件同时覆盖鼠标、触屏和触控笔
    root.setAttribute("role", "slider");
    root.setAttribute("tabindex", "0");
    root.setAttribute("aria-label", "音量");
    root.setAttribute("aria-valuemin", "0");
    root.setAttribute("aria-valuemax", "100");
    root.setAttribute("aria-valuenow", "100");
    root.setAttribute("aria-valuetext", "100%");
    const setValue = (v) => {
      pct = Math.min(100, Math.max(0, Number(v) || 0));
      fill.style.height = `${pct}%`;
      knob.style.bottom = `${pct}%`;
      root.setAttribute("aria-valuenow", String(Math.round(pct)));
      root.setAttribute("aria-valuetext", `${Math.round(pct)}%`);
      if (container && container.dataset) container.dataset.volNum = String(Math.round(pct));
    };
    let dragging = false;
    const fromRatio = (ratio) => {
      setValue(Math.min(1, Math.max(0, Number(ratio) || 0)) * 100);
      if (onInput) onInput(Math.round(pct));
    };
    const fromY = (clientY) => {
      const rect = root.getBoundingClientRect();
      fromRatio((rect.bottom - clientY) / H);
    };
    root.addEventListener("keydown", (ev) => {
      const dir = ev.key === "ArrowUp" || ev.key === "ArrowRight" ? 1 : ev.key === "ArrowDown" || ev.key === "ArrowLeft" ? -1 : 0;
      if (dir) { ev.preventDefault(); fromRatio((pct + dir * 5) / 100); return; }
      if (ev.key === "Home") { ev.preventDefault(); fromRatio(1); }
      else if (ev.key === "End") { ev.preventDefault(); fromRatio(0); }
    });
    root.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      ev.preventDefault(); ev.stopPropagation();
      try { root.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      dragging = true;
      fromY(ev.clientY);
    });
    root.addEventListener("pointermove", (ev) => { if (dragging) fromY(ev.clientY); });
    const endDrag = () => { dragging = false; };
    root.addEventListener("pointerup", endDrag);
    root.addEventListener("pointercancel", endDrag);
    root.addEventListener("lostpointercapture", endDrag);
    root.addEventListener("click", (ev) => ev.stopPropagation());
    setValue(100);
    return { root, setValue, getValue: () => pct };
  }

  /** 同步自绘竖轨 + 浮层数字 */
  syncVolTrack(track, v) {
    if (track && typeof track.setValue === "function") track.setValue((Number(v) || 0) * 100);
  }

  /** B站：直链原生播放，失败自动回退 iframe */
  async loadBilibili(link, startAt) {
    try {
      const stream = await this.plugin.resolveBiliStream(link);
      if (this.link !== link) return;
      this.biliStream = stream;
      this.setStatus("已解析直链，正在加载…");
      const extraButtons = [{
        label: "B站原页",
        title: "切到 B站内嵌播放器（可看弹幕、评论）",
        fn: () => this.switchToBiliEmbed(),
      }];
      if (stream.mode === "dash") {
        const pick = this.plugin.pickDashStream(stream, stream.current);
        if (!pick.videoUrl) throw new Error("DASH 没有可用视频流");
        const vUrl = await this.plugin.mediaProxyUrl(pick.videoUrl, pick.videoBackups);
        const aUrl = pick.audioUrl ? await this.plugin.mediaProxyUrl(pick.audioUrl, pick.audioBackups) : "";
        if (this.link !== link) return;
        this.mountNativePlayer(vUrl, {
          startAt,
          title: link.title,
          audioSrc: aUrl,
          qualities: stream.qualities,
          currentQn: pick.qn,
          extraButtons,
        });
      } else {
        const first = stream.durl[0];
        if (!first || !first.url) throw new Error("没有可用播放地址");
        const dUrl = await this.plugin.mediaProxyUrl(first.url, first.backupUrl || first.backup_url);
        if (this.link !== link) return;
        this.mountNativePlayer(dUrl, {
          startAt,
          title: link.title,
          qualities: stream.qualities,
          currentQn: stream.current,
          extraButtons,
        });
      }
      this.setStatus("就绪");
    } catch (e) {
      if (this.link !== link) return;
      try {
        nodeFs.writeFileSync(
          nodePath.join(nodeOs.tmpdir(), "vns-bili-fail.json"),
          JSON.stringify({
            at: new Date().toISOString(),
            version: this.plugin.manifest.version,
            bvid: link.id,
            page: link.page || 1,
            err: String((e && e.message) || e),
            refererOk: !!this.plugin._biliRefererOk,
            hasCookie: !!this.plugin.biliCookieHeader(),
            cid: link.cid || "",
          }, null, 2),
        );
      } catch (e2) { /* ignore */ }
      console.debug("[vns] B站 直链失败，回退 iframe", e.message);
      this.setStatus("直链失败，已回退内嵌播放器");
      if (!this.plugin._biliRefererOk) {
        vnsNotice(`B站 直链失败（Referer 注入未生效，这是 Electron 权限问题）：${e.message}`, 10000);
      } else {
        vnsNotice(`B站 直链解析失败，已回退内嵌播放器：${e.message}`, 8000);
      }
      this.biliStream = null;
      this.mountIframe(embedFor(link, startAt));
    }
  }

  /** 原生直链 → B站 内嵌播放器（保留进度） */
  switchToBiliEmbed() {
    if (!this.link) return;
    const t = this.currentTime() || 0;
    this.biliStream = null;
    this.mountIframe(embedFor(this.link, t));
    this.setStatus("B站原页（内嵌）");
    this.loadSummaryPanel().catch(() => {});
  }

  /** 切换 B站 画质 */
  async switchBiliQuality(qn) {
    if (!this.link || this.link.kind !== "bilibili") return;
    this.hideQualityMenu();
    const current = this.videoEl ? this.videoEl.currentTime : this.lastKnownTime;
    const wasPlaying = this.videoEl ? !this.videoEl.paused : false;
    try {
      const stream = await this.plugin.resolveBiliStream(this.link, qn);
      this.biliStream = stream;
      if (stream.mode === "dash") {
        const pick = this.plugin.pickDashStream(stream, qn);
        if (!pick.videoUrl) throw new Error(`${biliQualityLabel(qn)} 没有可用流`);
        const vUrl = await this.plugin.mediaProxyUrl(pick.videoUrl, pick.videoBackups);
        const aUrl = pick.audioUrl ? await this.plugin.mediaProxyUrl(pick.audioUrl, pick.audioBackups) : "";
        this.mountNativePlayer(vUrl, {
          startAt: current,
          title: this.link.title,
          audioSrc: aUrl,
          qualities: stream.qualities,
          currentQn: pick.qn,
          autoplay: wasPlaying,
        });
      } else {
        this.mountNativePlayer(stream.durl[0].url, {
          startAt: current,
          title: this.link.title,
          qualities: stream.qualities,
          currentQn: stream.current,
          autoplay: wasPlaying,
        });
      }
      this.setStatus(`已切换到 ${biliQualityLabel(qn)}`);
    } catch (e) {
      vnsNotice(`切换画质失败：${e.message}`, 6000);
    }
  }

  async refreshEpisodeSelect(link) {
    const select = this.episodeSelect;
    if (!select) return;
    const meta = await this.plugin.fetchMeta(link);
    let episodes = meta.biliEpisodes || [];
    if (!episodes.length && this.link === link) {
      const pages = await this.plugin.biliPageList(link);
      episodes = pages.map((part) => ({ url: biliVideoUrl(link.id, part.page), label: biliPartLabel(part) }));
    }
    if (this.link !== link || !episodes.length) return;
    fillBiliEpisodeSelect(select, episodes, link);
    select.hidden = episodes.length < 2;
  }

  /** 内嵌 webview 播放：抖音、以及 iframe 常被 X-Frame-Options / 反嵌脚本挡住的普通网页 */
  mountWebview(link, startAt) {
    const url = link.url;
    link.url = url;
    this.stage.addClass("is-webview");
    const hint = link.kind === "netdisk"
      ? `${netdiskSite(url)}分享页加载中（链接里带提取码时会自动解锁；点视频文件即可播放，需要登录就在页面里登录一次；登录后重新打开这个链接即可切回插件播放器）…`
      : "网页加载中（内嵌浏览器，可播放被 iframe 拦截的视频）…";
    this.webviewWarnEl = this.stage.createDiv({ cls: "vns-webview-hint", text: hint });
    this.webviewEl = this.plugin.createDouyinWebview(this.stage, url, link.kind);
    this.webviewEl.addEventListener("did-fail-load", (ev) => {
      if (ev && (ev.errorCode === -3 || ev.errorCode === 0)) return;
      if (this.webviewWarnEl) this.webviewWarnEl.setText(`页面加载失败：${ev && ev.errorDescription}`);
    });
    this.webviewEl.addEventListener("dom-ready", () => {
      this.applySavedVolume();
      this.installWebviewKeys();
      setTimeout(() => this.installWebviewKeys(), 1200);
      setTimeout(() => this.applySavedVolume(), 2500);
      this.onWebviewReady(link, startAt);
      if (link.kind === "netdisk") this.installNetdiskAssist(link);
      // 页面每次加载/跳转都会新建 <video>，倍速要重新补一次
      const savedRate = Number(this.plugin.settings.playRate) || 1;
      if (Math.abs(savedRate - 1) > 0.01) setTimeout(() => this.applyWvRate(savedRate), 2200);
    });
    this.webviewEl.addEventListener("did-finish-load", () => {
      this.installWebviewKeys();
      if (link.kind === "netdisk") this.installNetdiskAssist(link);
    });
    this.mountWebviewControls();
    this.startTick(1000);
    this.updateClock();
  }

  /**
   * 网盘分享页小修补（目前针对百度）：
   *  1) 页面点视频/文件是 window.open 新窗口，Electron webview 里会被拦掉 —— 改成当前页跳转，
   *     这样预览播放器能留在 webview 里，后面的 <video> 轮询才拿得到地址。
   *  2) 万一还停在「请输入提取码」，替用户把 pwd 填上并提交（URL 带 ?pwd= 时百度通常自己会做）。
   *  3) 顺手把分享名读回来当标题，免得标题栏只有一串分享码。
   */
  installNetdiskAssist(link) {
    if (!this.webviewEl || !/pan\.baidu\.com/i.test(link.url)) return;
    const code = JSON.stringify(link.pwd || "");
    const js = `(() => {
      if (!window.__vnsNetdisk) {
        window.__vnsNetdisk = 1;
        const rawOpen = window.open;
        window.open = function (u) {
          if (typeof u === 'string' && u) { location.href = u; return null; }
          return rawOpen ? rawOpen.apply(window, arguments) : null;
        };
        document.addEventListener('click', (e) => {
          const a = e.target && e.target.closest ? e.target.closest('a[target=_blank]') : null;
          if (a && a.href) { e.preventDefault(); location.href = a.href; }
        }, true);
      }
      const pwd = ${code};
      const inp = document.querySelector('#accessCode, input[type=password]');
      if (inp && pwd && !inp.value) {
        inp.value = pwd;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        const btn = document.querySelector('#submitBtn, .g-submit, input[type=submit]');
        if (btn) btn.click();
      }
      const el = document.querySelector('.share-name, .filename');
      return JSON.stringify({
        name: el ? (el.textContent || '').trim().slice(0, 80) : '',
        pwdBox: !!document.querySelector('#accessCode, input[type=password]'),
        // 只认真有画面的 <video>：百度所有者视图里那个空壳 <video> 不能算「找到播放器」
        video: Array.from(document.querySelectorAll('video')).some((x) => x.videoWidth > 0),
      });
    })()`;
    const tick = async () => {
      if (!this.webviewEl || this.link !== link) return;
      const raw = await this.webviewExec(js);
      if (!raw) return;
      try {
        const st = JSON.parse(raw);
        const placeholder = `${netdiskSite(link.url)}分享`;
        if (st.name && this.link && (!this.link.title || this.link.title === placeholder)) {
          this.link.title = st.name;
          this.updateMeta(this.link);
        }
        if (this.webviewWarnEl && st.video) this.webviewWarnEl.setText("找到播放器：可以直接打时间戳 / 生成笔记");
      } catch (e) { /* 页面还没渲染好 */ }
    };
    [0, 800, 2000, 4000].forEach((d) => setTimeout(tick, d));
  }

  /** 统一定时器入口：重复挂载时先清掉旧的，避免多个 interval 同时 tick */
  startTick(ms) {
    if (this.timer) { try { clearInterval(this.timer); } catch (e) { /* ignore */ } }
    this.timer = setInterval(() => this.tick(), ms);
  }

  resetStageAspect() {
    this.stageAspect = 0;
    if (!this.stage) return;
    this.stage.style.width = "";
    this.stage.style.height = "";
  }

  async onWebviewReady(link, startAt) {
    const wv = this.webviewEl;
    if (!wv) return;
    this.setStatus("内嵌页面已就绪，正在找播放器…");
    try {
      await wv.executeJavaScript(
        "(() => { const v = document.querySelector('video'); if (v) { v.muted = false; v.play().catch(() => {}); } return 1; })()", true);
    } catch (e) { /* 页面可能还没渲染完，轮询里会再试 */ }
    if (startAt > 2) this.webviewSeek(startAt);

    const started = Date.now();
    const poll = async () => {
      if (!this.webviewEl || this.webviewEl !== wv || !this.link) return;
      const st = await this.plugin.readDouyinState(wv);
      const media = this.plugin.pickDouyinMedia(st);
      if (media) {
        this.link.mediaUrl = media;
        if (st.dur) this.link.duration = st.dur;
        if (this.webviewWarnEl) {
          this.webviewWarnEl.setText(`已连通播放器${st.dur ? `（${fmtTime(st.dur)}）` : ""}：可直接打时间戳 / 生成笔记`);
        }
        this.setStatus("就绪");
        if (link.kind === "douyin") this.plugin.harvestDouyinCookies(wv).catch(() => {});
        return;
      }
      if (Date.now() - started < 25000) {
        if (this.webviewWarnEl && /加载中/.test(this.webviewWarnEl.textContent || "")) {
          this.webviewWarnEl.setText("页面已加载，等待播放器就绪…（点一下画面里的播放键会更快）");
        }
        setTimeout(poll, 900);
      } else {
        if (link.kind === "douyin") this.plugin.harvestDouyinCookies(wv).catch(() => {});
        if (!(st && st.hasVideo)) this.setStatus("没找到可播放的画面");
        if (this.webviewWarnEl) {
          this.webviewWarnEl.setText(link.kind === "netdisk"
            ? "没拿到能播的流：百度对未登录只给 90 秒试看，登录成分享者本人时又只给「管理视图」。要看完整版先「保存到网盘」，再从网盘打开或下载到本地播放"
            : (st && st.hasVideo
              ? "有播放器但还没拿到地址：点一下画面里的播放键试试"
              : "页面已加载（没找到 <video>）：视频可能需要登录或点播放"));
        }
      }
    };
    setTimeout(poll, 700);
  }

  /** 在 webview 里执行一段 JS（失败静默返回 null） */
  /**
   * 阅读视图「只显示正文」：抓页面 → 抽正文 → 清洗后直接渲染。
   * 抽不出来（登录墙 / 纯 JS 壳）就退回原网页 webview，不让用户对着空白。
   */
  async mountReaderBody(link) {
    this.contentEl.addClass("vns-reader");
    this.contentEl.removeClass("vns-reader-doc");
    const wrap = this.stage.createDiv({ cls: "vns-reader-body" });
    // 关键：把第三方 HTML 关进 Shadow DOM。
    // Obsidian 自己的主题规则进不到影子树里（这才是深色主题下文字发白的根源），
    // 反过来站点的样式也污染不到 Obsidian。CSS 变量仍然会继承进来。
    const shadow = (typeof wrap.attachShadow === "function") ? wrap.attachShadow({ mode: "open" }) : wrap;
    const tipEl = document.createElement("div");
    tipEl.className = "vns-doc-tip";
    tipEl.textContent = "正在提取正文…";
    const styleEl = document.createElement("style");
    styleEl.textContent = READER_SHADOW_CSS;
    // 用 Obsidian 自己阅读区的**实际计算色**做基准。
    // 深色主题下 --text-normal 未必等于正文观感色（部分主题单独覆写了 markdown 区），
    // 直接取 computedStyle 最稳。
    try {
      const probe = document.querySelector(".markdown-preview-view, .markdown-reading-view, .markdown-source-view, .cm-content")
        || document.body;
      const cs = getComputedStyle(probe);
      const extra = [];
      // 文字色与背景色必须取自同一个元素（Obsidian 阅读区）：
      // 以前背景取 document.body（在 Obsidian 里常是 transparent/错误色），
      // 字色取阅读区 → 字色与背景来源脱节，会出现黑字白底 / 浅字白底等对比度问题。
      if (cs && cs.color) extra.push(`.vns-doc-host.vns-doc-host { color: ${cs.color}; }`);
      const probeBg = cs ? cs.backgroundColor : "";
      if (probeBg && probeBg !== "rgba(0, 0, 0, 0)" && probeBg !== "transparent") {
        extra.push(`.vns-doc-host { background: ${probeBg}; }`);
      }
      extra.push(".vns-doc-host.vns-doc-host * { color: inherit; -webkit-text-fill-color: currentColor; opacity: 1; }");
      extra.push(".vns-doc-host.vns-doc-host a { color: var(--link-color); -webkit-text-fill-color: var(--link-color); }");
      extra.push(".vns-doc-host.vns-doc-host th, .vns-doc-host.vns-doc-host td { color: inherit; }");
      styleEl.textContent = READER_SHADOW_CSS + "\n" + extra.join("\n");
    } catch (e) { /* 取不到就用主题变量兜底 */ }
    const setTip = (t) => { try { tipEl.textContent = t; } catch (e) { /* ignore */ } };
    try { shadow.replaceChildren(styleEl, tipEl); } catch (e) { try { wrap.setText(tipEl.textContent); } catch (e2) { /* ignore */ } }

    this.setStatus("正在提取正文…");
    const token = (this._readerToken = (this._readerToken || 0) + 1);
    const alive = () => token === this._readerToken;
    try {
      let html = "";
      try { html = await this.plugin.requestHtml(link.url); } catch (e) { html = ""; }
      if (!alive()) return;
      let clean = extractMainHtml(html, link.url);
      let textLen = htmlToText(clean).replace(/\s+/g, "").length;
      if (textLen < 200) {
        const t0 = Date.now();
        const tick = setInterval(() => {
          if (!alive()) { clearInterval(tick); return; }
          setTip(`用浏览器渲染中…（${Math.round((Date.now() - t0) / 1000)}s）`);
        }, 1000);
        setTip("用浏览器渲染中…（0s）");
        this.setStatus("用浏览器渲染中…");
        try {
          const viaWv = await this.plugin.fetchHtmlViaWebview(link.url, 8000);
          const clean2 = extractMainHtml(viaWv, link.url);
          const len2 = htmlToText(clean2).replace(/\s+/g, "").length;
          if (len2 > textLen) { clean = clean2; textLen = len2; }
        } finally { clearInterval(tick); }
      }
      if (!alive()) return;
      if (!clean) throw new Error("没提取到正文（可能需要登录）");
      const host = document.createElement("article");
      host.className = "vns-doc-host";
      host.innerHTML = clean;
      try { shadow.replaceChildren(styleEl, host); } catch (e) {
        // Shadow DOM 挂不上就当提取失败：clean 是第三方 HTML，不能直接塞进 Obsidian 主文档
        throw new Error("阅读器容器不可用");
      }
      // 链接走系统浏览器
      const links = (shadow.querySelectorAll ? shadow : wrap).querySelectorAll("a[href]");
      links.forEach((a) => {
        a.addEventListener("click", (ev) => {
          ev.preventDefault();
          openExternalSafe(a.getAttribute("href"));
        });
      });
      this.setStatus(textLen >= 200 ? `正文 ${textLen} 字` : `正文较短（${textLen} 字），可能被登录墙截断`);
    } catch (e) {
      if (!alive()) return;
      try { this.stage.empty(); } catch (e2) { /* ignore */ }
      vnsNotice("没能只提取正文，已回退到原网页：" + ((e && e.message) || e), 8000);
      this.mountWebview(link, 0);
    }
  }

  async webviewExec(code) {    const wv = this.webviewEl;
    if (!wv || typeof wv.executeJavaScript !== "function") return null;
    try { return await wv.executeJavaScript(code, true); } catch (e) { return null; }
  }

  /** 页面里可能有好几个 video（信息流/广告），取面积最大的那个 */
  webviewPickVideo() {
    return "const vids = Array.from(document.querySelectorAll('video')).filter((x) => x.videoWidth > 0 && x.videoHeight > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight)); const v = vids[0] || document.querySelector('video');";
  }

  /**
   * 把快捷键装进 webview 自己的页面里。
   * 关键：焦点一旦落进 guest 页面，宿主的 keydown 收不到任何按键，
   * 所以必须由页面内部监听（键位跟着设置里的 playerKeys 走），宿主侧只作兜底。
   * 页面里还挂 window.__vnsHoldStart/__vnsHoldEnd，焦点不在 guest 时宿主的长按通过它触发。
   */
  installWebviewKeys() {
    const keymap = playerShortcutMap(this.plugin.settings);
    const holdOn = playerHoldSeekOn(this.plugin.settings);
    const factor = playerHoldFactor(this.plugin.settings);
    const sig = JSON.stringify([keymap, holdOn, factor]);
    const js = `(() => {
      const SIG = ${JSON.stringify(sig)};
      if (window.__vnsKeySig === SIG && window.__vnsKeyCleanup) return 'already';
      if (window.__vnsKeyCleanup) { try { window.__vnsKeyCleanup(); } catch (err) {} window.__vnsKeyCleanup = null; }
      window.__vnsKeySig = SIG;
      window.__vnsKeyInstalled = true;
      const MAP = ${JSON.stringify(keymap)};
      const HOLD_ON = ${holdOn ? "true" : "false"};
      const FACTOR = ${factor};
      const DELAY = ${PLAYER_HOLD_DELAY_MS};
      const TICK = ${PLAYER_HOLD_TICK_MS};
      const pick = () => { ${this.webviewPickVideo()} return v || null; };
      const isText = (t) => {
        const tag = t && t.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable);
      };
      let pending = '', timer = null, hold = null;
      const endHold = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        const h = hold;
        hold = null;
        pending = '';
        if (!h) return;
        if (h.tick) clearInterval(h.tick);
        const v = pick();
        if (!v) return;
        if (h.mode === 'rate') { try { v.playbackRate = h.prevRate || 1; } catch (err) {} }
        else if (h.wasPlaying) { try { v.play().catch(() => {}); } catch (err) {} }
      };
      const startHold = (dir) => {
        if (!HOLD_ON || hold) return;
        const v = pick(); if (!v) return;
        const base = Number(v.playbackRate) || 1;
        const speed = Math.min(8, Math.max(1, Math.round(base * FACTOR * 100) / 100));
        if (dir === 'forward' && !v.paused) {
          hold = { dir, mode: 'rate', prevRate: base, tick: null, wasPlaying: false };
          try { v.playbackRate = speed; } catch (err) {}
          return;
        }
        const wasPlaying = dir === 'back' ? !v.paused : false;
        if (dir === 'back') { try { v.pause(); } catch (err) {} }
        const step = speed * (TICK / 1000);
        const st = { dir, mode: 'scrub', prevRate: 1, tick: null, wasPlaying };
        st.tick = setInterval(() => {
          const el = pick();
          if (!el) { endHold(); return; }
          try {
            const d = (el.duration && isFinite(el.duration)) ? el.duration : 1e9;
            el.currentTime = Math.max(0, Math.min(d, (el.currentTime || 0) + (dir === 'forward' ? step : -step)));
          } catch (err) {}
        }, TICK);
        hold = st;
      };
      window.__vnsHoldStart = startHold;
      window.__vnsHoldEnd = () => endHold();
      const onKeyDown = (e) => {
        if (e && e.__vnsKeyHandled) return;
        if (isText(e.target)) return;
        const action = MAP[e.code || ''];
        if (!action) return;
        try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
        try { e.__vnsKeyHandled = true; } catch (err) {}
        if (e.repeat) return;
        if (action === 'seekBack' || action === 'seekForward') {
          endHold();
          pending = action;
          const v = pick();
          if (v) {
            try {
              const d = (v.duration && isFinite(v.duration)) ? v.duration : 1e9;
              v.currentTime = Math.max(0, Math.min(d, (v.currentTime || 0) + (action === 'seekForward' ? 5 : -5)));
            } catch (err) {}
          }
          if (HOLD_ON) {
            timer = setTimeout(() => {
              timer = null;
              if (pending !== action) return;
              startHold(action === 'seekForward' ? 'forward' : 'back');
            }, DELAY);
          }
          return;
        }
        if (action === 'playPause') {
          const v = pick(); if (!v) return;
          if (v.paused) { v.muted = false; v.play().catch(() => {}); }
          else { v.pause(); setTimeout(() => { try { if (v && !v.paused) v.pause(); } catch (err) {} }, 350); }
          return;
        }
        if (action === 'volumeUp' || action === 'volumeDown') {
          const v = pick(); if (!v) return;
          const base = v.muted ? 0 : (v.volume || 0);
          const nv = Math.min(1, Math.max(0, Math.round((base + (action === 'volumeUp' ? 0.05 : -0.05)) * 100) / 100));
          v.volume = nv;
          if (nv > 0) v.muted = false;
          return;
        }
        if (action === 'mute') { const v = pick(); if (!v) return; v.muted = !v.muted; return; }
      };
      const onKeyUp = (e) => {
        if (!pending && !hold) return;
        const action = MAP[e.code || ''] || '';
        if (action === pending) { endHold(); }
      };
      const onBlur = () => endHold();
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('keyup', onKeyUp, true);
      window.addEventListener('blur', onBlur);
      window.__vnsKeyCleanup = () => {
        try { window.removeEventListener('keydown', onKeyDown, true); } catch (err) {}
        try { window.removeEventListener('keyup', onKeyUp, true); } catch (err) {}
        try { window.removeEventListener('blur', onBlur); } catch (err) {}
        endHold();
      };
      return 'installed';
    })()`;
    this.webviewExec(js).catch(() => {});
  }

  webviewSeek(sec, opts) {
    const s = Math.max(0, sec || 0);
    this.lastKnownTime = s;
    const keep = !!(opts && opts.keepState);
    // 键盘单步/长按走 keepState：保持原来的播放/暂停状态，不因跳转自动开始播放
    this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { ${keep ? "" : "v.muted = false; "}v.currentTime = ${s}; ${keep ? "" : "v.play().catch(() => {}); "}return 1; } return 0; })()`);
  }

  /** 抖音/网页 webview 播放时的常驻控制条：播放暂停 / ±5 秒 / 静音 / 音量 */
  mountWebviewControls() {
    this.destroyWebviewControls();
    if (!this.stage) return;
    const bar = this.stage.createDiv({ cls: "vns-wv-ctl" });
    this.wvCtl = bar;
    this.wireWebviewCtlAutoHide(bar);
    const mk = (label, title, fn) => {
      const b = bar.createEl("button", { cls: "vns-ctl-btn", text: label });
      if (title) b.title = title;
      b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(); });
      return b;
    };
    const keyHint = (id) => playerShortcutText(this.plugin.settings, id);
    this.wvBackBtn = mk("−5s", `后退 5 秒（${keyHint("seekBack")}）`, () => this.webviewSeek(Math.max(0, (this.lastKnownTime || 0) - 5)));
    this.wvPlayBtn = mk("", `播放 / 暂停（${keyHint("playPause")}）`, () => this.webviewTogglePlay());
    setCtlIcon(this.wvPlayBtn, "pause");
    this.wvFwdBtn = mk("+5s", `前进 5 秒（${keyHint("seekForward")}）`, () => this.webviewSeek((this.lastKnownTime || 0) + 5));
    const volWrap = bar.createDiv({ cls: "vns-wv-vol" });
    this.wvMuteBtn = mk("", `静音（${keyHint("mute")}）`, () => this.webviewToggleMute());
    setCtlIcon(this.wvMuteBtn, "volume-2");
    this.wvVolSlider = this.makeVolTrack(volWrap, (pct) => this.webviewSetVolume(pct / 100));
    this.wvVolLabel = null;   // 数字显示在浮层内，不再需要旁边横排标签
    // 倍速：百度/抖音页面的播放器只认 guest 里的 playbackRate，按钮改了它就等于换了统一播放器的倍速
    const savedRate = Number(this.plugin.settings.playRate) || 1;
    this.wvRate = savedRate;
    this.wvRateBtn = mk(rateText(savedRate), "播放速度", () => this.cycleWvRate());
    this.wvStateTimer = setInterval(() => this.syncWebviewState(), 800);
    this.bindWebviewKeys();
  }

  /** 键盘（webview 控制条聚焦时）：动作跟随设置里的快捷键；长按左右键 = 快退 / 倍速快进 */
  bindWebviewKeys() {
    if (!this._wvKeys) {
      this._wvKeys = createPlayerKeys({
        actionOf: (code) => (this.webviewEl ? playerShortcutAction(code, this.plugin.settings) : ""),
        onAction: (action) => {
          if (action === "playPause") this.webviewTogglePlay();
          else if (action === "seekBack") this.webviewSeek(Math.max(0, (this.lastKnownTime || 0) - 5), { keepState: true });
          else if (action === "seekForward") this.webviewSeek((this.lastKnownTime || 0) + 5, { keepState: true });
          else if (action === "volumeUp") this.webviewSetVolume((((this.wvVolSlider && this.wvVolSlider.getValue()) || 100) + 5) / 100);
          else if (action === "volumeDown") this.webviewSetVolume((((this.wvVolSlider && this.wvVolSlider.getValue()) || 100) - 5) / 100);
          else if (action === "mute") this.webviewToggleMute();
        },
        onHoldStart: (dir) => this.webviewHoldStart(dir),
        onHoldEnd: () => this.webviewHoldEnd(),
        holdEnabled: () => playerHoldSeekOn(this.plugin.settings),
      });
    }
    this._keyCtl = this._wvKeys;
    if (!this._wvKeyBound) {
      this._wvKeyBound = true;
      if (this.containerEl) {
        this.registerDomEvent(this.containerEl, "keydown", (ev) => { if (this.webviewEl && this._wvKeys) this._wvKeys.onKeyDown(ev); });
        // 焦点离开播放器（比如点进 guest 页面 / 别的窗格）时结束可能还在进行的长按
        this.containerEl.addEventListener("blur", () => { if (this._wvKeys) this._wvKeys.cancel(); }, true);
      }
    }
    this.registerWebviewScopeKeys();
  }

  /** 把当前键位表里还没登记过的键补进 Obsidian scope（改了设置后不用重开播放器；旧键回调会因没映射自动放行） */
  registerWebviewScopeKeys() {
    if (this.scope && typeof this.scope.register === "function") {
      this._wvScopeKeys = this._wvScopeKeys || new Set();
      for (const code of Object.keys(playerShortcutMap(this.plugin.settings))) {
        const name = keyScopeName(code);
        if (!name || this._wvScopeKeys.has(name)) continue;
        this._wvScopeKeys.add(name);
        try {
          this.scope.register([], name, (ev) => { const hit = this.webviewEl && this._wvKeys ? this._wvKeys.onKeyDown(ev) : false; return hit ? false : true; });
        } catch (e) { this._wvScopeKeys.delete(name); }
      }
    }
  }

  /** 焦点不在 guest 页面里时，宿主的长按快进/快退交给页面里挂的 __vnsHoldStart/__vnsHoldEnd */
  webviewHoldStart(dir) {
    const call = dir === "forward" ? "window.__vnsHoldStart('forward')" : "window.__vnsHoldStart('back')";
    this.webviewExec(`(() => { try { if (typeof window.__vnsHoldStart === 'function') { ${call}; return 1; } } catch (e) {} return 0; })()`).catch(() => {});
  }

  webviewHoldEnd() {
    this.webviewExec("(() => { try { if (typeof window.__vnsHoldEnd === 'function') window.__vnsHoldEnd(); } catch (e) {} return 1; })()").catch(() => {});
  }

  /** webview 控制条自动隐藏：光标移出播放区、或静止 1.5s 就淡出（CSS: .vns-wv-idle） */
  wireWebviewCtlAutoHide(bar) {
    const stage = this.stage;
    if (!stage || !bar) return;
    const hide = () => {
      clearTimeout(this._wvIdleTimer);
      this._wvIdleTimer = null;
      if (!this._wvBarHover) stage.addClass("vns-wv-idle");
    };
    const wake = () => {
      stage.removeClass("vns-wv-idle");
      clearTimeout(this._wvIdleTimer);
      this._wvIdleTimer = setTimeout(hide, 1500);
    };
    this._wvWake = wake;
    this._wvHide = hide;
    bar.addEventListener("mouseenter", () => { this._wvBarHover = true; stage.removeClass("vns-wv-idle"); clearTimeout(this._wvIdleTimer); });
    bar.addEventListener("mouseleave", () => { this._wvBarHover = false; wake(); });
    // stage 是常驻的，只绑一次监听，靠 _wvWake/_wvHide 指向当前这条控制条
    if (!this._wvCtlWired) {
      this._wvCtlWired = true;
      stage.addEventListener("mousemove", () => { if (this._wvWake) this._wvWake(); });
      stage.addEventListener("mouseleave", () => { if (this._wvHide) this._wvHide(); });
    }
    wake();
  }

  destroyWebviewControls() {
    if (this._wvKeys) { try { this._wvKeys.cancel(); } catch (e) { /* ignore */ } }
    if (this._keyCtl === this._wvKeys) this._keyCtl = null;
    if (this.wvStateTimer) { clearInterval(this.wvStateTimer); this.wvStateTimer = null; }
    if (this._wvIdleTimer) { clearTimeout(this._wvIdleTimer); this._wvIdleTimer = null; }
    this._wvWake = null;
    this._wvHide = null;
    this._wvBarHover = false;
    if (this.stage) this.stage.removeClass("vns-wv-idle");
    if (this.wvCtl) { try { this.wvCtl.remove(); } catch (e) { /* ignore */ } this.wvCtl = null; }
    this.wvPlayBtn = null;
    this.wvMuteBtn = null;
    this.wvVolSlider = null;
    this.wvVolLabel = null;
  }

  async syncWebviewState() {
    if (!this.webviewEl || !this.wvPlayBtn) return;
    this._wvTick = (this._wvTick || 0) + 1;
    // 页面重载/SPA 重渲染后快捷键会丢，定期补装（每 5 次轮询）
    if (this._wvTick % 5 === 1) { this.installWebviewKeys(); this.registerWebviewScopeKeys(); }
    const raw = await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (!v) return ''; return JSON.stringify({ p: v.paused, m: v.muted, vol: v.volume, t: v.currentTime, d: v.duration, uv: (typeof window.__vnsUserVol === 'number' ? window.__vnsUserVol : -1) }); })()`);
    if (!raw) return;
    let st = null;
    try { st = JSON.parse(raw); } catch (e) { return; }
    if (!st) return;
    if (this.wvPlayBtn) setCtlIcon(this.wvPlayBtn, st.p ? "pause" : "play");
    if (this.wvMuteBtn) setCtlIcon(this.wvMuteBtn, (st.m || !st.vol) ? "volume-x" : "volume-2");
    const vol = Number(st.vol);
    if (this.wvVolSlider && !this.wvVolSlider.root.matches(":active")) {
      this.wvVolSlider.setValue((Number.isFinite(vol) ? vol : 0) * 100);
    }
    // 用户是在页面里用 ↑↓ 调的音量：同步回设置，下次自动套用
    if (typeof st.uv === "number" && st.uv >= 0 && Math.abs(Number(this.plugin.settings.wvVolume) - st.uv) > 0.02) {
      this.plugin.settings.wvVolume = st.uv;
      clearTimeout(this._wvVolSaveT);
      this._wvVolSaveT = setTimeout(() => { this.plugin.saveSettings().catch(() => {}); }, 900);
    }
    // 换了个视频（时间归零）时把用户设定过的音量补回去
    if (typeof st.t === "number" && typeof this._wvLastT === "number" && st.t < 0.8 && this._wvLastT > 3) {
      this.applySavedVolume();
    }
    if (typeof st.t === "number" && st.t >= 0) { this.lastKnownTime = st.t; this._wvLastT = st.t; }
  }

  async webviewTogglePlay() {
    const r = await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (!v) return 'novideo'; if (!v.paused) { v.pause(); return 'paused'; } v.muted = false; v.play().catch(() => {}); return 'played'; })()`);
    if (r === "paused") {
      // 有些页面会在暂停后自己续播，再补一次
      setTimeout(() => this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v && !v.paused) v.pause(); return 1; })()`), 400);
    }
    setTimeout(() => this.syncWebviewState(), 200);
  }

  async webviewToggleMute() {
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 0.8; } return 1; })()`);
    setTimeout(() => this.syncWebviewState(), 150);
  }

  /** 把用户上次设定的音量补到当前视频上（音量为 0 视为静音） */
  async applySavedVolume() {
    const want = Math.min(1, Math.max(0, Number(this.plugin.settings.wvVolume)));
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.volume = ${Number.isFinite(want) ? want : 1}; if (v.volume > 0) v.muted = false; } return 1; })()`);
  }

  async webviewSetVolume(vol) {
    const v = Math.min(1, Math.max(0, Number(vol) || 0));
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.volume = ${v}; v.muted = ${v <= 0 ? "true" : "false"}; } return 1; })()`);
    this.plugin.settings.wvVolume = v;
    this.syncVolTrack(this.wvVolSlider, v);
    if (this.wvVolLabel) this.wvVolLabel.setText(`${Math.round(v * 100)}%`);
    clearTimeout(this._wvVolSaveT);
    this._wvVolSaveT = setTimeout(() => { try { this.plugin.saveSettings(); } catch (e) { /* ignore */ } }, 800);
    setTimeout(() => this.syncWebviewState(), 120);
  }

  /**
   * 倍速：内嵌页面里的播放器（百度 HLS / 抖音 MSE）都认 <video>.playbackRate，
   * 直接改 guest 里那个元素就行，不用把流搬进插件自己的播放器。
   */
  applyWvRate(next) {
    const r = Math.min(4, Math.max(0.25, Number(next) || 1));
    this.wvRate = r;
    if (this.wvRateBtn) this.wvRateBtn.setText(rateText(r));
    this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) v.playbackRate = ${r}; return 1; })()`);
    // 百度网盘这类页面会把 playbackRate 钉死在 1（自己的 ratechange 立刻重置，反打也压不住），
    // 所以回读一次：没生效就把按钮改回实际值并说明，别让按钮骗人
    clearTimeout(this._wvRateCheck);
    this._wvRateCheck = setTimeout(async () => {
      const raw = await this.webviewExec(`(() => { ${this.webviewPickVideo()} return v ? String(v.playbackRate) : ''; })()`);
      const real = Number(raw);
      if (!Number.isFinite(real) || Math.abs(real - r) < 0.01) return;
      this.wvRate = real;
      if (this.wvRateBtn) this.wvRateBtn.setText(rateText(real));
      this.plugin.settings.playRate = real;
      vnsNotice("这个页面的播放器锁死了倍速，改不动（百度网盘就是这样）");
    }, 700);
  }

  cycleWvRate() {
    // 档位表只有 PLAY_RATES 一份（nextPlayRate 兜底），别再复制一遍
    this.applyWvRate(nextPlayRate(this.wvRate));
    this.plugin.settings.playRate = this.wvRate;
    try { this.plugin.saveSettings(); } catch (e) { /* ignore */ }
  }

  mountIframe(src) {
    if (!src) return;
    // 切换到 iframe（B站原页/内嵌回退）前必须清掉原生播放器，否则两个播放器叠加、旧视频继续出声
    this.destroyPlayerChrome();
    this.videoEl = null;
    this.audioEl = null;
    this.iframeEl = null;
    this.webviewEl = null;
    this.stage.empty();
    if (this.episodeSelect) this.actionBar.appendChild(this.episodeSelect);
    this.iframeEl = this.stage.createEl("iframe", {
      attr: { src, allow: "autoplay; fullscreen; picture-in-picture", allowfullscreen: "true", referrerpolicy: "no-referrer" },
    });
    this.startTick(500);
    this.updateClock();
  }

  /** 原生播放器：视频 + 可选独立音轨（DASH）+ 自绘控制条 */
  /** 网盘 HLS：hls.js 接管 <video>（切播放源/关播放器时记得 destroy，否则分片请求不会停） */
  async attachHls(src) {
    try {
      const Hls = await this.plugin.ensureHlsJs();
      if (!this.videoEl) return;
      this.destroyHls();
      const hls = new Hls({ enableWorker: false, maxBufferLength: 30, backBufferLength: 60 });
      this.hls = hls;
      hls.on(Hls.Events.ERROR, (ev, data) => {
        if (!data || !data.fatal) return;
        console.debug("[vns] HLS 致命错误", data.type, data.details);
        this.destroyHls();
        if (this.playerMsg) { this.playerMsg.removeClass("is-hidden"); this.playerMsg.setText("网盘播放中断：地址过期，重新打开这个链接会重新取流"); }
        this.setStatus("网盘播放中断（地址过期）");
      });
      hls.loadSource(src);
      hls.attachMedia(this.videoEl);
    } catch (e) {
      // 只是退路：内核自己就能放 HLS 的时候不该打扰用户
      console.debug("[vns] hls.js 不可用：", (e && e.message) || e);
      this.setStatus("网盘直连播放（本机内核）");
    }
  }

  destroyHls() {
    if (this.hls) { try { this.hls.destroy(); } catch (e) { /* ignore */ } this.hls = null; }
  }

  mountNativePlayer(videoSrc, opts) {
    opts = opts || {};
    this.destroyPlayerChrome();
    // 重挂（换直链/换画质/换平台）时清掉上一份播放器 DOM，避免叠层；
    if (this.stage) this.stage.empty();
    this.subBtn = null;
    this.detachSubtitleTrack();
    if (!this.link || this.link.kind !== "bilibili") {
      if (this.episodeSelect) this.episodeSelect.hidden = true;
    }

    const wrap = this.stage.createDiv({ cls: "vns-player" });

    this.videoEl = wrap.createEl("video", { cls: "vns-video", attr: { playsinline: "true", preload: "metadata" } });
    // 走本机代理的跨域资源要带 crossorigin，否则 drawImage 后 canvas 被污染、截帧必失败。
    // 不能无条件加：直连 CDN 时若对方不给 ACAO，加了这个视频本身就加载不出来。
    if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(String(videoSrc))) this.videoEl.crossOrigin = "anonymous";
    this.videoEl.src = videoSrc;
    // 记下当前播放地址：画面笔记要用它当 ffmpeg 的输入（本地文件/本机代理/HLS 都能读）
    if (this.link) this.link.playSrc = videoSrc;
    // 网盘直连：新版内核（Chromium 120+）自带 HLS，直接能把 m3u8 喂给 <video>；
    // 老内核报了错再退到 hls.js（MSE），避免重复解码
    if (opts.hls) {
      this._hlsFallbackTried = false;
      this.videoEl.addEventListener("error", () => {
        if (this._hlsFallbackTried) return;
        this._hlsFallbackTried = true;
        try { this.videoEl.removeAttribute("src"); this.videoEl.load(); } catch (e) { /* ignore */ }
        this.attachHls(videoSrc);
      }, { once: true });
    }
    // Obsidian 的 CSP 是 img-src app: data:，远程封面会被拦掉并刷一条报错——只挂本地缓存过的封面
    if (opts.poster && !/^https?:/i.test(String(opts.poster))) this.videoEl.setAttribute("poster", opts.poster);
    this._nativeOpts = opts;
    if (opts.title) this.videoEl.title = opts.title;

    // DASH 音轨单独播放，与视频同步
    if (opts.audioSrc) {
      this.audioEl = wrap.createEl("audio", { cls: "vns-audio", attr: { preload: "auto" } });
      this.audioEl.src = opts.audioSrc;
    }

    // 中央加载/重试提示
    this.playerMsg = wrap.createDiv({ cls: "vns-player-msg is-hidden" });

    // ---- 控制条 ----
    const bar = wrap.createDiv({ cls: "vns-ctl" });

    // 进度条
    const progRow = bar.createDiv({ cls: "vns-ctl-progress" });
    this.progFill = progRow.createDiv({ cls: "vns-ctl-progress-fill" });
    this.progBuf = progRow.createDiv({ cls: "vns-ctl-progress-buffer" });
    this.progTrack = progRow;

    // 按钮行
    const row = bar.createDiv({ cls: "vns-ctl-row" });
    const mkBtn = (parent, cls, label, title, fn) => {
      const b = parent.createEl("button", { cls: `vns-ctl-btn ${cls || ""}`, text: label });
      if (title) b.title = title;
      b.addEventListener("click", (ev) => { ev.preventDefault(); fn(); });
      return b;
    };

    this.playBtn = mkBtn(row, "vns-ctl-play", "", "播放 / 暂停", () => this.togglePlay());
    setCtlIcon(this.playBtn, "play");
    this.ctlTime = row.createSpan({ cls: "vns-ctl-time", text: "0:00 / 0:00" });
    row.createDiv({ cls: "vns-ctl-spacer" });

    // 倍速
    this.rateBtn = mkBtn(row, "vns-ctl-rate", "1.0x", "播放速度", () => this.cycleRate());
    // 截帧入笔记（图表/公式/画面靠文字记不下来）
    this.frameBtn = mkBtn(row, "vns-ctl-frame", "", "截取当前帧写入笔记", () => this.captureFrame());
    setCtlIcon(this.frameBtn, "camera");
    const timestamp = mkBtn(row, "vns-ctl-timestamp", "", "打时间戳", () => this.captureTimestamp().catch((e) => this.plugin.fail(e)));
    setCtlIcon(timestamp, "timer");
    // 画质
    if (opts.qualities && opts.qualities.length) {
      this.qualityBtn = mkBtn(row, "vns-ctl-quality", biliQualityLabel(opts.currentQn) || "画质", "切换画质", () => this.showQualityMenu(opts.qualities, opts.currentQn));
    }
    if (this.link?.kind === "bilibili" && this.episodeSelect) row.appendChild(this.episodeSelect);
    // 字幕：分集字幕落盘后挂成 <track>；还没有就点一下抓一次
    if (this.link && ["bilibili", "youtube"].includes(this.link.kind)) {
      this.subBtn = mkBtn(row, "vns-ctl-sub", "字幕", "显示 / 隐藏字幕（没有就先抓一次）", () => this.toggleSubtitles());
    }
    this.transcriptBtn = mkBtn(row, "vns-ctl-transcript", "", "展开或收起逐字稿", () => this.toggleTranscript(this.transcriptPanel.hidden));
    setCtlIcon(this.transcriptBtn, "list-video");
    this.transcriptBtn.setAttribute("aria-label", "逐字稿");
    this.transcriptBtn.setAttribute("aria-pressed", String(!this.transcriptPanel.hidden));
    // 附加按钮（如抖音「原页」）
    if (opts.extraButtons && opts.extraButtons.length) {
      for (const eb of opts.extraButtons) {
        if (!eb || !eb.label || typeof eb.fn !== "function") continue;
        mkBtn(row, "vns-ctl-extra", eb.label, eb.title || "", eb.fn);
      }
    }
    // 音量
    const volWrap = row.createDiv({ cls: "vns-ctl-vol" });
    this.muteBtn = mkBtn(volWrap, "vns-ctl-mute", "", "静音", () => this.toggleMute());
    setCtlIcon(this.muteBtn, "volume-2");
    this.volSlider = this.makeVolTrack(volWrap, (pct) => this.setVolume(pct / 100));
    this.syncVolTrack(this.volSlider, 1);
    // 全屏
    this.fsBtn = mkBtn(row, "vns-ctl-fs", "", "全屏", () => this.toggleFullscreen());
    setCtlIcon(this.fsBtn, "maximize");

    // ---- 交互 ----
    this.videoEl.addEventListener("loadedmetadata", () => {
      if (opts.startAt > 0) this.seek(opts.startAt);
      else this.restoreProgress();
      if (this.plugin.settings.playRate && Math.abs(this.plugin.settings.playRate - 1) > 0.01) {
        this.applyRate(this.plugin.settings.playRate);
      }
      this.updateClock();
      this.setStatus("就绪");
    });
    this.videoEl.addEventListener("error", () => {
      if (this.link && this.link.kind === "douyin" && this.douyinUrls) {
        if (this.retryDouyinUrl()) { this.setStatus("换一条直链重试…"); return; }
        if (!this._douyinReResolved) {
          this._douyinReResolved = true;
          vnsNotice("抖音直链失效，正在重新解析…", 4000);
          this.setStatus("直链失效，重新解析…");
          this.loadDouyinNative(this.link, this.lastKnownTime || 0);
          return;
        }
        vnsNotice("抖音直链还是取不到：稍后再试，或直接到浏览器观看", 6000);
        this.setStatus("直链失效");
      }
      if (this.link && this.link.kind === "bilibili") {
        try {
          nodeFs.writeFileSync(
            nodePath.join(nodeOs.tmpdir(), "vns-bili-media.json"),
            JSON.stringify({
              at: new Date().toISOString(),
              version: this.plugin.manifest.version,
              srcHost: (() => { try { return new URL(this.videoEl && this.videoEl.src || videoSrc).hostname; } catch (e) { return ""; } })(),
              refererOk: !!this.plugin._biliRefererOk,
              refererWhere: this.plugin._biliRefererWhere || "",
              mode: (this.biliStream && (this.biliStream.mode || "dash")) || "",
              code: this.videoEl && this.videoEl.error ? this.videoEl.error.code : 0,
            }, null, 2),
          );
        } catch (e2) { /* ignore */ }
      }
      this.showPlayerMsg(playerMsgText("load"), () => {
        if (this.link && this.link.kind === "bilibili") this.loadBilibili(this.link, this.currentTime());
        else this.mountNativePlayer(videoSrc, opts);
      });
      this.setStatus("加载失败");
      if (this.link && this.link.kind === "bilibili" && this.biliStream) {
        // 直链过期 → 回退 iframe
        vnsNotice("B站 直链已过期，已回退内嵌播放器", 6000);
        this.mountIframe(embedFor(this.link, this.currentTime()));
      }
    });
    this.videoEl.addEventListener("play", () => { setCtlIcon(this.playBtn, "pause"); this.setStatus("播放中"); this.syncAudio(); this.popCtlBtn(this.playBtn); });
    this.videoEl.addEventListener("pause", () => { setCtlIcon(this.playBtn, "play"); this.setStatus("已暂停"); this.syncAudio(); this.popCtlBtn(this.playBtn); });
    this.videoEl.addEventListener("durationchange", () => this.updateClock());
    this.videoEl.addEventListener("timeupdate", () => this.renderProgress());
    this.videoEl.addEventListener("progress", () => this.renderProgress());
    // 鼠标单击 / 双击快捷键由下面的手势识别器统一处理（默认单击 播放/暂停、双击 全屏）

    // 进度条点击/拖拽
    let dragging = false;
    const seekFromEvent = (ev) => {
      const rect = this.progTrack.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
      if (isFinite(this.videoEl.duration)) this.seek(ratio * this.videoEl.duration);
    };
    this.progTrack.addEventListener("mousedown", (ev) => { dragging = true; seekFromEvent(ev); });
    // 挂在 window 上的两个监听用具名函数，关掉播放器时 destroyPlayerChrome 能真正解绑
    this._seekMove = (ev) => { if (dragging) seekFromEvent(ev); };
    this._seekUp = () => { dragging = false; };
    window.addEventListener("mousemove", this._seekMove);
    window.addEventListener("mouseup", this._seekUp);
    // 键盘可达：进度条本质是 slider，Tab 能聚焦，左右键 ±5s、Home/End 跳首尾
    this.progTrack.tabIndex = 0;
    this.progTrack.setAttribute("role", "slider");
    this.progTrack.setAttribute("aria-label", "播放进度");
    this.progTrack.setAttribute("aria-valuemin", "0");
    this.progTrack.addEventListener("keydown", (ev) => {
      const d = ev.key === "ArrowRight" ? 5 : ev.key === "ArrowLeft" ? -5 : 0;
      if (d) { ev.preventDefault(); this.seek(Math.max(0, this.currentTime() + d)); return; }
      if (ev.key === "Home") { ev.preventDefault(); this.seek(0); }
      if (ev.key === "End" && isFinite(this.videoEl.duration)) { ev.preventDefault(); this.seek(this.videoEl.duration - 0.5); }
    });

    // 控制条自动隐藏：光标静止 1.5s 或移出播放区就收起（CSS: .vns-ui-idle）
    // 指针停在控制条上时不收——否则想点按钮得先晃一下鼠标。
    let idleTimer = null;
    let overBar = false;
    const hideUi = () => { clearTimeout(idleTimer); wrap.addClass("vns-ui-idle"); };
    const wakeUi = () => {
      wrap.removeClass("vns-ui-idle");
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (!overBar && !dragging) hideUi(); }, 1500);
    };
    const docUi = wrap.ownerDocument || document;
    const inWrap = (ev) => {
      const r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return true; // 容器还没布局时不要判成「在外面」
      return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    };
    const onDocMoveUi = (ev) => {
      if (!wrap.isConnected) { docUi.removeEventListener("mousemove", onDocMoveUi, true); return; }
      if (!inWrap(ev)) {
        if (!wrap.classList.contains("vns-ui-idle")) hideUi();
        return;
      }
      if (bar.contains(ev.target)) return;
      wakeUi();
    };
    docUi.addEventListener("mousemove", onDocMoveUi, true);
    wrap.addEventListener("mousedown", wakeUi);
    bar.addEventListener("mouseenter", () => { overBar = true; wrap.removeClass("vns-ui-idle"); clearTimeout(idleTimer); });
    bar.addEventListener("mouseleave", () => { overBar = false; wakeUi(); });
    this.videoEl.addEventListener("play", wakeUi);
    this.videoEl.addEventListener("pause", wakeUi);
    this.videoEl.addEventListener("ended", wakeUi);
    this.videoEl.addEventListener("seeking", wakeUi);
    wakeUi(); // 打开时先显示，静止 1.5s 后自己收

    // 键盘与鼠标快捷键（仅当焦点在播放器内 / 点在视频画面上；可在设置 → 播放与阅读 → 播放器快捷键里自定义）
    this.videoEl.tabIndex = 0;
    const runShortcut = (action) => {
      if (action === "playPause") this.togglePlay();
      else if (action === "seekForward") this.seek(this.currentTime() + 5, { keepState: true });
      else if (action === "seekBack") this.seek(this.currentTime() - 5, { keepState: true });
      else if (action === "volumeUp") this.setVolume(this.volumeNow() + 0.05);
      else if (action === "volumeDown") this.setVolume(this.volumeNow() - 0.05);
      else if (action === "mute") this.toggleMute();
      else if (action === "fullscreen") this.toggleFullscreen();
    };
    const keys = createPlayerKeys({
      actionOf: (code) => playerShortcutAction(code, this.plugin.settings),
      onAction: runShortcut,
      onHoldStart: (dir) => this.startNativeHold(dir),
      onHoldEnd: () => this.endNativeHold(),
      holdEnabled: () => playerHoldSeekOn(this.plugin.settings),
    });
    this._keyCtl = keys;
    this.videoEl.addEventListener("keydown", (ev) => { keys.onKeyDown(ev); });
    this.videoEl.addEventListener("blur", () => keys.cancel());
    // 鼠标单击 / 双击识别（单击等 280ms 没等到第二下才触发；双击只触发双击动作，不会同时触发两次单击）
    if (this._mouseGesture) { try { this._mouseGesture.cancel(); } catch (e) { /* ignore */ } }
    const mouseCtl = createMouseClickRecognizer({
      onGesture: (gesture) => {
        const action = playerMouseAction(gesture, this.plugin.settings);
        if (action) runShortcut(action);
      },
    });
    this._mouseGesture = mouseCtl;
    this.videoEl.addEventListener("click", (ev) => { mouseCtl.onClick(ev); });

    const v0 = (this.link && this.link.kind === "douyin" && typeof this.plugin.settings.wvVolume === "number")
      ? this.plugin.settings.wvVolume : 1;
    this.volSlider.value = String(Math.round(v0 * 100));
    this.setVolume(v0);
    if (opts.autoplay) { this.videoEl.play().catch(() => {}); }
    this.timer = setInterval(() => this.tick(), 500);
    this.renderProgress();
    this.updateClock();
    // 分集字幕：已经落盘的直接挂成字幕轨（没有就等用户点「字幕」时再抓）
    this.syncSubtitleTrack().catch(() => {});
  }

  /** 挂字幕轨：优先用 .vns/subs 里已落盘的 vtt，避免每次开都重新抓一遍 */
  async syncSubtitleTrack() {
    this.detachSubtitleTrack();
    const { link, videoEl } = this;
    const request = this._subtitleRequest = Symbol();
    if (!videoEl || !link || !["bilibili", "youtube"].includes(link.kind)) return;
    const vtt = await this.plugin.readSubtitleVtt(link).catch(() => "");
    if (this.link !== link || this.videoEl !== videoEl || this._subtitleRequest !== request) return;
    if (!vtt) { if (this.subBtn) this.subBtn.setText("字幕"); return; }
    const src = this.plugin.subtitleVttUrl(link);
    if (!src) { if (this.subBtn) this.subBtn.setText("字幕"); return; }
    const track = videoEl.createEl("track", {
      attr: { kind: "subtitles", label: "平台字幕", srclang: "zh", src },
    });
    track.setAttribute("default", "");
    this.subTrack = track;
    setTimeout(() => {
      if (this.subTrack !== track || this.videoEl !== videoEl) return;
      try {
        const tt = videoEl.textTracks[0];
        if (tt) tt.mode = "showing";
      } catch (e) { /* ignore */ }
      if (this.subBtn) this.subBtn.setText("字幕 ✓");
    }, 0);
  }

  detachSubtitleTrack() {
    if (this.subTrack && this.subTrack.parentElement) {
      try { this.subTrack.parentElement.removeChild(this.subTrack); } catch (e) { /* ignore */ }
    }
    this.subTrack = null;
  }

  /** 字幕开关：没有字幕轨就先抓一次（抓到的 vtt 按集落盘，下次直接挂） */
  async toggleSubtitles() {
    if (!this.link || !this.videoEl) return;
    if (!this.subTrack) {
      this.setStatus("抓取字幕…");
      const { link, videoEl } = this;
      const path = await this.plugin.ensureSubtitleVtt(link).catch(() => "");
      if (this.link !== link || this.videoEl !== videoEl) return;
      if (!path) {
        this.setStatus("就绪");
        vnsNotice("这个视频没有可用的平台字幕（画面里烧着字的可以用命令面板的「字幕转写」）", 8000);
        return;
      }
      await this.syncSubtitleTrack();
      if (this.link === link) await this.loadSummaryPanel();
      if (this.link === link && this.videoEl === videoEl) this.setStatus("字幕已挂载");
      return;
    }
    try {
      const tt = this.videoEl.textTracks && this.videoEl.textTracks[0];
      if (!tt) return;
      tt.mode = tt.mode === "showing" ? "hidden" : "showing";
      if (this.subBtn) this.subBtn.setText(tt.mode === "showing" ? "字幕 ✓" : "字幕");
    } catch (e) { /* ignore */ }
  }

  destroyPlayerChrome() {
    // PDF 还在渲染就切走/关掉：取消任务，否则会继续往已移除的 canvas 上画
    if (this._pdfState) {
      try { if (this._pdfState.renderTask) this._pdfState.renderTask.cancel(); } catch (e) { /* 已结束 */ }
      this._pdfState.renderTask = null;
      this._pdfState.drawToken = (this._pdfState.drawToken || 0) + 1;   // 让在途 draw 自行退出
      this._pdfState = null;
    }
    if (this._pdfResize) { try { window.removeEventListener("resize", this._pdfResize); } catch (e) {} this._pdfResize = null; }
    if (this._seekMove) { try { window.removeEventListener("mousemove", this._seekMove); } catch (e) {} this._seekMove = null; }
    if (this._seekUp) { try { window.removeEventListener("mouseup", this._seekUp); } catch (e) {} this._seekUp = null; }
    if (this._pdfSelCleanup) { try { this._pdfSelCleanup(); } catch (e) {} this._pdfSelCleanup = null; }
    if (this._keyCtl) { try { this._keyCtl.cancel(); } catch (e) { /* ignore */ } }
    this._keyCtl = null;
    if (this._mouseGesture) { try { this._mouseGesture.cancel(); } catch (e) { /* ignore */ } }
    this._mouseGesture = null;
    this.endNativeHold();
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.videoEl) { try { this.videoEl.pause(); } catch (e) { /* ignore */ } }
    if (this.audioEl) { try { this.audioEl.pause(); } catch (e) { /* ignore */ } }
    if (this.qualityMenu) { this.qualityMenu.remove(); this.qualityMenu = null; }
    if (this._progTimer) { clearInterval(this._progTimer); this._progTimer = 0; }
    this._prog = null;
  }

  showPlayerMsg(text, onClick) {
    if (!this.playerMsg) return;
    this.playerMsg.setText(text);
    this.playerMsg.removeClass("is-hidden");
    // 提示条本身是按钮：Enter / 空格触发同一个动作，鼠标点哪里都算
    this.playerMsg.setAttribute("role", "button");
    this.playerMsg.tabIndex = 0;
    this.playerMsg.setAttribute("aria-label", text);
    this.playerMsg.onclick = () => { this.playerMsg.addClass("is-hidden"); if (onClick) onClick(); };
    this.playerMsg.onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); this.playerMsg.click(); }
    };
  }

  togglePlay() {
    if (this.webviewEl) { this.webviewTogglePlay(); return; }
    if (!this.videoEl) return;
    const willPlay = this.videoEl.paused;
    if (willPlay) this.videoEl.play().catch((e) => this.showPlayerMsg(playerMsgText("play", e && e.message)));
    else this.videoEl.pause();
    this.pulsePlayIcon(willPlay);
  }

  /** 中央播放/暂停脉冲反馈图标（600ms 自动消失） */
  pulsePlayIcon(willPlay) {
    if (!this.stage) return;
    const el = this.stage.createDiv({ cls: "vns-pulse-icon" });
    setCtlIcon(el, willPlay ? "play" : "pause");
    setTimeout(() => { try { el.remove(); } catch (e) { /* ignore */ } }, 650);
  }

  /** 控制条按钮点击弹跳反馈 */
  popCtlBtn(btn) {
    if (!btn || !btn.addClass) return;
    btn.addClass("is-pop");
    setTimeout(() => { try { btn.removeClass("is-pop"); } catch (e) { /* ignore */ } }, 280);
  }

  syncAudio() {
    if (!this.audioEl || !this.videoEl) return;
    if (Math.abs((this.audioEl.currentTime || 0) - (this.videoEl.currentTime || 0)) > 0.3) {
      this.audioEl.currentTime = this.videoEl.currentTime || 0;
    }
    if (this.videoEl.paused) this.audioEl.pause();
    else this.audioEl.play().catch(() => {});
  }

  toggleMute() {
    if (!this.videoEl) return;
    const muted = !this.videoEl.muted;
    this.videoEl.muted = muted;
    if (this.audioEl) this.audioEl.muted = muted;
    setCtlIcon(this.muteBtn, muted ? "volume-x" : "volume-2");
  }

  setVolume(v) {
    const vol = clampVolume(v);
    if (this.videoEl) this.videoEl.volume = vol;
    if (this.audioEl) this.audioEl.volume = vol;
    this.syncVolTrack(this.volSlider, vol);
    if (this.muteBtn && this.videoEl) setCtlIcon(this.muteBtn, muteIconName(this.videoEl.muted));
    if (this.link && this.link.kind === "douyin") {
      this.plugin.settings.wvVolume = vol;
      clearTimeout(this._volSaveT);
      this._volSaveT = setTimeout(() => this.plugin.saveSettings().catch(() => {}), 800);
    }
  }

  /** 长按方向键（后退/前进）开始：播放中的快进 = 倍速×2（封顶 4x）；暂停态快进 / 快退 = 每 80ms 步进 0.16 秒 */
  startNativeHold(dir) {
    this.endNativeHold();
    const v = this.videoEl;
    if (!v) return;
    const factor = playerHoldFactor(this.plugin.settings);
    const state = { dir, tick: null, mode: "rate", prevRate: Number(v.playbackRate) || 1, wasPlaying: false };
    this._nativeHold = state;
    if (dir === "forward" && !v.paused) {
      try { v.playbackRate = holdPlayRate(state.prevRate, factor); } catch (e) { /* ignore */ }
      return;
    }
    state.mode = "scrub";
    state.wasPlaying = dir === "back" ? !v.paused : false;
    if (dir === "back") { try { v.pause(); } catch (e) { /* ignore */ } }
    const step = holdPlayRate(state.prevRate, factor) * (PLAYER_HOLD_TICK_MS / 1000);
    state.tick = setInterval(() => {
      const el = this.videoEl;
      if (!el) { this.endNativeHold(); return; }
      const dur = Number(el.duration);
      const next = (Number(el.currentTime) || 0) + (dir === "forward" ? step : -step);
      const clamped = Math.max(0, Number.isFinite(dur) && dur > 0 ? Math.min(dur, next) : next);
      try { el.currentTime = clamped; } catch (e) { /* ignore */ }
      this.lastKnownTime = clamped;
      this.renderProgress();
    }, PLAYER_HOLD_TICK_MS);
  }

  /** 长按结束：倍速还原成设置里记的倍速；快退结束把当时在播的状态恢复 */
  endNativeHold() {
    const state = this._nativeHold;
    this._nativeHold = null;
    if (!state) return;
    if (state.tick) { clearInterval(state.tick); state.tick = null; }
    const v = this.videoEl;
    if (!v) return;
    if (state.mode === "rate") {
      try { v.playbackRate = Number(this.plugin.settings.playRate) || state.prevRate || 1; } catch (e) { /* ignore */ }
    } else if (state.wasPlaying) {
      try { v.play().catch(() => {}); } catch (e) { /* ignore */ }
    }
  }

  applyRate(next) {
    if (this.videoEl) this.videoEl.playbackRate = next;
    if (this.audioEl) this.audioEl.playbackRate = next;
    if (this.rateBtn) this.rateBtn.setText(rateText(next));
  }

  cycleRate() {
    const next = nextPlayRate(this.videoEl ? this.videoEl.playbackRate : 1);
    this.applyRate(next);
    // 倍速是跨视频的偏好，记住它
    this.plugin.settings.playRate = next;
    this.plugin.saveSettings().catch(() => {});
  }

  /** 上次看到哪：同一个视频重开时提示续播（不自动跳，避免误以为卡住） */
  restoreProgress() {
    const rec = this.plugin.readProgress(this.link);
    if (!rec || !(rec.t > 5)) return;
    const dur = this.videoEl.duration;
    if (isFinite(dur) && rec.t > dur - 8) return;   // 已经看到结尾就别再跳
    this.seek(rec.t);
    vnsNotice(`从上次位置继续：${fmtTime(rec.t)}`, 3500);
  }

  /** 每 5 秒记一次播放位置，避免 timeupdate 把磁盘写爆 */
  saveProgressThrottled() {
    const now = Date.now();
    if (this._lastProgressAt && now - this._lastProgressAt < 5000) return;
    this._lastProgressAt = now;
    if (!this.videoEl || this.videoEl.paused) return;
    this.plugin.saveProgress(this.link, this.videoEl.currentTime, this.videoEl.duration);
  }

  toggleFullscreen() {
    const target = this.contentEl;
    const doc = target.ownerDocument;
    if (doc.fullscreenElement) doc.exitFullscreen();
    else target.requestFullscreen && target.requestFullscreen();
  }

  showQualityMenu(qualities, currentQn) {
    this.hideQualityMenu();
    const menu = createDiv({ cls: "vns-quality-menu menu" });
    for (const q of qualities) {
      const item = menu.createDiv({
        cls: `vns-quality-item menu-item ${q.qn === currentQn ? "is-current" : ""} ${q.available === false ? "is-locked" : ""}`,
        text: qualityItemText(q),
      });
      item.addEventListener("click", () => {
        if (q.available === false) { vnsNotice(`「${q.label}」需要登录对应账号或更高权限`, 5000); return; }
        this.switchBiliQuality(q.qn);
      });
      menu.appendChild(item);
    }
    this.qualityMenu = menu;
    document.body.appendChild(menu);
    const rect = this.qualityBtn.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const left = Math.max(8, Math.min(rect.left, vw - mw - 8));
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(8, rect.top - menu.offsetHeight - 8)}px`;
  }

  hideQualityMenu() {
    if (this.qualityMenu) { this.qualityMenu.remove(); this.qualityMenu = null; }
  }

  /* ---------- 生成进度：状态行里显示「阶段 + 进度条 + 已用时」 ---------- */
  beginProgress(title) {
    this._prog = progressSeed(title, Date.now());
    if (!this._progTimer) this._progTimer = setInterval(() => this.paintProgress(), 500);
    // 秒表每半秒变一次：别让读屏跟着念，结束后恢复
    if (this.statusEl) this.statusEl.setAttribute("aria-live", "off");
    this.paintProgress();
  }

  updateProgress(ev) {
    if (!ev) return;
    if (!this._prog) this.beginProgress("生成笔记");
    if (ev.stage) this._prog.stage = ev.stage;
    if (typeof ev.done === "number") this._prog.done = ev.done;
    if (typeof ev.total === "number") this._prog.total = ev.total;
    this.paintProgress();
  }

  paintProgress() {
    if (!this._prog || !this.statusEl) return;
    const p = this._prog;
    if (!this._progText || !this._progText.isConnected) {
      this.statusEl.empty();
      this._progText = this.statusEl.createSpan({ cls: "vns-prog-text" });
      this._progBar = this.statusEl.createDiv({ cls: "vns-prog" });
      this._progFill = this._progBar.createDiv({ cls: "vns-prog-fill" });
    }
    // 该写什么由 progressView 决定，这里只负责落到 DOM 上
    const view = progressView(p, Date.now());
    this._progText.setText(view.text);
    this.statusEl.removeClass("is-empty");
    this.statusEl.setAttribute("aria-busy", view.busy);
    if (view.indeterminate) this._progBar.addClass("is-indeterminate");
    else this._progBar.removeClass("is-indeterminate");
    this._progFill.style.transform = view.fill;
    for (const [k, v] of Object.entries(view.aria)) this._progBar.setAttribute(k, v);
    if (view.indeterminate) this._progBar.removeAttribute("aria-valuenow");
  }

  endProgress(text) {
    if (this._progTimer) { clearInterval(this._progTimer); this._progTimer = 0; }
    this._prog = null;
    this._progText = null; this._progBar = null; this._progFill = null;
    const done = progressReset(text);
    if (this.statusEl) {
      this.statusEl.empty();
      this.statusEl.removeAttribute("aria-live");
      this.statusEl.setAttribute("aria-busy", done.busy);
    }
    this.setStatus(done.text);
  }

  renderProgress() {
    if (!this.videoEl || !this.progFill) return;
    const dur = this.videoEl.duration || this.link && this.link.duration || 0;
    const cur = this.videoEl.currentTime || 0;
    const pct = seekPercent(cur, dur);
    this.progFill.style.width = `${pct}%`;
    if (this.progTrack) {
      this.progTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
      this.progTrack.setAttribute("aria-valuetext", clockLabel(cur, dur));
    }
    try {
      if (this.videoEl.buffered && this.videoEl.buffered.length) {
        const bufEnd = this.videoEl.buffered.end(this.videoEl.buffered.length - 1);
        this.progBuf.style.width = dur > 0 ? `${Math.min(100, (bufEnd / dur) * 100)}%` : "0%";
      }
    } catch (e) { /* ignore */ }
    if (this.ctlTime) {
      this.ctlTime.setText(clockLabel(cur, dur));
    }
  }

  seek(sec, opts) {
    const s = clampSeek(sec);
    if (!this.link) return;
    this.lastKnownTime = s;
    if (this.videoEl) {
      try {
        this.videoEl.currentTime = s;
        if (this.audioEl) this.audioEl.currentTime = s;
        if (!(opts && opts.keepState)) this.videoEl.play().catch(() => {});
      } catch (e) { /* ignore */ }
      this.updateClock();
      this.renderProgress();
      return;
    }
    if (this.iframeEl) {
      if (this.link.kind === "youtube") {
        this.iframeEl.contentWindow.postMessage(
          JSON.stringify({ event: "command", func: "seekTo", args: [s, true] }), "*");
      } else if (this.link.kind === "bilibili") {
        this.iframeEl.src = embedFor(this.link, s);
      }
      return;
    }
    if (this.webviewEl) this.webviewSeek(s, opts);
  }

  tick() {
    if (this.videoEl) {
      this.lastKnownTime = this.videoEl.currentTime || 0;
      if (this.audioEl && !this.videoEl.paused) this.syncAudio();
      this.followTranscript(this.lastKnownTime);
      this.saveProgressThrottled();
    } else if (this.iframeEl && this.link && this.link.kind === "youtube") {
      try {
        this.iframeEl.contentWindow.postMessage(
          JSON.stringify({ event: "command", func: "getCurrentTime", args: [] }), "*");
      } catch (e) { /* 跨域忽略 */ }
    } else if (this.webviewEl) {
      this.webviewExec("(() => { const vids = Array.from(document.querySelectorAll('video')).filter((x) => x.videoWidth > 0 && x.videoHeight > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight)); const v = vids[0] || document.querySelector('video'); return v ? JSON.stringify({ t: v.currentTime, w: v.videoWidth, h: v.videoHeight }) : ''; })()")
        .then((raw) => {
          let st = null;
          try { st = raw ? JSON.parse(raw) : null; } catch (e) { /* 兼容旧返回 */ }
          if (st && typeof st === "object") {
            if (typeof st.t === "number" && st.t >= 0) this.lastKnownTime = st.t;
          } else if (typeof raw === "number" && raw >= 0) {
            this.lastKnownTime = raw;
          }
        })
        .catch(() => {});
    } else if (this.iframeEl) {
      this.lastKnownTime += 0.5;
    }
    this.updateClock();
  }

  updateClock() {
    // 底部状态栏已移除；此方法保留为空，兼容内部调用点
  }

  currentTime() {
    if (this.videoEl) return this.videoEl.currentTime || 0;
    return this.lastKnownTime || 0;
  }

  /** 播放器时长（webview / iframe 场景也可用） */
  currentDuration() {
    if (this.videoEl && isFinite(this.videoEl.duration)) return this.videoEl.duration || 0;
    return (this.link && this.link.duration) || 0;
  }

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
  }

  noteJobKey(url = this.link?.url || this.urlInput?.value) {
    return canonicalUrl(extractUrl(url));
  }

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
  }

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
  }

  /** 读画面文字：没有音轨 / 转录失败的视频，用关键帧 + 本地 OCR（0 token） */
  async runVisualNote() {
    if (!this.link) { vnsNotice("先加载一个视频", 5000); return; }
    return this._runNoteJob("读画面文字", (onProgress) =>
      this.plugin.generateVisualNote(this.link, { player: this, onProgress }));
  }

  /** 字幕转写：画面里烧着字幕的视频，逐帧抄字幕 → 伪逐字稿 → 笔记 */
  async runSubtitleNote() {
    if (!this.link) { vnsNotice("先加载一个视频", 5000); return; }
    return this._runNoteJob("字幕转写", (onProgress) =>
      this.plugin.generateSubtitleNote(this.link, { player: this, onProgress }));
  }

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
  }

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

}

class FavHubModal extends Modal {
  constructor(app, plugin, platform) {
    super(app);
    this.plugin = plugin;
    this.platform = platform || "douyin";
  }

  onOpen() {
    try { this.titleEl.setText("我的收藏"); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-fav-hub");
    try { if (this.modalEl) this.modalEl.classList.add("vns-fav-hub-modal"); } catch (e) { /* ignore */ }
    c.createEl("p", { cls: "vns-fav-hub-desc", text: "挑一个平台，选片播放 / 生成笔记。" });
    const tabs = c.createDiv({ cls: "vns-fav-hub-tabs" });
    const mkTab = (id, label, desc, iconName) => {
      const btn = tabs.createEl("button", { cls: "vns-fav-hub-tab" });
      setIcon(btn, iconName || (id === "bili" ? "tv" : "music"));
      btn.createSpan({ text: label });
      btn.title = desc;
      btn.onclick = () => this.switchTo(id);
    };
    mkTab("douyin", "抖音收藏", "抖音收藏夹：选片播放 / 生成笔记", "music");
    mkTab("bili", "B站收藏", "B站收藏夹：选片播放 / 生成笔记", "tv");
    mkTab("youtube", "YouTube", "YouTube：粘贴视频链接选片播放 / 生成笔记", "youtube");
    mkTab("tiktok", "TikTok", "TikTok：粘贴视频链接选片播放 / 生成笔记", "clapperboard");
    c.createDiv({ cls: "vns-fav-hub-tip", text: "选一个平台进入对应收藏夹；各平台的选片互不影响" });
  }

  switchTo(platform) {
    this.plugin._favHubPlatform = platform;
    try { this.close(); } catch (e) { /* ignore */ }
    if (platform === "bili") this.plugin.openBiliFav();
    else if (platform === "youtube") this.plugin.openYouTubeFav();
    else if (platform === "tiktok") this.plugin.openWebFav("tiktok");
    else this.plugin.openFavGallery();
  }
}

/**
 * YouTube / TikTok「收藏」：这两个平台没有收藏夹列表接口，
 * 所以这里是一个链接选片弹窗：粘贴视频链接（每行一个 / 整段分享文案 / 短链）→ 解析标题 → 播放或批量生成笔记。
 */
class WebFavModal extends Modal {
  constructor(app, plugin, platform) {
    super(app);
    this.plugin = plugin;
    this.platform = platform === "tiktok" ? "tiktok" : "youtube";
    this.items = [];
    this.selected = new Set();
    this.busy = false;
    this._closed = false;
  }

  label() { return this.platform === "tiktok" ? "TikTok" : "YouTube"; }
  loginUrl() { return this.platform === "tiktok" ? "https://www.tiktok.com/" : "https://www.youtube.com/"; }

  onOpen() {
    try { this.modalEl.addClass("vns-webfav-modal"); } catch (e) { /* ignore */ }
    try { this.titleEl.setText(`${this.label()} 收藏`); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-webfav");
    c.createEl("p", {
      cls: "vns-webfav-desc",
      text: `${this.label()} 没有收藏夹列表接口：把视频链接粘进来（每行一个，支持整段分享文案和短链），选片播放或批量生成笔记。`,
    });
    this.loginEl = c.createDiv({ cls: "vns-webfav-login" });
    this.renderLogin();
    this.inputEl = c.createEl("textarea", {
      cls: "vns-webfav-input",
      attr: { placeholder: "每行一个视频链接，或直接粘贴整段分享文案（支持短链）", rows: "4" },
    });
    const bar = c.createDiv({ cls: "vns-webfav-bar" });
    const pasteBtn = bar.createEl("button", { cls: "vns-btn", text: "从剪贴板粘贴", attr: { type: "button" } });
    pasteBtn.onclick = async () => {
      try {
        const t = await navigator.clipboard.readText();
        if (!t) { vnsNotice("剪贴板是空的"); return; }
        this.inputEl.value = this.inputEl.value ? `${this.inputEl.value}\n${t}` : t;
        this.parseInput();
      } catch (e) { vnsNotice(`读不到剪贴板：${(e && e.message) || e}`); }
    };
    const parseBtn = bar.createEl("button", { cls: "vns-btn is-accent", text: "解析链接", attr: { type: "button" } });
    parseBtn.onclick = () => this.parseInput();
    this.listEl = c.createDiv({ cls: "vns-webfav-list" });
    this.statusEl = c.createDiv({ cls: "vns-webfav-status", text: "粘贴链接后点「解析链接」" });
    const foot = c.createDiv({ cls: "vns-webfav-foot" });
    this.playBtn = foot.createEl("button", { cls: "vns-btn", text: "播放选中", attr: { type: "button" } });
    this.playBtn.onclick = () => this.playSelected();
    this.genBtn = foot.createEl("button", { cls: "vns-btn is-accent", text: "生成笔记", attr: { type: "button" } });
    this.genBtn.onclick = () => this.generateSelected();
    const closeBtn = foot.createEl("button", { cls: "vns-btn is-ghost", text: "关闭", attr: { type: "button" } });
    closeBtn.onclick = () => this.close();
    this.updateButtons();
  }

  onClose() {
    this._closed = true;
    this.contentEl.empty();
  }

  setStatus(t) { if (this.statusEl) this.statusEl.setText(String(t || "")); }

  async renderLogin() {
    const el = this.loginEl;
    if (!el) return;
    el.empty();
    let ok = false;
    try { ok = await this.plugin.isWebPlatformLoggedIn(this.platform); } catch (e) { ok = false; }
    if (this._closed) return;
    el.createSpan({
      cls: "vns-webfav-login-state" + (ok ? " is-on" : ""),
      text: ok ? `已登录 ${this.label()}` : `未登录 ${this.label()}（部分视频/字幕需要登录）`,
    });
    const loginBtn = el.createEl("button", { cls: "vns-btn", text: ok ? "重新登录" : "打开登录页", attr: { type: "button" } });
    loginBtn.onclick = () => {
      try {
        new WebSiteLoginModal(this.app, this.plugin, {
          platform: this.platform, loginUrl: this.loginUrl(), onDone: () => this.renderLogin(),
        }).open();
      } catch (e) { vnsNotice(`打开登录页失败：${(e && e.message) || e}`); }
    };
    const clearBtn = el.createEl("button", { cls: "vns-btn is-ghost", text: "清空登录", attr: { type: "button" } });
    clearBtn.onclick = async () => {
      try { await this.plugin.clearWebPlatformLogin(this.platform); vnsNotice(`已清除 ${this.label()} 登录`); this.renderLogin(); }
      catch (e) { vnsNotice(`清除失败：${(e && e.message) || e}`); }
    };
  }

  parseInput() {
    const text = String((this.inputEl && this.inputEl.value) || "");
    const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const links = webFavLinksFromText(text, this.platform);
    this.items = links.map((l) => ({
      ...l,
      key: canonicalUrl(l.url) || l.url,
      title: "", author: "", status: "", bad: false, link: null,
    }));
    this.selected = new Set(this.items.map((it) => it.key));
    this.renderList();
    if (!this.items.length) {
      this.setStatus(`没解析到 ${this.label()} 链接（只支持 ${this.label()} 视频链接 / 短链，其它平台会被忽略）`);
      this.updateButtons();
      return;
    }
    this.setStatus(`解析到 ${this.items.length} 个${this.label()}视频${lines.length > this.items.length ? `（忽略 ${lines.length - this.items.length} 行其它内容）` : ""}，正在获取标题…`);
    this.fetchTitles().catch(() => {});
  }

  async fetchTitles() {
    const list = this.items.slice();
    let i = 0;
    const worker = async () => {
      while (i < list.length && !this._closed) {
        const it = list[i];
        i += 1;
        try {
          let link = it.link;
          if (!link) {
            link = it.kind === "short" ? await this.plugin.resolveShortLink(it.url) : { kind: it.kind, id: it.id, url: it.url };
            it.link = link;
          }
          if (link.kind !== this.platform) { it.bad = true; it.title = `不是 ${this.label()} 视频`; }
          else {
            const meta = await this.plugin.fetchMeta(link).catch(() => null);
            it.title = (meta && meta.title) || it.url;
            it.author = (meta && meta.author) || "";
          }
        } catch (e) {
          it.title = it.url;
        }
        if (this._closed) return;
        this.renderList();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (!this._closed) {
      this.setStatus(`共 ${this.items.length} 个${this.label()}视频：勾选后播放或生成笔记`);
      this.updateButtons();
    }
  }

  renderList() {
    const box = this.listEl;
    if (!box) return;
    box.empty();
    for (const it of this.items) {
      const row = box.createDiv({ cls: "vns-webfav-row" + (it.bad ? " is-bad" : "") });
      const cb = row.createEl("input", { cls: "vns-webfav-check", attr: { type: "checkbox" } });
      cb.checked = this.selected.has(it.key);
      cb.onchange = () => { if (cb.checked) this.selected.add(it.key); else this.selected.delete(it.key); this.updateButtons(); };
      const main = row.createDiv({ cls: "vns-webfav-main" });
      main.createDiv({ cls: "vns-webfav-title", text: it.title || it.url });
      const sub = main.createDiv({ cls: "vns-webfav-sub" });
      if (it.author) sub.createSpan({ text: `@${it.author} · ` });
      sub.createSpan({ text: it.url.length > 72 ? `${it.url.slice(0, 72)}…` : it.url });
      if (it.status) row.createSpan({ cls: "vns-webfav-state", text: it.status });
      const play = row.createEl("button", { cls: "vns-btn", text: "播放", attr: { type: "button" } });
      play.onclick = () => this.playItem(it);
    }
    this.updateButtons();
  }

  updateButtons() {
    const n = this.selected.size;
    if (this.playBtn) { this.playBtn.disabled = this.busy || !n; this.playBtn.textContent = n ? `播放选中（${n}）` : "播放选中"; }
    if (this.genBtn) { this.genBtn.disabled = this.busy || !n; this.genBtn.textContent = this.busy ? "生成中…" : (n ? `生成笔记（${n} 条）` : "生成笔记"); }
  }

  async playItem(it) {
    if (this.busy) return;
    try {
      let link = it.link;
      let url = it.url;
      if (!link) { link = it.kind === "short" ? await this.plugin.resolveShortLink(url) : { kind: it.kind, id: it.id, url }; url = link.url || url; it.link = link; }
      if (link.kind !== this.platform) { vnsNotice(`不是 ${this.label()} 视频链接`); return; }
      this.close();
      await this.plugin.playVideoUrl(url);
    } catch (e) { vnsNotice(`播放失败：${(e && e.message) || e}`, 8000); }
  }

  async playSelected() {
    const it = this.items.find((x) => this.selected.has(x.key) && !x.bad);
    if (it) await this.playItem(it);
  }

  async generateSelected() {
    if (this.busy) return;
    const list = this.items.filter((it) => this.selected.has(it.key) && !it.bad);
    if (!list.length) { vnsNotice("先勾选要生成笔记的视频"); return; }
    this.busy = true;
    this.updateButtons();
    let ok = 0;
    let fail = 0;
    let done = 0;
    for (const it of list) {
      if (this._closed) break;
      it.status = "处理中…";
      this.renderList();
      this.setStatus(`正在生成 ${done + 1}/${list.length}：${it.title || it.url}`);
      try {
        let link = it.link;
        let url = it.url;
        if (!link) { link = it.kind === "short" ? await this.plugin.resolveShortLink(url) : { kind: it.kind, id: it.id, url }; url = link.url || url; it.link = link; }
        if (link.kind !== this.platform) throw new Error(`不是 ${this.label()} 视频链接`);
        await this.plugin.importLinkAuto(url);
        it.status = "完成";
        ok += 1;
      } catch (e) {
        it.status = `失败：${String((e && e.message) || e).slice(0, 40)}`;
        fail += 1;
      }
      done += 1;
      if (!this._closed) {
        this.renderList();
        this.setStatus(`已处理 ${done}/${list.length}：成功 ${ok}${fail ? `，失败 ${fail}` : ""}`);
      }
    }
    this.busy = false;
    if (!this._closed) {
      this.updateButtons();
      this.setStatus(`生成完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ""}`);
    } else if (ok || fail) {
      vnsNotice(`生成完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ""}`, 8000);
    }
  }
}

/**
 * YouTube 收藏（1.11.8）：界面同 B站收藏 / 抖音收藏 的卡片墙。
 * 来源：赞过的视频（LL，需登录）/ 任意播放列表链接或 ID；支持选片播放、勾选批量生成笔记。
 */
class YouTubeFavModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.items = [];
    this.selected = new Set();
    this.done = {};
    this.query = "";
    this.sortBy = "default";
    this.sourceKind = "liked";
    this.listId = "LL";
    this.sourceTitle = "";
    this.total = 0;
    this.busy = false;
    this.busyGen = false;
    this.cancelled = false;
    this.loading = false;
    this._closed = false;
  }

  async onOpen() {
    this.modalEl.addClass("vns-bili-modal");
    this.contentEl.addClass("vns-fav-view");
    this.contentEl.addClass("vns-bili-content");

    const head = this.contentEl.createDiv({ cls: "vns-fav-head" });
    const headTitle = head.createDiv({ cls: "vns-fav-head-title" });
    headTitle.createEl("h3", { text: "YouTube 收藏" });
    this.countEl = headTitle.createSpan({ cls: "vns-fav-count", text: "载入中…" });
    const hubBtn = headTitle.createEl("button", { cls: "clickable-icon vns-fav-switch" });
    setIcon(hubBtn, "arrow-right-left");
    hubBtn.createSpan({ text: "我的收藏" });
    hubBtn.title = "切换平台";
    hubBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openFavHub("youtube"); };

    const tools = head.createDiv({ cls: "vns-fav-tools" });
    this.sourceSel = tools.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.sourceSel.createEl("option", { text: "赞过的视频", attr: { value: "liked" } });
    this.sourceSel.createEl("option", { text: "播放列表…", attr: { value: "playlist" } });
    this.sourceSel.value = "liked";
    this.sourceSel.onchange = () => {
      const v = String(this.sourceSel.value || "liked");
      if (v === "playlist") { try { this.listInput.focus(); } catch (e) { /* ignore */ } return; }
      this.loadLiked();
    };
    this.listInput = tools.createEl("input", {
      cls: "vns-ytfav-input",
      attr: { type: "text", placeholder: "播放列表链接或 ID（PL…）" },
    });
    this.listInput.addEventListener("keydown", (ev) => {
      if (ev.isComposing) return;
      if (ev.key === "Enter") { ev.preventDefault(); this.loadFromInput(); }
    });
    this.loadBtn = tools.createEl("button", { text: "加载", attr: { type: "button" } });
    this.loadBtn.onclick = () => this.loadFromInput();
    this.genBtn = tools.createEl("button", { text: "生成笔记", cls: "mod-cta", attr: { type: "button" } });
    this.genBtn.onclick = () => {
      if (this.busyGen) { this.cancelled = true; return; }
      this.generateSelected();
    };

    const bar = this.contentEl.createDiv({ cls: "vns-fav-bar" });
    this.searchEl = bar.createEl("input", {
      cls: "vns-fav-search",
      attr: { type: "search", placeholder: "搜索标题 / 作者…" },
    });
    let searchTimer = 0;
    this.searchEl.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { this.query = String(this.searchEl.value || "").trim().toLowerCase(); this.renderGrid(); }, 120);
    };
    this.sortSel = bar.createEl("select", { cls: "dropdown" });
    for (const [v, label] of [["default", "按播放列表顺序"], ["dur", "按时长"], ["views", "按播放量"], ["title", "按标题"]]) {
      this.sortSel.createEl("option", { text: label, attr: { value: v } });
    }
    this.sortSel.onchange = () => { this.sortBy = String(this.sortSel.value || "default"); this.renderGrid(); };
    this.reloadBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "刷新列表" } });
    setIcon(this.reloadBtn, "refresh-cw");
    this.reloadBtn.title = "刷新列表";
    this.reloadBtn.onclick = () => { this.loadSource(true); };
    this.loginBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "YouTube 登录" } });
    setIcon(this.loginBtn, "log-in");
    this.loginBtn.title = "YouTube 登录（Cookie 只存在插件自己的分区）";
    this.loginBtn.onclick = () => this.openLogin();
    this.linkBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "粘贴视频链接" } });
    setIcon(this.linkBtn, "link");
    this.linkBtn.title = "粘贴 YouTube 视频链接选片";
    this.linkBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openWebFav("youtube"); };

    this.gridEl = this.contentEl.createDiv({ cls: "vns-fav-grid vns-bili-grid" });
    const foot = this.contentEl.createDiv({ cls: "vns-fav-foot" });
    this.statusEl = foot.createSpan({ cls: "vns-fav-status", text: "…", attr: { role: "status", "aria-live": "polite" } });
    this.selAllBtn = foot.createEl("button", { text: "全选未生成" });
    this.selAllBtn.onclick = () => { for (const it of this.visibleItems()) if (!this.done[it.id]) this.selected.add(it.id); this.renderGrid(); };
    this.clearSelBtn = foot.createEl("button", { text: "清空" });
    this.clearSelBtn.onclick = () => { this.selected.clear(); this.renderGrid(); };

    const last = this.plugin._ytFavLast;
    if (last && Array.isArray(last.items) && last.items.length && this.opts.restore !== false) {
      this.items = last.items;
      this.total = last.total || last.items.length;
      this.sourceTitle = last.title || "";
      this.sourceKind = last.sourceKind || "liked";
      this.listId = last.listId || "LL";
      this.sourceSel.value = this.sourceKind;
      if (this.sourceKind === "playlist") this.listInput.value = this.listId;
      this.refreshDone();
      this.renderGrid();
      this.setStatus(`上次的「${this.sourceTitle}」：${this.items.length} 条（点刷新可重新读取）`);
      return;
    }
    if (this.opts.listId) {
      this.listId = String(this.opts.listId);
      this.sourceKind = this.listId === "LL" ? "liked" : "playlist";
      this.sourceSel.value = this.sourceKind;
      if (this.sourceKind === "playlist") this.listInput.value = this.listId;
      await this.loadSource();
      return;
    }
    const logged = await this.plugin.isWebPlatformLoggedIn("youtube").catch(() => false);
    if (this._closed) return;
    if (logged) await this.loadLiked();
    else { this.setStatus("先登录 YouTube 读取「赞过的视频」，或粘贴播放列表链接后点「加载」"); this.renderGrid(); this.updateSelInfo(); }
  }

  onClose() { this._closed = true; this.cancelled = true; this.contentEl.empty(); }

  setStatus(t) { if (this.statusEl) this.statusEl.setText(String(t || "")); }

  refreshDone() {
    const done = {};
    for (const it of this.items) {
      const p = this.plugin.lookupNote ? this.plugin.lookupNote(it.url) : "";
      if (p) done[it.id] = { p };
    }
    this.done = done;
    for (const it of this.items) if (done[it.id]) this.selected.delete(it.id);
  }

  visibleItems() {
    let list = this.items.slice();
    if (this.query) list = list.filter((it) => `${it.title} ${it.author}`.toLowerCase().includes(this.query));
    if (this.sortBy === "dur") list.sort((a, b) => (a.dur || 0) - (b.dur || 0));
    else if (this.sortBy === "views") list.sort((a, b) => (b.views || 0) - (a.views || 0));
    else if (this.sortBy === "title") list.sort((a, b) => String(a.title).localeCompare(String(b.title), "zh"));
    return list;
  }

  updateSelInfo() {
    const n = this.selected.size;
    if (this.countEl) {
      this.countEl.setText(`${this.sourceTitle ? `${this.sourceTitle} · ` : ""}${this.items.length}${this.total > this.items.length ? ` / 共 ${this.total}` : ""} 条`);
    }
    if (this.genBtn) {
      this.genBtn.disabled = this.busyGen || !n;
      this.genBtn.textContent = this.busyGen ? (this.cancelled ? "正在停止…" : "停止生成") : (n ? `生成笔记（${n} 条）` : "生成笔记");
    }
  }

  openLogin() {
    try {
      new WebSiteLoginModal(this.app, this.plugin, {
        platform: "youtube", loginUrl: "https://www.youtube.com/",
        onDone: () => { if (this.sourceKind === "liked") this.loadLiked(true); },
      }).open();
    } catch (e) { vnsNotice(`打开登录页失败：${(e && e.message) || e}`); }
  }

  async loadLiked(force) {
    this.sourceKind = "liked";
    this.listId = "LL";
    if (this.sourceSel) this.sourceSel.value = "liked";
    return this.loadSource(force);
  }

  loadFromInput() {
    const raw = String((this.listInput && this.listInput.value) || "").trim();
    const id = youtubePlaylistFromText(raw);
    if (!id) { vnsNotice("没认出播放列表：粘贴 youtube.com/playlist?list=… 链接，或直接填 PL… 列表 ID", 7000); return; }
    if (id === "LL") { this.loadLiked(true); return; }
    this.sourceKind = "playlist";
    this.listId = id;
    if (this.sourceSel) this.sourceSel.value = "playlist";
    if (this.listInput) this.listInput.value = id;
    this.loadSource(true);
  }

  async loadSource(force) {
    if (this.loading) return;
    this.loading = true;
    this.setStatus(this.sourceKind === "liked" ? "正在读取「赞过的视频」…" : "正在读取播放列表…");
    try {
      if (this.sourceKind === "liked") {
        const ok = await this.plugin.isWebPlatformLoggedIn("youtube").catch(() => false);
        if (!ok) {
          this.setStatus("赞过的视频需要先登录 YouTube：点右上角登录按钮，登录后再点刷新");
          this.updateSelInfo();
          return;
        }
      }
      const res = await this.plugin.fetchYouTubePlaylist(this.listId);
      if (this._closed) return;
      this.items = res.items;
      this.total = res.total || res.items.length;
      this.sourceTitle = res.title || (this.sourceKind === "liked" ? "赞过的视频" : "YouTube 播放列表");
      this.refreshDone();
      this.plugin._ytFavLast = { sourceKind: this.sourceKind, listId: this.listId, title: this.sourceTitle, items: this.items, total: this.total, at: Date.now() };
      this.selected = new Set(this.items.filter((it) => !this.done[it.id]).map((it) => it.id));
      this.renderGrid();
      this.prefetchCovers();
      this.setStatus(`已读取「${this.sourceTitle}」：${this.total} 条${this.total > this.items.length ? `（显示前 ${this.items.length} 条）` : ""}`);
    } catch (e) {
      if (this._closed) return;
      const msg = String((e && e.message) || e);
      this.setStatus(msg);
      vnsNotice(msg, 9000);
      this.renderGrid();
    } finally {
      this.loading = false;
      this.updateSelInfo();
    }
  }

  prefetchCovers() {
    try { this.plugin.prefetchCovers(this.items.map((it) => ({ id: it.id, cover: it.cover }))).catch(() => {}); } catch (e) { /* ignore */ }
  }

  renderGrid() {
    if (!this.gridEl) return;
    const list = this.visibleItems();
    this.gridEl.empty();
    if (!list.length) {
      this.gridEl.createDiv({
        cls: "vns-fav-empty",
        text: this.items.length ? "没有符合筛选条件的视频" : "还没有视频：点右上角「赞过的视频」或粘贴播放列表链接后点「加载」",
      });
      this.updateSelInfo();
      return;
    }
    for (const item of list) {
      const doneRec = this.done[item.id];
      const card = this.gridEl.createDiv({ cls: "vns-fav-card" });
      card.dataset.vnsKey = String(item.id);
      if (this.selected.has(item.id)) card.addClass("is-selected");
      if (doneRec) card.addClass("is-done");
      const thumb = card.createDiv({ cls: "vns-fav-thumb" });
      const coverSrc = this.plugin.coverUrlFor(item.id);
      const img = thumb.createEl("img");
      thumb.addClass("has-img");
      img.loading = "lazy";
      img.alt = "";
      if (coverSrc) img.src = coverSrc;
      img.onerror = () => { try { img.remove(); thumb.removeClass("has-img"); } catch (e) { /* ignore */ } thumb.addClass("is-broken"); };
      if (this.plugin.settings.favCoverCache !== false) {
        if (!this.plugin._coverImgs) this.plugin._coverImgs = new Map();
        this.plugin._coverImgs.set(String(item.id), img);
      }
      if (item.dur) thumb.createDiv({ cls: "vns-fav-dur", text: fmtTime(item.dur) });
      if (doneRec) thumb.createDiv({ cls: "vns-fav-donetag", text: "已生成" });
      const check = thumb.createEl("input", { cls: "vns-fav-check", attr: { type: "checkbox" } });
      check.checked = this.selected.has(item.id);
      check.onchange = () => {
        if (check.checked) this.selected.add(item.id); else this.selected.delete(item.id);
        card.toggleClass("is-selected", check.checked);
        this.updateSelInfo();
      };
      check.onclick = (ev) => ev.stopPropagation();
      thumb.onclick = (ev) => { if (ev.target === check) return; this.playItem(item); };
      const body = card.createDiv({ cls: "vns-fav-body" });
      const titleEl = body.createDiv({ cls: "vns-fav-title", text: item.title });
      titleEl.title = item.title;
      titleEl.tabIndex = 0;
      titleEl.setAttribute("role", "button");
      titleEl.setAttribute("aria-label", `播放：${item.title}`);
      titleEl.onclick = () => this.playItem(item);
      titleEl.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); this.playItem(item); } };
      const meta = body.createDiv({ cls: "vns-fav-meta-line" });
      meta.createSpan({ cls: "vns-fav-author", text: item.author || "YouTube" });
      if (item.views) {
        const st = meta.createSpan({ cls: "vns-fav-stat" });
        setIcon(st, "play");
        st.setAttribute("aria-hidden", "true");
        st.createSpan({ text: `${this.plugin.favNum ? this.plugin.favNum(item.views) : item.views} 播放` });
      }
      const actions = body.createDiv({ cls: "vns-fav-card-actions" });
      const playBtn = actions.createEl("button", { text: "播放", cls: "is-accent" });
      playBtn.onclick = () => this.playItem(item);
      if (doneRec) {
        const openBtn = actions.createEl("button", { text: "打开笔记", cls: "is-ghost" });
        openBtn.onclick = () => { this.app.workspace.openLinkText(doneRec.p, "", false); };
        const againBtn = actions.createEl("button", { text: "重新生成", cls: "is-ghost" });
        againBtn.onclick = () => this.makeNote(item, againBtn, true);
      } else {
        const genBtn = actions.createEl("button", { text: "生成笔记", cls: "is-ghost" });
        genBtn.onclick = () => this.makeNote(item, genBtn, false);
      }
    }
    this.updateSelInfo();
  }

  async playItem(item) {
    if (!item || !item.url) return;
    try {
      if (this.plugin.recordHabit) this.plugin.recordHabit("yt-fav-play");
      await this.plugin.playVideoUrl(item.url);
    } catch (e) { vnsNotice(`播放失败：${(e && e.message) || e}`, 6000); }
  }

  async makeNote(item, btn, force) {
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "生成中…"; }
    this.setStatus(`正在生成笔记：${String(item.title || "").slice(0, 24)}…`);
    try {
      if (force) {
        await this.plugin.generateNoteAuto({ kind: "youtube", id: item.id, url: item.url }, item.url, null, null, { force: true });
      } else {
        await this.plugin.importLinkAuto(item.url);
      }
      const p = this.plugin.lookupNote ? this.plugin.lookupNote(item.url) : "";
      if (p) this.done[item.id] = { p };
      this.selected.delete(item.id);
      this.setStatus(p ? `已生成笔记：${p}` : "已生成笔记");
      this.renderGrid();
    } catch (e) {
      const msg = String((e && e.message) || e);
      this.setStatus(`生成失败：${msg}`);
      vnsNotice(`生成失败：${msg}`, 8000);
      if (btn) { btn.disabled = false; btn.textContent = label || "生成笔记"; }
    }
  }

  async generateSelected() {
    if (this.busyGen) return;
    const list = this.items.filter((it) => this.selected.has(it.id));
    if (!list.length) { vnsNotice("先勾选要生成笔记的视频"); return; }
    this.busyGen = true;
    this.cancelled = false;
    this.updateSelInfo();
    const jobItems = list.map((it) => ({ id: it.id, title: it.title, item: it }));
    try {
      this.plugin.jobStart({ kind: "YouTube 收藏 · 批量生成", total: list.length, list: jobItems, names: list.map((it) => it.title), mode: "light" });
    } catch (e) { /* ignore */ }
    let ok = 0;
    let fail = 0;
    let done = 0;
    for (const it of list) {
      if (this.cancelled) break;
      try { this.plugin.jobUpdate(it.id, { state: "running", stage: "解析/生成" }); } catch (e) { /* ignore */ }
      this.setStatus(`正在生成 ${done + 1}/${list.length}：${String(it.title || "").slice(0, 30)}…`);
      try {
        await this.plugin.importLinkAuto(it.url);
        const p = this.plugin.lookupNote ? this.plugin.lookupNote(it.url) : "";
        if (p) this.done[it.id] = { p };
        this.selected.delete(it.id);
        ok += 1;
        try { this.plugin.jobUpdate(it.id, { state: "done", stage: "完成", path: p || "" }); } catch (e) { /* ignore */ }
      } catch (e) {
        fail += 1;
        try { this.plugin.jobUpdate(it.id, { state: "error", stage: "", msg: String((e && e.message) || e) }); } catch (e2) { /* ignore */ }
      }
      done += 1;
      if (!this._closed) { this.renderGrid(); this.setStatus(`已处理 ${done}/${list.length}：成功 ${ok}${fail ? `，失败 ${fail}` : ""}`); }
    }
    this.busyGen = false;
    this.cancelled = false;
    try { this.plugin.jobEnd({}); } catch (e) { /* ignore */ }
    if (!this._closed) {
      this.updateSelInfo();
      this.setStatus(`生成完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ""}`);
    } else vnsNotice(`YouTube 收藏生成完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ""}`, 8000);
  }
}

class BiliFavModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.folders = [];
    this.items = [];
    this.byId = new Map();
    this.selected = new Set();
    this.done = {};
    this.query = "";
    this.sortBy = "default";
    this.folderId = String(this.opts.folderId || "");
    this.folderTitle = "";
    this.pageNo = 1;
    this.hasMore = false;
    this.total = 0;
    this.busy = false;
    this.token = 0;
  }

  async onOpen() {
    this.modalEl.addClass("vns-bili-modal");
    this.contentEl.addClass("vns-fav-view");
    this.contentEl.addClass("vns-bili-content");

    const head = this.contentEl.createDiv({ cls: "vns-fav-head" });
    const headTitle = head.createDiv({ cls: "vns-fav-head-title" });
    headTitle.createEl("h3", { text: "B站收藏" });
    this.countEl = headTitle.createSpan({ cls: "vns-fav-count", text: "载入中…" });
    // 平台切换放在标题旁（次要导航），不跟右侧的「收藏夹 / 生成笔记」抢位置
    const hubBtn = headTitle.createEl("button", { cls: "clickable-icon vns-fav-switch" });
    setIcon(hubBtn, "arrow-right-left");
    hubBtn.createSpan({ text: "抖音收藏" });
    hubBtn.title = "切换到抖音收藏";
    hubBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openFavHub("douyin"); };
    const tools = head.createDiv({ cls: "vns-fav-tools" });
    this.folderSel = tools.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.folderSel.onchange = () => {
      this.folderId = String(this.folderSel.value || "");
      this.selected.clear();
      this.token += 1;
      this.busy = false;
      this.loadPage(1, { reset: true });
    };
    this.genBtn = tools.createEl("button", { text: "生成笔记", cls: "mod-cta" });
    this.genBtn.onclick = () => {
      if (this.busyGen) { this.cancelled = true; return; }
      this.generateSelected();
    };

    const bar = this.contentEl.createDiv({ cls: "vns-fav-bar" });
    this.searchEl = bar.createEl("input", {
      cls: "vns-fav-search",
      attr: { type: "search", placeholder: "搜索标题 / UP 主…" },
    });
    let searchTimer = 0;
    this.searchEl.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { this.query = String(this.searchEl.value || "").trim().toLowerCase(); this.renderGrid(); }, 120);
    };
    this.sortSel = bar.createEl("select", { cls: "dropdown" });
    for (const [v, label] of [["default", "按收藏时间"], ["dur", "按时长"], ["play", "按播放量"], ["title", "按标题"]]) {
      this.sortSel.createEl("option", { text: label, attr: { value: v } });
    }
    this.sortSel.onchange = () => { this.sortBy = String(this.sortSel.value || "default"); this.renderGrid(); };

    this.reloadBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "刷新收藏夹列表" } });
    setIcon(this.reloadBtn, "refresh-cw");
    this.reloadBtn.title = "刷新收藏夹列表";
    this.reloadBtn.onclick = () => { this.loadFolders(true); };
    this.loginBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "B站登录" } });
    setIcon(this.loginBtn, "log-in");
    this.loginBtn.title = "B站登录（设置 → 播放与阅读）";
    this.loginBtn.onclick = () => {
      try { this.close(); } catch (e) { /* ignore */ }
      this.plugin.openSettingsTo("play");
    };

    this.gridEl = this.contentEl.createDiv({ cls: "vns-fav-grid vns-bili-grid" });

    const foot = this.contentEl.createDiv({ cls: "vns-fav-foot" });
    this.statusEl = foot.createSpan({ cls: "vns-fav-status", text: "…", attr: { role: "status", "aria-live": "polite" } });
    this.moreBtn = foot.createEl("button", { text: "加载更多" });
    this.moreBtn.onclick = () => { if (this.hasMore && !this.busy) this.loadPage(this.pageNo + 1, {}); };
    this.selAllBtn = foot.createEl("button", { text: "全选" });
    this.selAllBtn.onclick = () => {
      for (const it of this.visibleItems()) if (!it.invalid) this.selected.add(it.bvid || it.aid);
      this.renderGrid();
    };
    this.clearSelBtn = foot.createEl("button", { text: "清空" });
    this.failEl = foot.createDiv({ cls: "vns-fav-fail is-empty", attr: { role: "status", "aria-live": "polite" } });
    this.clearSelBtn.onclick = () => { this.selected.clear(); this.renderGrid(); };

    try { this.done = await this.plugin.biliFavIndex(); } catch (e) { this.done = {}; }
    await this.loadFolders(false);
  }

  onClose() { this.cancelled = true; this.contentEl.empty(); }

  setStatus(text) { if (this.statusEl) this.statusEl.textContent = String(text || ""); }

  currentFolder() { return this.folders.find((f) => f.id === this.folderId) || null; }

  async loadFolders(force) {
    this.setStatus("正在读取收藏夹列表…");
    this.token += 1;
    this.busy = false;
    this.gridEl.empty();
    this.folderSel.empty();
    try {
      const list = await this.plugin.biliFavFolders(!!force);
      this.folders = Array.isArray(list) ? list : [];
      if (!this.folders.length) {
        this.setStatus("这个账号还没有收藏夹");
        this.folderSel.createEl("option", { text: "（没有收藏夹）", attr: { value: "" } });
        return;
      }
      for (const f of this.folders) {
        this.folderSel.createEl("option", { text: `${f.title}（${f.count}）`, attr: { value: f.id } });
      }
      const known = this.folders.some((f) => f.id === this.folderId);
      if (!known) {
        // 优先停在「默认收藏夹」，否则第一个
        const def = this.folders.find((f) => /默认收藏夹/.test(f.title));
        this.folderId = (def || this.folders[0]).id;
      }
      this.folderSel.value = this.folderId;
      this.selected.clear();
      await this.loadPage(1, { reset: true });
    } catch (e) {
      const msg = (e && e.message) || String(e);
      this.setStatus(msg);
      this.gridEl.empty();
      const box = this.gridEl.createDiv({ cls: "vns-fav-empty" });
      box.createDiv({ text: msg });
      const btn = box.createEl("button", { text: "打开设置去登录 B站" });
      btn.onclick = () => { try { this.close(); } catch (e2) { /* ignore */ } this.plugin.openSettingsTo("play"); };
    }
  }

  async loadPage(pn, opts) {
    opts = opts || {};
    if (!this.folderId) return;
    if (this.busy) return;
    const tok = ++this.token;
    this.busy = true;
    this.setStatus(opts.reset ? "正在读取收藏夹…" : "正在加载更多…");
    try {
      const res = await this.plugin.biliFavPage(this.folderId, pn, 20);
      if (tok !== this.token) return;   // 换了收藏夹，晚到的结果丢弃
      this.folderTitle = res.folderTitle || ((this.currentFolder() || {}).title || "");
      this.total = res.total || 0;
      this.hasMore = !!res.hasMore;
      this.pageNo = pn;
      if (opts.reset) {
        this.items = [];
        this.byId = new Map();
      }
      for (const it of res.items) {
        const key = it.bvid || it.aid;
        if (!key || this.byId.has(key)) continue;
        this.byId.set(key, it);
        this.items.push(it);
      }
      this.countEl.textContent = `${favCountLabel(this.items.length, this.total)} · ${this.folderTitle}`;
      this.renderGrid();
      const more = this.hasMore ? "还有更多" : "已到底";
      this.setStatus(`已载入 ${this.items.length} 条（${more}）`);
    } catch (e) {
      if (tok !== this.token) return;
      this.setStatus("读取失败：" + ((e && e.message) || e));
      if (!this.items.length) {
        this.gridEl.empty();
        this.gridEl.createDiv({ cls: "vns-fav-empty", text: (e && e.message) || String(e) });
      }
    } finally {
      if (tok === this.token) {
        this.busy = false;
        if (this.moreBtn) this.moreBtn.disabled = !this.hasMore;
      }
    }
  }

  visibleItems() {
    let list = this.items.slice();
    if (this.query) {
      list = list.filter((it) => `${it.title || ""} ${it.up || ""}`.toLowerCase().includes(this.query));
    }
    if (this.sortBy === "dur") list.sort((a, b) => (b.dur || 0) - (a.dur || 0));
    if (this.sortBy === "play") list.sort((a, b) => (b.play || 0) - (a.play || 0));
    if (this.sortBy === "title") list.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "zh"));
    return list;
  }

  renderGrid() {
    if (!this.gridEl) return;
    const list = this.visibleItems();
    this.gridEl.empty();
    if (!list.length) {
      this.gridEl.createDiv({ cls: "vns-fav-empty", text: this.items.length ? "没有符合筛选条件的收藏——清空搜索词，或把排序切回「按收藏时间」" : "这个收藏夹是空的" });
    }
    for (const item of list) {
      const key = item.bvid || item.aid;
      const doneRec = item.bvid ? this.done[item.bvid] : null;
      const card = this.gridEl.createDiv({ cls: "vns-fav-card" });
      if (key) card.dataset.vnsKey = String(key);
      if (this.selected.has(key)) card.addClass("is-selected");
      if (doneRec) card.addClass("is-done");
      if (item.invalid) card.addClass("is-invalid");

      const thumb = card.createDiv({ cls: "vns-fav-thumb" });
      // 只挂本地缓存封面：Obsidian CSP 只放行 img-src app: data:，远程封面加载必然失败。
      // 还没有本地缓存时先建一个空 <img> 并登记到 _coverImgs——prefetchCovers() 落盘后会原地补上 src，
      // 所以这里不能直接标 is-broken（否则图永远不会补）
      // B站条目没有 id 字段，封面缓存键与选中键一致（bvid 优先，退回 aid）
      const coverSrc = this.plugin.coverUrlFor(key);
      const img = thumb.createEl("img");
      thumb.addClass("has-img");
      img.loading = "lazy";
      img.alt = "";
      if (coverSrc) img.src = coverSrc;
      img.onerror = () => { try { img.remove(); thumb.removeClass("has-img"); } catch (e) { /* ignore */ } thumb.addClass("is-broken"); };
      if (this.plugin.settings.favCoverCache !== false) {
        if (!this.plugin._coverImgs) this.plugin._coverImgs = new Map();
        this.plugin._coverImgs.set(String(key), img);
      }
      if (item.dur) thumb.createDiv({ cls: "vns-fav-dur", text: fmtTime(item.dur) });
      if (item.invalid) thumb.createDiv({ cls: "vns-fav-tagtype", text: "失效" });
      else if (item.audio) thumb.createDiv({ cls: "vns-fav-tagtype", text: "音频" });
      else if (item.page > 1) thumb.createDiv({ cls: "vns-fav-tagtype", text: `${item.page}P` });
      if (doneRec) thumb.createDiv({ cls: "vns-fav-donetag", text: "已生成" });
      const check = thumb.createEl("input", { cls: "vns-fav-check", attr: { type: "checkbox" } });
      check.checked = this.selected.has(key);
      check.title = "选中这条（可批量生成笔记）";
      check.onclick = (ev) => {
        ev.stopPropagation();
        if (check.checked) this.selected.add(key); else this.selected.delete(key);
        card.toggleClass("is-selected", check.checked);
        this.updateSelInfo();
      };
      thumb.onclick = (ev) => {
        if (ev.target === check) return;
        if (item.invalid) { vnsNotice("这条收藏在 B站 已经失效了", 4000); return; }
        this.playItem(item);
      };

      const body = card.createDiv({ cls: "vns-fav-body" });
      const titleEl = body.createDiv({ cls: "vns-fav-title", text: item.title });
      titleEl.title = item.title;
      titleEl.tabIndex = 0;
      titleEl.setAttribute("role", "button");
      titleEl.setAttribute("aria-label", `播放：${item.title}`);
      const playByTitle = () => {
        if (item.invalid) { vnsNotice("这条收藏在 B站 已经失效了", 4000); return; }
        this.playItem(item);
      };
      titleEl.onclick = playByTitle;
      titleEl.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); playByTitle(); } };
      const meta = body.createDiv({ cls: "vns-fav-meta-line" });
      meta.createSpan({ cls: "vns-fav-author", text: item.up || "未知 UP 主" });
      if (item.playText || item.play) {
        meta.createSpan({ cls: "vns-fav-stat", text: `${item.playText || item.play} 播放` });
      }
      const actions = body.createDiv({ cls: "vns-fav-card-actions" });
      const playBtn = actions.createEl("button", { text: "播放", cls: "is-accent" });
      playBtn.disabled = !!item.invalid;
      playBtn.onclick = () => this.playItem(item);
      if (doneRec) {
        const openBtn = actions.createEl("button", { text: "打开笔记", cls: "is-ghost" });
        openBtn.onclick = () => { this.app.workspace.openLinkText(doneRec.p, "", false); };
        // 已生成过：给一个显式的「重新生成」（原地替换自动区段，手写内容保留）
        const againBtn = actions.createEl("button", { text: "重新生成", cls: "is-ghost" });
        againBtn.onclick = () => this.makeNote(item, againBtn, true);
      } else {
        const noteBtn = actions.createEl("button", { text: "生成笔记", cls: "is-ghost" });
        noteBtn.onclick = () => this.makeNote(item, noteBtn);
      }
    }
    if (list.length && this.plugin.settings.favCoverCache !== false) {
      this.plugin.prefetchCovers(this.items).catch(() => {});
    }
    this.updateSelInfo();
  }

  updateSelInfo() {
    if (!this.genBtn) return;
    if (this.busyGen) {
      // 生成中：按钮变成「停止」，随时能中断这批任务
      this.genBtn.textContent = "停止生成";
      this.genBtn.disabled = false;
      return;
    }
    const n = this.selected.size;
    this.genBtn.textContent = n ? `生成笔记（${n}）` : "生成笔记";
    this.genBtn.disabled = !n;
  }

  async playItem(item) {
    if (!item || !item.url) { vnsNotice("这条没有可播放的链接", 4000); return; }
    try {
      this.plugin.recordHabit && this.plugin.recordHabit("bili-fav-play");
      await this.plugin.playVideoUrl(item.url);
    } catch (e) {
      vnsNotice("播放失败：" + ((e && e.message) || e), 6000);
    }
  }

  /** 单条生成成功后只更新那一张卡，不整墙重建（几百条收藏时重建会重载全部封面并丢失滚动位置） */
  refreshCardDone(key) {
    if (!this.gridEl || !key) return;
    const card = this.gridEl.querySelector(`.vns-fav-card[data-vns-key="${String(key).replace(/"/g, "")}"]`);
    if (!card) { this.renderGrid(); return; }
    card.addClass("is-done");
    card.removeClass("is-selected");
    if (!card.querySelector(".vns-fav-donetag")) {
      const body = card.querySelector(".vns-fav-body") || card;
      body.createDiv({ cls: "vns-fav-donetag", text: "已生成" });
    }
  }

  async makeNote(item, btn, force) {
    if (!item || item.invalid) return;
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "生成中…"; }
    this.setStatus(`正在生成笔记：${String(item.title || "").slice(0, 24)}…`);
    const folderTitle = this.folderTitle || (this.currentFolder() || {}).title || "未分类";
    const liveId = `bili:${item.bvid || item.aid || item.url || item.title}`;
    this.plugin.noteJobStart(liveId, `生成笔记：${String(item.title || "B站视频").slice(0, 80)}`, "准备中", "B站收藏");
    let liveDone = false;
    const finishLive = (patch) => {
      if (liveDone) return;
      liveDone = true;
      try { this.plugin.noteJobFinish(liveId, patch); } catch (e) { /* ignore */ }
    };
    try {
      const file = await this.plugin.biliFavNote(item, folderTitle, {
        force: !!force,
        onProgress: (ev) => {
          const stage = (ev && (ev.stage || ev.message)) || "处理中";
          const pct = ev && ev.total ? ` ${Math.min(100, Math.round(((ev.done || 0) * 100) / ev.total))}%` : "";
          try { this.plugin.noteJobUpdate(liveId, { stage: stage + pct }); } catch (e) { /* ignore */ }
        },
      });
      if (file && file.path) finishLive({ state: "done", stage: "完成", path: file.path });
      else finishLive({ state: "error", msg: "没有生成笔记" });
      if (file && item.bvid) {
        this.done[item.bvid] = { p: file.path, at: Date.now() };
        this.selected.delete(item.bvid);
        this.selected.delete(item.aid);
        vnsNotice(`已生成笔记：${file.path}`, 5000);
        this.refreshCardDone(item.bvid);
        this.updateSelInfo();
        this.setStatus(`已生成：${file.path}`);
      } else {
        this.setStatus("生成完成，但没有拿到笔记路径");
      }
    } catch (e) {
      const msg = (e && e.message) || String(e);
      finishLive({ state: "error", msg });
      vnsNotice("生成失败：" + msg, 8000);
      this.setStatus("生成失败：" + msg);
    } finally {
      if (!liveDone) finishLive({ state: "error", msg: "生成中断" });
      if (btn) { btn.disabled = false; btn.textContent = label || "生成笔记"; }
    }
  }

  async generateSelected() {
    const keys = [...this.selected];
    if (!keys.length) return;
    const list = keys.map((k) => this.byId.get(k)).filter((it) => it && !it.invalid);
    if (!list.length) { vnsNotice("选中的都是失效条目", 4000); return; }
    if (this.busyGen) return;
    if (this.plugin._job && this.plugin._job.running) { vnsNotice("已有批量任务在运行，等它结束或到控制台停止后再开", 6000); return; }
    this.busyGen = true;
    this.cancelled = false;
    // 按钮此刻要变成「停止生成」并保持可点，否则中途取消形同虚设
    this.updateSelInfo();
    // 生成期间锁住卡片上的按钮与复选框，否则同一个条目能被点两次并发跑
    const unlock = this.lockGrid(true);
    const tok0 = JSON.parse(JSON.stringify((this.plugin.settings.tokenUsage || {}).total || {}));
    const folderTitle = this.folderTitle || "未分类";
    // 任务中心：与抖音批量一致，在工作台 → 任务中心 可查看这一批 B站视频笔记的进度
    const jobItems = list.map((it) => Object.assign({}, it, { __vnsBili: true, __folder: folderTitle }));
    this.plugin.jobStart({
      kind: "B站收藏 · 批量生成",
      total: jobItems.length,
      list: jobItems,
      names: jobItems.map((it) => String(it.title || "B站视频")),
      mode: "bili",
    });
    let ok = 0;
    const failed = [];
    try {
      let started = 0;
      // 同抖音批量：有常驻 worker 时 GPU 是串行的，可以多开一条；否则维持 2 免得爆显存
      const conc = (this.plugin._asrWorker && !this.plugin._asrWorker.dead) ? 3 : 2;
      if (this.plugin._asrWorker) this.plugin.touchAsrWorkerIdle();
      await mapLimit(list, conc, async (item) => {
        if (this.cancelled) return;
        started += 1;
        const rowKey = item.bvid || item.aid;
        this.plugin.jobUpdate(rowKey, { state: "running", stage: "读取字幕 / 生成" });
        this.setStatus(`批量生成 ${started}/${list.length}：${String(item.title || "").slice(0, 20)}…`);
        try {
          const file = await this.plugin.biliFavNote(item, folderTitle, {
            onProgress: (ev) => {
              const stage = (ev && (ev.stage || ev.message)) || "处理中";
              const pct = ev && ev.total ? ` ${Math.min(100, Math.round(((ev.done || 0) * 100) / ev.total))}%` : "";
              this.plugin.jobUpdate(rowKey, { stage: stage + pct });
            },
          });
          // selected 的键既可能是 bvid 也可能是 aid，两个都清，否则计数虚高
          const doneKey = item.bvid || item.aid;
          if (file && doneKey) {
            this.done[doneKey] = { p: file.path, at: Date.now() };
            this.selected.delete(item.bvid);
            this.selected.delete(item.aid);
            ok += 1;
            this.plugin.jobUpdate(doneKey, { state: "done", stage: "完成", path: file.path || "" });
          } else {
            this.plugin.jobUpdate(rowKey, { state: "error", stage: "", msg: "没有生成笔记" });
          }
        } catch (e) {
          const msg = (e && e.message) || String(e);
          console.debug("[vns] B站收藏批量生成失败", msg);
          failed.push({ item, msg });
          this.plugin.jobUpdate(item.bvid || item.aid, { state: "error", stage: "", msg });
        }
      });
      if (this.cancelled) this.setStatus(`已停止：已完成 ${ok} / ${list.length}`);
      this.failed = failed.length ? failed : null;
      this.renderFailed();
      this.renderGrid();
      const tail = this.cancelled ? "（已手动停止）" : "";
      this.setStatus(`批量完成${tail}：成功 ${ok} / ${list.length}${failed.length ? `，失败 ${failed.length}` : ""}`);
      if (!failed.length && ok) vnsNotice(`B站收藏：成功生成 ${ok} / ${list.length} 条笔记`, 6000);
    } finally {
      this.busyGen = false;
      this.cancelled = false;
      unlock();
      this.updateSelInfo();   // 内部会按 selected.size 决定 disabled，不再重复写
      try {
        const tok1 = (this.plugin.settings.tokenUsage || {}).total || {};
        const used = Math.max(0, (Number(tok1.input || 0) + Number(tok1.output || 0)) - (Number(tok0.input || 0) + Number(tok0.output || 0)));
        this.plugin.jobEnd({ tokens: used });
      } catch (e) { /* ignore */ }
    }
  }

  /** 批量生成的失败清单：每条列出标题与原因，可一键重试（失败项并回选中集再跑一遍） */
  renderFailed() {
    if (!this.failEl) return;
    const list = Array.isArray(this.failed) ? this.failed : [];
    this.failEl.empty();
    this.failEl.toggleClass("is-empty", !list.length);
    if (!list.length) return;
    const head = this.failEl.createDiv({ cls: "vns-fav-fail-head" });
    head.createEl("span", { cls: "vns-fav-fail-title", text: `${list.length} 条没生成成功` });
    const retryAll = head.createEl("button", { cls: "mod-cta", text: "重试失败项" });
    retryAll.onclick = () => this.retryFailed();
    const dismiss = head.createEl("button", { text: "知道了" });
    dismiss.onclick = () => { this.failed = null; this.renderFailed(); };
    for (const f of list) {
      const row = this.failEl.createDiv({ cls: "vns-fav-fail-row" });
      row.createSpan({ cls: "vns-fav-fail-name", text: (f.item && (f.item.title || f.item.bvid)) || "" });
      row.createSpan({ cls: "vns-fav-fail-msg", text: f.msg || "" });
    }
  }

  async retryFailed() {
    if (this.busyGen) return;
    const list = Array.isArray(this.failed) ? this.failed : [];
    const keys = new Set();
    for (const f of list) {
      const it = f.item || null;
      const k = it && (it.bvid || it.aid);
      if (k && this.byId.has(k)) keys.add(k);
    }
    this.failed = null;
    this.selected = new Set(keys);
    this.renderFailed();
    if (!keys.size) { this.renderGrid(); return; }
    this.renderGrid();
    await this.generateSelected();
  }

  /**
   * 批量生成期间禁用卡片上的交互控件。
   * 不保存/恢复旧 disabled 状态：恢复时列表多半已被重建（renderGrid），新卡片默认可点即可。
   * 真正需要保持禁用态的（如失效条目）由 renderGrid 自己负责。
   */
  lockGrid(lock) {
    if (!this.gridEl) return () => {};
    const els = this.gridEl.querySelectorAll("button, input, select");
    if (lock) {
      els.forEach((el) => { el.disabled = true; });
      return () => {
        const cur = this.gridEl && this.gridEl.isConnected ? this.gridEl.querySelectorAll("button, input, select") : [];
        cur.forEach((el) => { el.disabled = false; });
      };
    }
    return () => {};
  }
}
