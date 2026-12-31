# Video Note Studio 剪藏与登录助手

配套 **Video Note Studio** Obsidian 插件的浏览器扩展，支持 Chrome / Edge（Chromium 内核）与 Firefox。

它做两件事：

1. **抓取当前网站的登录 Cookie**（YouTube、B站、抖音、TikTok、知乎、百度网盘、微信公众号、微博、小红书、X，以及任意网页平台）。抓取后先展示完整清单，由你勾选确认，再发送到本机插件。
2. **快捷网页转笔记**：参考 Obsidian Web Clipper 的模板 / 属性 / 正文变量方式，把当前页面或选中文本剪藏成 Markdown，写入 Obsidian 库。

> 所有数据只在本机浏览器与 Obsidian 之间流转，不经过任何远程服务器。扩展不包含统计、广告或远程代码。

![Cookie 抓取确认](store/screenshots/01-cookie-confirmation.png)
![网页剪藏](store/screenshots/02-one-click-clip.png)
![剪藏编辑器](store/screenshots/03-clip-editor.png)

## 1.3.0 新增

三批功能/性能/结构优化全部落地（A1–A14 功能、B1–B10 性能、C1–C9 工程结构）：

- **网页高亮**：选中文字后按 `Ctrl+Alt+H` 保存高亮（黄色底纹，支持 `Ctrl+Alt+L` 查看本页列表、写想法、删除、清空）；popup 显示本页高亮数量与预览，可一键清空；高亮会随剪藏写入笔记（可选追加 / 仅高亮 / 不写入三档）。
- **阅读模式**：编辑器顶部「阅读模式」沉浸只读预览，三档字号（A− / A+ / 默认字号），Esc 或「退出阅读」关闭；字号偏好持久化。
- **模板增强**：条件块 `{{#if}}/{{#unless}}/{{else}}/{{/if}}`、正则过滤器 `regex:/pattern/flags|replacement`、按域名覆盖模板（`tplDomains`），模板可试渲染校验。
- **批量剪藏队列**：窗口内多标签页排队剪藏，同时最多 2 个任务（BATCH_CONCURRENCY）、进度持久化；popup 轮询显示进度，可「停止批量剪藏」（vns.clip.all.cancel）、失败项可单项重试（vns.clip.all.retry）；可同时让 AI 生成批量摘要。
- **带引用 AI 笔记与追问**：模型回答中出现来源编号 `[1]`，编辑器在文末追加「## 引用」/「## 追问」来源链接；插件端 `/v1/note` 接受 `kind:"ask"` 与 `cite:true`，返回 `citations`（id/label/url）。
- **网页批注**：剪藏后可在编辑器对选中文字加批注并写回 Obsidian（`/v1/annotation`，带稳定锚点与来源回链）；未连接时暂存本地，保存后同步。
- **剪藏历史与设置备份**：最近 100 条剪藏记录可搜索（防抖），模板与偏好可导出/导入 JSON；凭据/令牌永不导出。
- **同步到账号**：模板与偏好可经浏览器账号同步（storage.sync，不含令牌 / Cookie / 历史）；也可手动导出 JSON 换机器导入。
- **性能**：编辑器预览 150ms 尾随防抖、保存前强制刷新；提取器元素噪声判定 WeakMap 缓存；popup 并行加载探测与页面检测；设置读取内存缓存；模板变量表达式解析缓存；图片回填最多 4 并发按序写回；插件连接端口缓存 60s 复用，减少每次请求的端口探测。
- **i18n**：`src/_locales/{zh_CN,en}/messages.json` 双语消息目录，UI 支持 `data-i18n` 标记与运行时 `t()/applyI18n()`。
- **桥接协同（1.3.0 后续优化）**：本机桥接新增 SSE 实时推送（`GET /v1/events`，Bearer 令牌鉴权，断开即资源回收），配对成功后 `GET /v1/status` 返回当前扩展会话（名称/版本/配对时间）并展示在 popup 与选项页的连接详情里；令牌被插件重新生成时自动清除本地失效令牌并提示重连；popup / editor 关闭页面时关闭 SSE 连接，编辑器不会因后台设置同步覆盖保存状态。
- **稳定性修复**：批量队列取消令牌（`vns.clip.all.cancel` 可真正终止当前批）、高亮 SPA 路由切换（pushState/hashchange 监听 + 会话 storage 同步）与图片选择器即时渲染、批注待写回队列改用稳定 key 去重与清理；新增 highlight-locator / pending-annotations / batch-queue / bridge-events 单测。
- **工程结构**：`src/background/batch.js`（批量队列，依赖注入可单测）、`src/editor/reader.js`（阅读模式）独立模块；新增 `scripts/check-sizes.mjs` 体积与源码行数门禁；`npm run verify` 一键跑 lint / 单测 / E2E / Firefox lint / 体积门禁。

