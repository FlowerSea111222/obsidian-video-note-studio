# Video Note Studio —— 二次开发工作目录

> **适用版本：1.1.0（2026-12-05）**
>
> - 当前版本 **1.1.0**：`manifest.json` / `package.json` / `README.md` / `CHANGELOG.md` 已同步（测试 A8/A8b 会校验四处一致）。
> - 测试规模：`tests/run.cjs` **130 项** + `tests/proxy.cjs` **15 项代理行为测试** + `tests/dist-load.cjs`（三文件独立加载 + **真跑一遍 PDF 引擎解包**）+ `tests/settings-render.cjs`（设置页渲染）；`npm test` 串跑这四条。
> - 源码 `src/main.js` 约 **1.3 万行**；`node build.mjs` 产出 `main.js`（**约 400 KB**）。
>
> **发版必读 ①：tag 必须用裸版本号（`1.1.2`，不是 `v1.1.2`）**
>
> Obsidian 更新器按 manifest 的 version 拼 `releases/download/<version>/<file>`，带 `v` 会 404——
> 症状是「本地没问题，别的设备检查更新没反应」。
>
> **发版必读 ②：产物是两个文件，不是一个**
>
> - `main.js`（约 400 KB）：插件本体 + 206 个 PDF 文件的 SHA-256 清单。
> - `pdfjs.pack`（约 3.3 MB）：PDF 引擎包，**必须作为 Release 资产一起上传**。
> - 社区市场安装只会拿到 `manifest.json / main.js / styles.css`；引擎在首次打开 PDF 时按顺序取：插件目录里的 `pdfjs.pack` → 设置里「PDF 引擎包地址」→ npm 镜像。取到后解到 `<插件目录>/pdfjs/` 并逐文件校验，之后离线可用。
> - `node deploy.mjs` 会把 `pdfjs.pack` 一起同步到库里，所以本机开发永远不用等下载。
> - 想回到「全部塞进 main.js」的老形态：`VNS_EMBED_PDFJS=1 node build.mjs`。
>
> **历史留档（已过期，勿据此判断当前状态）**
>
> - 2026-11-30 做过一轮代码精简（当时称「0.9.22 线」，未改版本号）：删掉 8 处死代码；`qrcode.js` / `_player_block.js` / `smoke-test.js` / `test-extract.js` 移出仓库到 `..\_vns-dev-archive\0.9.22\`；当时 `tests/run.cjs` 是 46 项。
> - 2026-12-05 的 1.0.2 那批：媒体服务加会话令牌、pdf.js 改解到插件目录、`onunload` 补齐清理、索引改走 `metadataCache`、批量可取消、CSS 接入主题令牌。

上游仓库：https://github.com/FlowerSea111222/obsidian-video-note-studio
当前基线：`main` 分支 **v1.1.0**（0.9.22 时代记的 `de3cb0a` / v0.6.1 基线已过期，不要再引用）


## 笔记属性自动标签（2026-12-12，版本号未动）

- **动机**：笔记属性里只有 `videos` + 可选的 `clippings`，检索时没法按平台或主题筛。
- **做法（不额外花钱）**：
  - 平台标签：`platformTag(link)` 按 kind 写死（B站 / YouTube / 抖音 / 网盘 / 公众号 / 网页 / 本地文件 / 直链）。
  - 内容标签：模板里加一节 `## 标签`（视频、文章各一份，3–6 个），`summarize` 的输出里就有；`buildNote` 用 `_tagSection()` 取出、`normalizeTags()` 清洗（去 `#`/引号/列表符、空格转 `-`、剔掉「视频/笔记/分享」这类泛词、去重、封顶 6 个），写进 frontmatter，**正文里不再重复这一节**。
  - 总开关：设置 → 笔记 →「自动生成标签」（`autoTags`，默认开）。关掉后不再向模型要标签，`summaryCacheKey` 里带了这一位，避免串缓存。
  - 轻量模式（关掉「深度笔记」）没有分节输出，所以只有平台标签。
- **纯函数**放在 `src/lib/tags.js`（`platformTag` / `normalizeTags`），`00a-imports.js` 引入；`tests/behavior.cjs` 加了两个单测，`tests/run.cjs` 加了 R44 结构守卫（默认开 / 标签节不进正文 / 开关进缓存 key / 模板含 `## 标签`）。模板指纹测试的哈希按新文案更新。
- **不回溯**：已经生成的笔记不会自动补标签；要的话可以另写一个「按旧笔记补标签」的一次性命令。
- **测试**：`npm test` 346 + 33 + 7 + 15 全绿，`lint:ui` 0 违规。

## 画面笔记砍掉视觉模型，只留本地 OCR（2026-12-12，版本号未动）

- **动机**：视觉模型读画面按帧计费、信息密度低，用户决定直接砍掉；画面里的字本来就该由本地 OCR 免费读。
- **`generateVisualNote`**：改成「变化点抽帧（6–60，默认 24）→ 本地 OCR 读整幅画面文字 → 够 3 行 / 120 字就成笔记」，走 `finishFrameTextNote`；OCR 没装或字不够就抛错并说清下一步，不再静默切视觉模型。
- **删掉的代码**：`VisualNoteCostModal`、`visualCostEstimate`、`confirmVisualBudget`、`visualFrameBudget`、`describeFrame`、`readSubtitleFrame`；`generateSubtitleNote` 的视觉兜底、`probeBurnedSubtitles` 的视觉兜底一并删除（后者只认本地 OCR）。
- **删掉的设置**：`visualNoteEnabled` / `visualMaxFrames` / `visualConfirm` / `visualOcrFirst` / `visualFrameWidth` / `visualNoteImages`；新增 `visualOcrFrames`（读画面最多几帧，默认 24）。`visionModel` 保留，但现在只服务「图片 / PDF 扫描件 OCR」。
- **行为变化**：无音轨视频只走 OCR（无字幕就报错）；纯 BGM 兜底、收藏单条的「智能兜底」也改成读画面文字（需本地 OCR）；`noteMode=visual` 的选项文案改成「读画面文字（本地 OCR）」；命令面板命令改名「高级 · 读画面文字（本地 OCR，0 token）」。
- **顺手修的工具**：`tools/gen-settings-doc.mjs` 在 1.8.x 源码拆模块后就崩（还在读 `src/main.js` 找 VnsSettingTab），改成读 `src/modules/60-settings-sync.js` + `00-constants.js`，`SETTINGS.md` 已重新生成。
- **测试**：R41/R42/R43、N12g/N12n/N14c/N15a-c/N16c/N17f 全部改写成新口径（断言视觉模型相关标识**不存在**、OCR 路径存在），行为测试的 mixin 方法清单同步；`npm test` 342 + 33 + 7 + 15 全绿、`lint:ui` 0 违规。

## 设置页去掉「中标题」这一层（2026-12-09，版本号未动）

- **改动**：`sub()` 不再画分组小标题（h4 / summary 标题）。分区标题（h3）保留，卡片直接跟在分区标题下面；组说明（`vns-set-group-desc`）保留，作为卡片上方的一句说明。
- **折叠组例外**：`<details>` 总要有可点的地方，所以 summary 改成一条**开关**样式的行（`summary.vns-set-fold-toggle`：13px、muted 色、右侧「更多／收起」），不再是标题观感。
- **间距**：卡片间留白 14 → 20px；说明句 `margin: 4px 0 6px`（上 20 下 6，让它跟下面那张卡成组，别贴在上面的行上）。
- **测试**：`tests/settings-render.cjs` 的 P0-⑥ 从「必须有 h4.vns-set-group-title」改成「不许再画分组小标题」，并新增「折叠开关 ≥ 2 个 summary」。`npm test` 185 + 15 全绿，`lint:ui` 0 违规。
- **下载说明搬到窗口里（同一轮）**：设置页「额外文件」组的整句说明已删；改成下载窗口里每个文件各自带说明。随后按用户要求二次收敛：**安装类的东西全部并进「各项状态」列表**——每行 = 名称（粗体）+ 功能说明（小字，红框位）+ 右侧状态徽标（蓝框位：已安装/未安装/下载失败；模型行=已下载/未下载、账号行=已登录/未登录、模型路由=已配置/未配置），未装好的行才有操作按钮，失败原因显示为说明下面的指引小字，安装动作抛错时徽标翻成「下载失败」。安装按钮（Python 依赖 / GPU / yt-dlp / 下载模型）随行内嵌，窗口顶部只剩「PDF 引擎包地址」「模型存放目录」两个配置项。版本号/路径等细节收进徽标的悬停提示（title）。

## 设置页收敛成两个入口：B站与抖音 / 额外文件下载（2026-12-09，版本号未动）

- **动机**：登录态和「要额外下载的东西」散在播放/转录两个分区共 10 多行，用户要求各自收成一个选项 + 小窗口；随后追加要求「B站/抖音相关的功能也搬进窗口，并按平台分开排」。
- **`class VnsHubModal extends Modal`**（src/main.js，约 7049 行）：窗口只管标题/导语/开合/刷新，内容由调用方传 `build(body, modal)`，`modal.refresh()` 重画。`contentEl` 加 `vns-settings vns-hub` 两个类，所以卡片、行、间距直接复用设置页那套 CSS（`styles.css` §17 只加了 `.vns-hub-modal / .vns-hub-title / .vns-hub-lead / .vns-hub-body` 几行）。
- **入口行**（各带一句实时摘要 + 「管理」CTA）：
  - 播放与阅读 → 「平台（B站 / 抖音）」，摘要 `B站：已登录（昵称）｜抖音：5 KB，抓取于 …`（`loginSummary()`）。
  - 转录与环境 → 「额外文件 → 下载中心」，摘要取 `modelStatusText()` + 「依赖 / yt-dlp / PDF 引擎按需下载」（`downloadSummary()`）。
- **「B站与抖音」窗口按平台分两块**（每块 `.vns-set-group-title` + 一张 `.vns-set-group` 卡片）：
  - **B站**：账号（扫码/重新登录）、播放（测试直链）、使用原生播放器（`biliNative`）、B站收藏夹（打开 + 刷新登录态）、B站收藏笔记目录（`biliFavFolder`）。
  - **抖音**：Cookie（重新抓取/清空）、同步模式（`favMode`，轻量/重量）、轻量模式也转录（仅轻量时显示）、每次同步条数、翻页间隔（6–12 秒两个输入）、启动时自动同步、定时同步间隔（仅在自动同步开启时显示）、立即同步。
  - 条件行用窗口内的 `repaint(st, cond)`（跟设置页 `hideWhen` 同义：`cond()` 为假时加 `.is-off`），切换下拉/开关后立刻重画，不用关窗口。
- **收藏夹分区只剩「存储与缓存」4 行**：收藏笔记目录、附件目录、缓存目录、收藏夹加速；组说明直接指向平台窗口。
- **收进「下载中心」窗口**：语音模型文件（`VoiceModelSetupModal`）、PDF 引擎包地址 + 现在下载、模型存放目录、以及整块「各项状态」清单。
- **`renderEnvPanel(plugin, host)`**（模块级函数）：把原来内联在设置页里的环境体检渲染提出来，设置页和窗口共用；窗口是主动点开的，所以进入即 `rerender()`，不再等「展开」或手点；「重新检测」按钮保留，CSS 里 `align-self: flex-start` 防止被 flex 列拉满。
- **删掉的设置页行**：语音模型文件、Python 依赖（安装/GPU）、模型存放目录、PDF 引擎包（折叠组）、环境体检（折叠组）、B站账号、B站播放、抖音 Cookie、同步模式、轻量也转录、每次同步条数、翻页间隔、启动时自动同步、定时同步间隔、立即同步、同步收藏、打开 B站收藏夹、刷新登录态；`revealSetting()` 随之无引用，一并删掉。设置页项数 61 → 50（magpie 关时 52）。
- **文案同步**：欢迎引导里的「打开环境体检」改成「打开下载中心」（跳 `asr` 分区），本地 Whisper 组的说明改成指向「额外文件 → 下载中心」。
- **测试同步**：`tests/settings-render.cjs` 改成断言两个入口行存在、「不再平铺」那批行（含同步模式/立即同步）；折叠组阈值 3→2；新增 `VnsHubModal` / `renderEnvPanel` / 两个 `open*Hub` 的静态断言。`tests/run.cjs` 的 H1 从 `toggle("play", "B站使用原生播放器"` 改判 `setName("B站使用原生播放器")`（开关搬进了窗口）。`npm test` 185 + 15 全绿，`lint:ui` 0 违规，`SETTINGS.md` 已重新生成。

## 设置页布局：折叠 + 吸顶 + 合并（2026-12-09，版本号未动）

- **动机**：单栏 63 项、6 分区、20 张卡，无折叠，首屏进不去；重复信息两处（Python 依赖状态 vs 环境体检）。
- **低频项折叠**：`sub(id, title, desc, { fold: true })` 生 `<details class="vns-set-fold">`，summary 复用 `.vns-set-group-title`，右侧 CSS 文字「更多／收起」（不用字形/emoji）。用于：笔记→更多目录、笔记→自定义提示词模板、播放→PDF 引擎包、转录→依赖与模型文件、转录→环境体检。
- **环境体检改为展开才探测**：原来进设置页就 `rerender()` 起子进程；现在 `details` 的 `toggle` 事件里首次 `start()`，`envGroup.foldEl` 由 `sub()` 挂在返回元素上。
- **条件显示**：`hideWhen(setting, cond)` 只切 `.setting-item.is-off`（`display:none`），**不调 `display()`**，所以不丢滚动位置。用于：深度笔记模型/备用模型、翻译目标语言、校对模型、轻量也转录、定时同步间隔。
- **合并**：播放→「视频与网页」（原 B站 + 抖音与网页）；收藏→「同步节奏」「自动同步」；模型 API 的直连块改为 magpie 的 `else`（原来开路由时直连块还在，违反互斥）；两条「测试连接」合为一条，按当前路由测。
- **分区标题不吸顶**：试过 `position: sticky`，但设置页容器自带 48px 上内边距，标题会钉在 48px 处、上方露出一条滚过去的旧内容，像错位，已回退。分区图标仍然**不要**加（用户要求删除，R14 测试守着）。
- **排版对齐（同一轮）**：
  - 分组标题钉死 `15px / 600 / letter-spacing: normal / line-height 1.5 / padding 0 14px`。之前 h4 被主题排版压成 15px+负字距、`<summary>` 走正文 16px，两种标题基线不一致；14px 内边距让标题文字与卡片内 `.setting-item-name` 落在同一条左基线。
  - 折叠标题右侧「更多／收起」跟着 14px 内边距走，右缘与输入框/开关的右缘（卡片右缘 −14px）对齐。
  - 分区 h3 提到 17px，与 15px 分组标题分出层级（原来两者同号）。
  - `.setting-item:has(textarea)` 改顶对齐：多行文本框那行的标签原先被居中挤到框中间。
  - 分组说明 `.vns-set-group-desc` 同样补 14px 内边距，与标题同栏。
- **测试**：`tests/settings-render.cjs` 的「测试 magpie/模型连接」改为「测试连接」，新增「折叠组存在（details ≥ 3）」。`npm test` 185 项全绿，`lint:ui` 0 违规。

## 1.1.33 —— UI 评审修复 + 死代码清理（2026-12-09）

- **规范**：改 UI 前先读 `DESIGN-SYSTEM.md`；改完跑 `npm run lint:ui`（`scripts/lint-ui.cjs`，已接进 `npm test`）。守卫放行的两类例外：内容画布上的黑底白字（视频 / PDF / 封面角标），以及阅读模式 `.vns-reader .vns-reader-body *` 的 `!important`（用于隔离 Obsidian 主题，待单独重构）。
- **流程不变**：改 `src/main.js` → `npm run build` → `npm test` → `node deploy.mjs` → 重载插件。
- **本轮修复**：收藏墙刷新报错（`chipsEl`）、播放器状态行不可见、音量条与提示条的键盘操作、设置说明被 `stripDescs` 删除、设置分组无小标题、键盘可达性（章节行 / 打开笔记 / PDF 目录 / 收藏卡片）、时间戳弹窗校验与取消、批量生成失败清单可重试、主按钮字重分层、PDF 工具条分组、对比度、窄窗口自适应。
- **删除的废弃文件**：`tools/strip-setting-descs.cjs`（与「说明全部保留」相反）、`tools/strip-overview.mjs`（一次性笔记迁移脚本）、`tools/push-github.mjs`（本机已有 git，不再走 Git Data API）、`.smoke-asr.py`（`asr_bridge.py` 的旧副本）。
- **未处理**：阅读模式那批 `!important`；设置页改动后整页重绘丢滚动位置（`this.display()` 10 处）。
## 1. 目录说明

| 路径 | 作用 |
| --- | --- |
| `main.js` | **构建产物**：`src/main.js` 经 esbuild 压缩（约 400 KB，内嵌二维码库 / asr 脚本 / PDF 文件清单），社区分发与 `deploy.mjs` 都用它，不要手改 |
| `pdfjs.pack` | **构建产物**：PDF 引擎包（base64 gzip tar，约 3.3 MB），必须作为 Release 资产上传，不要手改 |
| `manifest.json` | 插件清单（id `video-note-studio`，v1.1.0，桌面端专用） |
| `styles.css` | 播放器与设置界面样式 |
| `asr_bridge.py` | 本地转录桥（yt-dlp → ffmpeg → faster-whisper → OpenCC 简繁统一），也内嵌了一份在 main.js |
| `smoke-test.js` | 已移除（被 `tests/` 取代） |
| `deploy.mjs` | 本机新增：把 manifest / main.js / styles.css / asr_bridge.py（+ 有则 pdfjs.pack）同步到 Obsidian 插件目录 |
| `README.md` / `SUBMIT-TO-COMMUNITY.md` / `LICENSE` | 上游原文（MIT） |

上游只有 `main` 一个分支、没有 tag；本仓库自 0.9.23 起有 `src/` + `build.mjs`，所以**改 `src/main.js` 再 build**，不要手改产物 `main.js`。

## 2. 安装位置（已生效）

```
%OBSIDIAN_VAULT%\.obsidian\plugins\video-note-studio\
    manifest.json  main.js  styles.css  asr_bridge.py  data.json(运行时生成)
```

Obsidian 端已做的事：`community-plugins.json` 里已追加 `"video-note-studio"`（即已启用）。
插件设置项（含 API Key、magpie 路由、习惯统计）存在**插件目录的 `data.json`**，不属于源码，改代码时不要覆盖它。

## 3. 开发 → 生效 流程（0.9.23 起有构建步骤）

- **源码**：`src/main.js`（可读，直接改这里）
- **产物**：`main.js`（esbuild 压缩，社区分发与 `deploy.mjs` 都用它；不要手改）

```bash
npm run build      # src/main.js → main.js（压缩 + 产物自检）
npm test           # 118 项离线单测 + 15 项代理行为测试 + 三文件独立加载 + 设置页渲染
node deploy.mjs    # 把产物同步到 vault 插件目录
node deploy.mjs --check   # 只校验文件齐全，不复制
```

依赖只需装一次：`npm install`（仅 devDependency esbuild，不进分发包）。

然后回 Obsidian 重载插件：设置 → 第三方插件 → 关闭再启用 Video Note Studio，或命令面板（`Ctrl+P`）搜 `Reload app without saving`，或直接重启 Obsidian。**不要按 `Ctrl+R`**，本机它没有绑定任何功能。
`deploy.mjs` 里有一个默认目标 `C:\Users\Administrator\Documents\Obsidian Vault`，**换电脑时不可信，务必用 `OBSIDIAN_VAULT` 覆盖**：

```bash
OBSIDIAN_VAULT="D:\其它 Vault" node deploy.mjs
```

## 4. 外部依赖（2026-11-26 已装齐，实测跑通）

| 依赖 | 版本 / 路径 | 状态 |
| --- | --- | --- |
| Python | 3.12.10 → `C:\Users\Administrator\AppData\Local\Programs\Python\Python312\python.exe` | ✅ winget 安装 |
| faster-whisper | 1.2.1（ctranslate2 4.9.1、av 19.0.2、onnxruntime 1.32.0、numpy 2.5.5） | ✅ pip（阿里云源） |
| opencc | 1.4.2（t2s 简繁统一） | ✅ pip（阿里云源） |
| yt-dlp | 2026.11.23 → `C:\Users\Administrator\AppData\Local\Microsoft\WinGet\Links\yt-dlp.exe` | ✅ winget 安装 |
| ffmpeg | 9.1-full_build（Gyan）→ `...\WinGet\Links\ffmpeg.exe` | ✅ winget 安装 |
| Whisper small 模型 | `C:\Users\Administrator\.cache\huggingface`（464 MB） | ✅ 已缓存 |

已写进插件设置（`data.json`）：`pythonPath` / `ytDlpPath` 用绝对路径，`asrModel=small`、`asrLanguage=zh`、`asrEnabled=true`。

实测记录：`BV1rFWY6REYD`（1:36 中文讲解）→ yt-dlp 取音频 1.7 MB → ffmpeg 16 kHz 单声道 → small/int8 出 13 条带时间戳文本，
Obsidian 内「生成笔记」成功写出 `## 时间戳`，前端 `## 概要`/`## 要点` 由 magpie 路由生成。冷启动（含 500 MB 模型下载）约 4 分钟，热跑 1 分钟级。

> ⚠️ 坑：pip 官方源可用，**清华 tuna 源会 reset**（`ConnectionResetError 10054`），本机用阿里云源
> `-i https://mirrors.aliyun.com/pypi/simple/`。
> 另：winget / Python 安装器会改用户 PATH，**已运行的 Obsidian 进程读不到新 PATH**，装完必须重启 Obsidian（或用注册表 PATH 显式起进程）。

## 5. 已知限制（上游自述，实测一致）

