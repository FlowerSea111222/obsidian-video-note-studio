// 构建：src/main.js（可读源码）→ main.js（压缩产物，社区分发用）
// 只做“压缩”不做“打包”：require("obsidian") 等一律保持原样，产物仍是单文件 CommonJS。
//
// pdf.js 默认**外置**：产物只带一份「文件 → SHA-256」清单（约 16 KB），
// 真正的引擎包另外产出 pdfjs.pack（base64 的 gzip tar），随 release 一起发。
//   想回到「全部塞进 main.js」的老样子：VNS_EMBED_PDFJS=1 npm run build
import * as nodeVmNs from "node:vm";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, statSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import * as esbuild from "esbuild";

// prompts/*.md → src/modules/05-prompts-data.js（提示词唯一来源是 md 文件）
try {
  execFileSync(process.execPath, ["scripts/gen-prompts.mjs"], { stdio: "inherit" });
} catch (e) {
  console.error("生成提示词数据失败：", e && e.message);
  process.exit(1);
}
// asr_bridge.py → src/modules/05-asr-bridge-data.js（转录脚本唯一来源是 py 文件）
try {
  execFileSync(process.execPath, ["scripts/gen-asr.mjs"], { stdio: "inherit" });
} catch (e) {
  console.error("生成内嵌转录脚本失败：", e && e.message);
  process.exit(1);
}

const SRC = "src/main.js";
const MOD_DIR = "src/modules";
const OUT = "main.js";
// 样式：源码在 src/styles.css，构建压成根目录 styles.css（Obsidian 只认根目录这个文件名）
const CSS_SRC = "src/styles.css";
const CSS_OUT = "styles.css";
const BUNDLE_FILE = "pdfjs-bundle.b64";
const PACK_OUT = "pdfjs.pack";
const MARK = '"__PDFJS_BUNDLE_B64__"';
const SHA_MARK = '"__PDFJS_FILES_SHA__"';
/** 把 src/modules/*.js 按文件名排序拼到入口源码前，产物仍是单文件 */
function concatModules(entry) {
  try {
    const all = readdirSync(MOD_DIR).filter((f) => f.endsWith(".js")).sort();
    // 共享依赖必须最先（模块里的 `class X extends Modal` 在加载时就要用这些绑定）
    const FIRST = "00a-imports.js";
    const names = all.filter((f) => f === FIRST).concat(all.filter((f) => f !== FIRST));
    if (!names.length) return entry;
    const parts = names.map((f) => readFileSync(join(MOD_DIR, f), "utf8"));
    console.log("拼入模块：" + names.join(", "));
    return parts.join("\n") + "\n" + entry;
  } catch (e) {
    if (e && e.code === "ENOENT") return entry;
    throw e;
  }
}

const nodeVm = nodeVmNs.default || nodeVmNs;
const nodeRequire = createRequire(import.meta.url);

