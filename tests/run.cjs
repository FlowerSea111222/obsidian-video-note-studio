// Video Note Studio —— 离线契约测试（不启动 Obsidian）
// 运行: node tests/run.cjs
//
// 【断言分类】每条断言的标题都以标签开头，共六类：
//   [契约·产物]  检查构建产物 main.js（是否单文件、是否含内嵌脚本…）
//   [契约·发布]  manifest / package.json / versions.json / README 版本一致性
//   [契约·桥接]  asr_bridge.py 的能力（--serve / --ocr / VAD…）
//   [契约·样式]  styles.css 与 lint:ui 规则
//   [契约·结构]  源码里必须存在的形状（函数名、调用点、设置项…）
//   [行为·已覆盖] 这条检查的目标函数在 tests/behavior.cjs 里已用真调用覆盖，属于重复，可逐步删除
//
// 【新测试往哪写】新增「行为」测试请进 tests/behavior.cjs（真调函数断言结果），
// 不要再往本文件加源码正则——正则只适合契约，不适合验证行为。
const fs = require("fs");
const readFileSync = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const os = require("os");
const path = require("path");
const http = require("http");

const ROOT = path.resolve(__dirname, "..");
const SRC_PATH = path.join(ROOT, "src", "main.js");
const ART_PATH = path.join(ROOT, "main.js");
// 1.5.2：函数抽取也要覆盖 src/modules/*.js（模板常量与迁移函数已移出 main.js）
const src = (() => {
  const root = "src/main.js";
  let mods = [];
  try { mods = fs.readdirSync("src/modules").filter((f) => f.endsWith(".js")).sort().map((f) => "src/modules/" + f); } catch (e) { mods = []; }
  // 抽到 src/*.js 的 mixin（播放器/媒体代理/抖音页面）也要算进「源码」，否则内容断言会因为搬家误报
  const extras = ["src/douyin-page.js"].filter((f) => fs.existsSync(f));
  return fs.readFileSync(root, "utf8").replace(/\r\n/g, "\n") + "\n" +
    mods.map((f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n")).join("\n") +
    "\n" + extras.map((f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n")).join("\n");
})();
const artifact = fs.readFileSync(ART_PATH, "utf8"); // 产物：做分发检查
const pySrc = fs.readFileSync(path.join(ROOT, "asr_bridge.py"), "utf8").replace(/\r\n/g, "\n"); // 桥接层源码
// 全部源码拼一起：方法被抽到 src/asr.js 之类的文件后，「内容断言」不该因为搬家而失败
// 1.5.2：源码拆到 src/modules/*.js 后，契约测试要按同样的顺序把它们一起读进来
const MOD_FILES = (() => {
  try { return require("node:fs").readdirSync("src/modules").filter((f) => f.endsWith(".js")).sort().map((f) => "src/modules/" + f); }
  catch (e) { return []; }
})();
const SRC_FILES = MOD_FILES.concat(["src/main.js", "src/douyin-page.js", "src/asr.js", "src/visual.js", "src/log.js", "src/lib/text.js"]);
const srcAll = SRC_FILES
  .filter((f) => fs.existsSync(path.join(ROOT, f)))
  .map((f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n"))
  .join("\n");
// 队列纯函数库：队列间隔常量实际定义在这里，不在 main.js 里
const libQueue = (() => {
  try { return fs.readFileSync(path.join(ROOT, "src/lib/queue.js"), "utf8").replace(/\r\n/g, "\n"); } catch (e) { return ""; }
})();

/** 读 prompts 生成的数据模块：{ "deep-video": "…", … } */
function promptData() {
  const code = fs.readFileSync(path.join(ROOT, "src/modules/05-prompts-data.js"), "utf8");
  return new Function(`${code}\nreturn PROMPT_DATA;`)();
}

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, extra) {
  if (cond) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; failures.push(name + (extra ? ` | ${extra}` : "")); console.log(`FAIL ${name}${extra ? " | " + extra : ""}`); }
}

/* ---------------- A. 分发包独立性 ---------------- */
{
  const relative = artifact.match(/require\s*\(\s*["']\.{1,2}\//g) || [];
  ok("[契约·结构] A1 产物无相对路径 require（源码模块已被打进单文件）", relative.length === 0, `count=${relative.length}`);
  // 源码现在可以 require("./log.js") 这类同目录模块：build.mjs 会把它们 bundle 进产物。
  // 这里改为“相对 require 必须真的存在”，防止写错路径后只在加载时才炸。
  const relIds = [...new Set([...src.matchAll(/require\s*\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g)].map((m) => m[1]))];
  const missingRel = relIds.filter((id) => !fs.existsSync(path.join(ROOT, "src", id)));
  ok("[契约·结构] A1b 源码里的相对 require 都能找到文件", missingRel.length === 0, missingRel.join(","));

  const allowed = new Set(["obsidian", "electron", "fs", "path", "os", "child_process", "zlib", "https", "http", "crypto", "url", "util", "stream"]);
  const idsOf = (text) => [...new Set([...text.matchAll(/require\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]))];
  const badArt = idsOf(artifact).filter((id) => !allowed.has(id));
  const badSrc = idsOf(src).filter((id) => !allowed.has(id) && !id.startsWith("."));
  ok("[契约·结构] A2 产物只依赖 obsidian/electron 与内置模块", badArt.length === 0, badArt.join(","));
  ok("[契约·结构] A2b 源码的外部依赖同样在白名单内", badSrc.length === 0, badSrc.join(","));

  const b64 = src.match(/const ASR_BRIDGE_B64 = "([A-Za-z0-9+/=]+)"/);
  const py = b64 ? Buffer.from(b64[1], "base64").toString("utf8") : "";
  ok("[契约·桥接] A3 内嵌 asr_bridge.py 可解码且是 python 脚本", /^#!.*python3/.test(py) && py.length > 8000, `len=${py.length}`);
  ok("[契约·产物] A3b 产物里保留了内嵌脚本内容", !!(b64 && artifact.includes(b64[1].slice(0, 60))));

  const b64Art = artifact.match(/="?([A-Za-z0-9+/=]{60})/);
  ok("[契约·产物] A4 内联二维码库仍在产物中", artifact.indexOf("xMinYMin meet") >= 0 || !!b64Art);
  const removed = ["biliEmbedUrl", "hidePlayerMsg", "openNote", "loadFolderViaDom", "ensureFavBinary", "leaveDouyinFolder", "resolveLink", "localModelReady"];
  const stillDefined = removed.filter((n) => new RegExp(`^(function ${n}\\(|  (?:async )?${n}\\()`, "m").test(srcAll));
  ok("[契约·结构] A5 已删除的死代码不再定义", stillDefined.length === 0, stillDefined.join(","));

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  ok("[契约·发布] A6 manifest 版本号格式合法", /^\d+\.\d+\.\d+$/.test(manifest.version), manifest.version);
  ok("[契约·发布] A7 manifest 只声明入口文件", manifest.id === "video-note-studio" && manifest.isDesktopOnly === true);

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  ok("[契约·发布] A8 package.json 版本与 manifest 一致", pkg.version === manifest.version, pkg.version + " vs " + manifest.version);
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  const logTop = /### (\d+\.\d+\.\d+)/.exec(readme);
  ok("[契约·发布] A8b README 更新日志顶部版本与 manifest 一致", !!logTop && logTop[1] === manifest.version, logTop ? logTop[1] : "none");
  ok("[契约·产物] A9 产物带构建横幅且体积在预期内（< 4 MB，含内嵌 PDF 阅读器）", artifact.startsWith("/* Video Note Studio") && artifact.length < 4 * 1024 * 1024, String(artifact.length));
  ok("[契约·产物] A10 产物仍是 CommonJS 导出插件类", /module\.exports\s*=/.test(artifact) && artifact.indexOf("registerObsidianProtocolHandler") >= 0);
}

/* ---------------- 抽取工具 ---------------- */
function sliceMethod(name) {
  const re = new RegExp(`^  (?:async )?${name}\\(`, "m");
  const m = re.exec(src);
  if (!m) return "";
  const i = src.indexOf("{", m.index);
  let d = 0;
  for (let j = i; j < src.length; j += 1) {
    if (src[j] === "{") d += 1;
    else if (src[j] === "}") { d -= 1; if (!d) return src.slice(m.index, j + 1); }
  }
  return "";
}
function sliceFn(name) {
  const re = new RegExp(`^function ${name}\\(`, "m");
  const m = re.exec(src);
  if (!m) return "";
  const i = src.indexOf("{", m.index);
  let d = 0;
  for (let j = i; j < src.length; j += 1) {
    if (src[j] === "{") d += 1;
    else if (src[j] === "}") { d -= 1; if (!d) return src.slice(m.index, j + 1); }
  }
  return "";
}

const decodeEntSrc = sliceFn("decodeEnt");
const vttConsts = (src.match(/^const VTT_[A-Z]+ = .*;$/gm) || []).join("\n");

/* ---------------- B. parseVtt 与旧实现等价 ---------------- */
const parseVttNew = new Function(`${decodeEntSrc}\n${vttConsts}\n${sliceFn("parseVtt")}\nreturn parseVtt;`)();

function parseVttRef(text) {
  const out = [];
  let t = 0;
  let lastLine = "";
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.includes("-->")) {
      const m = line.match(/(\d+):(\d+):(\d+)[.,](\d+)/);
      if (m) t = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
      continue;
    }
    if (!line || /^\d+$/.test(line) || /^(WEBVTT|NOTE|Kind:|Language:)/.test(line)) continue;
    const clean = decodeEntFn(line.replace(/<[^>]+>/g, "")).trim();
    if (!clean || clean === lastLine) continue;
    lastLine = clean;
    out.push([t, clean]);
  }
  return out;
}
const decodeEntFn = new Function(`${decodeEntSrc}\nreturn decodeEnt;`)();

const fixtures = {
  basic: ["WEBVTT", "", "1", "00:00:01.000 --> 00:00:03.000", "<c.color>你好 &amp; 世界</c>", "", "2", "00:01:02.500 --> 00:01:04.000", "重复行", "", "3", "00:01:05.000 --> 00:01:06.000", "重复行", ""].join("\n"),
  crlf: "WEBVTT\r\n\r\n1\r\n00:00:02.100 --> 00:00:03.000\r\n第一句\r\n",
  meta: ["WEBVTT", "Kind: captions", "Language: zh", "", "NOTE 注释行", "1", "01:02:03.004 --> 01:02:05.000", "&#39;引号&#39; 与 &nbsp;空格"].join("\n"),
  tags: ["WEBVTT", "", "1", "00:00:00.000 --> 00:00:01.000", "<v 小明>带说话人标签</v>", "", "2", "00:00:01.000 --> 00:00:02.000", "无标签 &lt;纯文本&gt;"].join("\n"),
  empty: "",
};
for (const [k, v] of Object.entries(fixtures)) {
  const a = JSON.stringify(parseVttNew(v));
  const b = JSON.stringify(parseVttRef(v));
  ok(`B parseVtt 与旧实现一致 (${k})`, a === b, a === b ? "" : `new=${a.slice(0, 120)} ref=${b.slice(0, 120)}`);
}
{
  const r = parseVttNew(fixtures.meta);
  ok("[契约·结构] B 时间戳 01:02:03.004 解析正确", Math.abs(r[0][0] - 3723.004) < 0.002, String(r[0][0]));
  // B 的实体解码/去重与空输入已由 tests/behavior.cjs 的 parseVtt 真调用覆盖
}

/* ---------------- C. 时间戳文本解析 ---------------- */
const parserClass = new Function(`class Q {\n${["plainPoints", "parseFavPoints"].map(sliceMethod).join("\n")}\n}\nreturn new Q();`)();
{
  // C1/C2（plainPoints 剥时间戳）已由 tests/behavior.cjs 真调用覆盖，此处不再重复
  const rows = parserClass.parseFavPoints("- [00:35] 甲\n- [01:15] 乙");
  ok("[契约·结构] C4 parseFavPoints 返回 [秒, 文本]", rows.length === 2 && rows[0][0] === 35 && rows[1][0] === 75 && rows[1][1] === "乙", JSON.stringify(rows));
  ok("[契约·结构] C6 parseFavPoints 忽略非列表行", parserClass.parseFavPoints("普通段落\n- [00:10] 列表行").length === 1);
}

/* ---------------- D. 语音模型下载 / 依赖安装 ---------------- */
// 这些方法有一部分已经抽到 src/asr.js，测试用的类要两边拼起来才完整
const ASR_SRC = (() => { try { return fs.readFileSync(path.join(ROOT, "src", "asr.js"), "utf8").replace(/\r\n/g, "\n"); } catch (e) { return ""; } })();
function sliceFromText(text, name) {
  const re = new RegExp(`^  (?:async )?${name}\\(`, "m");
  const m = re.exec(text);
  if (!m) return "";
  const i = text.indexOf("{", m.index);
  let d = 0;
  for (let j = i; j < text.length; j += 1) {
    if (text[j] === "{") d += 1;
    else if (text[j] === "}") { d -= 1; if (!d) return text.slice(m.index, j + 1); }
  }
  return "";
}
const voiceBlock = (() => {
  const marker = "  /* ---------- 语音模型下载 / 环境准备 ---------- */";
  const i = src.indexOf(marker);
  const mainPart = i < 0 ? "" : src.slice(i, (() => {
    const j = src.indexOf("\n  /* ----------", i + marker.length);
    return j < 0 ? undefined : j;
  })());
  const fromAsr = ["installAsrDeps", "installAsrPackages", "asrVenv", "asrPythonCandidates", "installOcrDeps", "pythonCandidates", "testBridge"]
    .map((n) => sliceFromText(ASR_SRC, n)).filter(Boolean).join("\n");
  return `${mainPart}\n${fromAsr}`;
})();
const VOICE_MODEL_HINT = { tiny: 76, base: 145, small: 484, medium: 1530, "large-v3": 3090 };
let requestUrlImpl = async () => { throw new Error("offline"); };
let runProcessImpl = async () => "ok";
const runProcessLog = [];
const requestUrlTimeout = (o) => Promise.resolve(requestUrlImpl(o));
const swallow = () => {};
const T = new Function("VOICE_MODEL_HINT", "requestUrl", "runProcess", "requestUrlTimeout", "swallow", "require", "nodeFs", "nodePath", "nodeOs", `${sliceFn("ytDlpPythonCandidates")}\nclass T {\n  constructor(){ this.settings = { asrModel: "small", modelDir: "" }; }\n${voiceBlock}\n}\nreturn T;`)(
  VOICE_MODEL_HINT,
  (o) => requestUrlImpl(o),
  (...a) => { runProcessLog.push(a); return runProcessImpl(...a); },
  requestUrlTimeout,
  swallow,
  require,
  // 源码已把 fs/path/os 提升为顶层常量，这里同步注入（原来注入的是 require）
  require("fs"),
  require("path"),
  require("os")
);

(async () => {
  const t = new T();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vns-test-"));

  ok("[契约·结构] D1 默认模型目录在 ~/.vns/models", t.modelRootDir() === path.join(os.homedir(), ".vns", "models"), t.modelRootDir());
  t.settings.modelDir = tmpRoot;
  ok("[契约·结构] D2 自定义模型目录生效", t.modelRootDir() === path.resolve(tmpRoot));
  ok("[契约·结构] D3 模型目录命名规则", t.localModelDir("large-v3") === path.join(tmpRoot, "faster-whisper-large-v3"));
  ok("[契约·结构] D4 未下载时目录未就绪且缓存也没有", t.localModelDirReady("medium") === false && t.hfCachedModel("medium") === false);

  const dir = t.localModelDir("small");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "model.bin"), Buffer.alloc(2 * 1024 * 1024, 1));
  ok("[契约·结构] D5 有 model.bin 时 ready=true", t.localModelDirReady("small") === true);
  const fakeHome = path.join(tmpRoot, "hfhome");
  const snap = path.join(fakeHome, "hub", "models--Systran--faster-whisper-medium", "snapshots", "abc");
  fs.mkdirSync(snap, { recursive: true });
  fs.writeFileSync(path.join(snap, "model.bin"), Buffer.alloc(2 * 1024 * 1024, 2));
  // 不再读 HF_HOME 环境变量（目录扫描警告 process.env）；用 hfCacheRoots 注入模拟缓存目录
  t.hfCacheRoots = () => [path.join(fakeHome, "hub")];
  ok("[契约·结构] D7 识别 HF 缓存里的模型", t.hfCachedModel("medium") === true);
  ok("[契约·结构] D8 缓存命中但本地目录未下时不标记目录就绪", t.localModelDirReady("medium") === false);

  requestUrlImpl = async () => ({ json: { siblings: [{ rfilename: "config.json" }, { rfilename: "model.bin" }, { rfilename: "sub/other.bin" }, { rfilename: "README.md" }] } });
  const files = await t.hfModelFiles("small");
  ok("[契约·结构] D9 模型清单只取顶层必需文件", JSON.stringify(files) === JSON.stringify(["config.json", "model.bin"]), JSON.stringify(files));
  requestUrlImpl = async () => { throw new Error("offline"); };
  const fallback = await t.hfModelFiles("small");
  ok("[契约·结构] D10 接口失败时用兜底清单", fallback.length >= 5 && fallback[0] === "config.json");

  // 真实本地 HTTP：下载 + 续传 + 取消
  const httpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vns-http-"));
  const big = Buffer.alloc(1024 * 1024, 7);
  const server = http.createServer((req, res) => {
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d+)-/.exec(range);
      const from = m ? Number(m[1]) : 0;
      res.writeHead(206, { "Content-Range": `bytes ${from}-${big.length - 1}/${big.length}`, "Content-Length": big.length - from });
      res.end(big.slice(from));
    } else {
      res.writeHead(200, { "Content-Length": big.length });
      res.end(big);
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const dest = path.join(httpDir, "model.bin");
  const r1 = await t.downloadFileStream(`http://127.0.0.1:${port}/model.bin`, dest, {});
  ok("[契约·结构] D11 流式下载字节数正确", r1.bytes === big.length && fs.statSync(dest).size === big.length);
  fs.truncateSync(dest, 300000);
  const r2 = await t.downloadFileStream(`http://127.0.0.1:${port}/model.bin`, dest, {});
  ok("[契约·结构] D12 断点续传补齐到完整大小", fs.statSync(dest).size === big.length && r2.bytes === big.length);
  let aborted = false;
  try {
    fs.writeFileSync(dest, Buffer.alloc(0));
    await t.downloadFileStream(`http://127.0.0.1:${port}/model.bin`, dest, { isCancelled: () => true });
  } catch (e) { aborted = /取消/.test(String(e.message)); }
  ok("[契约·结构] D13 取消后立即中止", aborted);
  server.close();

  t.settings.modelDir = path.join(tmpRoot, "m2");
  t.downloadFileStream = async (url, target) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const buf = /model\.bin/.test(target) ? Buffer.alloc(2 * 1024 * 1024, 3) : Buffer.from("{}");
    fs.writeFileSync(target, buf);
    return { bytes: buf.length };
  };
  t.hfModelFiles = async () => ["config.json", "model.bin", "tokenizer.json"];
  const prep = await t.prepareVoiceModel("medium", {});
  ok("[契约·结构] D14 prepareVoiceModel 落地并返回目录", prep.dir === t.localModelDir("medium") && t.localModelDirReady("medium"));

  runProcessLog.length = 0;
  t.pythonCandidates = () => ["python"];
  t.asrVenv = () => ({ dir: path.join(tmpRoot, "venv"), bin: path.join(tmpRoot, "venv", "python") });
  runProcessImpl = async (_bin, args) => {
    if (args.includes("https://pypi.org/simple")) throw new Error("network down");
    return args[0] === "-c" ? "python" : "ok";
  };
  await t.installAsrDeps(false);
  const depArgs = runProcessLog.find(([, args]) => args.includes("https://pypi.tuna.tsinghua.edu.cn/simple"))?.[1].join(" ") || "";
  ok("[契约·结构] D15 依赖安装官方源失败后走镜像", depArgs.indexOf("tuna.tsinghua") >= 0, depArgs);
  ok("[契约·结构] D16 依赖包含 faster-whisper / opencc / yt-dlp", /faster-whisper/.test(depArgs) && /opencc/.test(depArgs) && /yt-dlp/.test(depArgs), depArgs);

  const pyDir = path.join(tmpRoot, "pyhome");
  // 平台无关：Windows 是 Scripts\\yt-dlp.exe，macOS / Linux 是解释器旁边的 bin/yt-dlp（venv 布局）
  const ytSub = process.platform === "win32" ? "Scripts" : "bin";
  const ytName = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  const pyName = process.platform === "win32" ? "python.exe" : "python";
  fs.mkdirSync(path.join(pyDir, ytSub), { recursive: true });
  fs.writeFileSync(path.join(pyDir, pyName), "x");
  fs.writeFileSync(path.join(pyDir, ytSub, ytName), "x");
  t.pythonCandidates = () => [path.join(pyDir, pyName)];
  t.settings.ytDlpPath = "yt-dlp";
  ok("[契约·结构] D17 yt-dlp 能从 Python 安装目录找到", t.ytDlpCmd() === path.normalize(path.join(pyDir, ytSub, ytName)), t.ytDlpCmd());
  const custom = path.join(tmpRoot, "my-ytdlp.exe");
  fs.writeFileSync(custom, "x");
  t.settings.ytDlpPath = custom;
  ok("[契约·结构] D18 自定义 yt-dlp 路径优先", t.ytDlpCmd() === custom);


  /* ---------------- E. 搜索防抖 ---------------- */
  {
    // 1.6.1：改成花括号配平取整段 handler——收藏页搬进 src/modules 后，原来靠 "120);" 定位的区间会错位
    // 1.6.1：锚点收紧到「收藏页类内部」的那一个 oninput，避免撞上注释/文案里的同名片段
    const clsAt = src.indexOf("class DouyinFavGalleryModal");
    const i = clsAt >= 0 ? src.indexOf("this.searchEl.oninput = () => {", clsAt) : -1;
    const hStart = src.indexOf("{", i);
    let d = 0;
    let k = hStart;
    do {
      if (src[k] === "{") d += 1;
      else if (src[k] === "}") d -= 1;
      k += 1;
    } while (d > 0 && k < src.length);
    const handler = i >= 0 ? src.slice(i, k).replace(/this\./g, "self.") : "";
    ok("[契约·结构] E1 搜索框改为防抖（120ms）", /_searchTimer/.test(handler) && /setTimeout/.test(handler), handler.slice(0, 60));
    const install = new Function("self", `return function () { ${handler} };`);
    const self = { searchEl: { value: "abc" }, gridEl: { isConnected: true }, query: "", renders: 0, renderGrid() { this.renders += 1; } };
    const fire = () => self.searchEl.oninput();
    install(self)();
    for (let k = 0; k < 10; k += 1) fire();
    ok("[契约·结构] E2 连打 10 次只重建一次网格", self.renders === 0, `before wait ${self.renders}`);
    await new Promise((r) => setTimeout(r, 260));
    ok("[契约·结构] E3 防抖后只触发 1 次 renderGrid", self.renders === 1, String(self.renders));
    ok("[契约·结构] E4 查询值仍即时更新", self.query === "abc", self.query);
  }

  /* ---------------- F. 目录与分段 ---------------- */
  const favDir = new Function(`class Q { ${sliceMethod("favCategoryDir")} }\nreturn new Q();`)();
  // F1/F2（favCategoryDir 的非法字符与空名回退）已由 tests/behavior.cjs 真调用覆盖
  // splitSections 已移到 src/lib/text.js：直接 require 真模块，不再从源码里切函数
  // F3（splitSections 分节）已由 tests/behavior.cjs 真调用覆盖，此处不再重复

  /* ---------------- G. 抖音分享链接识别 ---------------- */
  const linkFns = new Function(`${sliceFn("extractUrl")}\n${sliceFn("douyinIdOf")}\n${sliceFn("detectLink")}\nreturn { detectLink };`)();
  const dyCases = [
    ["https://www.douyin.com/video/7713165481867250985", "7713165481867250985"],
    ["https://www.douyin.com/discover?modal_id=7713165481867250985", "7713165481867250985"],
    ["https://www.douyin.com/user/self?modal_id=7713165481867250985&showTab=favorite_collection", "7713165481867250985"],
    ["https://www.iesdouyin.com/share/video/7713165481867250985/?region=CN", "7713165481867250985"],
    ["https://www.douyin.com/share/note/7713165481867250985", "7713165481867250985"],
  ];
  for (const [u, id] of dyCases) {
    const l = linkFns.detectLink(u);
    ok("[契约·结构] G 分享链接识别为 douyin：" + u.slice(0, 46), l.kind === "douyin" && l.id === id && l.url === "https://www.douyin.com/video/" + id, l.kind + "/" + l.id);
  }
  ok("[契约·结构] G 短链仍走 short 分支（保持原行为）", linkFns.detectLink("v.douyin.com/iABCdefG/").kind === "short");
  ok("[契约·结构] G 无 id 的抖音主页仍按网页处理", linkFns.detectLink("https://www.douyin.com/user/MS4wLjABAAAAfake").kind === "web");
  const biliLink = linkFns.detectLink("https://www.bilibili.com/video/BV1xx411c7mD?p=2");
  ok("[契约·结构] G B站链接识别不受影响", biliLink.kind === "bilibili" && biliLink.page === 2, biliLink.kind + "/" + biliLink.page);

  /* ---------------- H. 三类入口统一播放器 + 标题兜底 ---------------- */
  // B站原生播放器已固定开启：设置页不再提供「B站使用原生播放器」开关，B站链接永远走原生播放器分支
  ok("[契约·结构] H1 B站 原生播放器已固定（设置页不再有开关，播放分支不再看 biliNative）",
    !/setName\("B站使用原生播放器"\)/.test(srcAll)
    && !/settings\.biliNative\s*\)/.test(srcAll)
    && !/settings\.biliNative\s*[=;]/.test(srcAll.replace(/delete this\.settings\.biliNative[;\n]/g, ""))
    && /if \(link\.kind === "bilibili"\) \{\n      this\.urlInput\.value = link\.url;\n      this\.loadBilibili\(link, startAt\);/.test(srcAll));
  const biliBody = sliceMethod("loadBilibili");
  ok("[契约·结构] H3 B站 原生播放器带「B站原页」按钮", biliBody.indexOf("B站原页") >= 0 && biliBody.indexOf("switchToBiliEmbed") >= 0);
  const biliEmbedBody = sliceMethod("switchToBiliEmbed");
  ok("[契约·结构] H4 切回 B站内嵌会保留进度", biliEmbedBody.indexOf("currentTime()") >= 0 && biliEmbedBody.indexOf("mountIframe(embedFor(") >= 0);
  ok("[契约·结构] H5 抖音详情接口返回文案与作者", /desc: desc, author: author/.test(srcAll) && /const author = String\(\(\(d\.author \|\| \{\}\)\.nickname\)/.test(srcAll));
  const titleFn = new Function(`${sliceFn("douyinTitleFromDesc")}\nreturn douyinTitleFromDesc;`)();
  // H6/H7（douyinTitleFromDesc 的挑标题与空返回）已由 tests/behavior.cjs 真调用覆盖
  ok("[契约·结构] H8 标题兜底不再用 URL", /抖音视频 \$\{link\.id\}/.test(srcAll));

  /* ---------------- I. B站 直链 / 媒体代理 ---------------- */
  ok("[契约·结构] I1 DASH 用 j.data.dash（不是整个 data）", /dash = j\.data\.dash;/.test(srcAll));
  ok("[契约·结构] I2 画质列表从 data 层取", /dashMeta && dashMeta\.accept_quality/.test(srcAll));
  const proxyBody = sliceMethod("ensureMediaProxy");
  ok("[契约·结构] I3 媒体代理用 Node http/https 发上游（浏览器 fetch 不能设 Referer）",
    /require\("https"\)/.test(proxyBody) && /mod\.request\(/.test(proxyBody) && proxyBody.indexOf("await fetch(") < 0);
  ok("[契约·结构] I4 媒体代理只放行 CDN 域名", /const allowed = /.test(proxyBody) && /host not allowed/.test(proxyBody));
  ok("[契约·结构] I5 媒体代理透传 Range", /req\.headers\.range/.test(proxyBody) && /content-range/i.test(proxyBody));
  const loadBili = sliceMethod("loadBilibili");
  ok("[契约·结构] I6 B站 原生播放走代理地址", loadBili.indexOf("mediaProxyUrl(pick.videoUrl, pick.videoBackups)") >= 0 && loadBili.indexOf("mediaProxyUrl(first.url, first.backupUrl || first.backup_url)") >= 0);
  ok("[契约·结构] I7 音频轨也走代理", /aUrl = pick\.audioUrl \? await this\.plugin\.mediaProxyUrl/.test(loadBili));

  /* ---------------- J. 公众号阅读模式 ---------------- */
  ok("[契约·结构] J1 公众号/普通网页进入阅读模式", /toggleClass\("vns-reader", \["weixin", "web"\]\.includes\(link\.kind\)\)/.test(srcAll));
  {
    const line = (src.match(/toggleClass\("vns-reader",[^;]*/) || [""])[0];
    ok("[契约·结构] J1b 网盘暂不走阅读模式（后续单独处理）", line.length > 0 && line.indexOf("netdisk") < 0 && line.indexOf('"web"') >= 0, line.slice(0, 80));
    ok("[契约·结构] J1c 抖音不走阅读模式（保留沉浸布局）", line.indexOf("douyin") < 0);
  }
  const css = fs.readFileSync(path.join(ROOT, 'src', 'styles.css'), 'utf8');
  ok("[契约·结构] J2 阅读模式保留顶部输入栏，隐藏概要，底部按钮可用", !/\.vns-root\.vns-reader \.vns-toolbar \{ display: none; \}/.test(css) && /\.vns-root\.vns-reader \.vns-summary \{ display: none; \}/.test(css));
  ok("[契约·结构] J3 阅读模式让内容区撑满", /\.vns-root\.vns-reader \.vns-stage-wrap \{[\s\S]*?flex: 1 1 auto;/.test(css) && /\.vns-root\.vns-reader \.vns-stage\b[\s\S]*?height: 100%;/.test(css));
  ok("[契约·结构] J4 阅读模式保留打时间戳/生成笔记/生成 Canvas", (() => {
    const bar = /this\.actionBar = root\.createDiv\(\{ cls: "vns-actionbar" \}\);([\s\S]*?)this\.summaryPanel/.exec(src);
    return !!bar && bar[1].indexOf("打时间戳") >= 0 && bar[1].indexOf("生成笔记") >= 0 && bar[1].indexOf("生成 Canvas") >= 0;
  })());

  ok("[契约·结构] J5 三个按钮都在最左，垫片在最后", (() => {
    const i = src.indexOf('actionBtn("生成 Canvas"');
    const j = src.indexOf('this.actionBar.createDiv({ cls: "vns-actionbar-spacer" })');
    const k = src.indexOf('actionBtn("打时间戳"');
    return k > 0 && i > k && j > i;
  })());

  /* ---------------- L. 本地音视频文件 ---------------- */
  const localUrl = sliceMethod("localMediaUrl");
  ok("[契约·结构] L1 磁盘文件走本机 http 服务（file:// 会被拦）", localUrl.indexOf("/local?p=") >= 0 && localUrl.indexOf("_localAllowed.add") >= 0);
  const proxy = sliceMethod("ensureMediaProxy");
  ok("[契约·结构] L2 本地端点只服务本次打开过的路径", /path not opened/.test(proxy) && /_localAllowed.has\(key\)/.test(proxy));
  ok("[契约·结构] L3 本地文件支持 Range（拖动进度条）", /req\.headers\.range/.test(proxy) && /createReadStream\(localPath, \{ start, end \}\)/.test(proxy));
  const mime = new Function(`${sliceFn("mimeForPath")}\nreturn mimeForPath;`)();
  ok("[契约·结构] L4 按扩展名给 Content-Type", mime("a.MP4") === "video/mp4" && mime("x.flac") === "audio/flac" && mime("noext") === "application/octet-stream", mime("a.mp4"));
  ok("[契约·结构] L5 「本地」按钮先选来源（库内/磁盘）", /pickLocalVideo\(\(sel\) => this\.loadLocalPicked\(sel\)\)/.test(srcAll) && /class LocalChooserModal extends Modal/.test(srcAll));
  ok("[契约·结构] L6 地址栏粘绝对路径即可播放", /loadLocalPath\(raw, startAt\)/.test(srcAll) && /loadLocalPath\(link\.url, startAt\)/.test(srcAll));
  ok("[契约·结构] L7 系统文件对话框带音视频过滤器", /showOpenDialog\(\{[\s\S]*?mp4[\s\S]*?flac/.test(srcAll));

  /* ---------------- M. 本地文档 / PDF / Markdown ---------------- */
  ok("[契约·结构] M1 选择器放宽到文档类型", /const LOCAL_OPEN_EXT = VIDEO_EXT\.concat\(DOC_EXT\)/.test(srcAll) && /LOCAL_OPEN_EXT\.includes\(\(f\.extension/.test(srcAll));
  ok("[契约·结构] M2 磁盘对话框有文档过滤器", /name: "文档", extensions: \["md", "markdown", "txt", "pdf", "epub", "doc", "docx", "rtf"\]/.test(srcAll));
  ok("[契约·结构] M3 Markdown 用 MarkdownRenderer 渲染", /MarkdownRenderer\.render\(this\.app, text, body, abs, this\)/.test(srcAll) && /MarkdownRenderer,/.test(srcAll));
  ok("[契约·结构] M4 PDF 有专门的打开流程", /showLocalPdf/.test(srcAll) && /openWithSystem/.test(srcAll));
  ok("[契约·结构] M5 类型分发：md/txt 走文档，pdf 走查看器，epub 提示拆书", /DOC_TEXT_EXT\.includes\(ext\)\) return this\.showLocalDoc/.test(srcAll) && /ext === "pdf"\) return this\.showLocalPdf/.test(srcAll) && /书籍转章节笔记/.test(srcAll));
  ok("[契约·结构] M6 库内 md 直接交给 Obsidian 打开", /this\.app\.workspace\.getLeaf\(false\)\.openFile\(sel\)/.test(srcAll));
  ok("[契约·样式] M7 文档视图有样式", /\.vns-doc-body \{/.test(fs.readFileSync(path.join(ROOT, "src", "styles.css"), "utf8")));

  /* ---------------- N. PDF / 文档打开方式 ---------------- */
  ok("[契约·结构] N1 PDF 给出两种打开方式（复制到库内 / 系统程序）", /importPdfToVault\(abs, title\)/.test(srcAll) && /openWithSystem\(abs\)/.test(srcAll));
  ok("[契约·结构] N2 复制到库内会打开 Obsidian 的 PDF 阅读器", /createBinary\(dest, fsMod\.readFileSync\(absPath\)\)/.test(srcAll) && /openFile\(f\)/.test(srcAll));
  ok("[契约·结构] N3 uniquePath 支持指定扩展名", /function uniquePath\(app, folder, base, ext = "md"\)/.test(srcAll) && /uniquePath\(this\.app, folder, base, "pdf"\)/.test(srcAll));
  
  const cssText = fs.readFileSync(path.join(ROOT, "src", "styles.css"), "utf8");
  ok("[契约·样式] J6 公众号/网页阅读模式：三键靠右", /\.vns-root\.vns-reader:not\(\.vns-reader-doc\) \.vns-actionbar \.vns-actionbar-spacer \{ order: -1; \}/.test(cssText));
  ok("[契约·样式] J7 文档阅读器：三键靠左（不加 order）", /\.vns-root\.vns-reader-doc \.vns-doc-body \{/.test(cssText));
  ok("[契约·结构] J8 文档视图带 reader-doc 变体，切走后会清掉", /addClass\("vns-reader-doc"\)/.test(srcAll) && /removeClass\("vns-reader-doc"\)/.test(srcAll));
  ok("[契约·结构] J9 本地音视频仍走统一播放器（不进入阅读模式）",
    /async loadLocalPath[\s\S]{0,1500}?this\.attach\(\{ kind: "file",[^}]+localStream: url/.test(srcAll)
    && /this\.mountNativePlayer\(link\.localStream, \{ startAt, title: link\.title \}\)/.test(srcAll));

  /* ---------------- P. PDF 阅读器（pdf.js，引擎外置） ---------------- */
  ok("[契约·结构] P1 源码里有 pdf.js 占位符与解包方法", /const PDFJS_BUNDLE_B64 = "__PDFJS_BUNDLE_B64__";/.test(srcAll) && /async ensurePdfjsFiles\(\)/.test(srcAll));
  ok("[契约·结构] P2 本机静态资源路由 /pdfjs/*", /\/pdfjs\\\//.test(srcAll) && /pdfRel\[1\]/.test(srcAll));
  ok("[契约·结构] P3 阅读器资源根带会话令牌、PDF 走 /local 流", /\/pdfjs\/" \+ this\._proxyToken \+ "\//.test(srcAll) && /"\/local\?p=" \+ encodeURIComponent\(p\) \+ "&t=" \+ this\._proxyToken/.test(srcAll));
  ok("[契约·结构] P4 内嵌阅读器失败时仍有复制/系统打开兜底", /pdfFallbackChoice/.test(srcAll) && /importPdfToVault/.test(srcAll) && /openWithSystem/.test(srcAll));
  const bundleFile = path.join(ROOT, "pdfjs-bundle.b64");
  const bundleB64 = fs.existsSync(bundleFile) ? fs.readFileSync(bundleFile, "utf8").trim() : "";
  const packFile = path.join(ROOT, "pdfjs.pack");
  const packB64 = fs.existsSync(packFile) ? fs.readFileSync(packFile, "utf8").trim() : "";
  {
    let tarLen = 0;
    let tarText = "";
    try {
      const tar = require("zlib").gunzipSync(Buffer.from(bundleB64, "base64"));
      tarLen = tar.length;
      tarText = tar.toString("latin1");
    } catch (e) { tarLen = 0; }
    ok("[契约·结构] P5 引擎包可 gzip 解压且含 pdf.js 核心", tarLen > 1000000 && tarText.indexOf("pdf.min.mjs") >= 0, String(tarLen));
  }
  let pdfMinSha = "";
  try {
    const tar = require("zlib").gunzipSync(Buffer.from(bundleB64, "base64"));
    let off = 0;
    while (off + 512 <= tar.length) {
      const h = tar.subarray(off, off + 512);
      let zero = true;
      for (let i = 0; i < 512; i += 1) if (h[i]) { zero = false; break; }
      if (zero) break;
      const name = h.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
      const size = parseInt(h.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim() || "0", 8) || 0;
      const start = off + 512;
      if (name === "pdf.min.mjs") pdfMinSha = require("crypto").createHash("sha256").update(tar.subarray(start, start + size)).digest("hex");
      off = start + Math.ceil(size / 512) * 512;
    }
  } catch (e) { pdfMinSha = ""; }
  ok("[契约·产物] P6 产物不再内联引擎，改为文件清单（含 pdf.min.mjs 的 SHA-256）", !artifact.includes(bundleB64.slice(0, 64))
    && artifact.length < 1200000
    && !!pdfMinSha
    && artifact.includes(pdfMinSha)
    && /acquirePdfjsTar/.test(srcAll)
    && packB64.length > 1000000, `artifact=${artifact.length} pack=${packB64.length} sha=${pdfMinSha.slice(0, 12)}`);

  // P7：产物里的清单必须和 pdfjs.pack 完全对得上（这是运行时解包的前提）
  {
    let manifest = {};
    const at = artifact.indexOf('"pdf.min.mjs":"');
    if (at >= 0) {
      let start = at;
      while (start > 0 && artifact[start] !== "{") start -= 1;
      let depth = 0;
      let end = -1;
      for (let i = start; i < Math.min(artifact.length, start + 200000); i += 1) {
        if (artifact[i] === "{") depth += 1;
        else if (artifact[i] === "}") { depth -= 1; if (!depth) { end = i + 1; break; } }
      }
      if (end > 0) { try { manifest = JSON.parse(artifact.slice(start, end)); } catch (e) { manifest = {}; } }
    }
    const names = Object.keys(manifest);
    let okCount = 0;
    let mismatch = 0;
    let missingName = "";
    try {
      const tar = require("zlib").gunzipSync(Buffer.from(packB64, "base64"));
      const seen = new Map();
      let off = 0;
      while (off + 512 <= tar.length) {
        const h = tar.subarray(off, off + 512);
        let zero = true;
        for (let i = 0; i < 512; i += 1) if (h[i]) { zero = false; break; }
        if (zero) break;
        const name = h.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
        const size = parseInt(h.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim() || "0", 8) || 0;
        const start = off + 512;
        if (name && size) seen.set(name, tar.subarray(start, start + size));
        off = start + Math.ceil(size / 512) * 512;
      }
      for (const n of names) {
        const bytes = seen.get(n);
        if (!bytes) { if (!missingName) missingName = n; continue; }
        const got = require("crypto").createHash("sha256").update(bytes).digest("hex");
        if (got === manifest[n]) okCount += 1;
        else mismatch += 1;
      }
    } catch (e) { missingName = "pack 解不开"; }
    ok("[契约·结构] P7 引擎清单与 pdfjs.pack 逐文件对得上", names.length > 150 && okCount === names.length && mismatch === 0,
      `清单 ${names.length}，匹配 ${okCount}，不符 ${mismatch}，缺 ${missingName}`);
    ok("[契约·发布] P7b 清单包含运行必需的核心文件", ["pdf.min.mjs", "pdf.worker.min.mjs", "pdf_viewer.css", "pdf_viewer.mjs"].every((n) => !!manifest[n])
      && Object.keys(manifest).filter((n) => n.startsWith("cmaps/")).length > 50);
  }

  /* ---------------- Q. 内置 PDF 阅读器（插件内渲染） ---------------- */
  ok("[契约·结构] Q1 用动态 import 加载 pdf.js + Blob worker", /new Function\("u", "return import\(u\)"\)/.test(srcAll) && /URL\.createObjectURL\(new Blob/.test(srcAll));
  ok("[契约·结构] Q2 本机服务必须带会话令牌、校验 Host/Origin，且不再放 CARO *", !/Access-Control-Allow-Origin": "\*"/.test(srcAll)
    && /originBlocked/.test(srcAll)
    && /bad host/.test(srcAll)
    && /searchParams\.get\("t"\) !== TOKEN/.test(srcAll)
    && /\[0-9a-f\]\{48\}/.test(srcAll));
  ok("[契约·发布] Q2b pdf.js 解到插件目录并校验 SHA-256 后再 import", /this\.manifest\.dir/.test(srcAll) && /verifyPdfjsFile\("pdf\.min\.mjs"\)/.test(srcAll) && !/os\.tmpdir\(\), "vns-pdfjs/.test(srcAll));
  ok("[契约·结构] Q3 在插件 DOM 里渲染（不建 webview）", /vns-pdf-doc/.test(srcAll) && /pageEl\.createEl\("canvas"\)/.test(srcAll) && !/createDouyinWebview\(this\.stage, url, "web"\)/.test(srcAll));
  ok("[契约·结构] Q4 有翻页/缩放/文本层控件", /vns-pdf-page-no/.test(srcAll) && /vns-pdf-zoom/.test(srcAll) && /TextLayerBuilder/.test(srcAll));
  ok("[契约·结构] Q5 老配置一次性迁移到内置阅读器", /pdfEmbeddedMigrated/.test(srcAll));
  ok("[契约·结构] Q6 内置阅读器失败仍有复制/系统打开兜底", /pdfFallbackChoice\(abs, title, "内置阅读器打不开/.test(srcAll));

  /* ---------------- R. 1.1 新增能力 ---------------- */
  ok("[契约·样式] R1 逐字稿跟随播放高亮", /followTranscript\(/.test(srcAll) && /dataset\.vnsStart/.test(srcAll)
    && /is-current/.test(srcAll) && /vns-ts-row\.is-current/.test(cssText));
  ok("[契约·结构] R2 播放进度与倍速记忆", /readProgress\(/.test(srcAll) && /async saveProgress\(/.test(srcAll)
    && /restoreProgress\(/.test(srcAll) && /playRate/.test(srcAll) && /playProgress/.test(srcAll));
  ok("[契约·结构] R3 截帧入笔记", /async captureFrame\(/.test(srcAll) && /saveFrameImage\(/.test(srcAll)
    && /createBinary\(path, bytes\)/.test(srcAll) && /toDataURL\("image\/png"\)/.test(srcAll));
  ok("[契约·结构] R4 frontmatter 只留 title/source/author/tags", /const fm = \["---", `title: \$\{fmValue\(meta\.title\)\}`, `source: \$\{fmValue\(link\.url\)\}`\]/.test(srcAll)
    && !/has_transcript:/.test(srcAll) && !/note_status:/.test(srcAll) && !/platform: \$\{platform\}/.test(srcAll));
  ok("[契约·结构] R5 视频笔记索引页与 Anki 导出", /buildVideoNoteIndex\(/.test(srcAll) && /exportQuotesToAnki\(/.test(srcAll)
    && /视频笔记索引\.md/.test(srcAll) && /Front,Back/.test(srcAll));
  ok("[契约·样式] R6 PDF 全文搜索与目录大纲", /getOutline\(\)/.test(srcAll) && /doSearch\(/.test(srcAll)
    && /vns-pdf-side-row/.test(srcAll) && /vns-pdf-side \{/.test(cssText));
  ok("[契约·结构] R7 提示词模板与备用模型回退", /promptDeep/.test(srcAll) && /fallbackModel/.test(srcAll)
    && /主模型失败，改用备用模型/.test(srcAll));
  ok("[契约·结构] R8 批量并发与平台节流", /async function mapLimit\(/.test(srcAll) && /makeHostThrottle/.test(srcAll)
    && /await hostThrottle\(url\)/.test(srcAll));
  ok("[契约·结构] R9 就当前视频提问（基于逐字稿）", /askAboutVideo\(/.test(srcAll) && /showAnswer\(/.test(srcAll)
    && /逐字稿：\\n/.test(srcAll));
  ok("[契约·结构] R10 pdf.js 引擎外置：清单 + 多来源获取", /PDFJS_FILES_SHA/.test(srcAll) && /acquirePdfjsTar/.test(srcAll)
    && /pdfjs\.pack/.test(srcAll) && /registry\.npmmirror\.com/.test(srcAll) && /pdfPackUrl/.test(srcAll));

  /* ---------------- S. 网页抓取的登录态处理 ---------------- */
  ok("[契约·结构] S1 抓网页用真实浏览器 UA，不再自报 Obsidian", /const BROWSER_UA = "Mozilla\/5\.0[^"]*Chrome\/\d/.test(srcAll)
    && !/Windows NT 10\.0; Win64; x64\) Obsidian"/.test(srcAll)
    && /"Accept-Language": "zh-CN/.test(srcAll));
  ok("[契约·结构] S2 请求会带上目标站点的 cookie", /async cookiesFor\(url\)/.test(srcAll)
    && /fromPartition\(WEB_PARTITION\)/.test(srcAll)
    && /Cookie: cookie/.test(srcAll));
  ok("[契约·结构] S3 能识别登录墙 / 空壳页", /const LOGIN_WALL_RE = /.test(srcAll)
    && /function looksLikeLoginWall\(html\)/.test(srcAll)
    && /登录后\(查看\|阅读/.test(srcAll)
    && /dense\.length < 240/.test(srcAll));
  ok("[契约·结构] S4 登录墙时退回带登录态的 webview 渲染", /async fetchHtmlViaWebview\(url/.test(srcAll)
    && /wv\.setAttribute\("partition", WEB_PARTITION\)/.test(srcAll)
    && /executeJavaScript\("document\.documentElement \? document\.documentElement\.outerHTML/.test(srcAll)
    && /looksLikeLoginWall\(html\)\) \{[\s\S]{0,200}fetchHtmlViaWebview/.test(srcAll));
  ok("[契约·结构] S5 抓不到正文时明确提示怎么登录，而不是生成空笔记", /meta\.walled = true/.test(srcAll)
    && /这篇可能需要登录才能看全文/.test(srcAll));
  ok("[契约·结构] S6 webview 用完即移除（不泄漏）", /try \{ wv\.remove\(\); \} catch \(e\) \{ \/\* ignore \*\/ \}[\s\S]{0,120}try \{ box\.remove\(\); \}/.test(srcAll));
  ok("[契约·结构] S7 网页笔记只取正文：站点选择器 + 密度打分 + 剔除导航/推荐/评论", /const MAIN_SELECTORS = /.test(srcAll)
    && /"#js_content"/.test(srcAll) && /const JUNK_SELECTOR = /.test(srcAll)
    && /function extractMainText\(html\)/.test(srcAll)
    && /clone\.querySelectorAll\(JUNK_SELECTOR\)/.test(srcAll)
    && /const main = extractMainText\(meta\.html\);/.test(srcAll));
  // 回归：buildNote 里曾经直接引用裸 article（那是 importLink 的局部变量），
  // 运行时抛 ReferenceError: article is not defined，导致所有链接生成笔记都失败。
  ok("[契约·结构] S8 笔记不再写「简介」小节", /const articleBody = String\(\(parts && parts\.article\) \|\| ""\);/.test(srcAll)
    && !/"## 简介"/.test(srcAll)
    && !/const hasArticleBody = !!article/.test(srcAll));
  ok("[契约·结构] S9 阅读视图默认只显示正文", /readerMode: "body"/.test(srcAll)
    && /async mountReaderBody\(link\)/.test(srcAll)
    && /\(this\.plugin\.settings\.readerMode \|\| "body"\) === "body"/.test(srcAll)
    && /this\.settings\.readerMode = "body";/.test(srcAll)
    && !/"网页阅读视图"/.test(srcAll));
  ok("[契约·结构] S10 正文 HTML 注入前会消毒", /function extractMainHtml\(html, baseUrl\)/.test(srcAll)
    && /name\.startsWith\("on"\)/.test(srcAll)
    && src.includes("(javascript|data)")
    && /absUrl\(src, baseUrl\)/.test(srcAll)
    && /script,style,noscript,iframe,object,embed,link,meta,base,form/.test(srcAll));
  ok("[契约·结构] S11 抽不到正文时回退原网页而不是留白", /没能只提取正文，已回退到原网页/.test(srcAll)
    && /this\.mountWebview\(link, 0\)/.test(srcAll));
  ok("[契约·结构] S12 点笔记里的 source 在右侧分栏打开文章阅读视图", /async openArticleReader\(url, opts\)/.test(srcAll)
    && /getLeaf\("split", "vertical"\)/.test(srcAll)
    && /view\.load\(url, 0, \{ reader: true \}\)/.test(srcAll)
    && /resolveArticleUrl\(raw\)/.test(srcAll)
    && /\["web", "weixin", "netdisk"\]\.includes\(hit\.kind\)/.test(srcAll));
  ok("[契约·结构] S13 所有笔记只保留 title/source/author/tags", /视频 \/ 文章笔记统一只保留 title \/ source \/ author \/ tags/.test(srcAll)
    && /fm\.push\("tags:"\)/.test(srcAll)
    && !/isArticleNote/.test(srcAll));
  ok("[契约·结构] S14 打开文章笔记时右侧自动打开阅读视图", /const article = video \? null : this\.resolveArticleUrl\(String\(raw\)\)/.test(srcAll)
    && /if \(article\) await this\.openArticleReader\(url, \{ silent: true \}\)/.test(srcAll)
    && /const silent = !!\(opts && opts\.silent\)/.test(srcAll)
    && /active: !silent/.test(srcAll));
ok("[契约·结构] S15 视频 / 文章笔记模板两套分开", /promptDeepArticle: ""/.test(srcAll)
&& /"视频笔记提示词模板"/.test(srcAll)
&& /"文章笔记提示词模板"/.test(srcAll)
&& /const custom = isArticle \? this\.settings\.promptDeepArticle : this\.settings\.promptDeep;/.test(srcAll)
&& /await this\.summarize\(meta, bodyText, \{/.test(srcAll)
&& /withTimestamps: !isArticle && transcript\.length > 0/.test(srcAll));
  /* ---------------- R11 抖音收藏选片：默认选中第一个收藏夹并自动加载 ---------------- */
  ok("[契约·结构] R11 选片界面默认选中第一个收藏夹", /maybeAutoPickFolder\(list\)/.test(srcAll)
    && /if \(this\.picked\) return false;/.test(srcAll)
    && /this\.switchSource\(String\(first\.id\)\)/.test(srcAll));
  const picker = sliceMethod("maybeAutoPickFolder");
  ok("[契约·结构] R11 接口分支与 DOM 分支都走默认选中", (src.match(/maybeAutoPickFolder\(this\.folders\)/g) || []).length >= 2
    && picker.indexOf("switchSource") >= 0);

  /* ---------------- R12 抖音播放：只保留直链原生，移除浏览器裁切 --------------- */
      ok('R12 抖音链接直接走直链原生播放',
    /if \(link\.kind === "douyin"\) \{[\s\S]{0,400}?this\.loadDouyinNative\(link, startAt\);/.test(srcAll));
  ok("[契约·结构] R12 直链失败会重解析并给浏览器兜底",
    /_douyinReResolved/.test(srcAll) && /vns-empty-btn/.test(srcAll) && /在浏览器打开/.test(srcAll));

  /* ---------------- R13 模型 API Key：本机加密保存 ---------------- */
  ok("[契约·结构] R13 存在系统钥匙串加密工具",
    /const SECRET_PREFIX = "vns_enc_v1:"/.test(srcAll) && /function getSafeStorage\(\)/.test(srcAll) &&
    /function encryptSecret\(/.test(srcAll) && /function decryptSecret\(/.test(srcAll));
  ok("[契约·结构] R13 safeStorage 走 Electron，且拒绝无钥匙串时写明文",
    /require\("electron"\)/.test(srcAll) && /safeStorage/.test(srcAll) && /remote\.safeStorage/.test(srcAll) &&
    /拿不到系统钥匙串/.test(srcAll));
  ok("[契约·结构] R13 保存设置时对密钥字段加密（不落明文）",
    /const SECRET_FIELDS = \["llmApiKey", "douyinCookieHeader", "biliCookies"\]/.test(srcAll) &&
    /const enc = encryptSecret\(plain\)/.test(srcAll) && /delete data\[f\]/.test(srcAll));
  ok("[契约·结构] R13 加载设置时解密，并把旧明文迁移成密文",
    /decryptSecret\(v\)/.test(srcAll) && /migrated = true/.test(srcAll) && /if \(this\.secretStatus\.migrated\)/.test(srcAll));
  ok("[契约·结构] R13 API Key 不再用明文输入框渲染",
    !/text\("api", "API Key", "llmApiKey"/.test(srcAll) && /secretSetting\("api", "API Key", "llmApiKey"/.test(srcAll) &&
    /vns-secret-state/.test(srcAll));
  ok("[契约·结构] R13 自检会报告界面是否泄露密钥明文",
    /settingsHtmlHasSecret/.test(srcAll));

  /* ---------------- R14 设置页 UI（按设计规范） ---------------- */
  ok("[契约·发布] R14 设置页头部：仅标题 + 版本徽标（副标题已按用户要求删除）",
    /vns-set-head-row/.test(srcAll) && /vns-set-version/.test(srcAll) && !/vns-set-head-desc/.test(srcAll));
    ok("[契约·结构] R14 分区标题带 lucide 图标 + 数量徽标",
    /vns-set-section-icon/.test(srcAll) && /setIcon\(ic, icon\)/.test(srcAll) && /vns-set-section-count/.test(srcAll) &&
    /paintBadges/.test(srcAll) && /for \(const \[id, title, icon\] of SECTIONS\)/.test(srcAll));
  ok("[契约·结构] R14 徽标轮询到数量稳定，不做一次性假设",
    /_badgeTries < 15/.test(srcAll) && /sig !== _badgePrev/.test(srcAll));

  /* ---------------- R15 抖音直链：过滤占位片 + 转录失败重解析重试 ---------------- */
  // 直链挑选器（m3u8 > mp4 > CDN、过滤占位片）已由 behavior.cjs 的 pickDouyinMedia 真调用覆盖
    ok("[契约·结构] R15 转录失败会重新解析直链并换候选重试（统一在 localTranscript 里）",
    /link\._vnsRetried/.test(srcAll) && /resolveDouyinPlay\(link\.id\)/.test(srcAll) && /\.slice\(0, 3\)/.test(srcAll));
  ok("[契约·结构] R15 播放器抓到的占位片不算播放地址",
    /const urls = \(\(st && st\.mediaUrls\) \|\| \[\]\)\.filter\(ok\)/.test(srcAll) &&
    /const router = \(\(st && st\.routerPlay\) \|\| \[\]\)\.filter\(ok\)/.test(srcAll) &&
    /return ok\(src\) \? src : ""/.test(srcAll));
  ok("[契约·结构] R21 抖音 403 时主动提醒登录过期（10 分钟去重 + 可点重登）",
    /notifyDouyinExpired\(reason\)/.test(src)
    && /now - \(this\._dyExpiredAt \|\| 0\) < 10 \* 60 \* 1000/.test(src)
    && /openFavGallery\(\{ relogin: true \}\)/.test(src));
  ok("[契约·结构] R22 设置项有 schema 版本迁移（1 → 2）",
    /const SETTINGS_SCHEMA = 2/.test(srcAll)
    && /function migrateSettingsSchema\(settings\)/.test(srcAll)
    && /this\.schemaMigrated = migrateSettingsSchema\(this\.settings\)/.test(srcAll)
    && /if \(from >= SETTINGS_SCHEMA\) return 0/.test(srcAll));
  ok("[契约·结构] R21 首次安装先欢迎页再三步向导",
    /new VnsWelcomeModal\(this\.app, this\)\.open\(\)/.test(src)
    && /new VnsOnboardingModal\(this\.app, this\)\.open\(\)/.test(src)
    && /cmd\("vns-onboarding", "(?:常用 · )?三步开始用/.test(src));
  /* ---------------- R46 视觉模型整段删除（1.8.16） ---------------- */
        
  /* ---------------- R45 本地 OCR 并进「环境体检与安装」（1.8.15） ---------------- */
  ok("R45 环境体检里有「本地 OCR（rapidocr）」这一行",
    /"localocr", "本地 OCR（rapidocr）", ocrOk/.test(srcAll)
    && /ocrOk = await this\.localOcrReady\(\)/.test(srcAll));
  ok("R45 这一行能就地安装依赖（装完清缓存重测）",
    /row\.id === "localocr" && \(!row\.ok \|\| failed\)/.test(srcAll)
    && /await plugin\.installOcrDeps\(\)/.test(srcAll)
    && /plugin\._localOcrOk = undefined/.test(srcAll));
    ok("R45 画面文字分组：本地 OCR 固定开启（开关已去掉），帧数设置仍在原处",
      !/toggle\("asr", "用本地 OCR 读画面文字", "localOcr"/.test(srcAll)
      && /for \(const k of \["clipperCompat", "favCoverCache", "favPrefetch", "favGuessFolder", "localOcr"\]\) this\.settings\[k\] = true;/.test(srcAll)
      && /text\("asr", "读画面最多几帧", "visualOcrFrames"/.test(srcAll));
  
  /* ---------------- R45 体验三件套 + 批量 OCR（1.9.1） ---------------- */
  // noticeHead 的「长提示只留第一句」已由 tests/behavior.cjs 真调用覆盖，这里只守「全部通知走 vnsNotice」
  ok("R45 通知统一走 vnsNotice", /function vnsNotice\(msg, ms\) \{/.test(srcAll) && /详情见诊断日志/.test(srcAll));
  ok("R45 全仓库只有 vnsNotice 里还直接 new Notice",
    (srcAll.match(/new Notice\(/g) || []).length === 1
    && /return new Notice\(rest \? head/.test(srcAll));
  ok("R45 状态栏有失败角标，写失败清单后自动刷新",
    /this\.failBadgeEl = this\.addStatusBarItem\(\)/.test(src)
    && /vns-fail-badge/.test(src)
    && /async refreshFailureBadge\(\)/.test(src)
    && /writeFavFailures[\s\S]{0,900}refreshFailureBadge\(\)/.test(src));
  ok("R45 批量图片 OCR：命令 / 文件夹选择 / 逐张识别",
    /"ocr-image-folder"/.test(src) && /高级 · 图片 OCR 转笔记（整个文件夹）/.test(src)
    && /async ocrImageFolder\(folder\)/.test(src)
    && /class VnsFolderPickModal/.test(src)
    && /"ocr-image-folder": "批量图片 OCR"/.test(src)
    && /async ocrImage\(file, opts = \{\}\)/.test(src));
  ok("R45 PDF 支持整本 OCR（可取消、按页拼接）",
    /"OCR 整本"/.test(srcAll) && /const ocrPageText = async \(p\) =>/.test(srcAll)
    && /state\.ocrAllCancel = true/.test(srcAll) && /## 第 \$\{p\} 页/.test(srcAll));

/* ---------------- R43 画面文字：只走本地 OCR（1.8.14 砍掉视觉模型） ---------------- */
    ok("R43 画面笔记只认本地 OCR：没装 OCR 就报错，绝不按帧计费",
    /async generateVisualNote\(link, opts\) \{/.test(srcAll)
    && /本地 OCR 没就绪：设置 → 转录与环境 → (画面文字（OCR）里装一下|环境体检与安装 → 本地 OCR 行点「安装」)/.test(srcAll)
    && /await this\.ocrFrameTimeline\(frames, report\)/.test(srcAll)
    && /finishFrameTextNote\(link, opts, rows, 1280\)/.test(srcAll)
    && !/confirmVisualBudget|visualCostEstimate/.test(srcAll));
  ok("R43 字幕转写没有视觉兜底：只读到几行就报错",
    /只读画面文字，不调用视觉模型/.test(srcAll)
    && !/readSubtitleFrame/.test(srcAll));
  ok("R43 判烧录字幕只认本地 OCR（装不上就当没有）",
    /if \(this\.settings\.localOcr === false\) return false;/.test(srcAll)
    && !/if \(!this\.visualModelName\(\)\) return false;/.test(srcAll));

  /* ---------------- R42 画面文字 + 变化点抽帧（1.8.12） ---------------- */
  ok("R42 变化点抽帧按相对水位挑跳变（固定阈值在深色 PPT 上会漏）",
    /const q90 = sorted\[Math\.floor\(sorted\.length \* 0\.9\)\] \|\| 0;/.test(srcAll)
    && /const thresh = Math\.max\(0\.5, q90 \* 0\.45\);/.test(srcAll)
    && /scale=16:16,format=gray/.test(srcAll));
  ok("R42 变化点少时只补到「变化点数×2」，不补满预算",
    /const target = Math\.min\(cap, Math\.max\(6, picked\.length \* 2\)\);/.test(srcAll));
  ok("R42 画面文字读够就直接成笔记（0 token，不动视觉模型）",
    /const chars = rows\.reduce\(\(n, r\) => n \+ String\(r\[1\] \|\| ""\)\.length, 0\);/.test(srcAll)
    && /if \(rows\.length < 3 \|\| chars < 120\) \{/.test(srcAll));
  ok("R42 画面文字会过滤界面噪音并去重",
    /cleanFrameOcrLine\(text\)/.test(srcAll)
    && /关注\|已关注\|点赞\|评论\|分享/.test(srcAll)
    && /dedupeFrameRows\(/.test(srcAll));

  /* ---------------- R41 读画面帧数（成本已归零，只剩节奏） ---------------- */
  ok("R41 读画面帧数可配（6–60，默认 24）",
    /text\("asr", "读画面最多几帧", "visualOcrFrames"/.test(srcAll)
    && /Math\.max\(6, Math\.min\(60, Number\(this\.settings\.visualOcrFrames\) \|\| 24\)\)/.test(srcAll)
    && /visualOcrFrames: 24,/.test(srcAll));
    /* ---------------- R21 失败清单 ---------------- */
  ok("R21 失败清单落盘 .vns/failures.json，上限 200",
    /const VNS_FAILS_PATH = "\.vns\/failures\.json"/.test(src)
    && /const VNS_FAILS_LIMIT = 200/.test(src));
  ok("R21 三类失败来源都会记录（批量 / 单条 / 一键同步）",
    /source: "批量生成"/.test(src) && /source: "单条生成"/.test(src) && /source: "一键同步"/.test(src));
  ok("R21 同一来源同一 id 只留最新一条",
    /const next = list\.filter\(\(x\) => vnsFailKey\(x\) !== key\)/.test(src)
    && /next\.unshift\(\{ \.\.\.entry, at: Date\.now\(\) \}\)/.test(src));
  ok("R21 重试用存下来的快照直接重新生成",
    /await this\.plugin\.importFavItem\(f\.item, f\.mode \|\| "light"/.test(src));
  ok("R21 快照只保留重试需要的字段",
    /function vnsSnapshotFavItem\(item\)/.test(src) && /kind: pick\(item\.kind\)/.test(src));
  ok("R21 命令面板可打开失败清单",
    /cmd\("open-failures", "(?:常用 · |任务 · )失败清单（可重试）"/.test(src));

  /* ---------------- R16 打开笔记提速：直链缓存 + 预热 + 不阻塞渲染 ---------------- */
  /* ---------------- R24 抖音笔记正文不再重复标题 ---------------- */
  ok("R24 抖音笔记正文不再写「# 标题」行",
    !src.includes('const body = [`# ${extra.title}`, ""];')
    && src.includes("正文不再写「# 标题」"));
  ok("R24 老笔记有清理命令：只删与标题相同的开头 H1",
    /async stripNoteTitleDuplicates\(\)/.test(src)
    && /if \(!fm \|\| !fm\.douyin_id\) continue;/.test(src)
    && /head\[1\]\.trim\(\) === title/.test(src)
    && /cmd\("strip-douyin-titles"/.test(src));

  /* ---------------- R25 收藏笔记落盘目录：夹名 / 默认进收件夹 ---------------- */
  // favNoteDir 的落盘规则已由 tests/behavior.cjs 真调用覆盖（默认夹 → 收件夹、命名夹 → 子目录）
  // 默认收藏夹 → 收件夹已由 behavior.cjs 的 favNoteDir 真调用覆盖

  /* ---------------- R26 成本脚注放在正文最底部 ---------------- */
  ok("R26 「本次生成」不再插在标题后，而是追加到正文末尾",
    !/lines\.splice\(h >= 0 \? h \+ 1 : 0, 0, "", line\);/.test(src)
    && /lines\.push\("", line, ""\);/.test(src)
    && /放在正文最底部/.test(src));
  ok("R26 追加前会去掉尾部空行，避免越积越多",
    /while \(lines\.length && String\(lines\[lines\.length - 1\]\)\.trim\(\) === ""\) lines\.pop\(\);/.test(src));

  /* ---------------- R27 任务中心（弹窗：任务进度 + 失败清单） ---------------- */
  ok("R27 任务中心是弹窗，右侧边栏不再注册 vns-console 视图",
    /class VnsTaskCenterModal extends Modal/.test(src)
    && !/registerView\("vns-console"/.test(src)
    && !/setViewState\(\{ type: "vns-console"/.test(src)
    && !/getRightLeaf\(/.test(src)
    && /openTaskCenter\(tab\) \{/.test(src)
    && /mkEntry\("activity", "任务中心"/.test(srcAll)
    && !/mkFoot\("任务控制台"/.test(srcAll)
    && !/mkFoot\("失败清单"/.test(srcAll));
  ok("R27 控制台有任务状态机：开始/更新/日志/结束/停止/清空",
    /jobStart\(opts\) \{/.test(src) && /jobUpdate\(id, patch\) \{/.test(src)
    && /jobLog\(text\) \{/.test(src) && /jobEnd\(extra\) \{/.test(src)
    && /cancelJob\(\) \{/.test(src) && /clearJob\(\) \{/.test(src));
  ok("R27 批量生成把每条接到控制台（含失败原因与完成路径）",
    /this\.plugin\.jobStart\(\{/.test(src)
    && /this\.plugin\.jobUpdate\(item\.id, \{ state: "done", stage: "完成", path \}\);/.test(src)
    && /this\.plugin\.jobUpdate\(item\.id, \{ state: "error", stage: "", msg \}\);/.test(src)
    && /this\.plugin\.jobEnd\(\{ tokens: used \}\);/.test(src));
  ok("R27 控制台能重试失败条目、能跳转最近笔记",
    /async consoleRetryFailed\(\) \{/.test(src)
    && /recentFavNotes\(n\) \{/.test(src));
  ok("R27 命令与「全部功能」面板都有入口",
    /cmd\("open-console"/.test(src) && /cmd: "open-console"/.test(srcAll));
  ok("R27 控制台样式走主题变量，不写死颜色",
    /\.vns-console-bar-fill \{[^}]*var\(--interactive-accent\)/.test(css));
  // 指定父目录时挂在父目录下，已由 behavior.cjs 的 favNoteDir 真调用覆盖

  ok("[契约·结构] R16 直链有 20 分钟缓存（内存 + 磁盘）",
    /const PLAY_CACHE_TTL = 20 \* 60 \* 1000/.test(srcAll)
    && /playCachePath\(\) \{ return "\.vns\/douyin-play-cache\.json"; \}/.test(srcAll)
    && /async putPlayCache\(id, data\)/.test(srcAll)
    && /async loadPlayCache\(\)/.test(srcAll));
  ok("[契约·结构] R16 缓存偏旧时先返回旧直链、后台刷新",
    /const PLAY_CACHE_SOFT = 5 \* 60 \* 1000/.test(srcAll)
    && /resolveDouyinPlay\(key, \{ force: true \}\)\.catch/.test(srcAll));
  ok("[契约·结构] R16 同一作品的并发解析合并成一个请求",
    /_playInflight\.has\(key\)\) return this\._playInflight\.get\(key\)/.test(srcAll)
    && /_playInflight\.set\(key, task\)/.test(srcAll));
  ok("[契约·结构] R16 启动时预热取直链的隐藏 webview",
    src.includes("// 预热「取直链」用的隐藏 webview")
    && /ensureHiddenWv\(\)\.catch\(\(\) => \{\}\); \}, 4000\);/.test(srcAll));
  ok("[契约·结构] R16 正文播放器命中缓存立刻出画面，不等网络",
    /hot = idm \? this\.playCached\(idm\) : null/.test(srcAll)
    && /video\.src = hot\.urls\[0\]/.test(srcAll)
    && /缓存直链，秒开/.test(srcAll));
  ok("[契约·结构] R16 file-open 防抖 400ms，先渲染笔记再开播放器",
    /_autoOpenTimer = setTimeout\(\(\) => \{\n\s+if \(this\.app\.workspace\.getActiveFile\(\) !== file\) return;/.test(srcAll));

  /* ---------------- R17 播放器控制条自动隐藏 ---------------- */
  ok("[契约·结构] R17 原生播放器：光标静止 1.5s 收起控制条",
    /idleTimer = setTimeout\(\(\) => \{ if \(!overBar && !dragging\) hideUi\(\); \}, 1500\);/.test(srcAll));
  ok("[契约·结构] R17 原生播放器：光标移出播放区立刻收起（文档级命中测试）",
    /const hideUi = \(\) => \{ clearTimeout\(idleTimer\); wrap\.addClass\("vns-ui-idle"\); \};/.test(srcAll)
    && /if \(!inWrap\(ev\)\) \{/.test(srcAll)
    && /if \(!wrap\.classList\.contains\("vns-ui-idle"\)\) hideUi\(\);/.test(srcAll));
  ok("[契约·结构] R17b 右侧播放器控制条默认可见，只有 idle 才隐藏（不再依赖 hover/focus 才显形）",
    /\.vns-ctl \{[^}]*opacity: 1;/.test(css)
    && /\.vns-player\.vns-ui-idle \.vns-ctl \{ opacity: 0;/.test(css)
    && /wakeUi\(\); \/\/ 打开时先显示/.test(srcAll));
  ok("[契约·结构] R17 指针停在控制条上时不收起",
    /bar\.addEventListener\("mouseenter", \(\) => \{ overBar = true;/.test(srcAll)
    && /bar\.addEventListener\("mouseleave", \(\) => \{ overBar = false; wakeUi\(\); \}\);/.test(srcAll));
  ok("[契约·结构] R17 webview 播放器控制条同样支持移出/静止收起",
    /wireWebviewCtlAutoHide\(bar\);/.test(srcAll)
    && /this\._wvIdleTimer = setTimeout\(hide, 1500\);/.test(srcAll)
    && /stage\.addEventListener\("mouseleave", \(\) => \{ if \(this\._wvHide\) this\._wvHide\(\); \}\);/.test(srcAll));
  ok("[契约·结构] R17 隐藏是靠 CSS 类切换，不再用 :hover 强行常显",
    /\.vns-stage\.vns-wv-idle \.vns-wv-ctl \{/.test(css)
    && !/\.vns-player:hover \.vns-ctl/.test(css)
    && /\.vns-player\.vns-ui-idle \.vns-ctl \{ opacity: 0;/.test(css));

  /* ---------------- R18 正文播放器：去掉原生控件，自绘进度条 ---------------- */
  ok("[契约·结构] R18 正文播放器不再用原生 controls",
    /const video = stage\.createEl\("video", \{ attr: \{ playsinline/.test(srcAll)
    && !/createEl\("video", \{ attr: \{ controls:/.test(srcAll)
    && /out\.nativeControls === false/.test(srcAll));
  ok("[契约·结构] R18 自绘进度条 + 播放/静音/全屏三个按钮",
    /\.vns-note-ctl/.test(srcAll) && /\.vns-note-prog-fill/.test(srcAll)
    && /createEl\("button", \{ cls: "vns-note-btn"/.test(srcAll));
  ok("[契约·结构] R18 正文控制条同样 1.5s / 移出自隐藏，悬停控制条不收",
    /idleTimer = setTimeout\(\(\) => \{ if \(!overCtl && !dragging\) hideCtl\(\); \}, 1500\);/.test(srcAll)
    && /if \(!stage\.classList\.contains\("is-ctl-idle"\)\) hideCtl\(\);/.test(srcAll)
    && /ctl\.addEventListener\("mouseenter", \(\) => \{ overCtl = true;/.test(srcAll));
  ok("[契约·结构] R18 正文控制条隐藏态有 CSS，键盘 focus-within 仍显形",
    /\.vns-note-player \.vns-note-stage\.is-ctl-idle \.vns-note-ctl \{/.test(css)
    && /\.vns-note-player \.vns-note-ctl:focus-within \{ opacity: 1;/.test(css));
  ok("[契约·结构] R20 正文控制条用文档级命中测试唤醒，且打开时先显示",
    /const doc = stage\.ownerDocument \|\| document;/.test(srcAll)
    && /doc\.addEventListener\("mousemove", onDocMove, true\);/.test(srcAll)
    && /if \(!inStage\(ev\)\) \{/.test(srcAll)
    && !/stage\.addClass\("is-ctl-idle"\);\n\s+paint\(\);/.test(srcAll)
    && /wakeCtl\(\); \/\/ 打开笔记时先显示/.test(srcAll));
  ok("[契约·结构] R20 右侧播放器同样用文档级命中测试（只绑在容器上会漏事件）",
    /const docUi = wrap\.ownerDocument \|\| document;/.test(srcAll)
    && /docUi\.addEventListener\("mousemove", onDocMoveUi, true\);/.test(srcAll));
  ok("[契约·结构] R19 视频被点中后拿焦点，不能让控制条常显（焦点只在控制条内部才显形）",
    !/\.vns-note-stage:focus-within \.vns-note-ctl/.test(css)
    && !/\.vns-player:focus-within \.vns-ctl/.test(css)
    && /\.vns-ctl:focus-within/.test(css));

  /* ---------------- N. 网盘分享链接识别 ---------------- */
  {
    const lib = new Function(`${sliceFn("extractUrl")}\n${sliceFn("netdiskSite")}\n${sliceFn("netdiskShare")}\n${sliceFn("douyinIdOf")}\n${sliceFn("detectLink")}\nreturn { detectLink };`)();
    const a = lib.detectLink("https://pan.baidu.com/s/{{SECRET_kpngg83i}}?pwd=5m3c");
    ok("[契约·结构] N1 百度分享链接识别为网盘，提取码留在链接里",
      a.kind === "netdisk" && a.pwd === "5m3c" && /[?&]pwd=5m3c$/.test(a.url), JSON.stringify(a));
    const b = lib.detectLink("通过百度网盘分享的文件：演示.mp4\n链接：https://pan.baidu.com/s/{{SECRET_kpngg83i}}\n提取码：5m3c");
    ok("[契约·结构] N2 分享文案里的提取码拼进 ?pwd=",
      b.kind === "netdisk" && b.pwd === "5m3c" && /[?&]pwd=5m3c$/.test(b.url), JSON.stringify(b));
    const c = lib.detectLink("pan.baidu.com/s/{{SECRET_kpngg83i}}#pwd=abcd");
    ok("[契约·结构] N3 没写协议头、提取码在 # 后面也能识别",
      c.kind === "netdisk" && c.pwd === "abcd" && c.url === "https://pan.baidu.com/s/{{SECRET_kpngg83i}}?pwd=abcd", JSON.stringify(c));
    ok("[契约·结构] N4 其他网盘仍归 netdisk", lib.detectLink("https://pan.quark.cn/s/abcdef12345678").kind === "netdisk");
    ok("[契约·结构] N5 网盘走内嵌浏览器，不再丢给正文阅读视图",
      /if \(link\.kind === "netdisk"\) \{\n\s+this\.urlInput\.value = link\.url;/.test(srcAll)
      && /this\.plugin\.isBaiduPlayUrl\(link\.url\)/.test(srcAll)
      && /this\.mountWebview\(link, startAt\);/.test(srcAll)
      && /if \(\["web", "weixin"\]\.includes\(link\.kind\)\) \{/.test(srcAll));
    ok("[契约·结构] N6 内嵌播放器也有倍速：改的是 guest 里 <video>.playbackRate",
      /this\.wvRateBtn = mk\(/.test(srcAll)
      && /if \(v\) v\.playbackRate = \$\{r\};/.test(srcAll)
      && /cycleWvRate\(\) \{/.test(srcAll));
  }

  /* ---------------- N7. 网盘 HLS 播放列表改写 ---------------- */
  {
    const rewrite = new Function(`${sliceFn("rewriteHlsPlaylist")}\nreturn rewriteHlsPlaylist;`)();
    const base = "https://pan.baidu.com/api/streaming?path=%2Fa.mp4&type=M3U8_AUTO_1080";
    const wrap = (u) => "/hls?u=" + encodeURIComponent(u);
    const text = [
      "#EXTM3U",
      "#EXT-X-TARGETDURATION:10",
      "#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"",
      "seg1.ts",
      "https://gzct06.baidupcs.com/video/x/2.ts",
      "#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"subs\",URI=\"https://yqall06.baidupcs.com/sub/srt\"",
      "",
      "#EXT-X-ENDLIST",
    ].join("\n");
    const out = rewrite(text, base, wrap);
    const lines = out.split("\n");
    ok("[契约·结构] N7a 分片相对地址按 m3u8 的地址补全并改写",
      lines[3] === "/hls?u=" + encodeURIComponent("https://pan.baidu.com/api/seg1.ts"), lines[3]);
    ok("[契约·结构] N7b 绝对分片地址照样改写",
      lines[4] === "/hls?u=" + encodeURIComponent("https://gzct06.baidupcs.com/video/x/2.ts"), lines[4]);
    ok("[契约·结构] N7c 标签行保留，URI=\"…\" 里的地址也改写",
      lines[2] === "#EXT-X-KEY:METHOD=AES-128,URI=\"/hls?u=" + encodeURIComponent("https://pan.baidu.com/api/key.bin") + "\""
      && lines[5].startsWith("#EXT-X-MEDIA:") && lines[5].includes("/hls?u=https%3A%2F%2Fyqall06"), lines[2] + " | " + lines[5]);
    ok("[契约·结构] N7d 注释和空行原样保留", lines[0] === "#EXTM3U" && lines[6] === "" && lines[7] === "#EXT-X-ENDLIST");
    ok("[契约·结构] N7e 播放列表走本机 /hls，且 hls.js 是懒加载的外部资源",
      /const hlsTarget = u\.pathname === "\/hls" \? u\.searchParams\.get\("u"\)/.test(srcAll)
      && /rewriteHlsPlaylist\(body\.toString\("utf8"\), hlsTarget/.test(srcAll)
      && /async ensureHlsJs\(\)/.test(srcAll)
      && /hls\.light\.min\.js/.test(srcAll));
    // 网盘「在线播放」地址的路径在 hash 里，必须原样保留（N1~N3 那套「切 hash」会把路径切掉）
    const dl = new Function(`${sliceFn("extractUrl")}\n${sliceFn("netdiskSite")}\n${sliceFn("netdiskShare")}\n${sliceFn("douyinIdOf")}\n${sliceFn("detectLink")}\nreturn { detectLink };`)();
    const playUrl = "https://pan.baidu.com/play/video#/video?path=%2Fa%2Fb.mp4&t=0";
    const play = dl.detectLink(playUrl);
    ok("[契约·结构] N8 play/video 地址识别为网盘且保留 #/video?path=…",
      play.kind === "netdisk" && play.url === playUrl, JSON.stringify(play));
    ok("[契约·结构] N9 网盘固定走插件播放器直连（设置页不再有开关），百度网盘登录行提示未登录试看 90 秒",
      /netdiskNative: true/.test(srcAll)
      && !/toggle\("play", "网盘视频用插件播放器直连"/.test(srcAll)
      && /未登录只能试看 90 秒/.test(srcAll)
      && /isBaiduPlayUrl\(link\.url\)\) \{ this\.tryNetdiskNative\(link, startAt, "play"\)/.test(srcAll)
      && /isBaiduShareUrl\(link\.url\)\) \{ this\.tryNetdiskNative\(link, startAt, "share"\)/.test(srcAll)
      && !/sub\("play", "网盘链接"/.test(srcAll));
    ok("[契约·结构] N10 分享链接自动化：只认本人分享 + 同名视频文件，否则退回内嵌浏览器",
      /async resolveBaiduShareToHls\(shareUrl, hintName, timeoutMs\)/.test(srcAll)
      && /b\.indexOf\('取消分享'\) >= 0/.test(srcAll)
      && /String\(f\.server_filename\) === \$\{JSON\.stringify\(name\)\}/.test(srcAll)
      && /if \(!hits\.length \|\| !hits\[0\]\.path\) return null;/.test(srcAll)
      && /isBaiduShareUrl\(url\) \{/.test(srcAll)
      && /文件\\s\*\[:：\]\\s\*\(\[\^\\n\\r\]\+\?/.test(srcAll));
  }

  /* ---------------- N11. 转录结果质量闸门 ---------------- */
  {
    const bad = new Function(`${sliceFn("transcriptLooksBad")}\nreturn transcriptLooksBad;`)();
    ok("[契约·结构] N11a 只识别出一两个词的「ooo」对长视频判为坏结果", bad([[0, "ooo"]], 48) === true);
    ok("[契约·结构] N11b 正常转录不算坏", bad([[0, "这一集讲省考的申论结构"], [8, "先看评分标准再看范文"]], 48) === false);
    ok("[契约·结构] N11c 短视频的一两段是正常", bad([[0, "哦"]], 12) === false);
    ok("[契约·结构] N11d 空结果交给原有分支处理", bad([], 48) === false && bad(null, 48) === false);
    ok("[契约·结构] N11e 坏结果不进面板、笔记里写明原因",
      /if \(!transcript\.length \|\| bad\) \{/.test(srcAll)
      && /这篇只有文案：平台没有字幕，本地转录这次也没拿到可用内容/.test(srcAll)
      && /多半拿到的是占位片或广告音轨/.test(srcAll));
  }

  /* ---------------- N12. 画面笔记 / 字幕转写 ---------------- */
  {
    const hash = new Function(`${sliceFn("frameHash")}\nreturn frameHash;`)();
    const dist = new Function(`${sliceFn("frameHashDistance")}\nreturn frameHashDistance;`)();
    const same = Buffer.alloc(64, 10);
    const diff = Buffer.alloc(64, 10);
    for (let i = 0; i < 32; i += 1) diff[i] = 250;
    ok("[契约·结构] N12a 同一画面的指纹距离为 0", dist(hash(same), hash(same)) === 0);
    ok("[契约·结构] N12b 画面变化时指纹距离明显变大", dist(hash(same), hash(diff)) > 20, String(dist(hash(same), hash(diff))));
    ok("[契约·结构] N12c 指纹长度不对时按「完全不同」处理", dist([], hash(same)) === 64 && dist(hash(same), null) === 64);

    const clean = require(path.join(ROOT, "src", "lib", "text.js")).cleanSubtitleLine;
    ok("[契约·结构] N12d 字幕占位行被清掉", clean("-") === "" && clean("无字幕") === "" && clean("no subtitles") === "");
    ok("[契约·结构] N12e 中文之间被插的空格会被去掉", clean("文 件 与 链 接") === "文件与链接");
    ok("[契约·结构] N12f 正常字幕原样保留（英文空格不动）", clean(" 用 KV Cache 省显存 ") === "用 KV Cache 省显存");

    ok("[契约·结构] N12g 读画面文字：变化点抽帧 + 本地 OCR + 直接成笔记（无视觉模型、无截图）",
      /async generateVisualNote\(link, opts\)/.test(srcAll)
      && /async sceneChangeTimes\(src, dur, budget\)/.test(srcAll)
      && /await this\.ocrFrameTimeline\(frames, report\)/.test(srcAll)
      && /finishFrameTextNote\(link, opts, rows, 1280\)/.test(srcAll)
      && !/describeFrame|saveFrameImage\(link, rows/.test(srcAll));
    ok("[契约·结构] N12h 字幕转写：只走本地 OCR（底部字幕区 + 去重）",
      /async generateSubtitleNote\(link, opts\)/.test(srcAll)
      && /cropBottom: 0\.24/.test(srcAll)
      && /if \(this\.settings\.localOcr !== false && await this\.localOcrReady\(\)\)/.test(srcAll)
      && /rows = dedupeSubtitleRows\(await this\.ocrSubtitleFrames\(src, dur, frameOpts, report\)\)/.test(srcAll)
      && /brightMaskXor\(prevHash, g\) < 0\.3/.test(srcAll)
      && /savePanelData\(link, \{ title: meta\.title, overview: splitSummary\(summary\)\.overview, transcript, source: "字幕识别" \}\);/.test(srcAll));
    ok("[契约·结构] N12i 播放器上只剩一个「生成笔记」按钮（无下拉箭头），另外两条走命令面板",
      /this\.noteBtn = actionBtn\("生成笔记", \(\) => this\.runGenerateNote\(\)/.test(srcAll)
      && /cmd\("visual-note"/.test(srcAll)
      && /cmd\("subtitle-note"/.test(srcAll)
      && !/this\.visualBtn = actionBtn/.test(srcAll)
      && !/this\.subtitleBtn = actionBtn/.test(srcAll)
      && !/showNoteMenu/.test(srcAll)
      && !/vns-btn-caret/.test(srcAll));

    /* 生成进度：阶段 / 进度条 / 已用时，以及「点了不重复跑」的闸门 */
    ok("[契约·结构] N12j 状态行有进度（阶段 + 进度条 + 已用时），且跑的时候按钮禁用",
      /beginProgress\(title\) \{/.test(srcAll)
      && /updateProgress\(ev\) \{/.test(srcAll)
      && /endProgress\(text\) \{/.test(srcAll)
      && /已用 \$\{fmtTime\(secs\)\}/.test(srcAll)
      && /if \(this\.noteJobs\.has\(key\)\) return;/.test(srcAll)
      && /vns-prog-fill/.test(srcAll));
    ok("[契约·结构] N12k 三种生成共用同一个外壳（按钮禁用 + 进度 + 收尾还原）",
      /async _runNoteJob\(title, run, url\) \{/.test(srcAll)
      && /runGenerateNote\(\)/.test(srcAll)
      && /this\.plugin\.generateNoteAuto\(link, url, this, onProgress, force \? \{ force: true \} : null\)/.test(srcAll)
      && /this\.plugin\.generateVisualNote\(this\.link, \{ player: this, onProgress \}\)/.test(srcAll)
      && /this\.plugin\.generateSubtitleNote\(this\.link, \{ player: this, onProgress \}\)/.test(srcAll));
    ok("[契约·结构] N12l 进度接进 importLink 的各个阶段",
      /report\(\{ stage: "解析链接" \}\)/.test(srcAll)
      && /report\(\{ stage: "读取页面信息" \}\)/.test(srcAll)
      && /report\(\{ stage: "找平台字幕" \}\)/.test(srcAll)
      && /report\(\{ stage: "本地转录（Whisper）" \}\)/.test(srcAll)
      && /report\(\{ stage: "写入笔记" \}\)/.test(srcAll)
      && /onProgress: report \}/.test(srcAll));
    ok("[契约·结构] N12m 有真实百分比的两处：分段提炼与逐字稿校对",
      /report\(\{ stage: "分段提炼", done: doneChunks, total: chunks\.length \}\)/.test(srcAll)
      && /onProgress\(\{ stage: "校对逐字稿", done: doneBatches, total: batches\.length \}\)/.test(srcAll));
    ok("[契约·结构] N12n 一个按钮自动挑路：探音轨 → 平台字幕 → Whisper → 字幕/画面",
      /async generateNoteAuto\(link, url, player, onProgress, extra\)/.test(srcAll)
      && /const mode = String\(this\.settings\.noteMode \|\| "auto"\);/.test(srcAll)
      && /if \(mode === "transcript"\) return this\.importLink\(url, Object\.assign\(\{\}, base, \{ noteSource: "转录（手动指定）" \}\)\);/.test(srcAll)
      && /const hasAudio = player\?\.link === link && player\.audioEl \? true : src \? await this\.hasAudioStream\(src\) : true;/.test(srcAll)
      // 无音轨改成「只抄画面字幕（本地 OCR），抄不到就报错」，不再自动走画面笔记
      && /if \(!hasAudio\) \{[\s\S]{0,900}?report\(\{ stage: "没有音轨，先看画面里有没有字幕" \}\);/.test(srcAll)
      && /probeBurnedSubtitles\(src, srcDur\)/.test(srcAll)
      && /generateSubtitleNote\(link, Object\.assign\(\{ player, onProgress: report \}, extra \|\| \{\}\)\)/.test(srcAll)
      && /throw new Error\("这个视频没有音轨、画面里也没有读到字幕/.test(srcAll)
      && !/report\(\{ stage: "没有音轨，改读画面" \}\);/.test(srcAll)
      && /transcript: subs, noteSource: "平台字幕" \}/.test(srcAll)
      && /transcript: tr, noteSource: "本地转录" \}/.test(srcAll)
      && /await this\.probeBurnedSubtitles\(src, dur\)/.test(srcAll)
      && /async hasAudioStream\(src\)/.test(srcAll)
      && /async probeBurnedSubtitles\(src, dur\)/.test(srcAll)
      && /Array\.isArray\(opts\.transcript\) && opts\.transcript\.length/.test(srcAll));
    ok("[契约·结构] N12o 自动挑路时不再重复跑转录（importLink 接受现成 transcript）",
      /transcript = opts\.transcript;/.test(srcAll)
      && /this\.plugin\.generateNoteAuto\(link, url, this, onProgress, force \? \{ force: true \} : null\)/.test(srcAll));

    /* 健壮性：外部进程超时 / 限流退避 / 缓存上限 / 凭据加密 */
    ok("[契约·结构] N13a yt-dlp 抓字幕有超时（不然网络卡住会永久挂起）",
      /await runProcess\(this\.ytDlpCmd\(\), args, tmp, 90 \* 1000\);/.test(srcAll));
    ok("[契约·结构] N13b 模型接口 429/5xx 会等一会儿重试一次",
      /if \(\/模型接口 \(429\|500\|502\|503\|504\)\\b\/\.test\(msg\)\) \{/.test(srcAll)
      && /await new Promise\(\(r\) => setTimeout\(r, wait\)\);/.test(srcAll));
    ok("[契约·结构] N13c 笔记请求默认超时 180s（6000 token 在慢模型上 120s 不够）",
      /const timeoutMs = opts\.timeoutMs \|\| 180000;/.test(srcAll));
    ok("[契约·结构] N13e 抖音 Cookie 和 API Key 一样加密落盘",
      /const SECRET_FIELDS = \["llmApiKey", "douyinCookieHeader", "biliCookies"\];/.test(srcAll)
      && /const SECRET_DROP_IF_UNSAFE = new Set\(\["llmApiKey"\]\);/.test(srcAll)
      && /data\[f\] = v;\n\s+console\.debug\("\[vns\] 拿不到系统钥匙串，Cookie 以明文落盘"/.test(srcAll));

  /* ---------------- 安全加固（2026-12-14 审查后） ---------------- */
  ok("SEC1 B站 Cookie 整体序列化后加密，读回时还原成对象",
    /const SECRET_OBJECT_FIELDS = new Set\(\["biliCookies"\]\)/.test(srcAll)
    && /function secretFromPlain\(field, plain\)/.test(srcAll)
    && /function secretToPlain\(field, value\)/.test(srcAll)
    && /else this\.settings\[f\] = secretFromPlain\(f, plain\);/.test(srcAll)
    && /const enc = encryptSecret\(plain\);/.test(srcAll));
  ok("SEC2 外链只放行 http / https / mailto",
    srcAll.includes("/^(https?|mailto):$/i.test(u.protocol)")
    && (srcAll.match(/openExternal\(/g) || []).length === 1
    && srcAll.includes("openExternalSafe(a.getAttribute(\"href\"))"));
  ok("SEC3 正文清洗：去 base/math/template，图片 src 拒 data:",
    /link,meta,base,form,input,textarea,select,button,svg,video,audio,canvas,math,template"/.test(srcAll)
    && /\(javascript\|data\):\/i\.test\(src\)/.test(srcAll)
    && !/wrap\.innerHTML = clean;/.test(srcAll));
ok("[契约·结构] N13f 抽帧步长会拉大以覆盖整段（长视频不再只抽到前几分钟）",
/const step = Math\.max\(wantStep, \(Number\(dur\) \|\| 0\) \/ maxFrames\);/.test(srcAll)
&& /const wantStep = Math\.max\(0\.6, Math\.min\(4, Number\(opts\.step\)/.test(srcAll)
&& /Math\.max\(10, Math\.min\(1200, Math\.ceil\(dur \/ wantStep\)\)/.test(srcAll));   // 1.11.2 上限 120→1200（超长才提示并放大步长）
    ok("[契约·结构] N13g 转录失败分得清「没人声」和「下载坏了」，并带出实际听到的那句",
      /这个视频基本没有人声/.test(srcAll) && /只听到「\$\{sample\}」/.test(srcAll)
      && !/多半拿到的是占位片或广告音轨`\);/.test(srcAll)
      && /const quiet = !!\(opts && opts\.quiet\);/.test(srcAll)
      && /\{ quiet: true \}/.test(srcAll));
    
    /* P0：入口统一到自动挑路 + 先读面板缓存 + 标注实际走的路径 */
    ok("[契约·结构] N14a 贴链接 / 剪贴板 / vns:// 都走 importLinkAuto（和播放器同一套挑路）",
      /async importLinkAuto\(rawUrl\)/.test(srcAll)
      && /new UrlModal\(this\.app, \(u\) => this\.importLinkAuto\(u\)\)/.test(srcAll)
      && /await this\.importLinkAuto\(text\.trim\(\)\)/.test(srcAll)
      && /params\.cmd === "import" && params\.u\) \{\n\s+const safe = await this\.sanitizeProtocolUrl/.test(srcAll)
      && /await this\.importLinkAuto\(safe\); return;/.test(srcAll));
    /* ---------------- R23 逻辑漏洞审计后的加固（用 includes 断言，避免正则转义坑） ---------------- */
ok("R23 协议入口只放行 http(s)、库内文件与已存在的本地媒体文件",
src.includes("async sanitizeProtocolUrl(raw)")
&& src.includes('if (!/^[A-Za-z]:[\\\\/]|^\\\\\\\\|^\\//.test(u)) return \"\";')
&& src.includes("if (af instanceof TFile) return af.path;")
&& src.includes("if (!media || !nodeFs || !nodeFs.existsSync(abs)) return \"\";"));
  ok("R23 封面 id 白名单化、清理只删封面目录内文件",
    src.includes('.replace(/[^0-9A-Za-z_-]/g, \"\").slice(0, 64)')
    && src.includes('p.startsWith(base) && !p.includes(\"..\")'));
  ok("R23 封面索引原子写 + 保存中置脏补写",
    src.includes("if (this._coverIdxSaving) { this._coverIdxDirty = true; return; }")
    && src.includes("await writeTextAtomic(ad, this.coverIndexPath()")
    && src.includes("if (this._coverIdxDirty) { this._coverIdxDirty = false; this.saveCoverIndex(); }"));
  ok("R23 自检导出设置页前给 API Key 打码",
    src.includes('safeHtml = safeHtml.split(secret).join("***")')
    && src.includes('type="password"[^>]*value=")[^"]*(")/gi'));
  ok("R23 hls.js 工厂能取到类本体（UMD 直接挂 module.exports）",
    src.includes('typeof __m === "function" ? __m : (__m.Hls || __m.default)'));
  ok("R23 hls.js 加载前校验 SHA-256",
    src.includes("const HLS_LIGHT_SHA = \"") && src.includes("if (hlsSha !== HLS_LIGHT_SHA) {"));
  ok("R23 /local 放行集合有 64 条上限", src.includes("this._localAllowed.size > 64"));
  ok("R23 yt-dlp 参数用 -- 分隔 URL", src.includes('extraArgs, \"--\", url]'));
  ok("R23 抽帧宽度钳制在 480~1920",
    readFileSync("src/visual.js", "utf8").includes("const vfW = Math.max(480, Math.min(1920, parseInt(opts.width, 10) || 1280));"));
  ok("R23 失败清单弹窗改走插件串行队列",
    readFileSync("src/modules/90-failures.js", "utf8").includes("await this.plugin.removeFavFailure(f)")
    && readFileSync("src/modules/90-failures.js", "utf8").includes("await this.plugin.clearFavFailures()")
    && src.includes("async clearFavFailures() {"));
  ok("R23 自动翻译真的会跑（不再只是开关）",
    src.includes("this.maybeAutoTranslateNote(file).catch(() => {})")
    && src.includes("async maybeAutoTranslateNote(file) {"));
  ok("R23 死设置已删（附件目录 / biliNativeQn）",
    !readFileSync("src/modules/00-constants.js", "utf8").includes("favAttachFolder")
    && !readFileSync("src/modules/00-constants.js", "utf8").includes("biliNativeQn"));
  ok("R23 命令习惯标签补齐",
    ["capture-frame", "video-index", "export-anki", "ask-video", "visual-note", "subtitle-note", "open-failures", "vns-help", "vns-onboarding", "vns-templates"]
      .every((k) => readFileSync("src/modules/00-constants.js", "utf8").includes('\"' + k + '\":')));
  ok("R23 老配置里的死设置键会被清掉（不只是新默认值里没有）",
    src.includes("delete this.settings.favAttachFolder") && src.includes("delete this.settings.biliNativeQn"));
  ok("R23 asr 不再写只读字段",
    !readFileSync("src/asr.js", "utf8").includes("lastAsrDevice =")
    && !readFileSync("src/asr.js", "utf8").includes("lastProofread ="));

  ok("[契约·结构] N14b 自动挑路先读面板缓存（不再每次重跑 Whisper）",
      /const cached = await this\.loadPanelData\(link\)\.catch\(\(\) => null\);/.test(srcAll)
      && /report\(\{ stage: "复用上次的转录" \}\)/.test(srcAll)
      && /noteSource: "复用缓存"/.test(srcAll));
    ok("[契约·结构] N14c 每条路径都标注来源，面板上显示「来自X」",
      /noteSource: "平台字幕"/.test(srcAll) && /noteSource: "本地转录"/.test(srcAll)
      && /noteSource: "网页正文"/.test(srcAll) && /noteSource: "本地文件"/.test(srcAll)
      && /source: "字幕识别"/.test(srcAll) && /source: "画面文字（本地OCR）"/.test(srcAll)
      && /source: String\(\(opts && opts\.noteSource\) \|\| ""\)\.trim\(\)/.test(srcAll)
      && /text: `来自\$\{data\.source\}`/.test(srcAll));

    /* P2：本地 OCR 抄字幕（0 token） */
    ok("[契约·结构] N15a 字幕转写只走本地 OCR（不再退回视觉模型）",
      /async localOcrReady\(\)/.test(srcAll)
      && /const OCR_PROBE = \[/.test(srcAll)
      && /'rapidocr', 'rapidocr_onnxruntime'/.test(srcAll)
      && /async ocrSubtitleFrames\(src, dur, opts, onProgress\)/.test(srcAll)
      && /"--ocr", "--images"/.test(srcAll)
      && !/readSubtitleFrame/.test(srcAll)
      && /只读画面文字，不调用视觉模型/.test(srcAll));
    ok("[契约·结构] N15b 判「画面里有没有字幕」也只认本地 OCR",
      /const rows = await this\.ocrSubtitleFrames\(src, total, \{ maxFrames: 3, /.test(srcAll)
      && !/if \(!this\.visualModelName\(\)\) return false;/.test(srcAll));
    ok("[契约·结构] N15c 本地 OCR 固定开启（不再有设置开关）+ 安装按钮仍在",
      /localOcr: true/.test(srcAll)
      && !/"用本地 OCR 读画面文字", "localOcr"/.test(srcAll)
      && /async installOcrDeps\(\)/.test(srcAll)
      && /\["rapidocr", "rapidocr-onnxruntime"\]/.test(srcAll));
    ok("[契约·结构] N15d 抽帧支持 pathsOnly（OCR 用，不转 base64、临时目录留给调用方删）",
      /frames\.push\(opts\.pathsOnly \? \{ t, path: png \}/.test(srcAll)
      && /if \(!opts\.pathsOnly\) \{/.test(srcAll));

    /* P1：VAD 前置探测 / 可强制生成方式 / 收藏条单条兜底 */
    ok("[契约·桥接] N16a 桥接层先用 VAD 判有没有人声，没人声就不加载识别模型",
      /from faster_whisper\.vad import get_speech_timestamps, VadOptions/.test(pySrc)
      && /"no_speech": True/.test(pySrc)
      && /speech_sec < max\(1\.0, total_sec \* 0\.03\)/.test(pySrc)
      && /if \(parsed\.no_speech\) \{/.test(srcAll)
      && /只测到 \$\{speech\.toFixed\(1\)\}s 人声/.test(srcAll));
    ok("[契约·桥接] N16a2 桥接层支持本地 OCR 模式（--ocr / --images）与常驻模式（--serve）",
      /def ocr_dir\(paths, lang="ch", engine=None, generation=None\)/.test(pySrc)
      && /ap\.add_argument\("--ocr", action="store_true"/.test(pySrc)
      && /"--images", nargs="\*"/.test(pySrc)
      && /from rapidocr_onnxruntime import RapidOCR/.test(pySrc)
      && /from rapidocr import RapidOCR/.test(pySrc)
      && /def load_ocr\(\)/.test(pySrc)
      && /def ocr_frame_text\(engine, generation, path\)/.test(pySrc)
      && /def serve\(\)/.test(pySrc)
      && /ap\.add_argument\("--serve", action="store_true"/.test(pySrc)
      && /def get_model\(name, want, cache=None\)/.test(pySrc));
    ok("[契约·结构] N16b 生成方式固定自动判断：下拉撤下设置页，管线仍按 auto 走",
      // noteMode 默认值已由 behavior.cjs 覆盖，这里只守「设置页不再给下拉」
      !/selectSetting\("note", "生成方式", "noteMode"/.test(srcAll)
      && /if \(mode === "visual" && isVideo\)/.test(srcAll));
    ok("[契约·结构] N16c 抖音收藏单条生成固定兜底到画面笔记（批量不动）",
      /favSmartRoute: true/.test(srcAll)
      && /!transcript\.length && opts\.smart === true/.test(srcAll)
      && /smart: true,   \/\/ 单条生成/.test(srcAll)
      && !/"转录不到人声时读画面文字"/.test(srcAll));

    /* 收尾优化：OCR 单进程（实测并行更慢）/ 空白帧跳过 / 进度独立存 / 缓存键 / 本地 OCR 复用 */
    ok("[契约·结构] N17a 本地 OCR 固定一次调用（实测拆多进程反而慢 58%）",
      /const rows = await this\.runOcrBatch\(frames\.map\(\(f\) => f\.path\), report\);/.test(srcAll)
      && /实测：拆成多进程反而更慢/.test(srcAll)
      && !/const shards = Math\.max/.test(srcAll));
    ok("[契约·结构] N17b 纯色字幕帧直接跳过，不浪费 OCR",
      /if \(g\.length && hi - lo < 32\) \{/.test(srcAll));
    ok("[契约·结构] N17c 播放位置单独存 .vns/play-progress.json（不再每 5 秒重写 data.json）",
      /progressFilePath\(\) \{ return "\.vns\/play-progress\.json"; \}/.test(srcAll)
      && /async ensureProgressLoaded\(\)/.test(srcAll)
      && /this\._progressTimer = setTimeout\(\(\) => \{ this\.flushProgress\(\)/.test(srcAll)
      && /const all = this\._progress \|\| this\.settings\.playProgress \|\| \{\};/.test(srcAll)
      && !/all\[key\] = \{ t: Math\.floor\(t\)[\s\S]{0,200}await this\.saveSettings\(\)/.test(srcAll));
    ok("[契约·结构] N17d 摘要缓存键含深度笔记开关",
      /const deep = settings\.deepNotes !== false \? 1 : 0;/.test(srcAll)
      && /cheapModel\(settings, ""\), custom, deep,/.test(srcAll));
    ok("[契约·结构] N17e 图片 / PDF OCR 只走本地 OCR，读不出就报错（不按图计费）",
      /async ocrDataUrlLocal\(b64\)/.test(srcAll)
      && /const md = await this\.ocrDataUrlLocal\(b64\);/.test(srcAll)
      && /本地 OCR 没从这张图里读出文字/.test(srcAll)
      && !/data:image\/\$\{ext\};base64/.test(srcAll));
    ok("[契约·结构] N17f 读画面文字不再落库截图、不留 base64",
      !/picks\.has\(i\)/.test(srcAll)
      && !/rows\[i\]\.img = await this\.saveFrameImage/.test(srcAll)
      && /finishFrameTextNote\(link, opts, rows, 1280\)/.test(srcAll));

    /* 常驻 worker：模型只加载一次 */
    ok("[契约·结构] N18a 常驻 worker：转录与 OCR 都优先复用它，失败退回一次性进程",
      /async ensureAsrWorker\(\)/.test(srcAll)
      && /async asrWorkerCall\(req, timeoutMs, onWorkerLost = null\)/.test(srcAll)
      && /const viaWorker = await this\.asrWorkerCall\(workerReq, 30 \* 60 \* 1000, \{ workerLost: true \}\);/.test(srcAll)
      && /const viaWorker = await this\.asrWorkerCall\(\{ cmd: "ocr", images: paths \}/.test(srcAll)
      && /async finishAsrPayload\(parsed, link, onProgress, quiet\)/.test(srcAll));
    ok("[契约·结构] N18b worker 生命周期：空闲 10 分钟收掉、卸载时收掉、超时重启",
      /touchAsrWorkerIdle\(\) \{/.test(srcAll)
      && /setTimeout\(\(\) => \{ this\.stopAsrWorker\(\); \}, 10 \* 60 \* 1000\)/.test(srcAll)
      && /try \{ this\.stopAsrWorker\(\); \} catch \(e\) \{ \/\* ignore \*\/ \}/.test(srcAll)
      && /this\.stopAsrWorker\(\);\n\s+resolve\(onWorkerLost\);/.test(srcAll)
      && /proc\.stderr\.setEncoding\("utf8"\)/.test(srcAll));

    /* ---------------- O. 1.2.2 省 token：新逻辑的行为检查 ---------------- */
    const bx = new Function(`${sliceFn("brightMaskXor")}\nreturn brightMaskXor;`)();
    const W = 320 * 62;
    const strip = (seed) => { const b = Buffer.alloc(W, 60); for (let i = 0; i < 400; i += 1) b[(i * 997 + seed * 7919) % W] = 255; return b; };
    const stripA = strip(1), stripB = Buffer.from(stripA), stripC = strip(2);
    ok("[契约·结构] O1a 字幕条：同一句（微小差异）→ 差异比例低", bx(stripA, stripB) < 0.05, String(bx(stripA, stripB)));
    ok("[契约·结构] O1b 字幕条：换了字幕 → 差异比例高", bx(stripA, stripC) > 0.5, String(bx(stripA, stripC)));
    ok("[契约·结构] O1c 字幕条：没有亮像素 / 长度不一致 → 当作「不同」", bx(Buffer.alloc(W, 0), Buffer.alloc(W, 0)) === 0 && bx(null, stripA) === 1 && bx(Buffer.alloc(10, 255), stripA) === 1);

    const pick = new Function(`function fmtTime(s){return "[" + s + "]";}\n${sliceFn("pickRelevantTranscript")}\nreturn pickRelevantTranscript;`)();
    const rows = [[0, "开场白"], [10, "讲一下缓存怎么命中"], [20, "缓存失效的几种情况"], [30, "别的 unrelated"], [40, "结尾"]];
    const picked = pick(rows, "缓存什么时候失效");
    // 关键词：缓存 / 失效（「什么」「时候」被滤掉）。只有第 20 行同时命中 2 个 → 命中；
    // 带前后各一行上下文 → 10/20/30。第 10 行只有「缓存」1 个词，不算命中，只作为上下文出现
    ok("[契约·结构] O6a 提问：命中 ≥2 个关键词的行才算相关，并带上下各一行；疑问词不算关键词",
      ["[10]", "[20]", "[30]"].every((t) => picked.includes(t)) && !picked.includes("[0]") && !picked.includes("[40]"), picked);
    ok("[契约·结构] O6b 提问：一个词都不命中 → 返回空（调用方退回截断）", pick(rows, "xyzabc") === "");
    ok("[契约·结构] O6c 提问：只有单个 2 字词碰巧撞上不算相关", pick(rows, "别的呢") === "");

    const mig = new Function(`${(src.match(/const OLD_PROMPT_DEEP_TS =[\s\S]*?const OLD_PROMPT_TAIL = [^\n]*\n/) || [""])[0]}${sliceFn("migratePromptTemplates")}\nreturn migratePromptTemplates;`)();
    const oldTpl = "请只输出下面这些小节（没有内容的小节整节省略，不要写「无」）：\n## 概要\n3-5 句：主题是什么、结论是什么、能解决什么问题。让人不看视频也能明白。\n## 章节\n3-8 行，每行 `- [mm:ss] 小标题 — 一句话说明这一段讲了什么`，时间必须取自材料里出现过的 [mm:ss]，不要编造。\n## 要点\n6-10 条，每条 1-2 句，写具体观点/步骤/数字/结论，禁止「介绍了…」这类空话；每条以 [mm:ss] 开头，时间只能取自材料。\n## 概念\n2-6 行，每行 `- **术语**：一句话解释`（材料里出现的工具、方法、专有名词）。\n## 金句\n1-4 行，每行 `> 原话`（值得原样保留的判断或结论，必须是材料里的原话）。";
    const s1 = { promptDeep: oldTpl, promptDeepArticle: "" };
    ok("[契约·结构] O8a 模板迁移：设置里存的是旧内置模板（已删行动清单）→ 清空改用新模板", mig(s1) === true && s1.promptDeep === "" && s1.promptMerged === true);
    const s2 = { promptDeep: oldTpl + "\n## 行动清单\n2-5 行，每行 `- 看完能直接做的动作`。" };
    ok("[契约·结构] O8b 模板迁移：带行动清单的旧内置模板同样被替换", mig(s2) === true && s2.promptDeep === "");
    const s3 = { promptDeep: oldTpl.replace("3-5 句", "自定义的 7 句") };
    ok("[契约·结构] O8c 模板迁移：用户自己改过的模板原样保留", mig(s3) === false && /自定义的 7 句/.test(s3.promptDeep));
    const pd = promptData();
    ok("[契约·结构] O8d 新内置模板不再有章节 / 行动清单", !/## 章节|## 行动清单/.test(pd["deep-video"] + pd["deep-article"]) && /## 要点/.test(pd["deep-video"]));
      }


  /* ---------------- R22 入口收敛：2 个侧栏图标 + 分组命令 + 全部功能面板 ---------------- */
  {
    const moreSrc = fs.readFileSync("src/modules/70-more.js", "utf8");
    ok("[契约·结构] R22 侧栏只剩一个工作台图标（贴链接 / 收藏 / 知识库统一入口）",
      (src.match(/this\.addRibbonIcon\(/g) || []).length === 1
      && /addRibbonIcon\("layout-grid", "Video Note Studio 工作台", \(\) => this\.openWorkbench\(\)\)/.test(src)
      && /cmd\("open-workbench", "常用 · 打开工作台/.test(src)
      && /class VnsWorkbenchModal extends Modal/.test(srcAll));
    ok("[契约·结构] R22 命令按「常用 · / 高级 · / 兼容 ·」分组",
      (src.match(/常用 ·/g) || []).length >= 8
      && (src.match(/兼容 ·/g) || []).length >= 3
      && (src.match(/高级 ·/g) || []).length >= 12);
    const cmdIds = [...src.matchAll(/cmd\("([a-z0-9-]+)"/g)].map((m) => m[1]);
    const grouped = new Set([...moreSrc.matchAll(/cmd: "([a-z0-9-]+)"/g)].map((m) => m[1]));
    const missing = cmdIds.filter((id) => !grouped.has(id));
    ok("[契约·结构] R22「全部功能」面板覆盖所有命令（漏掉的就成孤儿入口）",
      cmdIds.length >= 25 && missing.length === 0, missing.join(","));
    ok("[契约·结构] R22 帮助弹窗用分组目录渲染，点击直接执行命令",
      /for \(const group of VNS_MORE_GROUPS\)/.test(src)
      && /executeCommandById\("video-note-studio:" \+ it\.cmd\)/.test(src));
  }

  /* ---------------- R28 提示词外置：prompts/*.md 是唯一来源 ---------------- */
  {
    const NAMES = ["deep-video", "deep-article", "system-note", "system-note-light", "system-ask", "system-book"];
    ok("[契约·结构] R28 提示词源文件齐全（prompts/*.md）",
      NAMES.every((n) => fs.existsSync(path.join(ROOT, "prompts", n + ".md"))));
    const data = promptData();
    ok("[契约·结构] R28 生成的数据模块含全部模板",
      NAMES.every((n) => typeof data[n] === "string" && data[n].length > 20));
    let synced = false;
    try {
      require("node:child_process").execFileSync(process.execPath, ["scripts/gen-prompts.mjs", "--check"], { cwd: ROOT, stdio: "pipe" });
      synced = true;
    } catch (e) { synced = false; }
    ok("[契约·结构] R28 生成数据与 prompts/*.md 同步（改 md 后忘了生成会红）", synced);
    const mainSrc = fs.readFileSync(SRC_PATH, "utf8");
    ok("[契约·结构] R28 主源码不再内联提示词正文",
      !/请只输出下面这些小节/.test(mainSrc) && !/你是严谨的中文视频笔记编辑/.test(mainSrc));
    ok("[契约·结构] R28 四个系统提示词都走常量",
      /content: SYSTEM_NOTE_LIGHT/.test(src) && /const sys = SYSTEM_NOTE;/.test(src)
      && /content: SYSTEM_ASK/.test(src) && /content: SYSTEM_BOOK/.test(src));
    const h = (t) => require("node:crypto").createHash("sha256").update(t).digest("hex").slice(0, 16);
    ok("[契约·结构] R28 模板文本与当前基线一致（改文案必须显式改测试，防止手滑漂移）",
      h(data["deep-video"]) === "d967ea49fd3e9e8d"
      && h(data["deep-article"]) === "90c7333098d58ccb"
      && h(data["system-note"]) === "028d27f3c1078f4b"
      && h(data["system-note-light"]) === "253db7075ff5f6a2"
      && h(data["system-ask"]) === "caa94b233201df0b"
      && h(data["system-book"]) === "1dea95016996eb7f");
  }

  /* ---------------- R44 笔记属性自动标签 ---------------- */
  {
    ok("R44 默认开：属性里带模型关键词（不再生成平台标签）",
      /autoTags !== false/.test(srcAll)
      && /for \(const k of \["autoSummarize", "deepNotes", "autoTags", "asrProofread"\]\) this\.settings\[k\] = true;/.test(srcAll)
      && !/platformTag/.test(srcAll)
      && /normalizeTags\(this\._tagSection\(parts && parts\.summary\), 6\)/.test(srcAll));
    ok("R44 「## 标签」不进正文，只进 frontmatter",
      /标\\s\*签\|tags\?/.test(srcAll)
      && /_tagSection\(summary\)/.test(srcAll));
    ok("R44 固定开启：开关撤下设置页，loadSettings 强制为真（旧配置里的 false 一并纠正）",
      /settings\.autoTags !== false/.test(srcAll)
      && /const tags = settings\.autoTags !== false \? 1 : 0;/.test(srcAll)
      && !/toggle\("note", "自动生成标签", "autoTags"/.test(srcAll)
      && /for \(const k of \["autoSummarize", "deepNotes", "autoTags", "asrProofread"\]\) this\.settings\[k\] = true;/.test(srcAll)
      && /this\.settings\.noteMode = "auto";/.test(srcAll));
    ok("R44 模板里有「## 标签」小节（视频与文章各一份）",
      /## 标签/.test(readFileSync("prompts/deep-video.md")) && /## 标签/.test(readFileSync("prompts/deep-article.md")));
  }
  /* ---------------- R30 成本行带提示词缓存命中率 ---------------- */
  {
    ok("[契约·结构] R30 成本行写缓存命中率（用户能自查缓存是否生效）",
      src.includes("缓存命中 ${hitPct}%") && src.includes("cachedNow"));
    ok("[契约·结构] R30 缓存命中率来自实测的 cached token（不是猜的）",
      src.includes("/ inpNow) * 100"));
  }

  /* ---------------- R34 按结构选段（1.8.5） ---------------- */
  ok("R34 有结构识别与块打分（标题 / 时间戳 / 结论 / 口水话）",
    /function materialBlocks\(text\)/.test(src)
    && /if \(b\.kind === "head"\) sc \+= 6/.test(src)
    && /点赞\|关注\|订阅\|转发\|三连\|小黄车\|评论区\|弹幕/.test(src));
  ok("R34 结构选段按分数挑、按原序输出并插省略标记",
    /function pickStructuredBlocks\(blocks, budget\)/.test(src)
    && /for \(const b of uniq\) \{/.test(src)
    && /［已省略约 " \+ gap \+ " 字］/.test(src));
  ok("R34 无结构材料退回 uniform；头尾各保 15%",
    /function pickUniformBlocks\(mid, midBudget\)/.test(src)
    && /const headLen = Math\.floor\(max \* 0\.15\)/.test(src)
    && /strategy: \(blocks\.length >= 4 && structural\) \? "structure" : "uniform"/.test(src));
  ok("R34 头尾保真段里的连续重复口播会折叠",
    /const head = collapseRepeats\(s\.slice\(0, headLen\)\)/.test(src));
  // 选段策略（structure / uniform）已由 behavior.cjs 的 budgetMaterial 真调用覆盖

  /* ---------------- R33 设置页分层：低频折叠（原「显示高级选项」总开关已删） ---------------- */
  // 2026-12-12 用户要求删掉总开关：想看点开就好，不需要全局开关替用户提前决定。
    ok("R33 折叠区一律默认收起（由用户自己点开）",
    /foldEl\.open = false;/.test(src));
  // 「连接细节」折叠块已删（里面只有 magpie 地址一项，用户要求直接显示）
  ok("R33 低频项收进折叠区（其他选项 / 直连服务 / 校对细节）",
    /sub\("note", "其他选项", "", \{ fold: true \}\)/.test(src)
    && !/sub\("api", "连接细节"/.test(src)
    && /text\("api", "magpie 地址", "magpieBaseUrl"/.test(src)
    && /sub\("api", "直连模型服务（OpenAI 兼容）", "不用 magpie/.test(src)
    && /sub\("asr", "校对细节"/.test(src));

  /* ---------------- R32 1.8.3：材料预算 + 提示词规则 ---------------- */
  {
    ok("R32 有材料预算函数与设置项（默认 26000）",
      /function budgetMaterial\(text, budget\)/.test(src) && /materialBudget: 26000/.test(src)
      && /materialBudget\(\) \{/.test(src));
    ok("R32 深度笔记先按预算裁剪再分段（并打印省略字数）",
      /const cut = budgetMaterial\(bodyRaw, this\.materialBudget\(\)\)/.test(src)
      && /已裁剪约 \$\{cut\.omitted\} 字/.test(src));
    ok("R32 设置页有材料预算输入框", /材料预算（字符）/.test(srcAll));
    ok("R32 系统提示词：短句/禁套话/推断标「推测：」",
      /不要「首先\/其次\/总的来说\/值得注意的是」这类过渡套话/.test(srcAll)
      && /必须以「推测：」开头/.test(srcAll));
    ok("R32 深度模板有「追问」小节与「按类型取重点」，并限制要点条数",
      /## 追问/.test(srcAll) && /按视频类型取重点/.test(srcAll) && /宁少勿滥，最多 10 条/.test(srcAll));
  }

  /* ---------------- R31 1.8.2：长度三档 / 温度可调 / 缺小节补一次 ---------------- */
  {
    // 默认值已由 behavior.cjs 直接断言 DEFAULT_SETTINGS；这里只守 token 档位映射
    ok("R31 长度档位的 token 映射（2500 / 6000 / 9000）",
      src.includes('const map = { short: 2500, standard: 6000, deep: 9000 };'));
    ok("R31 生成时用设置里的上限和温度，不再写死 6000/0.25",
      src.includes("maxTokens: noteMaxTokens(this.settings)")
      && src.includes("temperature: noteTemperature(this.settings)"));
    ok("R31 缺小节只补一次，且按 ## 计数（不绑死小节名）",
      src.includes("countSec(out) < 3") && src.includes("上一版缺少必要的小节")
      && src.includes('/^##[ \\t]+\\S/gm'));
    ok("R31 设置页有长度下拉与温度滑杆",
      src.includes('"笔记长度"') && src.includes('"笔记温度"')
      && src.includes("setLimits(0, 1, 0.05)"));
  }

﻿  /* ---------------- R37 B站分集 / 字幕落盘 / 笔记原地更新（1.9.3） ---------------- */
ok("[契约·结构] R37 B站分集：pagelist 取每集 cid，不再固定播 P1",
/async biliPageList\(link\)/.test(src)
&& /x\/player\/pagelist\?\$\{biliIdQuery\(bvid\)\}/.test(src)
&& /const pages = await this\.biliPageList\(link\);/.test(src)
&& /拿不到第 \$\{page\} 集的 cid/.test(src));
  // 分集键的真实取值（panelKey / subtitleVttPath）已由 behavior.cjs 断言，这里只守 wiring
  ok("[契约·结构] R37 分集缓存键隔离：panels 与字幕共用 linkCacheKey",
    /panelKey\(link\) \{\s*return linkCacheKey\(link\)/.test(src)
    && /subtitleVttPath\(link\) \{\s*return `\$\{this\.subsCacheDir\(\)\}\/\$\{subtitleFileName\(link\)\}`; \}/.test(src));
  ok("[契约·结构] R37 平台字幕落成 WebVTT 并挂成字幕轨",
    /await this\.saveSubtitleVtt\(link, raw\)/.test(src)
    && /async ensureSubtitleVtt\(link\)/.test(src)
    && /attr: \{ kind: "subtitles"/.test(src)
    && /toggleSubtitles\(\)/.test(src));
  ok("[契约·结构] R37 控制栏选集使用完整分集链接",
    /dropdown vns-ctl-parts/.test(src)
    && /row\.appendChild\(this.episodeSelect\)/.test(src)
    && /this.load\(this.episodeSelect.value\)/.test(src)
    && /fillBiliEpisodeSelect\(select, episodes, link\)/.test(src));
  ok("[契约·结构] R37 笔记去重 / 原地更新 / 覆盖前备份",
    /async writeAutoNote\(link, meta, md, opts\)/.test(src)
    && /已有笔记，已打开/.test(src)
    && /mergeAutoRegion\(before,/.test(src)
    && /await this\.backupNote\(hit, before\)/.test(src)
    && /wrapAutoBlock\(body\.join/.test(src));
  ok("[契约·结构] R37 Canvas 复用同名文件：只换插件节点，保留用户节点",
    /const basePath = normalizePath\(`\$\{folder\}\/\$\{slug\(title\)\}-拆解\.canvas`\)/.test(src)
    && /mergeCanvas\(prev, nodes, edges\)/.test(src)
    && /CANVAS_PLUGIN_PREFIX/.test(src));
  ok("[契约·结构] R37 已有笔记时按钮变「重新生成笔记」",
    /updateNoteBtn\(\) \{/.test(src) && /重新生成笔记/.test(src));

  /* ---------------- R39 子系统模块的依赖注入（1.9.3 回归） ---------------- */
  // visual.js / asr.js 是独立模块（require 后传入 h），拿不到入口作用域的函数；
  // 少注入一个 vnsNotice，读画面文字 / 字幕转写就会在运行时 ReferenceError。
  {
    // visual.js / asr.js 不在 src/modules 里（是 require 进来的独立模块），要单独读文件
    const subMods = ["src/visual.js", "src/asr.js"].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8"));
    ok("[契约·结构] R39 子模块用到的 vnsNotice 已注入 SUBSYS_TOOLS",
      /const SUBSYS_TOOLS = \{[\s\S]*?\bvnsNotice\b/.test(src)
      && subMods.every((t) => /const \{[\s\S]*?\bvnsNotice[\s\S]*?\} = h;/.test(t)));
  }

  /* ---------------- R40 收藏墙计数文案（1.9.4） ---------------- */
  ok("[契约·结构] R40 收藏墙计数统一走 favCountLabel（不再手拼「共 N 条」）",
    /function favCountLabel\(count, total\)/.test(src)
    && (src.match(/favCountLabel\(this\.items\.length, this\.total\)/g) || []).length >= 5
    && !/\$\{this\.items\.length\} 条\$\{this\.total/.test(src));

  /* ---------------- R41 收藏笔记：标记 + 去重 + 原地更新（1.9.4） ---------------- */
  // 收藏笔记的自动区段/标签已由 behavior.cjs 真调用验证（buildFavNote）
  ok("[契约·结构] R41 收藏批量走统一写入口（dedupe + force）",
    /const written = await this\.writeAutoNote\(/.test(src)
    && /dedupe: true, force: !!\(opts && opts\.force\)/.test(src)
    && /dedupe: true,                       \/\/ 同一个视频只留一篇笔记/.test(src));
  ok("[契约·结构] R41 收藏卡片有「重新生成」（已生成时才出现）",
    (src.match(/重新生成/g) || []).length >= 2
    && /this\.generateOne\(item, again, \{ force: true \}\)/.test(src)
    && /this\.makeNote\(item, againBtn, true\)/.test(src));

  /* ---------------- R46 逐字稿侧栏（PR #13）：搜索 / 跟随 / 全屏 / 跨行复制 ---------------- */
  {
    const css = fs.readFileSync(path.join(ROOT, "src/styles.css"), "utf8").replace(/\r\n/g, "\n");
    // 逐字稿搜索/跟随的纯函数在 tests/behavior.cjs 真跑；这里顺带调一次导出，
    // 其余守 DOM 接线和 CSS 这类跑不了的约束（整块合一条，省纯字符串断言预算）。
    const { internals: I46 } = require("./harness.cjs").loadPlugin();
    ok("[契约·结构] R46 逐字稿侧栏（PR #13）：开关/拖宽/搜索/跟随/跨行复制/全屏接线与窄窗宽度一致",
      /createTranscriptPanel\(root\) \{/.test(src)
      && /toggleTranscript\(open, persist = true\) \{/.test(src)
      && /aria-valuemin": "24", "aria-valuemax": "60"/.test(src)
      && /addEventListener\("copy", \(event\) => \{/.test(src)
      && /setData\("text\/plain", lines\.join\("\\n"\)\)/.test(src)
      && /intersectsNode\(span\)/.test(src) && /lines\.push\(part\.toString\(\)\)/.test(src)
      && /event\.preventDefault\(\)/.test(src)
      && /transcriptSearchParts\(text, query\)/.test(src)
      && !/this\.transcriptSearch\.value = "";\n\s+this\.searchTranscript\(\);/.test(src)
      && /if \(this\.transcriptSearch\) this\.transcriptSearch\.value = ""; \/\/ 换视频\/重载/.test(src)
      && /this\.matches = \[\];\n\s+this\.matchCount\?\.setText\(""\);/.test(src)
      && /transcriptRowAt\(this\._tsStarts, sec\)/.test(src)
      && /this\._tsHighlighted === row\) return;/.test(src)
      && /row\?\.addClass\("is-current"\)/.test(src)
      && /if \(e\.target\?\.closest\?\.\("\.vns-ts-row"\)\) return;\n\s+if \(\["ArrowUp", "ArrowDown"/.test(src)
      && /margin-right: min\(100%, max\(280px, var\(--vns-side\)\)\);/.test(css)
      && /\.vns-transcript \{\n\s+position: absolute; inset: 0 0 0 auto; width: min\(100%, max\(280px, var\(--vns-side\)\)\);/.test(css)
      && !/@container \(max-width: 680px\) \{[\s\S]{0,300}?\.vns-transcript \{ width:/.test(css)
      && /transcriptOpen: false,/.test(src) && /transcriptWidth: 35,/.test(src)
      && /toggleFullscreen\(\) \{/.test(src) && /this\.contentEl/.test(src)
      && /this\.stage\?\.ownerDocument\.fullscreenElement/.test(src)
      && I46.transcriptRowAt(["0", "5", "12"], 5) === 1
      && Array.isArray(I46.transcriptSearchParts("A a", "a")));
  }

  /* ---------------- R47 Windows/macOS 平台路径 + 逐字稿性能（1.9.20） ---------------- */
  {
    const { internals: I47 } = require("./harness.cjs").loadPlugin();
    const ytWin = I47.ytDlpPythonCandidates("C:\\Users\\me\\Python312\\python.exe", true, "");
    const ytMac = I47.ytDlpPythonCandidates("/opt/homebrew/bin/python3", false, "/Users/me");
    const ytVenv = I47.ytDlpPythonCandidates("/Users/me/venv/bin/python3", false, "/Users/me/");
    ok("[契约·结构] R47 平台路径：yt-dlp 按平台找 Scripts 或 bin/Homebrew；环境体检含 ffmpeg；逐字稿搜索防抖 + 跟随缓存",
      ytWin.includes("C:\\Users\\me\\Python312\\yt-dlp.exe")
      && ytWin.includes("C:\\Users\\me\\Python312\\Scripts\\yt-dlp.exe")
      && ytMac.includes("/opt/homebrew/bin/yt-dlp")
      && ytMac.includes("/Users/me/.local/bin/yt-dlp")
      && ytVenv.includes("/Users/me/venv/bin/yt-dlp")
      && /ytDlpPythonCandidates\(this\.asrVenv\(\)\.bin, win, home\)/.test(src)
      && /\/Library\/Frameworks\/Python\.framework\/Versions\/Current\/bin\/python3/.test(srcAll)
      && /for \(const dir of \["\/opt\/homebrew\/bin", "\/usr\/local\/bin"\]\) \{/.test(srcAll)
      && /push\("ffmpeg", "ffmpeg（抽帧 \/ 转码）", ffOk, ffDetail/.test(src)
      && /runProcess\("ffmpeg", \["-version"\], undefined, 10000\)/.test(src)
      && /scheduleTranscriptSearch\(\) \{/.test(src)
      && /this\._tsSearchTimer = setTimeout\(\(\) => \{/.test(src)
      && /input\.oninput = \(\) => this\.scheduleTranscriptSearch\(\)/.test(src)
      && /this\._tsStarts = rows2\.map\(\(r\) => String\(r\[0\]\)\)/.test(src)
      && /this\._tsSpans = Array\.from\(list\.querySelectorAll\("\.vns-ts-text"\)\)/.test(src)
      && /for \(const span of this\._tsSpans \|\| this\.transcriptList\?\.querySelectorAll/.test(src));
  }
  /* ---------------- R48 知识库：视频笔记 + 逐字稿检索与问答（1.9.21） ---------------- */
  {
    const kbCss = readFileSync("src/styles.css");
    const moreSrc = readFileSync("src/modules/70-more.js");
    ok("[契约·结构] R48 知识库接线：命令 / 面板 / 增量索引 / 问答 / 跳转 / 样式",
      /cmd\("kb-open", "常用 · 知识库：搜索与问答"/.test(src)
      && /cmd\("kb-rebuild", "高级 · 知识库：重建索引"/.test(src)
      && /cmd: "kb-open"/.test(moreSrc)
      && /cmd: "kb-rebuild"/.test(moreSrc)
      && /class VnsKnowledgeModal extends Modal/.test(srcAll)
      && /kbIsMediaNote\(fm\)/.test(src)
      && /fm\.source \|\| fm\.douyin_id \|\| fm\.bvid \|\| fm\.platform/.test(src)
      && /kbChunkMarkdown\(row\.text, \{ maxChars: KB_CHUNK_CHARS \}\)/.test(src)
      && /kbChunkTranscript\(data\.transcript, \{ maxChars: KB_TRANSCRIPT_CHARS \}\)/.test(src)
      && /kbIndexPath\(\) \{ return "\.vns\/kb-index\.json"; \}/.test(src)
      && /if \(!force && prev && prev\.kind === "note" && \(prev\.course \|\| ""\) === course && prev\.sig === sig && \(prev\.media !== false\) === isMedia\) continue;/.test(src)
      && /if \(!force && sig && prev && prev\.kind === "transcript" && prev\.sig === sig\)/.test(src)
      && /if \(force \|\| changed \|\| removed \|\| !index\.built\)/.test(src)
      && /content: SYSTEM_KB/.test(src)
      && /const answer = await chat\(this\.settings, \[/.test(src)
      && /tag: "知识库问答"/.test(src)
      && /async kbAsk\(query, opts\) \{/.test(src)
      && /if \(hit\.ts != null && hit\.url && \(jump \|\| !hit\.path\)\)/.test(src)
      && /await view\.load\(hit\.url, Number\(hit\.ts\) \|\| 0\)/.test(src)
      && /kbAppendToActiveNote\(/.test(srcAll)
      && /\.vns-kb-modal \{ width: min\(900px, 92vw\)/.test(kbCss));
    ok("[契约·结构] R48 提示词模板 system-kb.md 存在；检索纯函数在 src/lib/kb.js 并导出给行为测试",
      fs.existsSync(path.join(ROOT, "prompts/system-kb.md"))
      && fs.existsSync(path.join(ROOT, "src/lib/kb.js"))
      && ["kbTokens", "kbChunkMarkdown", "kbChunkTranscript", "kbRankChunks", "kbSnippet", "kbFindMarks", "kbFlattenIndex", "kbIndexStats", "kbPlatformLabel", "kbShortPath", "kbFormatStamp"].every((n) => src.includes(n)));
  }
  /* ---------------- R49 1.9.22：工作台 / 知识库二期 / 批量队列 / 目录监听 / 概念词条 ---------------- */
  {
    const queueCss = readFileSync("src/styles.css");
    const syncSrc = readFileSync("src/modules/60-settings-sync.js");
    const more49 = readFileSync("src/modules/70-more.js");
    ok("[契约·结构] R49 1.9.22 接线：唯一工作台图标 / 知识库二期（全库开关 + 向量混合）/ 批量队列（限速+续跑）/ 目录监听 / 概念词条",
      (src.match(/this\.addRibbonIcon\(/g) || []).length === 1
      && (srcAll.match(/class VnsQueueModal extends Modal \{/g) || []).length === 1
      && /class VnsWorkbenchModal extends Modal/.test(srcAll)
      && /class VnsQueueModal extends Modal/.test(srcAll)
      && /vns-wb-link/.test(srcAll) && /openFavHub\(\)/.test(srcAll) && /openKb\(\)/.test(srcAll)
      && /openQueue\(\)/.test(srcAll) && /buildConceptNotes\(\)/.test(srcAll)
      && /cmd\("open-workbench", "常用 · 打开工作台/.test(src)
      && /cmd: "open-workbench"/.test(more49)
      && /\.vns-wb-modal \{ width: min\(640px, 92vw\)/.test(queueCss)
      && /kbIncludeAll: false/.test(srcAll) && /kbSemantic: false/.test(srcAll) && /kbEmbedModel: ""/.test(srcAll)
      && /const includeAll = !!this\.settings\.kbIncludeAll;/.test(src)
      && /media: !!it\.isMedia/.test(src)
      && /kbEmbedConfig\(\) \{/.test(src) && /\/embeddings/.test(src)
      && /kbEnsureVectors\(chunks, scoped = false\) \{/.test(src) && /kbSemanticSearch\(query, chunks, scoped = false\) \{/.test(src)
      && /kbVectorPath\(\) \{ return "\.vns\/kb-vectors\.json"; \}/.test(src)
      && /kbHybridMerge\(results, sem\.results/.test(src)
      && /semantic = \{ ok: false, error: msg \}/.test(src)
      && /kbEnsureVectors/.test(srcAll) && /kbHybridMerge/.test(srcAll)
      && /toggle\("note", "知识库：包含全部笔记/.test(syncSrc)
      && /toggle\("note", "知识库：语义检索/.test(syncSrc)
      && /cmd\("queue-open", "常用 · 批量队列/.test(src) && /cmd: "queue-open"/.test(more49)
      && /queueStatePath\(\) \{ return "\.vns\/batch-queue\.json"; \}/.test(src)
      && /collectQueueSources\(opts\) \{/.test(src)
      && /async queueStart\(items, mode, opts\) \{/.test(src)
      && /queuePause\(\) \{/.test(src) && /async queueResume\(opts\) \{/.test(src)
      && /const delayFor = \(platform\) => queueDelayMs\(platform === "bili"/.test(src)
      && /QUEUE_DELAY_SEC = 2/.test(libQueue) && /QUEUE_BILI_DELAY_SEC = 3/.test(libQueue)
      && /platform === "bili" \? QUEUE_BILI_DELAY_SEC : QUEUE_DELAY_SEC/.test(src)
      && /delete this\.settings\.queueDelaySec/.test(src) && /delete this\.settings\.queueBiliDelaySec/.test(src)
      && !/queueDelaySec/.test(syncSrc) && !/queueBiliDelaySec/.test(syncSrc)
      && !/批量队列：每条间隔/.test(syncSrc) && !/批量队列：B站每条间隔/.test(syncSrc)
      && !/queueDelaySec: 2/.test(srcAll) && !/queueBiliDelaySec: 3/.test(srcAll)
      && /queueNormalizeState\(/.test(src) && /queueStats\(/.test(src)
      && /\.vns-q-modal \{ width: min\(760px, 94vw\)/.test(queueCss)
      && /cmd\("watch-scan", "高级 · 目录监听：立即扫描一次"/.test(src)
      && /cmd\("watch-toggle", "高级 · 目录监听：开始 \/ 停止"/.test(src)
      && /cmd: "watch-scan"/.test(more49) && /cmd: "watch-toggle"/.test(more49)
      && /watchStatePath\(\) \{ return "\.vns\/watch-state\.json"; \}/.test(src)
      && /async watchScanOnce\(opts\) \{/.test(src)
      && /const todo = watchPickNew\(entries, files, \{/.test(src)
      && /const link = \{ kind: "file", id: t\.path, url: t\.path, title: base, localPath: t\.path \};/.test(src)
      && /noteSource: "本地转录", titleOverride: base, dedupe: true, force: isModified/.test(src)
      && /if \(opts && opts\.titleOverride\) meta\.title = String\(opts\.titleOverride\);/.test(src)
      && /toggle\("note", "目录监听：启动时自动开始", "watchEnabled"/.test(syncSrc)
      && /"目录监听：文件夹（本机绝对路径）"/.test(syncSrc)
      && /setTimeout\(\(\) => \{ try \{ this\.restartWatch\(\); \} catch \(e\) \{ \/\* ignore \*\/ \} \}, 3000\);/.test(src)
      && /restartWatch\(\) \{/.test(src) && /this\._watchTimer = setInterval\(tick, 15000\);/.test(src)
      && /cmd\("build-concepts", "高级 · 生成概念词条（知识图谱）"/.test(src)
      && /cmd: "build-concepts"/.test(more49)
      && /extractConcepts\(text\)/.test(src)
      && /conceptNoteMarkdown\(g\.term, g\.entries\)/.test(src)
      && /conceptIndexMarkdown\(indexRows, \{ notes: notesWithConcepts, archived \}\)/.test(src)
      && /const dir = "_meta\/概念";/.test(src)
      && /_meta\/概念索引\.md/.test(src));
    ok("[契约·结构] R49 新增纯函数（语义/概念/队列/监听）集中在 src/lib 并导出给行为测试",
      ["src/lib/kb.js", "src/lib/concepts.js", "src/lib/queue.js", "src/lib/watch.js"].every((f) => fs.existsSync(path.join(ROOT, f)))
      && ["kbCosine", "kbSemanticRank", "kbHybridMerge", "kbTextHash", "kbVecEncode", "kbVecDecode",
          "extractConcepts", "conceptNoteMarkdown", "conceptIndexMarkdown",
          "queueDelayMs", "queueKey", "queueNormalizeState", "queueStats", "queueResumable", "queueRetryable",
          "watchMediaName", "watchFileSig", "watchPickNew", "VnsQueueModal"].every((n) => src.includes(n)));
  }
  /* ---------------- R50 1.9.23 审计修复：本地文件直转笔记 / debugMode 界面 / 隐藏设置补齐 / 向量清理 / 监听重试 ---------------- */
  {
    const syncR50 = readFileSync("src/modules/60-settings-sync.js");
    const constsR50 = readFileSync("src/modules/00-constants.js");
    const moreR50 = readFileSync("src/modules/70-more.js");
    ok("[契约·结构] R50 本地文件生成笔记：无播放器时 generateNoteAuto 自己本地转录并带标题/落收件箱（工作台贴本地路径可用）",
      (src.match(/const localLink = \{ kind: "file", id: absPath, url, title: titleOverride \|\| absPath, localPath: absPath \};/g) || []).length === 1
      && /transcript: tr, noteSource: "本地转录", titleOverride/.test(src)
      && /if \(!\(player && player\.link && player\.link\.url === url\)\)/.test(src)
      && /noteSource: "本地文件", titleOverride/.test(src));
    ok("[契约·结构] R50 开发诊断模式有界面入口（设置 → 支持与反馈 → 开发者诊断）+ 提示文案不再指向不存在的「高级」",
      (syncR50.match(/toggle\("help", "开发诊断模式", "debugMode"/g) || []).length === 1
      && /sub\("help", "开发者诊断"/.test(syncR50)
      && /请先在 设置 → 支持与反馈 → 开发者诊断 里打开「开发诊断模式」/.test(src)
      && !/Video Note Studio → 高级」里打开「开发诊断模式」/.test(src));
    ok("[契约·结构] R50 之前只存在于代码的设置项补上界面：字幕转写抽帧间隔 / 预取收藏夹个数 / 队列间隔数值夹取（选片反查收藏夹改为固定开启无开关）",
      /"字幕转写抽帧间隔（秒）"/.test(syncR50) && /visualSubtitleStep = Number\.isFinite/.test(syncR50)
      && /"后台预取收藏夹个数"/.test(syncR50) && /favPrefetchMax = Number\.isFinite/.test(syncR50)
      && !/"选片时反查所属收藏夹"/.test(syncR50) && !/s\.favGuessFolder = v/.test(syncR50)
      && !/queueDelaySec|queueBiliDelaySec/.test(syncR50) && !/批量队列：每条间隔|批量队列：B站每条间隔/.test(syncR50)
      && /const QUEUE_DELAY_SEC = 2;/.test(libQueue) && /const QUEUE_BILI_DELAY_SEC = 3;/.test(libQueue));
    ok("[契约·结构] R50 向量缓存清理旧条目 + 查询长度上限 300；监听目录支持清空记录与改动文件 force 重生成；缺的习惯标签补齐",
      /kbPruneVectorItems\(items, media\.map\(\(c\) => c\.id\)\)/.test(src)
      && /const q = String\(query \|\| ""\)\.trim\(\)\.slice\(0, 300\)/.test(src)
      && (src.match(/async watchResetState\(\)/g) || []).length === 1
      && /cmd\("watch-reset", "高级 · 目录监听：清空处理记录/.test(src)
      && /cmd: "watch-reset"/.test(moreR50)
      && /const isModified = !!\(prevRec && prevRec\.sig && prevRec\.sig !== t\.sig\)/.test(src)
      && /force: isModified/.test(src)
      && /this\._watchInitTimer = setTimeout\(tick, 1500\)/.test(src)
      && /"open-console": "打开任务中心（进度\/失败\/日志）"/.test(constsR50)
      && /"check-deps": "检查依赖与环境"/.test(constsR50)
      && /"watch-reset": "清空目录监听记录"/.test(constsR50)
      && /kbPruneVectorItems/.test(src));
  }
  /* ---------------- R51 1.10.1 优化批：倒排/目录范围 / 队列进度缓存 / 设置防抖 / 监听增强 / 概念增量 / 弹窗记忆 / 死代码清理 ---------------- */
  {
    const syncR51 = readFileSync("src/modules/60-settings-sync.js");
    const constsR51 = readFileSync("src/modules/00-constants.js");
    const kbModalR51 = readFileSync("src/modules/78-kb.js");
    const queueModalR51 = readFileSync("src/modules/79-queue.js");
    ok("[契约·结构] R51 知识库：预处理缓存 + 词→块倒排 + 目录包含/排除 + 语义退避/查询向量缓存/测试按钮",
      (src.match(/  kbPrepFor\(index, \{ course = "", folder = "" \} = \{\}\) \{/g) || []).length === 1
      && /  kbFilteredIndex\(index, \{ course, folder \} = \{\}\) \{/.test(src)
      && /  kbPostingFor\(term\) \{/.test(src)
      && /const results = \(terms\.length && prep\.length\)\s*\n\s*\? kbRankFromPostings\(prep, terms, \(t\) => this\.kbPostingFor\(t\), \{ limit: opts\.limit \|\| 12, snippetLen: opts\.snippetLen \|\| 180, phrase: q \}\)/.test(src)
      && /kbPathAllowed\(f\.path, this\.settings\.kbFolders, this\.settings\.kbExcludeFolders\)/.test(src)
      && /kbFolders: "",/.test(constsR51) && /kbExcludeFolders: "",/.test(constsR51)
      && /"知识库：只包含这些目录/.test(syncR51) && /"知识库：排除这些目录/.test(syncR51)
      && /"测试向量接口"/.test(syncR51) && /this\.plugin\.kbEmbedTexts\(\["测试"\]\)/.test(syncR51)
      && /Math\.min\(30 \* 60 \* 1000, 30000 \* Math\.pow\(2, fails - 1\)\)/.test(src)
      && /this\._kbVecQ \|\| \(this\._kbVecQ = new Map\(\)\)/.test(src)
      && /kbPrepareChunks, kbBuildPosting, kbRankFromPostings/.test(readFileSync("src/modules/00a-imports.js")));
    ok("[契约·结构] R51 队列：B站缓存/并发收集/进度回调/跳过音频；启动续跑提醒；运行中任务互斥；分平台间隔+抖动",
      /biliFavCachePath\(\) \{ return ["'][^"']*bili-fav-cache\.json["']; \}/.test(srcAll.replace(/\r\n/g, "\n"))
      && /async biliFavCollectFolders\(opts\) \{/.test(src)
      && /await mapLimit\(folders, 2, async \(f\) => \{/.test(src)
      && /it\.invalid \|\| it\.audio \|\| !it\.bvid/.test(src)
      && /onProgress: \(t\) => \{ if \(!this\._closed\) this\.setStatus\(String\(t \|\| ["']{2}\)\); \}/.test(queueModalR51.replace(/\r\n/g, "\n"))
      && /async maybePromptResumeQueue\(\) \{/.test(src)
      && /统一队列还有 \$\{pending\.length\} 条未完成：点这里打开继续/.test(src)
      && /if \(this\._job && this\._job\.running\) \{/.test(src)
      && /已有任务在跑/.test(src)
      && /queueJitterDelay\(baseDelay, Math\.random\(\)\)/.test(src)
      && /QUEUE_BILI_DELAY_SEC = 3/.test(libQueue) && !/queueBiliDelaySec/.test(syncR51)
      && !/"批量队列：B站每条间隔（秒）"/.test(syncR51)
      && /maybePromptResumeQueue\(\)\.catch/.test(src));
    ok("[契约·结构] R51 设置输入防抖（350ms + 失焦/离开刷盘；watchFolder 600ms 后才重启监听）；固定 5 项移出 DEFAULT_SETTINGS",
      /scheduleSave\(\) \{/.test(syncR51) && /flushPendingSave\(\) \{/.test(syncR51)
      && /this\._textSaveTimer = setTimeout\(\(\) => \{/.test(syncR51)
      && /hide\(\) \{\s*\n\s*this\.flushPendingSave\(\);/.test(syncR51)
      && /s\.watchFolder = v\.trim\(\);\s*\n\s*this\.scheduleSave\(\);/.test(syncR51)
      && /this\._watchFolderTimer = setTimeout\(\(\) => \{/.test(syncR51)
      && /s\[key\] = v\.trim\(\); this\.scheduleSave\(\);/.test(syncR51)
      && !/autoSummarize: true/.test(constsR51) && !/deepNotes: true/.test(constsR51) && !/autoTags: true/.test(constsR51)
      && !/asrProofread: true/.test(constsR51) && !/noteMode: "auto"/.test(constsR51));
    ok("[契约·结构] R51 目录监听：落盘稳定检测 / 2GB 上限 / 失败退避重试 / 状态最多 2000 条 / 递归子目录 / 自定义扩展名",
      (src.match(/async watchScanOnce\(opts\) \{/g) || []).length === 1
      && /minAgeMs: opts\.minAgeMs == null \? 4000 : Number\(opts\.minAgeMs\) \|\| 0/.test(src)
      && /2 \* 1024 \* 1024 \* 1024/.test(src) && /文件超过 \$\{Math\.round\(maxBytes \/ 1048576\)\} MB 上限/.test(src)
      && /watchRetryPlan\(fails, now\)/.test(src)
      && /watchPruneState\(st\.files, 2000\)/.test(src)
      && /const addEntries = \(folder, depth\) => \{/.test(src)
      && /if \(recursive && depth < 3\) addEntries\(abs, depth \+ 1\)/.test(src)
      && /const extsRaw = String\(\(this\.settings && this\.settings\.watchExts\) \|\| ""\)/.test(src)
      && /watchRecursive: false/.test(constsR51) && /watchExts: "",/.test(constsR51)
      && /"目录监听：递归子目录（最多 3 层）"/.test(syncR51) && /"目录监听：扩展名（逗号分隔/.test(syncR51));
    ok("[契约·结构] R51 概念词条增量缓存 + 旧词条归档列表 + 解析放宽；知识库弹窗记忆查询 / 加载更多 / 问答不再重复同步 / 向量进度",
      (src.match(/async buildConceptNotes\(opts\) \{/g) || []).length === 1
      && /conceptStatePath\(\) \{ return "\.vns\/concept-scan\.json"; \}/.test(src)
      && /async loadConceptState\(\) \{/.test(src) && /async saveConceptState\(state\) \{/.test(src)
      && /let rec = cacheFiles\[f\.path\];/.test(src) && /rec = \{ sig, concepts: extractConcepts\(text\) \};/.test(src)
      && /state\.archived = nextArchived;/.test(src)
      && /conceptIndexMarkdown\(indexRows, \{ notes: notesWithConcepts, archived \}\)/.test(src)
      && /const archived = \(Array\.isArray\(opts && opts\.archived\)/.test(readFileSync("src/lib/concepts.js"))
      && /function parseConceptLine\(line\) \{/.test(readFileSync("src/lib/concepts.js"))
      && /async runSearch\(more\) \{/.test(kbModalR51) && /显示更多（\+12）/.test(kbModalR51)
      && /this\.plugin\._kbLastQuery = q;/.test(kbModalR51)
      && /this\.plugin\.kbAsk\(q, \{ \.\.\.this\.selectedScope\(\), onStatus: \(t\) => this\.setStatus\(t\), noSync: true \}\)/.test(kbModalR51)
      && /this\.plugin\._kbVecProgress = \(p\) =>/.test(kbModalR51)
      && /if \(this\.results\.length >= \(this\.limit \|\| 12\)\)/.test(kbModalR51));
    ok("[契约·结构] R51 已删除未使用的遗留方法（modelStatusText / tagFavPoints / loginDouyinFromGallery / hlsProxyUrl / coverFor）",
      (src.match(/  modelStatusText\(/g) || []).length === 0
      && (src.match(/  tagFavPoints\(/g) || []).length === 0
      && (src.match(/  loginDouyinFromGallery\(/g) || []).length === 0
      && (src.match(/  async hlsProxyUrl\(/g) || []).length === 0
      && (readFileSync("src/modules/50-gallery.js").match(/  coverFor\(/g) || []).length === 0
      && !/modelStatusText|tagFavPoints|loginDouyinFromGallery|hlsProxyUrl|coverFor/.test(src));
  }
  /* ---------------- R52 1.10.3：四个固定开启选项（无设置开关，旧 false 纠正） ---------------- */
  {
    ok("[契约·结构] R52 兼容 Web Clipper / 收藏夹加速（缓存+预取）/ 选片反查收藏夹 / 本地 OCR：固定开启、设置页无开关、旧配置 false 在 loadSettings 被纠正",
      (src.match(/for \(const k of \["clipperCompat", "favCoverCache", "favPrefetch", "favGuessFolder", "localOcr"\]\) this\.settings\[k\] = true;/g) || []).length === 1
      && !/toggle\("note", "兼容 Web Clipper 剪藏"/.test(srcAll)
      && !/setName\("收藏夹加速（缓存 \+ 预取）"\)/.test(srcAll)
      && !/setName\("选片时反查所属收藏夹"\)/.test(srcAll)
      && !/toggle\("asr", "用本地 OCR 读画面文字"/.test(srcAll)
      && !/tags\.push\(this\.settings\.clipperTags/.test(src)
      && !/tags\.push\("videos"\)|tags = \["videos"\]/.test(src)
      && /if \(this\.settings\.favPrefetch === false\) return/.test(src)
      && /if \(this\.settings\.favCoverCache === false\) return/.test(src)
      && /if \(this\.settings\.favGuessFolder === false\) return/.test(src)
      && /if \(this\.settings\.localOcr === false\) return "";/.test(srcAll));
  }
  /* ---------------- R53 字幕生成开关（1.10.3；1.12.7 起固定开启、设置页不再提供开关） ---------------- */
  {
    const syncR53 = readFileSync("src/modules/60-settings-sync.js", "utf8");
    ok("[契约·结构] R53 字幕生成：固定开启（常量 SUBTITLE_GEN_ENABLED），设置页不再有「字幕生成」开关；运行时不再读 settings.subtitleEnabled，加载时清掉残留键",
      !/toggle\("note", "字幕生成", "subtitleEnabled"/.test(syncR53)
      && !/"字幕生成", "subtitleEnabled"/.test(syncR53)
      && /const SUBTITLE_GEN_ENABLED = true;/.test(libQueue)
      && /QUEUE_DELAY_SEC, QUEUE_BILI_DELAY_SEC, SUBTITLE_GEN_ENABLED,/.test(readFileSync("src/modules/00a-imports.js", "utf8"))
      && !/subtitleEnabled\s*===|!this\.settings\.subtitleEnabled|settings\.subtitleEnabled\s*\)/.test(src)
      && /delete this\.settings\.subtitleEnabled;/.test(src)
      && /async ensureSubtitleVtt\(link\) \{\s*\n\s*const exist = await this\.readSubtitleVtt/.test(src)
      && /async saveSubtitleVtt\(link, raw\) \{\s*\n\s*const text = String\(raw \|\| ""\)/.test(src)
      && /async saveNoteTranscript\(file, link, rows\) \{\s*\n\s*if \(!rows\?\.length/.test(src));
  }
  /* ---------------- R54 我的收藏：YouTube / TikTok 入口（1.11.6） ---------------- */
  {
    const favSrc = readFileSync("src/modules/70-player-favs.js", "utf8");
    ok("[契约·结构] R54 我的收藏弹窗有抖音 / B站 / YouTube / TikTok 四个平台入口",
      /mkTab\("douyin", "抖音收藏"/.test(favSrc)
      && /mkTab\("bili", "B站收藏"/.test(favSrc)
      && /mkTab\("youtube", "YouTube"/.test(favSrc)
      && /mkTab\("tiktok", "TikTok"/.test(favSrc)
      && /class WebFavModal extends Modal/.test(favSrc)
      && /class YouTubeFavModal extends Modal/.test(favSrc)
      && /openYouTubeFav\(opts\) \{/.test(src)
      && /openWebFav\(platform\) \{/.test(src)
      && /webFavLinksFromText\(text, this\.platform\)/.test(favSrc)
      && /webFavLinksFromText/.test(srcAll)
      && /fetchYouTubePlaylist\(listId, opts\) \{/.test(src)
      && /赞过的视频/.test(favSrc)
      && /youtubePlaylistFromText/.test(srcAll));
  }
  /* ---------------- 断言分类守卫 ---------------- */
  {
    const names = [...src.matchAll(/ok\("([^"]*)"/g)].map((m) => m[1]);
    const untagged = names.filter((n) => !/^\[(契约|行为)[^\]]*\]/.test(n));
    ok("[契约·结构] 所有断言都带分类标签（新加的测试请进 behavior.cjs）", untagged.length === 0, untagged.slice(0, 5).join(" / "));
  }

  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  console.log(`\n${pass} passed / ${fail} failed  (共 ${pass + fail} 项)`);
  if (fail) { console.log("失败项:\n" + failures.join("\n")); process.exit(1); }
})().catch((e) => { console.error("异常：", e && e.stack ? e.stack : e); process.exit(2); });
  /* ---------------- R38 术语表纠错（P1） ---------------- */
  ok("R38 术语表纠错：本地替换，短词只认精确匹配", [
    ["同长度近似写法才替换", () => src.includes("function fitGlossary(text, glossary)") && src.includes("const maxD = L <= 3 ? 0 : L <= 6 ? 1 : 2")],
    ["术语表为空直接返回原文", () => src.includes("if (!src || !terms.length) return src")],
    ["转录后按开关+术语表触发", () => src.includes("this.settings.termFix !== false && this.settings.asrGlossary")],
    ["设置区有开关", () => src.includes('setName("转录后按术语表纠错")')],
  ]);
  /* ---------------- R37 正文播放器交互（P4） ---------------- */
  ok("R37 正文播放器进度条可点可拖",
    /const seekTo = \(clientX\) => \{/.test(src)
    && /prog\.addEventListener\("pointerdown"/.test(src)
    && /prog\.addEventListener\("pointermove"/.test(src)
    && /setPointerCapture/.test(src));
  ok("R37 正文播放器有倍速按钮并记住选择",
    /const RATES = \[0\.75, 1, 1\.25, 1\.5, 2\]/.test(src)
    && /const rateKey = "vns-note-rate"/.test(src)
    && /RATES\[\(RATES\.indexOf\(rate\) \+ 1\) % RATES\.length\]/.test(src));
  ok("R37 正文播放器键盘：空格/左右/上下",
    /keys\.onKeyDown\(ev\)/.test(src)
    && /video\.currentTime - 5/.test(src)
    && /video\.currentTime \+ 5/.test(src)
    && /video\.volume \+ 0\.05/.test(src));
  ok("R37 换源后重新套用倍速",
    /video\.addEventListener\("loadedmetadata", \(\) => \{ try \{ video\.playbackRate = rate/.test(src));
  /* ---------------- R36 平台健康（P0） ---------------- */
  ok("R36 健康状态不进 settings，只存 localStorage",
    /const VNS_HEALTH_KEY = "vns-platform-health"/.test(src)
    && /this\.app\.loadLocalStorage\(VNS_HEALTH_KEY\)/.test(src)
    && /this\.app\.saveLocalStorage\(VNS_HEALTH_KEY/.test(src));
  ok("R36 同一问题 10 分钟内只提示一次",
    /const VNS_HEALTH_TTL = 10 \* 60 \* 1000/.test(src)
    && /prev\.code === code && now - Number\(prev\.at \|\| 0\) < VNS_HEALTH_TTL/.test(src));
  ok("R36 控制台与选片界面都会显示健康条",
    /vns-console-health/.test(src) && /vns-fav-health/.test(src) && /renderHealth\(\)/.test(src));
  ok("R36 抓不到视频时自动降级为轻量重试一次",
    /hit && hit\.degrade && !item\.__vnsDegraded/.test(src)
    && /降级重试：/.test(src)
    && /降级为轻量完成/.test(src));
  ok("R36 每个问题都有「去修复」的落点",
    /repairHealth\(where\)/.test(src)
    && /w === "gallery"/.test(src)
    && /w\.startsWith\("settings:"\)/.test(src));
