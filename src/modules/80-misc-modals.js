/* 杂项弹窗：语音模型/本地视频/文件选择/时间输入/B站登录/抖音抓取（纯搬迁） */

class VoiceModelSetupModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.model = String((plugin.settings && plugin.settings.asrModel) || "small").trim() || "small";
    this.cancelled = false;
    this.running = false;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    try { this.titleEl.setText("下载语音模型"); } catch (e) { /* ignore */ }
    contentEl.createEl("p", {
      text: "从 hf-mirror.com 下载 faster-whisper 模型到本地，下完直接用于转录，之后不用再联网拉权重。模型越大越准、也越慢。",
    });
    new Setting(contentEl)
      .setName("模型")
      .setDesc("large-v3 约 3 GB（推荐），small 约 480 MB（快）")
      .addDropdown((d) => {
        for (const m of VOICE_MODELS) d.addOption(m, m);
        d.setValue(this.model);
        d.onChange((v) => { this.model = v; this.renderState(); });
      });
    this.infoEl = contentEl.createEl("div");
    setElStyle(this.infoEl, "cssText", "font-size:12px;opacity:.75;margin:6px 0;word-break:break-all");
    const bar = contentEl.createEl("div");
    setElStyle(bar, "cssText", "height:8px;border-radius:4px;background:var(--background-modifier-border);overflow:hidden;margin:10px 0");
    this.fillEl = bar.createEl("div");
    setElStyle(this.fillEl, "cssText", "height:100%;width:0%;background:var(--interactive-accent);transition:width .2s");
    this.statEl = contentEl.createEl("div");
    setElStyle(this.statEl, "cssText", "font-family:var(--font-monospace);font-size:12px;min-height:18px;word-break:break-all");
    const row = new Setting(contentEl);
    this.startBtn = row.addButton((b) => b.setButtonText("开始下载").setCta().onClick(() => this.start()));
    row.addButton((b) => b.setButtonText("取消").onClick(() => { this.cancelled = true; this.setStat("正在取消…"); }));
    row.addButton((b) => b.setButtonText("关闭").onClick(() => this.close()));
    this.renderState();
  }

  onClose() {
    this.cancelled = true;
    this.contentEl.empty();
  }

  setStat(t) {
    if (this.statEl) this.statEl.setText(String(t));
  }

  fmtMB(n) {
    return `${(Number(n || 0) / 1048576).toFixed(1)} MB`;
  }

  renderState() {
    const name = this.model;
    const dir = this.plugin.localModelDir(name);
    if (this.plugin.localModelDirReady(name)) {
      const mb = Math.round(this.plugin.modelDirBytes(name) / 1048576);
      this.infoEl.setText(`已下载：${dir}（${mb} MB）。再点「开始下载」会校验并补齐缺失文件。`);
    } else if (this.plugin.hfCachedModel(name)) {
      this.infoEl.setText("这个模型 faster-whisper 已经自动下过（在 HF 缓存里），可以直接转录；再下载会另存一份到上面的目录。");
    } else {
      const hint = VOICE_MODEL_HINT[name] || 0;
      this.infoEl.setText(`将下载到：${dir}${hint ? `｜预计约 ${hint} MB` : ""}`);
    }
  }

  update(p) {
    if (!p) return;
    if (p.skipped) { this.setStat(`跳过 ${p.file}（该模型不含此文件）`); return; }
    const fTotal = Number(p.fileTotal) || 0;
    const fGot = Number(p.fileBytes) || 0;
    const pct = fTotal > 0 ? Math.min(100, Math.round((fGot / fTotal) * 100)) : 0;
    if (this.fillEl) this.fillEl.style.width = `${pct}%`;
    const parts = [`${p.file || ""} ${Number(p.fileIndex) + 1}/${p.fileCount || 1}`];
    if (fTotal > 0) parts.push(`${this.fmtMB(fGot)} / ${this.fmtMB(fTotal)} · ${pct}%`);
    else parts.push(this.fmtMB(fGot));
    const speed = Number(p.speed) || 0;
    if (speed > 0) parts.push(`${(speed / 1048576).toFixed(1)} MB/s`);
    if (p.hintMB) parts.push(`累计 ${this.fmtMB(p.got)} / 约 ${p.hintMB} MB`);
    this.setStat(parts.join("｜"));
  }

  async start() {
    if (this.running) return;
    this.running = true;
    this.cancelled = false;
    if (this.startBtn) this.startBtn.setDisabled(true);
    this.setStat("准备中…");
    try {
      const r = await this.plugin.prepareVoiceModel(this.model, {
        isCancelled: () => this.cancelled,
        onProgress: (p) => { if (p && !p.done) this.update(p); },
      });
      this.plugin.settings.asrModel = this.model;
      try { await this.plugin.saveSettings(); } catch (e) { swallow("保存设置", e); }
      if (this.fillEl) setElStyle(this.fillEl, "width", "100%");
      this.setStat(`完成：${this.model}（${this.fmtMB(r.bytes)}）`);
      vnsNotice(`语音模型 ${this.model} 已就绪，可以直接转录了`, 9000);
      if (typeof this.opts.onDone === "function") this.opts.onDone();
    } catch (e) {
      const errText = String((e && e.message) || e);
      if (this.cancelled) this.setStat("已取消（已下载的部分会保留，下次续传）");
      else {
        this.setStat(`失败：${errText}`);
        vnsNotice(`模型下载失败：${errText}`, 12000);
      }
    } finally {
      this.running = false;
      if (this.startBtn) this.startBtn.setDisabled(false);
    }
  }
}

