# Video Note Studio 设置项清单

> 这份文件是从 `src/main.js` 的 `class VnsSettingTab` 自动导出的（2026-12-09，第八轮设置页调整后已手动核对行号）。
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
| `note` | 笔记 | 26 |
| `play` | 播放与阅读 | 2 个登录条目 + 13 行展开区 + 7 |
| `asr` | 转录与环境 | 13 |
| `api` | 模型 API | 8 |
| `help` | 支持与反馈 | 3 |

## 笔记（`note`）


### 存放位置

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 收件箱目录 | 仅标题行（无输入框） | `inboxFolder` | "Clippings"（不可改，仍生效） | src/main.js:7505 |

### 更多目录（收在「收件箱目录」行右侧的 ⌄ 展开区里）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| Canvas 目录 | 单行文本 | `canvasFolder` | "Canvas" | src/main.js:7679 |
| OCR 目录 | 单行文本 | `ocrFolder` | "Clippings/OCR" | src/main.js:7680 |
| 拆书目录 | 单行文本 | `bookFolder` | "Books" | src/main.js:7681 |
| 剪藏标签 | 单行文本 | `clipperTags` | "clippings" | src/main.js:7682 |
| 收藏笔记目录 | 单行文本 | `favFolder` | ""（留空 = 库根目录） | src/main.js:7685 |
| B站收藏笔记目录 | 单行文本 | `biliFavFolder` | ""（留空 = 跟随收藏笔记目录） | src/main.js:7689 |
| 附件目录 | 单行文本 | `favAttachFolder` | "抖音收藏/附件" | src/main.js:7693 |
| 缓存目录 | 单行文本 | `favCacheDir` | ".vns" | src/main.js:7697 |
| 习惯笔记路径 | 单行文本 | `habitNote` | "_meta/使用习惯.md" | src/main.js:7707 |

### 生成方式

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 生成笔记时自动摘要 | 开关 | `autoSummarize` | true | src/main.js:7716 |
| 深度笔记 | 开关 | `deepNotes` | true | src/main.js:7723 |
| 生成笔记时自动画 Canvas | 开关 | `autoCanvas` | false | src/main.js:7727 |
| 兼容 Web Clipper 剪藏 | 开关 | `clipperCompat` | true | src/main.js:7728 |

### 笔记内容

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 笔记正文附完整逐字稿 | 开关 | `noteBodyTranscript` | false | src/main.js:7731 |
| 自动翻译为中文 | 开关 | `autoTranslate` | false | src/main.js:7734 |

### 自定义提示词模板

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 视频笔记提示词模板 | 多行文本 | — |  | src/main.js:7741 |
| 文章笔记提示词模板 | 多行文本 | — |  | src/main.js:7748 |

## 播放与阅读（`play`）


### 播放器行为

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 打开笔记时自动打开播放器 | 开关 | `autoOpenPlayerOnNote` | true | src/main.js:7620 |

### 平台登录（顶层只有两条，其余收在展开区）

独立的「平台（B站 / 抖音）」小窗口已删除，内容全部迁进设置页。顶层只显示登录状态概要，点行右侧的「更多设置」展开。

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| B站登录情况（顶层条目） | 概要 + 展开 | — | 收起 | src/main.js:7650 |
| B站账号 | 按钮 | — | 重新登录 / 扫码登录 | src/main.js:7652 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| B站播放 | 按钮 | — | 测试直链 | src/main.js:7657 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| B站使用原生播放器 | 开关 | `biliNative` | — | src/main.js:7666 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| B站收藏夹 | 按钮 | — | 打开 / 刷新登录态 | src/main.js:7672 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| 抖音登录情况（顶层条目） | 概要 + 展开 | — | 收起 | src/main.js:7691 |
| 抖音 Cookie | 按钮 | — | 重新抓取 / 清空 | src/main.js:7693 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| 同步模式 | 下拉 | `favMode` | light | src/main.js:7713 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| 轻量模式也转录（生成时间戳） | 开关 | `favLightTranscribe` | — | src/main.js:7720 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起），仅轻量模式显示 |
| 每次同步条数 | 数字 | `favLimit` | 20 | src/main.js:7727 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| 翻页间隔（秒） | 数字 ×2 | `favPageDelayMin` / `favPageDelayMax` | 6 / 12 | src/main.js:7734 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| 启动时自动同步 | 开关 | `favAutoSync` | — | src/main.js:7742 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| 定时同步间隔（分钟） | 数字 | `favEveryMin` | — | src/main.js:7749 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起），开启自动同步后显示 |
| 立即同步 | 按钮 | — | 同步收藏 | src/main.js:7757 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| 收藏夹加速（缓存 + 预取） | 开关 | `favCoverCache` / `favPrefetch` | true / true | src/main.js:7762 （在「B站登录情况 / 抖音登录情况」条目的展开区里，默认收起） |
| 普通网页用内嵌浏览器打开 | 开关 | `webviewPages` | true | src/main.js:7777 |

