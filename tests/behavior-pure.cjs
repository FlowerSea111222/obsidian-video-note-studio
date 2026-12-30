// 行为测试（一）：纯函数（切节 / 字幕 / 时间 / 链接归一化 / 网抓判定 …）
// 由 tests/behavior.cjs 入口按顺序 require；共享 it/itAsync/eq/has 在 behavior-harness.cjs
const { assert, internals, makeInstance, log, it, eq, has } = require("./behavior-harness.cjs");

/* ---------------- splitSections / splitSummary ---------------- */
it("splitSections 按 ## 切小节并保持顺序", () => {
  const out = has("splitSections")("# 标题\n\n## 要点\n- a\n\n## 概念\n- b\n");
  eq(out.order, ["要点", "概念"]);
  assert.strictEqual(out.map["要点"], "- a");
  assert.strictEqual(out.map["概念"], "- b");
});

it("splitSections 没有小节时 order 为空（调用方要能识别）", () => {
  const out = has("splitSections")("只有一段话，没有井号标题");
  eq(out.order, []);
  assert.strictEqual(out.get("要点"), "");
});

it("splitSections 空小节保留名字、内容为空串", () => {
  const out = has("splitSections")("## 空小节\n\n## 要点\n- a");
  eq(out.order, ["空小节", "要点"]);
  assert.strictEqual(out.map["空小节"], "");
});

it("splitSummary 取概要 / 要点两节", () => {
  const out = has("splitSummary")("## 概要\n一句话\n## 要点\n- x");
  assert.strictEqual(out.overview, "一句话");
  assert.strictEqual(out.points, "- x");
});

it("splitSummary 模型没分节时整段当概要（不丢内容）", () => {
  const out = has("splitSummary")("就是一整段没有标题的话");
  assert.strictEqual(out.overview, "就是一整段没有标题的话");
  assert.strictEqual(out.points, "");
});

/* ---------------- plainPoints ---------------- */
it("plainPoints 去掉行首 [mm:ss] 时间戳", () => {
  const out = has("plainPoints")("- [01:23] 第一点\n- 第二点");
  assert.strictEqual(out, "- 第一点\n- 第二点");
});

it("plainPoints 兼容 1:23｜ 这种没有方括号的写法", () => {
  const out = has("plainPoints")("- 1:23｜带中文竖线\n- [0:05](链接) 带括号");
  assert.strictEqual(out, "- 带中文竖线\n- 带括号");
});

it("plainPoints 普通行原样保留", () => {
  assert.strictEqual(has("plainPoints")("- 没有时间戳的一点"), "- 没有时间戳的一点");
});

/* ---------------- dedupeSubtitleRows ---------------- */
it("dedupeSubtitleRows 丢掉连续重复行与空行", () => {
  const out = has("dedupeSubtitleRows")([[1, "a"], [2, "a"], [3, ""], [4, "b"], [5, "a"]]);
  eq(out, [[1, "a"], [4, "b"], [5, "a"]]);
});

it("dedupeSubtitleRows 保留时间戳为数字", () => {
  const out = has("dedupeSubtitleRows")([["3.5", "x"]]);
  assert.strictEqual(out[0][0], 3.5);
});

/* ---------------- 摘要缓存键 ---------------- */
it("summaryCacheKey：模板不同 → key 不同", () => {
  const inst = makeInstance();
  const k = has("summaryCacheKey");
  const a = k(inst.settings, { title: "t" }, "body", { article: true });
  const b = k(inst.settings, { title: "t" }, "body", { article: false });
  assert.notStrictEqual(a, b);
});

it("summaryCacheKey：关掉深度笔记 → key 不同（不会误用深度笔记的缓存）", () => {
  const k = has("summaryCacheKey");
  const on = makeInstance({ deepNotes: true });
  const off = makeInstance({ deepNotes: false });
  assert.notStrictEqual(
    k(on.settings, { title: "t" }, "body", {}),
    k(off.settings, { title: "t" }, "body", {}),
  );
});