class LocalVideoSuggest extends FuzzySuggestModal {
  constructor(app, onPick) { super(app); this.onPick = onPick; this.setPlaceholder("选一个库内文件（音视频 / 文档）"); }
  getItems() {
    return this.app.vault.getFiles().filter((f) => LOCAL_OPEN_EXT.includes((f.extension || "").toLowerCase()));
  }
  getItemText(f) { return f.path; }
  onChooseItem(f) { this.onPick(f); }
}

/** 选文件夹（批量 OCR 用）：输入框里打几个字就能筛 */
class VnsFolderPickModal extends FuzzySuggestModal {
  constructor(app, onPick, placeholder) {
    super(app);
    this.onPick = onPick;
    try { this.setPlaceholder(placeholder || "选一个文件夹"); } catch (e) { /* ignore */ }
  }

  getItems() {
    const out = [];
    const walk = (folder) => {
      out.push(folder);
      for (const c of folder.children || []) if (c instanceof TFolder) walk(c);
    };
    try { walk(this.app.vault.getRoot()); } catch (e) { /* ignore */ }
    return out;
  }

  getItemText(folder) { return folder.path || "/"; }

  onChooseItem(folder) {
    try { this.onPick(folder); } catch (e) { /* 由调用方兜底 */ }
  }
}

class FilePickModal extends FuzzySuggestModal {
  constructor(app, exts, onPick, hint) {
    super(app);
    this.exts = exts;
    this.onPick = onPick;
    this.setPlaceholder(hint || "选一个文件");
  }
  getItems() { return this.app.vault.getFiles().filter((f) => this.exts.includes((f.extension || "").toLowerCase())); }
  getItemText(f) { return f.path; }
  onChooseItem(f) { this.onPick(f); }
}

class TimeModal extends Modal {
  constructor(app, current, duration, resolve) {
    super(app);
    this.current = current;
    this.resolve = resolve;
    this.done = false;
  }
  onOpen() {
    this.setTitle("打时间戳");
    TimeModal.renderFields(this.contentEl, this.current, (stamp) => {
      this.done = true;
      this.close();
      this.resolve(stamp);
    }, () => this.close()).focus();
  }
  static renderFields(container, current, save, cancel) {
    const form = container.createEl("form", { cls: "vns-timestamp-form" });
    const timeLabel = form.createEl("label", { text: "时间" });
    const input = timeLabel.createEl("input", { type: "text", attr: { required: "" } });
    input.value = fmtTime(current);
    const descLabel = form.createEl("label", { text: "描述（可选）" });
    const description = descLabel.createEl("input", {
      type: "text", attr: { placeholder: "例如：老师讲解第一种解法" },
    });
    input.addEventListener("input", () => input.setCustomValidity(""));
    const row = form.createDiv({ cls: "vns-dialog-actions" });
    row.createEl("button", { text: "取消", attr: { type: "button" } }).addEventListener("click", cancel);
    row.createEl("button", { cls: "mod-cta", text: "插入", attr: { type: "submit" } });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const time = TimeModal.parse(input.value);
      if (Number.isNaN(time)) {
        input.setCustomValidity("请输入秒数（90）、分:秒（1:30）或时:分:秒（1:02:03）");
        input.reportValidity();
        return;
      }
      save({ time, description: description.value.trim() });
    });
    return description;
  }
  /** 解析 90 / 1:30 / 1:02:03；非法返回 NaN（不再把 "abc" 悄悄变成 0:00） */
  static parse(value) {
    const s = String(value == null ? "" : value).trim();
    if (!/^\d{1,4}(?::\d{1,2}){0,2}$/.test(s)) return NaN;
    const parts = s.split(":").map((x) => parseInt(x, 10));
    if (parts.length > 1 && parts.slice(1).some((x) => x > 59)) return NaN;
    return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
  }
  onClose() { this.contentEl.empty(); if (!this.done) this.resolve(null); }
}

