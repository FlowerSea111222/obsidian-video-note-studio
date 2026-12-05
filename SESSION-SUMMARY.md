> 历史归档：本文件记录 0.9.9–0.9.42 的开发过程，当前版本 1.0.1，最新变更见 CHANGELOG.md。

# 会话总结 · Video Note Studio（2026-11-28 → 2026-12-01）

> 这是一份**开发会话记录**，不是插件对外的 README。产品说明见 [README.md](README.md)。
> 本会话从「把 Video Note Studio 更新到 GitHub 和 Obsidian 插件市场」开始，连续交付了 **0.9.9 → 0.9.35 共 27 个版本**，全部已发布到 GitHub，插件市场按 tag 自动跟进。

---

## 一句话结果

一个单文件 Obsidian 插件，从一个「能贴链接转笔记」的工具，做成了**三类入口共用同一个原生播放器 + 沉浸阅读 + 本地文件（音视频/文档/PDF）+ 本地 Whisper 转录 + AI 深度笔记**的完整流水线；同时补上了**构建链、117 项离线测试、发布脚本**三件工程基础设施。

| 指标 | 会话开始 | 现在 |
| --- | --- | --- |
| 版本 | 0.9.9 | **0.9.36**（发布于 2026-12-01） |
| 源码 | 单文件 `main.js`（无构建） | `src/main.js`（可读）+ `main.js`（esbuild 压缩产物） |
| 分发文件体积 | 约 466 KB | **2.91 MB**（其中 2.6 MB 是内嵌 pdf.js，压缩后实际代码 ~320 KB） |
| 离线单测 | 0 | **117 项**（`npm test`） |
| 自动化 | 手改 + 手发 | `npm run build` → `npm test` → `node deploy.mjs` → 发布脚本 |

---

## 版本时间线（本会话交付）

| 版本 | 主题 |
| --- | --- |
| 0.9.9 | 抖音直链原生播放（秒开）+ 收藏按分类同步 + 抖音收藏笔记改版 |
| 0.9.10–0.9.11 | 笔记格式对齐 B 站：`source` 属性、去掉元信息行、打开即分屏、按收藏夹落盘；标题去作者 |
| 0.9.12–0.9.13 | 收藏夹改走抖音真实接口（`collects/list` + `collects/video/list`）；修复「串夹」 |
| 0.9.14 | 收藏夹缓存 + 后台预取（首次打开 30–60s → 十几秒，二次秒开） |
| 0.9.15 | 6/16 条 bug：签名接口被风控换成 HTML 壳 → tap 兜底 + 诚实分页 |
| 0.9.16 | 封面本地缓存、缓存目录可配、直连失败短路 |
| 0.9.17 | 串夹回归：写入端世代号 + 缓存 v5（0.9.13 只挡了读取端） |
| 0.9.18 | 抖音接口「精简参数直连」（免 30 秒签名器等待，失败自动回退） |
| 0.9.19 | 修复原生播放器不加载概要面板 |
| 0.9.20 | GPU 转录 + large-v3、热词表、转录后模型校对、深度笔记六节（概要/章节/要点/概念/金句/行动） |
| 0.9.21 | 正文去时间戳：时间戳集中到播放器面板（新增「章节」组） |
| 0.9.22 | 设置里一键装依赖 / 下载语音模型 / 自动定位 yt-dlp / 测试模型连接 |
| 0.9.23 | **引入构建期压缩**（469 KB → 300 KB）+ 删 8 处死代码 + `parseVtt` 提速 + 选片搜索防抖 |
| 0.9.24 | 抖音分享链接识别（`?modal_id=` 等形态）→ 统一走原生播放器 |
| 0.9.25 | **三类入口统一播放器**；B站 直链两个根因修复（`dash` 取错、CDN 需 Referer → 本机媒体代理） |
| 0.9.26 | 播放器控制条重做：竖向音量条、控制条自动隐藏、播放脉冲反馈 |
| 0.9.27 | 公众号阅读模式（整页原文 + 底部三键） |
| 0.9.28 | 底部三键统一靠左 |
| 0.9.29 | 阅读模式扩展到普通网页（网盘暂不启用） |
| 0.9.30 | 本地音视频支持磁盘任意文件（系统文件对话框 + 本机媒体服务，绕开 `file://` 被拦） |
| 0.9.31 | 本地文件支持 Markdown / txt / PDF / epub / doc（按类型分发） |
| 0.9.32 | 按内容类型分工：视频走播放器 + 概览面板；文章走沉浸阅读；文档走纯阅读器（按钮左/右按类型区分） |
| 0.9.33 | 内嵌 pdf.js 阅读器（含中文 cmaps、standard_fonts） |
| 0.9.34 | 定位到 Obsidian webview 里 canvas 不合成 → 默认退回「复制到库内用 Obsidian 阅读器」 |
| 0.9.35 | **PDF 阅读器改为插件内渲染**（动态 import pdf.js + Blob worker，不走 webview） |
| 0.9.36 | 会话总结文档入库（本文件） |