it("summaryCacheKey：正文变一个字 → key 不同", () => {
  const k = has("summaryCacheKey");
  const inst = makeInstance();
  assert.notStrictEqual(
    k(inst.settings, { title: "t" }, "abc", {}),
    k(inst.settings, { title: "t" }, "abd", {}),
  );
});

it("summaryCacheKey：同样输入 → 稳定同一个 key", () => {
  const k = has("summaryCacheKey");
  const inst = makeInstance();
  assert.strictEqual(k(inst.settings, { title: "t" }, "abc", {}), k(inst.settings, { title: "t" }, "abc", {}));
});

/* ---------------- 画面指纹 / 亮字掩码 ---------------- */
it("brightMaskXor：同一帧 → 0", () => {
  const f = has("brightMaskXor");
  const a = Buffer.alloc(100, 60); a[0] = 255;
  assert.ok(f(a, Buffer.from(a)) < 0.05);
});

it("brightMaskXor：亮字位置全变 → 接近 1", () => {
  const f = has("brightMaskXor");
  const a = Buffer.alloc(100, 60); a[0] = 255;
  const b = Buffer.alloc(100, 60); b[50] = 255;
  assert.ok(f(a, b) > 0.5, String(f(a, b)));
});

it("brightMaskXor：长度不一致 / 空 → 当作完全不同", () => {
  const f = has("brightMaskXor");
  assert.strictEqual(f(Buffer.alloc(10, 255), Buffer.alloc(20, 255)), 1);
  assert.strictEqual(f(null, Buffer.alloc(10, 255)), 1);
});

it("frameHash / frameHashDistance：同一画面距离 0，明显变化时变大", () => {
  const hash = has("frameHash");
  const dist = has("frameHashDistance");
  const a = Buffer.alloc(64, 10);
  const b = Buffer.alloc(64, 10);
  for (let i = 0; i < 32; i += 1) b[i] = 250;
  assert.strictEqual(dist(hash(a), hash(a)), 0);
  assert.ok(dist(hash(a), hash(b)) > 20);
});

/* ---------------- 转录质量闸门 ---------------- */
it("transcriptLooksBad：55 秒视频只有 1 段 3 字 → 判坏", () => {
  assert.strictEqual(has("transcriptLooksBad")([[0, "谢谢观看"]], 55), true);
});

it("transcriptLooksBad：正常多段转录 → 不判坏", () => {
  const segs = Array.from({ length: 6 }, (_, i) => [i * 8, "这是一段有实际内容的转录文本，包含观点和结论"]);
  assert.strictEqual(has("transcriptLooksBad")(segs, 55), false);
});

it("transcriptLooksBad：短视频（<30s）不做判定", () => {
  assert.strictEqual(has("transcriptLooksBad")([[0, "短"]], 10), false);
});

/* ---------------- 提问上下文挑选 ---------------- */
it("pickRelevantTranscript：只留命中关键词的行 + 上下文", () => {
  const rows = [[0, "开场白"], [10, "缓存怎么命中"], [20, "缓存失效的几种情况"], [30, "别的"], [40, "结尾"]];
  const out = has("pickRelevantTranscript")(rows, "缓存什么时候失效");
  assert.ok(out.includes("[0:20]"), out);
  assert.ok(!out.includes("[0:40]"), out);
});

it("pickRelevantTranscript：一个词都不命中 → 空串（调用方退回截断）", () => {
  assert.strictEqual(has("pickRelevantTranscript")([[0, "abc"]], "xyz"), "");
});

/* ---------------- 字幕行清洗 ---------------- */
it("cleanSubtitleLine：占位行清成空串，中文间空格去掉", () => {
  const f = has("cleanSubtitleLine");
  assert.strictEqual(f("-"), "");
  assert.strictEqual(f("无字幕"), "");
  assert.strictEqual(f("no subtitles"), "");
  assert.strictEqual(f("文 件 与 链 接"), "文件与链接");
  assert.strictEqual(f(" 用 KV Cache 省显存 "), "用 KV Cache 省显存");
});

