// 设置页渲染验证（不启动 Obsidian）：抽出 VnsSettingTab 类，用 stub 的 DOM/Setting 跑一遍 display()

const { readLogicalSource, sliceClass: sliceClassOf } = require("./logical-src.cjs");
const src = readLogicalSource().src;
const shortcutHelpers = require("./harness.cjs").loadPlugin().internals;
const renderDocStub = { addEventListener() {}, removeEventListener() {} };

function sliceClass(name) { return sliceClassOf(src, name); }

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
    // 记下 cls / parentElement / attrs：断言「哪一行落在哪个展开区」要靠它们
    createEl(t, o) { const c = makeEl(t); if (o) { if (o.text) c.text = o.text; if (o.cls) c.cls = String(o.cls); } c.parentElement = this; this.children.push(c); return c; },
    createDiv(o) { return this.createEl("div", o); },
    createSpan(o) { return this.createEl("span", o); },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener() {},
    removeEventListener() {},
    setAttribute(k, v) { this.attrs = this.attrs || {}; this.attrs[k] = v; },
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
  "setVnsTooltip", "setElStyle", "CLOUD_ASR_SILICONFLOW_MODELS", "CLOUD_ASR_DEFAULTS", "cloudAsrConfig", "cloudAsrShouldUse", "cloudAsrReady", "cloudAsrProviderLabel", "cloudAsrGuide", "cloudAsrErrorText",
  `${clsSrc}\n;var DEFAULT_PROMPT_DEEP_TS = ${JSON.stringify(promptTpl("deep-video"))};var DEFAULT_PROMPT_DEEP_ARTICLE = ${JSON.stringify(promptTpl("deep-article"))};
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
    const card = host.createDiv({ cls: "vns-env" });
    host.createDiv({ cls: "vns-env-status", text: "stub 检测中…" });
    if (foldContent) for (const build of Object.values(foldContent)) build(card);
  }), vnsLogStub, renderDocStub, shortcutHelpers.PLAYER_SHORTCUT_ACTIONS, shortcutHelpers.playerShortcutText, shortcutHelpers.playerShortcutLabel, shortcutHelpers.playerShortcutWithCode, shortcutHelpers.playerShortcutClear, shortcutHelpers.playerMouseText, shortcutHelpers.playerMouseWithGesture, shortcutHelpers.playerMouseClear, shortcutHelpers.createMouseClickRecognizer, shortcutHelpers.PLAYER_MOUSE_DBL_MS,
  (el, text) => { if (el && el.setAttribute) el.setAttribute("title", String(text == null ? "" : text)); }, (el, prop, value) => { if (el && el.style) el.style[prop] = value; }, require("../src/lib/cloud-asr.js").CLOUD_ASR_SILICONFLOW_MODELS, require("../src/lib/cloud-asr.js").CLOUD_ASR_DEFAULTS, require("../src/lib/cloud-asr.js").cloudAsrConfig, require("../src/lib/cloud-asr.js").cloudAsrShouldUse, require("../src/lib/cloud-asr.js").cloudAsrReady, require("../src/lib/cloud-asr.js").cloudAsrProviderLabel, require("../src/lib/cloud-asr.js").cloudAsrGuide, require("../src/lib/cloud-asr.js").cloudAsrErrorText);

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
    const flatAll = (el, out) => { for (const c of el.children) { out.push(c); flatAll(c, out); } return out; };
    const allTop = flatAll(tab.containerEl, []);
    const hasCls = (n, c) => String(n.cls || "").split(/\s+/).includes(c);
    const biliFoldTop = allTop.find((n) => hasCls(n, "vns-platform-fold"));
    const platformEntryRow = byName("平台登录情况");
    const btnTexts = settingsSeen.flatMap((s) => s.buttons.map((b) => b.buttonText)).filter(Boolean);
    const dlRow = byName("下载中心");
    const checks = [
      ["顶层条目「平台登录情况」（B站 + 抖音合并）", !!platformEntryRow && !!biliFoldTop],
      ["不再有独立的 B站/抖音 登录条目", !byName("B站登录情况") && !byName("抖音登录情况")],
      ["顶层条目只显示登录概要（没有按钮）", !!platformEntryRow && platformEntryRow.buttons.length === 0 && /登录/.test(String(platformEntryRow.desc || ""))],
      ["顶层条目概要同时包含 B站 与 抖音 登录状态", /B站/.test(String((platformEntryRow || {}).desc || "")) && /(抖音|重新抓取)/.test(String((platformEntryRow || {}).desc || ""))],
      ["B站收藏夹按键已移除", !has("B站收藏夹")],
      ["收藏夹两个开关已移除（固定开启）", !has("轻量模式也转录（生成时间戳）") && !has("转录不到人声时读画面文字")],
      ["顶层不残留「管理」入口（小窗口已删）", !btnTexts.some((t) => t === "管理")],
      ["下载中心入口已删除（体检面板已内联设置页）", !dlRow],
      ["网盘视频直连开关已移除（固定默认）", !has("网盘视频用插件播放器直连")],
      ["百度网盘登录小字简短", !!byName("百度网盘登录") && String(byName("百度网盘登录").desc || "").length <= 40],
      ["同步模式选项已移除（固定轻量）", !has("同步模式")],
      ["每次同步条数 / 翻页间隔已移除（固定默认）", !has("每次同步条数") && !has("翻页间隔（秒）")],
      // 下载类行收在体检行的折叠区：设置页不该再平铺这些独立行
      ["设置页不再平铺「语音模型文件」", !has("语音模型文件")],
      ["设置页不再平铺「Python 依赖」", !has("Python 依赖")],
      ["「模型存放目录」收进体检行折叠区", has("模型存放目录")],
      ["测试本地转录", has("测试本地转录")],
      ["设置页不再显示 PDF 打开方式 / PDF 色彩 / 网页阅读视图", !has("PDF 打开方式") && !has("PDF 色彩") && !has("网页阅读视图")],
      ["阅读器正文字号", has("阅读器正文字号")],
      ["阅读器正文宽度", has("阅读器正文宽度")],
      ["测试连接（按路由只留一条）", has("测试连接")],
    ];
    console.log(`\nmagpie=${magpie}: 渲染 ${settingsSeen.length} 个设置项`);
    for (const [label, cond] of checks) {
      console.log(`  ${cond ? "PASS" : "FAIL"} ${label}`);
      if (!cond) failed += 1;
    }
    // 2026-12-09：两个提示词模板要收进「自定义提示词模板」的折叠体（details > fold-body）
    // 1.2.2 起「token 用量」也是一个 details 折叠体，所以不再假设全页只有一个 details
    const walkAll = (el, out) => { for (const c of el.children) { out.push(c); walkAll(c, out); } return out; };
    const inDetails = (name) => {
      const r = byName(name);
      if (!r) return false;
      for (let p = r.container; p; p = p.parentElement) if (p.tagName === "details") return true;
      return false;
    };
    const tmplOk = ["视频笔记提示词模板", "文章笔记提示词模板"].every(inDetails);
    console.log(`  ${tmplOk ? "PASS" : "FAIL"} 两个提示词模板收进「自定义提示词模板」折叠体`);
    if (!tmplOk) failed += 1;
    const usageOk = inDetails("清空 token 用量") && !!byName("清空 token 用量");
    console.log(`  ${usageOk ? "PASS" : "FAIL"} token 用量表收进折叠体`);
    if (!usageOk) failed += 1;
    console.log("  按钮:", [...new Set(btnTexts)].join(" / "));

    // 2026-12-22：平台登录情况 / 收件箱目录是行内展开区（Setting 行 + 箭头按钮 + 紧随其后的 div.vns-env-fold）
    const all = walkAll(tab.containerEl, []);
    const isFold = (n) => hasCls(n, "vns-platform-fold");
    const folds = all.filter(isFold);
    const foldEl = folds[0] || null;   // <div class="vns-env-fold vns-platform-fold">
    const hasBtn = (row) => {
      const w = (n) => { if (hasCls(n, "vns-env-fold-btn")) return true; return (n.children || []).some(w); };
      return !!row && w(row.controlEl);
    };
    const foldElsIn = (name) => { const r = byName(name); return !!r && !!foldEl && r.container === foldEl; };
    const biliRows = ["B站账号"];
    const biliNativeRowGone = !byName("B站使用原生播放器");
    const dyRows = ["抖音 Cookie", "YouTube 登录", "TikTok 登录", "百度网盘登录", "启动时自动同步", "定时同步间隔（分钟）", "立即同步", "后台预取收藏夹个数"];
    const foldChecks = [
      ["平台展开区是 div.vns-env-fold（1.11.3 行内展开区）", folds.length === 1 && foldEl.tagName === "div" && hasCls(foldEl, "vns-env-fold")],
      ["平台展开区默认收起（display:none）", !!foldEl && foldEl.style.display === "none"],
      ["平台条目行带行内展开箭头（vns-env-fold-btn）", hasBtn(byName("平台登录情况"))],
      ["B站相关设置全部落在平台展开区里", biliRows.every(foldElsIn)],
      ["「B站使用原生播放器」开关已从设置页移除（固定开启）", biliNativeRowGone],
      ["抖音相关设置全部落在平台展开区里", dyRows.every(foldElsIn)],
      ["收件箱目录是行内展开区（div.vns-inbox-fold）", all.some((n) => n.tagName === "div" && hasCls(n, "vns-inbox-fold"))],
      ["收件箱目录行带行内展开箭头", hasBtn(byName("收件箱目录"))],
    ];
    for (const [label, cond] of foldChecks) {
      console.log(`  ${cond ? "PASS" : "FAIL"} ${label}`);
      if (!cond) failed += 1;
    }

    // ── UI 评审回归（2026-12-08） ──
    // P0-⑤：设置说明不得再被 stripDescs 整块删掉——有 desc 的设置项必须原样留在容器树里
    const descsKept = settingsSeen.filter((s) => s.desc).length;
    const regChecks = [
      ["P0-⑤ 设置说明保留（没有 stripDescs 函数）", !/const stripDescs|setTimeout\(stripDescs/.test(clsSrc)],
      ["P0-⑤ 有说明的设置项数量 > 0（本次渲染）", descsKept > 0],
      // 用户要求去掉「中标题」这一层：分组不再画 h4/summary 标题，只剩分区标题 + 卡片
      ["P0-⑥ 设置页不再画分组小标题", !/createEl\("h4", \{ cls: "vns-set-group-title"/.test(clsSrc) && !/createEl\("summary", \{ cls: "vns-set-group-title"/.test(clsSrc)],
      // 「更多目录」独立折叠行已按用户要求删除——低频目录收进「收件箱目录」行的展开区（div.vns-env-fold）
      ["低频目录折叠区存在（vns-inbox-fold）", /vns-inbox-fold/.test(clsSrc) && /收件箱目录/.test(clsSrc)],
      // 平台小窗口已整体迁入设置页：VnsHubModal / openLoginHub 不应残留
      ["平台小窗口已删除（VnsHubModal）", !/class VnsHubModal extends Modal/.test(src)],
      ["平台小窗口入口 openLoginHub 已删除", !/openLoginHub/.test(src)],
      ["旧平台入口行「平台（B站 / 抖音）」已删除", !/setName\("平台（B站 \/ 抖音）"\)/.test(clsSrc)],
      ["环境体检渲染可复用（renderEnvPanel）", /function renderEnvPanel\(/.test(src)],
      ["平台条目展开区由 mountPlatformFold 创建（vns-env-fold 版）", /mountPlatformFold\(rowEl, groupEl, secId, btnCtl, label, onToggle\)/.test(clsSrc) && /vns-platform-fold/.test(clsSrc)],
      ["折叠项统一收到卡片末尾（liftFoldsToBottom）", /liftFoldsToBottom/.test(clsSrc) && /vns-set-fold/.test(clsSrc)],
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
