# 代码排查与同类实现对比（2026-12-22）

范围：`vns-browser-extension/` 全部扩展代码，以及插件端 `src/modules/72-extension-bridge.js`、相关设置与集成代码。  
方法：逐文件静态审查、权限/数据流核对、单元测试与 Chromium E2E、真实 Obsidian 插件联调，并对照 GitHub 上两个成熟实现。

## 参考项目

### 1. Obsidian Web Clipper（官方，`obsidianmd/obsidian-clipper` v1.8.6）

- 仓库：https://github.com/obsidianmd/obsidian-clipper
- 正文提取使用 **Defuddle**（`defuddle/full`），而不是自写 Readability。
- 模板引擎使用 **Knap**，支持过滤器、异步变量、selector / schema / prompt 变量。
- 保存到 Obsidian 的主路径：`obsidian://new?file=...&append/overwrite...`，内容较长时先复制到剪贴板，再传 `&clipboard`，并带一个短的 `content` 兜底；这与我们原先“整篇 Markdown 塞进 URI”的做法不同。
- 高亮/阅读模式是独立内容脚本 + 页面 overlay，支持选中文字高亮、元素高亮、高亮列表管理。
- Firefox manifest 的 `data_collection_permissions.required` 为 `["none"]`：它读取网页内容并发送到本机 Obsidian，但没有把数据传输到开发者/第三方服务器。
- 它不读取 Cookie，因此没有 `cookies` 权限；`host_permissions` 为 `<all_urls>`。

### 2. Cookie-Editor（`Moustachauve/cookie-editor` v1.13.0）

- 仓库：https://github.com/Moustachauve/cookie-editor
- 使用 `cookies.getAllCookieStores()` 找到当前 tab 所属的 cookie store，并把 `storeId` 传给 `cookies.getAll()`；这对 Firefox 多容器（Multi-Account Containers）是必要的。
- 读取/编辑 cookie 时同时处理 `partitionKey`、`sameSite`、`storeId`；Firefox 容器和 Safari 的 store 逻辑都有单独处理。
- 通过 `optional_host_permissions: ["<all_urls>"]` + 运行时 `permissions.request` 按站点申请权限；`permissionHandler` 会排除 `about:` / `chrome:` / `moz-extension:` 等不可授权 URL。
- Firefox manifest 的 `data_collection_permissions.required` 同样为 `["none"]`。

## 本次发现与处理

| # | 级别 | 发现 | 处理 |
| --- | --- | --- | --- |
| 1 | 中 | Firefox manifest 声明了 `authenticationInfo` / `websiteContent`，但数据只在本机浏览器与用户自己的 Obsidian 插件之间流转；官方 Web Clipper 与 Cookie-Editor 都声明 `none`。过度声明会让用户看到不必要的授权提示，也可能让审核质疑声明与数据流不一致。 | 改为 `["none"]`；同步更新 `store/firefox-listing.md` 与 `store/submission-checklist.md`，说明本机处理不构成开发者侧收集。 |
| 2 | 中 | Cookie 读取只按 `domain` 查询，没有传 `storeId`；Firefox 容器标签页里可能读到默认容器的 Cookie，而不是当前容器。 | `cookies.js` 新增 `resolveCookieStoreId(tabId)`，通过 `getAllCookieStores()` 找当前 tab 的 store；`readSiteCookies()` 支持 `storeId`，popup 传入。新增 `tests/cookies-api.test.mjs` 覆盖。 |
| 3 | 中 | “用 Obsidian 打开”把整篇 Markdown 拼进 `obsidian://new?content=...`；长文章在 Windows 上会超过 URI 长度限制。 | 对齐官方 Web Clipper：超过 6000 字符时先复制到剪贴板并传 `&clipboard`，带短 `content` 兜底；支持 `append=true` / `overwrite=true`、`vault`、`silent=true`。 |
| 4 | 低 | 正文提取时以 `- ` / `+ ` 开头的普通文本可能被 Markdown 解析成列表；预览渲染的占位符对 NUL 字符不够健壮。 | 文本转义增加 `-` / `+`；预览 `escapeHtml` 先移除 NUL。现有测试全部通过。 |
| 5 | 低 | 插件端通用站点 Cookie 记录（`site:<hostname>`）理论上有无限增长风险。 | `_saveCookies` 对 generic 条目保留最新 50 个，超出按 `updatedAt` 删除最旧项。 |
| 6 | 低 | 扩展设置页的“关于”链接指向 GitHub `PRIVACY.md`，若仓库未公开或路径变化会失效。 | 已新增根目录 `PRIVACY.md`，并在扩展目录放置副本；上架前仍需把公开 URL 填入商店后台。 |

