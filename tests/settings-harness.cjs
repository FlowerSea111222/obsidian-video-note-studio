// 设置页渲染验证（不启动 Obsidian）：抽出 VnsSettingTab 类，用 stub 的 DOM/Setting 跑一遍 display()

const { readLogicalSource, sliceClass: sliceClassOf } = require("./logical-src.cjs");
const src = readLogicalSource().src;
const shortcutHelpers = require("./harness.cjs").loadPlugin().internals;
const renderDocStub = { addEventListener() {}, removeEventListener() {} };

function sliceClass(name) { return sliceClassOf(src, name); }

const clsSrc = sliceClass("VnsSettingTab");
if (!clsSrc) { console.error("VnsSettingTab 未找到"); process.exit(1); }

function makeEl(tag, parent) {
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
    // 记下 cls / parentElement / attrs：断言「哪一行落在哪个展开区」要靠它们
    createEl(t, o) { const c = makeEl(t, this); if (o) { if (o.text) c.text = o.text; if (o.cls) c.cls = String(o.cls); } c.parentElement = this; this.children.push(c); return c; },
    createDiv(o) { return this.createEl("div", o); },
    createSpan(o) { const s = this.createEl("span", o); const attrs = (o && o.attr) || (o && o.attrs) || null; if (attrs) { s.attrs = Object.assign(s.attrs || {}, attrs); s.attributes = Object.assign(s.attributes || {}, attrs); } return s; },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener() {},
    removeEventListener() {},
    setAttribute(k, v) { this.attrs = this.attrs || {}; this.attrs[k] = v; },
    getAttribute: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    scrollTop: 0,
  };
  if (parent) el.parentElement = parent;
  return el;
}

const openedExternal = [];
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
  addText(cb) { const t = { setPlaceholder(p) { t.placeholder = p; return t; }, setValue(v) { t.value = v; return t; }, onChange(fn) { t.onChange = fn; return t; } }; this.texts.push(t); cb(t); return this; }
  addToggle(cb) { const t = { setValue(v) { t.value = v; return t; }, onChange(fn) { t.onChange = fn; return t; } }; this.toggles.push(t); cb(t); return this; }
  addDropdown(cb) {
    const d = { addOption() { return d; }, setValue(v) { d.value = v; return d; }, onChange(fn) { d.onChange = fn; return d; }, addOptions() { return d; } };
    this.dropdowns.push(d); cb(d); return this;
  }
  addSlider(cb) {
    const t = {
      setLimits() { return t; }, setValue(v) { t.value = v; return t; },
      setDynamicTooltip() { return t; }, onChange(fn) { t.onChange = fn; return t; },
    };
    this.sliders = this.sliders || [];
    this.sliders.push(t);
    cb(t);
    return this;
  }
  addTextArea(cb) { const t = { setPlaceholder(p) { t.placeholder = p; return t; }, setValue(v) { t.value = v; return t; }, onChange(fn) { t.onChange = fn; return t; }, inputEl: makeEl("textarea") }; this.textAreas.push(t); cb(t); return this; }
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
  pythonPath: "python", ytDlpPath: "yt-dlp", modelDir: "", deepNotes: true, noteModel: "",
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
  collectLocalModels: async () => ({ catalog: { updatedAt: "2027-02-01", name: "本地模型目录", source: "cache" }, hardware: "CPU（兼容模式）", tasks: [{ id: "transcribe", label: "语音转录（本地 ASR）", recommended: "ggml-large-v3（更准）", recommendedId: "ggml-large-v3.bin", current: "ggml-small（默认）", currentId: "ggml-small.bin", locked: true, notice: "目录推荐有新候选：ggml-large-v3（仅提示，需到设置里确认切换）", candidates: [{ id: "ggml-large-v3.bin", label: "ggml-large-v3", family: "whisper.cpp", status: "未安装（可点下载）", canInstall: true, installed: false, usable: false }, { id: "ggml-small.bin", label: "ggml-small", family: "whisper.cpp", status: "已安装，可切换", canInstall: false, installed: true, usable: true, selected: true }] }] }),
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
const WHISPER_CONSTS_SRC = src;
const WHISPER_MODELS = eval(WHISPER_CONSTS_SRC.match(/const WHISPER_MODELS = (\[[\s\S]*?\]);/)[1]);
const WHISPER_DEVICES = eval(WHISPER_CONSTS_SRC.match(/const WHISPER_DEVICES = (\[[\s\S]*?\]);/)[1]);
const WHISPER_LANGS = eval(WHISPER_CONSTS_SRC.match(/const WHISPER_LANGS = (\[[\s\S]*?\]);/)[1]);
/** 读 prompts/*.md（提示词的唯一来源）：设置页默认值断言用 */
function promptTpl(name) {
  const p = require("node:path").join(__dirname, "..", "prompts", name + ".md");
  return require("node:fs").readFileSync(p, "utf8").replace(/\r\n/g, "\n").replace(/\n+$/, "");
}