/* ============================ B站 扫码登录 ============================ */

class BiliLoginModal extends Modal {
  constructor(app, plugin, onChange) {
    super(app);
    this.plugin = plugin;
    this.onChange = onChange;
    this.cancelled = false;
    this.pollTimer = null;
  }

  onOpen() {
    this.contentEl.addClass("vns-login-modal");
    if (this.plugin.hasBiliLogin()) this.showAccount();
    else this.startLogin().catch((e) => this.showError(e));
  }

  onClose() {
    this.cancelled = true;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.contentEl.empty();
  }

  showAccount() {
    const { contentEl } = this;
    contentEl.empty();
    try { this.titleEl.setText("B站账号"); } catch (e) { /* ignore */ }
    const user = this.plugin.settings.biliUser || {};
    contentEl.createDiv({ cls: "vns-login-account", text: user.uname ? `已登录：${user.uname}` : "已保存登录状态" });
    contentEl.createDiv({ cls: "vns-setting-note", text: "重新加载视频后，将使用你的账号可用清晰度。大会员专属画质仍需对应账号权限。" });
    const row = contentEl.createDiv({ cls: "vns-login-actions" });
    row.createEl("button", { text: "重新扫码", cls: "mod-cta" }).addEventListener("click", () => this.startLogin().catch((e) => this.showError(e)));
    row.createEl("button", { text: "退出登录" }).addEventListener("click", async () => {
      await this.plugin.clearBiliLogin();
      if (this.onChange) await this.onChange(false);
      this.close();
      vnsNotice("已退出 B站登录");
    });
    // 打开时顺手校验一次登录态：Cookie 过期/被踢下线则自动回到扫码登录界面
    this.plugin.refreshBiliUser().then(async (u) => {
      if (this.cancelled) return;
      if (!u && !this.plugin.hasBiliLogin()) {
        if (this.onChange) await this.onChange(false);
        if (this.cancelled) return;
        await this.startLogin().catch((e) => this.showError(e));
      }
    }).catch(() => {});
  }

  showError(error) {
    this.contentEl.empty();
    try { this.titleEl.setText("B站登录失败"); } catch (e) { /* ignore */ }
    this.contentEl.createDiv({ cls: "vns-login-error", text: error && error.message ? error.message : String(error) });
    this.contentEl.createEl("button", { text: "重试", cls: "mod-cta" }).addEventListener("click", () => this.startLogin().catch((e) => this.showError(e)));
  }

  async startLogin() {
    this.cancelled = false;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    const { contentEl } = this;
    contentEl.empty();
    try { this.titleEl.setText("扫码登录 B站"); } catch (e) { /* ignore */ }
    const status = contentEl.createDiv({ cls: "vns-login-status", text: "正在获取二维码…" });
    const qrBox = contentEl.createDiv({ cls: "vns-login-qr" });
    contentEl.createDiv({ cls: "vns-setting-note", text: "使用哔哩哔哩手机 App 扫码并确认。Cookie 仅保存在本机插件 data.json。" });

    const data = await this.plugin.requestJson("https://passport.bilibili.com/x/passport-login/web/qrcode/generate", this.plugin.biliHeaders());
    if (this.cancelled) return;
    if (data.code !== 0 || !data.data || !data.data.qrcode_key) throw new Error(data.message || "二维码生成失败");
    this.qrcodeKey = data.data.qrcode_key;
    if (!qrGenerator) throw new Error("二维码组件缺失（内嵌库异常），请重新安装插件");
    const qr = qrGenerator(0, "M");
    qr.addData(data.data.url);
    qr.make();
    const svg = new DOMParser().parseFromString(qr.createSvgTag(4, 12), "image/svg+xml").documentElement;
    qrBox.empty();
    qrBox.appendChild(svg);
    status.setText("等待扫码…");
    this.poll(status).catch((e) => this.showError(e));
  }

