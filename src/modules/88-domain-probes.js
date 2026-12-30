/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：自检 / 探针 / 诊断。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsProbeDomain = {
  /** 抖音收藏诊断：验证 window.use('webSignUrl') 出签 + listcollection 接口 */
  async runDouyinFavDiag(params) {
    const out = { at: new Date().toISOString(), codeVersion: "fav-diag-r1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", "https://www.douyin.com/user/self?showTab=favorite_collection");
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "抖音收藏诊断" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) { /* ignore */ } modal.contentEl.empty(); };
    modal.open();
    const script = `(async () => {
  const out = {};
  try {
    out.href = location.href;
    out.useType = typeof window.use;
    const fn = window.use && window.use('webSignUrl');
    out.signType = typeof fn;
    let webid = '';
    try { const s = JSON.parse(localStorage.getItem('SysInfo') || '{}'); if (s && s.webid) webid = String(s.webid); } catch (e) {}
    if (!webid) { try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('__tea_cache_tokens_') === 0) { const v = JSON.parse(localStorage.getItem(k) || '{}'); if (v && v.user_unique_id) { webid = String(v.user_unique_id); break; } } } } catch (e) {} }
    out.webid = webid;
    const ck = (document.cookie || '').split('; ');
    const uifid = ((ck.filter((x) => x.indexOf('UIFID=') === 0)[0] || '').slice(6));
    out.uifidLen = uifid.length;
    const p = {
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      publish_video_strategy_type: '2', pc_client_type: '1', pc_libra_divert: 'Windows',
      update_version_code: '170400', support_h265: '1', support_dash: '1',
      version_code: '170400', version_name: '17.4.0', cookie_enabled: 'true',
      screen_width: String(window.screen.width), screen_height: String(window.screen.height),
      browser_language: navigator.language || 'zh-CN', browser_platform: navigator.platform || 'Win32',
      browser_name: 'Chrome', browser_version: '131.0.0.0', browser_online: String(navigator.onLine),
      engine_name: 'Blink', engine_version: '131.0.0.0', os_name: 'Windows', os_version: '10',
      cpu_core_num: String(navigator.hardwareConcurrency || 8), device_memory: String(navigator.deviceMemory || 8),
      platform: 'PC', downlink: '10', effective_type: '4g', round_trip_time: '200'
    };
    if (webid) p.webid = webid;
    if (uifid) p.uifid = uifid;
    const qs = Object.keys(p).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(p[k])).join('&');
    const base = 'https://www.douyin.com/aweme/v1/web/aweme/listcollection/?' + qs;
    out.baseLen = base.length;
    out.res = (performance.getEntriesByType('resource') || []).map((e) => e.name).filter((u) => u.indexOf('/aweme/v1/web/') >= 0).slice(0, 6);
    let signed = base;
    if (typeof fn === 'function') {
      try { const o = await fn(base); out.signOutType = typeof o; out.signOut = JSON.stringify(o).slice(0, 300); signed = (o && o.url) || (typeof o === 'string' ? o : base); }
      catch (e) { out.signErr = String((e && e.message) || e); }
    }
    out.signed = (typeof signed === 'string') && signed.indexOf('a_bogus=') > 0;
    out.signedHead = String(signed).slice(-160);
    const candidates = [
      'https://www.douyin.com/aweme/v1/web/aweme/listcollection/',
      'https://www.douyin.com/aweme/v1/web/aweme/listcollection',
      'https://www.douyin.com/aweme/v1/web/favorite/collect/list/'
    ];
    out.tries = [];
    for (const c of candidates) {
      const suffix = String(signed).indexOf('?') > 0 ? String(signed).slice(String(signed).indexOf('?')) : '';
      const u = c + suffix;
      try {
        const r = await fetch(u, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-secsdk-csrf-token': 'DOWNGRADE' }, body: 'count=10&cursor=0' });
        const t = await r.text();
        const row = { ep: c, status: r.status, len: t.length, head: t.slice(0, 200) };
        try { const j = JSON.parse(t); const list = j.aweme_list || []; row.items = list.length; row.more = j.has_more; row.cursor = j.cursor; } catch (e) { row.parseErr = String((e && e.message) || e); }
        out.tries.push(row);
      } catch (e) { out.tries.push({ ep: c, err: String((e && e.message) || e) }); }
    }
  } catch (e) { out.fatal = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`;
    this.later(async () => {
      try {
        out.raw = await wv.executeJavaScript(script, true);
      } catch (e) { out.error = String((e && e.message) || e); }
      try {
        const fsx = nodeFs;
        writeTmpJson("vns-fav-diag.json", out);
      } catch (e) { console.debug("[vns] 收藏诊断写入失败", e.message); }
      try { modal.close(); } catch (e) { /* ignore */ }
    }, 14000);
  },

  async runDouyinDiag(params) {
    const out = { at: new Date().toISOString(), codeVersion: "diag-r3", steps: [] };
    const target = (params && params.u) || "https://www.douyin.com/video/7298145681699622182";
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", target);
    out.target = target;
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "抖音诊断（结果写到 _meta/vns-douyin-diag.json）" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) { /* ignore */ } modal.contentEl.empty(); };
    modal.open();

    const js = (code) => wv.executeJavaScript(code, true);
    const dump = async () => {
      try {
        out.webviewTag = typeof wv.executeJavaScript;
        out.getWebContentsType = typeof wv.getWebContents;
        out.getURL = typeof wv.getURL === "function" ? wv.getURL() : "(no getURL)";
        out.href = await js("location.href");
        out.readyState = await js("document.readyState");
        out.title = await js("document.title");
        out.text = String(await js("((document.body && document.body.innerText) || '').slice(0, 500)"));
        out.videos = await js("document.querySelectorAll('video').length");
        out.vsrc = await js("(() => { const v = document.querySelector('video'); return v ? (v.currentSrc || v.src || '') : ''; })()");
        out.hasRouterData = await js("!!window._ROUTER_DATA");
        out.routerPlay = await js(`(() => {
          try {
            const rd = window._ROUTER_DATA;
            if (!rd) return [];
            const found = (JSON.stringify(rd).match(/https?:\\/\\/[^" ]+/g) || []);
            return found.filter((u) => /(douyinvod|bytecdn|byteoversea|aweme\\.com)/i.test(u)).slice(0, 6);
          } catch (e) { return ["ERR " + e.message]; }
        })()`);
        out.resMedia = await js(`(performance.getEntriesByType('resource') || []).map((e) => e.name)
          .filter((u) => /(douyinvod|bytecdn|byteoversea|\\.mp4|\\.m4s|\\.m3u8)/i.test(u)).slice(-10)`);
        out.globals = await js(`Object.keys(window).filter((k) => /aweme|douyin|render|router|initial|pace|__P|_SSR/i.test(k)).slice(0, 40)`);
        out.htmlLen = await js("(document.documentElement.innerHTML || '').length");
        out.htmlHits = await js(`(() => {
          const h = document.documentElement.innerHTML || '';
          const m = h.match(/https?:[^"' ]*(?:douyinvod|bytecdn|byteoversea)[^"' ]*/g) || [];
          return m.slice(0, 5);
        })()`);
        out.playApi = await js(`(async () => {
          try {
            const id = (location.href.match(/video\\/(\\d+)/) || [])[1] || '';
            const r = await fetch('https://www.douyin.com/aweme/v1/web/aweme/detail/?device_platform=webapp&aid=6383&channel=channel_pc_web&aweme_id=' + id, { credentials: 'include' });
            const t = await r.text();
            const hit = (t.match(/https?:[^"\\\\ ]*(?:douyinvod|bytecdn)[^"\\\\ ]*/g) || []);
            return { status: r.status, len: t.length, head: t.slice(0, 160), media: hit.slice(0, 3) };
          } catch (e) { return { error: String((e && e.message) || e) }; }
        })()`);
        // 只记 cookie 的名字，不落值；正文只留长度
        out.docCookieNames = String(await js("document.cookie") || "").split(";").map((s) => s.split("=")[0].trim()).filter(Boolean);
        if (typeof wv.getWebContents === "function") {
          const wc = wv.getWebContents();
          out.wcOk = !!wc;
          if (wc && wc.session && wc.session.cookies) {
            const list = await wc.session.cookies.get({});
            out.cookieCount = (list || []).length;
            out.cookies = (list || []).filter((c) => String(c.domain).includes("douyin"))
              .map((c) => `${c.domain}|${c.name}`);
          }
        }
      } catch (e) {
        out.error = String((e && e.message) || e);
      }
      writeTmpJson("vns-douyin-diag.json", out);
    };
    this.later(() => { dump(); }, 9000);
    this.later(() => { try { modal.close(); } catch (e) { /* ignore */ } }, 40000);
  },

  /** 抓某个抖音页面自己发的接口（用于发现收藏夹/喜欢/作品端点） */
  async runProbe(url) {
    const out = { at: new Date().toISOString(), codeVersion: "probe-r1", target: url };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", url);
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "接口探测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) { /* ignore */ } modal.contentEl.empty(); };
    modal.open();
    this.later(async () => {
      try {
        const js = `(() => {
          const res = (performance.getEntriesByType('resource') || []).map((e) => e.name)
            .filter((u) => u.indexOf('/aweme/v1/web/') >= 0)
            .map((u) => u.split('&a_bogus')[0].split('&msToken')[0]);
          const uniq = [];
          for (const u of res) { const k = u.split('?')[0]; if (!uniq.some((x) => x.split('?')[0] === k)) uniq.push(u); }
          return JSON.stringify({
            href: location.href,
            title: document.title,
            uniq: uniq.slice(0, 12),
            body: ((document.body && document.body.innerText) || '').slice(0, 300)
          });
        })()`;
        out.raw = await wv.executeJavaScript(js, true);
      } catch (e) { out.error = String((e && e.message) || e); }
      try {
        writeTmpJson("vns-probe.json", out);
      } catch (e) { /* ignore */ }
      try { modal.close(); } catch (e) { /* ignore */ }
    }, 14000);
  },

  /** 给历史笔记补上正文播放器（只处理有 douyin_id 的笔记，幂等） */
  async upgradeDouyinNotes() {
    const files = this.app.vault.getMarkdownFiles();
    let changed = 0;
    let skipped = 0;
    for (const f of files) {
      const cache = this.app.metadataCache.getFileCache(f);
      const fm = cache && cache.frontmatter;
      const id = fm && (fm.douyin_id || fm.douyinId);
      if (!id) continue;
      let data = await this.app.vault.read(f);
      if (data.indexOf("```vns-player") >= 0) { skipped += 1; continue; }
      const url = `https://www.douyin.com/video/${String(id).replace(/^"|"$/g, "")}`;
      const lines = data.split("\n");
      let at = lines.findIndex((l) => l.startsWith("# "));
      if (at < 0) {
        at = lines.findIndex((l) => l.trim() === "---" && lines.indexOf(l) !== 0);
        at = 0;
      }
      lines.splice(at + 1, 0, "", "```vns-player", url, "```");
      await this.app.vault.modify(f, lines.join("\n"));
      changed += 1;
    }
    vnsNotice(`已为 ${changed} 篇抖音笔记补上播放器${skipped ? `（${skipped} 篇已有）` : ""}`);
    return { changed, skipped };
  },

  /** 常驻隐藏 webview：给笔记里的播放器现取抖音直链（放在屏幕外，但要给真实视口） */
  async ensureHiddenWv() {
    if (!this._hwv) {
      const box = document.createElement("div");
      box.className = "vns-hidden-wv";
      document.body.appendChild(box);
      const wv = document.createElement("webview");
        wv.classList.add("vns-webview");
      wv.setAttribute("partition", DOUYIN_PARTITION);
      wv.setAttribute("src", "https://www.douyin.com/user/self?showTab=favorite_collection");
      wv.setAttribute("webpreferences", "backgroundThrottling=false");
      setElStyle(wv, "width", "100%");
      setElStyle(wv, "height", "100%");
      box.appendChild(wv);
      this._hwv = wv;
      this._hwvBox = box;
    }
    if (this._hwvOk) return this._hwv;
    this._hwvOk = await this.waitFavSigner(this._hwv, 60000);
    return this._hwv;
  },

  /** 控制条自动隐藏自检：mousemove 后 ~1.5s 收起、mouseleave 立刻收起、悬停控制条保持展开 */
  async runCtlAutoProbe(url) {
    const out = { codeVersion: "ctlauto-r2", at: new Date().toISOString(), url: url || "" };
    const seen = [];
    try {
      let view = null;
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)) {
        if (leaf.view && leaf.view.videoEl) { view = leaf.view; break; }
      }
      if (!view && url) {
        await this.playVideoUrl(url);
        await sleep(2500);
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)) {
          if (leaf.view && leaf.view.videoEl) { view = leaf.view; break; }
        }
      }
      out.playerFound = !!view;
      if (!view) { out.error = "没有打开的原生播放器（可用 obsidian://vns?cmd=ctlauto&u=<url> 指定视频）"; }
      else {
        const wraps = Array.from(view.containerEl.querySelectorAll(".vns-player"));
        const bars = Array.from(view.containerEl.querySelectorAll(".vns-ctl"));
        out.wrapCount = wraps.length;
        out.barCount = bars.length;
        const wrap = wraps[wraps.length - 1];
        const bar = bars[bars.length - 1];
        out.liveWrap = !!(wrap && wrap.isConnected);
        out.liveBar = !!(bar && bar.isConnected);
        const idle = () => !!(wrap && wrap.classList.contains("vns-ui-idle"));
        out.idleAtStart = idle();
        try { view.videoEl.pause(); } catch (e) { /* ignore */ }

        // 自己挂一组探针监听，确认合成事件真的到达元素（排除「监听没挂在这份 DOM 上」）
        wrap.addEventListener("mousemove", () => seen.push("move:" + Date.now() % 100000));
        wrap.addEventListener("mouseleave", () => seen.push("leave:" + Date.now() % 100000));
        bar.addEventListener("mouseenter", () => seen.push("enter:" + Date.now() % 100000));

        // ① 移动鼠标 → 展开，并在 2.6s 内每 250ms 采一次状态（看 1.5s 计时器有没有触发）
        wrap.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
        const samples = [];
        for (let i = 0; i < 11; i++) { await sleep(250); samples.push(idle() ? 1 : 0); }
        out.idleTimeline = samples.join("");          // 期望前面若干 0，1.5s 后变 1
        out.afterMove = samples[0] === 1;             // 期望 false

        // ② 鼠标移出 → 立刻收起
        wrap.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
        await sleep(60);
        const beforeLeave = idle();
        wrap.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
        await sleep(120);
        out.beforeLeave = beforeLeave;                // 期望 false
        out.afterLeave = idle();                      // 期望 true

        // ③ 指针停在控制条上 → 保持展开
        bar.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
        await sleep(1700);
        out.barHoverIdle = idle();                    // 期望 false
        bar.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
        await sleep(1700);
        out.afterBarLeaveIdle = idle();               // 期望 true

        out.cssOpacity = (() => { try { return getComputedStyle(bar).opacity; } catch (e) { return ""; } })();
        out.seen = seen;
        out.pass = out.afterMove === false && /^0+1+$/.test(out.idleTimeline || "")
          && out.afterLeave === true && out.barHoverIdle === false && out.afterBarLeaveIdle === true;
      }
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
    writeTmpJson("vns-ctlauto.json", out);
    return out;
  },

  /** 找到当前活动笔记里已渲染的正文播放器 stage */
  findNoteStage() {
    const leaves = this.app.workspace.getLeavesOfType("markdown");
    for (const lf of leaves) {
      const el = lf.view && lf.view.containerEl;
      if (!el || !el.querySelector) continue;
      const st = el.querySelector(".vns-note-player .vns-note-stage");
      if (st) return st;
    }
    return document.querySelector(".vns-note-player .vns-note-stage");
  },

  /**
   * 真光标联调：记录 stage 上的真实事件（含 isTrusted）与 is-ctl-idle 类变化。
   * 用来验证「移入显示 / 静止 1.5s 隐藏 / 移出隐藏」在真实鼠标下是否成立。
   */
  async runCtlStat(target) {
    const out = { at: Date.now(), target, codeVersion: "ctlstat-r1" };
    try {
      const wins = Array.from(document.querySelectorAll(".vns-player"));
      const notes = Array.from(document.querySelectorAll(".vns-note-player"));
      out.playerCount = wins.length;
      out.noteCount = notes.length;
      out.ctlCount = document.querySelectorAll(".vns-ctl").length;
      out.noteCtlCount = document.querySelectorAll(".vns-note-ctl").length;
      const st = target === "note" ? document.querySelector(".vns-note-ctl") : document.querySelector(".vns-player");
      const bar = target === "note" ? document.querySelector(".vns-note-ctl") : document.querySelector(".vns-ctl");
      out.hasStage = !!st;
      out.hasBar = !!bar;
      if (bar) {
        const cs = getComputedStyle(bar);
        const r = bar.getBoundingClientRect();
        out.bar = { opacity: cs.opacity, pe: cs.pointerEvents, cls: String(bar.className || "").slice(0, 80), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, visible: !!(r.width && r.height) };
      }
      if (st) out.stageCls = String(st.className || "").slice(0, 120);
      const v = document.querySelector(".vns-player video") || document.querySelector(".vns-note-player video");
      if (v) out.video = { paused: v.paused, t: Math.round(v.currentTime), hasControls: v.hasAttribute("controls") };
      out.active = String((document.activeElement && document.activeElement.tagName) || "");
    } catch (e) { out.error = String(e && e.message || e); }
    writeTmpJson("vns-ctlstat.json", out);
    return out;
  },

  async runNoteCtlProbe() {
    const out = { codeVersion: "notectl-r1", at: new Date().toISOString() };
    try {
      // 库里可能已经被清空，所以临时造一篇带 ```vns-player 的笔记来测，测完删掉
      const tmpPath = "_meta/vns-notectl-test.md";
      let file = this.app.vault.getAbstractFileByPath(tmpPath);
      if (!file) {
        const folder = this.app.vault.getAbstractFileByPath("_meta");
        if (!folder) { try { await this.app.vault.createFolder("_meta"); } catch (e) { /* 已存在 */ } }
        file = await this.app.vault.create(tmpPath,
          "# 控制条自检\n\n```vns-player\nhttps://www.douyin.com/video/7714723097256971563\n```\n");
      }
      out.file = file.path;
      {
        await this.app.workspace.getLeaf(false).openFile(file);
        await sleep(3000);
        const players = Array.from(document.querySelectorAll(".vns-note-player"));
        out.playerCount = players.length;
        const pv = players[players.length - 1];
        out.live = !!(pv && pv.isConnected);
        if (!pv) out.error = "正文播放器没渲染出来";
        else {
          const stage = pv.querySelector(".vns-note-stage");
          const ctl = pv.querySelector(".vns-note-ctl");
          const video = pv.querySelector("video");
          out.hasStage = !!stage; out.hasCtl = !!ctl; out.hasVideo = !!video;
          out.nativeControls = !!(video && video.hasAttribute("controls"));   // 期望 false
          out.progBar = !!(pv.querySelector(".vns-note-prog-fill"));
          out.buttons = Array.from(pv.querySelectorAll(".vns-note-btn")).length; // 期望 3
          const idle = () => !!(stage && stage.classList.contains("is-ctl-idle"));
          out.idleAtStart = idle();

          stage.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
          const samples = [];
          for (let i = 0; i < 11; i++) { await sleep(250); samples.push(idle() ? 1 : 0); }
          out.idleTimeline = samples.join("");
          out.afterMove = samples[0] === 1;   // 期望 false

          stage.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
          await sleep(60);
          out.beforeLeave = idle();           // 期望 false
          stage.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
          await sleep(120);
          out.afterLeave = idle();            // 期望 true

          ctl.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
          await sleep(1700);
          out.ctlHoverIdle = idle();           // 期望 false

          out.cssOpacity = (() => { try { return getComputedStyle(ctl).opacity; } catch (e) { return ""; } })();
          out.pass = out.nativeControls === false && out.progBar && out.buttons === 3
            && out.afterMove === false && /^0+1+$/.test(out.idleTimeline || "")
            && out.afterLeave === true && out.ctlHoverIdle === false;
        }
      }
      try {
        const tf = this.app.vault.getAbstractFileByPath("_meta/vns-notectl-test.md");
        if (tf) await this.app.vault.delete(tf, true);
      } catch (e) { /* ignore */ }
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
    writeTmpJson("vns-notectl.json", out);
    return out;
  },

  async runPlayPerfProbe(id) {
    const out = { id: String(id || ""), at: new Date().toISOString(), codeVersion: "perf-r1" };
    const t0 = Date.now();
    await this.ensureHiddenWv();
    out.prewarmMs = Date.now() - t0;
    out.signer = !!this._hwvOk;
    if (!out.id) { out.err = "no-id"; writeTmpJson("vns-perf.json", out); return out; }
    try {
      const t1 = Date.now();
      const a = await this.resolveDouyinPlay(out.id, { force: true });
      out.coldMs = Date.now() - t1;
      out.coldUrls = ((a && a.urls) || []).length;
      const t2 = Date.now();
      const b = await this.resolveDouyinPlay(out.id);
      out.warmMs = Date.now() - t2;
      out.warmUrls = ((b && b.urls) || []).length;
      out.cached = !!this.playCached(String(out.id));
      out.cachedCover = !!(this.playCached(String(out.id)) || {}).cover;
    } catch (e) {
      out.err = String((e && e.message) || e);
    }
    writeTmpJson("vns-perf.json", out);
    console.debug("[vns] perf", JSON.stringify(out));
    return out;
  },

  /** 收藏夹读取失败时的诊断落地，方便用户把文件发回来 */
  async writeFavFolderDiag(diag) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(".vns/fav-folder-diag.json", JSON.stringify({ at: new Date().toISOString(), diag }, null, 2));
    } catch (e) { /* ignore */ }
  },

  /** 自测：收藏夹列表 -> 点进去 -> 抓 id -> 取详情（结果写临时文件） */
  async runFavFolderSelftest(idx) {
    const out = { at: new Date().toISOString(), codeVersion: "favfolder-test-1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", this.douyinFolderUrl());
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "收藏夹自测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) {} modal.contentEl.empty(); };
    modal.open();
    out.signer = await this.waitFavSigner(wv, 50000);
    await new Promise((r) => setTimeout(r, 5000));
    const folders = await this.loadDouyinFolders(wv);
    out.folders = folders.slice(0, 8).map((f) => ({ name: f.name, total: f.total }));
    out.folderCount = folders.length;
    const i = typeof idx === "number" && idx >= 0 ? idx : 0;
    out.picked = folders[i] ? folders[i].name : "";
    const got = await this.loadDouyinFolderIds(wv, i);
    out.ids = (got && got.ids || []).slice(0, 10);
    out.idCount = (got && got.ids || []).length;
    out.idsErr = got && got.err;
    let items = [];
    if (out.idCount) items = await this.fetchDouyinDetails(wv, (got.ids || []).slice(0, 6));
    out.items = items.map((it) => ({ id: it.id, t: String(it.desc || "").slice(0, 24), a: it.author, dur: it.dur, type: it.type, play: !!(it.play || "").length, broken: !!it.broken }));
    try {
      writeTmpJson("vns-favfolder-test.json", out);
    } catch (e) { /* ignore */ }
    try { modal.close(); } catch (e) { /* ignore */ }
  },

  /** 自测：从收藏夹取第一条，按新模板生成笔记（验证属性精简 + 无附件） */
  async runFavGenSelftest(idx, k) {
    const out = { at: new Date().toISOString(), codeVersion: "favgen-test-1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", this.douyinFolderUrl());
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "收藏夹生成自测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) {} modal.contentEl.empty(); };
    modal.open();
    out.signer = await this.waitFavSigner(wv, 50000);
    await new Promise((r) => setTimeout(r, 5000));
    const got = await this.loadDouyinFolderIds(wv, typeof idx === "number" && idx >= 0 ? idx : 0);
    const ids = (got && got.ids) || [];
    out.idCount = ids.length;
    const kk = Number.isFinite(Number(k)) && Number(k) >= 0 ? Number(k) : 0;
    const items = await this.fetchDouyinDetails(wv, ids.slice(kk, kk + 3));
    const item = (items || []).find((x) => x && x.id && !x.broken);
    out.item = item ? { id: item.id, author: item.author, type: item.type, dur: item.dur } : null;
    if (item) {
      try {
        const path = await this.importFavItem(item, "light", { reason: "selftest", summarize: true });
        out.notePath = String(path || "");
        const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
        if (file) out.head = (await this.app.vault.read(file)).slice(0, 700);
        const attach = this.app.vault.getAbstractFileByPath("抖音收藏/附件");
        out.hasAttachFolder = !!attach;
        out.head = out.head || "";
        if (path) {
          await this.app.workspace.openLinkText(path, "", false);
          out.opened = true;
          await new Promise((r) => setTimeout(r, 5000));
          const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
          out.playerOpen = !!leaf;
          if (leaf && leaf.view && leaf.view.containerEl) {
            const root = leaf.view.containerEl;
            const v = root.querySelector("video");
            out.video = v ? { ready: v.readyState, dur: Math.round(v.duration || 0), err: v.error ? v.error.code : 0, paused: v.paused, srcHead: String(v.src || "").slice(0, 80) } : null;
            out.ctlNative = !!root.querySelector(".vns-ctl");
            out.ctlWebview = !!root.querySelector(".vns-wv-ctl");
          }
        }
      } catch (e) { out.genErr = String(e.message || e); }
    }
    try {
      writeTmpJson("vns-favgen-test.json", out);
    } catch (e) { /* ignore */ }
    try { modal.close(); } catch (e) { /* ignore */ }
  },

  /** 自测：选片界面切到某个收藏夹 -> 列表刷新 -> 点开第一条（笔记 + 播放器） */
  async runFavSwitchSelftest(idx) {
    const out = { at: new Date().toISOString(), codeVersion: "favswitch-test-1" };
    const modal = await this.openFavGallery();
    for (let i = 0; i < 30; i += 1) { await wait(1000); if (modal.items && modal.items.length) break; }
    out.itemsAll = modal.items.length;
    for (let i = 0; i < 40; i += 1) { await wait(1000); if (modal.folders && modal.folders.length) break; }
    out.folders = (modal.folders || []).length;
    const i0 = typeof idx === "number" && idx >= 0 && idx < (modal.folders || []).length ? idx : 0;
    const folder = (modal.folders || [])[i0];
    out.picked = folder ? { name: folder.name, total: folder.total } : null;
    if (folder) {
      await modal.switchSource(folder.id);
      for (let i = 0; i < 60; i += 1) { await wait(1000); if (modal.items && modal.items.length) break; }
      out.itemsFolder = modal.items.length;
      out.sourceName = modal.sourceName || "";
      out.status = (modal.statusEl && modal.statusEl.textContent) || "";
      const first = modal.items[0];
      out.first = first ? { id: first.id, type: first.type, dur: first.dur, author: first.author } : null;
      if (first) {
        try { await modal.openItem(first); out.opened = true; } catch (e) { out.openErr = String(e.message || e); }
        await wait(4000);
        const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
        out.playerOpen = !!leaf;
        out.activeNote = (this.app.workspace.getActiveFile() || {}).path || "";
        if (leaf && leaf.view) {
          out.ctlExists = !!leaf.view.containerEl.querySelector(".vns-wv-ctl");
          out.ctlButtons = Array.from(leaf.view.containerEl.querySelectorAll(".vns-wv-ctl button")).map((b) => b.textContent).slice(0, 6);
          out.slider = !!leaf.view.containerEl.querySelector(".vns-wv-ctl input[type=range]");
        }
      }
    }
    try { modal.close(); } catch (e) { /* ignore */ }
    try {
      writeTmpJson("vns-favswitch-test.json", out);
    } catch (e) { /* ignore */ }
  },

  /** 探测：进入收藏夹后页面自己调了哪些接口（用于找可分页的列表 API） */
  async runFolderApiProbe() {
    const out = { at: new Date().toISOString(), codeVersion: "folderapi-1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", this.douyinFolderUrl());
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "收藏夹接口探测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) {} modal.contentEl.empty(); };
    modal.open();
    out.signer = await this.waitFavSigner(wv, 50000);
    await new Promise((r) => setTimeout(r, 5000));
    try {
      await wv.executeJavaScript(`(() => { performance.clearResourceTimings(); return 1; })()`, true);
    } catch (e) { /* ignore */ }
    const got = await this.loadDouyinFolderIds(wv, 0);
    out.ids = (got && got.ids || []).length;
    await new Promise((r) => setTimeout(r, 6000));
    try {
      const raw = await wv.executeJavaScript(`(() => {
        const urls = (performance.getEntriesByType('resource') || []).map((e) => e.name).filter((u) => u.indexOf('/aweme/v1/web/') >= 0);
        const uniq = [];
        for (const u of urls) { const k = u.split('?')[0]; if (!uniq.some((x) => x.split('?')[0] === k)) uniq.push(u); }
        return JSON.stringify(uniq.map((u) => u.slice(0, 400)));
      })()`, true);
      out.apis = JSON.parse(raw || "[]");
    } catch (e) { out.apiErr = String(e.message || e); }
    try {
      writeTmpJson("vns-folderapi.json", out);
    } catch (e) { /* ignore */ }
    try { modal.close(); } catch (e) { /* ignore */ }
  },

  /** 探测：收藏夹分页接口（collects/video/list）能否翻页 */
  async runFolderPageProbe() {
    const out = { at: new Date().toISOString(), codeVersion: "folderpage-1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", this.douyinFolderUrl());
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "收藏夹分页探测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) {} modal.contentEl.empty(); };
    modal.open();
    out.signer = await this.waitFavSigner(wv, 50000);
    await new Promise((r) => setTimeout(r, 5000));
    const folders = await this.loadDouyinFolders(wv);
    const folder = folders[0];
    out.folder = folder ? { name: folder.name, total: folder.total } : null;
    if (folder) {
      await this.loadDouyinFolderIds(wv, folder.id);
      const p1 = await this.fetchDouyinFolderPage(wv, folder.id, 0, 20);
      out.page1 = { ok: p1.ok, err: p1.err, status: p1.status, head: p1.head, raw: p1.raw, hasMore: p1.hasMore, cursor: p1.cursor, ids: (p1.ids || []).length };
      if (p1.ok) {
        const p2 = await this.fetchDouyinFolderPage(wv, folder.id, p1.cursor, 20);
        out.page2 = { ok: p2.ok, err: p2.err, raw: p2.raw, hasMore: p2.hasMore, cursor: p2.cursor, ids: (p2.ids || []).length };
        const set1 = new Set(p1.ids || []);
        out.overlap = (p2.ids || []).filter((x) => set1.has(x)).length;
        out.sampleIds = (p1.ids || []).slice(0, 3);
      }
    }
    try {
      writeTmpJson("vns-folderpage.json", out);
    } catch (e) { /* ignore */ }
    try { modal.close(); } catch (e) { /* ignore */ }
  },

  /** 自测：笔记播放器取直链 */
  async runPlayerProbe(id) {
    const out = { at: new Date().toISOString(), codeVersion: "player-1", id: id || "7694208815356979121" };
    try {
      const r = await this.resolveDouyinPlay(out.id);
      out.err = r && r.err;
      out.dur = r && r.dur;
      out.hasCover = !!(r && r.cover);
      out.urlCount = (r && r.urls || []).length;
      out.firstUrl = String(((r && r.urls) || [])[0] || "").slice(0, 160);
      out.urlsHead = ((r && r.urls) || []).slice(0, 4).map((u) => String(u).slice(0, 90));
      out.urlsFull = ((r && r.urls) || []).slice(0, 3);
      // 占位片过滤自检：给一组「占位 + 真链」，看 pick 是否只落回真链
      const PH = "https://lf-douyin-pc-web.douyinstatic.com/obj/douyin-pc-web/uuu_265.mp4";
      const realOne = ((r && r.urls) || [])[0] || "";
      out.pickFromPlaceholderOnly = this.pickDouyinMedia({ mediaUrls: [PH], src: PH });
      out.pickWithReal = this.pickDouyinMedia({ mediaUrls: [PH, realOne] }).slice(0, 80);
      out.isRealPlaceholder = isRealPlayUrl(PH);
      out.isRealFirst = isRealPlayUrl(realOne);
    } catch (e) { out.err = String(e.message || e); }
    try {
      writeTmpJson("vns-player-probe.json", out);
    } catch (e) { /* ignore */ }
  },

  /** 自检：读笔记里播放器的 DOM 状态 */
  async runPlayerDomProbe() {
    const out = { at: new Date().toISOString(), codeVersion: "playerdom-1" };
    const leaf = this.app.workspace.getMostRecentLeaf();
    out.leaf = leaf && leaf.view ? leaf.view.getViewType() : "";
    const root = leaf && leaf.view && leaf.view.containerEl;
    if (!root) { out.err = "no-leaf"; } else {
      const players = Array.from(root.querySelectorAll(".vns-note-player"));
      out.players = players.length;
      out.videos = players.map((p) => {
        const v = p.querySelector("video");
        const hint = p.querySelector(".vns-note-hint");
        return {
          hasVideo: !!v,
          srcLen: v ? String(v.src || "").length : 0,
          srcHead: v ? String(v.src || "").slice(0, 90) : "",
          ready: v ? v.readyState : -1,
          dur: v ? Math.round(v.duration || 0) : -1,
          err: v && v.error ? v.error.code : 0,
          hint: hint ? hint.textContent : "",
          poster: v ? String(v.getAttribute("poster") || "").slice(0, 60) : ""
        };
      });
      const fences = Array.from(root.querySelectorAll("pre > code")).map((c) => String(c.textContent || "").slice(0, 40)).filter((t) => t.indexOf("vns-player") >= 0);
      out.rawFences = fences.length;
      // 播放器视图（不是笔记里的播放器）：直链失败时这里应该只有 .vns-empty，不该有 webview
      const pv = Array.from(this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER) || [])
        .map((l) => l.view).find((v) => v && v.stage);
      if (pv) {
        out.playerView = {
          linkKind: (pv.link && pv.link.kind) || "",
          linkUrl: (pv.link && pv.link.url) || "",
          stageClasses: pv.stage.className,
          children: Array.from(pv.stage.children).map((c) => (c.tagName || "").toLowerCase() + "." + (c.className || "")),
          hasVideo: !!pv.stage.querySelector("video"),
          hasWebview: !!pv.stage.querySelector("webview"),
          webviewSrc: (() => { const w = pv.stage.querySelector("webview"); try { return w && w.getURL ? w.getURL() : (w && w.getAttribute("src")) || ""; } catch (e) { return ""; } })(),
          douyinUrls: (pv.douyinUrls || []).length,
          status: (pv.statusEl && pv.statusEl.textContent) || "",
        };
      }
    }
    try {
      writeTmpJson("vns-player-dom.json", out);
    } catch (e) { /* ignore */ }
  },

  /** 自检：伪渲染设置页 + 检查关键方法存在，结果写临时文件 */
  async runSelfTest() {
    const out = { at: new Date().toISOString(), codeVersion: "selftest-r2" };
    let settingsEl = null;   // 第一个 try 里渲染的设置页游离 DOM（第二个 try 的延时快照要用）
    try {
      const tab = new VnsSettingTab(this.app, this);
      const el = document.createElement("div");
      settingsEl = el;
      tab.containerEl = el;
      tab.display();
      out.settingsNodes = el.childElementCount;
      out.settingsHtmlLen = el.innerHTML.length;
      // 界面里绝不能出现密钥明文（设置页 HTML 会被自检/反馈带出去）
      const key = String(this.settings.llmApiKey || "");
      out.settingsHtmlHasSecret = !!key && el.innerHTML.includes(key);
      const secretRow = el.querySelector(".vns-secret-row");
      const secretInput = el.querySelector(".vns-secret-input");
      out.secretUI = {
        row: !!secretRow,
        inputType: secretInput ? secretInput.getAttribute("type") : "",
        stateText: (el.querySelector(".vns-secret-state") || {}).textContent || "",
      };
    } catch (e) { out.settingsError = String((e && e.message) || e); out.settingsStack = String(e && e.stack || "").slice(0, 600); }
    try {
      const ss = getSafeStorage();
      const probe = "vns-probe-key";
      const enc = encryptSecret(probe);
      const raw = (await this.loadData()) || {};
      const disk = String(raw.llmApiKey || "");
      out.secret = {
        safeStorage: !!ss,
        roundtrip: !!enc && decryptSecret(enc) === probe,
        prefix: SECRET_PREFIX,
        configured: !!this.settings.llmApiKey,
        diskEncrypted: isEncryptedSecret(disk),
        diskHasPlain: !!disk && !isEncryptedSecret(disk),
        status: this.secretStatus || null,
      };
    } catch (e) { out.secretError = String((e && e.message) || e); }
    try {
      const idx = await this.loadFavIndex();
      out.favIndexCount = Object.keys(idx).length;
      out.hasFetchFav = typeof this.fetchDouyinFavPage === "function";
      out.hasImportFav = typeof this.importFavItem === "function";
      out.hasModal = typeof DouyinFavSyncModal === "function";
    } catch (e) { out.favError = String((e && e.message) || e); }
    try {
      const fsx = nodeFs;
      writeTmpJson("vns-selftest.json", out);
      // 延时快照：设置页分区徽标是 setTimeout(0) 后补的，同步快照里看不到
      setTimeout(() => {
        try {
          if (!settingsEl) return;
          out.settingsHtmlLenLate = settingsEl.innerHTML.length;
          out.sectionCounts = Array.from(settingsEl.querySelectorAll(".vns-set-section")).map((s) => ({
            sec: s.dataset.sec,
            count: (s.querySelector(".vns-set-section-count") || {}).textContent || "",
          }));
          // 落盘前打码：设置页含 API Key 输入框，明文不能进临时文件
          let safeHtml = settingsEl.innerHTML;
          const secret = String((this.settings && this.settings.llmApiKey) || "");
          if (secret.length >= 8) safeHtml = safeHtml.split(secret).join("***");
          safeHtml = safeHtml.replace(/(<input[^>]*type="password"[^>]*value=")[^"]*(")/gi, "$1***$2");
          writeTmpJson("vns-settings.html", safeHtml);
          writeTmpJson("vns-selftest.json", out);
        } catch (e2) { /* ignore */ }
      }, 900);
    } catch (e) { /* ignore */ }
  },

  /** 自测：打开选片界面，等列表就绪后点开第 N 条（应同时出现笔记 + 播放器） */
  async runFavOpenSelftest(idx) {
    const out = { at: new Date().toISOString(), codeVersion: "favopen-test-1" };
    const modal = await this.openFavGallery();
    for (let i = 0; i < 30; i += 1) {
      await wait(1000);
      if (modal.items && modal.items.length) break;
    }
    out.items = modal.items.length;
    for (let i = 0; i < 40; i += 1) {
      await wait(1000);
      if (modal.folders && modal.folders.length) break;
    }
    out.folders = (modal.folders || []).length;
    out.folderNames = (modal.folders || []).slice(0, 5).map((f) => `${f.name}:${f.total}`);
    out.selOptions = modal.folderSel ? modal.folderSel.options.length : -1;
    const n = typeof idx === "number" && idx >= 0 ? idx : 0;
    const item = modal.items[n];
    out.picked = item ? { id: item.id, author: item.author, type: item.type } : null;
    if (item) {
      try { await modal.openItem(item); out.opened = true; } catch (e) { out.openErr = String(e.message || e); }
      await wait(4000);
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
      out.playerOpen = !!leaf;
      out.activeNote = (this.app.workspace.getActiveFile() || {}).path || "";
      if (leaf && leaf.view) {
        out.ctlExists = !!leaf.view.containerEl.querySelector(".vns-wv-ctl");
        out.hasWv = !!leaf.view.containerEl.querySelector("webview");
      }
    }
    try {
      writeTmpJson("vns-favopen-test.json", out);
    } catch (e) { /* ignore */ }
  },

  /** PDF 渲染探针：每次翻页记一条，出问题时可以直接看数据而不是猜 */
  async writePdfProbe(entry) {
    const path = ".vns/pdf-probe.json";
    let hist = [];
    try {
      const txt = await this.app.vault.adapter.read(path);
      const j = JSON.parse(txt);
      if (j && Array.isArray(j.history)) hist = j.history;
    } catch (e) { /* 首次写 */ }
    hist.push(entry);
    if (hist.length > 30) hist = hist.slice(-30);
    try { await this.app.vault.adapter.mkdir(".vns"); } catch (e) { /* 已存在 */ }
    await this.app.vault.adapter.write(path, JSON.stringify({ version: this.manifest.version, history: hist }, null, 2));
  },

  async writeFavFolderProbe(entry) {
    const path = ".vns/fav-folder-probe.json";
    let hist = [];
    try {
      const txt = await this.app.vault.adapter.read(path);
      const j = JSON.parse(txt);
      if (j && Array.isArray(j.history)) hist = j.history;
    } catch (e) { /* 首次写 */ }
    hist.push(entry);
    if (hist.length > 40) hist = hist.slice(-40);
    try { await this.app.vault.adapter.mkdir(".vns"); } catch (e) { /* 已存在 */ }
    await this.app.vault.adapter.write(path, JSON.stringify({ version: this.manifest.version, history: hist }, null, 2));
  }
};