---

## 现在的架构（一张表看懂）

| 模块 | 关键实现 | 位置（`src/main.js`） |
| --- | --- | --- |
| 播放器 | 统一 `mountNativePlayer`：进度/倍速/音量/全屏/键盘/自动隐藏；抖音、B站、本地音视频共用 | `VideoPlayerView` |
| 抖音直链 | 隐藏 webview 里复用页面自己的 `aweme/detail` 接口取直链，失败换备用、再失败回退原页 | `resolveDouyinPlay` |
| B站 直链 | `playurl` + DASH 选流（优先 avc1），画质菜单 | `loadBilibili` / `pickDashStream` |
| 本机媒体服务 | 只监听 `127.0.0.1`：`/media?u=` 给 CDN 补 Referer、`/local?p=` 流式输出磁盘文件（Range）、`/pdfjs/*` 提供阅读器静态资源；本地文件走白名单 | `ensureMediaProxy` |
| PDF 阅读器 | 动态 `import()` 本机 `pdf.min.mjs`，worker 走 Blob URL，页面渲染到插件 DOM 的 canvas + `TextLayerBuilder` 文本层 | `showLocalPdf` |
| 抖音收藏 | 收藏夹接口（`collects/list`、`collects/video/list`）+ tap 归属校验 + 世代号防串夹 + 缓存 v5 + 后台预取 | `loadPage` / `fetchDouyinFolderPage` / `mapFavFolders` |
| 本地转录 | Python 桥（faster-whisper，GPU/CUDA 可选）+ 热词表 + 模型校对（二分重试） | `localTranscript` / `asr_bridge.py` |
| 深度笔记 | 六节结构 + 长文分段 map-reduce；模型可单独指定 | `summarizeDeep` |
| 构建 | `src/main.js` + 内嵌资源（asr_bridge、pdf.js 包）→ esbuild 压缩 → `main.js` | `build.mjs` / `tools/build-pdfjs-bundle.mjs` |
| 测试 | 117 项离线断言：分发包静态检查、播放器路由、解析器、模型下载、PDF 包完整性 | `tests/*.cjs` |

---

## 工程实践（这套流程后来一直沿用）

1. **改代码**：只改 `src/main.js`（或 `pdf-viewer/`、`styles.css`）→ `npm run build` → `npm test` → `node deploy.mjs`。
2. **验证**：Obsidian 里重启进程（`Ctrl+R` 常常只重载界面不重载插件）；用 `obsidian://vns?cmd=...` 自测 URI（`favfoldertest`/`favgen`/`favswitch` 等）把真实链路跑一遍。
3. **发版**：bump `manifest.json` + `package.json` → README 更新日志 → 构建部署 → 逐文件 PUT → 建 release + 传 assets → 校验 `latest` 与 tag 内 manifest 版本一致。
4. **市场**：已收录插件按 `tag == manifest.version` 自动更新，不需要 PR；市场简介只能通过 community.obsidian.md 面板改（`obsidianmd/obsidian-releases` 已关闭 Issues/PR，bot 镜像维护）。

---

## 踩过的坑（都写下来，避免重复）

