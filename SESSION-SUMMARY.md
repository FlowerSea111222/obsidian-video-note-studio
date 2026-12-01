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