### PDF 与阅读器

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| PDF 色彩 | 下拉 | `pdfColor` | auto| src/main.js:7779 |

  选项：`auto`=标准（景随文件 ICC） · `noicc`=高对比（关闭 ICC）


### 阅读器

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 阅读器正文字号 | 单行文本 | `readerFontSize` | 15 | src/main.js:7790 |
| 阅读器正文宽度 | 单行文本 | `readerWidth` | 760 | src/main.js:7791 |
| 网页阅读视图 | 下拉 | `readerMode` | body| src/main.js:7792 |

  选项：`body`=只显示正文（推荐） · `page`=原网页


## 转录与环境（`asr`）


### 字幕与转录

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| yt-dlp 路径 | 单行文本 | `ytDlpPath` | "yt-dlp" | src/main.js:7806 |
| 优先字幕语言 | 单行文本 | `subsLangs` | "zh-Hans,zh-CN,zh,en" | src/main.js:7810 |

### 本地 Whisper

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 没有字幕时用本地 Whisper 转录 | 开关 | `asrEnabled` | true | src/main.js:7817 |
| Python 路径 | 单行文本 | `pythonPath` | "python" | src/main.js:7833 |
| Whisper 模型 | 下拉 | `asrModel` | "small" | src/main.js:7840 |
| 转录语言 | 下拉 | `asrLanguage` | "" | src/main.js:7821 |
| Whisper 设备 | 下拉 | `asrDevice` | "auto" | src/main.js:7824 |
| 语音识别热词／术语表 | 多行文本 | `asrGlossary` | ""| src/main.js:7827 |

### 转录后校对

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 转录后用模型校对错别字 | 开关 | `asrProofread` | true | src/main.js:7877 |
| 自动转录时长上限（分钟） | 单行文本 | `favAsrMaxMin` | 30 | src/main.js:7880 |
| 测试本地转录 | 按钮 | — |  | src/main.js:7882 |

### 额外文件

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 首次使用引导 | 按钮 | — |  | src/main.js:7889 |

## 模型 API（`api`）


### （未分组）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 使用 magpie 路由 | 开关 | `magpieEnabled` | false | src/main.js:7900 |
| magpie 地址 | 单行文本 | `magpieBaseUrl` | "http://127.0.0.1:3425/v1" | src/main.js:7904 |
| magpie 模型 | 模型下拉 | `magpieModel` | "auto/deepseek-v4.1-flash" | src/main.js:7907 |

### 直连模型服务（OpenAI 兼容）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| Base URL | 单行文本 | `llmBaseUrl` | "https://api.deepseek.com/v1" | src/main.js:7956 |
| API Key | 密钥 | `llmApiKey` | "" | src/main.js:7957 |
| 对话模型 | 模型下拉 | `llmModel` | "deepseek-chat" | src/main.js:7958 |
| 视觉模型 | 模型下拉 | `visionModel` | "" | src/main.js:7959 |
| 测试连接 | 按钮 | — |  | src/main.js:7962 |

## 支持与反馈（`help`）


### 使用习惯统计

> 习惯笔记存到哪里在「笔记 → 收件箱目录」展开区里设置。

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 记录使用习惯 | 开关 | `habitEnabled` | true | src/main.js:8033 |
| AI 分析使用习惯 | 按钮 | — | 分析模型见该行说明 | src/main.js:8037 |
| 清空使用习惯 | 按钮 | — | 需点两次确认（3 秒内） | src/main.js:8046 |

## 收藏夹加速

「收藏夹」分区已删除；开关现在在「播放与阅读 → 抖音登录情况」条目的展开区里（见上表，src/main.js:7762），一个开关同时控制 `favCoverCache` 与 `favPrefetch`。