| 坑 | 结论 |
| --- | --- |
| PowerShell 内联 `node -e "...正则/引号..."` | 必炸（引号被吞、`\\d` 变形）。一律写 `.cjs` 脚本文件再执行 |
| `Get-Content` 读 UTF-8 中文 | 显示乱码是控制台代码页问题，文件本身没坏；读写用 Node |
| CRLF 文件的多行锚点 | 先归一化成 `\n` 再匹配，写回时还原；锚点必须断言 `count === 1` |
| 注入到页面的模板字符串做语法检查 | 会因转义误报；要先求值模板字面量再 `new Function` |
| esbuild `transform()` 处理 3 MB 输入 | Windows 上临时目录清理失败报 `Access is denied`；改用 `esbuild.build(stdin)` |
| Obsidian `<webview>` 里的 canvas | **不合成**（DOM/文本在、canvas 取样纯白、屏幕空白）；PDF 最终改成插件内渲染 |
| `file://` / `app://local/` 播放媒体 | 都被拒（`MEDIA_ERR_SRC_NOT_SUPPORTED`）→ 必须本机 http 中转 |
| B站 CDN 403 | 必须带 `Referer`；`<video>` 带不了、Obsidian 的 `webRequest` 注入也拿不到媒体请求 → 本机代理，且上游要用 Node 的 http/https（浏览器 fetch 禁止设 Referer） |
| GitHub contents API | >1 MB 文件 `content` 为空 → 走 `git/blobs/{sha}`；`raw.githubusercontent` 有 CDN 缓存，验证以 API 为准 |
| 150% 缩放下底部按钮被状态栏盖住 | 用 `.status-bar` 实测高度做 `--vns-statusbar` 偏移 |
| 调试桌面 UI | `PrintWindow` 抓不到 webview 层；`ego`/screen BitBlt 更可靠；窗口句柄会变，先重新枚举 |

---

## 当前状态与后续可做

- **已完成并验证**：三类入口统一播放器；公众号/网页沉浸阅读；本地音视频/文档/PDF/Markdown；PDF 插件内渲染（翻页/缩放/选中文字）；本地转录 + 校对 + 深度笔记；收藏夹同步与卡片墙；构建链与 117 项测试。
- **可以继续做**：
  - PDF：全文搜索、目录大纲、缩略图侧栏、批注、多页连续滚动；
  - 播放器：字幕轨切换、画中画、倍速记忆；
  - 收藏夹：风控下的请求节流、增量同步恢复；
  - 工程：把内嵌 pdf.js 改为「首次按需从 release 拉取」，控制仓库体积（现在每次发版 `main.js` 2.9 MB）。
- **已知限制**：市场简介需要手动在开发者面板更新；B站 4K/HDR/杜比 需走「B站原页」；网盘链接暂不进阅读模式。

---

## 追加：0.9.39–0.9.40（2026-12-01 晚，另一个会话交接）

用户提了四件事：PDF「只能看、不能选中复制」、除抖音收藏外要能读 **B站收藏**（播放仍用统一播放器）、设置页加**反馈邮箱**、接收上一个会话的总结（即本文件）。

### 1. PDF 不能选中的真正根因（0.9.38 只加了按钮，没修渲染）

`TextLayerBuilder` 生成的 span 只带内联 `--font-height`（单位是 **PDF 点**，未缩放）和 `--scale-x`，字号靠 CSS：

```css
/* pdf.js 期望：textLayer 自带 --total-scale-factor */
.textLayer { --min-font-size:1; --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
             --min-font-size-inv: calc(1 / var(--min-font-size)); }
.textLayer > :not(.markedContent) {
  font-size: calc(var(--text-scale-factor) * var(--font-height));
  transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
}
/* 而 --total-scale-factor 在 pdf.js 里定义在 .page 上，插件没有 .page */
.pdfViewer .page { --user-unit:1; --total-scale-factor: calc(var(--scale-factor) * var(--user-unit)); }
```

