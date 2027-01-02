# Video Note Studio

**English** — Video Note Studio is an Obsidian plugin that turns videos, web pages, PDFs and e-books into searchable, timestamped notes. Paste a link once and keep writing while you watch: platform subtitles, local Whisper or optional cloud speech recognition, and local OCR pick up where the previous step stops, producing timestamped outlines, key concepts and transcripts. **One note per link** — regenerating replaces only the plugin's auto-generated section and never touches anything written by hand. It bundles a native player pane for Bilibili, Douyin, WeChat official accounts, Baidu Netdisk, web pages, local videos and PDFs, plus batch import for Douyin / Bilibili favorites, a cross-note knowledge base, concept indexes and optional AI notes. Desktop only (Windows / macOS / Linux); credentials are stored in the OS keychain and the local media server listens on `127.0.0.1` only. Full English documentation: [README.en.md](README.en.md).

> 把 B站 / 抖音 / 公众号 / 网盘 / 网页与本地视频，连同 PDF 和电子书，收进同一个可检索的 Obsidian 知识库。

一个独立的原生播放器窗格，加一套自动笔记流水线：贴一次链接就能边看边写，字幕、语音识别、画面 OCR 按可用顺序接上，产出带时间戳的要点、概念与逐字稿。**同一链接只保留一篇笔记**；重新生成只覆盖插件自动区段，手写内容永远不动。

### 核心亮点

- **一个播放器，覆盖全部来源**：B站（分 P / 合集选集 / 画质）、抖音直链、公众号、网页、百度网盘、本地视频与 PDF，共用同一套控制条、快捷键、倍速与时间戳面板；播放器占用可拖动的独立窗格，与笔记并排，不塞进正文。
- **字幕优先，转录兜底**：有平台字幕就直接挂成 WebVTT 字幕轨；没有则用本地 Whisper（可选 GPU + large-v3），或切云端硅基流动 / 豆包语音；无声视频还能本地 OCR 读画面与烧录字幕，不消耗模型 token。
- **笔记能回到视频**：每个要点带时间戳，点一下跳回对应秒数；逐字稿侧栏可搜索、播放跟随、跨行复制。
- **收藏与文件批量入库**：抖音 / B站收藏夹卡片墙选片、跨收藏夹批量队列、目录监听自动转录；知识库跨笔记检索与问答，概念词条自动汇总成索引。
- **AI 与扩展都是可选项**：任意 OpenAI 兼容模型或本机 magpie 网关可做深度笔记、翻译、校对、拆书与 Canvas；不配模型也能播放、转录、打时间戳。
- **本地优先，凭据加密**：媒体服务只监听 `127.0.0.1` 且带会话随机令牌；API Key / Cookie 经系统钥匙串加密落盘；PDF 引擎按需解包并做 SHA-256 校验。

### 30 秒上手

