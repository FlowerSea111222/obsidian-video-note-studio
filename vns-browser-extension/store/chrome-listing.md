# Chrome Web Store / Microsoft Edge Add-ons 上架文案

## 基本信息

- **名称**：Video Note Studio 剪藏与登录助手
- **短名称**：VNS 剪藏
- **版本**：1.1.0
- **类别**：Productivity（生产力工具）
- **语言**：中文（简体）；可补充英文
- **主页**：https://github.com/FlowerSea111222/obsidian-video-note-studio
- **隐私政策 URL**：https://github.com/FlowerSea111222/obsidian-video-note-studio/blob/main/PRIVACY.md （仓库公开后可用；若使用 GitHub Pages，请替换为实际 URL）
- **支持 URL**：https://github.com/FlowerSea111222/obsidian-video-note-studio/issues
- **安装包**：`dist/vns-browser-extension-chrome-1.1.0.zip`（Chrome 与 Edge 共用）

## 短描述（≤132 字符）

为 Video Note Studio 抓取网页登录 Cookie，并把网页剪藏成 Obsidian 笔记。Cookie 先确认再发送，数据只在本机流转。

## 详细描述

**Video Note Studio 剪藏与登录助手** 是 Obsidian 插件 Video Note Studio 的配套浏览器扩展，支持 Chrome / Edge 与 Firefox。

### 抓取登录 Cookie，先看清再发送

- 支持 YouTube、B站、抖音、TikTok、知乎、百度网盘、微信公众号、微博、小红书、X，以及任意网页平台。
- 抓取后先展示完整清单：Cookie 名称、域名、路径、HttpOnly / Secure / 会话或到期时间。
- 默认只勾选登录相关项，你可以手动勾选或取消；只有确认后才会发送到本机插件。
- Cookie 值默认不显示；扩展不会把 Cookie 值保存到自己的本地存储，也不会上传到任何远程服务器。
- 通过 `127.0.0.1` 本机桥接发送到 Obsidian 插件；也可以复制 Cookie 请求头手动粘贴。

### 快捷网页转笔记

- 参考 Obsidian Web Clipper 的模板 / 属性 / 正文变量方式，内置文章、视频、社交帖子、极简模板。
- 正文自动提取，去掉导航、侧栏、页脚、评论、广告；保留标题、链接、图片、列表、引用、代码块、表格。
- 支持选中文本：只剪藏选区，或把选区作为「高亮」附在正文后。
- 保存前可改模板、目录、文件名、标签、属性和正文，右侧实时预览。
- 支持新建（同名自动加序号）、覆盖、追加三种保存方式。
- 可复制 Markdown、下载 `.md`，或用 `obsidian://` 兜底写入。
- 快捷键：`Alt+Shift+V` 打开面板、`Alt+Shift+C` 剪藏页面、`Alt+Shift+K` 抓取 Cookie；右键菜单也可触发。

### 使用要求

- 完整功能需要 Obsidian 插件 **Video Note Studio ≥ 1.12.0**，并在插件设置 → 平台登录情况 → 浏览器扩展中开启桥接、复制配对码。
- 扩展首次连接时会在本机 `127.0.0.1` 上发现插件并配对；不会连接远程服务器。
- 未连接插件时，剪藏仍可复制 / 下载 Markdown，Cookie 仍可复制请求头（但无法直接写入插件）。

### 数据与隐私

- 不包含分析、遥测、广告或远程代码。
- 安装时不申请任何网站的主机权限；只有你点击抓取 Cookie 或剪藏时，才按当前站点申请权限。
- 扩展不申请 `tabs`、`history`、`bookmarks`、`webRequest`、`management` 等权限。
- 详见隐私政策。

### 关于 Video Note Studio

Video Note Studio 把视频和网页变成能检索的 Obsidian 笔记：B站 / 抖音 / 公众号 / 百度网盘 / 网页链接与本地视频共用原生播放器，支持时间戳、平台字幕、本地 Whisper 转录、AI 深度笔记、Canvas 与内置 PDF 阅读器。

