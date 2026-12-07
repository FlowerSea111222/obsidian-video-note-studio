# Video Note Studio 设置项清单

> 这份文件是从 `src/main.js` 的 `class VnsSettingTab` 自动导出的（2026-12-07）。
> 直接在文件里改，改完发回来，我按它改设置界面。

## 怎么改

- 想**改文案**：动「名称」列即可。
- 想**改顺序**：整行上下移动（同一个小节内）。
- 想**挪到别的分区**：把行挪到目标分区表格里，并把「设置键」列整行带过去。
- 想**删掉某项**：整行删掉，我会连同设置键一起移除（旧配置里的值会保留但不再使用）。
- 想**改类型**（开关↔下拉等）：把「类型」列改掉，并在「备注」里写清选项，我按新的写。
- **设置键**（`key`）是写入 data.json 的字段名，尽量别改名——改了等于重置用户的配置。
- 分组子标题（表格上方的 `###`）可以改名、可以合并。

## 分区总览

| 分区 id | 名称 | 设置项数 |
|---|---|---|
| `note` | 笔记 | 17 |
| `play` | 播放与阅读 | 15 |
| `asr` | 转录与环境 | 15 |
| `fav` | 收藏夹 | 16 |
| `api` | 模型 API | 9 |
| `help` | 支持与反馈 | 2 |

## 笔记（`note`）


### 存放位置

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 收件箱目录 | 单行文本 | `inboxFolder` | "Clippings" | src/main.js:7154 |
| Canvas 目录 | 单行文本 | `canvasFolder` | "Canvas" | src/main.js:7155 |
| OCR 目录 | 单行文本 | `ocrFolder` | "Clippings/OCR" | src/main.js:7156 |
| 拆书目录 | 单行文本 | `bookFolder` | "Books" | src/main.js:7157 |
| 剪藏标签 | 单行文本 | `clipperTags` | "clippings" | src/main.js:7158 |

### 生成方式

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 生成笔记时自动摘要 | 开关 | `autoSummarize` | true | src/main.js:7161 |
| 深度笔记 | 开关 | `deepNotes` | true | src/main.js:7162 |
| 深度笔记模型 | 模型下拉 | `noteModel` | "" | src/main.js:7163 |
| 备用模型 | 模型下拉 | `fallbackModel` | "", | src/main.js:7164 |
| 视频笔记提示词模板 | 多行文本 | — |  | src/main.js:7165 |
| 文章笔记提示词模板 | 多行文本 | — |  | src/main.js:7173 |
| 生成笔记时自动画 Canvas | 开关 | `autoCanvas` | false | src/main.js:7181 |
| 兼容 Web Clipper 剪藏 | 开关 | `clipperCompat` | true | src/main.js:7182 |

### 笔记内容

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 笔记正文保留时间戳 | 开关 | `noteBodyTs` | false | src/main.js:7185 |
| 笔记正文附完整逐字稿 | 开关 | `noteBodyTranscript` | false | src/main.js:7186 |
| 自动翻译为中文 | 开关 | `autoTranslate` | false | src/main.js:7187 |
| 翻译目标语言 | 下拉 | `translateTo` | "zh" | src/main.js:7188 |

## 播放与阅读（`play`）


### 播放器行为

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 播放器打开方式 | 下拉 | — |  | src/main.js:7193 |

  选项：`split`=分屏（与笔记并排）

| 时间戳点击行为 | 下拉 | — |  | src/main.js:7197 |

  选项：`inapp`=在播放器里跳转到该时间

| 打开笔记时自动打开播放器 | 开关 | `autoOpenPlayerOnNote` | true | src/main.js:7201 |

### B站

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| B站账号 | 按钮 | — |  | src/main.js:7204 |
| B站播放 | 按钮 | — |  | src/main.js:7211 |
| B站使用原生播放器 | 开关 | `biliNative` | true, | src/main.js:7221 |

### 抖音与网页

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 普通网页用内嵌浏览器打开 | 开关 | `webviewPages` | true | src/main.js:7224 |
| 抖音 Cookie | 按钮 | — |  | src/main.js:7225 |

### PDF 与阅读器

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| PDF 打开方式 | 下拉 | — |  | src/main.js:7246 |

  选项：`embedded`=内置阅读器（推荐） · `copy`=复制到库内用 Obsidian 打开

| PDF 色彩 | 下拉 | — |  | src/main.js:7257 |

  选项：`auto`=标准（景随文件 ICC） · `noicc`=高对比（关闭 ICC）

| 阅读器正文字号 | 单行文本 | `readerFontSize` | 15, | src/main.js:7267 |
| 阅读器正文宽度 | 单行文本 | `readerWidth` | 760, | src/main.js:7268 |
| 网页阅读视图 | 下拉 | — |  | src/main.js:7269 |

  选项：`body`=只显示正文（推荐） · `page`=原网页

