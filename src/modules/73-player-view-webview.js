/* 领域方法拆分（从 src/modules/70-player-favs.js 的 VideoPlayerView 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：webview / 嵌入页播放与控制条。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsPlayerWebviewDomain = {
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
  },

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
  },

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
  },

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
  },

  /** 原生直链 → B站 内嵌播放器（保留进度） */
  switchToBiliEmbed() {
    if (!this.link) return;
    const t = this.currentTime() || 0;
    this.biliStream = null;
    this.mountIframe(embedFor(this.link, t));
    this.setStatus("B站原页（内嵌）");
    this.loadSummaryPanel().catch(() => {});
  },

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
  },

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
  },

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
  },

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
  },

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
  },

  async webviewExec(code) {    const wv = this.webviewEl;
    if (!wv || typeof wv.executeJavaScript !== "function") return null;
    try { return await wv.executeJavaScript(code, true); } catch (e) { return null; }
  },

  /** 页面里可能有好几个 video（信息流/广告），取面积最大的那个 */
  webviewPickVideo() {
    return "const vids = Array.from(document.querySelectorAll('video')).filter((x) => x.videoWidth > 0 && x.videoHeight > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight)); const v = vids[0] || document.querySelector('video');";
  },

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
  },

  webviewSeek(sec, opts) {
    const s = Math.max(0, sec || 0);
    this.lastKnownTime = s;
    const keep = !!(opts && opts.keepState);
    // 键盘单步/长按走 keepState：保持原来的播放/暂停状态，不因跳转自动开始播放
    this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { ${keep ? "" : "v.muted = false; "}v.currentTime = ${s}; ${keep ? "" : "v.play().catch(() => {}); "}return 1; } return 0; })()`);
  },

  /** 抖音/网页 webview 播放时的常驻控制条：播放暂停 / ±5 秒 / 静音 / 音量 */
  mountWebviewControls() {
    this.destroyWebviewControls();
    if (!this.stage) return;
    const bar = this.stage.createDiv({ cls: "vns-wv-ctl" });
    this.wvCtl = bar;
    this.wireWebviewCtlAutoHide(bar);
    const mk = (label, title, fn) => {
      const b = bar.createEl("button", { cls: "vns-ctl-btn", text: label });
      if (title) setVnsTooltip(b, title);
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
  },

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
  },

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
  },

  /** 焦点不在 guest 页面里时，宿主的长按快进/快退交给页面里挂的 __vnsHoldStart/__vnsHoldEnd */
  webviewHoldStart(dir) {
    const call = dir === "forward" ? "window.__vnsHoldStart('forward')" : "window.__vnsHoldStart('back')";
    this.webviewExec(`(() => { try { if (typeof window.__vnsHoldStart === 'function') { ${call}; return 1; } } catch (e) {} return 0; })()`).catch(() => {});
  },

  webviewHoldEnd() {
    this.webviewExec("(() => { try { if (typeof window.__vnsHoldEnd === 'function') window.__vnsHoldEnd(); } catch (e) {} return 1; })()").catch(() => {});
  },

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
  },

  destroyWebviewControls() {
    if (this._wvKeys) { try { this._wvKeys.cancel(); } catch (e) { /* ignore */ } }
    if (this._keyCtl === this._wvKeys) this._keyCtl = null;
    if (this.wvStateTimer) { clearInterval(this.wvStateTimer); this.wvStateTimer = null; }
    if (this._wvVolSaveT) { clearTimeout(this._wvVolSaveT); this._wvVolSaveT = null; }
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
  },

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
      this._wvVolSaveT = setTimeout(() => { this.plugin.saveSettings().catch((e) => swallow("保存设置", e)); }, 900);
    }
    // 换了个视频（时间归零）时把用户设定过的音量补回去
    if (typeof st.t === "number" && typeof this._wvLastT === "number" && st.t < 0.8 && this._wvLastT > 3) {
      this.applySavedVolume();
    }
    if (typeof st.t === "number" && st.t >= 0) { this.lastKnownTime = st.t; this._wvLastT = st.t; }
  },

  async webviewTogglePlay() {
    const r = await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (!v) return 'novideo'; if (!v.paused) { v.pause(); return 'paused'; } v.muted = false; v.play().catch(() => {}); return 'played'; })()`);
    if (r === "paused") {
      // 有些页面会在暂停后自己续播，再补一次
      setTimeout(() => this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v && !v.paused) v.pause(); return 1; })()`), 400);
    }
    setTimeout(() => this.syncWebviewState(), 200);
  },

  async webviewToggleMute() {
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 0.8; } return 1; })()`);
    setTimeout(() => this.syncWebviewState(), 150);
  },

  /** 把用户上次设定的音量补到当前视频上（音量为 0 视为静音） */
  async applySavedVolume() {
    const want = Math.min(1, Math.max(0, Number(this.plugin.settings.wvVolume)));
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.volume = ${Number.isFinite(want) ? want : 1}; if (v.volume > 0) v.muted = false; } return 1; })()`);
  },

  async webviewSetVolume(vol) {
    const v = Math.min(1, Math.max(0, Number(vol) || 0));
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.volume = ${v}; v.muted = ${v <= 0 ? "true" : "false"}; } return 1; })()`);
    this.plugin.settings.wvVolume = v;
    this.syncVolTrack(this.wvVolSlider, v);
    if (this.wvVolLabel) this.wvVolLabel.setText(`${Math.round(v * 100)}%`);
    clearTimeout(this._wvVolSaveT);
    this._wvVolSaveT = setTimeout(() => { try { this.plugin.saveSettings(); } catch (e) { swallow("保存设置", e); } }, 800);
    setTimeout(() => this.syncWebviewState(), 120);
  },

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
  },

  cycleWvRate() {
    // 档位表只有 PLAY_RATES 一份（nextPlayRate 兜底），别再复制一遍
    this.applyWvRate(nextPlayRate(this.wvRate));
    this.plugin.settings.playRate = this.wvRate;
    try { this.plugin.saveSettings(); } catch (e) { swallow("保存设置", e); }
  },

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
};
