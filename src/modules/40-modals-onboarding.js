/* 上手/模板两类引导弹窗（从 src/main.js 拆出）
 * 只依赖 Modal/Notice 与 DEFAULT_PROMPT_*（调用时才求值），搬出来不改变任何行为。
 */

class VnsOnboardingModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    try { this.modalEl.addClass("vns-onb-modal"); } catch (e) { /* ignore */ }
    try { this.titleEl.setText("三步开始用"); } catch (e) { /* ignore */ }
    this.render();
    // 用户去配模型/登录后回到这页，状态自动跟着更新
    this._syncTimer = setInterval(() => {
      try {
        const hasModel = !!this.plugin.hasLlm();
        const hasLogin = !!this.plugin.hasDouyinLogin();
        if (hasModel !== this._shownModel || hasLogin !== this._shownLogin) this.render();
      } catch (e) { /* ignore */ }
    }, 1200);
  }

  render() {
    const c = this.contentEl;
    c.empty();
    const s = this.plugin.settings;
    const hasModel = !!this.plugin.hasLlm();
    const hasLogin = this.plugin.hasDouyinLogin();
    this._shownModel = hasModel;
    this._shownLogin = hasLogin;
    const modelLabel = s.magpieEnabled ? "magpie 路由" : String(s.llmModel || s.noteModel || "API").trim();
    c.createDiv({ cls: "vns-mset-lead", text: "只用做一次。做完这页就可以关掉——以后从左侧工作台图标或命令「常用 · 打开工作台（贴链接 / 收藏 / 知识库）」进入。" });
    const list = c.createDiv({ cls: "vns-onb-list" });
    const row = (done, title, desc, btn, fn) => {
      const r = list.createDiv({ cls: "vns-onb-row" + (done ? " is-done" : "") });
      r.createDiv({ cls: "vns-onb-tick", text: done ? "✓" : "" });
      const b = r.createDiv({ cls: "vns-onb-main" });
      b.createDiv({ cls: "vns-onb-title", text: title });
      b.createDiv({ cls: "vns-onb-desc", text: desc });
      if (btn) {
        const bt = b.createEl("button", { cls: "mod-cta vns-onb-btn", text: btn });
        bt.onclick = async () => {
          try { await fn(); } catch (e) { vnsNotice(String((e && e.message) || e), 8000); } finally { this.render(); }
        };
      }
    };
    row(hasModel, "① 填好模型", hasModel ? `已配置：${modelLabel}` : "随便填一个能用的地址+Key+模型名（DeepSeek / OpenAI / 本机都行）。填错会红字告诉你怎么改。", hasModel ? "改一下" : "去填模型", () => new VnsModelSetupModal(this.app, this.plugin, () => this.render()).open());
    row(hasLogin, "② 登录一次", hasLogin ? "已保存登录态，之后自动复用。" : "手机扫码，一次就行；过期了插件会提醒你重登。", hasLogin ? "重新登录" : "打开登录", async () => {
      const r = await this.plugin.probeDouyinCookies("https://www.douyin.com/user/self?from_tab_name=main", { relogin: hasLogin });
      if (r && r.ok) vnsNotice("抖音登录成功，登录态已保存", 4000);
    });
    row(false, "③ 试生成一条", "进收藏页挑一条视频，点「生成笔记」看笔记长什么样（15 秒到 2 分钟）。", "去挑一条", () => { this.close(); this.plugin.openFavGallery && this.plugin.openFavGallery(); });
    const foot = c.createDiv({ cls: "vns-mset-actions" });
    const close = foot.createEl("button", { text: "知道了" });
    close.onclick = () => this.close();
    const help = foot.createEl("button", { text: "遇到问题？" });
    help.onclick = () => { this.close(); new VnsHelpModal(this.app, this.plugin).open(); };
  }

  onClose() {
    if (this._syncTimer) { clearInterval(this._syncTimer); this._syncTimer = null; }
    this.contentEl.empty();
  }
}

class VnsTemplateModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    try { this.modalEl.addClass("vns-tpl-modal"); } catch (e) { /* ignore */ }
    try { this.titleEl.setText("笔记模板（提示词）"); } catch (e) { /* ignore */ }
    const s = this.plugin.settings;
    const c = this.contentEl;
    c.createDiv({ cls: "vns-mset-lead", text: "决定笔记长什么样：要哪几节、每节什么格式。留空就用内置模板；改坏了点「恢复内置」。" });
    const box = c.createDiv({ cls: "vns-tpl-box" });
    const mk = (key, label, def, ph) => {
      box.createDiv({ cls: "vns-mset-key-label", text: label });
      const t = box.createEl("textarea", { cls: "vns-tpl-area" });
      t.value = String(s[key] || "");
      t.placeholder = ph || ("留空 = 内置模板：\n" + def);
      t.rows = 10;
      const row = box.createDiv({ cls: "vns-mset-actions" });
      const reset = row.createEl("button", { text: "恢复内置" });
      reset.onclick = () => { t.value = ""; };
      return t;
    };
    const ta = mk("promptDeep", "视频笔记模板", DEFAULT_PROMPT_DEEP_TS);
    const tb = mk("promptDeepArticle", "文章 / 网页笔记模板", DEFAULT_PROMPT_DEEP_ARTICLE);

    const actions = c.createDiv({ cls: "vns-mset-actions" });
    const save = actions.createEl("button", { cls: "mod-cta", text: "保存" });
    save.onclick = async () => {
      s.promptDeep = String(ta.value || "").trim();
      s.promptDeepArticle = String(tb.value || "").trim();
      await this.plugin.saveSettings();
      vnsNotice("模板已保存，下次生成笔记生效", 5000);
      this.close();
    };
    const close = actions.createEl("button", { text: "取消" });
    close.onclick = () => this.close();
  }

  onClose() { this.contentEl.empty(); }
}