const factory = new Function(
  "PluginSettingTab", "Setting", "Notice", "chat", "VoiceModelSetupModal", "makeEl", "containerElStub", "setIcon", "getSafeStorage", "WHISPER_MODELS", "WHISPER_DEVICES", "WHISPER_LANGS", "renderEnvPanel", "vnsLog", "document", "PLAYER_SHORTCUT_ACTIONS", "playerShortcutText", "playerShortcutLabel", "playerShortcutWithCode", "playerShortcutClear", "playerMouseText", "playerMouseWithGesture", "playerMouseClear", "createMouseClickRecognizer", "PLAYER_MOUSE_DBL_MS",
  "setVnsTooltip", "setElStyle", "openExternalSafe", "CLOUD_ASR_SILICONFLOW_MODELS", "CLOUD_ASR_DEFAULTS", "cloudAsrConfig", "cloudAsrShouldUse", "cloudAsrReady", "cloudAsrProviderLabel", "cloudAsrGuide", "cloudAsrErrorText", "WHISPER_CPP_DEFAULT_LANGS", "whisperCppMetalSupported",
  "cloudProbeLiveModels", "CLOUD_LIVE_PROBABLE", "requestUrlTimeout", "catalogPick", "catalogLiveOptions", "catalogModelService", "resolveEffectiveModel", "MODEL_SETTING_KEY", "MODEL_AUTO_VALUE", "MODEL_CATALOG_BUILTIN", "resolveSiliconflowAsrModel",
  `var mount = null;\n${clsSrc}\n;var DEFAULT_PROMPT_DEEP_TS = ${JSON.stringify(promptTpl("deep-video"))};var DEFAULT_PROMPT_DEEP_ARTICLE = ${JSON.stringify(promptTpl("deep-article"))};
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
// 诊断日志 stub：设置页只需要 recent/CAP/dump/clear 四个接口
const vnsLogStub = { CAP: 200, recent: () => [], dump: () => "", clear: () => {}, push: () => {} };
const Tab = factory(PluginSettingTab, Setting, Notice, chat, VoiceModelSetupModal, makeEl, undefined, setIcon, getSafeStorage, WHISPER_MODELS, WHISPER_DEVICES, WHISPER_LANGS, ((plugin, host, foldContent) => {
    host.createDiv({ cls: "vns-env-status", text: "stub 检测中…" });
  }), vnsLogStub, renderDocStub, shortcutHelpers.PLAYER_SHORTCUT_ACTIONS, shortcutHelpers.playerShortcutText, shortcutHelpers.playerShortcutLabel, shortcutHelpers.playerShortcutWithCode, shortcutHelpers.playerShortcutClear, shortcutHelpers.playerMouseText, shortcutHelpers.playerMouseWithGesture, shortcutHelpers.playerMouseClear, shortcutHelpers.createMouseClickRecognizer, shortcutHelpers.PLAYER_MOUSE_DBL_MS,
  (el, text) => { if (el && el.setAttribute) el.setAttribute("title", String(text == null ? "" : text)); }, (el, prop, value) => { if (el && el.style) el.style[prop] = value; }, (u) => { openedExternal.push(String(u)); return true; }, require("../src/lib/cloud-asr.js").CLOUD_ASR_SILICONFLOW_MODELS, require("../src/lib/cloud-asr.js").CLOUD_ASR_DEFAULTS, require("../src/lib/cloud-asr.js").cloudAsrConfig, require("../src/lib/cloud-asr.js").cloudAsrShouldUse, require("../src/lib/cloud-asr.js").cloudAsrReady, require("../src/lib/cloud-asr.js").cloudAsrProviderLabel, require("../src/lib/cloud-asr.js").cloudAsrGuide, require("../src/lib/cloud-asr.js").cloudAsrErrorText, require("../src/lib/whisper-cpp.js").WHISPER_CPP_DEFAULT_LANGS, require("../src/lib/whisper-cpp.js").whisperCppMetalSupported, require("../src/lib/cloud-live-models.js").cloudProbeLiveModels,
  require("../src/lib/cloud-live-models.js").CLOUD_LIVE_PROBABLE,
  async () => ({ status: 500, text: "" }),
  require("../src/lib/model-catalog.js").catalogPick,
  require("../src/lib/model-catalog.js").catalogLiveOptions,
  require("../src/lib/model-catalog.js").catalogModelService,
  require("../src/lib/model-catalog.js").resolveEffectiveModel,
  require("../src/lib/model-catalog.js").MODEL_SETTING_KEY,
  require("../src/lib/model-catalog.js").MODEL_AUTO_VALUE,
  require("../src/lib/model-catalog.js").MODEL_CATALOG_BUILTIN,
  require("../src/lib/model-catalog.js").resolveSiliconflowAsrModel);


/** 用给定开关渲染一次设置页，返回 tab 与本次渲染中创建的全部 Setting 行（供结构断言 / 视觉快照复用） */
function renderSettingsTab(magpie) {
  settings.magpieEnabled = !!magpie;
  settingsSeen.length = 0;
  const tab = new Tab({ vault: {} }, plugin);
  tab.containerEl = makeEl("div");
  tab.display();
  return { tab, settingsSeen: settingsSeen.slice() };
}

/** 等待异步 task 探测完成后收集文本（异步卡片渲染）。 */
async function renderSettingsReady(magpie) {
  settings.magpieEnabled = !!magpie;
  settingsSeen.length = 0;
  const tab = new Tab({ vault: {} }, plugin);
  tab.containerEl = makeEl("div");
  tab.display();
  await new Promise((r) => setTimeout(r, 25));
  return { tab, settingsSeen: settingsSeen.slice() };
}
module.exports = { renderSettingsTab, renderSettingsReady, openedExternal, src, clsSrc };
