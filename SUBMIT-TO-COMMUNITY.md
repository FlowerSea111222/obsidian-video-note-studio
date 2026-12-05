# 提交到 Obsidian 社区插件目录 — 复制粘贴清单

> 官方流程（已核对 docs.obsidian.md）：**不支持提 PR**，只能用 community.obsidian.md 的网站表单提交。
> 需要登录一个 Obsidian 账号，并绑定 GitHub 账号做仓库所有权验证。


## 发版约定（踩过的坑，务必照做）

- **tag 必须用裸版本号**：`1.1.2`，**不要写成 `v1.1.2`**。
  Obsidian 的插件更新器按 manifest 里的 version 直接拼下载地址
  `https://github.com/<repo>/releases/download/<version>/main.js`，
  带 `v` 前缀会 404，表现为「别的设备点了检查更新也没反应 / 更新失败」。
- **每次发版要传 4 个资产**：`manifest.json`、`main.js`、`styles.css`、`pdfjs.pack`。
  pdf.js 引擎已外置，缺 `pdfjs.pack` 时插件仍能装，但第一次打开 PDF 会去下载。
- 仓库根目录的 `manifest.json` / `main.js` / `styles.css` 也要和该版本一致（社区市场可能从根目录取）。
- `versions.json` 记录「插件版本 → 需要的 Obsidian 版本」，改动 minAppVersion 时同步。

## 入口

https://community.obsidian.md/plugins/new

## 填表内容（直接复制）

**Repository URL**
```
https://github.com/FlowerSea111222/obsidian-video-note-studio
```

**Description**（英文，目录站用英文展示更稳妥；Obsidian 限 250 字符，这条 245）
```
One native player for Bilibili, Douyin, web links and local files; paste-a-link to notes with clickable timestamps, subtitles or local Whisper, AI deep notes; batch-convert Douyin/Bilibili favorites; built-in PDF reader with select-copy and OCR.
```

**中文简介**（若表单允许中文，可替换上面；与 manifest.json 里的 description 保持同一句）
```
把视频和网页变成能检索的笔记：B站 / 抖音 / 公众号 / 网页链接与本地视频共用同一个原生播放器，支持时间戳、字幕或本地 Whisper 转录、AI 深度笔记、Canvas 拆解与拆书；抖音与 B站收藏可按收藏夹选片批量生成；内置 PDF 阅读器可选中复制，扫描件可 OCR。
```

> 这两句是 **1.0.1** 起的对外文案。仓库里的 `manifest.json` / `README.md` 已经改成中文那条；`community-plugins.json` 由 Obsidian Bot 从后台镜像生成，**改不到**，所以后台（community.obsidian.md → 插件详情 → Description）要手动同步成上面任一条，市场列表才会更新。

**Categories**
```
Video
Notes
Productivity
```

## 提交前自检（都已完成）

| 项 | 状态 |
| --- | --- |
| 仓库 public | ✅ |
| README.md | ✅ 含功能表、安装、依赖、限制 |
| LICENSE（MIT） | ✅ |
| manifest.json 在默认分支 HEAD | ✅ version 1.0.1 |
| Release tag = manifest version | ✅ 1.0.1 |
| Release 资产 main.js / manifest.json / styles.css | ✅ 三个齐全 |
| id 唯一且不含 obsidian | ✅ video-note-studio |
| 无默认热键、无 window.app、日志用 console.debug | ✅ |

## 已知会被审核挑的点（如被问，这样答）

1. **`isDesktopOnly: true`** — 插件用 `child_process` 调 yt-dlp/Python 做转录，桌面专属是真实需求，不是偷懒。
2. **B站 Cookie** — 只存本地 `data.json`，不上传；README 已写明。
3. **内嵌 asr_bridge.py（Base64）** — 因为官方安装器只下发三个文件，运行时落地到临时目录调用，不是隐藏二进制。
4. **分发包里内嵌了 pdf.js（Base64，约 2.6 MB，所以 `main.js` 合计约 3.7 MB）** — 用途是内置 PDF 阅读/选中复制/OCR，不是加密载荷。首次打开 PDF 时才解到插件目录的 `<插件目录>/pdfjs/`，解出的每个文件都做 **SHA-256 校验**（对不上不加载），全程不发网络请求、不上传文档；`pdfjs/` 删掉后下次使用会重新解。
5. **插件会起一个本机媒体服务（不是对外服务器）** — B站 CDN 校验 `Referer`、`<video>` 又带不了请求头，所以插件在播放期间起一个**只监听 `127.0.0.1`** 的 HTTP 服务：**每次会话随机生成令牌**，播放地址必须带令牌才能取流，请求头里**限制 Origin / 拒绝网页发起的跨域请求**，只放行 B站/抖音已知 CDN 域名，不是通用转发器；插件卸载即关闭。README 的「体积与安全说明」有同一段说明。

## 提交后

自动审核会给出提示项；改完代码 → 升版本 → 发新 Release 即可，无需重新提交。审核通过前只能手动安装。