  /** 从任意 URL 里抽取 B站 登录 Cookie（兼容三种返回形态） */
  parseBiliCookies(rawUrl, setCookieHeaders) {
    const cookies = {};
    const names = ["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid"];
    // 形态 1：登录成功时 data.url 形如 https://.../?SESSDATA=xxx&DedeUserID=yyy&...
    try {
      const u = new URL(String(rawUrl || ""));
      for (const name of names) {
        const v = u.searchParams.get(name);
        if (v) cookies[name] = v;
      }
      // 有些版本把 Cookie 放在 hash 片段里：#SESSDATA=...
      const hash = (u.hash || "").replace(/^#/, "");
      if (hash.includes("SESSDATA")) {
        const hp = new URLSearchParams(hash);
        for (const name of names) {
          const v = hp.get(name);
          if (v && !cookies[name]) cookies[name] = v;
        }
      }
    } catch (e) { /* url 可能为空 */ }
    // 形态 2：Set-Cookie 响应头
    for (const line of setCookieHeaders || []) {
      const first = String(line).split(";")[0];
      const eq = first.indexOf("=");
      if (eq <= 0) continue;
      const k = first.slice(0, eq).trim();
      const v = first.slice(eq + 1);
      if (names.includes(k) && v) cookies[k] = v;
    }
    // 形态 3：rawUrl 本身是 cookieless 的登录态（data.url 为空但 refresh_token 存在）时无法补 SESSDATA
    return cookies;
  }

  async poll(statusEl, failures = 0) {
    if (this.cancelled) return;
    const pollUrl = `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(this.qrcodeKey)}`;
    let res;
    try {
      res = await requestUrlTimeout({ url: pollUrl, method: "GET", headers: this.plugin.biliHeaders(), throw: false }, 8000);
    } catch (e) {
      if (this.cancelled) return;
      // 扫码过程中短暂的网络抖动不要直接终止登录，连续失败 3 次再报错
      if (failures < 3) {
        statusEl.setText("网络波动，重试中…");
        this.pollTimer = setTimeout(() => { this.poll(statusEl, failures + 1).catch((err) => this.showError(err)); }, 2500);
        return;
      }
      throw e;
    }
    let data;
    try { data = res.json || JSON.parse(res.text || "{}"); } catch (e) { data = {}; }
    if (this.cancelled) return;
    const code = data.data ? data.data.code : data.code;
    if (code === 0) {
      statusEl.setText("登录成功，正在写入 Cookie…");
      const rawUrl = (data.data && data.data.url) || "";
      // Set-Cookie 可能出现在 requestUrl 的 header 里，也可能被 Electron 自动吸收；两种都收
      let setCookies = [];
      try {
        const hdrs = res.headers || {};
        const sc = hdrs["set-cookie"] || hdrs["Set-Cookie"];
        if (sc) setCookies = Array.isArray(sc) ? sc : [sc];
      } catch (e) { /* ignore */ }
      const cookies = this.parseBiliCookies(rawUrl, setCookies);
      if (!cookies.SESSDATA) {
        // 最后一次机会：登录态可能已被 Electron 会话吸收，直接问会话要
        try {
          const sessions = typeof this.plugin.electronSessions === "function"
            ? this.plugin.electronSessions()
            : [];
          for (const session of sessions) {
            if (!session || !session.cookies) continue;
            const all = await session.cookies.get({ domain: ".bilibili.com" });
            for (const c of all || []) {
              if (["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid"].includes(c.name)) cookies[c.name] = c.value;
            }
          }
        } catch (e) { /* ignore */ }
      }
      if (!cookies.SESSDATA) {
        throw new Error("登录已成功，但没能从返回里取到 SESSDATA。请点「重试」再扫一次；若反复失败，把这条报错发我。");
      }
      this.plugin.settings.biliCookies = cookies;
      this.plugin.settings.biliUser = { mid: cookies.DedeUserID || "" };
      await this.plugin.saveSettings();
      await this.plugin.applyBiliCookies();
      await this.plugin.refreshBiliUser();
      if (this.onChange) await this.onChange(true);
      vnsNotice("B站登录成功，正在重载视频以应用账号画质", 6000);
      this.close();
      return;
    }
    if (code === 86038) { this.showError(new Error("二维码已过期，请重新获取")); return; }
    if (code === 86090) statusEl.setText("已扫码，请在手机上确认登录…");
    else if (code === 86101) statusEl.setText("等待扫码…");
    else {
      this.showError(new Error((data.data && data.data.message) || data.message || `登录状态异常（${code}）`));
      return;
    }
    this.pollTimer = setTimeout(() => this.poll(statusEl).catch((e) => this.showError(e)), 2000);
  }
}

class DouyinCaptureModal extends Modal {
  constructor(app, plugin, link, opts = {}) {
    super(app);
    this.plugin = plugin;
    this.link = link;
    this.opts = opts;
    this.done = false;
    this.timer = null;
    this.hardTimer = null;
    this.wv = null;
    this.onDone = null;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("vns-douyin-modal");
    const isLogin = !!this.opts.cookieOnly;
    const isRelogin = isLogin && !!this.opts.relogin;
    try { this.titleEl.setText(isLogin ? "抖音：登录账号" : "抖音：抓取播放地址"); } catch (e) { /* ignore */ }
    this.statusEl = contentEl.createDiv({
      cls: "vns-setting-note",
      text: isLogin
        ? (isRelogin
          ? "当前已登录抖音。若要切换账号，请在窗口里退出后重新扫码；不换账号可直接点「已登录，完成」。"
          : "正在打开抖音登录页…若页面没有弹出登录框，点页面右上角「登录」后用手机扫码或手机号登录；确认登录成功后才会自动完成并关窗。")
        : "正在打开抖音页面…首次可能需要登录 / 点一下播放键，抓到地址会自动关窗。",
    });
    const actionRow = contentEl.createDiv({ cls: "vns-login-actions" });
    if (isLogin) {
      const doneBtn = actionRow.createEl("button", { cls: "mod-cta", text: "已登录，完成" });
      doneBtn.addEventListener("click", async () => {
        if (doneBtn.disabled) return;
        doneBtn.disabled = true;
        try {
          const okDone = await this.finishDouyinLogin(true);
          if (!okDone) doneBtn.disabled = false;
        } catch (e) {
          doneBtn.disabled = false;
          this.statusEl.setText(`读取登录状态失败：${(e && e.message) || e}`);
        }
      });
      actionRow.createEl("button", { text: "取消" }).addEventListener("click", () => this.finish({ ok: false, cookie: "", mediaUrl: "" }));
    } else {
      actionRow.createEl("button", { text: "跳过，直接生成笔记" }).addEventListener("click", () => this.finish(null));
    }
    const frame = contentEl.createDiv({ cls: "vns-douyin-frame" });

    const url = this.link.kind === "douyin" && this.link.id
      ? `https://www.douyin.com/video/${this.link.id}`
      : this.link.url;
    try {
      this.wv = this.plugin.createDouyinWebview(frame, url);
    } catch (e) {
      this.statusEl.setText(`内嵌浏览器不可用：${e.message}`);
      return;
    }
    if (isRelogin) {
      // 记住进入窗口时的登录会话，只有换了会话（换账号/重新扫码）才自动完成，否则等用户点「已登录，完成」
      this._initialSession = "";
      this._initialReady = (async () => {
        try {
          const list = await this.plugin.douyinViewCookieList(this.wv);
          this._initialSession = this.plugin.douyinCookieSessionSignature(list);
        } catch (e) { this._initialSession = ""; }
      })();
    }

    this.wv.addEventListener("dom-ready", () => this.afterReady());
    this.wv.addEventListener("did-fail-load", (ev) => {
      if (ev && (ev.errorCode === -3 || ev.errorCode === 0)) return;
      this.statusEl.setText(`页面加载失败：${ev && ev.errorDescription}`);
    });
    setElStyle(this.wv, "height", "72vh");
    if (isLogin) {
      // 登录窗口不能几秒就自动关：给足扫码/手机号验证的时间，关闭时也不把匿名 Cookie 当登录成功
      this.hardTimer = setTimeout(() => this.finish({ ok: false, cookie: "", mediaUrl: "" }, "登录超时，窗口已自动关闭；重新点「登录抖音」再试"), 10 * 60 * 1000);
    } else {
      this.hardTimer = setTimeout(() => this.finish(null, "超时75秒没抓到播放地址"), 80000);
    }
  }