## 功能

### 登录 Cookie

- **按站点申请权限**：安装时只申请 `activeTab` 等基础权限；Cookie 读取权限在你点击「抓取」时按当前站点域名逐个申请，不默认拥有所有站点权限。
- **先展示再发送**：抓取后显示 Cookie 名称、域名、路径、HttpOnly / Secure / 会话或到期时间；值默认不显示。
- **默认只勾选登录相关项**：按平台内置的登录 Cookie 名称（如 B站 `SESSDATA` / `bili_jct`、抖音 `sessionid`、YouTube `SID` / `LOGIN_INFO`、知乎 `z_c0`、百度网盘 `BDUSS` / `STOKEN`）识别；通用网站按 `session / token / sid / auth / csrf` 等名称启发式识别。你仍可手动勾选其他项。
- **两种交付方式**：
  - 「发送到插件」：通过 `127.0.0.1` 本机桥接写入插件（推荐）。
  - 「复制请求头」：复制 `name=value; ...` 到剪贴板，供手动粘贴。
- 扩展**不保存 Cookie 值**到自己的存储；发送后只记录最近一次抓取的站点、名称与数量，用于界面提示。

### 网页剪藏

- **模板**：内置「文章 / 视频 / 社交帖子 / 极简」，支持新建、复制、编辑、删除、导入导出 JSON。模板决定目录、文件名、属性（frontmatter）与正文格式。
- **变量**：`{{title}}`、`{{url}}`、`{{content}}`、`{{author}}`、`{{published}}`、`{{description}}`、`{{site}}`、`{{domain}}`、`{{image}}`、`{{favicon}}`、`{{selection}}`、`{{highlights}}`、`{{tags}}`、`{{date}}`、`{{date:YYYY-MM-DD}}`、`{{time}}`、`{{wordCount}}`、`{{readingMinutes}}`、`{{language}}`。
- **过滤器**：`{{content|trim|slice:0,200}}`、`{{title|default:"未命名"}}`、`lower`、`upper`、`replace:"a","b"`、`truncate:100`、`strip` 等。
- **正文提取**：阅读模式打分，去掉导航、侧栏、页脚、评论、广告等噪声；保留标题、段落、链接、图片、列表、引用、代码块、表格。
- **选区 / 选区域**：可只剪藏选中文本；也可以把选区作为「高亮」引用块附在正文后；「选择页面区域」按钮让你在页面上点选任意元素，只剪藏该区域的正文。
- **批量剪藏**：面板里的「批量剪藏本窗口标签页」会把当前窗口全部普通网页逐个提取并保存到 Clippings（需要先连接插件），最后汇总成功 / 失败 / 跳过。
- **登录态检测**：抓取 Cookie 后显示是否命中该平台的核心登录 Cookie，以及缺少哪些关键 Cookie，方便先登录再抓。
- **AI 生成 / 追问 / 翻译**：编辑器里「AI 生成笔记」调用插件配置的大模型（视频页优先由插件读取字幕 / 转录生成同款视频笔记）；「AI 追问」「AI 翻译」把回答 / 译文追加到正文；「补全剪藏时间戳」调用插件补全 Clippings 里的视频剪藏。
- **草稿自动保存**：编辑器里的属性 / 标签 / 目录 / 文件名 / 正文改动会自动写回草稿，关掉编辑器再打开能恢复未保存的编辑。
- **与插件同步**：连接后同步插件的默认目录与自定义 Frontmatter，剪藏沿用同一套 frontmatter。
- **图片本地化**：设置 → 剪藏 里开启「把正文图片下载到库内 `_附件`」后，剪藏会把正文图片交给插件保存到 `_附件/` 并改写 Markdown 链接。
- **编辑器**：保存前可改模板、目录、文件名、标签、属性和正文；右侧实时预览；支持复制 Markdown、下载 `.md`、`obsidian://` 兜底。
- **保存模式**：新建（同名自动加序号）、覆盖、追加（追加时只追加正文，不重复 frontmatter）。
- **快捷键 / 右键**：
  - `Alt+Shift+V` 打开剪藏面板
  - `Alt+Shift+C` 剪藏当前页面
  - `Alt+Shift+K` 抓取当前网站 Cookie
  - 右键菜单：剪藏当前页面 / 剪藏选中文本 / 剪藏此链接为笔记 / 剪藏此图片为笔记 / 抓取本站登录 Cookie