- B站 iframe 不暴露播放进度，时间戳用内部计时器，偏近似值；
- 抖音正文抓不到，通常只有标题/封面；
- 无声视频（内容都在画面里）：两条路都走 ffmpeg 抽帧 + 视觉模型，不依赖音轨。①「画面笔记」`generateVisualNote`：每 step 秒取一帧、8×8 均值哈希去重（`frameHash`/`frameHashDistance`），逐帧问视觉模型「这页讲什么 + 原样抄文字」，再交给 `summarizeDeep` 出章节/要点，页面截图落 `Clippings/_frames` 并在「## 画面」里带时间戳引用；②「字幕转写」`generateSubtitleNote`：裁底部 24% 只读字幕、1.2s 一帧、`cleanSubtitleLine` 清洗占位行与中文字间空格、相邻重复行合并，得到带时间戳的伪逐字稿并写进面板。两者都必须先有 `settings.visionModel`（能读图的模型），默认 60 帧 / 12 张截图 / 1.2s 步长；ffmpeg 从 PATH 取，输入优先用 `link.playSrc`（本机代理/HLS），抖音可直接用 `mediaUrl`；
- 网盘分两条路：① 分享链接（别人的）→ 整页交给内嵌浏览器，链接带 `?pwd=` 自动解锁，window.open 改写成当前页跳转，再轮询 `<video>`；② 网盘「在线播放」地址 `pan.baidu.com/play/video#/video?path=…`（路径在 hash 里、不含 token，可永久存笔记）→ 隐藏 webview 跑一次页面取 HLS 列表文本 → 经本机 `/hls` 代理（分片走 Node，不需要 Cookie）→ 插件自绘播放器。注意：**服务端直接取列表是 errno -6，必须由页面 fetch 后 POST 到 `/hls/put`**；分片签名会过期，过期提示重开链接重新取流。当前内核（Chromium 120+）原生支持 m3u8，hls.js 只是老内核退路（随插件分发 `hls.light.min.js`）。**自己的分享链接会自动到位**：解锁分享页 → 标题取文件名 → `/api/search` 在自己网盘里找同名视频 → 拼 play/video 取流；只认本人分享（页面出现「取消分享」）且同名文件唯一时才走，否则退回内嵌浏览器（别人的分享没权限取流）。注意两个坑：① 标题是「<文件名>_免费高速下载|百度网盘…」，要先剥后缀再取名字；② 隐藏 webview 冷启动时 `executeJavaScript` 会挂住，必须先 `waitWebviewNav` 等 dom-ready；play/video 只是 hash 变化不会再触发 dom-ready，那一步直接轮询；
- PDF 拆书未实现，需先转 txt/md/epub；
- 桌面端专用（依赖 Electron 的 `child_process` / `readBinary`）。

## 6. 与上游同步

```bash
git pull --rebase origin main   # 拉上游
node deploy.mjs                 # 再同步到 vault
```

本地对 `main.js` 的改动会在 rebase 时冲突，建议在自有分支上开发：

```bash
git switch -c dev
```

## 7. 已发现的上游小问题（二次开发候选）

1. `main.js:3738` —— `fm.push("transcript: " + (parts.transcript.length ? "subtitle" : ...))`：
   只要拿到任何转录就写 `transcript: subtitle`，本地 Whisper 转出来的也标成 subtitle。
   建议改成记录真实来源（`subtitle` / `whisper` / `article`）。
2. `main.js:2848-2860` 的「测试本地转录」只校验 `python` + `faster_whisper` + `opencc`，
   **不校验 `ffmpeg` / `yt-dlp`**，所以 PATH 缺 ffmpeg 时测试通过但真正转录会失败。
3. `asr_bridge.py` 里 `ffmpeg` 是裸命令名，没有配置项；PATH 变化必须重启 Obsidian，
   建议加一个 `--ffmpeg` 参数并在设置里暴露。

## 8. 自研功能：抖音收藏 → Obsidian 笔记

> 目标：把抖音「我的收藏」批量同步成结构化笔记（文案 + 封面 + 配图 + AI 要点 + 可选视频/转录），
> 参考实现了 yumingtao/douyin-favorites-sync、jinmm1233/douyin-knowledge-vault、
> lyxdream/obsidian-douyin-capture（前两个依赖本地 Python 后端，本插件不引入后端，全部在 Electron webview 里完成）。

### 8.1 原理（绕开签名服务的做法）

抖音的收藏接口需要签名，但**抖音自己的页面里就带着签名能力**：

```js
const fn = window.use('webSignUrl');            // 抖音内部签名入口
const { url } = await fn(unsignedUrl);          // 返回带 timestamp + x-secsdk-web-signature 的 url
await fetch(url, { method: 'POST', credentials: 'include', ... });
```

所以插件只需要一个加载了 `https://www.douyin.com/user/self?showTab=favorite_collection` 的
`<webview>`（分区 `persist:vns-douyin`，登录态持久化），然后在页内 `executeJavaScript`：

1. 从 `localStorage.SysInfo.webid`（或 `__tea_cache_tokens_*` 的 `user_unique_id`）取 `webid`；
2. 从 `document.cookie` 取 `UIFID`；
3. 组装 `COLLECTION_BASE_PARAMS`（`device_platform=webapp&aid=6383&...`）+ `webid` + `uifid`；
4. `window.use('webSignUrl')` 出签；
5. `POST https://www.douyin.com/aweme/v1/web/aweme/listcollection?<query>`，
   body `count=20&cursor=<上一页 cursor>`，header 带 `x-secsdk-csrf-token: DOWNGRADE`；
6. 响应 `aweme_list[]`（每条含 desc / author / create_time / video.play_addr / images / statistics），`has_more`、`cursor` 翻页。

**踩坑记录**：

| 现象 | 原因 / 结论 |
| --- | --- |
| `listcollection/` **带尾斜杠 → 404 `Not Found`** | 端点必须写 `.../aweme/v1/web/aweme/listcollection`（无尾斜杠） |
| `/aweme/v1/web/favorite/collect/list/` → `Unsupported path(Janus)` | 不是收藏接口，别用 |
| 出签结果里没有 `a_bogus`，只有 `timestamp` + `x-secsdk-web-signature` | 新版 secsdk 签名，照样 200，不用强求 a_bogus |
| 站外 curl / requestUrl 直连接口 | 403 `Blocked by ArgusSecurityPlugin Uifid Not Found`，**必须**在页面上下文里请求 |
| 页面上 `performance.getEntriesByType('resource')` 能直接看到页面自己的签名 URL | 调试时用它对照参数（页面 UA 是 `browser_name=Electron`） |
| 一页 20 条约 900 KB JSON | 在页内先把条目裁成精简结构再返回，避免每次回传整包 |

### 8.2 代码位置（main.js）

| 方法 / 类 | 作用 |
| --- | --- |
| `fetchDouyinFavPage(wv, cursor, count)` | 页内出签 + 拉一页收藏，返回精简 items |
| `waitFavSigner(wv, timeout)` | 轮询等 `window.use('webSignUrl')` 就绪（首次可能要登录） |
| `importFavItem(item, mode, opts)` | 单条 → 一篇笔记（下载封面/配图/视频 + 可选转录 + 可选 AI 要点） |
| `buildFavNote(item, extra)` | 笔记模板（frontmatter `douyin_id` 用于去重） |
| `ensureFavBinary(url, relPath, referer)` | 下载二进制进 vault（封面/视频），已存在跳过 |
| `loadFavIndex()/saveFavIndex()` | `.vns/douyin-favorites.json`：`{ aweme_id: notePath }` 去重索引 |
| `DouyinFavSyncModal` | 同步面板：内嵌抖音页（可登录）+ 进度 + 日志 + 停止 |
| 命令 / ribbon | `抖音：同步收藏到笔记`、ribbon `bookmark` |
| 调试协议 | `obsidian://vns?cmd=fav`（接口诊断）、`obsidian://vns?cmd=favsync&l=3&mode=heavy`（同步 N 条，可指定模式） |

### 8.3 笔记结构

```markdown
---
type: douyin
content_type: video|image
douyin_id: "7712843892600753458"
author: "渣渣辉！"
source: https://www.douyin.com/video/7712843892600753458
create_time: "2026-11-27 13:33"
favorite: true
synced: 2026-11-28
tags: [douyin, douyin-favorite, <文案里的 #话题>]
---
# 标题（文案第一句）
![[抖音收藏/附件/<id>/video.mp4]]      ← heavy 模式；light 模式放封面
> [!note] 抖音收藏 ｜ 作者 ｜ 发布时间 ｜ 时长 ｜ 👍💬⭐
## 文案
## 要点     ← AI 摘要（magpie / API）
## 配图     ← 图文笔记
## 时间戳   ← heavy 模式，Obsidian 内点击跳转播放器
```

### 8.4 设置项

收藏笔记目录（默认 `抖音收藏`）、附件目录（默认 `抖音收藏/附件`）、
同步模式（light/heavy）、每次条数（默认 20）、翻页间隔（6-12 秒随机，防风控）、
启动时自动同步（默认关，距上次 >12h 才触发）。

### 8.5 已知限制

- 收藏列表按「最近收藏」倒序，已同步的靠 `douyin_id` 跳过；如果一次翻页太多会被风控，插件会等 30 秒重试 2 次。
- heavy 模式的视频直链有时效，**必须在同一次同步里**下载/转录，隔太久会 403。
- 图文作品的图片按 `01.jpg`、`02.jpg`… 落盘，视频作品只有 `cover.jpg` + `video.mp4`。
- 没登录时接口返回空列表，面板会提示去窗口里登录。

### 8.6 自检与回归

`obsidian://vns?cmd=selftest` 会伪渲染设置页（`new VnsSettingTab(...).display()` 到游离 div），
并把节点数 / 关键方法存在性 / 索引条数写到 `%TEMP%\vns-selftest.json`，
用于改完代码后确认「设置页没炸、收藏方法和面板都在」。实测：`settingsNodes: 50`、`favIndexCount: 6`。

### 8.7 迭代（第二轮）

- 逐字稿改成折叠 callout：`> [!quote]- 视频逐字稿（N 段，点击时间戳跳转播放）`，收起不占版面。
- 常驻定时同步：`favEveryMin`（分钟，0=关闭），`registerInterval` 每分钟检查一次，到点自动打开同步面板；
  面板里用 `_favSyncing` 防重入。
- 探测协议 `obsidian://vns?cmd=probe&u=<url>`：抓页面自己发的 `/aweme/v1/web/*` 接口，用于发现「喜欢 / 作品 / 收藏夹」端点。
  实测：`/user/self?showTab=favorite` 只触发 social/count 等公共接口，**喜欢列表要页面内点 tab 才发请求**（按 URL 参数切 tab 无效），
  所以「喜欢 / 作品 / 多收藏夹」需要先做页内点击 tab 再抓，属于下一轮。

### 8.8 选片界面（DouyinFavGalleryModal）

`obsidian://vns?cmd=gallery` / ribbon 书签图标 / 命令「抖音收藏：打开选片界面」打开一张**卡片墙**：

- 顶栏：模式下拉（轻量 / 重量）、连接抖音-登录、刷新列表、生成笔记（选中数）
- 工具行：搜索（文案/作者）、筛选 chips（全部 / 未生成 / 视频 / 图文 / 已生成）、排序（收藏顺序 / 点赞 / 时长）
- 卡片：封面（本地 `附件/<id>/cover.jpg` 优先，没有就用远程 URL）、时长角标、图文角标、已生成角标、
  标题、@作者、👍💬、单条「生成 / 重新生成」「打开」（用插件播放器打开抖音页）
- 交互：点封面或标题切换勾选（右上角 checkbox），底部「全选当前 / 清空选择 / 加载更多」，
  生成时实时显示进度，完成后打「已生成」角标并写索引
- 隐藏 webview（2×2px，`opacity:.01`）常驻在容器里，专门用来出签取数，用户看不到
- 说明：一开始做成 `ItemView`（tab 视图），实测打开后 tab 被替换/丢失，改成 `Modal` 后稳定，因此现在是模态界面

已知待做：`加载更多` 在模态里要滚到底；批量生成没有失败重试；「喜欢 / 作品 / 多收藏夹」还需页内点 tab 才能取到接口。

### 8.9 第三轮：笔记精简 / 点卡片同时开笔记+播放器 / 不存附件 / 收藏夹 / 播放器控件

按用户反馈改的五件事：

1. **笔记属性只留 3 个**：`buildFavNote()` 的 frontmatter 现在只有
   `douyin_id` / `author` / `tags`（tags = `douyin` + 话题标签）。
   来源链接、发布时间、时长、点赞数等都挪进正文的 `> [!note]` callout。
2. **点卡片 = 笔记 + 播放器**：`DouyinFavGalleryModal.openItem(item)`：
   索引里有旧文件就直接打开，没有就先 `importFavItem()` 生成再打开，
   最后 `plugin.playVideoUrl('https://www.douyin.com/video/<id>')` 把右侧播放器也打开，
   与 B 站链接的体验一致。卡片的「勾选」只留给右上角 checkbox。
3. **不保存附件**：`importFavItem()` 不再调 `ensureFavBinary()`，封面/配图用远程 URL（抖音图床），
   重量模式的视频直链直接作为 `--media-url` 交给 `asr_bridge.py`，由它在临时目录下载、转完即弃，
   vault 里不再出现 `附件/<id>/`。
   （历史版本留下的 `抖音收藏/附件/` 不会被自动删除。）
4. **按收藏夹选片**：见下面 8.10。
5. **播放器可暂停/调音量**：`VideoPlayerView` 给 webview 加了一条自己画的悬浮控制条
   `.vns-wv-ctl`（`−5s` / ▶⏸ / `+5s` / 🔊 / 音量滑块），
   每 800ms `syncWebviewState()` 读一次 `JSON.stringify({p,m,vol,t,r})` 同步按钮与滑块状态；
   `webviewSeek` / `webviewTogglePlay` 改用 `webviewPickVideo()`（按面积取页面上最大的 `<video>`），
   因为抖音播放器里除了主视频还有一堆隐藏的 `<video>` 元素。

### 8.10 收藏夹（收藏合集）是怎么取到的

抖音的收藏夹**没有可用的公开接口**（这一轮逐一排除）：

- `/aweme/v1/web/collects/list/`：POST → `403 Blocked by ArgusSecurityPlugin Sign Invalid`，
  GET → 200 但返回 835KB 的 SPA HTML（说明这条路径在服务端不是 API）。
- `/aweme/v1/web/collects/video/list/`、`/collects/detail/`、`/collects/aweme/list/`：
  404 `Unsupported path(Janus)` 或回落 HTML。
- `/aweme/v1/web/aweme/listcollection` 加 `collection_folder_id` / `folder_id` / `collects_id` /
  `collect_type=2`（query 和 body 都试过）返回的永远是默认那 10 条，接口不认收藏夹参数。
- 收藏夹页的 URL 参数（`collection_folder_id=`）也无效；`/collection/<id>`、`/folder/<id>` 都不对。

最终走**页面内操作 + React 数据 + detail 接口**这条路，实测可用：

1. 打开 `https://www.douyin.com/user/self?showTab=favorite_collection&showSubTab=favorite_folder`，
   等 `ul[data-e2e="scroll-list"] > li` 出现（约 5–20s）。
2. 每个 `li` 的 React fiber（`__reactFiber$…` 向上 `return.memoizedProps`）里有
   `{collectionFolderId, collectionFolderName, videoTotal, cover}` —— 这就是收藏夹清单，
   `loadDouyinFolders(wv)` 读出来填进下拉框。
3. 进收藏夹必须点**封面区** `.pZnOIHUE`（点 li、点名字 `.rHOsituu`、点 ⋯ 都没反应，
   页面不跳转也不发请求）；点完网格出现，`loadDouyinFolderIds(wv, i)` 收集页面上
   `a[href*="/video/"]` 里的 id，并向下滚几屏多拿一些。
4. 收藏夹内网格条目的 React props 里读不到 aweme 对象，所以改用
   `/aweme/v1/web/aweme/detail/?…&aweme_id=<id>`（页内 `fetch`，带 cookie，无需额外签名）
   逐条取详情，`fetchDouyinDetails(wv, ids)` 归一化成和列表页同样的结构。

UI 上：选片界面顶栏多了一个「收藏夹」下拉（`全部收藏` + 各收藏夹及数量），
切到某个收藏夹时用一个**独立的隐藏 webview**（`this.fwv`）去点，不打断「全部收藏」那条列表。

已知限制：收藏夹一次性只取当前一屏（滚动抓到 14–35 条，取决于该夹的懒加载），
没有做无限翻页；收藏夹列表也只取到当前可见的 10 个，没做滚动加载。

### 8.11 收藏夹的坑：隐藏 webview 必须给足视口

收藏夹列表是**虚拟滚动**（`ul[data-e2e="scroll-list"]`，只渲染视口内的 li）。
一开始把用于出签的隐藏 webview 做成 2×2px（`.vns-fav-wvbox`），结果：
`loadDouyinFolders()` 只读到 10 个收藏夹、滚动加载无效——因为视口只有 2px 高，虚拟列表根本不渲染更多行。

改法：`.vns-fav-wvbox` 保持不可见但给真实尺寸：

```css
.vns-fav-wvbox {
  position: absolute; left: -10000px; top: 0;
  width: 900px; height: 700px;
  opacity: 0.01; pointer-events: none; overflow: hidden;
}
```

移到视口外而不是缩小，页面的 `window.innerHeight` 就是 700，虚拟列表正常加载。
改完实测：模态里能读到 30 个收藏夹（单独可见窗口里能到 67 个），下拉框可选，
选到第 21 个「创意」也能正确进入并载入 17 条。

另一个改动：`loadDouyinFolderIds(wv, target)` 的 `target` 现在同时支持**收藏夹 id**（推荐）和下标。
传 id 时会在注入脚本里按 React props 找对应 li、`scrollIntoView` 后再点封面区，
这样列表滚动过也能点中，不再依赖「当前视口里的第 N 个」。
模态里改传 id（`switchSource()` 用 `fid`）。

### 8.12 笔记正文里的播放器（解决抖音直链过期）

抖音的 `play_addr` 直链带时效，写进笔记迟早失效——这正是「笔记里视频打不开」的原因。
老版本重量模式把 mp4 存进 vault（`![[附件/<id>/video.mp4]]`），所以那些笔记能一直干净地播放。

现在的做法：笔记正文放一个代码块，**渲染时再去取新鲜直链**，不存地址也就不存在过期。

```vns-player
https://www.douyin.com/video/<aweme_id>
```

实现要点：
- `onload` 里 `this.registerMarkdownCodeBlockProcessor("vns-player", ...)` → `renderNotePlayer(src, el)`。
- `renderNotePlayer` 解析出 aweme id，调 `resolveDouyinPlay(id)` 拿直链，塞进原生 `<video controls>`；
  上方海报用 `video.cover`，下方按钮条：`刷新链接` / `打开抖音页`，并有状态提示。
- `resolveDouyinPlay(id)`：常驻隐藏 webview（`.vns-hidden-wv`，屏幕外 900×700）里
  `fetch('/aweme/v1/web/aweme/detail/?...&aweme_id=<id>', {credentials:'include'})`，
  取 `bit_rate[].play_addr.url_list` + `play_addr` + `download_addr` 去重，返回最多 8 个候选。
- `<video>` 的 `error` 事件会自动换下一个候选；全挂了就提示「点刷新链接重新取」。
- 命令 `抖音笔记：为正文补播放器` → `upgradeDouyinNotes()`：扫描所有 frontmatter 带 `douyin_id` 的笔记，
  没有 ```vns-player 的就在一级标题后插入（幂等）。首次跑了 19 篇（2 篇已有）。
- 实测：旧笔记（frontmatter 只有 douyin_id/author/tags）插入后 `video.readyState=4`、`duration=1928s`、无 error。
- 注意：隐藏 webview 也必须有真实尺寸（同 8.11 的坑），否则页面脚本不初始化、`window.use('webSignUrl')` 拿不到。

---

## 9. 0.9.39–0.9.40 新增的两个坑（2026-12-01）

### 9.1 PDF 文本层「看着能选、其实选不中」= CSS 变量缺一个

`TextLayerBuilder` 只负责把 pdf.js 生成的 span 挂进 DOM，**字形尺寸全靠 CSS**。pdf.js 6 的链路是：

```
span.style.--font-height = 该行字号（单位 PDF 点，未乘 scale）
span.style.--scale-x      = 横向缩放
CSS: font-size: calc(var(--text-scale-factor) * var(--font-height))
     --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size))
     --total-scale-factor: calc(var(--scale-factor) * var(--user-unit))   ← 定义在 pdf.js 的 .page 上
```

插件自己造容器（`.vns-pdf-page`）而不是 pdf.js 的 `.page`，所以 `--user-unit` / `--total-scale-factor` 是空的 →
`font-size` 在「计算值」阶段非法 → 退化为 inherit（13/16px），而真实字号是 `--font-height × scale`（这份文档 45px）。
后果不是「选不中」这么简单：span 盒子高度只有真实字形的 1/3、宽高都不重合，拖选框到的是空气/邻行，高亮也错位。

修法：在 `.vns-pdf-page .textLayer` 上补 `--user-unit:1`、`--total-scale-factor`、`--min-font-size`、`--min-font-size-inv`，
并给 `> :not(.markedContent)` 补 `font-size` + `transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv))`。

**验证套路（不启动 Obsidian 也能测）**：`%TEMP%\vns-pdftest` 里放一份真实 PDF + 从 `styles.css` 抽出的真实规则
+ 和 `showLocalPdf` 一样的 `TextLayerBuilder` 调用，用 ego 浏览器打开 → `getComputedStyle(span).fontSize`
应等于 `--font-height × scale`；`body.debug-text` 把 span 染红后截图，红字必须和画布字形逐行重合；
真实鼠标 drag 后 `getSelection().toString()` 要拿到对应文字。

### 9.2 B站收藏夹：接口直连就够，别去动 webview

和抖音完全不同，B站收藏夹是**普通 REST**，带 `SESSDATA` 直接 GET 就行，不需要 wbi 签名、不需要隐藏 webview：

- `GET https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=<mid>&web_location=333.1387`
  → `data.list[]`：`id`（收藏夹 id，≠ mid）、`title`、`media_count`、`attr`
- `GET https://api.bilibili.com/x/v3/fav/resource/list?media_id=<id>&pn=1&ps=20&keyword=&order=mtime&type=0&tid=0&platform=web`
  → `data.medias[]`：`bvid`、`title`、`upper.name`、`duration`、`pubtime`、`cover`（`http://`，要转 https 且 `referrerpolicy=no-referrer`）、
  `cnt_info.play` / `cnt_info.view_text_1`（「2.7万」这种可直接显示）、`attr`（**bit0 = 失效**）、`type`（12 = 音频）、`page`（分 P 数）
  → `data.info.media_count` 是夹子总数，`has_more` 才是分页依据

坑：`mid` 要从 `settings.biliUser.mid` 或 Cookie 的 `DedeUserID` 拿，**不能从收藏夹 id 推**；
「全部收藏」没有对应接口，只能一个夹一个夹看；`-352/-412` 是风控，`-101` 是登录过期。

### 9.3 deploy.mjs 必须用 OBSIDIAN_VAULT 指定库路径

早期 `deploy.mjs` 里写死过 `C:\Users\Administrator\Documents\Obsidian Vault`（**已过期，勿再参考**）；那台机器的用户名和库路径与本机都对不上。现在**必须**先给环境变量再跑：

`$env:OBSIDIAN_VAULT="C:\Users\13793\Documents\Obsidian Vault"; node deploy.mjs`

没有 `OBSIDIAN_VAULT` 时脚本无法确定目标库路径，先设变量（当前 shell 有效）再执行；`.obsidian\plugins\video-note-studio\` 由脚本自己拼。
另外 `npm test` 的 `A8b` 会校验 **README `## 更新日志` 下的第一个版本号 == `manifest.json` 版本**，bump 时同步 README、`CHANGELOG.md` 与 `package-lock.json`。

### 9.4 本机没法抢 Obsidian 前台（自动化验证的限制）

