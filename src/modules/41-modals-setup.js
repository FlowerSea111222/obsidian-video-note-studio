/* 模型设置 / 欢迎页 / 收藏预览三个弹窗（从 src/main.js 拆出，纯搬迁） */

class VnsModelSetupModal extends Modal {
  constructor(app, plugin, onDone) {
    super(app);
    this.plugin = plugin;
    this.onDone = onDone || (() => {});
    this.finished = false;
  }

  onOpen() {
    this.modalEl.addClass("vns-mset-modal");
    try { this.titleEl.setText("配好模型，30 秒"); } catch (e) { /* ignore */ }
    const s = this.plugin.settings;
    const c = this.contentEl;

    c.createDiv({
      cls: "vns-mset-lead",
      text: "笔记里的摘要、要点、校对都要一个模型。选一家、粘一个 Key，点「测试并保存」——其它都不用动。",
    });

    const presets = [
      { id: "deepseek", name: "DeepSeek", tag: "推荐", base: "https://api.deepseek.com/v1", model: "deepseek-chat", tip: "便宜、中文准。Key 在 platform.deepseek.com 免费领" },
      { id: "openai", name: "OpenAI", tag: "", base: "https://api.openai.com/v1", model: "gpt-4o-mini", tip: "有 OpenAI 账号就选这个" },
      { id: "magpie", name: "本机 magpie 网关", tag: "", base: "http://127.0.0.1:3425/v1", model: "auto/deepseek-v4.1-flash", tip: "本机已经跑着 magpie 才选，不需要 Key" },
    ];
    const cur = String(s.llmBaseUrl || "");
    let picked = presets.find((p) => s.magpieEnabled && p.id === "magpie")
      || presets.find((p) => p.id !== "magpie" && cur.startsWith(p.base))
      || presets[0];

    const tipEl = c.createDiv({ cls: "vns-mset-tip", text: "" });
    const keyWrap = c.createDiv({ cls: "vns-mset-key" });
    keyWrap.createDiv({ cls: "vns-mset-key-label", text: "API Key（只存本机，加密保存）" });
    const keyInput = keyWrap.createEl("input", {
      cls: "vns-mset-input", type: "password", placeholder: "粘贴 API Key，一般以 sk- 开头",
    });

    const list = c.createDiv({ cls: "vns-mset-list" });
    const cards = new Map();
    const pick = (p) => {
      picked = p;
      for (const [id, el] of cards) el.toggleClass("is-on", id === p.id);
      keyWrap.toggleClass("is-hidden", p.id === "magpie");
      tipEl.setText(p.tip);
    };
    for (const p of presets) {
      const row = list.createDiv({ cls: "vns-mset-card" });
      row.setAttribute("role", "button");
      row.tabIndex = 0;
      const head = row.createDiv({ cls: "vns-mset-card-head" });
      head.createSpan({ cls: "vns-mset-card-name", text: p.name });
      if (p.tag) head.createSpan({ cls: "vns-mset-card-tag", text: p.tag });
      row.createDiv({ cls: "vns-mset-card-model", text: p.model });
      row.onclick = () => pick(p);
      row.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(p); } };
      cards.set(p.id, row);
    }

    const status = c.createDiv({ cls: "vns-mset-status", text: "" });
    const actions = c.createDiv({ cls: "vns-mset-actions" });
    const testBtn = actions.createEl("button", { cls: "mod-cta", text: "测试并保存" });
    const skipBtn = actions.createEl("button", { text: "稍后再说" });
    skipBtn.onclick = () => this.close();

    testBtn.onclick = async () => {
      const key = String(keyInput.value || "").trim();
      if (picked.id !== "magpie" && !key && !String(s.llmApiKey || "").trim()) {
        status.setText("先把 API Key 粘进来（一般以 sk- 开头）");
        keyInput.focus();
        return;
      }
      testBtn.disabled = true;
      skipBtn.disabled = true;
      status.setText("正在测试…");
      const backup = {
        magpieEnabled: s.magpieEnabled, llmBaseUrl: s.llmBaseUrl,
        llmModel: s.llmModel, llmApiKey: s.llmApiKey,
      };
      s.magpieEnabled = picked.id === "magpie";
      s.llmBaseUrl = picked.base;
      s.llmModel = picked.model;
      if (key) s.llmApiKey = key;
      try {
        const reply = await chat(s, [{ role: "user", content: "只回复两个字：通了" }], { maxTokens: 16 });
        await this.plugin.saveSettings();
        status.setText(`测试通过：${String(reply || "").slice(0, 20)}`);
        status.addClass("is-ok");
        vnsNotice("模型已保存，现在可以直接生成笔记了", 6000);
        this.finished = true;
        this.close();
        this.onDone(true);
      } catch (e) {
        Object.assign(s, backup);
        status.setText(`没通：${String((e && e.message) || e).slice(0, 180)}`);
        status.removeClass("is-ok");
        testBtn.disabled = false;
        skipBtn.disabled = false;
      }
    };
    pick(picked);
  }

  onClose() {
    this.contentEl.empty();
    if (!this.finished) this.onDone(false);
  }
}

class VnsWelcomeModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  async onOpen() {
    this.modalEl.addClass("vns-welcome-modal");
    const c = this.contentEl;
    c.addClass("vns-welcome");
    try { this.titleEl.setText("Video Note Studio 装好了"); } catch (e) { /* ignore */ }
    c.createDiv({
      cls: "vns-welcome-lead",
      text: "下面这些不用装任何东西就能用；需要额外下载的（转录、抓字幕）是可选的，缺了也不影响主流程。",
    });

    const list = c.createDiv({ cls: "vns-welcome-list" });
    const item = (icon, title, desc) => {
      const row = list.createDiv({ cls: "vns-welcome-item" });
      const ic = row.createDiv({ cls: "vns-welcome-icon" });
      try { obsidian.setIcon(ic, icon); } catch (e) { ic.setText("•"); }
      const body = row.createDiv({ cls: "vns-welcome-body" });
      body.createDiv({ cls: "vns-welcome-item-title", text: title });
      body.createDiv({ cls: "vns-welcome-item-desc", text: desc });
      return body;
    };
    item("link", "贴个链接就能看", "命令面板搜「常用 · 贴链接生成笔记」，或点左侧「Video Note Studio 工作台」图标后把链接贴进去；B站 / 抖音 / 公众号 / 网页都行。");
    item("bookmark", "我的收藏（抖音 / B站）", "从左侧「Video Note Studio 工作台」进入「我的收藏」。要先在 设置 → 播放与阅读 → 平台登录情况 里扫码登录对应平台，登录后才能读你的收藏夹。");
    item("file-text", "本地视频 / PDF / 文档", "播放器顶栏直接填磁盘路径（如 C:\\docs\\a.pdf）。PDF 支持拖选复制、复制本页/全文，扫描件可 OCR。");

    const envBox = c.createDiv({ cls: "vns-welcome-env" });
    envBox.createDiv({ cls: "vns-welcome-env-title", text: "额外文件" });
    envBox.createDiv({
      cls: "vns-welcome-env-line",
      text: this.plugin.hasLlm()
        ? "① 模型：已配置，可以直接生成笔记"
        : "① 模型：还没配置 —— 点下面「配置模型（30 秒）」，选一家粘个 Key 就行",
    });
    const envLine = envBox.createDiv({ cls: "vns-welcome-env-line", text: "正在检查额外文件…" });
    this.plugin.collectEnvStatus().then((rows) => {
      const missingPdf = rows.filter((r) => r.id === "pdfjs" && !r.ok);
      const need = rows.filter((r) => !r.ok && !r.optional && r.id !== "pdfjs");
      const opt = rows.filter((r) => !r.ok && r.optional);
      if (!rows.length) { envLine.setText("暂时没检测到结果，可以到设置里点「重新检测」"); return; }
      if (missingPdf.length) {
        envLine.setText(`PDF 引擎尚未就绪：首次打开 PDF 会自动获取，也可到 设置 → 转录与环境 → 环境体检与安装 里点「修复引擎」立即下载`);
        return;
      }
      envLine.setText(
        need.length
          ? `播放 / 笔记核心组件已就绪；转录 / OCR 增强未装：${need.map((r) => r.name).join("、")}（不影响播放与普通笔记；需要时到 设置 → 转录与环境 → 环境体检与安装 里补）`
          : `播放 / 笔记核心组件已就绪${opt.length ? `；可选增强未装：${opt.map((r) => r.name).join("、")}` : ""}`
      );
    }).catch(() => { envLine.setText("检查失败，可到 设置 → 转录与环境 → 环境体检与安装 里重试"); });

