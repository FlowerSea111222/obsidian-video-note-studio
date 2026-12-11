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
    this.render();
  }

  render() {
    const c = this.contentEl;
    c.empty();
    const s = this.plugin.settings;
    const hasModel = !!(String(s.llmEndpoint || "").trim() && String(s.llmModel || "").trim());
    const hasLogin = this.plugin.hasDouyinLogin();
    c.createEl("h2", { cls: "vns-help-title", text: "三步开始用" });
    c.createDiv({ cls: "vns-mset-lead", text: "只用做一次。做完这页就可以关掉——以后从左侧书签图标或命令「抖音收藏：打开选片界面」进入。" });
    const list = c.createDiv({ cls: "vns-onb-list" });
    const row = (done, title, desc, btn, fn) => {
      const r = list.createDiv({ cls: "vns-onb-row" + (done ? " is-done" : "") });
      r.createDiv({ cls: "vns-onb-tick", text: done ? "✓" : "" });
      const b = r.createDiv({ cls: "vns-onb-main" });
      b.createDiv({ cls: "vns-onb-title", text: title });
      b.createDiv({ cls: "vns-onb-desc", text: desc });
      if (btn) {
        const bt = b.createEl("button", { cls: "mod-cta vns-onb-btn", text: btn });
        bt.onclick = async () => { try { await fn(); } finally { this.render(); } };
      }
    };
    row(hasModel, "① 填好模型", hasModel ? `已配置：${s.llmModel}` : "随便填一个能用的地址+Key+模型名（DeepSeek / OpenAI / 本机都行）。填错会红字告诉你怎么改。", hasModel ? "改一下" : "去填模型", () => new VnsModelSetupModal(this.app, this.plugin).open());
    row(hasLogin, "② 登录一次", hasLogin ? "已保存登录态，之后自动复用。" : "手机扫码，一次就行；过期了插件会提醒你重登。", hasLogin ? "重新登录" : "打开登录", () => this.plugin.openFavGallery && this.plugin.openFavGallery({ relogin: true }));
    row(false, "③ 试生成一条", "进收藏页挑一条视频，点「生成」看笔记长什么样（15 秒到 2 分钟）。", "去挑一条", () => { this.close(); this.plugin.openFavGallery && this.plugin.openFavGallery(); });
    const foot = c.createDiv({ cls: "vns-mset-actions" });
    const close = foot.createEl("button", { text: "知道了" });
    close.onclick = () => this.close();
    const help = foot.createEl("button", { text: "遇到问题？" });
    help.onclick = () => { this.close(); new VnsHelpModal(this.app, this.plugin).open(); };
  }

  onClose() { this.contentEl.empty(); }
}

class VnsTemplateModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    try { this.modalEl.addClass("vns-tpl-modal"); } catch (e) { /* ignore */ }
    const s = this.plugin.settings;
    const c = this.contentEl;
    c.createEl("h2", { cls: "vns-help-title", text: "笔记模板（提示词）" });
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
      new Notice("模板已保存，下次生成笔记生效", 5000);
      this.close();
    };
    const close = actions.createEl("button", { text: "取消" });
    close.onclick = () => this.close();
  }

  onClose() { this.contentEl.empty(); }
}