## 权限理由（Chrome Web Store 隐私实践）

| 权限 | 理由 |
| --- | --- |
| `activeTab` | 用户点击扩展图标 / 快捷键 / 右键菜单时，读取当前标签页地址与标题，并提取当前页面用于剪藏。 |
| `scripting` | 仅在用户触发剪藏时，把扩展自带的提取脚本注入当前标签页；不常驻内容脚本。 |
| `cookies` | 核心功能：在用户点击「抓取当前网站 Cookie」并授予该站点权限后读取 Cookie；发送前展示清单并由用户勾选确认。 |
| `storage` | 保存模板、偏好、配对令牌、最近剪藏元数据；不保存 Cookie 值。 |
| `contextMenus` | 提供「剪藏当前页面 / 剪藏选中文本 / 抓取本站登录 Cookie」右键菜单。 |
| `clipboardWrite` | 用户点击时复制 Markdown 或 Cookie 请求头到剪贴板。 |
| `notifications` | 右键菜单或快捷键操作完成 / 失败时显示提示。 |
| 可选主机权限 `http://*/*`、`https://*/*` | 安装时不授予；在用户抓取 Cookie 或剪藏时按当前站点申请。广泛的声明是为了支持任意网站，实际请求按站点最小化。 |
| 本机 `127.0.0.1` / `localhost` | 配对时申请，用于连接本机 Obsidian 插件；不连接远程服务器。 |

## 单一用途说明

抓取用户当前网站的登录 Cookie 并在用户确认后发送到本机 Obsidian 插件；把当前网页或选中文本剪藏为 Markdown 笔记并写入用户的 Obsidian 库。

## 数据使用披露（隐私实践表单建议）

- **是否收集用户数据**：扩展处理「身份验证信息（Cookie）」与「网站内容」，但仅发送到用户本机运行的 Obsidian 插件，不传输到开发者或第三方服务器。按表单定义如实选择 `Authentication information` 与 `Website content`。
- **是否出售数据**：否。
- **是否用于与核心功能无关的用途**：否。
- **是否用于信用评估 / 贷款**：否。
- **是否使用远程代码**：否。
- **隐私政策**：填写上方公开 URL。

## 审核测试说明

1. 安装扩展后，打开任意文章页面，点击工具栏扩展图标 →「剪藏为笔记」，即可测试正文提取、模板、属性、预览与保存（保存到 Obsidian 需要本机插件；可先用「复制 Markdown / 下载 .md」验证）。
2. 打开任意网站，点击「Cookie」→「抓取当前网站 Cookie」，在浏览器权限提示里选择允许；扩展会先展示 Cookie 清单，确认后才发送。
3. 如需测试与 Obsidian 插件的完整链路：从 https://github.com/FlowerSea111222/obsidian-video-note-studio 安装插件 ≥ 1.12.0，在 设置 → Video Note Studio → 平台登录情况 → 浏览器扩展 中开启桥接并复制配对码，粘贴到扩展面板点击「连接」。
4. 不需要任何测试账号或付费内容；扩展不提供绕过登录、付费墙或 DRM 的功能。

## 素材

- 截图（1280×800）：`store/screenshots/01-cookie-confirmation.png`、`02-one-click-clip.png`、`03-clip-editor.png`、`04-templates.png`、`05-privacy-permissions.png`
- 小型宣传图（440×280）：`store/promo-440x280.png`
- 图标：`store/icon-128.png`、`store/icon-256.png`

## 版本说明

1.1.0：在 1.0.x 基础上新增——Cookie 噪声过滤（自动忽略分析/实验/广告类 Cookie）、登录态检测、内置模板与插件笔记格式对齐、自动识别文章/视频页、编辑器 AI 生成笔记/追问/翻译（调用插件配置的大模型）、批量剪藏本窗口标签页、选择页面区域、右键剪藏链接/图片、补全剪藏时间戳、草稿自动保存与恢复、与插件同步默认目录与自定义 Frontmatter、可选把正文图片下载到库内 _附件。
