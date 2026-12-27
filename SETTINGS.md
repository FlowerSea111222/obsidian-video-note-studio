# Video Note Studio 设置项清单

> 这份文件是从 `src/main.js` 的 `class VnsSettingTab` 自动导出的（2026-12-27）。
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
| `note` | 笔记 | 24 |
| `play` | 播放与阅读 | 8 |
| `asr` | 转录与环境 | 11 |
| `api` | 模型 API | 15 |
| `help` | 支持与反馈 | 3 |

## 笔记（`note`）


### 存放位置

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 内容主目录 | 单行文本 | `contentRoot` | "Clippings", | src/main.js:426 |
| Canvas 目录 | 单行文本 | `canvasFolder` | "Canvas" | src/main.js:427 |
| OCR / 拆书 / 剪藏目录 | 单行文本 | — |  | src/main.js:437 |
| 缓存目录 | 单行文本 | — |  | src/main.js:449 |
| 习惯笔记路径 | 单行文本 | `habitNote` | "_meta/使用习惯.md" | src/main.js:459 |

### 生成方式

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 笔记长度 | 下拉 | `noteLen` | "standard", | src/main.js:463 |
| 笔记温度 | 滑块 | — |  | src/main.js:466 |
| 材料预算（字符） | 单行文本 | — |  | src/main.js:474 |

### 其他选项

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 本地音视频按课程归档 | 开关 | `localAutoArchive` | false | src/main.js:487 |
| 本地归档使用 AI 命名 | 开关 | `localArchiveAI` | false | src/main.js:488 |
| 生成笔记时自动画 Canvas | 开关 | `autoCanvas` | false | src/main.js:489 |
| 自动翻译为中文 | 开关 | `autoTranslate` | false | src/main.js:494 |

### 笔记内容

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 笔记正文附完整逐字稿 | 开关 | `noteBodyTranscript` | false | src/main.js:500 |
| 自定义 Frontmatter（每行 键: 值） | 多行文本 | — |  | src/main.js:501 |

### 自定义提示词模板

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 视频笔记提示词模板 | 多行文本 | — |  | src/main.js:511 |
| 文章笔记提示词模板 | 多行文本 | — |  | src/main.js:518 |

### 知识库、批量队列与目录监听

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 知识库：包含全部笔记（不只视频笔记） | 开关 | `kbIncludeAll` | false, | src/main.js:528 |
| 知识库：只包含这些目录（逗号/换行分隔，留空=全部） | 单行文本 | `kbFolders` | "", | src/main.js:529 |
| 知识库：排除这些目录（逗号/换行分隔） | 单行文本 | `kbExcludeFolders` | "", | src/main.js:530 |
| 知识库：语义检索（向量） | 开关 | `kbSemantic` | false, | src/main.js:531 |
| 目录监听：启动时自动开始 | 开关 | `watchEnabled` | false, | src/main.js:532 |
| 目录监听：文件夹（本机绝对路径） | 单行文本 | — |  | src/main.js:533 |
| 目录监听：递归子目录（最多 3 层） | 开关 | `watchRecursive` | false, | src/main.js:556 |
| 目录监听：扩展名（逗号分隔，留空=默认音视频） | 单行文本 | `watchExts` | "", | src/main.js:557 |

## 播放与阅读（`play`）


### 播放器行为

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 打开笔记时自动打开播放器 | 开关 | `autoOpenPlayerOnNote` | true | src/main.js:561 |

### 播放器快捷键

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| （未命名） | 按钮 | — |  | src/main.js:694 |
| 长按方向键倍速播放 | 开关 | `playerHoldSeek` | true, | src/main.js:708 |
| 长按时的倍数 | 下拉 | `playerHoldRate` | "2", | src/main.js:709 |
| 恢复默认快捷键 | 按钮 | — |  | src/main.js:711 |

### 平台登录

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 普通网页用内嵌浏览器打开 | 开关 | `webviewPages` | true | src/main.js:945 |

### PDF 与阅读器

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 阅读器正文字号 | 单行文本 | `readerFontSize` | 15, | src/main.js:951 |
| 阅读器正文宽度 | 单行文本 | `readerWidth` | 760, | src/main.js:952 |

## 转录与环境（`asr`）


### 云端语音识别

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 语音识别引擎 | 下拉 | — |  | src/main.js:1036 |
| 硅基流动 API Key | 密钥 | `cloudSiliconflowKey` | "", | src/main.js:1058 |
| 豆包语音 API Key | 密钥 | `cloudDoubaoKey` | "", | src/main.js:1062 |
| 云端识别说明 | 自定义 | — |  | src/main.js:1066 |

### 校对细节

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 校对全部段落 | 开关 | `asrProofreadAll` | false, | src/main.js:1086 |
| 常驻转录进程（第二次起更快） | 开关 | `asrWorker` | true, | src/main.js:1088 |
| 自动转录时长上限（分钟） | 单行文本 | `favAsrMaxMin` | 30 | src/main.js:1090 |

### 画面文字（本地 OCR）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 读画面最多几帧 | 单行文本 | `visualOcrFrames` | 24, | src/main.js:1093 |
| 字幕转写抽帧间隔（秒） | 单行文本 | — |  | src/main.js:1094 |
| 测试本地转录 | 按钮 | — |  | src/main.js:1104 |
| 首次使用引导 | 按钮 | — |  | src/main.js:1111 |

## 模型 API（`api`）


### （未分组）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 使用 magpie 路由 | 开关 | — |  | src/main.js:1122 |
| magpie 地址 | 单行文本 | `magpieBaseUrl` | "http://127.0.0.1:3425/v1" | src/main.js:1128 |
| magpie 模型 | 按钮 | — |  | src/main.js:1130 |

### 直连模型服务（OpenAI 兼容）

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| Base URL | 单行文本 | `llmBaseUrl` | "https://api.deepseek.com/v1" | src/main.js:1179 |
| API Key | 密钥 | `llmApiKey` | "" | src/main.js:1180 |
| 对话模型 | 模型下拉 | `llmModel` | "deepseek-chat" | src/main.js:1181 |

### 各功能使用的模型

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 深度笔记模型 | 模型下拉 | `noteModel` | "" | src/main.js:1187 |
| 备用模型 | 模型下拉 | `fallbackModel` | "", | src/main.js:1188 |
| 省钱模型（分段提炼用） | 模型下拉 | `cheapModel` | "", | src/main.js:1189 |
| 校对用的模型 | 模型下拉 | `asrProofreadModel` | "" | src/main.js:1190 |
| 知识库：向量模型（可选） | 单行文本 | `kbEmbedModel` | "", | src/main.js:1191 |
| 测试向量接口 | 按钮 | — |  | src/main.js:1192 |
| Whisper 模型 | 下拉 | — |  | src/main.js:1202 |
| 测试连接 | 按钮 | — |  | src/main.js:1207 |

### token 用量

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 清空 token 用量 | 按钮 | — |  | src/main.js:1237 |

## 支持与反馈（`help`）


### 使用习惯统计

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 记录使用习惯 | 开关 | `habitEnabled` | true | src/main.js:1305 |

### 开发者诊断

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 开发诊断模式 | 开关 | `debugMode` | false, | src/main.js:1318 |

### 诊断日志

| 名称 | 类型 | 设置键 | 默认值 | 代码 |
|---|---|---|---|---|
| 诊断日志 | 按钮 | — |  | src/main.js:1332 |
