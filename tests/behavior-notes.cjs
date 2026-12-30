// 行为测试（二）：笔记写入 / Canvas / 类方法 / 界面与快捷键
// 由 tests/behavior.cjs 入口按顺序 require；共享 it/itAsync/eq/has 在 behavior-harness.cjs
const { assert, internals, makeInstance, log, it, itAsync, eq, has } = require("./behavior-harness.cjs");

/* ---------------- ③ 笔记原地更新：只换自动区段 ---------------- */
const NOTE_WITH_HANDWRITE = [
  "---",
  "title: 测试笔记",
  "source: https://www.bilibili.com/video/BV1a?p=2",
  "tags:",
  "  - videos",
  "---",
  "",
  "<!-- vns:auto:start -->",
  "## 要点",
  "- 旧要点",
  "<!-- vns:auto:end -->",
  "",
  "## 我的笔记",
  "",
  "这段是手写的，重新生成时不能动。",
  "",
].join("\n");

it("mergeAutoRegion：替换只动标记区段，手写段落原样保留", () => {
  const mergeAutoRegion = has("mergeAutoRegion");
  const block = "<!-- vns:auto:start -->\n## 要点\n- 新要点\n<!-- vns:auto:end -->";
  const out = mergeAutoRegion(NOTE_WITH_HANDWRITE, block);
  assert.strictEqual(out.mode, "replace");
  assert.ok(out.text.includes("- 新要点"), "新内容没写进去");
  assert.ok(!out.text.includes("- 旧要点"), "旧自动内容没被替换");
  assert.ok(out.text.includes("这段是手写的，重新生成时不能动。"), "手写段落丢了");
  // frontmatter 也不能动
  assert.ok(out.text.startsWith("---\ntitle: 测试笔记"), "frontmatter 被改了");
  // 重复替换结果稳定（幂等）
  assert.strictEqual(mergeAutoRegion(out.text, block).text, out.text);
});

it("mergeAutoRegion：旧笔记没有标记时插入新块、原正文整段保留", () => {
  const mergeAutoRegion = has("mergeAutoRegion");
  const legacy = "---\ntitle: 老笔记\n---\n\n# 老标题\n\n以前手写的内容。\n";
  const block = "<!-- vns:auto:start -->\n## 要点\n- 新\n<!-- vns:auto:end -->";
  const out = mergeAutoRegion(legacy, block);
  assert.strictEqual(out.mode, "insert");
  assert.ok(out.text.indexOf(block) > out.text.indexOf("title: 老笔记"), "新块应插在 frontmatter 之后");
  assert.ok(out.text.includes("以前手写的内容。"), "旧正文被吞了");
  assert.ok(out.text.startsWith("---\ntitle: 老笔记"), "frontmatter 被改了");
});

it("mergeAutoRegion：空文件走 create", () => {
  const mergeAutoRegion = has("mergeAutoRegion");
  const block = "<!-- vns:auto:start -->\nA\n<!-- vns:auto:end -->";
  eq(mergeAutoRegion("", block), { text: block, mode: "create" });
  eq(mergeAutoRegion("   \n\n", block), { text: block, mode: "create" });
});

it("wrapAutoBlock：不会重复套娃；autoRegionOf 能取出区段", () => {
  const wrapAutoBlock = has("wrapAutoBlock");
  const autoRegionOf = has("autoRegionOf");
  const once = wrapAutoBlock("正文");
  assert.ok(once.startsWith("<!-- vns:auto:start -->"));
  assert.strictEqual(wrapAutoBlock(once), once);
  const region = autoRegionOf("前\n" + once + "\n后");
  assert.ok(region && region.inner.includes("正文"));
  assert.strictEqual(autoRegionOf("没有标记"), null);
});

it("stripAutoRegion：剥掉自动区段后只剩手写内容", () => {
  const stripAutoRegion = has("stripAutoRegion");
  const out = stripAutoRegion(NOTE_WITH_HANDWRITE);
  assert.ok(!out.includes("- 旧要点"));
  assert.ok(out.includes("这段是手写的"));
});

/* ---------------- ③ Canvas 复用：保留用户节点 ---------------- */
it("mergeCanvas：只换插件节点，用户节点与坐标保留", () => {
  const mergeCanvas = has("mergeCanvas");
  const existing = {
    nodes: [
      { id: "vns-auto-old1", type: "text", text: "旧插件节点", x: 0, y: 0, width: 320, height: 120 },
      { id: "user-1", type: "text", text: "我加的", x: 600, y: 40, width: 260, height: 100 },
    ],
    edges: [
      { id: "vns-auto-e1", fromNode: "vns-auto-old1", toNode: "user-1" },
      { id: "user-e1", fromNode: "user-1", toNode: "user-1" },
    ],
  };
  const pluginNodes = [{ id: "vns-auto-new1", type: "text", text: "新插件节点", x: 0, y: 0, width: 320, height: 120 }];
  const pluginEdges = [{ id: "vns-auto-ne1", fromNode: "vns-auto-new1", toNode: "vns-auto-new1" }];
  const out = mergeCanvas(existing, pluginNodes, pluginEdges);
  const ids = out.nodes.map((n) => n.id);
  assert.ok(ids.includes("user-1"), "用户节点丢了");
  assert.ok(ids.includes("vns-auto-new1"), "新插件节点没写进去");
  assert.ok(!ids.includes("vns-auto-old1"), "旧插件节点没被替换");
  assert.strictEqual(out.nodes.find((n) => n.id === "user-1").x, 600, "用户节点坐标被改了");
  // 插件列挪到用户节点左侧，避免叠在一起
  assert.ok(out.nodes.find((n) => n.id === "vns-auto-new1").x < 600 - 300);
  // 连线同样只换插件的
  const eids = out.edges.map((e) => e.id);
  assert.ok(eids.includes("user-e1") && eids.includes("vns-auto-ne1") && !eids.includes("vns-auto-e1"));
});

it("mergeCanvas：空画布时插件节点保持原布局", () => {
  const mergeCanvas = has("mergeCanvas");
  const out = mergeCanvas(null, [{ id: "vns-auto-a", x: 0, y: 10 }], []);
  eq(out.nodes.map((n) => n.x), [0]);
  eq(out.nodes.map((n) => n.y), [10]);
});

it("mergeCanvas：按插件整块右边缘往左挪，右列要点也不压用户节点", () => {
  const mergeCanvas = has("mergeCanvas");
  const pluginNodes = [
    { id: "vns-auto-r", x: 0, y: 0, width: 360, height: 120 },
    { id: "vns-auto-b1", x: 540, y: 0, width: 360, height: 120 },
  ];
  const out = mergeCanvas({ nodes: [{ id: "user-1", x: 1000, y: 30, width: 260, height: 100 }] }, pluginNodes, []);
  const pluginRight = Math.max(...out.nodes.filter((n) => n.id.startsWith("vns-auto-")).map((n) => n.x + n.width));
  const userLeft = out.nodes.find((n) => n.id === "user-1").x;
  assert.ok(pluginRight <= userLeft - 160, `插件右列压到用户节点：${pluginRight} vs ${userLeft}`);
});

it("canvasTextHeight：中文按全宽估算、长文不封死在 420", () => {
  const canvasTextHeight = has("canvasTextHeight");
  assert.strictEqual(canvasTextHeight("短", 360), 108);
  const bullet = "MCP 可理解为即插即用的标准插头，类似手机的 Type-C 接口；在 WorkBuddy 里它直接就叫“连接器”，不用懂代码，点几下把腾讯文档、高德地图等开关打开，AI 就自动连上，用大白话就能让它干活。";
  const h1 = canvasTextHeight(bullet, 360);
  assert.ok(h1 >= 170, `103 字中文要点只有 ${h1}px，会被节点裁掉`);
  const long = "这是一段很长的中文内容，用来验证高度估算不会把长文本封顶在 420。".repeat(18);
  assert.ok(canvasTextHeight(long, 360) > 500, "长文高度仍然被 420 封顶");
  assert.ok(canvasTextHeight(long, 360) > canvasTextHeight(bullet, 360));
});

it("buildCanvasLayout：根在左、要点在右，连线只走两列之间的空白走廊", () => {
  const buildCanvasLayout = has("buildCanvasLayout");
  let seq = 0;
  const idFactory = () => `vns-auto-t${++seq}`;
  const bullets = ["第一条要点".repeat(6), "第二条要点".repeat(8), "第三条要点".repeat(4), "第四条要点".repeat(7)];
  const out = buildCanvasLayout({ title: "测试视频", summary: "这是一段概要，用来说明主题。", bullets, idFactory });
  assert.strictEqual(out.nodes.length, 5);
  const root = out.nodes[0];
  const list = out.nodes.slice(1);
  assert.strictEqual(root.x, 0);
  const rootRight = root.x + root.width;
  const bulletX = list[0].x;
  assert.ok(bulletX >= rootRight + 100, "左右两列没有留出足够走廊");
  for (const b of list) assert.strictEqual(b.x, bulletX, "要点没有对齐到同一列");
  // 右列节点不重叠，且垂直顺序与输入一致
  for (let i = 1; i < list.length; i += 1) {
    assert.ok(list[i].y >= list[i - 1].y + list[i - 1].height + 20, "右列要点互相重叠");
    assert.ok(list[i].height >= 108);
  }
  // 根节点在右列整体高度上居中
  const colTop = list[0].y;
  const colBottom = list[list.length - 1].y + list[list.length - 1].height;
  const rootMid = root.y + root.height / 2;
  assert.ok(Math.abs(rootMid - (colTop + colBottom) / 2) <= 1, "根节点没有垂直居中");
  // 走廊里除了根节点外没有任何节点（连线不会穿过内容框）
  for (const n of list) assert.ok(n.x >= rootRight, "有节点落进连线走廊");
  for (const n of out.nodes) {
    const spansCorridor = n.x < bulletX && n.x + n.width > rootRight;
    assert.ok(!spansCorridor || n.id === root.id, `节点 ${n.id} 横跨了连线走廊`);
  }
  // 每条要点都从根节点右侧拉线到要点左侧
  assert.strictEqual(out.edges.length, list.length);
  for (let i = 0; i < list.length; i += 1) {
    const e = out.edges[i];
    assert.strictEqual(e.fromNode, root.id);
    assert.strictEqual(e.toNode, list[i].id);
    assert.strictEqual(e.fromSide, "right");
    assert.strictEqual(e.toSide, "left");
  }
});

/* ---------------- ③ 写笔记入口（writeAutoNote）真调用：假 vault 跑一遍 ---------------- */
itAsync("B 站合集元数据保留跨 BVID 的分集链接", async () => {
  const inst = makeInstance();
  inst.biliHeaders = () => ({});
  inst.requestJson = async () => ({ data: {
    title: "合集",
    pages: [{ page: 1, part: "第一讲" }, { page: 2, part: "第二讲" }],
    ugc_season: { sections: [{ episodes: [
      { bvid: "BV1firstpart", title: "单稿分 P" },
      { bvid: "BV1otherpart", title: "第三讲", page: { page: 2 } },
    ] }] },
  } });
  const { biliEpisodes } = await inst.fetchMeta({ kind: "bilibili", id: "BV1firstpart", page: 1 });
  eq(biliEpisodes.map((episode) => episode.url), [
    "https://www.bilibili.com/video/BV1firstpart",
    "https://www.bilibili.com/video/BV1firstpart?p=2",
    "https://www.bilibili.com/video/BV1otherpart?p=2",
  ]);
});

itAsync("目录命名由简介和 UP 主评论补全，并忽略观众置顶评论", async () => {
  const inst = makeInstance();
  inst.hasLlm = () => false;
  inst.biliHeaders = () => ({});
  inst.requestJson = async () => ({
    code: 0,
    data: {
      top: { upper: { mid: 42, content: { message: "教材：《其他教材》第9版" } } },
      replies: [{ mid: 7, content: { message: "教材：《运筹学》第3版，由陈明主讲。" } }],
    },
  });
  const course = await inst.courseWithUploaderComments({ name: "运筹学", aid: 123, uploaderId: 7, uploader: "雨迹" });
  assert.strictEqual(await inst.suggestCourseFolderName(course), "《运筹学》（第3版） · 陈明");
});

itAsync("视频归档拒绝越界目录、自定义内容主目录不再误写到根目录 Clippings", async () => {
  const inst = require("./harness.cjs").loadPlugin().makeInstance();
  inst.settings = { contentRoot: "Clippings", inboxFolder: "VideoNote/Clippings" };
  assert.strictEqual(inst.videoNoteFolder(), "VideoNote/Clippings");
  await assert.rejects(inst.checkedVideoFolder("Clippings/课程"), /超出/);
  await assert.rejects(inst.checkedVideoFolder("VideoNote/Clippings/../课程"), /超出/);
  assert.strictEqual(await inst.checkedVideoFolder(inst.favNoteDir("课程")), "VideoNote/Clippings/课程");
  await assert.rejects(inst.checkedVideoFolder("VideoNote/Clippings2/课程"), /超出/);
  inst.settings.inboxFolder = "Clippings";
  assert.strictEqual(await inst.checkedVideoFolder(inst.favNoteDir("课程")), "课程");
  // 自定义内容主目录：默认收藏夹笔记也落在这个目录下，而不是根目录 Clippings
  assert.strictEqual(inst.favNoteDir(""), "Clippings");
  inst.settings.contentRoot = "我的笔记";
  assert.strictEqual(inst.videoNoteFolder(), "我的笔记");
  assert.strictEqual(inst.favNoteDir(""), "我的笔记");
  assert.strictEqual(inst.favNoteDir("课程"), "我的笔记/课程");
  await assert.rejects(inst.checkedVideoFolder("Clippings/课程"), /超出/);
});

itAsync("本地媒体归档：课程优先、通用目录回退、文档跳过", async () => {
  const inst = makeInstance();
  inst.settings = { contentRoot: "视频" };
  let probes = 0;
  inst.hasLlm = () => { probes++; return false; };
  const link = { kind: "file", url: "/Users/test/Downloads/2-1.mp4" };
  assert.ok(inst.isLocalMedia(link));
  assert.ok(!inst.isLocalMedia({ kind: "file", url: "/Users/test/教材.pdf" }));
  assert.strictEqual((await inst.localMediaArchive(link, "", "")).folder, "视频/2-1");
  assert.strictEqual(probes, 0);
  inst.settings.localArchiveAI = true;
  link.url = "课程资料/2-1.mp4";
  assert.strictEqual((await inst.localMediaArchive(link, "", "")).folder, "视频/课程资料");
  assert.strictEqual((await inst.localMediaArchive(link, "线性代数", "")).folder, "视频/线性代数");
  assert.strictEqual(probes, 1);
});