插件只设了 `--scale-factor`，`--user-unit` / `--total-scale-factor` 全空 → `font-size` 在计算值阶段非法 → 退化成继承值（13/16px），而真实字号是 `21.95pt × 2.056 = 45px`。结果：**span 的盒子只有 13px 高、宽高都与字形不重合**，拖选看起来"能选"，实际框到的是空气或隔壁行 → 用户感知就是"不能选中复制"。

修法（`styles.css` `.vns-pdf-page .textLayer`）：补齐 `--user-unit:1` / `--total-scale-factor` / `--min-font-size` / `--min-font-size-inv` / `--text-scale-factor`，并给 span 补 `font-size` 与 `transform`，另加 `::selection` 高亮色和 `.endOfContent` 规则。

配套交互（这次才真正可用的部分）：
- 拖选后在选区旁浮出 **「复制 / 复制整页」气泡**（`.vns-pdf-selbar`，fixed 定位，滚动/`Esc` 自动收起）；
- 工具栏加 **「复制所选」**；
- 选中 PDF 文字时 **Ctrl+C 由插件接管**（Electron 原生复制偶尔被 Obsidian 编辑器命令抢走）；
- 气泡挂在 `document.body`，关播放器时由 `destroyPlayerChrome` → `_pdfSelCleanup` 摘掉监听，不泄漏。

### 2. B站收藏（新功能）

- API：`x/v3/fav/folder/created/list-all?up_mid=` 取夹子，`x/v3/fav/resource/list?media_id=&pn=&ps=20` 取条目；**复用已有的 `settings.biliCookies` + `biliHeaders()`**（就是「B站登录」扫码那份），不需要新的登录流程，也不需要 wbi 签名（实测直连可用）。
- 归一化：`bvid/title/upper.name/duration/cnt_info.view_text_1(播放量文本)/pubtime`；`attr & 1` 判失效；`type===12` 判音频；封面 `http:`→`https:` 且 `referrerpolicy=no-referrer`（hdslb 防盗链）。
- UI：新窗口 `BiliFavModal`，**完全复用抖音那套 `.vns-fav-*` 卡片样式**，只覆盖 `.vns-bili-grid .vns-fav-thumb { aspect-ratio: 16/9 }`。功能：夹子下拉（默认夹排最前）、搜索、四种排序、多选批量生成、加载更多、✅ 已生成角标 + 打开笔记、失效条目置灰禁用播放。
- 播放：`playVideoUrl(item.url)` → **同一个 `mountNativePlayer`**，不另做播放器。
- 笔记：`importLink(url, { folder })`，落盘 `<favFolder>/B站收藏/<夹名>/`（`biliFavFolder` 可单独覆盖）；`importLink` 为此新增 `opts.folder`。B站有 CC 字幕就直接用字幕，没有才走 Whisper。
- 索引：`.vns/bili-fav-index.json`（`bvid → {p, at, title}`，上限 4000 条，超出按时间淘汰）。故意不塞进 `data.json`，避免设置文件膨胀。
- 入口：侧栏 `tv` 图标、命令「B站收藏夹：打开选片界面」、设置页按钮、抖音选片窗口右上角「B站收藏 →」互跳；设置分区「抖音收藏」改名「收藏夹（抖音 / B站）」。

### 3. 设置页「反馈与支持」

新增分区 `["help", "反馈与支持"]`：邮箱卡片（`1379350278@qq.com`，一键复制 / 写邮件）、诊断信息一键复制（版本、平台、B站/抖音登录态、转录与模型配置，**不含 Cookie/Key**）、常见自查（改设置/升级后要重启 Obsidian）、日志指引、当前版本。另加 `plugin.openSettingsTo(sec)` + `VnsSettingTab.setSection(sec)`，让窗口里的「B站登录 / 去登录」按钮能直接跳到对应分区。

### 4. 这轮怎么验证的（无 GUI 也要有证据）

