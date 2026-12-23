# Video Note Studio 隐私政策 / Privacy Policy

生效日期：2026-12-22

适用于 **Video Note Studio** Obsidian 插件及 **Video Note Studio 剪藏与登录助手** 浏览器扩展（Chrome / Edge / Firefox）。

插件与扩展均为本地工具。开发者不运营接收用户数据的服务器，不收集、出售或共享你的个人数据。

## 处理的数据

仅在用户主动操作时处理：

- **Cookie**：点击「抓取当前网站 Cookie」并允许站点权限后读取；先展示名称、域名与安全属性，由用户勾选确认后发送到本机 Obsidian 插件。
- **网页内容**：点击剪藏后读取当前页面标题、正文、作者、时间、选中文本等，用于生成 Markdown 笔记。
- **设置与模板**：保存在浏览器本地；扩展本地存储不保存 Cookie 值或剪藏正文。
- **最近抓取记录**：只记录 Cookie 名称与站点，不记录值。

## 传输与存储

- 扩展只通过回环地址 `127.0.0.1` 与本机插件通信，不向远程服务器上传数据。
- 扩展不包含分析、遥测、广告或远程代码。
- 插件端 Cookie、API Key、扩展桥接令牌、配对码与扩展 Cookie 记录通过 Electron `safeStorage` 加密后保存。
- 剪藏笔记写入用户选择的 Obsidian 库目录。

## 共享与用途

不出售、不出租、不共享数据；不用于广告定向、信用评估或与核心功能无关的用途。

## 用户控制

可随时断开插件连接、重新生成配对码、清除扩展 Cookie 记录、撤销站点权限、清除扩展本地数据、删除笔记，或卸载扩展 / 插件。

## 安全

本机桥接只监听 `127.0.0.1`，写接口需要 Bearer 令牌，只允许扩展来源跨域请求；Cookie 抓取按站点申请权限并强制展示确认清单；剪藏路径过滤 `..` 与非法字符。

## 联系方式

GitHub Issues: https://github.com/FlowerSea111222/obsidian-video-note-studio/issues

请勿在公开 Issue 中粘贴 Cookie、API Key、配对码或私人笔记内容。

完整版本见仓库根目录 `PRIVACY.md`。