/* ---------------- 时间格式化 ---------------- */
it("fmtTime：一小时以内 mm:ss，超过带小时", () => {
  const f = has("fmtTime");
  assert.strictEqual(f(0), "0:00");
  assert.strictEqual(f(75), "1:15");
  assert.strictEqual(f(3725), "1:02:05");
  assert.strictEqual(f(-5), "0:00");
});

/* ---------------- 文件名 ---------------- */
it("slug：去掉文件名非法字符并限量长度", () => {
  const f = has("slug");
  const out = f('a/b\\c:d*e?f"g<h>i|j#k^l');
  assert.ok(!/[/\\:*?"<>|#^]/.test(out), out);
  assert.ok(f("x".repeat(500)).length <= 120);
});

/* ---------------- 诊断日志缓冲 ---------------- */
it("诊断日志：push 进环形缓冲，recent 按顺序返回最新几条", () => {
  assert.ok(log, "产物里没有暴露 __log");
  log.clear();
  assert.strictEqual(log.recent(10).length, 0);
  log.push("warn", "第一条");
  log.push("error", "第二条");
  const rows = log.recent(10);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].msg, "第一条");
  assert.strictEqual(rows[1].level, "error");
  assert.ok(log.dump(10).includes("第二条"));
  log.clear();
});

it("诊断日志：超过容量后丢掉最旧的", () => {
  log.clear();
  for (let i = 0; i < log.CAP + 5; i += 1) log.push("debug", "m" + i);
  const rows = log.recent(log.CAP + 10);
  assert.strictEqual(rows.length, log.CAP);
  assert.strictEqual(rows[rows.length - 1].msg, "m" + (log.CAP + 4));
  log.clear();
});

/* ---------------- 子系统拆分：mixin 挂载是否完整 ---------------- */
it("产物原型上有 asr.js 提供的方法（mixin 挂载成功）", () => {
  const inst = makeInstance();
  for (const m of ["localTranscript", "finishAsrPayload", "ensureAsrWorker", "asrWorkerCall", "ocrSubtitleFrames", "runOcrBatch", "proofreadTranscript", "installOcrDeps", "pythonCandidates", "testBridge"]) {
    assert.strictEqual(typeof inst[m], "function", `原型上缺方法 ${m}`);
  }
});

it("产物原型上有 visual.js 提供的方法", () => {
  const inst = makeInstance();
  for (const m of ["generateVisualNote", "generateSubtitleNote", "extractKeyFrames", "probeBurnedSubtitles", "visualMediaSource", "hasAudioStream"]) {
    assert.strictEqual(typeof inst[m], "function", `原型上缺方法 ${m}`);
  }
});

it("两个 mixin 工厂能独立加载，返回同名方法（拆文件后导出仍然对）", () => {
  const path = require("path");
  // stub 必须能当构造函数用（模块里有 `class X extends toolbox.Foo`）；
  // 纯箭头函数的 Proxy 会在 extends 处炸「不是构造函数」，测的不是产品代码而是 stub 的短板
  const stub = new Proxy(function () { return undefined; }, {
    get: (t, k) => (k === "prototype" ? t.prototype : stub),
  });
  const asrMixin = require(path.join(__dirname, "..", "src", "asr.js"))(stub);
  const visualMixin = require(path.join(__dirname, "..", "src", "visual.js"))(stub);
  assert.strictEqual(typeof asrMixin.localTranscript, "function");
  assert.strictEqual(typeof asrMixin.ensureAsrWorker, "function");
  assert.strictEqual(typeof visualMixin.generateVisualNote, "function");
  assert.strictEqual(typeof visualMixin.extractKeyFrames, "function");
});

it("拆分后 main.js 不再自己定义这些方法（避免同名两份）", () => {
  const fs = require("fs");
  const path = require("path");
  const main = fs.readFileSync(path.join(__dirname, "..", "src", "main.js"), "utf8");
  for (const m of ["localTranscript", "generateVisualNote", "extractKeyFrames", "ensureAsrWorker"]) {
    const re = new RegExp("^  (async )?" + m + "\\(", "m");
    assert.strictEqual(re.test(main), false, `main.js 里不该再有 ${m}`);
  }
});

