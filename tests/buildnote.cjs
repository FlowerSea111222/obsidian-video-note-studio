// 运行时回归：buildNote() 不能再抛 ReferenceError。
// 背景：buildNote 曾直接引用裸 article（importLink 的局部变量），
// 于是任何链接（网页文章 / 视频）生成笔记都在这里炸掉，用户只看到
// 「出错了：article is not defined」。源码正则测试抓不到这种作用域错误，
// 这里直接在 stub 环境里加载产物 main.js 并调用真实方法。
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vns-buildnote-"));
fs.copyFileSync(path.join(ROOT, "main.js"), path.join(tmp, "main.js"));

class Dummy {
  constructor() { this.app = { workspace: {}, vault: {} }; }
  addCommand() {} addRibbonIcon() {} addSettingTab() {} registerView() {} registerEvent() {}
  registerDomEvent() {} registerObsidianProtocolHandler() {} registerMarkdownPostProcessor() {}
  registerEditorExtension() {} addStatusBarItem() { return { setText() {} }; }
}
const SettingStub = class {
  setName() { return this; } setDesc() { return this; } addButton() { return this; }
  addText() { return this; } addToggle() { return this; } addDropdown() { return this; }
  addTextArea() { return this; } addExtraButton() { return this; } addSlider() { return this; }
  addSearch() { return this; } setHeading() { return this; } addComponent() { return this; }
};
const el = () => ({
  createEl: () => el(), createDiv: () => el(), empty() {}, addClass() {}, removeClass() {},
  setText() {}, setAttr() {}, style: {}, classList: { add() {}, remove() {} }, appendChild() {},
});
const obsidianStub = {
  Plugin: Dummy, ItemView: Dummy, Modal: Dummy, PluginSettingTab: Dummy, Setting: SettingStub,
  Notice: class { constructor() {} hide() {} },
  FuzzySuggestModal: Dummy, TFile: class {}, TFolder: class {}, TAbstractFile: class {},
  normalizePath: (x) => String(x || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""),
  requestUrl: async () => ({ status: 200, text: "", json: {} }),
  createDiv: el, setIcon() {}, MarkdownRenderer: { render: async () => {} },
  Platform: { isDesktopApp: true, isMobile: false, isWin: true, isMacOS: false, isLinux: false },
};

const src = fs.readFileSync(path.join(tmp, "main.js"), "utf8");
const sandbox = {
  require: (id) => {
    if (id === "obsidian") return obsidianStub;
    if (id === "electron") return { shell: {}, ipcRenderer: {}, remote: undefined };
    return require(id);
  },
  module: { exports: {} },
  exports: {},
  console: { log() {}, debug() {}, warn() {}, error() {} },
  process, Buffer, setTimeout, clearTimeout, setInterval, clearInterval,
  TextEncoder, TextDecoder, URL, URLSearchParams,
  navigator: { clipboard: { readText: async () => "" } },
  document: { createElement: () => el(), createDocumentFragment: () => ({ append() {} }) },
  window: {},
};
sandbox.exports = sandbox.module.exports;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: "main.js" });

const Exported = sandbox.module.exports.default || sandbox.module.exports;
const inst = Object.create(Exported.prototype);
inst.app = { vault: {}, workspace: {}, metadataCache: {} };
inst.settings = { clipperCompat: true, clipperTags: "clippings", inboxFolder: "Clippings", lastAsrError: "" };

const link = { kind: "web", url: "https://example.com/post", id: "" };
const meta = { title: "测试文章", author: "作者", published: "2026-12-01", duration: 0, description: "这是 og:description", html: "<html></html>" };
const article = "正".repeat(600);