  afterReady() {
    if (this._readyStarted) return;
    this._readyStarted = true;
    if (this.opts.cookieOnly) {
      this.startDouyinLoginPoll();
      return;
    }
    const wv = this.wv;
    // 尽力自动播放（抖音可能要求一次用户手势）
    wv.executeJavaScript("(() => { const v = document.querySelector('video'); if (v) v.play().catch(() => {}); return 1; })()", true).catch(() => {});
    const started = Date.now();
    const poll = async () => {
      if (this.done || !this.wv) return;
      // 这个窗口里也可能为了抓播放地址而现场登录：检测到登录就立刻保存并刷新收藏页
      if (!this._loginSaved && this.plugin && typeof this.plugin.syncDouyinLoginFromView === "function") {
        try {
          if (await this.plugin.syncDouyinLoginFromView(wv)) this._loginSaved = true;
        } catch (e) { /* ignore */ }
      }
      try {
        await wv.executeJavaScript("(() => { const v = document.querySelector('video'); if (v && v.paused) { v.muted = true; const p = v.play(); if (p && p.catch) p.catch(() => {}); } return 1; })()", true);
      } catch (e) { /* ignore */ }
      const st = await this.plugin.readDouyinState(wv);
      const media = st ? this.plugin.pickDouyinMedia(st) : "";
      const picked = media && /^https?:/i.test(media) ? media : "";
      this.dbg = {
        elapsedMs: Date.now() - started,
        href: (st && st.href) || "",
        title: (st && st.title) || "",
        hasVideo: !!(st && st.hasVideo),
        paused: !!(st && st.paused),
        src: (st && st.src) || "",
        dur: (st && st.dur) || 0,
        routerPlay: (st && st.routerPlay) || [],
        res: ((st && st.mediaUrls) || []).slice(-4),
        picked,
        notFound: !!(st && st.notFound),
      };
      if (st && st.notFound) {
        this.finish(null, "抖音说这个视频不存在（可能已删除/仅自己可见）");
        return;
      }
      if (picked) {
        const cookie = await this.plugin.harvestDouyinCookies(wv).catch(() => "");
        this.plugin.settings.douyinCookieAt = Date.now();
        this.finish({
          mediaUrl: picked,
          duration: Math.round(st.dur || 0),
          title: (st.desc || "").trim() || (st.title || "").replace(/\s*-\s*抖音.*$/, "").trim(),
          desc: (st.desc || "").trim(),
          author: (st.author || "").trim(),
          stats: [
            st.likes ? `点赞 ${st.likes}` : "",
            st.comments ? `评论 ${st.comments}` : "",
            st.collects ? `收藏 ${st.collects}` : "",
            st.shares ? `分享 ${st.shares}` : "",
          ].filter(Boolean).join(" ｜ "),
          cookie,
        });
        return;
      }
      if (Date.now() - started > 75000) {
        const cookie = await this.plugin.harvestDouyinCookies(wv).catch(() => "");
        this.finish({ mediaUrl: "", cookie }, "75秒没抓到播放地址（试试在窗口里登录/点播放后再来）");
        return;
      }
      this.statusEl.setText(st && st.hasVideo
        ? "检测到播放器，等它开始播放…（点一下窗口里的播放键会更快）"
        : "页面已加载，正在等待播放器…");
      this.timer = setTimeout(poll, 900);
    };
    this.timer = setTimeout(poll, 700);
  }

