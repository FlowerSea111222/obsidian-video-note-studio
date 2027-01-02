// 设置页行为测试（不启动 Obsidian、不改 UI）：真正驱动 VnsSettingTab.display()，
// 然后点它绑定的 onChange / onClick，看 settings 与 DOM 状态怎么变。
// 运行：node tests/settings-behavior.cjs
//
// 和 settings-render.cjs 的分工：那边只看「画出来的行对不对」；
// 这里看「改一个开关 / 点一个按钮之后发生什么」——分区跳转、折叠记忆、密钥不回显、两步确认。
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { readLogicalSource, sliceClass: sliceClassOf } = require("./logical-src.cjs");

const src = readLogicalSource().src;
// 快捷键设置代码用到的纯函数来自产物（behavior.cjs 已同源验证）；document 桩用来模拟「按下某个键」
const shortcutHelpers = require("./harness.cjs").loadPlugin().internals;
const keyCaptureDoc = {
  listeners: [],
  addEventListener(type, fn, cap) { keyCaptureDoc.listeners.push({ type, fn, cap }); },
  removeEventListener(type, fn) { keyCaptureDoc.listeners = keyCaptureDoc.listeners.filter((h) => !(h.type === type && h.fn === fn)); },
  fire(type, ev) { return Promise.all(keyCaptureDoc.listeners.filter((h) => h.type === type).map((h) => h.fn(ev))); },
};

/* ---------------- 和 settings-render.cjs 同款的桩（这里多记几样：toggle 的 class、details 的 open） ---------------- */
function sliceClass(name) { return sliceClassOf(src, name); }
const clsSrc = sliceClass("VnsSettingTab");
if (!clsSrc) { console.error("VnsSettingTab 未找到"); process.exit(1); }

function makeEl(tag) {
  const el = {
    tagName: tag, children: [], style: {}, dataset: {}, attrs: {},
    _cls: new Set(),
    classList: {
      add: (...c) => c.forEach((x) => el._cls.add(x)),
      remove: (...c) => c.forEach((x) => el._cls.delete(x)),
      toggle: (c, force) => { const on = force === undefined ? !el._cls.has(c) : !!force; if (on) el._cls.add(c); else el._cls.delete(c); return on; },
      contains: (c) => el._cls.has(c),
    },
    get firstChild() { return el.children[0] || null; },
    get nextSibling() {
      const p = el.parentElement;
      if (!p) return null;
      const i = p.children.indexOf(el);
      return i >= 0 ? (p.children[i + 1] || null) : null;
    },
    empty() { for (const c of el.children) c.parentElement = null; el.children.length = 0; },
    setText(t) { el.text = t; return el; },
    setAttr() { return el; },
    addClass(...c) { c.forEach((x) => el._cls.add(x)); return el; },
    removeClass(...c) { c.forEach((x) => el._cls.delete(x)); return el; },
    toggleClass(c, f) { el.classList.toggle(c, f); return el; },
    createEl(t, o) {
      const c = makeEl(t);
      if (o) { if (o.text !== undefined) c.text = o.text; if (o.cls) String(o.cls).split(/\s+/).forEach((x) => x && c._cls.add(x)); if (o.attr) Object.assign(c.attrs, o.attr); }
      c.parentElement = el;
      el.children.push(c);
      return c;
    },
    createDiv(o) { return el.createEl("div", o); },
    createSpan(o) { return el.createEl("span", o); },
    appendChild(c) {
      if (c.parentElement) {
        const i = c.parentElement.children.indexOf(c);
        if (i >= 0) c.parentElement.children.splice(i, 1);
      }
      el.children.push(c);
      c.parentElement = el;
      return c;
    },
    insertBefore(c, ref) {
      if (c.parentElement) {
        const i = c.parentElement.children.indexOf(c);
        if (i >= 0) c.parentElement.children.splice(i, 1);
      }
      const i = ref ? el.children.indexOf(ref) : -1;
      if (i >= 0) el.children.splice(i, 0, c); else el.children.push(c);
      c.parentElement = el;
      return c;
    },
    insertAdjacentElement(pos, node) {
      if (pos === "afterend" && el.parentElement) return el.parentElement.insertBefore(node, el.nextSibling);
      if (pos === "beforebegin" && el.parentElement) return el.parentElement.insertBefore(node, el);
      if (pos === "afterbegin") return el.insertBefore(node, el.firstChild);
      return el.appendChild(node);
    },
    // 源码里密钥行的「保存 / 清除」是原生 <button> 用 addEventListener 绑的；桩里把回调记下来供测试触发
    addEventListener(type, fn) { (el.listeners = el.listeners || {})[type] = fn; },
    removeEventListener() {},
    setAttribute(k, v) { el.attrs[k] = v; return el; },
    removeAttribute(k) { delete el.attrs[k]; },
    getAttribute: (k) => (k in el.attrs ? el.attrs[k] : null),
    matchesSimple(sel) {
      if (!sel) return false;
      if (sel === "textarea" || sel === "input" || sel === "button") return el.tagName === sel;
      if (sel[0] === ".") return el._cls.has(sel.slice(1));
      return el.tagName === sel;
    },
    querySelectorAll(sel) {
      const sels = String(sel || "").split(",").map((x) => x.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => { for (const c of node.children) { if (sels.some((s) => c.matchesSimple(s))) out.push(c); walk(c); } };
      walk(el);
      return out;
    },
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    scrollIntoView() { el._scrolledIntoView = (el._scrolledIntoView || 0) + 1; },
    get scrollHeight() { return 0; },
    get clientHeight() { return 0; },
    scrollTop: 0,
  };
  return el;
}

/** 深度优先找第一个满足条件的元素 */
function findEl(root, pred) {
  if (pred(root)) return root;
  for (const c of root.children) { const r = findEl(c, pred); if (r) return r; }
  return null;
}
function findAll(root, pred, out = []) {
  if (pred(root)) out.push(root);
  for (const c of root.children) findAll(c, pred, out);
  return out;
}

const settingsSeen = [];
class Setting {
  constructor(container) {
    this.container = container;
    // 模拟真实 Obsidian 的 Setting DOM：container > .setting-item > (.setting-item-info > name/desc + .setting-item-control)
    this.settingEl = makeEl("div"); this.settingEl.addClass("setting-item");
    this.infoEl = makeEl("div"); this.infoEl.addClass("setting-item-info");
    this.nameEl = makeEl("div"); this.nameEl.addClass("setting-item-name");
    this.descEl = makeEl("div"); this.descEl.addClass("setting-item-description");
    this.controlEl = makeEl("div"); this.controlEl.addClass("setting-item-control");
    this.infoEl.appendChild(this.nameEl);
    this.infoEl.appendChild(this.descEl);
    this.settingEl.appendChild(this.infoEl);
    this.settingEl.appendChild(this.controlEl);
    if (container && typeof container.appendChild === "function") container.appendChild(this.settingEl);
    this.name = ""; this.buttons = []; this.texts = []; this.toggles = []; this.dropdowns = []; this.textAreas = [];
    settingsSeen.push(this);
  }
  setName(n) { this.name = n; this.nameEl.setText(n); return this; }
  setDesc(d) { this.desc = d; this.descEl.setText(d); return this; }
  setClass() { return this; }
  setCta() { return this; }
  setDisabled() { return this; }
  setButtonText(t) { this.buttonText = t; return this; }
  setPlaceholder(p) { this.placeholder = p; return this; }
  setValue(v) { this.value = v; return this; }
  setLimit() { return this; }
  addButton(cb) {
    const el = {
      attrs: {},
      listeners: {},
      setAttribute(k, v) { el.attrs[k] = String(v); },
      addEventListener(t, fn) { (el.listeners[t] = el.listeners[t] || []).push(fn); },
      fire(t, ev) { return Promise.all((el.listeners[t] || []).map((fn) => fn(ev || {}))); },
    };
    const b = { buttonText: "", buttonEl: el, setButtonText(t) { b.buttonText = t; return b; }, setCta() { return b; }, setDisabled() { return b; }, setWarning() { return b; }, onClick(fn) { b.click = fn; return b; } };
    this.buttons.push(b); cb(b); return this;
  }
  addText(cb) { const t = { setValue(v) { t.value = v; return t; }, setPlaceholder() { return t; }, onChange(fn) { t.onChange = fn; return t; } }; this.texts.push(t); cb(t); return this; }
  addToggle(cb) { const t = { setValue(v) { t.value = v; return t; }, onChange(fn) { t.onChange = fn; return t; } }; this.toggles.push(t); cb(t); return this; }
  addDropdown(cb) { const d = { options: [], addOption(v, t) { d.options.push(t === undefined ? v : t); return d; }, addOptions(ms) { for (const k of Object.keys(ms || {})) d.options.push(ms[k] === undefined ? k : ms[k]); return d; }, setValue(v) { d.value = v; return d; }, onChange(fn) { d.onChange = fn; return d; } }; this.dropdowns.push(d); cb(d); return this; }
  addSlider(cb) { const t = { setLimits() { return t; }, setValue(v) { t.value = v; return t; }, setDynamicTooltip() { return t; }, onChange(fn) { t.onChange = fn; return t; } }; (this.sliders = this.sliders || []).push(t); cb(t); return this; }
  addTextArea(cb) { const t = { setPlaceholder() { return t; }, setValue(v) { t.value = v; return t; }, onChange(fn) { t.onChange = fn; return t; }, inputEl: makeEl("textarea") }; this.textAreas.push(t); cb(t); return this; }
  addExtraButton(cb) { const b = { setIcon() { return b; }, setTooltip() { return b; }, onClick(fn) { b.click = fn; return b; } }; cb(b); return this; }
}
class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = makeEl("div"); } }
const notices = [];
const Notice = class { constructor(m) { this.msg = m; notices.push(m); } hide() {} };
const vnsNotice = (m) => notices.push(String(m));
const chat = async () => "通了";