## 2026-12-23 追加：YouTube Cookie 精简\n\n- 抓取后默认只展示并勾选每个平台的核心登录 Cookie（YouTube 12 个：SID/HSID/SSID/APISID/SAPISID/LOGIN_INFO/__Secure-1PSID/__Secure-3PSID/__Secure-1PAPISID/__Secure-3PAPISID/__Secure-1PSIDTS/__Secure-3PSIDTS），不再把 PREF / VISITOR_INFO1_LIVE / VISITOR_PRIVACY_METADATA 等 30 多个跟踪 Cookie 混进默认清单。\n- 取消勾选「只选登录相关」仍可查看全部 Cookie 并手动勾选；「复制请求头」和插件发送只使用勾选的 Cookie。\n- 已知平台使用 `CORE_LOGIN_COOKIES[siteId]`；通用网站继续按 `session/token/sid/auth/csrf` 启发式识别。\n- 验证：新增 `scripts/cookie-qa.mjs`，在真实 Edge 中注入 27 个 YouTube Cookie，默认显示 12 个核心登录 Cookie，取消勾选后显示全部 27 个。\n\n## 未改动的已知差距

| 差距 | 说明 | 建议 |
| --- | --- | --- |
| 正文提取器 | 我们使用自写阅读模式打分 + HTML→Markdown；官方使用 Defuddle，复杂页面（新闻、论坛、嵌套组件）通常更稳。 | 后续可引入 `defuddle/full` 作为主提取器，保留当前实现作为 fallback；需要增加包体并重跑全部 E2E。 |
| 模板引擎 | 我们支持常用变量和 `trim/slice/default/replace/upper/lower/truncate/strip` 等过滤器；官方 Knap 还支持 selector / schema / prompt / 异步变量。 | 如果用户需要“从页面 CSS 选择器抓字段”，再扩展模板 DSL；当前对普通文章、视频页已够用。 |
| 页面内高亮 | 当前支持“选中文本 → 剪藏选区 / 作为高亮引用”，没有官方那种页面内多段高亮 overlay 和高亮管理器。 | 需要新增 content script + 页面标记存储 + 清除命令；本次排查未加入，避免扩大改动面。 |
| 阅读模式 | 官方有独立 reader view；我们只有剪藏编辑器里的预览。 | 可作为后续功能。 |
| Firefox 运行时 | 包已通过 `web-ext lint`（0 error / 0 warning），但本环境没有 Firefox，未做容器/真实页面 E2E。 | 在 Firefox 上手动验证：容器标签页抓 Cookie、可选主机权限提示、剪藏保存。 |
| Cookie 分区 | 未捕获 CHIPS `partitionKey`；这类 Cookie 脱离原 top-level site 通常也不可用。 | 如遇登录态缺失，再评估是否按 `partitionKey` 保存并在插件端回放。 |
| 商店提交 | 包、截图、文案、隐私政策已准备；开发者账号、公开隐私 URL、提交审核仍需人工完成。 | 见 `store/submission-checklist.md`。 |

## 验证结果（本次排查后）

- `npm test`：**47 项通过**（含 storeId 与 YouTube 核心 Cookie 过滤测试）。
- `npm run lint:firefox`：**0 error / 0 warning**。
- `npm run package`：Chrome / Firefox / source 三个 zip 正常生成。
- `node scripts/e2e.mjs`：Edge/Chromium 端到端通过（配对、Cookie 确认发送、剪藏、选区、选项）。
- `node scripts/e2e-real.mjs`：真实 Obsidian 插件联调通过（Cookie 写入真实设置、剪藏写入真实库并清理）。
- 插件 `npm test`：通过（含 `tests/extension-bridge.cjs`）。

## 结论

扩展的核心数据流、权限边界与桥接鉴权没有发现需要立即阻断发布的高危问题。本次修复集中在跨浏览器兼容（Firefox 容器 / 数据声明）、长文 URI 可靠性、Markdown 边界和存储上限。  
与官方 Web Clipper 相比，最大差距是 Defuddle 提取质量与页面内高亮/阅读模式；与 Cookie-Editor 相比，本次已补齐 cookie store 维度，但仍未处理 CHIPS partitionKey。  
商店上架前请优先在真实 Firefox 上做一次手动冒烟，并把隐私政策公开托管。