1. 安装并启用插件，命令面板运行 `打开视频播放器窗口`，在顶栏粘贴链接或选本地文件。
2. 点 `⏱ 时间戳` 把当前进度写进笔记；运行 `贴链接生成笔记` 得到带时间戳的要点与逐字稿。
3. 需要 AI 摘要或本机转录时，再去设置里配模型 API，或一键装 Python 依赖与 Whisper 模型（见下方 [开箱即用清单](#开箱即用清单)）。

![Video Note Studio：左侧笔记与要点，右侧原生播放器与概要 / 时间戳面板](docs/screenshots/main.png)

**English**：[README.en.md](README.en.md) · **完整说明**：见下方 [功能](#功能) 与 [SETTINGS.md](SETTINGS.md) · **遇到问题 / 提需求**：[GitHub Issues](https://github.com/FlowerSea111222/obsidian-video-note-studio/issues)（请附 Obsidian 版本、插件版本、复现步骤；设置 → 支持与反馈 →「复制诊断信息」可直接粘上）。

## 体积与安全说明

- **按需取，不用 `npm install`**：必需文件为 `main.js`（含转录脚本与二维码库）、`styles.css`、`manifest.json` 与 PDF 引擎包 `pdfjs.pack`，精确体积见下方事实块；`pdfjs.pack` 只有首次打开 PDF 才解到 `<插件目录>/pdfjs/`。HLS 退路 `hls.light.min.js` 为可选文件（新版 Obsidian 内核自带 HLS，老内核才需要；插件目录缺它时会自动从仓库下载并做 SHA-256 校验）。
- **PDF 引擎按需落地并校验**：首次打开 PDF 时才把内嵌的 pdf.js 解到插件目录（`<插件目录>/pdfjs/`），解出后逐个做 **SHA-256 校验**，不匹配不加载；`pdfjs/` 随时可删，下次使用会重新解。
- **本机媒体服务只监听 `127.0.0.1`**：B站 CDN 不给 `Referer` 就 403、而 `<video>` 带不了请求头，所以插件起一个仅绑定回环地址的媒体服务；**每次会话生成随机令牌**，播放地址必须带令牌才能取流，并**拒绝来自网页的跨域请求**；不对外网开放，卸载即关闭。
- **浏览器扩展桥接只监听 `127.0.0.1`，且默认关闭**：用到浏览器扩展时到 设置 → 平台登录情况 里开启，开启后配套扩展用插件设置里的配对码换取 Bearer 令牌，只允许 `chrome-extension://` / `moz-extension://` 来源；Cookie 先由扩展展示清单、用户确认后才发送；令牌、配对码与扩展 Cookie 和 API Key 一样经 `safeStorage` 加密落盘，卸载即关闭。

## 合规披露（远程服务与 vault 外文件访问）

按 Obsidian 开发者政策集中列出本插件的外部访问与用途：

| 类别 | 具体用途 | 触发条件与边界 |
| --- | --- | --- |
| 远程视频 / 网页服务 | B站、抖音、YouTube、TikTok、百度网盘、公众号及任意粘贴的网页链接 | 解析直链、字幕、封面与正文；仅在用户主动粘贴链接、播放或同步自己的收藏时访问 |
| 云端语音识别 | 硅基流动（`api.siliconflow.cn`）、豆包语音（`openspeech.bytedance.com`） | 默认关闭；仅在设置里切到「云端识别」并弹窗确认后上传音频，失败不回退本地 |
| 模型 API | 用户自填的 OpenAI 兼容 Base URL，或本机 magpie 网关 | 仅 AI 摘要 / 校对 / 翻译 / 拆书 / 知识库问答时请求；密钥经系统钥匙串加密落盘 |
| 本机媒体服务 | `127.0.0.1` 随机端口 | B站 / 抖音 CDN 需要 `Referer` 而 `<video>` 带不了请求头；带每次会话随机令牌、拒绝网页跨域请求，卸载即关闭 |
| 浏览器扩展桥接 | `127.0.0.1`，仅放行 `chrome-extension://` / `moz-extension://` | 默认关闭；用于抓取登录 Cookie 与网页剪藏，Cookie 先展示清单、用户确认后才发送 |
| vault 外文件读写 | `<插件目录>/pdfjs/`、临时音频与抽帧文件、`~/.vns/cloud-asr-tmp/`、`~/.vns/watch-state.json`、用户选择的本地音视频目录、Python / Whisper / yt-dlp / ffmpeg 可执行文件 | 用于内置 PDF 引擎解包校验、本地转录与抽帧、目录监听与批量队列状态持久化；不修改其它 vault 外文件 |
| 外部进程 | `python`、`yt-dlp`、`ffmpeg`、`ffprobe` | 仅本地转录 / 音频转码 / 抽帧时调用，由用户在设置里一键安装或自行指定路径 |

无客户端遥测、无动态广告、不混淆代码、不自我更新；依赖与许可证见 [LICENSE](LICENSE) 与 `*-LICENSE.txt`。

## 三类入口，一个播放器

抖音收藏夹点卡片、抖音分享链接（含 `v.douyin.com` 短链、`?modal_id=` 这类分享形态）、B站链接，最后都落到同一个原生播放器上：

- 控制条：播放/暂停、进度拖拽、竖向音量条、`1.0x` 倍速、画质（B站）、全屏；播放中鼠标静止 2.6 秒自动隐藏 UI，移动即回；
- 键盘与鼠标：默认键盘 空格/K 播放暂停、←/→ ±5 秒、↑/↓ 音量、M 静音、F 全屏（焦点在播放器内时生效）；默认鼠标 单击 播放/暂停、双击 全屏（280ms 内两次点击只算双击，不会触发两次单击）。可在 设置 → 播放与阅读 → 播放器快捷键 里为每个动作分别配置键盘快捷键和鼠标单击/双击，互不覆盖；长按 ←/→ 为快退 / 倍速快进（开关与倍数也在同一分组设置里），松开恢复正常；
- 原页切换：B站 有「B站原页」（弹幕），切换保留进度；抖音只走直链原生播放；
- 下方面板：概要 + 章节 + 时间戳，点任意一条跳转。

B站 CDN 不给 `Referer` 就 403，而 `<video>` 的请求带不了请求头，所以插件内起了一个**只监听 `127.0.0.1` 的媒体代理**：按 Range 透传、只放行已知 CDN 域名、卸载即关闭，播放地址不会外泄。

## 功能

| 能力 | 怎么用 |
| --- | --- |
| 链接视频 / 本地视频播放 | 命令 `打开视频播放器窗口` → 顶栏粘链接，或点「本地文件」 |
| 百度网盘直连播放 | 贴分享链接（含提取码）即可：自己的分享直接在插件播放器里完整播放（倍速、拖动、时间戳、转写都可用）；网盘在线播放的地址栏链接也能贴，可写进笔记 `source` |
| 无声视频的笔记（画面 / 字幕） | 命令 `读画面文字`：按画面变化抽帧，用**本地 OCR**（rapidocr）读整幅画面的字，产出带时间戳的章节/要点，0 token；`字幕转写`：画面里烧着字幕的视频，逐帧抄字幕条得到带时间戳的逐字稿。两条路都只在本机跑 |
| B站 / 抖音 / 公众号 / 网盘 / 网页 → 笔记 | 命令 `贴链接生成笔记`、`从剪贴板链接生成笔记` |
| 时间戳 | 播放器里点 `⏱ 时间戳`，写进绑定笔记 |
| 播放器位置 | 设置里可选 分屏 / 新标签页 / 独立窗口 |
| 工作台（侧栏唯一入口） | 左侧图标打开：贴链接（▶ 打开播放器 / 生成笔记）、我的收藏（抖音 / B站）、知识库、批量队列、概念词条、任务中心（任务进度 + 失败清单）都从这里进 |
| 抖音收藏 → 笔记 | 工作台「我的收藏」或命令 `抖音：同步收藏到笔记`：读收藏夹、按分类落盘、`douyin_id` 去重、增量与定时同步；另有**卡片墙选片**（封面墙、筛选/搜索/排序、按收藏夹切换） |
| 知识库 | 工作台「知识库」或命令 `知识库：搜索与问答`：跨视频笔记与逐字稿检索（高亮摘要 / 打开笔记 / `▶` 直接跳到视频时间点，记住上次查询、结果可「显示更多」）；`问模型` 只依据检索片段回答并给编号来源，答案可复制或插入当前笔记；**二期**：设置里可包含全部笔记（默认只视频笔记）、按目录包含/排除，可选语义检索（`/embeddings` 向量 + 关键词混合，不支持时自动退回关键词并提示；查询向量缓存 + 指数退避） |
| 批量队列 | 工作台「批量队列」或命令 `批量队列（跨收藏夹统一转录/生成）`：抖音 + B站收藏合成一条队列（B站 2 路并发读取 + 进度、结果缓存 30 分钟），串行限速（普通 2 秒 / B站 3 秒固定间隔 + 0.7–1.3 倍抖动，不在设置页提供调节），暂停 / 重启后可继续（启动有续跑提醒），失败可重试（状态存 `.vns/batch-queue.json`） |
| 目录监听自动转笔记 | 设置 → 笔记 → 知识库、批量队列与目录监听 里填本机文件夹并打开监听（每 15 秒扫一次，可选递归 3 层与自定义扩展名）：新视频 / 音频自动本地转录并生成笔记到收件箱；落盘 4 秒稳定窗口、>2 GB 不自动转、失败 10 分钟/1 小时退避重试 3 次；命令「立即扫描一次 / 开始停止 / 清空处理记录」 |
| 概念词条（知识图谱） | 工作台「概念词条」或命令 `生成概念词条（知识图谱）`：把各视频笔记「关键概念」按术语汇总成 `_meta/概念/<术语>.md` 并生成 `_meta/概念索引.md`；按笔记 mtime:size 增量重读，术语消失后旧词条保留并在索引底部单列 |
| B站收藏夹 → 笔记 | 工作台「我的收藏」→ B站 或命令 `B站收藏夹：打开选片界面`：读账号的收藏夹列表与分页内容，封面墙选片、搜索排序、多选批量生成；**播放用同一个原生播放器**；笔记只有单层目录：有具体收藏夹名 → 库根目录同名文件夹，默认收藏夹 / 未分类 → `Clippings`（不再套「B站收藏 / 账号 / 收藏笔记目录」） |
| PDF 阅读（可选中复制） | 播放器里填磁盘 PDF 路径（或「本地文件」选中 PDF）：内置 pdf.js 渲染，拖选文字即浮出「复制」气泡，也可 `Ctrl+C`、`复制本页`、`复制全文` |
| whisper.cpp 本地转录（可选） | 设置 → 转录与环境 → 语音识别引擎选「whisper.cpp 本地转录」：填本机 `whisper-cli` 路径、GGML 模型路径（如 `ggml-small.bin` / `ggml-large-v3.bin`）与语言（自动/中文/English 等）；Apple Silicon 可开 Metal；逐段识别带时间戳回填。默认仍是 faster-whisper；失败只报错不静默回退 |
| 本地转录 | 无字幕时用本机 Whisper（可选 GPU + large-v3），设置里可一键装 Python 依赖、下载模型；支持热词表与转录后校对 |
| 云端转录（可选） | 设置 → 转录与环境 → 云端语音识别 可选**硅基流动**（OpenAI 兼容 `/audio/transcriptions`，默认 `Qwen/Qwen3-ASR-1.7B`，有服务端时间就用；只返回整段文字时按静音切块约 20 秒并推算时间）或**豆包语音**（录音文件识别极速版，`/auc/bigmodel/recognize/flash`，服务端返回逐句毫秒时间）；自备 API Key，经 `safeStorage` 独立加密，与 LLM Key 互不影响；首次切换会提示音频将上传第三方；默认仍是本地 Whisper，云端失败会明确报错、**不会悄悄改跑本地**；OpenAI 兼容自定义地址仅预留入口 |
| AI 深度笔记 | 生成 概要 / 要点（带时间戳）/ 关键概念 / 金句，长视频分段提炼不截断；模型可单独指定，同一视频重复生成直接复用缓存 |
| 翻译 / OCR / Canvas / 拆书 | 自动翻译、本地 OCR（画面文字 / 图片 / 扫描件）、把笔记拆成 Canvas 白板（已存在就在原文件上更新，保留你加的节点）、epub/txt/md 拆书 |
| B站选集 / 字幕轨 | 多 P 视频在操作栏出现选集下拉，按集解析直链、一集一篇笔记；平台字幕落成 WebVTT（`.vns/subs/`）并自动挂成字幕轨，「字幕」按钮可开关。已有笔记时「生成笔记」变成「重新生成笔记」，只替换 `<!-- vns:auto -->` 区段，覆盖前备份到 `.vns/backup/` |
| 逐字稿侧栏（字幕） | 播放器控制栏 `逐字稿` 按钮：右侧栏可拖宽（24–60%，记住开关和宽度）、搜索高亮（`Enter` / `Shift+Enter` 上下一处）、播放时自动跟随（手动滚动暂停，「回到当前句」恢复）、拖选跨行复制为纯文本（自动略过时间戳）；全屏时保留侧栏与打时间戳入口，播放器阅读视图不显示 |
| B站扫码登录 | 播放器或设置里点「B站登录」，手机扫码；登录后可用账号画质 |
| magpie 本地网关 | 设置里开「使用 magpie 路由」，走本机网关，无需 API Key |
| 简繁统一 | 转录/摘要/翻译/拆书统一输出简体（Whisper 经 OpenCC） |
| Web Clipper 兼容 | 沿用 `source/created` 属性约定（不再自动写 `tags: clippings` 标签）；另有命令补全旧剪藏 |
| 浏览器扩展（Chrome / Edge / Firefox） | 配套扩展在 `vns-browser-extension/`：抓取 YouTube / B站 / 抖音 / TikTok / 知乎 / 百度网盘 / 公众号 / 微博 / 小红书 / X 及任意网站的登录 Cookie（先展示清单再确认发送）；按 Obsidian Web Clipper 的模板 / 属性 / 正文变量方式剪藏网页；数据只经 `127.0.0.1` 本机桥接流转。安装：设置 → 平台登录情况 → 浏览器扩展，先打开「浏览器扩展桥接」开关，再复制配对码 |
| 使用习惯 | 自动统计命令频次，一条命令导出成笔记 |
| 分享短链解析 | `v.douyin.com`、`b23.tv` 自动展开；整段分享文案也能抠出链接 |

## 截图

| 播放器窗格：概要 + 时间戳 | 生成的笔记（要点 / 概念 / 正文） |
| --- | --- |
| ![播放器窗格](docs/screenshots/player.png) | ![生成的笔记](docs/screenshots/note.png) |

![播放器下方的概要 / 时间戳面板](docs/screenshots/timestamps.png)

## 安装（手动）

1. 把 `manifest.json`、`main.js`、`styles.css` 放进 `你的vault/.obsidian/plugins/video-note-studio/`（社区市场安装可跳过）
2. Obsidian → 设置 → 第三方插件 → 关闭安全模式 → 启用 **Video Note Studio**
3. 想要「本机转录」就再去设置里点两下：**「Python 依赖 → 安装/更新」**（装 faster-whisper / opencc / yt-dlp）→ **「语音模型文件 → 下载模型」**（下 large-v3 约 3 GB，可断点续传）；不想装本地环境可以改用「云端语音识别」（硅基流动 / 豆包语音，需自备 API Key）。
4. 想要 AI 摘要 / 校对 / 翻译 / 拆书，填一个 OpenAI 兼容的 Base URL + Key（或开 magpie 路由走本机网关），点「测试模型连接」确认可用

只播放视频、只贴链接转笔记，可以跳过 3、4 步。

## 开箱即用清单

| 想做的事 | 需要准备 |
| --- | --- |
| 播放链接视频 / 本地视频 / 打时间戳 | 什么都不用装 |
| 贴链接生成笔记（含 B站/抖音/公众号/网盘/网页） | 什么都不用装 |
| 视频没有字幕时本机转录、生成时间戳要点 | 设置里点「安装/更新」+「下载模型」 |
| GPU 加速转录（NVIDIA） | 再点「安装 GPU 加速」 |
| AI 摘要 / 深度笔记 / 校对 / 翻译 / OCR / 拆书 / Canvas | 一个模型 API（或本机 magpie 网关） |

## 外部依赖

| 依赖 | 用途 | 是否必需 | 怎么装 |
| --- | --- | --- | --- |
| Python 3.11+ 与 `faster-whisper`、`opencc` | 本机语音转录 | 转录才需要 | 设置 →「Python 依赖」→「安装/更新」，自动 pip 安装 |
| Whisper 模型文件（tiny…large-v3） | 转录权重，76 MB–3 GB | 转录才需要 | 设置 →「语音模型文件」→「下载模型」；不下载也行，首次转录自动联网拉取 |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | 抓 B站/YouTube 字幕与音频 | 转录才需要 | 随「安装/更新」一起 pip 装；也可用设置里的「yt-dlp 路径」指向已有 exe |
| OpenAI 兼容模型 API（或本机 magpie 网关） | 摘要 / 校对 / 翻译 / OCR / 拆书 | 摘要类功能需要 | 设置里填 Base URL + Key + 模型名，点「测试模型连接」验证 |
| NVIDIA CUDA 运行库（可选） | GPU 转录加速，约 1 GB | 可选 | 设置 →「Python 依赖」→「安装 GPU 加速」 |

插件本体分发 `main.js` / `manifest.json` / `styles.css` / `pdfjs.pack`（后者是 PDF 引擎，社区安装时一起放插件目录；可选再放 `hls.light.min.js` 给老内核放 HLS）。转录脚本与二维码库内嵌在 `main.js` 里，不需要额外依赖、也不用 `npm install`。PDF 引擎在**首次打开 PDF 时**才解到插件目录的 `pdfjs/`，解出后按 **SHA-256 校验**；媒体服务只监听 `127.0.0.1`、带每次会话随机生成的令牌。ffmpeg 仅 yt-dlp 的音频场景需要，本插件不直接调用。

## 模型接入（两种方式）

| 方式 | 适合谁 | 怎么配 | 密钥存哪 |
| --- | --- | --- | --- |
| magpie 网关 | 本机已经跑着 magpie | 打开「使用 magpie 路由」，填地址、选模型 | 不涉及密钥 |
| 直连服务商 API | 手上有 DeepSeek / OpenAI / 通义等 key | Base URL + 粘贴 API Key + 选模型 | 系统钥匙串加密后存 `data.json`（密文） |

- 两套配置在设置页**始终都能看到、都能填**；都填时优先走 magpie，关掉「使用 magpie 路由」就切回直连。
- API Key 用 Electron `safeStorage` 加密（Windows 走 DPAPI、macOS 走钥匙串、Linux 走 libsecret），只有当前系统账户能解。`data.json` 里只有 `vns_enc_v1:` 开头的密文，插件不会把它上传到任何服务器，设置页也不回显明文。
- 粘贴后点「保存」即加密落盘；点「清除」删掉本机密文。换机器或重装系统后旧密文解不开，重新粘贴一次即可。
- 拿不到系统钥匙串的环境（例如移动端）会拒绝保存密钥，只在本次运行的内存里使用，不会退化成明文写盘。

## 时间戳跳转播放

笔记里生成的每一行都是 `- [0:29](obsidian://vns?u=…&t=29)`：

- 在**阅读视图**里单击时间戳 → 插件打开播放器窗口（或复用已开的那个），加载这个链接并跳到 29 秒开始播。
- 在**编辑/实时预览**里，Obsidian 默认要把链接当作普通文本编辑，需要 `Ctrl/Cmd + 单击`（或临时切到阅读视图）。
- 设置里可切换「时间戳点击行为」：`在播放器里跳转播放`（默认，走 `obsidian://vns`）或 `打开网页定位`（写成 B站/YouTube 的 `?t=` 链接）。

各平台定位方式：

| 类型 | 定位实现 |
| --- | --- |
| 本地视频 / 直链 mp4 | 直接设置 `<video>.currentTime` 并播放 |
| YouTube | 通过官方 iframe `postMessage` 发 `seekTo` |
| B站 | 播放器不对外暴露 seek 接口，改为带 `&t=秒&autoplay=1` 重载 iframe（实测 `t` 参数生效） |
| 抖音 | 在 `webview` 里执行 JS 设置 `video.currentTime`，进度按 1 秒轮询回读 |
| 网页 / 网盘 | 无时间轴，链接照旧指向原文 |

> 实测依据：`player.bilibili.com/player.html?...&autoplay=0&t=60` 加载后 `video.currentTime === 60`，说明 B站 播放器确实认 `t` 参数。

### 播放器逐字稿侧栏

- 控制栏「逐字稿」按钮展开右侧栏；拖动左缘分隔线调整宽度（24–60%，聚焦后左右方向键也能调），开关和宽度记进设置。
- 搜索框即时高亮所有匹配，`Enter` / `Shift+Enter` 在上一个 / 下一个命中之间跳；点字幕行跳到该句开始播放。
- 播放时自动跟随并高亮当前句；滚轮或拖选会让跟随暂停，点「回到当前句」恢复。
- 拖选多行字幕复制得到纯文本（每行一句、自动略过时间戳）；全屏时侧栏与打时间戳入口仍在。
- 换成另一条视频时搜索框与高亮清空；阅读视图（B站 / 公众号原文）不显示侧栏。



## 抖音怎么用

抖音把 `X-Frame-Options` + JS 反嵌一起上，`iframe` 和内嵌 API 全部报废（官方 `open.douyin.com/player` 只给 SDK 演示页），所以插件换成 **Electron `webview`**：它是独立 guest 进程，天然绕过这些限制。

1. 粘贴 `v.douyin.com/…` 短链或 `douyin.com/video/<id>` → 默认先取**播放直链**，用原生播放器起播（秒开，不加载整个页面）；取不到就自动回退到 webview 官方播放页。
2. 直链模式的控制条：`▶/⏸`、进度拖拽、音量滑块、倍速、全屏，右侧曾有「抖音原页」按钮可与内嵌页互切（1.1.7 起内嵌原页模式已移除，只保留直链原生播放）。直链过期/加载失败会依次试备用直链（最多 6 条），全失败会重新解析一次，再不行才提示。抖音不再提供内嵌原页模式，也不再需要「裁切 / 沉浸 / 比例」那套控件。
3. 首次可能需要点一下页面里的播放键 / 登录（登录态存在 `persist:vns-douyin` 分区里，重启不丢）。
4. 页面里的 `<video>` 一就绪，插件就抓到 **播放直链 + Cookie**：直链给 Whisper 转录用（不再受 yt-dlp「需要新鲜 Cookie」的折磨），Cookie 给 yt-dlp 取标题/时长/点赞。
5. 点 `⏱ 打时间戳`、点笔记里的时间戳跳转，全部按播放器的真实进度走（直链模式读 `<video>.currentTime`，比原页更准）。
6. 命令面板 `抖音：打开页面抓取 Cookie` 可以单独刷新 Cookie。
7. 播放器顶部有**常驻控制条**：`⏸ 暂停 / ▶ 播放`、`−5s`、`+5s`、静音、音量滑条（百分比显示，音量会被记住、换视频自动应用）；键盘也能用：`空格`/`K` 暂停播放、`←/→` 快退快进 5 秒、`↑/↓` 音量 ±5%、`M` 静音（键位和鼠标单击/双击可在 设置 → 播放与阅读 → 播放器快捷键 分别自定义；长按 `←/→` 为倍速快退 / 快进，松开恢复）。
8. **收藏按分类同步**：`抖音：收藏同步` 弹窗里有「分类」下拉（全部收藏 + 你的各个收藏夹），选好后点「开始同步」，笔记只有单层目录：有具体收藏夹名 → 库根目录下的同名文件夹，默认收藏夹 / 未分类 / 全部收藏 → 统一进 `Clippings`（不再有父目录设置，也不会在下面再分 B站 / 抖音 / 账号小文件夹）。「刷新分类」按钮会临时切到收藏夹页读一次分类列表。卡片墙选片（`抖音：收藏选片`）同样支持按分类切换。

## 本地转录（asr_bridge.py）

B站 绝大多数视频没有 CC/AI 字幕，yt-dlp 只列得出弹幕流。所以插件带了一个本地转录桥（已内嵌进 `main.js`，不依赖额外文件）：

```
yt-dlp 下音频 → ffmpeg 解成 16 kHz PCM → faster-whisper 逐段识别 → OpenCC 简繁统一 → JSON 回给插件
```

- 文件：插件目录下的 `asr_bridge.py`（也内嵌在 `main.js` 里，官方安装器只装 `main.js`/`manifest.json`/`styles.css` 也能跑）
- 依赖：本机 Python 3 + `faster-whisper`（`pip install faster-whisper`），外加 `yt-dlp` 与 `ffmpeg`
- 设置项：`没有字幕时用本地 Whisper 转录`、`Python 路径`、`Whisper 模型`、`转录语言`
- 实测：4 分 54 秒的 B站 视频，`small` 模型在 CPU 上约 1 分钟出 29 行带时间戳文本

### 本地模型管理（任务槽位 + 可更新目录 + 探测门槛）

whisper.cpp 与 faster-whisper 这类本地引擎的更新换代不只是换权重：还要同时对上引擎、权重格式、硬件后端与适用参数。设置 → 转录与环境 → **本地模型管理** 把本机能力当成可管理的槽位：

- **三类任务槽位**：语音转录（whisper.cpp / faster-whisper）、屏幕文字 OCR（rapidocr / tesseract）、PDF 渲染（内置 pdf.js）。每个任务列出候选、当前选择、推荐与硬件适配提示；内置引擎不可卸载，也不会强制下载。
- **可更新目录**：目录数据来自 `models.local.json`（仓库根）随插件加载；内置副本兜底。点「更新本地模型目录」才会发起联网请求（10 分钟冷却，失败自动回退上次缓存或内置副本，不阻塞设置页），你手动点下载前不会下载任何权重。
- **探测与兼容性门槛**：目录更新只做候选推荐；新模型仍要你点「使用此模型」（本机已存在才可选）或「下载目录模型」。下载后校验 sha256（目录提供时）与大小，不通过会删除临时文件；不会把新候选自动换成当前引擎。
- **硬件自适应推荐**：探测本机 CPU 内存、CUDA 与 Apple Silicon Metal，按目录的硬件要求/适用场景给出「本机建议」与「推荐候选」；只是排序提示，不会覆盖你的选择。
- **显式选择锁定**：一旦你手动选过引擎、填过模型路径或点过「使用此模型」，目录怎么变都不会改它；推荐变化只给出提示（如「目录有更新」）。手动填的 GGML 路径优先级最高。想彻底恢复默认：把相应设置清空/切回 faster-whisper，或点目录里可用的「使用此模型」。

目录里没列出的手动路径仍可填写（手动 GGML 路径在任务槽位显示为手动候选项）；显式引擎如尚未选定模型会提示「还没有选定可用模型」。目录只含元数据，不含密钥与你的笔记内容。

## 云端转录（可选）

不想在本机装 Python / 下载 3 GB 的 Whisper 模型，可以在 **设置 → 转录与环境 → 云端语音识别** 把「语音识别引擎」切到「云端识别」。默认仍是本地 Whisper，云端关闭时行为与之前完全一致。

- **硅基流动**：接口 `POST {Base URL}/audio/transcriptions`（默认 `https://api.siliconflow.cn/v1`，multipart 上传），推荐模型 `Qwen/Qwen3-ASR-1.7B`，也可选 `FunAudioLLM/SenseVoiceSmall` 等。返回了片段就直接用服务端时间戳；只返回整段文字时会按静音切块（目标约 20 秒、单块最长 40 秒、并发 3）再按字数把文字摊到对应时间段——**这套时间是推算的，不如 Whisper 准**。
- **豆包语音（火山引擎）**：录音文件识别极速版，`POST {Base URL}/auc/bigmodel/recognize/flash`（默认 `https://openspeech.bytedance.com/api/v3`），模型 `bigmodel`（`show_utterances: true`）。API Key 是控制台里的**账单 UUID，不是 AK/SK**，需先在控制台开通极速版；返回 `result.utterances` 的毫秒时间戳会保留。长音频按约 300 秒切块（上限 540 秒），带超时与退避重试；`X-Api-Status-Code` `20000000` 成功、`20000003` 视为静音空结果，其它状态码会带上 `X-Api-Message` 原文并区分鉴权/未开通、额度不足、限流、格式不支持。
- **Key 与隐私**：两家 Key 各自填在对应输入框，经现有 `safeStorage` 加密落盘（拿不到系统钥匙串时不保存明文），不会覆盖模型 API Key。首次切到云端会弹窗确认「音频将上传到第三方语音服务」；未填 Key 或选了暂未实现的自定义地址时只给指引、不发请求。云端识别失败会明确报错并写进 `lastAsrError`，**绝不回退到本地 Whisper**。
- **音频准备**：下载与转码不加载本地识别模型；下载直链优先，需要时用 ffmpeg / ffprobe 转 16 kHz 单声道并估算静音（本机已有 16 kHz 单声道 WAV 时可直接走纯 JS 路径）；临时文件放在 `~/.vns/cloud-asr-tmp/`。长音频与试听成本由你自己的服务商账户承担。
- 识别后的热词表（作为术语提示）与转录后校对照常生效。测试覆盖的是协议与错误分支的离线 mock，**未使用真实 Key 做线上验证**。

## 已知限制（都是真的）

- **B站 多数视频没有 CC/AI 字幕**，`yt-dlp` 只能列出弹幕流；插件会自动回退到本地 Whisper 转录，需要本机装好 Python + faster-whisper（设置里可一键装）；也可在设置里切到云端识别（自备硅基流动 / 豆包语音 Key，音频会上传到第三方）。都没配时笔记会写明卡在哪一步，不给空壳。
- **B站 4K / HDR / 杜比**这类流可能解不了（优先挑 `avc1` 兼容流）；遇到花屏或黑屏就点「B站原页」。
- **抖音** 页面强依赖 JS，播放走「直链原生（优先）→ `webview` 官方页（兜底）」。直链有有效期，过期自动换备用地址，全失败回退原页；直链解析依赖插件内的抖音登录态（设置里 Cookie / 扫码），被风控时回退原页并提示，去原页扫码一次再试即可。
- **网盘**：分享链接会进内嵌浏览器；只有**你自己发的**分享能直连插件播放器（插件会在你网盘里找到同名文件再取流），别人的分享没有取流权限，未登录只有 90 秒试看。分片签名过期时会提示重新打开链接。
- **PDF 拆书** 未实现，请先转 txt/md/epub。
- **知识库「包含全部笔记」** 打开后普通 Markdown 也会进索引：笔记特别多时索引会很大（实测 3000 篇 / 96.8 MB 文本 → 97,185 个片段、索引约 109 MB、首次构建约 3 秒；1.10.1 起检索改用预处理 + 词→块倒排缓存，典型查询 0.32 秒、同一查询二次 0.014 秒、长问题 0.45 秒）；不需要时保持关闭，或用「只包含 / 排除这些目录」限制范围。**知识库语义检索** 需要模型接口支持 `/embeddings`（当前 magpie 路由里的 opencode 模型返回 400 不支持该协议），不支持时自动退回关键词检索并在状态行说明。
- **目录监听 / 批量队列** 依赖本地转录环境与账号登录；失败原因分别记录在 `.vns/watch-state.json` 与 `.vns/batch-queue.json`（队列失败也会进失败清单），不会静默丢任务。
- 桌面端专用：`child_process` 与 `readBinary` 依赖 Electron。
- 媒体服务只监听 `127.0.0.1` 的随机端口，插件卸载即释放；**每次会话生成随机令牌**，播放地址不带令牌取不到流，并**拒绝来自网页的跨域请求**；它只放行 B站/抖音 CDN 域名，不是通用转发器。
- PDF 引擎外置为 `pdfjs.pack`（约 3.3 MB，随插件一起分发）：首次阅读时解到 `<插件目录>/pdfjs/` 并做 SHA-256 校验，纯本地解码，不联网、不上传文档。

## 参考的开源项目

本插件为独立实现（未复制第三方代码），思路参考了：

- [aidenlx/media-extended](https://github.com/aidenlx/media-extended) —— 媒体播放 + 时间戳笔记的产品形态
- [larryxu001/video-transcript-obsidian-fetch](https://github.com/larryxu001/video-transcript-obsidian-fetch) —— 字幕优先、无字幕再转写的取舍
- [vancoder4-cyber/anycontent-obsidian-importer](https://github.com/vancoder4-cyber/anycontent-obsidian-importer) —— 多平台链接统一成 Markdown 的思路
- [DiTingAI/obsidian-aiditing](https://github.com/DiTingAI/obsidian-aiditing) —— B站 时间戳跳转的写法

直接内附的第三方代码只有一项：[hls.js](https://github.com/video-dev/hls.js)（Apache-2.0，见 `hls-js.LICENSE.txt`），作为老内核播放网盘 HLS 的退路，未做修改。

## 开发

仓库里**源码与分发产物都在**：`src/` 是可读源码，根目录的 `main.js` / `styles.css` / `manifest.json` / `pdfjs.pack` 是 `node build.mjs` 的产物，随每次发版同步（Obsidian 社区目录要求仓库根目录与 Release 版本一致）：

- `src/main.js` / `src/styles.css` —— 可读源码，改这里；
- `main.js` / `styles.css` / `pdfjs.pack` —— `node build.mjs` 生成的产物（社区分发与 `deploy.mjs` 都用它），**不要手改**，发布脚本会自动同步。

新电脑开工、环境重装、或想删掉目录重新拉取，按 **[SETUP.md](SETUP.md)** 一步步来。

```bash
npm install          # 只需一次（devDependency: esbuild）
npm run build        # src/main.js + src/styles.css → main.js + styles.css（压缩 + 产物自检）
npm test             # 358 项契约 + 213 条行为 + 联网 / 冒烟 / 抽帧 / 代理 / 加载 / 渲染 / 设置页
node deploy.mjs      # 同步到本机 Obsidian vault（用 OBSIDIAN_VAULT 覆盖路径）
npm run release      # build → test → 版本清单 → 推 main → 等 CI 绿 → 打 tag 发 Release
```

`npm run release` 是一条**带门禁**的链路：推完 main 会轮询这次提交的 GitHub Actions，只有全绿才创建 tag 与 Release（红灯时打印失败的 run 链接并退出，提交已经上去了但不会发版）。确实要绕过用 `node tools/release-github.mjs --skip-ci`，想给指定的历史提交补发版用 `--sha <提交>`。

社区分发需要 `main.js` / `manifest.json` / `styles.css`，外加 PDF 引擎包 `pdfjs.pack`（可选 `hls.light.min.js`，缺少时按需从仓库下载并校验）：二维码库与转录脚本（`asr_bridge.py`）内嵌在 `main.js` 里，运行时不需要额外的包外文件（`tests/dist-load.cjs` 每次都会验一遍引擎包能解开且校验通过）。

## UI 设计规范（改界面前必读）

仓库根目录的 [`DESIGN-SYSTEM.md`](DESIGN-SYSTEM.md) 是本插件 UI 的**唯一规范来源**。任何改动 `src/main.js` 界面层或 `src/styles.css` 的工作（含 AI 辅助开发）都必须先读它、按它执行，评审与验收以它为准。

规范里写了什么：

- **0. 六条硬规则** —— 违反即视为改坏：只用 Obsidian 官方 token、不写死颜色（视频画面叠加层除外）、不引第三方 CSS 框架、按钮与图标规格统一、新增控件先查现成组件、改完必须同步更新文档；
- **2. Token 体系** —— 插件自有 token 在 `src/styles.css` 第 0 节声明，取值一律来自 Obsidian 官方 `app.css`；含深/浅色实测值与「什么时候才该新增 token」；
- **3–8. 组件、布局、命名** —— 按钮、输入框、图标、菜单、弹窗、卡片、列表行、空/加载/错误态、z-index、动效的既有做法，以及现有组件索引（`src/styles.css` 章节对照）；
- **9. 新增功能实施手册** —— 新增设置项、按钮、视图、弹窗、卡片、图标、token、设置分区各自的分步做法与「别做什么」。

落地要求：

1. 改界面只动 `src/main.js` + `styles.css`，然后 `npm run build` 生成 `main.js`，**禁止手改产物**；
2. 新增任何可见控件前，先在 `DESIGN-SYSTEM.md` 第 8 章找现成组件；没有就按第 9 章加，并**同步更新规范文档与组件索引**；
3. `npm test` 必须全绿（含设置页渲染、三文件独立加载、130 项离线断言）；
4. UI 相关提交信息里注明对应的规范章节，方便回溯为什么这么写。

## License

MIT

## 抖音播放（直链原生）

抖音已经不走「内嵌网页 + 裁切/沉浸」那套了：播放器先解析作品直链，交给原生 `<video>` 播放——秒开，键盘、倍速、音量、全屏、进度拖拽全部是原生行为，画面完整不裁切。

- 直链失效时自动换备用直链（最多 6 条），仍失败会**重新解析一次**，再不行才提示；
- 彻底取不到直链时，播放区给出「在浏览器打开」按钮，不会再把抖音网页塞进播放器；
- 笔记正文里的播放器（````vns-player```` 代码块）同样是直链原生：渲染时现场解析，所以不会像写死的 mp4 链接那样过期；
- 收藏夹读取、Cookie 抓取仍然用后台隐藏的 webview，与播放无关。

<!-- vns:facts:start -->
> 下面这些数字由 `tools/gen-readme-facts.mjs` 从 `manifest.json` 与构建产物算出来，
> `npm test` 会校验它没过期（改体积/版本/设置项数量后记得跑 `npm run facts`）。

| 事实 | 数值 |
|---|---|
| 版本 | `1.13.13` |
| 必需分发文件 | 4352 KB（`main.js` 907 KB + `styles.css` 99 KB + `pdfjs.pack` 3.27 MB） |
| 含可选文件的完整分发 | 4.53 MB（另含 `hls.light.min.js`） |
| 设置项 | 127 个 |
| 命令面板条目 | 39 条 |
| 测试套件 | 20 个（契约 / 行为 / 冒烟 / 抽帧 / proxy / 渲染 / 加载 / 构建） |
<!-- vns:facts:end -->

## 更新日志

### 1.13.13（2027-01-02）本地模型管理：任务槽位、可更新本地模型目录与硬件自适应推荐
- 新增「本地模型管理」折叠面板：语音转录 / 屏幕 OCR / PDF 三类任务槽位，列出候选、当前、推荐与本机硬件建议。
- 新增可更新的本地模型目录（models.local.json，失败回退缓存/内置）；点击「更新本地模型目录」才联网，10 分钟冷却。
- 显式选择的引擎/模型（手动 GGML 路径、点过「使用此模型」或引擎切换）不会被目录更新覆盖，目录只给提示。
- 下载前校验地址/大小并在有目录 sha256 时校验哈希，失败清理临时文件；下载后仍需手动「使用此模型」，不自动切换。
- 设置页行为测试 33 条（本地模型卡渲染、目录刷新失败回退、显式选择锁定、完整性校验）。

### 1.13.12（2027-01-01）修复 whisper.cpp 自动识别：留空/相对路径可直接工作

- 修复留空程序路径时误把 `undefined` 当作文本显式路径的问题：程序路径留空会优先使用上次自动识别到的 `whisper-cli`（`whisperCppExeAuto`），否则现场递归查找本机 `~/.vns/whisper-cpp`（含 `bin/.../Release`）、PATH 与常见安装目录，自动选用真实 `whisper-cli.exe`。
- 「查找本机模型」按钮也会同步记录自动找到的程序路径；状态检查与转写沿用同一个解析结果，不再出现“程序找不到/退出码 1”的误报。
- 相对路径（如 `.\\bin\\whisper-cli.exe`）按当前目录解析、带引号自动去引号、只填 `whisper-cli` 或留空回退 PATH 的行为保持不变。
- whisper-cpp 行为测试增至 25 条，覆盖自动识别程序路径、无本机安装时明确报程序路径、缺引擎脚本时不崩溃且返回空；`npm test` / lint / typecheck 全绿。

### 1.13.11（2027-01-01）whisper.cpp 自动检索本地 GGML 模型，修复程序路径识别

- 修复 whisper.cpp 程序路径识别：相对路径（如 `.\\bin\\whisper-cli.exe`）按当前目录解析，带引号的路径自动去引号，裸命令名（如 `whisper-cli`）与留空交给 PATH；设置说明同步更新。
- 本地 GGML 模型自动检索（只读，不联网、不下载）：优先扫描 `~/.vns/whisper-cpp/models`、`~/.vns/whisper-cpp`、`~/.vns/models`、模型存放目录、`~/Downloads`、`~/Desktop`、`~/Documents` 及 macOS / Linux 的 Homebrew 等常见目录（最多三层），按与 faster-whisper 模型名的匹配度、体积大小与路径长度排序。
- 「GGML 模型路径」留空时不再一律报错：先使用上次自动检索到的路径（若文件仍在），否则现场扫描本机并记住第一个结果；手填路径始终优先。设置页新增「自动检索本地模型」按钮与「查找本机模型」即时结果，可一键填入并持久化到 `whisperCppModelAuto`。
- 行为测试新增程序路径解析、自动检索（纯函数与适配器配置校验）等用例，`npm test` 全量通过。

### 1.13.10（2027-01-01）设置页「支持与反馈」新增 GitHub 仓库直达按钮

- 支持与反馈卡片的操作行新增「去 GitHub 点 Star」按钮，使用系统浏览器打开仓库页，并新增设置页行为测试验证按键渲染与跳转地址。

### 1.13.9（2027-01-01）whisper.cpp 本地转录引擎（可选，与 faster-whisper 并存）

- 设置 → 转录与环境 → 语音识别引擎新增「whisper.cpp 本地转录」：可填写本机 `whisper-cli` 路径、GGML 模型路径（`ggml-small.bin` / `ggml-large-v3.bin` 等）、转录语言（自动 / 中文 / English 等），Apple Silicon 可选 Metal 加速；默认仍是本地 faster-whisper，云端硅基流动 / 豆包保持不变。
- whisper.cpp 走独立的 `whisper_cpp_engine.py` 调用本机 CLI，保留逐段识别、时间戳回填、简繁统一与校对链路；失败只写入明确错误并返回空结果，绝不悄悄回退到 faster-whisper 或替用户联网下载模型。
- 插件构建时同时内嵌 `asr_bridge.py` 与 `whisper_cpp_engine.py`；`ensureBridgeFile()` 会把两个脚本同步到桥接目录，无需手动复制。环境体检与「检测 whisper.cpp」按钮可校验程序、GGML 模型及版本。
- 新增离线/真实 CLI 行为测试（`tests/whisper-cpp.cjs`），`npm test` 一并运行；CI 环境无本机二进制时仅跳过真实转写用例，离线配置、解析与失败路径仍全部覆盖。

### 1.13.8（2026-12-30）扩展 1.2.0 配套：桥接批注 / 补全范围 / 图片预算与模板增强

- **配套扩展 1.3.0**：桥接 `/v1/note` 支持带引用笔记与追问（`kind:"ask"`、`cite:true`，返回 `citations` 编号来源），A7「## 引用 / ## 追问」有真实来源链接。
- 本机桥接新增批注、补全预览与范围执行、笔记存在检查接口；剪藏图片超 8MB 自动跳过并提示；配套浏览器扩展 1.2.0。
- **桥接协同与稳定性**：本机桥接新增 SSE 实时推送（`GET /v1/events`，配对令牌鉴权；`paired` / `clip-saved` / `annotation-written` / `settings-changed` / `revoked`），`/v1/status` 返回当前配对的扩展会话（名称 / 版本 / 配对时间），扩展弹窗与选项页显示会话并在插件重新配对后自动断开失效令牌；扩展 1.3.0 同时修复批量队列取消、高亮 SPA 路由同步与批注待写回队列。

### 1.13.7（2026-12-30）当前源码构建发布：重建 1.13.6 的 v2 产物、修复推送保护

- **重建完整 1.13.6 产物**：仓库存档的 1.13.6 Release 资产是更早的构建（`main.js` 880,320 字节 / `styles.css` 93,107 字节），与仓库 `main` 的源码不一致；本次用当前源码重新构建并发布 **`main.js` 853,499 字节 / `styles.css` 93,208 字节**，ASR 桥改为 gzip 压缩内嵌（约 15.6 KB，原 45.6 KB），`src/main.js` 拆出 73/88 系列模块与 `src/lib` 纯函数。
- **修正推送工具**：`tools/push-github.mjs` 的 SKIP_RE 之前因转义问题没有真正生效，扩展已跟踪产物和误入的 `.alma-snapshots` 会被当作新增内容；本次改为 `new RegExp(String.raw\`…\`)`，`.gitignore` 里的 `vns-browser-extension/dist/` 与 `.alma-snapshots/` 不再进入提交。
- **浏览器扩展源码同步进仓库**：`vns-browser-extension/` 为 1.1.0 源代码（eslint 配置、桥接/设置测试、兼容回退）随本次一起推送；`dist/` 构建产物被 `.gitignore` 忽略，不再作为源码提交。
- 无新增功能与界面变化；Obsidian 社区插件发布入口保持 1.13.x 系列。

### 1.13.6（2026-12-29）社区审核修复：补全 eslint 指令说明、清理低风险警告

- **修复审核 Error**：`src/lib/concepts.js` 的 `eslint-disable-next-line no-control-regex` 补上 `-- 原因` 说明，满足「指令注释必须带描述」的检查；全仓复查其余 eslint 指令注释均已有说明。
- **清理警告**：3 处未使用的 `catch (e)`（`src/lib/cloud-asr.js` ×2、`src/lib/kb.js` ×1）改为不带绑定；`README.md` 开头补英文简介，满足社区目录「README 需有英文说明」的要求。
- 无功能 / 界面改动；`main.js` 仅版本号与注释变化。

### 1.13.5（2026-12-28）工程整理与测试基建：收紧 lint、拆分大文件、视觉回归（无功能 / 界面改动）

- **仓库与发布**：重建本地 git 并对齐远端；`tools/push-github.mjs` 同步删除远端文件前须显式 `--allow-delete`；`AGENTS.md` 过期说明更新；`README` 更新日志只留最近 5 个版本（更早见 `CHANGELOG.md`）；删除无用 CSS / 过期注释 / 本地缓存，`SESSION-SUMMARY.md` 归档到 `docs/archive/`。
- **拆分大文件**：`VnsSettingTab.display()` 按 5 个分区拆成构建器；`src/main.js` 按领域拆出 62 个方法到 `src/modules/83`–`87`；新增弹窗公共基类 `VnsModalBase`（6 个弹窗迁移）。
- **工具链收紧**：ESLint 对独立文件开启 `eslint:recommended`，`src` 接入 `eslint-plugin-obsidianmd`；新增 `stylelint`（`npm run lint:css`）与 `tsc --checkJs`（`npm run typecheck`，覆盖 `src/lib/*.js`）并接入 CI；残余内联样式统一走 `setElStyle`，插件生命周期定时器改走 `this.later`。
- **测试**：新增设置页视觉回归快照（`npm run test:visual`，654 行，magpie 开/关两种渲染）；源码正则契约首批迁移到真实行为测试（`BROWSER_UA` / `looksLikeLoginWall` / `LOCAL_OPEN_EXT` / 默认值，行为 213 → 216 条，契约 358 → 356 条）。
- 功能与前端界面保持不变。

### 1.13.4（2026-12-28）设置页外观回到 1.11.x：大类单卡片 + 折叠项内置靠后 + 行垂直居中

- **每个大类一张卡片**：所有选项统一收进一张 `.vns-set-group` 卡片（背景 + 1px 边框 + 圆角，兼容 Obsidian 1.15 默认 `--setting-items-border-width: 0`）；修复「支持与反馈」区「AI 分析使用习惯」「清空使用习惯」两行因提前缓存分区容器而落在卡片外的问题。
- **折叠项也在卡片里并排在后面**：收件箱目录 / 平台登录情况恢复「设置行 + 行内箭头 + 紧随的展开区」，低频项保持 `<details>` 折叠；整页画完后把折叠行、展开区、折叠块按原顺序挪到卡片末尾。平台登录情况恢复显示 B站 ｜ 抖音 登录状态概要。
- **每行文字垂直居中**：卡片内每行覆盖核心默认的 `flex-start`，文字与右侧控件整体垂直居中（多行文本框 / 提示词模板保持顶部与上下布局）。
- **不用 `:has()`**：最后一行去线、文本框对齐、收件箱展开相邻线等改由 JS 标记类（`is-last-vis` / `is-textarea` / `is-prompt-row` / `is-before-open-fold` / `is-followed`）实现，避免 Obsidian 样式性能警告。
- 测试：设置页行为测试桩升级为真实父子 DOM，新增卡片归属、折叠项排序回归（26 条）；契约 358、行为 213、设置页渲染、`lint:js` / `lint:ui` 全部通过。

### 1.13.3（2026-12-28）社区审核合规整改

- **修 CSS 语法错误**：`src/styles.css` 减少动效块补上缺失的 `{`（此前导致 Scorecard 两条 `Unknown word` Risks、整块规则失效）；`lint:ui` 新增 R10 块外声明检查防止回归。
- **清理官方 lint Error**：53 处 `element.style.*` 静态赋值统一走 `setElStyle()`；动态 `<style>` 注入改构造样式表（`adoptedStyleSheets`）；阅读器正文挂载改 `DOMParser` + `importNode` 替代 `innerHTML`；平台判断改 Obsidian `Platform` API；清掉全角空格与 `console.info`。
- **去除 `new Function`**：PDF 引擎、文本层与 HLS 加载改为原生动态 `import()`（HLS 仍先做 SHA-256 校验，再经 Blob ESM 导入）。
- **发布合规**：Release 只上传 `main.js` / `manifest.json` / `styles.css` 三个必需资产，`pdfjs.pack` 与 `hls.light.min.js` 按需从仓库下载并校验；CI 为三个资产签发 GitHub artifact attestation。
- **政策披露**：README / README.en.md 新增「远程服务与 vault 外文件访问」集中披露，补充 `CONTRIBUTING.md`。功能行为不变。

### 1.13.2（2026-12-28）重写仓库介绍与文档校准

- **重写仓库介绍**：README 中英文开头改为「定位 → 核心亮点 → 30 秒上手」三段式，把「一个播放器看全部来源」「字幕优先、转录兜底」「时间戳回跳」「收藏批量入库」「本地优先与凭据加密」讲清楚；GitHub 仓库 About 同步精简。
- **校准文档事实**：移除开头过时的分发体积数字，统一指向 `tools/gen-readme-facts.mjs` 自动生成的事实块；重新构建并分发 `main.js` / `styles.css` / `pdfjs.pack`，同步 `versions.json`。
- 无功能改动，1.13.1 的云端语音识别（硅基流动 / 豆包语音）等能力保持不变。

更早的版本见 [CHANGELOG.md](CHANGELOG.md)。
