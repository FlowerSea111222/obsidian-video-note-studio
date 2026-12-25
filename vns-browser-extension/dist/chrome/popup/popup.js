(() => {
  // src/lib/browser.js
  var root = typeof globalThis !== "undefined" ? globalThis : self;
  var api = root.browser ?? root.chrome;
  var isFirefox = !!(root.browser && !root.chrome);
  var runtimeId = api?.runtime?.id || "unknown";
  async function openOptionsPage(query = "") {
    const url = api.runtime.getURL(`options/options.html${query ? `?${query}` : ""}`);
    try {
      await api.tabs.create({ url });
    } catch {
      if (api.runtime.openOptionsPage) await api.runtime.openOptionsPage();
    }
  }
  async function getActiveTab() {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    return tabs && tabs[0] ? tabs[0] : null;
  }
  async function getTab(tabId) {
    if (tabId == null) return null;
    try {
      return await api.tabs.get(Number(tabId));
    } catch {
      return null;
    }
  }
  function isRestrictedUrl(url) {
    const u = String(url || "");
    return !u || /^(chrome|edge|about|brave|opera|vivaldi|view-source|moz-extension|chrome-extension|devtools|file):/i.test(u) || /^https?:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|addons\.mozilla\.org)/i.test(u);
  }

  // src/lib/sites.js
  var MULTI_PART_SUFFIXES = /* @__PURE__ */ new Set([
    "com.cn",
    "net.cn",
    "org.cn",
    "gov.cn",
    "edu.cn",
    "ac.cn",
    "com.hk",
    "com.tw",
    "com.mo",
    "co.uk",
    "org.uk",
    "ac.uk",
    "co.jp",
    "ne.jp",
    "or.jp",
    "com.au",
    "net.au",
    "org.au",
    "com.sg",
    "com.my",
    "co.kr",
    "com.br",
    "com.mx"
  ]);
  var SITE_PROFILES = [
    {
      id: "youtube",
      label: "YouTube",
      short: "YT",
      accent: "#ff0033",
      hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
      cookieDomains: ["youtube.com", "google.com"],
      loginNames: [
        "SID",
        "HSID",
        "SSID",
        "APISID",
        "SAPISID",
        "LOGIN_INFO",
        "__Secure-1PSID",
        "__Secure-3PSID",
        "__Secure-1PAPISID",
        "__Secure-3PAPISID",
        "__Secure-1PSIDTS",
        "__Secure-3PSIDTS",
        "__Secure-1PSIDCC",
        "__Secure-3PSIDCC",
        "SIDCC",
        "OSID",
        "__Secure-OSID",
        "__Secure-1PSIDRTS",
        "__Secure-3PSIDRTS"
      ],
      templates: ["video"],
      note: "YouTube \u767B\u5F55\u6001\u901A\u5E38\u540C\u65F6\u5B58\u5728 youtube.com \u4E0E google.com \u4E24\u4E2A\u57DF\u3002"
    },
    {
      id: "bilibili",
      label: "\u54D4\u54E9\u54D4\u54E9",
      short: "B\u7AD9",
      accent: "#00aeec",
      hosts: ["bilibili.com", "b23.tv"],
      cookieDomains: ["bilibili.com"],
      loginNames: [
        "SESSDATA",
        "bili_jct",
        "DedeUserID",
        "DedeUserID__ckMd5",
        "sid",
        "buvid3",
        "buvid4",
        "b_nut",
        "CURRENT_FNVAL",
        "rpdid",
        "b_lsid",
        "_uuid",
        "buvid_fp",
        "buvid_fp_plain",
        "fingerprint3",
        "fingerprint4",
        "CURRENT_QUALITY"
      ],
      templates: ["video"],
      note: "SESSDATA / bili_jct / DedeUserID \u662F B\u7AD9\u767B\u5F55\u7684\u6838\u5FC3 Cookie\u3002"
    },
    {
      id: "douyin",
      label: "\u6296\u97F3",
      short: "\u6296",
      accent: "#fe2c55",
      hosts: ["douyin.com", "iesdouyin.com"],
      cookieDomains: ["douyin.com", "iesdouyin.com"],
      loginNames: [
        "sessionid",
        "sessionid_ss",
        "sid_tt",
        "sid_guard",
        "uid_tt",
        "uid_tt_ss",
        "passport_csrf_token",
        "passport_csrf_token_default",
        "ttwid",
        "odin_tt",
        "s_v_web_id",
        "msToken",
        "__ac_nonce",
        "__ac_signature",
        "tt_scid",
        "tt_anti_crawler",
        "multi_sids",
        "passport_auth_status",
        "passport_auth_status_ss"
      ],
      templates: ["video", "social"],
      note: "\u6296\u97F3\u7F51\u9875\u7248\u767B\u5F55\u4E3B\u8981\u770B sessionid / sessionid_ss / sid_tt / ttwid\u3002"
    },
    {
      id: "tiktok",
      label: "TikTok",
      short: "TT",
      accent: "#25f4ee",
      hosts: ["tiktok.com"],
      cookieDomains: ["tiktok.com"],
      loginNames: [
        "sessionid",
        "sessionid_ss",
        "sid_tt",
        "sid_guard",
        "uid_tt",
        "uid_tt_ss",
        "tt_chain_token",
        "ttwid",
        "msToken",
        "passport_csrf_token",
        "passport_csrf_token_default",
        "s_v_web_id",
        "odin_tt",
        "multi_sids",
        "passport_auth_status",
        "passport_auth_status_ss",
        "cmpl_token",
        "tt_webid",
        "tt_webid_v2",
        "webid"
      ],
      templates: ["video", "social"],
      note: "TikTok \u767B\u5F55\u4E3B\u8981\u770B sessionid / sessionid_ss / sid_tt\u3002"
    },
    {
      id: "zhihu",
      label: "\u77E5\u4E4E",
      short: "\u77E5",
      accent: "#0066ff",
      hosts: ["zhihu.com"],
      cookieDomains: ["zhihu.com"],
      loginNames: [
        "z_c0",
        "d_c0",
        "_xsrf",
        "__zse_ck",
        "BEC",
        "KLBRSID",
        "tfstk",
        "captcha_session_v2",
        "q_c1",
        "l_c0",
        "n_c0",
        "unlock_ticket"
      ],
      templates: ["article", "social"],
      note: "z_c0 \u662F\u77E5\u4E4E\u767B\u5F55\u6001\u7684\u6838\u5FC3 Cookie\u3002"
    },
    {
      id: "baidu",
      label: "\u767E\u5EA6\u7F51\u76D8",
      short: "\u76D8",
      accent: "#2932e1",
      hosts: ["pan.baidu.com", "yun.baidu.com", "baidu.com"],
      cookieDomains: ["baidu.com", "baidupcs.com"],
      loginNames: [
        "BDUSS",
        "BDUSS_BFESS",
        "BDUSS_ZT",
        "STOKEN",
        "STOKEN_BFESS",
        "PANWEB",
        "PCSESSID",
        "PANPSC",
        "BAIDUID",
        "BAIDUID_BFESS",
        "ndut",
        "H_PS_PSSID",
        "BIDUPSID",
        "PSTM",
        "ZFY"
      ],
      templates: ["article"],
      note: "\u767E\u5EA6\u7F51\u76D8\u767B\u5F55\u4E3B\u8981\u770B BDUSS / STOKEN / PANWEB / PCSESSID\u3002"
    },
    {
      id: "weixin",
      label: "\u5FAE\u4FE1\u516C\u4F17\u53F7",
      short: "\u5FAE",
      accent: "#07c160",
      hosts: ["mp.weixin.qq.com", "weixin.qq.com"],
      cookieDomains: ["weixin.qq.com", "mp.weixin.qq.com"],
      loginNames: [
        "slave_sid",
        "slave_user",
        "data_ticket",
        "bizuin",
        "rand_info",
        "pass_ticket",
        "wap_sid2",
        "appmsg_token",
        "rewardsn",
        "wxtokenkey",
        "wxuin",
        "key",
        "uin",
        "uuid",
        "ticket",
        "cert"
      ],
      templates: ["article"],
      note: "\u516C\u4F17\u53F7\u540E\u53F0\u767B\u5F55\u6001\u4E3B\u8981\u770B slave_sid / slave_user / data_ticket\u3002"
    },
    {
      id: "weibo",
      label: "\u5FAE\u535A",
      short: "\u535A",
      accent: "#e6162d",
      hosts: ["weibo.com", "weibo.cn"],
      cookieDomains: ["weibo.com", "weibo.cn"],
      loginNames: [
        "SUB",
        "SUBP",
        "SSOLoginState",
        "ALF",
        "WBPSESS",
        "XSRF-TOKEN",
        "SINAGLOBAL",
        "ULV",
        "UOR",
        "_s_tentry",
        "login_sid_t"
      ],
      templates: ["social"],
      note: "\u5FAE\u535A\u767B\u5F55\u4E3B\u8981\u770B SUB / SUBP\u3002"
    },
    {
      id: "xiaohongshu",
      label: "\u5C0F\u7EA2\u4E66",
      short: "\u7EA2",
      accent: "#ff2442",
      hosts: ["xiaohongshu.com", "xhslink.com"],
      cookieDomains: ["xiaohongshu.com"],
      loginNames: [
        "web_session",
        "a1",
        "webId",
        "gid",
        "xsecappid",
        "customerClientId",
        "websectiga",
        "sec_poison_id",
        "abRequestId"
      ],
      templates: ["social"],
      note: "\u5C0F\u7EA2\u4E66\u767B\u5F55\u4E3B\u8981\u770B web_session / a1 / webId\u3002"
    },
    {
      id: "x",
      label: "X / Twitter",
      short: "X",
      accent: "#111111",
      hosts: ["x.com", "twitter.com"],
      cookieDomains: ["x.com", "twitter.com"],
      loginNames: ["auth_token", "ct0", "twid", "guest_id", "guest_id_ads", "guest_id_marketing", "personalization_id", "kdt", "lang"],
      templates: ["social"],
      note: "X \u767B\u5F55\u4E3B\u8981\u770B auth_token / ct0 / twid\u3002"
    }
  ];
  function normalizeHost(hostname) {
    return String(hostname || "").trim().toLowerCase().replace(/\.$/, "").replace(/^\./, "");
  }
  function hostMatches(hostname, suffix) {
    const h = normalizeHost(hostname);
    const s = normalizeHost(suffix);
    return h === s || h.endsWith(`.${s}`);
  }
  function registrableDomain(hostname) {
    const host = normalizeHost(hostname);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host === "localhost" || host.includes(":")) return host;
    const parts = host.split(".").filter(Boolean);
    if (parts.length <= 2) return parts.join(".");
    const last2 = parts.slice(-2).join(".");
    const last3 = parts.slice(-3).join(".");
    return MULTI_PART_SUFFIXES.has(last2) ? last3 : last2;
  }
  function siteForHostname(hostname) {
    const host = normalizeHost(hostname);
    for (const site of SITE_PROFILES) {
      if (site.hosts.some((h) => hostMatches(host, h))) return site;
    }
    return null;
  }
  function siteForUrl(url) {
    try {
      const u = new URL(url);
      const known = siteForHostname(u.hostname);
      if (known) return known;
      const host = normalizeHost(u.hostname);
      const domain = registrableDomain(host);
      return {
        id: "generic",
        label: host,
        short: host.slice(0, 2).toUpperCase(),
        accent: "#64748b",
        hosts: [host],
        cookieDomains: [domain],
        loginNames: [],
        templates: ["article"],
        generic: true,
        hostname: host,
        note: "\u8FD9\u662F\u901A\u7528\u7F51\u7AD9\uFF1A\u9ED8\u8BA4\u6309 Cookie \u540D\u79F0\uFF08session / token / sid / auth \u7B49\uFF09\u5224\u65AD\u767B\u5F55\u76F8\u5173\u9879\u3002"
      };
    } catch {
      return null;
    }
  }
  function permissionOriginsFor(site, url) {
    let scheme = "https";
    try {
      const p = new URL(url).protocol;
      if (p === "http:" || p === "https:") scheme = p.slice(0, -1);
    } catch {
    }
    const domains = /* @__PURE__ */ new Set();
    if (site && Array.isArray(site.cookieDomains)) {
      for (const d of site.cookieDomains) domains.add(normalizeHost(d));
    }
    if (site && site.generic) {
      try {
        const host = normalizeHost(new URL(url).hostname);
        const base = registrableDomain(host);
        domains.add(host);
        domains.add(base);
      } catch {
      }
    }
    const origins = /* @__PURE__ */ new Set();
    for (const d of domains) {
      if (!d) continue;
      origins.add(`${scheme}://${d}/*`);
      if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(d) && d !== "localhost" && !d.includes(":")) {
        origins.add(`${scheme}://*.${d}/*`);
      }
    }
    return [...origins];
  }
  function cookieDomainsFor(site, url) {
    const out = /* @__PURE__ */ new Set();
    if (site && Array.isArray(site.cookieDomains)) {
      for (const d of site.cookieDomains) out.add(normalizeHost(d));
    }
    if (site && site.generic) {
      try {
        const host = normalizeHost(new URL(url).hostname);
        out.add(host);
        out.add(registrableDomain(host));
      } catch {
      }
    }
    return [...out].filter(Boolean);
  }
  function cookieDomainMatches(hostname, cookieDomain) {
    const host = normalizeHost(hostname);
    const domain = normalizeHost(cookieDomain);
    if (!host || !domain) return false;
    return host === domain || host.endsWith(`.${domain}`);
  }
  function isLoginCookieName(name, site) {
    const n = String(name || "");
    if (site && Array.isArray(site.loginNames) && site.loginNames.includes(n)) return true;
    return /(session|sess|sid|token|auth|login|passport|csrf|xsrf|uid_tt|bduss|stoken|sessdata|bili_jct|dedeuserid|z_c0|web_session|auth_token|ct0|twid|subp?$|alf$|slave_sid|data_ticket|pass_ticket)/i.test(n);
  }
  function siteDisplayLabel(site) {
    if (!site) return "\u672A\u77E5\u7F51\u7AD9";
    if (site.generic) return site.hostname || site.label || "\u5F53\u524D\u7F51\u7AD9";
    return site.label;
  }

  // src/lib/cookies.js
  var MAX_COOKIES = 600;
  var MAX_COOKIE_VALUE = 16384;
  var CORE_LOGIN_COOKIES = {
    youtube: [
      "SID",
      "HSID",
      "SSID",
      "APISID",
      "SAPISID",
      "LOGIN_INFO",
      "__Secure-1PSID",
      "__Secure-3PSID",
      "__Secure-1PAPISID",
      "__Secure-3PAPISID",
      "__Secure-1PSIDTS",
      "__Secure-3PSIDTS"
    ],
    bilibili: ["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "buvid3", "b_nut"],
    douyin: [
      "sessionid",
      "sessionid_ss",
      "sid_tt",
      "sid_guard",
      "uid_tt",
      "uid_tt_ss",
      "ttwid",
      "odin_tt",
      "passport_csrf_token",
      "passport_csrf_token_default"
    ],
    tiktok: [
      "sessionid",
      "sessionid_ss",
      "sid_tt",
      "sid_guard",
      "uid_tt",
      "uid_tt_ss",
      "ttwid",
      "tt_chain_token",
      "passport_csrf_token",
      "passport_csrf_token_default"
    ],
    zhihu: ["z_c0", "_xsrf", "d_c0", "__zse_ck"],
    baidu: ["BDUSS", "BDUSS_BFESS", "STOKEN", "STOKEN_BFESS", "PANWEB", "PCSESSID", "PANPSC", "BAIDUID", "BAIDUID_BFESS"],
    weixin: ["slave_sid", "slave_user", "data_ticket", "bizuin", "pass_ticket", "wap_sid2"],
    weibo: ["SUB", "SUBP", "SSOLoginState", "ALF", "WBPSESS"],
    xiaohongshu: ["web_session", "a1", "webId", "gid"],
    x: ["auth_token", "ct0", "twid"]
  };
  function coreLoginNames(site) {
    if (!site) return [];
    const list = CORE_LOGIN_COOKIES[site.id];
    return Array.isArray(list) ? list : [];
  }
  var NOISE_COOKIE_RE = /^(?:_ga|_ga_.+|_gid|_gat.*|_gcl_.+|_gac_.+|__utm.+|utm_.+|_fbp|_fbc|_uetsid|_uetvid|_tt_enable_cookie|_ttp|_pin_unauth|_pinterest_.+|_hj.+|_clck|_clsk|_dd_s|_ym_.+|ym_.+|ym_uid|yandexuid|_yasc|_sp_id\..+|_scid|_sctr|_an_uid|ab_sr|amplitude_id.*|mp_.*_mixpanel|sensorsdata.*|sa_ua|sajssdk.*|_qca|_qcl|_qcm|_qcs|hilbert_.+)/i;
  function isNoiseCookieName(name) {
    const n = String(name || "");
    return NOISE_COOKIE_RE.test(n);
  }
  function isUsefulLoginCookie(name, site) {
    if (isNoiseCookieName(name)) return false;
    if (site && site.generic) return isLoginCookieName(name, site);
    const core = coreLoginNames(site);
    if (core.length) return core.includes(String(name || ""));
    return isLoginCookieName(name, site);
  }
  function detectLoginState(cookies, site) {
    const names = new Set((cookies || []).map((c) => String(c.name || "")));
    let keyNames = [];
    if (site && !site.generic) keyNames = coreLoginNames(site).slice();
    if (!keyNames.length) keyNames = (site && Array.isArray(site.loginNames) ? site.loginNames : []).slice();
    const matched = [];
    const missing = [];
    for (const name of keyNames) {
      if (names.has(name)) matched.push(name);
      else missing.push(name);
    }
    let loggedIn;
    if (keyNames.length) {
      loggedIn = matched.length > 0;
    } else {
      loggedIn = (cookies || []).some((c) => isLoginCookieName(c.name, site));
    }
    return { loggedIn, matched, missing, keyNames };
  }
  async function requestSitePermissions(site, url) {
    const origins = permissionOriginsFor(site, url);
    if (!origins.length) return { granted: false, origins: [] };
    const granted = await api.permissions.request({ origins });
    return { granted: !!granted, origins };
  }
  async function resolveCookieStoreId(tabId) {
    if (tabId == null || !api?.cookies?.getAllCookieStores) return void 0;
    try {
      const stores = await api.cookies.getAllCookieStores();
      const hit = (stores || []).find((s) => Array.isArray(s.tabIds) && s.tabIds.includes(tabId));
      return hit && hit.id ? hit.id : void 0;
    } catch {
      return void 0;
    }
  }
  function cleanCookie(c) {
    const value = String(c.value == null ? "" : c.value);
    return {
      name: String(c.name || ""),
      value: value.length > MAX_COOKIE_VALUE ? value.slice(0, MAX_COOKIE_VALUE) : value,
      domain: String(c.domain || ""),
      path: String(c.path || "/"),
      secure: !!c.secure,
      httpOnly: !!c.httpOnly,
      sameSite: c.sameSite || "unspecified",
      session: !!c.session,
      expirationDate: typeof c.expirationDate === "number" ? c.expirationDate : null,
      hostOnly: !!c.hostOnly
    };
  }
  function dedupeCookies(list) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const raw of list || []) {
      if (!raw || !raw.name) continue;
      const c = cleanCookie(raw);
      const key = `${c.name}\0${c.domain}\0${c.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
    return out;
  }
  function sortCookies(list, site) {
    const rankOf = (name) => {
      const names = coreLoginNames(site).length ? coreLoginNames(site) : site && Array.isArray(site.loginNames) ? site.loginNames : [];
      const idx = names.indexOf(name);
      return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
    };
    return [...list || []].sort((a, b) => {
      const la = isUsefulLoginCookie(a.name, site) ? 0 : 1;
      const lb = isUsefulLoginCookie(b.name, site) ? 0 : 1;
      if (la !== lb) return la - lb;
      if (la === 0) {
        const ra = rankOf(a.name);
        const rb = rankOf(b.name);
        if (ra !== rb) return ra - rb;
      }
      const da = String(a.domain || "").localeCompare(String(b.domain || ""));
      if (da !== 0) return da;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
  }
  async function readSiteCookies(site, url, options = {}) {
    const domains = cookieDomainsFor(site, url);
    const storeId = options && options.storeId ? String(options.storeId) : "";
    const all = [];
    for (const domain of domains) {
      let list = [];
      try {
        const query = { domain };
        if (storeId) query.storeId = storeId;
        list = await api.cookies.getAll(query);
      } catch (e) {
        if (!/permission|denied|access/i.test(String(e && e.message))) throw e;
      }
      for (const c of list || []) all.push(c);
    }
    const dedupedAll = dedupeCookies(all).filter((c) => c.name && c.value !== void 0);
    const noise = dedupedAll.filter((c) => isNoiseCookieName(c.name));
    const deduped = dedupedAll.filter((c) => !isNoiseCookieName(c.name));
    const hostSet = new Set(domains);
    const scoped = deduped.filter((c) => {
      const d = c.domain.replace(/^\./, "");
      return [...hostSet].some((h) => cookieDomainMatches(h, d) || cookieDomainMatches(d, h));
    });
    const sorted = sortCookies(scoped, site).slice(0, MAX_COOKIES);
    const useful = sorted.filter((c) => isUsefulLoginCookie(c.name, site));
    return {
      cookies: sorted,
      usefulCookies: useful,
      usefulCount: useful.length,
      domains,
      total: sorted.length,
      loginCount: useful.length,
      noiseCount: noise.length,
      loginState: detectLoginState(sorted, site)
    };
  }
  function defaultSelectedKeys(cookies, site, preferLoginOnly = true) {
    const keys = /* @__PURE__ */ new Set();
    const list = (cookies || []).filter((c) => !isNoiseCookieName(c.name));
    const login = list.filter((c) => isUsefulLoginCookie(c.name, site));
    const generic = site && site.generic ? list.filter((c) => isLoginCookieName(c.name, site)) : [];
    const chosen = preferLoginOnly && login.length ? login : preferLoginOnly && generic.length ? generic : list;
    for (const c of chosen) keys.add(cookieKey(c));
    return keys;
  }
  function cookieKey(c) {
    return `${c.name}\0${c.domain}\0${c.path}`;
  }
  function selectedCookies(cookies, selectedKeys) {
    return cookies.filter((c) => selectedKeys.has(cookieKey(c)));
  }
  function toCookieHeader(cookies) {
    const seen = /* @__PURE__ */ new Set();
    const pairs = [];
    for (const c of cookies || []) {
      const n = String(c.name || "").trim();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      pairs.push(`${n}=${c.value == null ? "" : c.value}`);
    }
    return pairs.join("; ");
  }
  function cookieSummary(cookies, site = null) {
    const domains = /* @__PURE__ */ new Set();
    let login = 0;
    let httpOnly = 0;
    let secure = 0;
    let session = 0;
    for (const c of cookies || []) {
      if (c.domain) domains.add(c.domain.replace(/^\./, ""));
      if (isUsefulLoginCookie(c.name, site)) login += 1;
      if (c.httpOnly) httpOnly += 1;
      if (c.secure) secure += 1;
      if (c.session) session += 1;
    }
    return { total: (cookies || []).length, domains: domains.size, login, httpOnly, secure, session };
  }
  function groupCookiesByDomain(cookies) {
    const map = /* @__PURE__ */ new Map();
    for (const c of cookies || []) {
      const d = c.domain.replace(/^\./, "") || "(unknown)";
      if (!map.has(d)) map.set(d, []);
      map.get(d).push(c);
    }
    return [...map.entries()].map(([domain, list]) => ({ domain, cookies: list }));
  }
  function formatExpiry(c) {
    if (c.session || !c.expirationDate) return "\u4F1A\u8BDD\u7ED3\u675F";
    const d = new Date(c.expirationDate * 1e3);
    if (Number.isNaN(d.getTime())) return "\u672A\u77E5";
    return d.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
  }

  // src/lib/settings.js
  var STORAGE_KEYS = {
    settings: "vns.settings",
    draftPrefix: "vns.draft.",
    pendingPrefix: "vns.pending."
  };
  var DEFAULT_SETTINGS = {
    schema: 1,
    // Bridge connection (token is obtained from the Obsidian plugin pairing code)
    bridgeToken: "",
    bridgePort: 0,
    bridgeConnectedAt: 0,
    bridgeClientId: "",
    // Clipping
    defaultTemplateId: "",
    defaultFolder: "Clippings",
    saveMode: "create",
    // create | overwrite | append
    openAfterSave: true,
    includeHighlights: true,
    downloadImages: false,
    // Cookie capture UI
    preferLoginCookies: true,
    lastCookieCapture: null,
    // { siteId, siteLabel, names: string[], at } — metadata only
    // Custom templates
    customTemplates: [],
    // Recent clips metadata
    recentClips: [],
    onboardingSeen: false
  };
  async function getSettings() {
    const raw = await api.storage.local.get(STORAGE_KEYS.settings);
    const stored = raw && raw[STORAGE_KEYS.settings] ? raw[STORAGE_KEYS.settings] : {};
    return { ...DEFAULT_SETTINGS, ...stored };
  }
  async function saveSettings(patch) {
    const current = await getSettings();
    const next = { ...current, ...patch };
    await api.storage.local.set({ [STORAGE_KEYS.settings]: next });
    return next;
  }

  // src/lib/bridge.js
  var BRIDGE_PROTOCOL = 1;
  var BRIDGE_APP_ID = "video-note-studio";
  var BRIDGE_PORTS = Array.from({ length: 10 }, (_, i) => 27125 + i);
  var BRIDGE_PORT_OVERRIDE = 0;
  var BridgeError = class extends Error {
    constructor(message, code = "BRIDGE_ERROR", details = null) {
      super(message);
      this.name = "BridgeError";
      this.code = code;
      this.details = details;
    }
  };
  async function fetchJson(port, path, { method = "GET", token = "", body = null, timeout = 6e3 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const headers = { Accept: "application/json" };
      if (body != null) headers["Content-Type"] = "application/json";
      if (token) headers.Authorization = `Bearer ${token}`;
      let res;
      try {
        res = await fetch(`http://127.0.0.1:${port}${path}`, {
          method,
          headers,
          body: body != null ? JSON.stringify(body) : void 0,
          signal: controller.signal,
          cache: "no-store",
          credentials: "omit"
        });
      } catch (e) {
        if (e && e.name === "AbortError") throw new BridgeError("\u672C\u673A\u63D2\u4EF6\u6CA1\u6709\u54CD\u5E94\uFF08\u8D85\u65F6\uFF09", "TIMEOUT");
        throw new BridgeError("\u65E0\u6CD5\u8FDE\u63A5\u672C\u673A Video Note Studio \u63D2\u4EF6", "UNREACHABLE");
      }
      let data = null;
      const text = await res.text();
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        const code = data && data.code ? data.code : res.status === 401 ? "UNAUTHORIZED" : `HTTP_${res.status}`;
        const msg = data && data.error ? data.error : res.status === 401 ? "\u914D\u5BF9\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u8F93\u5165\u914D\u5BF9\u7801" : `\u63D2\u4EF6\u8FD4\u56DE\u9519\u8BEF\uFF08${res.status}\uFF09`;
        throw new BridgeError(msg, code, data);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }
  async function pingBridge(port, timeout = 900) {
    const data = await fetchJson(port, "/v1/ping", { timeout });
    if (!data || data.app !== BRIDGE_APP_ID || Number(data.protocol) !== BRIDGE_PROTOCOL) {
      throw new BridgeError("\u8BE5\u7AEF\u53E3\u4E0D\u662F Video Note Studio \u63D2\u4EF6", "NOT_VNS");
    }
    return data;
  }
  async function discoverBridge(preferredPort = 0, timeout = 900) {
    const ports = [];
    if (BRIDGE_PORT_OVERRIDE) {
      ports.push(BRIDGE_PORT_OVERRIDE);
      return await pingBridge(BRIDGE_PORT_OVERRIDE, timeout).then((info) => ({ port: BRIDGE_PORT_OVERRIDE, info }));
    }
    if (preferredPort) ports.push(Number(preferredPort));
    for (const p of BRIDGE_PORTS) if (!ports.includes(p)) ports.push(p);
    const attempts = ports.map((port) => pingBridge(port, timeout).then((info) => ({ port, info })));
    try {
      return await Promise.any(attempts);
    } catch {
      throw new BridgeError("\u6CA1\u6709\u53D1\u73B0\u672C\u673A Video Note Studio \u63D2\u4EF6\u3002\u8BF7\u786E\u8BA4 Obsidian \u6B63\u5728\u8FD0\u884C\uFF0C\u4E14\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u7684\u300C\u6D4F\u89C8\u5668\u6269\u5C55\u6865\u63A5\u300D\u5DF2\u5F00\u542F\u3002", "BRIDGE_NOT_FOUND");
    }
  }
  async function getBridgeStatus(settingsOverride = null) {
    const settings = settingsOverride || await getSettings();
    const preferredPort = 0;
    let bridge = null;
    try {
      bridge = await discoverBridge(preferredPort || settings.bridgePort || 0);
    } catch (e) {
      return { connected: false, paired: !!settings.bridgeToken, bridge: null, error: e.code || "BRIDGE_NOT_FOUND" };
    }
    if (!preferredPort) await saveSettings({ bridgePort: bridge.port });
    if (!settings.bridgeToken) {
      return { connected: false, paired: false, bridge: bridge.info, port: bridge.port };
    }
    try {
      const status = await fetchJson(bridge.port, "/v1/status", { token: settings.bridgeToken });
      return { connected: true, paired: true, bridge: bridge.info, port: bridge.port, status };
    } catch (e) {
      if (e.code === "UNAUTHORIZED") {
        return { connected: false, paired: false, bridge: bridge.info, port: bridge.port, error: "UNAUTHORIZED" };
      }
      return { connected: false, paired: !!settings.bridgeToken, bridge: bridge.info, port: bridge.port, error: e.code || "ERROR" };
    }
  }
  async function pairBridge(code) {
    const clean = String(code || "").trim();
    if (!clean) throw new BridgeError("\u8BF7\u8F93\u5165\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u7684\u914D\u5BF9\u7801", "EMPTY_CODE");
    const settings = await getSettings();
    const preferredPort = 0;
    let bridge = null;
    const candidatePort = preferredPort || Number(settings.bridgePort) || 0;
    if (candidatePort > 0) {
      try {
        bridge = { port: candidatePort, info: await pingBridge(candidatePort) };
      } catch {
        bridge = null;
      }
    }
    if (!bridge) bridge = await discoverBridge(0);
    let data;
    try {
      data = await fetchJson(bridge.port, "/v1/pair", {
        method: "POST",
        body: {
          code: clean,
          client: {
            name: "Video Note Studio \u6D4F\u89C8\u5668\u6269\u5C55",
            version: api.runtime.getManifest().version,
            id: api.runtime.id
          }
        }
      });
    } catch (e) {
      if (e.code === "NOT_VNS") {
        throw new BridgeError("\u53D1\u73B0\u7684\u672C\u673A\u7AEF\u53E3\u4E0D\u662F Video Note Studio \u63D2\u4EF6\uFF0C\u8BF7\u68C0\u67E5\u662F\u5426\u6709\u5176\u4ED6\u7A0B\u5E8F\u5360\u7528 27125-27134", "NOT_VNS");
      }
      if (e.code === "BAD_PAIRING_CODE") throw new BridgeError("\u914D\u5BF9\u7801\u4E0D\u6B63\u786E\uFF0C\u8BF7\u56DE\u5230\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u91CD\u65B0\u590D\u5236", "BAD_PAIRING_CODE");
      throw e;
    }
    if (!data || !data.token) throw new BridgeError("\u63D2\u4EF6\u6CA1\u6709\u8FD4\u56DE\u914D\u5BF9\u4EE4\u724C", "BAD_RESPONSE");
    await saveSettings({
      bridgeToken: data.token,
      bridgePort: preferredPort || bridge.port,
      bridgeConnectedAt: Date.now(),
      bridgeClientId: api.runtime.id
    });
    return { token: data.token, port: bridge.port, bridge: bridge.info, status: data.status || null };
  }
  async function authedRequest(path, options = {}) {
    const settings = await getSettings();
    const preferredPort = 0;
    if (!settings.bridgeToken) throw new BridgeError("\u8FD8\u6CA1\u6709\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6", "NOT_PAIRED");
    let port = preferredPort || Number(settings.bridgePort) || 0;
    try {
      if (!port) {
        const bridge = await discoverBridge(0);
        port = bridge.port;
        await saveSettings({ bridgePort: port });
      }
      return await fetchJson(port, path, { ...options, token: settings.bridgeToken });
    } catch (e) {
      if (e.code === "UNAUTHORIZED") {
        await saveSettings({ bridgeToken: "", bridgeConnectedAt: 0 });
        throw new BridgeError("\u914D\u5BF9\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u8F93\u5165\u914D\u5BF9\u7801", "UNAUTHORIZED");
      }
      if (e.code === "UNREACHABLE" || e.code === "TIMEOUT") {
        try {
          const bridge = await discoverBridge(0);
          if (bridge.port !== port) {
            await saveSettings({ bridgePort: bridge.port });
            return await fetchJson(bridge.port, path, { ...options, token: settings.bridgeToken });
          }
        } catch {
        }
      }
      throw e;
    }
  }
  async function sendCookies(site, cookies, pageUrl = "") {
    if (!Array.isArray(cookies) || !cookies.length) throw new BridgeError("\u6CA1\u6709\u9009\u4E2D\u4EFB\u4F55 Cookie", "EMPTY");
    let hostname = "";
    try {
      hostname = new URL(pageUrl).hostname;
    } catch {
    }
    return authedRequest("/v1/cookies", {
      method: "POST",
      body: {
        site: {
          id: site && site.id ? site.id : "generic",
          label: site && site.label ? site.label : hostname || "\u5F53\u524D\u7F51\u7AD9",
          hostname: site && site.hostname || hostname,
          generic: !!(site && site.generic)
        },
        url: pageUrl,
        cookies
      }
    });
  }
  async function openNote(path) {
    return authedRequest("/v1/open", { method: "POST", body: { path } });
  }

  // src/popup/popup.js
  var $ = (id) => document.getElementById(id);
  var state = {
    settings: null,
    tab: null,
    site: null,
    selection: "",
    view: "main",
    bridge: null,
    capture: null,
    loading: false,
    result: null
  };
  function toast(message, type = "ok") {
    const el = $("toast");
    el.textContent = message;
    el.className = `toast show${type === "error" ? " error" : ""}`;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      el.className = "toast";
    }, 2600);
  }
  function show(el, visible) {
    if (!el) return;
    el.classList.toggle("hidden", !visible);
  }
  function setPageError(message) {
    const box = $("pageError");
    if (!message) {
      show(box, false);
      return;
    }
    $("pageErrorText").textContent = message;
    show(box, true);
  }
  function setCookieError(message) {
    const box = $("cookieError");
    if (!message) {
      show(box, false);
      return;
    }
    $("cookieErrorText").textContent = message;
    show(box, true);
  }
  function setConnectionError(message) {
    const box = $("connectionError");
    if (!message) {
      show(box, false);
      return;
    }
    $("connectionErrorText").textContent = message;
    show(box, true);
  }
  function setClipBusy(busy) {
    $("clipBtn").disabled = busy;
    $("clipSelectionBtn").disabled = busy;
    if (busy) {
      $("clipBtn").textContent = "\u6B63\u5728\u63D0\u53D6\u9875\u9762\u2026";
    } else {
      $("clipBtn").textContent = "\u526A\u85CF\u4E3A\u7B14\u8BB0";
    }
  }
  async function renderBridge() {
    const pill = $("statusBtn");
    const text = $("statusText");
    text.textContent = "\u68C0\u6D4B\u4E2D";
    pill.className = "status-pill";
    let status;
    try {
      status = await getBridgeStatus(state.settings);
    } catch (e) {
      status = { connected: false, paired: false, bridge: null, error: e.code || "ERROR" };
    }
    state.bridge = status;
    if (status.connected) {
      text.textContent = "\u5DF2\u8FDE\u63A5";
      pill.className = "status-pill ok";
      pill.title = `\u5DF2\u8FDE\u63A5 Video Note Studio\uFF08\u7AEF\u53E3 ${status.port}${status.status && status.status.version ? ` \xB7 v${status.status.version}` : ""}\uFF09`;
      show($("connectionPanel"), false);
    } else {
      text.textContent = status.bridge ? status.paired ? "\u8FDE\u63A5\u5931\u6548" : "\u672A\u914D\u5BF9" : "\u63D2\u4EF6\u672A\u8FD0\u884C";
      pill.className = "status-pill warn";
      pill.title = status.bridge ? "\u53D1\u73B0\u672C\u673A\u63D2\u4EF6\uFF0C\u4F46\u8FD8\u6CA1\u6709\u914D\u5BF9" : "\u6CA1\u6709\u53D1\u73B0\u672C\u673A Video Note Studio \u63D2\u4EF6";
      show($("connectionPanel"), true);
      if (status.bridge) {
        $("connectionTitle").textContent = status.paired ? "\u91CD\u65B0\u8FDE\u63A5 Video Note Studio" : "\u8FDE\u63A5 Video Note Studio";
        $("connectionSub").textContent = `\u5DF2\u53D1\u73B0\u672C\u673A\u63D2\u4EF6\uFF08\u7AEF\u53E3 ${status.port}\uFF09\u3002\u590D\u5236\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u7684\u914D\u5BF9\u7801\uFF0C\u7C98\u8D34\u5230\u4E0B\u9762\u3002`;
      } else {
        $("connectionTitle").textContent = "\u8FDE\u63A5 Video Note Studio";
        $("connectionSub").textContent = "\u6CA1\u6709\u53D1\u73B0\u672C\u673A\u63D2\u4EF6\u3002\u8BF7\u786E\u8BA4 Obsidian \u6B63\u5728\u8FD0\u884C\uFF0C\u5E76\u5F00\u542F\u63D2\u4EF6\u7684\u300C\u6D4F\u89C8\u5668\u6269\u5C55\u6865\u63A5\u300D\u3002";
      }
    }
    renderRecent();
    updateSendState();
  }
  function renderSupport() {
    const wrap = $("supportChips");
    wrap.textContent = "";
    for (const site of SITE_PROFILES) {
      const chip = document.createElement("span");
      chip.className = "support-chip";
      const mark = document.createElement("i");
      mark.textContent = site.short;
      mark.style.background = site.accent;
      const label = document.createElement("span");
      label.textContent = site.label;
      chip.append(mark, label);
      wrap.appendChild(chip);
    }
  }
  function renderRecent() {
    const card = $("recentCard");
    const list = $("recentList");
    const recent = Array.isArray(state.settings.recentClips) ? state.settings.recentClips : [];
    if (!recent.length) {
      show(card, false);
      return;
    }
    show(card, true);
    list.textContent = "";
    for (const item of recent.slice(0, 5)) {
      const row = document.createElement("div");
      row.className = "recent-item";
      const main = document.createElement("div");
      main.className = "recent-main";
      const title = document.createElement("div");
      title.className = "recent-title";
      title.textContent = item.title || "\u672A\u547D\u540D\u526A\u85CF";
      const path = document.createElement("div");
      path.className = "recent-path";
      path.textContent = item.path || "";
      main.append(title, path);
      const btn = document.createElement("button");
      btn.className = "btn ghost small";
      btn.type = "button";
      btn.textContent = "\u6253\u5F00";
      btn.title = state.bridge && state.bridge.connected ? "\u5728 Obsidian \u4E2D\u6253\u5F00" : "\u8FDE\u63A5\u63D2\u4EF6\u540E\u53EF\u5728 Obsidian \u4E2D\u6253\u5F00";
      btn.disabled = !(state.bridge && state.bridge.connected);
      btn.addEventListener("click", async () => {
        if (!item.path) return;
        btn.disabled = true;
        try {
          await openNote(item.path);
          toast("\u5DF2\u5728 Obsidian \u4E2D\u6253\u5F00");
        } catch (e) {
          toast(e.message || "\u6253\u5F00\u5931\u8D25", "error");
        } finally {
          btn.disabled = false;
        }
      });
      row.append(main, btn);
      list.appendChild(row);
    }
  }
  async function detectSelection() {
    if (!state.tab || state.tab.id == null || isRestrictedUrl(state.tab.url)) return "";
    try {
      const results = await api.scripting.executeScript({
        target: { tabId: state.tab.id },
        func: () => {
          const sel = window.getSelection ? window.getSelection() : null;
          return sel ? String(sel.toString() || "").replace(/\s+/g, " ").trim().slice(0, 600) : "";
        }
      });
      const value = results && results[0] ? results[0].result : "";
      return typeof value === "string" ? value : "";
    } catch {
      return "";
    }
  }
  function renderCookieIntro() {
    const site = state.site;
    const intro = $("cookieIntro");
    show(intro, true);
    show($("cookieConfirm"), false);
    show($("cookieSuccess"), false);
    show($("cookieLoading"), false);
    setCookieError("");
    if (!site) {
      $("cookieSiteLine").textContent = "\u5F53\u524D\u9875\u9762\u4E0D\u53EF\u7528";
      $("cookieDomains").textContent = "";
      $("cookieNames").textContent = "";
      $("cookieSiteNote").textContent = "";
      $("captureBtn").disabled = true;
      return;
    }
    $("captureBtn").disabled = false;
    $("cookieSiteLine").textContent = `\u5F53\u524D\u7F51\u7AD9\uFF1A${siteDisplayLabel(site)}`;
    $("cookieDomains").textContent = "";
    for (const d of cookieDomainsFor(site, state.tab.url)) {
      const chip = document.createElement("span");
      chip.className = "domain-chip";
      chip.textContent = d;
      $("cookieDomains").appendChild(chip);
    }
    const names = Array.isArray(site.loginNames) && site.loginNames.length ? site.loginNames : ["session*", "*token*", "sid*", "*auth*", "csrf*", "uid*"];
    $("cookieNames").textContent = "";
    for (const name of names.slice(0, 12)) {
      const chip = document.createElement("span");
      chip.className = "name-chip";
      chip.textContent = name;
      $("cookieNames").appendChild(chip);
    }
    if (names.length > 12) {
      const more = document.createElement("span");
      more.className = "name-chip";
      more.textContent = `+${names.length - 12}`;
      $("cookieNames").appendChild(more);
    }
    $("cookieSiteNote").textContent = site.note || "";
    const last = state.settings.lastCookieCapture;
    if (last && last.siteId === site.id) {
      $("cookieCountBadge").textContent = `\u4E0A\u6B21 ${last.names.length} \u4E2A`;
      $("cookieCountBadge").className = "badge accent";
    } else {
      $("cookieCountBadge").textContent = "\u672A\u6293\u53D6";
      $("cookieCountBadge").className = "badge";
    }
  }
  async function renderPage() {
    const tab = state.tab;
    if (!tab || tab.id == null) {
      $("pageTitle").textContent = "\u6CA1\u6709\u53EF\u7528\u7684\u6807\u7B7E\u9875";
      $("pageUrl").textContent = "";
      $("siteBadge").textContent = "\u2014";
      $("siteBadge").style.background = "var(--surface-3)";
      $("siteBadge").style.color = "var(--muted)";
      setPageError("\u8BF7\u4ECE\u666E\u901A\u7F51\u9875\u7684\u5DE5\u5177\u680F\u56FE\u6807\u6253\u5F00\u672C\u9762\u677F\u3002");
      $("clipBtn").disabled = true;
      $("cookieBtn").disabled = true;
      $("captureBtn").disabled = true;
      return;
    }
    $("pageTitle").textContent = tab.title || "\u5F53\u524D\u9875\u9762";
    $("pageUrl").textContent = tab.url || "";
    if (isRestrictedUrl(tab.url)) {
      $("siteBadge").textContent = "\u2014";
      $("siteBadge").style.background = "var(--surface-3)";
      $("siteBadge").style.color = "var(--muted)";
      $("clipBtn").disabled = true;
      $("cookieBtn").disabled = true;
      state.site = null;
      renderCookieIntro();
      setPageError("\u6D4F\u89C8\u5668\u5185\u90E8\u9875\u9762\u3001\u6269\u5C55\u5546\u5E97\u3001\u672C\u5730\u6587\u4EF6\u548C PDF \u9605\u8BFB\u5668\u4E0D\u80FD\u526A\u85CF\u6216\u8BFB\u53D6 Cookie\u3002\u8BF7\u5207\u6362\u5230\u666E\u901A\u7F51\u9875\u3002");
      return;
    }
    state.site = siteForUrl(tab.url);
    const site = state.site;
    $("siteBadge").textContent = site ? site.short : "\u2014";
    $("siteBadge").style.background = site ? site.accent : "var(--surface-3)";
    $("siteBadge").style.color = site && site.id === "tiktok" ? "#0b1b1c" : "#fff";
    $("clipBtn").disabled = false;
    $("cookieBtn").disabled = false;
    state.selection = await detectSelection();
    if (state.selection) {
      show($("selectionRow"), true);
      $("selectionPreview").textContent = state.selection;
      show($("clipSelectionBtn"), true);
    } else {
      show($("selectionRow"), false);
      show($("clipSelectionBtn"), false);
    }
    renderCookieIntro();
  }
  async function clipAllTabs() {
    const btn = $("clipAllTabsBtn");
    if (btn.disabled) return;
    if (!(state.bridge && state.bridge.connected)) {
      toast("\u6279\u91CF\u526A\u85CF\u9700\u8981\u5148\u8FDE\u63A5 Video Note Studio \u63D2\u4EF6\uFF08\u8F93\u5165\u914D\u5BF9\u7801\uFF09", "error");
      show($("connectionPanel"), true);
      $("pairingCode").focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = "\u6279\u91CF\u526A\u85CF\u4E2D\u2026";
    setPageError("");
    try {
      const res = await api.runtime.sendMessage({ type: "vns.clipAllTabs" });
      if (!res || !res.ok) throw new Error(res && res.error || "\u6279\u91CF\u526A\u85CF\u5931\u8D25");
      const failed = (res.items || []).filter((it) => !it.ok);
      const msg = `\u6279\u91CF\u526A\u85CF\u5B8C\u6210\uFF1A\u6210\u529F ${res.saved} \u7BC7${res.failed ? `\uFF0C\u5931\u8D25 ${res.failed} \u4E2A` : ""}${res.skipped ? `\uFF0C\u8DF3\u8FC7 ${res.skipped} \u4E2A\u53D7\u9650\u9875\u9762` : ""}`;
      toast(msg);
      if (failed.length) setPageError(msg + `\u3002\u5931\u8D25\u793A\u4F8B\uFF1A${failed[0].title || failed[0].url} \u2014 ${failed[0].error || ""}`);
      $("recentCard") && renderRecent();
    } catch (e) {
      const msg = String(e && e.message || e || "\u6279\u91CF\u526A\u85CF\u5931\u8D25");
      setPageError(msg);
      toast(msg, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "\u6279\u91CF\u526A\u85CF\u672C\u7A97\u53E3\u6807\u7B7E\u9875";
    }
  }
  async function pickElement() {
    if (!state.tab || state.tab.id == null) return;
    const btn = $("pickElementBtn");
    btn.disabled = true;
    btn.textContent = "\u7B49\u5F85\u70B9\u51FB\u9875\u9762\u2026";
    setPageError("");
    try {
      const res = await api.runtime.sendMessage({ type: "vns.pickElement", tabId: state.tab.id });
      if (!res || !res.ok) {
        if (res && res.cancelled) toast("\u5DF2\u53D6\u6D88\u9009\u62E9");
        else throw new Error(res && res.error || "\u9009\u62E9\u9875\u9762\u533A\u57DF\u5931\u8D25");
        return;
      }
      window.close();
    } catch (e) {
      const msg = String(e && e.message || e || "\u9009\u62E9\u9875\u9762\u533A\u57DF\u5931\u8D25");
      setPageError(msg);
      toast(msg, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "\u9009\u62E9\u9875\u9762\u533A\u57DF";
    }
  }
  async function clip(selectionOnly) {
    if (!state.tab || state.tab.id == null) return;
    setPageError("");
    setClipBusy(true);
    try {
      const res = await api.runtime.sendMessage({
        type: "vns.clipPage",
        tabId: state.tab.id,
        selectionOnly: !!selectionOnly
      });
      if (!res || !res.ok) throw new Error(res && res.error || "\u526A\u85CF\u5931\u8D25");
      window.close();
    } catch (e) {
      setPageError(String(e && e.message || e || "\u526A\u85CF\u5931\u8D25"));
      toast("\u526A\u85CF\u5931\u8D25", "error");
    } finally {
      setClipBusy(false);
    }
  }
  function updateSendState() {
    if (!state.capture) return;
    const selected = selectedCookies(state.capture.cookies, state.capture.selected);
    const btn = $("sendCookiesBtn");
    btn.textContent = `\u53D1\u9001 ${selected.length} \u4E2A Cookie \u5230\u63D2\u4EF6`;
    btn.disabled = selected.length === 0 || !(state.bridge && state.bridge.connected);
    const connected = !!(state.bridge && state.bridge.connected);
    $("sendHint").textContent = connected ? `\u5C06\u53D1\u9001\u5230\u672C\u673A Video Note Studio\uFF08\u7AEF\u53E3 ${state.bridge.port}\uFF09\u3002\u672A\u52FE\u9009\u7684 Cookie \u4E0D\u4F1A\u53D1\u9001\u3002` : "\u5C1A\u672A\u8FDE\u63A5\u63D2\u4EF6\uFF1A\u5148\u5728\u4E0A\u65B9\u8F93\u5165\u914D\u5BF9\u7801\uFF1B\u4E5F\u53EF\u4EE5\u590D\u5236 Cookie \u8BF7\u6C42\u5934\uFF0C\u624B\u52A8\u7C98\u8D34\u5230\u63D2\u4EF6\u3002";
  }
  function renderCookieList() {
    const capture2 = state.capture;
    if (!capture2) return;
    const list = $("cookieList");
    list.textContent = "";
    const groups = groupCookiesByDomain(capture2.cookies);
    let index = 0;
    const idxByKey = new Map(capture2.cookies.map((c, i) => [cookieKey(c), i]));
    for (const group of groups) {
      const groupEl = document.createElement("div");
      groupEl.className = "cookie-group";
      const head = document.createElement("div");
      head.className = "cookie-group-head";
      const name = document.createElement("span");
      name.textContent = group.domain;
      const count = document.createElement("span");
      count.textContent = `${group.cookies.length} \u4E2A`;
      head.append(name, count);
      groupEl.appendChild(head);
      for (const c of group.cookies) {
        index = idxByKey.has(cookieKey(c)) ? idxByKey.get(cookieKey(c)) : index;
        const login = isUsefulLoginCookie(c.name, capture2.site);
        const row = document.createElement("label");
        row.className = `cookie-row${login ? "" : " other"}`;
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = capture2.selected.has(cookieKey(c));
        cb.dataset.index = String(index);
        cb.setAttribute("aria-label", `Cookie ${c.name}`);
        const main = document.createElement("span");
        main.className = "cookie-main";
        const nm = document.createElement("span");
        nm.className = "cookie-name";
        nm.textContent = c.name;
        const meta = document.createElement("span");
        meta.className = "cookie-meta";
        const bits = [];
        if (c.path) bits.push(c.path);
        bits.push(`\u5230\u671F ${formatExpiry(c)}`);
        if (c.httpOnly) bits.push("HttpOnly");
        if (c.secure) bits.push("Secure");
        meta.textContent = bits.join(" \xB7 ");
        main.append(nm, meta);
        const flags = document.createElement("span");
        flags.className = "cookie-flags";
        if (login) {
          const f = document.createElement("span");
          f.className = "cookie-flag login";
          f.textContent = "\u767B\u5F55";
          flags.appendChild(f);
        }
        row.append(cb, main, flags);
        groupEl.appendChild(row);
      }
      list.appendChild(groupEl);
    }
    const full = capture2.allCookies || capture2.cookies;
    const summary = cookieSummary(full, capture2.site);
    const selected = selectedCookies(full, capture2.selected);
    const usefulCount = capture2.usefulCount != null ? capture2.usefulCount : summary.login;
    const noiseCount = capture2.noiseCount || 0;
    $("confirmTitle").textContent = `\u5DF2\u6293\u53D6 ${usefulCount} \u4E2A\u6709\u7528\u767B\u5F55 Cookie`;
    $("confirmSub").textContent = `${siteDisplayLabel(capture2.site)} \xB7 ${summary.domains} \u4E2A\u57DF\u540D \xB7 \u5171 ${full.length} \u4E2A\u53EF\u7528 Cookie \xB7 ${summary.login} \u4E2A\u767B\u5F55\u76F8\u5173 \xB7 ${summary.httpOnly} \u4E2A HttpOnly`;
    $("onlyLoginCheck").checked = !!capture2.onlyLogin;
    const noiseNote = noiseCount > 0 ? `\u5DF2\u81EA\u52A8\u5FFD\u7565 ${noiseCount} \u4E2A\u5206\u6790 / \u5B9E\u9A8C / \u5E7F\u544A\u7B49\u65E0\u7528 Cookie\uFF1B` : "";
    const loginState = capture2.loginState || detectLoginState(full, capture2.site);
    const stateBadge = $("loginStateBadge");
    const stateNote = $("loginStateNote");
    if (stateBadge) {
      stateBadge.textContent = loginState.loggedIn ? "\u5DF2\u68C0\u6D4B\u5230\u767B\u5F55\u6001" : "\u672A\u68C0\u6D4B\u5230\u767B\u5F55\u6001";
      stateBadge.className = `badge ${loginState.loggedIn ? "ok" : "warn"}`;
    }
    if (stateNote) {
      if (loginState.loggedIn) {
        stateNote.textContent = `\u547D\u4E2D\u6838\u5FC3\u767B\u5F55 Cookie\uFF1A${loginState.matched.slice(0, 6).join("\u3001")}${loginState.matched.length > 6 ? " \u7B49" : ""}\u3002\u53EF\u4EE5\u53D1\u9001\u5230\u63D2\u4EF6\u3002`;
      } else if (loginState.missing.length) {
        stateNote.textContent = `\u6CA1\u6709\u627E\u5230\u6838\u5FC3\u767B\u5F55 Cookie\uFF0C\u7F3A\u5C11\uFF1A${loginState.missing.slice(0, 8).join("\u3001")}${loginState.missing.length > 8 ? " \u7B49" : ""}\u3002\u8BF7\u5148\u5728\u7F51\u9875\u91CC\u767B\u5F55\u8BE5\u7F51\u7AD9\u5E76\u5237\u65B0\uFF0C\u7136\u540E\u91CD\u65B0\u6293\u53D6\u3002`;
      } else {
        stateNote.textContent = "\u6CA1\u6709\u5339\u914D\u5230\u767B\u5F55\u76F8\u5173 Cookie\uFF1B\u901A\u7528\u7F51\u7AD9\u4F1A\u6309 session / token / sid / auth \u7B49\u540D\u79F0\u5224\u65AD\u3002\u8BF7\u786E\u8BA4\u5F53\u524D\u9875\u9762\u5DF2\u767B\u5F55\u3002";
      }
      stateNote.className = `small ${loginState.loggedIn ? "ok-text" : "warn-text"}`;
    }
    $("cookieListNote").textContent = capture2.onlyLogin ? `${noiseNote}\u5F53\u524D\u663E\u793A ${usefulCount} \u4E2A\u767B\u5F55 Cookie\uFF0C\u5DF2\u9009\u4E2D ${selected.length} \u4E2A\u3002\u53D6\u6D88\u52FE\u9009\u300C\u53EA\u9009\u767B\u5F55\u76F8\u5173\u300D\u53EF\u67E5\u770B\u5176\u4F59 ${Math.max(0, full.length - usefulCount)} \u4E2A\u975E\u767B\u5F55 Cookie\u3002` : `${noiseNote}\u5F53\u524D\u663E\u793A\u5168\u90E8 ${full.length} \u4E2A Cookie\uFF0C\u5DF2\u9009\u4E2D ${selected.length} \u4E2A\u3002`;
    updateSendState();
  }
  function showConfirm() {
    show($("cookieIntro"), false);
    show($("cookieLoading"), false);
    show($("cookieSuccess"), false);
    show($("cookieConfirm"), true);
    $("cookiePanel").classList.add("active");
    renderCookieList();
  }
  async function capture() {
    if (state.loading || !state.site || !state.tab) return;
    state.loading = true;
    setCookieError("");
    show($("cookieIntro"), false);
    show($("cookieConfirm"), false);
    show($("cookieSuccess"), false);
    show($("cookieLoading"), true);
    try {
      const permission = await requestSitePermissions(state.site, state.tab.url);
      if (!permission.granted) {
        state.loading = false;
        show($("cookieLoading"), false);
        show($("cookieIntro"), true);
        setCookieError("\u6CA1\u6709\u83B7\u5F97\u8BE5\u7AD9\u70B9\u7684 Cookie \u8BBF\u95EE\u6743\u9650\u3002\u8BF7\u518D\u70B9\u4E00\u6B21\u300C\u6293\u53D6\u300D\uFF0C\u5E76\u5728\u6D4F\u89C8\u5668\u5F39\u7A97\u91CC\u9009\u62E9\u300C\u5141\u8BB8\u300D\u3002");
        return;
      }
      const storeId = state.tab.cookieStoreId || await resolveCookieStoreId(state.tab.id);
      const res = await readSiteCookies(state.site, state.tab.url, { storeId });
      state.loading = false;
      show($("cookieLoading"), false);
      if (!res.total) {
        show($("cookieIntro"), true);
        setCookieError("\u6CA1\u6709\u8BFB\u5230 Cookie\u3002\u8BF7\u5148\u5728\u6D4F\u89C8\u5668\u91CC\u767B\u5F55\u8BE5\u7F51\u7AD9\u5E76\u5237\u65B0\u9875\u9762\uFF0C\u7136\u540E\u518D\u8BD5\u3002");
        return;
      }
      const fullCookies = res.cookies;
      const usefulCookies = res.usefulCookies || fullCookies.filter((c) => isUsefulLoginCookie(c.name, state.site));
      const defaultUseful = state.settings.preferLoginCookies && usefulCookies.length > 0;
      state.capture = {
        cookies: defaultUseful ? usefulCookies : fullCookies,
        allCookies: fullCookies,
        usefulCount: usefulCookies.length,
        noiseCount: res.noiseCount || 0,
        loginState: res.loginState || detectLoginState(fullCookies, state.site),
        domains: res.domains,
        site: state.site,
        url: state.tab.url,
        selected: defaultSelectedKeys(fullCookies, state.site, state.settings.preferLoginCookies),
        onlyLogin: state.settings.preferLoginCookies,
        showAll: !defaultUseful
      };
      showConfirm();
    } catch (e) {
      state.loading = false;
      show($("cookieLoading"), false);
      show($("cookieIntro"), true);
      setCookieError(String(e && e.message || e || "\u8BFB\u53D6 Cookie \u5931\u8D25"));
    }
  }
  async function sendSelectedCookies() {
    if (!state.capture) return;
    const selected = selectedCookies(state.capture.allCookies || state.capture.cookies, state.capture.selected);
    if (!selected.length) return;
    const btn = $("sendCookiesBtn");
    btn.disabled = true;
    btn.textContent = "\u6B63\u5728\u53D1\u9001\u2026";
    setCookieError("");
    try {
      const res = await sendCookies(state.capture.site, selected, state.capture.url);
      state.result = res;
      const names = selected.map((c) => c.name);
      const siteLabel = siteDisplayLabel(state.capture.site);
      state.settings = await saveSettings({
        lastCookieCapture: {
          siteId: state.capture.site.id,
          siteLabel,
          names: names.slice(0, 60),
          at: Date.now()
        }
      });
      $("successTitle").textContent = "\u5DF2\u53D1\u9001\u5230 Video Note Studio";
      $("successSub").textContent = `${siteLabel} \xB7 \u5DF2\u4FDD\u5B58 ${res && res.stored ? res.stored : selected.length} \u4E2A Cookie${res && res.platform ? ` \xB7 ${res.platform}` : ""}`;
      const wrap = $("successNames");
      wrap.textContent = "";
      for (const n of names) {
        const chip = document.createElement("span");
        chip.className = "sent-name";
        chip.textContent = n;
        wrap.appendChild(chip);
      }
      show($("cookieConfirm"), false);
      show($("cookieSuccess"), true);
      $("cookiePanel").classList.remove("active");
      $("cookieCountBadge").textContent = `\u4E0A\u6B21 ${names.length} \u4E2A`;
      $("cookieCountBadge").className = "badge ok";
      toast(`\u5DF2\u53D1\u9001 ${names.length} \u4E2A Cookie`);
    } catch (e) {
      const msg = String(e && e.message || e || "\u53D1\u9001\u5931\u8D25");
      setCookieError(msg);
      if (e && (e.code === "NOT_PAIRED" || e.code === "UNAUTHORIZED")) {
        show($("connectionPanel"), true);
        renderBridge();
      }
    } finally {
      btn.disabled = false;
      updateSendState();
    }
  }
  async function copySelectedHeader() {
    if (!state.capture) return;
    const selected = selectedCookies(state.capture.allCookies || state.capture.cookies, state.capture.selected);
    if (!selected.length) {
      toast("\u6CA1\u6709\u9009\u4E2D\u4EFB\u4F55 Cookie", "error");
      return;
    }
    const header = toCookieHeader(selected);
    try {
      await navigator.clipboard.writeText(header);
      toast(`\u5DF2\u590D\u5236 ${selected.length} \u4E2A Cookie \u7684\u8BF7\u6C42\u5934\uFF08\u542B\u654F\u611F\u503C\uFF09`);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = header;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        toast(`\u5DF2\u590D\u5236 ${selected.length} \u4E2A Cookie \u7684\u8BF7\u6C42\u5934\uFF08\u542B\u654F\u611F\u503C\uFF09`);
      } catch {
        toast("\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u62E9", "error");
      }
      ta.remove();
    }
  }
  function resetCapture() {
    state.capture = null;
    state.result = null;
    state.loading = false;
    show($("cookieConfirm"), false);
    show($("cookieSuccess"), false);
    show($("cookieLoading"), false);
    show($("cookieIntro"), true);
    $("cookiePanel").classList.remove("active");
    setCookieError("");
    renderCookieIntro();
  }
  async function pair() {
    const input = $("pairingCode");
    const code = input.value.trim();
    if (!code) {
      setConnectionError("\u8BF7\u8F93\u5165\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u7684\u914D\u5BF9\u7801");
      input.focus();
      return;
    }
    const btn = $("pairBtn");
    btn.disabled = true;
    btn.textContent = "\u8FDE\u63A5\u4E2D\u2026";
    setConnectionError("");
    try {
      await pairBridge(code);
      state.settings = await getSettings();
      input.value = "";
      await renderBridge();
      toast("\u5DF2\u8FDE\u63A5 Video Note Studio");
      if (state.capture) updateSendState();
    } catch (e) {
      setConnectionError(String(e && e.message || e || "\u8FDE\u63A5\u5931\u8D25"));
      toast("\u8FDE\u63A5\u5931\u8D25", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "\u8FDE\u63A5";
    }
  }
  function bindEvents() {
    $("settingsBtn").addEventListener("click", () => openOptionsPage());
    $("optionsLink").addEventListener("click", () => openOptionsPage());
    $("statusBtn").addEventListener("click", async () => {
      if (state.bridge && state.bridge.connected) {
        await openOptionsPage();
        return;
      }
      show($("connectionPanel"), true);
      $("connectionPanel").scrollIntoView({ block: "nearest" });
      $("pairingCode").focus();
    });
    $("pairBtn").addEventListener("click", pair);
    $("pairingCode").addEventListener("keydown", (e) => {
      if (e.key === "Enter") pair();
    });
    $("clipBtn").addEventListener("click", () => clip(false));
    $("clipSelectionBtn").addEventListener("click", () => clip(true));
    $("clipAllTabsBtn").addEventListener("click", clipAllTabs);
    $("pickElementBtn").addEventListener("click", pickElement);
    $("cookieBtn").addEventListener("click", () => {
      $("cookiePanel").scrollIntoView({ block: "start" });
      if (!state.capture) $("captureBtn").focus();
    });
    $("captureBtn").addEventListener("click", capture);
    $("onlyLoginCheck").addEventListener("change", (e) => {
      if (!state.capture) return;
      state.capture.onlyLogin = !!e.target.checked;
      const full = state.capture.allCookies || state.capture.cookies;
      const useful = full.filter((c) => isUsefulLoginCookie(c.name, state.capture.site));
      state.capture.cookies = state.capture.onlyLogin && useful.length ? useful : full;
      state.capture.showAll = !(state.capture.onlyLogin && useful.length);
      state.capture.selected = defaultSelectedKeys(full, state.capture.site, state.capture.onlyLogin);
      saveSettings({ preferLoginCookies: state.capture.onlyLogin }).then((s) => {
        state.settings = s;
      }).catch(() => {
      });
      renderCookieList();
    });
    $("selectAllBtn").addEventListener("click", () => {
      if (!state.capture) return;
      state.capture.selected = new Set((state.capture.allCookies || state.capture.cookies).map(cookieKey));
      renderCookieList();
    });
    $("selectNoneBtn").addEventListener("click", () => {
      if (!state.capture) return;
      state.capture.selected = /* @__PURE__ */ new Set();
      renderCookieList();
    });
    $("cookieList").addEventListener("change", (e) => {
      if (!state.capture) return;
      const cb = e.target;
      if (!cb || cb.type !== "checkbox") return;
      const idx = Number(cb.dataset.index);
      const c = state.capture.cookies[idx];
      if (!c) return;
      const key = cookieKey(c);
      if (cb.checked) state.capture.selected.add(key);
      else state.capture.selected.delete(key);
      updateSendState();
      const full = state.capture.allCookies || state.capture.cookies;
      const selected = selectedCookies(full, state.capture.selected);
      const shown = state.capture.cookies.length;
      const noiseCount = state.capture.noiseCount || 0;
      const noiseNote = noiseCount > 0 ? `\u5DF2\u81EA\u52A8\u5FFD\u7565 ${noiseCount} \u4E2A\u5206\u6790 / \u5B9E\u9A8C / \u5E7F\u544A\u7B49\u65E0\u7528 Cookie\uFF1B` : "";
      $("cookieListNote").textContent = state.capture.onlyLogin ? `${noiseNote}\u5F53\u524D\u663E\u793A ${shown} \u4E2A\u767B\u5F55 Cookie\uFF0C\u5DF2\u9009\u4E2D ${selected.length} \u4E2A\u3002\u53D6\u6D88\u52FE\u9009\u300C\u53EA\u9009\u767B\u5F55\u76F8\u5173\u300D\u53EF\u67E5\u770B\u5176\u4F59 ${Math.max(0, full.length - shown)} \u4E2A\u975E\u767B\u5F55 Cookie\u3002` : `${noiseNote}\u5F53\u524D\u663E\u793A\u5168\u90E8 ${full.length} \u4E2A Cookie\uFF0C\u5DF2\u9009\u4E2D ${selected.length} \u4E2A\u3002`;
    });
    $("sendCookiesBtn").addEventListener("click", sendSelectedCookies);
    $("copyHeaderBtn").addEventListener("click", copySelectedHeader);
    $("cancelCookiesBtn").addEventListener("click", resetCapture);
    $("againCookiesBtn").addEventListener("click", () => {
      resetCapture();
      capture();
    });
    $("doneCookiesBtn").addEventListener("click", resetCapture);
  }
  async function init() {
    state.settings = await getSettings();
    const params = new URLSearchParams(location.search);
    state.view = params.get("view") || "main";
    if (state.view === "cookies") document.body.classList.add("popup-window");
    const tabId = params.get("tabId");
    state.tab = tabId ? await getTab(tabId) : await getActiveTab();
    $("versionText").textContent = api.runtime.getManifest().version;
    renderSupport();
    bindEvents();
    await renderBridge();
    await renderPage();
    if (state.view === "cookies") {
      if (!(state.bridge && state.bridge.connected)) {
        show($("connectionPanel"), true);
        $("connectionPanel").scrollIntoView({ block: "start" });
        $("pairingCode").focus();
      } else {
        $("cookiePanel").scrollIntoView({ block: "start" });
        $("captureBtn").focus();
      }
    }
  }
  init().catch((e) => {
    console.error("[vns] popup init failed", e);
    toast("\u9762\u677F\u521D\u59CB\u5316\u5931\u8D25", "error");
  });
})();