it("抽帧策略：短视频选批量，长视频选逐帧（成本模型不同）", () => {
  const path = require("path");
  const { estimateFrameStrategy } = require(path.join(__dirname, "..", "src", "lib", "frames.js"));
  // 133 秒、60 帧：批量估算约 6.7s，逐帧约 20s → 选批量
  const short = estimateFrameStrategy(133, 60, 2.23);
  assert.strictEqual(short.useBatch, true, JSON.stringify(short));
  // 60 分钟、60 帧：批量约 180s，逐帧约 20s → 选逐帧
  const long = estimateFrameStrategy(3600, 60, 60);
  assert.strictEqual(long.useBatch, false, JSON.stringify(long));
  assert.ok(long.estBatchMs > long.estSeekMs);
  // 时长未知：不能瞎猜批量（会顺序解码整段），退回逐帧
  const unknown = estimateFrameStrategy(0, 60, 2);
  assert.strictEqual(unknown.useBatch, false);
  // 帧数很少且视频长 → 逐帧更划算
  assert.strictEqual(estimateFrameStrategy(600, 5, 120).useBatch, false);
});


/* ---------------- 1.8.2 笔记长度 / 温度 ---------------- */
it("noteMaxTokens：默认 6000，三档映射正确，非法值回默认", () => {
  const f = has("noteMaxTokens");
  assert.strictEqual(f({}), 6000);
  assert.strictEqual(f({ noteLen: "short" }), 2500);
  assert.strictEqual(f({ noteLen: "standard" }), 6000);
  assert.strictEqual(f({ noteLen: "deep" }), 9000);
  assert.strictEqual(f({ noteLen: "垃圾值" }), 6000);
  assert.strictEqual(f(null), 6000);
});

it("noteTemperature：默认 0.25，越界钳到 0/1", () => {
  const f = has("noteTemperature");
  assert.strictEqual(f({}), 0.25);
  assert.strictEqual(f({ noteTemp: 0.7 }), 0.7);
  assert.strictEqual(f({ noteTemp: 2 }), 1);
  assert.strictEqual(f({ noteTemp: -1 }), 0);
  assert.strictEqual(f({ noteTemp: "abc" }), 0.25);
});

/* ---------------- 1.8.3 材料预算 budgetMaterial ---------------- */
it("budgetMaterial：没超预算时原样返回", () => {
  const f = has("budgetMaterial");
  assert.strictEqual(f("abc", 26000).text, "abc");
  assert.strictEqual(f("abc", 26000).trimmed, false);
});

it("budgetMaterial：超预算时保头保尾、中段抽样并写省略标记", () => {
  const f = has("budgetMaterial");
  const head = "H".repeat(3000), tail = "T".repeat(3000);
  const mid = Array.from({ length: 400 }, (_, i) => `第${i}段：${"中点内容。".repeat(20)}`).join("\n\n");
  const t = head + "\n\n" + mid + "\n\n" + tail;
  const r = f(t, 26000);
  assert.strictEqual(r.trimmed, true);
  assert.ok(r.text.includes("［已省略约"), "缺省略标记");
  assert.ok(r.text.length <= 26000 + 200, `裁剪后仍过长：${r.text.length}`);
  assert.ok(r.text.startsWith(head), "开头没保住");
  assert.ok(r.text.endsWith(tail), "结尾没保住");
  assert.ok(r.omitted > 1000, `省略字数太少：${r.omitted}`);
});

