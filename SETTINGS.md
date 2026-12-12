# Video Note Studio 设置项清单

> 这份文件是从 `src/main.js` 的 `class VnsSettingTab` 自动导出的（2026-12-12）。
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
| `note` | 笔记 | 23 |
| `play` | 播放与阅读 | 9 |
| `asr` | 转录与环境 | 9 |
| `api` | 模型 API | 9 |
| `help` | 支持与反馈 | 2 |

## 笔记（`note`）


### 存放位置

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 收件箱目录 | 自定义 | — |  | src/main.js:345 |
| Canvas 目录 | 单行文本 | `canvasFolder` | "Canvas" | src/main.js:382 |
| OCR 目录 | 单行文本 | `ocrFolder` | "Clippings/OCR" | src/main.js:383 |
| 拆书目录 | 单行文本 | `bookFolder` | "Books" | src/main.js:384 |
| 剪藏标签 | 单行文本 | `clipperTags` | "clippings" | src/main.js:385 |
| 收藏笔记目录 | 单行文本 | — |  | src/main.js:388 |
| B站收藏笔记目录 | 单行文本 | — |  | src/main.js:392 |
| 链接即笔记 | 开关 | — |  | src/main.js:396 |
| 缓存目录 | 单行文本 | — |  | src/main.js:400 |
| 习惯笔记路径 | 单行文本 | `habitNote` | "_meta/使用习惯.md" | src/main.js:410 |

### 生成方式

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 生成笔记时自动摘要 | 开关 | `autoSummarize` | true | src/main.js:419 |
| 生成方式 | 下拉 | `noteMode` | "auto" | src/main.js:420 |
| 深度笔记 | 开关 | `deepNotes` | true | src/main.js:429 |
| 自动生成标签 | 开关 | `autoTags` | true, | src/main.js:430 |
| 笔记长度 | 下拉 | `noteLen` | "standard", | src/main.js:432 |
| 笔记温度 | 滑块 | — |  | src/main.js:435 |
| 材料预算（字符） | 单行文本 | — |  | src/main.js:443 |

### 其他选项

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 生成笔记时自动画 Canvas | 开关 | `autoCanvas` | false | src/main.js:460 |
| 兼容 Web Clipper 剪藏 | 开关 | `clipperCompat` | true | src/main.js:461 |
| 自动翻译为中文 | 开关 | `autoTranslate` | false | src/main.js:465 |

### 笔记内容

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 笔记正文附完整逐字稿 | 开关 | `noteBodyTranscript` | false | src/main.js:471 |

### 自定义提示词模板

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 视频笔记提示词模板 | 多行文本 | — |  | src/main.js:475 |
| 文章笔记提示词模板 | 多行文本 | — |  | src/main.js:482 |

## 播放与阅读（`play`）


### 播放器行为

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 打开笔记时自动打开播放器 | 开关 | `autoOpenPlayerOnNote` | true | src/main.js:492 |

### 平台登录

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| B站账号 | 按钮 | — |  | src/main.js:512 |

  选项：`light`=轻量：文案 + 封面 · `heavy`=重量：下载视频 + 转录

| 普通网页用内嵌浏览器打开 | 开关 | `webviewPages` | true | src/main.js:655 |
| 网盘视频用插件播放器直连 | 开关 | `netdiskNative` | true, | src/main.js:659 |

### PDF 与阅读器

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| PDF 打开方式 | 下拉 | — |  | src/main.js:664 |

  选项：`embedded`=内置阅读器（推荐） · `copy`=复制到库内用 Obsidian 打开

| PDF 色彩 | 下拉 | — |  | src/main.js:675 |

  选项：`auto`=标准（景随文件 ICC） · `noicc`=高对比（关闭 ICC）

| 阅读器正文字号 | 单行文本 | `readerFontSize` | 15, | src/main.js:685 |
| 阅读器正文宽度 | 单行文本 | `readerWidth` | 760, | src/main.js:686 |
| 网页阅读视图 | 下拉 | — |  | src/main.js:687 |

  选项：`body`=只显示正文（推荐） · `page`=原网页


## 转录与环境（`asr`）


### 转录后校对

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 转录后用模型校对错别字 | 开关 | `asrProofread` | true | src/main.js:776 |

### 校对细节

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 校对全部段落 | 开关 | `asrProofreadAll` | false, | src/main.js:778 |
| 常驻转录进程（第二次起更快） | 开关 | `asrWorker` | true, | src/main.js:780 |
| 自动转录时长上限（分钟） | 单行文本 | `favAsrMaxMin` | 30 | src/main.js:784 |

### 画面文字（本地 OCR）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 用本地 OCR 读画面文字 | 开关 | `localOcr` | true, | src/main.js:787 |
| 读画面最多几帧 | 单行文本 | `visualOcrFrames` | 24, | src/main.js:789 |
| 本地 OCR 环境 | 按钮 | — |  | src/main.js:790 |
| 测试本地转录 | 按钮 | — |  | src/main.js:812 |
| 首次使用引导 | 按钮 | — |  | src/main.js:819 |

## 模型 API（`api`）


### （未分组）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 使用 magpie 路由 | 开关 | — |  | src/main.js:830 |
| magpie 地址 | 单行文本 | `magpieBaseUrl` | "http://127.0.0.1:3425/v1" | src/main.js:835 |

### （未分组）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| magpie 模型 | 按钮 | — |  | src/main.js:839 |

### 直连模型服务（OpenAI 兼容）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| Base URL | 单行文本 | `llmBaseUrl` | "https://api.deepseek.com/v1" | src/main.js:888 |
| API Key | 密钥 | `llmApiKey` | "" | src/main.js:889 |
| 对话模型 | 模型下拉 | `llmModel` | "deepseek-chat" | src/main.js:890 |

### 视觉模型（图片 / PDF OCR）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 视觉模型 | 模型下拉 | `visionModel` | "" | src/main.js:894 |
| 测试连接 | 按钮 | — |  | src/main.js:897 |

### token 用量

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 清空 token 用量 | 按钮 | — |  | src/main.js:927 |

## 支持与反馈（`help`）


### 使用习惯统计

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 记录使用习惯 | 开关 | `habitEnabled` | true | src/main.js:994 |

### 诊断日志

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 诊断日志 | 按钮 | — |  | src/main.js:1017 |
