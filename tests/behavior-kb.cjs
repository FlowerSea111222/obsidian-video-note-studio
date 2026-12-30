// 行为测试（三）：知识库 / 概念词条 / 批量队列 / 目录监听 / 回归
// 由 tests/behavior.cjs 入口按顺序 require；共享 it/itAsync/eq/has 在 behavior-harness.cjs
const { assert, loadPlugin, internals, makeInstance, obsidianStub, it, itAsync, eq, has } = require("./behavior-harness.cjs");

function fakeKbEnv(opts = {}) {
  const store = Object.assign({}, opts.adapter || {});
  const fileObjs = (opts.files || []).map((f) => ({
    path: f.path,
    basename: f.basename || String(f.path).split("/").pop().replace(/\.md$/, ""),
    extension: "md",
    stat: { mtime: f.mtime || 1000, size: f.size || String(f.content || "").length },
    _content: String(f.content || ""),
    _fm: f.fm || null,
  }));
  const adapter = {
    exists: async (p) => Object.prototype.hasOwnProperty.call(store, p) || p === ".vns",
    mkdir: async (p) => { if (!Object.prototype.hasOwnProperty.call(store, p)) store[p] = ""; },
    read: async (p) => { if (!Object.prototype.hasOwnProperty.call(store, p)) throw new Error("missing " + p); return store[p]; },
    write: async (p, s) => { store[p] = String(s); },
    list: async (dir) => ({ files: Object.keys(store).filter((p) => p.startsWith(dir + "/")).sort(), folders: [] }),
    stat: async (p) => (opts.stats && opts.stats[p]) || null,
    remove: async (p) => { delete store[p]; },
  };
  return {
    store, fileObjs, adapter,
    app: { vault: { getMarkdownFiles: () => fileObjs.slice(), cachedRead: async (f) => f._content, read: async (f) => f._content, adapter }, metadataCache: { getFileCache: (f) => ({ frontmatter: f._fm }) }, workspace: {} },
  };
}

itAsync("kbSyncIndex：首次建索引只收视频笔记；无改动不重读；修改只重建改动的；force 全量", async () => {
  const inst = makeInstance();
  const env = fakeKbEnv({ files: [
    { path: "视频/A.md", mtime: 10, size: 3, fm: { source: "https://www.douyin.com/video/111", author: "作者甲" }, content: "---\nsource: x\n---\n## 要点\n\n- 上下文压缩很重要\n" },
    { path: "普通笔记.md", mtime: 10, size: 2, fm: null, content: "普通笔记不应进索引" },
  ] });
  inst.app = env.app;
  inst.settings = Object.assign({}, inst.settings);
  const s1 = await inst.kbSyncIndex({});
  assert.strictEqual(s1.notes, 1);
  assert.strictEqual(s1.rebuilt, 1);
  assert.ok(env.store[".vns/kb-index.json"], "索引文件已写入");
  const saved1 = JSON.parse(env.store[".vns/kb-index.json"]);
  assert.strictEqual(saved1.docs["n:视频/A.md"].title, "A");
  assert.strictEqual(saved1.docs["n:视频/A.md"].author, "作者甲");
  assert.strictEqual(saved1.docs["n:视频/A.md"].platform, "抖音");
  assert.ok(!saved1.docs["n:普通笔记.md"]);
  const s2 = await inst.kbSyncIndex({});
  assert.strictEqual(s2.rebuilt, 0);
  env.fileObjs[0]._content = "## 要点\n\n- 新的内容：Goal 模式跨轮次\n";
  env.fileObjs[0].stat = { mtime: 20, size: 30 };
  const s3 = await inst.kbSyncIndex({});
  assert.strictEqual(s3.rebuilt, 1);
  const r = await inst.kbSearch("Goal 模式", { noSync: true });
  assert.ok(r.results.length >= 1);
  assert.strictEqual(r.results[0].path, "视频/A.md");
  assert.ok(r.results[0].snippet.marks.length >= 1);
  // 笔记不再符合条件（frontmatter 被去掉）→ 从索引移除
  env.fileObjs[0]._fm = null;
  env.fileObjs[0].stat = { mtime: 30, size: 30 };
  const s4 = await inst.kbSyncIndex({});
  assert.strictEqual(s4.notes, 0);
  assert.strictEqual(s4.removed, 1);
  const s5 = await inst.kbSyncIndex({ force: true });
  assert.strictEqual(s5.notes, 0);
});

itAsync("kbSyncIndex：面板逐字稿进索引、按 source 关联笔记、带时间戳；删除面板后同步移除", async () => {
  const inst = makeInstance();
  const panel = {
    url: "https://www.douyin.com/video/111", updated: 777, title: "面板标题", overview: "这是概要",
    transcript: [[0, "开场白" + "甲".repeat(600)], [12, "第二个段落提到 关键约定"], [30, "收尾"]],
  };
  const env = fakeKbEnv({
    files: [{ path: "视频/A.md", mtime: 10, size: 3, fm: { source: "https://www.douyin.com/video/111", author: "作者甲" }, content: "---\nsource: x\n---\n## 要点\n\n- 上下文压缩很重要\n" }],
    adapter: { ".vns/panels/111.json": JSON.stringify(panel) },
  });
  inst.app = env.app;
  inst.settings = Object.assign({}, inst.settings);
  const s1 = await inst.kbSyncIndex({});
  assert.strictEqual(s1.transcripts, 1);
  const saved = JSON.parse(env.store[".vns/kb-index.json"]);
  const tdoc = saved.docs["t:111"];
  assert.ok(tdoc);
  assert.strictEqual(tdoc.kind, "transcript");
  assert.strictEqual(tdoc.path, "视频/A.md");
  assert.strictEqual(tdoc.author, "作者甲");
  assert.strictEqual(tdoc.title, "面板标题");
  assert.strictEqual(tdoc.platform, "抖音");
  assert.strictEqual(tdoc.chunks.filter((c) => c.heading === "概要").length, 1);
  const r = await inst.kbSearch("关键约定", { noSync: true });
  const tr = r.results.find((x) => x.kind === "transcript");
  assert.ok(tr, "应命中逐字稿片段");
  assert.strictEqual(tr.ts, 12);
  assert.strictEqual(tr.url, "https://www.douyin.com/video/111");
  const r2 = await inst.kbSearch("概要", { noSync: true });
  assert.ok(r2.results.some((x) => x.kind === "transcript" && x.heading === "概要"));
  delete env.store[".vns/panels/111.json"];
  const s2 = await inst.kbSyncIndex({});
  assert.strictEqual(s2.transcripts, 0);
  assert.strictEqual(s2.removed, 1);
});

/* ---------------- 知识库二期 / 概念词条 / 批量队列 / 目录监听（1.9.22） ---------------- */

it("kbCosine / kbSemanticRank / kbHybridMerge：语义相似度、过滤低相关、BM25+向量融合", () => {
  const { kbCosine, kbSemanticRank, kbHybridMerge, kbTextHash, kbVecEncode, kbVecDecode } = internals;
  assert.ok(Math.abs(kbCosine([1, 0, 0], [1, 0, 0]) - 1) < 1e-9);
  assert.ok(Math.abs(kbCosine([1, 0], [0, 1])) < 1e-9);
  eq(kbCosine([1], [1, 2]), 0);
  eq(kbCosine(null, [1]), 0);
  eq(kbCosine([0, 0], [1, 1]), 0);
  assert.strictEqual(kbTextHash("abc"), kbTextHash("abc"));
  assert.notStrictEqual(kbTextHash("abc"), kbTextHash("abd"));
  eq(kbVecDecode(kbVecEncode([0.5, -0.25])), [0.5, -0.25]);
  const media = [
    { id: "a", text: "上下文压缩", title: "", heading: "" },
    { id: "b", text: "别的", title: "", heading: "" },
    { id: "c", text: "负相关", title: "", heading: "" },
  ];
  const vectors = { a: [1, 0], b: [0.1, 0.9], c: [-1, 0] };
  const sem = kbSemanticRank(media, vectors, [1, 0], { limit: 5 });
  eq(sem.map((x) => x.id), ["a", "b", "c"]);
  assert.ok(sem[0].cos > sem[1].cos);
  // 无向量的片段不进语义排序
  eq(kbSemanticRank(media, { a: [1, 0] }, [1, 0], { limit: 5 }).map((x) => x.id), ["a"]);
  const bm25 = [{ id: "a", text: "上下文压缩", score: 10 }, { id: "d", text: "关键词命中但无向量", score: 5 }];
  const hybrid = kbHybridMerge(bm25, sem, { limit: 5, terms: ["压缩"] });
  assert.strictEqual(hybrid[0].id, "a");
  assert.ok(hybrid.some((x) => x.id === "b"), "纯语义命中要保留");
  assert.ok(!hybrid.some((x) => x.id === "c"), "负余弦不进混合结果");
  assert.ok(hybrid.some((x) => x.id === "d"));
  assert.ok(hybrid[0].hybrid.bm25 === 1 && hybrid[0].hybrid.sem === 1);
  assert.ok(hybrid[0].snippet.marks.length >= 1);
  const only = kbHybridMerge(bm25, [], { limit: 5 });
  eq(only.map((x) => x.id), ["a", "d"]);
  eq(only[0].score, 0.55);
  eq(only[1].score, 0.275);
  eq(kbHybridMerge([], [{ id: "x", text: "t", cos: 0.05 }], { limit: 5 }), []);
  eq(kbHybridMerge([], [], {}), []);
});

