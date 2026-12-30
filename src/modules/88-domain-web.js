/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：平台 Cookie / 登录态 / 页面抓取（B 站 / 抖音 / YouTube）。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsWebDomain = {
  biliHeaders() {
    const headers = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36",
      Referer: "https://www.bilibili.com/",
    };
    const cookie = this.biliCookieHeader();
    if (cookie) headers.Cookie = cookie;
    return headers;
  },

  /**
   * 解析 v.douyin.com / b23.tv 这类分享短链。
   * 抖音短链只有手机 UA 才停在 iesdouyin 分享落地页，页面里有 canonical / itemId。
   */
  async resolveShortLink(rawUrl) {
    // 防御到底：调用方可能直接把整段分享文案塞进来，先抠一遍 URL
    const key = extractUrl(String(rawUrl || "").trim());
    if (!key || !/^https?:\/\//i.test(key)) throw new Error("没认出可解析的链接，试试直接粘贴视频页链接");
    this.shortCache = this.shortCache || new Map();
    if (this.shortCache.has(key)) return this.shortCache.get(key);

    const res = await requestUrlTimeout({
      url: key, method: "GET", throw: false,
      headers: {
        "User-Agent": VNS_UA_MOBILE,
        "Accept-Language": "zh-CN,zh;q=0.9",
        Referer: /tiktok\.com/i.test(key) ? "https://www.tiktok.com/" : "https://www.douyin.com/",
      },
    }, 12000);
    const html = res.text || "";
    const pick = (re) => { const m = html.match(re); return m ? decodeEnt(m[1]).trim() : ""; };
    const canonical = pick(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i) ||
      pick(/<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i);

    let resolved = null;
    for (const candidate of [canonical, key]) {
      if (!candidate) continue;
      const l = detectLink(candidate);
      if (l.kind !== "short") { resolved = l; break; }
    }
    if (!resolved) {
      const idm = html.match(/\/video\/(\d{15,})/) || html.match(/"itemId"\s*:\s*"?(\d{15,})/) ||
        html.match(/\/share\/video\/(\d{15,})/) || html.match(/modal_id=(\d{15,})/);
      const bv = html.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]{10})/i);
      const av = html.match(/bilibili\.com\/video\/av(\d+)/i);
      const tt = html.match(/tiktok\.com\/(?:@[^"'\s/]+\/video|video)\/(\d{6,})/i) || html.match(/"id"\s*:\s*"(\d{6,})"/);
      if (idm) resolved = { kind: "douyin", id: idm[1], url: `https://www.douyin.com/video/${idm[1]}` };
      else if (bv) {
        const bid = /^BV/.test(bv[1]) ? bv[1] : `BV${bv[1].slice(2)}`;
        resolved = { kind: "bilibili", id: bid, page: 1, url: `https://www.bilibili.com/video/${bid}` };
      }
      else if (av) resolved = { kind: "bilibili", id: `av${av[1]}`, page: 1, url: `https://www.bilibili.com/video/av${av[1]}` };
      else if (tt) resolved = { kind: "tiktok", id: tt[1], url: `https://www.tiktok.com/@_/video/${tt[1]}` };
    }
    if (!resolved) throw new Error("短链解析失败：可能已过期，直接粘贴视频页链接试试");

    resolved.url = resolved.url || key;
    resolved.shortUrl = key;
    this.shortCache.set(key, resolved);
    return resolved;
  },

  /** yt-dlp 取元数据（抖音需要新鲜 Cookie） */
  async ytDlpJson(url, extraArgs = []) {
    const ytDlp = this.ytDlpCmd();
    if (!cp || !ytDlp) throw new Error("没有可用的 yt-dlp");
    const fs = nodeFs;
    const os = nodeOs;
    const pathApi = nodePath;
    const tmp = fs.mkdtempSync(pathApi.join(os.tmpdir(), "vns-meta-"));
    try {
      const args = ["--dump-single-json", "--skip-download", "--no-warnings", "--no-playlist",
        ...extraArgs, "--", url];
      const out = await runProcess(this.ytDlpCmd(), args, tmp, 90 * 1000);
      const line = String(out).trim().split(/\r?\n/).filter(Boolean).pop() || "{}";
      return JSON.parse(line);
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  },

  /** YouTube 播放列表 / 赞过的视频（list=LL）→ 条目列表；yt-dlp --flat-playlist 读取，带插件自己的 YouTube Cookie */
  async fetchYouTubePlaylist(listId, opts) {
    opts = opts || {};
    const raw = String(listId || "").trim();
    if (!raw) throw new Error("没有播放列表 ID");
    const id = raw === "liked" ? "LL" : raw;
    if (id === "LL") {
      const ok = await this.isWebPlatformLoggedIn("youtube").catch(() => false);
      if (!ok) throw new Error("赞过的视频需要先登录 YouTube：点「登录 YouTube」完成登录后再读取");
    }
    const url = /^https?:\/\//i.test(id) ? id : `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`;
    const ytDlp = this.ytDlpCmd();
    if (!cp || !ytDlp) throw new Error("没有可用的 yt-dlp（设置 → 转录与环境 里安装）");
    const cookie = await this.webPlatformCookieHeader("youtube").catch(() => "");
    const fs = nodeFs, os = nodeOs, pathApi = nodePath;
    const tmp = fs.mkdtempSync(pathApi.join(os.tmpdir(), "vns-ytpl-"));
    try {
      const args = ["--flat-playlist", "--dump-single-json", "--skip-download", "--no-warnings", "--ignore-errors",
        ...(cookie ? ["--add-header", `Cookie: ${cookie}`] : []), "--", url];
      let out = "";
      try { out = await runProcess(ytDlp, args, tmp, 180 * 1000); }
      catch (e) {
        const msg = String((e && e.message) || e);
        if (id === "LL" && /Sign in|login|log in|cookies|not a bot|does not exist|private/i.test(msg)) {
          throw new Error("读取赞过的视频失败：请确认已登录 YouTube（登录态可能已过期，重新登录后再试）");
        }
        throw new Error(`读取 YouTube 播放列表失败：${msg.slice(0, 180)}`);
      }
      const line = String(out).trim().split(/\r?\n/).filter(Boolean).pop() || "{}";
      const j = JSON.parse(line);
      const cap = Math.max(50, Math.min(2000, Number(opts.limit) || 500));
      const entries = (Array.isArray(j.entries) ? j.entries : []).filter((e) => e && e.id);
      const items = entries.slice(0, cap).map((e) => {
        const vid = String(e.id);
        const thumbs = Array.isArray(e.thumbnails) ? e.thumbnails : [];
        const best = thumbs.length ? thumbs[thumbs.length - 1] : null;
        return {
          id: vid,
          url: `https://www.youtube.com/watch?v=${vid}`,
          title: String(e.title || vid),
          author: String(e.uploader || e.channel || j.uploader || j.channel || ""),
          dur: Number(e.duration) || 0,
          views: Number(e.view_count) || 0,
          cover: (best && best.url) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        };
      });
      return {
        id: String(j.id || id),
        title: String(j.title || (id === "LL" ? "赞过的视频" : "YouTube 播放列表")),
        items,
        total: entries.length,
      };
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  },

  /** 抖音元数据：yt-dlp + Cookie 为主，分享页 HTML 兜底 */
  async douyinMeta(link, fast = false) {
    const meta = { title: link.url, author: "", published: "", duration: 0, description: "", extra: "抖音" };
    const cookie = this.douyinCookieHeader();
    let ytErr = "";
    if (!fast) try {
      const j = await this.ytDlpJson(link.url, cookie ? ["--add-header", `Cookie: ${cookie}`] : []);
      meta.title = j.title || j.fulltitle || meta.title;
      meta.author = j.uploader || j.channel || j.creator || "";
      meta.duration = Math.round(j.duration || 0);
      meta.description = j.description || "";
      meta.thumb = j.thumbnail || "";
      meta.published = j.upload_date ? String(j.upload_date).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3") : "";
      meta.stats = [j.like_count ? `点赞 ${j.like_count}` : "", j.comment_count ? `评论 ${j.comment_count}` : ""]
        .filter(Boolean).join(" ｜ ");
      if (!String(meta.title).trim() || /^https?:/i.test(meta.title)) throw new Error("yt-dlp 没给出标题");
      return meta;
    } catch (e) {
      ytErr = e.message;
      console.debug("[vns] 抖音 yt-dlp 元数据失败", ytErr);
    }
    try {
      const res = await requestUrlTimeout({
        url: link.url, method: "GET", throw: false,
        headers: { "User-Agent": VNS_UA_MOBILE, Referer: "https://www.douyin.com/" },
      }, 15000);
      const html = res.text || "";
      const pick = (re) => { const m = html.match(re); return m ? decodeEnt(m[1]).trim() : ""; };
      meta.title = pick(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)/i) ||
        pick(/<title[^>]*>([\s\S]*?)<\/title>/i) || meta.title;
      meta.description = pick(/<meta[^>]+(?:property|name)=["'](?:og:)?description["'][^>]*content=["']([^"']+)/i);
      meta.html = html;
    } catch (e) {
      meta.error = ytErr ? `${ytErr}；${e.message}` : e.message;
    }
    return meta;
  },

  /** 在任意容器里挂一个复用抖音分区的 webview */
  createDouyinWebview(container, url, kind) {
    const wv = document.createElement("webview");
      wv.classList.add("vns-webview");
    wv.setAttribute("partition", kind && kind !== "douyin" ? "persist:vns-web" : DOUYIN_PARTITION);
    wv.setAttribute("src", url);
    wv.setAttribute("webpreferences", "backgroundThrottling=false");
    // 默认 UA 里带 Electron/Obsidian，知乎等站点会当成非常用环境：
    // 表现为「手机号登录收不到验证码」「滑块验证过不去」。这里伪装成普通 Chrome。
    if (!kind || kind !== "douyin") wv.setAttribute("useragent", BROWSER_UA);
    wv.className = "vns-webview";
    setElStyle(wv, "width", "100%");
    setElStyle(wv, "height", "100%");
    container.appendChild(wv);
    return wv;
  },

  /** 读取 webview 里 <video> 的状态 + 页面上的标题/作者/互动数（抖音页面是 JS 渲染，DOM 里才有真数据） */
  async readDouyinState(wv) {
    if (!wv || typeof wv.executeJavaScript !== "function") return {};
    const js = `(() => {
      const v = (() => { const vids = Array.from(document.querySelectorAll('video')).filter((x) => x.videoWidth > 0 && x.videoHeight > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight)); return vids[0] || document.querySelector('video'); })();
      const pick = (sel) => { const el = document.querySelector(sel); return el ? (el.innerText || el.textContent || '').trim() : ''; };
      const bodyText = ((document.body && document.body.innerText) || '').slice(0, 4000);
      return JSON.stringify({
        hasVideo: !!v,
        // 没有画面的 <video>（广告遮罩、加载失败后的占位）不能当播放地址：
        // 百度所有者视图里 <video src> 就是页面 URL 本身，误当直链会让时间戳全错
        src: v && v.videoWidth > 0 ? (v.currentSrc || v.src || '') : '',
        t: v ? v.currentTime : 0,
        dur: v && isFinite(v.duration) ? v.duration : 0,
        vw: v ? v.videoWidth : 0,
        vh: v ? v.videoHeight : 0,
        paused: v ? v.paused : true,
        title: document.title || '',
        href: location.href || '',
        notFound: /视频不存在|作品已删除|内容不可见|已下架/.test(bodyText),
        desc: pick('[data-e2e="video-desc"]') || pick('h1'),
        author: pick('[data-e2e="user-info"] a') || pick('[data-e2e="video-author"]') || pick('.author-name'),
        likes: pick('[data-e2e="like-count"]'),
        comments: pick('[data-e2e="comment-count"]'),
        collects: pick('[data-e2e="collect-count"]'),
        shares: pick('[data-e2e="share-count"]'),
        hasRouterData: !!window._ROUTER_DATA,
        mediaUrls: (performance.getEntriesByType('resource') || [])
          .map((e) => e.name)
          .filter((u) => /(\\.mp4|\\.m4s|\\.m3u8|douyinvod|bytecdn|byteoversea)/i.test(u))
          .slice(-12),
        routerPlay: (() => {
          try {
            const rd = window._ROUTER_DATA;
            if (!rd) return [];
            const found = (JSON.stringify(rd).match(/https?:\\/\\/[^" ]+/g) || []);
            const seen = Object.create(null);
            return found
              .filter((u) => /(douyinvod|bytecdn|byteoversea|aweme\\.com)/i.test(u))
              .filter((u) => /(\\.mp4|\\.m4s|\\.m3u8|media-video|media-audio)/i.test(u))
              .filter((u) => (seen[u] ? false : (seen[u] = 1)))
              .slice(0, 10);
          } catch (e) { return []; }
        })()
      });
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      return JSON.parse(raw || "{}");
    } catch (e) {
      return {};
    }
  },

  /**
   * 从页面状态里挑一个能下载的媒体 URL。
   * 抖音网页播放器走 MSE，<video>.currentSrc 是 blob:，只能从资源时序里找真地址。
   */
  pickDouyinMedia(st) {
    // 页面自身会请求 CDN 占位片（uuu_265.mp4 之类，只有画面没音轨），一律不算播放地址
    const ok = (u) => !!u && isRealPlayUrl(u);
    const urls = ((st && st.mediaUrls) || []).filter(ok);
    const byExt = (re) => urls.filter((u) => re.test(u)).pop() || "";
    const m3u8 = byExt(/\.m3u8(\?|$)/i);
    if (m3u8) return m3u8;
    const mp4 = byExt(/\.mp4(\?|$)/i);
    if (mp4) return mp4;
    const cdn = byExt(/douyinvod|bytecdn|byteoversea/i);
    if (cdn) return cdn;
    // 兜底：页面自带的 _ROUTER_DATA（play_addr.url_list）里就是直链，视频没自动播放也能拿到
    const router = ((st && st.routerPlay) || []).filter(ok);
    const pick = (re) => router.filter((u) => re.test(u)).pop() || "";
    const rAudio = pick(/media-audio/i);
    if (rAudio) return rAudio;
    const rVideo = pick(/media-video|\.mp4(\?|$)|\.m4s(\?|$)/i);
    if (rVideo) return rVideo;
    const rAny = router.length ? router[router.length - 1] : "";
    if (rAny) return rAny;
    const src = (st && st.src) || "";
    return ok(src) ? src : "";
  },

  /** YouTube / TikTok 登录态读 persist:vns-web 分区（与网页阅读器共用，不碰其他软件数据） */
  async webLoginCookieList(platform) {
    const suffixes = platform === "youtube" ? ["youtube.com", "google.com"] : (platform === "tiktok" ? ["tiktok.com"] : []);
    if (!suffixes.length) return [];
    // 浏览器扩展抓到的 Cookie 优先（用户刚在扩展里确认过，通常比内置会话更新）
    const ext = vnsExtExtensionCookiesFor(this.settings, platform);
    try {
      const electron = require("electron");
      const remote = electron && electron.remote;
      const sessionApi = remote && remote.session ? remote.session : (electron && electron.session);
      const ses = sessionApi && typeof sessionApi.fromPartition === "function" ? sessionApi.fromPartition(WEB_PARTITION) : null;
      if (ses && ses.cookies) {
        const all = await ses.cookies.get({});
        return [...ext, ...(all || []).filter((c) => {
          const d = String(c.domain || "");
          return suffixes.some((s) => d.endsWith(s));
        })];
      }
    } catch (e) { /* ignore */ }
    return ext;
  },

  webPlatformCookieKeys(platform) {
    if (platform === "youtube") return ["SID", "SAPISID", "LOGIN_INFO", "__Secure-1PSID", "__Secure-3PSID"];
    if (platform === "tiktok") return ["sessionid", "sessionid_ss", "sid_tt"];
    return [];
  },

  webPlatformLoggedIn(platform, list) {
    const keys = this.webPlatformCookieKeys(platform);
    if (!keys.length) return false;
    const hit = (name) => keys.indexOf(String(name || "").trim()) >= 0;
    if (Array.isArray(list)) return list.some((c) => hit(c && c.name));
    if (list && typeof list === "object") return Object.keys(list).some(hit);
    return String(list || "").split(";").some((part) => {
      const i = part.indexOf("=");
      return i > 0 && hit(part.slice(0, i));
    });
  },

  webPlatformCookieSignature(platform, list) {
    const keys = this.webPlatformCookieKeys(platform);
    const map = {};
    const put = (n, v) => {
      const name = String(n || "").trim();
      if (keys.indexOf(name) >= 0) map[name] = String(v == null ? "" : v);
    };
    if (Array.isArray(list)) for (const c of list) put(c && c.name, c && c.value);
    else if (list && typeof list === "object") for (const k of Object.keys(list)) put(k, list[k]);
    else {
      for (const part of String(list || "").split(";")) {
        const i = part.indexOf("=");
        if (i > 0) put(part.slice(0, i), part.slice(i + 1));
      }
    }
    return keys.filter((k) => k in map).map((k) => `${k}=${map[k]}`).join("; ");
  },

  webCookieHeaderFromList(list) {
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

  /** 给 yt-dlp 带上 YouTube / TikTok 登录 Cookie（优先 youtube.com 域，避免混入无关 google Cookie） */
  async webPlatformCookieHeader(platform) {
    const list = await this.webLoginCookieList(platform).catch(() => []);
    let picked = list;
    if (platform === "youtube") {
      const yt = list.filter((c) => String(c.domain || "").endsWith("youtube.com"));
      if (yt.length) picked = yt;
    }
    return this.webCookieHeaderFromList(picked);
  },

  /** 当前窗口 session + 默认 session（B站原页 iframe 用的是当前窗口 session，不只是 defaultSession） */
  electronSessions() {
    const out = [];
    try {
      const electron = require("electron");
      const remote = electron && electron.remote;
      try {
        const wc = remote && typeof remote.getCurrentWebContents === "function" ? remote.getCurrentWebContents() : null;
        if (wc && wc.session) out.push(wc.session);
      } catch (e) { /* ignore */ }
      try { if (remote && remote.session && remote.session.defaultSession) out.push(remote.session.defaultSession); } catch (e) { /* ignore */ }
      try { if (electron && electron.session && electron.session.defaultSession) out.push(electron.session.defaultSession); } catch (e) { /* ignore */ }
    } catch (e) { /* ignore */ }
    return out.filter((s, i, a) => s && a.indexOf(s) === i);
  },

  /** 判断 YouTube / TikTok 当前是否已登录（读插件自己的 persist:vns-web 分区） */
  async isWebPlatformLoggedIn(platform) {
    const list = await this.webLoginCookieList(platform).catch(() => []);
    return this.webPlatformLoggedIn(platform, list);
  },

  /** 清除 YouTube / TikTok 登录态（只删该平台域名 Cookie，不影响阅读器里其它网站登录） */
  async clearWebPlatformLogin(platform) {
    const suffixes = platform === "youtube" ? ["youtube.com", "google.com"] : (platform === "tiktok" ? ["tiktok.com"] : []);
    if (!suffixes.length) return false;
    try {
      const electron = require("electron");
      const remote = electron && electron.remote;
      const sessionApi = remote && remote.session ? remote.session : (electron && electron.session);
      const ses = sessionApi && typeof sessionApi.fromPartition === "function" ? sessionApi.fromPartition(WEB_PARTITION) : null;
      if (!ses || !ses.cookies) return false;
      const all = await ses.cookies.get({});
      for (const c of all || []) {
        const d = String(c.domain || "");
        if (!suffixes.some((s) => d.endsWith(s))) continue;
        try {
          const url = `https://${d.replace(/^\./, "")}${c.path || "/"}`;
          await ses.cookies.remove(url, c.name);
        } catch (e) { /* ignore */ }
      }
      return true;
    } catch (e) {
      return false;
    }
  },

  /** 用独立小窗打开抖音页面，抓播放地址 + Cookie（生成笔记时用） */
  async captureDouyinMedia(link, opts = {}) {
    const modal = new DouyinCaptureModal(this.app, this, link, opts);
    return new Promise((resolve) => { modal.onDone = resolve; modal.open(); });
  },

  /** 登录成功后：常驻的收藏 webview 还是旧页面，重置出签状态并刷新，同时让打开中的收藏窗更新登录按钮 */
  refreshFavWebviewsAfterLogin() {
    this._favSignerOk = false;
    this._favFwvOk = false;
    try {
      if (this._favWv && typeof this._favWv.reload === "function") this._favWv.reload();
      if (this._favFwv && typeof this._favFwv.reload === "function") this._favFwv.reload();
    } catch (e) { /* ignore */ }
    try {
      if (this._galleryModal && typeof this._galleryModal._paintConnectBtn === "function") this._galleryModal._paintConnectBtn();
    } catch (e) { /* ignore */ }
  },

  /**
   * 任意内嵌抖音 webview 里登录后调用：检测会话 Cookie → 保存 → 刷新常驻收藏页。
   * 供「同步抖音收藏」窗口（用户可直接在里面登录）以及登录窗口复用。
   */
  async syncDouyinLoginFromView(wv) {
    let logged = false;
    try { logged = await this.douyinViewLoggedIn(wv); } catch (e) { logged = false; }
    if (!logged) return false;
    const cookie = await this.harvestDouyinCookies(wv).catch(() => "");
    if (!cookie || !this.douyinCookieHasSession(cookie)) return false;
    this.refreshFavWebviewsAfterLogin();
    return true;
  },

  /** 打开抖音登录窗口：等到真的登录成功才保存 Cookie 并关窗 */
  async probeDouyinCookies(url, opts) {
    const o = opts || {};
    const res = await this.captureDouyinMedia(
      { kind: "douyin", id: "", url: url || "https://www.douyin.com/" },
      { cookieOnly: true, relogin: !!o.relogin },
    );
    if (res && res.ok) {
      this.refreshFavWebviewsAfterLogin();
    }
    return res;
  },

  async applyBiliCookies() {    const cookies = this.settings.biliCookies || {};
    if (!Object.keys(cookies).length) return false;
    try {
      const sessions = this.electronSessions();
      if (!sessions.length) return false;
      for (const session of sessions) {
        for (const [name, value] of Object.entries(cookies)) {
          await session.cookies.set({
            url: "https://www.bilibili.com/", domain: ".bilibili.com", path: "/",
            name, value: String(value), secure: true,
          });
        }
      }
      return true;
    } catch (e) {
      console.debug("[vns] 写入 B站 Cookie 失败", e);
      return false;
    }
  },

  async refreshBiliUser() {
    if (!this.hasBiliLogin()) return null;
    try {
      const res = await this.requestJson("https://api.bilibili.com/x/web-interface/nav", this.biliHeaders());
      if (res.code === 0 && res.data && res.data.isLogin) {
        this.settings.biliUser = { mid: res.data.mid || "", uname: res.data.uname || "" };
        await this.saveSettings();
        return this.settings.biliUser;
      }
      // 接口明确说没登录（SESSDATA 过期/被踢下线）：清掉过期 Cookie，UI 与收藏接口不再误报已登录
      if (Number(res && res.code) === -101 || (res && res.data && res.data.isLogin === false)) {
        this.settings.biliCookies = {};
        this.settings.biliUser = null;
        await this.saveSettings();
      }
    } catch (e) { console.debug("[vns] 获取 B站用户失败", e); }
    return null;
  },

  async clearBiliLogin() {
    const cookies = this.settings.biliCookies || {};
    try {
      for (const session of this.electronSessions()) {
        for (const name of Object.keys(cookies)) {
          try { await session.cookies.remove("https://www.bilibili.com/", name); } catch (e) { /* ignore */ }
        }
      }
    } catch (e) { /* ignore */ }
    this.settings.biliCookies = {};
    this.settings.biliUser = null;
    await this.saveSettings();
  },

  async requestJson(url, headers) {
    await hostThrottle(url);   // 同一主机最小间隔 350ms，批量时不会把接口打成刷子
    const res = await requestUrlTimeout({ url, method: "GET", throw: false, headers: headers || {} }, 25000);
    const text = res.text || (res.json ? JSON.stringify(res.json) : "");
    if (res.status >= 400) throw new Error(`HTTP ${res.status} @ ${url.slice(0, 80)}: ${String(text).slice(0, 160)}`);
    try {
      return res.json || JSON.parse(text || "{}");
    } catch (e) {
      throw new Error(`返回不是 JSON @ ${url.slice(0, 80)}: ${String(text).slice(0, 160)}`);
    }
  },

  /** 取网页用的真实浏览器 UA：原来带 "Obsidian" 会被知乎/CSDN/掘金等直接判成非浏览器 */
  async cookiesFor(url) {
    try {
      const pairs = [];
      const seen = new Set();
      const add = (name, value) => {
        const n = String(name || "").trim();
        if (!n || seen.has(n)) return;
        seen.add(n);
        pairs.push(`${n}=${value == null ? "" : value}`);
      };
      // 浏览器扩展确认过的 Cookie 优先（覆盖插件内置 web 分区里可能过期的同名项）
      const extHeader = vnsExtExtensionCookieHeaderForUrl(this.settings, url);
      for (const part of String(extHeader || "").split("; ")) {
        const i = part.indexOf("=");
        if (i > 0) add(part.slice(0, i), part.slice(i + 1));
      }
      const electron = require("electron");
      const remote = electron.remote;
      const fromPart = (remote && remote.session && remote.session.fromPartition)
        ? remote.session.fromPartition(WEB_PARTITION)
        : null;
      let list = [];
      if (fromPart && fromPart.cookies) {
        // 只读插件自己的 persist:vns-web 分区，不碰 Obsidian 默认会话 / 其他插件留下的 Cookie
        list = await raceTimeout(fromPart.cookies.get({ url }), 1500, []);
      }
      for (const c of list || []) add(c.name, c.value);
      return pairs.join("; ");
    } catch (e) { return ""; }
  },

  /**
   * 抓网页 HTML：带真实浏览器 UA、Accept 系列与目标站点 cookie。
   * 仍然拿不到正文时由调用方退回 fetchHtmlViaWebview（走带登录态的 webview）。
   */
  async requestHtml(url) {
    const cookie = await this.cookiesFor(url);
    const res = await raceTimeout(requestUrl({
      url, method: "GET", throw: false,
      headers: {
        "User-Agent": BROWSER_UA,
        Referer: url,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Cache-Control": "no-cache",
        ...(cookie ? { Cookie: cookie } : {}),
      },
    }), 20000, null);
    if (!res) throw new Error("网页请求超时（20s）");
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    return res.text || "";
  },

  /**
   * 用隐藏 webview 渲染一次网页再取 outerHTML。
   * 走 persist:vns-web 分区，所以阅读视图里登录过的站点这里直接带上登录态；
   * JS 渲染的正文、Cloudflare 挑战也都在这一步自然解决。
   */
  async fetchHtmlViaWebview(url, timeoutMs) {
    if (typeof document === "undefined") throw new Error("当前环境不能渲染网页");
    const budget = Math.max(6000, Number(timeoutMs) || 12000);
    // 关键：executeJavaScript 在 webview 还没接上 guest page 时可能**永不 settle**。
    // 所以每次调用都要单独限时，并且整体超时用独立的定时器，不能串在 await 链上。
    const withTimeout = (p, ms) => Promise.race([
      p,
      new Promise((resolve) => setTimeout(() => resolve(null), ms)),
    ]);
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
    try {
      await new Promise((resolve) => {
        let last = -1;
        let same = 0;
        let finished = false;
        let hardStop = null;
        const done = () => {
          if (finished) return;
          finished = true;
          if (hardStop) clearTimeout(hardStop);
          resolve();
        };
        hardStop = setTimeout(done, budget);   // 硬兜底，和任何一次调用是否返回无关
        const tick = async () => {
          if (finished) return;
          const len = await withTimeout(
            wv.executeJavaScript("document.body ? document.body.innerText.length : -1").catch(() => -1),
            1500,
          );
          if (finished) return;
          if (typeof len === "number" && len > 200) {
            if (len === last) same += 1; else same = 0;
            last = len;
            if (same >= 2) { done(); return; }
          }
          setTimeout(tick, 350);
        };
        setTimeout(tick, 500);
        try { wv.setAttribute("src", url); } catch (e) { done(); }
      });
      const html = await withTimeout(
        wv.executeJavaScript("document.documentElement ? document.documentElement.outerHTML : ''").catch(() => ""),
        3000,
      );
      return typeof html === "string" ? html : "";
    } finally {
      try { wv.remove(); } catch (e) { /* ignore */ }
      try { box.remove(); } catch (e) { /* ignore */ }
    }
  },

  async fetchMeta(link) {
    const meta = { title: link.url, author: "", published: "", duration: 0, description: "", extra: "" };
    try {
      if (link.kind === "bilibili") {
        const j = await this.requestJson(`https://api.bilibili.com/x/web-interface/view?${biliIdQuery(link.id)}`, this.biliHeaders());
        const d = j.data || {};
        meta.title = d.title || meta.title;
        meta.author = (d.owner && d.owner.name) || "";
        meta.duration = d.duration || 0;
        meta.published = d.pubdate ? new Date(d.pubdate * 1000).toISOString().slice(0, 10) : "";
        meta.description = d.desc || "";
        meta.biliEpisodes = biliEpisodes(d, link.id);
        meta.course = biliCourse(d, d.pages?.find((part) => Number(part.page) === (link.page || 1)));
        if (link.page > 1 && d.pages && d.pages[link.page - 1]) {
          meta.extra = d.pages[link.page - 1].part || "";
        }
        if (d.pages && d.pages.length > 1) {
          meta.pages = d.pages.map((p, i) => `${i + 1}. ${p.part || `P${i + 1}`}`);
        }
        if (d.stat) {
          meta.stats = `播放 ${d.stat.view || 0} ｜ 点赞 ${d.stat.like || 0} ｜ 弹幕 ${d.stat.danmaku || 0}`;
        }
        if (Array.isArray(d.tags) && d.tags.length) meta.tagList = d.tags;
        return meta;
      }
      if (link.kind === "youtube") {
        const j = await this.requestJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link.url)}`);
        meta.title = j.title || meta.title;
        meta.author = j.author_name || "";
        return meta;
      }
      if (link.kind === "tiktok") {
        try {
          const j = await this.requestJson(`https://www.tiktok.com/oembed?url=${encodeURIComponent(link.url)}`);
          meta.title = j.title || meta.title;
          meta.author = j.author_name || "";
        } catch (e) { /* oEmbed 不通不影响后续 yt-dlp 转录 */ }
        return meta;
      }
      if (link.kind === "douyin") return await this.douyinMeta(link, true);
      if (link.kind === "netdisk") {
        // 网盘分享页是 JS 文件列表：抓 HTML 只有「请输入提取码」空壳，别浪费一次请求，
        // 标题用站点名占位，真正的分享名由内嵌浏览器加载后回填（见 installNetdiskAssist）
        meta.title = `${netdiskSite(link.url)}分享`;
        if (link.pwd) meta.extra = `提取码：${link.pwd}`;
        return meta;
      }
      if (link.kind === "weixin" || link.kind === "web" || link.kind === "short") {
        let html = await this.requestHtml(link.url);
        // 拿到的像登录墙 / 纯 JS 渲染的空壳：改用带登录态的 webview 再渲染一次
        if (looksLikeLoginWall(html)) {
          try {
            const viaWv = await this.fetchHtmlViaWebview(link.url);
            if (viaWv && !looksLikeLoginWall(viaWv)) {
              html = viaWv;
              meta.fetchedVia = "webview";
            } else if (viaWv) {
              html = viaWv;
              meta.walled = true;
            }
          } catch (e) {
            meta.fetchError = (e && e.message) || String(e);
          }
        }
        if (!meta.fetchedVia && looksLikeLoginWall(html)) meta.walled = true;
        const pick = (re) => { const m = html.match(re); return m ? decodeEnt(m[1]).trim() : ""; };
        meta.title = pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) ||
          pick(/<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)/i) ||
          pick(/<title[^>]*>([\s\S]*?)<\/title>/i) || meta.title;
        const amF = extractArticleMeta(html);
        if (amF.title) meta.title = amF.title;
        meta.author = amF.author || pick(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i);
        if (amF.published) meta.published = String(amF.published).slice(0, 10);
        meta.description = pick(/<meta[^>]+(?:property|name)=["'](?:og:)?description["'][^>]+content=["']([^"']+)/i);
        meta.html = html;
        const code = html.match(/(?:提取码|密码|pwd|password)\s*[:：=]?\s*([0-9a-zA-Z]{4})/i);
        if (code) meta.extra = `提取码：${code[1]}`;
      }
    } catch (e) {
      meta.error = e.message;
    }
    return meta;
  },

  /**
   * B 站分集列表（分 P / 合集）：一集 = 一个 cid。
   * 30 分钟内复用内存结果：切集、切回上一集都不必重新请求。
   */
  async biliPageList(link) {
    const bvid = link && link.id;
    if (!bvid) return [];
    const cache = this._biliPages || (this._biliPages = new Map());
    const hit = cache.get(bvid);
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.list;
    try {
      const j = await this.requestJson(`https://api.bilibili.com/x/player/pagelist?${biliIdQuery(bvid)}`, this.biliHeaders());
      const list = (j && j.code === 0 && Array.isArray(j.data) ? j.data : [])
        .map((p) => ({
          page: Math.max(1, Number(p.page) || 1),
          cid: String(p.cid || ""),
          part: String(p.part || "").trim(),
          duration: Number(p.duration) || 0,
        }))
        .filter((p) => p.cid);
      cache.set(bvid, { at: Date.now(), list });
      if (link) {
        link.pages = list;
        const cur = list.find((p) => p.page === (Math.max(1, Number(link.page) || 1)));
        if (cur && cur.part) link.partTitle = cur.part;
      }
      return list;
    } catch (e) {
      console.debug("[vns] 分集列表获取失败", e && e.message);
      return [];
    }
  }
};
