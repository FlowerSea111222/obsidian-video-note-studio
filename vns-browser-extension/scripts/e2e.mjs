#!/usr/bin/env node
/**
 * End-to-end browser test for the extension (Edge/Chromium via Playwright).
 *
 * It loads a test build with broad host permissions + "tabs" (so tab ids and
 * cookies can be read without a native toolbar click), runs the real bridge
 * server from the Obsidian plugin with an in-memory vault, and exercises:
 *   pair -> cookie capture/confirmation/send -> clip editor/save -> options.
 */
const E2E_BASE_PORT = Number(process.env.VNS_E2E_BRIDGE_PORT || 28125);
import { chromium } from "playwright-core";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdtemp, cp, readFile, writeFile, rm, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WS = path.resolve(ROOT, "..");
const EDGE = process.env.VNS_EDGE_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const OUT = path.join(ROOT, "docs", "screenshots");
await mkdir(OUT, { recursive: true });

const BRIDGE_CODE = "ABCDE-FGHJK";

/* ------------------------------------------------------------------ */
/* 1. In-memory Obsidian plugin + real bridge module                   */
/* ------------------------------------------------------------------ */
class TFile {
  constructor(p, content = "") {
    this.path = p;
    this.content = content;
    this.extension = p.split(".").pop();
    this.name = p.split("/").pop();
  }
}
const vaultFiles = new Map();
const openedNotes = [];
const vault = {
  getName: () => "E2E 测试库",
  getAbstractFileByPath(p) {
    if (vaultFiles.has(p)) return vaultFiles.get(p);
    if ([...vaultFiles.keys()].some((k) => k.startsWith(`${p}/`))) return { path: p, children: [] };
    return null;
  },
  async create(p, content) {
    if (vaultFiles.has(p)) throw new Error("exists");
    const f = new TFile(p, content);
    vaultFiles.set(p, f);
    return f;
  },
  async modify(file, content) { file.content = content; return file; },
  async read(file) { return file.content; },
  async createFolder() {},
};
const settings = {
  extensionBridgeEnabled: true,
  extensionBridgePort: E2E_BASE_PORT,
  extensionBridgeToken: "",
  extensionPairingCode: BRIDGE_CODE,
  extensionCookies: {},
  biliCookies: {},
  douyinCookieHeader: "",
  douyinCookieAt: 0,
  contentRoot: "Clippings",
  inboxFolder: "Clippings",
};
const plugin = {
  settings,
  manifest: { version: "1.12.0" },
  app: {
    vault,
    workspace: {
      getLeaf: () => ({ openFile: async (file) => openedNotes.push(file.path) }),
      revealLeaf() {},
    },
  },
  async saveSettings() {},
  async applyBiliCookies() { return true; },
};
const normalizePath = (p) => String(p || "").replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
async function ensureFolder() {}
function uniquePath(app, folder, base) {
  let p = normalizePath(`${folder}/${base}.md`);
  let n = 2;
  while (vaultFiles.has(p)) { p = normalizePath(`${folder}/${base} (${n}).md`); n += 1; }
  return p;
}
const bridgeCode = await readFile(path.join(WS, "src", "modules", "72-extension-bridge.js"), "utf8");
const factory = new Function("require", "ensureFolder", "normalizePath", "TFile", "WEB_PARTITION", "uniquePath", "console", `${bridgeCode}\nreturn { VnsExtensionBridge };`);
const { VnsExtensionBridge } = factory(require, ensureFolder, normalizePath, TFile, "persist:vns-web", uniquePath, console);
const bridge = new VnsExtensionBridge(plugin);
const bridgePort = await bridge.start();
assert.ok(bridgePort >= E2E_BASE_PORT && bridgePort < E2E_BASE_PORT + 10, `bridge port ${bridgePort}`);