    const actions = c.createDiv({ cls: "vns-welcome-actions" });
    if (!this.plugin.hasLlm()) {
      const mBtn = actions.createEl("button", { cls: "mod-cta", text: "配置模型（30 秒）" });
      mBtn.onclick = () => { this.close(); new VnsModelSetupModal(this.app, this.plugin).open(); };
    }
    const env = actions.createEl("button", { cls: "mod-cta", text: "打开环境体检与安装" });
    env.onclick = () => { this.close(); this.plugin.openSettingsTo("asr"); };
    const settingsBtn = actions.createEl("button", { text: "打开插件设置" });
    settingsBtn.onclick = () => { this.close(); this.plugin.openSettingsTo("note"); };
    const done = actions.createEl("button", { text: "开始用" });
    done.onclick = () => { this._openOnboardingNext = true; this.close(); };
  }

  onClose() {
    this.contentEl.empty();
    try {
      this.plugin.settings.onboarded = true;
      this.plugin.saveSettings();
    } catch (e) { swallow("保存设置", e); }
    // 只有点「开始用」才接着弹三步向导；点「配置模型 / 环境体检 / 设置」或直接关窗都不叠弹窗
    if (this._openOnboardingNext) {
      this._openOnboardingNext = false;
      setTimeout(() => {
        try { new VnsOnboardingModal(this.app, this.plugin).open(); } catch (e) { /* ignore */ }
      }, 300);
    }
  }
}

class VnsFavPreviewModal extends Modal {
  constructor(app, plugin, item, opts) {
    super(app);
    this.plugin = plugin;
    this.item = item || {};
    this.opts = opts || {};
  }

  onOpen() {
    try { this.modalEl.addClass("vns-preview-modal"); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    const it = this.item;
    const id = String(it.id || "");
    const local = this.plugin.coverLocalPath(id);
    const src = local ? this.app.vault.adapter.getResourcePath(local) : this.plugin.favCoverUrl(it);
    const wrap = c.createDiv({ cls: "vns-preview" });
    const shot = wrap.createDiv({ cls: "vns-preview-shot" });
    if (src) {
      const img = shot.createEl("img", { attr: { src: src, alt: "" } });
      img.onerror = () => { const r = this.plugin.favCoverUrl(it); if (r && r !== src) img.src = r; };
    } else shot.addClass("is-broken");
    if (it.dur) shot.createSpan({ cls: "vns-fav-dur", text: fmtTime(it.dur) });

    const side = wrap.createDiv({ cls: "vns-preview-side" });
    side.createEl("h3", { cls: "vns-preview-title", text: this.plugin.favTitle(it) || id });
    const meta = side.createDiv({ cls: "vns-preview-meta" });
    meta.createSpan({ text: `@${it.author || "抖音"}` });
    if (it.digg) meta.createSpan({ text: ` · 赞 ${this.plugin.favNum(it.digg)}` });
    if (it.comment) meta.createSpan({ text: ` · 评 ${this.plugin.favNum(it.comment)}` });
    if (it.type === "image") meta.createSpan({ text: " · 图文" });
    if (this.opts.done) side.createDiv({ cls: "vns-preview-done", text: "这篇已经生成过笔记了" });

    const actions = side.createDiv({ cls: "vns-preview-actions" });
    const playBtn = actions.createEl("button", { text: "播放视频" });
    playBtn.onclick = () => { this.close(); this.plugin.playVideoUrl(`https://www.douyin.com/video/${id}`); };
    if (this.opts.done) {
      const openBtn = actions.createEl("button", { cls: "mod-cta", text: "打开笔记" });
      openBtn.onclick = () => { this.close(); if (this.opts.onOpenNote) this.opts.onOpenNote(this.opts.done); };
    }
    const genBtn = actions.createEl("button", { cls: this.opts.done ? "" : "mod-cta", text: this.opts.done ? "重新生成" : "生成笔记" });
    genBtn.onclick = async () => {
      genBtn.disabled = true;
      genBtn.setText("已开始，进度看状态行…");
      try {
        if (this.opts.onGenerate) await this.opts.onGenerate();
        vnsNotice("生成任务已开始：进度会显示在底部状态栏", 5000);
        this.close();
      } catch (e) {
        genBtn.disabled = false;
        genBtn.setText("生成笔记");
        vnsNotice(`没能开始：${(e && e.message) || e}`, 8000);
      }
    };
    side.createDiv({ cls: "vns-preview-tip", text: "双击卡片可以直接生成；勾选多张可以批量生成。" });
  }

  onClose() { this.contentEl.empty(); }
}
