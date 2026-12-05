// 独立加载验证：只把社区分发的三个文件放进空的临时目录，看 main.js 能否在 stub 环境下完成加载
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-dist-"));
for (const f of ["main.js", "manifest.json", "styles.css"]) {
  fs.copyFileSync(path.join(ROOT, f), path.join(tmp, f));
}
// 故意不放 asr_bridge.py / qrcode.js，模拟社区市场安装后的目录
const listing = fs.readdirSync(tmp).sort();
console.log("分发目录内容:", listing.join(", "));

const src = fs.readFileSync(path.join(tmp, "main.js"), "utf8");

class Dummy { constructor() { this.app = { workspace: {}, vault: {} }; } }
const SettingStub = class {
  setName() { return this; } setDesc() { return this; } addButton() { return this; }
  addText() { return this; } addToggle() { return this; } addDropdown() { return this; }
  addTextArea() { return this; } addExtraButton() { return this; } addSlider() { return this; }
};
const obsidianStub = {
  Plugin: Dummy, ItemView: Dummy, Modal: Dummy, PluginSettingTab: Dummy, Setting: SettingStub,
  Notice: class { constructor() {} hide() {} },
  FuzzySuggestModal: Dummy, TFile: class {}, TFolder: class {}, TAbstractFile: class {},
  normalizePath: (x) => x, requestUrl: async () => ({ status: 200, text: "", json: {} }),
  createDiv: () => ({ createEl: () => ({ createEl: () => ({}) }), style: {}, classList: { add() {} } }),
};

const sandbox = {
  require: (id) => {
    if (id === "obsidian") return obsidianStub;
    if (id === "electron") return { shell: {}, ipcRenderer: {} };
    return require(id);
  },
  module: { exports: {} },
  exports: {},
  console: { log() {}, debug() {}, warn() {}, error() {} },
  process, Buffer, setTimeout, clearTimeout, setInterval, clearInterval,
  TextEncoder, TextDecoder, URL, URLSearchParams,
  navigator: { clipboard: { readText: async () => "" } },
};
sandbox.exports = sandbox.module.exports;
vm.createContext(sandbox);
const t0 = Date.now();
vm.runInContext(src, sandbox, { filename: path.join(tmp, "main.js") });
const dt = Date.now() - t0;
const Exported = sandbox.module.exports;
const okLoad = typeof Exported === "function";
console.log(`独立加载${okLoad ? "成功" : "失败"}：exports=${typeof Exported} 用时=${dt}ms`);
if (!okLoad) process.exit(1);

// 目录里只有三个文件，说明加载过程没有从包外读文件
const after = fs.readdirSync(tmp).sort();
console.log("加载后目录内容:", after.join(", "));
const extra = after.filter((f) => ["main.js", "manifest.json", "styles.css"].indexOf(f) < 0);
console.log(extra.length ? `被动态写出：${extra.join(", ")}` : "未写入任何额外文件（ensureBridgeFile 需在插件实例中调用）");

// 真跑一遍 PDF 引擎解包：把 pdfjs.pack 放进插件目录，看能不能按清单校验后落地
(async () => {
  const packSrc = path.join(ROOT, "pdfjs.pack");
  if (!fs.existsSync(packSrc)) { console.log("没有 pdfjs.pack，跳过引擎解包验证"); return; }
  fs.copyFileSync(packSrc, path.join(tmp, "pdfjs.pack"));
  const inst = Object.create(Exported.prototype);
  inst.app = { vault: { adapter: { basePath: tmp } }, configDir: ".obsidian" };
  inst.manifest = { id: "video-note-studio", dir: tmp };
  inst.settings = {};
  const t1 = Date.now();
  await inst.ensurePdfjsFiles();
  const dt1 = Date.now() - t1;
  const key = ["pdf.min.mjs", "pdf.worker.min.mjs", "pdf_viewer.css", "pdf_viewer.mjs", path.join("cmaps", fs.readdirSync(path.join(tmp, "pdfjs", "cmaps"))[0])];
  const allThere = key.every((f) => fs.existsSync(path.join(tmp, "pdfjs", f)));
  const marker = JSON.parse(fs.readFileSync(path.join(tmp, "pdfjs", ".ready"), "utf8"));
  const fileCount = Object.keys(marker.files || {}).length;
  const verified = inst.verifyPdfjsFile("pdf.min.mjs") && inst.verifyPdfjsFile("pdf.worker.min.mjs");
  console.log(`引擎解包：${fileCount} 个文件，核心文件齐全=${allThere}，SHA-256 校验=${verified}，用时=${dt1}ms`);
  // 第二次调用必须走 .ready 快路径，不再解包
  const t2 = Date.now();
  await inst.ensurePdfjsFiles();
  console.log(`二次调用（应走 .ready）：${Date.now() - t2}ms`);
  if (!allThere || !verified || fileCount < 150) { console.log("引擎解包验证失败"); process.exitCode = 1; }
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error("引擎解包异常：", e && e.message); process.exitCode = 1; });