itAsync("kbSyncIndex：kbIncludeAll 打开后普通笔记也进索引（media=false），关掉后移除", async () => {
  const inst = makeInstance();
  const env = fakeKbEnv({ files: [
    { path: "视频/A.md", mtime: 10, size: 3, fm: { source: "https://www.douyin.com/video/111" }, content: "## 要点\n\n- 上下文压缩\n" },
    { path: "普通/B.md", mtime: 10, size: 3, fm: null, content: "## 要点\n\n- 普通笔记内容：烘焙配方\n" },
  ] });
  inst.app = env.app;
  inst.settings = Object.assign({}, inst.settings, { kbIncludeAll: true });
  const s1 = await inst.kbSyncIndex({});
  assert.strictEqual(s1.notes, 2);
  const saved = JSON.parse(env.store[".vns/kb-index.json"]);
  assert.strictEqual(saved.docs["n:普通/B.md"].media, false);
  assert.strictEqual(saved.docs["n:视频/A.md"].media, true);
  const flat = internals.kbFlattenIndex(saved);
  assert.strictEqual(flat.find((c) => c.path === "普通/B.md").media, false);
  assert.strictEqual(flat.find((c) => c.path === "视频/A.md").media, true);
  inst.settings.kbIncludeAll = false;
  const s2 = await inst.kbSyncIndex({});
  assert.strictEqual(s2.notes, 1);
  assert.strictEqual(s2.removed, 1);
  const saved2 = JSON.parse(env.store[".vns/kb-index.json"]);
  assert.ok(!saved2.docs["n:普通/B.md"]);
});

itAsync("kbSearch 语义检索：/embeddings 可用时混合排序并缓存向量；接口不支持时退回关键词并标 semantic.ok=false", async () => {
  const calls = [];
  const mocked = loadPlugin({ requestUrl: async (opts) => {
    const body = JSON.parse(opts.body || "{}");
    calls.push({ url: opts.url, body });
    const inputs = body.input || [];
    const data = inputs.map((t, i) => ({ index: i, embedding: /压缩|上下文/.test(String(t)) ? [1, 0] : [0, 1] }));
    return { status: 200, text: JSON.stringify({ data }), json: { data } };
  } });
  const inst = mocked.makeInstance();
  const env = fakeKbEnv({ files: [
    { path: "视频/A.md", fm: { source: "https://www.douyin.com/video/111" }, content: "## 要点\n\n- 上下文压缩很重要\n" },
    { path: "视频/B.md", fm: { source: "https://www.douyin.com/video/222" }, content: "## 要点\n\n- 烘焙与蛋糕配方\n" },
  ] });
  inst.app = env.app;
  inst.settings = Object.assign({}, inst.settings, {
    kbSemantic: true, magpieEnabled: false, llmBaseUrl: "http://127.0.0.1:1/v1", llmApiKey: "k", noteModel: "embed-model",
  });
  const r = await inst.kbSearch("压缩", { limit: 5 });
  assert.ok(r.semantic && r.semantic.ok === true, JSON.stringify(r.semantic));
  assert.strictEqual(r.results[0].path, "视频/A.md");
  assert.ok(r.results[0].hybrid, "混合结果带 hybrid 分数");
  assert.ok(calls.some((c) => c.url === "http://127.0.0.1:1/v1/embeddings"));
  assert.strictEqual(calls[0].body.model, "embed-model");
  assert.ok(env.store[".vns/kb-vectors.json"], "向量文件已保存");
  const n1 = calls.length;
  const r2 = await inst.kbSearch("压缩", { limit: 5, noSync: true });
  assert.strictEqual(calls.length, n1, "同一查询命中查询向量缓存：0 次 embedding 请求");
  assert.ok(r2.semantic && r2.semantic.ok);
  assert.ok(r2.results.length >= 1);
  const r2b = await inst.kbSearch("上下文", { limit: 5, noSync: true });
  assert.strictEqual(calls.length, n1 + 1, "换查询只请求 1 次查询向量；片段向量仍用缓存");
  assert.ok(r2b.semantic && r2b.semantic.ok);
  // 接口 404：退回关键词检索
  const bad = loadPlugin({ requestUrl: async () => ({ status: 404, text: "not found", json: { error: "not found" } }) });
  const inst2 = bad.makeInstance();
  const env2 = fakeKbEnv({ files: [{ path: "视频/A.md", fm: { source: "https://x" }, content: "## 要点\n\n- 上下文压缩\n" }] });
  inst2.app = env2.app;
  inst2.settings = Object.assign({}, inst2.settings, { kbSemantic: true, llmBaseUrl: "http://127.0.0.1:1/v1", noteModel: "m" });
  const r3 = await inst2.kbSearch("上下文", { limit: 5 });
  assert.strictEqual(r3.semantic.ok, false);
  assert.ok(/404/.test(r3.semantic.error), r3.semantic.error);
  assert.ok(r3.results.length >= 1, "仍然返回关键词结果");
});

it("extractConcepts：抽「关键概念 / 概念」小节里的 **术语**：解释，去重保序", () => {
  const f = has("extractConcepts");
  const md = "---\ntitle: t\n---\n## 要点\n\n- 概念不是这里\n\n## 关键概念\n\n- **Codex**：编程代理\n- **上下文压缩**：把历史替换\n- 普通术语：没有星号也行\n- **Codex**：重复的丢掉\n\n## 金句\n\n> x\n";
  eq(f(md), [
    { term: "Codex", desc: "编程代理" },
    { term: "上下文压缩", desc: "把历史替换" },
    { term: "普通术语", desc: "没有星号也行" },
  ]);
  eq(f("## 概念\n- **A**：a"), [{ term: "A", desc: "a" }]);
  eq(f("无小节"), []);
  eq(f("## 关键概念\n无条目"), []);
});

it("conceptNormKey / conceptSafeName / conceptNoteMarkdown / conceptIndexMarkdown", () => {
  assert.strictEqual(has("conceptNormKey")(" **A   b** "), "a b");
  assert.strictEqual(has("conceptSafeName")("A/B:C*?"), "A-B-C");
  assert.strictEqual(has("conceptSafeName")(""), "未命名概念");
  assert.strictEqual(has("conceptSafeName")("x".repeat(80)).length, 60);
  const md = has("conceptNoteMarkdown")("上下文压缩", [
    { path: "视频/b.md", title: "B视频", desc: " 说明 B " },
    { path: "视频/a.md", title: "A视频", desc: "说明 A" },
  ]);
  assert.ok(md.includes("# 上下文压缩"));
  assert.ok(md.includes("汇总自 2 篇视频笔记"));
  const i1 = md.indexOf("[[视频/a|A视频]]：说明 A");
  const i2 = md.indexOf("[[视频/b|B视频]]：说明 B");
  assert.ok(i1 > 0 && i2 > i1, "按标题排序");
  const idx = has("conceptIndexMarkdown")([
    { term: "B", path: "_meta/概念/B.md", count: 1 },
    { term: "A", path: "_meta/概念/A.md", count: 3 },
  ], { notes: 5 });
  assert.ok(idx.includes("共 2 个概念，来自 5 篇视频笔记"));
  assert.ok(idx.indexOf("[[_meta/概念/A|A]]（3）") < idx.indexOf("[[_meta/概念/B|B]]（1）"));
  assert.ok(has("conceptIndexMarkdown")([], {}).includes("# 概念索引"));
});

it("kbPruneVectorItems：清掉没有对应片段的旧向量键，保留仍在的", () => {
  const f = has("kbPruneVectorItems");
  const items = { a: 1, b: 2, c: 3 };
  assert.strictEqual(f(items, ["a", "c"]), 1);
  eq(items, { a: 1, c: 3 });
  assert.strictEqual(f(items, ["a", "c"]), 0);
  eq(items, { a: 1, c: 3 });
  assert.strictEqual(f(null, ["a"]), 0);
  assert.strictEqual(f({ x: 1 }, null), 1);
  assert.strictEqual(f({}, ["a"]), 0);
});

it("queueKey / queueDelayMs / queueNormalizeState / queueStats / queueResumable / queueRetryable", () => {
  assert.strictEqual(has("queueKey")("douyin", 123), "douyin:123");
  assert.strictEqual(has("queueKey")("bili", "BV1"), "bili:BV1");
  assert.strictEqual(has("queueKey")("x", "a"), "douyin:a");
  assert.strictEqual(has("queueDelayMs")(2), 2000);
  assert.strictEqual(has("queueDelayMs")(0), 0);
  assert.strictEqual(has("queueDelayMs")("abc"), 2000);
  assert.strictEqual(has("queueDelayMs")(999), 60000);
  assert.strictEqual(has("queueDelayMs")(-1), 0);
  const st = has("queueNormalizeState")({ mode: "heavy", items: [
    { key: "douyin:1", platform: "douyin", id: "1", title: "a", item: { id: "1" }, state: "done", path: "p.md" },
    { key: "bili:BV1", platform: "bili", id: "BV1", title: "b", item: { bvid: "BV1" }, state: "error", msg: "boom" },
    { key: "douyin:2", platform: "douyin", id: "2", title: "c", item: { id: "2" }, state: "running" },
    { key: "douyin:3", platform: "douyin", item: null },
    { key: "douyin:4", platform: "weird", id: "4", item: { id: "4" }, state: "weird" },
  ] });
  assert.strictEqual(st.mode, "heavy");
  eq(st.items.map((x) => x.key), ["douyin:1", "bili:BV1", "douyin:2", "douyin:4"]);
  assert.strictEqual(st.items[3].platform, "douyin");
  assert.strictEqual(st.items[3].state, "pending");
  eq(has("queueStats")(st.items), { total: 4, pending: 2, done: 1, error: 1, running: 1 });
  eq(has("queueResumable")(st.items).map((x) => x.key), ["douyin:2", "douyin:4"]);
  eq(has("queueRetryable")(st.items).map((x) => x.key), ["bili:BV1"]);
  eq(has("queueNormalizeState")(null).items, []);
});