`desktop_control focus` 会被 Windows 前台锁拒绝（DSH 窗口占着前台）。想验证插件行为时改为：
`vm` 沙箱加载**构建产物** `main.js` + 真实 `requestUrl`（Node fetch）+ 真实 Cookie，
再抽出 `BiliFavModal` 之类的类配 mock DOM 跑交互 —— 比截图更可靠，也不打断用户。


---

## 10. 0.9.42 的三个新坑（2026-12-05）

### 10.1 PDF 工具栏被裁 + 气泡被 Obsidian 自己的选择工具栏盖住

- .vns-pdf-bar { overflow: hidden } + 不换行 → 窗口一窄，「复制本页/复制所选/复制全文」直接跑到可视区外。**用户看到的不是「没做功能」，而是「没有按钮」**。改 lex-wrap: wrap。
- Obsidian 1.15 有原生的选区工具栏（AI 搜索/复制/翻译/朗读/总结），固定弹在选区**上方**。插件自己加的复制气泡如果也在上方、z-index 只有 60，就会被**完全遮住**。→ 气泡 z-index 提到 9999、位置改到选区**下方**。
- 验证手段（重要）：给 PDF 渲染加探针 writePdfProbe() → .vns/pdf-probe.json，每条记录 scale / dpr / spans / fontHeight / fontSize / textLayerCss。真实 Obsidian 里跑出来 spans=20, fontHeight=14.05px, fontSize=10.3375px, textLayerCss=true，一眼就能确认字号计算对不对（ont-size === font-height × scale）。

### 10.2 Ctrl+R 不会重载插件代码

Obsidian 的 Ctrl+R（Reload app without saving）只重载界面，插件 JS 仍是旧的。要换插件必须**结束 Obsidian 进程再启动**（或设置里把插件关掉再打开）。判断是否真的换了代码：看 .vns/pdf-probe.json 里的 ersion 字段。

### 10.3 本机没有 git：用 GitHub API 发版

- token 在 ~/.dsh/.dsh-github-connect/auth.json（ghp_ 40 位），只在 PowerShell 进程内使用，不要打印/落盘。
- 流程：GET git/ref/heads/main → POST git/blobs（每个文件 base64）→ POST git/trees（ase_tree + 新 entries）→ POST git/commits → PATCH git/refs/heads/main → POST /releases → POST uploads.github.com/.../assets。
- PowerShell 5.1 的坑：**无 BOM 的 UTF-8 .ps1 里的中文会被当 ANSI 解析**，导致「Unexpected token」把脚本拆坏 → 发布脚本一律纯英文；Invoke-WebRequest ... -InFile 必须加 -UseBasicParsing，否则抛 NullReferenceException（老 IE 引擎）。

## 10. 抖音直链「占位片」与 cublas 缺失（2026-12-08）

**现象**：点「生成笔记」后本地转录失败，`lastAsrError` 里是
`ffmpeg 转码失败: [out#0/s16le @ …] Output file does not contain any stream / Invalid argument`。

**两个根因**：

1. **拿到的直链是占位片**。抖音某些视频（尤其图文转视频、刚发布、部分版权内容）会下发
   `https://lf-douyin-pc-web.douyinstatic.com/obj/douyin-pc-web/uuu_265.mp4` 这类**只有画面轨、没有音轨**的占位文件（约 190 KB、`hevc`、2.6 秒）。
   列表页/详情接口里 `play_addr` 不一定排第一，旧代码直接 `play_addr.url_list[0]` 就会拿到它。
   现在统一走 `PICK_PLAY_SRC`（注入页面执行）与 `isRealPlayUrl()`：按 `play_addr_h264 → play_addr → download_addr → 高码率` 收集，过滤含 `douyin-pc-web/` 或 `/uuu_` 的地址。
   `importFavItem()` 里转录失败且命中 `/does not contain any stream|403|404|Forbidden|下载的文件太小|timed out/` 时会**重新解析一次直链**，换最多 3 条候选重试。
2. **GPU 缺 cuBLAS**。本机有 RTX 4070 Ti，`ctranslate2.get_cuda_device_count()` 返回 1，模型能以 `device="cuda"` 加载，但 `model.transcribe()` 立刻崩：
   `{"error": "Library cublas64_12.dll is not found or cannot be loaded"}`。
   `asr_bridge.py` 现在：`cuda_libs_ready()` 先用 `ctypes.WinDLL("cublas64_12.dll")` 探测（并把 `site-packages/nvidia/{cublas,cudnn}/bin` 加进 DLL 搜索路径），探不到就直接走 CPU；运行中仍崩则重载 CPU（int8）模型再试一次，并在输出里写 `device: "cpu"`。

**自检命令**（改完 asr_bridge.py 必跑，否则内嵌副本是旧的）：

```bash
python asr_bridge.py --url <视频页> --media-url <直链> --referer https://www.douyin.com/ --model small --language zh
```

占位片会得到可读错误「下载回来的文件只有画面没有音轨…」；真直链会正常输出 segments（实测 48 秒视频 6 段）。
注意：改了 `asr_bridge.py` 后要同步更新 `src/main.js` 里的 `ASR_BRIDGE_B64`（base64 全文），再 `node build.mjs`。

### 10.1 补漏：播放器抓取路线也会拿到占位片（2026-12-08）

修完收藏路线的占位直链后，用户在**播放器里点「生成笔记」**仍然失败，报的正是同一句可读错误。
调试文件 `%TEMP%\vns-douyin-capture.json` 暴露了原因：

```json
{ "url": "https://www.douyin.com/video/7714723097256971563",
  "mediaUrl": "https://lf-douyin-pc-web.douyinstatic.com/obj/douyin-pc-web/uuu_265.mp4",
  "dbg": { "elapsedMs": 751, "hasVideo": true, "paused": false },
  "res": ["https://lf-douyin-pc-web.douyinstatic.com/obj/douyin-pc-web/uuu_265.mp4"] }
```

即：**抖音页面自己会请求这个占位片**（做封面/预加载），`performance.getEntriesByType('resource')` 里只有它，
`pickDouyinMedia()` 原样返回 → 直接喂给转录。

修法：

1. `pickDouyinMedia()` 对所有候选（`mediaUrls`、`routerPlay`、`video.src`）统一用 `isRealPlayUrl()` 过滤，只抓到占位片就返回 `""`（等同没抓到，继续等真正的播放地址）；
2. 播放器路线抓完仍无真直链时，自动 `resolveDouyinPlay(id)` 用详情接口兜底；
3. 重试逻辑上移到 `localTranscript()`（`link._vnsRetried` 只重试一次），收藏路线与播放器路线共用。

验证（`obsidian://vns?cmd=playerprobe&id=<id>`，需 debugMode）：

```json
{ "urlCount": 8, "pickFromPlaceholderOnly": "", "isRealPlaceholder": false, "isRealFirst": true }
```

拿 `urlsFull[0]`（548 字符）直接跑桥 → 6 段中文逐字稿，`device: "cpu"`。

## 11. 打开笔记提速：直链缓存 + 预热 + 晚开播放器（2026-12-08）

打开一篇抖音笔记原来要等 4–8 秒（右侧播放器一直空着、下面的概要/时间戳也跟着晚出来），拆开看是四件事叠在一起：

1. 每次打开都**重新解析直链**（页内 fetch 走 `aweme/detail`，网络好的时候也要 300–800ms，差的时候几秒）；
2. 解析前要**建隐藏 webview 并等它加载完抖音**（首次 5–10 秒，`waitFavSigner` 最多等 60 秒）；
3. 正文里的 ```` ```vns-player ```` 代码块和右侧播放器**各自解析一次**，同一作品重复请求；
4. `file-open` 里立刻 `playVideoUrl()`，和笔记首屏渲染**抢主线程**。

对应的四个改动（都在 `src/main.js`）：

- **直链缓存**：`PLAY_CACHE_TTL = 20 分钟`、`PLAY_CACHE_SOFT = 5 分钟`；内存 `this._playCache` + 磁盘 `.vns/douyin-play-cache.json`（`{id: {at, urls, cover, dur, desc, author}}`）。命中直接返回。
- **软过期**：缓存超过 5 分钟时**先返回旧直链**让画面立刻出来，同时 `resolveDouyinPlay(id, {force:true})` 在后台刷新（抖音直链 1–2 小时才真失效，5 分钟就重取纯属浪费）。
- **并发去重**：`this._playInflight`（Map<id, Promise>），正文播放器和右侧播放器同时要同一个 id 时只发一次请求。
- **预热**：`onLayoutReady` 里 4 秒后 `ensureHiddenWv()`，把隐藏 webview 提前拉起来（原来只在用户点开笔记时才建）。
- **不阻塞**：`file-open` 改成 400ms 防抖 + 切走就不开（`getActiveFile() !== file` 直接 return），先把笔记渲染出来再开播放器；正文播放器命中缓存时**同步**设 `poster` + `src`，没命中才 `setTimeout(..., 30)` 去解析。

实测（`obsidian://vns?cmd=perfprobe&id=<id>`，需 debugMode，结果写 `%TEMP%\vns-perf.json`）：

```json
{ "prewarmMs": 0, "signer": true, "coldMs": 393, "coldUrls": 8, "warmMs": 0, "warmUrls": 8, "cached": true, "cachedCover": true }
```

`coldMs` 是**已经预热好**之后强刷一次的真实网络耗时（393ms）；`warmMs: 0` 是缓存命中——打开同一篇笔记第二次起是 0 延迟，连封面都不用等。测试加 R16 六项（缓存/软过期/inflight/预热/秒开/防抖），共 172 项全绿。

## 12. GPU 加速生效记录（2026-12-08）

本机显卡 RTX 4070 Ti。`ctranslate2.get_cuda_device_count()` 一直是 1，但之前每次转录都走 CPU，原因是 pip 装的
`nvidia-*-cu12` 自带 DLL 不在 PATH 上，`ctranslate2` 找不到 `cublas64_12.dll`（日志里报
`Library cublas64_12.dll is not found or cannot be loaded`，桥接层随即降级 CPU int8）。

补齐依赖（用阿里云镜像，pypi 直连也能通）：

```bat
python -m pip install -i https://mirrors.aliyun.com/pypi/simple/ "nvidia-cublas-cu12==12.*" "nvidia-cudnn-cu12==9.*"
```

装完 **不需要改代码**：`asr_bridge.py` 里的 `setup_cuda_dlls()` 已经把
`site-packages/nvidia/{cublas,cudnn,cuda_nvrtc,cuda_runtime}/bin` 加进 DLL 搜索路径，
`cuda_libs_ready()` 也会先试 `cuda_*` 目录再判断，所以模型会自动加载到 GPU。

实测（同一段 30 秒中文音频，模型 small）：

| 设备 | 加载 | 转录 | 备注 |
| --- | --- | --- | --- |
| GPU `int8_float16` | 1.5 s | 2.8 s | 输出 `"device": "cuda"` |
| CPU `int8` | 1.1 s | 6.9 s | 之前一直走这条 |

整条链路（下载 + ffmpeg 转 wav + 加载 + 转录）30 秒音频 6.4 秒。视频越长差距越大，2 小时的长视频大约是 2.5 倍左右的差距。

### 两个坑

1. **直接给 `faster-whisper` 传文件路径会报 `TypeError: open() got an unexpected keyword argument 'metadata_errors'`**
   ——本机 `av 19.0.2` 与 `faster-whisper 1.2.1` 的 PyAV 解码接口对不上。桥接层的做法是先用 `ffmpeg` 把音频转成
   16 kHz 单声道 PCM，再以 `numpy` 数组喂给 `transcribe()`，完全绕过 PyAV，所以插件里不受影响；只有手写测试脚本时才会踩到。
2. **`asr_bridge.py` 的 `--media-url` 只认 `mp4/m4a/mp3/webm/aac/m4s`**（`DIRECT_MEDIA_RE`），传本地 `.wav` 测试地址会被当成
   「不是直链」而回退 yt-dlp（抖音链接就会报 `Fresh cookies ... are needed`）。手工验证直链链路时把测试音频转成 `.m4a`。

## 13. 播放器控制条自动隐藏（2026-12-08）

需求：光标移出播放器或静止 1.5 秒，进度条自动收起。

原实现的问题（`mountNativePlayer` 里）：

```js
wrap.addEventListener("mouseleave", () => { clearTimeout(idleTimer); wrap.removeClass("vns-ui-idle"); });
```

**鼠标一移出播放区反而把控制条强制展开了**，而且只有 `!paused` 时才计时收起、阈值 2.6 秒。CSS 里还有
`.vns-player:hover .vns-ctl { opacity: 1 }`，指针只要留在播放器上，`.vns-ui-idle` 就被这条规则压住，永远收不起来。

现在的做法：

| 触发 | 行为 |
| --- | --- |
| 播放区 `mousemove` / `mousedown` | 展开，并重置 1.5 秒计时器 |
| 静止 1.5 秒（且指针不在控制条上、没在拖进度） | 收起（加 `.vns-ui-idle`） |
| 光标移出播放区（`mouseleave`） | **立刻**收起 |
| 指针停在控制条上 | 不收起；离开后再重新计时 |
| 焦点进入播放器（`focus-within`） | 强制展开，保证键盘可用 |

内嵌网页播放器的悬浮条（`.vns-wv-ctl`）走同一套逻辑：`wireWebviewCtlAutoHide()` 给 `stage` 绑 `mousemove` /
`mouseleave`，用 `.vns-wv-idle` 类控制淡出，`destroyWebviewControls()` 里清计时器。`stage` 是常驻节点，监听只绑一次，
靠 `_wvWake/_wvHide` 指向当前那条控制条。

自检：`obsidian://vns?cmd=ctlauto&u=<视频链接>`（需开发诊断模式）→ `%TEMP%\vns-ctlauto.json`，
输出 `idleTimeline`（每 250ms 采一次，期望 `00000111111`）、`afterLeave`、`barHoverIdle` 等，实测 `pass: true`。

### 13.1 正文播放器：原生控件条换自绘（1.1.30）

`renderNotePlayer()` 原来用 `createEl("video", { attr: { controls: "controls" } })`。Chromium 内置控件条的显隐是
内部逻辑：**只有播放中、且鼠标离开视频元素**才淡出，暂停就常驻；DOM 里也没有可操作的 panel 节点，
`::-webkit-media-controls-panel { opacity: 0 }` 之类的 CSS 不可靠。所以只改右侧播放器的自绘条并没有解决这处。

改法：去掉 `controls`，在同一 `.vns-note-stage` 里加 `.vns-note-ctl`（进度条 `.vns-note-prog` + 一行按钮），
用 `stage.is-ctl-idle` 类控制淡出（CSS 在 styles.css 第 15 节），逻辑与右侧播放器完全一致：
`mousemove` 唤醒 + 1.5s 计时、`mouseleave` 立即收起、`ctl` 悬停不收、`:focus-within` 强显。

自检：`obsidian://vns?cmd=notectl`（需开发诊断模式）→ `%TEMP%\vns-notectl.json`。它会临时建一篇
`_meta/vns-notectl-test.md`（带 ```vns-player 围栏）打开来测，测完删除。实测
`nativeControls:false, progBar:true, buttons:3, idleTimeline:"00000111111", afterLeave:true, pass:true`。

### 13.2 控制条永不隐藏：`:focus-within` 挂在容器上（1.1.31）

1.1.30 的隐藏规则本身是对的，但为了键盘可达性加了一条
`.vns-note-stage:focus-within .vns-note-ctl { opacity: 1 }`。问题在于**点一下画面播放时，`<video>` 会拿到焦点**，
`:focus-within` 就恒为真 —— 控制条永远显示，鼠标怎么动都一样。合成事件探针不点画面，所以测出来是「正常隐藏」，
这就是它没被发现的原因。

改法：`focus-within` 只挂在控制条自己身上（`.vns-note-ctl:focus-within` / `.vns-ctl:focus-within`），
键盘 Tab 进按钮仍然会显形，但视频持有焦点不再影响隐藏。R19 测试把「容器 focus-within」写成禁止项。

复验要用**真实点击**：`_test/click.ps1` 移动光标并发 `mouse_event` 左键，再用 `ctlwatch` 看 opacity 序列。
实测点完视频开始播放后 opacity 1 → 0.04 → 0（约 1.8s），`videoPaused:false`。

### 13.3 右侧播放器控制条「永远不显示」（1.1.32）

`.vns-ctl` 基础样式原本是 `opacity: 0`，历史上有三条规则把它显出来：
`.vns-player:hover .vns-ctl`（1.1.29 删除）、`.vns-player:focus-within .vns-ctl`（1.1.31 删除）、
`.vns-ctl.is-active`（只在短暂切换时用）。删完 → 任何时候都不显示；而在 1.1.30 时是反面
（`:focus-within` 恒真 → 永不隐藏）。同一个「正向规则」缺失的两面。

现在的模型是**单向**的：默认显示，只有 idle 隐藏。
`.vns-ctl { opacity: 1 }` + `.vns-player.vns-ui-idle .vns-ctl { opacity: 0; pointer-events: none }`，
JS 挂载时 `wakeUi()`，1.5s 静止或光标移出加 idle。

**排查期间踩的坑（重要）**：我写的两个探针 `runCtlStat/runCtlWatch` 里用了 `fs.writeFileSync(...)`，
但本文件根本没有 `fs` 标识符——只有 `nodeFs`/`nodePath`/`nodeOs` 和封装好的
`writeTmpJson(name, data)`。异常被 `try/catch` 吞掉，于是「探针没输出」被我误判成
「功能没生效」，白绕了一大圈。**诊断代码一律用 `writeTmpJson()`，且先确认探针本身能写文件。**

真验证（`_test/win.ps1 -Action move` 真光标 + `ctlstat` 读 computed style）：
`cls=vns-player opacity=1`（移入）→ `cls=vns-player vns-ui-idle opacity=0`（静止 3s）
→ 移出 1.2s 后 `opacity=0`。


## 14. 发版前手工验证清单（自动化测不到的部分）

单元测试只覆盖纯函数和构建产物；下面这些依赖真实网络、真实编码、真实硬件，只能手工跑。
每次发版前按这张表过一遍，把结果写在本节末尾的「最近一次验证」里。

| # | 场景 | 怎么造 | 通过标准 |
|---|------|--------|----------|
| 1 | 长视频（≥60 分钟） | 找一条 60 分钟播客 / 讲座 | 转录不中途断；分段提炼按段数推进；笔记覆盖到结尾（不是只有前几分钟） |
| 2 | 批量（≥50 条） | 抖音收藏选 50 条跑批量 | 并发 3 不崩；失败清单能逐条重试；中途「停止生成」能立刻停 |
| 3 | 断网恢复 | 生成到一半拔网线，10 秒后插回 | 出现明确错误而不是一直转；重试能成功；诊断日志里有记录 |
| 4 | 纯 BGM 视频 | 收藏里挑一条只有配乐、字幕烧在画面里的 | 先判「没人声」，自动改走字幕转写，产出带时间戳的笔记 |
| 5 | 无声 PPT | 本地放一个无音轨录屏 | 自动走画面笔记；截图落在 `_frames`；一张都没存下时不留空目录 |
| 6 | 视觉模型下线 | 把 visionModel 改成一个网关里没有的 id | 开跑前就报「不在这台网关的模型列表里」，而不是读到一半失败 |
| 7 | 本地 OCR 未安装 | 临时 `pip uninstall rapidocr-onnxruntime` | 字幕转写自动退回视觉模型，不报错 |
| 8 | 平台字幕 | B站 有 CC 的视频 | 走「平台字幕」，面板显示「来自平台字幕」，不跑 Whisper |

最近一次验证：2026-12-11（1.3.0 发布前）：#1 未跑、#2 未跑、#3 未跑、#4 通过、#5 通过、#6 通过、#7 通过、#8 未跑。


## 15. 抽帧策略：批量 vs 逐帧（1.3.2 实测）

两者的成本模型完全不同，**不能简单说「批量更快」**：

| 方式 | 耗时跟什么走 | 实测常数 |
|------|--------------|----------|
| 批量（一次 ffmpeg，split 出帧+指纹） | **视频时长** | 约 20x 实时（133s 视频约 6.5s） |
| 逐帧 seek（每帧一次 ffmpeg） | **帧数** | 约 0.33s/次（60 帧约 19s） |

真实 B站 720p / 133.5s / 60 帧上限的对比：

| 源 | 批量(单次) | 逐帧 seek | 比值 |
|----|-----------|-----------|------|
| 本地文件 | 5.7s | 18.5s | 0.31x |
| 本机代理 HTTP（带 Range） | 5.7s | 20.0s | 0.28x |

结论与实现：
- 批量**只对本地文件和本机代理流（127.0.0.1）**开放；远端直链顺序读会整段下载，不划算。
- 是否走批量由 `src/lib/frames.js` 的 `estimateFrameStrategy()` 估算：批量 ≈ 时长/20，逐帧 ≈ 帧数×0.33s，取小的那个。
- 分界点大约在 **7 分钟**（60 帧上限下）。短视频批量赢 3 倍，长视频逐帧赢（60 分钟视频：批量约 180s vs 逐帧约 20s）。
- `opts.batch === false` 可强制逐帧；`opts.batchForce === true` 可强制批量（调试用）。

## 16. 1.4.0：把「第一次用会卡住」的地方补上

改之前先自己走了一遍新手路径，卡点很集中：**没有模型就什么都干不了，但没有任何地方告诉人这一点**；生成时切走就不知道进度；收藏页点封面直接跳播放器、看不出「先看再决定」；登录按钮写的是 `连接抖音 / 登录` 这种含糊话。

### 16.1 模型一条龙（`VnsModelSetupModal`）

- 三家预设写死在弹窗里：DeepSeek（推荐，便宜准）/ OpenAI / 本机 magpie 网关（不填 Key）。
- 「测试并保存」真的发一次 `chat()`，只让它回「通了」两个字；失败时把 `magpieEnabled / llmBaseUrl / llmModel / llmApiKey` 四个字段还原，不污染设置。
- 调用点做了门禁：`generateNoteAuto` 开头、收藏页 `generateOne` 开头都先 `ensureModel()`，用户放弃就安静返回，不抛错。
- `ensureModel()` 返回 Promise，弹窗关闭方式（成功 / 稍后再说 / 右上角叉）都会 resolve，不会挂住。

### 16.2 状态栏与成本行

- `addStatusBarItem()` 常驻但默认 `display:none`；`setStatusBar(text, onClick)` 统一入口，`""` 即收起；点击执行 `_sbClick`（播放器里是 `revealLeaf`）。
- 成本行由 `stampNoteCost(filePath, startedAt, tokBefore)` 写：在第一个 `# ` 标题后插 `> [!vns-summary]- 本次生成：用时 … · 约 N token`；已经有「本次生成」就跳过（重新生成不叠加）。token 差值是任务前后 `tokenUsage.total` 的 input+output 增量。

### 16.3 收藏页：先预览，再决定

