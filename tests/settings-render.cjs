// 设置页渲染验证（不启动 Obsidian）：抽出 VnsSettingTab 类，用 stub 的 DOM/Setting 跑一遍 display()
const fs = require("fs");

const src = fs.readFileSync("src/main.js", "utf8").replace(/\r\n/g, "\n");

function sliceClass(name) {
  const re = new RegExp(`^class ${name} extends [^{]+\\{`, "m");
  const m = re.exec(src);
  if (!m) return "";
  const open = src.indexOf("{", m.index);
  let d = 0;
  for (let j = open; j < src.length; j += 1) {
    if (src[j] === "{") d += 1;
    else if (src[j] === "}") { d -= 1; if (!d) return src.slice(m.index, j + 1); }
  }
  return "";
}

const clsSrc = sliceClass("VnsSettingTab");
if (!clsSrc) { console.error("VnsSettingTab 未找到"); process.exit(1); }
console.log(`VnsSettingTab ${clsSrc.length} chars`);

function makeEl(tag) {
  const el = {
    tagName: tag,
    children: [],
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    empty() { this.children.length = 0; },
    setText(t) { this.text = t; return this; },
    setAttr() { return this; },
    addClass() { return this; },
    removeClass() { return this; },
    toggleClass() { return this; },
    createEl(t, o) { const c = makeEl(t); if (o && o.text) c.text = o.text; this.children.push(c); return c; },
    createDiv(o) { return this.createEl("div", o); },
    createSpan(o) { return this.createEl("span", o); },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    getAttribute: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    scrollTop: 0,
  };
  return el;
}

const settingsSeen = [];
class Setting {
  constructor(container) {
    this.container = container;
    this.controlEl = makeEl("div");
    // Obsidian 的 Setting 还有 descEl（说明文字容器），1.1.10 起设置页会往里插状态标记
    this.descEl = makeEl("div");
    this.name = "";
    this.buttons = [];
    this.texts = [];
    this.toggles = [];
    this.dropdowns = [];
    this.textAreas = [];
    settingsSeen.push(this);
  }
  setName(n) { this.name = n; return this; }
  setDesc(d) { this.desc = d; return this; }
  setClass() { return this; }
  setCta() { return this; }
  setDisabled() { return this; }
  setButtonText(t) { this.buttonText = t; return this; }
  setPlaceholder(p) { this.placeholder = p; return this; }
  setValue(v) { this.value = v; return this; }
  setLimit() { return this; }
  addButton(cb) { const b = { setButtonText() { return b; }, setCta() { return b; }, setDisabled() { return b; }, setWarning() { return b; }, onClick(fn) { b.click = fn; return b; } }; this.buttons.push(b); cb(b); return this; }
  addText(cb) { const t = { setPlaceholder() { return t; }, setValue() { return t; }, onChange(fn) { t.onChange = fn; return t; } }; this.texts.push(t); cb(t); return this; }
  addToggle(cb) { const t = { setValue() { return t; }, onChange(fn) { t.onChange = fn; return t; } }; this.toggles.push(t); cb(t); return this; }
  addDropdown(cb) {
    const d = { addOption() { return d; }, setValue() { return d; }, onChange(fn) { d.onChange = fn; return d; }, addOptions() { return d; } };
    this.dropdowns.push(d); cb(d); return this;
  }
  addTextArea(cb) { const t = { setPlaceholder() { return t; }, setValue() { return t; }, onChange(fn) { t.onChange = fn; return t; }, inputEl: makeEl("textarea") }; this.textAreas.push(t); cb(t); return this; }
  addExtraButton(cb) { const b = { setIcon() { return b; }, setTooltip() { return b; }, onClick() { return b; } }; cb(b); return this; }
}

class PluginSettingTab {
  constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = makeEl("div"); }
}

const Notice = class { constructor(msg) { this.msg = msg; } hide() {} };
const chat = async () => "通了";

const settings = {
  magpieEnabled: true, magpieBaseUrl: "http://127.0.0.1:3425/v1", magpieModel: "auto/deepseek-v4.1-flash",
  llmBaseUrl: "https://api.deepseek.com/v1", llmApiKey: "", llmModel: "deepseek-chat", visionModel: "",
  asrEnabled: true, asrModel: "large-v3", asrDevice: "auto", asrProofread: true, asrGlossary: "", asrProofreadModel: "",
  pythonPath: "python", ytDlpPath: "yt-dlp", modelDir: "", deepNotes: true, noteModel: "", favMode: "light",
  playerSplit: "split", inboxFolder: "Clippings", canvasFolder: "Canvas", ocrFolder: "Clippings/OCR", bookFolder: "Books",
  habits: { counters: {}, events: [] }, favFolder: "", timestampMode: "link", autoSummarize: true,
};