/* ---------------- 1.8.5 按结构选段 ---------------- */
function structuredFixture() {
  const out = [];
  const filler = (i) => `第${i}段：这是一段没有信息量的口播内容，把话说圆，重复来重复去，听上去像在说点什么其实什么也没说。`;
  for (let i = 0; i < 300; i++) {
    out.push(filler(i));
    if (i % 30 === 0) out.push(`## 小节 ${i / 30 + 1}：关键结论`);
    if (i % 25 === 0) out.push(`【02:${String(i % 60).padStart(2, "0")}】所以这里的关键是提高转化率，数据显示能到 37%。`);
    if (i % 41 === 0) out.push("点赞关注不迷路，转发给需要的朋友。");
  }
  // 同一条口水段落重复 10 次：去重要求只保留一次
  for (let k = 0; k < 10; k++) out.push("重复段：如果你觉得有用，记得一键三连支持一下。");
  return out.join("\n\n");
}

it("选段：有标题/时间戳时走 structure，标题与时间戳块被保留", () => {
  const f = has("budgetMaterial");
  const t = structuredFixture();
  const r = f(t, 8000);
  assert.strictEqual(r.strategy, "structure", `策略不是 structure：${r.strategy}`);
  assert.ok(/## 小节 1/.test(r.text), "标题块丢了");
  assert.ok(/\[02:00\]|【02:00】/.test(r.text) || /02:0\d/.test(r.text), "时间戳块丢了");
  assert.ok(r.text.includes("［已省略约"), "缺省略标记");
  assert.ok(r.text.length <= 8000 + 300, `输出过长：${r.text.length}`);
  assert.ok(r.kept > 0 && r.kept < r.total, `保留块数不合理：${r.kept}/${r.total}`);
});

it("选段：保留块按原文顺序出现（缺口处插省略标记）", () => {
  const f = has("budgetMaterial");
  const t = structuredFixture();
  const r = f(t, 8000);
  const iHead = r.text.indexOf("## 小节 1");
  const iLate = r.text.indexOf("## 小节 10");
  assert.ok(iHead >= 0 && iLate >= 0, "两处标题都要在");
  assert.ok(iHead < iLate, "顺序被打乱了");
});

it("选段：重复的口水段落只留一次", () => {
  const f = has("budgetMaterial");
  const t = structuredFixture();
  const r = f(t, 12000);
  const n = (r.text.match(/一键三连支持一下/g) || []).length;
  assert.ok(n <= 1, `重复段出现了 ${n} 次`);
});

it("选段：纯长文没有结构时退回 uniform，短材料完全不裁", () => {
  const f = has("budgetMaterial");
  const plain = Array.from({ length: 300 }, (_, i) => `第${i}段：${"普通内容。".repeat(15)}`).join("\n\n");
  assert.strictEqual(f(plain, 8000).strategy, "uniform");
  assert.strictEqual(f("短材料".repeat(10), 8000).strategy, "none");
});

it("materialBlocks：标题行单独成块，正文按空行切段", () => {
  const mb = has("materialBlocks");
  const blocks = mb("## 标题\n\n正文一\n\n正文二\n\n- 列表项");
  assert.strictEqual(blocks[0].kind, "head");
  assert.ok(blocks.length >= 3, `块数太少：${blocks.length}`);
});

it("budgetMaterial：非法预算回落到 26000，超小预算抬到 4000", () => {
  const f = has("budgetMaterial");
  const big = "x".repeat(30000);
  for (const bad of [0, -5, "abc", null, undefined]) assert.ok(f(big, bad).text.length <= 26200, `预算 ${String(bad)} 没回落`);
  assert.ok(f(big, 10).text.length >= 3900, "预算 10 把材料裁没了");
});

it("术语表纠错：只替换同长度近似写法，短词不误伤", () => {
  const f = has("fitGlossary");
  assert.strictEqual(f("我用 Cluade 和 Olama 做本地部署", "Claude、Ollama"), "我用 Claude 和 Ollama 做本地部署");
  assert.strictEqual(f("Claude 很好用", "Claude"), "Claude 很好用");
  assert.strictEqual(f("我们走吧", "你们"), "我们走吧");
  assert.strictEqual(f("保持原样", ""), "保持原样");
});


/* ---------------- 笔记自动标签 ---------------- */
it("normalizeTags：去符号、去泛词、去重、封顶", () => {
  const { normalizeTags } = require(require("path").join(__dirname, "..", "src", "lib", "tags.js"));
  assert.deepStrictEqual(normalizeTags("- Obsidian\n- #MCP\n- 视频\n- Obsidian\n- RAG 检索"), ["Obsidian", "MCP", "RAG-检索"]);
  assert.deepStrictEqual(normalizeTags("AA, BB, CC, DD, EE", 3), ["AA", "BB", "CC"]);
  assert.deepStrictEqual(normalizeTags(""), []);
  assert.deepStrictEqual(normalizeTags("笔记"), []);
});

it("noticeHead：短提示原样，长提示取第一句", () => {
  const noticeHead = has("noticeHead");
  eq(noticeHead("下载完成"), { head: "下载完成", rest: "" });
  const long = "下载失败：目标文件被另一个程序占用，请先关闭正在使用它的播放器或同步软件，然后回到这里重新点击开始按钮重试。错误码 EACCES。";
  const r = noticeHead(long);
  assert.strictEqual(r.head, "下载失败：目标文件被另一个程序占用，请先关闭正在使用它的播放器或同步软件，然后回到这里重新点击开始按钮重试");
  assert.strictEqual(r.rest, long);
  // 没有标点也要有上限
  const noPunct = "字".repeat(200);
  assert.ok(noticeHead(noPunct).head.length <= 58);
  eq(noticeHead(null), { head: "", rest: "" });
});

it("isOcrImageName：只认图片扩展名", () => {
  const isOcrImageName = has("isOcrImageName");
  for (const n of ["a.png", "B.JPG", "c.jpeg", "d.webp", "e.gif", "f.bmp"]) assert.strictEqual(isOcrImageName(n), true, n);
  for (const n of ["note.md", "video.mp4", "a.png.txt", "", null]) assert.strictEqual(isOcrImageName(n), false, String(n));
});

it("favCapHint：只有页面兜底且没取全才提示", () => {
  const favCapHint = has("favCapHint");
  assert.strictEqual(favCapHint(true, "tap", 120, 60), "（页面兜底只拿到 60 条，可能不全；点「加载更多」可再试）");
  assert.strictEqual(favCapHint(true, "api", 120, 60), "");
  assert.strictEqual(favCapHint(true, "tap", 60, 60), "");
  assert.strictEqual(favCapHint(false, "tap", 120, 0), "");
  assert.strictEqual(favCapHint(true, "tap", 0, 0), "");
});

/* ---------------- ① B站分集：链接归一化 / 缓存键 / 标题 ---------------- */
it("canonicalUrl：p=1 与没有 p 归一成同一个键，p=2 保留", () => {
  const canonicalUrl = has("canonicalUrl");
  const a = canonicalUrl("https://www.bilibili.com/video/BV1abc123?p=1&spm_id_from=333.999");
  const b = canonicalUrl("https://www.bilibili.com/video/BV1abc123");
  assert.strictEqual(a, b, `p=1 没被归一化：${a} vs ${b}`);
  const p2 = canonicalUrl("https://www.bilibili.com/video/BV1abc123?p=2&t=30");
  assert.ok(/[?&]p=2/.test(p2), `p=2 丢了：${p2}`);
  assert.ok(p2 !== b, "第 2 集与第 1 集必须是两个键");
  assert.ok(!/[?&]t=/.test(p2), "t 参数应被丢掉");
});

it("detectLink：B站链接解析出 page", () => {
  const detectLink = has("detectLink");
  eq(detectLink("/Users/test/课程 2-1.mp4").kind, "file");
  eq(detectLink("file:///Users/test/2-1.mp4").kind, "file");
  eq(detectLink("https://example.com/2-1.mp4").kind, "direct");
  eq(detectLink("https://www.bilibili.com/video/BV1xx411c7mD?p=3").page, 3);
  eq(detectLink("https://www.bilibili.com/video/BV1xx411c7mD").page, 1);
  eq(detectLink("https://www.tiktok.com/@someone/video/7312345678901234567").kind, "tiktok");
  eq(detectLink("https://www.tiktok.com/@someone/video/7312345678901234567").id, "7312345678901234567");
  eq(detectLink("https://vm.tiktok.com/ZMabc123/").kind, "short");
});

/* ---------------- 网页抓取：UA / 登录墙判定 / 本地可打开类型（从 run.cjs 源码正则迁来） ---------------- */
it("BROWSER_UA：用桌面 Chrome 的 UA，不自报 Obsidian", () => {
  const ua = internals.BROWSER_UA;
  assert.strictEqual(typeof ua, "string", "__internals 缺 BROWSER_UA");
  assert.ok(/^Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64\)/.test(ua), ua);
  assert.ok(/Chrome\/\d+/.test(ua), ua);
  assert.ok(!/Obsidian/i.test(ua), ua);
});