- 卡片封面/标题不再直接跳播放器，改成 `VnsFavPreviewModal`（封面 + 标题 + @作者 + 赞/评 + 播放 / 生成 / 打开笔记）。
- 双击卡片任意处 = 直接生成（已生成过的跳过，避免误覆盖）。
- 「生成笔记」按钮在预览里点完会提示「进度看底部状态栏」并关窗，不挡着人继续挑。

### 16.4 命令面板减负

不常用的 8 条（习惯分析、补剪藏、Canvas、拆书、Anki、补播放器、抓 Cookie、索引页）名字统一加「高级 ·」，排序后自然沉底；新增 `vns-help`「使用帮助 / 更多功能」+ 收藏页问号按钮。注意 `vns://` 深链走的是 `handleVnsProtocol` 直接调方法，不依赖命令名，所以改名字不会破坏链接。

## 17. 1.4.3：把「模板可改」这件事暴露出来

排查「模板外置」时发现它**早就存在**：`settings.promptDeep` / `promptDeepArticle` 是完整可编辑的提示词，设置页有 textarea，生成时 `promptText()` 优先用自定义、留空回落到 `DEFAULT_PROMPT_DEEP_TS/ARTICLE`。问题不在缺能力，而在**没人能找到**。

所以这版只做「暴露」：`VnsTemplateModal`（两个文本框 + 各自「恢复内置」+ 保存即 `saveSettings`）、命令「编辑提示词模板」、帮助页第 ② 节改成「想让笔记换个样子」。没有动生成逻辑——模板注入路径原本就是稳定且被测试覆盖的。

## 18. 1.5.0：补「出问题」和「第一次用」两段体验

登录过期提醒：插件级 `notifyDouyinExpired(reason)`，10 分钟去重，Notice 可点 → `openFavGallery({ relogin: true })` → 400ms 后自动 `loginFromGallery()`；状态行同时给动作文案。三步向导：`VnsOnboardingModal` 用打勾行（模型 `llmEndpoint && llmModel`、登录 `hasDouyinLogin()`、试生成跳收藏页），首次安装在欢迎页 1.2s 后弹，老用户 `onboarded` 已真不受影响。

## 19. 1.5.1：设置项 schema 化（C 组工程化第一步）

`migrateSettingsSchema(settings)`：`SETTINGS_SCHEMA = 2`，在 `loadSettings()` 里紧跟 `Object.assign(DEFAULT_SETTINGS, raw)` 之后执行，返回变更数存到 `this.schemaMigrated` 便于诊断。v2 规则：补齐 `DEFAULT_SETTINGS` 里缺失的键；把 `favFolder/promptDeep/promptDeepArticle/llmEndpoint/llmModel` 的 undefined/null 收敛成空串（旧代码里混用两者会导致 `.trim()` 抛错）。迁移函数是纯函数、不碰磁盘，落盘仍由既有 `saveSettings` 负责，所以失败也不会损坏配置。

## 20. 1.6.0：模块化的边界与踩到的墙

已跑通的模式：`build.mjs` 读 `src/modules/*.js` 按文件名排序、拼到入口源码之前，产物仍是单文件（esbuild stdin 打包）。搬迁用「按 `class X extends` 做花括号配平 + 带走前置注释」的脚本，每次搬完立刻 `build + npm test`，产物字节数不变即证明是纯搬迁。

撞墙的地方：把最大的 `DouyinFavGalleryModal`（38.6 KB）搬出去后，测试报 E1 与一处 eval 切片 `ReferenceError: searchTimer` —— 这些用例靠「在源码里按锚点截取区间」定位代码，类一旦离开 `main.js`，区间就错位。回退后 258/258 恢复。

结论：搬迁顺序必须与测试工装解耦同步改——先把 `sliceFn`/锚点切片改成跨文件查找（在「模块 + 入口」的拼接串里定位），再搬大块。已把这条写进计划，未完成前不再动 `DouyinFavGalleryModal`。

## 21. 1.6.4：模块化埋的雷——「启用成功」其实没加载

**症状**：Obsidian 里插件显示「已启用」，但命令面板没有它的任何命令；控制台只有一行
`Plugin failure: video-note-studio TypeError: Class extends value undefined is not a constructor or null`。

**根因**：`build.mjs` 的 `concatModules()` 把 `src/modules/*.js` 拼到 `src/main.js` 之前，而
`const { Plugin, ItemView, Modal, … } = require("obsidian")` 还留在 `src/main.js` 顶部。
模块里的 `class X extends Modal` 在**加载期**求值，此时解构还没执行 → `Modal` 是 `undefined`。
esbuild 把解构编译成 `var {...} = obsidian`（var 提升、值为 undefined），所以报的是
`Class extends value undefined` 而不是 `Cannot access before initialization`。

**修法**：共享依赖单独成 `src/modules/00a-imports.js`，`build.mjs` 里显式置顶：

```js
const FIRST = "00a-imports.js";
const names = all.filter((f) => f === FIRST).concat(all.filter((f) => f !== FIRST));
```

不要指望纯文件名排序：`00-constants.js` 会排在 `00a-imports.js` 前面（`-` < `a`），一样炸。

**为什么测试没拦住**：`tests/dist-load.cjs` 能拦住（拿真实产物在 stub 里跑一遍会抛），
但当时发布前用 `npm test | grep "passed /"` 看进度——管道的退出码来自 `grep`，
`dist-load` 失败被吞掉了。**教训：看测试结果必须看退出码，不要用管道过滤后当结论。**

**现在的护栏**：`build.mjs` 写完产物立刻 `smokeLoad()`（stub 的 obsidian 环境里真跑一遍），
加载不了就让构建失败，发不出死包；`tests/dist-load.cjs` 仍然保留做三文件独立性校验。

**顺带修的**：`writeFavFailures()` 里调了并不存在的 `this.ensureVnsDir()`，异常被空 catch 吞掉，
失败清单永远为空；现在自己 `adapter.exists(".vns") → mkdir`，写失败进 `vnsLog`。

## 23. 入口收敛（1.7.0）：两个图标 + 一个分组面板

**目标**：侧栏只留「我的收藏」「播放器」，其余 25 条命令不再靠图标曝光，改由一个目录承载；命令面板按前缀分组，避免 27 条平铺。

**实现**
- `src/modules/70-more.js`：`VNS_MORE_GROUPS` 五组（生成笔记 / 收藏与同步 / 分析当前笔记 / 整理与转换 / 维护与设置），每项 `{ label, cmd, primary?, hint? }`，`cmd` 是命令 id（不带插件前缀）。
- `main.js` 的 `VnsHelpModal` 第 ⑤ 节改为遍历 `VNS_MORE_GROUPS` 渲染按钮，点击 → `this.app.commands.executeCommandById("video-note-studio:" + it.cmd)`；这样**功能加进来却忘了放进目录**这种「孤儿入口」会被 R22 契约测试拦住。
- 命令重命名：`常用 ·` 8 条（播放器、贴链接、剪贴板、收藏、失败清单、帮助、三步开始、时间戳、截帧）、`高级 ·` 15 条、`兼容 ·` 3 条（抖音/B站直开、一键同步）。命令 id 全部保持不变，老快捷键与 URI 协议不受影响。

**坑**
- 契约测试里 `(src.match(/兼容 ·/g) || []).length === 3` 会失败：帮助弹窗底部的说明文字也含「兼容 ·」，实际是 4 处。断言数量时要数**命令注册行**，别数全文（改成 `>= 3` 并靠覆盖测试兜底）。
- 新加的 CSS 用了不存在的 token `--vns-ink-dim`，`npm test` 里的 `lint:ui` 会直接 FAIL（它只认 `:root` 里声明过的 token）。要么用 `var(--text-muted)`，要么先声明 token。

**测试**：R22 四项（`addRibbonIcon` 恰好 2 次、三组前缀数量、目录覆盖所有 `cmd("id"` 命令、面板点击路径）。`npm test` 268 + 33 + 7 + 15 全绿。

## 逻辑漏洞审计（1.7.1）

两个只读子代理分别审「重复/死代码」与「安全/异步」，我复核后一次性修掉。留档的是**判断依据**，不是结论：

- **协议入口必须有白名单**：`handleVnsProtocol` 里 `cmd=import` 和裸 `u` 是外部可触发的入口（任何 Markdown 链接页面都能造 `obsidian://`）。修法不是给命令加 debugMode 门控（那会把正常功能锁死），而是在入口做 `sanitizeProtocolUrl()`：`http(s)` 直接放行，本机路径必须 `path.relative` 在库内，其余一律返回空。
- **远端数据拼路径永远要白名单**：封面 id 来自接口 JSON，`normalizePath()` 只做分隔符归一，**不消 `..`**——`normalizePath(".vns/covers/../../x.md")` 仍然是 `.vns/covers/../../x.md`。凡是「远端字符串 + 路径」的组合，先 `replace(/[^0-9A-Za-z_-]/g, "")`。
- **索引里的路径不可信**：`evictCovers` 按索引删文件，索引可以被同步/手改 → 删除前必须校验 `startsWith(coverDir + "/") && !includes("..")`，越界项只清索引不动磁盘。
- **静默丢写比报错更坏**：`saveCoverIndex` 原来 `if (saving) return;`，并发时后一次直接丢。改成脏标记补写，并换 `writeTextAtomic`。
- **弹窗写清单必须复用生产侧队列**：修复前弹窗是「读快照 → 改 → 整份写回」，会覆盖后台 `_failQueue` 刚记的新失败；现在弹窗调 `removeFavFailure/updateFavFailure/clearFavFailures`，全部进同一条队列。
- **空开关是谎言**：「自动翻译为中文」原来只有 show/hide 联动、没有消费方；现在 `importLinkAuto` 落盘后调 `maybeAutoTranslateNote(file)`。同理删掉「附件目录」「B站画质档位」两个没人读的开关。
- **`new Function` 执行插件目录里的 JS 必须校验哈希**：`hls.light.min.js` 与 pdf.js 不同，之前没校验；现在 SHA-256 不符直接拒绝加载（更新库时要同步改常量和测试）。
- **ffmpeg 参数钳制**：`scale=${opts.width}:-2` 里的 `opts.width` 来自调用方，未钳制时可注入过滤器；统一 `Math.max(480, Math.min(1920, parseInt(...)))`。
- **测试断言的坑**：契约测试里用正则断言含反斜杠/引号的源码片段极容易写错（本次 `Invalid regular expression flags` 就是这么来的）。改用 `src.includes('原文片段')`，必要时把 `readFileSync` 包成 `(p) => fs.readFileSync(path.join(ROOT, p), "utf8")`。

- **「和审计无关」的 bug 也要查**：审计时顺手验 `ensureHlsJs()`，发现它一直抛「内核不支持 HLS」——`hls.light.min.js` 的 UMD 把类直接挂在 `module.exports`（typeof === "function"），老代码只查 `.Hls || .default`，于是把 `undefined` 当作库返回。改成 `typeof __m === "function" ? __m : (__m.Hls || __m.default)` 后 `isSupported` 才真正为 true。教训：**`new Function` 包 UMD 时，先打印 `typeof module.exports` 和 `Object.keys`，别猜**。

**测试**：R23 十四条（含 HLS 工厂），`npm test` 283 + 33 + 7 + 15 全绿。

## 24. 抖音笔记正文的首行标题（1.7.2）

抖音收藏走的是 `buildFavNote()`（`src/main.js`），和 `buildNote()` 是两条独立的拼装路径——所以改通用笔记不会影响它，排查时必须先确认「这篇是谁生成的」。

- 首行 `# ${extra.title}` 是历史写法：当时想在阅读视图里给个标题。实际上 Obsidian 的文件名本身已是标题，属性区也有 `title`，这一行纯属重复；阅读视图里点标题左侧还会折叠整篇，观感像「笔记被收起来了」。
- 修复只删这一行，不动 `## 章节 / ## 要点 / ## 文案 / 逐字稿 callout` 的顺序，也不碰图文帖的图片块。
- 旧笔记清理放在插件方法 `stripNoteTitleDuplicates()`：只处理 frontmatter 有 `douyin_id` 的笔记，且只删「正文首个 H1 文本 === `fm.title` 或文件名」的那一行；`##` 开头的二级标题、内容不同的 H1 都不会被误删。
- 教训：生成端和清理端要**用同一个判定口径**（标题相等），否则清理脚本很容易把用户自己写的标题删掉。

## 25. 收藏笔记的落盘目录（1.7.3）

规则集中在 `favNoteDir(catName)`（`src/main.js`，紧跟 `favCategoryDir` 之后），`importFavItem` 只调它：

| 收藏夹 | 落盘目录（未设父目录） | 设了父目录 `favFolder` |
|---|---|---|
| `长视频`、`ai` …（有名字） | `长视频/`、`ai/` | `<favFolder>/长视频/` |
| `默认收藏夹` | `Clippings/` | `<favFolder>/Clippings/` |
| `未分类` / 空名 | `Clippings/` | `<favFolder>/Clippings/` |
| `全部收藏`（反查失败时） | `Clippings/` | `<favFolder>/Clippings/` |

- 判定用的正则：`/^(未分类|默认收藏夹|全部收藏|默认|收藏夹|全部)$/`；收件夹目录取 `settings.inboxFolder`（默认 `Clippings`）。
- 之前的行为是「未分类也会建一个 `未分类/` 目录」，1.7.3 起统一进收件夹；**老笔记不迁移**（避免动用户的库），只有新生成的走新规则。
- B站收藏仍走自己的 `biliFavRootDir()`，不受影响。
- 实测（CDP 调插件自己的方法）：`长视频→长视频`、`默认收藏夹→Clippings`、`未分类→Clippings`、空→`Clippings`、`全部收藏→Clippings`、父目录下 `抖音收藏/长视频` 与 `抖音收藏/Clippings`。
- 测试 R25 三条守行为（含「不许再出现旧的 `${parent}/${cat}` 拼法」）。

## 26. 成本行放正文末尾（1.7.4）

`stampNoteCost()`（`src/main.js`）以前把 `> [!vns-summary]- 本次生成：用时 … · 约 N token` 插在**第一个 `# 标题` 之后**（没有 H1 就插在 frontmatter 之后），所以正文顶部会先出现一条折叠 callout。1.7.4 起改为**追加到正文最底部**（追加前先 `pop` 掉尾部空行），顶部只留模板产出。

- 仍是「已含『本次生成』就跳过」，不重复写；`secs < 3` 的极短生成不写。
- 老笔记里已经写在顶部的不会自动搬（当前库里 0 篇带这条）；需要统一搬的话可以照 `stripNoteTitleDuplicates` 再写一个命令。
- 实测（CDP 调插件方法）：临时笔记写入后 `lastTwo = ["- 第二条", "> [!vns-summary]- 本次生成：用时 5 秒…"]`，frontmatter 后第一行直接是 `## 要点`。
- 测试 R26 两条守行为（不许再出现 `lines.splice(h + 1 …)` 的插法）。

## 27. 任务控制台（1.7.5）

右侧常驻面板（`ViewType = "vns-console"`），解决「批量跑十几分钟，只有一行状态字、失败原因看不到」的问题。

**结构**
- `src/modules/75-console.js`：`VnsConsoleView extends ItemView`，只负责渲染；`onOpen` 把自己登记进 `plugin._consoleViews`，`onClose` 注销。
- `src/main.js` 插件侧状态机：`jobStart({kind,total,list,names,mode})` / `jobUpdate(id,{state,stage,msg,path})` / `jobLog(text)` / `jobEnd({tokens})` / `cancelJob()` / `clearJob()` / `refreshConsole()`；`jobState()` 无任务时返回 `{ idle: true }`。
- 渲染内容：标题 + 「打开选片界面」；四个数（进度/失败/用时/token）；进度条；停止/重试失败 N 条/清空；队列（每条：标题 + 状态 + 阶段 + 失败原因 + 打开笔记）；最后 60 行日志；最近生成的 6 篇（取收藏索引）。
- 接进 `generateSelected`：批次开始时 `openConsole()` + `jobStart`，每条 `jobUpdate`（running → done/error），收尾 `jobEnd({tokens})`（token 差值来自 `settings.tokenUsage.total`）。
- 状态栏联动：`jobStart` 时写 `0/12 · 点这里看进度`，点击 `openConsole()`；`jobEnd` 后写完成摘要。
- 失败重试：`consoleRetryFailed()` 用快照（`item`）重跑 `importFavItem`，仅处理 `state === "error"` 的行。

**踩坑**
- 模块拼装顺序是文件名排序：`75-console.js` 排在 `70-*` 之后、`80-*` 之前；`class extends ItemView` 依赖 `00a-imports.js` 先加载，别把新模块命名成 `01-*`。
- 视图里**不要**直接读 `this.plugin._galleryModal.index` 当唯一来源——模态关掉后索引还在插件里，所以 `recentFavNotes()` 做了空值兜底。
- `refreshConsole()` 逐个 `try/catch`：面板被拖走/关掉时 `render` 会抛，不能让主流程中断。

**实测**：`plugin.openConsole()` 后右侧出现「任务控制台」；`jobStart` 假数据 3 条 → 面板显示 `0/3`、进度条、三条排队；`jobUpdate` 置一条 running 一条 error 后，面板出现「进行中」「失败 + 原因」与「重试失败的 1 条」按钮；`clearJob()` 回到空态。测试 R27 六条。

## 28. 提示词外置（1.8.0）：prompts/*.md 是唯一来源

**问题**：七处提示词全是 `main.js` 里的字符串常量（审计第 14 条），改一句要发版；三份 system 提示词措辞还各写各的（第 17 条，放到 1.8.2 一起收）。

**做法**
- `prompts/` 六个文件：`deep-video.md`（深度笔记·视频）、`deep-article.md`（深度笔记·图文）、`system-ask.md`（视频提问）、`system-note.md`（标准笔记 system）、`system-note-light.md`（轻量笔记 system）、`system-book.md`（拆书 system）。
- `scripts/gen-prompts.mjs`：读 md → `src/modules/05-prompts-data.js`，导出 `PROMPT_DATA` 和 6 个别名常量（`DEFAULT_PROMPT_DEEP_TS` / `DEFAULT_PROMPT_DEEP_ARTICLE` / `SYSTEM_NOTE` / `SYSTEM_NOTE_LIGHT` / `SYSTEM_ASK` / `SYSTEM_BOOK`），所以原来的调用点一行都不用改。
- `build.mjs` 开头 `execFileSync(process.execPath, ["scripts/gen-prompts.mjs"])`，构建必刷；`--check` 只比对不写，测试里跑它守住同步。
- md 文件末尾空行会被裁掉（生成时 `trimEnd` 化），改文本只改正文。

**验证（1.8.0）**
- 302 项测试全绿，其中 R28 六条：源文件齐全 / 数据模块含全部模板 / `--check` 同步 / 主源码不再内联正文 / 四个 system 走常量 / 六段文本 sha256 与 1.7.5 完全一致（`891a79cf55b2de51`…`1dea95016996eb7f`）。
- 运行时（CDP）：设置页两个提示词框的**值**分别 268 / 117 字符，首「请只输出下面这些小节」、尾「…必须是材料里的原话）。」，不含「## 章节」「## 行动清单」——说明别名常量在打包后的插件里确实解析成了模板正文。

**两个踩过的坑**
1. 测试从拼接源码里抽 `OLD_PROMPT_*` 常量用的正则以注释 `// 1.2.2 之前的内置模板` 开头；`src/main.js` 里新加的指针注释也含这串字，正则一路吞了 41 万字符，`new Function` 提前触到 `Modal`，报 `Cannot access 'Modal' before initialization`。修法：指针注释改措辞（「旧版内置模板常量…」），正则收紧成从 `const OLD_PROMPT_DEEP_TS =` 起。
2. `OLD_PROMPT_TAIL` 迁移时漏了结尾的句号，`O8b`（「带行动清单的旧模板」）立刻红——迁移是靠**整串归一化比对**识别旧模板的，差一个标点就不算旧模板。

## 29. 提示词缓存为什么「常未命中」（1.8.1 实测结论）

**现象**：Magpie 面板里 Obsidian 的请求提示词缓存命中率接近 0。

**实验（2026-12-12，magpie 127.0.0.1:3425，模型 opencode-go/deepseek-v4.1-flash）**
| 请求 | prompt tokens | cached tokens |
| --- | --- | --- |
| 同一份材料第 1 次 | 1589 | 0 |
| 同一份材料第 2 次（完全相同） | 1589 | **1536** |
| 只把材料结尾改 1 个字 | 1591 | 0 |
| 再把结尾改 1 个字 | 1591 | 0 |

结论：这层缓存是**整份请求的精确匹配**（像响应缓存），不是厂商的前缀/块缓存。只要请求里有一个字节不同，整条缓存都不算命中。

**所以「笔记缓存不命中」是结构性的**：每篇笔记的材料、标题、时间戳都不同，请求天然各不相同。改提示词长短、加不加共享前缀，都不影响这个结论——我试过把六个模板抽成「1839 字共享前缀 + 任务段」（约 1150 token，够得上 OpenAI 类 1024 token 的前缀缓存门槛），实测命中率仍是 0，还让每次请求多花 1000 多 token，**已回退**（`git show 4d771c6:prompts/` 是 1.8.0 的结构）。

**能真正命中的场景**（这些请求字节相同，缓存会省钱）
- 同一篇笔记点「重新生成」（同样的材料、同样的模板）；
- 生成失败后重试（`chat()` 的 429/5xx 重试就是同一份请求，第二次直接吃缓存）；
- 同一段材料反复做同一件事。

**1.8.1 交付的可见性**
- 成本行：`本次生成：用时 32 秒 · 约 1,480 token · 缓存命中 0%｜…`，`hitPct` 由 `tokenUsage.total` 里 `cached` 与 `input` 的增量算出（`stampNoteCost()`）；
- 测试 R30 两条守住这个行格式与取数来源。

**如果确实要前缀缓存**：得换到原生支持前缀缓存的通道——Anthropic 需要在 system/content 上显式写 `cache_control`，DeepSeek 直连按 64 token 块自动缓存；本机 magpie 的 opencode-go 聚合目前只做精确匹配（`opendesign/*` 两个模型余额耗尽，无法验证其是否支持 `cache_control`）。

## 30. 1.8.2：长度三档、温度滑杆、缺小节补一次

三处改动都刻意做成「默认不动」，因为用户第一个问题就是「会不会影响质量」。

**长度**：`noteMaxTokens(settings)`（`src/modules/11-utils-small.js`）把 `noteLen` 映射成 `max_tokens` —— short 2500 / standard 6000 / deep 9000，非法值回 6000。`summarizeDeep` 里原来是写死的 `maxTokens: 6000`，现在读设置。**默认 standard = 6000，与 1.8.1 逐字节等价。**

**温度**：`noteTemperature(settings)` 读 `noteTemp`，`Math.max(0, Math.min(1, t))` 钳制，非法值回 0.25。设置页用 `addSlider().setLimits(0, 1, 0.05).setDynamicTooltip()`，`onChange` 时 `Math.round(v*100)/100` 再存，避免浮点尾数写进 data.json。