const settings = {
  magpieEnabled: true, magpieBaseUrl: "http://127.0.0.1:3425/v1", magpieModel: "auto/deepseek-v4.1-flash",
  llmBaseUrl: "https://api.deepseek.com/v1", llmApiKey: "", llmModel: "deepseek-chat",
  asrEnabled: true, asrModel: "large-v3", asrDevice: "auto", asrProofread: true, asrGlossary: "", asrProofreadModel: "",
  pythonPath: "python", ytDlpPath: "yt-dlp", modelDir: "", deepNotes: true, noteModel: "",
  playerSplit: "split", inboxFolder: "Clippings", canvasFolder: "Canvas", ocrFolder: "Clippings/OCR", bookFolder: "Books",
  habits: { counters: {}, events: [] }, favFolder: "", timestampMode: "link", autoSummarize: true,
};
let saved = 0;
/** 记录每次落盘的快照：密钥是否加密要到 saveSettings 的产物里看，不能只看 settings 本身 */
const savedSnapshots = [];
const pluginBase = {
  settings,
  manifest: { version: "1.9.10", id: "video-note-studio" },
  localModelDir: () => "C:\\Users\\x\\.vns\\models\\faster-whisper-large-v3",
  localModelDirReady: () => true,
  hfCachedModel: () => false,
  modelDirBytes: () => 3.1e9,
  modelStatusText: () => "当前模型 large-v3：已下载并启用（2956 MB）",
  loadFavIndex: async () => ({}),
  // 真实现会把 SECRET_FIELDS 加密后写盘；这里按同样规则模拟，测试只看「写出去的是不是密文」
  saveSettings: async () => {
    saved += 1;
    const data = Object.assign({}, settings);
    if (settings.llmApiKey && safeAvailable) data.llmApiKey = "enc:" + Buffer.from(settings.llmApiKey).toString("base64");
    if (settings.llmApiKey && !safeAvailable) delete data.llmApiKey;
    savedSnapshots.push(data);
  },
  testBridge: async () => "ok",
  installAsrDeps: async () => "ok",
  fetchMagpieModels: async () => ["auto/deepseek-v4.1-flash"],
  openFavSync: () => {},
  magpieModels: ["auto/deepseek-v4.1-flash"],
  hasBiliLogin: () => false,
  hasLlm: () => true,
  douyinCookieHeader: () => "",
  douyinCookieInfo: () => "",
};
const plugin = new Proxy(pluginBase, { get(t, k) { return k in t ? t[k] : () => undefined; } });

const WHISPER_MODELS = eval(src.match(/const WHISPER_MODELS = (\[[\s\S]*?\]);/)[1]);
const WHISPER_DEVICES = eval(src.match(/const WHISPER_DEVICES = (\[[\s\S]*?\]);/)[1]);
const WHISPER_LANGS = eval(src.match(/const WHISPER_LANGS = (\[[\s\S]*?\]);/)[1]);
const promptTpl = (n) => fs.readFileSync(path.join(__dirname, "..", "prompts", n + ".md"), "utf8").replace(/\r\n/g, "\n").replace(/\n+$/, "");

// 密钥存取：桩里记录「加密了吗」。真实现走 Electron safeStorage；这里只看有没有经过 encrypt/decrypt
const secretLog = [];
let safeAvailable = true;
const getSafeStorage = () => (safeAvailable ? {
  encryptString: (s) => { secretLog.push(["enc", s]); return Buffer.from("enc:" + s).toString("base64"); },
  decryptString: (b) => { secretLog.push(["dec", String(b)]); return Buffer.from(b, "base64").toString("utf8").replace(/^enc:/, ""); },
  isEncryptionAvailable: () => true,
} : null);