itAsync("queueStart：串行执行 + 状态落盘；暂停后待续；queueResume 跳过已完成与失败；retryErrors 重跑失败", async () => {
  const inst = makeInstance();
  const env = fakeKbEnv({ adapter: {} });
  inst.app = env.app;
  const calls = [];
  inst.importFavItem = async (item, mode, opts) => {
    calls.push(["douyin", item.id, mode, opts && opts.subFolder]);
    if (item.id === "2") inst.queuePause();
    return { path: `长/notes/${item.id}.md` };
  };
  inst.biliFavNote = async (item, folder) => { calls.push(["bili", item.bvid, folder]); return { path: `B站/${item.bvid}.md` }; };
  inst.jobStart = () => ({}); inst.jobUpdate = () => {}; inst.jobLog = () => {}; inst.jobEnd = () => {};
  inst.openConsole = async () => {};
  inst.setStatusBar = () => {};
  inst.recordFavFailure = () => {};
  const items = [
    { key: "douyin:1", platform: "douyin", id: "1", title: "一", folder: "夹1", item: { id: "1" } },
    { key: "douyin:2", platform: "douyin", id: "2", title: "二", folder: "夹1", item: { id: "2" } },
    { key: "bili:BV1", platform: "bili", id: "BV1", title: "三", folder: "B夹", item: { bvid: "BV1" } },
  ];
  const r1 = await inst.queueStart(items, "heavy", {});
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.paused, true);
  eq(calls, [["douyin", "1", "heavy", "夹1"], ["douyin", "2", "heavy", "夹1"]]);
  const saved = JSON.parse(env.store[".vns/batch-queue.json"]);
  eq(has("queueStats")(saved.items), { total: 3, pending: 1, done: 2, error: 0, running: 0 });
  inst.biliFavNote = async () => { throw new Error("没网"); };
  const r2 = await inst.queueResume({});
  assert.strictEqual(r2.done, 0);
  assert.strictEqual(r2.failed, 1);
  const saved2 = JSON.parse(env.store[".vns/batch-queue.json"]);
  eq(has("queueStats")(saved2.items), { total: 3, pending: 0, done: 2, error: 1, running: 0 });
  inst.biliFavNote = async (item, folder) => { calls.push(["bili-retry", item.bvid, folder]); return { path: "B站/BV1.md" }; };
  const r3 = await inst.queueResume({ retryErrors: true });
  assert.strictEqual(r3.done, 1);
  assert.strictEqual(r3.failed, 0);
  const saved3 = JSON.parse(env.store[".vns/batch-queue.json"]);
  eq(has("queueStats")(saved3.items), { total: 3, pending: 0, done: 3, error: 0, running: 0 });
  assert.ok(calls.some((c) => c[0] === "bili-retry" && c[2] === "B夹"));
  const r4 = await inst.queueResume({});
  assert.strictEqual(r4.ok, false);
  assert.strictEqual(r4.empty, true);
});

it("watchMediaName / watchFileSig / watchPickNew：后缀 / 指纹 / 已记录 / 小文件过滤", () => {
  assert.strictEqual(has("watchMediaName")("a.MP4"), true);
  assert.strictEqual(has("watchMediaName")("a.m4a"), true);
  assert.strictEqual(has("watchMediaName")("a.txt"), false);
  assert.strictEqual(has("watchFileSig")(1234.9, 2048), "1234:2048");
  const entries = [
    { path: "D:/w/a.mp4", name: "a.mp4", mtimeMs: 100, size: 2048 },
    { path: "D:/w/b.mp3", name: "b.mp3", mtimeMs: 100, size: 2048 },
    { path: "D:/w/c.mp4", name: "c.mp4", mtimeMs: 100, size: 10 },
    { path: "D:/w/d.txt", name: "d.txt", mtimeMs: 100, size: 2048 },
    { path: "D:/w/e.mkv", name: "e.mkv", mtimeMs: 101, size: 2048 },
  ];
  eq(has("watchPickNew")(entries, { "D:/w/a.mp4": { sig: "100:2048" } }, {}).map((x) => x.name), ["b.mp3", "e.mkv"]);
  eq(has("watchPickNew")(entries, { "D:/w/a.mp4": { sig: "99:2048" } }, {}).map((x) => x.name), ["a.mp4", "b.mp3", "e.mkv"]);
  eq(has("watchPickNew")([], {}, {}), []);
});

itAsync("watchScanOnce：稳定窗口 / 失败退避重试 / 改动 force / 清空记录 / 过大文件 / 递归与自定义扩展名", async () => {
  const os = require("os");
  const fs = require("fs");
  const path = require("path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vns-watch-"));
  const T0 = Date.now() + 10000;
  try {
    fs.writeFileSync(path.join(dir, "a.mp4"), Buffer.alloc(2048, 1));
    fs.writeFileSync(path.join(dir, "b.mp3"), Buffer.alloc(2048, 2));
    fs.writeFileSync(path.join(dir, "tiny.mp4"), Buffer.alloc(10, 3));
    fs.writeFileSync(path.join(dir, "notes.txt"), "x".repeat(2048));
    fs.mkdirSync(path.join(dir, "sub"));
    fs.writeFileSync(path.join(dir, "sub", "deep.mp4"), Buffer.alloc(2048, 4));
    fs.writeFileSync(path.join(dir, "huge.mp4"), Buffer.alloc(4096, 5));
    const inst = makeInstance();
    const env = fakeKbEnv({});
    inst.app = env.app;
    inst.settings = Object.assign({}, inst.settings, { watchFolder: dir, inboxFolder: "Clippings" });
    const calls = [];
    inst.localTranscript = async (link) => {
      calls.push(["asr", path.basename(link.localPath)]);
      if (path.basename(link.localPath) === "b.mp3") throw new Error("没音轨");
      return [[0, "你好世界"]];
    };
    inst.importLink = async (url, opts) => {
      calls.push(["import", path.basename(url), opts.noteSource, opts.titleOverride, opts.folder, opts.transcript.length, !!opts.player, !!opts.force]);
      return { path: "Clippings/" + opts.titleOverride + ".md" };
    };
    // 稳定窗口：刚落盘（now = 真实时间）不选
    const warm = await inst.watchScanOnce({ now: Date.now(), maxBytes: 3000 });
    assert.strictEqual(warm.picked, 0, "刚落盘的文件要等稳定窗口");
    // 正常扫描（T0 已超过 4 秒稳定窗口；maxBytes 3000 令 huge 判过大）
    const r1 = await inst.watchScanOnce({ now: T0, maxBytes: 3000 });
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r1.picked, 3, "a.mp4 + b.mp3（tiny/非媒体/子目录/过大都不选）");
    assert.strictEqual(r1.done, 1);
    assert.strictEqual(r1.failed, 2, "b.mp3 失败 + huge.mp4 过大记为失败");
    const st = JSON.parse(env.store[".vns/watch-state.json"]);
    const aKey = Object.keys(st.files).find((k) => k.endsWith("a.mp4"));
    const bKey = Object.keys(st.files).find((k) => k.endsWith("b.mp3"));
    const hugeKey = Object.keys(st.files).find((k) => k.endsWith("huge.mp4"));
    assert.ok(aKey && bKey && hugeKey);
    assert.strictEqual(st.files[aKey].state, "done");
    assert.strictEqual(st.files[aKey].path, "Clippings/a.md");
    assert.strictEqual(st.files[bKey].state, "failed");
    assert.strictEqual(st.files[bKey].fails, 1);
    assert.ok(st.files[bKey].nextAt >= T0 + 10 * 60 * 1000 - 5, "失败后按 10 分钟退避");
    assert.strictEqual(st.files[hugeKey].state, "failed");
    assert.ok(/超过/.test(st.files[hugeKey].err));
    // 同一时刻再扫：全跳过
    const r2 = await inst.watchScanOnce({ now: T0, maxBytes: 3000 });
    assert.strictEqual(r2.picked, 0);
    assert.strictEqual(r2.done, 0);
    // 稳定窗口内的 dryRun 不改状态
    const r3 = await inst.watchScanOnce({ dryRun: true, now: T0, maxBytes: 3000 });
    assert.strictEqual(r3.picked, 0);
    // 改动 a.mp4（mtime/size 变）→ force 重生成
    fs.appendFileSync(path.join(dir, "a.mp4"), Buffer.alloc(120, 9));
    const r4 = await inst.watchScanOnce({ now: T0, maxBytes: 3000 });
    assert.strictEqual(r4.picked, 1);
    assert.strictEqual(r4.done, 1);
    const importCalls = calls.filter((c) => c[0] === "import");
    assert.strictEqual(importCalls[importCalls.length - 1][1], "a.mp4");
    assert.strictEqual(importCalls[importCalls.length - 1][7], true, "改动过的文件要 force 重生成");
    assert.strictEqual(importCalls[0][7], false, "首次处理不带 force");
    assert.strictEqual(importCalls[0][3], "a");
    assert.strictEqual(importCalls[0][2], "本地转录");
    // 失败退避到期：b.mp3 被重新尝试（fails 2）
    const rRetry = await inst.watchScanOnce({ now: T0 + 10 * 60 * 1000 + 1, maxBytes: 3000 });
    assert.strictEqual(rRetry.picked, 1, "退避到期后只重试失败条目");
    assert.strictEqual(rRetry.retries, 1);
    const st2 = JSON.parse(env.store[".vns/watch-state.json"]);
    assert.strictEqual(st2.files[bKey].fails, 2);
    // 递归 + 自定义扩展名：打开递归后 sub/deep.mp4 会被扫到；watchExts 只认 mp3 时不选 mp4
    inst.settings.watchRecursive = true;
    const rRec = await inst.watchScanOnce({ now: T0, maxBytes: 3000 });
    assert.ok(rRec.picked >= 1);
    inst.settings.watchRecursive = false;
    inst.settings.watchExts = "mp3";
    await inst.watchResetState();
    const rExt = await inst.watchScanOnce({ now: T0, maxBytes: 3000 });
    assert.strictEqual(rExt.picked, 1, "watchExts=mp3 时只挑 b.mp3");
    assert.strictEqual(rExt.failed, 1, "b.mp3 转录仍失败");
    inst.settings.watchExts = "";
    // 清空记录后全部重新尝试（a, b, huge）
    await inst.watchResetState();
    assert.ok(!env.store[".vns/watch-state.json"], "watch-state.json 已清空");
    const r5 = await inst.watchScanOnce({ now: T0, maxBytes: 3000 });
    assert.strictEqual(r5.picked, 3, "a.mp4 / b.mp3 / huge.mp4 都重新选中（sub 未递归）");
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
});