/** 构建期冒烟：用 stub 的 obsidian 真跑一遍产物，抓「Class extends undefined / ReferenceError」这类加载期错误 */
function smokeLoad(bundle, outFile) {
  const vm = nodeVm;
  const Dummy = class { constructor() { this.app = {}; } };
  const SettingStub = class {
    setName() { return this; } setDesc() { return this; } addButton() { return this; }
    addText() { return this; } addToggle() { return this; } addDropdown() { return this; }
    addTextArea() { return this; } addExtraButton() { return this; } addSlider() { return this; }
    addMomentFormat() { return this; } addSearch() { return this; } setHeading() { return this; }
  };
  const obsidian = {
    Plugin: Dummy, ItemView: Dummy, Modal: Dummy, PluginSettingTab: Dummy, Setting: SettingStub,
    Notice: class { constructor() {} hide() {} },
    Menu: class { addItem() { return this; } addSeparator() { return this; } showAtMouseEvent() {} showAtPosition() {} },
    FuzzySuggestModal: Dummy, SuggestModal: Dummy, TFile: class {}, TFolder: class {},
    TAbstractFile: class {}, MarkdownView: class {}, MarkdownRenderer: { render: async () => {} },
    normalizePath: (x) => x, requestUrl: async () => ({ status: 200, text: "", json: {} }),
    setIcon: () => {}, setTooltip: () => {}, Platform: { isDesktop: true, isMobile: false },
    createDiv: () => ({ createEl: () => ({ createEl: () => ({}) }), style: {}, classList: { add() {} } }),
  };
  const sandbox = {
    require: (id) => (id === "obsidian" ? obsidian : id.startsWith(".") ? {} : nodeRequire(id)),
    module: { exports: {} }, exports: {}, console: { log() {}, debug() {}, warn() {}, error() {} },
    process, Buffer, setTimeout, clearTimeout, setInterval, clearInterval,
    TextEncoder, TextDecoder, URL, URLSearchParams,
    navigator: { clipboard: { readText: async () => "", writeText: async () => {} } },
  };
  sandbox.exports = sandbox.module.exports;
  vm.createContext(sandbox);
  try {
    vm.runInContext(bundle, sandbox, { filename: String(outFile).split(/[\\/]/).pop() });
  } catch (e) {
    console.error("\n产物无法加载：" + ((e && e.stack) || e));
    console.error("提示：模块里若用 `class X extends Modal`，共享依赖必须最先加载（src/modules/00a-imports.js）。");
    process.exit(1);
  }
  if (typeof sandbox.module.exports !== "function") {
    console.error("产物没有导出插件类，加载校验失败");
    process.exit(1);
  }
}

const BANNER = "/* Video Note Studio — 由 src/main.js 压缩生成，请勿直接编辑（源码见仓库 src/main.js） */";
const EMBED = process.env.VNS_EMBED_PDFJS === "1";

if (!existsSync(BUNDLE_FILE)) {
  console.log("没有 " + BUNDLE_FILE + "，先生成…");
  execFileSync(process.execPath, ["tools/build-pdfjs-bundle.mjs"], { stdio: "inherit" });
}
const pdfjsB64 = readFileSync(BUNDLE_FILE, "utf8").trim();

/** 解 tar，返回 [{name, data}] */
function readTar(tar) {
  const out = [];
  let off = 0;
  while (off + 512 <= tar.length) {
    const header = tar.subarray(off, off + 512);
    let allZero = true;
    for (let i = 0; i < 512; i += 1) { if (header[i] !== 0) { allZero = false; break; } }
    if (allZero) break;
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
    const size = parseInt(header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim() || "0", 8) || 0;
    const dataStart = off + 512;
    if (name && !name.endsWith("/")) out.push({ name, data: tar.subarray(dataStart, dataStart + size) });
    off = dataStart + Math.ceil(size / 512) * 512;
  }
  return out;
}

// 生成「文件 → SHA-256」清单：运行时无论从哪个来源拿到文件，都按它校验
const tar = gunzipSync(Buffer.from(pdfjsB64, "base64"));
const files = {};
// 自己写的 viewer 外壳（viewer.html/js/css）已经不用了，不进清单
const SKIP = new Set(["viewer.html", "viewer.js", "viewer.css"]);
for (const e of readTar(tar)) {
  if (!e.data.length || SKIP.has(e.name)) continue;
  files[e.name] = createHash("sha256").update(e.data).digest("hex");
}
const fileCount = Object.keys(files).length;
if (!fileCount) { console.error("pdfjs 包解析不出任何文件"); process.exit(1); }

let source = concatModules(readFileSync(SRC, "utf8"));
if (source.indexOf(MARK) < 0) {
  console.error("src/main.js 里找不到 PDFJS 占位符 " + MARK);
  process.exit(1);
}
if (source.indexOf(SHA_MARK) < 0) {
  console.error("src/main.js 里找不到清单占位符 " + SHA_MARK);
  process.exit(1);
}
const markCount = source.split(MARK).length - 1;
if (markCount !== 1) {
  console.error("PDFJS 占位符应恰好出现 1 次，实际 " + markCount + " 次");
  process.exit(1);
}
source = source.replace(SHA_MARK, JSON.stringify(JSON.stringify(files)));
source = source.replace(MARK, EMBED ? JSON.stringify(pdfjsB64) : '""');