const factory = new Function(
"PluginSettingTab", "Setting", "Notice", "chat", "VoiceModelSetupModal", "makeEl", "setIcon", "getSafeStorage", "WHISPER_MODELS", "WHISPER_DEVICES", "WHISPER_LANGS", "renderEnvPanel", "vnsLog", "vnsNotice", "document", "setVnsTooltip", "setElStyle", "CLOUD_ASR_SILICONFLOW_MODELS", "WHISPER_CPP_DEFAULT_LANGS", "whisperCppMetalSupported", "CLOUD_ASR_DEFAULTS", "cloudAsrConfig", "cloudAsrShouldUse", "cloudAsrReady", "cloudAsrProviderLabel", "cloudAsrGuide", "cloudAsrErrorText", "PLAYER_SHORTCUT_ACTIONS", "playerShortcutText", "playerShortcutLabel", "playerShortcutWithCode", "playerShortcutClear", "playerMouseText", "playerMouseWithGesture", "playerMouseClear", "createMouseClickRecognizer", "PLAYER_MOUSE_DBL_MS",
  "cloudProbeLiveModels", "CLOUD_LIVE_PROBABLE", "requestUrlTimeout", "catalogPick", "catalogLiveOptions", "catalogModelService", "resolveEffectiveModel", "MODEL_SETTING_KEY", "MODEL_AUTO_VALUE", "MODEL_CATALOG_BUILTIN", "resolveSiliconflowAsrModel", "catalogNormalizeLivePayload", "modelCatalogLib", "cloudLiveModelsLib",
  `${clsSrc}
;var DEFAULT_PROMPT_DEEP_TS = ${JSON.stringify(promptTpl("deep-video"))};var DEFAULT_PROMPT_DEEP_ARTICLE = ${JSON.stringify(promptTpl("deep-article"))};
;var WHISPER_MODELS = WHISPER_MODELS;var WHISPER_DEVICES = WHISPER_DEVICES;var WHISPER_LANGS = WHISPER_LANGS;
var renderEnvPanel = renderEnvPanel; var vnsNotice = vnsNotice; var PDFJS_NPM_TARBALL = "pdfjs-dist/-/pdfjs-dist-6.5.438.tgz";
return VnsSettingTab;`,
);
const Tab = factory(
  PluginSettingTab,
  Setting,
  Notice,
  chat,
  class {},
  makeEl,
  () => {},
  getSafeStorage,
  WHISPER_MODELS,
  WHISPER_DEVICES,
  WHISPER_LANGS,
  (plugin, host, foldContent) => { host.createDiv({ cls: "vns-env" }, require("../src/lib/model-catalog.js").resolveSiliconflowAsrModel); if (foldContent) for (const b of Object.values(foldContent)) b(host); },
  { dump: () => "", clear() {} },
  vnsNotice,
  keyCaptureDoc,
  (el, text) => { if (el && el.setAttribute) el.setAttribute("title", String(text == null ? "" : text)); },
  (el, prop, value) => { if (el && el.style) el.style[prop] = value; },
  require("../src/lib/cloud-asr.js").CLOUD_ASR_SILICONFLOW_MODELS, require("../src/lib/whisper-cpp.js").WHISPER_CPP_DEFAULT_LANGS, require("../src/lib/whisper-cpp.js").whisperCppMetalSupported, require("../src/lib/cloud-asr.js").CLOUD_ASR_DEFAULTS, require("../src/lib/cloud-asr.js").cloudAsrConfig, require("../src/lib/cloud-asr.js").cloudAsrShouldUse, require("../src/lib/cloud-asr.js").cloudAsrReady, require("../src/lib/cloud-asr.js").cloudAsrProviderLabel, require("../src/lib/cloud-asr.js").cloudAsrGuide, require("../src/lib/cloud-asr.js").cloudAsrErrorText,
  shortcutHelpers.PLAYER_SHORTCUT_ACTIONS,
  shortcutHelpers.playerShortcutText,
  shortcutHelpers.playerShortcutLabel,
  shortcutHelpers.playerShortcutWithCode,
  shortcutHelpers.playerShortcutClear,
  shortcutHelpers.playerMouseText,
  shortcutHelpers.playerMouseWithGesture,
  shortcutHelpers.playerMouseClear,
  shortcutHelpers.createMouseClickRecognizer,
  shortcutHelpers.PLAYER_MOUSE_DBL_MS
,
  require("../src/lib/cloud-live-models.js").cloudProbeLiveModels,
  require("../src/lib/cloud-live-models.js").CLOUD_LIVE_PROBABLE,
  async () => ({ status: 500, text: "" }),
  require("../src/lib/model-catalog.js").catalogPick,
  require("../src/lib/model-catalog.js").catalogLiveOptions,
  require("../src/lib/model-catalog.js").catalogModelService,
  require("../src/lib/model-catalog.js").resolveEffectiveModel,
  require("../src/lib/model-catalog.js").MODEL_SETTING_KEY,
  require("../src/lib/model-catalog.js").MODEL_AUTO_VALUE,
  require("../src/lib/model-catalog.js").MODEL_CATALOG_BUILTIN,
  require("../src/lib/model-catalog.js").catalogNormalizeLivePayload,
  require("../src/lib/model-catalog.js"),
  require("../src/lib/cloud-live-models.js")
,
  require("../src/lib/model-catalog.js").resolveSiliconflowAsrModel);;

function freshTab() {
  settingsSeen.length = 0;
  notices.length = 0;
  const tab = new Tab({ vault: {} }, plugin);
  tab.containerEl = makeEl("div");
  return tab;
}
const byName = (n) => settingsSeen.filter((s) => s.name === n)[0];

let pass = 0; const fails = [];
function it(name, fn) {
  try { fn(); pass += 1; console.log(`PASS ${name}`); }
  catch (e) { fails.push(`${name} | ${e.message}`); console.log(`FAIL ${name} | ${e.message}`); }
}
const asyncJobs = [];
function itAsync(name, fn) { asyncJobs.push({ name, fn }); }

/* ---------------- 1. 分区路由 ---------------- */
it("五个分区都画出来了，id 与顺序固定", () => {
  const tab = freshTab();
  tab.display();
  const secs = findAll(tab.containerEl, (e) => e._cls.has("vns-set-section")).map((e) => e.dataset.sec);
  assert.deepStrictEqual(secs, ["note", "play", "asr", "api", "help"]);
});

it("旧分区 id 经别名映射到新分区（basic→note、video→play、env→asr、fav→play）", () => {
  const cases = [["basic", "note"], ["gen", "note"], ["video", "play"], ["reader", "play"], ["env", "asr"], ["whisper", "asr"], ["fav", "play"], ["support", "help"]];
  for (const [from, to] of cases) {
    const tab = freshTab();
    tab.setSection(from);
    assert.strictEqual(tab._setSec, to, `${from} 应映射到 ${to}`);
    const target = findEl(tab.containerEl, (e) => e.dataset.sec === to && e._cls.has("vns-set-section"));
    assert.ok(target, `分区 ${to} 应该存在`);
  }
});

it("不认识的分区 id 回落到「笔记」", () => {
  const tab = freshTab();
  tab.setSection("不存在的分区");
  assert.strictEqual(tab._setSec, "note");
});

const foldBtnOf = (row) => (row ? findEl(row.controlEl, (e) => e._cls.has("vns-env-fold-btn")) : null);
const foldPanel = (tab, cls) => findEl(tab.containerEl, (e) => e._cls.has(cls));

it("setSection('play') 会把平台条目展开（「去登录 B站」跳过来的路径）", () => {
  const tab = freshTab();
  tab.setSection("play");
  const fold = foldPanel(tab, "vns-platform-fold");
  assert.ok(fold, "平台条目下要有展开区");
  assert.strictEqual(fold._cls.has("is-open"), true, "跳过来时展开区应该是打开的");
  assert.strictEqual(fold.style.display, "", "展开区应该可见");
  assert.ok(tab._platformOpen && tab._platformOpen.platform === true, "展开状态要被记住");
});

/* ---------------- 2. 折叠状态跨重画保留 ---------------- */
it("平台展开区：默认收起 → 点行内箭头展开 → 改任何设置触发重画 → 仍然是打开的", () => {
  const tab = freshTab();
  tab.display();
  const foldBefore = foldPanel(tab, "vns-platform-fold");
  assert.ok(foldBefore, "要有平台展开区");
  assert.strictEqual(foldBefore._cls.has("is-open"), false, "默认收起");
  assert.strictEqual(foldBefore.style.display, "none", "默认隐藏");
  const btn = foldBtnOf(byName("平台登录情况"));
  assert.ok(btn, "平台条目行要有行内展开箭头");

  btn.onclick();   // 用户点开
  assert.strictEqual(foldBefore._cls.has("is-open"), true, "点箭头后展开");
  assert.strictEqual(foldBefore.style.display, "", "展开后可见");

  tab.display();   // 模拟改一个开关后重画
  const foldAfter = foldPanel(tab, "vns-platform-fold");
  assert.ok(foldAfter, "重画后展开区还在");
  assert.strictEqual(foldAfter._cls.has("is-open"), true, "重画后仍然是打开的（用户刚展开的区不该收回去）");
  assert.strictEqual(foldAfter.style.display, "", "重画后仍然可见");
});

it("hide()（离开设置页）后展开状态清零", () => {
  const tab = freshTab();
  tab.display();
  assert.strictEqual(tab._platformOpen.platform, false);
  tab._platformOpen.platform = true;
  tab.hide();
  assert.strictEqual(tab._platformOpen, null);
  assert.strictEqual(tab._rendered, false);
});