let failed = false;
const ok = (name, cond, extra) => {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra ? "  " + extra : ""}`);
  if (!cond) failed = true;
};

// 1) 网页文章（有正文）：不能抛错，正文进笔记，「简介」不重复写
try {
  const md = inst.buildNote(link, meta, { transcript: [], article, summary: "" });
  ok("B1 网页文章 buildNote 不抛错", typeof md === "string" && md.length > 0);
  ok("B2 文章笔记不写「## 正文」", !md.includes("\n## 正文\n"));
  ok("B3 有正文时不再写「## 简介」", !md.includes("\n## 简介\n"));
  ok("B4 frontmatter 带 source", /^source: "?https:\/\/example\.com\/post"?$/m.test(md), md.split("\n").find((l) => l.startsWith("source:")));
  // 文章笔记只保留 title / source / author / tags 四个属性
  const fmBlock = (md.match(/^---\n([\s\S]*?)\n---/) || [])[1] || "";
  const keys = fmBlock.split("\n").filter((l) => /^[A-Za-z_][\w-]*:/.test(l)).map((l) => l.split(":")[0]);
  ok("B9 文章笔记只留四个属性", JSON.stringify(keys) === JSON.stringify(["title", "source", "author", "tags"]), keys.join(","));
  ok("B10 文章笔记不含视频字段", !/^(published|duration|platform|has_transcript|note_status|created|video_id):/m.test(fmBlock));
} catch (e) {
  ok("B1 网页文章 buildNote 不抛错", false, `${e.constructor.name}: ${e.message}`);
}

// 2) 视频（有字幕、无正文）：不能抛错，且不能写「正文」
try {
  const md = inst.buildNote({ kind: "bilibili", url: "https://www.bilibili.com/video/BV1xx411c7mD", id: "BV1xx411c7mD" },
    { title: "视频标题", author: "UP", duration: 120, description: "", html: "" },
    { transcript: [[0, "第一句"]], article: "", summary: "## 概要\n测试" });
  ok("B5 视频 buildNote 不抛错", typeof md === "string" && md.length > 0);
  ok("B6 视频笔记不写「## 正文」", !md.includes("\n## 正文\n"));
  ok("B7 视频笔记只有 title/source/author/tags", !/^(duration|platform|video_id|published|has_transcript|note_status|created):/m.test(md) && /^title: /m.test(md));
} catch (e) {
  ok("B5 视频 buildNote 不抛错", false, `${e.constructor.name}: ${e.message}`);
}

// 3) 完全没内容：给警告块而不是空白笔记
try {
  const md = inst.buildNote(link, { title: "空", description: "" }, { transcript: [], article: "", summary: "" });
  ok("B8 无内容时写 warning 块", md.includes("没拿到正文"));
} catch (e) {
  ok("B8 无内容时写 warning 块", false, `${e.constructor.name}: ${e.message}`);
}

// 4) 模板里写几节，笔记里就出现几节（自定义小节原样落盘、空小节省略、顺序不变）
try {
  const summary = "## 概要\n一句话概括\n\n## 金句\n> 这是原话\n\n## 空小节\n\n## 行动清单\n- 做一件小事";
  const md = inst.buildNote(link, meta, { transcript: [], article, summary });
  ok("B11 自定义小节原样出现", md.includes("\n## 金句\n") && md.includes("\n## 行动清单\n"));
  ok("B12 没有内容的小节被省略", !md.includes("空小节"));
  ok("B13 小节顺序与模板一致", md.indexOf("## 金句") < md.indexOf("## 行动清单"));
  ok("B14 概要只在面板、不进正文", !md.includes("\n## 概要\n"));
} catch (e) {
  ok("B11 自定义小节原样出现", false, `${e.constructor.name}: ${e.message}`);
}

// 5) 抖音收藏笔记：概要同样只进面板，不进正文
try {
  const md = inst.buildFavNote({ id: "7703506018650574121", author: "作者", type: "video", desc: "文案内容" },
    { title: "收藏笔记", summary: "## 概要\n这是概要OVERVIEW_ONLY\n\n## 要点\n- 一条要点\n\n## 金句\n> 原话" });
  ok("B15 收藏笔记不写「## 概要」", !md.includes("## 概要") && !md.includes("OVERVIEW_ONLY"));
  ok("B16 收藏笔记保留其它小节", md.includes("## 要点") && md.includes("## 金句"));
} catch (e) {
  ok("B15 收藏笔记不写「## 概要」", false, `${e.constructor.name}: ${e.message}`);
}

// 6) 视频笔记不再带简介 / 播放数据 / 标签 / 分P
try {
  const md = inst.buildNote(
    { kind: "bilibili", url: "https://www.bilibili.com/video/BV1xx411c7mD", id: "BV1xx411c7mD", page: 1 },
    { title: "视频标题", author: "UP", duration: 120, description: "这是简介",
      stats: "播放 1 ｜ 点赞 2", tagList: ["A", "B"], pages: ["1. P1", "2. P2"], html: "" },
    { transcript: [[0, "第一句"]], article: "", summary: "## 要点\n- 一条" });
  ok("B17 视频笔记不带简介/数据/标签/分P",
    !md.includes("## 简介") && !md.includes("播放 1") && !md.includes("## 标签") && !md.includes("## 分P"));
} catch (e) {
  ok("B17 视频笔记不带简介/数据/标签/分P", false, `${e.constructor.name}: ${e.message}`);
}

async function testBiliEpisodes() {
  const id = "BV1xx411c7mD";
  const url = `https://www.bilibili.com/video/${id}`;
  const p1 = { kind: "bilibili", id, page: 1, url };
  const p2 = { ...p1, page: 2, url: url + "?p=2" };
  const secondId = "BV1Tb421b7mi";
  const data = {
    title: "课程", cid: 101, duration: 80,
    pages: [{ page: 1, cid: 101, part: "导入", duration: 30 }, { page: 2, cid: 202, part: "练习", duration: 50 }],
    ugc_season: { sections: [{ episodes: [{ bvid: id }, { bvid: secondId, title: "下篇" }] }] },
  };
  let played;
  inst.requestJson = async (address) => {
    if (address.includes("/view?")) return { code: 0, data };
    played = new URL(address).searchParams.get("cid");
    return { code: 0, data: { dash: { video: [{}] } } };
  };
  const meta = await inst.fetchMeta(p2);
  ok("B18 分 P 与合集均可选，元数据使用当前分 P",
    meta.biliEpisodes.map((x) => x.url).join("|") === [url, p2.url, `https://www.bilibili.com/video/${secondId}`].join("|")
    && meta.cid === 202 && meta.duration === 50 && meta.title.includes("P2 练习"));
  await inst.resolveBiliStream(p2);
  ok("B19 直接打开带 p=2 的地址时播放第二集", played === "202");

  const stored = new Map();
  inst.app.vault.adapter = {
    exists: async (name) => stored.has(name),
    mkdir: async (name) => stored.set(name, ""),
    read: async (name) => stored.get(name),
    write: async (name, value) => stored.set(name, value),
  };
  stored.set(`.vns/panels/${id}.json`, JSON.stringify({ url: p2.url, transcript: [[0, "旧版第二集"]] }));
  ok("B20 旧缓存只回填匹配的分集",
    await inst.loadPanelData(p1) === null && (await inst.loadPanelData(p2))?.transcript[0][1] === "旧版第二集");
  await inst.savePanelData(p1, { overview: "第一集" });
  await inst.savePanelData(p2, { overview: "第二集" });
  ok("B21 各分集独立缓存", (await inst.loadPanelData(p1))?.overview === "第一集"
    && (await inst.loadPanelData(p2))?.overview === "第二集");
}