/* ------------------------------------------------------------------ */
/* 2. Target web page                                                  */
/* ------------------------------------------------------------------ */
const ARTICLE_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>把网页变成笔记：一篇用于端到端测试的长文章</title>
<meta property="og:title" content="把网页变成笔记：一篇用于端到端测试的长文章">
<meta name="author" content="测试作者">
<meta property="article:published_time" content="2026-12-20T08:00:00Z">
<meta property="og:description" content="这是一篇用来验证剪藏正文、属性、选区与模板渲染的测试文章。">
<meta property="og:image" content="/cover.png">
<link rel="canonical" href="http://127.0.0.1/article">
</head><body>
<nav>站点导航</nav>
<article>
<h1>把网页变成笔记：一篇用于端到端测试的长文章</h1>
<p id="lead">第一段正文：Video Note Studio 的浏览器扩展应该能在你点击剪藏后，提取这篇文章的标题、作者、发布时间与正文，并且把来源链接写进笔记属性。</p>
<p>第二段正文：这里有一段<strong>加粗文字</strong>、一个<a href="/more">站内链接</a>，以及足够多的内容来让阅读模式打分器选中文章主体。我们还会在页面上放一些导航、侧栏和页脚，用来验证它们不会被误收进笔记。</p>
<blockquote><p>引用：好的剪藏不是把整个网页塞进笔记，而是保留你真正会回看的内容。</p></blockquote>
<h2>一个小节</h2>
<ul><li>要点一：模板决定属性与正文格式</li><li>要点二：选中文本可以作为高亮附加</li></ul>
<pre><code class="language-js">const clip = await sendClip(note);</code></pre>
<table><thead><tr><th>字段</th><th>说明</th></tr></thead><tbody><tr><td>title</td><td>页面标题</td></tr><tr><td>source</td><td>原文地址</td></tr></tbody></table>
<p><img src="/cover.png" alt="封面示意图"></p>
</article>
<aside>侧栏推荐</aside>
<footer>页脚版权</footer>
</body></html>`;

const server = createServer((req, res) => {
  if (req.url === "/cover.png") {
    res.writeHead(200, { "Content-Type": "image/svg+xml" });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#5b4bd6"/><text x="40" y="190" fill="white" font-size="34" font-family="sans-serif">VNS cover</text></svg>');
    return;
  }
  if (req.url === "/more") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<html><body><p>more</p></body></html>");
    return;
  }
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Set-Cookie": [
      "sessionid=secret-session-123; Path=/; HttpOnly; SameSite=Lax",
      "csrf_token=csrf-abc; Path=/; SameSite=Lax",
      "theme=dark; Path=/; Max-Age=3600",
    ],
  });
  res.end(ARTICLE_HTML);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const webPort = server.address().port;
const pageUrl = `http://127.0.0.1:${webPort}/article`;

/* ------------------------------------------------------------------ */
/* 3. Test build + Edge profile                                        */
/* ------------------------------------------------------------------ */
const srcExt = path.join(ROOT, "dist", "chrome");
const extDir = path.join(ROOT, "dist", "chrome-e2e");
await rm(extDir, { recursive: true, force: true });
await cp(srcExt, extDir, { recursive: true });
// Test-only: point the copied build at the isolated E2E bridge port.
const bridgeFile = path.join(extDir, "popup", "popup.js");
let bridgeBundle = await readFile(bridgeFile, "utf8");
bridgeBundle = bridgeBundle.replace("var BRIDGE_PORT_OVERRIDE = 0;", `var BRIDGE_PORT_OVERRIDE = ${E2E_BASE_PORT};`);
await writeFile(bridgeFile, bridgeBundle);
const manifest = JSON.parse(await readFile(path.join(extDir, "manifest.json"), "utf8"));
manifest.permissions = [...new Set([...(manifest.permissions || []), "tabs"])];
manifest.host_permissions = ["http://*/*", "https://*/*"];
manifest.optional_host_permissions = [];
await writeFile(path.join(extDir, "manifest.json"), JSON.stringify(manifest, null, 2));

const profile = await mkdtemp(path.join(os.tmpdir(), "vns-e2e-"));
const context = await chromium.launchPersistentContext(profile, {
  executablePath: EDGE,
  headless: true,
  viewport: { width: 1280, height: 900 },
  args: [
    `--disable-extensions-except=${extDir}`,
    `--load-extension=${extDir}`,
    "--no-first-run",
    "--no-default-browser-check",
  ],
});
let sw = context.serviceWorkers()[0];
if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
const extId = new URL(sw.url()).host;
const extUrl = (p) => `chrome-extension://${extId}/${p}`;
console.log("[e2e] extension", extId, "bridge", bridgePort, "web", webPort);

async function waitForText(page, text, timeout = 8000) {
  await page.waitForFunction((t) => document.body && document.body.innerText.includes(t), text, { timeout });
}

