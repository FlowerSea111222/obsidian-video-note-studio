/* 只含字面量的常量表（自动搬出；若引用后文未定义会由 dist-load 测试当场发现） */

const READER_SHADOW_CSS = [
  ":host { display: block; }",
  ".vns-doc-host { color: var(--text-normal); font-size: var(--vns-reader-font, 15px); line-height: 1.85; font-family: var(--font-text); word-break: break-word; }",
  ".vns-doc-host * { color: inherit; -webkit-text-fill-color: currentColor; background-color: transparent; background-image: none; opacity: 1; text-shadow: none; filter: none; }",
  ".vns-doc-host a { color: var(--link-color); text-decoration: none; cursor: pointer; }",
  ".vns-doc-host a:hover { text-decoration: underline; }",
  ".vns-doc-host img { max-width: 100%; height: auto; border-radius: 6px; }",
  ".vns-doc-host h1, .vns-doc-host h2, .vns-doc-host h3, .vns-doc-host h4 { line-height: 1.4; margin: 1.4em 0 .6em; }",
  ".vns-doc-host p { margin: 0 0 1em; }",
  ".vns-doc-host blockquote { margin: 1em 0; padding-left: 12px; border-left: 3px solid var(--background-modifier-border); color: var(--text-muted); }",
  ".vns-doc-host pre { background: var(--background-secondary); padding: 12px; border-radius: 8px; overflow-x: auto; }",
  ".vns-doc-host code { color: var(--code-normal, var(--text-normal)); background: transparent; }",
  ".vns-doc-host pre code { color: var(--text-normal); }",
  ".vns-doc-host table { border-collapse: collapse; width: 100%; margin: 1em 0; }",
  ".vns-doc-host th, .vns-doc-host td { border: 1px solid var(--background-modifier-border); padding: 6px 10px; color: var(--text-normal); }",
  ".vns-doc-tip { color: var(--text-muted); font-size: .9em; padding: 12px 0; }",
  ".vns-doc-title { font-size: 1.6em; line-height: 1.35; margin: 0 0 .4em; font-weight: 700; }",
  ".vns-doc-byline { color: var(--text-muted); font-size: .88em; margin: 0 0 1.6em; padding-bottom: .8em; border-bottom: 1px solid var(--background-modifier-border); }",
].join("\n");

