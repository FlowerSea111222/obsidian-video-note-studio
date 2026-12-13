// 真行为测试：全部是对函数的实际调用与断言，不再用正则去匹配源码。
// 运行：node tests/behavior.cjs
const assert = require("assert");
const { loadPlugin } = require("./harness.cjs");

const { internals, makeInstance, log } = loadPlugin();
let pass = 0;
const fails = [];
const asyncJobs = [];
function itAsync(name, fn) { asyncJobs.push({ name, fn }); }
function it(name, fn) {
  try { fn(); pass += 1; console.log(`PASS ${name}`); }
  catch (e) { fails.push(`${name} | ${e.message}`); console.log(`FAIL ${name} | ${e.message}`); }
}
// 产物跑在 vm 沙箱里，数组的原型不是本 realm 的，deepStrictEqual 会因为原型不同而误报
function eq(actual, expected, msg) { assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected, msg); }
function has(name) {
  assert.strictEqual(typeof internals[name], "function", `产物里没有暴露 ${name}（检查 __internals 导出）`);
  return internals[name];
}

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

it("链接即笔记：认链接 / 拆属性区 / 合并属性", () => {
  const id = has("douyinIdFromText");
  assert.strictEqual(id("看这个 https://www.douyin.com/video/7714723097256971563 不错"), "7714723097256971563");
  assert.strictEqual(id("https://www.douyin.com/share/video/7714723097256971563?x=1"), "7714723097256971563");
  assert.strictEqual(id("没有链接"), "");

  const split = has("splitNoteFile");
  const a = split("---\ntitle: 甲\n---\n\nhttps://www.douyin.com/video/7714723097256971563\n");
  assert.strictEqual(a.fm, "---\ntitle: 甲\n---");
  assert.strictEqual(a.body.trim(), "https://www.douyin.com/video/7714723097256971563");
  assert.strictEqual(split("只有正文").fm, "");

  const merge = has("mergeNoteFrontmatter");
  const cur = "---\ntitle: 甲\ncreated: 2026-01-01\n---";
  const gen = "---\ndouyin_id: \"7\"\nsource: \"https://www.douyin.com/video/7\"\nauthor: \"乙\"\ntags:\n  - douyin\n  - ai\n---";
  const out = merge(cur, gen);
  assert.ok(out.includes("title: 甲") && out.includes("created: 2026-01-01"), "原属性应保留");
  assert.ok(out.includes('douyin_id: "7"') && out.includes('author: "乙"') && out.includes("  - ai"), "缺的属性应补上");
  assert.strictEqual(merge("", gen), gen);
});

/* ---------------- 笔记自动标签 ---------------- */
it("normalizeTags：去符号、去泛词、去重、封顶", () => {
  const { normalizeTags } = require(require("path").join(__dirname, "..", "src", "lib", "tags.js"));
  assert.deepStrictEqual(normalizeTags("- Obsidian\n- #MCP\n- 视频\n- Obsidian\n- RAG 检索"), ["Obsidian", "MCP", "RAG-检索"]);
  assert.deepStrictEqual(normalizeTags("AA, BB, CC, DD, EE", 3), ["AA", "BB", "CC"]);
  assert.deepStrictEqual(normalizeTags(""), []);
  assert.deepStrictEqual(normalizeTags("笔记"), []);
});

it("platformTag：按 kind 给稳定平台名", () => {
  const { platformTag } = require(require("path").join(__dirname, "..", "src", "lib", "tags.js"));
  assert.strictEqual(platformTag({ kind: "bilibili" }), "B站");
  assert.strictEqual(platformTag({ kind: "douyin" }), "抖音");
  assert.strictEqual(platformTag({ kind: "weixin" }), "公众号");
  assert.strictEqual(platformTag({ kind: "unknown" }), "");
  assert.strictEqual(platformTag(null), "");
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
  eq(detectLink("https://www.bilibili.com/video/BV1xx411c7mD?p=3").page, 3);
  eq(detectLink("https://www.bilibili.com/video/BV1xx411c7mD").page, 1);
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

/* ---------------- ③ 写笔记入口（writeAutoNote）真调用：假 vault 跑一遍 ---------------- */
itAsync("writeAutoNote：重复导入不产生第二个文件；force 原地更新且手写段落保留", async () => {
  const { internals: I, makeInstance, obsidianStub } = require("./harness.cjs").loadPlugin();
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
  const a = await inst.writeAutoNote(link, { title: "测试视频" }, md, {});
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
});

/* 异步用例统一收尾：先跑完 itAsync 队列，再统计总数并决定退出码 */
(async () => {
  for (const job of asyncJobs) {
    try { await job.fn(); pass += 1; console.log(`PASS ${job.name}`); }
    catch (e) { fails.push(`${job.name} | ${e.message}`); console.log(`FAIL ${job.name} | ${e.message}`); }
  }
  console.log(`\n${pass} passed / ${fails.length} failed  （行为测试）`);
  if (fails.length) { console.log("失败项:\n" + fails.join("\n")); process.exit(1); }
})();