itAsync("writeAutoNote：重复导入不产生第二个文件；force 原地更新且手写段落保留", async () => {
  const { makeInstance, obsidianStub } = require("./harness.cjs").loadPlugin();
  const TFile = obsidianStub.TFile;
  const files = new Map();
  const mkFile = (p) => Object.assign(new TFile(), { path: p, extension: "md", basename: p.split("/").pop().replace(/\.md$/, "") });
  const vault = {
    adapter: {
      async exists(p) { return files.has(p) || [...files.keys()].some((k) => k.startsWith(p + "/")); },
      async mkdir() {},
      async write(p, t) { files.set(p, t); },
      async read(p) { return files.get(p) || ""; },
      async remove(p) { files.delete(p); },
      async list(p) {
        const prefix = p + "/";
        return { files: [...files.keys()].filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes("/")), folders: [] };
      },
      async stat() { return { mtime: Date.now() }; },
      getResourcePath: (p) => `app://local/${p}`,
    },
    getAbstractFileByPath(p) { return files.has(p) ? mkFile(p) : null; },
    async create(p, t) { files.set(p, t); return mkFile(p); },
    async read(f) { return files.get(f.path) || ""; },
    async modify(f, t) { files.set(f.path, t); },
    async createFolder() {},
    getMarkdownFiles() { return []; },
  };
  const opened = [];
  const inst = makeInstance();
  inst.app = {
    vault,
    workspace: { getLeaf: () => ({ openFile: async (f) => opened.push(f.path) }) },
    metadataCache: { getFileCache: () => null },
  };
  inst.noteIndex = new Map();
  inst.settings.inboxFolder = "Clippings";

  const link = { kind: "bilibili", id: "BV1test", page: 1, url: "https://www.bilibili.com/video/BV1test" };
  const md = [
    "---", "title: 测试视频", "source: https://www.bilibili.com/video/BV1test", "---", "",
    "<!-- vns:auto:start -->", "## 要点", "- 第一版", "<!-- vns:auto:end -->", "",
  ].join("\n");

  // 1) 第一次：正常新建
  const course = { name: "运筹学（期末速通）", uploader: "雨迹_数学系专业课", basename: "P01 第一讲" };
  const [a, concurrent] = await Promise.all([
    inst.writeAutoNote(link, { title: "测试视频", course }, md, {}),
    inst.writeAutoNote({ ...link, url: link.url + "/?p=1&spm_id_from=share" }, { title: "测试视频", course }, md, {}),
  ]);
  assert.strictEqual(a.path, "Clippings/运筹学（期末速通） · 雨迹/P01 第一讲.md");
  assert.strictEqual(concurrent.path, a.path);
  assert.strictEqual(a.mode, "created");
  inst.rememberNote(link.url, a.path);
  assert.strictEqual(files.size, 1, "第一次应该只有一个文件");

  // 2) 再生成一次（不 force）：打开已有，不新建
  const b = await inst.writeAutoNote(link, { title: "测试视频" }, md, {});
  assert.strictEqual(b.mode, "opened");
  assert.strictEqual(b.path, a.path);
  assert.strictEqual(files.size, 1, "重复导入又造了一个文件");
  assert.deepStrictEqual(opened, [a.path], "没有打开已有笔记");

  // 3) 用户手写一段，再 force 重新生成
  const hand = "\n## 我的笔记\n\n手写内容不能丢。\n";
  files.set(a.path, files.get(a.path) + hand);
  const md2 = md.replace("- 第一版", "- 第二版");
  const c = await inst.writeAutoNote(link, { title: "测试视频" }, md2, { force: true });
  assert.strictEqual(c.mode, "updated");
  assert.strictEqual(c.path, a.path, "原地更新不应该换路径");
  const after = files.get(a.path);
  assert.ok(after.includes("- 第二版"), "自动区段没更新");
  assert.ok(!after.includes("- 第一版"), "旧自动内容还在");
  assert.ok(after.includes("手写内容不能丢。"), "手写段落丢了");
  assert.strictEqual(files.size, 2, "多出来的应该是备份文件（.vns/backup/…）");
  const backup = [...files.keys()].find((k) => k.startsWith(".vns/backup/"));
  assert.ok(backup, "覆盖前没有备份");
  assert.ok(files.get(backup).includes("- 第一版"), "备份里应是旧版本");
});

it("favCountLabel：计数文案不倒挂，总数缺失/偏小时只报已知条数", () => {
  const f = has("favCountLabel");
  // 正常：已知比总数少 → 显示比例
  assert.strictEqual(f(20, 47), "20 / 共 47 条");
  // 倒挂：缓存条数比接口总数多（跨收藏夹缓存 / 口径不同）→ 不能出现「共 2 条」
  assert.strictEqual(f(3, 2), "3 条");
  assert.strictEqual(f(20, 0), "20 条");
  assert.strictEqual(f(0, 0), "0 条");
  // 还没加载但已知总数：显示「0 / 共 12 条」（这是有信息量的，0 条会让人以为收藏夹是空的）
  assert.strictEqual(f(0, 12), "0 / 共 12 条");
  // 非法值
  assert.strictEqual(f(undefined, undefined), "0 条");
  assert.strictEqual(f("7", "9"), "7 / 共 9 条");
  assert.strictEqual(f(5, 5), "5 条");
  assert.strictEqual(f(-3, -1), "0 条");
});

it("epubChapterTitle：h1-h3 > title > 正文首行，文件名只当兜底", () => {
  const f = has("epubChapterTitle");
  // h1 优先（带标签、实体、空白）
  assert.strictEqual(f("<html><body><h1>第一章 &amp; 起点</h1><p>x</p></body></html>"), "第一章 & 起点");
  // h1 缺失时用 <title>
  assert.strictEqual(f("<html><head><title>第二章 取舍</title></head><body><p>x</p></body></html>"), "第二章 取舍");
  // h2 / h3 也认
  assert.strictEqual(f("<h2>小节 A</h2>"), "小节 A");
  assert.strictEqual(f("<h3>小节 B</h3>"), "小节 B");
  // 都没有 → 空串（调用方回退正文首行 / 文件名）
  assert.strictEqual(f("<p>只有正文</p>"), "");
  assert.strictEqual(f(""), "");
  assert.strictEqual(f(null), "");
});

it("asrErrorText：从 bridge 日志里只挑出人话那一句", () => {
  const f = has("asrErrorText");
  const sample = [
    "python → \\Local\\Programs\\Python\\Python312\\Lib\\site-packages\\nvidia\\cublas\\bin; C:\\Users\\x\\site-packages\\nvidia\\cudnn\\bin",
    "$ GET https://v11-weba.douyinvod.com/abc/video",
    "[asr] 直链下载失败，回退 yt-dlp：HTTP Error 403: Forbidden",
    "$ C:\\Python312\\Scripts\\yt-dlp.exe -f bestaudio https://www.douyin.com/video/123",
    "[error] 音频下载失败: ERROR: [Douyin] 123: Fresh cookies (not necessarily logged in) are needed",
  ].join("\r\n");
  assert.strictEqual(f(sample), "音频下载失败: ERROR: [Douyin] 123: Fresh cookies (not necessarily logged in) are needed");
  // 纯日志 → 兜底文案
  assert.strictEqual(f("[asr] x\n$ GET https://a.com/b"), "本地转录失败（详情见诊断日志）");
  assert.strictEqual(f(""), "");
  assert.strictEqual(f(null), "");
  // 超长截断
  assert.ok(f("[error] " + "字".repeat(400)).length <= 161);
});

it("biliPartLabel：P{页} {标题} · {时长}，缺字段不留下多余空格", () => {
  const f = has("biliPartLabel");
  assert.strictEqual(f({ page: 1, part: "序言", duration: 92 }), "P1 序言 · 1:32");
  assert.strictEqual(f({ page: 12 }), "P12");
  assert.strictEqual(f({ page: 2, duration: 60 }), "P2 · 1:00");
  assert.strictEqual(f({ part: "只有标题" }), "P1 只有标题");
  assert.strictEqual(f(null), "P1");
  assert.strictEqual(f({ page: 0, part: "  ", duration: -5 }), "P1");
});

it("tsLink / seekUrl：应用内时间戳链接带分集，浏览器地址用 t=p 参数", () => {
  const tsLink = has("tsLink");
  const seekUrl = has("seekUrl");
  const link = { kind: "bilibili", id: "BV1xx411c7mD", page: 3, url: "https://www.bilibili.com/video/BV1xx411c7mD?p=3" };
  const inApp = tsLink(link, 95, "inapp");
  assert.ok(inApp.startsWith("obsidian://vns?"), inApp);
  assert.ok(inApp.indexOf("t=95") > 0, inApp);
  assert.ok(inApp.indexOf("p=3") > 0, inApp);
  // 第 1 集不带 p
  const inApp1 = tsLink({ kind: "bilibili", id: "BV1xx411c7mD", page: 1, url: "https://www.bilibili.com/video/BV1xx411c7mD" }, 5, "inapp");
  assert.ok(inApp1.indexOf("p=") < 0, inApp1);
  // 浏览器地址：B站拼 ?t=，YouTube 用 youtu.be
  const br = seekUrl(link, 95);
  assert.ok(br.indexOf("?t=95") > 0 && br.indexOf("p=3") > 0, br);
  const yt = seekUrl({ kind: "youtube", id: "abc1234defg", url: "https://www.youtube.com/watch?v=abc1234defg" }, 42);
  assert.strictEqual(yt, "https://youtu.be/abc1234defg?t=42");
  // 秒数取整、负数为 0
  assert.ok(tsLink(link, -3, "inapp").indexOf("t=0") > 0);
  assert.ok(tsLink(link, 9.7, "inapp").indexOf("t=9") > 0);
});

it("embedFor：B站按分集拼 page，YouTube 走 t 参数", () => {
  const f = has("embedFor");
  const b = f({ kind: "bilibili", id: "BV1xx411c7mD", page: 4 }, 30);
  assert.ok(b.indexOf("bvid=BV1xx411c7mD") > 0 && b.indexOf("page=4") > 0, b);
  const b1 = f({ kind: "bilibili", id: "BV1xx411c7mD", page: 1 }, 0);
  assert.ok(b1.indexOf("page=1") > 0 && b1.indexOf("autoplay=0") > 0, b1);
  const y = f({ kind: "youtube", id: "abc1234defg" }, 65);
  assert.ok(y.indexOf("youtube.com/embed/abc1234defg") > 0 && y.indexOf("start=65") > 0, y);
  const tt = f({ kind: "tiktok", id: "7312345678901234567" });
  assert.strictEqual(tt, "https://www.tiktok.com/embed/v2/7312345678901234567");
});


/* ---------------- 行为扩容：纯函数（原先只被源码正则守过） ---------------- */
it("mergeLines：同一句被切开的行会合并，句末/过长/相隔太远不合并", () => {
  const f = has("mergeLines");
  // 短行、间隔 2s → 合并成一行
  const merged = f([[0, "前半句"], [2, "后半句"]]);
  assert.strictEqual(merged.length, 1);
  assert.ok(merged[0][1].indexOf("前半句") === 0 && merged[0][1].indexOf("后半句") > 0, merged[0][1]);
  // 上一行已经以句号结尾且够长（≥24 字）→ 不合并
  const longDone = "这是一句已经完整结束的话，而且它足够长，超过二十四个字，所以不该被并到下一句里去。";
  const done = f([[0, longDone], [1, "下一句"]]);
  assert.strictEqual(done.length, 2, JSON.stringify(done));
  // 短句即使有句号也会被并（minChars 规则）
  assert.strictEqual(f([[0, "短句。"], [1, "接上"]]).length, 1);
  // 间隔超过 maxGap → 不合并
  assert.strictEqual(f([[0, "甲"], [30, "乙"]]).length, 2);
  // 空输入
  eq(f([]), []);
});

it("hashString：同输入稳定、不同输入不同且是十六进制串", () => {
  const f = has("hashString");
  const a = f("linear-algebra-p3");
  assert.strictEqual(a, f("linear-algebra-p3"));
  assert.notStrictEqual(a, f("linear-algebra-p4"));
  assert.ok(/^[0-9a-f]+$/.test(a), a);
  assert.notStrictEqual(f(""), f("a"));
});

it("headingOf：去掉标题里不该出现的符号并截断", () => {
  const f = has("headingOf");
  assert.strictEqual(f("[要点] | 尾巴"), "要点  尾巴");
  assert.strictEqual(f("# 标题").trim(), "标题");
  assert.ok(f("字".repeat(120)).length <= 60);
  assert.strictEqual(f(null), "");
});

it("glossaryTerms：按分隔符切、滤掉过短过长、去重、封顶 80", () => {
  const f = has("glossaryTerms");
  eq(f("神经网络、Transformer; RAG\n大模型"), ["神经网络", "Transformer", "RAG", "大模型"]);
  eq(f("a,ab,abc,ab"), ["ab", "abc"]);              // 单个字符丢掉，重复去掉
  eq(f("A,a"), []);                                 // 单字符被长度过滤掉
  eq(f("Alpha,alpha,ALPHA"), ["Alpha"]);            // 大小写去重
  const many = Array.from({ length: 120 }, (_, i) => "术语" + i).join("、");
  assert.strictEqual(f(many).length, 80);
  eq(f(""), []);
});

it("correctTranscriptTerms：≥4 字术语容忍一处错字，短术语只认同形", () => {
  const f = has("correctTranscriptTerms");
  const segs = [[0, "深度学系很重要"], [5, "李木讲过"]];
  const fixed = f(segs, "深度学习、李木");
  eq(fixed, [[0, "深度学习很重要"], [5, "李木讲过"]]);
  // 没有术语表时原样返回
  eq(f([[0, "随便一句话"]], ""), [[0, "随便一句话"]]);
});

it("parseVtt：真 VTT 文本 → [秒, 文本]，跳过头部/序号/标签、解码实体", () => {
  const f = has("parseVtt");
  const vtt = [
    "WEBVTT", "", "NOTE 这是注释", "",
    "1", "00:00:01.500 --> 00:00:03.000", "<c.yellow>第一句</c> &amp; 实体", "",
    "00:01:02.000 --> 00:01:04.000", "第二句", "",
  ].join("\n");
  const rows = f(vtt);
  eq(rows, [[1.5, "第一句 & 实体"], [62, "第二句"]]);
  eq(f(""), []);
});

it("scoreMaterialBlock：开场/结论/含数字与问句的块，比广告样板块更值得留", () => {
  const f = has("scoreMaterialBlock");
  const good = f({ index: 0, total: 10, text: "今天我们讨论三个问题：为什么长视频会被截断？第一，成本；第二，上下文。数据显示 60% 的成本来自重复转录。" });
  const ad = f({ index: 5, total: 10, text: "点赞关注不迷路，我们下期再见，商务合作请联系邮箱。" });
  assert.ok(good > ad, "good=" + good + " ad=" + ad);
});

it("collapseRepeats：空行分隔且 >20 字的重复段只留一次，短行不参与折叠", () => {
  const f = has("collapseRepeats");
  const longPara = "这是一段很长很长的话，长度肯定超过二十个字符，所以属于会被折叠的那种段落。";
  const out = f([longPara, "", longPara, "", "收尾段落。"].join("\n"));
  assert.strictEqual(out.split("\n\n").length, 2, JSON.stringify(out));
  assert.strictEqual((out.match(/这是一段很长很长的话/g) || []).length, 1, out);
  // 短行（时间戳/列表符号这种）不参与折叠
  assert.strictEqual(f("短\n\n短"), "短\n\n短");
});

/* ---------------- 行为扩容：类方法（假 vault 真跑） ---------------- */
it("frontmatterEnd / 自动区段常量 / isPluginCanvasNode：契约常量与边界", () => {
  const fe = has("frontmatterEnd");
  const fm = "---\ntitle: x\n---\n\n正文";
  const at = fe(fm);
  assert.strictEqual(at, 17, String(at));
  assert.strictEqual(fm.slice(at).trim(), "正文");
  assert.strictEqual(fe("没有 frontmatter"), 0);
  const I = require("./harness.cjs").loadPlugin().internals;
  assert.strictEqual(I.AUTO_MARK_START, "<!-- vns:auto:start -->");
  assert.strictEqual(I.AUTO_MARK_END, "<!-- vns:auto:end -->");
  assert.strictEqual(I.CANVAS_PLUGIN_PREFIX, "vns-auto-");
  const isP = has("isPluginCanvasNode");
  assert.strictEqual(isP({ id: "vns-auto-x" }), true);
  assert.strictEqual(isP({ id: "user-1" }), false);
  assert.strictEqual(isP(null), false);
});

