// 离线测试沙箱：把产物 main.js 真的加载起来，供 behavior.cjs 调用真实函数。
// 和 buildnote.cjs 用的是同一套思路（vm + obsidian stub），这里泛化出来复用。
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

class Dummy {
  constructor() { this.app = { workspace: {}, vault: {} }; }
  addCommand() {} addRibbonIcon() {} addSettingTab() {} registerView() {} registerEvent() {}
  registerDomEvent() {} registerObsidianProtocolHandler() {} registerMarkdownPostProcessor() {}
  registerEditorExtension() {} addStatusBarItem() { return { setText() {} }; }
}
class SettingStub {
  setName() { return this; } setDesc() { return this; } addButton() { return this; }
  addText() { return this; } addToggle() { return this; } addDropdown() { return this; }
  addTextArea() { return this; } addExtraButton() { return this; } addSlider() { return this; }
  addSearch() { return this; } setHeading() { return this; } addComponent() { return this; }
  addMomentFormat() { return this; }
}
const el = () => ({
  createEl: () => el(), createDiv: () => el(), createSpan: () => el(),
  empty() {}, addClass() {}, removeClass() {}, toggleClass() {}, setText() {}, setAttr() {},
  style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  appendChild() {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null,
  querySelectorAll: () => [], children: [],
});

function makeObsidianStub() {
  return {
    Plugin: Dummy, ItemView: Dummy, Modal: Dummy, PluginSettingTab: Dummy, Setting: SettingStub,
    Notice: class { constructor() {} hide() {} },
    FuzzySuggestModal: Dummy, TFile: class {}, TFolder: class {}, TAbstractFile: class {},
    Menu: class { addItem(cb) { const item = { setTitle() { return item; }, setIcon() { return item; }, setChecked() { return item; }, setDisabled() { return item; }, onClick(fn) { item.click = fn; return item; }, setSection() { return item; } }; if (cb) cb(item); return this; } addSeparator() { return this; } showAtMouseEvent() {} showAtPosition() {} },
    normalizePath: (x) => String(x || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""),
    requestUrl: async () => ({ status: 200, text: "", json: {} }),
    createDiv: el, setIcon() {}, setTooltip(el, text) { if (el && el.attrs) el.attrs.title = String(text); }, MarkdownRenderer: { render: async () => {} },
    Platform: { isDesktopApp: true, isMobile: false, isWin: true, isMacOS: false, isLinux: false },
    debounce: (fn) => fn, moment: () => ({ format: () => "" }),
  };
}

/**
 * 加载产物，返回 { Plugin, internals, makeInstance(overrides) }
 * - internals: src/main.js 里 module.exports.__internals 暴露的纯函数
 * - makeInstance: 造一个插件实例（只有 settings/app，不跑 onload）
 */
function loadPlugin(opts = {}) {
  const artifact = path.join(ROOT, opts.artifact || "main.js");
  const src = fs.readFileSync(artifact, "utf8");
  const obsidianStub = makeObsidianStub();
  // 让测试能拦截网络：opts.requestUrl 存在就替换掉桩里的 requestUrl（obsidian.requestUrl 是产物唯一的出网口）
  if (opts.requestUrl) obsidianStub.requestUrl = opts.requestUrl;
  const sandbox = {
    require: (id) => {
      if (id === "obsidian") return obsidianStub;
      if (id === "electron") {
        return { shell: {}, ipcRenderer: {}, remote: undefined, safeStorage: opts.safeStorage || undefined };
      }
      return require(id);
    },
    module: { exports: {} },
    exports: {},
    console: { log() {}, debug() {}, warn() {}, error() {} },
    process, Buffer, setTimeout, clearTimeout, setInterval, clearInterval,
    TextEncoder, TextDecoder, URL, URLSearchParams,
    navigator: { clipboard: { readText: async () => "", writeText: async () => {} } },
    document: {
      createElement: () => el(), body: { appendChild() {}, removeChild() {} },
      addEventListener() {}, removeEventListener() {},
      documentElement: { clientWidth: 1200 },
    },
    window: { innerWidth: 1200, addEventListener() {}, removeEventListener() {} },
  };
  sandbox.exports = sandbox.module.exports;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: artifact });

  const Plugin = sandbox.module.exports.default || sandbox.module.exports;
  const internals = sandbox.module.exports.__internals || {};
  const log = sandbox.module.exports.__log || null;

  const makeInstance = (overrides = {}) => {
    const inst = Object.create(Plugin.prototype);
    inst.app = { vault: {}, workspace: {}, metadataCache: {}, adapter: {} };
    inst.settings = Object.assign({
      inboxFolder: "Clippings", autoSummarize: true, deepNotes: true,
      asrEnabled: true, asrProofread: true, localOcr: true, asrWorker: true,
      magpieEnabled: false, llmModel: "deepseek-chat", noteModel: "", cheapModel: "",
      promptDeep: "", promptDeepArticle: "", summaryCache: {}, visualModel: "",
      noteMode: "auto",
    }, overrides);
    return inst;
  };

  return { Plugin, internals, makeInstance, obsidianStub, log };
}

module.exports = { loadPlugin, makeObsidianStub, el };
