/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：收藏索引 / 缓存 / 封面 / 失败记录 / 入口弹窗。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsFavCacheDomain = {
  /* ---------- 抖音收藏同步 ---------- */
  favIndexPath() { return ".vns/douyin-favorites.json"; },

  async loadFavIndex() {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(this.favIndexPath()))) return {};
      const data = JSON.parse((await adapter.read(this.favIndexPath())) || "{}");
      return data && typeof data === "object" ? data : {};
    } catch (e) { return {}; }
  },

  /** 记一条失败（带快照，关窗口/重启都还在），同一来源同一 id 只留最新一条 */
  async recordFavFailure(entry) {
    // P0：顺手做平台健康判定（认得出是哪类问题才提示，10 分钟内同一条只提示一次）
    try { if (this.health) this.health.noteFailure((entry && (entry.msg || entry.reason)) || ""); } catch (e) { /* ignore */ }
    // 批量生成是 2~3 条并发的，而落盘是「读-改-写」：不排队就会互相覆盖
    // （实测 5 条并发只活下来 1 条），所以这里串成一条队列，永远只有前一次写完才开始下一次
    const run = async () => {
      try {
        const list = await this.readFavFailures();
        const key = vnsFailKey(entry);
        const next = list.filter((x) => vnsFailKey(x) !== key);
        next.unshift({ ...entry, at: Date.now() });
        return await this.writeFavFailures(next.slice(0, VNS_FAILS_LIMIT));
      } catch (e) { vnsLog("记录失败清单出错", String((e && e.message) || e)); return false; }
    };
    const prev = this._failQueue || Promise.resolve();
    this._failQueue = prev.then(run, run).catch(() => false);
    return this._failQueue;
  },

  /** 状态栏失败角标：数量来自 .vns/failures.json，0 条时隐藏 */
  async refreshFailureBadge() {
    try {
      if (!this.failBadgeEl) return;
      const list = await this.readFavFailures();
      const n = Array.isArray(list) ? list.length : 0;
      if (!n) { setElStyle(this.failBadgeEl, "display", "none"); return; }
      setElStyle(this.failBadgeEl, "display", "");
      this.failBadgeEl.setText(`⚠ ${n} 个失败`);
      setVnsTooltip(this.failBadgeEl, `${n} 条没生成成功：点击查看，可单条或全部重试`);
    } catch (e) { /* 状态栏可选 */ }
  },

  async readFavFailures() {
    try {
      const raw = await this.app.vault.adapter.read(VNS_FAILS_PATH);
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  },

  async writeFavFailures(list) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await writeTextAtomic(adapter, VNS_FAILS_PATH, JSON.stringify(Array.isArray(list) ? list : [], null, 1));
      this.refreshFailureBadge().catch(() => {});
      return true;
    } catch (e) {
      vnsLog("写入失败清单出错", String((e && e.message) || e));
      return false;
    }
  },

  /** 失败清单写入口（弹窗用）：统一走 _failQueue，避免整份回写覆盖后台刚记下的失败 */
  async removeFavFailure(entry) {
    const key = vnsFailKey(entry || {});
    const run = async () => {
      const list = await this.readFavFailures();
      return await this.writeFavFailures(list.filter((x) => vnsFailKey(x) !== key));
    };
    const prev = this._failQueue || Promise.resolve();
    this._failQueue = prev.then(run, run).catch(() => false);
    return this._failQueue;
  },

  async updateFavFailure(entry, patch) {
    const key = vnsFailKey(entry || {});
    const run = async () => {
      const list = await this.readFavFailures();
      return await this.writeFavFailures(list.map((x) => (vnsFailKey(x) === key ? { ...x, ...(patch || {}) } : x)));
    };
    const prev = this._failQueue || Promise.resolve();
    this._failQueue = prev.then(run, run).catch(() => false);
    return this._failQueue;
  },

  async clearFavFailures() {
    const run = async () => await this.writeFavFailures([]);
    const prev = this._failQueue || Promise.resolve();
    this._failQueue = prev.then(run, run).catch(() => false);
    return this._failQueue;
  },

  /** 打开失败清单（任务中心） */
  openFailures() {
    return this.openTaskCenter("failures");
  },

  /** 打开任务中心（任务进度 / 失败清单），同一时间只留一个弹窗 */
  openTaskCenter(tab) {
    if (this._taskCenterModal) { try { this._taskCenterModal.close(); } catch (e) { /* ignore */ } }
    const modal = new VnsTaskCenterModal(this.app, this, { tab: tab === "failures" ? "failures" : "tasks" });
    this._taskCenterModal = modal;
    modal.open();
    return modal;
  },

  async saveFavIndex(index) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await writeTextAtomic(adapter, this.favIndexPath(), JSON.stringify(index));
    } catch (e) { console.debug("[vns] 收藏索引保存失败", e.message); }
  },

  /* ---------- 抖音收藏：本地缓存（打开即显示，后台再刷新） ---------- */
  favCachePath() { return ".vns/douyin-fav-cache.json"; },

  async loadFavCache() {
    // v3：旧版缓存由点击自动化写入，可能把别的收藏夹（或全部收藏）内容错记到某夹名下，整体作废一次
    // v4：v3 的收藏夹页也缓存了，但那是 0.9.13 串夹修复之前写进去的；本版开始「先铺缓存再刷新」会真的信它，再作废一次
    // v5：0.9.16 存在「换夹后旧请求晚到，结果被记到新夹名下」的竞态，缓存里可能有串夹条目，再整体作废一次
    const CACHE_V = 5;
    const empty = { v: CACHE_V, at: 0, folders: [], bySource: {} };
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(this.favCachePath()))) return empty;
      const data = JSON.parse((await adapter.read(this.favCachePath())) || "{}");
      if (!data || typeof data !== "object") return empty;
      if (Number(data.v) !== CACHE_V) return empty;
      return {
        v: CACHE_V,
        at: Number(data.at) || 0,
        folders: Array.isArray(data.folders) ? data.folders : [],
        bySource: data.bySource && typeof data.bySource === "object" ? data.bySource : {},
        recent: Array.isArray(data.recent) ? data.recent.slice(0, 8) : []
      };
    } catch (e) { swallow("读收藏缓存", e); return empty; }
  },

  async saveFavCache(cache) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(this.favCachePath(), JSON.stringify(cache));
    } catch (e) { console.debug("[vns] 收藏缓存保存失败", e.message); }
  },

  /** 收藏缓存的内存副本，避免每次操作都读盘 */
  getFavCacheSync() {
    if (!this._favCache || this._favCache.v !== 5) this._favCache = { v: 5, at: 0, folders: [], bySource: {}, recent: [] };
    return this._favCache;
  },

  async putFavCache(part) {
    const cache = this.getFavCacheSync();
    if (part.folders) cache.folders = part.folders;
    if (part.source !== undefined && part.page) {
      part.page.at = part.page.at || Date.now();
      cache.bySource[part.source] = part.page;
    }
    // 每个收藏夹的页数据有十几到五十 KB，没有上限的话长期用下来 data.json 会无限长；
    // 超过 10 个时按每页记录的 at（最近刷新时间）淘汰最旧的，打开时会重新拉。
    pruneFavCacheSources(cache.bySource, 10);
    cache.v = 5;   // 必须是 5：loadFavCache 只认 v===5；v4 可能含 0.9.16 串夹写坏的条目
    cache.at = Date.now();
    this._favCache = cache;
    clearTimeout(this._favCacheT);
    this._favCacheT = setTimeout(() => { this.saveFavCache(cache).catch(() => {}); }, 400);
  },

  /** 记一下「最近打开过的收藏夹」，预取时优先热这几个 */
  touchFavRecent(fid) {
    try {
      const key = String(fid || "");
      if (!key) return;
      const cache = this.getFavCacheSync();
      const list = Array.isArray(cache.recent) ? cache.recent.map((x) => String(x)).filter((x) => x !== key) : [];
      cache.recent = [key, ...list].slice(0, 8);
      this._favCache = cache;
      clearTimeout(this._favCacheT);
      this._favCacheT = setTimeout(() => { this.saveFavCache(cache).catch(() => {}); }, 1200);
    } catch (e) { /* ignore */ }
  },

  /**
   * 后台预取：把最近打开过的几个收藏夹的第 1 页先拉进缓存（打开收藏窗口时触发一次）。
   * 串行、每个夹之间 1.5 秒、最多 favPrefetchMax 个；遇到风控立刻收手。
   * 前台正在读（_favLoadUntil 未过期）时先让路，避免两股请求同时打抖音。
   */
  async prefetchFavFolders(wv, opts) {
    opts = opts || {};
    if (this.settings.favPrefetch === false) return { ok: true, skipped: "off" };
    if (!wv) return { ok: false, skipped: "no-wv" };
    if (this._favPrefetchBusy) return { ok: true, skipped: "busy" };
    if (Number(this._favApiDownUntil || 0) > Date.now()) {
      return { ok: true, skipped: "api-down" };   // 直连刚失败过，别让预取白白占着签名器等 30 秒
    }
    this._favPrefetchBusy = true;
    const out = { tried: 0, done: 0, failed: 0, blocked: false };
    let apiFails = 0;
    try {
      const maxN = Math.max(0, Math.min(12, Number(opts.max) || Number(this.settings.favPrefetchMax) || 6));
      if (!maxN) return { ok: true, skipped: "off" };
      for (let i = 0; i < 120 && Date.now() < Number(this._favLoadUntil || 0); i++) await sleep(500);
      await sleep(opts.delay == null ? 2500 : Math.max(0, Number(opts.delay)));
      const cache = this.getFavCacheSync();
      const all = (Array.isArray(cache.folders) ? cache.folders : []).filter((f) => f && f.id !== undefined && String(f.id) !== "");
      if (!all.length) return { ok: true, skipped: "no-folders" };
      const recent = Array.isArray(cache.recent) ? cache.recent.map((x) => String(x)) : [];
      const byId = new Map(all.map((f) => [String(f.id), f]));
      const order = [];
      for (const id of recent) { const f = byId.get(id); if (f && !order.includes(f)) order.push(f); }
      const rest = all.filter((f) => !order.includes(f)).sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
      for (const f of rest) order.push(f);
      for (const f of order) {
        if (out.tried >= maxN || out.blocked) break;
        const key = String(f.id);
        if (opts.exclude !== undefined && String(opts.exclude) === key) continue;   // 用户正在看的那个夹交给前台
        const page = cache.bySource ? cache.bySource[key] : null;
        const have = (page && Array.isArray(page.items)) ? page.items.length : 0;
        const total = Number(f.total || 0) || 0;
        const covered = have >= Math.min(20, total || 20);
        if (covered && page && Date.now() - (Number(page.at) || 0) < 30 * 60 * 1000) continue;   // 半小时内刚拉过，不重复
        if (out.tried) await sleep(1500);
        out.tried += 1;
        const res = await this.apiDouyinFolderItems(wv, key, 0, 20).catch(() => null);
        if (!res || !res.ok) {
          out.failed += 1;
          apiFails += 1;
          if (res && res.blocked) { out.blocked = true; break; }
          if (apiFails >= 2) {   // 直连连挂两次 → 10 分钟短路，用户开夹不再白等签名器
            this._favApiDownUntil = Date.now() + 10 * 60 * 1000;
            break;
          }
          continue;
        }
        apiFails = 0;
        const list = (res.items || []).filter((it) => it && it.id).slice(0, 40);
        if (!list.length) continue;
        await this.putFavCache({
          source: key,
          page: { items: list, cursor: Math.min(Number(res.cursor) || 0, list.length), hasMore: !!res.hasMore, total: Number(res.total) || total, at: Date.now() },
        });
        out.done += 1;
      }
      this.writeFavFolderProbe({ tag: "prefetch-done", at: new Date().toISOString(), ...out, max: maxN }).catch(() => {});
      return { ok: true, ...out };
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).slice(0, 300) };
    } finally {
      this._favPrefetchBusy = false;
    }
  },

  /** 缓存目录（库内相对路径）；绝对路径/../ 一律退回 .vns（<img> 打不开库外文件） */
  cacheDirPath() {
    let d = String(this.settings.favCacheDir == null ? ".vns" : this.settings.favCacheDir).trim();
    d = d.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
    if (!d) return ".vns";
    if (/^[A-Za-z]:/.test(d) || d.startsWith("/") || d.split("/").includes("..")) return ".vns";
    try { return normalizePath(d); } catch (e) { return ".vns"; }
  },

  coverDirPath() { return normalizePath(this.cacheDirPath() + "/covers"); },

  coverIndexPath() { return normalizePath(this.cacheDirPath() + "/cover-index.json"); },

  async loadCoverIndex() {
    if (this._coverIndex) return this._coverIndex;
    try {
      const ad = this.app.vault.adapter;
      const p = this.coverIndexPath();
      if (!(await ad.exists(p))) { this._coverIndex = { v: 1, map: {} }; return this._coverIndex; }
      const j = JSON.parse((await ad.read(p)) || "{}");
      this._coverIndex = { v: 1, map: (j && j.map && typeof j.map === "object") ? j.map : {} };
    } catch (e) { swallow("读封面索引", e); this._coverIndex = { v: 1, map: {} }; }
    return this._coverIndex;
  },

  async saveCoverIndex() {
    // 保存中被再次请求时不能直接丢（会丢记录）：置脏标记，本轮结束再补一次
    if (this._coverIdxSaving) { this._coverIdxDirty = true; return; }
    this._coverIdxSaving = true;
    try {
      const ad = this.app.vault.adapter;
      await this.ensureCacheDir(this.coverDirPath());
      await writeTextAtomic(ad, this.coverIndexPath(), JSON.stringify(this._coverIndex || { v: 1, map: {} }));
    } catch (e) { swallow("存封面索引", e); } finally {
      this._coverIdxSaving = false;
      if (this._coverIdxDirty) { this._coverIdxDirty = false; this.saveCoverIndex(); }
    }
  },

  async ensureCacheDir(p) {
    const ad = this.app.vault.adapter;
    const parts = normalizePath(p).split("/").filter(Boolean);
    let cur = "";
    for (const seg of parts) {
      cur = cur ? cur + "/" + seg : seg;
      if (!(await ad.exists(cur))) { try { await ad.mkdir(cur); } catch (e) { /* 并发已建 */ } }
    }
  },

  /** 同步取本地封面路径；索引没加载/没命中返回空（调用方回退远程 URL） */
  coverLocalPath(id) {
    const key = String(id || "");
    if (!key) return "";
    const idx = this._coverIndex;
    const rec = idx && idx.map ? idx.map[key] : null;
    return rec && rec.p ? rec.p : "";
  },

  /** 封面缓存键：抖音条目用 aweme id；B站收藏条目没有 id，退回 bvid/aid */
  coverKey(item) {
    if (!item) return "";
    if (typeof item === "string") return item;
    return String(item.id || item.bvid || item.aid || "");
  },

  /** 封面 CDN 防盗链：B站图带抖音 Referer 会 403，抖音图则用抖音来源 */
  coverRefererFor(url) {
    const u = String(url || "");
    if (/hdslb\.com|bilibili\.com/i.test(u)) return "https://www.bilibili.com/";
    if (/ytimg\.com|youtube\.com|googleusercontent\.com|ggpht\.com/i.test(u)) return "https://www.youtube.com/";
    return "https://www.douyin.com/";
  },

  /**
   * 能直接喂给 <img src> / <video poster> 的封面地址：只返回已缓存到库内的那份（app://）。
   * Obsidian 的 CSP 是 `img-src app: data:`，远程封面（douyinpic 等）一定会被拦掉并在控制台刷错误，
   * 所以没有本地缓存就返回空串，调用方按「没有封面」处理。
   * 注意：缓存目录默认是隐藏目录 `.vns`，不进 Obsidian 的 vault 索引，
   * `getAbstractFileByPath(local)` 永远是 null；这里和收藏墙一样直接用 adapter 的 resource path。
   */
  coverUrlFor(id) {
    try {
      const local = this.coverLocalPath(id);
      if (!local) return "";
      const adapter = this.app.vault.adapter;
      return adapter && typeof adapter.getResourcePath === "function" ? adapter.getResourcePath(local) : "";
    } catch (e) {
      return "";
    }
  },

  coverUrls(item) {
    const out = [];
    const push = (u) => { u = String(u || ""); if (u && !out.includes(u)) out.push(u); };
    push(item && item.cover);
    const imgs = (item && item.imgs) || [];
    if (Array.isArray(imgs)) for (const u of imgs.slice(0, 3)) push(u);
    return out.slice(0, 3);
  },

  sniffImageExt(buf) {
    const b = buf || new Uint8Array(0);
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return "jpg";
    if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
    if (b.length > 12 && b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
    if (b.length > 3 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "gif";
    return "jpg";
  },

  async downloadCover(item) {
    // id 来自远端 JSON，拼进路径前先白名单化：否则 "../../笔记" 能写到库内任意位置
    const id = String(this.coverKey(item) || "").replace(/[^0-9A-Za-z_-]/g, "").slice(0, 64);
    if (!id) return { ok: false, err: "no-id" };
    const urls = this.coverUrls(item);
    if (!urls.length) return { ok: false, err: "no-url" };
    let bytes = null;
    for (const u of urls) {
      try {
        const res = await requestUrlTimeout({
          url: u, method: "GET", throw: false,
          headers: {
            "Referer": this.coverRefererFor(u),
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          }
        }, 20000);
        if (!res || res.status !== 200 || !res.arrayBuffer) continue;
        const buf = new Uint8Array(res.arrayBuffer);
        if (buf.length < 800) continue;
        bytes = buf;
        break;
      } catch (e) { swallow("封面下载", e); continue; }
    }
    if (!bytes) return { ok: false, err: "fetch-failed" };
    const rel = normalizePath(this.coverDirPath() + "/" + id + "." + this.sniffImageExt(bytes));
    try {
      await this.ensureCacheDir(this.coverDirPath());
      await this.app.vault.adapter.writeBinary(rel, bytes.buffer);
    } catch (e) {
      return { ok: false, err: "write-failed: " + String((e && e.message) || e).slice(0, 120) };
    }
    const idx = await this.loadCoverIndex();
    idx.map[id] = { p: rel, at: Date.now() };
    clearTimeout(this._coverIdxT);
    this._coverIdxT = setTimeout(() => { this.saveCoverIndex().catch(() => {}); }, 1500);
    return { ok: true, path: rel, bytes: bytes.length };
  },

  /**
   * 后台把卡片封面落地（并发 2、每轮最多 90 条、只补缺失或超 7 天的）。
   * 抖音墙和 B站收藏夹共用；已有任务在跑时新条目先排待办，跑完接着下，不丢。
   */
  async prefetchCovers(items) {
    if (this.settings.favCoverCache === false) return { ok: true, skipped: "off" };
    const list = Array.isArray(items) ? items.filter((it) => it && this.coverKey(it)) : [];
    if (!list.length) return { ok: true, skipped: "empty" };
    if (!this._coverPending) this._coverPending = new Map();
    const fresh = 7 * 24 * 3600 * 1000;
    const idxMap = (this._coverIndex && this._coverIndex.map) || {};
    let added = 0;
    for (const it of list) {
      if (added >= 90) break;
      const k = this.coverKey(it);
      const rec = idxMap[k];
      if (rec && rec.p && Date.now() - (Number(rec.at) || 0) < fresh) continue;
      if (this._coverPending.has(k)) continue;
      this._coverPending.set(k, it);
      added += 1;
    }
    if (!added && !this._coverBusy) {
      return { ok: true, skipped: "fresh", tried: 0, done: 0, failed: 0 };
    }
    if (this._coverBusy) return { ok: true, queued: this._coverPending.size };
    this._coverBusy = true;
    const out = { tried: 0, done: 0, failed: 0, skipped: 0 };
    try {
      while (this._coverPending.size) {
        const batch = [...this._coverPending.values()].slice(0, 90);
        for (const it of batch) this._coverPending.delete(this.coverKey(it));
        const idx = await this.loadCoverIndex();
        idx.map = idx.map || {};
        const queue = [];
        for (const it of batch) {
          const k = this.coverKey(it);
          const rec = idx.map[k];
          if (rec && rec.p && Date.now() - (Number(rec.at) || 0) < fresh) { out.skipped += 1; continue; }
          if (!this.coverUrls(it).length) { out.skipped += 1; continue; }
          queue.push(it);
        }
        if (!queue.length) continue;
        let cur = 0;
        const worker = async () => {
          while (cur < queue.length) {
            const it = queue[cur++];
            out.tried += 1;
            const r = await this.downloadCover(it).catch(() => ({ ok: false }));
            if (r && r.ok) {
              out.done += 1;
              const img = this._coverImgs ? this._coverImgs.get(this.coverKey(it)) : null;
              if (img && img.isConnected && r.path) {
                try { img.src = this.app.vault.adapter.getResourcePath(r.path); } catch (e) { /* ignore */ }
              }
            } else { out.failed += 1; }
            await new Promise((r2) => setTimeout(r2, 120));
          }
        };
        await Promise.all([worker(), worker()]);
      }
      await this.evictCovers(600).catch(() => {});
      return { ok: true, ...out };
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).slice(0, 200) };
    } finally {
      this._coverBusy = false;
      // await 期间新排进来的条目（比如点「加载更多」或从抖音墙切到 B站）接着下
      if (this._coverPending && this._coverPending.size) {
        const next = [...this._coverPending.values()];
        this._coverPending.clear();
        this.later(() => { this.prefetchCovers(next).catch(() => {}); }, 0);
      }
    }
  },

  /** 封面数量超上限：删最旧的（索引同步清） */
  async evictCovers(maxN) {
    const idx = await this.loadCoverIndex();
    const keys = Object.keys(idx.map || {});
    if (keys.length <= maxN) return;
    keys.sort((a, b) => (Number(idx.map[a].at) || 0) - (Number(idx.map[b].at) || 0));
    const drop = keys.slice(0, keys.length - maxN);
    const ad = this.app.vault.adapter;
    const base = this.coverDirPath() + "/";
    for (const k of drop) {
      const rec = idx.map[k];
      const p = rec && rec.p ? String(rec.p) : "";
      // 只删封面目录里的文件：索引可能被同步/手改，越界项只清索引、不动磁盘
      if (p && p.startsWith(base) && !p.includes("..")) {
        try { if (await ad.exists(p)) await ad.remove(p); } catch (e) { /* ignore */ }
      }
      delete idx.map[k];
    }
    await this.saveCoverIndex();
  },

  /* ---------- 抖音收藏：常驻隐藏 webview（关掉窗口也不重连） ---------- */
  getFavHost() {
    let host = this._favHost;
    if (host && host.isConnected) return host;
    host = document.createElement("div");
    host.className = "vns-fav-wv-host";
    // 必须真正渲染（display:none 会让抖音页面不加载），所以挪到屏幕外
    setElStyle(host, "cssText", "position:fixed;left:-12000px;top:0;width:1100px;height:760px;opacity:0;pointer-events:none;z-index:-1;overflow:hidden;");
    document.body.appendChild(host);
    this._favHost = host;
    return host;
  },

  /** 复用常驻的两个抖音 webview：wv=全部收藏，fwv=收藏夹分类页 */
  getFavWebviews() {
    const host = this.getFavHost();
    const mk = (src) => {
      const wv = document.createElement("webview");
        wv.classList.add("vns-webview");
      wv.setAttribute("partition", DOUYIN_PARTITION);
      wv.setAttribute("src", src);
      wv.setAttribute("webpreferences", "backgroundThrottling=false");
      setElStyle(wv, "cssText", "width:1100px;height:700px;");
      host.appendChild(wv);
      return wv;
    };
    if (!this._favWv || !this._favWv.isConnected) {
      this._favWv = mk("https://www.douyin.com/user/self?showTab=favorite_collection");
      this._favSignerOk = false;
    }
    if (!this._favFwv || !this._favFwv.isConnected) {
      // 注意：不要直接开 showSubTab=favorite_folder —— 抖音对直接深链常返回「验证码中间页」，
      // 那样这个 webview 永远等不到可用页面，收藏夹分类就一直读不到。
      // 统一先开普通收藏页，再由 loadDouyinFolders 自己点「收藏夹」tab。
      this._favFwv = mk("https://www.douyin.com/user/self?showTab=favorite_collection");
      this._favFwvOk = false;
    }
    return { wv: this._favWv, fwv: this._favFwv, host };
  },

  /** 预热：插件启动后悄悄把收藏页挂起来并读一次缓存，之后打开窗口几乎瞬开 */
  warmFavWebviews() {
    if (this._favWarm) return;
    this._favWarm = true;
    // 启动后再补一次：有些环境启动瞬间分区会话还没就绪，这里兜底把抖音 Cookie 同步进设置
    this.syncDouyinCookiesFromSession().catch(() => {});
    this.loadFavCache().then((c) => { if (c && c.at) this._favCache = c; }).catch(() => {});
    const { wv, fwv } = this.getFavWebviews();
    this.waitFavSigner(wv, 60000).then((ok) => { this._favSignerOk = ok; }).catch(() => {});
    // 收藏夹页也一起预热（只等页面渲染，不要求 webSignUrl），这样打开选片窗不用再等
    this.waitDouyinPage(fwv, 60000).then((ok) => { if (ok) this._favFwvOk = true; }).catch(() => {});
  },

  openFavSync(opts) { this.warmFavWebviews(); new DouyinFavSyncModal(this.app, this, opts || {}).open(); },

  /** P0：从告警点一下就到能修的地方 */
  repairHealth(where) {
    const w = String(where || "");
    try {
      if (w === "gallery") { this.closeConsole(); this.openFavGallery(); return; }
      if (w.startsWith("settings:")) { this.openSettingsTo(w.slice(9)); return; }
      this.openSettingsTo("note");
    } catch (e) { /* ignore */ }
  },

  openSettingsTo(sec) {
    const id = sec || "note";
    try {
      if (this.app.setting && typeof this.app.setting.open === "function") this.app.setting.open();
      const tab = this.app.setting && this.app.setting.openTabById ? this.app.setting.openTabById(this.manifest.id) : null;
      if (tab && typeof tab.setSection === "function") tab.setSection(id);
      else if (tab && typeof tab.display === "function") tab.display();
    } catch (e) {
      console.debug("[vns] 打开设置分区失败", e && e.message);
      vnsNotice("打开设置失败，请手动：设置 → 第三方插件 → Video Note Studio", 6000);
    }
  },

  /** 统一「我的收藏」入口：弹窗顶部切换 抖音/B站 平台，复用两套选片界面 */
  openFavHub(platform) {
    this.recordHabit("open-fav-hub");
    const modal = new FavHubModal(this.app, this, platform || this._favHubPlatform || "douyin");
    this._favHubModal = modal;
    modal.open();
    return modal;
  },

  /** 打开 YouTube / TikTok 链接选片窗口（没有收藏夹接口：粘贴链接 → 解析 → 播放 / 生成笔记） */
  openWebFav(platform) {
    const p = platform === "tiktok" ? "tiktok" : "youtube";
    if (this._webFavModal) { try { this._webFavModal.close(); } catch (e) { /* ignore */ } }
    const modal = new WebFavModal(this.app, this, p);
    this._webFavModal = modal;
    modal.open();
    return modal;
  },

  /** 打开 YouTube 收藏窗口（赞过的视频 / 播放列表 → 卡片墙选片） */
  openYouTubeFav(opts) {
    if (this._ytFavModal) { try { this._ytFavModal.close(); } catch (e) { /* ignore */ } }
    const modal = new YouTubeFavModal(this.app, this, opts || {});
    this._ytFavModal = modal;
    modal.open();
    return modal;
  },

  /** 侧栏唯一入口：工作台（贴链接 / 我的收藏 / 知识库 / 批量队列 / 概念词条） */
  openWorkbench() {
    if (this._workbenchModal) { try { this._workbenchModal.close(); } catch (e) { /* ignore */ } }
    const modal = new VnsWorkbenchModal(this.app, this);
    this._workbenchModal = modal;
    modal.open();
    return modal;
  },

  openBiliFav(opts) {
    if (this._biliFavModal) { try { this._biliFavModal.close(); } catch (e) { /* ignore */ } }
    const modal = new BiliFavModal(this.app, this, opts || {});
    this._biliFavModal = modal;
    modal.open();
    return modal;
  },

  /** 最近生成的抖音收藏笔记（按收藏索引里的改动时间倒序） */
  recentFavNotes(n) {
    const idx = (this._galleryModal && this._galleryModal.index) || {};
    const rows = Object.keys(idx).map((id) => ({ id, path: idx[id] })).filter((x) => x.path);
    rows.sort((a, b) => (b.path > a.path ? 1 : -1));
    return rows.slice(0, n || 6).map((x) => ({ path: x.path, name: x.path.split("/").pop().replace(/\.md$/, "") }));
  },

  async openFavGallery(opts) {
    this.warmFavWebviews();
    if (this._galleryModal) { try { this._galleryModal.close(); } catch (e) { /* ignore */ } }
    const modal = new DouyinFavGalleryModal(this.app, this);
    this._galleryModal = modal;
    modal.open();
    // 1.5.0：从「登录过期」提示点进来时，直接替用户把登录窗口开起来
    if (opts && opts.relogin) {
      this.later(() => {
        try { modal.loginFromGallery && modal.loginFromGallery(); } catch (e) { /* ignore */ }
      }, 400);
    }
    return modal;
  },

  /** 常驻定时同步：设置分钟数 > 0 时，按间隔自动跑（每分钟检查一次） */
  maybeTimerSync() {
    if (!this.settings.favAutoSync) return;   // 总开关关闭时，定时同步也不能跑
    const min = Number(this.settings.favEveryMin) || 0;
    if (min <= 0 || this._favSyncing) return;
    const last = Number(this.settings.favLastSync) || 0;
    if (Date.now() - last < min * 60 * 1000) return;
    this._favSyncing = true;
    try { this.openFavSync(); } catch (e) { this._favSyncing = false; }
  },

  /** 启动时按需自动同步一次（默认关闭；距上次超过 12 小时才跑） */
  maybeAutoSyncFavorites() {
    if (!this.settings.favAutoSync) return;
    const last = Number(this.settings.favLastSync) || 0;
    if (Date.now() - last < 12 * 3600 * 1000) return;
    this.later(() => {
      try { this.openFavSync(); } catch (e) { console.debug("[vns] 自动同步收藏失败", e.message); }
    }, 8000);
  },

  /** 收藏条目的远程封面地址（预览弹窗用；本地封面优先由调用方处理） */
  favCoverUrl(item) {
    const it = item || {};
    const c = it.cover || it.coverUrl || (it.video && it.video.cover) || "";
    return c ? String(c).replace(/^http:/, "https:") : "";
  }
};