/* 造一个最小可用假 vault（供笔记 / 画布类方法真跑） */
function fakeVaultInstance() {
  const { makeInstance, obsidianStub } = require("./harness.cjs").loadPlugin();
  const TFile = obsidianStub.TFile;
  const files = new Map();
  const dirs = new Set();
  const mkFile = (p2) => Object.assign(new TFile(), {
    path: p2, extension: p2.split(".").pop(), basename: p2.split("/").pop().replace(/\.[^.]+$/, ""), name: p2.split("/").pop(),
  });
  const vault = {
    adapter: {
      async exists(p2) { return files.has(p2) || dirs.has(p2); },
      async mkdir(p2) { dirs.add(p2); },
      async write(p2, t) { files.set(p2, t); },
      async read(p2) { return files.get(p2) || ""; },
      async remove(p2) { files.delete(p2); },
      async list(p2) {
        const pre = p2 + "/";
        return { files: [...files.keys()].filter((k) => k.startsWith(pre) && !k.slice(pre.length).includes("/")), folders: [...dirs].filter((d) => d.startsWith(pre) && !d.slice(pre.length).includes("/")) };
      },
      async stat() { return { mtime: Date.now() }; },
      getResourcePath: (p2) => "app://local/" + p2,
    },
    getAbstractFileByPath(p2) { return files.has(p2) ? mkFile(p2) : null; },
    async create(p2, t) { files.set(p2, t); return mkFile(p2); },
    async read(f) { return files.get(f.path) || ""; },
    async modify(f, t) { files.set(f.path, t); },
    async createFolder(p2) { dirs.add(p2); },
    getMarkdownFiles() { return [...files.keys()].map(mkFile); },
  };
  const inst = makeInstance();
  inst.app = { vault, workspace: { getLeaf: () => ({ openFile: async () => {} }) }, metadataCache: { getFileCache: () => null } };
  inst.noteIndex = new Map();
  inst.settings.inboxFolder = "Clippings";
  inst.settings.canvasFolder = "Canvas";
  return { inst, files, dirs, TFile };
}

it("buildNote：frontmatter + 自动区段 + 模板小节 + 模型关键词标签（不生成 videos / 剪藏兼容 / 平台标签），一次真调用全验", () => {
  const { inst } = fakeVaultInstance();
  const link = { kind: "bilibili", id: "BV1xx411c7mD", page: 2, url: "https://www.bilibili.com/video/BV1xx411c7mD?p=2" };
  const md = inst.buildNote(link, { title: "线性代数 P2", author: "某 UP" }, {
    summary: "## 要点\n- 内积的定义\n\n## 标签\n线性代数, 向量",
    transcript: [],
  });
  assert.ok(md.startsWith("---\ntitle:"), md.slice(0, 40));
  assert.ok(md.indexOf("source:") > 0 && md.indexOf("BV1xx411c7mD") > 0);
  assert.ok(md.indexOf("<!-- vns:auto:start -->") > 0 && md.indexOf("<!-- vns:auto:end -->") > 0);
  assert.ok(md.indexOf("## 要点") > 0 && md.indexOf("内积的定义") > 0, "模板小节丢了");
  assert.ok(md.indexOf("## 标签") < 0, "标签不该作为正文小节重复");
  assert.ok(/tags:[\s\S]*线性代数/.test(md), "模型关键词标签要保留");
  assert.ok(md.indexOf("线性代数") > 0, "模型给的标签要保留");
  assert.ok(!/^ {2}- (videos|B站|抖音|YouTube|公众号|网页|网盘|本地文件|直链)$/m.test(md), "不再生成 videos / 平台标签");
  assert.ok(!/^ {2}- Clippings$/m.test(md), "不再生成剪藏兼容标签");
  const mdNoTags = inst.buildNote(link, { title: "无标签" }, { summary: "## 要点\n- 只有要点", transcript: [] });
  assert.ok(!/^tags:/m.test(mdNoTags), "没有模型标签时不再输出空 tags 块");
  inst.settings.extraFrontmatter = "type: Clippings\n来源=视频";
  const mdExtra = inst.buildNote(link, { title: "自定义属性" }, { summary: "## 要点\n- 一条", transcript: [] });
  assert.ok(/^type: Clippings$/m.test(mdExtra) && /^来源: 视频$/m.test(mdExtra), "自定义 Frontmatter 应追加");
});

it("buildFavNote：标签来自 AI 摘要而不是视频文案的 #话题；自定义 Frontmatter 生效", () => {
  const { inst } = fakeVaultInstance();
  inst.settings.extraFrontmatter = "type: Clippings\n来源=抖音";
  const item = { id: "7713097583358496019", type: "video", author: "李工", desc: "从零搭建量化策略 #python #量化" };
  const md = inst.buildFavNote(item, { title: "从零搭建量化策略", transcript: [], summary: "## 要点\n- 要点\n\n## 标签\n量化策略\n教程" });
  assert.ok(md.indexOf('douyin_id: "7713097583358496019"') > 0, md.slice(0, 120));
  assert.ok(md.indexOf("<!-- vns:auto:start -->") > 0);
  assert.ok(!/^ {2}- douyin$/m.test(md), "不再生成 douyin 平台标签");
  assert.ok(/^ {2}- 量化策略$/m.test(md) && /^ {2}- 教程$/m.test(md), "应使用 AI 摘要的标签");
  assert.ok(!/^ {2}- (python|量化)$/m.test(md), "视频文案的 #话题不能当笔记标签");
  assert.ok(md.includes("\\#python") && md.includes("\\#量化"), "正文文案里的 # 要转义，避免 Obsidian 当标签解析");
  assert.ok(/^type: Clippings$/m.test(md) && /^来源: 抖音$/m.test(md), "自定义 Frontmatter 应追加到笔记");
  // 已有同名属性不被自定义覆盖
  inst.settings.extraFrontmatter = "douyin_id: HACK\ntype: Clippings";
  const md2 = inst.buildFavNote(item, { title: "无标签", transcript: [], summary: "" });
  assert.ok(md2.includes('douyin_id: "7713097583358496019"'));
  assert.ok(!md2.includes("HACK"));
});

itAsync("makeCanvas：复用同名画布，只换插件节点、用户节点与坐标保留", () => {
  const { inst, files } = fakeVaultInstance();
  const title = "测试视频";
  const md1 = "## 要点\n- 甲\n- 乙\n";
  return (async () => {
    const p1 = await inst.makeCanvas(title, md1, "Canvas");
    assert.strictEqual(p1, "Canvas/测试视频-拆解.canvas");
    const j1 = JSON.parse(files.get(p1));
    assert.ok(j1.nodes.length >= 3);
    assert.ok(j1.nodes.every((n) => String(n.id).startsWith("vns-auto-")));
    assert.strictEqual(j1.nodes[0].x, 0, "根节点应在最左");
    assert.ok(j1.nodes.slice(1).every((n) => n.x > j1.nodes[0].x + j1.nodes[0].width), "要点应在右列");
    assert.ok(j1.edges.every((e) => e.fromNode === j1.nodes[0].id && e.fromSide === "right" && e.toSide === "left"));
    // 用户拖一个节点进去
    j1.nodes.push({ id: "user-1", type: "text", text: "我加的", x: 900, y: 10, width: 200, height: 80 });
    files.set(p1, JSON.stringify(j1));
    const p2 = await inst.makeCanvas(title, md1.replace("- 甲", "- 丙"), "Canvas");
    assert.strictEqual(p2, p1, "没有复用同一张画布");
    const j2 = JSON.parse(files.get(p2));
    assert.ok(j2.nodes.some((n) => n.id === "user-1"), "用户节点丢了");
    assert.strictEqual(j2.nodes.find((n) => n.id === "user-1").x, 900, "用户节点坐标被改");
    assert.ok(j2.nodes.some((n) => JSON.stringify(n.text || "").indexOf("丙") >= 0), "新内容没写进去");
  })();
});

it("progressKey / panelKey / subtitleVttPath / favNoteDir：键与目录规则", () => {
  const { inst } = fakeVaultInstance();
  // 进度键：URL 归一化（p=1 去掉）、本地文件小写
  assert.strictEqual(inst.progressKey({ kind: "bilibili", url: "https://www.bilibili.com/video/BV1xx411c7mD?p=1&t=9" }),
    "https://www.bilibili.com/video/BV1xx411c7mD");
  assert.strictEqual(inst.progressKey({ kind: "file", path: "D:\\Media\\A.mp4" }), "d:\\media\\a.mp4");
  assert.strictEqual(inst.progressKey(null), "");
  // 面板键与字幕路径：第 2 集带 -p2
  const p1 = { kind: "bilibili", id: "BV1xx411c7mD", page: 1 };
  const p2 = { kind: "bilibili", id: "BV1xx411c7mD", page: 2 };
  assert.strictEqual(inst.panelKey(p1), "BV1xx411c7mD");
  assert.strictEqual(inst.panelKey(p2), "BV1xx411c7mD-p2");
  assert.strictEqual(inst.subtitleVttPath(p2), ".vns/subs/BV1xx411c7mD-p2.vtt");
  // 收藏目录：默认夹落到收件箱，命名夹走 favCategoryDir
  assert.strictEqual(inst.favNoteDir(""), "Clippings");
  assert.strictEqual(inst.favNoteDir("默认收藏夹"), "Clippings");
  assert.strictEqual(inst.favNoteDir("全部收藏"), "Clippings");
  assert.strictEqual(inst.favNoteDir("量化策略"), "量化策略", "单层：命名收藏夹直接放根目录同名文件夹");
  assert.strictEqual(inst.favNoteDir("量化策略").includes("/"), false, "不能出现多层目录");
});

it("favNoteDir：B站收藏同样走单层目录（默认收藏夹 → Clippings，命名夹 → 根目录同名文件夹，不再有 B站收藏 子层）", () => {
  const { inst } = fakeVaultInstance();
  inst.settings.favFolder = "";
  inst.settings.biliFavFolder = "旧的B站目录";
  inst.settings.inboxFolder = "Clippings";
  assert.strictEqual(inst.favNoteDir("默认收藏夹"), "Clippings");
  assert.strictEqual(inst.favNoteDir("AI"), "AI");
  // 即使 favFolder 还有旧值也不参与目录层级
  inst.settings.favFolder = "收藏归档/短视频";
  assert.strictEqual(inst.favNoteDir("默认收藏夹"), "Clippings");
  assert.strictEqual(inst.favNoteDir("AI"), "AI");
  assert.strictEqual(typeof inst.biliFavRootDir, "undefined", "旧的 B站收藏 父目录方法已移除");
});

it("coverUrlFor：索引命中就给 app:// 地址（.vns 隐藏目录不在 vault 索引里也能用）", () => {
  const { inst, files } = fakeVaultInstance();
  files.set(".vns/covers/111.jpg", "x");
  inst._coverIndex = { map: { 111: { p: ".vns/covers/111.jpg" }, 222: { p: ".vns/covers/222.jpg" } } };
  assert.strictEqual(inst.coverUrlFor("111"), "app://local/.vns/covers/111.jpg");
  assert.strictEqual(inst.coverUrlFor("222"), "app://local/.vns/covers/222.jpg", "不依赖 getAbstractFileByPath");
  assert.strictEqual(inst.coverUrlFor(""), "");
  assert.strictEqual(inst.coverUrlFor(null), "");
});

it("coverKey：B站收藏条目没有 id 时用 bvid / aid 做封面缓存键", () => {
  const { inst } = fakeVaultInstance();
  assert.strictEqual(inst.coverKey({ bvid: "BV1xx411c7mD", aid: "123" }), "BV1xx411c7mD");
  assert.strictEqual(inst.coverKey({ aid: "123" }), "123");
  assert.strictEqual(inst.coverKey({ id: 777, bvid: "BVx" }), "777");
  assert.strictEqual(inst.coverKey({ id: "111" }), "111");
  assert.strictEqual(inst.coverKey("222"), "222");
  assert.strictEqual(inst.coverKey({}), "");
  assert.strictEqual(inst.coverKey(null), "");
});

it("coverRefererFor：B站封面用 bilibili Referer，抖音封面用 douyin Referer", () => {
  const { inst } = fakeVaultInstance();
  assert.strictEqual(inst.coverRefererFor("https://i1.hdslb.com/bfs/archive/x.jpg"), "https://www.bilibili.com/");
  assert.strictEqual(inst.coverRefererFor("https://www.bilibili.com/x.jpg"), "https://www.bilibili.com/");
  assert.strictEqual(inst.coverRefererFor("https://p3-pc-sign.douyinpic.com/x.jpg"), "https://www.douyin.com/");
  assert.strictEqual(inst.coverRefererFor(""), "https://www.douyin.com/");
});


it("favNum：万 / 亿 缩写，边界与非法值", () => {
  const { makeInstance } = require("./harness.cjs").loadPlugin();
  const inst = makeInstance();
  assert.strictEqual(inst.favNum(999), "999");
  assert.strictEqual(inst.favNum(9999), "9999");
  assert.strictEqual(inst.favNum(10000), "1.0万");
  assert.strictEqual(inst.favNum(123456), "12.3万");
  assert.strictEqual(inst.favNum(100000000), "1.0亿");
  assert.strictEqual(inst.favNum("25000"), "2.5万");
  assert.strictEqual(inst.favNum(null), "0");
  assert.strictEqual(inst.favNum("abc"), "0");
});

it("favTitle：从简介首行取标题，去话题/@/时长标记，超长在句读处截断", () => {
  const { makeInstance } = require("./harness.cjs").loadPlugin();
  const inst = makeInstance();
  assert.strictEqual(inst.favTitle({ desc: "从零搭建量化策略：数据预处理 #python @某人" }), "从零搭建量化策略：数据预处理");
  assert.strictEqual(inst.favTitle({ desc: "第一行是标题\n第二行是正文" }), "第一行是标题");
  assert.strictEqual(inst.favTitle({ desc: "" }), "抖音");   // 空简介 → 兜底名（无 id 时只剩「抖音」）
  // 标题里的「[xxxR]」这种时长标记要去掉
  assert.ok(inst.favTitle({ desc: "这个视频讲了什么[01:23R] 后面还有" }).indexOf("R]") < 0);
});

it("favCategoryDir：非法字符换短横线、去首尾点号、空名回退未分类", () => {
  const { makeInstance } = require("./harness.cjs").loadPlugin();
  const inst = makeInstance();
  assert.strictEqual(inst.favCategoryDir("量化/策略:入门"), "量化-策略-入门");
  assert.strictEqual(inst.favCategoryDir("  ..名称..  "), "名称");
  assert.strictEqual(inst.favCategoryDir(""), "未分类");
  assert.strictEqual(inst.favCategoryDir("a|b<c>"), "a-b-c");
  assert.ok(inst.favCategoryDir("长".repeat(120)).length <= 60);
});

it("favCoverUrl：远程封面统一升到 https，取不到时为空", () => {
  const { makeInstance } = require("./harness.cjs").loadPlugin();
  const inst = makeInstance();
  assert.strictEqual(inst.favCoverUrl({ cover: "http://x.com/a.jpg" }), "https://x.com/a.jpg");
  assert.strictEqual(inst.favCoverUrl({ coverUrl: "https://x.com/b.jpg" }), "https://x.com/b.jpg");
  assert.strictEqual(inst.favCoverUrl({ video: { cover: "https://y/1.jpg" } }), "https://y/1.jpg");
  assert.strictEqual(inst.favCoverUrl({}), "");
  assert.strictEqual(inst.favCoverUrl(null), "");
});

it("hasLlm / douyinCookieInfo：模型可用性与 Cookie 描述", () => {
  const { makeInstance } = require("./harness.cjs").loadPlugin();
  const a = makeInstance();
  assert.strictEqual(a.hasLlm(), false);
  const b = makeInstance({ magpieEnabled: true });
  assert.strictEqual(b.hasLlm(), true);
  const c = makeInstance({ llmApiKey: "sk-x" });
  assert.strictEqual(c.hasLlm(), true);

  const d = makeInstance({ douyinCookieHeader: "" });
  assert.ok(d.douyinCookieInfo().indexOf("还没有 Cookie") === 0);
  const e = makeInstance({ douyinCookieHeader: "a=b; " + "c=d; ".repeat(300), douyinCookieAt: Date.now() });
  assert.ok(/KB/.test(e.douyinCookieInfo()), e.douyinCookieInfo());
});