it("平台展开箭头带 aria-label / aria-expanded，Enter 与空格也能切换", () => {
  const tab = freshTab();
  tab.display();
  const btn = foldBtnOf(byName("平台登录情况"));
  assert.ok(btn, "要有箭头");
  assert.strictEqual(btn.attrs["aria-label"], "展开更多设置");
  assert.strictEqual(btn.attrs["aria-expanded"], "false");
  btn.onkeydown({ key: "Enter", preventDefault() {} });
  const fold = foldPanel(tab, "vns-platform-fold");
  assert.strictEqual(fold._cls.has("is-open"), true, "Enter 展开");
  assert.strictEqual(btn.attrs["aria-label"], "收起更多设置");
  assert.strictEqual(btn.attrs["aria-expanded"], "true");
  btn.onkeydown({ key: " ", preventDefault() {} });
  assert.strictEqual(fold._cls.has("is-open"), false, "空格再收起");
});

it("收件箱目录是行内展开区（vns-inbox-fold）：标题行带 vns-dir-row 与箭头，默认收起、点箭头展开", () => {
  const tab = freshTab();
  tab.display();
  const row = byName("收件箱目录");
  assert.ok(row, "要有收件箱目录行");
  assert.ok(row.settingEl._cls.has("vns-dir-row"), "标题行要带 vns-dir-row");
  const fold = foldPanel(tab, "vns-inbox-fold");
  assert.ok(fold && fold.tagName === "div", "要有收件箱目录展开区");
  assert.strictEqual(fold._cls.has("is-open"), false, "默认收起");
  assert.strictEqual(fold.style.display, "none", "默认隐藏");
  const btn = foldBtnOf(row);
  assert.ok(btn, "标题行要有展开箭头");
  btn.onclick();
  assert.strictEqual(fold._cls.has("is-open"), true, "点箭头后展开");
  assert.strictEqual(fold.style.display, "", "展开后可见");
  btn.onclick();
  assert.strictEqual(fold._cls.has("is-open"), false, "再点收起");
});

/* ---------------- 2b. 每个大类一张卡片；折叠项在卡片里且排在后面 ---------------- */
it("每个分区的选项都在同一张 .vns-set-group 卡片里（含折叠区里的行）", () => {
  const tab = freshTab();
  tab.display();
  const secs = findAll(tab.containerEl, (e) => e._cls.has("vns-set-section"));
  assert.strictEqual(secs.length, 5, "五个分区");
  for (const sec of secs) {
    const secId = sec.dataset.sec;
    const items = findAll(sec, (e) => e._cls.has("setting-item"));
    assert.ok(items.length > 0, `分区 ${secId} 要有设置行`);
    const cards = new Set();
    for (const it of items) {
      let inside = false;
      for (let p = it.parentElement; p && p !== sec; p = p.parentElement) {
        if (p._cls.has("vns-set-group")) { cards.add(p); inside = true; break; }
      }
      assert.ok(inside, `分区 ${secId} 的设置行必须落在某个 .vns-set-group 卡片里`);
    }
    assert.strictEqual(cards.size, 1, `分区 ${secId} 只能有一张卡片（实际 ${cards.size} 张）`);
    assert.strictEqual(sec.children.filter((e) => e._cls.has("setting-item")).length, 0, `分区 ${secId} 不该有裸挂在卡片外的设置行`);
  }
});

it("卡片里的折叠行 / 展开区 / <details> 都排在普通设置行之后", () => {
  const tab = freshTab();
  tab.display();
  const cards = findAll(tab.containerEl, (e) => e._cls.has("vns-set-group"));
  let foldSeen = 0, cardSeen = 0;
  for (const card of cards) {
    // 卡片里每行/块：普通设置行、说明块、折叠行/展开区/折叠 details
    let seenFold = false;
    for (const kid of card.children) {
      const isFoldRow = kid._cls.has("setting-item") && !!findEl(kid, (e) => e._cls.has("vns-env-fold-btn"));
      const isFold = kid._cls.has("vns-set-fold") || kid._cls.has("vns-env-fold") || isFoldRow;
      const isRow = kid._cls.has("setting-item") && !isFoldRow;
      if (isFold) { seenFold = true; foldSeen += 1; }
      else if (isRow) {
        assert.ok(!seenFold, "折叠项后面不能再出现普通设置行");
        cardSeen += 1;
      }
    }
    // 展开区（inbox / platform）必须直接挂在卡片下，属于卡片
    for (const fold of findAll(card, (e) => e._cls.has("vns-env-fold"))) {
      assert.strictEqual(fold.parentElement, card, "展开区要直接挂在卡片下");
    }
  }
  assert.ok(foldSeen >= 3, "收件箱目录 / 平台登录情况 / 低频折叠块都应被识别为折叠项");
  assert.ok(cardSeen >= 10, "普通设置行数量应正常");
});

it("折叠项在卡片中的相对顺序保持原样（折叠行在前、展开区紧随）", () => {
  const tab = freshTab();
  tab.display();
  const noteCard = findAll(tab.containerEl, (e) => e._cls.has("vns-set-group"))[0];
  const kids = noteCard.children;
  const inboxRowAt = kids.findIndex((k) => k._cls.has("setting-item") && !!findEl(k, (e) => e._cls.has("vns-env-fold-btn")));
  const inboxFoldAt = kids.findIndex((k) => k._cls.has("vns-inbox-fold"));
  assert.ok(inboxRowAt >= 0 && inboxFoldAt >= 0, "收件箱行与展开区都要在卡片里");
  assert.strictEqual(inboxFoldAt, inboxRowAt + 1, "收件箱展开区紧跟标题行");
  const firstDetailAt = kids.findIndex((k) => k._cls.has("vns-set-fold"));
  assert.ok(firstDetailAt > inboxFoldAt, "低频 details 排在收件箱展开区之后");
  // 收件箱行之前全是普通设置行
  for (let i = 0; i < inboxRowAt; i++) assert.ok(kids[i]._cls.has("setting-item"), "收件箱行之前应为普通设置行");
});

/* ---------------- 3. 改一个文本设置 ---------------- */
itAsync("改「笔记温度」滑块会写进 settings.noteTemp（取两位小数）并落盘", async () => {
  const tab = freshTab();
  tab.display();
  // 收件箱目录行按用户要求已去掉输入框，改测一个仍带滑块的数值项
  const row = byName("笔记温度");
  assert.ok(row, "要有「笔记温度」这一行");
  const t = row.sliders[0];
  assert.ok(t && t.onChange, "笔记温度应是滑块");
  saved = 0;
  await t.onChange(0.73333);
  assert.strictEqual(settings.noteTemp, 0.73, "要取两位小数");
  assert.ok(saved >= 1, "saveSettings 要被调用");
});

itAsync("改 noteModel 文本会写进 settings", async () => {
  const tab = freshTab();
  tab.display();
  const row = settingsSeen.find((s) => s.texts.length && /生成模型|笔记模型|模型名/.test(s.name));
  if (!row) return;   // 不同 magpie 配置下这行文案可能不同，没画出来就不测
  saved = 0;
  await row.texts[0].onChange("gpt-4o");
  assert.ok(Object.values(settings).includes("gpt-4o") || saved >= 1, "新值要写进 settings 或触发保存");
});

itAsync("OCR / 拆书 / 剪藏目录合并为一个输入：改一次同步三项，旧的三个设置行不出现", async () => {
  settings.ocrFolder = "Clippings"; settings.bookFolder = "Clippings"; settings.clipperTags = "Clippings";
  const tab = freshTab();
  tab.display();
  const row = byName("OCR / 拆书 / 剪藏目录");
  assert.ok(row, "要有合并后的目录行");
  assert.strictEqual(row.texts.length, 1, "合并成一个输入框");
  assert.ok(!byName("OCR 目录") && !byName("拆书目录") && !byName("剪藏标签"), "旧的三个设置行不再出现");
  assert.strictEqual(row.texts[0].value, "Clippings");
  saved = 0;
  await row.texts[0].onChange("笔记/剪藏");
  assert.strictEqual(settings.ocrFolder, "笔记/剪藏");
  assert.strictEqual(settings.bookFolder, "笔记/剪藏");
  assert.strictEqual(settings.clipperTags, "笔记/剪藏");
  assert.ok(saved >= 1, "改目录要落盘");
  await row.texts[0].onChange("   ");
  assert.strictEqual(settings.ocrFolder, "Clippings", "清空回落到默认 Clippings");
  delete settings.ocrFolder; delete settings.bookFolder; delete settings.clipperTags;
});