const pluginBase = {
  settings,
  manifest: { version: "0.9.22", id: "video-note-studio" },
  localModelDir: () => "C:\\Users\\x\\.vns\\models\\faster-whisper-large-v3",
  localModelDirReady: () => true,
  hfCachedModel: () => false,
  modelDirBytes: () => 3.1e9,
  modelStatusText: () => "当前模型 large-v3：已下载并启用（2956 MB）",
  loadFavIndex: async () => ({}),
  saveSettings: async () => {},
  testBridge: async () => "ok",
  installAsrDeps: async () => "ok",
  fetchMagpieModels: async () => ["auto/deepseek-v4.1-flash"],
  openFavSync: () => {},
  magpieModels: ["auto/deepseek-v4.1-flash"],
  hasBiliLogin: () => false,
  hasLlm: () => true,
};
// 未知方法一律给个空实现，避免测试因为 stub 不全而假报错
const plugin = new Proxy(pluginBase, {
  get(target, key) {
    if (key in target) return target[key];
    return () => undefined;
  },
});

// 从 src/main.js 提取 WHISPER 三个字面量常量（工厂注入用）
const WHISPER_CONSTS_SRC = fs.readFileSync("src/main.js", "utf8");
const WHISPER_MODELS = eval(WHISPER_CONSTS_SRC.match(/const WHISPER_MODELS = (\[[\s\S]*?\]);/)[1]);
const WHISPER_DEVICES = eval(WHISPER_CONSTS_SRC.match(/const WHISPER_DEVICES = (\[[\s\S]*?\]);/)[1]);
const WHISPER_LANGS = eval(WHISPER_CONSTS_SRC.match(/const WHISPER_LANGS = (\[[\s\S]*?\]);/)[1]);
const factory = new Function(
  "PluginSettingTab", "Setting", "Notice", "chat", "VoiceModelSetupModal", "makeEl", "containerElStub", "setIcon", "getSafeStorage", "WHISPER_MODELS", "WHISPER_DEVICES", "WHISPER_LANGS", "renderEnvPanel",
  `${clsSrc}\n;var DEFAULT_PROMPT_DEEP_TS = " + JSON.stringify(DEFAULT_PROMPT_DEEP_TS) + ";var DEFAULT_PROMPT_DEEP_ARTICLE = " + JSON.stringify(DEFAULT_PROMPT_DEEP_ARTICLE) + ";
;var WHISPER_MODELS = WHISPER_MODELS;var WHISPER_DEVICES = WHISPER_DEVICES;var WHISPER_LANGS = WHISPER_LANGS;
var renderEnvPanel = renderEnvPanel;
var PDFJS_NPM_TARBALL = "pdfjs-dist/-/pdfjs-dist-6.5.438.tgz";
return VnsSettingTab;`
);
const VoiceModelSetupModal = class { constructor() {} open() {} };
// 设置页分区导航用 lucide 图标（模块里从 obsidian 解构出来的 setIcon），这里给个空实现
const setIcon = (el, name) => { try { el.setText(""); } catch (e) { /* ignore */ } };
// 离线环境没有系统钥匙串：返回 null 与真实行为一致（设置页据此提示「无法加密落盘」）
const getSafeStorage = () => null;
const Tab = factory(PluginSettingTab, Setting, Notice, chat, VoiceModelSetupModal, makeEl, undefined, setIcon, getSafeStorage, WHISPER_MODELS, WHISPER_DEVICES, WHISPER_LANGS, ((plugin, host, foldContent) => {
    const card = host.createDiv({ cls: "vns-env" });
    host.createDiv({ cls: "vns-env-status", text: "stub 检测中…" });
    if (foldContent) for (const build of Object.values(foldContent)) build(card);
  }));