it("hasDouyinLogin：匿名 Cookie 不算登录，有 sessionid 才算", () => {
  const anon = makeInstance({ douyinCookieHeader: "ttwid=1; s_v_web_id=verify_x; odin_tt=abc" });
  assert.strictEqual(anon.douyinCookieHasSession(anon.settings.douyinCookieHeader), false);
  assert.strictEqual(anon.hasDouyinLogin(), false, "只有匿名 Cookie 时不应显示已登录");
  const logged = makeInstance({ douyinCookieHeader: "ttwid=1; sessionid=abc123; sid_tt=abc123; uid_tt=9" });
  assert.strictEqual(logged.hasDouyinLogin(), true);
  assert.strictEqual(anon.douyinCookieHasSession([{ name: "sessionid", value: "x" }]), true);
  assert.strictEqual(anon.douyinCookieHasSession({ sessionid_ss: "x" }), true);
  assert.strictEqual(anon.douyinCookieHasSession(""), false);
  assert.strictEqual(anon.douyinCookieHasSession(null), false);
});

it("douyinCookieSessionSignature：换账号/重新扫码后会话指纹会变化", () => {
  const inst = makeInstance();
  const f = inst.douyinCookieSessionSignature.bind(inst);
  const oldSig = f([{ name: "sessionid", value: "A" }, { name: "sid_tt", value: "T1" }, { name: "ttwid", value: "x" }]);
  const sameSig = f("ttwid=x; sessionid=A; sid_tt=T1");
  const newSig = f([{ name: "sessionid", value: "B" }, { name: "sid_tt", value: "T1" }]);
  assert.strictEqual(oldSig, "sessionid=A; sid_tt=T1");
  assert.strictEqual(sameSig, oldSig, "同一会话的不同表示应一致");
  assert.notStrictEqual(newSig, oldSig, "换账号后会话指纹不同");
  assert.strictEqual(f(""), "");
});

it("webPlatformLoggedIn：YouTube / TikTok 登录 Cookie 判定", () => {
  const inst = makeInstance();
  assert.strictEqual(inst.webPlatformLoggedIn("youtube", [{ name: "VISITOR_INFO1_LIVE", value: "1" }]), false);
  assert.strictEqual(inst.webPlatformLoggedIn("youtube", [{ name: "SAPISID", value: "x" }]), true);
  assert.strictEqual(inst.webPlatformLoggedIn("tiktok", [{ name: "ttwid", value: "1" }]), false);
  assert.strictEqual(inst.webPlatformLoggedIn("tiktok", [{ name: "sessionid", value: "x" }]), true);
  assert.strictEqual(inst.webPlatformCookieSignature("tiktok", [{ name: "sessionid", value: "x" }]), "sessionid=x");
});

itAsync("抖音登录窗口：未登录不关窗；检测到登录才保存 Cookie 并返回 ok", async () => {
  const M = internals.DouyinCaptureModal;
  const mk = (loggedIn, cookieHeader) => {
    const status = { text: "" };
    const fetched = [];
    const modal = Object.create(M.prototype);
    Object.assign(modal, {
      done: false,
      wv: {},
      statusEl: { setText: (t) => { status.text = String(t); } },
      plugin: {
        douyinViewLoggedIn: async () => loggedIn,
        harvestDouyinCookies: async () => { fetched.push(1); return cookieHeader; },
        douyinCookieHasSession: (h) => h === "sessionid=1",
      },
      results: [],
    });
    modal.finish = (res) => { modal.done = true; modal.results.push(res); };
    return { modal, status, fetched };
  };
  // 还没登录：手动点「已登录，完成」不关窗，只提示
  const a = mk(false, "");
  assert.strictEqual(await a.modal.finishDouyinLogin(true), false);
  assert.strictEqual(a.modal.done, false, "没登录时不能关窗");
  assert.ok(/还没检测到登录/.test(a.status.text), a.status.text);
  // 登录成功：轮询检测到会话 Cookie → 保存并完成
  const b = mk(true, "sessionid=1");
  assert.strictEqual(await b.modal.finishDouyinLogin(false), true);
  assert.strictEqual(b.modal.done, true);
  eq(b.modal.results[0], { ok: true, cookie: "sessionid=1", mediaUrl: "" });
  assert.strictEqual(b.fetched.length, 1);
});

itAsync("probeDouyinCookies：登录成功后刷新常驻收藏 webview；取消/未登录不误判成功", async () => {
  const inst = makeInstance();
  const reloaded = [];
  inst._favWv = { reload: () => reloaded.push("wv") };
  inst._favFwv = { reload: () => reloaded.push("fwv") };
  inst._favSignerOk = true;
  inst._favFwvOk = true;
  inst.captureDouyinMedia = async () => ({ ok: true, cookie: "sessionid=1", mediaUrl: "" });
  const ok = await inst.probeDouyinCookies();
  assert.strictEqual(ok.ok, true);
  eq(reloaded, ["wv", "fwv"]);
  assert.strictEqual(inst._favSignerOk, false, "登录后要重新等 webview 出签");
  inst.captureDouyinMedia = async () => ({ ok: false, cookie: "", mediaUrl: "" });
  const bad = await inst.probeDouyinCookies();
  assert.strictEqual(bad.ok, false);
});

itAsync("抖音 Cookie 从持久化分区同步：补回 HttpOnly sessionid，同名 Cookie 不重复", async () => {
  const inst = makeInstance({ douyinCookieHeader: "s_v_web_id=old; ttwid=1", douyinCookieAt: 1 });
  inst.saveSettings = async () => {};
  inst.douyinViewCookieList = async () => ([
    { name: "s_v_web_id", value: "new", domain: "www.douyin.com", httpOnly: false },
    { name: "ttwid", value: "1", domain: ".douyin.com", httpOnly: true },
    { name: "sessionid", value: "sess", domain: ".douyin.com", httpOnly: true },
    { name: "sessionid_ss", value: "sess", domain: ".douyin.com", httpOnly: true },
    { name: "s_v_web_id", value: "new", domain: ".douyin.com", httpOnly: false },
  ]);
  const changed = await inst.syncDouyinCookiesFromSession();
  assert.strictEqual(changed, true);
  assert.strictEqual(inst.hasDouyinLogin(), true, "补回 sessionid 后应识别为已登录");
  const h = inst.settings.douyinCookieHeader;
  assert.ok(h.includes("sessionid=sess") && h.includes("sessionid_ss=sess"), h);
  assert.strictEqual(h.split("s_v_web_id=").length - 1, 1, "同名 Cookie 只保留一条");
  assert.strictEqual(inst.settings.douyinCookieAt > 1, true, "同步后刷新抓取时间");
});

itAsync("抖音清空登录：清设置 Cookie 并重新加载常驻收藏页", async () => {
  const inst = makeInstance({ douyinCookieHeader: "sessionid=x; ttwid=1", douyinCookieAt: Date.now() });
  inst.saveSettings = async () => {};
  let reloaded = 0;
  inst._favWv = { isConnected: true, reload: () => { reloaded += 1; } };
  inst._favFwv = { isConnected: true, reload: () => { reloaded += 1; } };
  inst._favSignerOk = true;
  await inst.clearDouyinLogin();
  assert.strictEqual(inst.settings.douyinCookieHeader, "");
  assert.strictEqual(inst.settings.douyinCookieAt, 0);
  assert.strictEqual(inst.hasDouyinLogin(), false);
  assert.strictEqual(reloaded, 2);
  assert.strictEqual(inst._favSignerOk, false);
});

itAsync("syncDouyinCookiesFromSession：分区已退出登录时清掉设置里的旧会话，读不到 Cookie 不误清", async () => {
  const inst = makeInstance({ douyinCookieHeader: "sessionid=old; ttwid=1", douyinCookieAt: 123 });
  inst.saveSettings = async () => {};
  inst.douyinViewCookieList = async () => ([{ name: "ttwid", value: "1", httpOnly: true }]);
  assert.strictEqual(await inst.syncDouyinCookiesFromSession(), true);
  assert.strictEqual(inst.settings.douyinCookieHeader, "");
  assert.strictEqual(inst.settings.douyinCookieAt, 0);
  assert.strictEqual(inst.hasDouyinLogin(), false);
  const inst2 = makeInstance({ douyinCookieHeader: "sessionid=keep; ttwid=1", douyinCookieAt: 456 });
  inst2.saveSettings = async () => {};
  inst2.douyinViewCookieList = async () => [];
  assert.strictEqual(await inst2.syncDouyinCookiesFromSession(), false, "读不到分区 Cookie 时不能清登录");
  assert.strictEqual(inst2.settings.douyinCookieHeader, "sessionid=keep; ttwid=1");
  const inst3 = makeInstance({ douyinCookieHeader: "sessionid=keep; ttwid=1", douyinCookieAt: 9 });
  inst3.saveSettings = async () => {};
  inst3.douyinViewCookieList = async () => ([{ name: "ttwid", value: "1" }]);
  assert.strictEqual(await inst3.syncDouyinCookiesFromSession(), false, "document.cookie 回退看不到 HttpOnly，不能清登录");
  assert.strictEqual(inst3.settings.douyinCookieHeader, "sessionid=keep; ttwid=1");
});

itAsync("同步抖音收藏窗口：在里面登录后也能检测并保存登录状态", async () => {
  const modals = internals;
  const M = modals.DouyinFavSyncModal;
  assert.ok(M, "DouyinFavSyncModal 应导出给行为测试");
  let calls = 0;
  const btn = {
    text: "", title: "", attrs: {}, children: [],
    setAttribute(k, v) { this.attrs[k] = v; },
    empty() { this.text = ""; this.children = []; },
    createSpan(o) { this.children.push((o && o.text) || ""); },
  };
  const logged = { on: true };
  const fake = {
    stopped: false,
    _loginSaved: false,
    _loginBusy: false,
    _loginTimer: null,
    wv: {},
    hintEl: { text: "", setText(t) { this.text = t; } },
    log() {},
    plugin: {
      hasDouyinLogin: () => logged.on,
      syncDouyinLoginFromView: async () => { calls += 1; return logged.on; },
    },
    connectBtn: btn,
  };
  assert.strictEqual(await M.prototype.pollDouyinLogin.call(fake), true);
  assert.strictEqual(fake._loginSaved, true);
  assert.ok(/已检测到抖音登录/.test(fake.hintEl.text), fake.hintEl.text);
  assert.strictEqual(await M.prototype.pollDouyinLogin.call(fake), false, "已保存后不再重复");
  assert.strictEqual(calls, 1);
  // 收藏窗口按钮：登录前后文案/aria 跟着状态变
  const paint = modals.DouyinFavGalleryModal.prototype._paintConnectBtn;
  logged.on = false;
  paint.call(fake);
  assert.strictEqual(btn.attrs["aria-label"], "登录抖音");
  assert.ok(btn.children.includes("登录抖音"));
  logged.on = true;
  paint.call(fake);
  assert.strictEqual(btn.attrs["aria-label"], "重新登录抖音");
  assert.ok(!btn.children.includes("登录抖音"));
  assert.ok(/已登录/.test(btn.attrs.title));
});

it("filterFavItems：搜索/筛选/排序与视图原逻辑一致", () => {
  const f = has("filterFavItems");
  const items = [
    { id: "a", desc: "量化策略 入门", author: "李工", type: "video", digg: 10, dur: 60 },
    { id: "b", desc: "前端 CSS 技巧", author: "王工", type: "image", digg: 99, dur: 5 },
    { id: "c", desc: "深度学习 论文", author: "李工", type: "video", digg: 50, dur: 600 },
  ];
  const index = { c: "Clippings/c.md" };
  const ids = (arr) => arr.map((x) => x.id).join(",");
  // 无查询/无筛选：原顺序
  assert.strictEqual(ids(f(items, {})), "a,b,c");
  // 搜索命中简介或作者（大小写不敏感）
  assert.strictEqual(ids(f(items, { query: "李工" })), "a,c");
  assert.strictEqual(ids(f(items, { query: "css" })), "b");
  assert.strictEqual(ids(f(items, { query: "不存在" })), "");
  // 已生成 / 未生成
  assert.strictEqual(ids(f(items, { filter: "done", index })), "c");
  assert.strictEqual(ids(f(items, { filter: "new", index })), "a,b");
  // 视频 / 图文
  assert.strictEqual(ids(f(items, { filter: "video" })), "a,c");
  assert.strictEqual(ids(f(items, { filter: "image" })), "b");
  // 排序
  assert.strictEqual(ids(f(items, { sort: "digg" })), "b,c,a");
  assert.strictEqual(ids(f(items, { sort: "dur" })), "c,a,b");
  // 不改原数组
  assert.strictEqual(ids(items), "a,b,c");
  eq(f(null, {}), []);
});

it("pickNoteSection / parseStampRows：从旧笔记里还原时间戳行", () => {
  const pick = has("pickNoteSection");
  const rows = has("parseStampRows");
  const md = [
    "# 标题", "## 概要", "一句话概要", "", "## 时间戳", "- [00:35] 甲", "- [01:15] [乙](obsidian://x)", "## 要点", "- [02:00] 丙",
  ].join("\n");
  assert.strictEqual(pick(md, "概要"), "一句话概要");
  assert.strictEqual(pick(md, "时间戳").indexOf("- [00:35] 甲"), 0);
  assert.strictEqual(pick(md, "不存在"), "");
  eq(rows("- [00:35] 甲\n- [01:15] 乙"), [[35, "甲"], [75, "乙"]]);
  // 引用块里的时间戳（抖音收藏笔记的逐字稿）
  eq(rows("> - [00:10] 引用行"), [[10, "引用行"]]);
  // 链接被剥成文字、**粗体**去掉、括号前缀去掉
  eq(rows("- [00:05] (补) [点我](https://x) **重点**"), [[5, "点我 重点"]]);
  // 非时间戳行直接忽略
  eq(rows("普通段落\n- 没有时间的列表"), []);
});

it("panelDataFromNote：优先「时间戳」→ 引用块 → 「要点」，章节单独给", () => {
  const f = has("panelDataFromNote");
  const md1 = ["## 概要", "总览", "## 时间戳", "- [00:10] 甲"].join("\n");
  eq(f(md1).transcript, [[10, "甲"]]);
  eq(f(md1).overview, "总览");
  // 没有「## 时间戳」但有引用块（逐字稿 callout）
  const md2 = "## 概要\n总览\n\n> - [00:20] 引用里的字幕\n";
  eq(f(md2).transcript, [[20, "引用里的字幕"]]);
  // 只有「## 要点」时用要点里的时间戳
  const md3 = "## 要点\n- [00:30] 要点时间戳\n";
  eq(f(md3).transcript, [[30, "要点时间戳"]]);
  // 章节大纲单独解析
  const md4 = "## 章节\n- [01:00] 第一章\n";
  eq(f(md4).outline, [[60, "第一章"]]);
  // 空笔记
  eq(f(""), { overview: "", transcript: [], outline: [] });
});

it("douyinTitleFromDesc：跳过链接行、去话题，太短/全是链接返回空", () => {
  const f = has("douyinTitleFromDesc");
  const title = f("#AI https://x.y/z\n  用 VS Code 加任意 Agent 做剪辑  #vibemotion");
  assert.strictEqual(title, "用 VS Code 加任意 Agent 做剪辑");
  assert.strictEqual(f("https://a.b/c\n短"), "");
  assert.strictEqual(f(""), "");
  assert.ok(f("这是一个足够长的标题用来测试 #话题").indexOf("#") < 0);
});

it("biliQualityLabel：常见 qn 有中文名，未知值有兜底", () => {
  const f = has("biliQualityLabel");
  assert.ok(/1080/.test(f(80)), f(80));
  assert.ok(/720/.test(f(64)), f(64));
  assert.ok(f(9999).length > 0);
});

