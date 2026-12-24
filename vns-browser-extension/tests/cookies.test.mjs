import test from "node:test";
import assert from "node:assert/strict";
import {
  dedupeCookies,
  sortCookies,
  defaultSelectedKeys,
  cookieKey,
  selectedCookies,
  toCookieHeader,
  groupCookiesByDomain,
  formatExpiry,
  maskValue,
  isUsefulLoginCookie,
  isNoiseCookieName,
  coreLoginNames,
  detectLoginState,
} from "../src/lib/cookies.js";
import { siteForHostname, siteForUrl } from "../src/lib/sites.js";

const bili = siteForHostname("www.bilibili.com");

function cookie(name, value, domain = ".bilibili.com", extra = {}) {
  return { name, value, domain, path: "/", secure: true, httpOnly: false, session: false, expirationDate: 1900000000, ...extra };
}

test("dedupeCookies keeps the first cookie per name/domain/path", () => {
  const out = dedupeCookies([
    cookie("SESSDATA", "first"),
    cookie("SESSDATA", "second"),
    cookie("bili_jct", "jwt"),
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].value, "first");
});

test("sortCookies puts login cookies first", () => {
  const out = sortCookies([cookie("_gid", "x"), cookie("SESSDATA", "y"), cookie("bili_jct", "z")], bili);
  assert.deepEqual(out.map((c) => c.name), ["SESSDATA", "bili_jct", "_gid"]);
});

test("default selection is login-only when possible, otherwise everything", () => {
  const list = [cookie("_gid", "x"), cookie("SESSDATA", "y"), cookie("bili_jct", "z")];
  const keys = defaultSelectedKeys(list, bili, true);
  assert.equal(keys.size, 2);
  assert.ok(keys.has(cookieKey(list[1])));
  assert.ok(!keys.has(cookieKey(list[0])));
  // 无用的分析类 Cookie（_gid）即使在「全选」模式下也不会被选中
  assert.equal(defaultSelectedKeys(list, bili, false).size, 2);
  const generic = siteForUrl("https://example.com/");
  const noLogin = [cookie("theme", "dark", ".example.com"), cookie("lang", "zh", ".example.com")];
  assert.equal(defaultSelectedKeys(noLogin, generic, true).size, 2);
});

test("YouTube capture keeps only the core auth cookies, not the 30+ tracking cookies", () => {
  const yt = siteForHostname("www.youtube.com");
  const names = [
    "SID", "HSID", "SSID", "APISID", "SAPISID", "LOGIN_INFO",
    "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID",
    "__Secure-1PSIDTS", "__Secure-3PSIDTS",
    "PREF", "YSC", "VISITOR_INFO1_LIVE", "VISITOR_PRIVACY_METADATA",
    "DEVICE_INFO", "NID", "AEC", "SOCS", "CONSENT", "GPS",
    "__Secure-1PSIDCC", "__Secure-3PSIDCC", "__Secure-UVPSID", "ST-__Secure-1PSID",
  ];
  const list = names.map((n) => cookie(n, "v", ".youtube.com"));
  const useful = list.filter((c) => isUsefulLoginCookie(c.name, yt));
  const usefulNames = useful.map((c) => c.name);
  assert.equal(useful.length, 12);
  assert.ok(usefulNames.includes("LOGIN_INFO"));
  assert.ok(usefulNames.includes("SAPISID"));
  assert.ok(!usefulNames.includes("PREF"));
  assert.ok(!usefulNames.includes("VISITOR_INFO1_LIVE"));
  assert.ok(!usefulNames.includes("__Secure-1PSIDCC"));
  const keys = defaultSelectedKeys(list, yt, true);
  assert.equal(keys.size, 12);
  assert.ok(!keys.has(cookieKey(list.find((c) => c.name === "PREF"))));
  assert.ok(coreLoginNames(yt).includes("LOGIN_INFO"));
});

test("known sites prefer core login names; non-core login-looking cookies are excluded", () => {
  const bili2 = siteForHostname("www.bilibili.com");
  assert.equal(isUsefulLoginCookie("SESSDATA", bili2), true);
  assert.equal(isUsefulLoginCookie("bili_jct", bili2), true);
  assert.equal(isUsefulLoginCookie("buvid3", bili2), true);
  assert.equal(isUsefulLoginCookie("CURRENT_QUALITY", bili2), false);
  assert.equal(isUsefulLoginCookie("fingerprint4", bili2), false);
  const zhihu = siteForHostname("www.zhihu.com");
  assert.equal(isUsefulLoginCookie("z_c0", zhihu), true);
  assert.equal(isUsefulLoginCookie("d_c0", zhihu), true);
  assert.equal(isUsefulLoginCookie("q_c1", zhihu), false);
});

