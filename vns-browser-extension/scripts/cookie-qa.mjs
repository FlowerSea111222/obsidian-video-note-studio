#!/usr/bin/env node
/**
 * Targeted cookie-capture QA for YouTube: loads the extension with broad host
 * permissions, injects a realistic YouTube cookie jar, runs the real popup,
 * and verifies only the useful login cookies are shown by default while all
 * cookies remain available behind the "only login related" toggle.
 */
import { chromium } from "playwright-core";
import path from "node:path";
import os from "node:os";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EDGE = process.env.VNS_EDGE_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const srcExt = path.join(ROOT, "dist", "chrome");
const extDir = path.join(ROOT, "dist", "chrome-cookie-qa");
const OUT = path.join(ROOT, "docs", "screenshots");
await rm(extDir, { recursive: true, force: true });
await cp(srcExt, extDir, { recursive: true });
const manifest = JSON.parse(await readFile(path.join(extDir, "manifest.json"), "utf8"));
manifest.permissions = [...new Set([...(manifest.permissions || []), "tabs"])];
manifest.host_permissions = ["http://*/*", "https://*/*"];
manifest.optional_host_permissions = [];
await writeFile(path.join(extDir, "manifest.json"), JSON.stringify(manifest, null, 2));

const profile = await mkdtemp(path.join(os.tmpdir(), "vns-cookie-qa-"));
const context = await chromium.launchPersistentContext(profile, {
  executablePath: EDGE,
  headless: true,
  viewport: { width: 420, height: 820 },
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, "--no-first-run", "--no-default-browser-check"],
});
let sw = context.serviceWorkers()[0];
if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
const extId = new URL(sw.url()).host;
const extUrl = (p) => `chrome-extension://${extId}/${p}`;

const CORE = ["SID", "HSID", "SSID", "APISID", "SAPISID", "LOGIN_INFO", "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID", "__Secure-1PSIDTS", "__Secure-3PSIDTS"];
const NOISE = ["PREF", "YSC", "VISITOR_INFO1_LIVE", "VISITOR_PRIVACY_METADATA", "DEVICE_INFO", "NID", "AEC", "SOCS", "CONSENT", "GPS", "__Secure-1PSIDCC", "__Secure-3PSIDCC", "__Secure-UVPSID", "ST-__Secure-1PSID", "SIDCC"];

try {
  const target = await context.newPage();
  await target.goto("https://www.youtube.com/", { waitUntil: "domcontentloaded" });
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 420, height: 820 });
  await popup.goto(extUrl("popup/popup.html"));
  const tabId = await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url && t.url.startsWith("https://www.youtube.com"))?.id;
  });
  assert.ok(tabId, "YouTube tab id");
  // Seed realistic YouTube cookies through the extension cookies API.
  await popup.evaluate(async ({ core, noise }) => {
    const add = async (name, domain, value, secure, httpOnly) => {
      await chrome.cookies.set({ url: `https://${domain.replace(/^\./, "")}/`, name, value, domain, path: "/", secure, httpOnly, sameSite: "lax", expirationDate: Math.floor(Date.now() / 1000) + 86400 * 30 });
    };
    for (const n of core) await add(n, ".youtube.com", `v-${n}`, true, n === "LOGIN_INFO");
    for (const n of noise) await add(n, ".youtube.com", `v-${n}`, true, false);
  }, { core: CORE, noise: NOISE });
  await popup.goto(extUrl(`popup/popup.html?view=cookies&tabId=${tabId}`));
  await popup.waitForFunction(() => document.body.innerText.includes("抓取当前网站 Cookie"), null, { timeout: 8000 });
  await popup.click("#captureBtn");
  await popup.waitForFunction(() => document.body.innerText.includes("有用登录 Cookie"), null, { timeout: 8000 });
  const title = await popup.locator("#confirmTitle").innerText();
  assert.match(title, /已抓取 12 个有用登录 Cookie/, `title: ${title}`);
  const shown = await popup.locator(".cookie-name").allInnerTexts();
  assert.equal(shown.length, 12, `shown: ${shown.join(",")}`);
  for (const n of CORE) assert.ok(shown.includes(n), `missing core ${n}`);
  for (const n of NOISE) assert.ok(!shown.includes(n), `noise leaked ${n}`);
  assert.equal(await popup.locator(".cookie-row input:checked").count(), 12);
  const note = await popup.locator("#cookieListNote").innerText();
  assert.match(note, /已过滤掉 \d+ 个/);
  await popup.screenshot({ path: path.join(OUT, "popup-youtube-useful.png") });
  // Unchecking the toggle reveals the full 27-cookie list for manual selection.
  await popup.locator("#onlyLoginCheck").uncheck();
  const totalText = note.match(/全部 (\d+) 个/)[1];
  await popup.waitForFunction((n) => document.body.innerText.includes(`当前显示全部 ${n} 个 Cookie`), totalText, { timeout: 5000 });
  assert.equal(await popup.locator(".cookie-row").count(), Number(totalText));
  console.log("PASS YouTube Cookie QA：默认只显示 12 个核心登录 Cookie；其余 Cookie 可在取消勾选后手动选择");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
  await rm(extDir, { recursive: true, force: true });
}