it("progressLabel：标题·阶段·done/total·已用，没有总量时不显示比例", () => {
  const f = has("progressLabel");
  assert.strictEqual(f({ title: "生成笔记", stage: "找字幕", done: 2, total: 5, start: 0 }, 65000),
    "生成笔记 · 找字幕 · 2/5 · 已用 1:05");
  // 没有总量（不知道总步数）→ 不出现 x/y
  assert.strictEqual(f({ title: "转录", stage: "下载中", start: 0 }, 3000), "转录 · 下载中 · 已用 0:03");
  // done 超过 total 时按 total 显示；负数按 0
  assert.strictEqual(f({ title: "t", stage: "s", done: 9, total: 5, start: 0 }, 0), "t · s · 5/5 · 已用 0:00");
  // 缺省字段的兜底
  assert.strictEqual(f({}, 0), "生成笔记 · 准备中 · 已用 0:00");
  assert.strictEqual(f(null, 0), "生成笔记 · 准备中 · 已用 0:00");
});

it("progressPercent / seekPercent：0–100 夹紧，没有总量/时长时返回 null 或 0", () => {
  const pct = has("progressPercent");
  assert.strictEqual(pct(2, 5), 40);
  assert.strictEqual(pct(0, 5), 0);
  assert.strictEqual(pct(9, 5), 100);
  assert.strictEqual(pct(-3, 5), 0);
  assert.strictEqual(pct(2, 0), null);
  assert.strictEqual(pct(2, null), null);
  const seek = has("seekPercent");
  assert.strictEqual(seek(60, 120), 50);
  assert.strictEqual(seek(300, 120), 100);
  assert.strictEqual(seek(5, 0), 0);
  assert.strictEqual(seek(NaN, NaN), 0);
});

it("clockLabel：mm:ss / 时长未知按 0:00", () => {
  const f = has("clockLabel");
  assert.strictEqual(f(12, 220), "0:12 / 3:40");
  assert.strictEqual(f(0, NaN), "0:00 / 0:00");
  assert.strictEqual(f(3661, 7200), "1:01:01 / 2:00:00");
  assert.strictEqual(f(null, null), "0:00 / 0:00");
});

it("qualityItemText：不可用档位补一句「需登录/会员」", () => {
  const f = has("qualityItemText");
  assert.strictEqual(f({ label: "1080P", available: false }), "1080P （需登录/会员）");
  assert.strictEqual(f({ label: "720P" }), "720P");
  assert.strictEqual(f({ label: "4K", available: true }), "4K");
  assert.strictEqual(f(null), "");
});

itAsync("DEFAULT_SETTINGS / loadSettings：默认值与老配置迁移都是真的跑一遍", async () => {
  const { makeInstance, internals: I } = require("./harness.cjs").loadPlugin();
  // 1) 默认值
  eq(I.DEFAULT_SETTINGS.noteLen, "standard");
  eq(I.DEFAULT_SETTINGS.noteTemp, 0.25);
  assert.ok(!("noteMode" in I.DEFAULT_SETTINGS) && !("autoSummarize" in I.DEFAULT_SETTINGS)
    && !("deepNotes" in I.DEFAULT_SETTINGS) && !("autoTags" in I.DEFAULT_SETTINGS)
    && !("asrProofread" in I.DEFAULT_SETTINGS), "1.10.1：5 个强制固定项已移出 DEFAULT_SETTINGS");
  // B站原生播放器已固定开启（不再有设置开关 / 默认项）
  eq("biliNative" in I.DEFAULT_SETTINGS, false);
  eq("biliNativeMigrated" in I.DEFAULT_SETTINGS, false);
  eq("favLightTranscribe" in I.DEFAULT_SETTINGS, false, "固定开启项已移出 DEFAULT_SETTINGS");
  eq("favSmartRoute" in I.DEFAULT_SETTINGS, false, "固定开启项已移出 DEFAULT_SETTINGS");
  eq(I.DEFAULT_SETTINGS.asrModel, "small");
  eq(I.DEFAULT_SETTINGS.readerMode, "body", "阅读视图默认只显示正文（原 run.cjs S9）");
  eq(I.DEFAULT_SETTINGS.promptDeepArticle, "", "文章笔记提示词默认留空、走内置模板（原 run.cjs S15）");
  eq(I.SUBTITLE_GEN_ENABLED, true, "1.12.7：字幕生成固定开启（常量，不在设置里提供开关）");
  assert.ok(I.SUBTITLE_GEN_ENABLED === true, "1.12.7：字幕生成固定开启（常量，不在设置里提供开关）");
  eq("subtitleEnabled" in I.DEFAULT_SETTINGS, false, "1.12.7：设置里不再有字幕生成开关");

  // 2) 迁移：老配置残留键 + 旧收藏目录名
  const inst = makeInstance();
  let saved = 0;
  inst.loadData = async () => ({
    biliNative: false, favAttachFolder: "抖音收藏/附件", biliNativeQn: 80,
    favFolder: "抖音收藏", pdfEmbedded: false, pdfColor: "noicc", readerMode: "page", llmApiKey: "sk-plain",
    clipperCompat: false, favCoverCache: false, favPrefetch: false, favGuessFolder: false, localOcr: false,
    linkAutoFill: true,
    subtitleEnabled: false,
  });
  inst.saveSettings = async () => { saved += 1; };
  inst.app = { vault: { adapter: {} }, workspace: {} };
  await inst.loadSettings();
  eq("biliNative" in inst.settings, false, "固定开启后旧 biliNative 键应清掉");
  eq("biliNativeMigrated" in inst.settings, false);
  eq(inst.settings.favFolder, "", "旧默认收藏目录「抖音收藏」应视为未设置");
  eq(inst.settings.pdfEmbedded, true, "老配置应关闭内置 PDF 迁移改成开启");
  eq(inst.settings.pdfColor, "auto", "1.10.3：PDF 色彩固定标准 ICC");
  eq(inst.settings.readerMode, "body", "1.10.3：网页阅读视图固定只显示正文");
  eq("favAttachFolder" in inst.settings, false, "废弃键 favAttachFolder 没删");
  eq("biliNativeQn" in inst.settings, false, "废弃键 biliNativeQn 没删");
  eq(inst.settings.noteMode, "auto", "noteMode 由 loadSettings 统一置位");
  eq(inst.settings.autoSummarize, true);
  eq(inst.settings.deepNotes, true);
  eq(inst.settings.autoTags, true);
  eq(inst.settings.asrProofread, true);
  eq(inst.settings.clipperCompat, true, "1.10.3：Web Clipper 兼容固定开启");
  eq(inst.settings.favCoverCache, true, "1.10.3：收藏夹封面缓存固定开启");
  eq(inst.settings.favPrefetch, true, "1.10.3：收藏夹后台预取固定开启");
  eq(inst.settings.favGuessFolder, true, "1.10.3：选片反查收藏夹固定开启");
  eq(inst.settings.localOcr, true, "1.10.3：本地 OCR 固定开启");
  eq("linkAutoFill" in inst.settings, false, "已删除的链接即笔记残留键要清掉");
  eq("subtitleEnabled" in inst.settings, false, "1.12.7：字幕生成固定开启，老配置残留的 subtitleEnabled 要清掉");
  assert.ok(saved >= 1, "迁移后应该落盘");
});

itAsync("收藏笔记目录合并：旧 B站收藏笔记目录在统一目录为空时继承，旧键清掉", async () => {
  const { makeInstance, internals: I } = require("./harness.cjs").loadPlugin();
  assert.ok(!("biliFavFolder" in I.DEFAULT_SETTINGS), "biliFavFolder 已从默认设置里移除");
  const run = async (raw) => {
    const inst = makeInstance();
    inst.loadData = async () => raw;
    inst.saveSettings = async () => {};
    inst.app = { vault: { adapter: {} }, workspace: {} };
    await inst.loadSettings();
    return inst;
  };
  const onlyBili = await run({ biliFavFolder: "B站旧笔记" });
  eq(onlyBili.settings.favFolder, "B站旧笔记", "统一目录为空时应继承旧的 B站目录");
  assert.ok(!("biliFavFolder" in onlyBili.settings), "旧键应被删掉");
  const both = await run({ favFolder: "统一目录", biliFavFolder: "B站旧笔记" });
  eq(both.settings.favFolder, "统一目录", "统一目录已设置时以它为准");
  assert.ok(!("biliFavFolder" in both.settings), "旧键应被删掉");
});

it("nextPlayRate / rateText / clampVolume / clampSeek / muteIconName：播放器档位与夹紧", () => {
  const I = require("./harness.cjs").loadPlugin().internals;
  eq(I.PLAY_RATES, [1, 1.25, 1.5, 2, 0.75]);
  const next = has("nextPlayRate");
  assert.strictEqual(next(1), 1.25);
  assert.strictEqual(next(1.25), 1.5);
  assert.strictEqual(next(2), 0.75, "2x 之后回到 0.75x");
  assert.strictEqual(next(0.75), 1);
  assert.strictEqual(next(3), 1, "不在档位里时回到第一档");
  assert.strictEqual(next(undefined), 1.25, "没有视频元素默认按 1x 走");
  const text = has("rateText");
  assert.strictEqual(text(1), "1.0x");
  assert.strictEqual(text(1.25), "1.25x");
  assert.strictEqual(text(2), "2.0x");
  const vol = has("clampVolume");
  assert.strictEqual(vol(-0.5), 0);
  assert.strictEqual(vol(1.7), 1);
  assert.strictEqual(vol("abc"), 0);
  assert.strictEqual(vol(0.35), 0.35);
  const seek = has("clampSeek");
  assert.strictEqual(seek(-10), 0);
  assert.strictEqual(seek(10, 5), 5);
  assert.strictEqual(seek(10), 10);
  assert.strictEqual(seek("x"), 0);
  const icon = has("muteIconName");
  assert.strictEqual(icon(true), "volume-x");
  assert.strictEqual(icon(false), "volume-2");
});

it("pickDouyinMedia：过滤占位片，m3u8 > mp4 > CDN，routerPlay 兜底", () => {
  const { makeInstance } = require("./harness.cjs").loadPlugin();
  const inst = makeInstance();
  assert.strictEqual(inst.pickDouyinMedia({ mediaUrls: ["https://v.douyin.com/douyin-pc-web/uuu_265.mp4"] }), "");
  assert.strictEqual(inst.pickDouyinMedia({ mediaUrls: ["https://x/a.mp4", "https://x/b.m3u8"] }), "https://x/b.m3u8");
  assert.strictEqual(inst.pickDouyinMedia({ mediaUrls: ["https://x/a.mp4"] }), "https://x/a.mp4");
  assert.strictEqual(inst.pickDouyinMedia({ mediaUrls: ["https://v3-dy.douyinvod.com/xyz"] }), "https://v3-dy.douyinvod.com/xyz");
  assert.strictEqual(inst.pickDouyinMedia({}), "");
  assert.strictEqual(inst.pickDouyinMedia(null), "");
});

it("budgetMaterial：有结构走 structure，无结构走 uniform", () => {
  const f = has("budgetMaterial");
  const plain = "没有任何标题的一段口播。".repeat(600);   // 约 7200 字，超过 4000 预算
  const r2 = f(plain, 4000);
  assert.strictEqual(r2.strategy, "uniform");
  assert.ok(r2.text.length <= 4200, String(r2.text.length));
});

it("favNoteDir：忽略收藏笔记父目录设置，始终只有一层文件夹", () => {
  const { makeInstance } = require("./harness.cjs").loadPlugin();
  const inst = makeInstance();
  inst.settings.favFolder = "收藏归档";
  inst.settings.inboxFolder = "Clippings";
  assert.strictEqual(inst.favNoteDir(""), "Clippings", "默认分类直接落 Clippings");
  assert.strictEqual(inst.favNoteDir("默认收藏夹"), "Clippings");
  assert.strictEqual(inst.favNoteDir("量化策略"), "量化策略", "命名夹直接根目录同名文件夹");
  inst.settings.inboxFolder = "归档/Clippings";
  assert.strictEqual(inst.favNoteDir(""), "归档/Clippings", "默认分类落在用户指定的收件箱目录（不再固定根目录 Clippings）");
});

it("favNoteDir：设置页改了「内容主目录」后收藏默认目录也跟着走（不再卡在旧 Clippings）", () => {
  const { makeInstance } = require("./harness.cjs").loadPlugin();
  const inst = makeInstance();
  inst.settings.inboxFolder = "Clippings";
  inst.settings.contentRoot = "NoteArchive/视频";
  assert.strictEqual(inst.favNoteDir(""), "NoteArchive/视频", "默认分类落在内容主目录");
  assert.strictEqual(inst.favNoteDir("默认收藏夹"), "NoteArchive/视频");
  assert.strictEqual(inst.favNoteDir("量化策略"), "NoteArchive/视频/量化策略", "自定义内容主目录时命名收藏夹也收进主目录下");
});

/* ---------------- 界面类 / 注入脚本：盲区模块的行为测试 ---------------- */

it("收藏选片 pruneIndex：文件已不存在的完成记录会被清掉并回写索引", () => {
  const G = internals.DouyinFavGalleryModal;
  let saved = null;
  const fake = {
    index: { a: "notes/a.md", b: "notes/b.md" },
    plugin: {
      app: { vault: { getAbstractFileByPath: (p) => (p === "notes/a.md" ? { stat: {} } : null) } },
      saveFavIndex: (idx) => { saved = idx; return Promise.resolve(); },
    },
  };
  G.prototype.pruneIndex.call(fake);
  eq(Object.keys(fake.index), ["a"]);
  assert.ok(saved, "删了记录就要保存索引");
  eq(Object.keys(saved), ["a"]);
});

it("收藏选片 applyCache：没选收藏夹不铺条目；选了就铺上并恢复游标 / 总数 / 缓存时间", () => {
  const G = internals.DouyinFavGalleryModal;
  const cache = {
    folders: [{ id: "f1", name: "量化" }], at: 456,
    bySource: { all: { items: [{ id: "x1", desc: "A" }, { id: "x2", desc: "B" }], cursor: 19, hasMore: false, total: 50, at: 123 } },
  };
  const a = { folders: [], picked: false, source: "all", items: [], byId: new Map(), cursor: 0, hasMore: true, total: 0, cachedAt: 0 };
  G.prototype.applyCache.call(a, cache);
  eq(a.folders.map((f) => f.id), ["f1"]);
  eq(a.items, []);
  a.picked = true;
  G.prototype.applyCache.call(a, cache);
  eq(a.items.map((x) => x.id), ["x1", "x2"]);
  assert.strictEqual(a.byId.get("x1").desc, "A");
  assert.strictEqual(a.cursor, 19);
  assert.strictEqual(a.hasMore, false);
  assert.strictEqual(a.total, 50);
  assert.strictEqual(a.cachedAt, 123);
});

it("收藏选片 visibleItems：把视图状态交给 filterFavItems（搜索 / 排序生效）", () => {
  const G = internals.DouyinFavGalleryModal;
  const items = [
    { id: "a", desc: "RAG 知识库", author: "张三", type: "video", digg: 1, dur: 10 },
    { id: "b", desc: "Workflow", author: "李四", type: "video", digg: 9, dur: 20 },
  ];
  const view = (over) => Object.assign({ items, query: "", filter: "all", sort: "default", index: {} }, over || {});
  eq(G.prototype.visibleItems.call(view({ query: "rag" })).map((x) => x.id), ["a"]);
  eq(G.prototype.visibleItems.call(view({ sort: "digg" })).map((x) => x.id), ["b", "a"]);
  eq(G.prototype.visibleItems.call(view({ filter: "done", index: { b: "Clippings/b.md" } })).map((x) => x.id), ["b"]);
});