  /** 登录窗口：轮询会话 Cookie，真的检测到登录才保存并完成（不再 4 秒后无条件关窗） */
  startDouyinLoginPoll() {
    const tick = async () => {
      if (this.done || !this.wv) return;
      if (this._initialReady) {
        try { await this._initialReady; } catch (e) { /* ignore */ }
        this._initialReady = null;
      }
      let list = [];
      let logged = false;
      try {
        list = await this.plugin.douyinViewCookieList(this.wv);
        logged = this.plugin.douyinCookieHasSession(list);
      } catch (e) { logged = false; }
      if (logged && this.opts.relogin) {
        const sig = this.plugin.douyinCookieSessionSignature(list);
        if (this._initialSession && sig === this._initialSession) {
          this.statusEl.setText("当前已登录：要切换账号，请在窗口里退出抖音后重新扫码；不换账号就点「已登录，完成」。");
          this.timer = setTimeout(tick, 1200);
          return;
        }
      }
      if (logged) {
        await this.finishDouyinLogin(false);
        return;
      }
      this.statusEl.setText("等待登录：请在窗口里扫码或手机号登录抖音；登录成功后会自动完成。");
      this.timer = setTimeout(tick, 1200);
    };
    this.timer = setTimeout(tick, 900);
  }

  /** 检查登录态并保存 Cookie；没登录时返回 false（窗口保持打开） */
  async finishDouyinLogin(manual) {
    if (this.done || !this.wv) return false;
    let logged = false;
    try { logged = await this.plugin.douyinViewLoggedIn(this.wv); } catch (e) { logged = false; }
    if (!logged) {
      if (manual) this.statusEl.setText("还没检测到登录：请先在窗口里完成抖音登录（扫码或手机号），再点「已登录，完成」。");
      return false;
    }
    this.statusEl.setText("已检测到登录，正在保存 Cookie…");
    const cookie = await this.plugin.harvestDouyinCookies(this.wv).catch(() => "");
    const ok = !!(cookie && this.plugin.douyinCookieHasSession(cookie));
    if (!ok) {
      if (manual) this.statusEl.setText("还没读到登录 Cookie，请稍等几秒后再点「已登录，完成」。");
      return false;
    }
    this.finish({ ok: true, cookie, mediaUrl: "" });
    return true;
  }