const DEFAULT_SETTINGS = {
  localAutoArchive: false,
  localArchiveAI: false,
  inboxFolder: "Clippings",
  contentRoot: "Clippings",   // 内容主目录：视频笔记 / 关联资源 / 默认收藏笔记的落盘根目录
  extraFrontmatter: "",       // 自定义 Frontmatter：每行 key: value，生成笔记时追加（不覆盖同名属性）
  ytDlpPath: "yt-dlp",
  asrEnabled: true,
  // biliNative 已固定为 true（B站使用原生播放器，失败自动回退内嵌），不再是可配置项，见 70-player-favs.js
  pdfEmbedded: true,   // 内置 pdf.js 阅读器：直接在插件渲染进程里画，不走 webview
  pdfEmbeddedMigrated: false,
  debugMode: false,     // 开发诊断模式：才允许 vns:// 的 probe/selftest 等命令写临时文件
  playRate: 1,          // 上次用的播放倍速，跨视频记忆
  playerKeys: {},       // 播放器快捷键自定义（动作 id → 键码数组；空对象 = 用默认键位）
  playerMouse: {},      // 播放器鼠标快捷键（动作 id → "click" | "dblclick"；空对象 = 用默认手势）
  playerHoldSeek: true, // 长按方向键快退 / 倍速快进（松开恢复）
  playerHoldRate: "2",  // 长按时的倍数：1.5 / 2 / 3 / 4（在当前倍速上相乘，最高 8x）
  transcriptOpen: false, // 逐字稿侧栏是否展开（记忆上次选择）
  transcriptWidth: 35,   // 逐字稿侧栏宽度（百分比，24–60）
  playProgress: {},     // 每个视频的上次位置 { key: { t, d, at } }，只留最近 300 条
  pdfPackUrl: "https://raw.githubusercontent.com/FlowerSea111222/obsidian-video-note-studio/main/pdfjs.pack",  // PDF 引擎包地址；留空则用插件目录里的 pdfjs.pack，再退回 npm 镜像
  fallbackModel: "",    // 主模型失败（限流/超时/额度）时自动换这个
  promptDeep: "",       // 视频笔记（深度笔记）的提示词模板；留空用内置模板
  promptDeepArticle: "", // 文章笔记（网页/公众号/网盘）的提示词模板；留空用内置模板
  promptMerged: false,   // 1.2.2 模板迁移（删行动清单、章节并入要点）是否已做过
  readerFontSize: 15,   // 文档阅读器正文字号（px）
  readerWidth: 760,     // 文档阅读器正文最大宽度（px）
  readerMode: "body",   // 网页/公众号阅读视图：body = 只显示正文（默认）；page = 显示原网页
  pdfColor: "auto",     // auto = 按文件做 ICC 色彩管理；noicc = 关闭 ICC（颜色更浓，适合「看起来发淡」的文件）
  autoOpenPlayerOnNote: true,
  pythonPath: "python",
  asrModel: "small",
  modelDir: "",
  asrLanguage: "",
  asrDevice: "auto",
  asrFast: false,
  asrGlossary: "",
  termFix: true,   // 转录后按术语表做本地纠错（只改差一两个字的写法，不花 token）
  asrWorker: true,  // 常驻转录进程：模型只加载一次（占 2–3 GB 显存，空闲 10 分钟自动退出）
  // 云端语音识别（issue #14）：默认仍走本地 Whisper；选云端后音频会上传第三方
  // whisper.cpp 本地引擎（邮件建议）：默认 faster-whisper，不影响老用户；语言独立于 faster-whisper
  localWhisperEngine: "faster-whisper", // faster-whisper（默认）| whisper.cpp
  whisperCppExe: "",
  whisperCppModel: "",
  whisperCppModelAuto: "", // 上次自动检索到的本地 GGML 模型路径（不手填时用它）
  whisperCppExeAuto: "",   // 上次自动检索到的 whisper-cli 路径（程序路径留空时用它）
  whisperCppLanguage: "",
  whisperCppMetal: false,
  whisperCppThreads: 0,
  cloudAsrEngine: "local",       // local = 本地 Whisper；cloud = 云端识别
  cloudAsrConsent: false,        // 首次切到云端时确认过「音频将上传到第三方」才置真
  cloudAsrProvider: "siliconflow", // siliconflow = 硅基流动；doubao = 豆包语音（录音文件识别极速版）；openai 仅预留入口
  cloudSiliconflowBaseUrl: "https://api.siliconflow.cn/v1",
  cloudSiliconflowModel: "Qwen/Qwen3-ASR-1.7B",
  cloudSiliconflowKey: "",       // 独立密钥：走 SECRET_FIELDS 加密落盘，不覆盖 llmApiKey
  cloudDoubaoBaseUrl: "https://openspeech.bytedance.com/api/v3",
  cloudDoubaoModel: "bigmodel",  // 录音文件识别极速版固定模型名
  cloudDoubaoKey: "",            // 豆包 API Key（控制台账单 UUID，不是 AK/SK），独立加密
  cloudOpenaiBaseUrl: "",        // OpenAI 兼容（自定义地址）仅预留：暂未实现，不发起请求
  localOcr: true,   // 字幕转写优先用本地 OCR（0 token）；装不上自动退回视觉模型
  asrProofreadAll: false,   // true = 所有段都送模型校对；默认只校对 Whisper 标记为「拿不准」的段，省 token
  asrProofreadModel: "",
  noteModel: "",
  // 模型目录 v1：可更新的 models.json 地址；留空 = 仅用插件内置目录。
  modelCatalogUrl: "https://raw.githubusercontent.com/Flowersea111222/obsidian-video-note-studio/main/models.json",
  modelCatalogCache: null, // 上次成功拉取的目录（只缓存目录，不含 Key / 正文）
  // 本地模型目录（可更新）：任务→引擎族→候选权重的推荐与下载元数据；只合并数据，不覆盖用户已选的组合
  localModelCatalogUrl: "https://raw.githubusercontent.com/Flowersea111222/obsidian-video-note-studio/main/models.local.json",
  localModelCatalogCache: null, // 上次成功拉取的本地模型目录
  localModelSelected: {}, // 用户显式选择的本地模型/引擎（{ 任务: 候选id }），目录更新不改这里
  cheapModel: "",     // 省钱模型：分段提炼这类简单活走它（留空 = 和深度笔记同一个模型）
  // 1.10.1：noteMode / autoSummarize / deepNotes / autoTags / asrProofread 五个强制固定项不再放默认表，
  // loadSettings 每次统一置位（老配置里存过的 false 也纠正）；运行时仍可读 this.settings.noteMode 等
  noteLen: "standard",   // 笔记长度：short 2500 / standard 6000 / deep 9000（只改 max_tokens 上限）
  noteTemp: 0.25,
  materialBudget: 26000,        // 笔记温度：默认就是老版本写死的 0.25   // 生成方式：auto 自动判断 / transcript 总是转录 / visual 总是读画面
  summaryCache: {},   // 摘要缓存 { key: { summary, at } }：同一视频重复生成笔记时直接复用
  noteBodyTranscript: false,
  // 字幕生成固定开启（1.12.7 起不在设置页提供开关）：生成笔记时把逐字稿/平台字幕保存成 vtt（笔记旁单层 .vtt + .vns/subs 缓存）；常量见 SUBTITLE_GEN_ENABLED
  favAsrMaxMin: 30,
  lastAsrError: "",
  subsLangs: "zh-Hans,zh-CN,zh,en",
  llmBaseUrl: "https://api.deepseek.com/v1",
  llmApiKey: "",
  llmModel: "deepseek-chat",
  magpieEnabled: false,
  magpieBaseUrl: "http://127.0.0.1:3425/v1",
  magpieModel: "auto/deepseek-v4.1-flash",
  autoTranslate: false,
  translateTo: "zh",
  autoCanvas: false,
  canvasFolder: "Canvas",
  ocrFolder: "Clippings",   // OCR / 拆书 / 剪藏目录合并为一个设置（三个 key 同步）
  bookFolder: "Clippings",
  clipperCompat: true,
  clipperTags: "Clippings",
  habitNote: "_meta/使用习惯.md",
  habitEnabled: true,
  habits: { counters: {}, events: [] },
  onboarded: undefined,   // 全新安装时弹一次欢迎页；老用户 loadSettings 里自动置真
  pdfSelHint: false,      // PDF 选中复制的一次性提示
  depCheckedAt: 0,        // 上次依赖自检时间（毫秒时间戳；3 天内不重复弹）
  biliCookies: {},
  biliUser: null,
  webviewPages: true,
  netdiskNative: true,   // 网盘「在线播放」地址走插件自绘播放器（关掉则一律内嵌浏览器）
  visualOcrFrames: 24,  // 读画面文字最多抽多少帧（6–60）：越多覆盖越全，仅影响速度
  visualSubtitleStep: 1.2,  // 字幕转写每多少秒抽一帧
  wvVolume: 1,
  douyinCookieHeader: "",
  douyinCookieAt: 0,
  favFolder: "",            // 收藏笔记（抖音 + B站）的父目录；空 = 库根目录
  favFolderChosen: false,   // 首次进收藏页是否已经做过「笔记放哪」的选择
  favGuessFolder: true,   // 「全部收藏」里选中的视频，尽量反查它属于哪个收藏夹
  favPrefetch: true,   // 打开收藏窗口后在后台预取最近用过的收藏夹第 1 页，下次点开秒出卡片
  favPrefetchMax: 6,   // 一次预取几个夹（1-12），只取每个夹的第 1 页
  favCoverCache: true,   // 收藏卡片封面下载到本地缓存目录，第二次打开秒出图
  favCacheDir: ".vns",   // 收藏缓存目录（库内相对路径）；封面存 <该目录>/covers/
  favAutoSync: false,
  favEveryMin: 0,
  favLastSync: 0,
  favAutoSyncMigrated: false,
  // 1.9.22：知识库二期 / 批量队列 / 目录监听
  kbIncludeAll: false,   // 知识库是否把普通 Markdown 笔记也纳入索引（默认只视频笔记 + 逐字稿）
  kbSemantic: false,     // 知识库语义检索（/embeddings 向量 + BM25 混合）
  kbEmbedModel: "",      // 向量模型；留空 = 当前笔记模型
  // 批量队列间隔固定为默认值（普通 2 秒 / B站 3 秒），不在设置页提供调节
  watchFolder: "",       // 目录监听：本机视频/音频文件夹（绝对路径）
  watchEnabled: false,   // 目录监听：启动时自动开着
  // 1.10.1：知识库目录范围 / 批量队列 B站间隔 / 目录监听递归与扩展名
  kbFolders: "",          // 知识库只索引这些目录（逗号/换行分隔，留空=不限制；目录前缀匹配）
  kbExcludeFolders: "",   // 知识库排除这些目录（优先于包含）
  // 批量队列 B站间隔固定为默认值（见 src/lib/queue.js 的 QUEUE_DELAY_SEC / QUEUE_BILI_DELAY_SEC）
  watchRecursive: false,  // 目录监听是否下探子目录（最多 3 层）
  watchExts: "",          // 目录监听自定义扩展名（逗号分隔；留空=默认音视频列表）
  // 1.12.0：浏览器扩展桥接（只监听 127.0.0.1，配对令牌由扩展保存）
  // 默认关闭：未使用浏览器扩展的用户不该在启动时多开一个本机端口，也不该生成配对码写进 data.json
  extensionBridgeEnabled: false,
  extensionBridgePort: 0,       // 0 = 从 27125 起自动找空闲端口
  extensionBridgeToken: "",
  extensionPairingCode: "",
  extensionCookies: {},         // { [siteId]: { siteId, label, hostname, updatedAt, cookies, header } }
};

