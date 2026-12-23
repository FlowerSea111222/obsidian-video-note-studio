/**
 * Site profiles used by the cookie helper and the clipper.
 * Each profile describes which cookie domains to read and which cookie names
 * usually carry a login session. Unknown sites fall back to the current host.
 */

const MULTI_PART_SUFFIXES = new Set([
  "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn",
  "com.hk", "com.tw", "com.mo", "co.uk", "org.uk", "ac.uk", "co.jp", "ne.jp", "or.jp",
  "com.au", "net.au", "org.au", "com.sg", "com.my", "co.kr", "com.br", "com.mx",
]);

export const SITE_PROFILES = [
  {
    id: "youtube",
    label: "YouTube",
    short: "YT",
    accent: "#ff0033",
    hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
    cookieDomains: ["youtube.com", "google.com"],
    loginNames: [
      "SID", "HSID", "SSID", "APISID", "SAPISID", "LOGIN_INFO",
      "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID",
      "__Secure-1PSIDTS", "__Secure-3PSIDTS", "__Secure-1PSIDCC", "__Secure-3PSIDCC",
      "SIDCC", "OSID", "__Secure-OSID", "__Secure-1PSIDRTS", "__Secure-3PSIDRTS",
    ],
    templates: ["video"],
    note: "YouTube 登录态通常同时存在 youtube.com 与 google.com 两个域。",
  },
  {
    id: "bilibili",
    label: "哔哩哔哩",
    short: "B站",
    accent: "#00aeec",
    hosts: ["bilibili.com", "b23.tv"],
    cookieDomains: ["bilibili.com"],
    loginNames: [
      "SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid",
      "buvid3", "buvid4", "b_nut", "CURRENT_FNVAL", "rpdid", "b_lsid", "_uuid",
      "buvid_fp", "buvid_fp_plain", "fingerprint3", "fingerprint4", "CURRENT_QUALITY",
    ],
    templates: ["video"],
    note: "SESSDATA / bili_jct / DedeUserID 是 B站登录的核心 Cookie。",
  },
  {
    id: "douyin",
    label: "抖音",
    short: "抖",
    accent: "#fe2c55",
    hosts: ["douyin.com", "iesdouyin.com"],
    cookieDomains: ["douyin.com", "iesdouyin.com"],
    loginNames: [
      "sessionid", "sessionid_ss", "sid_tt", "sid_guard", "uid_tt", "uid_tt_ss",
      "passport_csrf_token", "passport_csrf_token_default", "ttwid", "odin_tt",
      "s_v_web_id", "msToken", "__ac_nonce", "__ac_signature", "tt_scid", "tt_anti_crawler",
      "multi_sids", "passport_auth_status", "passport_auth_status_ss",
    ],
    templates: ["video", "social"],
    note: "抖音网页版登录主要看 sessionid / sessionid_ss / sid_tt / ttwid。",
  },
  {
    id: "tiktok",
    label: "TikTok",
    short: "TT",
    accent: "#25f4ee",
    hosts: ["tiktok.com"],
    cookieDomains: ["tiktok.com"],
    loginNames: [
      "sessionid", "sessionid_ss", "sid_tt", "sid_guard", "uid_tt", "uid_tt_ss",
      "tt_chain_token", "ttwid", "msToken", "passport_csrf_token",
      "passport_csrf_token_default", "s_v_web_id", "odin_tt", "multi_sids",
      "passport_auth_status", "passport_auth_status_ss", "cmpl_token",
      "tt_webid", "tt_webid_v2", "webid",
    ],
    templates: ["video", "social"],
    note: "TikTok 登录主要看 sessionid / sessionid_ss / sid_tt。",
  },
  {
    id: "zhihu",
    label: "知乎",
    short: "知",
    accent: "#0066ff",
    hosts: ["zhihu.com"],
    cookieDomains: ["zhihu.com"],
    loginNames: [
      "z_c0", "d_c0", "_xsrf", "__zse_ck", "BEC", "KLBRSID", "tfstk",
      "captcha_session_v2", "q_c1", "l_c0", "n_c0", "unlock_ticket",
    ],
    templates: ["article", "social"],
    note: "z_c0 是知乎登录态的核心 Cookie。",
  },
  {
    id: "baidu",
    label: "百度网盘",
    short: "盘",
    accent: "#2932e1",
    hosts: ["pan.baidu.com", "yun.baidu.com", "baidu.com"],
    cookieDomains: ["baidu.com", "baidupcs.com"],
    loginNames: [
      "BDUSS", "BDUSS_BFESS", "BDUSS_ZT", "STOKEN", "STOKEN_BFESS", "PANWEB",
      "PCSESSID", "PANPSC", "BAIDUID", "BAIDUID_BFESS", "ndut", "H_PS_PSSID",
      "BIDUPSID", "PSTM", "ZFY",
    ],
    templates: ["article"],
    note: "百度网盘登录主要看 BDUSS / STOKEN / PANWEB / PCSESSID。",
  },
  {
    id: "weixin",
    label: "微信公众号",
    short: "微",
    accent: "#07c160",
    hosts: ["mp.weixin.qq.com", "weixin.qq.com"],
    cookieDomains: ["weixin.qq.com", "mp.weixin.qq.com"],
    loginNames: [
      "slave_sid", "slave_user", "data_ticket", "bizuin", "rand_info",
      "pass_ticket", "wap_sid2", "appmsg_token", "rewardsn", "wxtokenkey",
      "wxuin", "key", "uin", "uuid", "ticket", "cert",
    ],
    templates: ["article"],
    note: "公众号后台登录态主要看 slave_sid / slave_user / data_ticket。",
  },
  {
    id: "weibo",
    label: "微博",
    short: "博",
    accent: "#e6162d",
    hosts: ["weibo.com", "weibo.cn"],
    cookieDomains: ["weibo.com", "weibo.cn"],
    loginNames: [
      "SUB", "SUBP", "SSOLoginState", "ALF", "WBPSESS", "XSRF-TOKEN",
      "SINAGLOBAL", "ULV", "UOR", "_s_tentry", "login_sid_t",
    ],
    templates: ["social"],
    note: "微博登录主要看 SUB / SUBP。",
  },
  {
    id: "xiaohongshu",
    label: "小红书",
    short: "红",
    accent: "#ff2442",
    hosts: ["xiaohongshu.com", "xhslink.com"],
    cookieDomains: ["xiaohongshu.com"],
    loginNames: [
      "web_session", "a1", "webId", "gid", "xsecappid", "customerClientId",
      "websectiga", "sec_poison_id", "abRequestId",
    ],
    templates: ["social"],
    note: "小红书登录主要看 web_session / a1 / webId。",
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
    note: "X 登录主要看 auth_token / ct0 / twid。",
  },
];