it("queueJitterDelay：0.7–1.3 倍抖动并夹取 rnd", () => {
  assert.strictEqual(has("queueJitterDelay")(2000, 0), 1400);
  assert.strictEqual(has("queueJitterDelay")(2000, 0.5), 2000);
  assert.strictEqual(has("queueJitterDelay")(2000, 1), 2600);
  assert.strictEqual(has("queueJitterDelay")(2000, 9), 2600);
  assert.strictEqual(has("queueJitterDelay")(2000, -1), 1400);
  assert.strictEqual(has("queueJitterDelay")(0, 0.5), 0);
});

it("watchExtRe / watchMediaName：自定义扩展名（含点、大小写）与默认音视频列表", () => {
  assert.strictEqual(has("watchMediaName")("a.MP4"), true);
  assert.strictEqual(has("watchMediaName")("a.MP4", "mp4, mkv"), true);
  assert.strictEqual(has("watchMediaName")("a.txt", "mp4,mkv"), false);
  assert.strictEqual(has("watchMediaName")("a.MKV", ".mkv"), true);
  assert.strictEqual(has("watchMediaName")("a.mp3", ""), true);
  assert.strictEqual(has("watchMediaName")("a.exe", "???,"), false, "解析不出扩展名时用默认列表");
  assert.strictEqual(has("watchMediaName")("a.m4b", ""), true);
});

it("watchRetryPlan / watchPruneState：10 分钟 / 1 小时两档退避，第 3 次起不再自动重试；状态最多 2000 条", () => {
  const now = 1000000;
  eq(has("watchRetryPlan")(1, now), { fails: 1, exhausted: false, nextAt: now + 10 * 60 * 1000 });
  eq(has("watchRetryPlan")(2, now), { fails: 2, exhausted: false, nextAt: now + 60 * 60 * 1000 });
  eq(has("watchRetryPlan")(3, now), { fails: 3, exhausted: true, nextAt: 0 });
  eq(has("watchRetryPlan")(1, now, { maxFails: 2 }), { fails: 1, exhausted: false, nextAt: now + 10 * 60 * 1000 });
  eq(has("watchRetryPlan")(2, now, { maxFails: 2 }), { fails: 2, exhausted: true, nextAt: 0 });
  const files = {};
  for (let i = 0; i < 25; i += 1) files["f" + i] = { at: i };
  assert.strictEqual(has("watchPruneState")(files, 10), 15);
  assert.strictEqual(Object.keys(files).length, 10);
  assert.ok(!("f0" in files) && "f24" in files, "保留 at 最新的");
  assert.strictEqual(has("watchPruneState")(files, 10), 0);
  assert.strictEqual(has("watchPruneState")(null, 10), 0);
});

it("watchPickNew：稳定窗口 / 同指纹失败按退避重试 / 达到上限不再重试", () => {
  const now = 100000;
  const entries = [
    { path: "D:/w/a.mp4", name: "a.mp4", mtimeMs: now - 1000, size: 2048 },
    { path: "D:/w/b.mp4", name: "b.mp4", mtimeMs: now - 10000, size: 2048 },
    { path: "D:/w/c.mp4", name: "c.mp4", mtimeMs: now - 10000, size: 2048 },
  ];
  const state = {
    "D:/w/a.mp4": { sig: "x" },
    "D:/w/b.mp4": { sig: has("watchFileSig")(now - 10000, 2048), state: "failed", fails: 1, nextAt: now - 1 },
    "D:/w/c.mp4": { sig: has("watchFileSig")(now - 10000, 2048), state: "failed", fails: 3, nextAt: now - 1 },
  };
  const picked = has("watchPickNew")(entries, state, { now, minAgeMs: 4000 });
  eq(picked.map((x) => [x.name, x.retry]), [["b.mp4", true]], "a 在稳定窗口内，c 已达失败上限，只有 b 到期重试");
  const none = has("watchPickNew")(entries, state, { now, minAgeMs: 0, maxFails: 0 });
  eq(none.map((x) => x.name), ["a.mp4"], "maxFails=0 时失败不重试；a 同指纹未记录时选中");
});

it("kbPathAllowed / kbFolderList：目录前缀包含与排除（排除优先）", () => {
  eq(has("kbFolderList")("ai, 长视频\\子目录\\, \n公务员考试 ,"), ["ai", "长视频/子目录", "公务员考试"]);
  eq(has("kbFolderList")(""), []);
  assert.strictEqual(has("kbPathAllowed")("ai/a.md", "ai, 长视频", ""), true);
  assert.strictEqual(has("kbPathAllowed")("ai2/a.md", "ai", ""), false, "必须整段前缀");
  assert.strictEqual(has("kbPathAllowed")("ai/a.md", "", "ai"), false);
  assert.strictEqual(has("kbPathAllowed")("ai/a.md", "ai", "ai/私密"), true);
  assert.strictEqual(has("kbPathAllowed")("ai/私密/a.md", "ai", "ai/私密"), false, "排除优先");
  assert.strictEqual(has("kbPathAllowed")("a.md", "", ""), true);
  assert.strictEqual(has("kbPathAllowed")("AI/A.md", "ai", ""), true, "大小写不敏感");
  assert.strictEqual(has("kbPathAllowed")("", "", ""), false);
});

it("kbPrepareChunks / kbBuildPosting / kbRankFromPostings：单遍倒排与整表 kbRankChunks 结果一致", () => {
  const chunks = [
    { id: "a", title: "行政处罚", heading: "要点", text: "行政处罚时效是两年", ts: null, path: "a.md" },
    { id: "b", title: "别的", heading: "", text: "行政处罚 行政处罚", ts: 5, path: "b.md" },
    { id: "c", title: "无关", heading: "", text: "烘焙配方", ts: null, path: "c.md" },
  ];
  const old = internals.kbRankChunks(chunks, "行政处罚 时效", { limit: 5 });
  const prep = internals.kbPrepareChunks(chunks);
  const terms = internals.kbTermsForQuery("行政处罚 时效");
  const postings = terms.map((t) => internals.kbBuildPosting(prep, t));
  const neu = internals.kbRankFromPostings(prep, terms, postings, { limit: 5, phrase: "行政处罚 时效" });
  const host = (v) => JSON.parse(JSON.stringify(v));
  eq(neu.map((x) => [x.id, x.score]), host(old.map((x) => [x.id, x.score])));
  eq(neu.map((x) => x.snippet.text), host(old.map((x) => x.snippet.text)));
  eq(terms.length, 4, "行政处罚 → 行政/政处/处罚 + 时效 → 时效/效?（去重后数量）");
  assert.strictEqual(has("kbBuildPosting")(prep, "行政处罚").df, 2);
  eq(has("kbTermsForQuery")("一".repeat(0)), []);
});

it("parseConceptLine / extractConcepts：标题变体、编号列表、加粗在冒号后、括号写法", () => {
  const md = "## 核心概念：\n1. **术语A：** 解释 A\n- 【术语B】解释 B\n- 普通术语：解释 C\n- **带星号**：解释 D\n3、术语E：解释 E\n无列表标记：不算\n## 金句\n> x";
  const out = has("extractConcepts")(md);
  eq(out.map((x) => x.term), ["术语A", "术语B", "普通术语", "带星号", "术语E"]);
  eq(out[0].desc, "解释 A");
  eq(out[1].desc, "解释 B");
  assert.strictEqual(has("parseConceptLine")("普通段落：不算"), null);
  assert.strictEqual(has("parseConceptLine")("- **太长的术语**：x").term, "太长的术语");
  assert.strictEqual(has("parseConceptLine")("- **临界点（critical point）**：解释").term, "临界点（critical point）", "术语里的右括号不能被吞");
  assert.strictEqual(has("parseConceptLine")("- **margin-right: auto**：解释").term, "margin-right", "冒号在术语里时取冒号前");
  assert.strictEqual(has("parseConceptLine")("- **margin-right: auto**：解释").desc, "auto：解释");
  assert.strictEqual(has("parseConceptLine")(""), null);
});

it("conceptIndexMarkdown：不再出现的旧词条单列一节（文件保留不删）", () => {
  const idx = has("conceptIndexMarkdown")([{ term: "A", path: "_meta/概念/A.md", count: 2 }], {
    notes: 3,
    archived: [{ term: "Old", path: "_meta/概念/Old.md", count: 1 }],
  });
  assert.ok(idx.includes("## 不再出现的旧词条（文件保留，未删除）"));
  assert.ok(idx.includes("[[_meta/概念/Old|Old]]（上次来自 1 篇）"));
  assert.ok(idx.includes("[[_meta/概念/A|A]]（2）"));
});