| 验证 | 方法 | 结果 |
| --- | --- | --- |
| PDF 文本层 | `%TEMP%\vns-pdftest`：本地 http 起一份真实 `sample.pdf` + **从 `styles.css` 抽出的真实规则** + 同一个 `TextLayerBuilder` 调用，用 ego 浏览器跑 | 字号 = `--font-height × scale`（45.13px / 45px 高）、拖选返回正确文字、开调试色后红字与画布字形逐行重合（截图留证） |
| B站链路 | vm 沙箱里加载**构建产物** `main.js` + 真实 `requestUrl`（Node fetch）+ 真实 Cookie | 23 个夹、AI 夹 45 条、字段缺失 0、索引读写正常 |
| 收藏窗口 | 抽出 `BiliFavModal` 源码 + mock DOM + 真实网络，跑完整交互 | 20 张卡、播放拿到正确 BV 链接、搜索 2/20、按时长排序 46:37→…、全选 20、批量 2/2 成功、✅ 角标 1、换夹 18/222 |
| 边界 | 同上 | 未登录 → 状态提示 + 「去登录」按钮；失效条目 → `is-invalid` + 「失效」角标 + 播放禁用 |
| 设置页 | 复用 `tests/settings-render.cjs` 的 stub DOM，追加断言 | B站收藏夹 / B站收藏笔记目录 / 反馈邮箱 / 常见自查 / 日志 / 当前版本 全部渲染，邮箱文本在 DOM 里 |
| 回归 | `npm run build` + `npm test` | 117 项全过 |

**部署**：`OBSIDIAN_VAULT="C:\Users\13793\Documents\Obsidian Vault" node deploy.mjs`（`deploy.mjs` 里默认路径是 `C:\Users\Administrator`，必须带环境变量）。插件要重启 Obsidian 才加载新代码（`Ctrl+R` 在本机只重载界面，不足以换掉插件 JS）。

### 5. 遗留 / 下一步

- B站「合集 / 稍后再看 / 收藏的专栏」还没接（目前只有收藏夹）；B站收藏夹的 **「全部」聚合**没有对应 API，只能一个夹一个夹看。
- 收藏夹接口没有做节流；批量生成时是串行跑 `importLink`，几十条会慢（每条要拉 meta + 字幕）。
- PDF 还是单页视图；全文搜索、目录、批注仍未做。


---

## 追加：0.9.42（2026-12-05，桌面验证过的第二轮）

### 1. PDF「选中复制未完成」的真正原因（0.9.40 只修了一半）

0.9.40 修对了字号/几何（这次在真实 Obsidian 里用探针实测：--font-height: 14.05px × scale 0.736 → ont-size: 10.3375px，20 个 span，文本层正常，拖选 6 字没问题），但用户仍然觉得「不能复制」，因为：

- **工具栏被裁掉**：.vns-pdf-bar 是 overflow: hidden 且不换行。窗口一窄，复制本页 / 复制所选 / 复制全文 直接跑到可视区外——用户根本看不到有复制按钮。
- **我加的选区气泡被盖住**：Obsidian 1.15 自己会在选区**上方**弹一条工具栏（AI 搜索/复制/翻译…），我的气泡 z-index: 60 又摆在**上方**，正好被它整个盖住 → 视觉上「选中了没有任何复制入口」。

修法：工具栏 lex-wrap: wrap + 复制类按钮加 is-copy 强调描边；气泡 z-index: 9999 且改到选区**下方**；新增「OCR 本页」（扫描件用视觉模型识别后直接进剪贴板）；PDF 工具栏从硬编码深色改成主题变量；首次打开给一次性提示。

**桌面实测证据**：装修后拖选「各有关单位：」→ 选区上方是 Obsidian 自带工具栏、下方是我加的 6 字 · 复制 · 复制整页 气泡 → 点「复制」→ Notice「已复制所选文字（6 字）」→ 剪贴板内容 各有关单位：（Get-Clipboard 长度 6）。同时 Ctrl+R 重载无效（只重载界面），必须**重启 Obsidian 进程**才换掉插件 JS。

### 2. 环境体检（设置页新分区）

