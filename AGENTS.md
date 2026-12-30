# AGENTS.md —— 给后续 agent 的开发约定

本仓库是 Obsidian 桌面插件 **Video Note Studio**。源码在 `src/`，根目录的 `main.js` / `styles.css` 是构建产物（**不要手改**）。改完源码必须 `npm run build`，然后 `npm test`。

## 1. 源码结构：拼接式单作用域（最容易踩的约定）

- `src/modules/*.js` **按文件名排序**依次拼到 `src/main.js` 前面，最后经 esbuild 压成单文件 `main.js`（`build.mjs` 的 `concatModules`）。
- 特例：`src/modules/00a-imports.js` **强制排最前**（模块里的 `class X extends Modal` 在加载时就要用到它导出的 `obsidian` 绑定）。
- 拼接后**所有顶层声明共享同一个作用域**：
  - 模块内**不要写 `module.exports`**（除 `src/lib/*.js` 这种被 `require` 的独立库和 `src/asr.js`/`visual.js`/`douyin-page.js` 工厂 mixin）。
  - 两个模块之间**不能有同名顶层 `const`/`let`/`function`/`class`**（`const` 重名会直接 `SyntaxError`）。新增/重命名前先全局搜一下。
  - 模块文件名前缀决定加载顺序：`00-*` 常量/依赖 → `10-*`/`11-*` 纯工具 → `12-*`/`13-*`/`15-*`/`20-*` 领域纯函数 → `40+` 弹窗 → `50-82` 界面与功能模块 → `90-*` 失败清单。
- 新增**纯函数**优先放 `src/lib/*.js`（自带 `module.exports`，被 `00a-imports.js` 或 mixin `require`，进 `tsc --checkJs` 类型检查）：`text.js` / `html-text.js` / `links.js` / `glossary.js` / `material.js` / `favs.js` / `progress.js` / `kb.js` / `concepts.js` / `queue.js` / `watch.js` / `cloud-asr.js` / `tags.js` / `frames.js`；仍留在 `src/modules/10-utils.js` / `11-utils-small.js` 里的函数也满足「无 `this.` 纯工具」，会被 `tests/behavior.cjs` 经 `__internals` 直接调用。
- 大类的领域方法拆在独立模块：`src/modules/88-domain-*.js`（`VideoNoteStudio` 的原型方法）、`src/modules/73-player-view-*.js`（`VideoPlayerView` 的原型方法），由 `src/main.js` 末尾 `Object.assign(...prototype, ...)` 统一挂回；方法体内仍可用共享作用域和 `this`，改完照常跑 build/test。原有 `83-domain-*` ~ `87-domain-*` 同理。
- 顶层声明不能「声明后没人引用」：`node tools/check-dead-decls.cjs`（已接入 `npm test`）会在整个仓库找不到第二个引用时报错。
- 生成文件不要手改：`src/modules/05-prompts-data.js`（来自 `prompts/*.md`，`scripts/gen-prompts.mjs`）、`src/modules/05-asr-bridge-data.js`（来自 `asr_bridge.py`，`scripts/gen-asr.mjs`）、根目录的 `main.js` / `styles.css` / `pdfjs.pack`。

## 2. 三个 mixin 与 `SUBSYS_TOOLS`（漏注入 = 运行时 ReferenceError）

`src/asr.js`、`src/visual.js`、`src/douyin-page.js` 是工厂函数：`module.exports = function build(h) { ... return { ...方法 } }`，由 `src/main.js` 末尾统一 `Object.assign(VideoNoteStudio.prototype, ...)` 挂回原型。

- 这三个文件**拿不到**入口作用域的函数/常量，只能从参数 `h` 解构（`SUBSYS_TOOLS` 对象，定义在 `src/main.js` 末尾）。
- 修复或新增 mixin 方法时，如果用到 `main.js` / `modules/*.js` 里的顶层名字：
  1. 在 `SUBSYS_TOOLS` 里加上它；
  2. 在对应 mixin 顶部的 `const { ... } = h;` 解构里加上它；
  3. 跑 `npm run check:mixin` 和 `node scripts/check-subsys.cjs`（`npm test` 两个都会跑）。
- 历史坑：`rewriteHlsPlaylist`、`isRealPlayUrl` 曾只进了 `SUBSYS_TOOLS` 没在 mixin 里解构，`eslint` 的 `no-undef` 现在会兜底报错。