it("BiliLoginModal.parseBiliCookies：query、hash、Set-Cookie 三种形态都解析，白名单外的忽略", () => {
  const fn = internals.BiliLoginModal.prototype.parseBiliCookies;
  const flat = (o) => JSON.parse(JSON.stringify(o));
  eq(flat(fn.call({}, "https://passport.biligame.com/x/passport-login/web/crossDomain?SESSDATA=abc%2C123&DedeUserID=42&evil=1", [])),
    { SESSDATA: "abc,123", DedeUserID: "42" });
  eq(flat(fn.call({}, "https://www.bilibili.com/#SESSDATA=xyz&bili_jct=j1&x=2", [])), { SESSDATA: "xyz", bili_jct: "j1" });
  eq(flat(fn.call({}, "https://www.bilibili.com/#SESSDATA=abc%3Ddef&bili_jct=j1", [])), { SESSDATA: "abc=def", bili_jct: "j1" }, "hash 里带 = 的值不能被截断");
  eq(flat(fn.call({}, "", ["SESSDATA=aaa; Path=/; HttpOnly", "bili_jct=bbb; Domain=.bilibili.com", "other=1"])),
    { SESSDATA: "aaa", bili_jct: "bbb" });
  eq(flat(fn.call({}, null, null)), {});
});

itAsync("refreshBiliUser：接口明确说没登录才清过期 Cookie；网络错误保留登录态", async () => {
  const inst = makeInstance({ biliCookies: { SESSDATA: "old", DedeUserID: "1" }, biliUser: { mid: "1", uname: "旧用户" } });
  inst.saveSettings = async () => {};
  inst.requestJson = async () => ({ code: -101, data: { isLogin: false } });
  assert.strictEqual(await inst.refreshBiliUser(), null);
  assert.strictEqual(inst.hasBiliLogin(), false, "明确未登录时应清掉过期 Cookie");
  assert.strictEqual(inst.settings.biliUser, null);
  const inst2 = makeInstance({ biliCookies: { SESSDATA: "ok", DedeUserID: "2" }, biliUser: { mid: "2" } });
  inst2.saveSettings = async () => {};
  inst2.requestJson = async () => { throw new Error("网络挂了"); };
  assert.strictEqual(await inst2.refreshBiliUser(), null);
  assert.strictEqual(inst2.hasBiliLogin(), true, "网络错误不能把登录清掉");
  const inst3 = makeInstance({ biliCookies: { SESSDATA: "ok", DedeUserID: "3" } });
  inst3.saveSettings = async () => {};
  inst3.requestJson = async () => ({ code: 0, data: { isLogin: true, mid: 3, uname: "新名字" } });
  const u = await inst3.refreshBiliUser();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(u)), { mid: 3, uname: "新名字" });
});

it("TimeModal.parse：90 / 1:30 / 1:02:03 与非法输入", () => {
  const P = internals.TimeModal.parse;
  assert.strictEqual(P("90"), 90);
  assert.strictEqual(P("1:30"), 90);
  assert.strictEqual(P("1:02:03"), 3723);
  assert.strictEqual(P(" 2:00 "), 120);
  assert.ok(Number.isNaN(P("abc")));
  assert.ok(Number.isNaN(P("1:60")));
  assert.ok(Number.isNaN(P("")));
  assert.ok(Number.isNaN(P(null)));
  assert.ok(Number.isNaN(P("1:2:3:4")));
});

it("VoiceModelSetupModal.fmtMB：字节转 MB 保留一位小数", () => {
  const f = internals.VoiceModelSetupModal.prototype.fmtMB;
  assert.strictEqual(f.call({}, 0), "0.0 MB");
  assert.strictEqual(f.call({}, 1048576), "1.0 MB");
  assert.strictEqual(f.call({}, 1572864), "1.5 MB");
  assert.strictEqual(f.call({}, "abc"), "NaN MB");
});

it("任务中心（弹窗）：单条视频笔记生成时能显示标题、阶段与状态", () => {
  const inst = makeInstance();
  inst.health = { rows: () => [] };
  inst.recentFavNotes = () => [];
  inst.noteJobStart("player:BV1", "生成笔记：MCP 和 CLI 的区别", "准备中", "播放器");
  inst.noteJobUpdate("player:BV1", { stage: "转录字幕 40%" });
  const view = Object.create(internals.VnsTaskCenterModal.prototype);
  view.plugin = inst;
  view.app = { vault: { getAbstractFileByPath: () => null }, workspace: { getLeaf: () => ({ openFile: async () => {} }) } };
  const tree = () => {
    const node = {
      cls: "", text: "", children: [],
      empty() { this.text = ""; this.children = []; },
      addClass(c) { this.cls = `${this.cls} ${c}`.trim(); },
      setText(t) { this.text = String(t); },
      createDiv(o) { return this._mk("div", o); },
      createSpan(o) { return this._mk("span", o); },
      createEl(tag, o) { return this._mk(tag, o); },
      _mk(tag, o) { const c = tree(); c.tag = tag; c.cls = (o && o.cls) || ""; c.text = (o && o.text != null) ? String(o.text) : ""; this.children.push(c); return c; },
    };
    return node;
  };
  const collect = (n) => [n.text, ...n.children.flatMap(collect)].filter(Boolean);
  view.contentEl = tree();
  view.render();
  let texts = collect(view.contentEl);
  assert.ok(texts.includes("正在生成的视频笔记（1）"), texts.join("|"));
  assert.ok(texts.includes("生成笔记：MCP 和 CLI 的区别"));
  assert.ok(texts.includes("进行中"));
  assert.ok(texts.includes(" · 转录字幕 40%"));
  assert.ok(texts.includes(" · 播放器"));
  assert.ok(!texts.includes("现在没有任务在跑。"), "有单条笔记在生成时不应显示空状态");
  inst.noteJobFinish("player:BV1", { state: "error", msg: "没网" });
  view.render();
  texts = collect(view.contentEl);
  assert.ok(texts.includes("失败") && texts.includes("没网"), texts.join("|"));
  // 可同时登记多条（切集时旧任务继续跑），正在跑的统一显示
  inst.noteJobStart("bili:BV2", "生成笔记：第二条视频", "准备中", "B站收藏");
  inst.noteJobState();
  eq(inst.noteJobState().map((r) => [r.id, r.state]), [["bili:BV2", "running"], ["player:BV1", "error"]]);
});

it("jobStart / cancelJob / clearJob：B站条目用 bvid 做行 id，停止与清空覆盖单条记录", () => {
  const inst = makeInstance();
  inst.health = { rows: () => [] };
  inst.recentFavNotes = () => [];
  const job = inst.jobStart({ kind: "B站收藏 · 批量生成", list: [{ bvid: "BV1xx411c7mD", title: "视频一" }], names: ["视频一"], mode: "bili" });
  assert.strictEqual(job.items[0].id, "BV1xx411c7mD", "B站条目没有 id 时用 bvid 作行 id");
  inst._biliFavModal = { cancelled: false };
  inst.cancelJob();
  assert.strictEqual(job.cancelled, true);
  assert.strictEqual(inst._biliFavModal.cancelled, true);
  inst.noteJobStart("x", "正在生成", "处理中");
  inst.noteJobFinish("old", { state: "error" });
  inst.noteJobFinish("x", { state: "done", path: "a.md" });
  inst.clearJob();
  eq(inst.noteJobState(), []);
  assert.strictEqual(inst.jobState().idle, true);
});

it("13-bili-episodes：biliEpisodes 过滤非法 bvid，选集链接带分 P 参数", () => {
  const out = internals.biliEpisodes({
    title: "T",
    pages: [{ page: 1, part: "A" }],
    ugc_season: { sections: [{ episodes: [
      { bvid: "BV1xx411c7mD", title: "第一讲", page: { page: 1 } },
      { bvid: "BV1yy411c7mD", title: "第二讲", page: { page: 2 } },
      { bvid: "bad" },
    ] }] },
  }, "BV1xx411c7mD");
  eq(out.map((x) => x.url), ["https://www.bilibili.com/video/BV1xx411c7mD", "https://www.bilibili.com/video/BV1yy411c7mD?p=2"]);
  eq(out.map((x) => x.label), ["第一讲", "第二讲"]);
  assert.strictEqual(internals.biliVideoUrl("BV1xx411c7mD", 1), "https://www.bilibili.com/video/BV1xx411c7mD");
  assert.strictEqual(internals.biliVideoUrl("BV1xx411c7mD", 3), "https://www.bilibili.com/video/BV1xx411c7mD?p=3");
});

it("13-course-archive：biliCourse 解析老师 / 编号，validCourseFolderName 拦非法目录名", () => {
  const data = {
    title: "高等数学｜张宇老师", pages: [{ page: 1, part: "上" }, { page: 2, part: "下" }],
    aid: 7, owner: { mid: 5, name: "UP主" }, desc: "简介",
  };
  eq(internals.biliCourse(data, { page: 2, part: "下" }), {
    originalTitle: "高等数学｜张宇老师", description: "简介", aid: 7, uploaderId: 5, uploader: "UP主",
    name: "高等数学", teacher: "张宇老师", page: 2, number: "02", label: "P2 下", basename: "P02 下",
  });
  assert.strictEqual(internals.biliCourse({ title: "T", pages: [{ page: 1 }] }, { page: 1 }), null);
  const valid = internals.validCourseFolderName;
  assert.strictEqual(valid("高等数学"), true);
  assert.strictEqual(valid("a/b"), false);
  assert.strictEqual(valid(".hidden"), false);
  assert.strictEqual(valid("t "), false);
  assert.strictEqual(valid("CON"), false);
  assert.strictEqual(valid(""), false);
  assert.strictEqual(valid("x".repeat(81)), false);
  const ed = internals.normalizeCourseEdition;
  assert.strictEqual(ed("第3版"), "第3版");
  assert.strictEqual(ed("第三版"), "第3版");
  assert.strictEqual(ed("2.5版"), "2.5版");
  assert.strictEqual(ed("入门"), "");
  assert.strictEqual(ed("第三版 精选"), "");
});

it("13-course-archive：transcriptVtt 生成 WEBVTT 并转义文本", () => {
  const vtt = internals.transcriptVtt([[0, "你好 <世界> & 们"], [3.5, "第二句"]]);
  assert.ok(vtt.startsWith("WEBVTT"));
  assert.ok(vtt.includes("00:00:00.000 --> 00:00:03.500"));
  assert.ok(vtt.includes("你好 &lt;世界&gt; &amp; 们"));
  assert.ok(vtt.includes("00:00:03.500 --> 00:00:06.500"));
  assert.ok(vtt.includes("第二句"));
  eq(internals.transcriptVtt([]), "WEBVTT\n\n");
});

it("swallow：把被吞掉的错误记进诊断日志环形缓冲；空错误不记", () => {
  const sw = has("swallow");
  log.clear();
  sw("测试标记", new Error("炸了"));
  const recent = log.recent(5);
  assert.ok(recent.some((r) => String(r.msg).includes("测试标记") && String(r.msg).includes("炸了")), JSON.stringify(recent));
  const n = log.recent(5).length;
  sw("空标记", null);
  assert.strictEqual(log.recent(5).length, n, "没有错误时不记");
});

itAsync("requestUrlTimeout：正常返回、超时拒绝、底层报错原样冒泡", async () => {
  const ok = await has("requestUrlTimeout")({ url: "https://example.invalid/x" }, 200);
  assert.strictEqual(ok.status, 200);
  const hang = require("./harness.cjs").loadPlugin({ requestUrl: () => new Promise(() => {}) });
  const t0 = Date.now();
  await assert.rejects(() => hang.internals.requestUrlTimeout({ url: "https://slow.invalid/long" }, 40), /请求超时/);
  assert.ok(Date.now() - t0 < 1000, "应在超时时间附近就返回");
  const boom = require("./harness.cjs").loadPlugin({ requestUrl: () => Promise.reject(new Error("net down")) });
  await assert.rejects(() => boom.internals.requestUrlTimeout({ url: "https://x.invalid" }, 500), /net down/);
});

itAsync("douyin 注入：installDouyinTap 交出拦截脚本并原样回传结果，失败带 err", async () => {
  const inst = makeInstance();
  let got = "";
  const ok = await inst.installDouyinTap({ executeJavaScript: async (js) => { got = js; return "installed"; } });
  assert.strictEqual(ok, "installed");
  assert.ok(got.includes("__vnsTap") && got.includes("aweme_list") && got.includes("collects_id"));
  const bad = await inst.installDouyinTap({ executeJavaScript: async () => { throw new Error("boom"); } });
  assert.strictEqual(bad, "err:boom");
});

itAsync("douyin 注入：installDouyinApi 解析 webview 返回的 JSON，坏 JSON / 异常都变成 ok:false", async () => {
  const inst = makeInstance();
  let got = "";
  const good = await inst.installDouyinApi({ executeJavaScript: async (js) => { got = js; return JSON.stringify({ ok: true, installed: "installed" }); } });
  assert.strictEqual(good.ok, true);
  assert.ok(got.includes("__vnsApi") && got.includes("__vnsSignPoll"));
  const bad = await inst.installDouyinApi({ executeJavaScript: async () => "not-json" });
  assert.strictEqual(bad.ok, false);
  const boom = await inst.installDouyinApi({ executeJavaScript: async () => { throw new Error("nope"); } });
  assert.strictEqual(boom.ok, false);
  assert.ok(/nope/.test(boom.err));
});

/* ---------------- 播放器快捷键自定义 + 长按倍速（1.9.17） ---------------- */

it("playerShortcutMap / playerShortcutAction：默认键位正确，自定义只覆盖指定动作", () => {
  const acts = internals.PLAYER_SHORTCUT_ACTIONS;
  assert.ok(Array.isArray(acts) && acts.length >= 7);
  const map = internals.playerShortcutMap({});
  assert.strictEqual(map.Space, "playPause");
  assert.strictEqual(map.KeyK, "playPause");
  assert.strictEqual(map.ArrowLeft, "seekBack");
  assert.strictEqual(map.ArrowRight, "seekForward");
  assert.strictEqual(map.ArrowUp, "volumeUp");
  assert.strictEqual(map.ArrowDown, "volumeDown");
  assert.strictEqual(map.KeyM, "mute");
  assert.strictEqual(map.KeyF, "fullscreen");
  const custom = internals.playerShortcutMap({ playerKeys: { playPause: ["KeyP"] } });
  assert.strictEqual(custom.KeyP, "playPause");
  assert.strictEqual(custom.Space, undefined);
  assert.strictEqual(custom.KeyK, undefined);
  assert.strictEqual(custom.ArrowLeft, "seekBack", "其它动作保持默认");
  assert.strictEqual(internals.playerShortcutAction("KeyP", { playerKeys: { playPause: ["KeyP"] } }), "playPause");
  assert.strictEqual(internals.playerShortcutAction("KeyX", {}), "");
  assert.strictEqual(internals.playerShortcutAction("", {}), "");
});

it("playerShortcutWithCode：换键时把这个键从其它动作里移除，避免一个键两用", () => {
  const withCode = internals.playerShortcutWithCode;
  const moved = withCode({}, "playPause", "ArrowLeft");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(moved.seekBack)), []);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(moved.playPause)), ["ArrowLeft"]);
  assert.strictEqual(internals.playerShortcutAction("ArrowLeft", { playerKeys: moved }), "playPause");
  assert.strictEqual(internals.playerShortcutAction("ArrowLeft", { playerKeys: moved }) === "seekBack", false);
  // 非法动作 / 空键原样返回
  const prev = { playPause: ["KeyP"] };
  assert.strictEqual(withCode(prev, "nope", "KeyJ"), prev);
  assert.strictEqual(withCode(prev, "playPause", ""), prev);
});

it("playerShortcutLabel / playerShortcutText：显示名与未绑定提示", () => {
  const label = internals.playerShortcutLabel;
  assert.strictEqual(label("Space"), "空格");
  assert.strictEqual(label("ArrowLeft"), "←");
  assert.strictEqual(label("ArrowRight"), "→");
  assert.strictEqual(label("ArrowUp"), "↑");
  assert.strictEqual(label("ArrowDown"), "↓");
  assert.strictEqual(label("KeyK"), "K");
  assert.strictEqual(label("Digit1"), "1");
  assert.strictEqual(label("Numpad5"), "小键盘 5");
  assert.strictEqual(label(""), "—");
  const text = internals.playerShortcutText;
  assert.strictEqual(text({}, "playPause"), "空格 / K");
  assert.strictEqual(text({ playerKeys: { playPause: [] } }, "playPause"), "（未绑定）");
  assert.strictEqual(text({ playerKeys: { seekBack: ["KeyJ"] } }, "seekBack"), "J");
});

