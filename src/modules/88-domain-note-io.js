/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：面板缓存 / 字幕文件 / 备份 / 进度 / 索引 / 习惯。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsNoteIoDomain = {
  /** 播放器下方面板的数据（概要 + 时间戳）存放在隐藏目录 .vns/panels */
  panelCacheDir() { return ".vns/panels"; },

  /** 分集字幕（WebVTT）单独放 .vns/subs：键与 panels/ 同一套，但内容不是 JSON，混在一起不好清理 */
  subsCacheDir() { return ".vns/subs"; },

  /** 笔记备份目录：每次覆盖前把旧版本整篇存一份，出错能捞回来 */
  backupDir() { return ".vns/backup"; },

  panelKey(link) {
    return linkCacheKey(link);   // B 站第 2 集起带 -p{n}，各集的概要 / 逐字稿互不串
  },

  subtitleVttPath(link) { return `${this.subsCacheDir()}/${subtitleFileName(link)}`; },

  /** 字幕文件给 <track src> 用的 URL（app:// 形式；vault 相对路径浏览器不认） */
  subtitleVttUrl(link) {
    try {
      const adapter = this.app.vault.adapter;
      if (!adapter || typeof adapter.getResourcePath !== "function") return "";
      return adapter.getResourcePath(this.noteSubtitlePath(link) || this.subtitleVttPath(link));
    } catch (e) { return ""; }
  },

  noteSubtitlePath(link) {
    const path = this.lookupNote(link?.url);
    const note = path && this.app.vault.getAbstractFileByPath(path);
    const value = note && this.app.metadataCache.getFileCache(note)?.frontmatter?.字幕;
    const raw = typeof value === "string" && /^\[\[([^|\]]+\.vtt)(?:\|[^\]]+)?\]\]$/i.exec(value)?.[1];
    const file = raw && (this.app.vault.getAbstractFileByPath(raw) || this.app.metadataCache.getFirstLinkpathDest?.(raw, path));
    return file instanceof TFile ? file.path : "";
  },

  async readSubtitleVtt(link) {
    try {
      const adapter = this.app.vault.adapter;
      const path = this.noteSubtitlePath(link) || this.subtitleVttPath(link);
      if (!(await adapter.exists(path))) return "";
      return await adapter.read(path);
    } catch (e) { swallow("读字幕 VTT", e); return ""; }
  },

  /** 播放器「字幕」按钮用：没有就抓一次（走 yt-dlp，抓到即落盘），返回 vtt 路径或空串 */
  async ensureSubtitleVtt(link) {
    const exist = await this.readSubtitleVtt(link).catch(() => "");
    if (exist) return this.noteSubtitlePath(link) || this.subtitleVttPath(link);
    if (!["bilibili", "youtube", "tiktok"].includes(link && link.kind)) return "";
    const tr = await this.fetchTranscript(link).catch(() => []);
    if (!tr || !tr.length) return "";
    const again = await this.readSubtitleVtt(link).catch(() => "");
    return again ? this.subtitleVttPath(link) : "";
  },

  /** 把平台字幕（原始 WebVTT）落盘：分集各自一份，复看 / 切集都能直接挂字幕轨 */
  async saveSubtitleVtt(link, raw) {
    const text = String(raw || "");
    if (!text.trim() || text.indexOf("WEBVTT") < 0) return "";
    try {
      const adapter = this.app.vault.adapter;
      const dir = this.subsCacheDir();
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      const path = this.subtitleVttPath(link);
      const prev = (await adapter.exists(path)) ? await adapter.read(path) : "";
      if (prev !== text) await adapter.write(path, text);
      if (!this._subsPruneAt || Date.now() - this._subsPruneAt > 10 * 60 * 1000) {
        this._subsPruneAt = Date.now();
        this.pruneSubs().catch(() => {});
      }
      return path;
    } catch (e) {
      console.debug("[vns] 字幕落盘失败", e && e.message);
      return "";
    }
  },

  /** 字幕缓存只保留最近 300 份，别无限长 */
  async pruneSubs(keep = 300) {
    try {
      const adapter = this.app.vault.adapter;
      const dir = this.subsCacheDir();
      if (!(await adapter.exists(dir))) return;
      const listing = await adapter.list(dir);
      const files = (listing && listing.files) || [];
      if (files.length <= keep) return;
      const withTime = [];
      for (const f of files) {
        try {
          const st = await adapter.stat(f);
          withTime.push({ f, t: (st && st.mtime) || 0 });
        } catch (e) { /* ignore */ }
      }
      withTime.sort((a, b) => a.t - b.t);
      for (const old of withTime.slice(0, Math.max(0, withTime.length - keep))) {
        try { await adapter.remove(old.f); } catch (e) { /* ignore */ }
      }
    } catch (e) { /* 清理失败不影响主流程 */ }
  },

  /** 覆盖前备份整篇旧笔记到 .vns/backup/<时间戳>/；只留最近 20 批 */
  async backupNote(path, text) {
    try {
      const adapter = this.app.vault.adapter;
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
      const dir = `${this.backupDir()}/${stamp}`;
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      const name = String(path || "note.md").split("/").pop();
      await adapter.write(`${dir}/${name}`, String(text || ""));
      this.pruneBackups().catch(() => {});
      return `${dir}/${name}`;
    } catch (e) {
      console.debug("[vns] 备份失败", e && e.message);
      return "";
    }
  },

  async pruneBackups(keep = 20) {
    try {
      const adapter = this.app.vault.adapter;
      const root = this.backupDir();
      if (!(await adapter.exists(root))) return;
      const listing = await adapter.list(root);
      const dirs = ((listing && listing.folders) || []).slice().sort();
      for (const d of dirs.slice(0, Math.max(0, dirs.length - keep))) {
        try { await adapter.rmdir(d, true); } catch (e) { /* ignore */ }
      }
    } catch (e) { /* 清理失败不影响主流程 */ }
  },

  async savePanelData(link, data) {
    try {
      const adapter = this.app.vault.adapter;
      const dir = this.panelCacheDir();
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      const path = `${dir}/${this.panelKey(link)}.json`;
      await adapter.write(path, JSON.stringify(Object.assign({ url: link.url, updated: Date.now() }, data)));
      // 每个视频一个 JSON（含完整逐字稿），不清理会一直长；顺手收拾，最多 10 分钟跑一次
      if (!this._panelPruneAt || Date.now() - this._panelPruneAt > 10 * 60 * 1000) {
        this._panelPruneAt = Date.now();
        this.prunePanelCache().catch(() => {});
      }
    } catch (e) { console.debug("[vns] 面板数据保存失败", e.message); }
  },

  /** 面板缓存上限：超过 240 个就按修改时间删到 200（删掉的只是播放器下方那点概要/时间戳，重新生成会再写回来） */
  async prunePanelCache() {
    try {
      const adapter = this.app.vault.adapter;
      const dir = this.panelCacheDir();
      if (!(await adapter.exists(dir))) return;
      const listed = await adapter.list(dir);
      const jsons = (listed.files || []).filter((f) => /\.json$/i.test(f));
      const drop = panelPruneCount(jsons.length);
      if (!drop) return;
      const stats = await Promise.all(jsons.map(async (f) => {
        try { const st = await adapter.stat(f); return { f, t: (st && st.mtime) || 0 }; } catch (e) { return { f, t: 0 }; }
      }));
      stats.sort((a, b) => a.t - b.t);
      for (const it of stats.slice(0, drop)) {
        try { await adapter.remove(it.f); } catch (e) { /* 单个删不掉不影响其它 */ }
      }
      console.debug(`[vns] 面板缓存已清理：${jsons.length} → ${jsons.length - drop}`);
    } catch (e) {
      console.debug("[vns] 面板缓存清理失败", e && e.message);
    }
  },

  async loadPanelData(link) {
    try {
      const adapter = this.app.vault.adapter;
      const path = `${this.panelCacheDir()}/${this.panelKey(link)}.json`;
      if (!(await adapter.exists(path))) return null;
      return JSON.parse(await adapter.read(path));
    } catch (e) { swallow("读面板缓存", e); return null; }
  },

  /** 收藏条目标题：取文案首行（去掉 @ 和话题），没有就用作者+ID */
  favTitle(item) {
    const first = String(item.desc || "").split("\n").map((s) => s.trim()).filter(Boolean)[0] || "";
    let clean = first
      .replace(/#[^\s#]+/g, "")
      .replace(/@[^\s@]+/g, "")
      .replace(/\[[^\]]*R\]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    // 取第一个句读之前，避免标题是半句话
    const m = clean.match(/^(.{6,40}?)[。！？!?，,｜|；;]/);
    if (m && m[1].trim().length >= 6) clean = m[1].trim();
    clean = clean.replace(/[。，、；：,;:]+$/, "").trim();
    if (clean.length > 36) {
      const head = clean.slice(0, 36);
      const sp = Math.max(head.lastIndexOf(" "), head.lastIndexOf("\u3000"));
      clean = sp >= 8 ? head.slice(0, sp) : head;
      clean = clean.replace(/[^\u4e00-\u9fa5A-Za-z0-9]+$/, "");
    }
    if (clean.length >= 4) return clean;
    const day = item.time ? new Date(item.time * 1000).toISOString().slice(0, 10) : "";
    return `${item.author || "抖音"}${day ? ` ${day}` : ""}`.trim();
  },

  favNum(n) {
    const v = Number(n) || 0;
    if (v >= 100000000) return `${(v / 100000000).toFixed(1)}亿`;
    if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
    return String(v);
  },

  /**
   * 老版本生成的抖音笔记正文第一行是「# 标题」（与文件名重复，阅读视图点它会折叠整篇）。
   * 这里把「正文开头那行 H1 恰好等于 frontmatter title 或文件名」的删掉，别的一概不动。
   */
  async stripNoteTitleDuplicates() {
    const files = this.app.vault.getMarkdownFiles();
    let changed = 0;
    for (const f of files) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (!fm || !fm.douyin_id) continue;
      const text = await this.app.vault.read(f);
      const m = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n([\s\S]*)$/);
      if (!m) continue;
      const rest = m[1];
      const head = rest.match(/^\s*#\s+(.+?)\s*\r?\n(?:\s*\r?\n)?/);
      if (!head) continue;
      const title = String(fm.title || f.basename || "").trim();
      const same = head[1].trim() === title || head[1].trim() === f.basename;
      if (!same) continue;
      const next = text.slice(0, text.length - rest.length) + rest.slice(head[0].length);
      await this.app.vault.modify(f, next);
      changed += 1;
    }
    vnsNotice(changed ? `已去掉 ${changed} 篇抖音笔记正文里的重复标题` : "没有需要处理的笔记（正文开头没有与标题重复的 H1）", 6000);
    return changed;
  },

  pickLocalVideo(cb) {
    new LocalChooserModal(this.app,
      () => new LocalVideoSuggest(this.app, cb).open(),
      () => this.pickLocalFileFromDisk(cb)).open();
  },

  askTime(current, duration, fullscreen) {
    if (!fullscreen) return new Promise((resolve) => new TimeModal(this.app, current, duration, resolve).open());
    return new Promise((resolve) => {
      const doc = fullscreen.ownerDocument;
      const dialog = fullscreen.createEl("dialog", { cls: "vns-timestamp-dialog", attr: { "aria-label": "打时间戳" } });
      dialog.createEl("h3", { text: "打时间戳" });
      let result = null;
      const onFullscreenChange = () => {
        if (doc.fullscreenElement !== fullscreen) dialog.close();
      };
      const description = TimeModal.renderFields(dialog, current, (stamp) => {
        result = stamp;
        dialog.close();
      }, () => dialog.close());
      dialog.addEventListener("close", () => {
        doc.removeEventListener("fullscreenchange", onFullscreenChange);
        dialog.remove();
        resolve(result);
      }, { once: true });
      dialog.showModal();
      doc.addEventListener("fullscreenchange", onFullscreenChange);
      description.focus();
    });
  },

  async insertIntoActiveNote(line, link) {
    let file = this.app.workspace.getActiveFile();
    const path = link && this.lookupNote(link.url);
    if (path) file = this.app.vault.getAbstractFileByPath(path);
    if (file?.extension !== "md") file = null;
    if (!file) {
      if (!link) throw new Error("没有可用笔记，先生成一篇");
      file = await this.importLink(link.url);
    }
    const add = (data) => {
      const marker = "## 时间戳";
      if (data.includes(marker)) return `${data.trimEnd()}\n${line}\n`;
      return `${data.trimEnd()}\n\n${marker}\n\n${line}\n`;
    };
    if (this.app.vault.process) await this.app.vault.process(file, add);
    else {
      const cur = await this.app.vault.read(file);
      await this.app.vault.modify(file, add(cur));
    }
  },

  /**
   * 视频笔记索引页（MOC）：把所有带 source 的视频笔记按平台分组列出来。
   * 纯 metadataCache 读，不打开任何文件。
   */
  async buildVideoNoteIndex() {
    const rows = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (!fm || !fm.source) continue;
      const platform = fm.platform || platformOf({ url: String(fm.source) });
      if (!platform) continue;
      rows.push({
        path: f.path,
        title: String(fm.title || f.basename),
        platform,
        duration: Number(fm.duration || 0),
        created: String(fm.created || ""),
        status: String(fm.note_status || ""),
      });
    }
    if (!rows.length) { vnsNotice("还没有视频笔记（先用链接生成几篇）", 6000); return; }
    const order = ["bilibili", "douyin", "youtube", "weixin", "local"];
    const label = { bilibili: "B站", douyin: "抖音", youtube: "YouTube", weixin: "公众号", local: "本地文件" };
    rows.sort((a, b) => (b.created || "").localeCompare(a.created || "") || a.title.localeCompare(b.title));

    const lines = ["---", "title: \"视频笔记索引\"", "tags:", "  - videos", "  - moc", "---", "",
      `# 视频笔记索引`, "",
      `共 ${rows.length} 篇，按平台分组、新的在前。由「Video Note Studio：生成视频笔记索引页」自动生成，重新生成会覆盖。`, ""];
    for (const p of order.concat([...new Set(rows.map((r) => r.platform))].filter((x) => !order.includes(x)))) {
      const group = rows.filter((r) => r.platform === p);
      if (!group.length) continue;
      lines.push(`## ${label[p] || p}（${group.length}）`, "");
      for (const r of group) {
        const dur = r.duration ? ` · ${fmtTime(r.duration)}` : "";
        const st = r.status === "stub" ? " · 未生成概要" : "";
        lines.push(`- [[${r.path.replace(/\.md$/, "")}|${r.title}]]${dur}${st}`);
      }
      lines.push("");
    }
    const dir = "_meta";
    await ensureFolder(this.app, dir);
    const path = normalizePath(`${dir}/视频笔记索引.md`);
    const text = lines.join("\n");
    const exist = this.app.vault.getAbstractFileByPath(path);
    if (exist instanceof TFile) await this.app.vault.modify(exist, text);
    else await this.app.vault.create(path, text);
    vnsNotice(`索引页已更新：${path}（${rows.length} 篇）`, 6000);
    try { await this.app.workspace.getLeaf("tab").openFile(this.app.vault.getAbstractFileByPath(path)); } catch (e) { /* ignore */ }
  },

  /** 打开知识库弹窗（索引 / 检索 / 问答实现在 src/modules/83-domain-kb.js） */
  openKb() {
    new VnsKnowledgeModal(this.app, this).open();
  },

  async timestampToNote() {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    if (leaf && leaf.view instanceof VideoPlayerView) return leaf.view.captureTimestamp();
    const stamp = await this.askTime(0, 0);
    if (!stamp) return;
    await this.insertIntoActiveNote(`- [${fmtTime(stamp.time)}]() ${stamp.description}`, null);
  },

  /* ---------- 元数据 / 转录 ---------- */
  hasLlm() { return !!(this.settings.magpieEnabled || this.settings.llmApiKey); },

  /** 使用帮助 / 更多功能：一个面板收掉所有「不常用但有用」的动作 */
  openHelp() { new VnsHelpModal(this.app, this).open(); },

  /** 抖音是否已登录（收藏夹 / 直链都靠这个 Cookie） */
  hasDouyinLogin() { return this.douyinCookieHasSession(this.settings.douyinCookieHeader); },

  /** 1.5.0：抓抖音被 403/风控挡回时，主动告诉用户「登录大概率过期了」，而不是让人对着空列表猜 */
  notifyDouyinExpired(reason) {
    const now = Date.now();
    if (now - (this._dyExpiredAt || 0) < 10 * 60 * 1000) return;
    this._dyExpiredAt = now;
    const who = this.hasDouyinLogin() ? "抖音登录可能过期了" : "还没登录抖音";
    const why = reason ? `（${String(reason).slice(0, 60)}）` : "";
    const n = vnsNotice(`${who}${why}：抓取被挡回。点这条提示重新登录，登录后不用重启。`, 15000);
    try {
      setElStyle(n.messageEl, "cursor", "pointer");
      n.messageEl.onclick = () => {
        this.openFavGallery && this.openFavGallery({ relogin: true });
        n.hide();
      };
    } catch (e) { /* Notice 结构变了也不影响主流程 */ }
  },

  /**
   * 状态栏进度：text 为空就收起，点整条执行 onClick（默认打开播放器）。
   * 只在生成这类长任务里用，平时不占地方。
   */
  setStatusBar(text, onClick) {
    const el = this.statusBarEl;
    if (!el) return;
    this._sbClick = typeof onClick === "function" ? onClick : null;
    if (!text) { setElStyle(el, "display", "none"); el.setText(""); return; }
    setElStyle(el, "display", "");
    el.setText(text);
  },

  /** 播放进度的键：优先用归一化后的视频地址，本地文件用路径 */
  progressKey(link) {
    if (!link) return "";
    if (link.url) return canonicalUrl(link.url);
    if (link.path) return String(link.path).toLowerCase();
    return String(link.id || "");
  },

  /** 播放位置单独存一个文件：它每 5 秒就要更新一次，写进 settings 会把整个 data.json 反复重写 */
  progressFilePath() { return ".vns/play-progress.json"; },

  /** 懒加载播放位置（含老版本存在 settings.playProgress 里的数据迁移） */
  async ensureProgressLoaded() {
    if (this._progress) return this._progress;
    this._progress = {};
    try {
      const adapter = this.app.vault.adapter;
      const path = this.progressFilePath();
      if (await adapter.exists(path)) {
        const raw = JSON.parse(await adapter.read(path));
        if (raw && typeof raw === "object") this._progress = raw;
      }
    } catch (e) { console.debug("[vns] 播放位置读取失败", e && e.message); }
    const legacy = this.settings.playProgress;
    if (legacy && Object.keys(legacy).length) {
      for (const k of Object.keys(legacy)) if (!this._progress[k]) this._progress[k] = legacy[k];
      this.settings.playProgress = {};
      this.saveSettings().catch((e) => swallow("保存设置", e));
    }
    return this._progress;
  },

  /** 落盘（5 秒内的多次更新合并成一次写） */
  async flushProgress() {
    if (this._progressTimer) { clearTimeout(this._progressTimer); this._progressTimer = 0; }
    try {
      const adapter = this.app.vault.adapter;
      const dir = ".vns";
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      await adapter.write(this.progressFilePath(), JSON.stringify(this._progress || {}));
    } catch (e) { console.debug("[vns] 播放位置保存失败", e && e.message); }
  },

  readProgress(link) {
    const key = this.progressKey(link);
    if (!key) return null;
    const all = this._progress || this.settings.playProgress || {};
    return all[key] || null;
  },

  /** 记住播放位置；超过 300 条就按时间淘汰最旧的 */
  async saveProgress(link, t, d) {
    const key = this.progressKey(link);
    if (!key || !isFinite(t)) return;
    await this.ensureProgressLoaded();
    const all = this._progress;
    all[key] = { t: Math.floor(t), d: isFinite(d) ? Math.floor(d) : 0, at: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > 300) {
      keys.sort((a, b) => (all[a].at || 0) - (all[b].at || 0));
      for (const k of keys.slice(0, keys.length - 300)) delete all[k];
    }
    clearTimeout(this._progressTimer);
    this._progressTimer = setTimeout(() => { this.flushProgress().catch(() => {}); }, 5000);
  },

  /** 索引查询：写和读都先归一化，同一视频的 ?t= / 尾斜杠不会变成两条 */
  lookupNote(url) {
    if (!url || !this.noteIndex) return undefined;
    const path = this.noteIndex.get(canonicalUrl(url)) || this.noteIndex.get(String(url));
    return path && this.app.vault.getAbstractFileByPath(path) ? path : undefined;
  },

  /** 索引写入（唯一入口，保证键已归一化） */
  rememberNote(url, path) {
    if (!url) return;
    const key = canonicalUrl(url);
    const previous = this.noteIndex.get(key);
    if (!previous || !this.app.vault.getAbstractFileByPath(previous)) this.noteIndex.set(key, path);
  },

  /**
   * 合并重建请求：启动时 onLayoutReady 与 metadataCache resolved 往往前后脚触发，
   * 用 this.later 去抖成一个任务，只全库扫一遍；排队期间再来触发就顺延重排，拿最新数据不丢更新。
   */
  scheduleRebuildIndex(delay = 300) {
    if (this._unloaded) return;
    if (this._indexRebuildTimer) {
      try { clearTimeout(this._indexRebuildTimer); } catch (e) { /* ignore */ }
      try { if (this._lifeTimers) this._lifeTimers.delete(this._indexRebuildTimer); } catch (e) { /* ignore */ }
    }
    this._indexRebuildTimer = this.later(() => {
      this._indexRebuildTimer = 0;
      try { this.rebuildIndex(); } catch (e) { /* ignore */ }
    }, delay);
  },

  /**
   * 重建索引：走 metadataCache，不读文件正文。
   * 旧实现对所有 md 做 cachedRead 只为取 frontmatter 的 source，几千篇笔记要等好几秒。
   */
  async rebuildIndex() {
    this.noteIndex.clear();
    const files = this.app.vault.getMarkdownFiles();
    for (const f of files) {
      const url = this.noteSource(f);
      if (!url) continue;
      const key = canonicalUrl(url);
      if (!key) continue;
      // 按 detectLink 的类型判断（与写入侧一致）：TikTok / 网页 / 公众号 / 网盘 / 直链 / 本地文件都要进索引
      const kind = detectLink(url).kind;
      if (!["bilibili", "youtube", "tiktok", "douyin", "direct", "web", "weixin", "netdisk", "file"].includes(kind)) continue;
      if (kind === "file" && !/^(?:[A-Za-z]:[\\/]|\\\\|\/|file:\/\/)/.test(url) && !/\.[A-Za-z0-9]{1,6}$/.test(url)) continue;
      this.rememberNote(url, f.path);
    }
    // metadataCache 还没就绪时（首次启动/重载）过几秒补建，最多补 3 次，避免索引只建到一半
    const pendingMeta = files.some((f) => f && f.extension === "md" && !this.app.metadataCache.getFileCache(f));
    if ((pendingMeta || !this.noteIndex.size) && (this._indexRetries || 0) < 3) {
      this._indexRetries = (this._indexRetries || 0) + 1;
      const delay = 2000 * this._indexRetries;
      // 补建也走合并调度：这期间 metadataCache resolved 先到就直接顶掉旧定时器，只建一次
      this.scheduleRebuildIndex(delay);
    }
    console.debug(`[vns] 索引到 ${this.noteIndex.size} 篇视频笔记`);
  },

  /** 文件改名：把索引里指向旧路径的键改到新路径；内容变化则重新登记 */
  reindexFile(file, oldPath) {
    if (!file || file.extension !== "md") return;
    if (oldPath) {
      for (const [k, v] of this.noteIndex) if (v === oldPath) this.noteIndex.set(k, file.path);
    }
    const url = this.noteSource(file);
    const key = url ? canonicalUrl(url) : "";
    // 文件不再对应旧 source 时清掉指向它的旧键，避免去重时打开错文件
    for (const [k, v] of this.noteIndex) if (v === file.path && k !== key) this.noteIndex.delete(k);
    if (url) this.rememberNote(url, file.path);
  },

  async enrichClippings() {
    try {
      const r = await this.enrichClippingsPaths(null);
      vnsNotice(r.updated ? `已补全 ${r.updated} 篇剪藏` : "没有需要补全的剪藏（或都没有字幕）", 6000);
      return r;
    } catch (e) {
      vnsNotice("补全剪藏失败：" + String((e && e.message) || e), 6000);
      throw e;
    }
  },

  /** 按路径补全指定剪藏的时间戳（最多 15 篇）；paths 为空时自动选 contentRoot 内全部可用剪藏。 */
  async enrichClippingsPaths(paths) {
    const folder = this.settings.contentRoot || this.settings.inboxFolder || "Clippings";
    const all = this.app.vault.getMarkdownFiles();
    const wanted = Array.isArray(paths) && paths.length ? new Set(paths.map((p) => String(p || "").trim())) : null;
    const files = all.filter((f) => {
      if (wanted) return wanted.has(f.path);
      return f.path.startsWith(`${folder}/`);
    });
    const items = [];
    let done = 0;
    for (const f of files) {
      if (done >= 15) break;
      const text = await this.app.vault.cachedRead(f);
      if (!/^source:/m.test(text)) continue;
      if (/^## 时间戳/m.test(text)) continue;
      const m = text.match(/^source:\s*"?([^"\n]+)"?/m);
      if (!m) continue;
      const link = detectLink(m[1]);
      if (!["bilibili", "youtube", "tiktok", "douyin"].includes(link.kind)) continue;
      link.url = m[1].trim();
      vnsNotice(`补全 ${f.basename}…`, 1500);
      try {
        const transcript = await this.fetchTranscript(link);
        if (!transcript.length) { items.push({ path: f.path, ok: false, reason: "没有字幕 / 转录" }); continue; }
        const section = ["", "## 时间戳", "", ...transcript.map(([t, s]) => `- [${fmtTime(t)}](${tsLink(link, t, "inapp")}) ${s}`), ""].join("\n");
        await this.app.vault.process(f, (d) => `${d.trimEnd()}\n${section}`);
        done += 1;
        items.push({ path: f.path, ok: true });
      } catch (e) {
        items.push({ path: f.path, ok: false, reason: String((e && e.message) || e) });
      }
    }
    return { updated: done, items };
  },

  /* ---------- 使用习惯 ---------- */
  recordHabit(kind) {
    if (!this.settings.habitEnabled) return;
    const h = this.settings.habits || { counters: {}, events: [] };
    h.counters[kind] = (h.counters[kind] || 0) + 1;
    h.events = [{ t: new Date().toISOString(), kind }].concat(h.events || []).slice(0, 200);
    this.settings.habits = h;
    clearTimeout(this._habitTimer);
    this._habitTimer = setTimeout(() => this.saveSettings().catch((e) => swallow("保存设置", e)), 2000);
  },

  /** 生成使用习惯分析文本（统计 + 可选的模型分析），不落盘；writeHabitNote 与反馈邮件共用 */
  async buildHabitMd() {
    const h = this.settings.habits || { counters: {}, events: [] };
    const rows = Object.entries(h.counters || {}).sort((a, b) => b[1] - a[1]);
    const events = Array.isArray(h.events) ? h.events.slice(0, 60) : [];
    const label = (k) => HABIT_LABELS[k] || k;

    // 原始统计（永远都有，作为 AI 分析的依据 + 没有模型时的兜底）
    const statLines = [
      `## 功能使用频次`,
      "",
      "| 操作 | 次数 |",
      "| --- | --- |",
      ...rows.map(([k, v]) => `| ${label(k)} | ${v} |`),
      "",
      "## 最近操作",
      "",
      ...events.slice(0, 30).map((e) => `- ${String(e.t).replace("T", " ").slice(0, 16)} · ${label(e.kind)}`),
    ];

    let analysis = "";
    if (this.hasLlm() && rows.length) {
      try {
        vnsNotice("正在让模型分析使用习惯…", 4000);
        const prompt = [
          "下面是我（用户）用一款 Obsidian 视频笔记插件的操作统计。请像产品负责人一样分析，输出 Markdown，不要客套，不要重复表格。",
          "",
          "统计（操作 → 次数，从高到低）：",
          rows.slice(0, 40).map(([k, v]) => `- ${label(k)}: ${v}`).join("\n"),
          "",
          "最近 40 次操作时间线（时间 · 操作）：",
          events.slice(0, 40).map((e) => `- ${String(e.t).replace("T", " ").slice(0, 16)} · ${label(e.kind)}`).join("\n"),
          "",
          "请按这四节输出，每节 3-5 条，短句、具体：",
          "1. 使用画像：我主要把它当成什么工具，哪些链路已经跑顺了（用数据说话）。",
          "2. 高频路径：我实际的典型工作流（按顺序串起来），指出其中可能多余的步骤。",
          "3. 摩擦点推测：哪些功能我几乎没用（次数为 0 或 1），可能是入口太深、不知道有、或不需要。",
          "4. 改进建议：按「省时间」排序，给出 3 条可执行建议（含应该调整的设置项）。",
        ].join("\n");
        const reply = await chat(this.settings, [{ role: "user", content: prompt }], { maxTokens: 6000, temperature: 0.4, tag: "习惯分析" });
        if (reply && reply.trim().length > 40) analysis = reply.trim();
      } catch (e) {
        analysis = `> 模型分析失败：${(e && e.message) || e}（下面是统计结果）`;
      }
    }

    const lines = [
      `# 使用习惯分析`,
      "",
      `> 由 Video Note Studio 生成于 ${new Date().toLocaleString()}｜统计自 ${rows.reduce((a, r) => a + r[1], 0)} 次操作`,
      "",
      "## 模型分析",
      "",
      analysis || "> 还没有配置模型（设置 → 模型 API，或开 magpie 路由），所以只有下面的原始统计。配好后重新运行本命令即可得到分析。",
      "",
      ...statLines,
      "",
      "## 给后续开发的提示",
      "",
      ...(rows.length
        ? [`- 用得最多的是 \`${label(rows[0][0])}\`（${rows[0][1]} 次），优先打磨这条路径。`,
           `- 冷门操作：${rows.filter((r) => r[1] <= 1).map((r) => `\`${label(r[0])}\``).join("、") || "暂无"}，考虑合并或下线。`]
        : ["- 还没有统计数据，用几次功能后再生成。"]),
      "",
    ];
    const target = normalizePath(this.settings.habitNote || "使用习惯.md");
    return { text: lines.join("\n"), target, analysis, rows };
  },

  async writeHabitNote() {
    const { text, target } = await this.buildHabitMd();
    await ensureFolder(this.app, target.split("/").slice(0, -1).join("/") || ".");
    const existing = this.app.vault.getAbstractFileByPath(target);
    if (existing) await this.app.vault.modify(existing, text);
    else await this.app.vault.create(target, text);
    vnsNotice(`已生成使用习惯分析：${target}`, 6000);
  },

  /** 反馈邮件（附使用习惯分析）：正文带一段按操作统计 + 模型分析提炼的建议；mailto 协议带不了附件，md 文件落盘后在资源管理器里定位，拖进邮件即可（md 全文同时复制进剪贴板兜底） */
  async sendFeedbackWithHabits(mail) {
    const h = this.settings.habits || { counters: {} };
    const total = Object.values(h.counters || {}).reduce((a, v) => a + v, 0);
    if (!total) {
      vnsNotice("使用习惯统计还是空的：先用几次功能，再来生成附分析的反馈邮件", 8000);
      return;
    }
    this.recordHabit("habit-feedback");
    const { text, target, analysis, rows } = await this.buildHabitMd();
    await ensureFolder(this.app, target.split("/").slice(0, -1).join("/") || ".");
    const existing = this.app.vault.getAbstractFileByPath(target);
    if (existing) await this.app.vault.modify(existing, text);
    else await this.app.vault.create(target, text);

    // 从模型分析里抠「改进建议」一段作为邮件正文；没有模型分析时退回用高频统计概括
    let advice = "";
    const ls = String(analysis || "").split("\n");
    const i = ls.findIndex((l) => l.includes("改进建议"));
    if (i >= 0) {
      const head = ls[i].trim().replace(/^#{1,6}\s*/, "").replace(/^(\d+[.、)]\s*)?改进建议[：:]?\s*/, "");
      const out = head ? [head] : [];
      for (let j = i + 1; j < ls.length && out.length < 8; j++) {
        const l = ls[j].trim();
        if (/^(?:\d+[.、)]\s*|#{1,6}\s|\*\*\d)/.test(l) && out.length) break;
        if (l) out.push(l.replace(/^- /, "· "));
        else if (out.length) break;
      }
      advice = out.join("\n");
    }
    const label = (k) => HABIT_LABELS[k] || k;
    const top = rows.slice(0, 5).map(([k, v]) => `${label(k)} ${v} 次`).join("、");
    const body = [
      "你好，这是我在使用 Video Note Studio 时的一点反馈。",
      "",
      "【使用建议】（按我的操作统计 + 模型分析提炼）",
      advice || `- 最常用的功能：${top}`,
      "",
      `【简要统计】共 ${total} 次操作，最高频：${top}`,
      "",
      `完整分析已存为库内文件：${target}（全文已在剪贴板，邮件里请附上该文件）`,
      "",
      "—— 由 Video Note Studio「写邮件（附使用习惯分析）」生成",
    ].join("\n");
    try {
      window.open(`mailto:${mail}?subject=${encodeURIComponent("Video Note Studio 使用反馈（附使用习惯分析）")}&body=${encodeURIComponent(body)}`);
    } catch (e) {
      vnsNotice(`系统没有默认邮件客户端。收件邮箱：${mail}`, 8000);
    }
    try {
      const electron = require("electron");
      const abs = nodePath.join(this.app.vault.adapter.getBasePath(), target);
      if (typeof electron.shell.showItemInFolder === "function") electron.shell.showItemInFolder(abs);
      else await electron.shell.openPath(abs);
      await copyTextToClipboard(text);
      vnsNotice(`分析已生成：${target}（全文已复制到剪贴板，请在邮件里拖入该文件作附件）`, 9000);
    } catch (e) {
      vnsNotice(`已生成 ${target}，请到库里找到它拖进邮件附件`, 8000);
    }
  }
};
