// 冒烟：不启动 Obsidian，但把「接线」全部跑一遍。
// 目的：像 1.9.4 那种「整块功能在运行时才炸」（vnsNotice 没注入、pdfjs.pack 找不到、mixin 没挂上）
// 在 npm test 里就能红灯，而不是等用户点开才发现。
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const { loadPlugin } = require("./harness.cjs");

let pass = 0;
const fails = [];
const ok = (name, cond, extra) => {
  if (cond) { pass += 1; console.log("PASS " + name); }
  else { fails.push(name + (extra ? " | " + extra : "")); console.log("FAIL " + name + (extra ? " | " + extra : "")); }
};

const { Plugin, internals } = loadPlugin();

/* ---------- 1. 产物能加载，关键 API 在原型上 ---------- */
ok("插件类可加载（module.exports 是构造函数）", typeof Plugin === "function");
const protoNames = new Set(Object.getOwnPropertyNames(Plugin.prototype));
const mustHave = [
  "importLink", "writeAutoNote", "buildNote", "buildFavNote", "makeCanvas",
  "resolveBiliStream", "biliPageList", "biliFavNote", "importFavItem", "localTranscript",
  "generateVisualNote", "generateSubtitleNote", "distillBook", "ocrImage", "ensurePdfjsFiles",
  "loadPdfjs", "loadPdfViewer", "ensureMediaProxy", "collectEnvStatus", "panelKey",
  "subtitleVttPath", "backupNote", "coverUrlFor", "pluginAbsDir",
];
const missing = mustHave.filter((n) => !protoNames.has(n));
ok("关键方法都在原型上（" + mustHave.length + " 个）", missing.length === 0, missing.join(","));

const mixins = {
  "asr.js": ["localTranscript", "checkAsrDeps", "installAsrDeps", "ensureAsrWorker"],
  "visual.js": ["generateVisualNote", "generateSubtitleNote", "saveFrameImage", "runOcrBatch"],
  "douyin-page.js": ["ensureMediaProxy", "captureDouyinMedia", "probeDouyinCookies"],
};
for (const [file, names] of Object.entries(mixins)) {
  const lost = names.filter((n) => typeof Plugin.prototype[n] !== "function");
  ok("mixin 已挂上：" + file + "（" + names.length + " 个方法）", lost.length === 0, lost.join(","));
}

/* ---------- 2. SUBSYS_TOOLS 注入的每个名字都真的存在 ---------- */
const src = fs.readFileSync(path.join(ROOT, "src", "main.js"), "utf8");
const block = src.slice(src.indexOf("const SUBSYS_TOOLS = {"));
const blockText = block.slice(0, block.indexOf("};") + 2);
const toolNames = blockText
  .replace(/^const SUBSYS_TOOLS = \{/, "")
  .replace(/\};?\s*$/, "")
  .split(/\r?\n/)
  .map((l) => l.replace(/\/\/.*$/, ""))
  .join(",")
  .split(",")
  .map((x) => x.trim())
  .filter((x) => /^[A-Za-z_$][\w$]*$/.test(x));
ok("SUBSYS_TOOLS 至少注入了 20 个名字", toolNames.length >= 20, String(toolNames.length));

/* ---------- 3. 纯函数可用（接线没被拆断） ---------- */
const pureChecks = [
  ["canonicalUrl", () => internals.canonicalUrl("https://www.bilibili.com/video/BV1a?p=1&t=3") === "https://www.bilibili.com/video/BV1a"],
  ["detectLink", () => internals.detectLink("https://www.bilibili.com/video/BV1xx411c7mD?p=3").page === 3],
  ["linkCacheKey", () => internals.linkCacheKey({ kind: "bilibili", id: "BV1a", page: 2 }) === "BV1a-p2"],
  ["mergeAutoRegion", () => internals.mergeAutoRegion("---\ntitle: x\n---\n\n手写\n", internals.wrapAutoBlock("A")).mode === "insert"],
  ["mergeCanvas", () => internals.mergeCanvas({ nodes: [{ id: "user-1", x: 10 }] }, [{ id: "vns-auto-1", x: 0 }], []).nodes.length === 2],
  ["favCountLabel", () => internals.favCountLabel(3, 2) === "3 条"],
  ["asrErrorText", () => internals.asrErrorText("[asr] log\n[error] 下载失败: 403") === "下载失败: 403"],
  ["epubChapterTitle", () => internals.epubChapterTitle("<h1>第一章</h1>") === "第一章"],
  ["wrapAutoBlock", () => internals.wrapAutoBlock("x").indexOf("vns:auto:end") > 0],
];
for (const [name, fn] of pureChecks) {
  let good = false;
  let err = "";
  try { good = !!fn(); } catch (e) { err = String(e.message || e); }
  ok("纯函数接线：" + name, good, err);
}

