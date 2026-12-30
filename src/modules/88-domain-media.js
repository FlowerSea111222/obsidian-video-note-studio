/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：百度网盘 HLS / pdf.js 资源 / 本地媒体。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsMediaDomain = {
  /**
   * 百度网盘的「在线播放」页：pan.baidu.com/play/video#/video?path=<文件绝对路径>
   * 这种地址里只有路径、没有任何 token，所以可以永久存进笔记；
   * 每次打开时再拿登录态去换当次有效的 HLS 播放地址。
   */
  isBaiduPlayUrl(url) {
    return /^https?:\/\/pan\.baidu\.com\/play\/video/i.test(String(url || ""));
  },

  /** 百度分享链接（/s/xxx 或 /share/init?surl=xxx） */
  isBaiduShareUrl(url) {
    return /^https?:\/\/pan\.baidu\.com\/(s\/|share\/init)/i.test(String(url || ""));
  },

  /**
   * 等隐藏 webview 的这次导航就绪。
   * 直接轮询 executeJavaScript 有个坑：guest 还没接上时它**永不 settle**，
   * 每次 3s 超时白等，冷启动第一次尤其明显（表现为「第一次总是失败，第二次就好」）。
   */
  waitWebviewNav(wv, ms) {
    return new Promise((resolve) => {
      let done = false;
      const ok = () => {
        if (done) return;
        done = true;
        try { wv.removeEventListener("dom-ready", ok); wv.removeEventListener("did-finish-load", ok); } catch (e) { /* ignore */ }
        resolve();
      };
      try { wv.addEventListener("dom-ready", ok); wv.addEventListener("did-finish-load", ok); } catch (e) { /* ignore */ }
      setTimeout(ok, Math.max(4000, Number(ms) || 9000));
    });
  },

  /**
   * 只有一条分享链接时也能直连插件播放器——前提是「这是你自己的分享」：
   * 解锁分享页 → 从页面标题拿到文件名 → 在你自己网盘里按名字找到同一个文件 → 再按 play/video 取 HLS。
   * 任何一步不确定（不是本人的分享、找不到同名文件、同名的有多个）就返回 null，让上层退回内嵌浏览器，
   * 绝不猜一个可能不一样的视频。
   */
  async resolveBaiduShareToHls(shareUrl, hintName, timeoutMs) {
    if (typeof document === "undefined") throw new Error("当前环境不能渲染网页");
    const budget = Math.max(15000, Number(timeoutMs) || 45000);
    const box = document.createElement("div");
    box.className = "vns-hidden-wv";
    document.body.appendChild(box);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", WEB_PARTITION);
    wv.setAttribute("webpreferences", "backgroundThrottling=false");
    wv.setAttribute("useragent", BROWSER_UA);
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    box.appendChild(wv);
    const inFrame = (js) => wv.executeJavaScript(js, true).catch(() => "");
    const inTime = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(""), ms))]);
    const deadline = Date.now() + budget;
    try {
      const nav = this.waitWebviewNav(wv, 12000);
      wv.setAttribute("src", shareUrl);
      await nav;
      // 1) 页面加载完：标题里带文件名，且能看到「取消分享」（只有分享者本人会看到）
      // 分享文案里已经给了文件名时就不用等标题（省两秒）
      let name = String(hintName || "").trim();
      let ownerView = false;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 900));
        const raw = await inTime(inFrame(
          "(() => { const t = document.title || ''; const b = (document.body && document.body.innerText) || '';"
          + " return JSON.stringify({ t, owner: b.indexOf('取消分享') >= 0, body: b.slice(0, 400) }); })()"), 3500);
        if (!raw) continue;
        let st = null;
        try { st = JSON.parse(raw); } catch (e) { st = null; }
        if (!st) continue;
        // 百度把标题写成「<文件名>_免费高速下载|百度网盘-分享无限制」，先把后缀剥掉再取文件名
        const titleRaw = String(st.t || "").replace(/[_|]\s*(免费高速下载|百度网盘)[\s\S]*$/i, "").trim();
        const cand = titleRaw || String(st.body || "").trim();
        const m = /([^\s/\\][^\n\r/\\]*\.(?:mp4|mkv|mov|m4v|avi|ts|flv|webm))$/i.exec(cand)
          || /([^\s/\\][^\n\r/\\]*\.(?:mp4|mkv|mov|m4v|avi|ts|flv|webm))/i.exec(cand);
        if (m) name = m[1];
        ownerView = !!st.owner;
        if (name && ownerView) break;
      }
      if (!name || !ownerView) return null;
      // 2) 在自己网盘里按文件名找（只认同名的视频文件）
      const found = await inTime(inFrame(
        `fetch('/api/search?dir=%2F&recursion=1&key=' + encodeURIComponent(${JSON.stringify(name)})
          + '&web=1&app_id=250528&channel=chunlei&clienttype=0', { credentials: 'include' })
          .then((r) => r.json()).then((j) => JSON.stringify({
            errno: j.errno,
            files: (j.list || []).filter((f) => !f.isdir && String(f.server_filename) === ${JSON.stringify(name)})
              .sort((a, b) => (b.size || 0) - (a.size || 0))
              .map((f) => ({ path: f.path, size: f.size })),
          })).catch(() => '')`), 12000);
      let hits = [];
      try { hits = (JSON.parse(found || "{}").files) || []; } catch (e) { hits = []; }
      if (!hits.length || !hits[0].path) return null;
      // 3) 用 play/video 地址取 HLS（和手动贴链接走的是同一条路）
      const playUrl = `https://pan.baidu.com/play/video#/video?path=${encodeURIComponent(hits[0].path)}&t=0`;
      // 这里只是 hash 变化，dom-ready 不一定再触发，所以不等导航、直接轮询它自己发出的 streaming 请求
      wv.setAttribute("src", playUrl);
      const playlistUrl = await (async () => {
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 800));
          const got = await inTime(inFrame(
            "(() => { const e = performance.getEntriesByType('resource').filter((x) => /\\/api\\/streaming/.test(x.name));"
            + " const big = e.filter((x) => (x.transferSize || 0) > 4000);"
            + " return (big.length ? big[big.length - 1] : e[e.length - 1] || {}).name || ''; })()"), 3000);
          if (got && /\/api\/streaming/.test(got)) return got;
        }
        return "";
      })();
      if (!playlistUrl) return null;
      // 列表可能有 1MB 多（带字幕轨），给足时间；冷启动这一次尤其慢
      const text = await inTime(inFrame(
        `fetch(${JSON.stringify(playlistUrl)}, { credentials: 'include' }).then((r) => r.text())
          .then((t) => (t.slice(0, 7) === '#EXTM3U' ? t : '')).catch(() => '')`), 20000);
      if (!text || text.indexOf("#EXTM3U") !== 0) return null;
      return { playUrl, playlistUrl, text, name };
    } finally {
      try { wv.remove(); } catch (e) { /* ignore */ }
      try { box.remove(); } catch (e) { /* ignore */ }
    }
  },

  /** 取 play/video 地址里的文件绝对路径 */
  baiduPlayPath(url) {
    const raw = String(url || "");
    const i = raw.indexOf("path=");
    if (i < 0) return "";
    const tail = raw.slice(i + 5).split("&")[0];
    try { return decodeURIComponent(tail); } catch (e) { return tail; }
  },

  /** 网盘登录态 Cookie（persist:vns-web 分区），5 分钟内复用 */
  async baiduCookieHeader() {
    const now = Date.now();
    if (this._baiduCookie && this._baiduCookieAt && now - this._baiduCookieAt < 5 * 60 * 1000) return this._baiduCookie;
    try {
      const remote = require("electron").remote;
      const ses = remote.session.fromPartition(WEB_PARTITION);
      const all = await ses.cookies.get({});
      const list = (all || []).filter((c) => String(c.domain || "").endsWith("baidu.com"));
      const seen = new Set();
      const pairs = [];
      for (const c of list) {
        const n = String(c.name || "").trim();
        if (!n || seen.has(n)) continue;
        seen.add(n);
        pairs.push(`${n}=${c.value}`);
      }
      const header = pairs.join("; ");
      this._baiduCookie = header;
      this._baiduCookieAt = now;
      return header;
    } catch (e) {
      return this._baiduCookie || "";
    }
  },

  /** 清掉网盘 Cookie 缓存：用户在内嵌页面刚登录/换号后，马上重试播放也要用上新 Cookie */
  resetBaiduCookieCache() {
    this._baiduCookie = "";
    this._baiduCookieAt = 0;
  },

  /** 百度网盘是否已登录：看 persist:vns-web 分区里是否有 BDUSS / STOKEN 会话 Cookie */
  async isBaiduLoggedIn() {
    try {
      const electron = require("electron");
      const remote = electron && electron.remote;
      const sessionApi = remote && remote.session ? remote.session : (electron && electron.session);
      const ses = sessionApi && typeof sessionApi.fromPartition === "function" ? sessionApi.fromPartition(WEB_PARTITION) : null;
      if (!ses || !ses.cookies) return false;
      const all = await ses.cookies.get({});
      return (all || []).some((c) => String(c.domain || "").endsWith("baidu.com")
        && (c.name === "BDUSS" || c.name === "STOKEN"));
    } catch (e) { return false; }
  },

  /** 退出百度网盘登录（只清 baidu.com 域的 Cookie，不动阅读器里其它网站） */
  async clearBaiduLogin() {
    this.resetBaiduCookieCache();
    try {
      const electron = require("electron");
      const remote = electron && electron.remote;
      const sessionApi = remote && remote.session ? remote.session : (electron && electron.session);
      const ses = sessionApi && typeof sessionApi.fromPartition === "function" ? sessionApi.fromPartition(WEB_PARTITION) : null;
      if (!ses || !ses.cookies) return false;
      const all = await ses.cookies.get({});
      for (const c of all || []) {
        if (!String(c.domain || "").endsWith("baidu.com")) continue;
        try {
          const url = `https://${String(c.domain || "").replace(/^\./, "")}${c.path || "/"}`;
          await ses.cookies.remove(url, c.name);
        } catch (e) { /* ignore */ }
      }
      return true;
    } catch (e) { return false; }
  },

  /**
   * 网盘播放地址必须现算：/api/streaming 的 sign / jsToken 是页面 JS 给的。
   * 所以开一个隐藏 webview 跑一次播放页，等它自己请求出 m3u8 就把它捞回来，页面随即销毁。
   */
  async mintBaiduHls(url, timeoutMs) {
    if (typeof document === "undefined") throw new Error("当前环境不能渲染网页");
    const budget = Math.max(9000, Number(timeoutMs) || 25000);
    const box = document.createElement("div");
    box.className = "vns-hidden-wv";
    document.body.appendChild(box);
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", WEB_PARTITION);
    wv.setAttribute("webpreferences", "backgroundThrottling=false");
    wv.setAttribute("useragent", BROWSER_UA);
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    box.appendChild(wv);
    const read = () => wv.executeJavaScript(
      "(() => { const e = performance.getEntriesByType('resource').filter((x) => /\\/api\\/streaming/.test(x.name));"
      + " const big = e.filter((x) => (x.transferSize || 0) > 4000);"
      + " return (big.length ? big[big.length - 1] : e[e.length - 1] || {}).name || ''; })()", true).catch(() => "");
    // executeJavaScript 在 guest 还没接上时可能永不 settle：每次读都要单独限时，
    // 否则 while 循环会永远停在这里，finally 也执行不到，隐藏 webview 反而泄漏
    // executeJavaScript 在 guest 还没接上时可能永不 settle：每次读都要单独限时，
    // 否则 while 循环会永远停在这里，finally 也执行不到，隐藏 webview 反而泄漏
    const readInTime = (ms) => Promise.race([read(), new Promise((r) => setTimeout(() => r(""), ms))]);
    const readText = (u) => wv.executeJavaScript(
      `fetch(${JSON.stringify(u)}, { credentials: 'include' }).then((r) => r.text()).then((t) => (t.slice(0, 7) === '#EXTM3U' ? t : '')).catch(() => '')`, true).catch(() => "");
    try {
      const nav = this.waitWebviewNav(wv, 12000);
      wv.setAttribute("src", url);
      await nav;
      const started = Date.now();
      while (Date.now() - started < budget) {
        await new Promise((r) => setTimeout(r, 800));
        const found = await readInTime(3000);
        if (found && /\/api\/streaming/.test(found)) {
          // 列表文本必须在页面里取（签名绑会话；服务端拿去是 errno -6），分片则不需要 Cookie
          const text = await Promise.race([readText(found), new Promise((r) => setTimeout(() => r(""), 8000))]);
          if (text && text.indexOf("#EXTM3U") === 0) return { url: found, text };
        }
      }
      return null;
    } finally {
      try { wv.remove(); } catch (e) { /* ignore */ }
      try { box.remove(); } catch (e) { /* ignore */ }
    }
  },

  /** 把页面里取到的播放列表文本交给本机服务，拿回一个本机播放列表地址 */
  async publishHls(base, text) {
    await this.ensureMediaProxy();
    const port = this._mediaProxyPort;
    if (!port || !this._proxyToken) throw new Error("本机媒体服务没起来");
    const res = await fetch(`http://127.0.0.1:${port}/hls/put?t=${this._proxyToken}`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ base, text }),
    });
    const j = await res.json().catch(() => null);
    if (!j || !j.key) throw new Error("播放列表提交失败");
    return `http://127.0.0.1:${port}/hls?t=${this._proxyToken}&k=${j.key}`;
  },

  /**
   * 插件目录的绝对路径。
   * Obsidian 给的 `manifest.dir` 是「库内相对路径」（如 .obsidian/plugins/video-note-studio），
   * 直接喂给 fs 会按进程 cwd 解析——cwd 通常不是库根，于是 pdfjs.pack / pdfjs/ 全都找不到。
   * 所有需要 fs 的地方一律走这里。
   */
  pluginAbsDir() {
    try {
      const adapter = this.app.vault.adapter || {};
      const base = adapter.basePath || "";
      // eslint-disable-next-line obsidianmd/hardcoded-config-path -- 同上：单测桩没有 vault.configDir 时的兜底
      const configDir = this.app.vault.configDir || ".obsidian";
      const raw = (this.manifest && this.manifest.dir) || nodePath.join(configDir, "plugins", this.manifest.id);
      return nodePath.isAbsolute(raw) ? raw : nodePath.join(base, raw);
    } catch (e) {
      return "";
    }
  },

  /** 懒加载 hls.js（随插件目录一起分发，和 pdfjs.pack 一样属于外部资源） */
  async ensureHlsJs() {
    if (this._hlsLib) return this._hlsLib;
    if (!this._hlsLoading) {
      this._hlsLoading = (async () => {
        const dir = this.manifest && this.manifest.dir;
        if (!dir) throw new Error("拿不到插件目录，找不到 hls.js");
        // 这个文件接下来会作为模块加载执行，先校验 SHA-256：被替换就拒绝加载
        const HLS_LIGHT_SHA = "4a582e5e99d6a424c5f50b5e716d70dc256cd9b6c264cdba95c5ea2a4df9328a";
        // 社区 Release 只带三个必需资产，取仓库根目录的受校验文件（社区安装时按需下载）
        const HLS_LIGHT_URL = "https://raw.githubusercontent.com/FlowerSea111222/obsidian-video-note-studio/main/hls.light.min.js";
        const shaOf = (text) => require("crypto").createHash("sha256").update(text, "utf8").digest("hex");
        let code = "";
        try {
          code = await this.app.vault.adapter.read(`${dir}/hls.light.min.js`);
        } catch (e) {
          // 社区市场安装不带这个文件：像 pdfjs.pack 一样从 Release 自动取一份并校验，再落盘到插件目录
          let buf = null;
          try { buf = await this.fetchBinary(HLS_LIGHT_URL, 120000); } catch (e2) { buf = null; }
          if (buf && buf.length) {
            const text = buf.toString("utf8");
            if (shaOf(text) === HLS_LIGHT_SHA) {
              try { await this.app.vault.adapter.write(`${dir}/hls.light.min.js`, text); } catch (e3) { /* 只读目录也能继续用本次内存里的 */ }
              code = text;
            }
          }
          if (!code) throw new Error("缺少 hls.light.min.js（插件目录里没这个文件，自动下载也没成功）；请检查网络后重开，或到 Release 手动放一份");
        }
        const hlsSha = shaOf(code);
        if (hlsSha !== HLS_LIGHT_SHA) {
          throw new Error("hls.light.min.js 校验不通过（文件可能被替换），已拒绝加载。请重装插件。");
        }
        // 校验通过后，把 UMD 源码包装成 Blob ESM 模块再动态 import（不用 eval / new Function）。
        // 该 UMD 在没有 module/exports 的 ESM 环境里会把构造函数挂到 globalThis.Hls。
        const esmCode = `${code}\n;export default globalThis.Hls;\n`;
        const blobUrl = URL.createObjectURL(new Blob([esmCode], { type: "text/javascript" }));
        let Hls = null;
        try {
          const mod = await import(blobUrl);
          Hls = mod && (mod.default || mod.Hls);
        } finally {
          try { URL.revokeObjectURL(blobUrl); } catch (e) { /* ignore */ }
          try { delete window.Hls; } catch (e) { /* 清掉库顺手挂到全局的那份 */ }
        }
        if (!Hls || typeof Hls.isSupported !== "function" || !Hls.isSupported()) {
          throw new Error("这个内核不支持 HLS（MSE 不可用）");
        }
        this._hlsLib = Hls;
        return Hls;
      })().finally(() => { this._hlsLoading = null; });
    }
    return this._hlsLoading;
  },

  /** 把 CDN 地址换成走本机代理的地址 */
  async mediaProxyUrl(raw, backups) {
    if (!raw) return "";
    const port = await this.ensureMediaProxy();
    const query = new URLSearchParams({ u: raw, t: this._proxyToken });
    for (const url of Array.isArray(backups) ? backups.slice(0, 5) : []) {
      if (typeof url === "string" && url && url !== raw) query.append("u", url);
    }
    return "http://127.0.0.1:" + port + "/media?" + query;
  },

  /** 磁盘上的任意音视频文件 → 本机 http 地址（file:// 与 app://local/ 在 Obsidian 里都会被拦） */
  async localMediaUrl(absPath) {
    const fs = nodeFs;
    let p = String(absPath || "").trim().replace(/^file:\/\/\/?/i, "");
    if (!p) throw new Error("没有路径");
    if (!nodePath.isAbsolute(p)) throw new Error("需要绝对路径，例如 D:\\视频\\a.mp4");
    const st = fs.statSync(p);
    if (!st.isFile()) throw new Error("不是一个文件");
    this._localAllowed = this._localAllowed || new Set();
    const lc = p.toLowerCase();
    this._localAllowed.delete(lc);   // 先删再加 = 最近使用排到末尾
    this._localAllowed.add(lc);
    if (this._localAllowed.size > 64) {
      const oldest = this._localAllowed.values().next().value;
      if (oldest) this._localAllowed.delete(oldest);
    }
    const port = await this.ensureMediaProxy();
    return "http://127.0.0.1:" + port + "/local?p=" + encodeURIComponent(p) + "&t=" + this._proxyToken;
  },

  /**
   * 解 tar（数组 [{name, data}]）。pdfjs.pack 与 npm 的 .tgz 都能用，靠 rename 映射路径。
   */
  readTarEntries(tar, rename) {
    const out = [];
    let off = 0;
    while (off + 512 <= tar.length) {
      const header = tar.subarray(off, off + 512);
      let allZero = true;
      for (let i = 0; i < 512; i += 1) { if (header[i] !== 0) { allZero = false; break; } }
      if (allZero) break;
      const raw = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
      const sizeStr = header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim();
      const size = parseInt(sizeStr || "0", 8) || 0;
      const dataStart = off + 512;
      const name = rename ? rename(raw) : raw;
      if (name && !name.includes("..")) out.push({ name, data: tar.subarray(dataStart, dataStart + size) });
      off = dataStart + Math.ceil(size / 512) * 512;
    }
    return out;
  },

  /** 带超时的二进制下载 */
  async fetchBinary(url, timeoutMs) {
    let timer = null;
    try {
      const res = await Promise.race([
        requestUrl({ url, method: "GET", throw: false }),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("下载超时")), timeoutMs || 120000); }),
      ]);
      if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
      if (res.arrayBuffer) return Buffer.from(res.arrayBuffer);
      return Buffer.from(String(res.text || ""), "utf8");
    } finally { if (timer) clearTimeout(timer); }
  },

  /**
   * 取 pdf.js 引擎包（gunzip 后的 tar）。
   * 顺序：内联（开发版）→ 插件目录里的 .pack → 设置里的地址 → npm 镜像。
   * 每一条来源都要过 PDFJS_FILES_SHA 校验，见 ensurePdfjsFiles。
   */
  async acquirePdfjsTar() {
    const fs = nodeFs;
    const zlib = require("zlib");
    const pluginDir = this.pluginAbsDir();

    // 1) 构建时内联的（VNS_EMBED_PDFJS=1）
    if (PDFJS_BUNDLE_B64 && PDFJS_BUNDLE_B64.indexOf("__PDFJS") !== 0) {
      return { tar: zlib.gunzipSync(Buffer.from(PDFJS_BUNDLE_B64, "base64")), rename: null, from: "内联" };
    }

    // 2) 插件目录里已经放好的包（deploy.mjs / release 压缩包都会带）
    for (const f of ["pdfjs.pack", "pdfjs-bundle.b64"]) {
      const p = nodePath.join(pluginDir, f);
      try {
        if (!fs.existsSync(p)) continue;
        const text = fs.readFileSync(p, "utf8").trim();
        if (!text) continue;
        return { tar: zlib.gunzipSync(Buffer.from(text, "base64")), rename: null, from: f };
      } catch (e) { /* 下一个来源 */ }
    }

    // 3) 设置里指定的地址（作者自己的 release 或自建镜像）
    const custom = String((this.settings && this.settings.pdfPackUrl) || "").trim();
    if (custom) {
      const buf = await this.fetchBinary(custom, 180000);
      const text = buf.toString("utf8").trim();
      const tar = /^[A-Za-z0-9+/=\s]+$/.test(text.slice(0, 200))
        ? zlib.gunzipSync(Buffer.from(text, "base64"))
        : zlib.gunzipSync(buf);
      return { tar, rename: null, from: "设置中的地址" };
    }

    // 4) npm 镜像上的 pdfjs-dist（tgz 里路径是 package/...，映射到我们的扁平布局）
    const mirrors = ["https://registry.npmmirror.com/", "https://registry.npmjs.org/"];
    let lastErr = null;
    for (const base of mirrors) {
      try {
        const buf = await this.fetchBinary(base + PDFJS_NPM_TARBALL, 180000);
        return { tar: zlib.gunzipSync(buf), rename: pdfjsNpmRename, from: base };
      } catch (e) { lastErr = e; }
    }
    throw new Error("拿不到 PDF 引擎包：" + ((lastErr && lastErr.message) || "所有来源都失败")
      + "。可以在设置里填「PDF 引擎包地址」，或把 pdfjs.pack 放进插件目录。");
  },

  /** 把引擎包解到「插件目录」，并逐个文件按 PDFJS_FILES_SHA 校验 */
  async ensurePdfjsFiles() {
    const fs = nodeFs;
    const crypto = require("crypto");
    const pluginDir = this.pluginAbsDir();
    const dir = nodePath.join(pluginDir, "pdfjs");
    const marker = nodePath.join(dir, ".ready");
    const want = PDFJS_FILES_SHA || {};
    const wantCount = Object.keys(want).length;
    this._pdfjsDir = dir;

    // 已经解好且抽查通过就直接用
    if (wantCount) {
      try {
        if (fs.existsSync(marker)) {
          const man = JSON.parse(fs.readFileSync(marker, "utf8"));
          if (man && man.v === PDFJS_PACK_VERSION && man.files) {
            this._pdfjsManifest = man.files;
            if (this.verifyPdfjsFile("pdf.min.mjs") && this.verifyPdfjsFile("pdf.worker.min.mjs")) return dir;
          }
        }
      } catch (e) { /* 重建 */ }
    }

    const pack = await this.acquirePdfjsTar();
    const entries = this.readTarEntries(pack.tar, pack.rename);
    const byName = new Map(entries.filter((e) => e.data.length).map((e) => [e.name, e.data]));

    const missing = [];
    const badHash = [];
    const files = {};
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, hash] of Object.entries(want)) {
      const bytes = byName.get(name);
      if (!bytes) { missing.push(name); continue; }
      const got = crypto.createHash("sha256").update(bytes).digest("hex");
      if (got !== hash) { badHash.push(name); continue; }
      const target = nodePath.join(dir, name);
      fs.mkdirSync(nodePath.dirname(target), { recursive: true });
      fs.writeFileSync(target, bytes);
      files[name] = got;
    }
    if (missing.length || badHash.length) {
      throw new Error(`PDF 引擎包不完整（来源：${pack.from}）：缺 ${missing.length} 个、校验不过 ${badHash.length} 个`
        + (missing.length ? `，例如 ${missing.slice(0, 3).join("、")}` : ""));
    }
    fs.writeFileSync(marker, JSON.stringify({ v: PDFJS_PACK_VERSION, at: new Date().toISOString(), files }));
    this._pdfjsManifest = files;
    console.debug(`[vns] PDF 引擎已就绪：${Object.keys(files).length} 个文件（来源：${pack.from}）→ ${dir}`);
    return dir;
  },

  /** 校验解出来的文件没被替换后再执行/加载 */
  verifyPdfjsFile(rel) {
    const fs = nodeFs;
    const want = this._pdfjsManifest && this._pdfjsManifest[rel];
    if (!want) return false;
    try {
      const buf = fs.readFileSync(nodePath.join(this._pdfjsDir || "", rel));
      return require("crypto").createHash("sha256").update(buf).digest("hex") === want;
    } catch (e) { return false; }
  },

  /** 本机 pdf.js 静态资源根地址（令牌放在路径里，子资源相对路径自动继承） */
  async pdfAssetBase() {
    await this.ensurePdfjsFiles();
    const port = await this.ensureMediaProxy();
    return "http://127.0.0.1:" + port + "/pdfjs/" + this._proxyToken + "/";
  },

  /**
   * 在插件自己的渲染进程里加载 pdf.js（不走 webview，规避 Obsidian webview 里 canvas 不合成的问题）。
   * 用原生动态 import() 加载本地 ESM 文件；加载前比对解包时记录的 SHA-256：目录被替换过就直接拒绝。
   */
  async loadPdfjs(base) {
    if (this._pdfjsLib) return this._pdfjsLib;
    if (!this.verifyPdfjsFile("pdf.min.mjs")) throw new Error("PDF 引擎校验失败，已拒绝加载（可删掉插件目录下的 pdfjs 后重开）");
    const mod = await import(base + "pdf.min.mjs");
    try {
      const code = await (await fetch(base + "pdf.worker.min.mjs")).text();
      if (this._pdfWorkerUrl) { try { URL.revokeObjectURL(this._pdfWorkerUrl); } catch (e) { /* ignore */ } }
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      this._pdfWorkerUrl = url;
      mod.GlobalWorkerOptions.workerSrc = url;
    } catch (e) {
      mod.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
    }
    // 用构造样式表（adoptedStyleSheets）挂载 pdf.js 的文本层样式，避免动态创建 <style> 元素
    if (!this._pdfViewerCssLoaded) {
      try {
        const css = await (await fetch(base + "pdf_viewer.css")).text();
        if (typeof CSSStyleSheet !== "undefined" && document.adoptedStyleSheets) {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(css);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
          this._pdfViewerCssLoaded = true;
        }
      } catch (e) { /* 没有也能显示页面，只是不能选字 */ }
    }
    this._pdfjsLib = mod;
    return mod;
  },

  async loadPdfViewer(base) {
    if (this._pdfViewerMod) return this._pdfViewerMod;
    this._pdfViewerMod = await import(base + "pdf_viewer.mjs");
    return this._pdfViewerMod;
  },

  /** 系统文件对话框选磁盘上的音视频（拿不到 remote 时提示改用粘路径） */
  async pickLocalFileFromDisk(cb) {
    try {
      const electron = require("electron");
      const remote = electron.remote;
      if (!remote || !remote.dialog || typeof remote.dialog.showOpenDialog !== "function") {
        vnsNotice("拿不到系统文件对话框：把完整路径粘到播放器地址栏也行", 9000);
        return;
      }
      const res = await remote.dialog.showOpenDialog({
        title: "选择本地音视频文件",
        properties: ["openFile"],
        filters: [
          { name: "音视频", extensions: ["mp4", "mkv", "webm", "mov", "m4v", "avi", "mp3", "m4a", "flac", "wav", "ogg", "aac"] },
          { name: "文档", extensions: ["md", "markdown", "txt", "pdf", "epub", "doc", "docx", "rtf"] },
          { name: "全部文件", extensions: ["*"] },
        ],
      });
      if (!res || res.canceled || !res.filePaths || !res.filePaths.length) return;
      const p = res.filePaths[0];
      if (typeof cb === "function") cb({ isExternal: true, path: p, name: p.split(/[\\\\/]/).pop() || "本地文件" });
    } catch (e) {
      vnsNotice(`系统文件对话框不可用：${(e && e.message) || e}`, 9000);
    }
  }
};