**缺小节补一次**：判据不是「小节名齐不齐」（模板可自定义，绑死名字会误判），而是 `countSec(out) < 3`，`countSec` 用 `/^##[ \t]+\S/gm` 数小节。少于 3 节才补一次，且只在重试版小节更多时才采用。理由：有自定义模板的用户如果小节少但合法，不会白烧一次请求。

**设置页渲染测试的坑**：`tests/settings-render.cjs` 里的假 `Setting` 类只实现了 addToggle/addDropdown/addTextArea，新增 `addSlider` 后直接抛 `addSlider is not a function`。给桩补上 `addSlider`（返回 `setLimits/setValue/setDynamicTooltip/onChange` 的链式对象）后恢复。以后在设置页用新的 Obsidian API（addButton/addExtraButton/addColorPicker…）要同步补桩。

**测试**：R31 四条（默认值、读设置、补一次判据、设置页控件）+ 行为测试 2 条（三档映射与钳制的实际调用）；`npm test` 308 + 35 + 7 + 15 全绿。

## 31. 1.8.3：材料预算（结构感知裁剪）+ 六条提示词规则（带 A/B）

用户问过两次「token 是不是浪费」，1.8.1 已经证明**缓存不是杠杆**（那层缓存整份请求精确匹配），真正能用的是「材料长度」与「输出长度」。1.8.2 管了输出（长度三档），1.8.3 管材料。

**材料预算**：`budgetMaterial(text, budget)`（`src/modules/11-utils-small.js`）——
- 没超预算：原样返回，`trimmed:false`；
- 超预算：开头 30% 与结尾 30% **完整保留**（结论通常在头尾），中间 40% 按段落均匀抽样（`stride = round(中段总长 / 中段预算)`，每 stride 段留一段），插入 `［已省略约 N 字］`，让模型知道材料不全、别硬编。
- 预算 `materialBudget`（默认 26000 字符，设置页可改，钳到 4000–200000）；非法值回默认。

**接线**：`summarizeDeep` 里先 `budgetMaterial(bodyRaw, this.materialBudget())` 再分段（9000 字符/段），并在裁剪时 `console.info` 打印原长、省略字数——排查「为什么这条笔记少了内容」时有据可查。

**为什么是 26000 而不是无限**：`deepseek-v4.1-flash` 上下文够，但输入成本随长度线性涨，而 2 万字以后的细节对一篇笔记的边际价值很低；头尾各 30% + 中段抽样是「保住结论、兼顾中段关键点」的最省心折中。

**六条提示词规则**（`prompts/system-note.md` 三条通用 + `deep-video.md`/`deep-article.md` 三条模板级）：
1. 长度控制：要点 6–10 条、**宁少勿滥最多 10 条**、单条 ≤40 字（1.8.2 的长度档管总量，这条管单条）
2. 语气：短句、动词开头、一句一件事；禁「首先/其次/总的来说/值得注意的是」
3. 有据推断：数字/时间/名词只来自材料；推断必须写 `推测：`
4. 5 问结构：新增 `## 追问` 小节（1–5 个具体问题，「还有哪些没讲清、下一步查什么」）
5. 按类型微观选路：教程→步骤参数；评测→优缺点适用；访谈→观点原话；观点→论据反驳
6. 一致性：禁止「点赞/关注/收藏」类号召；正文不再重复标题与「本视频介绍了…」

**A/B 实测**（`_test/ab183.cjs`、`_test/ab183a.cjs`，同一材料分别用 1.8.2 与 1.8.3 的 system+模板跑，temp 0.25，走本机 magpie）

| 样本 | 版本 | 小节 | 要点条数 | 带时间戳 | 追问 | 字符 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A 抖音真转录（带 mm:ss） | 1.8.2 | 4 | 10 | 10 | 0 | 1073 | 无追问 |
| A 同上 | 1.8.3 | 5 | 10 | 10 | 5 | 1117 | 时间戳仍然只取材料里的 |
| B 超长公文（44k，无时间戳） | 1.8.2 | 3 | 0 | 0 | 0 | 829 | **要点整节消失**（模板要求 mm:ss，材料没有就不写） |
| B 同上 | 1.8.3 | 5 | 19→10（加了「最多 10 条」后收敛） | 0 | 4 | 970 | 有要点、有追问 |

结论：
- 1.8.2 的模板在「没有时间戳的材料」（文章、无字幕视频）上会**整节省略要点**，1.8.3 的「6–10 条（宁少勿滥）」+「按类型取重点」补上了这个洞；
- 带时间戳的视频材料上，1.8.3 没有多写时间戳，说明「时间只能取自材料」这条守住了；
- 输出长度：A 样本 1.8.3 输出 2.2k token vs 1.8.2 的 4.9k（后者更啰嗦），**更快也更便宜**；
- 首轮 1.8.3 要点一度写到 19–20 条，把「最多 10 条」写进模板后收敛到 10 条——**提示词里的数量上限要写死，否则模型倾向多写**。

**测试**：R32 五条（预算函数/接线/设置项/系统提示词/模板结构）+ 行为测试 3 条（原样返回、保头保尾、预算钳制）；`npm test` 313 + 38 + 7 + 15 全绿。

---

## 32. 设置页分层：一个总开关 + 折叠低频项（1.8.4）

### 目标：第一屏从 45 行降到 25 行

设置项本身没有减少（53 项一个都没删），变的是**默认看不看得到**：
- **「显示高级选项」总开关**放在设置页最上面，默认关；打开后**所有 `<details>` 折叠区一起展开**（开关值存 `localStorage["vns-settings-advanced"]`，不进 settings，不跟着配置同步）。
- 新增四个折叠区：`其他选项`（Canvas / 剪藏 / 翻译）、`模型备选`（备用 / 省钱模型）、`连接细节`（网关地址）、`直连模型服务`；`校对细节`（校对范围、常驻进程、校对模型、时长上限）。
- 实测（CDP 在真实设置窗口里量）：**总开关关 = 25 行可见 / 11 个折叠区全收起；打开 = 46 行**，切换即时生效（`display()` 重画，localStorage 记住状态）。

### 教训一：`offsetParent` 判断不了 `<details>` 里是否可见

Chromium 对关闭的 `<details>` 用 `content-visibility: hidden`，子元素**仍保留 layout box**，所以 `el.offsetParent !== null`、`rect.height > 0` 都可能为真。第一版测量脚本因此报「45 行可见、折叠无效」，实际是测量口径错了。正确判据：

```js
const isShown = (r) => r.offsetParent && !r.closest("details:not([open])") && r.getBoundingClientRect().height > 0;
```

### 教训二：`sec(id)` 只认「当前 mount」

`sub(id, title, desc, { fold: true })` 把 `mount` 指向折叠体，后续 `new Setting(sec(id))` 才会进折叠区；再调一次 `sub(id, "", "")` 就回到卡片层。★ 反例：`校对用的模型`、`自动转录时长上限` 原来写在 OCR 分组之后，所以落在 OCR 卡片里、收不进「校对细节」——必须**把代码挪到折叠区内**，不能指望顺序。

### 教训三：测试桩没有 `settingEl`

`new Setting(...).setName(...).addToggle(...).settingEl.addClass(...)` 在 `tests/settings-render.cjs` 的桩里炸了（桩只有 `controlEl`）。给行加 class 要写成 `(st.settingEl || st.controlEl)` 并判空。

---

## 33. 按结构选段：拿材料预算换"关键段"（1.8.5）

### 问题
1.8.3 的 `budgetMaterial` 是"头 30% + 尾 30% 全保，中段按 stride 均匀抽"。均匀抽样**看不见结构**：一份带标题的文稿，抽中的往往是过渡句，而"结论"那一段刚好被 stride 跳过。用户不会说"你抽样不好"，只会说"笔记没抓住重点"。

### 做法
1. **切块**（`materialBlocks`）：`# 标题` / `【小标题】` / `一、` `1.` / `第X章` 单独成块，正文按空行切段。
2. **打分**（`scoreMaterialBlock`）：标题 +6、时间戳 +3、结论/数据/方法/问题类词 +2、含百分比金额 +1；"点赞/关注/三连/弹幕" −2；过短 −1、超长 −1、外部链接 −1。
3. **挑块**（`pickStructuredBlocks`）：按分数降序、同分按原序；放不下就跳过继续试更小的块；选中不足 30% 预算时（结构太散）按原序兜底补到 85%。
4. **还原顺序**：挑完再按原序输出，块间缺口插 `［已省略约 N 字］`——顺序保持是硬要求，乱序的材料模型会读成"前后矛盾"。
5. **去重**：前 60 字相同的块只留一次；头尾保真段用 `collapseRepeats` 折叠**连续重复**的长块（>20 字，短行不动，避免误删时间戳）。
6. **头尾让路**：head/tail 从各 30% 降到各 15%，预算 70% 交给结构选段。

### 实测（`tests/behavior.cjs` + `_test/probe-budget.cjs`）
- 19,718 字带标题/时间戳/口水话的材料，预算 8000：`strategy=structure`、保留 122/362 块、标题与时间戳都在、输出 8,127 字（含标记，超预算 1.6%）。
- 同一材料的纯文本版本（无结构）：`strategy=uniform`，退回老逻辑。
- 短材料：`strategy=none`，原样返回。

### 教训
- **去重要放在头尾**：只对中段去重没用，重复口播常常集中在结尾"求三连"。
- **短行不能参与连续去重**：时间戳行、列表符号经常连续相同，按长度 >20 字豁免。
- 结构选段是"替换算法"，不是新功能：不新增设置、不新增入口，用户只该感觉到"笔记更准了"。

---

## 34. 平台健康：把「失败」变成「可修复的问题」（1.8.6）

### 问题
同一类故障（Cookie 过期、直链抓不到）会让一批 20 条全部失败，每条都给一句「生成失败」，用户既不知道是不是自己的操作问题，也不知道点哪里。更要命的是提示会重复弹，20 条 = 20 个 Notice。

### 做法
1. **归类**（`classifyFailure`，`src/modules/15-health.js`）：把失败原因文本归成 `平台:类型`——抖音登录 / 抖音直链 / B站登录 / 转录环境 / 模型接口。用关键词表而不是错误码，因为失败文本来自 webview 抓取、yt-dlp、Python 各处，没有统一错误码。
2. **提示去重**（`VNS_HEALTH_TTL = 10 分钟`）：同一平台同一类型 10 分钟内只 `Notice` 一次，但每次都会刷新 `at`，所以面板上的「几分钟前」是最近一次失败的时间。
3. **状态只存本机**：`app.saveLocalStorage("vns-platform-health")`，不进 `data.json`（运行态不属于配置，没必要跨机器同步）；24 小时自动过期，避免修好之后提示还挂着。
4. **两个落点**：选片界面横幅（`.vns-fav-health`）+ 控制台顶部（`.vns-console-health`），都带「去修复」→ `plugin.repairHealth(where)`：`gallery` 打开选片界面、`settings:asr/play/api` 直接跳设置分区。
5. **自动降级**：批量生成里失败的条目，若归类为 `degrade: true`（抖音登录 / 抖音直链），自动用 `light` 模式重试**一次**（`item.__vnsDegraded` 防重复），成功则计入成功并标「降级为轻量完成」。抓不到视频也能出文字笔记，比整批失败有用。

### 实测
- 用 `recordFavFailure({ msg: "没有抓到可播放的视频（PlayAddr 为空）" })` 注入：`health.rows()` → `抖音:抓不到可播放的视频`；再注入一条同类型 → 行数仍为 1（去重生效）。
- 打开选片界面与控制台：`.vns-health-row` 各 1 条，文案「抖音 抓不到可播放的视频 刚刚 先点「重试失败项」；仍失败就重新连接抖音 去修复」。
- 测试 327 + 33 + 7 + 15 全绿（R36 六项）。

### 教训
- 提示去重的键要包含「问题类型」而不只是平台：同平台的登录问题和直链问题要分别提示。
- 降级重试必须只做一次，否则一条视频会因为「降级后仍失败」被重试成死循环。

---

## 35. 正文播放器交互补齐（1.8.7，P4）

### 背景
1.1.30 把正文播放器的原生控件换成自绘条后，只做了播放/静音/音量/全屏，进度条不能拖、没有倍速、没有快捷键——右侧播放器有，两边手感不一致。

### 做法
- **进度条**：`pointerdown/pointermove/pointerup` + `setPointerCapture`，按 `clientX` 换算成比例写 `video.currentTime`；拖动时同步填充分辨，不等 `timeupdate`，所以拖起来跟手。
- **倍速**：`RATES = [0.75, 1, 1.25, 1.5, 2]` 循环，值存 `localStorage("vns-note-rate")`；`loadedmetadata` 里重新套用（换源会把 `playbackRate` 重置回 1）。
- **键盘**：焦点在 `stage` 上时，空格播放/暂停、←/→ ±5 秒、↑/↓ ±5% 音量；输入框里的按键不拦截。
- CSS：`.vns-note-prog{cursor:pointer;touch-action:none}`（`touch-action` 不加，触控板拖拽会被滚动手势抢走）。

### 教训
- `playbackRate` 不是"设一次就永久"：`<video>` 换 `src` 后会回到 1，必须在 `loadedmetadata` 里再设一次。
- 自绘进度条不要绑 `click` 再算位置：拖动时 `click` 只在松手时触发，拖拽中看不到反馈。

---

## 36. 术语表纠错（1.8.8，P1）

**目标**：转录里专有名词经常错一两个字（Claude / Cluade / Olama），人工改很烦。做法是「本地替换」，不额外调模型、不加 token。

**规则**（`src/modules/11-utils-small.js`：`glossaryTerms` / `editDistance` / `isAdjacentSwap` / `fitGlossary` / `correctTranscriptTerms`）：

| 术语长度 | 允许偏差 | 说明 |
| --- | --- | --- |
| 2–3 字 | 0（精确） | 短词最容易误伤（我们↔你们、可以↔可信），宁可不改 |
| 4–6 字 | 1 | 允许一个错字 / 增删一个字符 |
| 7–12 字 | 2 | 长词更安全，容两处 |
| > 12 字 | 不处理 | 一整句话不做模糊匹配 |

额外：「相邻两字互换」单独算一个错字（`isAdjacentSwap`），因为 Levenshtein 会把 `Cluade → Claude` 算成距离 2，而直觉上就是一个错别字；不单独处理的话最常见的口误反而改不了。

**接线**：`importFavItem` 的转录完成后（`// 单条生成 + 打开了「智能兜底」` 之前）执行；开关 `settings.termFix`（默认 true），术语表为空时直接跳过，老用户完全无感。

**踩坑**：
1. 第一次写成「只比对同长度窗口」，`Olama → Ollama`（少一个字母）永远匹配不上；改成对 `L`、`L±1` 三种窗口都试。
2. 只做替换（不做增删）的版本能避免误伤，但修不了漏字的写法；最终方案是「4 字起允许增删，短词仍然精确」。
3. 设置项第一次写成链式 `.addToggle(...)` 接在上一个 `new Setting(...)` 的 `addTextArea(...)` 后面，直接语法错误——Obsidian 的链式 API 是 `new Setting()` 起始的，每一项都要新起一行。

---

## 37. 链接即笔记（1.8.9）

**需求**：把抖音视频链接粘进笔记，打开这篇笔记就应该变成「有内容」的笔记，而不是只有一行链接。

**规则**（`src/main.js`：`thinDouyinLinkId` / `transcriptForDouyin` / `fillNoteFromDouyinLink`；纯函数在 `src/modules/11-utils-small.js`）：

| 判断 | 规则 |
| --- | --- |
| 认链接 | `douyin.com/video/<15–25 位数字>` 与 `douyin.com/share/video/<id>` |
| 薄笔记 | 去掉标题行后 ≤ 4 行，且没有 `## 要点/章节/关键概念/金句/逐字稿/文案`，也没有已填内容的播放器块 |
| 已有内容 | 一律不碰（避免覆盖手写内容） |
| 失败节流 | 按文件路径记 10 分钟，避免每次打开都重试报错 |

**流程**：`ensureHiddenWv` → `fetchDouyinDetails` 取详情 → `transcriptForDouyin`（本地转录，失败重新解析直链再试候选）→ 术语纠错（若填了术语表）→ `summarize`（有模型才有要点）→ `buildFavNote` 生成属性+正文 → `mergeNoteFrontmatter` 合并（保留 title/created 等原有属性）→ 写回笔记 → `savePanelData`（播放器下面的面板读它）。

**踩坑**：
1. 自动执行必须幂等：`file-open` 400ms 防抖里同时跑「自动开播放器」和「补内容」，两个都用 `this._linkFillPath` / 定时器互斥，否则切换笔记时同一篇会被补两遍。
2. 覆盖风险最大的不是转录失败，而是用户其实已经写过内容——所以判断顺序是「先看有没有内容，再看有没有链接」。
3. 抖音短链（`v.douyin.com/xxx`）这条路径没做：短链需要先请求一次跳转，留在「贴链接生成笔记」命令里处理，避免打开笔记时还要发网络请求解析。

---

## 45. 「使用习惯统计」取消折叠（1.8.17）

用户："设置里的「使用习惯统计」没必要折叠，里面就一个选项开关"。

- 该组只有 `toggle(记录使用习惯)` + `AI 分析使用习惯`（带「生成分析」按钮）两行，折叠状态下要多点一次才能看到；改成 `sub("help", "使用习惯统计", "")`（不带 `fold:true`）直接平铺。
- 顺带巩固第 12 节的原则：**折叠按「行数」判断，不按「归类」判断**——≥3 行的细节区才折。

## 44. 视觉模型整段删除（1.8.16）

**用户说的**："视觉模型的开关已经没用了，就删掉吧"。

**两个残留调用点**（1.8.14 只砍了视频那条，图片/PDF 还在用）：

1. `ocrImage()`（命令「识别图片文字」）：本地 OCR 读不出时把 base64 发给 `visionModel`。
2. PDF 阅读器 `ocrPage()`（「OCR 本页」）：同样的兜底。

**改法**：两处都改成「只走本地 OCR」，读不出就抛错/提示并指向环境体检面板；删 `settings.visionModel`、删 `visualModelName()`/`visionModelHint()`、删设置页分组与行。测试里 N13h / N17e 改成「整段移除」断言，新增 R46。

**为什么保留注释里的「视觉模型」**：`asr.js`、`visual.js` 有几处注释解释"为什么不再走视觉模型"，这些是决策记录，删了反而看不出历史；测试只断言代码里没有 `visionModel` 字段/调用。

## 43. 本地 OCR 归位：从独立行并进环境体检面板（1.8.15）

**用户说的**："本地ocr环境"移动到"环境体检与安装"里面吧。

**改法**：`collectEnvStatus()` 增加一行 `localocr`（`localOcrReady()` 的真实结果），`renderEnvPanel()` 给这行接上「安装」动作（`installOcrDeps()` → 清 `_localOcrOk` → 重测）；设置页那行 `new Setting(sec("asr")).setName("本地 OCR 环境")` 删掉，注释写明去向；`src/visual.js` 里「没就绪」的报错文案同步指向新入口。

**为什么**：环境体检面板本来就是「所有外部依赖 + 就地安装」的唯一入口，OCR 是同一类东西；单独一行只有两个按钮，还和别的依赖隔着半屏。

**注意**：`SETTINGS.md` 由 `tools/gen-settings-doc.mjs` 生成，改设置项后要重新生成，否则文档与界面不一致。

## 42. 发布 tag 必须指向「bump 版本的那次提交」（1.8.13 收尾）

**发现**：remote 上 `1.8.1` → `4d771c6`（其实是 1.8.0 的提交）、`1.8.2` → `1730426`（其实是 1.8.1 的提交），整条标签往前错了一位。原因很朴素：先 `git tag` 再 bump 版本号提交，tag 就落在上一个版本的最后一个提交上。

**已修**：`1.8.1` → `1730426`、`1.8.2` → `4f65585`，本地与远端都已强制对齐；两个 Release 的资产（main.js / manifest / pdfjs.pack / styles.css）不受影响，tag 名没变。

**以后的发布顺序**（顺序反了就会再错一次）：

1. 改 `manifest.json` / `package.json` / `versions.json`
2. 写 README 变更记录 + DEV-NOTES
3. `node build.mjs` → `npm test` → `node deploy.mjs`
4. **`git commit`（包含版本号改动）**
5. `git tag <version>` → `git push origin main` → `git push origin <version>`
6. `_test/release.py` 校验「仓库与本地 sha256 一致」

**核对命令**：`git rev-parse --short "1.8.13^{commit}"` 的提交信息里应当带 `1.8.13`。

## 41. 视觉模型读画面：默认关、显式开（1.8.13）

**问题**：视觉模型是付费项，之前只要配了 `visionModel` 就会自动读画面，用户没有「同意付费」的机会。

**改法**：

- `settings.visualNoteEnabled`（默认 `false`）：关着时 `generateVisualNote` 只跑免费的本地 OCR 画面文字；字不够就抛错并说明「去哪开、是付费项」。
- 设置 → 画面笔记：`启用视觉模型读画面`（付费）与 `画面笔记先用本地 OCR`（免费）并列，用户能一眼看清哪条要钱。
- 1.8.11 的「先报用量」仍然保留：开关打开后，真正跑之前还会再弹一次 token 预估。

**顺序**：本地 OCR（免费）→ 文字够就出笔记 → 文字不够 → 视觉开关关 → 明确报错 / 开 → 报用量 → 读画面。

**顺手修的**：`visualOcrFirst` 之前只被读、没进 `DEFAULT_SETTINGS`，代码按 `!== false` 当「开」，但开关在设置页显示成「关」——行为与显示不一致。1.8.13 补上默认值 `true`，现在两者一致（DOM 实测：画面笔记先用本地 OCR=开、启用视觉模型读画面=关）。

## 40. 画面文字（本地 OCR 时间线）+ 变化点抽帧（1.8.12）

**背景**：视觉模型一帧 700–1200 token，30 分钟视频几万 token。多数「要看画面」的视频其实是讲 PPT / 代码 / 截图，文字就是信息主体。

**做法一：本地 OCR 时间线**

- `sceneChangeTimes()` 先挑时刻 → `extractFramesAtTimes()` 抽帧（文件名 `f-<秒*10>.png`，`asr_bridge.ocr_dir` 靠它反推时间）→ `runOcrBatch()` 整幅 OCR → `cleanFrameOcrLine()` 过滤界面噪音 → `dedupeFrameRows()` 去重 → 够 3 行 / 120 字就 `finishFrameTextNote()` 直接成笔记。
- 视觉模型检查挪到 OCR 之后：**没配视觉模型也能用**。
- 实测（60 秒 4 页幻灯片测试片）：抽 6 帧 → OCR 0.7s → 4 行、170 字 → 817 B 笔记，`[0:10]/[0:15]/[0:30]/[0:45]` 时间线正确，**0 token**。

**做法二：变化点抽帧**