/* ---------- 4. PDF 引擎包完整（1.9.3 起引擎外置，缺文件会让 PDF 阅读器全废） ---------- */
const packPath = path.join(ROOT, "pdfjs.pack");
ok("pdfjs.pack 存在", fs.existsSync(packPath));
try {
  const b64 = fs.readFileSync(packPath, "utf8").trim();
  const tar = zlib.gunzipSync(Buffer.from(b64, "base64"));
  const names = [];
  let off = 0;
  while (off + 512 <= tar.length) {
    const header = tar.subarray(off, off + 512);
    let zero = true;
    for (let i = 0; i < 512; i += 1) { if (header[i] !== 0) { zero = false; break; } }
    if (zero) break;
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
    const size = parseInt(header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim() || "0", 8) || 0;
    if (name && name.indexOf("..") < 0) names.push(name);
    off += 512 + Math.ceil(size / 512) * 512;
  }
  ok("pdfjs.pack 能解出 ≥200 个文件", names.length >= 200, String(names.length));
  for (const need of ["pdf.min.mjs", "pdf.worker.min.mjs", "pdf_viewer.css", "pdf_viewer.mjs"]) {
    ok("pdfjs.pack 含 " + need, names.some((n) => n.replace(/^\.\//, "") === need || n.endsWith("/" + need)));
  }
  ok("pdfjs.pack 里脚本不会出 zip slip", names.every((n) => !n.startsWith("/") && !n.split("/").includes("..")));
} catch (e) {
  ok("pdfjs.pack 可解包（gzip+tar）", false, String(e.message || e).slice(0, 120));
}

/* ---------- 4.5 行为测试规模守卫：防止「只加契约、不加行为」回退 ---------- */
{
  // 行为用例已按领域拆到 behavior*.cjs（入口 behavior.cjs 只 require），计数把同组文件都算上
  const behaviorFiles = fs.readdirSync(path.join(ROOT, "tests")).filter((f) => /^behavior[\w-]*\.cjs$/.test(f) && f !== "behavior-harness.cjs");
  const behaviorSrc = behaviorFiles.map((f) => fs.readFileSync(path.join(ROOT, "tests", f), "utf8")).join("\n");
  const behaviorCount = (behaviorSrc.match(/^it(?:Async)?\(/gm) || []).length;
  const contractSrc = fs.readFileSync(path.join(ROOT, "tests", "run.cjs"), "utf8");
  const contractCount = (contractSrc.match(/^\s{2,4}ok\(/gm) || []).length;
  ok(`行为测试不少于 95 条（当前 ${behaviorCount}；契约 ${contractCount}）`, behaviorCount >= 95, String(behaviorCount));
}

/* ---------- 4.6 纯源码字符串断言预算：防止契约又退回只测字符串 ---------- */
{
  const runSrc = fs.readFileSync(path.join(ROOT, "tests", "run.cjs"), "utf8");
  const idx = [];
  for (const m of runSrc.matchAll(/^\s{2,4}ok\(/gm)) idx.push(m.index);
  const blocks = idx.map((start, i) => runSrc.slice(start, i + 1 < idx.length ? idx[i + 1] : runSrc.length));
  const pureSourceOnly = blocks.filter((b) => {
    const executes = /new Function|await |require\(|sliceMethod\(|sliceFn\(|parseVttNew|\.length ===|=== \d/.test(b);
    return !executes && /\.test\(src(All)?\)/.test(b);
  });
  // 2026-12-14 实测基线 158 条（多为 wiring / UI 文案 / 不可运行时断言的结构约束）。
  // 这个上限是「只许变少」的棘轮：每轮把能真跑的迁到 behavior.cjs 之后，把这里再下调。
  ok(`纯源码字符串断言不超过 160 条（当前 ${pureSourceOnly.length}）`, pureSourceOnly.length <= 160, String(pureSourceOnly.length));
}
/* ---------- 5. 行为测试依赖的导出没被删 ---------- */
for (const key of ["splitSections", "splitSummary", "parseVtt", "canonicalUrl", "detectLink", "linkCacheKey", "favCountLabel", "asrErrorText", "epubChapterTitle"]) {
  ok("__internals 导出 " + key, typeof internals[key] === "function" || typeof internals[key] === "string");
}

console.log(`\n${pass} passed / ${fails.length} failed  （冒烟）`);
if (fails.length) {
  console.log("失败项:\n" + fails.join("\n"));
  process.exit(1);
}
