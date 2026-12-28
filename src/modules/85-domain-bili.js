/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型）：B站收藏 / 登录 / Referer。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsBiliDomain = {
  // ── biliFavIndexPath ──
  biliFavIndexPath() { return ".vns/bili-fav-index.json"; },

  // ── biliFavIndex ──
  async biliFavIndex() {
    if (this._biliIdx) return this._biliIdx;
    const out = {};
    try {
      const adapter = this.app.vault.adapter;
      if (await adapter.exists(this.biliFavIndexPath())) {
        const raw = await adapter.read(this.biliFavIndexPath());
        const data = JSON.parse(raw || "{}");
        if (data && typeof data === "object") for (const k of Object.keys(data)) out[k] = data[k];
      }
    } catch (e) { /* 索引坏了不影响主流程 */ }
    this._biliIdx = out;
    return out;
  },

  // ── saveBiliFavIndex ──
  async saveBiliFavIndex(index) {
    this._biliIdx = index || {};
    try {
      const adapter = this.app.vault.adapter;
      const dir = ".vns";
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      await writeTextAtomic(adapter, this.biliFavIndexPath(), JSON.stringify(this._biliIdx));
    } catch (e) { console.debug("[vns] 写 B站 收藏索引失败", e && e.message); }
  },

  // ── biliFavMid ──
  biliFavMid() {
    const u = this.settings.biliUser || {};
    const c = this.settings.biliCookies || {};
    return String(u.mid || c.DedeUserID || "");
  },

  // ── biliFavReady ──
  biliFavReady() {
    const c = this.settings.biliCookies || {};
    return !!(this.biliFavMid() && c.SESSDATA);
  },

  // ── biliFavErr ──
  biliFavErr(j) {
    const code = Number((j && j.code) || 0);
    const msg = String((j && (j.message || j.msg)) || "");
    if (code === -101) return new Error("B站没登录（或 Cookie 过期）：设置 → 播放与阅读 → 平台登录情况 → B站账号 扫码登录");
    if (code === -403) return new Error(`B站拒绝了这次请求（${code} ${msg}）：可能是「隐私设置」不让别人看，或登录已过期`);
    if (code === -352 || code === -412) return new Error(`B站风控拦了一下（${code}）：等半分钟再试，或先在浏览器里打开一次 B站`);
    if (code === -404) return new Error(`打不开这个收藏夹（${code} ${msg}）`);
    return new Error(`B站接口返回 ${code || "?"} ${msg}`);
  },

  // ── biliFavApi ──
  async biliFavApi(url) {
    const j = await this.requestJson(url, this.biliHeaders());
    if (!j || Number(j.code) !== 0) throw this.biliFavErr(j);
    return j.data || {};
  },

  // ── biliFavFolders ──
  async biliFavFolders(force) {
    if (!this.biliFavReady()) throw new Error("还没登录 B站：设置 → 播放与阅读 → 平台登录情况 → B站账号 扫码登录");
    const now = Date.now();
    if (!force && this._biliFolders && now - Number(this._biliFoldersAt || 0) < 5 * 60 * 1000) return this._biliFolders;
    const mid = encodeURIComponent(this.biliFavMid());
    const data = await this.biliFavApi(`https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${mid}&web_location=333.1387`);
    const list = (Array.isArray(data.list) ? data.list : []).map((f) => ({
      id: String(f.id || ""),
      title: String(f.title || "未命名收藏夹"),
      count: Number(f.media_count || 0),
      attr: Number(f.attr || 0),
      cover: String(f.cover || "").replace(/^http:/, "https:"),
    })).filter((f) => f.id);
    // 「默认收藏夹」排最前，其余按条目数降序
    list.sort((a, b) => {
      const ad = /默认收藏夹/.test(a.title) ? 0 : 1;
      const bd = /默认收藏夹/.test(b.title) ? 0 : 1;
      if (ad !== bd) return ad - bd;
      return b.count - a.count;
    });
    this._biliFolders = list;
    this._biliFoldersAt = now;
    return list;
  },

  // ── biliFavPage ──
  async biliFavPage(mediaId, pn, ps) {
    if (!this.biliFavReady()) throw new Error("还没登录 B站：设置 → 播放与阅读 → 平台登录情况 → B站账号 扫码登录");
    const id = encodeURIComponent(String(mediaId || ""));
    if (!id) throw new Error("没有收藏夹 id");
    const page = Math.max(1, parseInt(pn, 10) || 1);
    const size = Math.max(1, Math.min(20, parseInt(ps, 10) || 20));
    const data = await this.biliFavApi(`https://api.bilibili.com/x/v3/fav/resource/list?media_id=${id}&pn=${page}&ps=${size}&keyword=&order=mtime&type=0&tid=0&platform=web`);
    const raw = Array.isArray(data.medias) ? data.medias : [];
    const items = raw.map((m) => {
      const attr = Number(m.attr || 0);
      const bvid = String(m.bvid || m.bv_id || "");
      const type = Number(m.type || 0);
      const cnt = m.cnt_info || {};
      return {
        bvid,
        aid: String(m.id || ""),
        type,
        title: String(m.title || "（无标题）"),
        up: String((m.upper && m.upper.name) || ""),
        cover: String(m.cover || "").replace(/^http:/, "https:"),
        dur: Number(m.duration || 0),
        pubtime: Number(m.pubtime || m.fav_time || 0),
        play: Number(cnt.play || 0),
        playText: String(cnt.view_text_1 || ""),
        collect: Number(cnt.collect || 0),
        page: Number(m.page || 1),
        // attr bit0 = 失效（已删除/已私密）
        invalid: (attr & 1) === 1 || (!bvid && type !== 12),
        audio: type === 12,
        // 多 P 收藏：url 必须带 ?p=，否则播放和生成都按 P1 处理
        url: bvid ? biliVideoUrl(bvid, Number(m.page || 1)) : String(m.link || ""),
      };
    });
    return {
      items,
      hasMore: !!data.has_more,
      total: Number((data.info && data.info.media_count) || 0),
      folderTitle: String((data.info && data.info.title) || ""),
    };
  },

  // ── biliFavNote ──
  async biliFavNote(item, folderTitle, opts) {
    if (!item || !item.url) throw new Error("这条收藏没有可用的视频链接");
    // 与抖音收藏同一套单层目录规则：默认收藏夹/未分类 → 收件夹（Clippings）；命名收藏夹 → 根目录同名文件夹
    const folder = this.favNoteDir(folderTitle || "未分类");
    const file = await this.importLink(item.url, {
      folder, from: "bili-fav",
      dedupe: true,                       // 同一个视频只留一篇笔记（已存在就打开）
      force: !!(opts && opts.force),      // 「重新生成」：原地替换自动区段，手写内容保留
      onProgress: opts && opts.onProgress,
    });
    if (file && item.bvid) {
      const idx = await this.biliFavIndex();
      idx[item.bvid] = { p: file.path, at: Date.now(), title: item.title };
      const keys = Object.keys(idx);
      if (keys.length > 4000) {
        keys.sort((a, b) => Number(idx[a].at || 0) - Number(idx[b].at || 0))
          .slice(0, keys.length - 4000)
          .forEach((k) => { delete idx[k]; });
      }
      await this.saveBiliFavIndex(idx);
    }
    return file;
  },

  // ── setupBiliReferer ──
  setupBiliReferer() {
    try {
      const electron = require("electron");
      const remote = electron.remote;
      let session = null;
      let where = "";
      // 优先注入「当前窗口自己的 session」：Obsidian 主窗口通常不是 defaultSession，
      // 注错 session 会表现为「注入成功但视频仍 403」。
      try {
        if (remote && typeof remote.getCurrentWebContents === "function") {
          const wc = remote.getCurrentWebContents();
          if (wc && wc.session) { session = wc.session; where = "webContents"; }
        }
      } catch (e) { /* ignore */ }
      if (!session && remote && remote.session && remote.session.defaultSession) {
        session = remote.session.defaultSession;
        where = "defaultSession(remote)";
      }
      if (!session && electron.session && electron.session.defaultSession) {
        session = electron.session.defaultSession;
        where = "defaultSession";
      }
      if (!session || !session.webRequest) {
        console.debug("[vns] 没有 webRequest 权限，B站 直链可能 403");
        this._biliRefererOk = false;
        return;
      }
      const isCdn = (host) => /(^|\.)(bilivideo\.(com|cn)|akamaized\.net|szbdyd\.com|hdslb\.com|biliapi\.net)$/i.test(host);
      this._biliHits = this._biliHits || [];
      session.webRequest.onBeforeSendHeaders({ urls: ["*://*/*"] }, (details, callback) => {
        try {
          const host = new URL(details.url).hostname;
          if (!isCdn(host)) { callback({}); return; }
          const h = details.requestHeaders || {};
          h["Referer"] = "https://www.bilibili.com/";
          h["Origin"] = "https://www.bilibili.com";
          if (this._biliHits.length < 6) {
            this._biliHits.push({ host, hadRef: !!(details.requestHeaders || {}).Referer });
            writeTmpJson("vns-bili-hits.json", { where, hits: this._biliHits });
          }
          callback({ requestHeaders: h });
        } catch (e) { callback({}); }
      });
      this._biliSession = session;
      // 只挂在本插件自己的会话上：卸载时必须摘掉，否则禁用插件后这个全局钩子还留着
      try { this.register(() => this.teardownBiliReferer()); } catch (e) { /* ignore */ }
      this._biliRefererOk = true;
      this._biliRefererWhere = where;
      console.debug("[vns] B站 Referer 注入已安装 ->", where);
    } catch (e) {
      this._biliRefererOk = false;
      console.debug("[vns] 安装 B站 Referer 失败", e.message);
    }
  },

  // ── teardownBiliReferer ──
  teardownBiliReferer() {
    const session = this._biliSession;
    this._biliSession = null;
    this._biliRefererOk = false;
    try { if (session && session.webRequest) session.webRequest.onBeforeSendHeaders(null); } catch (e) { /* ignore */ }
  },

  // ── hasBiliLogin ──
  hasBiliLogin() { return !!(this.settings.biliCookies && this.settings.biliCookies.SESSDATA); },

  // ── biliCookieHeader ──
  biliCookieHeader() {
    return Object.entries(this.settings.biliCookies || {}).map(([k, v]) => `${k}=${v}`).join("; ");
  },
};
