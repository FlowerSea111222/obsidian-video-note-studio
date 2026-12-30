/* 播放器视图 VideoPlayerView */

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
    setVnsTooltip(clearBtn, "清除当前视频");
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
    setVnsTooltip(this.biliLoginBtn, "扫码登录后，播放器使用你的账号清晰度（具体画质取决于视频与账号权限）");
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
    setVnsTooltip(this.noteBtn, has
      ? "已有笔记：只更新自动区段，手写内容保留（覆盖前会备份）"
      : "转录 / 字幕 → AI 笔记");
  }

  bindGeneratedNote(link, path) {
    if (this.link && canonicalUrl(this.link.url) !== canonicalUrl(link.url)) return;
    this.link ||= link;
    this.notePath = path;
    this.loadSummaryPanel().catch(() => {});
    this.syncSubtitleTrack().catch(() => {});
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

  /** 同步 B站登录按钮显隐：已登录时完全隐藏，不打扰 */
  _syncBiliLoginBtn() {
    if (!this.biliLoginBtn) return;
    const logged = !!this.plugin.hasBiliLogin();
    setElStyle(this.biliLoginBtn, "display", logged ? "none" : "");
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

  /** 统一定时器入口：重复挂载时先清掉旧的，避免多个 interval 同时 tick */
  startTick(ms) {
    if (this.timer) { try { clearInterval(this.timer); } catch (e) { /* ignore */ } }
    this.timer = setInterval(() => this.tick(), ms);
  }

  resetStageAspect() {
    this.stageAspect = 0;
    if (!this.stage) return;
    setElStyle(this.stage, "width", "");
    setElStyle(this.stage, "height", "");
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
    // 用构造样式表（adoptedStyleSheets）给影子树上样式，避免动态创建 <style> 元素
    let shadowCss = READER_SHADOW_CSS;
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
      shadowCss = READER_SHADOW_CSS + "\n" + extra.join("\n");
    } catch (e) { /* 取不到就用主题变量兜底 */ }
    const applyShadowCss = () => {
      try {
        if (shadow && shadow.adoptedStyleSheets && typeof CSSStyleSheet !== "undefined") {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(shadowCss);
          shadow.adoptedStyleSheets = [sheet];
        }
      } catch (e) { /* 老内核不支持构造样式表时退化为无额外样式 */ }
    };
    applyShadowCss();
    const setTip = (t) => { try { tipEl.textContent = t; } catch (e) { /* ignore */ } };
    try { shadow.replaceChildren(tipEl); } catch (e) { try { wrap.setText(tipEl.textContent); } catch (e2) { /* ignore */ } }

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
      // clean 已经过 extractMainHtml 白名单清洗；用 DOMParser + importNode 挂载，避免 innerHTML 赋值
      const parsed = new DOMParser().parseFromString(clean, "text/html");
      const nodes = parsed && parsed.body ? Array.from(parsed.body.childNodes) : [];
      host.replaceChildren(...nodes.map((n) => document.importNode(n, true)));
      applyShadowCss();
      try { shadow.replaceChildren(host); } catch (e) {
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

  /** 原生播放器：视频 + 可选独立音轨（DASH）+ 自绘控制条 */
  /* 画质菜单：Obsidian 原生 Menu（外观 / 定位 / 键盘操作 / 焦点回收全交给核心，
     不再自己建 div.menu 并手算 left/top） */
}