collectEnvStatus() 逐项探测并给状态框：Python（含版本）、faster-whisper、opencc、当前 Whisper 模型（含体积/是否已在 hf 缓存）、yt-dlp（含版本与路径）、sr_bridge.py、PDF 资源、模型路由/magpie、账号登录。每行带「下载模型 / 安装依赖 / 安装·更新 yt-dlp / 去配置」按钮，顶部一键「重新检测」。实测输出：Python 3.12.10 / faster-whisper 1.2.1 / opencc / large-v3 已在缓存 / yt-dlp 2026.10.26 / magpie / B站 Fl0werSea / 抖音已抓 Cookie。

### 3. 模型相关全部下拉

srModel / srLanguage / srDevice 从文本框改成固定下拉；模型下拉补「（默认 / 不指定）」与「deepseek-chat / deepseek-reasoner」兜底，空列表时不再只显示一行提示；选空值会真正清空设置。

### 4. AI 分析使用习惯

writeHabitNote 升级：把 counters + 最近事件喂给模型，输出「使用画像 / 高频路径 / 摩擦点推测 / 改进建议」四节，连同原始频次表写进 _meta/使用习惯.md（没模型时只写统计 + 提示）。命令改为 AI 分析我的使用习惯（生成一篇笔记），设置页「笔记与目录」也有按钮。命令 id → 中文名的映射放在 HABIT_LABELS。

### 5. 播放器图标 / 按钮统一

- 播放、暂停、静音、全屏、中央脉冲全部改用 obsidian.setIcon() 的 lucide 图标（play/pause/volume-2/volume-x/maximize），webview 控制条同步；CSS 统一 15px / 2.2px 描边。
- 新增按钮统一规则：插件内按钮统一 --font-interface，mod-cta/is-accent 明确 ccent 底 + on-accent 字（修「生成笔记 / 生成 Canvas」黑字），普通按钮显式 --text-normal。

### 6. 新电脑从市场装下来直接能用

- onboarded 设置：只有**全新安装**（data.json 键数 ≤3）第一次打开才弹欢迎页；老用户升级不打扰。
- 欢迎页列「不用装任何东西就能用的三件事」+ 环境体检摘要 + 「打开环境体检 / 打开设置 / 开始用」。
- 逐项探测都是「缺失也不影响主流程」的措辞；模型分析失败自动降级成统计。

### 7. 发布与仓库同步

- main 分支已更新（commit 1acd34e7），release v0.9.42 三个资产与本地字节一致（main.js 3793237 / styles.css 67784 / manifest 458）。
- **发布脚本**（本机没有 git，用 GitHub API）：拿 ~/.dsh/.dsh-github-connect/auth.json 里的 token，走 git/blobs → git/trees → git/commits → refs/heads/main，再 POST /releases + uploads.github.com 传资产。脚本在 %TEMP%\vns-publish-*.ps1（token 只在进程内用，不落盘、不打印）。
- 坑：PowerShell 5.1 跑无 BOM 的 UTF-8 脚本会把中文解释成乱码导致语法错误 → **发布脚本一律写纯英文**；Invoke-WebRequest -InFile 必须加 -UseBasicParsing（否则 NullReferenceException）。

### 8. 市场列表描述仍是旧的

community-plugins.json 里这条的 description 还是 0.9.36 之前的文本（缺「B站收藏」「PDF 可选中复制」）。这个文件由 Obsidian 官方从开发者后台生成，**只能用户本人在开发者面板更新**，不能用 PR 改。

### 9. 遗留

- 播放器图标、环境体检卡片的**像素级**外观还没逐个截图确认（逻辑与设置渲染已验证）。
- B站收藏还没接「合集 / 稍后再看」；「全部收藏」依然没有对应接口。
- PDF 仍是单页视图，没做全文搜索/目录/批注；OCR 依赖视觉模型。

- **1.0.1 文案更新**：manifest.json / README.md 换成「把视频和网页变成能检索的笔记…」这一句（140 字），release 1.0.1 的 manifest 资产同步刷新；SUBMIT-TO-COMMUNITY.md 里换成中英两条可直接粘贴的市场文案（英文 245 字符，在 250 上限内）。市场列表本身由 Obsidian Bot 从后台镜像，改不到仓库里那份，只能在社区后台改。
