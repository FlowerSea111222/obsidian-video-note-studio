/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：目录监听 / 批量队列 / 概念词条。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsWatchQueueDomain = {
  watchStatePath() { return ".vns/watch-state.json"; },

  async loadWatchState() {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(this.watchStatePath()))) return { v: 1, files: {} };
      const data = JSON.parse((await adapter.read(this.watchStatePath())) || "{}");
      if (data && data.v === 1 && data.files && typeof data.files === "object") return data;
    } catch (e) { /* ignore */ }
    return { v: 1, files: {} };
  },

  async saveWatchState(state) {
    try {
      const st = state || { v: 1, files: {} };
      if (st.files && typeof st.files === "object") watchPruneState(st.files, 2000);
      st.v = 1;
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(this.watchStatePath(), JSON.stringify(st));
    } catch (e) { console.debug("[vns] 监听状态保存失败", e && e.message); }
  },

  /**
   * 扫一次监听文件夹（默认第一层，可开递归最多 3 层）：新出现的视频 / 音频 → 本地转录 → 生成笔记（落收件箱目录）。
   * 1.10.1：刚落盘 4 秒内的文件先跳过（防转录半截文件）；超过 2GB 不自动转录；失败按 10 分钟 / 1 小时退避自动重试，
   * 3 次后不再自动重试（等文件改动或清空记录）；状态文件最多留 2000 条。
   */
  async watchScanOnce(opts) {
    opts = opts || {};
    const dir = String((this.settings && this.settings.watchFolder) || "").trim();
    const out = { ok: false, dir, found: 0, picked: 0, retries: 0, done: 0, failed: 0, skipped: 0, errors: [] };
    if (!dir) { out.error = "还没设置监听文件夹（设置 → 笔记 → 知识库、批量队列与目录监听）"; return out; }
    if (!nodeFs || !nodePath) { out.error = "当前环境读不了本机目录"; return out; }
    let isDir = false;
    try {
      if (nodeFs.existsSync(dir)) {
        const st = nodeFs.promises ? await nodeFs.promises.stat(dir) : nodeFs.statSync(dir);
        isDir = st.isDirectory();
      }
    } catch (e) { isDir = false; }
    if (!isDir) { out.error = "监听文件夹不存在：" + dir; return out; }
    if (this._watchBusy) return out;
    this._watchBusy = true;
    try {
      const state = await this.loadWatchState();
      const files = state.files || (state.files = {});
      const extsRaw = String((this.settings && this.settings.watchExts) || "");
      const recursive = !!(this.settings && this.settings.watchRecursive);
      const entries = [];
      const fsp = nodeFs.promises || null;
      // 异步扫描：目录监听每 15 秒跑一次，同步 readdir/stat 会卡住主线程（大目录更明显）
      const addEntries = async (folder, depth) => {
        let names = [];
        try {
          names = fsp ? await fsp.readdir(folder) : nodeFs.readdirSync(folder);
        } catch (e) { if (depth === 0) throw e; return; }
        for (const name of names) {
          if (String(name).startsWith(".")) continue;
          const abs = nodePath.join(folder, name);
          let st = null;
          try { st = fsp ? await fsp.stat(abs) : nodeFs.statSync(abs); } catch (e) { continue; }
          if (st.isDirectory()) { if (recursive && depth < 3) await addEntries(abs, depth + 1); continue; }
          if (st.isFile()) entries.push({ path: abs, name, mtimeMs: st.mtimeMs, size: st.size });
        }
      };
      try { await addEntries(dir, 0); } catch (e) { out.error = "读目录失败：" + ((e && e.message) || e); return out; }
      out.found = entries.length;
      const now = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now();
      const maxBytes = Number.isFinite(Number(opts.maxBytes)) ? Number(opts.maxBytes) : 2 * 1024 * 1024 * 1024;
      const todo = watchPickNew(entries, files, {
        minSize: 1024, now, minAgeMs: opts.minAgeMs == null ? 4000 : Number(opts.minAgeMs) || 0, exts: extsRaw,
      });
      out.picked = todo.length;
      out.retries = todo.filter((t) => t.retry).length;
      out.skipped = entries.filter((e) => watchMediaName(e.name, extsRaw)).length - todo.length;
      for (const t of todo) {
        if (opts.dryRun) { out.pending = (out.pending || 0) + 1; continue; }
        const base = String(t.name).replace(/\.[^.]+$/, "");
        const prevRec = files[t.path];
        const isModified = !!(prevRec && prevRec.sig && prevRec.sig !== t.sig);
        if (Number(t.size) > maxBytes) {
          files[t.path] = { sig: t.sig, state: "failed", at: Date.now(), title: base, fails: WATCH_MAX_FAILS, err: `文件超过 ${Math.round(maxBytes / 1048576)} MB 上限，未自动转录` };
          out.failed += 1;
          out.errors.push(`${base}：文件过大`);
          await this.saveWatchState(state);
          continue;
        }
        files[t.path] = Object.assign({}, prevRec, { sig: t.sig, state: "running", at: Date.now(), title: base });
        await this.saveWatchState(state);
        try {
          const link = { kind: "file", id: t.path, url: t.path, title: base, localPath: t.path };
          const transcript = await this.localTranscript(link, (ev) => { if (typeof opts.onProgress === "function") { try { opts.onProgress({ file: base, ev }); } catch (e) { /* ignore */ } } });
          if (!transcript || !transcript.length) throw new Error("本地转录没有结果（检查本地转录环境 / 文件里是否有人声）");
          const file = await this.importLink(t.path, { transcript, noteSource: "本地转录", titleOverride: base, dedupe: true, force: isModified, onProgress: opts.onProgress });
          files[t.path] = { sig: t.sig, state: "done", at: Date.now(), title: base, path: file && file.path ? file.path : "", fails: 0 };
          out.done += 1;
        } catch (e) {
          // 文件改过（新指纹）就从 0 重新计失败次数，别让旧版本的 3 次失败把新文件直接判成 exhausted
          const fails = (isModified ? 0 : (Number(prevRec && prevRec.fails) || 0)) + 1;
          const plan = watchRetryPlan(fails, now);
          files[t.path] = Object.assign({}, files[t.path], { sig: t.sig, state: "failed", at: Date.now(), fails: plan.fails, nextAt: plan.nextAt, err: String((e && e.message) || e).slice(0, 300) });
          out.failed += 1;
          out.errors.push(`${base}：${String((e && e.message) || e).slice(0, 80)}`);
        }
        await this.saveWatchState(state);
      }
      out.ok = true;
      return out;
    } finally {
      this._watchBusy = false;
    }
  },

  async watchScanAndNotify() {
    if (this._watchBusy) { vnsNotice("监听目录正在扫描中，稍等…", 3000); return { ok: false, busy: true }; }
    vnsNotice("开始扫描监听目录…", 2500);
    const r = await this.watchScanOnce({});
    if (!r.ok) { vnsNotice("监听扫描失败：" + (r.error || "未知原因"), 9000); return r; }
    vnsNotice(r.done + r.failed ? `扫描完成：新增处理 ${r.done + r.failed} 条（成功 ${r.done} / 失败 ${r.failed}），跳过已有 ${r.skipped} 条` : "监听目录里没有新文件（跳过已有 " + r.skipped + " 条）", 8000);
    if (r.failed && r.errors.length) vnsNotice("失败：" + r.errors[0], 8000);
    return r;
  },

  /** 清空目录监听记录：之前失败 / 跳过的文件下次扫描会全部重新尝试（可能在第一次就失败的坏文件上重复跑，谨慎用） */
  async watchResetState() {
    try {
      const adapter = this.app.vault.adapter;
      if (await adapter.exists(this.watchStatePath())) await adapter.remove(this.watchStatePath());
    } catch (e) { console.debug("[vns] 清空监听记录失败", e && e.message); }
    vnsNotice("已清空目录监听记录：下次扫描会重新尝试所有媒体文件", 7000);
    return true;
  },

  toggleWatch() {
    if (!this.settings.watchFolder) { vnsNotice("先到 设置 → 笔记 → 知识库、批量队列与目录监听 填监听文件夹", 8000); return; }
    this.settings.watchEnabled = !this.settings.watchEnabled;
    this.saveSettings().catch((e) => swallow("保存设置", e));
    this.restartWatch();
    vnsNotice(this.settings.watchEnabled ? "目录监听已开启：每 15 秒扫一次" : "目录监听已停止", 5000);
  },

  /** 按设置启停监听计时器（填了文件夹且 watchEnabled 才跑）；每次 tick 扫一次新文件 */
  restartWatch() {
    try { if (this._watchTimer) clearInterval(this._watchTimer); } catch (e) { /* ignore */ }
    this._watchTimer = null;
    try { if (this._watchInitTimer) clearTimeout(this._watchInitTimer); } catch (e) { /* ignore */ }
    this._watchInitTimer = null;
    if (!this.settings || !this.settings.watchEnabled) return;
    if (!String(this.settings.watchFolder || "").trim()) return;
    const tick = () => { this.watchScanOnce({}).catch(() => {}); };
    this._watchTimer = setInterval(tick, 15000);
    try { if (typeof this._watchTimer.unref === "function") this._watchTimer.unref(); } catch (e) { /* ignore */ }
    this._watchInitTimer = setTimeout(tick, 1500);
  },

  queueStatePath() { return ".vns/batch-queue.json"; },

  openQueue() {
    if (this._queueModal) { try { this._queueModal.close(); } catch (e) { /* ignore */ } }
    const modal = new VnsQueueModal(this.app, this);
    this._queueModal = modal;
    modal.open();
    return modal;
  },

  async loadQueueState() {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(this.queueStatePath()))) return { v: 1, updated: 0, mode: "light", items: [] };
      return queueNormalizeState(JSON.parse((await adapter.read(this.queueStatePath())) || "{}"));
    } catch (e) { return { v: 1, updated: 0, mode: "light", items: [] }; }
  },

  async saveQueueState(state) {
    const norm = queueNormalizeState(state);
    norm.updated = Date.now();
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(this.queueStatePath(), JSON.stringify(norm));
    } catch (e) { console.debug("[vns] 队列状态保存失败", e && e.message); }
    try { if (typeof this._queueOnChange === "function") this._queueOnChange(norm); } catch (e) { /* ignore */ }
    return norm;
  },

  queueSnapshot() {
    const run = this._queueRun;
    return {
      running: !!(run && run.running),
      paused: !!(run && run.paused),
      state: run && run.state ? run.state : null,
    };
  },

  biliFavCachePath() { return ".vns/bili-fav-cache.json"; },

  async loadBiliFavCache() {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(this.biliFavCachePath()))) return { v: 1, at: 0, items: [] };
      const data = JSON.parse((await adapter.read(this.biliFavCachePath())) || "{}");
      if (data && data.v === 1 && Array.isArray(data.items)) return { v: 1, at: Number(data.at) || 0, items: data.items };
    } catch (e) { /* ignore */ }
    return { v: 1, at: 0, items: [] };
  },

  async saveBiliFavCache(items) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(this.biliFavCachePath(), JSON.stringify({ v: 1, at: Date.now(), items: Array.isArray(items) ? items : [] }));
    } catch (e) { console.debug("[vns] B站收藏缓存保存失败", e && e.message); }
  },

  /** 拉全部 B站收藏夹条目（每夹最多 20 页 / 400 条；2 个收藏夹并发、每页隔 150ms；跳过音频与失效项；带进度回调） */
  async biliFavCollectFolders(opts) {
    opts = opts || {};
    const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    const folders = await this.biliFavFolders(!!opts.forceFolders);
    const items = [];
    const errors = [];
    const seen = new Set();
    let count = 0;
    let doneFolders = 0;
    const totalFolders = folders.length;
    const report = (folder, page) => {
      if (!onProgress) return;
      try { onProgress(`B站读取：${doneFolders}/${totalFolders} 个收藏夹${folder ? `（${String(folder).slice(0, 12)}${page ? ` 第${page}页` : ""}，累计 ${count} 条）` : ""}…`); } catch (e) { /* ignore */ }
    };
    report("", 0);
    await mapLimit(folders, 2, async (f) => {
      const fid = String(f.id || "");
      if (!fid) { doneFolders += 1; return; }
      let capped = false;
      for (let pn = 1; pn <= 20; pn += 1) {
        let page = null;
        try { page = await this.biliFavPage(fid, pn, 20); }
        catch (e) { errors.push(`B站收藏夹「${f.title}」第 ${pn} 页失败：${(e && e.message) || e}`); break; }
        for (const it of page.items || []) {
          if (!it || it.invalid || it.audio || !it.bvid) continue;
          const key = String(it.bvid);
          if (seen.has(key)) continue;
          seen.add(key);
          items.push(Object.assign({}, it, { folder: f.title || page.folderTitle || "" }));
          count += 1;
        }
        report(f.title, pn);
        if (!page.hasMore) break;
        if (pn === 20) capped = true;
        await new Promise((r) => setTimeout(r, 150));
      }
      if (capped) errors.push(`B站收藏夹「${f.title}」超过 400 条，只取了前 400 条`);
      doneFolders += 1;
      report("", 0);
    });
    return { items, errors };
  },

  /**
   * 收集两个平台的收藏条目（抖音读本地缓存；B站优先用 30 分钟内的缓存，否则并发拉取并写缓存；
   * opts.onProgress(text) 给界面推进度；B站音频/失效项跳过）。
   */
  async collectQueueSources(opts) {
    opts = opts || {};
    const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    const report = (t) => { if (onProgress) { try { onProgress(t); } catch (e) { /* ignore */ } } };
    const out = { douyin: [], bili: [], notes: [], errors: [] };
    try {
      const cache = await this.loadFavCache();
      const favIdx = await this.loadFavIndex();
      const folders = Array.isArray(cache.folders) ? cache.folders : [];
      const nameOf = new Map(folders.map((f) => [String(f.id), String(f.name || "").trim()]));
      const seen = new Set();
      for (const fid of Object.keys(cache.bySource || {})) {
        const page = cache.bySource[fid] || {};
        const folder = nameOf.get(String(fid)) || "";
        for (const it of page.items || []) {
          if (!it || !it.id) continue;
          const key = queueKey("douyin", it.id);
          if (seen.has(key)) continue;
          seen.add(key);
          out.douyin.push({
            key, platform: "douyin", id: String(it.id),
            title: String(it.desc || it.id).slice(0, 80), folder,
            done: !!favIdx[it.id], item: it,
          });
        }
      }
      if (!out.douyin.length) out.notes.push("抖音收藏缓存还是空的：先在「我的收藏」里打开一次抖音收藏（会自动缓存）");
      report(`抖音缓存：${out.douyin.length} 条`);
    } catch (e) { out.errors.push("抖音收藏缓存读取失败：" + ((e && e.message) || e)); }
    if (this.biliFavReady()) {
      try {
        const idx = await this.biliFavIndex();
        let rawItems = [];
        let fromCache = false;
        const cache = await this.loadBiliFavCache();
        const fresh = !!(cache && cache.at && Date.now() - cache.at < 30 * 60 * 1000 && cache.items.length);
        if (!opts.forceBili && fresh) {
          rawItems = cache.items;
          fromCache = true;
          report(`B站缓存：${rawItems.length} 条（30 分钟内有效，点「刷新列表」强制更新）`);
        } else {
          report("B站读取：准备中…");
          const got = await this.biliFavCollectFolders({ forceFolders: !!opts.forceBili, onProgress: report });
          rawItems = got.items || [];
          for (const er of got.errors || []) out.errors.push(er);
          await this.saveBiliFavCache(rawItems);
          report(`B站读取完成：${rawItems.length} 条，已写缓存`);
        }
        const seen = new Set();
        for (const it of rawItems) {
          if (!it || it.invalid || it.audio || !it.bvid) continue;
          const key = queueKey("bili", it.bvid);
          if (seen.has(key)) continue;
          seen.add(key);
          out.bili.push({
            key, platform: "bili", id: String(it.bvid),
            title: String(it.title || "").slice(0, 80), folder: String(it.folder || ""),
            done: !!idx[it.bvid], item: it,
          });
        }
        if (!fromCache) out.notes.push(`B站：${out.bili.length} 条（已跳过音频/失效项）`);
      } catch (e) { out.errors.push("B站收藏夹读取失败：" + ((e && e.message) || e)); }
    } else {
    out.notes.push("B站未登录：只列出抖音收藏（B站可在 设置 → 播放与阅读 → 平台登录情况 → B站账号 扫码登录）");
    }
    return out;
  },

  /**
   * 跑队列：串行处理，每条之间等待固定间隔（默认 2 秒 / B站 3 秒，见 QUEUE_DELAY_SEC）；每条状态实时落盘 .vns/batch-queue.json。
   * 暂停 / 关闭 Obsidian 后，下次「继续队列」会跳过已完成的，只跑 pending/running（failed 只在重试时跑）。
   */
  async queueStart(items, mode, opts) {
    opts = opts || {};
    const incoming = (Array.isArray(items) ? items : []).filter((x) => x && x.key && x.item);
    if (!incoming.length) { vnsNotice("队列里没有可处理的条目", 5000); return { ok: false }; }
    if (this._queueRun && this._queueRun.running) { vnsNotice("队列正在运行中", 4000); return { ok: false, busy: true }; }
    if (this._job && this._job.running) {
      vnsNotice(`已有任务在跑（${String(this._job.kind || "任务")}）：等它结束或在控制台停止后再开队列`, 8000);
      return { ok: false, busy: true };
    }
    const state = queueNormalizeState({ mode, items: incoming });
    const delayFor = (platform) => queueDelayMs(platform === "bili" ? QUEUE_BILI_DELAY_SEC : QUEUE_DELAY_SEC);
    const run = { running: true, paused: false, state };
    this._queueRun = run;
    const list = state.items;
    let ok = 0;
    let fail = 0;
    try {
      await this.saveQueueState(state);
      this.jobStart({ kind: "统一收藏队列", list: list.map((it) => ({ id: it.key, item: it })), names: list.map((it) => it.title), mode });
      for (let i = 0; i < list.length; i += 1) {
        const it = list[i];
        if (it.state === "done") continue;
        if (it.state === "error" && !opts.retryErrors) continue;
        if (run.paused || run.cancelled || (this._job && this._job.cancelled)) break;
        it.state = "running"; it.at = Date.now(); it.msg = "";
        this.jobUpdate(it.key, { state: "running", stage: it.platform === "douyin" ? (mode === "heavy" ? "下载/转录/生成" : "抓文案/生成") : "解析/生成" });
        try { this.setStatusBar(`统一队列 ${i + 1}/${list.length}：${String(it.title || it.key).slice(0, 20)}`, () => this.openQueue()); } catch (e) { /* ignore */ }
        try {
          let path = "";
          if (it.platform === "bili") path = await this.biliFavNote(it.item, it.folder || "未分类");
          else path = await this.importFavItem(it.item, mode, { summarize: this.settings.autoSummarize, transcribe: mode === "heavy", subFolder: it.folder || "" });
          it.state = "done"; it.path = path && path.path ? String(path.path) : String(path || ""); it.at = Date.now(); ok += 1;
          this.jobUpdate(it.key, { state: "done", stage: "完成", path: it.path });
        } catch (e) {
          it.state = "error"; it.msg = String((e && e.message) || e); it.at = Date.now(); fail += 1;
          this.jobUpdate(it.key, { state: "error", msg: it.msg });
          if (it.platform === "douyin") { try { this.recordFavFailure({ source: "统一队列", id: it.id, title: it.title, msg: it.msg, mode, item: vnsSnapshotFavItem(it.item) }); } catch (e2) { /* ignore */ } }
        }
        await this.saveQueueState(state);
        if (run.paused || run.cancelled || (this._job && this._job.cancelled)) break;
        const nextIt = list[i + 1];
        if (nextIt) {
          const baseDelay = delayFor(nextIt.platform);
          if (baseDelay > 0) await new Promise((r) => setTimeout(r, queueJitterDelay(baseDelay, Math.random())));
        }
      }
      if (run.paused) this.jobLog("队列已暂停（未跑完的会留在队列里，可继续）");
    } catch (e) {
      this.jobLog("队列异常：" + ((e && e.message) || e));
    } finally {
      run.running = false;
      const st = queueStats(state.items);
      this.jobEnd({});
      try { this.setStatusBar(st.pending ? `统一队列：还剩 ${st.pending} 条可继续` : "统一队列：已完成", () => this.openQueue()); } catch (e) { /* ignore */ }
    }
    const summary = { ok: true, done: ok, failed: fail, paused: !!run.paused, stats: queueStats(state.items) };
    vnsNotice(`统一队列：成功 ${ok}${fail ? ` / 失败 ${fail}` : ""}${run.paused ? "（已暂停，可继续）" : ""}`, 8000);
    return summary;
  },

  /** 启动后提醒：上次统一队列还有没跑完的条目（点通知打开队列继续） */
  async maybePromptResumeQueue() {
    try {
      if (this._queueRun && this._queueRun.running) return;
      if (this._queuePromptedAt && Date.now() - this._queuePromptedAt < 10 * 60 * 1000) return;
      const st = await this.loadQueueState();
      const pending = queueResumable(st.items);
      if (!pending.length) return;
      this._queuePromptedAt = Date.now();
      const n = vnsNotice(`统一队列还有 ${pending.length} 条未完成：点这里打开继续`, 15000);
      try { setElStyle(n.messageEl, "cursor", "pointer"); n.messageEl.onclick = () => { try { n.hide(); } catch (e) { /* ignore */ } this.openQueue(); }; } catch (e) { /* ignore */ }
    } catch (e) { /* ignore */ }
  },

  queuePause() {
    const run = this._queueRun;
    if (!run || !run.running) return false;
    run.paused = true;
    try { this.jobLog("收到暂停请求：当前这条跑完后停下"); } catch (e) { /* ignore */ }
    return true;
  },

  /** 继续上次队列：默认只跑 pending/running；retryErrors=true 时把失败的也重置为待处理一起跑 */
  async queueResume(opts) {
    opts = opts || {};
    const state = await this.loadQueueState();
    if (!state.items.length) { vnsNotice("没有上次的队列记录", 5000); return { ok: false }; }
    const items = state.items.map((it) => Object.assign({}, it, {
      state: opts.retryErrors && it.state === "error" ? "pending" : it.state,
    }));
    const pending = queueResumable(items);
    if (!pending.length) { vnsNotice("上次队列没有待继续的条目（失败的可点「重试失败」）", 6000); return { ok: false, empty: true }; }
    return await this.queueStart(items, state.mode || "light", { retryErrors: !!opts.retryErrors });
  },

  async queueDiscard() {
    await this.saveQueueState({ v: 1, mode: "light", items: [] });
    return true;
  },

  conceptStatePath() { return ".vns/concept-scan.json"; },

  async loadConceptState() {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(this.conceptStatePath()))) return { v: 2, files: {}, terms: {}, archived: {} };
      const data = JSON.parse((await adapter.read(this.conceptStatePath())) || "{}");
      if (data && data.v === 2 && data.files && typeof data.files === "object") {
        return { v: 2, files: data.files, terms: data.terms && typeof data.terms === "object" ? data.terms : {}, archived: data.archived && typeof data.archived === "object" ? data.archived : {} };
      }
    } catch (e) { /* ignore */ }
    return { v: 2, files: {}, terms: {}, archived: {} };
  },

  async saveConceptState(state) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      state.v = 2;
      await adapter.write(this.conceptStatePath(), JSON.stringify(state));
    } catch (e) { console.debug("[vns] 概念扫描状态保存失败", e && e.message); }
  },

  /**
   * 扫所有视频笔记的「关键概念 / 概念」小节，按术语汇总到 `_meta/概念/<术语>.md`，
   * 并更新 `_meta/概念索引.md`（MOC）。
   * 1.10.1：按 mtime:size 缓存每篇笔记抽到的概念（`.vns/concept-scan.json`），没改的笔记不再重读；
   * 术语不再出现时旧词条文件保留（不删用户可能手改的文件），在索引底部「不再出现的旧词条」里列出。
   */
  async buildConceptNotes(opts) {
    opts = opts || {};
    const files = this.app.vault.getMarkdownFiles() || [];
    const state = opts.force ? { v: 2, files: {}, terms: {}, archived: {} } : await this.loadConceptState();
    const cacheFiles = state.files || (state.files = {});
    const groups = new Map();
    const seenFiles = new Set();
    let notesWithConcepts = 0;
    let readCount = 0;
    for (const f of files) {
      if (!f || !f.path || f.path.startsWith(".vns/") || f.path.startsWith("_meta/")) continue;
      let fm = null;
      try { fm = this.app.metadataCache.getFileCache(f)?.frontmatter || null; } catch (e) { fm = null; }
      if (!this.kbIsMediaNote(fm)) continue;
      seenFiles.add(f.path);
      const st = f.stat || {};
      const sig = `${Math.floor(Number(st.mtime) || 0)}:${Number(st.size) || 0}`;
      let rec = cacheFiles[f.path];
      if (!rec || rec.sig !== sig || !Array.isArray(rec.concepts)) {
        let text = "";
        try { text = await this.app.vault.cachedRead(f); } catch (e) { try { text = await this.app.vault.read(f); } catch (e2) { text = ""; } }
        rec = { sig, concepts: extractConcepts(text) };
        cacheFiles[f.path] = rec;
        readCount += 1;
      }
      if (!rec.concepts.length) continue;
      notesWithConcepts += 1;
      const title = String((fm && fm.title) || f.basename || f.path);
      for (const c of rec.concepts) {
        const key = conceptNormKey(c.term);
        if (!key) continue;
        let g = groups.get(key);
        if (!g) { g = { term: c.term, entries: [] }; groups.set(key, g); }
        if (!g.entries.some((e) => e.path === f.path)) g.entries.push({ path: f.path, title, desc: c.desc });
      }
    }
    for (const pth of Object.keys(cacheFiles)) if (!seenFiles.has(pth)) delete cacheFiles[pth];
    if (!groups.size) {
      state.terms = {};
      await this.saveConceptState(state);
      vnsNotice("还没有可汇总的概念：先生成几篇带「关键概念」小节的视频笔记", 7000);
      return { terms: 0, notes: 0, read: readCount, created: 0, updated: 0, unchanged: 0, archived: 0 };
    }
    const dir = "_meta/概念";
    await ensureFolder(this.app, "_meta");
    await ensureFolder(this.app, dir);
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    const usedNames = new Set();
    const indexRows = [];
    const currentTerms = {};
    const sorted = Array.from(groups.values()).sort((a, b) => a.term.localeCompare(b.term, "zh-Hans-CN"));
    for (const g of sorted) {
      g.entries.sort((a, b) => String(a.title).localeCompare(String(b.title), "zh-Hans-CN") || String(a.path).localeCompare(String(b.path)));
      let name = conceptSafeName(g.term);
      let suffix = 2;
      while (usedNames.has(name.toLowerCase())) {
        name = `${conceptSafeName(g.term)}-${suffix}`;
        suffix += 1;
      }
      usedNames.add(name.toLowerCase());
      const path = normalizePath(`${dir}/${name}.md`);
      const md = conceptNoteMarkdown(g.term, g.entries);
      const exist = this.app.vault.getAbstractFileByPath(path);
      if (exist && typeof exist.path === "string" && exist.path === path && typeof exist.extension === "string") {
        const old = await this.app.vault.read(exist);
        if (old === md) unchanged += 1;
        else { await this.app.vault.modify(exist, md); updated += 1; }
      } else {
        await this.app.vault.create(path, md);
        created += 1;
      }
      const key = conceptNormKey(g.term);
      currentTerms[key] = { term: g.term, path, count: g.entries.length };
      indexRows.push({ term: g.term, path, count: g.entries.length });
    }
    // 已不再出现的旧词条：文件保留，索引里单列一节
    const prevTerms = state.terms && typeof state.terms === "object" ? state.terms : {};
    const prevArchived = state.archived && typeof state.archived === "object" ? state.archived : {};
    const nextArchived = {};
    for (const k of Object.keys(prevArchived)) {
      if (currentTerms[k]) continue;
      const a = prevArchived[k];
      if (a && a.term && a.path && this.app.vault.getAbstractFileByPath(a.path)) nextArchived[k] = a;
    }
    for (const k of Object.keys(prevTerms)) {
      if (currentTerms[k]) continue;
      const old = prevTerms[k];
      if (old && old.term && old.path && this.app.vault.getAbstractFileByPath(old.path)) {
        nextArchived[k] = { term: old.term, path: old.path, count: Number(old.count) || 1 };
      }
    }
    const archived = Object.keys(nextArchived).map((k) => nextArchived[k]);
    state.terms = currentTerms;
    state.archived = nextArchived;
    const idxPath = normalizePath("_meta/概念索引.md");
    const idxMd = conceptIndexMarkdown(indexRows, { notes: notesWithConcepts, archived });
    const idxExist = this.app.vault.getAbstractFileByPath(idxPath);
    if (idxExist && typeof idxExist.path === "string" && idxExist.path === idxPath && typeof idxExist.extension === "string") {
      const old = await this.app.vault.read(idxExist);
      if (old !== idxMd) await this.app.vault.modify(idxExist, idxMd);
    } else {
      await this.app.vault.create(idxPath, idxMd);
    }
    await this.saveConceptState(state);
    const stats = { terms: groups.size, notes: notesWithConcepts, read: readCount, created, updated, unchanged, archived: archived.length };
    vnsNotice(`概念词条已更新：${groups.size} 个概念（新建 ${created} / 更新 ${updated} / 未变 ${unchanged}${archived.length ? ` / 旧词条 ${archived.length}` : ""}）`, 7000);
    try { await this.app.workspace.getLeaf("tab").openFile(this.app.vault.getAbstractFileByPath(idxPath)); } catch (e) { /* ignore */ }
    return stats;
  },

  /**
   * 把笔记里的「金句」「概念」导出成 Anki 可导入的 CSV。
   * 金句 → 正面写来源与时间戳线索，背面是原话；概念 → 正面术语，背面解释。
   */
  async exportQuotesToAnki() {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") { vnsNotice("先打开一篇视频笔记", 5000); return; }
    const text = await this.app.vault.cachedRead(file);
    // 用 splitSections 取小节：原来的正则捕获组在标题行尾就匹配到空串，导出永远是 0 张
    const secs = splitSections(text);
    const sec = (...names) => {
      for (const n of names) {
        const v = secs.map[n];
        if (v && v.trim()) return v;
      }
      return "";
    };
    const cards = [];
    const title = (this.app.metadataCache.getFileCache(file)?.frontmatter || {}).title || file.basename;
    for (const line of sec("金句").split("\n")) {
      const t = line.replace(/^\s*>\s?/, "").trim();
      if (!t || t.startsWith("#")) continue;
      cards.push([`「${title}」里的一句话`, t]);
    }
    for (const line of sec("概念", "关键概念").split("\n")) {
      const m = /^\s*[-*]\s*\*\*(.+?)\*\*[：:]\s*(.+)$/.exec(line);
      if (m) cards.push([m[1].trim(), m[2].trim()]);
    }
    if (!cards.length) { vnsNotice("这篇笔记里没有「金句」或「概念」小节", 6000); return; }
    const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const csv = ["Front,Back", ...cards.map(([a, b]) => `${esc(a)},${esc(b)}`)].join("\n");
    const dir = "_meta";
    await ensureFolder(this.app, dir);
    const path = uniquePath(this.app, dir, `Anki-${slug(title)}`, "csv");
    await this.app.vault.create(path, csv);
    vnsNotice(`已导出 ${cards.length} 张卡片：${path}（Anki 里「导入文件」即可）`, 10000);
  }
};
