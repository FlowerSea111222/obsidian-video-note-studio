/* 收藏弹窗：FavHubModal / WebFavModal / YouTubeFavModal / BiliFavModal（从 70-player-favs.js 拆出） */

class FavHubModal extends Modal {
  constructor(app, plugin, platform) {
    super(app);
    this.plugin = plugin;
    this.platform = platform || "douyin";
  }

  onOpen() {
    try { this.titleEl.setText("我的收藏"); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-fav-hub");
    try { if (this.modalEl) this.modalEl.classList.add("vns-fav-hub-modal"); } catch (e) { /* ignore */ }
    c.createEl("p", { cls: "vns-fav-hub-desc", text: "挑一个平台，选片播放 / 生成笔记。" });
    const tabs = c.createDiv({ cls: "vns-fav-hub-tabs" });
    const mkTab = (id, label, desc, iconName) => {
      const btn = tabs.createEl("button", { cls: "vns-fav-hub-tab" });
      setIcon(btn, iconName || (id === "bili" ? "tv" : "music"));
      btn.createSpan({ text: label });
      setVnsTooltip(btn, desc);
      btn.onclick = () => this.switchTo(id);
    };
    mkTab("douyin", "抖音收藏", "抖音收藏夹：选片播放 / 生成笔记", "music");
    mkTab("bili", "B站收藏", "B站收藏夹：选片播放 / 生成笔记", "tv");
    mkTab("youtube", "YouTube", "YouTube：粘贴视频链接选片播放 / 生成笔记", "youtube");
    mkTab("tiktok", "TikTok", "TikTok：粘贴视频链接选片播放 / 生成笔记", "clapperboard");
    c.createDiv({ cls: "vns-fav-hub-tip", text: "选一个平台进入对应收藏夹；各平台的选片互不影响" });
  }

  switchTo(platform) {
    this.plugin._favHubPlatform = platform;
    try { this.close(); } catch (e) { /* ignore */ }
    if (platform === "bili") this.plugin.openBiliFav();
    else if (platform === "youtube") this.plugin.openYouTubeFav();
    else if (platform === "tiktok") this.plugin.openWebFav("tiktok");
    else this.plugin.openFavGallery();
  }
}

/**
 * YouTube / TikTok「收藏」：这两个平台没有收藏夹列表接口，
 * 所以这里是一个链接选片弹窗：粘贴视频链接（每行一个 / 整段分享文案 / 短链）→ 解析标题 → 播放或批量生成笔记。
 */
class WebFavModal extends Modal {
  constructor(app, plugin, platform) {
    super(app);
    this.plugin = plugin;
    this.platform = platform === "tiktok" ? "tiktok" : "youtube";
    this.items = [];
    this.selected = new Set();
    this.busy = false;
    this._closed = false;
  }

  label() { return this.platform === "tiktok" ? "TikTok" : "YouTube"; }
  loginUrl() { return this.platform === "tiktok" ? "https://www.tiktok.com/" : "https://www.youtube.com/"; }