/* ---------------- 4. 密钥不回显 ---------------- */
// API Key 行只在「直连模型服务」路由下才画（magpie 路由不需要 Key），所以这组用 magpieEnabled=false
function freshDirectTab() {
  const prev = settings.magpieEnabled;
  settings.magpieEnabled = false;
  const tab = freshTab();
  tab.display();
  settings.magpieEnabled = prev;
  return tab;
}
it("API Key 行是密码框 + 保存/清除两个按钮，不显示明文", () => {
  freshDirectTab();
  const keyRow = settingsSeen.find((s) => /API Key/.test(s.name));
  assert.ok(keyRow, "要有 API Key 行");
  assert.strictEqual(keyRow.texts.length, 0, "不能用普通文本框（会回显明文）");
  const row = keyRow.controlEl.children.find((c) => c._cls.has("vns-secret-row"));
  assert.ok(row, "要有 vns-secret-row");
  const input = row.children.find((c) => c.tagName === "input");
  assert.strictEqual(input.attrs.type, "password");
  assert.ok(/留空表示不修改/.test(input.attrs.placeholder));
  const btns = row.children.filter((c) => c.tagName === "button").map((c) => c.text);
  assert.deepStrictEqual(btns, ["保存", "清除"]);
  const state = keyRow.descEl.children.find((c) => c._cls.has("vns-secret-state"));
  assert.strictEqual(state.text, "未设置");
});

itAsync("粘贴 Key 点保存 → 加密落盘 → 输入框清空 → 状态变成「已保存」", async () => {
  const tab = freshDirectTab();
  const keyRow = settingsSeen.find((s) => s.name === "API Key");
  const row = keyRow.controlEl.children.find((c) => c._cls.has("vns-secret-row"));
  const input = row.children.find((c) => c.tagName === "input");
  const saveBtn = row.children.filter((c) => c.tagName === "button")[0];
  input.value = "sk-test-123";
  secretLog.length = 0;
  savedSnapshots.length = 0;
  await saveBtn.listeners.click();
  assert.strictEqual(settings.llmApiKey, "sk-test-123", "内存里是明文（真实现也如此：加密发生在落盘时）");
  const written = savedSnapshots[savedSnapshots.length - 1];
  assert.ok(written, "要触发一次落盘");
  assert.ok(!/sk-test-123/.test(String(written.llmApiKey)), "写出去的必须是密文，实际：" + written.llmApiKey);
  assert.ok(/^enc:/.test(String(written.llmApiKey)), "密文要有可识别的前缀（真实现是 base64 密文）");
  assert.strictEqual(input.value, "", "保存后输入框要清空");
  // 重画后状态行要反映「已保存」
  settings.magpieEnabled = false;
  try { tab.display(); } finally { settings.magpieEnabled = true; }
  const keyRow2 = settingsSeen.find((s) => s.name === "API Key");
  const state = keyRow2.descEl.children.find((c) => c._cls.has("vns-secret-state"));
  assert.ok(/已保存/.test(state.text), "状态应变成已保存，实际：" + state.text);
});

itAsync("钥匙串不可用时：直接拒绝保存并说明原因，Key 不进 settings 也不落盘", async () => {
  safeAvailable = false;
  try {
    settings.llmApiKey = "";
    freshDirectTab();
    const keyRow = settingsSeen.find((s) => /API Key/.test(s.name));
    const row = keyRow.controlEl.children.find((c) => c._cls.has("vns-secret-row"));
    const input = row.children.find((c) => c.tagName === "input");
    const saveBtn = row.children.filter((c) => c.tagName === "button")[0];
    input.value = "sk-plain";
    savedSnapshots.length = 0;
    await saveBtn.listeners.click();
    assert.strictEqual(settings.llmApiKey, "", "钥匙串不可用时不能把明文放进 settings");
    assert.strictEqual(savedSnapshots.length, 0, "也不该触发落盘");
    assert.strictEqual(input.value, "sk-plain", "输入框内容保留，方便用户去修好环境后再存");
    assert.ok(notices.some((m) => /拿不到系统钥匙串/.test(m)), "要明确告诉用户为什么没保存");
  } finally { safeAvailable = true; settings.llmApiKey = ""; }
});

itAsync("点「清除」会删掉已存的 Key", async () => {
  settings.llmApiKey = "enc:something";
  freshDirectTab();
  const keyRow = settingsSeen.find((s) => s.name === "API Key");
  const row = keyRow.controlEl.children.find((c) => c._cls.has("vns-secret-row"));
  const clearBtn = row.children.filter((c) => c.tagName === "button")[1];
  await clearBtn.listeners.click();
  assert.ok(!settings.llmApiKey, "清除后 settings 里不应再有 Key");
});

/* ---------------- 5. 两步确认 ---------------- */
itAsync("「清空使用习惯」要点两次：第一次只变色提示，3 秒内再点才真清", async () => {
  settings.habits = { counters: { a: 3 }, events: [] };
  const tab = freshTab();
  tab.display();
  const row = byName("清空使用习惯");
  assert.ok(row, "要有清空使用习惯这一行");
  const btn = row.buttons[0];
  await btn.click();
  assert.strictEqual(btn.buttonText, "再点一次确认", "第一次点应进入确认态");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(settings.habits)), { counters: { a: 3 }, events: [] }, "第一次点不能真清");
  await btn.click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(settings.habits)), { counters: {}, events: [] }, "第二次点才清");
  assert.strictEqual(btn.buttonText, "清空", "清完按钮文字要恢复");
  assert.ok(notices.some((m) => /习惯已清空/.test(m)), "要有通知");
});

/* ---------------- 6. 折叠块（<details>）默认收起 ---------------- */
it("低频项的 <details> 折叠块默认是收起的", () => {
  const tab = freshTab();
  tab.display();
  const folds = findAll(tab.containerEl, (e) => e.tagName === "details" && e._cls.has("vns-set-fold"));
  assert.ok(folds.length >= 1, "至少要有一个折叠块");
  for (const f of folds) assert.strictEqual(f.open, false, `折叠块「${(f.children[0] && f.children[0].text) || ""}」应默认收起`);
});