const PICK_PLAY_SRC = `((v)=>{const o=[];const p=(u)=>{if(typeof u==="string"&&u.indexOf("http")===0&&u.indexOf("douyin-pc-web/")<0&&u.indexOf("/uuu_")<0&&o.indexOf(u)<0)o.push(u)};((v.play_addr_h264||{}).url_list||[]).forEach(p);((v.play_addr||{}).url_list||[]).forEach(p);((v.download_addr||{}).url_list||[]).forEach(p);(v.bit_rate||[]).slice().sort((a,b)=>Number(b.bit_rate||0)-Number(a.bit_rate||0)).forEach((br)=>((br.play_addr||{}).url_list||[]).forEach(p));return o[0]||""})`;

const HABIT_LABELS = {
  "open-player": "打开播放器",
  "open-workbench": "打开工作台",
  "open-console": "打开任务中心（进度/失败/日志）",
  "check-deps": "检查依赖与环境",
  "watch-reset": "清空目录监听记录",
  "queue-open": "批量队列",
  "watch-scan": "目录监听扫描",
  "watch-toggle": "目录监听开关",
  "import-link": "贴链接生成笔记",
  "import-clipboard": "从剪贴板生成笔记",
  "add-timestamp": "打时间戳",
  "summarize-note": "模型总结当前笔记",
  "translate-note": "翻译当前笔记",
  "ocr-image": "图片 OCR",
  "ocr-image-folder": "批量图片 OCR",
  "make-canvas": "生成 Canvas",
  "distill-book": "拆书",
  "enrich-clippings": "补全旧剪藏",
  "write-habits": "生成使用习惯笔记",
  "habit-feedback": "写反馈邮件（附使用习惯）",
  "open-fav-hub": "打开我的收藏",
  "open-fav-gallery": "抖音收藏选片",
  "open-bili-fav": "B站收藏选片",
  "upgrade-douyin-notes": "抖音笔记补播放器",
  "strip-douyin-titles": "抖音笔记去重复标题",
  "sync-douyin-fav": "抖音一键同步收藏",
  "douyin-cookie": "抓抖音 Cookie",
  "player-load": "加载视频",
  timestamp: "播放器里打时间戳",
  "bili-fav-play": "播放 B站 收藏视频",
  "capture-frame": "截一帧当封面",
  "video-index": "生成视频索引",
  "export-anki": "导出 Anki 卡片",
  "ask-video": "就视频向模型提问",
  "kb-open": "知识库搜索与问答",
  "kb-rebuild": "重建知识库索引",
  "build-concepts": "生成概念词条",
  "visual-note": "读画面文字（本地 OCR，不花 token）",
  "subtitle-note": "字幕转写生成笔记",
  "open-failures": "失败清单",
  "vns-help": "打开手册（更多功能）",
  "vns-onboarding": "新手引导（体检+权限）",
  "vns-templates": "新建笔记时选模板",
  "jump-timestamp": "点时间戳跳转",
};