| PDF 引擎包地址 | 单行文本 | — |  | src/main.js:7276 |
| 沉浸阅读 | 自定义 | — |  | src/main.js:7291 |

## 转录与环境（`asr`）


### 字幕与转录

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| yt-dlp 路径 | 单行文本 | `ytDlpPath` | "yt-dlp" | src/main.js:7296 |
| 优先字幕语言 | 单行文本 | `subsLangs` | "zh-Hans,zh-CN,zh,en" | src/main.js:7297 |

### 本地 Whisper

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 没有字幕时用本地 Whisper 转录 | 开关 | `asrEnabled` | true | src/main.js:7299 |
| Python 路径 | 单行文本 | `pythonPath` | "python" | src/main.js:7301 |
| Whisper 模型 | 下拉 | `asrModel` | "small" | src/main.js:7302 |
| 转录语言 | 下拉 | `asrLanguage` | "" | src/main.js:7304 |
| Whisper 设备 | 下拉 | `asrDevice` | "auto" | src/main.js:7305 |
| 语音识别热词／术语表 | 多行文本 | — |  | src/main.js:7307 |

### 转录后校对

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 转录后用模型校对错别字 | 开关 | `asrProofread` | true | src/main.js:7317 |
| 校对用的模型 | 模型下拉 | `asrProofreadModel` | "" | src/main.js:7318 |
| 自动转录时长上限（分钟） | 单行文本 | `favAsrMaxMin` | 30 | src/main.js:7319 |
| 测试本地转录 | 按钮 | — |  | src/main.js:7321 |
| 语音模型文件 | 按钮 | — |  | src/main.js:7326 |

### 依赖与模型文件

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| Python 依赖 | 按钮 | — |  | src/main.js:7336 |
| 模型存放目录 | 单行文本 | `modelDir` | "" | src/main.js:7372 |

## 收藏夹（`fav`）


### 抖音收藏

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 收藏笔记目录 | 单行文本 | — |  | src/main.js:7475 |
| 附件目录 | 单行文本 | — |  | src/main.js:7479 |
| 同步模式 | 下拉 | — |  | src/main.js:7482 |

  选项：`light`=轻量：文案 + 封面 · `heavy`=重量：下载视频 + 转录

| 轻量模式也转录（生成时间戳） | 开关 | `favLightTranscribe` | true, | src/main.js:7488 |
| 缓存目录 | 单行文本 | — |  | src/main.js:7490 |
| 封面缓存到本地 | 开关 | `favCoverCache` | true, | src/main.js:7499 |
| 直连失败后快速走兜底 | 开关 | `favApiShortcut` | true, | src/main.js:7501 |
| 直连接口用精简参数 | 开关 | `favApiPlain` | true, | src/main.js:7502 |
| 后台预取收藏夹首屏 | 开关 | `favPrefetch` | true, | src/main.js:7503 |
| 每次同步条数 | 单行文本 | — |  | src/main.js:7504 |
| 翻页间隔（秒） | 单行文本 | — |  | src/main.js:7511 |
| 启动时自动同步 | 开关 | — |  | src/main.js:7516 |
| 定时同步间隔（分钟） | 单行文本 | — |  | src/main.js:7519 |
| 立即同步 | 按钮 | — |  | src/main.js:7526 |

### B站收藏

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| B站收藏夹 | 按钮 | — |  | src/main.js:7539 |
| B站收藏笔记目录 | 单行文本 | — |  | src/main.js:7553 |

## 模型 API（`api`）


### B站收藏

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 使用 magpie 路由 | 开关 | — |  | src/main.js:7558 |
| magpie 地址 | 单行文本 | `magpieBaseUrl` | "http://127.0.0.1:3425/v1" | src/main.js:7562 |
| magpie 模型 | 按钮 | — |  | src/main.js:7565 |
| 测试 magpie 连接 | 按钮 | — |  | src/main.js:7599 |

### 直连模型服务（OpenAI 兼容）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| Base URL | 单行文本 | `llmBaseUrl` | "https://api.deepseek.com/v1" | src/main.js:7611 |
| API Key | 密钥 | `llmApiKey` | "" | src/main.js:7612 |
| 对话模型 | 模型下拉 | `llmModel` | "deepseek-chat" | src/main.js:7613 |
| 视觉模型 | 模型下拉 | `visionModel` | "" | src/main.js:7614 |
| 测试模型连接 | 按钮 | — |  | src/main.js:7615 |

## 支持与反馈（`help`）


### 使用习惯统计

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 记录使用习惯 | 开关 | `habitEnabled` | true | src/main.js:7697 |
| 习惯笔记路径 | 单行文本 | `habitNote` | "_meta/使用习惯.md" | src/main.js:7698 |
