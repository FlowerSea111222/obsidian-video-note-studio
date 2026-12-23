import test from "node:test";
import assert from "node:assert/strict";
import {
  SITE_PROFILES,
  siteForUrl,
  permissionOriginsFor,
  cookieDomainsFor,
  registrableDomain,
  cookieDomainMatches,
  isLoginCookieName,
  siteForHostname,
} from "../src/lib/sites.js";

test("known platforms resolve to their profile", () => {
  assert.equal(siteForUrl("https://www.youtube.com/watch?v=abc").id, "youtube");
  assert.equal(siteForUrl("https://www.bilibili.com/video/BV1xx").id, "bilibili");
  assert.equal(siteForUrl("https://www.douyin.com/video/123").id, "douyin");
  assert.equal(siteForUrl("https://www.tiktok.com/@a/video/1").id, "tiktok");
  assert.equal(siteForUrl("https://www.zhihu.com/question/1").id, "zhihu");
  assert.equal(siteForUrl("https://pan.baidu.com/s/abc").id, "baidu");
  assert.equal(siteForUrl("https://mp.weixin.qq.com/s/abc").id, "weixin");
  assert.equal(siteForUrl("https://weibo.com/1/abc").id, "weibo");
  assert.equal(siteForUrl("https://www.xiaohongshu.com/explore/1").id, "xiaohongshu");
  assert.equal(siteForUrl("https://x.com/user/status/1").id, "x");
});

test("unknown sites fall back to a generic profile with registrable domain", () => {
  const site = siteForUrl("https://news.example.com/article/1");
  assert.equal(site.id, "generic");
  assert.equal(site.hostname, "news.example.com");
  assert.deepEqual(site.cookieDomains, ["example.com"]);
  assert.deepEqual(cookieDomainsFor(site, "https://news.example.com/article/1").sort(), ["example.com", "news.example.com"].sort());
});

test("multi-part public suffixes are handled heuristically", () => {
  assert.equal(registrableDomain("www.example.com.cn"), "example.com.cn");
  assert.equal(registrableDomain("a.b.example.co.uk"), "example.co.uk");
  assert.equal(registrableDomain("example.com"), "example.com");
});

test("permission origins include both apex and wildcard for each cookie domain", () => {
  const yt = siteForUrl("https://www.youtube.com/watch?v=1");
  const origins = permissionOriginsFor(yt, "https://www.youtube.com/watch?v=1");
  assert.ok(origins.includes("https://youtube.com/*"));
  assert.ok(origins.includes("https://*.youtube.com/*"));
  assert.ok(origins.includes("https://google.com/*"));
  assert.ok(origins.includes("https://*.google.com/*"));
});

test("cookie domain matching accepts subdomains, not sibling domains", () => {
  assert.equal(cookieDomainMatches("www.bilibili.com", ".bilibili.com"), true);
  assert.equal(cookieDomainMatches("bilibili.com", "bilibili.com"), true);
  assert.equal(cookieDomainMatches("evilbilibili.com", "bilibili.com"), false);
  assert.equal(cookieDomainMatches("passport.baidu.com", "baidu.com"), true);
});

test("login cookie recognition uses site names plus a generic heuristic", () => {
  const bili = siteForHostname("www.bilibili.com");
  assert.equal(isLoginCookieName("SESSDATA", bili), true);
  assert.equal(isLoginCookieName("bili_jct", bili), true);
  assert.equal(isLoginCookieName("buvid3", bili), true);
  assert.equal(isLoginCookieName("_gid", bili), false);
  const generic = siteForUrl("https://example.com/");
  assert.equal(isLoginCookieName("my_session_id", generic), true);
  assert.equal(isLoginCookieName("theme", generic), false);
});

test("every built-in profile has unique id, domains, and login names", () => {
  const ids = new Set();
  for (const s of SITE_PROFILES) {
    assert.ok(s.id && !ids.has(s.id), `duplicate id ${s.id}`);
    ids.add(s.id);
    assert.ok(Array.isArray(s.cookieDomains) && s.cookieDomains.length > 0, `${s.id} domains`);
    assert.ok(Array.isArray(s.loginNames) && s.loginNames.length > 0, `${s.id} login names`);
  }
});