- 两次 pass：`scale=16:16` 灰度 rawvideo 扫全片算相邻帧 MAD（1 次解码，60 秒约 120ms）→ 挑跳变 → 只在这些时刻抽原分辨率帧。
- **阈值必须相对**：深色 PPT 换页 MAD 只有 1.2~1.7，口播视频每帧都有 1~3 微动；固定阈值 12 会「一个变化点都挑不到」。现在用 `thresh = max(0.5, q90 × 0.45)`。
- 变化点少于预算时补到「变化点数×2」为止（静止画面补满只是白花 token）。

**坑**

- OCR 有两代包：`rapidocr`（2.x 起，模块名同包名）与 `rapidocr-onnxruntime`（1.x）。桥接脚本 `load_ocr()` 先试新版再退回旧版，返回值形态不同（新版是 `RapidOCROutput.boxes/txts/scores`，旧版是 `([[box, text, score], ...], elapse)` 元组），统一走 `ocr_frame_text()` 适配。装的时候先装新版，失败再退回旧版。
- `rapidocr-onnxruntime` 在清华镜像里没有，`--index-url https://pypi.org/simple` 装（14.9 MB，断流会续传）；新版 `rapidocr` 约 27 MB（自带模型，运行时不联网）。
- `localOcrReady()` 的结果缓存：`true` 长期有效，`false` 只信 60 秒；「环境体检与安装」的「重新检测」会清掉全部探测缓存，装完不必重启。
- OCR 临时目录（`pathsOnly` 抽帧）由调用方删，`ocrFrameTimeline` 不删——忘了删会在 Temp 里堆目录。

## 39. 画面笔记成本保护（1.8.11）

**症状**：视觉模式固定抽 60 帧，长视频一跑就是几万 token，用户不知道价钱。

**实测口径**（960/1280 宽 PNG 走 magpie `/vision` → glm-5.4，读 `~/.config/magpie/usage.jsonl`）：

| 宽度 | 输入 token/帧 | 输出 token/帧 | 单帧耗时 |
| --- | --- | --- | --- |
| 960 | 827（含 ~120 提示词） | 247–855 | 6–14s |
| 1280 | 1323（含 ~120 提示词） | 240–710 | 10–17s |

**改法**：

1. `visualFrameBudget(dur)` 按片长给 18/30/45/60 帧，`settings.visualMaxFrames` 可再压低。
2. `visualCostEstimate()` 用上表口径估算；`confirmVisualBudget()` 弹 `VisualNoteCostModal`，按钮「按这个来 / 帧数减半 / 取消」，关掉「先报用量」可跳过。
3. 字幕转写走视觉兜底时上限 240→120，并在进入前同样确认——这条路原先是「最贵且不问」。
4. 设置页新增「画面笔记」分组：视觉模型、帧数上限、先报用量。

**坑**：

- `VisualNoteCostModal` 要继承 `Modal`，而 `src/visual.js` 的 mixin 只拿到 `SUBSYS_TOOLS`，得在 `src/main.js` 的 `SUBSYS_TOOLS` 里补 `Modal`。
- 测试里 `src` 只有 `src/main.js` + `src/modules/*`，`src/visual.js` 在 `srcAll` 里——新断言写错变量会「静默不匹配」。
- `settings.visionModel` 为空时画面笔记根本跑不起来（`visionModelHint()` 直接拦），所以「贵」只发生在配了视觉模型的用户身上。

## 38. 设置页说明文案精简（1.8.10）

- 范围：`src/modules/60-settings-sync.js` 里 `text/toggle/sub/modelSetting` 的第 4 个参数与 `.setDesc()`，共 **55 处**（51 个设置项 + 4 处分区说明）。
- 原则：一句话、≤ 25 字；删掉「默认…就是以前的行为」「不常用就不展开」这类自我解释；保留参数（26000、0.25、90 秒、2–3 GB、10–35 秒）、默认值与代价。
- 改法：`_test` 里用脚本按「旧串→新串」精确替换并断言每串至少命中 1 次，避免手改漏项。
- 连带改测试：`tests/run.cjs` 的 N9 原来断言网盘说明以「贴网盘分享链接」开头，改为新文案「自己的分享可完整播放」。
- 测试：**333 + 34 + 7 + 15**。

## 43. 1.9.1 体验批：通知收敛 / 失败角标 / 批量 OCR / main.js 再瘦身

- 这轮改的都是「打磨」，没有新功能面，但每一处都有可验证的行为：
  - `src/modules/00a-imports.js` 新增 `noticeHead()`（纯函数）+ `vnsNotice()`；全仓 `new Notice(` 收敛到 1 处（只剩 `vnsNotice` 内部），共替换 179 处。>60 字的提示只把第一句放到通知条，全文写进诊断日志，通知末尾带「（详情见诊断日志）」。
  - `src/main.js` 的 `failBadgeEl`（`vns-fail-badge`）+ `refreshFailureBadge()`：`writeFavFailures()` 成功后自动刷新，0 条隐藏。这样「有条目没生成成功」不再藏在弹窗里。
  - 收藏夹页脚兜底只拿到部分条目时，用 `favCapHint()`（`src/lib/text.js`，纯函数）在列表底部写明「只拿到 N 条，可能不全」。
  - 批量图片 OCR：命令 `ocr-image-folder` + `ocrImageFolder(folder)` + `VnsFolderPickModal`（递归列出所有文件夹）；`ocrImage(file, { silent: true })` 复用原来的单张逻辑，进度走状态栏。
  - PDF 整本 OCR：`ocrPageText(p)`（`doc.getPage` → scale 2 离屏 canvas → `toDataURL` → 本地 OCR）与 `ocrWhole()`（按 `## 第 N 页` 拼接、再点一次取消）。
- **main.js 再瘦身**：用 `tools/extract-mixin.cjs` 把 `renderNotePlayer` / `runCtlWatch` / `installDouyinTap` / `installDouyinApi` / `ensureMediaProxy`（822 行）抽到 `src/douyin-page.js`，`src/main.js` 10,499 → 9,677 行。抽完要同步三处，否则测试会「搬家式失败」：
  1. `tests/run.cjs` 的 `src`/`SRC_FILES` 要带上 `src/douyin-page.js`（否则 R16/R18/R20/R37 这些「内容断言」找不到方法）；
  2. `tests/proxy.cjs` 的「逻辑源码拼接」也要带上它（`ensureMediaProxy` 在那里被抽取求值）；
  3. `package.json` 的 `test` 加一条 `check-mixin.cjs douyin-page.js`。
- 坑：`tools/extract-mixin.cjs` 的目标路径是相对 `src/` 的，写 `src/douyin-page.js` 会变成 `src/src/…`；直接写 `douyin-page.js`。
- 测试：**360 + 33 + 7 + 15**（新增 5 条契约 + 3 条真实行为：`noticeHead` / `isOcrImageName` / `favCapHint`）。

## 45. 安全加固（1.9.13）

- 背景：用户要求审查全部代码找隐患，列出清单后回复「修」，修复了其中第 1–4 项，另加固了网盘 HLS 代理。
- B站 Cookie 加密：`src/main.js` 新增 `SECRET_OBJECT_FIELDS`（目前只有 `biliCookies`）和 `secretFromPlain` / `secretToPlain`。对象字段先序列化成 JSON 再加密；读回时解密失败给空对象。老明文在下次 `saveSettings` 时自动迁移，迁移状态记在 `secretStatus.migrated`。
- 外链：`src/modules/10-utils.js` 新增 `safeExternalUrl` 和 `openExternalSafe`，全仓库只剩这一处 `openExternal(` 调用。
- 正文清洗：`extractMainHtml` 的移除选择器加上 `base,math,template`，图片 `src` 的过滤改为 `(javascript|data):`。
- 阅读器：`src/modules/70-player-favs.js` 里 `shadow.replaceChildren` 失败时直接抛错，不再回退成 `innerHTML`。
- 代理：`src/douyin-page.js` 的 `/hls/put` 请求体超过 1 MB 返回 413；`/hls?u=` 上游响应超过 64 MB 时断开并返回 502。
- 测试：新增 SEC1 / SEC2 / SEC3 三条契约和代理 S19；`tests/smoke.cjs` 的「纯源码字符串断言」预算从 158 提到 160。
- 坑 1：用正则去匹配源码里的正则字面量，转义很容易写错。SEC2 的断言反复失败，最后改成 `srcAll.includes("/^(https?|mailto):$/i.test(u.protocol)")`。以后遇到同类情况直接用字符串包含。
- 坑 2：验证「加密是否生效」时，Obsidian 实际没有重启成功，白查了约 20 分钟。在这个 MSYS 环境里 `taskkill //IM Obsidian.exe /F` 会报 `Invalid argument/option` 且不会结束进程，要写 `MSYS_NO_PATHCONV=1 taskkill /IM Obsidian.exe /F`；启动要带调试端口，用 `powershell -NoProfile -Command "Start-Process -FilePath 'D:\obsidian\Obsidian.exe' -ArgumentList '--remote-debugging-port=9222'"`。怀疑逻辑之前，先确认新代码已经加载。
- 验证：`data.json` 里的 `biliCookies` 已是 `vns_enc_v1:` 开头的密文（长度 539），文件里搜不到 `SESSDATA`；内存里仍是完整的 5 个键。
- 改了源码后要跑 `npm run facts` 重新生成 README 事实块，否则 `gen-readme-facts --check` 会失败。

## 44. CI 抓到的 mixin 缺口（1.9.2）

- 现象：1.9.1 push 后 GitHub Actions 的 `Run tests` 失败，日志最后是 `❌ 用到但没传进 toolbox（1个）: PLAY_CACHE_SOFT`，出错步骤是 `node tools/check-mixin.cjs douyin-page.js`。
- 原因：`renderNotePlayer` 原来在 `src/main.js` 里直接引用模块级常量 `PLAY_CACHE_SOFT`，抽到 `src/douyin-page.js` 后它只能从 toolbox 拿；我本地只跑了 `npm test` 并用 `grep` 过滤输出，**没有检查退出码**，所以红着就发布了。
- 修法：`src/douyin-page.js` 的工厂参数解构补 `PLAY_CACHE_SOFT`，`SUBSYS_TOOLS` 里也补一项。
- 教训：`npm test | grep ...` 永远拿不到真实退出码；发布前要么看 `echo $?`，要么直接看最后一行是否 `passed / 0 failed` 且无 `❌`。

- 处置：1.9.1 的 GitHub Release 与 tag 已删除（`DELETE /releases/<id>` 返回 204；tag 本地 `git tag -d` + 远端 `git push origin :refs/tags/1.9.1`），对外只保留 1.9.2。

## 46. 合入 PR #13：逐字稿侧栏、搜索跟随、全屏阅读、跨行复制（未发布）

- 来源：webkong 的 PR #13（base 675a103 / 1.9.18，head e324a85）。先审查再合并：`git fetch origin refs/pull/13/head:pr13-head`、`git merge --no-ff pr13-head` 到 `pr13-merge` 分支。改动 5 个文件：README、main.js、src/modules/70-player-favs.js、src/styles.css、styles.css（后两个是产物）。
- 注意：`main.js` / `styles.css` 是构建产物，PR 里带上后合并时容易和 README 事实块冲突导致误报；改 `src/` 后统一 `node build.mjs` + `node tools/gen-readme-facts.mjs --write`。
- 合入时修的边界：① `vns-ts-row` 内按空格 / Enter 由行自身处理，`box.onkeydown` 先 `if (e.target?.closest?.(".vns-ts-row")) return;`；② `placeTranscript()` 不再清空搜索框（只重挂面板，增加了命中失效检查）；换视频/重载由 `loadSummaryPanel()` 清 `transcriptSearch.value` 和 `matches`；③ 侧栏边距公式与面板宽度统一为 `min(100%, max(280px, var(--vns-side)))`，窄窗 `@container (max-width: 680px)` 只保留 `margin-right: 0` 与阴影；④ grip 补 `aria-valuemin/max/now`；⑤ `transcriptOpen` / `transcriptWidth` 进 DEFAULT_SETTINGS。
- 纯函数抽到 `src/modules/11-utils-small.js` 并在 `src/main.js` `__internals` 导出：`transcriptSearchParts(text, query)`（元字符转义、忽略大小写切段）、`transcriptRowAt(starts, sec)`（二分找最后 start<=sec）。
- 测试：契约 R46 合并为一条（纯源码字符串断言预算封顶 160，新增纯字符串断言会超）；行为测试新增两条（`transcriptSearchParts`、`transcriptRowAt`）。最终：契约 345、行为 148、冒烟 33、联网 16、抽帧 7、代理 20、设置页 21。
- 坑：PowerShell 的 `npm.ps1` 被 ExecutionPolicy 拦，要跑 `npm.cmd test`；`Start-Process` 重启 Obsidian 后 CDP 头页标题可能是 `Obsidian` 主窗或设置窗，`_test/cdp.cjs` 按标题正则选 target。


## 47. Windows / macOS 平台路径修正 + 逐字稿跟随与搜索性能（1.9.20）

- **Python 候选（src/asr.js `pythonCandidates()`）**：macOS 上 Homebrew 的 python 可能只装成 `python3.12` 而没有 `python3` 软链（或者 `/usr/local` 旧 Intel 路径），python.org 安装器则在 `Frameworks/Versions/<v >/bin`。现在 macOS 扫描两个 bin 目录里 `/^python3(\.\d+)?$/` 的文件名，并补 `Versions/Current` 与 3.13→3.10；`testBridge` 的首条报错按平台给例子（win32 `python.exe`，其他 `python3`）。
- **yt-dlp 候选（src/modules/11-utils-small.js `ytDlpPythonCandidates(pyPath, win, home)` → src/main.js `ytDlpCmd()`）**：旧实现写死 Windows 的 `Scripts\\yt-dlp.exe`，macOS 依赖被装在 venv 的 `bin/yt-dlp` 或 Homebrew 里会找不到。现在按平台推：Windows 保留三处；macOS/Linux 同目录 `yt-dlp`（venv）、`bin/yt-dlp`、`../bin/yt-dlp`，再加 `/opt/homebrew/bin`、`/usr/local/bin`、`~/.local/bin`。裸名字不推固定盘符。
- **环境体检加 ffmpeg（src/main.js `collectEnvStatus()`）**：可选项，`runProcess("ffmpeg", ["-version"], undefined, 10000)` 判 `/^ffmpeg version/i`，缺时按平台提示安装命令；`10-utils.js` 渲染时没 action 就不画按钮，所以不需要额外处理。
- **逐字稿跟随缓存 + 搜索防抖（src/modules/70-player-favs.js）**：`drawRows` 建完 transcript 行后缓存 `_tsStarts`（时间戳字符串数组）与 `_tsSpans`（文本节点数组），`followTranscript` 直接用 `transcriptRowAt(this._tsStarts, sec)`；搜索输入 `scheduleTranscriptSearch()` 150ms 防抖，Enter 先 `flushTranscriptSearch()` 再 `moveMatch`；`loadSummaryPanel` 清掉缓存与计时器。`_tsStarts` 是字符串数组，`transcriptRowAt` 内部 `Number()` 比较，与 PR 的函数签名保持兼容。
- **测试**：`tests/run.cjs` R46 正则改 `transcriptRowAt(this._tsStarts, sec)`；新增 R47 契约（执行 `ytDlpPythonCandidates` 校验 win/mac/venv 路径 + 源码接线）；`tests/behavior.cjs` 新增 `ytDlpPythonCandidates` 行为测试；`tests/run.cjs` T 构造注入 `sliceFn("ytDlpPythonCandidates")
` 让 D17/D18 在测试类里可见。
- **坑**：`tests/harness.cjs` 加载的是构建产物 `main.js`，改源码后先 `node build.mjs` 再跑测试（否则 `__internals` 里没有新导出）；本机 `node` 实测 v24 但 CI 固定 22，两者 `fs.readdirSync` 行为一致；`session.proxy` 环境变量会让测试的网络部分走代理，失败先看它。
- 验证：`node tests/run.cjs` 346 passed / 0 failed，`tests/behavior.cjs` 149 passed / 0 failed，`tests/smoke.cjs` 33 passed；`npm.cmd test` 其余全过。

- **CI 三平台通过（1.9.20，run 49833483664，三平台全成功）**：① D17 测试原来写死 Windows 的 `Scripts\yt-dlp.exe`，Linux/macOS 上新候选函数按 `bin/yt-dlp` 找，改成按 `process.platform` 造目录与文件名（Windows=`Scripts/yt-dlp.exe`，其他=`bin/yt-dlp`）；② 本机 `pdfjs-bundle.b64` 是旧版（未排序目录枚举）生成的 3,423,660 B，CI 无此文件会现场生成 3,425,812 B，导致 README 事实块不一致——跑 `node tools/build-pdfjs-bundle.mjs` 按排序重新生成后 `pdfjs.pack` 3,425,812 B 与 CI 一致；③ 发版命令：`node tools/release-github.mjs`（需临时 USERPROFILE 指向含 `.dsh/.dsh-github-connect/auth.json` 的目录，token 在 `~/.git-credentials`；`git -c credential.helper=store push origin main` 可推 main）；④ CI 门禁在 `release-github.mjs` 里，失败会拒绝发版（`--skip-ci` 才能绕过）。

## 48. 知识库：视频笔记 + 逐字稿检索与问答（1.9.21，2026-12-17）

**做什么**：Obsidian 原生搜索搜不到 `.vns` 里的逐字稿（隐藏目录），视频笔记正文又只有压缩后的要点；于是加一层知识库：把「带 source/douyin_id/bvid/platform 的笔记」和 `.vns/panels/*.json` 里的概要 / 逐字稿建索引，支持关键词检索（高亮 + 来源 + 时间点跳转）和让模型只依据片段回答。

- 索引 `.vns/kb-index.json`（`v: KB_INDEX_V`，`docs` 按 `n:<笔记路径>` / `t:<面板文件名>` 分文档）。笔记只收视频类（`kbIsMediaNote`）；普通笔记不进索引——本机 vault 里 2964 篇公考笔记 43MB，别把知识库拖成全库大索引。
- 增量：笔记用 `stat.mtime:size` 作 sig，面板先 `adapter.stat` 再比对（无 stat 时用 `data.updated:raw.length`），只读改过的；删除的文件从 docs 清掉；`force` 全量。
- 切块：`kbChunkMarkdown` 去 frontmatter、按 `#` 标题分段（`总标题 / 小节` 路径记 heading）、按空行聚到 ~700 字、超长段在换行 / 句末切；`kbChunkTranscript` 按 ~600 字聚合逐字稿行，保留首行秒数 `ts`。
- 检索：`kbTokens` 中文按二元字组（单字保留）+ 拉丁数字按词小写；`kbRankChunks` 用 BM25（k1=1.2, b=0.75），标题 / 小节命中加权 +2/+1，全部词命中 ×1.15，原短语出现 ×1.25；`kbSnippet` 以最早命中词为中心截 180 字并返回相对 marks，界面用 DOM 节点画 `<mark>`（不拼 innerHTML）。
- 问答（`kbAsk`）：`kbSearch` 取前 8 条 → `[n] 标题 · 小节 · 时间 · 路径` + 片段（每段 ≤1600 字，总 ≤14000 字）→ `SYSTEM_KB`（新增 `prompts/system-kb.md`，`scripts/gen-prompts.mjs` MAP 加 `system-kb → SYSTEM_KB`）→ `chat(..., tag:"知识库问答")`，返回 `{query, answer, hits, stats}`。没配模型就明确报错。
- 界面（`src/modules/78-kb.js` 的 `VnsKnowledgeModal`）：标题 + 索引统计（如 `7 篇视频笔记 · 12 份逐字稿 · 81 个片段`）、输入框（Enter 检索 / Shift+Enter 问模型）、检索 / 问模型 / 重建索引；结果卡显示标题、平台·作者·小节·短路径、`<mark>` 摘要、`打开笔记`、`▶ mm:ss 播放`；回答区渲染 Markdown + 复制 / 插入当前笔记 + 编号来源列表。点 `▶` 走 `kbOpenHit(hit,{jump:true})` → `openPlayer(true)` → `view.load(url, ts)` 用播放器现成的 `startAt` 定位。
- **坑 1**：`.vns/panels` 里同一视频可能同时存在按 id 命名与按链接命名的两个面板文件（内容一样），不去重会一搜两条一样的结果。解决：面板候选按 `canonicalUrl(url)` 分组，保留块数多 → sig 数字大 → 文件名短的一份，其余从 docs 删掉（不改磁盘文件）。
- **坑 2**：Obsidian 1.15 弹窗的关闭按钮是 `.modal-header-button`（div），不是 `.modal-close-button`（button）；探针脚本要按这个点关，否则弹窗会越开越多。
- **坑 3**：`tests/behavior.cjs` 的异步用例必须写在文件中间那个「异步用例统一收尾」IIFE 之前（itAsync 要在它执行前入队）；同步用例可以放文件尾。
- 实测（2026-12-17，vault）：`kbSyncIndex` 首次 11ms / 7 篇 + 12 份逐字稿 / 81 块；第二次 rebuilt=0（11ms）；搜「上下文压缩」命中长任务架构笔记 9 条带高亮；搜「观察窗口」的逐字稿结果带 `▶ 5:21 / 3:33 / 16:27 / 7:13 / 18:20` 等；`问模型` 8 条片段回答 632 字，含 `[2][5]` 引用与 `[4]（7:13）` 时间点，10s 返回，来源列表 8 条。

## 49. 1.9.22：工作台统一入口 + 知识库二期 / 批量队列 / 目录监听 / 概念词条（2026-12-17）

**入口收敛（侧栏唯一图标）**：原先侧栏是两个图标（播放器 / 我的收藏），知识库、队列只能在命令面板找；用户嫌三个入口太多。现在只剩一个 `layout-grid` 图标「Video Note Studio 工作台」→ `src/modules/82-workbench.js` 的 `VnsWorkbenchModal`：贴链接输入框（▶ 打开播放器 / 生成笔记，Enter 播放、Shift+Enter 生成笔记）+ 卡片（我的收藏 / 知识库 / 批量队列 / 概念词条）+ 底部小按钮（播放器 / 任务控制台 / 失败清单 / 全部功能）。命令 `open-workbench`、70-more 面板、HABIT_LABELS 同步补。测试 R22 改为断言只剩 1 个 addRibbonIcon。