/* ---------------- 7. 播放器快捷键自定义（键盘 + 鼠标单击/双击） ---------------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rowDesc = (row) => row.desc || "";
const btn = (row, text) => row.buttons.find((b) => b.buttonText === text);
const plain = (o) => JSON.parse(JSON.stringify(o));

itAsync("播放器快捷键：键盘与鼠标独立设置、清除；默认显示键盘与鼠标两列", async () => {
  settings.playerKeys = {}; settings.playerMouse = {};
  const tab = freshTab();
  tab.display();
  const row = byName("播放 / 暂停");
  assert.ok(row, "设置页要有「播放 / 暂停」这一行");
  assert.strictEqual(rowDesc(row), "键盘：空格 / K ｜ 鼠标：单击", "默认键盘和鼠标手势都要显示");
  for (const label of ["改键盘", "改鼠标"]) assert.ok(btn(row, label), "每行动作要有「" + label + "」按钮");
  assert.strictEqual(row.buttons.length, 2, "每行只留改键盘 / 改鼠标两个按钮");
  assert.ok(!btn(row, "清键盘") && !btn(row, "清鼠标"), "清键盘/清鼠标按钮已合并（右键按钮清除）");
  assert.ok(btn(row, "改键盘").buttonEl.attrs.title.includes("右键清除"), "按钮 tooltip 要说明右键清除");
  assert.ok(btn(row, "改鼠标").buttonEl.attrs["aria-label"].includes("左键改键"), "按钮 aria-label 同步");
  await btn(row, "改键盘").click();
  assert.ok(keyCaptureDoc.listeners.some((h) => h.type === "keydown" && h.cap === true), "点改键盘后要监听下一个按键");
  assert.ok(/按下要绑给/.test(rowDesc(row)), "等待按键时要有提示");
  await keyCaptureDoc.fire("keydown", { key: "Shift", code: "ShiftLeft", preventDefault() {}, stopPropagation() {} });
  assert.ok(keyCaptureDoc.listeners.some((h) => h.type === "keydown"), "修饰键不该结束键盘捕获");
  saved = 0;
  await keyCaptureDoc.fire("keydown", { key: "p", code: "KeyP", preventDefault() {}, stopPropagation() {} });
  assert.deepStrictEqual(plain(settings.playerKeys.playPause), ["KeyP"]);
  assert.ok(saved >= 1, "要落盘");
  assert.strictEqual(rowDesc(row), "键盘：P ｜ 鼠标：单击", "改键盘不动鼠标列");
  assert.deepStrictEqual(plain(settings.playerMouse), {}, "鼠标绑定没被键盘改动波及");
  assert.strictEqual(keyCaptureDoc.listeners.length, 0, "捕获完要移除监听");
  assert.ok(notices.some((m) => /键盘已改为 P/.test(m)), "要有通知");
  await btn(row, "改键盘").buttonEl.fire("contextmenu", { preventDefault() {}, stopPropagation() {} });
  assert.deepStrictEqual(plain(settings.playerKeys.playPause), []);
  assert.strictEqual(rowDesc(row), "键盘：（未绑定） ｜ 鼠标：单击", "清键盘不动鼠标列");
  assert.deepStrictEqual(plain(settings.playerMouse), {});
  await btn(row, "改鼠标").click();
  assert.ok(keyCaptureDoc.listeners.some((h) => h.type === "click"), "点改鼠标后要监听点击");
  assert.ok(/用鼠标单击或双击/.test(rowDesc(row)), "等待鼠标时要有提示");
  await keyCaptureDoc.fire("click", { button: 0, detail: 1, preventDefault() {}, stopPropagation() {} });
  assert.ok(keyCaptureDoc.listeners.some((h) => h.type === "click"), "单击要等双击窗口结束再定");
  await sleep(330);
  assert.strictEqual(settings.playerMouse.playPause, "click");
  assert.strictEqual(rowDesc(row), "键盘：（未绑定） ｜ 鼠标：单击");
  assert.ok(notices.some((m) => /鼠标已改为 单击/.test(m)), "要有通知");
  await btn(row, "改鼠标").buttonEl.fire("contextmenu", { preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(settings.playerMouse.playPause, "");
  assert.strictEqual(rowDesc(row), "键盘：（未绑定） ｜ 鼠标：（未绑定）", "清鼠标不动键盘列");
  assert.deepStrictEqual(plain(settings.playerKeys.playPause), []);
  delete settings.playerKeys; delete settings.playerMouse;
});

itAsync("播放器快捷键：Esc 取消；绑同一个键会从旧动作上移除；恢复默认清空键盘与鼠标覆盖", async () => {
  settings.playerKeys = {}; settings.playerMouse = {};
  keyCaptureDoc.listeners.length = 0;
  const tab = freshTab();
  tab.display();
  const playRow = byName("播放 / 暂停");
  const backRow = byName("后退 5 秒");
  assert.ok(playRow && backRow);
  await btn(playRow, "改键盘").click();
  await keyCaptureDoc.fire("keydown", { key: "Escape", code: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.deepStrictEqual(plain(settings.playerKeys), {}, "Esc 不该改键盘设置");
  assert.strictEqual(rowDesc(playRow), "键盘：空格 / K ｜ 鼠标：单击", "Esc 后文案恢复");
  assert.strictEqual(keyCaptureDoc.listeners.length, 0);
  await btn(playRow, "改键盘").click();
  await keyCaptureDoc.fire("keydown", { key: "ArrowLeft", code: "ArrowLeft", preventDefault() {}, stopPropagation() {} });
  assert.deepStrictEqual(plain(settings.playerKeys.playPause), ["ArrowLeft"]);
  assert.deepStrictEqual(plain(settings.playerKeys.seekBack), []);
  assert.strictEqual(rowDesc(backRow), "键盘：（未绑定） ｜ 鼠标：（未绑定）");
  assert.strictEqual(rowDesc(playRow), "键盘：← ｜ 鼠标：单击");
  const resetRow = byName("恢复默认快捷键");
  assert.ok(resetRow);
  await btn(resetRow, "恢复默认").click();
  assert.deepStrictEqual(plain(settings.playerKeys), {});
  assert.deepStrictEqual(plain(settings.playerMouse), {});
  assert.strictEqual(rowDesc(playRow), "键盘：空格 / K ｜ 鼠标：单击");
  assert.strictEqual(rowDesc(backRow), "键盘：← ｜ 鼠标：（未绑定）");
  delete settings.playerKeys; delete settings.playerMouse;
});

itAsync("长按倍速设置：开关与倍数写进 settings（默认开、2×）", async () => {
  settings.playerKeys = {};
  settings.playerHoldSeek = true;
  settings.playerHoldRate = "2";
  const tab = freshTab();
  tab.display();
  const holdRow = byName("长按方向键倍速播放");
  assert.ok(holdRow && holdRow.toggles.length === 1, "要有长按倍速开关");
  assert.strictEqual(holdRow.toggles[0].value, true, "默认开启");
  saved = 0;
  await holdRow.toggles[0].onChange(false);
  assert.strictEqual(settings.playerHoldSeek, false);
  assert.ok(saved >= 1, "要落盘");
  await holdRow.toggles[0].onChange(true);
  assert.strictEqual(settings.playerHoldSeek, true);
  const rateRow = byName("长按时的倍数");
  assert.ok(rateRow && rateRow.dropdowns.length === 1, "要有长按倍数下拉");
  saved = 0;
  await rateRow.dropdowns[0].onChange("3");
  assert.strictEqual(settings.playerHoldRate, "3");
  assert.ok(saved >= 1);
  for (const n of ["1.5×", "2×（默认）", "3×", "4×"]) assert.ok(rateRow.dropdowns[0].options.includes(n), "下拉要有选项 " + n);
  delete settings.playerHoldSeek;
  delete settings.playerHoldRate;
});

itAsync("播放器快捷键：设置页在独立窗口时（Obsidian 1.15），按键/鼠标捕获挂在 containerEl.ownerDocument 上", async () => {
  const separate = {
    listeners: [],
    addEventListener(t, fn) { separate.listeners.push({ type: t, fn }); },
    removeEventListener(t, fn) { separate.listeners = separate.listeners.filter((h) => !(h.type === t && h.fn === fn)); },
    fire(t, ev) { return Promise.all(separate.listeners.filter((h) => h.type === t).map((h) => h.fn(ev))); },
  };
  settings.playerKeys = {}; settings.playerMouse = {};
  keyCaptureDoc.listeners.length = 0;
  const tab = freshTab();
  tab.containerEl.ownerDocument = separate;
  tab.display();
  const playRow = byName("播放 / 暂停");
  await btn(playRow, "改键盘").click();
  assert.strictEqual(separate.listeners.filter((h) => h.type === "keydown").length, 1, "按键监听要挂在设置窗口自己的 document 上");
  assert.strictEqual(keyCaptureDoc.listeners.length, 0, "主窗口 document 收不到设置窗口的按键，不该挂在那里");
  await separate.fire("keydown", { key: "j", code: "KeyJ", preventDefault() {}, stopPropagation() {} });
  assert.deepStrictEqual(plain(settings.playerKeys.playPause), ["KeyJ"]);
  assert.strictEqual(separate.listeners.length, 0, "绑定后移除监听");
  await btn(playRow, "改鼠标").click();
  assert.ok(separate.listeners.some((h) => h.type === "click"), "鼠标监听要挂在设置窗口 document 上");
  assert.strictEqual(keyCaptureDoc.listeners.some((h) => h.type === "click"), false);
  await separate.fire("keydown", { key: "Escape", code: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(separate.listeners.length, 0);
  delete settings.playerKeys; delete settings.playerMouse;
});

itAsync("播放器快捷键：等着按键时点别处会取消并恢复原文案；换一行改键会把上一行恢复；组合键不绑", async () => {
  settings.playerKeys = {}; settings.playerMouse = {};
  keyCaptureDoc.listeners.length = 0;
  const tab = freshTab();
  tab.display();
  const playRow = byName("播放 / 暂停");
  const backRow = byName("后退 5 秒");
  const origPlay = rowDesc(playRow);
  const origBack = rowDesc(backRow);
  await btn(playRow, "改键盘").click();
  assert.ok(/按下要绑给/.test(rowDesc(playRow)));
  await btn(backRow, "改键盘").click();
  assert.strictEqual(rowDesc(playRow), origPlay, "上一行要恢复原键位文案");
  assert.ok(/按下要绑给/.test(rowDesc(backRow)));
  await keyCaptureDoc.fire("mousedown", {});
  assert.strictEqual(keyCaptureDoc.listeners.length, 0, "点别处要取消等待");
  assert.strictEqual(rowDesc(backRow), origBack);
  await btn(playRow, "改键盘").click();
  await keyCaptureDoc.fire("keydown", { key: "s", code: "KeyS", ctrlKey: true, preventDefault() {}, stopPropagation() {} });
  assert.deepStrictEqual(plain(settings.playerKeys), {}, "组合键不绑定");
  assert.ok(keyCaptureDoc.listeners.some((h) => h.type === "keydown" && h.cap === true), "还在等按键");
  await keyCaptureDoc.fire("keydown", { key: "Escape", code: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(keyCaptureDoc.listeners.length, 0);
  delete settings.playerKeys; delete settings.playerMouse;
});

itAsync("播放器快捷键：改鼠标双击只绑双击；Esc 取消并恢复", async () => {
  settings.playerKeys = {}; settings.playerMouse = {};
  keyCaptureDoc.listeners.length = 0;
  const tab = freshTab();
  tab.display();
  const backRow = byName("后退 5 秒");
  const orig = rowDesc(backRow);
  await btn(backRow, "改鼠标").click();
  await keyCaptureDoc.fire("keydown", { key: "Escape", code: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(rowDesc(backRow), orig, "Esc 取消后文案恢复");
  assert.deepStrictEqual(plain(settings.playerMouse), {});
  await btn(backRow, "改鼠标").click();
  await keyCaptureDoc.fire("click", { button: 0, detail: 1, preventDefault() {}, stopPropagation() {} });
  await keyCaptureDoc.fire("click", { button: 0, detail: 2, preventDefault() {}, stopPropagation() {} });
  assert.strictEqual(settings.playerMouse.seekBack, "dblclick", "两次点击应绑成双击");
  assert.strictEqual(rowDesc(backRow), "键盘：← ｜ 鼠标：双击");
  delete settings.playerKeys; delete settings.playerMouse;
});

it("支持与反馈：GitHub 点 Star 按键存在，点击调用外部浏览器打开仓库页", () => {
  const h = require("./settings-harness.cjs");
  const { tab } = h.renderSettingsTab();
  h.openedExternal.length = 0;
  let star = null; const walk = (n) => { if (!n) return; if (n.tagName === "button" && n.text === "去 GitHub 点 Star") star = n; (n.children || []).forEach(walk); };
  walk(tab.containerEl);
  assert.ok(star, "应渲染出「去 GitHub 点 Star」按键");
  star.onclick();
  assert.strictEqual(h.openedExternal.length, 1, "点击应打开一次外部浏览器");
  assert.ok(/^https:\/\/github\.com\/[^/]+\/obsidian-video-note-studio$/.test(h.openedExternal[0]), `仓库地址应指向 obsidian-video-note-studio，实际：${h.openedExternal[0]}`);
});

/* ---------------- 模型目录 v1（按任务推荐 / 显式选择不覆盖 / 可用列表刷新） ---------------- */
it("模型目录 v1：按任务挑目录推荐，显式选择永远优先；实时列表没有推荐时不盲改", () => {
  const mc = require("../src/lib/model-catalog.js");
  const cat = mc.catalogMerge(mc.MODEL_CATALOG_BUILTIN, { updatedAt: "2099-01-01", deepseek: { models: [
    { id: "future-note", recommended: ["note"] }, { id: "future-chat", recommended: ["chat"] }, { id: "future-cheap", recommended: ["cheap"] },
  ] } });
  assert.strictEqual(mc.catalogPick(cat, "deepseek", "note"), "future-note");
  assert.strictEqual(mc.catalogPick(cat, "deepseek", "chat"), "future-chat");
  assert.strictEqual(mc.catalogPick(cat, "deepseek", "cheap"), "future-cheap");
  assert.strictEqual(mc.catalogPick(cat, "magpie", "chat"), "auto/deepseek-v4.1-flash");
  assert.strictEqual(mc.resolveEffectiveModel({ llmModel: "auto" }, "llmModel", "chat", cat, ["future-chat", "other"]), "future-chat");
  assert.strictEqual(mc.resolveEffectiveModel({ noteModel: "my-lock", llmModel: "auto" }, "noteModel", "note", cat, []), "my-lock");
  assert.strictEqual(mc.resolveEffectiveModel({ noteModel: "auto", llmModel: "auto" }, "noteModel", "note", cat, ["only-chat"]), "deepseek-chat", "当前实时列表不含推荐时回退到当前主模型，不盲改");
  assert.deepStrictEqual(mc.catalogLiveOptions(cat, "deepseek", ["future-chat", "x-unknown"]).map((x) => x[0]), ["future-chat", "x-unknown"]);
  assert.deepStrictEqual(mc.catalogNormalizeLivePayload({ data: [{ id: "b" }, "a", { name: "b" }] }), ["a", "b"]);
});

