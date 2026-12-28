/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型）：模型调用（问答 / 测通 / 用量统计）。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsModelDomain = {
  // ── askAboutVideo ──
  async askAboutVideo(presetQuestion) {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    const view = leaf && leaf.view instanceof VideoPlayerView ? leaf.view : null;
    const link = view && view.link;
    if (!link) { vnsNotice("先打开视频播放器并加载一个视频", 5000); return; }
    if (!this.hasLlm()) { vnsNotice("先配置模型（设置 → 模型 API）", 6000); return; }

    const go = async (q) => {
      if (!q) return;
      this.setStatus && this.setStatus("正在就视频提问…");
      vnsNotice("正在读逐字稿并回答…", 3000);
      try {
        const data = await this.loadPanelData(link);
        const rows = (data && data.transcript) || [];
        let material = rows.map(([t, s]) => `[${fmtTime(t)}] ${s}`).join("\n");
        if (!material) {
          const bound = this.lookupNote(link.url);
          const f = bound ? this.app.vault.getAbstractFileByPath(bound) : null;
          if (f instanceof TFile) material = (await this.app.vault.cachedRead(f)).slice(0, 24000);
        }
        if (!material) { vnsNotice("这个视频还没有逐字稿：先生成笔记（会顺带存逐字稿）", 8000); return; }
        // ⑥ 长逐字稿只挑和问题相关的段：按问题里的词给每行打分，带上前后各一行上下文
        if (rows.length && material.length > 9000) {
          material = pickRelevantTranscript(rows, q);
          if (!material) material = rows.map(([t, s]) => `[${fmtTime(t)}] ${s}`).join("\n").slice(0, 26000);
        }
        // ④ 稳定内容（逐字稿）放前面、问题放最后：同一视频连续提问时前缀一致，服务商的自动前缀缓存能命中
        const ans = await chat(this.settings, [
          { role: "system", content: SYSTEM_ASK },
          { role: "user", content: `标题：${link.title || link.id}\n\n逐字稿：\n${material.slice(0, 26000)}` },
          { role: "user", content: `问题：${q}` },
        ], { model: this.settings.noteModel, maxTokens: 2000, temperature: 0.2, tag: "视频提问" });
        const text = String(ans || "").trim() || "（模型没有返回内容）";
        await this.showAnswer(link, q, text);
      } catch (e) {
        vnsNotice(`提问失败：${(e && e.message) || e}`, 9000);
      }
    };

    if (presetQuestion) return go(presetQuestion);
    new UrlModal(this.app, (q) => go(q), "", `就「${String(link.title || link.id).slice(0, 20)}」提问`, "提问").open();
  },

  // ── showAnswer ──
  async showAnswer(link, question, answer) {
    const modal = new Modal(this.app);
    modal.titleEl.setText("视频问答");
    const c = modal.contentEl;
    c.createEl("h3", { text: question });
    const body = c.createDiv({ cls: "vns-doc-body" });
    await MarkdownRenderer.render(this.app, answer, body, "", this);
    const row = c.createDiv({ cls: "vns-doc-row" });
    const b1 = row.createEl("button", { cls: "vns-btn mod-cta", text: "插入到笔记" });
    b1.onclick = async () => {
      try {
        await this.insertIntoActiveNote(`### 问：${question}\n\n${answer}\n`, link);
        vnsNotice("已插入笔记", 4000);
        modal.close();
      } catch (e) { vnsNotice(`插入失败：${(e && e.message) || e}`, 6000); }
    };
    const b2 = row.createEl("button", { cls: "vns-btn", text: "关闭" });
    b2.onclick = () => modal.close();
    modal.open();
  },

  // ── ensureModel ──
  ensureModel() {
    if (this.hasLlm()) return Promise.resolve(true);
    return new Promise((resolve) => {
      new VnsModelSetupModal(this.app, this, (ok) => resolve(!!ok)).open();
    });
  },

  // ── stampNoteCost ──
  async stampNoteCost(filePath, startedAt, tokBefore) {
    try {
      const secs = Math.max(0, Math.round((Date.now() - (startedAt || Date.now())) / 1000));
      if (!filePath || secs < 3) return;
      const af = this.app.vault.getAbstractFileByPath(normalizePath(filePath));
      if (!(af instanceof TFile)) return;
      const data = await this.app.vault.read(af);
      if (data.includes("本次生成")) return;   // 重新生成时不重复写
      let used = 0;
      let hitPct = -1;
      const tot = (this.settings.tokenUsage || {}).total || {};
      if (tokBefore) {
        const now = (Number(tot.input || 0) + Number(tot.output || 0));
        const before = (Number(tokBefore.input || 0) + Number(tokBefore.output || 0));
        used = Math.max(0, now - before);
        const inpNow = Number(tot.input || 0) - Number(tokBefore.input || 0);
        const cachedNow = Number(tot.cached || 0) - Number(tokBefore.cached || 0);
        if (inpNow > 0) hitPct = Math.round((Math.max(0, cachedNow) / inpNow) * 100);
      }
      const mins = Math.floor(secs / 60);
      const dur = mins ? `${mins} 分 ${secs % 60} 秒` : `${secs} 秒`;
      const tok = used > 0 ? ` · 约 ${used.toLocaleString()} token` : "";
      // 缓存命中率写进成本行（1.8.1）：用户能直接看到「提示词缓存有没有生效」
      const cache = hitPct >= 0 ? ` · 缓存命中 ${hitPct}%` : "";
      const line = `> [!vns-summary]- 本次生成：用时 ${dur}${tok}${cache}｜想重来：在播放器里再点一次「生成笔记」`;
      // 放在正文最底部：顶部只留模板产出，成本信息当脚注看（用户 2026-12-12 要求）
      const lines = data.split("\n");
      while (lines.length && String(lines[lines.length - 1]).trim() === "") lines.pop();
      lines.push("", line, "");
      await this.app.vault.modify(af, lines.join("\n"));
    } catch (e) { console.debug("[vns] 写成本行失败", e && e.message); }
  },

  // ── progressReporter ──
  progressReporter(opts) {
    const fn = opts && opts.onProgress;
    return (ev) => { try { if (typeof fn === "function") fn(ev); } catch (e) { /* ignore */ } };
  },

  // ── fetchMagpieModels ──
  async fetchMagpieModels() {
    const base = (this.settings.magpieBaseUrl || "http://127.0.0.1:3425/v1").replace(/\/+$/, "");
    const res = await requestUrlTimeout({ url: `${base}/models`, method: "GET", throw: false }, 10000);
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    const data = res.json || JSON.parse(res.text || "{}");
    return (data.data || []).map((m) => m.id).filter(Boolean).sort();
  },
};