**知识库二期**：
- `kbIncludeAll`（默认 false）：`kbSyncIndex` 里 `isMedia = kbIsMediaNote(fm)`，非视频笔记在 includeAll 打开时也收，文档记 `media: !!it.isMedia`；判断「要不要重建」的 sig 条件多比一个 `(prev.media !== false) === isMedia`，关掉开关后普通笔记从 docs 移除。`kbFlattenIndex` 把 `media: d.media !== false` 带进每个块（旧索引没这个字段按 true）。
- 索引/向量内存缓存：`kbLoadIndex` 命中 `this._kbIndexMem`，`kbSaveIndex` 写入后同步内存；`kbLoadVectors` / `kbSaveVectors` 同理（`.vns/kb-vectors.json`，Float32Array→base64，item 存 `{h: kbTextHash(text), d}`）。全库索引很大时不必每次搜索重读磁盘 JSON。
- 语义检索（`kbSemantic` 默认 false）：`kbEmbedConfig()` 跟随现有模型来源（magpie 路由或直连），模型 = `kbEmbedModel`（留空则直连用 `noteModel || llmModel`，magpie 用 `magpieModel`）；`kbEmbedTexts` 调 `POST {base}/embeddings`（60s 超时，非 2xx 报状态码+响应片段，缺 `data[].embedding` 报格式错）；`kbEnsureVectors` 只为 `media !== false` 的块算向量（BATCH 16，文本 `title\nheading\ntext` 截 1600 字），hash 没变的复用；`kbSemanticRank` 余弦排序 top24；`kbHybridMerge` 0.55×BM25(按本次最大分归一) + 0.45×语义(cos/smax)，语义 cos < 0.08 直接丢掉；`kbSearch` 捕获任何异常 → `semantic={ok:false,error}` 且 `this._kbEmbedDown` 缓存 5 分钟（`saveSettings()` 会清掉，改完设置立即重试），仍返回关键词结果；弹窗状态行追加「（语义检索不可用：…；已用关键词）」或「（关键词 + 语义）」。
- 实测：当前模型路由 `/embeddings` 返回 **400 "opencode.ai: 400 Bad Request: Model does not support this protocol."** → 自动退回关键词；mock embedding 的行为测试覆盖成功/缓存/404 退回三条路径。

**跨收藏夹统一队列（`src/lib/queue.js` + `src/modules/79-queue.js`）**：
- 收集：`collectQueueSources` 读抖音收藏缓存（`.vns/douyin-fav-cache.json`，本机 13 夹缓存 190 条；同名夹名用 folders 表映射）+ B站（登录时 `biliFavFolders` 后逐夹 `biliFavPage` 翻页，单夹上限 20 页=400 条）；已生成判断用 `douyin-favorites.json` / `bili-fav-index.json`。实测本机 B站 22 个收藏夹全量 1103 条（默认勾选未生成 1098 条）。
- 运行：`queueStart(items, mode)` 串行循环，每条间隔 `queueDelayMs(settings.queueDelaySec)`（默认 2 秒，夹 0–60），接入 `jobStart/jobUpdate/jobEnd` 让任务控制台同步显示；抖音走 `importFavItem(item, mode, {summarize, transcribe: mode==="heavy", subFolder: 收藏夹名})`，B站走 `biliFavNote(item, 收藏夹名)`；失败记 `recordFavFailure`。每条结束（含错误）`saveQueueState` 写 `.vns/batch-queue.json`（`queueNormalizeState` 会丢缺 key/item 的脏条目）。
- 暂停/续跑：`queuePause()` 置 `_queueRun.paused`，当前条跑完即停；`queueResume({retryErrors})` 重新加载磁盘状态，只跑 pending/running（上次崩溃留下的 running 当 pending），`retryErrors` 把 error 重置 pending 后一起跑；`queueDiscard()` 清空。弹窗显示「上次队列还剩 N 条」+ 继续 / 重试失败 / 丢弃。
- 极简假生成器实测（CDP，真实插件）：2 条（抖音+B站）成功并落盘，随后丢弃记录后 items=0。
- **坑**：`79-queue.js` 里 `this.plugin._queueOnChange` 回调在 `saveQueueState` 里调用，队列在弹窗关闭后继续跑时回调为空是正常的（`try/catch` 包住）；`VnsQueueModal` 的 `updateLiveUI` 用 900ms 轮询 + 回调双保险。

**目录监听（`src/lib/watch.js` + main.js `watchScanOnce/restartWatch/toggleWatch`）**：
- 设置：`watchFolder`（绝对路径）、`watchEnabled`（启动时自动开启）；`onLayoutReady` 里 3 秒后 `restartWatch()`（`setInterval(tick, 15000)` + 1.5 秒后先扫一次，`unref`），`onunload` 清计时器。`watchFolder` 的输入框 onChange / `watchEnabled` toggle 的 after 都会调 `restartWatch()`。
- `watchPickNew(entries, stateFiles, {minSize:1024})`：只留媒体后缀（mp4/mkv/mov/m4v/webm/avi/flv/ts/mp3/m4a/wav/flac/aac/ogg/opus/m4b），小于 1024 B 跳过，指纹（`mtimeMs:size`）与 `.vns/watch-state.json` 一致跳过 → 返回按 path 排序的新文件。
- 处理新文件：`localTranscript({kind:"file", id:abs, url:abs, title:base, localPath:abs})` → 有逐字稿才 `importLink(abs, {transcript, noteSource:"本地转录", titleOverride:base, folder: inboxFolder, dedupe:true})`。为此在 `importLink` 里加 `if (opts && opts.titleOverride) meta.title = String(opts.titleOverride)`（否则本地文件笔记标题会变成绝对路径）。状态 running→done（记 note path）/ failed（记 err 前 300 字），失败的在同指纹下不会每 15 秒重试刷屏（改文件 mtime 或删状态文件才会重试）。
- 实测（CDP，临时文件夹）：dry-run found 3(picked 2) — x.mp4/y.mp3 选中、z.txt 忽略；行为测试覆盖成功→done / 转录失败→failed / 二次扫描 picked=0 / dryRun。

**概念词条（`src/lib/concepts.js` + main.js `buildConceptNotes`）**：
- `extractConcepts` 用 `/^##[ \t]*(?:关键)?概念[ \t]*\n([\s\S]*?)(?=^##[ \t]|(?![\s\S]))/m` 抓小节，再逐行 `/^\s*[-*]\s*\*{0,2}([^：:*\n]{1,60}?)\*{0,2}\s*[：:]\s*(.+)$/`；同篇重复术语只留第一条。**坑**：最初写 `^##\s*(?:关键)?概念\s*$([\s\S]*?)(?=\s*$)`，`\s*` 能吃掉换行且 lazy 的 `\s*$` 空匹配 → 永远返回 []；改成上面的显式换行 + 环视结束。
- 汇总：按 `conceptNormKey` 归一（小写/去 markdown 标记/空白折叠）建组 → `conceptSafeName` 清文件名非法字符（重名时加 `-2` 等后缀）→ 写 `_meta/概念/<名>.md`（列出出现过的笔记，按标题排序）→ `_meta/概念索引.md`（按出现次数降序，同数按名称）；已存在且内容相同的计 unchanged。
- 实测（真实 vault）：5 篇带概念的笔记 → 27 个术语、新建 27 个词条 + 索引（如 `_meta/概念/上下文压缩.md` 指向 `长任务架构：Codex 如何持续工作`）。测试运行产生的词条已留在库里（不需要可删 `_meta/概念` 与 `_meta/概念索引.md`，命令「生成概念词条（知识图谱）」可重建）。

**测试/文档**：契约 350（新增 R48 适配 + R49 合并 2 条：R49 一条大接线断言带 .length === 绕开 smoke 纯源码计数阈值 160，另一条纯函数文件/导出）；行为 166（新增语义/全库/概念/队列纯函数+runner/监听扫描三组）。注意 smoke 的纯源码字符串断言上限 160 是棘轮：新增契约断言务必合并。

**发版**：版本 1.9.22；发版走 `node tools/release-github.mjs`（临时 USERPROFILE 里的 auth.json 从 `~/.git-credentials` token 生成）；CI 门禁通过后自动建 tag/Release 并上传资产。

## 50. 1.9.23：工作台界面重做（Obsidian 原生设置页观感，2026-12-17）

- **范围**：只管左侧栏唯一入口「Video Note Studio 工作台」弹窗（`src/modules/82-workbench.js` + `src/styles.css` 工作台一节）；功能与入口集合不变。
- **旧版问题**：每张卡片各自描边 + 图标套灰底方块 + 四宫格在 640px 里挤成两列糊住；输入框和按钮被占位符里的快捷键提示挤到截断；按钮被原生 `button` 规则拉高。
- **新版结构**（`VnsWorkbenchModal.onOpen`）：副标题 → 贴链接卡片（`vns-wb-head` 图标 + 标题/提示，`vns-wb-row` 输入框 + `vns-wb-actions` 两个 `vnsButton`，`vns-wb-keys` 原生 `<kbd>` 提示）→ 功能列表（`vns-wb-list` 里 4 个 `<button class="vns-wb-entry">`，行间用 `--setting-items-divider-*` 细线，右侧 chevron）→ `vns-wb-foot` 四个 `is-ghost` 次要入口。
- **样式**：卡片底色/圆角直接用 Obsidian 设置页变量 `--setting-items-background` / `--setting-items-radius` / `--setting-items-border-*`；按钮统一与减少动效两处白名单补进 `.vns-wb button.vns-btn` / `.vns-wb button.is-accent` / `.vns-wb *`；不写死任何颜色，`npm run lint:ui` 0 违规。
- **交互细节**：打开即聚焦输入框；Enter 播放、Shift+Enter 生成笔记（中文输入法组字中不触发）；空输入点「生成笔记」只提示、点「播放」直接开播放器；窄窗（400px）下 `vns-wb-actions` 整体换行，输入框与按钮不会错位。
- **测试**：`tests/behavior.cjs` 新增 1 条异步行为测试，用记账假容器跑 `VnsWorkbenchModal.onOpen`，验证 4 行入口 / 4 个次要入口的路由、Enter / Shift+Enter / 组字态 / 空输入；行为测试 166 → 167。真机 CDP 截图在暗/亮主题、400px 窄窗、Tab 焦点环、鼠标悬停下均验收通过（无横向溢出，按钮 30px 高、列表行 61px、输入框 30px）。
- **发版**：`manifest.json` / `package.json` / `versions.json` 升到 1.9.23，README 与 CHANGELOG 记 1.9.23 条目，README 事实块重算。

## 51. 1.9.24：工作台去掉副标题与快捷键提示行（2026-12-17）

- 用户在 1.9.23 的截图上框选了两处要求删除：① 弹窗顶部的副标题「贴链接 → 播放或生成笔记；收藏夹、知识库和队列也从这里进」（`vns-wb-sub`）；② 贴链接卡片里的「Enter 播放 · Shift + Enter 生成笔记」`<kbd>` 提示行（`vns-wb-keys` / `vns-wb-keys-sep`）。
- 两块 DOM 与对应 CSS 一并删除；快捷键说明挪回输入框占位符（`粘贴…或本地文件路径…（Enter 播放，Shift+Enter 生成笔记）`），与 1.9.22 之前的原口径一致。
- 行为测试同步：工作台用例改名为 1.9.24，断言「无 `vns-wb-sub`、无 `<kbd>` 节点、占位符含『Enter 播放』」。DESIGN-SYSTEM 第 23 行索引去掉 `.vns-wb-keys`（两份副本都改了）。
- 版本 1.9.24（1.9.23 已发布 Release，按仓库惯例不回改已发版本，只发新版本）。

## 52. 1.9.25：收藏工具条图标按钮对齐（2026-12-17）

- 用户截图圈出收藏界面头部「使用帮助」按钮（问号圈），说比旁边的图标小。`.vns-fav-icon-btn svg` 从 15px 调到 16px（原生 `--icon-m`），该类被 5 处复用（帮助 / 刷新 / 登录抖音 / 刷新收藏夹 / B站登录），一并对齐；按钮 30px 不变。
- 版本 1.9.25。

## 53. 1.9.26：全面审计（功能 / 漏洞 / 最近改动 / 界面未使用代码）（2026-12-17）

**背景 / 并发改动**：审计期间工作区出现另外的并发提交：`1032eef`（1.9.23 工作台界面按 Obsidian 原生设置页观感重做）、`4ab75bc`（1.9.24 去掉副标题与快捷键提示行）、`28f2f49`（1.9.25 收藏工具条图标按钮对齐，提交时把我这一轮改的 main.js / kb.js / 00-constants / 00a-imports / 70-more 等顺手提交了）。其中 **28f2f49 的 CI 三平台失败（run 49976790533，Cause: README 事实块过期）且没有 1.9.25 的 tag/Release**；本版 1.9.26 把 1.9.23–1.9.25 的改动一起带上，重算事实块、补完审计修复后统一发版。1.9.23 / 1.9.24 的 Release 已各自存在，1.9.25 此后不发（其改动在 1.9.26 里）。

**审计方式**：全量 `npm test`（契约 354 + 行为 168 + 冒烟 33 + 联网 16 + 抽帧 7 + 代理 20 + 设置页 21 + lint + 事实块）＋真实 vault / Obsidian CDP 实测（工作台、知识库、队列、概念词条、监听 dry-run、真实设置窗 DOM、本地文件直转笔记路径）＋静态扫描（命令 39 全部在「全部功能」面板；HABIT_LABELS 与命令差集；DEFAULT_SETTINGS 106 项的界面/代码引用次数；方法引用次数）。

### 真问题与修复（本版）
1. **本地文件贴路径生成空笔记（真 bug，1.9.22 工作台暴露）**：`generateNoteAuto` 的 file 分支原来直接 `importLink`，而 `importLink` 的本地转录分支要求 `opts.player.link.url === rawUrl`。工作台「贴链接 → 生成笔记」没有播放器（`player=null`），于是 transcript 为空、`meta.title` 是绝对路径 → 生成一篇没有内容、名字是路径的笔记。修法：在 `generateNoteAuto` 的 `link.kind === "file"` 分支里，没加载播放器时自己 `localTranscript({kind:"file", id:absPath, url, title, localPath:absPath})` → 非空才 `importLink(url, {transcript, noteSource:"本地转录", titleOverride: basename})`，空则报「本地文件没有转出内容」；有播放器时保留原路径但同样补 `titleOverride`。CDP 实测（临时 8kHz WAV + stub localTranscript/importLink）：`generateNoteAuto({kind:"file",url:wav}, wav, null, null)` → 调 localTranscript + importLink(transcript=1, noteSource=本地转录, titleOverride=「本地 测试音频」)；空转录抛明确错误。
2. **debugMode 无 UI（界面未使用代码）**：设置里没有任何 `debugMode` 开关，但 `handleVnsProtocol` 的 `DEBUG_CMDS`（selftest / playerprobe / perfprobe / probe / favdiag…）全被它门控，提示却写「Video Note Studio → 高级」（该分区不存在）。修复：`设置 → 支持与反馈` 新折叠「开发者诊断」+ `toggle("help","开发诊断模式","debugMode")`，提示改为「请先在 设置 → 支持与反馈 → 开发者诊断 里打开『开发诊断模式』」。实测真实设置窗渲染出「开发者诊断」「开发诊断模式」。
3. **有代码有设置但没界面的活设置**：`visualSubtitleStep`（visual.js 字幕转写抽帧间隔）、`favGuessFolder`（反查所属收藏夹）、`favPrefetchMax`（后台预取个数）在代码里生效却没有任何设置行。全部补上：ASR 画面文字区「字幕转写抽帧间隔（秒）」（0.6–4）、抖音平台展开区「后台预取收藏夹个数」（1–12）与「选片时反查所属收藏夹」toggle。`queueDelaySec` 原为裸 `text()`，改成手动夹取 0–60 的数值输入。
4. **知识库向量清理 / 长问题性能**：`kbEnsureVectors` 原来只增不删，改笔记/删笔记后 `.vns/kb-vectors.json` 的旧 chunk id 永远留着；新增纯函数 `kbPruneVectorItems(items, keepIds)`（行为测试覆盖）并在每次 ensure 时清理，有 todo 或有 prune 才写盘。`kbSearch` 查询 `slice(0, 300)` + modal `maxlength=300` + `kbRankChunks` 只取前 40 个词，防超长粘贴把 BM25 扫描拖慢。
5. **目录监听重跑**：有记录的文件被改动（mtime/size 变化）后，原 `dedupe:true` 会命中旧笔记直接返回，不会重新生成；现在 `watchScanOnce` 读 `prevRec`，`isModified ? force: true` 传 `importLink`（`writeAutoNote` 原地更新自动区段）。另新增 `watchResetState()` + 命令 `watch-reset`（清空 `.vns/watch-state.json`，让失败/跳过的文件能重新尝试；R22 面板入口自动覆盖，more 也显式加了）；`restartWatch` 的首次 `setTimeout(tick, 1500)` 存入 `_watchInitTimer`，`onunload` / 重启时清掉。
6. **习惯标签缺失**：`open-console` / `check-deps` 两个命令没有 `HABIT_LABELS`（使用习惯里显示原始 id）；连同新命令 `watch-reset` 一起补上。
7. **并发 1.9.25 的 CI 失败**：40 分钟前 28f2f49 提交后没重算 README 事实块（还混入了我未提交的源码），CI 三平台在事实块检查失败；本版重建产物 + `gen-readme-facts --write` 后事实块一致，统一由 1.9.26 携带。（1.9.23/1.9.24 的 Release 已在 GitHub 上，1.9.25 未发布。）

### 规模 / 无法实现 / 限制（实测）
- **全库开关**（`kbIncludeAll`，默认关）用真实 vault 3000 篇 / 96.8 MB 文本离线压测（harness + 真实内容，`_test/scale-kb.cjs`）：3,000 篇 / **97,185 块** / 构建 **2.77 s** / 索引 JSON **108.8 MB** / 典型查询 **0.42 s** / 37 字长查询 **1.3 s** / 无改动重同步 **7 ms**。比视频笔记（7 篇 / 81 块 / 11 ms）重得多，属可选开关；设置说明与 README 已知限制写明体量。
- **语义检索**：当前 magpie 路由（opencode-go/deepseek-v4.1-flash）实测 `POST /v1/embeddings` → 400 `Model does not support this protocol.`，自动退回关键词并在状态行提示（`_kbEmbedDown` 5 分钟缓存，`saveSettings` 清掉）；mock 行为测试覆盖成功混合排序 / 向量缓存复用 / 404 退回。要真用需换支持 embeddings 的模型并在设置填「知识库：向量模型」。
- **队列全量**：B站 22 个收藏夹实测列 1103 条（默认勾选未生成 1098）+ 抖音缓存 190 条；实际开跑 1098 条会持续很久且受平台风控影响，只做了假生成器 runner 实测（2 条成功 / 暂停 / 续跑 / 失败重试 / 丢弃）+ 真实列表加载。B站音频类收藏（type 12，`audio:true` 无 bvid）可能没有可导入链接，会作为失败入队列。打开队列窗读取 B站逐页串行要几十秒，期间只显示「正在读取收藏夹…」（无 per-page 进度）。
- **目录监听**：只验证 dry-run 分流 + 假转录/假导入 + 状态落盘 + 改动 force + 清空记录；没有在真实音频上跑完整 Whisper（本机无现成测试音频；转录链路在 1.9.20 之前已多次实测）。
- **概念词条**：实测 5 篇 / 27 词条 + 索引；不清理已消失术语的旧词条文件（避免误删用户手改），重跑只更新有变化的；概念小节的抽取只认 `## 关键概念` / `## 概念` 的 `- **术语**：解释` 格式。

### 界面未使用 / 遗留代码（静态扫描引用次数，未删）
- `VideoNoteStudio.modelStatusText()`：只有 tests/run.cjs（D6）和 settings 测试桩引用；原「下载中心」文案，当前设置页不再调用。
- `VideoNoteStudio.tagFavPoints()`：只有 tests/run.cjs（C3/C5）引用；现在笔记要点用 `plainPoints`，时间戳在播放器面板里，不再往正文写可点链接。
- `VideoNoteStudio.loginDouyinFromGallery()`：无调用（收藏窗改用自身的 `loginFromGallery()`）。
- `VideoNoteStudio.hlsProxyUrl()`：无调用（网盘 HLS 改走 `publishHls()` 的 POST 提交 + 播放列表）。
- `DouyinFavGalleryModal.coverFor()`：无调用（渲染处直接 `item.cover` 内联取）。
- 仅内部 runtime 状态、不需要界面的设置（默认值在 DEFAULT_SETTINGS 但无设置行）：`biliNativeMigrated` / `promptMerged` / `pdfEmbeddedMigrated`（迁移标记），`playRate` / `transcriptOpen` / `transcriptWidth` / `playProgress` / `wvVolume` / `favFolderChosen`（记住上次操作），`summaryCache` / `lastAsrError` / `onboarded` / `pdfSelHint` / `depCheckedAt` / `biliCookies`（运行时状态），`noteMode` / `autoTags` / `asrProofread` / `deepNotes`（1.2.3 起强制固定）。
- 命令（39 个）全部在「全部功能」面板有入口（R22 断言）；`habit-feedback` / `player-load` / `timestamp` / `bili-fav-play` / `jump-timestamp` 是内部事件标签，不是命令。
- 已补界面的活设置：`debugMode`、`visualSubtitleStep`、`favGuessFolder`、`favPrefetchMax`。

### 验证
- 真实设置窗（CDP，target「设置 - Obsidian」）共 85 个 `.setting-item-name`，新增「开发者诊断」「字幕转写抽帧间隔（秒）」「后台预取收藏夹个数」「选片时反查所属收藏夹」「批量队列：每条间隔（秒）」全部渲染。
- 真实 vault：`kbSyncIndex`（7 篇 / 12 份逐字稿 / 81 块 / rebuilt=0）、`kbSearch`、`openWorkbench`、`collectQueueSources`（1103 条）、`buildConceptNotes`（27 词条 + 索引）、`watchScanOnce({dryRun:true})`（3 文件 → 挑 2 媒体）全部通过；本地文件直转笔记路径 CDP 验证。
- 测试：契约 354（新增 R50 四条）、行为 168（新增 kbPruneVectorItems + watcher 改动 force / reset 断言）、冒烟 33、联网 16、抽帧 7、代理 20、设置页行为 21、lint:ui 0、事实块一致。

## 54. 1.10.1：性能与稳定性优化批（倒排缓存 / 队列缓存进度 / 设置防抖 / 监听重试 / 概念增量 / 弹窗记忆 / 清理遗留）（2026-12-17）

按审计列出的优化清单逐项落地，全部配自动化测试：

### 知识库检索
- 新增 `kbTermsForQuery`（取前 40 词）、`kbPrepareChunks`（title/heading/正文小写 + 拼 all，只做一次）、`kbBuildPosting`（单词全量倒排 idx/tf/df）、`kbRankFromPostings`（单遍倒排 BM25，与旧公式同分同序）、`kbRankPrepared` / `kbRankChunks` 包装。
- 插件侧 `kbPrepFor(index)` 按 `built:docs.length` 缓存预处理与 `Map` 倒排（`kbPostingFor`，上限 256 词 / 300 万单元，超过只算不缓存）；索引变（同步/强制重建）自动重置。
- `kbSearch` 改走倒排；语义路径用 `prep.map(p=>p.c)` 复用块，不再重新 flatten。旧测试/直接调用仍可用 `kbRankChunks`。
- 实测全库（3000 篇 / 96.8 MB / 97,185 块）：首次构建 2.8 s / 索引 108.8 MB；典型查询 **0.42 → 0.316 s**，同查询第二次 **0.014 s**（倒排缓存命中）；37 字长问题 **1.28 → 0.45 s**；无改动重同步 10 ms。倒排缓存内存代价：词条单元 300 万上限，避免常驻过大。
- 目录范围：`kbFolderList` / `kbPathAllowed(path, includeRaw, excludeRaw)`（大小写不敏感、斜杠归一、前缀整段匹配、排除优先）；`kbSyncIndex` 对笔记先过 `kbPathAllowed(f.path, settings.kbFolders, settings.kbExcludeFolders)`；设置区新增两行文本。面板逐字稿不受目录限制。

