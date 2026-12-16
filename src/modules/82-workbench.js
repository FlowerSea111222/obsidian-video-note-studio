/* ============================ 工作台：左侧唯一的插件入口 ============================
 * 原来侧栏有「打开视频播放器」和「我的收藏」两个图标，知识库又只能从命令面板/帮助里找；
 * 现在合成一个入口：贴链接（播放 / 生成笔记）+ 我的收藏（抖音 / B站）+ 知识库 + 批量队列 + 概念词条。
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
    c.createEl("p", { cls: "vns-wb-sub", text: "贴链接 → 播放或生成笔记；收藏夹、知识库和队列也从这里进" });

    // ---- 贴链接 ----
    const linkCard = c.createDiv({ cls: "vns-wb-card vns-wb-link" });
    const lh = linkCard.createDiv({ cls: "vns-wb-card-head" });
    lh.createEl("span", { cls: "vns-wb-card-title", text: "贴链接" });
    lh.createEl("span", { cls: "vns-wb-card-hint", text: "抖音 / B站 / 公众号 / 网盘 / 本地文件路径" });
    const row = linkCard.createDiv({ cls: "vns-wb-row" });
    this.input = row.createEl("input", {
      cls: "vns-wb-input",
      attr: { type: "text", placeholder: "粘贴视频 / 网页 / 分享文案链接，或本地文件路径…（Enter 播放，Shift+Enter 生成笔记）", "aria-label": "粘贴链接" },
    });
    const playBtn = row.createEl("button", { cls: "vns-btn is-accent", text: "▶ 打开播放器", attr: { type: "button" } });
    const noteBtn = row.createEl("button", { cls: "vns-btn", text: "生成笔记", attr: { type: "button" } });
    const go = async (mode) => {
      const raw = String((this.input && this.input.value) || "").trim();
      if (!raw) {
        this.close();
        if (mode === "play") await this.plugin.openPlayer();
        else vnsNotice("先粘贴一个链接，或点「▶ 打开播放器」空开", 5000);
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

    // ---- 功能卡片 ----
    const grid = c.createDiv({ cls: "vns-wb-grid" });
    const mkCard = (iconName, title, desc, onClick) => {
      const card = grid.createEl("button", { cls: "vns-wb-card vns-wb-entry", attr: { type: "button" } });
      const ic = card.createSpan({ cls: "vns-wb-icon" });
      try { setIcon(ic, iconName); } catch (e) { /* ignore */ }
      const body = card.createDiv({ cls: "vns-wb-entry-body" });
      body.createSpan({ cls: "vns-wb-entry-title", text: title });
      body.createSpan({ cls: "vns-wb-entry-desc", text: desc });
      card.onclick = () => {
        try { this.close(); } catch (e) { /* ignore */ }
        try { onClick(); } catch (e) { vnsNotice(String((e && e.message) || e), 8000); }
      };
    };
    mkCard("bookmark", "我的收藏", "抖音 / B站收藏夹，按收藏夹选片生成笔记", () => this.plugin.openFavHub());
    mkCard("search", "知识库", "搜遍视频笔记与逐字稿；问模型综合回答并跳到视频时间点", () => this.plugin.openKb());
    mkCard("list-checks", "批量队列", "跨收藏夹统一队列：批量生成，限速、断点续跑", () => this.plugin.openQueue());
    mkCard("brain-circuit", "概念词条", "各笔记的关键概念汇总成词条笔记 + 概念索引", () => this.plugin.buildConceptNotes());

    const foot = c.createDiv({ cls: "vns-wb-foot" });
    const mkFoot = (text, fn) => {
      const b = foot.createEl("button", { cls: "vns-btn is-ghost", text, attr: { type: "button" } });
      b.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } fn(); };
      return b;
    };
    mkFoot("播放器", () => this.plugin.openPlayer());
    mkFoot("任务控制台", () => this.plugin.openConsole());
    mkFoot("失败清单", () => this.plugin.openFailures());
    mkFoot("全部功能", () => this.plugin.openHelp());
  }

  onClose() {
    this.contentEl.empty();
  }
}
