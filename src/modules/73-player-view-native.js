/* 领域方法拆分（从 src/modules/70-player-favs.js 的 VideoPlayerView 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：原生播放器 / 控制条 / 进度 / 音量。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsPlayerNativeDomain = {
  /** 当前音量（原生播放器；webview 模式返回 1 不影响） */
  volumeNow() {
    return this.videoEl ? this.videoEl.volume : 1;
  },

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
      setElStyle(fill, "height", `${pct}%`);
      setElStyle(knob, "bottom", `${pct}%`);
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
  },

  /** 同步自绘竖轨 + 浮层数字 */
  syncVolTrack(track, v) {
    if (track && typeof track.setValue === "function") track.setValue((Number(v) || 0) * 100);
  },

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
  },

  destroyHls() {
    if (this.hls) { try { this.hls.destroy(); } catch (e) { /* ignore */ } this.hls = null; }
  },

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
    if (opts.title) setVnsTooltip(this.videoEl, opts.title);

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
      if (title) setVnsTooltip(b, title);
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
    this._lastTickTime = -1; // 新视频首轮 tick 一定要完整走一遍（字幕跟随 / 初始高亮）
    this.timer = setInterval(() => this.tick(), 500);
    this.renderProgress();
    this.updateClock();
    // 分集字幕：已经落盘的直接挂成字幕轨（没有就等用户点「字幕」时再抓）
    this.syncSubtitleTrack().catch(() => {});
  },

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
  },

  detachSubtitleTrack() {
    if (this.subTrack && this.subTrack.parentElement) {
      try { this.subTrack.parentElement.removeChild(this.subTrack); } catch (e) { /* ignore */ }
    }
    this.subTrack = null;
  },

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
  },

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
  },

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
  },

  togglePlay() {
    if (this.webviewEl) { this.webviewTogglePlay(); return; }
    if (!this.videoEl) return;
    const willPlay = this.videoEl.paused;
    if (willPlay) this.videoEl.play().catch((e) => this.showPlayerMsg(playerMsgText("play", e && e.message)));
    else this.videoEl.pause();
    this.pulsePlayIcon(willPlay);
  },

  /** 中央播放/暂停脉冲反馈图标（600ms 自动消失） */
  pulsePlayIcon(willPlay) {
    if (!this.stage) return;
    const el = this.stage.createDiv({ cls: "vns-pulse-icon" });
    setCtlIcon(el, willPlay ? "play" : "pause");
    setTimeout(() => { try { el.remove(); } catch (e) { /* ignore */ } }, 650);
  },

  /** 控制条按钮点击弹跳反馈 */
  popCtlBtn(btn) {
    if (!btn || !btn.addClass) return;
    btn.addClass("is-pop");
    setTimeout(() => { try { btn.removeClass("is-pop"); } catch (e) { /* ignore */ } }, 280);
  },

  syncAudio() {
    if (!this.audioEl || !this.videoEl) return;
    if (Math.abs((this.audioEl.currentTime || 0) - (this.videoEl.currentTime || 0)) > 0.3) {
      this.audioEl.currentTime = this.videoEl.currentTime || 0;
    }
    if (this.videoEl.paused) this.audioEl.pause();
    else this.audioEl.play().catch(() => {});
  },

  toggleMute() {
    if (!this.videoEl) return;
    const muted = !this.videoEl.muted;
    this.videoEl.muted = muted;
    if (this.audioEl) this.audioEl.muted = muted;
    setCtlIcon(this.muteBtn, muted ? "volume-x" : "volume-2");
  },

  setVolume(v) {
    const vol = clampVolume(v);
    if (this.videoEl) this.videoEl.volume = vol;
    if (this.audioEl) this.audioEl.volume = vol;
    this.syncVolTrack(this.volSlider, vol);
    if (this.muteBtn && this.videoEl) setCtlIcon(this.muteBtn, muteIconName(this.videoEl.muted));
    if (this.link && this.link.kind === "douyin") {
      this.plugin.settings.wvVolume = vol;
      clearTimeout(this._volSaveT);
      this._volSaveT = setTimeout(() => this.plugin.saveSettings().catch((e) => swallow("保存设置", e)), 800);
    }
  },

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
  },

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
  },

  applyRate(next) {
    if (this.videoEl) this.videoEl.playbackRate = next;
    if (this.audioEl) this.audioEl.playbackRate = next;
    if (this.rateBtn) this.rateBtn.setText(rateText(next));
  },

  cycleRate() {
    const next = nextPlayRate(this.videoEl ? this.videoEl.playbackRate : 1);
    this.applyRate(next);
    // 倍速是跨视频的偏好，记住它
    this.plugin.settings.playRate = next;
    this.plugin.saveSettings().catch((e) => swallow("保存设置", e));
  },

  /** 上次看到哪：同一个视频重开时提示续播（不自动跳，避免误以为卡住） */
  restoreProgress() {
    const rec = this.plugin.readProgress(this.link);
    if (!rec || !(rec.t > 5)) return;
    const dur = this.videoEl.duration;
    if (isFinite(dur) && rec.t > dur - 8) return;   // 已经看到结尾就别再跳
    this.seek(rec.t);
    vnsNotice(`从上次位置继续：${fmtTime(rec.t)}`, 3500);
  },

  /** 每 5 秒记一次播放位置，避免 timeupdate 把磁盘写爆 */
  saveProgressThrottled() {
    const now = Date.now();
    if (this._lastProgressAt && now - this._lastProgressAt < 5000) return;
    this._lastProgressAt = now;
    if (!this.videoEl || this.videoEl.paused) return;
    this.plugin.saveProgress(this.link, this.videoEl.currentTime, this.videoEl.duration);
  },

  toggleFullscreen() {
    const target = this.contentEl;
    const doc = target.ownerDocument;
    if (doc.fullscreenElement) doc.exitFullscreen();
    else target.requestFullscreen && target.requestFullscreen();
  },

  showQualityMenu(qualities, currentQn) {
    this.hideQualityMenu();
    if (!qualities || !qualities.length) return;
    const menu = new Menu();
    for (const q of qualities) {
      const cur = q.qn === currentQn;
      menu.addItem((item) => {
        item.setTitle(qualityItemText(q));
        if (cur) item.setChecked(true);
        if (q.available === false) item.setDisabled(true);
        item.onClick(() => {
          if (q.available === false) { vnsNotice(`「${q.label}」需要登录对应账号或更高权限`, 5000); return; }
          this.switchBiliQuality(q.qn);
        });
      });
    }
    this.qualityMenu = menu;
    // 菜单定位：优先用触发按钮的真实位置；拿不到时退回鼠标事件
    let domRect = null;
    if (this.qualityBtn && this.qualityBtn.getBoundingClientRect) domRect = this.qualityBtn.getBoundingClientRect();
    if (domRect && Number.isFinite(domRect.left) && Number.isFinite(domRect.top)) {
      menu.showAtPosition({ x: domRect.left, y: domRect.top });
    } else {
      menu.showAtMouseEvent({ preventDefault() {}, stopPropagation() {} });
    }
  },

  hideQualityMenu() {
    if (this.qualityMenu) { try { this.qualityMenu.hide && this.qualityMenu.hide(); } catch (e) { /* ignore */ } this.qualityMenu = null; }
  },

  /* ---------- 生成进度：状态行里显示「阶段 + 进度条 + 已用时」 ---------- */
  beginProgress(title) {
    this._prog = progressSeed(title, Date.now());
    this._progSig = "";
    if (!this._progTimer) this._progTimer = setInterval(() => this.paintProgress(), 500);
    // 秒表每半秒变一次：别让读屏跟着念，结束后恢复
    if (this.statusEl) this.statusEl.setAttribute("aria-live", "off");
    this.paintProgress();
  },

  updateProgress(ev) {
    if (!ev) return;
    if (!this._prog) this.beginProgress("生成笔记");
    if (ev.stage) this._prog.stage = ev.stage;
    if (typeof ev.done === "number") this._prog.done = ev.done;
    if (typeof ev.total === "number") this._prog.total = ev.total;
    this.paintProgress();
  },

  paintProgress() {
    if (!this._prog || !this.statusEl) return;
    const p = this._prog;
    if (!this._progText || !this._progText.isConnected) {
      this.statusEl.empty();
      this._progText = this.statusEl.createSpan({ cls: "vns-prog-text" });
      this._progBar = this.statusEl.createDiv({ cls: "vns-prog" });
      this._progFill = this._progBar.createDiv({ cls: "vns-prog-fill" });
      this._progSig = "";
    }
    // 该写什么由 progressView 决定，这里只负责落到 DOM 上
    const view = progressView(p, Date.now());
    // 每 500ms 轮询一次画面，但内容没变（例如进度停在原地等网络）就别重复写 DOM
    const sig = `${view.text}|${view.busy}|${view.indeterminate}|${view.fill}|${JSON.stringify(view.aria)}`;
    if (sig === this._progSig) return;
    this._progSig = sig;
    this._progText.setText(view.text);
    this.statusEl.removeClass("is-empty");
    this.statusEl.setAttribute("aria-busy", view.busy);
    if (view.indeterminate) this._progBar.addClass("is-indeterminate");
    else this._progBar.removeClass("is-indeterminate");
    setElStyle(this._progFill, "transform", view.fill);
    for (const [k, v] of Object.entries(view.aria)) this._progBar.setAttribute(k, v);
    if (view.indeterminate) this._progBar.removeAttribute("aria-valuenow");
  },

  endProgress(text) {
    if (this._progTimer) { clearInterval(this._progTimer); this._progTimer = 0; }
    this._prog = null;
    this._progSig = "";
    this._progText = null; this._progBar = null; this._progFill = null;
    const done = progressReset(text);
    if (this.statusEl) {
      this.statusEl.empty();
      this.statusEl.removeAttribute("aria-live");
      this.statusEl.setAttribute("aria-busy", done.busy);
    }
    this.setStatus(done.text);
  },

  renderProgress() {
    if (!this.videoEl || !this.progFill) return;
    const dur = this.videoEl.duration || this.link && this.link.duration || 0;
    const cur = this.videoEl.currentTime || 0;
    const pct = seekPercent(cur, dur);
    setElStyle(this.progFill, "width", `${pct}%`);
    if (this.progTrack) {
      this.progTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
      this.progTrack.setAttribute("aria-valuetext", clockLabel(cur, dur));
    }
    try {
      if (this.videoEl.buffered && this.videoEl.buffered.length) {
        const bufEnd = this.videoEl.buffered.end(this.videoEl.buffered.length - 1);
        setElStyle(this.progBuf, "width", dur > 0 ? `${Math.min(100, (bufEnd / dur) * 100)}%` : "0%");
      }
    } catch (e) { /* ignore */ }
    if (this.ctlTime) {
      this.ctlTime.setText(clockLabel(cur, dur));
    }
  },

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
  },

  tick() {
    if (this.videoEl) {
      const v = this.videoEl;
      const t = v.currentTime || 0;
      // 暂停（含刚打开还没播）且播放位置没动：这一拍什么都不用做，省掉字幕跟随与进度保存的常驻开销。
      // 首轮（_lastTickTime = -1）、暂停时拖动进度条、恢复播放都会因为 t 变化而走完整分支。
      const idle = v.paused && t === this._lastTickTime;
      this._lastTickTime = t;
      this.lastKnownTime = t;
      if (!idle) {
        if (this.audioEl && !v.paused) this.syncAudio();
        this.followTranscript(t);
        this.saveProgressThrottled();
      }
    } else if (this.iframeEl && this.link && this.link.kind === "youtube") {
      try {
        this.iframeEl.contentWindow.postMessage(
          JSON.stringify({ event: "command", func: "getCurrentTime", args: [] }), "*");
      } catch (e) { /* 跨域忽略 */ }
    } else if (this.webviewEl && !this.wvStateTimer) {
      // 控制条挂载后 syncWebviewState（800ms）已经在同步 lastKnownTime，这里不必再往页面里 eval 一次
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
  },

  updateClock() {
    // 底部状态栏已移除；此方法保留为空，兼容内部调用点
  },

  currentTime() {
    if (this.videoEl) return this.videoEl.currentTime || 0;
    return this.lastKnownTime || 0;
  },

  /** 播放器时长（webview / iframe 场景也可用） */
  currentDuration() {
    if (this.videoEl && isFinite(this.videoEl.duration)) return this.videoEl.duration || 0;
    return (this.link && this.link.duration) || 0;
  }
};