test("analytics / ad / experiment cookies are noise and never treated as login", () => {
  const bili3 = siteForHostname("www.bilibili.com");
  for (const name of ["_ga", "_ga_ABC123", "_gid", "_fbp", "_hjSessionUser_1", "_clck", "_ym_uid", "sensorsdata2015jssdkcross"]) {
    assert.equal(isNoiseCookieName(name), true, `${name} should be noise`);
    assert.equal(isUsefulLoginCookie(name, bili3), false, `${name} should never be useful`);
  }
  for (const name of ["SESSDATA", "bili_jct", "DedeUserID", "buvid3", "sessionid", "z_c0", "BDUSS", "ttwid", "msToken"]) {
    assert.equal(isNoiseCookieName(name), false, `${name} is session state`);
  }
  const yt = siteForHostname("www.youtube.com");
  assert.equal(isNoiseCookieName("YSC"), false);
  assert.equal(isNoiseCookieName("LOGIN_INFO"), false);
  assert.equal(isUsefulLoginCookie("LOGIN_INFO", yt), true);
});

test("default selection drops noise cookies for unknown sites too", () => {
  const generic = siteForUrl("https://example.com/watch");
  const list = [
    cookie("_ga", "x", ".example.com"),
    cookie("_gid", "y", ".example.com"),
    cookie("sessionid", "s", ".example.com"),
    cookie("theme", "dark", ".example.com"),
  ];
  const keys = defaultSelectedKeys(list, generic, true);
  assert.equal(keys.size, 1);
  assert.ok(keys.has(cookieKey(list[2])));
  const all = defaultSelectedKeys(list, generic, false);
  assert.equal(all.size, 2);
  assert.ok(!all.has(cookieKey(list[0])));
  assert.ok(!all.has(cookieKey(list[1])));
});

test("selectedCookies and toCookieHeader use selected values", () => {
  const list = [cookie("SESSDATA", "y"), cookie("bili_jct", "z"), cookie("_gid", "x")];
  const selected = selectedCookies(list, new Set([cookieKey(list[0]), cookieKey(list[1])]));
  assert.equal(toCookieHeader(selected), "SESSDATA=y; bili_jct=z");
  assert.equal(toCookieHeader([...selected, cookie("SESSDATA", "dupe")]), "SESSDATA=y; bili_jct=z");
});

test("groupCookiesByDomain strips leading dots and preserves order", () => {
  const groups = groupCookiesByDomain([cookie("SESSDATA", "1"), cookie("foo", "2", "passport.bilibili.com")]);
  assert.deepEqual(groups.map((g) => g.domain), ["bilibili.com", "passport.bilibili.com"]);
});

test("formatExpiry and maskValue never reveal the full value", () => {
  assert.equal(formatExpiry({ session: true }), "会话结束");
  assert.match(formatExpiry({ expirationDate: 1900000000 }), /20\d\d/);
  const masked = maskValue("abcdef123456");
  assert.notEqual(masked, "abcdef123456");
  assert.ok(masked.startsWith("ab"));
  assert.ok(masked.endsWith("56"));
});

test("detectLoginState reports logged-in core cookie hits and missing key names", () => {
  const yt = siteForHostname("www.youtube.com");
  const state = detectLoginState(
    [cookie("SID", "x", ".youtube.com"), cookie("PREF", "p", ".youtube.com"), cookie("_ga", "g", ".youtube.com")],
    yt,
  );
  assert.equal(state.loggedIn, true);
  assert.ok(state.matched.includes("SID"));
  assert.ok(state.missing.includes("LOGIN_INFO"));
  const loggedOut = detectLoginState([cookie("PREF", "p", ".youtube.com")], yt);
  assert.equal(loggedOut.loggedIn, false);
  assert.ok(loggedOut.missing.includes("SID"));
  // 通用站点：按登录名称启发式
  const generic = siteForUrl("https://example.com/");
  assert.equal(detectLoginState([cookie("sessionid", "x", ".example.com")], generic).loggedIn, true);
  assert.equal(detectLoginState([cookie("theme", "dark", ".example.com")], generic).loggedIn, false);
});