itAsync("kbSearch：目录排除生效（kbIncludeAll 下只索引排除外的普通笔记）+ 倒排缓存复用", async () => {
  const inst = makeInstance();
  const env = fakeKbEnv({ files: [
    { path: "公考/题.md", mtime: 10, size: 3, fm: null, content: "## 题目\n\n行政处罚 时效 笔记" },
    { path: "ai/笔记.md", mtime: 10, size: 3, fm: null, content: "## 要点\n\n行政处罚 时效 笔记" },
  ] });
  inst.app = env.app;
  inst.settings = Object.assign({}, inst.settings, { kbIncludeAll: true, kbExcludeFolders: "公考" });
  const s1 = await inst.kbSyncIndex({});
  assert.strictEqual(s1.notes, 1, "公考 被排除");
  const saved = JSON.parse(env.store[".vns/kb-index.json"]);
  assert.ok(saved.docs["n:ai/笔记.md"] && !saved.docs["n:公考/题.md"]);
  const r1 = await inst.kbSearch("行政处罚", { limit: 5, noSync: true });
  assert.strictEqual(r1.results[0].path, "ai/笔记.md");
  assert.ok(inst._kbInv && typeof inst._kbInv.size === "number" && inst._kbInv.size >= 2, "建立词→块倒排缓存");
  const size1 = inst._kbInv.size;
  const r2 = await inst.kbSearch("行政处罚", { limit: 5, noSync: true });
  eq(r2.results.map((x) => [x.id, x.score]), JSON.parse(JSON.stringify(r1.results.map((x) => [x.id, x.score]))));
  assert.strictEqual(inst._kbInv.size, size1, "重复查询复用倒排缓存，不新增词条");
});

itAsync("generateNoteAuto 本地文件（无播放器）：自己本地转录 + titleOverride + 笔记来源；空转录报错", async () => {
  const inst = makeInstance();
  inst.settings = Object.assign({}, inst.settings, { magpieEnabled: true, noteMode: "auto", autoSummarize: true, deepNotes: true });
  const wav = require("path").join(require("os").tmpdir(), "本地 测试.wav");
  const calls = [];
  inst.lookupNote = () => "";
  inst.loadPanelData = async () => null;
  inst.visualMediaSource = async () => wav;
  inst.hasAudioStream = async () => true;
  inst.localTranscript = async (link) => { calls.push(["asr", link.kind, link.localPath, link.url]); return [[0, "测试"]]; };
  inst.importLink = async (url, opts) => { calls.push(["import", url, opts.noteSource, opts.titleOverride, opts.transcript.length]); return { path: "Clippings/本地 测试.md" }; };
  const r = await inst.generateNoteAuto({ kind: "file", id: "", url: wav }, wav, null, null);
  assert.strictEqual(r.path, "Clippings/本地 测试.md");
  eq(calls[0], ["asr", "file", wav, wav]);
  eq(calls[1], ["import", wav, "本地转录", "本地 测试", 1]);
  // 空转录 → 明确报错
  inst.localTranscript = async () => [];
  let err = "";
  try { await inst.generateNoteAuto({ kind: "file", url: wav }, wav, null, null); } catch (e) { err = String(e.message || e); }
  assert.ok(/本地文件没有转出内容/.test(err), err);
});

itAsync("queueStart：已有任务在跑时不覆盖 job；job 结束后正常开跑", async () => {
  const inst = makeInstance();
  const env = fakeKbEnv({});
  inst.app = env.app;
  let started = 0;
  inst.jobStart = () => { started += 1; return {}; };
  inst.jobUpdate = () => {}; inst.jobLog = () => {}; inst.jobEnd = () => {};
  inst.openConsole = async () => {}; inst.setStatusBar = () => {}; inst.recordFavFailure = () => {};
  inst.importFavItem = async () => ({ path: "a.md" });
  inst._job = { running: true, kind: "抖音收藏 · 批量生成" };
  const items = [{ key: "douyin:1", platform: "douyin", id: "1", title: "x", item: { id: "1" } }];
  const r1 = await inst.queueStart(items, "light", {});
  assert.strictEqual(r1.busy, true);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(started, 0, "不能覆盖正在跑的控制台任务");
  inst._job = null;
  const r2 = await inst.queueStart(items, "light", {});
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.done, 1);
  assert.strictEqual(started, 1);
});

itAsync("buildConceptNotes：增量缓存只重读改过的笔记；术语消失后旧词条文件保留并列入索引「不再出现」", async () => {
  const env = fakeKbEnv({ files: [
    { path: "ai/A.md", mtime: 10, size: 20, fm: { source: "https://www.douyin.com/video/1" }, content: "## 关键概念\n\n- **甲**：解释甲\n- **乙**：解释乙\n" },
    { path: "ai/B.md", mtime: 10, size: 20, fm: { source: "https://www.douyin.com/video/2" }, content: "## 关键概念\n\n- **甲**：另一个解释\n" },
  ] });
  // 给 fake vault 补概念词条需要的写接口（复用 fakeKbEnv 的 store 与 fileObjs）
  const filesMap = new Map(env.fileObjs.map((f) => [f.path, f]));
  const folders = new Set();
  const vault = env.app.vault;
  vault.create = async (p, text) => {
    const f = { path: p, extension: "md", stat: { mtime: Date.now(), size: String(text).length }, _content: String(text), _fm: null, _folder: p.split("/").slice(0, -1).join("/") };
    filesMap.set(p, f);
    env.fileObjs.push(f);
    return f;
  };
  vault.modify = async (f, text) => { f._content = String(text); f.stat = { mtime: (f.stat.mtime || 0) + 1, size: String(text).length }; };
  vault.createFolder = async (p) => { folders.add(p); };
  vault.getAbstractFileByPath = (p) => {
    if (filesMap.has(p)) return filesMap.get(p);
    if (folders.has(p) || p === "_meta" || p === "_meta/概念") return { path: p, children: [] };
    return null;
  };
  env.app.metadataCache.getFileCache = (f) => ({ frontmatter: f._fm || null });
  const inst = makeInstance();
  inst.app = env.app;
  inst.settings = Object.assign({}, inst.settings);
  const s1 = await inst.buildConceptNotes({});
  eq([s1.terms, s1.read, s1.created, s1.updated, s1.unchanged, s1.archived], [2, 2, 2, 0, 0, 0]);
  assert.ok(filesMap.has("_meta/概念/甲.md") && filesMap.has("_meta/概念/乙.md") && filesMap.has("_meta/概念索引.md"));
  assert.ok(/汇总自 2 篇视频笔记/.test(filesMap.get("_meta/概念/甲.md")._content));
  // 第二次：笔记没变 → 0 篇重读、0 新建/更新、2 未变
  const s2 = await inst.buildConceptNotes({});
  eq([s2.terms, s2.read, s2.created, s2.updated, s2.unchanged, s2.archived], [2, 0, 0, 0, 2, 0]);
  // 改 A：去掉「乙」→ 只重读 A，乙词条文件保留但进索引「不再出现」
  env.fileObjs[0]._content = "## 关键概念\n\n- **甲**：解释甲改\n";
  env.fileObjs[0].stat = { mtime: 20, size: 20 };
  const s3 = await inst.buildConceptNotes({});
  eq([s3.terms, s3.read, s3.created, s3.updated, s3.unchanged, s3.archived], [1, 1, 0, 1, 0, 1]);
  const idx = filesMap.get("_meta/概念索引.md")._content;
  assert.ok(idx.includes("共 1 个概念"));
  assert.ok(idx.includes("## 不再出现的旧词条（文件保留，未删除）") && idx.includes("[[_meta/概念/乙|乙]]"), "旧词条列在索引底部");
  assert.ok(filesMap.has("_meta/概念/乙.md"), "旧词条文件保留不删");
  assert.ok(filesMap.get("_meta/概念/甲.md")._content.includes("解释甲改"));
  // 强制重建：全部重读
  const s4 = await inst.buildConceptNotes({ force: true });
  assert.strictEqual(s4.read, 2);
});