### 与插件的关系

- 插件版本需 **≥ 1.12.0**，并开启「浏览器扩展桥接」。
- 扩展通过 `http://127.0.0.1:27125` 起（插件自动尝试 27125–27134）的本地 HTTP 服务与插件通信。
- 首次连接需在插件设置里复制 **10 位配对码**，在扩展面板 / 设置里粘贴并点击「连接」。配对码换取 Bearer 令牌；重新生成配对码会让旧扩展连接立即失效。
- 插件端写入：
  - B站 → `biliCookies` 并应用；
  - 抖音 → `douyinCookieHeader`；
  - YouTube / TikTok → `webLoginCookieList`；
  - 其他站点 → `persist:vns-web`，并优先用于 `cookiesFor` 的网页请求。
- 剪藏会写入插件设置的笔记目录，并按「保存后在 Obsidian 中打开」决定是否打开笔记。

## 安装（开发 / 本地）

需要 Node.js 18+。

```bash
cd vns-browser-extension
npm install
npm run build
```

### Chrome / Edge

1. 打开 `chrome://extensions` 或 `edge://extensions`。
2. 打开「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择 `dist/chrome`。

### Firefox

1. 打开 `about:debugging#/runtime/this-firefox`。
2. 点击「临时载入附加组件」，选择 `dist/firefox/manifest.json`。
3. 正式安装请使用 `dist/vns-browser-extension-firefox-1.3.0.zip` 上传 AMO，或使用 `web-ext run`。

> Firefox 包已通过 `web-ext lint`（0 error / 0 warning）。本仓库的自动化 E2E 在 Edge Chromium 上运行；Firefox 运行时未在本次环境中实机验证。

### 连接插件

1. 在 Obsidian 打开 设置 → **Video Note Studio** → **平台登录情况** → **浏览器扩展**。
2. 复制「浏览器扩展配对码」。
3. 点击浏览器工具栏的扩展图标 → 粘贴配对码 → 「连接」。
4. 浏览器会询问是否允许访问本机 `127.0.0.1`，选择允许。

## 使用

### 抓取 Cookie

1. 在当前网站完成登录（例如在浏览器里登录 B站）。
2. 点击扩展图标 → 「Cookie」或「抓取当前网站 Cookie」。
3. 浏览器询问站点权限时选择允许。
4. 查看抓取结果：名称、域名、登录相关标记、HttpOnly / Secure / 到期时间。
5. 确认勾选（默认只选登录相关项）→ 「发送到插件」。
6. 成功后会显示已发送的 Cookie 名称；可在插件设置里查看已接收记录或清除。

### 剪藏网页

1. 在网页上点击扩展图标 → 「剪藏为笔记」；或直接按 `Alt+Shift+C`。
2. 在剪藏编辑器里选择模板、目录、文件名、标签和属性。
3. 修改正文（可选）；如果页面有选中文本，可以只剪藏选区，或把它作为高亮。
4. 点击「保存到 Video Note Studio」，或复制 / 下载 / 用 Obsidian URI 打开。