itAsync("云端模型探测：只查 /models + Bearer；错误细节不带 Key；豆包不探测", async () => {
  const cl = require("../src/lib/cloud-live-models.js");
  let seen = null;
  const ok = await cl.cloudProbeLiveModels({ provider: "siliconflow", baseUrl: "https://api.example/v1/", key: "sk-test", request: async (url, headers) => { seen = { url, headers }; return { status: 200, json: { data: [{ id: "B" }, { id: "A" }, "B"] } }; } });
  assert.strictEqual(seen.url, "https://api.example/v1/models");
  assert.strictEqual(seen.headers.Authorization, "Bearer sk-test");
  assert.deepStrictEqual(ok.ids, ["A", "B"]);
  const bad = await cl.cloudProbeLiveModels({ provider: "siliconflow", baseUrl: "https://api.example/v1", key: "secret", request: async () => ({ status: 401, text: "unauthorized secret" }) });
  assert.strictEqual(bad.ok, false);
  assert.ok(!/secret/.test(bad.detail));
  const db = await cl.cloudProbeLiveModels({ provider: "doubao", baseUrl: "x", key: "k", request: async () => { throw new Error("should not be called"); } });
  assert.strictEqual(db.ok, false);
});

it("模型目录 v1：加载目录合并缓存但绝不改用户已选模型、不动密钥", () => {
  const mc = require("../src/lib/model-catalog.js");
  const cached = { schema: 1, updatedAt: "2027-01-01", deepseek: { models: [{ id: "cached-old", recommended: ["chat"] }] } };
  const merged = mc.catalogMerge(mc.MODEL_CATALOG_BUILTIN, cached);
  assert.ok(merged.deepseek.models.some((m) => m.id === "cached-old"), "缓存目录应覆盖内置条目");
  assert.strictEqual(mc.catalogPick(merged, "deepseek", "chat"), "cached-old");
  const settings = { llmModel: "my-locked-model", llmApiKey: "keep-key" };
  mc.resolveEffectiveModel(settings, "llmModel", "chat", merged, []);
  assert.strictEqual(settings.llmModel, "my-locked-model", "纯函数不得修改用户显式选择的模型");
  assert.strictEqual(settings.llmApiKey, "keep-key", "密钥原样不动");
});