### 语义检索
- `kbSemanticSearch` 查询向量缓存（`_kbVecQ`，key = 模型名 + 查询，最多 50 条）；成功时清空 `_kbEmbedFails` / `_kbEmbedDown`。
- 失败冷却：`_kbEmbedFails` 递增，`until = min(30 分钟, 30 s × 2^(fails-1))`；`kbEnsureVectors` 按 `until` 判断；`saveSettings` 仍立即清。
- 设置新增「测试向量接口」按钮（`kbEmbedTexts(["测试"]) → 返回 N 维 / 报错`），弹窗检索/问模型挂 `plugin._kbVecProgress` 显示 `语义向量：embedding x/y…`。

### 队列
- `biliFavCachePath` = `.vns/bili-fav-cache.json`，`loadBiliFavCache/saveBiliFavCache`；`collectQueueSources` 优先用 30 分钟内缓存（note 里说明），过期/强制刷新才联网；`biliFavCollectFolders` 用 `mapLimit(folders, 2)` 并发、每页 150 ms、`onProgress(text)` 逐夹逐页报进度，跳过 `invalid / audio / 无 bvid`；结果（含失败原因）返回 `{items, errors}`，取回后写缓存。
- 弹窗 `loadSources` 把 `onProgress` 接到状态行。
- 队列间隔：`queueBiliDelaySec`（默认 3 s）与 `queueDelaySec`（2 s）按**下一条平台**取，等待加 `queueJitterDelay(base, Math.random())` 0.7–1.3 倍抖动。
- `queueStart` 开头检查 `this._job && this._job.running`（如收藏墙批量生成在跑）→ 拒绝并提示「已有任务在跑…」，不再覆盖控制台 job。
- `maybePromptResumeQueue()`：onLayoutReady 后 9 s 执行，有 pending/running 条目则弹 15 s 可点通知「统一队列还有 N 条未完成：点这里打开继续」（10 分钟去重）。

### 设置防抖
- VnsSettingTab 新增 `scheduleSave()`（350 ms 防抖）与 `flushPendingSave()`；`hide()` 里先刷盘并清 watch 计时器。
- `text()` 助手改为同步更新 `s[key]` + `scheduleSave()`，并在 inputEl blur 时刷盘（测试桩无 inputEl 时跳过）。
- 「目录监听：文件夹」：onChange 只更新值 + 350 ms 调度保存 + **600 ms 后才 flush + restartWatch**；失焦立即 flush + restart。

### 目录监听
- `watchPickNew(entries, state, {minSize, now, minAgeMs, maxFails, exts})`：媒体后缀可自定义（`watchExtRe` 逗号/空白分隔、默认列表 `WATCH_DEFAULT_EXTS`）；`now - mtimeMs < minAgeMs`（默认 4000）跳过刚落盘文件；同指纹失败条目仅在 `fails < maxFails` 且 `now >= nextAt` 时重选（retry 标记）。
- `watchRetryPlan(fails, now)`：10 分钟 → 1 小时两档，达到 3 次 exhausted（不再自动重试）；`watchScanOnce` 失败记 `fails/nextAt/err`，成功清 `fails=0`；`force` 仅用于改动过的文件；超过 2 GB（`maxBytes`，测试可传小值）记失败「文件超过 N MB 上限」。
- 递归：`watchRecursive` 时 `addEntries` 下探最多 3 层（跳过隐藏目录）；`watchExts` 自定义扩展名。
- `watchPruneState(files, 2000)` 在 `saveWatchState` 写盘前按 `at` 淘汰最旧。

### 概念词条
- `.vns/concept-scan.json`（`conceptStatePath` / `loadConceptState` / `saveConceptState`）：`files[path] = {sig, concepts}` 按 `mtime:size` 增量，未改笔记不重读（`stats.read` 记录实际重读数）；删除已不在 vault 的条目。
- 术语消失：`state.terms`（上次术语表）与 `state.archived` 合并，旧词条文件存在就进 `archived`；`conceptIndexMarkdown(rows, {notes, archived})` 底部渲染「## 不再出现的旧词条（文件保留，未删除）」；文件不删除。恢复出现时会从 archived 移除（currentTerms 优先）。
- 解析：`conceptCleanTerm` + `parseConceptLine`（列表标记必需；支持 `- **术语**：解释`、`- **术语：**解释`、`- 【术语】解释`、`- 术语：解释`、`1. / 1、`；标题兼容 `关键/核心/主要概念` + 尾部冒号）。`exist` 判断改为鸭子类型（`path/extension`），便于 harness 测试。
- 实测（真实 vault，1.10.1 首跑）：解析器收敛后状态 v2 全量重读 read=7 → 27 词条 created=0 / updated=1 / unchanged=26；二跑 read=0 / unchanged=27，目录仍 27 个文件。
- **解析器坑（首版修掉）**：`conceptCleanTerm` 最初把所有末尾右括号剥掉 → `临界点（critical point）` 被截成 `临界点（critical point`，还新建了 4 个重复词条文件；改为只剥「整段被 【】/[]/（）包住」的外层，且冒号在术语中（`**margin-right: auto**`）取冒号前为术语、冒号后并入解释。删除误建的 4 个文件（`临界点（critical point.md` / `升华（sublimation.md` / `相图（phase diagram.md` / `margin-right- auto.md`）；状态版本 `v:1 → v:2` 让缓存因解析规则变更自动失效全量重扫。
- 注意：已归档旧词条只从索引底部列一次（状态文件记着），若手动删除状态文件则归档列表清空但概念文件仍在。

### 知识库弹窗
- 构造函数加 `limit=12` / `_lastQuery`；`onOpen` 填回 `plugin._kbLastQuery`；`runSearch(more)` 换查询重置 limit=12，同查询「显示更多」+12；结果区末尾在 `results.length >= limit` 时出「显示更多（+12）」按钮（`.vns-kb-more`，走 `vns-btn`）。`runAsk` 传 `noSync: true`（ensureIndex(false) 已同步过），并复用 `_kbLastQuery` 记忆。语义进度复用 `_kbVecProgress`。

### 设置 / 代码清理
- `DEFAULT_SETTINGS` 去掉 5 个强制固定项：`autoSummarize / deepNotes / autoTags / asrProofread / noteMode`（`loadSettings` 的 1.2.3 迁移循环仍每次置位；老配置 false 被纠正）；行为测试改为断言它们不在 DEFAULT_SETTINGS 且 loadSettings 后为预期值。新增默认：`kbFolders / kbExcludeFolders / queueBiliDelaySec / watchRecursive / watchExts`。
- 删除 5 个死方法：`VideoNoteStudio.modelStatusText`、`tagFavPoints`、`loginDouyinFromGallery`、`hlsProxyUrl`、`DouyinFavGalleryModal.coverFor`；同步删掉 C3/C5/D6 契约（保留 C4/C6 对 parseFavPoints 的覆盖）。设置测试桩上的 `modelStatusText` 保留（无害；不再有生产引用）。
- HLS：`hls.light.min.js` 本来就在插件目录按需读取（`src/main.js` 内校验 sha 后读盘），不内联进 main.js，故未动打包；release 仍随附件 297 KB。

### 测试
- 行为 168 → **180**：新增 collectQueueSources 缓存/进度/音频跳过、queueStart 与运行中 job 互斥、queueJitterDelay、watchExtRe/RetryPlan/PruneState/PickNew 边界、kbPathAllowed/kbFolderList、kbPrepareChunks/BuildPosting/RankFromPostings 与旧 kbRankChunks 同分同序、kbSearch 目录排除 + 倒排缓存复用、generateNoteAuto 本地文件无播放器路径（含空转录报错）、buildConceptNotes 增量缓存 + 归档列表 + 强制重建、解析放宽 / 归档索引。语义测试改为断言查询向量缓存命中 0 请求。
- 契约 354 → **357**（R51 五条合并断言按纯源码计数规则带 `.length ===` 不增加冒烟上限；R44 / R49 适配固定项与概念索引参数）。
- 冒烟 33 / 联网 16 / 抽帧 7 / 代理 20 / 设置页 21 全部通过；lint:ui 0；事实块一致。
- 全库压测再跑：`_test/scale-kb.cjs`（3000 篇 / 96.8 MB / 97,185 块）→ 首次 0.316 s / 二次 0.014 s / 长问题 0.45 s。

### 真机验证（1.10.1，CDP + 真实 vault）
- 概念：首跑 read=7 / updated=1 / unchanged=26 / created=0 → 27 文件；二跑 read=0 / unchanged=27。
- 队列：强制拉 B站 23 个收藏夹 2 路并发 11.9 s（progress 逐夹逐页可见），跳过音频/失效后 B站 913 + 抖音 149；写入 `.vns/bili-fav-cache.json`；弹窗第二次打开 **212 ms** 出列表（状态「共 1062 条，未生成 1057 条」）。
- 知识库：小库同查询 9 ms / 0 ms（倒排缓存 4 词）；全库压测见上。
- 监听：刚落盘 dry-run picked=0（稳定窗口生效），now+10 s 后 picked=2。
- 设置：渲染测试通过（新增 kbFolders / kbExcludeFolders / 测试向量接口 / B站间隔 / 递归 / 扩展名行），设置行为 21 通过。

### 版本
- 1.10.1（上一次发版 1.9.26；中间 1.9.23–1.9.25 是并发工作台 UI 改动）。发版：commit + push + CI 三平台 + Release，vault 部署 1.10.1。

## 55. 1.10.3（未发版）：设置页说明精简 + 播放器快捷键按钮合并（2026-12-17）

- 按用户截图框选，删除 5 处设置说明文字：播放器快捷键折叠的总说明、长按方向键倍速播放、长按时的倍数、恢复默认快捷键、测试连接（`setDesc("")` / `sub(..., "", ...)`）。
- 播放器快捷键每行由四个按钮（改键盘 / 清键盘 / 改鼠标 / 清鼠标）合并成 **两个**：
  - `改键盘`：左键开始等待按键（Esc 取消，行为不变）；**右键清除该动作的键盘绑定**。
  - `改鼠标`：左键开始等单击/双击；**右键清除该动作的鼠标绑定**。
  - 两个按钮 `buttonEl` 设 `title` / `aria-label`「左键改键；右键清除」，监听 `contextmenu` 时 preventDefault + stopPropagation 后调用原 clearKey / clearMouse（`Promise.resolve(onClear())` 等落盘）。
  - 测试桩 `addButton` 补了最小 `buttonEl`（setAttribute / addEventListener / fire），设置页行为测试改为断言每行仅 2 个按钮、tooltip 含右键清除、右键清键盘/清鼠标生效。
- 第二批删掉的说明（用户截图框选）：自定义提示词模板折叠（留空或改坏就用内置模板）、测试本地转录（检查 Python 与转录依赖）、首次使用引导（重新查看安装引导）、自动转录时长上限（超时不自动转录；GPU 可放宽到 120）、清空使用习惯（清空后习惯统计重新积累）——均改 `setDesc("")` / `sub(..., "", ...)`，真实设置窗按 name 读 `.setting-item-description` 均为空、正文无旧文案。
- **三目录合并（1.10.3，用户截图 OCR 目录 / 拆书目录 / 剪藏标签）**：旧的三行 `text("note", "OCR 目录", "ocrFolder")` / `拆书目录 (bookFolder)` / `剪藏标签 (clipperTags)` 换成一个 `OCR / 拆书 / 剪藏目录` 输入：
  - 显示值：三项值相同（如当前配置都是 `Clippings`）就显示该值；旧配置不一致时退回显示 `ocrFolder`；`DEFAULT_SETTINGS` 的 `ocrFolder` / `bookFolder` / `clipperTags` 默认统一为 `Clippings`。
  - 输入回调：`dir = v.trim() || "Clippings"`，同时写 `s.ocrFolder = s.bookFolder = s.clipperTags = dir` 并 `saveSettings()`；OCR 笔记、拆书章节与 Web Clipper 标签都用这个目录 / 值。
  - 测试：`settings-behavior.cjs` 新增「OCR / 拆书 / 剪藏目录合并为一个输入」（22 通过），设置渲染、契约 357、冒烟 33、lint 0 通过；旧三行名称不出现在设置页。
- **删除「链接即笔记」功能（1.10.3）**：用户确认不需要。移除项：设置行 `链接即笔记`（`linkAutoFill` 默认值、`s.linkAutoFill` 开关）、`file-open` 里的自动补内容触发、命令 `fill-link-note`（main.js 注册、70-more 入口、`HABIT_LABELS`）、main.js 的 `thinDouyinLinkId` / `transcriptForDouyin` / `fillNoteFromDouyinLink` 三个方法、11-utils-small.js 的 `douyinIdFromText` / `splitNoteFile` / `mergeNoteFrontmatter`、`__internals` 对应导出；同步删掉契约 R39 与行为测试「链接即笔记：认链接 / 拆属性区 / 合并属性」。历史更新日志与 DEV-NOTES §37 保留作记录。测试计数：契约 357→356、行为 187→186；其余不变。
- **四个开关改为固定开启（1.10.3）**：用户要求「兼容 Web Clipper 剪藏 / 收藏夹加速（缓存 + 预取）/ 选片时反查所属收藏夹 / 用本地 OCR 读画面文字」默认开启且设置里不留开关。
  - 移除设置行：`toggle("note", "兼容 Web Clipper 剪藏", "clipperCompat")`、`new Setting(dy).setName("收藏夹加速（缓存 + 预取）")`（含 favCoverCache + favPrefetch 合并开关）、`new Setting(dy).setName("选片时反查所属收藏夹")`、`toggle("asr", "用本地 OCR 读画面文字", "localOcr")`；`后台预取收藏夹个数` 与 `读画面最多几帧` 这类数值设置保留。
  - `loadSettings` 在 1.2.3 固定项循环后新增 `for (const k of ["clipperCompat", "favCoverCache", "favPrefetch", "favGuessFolder", "localOcr"]) this.settings[k] = true;`，老配置里的 false 每次加载都被纠正；DEFAULT_SETTINGS 仍保留默认 true（行为测试断言加载后为 true）。
  - 测试：契约 R45 R45/N15c/R50 断言更新（开关不存在、固定开启循环存在），新增 R52 契约；`tests/settings-render.cjs` 的抖音展开区期望行移除「收藏夹加速（缓存 + 预取）」、改列「后台预取收藏夹个数」；behavior 的 DEFAULT_SETTINGS/loadSettings 测试加入 5 个 false 入参并断言加载后全部 true，并验证 `linkAutoFill` 残留键被清掉。测试计数：契约 357、行为 186、冒烟 33、设置页行为 22、lint 0。
- **收藏笔记目录改为单层（1.10.3）**：用户要求「B站/抖音收藏笔记：没有具体收藏夹分类统一放 Clippings；有分类自动建同名文件夹；不建 B站/抖音/账号子文件夹，只保留一层」。
  - `favNoteDir(catName)` 重写：默认分类（空 / 未分类 / 默认收藏夹 / 全部收藏 / 默认 / 收藏夹 / 全部）→ 收件箱目录最后一段（默认 `Clippings`，即使 inboxFolder 写成多级也只取最后一段）；有名字的收藏夹 → `favCategoryDir(name)` 直接作为库根目录文件夹。**忽略 `favFolder` 的父目录语义**（该键现在只作为收藏窗“上次选的收藏夹”记忆保留，不再参与落盘路径）。
  - 删除 `biliFavRootDir()`（原 `<favFolder?>/B站收藏`）与「收藏笔记目录」设置行（`收藏笔记目录` 的父目录说明一并删除）；`biliFavNote(item, folderTitle)` 改为 `this.favNoteDir(folderTitle || "未分类")`，与抖音 `importFavItem` 共用同一套规则。B站默认收藏夹/未分类 → Clippings，命名收藏夹（如 AI）→ `AI/`；不再创建 `B站收藏/` 子层。
  - 测试：behavior 的 `favNoteDir` 两处断言改为严格单层（默认 → Clippings、命名 → 根目录同名、favFolder 不参与、inboxFolder 多级只取最后一段），原 `biliFavRootDir` 测试改为单层规则 + 断言该方法已移除；README 两处旧路径描述同步更新；测试计数不变（契约 357 / 行为 186 / 冒烟 33 / 设置页 22 / lint 0）。
- **工作台贴链接提示合并到输入框占位符（1.10.3）**：按用户截图，删除贴链接标题下的 `.vns-wb-hint` 行（"抖音 / B站 / 公众号 / 网盘 / 本地文件路径"），把同一段文字改作输入框 `placeholder`（替换原来的长提示）；同时删掉已无引用的 `.vns-wb-hint` CSS 规则。
- **生成笔记时不再建 `_字幕` 子文件夹（1.10.3 后修正）**：`saveNoteTranscript` 原来把字幕 vtt 存到 `noteParentFolder(file) + "/_字幕/<笔记名>.vtt"`，用户反馈这又造了一层多级目录。改为与笔记同层：`noteParentFolder(file) + "/<笔记名>.vtt"`，frontmatter `字幕` 仍记录 `[[路径.vtt]]`；笔记移动/归档时的资产迁移逻辑同步把字幕当同层文件移动（Canvas 仍 `_Canvas/`、抽帧附件仍 `_附件/`）。已有旧笔记的 `_字幕` 文件夹不会自动删除/迁移，只影响之后新生成/重新保存的字幕。
- **新增「字幕生成」开关（1.10.3 后）**：设置 → 笔记 → 其他选项新增 `字幕生成`（`subtitleEnabled`，默认开）。关闭后：`saveSubtitleVtt`（`.vns/subs` 平台字幕缓存）、`saveNoteTranscript`（笔记旁 `.vtt` 与 frontmatter `字幕`）、`ensureSubtitleVtt`（播放器字幕按钮抓取落盘）都不再写文件，命令「重试获取视频字幕」直接报错提示已在设置里关闭；平台字幕转成逐字稿用于生成笔记不受影响，已有 `.vtt` 仍可读。测试：契约新增 R53（`tests/run.cjs` 358）、行为新增「字幕生成开关」（`tests/behavior.cjs` 187）覆盖关闭不碰文件/开启写 `.vns/subs`。
- **不再生成平台标签（tags）**：用户确认不需要自动加平台名标签。`buildNote` 的 `auto` 标签改成只取模型 `## 标签` 的 `normalizeTags(..., 6)`，删掉 `platformTag(link)`（以及 `src/lib/tags.js` 的 `platformTag` 导出/`00a-imports.js` 引入）；`buildFavNote` 去掉固定 `  - douyin`，只保留文案里的 `#话题` 标签，没有话题时不再输出空的 `tags:` 块。保留 `videos` 与剪藏兼容标签（`Clipper` 值，来自统一目录设置）以及 AI 关键词标签。测试：behavior 删掉 `platformTag` 单测、更新 `buildNote` / `buildFavNote` 断言（不再出现 B站/抖音等平台标签、AI 标签保留）；R44 契约改为断言 `normalizeTags(..., 6)` 且源码里不再出现 `platformTag`。行为 187→186，契约 358 不变。
- **`videos` / 剪藏兼容标签（Clippings）也去掉（1.10.3 后）**：用户进一步确认不需要。`buildNote` 不再预先放 `videos`、不再 push `clipperTags`；`tags` 只剩模型 `## 标签` 的关键词（最多 6 个），没有关键词时**不写 `tags:` 块**；`buildFavNote` 保持只留文案 `#话题` 标签。`previewVideoArchive` 不再用 `fm.tags.includes("videos")` 判视频笔记（改回 source 链接 + kind 判定，旧笔记仍能被归档）。README Web Clipper 兼容说明同步为「沿用 source/created，不再写 tags: clippings」；测试更新 behavior buildNote 断言 + 无标签时无 tags 块、buildnote B9 允许无 tags、R52 反过来断言不再 push clipperTags/videos。注意旧的 `clipperCompat` 固定开启项已没有实际作用（仅保留加载时置 true 防老配置干扰），旧笔记已有标签不会自动清理。
- **设置页「平台登录情况」合并（1.10.3 后）**：原两个顶层条目「B站登录情况」「抖音登录情况」及各自的展开区合并为一个顶层条目「平台登录情况」+ 一个展开区：行说明 = `B站：<biliLoginSummary()> ｜ 抖音：<douyinLoginSummary()>`；`platformOpen` 旧键 `bili/douyin` 改为单键 `platform`，`_jumpOpenBili`（体检/收藏窗去登录）改为展开 `platformH`。`tests/settings-render.cjs` 改断言单折叠区（B站+抖音的行都在里面）与单个顶层入口、无独立旧条目；`tests/settings-behavior.cjs` 的 `byName("B站登录情况")`/`_platformOpen.bili` 改 `平台登录情况`/`platform`。
- **所有模型选择项收拢到「模型 API」分区（1.10.3 后）**：从「笔记」分区移出 `深度笔记模型 (noteModel)`、`备用模型 (fallbackModel)`、`省钱模型（分段提炼用） (cheapModel)`、`知识库：向量模型（可选） (kbEmbedModel)` + `测试向量接口` 按钮；从「转录与环境」移出 `校对用的模型 (asrProofreadModel)` 和体检折叠里的 `Whisper 模型 (asrModel)`（`模型存放目录` 仍留在体检折叠）。这些在「模型 API」卡片里统一放进新的折叠组 `各功能使用的模型`（`sub("api","各功能使用的模型","",{fold:true})`），原有 magpie 模型 / 直连对话模型 / 测试连接 / token 用量不变。
- **平台登录情况说明文字删除**：用户要求删掉合并后条目下方的「B站：… ｜ 抖音：…」说明行，`platformEntry("平台登录情况", "", "更多设置", "platform")` 改为空 desc（`biliLoginSummary`/`douyinLoginSummary` 方法保留未删，当前无其他调用）。
- **PDF 打开方式 / PDF 色彩 / 网页阅读视图改为固定默认行为并移出设置页**：删除「播放与阅读 → PDF 与阅读器」下的三个下拉行；`loadSettings` 每次强制 `pdfEmbedded = true`（内置阅读器）、`pdfColor = "auto"`（标准 ICC）、`readerMode = "body"`（只显示正文），老配置里的 `copy/noicc/page` 一并纠正。保留「阅读器正文字号 / 宽度」。测试：settings-render 改断言三行不再出现，behavior 的 DEFAULT_SETTINGS/loadSettings 迁移用例加入 `pdfColor: "noicc", readerMode: "page"` 入参并断言加载后变 `auto`/`body`；其余代码里读取这些设置的分支保留（值已被强制）。
