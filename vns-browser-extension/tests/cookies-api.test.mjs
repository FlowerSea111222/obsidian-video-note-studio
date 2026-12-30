import test from "node:test";
import assert from "node:assert/strict";
import { siteForUrl } from "../src/lib/sites.js";

// This file intentionally sets a fake chrome API before importing cookies.js,
// so the browser-facing reader can be tested without a browser.
const queries = [];
globalThis.chrome = {
  cookies: {
    async getAll(query) {
      queries.push(query);
      return [
        { name: "sessionid", value: "secret", domain: ".example.com", path: "/", secure: true, httpOnly: true, session: false, expirationDate: 1900000000 },
        { name: "theme", value: "dark", domain: ".example.com", path: "/", secure: false, httpOnly: false, session: true },
        { name: "_ga", value: "GA1.2.123", domain: ".example.com", path: "/", secure: false, httpOnly: false, session: false, expirationDate: 1900000000 },
        { name: "_gid", value: "GA1.2.456", domain: ".example.com", path: "/", secure: false, httpOnly: false, session: true },
        { name: "other", value: "x", domain: ".other.test", path: "/", secure: false, httpOnly: false, session: true },
      ];
    },
    async getAllCookieStores() {
      return [
        { id: "firefox-default", tabIds: [1, 2] },
        { id: "firefox-container-2", tabIds: [7, 8] },
      ];
    },
  },
  permissions: { async contains() { return true; }, async request() { return true; } },
  runtime: { lastError: null },
};

const { readSiteCookies, resolveCookieStoreId, defaultSelectedKeys, toCookieHeader } = await import("../src/lib/cookies.js");

test("resolveCookieStoreId finds the container store that owns the tab", async () => {
  assert.equal(await resolveCookieStoreId(7), "firefox-container-2");
  assert.equal(await resolveCookieStoreId(999), undefined);
  assert.equal(await resolveCookieStoreId(null), undefined);
});

test("readSiteCookies passes storeId and scopes cookies to the site", async () => {
  queries.length = 0;
  const site = siteForUrl("https://www.example.com/article");
  const storeId = await resolveCookieStoreId(7);
  const res = await readSiteCookies(site, "https://www.example.com/article", { storeId });
  assert.ok(queries.length >= 1);
  assert.ok(queries.every((q) => q.storeId === "firefox-container-2"));
  assert.deepEqual(res.cookies.map((c) => c.name).sort(), ["sessionid", "theme"]);
  // 分析类 Cookie（_ga/_gid）在读出来时就被丢掉：不进确认列表，也不会发给插件
  assert.equal(res.noiseCount, 2);
  assert.ok(!res.cookies.some((c) => c.name === "_ga" || c.name === "_gid"));
  assert.equal(res.loginCount, 1);
  const selected = defaultSelectedKeys(res.cookies, site, true);
  assert.equal(selected.size, 1);
  assert.equal(toCookieHeader(res.cookies.filter((c) => selected.has(`${c.name}\u0000${c.domain}\u0000${c.path}\u0000`))), "sessionid=secret");
});
