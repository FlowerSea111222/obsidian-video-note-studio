/* 领域方法拆分（从 src/modules/70-player-favs.js 的 VideoPlayerView 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：逐字稿侧栏 / 搜索。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsPlayerTranscriptDomain = {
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
  },

  toggleTranscript(open, persist = true) {
    this.transcriptPanel.hidden = !open;
    this.contentEl.toggleClass("vns-side-open", open);
    this.transcriptBtn?.setAttribute("aria-pressed", String(open));
    if (persist) {
      this.plugin.settings.transcriptOpen = open;
      this.plugin.saveSettings();
    }
    this.placeTranscript();
  },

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
  },

  resumeTranscript() {
    this.followPaused = false;
    this.resumeBtn.hidden = true;
    this._tsHighlighted?.removeClass("is-current");
    this._tsHighlighted = null;
    this.followTranscript(this.currentTime());
    if (!this._tsHighlighted) this.transcriptBox.scrollTop = 0;
  },

  /** 输入防抖：连续打字只搜一次（每敲一下全量重建高亮在长逐字稿上会卡） */
  scheduleTranscriptSearch() {
    if (this._tsSearchTimer) clearTimeout(this._tsSearchTimer);
    this._tsSearchTimer = setTimeout(() => {
      this._tsSearchTimer = null;
      this.searchTranscript();
    }, 150);
  },

  /** 把还在排队的防抖搜索立刻执行；返回是否执行了 */
  flushTranscriptSearch() {
    if (!this._tsSearchTimer) return false;
    clearTimeout(this._tsSearchTimer);
    this._tsSearchTimer = null;
    this.searchTranscript();
    return true;
  },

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
  },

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
  },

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
};