itAsync("collectQueueSources：B站优先用 30 分钟内缓存（读时跳过音频/失效）；过期则拉取、回传进度并写缓存；抖音读缓存", async () => {
  const inst = makeInstance();
  const env = fakeKbEnv({});
  inst.app = env.app;
  inst.loadFavCache = async () => ({ v: 5, at: 1, folders: [{ id: "f1", name: "夹1" }], bySource: { f1: { items: [{ id: "d1", desc: "抖音一" }, { id: "d2", desc: "抖音二" }] } } });
  inst.loadFavIndex = async () => ({ d1: "a.md" });
  inst.biliFavReady = () => true;
  inst.biliFavIndex = async () => ({ BV1: "b.md" });
  env.store[".vns/bili-fav-cache.json"] = JSON.stringify({ v: 1, at: Date.now(), items: [
    { bvid: "BV1", title: "缓存命中", folder: "B夹" },
    { bvid: "BV2", title: "音频", audio: true, folder: "B夹" },
    { bvid: "BV3", title: "失效", invalid: true, folder: "B夹" },
  ] });
  let fetchCalled = 0;
  inst.biliFavCollectFolders = async () => { fetchCalled += 1; return { items: [], errors: [] }; };
  const prog = [];
  const r1 = await inst.collectQueueSources({ onProgress: (t) => prog.push(t) });
  assert.strictEqual(fetchCalled, 0, "缓存 30 分钟内不重拉");
  eq(r1.bili.map((x) => [x.key, x.done, x.folder]), [["bili:BV1", true, "B夹"]]);
  eq(r1.douyin.map((x) => [x.id, x.done, x.folder]), [["d1", true, "夹1"], ["d2", false, "夹1"]]);
  assert.ok(prog.some((t) => /B站缓存：3 条/.test(t)));
  env.store[".vns/bili-fav-cache.json"] = JSON.stringify({ v: 1, at: 1, items: [{ bvid: "OLD", title: "旧", folder: "x" }] });
  inst.biliFavCollectFolders = async (o) => {
    fetchCalled += 1;
    if (o.onProgress) o.onProgress("B站读取：1/2 个收藏夹…");
    return { items: [{ bvid: "BV9", title: "新", folder: "新夹" }, { bvid: "BV8", title: "音频", audio: true, folder: "新夹" }], errors: ["某夹失败"] };
  };
  const r2 = await inst.collectQueueSources({ onProgress: (t) => prog.push(t) });
  assert.strictEqual(fetchCalled, 1);
  eq(r2.bili.map((x) => x.id), ["BV9"]);
  eq(r2.errors, ["某夹失败"]);
  assert.ok(prog.some((t) => /B站读取：1\/2/.test(t)));
  const cache = JSON.parse(env.store[".vns/bili-fav-cache.json"]);
  assert.strictEqual(cache.items.length, 2, "原始条目写进缓存（跳过逻辑在读时做）");
  assert.ok(Date.now() - cache.at < 5000);
});

itAsync("字幕生成固定开启（1.12.7）：旧配置里 subtitleEnabled:false 也照常写 .vns/subs，不再报「设置里关闭」", async () => {
  const inst = makeInstance();
  // 老版本关过字幕的用户：残留 false 不应再生效
  inst.settings = Object.assign({}, inst.settings, { subtitleEnabled: false });
  const store = {};
  inst.app = {
    vault: {
      adapter: {
        exists: async (pth) => Object.prototype.hasOwnProperty.call(store, pth) || pth === ".vns" || pth === ".vns/subs",
        mkdir: async (pth) => { store[pth] = store[pth] || ""; },
        read: async (pth) => store[pth] || "",
        write: async (pth, text) => { store[pth] = String(text); },
      },
    },
    workspace: {},
    metadataCache: {},
  };
  const link = { kind: "bilibili", url: "https://www.bilibili.com/video/BV1xxxxxxxxx", page: 1 };
  const saved = await inst.saveSubtitleVtt(link, "WEBVTT\n\n00:00.000 --> 00:01.000\nhi");
  assert.ok(/^\.vns\/subs\/.+\.vtt$/.test(saved), saved);
  assert.ok(store[saved].includes("WEBVTT"));
  // 重试字幕的入口不应再因「设置里关闭」抛错（null player 会走别的分支，而不是旧开关报错）
  let err = "";
  try { await inst.retryActiveVideoSubtitle(null); } catch (e) { err = String((e && e.message) || e); }
  assert.ok(!/设置里关闭/.test(err), err);
});

/* ---------------- 1.11.2 修复回归 ---------------- */
it("fitGlossary：术语前后空格/相邻汉字不被吞，也不产生重复尾字", () => {
  const f = has("fitGlossary");
  const g = "Figma\nAgent\nMCP\nCLI\nCodex\nObsidian\nClaude Code\nDeepSeek\nn8n\n工作流\n大模型\n知识库\n提示词";
  assert.strictEqual(f("我们和 Obsidian 工具，还有很多功能", g), "我们和 Obsidian 工具，还有很多功能");
  assert.strictEqual(f("用 Codex 和 Figma 做设计", g), "用 Codex 和 Figma 做设计");
  assert.strictEqual(f("我常用 Claude Code 来写代码", g), "我常用 Claude Code 来写代码");
  assert.strictEqual(f("这是 DeepSeek 的模型", g), "这是 DeepSeek 的模型");
  assert.strictEqual(f("这个大模型，Prompt 提示词 很有用", g), "这个大模型，Prompt 提示词 很有用");
  // 近似纠错仍生效：相邻互换、少一个字
  assert.strictEqual(f("用 Cluade 和 Olama", "Claude、Ollama"), "用 Claude 和 Ollama");
  assert.strictEqual(f("用 Cluade Code 写", "Claude Code"), "用 Claude Code 写");
  // 英文术语嵌在更长的英文单词里不替换
  assert.strictEqual(f("myObsidianx", "Obsidian"), "myObsidianx");
});

it("splitSections：代码块里的 ## 不当作小节标题", () => {
  const f = has("splitSections");
  const out = f("## 要点\n- a\n```md\n## 不是小节\n- b\n```\n## 概念\n- c");
  eq(out.order, ["要点", "概念"]);
  assert.ok(out.map["要点"].includes("## 不是小节"));
  assert.ok(out.map["要点"].includes("- b"));
  assert.strictEqual(out.map["概念"], "- c");
});

it("fmValue：反斜杠与双引号正确转义（Windows 路径不再写出非法 YAML）", () => {
  const f = has("fmValue");
  assert.strictEqual(f("C:\\Users\\test"), '"C:\\\\Users\\\\test"');
  assert.strictEqual(f('a"b'), '"a\\"b"');
  assert.strictEqual(f("a\nb"), '"a b"');
});

it("summaryCacheKey：切模型/切 magpie 路由/省钱模型都会换 key", () => {
  const k = has("summaryCacheKey");
  const base = makeInstance({ magpieEnabled: false, llmModel: "deepseek-chat", noteModel: "", cheapModel: "", llmApiKey: "x" });
  const other = makeInstance({ magpieEnabled: false, llmModel: "gpt-4o", noteModel: "", cheapModel: "", llmApiKey: "x" });
  assert.notStrictEqual(k(base.settings, { title: "t" }, "body", {}), k(other.settings, { title: "t" }, "body", {}));
  const mag = makeInstance({ magpieEnabled: true, magpieModel: "m1", noteModel: "", llmModel: "deepseek-chat", cheapModel: "" });
  const mag2 = makeInstance({ magpieEnabled: true, magpieModel: "m2", noteModel: "", llmModel: "deepseek-chat", cheapModel: "" });
  assert.notStrictEqual(k(mag.settings, { title: "t" }, "body", {}), k(mag2.settings, { title: "t" }, "body", {}));
  const cheap = makeInstance({ magpieEnabled: true, magpieModel: "m1", noteModel: "", llmModel: "x", cheapModel: "cheap-1" });
  assert.notStrictEqual(k(mag.settings, { title: "t" }, "body", {}), k(cheap.settings, { title: "t" }, "body", {}));
  const directCheap = makeInstance({ magpieEnabled: false, llmModel: "deepseek-chat", noteModel: "", cheapModel: "cheap-2", llmApiKey: "x" });
  assert.notStrictEqual(k(base.settings, { title: "t" }, "body", {}), k(directCheap.settings, { title: "t" }, "body", {}));
});

it("parseVtt：相邻重复仍去重，但后面真正重复的台词保留", () => {
  const f = has("parseVtt");
  const vtt = ["WEBVTT", "", "00:00:01.000 --> 00:00:02.000", "对", "", "00:00:02.000 --> 00:00:03.000", "对", "",
    "00:00:10.000 --> 00:00:11.000", "好的", "", "00:00:20.000 --> 00:00:21.000", "对", ""].join("\n");
  eq(f(vtt), [[1, "对"], [10, "好的"], [20, "对"]]);
});

