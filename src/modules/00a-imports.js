/* 共享依赖：必须排在所有模块最前（模块里的 `class X extends Modal` 在加载时就要用到这些绑定） */
const obsidian = require("obsidian");
const { createDiv } = obsidian;
const {
  Plugin, ItemView, WorkspaceLeaf, Notice, PluginSettingTab, Setting, Modal,
  FuzzySuggestModal, TFile, TFolder, TAbstractFile, normalizePath, requestUrl, MarkdownRenderer, setIcon, Platform,
} = obsidian;

let cp = null;
try { cp = require("child_process"); } catch (e) { cp = null; }

// Node 内置模块统一在顶部引入一次（原实现里散落着 70 多处 require("fs"/"path"/"os")，
// 每次调用都要走一遍模块解析；桌面端一定存在，移动端拿不到时降级成 null，由调用方兜底）
const nodeFs = (() => { try { return require("fs"); } catch (e) { return null; } })();
const nodePath = (() => { try { return require("path"); } catch (e) { return null; } })();
const nodeOs = (() => { try { return require("os"); } catch (e) { return null; } })();
// 诊断日志：接管 console.* 里带 [vns] 的记录，设置页「诊断」能看到
const vnsLog = require("./log.js");
// 纯文本工具（切片、时间格式化、文件名清洗）：已拆到 lib/text.js，行为不变
const {
  pad2, splitSummary, splitSections, fmtTime, slug, fmValue,
  dedupeSubtitleRows, cleanSubtitleLine, headingOf,
} = require("./lib/text.js");
// 笔记自动标签（平台标签 + 模型标签小节的清洗）：纯函数，见 lib/tags.js
const { platformTag, normalizeTags } = require("./lib/tags.js");
/** 往系统临时目录写诊断 JSON（原实现里这段模板重复了 20 多次） */
