# Firefox Add-ons（AMO）上架文案

## 基本信息

- **名称**：Video Note Studio 剪藏与登录助手
- **版本**：1.1.0
- **扩展 ID**：`vns-browser-extension@flowersea111222.github.io`
- **最低 Firefox 版本**：128.0
- **类别**：Productivity（生产力）
- **主页**：https://github.com/FlowerSea111222/obsidian-video-note-studio
- **隐私政策 URL**：https://github.com/FlowerSea111222/obsidian-video-note-studio/blob/main/PRIVACY.md
- **支持 URL**：https://github.com/FlowerSea111222/obsidian-video-note-studio/issues
- **安装包**：`dist/vns-browser-extension-firefox-1.1.0.zip`
- **源代码包**：`dist/vns-browser-extension-source-1.1.0.zip`（AMO 审核要求时上传；含 src / scripts / tests / 构建说明）

## 摘要（≤250 字符）

为 Video Note Studio 抓取网页登录 Cookie（先展示清单再确认发送），并按 Obsidian Web Clipper 的方式把网页或选中文本剪藏成 Obsidian 笔记。数据只通过 127.0.0.1 在本机流转。

## 详细描述

**Video Note Studio 剪藏与登录助手** 是 Obsidian 插件 Video Note Studio 的配套 Firefox 扩展。

### 登录 Cookie

- 支持 YouTube、B站、抖音、TikTok、知乎、百度网盘、微信公众号、微博、小红书、X，以及任意网页平台。
- 抓取后展示 Cookie 名称、域名、路径与安全属性，由你勾选确认后才发送；默认只选登录相关项。
- 通过 `127.0.0.1` 本机桥接发送到 Obsidian 插件，或复制 Cookie 请求头手动粘贴。
- 扩展本地不保存 Cookie 值。

### 网页剪藏

- 参考 Obsidian Web Clipper 的模板 / 属性 / 正文变量；内置文章、视频、社交帖子、极简模板，可复制、编辑、导入导出。
- 正文提取、选区剪藏、选区高亮、实时预览、复制 / 下载 Markdown、`obsidian://` 兜底。
- 保存前可改目录、文件名、标签、属性与正文；支持新建 / 覆盖 / 追加。

### 权限与隐私

- 安装时不申请网站主机权限；抓取 Cookie 或剪藏时按当前站点申请。
- 只通过 `127.0.0.1` 与本机插件通信；不连接远程服务器，无分析 / 广告 / 远程代码。
- 完整功能需要 Obsidian 插件 Video Note Studio ≥ 1.12.0，并在插件设置 → 平台登录情况 → 浏览器扩展中开启桥接、复制配对码。

## Firefox 数据收集权限（manifest 声明）

`browser_specific_settings.gecko.data_collection_permissions.required`：`["none"]`

说明：按 AMO 的定义，扩展没有把用户数据传输到开发者或第三方服务器。Cookie 与网页内容只在用户主动操作时，经本机 `127.0.0.1` 发送到用户自己的 Obsidian 插件；这属于本机处理，不构成开发者侧的数据收集。扩展本地存储不保存 Cookie 值或剪藏正文。官方 Obsidian Web Clipper 与 Cookie-Editor 也采用同样的 `none` 声明。

## 权限理由

| 权限 | 理由 |
| --- | --- |
| `activeTab` | 用户触发时读取当前标签页地址 / 标题并提取页面 |
| `scripting` | 剪藏时注入扩展自带的提取脚本 |
| `cookies` | 在用户点击抓取并授权站点后读取 Cookie |
| `storage` | 保存模板、偏好、配对令牌、最近剪藏元数据 |
| `contextMenus` | 右键菜单剪藏 / 抓取入口 |
| `clipboardWrite` | 用户点击时复制 Markdown / Cookie 请求头 |
| `notifications` | 右键菜单 / 快捷键操作的完成或失败提示 |
| 可选主机权限 | 安装时不授予；按站点申请 Cookie / 页面访问 |
| `127.0.0.1` / `localhost` | 配对时申请，用于连接本机插件 |

## 审核备注

- 扩展使用 Manifest V3，Firefox 使用 `background.scripts` 事件页（Chrome 使用 `service_worker`），由 `scripts/build.mjs` 从同一份源码生成两个 manifest。
- 无远程代码；`content_security_policy.extension_pages` 限制为 `script-src 'self'; object-src 'self'`。
- 扩展不申请 `tabs` / `history` / `bookmarks` / `webRequest` / `management` 等权限。
- 完整测试需要 Obsidian 插件；仅验证扩展本身时，可用「复制 Markdown / 下载 .md」验证剪藏，用「复制请求头」验证 Cookie 抓取。插件可从 GitHub 安装。
- 源码构建：`npm install && npm run build`（Node 18+；esbuild 仅用于把 `src/` 打成 IIFE，不压缩、不混淆）。`npm test` 运行 47 项单元测试；`npm run lint:firefox` 通过 `web-ext lint`（0 error / 0 warning）。
- 本版本已在 Edge Chromium 上通过端到端测试（配对、Cookie 确认发送、剪藏保存、选区剪藏、选项保存），并与运行中的 Obsidian 插件完成真实联调；Firefox 运行时未在本次环境中实机验证，但已通过 AMO linter。

## 素材

- 截图（1280×800）：`store/screenshots/01-cookie-confirmation.png`、`02-one-click-clip.png`、`03-clip-editor.png`、`04-templates.png`、`05-privacy-permissions.png`
- 图标：`store/icon-128.png`、`store/icon-256.png`

## 版本说明

1.1.0：首个版本。登录 Cookie 抓取与确认、网页剪藏编辑器、模板 / 变量 / 过滤、选区高亮、本机桥接配对、设置与隐私面板。

