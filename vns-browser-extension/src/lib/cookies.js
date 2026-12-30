/**
 * Cookie capture helpers.
 *
 * Privacy rules baked in:
 *  - Reading cookies only happens after an explicit button click and a host
 *    permission grant. Nothing is captured in the background.
 *  - Values never leave this module until the user confirms the list shown in
 *    the popup. Values are never written to extension storage or logs.
 *  - Only cookie names / domains / flags are shown in the confirmation UI.
 */
import { api } from "./browser.js";
import {
  cookieDomainMatches,
  cookieDomainsFor,
  isLoginCookieName,
  permissionOriginsFor,
} from "./sites.js";

export const MAX_COOKIES = 600;
export const MAX_COOKIE_VALUE = 32768;

/**
 * Minimal cookie set needed to use a logged-in site:
 * - YouTube: the Google/YouTube auth cookies (SID family, LOGIN_INFO, SAPISID).
 * - Bilibili: SESSDATA + bili_jct + DedeUserID (+ DedeUserID__ckMd5).
 * - Douyin / TikTok: session cookies.
 * - Zhihu: z_c0; Baidu Netdisk: BDUSS + STOKEN.
 * Other sites fall back to the generic login-name heuristic.
 */
export const CORE_LOGIN_COOKIES = {
  youtube: [
    "SID", "HSID", "SSID", "APISID", "SAPISID", "LOGIN_INFO",
    "__Secure-1PSID", "__Secure-3PSID",
    "__Secure-1PAPISID", "__Secure-3PAPISID",
    "__Secure-1PSIDTS", "__Secure-3PSIDTS",
  ],
  bilibili: ["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "buvid3", "b_nut"],
  douyin: [
    "sessionid", "sessionid_ss", "sid_tt", "sid_guard", "uid_tt", "uid_tt_ss",
    "ttwid", "odin_tt", "passport_csrf_token", "passport_csrf_token_default",
  ],
  tiktok: [
    "sessionid", "sessionid_ss", "sid_tt", "sid_guard", "uid_tt", "uid_tt_ss",
    "ttwid", "tt_chain_token", "passport_csrf_token", "passport_csrf_token_default",
  ],
  zhihu: ["z_c0", "_xsrf", "d_c0", "__zse_ck"],
  baidu: ["BDUSS", "BDUSS_BFESS", "STOKEN", "STOKEN_BFESS", "PANWEB", "PCSESSID", "PANPSC", "BAIDUID", "BAIDUID_BFESS"],
  weixin: ["slave_sid", "slave_user", "data_ticket", "bizuin", "pass_ticket", "wap_sid2"],
  weibo: ["SUB", "SUBP", "SSOLoginState", "ALF", "WBPSESS"],
  xiaohongshu: ["web_session", "a1", "webId", "gid"],
  x: ["auth_token", "ct0", "twid"],
};

export function coreLoginNames(site) {
  if (!site) return [];
  const list = CORE_LOGIN_COOKIES[site.id];
  return Array.isArray(list) ? list : [];
}

/**
 * Analytics / ad / experiment / anti-bot cookies that are never login state.
 * They are excluded by default (even for generic unknown sites) so the
 * confirmation list and the payload sent to the plugin stay tiny. The list is
 * intentionally conservative: names that could plausibly be session state
 * (e.g. `tt_webid`, `msToken`, `ttwid`) are NOT here.
 */
const NOISE_COOKIE_RE = /^(?:_ga|_ga_.+|_gid|_gat.*|_gcl_.+|_gac_.+|__utm.+|utm_.+|_fbp|_fbc|_uetsid|_uetvid|_tt_enable_cookie|_ttp|_pin_unauth|_pinterest_.+|_hj.+|_clck|_clsk|_dd_s|_ym_.+|ym_.+|ym_uid|yandexuid|_yasc|_sp_id\..+|_scid|_sctr|_an_uid|ab_sr|amplitude_id.*|mp_.*_mixpanel|sensorsdata.*|sa_ua|sajssdk.*|_qca|_qcl|_qcm|_qcs|hilbert_.+)/i;

export function isNoiseCookieName(name) {
  const n = String(name || "");
  return NOISE_COOKIE_RE.test(n);
}

export function isCoreLoginCookie(name, site) {
  return coreLoginNames(site).includes(String(name || ""));
}

/**
 * Login-capture view:
 * - known site: core auth cookie names only (not analytics / experiment / ads cookies);
 * - generic site: the generic login-name heuristic.
 * This is the default the popup shows after capture so YouTube does not return
 * 30+ tracking cookies.
 */
export function isUsefulLoginCookie(name, site) {
  if (isNoiseCookieName(name)) return false;
  if (site && site.generic) return isLoginCookieName(name, site);
  const core = coreLoginNames(site);
  if (core.length) return core.includes(String(name || ""));
  return isLoginCookieName(name, site);
}

/**
 * 登录态判定：从抓到的 Cookie 名称判断是否已登录，并列出缺失的关键 Cookie 名称。
 * 对内置站点：核心登录 Cookie（coreLoginNames）里出现任一项即视为「有登录态」；
 * 对通用站点：按登录名称启发式（isLoginCookieName）判断。
 * 返回 { loggedIn, matched:[], missing:[], keyNames:[] }。
 */
export function detectLoginState(cookies, site) {
  const names = new Set((cookies || []).map((c) => String(c.name || "")));
  let keyNames = [];
  if (site && !site.generic) keyNames = coreLoginNames(site).slice();
  if (!keyNames.length) keyNames = (site && Array.isArray(site.loginNames) ? site.loginNames : []).slice();
  // 已有票据过期的不算命中（会话 Cookie 没有过期时间，仍按命中处理）。
  const nowSec = Date.now() / 1000;
  const expiredNames = new Set();
  for (const c of cookies || []) {
    if (typeof c.expirationDate === "number" && c.expirationDate > 0 && c.expirationDate < nowSec) expiredNames.add(c.name);
  }
  const matched = [];
  const missing = [];
  const expired = [];
  for (const name of keyNames) {
    if (names.has(name) && !expiredNames.has(name)) matched.push(name);
    else if (names.has(name) && expiredNames.has(name)) expired.push(name);
    else missing.push(name);
  }
  let loggedIn;
  if (keyNames.length) {
    loggedIn = matched.length > 0;
  } else {
    // 通用站点：没有固定的核心名单，按登录名称启发式看看有没有命中（跳过已过期的）
    loggedIn = (cookies || []).some((c) => !expiredNames.has(c.name) && isLoginCookieName(c.name, site));
  }
  return { loggedIn, matched, missing, expired, keyNames };
}

/** Ask for host permission for this site. Must be called from a user gesture. */
export async function requestSitePermissions(site, url) {
  const origins = permissionOriginsFor(site, url);
  if (!origins.length) return { granted: false, origins: [] };
  // permissions.request must run before any other await in the click handler.
  const granted = await api.permissions.request({ origins });
  return { granted: !!granted, origins };
}

export async function hasSitePermissions(site, url) {
  const origins = permissionOriginsFor(site, url);
  if (!origins.length) return false;
  try {
    return await api.permissions.contains({ origins });
  } catch {
    return false;
  }
}

/**
 * Resolve the cookie store for a tab (Firefox containers / Chrome profiles).
 * Chrome and Firefox both expose cookies.getAllCookieStores(); using the store
 * that owns this tab avoids reading the wrong container's cookies.
 */
export async function resolveCookieStoreId(tabId) {
  if (tabId == null || !api?.cookies?.getAllCookieStores) return undefined;
  try {
    const stores = await api.cookies.getAllCookieStores();
    // tabIds 可能是数字或字符串（部分容器扩展/旧版本给字符串），统一按字符串比较。
    const hit = (stores || []).find((s) => Array.isArray(s.tabIds) && s.tabIds.some((t) => String(t) === String(tabId)));
    return hit && hit.id ? hit.id : undefined;
  } catch {
    return undefined;
  }
}

function cleanCookie(c) {
  const value = String(c.value == null ? "" : c.value);
  const out = {
    name: String(c.name || ""),
    value,
    domain: String(c.domain || ""),
    path: String(c.path || "/"),
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: c.sameSite || "unspecified",
    session: !!c.session,
    expirationDate: typeof c.expirationDate === "number" ? c.expirationDate : null,
    hostOnly: !!c.hostOnly,
    truncated: false,
  };
  // 超长值不再静默截断（截断后的票据是无效值）：保留完整值并打标记，界面会跳过它。
  if (value.length > MAX_COOKIE_VALUE) out.truncated = true;
  // 分区 Cookie / 跨方 Cookie 的归属信息：同一名字可能在不同分区各有一份，必须带上。
  if (c.partitionKey && typeof c.partitionKey === "object") {
    out.partitionKey = { topLevelSite: c.partitionKey.topLevelSite || "", hasCrossSiteAncestor: !!c.partitionKey.hasCrossSiteAncestor };
  }
  if (c.firstPartyDomain != null && c.firstPartyDomain !== "") out.firstPartyDomain = String(c.firstPartyDomain);
  if (c.storeId != null && c.storeId !== "") out.storeId = String(c.storeId);
  return out;
}

/** Dedupe key: name/domain/path are the cookie identity; the partition makes
 *  partitioned (CHIPS) or first-party cookies distinct from the top-level one. */
export function cookiePartitionKey(c) {
  const pk = c && c.partitionKey && typeof c.partitionKey === "object"
    ? String(c.partitionKey.topLevelSite || "") + (c.partitionKey.hasCrossSiteAncestor ? "!" : "")
    : "";
  const fpd = c && c.firstPartyDomain ? String(c.firstPartyDomain) : "";
  return pk || fpd ? `${pk}|${fpd}` : "";
}

export function dedupeCookies(list) {
  const seen = new Set();
  const out = [];
  for (const raw of list || []) {
    if (!raw || !raw.name) continue;
    const c = cleanCookie(raw);
    const key = `${c.name}\u0000${c.domain}\u0000${c.path}\u0000${cookiePartitionKey(c)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  out.truncated = (list || []).some((raw) => raw && raw.name && String(raw.value == null ? "" : raw.value).length > MAX_COOKIE_VALUE);
  return out;
}

/** Sort login-relevant cookies first, then by domain and name. */
export function sortCookies(list, site) {
  const rankOf = (name) => {
    const names = coreLoginNames(site).length ? coreLoginNames(site) : (site && Array.isArray(site.loginNames) ? site.loginNames : []);
    const idx = names.indexOf(name);
    return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
  };
  return [...(list || [])].sort((a, b) => {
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

/**
 * Read cookies for a site. Host permission must already have been granted.
 * Returns deduped, sorted cookies (values included, for the confirmation step).
 * Analytics / ad / experiment cookies are dropped here so they never reach
 * the confirmation list or the payload sent to the plugin.
 */
export async function readSiteCookies(site, url, options = {}) {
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
      // A missing optional permission for one domain should not lose the rest.
      if (!/permission|denied|access/i.test(String(e && e.message))) throw e;
    }
    for (const c of list || []) all.push(c);
  }
  const dedupedAll = dedupeCookies(all).filter((c) => c.name && c.value !== undefined);
  // 分析 / 实验 / 广告类 Cookie 在返回前就丢掉，不进入确认列表，也不会发送给插件。
  const noise = dedupedAll.filter((c) => isNoiseCookieName(c.name));
  const deduped = dedupedAll.filter((c) => !isNoiseCookieName(c.name));
  // Keep only cookies that would actually be sent to a host under this site.
  const hostSet = new Set(domains);
  const scoped = deduped.filter((c) => {
    const d = c.domain.replace(/^\./, "");
    return [...hostSet].some((h) => cookieDomainMatches(h, d) || cookieDomainMatches(d, h));
  });
  const sortedAll = sortCookies(scoped, site);
  const sorted = sortedAll.slice(0, MAX_COOKIES);
  sorted.truncated = !!dedupedAll.truncated || sortedAll.length > MAX_COOKIES;
  const useful = sorted.filter((c) => isUsefulLoginCookie(c.name, site));
  return {
    cookies: sorted,
    usefulCookies: useful,
    usefulCount: useful.length,
    domains,
    total: sorted.length,
    totalFound: sortedAll.length,
    loginCount: useful.length,
    noiseCount: noise.length,
    truncated: !!sorted.truncated,
    truncatedValues: dedupedAll.filter((c) => c.value.length > MAX_COOKIE_VALUE).map((c) => c.name),
    truncatedCount: Math.max(0, sortedAll.length - sorted.length),
    loginState: detectLoginState(sorted, site),
  };
}

/** Initial selection: login-relevant cookies, or everything if none match. */
export function defaultSelectedKeys(cookies, site, preferLoginOnly = true) {
  const keys = new Set();
  // 值超长（会被插件拒收）的 Cookie 不默认勾选，避免“看起来已选、实际被丢”。
  const list = (cookies || []).filter((c) => !isNoiseCookieName(c.name) && !isTruncatedCookie(c));
  const login = list.filter((c) => isUsefulLoginCookie(c.name, site));
  const generic = site && site.generic ? list.filter((c) => isLoginCookieName(c.name, site)) : [];
  const chosen = preferLoginOnly && login.length ? login : (preferLoginOnly && generic.length ? generic : list);
  for (const c of chosen) keys.add(cookieKey(c));
  return keys;
}

/** Cookie 值超过上限：我们不截断，但默认不勾选、不发送（截断后的票据是无效值）。 */
export function isTruncatedCookie(c) {
  return !!c && (String(c.value == null ? "" : c.value).length > MAX_COOKIE_VALUE);
}

export function cookieKey(c) {
  return `${c.name}\u0000${c.domain}\u0000${c.path}\u0000${cookiePartitionKey(c)}`;
}

export function selectedCookies(cookies, selectedKeys) {
  return cookies.filter((c) => selectedKeys.has(cookieKey(c)));
}

/** Build a Cookie request header. Duplicate names keep the first value. */
export function toCookieHeader(cookies) {
  const seen = new Set();
  const pairs = [];
  for (const c of cookies || []) {
    const n = String(c.name || "").trim();
    if (!n || seen.has(n)) continue;
    if (isTruncatedCookie(c)) continue;
    seen.add(n);
    pairs.push(`${n}=${c.value == null ? "" : c.value}`);
  }
  return pairs.join("; ");
}

export function cookieSummary(cookies, site = null) {
  const domains = new Set();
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

/** Group for display: [{domain, cookies:[]}] preserving sort order. */
export function groupCookiesByDomain(cookies) {
  const map = new Map();
  for (const c of cookies || []) {
    const d = c.domain.replace(/^\./, "") || "(unknown)";
    if (!map.has(d)) map.set(d, []);
    map.get(d).push(c);
  }
  return [...map.entries()].map(([domain, list]) => ({ domain, cookies: list }));
}

export function formatExpiry(c) {
  if (c.session || !c.expirationDate) return "会话结束";
  const d = new Date(c.expirationDate * 1000);
  if (Number.isNaN(d.getTime())) return "未知";
  return d.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

export function maskValue(value) {
  const v = String(value || "");
  if (!v) return "(空)";
  if (v.length <= 4) return "•".repeat(v.length);
  return `${v.slice(0, 2)}${"•".repeat(Math.min(12, Math.max(4, v.length - 4)))}${v.slice(-2)}`;
}