> 视频页面保存后，可在插件命令面板运行「补全 Clippings 里的视频剪藏」来补时间戳。

## 模板变量

| 变量 | 含义 |
| --- | --- |
| `{{title}}` | 页面标题 |
| `{{url}}` | 页面地址（优先 canonical） |
| `{{content}}` | 提取后的正文 Markdown |
| `{{author}}` / `{{published}}` | 作者 / 发布时间 |
| `{{description}}` | 页面描述 |
| `{{site}}` / `{{domain}}` | 站点名称 / 域名 |
| `{{image}}` / `{{favicon}}` | 封面图 / 站点图标地址 |
| `{{selection}}` | 选中文本的纯文本 |
| `{{highlights}}` | 选中文本的引用块 |
| `{{tags}}` | 标签（正文里渲染为 `#标签`） |
| `{{date}}` / `{{date:YYYY-MM-DD}}` | 当前日期，可自定义格式 |
| `{{time}}` / `{{datetime}}` | 当前时间 |
| `{{wordCount}}` / `{{readingMinutes}}` | 字数 / 预计阅读分钟数 |
| `{{language}}` | 页面语言 |

属性（frontmatter）里每行写 `key: value`；值为空时不会写入。标签单独在编辑器里填，用逗号或空格分隔。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `activeTab` | 在你点击扩展时读取当前标签页，用于剪藏和识别站点 |
| `scripting` | 只在剪藏时把提取脚本注入当前页面 |
| `cookies` | 读取当前站点 Cookie（核心功能；仍需站点主机权限 + 用户确认） |
| `storage` | 保存模板、偏好、配对令牌、最近剪藏元数据（不保存 Cookie 值） |
| `contextMenus` | 右键菜单入口 |
| `clipboardWrite` | 复制 Markdown / Cookie 请求头（用户主动点击） |
| `notifications` | 右键菜单 / 快捷键操作失败或完成时提示 |
| 可选主机权限 | 在抓取 Cookie 或剪藏时按站点申请；安装时不默认拥有 |
| 本机 `127.0.0.1` | 配对时申请，用于连接本机 Video Note Studio 插件 |

扩展不申请 `tabs`、`history`、`bookmarks`、`webRequest`、`management` 等权限，也不使用远程代码。
Firefox manifest 的 `data_collection_permissions` 声明为 `none`：数据只在本机与用户自己的 Obsidian 插件之间流转，不传输到开发者或第三方服务器（与官方 Web Clipper / Cookie-Editor 的声明方式一致）。

## 数据与安全

- 只监听 `127.0.0.1`，不对外网开放。
- 所有写接口需要 Bearer 令牌；配对接口有频率限制（每 IP 每分钟 8 次）。
- 只允许 `chrome-extension://` / `moz-extension://` 来源的跨域请求；普通网页来源直接 403。
- Cookie 值只在「确认清单 → 发送」期间存在于内存；扩展本地存储不写入 Cookie 值。
- 插件端 `extensionBridgeToken` / `extensionPairingCode` / `extensionCookies` 与 API Key 一样通过 Electron `safeStorage` 加密落盘（拿不到系统钥匙串时按插件既有策略降级）。
- 剪藏路径会清理 `..`、绝对路径、非法字符；只允许写入 Obsidian 库内 Markdown 文件。
- 扩展没有分析、遥测、广告或远程 API；不绕过平台权限、付费墙或 DRM。

完整说明见 [PRIVACY.md](PRIVACY.md)。

## 目录结构

