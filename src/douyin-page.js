// 由 tools/extract-mixin.mjs 从 src/main.js 抽出（2026-12-13）。
// 这些方法只用 this 和传入的 h（模块级工具函数），所以用工厂 + mixin 挂回原型，
// 调用点一行都不用改。
module.exports = function build(h) {
  const {
    runProcess, runProcessBinary, mapLimit, chat,
    cleanSubtitleLine, dedupeSubtitleRows, transcriptLooksBad, pickRelevantTranscript,
    frameHash, frameHashDistance, brightMaskXor, fmtTime, slug,
    ASR_BRIDGE_B64, LIVE_PROCS, cp, nodeFs, nodePath, nodeOs,
    ensureFolder, uniquePath, normalizePath, Notice, mimeForPath, PLAY_CACHE_SOFT, setCtlIcon, PICK_PLAY_SRC,
    playerShortcutAction, createPlayerKeys, holdPlayRate, playerHoldSeekOn, playerHoldFactor, PLAYER_HOLD_TICK_MS,
    playerMouseAction, createMouseClickRecognizer,
    writeTmpJson, rewriteHlsPlaylist, setElStyle
  } = h;
  void runProcessBinary; void mapLimit; void cleanSubtitleLine; void dedupeSubtitleRows;
  void transcriptLooksBad; void pickRelevantTranscript; void frameHash; void frameHashDistance;
  void brightMaskXor; void fmtTime; void slug; void ASR_BRIDGE_B64; void LIVE_PROCS; void cp;
  void nodeFs; void nodePath; void nodeOs; void ensureFolder; void uniquePath; void normalizePath;
  void Notice; void chat; void runProcess; void PLAY_CACHE_SOFT;
  return {
  /** 笔记正文里的播放器：现取直链 + 原生 <video> 播放（干净的播放界面，不会过期） */
  async renderNotePlayer(src, el) {
    const wrap = el.createDiv({ cls: "vns-note-player" });
    const stage = wrap.createDiv({ cls: "vns-note-stage" });
    // 不用原生 controls：Chromium 内置控件条只在「播放中且鼠标离开视频」时才会自己淡出，
    // 暂停就永远挂在画面上，也没法用 CSS 关掉。这里整套自绘，显隐才可控。
    const video = stage.createEl("video", { attr: { playsinline: "playsinline", preload: "metadata" } });
    const ctl = stage.createDiv({ cls: "vns-note-ctl" });
    const prog = ctl.createDiv({ cls: "vns-note-prog" });
    const progFill = prog.createDiv({ cls: "vns-note-prog-fill" });
    const row = ctl.createDiv({ cls: "vns-note-row" });
    const playBtn = row.createEl("button", { cls: "vns-note-btn", attr: { "aria-label": "播放 / 暂停" } });
    setCtlIcon(playBtn, "play");
    const timeEl = row.createSpan({ cls: "vns-note-time", text: "0:00 / 0:00" });
    row.createDiv({ cls: "vns-note-spacer" });
    const muteBtn = row.createEl("button", { cls: "vns-note-btn", attr: { "aria-label": "静音" } });
    setCtlIcon(muteBtn, "volume-2");
    const vol = row.createEl("input", { cls: "vns-note-vol", attr: { type: "range", min: "0", max: "100", value: "100", "aria-label": "音量" } });
    // P4：倍速（记住上次选择；换源后重新套上）
    const RATES = [0.75, 1, 1.25, 1.5, 2];
    const rateKey = "vns-note-rate";
    let rate = 1;
    try { const cached = Number(this.app.loadLocalStorage(rateKey)); if (RATES.indexOf(cached) >= 0) rate = cached; } catch (e) { /* ignore */ }
    const rateBtn = row.createEl("button", { cls: "vns-note-btn vns-note-rate", attr: { "aria-label": "播放速度" } });
    const paintRate = () => { try { video.playbackRate = rate; } catch (e) { /* ignore */ } rateBtn.setText(rate + "x"); };
    paintRate();
    rateBtn.onclick = () => { rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length]; paintRate(); try { this.app.saveLocalStorage(rateKey, rate); } catch (e) { /* ignore */ } };
    const fsBtn = row.createEl("button", { cls: "vns-note-btn", attr: { "aria-label": "全屏" } });
    setCtlIcon(fsBtn, "maximize");

    // P4：进度条可点可拖（点哪儿跳到哪儿，拖拽跟手）
    const seekTo = (clientX) => {
      const rect = prog.getBoundingClientRect();
      const dur = video.duration;
      if (!rect.width || !isFinite(dur) || dur <= 0) return;
      const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      try { video.currentTime = pct * dur; } catch (e) { /* ignore */ }
      setElStyle(progFill, "width", pct * 100 + "%");
    };
    let drag = false;
    prog.tabIndex = 0;
    prog.setAttribute("role", "slider");
    prog.setAttribute("aria-label", "播放进度");
    prog.addEventListener("pointerdown", (ev) => {
      drag = true;
      try { prog.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      seekTo(ev.clientX);
      ev.preventDefault();
    });
    prog.addEventListener("pointermove", (ev) => { if (drag) seekTo(ev.clientX); });
    const endDrag = (ev) => {
      if (!drag) return;
      drag = false;
      try { prog.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    };
    prog.addEventListener("pointerup", endDrag);
    prog.addEventListener("pointercancel", endDrag);

    // P4：键盘——键位跟随设置里的播放器快捷键；长按左右键 = 快退 / 倍速快进（松开恢复）
    stage.tabIndex = 0;
    let hold = null;
    const endHold = () => {
      const h = hold;
      hold = null;
      if (!h) return;
      if (h.tick) clearInterval(h.tick);
      if (h.mode === "rate") { try { video.playbackRate = rate; } catch (e) { /* ignore */ } }
      else if (h.wasPlaying) { try { video.play().catch(() => {}); } catch (e) { /* ignore */ } }
    };
    const startHold = (dir) => {
      endHold();
      if (!stage.isConnected) return;
      const factor = playerHoldFactor(this.settings);
      if (dir === "forward" && !video.paused) {
        hold = { dir, mode: "rate", tick: null, wasPlaying: false };
        try { video.playbackRate = holdPlayRate(rate, factor); } catch (e) { /* ignore */ }
        return;
      }
      const wasPlaying = dir === "back" ? !video.paused : false;
      if (dir === "back") { try { video.pause(); } catch (e) { /* ignore */ } }
      const step = holdPlayRate(rate, factor) * (PLAYER_HOLD_TICK_MS / 1000);
      const st = { dir, mode: "scrub", tick: null, wasPlaying };
      st.tick = setInterval(() => {
        if (!stage.isConnected) { endHold(); return; }
        try {
          const d = (video.duration && isFinite(video.duration)) ? video.duration : 1e9;
          video.currentTime = Math.max(0, Math.min(d, (video.currentTime || 0) + (dir === "forward" ? step : -step)));
        } catch (e) { /* ignore */ }
      }, PLAYER_HOLD_TICK_MS);
      hold = st;
    };
    const runShortcut = (action) => {
      if (action === "playPause") { try { if (video.paused) video.play(); else video.pause(); } catch (e) { /* ignore */ } }
      else if (action === "seekBack") { try { video.currentTime = Math.max(0, video.currentTime - 5); } catch (e) { /* ignore */ } }
      else if (action === "seekForward") { try { video.currentTime = Math.min(video.duration || 0, video.currentTime + 5); } catch (e) { /* ignore */ } }
      else if (action === "volumeUp") { try { video.volume = Math.min(1, video.volume + 0.05); vol.value = String(Math.round(video.volume * 100)); } catch (e) { /* ignore */ } }
      else if (action === "volumeDown") { try { video.volume = Math.max(0, video.volume - 0.05); vol.value = String(Math.round(video.volume * 100)); } catch (e) { /* ignore */ } }
      else if (action === "mute") { try { video.muted = !video.muted; } catch (e) { /* ignore */ } }
      else if (action === "fullscreen") { try { fsBtn.onclick({ preventDefault() {} }); } catch (e) { /* ignore */ } }
    };
    const keys = createPlayerKeys({
      actionOf: (code) => playerShortcutAction(code, this.settings),
      onAction: runShortcut,
      onHoldStart: (dir) => startHold(dir),
      onHoldEnd: () => endHold(),
      holdEnabled: () => playerHoldSeekOn(this.settings),
    });
    stage.addEventListener("keydown", (ev) => keys.onKeyDown(ev));
    stage.addEventListener("keyup", (ev) => keys.onKeyUp(ev));
    stage.addEventListener("blur", () => keys.cancel());
    video.addEventListener("loadedmetadata", () => { try { video.playbackRate = rate; } catch (e) { /* ignore */ } });
    const bar = wrap.createDiv({ cls: "vns-note-bar" });
    const hint = bar.createSpan({ cls: "vns-note-hint", text: "" });
    const refresh = bar.createEl("button", { text: "刷新链接" });
    const openBtn = bar.createEl("button", { text: "打开抖音页" });
    if (/douyin\.com|iesdouyin\.com/.test(src)) {
      openBtn.onclick = () => this.playVideoUrl(src);
    } else {
      openBtn.remove();
    }

    // 命中直链缓存：立刻出画面（封面 + 直链），解析放到空闲时再说
    const idm = (/douyin\.com|iesdouyin\.com/.test(src)
      ? ((src.match(/(?:video|note)\/(\d{6,})/) || src.match(/(\d{6,})/) || [])[1] || "")
      : "");
    let hot;
    try { hot = idm ? this.playCached(idm) : null; } catch (e) { hot = null; }
    if (hot) {
      if (hot.cover) video.setAttribute("poster", hot.cover);
      video.src = hot.urls[0];
      hint.setText("已载入（缓存直链，秒开）");
    }

    let lastUrls = [];
    let tried = 0;
    const load = async (silent) => {
      hint.setText(silent ? "正在刷新播放地址…" : "正在获取播放地址…");
      let r;
      if (/douyin\.com|iesdouyin\.com/.test(src)) {
        const m = src.match(/(?:video|note)\/(\d{6,})/);
        const id = m ? m[1] : (src.match(/(\d{6,})/) || [])[1];
        if (!id) { hint.setText("链接里没有作品 id"); return; }
        r = await this.resolveDouyinPlay(id);
        if (r && r.cover) video.setAttribute("poster", r.cover);
      } else {
        r = { urls: [src] };
      }
      if (!r || r.err || !(r.urls || []).length) {
        hint.setText(`取不到播放地址${r && r.err ? `：${r.err}` : ""}（点「刷新链接」重试）`);
        return;
      }
      lastUrls = r.urls || [];
      video.src = lastUrls[0];
      tried = 0;
      hint.setText("已载入，可播放/暂停/拖动；链接失效时点「刷新链接」");
      try { await video.play().catch(() => {}); } catch (e) { /* ignore */ }
    };

    video.addEventListener("error", () => {
      if (tried < 2 && lastUrls.length > tried + 1) {
        tried += 1;
        video.src = lastUrls[tried];
        return;
      }
      if (tried < 2) { tried += 1; load(true); return; }
      hint.setText("播放失败：直链可能已过期，点「刷新链接」重新取");
    });
    refresh.onclick = () => { tried = 0; load(true); };

    // ---- 自绘控制条：播放/暂停、进度、时间、音量、全屏 ----
    const paint = () => {
      const dur = isFinite(video.duration) ? video.duration : 0;
      const cur = video.currentTime || 0;
      setElStyle(progFill, "width", dur ? `${Math.min(100, (cur / dur) * 100)}%` : "0%");
      timeEl.setText(`${fmtTime(cur)} / ${dur ? fmtTime(dur) : "0:00"}`);
    };
    const togglePlay = () => {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    };
    playBtn.onclick = (ev) => { ev.preventDefault(); togglePlay(); };
    muteBtn.onclick = (ev) => {
      ev.preventDefault();
      video.muted = !video.muted;
      setCtlIcon(muteBtn, video.muted ? "volume-x" : "volume-2");
    };
    vol.oninput = () => {
      const v = Number(vol.value) / 100;
      video.volume = v;
      video.muted = v === 0;
      setCtlIcon(muteBtn, video.muted ? "volume-x" : "volume-2");
    };
    fsBtn.onclick = (ev) => {
      ev.preventDefault();
      try {
        if (document.fullscreenElement) document.exitFullscreen();
        else stage.requestFullscreen();
      } catch (e) { /* ignore */ }
    };
    // 鼠标单击 / 双击快捷键（默认：单击 播放/暂停、双击 全屏；可在设置里改/清除）
    const mouseCtl = createMouseClickRecognizer({
      onGesture: (gesture) => {
        if (!stage.isConnected) return;
        const action = playerMouseAction(gesture, this.settings);
        if (action) runShortcut(action);
      },
    });
    video.addEventListener("click", (ev) => { mouseCtl.onClick(ev); });
    video.addEventListener("play", () => setCtlIcon(playBtn, "pause"));
    video.addEventListener("pause", () => setCtlIcon(playBtn, "play"));
    video.addEventListener("timeupdate", paint);
    video.addEventListener("durationchange", paint);
    video.addEventListener("progress", paint);
    video.addEventListener("loadedmetadata", paint);
    let dragging = false;
    const seekAt = (ev) => {
      const r = prog.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      if (isFinite(video.duration)) video.currentTime = ratio * video.duration;
      paint();
    };
    prog.addEventListener("mousedown", (ev) => { dragging = true; seekAt(ev); ev.preventDefault(); });
    window.addEventListener("mousemove", (ev) => { if (dragging) seekAt(ev); });
    window.addEventListener("mouseup", () => { dragging = false; });

    // ---- 自动隐藏：光标静止 1.5s 或移出播放区就收起；停在控制条上不收 ----
    let idleTimer = null;
    let overCtl = false;
    const hideCtl = () => { clearTimeout(idleTimer); stage.addClass("is-ctl-idle"); };
    const wakeCtl = () => {
      stage.removeClass("is-ctl-idle");
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (!overCtl && !dragging) hideCtl(); }, 1500);
    };
    // 用文档级 mousemove + 命中测试唤醒：视频被点后会拿焦点、DOM 里还可能有遮盖层，
    // 只绑在 stage 上容易收不到事件（1.1.31 就出现过「永远不显示」）。
    const doc = stage.ownerDocument || document;
    const inStage = (ev) => {
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return true;
      return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    };
    const onDocMove = (ev) => {
      if (!stage.isConnected) { doc.removeEventListener("mousemove", onDocMove, true); return; }
      if (!inStage(ev)) {
        if (!stage.classList.contains("is-ctl-idle")) hideCtl();
        return;
      }
      if (ctl.contains(ev.target)) return; // 在控制条上不动它，交给 overCtl
      wakeCtl();
    };
    doc.addEventListener("mousemove", onDocMove, true);
    stage.addEventListener("mousedown", wakeCtl);
    ctl.addEventListener("mouseenter", () => { overCtl = true; stage.removeClass("is-ctl-idle"); clearTimeout(idleTimer); });
    ctl.addEventListener("mouseleave", () => { overCtl = false; wakeCtl(); });
    video.addEventListener("play", wakeCtl);
    video.addEventListener("pause", wakeCtl);
    wakeCtl(); // 打开笔记时先显示，静止 1.5s 后自己收
    paint();

    if (hot) {
      // 已经有画面：缓存超过软期限时后台刷新，用户无感
      if (Date.now() - Number(hot.at || 0) > PLAY_CACHE_SOFT) setTimeout(() => { load(true).catch(() => {}); }, 1200);
    } else {
      setTimeout(() => { load(false).catch(() => {}); }, 30);
    }
  },

  async runCtlWatch(op, target) {
    const out = { op, codeVersion: "ctlwatch-r1", at: Date.now() };
    try {
      if (op === "stop") {
        if (this._ctlWatch) { this._ctlWatch.off(); this._ctlWatch = null; }
        out.stopped = true;
      } else if (op === "start") {
        const usePlayer = target === "player";
        const st = usePlayer ? document.querySelector(".vns-player") : this.findNoteStage();
        if (!st) {
          out.error = "no-stage";
        } else {
          if (this._ctlWatch) this._ctlWatch.off();
          const t0 = Date.now();
          const log = [];
          const rec = (ev) => log.push({
            t: Date.now() - t0, type: ev.type, trust: ev.isTrusted,
            cx: ev.clientX, cy: ev.clientY, sx: ev.screenX, sy: ev.screenY,
            idle: st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle"),
          });
          const types = ["mousemove", "mouseenter", "mouseleave", "mouseover", "mouseout"];
          for (const t of types) st.addEventListener(t, rec, true);
          const mo = new MutationObserver(() => {
            const ctlEl = usePlayer ? st.querySelector(".vns-ctl") : st.querySelector(".vns-note-ctl");
            const cst = ctlEl ? getComputedStyle(ctlEl) : null;
            log.push({
              t: Date.now() - t0, type: "class",
              idle: st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle"),
              opacity: cst ? cst.opacity : null,
              pe: cst ? cst.pointerEvents : null,
              cls: String(st.className || "").replace(/\s+/g, " ").trim().slice(0, 120),
            });
          });
          mo.observe(st, { attributes: true, attributeFilter: ["class"] });
          const rect = st.getBoundingClientRect();
          let lastOp = null;
          const iv = setInterval(() => {
            const ctlEl = usePlayer ? st.querySelector(".vns-ctl") : st.querySelector(".vns-note-ctl");
            if (!ctlEl) return;
            const cs2 = getComputedStyle(ctlEl);
            const sig = cs2.opacity + "|" + cs2.pointerEvents + "|" + (st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle") ? "idle" : "shown");
            if (sig === lastOp) return;
            lastOp = sig;
            log.push({ t: Date.now() - t0, type: "css", opacity: cs2.opacity, pe: cs2.pointerEvents, idle: st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle") });
          }, 120);
          this._ctlWatch = {
            stage: st, log, t0, mo,
            rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
            off: () => {
              for (const t of types) st.removeEventListener(t, rec, true);
              try { clearInterval(iv); } catch (e) {}
              try { mo.disconnect(); } catch (e) {}
            },
          };
          out.started = true;
          out.rect = this._ctlWatch.rect;
          out.metrics = {
            screenX: window.screenX, screenY: window.screenY,
            innerW: window.innerWidth, innerH: window.innerHeight,
            outerW: window.outerWidth, outerH: window.outerHeight,
            screenW: window.screen.width, screenH: window.screen.height,
            dpr: window.devicePixelRatio,
          };
          out.idle = st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle");
        }
      } else {
        const w = this._ctlWatch;
        if (!w) out.error = "not-started";
        else {
          out.rect = w.rect;
          out.log = w.log.slice(-260);
          out.count = w.log.length;
          out.idleNow = w.stage.classList.contains("is-ctl-idle");
          const ctl = w.stage.querySelector(".vns-note-ctl");
          const cs = ctl ? getComputedStyle(ctl) : null;
          const vid = w.stage.querySelector("video");
          out.render = {
            ctlOpacity: cs ? cs.opacity : null,
            ctlTransform: cs ? cs.transform : null,
            ctlPointerEvents: cs ? cs.pointerEvents : null,
            ctlRect: ctl ? (() => { const r = ctl.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
            videoPaused: vid ? vid.paused : null,
            videoTime: vid ? Math.round(vid.currentTime * 10) / 10 : null,
          };
          out.trustedEvents = w.log.filter((e) => e.type !== "class" && e.trust === true).length;
          out.syntheticEvents = w.log.filter((e) => e.type !== "class" && e.trust === false).length;
          out.idleTimeline = w.log.map((e) => (e.type === "class" ? (e.idle ? "1" : "0") : ".")).join("").slice(-140);
        }
      }
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
    if (typeof writeTmpJson === "function") writeTmpJson("vns-ctlwatch.json", out);
    return out;
  },

  /** 收藏夹内分页取列表：页面自己会调 /aweme/v1/web/collects/video/list/，复用它的参数 + 出签后翻页 */
  /**
   * 在抖音页面里装一个网络探针：包一层 fetch / XMLHttpRequest，
   * 把页面自己发出的 aweme 列表响应（收藏夹视频、收藏视频…）记到 window.__vnsTap。
   * 这样就不用猜接口地址了——页面怎么拉，我们就怎么拿。
   */
  async installDouyinTap(wv) {
    const js = `(() => {
      if (window.__vnsTap && window.__vnsTap.v === 4) return 'already';
      window.__vnsTap = { v: 4, fid: '', pin: '', urls: [], recs: [], items: [], hasMore: true, at: 0 };
      const absorb = (u, text) => {
        // 每次读 window.__vnsTap：旧包装器(闭包)也能把数据写进新版本的对象里
        const T = window.__vnsTap;
        if (!T || T.v !== 4 || !text || text.indexOf('aweme_list') < 0) return;
        const us = String(u);
        try { T.urls.push(us.slice(0, 1200)); if (T.urls.length > 40) T.urls.shift(); } catch (e) {}
        try {
          const j = JSON.parse(text);
          const list = j.aweme_list || [];
          try {
            const rec = { u: us.slice(0, 1200), list: list, hasMore: j.has_more, at: Date.now(), fid: '', cur: 0 };
            const mf = us.match(/[?&]collects_id=([^&]+)/);
            if (mf) { try { rec.fid = decodeURIComponent(mf[1]); } catch (e) { rec.fid = mf[1]; } }
            const mc = us.match(/[?&]cursor=(\\d+)/);
            if (mc) rec.cur = Number(mc[1]) || 0;
            T.recs.push(rec);
            // 上限 60 条；满了先扔「别的夹」的，别把当前正看的夹第 1 页挤掉
            while (T.recs.length > 60) {
              let ix = -1;
              for (let i = 0; i < T.recs.length; i += 1) {
                const r0 = T.recs[i];
                if (!r0 || String(r0.fid || '') !== String(T.pin || '')) { ix = i; break; }
              }
              if (ix < 0) ix = 0;
              T.recs.splice(ix, 1);
            }
          } catch (e) {}
          const seen = {};
          for (const x of T.items) { if (x && x.aweme_id) seen[String(x.aweme_id)] = 1; }
          for (const raw of list) {
            const it = raw && raw.aweme_info ? raw.aweme_info : raw;
            const id = String((it && it.aweme_id) || '');
            if (!id || seen[id]) continue;
            seen[id] = 1;
            T.items.push(it);
          }
          if (typeof j.has_more !== 'undefined') T.hasMore = !!j.has_more;
          T.at = Date.now();
        } catch (e) {}
      };
      try {
        const of = window.fetch;
        if (typeof of === 'function' && (!of.__vnsTap || of.__vnsTap < 4)) {
          const nf = function () {
            const p = of.apply(this, arguments);
            try {
              const a0 = arguments[0];
              const u = String((a0 && (a0.url || a0)) || '');
              if (u.indexOf('/aweme/v1/web/') >= 0 && p && p.then) {
                p.then((r) => { try { r.clone().text().then((t) => absorb(u, t)).catch(() => {}); } catch (e) {} }).catch(() => {});
              }
            } catch (e) {}
            return p;
          };
          nf.__vnsTap = 4;
          window.fetch = nf;
        }
      } catch (e) {}
      try {
        const P = XMLHttpRequest.prototype;
        if (!P.__vnsTapOpen || P.__vnsTapOpen < 4) {
          const XO = P.open;
          P.open = function (m, u) { try { this.__vnsUrl = u; } catch (e) {} return XO.apply(this, arguments); };
          P.__vnsTapOpen = 4;
        }
        if (!P.__vnsTapSend || P.__vnsTapSend < 4) {
          const XS = P.send;
          P.send = function () {
            try {
              this.addEventListener('load', () => {
                try {
                  const u = String(this.__vnsUrl || this.responseURL || '');
                  if (u.indexOf('/aweme/v1/web/') >= 0) absorb(u, this.responseText);
                } catch (e) {}
              });
            } catch (e) {}
            return XS.apply(this, arguments);
          };
          P.__vnsTapSend = 4;
        }
      } catch (e) {}
      return 'installed';
    })()`;
    try { return await wv.executeJavaScript(js, true); } catch (e) { return "err:" + String((e && e.message) || e); }
  },

  /** 在抖音页面里装一个通用签名请求器（window.__vnsApi），收藏夹相关接口都走它 */
  async installDouyinApi(wv) {
    const js = `(async () => {
  const out = { ok: false };
  try {
    if (window.__vnsApi && window.__vnsApi.v === 5) { out.ok = true; out.installed = 'already'; out.sign = !!window.__vnsSignReady; return JSON.stringify(out); }
    // 签名器（webSignUrl）在页面刚打开时常常还没就绪：只在后台轮询，安装本身不再等它。
    // 精简参数模式（plain）压根不需要签名器，可以立刻发请求。
    if (!window.__vnsSignPoll) {
      window.__vnsSignPoll = (async function () {
        for (let i = 0; i < 120; i += 1) {
          if (typeof (window.use && window.use('webSignUrl')) === 'function') { window.__vnsSignReady = true; return; }
          await new Promise(function (r) { setTimeout(r, 500); });
        }
      })();
    }
    const plainBase = {
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      cookie_enabled: 'true', browser_language: navigator.language || 'zh-CN',
      browser_platform: 'Win32', browser_name: 'Chrome'
    };
    const base = {
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      publish_video_strategy_type: '2', pc_client_type: '1', pc_libra_divert: 'Windows',
      update_version_code: '170400', support_h265: '1', support_dash: '1',
      version_code: '170400', version_name: '17.4.0', cookie_enabled: 'true',
      screen_width: String((window.screen && window.screen.width) || 1920),
      screen_height: String((window.screen && window.screen.height) || 1080),
      browser_language: navigator.language || 'zh-CN', browser_platform: 'Win32',
      browser_name: 'Edge', browser_version: ((navigator.userAgent || '').match(/Edg\\/([\\d.]+)/) || [])[1] || '131.0.0.0',
      browser_online: 'true', engine_name: 'Blink', engine_version: '131.0.0.0',
      os_name: 'Windows', os_version: '10',
      cpu_core_num: String(navigator.hardwareConcurrency || 8),
      device_memory: String(navigator.deviceMemory || 8),
      platform: 'PC', downlink: '10', effective_type: '4g', round_trip_time: '50'
    };
    // 页面自己请求时带 msToken 等一串参数；我们照抄最近一次同路径真实请求的参数，只替换分页/夹 id，
    // 再重新签名——比手写 base 参数更接近真实请求（手写那套会被当异常流量回 HTML 壳）。
    const tplOf = function (pth) {
      const recs = (window.__vnsTap && window.__vnsTap.recs) || [];
      for (let i = recs.length - 1; i >= 0; i -= 1) {
        const u = String((recs[i] && recs[i].u) || '');
        if (!u || u.indexOf(pth) < 0) continue;
        const qi = u.indexOf('?');
        if (qi < 0) continue;
        const o = {};
        for (const kv of u.slice(qi + 1).split('&')) {
          const k = kv.split('=')[0];
          if (!k || k === 'a_bogus' || k === 'X-Bogus' || k === '_signature') continue;
          o[k] = kv.slice(k.length + 1);
        }
        if (o.msToken || o.collects_id || o.device_platform) return o;
      }
      return null;
    };
    window.__vnsApi = async function (path, extra) {
      const o = { ok: false };
      try {
        const pick = (extra && extra.__pick) || '';
        const plain = !!(extra && extra.__plain);
        o.plain = plain ? 1 : 0;
        let tpl = null;
        if (!plain) { try { tpl = tplOf(path); } catch (e) {} }
        const p = plain ? Object.assign({}, plainBase, extra || {}) : Object.assign({}, base, tpl || {}, extra || {});
        o.tpl = tpl ? 1 : 0;
        delete p.__pick;
        delete p.__plain;
        o.pcount = Object.keys(p).length;
        let webid = '';
        try { const s = JSON.parse(localStorage.getItem('SysInfo') || '{}'); if (s && s.webid) webid = String(s.webid); } catch (e) {}
        if (!webid) {
          try {
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (!k || k.indexOf('__tea_cache_tokens_') !== 0) continue;
              const v = JSON.parse(localStorage.getItem(k) || '{}');
              if (v && v.user_unique_id) { webid = String(v.user_unique_id); break; }
            }
          } catch (e) {}
        }
        if (!plain && webid) p.webid = webid;
        const ck = (document.cookie || '').split('; ');
        const uifid = ((ck.filter(function (x) { return x.indexOf('UIFID=') === 0; })[0] || '').slice(6));
        if (!plain && uifid) p.uifid = uifid;
        const qs = Object.keys(p).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&');
        let url = 'https://www.douyin.com' + path + '?' + qs;
        if (plain) o.diag = 'plain';
        const fn = plain ? null : (window.use && window.use('webSignUrl'));
        if (!plain && typeof fn !== 'function') { o.err = 'webSignUrl 不可用（签名器还没就绪）'; return o; }
        if (typeof fn === 'function') {
          try {
            const sg = await fn(url);
            if (typeof sg === 'string' && sg) url = sg;
            else if (sg && typeof sg.url === 'string' && sg.url) url = sg.url;
            else o.signErr = 'sign-shape:' + JSON.stringify(sg && Object.keys(sg).slice(0, 5));
          } catch (e) { o.signErr = String((e && e.message) || e); }
        }
        const r = await fetch(url, plain ? { credentials: 'include' } : { credentials: 'include', headers: { 'x-secsdk-csrf-token': 'DOWNGRADE' } });
        const t = await r.text();
        o.status = r.status;
        o.hasMs = /[?&]msToken=/.test(url) ? 1 : 0;
        o.plen = url.length;
        if (!t) { o.err = 'empty-body' + (plain ? ',plain' : ''); return o; }
        let j = null;
        try { j = JSON.parse(t); } catch (e) { o.err = 'body(' + r.status + ',plain=' + (plain ? 1 : 0) + ',tpl=' + (o.tpl ? 1 : 0) + ',ms=' + (o.hasMs ? 1 : 0) + '):' + String(t).slice(0, 160); return o; }
        if (j && j.status_code && j.status_code !== 0) { o.err = 'code:' + j.status_code + ' ' + String(j.status_msg || '') + (plain ? ' [plain]' : ''); return o; }
        if (pick === 'folders') {
          o.folders = (j.collects_list || []).map(function (x) {
            return {
              id: String(x.collects_id_str || x.collects_id || ''),
              name: String(x.collects_name || ''),
              total: Number(x.total_number || x.aweme_count || 0) || 0
            };
          }).filter(function (x) { return x.id; });
        } else if (pick === 'ids') {
          o.ids = (j.aweme_list || []).map(function (x) { return String(x.aweme_id_str || x.aweme_id || ''); }).filter(Boolean);
        } else if (pick === 'items') {
          o.items = (j.aweme_list || []).map(function (it) {
            try {
              const v = it.video || {};
              const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.origin_cover || {}).url_list) || [])[0]) || '';
              const playHi = (${PICK_PLAY_SRC})(v);
        const play = playHi;
              const imgs = (it.images || []).map(function (im) { return ((im.url_list) || [])[0] || ''; }).filter(function (x) { return !!x; });
              const dur = Number(v.duration || 0);
              const stat = it.statistics || {};
              return {
                id: String(it.aweme_id_str || it.aweme_id || ''),
                desc: String(it.desc || ''),
                author: String(((it.author || {}).nickname) || ''),
                time: Number(it.create_time || 0),
                dur: Math.round(dur > 1000 ? dur / 1000 : dur),
                cover: cover,
                play: playHi,
                imgs: imgs,
                type: imgs.length ? 'image' : 'video',
                digg: Number(stat.digg_count || 0),
                comment: Number(stat.comment_count || 0),
                collect: Number(stat.collect_count || 0)
              };
            } catch (e) { return null; }
          }).filter(Boolean);
        } else {
          o.json = j;
        }
        o.hasMore = !!(j.has_more || j.hasMore);
        o.cursor = Number(j.max_cursor || j.cursor || 0) || 0;
        o.total = Number(j.total || j.total_number || 0) || 0;
        o.ok = true;
      } catch (e) { o.err = String((e && e.message) || e); }
      return o;
    };
    window.__vnsApi.v = 5;
    out.ok = true;
    out.installed = 'installed';
    out.sign = !!window.__vnsSignReady;
  } catch (e) { out.err = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`;
    let raw;
    try { raw = await wv.executeJavaScript(js, true); } catch (e) { return { ok: false, err: String((e && e.message) || e) }; }
    try { return JSON.parse(raw); } catch (e) { return { ok: false, err: String(raw).slice(0, 120) }; }
  },

  async ensureMediaProxy() {
    if (this._mediaProxy) {
      if (this._mediaProxyReady) await this._mediaProxyReady.catch(() => {});
      return this._mediaProxyPort;
    }
    const httpMod = require("http");
    const httpsMod = require("https");
    const fsMod = nodeFs;
    const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
    const allowed = /(^|\.)(bilivideo\.(com|cn)|akamaized\.net|szbdyd\.com|hdslb\.com|biliapi\.net|douyinvod\.com|bytecdn\.cn|byteimg\.com|douyinpic\.com|ibytedtos\.com|amemv\.com|snssdk\.com|douyin\.com|pcs\.baidu\.com|baidupcs\.com|pan\.baidu\.com)$/i;
    const biliEdge = /^(?:[\w-]+\.edge\.mountaintoys\.cn|txl\d+\.nexitech\.cn)$/i;
    const refererFor = (host) => (biliEdge.test(host) || /bilibili|bilivideo|hdslb|akamaized|szbdyd/i.test(host) ? "https://www.bilibili.com"
      : /baidu/i.test(host) ? "https://pan.baidu.com"
      : "https://www.douyin.com");
    this._localAllowed = this._localAllowed || new Set();
    // 会话级随机令牌：别的网页即使扫到端口，没有令牌也读不到内容
    if (!this._proxyToken) this._proxyToken = require("crypto").randomBytes(24).toString("hex");
    const TOKEN = this._proxyToken;
    // 只挡住「网页」来源：远程 http(s) 页面不能读；app:// / capacitor:// / 本地回环放行
    const originBlocked = (req) => {
      const o = req.headers.origin;
      if (!o) return false; // <video> 等 no-cors 请求不带 Origin
      if (!/^https?:/i.test(o)) return false;
      return !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o);
    };
    // 跨源读取：pdf.js 用 fetch/XHR 取 /local 上的 PDF，没有 ACAO 会被浏览器拦成 "Failed to fetch"。
    // 服务本身只监听 127.0.0.1 且每个地址都带会话令牌，所以这里给 * 是安全的。
    const corsFor = (req) => ({
      "Access-Control-Allow-Origin": String(req.headers.origin || "*"),
      Vary: "Origin",
    });
    const deny = (res, code, why) => {
      try { res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }); res.end(why); } catch (e) { /* ignore */ }
    };
    const upstream = (target, range, cookie) => new Promise((resolve, reject) => {
      const t = new URL(target);
      const mod = t.protocol === "http:" ? httpMod : httpsMod;
      const ref = refererFor(t.hostname);
      const headers = { "User-Agent": UA, Referer: ref + "/", Origin: ref, Accept: "*/*" };
      if (range) headers.Range = range;
      // 网盘（d.pcs / api/streaming）认登录态：cookie 从 persist:vns-web 分区现取
      if (cookie) { headers.Cookie = cookie; headers["User-Agent"] = /pcs\.baidu\.com/i.test(t.hostname) ? "pan.baidu.com" : UA; }
      const upReq = mod.request({
        protocol: t.protocol, hostname: t.hostname, port: t.port || undefined,
        path: t.pathname + t.search, method: "GET", headers,
      }, (upRes) => resolve(upRes));
      upReq.on("error", reject);
      upReq.setTimeout(30000, () => upReq.destroy(new Error("upstream timeout")));
      upReq.end();
    });
    const cdnTarget = (raw, base) => {
      try {
        const url = new URL(raw, base);
        if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null;
        return allowed.test(url.hostname) || biliEdge.test(url.hostname) ? url : null;
      } catch (e) { return null; }
    };
    const requestMedia = (t, range, ref, signal) => new Promise((resolve, reject) => {
      const mod = t.protocol === "http:" ? httpMod : httpsMod;
      const headers = { "User-Agent": UA, Referer: ref + "/", Origin: ref, Accept: "*/*" };
      if (range) headers.Range = range;
      const upReq = mod.request({
        protocol: t.protocol, hostname: t.hostname, port: t.port || undefined,
        path: t.pathname + t.search, method: "GET", headers, signal,
      }, (upRes) => resolve(upRes));
      upReq.on("error", reject);
      upReq.setTimeout(30000, () => upReq.destroy(new Error("upstream timeout")));
      upReq.end();
    });
    const followMedia = async (target, range, signal) => {
      const ref = refererFor(target.hostname);
      for (let hops = 0; hops <= 4; hops += 1) {
        const response = await requestMedia(target, range, ref, signal);
        if (![301, 302, 303, 307, 308].includes(response.statusCode)) return response;
        const next = response.headers.location && cdnTarget(response.headers.location, target);
        response.destroy();
        if (!next || (target.protocol === "https:" && next.protocol !== "https:")) break;
        target = next;
      }
      return null;
    };
    const preferredMedia = new Map();
    const server = httpMod.createServer(async (req, res) => {
      try {
        // 1) 只收 GET/HEAD
        if (req.method !== "GET" && req.method !== "HEAD" && !(req.method === "POST" && String(req.url || "").indexOf("/hls/put") === 0)) { deny(res, 405, "method not allowed"); return; }
        // 2) Host 必须是本机回环，挡 DNS rebinding
        const hostHdr = String(req.headers.host || "");
        const portNow = this._mediaProxyPort;
        if (hostHdr !== "127.0.0.1:" + portNow && hostHdr !== "localhost:" + portNow) { deny(res, 403, "bad host"); return; }
        // 3) Origin 只放行非网页来源
        if (originBlocked(req)) { deny(res, 403, "bad origin"); return; }
        const cors = corsFor(req);
        const u = new URL(req.url || "/", "http://127.0.0.1");

        // ---- 内嵌 PDF 阅读器静态资源：/pdfjs/<token>/<rel> ----
        const pdfRel = /^\/pdfjs\/([0-9a-f]{48})\/(.+)$/.exec(u.pathname || "");
        if (pdfRel) {
          if (pdfRel[1] !== TOKEN) { deny(res, 403, "bad token"); return; }
          const base = this._pdfjsDir || "";
          const rel = decodeURIComponent(pdfRel[2]);
          const file = base ? nodePath.join(base, rel) : "";
          const relCheck = base ? nodePath.relative(base, file) : "";
          if (!base || !file || !relCheck || relCheck.indexOf("..") === 0 || nodePath.isAbsolute(relCheck)) { deny(res, 404, "not found"); return; }
          let st = null;
          try { st = fsMod.statSync(file); } catch (e) { deny(res, 404, "not found"); return; }
          if (!st.isFile()) { deny(res, 404, "not found"); return; }
          const mime = /.html$/i.test(rel) ? "text/html; charset=utf-8"
            : /\.(mjs|js)$/i.test(rel) ? "text/javascript; charset=utf-8"
            : /\.css$/i.test(rel) ? "text/css; charset=utf-8"
            : /\.json$/i.test(rel) ? "application/json; charset=utf-8"
            : /\.svg$/i.test(rel) ? "image/svg+xml"
            : /\.wasm$/i.test(rel) ? "application/wasm"
            : /\.pfb$/i.test(rel) ? "font/otf"
            : "application/octet-stream";
          res.writeHead(200, { "Content-Type": mime, "Content-Length": String(st.size), "Cache-Control": "no-store", ...cors });
          if (req.method === "HEAD") { res.end(); return; }
          fsMod.createReadStream(file).pipe(res);
          return;
        }

        // ---- 以下两类都要求查询参数 t= 令牌 ----
        if (u.searchParams.get("t") !== TOKEN) { deny(res, 403, "bad token"); return; }

        // ---- 网盘 HLS：/hls/put 存一份页面里取到的播放列表；/hls?k= 再吐出来 ----
        // 播放列表的签名绑页面会话，服务端拿它不是 403 就是 errno -6；
        // 但页面里 fetch 一次是好的，所以让页面取文本、这里只做改写与分片代理（分片不需要 Cookie）。
        if (req.method === "POST" && u.pathname === "/hls/put") {
          if (u.searchParams.get("t") !== TOKEN) { deny(res, 403, "bad token"); return; }
          const chunks = [];
          let got = 0;
          for await (const c of req) {
            got += c.length;
            if (got > 1024 * 1024) { deny(res, 413, "playlist too large"); return; }
            chunks.push(c);
          }
          let payload = null;
          try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (e) { payload = null; }
          if (!payload || typeof payload.text !== "string" || payload.text.indexOf("#EXTM3U") !== 0) { deny(res, 400, "bad playlist"); return; }
          const key = require("crypto").randomBytes(9).toString("hex");
          this._hlsStore = this._hlsStore || new Map();
          while (this._hlsStore.size >= 24) { this._hlsStore.delete(this._hlsStore.keys().next().value); }
          this._hlsStore.set(key, { base: String(payload.base || ""), text: payload.text });
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors });
          res.end(JSON.stringify({ key }));
          return;
        }
        const hlsKey = u.searchParams.get("k");
        if (hlsKey) {
          if (u.searchParams.get("t") !== TOKEN) { deny(res, 403, "bad token"); return; }
          const rec = this._hlsStore && this._hlsStore.get(hlsKey);
          if (!rec) { deny(res, 404, "playlist gone"); return; }
          const text = rewriteHlsPlaylist(rec.text, rec.base, (x) => `/hls?t=${TOKEN}&u=${encodeURIComponent(x)}`);
          res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8", "Cache-Control": "no-store", ...cors });
          res.end(req.method === "HEAD" ? undefined : text);
          return;
        }

        // ---- 网盘 HLS：/hls?u=<m3u8 或分片地址> ----
        // 百度给的播放地址是 m3u8（分片在 baidupcs CDN 上，签名自带有效期），
        // 浏览器直连会被 CORS 挡、也带不了 Cookie，所以统一从这里代取；
        // 播放列表里的每个地址改写成再走一次本服务，hls.js 就只需连本机。
        const hlsTarget = u.pathname === "/hls" ? u.searchParams.get("u") : "";
        if (hlsTarget) {
          let th = null;
          try { th = new URL(hlsTarget); } catch (e) { deny(res, 400, "bad u"); return; }
          if (!allowed.test(th.hostname)) { deny(res, 403, "host not allowed"); return; }
          const cookie = /baidu/i.test(th.hostname) ? await this.baiduCookieHeader() : "";
          const upRes = await upstream(hlsTarget, req.headers.range, cookie);
          const out = { "Cache-Control": "no-store", ...cors };
          // 只读第一块判断是不是播放列表，剩下的直接流式转发：分片可能有几十 MB，整段缓冲太吃内存
          const it = upRes[Symbol.asyncIterator]();
          const first = await it.next();
          const head = first.done ? Buffer.alloc(0) : Buffer.from(first.value);
          if (head.slice(0, 7).toString("utf8") === "#EXTM3U") {
            const parts = [head];
            let got = head.length;
            while (true) {
              const n = await it.next();
              if (n.done) break;
              const c = Buffer.from(n.value);
              got += c.length;
              if (got > 1024 * 1024) {
                try { await it.return(); } catch (e) { /* ignore */ }
                try { upRes.destroy(); } catch (e) { /* ignore */ }
                deny(res, 502, "playlist too large");
                return;
              }
              parts.push(c);
            }
            const text = rewriteHlsPlaylist(Buffer.concat(parts).toString("utf8"), hlsTarget, (u) => `/hls?t=${TOKEN}&u=${encodeURIComponent(u)}`);
            res.writeHead(200, { ...out, "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8" });
            res.end(req.method === "HEAD" ? undefined : text);
            return;
          }
          if (upRes.statusCode >= 400) {
            try { await it.return(); } catch (e) { /* ignore */ }
            deny(res, upRes.statusCode, head.toString("utf8").slice(0, 200) || "upstream error");
            return;
          }
          if (upRes.headers["content-range"]) out["Content-Range"] = upRes.headers["content-range"];
          const hdr = {
            ...out,
            "Content-Type": upRes.headers["content-type"] || "application/octet-stream",
            "Accept-Ranges": "bytes",
          };
          if (upRes.headers["content-length"]) hdr["Content-Length"] = upRes.headers["content-length"];
          res.writeHead(upRes.statusCode || 200, hdr);
          if (req.method === "HEAD") {
            try { await it.return(); } catch (e) { /* ignore */ }
            res.end();
            return;
          }
          res.on("close", () => { try { upRes.destroy(); } catch (e) { /* ignore */ } });
          const waitDrain = () => new Promise((r) => {
            const done = () => { res.removeListener("drain", done); res.removeListener("close", done); res.removeListener("error", done); r(); };
            res.once("drain", done); res.once("close", done); res.once("error", done);
          });
          try {
            if (head.length && !res.write(head)) await waitDrain();
            while (!res.destroyed && !res.writableEnded) {
              const n = await it.next();
              if (n.done) break;
              if (!res.write(Buffer.from(n.value))) await waitDrain();
            }
            if (!res.writableEnded) res.end();
          } catch (e) {
            try { res.destroy(); } catch (e2) { /* ignore */ }
            try { await it.return(); } catch (e3) { /* ignore */ }
            try { upRes.destroy(); } catch (e4) { /* ignore */ }
          }
          return;
        }

        // ---- 本地文件 ----
        const localPath = u.searchParams.get("p");
        if (localPath) {
          const key = String(localPath).toLowerCase();
          if (!this._localAllowed.has(key)) { deny(res, 403, "path not opened"); return; }
          let st = null;
          try { st = fsMod.statSync(localPath); } catch (e) { deny(res, 404, "not found"); return; }
          if (!st.isFile()) { deny(res, 400, "not a file"); return; }
          const total = st.size;
          let start = 0;
          let end = total - 1;
          let status = 200;
          const range = req.headers.range;
          if (range) {
            const m = /bytes=(\d*)-(\d*)/.exec(range);
            if (m) {
              if (m[1]) start = Number(m[1]);
              if (m[2]) end = Math.min(Number(m[2]), total - 1);
              if (!m[1] && m[2]) { start = Math.max(0, total - Number(m[2])); end = total - 1; }
              if (start > end) { res.writeHead(416, { "Content-Range": "bytes */" + total }); res.end(); return; }
              status = 206;
            }
          }
          const headers = {
            "Content-Type": mimeForPath(localPath),
            ...cors,
            "Accept-Ranges": "bytes",
            "Content-Length": String(end - start + 1),
            "Cache-Control": "no-store",
          };
          if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${total}`;
          res.writeHead(status, headers);
          if (req.method === "HEAD") { res.end(); return; }
          const rs = fsMod.createReadStream(localPath, { start, end });
          rs.on("error", () => { try { res.destroy(); } catch (e) { /* ignore */ } });
          res.on("close", () => { try { rs.destroy(); } catch (e) { /* ignore */ } });
          rs.pipe(res);
          return;
        }

        // ---- 远端 CDN ----
        const candidates = [...new Set(u.searchParams.getAll("u").slice(0, 6))]
          .map((url) => cdnTarget(url)).filter(Boolean);
        if (!u.searchParams.get("u")) { deny(res, 400, "missing u"); return; }
        if (!candidates.length) { deny(res, 403, "host not allowed"); return; }
        const preferred = preferredMedia.get(u.search);
        const preferredIndex = candidates.findIndex((url) => url.href === preferred);
        if (preferredIndex > 0) candidates.unshift(...candidates.splice(preferredIndex, 1));
        const active = new AbortController();
        res.once("close", () => active.abort());
        let up = null;
        let invalidRange = "";
        for (const target of candidates) {
          try {
            const response = await followMedia(target, req.headers.range, active.signal);
            if (!response) continue;
            const type = String(response.headers["content-type"] || "");
            if ([200, 206].includes(response.statusCode) && !/^(?:text\/|application\/(?:json|xml|problem\+json))/i.test(type)) {
              up = response;
              preferredMedia.set(u.search, target.href);
              if (preferredMedia.size > 128) preferredMedia.delete(preferredMedia.keys().next().value);
              break;
            }
            if (response.statusCode === 416) invalidRange ||= response.headers["content-range"] || "";
            response.destroy();
          } catch (e) {
            if (active.signal.aborted) return;
          }
        }
        if (!up) {
          if (invalidRange) { res.writeHead(416, { "Content-Range": invalidRange, ...cors }); res.end(); }
          else deny(res, 502, "CDN media unavailable");
          return;
        }
        const out = {
          "Content-Type": up.headers["content-type"] || "video/mp4",
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
          ...cors,
        };
        if (up.headers["content-length"]) out["Content-Length"] = up.headers["content-length"];
        if (up.headers["content-range"]) out["Content-Range"] = up.headers["content-range"];
        res.writeHead(up.statusCode || 200, out);
        up.on("error", () => { try { res.destroy(); } catch (e) { /* ignore */ } });
        if (req.method === "HEAD") { up.destroy(); res.end(); return; }
        up.pipe(res);
      } catch (e) {
        deny(res, 502, "proxy error");
      }
    });
    this._mediaProxy = server;
    this._mediaProxyReady = new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        this._mediaProxyPort = server.address().port;
        console.debug("[vns] 媒体服务已启动 127.0.0.1:" + this._mediaProxyPort);
        resolve();
      });
    });
    try { await this._mediaProxyReady; } catch (e) { this._mediaProxy = null; throw e; }
    try {
      this.register(() => {
        try { server.closeAllConnections?.(); } catch (e) { /* ignore */ }
        try { server.close(); } catch (e) { /* ignore */ }
        try { server.unref?.(); } catch (e) { /* ignore */ }
        this._mediaProxy = null;
        this._mediaProxyPort = 0;
      });
    } catch (e) { /* ignore */ }
    return this._mediaProxyPort;
  }
  };
};