it("looksLikeLoginWall：空响应 / 过短页面 / 登录提示页判为墙，正常长文不判", () => {
  const f = has("looksLikeLoginWall");
  assert.strictEqual(f(""), true);
  assert.strictEqual(f("   "), true);
  assert.strictEqual(f("<html><body><p>短内容</p></body></html>"), true);
  assert.strictEqual(f("<html><body><p>请登录后查看全文</p></body></html>"), true);
  const longArticle = "<article><p>" + "这是一段正常的技术文章正文，讲述如何配置本地转录与笔记生成流程。".repeat(20) + "</p></article>";
  assert.strictEqual(f(longArticle), false);
  const wallWithLongPage = "<html><body><p>" + "页面其余装饰性内容。".repeat(120) + "</p><div>登录后查看全文</div></body></html>";
  assert.strictEqual(f(wallWithLongPage), true);
});

it("LOCAL_OPEN_EXT：本地打开同时支持视频音频与文档，不含可执行文件", () => {
  const ext = internals.LOCAL_OPEN_EXT;
  assert.ok(Array.isArray(ext), "__internals 缺 LOCAL_OPEN_EXT");
  for (const e of ["mp4", "mp3", "md", "pdf", "epub", "docx"]) assert.ok(ext.includes(e), "缺 " + e);
  for (const e of ["exe", "bat", "js"]) assert.ok(!ext.includes(e), "不该含 " + e);
});