/** Lowercase hostname without a leading dot. */
export function normalizeHost(hostname) {
  return String(hostname || "").trim().toLowerCase().replace(/\.$/, "").replace(/^\./, "");
}

export function hostMatches(hostname, suffix) {
  const h = normalizeHost(hostname);
  const s = normalizeHost(suffix);
  return h === s || h.endsWith(`.${s}`);
}

/** Heuristic registrable domain (handles common two-part public suffixes). */
export function registrableDomain(hostname) {
  const host = normalizeHost(hostname);
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host === "localhost" || host.includes(":")) return host;
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const last2 = parts.slice(-2).join(".");
  const last3 = parts.slice(-3).join(".");
  return MULTI_PART_SUFFIXES.has(last2) ? last3 : last2;
}

export function siteForHostname(hostname) {
  const host = normalizeHost(hostname);
  for (const site of SITE_PROFILES) {
    if (site.hosts.some((h) => hostMatches(host, h))) return site;
  }
  return null;
}

export function siteForUrl(url) {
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
      note: "这是通用网站：默认按 Cookie 名称（session / token / sid / auth 等）判断登录相关项。",
    };
  } catch {
    return null;
  }
}

export function siteForId(id) {
  return SITE_PROFILES.find((s) => s.id === id) || null;
}

/** Match patterns to request with permissions.request for this site. */
export function permissionOriginsFor(site, url) {
  let scheme = "https";
  try {
    const p = new URL(url).protocol;
    if (p === "http:" || p === "https:") scheme = p.slice(0, -1);
  } catch {
    /* default to https */
  }
  const domains = new Set();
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
      /* ignore */
    }
  }
  const origins = new Set();
  for (const d of domains) {
    if (!d) continue;
    origins.add(`${scheme}://${d}/*`);
    // IP addresses and localhost do not have subdomains; wildcard host patterns
    // are invalid for them and would make permissions.request reject the call.
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(d) && d !== "localhost" && !d.includes(":")) {
      origins.add(`${scheme}://*.${d}/*`);
    }
  }
  return [...origins];
}

export function cookieDomainsFor(site, url) {
  const out = new Set();
  if (site && Array.isArray(site.cookieDomains)) {
    for (const d of site.cookieDomains) out.add(normalizeHost(d));
  }
  if (site && site.generic) {
    try {
      const host = normalizeHost(new URL(url).hostname);
      out.add(host);
      out.add(registrableDomain(host));
    } catch {
      /* ignore */
    }
  }
  return [...out].filter(Boolean);
}

/** Cookie domain matching: domain cookies match subdomains. */
export function cookieDomainMatches(hostname, cookieDomain) {
  const host = normalizeHost(hostname);
  const domain = normalizeHost(cookieDomain);
  if (!host || !domain) return false;
  return host === domain || host.endsWith(`.${domain}`);
}

export function isLoginCookieName(name, site) {
  const n = String(name || "");
  if (site && Array.isArray(site.loginNames) && site.loginNames.includes(n)) return true;
  return /(session|sess|sid|token|auth|login|passport|csrf|xsrf|uid_tt|bduss|stoken|sessdata|bili_jct|dedeuserid|z_c0|web_session|auth_token|ct0|twid|subp?$|alf$|slave_sid|data_ticket|pass_ticket)/i.test(n);
}

export function siteDisplayLabel(site) {
  if (!site) return "未知网站";
  if (site.generic) return site.hostname || site.label || "当前网站";
  return site.label;
}