```
vns-browser-extension/
├─ src/
│  ├─ background/index.js       # service worker / event page：菜单、命令、注入、草稿
│  ├─ content/extractor.js      # 阅读模式提取 + 选区
│  ├─ lib/                      # browser / sites / cookies / markdown / templates / bridge / preview
│  ├─ popup/                    # 抓取面板
│  ├─ editor/                   # 剪藏编辑器
│  ├─ options/                  # 设置页
│  └─ ui/theme.css              # 共享主题
├─ tests/                       # Node 单元测试（117 项：模板 / 剪藏 / Cookie / 桥接 / 设置）
├─ scripts/                     # 构建、打包、E2E、截图、图标
├─ store/                       # 商店文案、隐私、截图、promo tile
├─ dist/                        # 构建产物与 zip（npm run package 生成）
└─ docs/screenshots/            # 自动 E2E 截图
```

## 开发与测试

```bash
npm test                 # 先 eslint 再跑 117 项单元测试（Node test runner）
npm run lint             # eslint：src/ + scripts/ + tests/（recommended + no-undef + no-unused-vars）
npm run build            # 构建 dist/chrome 与 dist/firefox
npm run lint:firefox     # web-ext lint（0 error / 0 warning）
npm run package          # 构建并生成商店 zip
node scripts/e2e.mjs     # Edge/Chromium E2E：配对 → Cookie 确认发送 → 剪藏 → 选项
```

真实插件联调（需要 Obsidian 正在运行、插件 ≥ 1.12.0、桥接开启）：

```bash
# 在插件设置里复制当前配对码
$env:VNS_PAIR_CODE="ABCDE-FGHJK"
node scripts/e2e-real.mjs
```

`scripts/e2e-real.mjs` 会临时写入一篇 `Clippings/_vns-e2e-*` 笔记并在结束时通过 Obsidian API 删除，同时清理测试 Cookie 记录。运行前请确认没有其他 E2E 实例占用 `27125`。

## 上架商店

- Chrome Web Store / Edge Add-ons：上传 `dist/vns-browser-extension-chrome-1.3.0.zip`。
- Firefox AMO：上传 `dist/vns-browser-extension-firefox-1.3.0.zip`（已通过 `web-ext lint`）。
- 商店文案、权限理由、隐私披露与提交清单见 [store/](store/)。

扩展已准备好可提交的包与素材，但**尚未代替你注册开发者账号或提交审核**；提交前需要：
1. 注册 Chrome Web Store / Edge Add-ons / Firefox AMO 开发者账号；
2. 把 [PRIVACY.md](PRIVACY.md) 托管到可公开访问的 URL，并填入商店的隐私政策字段；
3. 在商店后台按 [store/submission-checklist.md](store/submission-checklist.md) 填写权限理由与数据使用披露。

## 许可证

MIT，与 Video Note Studio 插件一致。

## 代码排查

2026-12-22 的全面代码排查、与 GitHub 同类实现（Obsidian Web Clipper / Cookie-Editor）的对比、已修复问题和剩余差距见 [docs/AUDIT.md](docs/AUDIT.md)。





## 1.2.0 新增

- **剪藏更稳**：按 8 MB 真实请求体预算图片，超出自动跳过并提示；Cookie 支持分区键（CHIPS/容器）、超长值截断警告与过期登录态识别。
- **模板更强**：新增 `{{#if 条件}}…{{else}}…{{/if}}`、`{{#unless 条件}}…{{/unless}}` 条件块与 `{{title|regex:/pattern/gi,替换}}` 正则过滤器；模板可设域名覆盖（`zhihu.com`、`*.example.com`），命中时优先于地址通配。
- **编辑与批注**：编辑器支持选目标语言翻译、追问长度可调（50–4000 字）；可将页面选区写成笔记引用块（带稳定锚点与来源回链），离线时暂存并在保存后写回。
- **历史与备份**：设置页新增剪藏历史（搜索标题/路径/网址/摘要、打开来源、清空）与设置 JSON 导出/导入（不导出配对令牌和 Cookie）。
- **阅读提取**：懒加载图片取真实地址；PDF 页面生成占位说明；正文提取采用更稳的密度评分。
- **范围补全与批量摘要**：补全剪藏时间戳前先预览，可选只处理当前一篇或 Clippings 目录（最多 15 篇）；批量剪藏后可勾选让 AI 生成整批中文摘要。
