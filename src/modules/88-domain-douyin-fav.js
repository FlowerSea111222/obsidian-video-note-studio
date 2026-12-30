/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：抖音收藏夹抓取 / 接口 / 播放缓存。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsDouyinFavDomain = {
  /** 直链缓存文件（内存 + 磁盘）：同一作品 20 分钟内复用，打开笔记秒出画面 */
  playCachePath() { return ".vns/douyin-play-cache.json"; },

  async loadPlayCache() {
    if (this._playCache) return this._playCache;
    this._playCache = new Map();
    try {
      const a = this.app.vault.adapter;
      if (await a.exists(this.playCachePath())) {
        const j = JSON.parse((await a.read(this.playCachePath())) || "{}");
        for (const k of Object.keys(j || {})) {
          const v = j[k];
          if (v && v.at && Array.isArray(v.urls) && v.urls.length) this._playCache.set(String(k), v);
        }
      }
    } catch (e) { /* 缓存坏了就当没有 */ }
    return this._playCache;
  },

  playCached(id, maxAgeMs) {
    const c = this._playCache && this._playCache.get(String(id));
    if (!c || !Array.isArray(c.urls) || !c.urls.length) return null;
    if (Date.now() - Number(c.at || 0) > (maxAgeMs || PLAY_CACHE_TTL)) return null;
    return c;
  },

  async putPlayCache(id, data) {
    if (!data || !Array.isArray(data.urls) || !data.urls.length) return;
    try {
      await this.loadPlayCache();
      this._playCache.set(String(id), {
        at: Date.now(), urls: data.urls.slice(0, 8), cover: data.cover || "",
        dur: data.dur || 0, desc: data.desc || "", author: data.author || "",
      });
      const obj = {};
      for (const [k, v] of this._playCache) obj[k] = v;
      const a = this.app.vault.adapter;
      if (!(await a.exists(".vns"))) await a.mkdir(".vns");
      await a.write(this.playCachePath(), JSON.stringify(obj));
    } catch (e) { console.debug("[vns] 直链缓存写入失败", e && e.message); }
  },

  /**
   * 解析抖音直链（带缓存 + 并发去重）。
   * 命中缓存直接返回：打开笔记时播放器立刻有画面；缓存偏旧时先给旧的，后台悄悄刷新。
   */
  async resolveDouyinPlay(id, opts) {
    opts = opts || {};
    const key = String(id || "");
    if (!key) return { err: "no-id" };
    await this.loadPlayCache();
    const cached = this.playCached(key, opts.maxAge);
    if (cached && !opts.force) {
      if (Date.now() - Number(cached.at || 0) > PLAY_CACHE_SOFT
        && !(this._playInflight && this._playInflight.has(key))) {
        this.resolveDouyinPlay(key, { force: true }).catch(() => {});
      }
      return cached;
    }
    this._playInflight = this._playInflight || new Map();
    if (this._playInflight.has(key)) return this._playInflight.get(key);
    const task = this._resolveDouyinPlayRemote(key)
      .then((r) => { if (r && !r.err) this.putPlayCache(key, r).catch(() => {}); return r; })
      .finally(() => { try { this._playInflight.delete(key); } catch (e) { /* ignore */ } });
    this._playInflight.set(key, task);
    return task;
  },

  /** 真正去抖音页面里取一次直链（不走缓存） */
  async _resolveDouyinPlayRemote(id) {
    const wv = await this.ensureHiddenWv();
    if (!this._hwvOk) return { err: "没连上抖音（请先在设置里扫码登录）" };
    const js = `(async () => {
      const P = 'device_platform=webapp&aid=6383&channel=channel_pc_web&pc_client_type=1&pc_libra_divert=Windows&update_version_code=170400&version_code=170400&version_name=17.4.0&cookie_enabled=true&platform=PC';
      try {
        const r = await fetch('https://www.douyin.com/aweme/v1/web/aweme/detail/?' + P + '&aweme_id=' + ${JSON.stringify(String(id))}, { credentials: 'include' });
        const t = await r.text();
        const j = JSON.parse(t);
        const d = j && j.aweme_detail;
        if (!d) return JSON.stringify({ err: (j && (j.status_msg || j.filter_detail || 'no-detail')) || 'no-detail', status: r.status });
        const v = d.video || {};
        const urls = [];
        const seen = {};
        const addUrl = (u) => {
          if (typeof u !== "string" || u.indexOf("http") !== 0) return;
          if (u.indexOf("douyin-pc-web/") >= 0 || u.indexOf("/uuu_") >= 0) return; // CDN 占位片，没有音轨
          if (seen[u]) return;
          seen[u] = 1;
          urls.push(u);
        };
        for (const u of (((v.play_addr_h264 || {}).url_list) || [])) addUrl(u);
        for (const u of (((v.play_addr || {}).url_list) || [])) addUrl(u);
        for (const u of (((v.download_addr || {}).url_list) || [])) addUrl(u);
        for (const br of (v.bit_rate || []).slice().sort((a, b) => Number(b.bit_rate || 0) - Number(a.bit_rate || 0))) {
          for (const u of (((br.play_addr || {}).url_list) || [])) addUrl(u);
        }
        const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.dynamic_cover || {}).url_list) || [])[0]) || '';
        const dur = Number(v.duration || 0);
        const desc = String(d.desc || '');
        const author = String(((d.author || {}).nickname) || '');
        return JSON.stringify({ urls: urls.slice(0, 8), cover: cover, dur: dur > 1000 ? Math.round(dur / 1000) : dur, desc: desc, author: author });
      } catch (e) { return JSON.stringify({ err: String(e.message || e) }); }
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      return JSON.parse(raw || "{}");
    } catch (e) {
      return { err: String(e.message || e) };
    }
  },

  /** 收藏夹 tab 的页面地址 */
  douyinFolderUrl() {
    return "https://www.douyin.com/user/self?showTab=favorite_collection&showSubTab=favorite_folder";
  },

  /**
   * 抖音的「收藏夹」不是独立 URL，showSubTab 参数经常失效，必须点 tab。
   * 因此这里做三件事：
   *  1. 自己找「收藏夹」tab 并点一下；
   *  2. 用通用深度扫描在 React props 里找任意层级带 collectionFolderId 的对象
   *     （原来只扫 ul[data-e2e=scroll-list] > li 的祖先链，DOM 一改版就全空）；
   *  3. 读不到时把诊断信息（tab 文本、资源请求、DOM 采样）写到 .vns/fav-folder-diag.json。
   */
  async loadDouyinFolders(wv) {
    // 优先直连接口：/aweme/v1/web/collects/list/ 直接给收藏夹，不依赖页面 DOM/React 渲染
    try {
      const api = await this.apiDouyinFolders(wv);
      if (api && api.ok && api.folders.length) {
        this._favFolderDiag = { via: "api", count: api.folders.length, folders: api.folders.slice(0, 20) };
        this.writeFavFolderProbe({
          tag: "load-douyin-folders-api-ok", at: new Date().toISOString(),
          count: api.folders.length, folders: api.folders.slice(0, 20),
        }).catch(() => {});
        return api.folders;
      }
      this._favFolderDiag = { via: "api-failed", err: (api && api.err) || "", blocked: !!(api && api.blocked) };
    } catch (e) { console.debug("[vns] 接口读收藏夹失败，回退点页面", e.message); }
    // 兜底：老办法，点页面 + 扫 React fiber
    const js = `(async () => {
      const diag = { href: location.href, tabs: [], tabClicked: 0, li: 0, fiber: 0, globals: [], res: [], sample: '', note: '' };
      try {

      for (let i = 0; i < 20; i += 1) {
        if (document.body && document.body.querySelector('a, span, div')) break;
        await wait(500);
      }
      await wait(800);

      const map = new Map();
      const put = (obj) => {
        const id = obj.collectionFolderId || obj.collectFolderId;
        if (!id) return false;
        const key = String(id);
        if (!/^[0-9]{4,}$/.test(key)) return false;
        const name = obj.collectionFolderName || obj.collectFolderName || obj.folderName || obj.collectName || obj.name || '';
        const total = Number(obj.videoTotal || obj.awemeCount || obj.itemTotal || obj.total || 0) || 0;
        const prev = map.get(key);
        const clean = String(name).replace(/\\s+/g, ' ').trim();
        if (!prev || (!prev.name && clean)) {
          map.set(key, { id: key, name: clean || (prev && prev.name) || '', total: total || (prev && prev.total) || 0 });
        }
        return true;
      };
      const SKIP = { return: 1, child: 1, sibling: 1, stateNode: 1, alternate: 1, memoizedState: 1, updateQueue: 1, _owner: 1, ref: 1 };
      const walk = (val, depth) => {
        if (!val || typeof val !== 'object' || depth > 5) return;
        if (Array.isArray(val)) {
          for (let i = 0; i < val.length && i < 200; i += 1) walk(val[i], depth + 1);
          return;
        }
        let hit = false;
        try { hit = put(val); } catch (e) {}
        if (hit) return;
        let keys = [];
        try { keys = Object.keys(val); } catch (e) { return; }
        for (const k of keys) {
          if (SKIP[k]) continue;
          let v2 = null;
          try { v2 = val[k]; } catch (e) { continue; }
          if (v2 && typeof v2 === 'object') walk(v2, depth + 1);
        }
      };
      const scanDom = () => {
        let li = 0;
        const els = document.querySelectorAll('*');
        for (let i = 0; i < els.length; i += 1) {
          const el = els[i];
          if (el.tagName === 'LI') li += 1;
          let pk = null;
          try { pk = Object.keys(el).find((x) => x.indexOf('__reactProps$') === 0); } catch (e) {}
          if (pk) { try { walk(el[pk], 0); } catch (e) {} }
          if (map.size) continue;
          let fk = null;
          try { fk = Object.keys(el).find((x) => x.indexOf('__reactFiber$') === 0); } catch (e) {}
          if (!fk) continue;
          let node = el[fk];
          for (let d = 0; d < 8 && node; d += 1) {
            try { walk(node.memoizedProps, 0); } catch (e) {}
            node = node.return;
          }
        }
        diag.li = li;
        diag.fiber = map.size;
      };

      scanDom();

      diag.title = document.title || '';
      diag.hasUse = typeof (window.use && window.use('webSignUrl')) === 'function';
      diag.captcha = /验证码|captcha/i.test(diag.title) || !!document.querySelector('#captcha_container,.captcha_verify_container,.captcha-verify-container');

      if (!map.size) {
        // 找「收藏夹」tab：叶子文本全等优先，其次 role=tab / data-e2e 里带 favorite、或文本包含「收藏夹」
        const pick = new Set();
        const addCands = (nodes) => {
          for (const el of nodes) {
            if (!el || !el.isConnected) continue;
            pick.add(el);
            // 一起点它最近的、看起来可点的祖先（真 tab 通常挂在外层）
            let up = el.parentElement;
            for (let d = 0; d < 3 && up; d += 1) { pick.add(up); up = up.parentElement; }
          }
        };
        addCands(Array.from(document.querySelectorAll('span, div, a, p')).filter((el) => {
          if (el.children && el.children.length) return false;
          const t = (el.textContent || '').replace(/\\s+/g, '').trim();
          return t === '收藏夹' || t.indexOf('收藏夹') === 0;
        }));
        addCands(Array.from(document.querySelectorAll('[role="tab"], [data-e2e*="favorite"], [data-e2e*="collect"]')).filter((el) => {
          const t = (el.textContent || '').replace(/\\s+/g, '').trim();
          return t && t.length <= 12 && /收藏夹|合集|收藏/.test(t);
        }));
        const cands = Array.from(pick).slice(0, 12);
        diag.tabs = cands.slice(0, 8).map((el) => (el.textContent || '').trim().slice(0, 20));
        const resStart = performance.getEntriesByType('resource').length;
        let tries = 0;
        for (const el of cands) {
          if ((el.textContent || '').indexOf('收藏夹') < 0) continue;
          if (tries >= 6) break;
          tries += 1;
          try {
            const a = el.closest ? el.closest('a') : null;
            const guard = (ev) => { try { ev.preventDefault(); } catch (e) {} };
            if (a) a.addEventListener('click', guard, true);
            const fire = (t, type) => {
              try {
                const C = type.indexOf('pointer') === 0 ? (window.PointerEvent || window.MouseEvent) : window.MouseEvent;
                t.dispatchEvent(new C(type, { bubbles: true, cancelable: true, view: window, button: 0, pointerType: 'mouse' }));
              } catch (e) {}
            };
            try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
            fire(el, 'pointerdown'); fire(el, 'mousedown'); fire(el, 'pointerup'); fire(el, 'mouseup');
            try { el.click(); } catch (e) {}
            diag.tabClicked += 1;
            if (a) setTimeout(() => { try { a.removeEventListener('click', guard, true); } catch (e) {} }, 3000);
          } catch (e) {}
          await wait(900);
          if (map.size) break;
        }
        if (diag.tabClicked) {
          diag.hrefAfter = location.href;
          await wait(2200);
          scanDom();
          try {
            const all = performance.getEntriesByType('resource').map((r) => r.name);
            diag.resAfter = all.slice(resStart).filter((u) => /collect|favor|folder/i.test(u)).slice(-8).map((u) => u.slice(0, 240));
          } catch (e) {}
          if (!map.size) {
            try {
              diag.emptyNotice = /暂无收藏夹/.test(document.body.innerText || '');
              const pn = document.querySelector('[data-e2e="user-favorite-list"], [data-e2e="scroll-list"]');
              diag.panelHtml = pn ? String(pn.outerHTML || '').slice(0, 1200) : '';
            } catch (e) {}
          }
        }
      }

      if (!map.size) {
        for (const g of ['__INITIAL_STATE__', '_ROUTER_DATA', '__NEXT_DATA__', '__NUXT__']) {
          if (window[g]) { diag.globals.push(g); try { walk(window[g], 0); } catch (e) {}
          }
        }
      }

      // 最后一招：页面自己请求过收藏夹列表接口，拿到那个 URL 用凭据重放一次，直接从 JSON 里挖
      if (!map.size) {
        try {
          const urls = performance.getEntriesByType('resource').map((r) => r.name)
            .filter((u) => /folder|collect|favor/i.test(u) && new RegExp("aweme/|api|web/").test(u));
          for (const u of urls.slice(-6).reverse()) {
            try {
              const r = await fetch(u, { credentials: 'include' });
              if (!r || !r.ok) continue;
              const j = await r.json();
              walk(j, 0);
              if (map.size) { diag.note = 'via-api:' + u.slice(0, 160); break; }
            } catch (e) { /* 下一个 */ }
          }
        } catch (e) { /* ignore */ }
      }

      for (let round = 0; round < 6 && !map.size; round += 1) {
        const lis = document.querySelectorAll('ul[data-e2e="scroll-list"] > li, [data-e2e="scroll-list"] li');
        const last = lis[lis.length - 1];
        if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
        window.scrollBy(0, 1600);
        await wait(1300);
        scanDom();
      }

      if (!map.size) {
        try {
          const res = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => /collect|favor|folder/i.test(u));
          diag.res = res.slice(-8).map((u) => u.slice(0, 220));
          diag.sample = (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 300);
        } catch (e) {}
      }

      return JSON.stringify({ folders: Array.from(map.values()), diag: diag });
      } catch (err) {
        try { diag.err = String((err && err.stack) || err).slice(0, 700); } catch (e) {}
        return JSON.stringify({ folders: [], diag: diag, err: diag.err || 'unknown' });
      }
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      const j = JSON.parse(raw || "{}");
      const folders = Array.isArray(j.folders) ? j.folders : [];
      this._favFolderDiag = j.diag || null;
      if (!folders.length && this._favFolderDiag) {
        console.debug("[vns] 收藏夹为空，诊断：", JSON.stringify(this._favFolderDiag).slice(0, 800));
        this.writeFavFolderDiag(j.diag).catch(() => {});
      }
      // 成败都留一份诊断：成功时能看到实际命中的 tab/接口，方便以后加固
      this.writeFavFolderProbe({
        tag: folders.length ? "load-douyin-folders-ok" : "load-douyin-folders-empty",
        at: new Date().toISOString(),
        count: folders.length,
        folders: folders.slice(0, 20),
        diag: this._favFolderDiag,
      }).catch(() => {});
      return folders;
    } catch (e) {
      console.debug("[vns] 读收藏夹失败", e.message);
      this.writeFavFolderProbe({ tag: "load-douyin-folders-error", at: new Date().toISOString(), error: String((e && e.message) || e) }).catch(() => {});
      return [];
    }
  },

  /** 点进第 index 个收藏夹，把网格里的视频 id 收集出来（含向下滚动） */
  async loadDouyinFolderIds(wv, target) {
    const isId = typeof target === "string" && /^\d{6,}$/.test(target);
    const sel = isId ? `id` : `idx`;
    const arg = isId ? `'${target}'` : String(Number(target) || 0);
    const js = `(async () => {
      const seen = () => {
        const s = new Set();
        for (const a of Array.from(document.querySelectorAll('a[href*="/video/"]'))) {
          const h = String(a.getAttribute('href'));
          const i0 = h.indexOf('/video/');
          if (i0 < 0) continue;
          let n = '';
          for (const ch of h.slice(i0 + 7)) { if (ch >= '0' && ch <= '9') n += ch; else break; }
          if (n.length >= 6) s.add(n);
        }
        return s;
      };
      const folderIdOf = (li) => {
        const k = Object.keys(li).find((x) => x.indexOf('__reactFiber$') === 0);
        let node = k ? li[k] : null;
        for (let i = 0; i < 10 && node; i += 1) {
          const p = node.memoizedProps;
          const info = p && (p.itemInfo || p.data);
          if (info && info.collectionFolderId) return String(info.collectionFolderId);
          node = node.return;
        }
        return '';
      };
      for (let i = 0; i < 25; i += 1) {
        if (document.querySelectorAll('ul[data-e2e="scroll-list"] > li').length) break;
        await wait(1000);
      }
      const mode = '${sel}';
      const want = ${arg};
      let li = null;
      if (mode === 'id') {
        for (let round = 0; round < 12 && !li; round += 1) {
          const lis = Array.from(document.querySelectorAll('ul[data-e2e="scroll-list"] > li'));
          for (const cand of lis) { if (folderIdOf(cand) === want) { li = cand; break; } }
          if (li) break;
          const last = lis[lis.length - 1];
          if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
          window.scrollBy(0, 1400);
          await wait(1200);
        }
      } else {
        li = Array.from(document.querySelectorAll('ul[data-e2e="scroll-list"] > li'))[want];
      }
      if (!li) return JSON.stringify({ err: 'no-folder' });
      try { performance.clearResourceTimings(); } catch (e) {}
      try { li.scrollIntoView({ block: 'center' }); } catch (e) {}
      await wait(700);
      const el = li.querySelector('.pZnOIHUE') || li;
      const r = el.getBoundingClientRect();
      const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((t) => {
        try { el.dispatchEvent(new (t.indexOf('pointer') === 0 ? PointerEvent : MouseEvent)(t, o)); } catch (e) {}
      });
      let ids = seen();
      for (let i = 0; i < 20 && ids.size <= 12; i += 1) { await wait(1000); ids = seen(); }
      const findScroller = () => {
        let el = document.querySelector('a[href*="/video/"]');
        while (el && el !== document.body) {
          const cs = getComputedStyle(el);
          if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 80) return el;
          el = el.parentElement;
        }
        return null;
      };
      const scroller = findScroller();
      let idle = 0;
      for (let round = 0; round < 60; round += 1) {
        if (ids.size >= 80) break;
        const before = ids.size;
        if (scroller) {
          scroller.scrollTop = scroller.scrollHeight;
        } else {
          window.scrollBy(0, 1200);
        }
        const last = document.querySelector('a[href*="/video/"]:last-of-type');
        if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
        await wait(900);
        ids = seen();
        if (ids.size <= before) {
          idle += 1;
          if (idle >= 4) break;
        } else {
          idle = 0;
        }
      }
      return JSON.stringify({ ids: Array.from(ids), href: location.href, count: ids.size });
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      return JSON.parse(raw || "{}");
    } catch (e) {
      return { err: String(e.message || e) };
    }
  },

  /**
   * 读某个收藏夹（分类）里的视频。
   * 不再猜接口：点开分类卡片 → 探针自动吸收页面真实请求 → 需要更多就滚动触发下一页。
   * 返回 { ok, items, ids, cursor, hasMore, total, seen, urls, err }
   */
  async fetchDouyinFolderPage(wv, folderId, cursor, count, opts) {
    const fid = String(folderId || "");
    const cur = Math.max(0, parseInt(cursor, 10) || 0);
    const cnt = Math.max(1, Math.min(20, parseInt(count, 10) || 20));
    // 夹的总数（来自夹列表）：用来判断「只抓到一部分」，别把部分显示成「没有更多了」
    const totalHint = Math.max(0, parseInt((opts && opts.totalHint), 10) || 0);
    await this.installDouyinTap(wv);
    const js = `(async () => {
      const fid = ${JSON.stringify(fid)};
      const cur = ${cur};
      const cnt = ${cnt};
      const totalHint = ${totalHint};
      const out = { ok: false, tap: true };
      const T = window.__vnsTap;
      if (!T) { out.err = 'tap-missing'; return JSON.stringify(out); }
      if (!T.items) T.items = [];
      if (!T.urls) T.urls = [];
      T.pin = fid;
      const mapIt = (it) => {
        const v = it.video || {};
        const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.origin_cover || {}).url_list) || [])[0]) || '';
        const playHi = (${PICK_PLAY_SRC})(v);
        const play = playHi;
        const imgs = (it.images || []).map((im) => ((im.url_list) || [])[0] || '').filter((x) => !!x);
        const dur = Number(v.duration || 0);
        const stat = it.statistics || {};
        return {
          id: String(it.aweme_id || ''),
          desc: String(it.desc || ''),
          author: String(((it.author || {}).nickname) || ''),
          time: Number(it.create_time || 0),
          dur: Math.round(dur > 1000 ? dur / 1000 : dur),
          cover: cover,
          play: playHi,
          imgs: imgs,
          type: imgs.length ? 'image' : 'video',
          digg: Number(stat.digg_count || 0),
          comment: Number(stat.comment_count || 0),
          collect: Number(stat.collect_count || 0)
        };
      };
      const folderIdOf = (li) => {
        const k = Object.keys(li).filter((x) => x.indexOf('__reactFiber$') === 0)[0];
        let node = k ? li[k] : null;
        for (let i = 0; i < 10 && node; i += 1) {
          const p = node.memoizedProps;
          const info = p && (p.itemInfo || p.data);
          if (info && info.collectionFolderId) return String(info.collectionFolderId);
          node = node.return;
        }
        return '';
      };
      const isGrid = () => {
        const lis = Array.from(document.querySelectorAll('ul[data-e2e="scroll-list"] > li'));
        for (const c of lis) { if (folderIdOf(c)) return true; }
        return false;
      };
      const tabCands = () => {
        const stack = [];
        const push = (e) => { if (e && e.isConnected && stack.indexOf(e) < 0) stack.push(e); };
        for (const e of Array.from(document.querySelectorAll('span,div,a,p,li'))) {
          const t = (e.textContent || '').trim();
          if (t && t.length <= 6 && t.indexOf('收藏夹') === 0) push(e);
        }
        for (const e of Array.from(document.querySelectorAll('[role="tab"],[data-e2e*="favorite"],[data-e2e*="collect"]'))) {
          const t = (e.textContent || '').trim();
          if (t && t.length <= 12 && t.indexOf('收藏夹') >= 0) push(e);
        }
        return stack;
      };
      const clickFavTab = async () => {
        const cands = tabCands();
        out.tabCands = cands.length;
        out.tabTexts = cands.slice(0, 8).map((e) => (e.textContent || '').trim().slice(0, 12));
        let n = 0;
        for (const el of cands.slice(0, 6)) {
          try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
          await wait(250);
          const r = el.getBoundingClientRect();
          const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
          for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
            try { el.dispatchEvent(new (t.indexOf('pointer') === 0 ? PointerEvent : MouseEvent)(t, o)); } catch (e) {}
          }
          n += 1;
          await wait(1000);
          if (isGrid()) break;
        }
        out.tabClicked = n;
        await wait(1200);
        return n;
      };
      const openFolder = async () => {
        let triedTab = false;
        let backed = false;
        for (let round = 0; round < 22; round += 1) {
          const lis = Array.from(document.querySelectorAll('ul[data-e2e="scroll-list"] > li'));
          let li = null;
          for (const c of lis) { if (folderIdOf(c) === fid) { li = c; break; } }
          if (!li) {
            if (!triedTab) {
              triedTab = true;
              const n = await clickFavTab();
              if (n > 0) continue;
            }
            const inside = !isGrid() && document.querySelectorAll('a[href*="/video/"]').length > 6;
            if (!backed && inside) {
              backed = true;
              out.backed = true;
              try { history.back(); } catch (e) {}
              await wait(1800);
              continue;
            }
            const last = lis[lis.length - 1];
            if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
            try { window.scrollBy(0, 1400); } catch (e) {}
            await wait(1200);
            continue;
          }
          if (li) {
            try { li.scrollIntoView({ block: 'center' }); } catch (e) {}
            await wait(500);
            const el = li.querySelector('.pZnOIHUE') || li;
            const r = el.getBoundingClientRect();
            const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
            const guard = (ev) => { try { const a = ev.target && ev.target.closest ? ev.target.closest('a') : null; if (a) ev.preventDefault(); } catch (e) {} };
            document.addEventListener('click', guard, true);
            for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
              try { el.dispatchEvent(new (t.indexOf('pointer') === 0 ? PointerEvent : MouseEvent)(t, o)); } catch (e) {}
            }
            await wait(700);
            document.removeEventListener('click', guard, true);
            out.opened = true;
            try { out.hrefAfter = location.href; } catch (e) {}
            return true;
          }
          const last = lis[lis.length - 1];
          if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
          try { window.scrollBy(0, 1400); } catch (e) {}
          await wait(1200);
        }
        out.err = 'no-folder-card';
        out.urls = T.urls.slice(-8);
        return false;
      };
      // 只认「本收藏夹」的接口响应：/collects/video/list/?collects_id=<fid>。
      // 收藏页会并发刷新「全部收藏」(listcollection) 等别的 aweme_list 请求，
      // 以前一律收进 T.items，就把别的夹/全部收藏的视频混了进来。
      const fidOfUrl = (u) => {
        const s = String(u || '');
        if (s.indexOf('/collects/video/list') < 0) return '';
        let q = s.split('?')[1] || '';
        try { q = decodeURIComponent(q); } catch (e) {}
        const m = q.match(/(?:^|&)collects_id=([^&]+)/);
        return m ? String(m[1]) : '';
      };
      const ownRecs = () => (T.recs || []).filter((r) => r && fidOfUrl(r.u) === fid);
      const hasPage1 = () => ownRecs().some((r) => Number(r.cur) === 0);
      const owned = () => {
        const bag = [];
        const seen2 = {};
        for (const r of ownRecs()) {
          if (typeof r.hasMore !== 'undefined') T.hasMore = !!r.hasMore;
          for (const raw of (r.list || [])) {
            const it = raw && raw.aweme_info ? raw.aweme_info : raw;
            const id = String((it && it.aweme_id) || '');
            if (!id || seen2[id]) continue;
            seen2[id] = 1;
            bag.push(it);
          }
        }
        return bag;
      };
      if (String(T.fid || '') !== fid) {
        T.fid = fid;
        // 换夹只清「别的夹」的缓存，本夹的历史响应留用（页面有时命中缓存不再发请求）
        T.recs = (T.recs || []).filter((r) => r && fidOfUrl(r.u) === fid);
        T.urls = [];
        T.hasMore = true;
      }
      let own = owned();
      if (!own.length) {
        const ok = await openFolder();
        if (!ok) return JSON.stringify(out);
        for (let i = 0; i < 16 && !owned().length; i += 1) await wait(700);
        own = owned();
        if (!own.length) {
          // 页面始终没发本夹的接口请求：宁可不显示，也不把别的夹视频混进来
          out.err = 'no-folder-response';
          out.urls = (T.recs || []).map((r) => String((r && r.u) || '').slice(0, 200)).slice(-8);
          return JSON.stringify(out);
        }
      }
      // 只抓到第 2 页之后（第 1 页响应被挤出缓冲 / 页面还没发）：回列表重点一次本夹，逼页面重发第 1 页
      if (cur === 0 && !hasPage1() && own.length) {
        for (let t = 0; t < 2 && !hasPage1(); t += 1) {
          try { history.back(); } catch (e) {}
          await wait(1000);
          const ok2 = await openFolder();
          out.reopened = (out.reopened || 0) + 1;
          for (let i = 0; i < 10 && !hasPage1(); i += 1) await wait(700);
          if (!ok2 && !hasPage1()) break;
        }
        try { out.err = ''; } catch (e) {}
        own = owned();
        if (!own.length) { out.err = 'no-folder-response'; return JSON.stringify(out); }
      }
      const scroller = () => {
        let el = document.querySelector('a[href*="/video/"]');
        while (el && el !== document.body) {
          const cs = getComputedStyle(el);
          if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 40) return el;
          el = el.parentElement;
        }
        return null;
      };
      const wantEnd = cur + cnt;
      for (let round = 0; round < 5 && own.length < wantEnd && T.hasMore !== false; round += 1) {
        const s = scroller();
        if (s) { try { s.scrollBy(0, Math.round(s.clientHeight * 0.9)); } catch (e) {} }
        try { window.scrollBy(0, Math.round(window.innerHeight * 0.8)); } catch (e) {}
        await wait(1700);
      }
      const all = owned();
      const slice = all.slice(cur, cur + cnt).map(mapIt).filter((x) => x && x.id);
      const totalKnown = Math.max(all.length, totalHint);
      out.seen = all.length;
      out.items = slice;
      out.ids = slice.map((x) => x.id);
      out.cursor = cur + slice.length;
      // 诚实分页：总数已知时没抓满就是「还有更多」，绝不把「只抓到一部分」显示成「没有更多了」
      out.hasMore = (cur + slice.length) < totalKnown || T.hasMore !== false;
      out.total = totalKnown;
      out.page1 = hasPage1();
      out.recs = ownRecs().length;
      out.urls = T.urls.slice(-6);
      if (slice.length) { out.ok = true; out.err = ''; }
      else out.err = all.length ? 'no-more' : 'tap-empty';
      return JSON.stringify(out);
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      const j = JSON.parse(raw || "{}");
      if (!j.ok && j.err) {
        try {
          await this.writeFavFolderProbe({
            tag: "folder-page-" + j.err,
            at: new Date().toISOString(),
            folderId: fid,
            cursor: cur,
            count: cnt,
            opened: !!j.opened,
            backed: !!j.backed,
            hrefAfter: j.hrefAfter || "",
            seen: j.seen || 0,
            urls: j.urls || []
          });
        } catch (e) { /* 诊断失败不影响主流程 */ }
      }
      return j;
    } catch (e) {
      return { ok: false, err: String(e.message || e) };
    }
  },

  /** 逐个取作品详情（页内 detail 接口，无需额外签名） */
  async fetchDouyinDetails(wv, ids) {
    const list = (ids || []).slice(0, 60);
    const js = `(async () => {
      const out = [];
      const P = 'device_platform=webapp&aid=6383&channel=channel_pc_web&pc_client_type=1&pc_libra_divert=Windows&update_version_code=170400&version_code=170400&version_name=17.4.0&cookie_enabled=true&platform=PC';
      for (const id of ${JSON.stringify(list)}) {
        try {
          const r = await fetch('https://www.douyin.com/aweme/v1/web/aweme/detail/?' + P + '&aweme_id=' + id, { credentials: 'include' });
          const t = await r.text();
          const j = JSON.parse(t);
          const d = j && j.aweme_detail;
          if (!d) { out.push({ id: id, broken: true }); continue; }
          const v = d.video || {};
          const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.origin_cover || {}).url_list) || [])[0]) || '';
          const playHi = (${PICK_PLAY_SRC})(v);
        const play = playHi;
          const imgs = (d.images || []).map((im) => (((im.url_list) || [])[0] || '')).filter(Boolean);
          const dur = Number(v.duration || 0);
          out.push({
            id: String(d.aweme_id || id),
            desc: String(d.desc || ''),
            author: String(((d.author || {}).nickname) || ''),
            time: Number(d.create_time || 0),
            dur: Math.round(dur > 1000 ? dur / 1000 : dur),
            cover: cover,
            play: playHi,
            imgs: imgs,
            type: (imgs.length ? 'image' : 'video'),
            digg: Number(((d.statistics || {}).digg_count) || 0),
            comment: Number(((d.statistics || {}).comment_count) || 0),
            collect: Number(((d.statistics || {}).collect_count) || 0),
          });
        } catch (e) {
          out.push({ id: id, broken: true });
        }
        await new Promise((r) => setTimeout(r, 120));
      }
      return JSON.stringify(out);
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      return JSON.parse(raw || "[]");
    } catch (e) {
      console.debug("[vns] 取详情失败", e.message);
      return [];
    }
  },

  /** 页面是否真的渲染出来了（不是验证码页、正文有内容） */
  async waitDouyinPage(wv, timeoutMs) {
    const deadline = Date.now() + (timeoutMs || 30000);
    while (Date.now() < deadline) {
      try {
        const raw = await wv.executeJavaScript(`(function(){
  var t = document.title || '';
  var b = document.body ? document.body.innerText.length : 0;
  var cap = /验证码|captcha/i.test(t) || !!document.querySelector('#captcha_container,.captcha_verify_container,.captcha-verify-container');
  return JSON.stringify({ t: t, b: b, cap: cap });
})()`, true);
        const j = JSON.parse(String(raw || "{}"));
        if (!j.cap && j.b > 150) return true;
      } catch (e) { /* 页面还没就绪 */ }
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  },

  /** 把抖音收藏页/收藏夹页的真实状态写进 .vns/fav-folder-probe.json（排查用） */
  async probeDouyinFolders(wv, tag) {
    if (!wv) return null;
    let st = null;
    try {
      const raw = await wv.executeJavaScript(`(function(){
  var out = {};
  try {
    out.href = location.href;
    out.title = document.title;
    out.hasUse = typeof (window.use && window.use('webSignUrl')) === 'function';
    out.captcha = /验证码|captcha/i.test(out.title) || !!document.querySelector('#captcha_container,.captcha_verify_container,.captcha-verify-container');
    var txt = document.body ? document.body.innerText : '';
    out.bodyLen = txt.length;
    out.sample = txt.replace(/\\s+/g, ' ').slice(0, 700);
    out.dfe = Array.from(new Set(Array.prototype.map.call(document.querySelectorAll('[data-e2e]'), function(e){ return e.getAttribute('data-e2e'); }))).slice(0, 60);
    var shorts = [];
    Array.prototype.forEach.call(document.querySelectorAll('span,div,a,li,p'), function(e){
      if (e.children && e.children.length) return;
      var t = (e.textContent || '').trim();
      if (t && t.length <= 8 && /收藏|合集|夹/.test(t)) shorts.push(t);
    });
    out.shortTexts = Array.from(new Set(shorts)).slice(0, 30);
    var tabs = [];
    Array.prototype.forEach.call(document.querySelectorAll('[role="tab"],[data-e2e*="favorite"],[data-e2e*="collect"]'), function(e){
      var t = (e.textContent || '').trim().slice(0, 24);
      if (t) tabs.push(t);
    });
    out.tabs = Array.from(new Set(tabs)).slice(0, 20);
    var res = [];
    try {
      performance.getEntriesByType('resource').forEach(function(r){
        var u = r.name || '';
        if (/collect|favor|folder/i.test(u) && /\\/aweme\\/|api|web\\//i.test(u)) res.push(u.slice(0, 300));
      });
    } catch (e2) {}
    out.res = Array.from(new Set(res)).slice(-25);
    out.li = document.querySelectorAll('li').length;
    out.cookieNames = (document.cookie || '').split('; ').map(function(x){ return x.split('=')[0]; }).filter(Boolean).slice(0, 40);
  } catch (e) { out.err = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`, true);
      st = JSON.parse(String(raw || "{}"));
    } catch (e) {
      st = { err: String((e && e.message) || e) };
    }
    await this.writeFavFolderProbe({ tag, at: new Date().toISOString(), state: st }).catch(() => {});
    return st;
  },

  /** 等页面里的 window.use('webSignUrl') 可用（抖音内部出签接口） */
  async waitFavSigner(wv, timeoutMs) {
    const deadline = Date.now() + (timeoutMs || 45000);
    while (Date.now() < deadline) {
      try {
        const ok = await wv.executeJavaScript("typeof (window.use && window.use('webSignUrl')) === 'function'", true);
        if (ok) return true;
      } catch (e) { /* 页面还没就绪 */ }
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  },

  /** 在收藏页上下文里出一页签名请求（webSignUrl + listcollection） */
  async fetchDouyinFavPage(wv, cursor, count) {
    const n = Math.max(1, Math.min(20, parseInt(count, 10) || 20));
    const c = Math.max(0, parseInt(cursor, 10) || 0);
    const script = `(async () => {
  const out = { ok: false };
  try {
    const fn = window.use && window.use('webSignUrl');
    if (typeof fn !== 'function') { out.err = 'webSignUrl 不可用（页面可能没登录或未加载完）'; return JSON.stringify(out); }
    let webid = '';
    try { const s = JSON.parse(localStorage.getItem('SysInfo') || '{}'); if (s && s.webid) webid = String(s.webid); } catch (e) {}
    if (!webid) { try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('__tea_cache_tokens_') === 0) { const v = JSON.parse(localStorage.getItem(k) || '{}'); if (v && v.user_unique_id) { webid = String(v.user_unique_id); break; } } } } catch (e) {} }
    const ck = (document.cookie || '').split('; ');
    const uifid = ((ck.filter((x) => x.indexOf('UIFID=') === 0)[0] || '').slice(6));
    const p = {
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      publish_video_strategy_type: '2', pc_client_type: '1', pc_libra_divert: 'Windows',
      update_version_code: '170400', support_h265: '1', support_dash: '1',
      version_code: '170400', version_name: '17.4.0', cookie_enabled: 'true',
      screen_width: String(window.screen.width), screen_height: String(window.screen.height),
      browser_language: navigator.language || 'zh-CN', browser_platform: navigator.platform || 'Win32',
      browser_name: 'Chrome', browser_version: '131.0.0.0', browser_online: String(navigator.onLine),
      engine_name: 'Blink', engine_version: '131.0.0.0', os_name: 'Windows', os_version: '10',
      cpu_core_num: String(navigator.hardwareConcurrency || 8), device_memory: String(navigator.deviceMemory || 8),
      platform: 'PC', downlink: '10', effective_type: '4g', round_trip_time: '200'
    };
    if (webid) p.webid = webid;
    if (uifid) p.uifid = uifid;
    const qs = Object.keys(p).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(p[k])).join('&');
    const base = 'https://www.douyin.com/aweme/v1/web/aweme/listcollection?' + qs;
    let url = base;
    try { const o = await fn(base); url = (o && o.url) || base; } catch (e) { out.signErr = String((e && e.message) || e); }
    const r = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-secsdk-csrf-token': 'DOWNGRADE' }, body: 'count=${n}&cursor=${c}' });
    const t = await r.text();
    out.status = r.status;
    if (r.status === 403 || String(t).trim() === 'blocked') { out.blocked = true; return JSON.stringify(out); }
    let j = null;
    try { j = JSON.parse(t); } catch (e) { out.err = '返回不是 JSON（status ' + r.status + '）：' + String(t).slice(0, 120); return JSON.stringify(out); }
    const list = j.aweme_list || [];
    out.hasMore = !!j.has_more;
    out.cursor = Number(j.cursor || 0);
    out.total = j.total || 0;
    out.items = list.map((it) => {
      const v = it.video || {};
      const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.origin_cover || {}).url_list) || [])[0]) || '';
      const playHi = (${PICK_PLAY_SRC})(v);
        const play = playHi;
      const imgs = (it.images || []).map((im) => (((im.url_list) || [])[0] || '')).filter(Boolean);
      const dur = Number(v.duration || 0);
      return {
        id: String(it.aweme_id || ''),
        desc: String(it.desc || ''),
        author: String(((it.author || {}).nickname) || ''),
        time: Number(it.create_time || 0),
        dur: Math.round(dur > 1000 ? dur / 1000 : dur),
        cover: cover,
        play: playHi,
        imgs: imgs,
        type: (imgs.length ? 'image' : 'video'),
        digg: Number(((it.statistics || {}).digg_count) || 0),
        comment: Number(((it.statistics || {}).comment_count) || 0),
        collect: Number(((it.statistics || {}).collect_count) || 0)
      };
    });
    out.ok = true;
  } catch (e) { out.err = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`;
    let raw = "";
    try { raw = await wv.executeJavaScript(script, true); } catch (e) { return { ok: false, err: String((e && e.message) || e) }; }
    try { return JSON.parse(raw); } catch (e) { return { ok: false, err: `返回无法解析：${String(raw).slice(0, 120)}` }; }
  },

  /** 调 __vnsApi：先试不带签名的精简参数，不行再退回签名路径；成败都记 probe，便于判断风控口味 */
  async callDouyinApi(wv, path, extra) {
    const plainOn = Number(this._favPlainDownUntil || 0) < Date.now();
    if (!plainOn) return this.rawCallDouyinApi(wv, path, extra);
    const r1 = await this.rawCallDouyinApi(wv, path, Object.assign({}, extra || {}, { __plain: true }));
    if (r1 && r1.ok) {
      const now = Date.now();
      if (!this._favPlainOkAt || now - this._favPlainOkAt > 600000) {
        this._favPlainOkAt = now;
        this.writeFavFolderProbe({ tag: "api-plain-ok", at: new Date().toISOString(), path: String(path).slice(0, 80), status: Number(r1.status) || 0, plen: Number(r1.pcount) || 0 }).catch(() => {});
      }
      return r1;
    }
    const e1 = String((r1 && r1.err) || "");
    const st = Number((r1 && r1.status) || 0);
    const shapeFail = st === 403 || st === 412 || /^body\(/.test(e1) || /^code:/.test(e1);
    if (shapeFail) {
      this._favPlainDownUntil = Date.now() + 15 * 60 * 1000;
      this.writeFavFolderProbe({ tag: "api-plain-down", at: new Date().toISOString(), path: String(path).slice(0, 80), status: st, err: e1.slice(0, 240) }).catch(() => {});
    }
    // 精简模式被拒后要退回签名路径：先把签名器等一会儿（最多 6 秒），
    // 否则退回那一刻签名器多半还没就绪，只会立刻报「签名器还没就绪」。
    if (shapeFail) {
      for (let i = 0; i < 12; i += 1) {
        const sd = await this.installDouyinApi(wv).catch(() => null);
        if (sd && sd.sign) break;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    const r2 = await this.rawCallDouyinApi(wv, path, extra);
    if (r2 && r2.ok) return r2;
    if (r2 && !r2.perr) r2.perr = "plain:" + e1.slice(0, 160);
    return r2;
  },

  /** 真正在页面里调 __vnsApi（extra.__plain 决定是否带签名） */
  async rawCallDouyinApi(wv, path, extra) {
    const js = "(async () => { try { const r = await window.__vnsApi(" + JSON.stringify(path) + ", " + JSON.stringify(extra || {}) + "); return JSON.stringify(r); } catch (e) { return JSON.stringify({ ok: false, err: String((e && e.message) || e) }); } })()";
    let raw = "";
    try { raw = await wv.executeJavaScript(js, true); } catch (e) { return { ok: false, err: String((e && e.message) || e) }; }
    try { return JSON.parse(raw); } catch (e) { return { ok: false, err: String(raw).slice(0, 120) }; }
  },

  /** 确保页面装好请求器：精简参数模式不需要签名器，装一次就够；否则等签名器就绪（最多 3 次 / 45 秒） */
  async ensureDouyinApi(wv, waitMs) {
    const plainOn = Number(this._favPlainDownUntil || 0) < Date.now();
    let last = null;
    if (plainOn) {
      last = await this.installDouyinApi(wv).catch((e) => ({ ok: false, err: String((e && e.message) || e) }));
      if (last && last.ok) return last;
    }
    const deadline = Date.now() + (waitMs || 45000);
    let tries = 0;
    while (tries === 0 || Date.now() < deadline) {
      tries += 1;
      last = await this.installDouyinApi(wv).catch((e) => ({ ok: false, err: String((e && e.message) || e) }));
      if (last && last.ok && (last.sign || plainOn)) return last;
      if (tries >= 3) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    return last || { ok: false, err: "请求器不可用" };
  },

  /** 收藏夹列表（接口 /aweme/v1/web/collects/list/，不再点页面猜 React 节点） */
  async apiDouyinFolders(wv) {
    const inst = await this.ensureDouyinApi(wv);
    if (!inst || !inst.ok) {
      const e1 = (inst && inst.err) || "签名器不可用";
      this.writeFavFolderProbe({ tag: "api-install-fail", at: new Date().toISOString(), err: String(e1).slice(0, 300) }).catch(() => {});
      return { ok: false, err: e1 };
    }
    const folders = [];
    let cursor = 0;
    for (let page = 0; page < 8; page += 1) {
      const res = await this.callDouyinApi(wv, "/aweme/v1/web/collects/list/", { cursor: String(cursor), count: "50", __pick: "folders" });
      if (!res || !res.ok) {
        const e2 = (res && (res.err || res.status)) || "请求失败";
        this.writeFavFolderProbe({ tag: "api-folders-fail", at: new Date().toISOString(), err: String(e2).slice(0, 300), cursor, got: folders.length, status: (res && res.status) || 0, tpl: (res && res.tpl) || 0, hasMs: (res && res.hasMs) || 0, plen: (res && res.plen) || 0 }).catch(() => {});
        return { ok: false, err: e2, blocked: res && res.status === 403 };
      }
      for (const f of res.folders || []) if (f.id && !folders.some((x) => x.id === f.id)) folders.push(f);
      const next = Number(res.cursor || 0);
      if (!res.hasMore || !next || next === cursor) break;
      cursor = next;
    }
    return { ok: true, folders };
  },

  /** 某个收藏夹的一页视频 id（接口 /aweme/v1/web/collects/video/list/?collects_id=...） */
  async apiDouyinFolderPage(wv, folderId, cursor, count) {
    const inst = await this.ensureDouyinApi(wv);
    if (!inst || !inst.ok) return { ok: false, err: (inst && inst.err) || "签名器不可用" };
    const c = Math.max(0, parseInt(cursor, 10) || 0);
    const n = Math.max(1, Math.min(50, parseInt(count, 10) || 20));
    const res = await this.callDouyinApi(wv, "/aweme/v1/web/collects/video/list/", {
      collects_id: String(folderId), cursor: String(c), count: String(n), __pick: "ids",
    });
    if (res && res.ok && Array.isArray(res.ids)) {
      return { ok: true, ids: res.ids, hasMore: !!res.hasMore, cursor: Number(res.cursor || 0) };
    }
    const e3 = (res && (res.err || res.status)) || "请求失败";
    this.writeFavFolderProbe({ tag: "api-folder-page-fail", at: new Date().toISOString(), folderId: String(folderId), cursor: c, err: String(e3).slice(0, 300), status: (res && res.status) || 0, tpl: (res && res.tpl) || 0, hasMs: (res && res.hasMs) || 0 }).catch(() => {});
    return { ok: false, err: e3, blocked: res && res.status === 403 };
  },

  /** 某个收藏夹的一页完整条目（同 /collects/video/list/ 接口，直接映射 aweme_list 全量字段，供画廊卡片用） */
  async apiDouyinFolderItems(wv, folderId, cursor, count) {
    const inst = await this.ensureDouyinApi(wv);
    if (!inst || !inst.ok) return { ok: false, err: (inst && inst.err) || "签名器不可用" };
    const c = Math.max(0, parseInt(cursor, 10) || 0);
    const n = Math.max(1, Math.min(20, parseInt(count, 10) || 20));
    const res = await this.callDouyinApi(wv, "/aweme/v1/web/collects/video/list/", {
      collects_id: String(folderId), cursor: String(c), count: String(n), __pick: "items",
    });
    if (res && res.ok && Array.isArray(res.items)) {
      return {
        ok: true, items: res.items, hasMore: !!res.hasMore,
        cursor: Number(res.cursor || 0), total: Number(res.total || 0),
      };
    }
    const e4 = (res && (res.err || res.status)) || "请求失败";
    this.writeFavFolderProbe({ tag: "api-folder-items-fail", at: new Date().toISOString(), folderId: String(folderId), cursor: c, err: String(e4).slice(0, 300), status: (res && res.status) || 0, tpl: (res && res.tpl) || 0, hasMs: (res && res.hasMs) || 0 }).catch(() => {});
    return { ok: false, err: e4, blocked: !!(res && res.status === 403) };
  },

  /**
   * 建「视频 → 收藏夹」归属表（接口方式，比点页面稳得多）。
   * 结果写 .vns/fav-folder-map.json；30 分钟内复用，不重复全量翻页。
   */
  async mapFavFolders(wv, ids, opts) {
    opts = opts || {};
    const map = await this.loadFavFolderMap();
    const want = (ids || []).map((x) => String(x || "")).filter(Boolean);
    if (want.length && want.every((id) => map[id])) return { ok: true, map, cached: true };
    if (this.settings.favGuessFolder === false) return { ok: true, map, skipped: "off" };
    const fresh = this._favMapAt && Date.now() - this._favMapAt < 30 * 60 * 1000;
    if (fresh && !opts.force) return { ok: true, map, cached: true };
    if (this._favMapBusy) {
      for (let i = 0; i < 90 && this._favMapBusy; i += 1) await new Promise((r) => setTimeout(r, 1000));
      return { ok: true, map, waited: true };
    }
    this._favMapBusy = true;
    try {
      const list = await this.apiDouyinFolders(wv);
      if (!list.ok || !list.folders.length) {
        await this.writeFavFolderProbe({
          tag: "map-folders-api-failed", at: new Date().toISOString(),
          err: list.err || "", blocked: !!list.blocked, folders: (list.folders || []).length,
        }).catch(() => {});
        return { ok: false, map, err: list.err || "没有读到收藏夹", blocked: !!list.blocked };
      }
      this._favFolders = list.folders;
      let pages = 0;
      for (const f of list.folders) {
        const fid = String(f.id || "");
        const fname = String(f.name || "");
        if (!fid || !fname) continue;
        let cursor = 0;
        for (let page = 0; page < 40; page += 1) {
          const res = await this.apiDouyinFolderPage(wv, fid, cursor, 20);
          pages += 1;
          if (!res.ok) break;
          for (const vid of res.ids) if (!map[vid]) map[vid] = fname;
          const next = Number(res.cursor || 0);
          if (!res.hasMore || !next || next === cursor) break;
          cursor = next;
        }
        await this.saveFavFolderMap();
        if (want.length && want.every((id) => map[id])) break;
      }
      this._favMapAt = Date.now();
      await this.writeFavFolderProbe({
        tag: "map-folders-ok", at: new Date().toISOString(),
        folders: list.folders.length, pages, known: Object.keys(map).length,
      }).catch(() => {});
      return { ok: true, map, pages, folders: list.folders };
    } catch (e) {
      return { ok: false, map, err: String((e && e.message) || e) };
    } finally {
      this._favMapBusy = false;
    }
  }
};