## 3. 测试布局与「按模块文件名读取」的断言

- `npm test` 串跑：`tests/run.cjs`（356 条契约，正则/结构断言）→ `scripts/check-subsys.cjs` → `tests/smoke.cjs` → `tests/behavior.cjs`（216 条真调用）→ `network.cjs` → `frames.cjs` → `proxy.cjs` → `dist-load.cjs` → `settings-render.cjs` → `tests/visual.cjs`（设置页静态 HTML 快照回归）→ `settings-behavior.cjs` → `buildnote.cjs` → `extension-bridge.cjs` → `confirm-modal.cjs` → `lint:ui` → `gen-readme-facts --check` → `gen-asr --check` → `check:mixin` → `tools/check-dead-decls.cjs`。
- 工具：`tests/logical-src.cjs` 提供 `readLogicalSource()`（modules+main）、`readAllSource()`（再加 `douyin-page/asr/visual/log/lib/text`）、`readContractSource()`（modules+main+douyin-page）、`sliceClass(src, name)`；新测试统一走它，不要自己再拼源码。
- **重要**：`tests/run.cjs` 有十几处直接 `readFileSync("src/modules/60-settings-sync.js")` 这类**按文件名**读取的断言（`00-constants.js`、`00a-imports.js`、`50-gallery.js`、`60-settings-sync.js`、`70-more.js`、`70-player-favs.js`、`71-fav-modals.js`、`78-kb.js`、`79-queue.js`、`90-failures.js`、`05-prompts-data.js`）。**移动/重命名/拆分这些模块文件时，同步改这些断言**（`tests/extension-bridge.cjs` 直接读 `72-extension-bridge.js` 同理）。
- 行为测试优先写进 `tests/behavior.cjs`（真调函数）；它只是入口，用例按领域拆在 `tests/behavior-pure.cjs` / `behavior-notes.cjs` / `behavior-kb.cjs`，共享的 `it/itAsync/eq/has` 在 `tests/behavior-harness.cjs`（新增领域文件记得在入口按顺序 `require`，并只解构本文件用到的名字，ESLint 对 tests 开了 `no-unused-vars`）。`run.cjs` 头部约定：新测试不要再往 `run.cjs` 加源码正则。纯源码字符串断言有棘轮上限（`tests/smoke.cjs`：不超过 160 条），只许变少。已迁走的第一批：`BROWSER_UA`、`looksLikeLoginWall`、`LOCAL_OPEN_EXT`、`DEFAULT_SETTINGS.readerMode` / `promptDeepArticle`（原 S1/S3/S9/S15/M1 的正则部分）。
- 设置页渲染桩在 `tests/settings-harness.cjs`（`settings-render.cjs` 与 `tests/visual.cjs` 共用）。视觉回归基线是 `tests/visual/settings.snapshot.html`（magpie 开/关两种渲染结果）；有意改设置页结构/文案后运行 `npm run visual:update` 更新并一起提交。
- `tests/behavior-harness.cjs`（`tests/behavior.cjs` 各领域文件共用）依赖 `src/main.js` 末尾 `module.exports.__internals = { ... }` 导出的内部函数；新增可测试纯函数记得加进这个清单。

## 4. 构建与验证命令

```bash
npm run build       # 生成 05-* 数据 → 拼模块 → esbuild 压缩 → main.js + styles.css + pdfjs.pack → 自检加载 → 同步 README 事实块
npm test            # 全套离線测试
npm run lint:js     # eslint（0 error / 0 warning；独立文件开 eslint:recommended，src 叠加 eslint-plugin-obsidianmd，shared-scope 文件关闭 no-unused-vars）
npm run lint:css    # stylelint（src/styles.css；no-duplicate-selectors 因分章节级联覆盖而关闭）
npm run lint:ui     # CSS/UI 规则（DESIGN-SYSTEM.md §0）
npm run typecheck   # tsc --checkJs（仅 src/lib/*.js，配置在 jsconfig.json + types/globals.d.ts）
npm run test:visual # 设置页静态 HTML 快照比对；有意改样式/结构后 npm run visual:update 更新基线
npm run check:mixin # 三个 mixin 的 SUBSYS_TOOLS 注入检查
npm run test:ext    # 浏览器扩展测试（依赖 vns-browser-extension/node_modules）
npm run facts       # 重算 README 事实块（改版本/体积/设置项数后必跑）
```

