// Standalone integration test for the loopback bridge in 72-extension-bridge.js.
// It evaluates the module with a tiny in-memory Obsidian vault stub, starts the
// real HTTP server on loopback, and exercises pairing / auth / cookies / clips.
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const code = fs.readFileSync(path.join(ROOT, "src/modules/72-extension-bridge.js"), "utf8");

class TFile {
  constructor(path, content = "") {
    this.path = path;
    this.content = content;
    this.extension = path.split(".").pop();
    this.name = path.split("/").pop();
  }
}

const vaultFiles = new Map();
const opened = [];
const vault = {
  getName: () => "测试库",
  getMarkdownFiles() {
    return [...vaultFiles.values()].filter((f) => f.extension === "md");
  },
  async cachedRead(file) {
    return file.content;
  },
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
  async modify(file, content) {
    file.content = content;
    return file;
  },
  async read(file) {
    return file.content;
  },
  async createBinary(p, bytes) {
    if (vaultFiles.has(p)) throw new Error("exists");
    const f = new TFile(p, "[binary:" + Buffer.from(bytes).length + "]");
    vaultFiles.set(p, f);
    return f;
  },
  async createFolder() {},
};

const workspace = {
  getLeaf: () => ({ openFile: async (file) => opened.push(file.path) }),
  revealLeaf() {},
};

const settings = {
  extensionBridgeEnabled: true,
  extensionBridgePort: 28325,
  extensionBridgeToken: "",
  extensionPairingCode: "",
  extensionCookies: {},
  biliCookies: {},
  douyinCookieHeader: "",
  douyinCookieAt: 0,
  contentRoot: "Clippings",
  inboxFolder: "Clippings",
};

let saves = 0;
const plugin = {
  settings,
  manifest: { version: "1.12.0" },
  app: { vault, workspace },
  async saveSettings() { saves += 1; },
  async applyBiliCookies() { return true; },
};

function normalizePath(p) {
  return String(p || "").replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
}
async function ensureFolder() {}
function uniquePath(app, folder, base) {
  let p = normalizePath(`${folder}/${base}.md`);
  let n = 2;
  while (vaultFiles.has(p)) {
    p = normalizePath(`${folder}/${base} (${n}).md`);
    n += 1;
  }
  return p;
}

const factory = new Function(
  "require", "ensureFolder", "normalizePath", "TFile", "WEB_PARTITION", "uniquePath", "console",
  `${code}\nreturn { VnsExtensionBridge };`,
);
const { VnsExtensionBridge } = factory(require, ensureFolder, normalizePath, TFile, "persist:vns-web", uniquePath, console);
const bridge = new VnsExtensionBridge(plugin);

const ORIGIN = "chrome-extension://abcdefghijklmnop";
const H = { Origin: ORIGIN, "Content-Type": "application/json" };

