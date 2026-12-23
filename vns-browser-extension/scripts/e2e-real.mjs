#!/usr/bin/env node
/**
 * Real-plugin smoke test: uses the running Obsidian instance + its loopback
 * bridge (must already be running with the extension bridge enabled).
 *
 * Required env:
 *   VNS_PAIR_CODE   current pairing code shown in plugin settings
 * Optional:
 *   VNS_CDP_PORT    Obsidian remote debugging port (default 9229)
 *   VNS_VAULT_DIR   vault root for cleanup verification
 */
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EDGE = process.env.VNS_EDGE_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const CODE = process.env.VNS_PAIR_CODE || "";
const CDP_PORT = Number(process.env.VNS_CDP_PORT || 9229);
const VAULT = process.env.VNS_VAULT_DIR || "C:\\Users\\13793\\Documents\\Obsidian Vault";
if (!CODE) {
  console.error("VNS_PAIR_CODE is required");
  process.exit(2);
}

async function cdpEval(expression) {
  const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json`).then((r) => r.json());
  const page = list.find((t) => t.type === "page" && t.url.includes("obsidian.md"));
  if (!page) throw new Error("Obsidian renderer page not found");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("CDP timeout")), 10000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id !== 1) return;
      clearTimeout(timer);
      ws.close();
      if (m.result && m.result.exceptionDetails) reject(new Error(m.result.exceptionDetails.text || "CDP exception"));
      else resolve(m.result && m.result.result ? m.result.result.value : undefined);
    };
    ws.onerror = (e) => { clearTimeout(timer); reject(e); };
  });
}

const HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>真实插件联调测试文章</title><meta name="author" content="联调作者"><meta property="og:description" content="用于验证真实 Obsidian 插件桥接与落盘。"></head><body><nav>导航</nav><article><h1>真实插件联调测试文章</h1><p id="lead">第一段：这篇剪藏会通过扩展发送到本机正在运行的 Video Note Studio 插件，并写入 Obsidian 库。</p><p>第二段：如果这条内容出现在笔记里，说明扩展 → 本机桥 → 插件 → 库的完整链路是通的。</p></article><footer>页脚</footer></body></html>`;

const server = createServer((req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Set-Cookie": [
      "sessionid=real-bridge-session; Path=/; HttpOnly; SameSite=Lax",
      "theme=light; Path=/",
    ],
  });
  res.end(HTML);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const webPort = server.address().port;
const pageUrl = `http://127.0.0.1:${webPort}/real`;

const extDir = path.join(ROOT, "dist", "chrome-e2e");
await rm(extDir, { recursive: true, force: true });
await cp(path.join(ROOT, "dist", "chrome"), extDir, { recursive: true });
const manifest = JSON.parse(await readFile(path.join(extDir, "manifest.json"), "utf8"));
manifest.permissions = [...new Set([...(manifest.permissions || []), "tabs"])];
manifest.host_permissions = ["http://*/*", "https://*/*"];
manifest.optional_host_permissions = [];
await writeFile(path.join(extDir, "manifest.json"), JSON.stringify(manifest, null, 2));

const profile = await mkdtemp(path.join(os.tmpdir(), "vns-real-e2e-"));
const context = await chromium.launchPersistentContext(profile, {
  executablePath: EDGE,
  headless: true,
  viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, "--no-first-run", "--no-default-browser-check"],
});
let sw = context.serviceWorkers()[0];
if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
const extId = new URL(sw.url()).host;
const extUrl = (p) => `chrome-extension://${extId}/${p}`;
const stamp = Date.now().toString(36);
const testFolder = `Clippings/_vns-e2e-${stamp}`;
const testName = `真实联调-${stamp}`;

try {
  const target = await context.newPage();
  await target.goto(pageUrl, { waitUntil: "domcontentloaded" });
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 420, height: 820 });
  await popup.goto(extUrl("popup/popup.html"));
  const tabId = await popup.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url).id, pageUrl);
  await popup.goto(extUrl(`popup/popup.html?view=cookies&tabId=${tabId}`));
  await popup.waitForFunction(() => document.body.innerText.includes("未配对") || document.body.innerText.includes("已连接"), null, { timeout: 8000 });
  await popup.fill("#pairingCode", CODE);
  await popup.click("#pairBtn");
  await popup.waitForFunction(() => document.body.innerText.includes("已连接"), null, { timeout: 8000 });
  console.log("[real] paired with running plugin");

  await popup.click("#captureBtn");
  await popup.waitForFunction(() => document.body.innerText.includes("已抓取 2 个 Cookie"), null, { timeout: 8000 });
  await popup.click("#sendCookiesBtn");
  await popup.waitForFunction(() => document.body.innerText.includes("已发送到 Video Note Studio"), null, { timeout: 8000 });
  const saved = await cdpEval(`(() => { const p = app.plugins.plugins['video-note-studio']; const e = (p.settings.extensionCookies || {})['site:127.0.0.1']; return JSON.stringify(e ? { count: e.cookies.length, names: e.cookies.map(c => c.name), header: e.header } : null); })()`);
  const parsed = JSON.parse(saved);
  assert.ok(parsed && parsed.count === 1 && parsed.names.includes("sessionid"), `real plugin cookies: ${saved}`);
  console.log("[real] cookie stored in plugin settings");

  const popup2 = await context.newPage();
  await popup2.setViewportSize({ width: 420, height: 820 });
  await popup2.goto(extUrl("popup/popup.html"));
  const tabId2 = await popup2.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url).id, pageUrl);
  await popup2.goto(extUrl(`popup/popup.html?tabId=${tabId2}`));
  await popup2.waitForFunction(() => document.body.innerText.includes("剪藏为笔记"), null, { timeout: 8000 });
  await popup2.click("#clipBtn");
  const editor = await context.waitForEvent("page", { predicate: (p) => p.url().includes("editor/editor.html"), timeout: 12000 });
  await editor.waitForLoadState("domcontentloaded");
  await editor.waitForFunction(() => document.body.innerText.includes("保存位置"), null, { timeout: 10000 });
  await editor.fill("#folderInput", testFolder);
  await editor.fill("#noteNameInput", testName);
  await editor.click("#saveBtn");
  await editor.waitForFunction(() => document.body.innerText.includes("已保存："), null, { timeout: 10000 });
  const notePath = `${testFolder}/${testName}.md`;
  const full = path.join(VAULT, notePath);
  assert.ok(existsSync(full), `real vault note exists: ${full}`);
  const content = await readFile(full, "utf8");
  assert.match(content, /title: "真实插件联调测试文章"/);
  assert.match(content, /source: "http:\/\/127\.0\.0\.1/);
  assert.match(content, /第一段：这篇剪藏/);
  assert.ok(!content.includes("导航"));
  console.log("[real] clip written to vault", notePath);

  // Clean up through Obsidian so the metadata cache stays consistent.
  await cdpEval(`(async () => { const p = app.plugins.plugins['video-note-studio']; const f = app.vault.getAbstractFileByPath(${JSON.stringify(notePath)}); if (f) await app.vault.delete(f, true); const folder = app.vault.getAbstractFileByPath(${JSON.stringify(testFolder)}); if (folder) await app.vault.delete(folder, true); p.settings.extensionCookies = {}; await p.saveSettings(); return 'cleaned'; })()`);
  console.log("PASS real-plugin E2E：配对 / Cookie 写入真实插件设置 / 剪藏写入真实库 / 清理");
} finally {
  await context.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
  await rm(extDir, { recursive: true, force: true });
}