- 行尾统一 **LF**（`.editorconfig` + `.gitattributes` `eol=lf`）；文档/源码不要写 CRLF。
- ESLint 对 `src/modules/*.js` + `src/main.js` 开启 `no-undef` 并把各文件顶层声明注入 globals（因为拼接共享作用域），并叠加 `eslint-plugin-obsidianmd` 推荐规则（`prefer-window-timers` / `prefer-active-doc` / `prefer-setting-definitions` 三条在配置里写明了关闭理由）；对独立文件（mixin、`src/lib`、tests、scripts、tools、build/deploy）开启 `eslint:recommended` + `no-undef` + `no-unused-vars`。`00-constants.js` 被 ignore（含大段字面量）。动态内联样式一律走 `setElStyle`；插件生命周期里的延时任务走 `this.later`（弹窗用 `modalLater`），脚本注入上下文 / 纯等待的 `setTimeout` 保持裸写。
- CI（`.github/workflows/ci.yml`）：三平台跑 build + `npm test`（含视觉快照）、扩展 `npm ci` + `npm run test:ext`、`npm run lint:js`、`npm run lint:css`、`npm run typecheck`、`web-ext lint`。

## 5. 功能与安全约定

- **版本号**：`manifest.json` / `package.json` / `README.md` 顶部更新日志 / `CHANGELOG.md` / `versions.json` 需一致（`npm run versions` 同步；`tests/run.cjs` A8/A8b 校验）。发版 tag 用**裸版本号**（`1.12.6`，不要 `v` 前缀）。当前版本以 `manifest.json` 为准；要升版本按发版流程同步五处并跑 `npm run versions`，不要只手改其中一处。
- **设置项默认值**：全部在 `src/modules/00-constants.js` 的 `DEFAULT_SETTINGS`。固定开启/移除的开关不要在默认表里出现，由 `loadSettings` 统一置位并清理残留键；`README` 事实块的设置项数由 `npm run facts` 重算。
- **密钥**：API Key / Cookie / 扩展桥接令牌走 `SECRET_FIELDS` + `getSafeStorage()` 加密落盘（`10-utils.js` 的 `encryptSecret/decryptSecret/secretFromPlain/secretToPlain`）。不要在日志/临时文件里打明文。
- **诊断写盘**：一律 `writeTmpJson(name, data)`（只在 `settings.debugMode === true` 时落盘），不要直接 `fs.writeFileSync(os.tmpdir(), ...)`。
- **协议入口**：`obsidian://vns?...` 的 `cmd=import` / `cmd=favsync` 必须先过 `confirmExternalAction()`（`VnsConfirmModal`），其它诊断命令受 `debugMode` 门禁（`DEBUG_CMDS`）。新增协议命令记得归入其中一类。
- **生命周期**：启动后的延时任务用 `this.later(fn, ms)`（卸载时统一取消），不要裸 `setTimeout`；全局 `webRequest` 钩子要在 `onunload`/`teardownBiliReferer` 里摘掉。
- **本地媒体服务**：`src/douyin-page.js` 的 `ensureMediaProxy()` 只监听 `127.0.0.1`，所有路由要令牌 `t=`；白名单域名/本地路径白名单见 `allowed` / `_localAllowed`。改 HLS 路由时注意 `/hls` 分片是流式转发、`/hls/put` 1 MB 上限。
- **正文抓取**：`extractMainHtml()` 用**白名单**标签+属性清洗，改动时保持白名单思路（不要退回黑名单）。

## 6. 其他文件

- `DEV-NOTES.md`：历史开发记录（前半部分版本信息停在 1.1.0，仅供参考）。`docs/archive/SESSION-SUMMARY.md`：0.9.x 历史归档（旧文件 `SESSION-SUMMARY.md` 已移入 `docs/archive/`）。`CHANGELOG.md`：完整版本历史。`DESIGN-SYSTEM.md`：UI 规范（改界面前必读）。
- `tools/README.md`：工具脚本一览（已接 npm script：`facts` / `versions` / `check:mixin` / `docs:settings` / `docs:changelog` / `pdfjs:pack` / `smoke:real`）。
- 一次性/历史脚本在 `tools/oneoff/`，**不要接入构建或测试**（其中有硬编码个人路径的脚本）。
- `vns-browser-extension/` 是独立 npm 包（自带 `node_modules` / `dist` / `tests`），在它目录里跑 `npm test` 或根目录 `npm run test:ext`。