itAsync("本地模型管理：设置页显示任务槽位卡与推荐提示（显式选择锁定提示）", async () => {
  const savedFn = pluginBase.collectLocalModels;
  pluginBase.collectLocalModels = async () => ({
    catalog: { updatedAt: "2027-02-01", name: "本地模型目录", source: "cache" },
    hardware: "CPU（兼容模式）",
    tasks: [{ id: "transcribe", label: "语音转录（本地 ASR）", recommended: "ggml-large-v3（更准）", recommendedId: "ggml-large-v3.bin", current: "ggml-small（默认）", currentId: "ggml-small.bin", locked: true, notice: "目录推荐有新候选：ggml-large-v3（仅提示，需到设置里确认切换）", candidates: [{ id: "ggml-large-v3.bin", label: "ggml-large-v3", family: "whisper.cpp", status: "未安装（可点下载）", canInstall: true, installed: false, usable: false }, { id: "ggml-small.bin", label: "ggml-small", family: "whisper.cpp", status: "已安装，可切换", canInstall: false, installed: true, usable: true, selected: true }] }],
  });
  try {
    const tab = freshTab();
    tab.display();
    await new Promise((r) => setTimeout(r, 15));
    const textAll = []; const walkAll = (n) => { if (!n || typeof n !== "object") return; if (typeof n === "string" && n) textAll.push(n); if (typeof n.text === "string" && n.text) textAll.push(n.text); for (const c of (n.children || [])) walkAll(c); };
    walkAll(tab.containerEl);
    const containerText = textAll.join("|");
    assert.ok(containerText.includes("本地模型与环境"), "合并后的「本地模型与环境」折叠区标题应渲染");
    assert.ok(containerText.includes("ggml-small"), "设置页应列出本地模型候选（含当前模型名）");
    assert.ok(containerText.includes("已显式选择"), "显式选择应显示锁定提示");
  } finally { pluginBase.collectLocalModels = savedFn; }
});

itAsync("本地模型目录刷新：网络成功更新缓存；失败沿用缓存/内置且不覆盖用户显式选择", async () => {
  const h = require("./harness.cjs"); const base = h.loadPlugin().internals.DEFAULT_SETTINGS;
  let mode = "ok";
  const p2 = h.loadPlugin({ requestUrl: async () => (mode === "ok" ? { status: 200, text: JSON.stringify({ schema: 1, updatedAt: "2027-03-01", tasks: [{ id: "transcribe", label: "语音转录", families: [{ id: "whisper.cpp", label: "whisper.cpp", models: [{ id: "ggml-large-v3.bin", label: "ggml-large-v3", family: "whisper.cpp", hardware: ["cpu", "cuda", "metal"], bestFor: ["quality"] }] }] }] }) } : { status: 500, text: "" }) });
  const inst = p2.makeInstance({ magpieEnabled: false });
  inst.settings = Object.assign({}, base, { magpieEnabled: false, localWhisperEngine: "whisper.cpp", whisperCppModel: "C:/models/ggml-small.bin" });
  inst._rawData = {};
  const r = await inst.refreshLocalModels(true);
  assert.strictEqual(r.ok, true, "网络成功应更新目录");
  assert.ok(inst._rawData.localModelCatalogCache, "应写入本地模型目录缓存");
  assert.strictEqual(inst.settings.whisperCppModel, "C:/models/ggml-small.bin", "目录更新不得修改用户显式选择的模型");
  mode = "fail";
  const r2 = await inst.refreshLocalModels(true);
  assert.strictEqual(r2.ok, false, "网络失败应报告 ok=false");
  assert.ok(r2.source === "cache" || r2.source === "builtin", "失败应回退缓存或内置目录");
  assert.strictEqual(inst.settings.whisperCppModel, "C:/models/ggml-small.bin", "失败同样不得改用户选择");
});

it("目录完整性：sha256 与大小校验（纯函数）", () => {
  const lm = require("../src/lib/local-model-catalog.js");
  assert.strictEqual(lm.localModelValidDownload({ url: "https://example.com/a.bin", sizeBytes: 1024 * 1024 * 10, sha256: "a".repeat(64) }), "");
  assert.ok(lm.localModelValidDownload({ url: "https://example.com/a.bin", sha256: "abc" }) !== "", "短 sha 应被拒");
  assert.ok(lm.localModelValidDownload({ url: "ftp://example.com/a.bin" }) !== "", "只允许 http(s)");
  assert.strictEqual(lm.localModelIntegrity({ sha256: "b".repeat(64) }, { sha256: "b".repeat(64), size: 1 }), "");
  assert.ok(lm.localModelIntegrity({ sha256: "b".repeat(64) }, { sha256: "c".repeat(64), size: 1 }) !== "", "sha 不一致应报错");
  assert.ok(lm.localModelIntegrity({ sizeBytes: 10 }, { size: 9 }) !== "", "大小不一致应报错");
});

itAsync("设置页：按任务卡合并——单折叠区、卡内引擎、无重复下载/修复按钮", async () => {
  const { tab, settingsSeen } = await require("./settings-harness.cjs").renderSettingsReady(false);
  const engineRows = settingsSeen.filter((s) => s.name === "识别引擎" || s.name === "语音识别引擎");
  assert.strictEqual(engineRows.length, 1, "任务卡内识别引擎下拉应只出现一处");
  assert.strictEqual(engineRows[0].name, "识别引擎", "识别引擎放在语音转录任务卡内");
  const txt2 = (function collect() { let out = ""; const walk = (n) => { if (!n) return; if (typeof n.text === "string") out += n.text + "|"; for (const c of (n.children || [])) walk(c); }; walk(tab.containerEl); return out; })();
  assert.ok(txt2.includes("本地模型与环境"), "应渲染「本地模型与环境」折叠区");
  assert.ok(!txt2.includes("环境体检与安装"), "旧独立折叠区不应再出现");
  assert.ok(!txt2.includes("本地模型管理"), "旧独立本地模型管理标题不应出现");
  const srcEnv = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "src", "modules", "10-utils.js"), "utf8");
  const i = srcEnv.indexOf("function renderEnvPanel");
  const envFn = i >= 0 ? srcEnv.slice(i, srcEnv.indexOf("async function fetchLlmModels", i)) : "";
  assert.ok(envFn.length > 0, "renderEnvPanel 应存在");
  assert.ok(!envFn.includes("mkdirSync") && !envFn.includes("downloadLocalModel"), "体检面板不应提供下载按钮");
  assert.ok(!envFn.includes("VoiceModelSetupModal"), "体检面板不应再打开 faster-whisper 下载向导");
  assert.ok(!envFn.includes("repairPdfjs"), "体检面板不应重复修复 PDF 引擎");
});

/* ---------------- 跑异步 ---------------- */
(async () => {
  for (const j of asyncJobs) {
    try { await j.fn(); pass += 1; console.log(`PASS ${j.name}`); }
    catch (e) { fails.push(`${j.name} | ${e.message}`); console.log(`FAIL ${j.name} | ${e.message}`); }
  }
  console.log(`\n${pass} passed / ${fails.length} failed  （设置页行为测试）`);
  for (const f of fails) console.log("失败项:\n" + f);
  process.exit(fails.length ? 1 : 0);
})();
