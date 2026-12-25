/* 收藏选片界面（纯搬迁） */

class DouyinFavGalleryModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.items = [];
    this.byId = new Map();
    this.selected = new Set();
    this.cursor = 0;
    this.hasMore = true;
    this.loading = false;
    this.busy = false;
    this.index = {};
    this.query = "";
    this.filter = "all";
    this.sort = "default";
    this.mode = "light";   // 同步模式固定轻量（设置页不再提供重量模式）
    this.wv = null;
    this.fwv = null;
    this.fwvOk = false;
    this.folders = [];
    this.foldersLoading = false;
    this.source = "";
    this.sourceName = "全部收藏";
    this.ready = false;
    this.total = 0;
  }

  async onOpen() {
    this.picked = false;
    try { this.modalEl.addClass("vns-fav-modal"); } catch (e) { /* ignore */ }
    // 弹窗标题栏不设文字（与 B站 界面一致；内容区已有 h3 标题，避免重复）
    try { this.index = await this.plugin.loadFavIndex(); } catch (e) { this.index = {}; }
    // 清理失效索引：对应笔记文件已被删除的条目不再算"已生成"
    try { this.pruneIndex(); } catch (e) { /* ignore */ }
    // 先把上次的缓存铺出来，窗口立刻有内容，再在后台连抖音刷新
    try {
      const cache = this.plugin.getFavCacheSync();
      if (!cache.at) {
        const disk = await this.plugin.loadFavCache();
        this.plugin._favCache = disk;
      }
      this.applyCache(this.plugin.getFavCacheSync());
    } catch (e) { /* ignore */ }
    this.render();
    try { this.renderGrid(); } catch (e) { /* ignore */ }
    this.connect().catch((e) => this.setStatus(`初始化失败：${e.message}`));
  }

  /** 校验索引里每个笔记路径是否仍存在于 vault，不存在的清掉（角标/筛选/计数随之归位） */
  pruneIndex() {
    const ids = Object.keys(this.index || {});
    if (!ids.length) return;
    let dirty = false;
    for (const id of ids) {
      const p = this.index[id];
      let ok = false;
      try {
        const f = p ? this.plugin.app.vault.getAbstractFileByPath(p) : null;
        ok = !!(f && f.stat);
      } catch (e) { ok = false; }
      if (!ok) { delete this.index[id]; dirty = true; }
    }
    if (dirty) {
      try { this.plugin.saveFavIndex(this.index).catch(() => {}); } catch (e) { /* ignore */ }
    }
  }

  /** 把缓存里的条目/收藏夹铺到界面上（不联网） */
  applyCache(cache) {
    if (!cache) return;
    if (cache.folders && cache.folders.length && !this.folders.length) {
      this.folders = cache.folders.slice();
    }
    // 还没选收藏夹（刚打开窗口）就不铺条目；
    // 选了之后（含收藏夹模式）先把上次的缓存铺上秒开，随后 loadPage 用接口第 1 页整体重建覆盖
    if (!this.picked) return;
    const page = (cache.bySource && cache.bySource[this.source]) || null;
    if (!page || !Array.isArray(page.items) || !page.items.length) return;
    if (this.items.length) return;
    this.items = page.items.slice();
    this.byId.clear();
    for (const it of this.items) if (it && it.id) this.byId.set(it.id, it);
    this.cursor = Number(page.cursor) || 0;
    this.hasMore = page.hasMore !== false;
    if (page.total) this.total = Number(page.total) || 0;
    this.cachedAt = Number(page.at) || Number(cache.at) || 0;
    this._cacheShown = true;   // 当前界面是缓存铺的，刷新失败时要如实说明
  }

  onClose() {
    // 关窗即停掉这批生成，避免窗口没了还在后台继续写库
    this.cancelled = true;
    // 常驻 webview 一直挂在插件的隐藏宿主里，不随窗口销毁（下次打开直接就绪）
    this.wv = null;
    this.fwv = null;
    this.fwvOk = false;
    this.contentEl.empty();
  }

  /* ---------- 骨架 ---------- */
  render() {
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-fav-view");

    const head = c.createDiv({ cls: "vns-fav-head" });
    const t = head.createDiv({ cls: "vns-fav-head-title" });
    t.createEl("h3", { text: "抖音收藏" });
    this.countEl = t.createSpan({ cls: "vns-fav-count", text: "0 条" });
    // 平台切换放在标题旁（次要导航），不跟右侧的「收藏夹 / 生成笔记」抢位置
    const biliBtn = t.createEl("button", { cls: "clickable-icon vns-fav-switch" });
    setIcon(biliBtn, "arrow-right-left");
    biliBtn.createSpan({ text: "B站收藏" });
    biliBtn.title = "切换到 B站 收藏夹";
    biliBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openFavHub("bili"); };

    // 头部右侧：收藏夹选择 + 生成笔记（主按钮）
    const tools = head.createDiv({ cls: "vns-fav-tools" });
    this.folderSel = tools.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.fillFolderSel();
    // 恢复上次选的收藏夹（连点都不用点）
    try {
      const saved = this.plugin.settings.favFolder;
      if (saved) {
        const opt = Array.from(this.folderSel.options || []).find((x) => x.value === saved);
        if (opt) {
          this.folderSel.value = saved;
          this.source = saved;
          this.sourceName = String(opt.textContent || saved).trim();
          // 记住用户上次选的收藏夹：标记 picked，避免 maybeAutoPickFolder 又把源切到第一个
          this.picked = true;
        }
      }
    } catch (e) { /* ignore */ }
    this.folderSel.onchange = () => {
      // 记住上次选的收藏夹：下次打开直接回到同一个夹子，不用重挑
      try {
        this.plugin.settings.favFolder = this.folderSel.value || "";
        this.plugin.settings.favFolderChosen = true;
        this.plugin.saveSettings();
      } catch (e) { /* ignore */ }
      this.switchSource(this.folderSel.value);
    };
    const helpBtn = tools.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "使用帮助" } });
    setIcon(helpBtn, "help-circle");
    helpBtn.title = "使用帮助 / 更多功能";
    helpBtn.onclick = () => this.plugin.openHelp();
    this.genBtn = tools.createEl("button", { cls: "mod-cta", text: "生成笔记" });
    this.genBtn.onclick = () => {
      if (this.busy) { this.cancelled = true; return; }
      this.generateSelected();
    };

    // P0：平台健康横幅（Cookie 过期 / 转录环境缺失时直接给「去修复」）
    this.healthEl = c.createDiv({ cls: "vns-health vns-fav-health" });
    this.renderHealth();

    // 功能条：搜索 | 筛选 | 排序 | 模式 | 刷新 | 登录
    const bar = c.createDiv({ cls: "vns-fav-bar" });
    this.searchEl = bar.createEl("input", { cls: "vns-fav-search", type: "search", placeholder: "搜索文案 / 作者…" });
    this.searchEl.oninput = () => {
      this.query = this.searchEl.value.trim().toLowerCase();
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => {
        if (!this.gridEl || !this.gridEl.isConnected) return;
        this.renderGrid();
      }, 120);
    };
    // 筛选/排序合并为一个下拉，减少视觉噪音
    this.filterSel = bar.createEl("select", { cls: "dropdown vns-fav-filter" });
    for (const [v, label] of [
      ["all", "全部"], ["new", "未生成"], ["done", "已生成"], ["video", "视频"], ["image", "图文"],
      ["sort:digg", "按点赞排序"], ["sort:dur", "按时长排序"],
    ]) {
      this.filterSel.createEl("option", { value: v, text: label });
    }
    this.filterSel.onchange = () => {
      const v = String(this.filterSel.value || "all");
      if (v.startsWith("sort:")) { this.sort = v.slice(5); this.renderGrid(); }
      else { this.filter = v; this.renderGrid(); }
    };

    const refreshBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "刷新列表" } });
    setIcon(refreshBtn, "refresh-cw");
    refreshBtn.title = "刷新列表";
    refreshBtn.onclick = () => {
      this.items = [];
      this.byId.clear();
      this.cursor = 0;
      this.hasMore = true;
      this.selected.clear();
      this.source = "";
      this.sourceName = "全部收藏";
      if (this.folderSel) this.folderSel.value = "";
      this.renderGrid();
      if (this.moreBtn) { this.moreBtn.setText("加载更多"); this.moreBtn.disabled = false; }
      this.plugin._favApiDownUntil = 0;
      this.plugin._favPlainDownUntil = 0;
      this.loadPage({ force: true });
    };

    this.connectBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "登录抖音" } });
    this._paintConnectBtn();
    this.connectBtn.onclick = () => this.loginFromGallery();
    // 启动后补同步一次分区里的抖音登录会话（老版本漏抓 HttpOnly Cookie 的用户也能恢复登录态）
    try {
      const sync = this.plugin.syncDouyinCookiesFromSession;
      if (typeof sync === "function") Promise.resolve(sync.call(this.plugin)).then(() => { try { this._paintConnectBtn(); } catch (e) { /* ignore */ } }).catch(() => {});
    } catch (e) { /* ignore */ }

    this.gridEl = c.createDiv({ cls: "vns-fav-grid" });

    const foot = c.createDiv({ cls: "vns-fav-foot" });
    this.statusEl = foot.createSpan({ cls: "vns-fav-status", text: "…", attr: { role: "status", "aria-live": "polite" } });
    this.moreBtn = foot.createEl("button", { text: "加载更多" });
    this.moreBtn.onclick = () => this.loadPage();
    this.selInfoEl = foot.createSpan({ cls: "vns-fav-selinfo", text: "" });
    this.failEl = c.createDiv({ cls: "vns-fav-fail is-empty", attr: { role: "status", "aria-live": "polite" } });
    const selAll = foot.createEl("button", { text: "全选" });
    selAll.onclick = () => this.toggleSelectVisible(true);
    const selNone = foot.createEl("button", { text: "清空" });
    selNone.onclick = () => { this.selected.clear(); this.renderGrid(); };
    // 提示文字已并入状态行，不再单独显示

    /* 隐藏的抖音页（仅用于出签取数，不可见） */
    this.wvBox = c.createDiv({ cls: "vns-fav-wvbox" });
  }

  /** 收藏页的「登录抖音」：拉起 cookie 探测，成功后自动重连并刷新列表 */
  _paintConnectBtn() {
    const btn = this.connectBtn;
    if (!btn) return;
    const logged = !!this.plugin.hasDouyinLogin();
    try { if (typeof btn.empty === "function") btn.empty(); } catch (e) { /* ignore */ }
    try { setIcon(btn, "log-in"); } catch (e) { /* ignore */ }
    btn.setAttribute("aria-label", logged ? "重新登录抖音" : "登录抖音");
    btn.title = logged ? "抖音已登录 · 点这里重新登录" : "点这里扫码登录抖音（一次就行）";
    if (!logged) { try { btn.createSpan({ text: "登录抖音" }); } catch (e) { /* ignore */ } }
  }

  async loginFromGallery() {
    const wasLogged = this.plugin.hasDouyinLogin();
    this.setStatus(wasLogged
      ? "抖音已登录：要切换账号请在窗口里退出后重新扫码，不换账号可直接点「已登录，完成」"
      : "正在打开抖音登录窗口…扫码后会自动继续");
    try {
      const r = await this.plugin.probeDouyinCookies("https://www.douyin.com/user/self?from_tab_name=main", { relogin: wasLogged });
      if (r && r.ok) {
        this.setStatus("登录成功，正在重新载入收藏…");
        this._paintConnectBtn();
        // probeDouyinCookies 已在登录成功时刷新常驻收藏 webview；这里重新等它加载完再读收藏
        this.plugin._favSignerOk = false;
        await this.connect();
      } else {
        this._paintConnectBtn();
        this.setStatus(wasLogged ? "已保持当前抖音登录状态" : "还没登录成功：在登录窗口里完成抖音登录后再试");
      }
    } catch (e) {
      this.setStatus(`登录没成：${(e && e.message) || e}`);
    }
  }

  setStatus(text) { if (this.statusEl) this.statusEl.setText(text); }

  /* ---------- 连接与分页 ---------- */
  async connect() {
    // 复用插件里常驻的抖音页（挂在隐藏宿主里，不塞进本窗口，避免关窗被销毁）
    try {
      const got = this.plugin.getFavWebviews();
      this.wv = got.wv;
      this.fwv = got.fwv;
      this.fwvOk = !!this.plugin._favFwvOk;
    } catch (e) { /* ignore */ }
    if (this.plugin._favSignerOk) {
      this.ready = true;
      if (this.picked) {
        if (this.items.length) {
          this.setStatus(`已载入 ${favCountLabel(this.items.length, this.total)}（刷新中）｜勾选后点「生成笔记」`);
        }
        if (!this.items.length || (this.hasMore && Date.now() - (this.cachedAt || 0) > 5 * 60 * 1000)) await this.loadPage();
      } else {
        this.setStatus("已连上抖音｜先在上方选一个收藏夹（或选「全部收藏」）");
      }
      this.loadFolderList().catch(() => {});
      return;
    }
    const cachedHint = this.items.length && this.cachedAt
      ? `（已显示 ${this.items.length} 条缓存，约 ${Math.max(1, Math.round((Date.now() - this.cachedAt) / 60000))} 分钟前）`
      : "";
    this.setStatus(`正在连接抖音${cachedHint}…`);
    if (!this.wv) return;
    const ok = await this.plugin.waitFavSigner(this.wv, 45000);
    this.plugin._favSignerOk = ok;
    if (!ok) {
      this.setStatus(`没连上：请在「连接抖音 / 登录」的窗口里扫码登录，然后回来点「刷新列表」${cachedHint}`);
      return;
    }
    this.ready = true;
    if (this.picked) {
      if (!this.items.length) await this.loadPage();
    } else {
      this.setStatus("已连上抖音｜先在上方选一个收藏夹（或选「全部收藏」）");
    }
    this.loadFolderList().catch(() => {});
  }

  /* ---------- 收藏夹 ---------- */
  fillFolderSel() {
    if (!this.folderSel) return;
    this.folderSel.empty();
    this.folderSel.createEl("option", { value: "__none", text: "— 选择收藏夹 —" });
    this.folderSel.createEl("option", { value: "", text: "全部收藏" });
    for (const f of this.folders) {
      this.folderSel.createEl("option", { value: f.id, text: `${f.name || "收藏夹"}（${f.total}）` });
    }
    this.folderSel.value = this.picked ? this.source : "__none";
  }

  /** 默认选中收藏夹列表里的第一个并自动加载（用户手动选过就不再抢） */
  maybeAutoPickFolder(list) {
    if (this.picked) return false;
    const arr = (list || []).filter((f) => f && f.id);
    if (!arr.length) return false;
    const first = arr[0];
    if (this.folderSel) {
      try { this.folderSel.value = String(first.id); } catch (e) { /* ignore */ }
    }
    this.setStatus(`默认载入收藏夹「${first.name || "收藏夹"}」${first.total ? `（共 ${first.total} 条）` : ""}…`);
    this.switchSource(String(first.id)).catch(() => {});
    return true;
  }

  async ensureFolderWv() {
    if (!this.fwv) {
      try { this.fwv = this.plugin.getFavWebviews().fwv; } catch (e) { /* ignore */ }
    }
    if (!this.fwv) return null;
    if (this.fwvOk) return this.fwv;
    if (this.plugin._favFwvOk) { this.fwvOk = true; return this.fwv; }
    this.setStatus("正在连接抖音收藏夹页…");
    // 读收藏夹只用 DOM/React 扫描，不需要 webSignUrl；只要页面真的渲染出来了就能读。
    let ready = await this.plugin.waitDouyinPage(this.fwv, 30000);
    if (!ready) ready = await this.plugin.waitFavSigner(this.fwv, 12000);
    if (!ready) {
      try { await this.plugin.probeDouyinFolders(this.fwv, "gallery-fwv-not-ready"); } catch (e) { /* ignore */ }
      this.setStatus("收藏夹页没打开（可能遇到抖音验证页），可点「刷新列表」重试");
      return this.fwv;
    }
    this.fwvOk = true;
    this.plugin._favFwvOk = true;
    return this.fwv;
  }

  async navWv(wv, url, waitMs) {
    try {
      if (typeof wv.loadURL === "function") await wv.loadURL(url);
      else wv.setAttribute("src", url);
    } catch (e) {
      try { wv.setAttribute("src", url); } catch (e2) { /* ignore */ }
    }
    await new Promise((r) => setTimeout(r, waitMs || 3000));
  }

  async loadFolderList() {
    if (this.foldersLoading) return;
    this.foldersLoading = true;
    try {
      const wv = await this.ensureFolderWv();
      if (!wv || !this.fwvOk) {
        try { await this.plugin.probeDouyinFolders(this.fwv || wv, "gallery-fwv-unready"); } catch (e) { /* ignore */ }
        return;
      }
      // 接口优先：/collects/list/ 返回的夹 id 一定准确；
      // DOM 页面扫描在抖音改版后可能抓到错 id（→ 按错的夹 id 取视频 = 串夹）
      try {
        const apiList = await this.plugin.apiDouyinFolders(wv).catch(() => null);
        if (apiList && apiList.ok && apiList.folders && apiList.folders.length) {
          this.folders = apiList.folders;
          this.fillFolderSel();
          this.plugin.putFavCache({ folders: apiList.folders }).catch(() => {});
          try { this.plugin.prefetchFavFolders(wv).catch(() => {}); } catch (e) { /* ignore */ }
          if (!this.maybeAutoPickFolder(this.folders)) {
            this.setStatus(`收藏夹 ${this.folders.length} 个｜选一个，或选「全部收藏」`);
          }
          return;
        }
      } catch (e) { /* 接口失败走 DOM 扫描兜底 */ }
      // 就停在普通收藏页：loadDouyinFolders 会自己点「收藏夹」tab。
      // （不再默认导航到 showSubTab 深链，深链容易掉进验证码中间页）
      let list = await this.plugin.loadDouyinFolders(wv);
      if (!list || !list.length) {
        await new Promise((r) => setTimeout(r, 4000));
        list = await this.plugin.loadDouyinFolders(wv);
      }
      if (!list || !list.length) {
        // 兜底：部分账号只有深链才会渲染收藏夹，试一次再回来
        await this.navWv(wv, this.plugin.douyinFolderUrl(), 3500);
        list = await this.plugin.loadDouyinFolders(wv);
        await this.navWv(wv, "https://www.douyin.com/user/self?showTab=favorite_collection", 2000);
      }
      if (!list || !list.length) {
        try { await this.plugin.probeDouyinFolders(wv, "gallery-empty-after-fallback"); } catch (e) { /* ignore */ }
      }
      if (list && list.length) {
        this.folders = list;
        this.fillFolderSel();
        this.plugin.putFavCache({ folders: list }).catch(() => {});
        try { this.plugin.prefetchFavFolders(wv).catch(() => {}); } catch (e) { /* ignore */ }
        // 默认选中收藏夹列表里的第一个（用户没手动选过时）
        this.maybeAutoPickFolder(this.folders);
        const cur = (this.statusEl && this.statusEl.textContent) || "";
        if (/正在连接抖音|已连上抖音/.test(cur)) {
          this.setStatus(this.picked
            ? `已载入 ${favCountLabel(this.items.length, this.total)}｜收藏夹 ${list.length} 个｜勾选后点「生成笔记」`
            : `收藏夹 ${list.length} 个｜正在载入…`);
        }
      }
    } finally {
      this.foldersLoading = false;
    }
  }

  async switchSource(id) {
    const fid = String(id || "");
    if (fid === "__none") {
      // 用户改回占位项：收起选择，清空列表等待选夹
      if (!this.picked) return;
      this.picked = false;
      this._loadGen = (this._loadGen || 0) + 1;
      this._loadSource = "";
      this.loading = false;
      this.source = "";
      this.sourceName = "";
      this.selected.clear();
      this.items = [];
      this.byId.clear();
      this.cursor = 0;
      this.hasMore = true;
      this.total = 0;
      this.setStatus("先在上方选择一个收藏夹（或选「全部收藏」）");
      this.renderGrid();
      return;
    }
    if (this.picked && fid === this.source) return;
    // 换夹 = 作废所有在飞请求：晚到的旧结果不许再写进列表/缓存（0.9.16 串夹根因）
    this._loadGen = (this._loadGen || 0) + 1;
    this._loadSource = "";
    this.loading = false;
    this.picked = true;
    this.source = fid;
    this.selected.clear();
    this.items = [];
    this.byId.clear();
    this.cursor = 0;
    this.hasMore = true;
    this.total = 0;
    this._cacheShown = false;
    if (!fid) this.sourceName = "全部收藏";
    else {
      const folder = this.folders.find((f) => f.id === fid);
      this.sourceName = folder ? (folder.name || "收藏夹") : "收藏夹";
      if (folder && folder.total) this.total = Number(folder.total) || 0;
    }
    // 该分类有缓存就秒开，随后再刷新
    try { this.plugin.touchFavRecent(fid); } catch (e) { /* ignore */ }
    try { this.applyCache(this.plugin.getFavCacheSync()); } catch (e) { /* ignore */ }
    this.renderGrid();
    if (this.moreBtn) { this.moreBtn.setText("加载更多"); this.moreBtn.disabled = false; }
    if (!this.ready) {
      // 第二次打开窗口时签名器可能还没就绪：等连接就绪再读，而不是静默放弃
      this.setStatus(`正在连接抖音，连上后自动读取「${this.sourceName}」…`);
      const t0 = Date.now();
      while (!this.ready && this.picked && String(this.source) === fid && Date.now() - t0 < 45000) {
        await new Promise((r) => setTimeout(r, 400));
      }
      if (!this.ready) { this.setStatus("抖音连接超时，请关闭窗口重新打开"); return; }
      if (!this.picked || String(this.source) !== fid) return;
    }
    if (!fid) { await this.loadPage(); return; }
    if (!this.folders.find((f) => f.id === fid)) { this.setStatus("收藏夹信息丢失，请点「刷新列表」重来"); return; }
    if (this._cacheShown) {
      // 缓存只当占位：仍然从接口第 1 页整体重建，避免旧顺序/已删的视频造成错位或空洞
      this.cursor = 0;
      this.hasMore = true;
    }
    this.setStatus(this.items.length
      ? `已显示 ${this.items.length} 条缓存，正在刷新…`
      : `正在读取「${this.sourceName}」…`);
    await this.loadPage();
  }

  async loadPage(opts) {
    opts = opts || {};
    if (!this.ready || !this.hasMore) return;
    if (!this.picked) return;
    const inFolder = !!this.source;
    // 本次请求认领的夹：之后每个 await 回来都核对「夹没换、请求没被作废」，
    // 否则上一夹的晚到结果会被记到新夹名下（0.9.16 串夹的根因）。
    let runSource = String(this.source || "");
    if (this.loading && this._loadSource === runSource) return;   // 同一夹的请求还在飞，别重复发
    const runGen = (this._loadGen = (this._loadGen || 0) + 1);
    const alive = () => this._loadGen === runGen && String(this.source || "") === runSource && this.picked;
    this._loadSource = runSource;
    this.loading = true;
    this.plugin._favLoadUntil = Date.now() + 20000;   // 预取看到这个就让路，别和前台抢请求
    this.moreBtn.setText("正在加载…");
    this.moreBtn.disabled = true;
    try {
      let res;
      let via = "";
      if (inFolder) {
        // 直连失败过一次 → 10 分钟内直接走兜底：签名器等待每次 30 秒起步，比兜底还慢
        const apiDown =
          Number(this.plugin._favApiDownUntil || 0) > Date.now() && !opts.force;
        const wv2 = this.fwv || this.wv;
        if (apiDown) {
          res = { ok: false, err: "api-down" };
          this.setStatus("直连上次没通，这次直接走兜底（更快）…");
        } else {
        // 优先直连接口（/collects/video/list/，与收藏夹归属表同一通道，实测可用）；
        // 点击自动化（点开收藏夹卡片抓 aweme_list）仅作兜底——抖音改版后 React/DOM 选择器易失效。
        res = await this.plugin.apiDouyinFolderItems(wv2, this.source, this.cursor, 20)
          .catch((e) => ({ ok: false, err: String((e && e.message) || e) }));
        if (!alive()) return;
        if (res && res.ok) via = "api";
        if (!res || !res.ok) {
          // 该夹 id 可能来自旧的页面扫描或过期缓存：按名称从接口重新解析一次 id 再试
          try {
            const fl = await this.plugin.apiDouyinFolders(wv2).catch(() => null);
            if (!alive()) return;
            const hit = ((fl && fl.ok && fl.folders) || []).find((f) => f && String(f.name || "") === String(this.sourceName || ""));
            if (hit && hit.id && String(hit.id) !== String(this.source)) {
              const res2 = await this.plugin.apiDouyinFolderItems(wv2, hit.id, this.cursor, 20).catch(() => null);
              if (!alive()) return;
              if (res2 && res2.ok) {
                res = res2; via = "api"; this.source = String(hit.id);
                runSource = String(hit.id);   // 夹 id 换了但仍是同一个夹，继续按新 id 记账
                if (this._loadSource !== runSource) this._loadSource = runSource;
                // 同步纠正夹列表里的 id，下次直接用对的
                const fhit = this.folders.find((f) => String(f.name || "") === String(this.sourceName || ""));
                if (fhit) fhit.id = String(hit.id);
              }
            }
          } catch (e) { /* 解析失败就走原兜底 */ }
        }
        }
        if (via === "api") this.plugin._favApiDownUntil = 0;
        else if (!apiDown) this.plugin._favApiDownUntil = Date.now() + 10 * 60 * 1000;
        if ((!res || !res.ok)) {
          const tap = await this.plugin.fetchDouyinFolderPage(wv2, this.source, this.cursor, 20, { totalHint: this.total });
          if (!alive()) return;
          if (tap && tap.ok) { res = tap; via = "tap"; }
        }
      } else {
        res = await this.plugin.fetchDouyinFavPage(this.wv, this.cursor, 20);
        if (!alive()) return;
        if (res && res.ok) via = "fav";
      }
      if (!res || !res.ok) {
        const msg = (res && (res.err || res.status)) || "未知错误";
        if (res && res.blocked) {
          this.plugin.notifyDouyinExpired("同步收藏被 403 拦截");
          this.setStatus("抖音风控拦了一次，等 20 秒自动重试…（如果一直这样，多半是登录过期，点提示重新登录）");
        }
        else this.setStatus(`读取${inFolder ? `「${this.sourceName}」` : ""}失败：${msg}（可点「连接抖音 / 登录」重新登录后刷新）`);
        if (res && res.blocked) {
          await new Promise((r) => setTimeout(r, 20000));
          if (!alive()) return;
          if (this._loadSource === runSource) { this._loadSource = ""; this.loading = false; }
          if (this.moreBtn) { this.moreBtn.setText("加载更多"); this.moreBtn.disabled = false; }
          return this.loadPage(opts);
        }
        if (inFolder && !this.items.length) {
          this.setStatus(`没能读到「${this.sourceName}」里的视频：${msg}。为避免把别的收藏夹混进来，不再从页面抓取——点「加载更多」重试，或先点「连接抖音 / 登录」后回到这里刷新。`);
        } else if (!inFolder && res && res.blocked) {
          this.plugin.notifyDouyinExpired("收藏列表被 403 拦截");
          this.setStatus("抓收藏被抖音挡回了：多半是登录过期。点右上「连接抖音 / 登录」重新扫码，成功后回到这里点「刷新列表」。");
        } else if (inFolder && this._cacheShown && this.items.length) {
          this.setStatus(`刷新「${this.sourceName}」失败：${msg}｜先显示上次的缓存（${Math.max(1, Math.round((Date.now() - (this.cachedAt || 0)) / 60000))} 分钟前），点「加载更多」重试`);
        }
        return;
      }
      if (!alive()) return;
      if (res.total) this.total = Number(res.total) || this.total;
      if (inFolder && via === "api" && this.cursor === 0) {
        // 直连接口第 1 页 = 唯一事实来源：整体重建，冲掉任何预铺/兜底路径可能残留的串夹条目
        this.items = (res.items || []).filter((it) => it && it.id);
        this.byId.clear();
        for (const it of this.items) this.byId.set(it.id, it);
      } else {
        const fresh = (res.items || []).filter((it) => it && it.id && !this.byId.has(it.id));
        for (const it of fresh) {
          this.byId.set(it.id, it);
          this.items.push(it);
        }
      }
      this.cursor = Number(res.cursor) || 0;
      this.hasMore = !!res.hasMore;
      // tap 兜底常常只抓到部分（页面还没请求到某页）：夹总数已知且没抓满 → 保持「还能再试」
      if (inFolder && via === "tap" && this.total && this.items.length < this.total) this.hasMore = true;
      // 页面兜底只能抓到已渲染的那一屏（通常 ≤60 条），和夹总数对不上时如实说明
      const capHint = favCapHint(inFolder, via, this.total, this.items.length);
      this.setStatus(`${inFolder ? `「${this.sourceName}」` : ""}已载入 ${favCountLabel(this.items.length, this.total)}｜勾选后点「生成笔记」${capHint}`);
      this.renderGrid();
      // 落缓存：下次打开这个窗口直接铺出来。tap 结果也落盘——v0.9.15 起每条响应都按
      // collects_id 校验过归属，串夹风险已消除；不落盘就会让同一个夹每次打开都重走最慢路径。
      this._cacheShown = false;   // 已经是现读的数据，不再是缓存
      if (via === "api" || via === "fav" || (via === "tap" && inFolder && this.items.length)) {
        const keep = Math.min(this.items.length, 100);
        this.plugin.putFavCache({
          source: runSource,
          page: { items: this.items.slice(0, keep), cursor: Math.min(Number(this.cursor) || 0, keep), hasMore: this.hasMore, total: this.total, at: Date.now() }
        }).catch(() => {});
      }
      // 收藏夹模式：接口报的总数比已载入多就自动翻页拉满（打开一个夹就该看到夹里的全部视频）
      if (inFolder && via === "api" && this.hasMore && this.total && this.items.length < this.total) {
        for (let i = 0; i < 20 && this.hasMore && this.items.length < this.total; i++) {
          await new Promise((r) => setTimeout(r, 800));
          if (!alive()) break;
          this.plugin._favLoadUntil = Date.now() + 20000;
          let res2 = null;
          try {
            res2 = await this.plugin.apiDouyinFolderItems(this.fwv || this.wv, this.source, this.cursor, 20);
          } catch (e) { res2 = null; }
          if (!res2 || !res2.ok) break;
          if (res2.total) this.total = Number(res2.total) || this.total;
          const fresh2 = (res2.items || []).filter((it) => it && it.id && !this.byId.has(it.id));
          for (const it of fresh2) { this.byId.set(it.id, it); this.items.push(it); }
          this.cursor = Number(res2.cursor) || 0;
          this.hasMore = !!res2.hasMore;
          this.setStatus(`「${this.sourceName}」已载入 ${favCountLabel(this.items.length, this.total)}（自动翻页中…）｜勾选后点「生成笔记」`);
          this.renderGrid();
          const keepAuto = Math.min(this.items.length, 100);
          this.plugin.putFavCache({
            source: runSource,
            page: { items: this.items.slice(0, keepAuto), cursor: Math.min(Number(this.cursor) || 0, keepAuto), hasMore: this.hasMore, total: this.total, at: Date.now() }
          }).catch(() => {});
        }
      }
    } finally {
      if (this._loadSource === runSource) {
        this._loadSource = "";
        this.loading = false;
        if (this.moreBtn) {
          this.moreBtn.setText(this.hasMore ? "加载更多" : "没有更多了");
          this.moreBtn.disabled = !this.hasMore;
        }
      }
    }
  }

  /** 收藏夹正文兜底：接口没返回条目时，退回“页面 DOM 取 id + 逐条取详情”的老路子 */
  /** @deprecated 会抓到页面上任意 /video/ 链接（含别的夹/全部收藏），收藏夹模式已不再调用 */
  /* ---------- 列表渲染 ---------- */
  /** 点卡片：有笔记就打开，没有就先生成；同时弹出播放器 */
  async openItem(item) {
    if (this.busy) return;
    const url = `https://www.douyin.com/video/${item.id}`;
    const known = this.index[item.id];
    let path = known && this.app.vault.getAbstractFileByPath(known) ? known : "";
    if (!path) {
      this.busy = true;
      this.setStatus(`正在生成笔记：${this.plugin.favTitle(item)}（${this.mode === "heavy" ? "体积/转录，约 1-3 分钟" : "轻量"}）`);
      try {
        path = await this.plugin.importFavItem(item, this.mode, {
          summarize: this.plugin.settings.autoSummarize,
          transcribe: this.mode === "heavy",
          subFolder: this.source ? (this.sourceName || "") : "",
        });
        this.index[item.id] = path;
        await this.plugin.saveFavIndex(this.index);
      } catch (e) {
        const msg = (e && e.message) || String(e);
        this.setStatus(`❌ 生成失败：${msg}`);
        vnsNotice(`生成失败：${msg}（已记入失败清单，可重试）`, 8000);
        this.plugin.recordFavFailure({
          source: "单条生成", id: item.id, title: this.plugin.favTitle(item), msg,
          mode: this.mode, item: vnsSnapshotFavItem(item),
        });
        this.busy = false;
        return;
      }
      this.busy = false;
      this.renderGrid();
    }
    this.setStatus(`已打开：${path}`);
    await this.app.workspace.openLinkText(path, "", false);
    await this.plugin.playVideoUrl(url);
  }

  visibleItems() {
    // 逻辑抽到 filterFavItems（可单测），这里只把视图状态传进去，行为逐字未变
    return filterFavItems(this.items, { query: this.query, filter: this.filter, sort: this.sort, index: this.index });
  }

  renderGrid() {
    if (!this.gridEl) return;
    const list = this.visibleItems();
    this.gridEl.empty();
    this.plugin._coverImgs = new Map();   // 本次渲染的封面 img，下载完成后原地换热图（不重排）
    if (!list.length) {
      this.gridEl.createDiv({ cls: "vns-fav-empty", text: this.items.length ? "没有符合筛选条件的收藏——清空搜索词，或把筛选切回「全部」" : (this.picked ? "这个收藏夹还没载入内容，稍等或点「刷新列表」" : "先在上方选择一个收藏夹（或选「全部收藏」）") });
    }
    for (const item of list) {
      const done = this.index[item.id];
      const card = this.gridEl.createDiv({ cls: "vns-fav-card" });
      if (this.selected.has(item.id)) card.addClass("is-selected");
      if (done) card.addClass("is-done");
      if (item.type === "image") card.addClass("is-image");

      const thumb = card.createDiv({ cls: "vns-fav-thumb" });
      const check = thumb.createEl("input", { cls: "vns-fav-check", type: "checkbox" });
      check.checked = this.selected.has(item.id);
      check.onchange = () => {
        if (check.checked) this.selected.add(item.id); else this.selected.delete(item.id);
        card.toggleClass("is-selected", check.checked);
        this.updateSelInfo();
      };
      check.onclick = (ev) => ev.stopPropagation();
      const preview = () => new VnsFavPreviewModal(this.app, this.plugin, item, {
        done: this.index[item.id],
        onGenerate: async () => { this.generateOne(item, null); },
        onOpenNote: (path) => this.app.workspace.openLinkText(path, "", false),
      }).open();
      thumb.tabIndex = 0;
      thumb.setAttribute("role", "button");
      thumb.setAttribute("aria-label", `播放：${this.plugin.favTitle(item) || item.id}`);
      thumb.onclick = preview;
      thumb.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); preview(); } };
      // 只挂本地缓存封面（CSP 只放行 img-src app: data:）；没有就先给空 <img>，
      // prefetchCovers() 落盘后原地补 src，不要在这里标 broken
      const localCover = this.plugin.coverLocalPath(item.id);
      const src = localCover ? this.app.vault.adapter.getResourcePath(localCover) : "";
      const img = thumb.createEl("img", { attr: { loading: "lazy", src: src, alt: "" } });
      thumb.addClass("has-img");   // CSS 不用 :has(img)：JS 打标记（Obsidian 样式检查警告 :has）
      img.onerror = () => { try { img.remove(); thumb.removeClass("has-img"); } catch (e) { /* ignore */ } thumb.addClass("is-broken"); };
      if (!localCover && this.plugin.settings.favCoverCache !== false) {
        this.plugin._coverImgs.set(String(item.id), img);   // 落盘后原地换成本地图
      }
      if (item.dur) thumb.createSpan({ cls: "vns-fav-dur", text: fmtTime(item.dur) });
      if (item.type === "image") thumb.createSpan({ cls: "vns-fav-tagtype", text: "图文" });
      if (done) thumb.createSpan({ cls: "vns-fav-donetag", text: "已生成" });

      const body = card.createDiv({ cls: "vns-fav-body" });
      const titleText = this.plugin.favTitle(item) || item.id;
      const titleEl = body.createDiv({ cls: "vns-fav-title", text: titleText });
      titleEl.setAttribute("title", titleText);
      titleEl.tabIndex = 0;
      titleEl.setAttribute("role", "button");
      titleEl.setAttribute("aria-label", `播放：${titleText}`);
      titleEl.onclick = preview;
      titleEl.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); preview(); } };
      const meta = body.createDiv({ cls: "vns-fav-meta-line" });
      meta.createSpan({ cls: "vns-fav-author", text: `@${item.author || "抖音"}` });
      if (item.digg) {
        const st = meta.createSpan({ cls: "vns-fav-stat" });
        setIcon(st, "thumbs-up"); st.setAttribute("aria-hidden", "true");
        st.createSpan({ text: this.plugin.favNum(item.digg) });
      }
      if (item.comment) {
        const st = meta.createSpan({ cls: "vns-fav-stat" });
        setIcon(st, "message-circle"); st.setAttribute("aria-hidden", "true");
        st.createSpan({ text: this.plugin.favNum(item.comment) });
      }

      // 双击卡片空白处 = 直接生成；勾选框/缩略图/标题/按钮上的双击不触发（否则会误启动转录/摘要）
      card.ondblclick = (ev) => {
        if (ev && ev.target && ev.target.closest
          && ev.target.closest("button, input, select, a, .vns-fav-thumb, .vns-fav-title, .vns-fav-check, .vns-fav-card-actions")) return;
        if (this.index[item.id]) return;
        this.generateOne(item, null);
      };
      const acts = body.createDiv({ cls: "vns-fav-card-actions" });
      const one = acts.createEl("button", { cls: "is-accent", text: done ? "打开笔记" : "生成" });
      if (done) one.onclick = () => this.app.workspace.openLinkText(done, "", false);
      else one.onclick = () => this.generateOne(item, one);
      if (done) {
        // 已经生成过：给一个显式的「重新生成」——原地替换自动区段，手写内容保留
        const again = acts.createEl("button", { cls: "is-ghost", text: "重新生成" });
        again.onclick = () => this.generateOne(item, again, { force: true });
      }
      const openLink = acts.createEl("button", { cls: "is-ghost", text: "打开" });
      openLink.onclick = () => this.plugin.playVideoUrl(`https://www.douyin.com/video/${item.id}`);
    }
    if (list.length && this.plugin.settings.favCoverCache !== false) this.plugin.prefetchCovers(this.items).catch(() => {});
    const doneCount = this.items.filter((it) => !!this.index[it.id]).length;
    this.countEl.setText(`${this.items.length}${this.total ? "/" + this.total : ""} 条`);
    this.updateSelInfo();
  }

  updateSelInfo() {
    const n = this.selected.size;
    this.selInfoEl.setText(n ? `已选 ${n} 条` : "未选择");
    if (this.busy) {
      // 生成中：按钮变成「停止」，随时能中断这批任务
      this.genBtn.setText("停止生成");
      this.genBtn.disabled = false;
      return;
    }
    this.genBtn.setText(n ? `生成选中（${n}）` : "生成笔记");
    this.genBtn.disabled = !n;
  }

  toggleSelectVisible(on) {
    for (const item of this.visibleItems()) {
      if (on) this.selected.add(item.id); else this.selected.delete(item.id);
    }
    this.renderGrid();
  }

  /* ---------- 生成 ---------- */
  async generateOne(item, btn, opts) {
    if (this.busy) return;
    if ((this.plugin.settings.autoSummarize || this.plugin.settings.deepNotes) && !this.plugin.hasLlm()) {
      if (!(await this.plugin.ensureModel())) return;
    }
    this.busy = true;
    const startedAt = Date.now();
    const tot0 = JSON.parse(JSON.stringify((this.plugin.settings.tokenUsage || {}).total || {}));
    const label = btn ? btn.getText() : "";
    const liveId = `douyin:${item.id}`;
    this.plugin.noteJobStart(liveId, `生成笔记：${this.plugin.favTitle(item)}`, "抓文案 / 转录 / 生成", "抖音收藏");
    let liveDone = false;
    const finishLive = (patch) => {
      if (liveDone) return;
      liveDone = true;
      try { this.plugin.noteJobFinish(liveId, patch); } catch (e) { /* ignore */ }
    };
    if (btn) { btn.setText("处理中…"); btn.disabled = true; }
    try {
      this.setStatus(`正在生成：${this.plugin.favTitle(item)}（${this.mode === "heavy" ? "下载视频 + 转录，可能要几分钟" : "轻量"}）`);
      this.plugin.setStatusBar(`正在生成：${this.plugin.favTitle(item)}`);
      const path = await this.plugin.importFavItem(item, this.mode, {
        summarize: this.plugin.settings.autoSummarize,
        transcribe: this.mode === "heavy",
        subFolder: this.source ? (this.sourceName || "") : "",
        smart: true,   // 单条生成：转录拿不到东西时允许改走画面笔记
        force: !!(opts && opts.force),   // 「重新生成」：原地更新，手写内容保留
      });
      this.index[item.id] = path;
      await this.plugin.saveFavIndex(this.index);
      this.selected.delete(item.id);
      await this.plugin.stampNoteCost(path, startedAt, tot0);
      finishLive({ state: "done", stage: "完成", path: path || "" });
      this.setStatus(`笔记生成好了：${path}`);
      vnsNotice(`笔记生成好了：${path}\n（用时和 token 消耗写在笔记顶部）`, 6000);
    } catch (e) {
      const msg = (e && e.message) || String(e);
      finishLive({ state: "error", msg });
      this.setStatus(`这条没成：${msg}｜双击卡片可以重试，或换「轻量」模式`);
      vnsNotice(`这条没成：${msg}\n下一步：双击卡片重试，或把模式切成「轻量」。`, 10000);
    } finally {
      if (!liveDone) finishLive({ state: "error", msg: "生成中断" });
      this.busy = false;
      this.plugin.setStatusBar("");
      if (btn) { btn.setText(label || "生成"); btn.disabled = false; }
      this.renderGrid();
    }
  }

  async generateSelected() {
    if (this.busy) return;
    if (this.plugin._job && this.plugin._job.running) { vnsNotice("已有批量任务在运行，等它结束或到控制台停止后再开", 6000); return; }
    const ids = Array.from(this.selected);
    if (!ids.length) return;
    this.busy = true;
    this.cancelled = false;
    this.updateSelInfo();   // 按钮此刻变成「停止生成」并保持可点
    let ok = 0;
    let fail = 0;
    const failed = [];
    // 任务中心：把这一批登记进去，工作台 → 任务中心 可查看队列/进度/失败
    const jobList = ids.map((id) => this.byId.get(id)).filter(Boolean);
    const tok0 = (this.plugin.settings.tokenUsage || {}).total || {};
    this.plugin.jobStart({
      kind: "抖音收藏 · 批量生成",
      total: jobList.length,
      list: jobList,
      names: jobList.map((it) => this.plugin.favTitle(it)),
      mode: this.mode,
    });
    try {
      let started = 0;
      let dirty = false;
      // 常驻 worker 在的话 GPU 侧本来就是串行的，并发提到 3 只多跑网络/摘要；没有 worker 时要
      // 起独立进程（每个都加载 large-v3，约 3 GB 显存），维持 2 避免爆显存
      const conc = (this.plugin._asrWorker && !this.plugin._asrWorker.dead) ? 3 : 2;
      await mapLimit(ids, conc, async (id) => {
        if (this.cancelled) return;
        const item = this.byId.get(id);
        if (!item) return;
        started += 1;
        this.setStatus(`批量生成 ${started}/${ids.length}：${this.plugin.favTitle(item)}`);
        this.plugin.jobUpdate(item.id, { state: "running", stage: this.mode === "heavy" ? "下载/转录/生成" : "抓文案/生成" });
        try {
          const path = await this.plugin.importFavItem(item, this.mode, {
            summarize: this.plugin.settings.autoSummarize,
            transcribe: this.mode === "heavy",
            subFolder: this.source ? (this.sourceName || "") : "",
          });
          this.index[item.id] = path;
          this.selected.delete(item.id);
          dirty = true;
          ok += 1;
          this.plugin.jobUpdate(item.id, { state: "done", stage: "完成", path });
        } catch (e) {
          const msg = (e && e.message) || String(e);
          // P0 自动降级：抓不到视频 / 登录态问题时，这条改用轻量模式再试一次（每条只降级一次）
          let hit = null;
          try { hit = this.plugin.health ? this.plugin.health.noteFailure(msg) : null; } catch (e2) { hit = null; }
          if (hit && hit.degrade && !item.__vnsDegraded) {
            item.__vnsDegraded = true;
            try {
              this.setStatus(`降级重试：${this.plugin.favTitle(item)}`);
              const path2 = await this.plugin.importFavItem(item, "light", { summarize: this.plugin.settings.autoSummarize });
              this.index[item.id] = path2;
              this.selected.delete(item.id);
              dirty = true;
              ok += 1;
              this.plugin.jobUpdate(item.id, { state: "done", stage: "降级为轻量完成", path: path2 });
              return;
            } catch (e3) { /* 降级也失败，继续按原来的失败记录 */ }
          }
          fail += 1;
          failed.push({ id: item.id, title: this.plugin.favTitle(item), msg });
          console.debug("[vns] 批量生成失败", item.id, msg);
          this.plugin.jobUpdate(item.id, { state: "error", stage: "", msg });
          this.plugin.recordFavFailure({
            source: "批量生成", id: item.id, title: this.plugin.favTitle(item), msg,
            mode: this.mode, item: vnsSnapshotFavItem(item),
          });
        }
        // 并发时不要每条都整墙重建，收尾统一刷一次
      });
      if (dirty) await this.plugin.saveFavIndex(this.index);
      if (this.cancelled) this.setStatus(`已停止：已完成 ${ok} / ${ids.length}`);
    } finally {
      this.busy = false;
    }
    const tok1 = (this.plugin.settings.tokenUsage || {}).total || {};
    const used = Math.max(0, (Number(tok1.input || 0) + Number(tok1.output || 0)) - (Number(tok0.input || 0) + Number(tok0.output || 0)));
    this.plugin.jobEnd({ tokens: used });
    const tail = this.cancelled ? "（已手动停止）" : "";
    this.setStatus(`批量完成${tail}：成功 ${ok} 篇${fail ? `，失败 ${fail} 篇（见下方清单）` : ""}`);
    this.failed = fail ? failed : null;
    if (!fail && ok) vnsNotice(`抖音收藏：生成 ${ok} 篇笔记`, 6000);
    this.renderFailed();
    this.renderHealth();
    this.renderGrid();
  }

  /** 平台健康横幅：有问题才出现，每条带「去修复」 */
  renderHealth() {
    if (!this.healthEl) return;
    this.healthEl.empty();
    let rows = [];
    try { rows = this.plugin.health ? this.plugin.health.rows() : []; } catch (e) { rows = []; }
    this.healthEl.toggleClass("is-empty", !rows.length);
    for (const r of rows) {
      const row = this.healthEl.createDiv({ cls: "vns-health-row" });
      row.createSpan({ cls: "vns-health-dot" });
      row.createSpan({ cls: "vns-health-label", text: r.label });
      row.createSpan({ cls: "vns-health-title", text: r.title });
      row.createSpan({ cls: "vns-health-time", text: PlatformHealth.ago(r.at) });
      if (r.fix) row.createSpan({ cls: "vns-health-fix-text", text: r.fix });
      const btn = row.createEl("button", { cls: "vns-health-btn", text: "去修复" });
      btn.onclick = () => this.plugin.repairHealth(r.where);
    }
  }

  /** 批量失败明细：留在窗口里（不再只是一条 12 秒就消失的提示），可整体重试 */
  renderFailed() {
    if (!this.failEl) return;
    const list = this.failed || [];
    this.failEl.empty();
    this.failEl.toggleClass("is-empty", !list.length);
    if (!list.length) return;
    const head = this.failEl.createDiv({ cls: "vns-fav-fail-head" });
    head.createEl("span", { cls: "vns-fav-fail-title", text: `${list.length} 条没生成成功` });
    const retryAll = head.createEl("button", { text: "重试失败项", cls: "mod-cta" });
    retryAll.onclick = () => this.retryFailed();
    const globalBtn = head.createEl("button", { text: "失败清单（全局）" });
    globalBtn.onclick = () => this.plugin.openFailures && this.plugin.openFailures();
    const dismiss = head.createEl("button", { text: "知道了" });
    dismiss.onclick = () => { this.failed = null; this.renderFailed(); };
    for (const f of list) {
      const row = this.failEl.createDiv({ cls: "vns-fav-fail-row" });
      row.createSpan({ cls: "vns-fav-fail-name", text: f.title || f.id || "" });
      row.createSpan({ cls: "vns-fav-fail-msg", text: f.msg || "" });
    }
  }

  /** 重试失败项：把失败 id 放回选中集，再跑一遍批量 */
  async retryFailed() {
    if (this.busy || !this.failed || !this.failed.length) return;
    const ids = new Set(this.failed.map((f) => f.id).filter(Boolean));
    this.failed = null;
    if (!ids.size) { this.renderFailed(); return; }
    this.selected = new Set([...this.selected, ...ids]);
    this.renderFailed();
    await this.generateSelected();
  }
}