let failed = 0;
for (const magpie of [true, false]) {
  settings.magpieEnabled = magpie;
  settingsSeen.length = 0;
  const tab = new Tab({ vault: {} }, plugin);
  tab.containerEl = makeEl("div");
  try {
    tab.display();
    const names = settingsSeen.map((s) => s.name);
    const has = (n) => names.indexOf(n) >= 0;
    const byName = (n) => settingsSeen.filter((s) => s.name === n)[0];
    const loginRow = byName("平台（B站 / 抖音）");
    const dlRow = byName("下载中心");
    const checks = [
      ["平台（B站 / 抖音）入口", !!loginRow],
      ["平台入口有按钮", !!(loginRow && loginRow.buttons.length >= 1)],
      ["下载中心入口已删除（体检面板已内联设置页）", !dlRow],
      // 下载/登录类行已经收进小窗口：设置页不该再平铺这些独立行
      ["设置页不再平铺「语音模型文件」", !has("语音模型文件")],
      ["设置页不再平铺「Python 依赖」", !has("Python 依赖")],
      ["「模型存放目录」收进体检行折叠区", has("模型存放目录")],
      ["设置页不再平铺「B站账号」", !has("B站账号")],
      ["设置页不再平铺「同步模式」（搬进平台窗口）", !has("同步模式")],
      ["设置页不再平铺「立即同步」", !has("立即同步")],
      ["设置页不再平铺「抖音 Cookie」", !has("抖音 Cookie")],
      ["测试本地转录", has("测试本地转录")],
      ["PDF 打开方式", has("PDF 打开方式")],
      ["阅读器正文字号", has("阅读器正文字号")],
      ["阅读器正文宽度", has("阅读器正文宽度")],
      ["测试连接（按路由只留一条）", has("测试连接")],
    ];
    console.log(`\nmagpie=${magpie}: 渲染 ${settingsSeen.length} 个设置项`);
    for (const [label, cond] of checks) {
      console.log(`  ${cond ? "PASS" : "FAIL"} ${label}`);
      if (!cond) failed += 1;
    }
    const btnTexts = settingsSeen.flatMap((s) => s.buttons.map((b) => b.buttonText)).filter(Boolean);
    console.log("  按钮:", [...new Set(btnTexts)].join(" / "));

    // ── UI 评审回归（2026-12-08） ──
    // P0-⑤：设置说明不得再被 stripDescs 整块删掉——有 desc 的设置项必须原样留在容器树里
    const walk = (el, out) => { for (const c of el.children) { out.push(c); walk(c, out); } return out; };
    const allNodes = walk(tab.containerEl, []);
    const descsKept = settingsSeen.filter((s) => s.desc).length;
    const regChecks = [
      ["P0-⑤ 设置说明保留（没有 stripDescs 函数）", !/const stripDescs|setTimeout\(stripDescs/.test(clsSrc)],
      ["P0-⑤ 有说明的设置项数量 > 0（本次渲染）", descsKept > 0],
      // 用户要求去掉「中标题」这一层：分组不再画 h4/summary 标题，只剩分区标题 + 卡片
      ["P0-⑥ 设置页不再画分组小标题", !/createEl\("h4", \{ cls: "vns-set-group-title"/.test(clsSrc) && !/createEl\("summary", \{ cls: "vns-set-group-title"/.test(clsSrc)],
      // 「更多目录」独立折叠行已按用户要求删除——低频目录收进「收件箱目录」行的展开区（div.vns-env-fold）
      ["低频目录折叠区存在（vns-env-fold）", /vns-env-fold/.test(clsSrc) && /收件箱目录.*vns-env-fold/s.test(clsSrc.replace(/\r?\n/g, "\n"))],
      // 两个「中心」窗口：共用 VnsHubModal，下载窗口复用环境体检渲染
      ["VnsHubModal 存在", /class VnsHubModal extends Modal/.test(src)],
      ["环境体检渲染可复用（renderEnvPanel）", /function renderEnvPanel\(/.test(src)],
      ["登录入口打开小窗口（下载中心已并入设置页）", /openLoginHub\(\) \{[\s\S]*?VnsHubModal/.test(clsSrc) && !/openDownloadHub/.test(clsSrc)],
      ["P0-① 收藏墙不再引用已删除的 chipsEl", !/this\.chipsEl\.children/.test(src)],
      ["P0-② 播放器 setStatus 写可见状态行", /setStatus\(text\) \{\s*console\.debug\("\[vns\]", text\);\s*if \(!this\.statusEl\)/.test(src)],
    ];
    for (const [label, cond] of regChecks) {
      console.log(`  ${cond ? "PASS" : "FAIL"} ${label}`);
      if (!cond) failed += 1;
    }
  } catch (e) {
    failed += 1;
    console.log(`\nmagpie=${magpie}: 渲染抛异常 ${e && e.message}`);
    console.log(String(e && e.stack).split("\n").slice(0, 4).join("\n"));
  }
}
console.log(failed ? `\nFAILED ${failed}` : "\n设置页渲染 OK");
process.exit(failed ? 1 : 0);