async function testVideoNoteReuse() {
  const p = Object.create(Exported.prototype);
  const files = new Map();
  const contents = new Map();
  const attachments = new Map();
  const savedPanels = new Map();
  const title = "视频测试";
  const url = "https://www.bilibili.com/video/BV1xx411c7mD";
  const p8 = url + "?p=8";
  p.noteIndex = new Map();
  p.videoNoteTasks = new Map();
  p.noteCanvasTasks = new Map();
  p.settings = { inboxFolder: "Clippings", canvasFolder: "Canvas", autoCanvas: true, autoSummarize: true };
  p.app = {
    vault: {
      adapter: {
        exists: async (name) => attachments.has(name),
        read: async (name) => attachments.get(name),
        write: async (name, data) => attachments.set(name, data),
        remove: async (name) => attachments.delete(name),
      },
      createFolder: async () => {},
      getAbstractFileByPath: (name) => files.get(name),
      getMarkdownFiles: () => [...files.values()].filter((file) => file.extension === "md"),
      read: async (file) => contents.get(file.path),
      create: async (name, body) => {
        if (files.has(name)) throw new Error("重复创建 " + name);
        const file = Object.assign(new obsidianStub.TFile(), {
          path: name, basename: path.basename(name, path.extname(name)), extension: path.extname(name).slice(1),
          stat: { ctime: Date.now() },
        });
        files.set(name, file);
        contents.set(name, body);
        return file;
      },
      process: async (file, edit) => contents.set(file.path, edit(contents.get(file.path))),
    },
    metadataCache: {
      getFileCache: (file) => ({ frontmatter: { source: contents.get(file.path)?.match(/^source: "?([^"\n]+)/m)?.[1] } }),
      getFirstLinkpathDest: () => null,
    },
    fileManager: { processFrontMatter: async () => {} },
  };
  p.fetchMeta = async (link) => ({
    title,
    course: { name: "课程测试", teacher: "老师甲", page: link.page, number: String(link.page).padStart(2, "0"),
      label: `P${link.page} 分集标题`, basename: `P${String(link.page).padStart(2, "0")} 分集标题` },
  });
  p.resolveShortLink = async () => ({ kind: "bilibili", id: "BV1xx411c7mD", page: 8, url: p8 });
  let analyses = 0;
  let fetched = 0;
  p.fetchTranscript = async () => (++fetched, [[0, "测试字幕"], [2.5, "测试字幕"]]);
  p.loadPanelData = async (link) => savedPanels.get(link.page);
  p.savePanelData = async (link, data) => savedPanels.set(link.page, data);
  p.hasLlm = () => true;
  p.summarize = async () => `## 要点\n- 自动分析第 ${++analyses} 版`;
  const [first, second, short] = await Promise.all([
    p.importLink(p8), p.importLink(url + "/?spm_id_from=test&p=8&t=30"),
    p.importLink("https://b23.tv/example"),
  ]);
  ok("B22 同分集的原链接、分享参数和短链复用同一套笔记", first === second && second === short
    && analyses === 1 && files.size === 2);
  const savedPath = "Clippings/课程测试/_字幕/P08.vtt";
  ok("B28 B站课程归档并将可复看的字幕作为附件", first.path === "Clippings/课程测试/P08 分集标题.md"
    && contents.get(first.path).includes('老师: "老师甲"') && contents.get(first.path).includes('分集号: 8')
    && contents.get(first.path).includes(savedPath) && attachments.get(savedPath)?.startsWith("WEBVTT"));
  const savedRows = await p.readVideoSubtitle({ kind: "bilibili", id: "BV1xx411c7mD", page: 8, url: p8 }, null,
    { name: "课程测试", number: "08" });
  ok("B29 VTT 保留重复句、时间与分集隔离", savedRows.length === 2 && savedRows[1][0] === 2.5
    && !attachments.has("Clippings/课程测试/_字幕/P09.vtt"));
  const [canvas, duplicate] = await Promise.all([p.ensureNoteCanvas(first), p.ensureNoteCanvas(first)]);
  ok("B23 Canvas 与课程笔记同组，手动生成复用自动生成的白板",
    canvas === duplicate && canvas.startsWith("Clippings/课程测试/_Canvas/") && files.size === 2);
  const warning = "[!warning] 没拿到正文：平台字幕没有，本地转录未成功，也没配模型。";
  const originalNote = contents.get(first.path);
  const originalBoard = contents.get(canvas);
  const board = JSON.parse(originalBoard);
  board.nodes.push({ id: "old-warning", type: "text", text: warning, x: 100, y: 50 });
  contents.set(canvas, JSON.stringify(board));
  contents.set(first.path, originalNote + `\n> ${warning}\n\n手写备注\n`);
  await p.syncRecoveredVideoNote(first);
  ok("B30 字幕重试成功后同步笔记和 Canvas 的缺字幕状态",
    contents.get(first.path).includes("手写备注") && !contents.get(first.path).includes(warning)
    && JSON.parse(contents.get(canvas)).nodes.at(-1).text.includes("字幕已保存"));
  await p.syncRecoveredVideoNote(first, "## 要点\n- 恢复后补写的要点");
  const updatedBoard = JSON.parse(contents.get(canvas));
  ok("B31 分析补写回原 Canvas 节点并保留布局",
    updatedBoard.nodes.at(-1).text.includes("恢复后补写的要点") && updatedBoard.nodes.at(-1).x === 100
    && updatedBoard.nodes[0].id === board.nodes[0].id && files.size === 2);
  contents.set(first.path, originalNote);
  contents.set(canvas, originalBoard);
  contents.set(first.path, contents.get(first.path) + "\n## 手写内容\n我的备注\n");
  await p.importLink(p8, { refresh: true });
  let body = contents.get(first.path);
  ok("B24 原文件更新分析并保留手写内容与 Canvas 链接", files.size === 2
    && !body.includes("自动分析第 1 版") && body.includes("自动分析第 2 版")
    && body.includes("我的备注") && body.includes(canvas) && fetched === 1);
  contents.set(first.path, body.replace("自动分析第 2 版", "手改过的分析"));
  await p.importLink(p8, { refresh: true });
  body = contents.get(first.path);
  ok("B25 更新保留用户编辑过的分析", body.includes("手改过的分析") && body.includes("自动分析第 3 版"));
  const p9 = await p.importLink(url + "?p=9");
  ok("B26 不同分集各有一套笔记，Canvas 文件名可以消歧", p9 !== first && files.size === 4);
  ok("B27 默认分集和 p=1 使用同一笔记", await p.importLink(url) === await p.importLink(url + "/?p=1"));
}

testBiliEpisodes().then(testVideoNoteReuse).catch((e) => {
  ok("B站分集运行回归", false, e.stack);
}).finally(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  if (failed) process.exitCode = 1;
});