it("keyCodeOf / keyScopeName：事件缺 code 时从 key 还原；scope 按键名规则", () => {
  const kc = internals.keyCodeOf;
  assert.strictEqual(kc({ code: "KeyJ" }), "KeyJ");
  assert.strictEqual(kc({ key: " " }), "Space");
  assert.strictEqual(kc({ key: "k" }), "KeyK");
  assert.strictEqual(kc({ key: "5" }), "Digit5");
  assert.strictEqual(kc({ key: "ArrowLeft" }), "ArrowLeft");
  assert.strictEqual(kc(null), "");
  const scope = internals.keyScopeName;
  assert.strictEqual(scope("KeyM"), "m");
  assert.strictEqual(scope("Space"), " ");
  assert.strictEqual(scope("ArrowUp"), "ArrowUp");
  assert.strictEqual(scope("Digit2"), "2");
  assert.strictEqual(scope("Numpad7"), "7");
});

it("holdPlayRate / playerHoldFactor / playerHoldSeekOn：倍速×倍数、封顶 8x；设置只认 1.5/2/3/4", () => {
  const f = internals.holdPlayRate;
  assert.strictEqual(f(1), 2);
  assert.strictEqual(f(1.25), 2.5);
  assert.strictEqual(f(1.5), 3);
  assert.strictEqual(f(2), 4);
  assert.strictEqual(f(3), 6);
  assert.strictEqual(f(4), 8);
  assert.strictEqual(f(5), 8, "封顶 8x");
  assert.strictEqual(f(0.5), 1);
  assert.strictEqual(f(0), 2);
  assert.strictEqual(f("abc"), 2);
  assert.strictEqual(f(1, 3), 3);
  assert.strictEqual(f(1.5, 3), 4.5);
  assert.strictEqual(f(1, 4), 4);
  assert.strictEqual(f(1, 0), 2, "非法倍数按默认 2 倍");
  const pf = internals.playerHoldFactor;
  assert.strictEqual(pf({}), 2);
  assert.strictEqual(pf({ playerHoldRate: "3" }), 3);
  assert.strictEqual(pf({ playerHoldRate: "1.5" }), 1.5);
  assert.strictEqual(pf({ playerHoldRate: "4" }), 4);
  assert.strictEqual(pf({ playerHoldRate: "9" }), 2);
  assert.strictEqual(pf({ playerHoldRate: "abc" }), 2);
  const on = internals.playerHoldSeekOn;
  assert.strictEqual(on({}), true);
  assert.strictEqual(on({ playerHoldSeek: true }), true);
  assert.strictEqual(on({ playerHoldSeek: false }), false);
});

itAsync("createPlayerKeys：holdEnabled 关掉后长按只做单次跳转，不进长按态", async () => {
  const holds = [];
  const ctl = internals.createPlayerKeys({
    delayMs: 20,
    actionOf: (c) => internals.playerShortcutAction(c, {}),
    onAction: () => {},
    onHoldStart: (d) => holds.push("start:" + d),
    onHoldEnd: (d) => holds.push("end:" + d),
    holdEnabled: () => false,
  });
  const ev = (code) => ({ code, key: "", repeat: false, preventDefault() {}, stopPropagation() {}, target: { tagName: "DIV" } });
  assert.strictEqual(ctl.onKeyDown(ev("ArrowRight")), true);
  await new Promise((r) => setTimeout(r, 60));
  assert.deepStrictEqual(holds.slice(), [], "关闭后不进长按态");
  assert.strictEqual(ctl.isHolding(), false);
  assert.strictEqual(ctl.onKeyUp(ev("ArrowRight")), true);
});

itAsync("createPlayerKeys：单步 / 重复忽略 / 长按触发后松开结束 / 短按不进长按 / cancel 兜底", async () => {
  const actions = [], holds = [];
  const ctl = internals.createPlayerKeys({
    delayMs: 25,
    actionOf: (code) => internals.playerShortcutAction(code, {}),
    onAction: (a) => actions.push(a),
    onHoldStart: (d) => holds.push("start:" + d),
    onHoldEnd: (d) => holds.push("end:" + d),
  });
  const ev = (code, extra) => Object.assign({
    code, key: "", repeat: false,
    preventDefault() {}, stopPropagation() {}, target: { tagName: "DIV" },
  }, extra || {});
  // 普通动作只执行一次；同一个事件对象二次进入不重复执行（容器 + scope 双重监听）
  const play = ev("Space");
  assert.strictEqual(ctl.onKeyDown(play), true);
  assert.strictEqual(ctl.onKeyDown(play), true);
  ctl.onKeyDown(ev("Space", { repeat: true }));
  assert.deepStrictEqual(actions.slice(), ["playPause"]);
  // 输入框里的按键不拦
  assert.strictEqual(ctl.onKeyDown(ev("Space", { target: { tagName: "INPUT" } })), false);
  assert.strictEqual(ctl.onKeyDown(ev("KeyX")), false, "没绑定的键不处理");
  // 长按右方向键：立刻单步一次；25ms 后进入 forward 长按；忽略重复；松开结束
  actions.length = 0;
  ctl.onKeyDown(ev("ArrowRight"));
  assert.deepStrictEqual(actions.slice(), ["seekForward"]);
  ctl.onKeyDown(ev("ArrowRight", { repeat: true }));
  assert.deepStrictEqual(actions.slice(), ["seekForward"], "自动重复不该再单步");
  await new Promise((r) => setTimeout(r, 60));
  assert.deepStrictEqual(holds.slice(), ["start:forward"]);
  assert.strictEqual(ctl.isHolding(), true);
  assert.strictEqual(ctl.onKeyUp(ev("ArrowLeft")), false, "松别的键不结束");
  assert.strictEqual(ctl.onKeyUp(ev("ArrowRight")), true);
  assert.deepStrictEqual(holds.slice(), ["start:forward", "end:forward"]);
  assert.strictEqual(ctl.isHolding(), false);
  // 短按：不到阈值就松开 → 不触发 onHoldStart / onHoldEnd
  actions.length = 0; holds.length = 0;
  ctl.onKeyDown(ev("ArrowLeft"));
  ctl.onKeyUp(ev("ArrowLeft"));
  await new Promise((r) => setTimeout(r, 60));
  assert.deepStrictEqual(actions.slice(), ["seekBack"]);
  assert.deepStrictEqual(holds.slice(), [], "短按只跳 5 秒，不进长按态");
  // cancel 结束进行中的长按（失焦 / 关闭播放器时调用）
  ctl.onKeyDown(ev("ArrowLeft"));
  await new Promise((r) => setTimeout(r, 60));
  assert.deepStrictEqual(holds.slice(), ["start:back"]);
  ctl.cancel();
  assert.deepStrictEqual(holds.slice(), ["start:back", "end:back"]);
});

itAsync("VideoPlayerView.startNativeHold / endNativeHold：播放中快进 ×2，松开还原设置倍速", async () => {
  const V = internals.VideoPlayerView;
  const fake = Object.assign(Object.create(V.prototype), {
    plugin: { settings: { playRate: 1.5 } },
    videoEl: {
      paused: false, playbackRate: 1.5, currentTime: 10, duration: 100,
      play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
    },
    lastKnownTime: 0, renderProgress() {},
  });
  V.prototype.startNativeHold.call(fake, "forward");
  assert.strictEqual(fake.videoEl.playbackRate, 3, "1.5x 的基础上 ×2");
  V.prototype.endNativeHold.call(fake);
  assert.strictEqual(fake.videoEl.playbackRate, 1.5, "松开还原成设置里的倍速");
});

it("VideoPlayerView.startNativeHold：长按倍数读设置（3× → 1.5×3 = 4.5x），松手还原", () => {
  const V = internals.VideoPlayerView;
  const fake = Object.assign(Object.create(V.prototype), {
    plugin: { settings: { playRate: 1.5, playerHoldRate: "3" } },
    videoEl: {
      paused: false, playbackRate: 1.5, currentTime: 10, duration: 100,
      play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
    },
    lastKnownTime: 0, renderProgress() {},
  });
  V.prototype.startNativeHold.call(fake, "forward");
  assert.strictEqual(fake.videoEl.playbackRate, 4.5);
  V.prototype.endNativeHold.call(fake);
  assert.strictEqual(fake.videoEl.playbackRate, 1.5);
});

itAsync("VideoPlayerView.startNativeHold：播放中快退先暂停并每 80ms 回退；松开恢复播放并停表", async () => {
  const V = internals.VideoPlayerView;
  const fake = Object.assign(Object.create(V.prototype), {
    plugin: { settings: { playRate: 1 } },
    videoEl: {
      paused: false, playbackRate: 1, currentTime: 50, duration: 100,
      playCalls: 0, pauseCalls: 0,
      play() { this.paused = false; this.playCalls += 1; return Promise.resolve(); },
      pause() { this.paused = true; this.pauseCalls += 1; },
    },
    lastKnownTime: 0, renderProgress() {},
  });
  V.prototype.startNativeHold.call(fake, "back");
  assert.strictEqual(fake.videoEl.paused, true, "快退时先暂停画面");
  const t0 = fake.videoEl.currentTime;
  await new Promise((r) => setTimeout(r, 260));
  assert.ok(fake.videoEl.currentTime < t0, "时间要往后退");
  V.prototype.endNativeHold.call(fake);
  assert.strictEqual(fake.videoEl.paused, false, "松开后恢复播放");
  assert.ok(fake.videoEl.playCalls >= 1);
  const after = fake.videoEl.currentTime;
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual(fake.videoEl.currentTime, after, "结束后计时器要停（不再继续回退）");
});

itAsync("VideoPlayerView.startNativeHold：暂停态按快捷键快进走步进，不自动播放", async () => {
  const V = internals.VideoPlayerView;
  const fake = Object.assign(Object.create(V.prototype), {
    plugin: { settings: { playRate: 1 } },
    videoEl: {
      paused: true, playbackRate: 1, currentTime: 10, duration: 100,
      playCalls: 0,
      play() { this.playCalls += 1; this.paused = false; return Promise.resolve(); },
      pause() { this.paused = true; },
    },
    lastKnownTime: 0, renderProgress() {},
  });
  V.prototype.startNativeHold.call(fake, "forward");
  await new Promise((r) => setTimeout(r, 240));
  assert.ok(fake.videoEl.currentTime > 10, "暂停时也快进（每 80ms 步进）");
  assert.strictEqual(fake.videoEl.paused, true, "不应自动开始播放");
  assert.strictEqual(fake.videoEl.playCalls, 0);
  V.prototype.endNativeHold.call(fake);
  const after = fake.videoEl.currentTime;
  await new Promise((r) => setTimeout(r, 160));
  assert.strictEqual(fake.videoEl.currentTime, after, "结束后停表");
});

itAsync("installWebviewKeys 注入脚本：键位跟设置走、语法可执行、带长按启动/结束钩子", async () => {
  const vm = require("node:vm");
  const V = internals.VideoPlayerView;
  let captured = "";
  const fake = {
    plugin: { settings: { playerKeys: { playPause: ["KeyP"] }, playerHoldSeek: false, playerHoldRate: "3" } },
    webviewExec: async (js) => { captured = js; return null; },
    webviewPickVideo: () => "const v = null;",
  };
  V.prototype.installWebviewKeys.call(fake);
  assert.ok(captured.length > 100, "要生成注入脚本");
  assert.ok(captured.includes('"KeyP":"playPause"'), "键位表要带进 guest 脚本");
  assert.ok(captured.includes("__vnsHoldStart") && captured.includes("__vnsHoldEnd"));
  const added = [];
  const sandbox = {
    window: { addEventListener(t) { added.push(t); }, removeEventListener() {} },
    document: { querySelectorAll: () => [] },
    setTimeout, clearTimeout, setInterval, clearInterval, isFinite,
  };
  const out = vm.runInNewContext(captured, sandbox, { timeout: 3000 });
  assert.strictEqual(out, "installed");
  assert.ok(added.includes("keydown") && added.includes("keyup"));
  assert.ok(typeof sandbox.window.__vnsHoldStart === "function" && typeof sandbox.window.__vnsHoldEnd === "function");
  assert.ok(captured.includes("HOLD_ON = false") && captured.includes("FACTOR = 3"), "长按开关与倍数要带进 guest 脚本");
  // 同一份键位再装一次返回 already（syncWebviewState 每 4 秒会重试，不重复绑定）
  captured = "";
  V.prototype.installWebviewKeys.call(fake);
  vm.runInNewContext(captured, sandbox, { timeout: 3000 });
  assert.strictEqual(vm.runInNewContext(captured, sandbox, { timeout: 3000 }), "already");
});

/* ---------------- 1.9.17 边界修复回归 ---------------- */

it("VideoPlayerView.seek：默认仍然续播；keepState（键盘单步/长按）保持暂停不自动播放", () => {
  const V = internals.VideoPlayerView;
  const mk = () => Object.assign(Object.create(V.prototype), {
    link: { url: "https://x", kind: "direct" },
    videoEl: { currentTime: 0, duration: 100, paused: true, playCalls: 0, play() { this.playCalls += 1; this.paused = false; return Promise.resolve(); } },
    audioEl: null, iframeEl: null, webviewEl: null, lastKnownTime: 0,
    updateClock() {}, renderProgress() {},
  });
  const a = mk();
  a.seek(10, { keepState: true });
  assert.strictEqual(a.videoEl.currentTime, 10);
  assert.strictEqual(a.videoEl.playCalls, 0, "keepState 不自动播放");
  const b = mk();
  b.seek(10);
  assert.strictEqual(b.videoEl.playCalls, 1, "默认仍然续播（原行为）");
});

itAsync("VideoPlayerView.onOpen：keyup/blur 挂在播放器所在窗口（弹出窗口里也能结束长按）", async () => {
  const V = internals.VideoPlayerView;
  const listeners = [];
  const fakeWin = { addEventListener() {} };
  const fakeDoc = { defaultView: fakeWin };
  const fake = Object.assign(Object.create(V.prototype), {
    containerEl: { ownerDocument: fakeDoc },
    plugin: { pendingUrl: null },
    render() {}, onMessage() {},
    registerDomEvent(target, type, fn) { listeners.push({ target, type, fn }); },
  });
  await V.prototype.onOpen.call(fake);
  const keyup = listeners.find((l) => l.type === "keyup");
  const blur = listeners.find((l) => l.type === "blur");
  assert.ok(keyup && blur);
  assert.strictEqual(keyup.target, fakeWin, "keyup 要挂播放器所在窗口");
  assert.strictEqual(blur.target, fakeWin);
  let up = 0, cancel = 0;
  fake._keyCtl = { onKeyUp() { up += 1; }, cancel() { cancel += 1; } };
  keyup.fn({ code: "ArrowRight" });
  blur.fn();
  assert.strictEqual(up, 1);
  assert.strictEqual(cancel, 1);
});

it("registerWebviewScopeKeys：新绑的键补登记进 scope，不重复登记同名键", () => {
  const V = internals.VideoPlayerView;
  const names = [];
  const fake = Object.assign(Object.create(V.prototype), {
    scope: { register(_mods, name) { names.push(name); } },
    containerEl: null,
    plugin: { settings: {} },
  });
  V.prototype.bindWebviewKeys.call(fake);
  assert.ok(names.includes(" ") && names.includes("ArrowLeft") && names.includes("m") && names.includes("f"));
  fake.plugin.settings = { playerKeys: { playPause: ["KeyP"], seekBack: ["KeyJ"], seekForward: ["KeyL"], volumeUp: ["ArrowUp"], volumeDown: ["ArrowDown"], mute: ["KeyN"], fullscreen: ["KeyF"] } };
  V.prototype.registerWebviewScopeKeys.call(fake);
  assert.ok(names.includes("p") && names.includes("j") && names.includes("l") && names.includes("n"), "新键要补登记");
  assert.strictEqual(names.filter((x) => x === " ").length, 1, "已登记的不要重复");
});