  finish(result, tip) {
    if (this.done) return;
    this.done = true;
    try {
      const fsx = nodeFs;
      fsx.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-douyin-capture.json"),
        JSON.stringify({
          at: new Date().toISOString(),
          url: (this.link && this.link.url) || "",
          tip: tip || "",
          mediaUrl: (result && result.mediaUrl) || "",
          dbg: this.dbg || null,
        }, null, 2));
    } catch (e) { console.debug("[vns] 抓取调试写入失败", e.message); }
    if (this.timer) clearTimeout(this.timer);
    if (this.hardTimer) clearTimeout(this.hardTimer);
    const cb = this.onDone;
    this.onDone = null;
    this.close();
    if (cb) cb(result);
    if (tip) vnsNotice(`抖音抓取：${tip}`, 6000);
  }

  onClose() {
    if (this.timer) clearTimeout(this.timer);
    if (this.hardTimer) clearTimeout(this.hardTimer);
    // 用户手动关窗时可能已经扫完码（登录 Cookie 刚写入）：关窗前再补抓一次，避免「登录了却没检测到」
    if (!this.done && this.wv && this.plugin && typeof this.plugin.syncDouyinLoginFromView === "function") {
      try { this.plugin.syncDouyinLoginFromView(this.wv).catch(() => {}); } catch (e) { /* ignore */ }
    }
    if (this.wv) { try { this.wv.remove(); } catch (e) { /* ignore */ } this.wv = null; }
    this.contentEl.empty();
    if (!this.done) {
      this.done = true;
      const cb = this.onDone;
      this.onDone = null;
      if (cb) cb(null);
    }
  }
}

