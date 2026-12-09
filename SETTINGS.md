# Video Note Studio 设置项清单

> 这份文件是从 `src/main.js` 的 `class VnsSettingTab` 自动导出的（2026-12-09）。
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
| `note` | 笔记 | 13 |
| `play` | 播放与阅读 | 7 |
| `asr` | 转录与环境 | 13 |
| `fav` | 收藏夹 | 4 |
| `api` | 模型 API | 8 |
| `help` | 支持与反馈 | 2 |

## 笔记（`note`）


### 存放位置

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 收件箱目录 | 单行文本 | `inboxFolder` | "Clippings" | src/main.js:7601 |

### 更多目录

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| Canvas 目录 | 单行文本 | `canvasFolder` | "Canvas" | src/main.js:7604 |
| OCR 目录 | 单行文本 | `ocrFolder` | "Clippings/OCR" | src/main.js:7605 |
| 拆书目录 | 单行文本 | `bookFolder` | "Books" | src/main.js:7606 |
| 剪藏标签 | 单行文本 | `clipperTags` | "clippings" | src/main.js:7607 |

### 生成方式

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 生成笔记时自动摘要 | 开关 | `autoSummarize` | true | src/main.js:7610 |
| 深度笔记 | 开关 | `deepNotes` | true | src/main.js:7617 |
| 生成笔记时自动画 Canvas | 开关 | `autoCanvas` | false | src/main.js:7621 |
| 兼容 Web Clipper 剪藏 | 开关 | `clipperCompat` | true | src/main.js:7622 |

### 笔记内容

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 笔记正文附完整逐字稿 | 开关 | `noteBodyTranscript` | false | src/main.js:7625 |
| 自动翻译为中文 | 开关 | `autoTranslate` | false | src/main.js:7628 |

### 自定义提示词模板

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 视频笔记提示词模板 | 多行文本 | — |  | src/main.js:7635 |
| 文章笔记提示词模板 | 多行文本 | — |  | src/main.js:7642 |

## 播放与阅读（`play`）


### 播放器行为

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 打开笔记时自动打开播放器 | 开关 | `autoOpenPlayerOnNote` | true | src/main.js:7652 |

### 平台（B站 / 抖音）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 平台（B站 / 抖音） | 按钮 | — |  | src/main.js:7655 |
| 普通网页用内嵌浏览器打开 | 开关 | `webviewPages` | true | src/main.js:7659 |

### PDF 与阅读器

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| PDF 色彩 | 下拉 | — |  | src/main.js:7673 |

  选项：`auto`=标准（景随文件 ICC） · `noicc`=高对比（关闭 ICC）


### 阅读器

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 阅读器正文字号 | 单行文本 | `readerFontSize` | 15, | src/main.js:7684 |
| 阅读器正文宽度 | 单行文本 | `readerWidth` | 760, | src/main.js:7685 |
| 网页阅读视图 | 下拉 | — |  | src/main.js:7686 |

  选项：`body`=只显示正文（推荐） · `page`=原网页


## 转录与环境（`asr`）


### 字幕与转录

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| yt-dlp 路径 | 单行文本 | `ytDlpPath` | "yt-dlp" | src/main.js:7696 |
| 优先字幕语言 | 单行文本 | `subsLangs` | "zh-Hans,zh-CN,zh,en" | src/main.js:7697 |

### 本地 Whisper

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 没有字幕时用本地 Whisper 转录 | 开关 | `asrEnabled` | true | src/main.js:7699 |
| Python 路径 | 单行文本 | `pythonPath` | "python" | src/main.js:7701 |
| Whisper 模型 | 下拉 | `asrModel` | "small" | src/main.js:7702 |
| 转录语言 | 下拉 | `asrLanguage` | "" | src/main.js:7704 |
| Whisper 设备 | 下拉 | `asrDevice` | "auto" | src/main.js:7705 |
| 语音识别热词／术语表 | 多行文本 | — |  | src/main.js:7707 |

### 转录后校对

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 转录后用模型校对错别字 | 开关 | `asrProofread` | true | src/main.js:7719 |
| 自动转录时长上限（分钟） | 单行文本 | `favAsrMaxMin` | 30 | src/main.js:7722 |
| 测试本地转录 | 按钮 | — |  | src/main.js:7724 |

### 额外文件

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 下载中心 | 按钮 | — |  | src/main.js:7732 |
| 首次使用引导 | 按钮 | — |  | src/main.js:7735 |

## 收藏夹（`fav`）


### 存储与缓存

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 收藏笔记目录 | 单行文本 | — |  | src/main.js:7745 |
| 附件目录 | 单行文本 | — |  | src/main.js:7749 |
| 缓存目录 | 单行文本 | — |  | src/main.js:7753 |
| 收藏夹加速（缓存 + 预取） | 开关 | — |  | src/main.js:7763 |

## 模型 API（`api`）


### （未分组）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 使用 magpie 路由 | 开关 | — |  | src/main.js:7774 |
| magpie 地址 | 单行文本 | `magpieBaseUrl` | "http://127.0.0.1:3425/v1" | src/main.js:7778 |
| magpie 模型 | 按钮 | — |  | src/main.js:7781 |

### 直连模型服务（OpenAI 兼容）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| Base URL | 单行文本 | `llmBaseUrl` | "https://api.deepseek.com/v1" | src/main.js:7830 |
| API Key | 密钥 | `llmApiKey` | "" | src/main.js:7831 |
| 对话模型 | 模型下拉 | `llmModel` | "deepseek-chat" | src/main.js:7832 |
| 视觉模型 | 模型下拉 | `visionModel` | "" | src/main.js:7833 |
| 测试连接 | 按钮 | — |  | src/main.js:7836 |

## 支持与反馈（`help`）


### 使用习惯统计

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 记录使用习惯 | 开关 | `habitEnabled` | true | src/main.js:7907 |
| 习惯笔记路径 | 单行文本 | `habitNote` | "_meta/使用习惯.md" | src/main.js:7908 |