it("webview 键控制器：切到原生播放器 / 没有 webview 页面时不响应（scope 与容器监听都按 webviewEl 判）", () => {
  const V = internals.VideoPlayerView;
  const handlers = {};
  let toggles = 0;
  const fake = Object.assign(Object.create(V.prototype), {
    scope: { register(_mods, name, cb) { handlers[name] = cb; } },
    containerEl: null,
    webviewEl: null,
    plugin: { settings: {} },
    webviewTogglePlay() { toggles += 1; },
  });
  V.prototype.bindWebviewKeys.call(fake);
  const ev = { code: "Space", key: " ", repeat: false, preventDefault() {}, stopPropagation() {}, target: { tagName: "DIV" } };
  assert.strictEqual(handlers[" "](ev), true, "没有 webview 时 scope 回调放行");
  assert.strictEqual(toggles, 0);
  fake.webviewEl = {};
  const ev2 = { code: "Space", key: " ", repeat: false, preventDefault() {}, stopPropagation() {}, target: { tagName: "DIV" } };
  assert.strictEqual(handlers[" "](ev2), false, "有 webview 时 scope 回调消费该键");
  assert.strictEqual(toggles, 1);
});

it("webviewSeek：默认脚本会续播；keepState 只改 currentTime，不动播放/暂停状态", () => {
  const V = internals.VideoPlayerView;
  const scripts = [];
  const fake = { lastKnownTime: 0, webviewPickVideo: () => "const v = null;", webviewExec(s) { scripts.push(s); return Promise.resolve(null); } };
  V.prototype.webviewSeek.call(fake, 12, { keepState: true });
  assert.ok(scripts[0].includes("v.currentTime = 12") && !scripts[0].includes(".play("), scripts[0]);
  V.prototype.webviewSeek.call(fake, 12);
  assert.ok(scripts[1].includes(".play("), "默认仍然续播");
});

/* ---------------- 鼠标快捷键（单击 / 双击） ---------------- */

it("鼠标快捷键默认与兼容：单击=播放暂停、双击=全屏；旧 playerKeys 配置不受影响", () => {
  const acts = internals.PLAYER_SHORTCUT_ACTIONS;
  assert.strictEqual(acts.find((a) => a.id === "playPause").mouse, "click");
  assert.strictEqual(acts.find((a) => a.id === "fullscreen").mouse, "dblclick");
  const mb = internals.playerMouseBindings({});
  assert.strictEqual(mb.playPause, "click");
  assert.strictEqual(mb.fullscreen, "dblclick");
  assert.strictEqual(mb.seekBack, "");
  assert.strictEqual(internals.playerMouseAction("click", {}), "playPause");
  assert.strictEqual(internals.playerMouseAction("dblclick", {}), "fullscreen");
  assert.strictEqual(internals.playerMouseAction("bogus", {}), "");
  const legacy = { playerKeys: { playPause: ["KeyP"] } };
  assert.strictEqual(internals.playerShortcutAction("KeyP", legacy), "playPause");
  assert.strictEqual(internals.playerMouseAction("click", legacy), "playPause");
  assert.strictEqual(internals.playerMouseAction("click", { playerMouse: { playPause: "" } }), "", "显式清空覆盖默认");
  assert.strictEqual(internals.playerMouseText({}, "playPause"), "单击");
  assert.strictEqual(internals.playerMouseText({}, "seekBack"), "（未绑定）");
  assert.strictEqual(internals.playerMouseText({}, "fullscreen"), "双击");
});

it("playerMouseWithGesture / playerMouseClear / playerShortcutClear：手势唯一、键盘鼠标各自清除互不影响", () => {
  const withG = internals.playerMouseWithGesture, clearM = internals.playerMouseClear, clearK = internals.playerShortcutClear;
  const moved = withG({}, "seekForward", "click");
  assert.strictEqual(moved.seekForward, "click");
  assert.strictEqual(moved.playPause, "", "旧动作的 click 被清掉");
  assert.strictEqual(moved.fullscreen, "dblclick", "其它默认不动");
  assert.strictEqual(internals.playerMouseAction("click", { playerMouse: moved }), "seekForward");
  const cleared = clearM(moved, "fullscreen");
  assert.strictEqual(cleared.fullscreen, "");
  assert.strictEqual(cleared.seekForward, "click", "清鼠标不动其它动作");
  const kc = clearK({ playPause: ["KeyP"] }, "playPause");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(kc.playPause)), []);
  assert.strictEqual(internals.playerShortcutText({ playerKeys: kc }, "playPause"), "（未绑定）");
  assert.strictEqual(internals.playerShortcutText({ playerKeys: kc }, "seekBack"), "←", "其它动作默认键位不变");
  assert.strictEqual(withG(moved, "nope", "click"), moved);
  assert.strictEqual(withG(moved, "playPause", "nope"), moved);
  const k = { playPause: ["KeyP"] };
  assert.strictEqual(clearK(k, "nope"), k);
});

itAsync("createMouseClickRecognizer：单击超时触发；双击只触发 dblclick 不触发 click；非左键/重复事件/三击忽略；cancel 取消待定", async () => {
  const rec = internals.createMouseClickRecognizer;
  const ev = (extra) => Object.assign({ button: 0, detail: 1, preventDefault() {}, stopPropagation() {} }, extra || {});
  const run = async (delay, clicks, waitMs) => {
    const got = [];
    const ctl = rec({ delayMs: delay, onGesture: (g) => got.push(g) });
    for (const e of clicks) ctl.onClick(e);
    await new Promise((r) => setTimeout(r, waitMs));
    return { got, ctl };
  };
  let r = await run(25, [ev()], 70);
  assert.deepStrictEqual(r.got, ["click"]);
  r = await run(25, [ev({ detail: 1 }), ev({ detail: 2 })], 70);
  assert.deepStrictEqual(r.got, ["dblclick"], "双击不触发单击");
  r = await run(25, [ev({ detail: 0 }), ev({ detail: 0 })], 70);
  assert.deepStrictEqual(r.got, ["dblclick"], "没有 detail 时窗口内第二次点击算双击");
  r = await run(25, [ev({ detail: 1 }), ev({ detail: 2 }), ev({ detail: 3 })], 70);
  assert.deepStrictEqual(r.got, ["dblclick"], "三击的第三下忽略");
  r = await run(25, [ev({ button: 2 }), ev({ button: 2 })], 70);
  assert.deepStrictEqual(r.got, [], "非左键忽略");
  r = await run(25, (() => { const e = ev(); return [e, e]; })(), 70);
  assert.deepStrictEqual(r.got, ["click"], "同一事件对象重复派发只算一次");
  const got = [];
  const ctl = rec({ delayMs: 20, onGesture: (g) => got.push(g) });
  ctl.onClick(ev());
  assert.strictEqual(ctl.pending(), true);
  ctl.cancel();
  await new Promise((r2) => setTimeout(r2, 50));
  assert.deepStrictEqual(got, []);
  assert.strictEqual(ctl.pending(), false);
});

itAsync("同一功能同时有键盘与鼠标绑定：分别触发、互不覆盖；清除其一不影响另一个", async () => {
  const settings = { playerKeys: { playPause: ["KeyP"] }, playerMouse: { playPause: "click", mute: "dblclick", fullscreen: "" } };
  const keyHits = [], mouseHits = [];
  const kc = internals.createPlayerKeys({
    delayMs: 10,
    actionOf: (c) => internals.playerShortcutAction(c, settings),
    onAction: (a) => keyHits.push(a),
  });
  const mc = internals.createMouseClickRecognizer({ delayMs: 20, onGesture: (g) => { const a = internals.playerMouseAction(g, settings); if (a) mouseHits.push(a); } });
  const kev = (code) => ({ code, key: "", repeat: false, preventDefault() {}, stopPropagation() {}, target: { tagName: "DIV" } });
  kc.onKeyDown(kev("KeyP"));
  assert.deepStrictEqual(keyHits.slice(), ["playPause"]);
  mc.onClick({ button: 0, detail: 1, preventDefault() {}, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 60));
  assert.deepStrictEqual(mouseHits.slice(), ["playPause"], "鼠标单击触发同一功能");
  mc.onClick({ button: 0, detail: 1, preventDefault() {}, stopPropagation() {} });
  mc.onClick({ button: 0, detail: 2, preventDefault() {}, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 60));
  assert.deepStrictEqual(mouseHits.slice(), ["playPause", "mute"], "双击只触发 mute");
  settings.playerKeys.playPause = [];
  kc.onKeyDown(kev("KeyP"));
  assert.deepStrictEqual(keyHits.slice(), ["playPause"], "键盘清掉后不再触发");
  assert.strictEqual(internals.playerMouseAction("click", settings), "playPause", "鼠标绑定不受键盘清除影响");
  assert.strictEqual(internals.playerMouseAction("dblclick", settings), "mute");
  assert.strictEqual(internals.playerMouseAction("dblclick", settings) === "fullscreen", false, "fullscreen 鼠标被显式清掉");
});

/* ---------------- 知识库（1.9.21）：切词 / 切块 / 排序 / 高亮 / 索引同步 ---------------- */

it("kbTokens：中文按二元字组、拉丁数字按词（小写去重保序）", () => {
  const f = has("kbTokens");
  eq(f("如何在 Codex 里做上下文压缩？"), ["如何", "何在", "codex", "里做", "做上", "上下", "下文", "文压", "压缩"]);
  eq(f(""), []);
  eq(f("AI"), ["ai"]);
  eq(f("猫"), ["猫"]);
  eq(f("a"), []);
  eq(f("上下文 上下文"), ["上下", "下文"]);
});

it("kbChunkMarkdown：去 frontmatter、标题路径、长段落按长度切、短段合并", () => {
  const f = has("kbChunkMarkdown");
  const md = "---\ntitle: t\n---\n# 总标题\n\n## 要点\n\n- 一\n- 二\n\n## 概念\n\n- **A**：说明\n";
  eq(f(md), [
    { heading: "总标题 / 要点", text: "- 一\n- 二" },
    { heading: "总标题 / 概念", text: "- **A**：说明" },
  ]);
  const long = "甲".repeat(1000);
  const parts = f("## 长\n" + long, { maxChars: 300 });
  assert.ok(parts.length >= 4 && parts.every((p) => p.text.length <= 300 && p.heading === "长"));
  assert.strictEqual(parts.map((p) => p.text).join(""), long);
  eq(f(""), []);
  // 同名子标题层级保留在路径里
  eq(f("## A\n\n### B\n\ntext"), [{ heading: "A / B", text: "text" }]);
});

it("kbChunkTranscript：按长度聚合、保留首行时间戳、脏数据跳过", () => {
  const f = has("kbChunkTranscript");
  const out = f([[0, "一二三四五"], [3.2, "六七"], [9, "八九十"], [15, "十一十二"]], { maxChars: 80 });
  eq(out, [{ ts: 0, heading: "", text: "一二三四五 六七 八九十 十一十二" }]);
  const big = Array.from({ length: 12 }, (_, i) => [i * 5, "字".repeat(20)]);
  const paged = f(big, { maxChars: 80 });
  assert.strictEqual(paged.length, 4);
  eq(paged.map((p) => p.ts), [0, 15, 30, 45]);
  assert.ok(paged.every((p) => p.text.length <= 80 && p.heading === ""));
  eq(f([[0, ""], [NaN, "x"], [2, "有效"]]), [{ ts: 2, heading: "", text: "有效" }]);
  eq(f(null), []);
});

it("kbRankChunks：词频/长度归一排序、整词全中加分、返回带高亮摘要", () => {
  const f = has("kbRankChunks");
  const chunks = [
    { id: "a", title: "长任务架构", heading: "要点", text: "上下文压缩让会话继续。", ts: null, path: "a.md", kind: "note" },
    { id: "b", title: "别的视频", heading: "", text: "上下文压缩 上下文压缩 上下文压缩", ts: 12, path: "b.md", kind: "transcript" },
    { id: "c", title: "无关", heading: "", text: "完全无关的内容", ts: null, path: "c.md", kind: "note" },
  ];
  const r = f(chunks, "上下文压缩", { limit: 5 });
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].id, "b");
  assert.strictEqual(r[0].snippet.text, "上下文压缩 上下文压缩 上下文压缩");
  eq(r[0].snippet.marks, [[0, 5], [6, 11], [12, 17]]);
  assert.strictEqual(r[1].id, "a");
  // 标题命中加权：标题里出现全部词、正文很短不如它
  const r2 = f([
    { id: "body", title: "x", heading: "", text: "黄金 价格 走势" },
    { id: "title", title: "黄金 价格 走势 分析", heading: "", text: "abc" },
  ], "黄金价格走势", { limit: 2 });
  assert.strictEqual(r2[0].id, "title");
  eq(f(chunks, "", {}), []);
  eq(f(chunks, "不存在的词", {}), []);
  eq(f([], "x", {}), []);
  // 只出现部分词也能召回（不会要求全中）
  const r3 = f(chunks, "会话继续", { limit: 5 });
  assert.strictEqual(r3.length, 1);
  assert.strictEqual(r3[0].id, "a");
});

it("kbSnippet / kbFindMarks：长文本截取以命中词为中心、合并重叠高亮", () => {
  const snip = has("kbSnippet");
  const text = "开头".repeat(80) + "关键约定" + "结尾".repeat(80);
  const r = snip(text, ["关键约定"], 60);
  assert.ok(r.text.includes("关键约定"));
  assert.ok(r.text.startsWith("…") && r.text.endsWith("…"));
  assert.strictEqual(r.marks.length, 1);
  assert.strictEqual(r.text.slice(r.marks[0][0], r.marks[0][1]), "关键约定");
  eq(snip("", ["x"]), { text: "", marks: [] });
  eq(has("kbFindMarks")("abcdef", ["abc", "bcd", "ef"]), [[0, 6]]);
  eq(has("kbFindMarks")("hello", ["zz"]), []);
});

it("kbFlattenIndex / kbIndexStats / kbPlatformLabel / kbShortPath / kbFormatStamp", () => {
  const idx = { v: 1, built: 123, docs: {
    "n:a.md": { kind: "note", title: "A", path: "视频/a.md", url: "u", platform: "抖音", author: "作者", chunks: [{ heading: "要点", text: "内容一" }] },
    "t:k": { kind: "transcript", title: "K", path: "", url: "u", platform: "抖音", author: "", chunks: [{ ts: 12, heading: "", text: "内容二" }] },
  } };
  const flat = has("kbFlattenIndex")(idx);
  assert.strictEqual(flat.length, 2);
  assert.strictEqual(flat[0].id, "n:a.md#0");
  assert.strictEqual(flat[0].ts, null);
  assert.strictEqual(flat[1].id, "t:k#0");
  assert.strictEqual(flat[1].ts, 12);
  assert.strictEqual(flat[1].kind, "transcript");
  eq(has("kbIndexStats")(idx), { notes: 1, transcripts: 1, chunks: 2, built: 123 });
  eq(has("kbIndexStats")(null), { notes: 0, transcripts: 0, chunks: 0, built: 0 });
  assert.strictEqual(has("kbPlatformLabel")("bilibili"), "B站");
  assert.strictEqual(has("kbPlatformLabel")("douyin"), "抖音");
  assert.strictEqual(has("kbPlatformLabel")(""), "");
  assert.strictEqual(has("kbShortPath")("a/b/c.md"), "b/c.md");
  assert.strictEqual(has("kbShortPath")("a.md"), "a.md");
  assert.strictEqual(has("kbShortPath")(""), "");
  assert.ok(/^\d\d-\d\d \d\d:\d\d$/.test(has("kbFormatStamp")(Date.now())));
  assert.strictEqual(has("kbFormatStamp")(0), "");
});

/** 假 Obsidian 环境：最小 vault / metadataCache / adapter（只覆盖 kbSyncIndex 用到的接口） */
