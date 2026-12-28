/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型）：抖音 Cookie / 登录态。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsDouyinDomain = {
  // ── douyinCookieHeader ──
  douyinCookieHeader() { return String(this.settings.douyinCookieHeader || "").trim(); },

  // ── douyinCookieInfo ──
  douyinCookieInfo() {
    const header = this.douyinCookieHeader();
    if (!header) return "还没有 Cookie（打开一次抖音播放页会自动抓取）";
    const at = this.settings.douyinCookieAt ? new Date(this.settings.douyinCookieAt) : null;
    return `${Math.max(1, Math.round(header.length / 1024))} KB${at ? `，抓取于 ${at.toLocaleString()}` : ""}`;
  },

  // ── douyinCookieHasSession ──
  douyinCookieHasSession(raw) {
    const keys = ["sessionid", "sessionid_ss", "sid_tt"];
    const hit = (name) => keys.indexOf(String(name || "").trim()) >= 0;
    if (!raw) return false;
    if (Array.isArray(raw)) return raw.some((c) => hit(c && c.name));
    if (typeof raw === "object") return Object.keys(raw).some(hit);
    return String(raw).split(";").some((part) => {
      const i = part.indexOf("=");
      return i > 0 && hit(part.slice(0, i));
    });
  },

  // ── douyinCookieSessionSignature ──
  douyinCookieSessionSignature(raw) {
    const keys = ["sessionid", "sessionid_ss", "sid_tt"];
    const map = {};
    const put = (n, v) => {
      const name = String(n || "").trim();
      if (keys.indexOf(name) >= 0) map[name] = String(v == null ? "" : v);
    };
    if (!raw) return "";
    if (Array.isArray(raw)) for (const c of raw) put(c && c.name, c && c.value);
    else if (typeof raw === "object") for (const k of Object.keys(raw)) put(k, raw[k]);
    else {
      for (const part of String(raw).split(";")) {
        const i = part.indexOf("=");
        if (i > 0) put(part.slice(0, i), part.slice(i + 1));
      }
    }
    return keys.filter((k) => k in map).map((k) => `${k}=${map[k]}`).join("; ");
  },

  // ── douyinCookieHeaderFromList ──
  douyinCookieHeaderFromList(list) {
    const seen = new Set();
    const pairs = [];
    for (const c of list || []) {
      const n = String((c && c.name) || "").trim();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      pairs.push(`${n}=${c.value}`);
    }
    return pairs.join("; ");
  },

  // ── douyinViewCookieList ──
  async douyinViewCookieList(wv) {
    let list = [];
    const keep = (all) => (all || []).filter((c) => String(c.domain || "").endsWith("douyin.com"));
    try {
      const wc = wv && typeof wv.getWebContents === "function" ? wv.getWebContents() : null;
      if (wc && wc.session && wc.session.cookies) {
        list = keep(await wc.session.cookies.get({}));
      }
    } catch (e) {
      console.debug("[vns] webview Cookie 读取失败", e.message);
    }
    if (!list.length) {
      try {
        const electron = require("electron");
        const remote = electron && electron.remote;
        const partition = (wv && typeof wv.getAttribute === "function" && wv.getAttribute("partition")) || DOUYIN_PARTITION;
        const sessionApi = remote && remote.session ? remote.session : (electron && electron.session);
        const session = sessionApi && typeof sessionApi.fromPartition === "function"
          ? sessionApi.fromPartition(partition)
          : null;
        if (session && session.cookies) list = keep(await session.cookies.get({}));
      } catch (e) {
        console.debug("[vns] 读取抖音会话 Cookie 失败", e.message);
      }
    }
    if (!list.length && wv && typeof wv.getWebContentsId === "function") {
      try {
        const remote = require("electron").remote;
        const wc = remote && remote.webContents && typeof remote.webContents.fromId === "function"
          ? remote.webContents.fromId(wv.getWebContentsId())
          : null;
        if (wc && wc.session && wc.session.cookies) list = keep(await wc.session.cookies.get({}));
      } catch (e) { /* ignore */ }
    }
    if (!list.length && wv && typeof wv.executeJavaScript === "function") {
      try {
        const raw = await wv.executeJavaScript("document.cookie", true);
        list = String(raw || "").split(";").map((s) => {
          const i = s.indexOf("=");
          return i > 0 ? { name: s.slice(0, i).trim(), value: s.slice(i + 1).trim() } : null;
        }).filter(Boolean);
      } catch (e) { /* ignore */ }
    }
    return list;
  },

  // ── douyinViewLoggedIn ──
  async douyinViewLoggedIn(wv) {
    const list = await this.douyinViewCookieList(wv);
    return this.douyinCookieHasSession(list);
  },

  // ── harvestDouyinCookies ──
  async harvestDouyinCookies(wv) {
    const list = await this.douyinViewCookieList(wv);
    const header = this.douyinCookieHeaderFromList(list);
    if (header) {
      this.settings.douyinCookieHeader = header;
      this.settings.douyinCookieAt = Date.now();
      try { await this.saveSettings(); } catch (e) { console.debug("[vns] 保存抖音 Cookie 失败", e && e.message); }
      console.debug("[vns] 抖音 Cookie 已抓取", list.length, "条");
    }
    return header;
  },

  // ── syncDouyinCookiesFromSession ──
  async syncDouyinCookiesFromSession() {
    try {
      const list = await this.douyinViewCookieList(null);
      // 读不到任何 Cookie（无 Electron 会话 / 分区还没起来）时不做判断，不能误清已保存的登录态
      if (!list.length) return false;
      if (this.douyinCookieHasSession(list)) {
        const header = this.douyinCookieHeaderFromList(list);
        if (!header || header === this.settings.douyinCookieHeader) return false;
        this.settings.douyinCookieHeader = header;
        this.settings.douyinCookieAt = Date.now();
        await this.saveSettings();
        return true;
      }
      // 分区里有匿名 Cookie 但没有会话 Cookie = 已经在 webview 里退出登录：
      // 清掉设置里残留的旧登录 Cookie，避免界面一直显示「已登录」。
      // 只认 Electron 会话返回的完整 Cookie（带 httpOnly 字段）；document.cookie 回退看不到 HttpOnly，不能据此清登录。
      const authoritative = list.some((c) => c && typeof c === "object" && Object.prototype.hasOwnProperty.call(c, "httpOnly"));
      if (authoritative && this.douyinCookieHasSession(this.settings.douyinCookieHeader)) {
        this.settings.douyinCookieHeader = "";
        this.settings.douyinCookieAt = 0;
        await this.saveSettings();
        return true;
      }
      return false;
    } catch (e) {
      return false;
    }
  },

  // ── clearDouyinLogin ──
  async clearDouyinLogin() {
    this.settings.douyinCookieHeader = "";
    this.settings.douyinCookieAt = 0;
    await this.saveSettings();
    this._favSignerOk = false;
    this._favFwvOk = false;
    try {
      const electron = require("electron");
      const remote = electron && electron.remote;
      const session = remote && remote.session && typeof remote.session.fromPartition === "function"
        ? remote.session.fromPartition(DOUYIN_PARTITION)
        : null;
      if (session && typeof session.clearStorageData === "function") {
        await session.clearStorageData({ storages: ["cookies", "localstorage"] });
      }
    } catch (e) { /* ignore */ }
    try {
      if (this._favWv && this._favWv.isConnected && typeof this._favWv.reload === "function") this._favWv.reload();
      if (this._favFwv && this._favFwv.isConnected && typeof this._favFwv.reload === "function") this._favFwv.reload();
    } catch (e) { /* ignore */ }
  },
};