it("linkCacheKey：第 1 集沿用旧键，第 2 集起带 -p{n}", () => {
  const linkCacheKey = has("linkCacheKey");
  assert.strictEqual(linkCacheKey({ kind: "bilibili", id: "BV1xx411c7mD", page: 1 }), "BV1xx411c7mD");
  assert.strictEqual(linkCacheKey({ kind: "bilibili", id: "BV1xx411c7mD", page: 2 }), "BV1xx411c7mD-p2");
  assert.strictEqual(linkCacheKey({ kind: "bilibili", id: "BV1xx411c7mD", page: 12 }), "BV1xx411c7mD-p12");
  // 非 B站不受分集影响
  assert.strictEqual(linkCacheKey({ kind: "douyin", id: "7713097583358496019", page: 5 }), "7713097583358496019");
  // 超长 id 截断后仍然互不相同
  const longId = "x".repeat(120);
  assert.ok(linkCacheKey({ kind: "bilibili", id: longId, page: 2 }).endsWith("-p2"));
});

it("subtitleFileName：字幕文件名与缓存键一一对应（分集隔离）", () => {
  const subtitleFileName = has("subtitleFileName");
  assert.strictEqual(subtitleFileName({ kind: "bilibili", id: "BV1a", page: 1 }), "BV1a.vtt");
  assert.strictEqual(subtitleFileName({ kind: "bilibili", id: "BV1a", page: 4 }), "BV1a-p4.vtt");
});

it("pageScopedTitle：第 2 集起标题带 P{n}", () => {
  const pageScopedTitle = has("pageScopedTitle");
  assert.strictEqual(pageScopedTitle("线性代数", 1), "线性代数");
  assert.strictEqual(pageScopedTitle("线性代数", 3), "线性代数 P3");
  assert.strictEqual(pageScopedTitle("  ", 2), " P2");
  assert.strictEqual(pageScopedTitle("课", 0), "课");
});