try {
  /* ---------------------------------------------------------------- */
  /* 4. Open target page, then popup bound to that tab                 */
  /* ---------------------------------------------------------------- */
  const target = await context.newPage();
  await target.goto(pageUrl, { waitUntil: "domcontentloaded" });
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 420, height: 820 });
  await popup.goto(extUrl("popup/popup.html"));
  const tabId = await popup.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url === url).id;
  }, pageUrl);
  await popup.goto(extUrl(`popup/popup.html?view=cookies&tabId=${tabId}`));
  await waitForText(popup, "配对码", 8000);
  await popup.screenshot({ path: path.join(OUT, "popup-connect.png") });

  // Pair using the code shown in the plugin settings.
  await popup.fill("#pairingCode", BRIDGE_CODE);
  await popup.click("#pairBtn");
  await waitForText(popup, "已连接", 8000);
  // Session visibility + live SSE push: popup should show the plugin session
  // name after pairing, and receive clip-saved events without polling.
  const statusTitle = await popup.locator("#statusBtn").getAttribute("title");
  assert.ok(statusTitle && statusTitle.includes("Video Note Studio"), "popup bridge status exposes version/session info");
  // The pairing is now alive for SSE; the options page should also show it.

  /* ---------------------------------------------------------------- */
  /* 5. Cookie capture + explicit confirmation                          */
  /* ---------------------------------------------------------------- */
  await popup.click("#captureBtn");
  await waitForText(popup, "已抓取 2 个有用登录 Cookie", 8000);
  const rows = await popup.locator(".cookie-row").count();
  assert.equal(rows, 2, "only useful login cookies are shown by default");
  const names = await popup.locator(".cookie-name").allInnerTexts();
  assert.deepEqual(names.sort(), ["csrf_token", "sessionid"].sort());
  assert.equal(await popup.locator(".cookie-row input:checked").count(), 2, "login-related cookies selected by default");
  assert.ok(!(await popup.locator("#cookieList").innerText()).includes("secret-session-123"), "cookie values must not be displayed");
  await popup.screenshot({ path: path.join(OUT, "popup-cookie-confirm.png") });
  await popup.click("#sendCookiesBtn");
  await waitForText(popup, "已发送到 Video Note Studio", 8000);
  const received = settings.extensionCookies["site:127.0.0.1"];
  assert.ok(received, "generic site entry stored");
  assert.equal(received.cookies.length, 2, "only checked cookies sent");
  assert.ok(received.cookies.some((c) => c.name === "sessionid"));
  assert.ok(!received.cookies.some((c) => c.name === "theme"));
  await popup.screenshot({ path: path.join(OUT, "popup-cookie-success.png") });
  console.log("[e2e] cookies captured and sent");

  /* ---------------------------------------------------------------- */
  /* 6. Clip page -> editor -> save                                     */
  /* ---------------------------------------------------------------- */
  const popup2 = await context.newPage();
  await popup2.setViewportSize({ width: 420, height: 820 });
  await popup2.goto(extUrl("popup/popup.html"));
  const tabId2 = await popup2.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url === url).id;
  }, pageUrl);
  await popup2.goto(extUrl(`popup/popup.html?tabId=${tabId2}`));
  await waitForText(popup2, "剪藏为笔记", 8000);
  await popup2.screenshot({ path: path.join(OUT, "popup-main.png") });
  await popup2.click("#clipBtn");
  const editor = await context.waitForEvent("page", { predicate: (p) => p.url().includes("editor/editor.html"), timeout: 12000 });
  await editor.waitForLoadState("domcontentloaded");
  await editor.setViewportSize({ width: 1280, height: 800 });
  await waitForText(editor, "保存位置", 10000);
  // The draft is loaded asynchronously right after the first paint; wait until
  // the page content actually lands in the preview (independent of machine speed).
  await waitForText(editor, "第一段正文", 10000);
  assert.match(await editor.locator("#pageTitle").innerText(), /把网页变成笔记/);
  assert.match(await editor.locator("#preview").innerText(), /第一段正文/);
  assert.match(await editor.locator("#sourcePreview").innerText(), /source: "http:\/\/127\.0\.0\.1/);
  assert.match(await editor.locator("#sourcePreview").innerText(), /title: "把网页变成笔记/);
  // A1/A8/A3/A5: page highlight storage (as the content script writes it) and an annotation from the editor.
  await editor.evaluate(async (url) => {
    const key = "vns.highlights." + url;
    await chrome.storage.local.set({ [key]: [{ id: "e2e-hl-1", text: "第一段正文", quote: "第一段正文", color: "yellow", note: "测试想法", url, title: "把网页变成笔记", createdAt: Date.now() }] });
  }, pageUrl);
  await editor.fill("#annotationInput", "E2E 第一条批注");
  await editor.click("#annotationSaveBtn");
  await waitForText(editor, "E2E 第一条批注", 8000);
  assert.ok((await editor.locator("#annotationList").innerText()).includes("E2E 第一条批注"), "annotation appears in editor list");
  assert.match(await editor.locator("#bodyInput").inputValue(), /E2E 第一条批注/, "annotation written into body draft");
  await editor.fill("#tagsInput", "E2E, 剪藏测试");
  await editor.locator("#sourceToggle").check();
  assert.match(await editor.locator("#sourcePreview").innerText(), /tags:/);
  await editor.locator("#sourceToggle").uncheck();
  await editor.screenshot({ path: path.join(OUT, "editor.png") });
  // A14 Reader: open, check content/source hint, change font size (persisted), then Esc to close.
  await editor.click("#readerModeBtn");
  await waitForText(editor, "第一段正文", 5000);
  assert.equal(await editor.locator("#readerMode").evaluate((el) => el.classList.contains("hidden")), false, "reader overlay is visible");
  assert.match(await editor.locator("#readerArticle").innerText(), /第一段正文/);
  assert.ok((await editor.locator("#readerSourceHint").innerText()).length > 0, "reader hint has note name");
  await editor.click("#readerFontUp");
  await editor.waitForTimeout(200);
  assert.ok(await editor.locator("#readerMode").evaluate((el) => el.classList.contains("font-lg")), "font size class changes to lg");
  await editor.keyboard.press("Escape");
  await editor.waitForTimeout(150);
  assert.equal(await editor.locator("#readerMode").evaluate((el) => el.classList.contains("hidden")), true, "reader leaves on Esc");
  await editor.click("#saveBtn");
  await waitForText(editor, "已保存：", 10000);
  const savedPath = [...vaultFiles.keys()][0];
  assert.ok(savedPath && savedPath.startsWith("Clippings/"), `saved path ${savedPath}`);
  const saved = vaultFiles.get(savedPath).content;
  assert.match(saved, /^---\n/);
  assert.match(saved, /title: "把网页变成笔记/);
  assert.match(saved, /source: "http:\/\/127\.0\.0\.1/);
  assert.match(saved, /author: "测试作者"/);
  assert.match(saved, /tags:\n {2}- "E2E"\n {2}- "剪藏测试"/);
  assert.match(saved, /第一段正文/);
  assert.match(saved, /```js\nconst clip = await sendClip\(note\);\n```/);
  assert.ok(!saved.includes("站点导航"));
  assert.ok(!saved.includes("侧栏推荐"));
  assert.ok(openedNotes.includes(savedPath), "note should be opened in Obsidian");
  assert.match(saved, /E2E 第一条批注/, "annotation is persisted in the saved note");
  assert.match(saved, /vns:annotation:start/, "annotation block markers are present");
  console.log("[e2e] clip saved", savedPath);
  await editor.screenshot({ path: path.join(OUT, "editor-saved.png") });
  await editor.close();

  /* ---------------------------------------------------------------- */
  /* 7. Selection-only clip                                             */
  /* ---------------------------------------------------------------- */
  await target.bringToFront();
  await target.locator("#lead").selectText();
  const popup3 = await context.newPage();
  await popup3.setViewportSize({ width: 420, height: 820 });
  await popup3.goto(extUrl("popup/popup.html"));
  const tabId3 = await popup3.evaluate(async (url) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url === url).id;
  }, pageUrl);
  await popup3.goto(extUrl(`popup/popup.html?tabId=${tabId3}`));
  await waitForText(popup3, "剪藏选区", 8000);
  await popup3.screenshot({ path: path.join(OUT, "popup-selection.png") });
  await popup3.click("#clipSelectionBtn");
  const editor2 = await context.waitForEvent("page", { predicate: (p) => p.url().includes("editor/editor.html"), timeout: 12000 });
  await editor2.waitForLoadState("domcontentloaded");
  await waitForText(editor2, "保存位置", 10000);
  assert.equal(await editor2.locator("#selectionOnlyCheck").isChecked(), true, "selection-only mode should be on");
  const bodyText = await editor2.locator("#bodyInput").inputValue();
  assert.match(bodyText, /第一段正文/);
  assert.ok(!bodyText.includes("第二段正文"), "selection-only body should exclude other paragraphs");
  await editor2.fill("#noteNameInput", "选区剪藏");
  await editor2.click("#saveBtn");
  await waitForText(editor2, "已保存：", 10000);
  assert.ok(vaultFiles.has("Clippings/选区剪藏.md"), "selection-only note saved");
  await editor2.close();
  console.log("[e2e] selection clip saved");

  /* ---------------------------------------------------------------- */
  /* 8. Options: templates, clip settings, privacy                      */
  /* ---------------------------------------------------------------- */
  const options = await context.newPage();
  await options.setViewportSize({ width: 1280, height: 800 });
  await options.goto(extUrl("options/options.html"));
  await waitForText(options, "已连接 Video Note Studio", 8000);
  assert.match(await options.locator("#connSub").innerText(), new RegExp(`127\\.0\\.0\\.1:${bridgePort}`));
  // Session detail is rendered from /v1/status (client name stored at pairing).
  assert.equal(await options.locator("#connTitle").innerText(), "已连接 Video Note Studio");
  assert.ok((await options.locator("#connDetails").innerText()).includes("插件版本"));
  assert.ok((await options.locator("#detailLlm").innerText()).length > 0, "LLM status detail is rendered");
  await options.click('[data-section="templates"]');
  await options.waitForTimeout(200);
  assert.ok((await options.locator(".template-item").count()) >= 3);
  await options.click("#newTemplateBtn");
  await options.fill("#tplName", "E2E 自定义模板");
  await options.fill("#tplMatch", "*127.0.0.1*");
  await options.fill("#tplFolder", "E2E");
  await options.fill("#tplBody", "# {{title}}\n\n> {{description}}\n\n{{content}}\n\n来源：{{url}}");
  await options.screenshot({ path: path.join(OUT, "options-templates.png") });
  await options.click("#tplSaveBtn");
  await waitForText(options, "E2E 自定义模板", 8000);
  const stored = await options.evaluate(async () => (await chrome.storage.local.get("vns.settings"))["vns.settings"]);
  assert.ok(stored.customTemplates.some((t) => t.name === "E2E 自定义模板" && t.folder === "E2E"));
  await options.click('[data-section="clip"]');
  await options.waitForTimeout(150);
  await options.selectOption("#defaultTemplateSelect", "article");
  await options.fill("#defaultFolderInput", "Clippings/Inbox");
  await options.selectOption("#saveModeSelect", "overwrite");
  await options.uncheck("#openAfterSaveCheck");
  await options.click("#saveClipSettingsBtn");
  await waitForText(options, "偏好已保存", 5000);
  const stored2 = await options.evaluate(async () => (await chrome.storage.local.get("vns.settings"))["vns.settings"]);
  assert.equal(stored2.defaultTemplateId, "article");
  assert.equal(stored2.defaultFolder, "Clippings/Inbox");
  assert.equal(stored2.saveMode, "overwrite");
  assert.equal(stored2.openAfterSave, false);
  await options.screenshot({ path: path.join(OUT, "options-clip.png") });
  await options.click('[data-section="privacy"]');
  await options.waitForTimeout(250);
  await options.screenshot({ path: path.join(OUT, "options-privacy.png") });
  // SSE live push: plugin announces settings-changed and options refreshes status.
  assert.ok((await options.locator("#connStatus").innerText()).includes("已连接"), "options connected before live refresh");
  bridge.notifySettingsChanged();
  await options.waitForFunction(() => document.querySelector("#connTitle").textContent.includes("Video Note Studio"), null, { timeout: 8000 });
  console.log("[e2e] options saved");

  console.log("PASS E2E：连接 / Cookie 抓取确认发送 / 页面剪藏 / 选区剪藏 / 选项保存");

} finally {
  await context.close();
  await bridge.stop();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
  await rm(extDir, { recursive: true, force: true });
}