  onOpen() {
    try { this.modalEl.addClass("vns-webfav-modal"); } catch (e) { /* ignore */ }
    try { this.titleEl.setText(`${this.label()} 收藏`); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-webfav");
    c.createEl("p", {
      cls: "vns-webfav-desc",
      text: `${this.label()} 没有收藏夹列表接口：把视频链接粘进来（每行一个，支持整段分享文案和短链），选片播放或批量生成笔记。`,
    });
    this.loginEl = c.createDiv({ cls: "vns-webfav-login" });
    this.renderLogin();
    this.inputEl = c.createEl("textarea", {
      cls: "vns-webfav-input",
      attr: { placeholder: "每行一个视频链接，或直接粘贴整段分享文案（支持短链）", rows: "4" },
    });
    const bar = c.createDiv({ cls: "vns-webfav-bar" });
    const pasteBtn = bar.createEl("button", { cls: "vns-btn", text: "从剪贴板粘贴", attr: { type: "button" } });
    pasteBtn.onclick = async () => {
      try {
        const t = await navigator.clipboard.readText();
        if (!t) { vnsNotice("剪贴板是空的"); return; }
        this.inputEl.value = this.inputEl.value ? `${this.inputEl.value}\n${t}` : t;
        this.parseInput();
      } catch (e) { vnsNotice(`读不到剪贴板：${(e && e.message) || e}`); }
    };
    const parseBtn = bar.createEl("button", { cls: "vns-btn is-accent", text: "解析链接", attr: { type: "button" } });
    parseBtn.onclick = () => this.parseInput();
    this.listEl = c.createDiv({ cls: "vns-webfav-list" });
    this.statusEl = c.createDiv({ cls: "vns-webfav-status", text: "粘贴链接后点「解析链接」" });
    const foot = c.createDiv({ cls: "vns-webfav-foot" });
    this.playBtn = foot.createEl("button", { cls: "vns-btn", text: "播放选中", attr: { type: "button" } });
    this.playBtn.onclick = () => this.playSelected();
    this.genBtn = foot.createEl("button", { cls: "vns-btn is-accent", text: "生成笔记", attr: { type: "button" } });
    this.genBtn.onclick = () => this.generateSelected();
    const closeBtn = foot.createEl("button", { cls: "vns-btn is-ghost", text: "关闭", attr: { type: "button" } });
    closeBtn.onclick = () => this.close();
    this.updateButtons();
  }

  onClose() {
    this._closed = true;
    this.contentEl.empty();
  }

  setStatus(t) { if (this.statusEl) this.statusEl.setText(String(t || "")); }

  async renderLogin() {
    const el = this.loginEl;
    if (!el) return;
    el.empty();
    let ok = false;
    try { ok = await this.plugin.isWebPlatformLoggedIn(this.platform); } catch (e) { ok = false; }
    if (this._closed) return;
    el.createSpan({
      cls: "vns-webfav-login-state" + (ok ? " is-on" : ""),
      text: ok ? `已登录 ${this.label()}` : `未登录 ${this.label()}（部分视频/字幕需要登录）`,
    });
    const loginBtn = el.createEl("button", { cls: "vns-btn", text: ok ? "重新登录" : "打开登录页", attr: { type: "button" } });
    loginBtn.onclick = () => {
      try {
        new WebSiteLoginModal(this.app, this.plugin, {
          platform: this.platform, loginUrl: this.loginUrl(), onDone: () => this.renderLogin(),
        }).open();
      } catch (e) { vnsNotice(`打开登录页失败：${(e && e.message) || e}`); }
    };
    const clearBtn = el.createEl("button", { cls: "vns-btn is-ghost", text: "清空登录", attr: { type: "button" } });
    clearBtn.onclick = async () => {
      try { await this.plugin.clearWebPlatformLogin(this.platform); vnsNotice(`已清除 ${this.label()} 登录`); this.renderLogin(); }
      catch (e) { vnsNotice(`清除失败：${(e && e.message) || e}`); }
    };
  }

  parseInput() {
    const text = String((this.inputEl && this.inputEl.value) || "");
    const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const links = webFavLinksFromText(text, this.platform);
    this.items = links.map((l) => ({
      ...l,
      key: canonicalUrl(l.url) || l.url,
      title: "", author: "", status: "", bad: false, link: null,
    }));
    this.selected = new Set(this.items.map((it) => it.key));
    this.renderList();
    if (!this.items.length) {
      this.setStatus(`没解析到 ${this.label()} 链接（只支持 ${this.label()} 视频链接 / 短链，其它平台会被忽略）`);
      this.updateButtons();
      return;
    }
    this.setStatus(`解析到 ${this.items.length} 个${this.label()}视频${lines.length > this.items.length ? `（忽略 ${lines.length - this.items.length} 行其它内容）` : ""}，正在获取标题…`);
    this.fetchTitles().catch(() => {});
  }

  async fetchTitles() {
    const list = this.items.slice();
    let i = 0;
    const worker = async () => {
      while (i < list.length && !this._closed) {
        const it = list[i];
        i += 1;
        try {
          let link = it.link;
          if (!link) {
            link = it.kind === "short" ? await this.plugin.resolveShortLink(it.url) : { kind: it.kind, id: it.id, url: it.url };
            it.link = link;
          }
          if (link.kind !== this.platform) { it.bad = true; it.title = `不是 ${this.label()} 视频`; }
          else {
            const meta = await this.plugin.fetchMeta(link).catch(() => null);
            it.title = (meta && meta.title) || it.url;
            it.author = (meta && meta.author) || "";
          }
        } catch (e) {
          it.title = it.url;
        }
        if (this._closed) return;
        this.renderList();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (!this._closed) {
      this.setStatus(`共 ${this.items.length} 个${this.label()}视频：勾选后播放或生成笔记`);
      this.updateButtons();
    }
  }

  renderList() {
    const box = this.listEl;
    if (!box) return;
    box.empty();
    for (const it of this.items) {
      const row = box.createDiv({ cls: "vns-webfav-row" + (it.bad ? " is-bad" : "") });
      const cbWrap = row.createEl("label", { cls: "vns-fav-check" });
      const cb = cbWrap.createEl("input", { cls: "vns-webfav-check", attr: { type: "checkbox" } });
      cb.checked = this.selected.has(it.key);
      cbWrap.toggleClass("is-enabled", cb.checked);
      cb.onchange = () => { if (cb.checked) this.selected.add(it.key); else this.selected.delete(it.key); cbWrap.toggleClass("is-enabled", cb.checked); this.updateButtons(); };
      const main = row.createDiv({ cls: "vns-webfav-main" });
      main.createDiv({ cls: "vns-webfav-title", text: it.title || it.url });
      const sub = main.createDiv({ cls: "vns-webfav-sub" });
      if (it.author) sub.createSpan({ text: `@${it.author} · ` });
      sub.createSpan({ text: it.url.length > 72 ? `${it.url.slice(0, 72)}…` : it.url });
      if (it.status) row.createSpan({ cls: "vns-webfav-state", text: it.status });
      const play = row.createEl("button", { cls: "vns-btn", text: "播放", attr: { type: "button" } });
      play.onclick = () => this.playItem(it);
    }
    this.updateButtons();
  }

  updateButtons() {
    const n = this.selected.size;
    if (this.playBtn) { this.playBtn.disabled = this.busy || !n; this.playBtn.textContent = n ? `播放选中（${n}）` : "播放选中"; }
    if (this.genBtn) { this.genBtn.disabled = this.busy || !n; this.genBtn.textContent = this.busy ? "生成中…" : (n ? `生成笔记（${n} 条）` : "生成笔记"); }
  }

  async playItem(it) {
    if (this.busy) return;
    try {
      let link = it.link;
      let url = it.url;
      if (!link) { link = it.kind === "short" ? await this.plugin.resolveShortLink(url) : { kind: it.kind, id: it.id, url }; url = link.url || url; it.link = link; }
      if (link.kind !== this.platform) { vnsNotice(`不是 ${this.label()} 视频链接`); return; }
      this.close();
      await this.plugin.playVideoUrl(url);
    } catch (e) { vnsNotice(`播放失败：${(e && e.message) || e}`, 8000); }
  }

  async playSelected() {
    const it = this.items.find((x) => this.selected.has(x.key) && !x.bad);
    if (it) await this.playItem(it);
  }

  async generateSelected() {
    if (this.busy) return;
    const list = this.items.filter((it) => this.selected.has(it.key) && !it.bad);
    if (!list.length) { vnsNotice("先勾选要生成笔记的视频"); return; }
    this.busy = true;
    this.updateButtons();
    let ok = 0;
    let fail = 0;
    let done = 0;
    for (const it of list) {
      if (this._closed) break;
      it.status = "处理中…";
      this.renderList();
      this.setStatus(`正在生成 ${done + 1}/${list.length}：${it.title || it.url}`);
      try {
        let link = it.link;
        let url = it.url;
        if (!link) { link = it.kind === "short" ? await this.plugin.resolveShortLink(url) : { kind: it.kind, id: it.id, url }; url = link.url || url; it.link = link; }
        if (link.kind !== this.platform) throw new Error(`不是 ${this.label()} 视频链接`);
        await this.plugin.importLinkAuto(url);
        it.status = "完成";
        ok += 1;
      } catch (e) {
        it.status = `失败：${String((e && e.message) || e).slice(0, 40)}`;
        fail += 1;
      }
      done += 1;
      if (!this._closed) {
        this.renderList();
        this.setStatus(`已处理 ${done}/${list.length}：成功 ${ok}${fail ? `，失败 ${fail}` : ""}`);
      }
    }
    this.busy = false;
    if (!this._closed) {
      this.updateButtons();
      this.setStatus(`生成完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ""}`);
    } else if (ok || fail) {
      vnsNotice(`生成完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ""}`, 8000);
    }
  }
}

/**
 * YouTube 收藏（1.11.8）：界面同 B站收藏 / 抖音收藏 的卡片墙。
 * 来源：赞过的视频（LL，需登录）/ 任意播放列表链接或 ID；支持选片播放、勾选批量生成笔记。
 */
class YouTubeFavModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.items = [];
    this.selected = new Set();
    this.done = {};
    this.query = "";
    this.sortBy = "default";
    this.sourceKind = "liked";
    this.listId = "LL";
    this.sourceTitle = "";
    this.total = 0;
    this.busy = false;
    this.busyGen = false;
    this.cancelled = false;
    this.loading = false;
    this._closed = false;
  }

  async onOpen() {
    this.modalEl.addClass("vns-bili-modal");
    this.contentEl.addClass("vns-fav-view");
    this.contentEl.addClass("vns-bili-content");
    // 标题交给原生 Modal.titleEl（.modal-title），不再自建 h3
    try { this.titleEl.setText("YouTube 收藏"); } catch (e) { /* ignore */ }

    const head = this.contentEl.createDiv({ cls: "vns-fav-head" });
    this.countEl = head.createSpan({ cls: "vns-fav-count", text: "载入中…" });
    const hubBtn = head.createEl("button", { cls: "clickable-icon vns-fav-switch", attr: { "aria-label": "切换平台" } });
    setIcon(hubBtn, "arrow-right-left");
    hubBtn.createSpan({ text: "我的收藏" });
    setVnsTooltip(hubBtn, "切换平台");
    hubBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openFavHub("youtube"); };

    const tools = head.createDiv({ cls: "vns-fav-tools" });
    this.sourceSel = tools.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.sourceSel.createEl("option", { text: "赞过的视频", attr: { value: "liked" } });
    this.sourceSel.createEl("option", { text: "播放列表…", attr: { value: "playlist" } });
    this.sourceSel.value = "liked";
    this.sourceSel.onchange = () => {
      const v = String(this.sourceSel.value || "liked");
      if (v === "playlist") { try { this.listInput.focus(); } catch (e) { /* ignore */ } return; }
      this.loadLiked();
    };
    this.listInput = tools.createEl("input", {
      cls: "vns-ytfav-input",
      attr: { type: "text", placeholder: "播放列表链接或 ID（PL…）" },
    });
    this.listInput.addEventListener("keydown", (ev) => {
      if (ev.isComposing) return;
      if (ev.key === "Enter") { ev.preventDefault(); this.loadFromInput(); }
    });
    this.loadBtn = tools.createEl("button", { text: "加载", attr: { type: "button" } });
    this.loadBtn.onclick = () => this.loadFromInput();
    this.genBtn = tools.createEl("button", { text: "生成笔记", cls: "mod-cta", attr: { type: "button" } });
    this.genBtn.onclick = () => {
      if (this.busyGen) { this.cancelled = true; return; }
      this.generateSelected();
    };

    const bar = this.contentEl.createDiv({ cls: "vns-fav-bar" });
    this.searchEl = bar.createEl("input", {
      cls: "vns-fav-search",
      attr: { type: "search", placeholder: "搜索标题 / 作者…" },
    });
    let searchTimer = 0;
    this.searchEl.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { this.query = String(this.searchEl.value || "").trim().toLowerCase(); this.renderGrid(); }, 120);
    };
    this.sortSel = bar.createEl("select", { cls: "dropdown" });
    for (const [v, label] of [["default", "按播放列表顺序"], ["dur", "按时长"], ["views", "按播放量"], ["title", "按标题"]]) {
      this.sortSel.createEl("option", { text: label, attr: { value: v } });
    }
    this.sortSel.onchange = () => { this.sortBy = String(this.sortSel.value || "default"); this.renderGrid(); };
    this.reloadBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "刷新列表" } });
    setIcon(this.reloadBtn, "refresh-cw");
    setVnsTooltip(this.reloadBtn, "刷新列表");
    this.reloadBtn.onclick = () => { this.loadSource(true); };
    this.loginBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "YouTube 登录" } });
    setIcon(this.loginBtn, "log-in");
    setVnsTooltip(this.loginBtn, "YouTube 登录（Cookie 只存在插件自己的分区）");
    this.loginBtn.onclick = () => this.openLogin();
    this.linkBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "粘贴视频链接" } });
    setIcon(this.linkBtn, "link");
    setVnsTooltip(this.linkBtn, "粘贴 YouTube 视频链接选片");
    this.linkBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openWebFav("youtube"); };

    this.gridEl = this.contentEl.createDiv({ cls: "vns-fav-grid vns-bili-grid" });
    const foot = this.contentEl.createDiv({ cls: "vns-fav-foot" });
    this.statusEl = foot.createSpan({ cls: "vns-fav-status", text: "…", attr: { role: "status", "aria-live": "polite" } });
    this.selAllBtn = foot.createEl("button", { text: "全选未生成" });
    this.selAllBtn.onclick = () => { for (const it of this.visibleItems()) if (!this.done[it.id]) this.selected.add(it.id); this.renderGrid(); };
    this.clearSelBtn = foot.createEl("button", { text: "清空" });
    this.clearSelBtn.onclick = () => { this.selected.clear(); this.renderGrid(); };

    const last = this.plugin._ytFavLast;
    if (last && Array.isArray(last.items) && last.items.length && this.opts.restore !== false) {
      this.items = last.items;
      this.total = last.total || last.items.length;
      this.sourceTitle = last.title || "";
      this.sourceKind = last.sourceKind || "liked";
      this.listId = last.listId || "LL";
      this.sourceSel.value = this.sourceKind;
      if (this.sourceKind === "playlist") this.listInput.value = this.listId;
      this.refreshDone();
      this.renderGrid();
      this.setStatus(`上次的「${this.sourceTitle}」：${this.items.length} 条（点刷新可重新读取）`);
      return;
    }
    if (this.opts.listId) {
      this.listId = String(this.opts.listId);
      this.sourceKind = this.listId === "LL" ? "liked" : "playlist";
      this.sourceSel.value = this.sourceKind;
      if (this.sourceKind === "playlist") this.listInput.value = this.listId;
      await this.loadSource();
      return;
    }
    const logged = await this.plugin.isWebPlatformLoggedIn("youtube").catch(() => false);
    if (this._closed) return;
    if (logged) await this.loadLiked();
    else { this.setStatus("先登录 YouTube 读取「赞过的视频」，或粘贴播放列表链接后点「加载」"); this.renderGrid(); this.updateSelInfo(); }
  }

  onClose() { this._closed = true; this.cancelled = true; this.contentEl.empty(); }

  setStatus(t) { if (this.statusEl) this.statusEl.setText(String(t || "")); }

  refreshDone() {
    const done = {};
    for (const it of this.items) {
      const p = this.plugin.lookupNote ? this.plugin.lookupNote(it.url) : "";
      if (p) done[it.id] = { p };
    }
    this.done = done;
    for (const it of this.items) if (done[it.id]) this.selected.delete(it.id);
  }

  visibleItems() {
    let list = this.items.slice();
    if (this.query) list = list.filter((it) => `${it.title} ${it.author}`.toLowerCase().includes(this.query));
    if (this.sortBy === "dur") list.sort((a, b) => (a.dur || 0) - (b.dur || 0));
    else if (this.sortBy === "views") list.sort((a, b) => (b.views || 0) - (a.views || 0));
    else if (this.sortBy === "title") list.sort((a, b) => String(a.title).localeCompare(String(b.title), "zh"));
    return list;
  }

  updateSelInfo() {
    const n = this.selected.size;
    if (this.countEl) {
      this.countEl.setText(`${this.sourceTitle ? `${this.sourceTitle} · ` : ""}${this.items.length}${this.total > this.items.length ? ` / 共 ${this.total}` : ""} 条`);
    }
    if (this.genBtn) {
      this.genBtn.disabled = this.busyGen || !n;
      this.genBtn.textContent = this.busyGen ? (this.cancelled ? "正在停止…" : "停止生成") : (n ? `生成笔记（${n} 条）` : "生成笔记");
    }
  }

  openLogin() {
    try {
      new WebSiteLoginModal(this.app, this.plugin, {
        platform: "youtube", loginUrl: "https://www.youtube.com/",
        onDone: () => { if (this.sourceKind === "liked") this.loadLiked(true); },
      }).open();
    } catch (e) { vnsNotice(`打开登录页失败：${(e && e.message) || e}`); }
  }

  async loadLiked(force) {
    this.sourceKind = "liked";
    this.listId = "LL";
    if (this.sourceSel) this.sourceSel.value = "liked";
    return this.loadSource(force);
  }

  loadFromInput() {
    const raw = String((this.listInput && this.listInput.value) || "").trim();
    const id = youtubePlaylistFromText(raw);
    if (!id) { vnsNotice("没认出播放列表：粘贴 youtube.com/playlist?list=… 链接，或直接填 PL… 列表 ID", 7000); return; }
    if (id === "LL") { this.loadLiked(true); return; }
    this.sourceKind = "playlist";
    this.listId = id;
    if (this.sourceSel) this.sourceSel.value = "playlist";
    if (this.listInput) this.listInput.value = id;
    this.loadSource(true);
  }

  async loadSource(force) {
    if (this.loading) return;
    this.loading = true;
    this.setStatus(this.sourceKind === "liked" ? "正在读取「赞过的视频」…" : "正在读取播放列表…");
    try {
      if (this.sourceKind === "liked") {
        const ok = await this.plugin.isWebPlatformLoggedIn("youtube").catch(() => false);
        if (!ok) {
          this.setStatus("赞过的视频需要先登录 YouTube：点右上角登录按钮，登录后再点刷新");
          this.updateSelInfo();
          return;
        }
      }
      const res = await this.plugin.fetchYouTubePlaylist(this.listId);
      if (this._closed) return;
      this.items = res.items;
      this.total = res.total || res.items.length;
      this.sourceTitle = res.title || (this.sourceKind === "liked" ? "赞过的视频" : "YouTube 播放列表");
      this.refreshDone();
      this.plugin._ytFavLast = { sourceKind: this.sourceKind, listId: this.listId, title: this.sourceTitle, items: this.items, total: this.total, at: Date.now() };
      this.selected = new Set(this.items.filter((it) => !this.done[it.id]).map((it) => it.id));
      this.renderGrid();
      this.prefetchCovers();
      this.setStatus(`已读取「${this.sourceTitle}」：${this.total} 条${this.total > this.items.length ? `（显示前 ${this.items.length} 条）` : ""}`);
    } catch (e) {
      if (this._closed) return;
      const msg = String((e && e.message) || e);
      this.setStatus(msg);
      vnsNotice(msg, 9000);
      this.renderGrid();
    } finally {
      this.loading = false;
      this.updateSelInfo();
    }
  }

  prefetchCovers() {
    try { this.plugin.prefetchCovers(this.items.map((it) => ({ id: it.id, cover: it.cover }))).catch(() => {}); } catch (e) { /* ignore */ }
  }

  renderGrid() {
    if (!this.gridEl) return;
    const list = this.visibleItems();
    this.gridEl.empty();
    if (!list.length) {
      this.gridEl.createDiv({
        cls: "vns-fav-empty",
        text: this.items.length ? "没有符合筛选条件的视频" : "还没有视频：点右上角「赞过的视频」或粘贴播放列表链接后点「加载」",
      });
      this.updateSelInfo();
      return;
    }
    for (const item of list) {
      const doneRec = this.done[item.id];
      const card = this.gridEl.createDiv({ cls: "vns-fav-card" });
      card.dataset.vnsKey = String(item.id);
      if (this.selected.has(item.id)) card.addClass("is-selected");
      if (doneRec) card.addClass("is-done");
      const thumb = card.createDiv({ cls: "vns-fav-thumb" });
      const coverSrc = this.plugin.coverUrlFor(item.id);
      const img = thumb.createEl("img");
      thumb.addClass("has-img");
      img.loading = "lazy";
      img.alt = "";
      if (coverSrc) img.src = coverSrc;
      img.onerror = () => { try { img.remove(); thumb.removeClass("has-img"); } catch (e) { /* ignore */ } thumb.addClass("is-broken"); };
      if (this.plugin.settings.favCoverCache !== false) {
        if (!this.plugin._coverImgs) this.plugin._coverImgs = new Map();
        this.plugin._coverImgs.set(String(item.id), img);
      }
      if (item.dur) thumb.createDiv({ cls: "vns-fav-dur", text: fmtTime(item.dur) });
      if (doneRec) thumb.createDiv({ cls: "vns-fav-donetag", text: "已生成" });
      const checkWrap = thumb.createEl("label", { cls: "vns-fav-check" });
      const check = checkWrap.createEl("input", { attr: { type: "checkbox" } });
      check.checked = this.selected.has(item.id);
      checkWrap.toggleClass("is-enabled", check.checked);
      check.onchange = () => {
        if (check.checked) this.selected.add(item.id); else this.selected.delete(item.id);
        checkWrap.toggleClass("is-enabled", check.checked);
        card.toggleClass("is-selected", check.checked);
        this.updateSelInfo();
      };
      check.onclick = (ev) => ev.stopPropagation();
      checkWrap.onclick = (ev) => ev.stopPropagation();
      thumb.onclick = (ev) => { if (ev.target === check || ev.target === checkWrap || checkWrap.contains(ev.target)) return; this.playItem(item); };
      const body = card.createDiv({ cls: "vns-fav-body" });
      const titleEl = body.createDiv({ cls: "vns-fav-title", text: item.title });
      setVnsTooltip(titleEl, item.title);
      titleEl.tabIndex = 0;
      titleEl.setAttribute("role", "button");
      titleEl.setAttribute("aria-label", `播放：${item.title}`);
      titleEl.onclick = () => this.playItem(item);
      titleEl.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); this.playItem(item); } };
      const meta = body.createDiv({ cls: "vns-fav-meta-line" });
      meta.createSpan({ cls: "vns-fav-author", text: item.author || "YouTube" });
      if (item.views) {
        const st = meta.createSpan({ cls: "vns-fav-stat" });
        setIcon(st, "play");
        st.setAttribute("aria-hidden", "true");
        st.createSpan({ text: `${this.plugin.favNum ? this.plugin.favNum(item.views) : item.views} 播放` });
      }
      const actions = body.createDiv({ cls: "vns-fav-card-actions" });
      const playBtn = actions.createEl("button", { text: "播放", cls: "is-accent" });
      playBtn.onclick = () => this.playItem(item);
      if (doneRec) {
        const openBtn = actions.createEl("button", { text: "打开笔记", cls: "is-ghost" });
        openBtn.onclick = () => { this.app.workspace.openLinkText(doneRec.p, "", false); };
        const againBtn = actions.createEl("button", { text: "重新生成", cls: "is-ghost" });
        againBtn.onclick = () => this.makeNote(item, againBtn, true);
      } else {
        const genBtn = actions.createEl("button", { text: "生成笔记", cls: "is-ghost" });
        genBtn.onclick = () => this.makeNote(item, genBtn, false);
      }
    }
    this.updateSelInfo();
  }

  async playItem(item) {
    if (!item || !item.url) return;
    try {
      if (this.plugin.recordHabit) this.plugin.recordHabit("yt-fav-play");
      await this.plugin.playVideoUrl(item.url);
    } catch (e) { vnsNotice(`播放失败：${(e && e.message) || e}`, 6000); }
  }

  async makeNote(item, btn, force) {
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "生成中…"; }
    this.setStatus(`正在生成笔记：${String(item.title || "").slice(0, 24)}…`);
    try {
      if (force) {
        await this.plugin.generateNoteAuto({ kind: "youtube", id: item.id, url: item.url }, item.url, null, null, { force: true });
      } else {
        await this.plugin.importLinkAuto(item.url);
      }
      const p = this.plugin.lookupNote ? this.plugin.lookupNote(item.url) : "";
      if (p) this.done[item.id] = { p };
      this.selected.delete(item.id);
      this.setStatus(p ? `已生成笔记：${p}` : "已生成笔记");
      this.renderGrid();
    } catch (e) {
      const msg = String((e && e.message) || e);
      this.setStatus(`生成失败：${msg}`);
      vnsNotice(`生成失败：${msg}`, 8000);
      if (btn) { btn.disabled = false; btn.textContent = label || "生成笔记"; }
    }
  }

  async generateSelected() {
    if (this.busyGen) return;
    const list = this.items.filter((it) => this.selected.has(it.id));
    if (!list.length) { vnsNotice("先勾选要生成笔记的视频"); return; }
    this.busyGen = true;
    this.cancelled = false;
    this.updateSelInfo();
    const jobItems = list.map((it) => ({ id: it.id, title: it.title, item: it }));
    try {
      this.plugin.jobStart({ kind: "YouTube 收藏 · 批量生成", total: list.length, list: jobItems, names: list.map((it) => it.title), mode: "light" });
    } catch (e) { /* ignore */ }
    let ok = 0;
    let fail = 0;
    let done = 0;
    for (const it of list) {
      if (this.cancelled) break;
      try { this.plugin.jobUpdate(it.id, { state: "running", stage: "解析/生成" }); } catch (e) { /* ignore */ }
      this.setStatus(`正在生成 ${done + 1}/${list.length}：${String(it.title || "").slice(0, 30)}…`);
      try {
        await this.plugin.importLinkAuto(it.url);
        const p = this.plugin.lookupNote ? this.plugin.lookupNote(it.url) : "";
        if (p) this.done[it.id] = { p };
        this.selected.delete(it.id);
        ok += 1;
        try { this.plugin.jobUpdate(it.id, { state: "done", stage: "完成", path: p || "" }); } catch (e) { /* ignore */ }
      } catch (e) {
        fail += 1;
        try { this.plugin.jobUpdate(it.id, { state: "error", stage: "", msg: String((e && e.message) || e) }); } catch (e2) { /* ignore */ }
      }
      done += 1;
      if (!this._closed) { this.renderGrid(); this.setStatus(`已处理 ${done}/${list.length}：成功 ${ok}${fail ? `，失败 ${fail}` : ""}`); }
    }
    this.busyGen = false;
    this.cancelled = false;
    try { this.plugin.jobEnd({}); } catch (e) { /* ignore */ }
    if (!this._closed) {
      this.updateSelInfo();
      this.setStatus(`生成完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ""}`);
    } else vnsNotice(`YouTube 收藏生成完成：成功 ${ok} 条${fail ? `，失败 ${fail} 条` : ""}`, 8000);
  }
}

class BiliFavModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.folders = [];
    this.items = [];
    this.byId = new Map();
    this.selected = new Set();
    this.done = {};
    this.query = "";
    this.sortBy = "default";
    this.folderId = String(this.opts.folderId || "");
    this.folderTitle = "";
    this.pageNo = 1;
    this.hasMore = false;
    this.total = 0;
    this.busy = false;
    this.token = 0;
  }

  async onOpen() {
    this.modalEl.addClass("vns-bili-modal");
    this.contentEl.addClass("vns-fav-view");
    this.contentEl.addClass("vns-bili-content");
    // 标题交给原生 Modal.titleEl（.modal-title），不再自建 h3
    try { this.titleEl.setText("B站收藏"); } catch (e) { /* ignore */ }

    const head = this.contentEl.createDiv({ cls: "vns-fav-head" });
    this.countEl = head.createSpan({ cls: "vns-fav-count", text: "载入中…" });
    // 平台切换放在计数旁（次要导航），不跟右侧的「收藏夹 / 生成笔记」抢位置
    const hubBtn = head.createEl("button", { cls: "clickable-icon vns-fav-switch", attr: { "aria-label": "切换平台" } });
    setIcon(hubBtn, "arrow-right-left");
    hubBtn.createSpan({ text: "抖音收藏" });
    setVnsTooltip(hubBtn, "切换到抖音收藏");
    hubBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openFavHub("douyin"); };
    const tools = head.createDiv({ cls: "vns-fav-tools" });
    this.folderSel = tools.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.folderSel.onchange = () => {
      this.folderId = String(this.folderSel.value || "");
      this.selected.clear();
      this.token += 1;
      this.busy = false;
      this.loadPage(1, { reset: true });
    };
    this.genBtn = tools.createEl("button", { text: "生成笔记", cls: "mod-cta" });
    this.genBtn.onclick = () => {
      if (this.busyGen) { this.cancelled = true; return; }
      this.generateSelected();
    };

    const bar = this.contentEl.createDiv({ cls: "vns-fav-bar" });
    this.searchEl = bar.createEl("input", {
      cls: "vns-fav-search",
      attr: { type: "search", placeholder: "搜索标题 / UP 主…" },
    });
    let searchTimer = 0;
    this.searchEl.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { this.query = String(this.searchEl.value || "").trim().toLowerCase(); this.renderGrid(); }, 120);
    };
    this.sortSel = bar.createEl("select", { cls: "dropdown" });
    for (const [v, label] of [["default", "按收藏时间"], ["dur", "按时长"], ["play", "按播放量"], ["title", "按标题"]]) {
      this.sortSel.createEl("option", { text: label, attr: { value: v } });
    }
    this.sortSel.onchange = () => { this.sortBy = String(this.sortSel.value || "default"); this.renderGrid(); };

    this.reloadBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "刷新收藏夹列表" } });
    setIcon(this.reloadBtn, "refresh-cw");
    setVnsTooltip(this.reloadBtn, "刷新收藏夹列表");
    this.reloadBtn.onclick = () => { this.loadFolders(true); };
    this.loginBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "B站登录" } });
    setIcon(this.loginBtn, "log-in");
    setVnsTooltip(this.loginBtn, "B站登录（设置 → 播放与阅读）");
    this.loginBtn.onclick = () => {
      try { this.close(); } catch (e) { /* ignore */ }
      this.plugin.openSettingsTo("play");
    };

    this.gridEl = this.contentEl.createDiv({ cls: "vns-fav-grid vns-bili-grid" });

    const foot = this.contentEl.createDiv({ cls: "vns-fav-foot" });
    this.statusEl = foot.createSpan({ cls: "vns-fav-status", text: "…", attr: { role: "status", "aria-live": "polite" } });
    this.moreBtn = foot.createEl("button", { text: "加载更多" });
    this.moreBtn.onclick = () => { if (this.hasMore && !this.busy) this.loadPage(this.pageNo + 1, {}); };
    this.selAllBtn = foot.createEl("button", { text: "全选" });
    this.selAllBtn.onclick = () => {
      for (const it of this.visibleItems()) if (!it.invalid) this.selected.add(it.bvid || it.aid);
      this.renderGrid();
    };
    this.clearSelBtn = foot.createEl("button", { text: "清空" });
    this.failEl = foot.createDiv({ cls: "vns-fav-fail is-empty", attr: { role: "status", "aria-live": "polite" } });
    this.clearSelBtn.onclick = () => { this.selected.clear(); this.renderGrid(); };

    try { this.done = await this.plugin.biliFavIndex(); } catch (e) { this.done = {}; }
    await this.loadFolders(false);
  }

  onClose() { this.cancelled = true; this.contentEl.empty(); }

  setStatus(text) { if (this.statusEl) this.statusEl.textContent = String(text || ""); }

  currentFolder() { return this.folders.find((f) => f.id === this.folderId) || null; }

  async loadFolders(force) {
    this.setStatus("正在读取收藏夹列表…");
    this.token += 1;
    this.busy = false;
    this.gridEl.empty();
    this.folderSel.empty();
    try {
      const list = await this.plugin.biliFavFolders(!!force);
      this.folders = Array.isArray(list) ? list : [];
      if (!this.folders.length) {
        this.setStatus("这个账号还没有收藏夹");
        this.folderSel.createEl("option", { text: "（没有收藏夹）", attr: { value: "" } });
        return;
      }
      for (const f of this.folders) {
        this.folderSel.createEl("option", { text: `${f.title}（${f.count}）`, attr: { value: f.id } });
      }
      const known = this.folders.some((f) => f.id === this.folderId);
      if (!known) {
        // 优先停在「默认收藏夹」，否则第一个
        const def = this.folders.find((f) => /默认收藏夹/.test(f.title));
        this.folderId = (def || this.folders[0]).id;
      }
      this.folderSel.value = this.folderId;
      this.selected.clear();
      await this.loadPage(1, { reset: true });
    } catch (e) {
      const msg = (e && e.message) || String(e);
      this.setStatus(msg);
      this.gridEl.empty();
      const box = this.gridEl.createDiv({ cls: "vns-fav-empty" });
      box.createDiv({ text: msg });
      const btn = box.createEl("button", { text: "打开设置去登录 B站" });
      btn.onclick = () => { try { this.close(); } catch (e2) { /* ignore */ } this.plugin.openSettingsTo("play"); };
    }
  }

  async loadPage(pn, opts) {
    opts = opts || {};
    if (!this.folderId) return;
    if (this.busy) return;
    const tok = ++this.token;
    this.busy = true;
    this.setStatus(opts.reset ? "正在读取收藏夹…" : "正在加载更多…");
    try {
      const res = await this.plugin.biliFavPage(this.folderId, pn, 20);
      if (tok !== this.token) return;   // 换了收藏夹，晚到的结果丢弃
      this.folderTitle = res.folderTitle || ((this.currentFolder() || {}).title || "");
      this.total = res.total || 0;
      this.hasMore = !!res.hasMore;
      this.pageNo = pn;
      if (opts.reset) {
        this.items = [];
        this.byId = new Map();
      }
      for (const it of res.items) {
        const key = it.bvid || it.aid;
        if (!key || this.byId.has(key)) continue;
        this.byId.set(key, it);
        this.items.push(it);
      }
      this.countEl.textContent = `${favCountLabel(this.items.length, this.total)} · ${this.folderTitle}`;
      this.renderGrid();
      const more = this.hasMore ? "还有更多" : "已到底";
      this.setStatus(`已载入 ${this.items.length} 条（${more}）`);
    } catch (e) {
      if (tok !== this.token) return;
      this.setStatus("读取失败：" + ((e && e.message) || e));
      if (!this.items.length) {
        this.gridEl.empty();
        this.gridEl.createDiv({ cls: "vns-fav-empty", text: (e && e.message) || String(e) });
      }
    } finally {
      if (tok === this.token) {
        this.busy = false;
        if (this.moreBtn) this.moreBtn.disabled = !this.hasMore;
      }
    }
  }

  visibleItems() {
    let list = this.items.slice();
    if (this.query) {
      list = list.filter((it) => `${it.title || ""} ${it.up || ""}`.toLowerCase().includes(this.query));
    }
    if (this.sortBy === "dur") list.sort((a, b) => (b.dur || 0) - (a.dur || 0));
    if (this.sortBy === "play") list.sort((a, b) => (b.play || 0) - (a.play || 0));
    if (this.sortBy === "title") list.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "zh"));
    return list;
  }

  renderGrid() {
    if (!this.gridEl) return;
    const list = this.visibleItems();
    this.gridEl.empty();
    if (!list.length) {
      this.gridEl.createDiv({ cls: "vns-fav-empty", text: this.items.length ? "没有符合筛选条件的收藏——清空搜索词，或把排序切回「按收藏时间」" : "这个收藏夹是空的" });
    }
    for (const item of list) {
      const key = item.bvid || item.aid;
      const doneRec = item.bvid ? this.done[item.bvid] : null;
      const card = this.gridEl.createDiv({ cls: "vns-fav-card" });
      if (key) card.dataset.vnsKey = String(key);
      if (this.selected.has(key)) card.addClass("is-selected");
      if (doneRec) card.addClass("is-done");
      if (item.invalid) card.addClass("is-invalid");

      const thumb = card.createDiv({ cls: "vns-fav-thumb" });
      // 只挂本地缓存封面：Obsidian CSP 只放行 img-src app: data:，远程封面加载必然失败。
      // 还没有本地缓存时先建一个空 <img> 并登记到 _coverImgs——prefetchCovers() 落盘后会原地补上 src，
      // 所以这里不能直接标 is-broken（否则图永远不会补）
      // B站条目没有 id 字段，封面缓存键与选中键一致（bvid 优先，退回 aid）
      const coverSrc = this.plugin.coverUrlFor(key);
      const img = thumb.createEl("img");
      thumb.addClass("has-img");
      img.loading = "lazy";
      img.alt = "";
      if (coverSrc) img.src = coverSrc;
      img.onerror = () => { try { img.remove(); thumb.removeClass("has-img"); } catch (e) { /* ignore */ } thumb.addClass("is-broken"); };
      if (this.plugin.settings.favCoverCache !== false) {
        if (!this.plugin._coverImgs) this.plugin._coverImgs = new Map();
        this.plugin._coverImgs.set(String(key), img);
      }
      if (item.dur) thumb.createDiv({ cls: "vns-fav-dur", text: fmtTime(item.dur) });
      if (item.invalid) thumb.createDiv({ cls: "vns-fav-tagtype", text: "失效" });
      else if (item.audio) thumb.createDiv({ cls: "vns-fav-tagtype", text: "音频" });
      else if (item.page > 1) thumb.createDiv({ cls: "vns-fav-tagtype", text: `${item.page}P` });
      if (doneRec) thumb.createDiv({ cls: "vns-fav-donetag", text: "已生成" });
      const checkWrap = thumb.createEl("label", { cls: "vns-fav-check" });
      const check = checkWrap.createEl("input", { attr: { type: "checkbox" } });
      check.checked = this.selected.has(key);
      checkWrap.toggleClass("is-enabled", check.checked);
      setVnsTooltip(checkWrap, "选中这条（可批量生成笔记）");
      const onCheckClick = (ev) => {
        ev.stopPropagation();
        if (check.checked) this.selected.add(key); else this.selected.delete(key);
        checkWrap.toggleClass("is-enabled", check.checked);
        card.toggleClass("is-selected", check.checked);
        this.updateSelInfo();
      };
      check.onclick = onCheckClick;

      thumb.onclick = (ev) => {
        if (ev.target === check || ev.target === checkWrap || checkWrap.contains(ev.target)) return;
        if (item.invalid) { vnsNotice("这条收藏在 B站 已经失效了", 4000); return; }
        this.playItem(item);
      };

      const body = card.createDiv({ cls: "vns-fav-body" });
      const titleEl = body.createDiv({ cls: "vns-fav-title", text: item.title });
      setVnsTooltip(titleEl, item.title);
      titleEl.tabIndex = 0;
      titleEl.setAttribute("role", "button");
      titleEl.setAttribute("aria-label", `播放：${item.title}`);
      const playByTitle = () => {
        if (item.invalid) { vnsNotice("这条收藏在 B站 已经失效了", 4000); return; }
        this.playItem(item);
      };
      titleEl.onclick = playByTitle;
      titleEl.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); playByTitle(); } };
      const meta = body.createDiv({ cls: "vns-fav-meta-line" });
      meta.createSpan({ cls: "vns-fav-author", text: item.up || "未知 UP 主" });
      if (item.playText || item.play) {
        meta.createSpan({ cls: "vns-fav-stat", text: `${item.playText || item.play} 播放` });
      }
      const actions = body.createDiv({ cls: "vns-fav-card-actions" });
      const playBtn = actions.createEl("button", { text: "播放", cls: "is-accent" });
      playBtn.disabled = !!item.invalid;
      playBtn.onclick = () => this.playItem(item);
      if (doneRec) {
        const openBtn = actions.createEl("button", { text: "打开笔记", cls: "is-ghost" });
        openBtn.onclick = () => { this.app.workspace.openLinkText(doneRec.p, "", false); };
        // 已生成过：给一个显式的「重新生成」（原地替换自动区段，手写内容保留）
        const againBtn = actions.createEl("button", { text: "重新生成", cls: "is-ghost" });
        againBtn.onclick = () => this.makeNote(item, againBtn, true);
      } else {
        const noteBtn = actions.createEl("button", { text: "生成笔记", cls: "is-ghost" });
        noteBtn.onclick = () => this.makeNote(item, noteBtn);
      }
    }
    if (list.length && this.plugin.settings.favCoverCache !== false) {
      this.plugin.prefetchCovers(this.items).catch(() => {});
    }
    this.updateSelInfo();
  }

  updateSelInfo() {
    if (!this.genBtn) return;
    if (this.busyGen) {
      // 生成中：按钮变成「停止」，随时能中断这批任务
      this.genBtn.textContent = "停止生成";
      this.genBtn.disabled = false;
      return;
    }
    const n = this.selected.size;
    this.genBtn.textContent = n ? `生成笔记（${n}）` : "生成笔记";
    this.genBtn.disabled = !n;
  }

  async playItem(item) {
    if (!item || !item.url) { vnsNotice("这条没有可播放的链接", 4000); return; }
    try {
      this.plugin.recordHabit && this.plugin.recordHabit("bili-fav-play");
      await this.plugin.playVideoUrl(item.url);
    } catch (e) {
      vnsNotice("播放失败：" + ((e && e.message) || e), 6000);
    }
  }

  /** 单条生成成功后只更新那一张卡，不整墙重建（几百条收藏时重建会重载全部封面并丢失滚动位置） */
  refreshCardDone(key) {
    if (!this.gridEl || !key) return;
    const card = this.gridEl.querySelector(`.vns-fav-card[data-vns-key="${String(key).replace(/"/g, "")}"]`);
    if (!card) { this.renderGrid(); return; }
    card.addClass("is-done");
    card.removeClass("is-selected");
    if (!card.querySelector(".vns-fav-donetag")) {
      const body = card.querySelector(".vns-fav-body") || card;
      body.createDiv({ cls: "vns-fav-donetag", text: "已生成" });
    }
  }

  async makeNote(item, btn, force) {
    if (!item || item.invalid) return;
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "生成中…"; }
    this.setStatus(`正在生成笔记：${String(item.title || "").slice(0, 24)}…`);
    const folderTitle = this.folderTitle || (this.currentFolder() || {}).title || "未分类";
    const liveId = `bili:${item.bvid || item.aid || item.url || item.title}`;
    this.plugin.noteJobStart(liveId, `生成笔记：${String(item.title || "B站视频").slice(0, 80)}`, "准备中", "B站收藏");
    let liveDone = false;
    const finishLive = (patch) => {
      if (liveDone) return;
      liveDone = true;
      try { this.plugin.noteJobFinish(liveId, patch); } catch (e) { /* ignore */ }
    };
    try {
      const file = await this.plugin.biliFavNote(item, folderTitle, {
        force: !!force,
        onProgress: (ev) => {
          const stage = (ev && (ev.stage || ev.message)) || "处理中";
          const pct = ev && ev.total ? ` ${Math.min(100, Math.round(((ev.done || 0) * 100) / ev.total))}%` : "";
          try { this.plugin.noteJobUpdate(liveId, { stage: stage + pct }); } catch (e) { /* ignore */ }
        },
      });
      if (file && file.path) finishLive({ state: "done", stage: "完成", path: file.path });
      else finishLive({ state: "error", msg: "没有生成笔记" });
      if (file && item.bvid) {
        this.done[item.bvid] = { p: file.path, at: Date.now() };
        this.selected.delete(item.bvid);
        this.selected.delete(item.aid);
        vnsNotice(`已生成笔记：${file.path}`, 5000);
        this.refreshCardDone(item.bvid);
        this.updateSelInfo();
        this.setStatus(`已生成：${file.path}`);
      } else {
        this.setStatus("生成完成，但没有拿到笔记路径");
      }
    } catch (e) {
      const msg = (e && e.message) || String(e);
      finishLive({ state: "error", msg });
      vnsNotice("生成失败：" + msg, 8000);
      this.setStatus("生成失败：" + msg);
    } finally {
      if (!liveDone) finishLive({ state: "error", msg: "生成中断" });
      if (btn) { btn.disabled = false; btn.textContent = label || "生成笔记"; }
    }
  }

  async generateSelected() {
    const keys = [...this.selected];
    if (!keys.length) return;
    const list = keys.map((k) => this.byId.get(k)).filter((it) => it && !it.invalid);
    if (!list.length) { vnsNotice("选中的都是失效条目", 4000); return; }
    if (this.busyGen) return;
    if (this.plugin._job && this.plugin._job.running) { vnsNotice("已有批量任务在运行，等它结束或到控制台停止后再开", 6000); return; }
    this.busyGen = true;
    this.cancelled = false;
    // 按钮此刻要变成「停止生成」并保持可点，否则中途取消形同虚设
    this.updateSelInfo();
    // 生成期间锁住卡片上的按钮与复选框，否则同一个条目能被点两次并发跑
    const unlock = this.lockGrid(true);
    const tok0 = JSON.parse(JSON.stringify((this.plugin.settings.tokenUsage || {}).total || {}));
    const folderTitle = this.folderTitle || "未分类";
    // 任务中心：与抖音批量一致，在工作台 → 任务中心 可查看这一批 B站视频笔记的进度
    const jobItems = list.map((it) => Object.assign({}, it, { __vnsBili: true, __folder: folderTitle }));
    this.plugin.jobStart({
      kind: "B站收藏 · 批量生成",
      total: jobItems.length,
      list: jobItems,
      names: jobItems.map((it) => String(it.title || "B站视频")),
      mode: "bili",
    });
    let ok = 0;
    const failed = [];
    try {
      let started = 0;
      // 同抖音批量：有常驻 worker 时 GPU 是串行的，可以多开一条；否则维持 2 免得爆显存
      const conc = (this.plugin._asrWorker && !this.plugin._asrWorker.dead) ? 3 : 2;
      if (this.plugin._asrWorker) this.plugin.touchAsrWorkerIdle();
      await mapLimit(list, conc, async (item) => {
        if (this.cancelled) return;
        started += 1;
        const rowKey = item.bvid || item.aid;
        this.plugin.jobUpdate(rowKey, { state: "running", stage: "读取字幕 / 生成" });
        this.setStatus(`批量生成 ${started}/${list.length}：${String(item.title || "").slice(0, 20)}…`);
        try {
          const file = await this.plugin.biliFavNote(item, folderTitle, {
            onProgress: (ev) => {
              const stage = (ev && (ev.stage || ev.message)) || "处理中";
              const pct = ev && ev.total ? ` ${Math.min(100, Math.round(((ev.done || 0) * 100) / ev.total))}%` : "";
              this.plugin.jobUpdate(rowKey, { stage: stage + pct });
            },
          });
          // selected 的键既可能是 bvid 也可能是 aid，两个都清，否则计数虚高
          const doneKey = item.bvid || item.aid;
          if (file && doneKey) {
            this.done[doneKey] = { p: file.path, at: Date.now() };
            this.selected.delete(item.bvid);
            this.selected.delete(item.aid);
            ok += 1;
            this.plugin.jobUpdate(doneKey, { state: "done", stage: "完成", path: file.path || "" });
          } else {
            this.plugin.jobUpdate(rowKey, { state: "error", stage: "", msg: "没有生成笔记" });
          }
        } catch (e) {
          const msg = (e && e.message) || String(e);
          console.debug("[vns] B站收藏批量生成失败", msg);
          failed.push({ item, msg });
          this.plugin.jobUpdate(item.bvid || item.aid, { state: "error", stage: "", msg });
        }
      });
      if (this.cancelled) this.setStatus(`已停止：已完成 ${ok} / ${list.length}`);
      this.failed = failed.length ? failed : null;
      this.renderFailed();
      this.renderGrid();
      const tail = this.cancelled ? "（已手动停止）" : "";
      this.setStatus(`批量完成${tail}：成功 ${ok} / ${list.length}${failed.length ? `，失败 ${failed.length}` : ""}`);
      if (!failed.length && ok) vnsNotice(`B站收藏：成功生成 ${ok} / ${list.length} 条笔记`, 6000);
    } finally {
      this.busyGen = false;
      this.cancelled = false;
      unlock();
      this.updateSelInfo();   // 内部会按 selected.size 决定 disabled，不再重复写
      try {
        const tok1 = (this.plugin.settings.tokenUsage || {}).total || {};
        const used = Math.max(0, (Number(tok1.input || 0) + Number(tok1.output || 0)) - (Number(tok0.input || 0) + Number(tok0.output || 0)));
        this.plugin.jobEnd({ tokens: used });
      } catch (e) { /* ignore */ }
    }
  }

  /** 批量生成的失败清单：每条列出标题与原因，可一键重试（失败项并回选中集再跑一遍） */
  renderFailed() {
    if (!this.failEl) return;
    const list = Array.isArray(this.failed) ? this.failed : [];
    this.failEl.empty();
    this.failEl.toggleClass("is-empty", !list.length);
    if (!list.length) return;
    const head = this.failEl.createDiv({ cls: "vns-fav-fail-head" });
    head.createEl("span", { cls: "vns-fav-fail-title", text: `${list.length} 条没生成成功` });
    const retryAll = head.createEl("button", { cls: "mod-cta", text: "重试失败项" });
    retryAll.onclick = () => this.retryFailed();
    const dismiss = head.createEl("button", { text: "知道了" });
    dismiss.onclick = () => { this.failed = null; this.renderFailed(); };
    for (const f of list) {
      const row = this.failEl.createDiv({ cls: "vns-fav-fail-row" });
      row.createSpan({ cls: "vns-fav-fail-name", text: (f.item && (f.item.title || f.item.bvid)) || "" });
      row.createSpan({ cls: "vns-fav-fail-msg", text: f.msg || "" });
    }
  }

  async retryFailed() {
    if (this.busyGen) return;
    const list = Array.isArray(this.failed) ? this.failed : [];
    const keys = new Set();
    for (const f of list) {
      const it = f.item || null;
      const k = it && (it.bvid || it.aid);
      if (k && this.byId.has(k)) keys.add(k);
    }
    this.failed = null;
    this.selected = new Set(keys);
    this.renderFailed();
    if (!keys.size) { this.renderGrid(); return; }
    this.renderGrid();
    await this.generateSelected();
  }

  /**
   * 批量生成期间禁用卡片上的交互控件。
   * 不保存/恢复旧 disabled 状态：恢复时列表多半已被重建（renderGrid），新卡片默认可点即可。
   * 真正需要保持禁用态的（如失效条目）由 renderGrid 自己负责。
   */
  lockGrid(lock) {
    if (!this.gridEl) return () => {};
    const els = this.gridEl.querySelectorAll("button, input, select");
    if (lock) {
      els.forEach((el) => { el.disabled = true; });
      return () => {
        const cur = this.gridEl && this.gridEl.isConnected ? this.gridEl.querySelectorAll("button, input, select") : [];
        cur.forEach((el) => { el.disabled = false; });
      };
    }
    return () => {};
  }
}
