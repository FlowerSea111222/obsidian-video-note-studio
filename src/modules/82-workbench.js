/* ============================ 工作台：左侧唯一的插件入口 ============================
 * 原来侧栏有「打开视频播放器」和「我的收藏」两个图标，知识库又只能从命令面板/帮助里找；
 * 现在合成一个入口：贴链接（播放 / 生成笔记）+ 我的收藏（抖音 / B站）+ 知识库 + 批量队列 + 概念词条。
 *
 * 界面（1.9.23 起按 Obsidian 设置页的观感重做）：
 *   贴链接卡片（原生输入框 + 播放 / 生成笔记两个按钮 + 快捷键提示）
 *   → 功能列表（每行整行可点：图标 / 名称 / 说明 / 箭头，行本身是 <button>，键盘可达）
 *   → 底部一排次要入口（播放器 / 任务控制台 / 失败清单 / 全部功能）
 * 样式在 src/styles.css「工作台」一节；图标一律 lucide（setCtlIcon），不拿字符当图标。
 * ========================================================================== */

class VnsWorkbenchModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    try { this.modalEl.addClass("vns-wb-modal"); } catch (e) { /* ignore */ }
    try { this.titleEl.setText("Video Note Studio"); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-wb");
    c.createDiv({ cls: "vns-wb-sub", text: "贴链接 → 播放或生成笔记；收藏夹、知识库和队列也从这里进" });

    // ---- 贴链接 ----
    const linkCard = c.createDiv({ cls: "vns-wb-card vns-wb-link" });
    const head = linkCard.createDiv({ cls: "vns-wb-head" });
    const headIcon = head.createSpan({ cls: "vns-wb-icon", attr: { "aria-hidden": "true" } });
    setCtlIcon(headIcon, "link");
    const headText = head.createDiv({ cls: "vns-wb-head-text" });
    headText.createDiv({ cls: "vns-wb-title", text: "贴链接" });
    headText.createDiv({ cls: "vns-wb-hint", text: "抖音 / B站 / 公众号 / 网盘 / 本地文件路径" });

    const row = linkCard.createDiv({ cls: "vns-wb-row" });
    this.input = row.createEl("input", {
      cls: "vns-wb-input",
      attr: { type: "text", placeholder: "粘贴视频 / 网页 / 分享文案链接，或本地文件路径…", "aria-label": "粘贴链接" },
    });
    // 两个按钮绑成一组：窄窗口下一起换行，不会出现「播放」留在输入框旁、「生成笔记」孤零零掉到下一行
    const actions = row.createDiv({ cls: "vns-wb-actions" });
    const playBtn = vnsButton(actions, "播放", "is-accent", "play");
    const noteBtn = vnsButton(actions, "生成笔记", "", "file-plus");
    playBtn.setAttr("type", "button");
    noteBtn.setAttr("type", "button");
    const go = async (mode) => {
      const raw = String((this.input && this.input.value) || "").trim();
      if (!raw) {
        this.close();
        if (mode === "play") await this.plugin.openPlayer();
        else vnsNotice("先粘贴一个链接，再点「生成笔记」", 5000);
        return;
      }
      this.close();
      if (mode === "play") {
        let link = null;
        try { link = detectLink(raw); } catch (e) { link = null; }
        const url = link && link.kind === "file" ? raw : (extractUrl(raw) || raw);
        await this.plugin.playVideoUrl(url);
      } else {
        try { await this.plugin.importLinkAuto(raw); }
        catch (e) { vnsNotice("生成失败：" + ((e && e.message) || e), 9000); }
      }
    };
    playBtn.onclick = () => { go("play").catch((e) => vnsNotice(String((e && e.message) || e), 8000)); };
    noteBtn.onclick = () => { go("note").catch((e) => vnsNotice(String((e && e.message) || e), 8000)); };
    this.input.addEventListener("keydown", (ev) => {
      if (ev.isComposing) return;
      if (ev.key === "Enter") {
        ev.preventDefault();
        if (ev.shiftKey) noteBtn.click();
        else playBtn.click();
      }
    });

    // 快捷键提示：占位符里放不下（会被截断），单独一行，用原生 <kbd>
    const keys = linkCard.createDiv({ cls: "vns-wb-keys" });
    keys.createEl("kbd", { text: "Enter" });
    keys.createSpan({ text: "播放" });
    keys.createSpan({ cls: "vns-wb-keys-sep", text: "·" });
    keys.createEl("kbd", { text: "Shift" });
    keys.createSpan({ text: "+" });
    keys.createEl("kbd", { text: "Enter" });
    keys.createSpan({ text: "生成笔记" });

    // ---- 功能列表：整行可点 ----
    const list = c.createDiv({ cls: "vns-wb-list" });
    const mkEntry = (iconName, title, desc, onClick) => {
      const item = list.createEl("button", { cls: "vns-wb-entry", attr: { type: "button" } });
      const ic = item.createSpan({ cls: "vns-wb-icon", attr: { "aria-hidden": "true" } });
      setCtlIcon(ic, iconName);
      const body = item.createSpan({ cls: "vns-wb-entry-body" });
      body.createSpan({ cls: "vns-wb-entry-title", text: title });
      body.createSpan({ cls: "vns-wb-entry-desc", text: desc });
      const chev = item.createSpan({ cls: "vns-wb-entry-chevron", attr: { "aria-hidden": "true" } });
      setCtlIcon(chev, "chevron-right");
      item.onclick = () => {
        try { this.close(); } catch (e) { /* ignore */ }
        try { onClick(); } catch (e) { vnsNotice(String((e && e.message) || e), 8000); }
      };
    };
    mkEntry("bookmark", "我的收藏", "抖音 / B站收藏夹，按收藏夹选片生成笔记", () => this.plugin.openFavHub());
    mkEntry("search", "知识库", "搜遍视频笔记与逐字稿；问模型综合回答并跳到视频时间点", () => this.plugin.openKb());
    mkEntry("list-checks", "批量队列", "跨收藏夹统一队列：批量生成，限速、断点续跑", () => this.plugin.openQueue());
    mkEntry("brain-circuit", "概念词条", "各笔记的关键概念汇总成词条笔记 + 概念索引", () => this.plugin.buildConceptNotes());

    // ---- 次要入口 ----
    const foot = c.createDiv({ cls: "vns-wb-foot" });
    const mkFoot = (text, iconName, fn) => {
      const b = vnsButton(foot, text, "is-ghost", iconName);
      b.setAttr("type", "button");
      b.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } fn(); };
      return b;
    };
    mkFoot("播放器", "tv", () => this.plugin.openPlayer());
    mkFoot("任务控制台", "terminal", () => this.plugin.openConsole());
    mkFoot("失败清单", "triangle-alert", () => this.plugin.openFailures());
    mkFoot("全部功能", "ellipsis", () => this.plugin.openHelp());

    // 打开就能直接粘贴
    try { this.input.focus(); } catch (e) { /* ignore */ }
  }

  onClose() {
    this.contentEl.empty();
  }
}