/* ============================ YouTube / TikTok 网页登录 ============================ */
class WebSiteLoginModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.done = false;
    this.timer = null;
    this.hardTimer = null;
    this.wv = null;
    this._pollStarted = false;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("vns-douyin-modal");
    const platform = String(this.opts.platform || "");
    const label = platform === "youtube" ? "YouTube" : (platform === "tiktok" ? "TikTok" : platform || "网页");
    try { this.titleEl.setText(`${label} 登录`); } catch (e) { /* ignore */ }
    this.statusEl = contentEl.createDiv({
      cls: "vns-setting-note",
      text: `正在打开 ${label} 登录页…请在这个窗口里登录；登录成功后会自动完成并关窗。`,
    });
    const actionRow = contentEl.createDiv({ cls: "vns-login-actions" });
    const doneBtn = actionRow.createEl("button", { cls: "mod-cta", text: "已登录，完成" });
    doneBtn.addEventListener("click", async () => {
      if (doneBtn.disabled) return;
      doneBtn.disabled = true;
      try {
        const ok = await this.finishLogin(true);
        if (!ok) doneBtn.disabled = false;
      } catch (e) {
        doneBtn.disabled = false;
        this.statusEl.setText(`读取登录状态失败：${(e && e.message) || e}`);
      }
    });
    actionRow.createEl("button", { text: "浏览器扩展安装" }).addEventListener("click", () => {
      openExternalSafe("https://microsoftedge.microsoft.com/addons/detail/video-note-studio-%E5%89%AA%E8%97%8F%E4%B8%8E%E7%99%BB%E5%BD%95%E5%8A%A9%E6%89%8B/dodbnjcbeakdhbdjpioelimapllhijfb");
    });
    actionRow.createEl("button", { text: "取消" }).addEventListener("click", () => this.finish({ ok: false }));
    const frame = contentEl.createDiv({ cls: "vns-douyin-frame" });
    try {
      this.wv = this.plugin.createDouyinWebview(frame, this.opts.loginUrl || "https://www.youtube.com/", "web");
    } catch (e) {
      this.statusEl.setText(`内嵌浏览器不可用：${e.message}`);
      return;
    }
    setElStyle(this.wv, "height", "72vh");
    this.wv.addEventListener("did-fail-load", (ev) => {
      if (ev && (ev.errorCode === -3 || ev.errorCode === 0)) return;
      this.statusEl.setText(`页面加载失败：${ev && ev.errorDescription}`);
    });
    this.wv.addEventListener("dom-ready", () => { if (!this._pollStarted) { this._pollStarted = true; this.startPoll(); } });
    this.hardTimer = setTimeout(() => this.finish({ ok: false }, "登录超时，窗口已自动关闭"), 10 * 60 * 1000);
  }

  async startPoll() {
    const p = this.plugin;
    const platform = this.opts.platform;
    let initial = "";
    try {
      const list = await p.webLoginCookieList(platform);
      initial = p.webPlatformCookieSignature(platform, list);
    } catch (e) { initial = ""; }
    const tick = async () => {
      if (this.done || !this.wv) return;
      let list = [];
      try { list = await p.webLoginCookieList(platform); } catch (e) { /* ignore */ }
      const logged = p.webPlatformLoggedIn(platform, list);
      const sig = p.webPlatformCookieSignature(platform, list);
      if (logged && (!initial || sig !== initial)) {
        const ok = await this.finishLogin(false);
        if (ok) return;
      }
      if (logged) this.statusEl.setText("当前已登录；如需切换账号，请先在页面里退出后重新登录；不换账号可直接点「已登录，完成」。");
      else this.statusEl.setText("等待登录：请在窗口里完成登录，成功后会自动完成。");
      this.timer = setTimeout(tick, 1500);
    };
    this.timer = setTimeout(tick, 1000);
  }

  async finishLogin(manual) {
    if (this.done) return false;
    const p = this.plugin;
    const platform = this.opts.platform;
    let list = [];
    try { list = await p.webLoginCookieList(platform); } catch (e) { list = []; }
    if (!p.webPlatformLoggedIn(platform, list)) {
      if (manual) this.statusEl.setText("还没检测到登录：请先在窗口里完成登录，再点「已登录，完成」。");
      return false;
    }
    this.statusEl.setText("已检测到登录，正在完成…");
    this.finish({ ok: true, platform });
    return true;
  }

  finish(result, tip) {
    if (this.done) return;
    this.done = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.hardTimer) { clearTimeout(this.hardTimer); this.hardTimer = null; }
    this.close();
    const cb = this.opts && this.opts.onDone;
    if (cb) { try { cb(result || { ok: false }); } catch (e) { /* ignore */ } }
    if (tip) vnsNotice(`登录：${tip}`, 6000);
  }

  onClose() {
    if (this.timer) clearTimeout(this.timer);
    if (this.hardTimer) clearTimeout(this.hardTimer);
    if (this.wv) { try { this.wv.remove(); } catch (e) { /* ignore */ } this.wv = null; }
    this.contentEl.empty();
    if (!this.done) {
      this.done = true;
      const cb = this.opts && this.opts.onDone;
      if (cb) { try { cb({ ok: false }); } catch (e) { /* ignore */ } }
    }
  }
}