it("detectLink / canonicalUrl：B站 av、合集 bvid、YouTube live/embed、m3u8、host 锚定", () => {
  const d = has("detectLink");
  const c = has("canonicalUrl");
  eq(d("https://www.bilibili.com/video/av170001").kind, "bilibili");
  eq(d("https://www.bilibili.com/video/av170001").id, "av170001");
  eq(d("https://www.bilibili.com/video/bv1xx411c7mD").id, "BV1xx411c7mD");
  eq(d("https://www.bilibili.com/list/ml123?bvid=BV1xx411c7mD").kind, "bilibili");
  eq(d("https://www.youtube.com/live/dQw4w9WgXcQ").kind, "youtube");
  eq(d("https://www.youtube.com/embed/dQw4w9WgXcQ").kind, "youtube");
  eq(d("https://cdn.example.com/a.m3u8").kind, "direct");
  eq(d("https://cdn.example.com/a.mp4#t=10").kind, "direct");
  eq(d("https://www.youtube.com/redirect?q=https://www.tiktok.com/@a/video/123456789").kind, "web");
  eq(d("https://example.com/?u=https://www.bilibili.com/video/BV1xx411c7mD").kind, "web");
  assert.strictEqual(c("https://youtu.be/dQw4w9WgXcQ?t=5"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.strictEqual(c("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.strictEqual(c("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.ok(c("https://pan.baidu.com/share/init?surl=abc123").includes("surl=abc123"));
  assert.strictEqual(c("https://www.douyin.com/discover?modal_id=7718405255385320754"), "https://www.douyin.com/video/7718405255385320754");
  eq(d("[标题](https://b23.tv/AbCdEf)").kind, "short");
  eq(d("[标题](https://b23.tv/AbCdEf)").url, "https://b23.tv/AbCdEf");
  eq(d("see https://b23.tv/AbCdEf, thanks").url, "https://b23.tv/AbCdEf");
});

it("embedFor：B站 iframe 带时间戳，av 用 aid", () => {
  const f = has("embedFor");
  assert.ok(f({ kind: "bilibili", id: "BV1xx411c7mD", page: 2 }, 90).includes("&t=90"));
  assert.ok(f({ kind: "bilibili", id: "av170001", page: 1 }, 0).includes("aid=170001"));
});

it("webFavLinksFromText：YouTube / TikTok 链接解析、去重、忽略其它平台与其它行", () => {
  const f = has("webFavLinksFromText");
  const ytText = [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "看看这个 https://youtu.be/dQw4w9WgXcQ?t=5 很好",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=abcdefghijk",
    "https://www.tiktok.com/@u/video/7300000000000000000",
    "随便一行文字",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  ].join("\n");
  const yt = f(ytText, "youtube");
  eq(yt.map((x) => x.id), ["dQw4w9WgXcQ", "abcdefghijk"]);
  eq(yt[0].kind, "youtube");
  const ttText = [
    "https://www.tiktok.com/@u/video/7300000000000000000",
    "复制打开抖音 https://vm.tiktok.com/ZMabcdef/",
    "https://www.tiktok.com/embed/v2/7300000000000000001",
    "https://m.tiktok.com/v/7300000000000000002.html",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.tiktok.com/@u/video/7300000000000000000?is_from_webapp=1",
  ].join("\n");
  const tt = f(ttText, "tiktok");
  eq(tt.map((x) => x.kind), ["tiktok", "short", "tiktok", "tiktok"]);
  eq(tt.map((x) => x.id), ["7300000000000000000", "", "7300000000000000001", "7300000000000000002"]);
  eq(f("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "youtube").map((x) => x.id), ["dQw4w9WgXcQ"]);
  eq(f("", "youtube"), []);
  eq(f("https://www.bilibili.com/video/BV1xx411c7mD", "youtube"), []);
});

it("youtubePlaylistFromText：播放列表链接 / 裸 ID / watch&list / feed/liked", () => {
  const f = has("youtubePlaylistFromText");
  assert.strictEqual(f("https://www.youtube.com/playlist?list=PLabc123"), "PLabc123");
  assert.strictEqual(f("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc123&index=2"), "PLabc123");
  assert.strictEqual(f("PLabc123"), "PLabc123");
  assert.strictEqual(f("https://www.youtube.com/feed/liked"), "LL");
  assert.strictEqual(f("https://www.youtube.com/playlist?list=LL"), "LL");
  assert.strictEqual(f("list=UUBR8-60-B28hp2BmDPdntcQ"), "UUBR8-60-B28hp2BmDPdntcQ");
  assert.strictEqual(f("https://www.bilibili.com/video/BV1xx411c7mD"), "");
  assert.strictEqual(f("随便一行文字"), "");
  assert.strictEqual(f(""), "");
});

itAsync("rebuildIndex：TikTok/网页等类型也进索引（不再只认 B站/YouTube/抖音）", async () => {
  const inst = makeInstance();
  inst.noteIndex = new Map();
  const files = [
    { path: "a.md", extension: "md", url: "https://www.tiktok.com/@u/video/7300000000000000000" },
    { path: "b.md", extension: "md", url: "https://www.bilibili.com/video/BV1xx411c7mD" },
    { path: "c.md", extension: "md", url: "https://mp.weixin.qq.com/s/abc" },
    { path: "d.md", extension: "md", url: "videos/local.mp4" },
    { path: "e.md", extension: "md", url: "" },
  ];
  inst.app = {
    vault: { getMarkdownFiles: () => files, getAbstractFileByPath: () => null },
    metadataCache: { getFileCache: () => ({ frontmatter: {} }) },
  };
  inst.noteSource = (f) => f.url;
  await inst.rebuildIndex();
  assert.strictEqual(inst.noteIndex.size, 4, JSON.stringify(Array.from(inst.noteIndex.keys())));
  assert.ok(inst.noteIndex.has("https://www.tiktok.com/video/7300000000000000000"));
});

itAsync("loadSettings：老配置里开着的自动同步会被一次性关掉（默认关闭，需手动开启）", async () => {
  // 默认值必须是关闭（新安装不会自动同步）
  assert.strictEqual(internals.DEFAULT_SETTINGS.favAutoSync, false);
  assert.strictEqual(internals.DEFAULT_SETTINGS.favEveryMin, 0);
  assert.strictEqual(internals.DEFAULT_SETTINGS.favAutoSyncMigrated, false);
  const inst = makeInstance();
  inst.loadData = async () => ({ favAutoSync: true, favEveryMin: 60, favLastSync: 123456789 });
  inst.saveSettings = async () => {};
  await inst.loadSettings();
  assert.strictEqual(inst.settings.favAutoSync, false);
  assert.strictEqual(inst.settings.favEveryMin, 0);
  assert.strictEqual(inst.settings.favAutoSyncMigrated, true);
  // 迁移只做一次：用户之后手动开启的不会被再次关掉
  const inst2 = makeInstance();
  inst2.loadData = async () => ({ favAutoSync: true, favEveryMin: 30, favAutoSyncMigrated: true });
  inst2.saveSettings = async () => {};
  await inst2.loadSettings();
  assert.strictEqual(inst2.settings.favAutoSync, true);
  assert.strictEqual(inst2.settings.favEveryMin, 30);
  // 定时同步：总开关关闭时直接返回
  let opened = 0;
  const inst3 = makeInstance();
  inst3.settings.favAutoSync = false;
  inst3.settings.favEveryMin = 1;
  inst3.settings.favLastSync = 0;
  inst3.openFavSync = () => { opened += 1; };
  inst3.maybeTimerSync();
  assert.strictEqual(opened, 0);
});

itAsync("sanitizeProtocolUrl：库内相对路径/本地媒体文件放行，其它路径拒绝", async () => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const inst = makeInstance();
  const tf = new obsidianStub.TFile();
  tf.path = "videos/a.mp4";
  inst.app = {
    vault: {
      getAbstractFileByPath: (p) => (p === "videos/a.mp4" ? tf : null),
      adapter: { getFullPath: (p) => (p ? "C:\\Vault\\" + String(p).replace(/\//g, "\\") : "C:\\Vault") },
    },
  };
  assert.strictEqual(await inst.sanitizeProtocolUrl("videos/a.mp4"), "videos/a.mp4");
  assert.strictEqual(await inst.sanitizeProtocolUrl("https://example.com/a.mp4"), "https://example.com/a.mp4");
  assert.strictEqual(await inst.sanitizeProtocolUrl("../secret.txt"), "");
  assert.strictEqual(await inst.sanitizeProtocolUrl("notes/readme.txt"), "");
  assert.strictEqual(await inst.sanitizeProtocolUrl("C:\\Windows\\win.ini"), "");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-san-"));
  const mp4 = path.join(tmp, "clip.mp4");
  const txt = path.join(tmp, "secret.txt");
  fs.writeFileSync(mp4, "x");
  fs.writeFileSync(txt, "x");
  assert.strictEqual(await inst.sanitizeProtocolUrl(mp4), mp4);
  assert.strictEqual(await inst.sanitizeProtocolUrl(txt), "");
  fs.rmSync(tmp, { recursive: true, force: true });
});


it("panelPruneCount：不超过上限不删，超了按 mtime 最旧删到 200", () => {
  const f = has("panelPruneCount");
  assert.strictEqual(f(0), 0);
  assert.strictEqual(f(240), 0, "正好等于上限不动手");
  assert.strictEqual(f(241), 41, "刚超一个也只删到 200");
  assert.strictEqual(f(1000), 800);
  assert.strictEqual(f(300, 240, 200), 100);
  assert.strictEqual(f(300, 10, 5), 295, "上限/保留数可传参");
  assert.strictEqual(f("abc"), 0, "脏数据当成 0");
});

it("ytDlpPythonCandidates：Windows 找 Scripts\\yt-dlp.exe，macOS/Linux 找 bin 与 Homebrew（1.9.20）", () => {
  const f = has("ytDlpPythonCandidates");
  eq(f("C:\\P\\python.exe", true, ""), [
    "C:\\P\\yt-dlp.exe",
    "C:\\P\\Scripts\\yt-dlp.exe",
    "C:\\P\\..\\Scripts\\yt-dlp.exe",
  ]);
  const mac = f("/opt/homebrew/bin/python3", false, "/Users/me/");
  assert.ok(mac.includes("/opt/homebrew/bin/yt-dlp"));
  assert.ok(mac.includes("/usr/local/bin/yt-dlp"));
  assert.ok(mac.includes("/Users/me/.local/bin/yt-dlp"));
  assert.ok(!mac.some((p) => p.includes("Scripts")), "macOS 不该找 Scripts");
  const venv = f("/Users/me/venv/bin/python3", false, "/Users/me");
  assert.ok(venv.includes("/Users/me/venv/bin/yt-dlp"), "venv 的 yt-dlp 与解释器同目录");
  assert.ok(venv.includes("/Users/me/venv/bin/bin/yt-dlp"));
  // 没路径的裸名字不推目录；Windows 由 pythonCandidates 展开，不猜固定盘符
  eq(f("python3", true, ""), []);
  eq(f("", true, ""), []);
  eq(f("", false, ""), ["/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp"]);
});

it("classifyFailure：登录/抓不到/转录/模型四类认得出来，剩下的返回 null", () => {
  const f = has("classifyFailure");
  // 产物在 vm 里跑，跨 realm 的对象不能直接 deepStrictEqual，先拍平成普通对象
  const pick = (o) => (o ? { platform: o.platform, code: o.code, degrade: o.degrade } : null);
  assert.strictEqual(f(""), null);
  assert.strictEqual(f("完全不认识的一句话"), null);
  assert.deepStrictEqual(pick(f("B站 Cookie 已过期")), { platform: "bili", code: "login", degrade: false });
  assert.deepStrictEqual(pick(f("抖音未登录")), { platform: "douyin", code: "login", degrade: true }, "抖音登录态可降级");
  assert.deepStrictEqual(pick(f("抓不到可播放的视频")), { platform: "douyin", code: "capture", degrade: true });
  assert.deepStrictEqual(pick(f("whisper 没装")), { platform: "asr", code: "missing", degrade: false });
  assert.deepStrictEqual(pick(f("本地转录环境不可用")), { platform: "asr", code: "missing", degrade: false });
  assert.deepStrictEqual(pick(f("模型接口 401")), { platform: "model", code: "api", degrade: false });
  assert.deepStrictEqual(pick(f("抖音接口返回空")), { platform: "douyin", code: "capture", degrade: true }, "只看出平台时兜底通用");
});

it("progressSeed / progressView / progressReset：进度条该写什么全由纯函数决定", () => {
  const seed = has("progressSeed");
  const s0 = seed(undefined, 1000);
  assert.strictEqual(s0.title, "生成笔记", "没给标题时兜底");
  assert.strictEqual(s0.stage, "准备中");
  assert.strictEqual(s0.done, 0);
  assert.strictEqual(s0.total, 0);
  assert.strictEqual(s0.start, 1000);
  assert.strictEqual(seed("生成笔记", 5).title, "生成笔记");

  const view = has("progressView");
  // 没有总量 → 不确定态：不写 aria-valuenow、不画 scaleX
  const v0 = view({ title: "生成笔记", stage: "下载直链", done: 0, total: 0, start: 0 }, 65000);
  assert.strictEqual(v0.indeterminate, true);
  assert.strictEqual(v0.busy, "true");
  assert.strictEqual(v0.fill, "");
  assert.strictEqual(v0.aria.role, "progressbar");
  assert.strictEqual(v0.aria["aria-valuemin"], "0");
  assert.strictEqual(v0.aria["aria-valuemax"], "100");
  assert.strictEqual(v0.aria["aria-valuenow"], undefined, "不确定态不能有 valuenow");
  assert.strictEqual(v0.text, "生成笔记 · 下载直链 · 已用 1:05");

  // 有总量 → 确定态：百分比取整、fill 用 scaleX
  const v1 = view({ title: "生成笔记", stage: "抽帧", done: 4, total: 8, start: 0 }, 5000);
  assert.strictEqual(v1.indeterminate, false);
  assert.strictEqual(v1.aria["aria-valuenow"], "50");
  assert.strictEqual(v1.fill, "scaleX(0.5000)");
  assert.strictEqual(v1.text, "生成笔记 · 抽帧 · 4/8 · 已用 0:05");

  // 超量（done > total）不产生 >100% 的进度
  const v2 = view({ title: "x", stage: "写笔记", done: 9, total: 8, start: 0 }, 0);
  assert.strictEqual(v2.aria["aria-valuenow"], "100");
  assert.strictEqual(v2.fill, "scaleX(1.0000)");
  assert.strictEqual(v2.text, "x · 写笔记 · 8/8 · 已用 0:00");

  // 漏传对象也不能炸（paintProgress 在没有 _prog 时会直接返回，但纯函数自身要稳）
  const v3 = view(null, 0);
  assert.strictEqual(v3.indeterminate, true);
  assert.strictEqual(typeof v3.text, "string");

  const reset = has("progressReset");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(reset(undefined))), { text: "", busy: "false" });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(reset("笔记生成好了：a.md"))), { text: "笔记生成好了：a.md", busy: "false" });
});

it("playerMsgText：加载失败 / 播放失败 / 透传三种文案", () => {
  const f = has("playerMsgText");
  assert.strictEqual(f("load"), "视频加载失败（直链可能已过期），点此重试");
  assert.strictEqual(f("play", "NotAllowedError"), "播放失败：NotAllowedError");
  assert.strictEqual(f("play"), "播放失败：未知错误", "没有 e.message 时不能出现 undefined");
  assert.strictEqual(f("other", "自定义提示"), "自定义提示");
  assert.strictEqual(f("other"), "");
});

it("倍速档位表只剩一份：PLAY_RATES 用在正文播放器和内嵌播放器上", () => {
  const next = has("nextPlayRate");
  const text = has("rateText");
  // 内嵌（webview）播放器走同一个 nextPlayRate：0.75 → 1 → 1.25 → 1.5 → 2 → 0.75
  let cur = 1;
  const seen = [];
  for (let i = 0; i < 6; i += 1) { cur = next(cur); seen.push(cur); }
  eq(seen, [1.25, 1.5, 2, 0.75, 1, 1.25]);
  // 1.5 显示成 1.50x 是历史行为（1.9.8 之前就是这样），这里只锁住「没被改成 1.5x」
  eq(seen.map(text), ["1.25x", "1.50x", "2.0x", "0.75x", "1.0x", "1.25x"]);
});

it("pruneFavCacheSources：收藏夹缓存超过上限时淘汰最久没刷新的", () => {
  const prune = has("pruneFavCacheSources");
  // 不超上限：一个都不删
  const a = { s1: { at: 1 }, s2: { at: 2 } };
  eq(prune(a, 10), []);
  eq(Object.keys(a), ["s1", "s2"]);
  // 超上限：留 keep 个最新的，返回被删的键（从旧到新）
  const b = { s1: { at: 10 }, s2: { at: 50 }, s3: { at: 30 }, s4: { at: 40 }, s5: { at: 20 } };
  eq(prune(b, 2), ["s1", "s5", "s3"]);
  eq(Object.keys(b), ["s2", "s4"]);
  // 没有 at 的当最旧，最先被删
  const c = { old: {}, fresh: { at: 99 } };
  eq(prune(c, 1), ["old"]);
  eq(Object.keys(c), ["fresh"]);
  // 脏数据：keep=0 全删；空 / null / 非对象不炸
  const d = { x: { at: 1 }, y: { at: 2 } };
  eq(prune(d, 0), ["x", "y"]);
  eq(Object.keys(d), []);
  eq(prune({}, 5), []);
  eq(prune(null, 5), []);
  eq(prune("oops", 5), []);
  // keep 非法（NaN）按 0 处理，不变成「全删」以外的怪行为
  eq(prune({ p: { at: 1 } }, "abc"), ["p"]);
});

it("pickAsrDeps：跳过跑不起来的候选，优先用真装了包的那个解释器", () => {
  const pick = has("pickAsrDeps");
  // 真实事故现场：第一个候选是 Windows 商店的 python3 占位符（退出码 9009），
  // 以前它会直接断定「未安装」，导致 venv 里装好的包看不见。
  const rows = [
    { ok: false, python: "python3", fasterWhisper: null, opencc: null, err: "退出码 9009" },
    { ok: true, python: "python", fasterWhisper: null, opencc: null },
    { ok: true, python: "C:\\Users\\x\\.vns\\python\\Scripts\\python.exe", fasterWhisper: "1.2.1", opencc: "ok" },
  ];
  eq(pick(rows).python, "C:\\Users\\x\\.vns\\python\\Scripts\\python.exe");
  eq(pick(rows).fasterWhisper, "1.2.1");
  // 只有一半装好也算装上（opencc 缺、faster-whisper 在）
  eq(pick([{ ok: true, python: "a" }, { ok: true, python: "b", fasterWhisper: "1.0" }]).python, "b");
  // 一个都没装但能跑：返回第一个跑得起来的，而不是报错
  eq(pick([{ ok: false, python: "z", err: "x" }, { ok: true, python: "y" }]).python, "y");
  // 全都跑不起来：返回第一条（带 err），供上层显示原因
  eq(pick([{ ok: false, python: "z", err: "退出码 9009" }]).err, "退出码 9009");
  // 空 / 非法输入不炸
  eq(pick([]), null);
  eq(pick(null), null);
});

it("pythonVersionOk：本地转录只认 3.11 及以上（3.10 不该显示绿）", () => {
  const ok = has("pythonVersionOk");
  eq(ok("3.12.10"), true);
  eq(ok("3.11.0"), true);
  eq(ok("3.11"), true);
  eq(ok("4.0.1"), true);
  eq(ok("3.10.11"), false);
  eq(ok("3.9.13"), false);
  eq(ok("2.7.18"), false);
  eq(ok(""), false);
  eq(ok("abc"), false);
  eq(ok(null), false);
});

it("transcriptSearchParts：元字符转义 / 忽略大小写 / 无命中返回 null（PR #13）", () => {
  const f = has("transcriptSearchParts");
  eq(f("a(b)c", "(b)"), ["a", "(b)", "c"]);
  eq(f("A a", "a"), ["", "A", " ", "a", ""]);
  eq(f("C++ 和 a.b", "++"), ["C", "++", " 和 a.b"]);
  eq(f("a.b", "."), ["a", ".", "b"]);
  eq(f("hello", "zzz"), null);
  eq(f("hello", ""), null);
  eq(f("hello", "  "), null);
  eq(f("", "x"), null);
});

it("transcriptRowAt：按起始秒找最后一条 start<=sec（PR #13 跟随）", () => {
  const f = has("transcriptRowAt");
  const rows = ["0", "5", "12", "30"];
  eq(f(rows, -1), -1);
  eq(f(rows, 0), 0);
  eq(f(rows, 4.9), 0);
  eq(f(rows, 5), 1);
  eq(f(rows, 29), 2);
  eq(f(rows, 30), 3);
  eq(f(rows, 999), 3);
  eq(f([], 5), -1);
  eq(f(null, 5), -1);
});
