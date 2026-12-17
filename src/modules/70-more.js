/**
 * 「全部功能」目录（入口收敛）：
 * 侧栏只留两个图标（我的收藏 / 播放器），其余动作不再各占一个入口，
 * 统一收进 帮助 / 更多功能 里的分组面板，命令面板按「常用 · / 高级 · / 兼容 ·」分组。
 * 这里的 cmd 是命令 id（不带插件前缀），点击时用 app.commands.executeCommandById 执行。
 */
const VNS_MORE_GROUPS = [
  {
    title: "生成笔记",
    items: [
      { label: "工作台（贴链接 / 收藏 / 知识库）", cmd: "open-workbench", primary: true, hint: "左侧唯一图标：贴链接、收藏夹、知识库、批量队列都从这里进" },
      { label: "贴链接生成", cmd: "import-link", primary: true, hint: "粘贴抖音 / B站 链接，直接生成笔记" },
      { label: "从剪贴板生成", cmd: "import-clipboard" },
      { label: "把当前笔记里的链接生成内容", cmd: "fill-link-note", hint: "笔记里只贴了一条抖音链接时，打开就自动补" },
      { label: "我的收藏（选片）", cmd: "open-fav-hub", primary: true, hint: "按收藏夹挑视频，自己选要生成哪些" },
      { label: "打开播放器", cmd: "open-player" },
    ],
  },
  {
    title: "收藏与同步",
    items: [
      { label: "批量队列（跨收藏夹统一生成）", cmd: "queue-open", primary: true, hint: "抖音 + B站收藏统一排一条队列：限速、暂停/继续（断点续跑）" },
      { label: "同步抖音收藏", cmd: "sync-douyin-fav", hint: "自动取最近 N 条收藏" },
      { label: "抖音收藏直开（旧入口）", cmd: "open-fav-gallery" },
      { label: "任务控制台（看批量进度/失败）", cmd: "open-console", hint: "右侧常驻面板" },
      { label: "B站收藏夹直开（旧入口）", cmd: "open-bili-fav" },
      { label: "抓取抖音 Cookie", cmd: "douyin-cookie" },
    ],
  },
  {
    title: "分析当前笔记",
    items: [
      { label: "知识库：搜索与问答", cmd: "kb-open", primary: true, hint: "搜遍视频笔记与逐字稿；可让模型综合回答并跳到视频时间点" },
      { label: "打时间戳", cmd: "add-timestamp" },
      { label: "截取当前帧", cmd: "capture-frame" },
      { label: "就当前视频提问", cmd: "ask-video" },
      { label: "用模型总结", cmd: "summarize-note" },
      { label: "翻译成中文", cmd: "translate-note" },
      { label: "图片 OCR 转笔记", cmd: "ocr-image" },
      { label: "图片 OCR 转笔记（整个文件夹）", cmd: "ocr-image-folder" },
      { label: "读画面文字（OCR）", cmd: "visual-note" },
      { label: "字幕转写生成（烧字幕）", cmd: "subtitle-note" },
    ],
  },
  {
    title: "整理与转换",
    items: [
      { label: "概念词条（知识图谱）", cmd: "build-concepts", hint: "把各视频笔记的关键概念汇总成词条笔记 + 概念索引" },
      { label: "生成视频笔记索引页", cmd: "video-index" },
      { label: "金句导出 Anki CSV", cmd: "export-anki" },
      { label: "拆成 Canvas 白板", cmd: "make-canvas" },
      { label: "拆书：书籍转章节", cmd: "distill-book" },
      { label: "补全 Clippings 剪藏", cmd: "enrich-clippings" },
      { label: "给抖音笔记补播放器", cmd: "upgrade-douyin-notes" },
      { label: "去掉抖音笔记里重复的标题", cmd: "strip-douyin-titles" },
    ],
  },
  {
    title: "维护与设置",
    items: [
      { label: "目录监听：立即扫描一次", cmd: "watch-scan", hint: "扫监听文件夹里的新视频/音频，自动转录并生成笔记" },
      { label: "目录监听：开始 / 停止", cmd: "watch-toggle", hint: "开关每 15 秒一次的自动扫描（启动时按设置里的开关决定）" },
      { label: "目录监听：清空处理记录", cmd: "watch-reset", hint: "清空 .vns/watch-state.json，下次扫描重新尝试所有文件（可能重跑失败项）" },
      { label: "知识库：重建索引", cmd: "kb-rebuild", hint: "批量改过笔记或逐字稿后强制重扫" },
      { label: "检查依赖与环境（缺什么点哪里）", cmd: "check-deps", primary: true, hint: "PDF 引擎 / 转录 / OCR / yt-dlp 一次看全" },
      { label: "失败清单（可重试）", cmd: "open-failures", primary: true },
      { label: "三步开始用", cmd: "vns-onboarding" },
      { label: "编辑笔记模板", cmd: "vns-templates" },
      { label: "AI 分析我的使用习惯", cmd: "write-habits" },
      { label: "使用帮助 / 更多功能", cmd: "vns-help" },
    ],
  },
];