async function req(port, method, p, { token = "", body = null, headers = {} } = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, {
    method,
    headers: { ...H, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  let data;
  try { data = await res.json(); } catch (e) { data = null; }
  return { status: res.status, data, headers: res.headers };
}

(async () => {
  const port = await bridge.start();
  assert.ok(port >= 28325 && port < 28335, "bridge should bind a loopback port");
  assert.ok(settings.extensionPairingCode, "pairing code generated");
  assert.ok(settings.extensionBridgeToken.length >= 32, "bearer token generated");
  assert.equal(saves, 1, "secrets saved once");

  // Ping is public and identifies the app.
  let r = await req(port, "GET", "/v1/ping");
  assert.equal(r.status, 200);
  assert.equal(r.data.app, "video-note-studio");
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);

  // A normal website origin is rejected, including preflight.
  r = await req(port, "GET", "/v1/ping", { headers: { Origin: "https://evil.example" } });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "BAD_ORIGIN");
  r = await req(port, "OPTIONS", "/v1/status", { headers: { Origin: "https://evil.example" } });
  assert.equal(r.status, 403);

  // Preflight from the extension origin works.
  r = await req(port, "OPTIONS", "/v1/cookies");
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);

  // Wrong pairing code.
  r = await req(port, "POST", "/v1/pair", { body: { code: "WRONG-CODE" } });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "BAD_PAIRING_CODE");

  // Correct pairing code (case / hyphen insensitive).
  r = await req(port, "POST", "/v1/pair", { body: { code: settings.extensionPairingCode.toLowerCase().replace("-", ""), client: { name: "自动化测试扩展", version: "9.9.9", id: "test-ext" } } });
  assert.equal(r.status, 200);
  const token = r.data.token;
  assert.equal(token, settings.extensionBridgeToken);
  assert.equal(r.data.status.vault, "测试库");
  assert.ok(!JSON.stringify(r.data.status).includes(token), "token is not echoed in status payload");

  // Auth required.
  r = await req(port, "GET", "/v1/status");
  assert.equal(r.status, 401);
  r = await req(port, "GET", "/v1/status", { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.cookies.sites, 0);

  // Save cookies (Bilibili path also updates biliCookies).
  const cookies = [
    { name: "SESSDATA", value: "secret-sess", domain: ".bilibili.com", path: "/", secure: true, httpOnly: true, session: false, expirationDate: 1900000000 },
    { name: "bili_jct", value: "secret-jct", domain: ".bilibili.com", path: "/", secure: false, httpOnly: false, session: false, expirationDate: 1900000000 },
    { name: "buvid3", value: "secret-buvid", domain: ".bilibili.com", path: "/", secure: false, httpOnly: false, session: true },
  ];
  r = await req(port, "POST", "/v1/cookies", {
    token,
    body: { site: { id: "bilibili", label: "哔哩哔哩", hostname: "www.bilibili.com" }, url: "https://www.bilibili.com/", cookies },
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.stored, 3);
  assert.equal(settings.biliCookies.SESSDATA, "secret-sess");
  assert.equal(settings.extensionCookies.bilibili.cookies.length, 3);
  assert.equal(settings.extensionCookies.bilibili.header, "SESSDATA=secret-sess; bili_jct=secret-jct; buvid3=secret-buvid");

  // Metadata never contains cookie values.
  r = await req(port, "GET", "/v1/cookies", { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.cookies[0].count, 3);
  assert.ok(!JSON.stringify(r.data).includes("secret-sess"));
  assert.ok(!JSON.stringify(r.data).includes("secret-jct"));

  // Cookie save rejects empty payloads.
  r = await req(port, "POST", "/v1/cookies", { token, body: { site: { id: "generic", hostname: "example.com" }, cookies: [] } });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "EMPTY_COOKIES");

  // Save a clip: creates folder / note and opens it.
  const markdown = '---\ntitle: "测试剪藏"\nsource: "https://example.com/a"\n---\n\n正文 **内容**\n';
  r = await req(port, "POST", "/v1/clips", {
    token,
    body: { title: "测试剪藏", folder: "Clippings/../sub", filename: "测试剪藏", markdown, mode: "create", open: true },
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.path, "Clippings/sub/测试剪藏.md");
  assert.equal(r.data.created, true);
  assert.ok(vaultFiles.get("Clippings/sub/测试剪藏.md").content.includes("正文 **内容**"));
  assert.deepEqual(opened, ["Clippings/sub/测试剪藏.md"]);

  // A second create gets a unique name, never overwrites.
  r = await req(port, "POST", "/v1/clips", {
    token,
    body: { title: "测试剪藏", folder: "Clippings/sub", filename: "测试剪藏", markdown, mode: "create", open: false },
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.path, "Clippings/sub/测试剪藏 (2).md");

  // Overwrite.
  r = await req(port, "POST", "/v1/clips", {
    token,
    body: { title: "测试剪藏", folder: "Clippings/sub", filename: "测试剪藏", markdown: markdown.replace("正文", "覆盖后的正文"), mode: "overwrite", open: false },
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.updated, true);
  assert.ok(vaultFiles.get("Clippings/sub/测试剪藏.md").content.includes("覆盖后的正文"));

  // Append strips the incoming frontmatter and keeps the original note header.
  r = await req(port, "POST", "/v1/clips", {
    token,
    body: { title: "测试剪藏", folder: "Clippings/sub", filename: "测试剪藏", markdown: markdown.replace("正文", "追加段落"), mode: "append", open: false },
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.updated, true);
  const appended = vaultFiles.get("Clippings/sub/测试剪藏.md").content;
  assert.ok(appended.includes("追加段落"));
  assert.equal((appended.match(/^---$/gm) || []).length, 2, "append should not add another frontmatter block");

  // Empty clip rejected.
  r = await req(port, "POST", "/v1/clips", { token, body: { markdown: "   ", folder: "Clippings" } });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "EMPTY_CLIP");

  // Open existing / missing.
  r = await req(port, "POST", "/v1/open", { token, body: { path: "Clippings/sub/测试剪藏.md" } });
  assert.equal(r.status, 200);
  r = await req(port, "POST", "/v1/open", { token, body: { path: "Clippings/missing.md" } });
  assert.equal(r.status, 404);

  // AI note generation: the bridge borrows the plugin's own LLM settings, but the
  // test never touches the real network (requestUrl is replaced by a fake).
  const seenRequests = [];
  async function fakeRequestUrl(opts) {
    const body = JSON.parse(opts.body || "{}");
    seenRequests.push({ url: opts.url, headers: opts.headers || {}, body });
    if (String(opts.url).includes("boom")) return { status: 500, json: { error: { message: "boom" } }, text: "" };
    return {
      status: 200,
      json: { choices: [{ message: { content: "## 概要\n测试概要\n## 要点\n- 要点一\n## 标签\n测试标签\n" } }] },
      text: "",
    };
  }
  const PROMPTS = {
    SYSTEM_NOTE: "你是严谨的中文视频笔记编辑。",
    SYSTEM_NOTE_LIGHT: "你是严谨的中文笔记助手。",
    DEFAULT_PROMPT_DEEP_TS: "VIDEO_PROMPT",
    DEFAULT_PROMPT_DEEP_ARTICLE: "ARTICLE_PROMPT",
    AUTO_MARK_START: "<!-- vns:auto:start -->",
    AUTO_MARK_END: "<!-- vns:auto:end -->",
  };
  const fakeDetectLink = (raw) => {
    const u = String(raw || "");
    if (/youtube\.com|youtu\.be/.test(u)) return { kind: "youtube", id: "YT1", url: u };
    if (/bilibili\.com|b23\.tv/.test(u)) return { kind: "bilibili", id: "BV1", url: u };
    return { kind: "html", id: "", url: u };
  };
  const factoryWithPrompts = new Function(
    "require", "ensureFolder", "normalizePath", "TFile", "WEB_PARTITION", "uniquePath", "console",
    "detectLink", "requestUrlTimeout",
    ...Object.keys(PROMPTS),
    `${code}\nreturn { VnsExtensionBridge };`,
  );
  const noteSettings = {
    ...settings,
    llmBaseUrl: "http://127.0.0.1:4999/v1",
    llmApiKey: "sk-test-secret",
    llmModel: "deepseek-chat",
    noteModel: "",
    magpieEnabled: false,
    autoTags: true,
    deepNotes: true,
    extraFrontmatter: "type: Clippings",
  };
  const notePlugin = { ...plugin, settings: noteSettings, hasLlm: () => !!(noteSettings.magpieEnabled || noteSettings.llmApiKey) };
  const { VnsExtensionBridge: BridgeWithPrompts } = factoryWithPrompts(
    require, ensureFolder, normalizePath, TFile, "persist:vns-web", uniquePath, console,
    fakeDetectLink, fakeRequestUrl, ...Object.values(PROMPTS),
  );
  const noteBridge = new BridgeWithPrompts(notePlugin);
  const cfg = noteBridge._noteConfigPayload();
  assert.equal(cfg.enabled, true);
  assert.ok(!JSON.stringify(cfg).includes("sk-test-secret"), "config never leaks the API key");
  assert.equal(cfg.extraFrontmatter, "type: Clippings");
  assert.equal(cfg.autoBlock.start, "<!-- vns:auto:start -->");
  assert.equal(cfg.system, PROMPTS.SYSTEM_NOTE, "system prompt comes from the plugin");
  assert.equal(cfg.videoPrompt, PROMPTS.DEFAULT_PROMPT_DEEP_TS);
  assert.equal(cfg.articlePrompt, PROMPTS.DEFAULT_PROMPT_DEEP_ARTICLE);
  assert.equal(cfg.model, "deepseek-chat");

  // Direct call of the note generator with the fake requestUrl.
  const noteRes = await noteBridge._generateNote({ kind: "video", material: "材料内容", title: "标题", url: "https://example.com/v" });
  assert.ok(noteRes.markdown.includes("## 概要"));
  assert.equal(noteRes.kind, "video");
  assert.equal(seenRequests.length, 1);
  assert.equal(seenRequests[0].url, "http://127.0.0.1:4999/v1/chat/completions");
  assert.equal(seenRequests[0].headers.Authorization, "Bearer sk-test-secret");
  assert.equal(seenRequests[0].body.model, "deepseek-chat");
  assert.equal(seenRequests[0].body.messages[0].content, PROMPTS.SYSTEM_NOTE);
  assert.ok(String(seenRequests[0].body.messages[1].content).includes("VIDEO_PROMPT"));
  assert.ok(String(seenRequests[0].body.messages[1].content).includes("材料内容"));
  assert.ok(!JSON.stringify(seenRequests[0].body).includes("sk-test-secret"), "api key only in header");
  const artRes = await noteBridge._generateNote({ kind: "article", material: "文章内容", title: "文章" });
  assert.ok(String(seenRequests[1].body.messages[1].content).includes("ARTICLE_PROMPT"));
  assert.equal(artRes.kind, "article");
  await assert.rejects(() => noteBridge._generateNote({ kind: "video", material: "  " }), (e) => e.code === "EMPTY_MATERIAL");

  // Magpie route uses magpieBaseUrl without the API key.
  noteSettings.magpieEnabled = true;
  noteSettings.magpieBaseUrl = "http://127.0.0.1:3425/v1";
  noteSettings.magpieModel = "magpie-model";
  await noteBridge._generateNote({ kind: "article", material: "文章内容" });
  assert.equal(seenRequests[2].url, "http://127.0.0.1:3425/v1/chat/completions");
  assert.equal(seenRequests[2].headers.Authorization, undefined);
  assert.equal(seenRequests[2].body.model, "magpie-model");
  noteSettings.magpieEnabled = false;

  // Upstream HTTP error is reported as LLM_HTTP_ERROR.
  noteSettings.llmBaseUrl = "http://boom/v1";
  await assert.rejects(() => noteBridge._generateNote({ kind: "article", material: "x" }), (e) => e.code === "LLM_HTTP_ERROR" && e.status === 502);
  noteSettings.llmBaseUrl = "http://127.0.0.1:4999/v1";

  // 视频 URL → 插件同款笔记：插件自己取字幕，再走同一套 /chat/completions。
  notePlugin.fetchTranscript = async (link) => [[0, "第一段讲要点"], [75, "第二段给结论"]];
  const beforeReqs = seenRequests.length;
  const urlRes = await noteBridge._generateNoteFromUrl({ url: "https://www.bilibili.com/video/BV1xx411c7mD?p=2", title: "视频标题" });
  assert.equal(urlRes.kind, "video");
  assert.ok(urlRes.markdown.includes("## 概要"));
  const urlReq = seenRequests[beforeReqs];
  assert.equal(urlReq.body.model, "deepseek-chat");
  assert.ok(String(urlReq.body.messages[1].content).includes("[00:00] 第一段讲要点"));
  assert.ok(String(urlReq.body.messages[1].content).includes("[01:15] 第二段给结论"));
  assert.ok(String(urlReq.body.messages[1].content).includes("VIDEO_PROMPT"));
  await assert.rejects(() => noteBridge._generateNoteFromUrl({ url: "https://example.com/post" }), (e) => e.code === "UNSUPPORTED_URL");
  notePlugin.fetchTranscript = async () => [];
  await assert.rejects(() => noteBridge._generateNoteFromUrl({ url: "https://www.youtube.com/watch?v=abc" }), (e) => e.code === "NO_TRANSCRIPT");

  // Stub plugin is not LLM-configured: the route says NO_LLM (not a crash).
  r = await req(port, "POST", "/v1/note", { token, body: { kind: "video", material: "x" } });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "NO_LLM");

  // 剪藏带图片：图片保存到 <目录>/_附件/ 并改写 Markdown 链接
  const imgMarkdown = "---\ntitle: 带图剪藏\n---\n\n![图](https://images.example.com/a.png)\n";
  r = await req(port, "POST", "/v1/clips", {
    token,
    body: {
      title: "带图剪藏", folder: "Clippings", filename: "带图剪藏", mode: "create", open: false,
      markdown: imgMarkdown,
      images: [{ url: "https://images.example.com/a.png", filename: "a.png", mime: "image/png", base64: Buffer.from("PNGDATA").toString("base64") }],
    },
  });
  assert.equal(r.status, 200);
  const clipWithImg = vaultFiles.get("Clippings/带图剪藏.md");
  assert.ok(clipWithImg, "带图剪藏笔记已写入");
  assert.ok(clipWithImg.content.includes("_附件/a.png"), "图片链接改写为库内 _附件");
  assert.ok(vaultFiles.has("Clippings/_附件/a.png"), "图片已保存到 _附件");

  // A7: 追问（kind=ask）与带引用笔记（cite=true）
  const askOut = await noteBridge._generateNote({ kind: "ask", material: "第一段给出结论。\n第二段补充依据。", question: "结论是什么？", title: "文章", url: "https://example.com/post", length: 150 });
  assert.equal(askOut.kind, "ask");
  assert.equal(askOut.answer, askOut.markdown);
  assert.ok(Array.isArray(askOut.citations) && askOut.citations.length === 2, "ask returns 2 citations");
  assert.equal(askOut.citations[0].id, 1);
  assert.ok(askOut.citations[0].label.includes("第一段"));
  assert.equal(askOut.citations[0].url, "https://example.com/post");
  assert.ok(seenRequests[seenRequests.length - 1].body.messages[1].content.includes("[1]"), "prompt material numbered");
  assert.ok(seenRequests[seenRequests.length - 1].body.messages[1].content.includes("问题：结论是什么？"), "question included");
  await assert.rejects(() => noteBridge._generateNote({ kind: "ask", material: "x", question: "  " }), (e) => e.code === "EMPTY_QUESTION");
  const citeOut = await noteBridge._generateNote({ kind: "article", material: "第一段……\n第二段……", cite: true, title: "文章" });
  assert.ok(Array.isArray(citeOut.citations) && citeOut.citations.length >= 2, "cite returns citations");
  assert.ok(!("answer" in citeOut), "non-ask has no answer field");

  // Live push (SSE): paired clients get hello + clip/annotation events.
  const sseCtl = new AbortController();
  const sseRes = await fetch(`http://127.0.0.1:${port}/v1/events`, { headers: { Origin: ORIGIN, Authorization: `Bearer ${token}` }, signal: sseCtl.signal });
  assert.equal(sseRes.status, 200);
  assert.ok(String(sseRes.headers.get("content-type")).includes("text/event-stream"));
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  let sseBuf = "";
  const readUntil = async (needle) => {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      if (sseBuf.includes(needle)) return true;
      const { value, done } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });
    }
    return sseBuf.includes(needle);
  };
  assert.ok(await readUntil("event: hello"), "SSE hello frame arrives on connect");
  const sseClip = await req(port, "POST", "/v1/clips", { token, body: { markdown: "# 实时推送测试\n", folder: "Clippings", filename: "sse", open: false } });
  assert.equal(sseClip.status, 200);
  assert.ok(await readUntil("event: clip-saved"), "SSE emits clip-saved after a clip is saved");
  assert.ok(sseBuf.includes('"path":"Clippings/sse.md"'), "SSE clip-saved carries the saved path");
  // Annotation route: creates a block, ignores an exact repeat, but keeps independent notes.
  const annBody = { path: "Clippings/sse.md", anchor: "anchor-sse", text: "批注正文", url: "https://example.com/a", title: "测试", excerpt: "引用" };
  const ann1 = await req(port, "POST", "/v1/annotation", { token, body: annBody });
  assert.equal(ann1.status, 200);
  assert.equal(ann1.data.appended, "new");
  assert.ok(await readUntil("event: annotation-written"));
  const ann2 = await req(port, "POST", "/v1/annotation", { token, body: annBody });
  assert.equal(ann2.status, 200);
  assert.equal(ann2.data.appended, "same-block");
  const annList = await req(port, "GET", "/v1/annotations?path=Clippings/sse.md", { token });
  assert.equal(annList.status, 200);
  assert.ok(annList.data.items.some((it) => it.anchor === "anchor-sse"), "annotation is listed");
  const ann3 = await req(port, "POST", "/v1/annotation", { token, body: { ...annBody, text: "第二条批注" } });
  assert.equal(ann3.status, 200);
  assert.equal(ann3.data.appended, "same-block");
  assert.ok(vaultFiles.get("Clippings/sse.md").content.includes("第二条批注"));
  const sseStat = await req(port, "GET", "/v1/status", { token });
  assert.equal(sseStat.data.client.name, "自动化测试扩展");
  sseCtl.abort();

  // Regenerating pairing invalidates the old token.
  const oldCode = settings.extensionPairingCode;
  const oldToken = settings.extensionBridgeToken;
  const newCode = await bridge.regeneratePairing();
  assert.notEqual(newCode, oldCode);
  assert.notEqual(settings.extensionBridgeToken, oldToken);
  r = await req(port, "GET", "/v1/status", { token });
  assert.equal(r.status, 401);

  // No cookie value is ever printed by the bridge test itself.
  await bridge.stop();
  assert.equal(bridge.port, 0);
  console.log("PASS 浏览器扩展桥接：配对 / 鉴权 / 来源限制 / Cookie 保存 / 剪藏创建 / 覆盖 / 追加 / 打开 / 重新配对 / AI 笔记");
})().catch(async (e) => {
  console.error("FAIL 浏览器扩展桥接：", e && e.stack ? e.stack : e);
  try { await bridge.stop(); } catch (e2) { /* ignore */ }
  process.exit(1);
});