const t0 = Date.now();
const result = await esbuild.build({
  // resolveDir 指向 src：源码里的 require("./log.js") 从这里解析。
  // 注意别用 process.cwd()——上级目录有个 0 字节的 package.json，esbuild 会去解析它并报 JSON 错。
  stdin: { contents: source, loader: "js", sourcefile: "main.js", resolveDir: join(process.cwd(), "src") },
  write: false,
  minify: true,
  format: "cjs",
  target: "node18",
  platform: "node",
  // 源码可以 import/require 同目录下的模块（src/lib/*），产物依然是单文件；
  // obsidian 与 Node 内置模块保持外部依赖，和插件加载方式一致。
  bundle: true,
  external: ["obsidian", "electron", "fs", "path", "os", "child_process", "https", "http", "crypto", "zlib", "url", "util", "stream"],
  legalComments: "inline",
  charset: "utf8",
  sourcemap: false,
});

const code = BANNER + "\n" + result.outputFiles[0].text;

// 产物自检
const asrB64 = /const ASR_BRIDGE_B64 = "([A-Za-z0-9+/=]{40})/.exec(source);
const asrHead = asrB64 ? asrB64[1] : "";
const checks = [
  ["module.exports", /module\.exports\s*=/.test(code)],
  ["内嵌转录脚本", asrHead.length > 0 && code.includes(asrHead)],
  ["PDF 文件清单", code.includes(Object.keys(files)[0]) && code.includes("pdf.min.mjs")],
  ["PDF 阅读器路由", code.includes("/pdfjs/") && code.includes("bad token")],
  ["协议处理器注册", code.includes("registerObsidianProtocolHandler")],
  ["插件生命周期", code.includes("onload") && code.includes("onunload")],
  ["PDF 获取来源", code.includes("pdfjs.pack") && code.includes("acquirePdfjsTar")],
];
if (!EMBED) checks.push(["产物不再内联 pdf.js", !code.includes(pdfjsB64.slice(0, 64))]);
const bad = checks.filter(([, ok]) => !ok).map(([n]) => n);
if (bad.length) {
  console.error("构建产物校验失败：" + bad.join("、"));
  process.exit(1);
}

writeFileSync(OUT, code, "utf8");
// 构建期就验证产物能被 Obsidian 加载，避免发出「Class extends undefined」这类死包
smokeLoad(code, OUT);
if (!EMBED) writeFileSync(PACK_OUT, pdfjsB64, "utf8");

const kb = (n) => (n / 1024).toFixed(1);
{
  const cssSrc = readFileSync(CSS_SRC, "utf8");
  const cssRes = await esbuild.transform(cssSrc, { loader: "css", minify: true, legalComments: "none" });
  const cssCode = `/* Video Note Studio — UI（由 src/styles.css 压缩生成，改样式请改源文件） */\n${cssRes.code}`;
  if (!cssCode.includes(".vns-root")) {
    console.error("styles.css 构建产物校验失败：找不到 .vns-root");
    process.exit(1);
  }
  writeFileSync(CSS_OUT, cssCode, "utf8");
  console.log(`样式：${CSS_SRC} ${kb(statSync(CSS_SRC).size)} KB → ${CSS_OUT} ${kb(statSync(CSS_OUT).size)} KB`);
}

const after = statSync(OUT).size;
console.log(
  `构建完成：${SRC} ${kb(statSync(SRC).size)} KB → ${OUT} ${kb(after)} KB（${fileCount} 个 PDF 文件清单，${EMBED ? "已内联引擎" : "引擎外置为 " + PACK_OUT + " " + kb(statSync(PACK_OUT).size) + " KB"}），${Date.now() - t0} ms`,
);
