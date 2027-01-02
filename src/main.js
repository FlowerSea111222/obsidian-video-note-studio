// 抖音直链挑选：优先 h264 → play_addr → download_addr → 高码率，并过滤 CDN 占位视频
// （占位片 uuu_265.mp4 只有画面没音轨，喂给 ffmpeg 会报 Output file does not contain any stream）

/** 抖音直链缓存有效期：20 分钟内直接复用（抖音直链通常 1-2 小时后失效） */
const PLAY_CACHE_TTL = 20 * 60 * 1000;
/** 超过这个时间先返回旧直链秒开，同时在后台刷新 */
const PLAY_CACHE_SOFT = 5 * 60 * 1000;

const VIEW_TYPE_PLAYER = "vns-player";

/** 抖音 webview 用独立持久分区：登录态 / Cookie 跨重启保留 */
const DOUYIN_PARTITION = "persist:vns-douyin";
/** 网页阅读用的持久分区：在这里登录过的站点，抓正文时也能带上登录态 */
const WEB_PARTITION = "persist:vns-web";
/** 抓网页用的真实浏览器 UA（旧 UA 带 "Obsidian"，会被部分站点判成非浏览器直给登录页） */
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const LOGIN_WALL_RE = /(登录后(查看|阅读|可见|继续)|扫码登录|请先登录|继续阅读全文|关注后(可见|阅读)|完成安全验证|环境异常|verify you are human|sign in to continue|log in to continue|subscribe to (continue|read))/i;

/** 唯一的延时助手（原先 wait/sleep 在文件里各定义了 4 次） */
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = sleepMs;
const sleep = sleepMs;

/** 分享短链只有手机 UA 才会停在 iesdouyin 落地页，那里才有 canonical / itemId */
const VNS_UA_MOBILE = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
const VIDEO_EXT = ["mp4", "webm", "mkv", "mov", "m4v", "ogv", "avi", "flv", "ts", "mp3", "m4a", "wav", "flac", "ogg"];
const BOOK_EXT = ["md", "txt", "epub"];
/** pdf.js + 自带阅读器外壳：tar → gzip → base64，由 build.mjs 内联 */
const PDFJS_BUNDLE_B64 = "__PDFJS_BUNDLE_B64__";
/* pdf.js 引擎包不再内联：这里只有「文件 → SHA-256」清单（构建时生成，约 16 KB）。
   真正的引擎从 pdfjs.pack / 本机目录 / 设置里的地址 / npm 镜像获取，逐个文件校验后落盘。 */
const PDFJS_FILES_SHA = JSON.parse("__PDFJS_FILES_SHA__");
const PDFJS_PACK_VERSION = 6;
const PDFJS_NPM_TARBALL = "pdfjs-dist/-/pdfjs-dist-6.5.438.tgz";

/** 本地文件选择器允许的类型：音视频 + 文档 */
const DOC_EXT = ["md", "markdown", "txt", "pdf", "epub", "doc", "docx", "rtf"];
const LOCAL_OPEN_EXT = VIDEO_EXT.concat(DOC_EXT);
const DOC_TEXT_EXT = ["md", "markdown", "txt"];

// 提示词模板的唯一来源是 prompts/*.md（构建时内联成 src/modules/05-prompts-data.js）：
//   deep-video.md / deep-article.md / system-note.md / system-note-light.md / system-ask.md / system-book.md
// 旧版内置模板常量（OLD_PROMPT_*）已挪到 src/modules/20-prompts.js，只用于识别老设置。

/* 模板常量与设置项迁移已拆到 src/modules/20-prompts.js（构建时拼回，运行时同作用域） */

const WHISPER_MODELS = [
  ["tiny", "tiny（最快，约 75 MB，准确率低）"],
  ["base", "base（约 145 MB）"],
  ["small", "small（默认，约 480 MB，速度与准确率平衡）"],
  ["medium", "medium（约 1.5 GB）"],
  ["large-v3", "large-v3（约 3 GB，最准，建议 GPU）"],
];
const WHISPER_DEVICES = [
  ["auto", "自动（有 NVIDIA 就用 GPU）"],
  ["cuda", "GPU（CUDA）"],
  ["mps", "Apple Metal（MPS）"],
  ["cpu", "CPU（兼容性最好）"],
];
const WHISPER_LANGS = [
["", "自动检测"],
["zh", "中文"],
["en", "英文"],
["ja", "日文"],
["ko", "韩文"],
["es", "西班牙语"],
["fr", "法语"],
["de", "德语"],
["ru", "俄语"],
    ];

/** 视频地址的归一化键：去掉时间戳/追踪参数、统一小写域名、去尾斜杠。
 * 索引写入与重建都走这里，否则同一视频带 ?t= 或尾斜杠会被当成两条，重复生成笔记。
 */

const VTT_TS = /(\d+):(\d+):(\d+)[.,](\d+)/;
const VTT_META = /^(WEBVTT|NOTE|Kind:|Language:)/;
const VTT_IDX = /^\d+$/;
const VTT_TAG = /<[^>]+>/g;

// ---------------------------------------------------------------------------
// 本机密钥加密（Electron safeStorage → Windows DPAPI / macOS 钥匙串 / libsecret）
// 参考 obsidian-copilot 的 src/encryptionService.ts（MIT）的「桌面前缀 + base64」做法，
// 但**不采用**它那套「硬编码密钥 + WebCrypto」的兜底层：那只是混淆，不是加密。
// 这里的原则：拿不到系统钥匙串就宁可不落盘，绝不把明文写进 data.json。
// ---------------------------------------------------------------------------
const SECRET_PREFIX = "vns_enc_v1:";
// 落盘前要加密的字段：API Key 与抖音 Cookie 都是凭据，明文写进 data.json 等于摊在磁盘上
// biliCookies 是对象：存盘时整体序列化成 JSON 再加密，读回时再解析
const SECRET_FIELDS = ["llmApiKey", "douyinCookieHeader", "biliCookies"];
const SECRET_OBJECT_FIELDS = new Set(["biliCookies"]);
// 1.12.0：浏览器扩展桥接的令牌 / 配对码 / 扩展 Cookie 也按凭据加密落盘
SECRET_FIELDS.push("extensionBridgeToken", "extensionPairingCode", "extensionCookies");
SECRET_OBJECT_FIELDS.add("extensionCookies");
// secretFromPlain / secretToPlain 在 src/modules/10-utils.js（与加解密函数放在一起）
// 只有 API Key 在「拿不到系统钥匙串」时宁可不落盘；Cookie 丢了登录态更烦，退化成明文
const SECRET_DROP_IF_UNSAFE = new Set(["llmApiKey"]);
// 云端语音识别的两家 Key 各自独立加密（issue #14）：绝不覆盖 LLM 的 llmApiKey；拿不到钥匙串时不落明文
SECRET_FIELDS.push("cloudSiliconflowKey", "cloudDoubaoKey");
SECRET_DROP_IF_UNSAFE.add("cloudSiliconflowKey");
SECRET_DROP_IF_UNSAFE.add("cloudDoubaoKey");

class VnsHelpModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    try { this.modalEl.addClass("vns-help-modal"); } catch (e) { /* ignore */ }
    try { this.titleEl.setText("怎么用（1 分钟看完）"); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    const sec = (title, lines) => {
      const wrap = c.createDiv({ cls: "vns-help-sec" });
      wrap.createDiv({ cls: "vns-help-sec-title", text: title });
      for (const line of lines) wrap.createDiv({ cls: "vns-help-sec-line", text: line });
    };
    sec("① 生成一篇笔记", [
      "从左侧「Video Note Studio 工作台」打开：贴链接或进「我的收藏」，也可以打开视频后在右侧播放器点「生成笔记」；等 1～3 分钟，笔记会落到设置的笔记目录（默认 Clippings / 收藏夹同名目录）。",
      "在「我的收藏」里：点卡片可预览/播放，点「生成笔记」就生成；双击卡片直接生成。",
      "生成完，笔记顶部会写「本次生成：用时多久 · 花了多少 token」，不用猜。",
    ]);
    sec("② 想让笔记换个样子", [
      "点下面「编辑笔记模板」：要哪几节、每节什么格式都由你定，留空就用内置（概要 / 要点 / 概念 / 金句）。",
      "改坏了点「恢复内置」再保存，不会丢东西。",
    ]);
    sec("③ 登录一次，之后免登录", [
      "抖音：在工作台「我的收藏」窗口点右上角「登录抖音」→ 弹窗里扫码 → 确认登录成功后会自动保存并关窗。",
      "B站：设置 → 播放与阅读 → 平台登录情况 → B站账号 扫码登录；过期会提示重新登录。",
    ]);
    sec("④ 失败了看哪里", [
      "底部状态栏显示进行到哪一步；弹窗会写清原因和下一步该点什么。",
      "「没配模型」→ 自动弹出配置框，选一家、粘 Key，30 秒搞定。",
      "「取不到直链」→ 确认这条视频能在抖音正常播放；连续失败就切「轻量」模式。",
    ]);
    const more = c.createDiv({ cls: "vns-help-more" });
    more.createDiv({ cls: "vns-help-sec-title", text: "⑤ 全部功能（按用途分组，点一下就执行）" });
    for (const group of VNS_MORE_GROUPS) {
      const box = more.createDiv({ cls: "vns-more-group" });
      box.createDiv({ cls: "vns-more-group-title", text: group.title });
      const grid = box.createDiv({ cls: "vns-help-actions" });
      for (const it of group.items) {
        const b = grid.createEl("button", { cls: it.primary ? "mod-cta" : "", text: it.label });
        if (it.hint) setVnsTooltip(b, it.hint);
        b.onclick = () => {
          this.close();
          setTimeout(() => {
            try { this.app.commands.executeCommandById("video-note-studio:" + it.cmd); }
            catch (e) { vnsNotice(String((e && e.message) || e), 6000); }
          }, 60);
        };
      }
    }
    c.createDiv({ cls: "vns-help-foot", text: "命令面板（Ctrl/⌘+P）里也能找到全部动作：常用以「常用 ·」开头，少数旧入口以「兼容 ·」开头。" });
  }

  onClose() { this.contentEl.empty(); }
}

/* 环境体检 / 下载状态的共用渲染：设置页和「额外文件下载」窗口共用一份，
   host 是承载卡片的容器。原来这段逻辑内联在设置页里，两个窗口都要用就提出来了。 */

/**
 * token 账本：按功能记 input / cached / output，存在 settings.tokenUsage（随设置落盘，不用另开文件）。
 * 只记数、不阻塞；接口没返回 usage 就跳过。
 */

let ACTIVE_PLUGIN = null;

/* 插件启动过的外部进程；插件卸载时要全部杀掉，否则转录会一直跑下去 */
const LIVE_PROCS = new Set();

/** 平台接口节流器：B站 / 抖音各 350ms 最小间隔 */
const hostThrottle = makeHostThrottle(350);

/* ---------- 语音模型下载 ---------- */

const VOICE_MODELS = ["tiny", "base", "small", "medium", "large-v3"];
const VOICE_MODEL_HINT = { tiny: 76, base: 145, small: 484, medium: 1530, "large-v3": 3090 }; // MB 估算，仅用于进度提示

class VideoNoteStudio extends Plugin {
  async onload() {
    ACTIVE_PLUGIN = this;
    this._unloaded = false;
    this._lifeTimers = new Set();
    vnsLog.install();
    await this.loadSettings();
    // 播放位置单独存文件（每 5 秒更新一次，不该反复重写整个 data.json）
    this.ensureProgressLoaded().catch(() => {});
    this.noteIndex = new Map();
    this.addCommand({ id: "retry-video-subtitle", name: "重试获取视频字幕", callback: () => this.retryActiveVideoSubtitle().catch((e) => this.fail(e)) });
    this.addCommand({ id: "archive-video-content", name: "预览视频内容归档", callback: () => this.previewVideoArchive().catch((e) => this.fail(e)) });
    this.addCommand({ id: "rename-bili-course-folder", name: "整理当前课程目录名", callback: () => this.previewCourseFolderRename().catch((e) => this.fail(e)) });
    this.pendingUrl = null;
    // 平台健康（Cookie 过期 / 抓不到直链 / 转录环境缺失）：只做提示与降级判断，不改配置
    this.health = new PlatformHealth(this.app);

    this.registerView(VIEW_TYPE_PLAYER, (leaf) => new VideoPlayerView(leaf, this));
    // 1.11.4：任务控制台从右侧边栏移到「工作台 → 任务中心」弹窗，清掉旧版本留在布局里的 vns-console 视图
    try { for (const leaf of this.app.workspace.getLeavesOfType("vns-console")) leaf.detach(); } catch (e) { /* ignore */ }
    this.registerMarkdownCodeBlockProcessor("vns-player", (source, el) => {
      this.renderNotePlayer(String(source || "").trim(), el);
    });
    this.registerObsidianProtocolHandler("vns", (params) => this.handleVnsProtocol(params));
    // 1.12.0：浏览器扩展桥接（只监听 127.0.0.1；令牌 / 配对码保存在加密设置里）
    this._extensionBridge = new VnsExtensionBridge(this);
    this._extensionBridge.start().catch((e) => console.warn("[vns] 浏览器扩展桥接启动失败：", e && e.message));
    this.register(() => { try { this._extensionBridge && this._extensionBridge.stop(); } catch (e) { /* ignore */ } });
    this.setupBiliReferer();
    this.bridgePath = this.resolveBridgePath();
    this.ensureBridgeFile();
    this.registerSourceClick();
    // 先把笔记渲染出来，再开右侧播放器（400ms 防抖）：两件事不再抢主线程
    this.registerEvent(this.app.workspace.on("file-open", (file) => {
      clearTimeout(this._autoOpenTimer);
      this._autoOpenTimer = this.later(() => {
        if (this.app.workspace.getActiveFile() !== file) return;
        this.maybeAutoOpenPlayer(file).catch((e) => console.debug("[vns] 自动打开播放器失败", e));
      }, 400);
    }));
    // 侧栏只留一个入口：工作台（贴链接 / 我的收藏 / 知识库 / 批量队列 / 概念词条都从它进）
    this.addRibbonIcon("layout-grid", "Video Note Studio 工作台", () => this.openWorkbench());
    this.addSettingTab(new VnsSettingTab(this.app, this));

    // 状态栏：生成进度常驻（切走笔记也不丢），点一下回到播放器
    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("vns-statusbar");
    setElStyle(this.statusBarEl, "display", "none");
    this.statusBarEl.setAttribute("aria-label", "Video Note Studio 任务进度");
    this.statusBarEl.addEventListener("click", () => {
      if (this._sbClick) { try { this._sbClick(); return; } catch (e) { /* 落到下面打开播放器 */ } }
      this.openPlayer();
    });

    // 失败徽标（1.9.1）：有失败就在状态栏亮一个可点的角标，用户不用去翻命令面板
    this.failBadgeEl = this.addStatusBarItem();
    this.failBadgeEl.addClass("vns-fail-badge");
    setElStyle(this.failBadgeEl, "display", "none");
    this.failBadgeEl.setAttribute("aria-label", "Video Note Studio 失败任务");
    this.failBadgeEl.addEventListener("click", () => { try { this.openFailures(); } catch (e) { /* ignore */ } });
    this.later(() => { this.refreshFailureBadge().catch(() => {}); }, 2500);

    const cmd = (id, name, fn) => this.addCommand({ id, name, callback: () => { this.recordHabit(id); Promise.resolve(fn()).catch((e) => this.fail(e)); } });

    cmd("open-player", "常用 · 打开视频播放器", () => this.openPlayer());
    cmd("open-workbench", "常用 · 打开工作台（贴链接 / 收藏 / 知识库）", () => this.openWorkbench());
    cmd("import-link", "常用 · 贴链接生成笔记", () => this.importLinkPrompt());
    cmd("import-clipboard", "常用 · 从剪贴板生成笔记", async () => {
      const text = await navigator.clipboard.readText();
      await this.importLinkAuto(text.trim());
    });
    cmd("add-timestamp", "常用 · 给当前笔记打时间戳", () => this.timestampToNote());
    cmd("capture-frame", "常用 · 截取当前帧写入笔记", () => {
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
      if (leaf && leaf.view instanceof VideoPlayerView) return leaf.view.captureFrame();
      vnsNotice("先打开视频播放器并加载一个视频", 5000);
    });
    cmd("video-index", "高级 · 生成视频笔记索引页", () => this.buildVideoNoteIndex());
    cmd("kb-open", "常用 · 知识库：搜索与问答", () => this.openKb());
    cmd("kb-rebuild", "高级 · 知识库：重建索引", () => this.kbRebuildAndNotify());
    cmd("build-concepts", "高级 · 生成概念词条（知识图谱）", () => this.buildConceptNotes());
    cmd("queue-open", "常用 · 批量队列（跨收藏夹统一转录/生成）", () => this.openQueue());
    cmd("watch-scan", "高级 · 目录监听：立即扫描一次", () => this.watchScanAndNotify());
    cmd("watch-toggle", "高级 · 目录监听：开始 / 停止", () => this.toggleWatch());
    cmd("watch-reset", "高级 · 目录监听：清空处理记录（重新尝试全部）", () => this.watchResetState());
    cmd("export-anki", "高级 · 把当前笔记的金句导出为 Anki CSV", () => this.exportQuotesToAnki());
    cmd("ask-video", "高级 · 就当前视频提问（基于逐字稿）", () => this.askAboutVideo());
    cmd("summarize-note", "高级 · 用模型总结当前笔记", () => this.summarizeCurrentNote());
    cmd("translate-note", "高级 · 把当前笔记翻译成中文", () => this.translateCurrentNote());
    cmd("ocr-image", "高级 · 图片 OCR 转笔记", () => this.ocrPrompt());
    cmd("ocr-image-folder", "高级 · 图片 OCR 转笔记（整个文件夹）", () => this.ocrFolderPrompt());
    cmd("visual-note", "高级 · 读画面文字（本地 OCR，0 token）", () => {
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
      const view = leaf && leaf.view;
      if (!view || !view.link) { vnsNotice("先打开视频播放器并加载一个视频", 6000); return; }
      return view.runVisualNote();
    });
    cmd("subtitle-note", "高级 · 字幕转写生成笔记（画面烧字幕的视频）", () => {
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
      const view = leaf && leaf.view;
      if (!view || !view.link) { vnsNotice("先打开视频播放器并加载一个视频", 6000); return; }
      return view.runSubtitleNote();
    });
    cmd("make-canvas", "高级 · 把当前笔记拆成 Canvas 白板", () => this.canvasFromActiveNote());
    cmd("distill-book", "高级 · 拆书：书籍转章节笔记", () => this.distillBookPrompt());
    cmd("enrich-clippings", "高级 · 补全 Clippings 里的视频剪藏", () => this.enrichClippings());
    cmd("write-habits", "高级 · AI 分析我的使用习惯（生成一篇笔记）", () => this.writeHabitNote());
    cmd("open-fav-hub", "常用 · 我的收藏（选片生成笔记）", () => this.openFavHub());
    cmd("open-fav-gallery", "兼容 · 抖音收藏直开（旧入口）", () => this.openFavGallery());
    cmd("open-console", "任务 · 打开任务中心（进度/失败/日志）", () => this.openConsole());
    cmd("open-failures", "常用 · 失败清单（可重试）", () => this.openFailures());
    cmd("vns-help", "常用 · 使用帮助 / 更多功能", () => this.openHelp());
    cmd("check-deps", "常用 · 检查依赖与环境（缺什么点哪里）", async () => {
      await this.checkDependencies();
      this.openSettingsTo("asr");
    });
    cmd("vns-onboarding", "常用 · 三步开始用（模型 / 登录 / 试一条）", () => new VnsOnboardingModal(this.app, this).open());
    cmd("vns-templates", "高级 · 编辑提示词模板（决定笔记长什么样）", () => new VnsTemplateModal(this.app, this).open());
    cmd("open-bili-fav", "兼容 · B站收藏夹直开（旧入口）", () => this.openBiliFav());
    cmd("upgrade-douyin-notes", "高级 · 抖音笔记：为正文补播放器", () => this.upgradeDouyinNotes());
    cmd("strip-douyin-titles", "高级 · 抖音笔记：去掉正文里重复的标题", () => this.stripNoteTitleDuplicates());
    cmd("sync-douyin-fav", "兼容 · 抖音一键同步收藏（自动最近 N 条）", () => this.openFavSync());
    cmd("douyin-cookie", "高级 · 抖音：打开登录窗口", async () => {
      const had = this.hasDouyinLogin();
      const r = await this.probeDouyinCookies("", { relogin: had });
      vnsNotice(r && r.ok
        ? `抖音已登录，Cookie 已保存（${this.douyinCookieInfo()}）`
        : (had ? "已保持当前抖音登录状态" : "还没登录成功：在登录窗口里完成扫码登录后再试"), 8000);
    });

    this.app.workspace.onLayoutReady(() => {
      // 启动期重建走合并调度：和下方 metadataCache resolved 的去抖成一次，避免全库连扫两遍
      this.scheduleRebuildIndex();
      this.maybeAutoSyncFavorites();
      // 依赖自检：只读检查，缺件时给一句可执行的下一步（3 天一次）。
      // 它会起好几组子进程（python 候选 / yt-dlp / ffmpeg…），延后到启动 10 秒后再跑，避开启动高峰
      this.later(() => { try { this._maybeSelfCheckDeps(); } catch (e) { /* ignore */ } }, 10000);
      // 全新安装：第一次打开弹一次欢迎页（老用户 loadSettings 已把 onboarded 置真）
        if (this.settings.onboarded === false) {
          this.later(() => {
            try { new VnsWelcomeModal(this.app, this).open(); } catch (e) { console.debug("[vns] 欢迎页失败", e); }
          }, 1800);
        }
      // 收藏页 / 隐藏 webview 的预热只在真的用到时触发（见 warmFavWebviews / ensureHiddenWv 的调用点），
      // 不再在每次启动时无条件创建两个隐藏 webview：对不用收藏 / 抖音直链的用户是多余的内存与网络开销
      // 目录监听：watchEnabled 且填了文件夹时，每 15 秒扫一次（启动 3 秒后再开始）
      this.later(() => { try { this.restartWatch(); } catch (e) { /* ignore */ } }, 3000);
      // 统一队列：上次有未完成条目就在启动后提醒一次
      this.later(() => { this.maybePromptResumeQueue().catch(() => {}); }, 9000);
    });
    this.registerInterval(window.setInterval(() => this.maybeTimerSync(), 60 * 1000));
    this.registerEvent(this.app.vault.on("rename", (f, old) => this.reindexFile(f, old)));
    // 笔记索引补建：metadataCache 就绪/属性变化、文件删除都要同步，不能只在启动时建一次
    this.registerEvent(this.app.metadataCache.on("resolved", () => {
      this._indexRetries = 0;
      this.scheduleRebuildIndex();
    }));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => { try { this.reindexFile(file); } catch (e) { /* ignore */ } }));
    this.registerEvent(this.app.vault.on("delete", (f) => {
      try { for (const [k, v] of this.noteIndex) if (v === f.path) this.noteIndex.delete(k); } catch (e) { /* ignore */ }
    }));
  }

  onunload() {
    // 官方指南：不要在 onunload 里 detachLeavesOfType——用户更新插件时 leaf 会被原地重建
    // 还没触发的延时任务（启动预热、欢迎页、续跑提醒等）随插件一起取消，避免卸载后又把 webview 挂回去
    try { this.teardownBiliReferer(); } catch (e) { /* ignore */ }
    this._unloaded = true;
    for (const t of this._lifeTimers || []) { try { clearTimeout(t); } catch (e) { /* ignore */ } }
    this._lifeTimers = null;
    try { vnsLog.uninstall(); } catch (e) { /* ignore */ }
    try { this.closeConsole(); } catch (e) { /* ignore */ }
    try { if (this._extensionBridge) this._extensionBridge.stop(); } catch (e) { /* ignore */ }
    this._extensionBridge = null;
    if (this._usageTimer) clearTimeout(this._usageTimer);
    if (this._summaryCacheTimer) clearTimeout(this._summaryCacheTimer);
    // 播放位置有 5 秒合并写窗口，卸载前补一次，别丢了最后那段
    if (this._progressTimer) { clearTimeout(this._progressTimer); this._progressTimer = 0; }
    try { this.flushProgress(); } catch (e) { /* ignore */ }
    // 常驻转录 worker 占着 2–3 GB 显存，卸载时一定收掉
    if (this._asrIdleTimer) { clearTimeout(this._asrIdleTimer); this._asrIdleTimer = 0; }
    try { this.stopAsrWorker(); } catch (e) { /* ignore */ }
    if (ACTIVE_PLUGIN === this) ACTIVE_PLUGIN = null;
    if (this._habitTimer) clearTimeout(this._habitTimer);
    try { if (this._favCacheT) clearTimeout(this._favCacheT); } catch (e) { /* ignore */ }
    try {
      if (this._favHost && this._favHost.isConnected) this._favHost.remove();
    } catch (e) { /* ignore */ }
    this._favHost = null;
    this._favWv = null;
    this._favFwv = null;
    this._favSignerOk = false;
    this._favFwvOk = false;
    // 隐藏的抖音 webview 带着登录态，禁用插件必须一起撤掉
    try { if (this._hwvBox && this._hwvBox.isConnected) this._hwvBox.remove(); } catch (e) { /* ignore */ }
    this._hwvBox = null;
    this._hwv = null;
    this._hwvOk = false;
    // 转录 / yt-dlp 子进程不杀会继续跑几分钟，large-v3 要吃掉几个 G 内存
    try { killAllProcs(); } catch (e) { /* ignore */ }
    // 本机媒体服务：register 里的清理已覆盖，这里再兜一次（含 keep-alive 存量连接）
    try {
      if (this._mediaProxy) {
        this._mediaProxy.closeAllConnections?.();
        this._mediaProxy.close();
      }
    } catch (e) { /* ignore */ }
    this._mediaProxy = null;
    this._mediaProxyPort = 0;
    this._mediaProxyReady = null;
    // pdf.js worker 的 Blob URL
    try { if (this._pdfWorkerUrl) URL.revokeObjectURL(this._pdfWorkerUrl); } catch (e) { /* ignore */ }
    this._pdfWorkerUrl = null;
    this._pdfjsLib = null;
    this._pdfViewerMod = null;
    try { if (this._watchTimer) clearInterval(this._watchTimer); } catch (e) { /* ignore */ }
    this._watchTimer = null;
    try { if (this._watchInitTimer) clearTimeout(this._watchInitTimer); } catch (e) { /* ignore */ }
    this._watchInitTimer = null;
    try { if (this._biliFavTimer) clearTimeout(this._biliFavTimer); } catch (e) { /* ignore */ }
    try { if (this._biliFavT) clearTimeout(this._biliFavT); } catch (e) { /* ignore */ }
  }

  /* ---------- 语音模型下载 / 环境准备 ---------- */

  async loadSettings() {
    const raw = await this.loadData();
    let needSave = false;   // 迁移改过配置就合并到最后写一次，避免启动时连写多遍 data.json
    this.settings = Object.assign({}, DEFAULT_SETTINGS, raw);
    // 老配置可能只有 inboxFolder（旧「收件箱目录」）或 contentRoot 仍是默认 Clippings 而 inboxFolder 已自定义：
    // 以前 contentRoot 优先会把用户指定过的目录吞回 Clippings，这里优先保留非默认值
    {
      const rawRoot = String(raw?.contentRoot || "").trim();
      const rawInbox = String(raw?.inboxFolder || "").trim();
      const pickRoot = rawRoot && (rawRoot !== "Clippings" || !rawInbox || rawInbox === "Clippings")
        ? rawRoot : (rawInbox || rawRoot || DEFAULT_SETTINGS.inboxFolder);
      this.settings.contentRoot = pickRoot || DEFAULT_SETTINGS.inboxFolder;
    }
    // 1.7.1：删掉两个空开关（附件目录 / B站画质档位），老配置里的残留键也要清掉，
    // 否则设置页看着没了、data.json 里还留着，诊断和导出一看就前后矛盾
    delete this.settings.favAttachFolder;
    delete this.settings.biliNativeQn;
    // 1.10.3：「链接即笔记」功能已删除，清掉老配置里残留的开关
    delete this.settings.linkAutoFill;
    // 批量队列间隔固定为默认值（2s / B站 3s），老配置里残留的可调项也清掉
    delete this.settings.queueDelaySec;
    delete this.settings.queueBiliDelaySec;
    // 1.12.7：字幕生成固定开启，不再在设置页提供开关；老配置里残留的关闭值也清掉（否则关过的人会一直不生成）
    if (this.settings.subtitleEnabled !== undefined) {
      delete this.settings.subtitleEnabled;
      needSave = true;
    }
    // 1.5.1：字段层面的迁移先跑，后面的逻辑才能假定类型正确（返回变更数，便于诊断）
    this.schemaMigrated = migrateSettingsSchema(this.settings);
    // 密钥字段：磁盘只存密文，内存里用明文；老版本留下的明文配置在下次保存时自动换成密文
    this.secretStatus = { available: !!getSafeStorage(), migrated: false, failed: false };
    for (const f of SECRET_FIELDS) {
      const v = this.settings[f];
      if (!v || (SECRET_OBJECT_FIELDS.has(f) && !Object.keys(v).length)) continue;
      if (isEncryptedSecret(v)) {
        const plain = decryptSecret(v);
        if (plain === null) { this.settings[f] = SECRET_OBJECT_FIELDS.has(f) ? {} : ""; this.secretStatus.failed = true; }
        else this.settings[f] = secretFromPlain(f, plain);
      } else {
        this.secretStatus.migrated = true;   // 明文：内存留着用，落盘时加密
      }
    }
    if (this.secretStatus.migrated) needSave = true;
    // 1.2.2：旧内置笔记模板（带章节 + 行动清单）一次性换成新模板
    if (migratePromptTemplates(this.settings)) needSave = true;
    // 0.9.42：只有「全新安装」才弹欢迎页；老用户升级上来不打扰（把 onboarded 直接置真）
    if (this.settings.onboarded === undefined) {
      const isFresh = !raw || Object.keys(raw || {}).length <= 3;
      this.settings.onboarded = !isFresh;
    }
    // 0.9.10 起收藏笔记按收藏夹分类直接落在库根目录，旧的默认目录「抖音收藏」按未设置处理
    if (this.settings.favFolder === "抖音收藏") this.settings.favFolder = "";
    // 收藏笔记目录合并成一套（抖音 + B站共用 favFolder）：
    // 旧配置里只单独设了「B站收藏笔记目录」的，统一收录为收藏笔记目录；旧键不再保留
    if ("biliFavFolder" in this.settings) {
      const legacyBiliFavFolder = String(this.settings.biliFavFolder || "").trim();
      if (legacyBiliFavFolder && !String(this.settings.favFolder || "").trim()) this.settings.favFolder = legacyBiliFavFolder;
      delete this.settings.biliFavFolder;
      needSave = true;
    }
    // 0.9.35：内置 PDF 阅读器改成在插件里直接渲染，0.9.34 默认关掉的配置一次性打开
    if (this.settings.pdfEmbeddedMigrated !== true) {
      this.settings.pdfEmbedded = true;
      this.settings.pdfEmbeddedMigrated = true;
      needSave = true;
    }
    // B站原生播放器已固定开启（不再有设置开关）：老配置里残留的 biliNative / biliNativeMigrated 键清掉
    delete this.settings.biliNative;
    delete this.settings.biliNativeMigrated;
    // 1.11.9：自动同步（启动时 + 定时）默认关闭；历史配置里开着的也一次性关掉，需要用户手动重新开启
    if (this.settings.favAutoSyncMigrated !== true) {
      this.settings.favAutoSync = false;
      this.settings.favEveryMin = 0;
      this.settings.favAutoSyncMigrated = true;
      needSave = true;
    }
    // 1.11.12：登录方式还原为内嵌浏览器，清掉 1.11.10/1.11.11 残留的浏览器 Cookie 来源设置
    if ("cookieSources" in this.settings || "ytCookieBrowser" in this.settings || "ytCookieFile" in this.settings) {
      delete this.settings.cookieSources;
      delete this.settings.ytCookieBrowser;
      delete this.settings.ytCookieFile;
      needSave = true;
    }
    // 1.2.3：这五个开关从设置页撤下、行为固定为「开」（老配置里存过 false 的一并纠正）
    for (const k of ["autoSummarize", "deepNotes", "autoTags", "asrProofread"]) this.settings[k] = true;
    this.settings.noteMode = "auto";
    // 云端语音识别（issue #14）：引擎/厂商只认合法值，默认本地 Whisper；网址留空回退官方地址
    if (this.settings.cloudAsrEngine !== "cloud") this.settings.cloudAsrEngine = "local";
    if (!CLOUD_ASR_PROVIDERS.includes(this.settings.cloudAsrProvider)) this.settings.cloudAsrProvider = "siliconflow";
    if (!String(this.settings.cloudSiliconflowBaseUrl || "").trim()) this.settings.cloudSiliconflowBaseUrl = CLOUD_ASR_DEFAULTS.siliconflowBaseUrl;
    if (!String(this.settings.cloudSiliconflowModel || "").trim()) this.settings.cloudSiliconflowModel = CLOUD_ASR_DEFAULTS.siliconflowModel;
    if (!String(this.settings.cloudDoubaoBaseUrl || "").trim()) this.settings.cloudDoubaoBaseUrl = CLOUD_ASR_DEFAULTS.doubaoBaseUrl;
    if (!String(this.settings.cloudDoubaoModel || "").trim()) this.settings.cloudDoubaoModel = CLOUD_DOUBAO_FLASH_MODEL;
    // 1.10.3：以下四项固定开启（设置页不再提供开关），老配置里存过的 false 一并纠正
    for (const k of ["clipperCompat", "favCoverCache", "favPrefetch", "favGuessFolder", "localOcr"]) this.settings[k] = true;
    // 1.10.3：PDF 打开方式 / PDF 色彩 / 网页阅读视图改为固定默认行为（设置页不再显示这三项，老配置也纠正）
    this.settings.pdfEmbedded = true;
    this.settings.pdfColor = "auto";
    this.settings.readerMode = "body";
    // 1.11.12：网盘视频固定走插件播放器直连（设置页不再提供开关），老配置里存过的 false 一并纠正
    this.settings.netdiskNative = true;
    this._coverIndex = null;
    this.loadCoverIndex().catch(() => {});
    // 模型目录：内置副本 + 上次成功拉取的缓存；网络失败不阻塞设置页。
    this._rawData = (raw && typeof raw === "object") ? raw : null;
    if (this._rawData && this._rawData.modelCatalogCache && !this.settings.modelCatalogCache) this.settings.modelCatalogCache = this._rawData.modelCatalogCache;
    this.modelCatalog = this.loadModelCatalog();
    await this.applyBiliCookies();
    await this.syncDouyinCookiesFromSession();
    if (needSave) await this.saveSettings().catch((e) => swallow("保存设置", e));
  }
  async saveSettings() {
    this._kbEmbedDown = null;   // 设置改过（可能刚填好向量模型）：允许语义检索重新尝试
    const data = Object.assign({}, this.settings);
    for (const f of SECRET_FIELDS) {
      const v = this.settings[f];
      const plain = secretToPlain(f, v);
      if (!plain) { data[f] = SECRET_OBJECT_FIELDS.has(f) ? {} : ""; continue; }
      if (!SECRET_OBJECT_FIELDS.has(f) && isEncryptedSecret(v)) { data[f] = v; continue; }
      const enc = encryptSecret(plain);
      if (!enc) {
        if (this.secretStatus) this.secretStatus.available = false;
        if (SECRET_DROP_IF_UNSAFE.has(f)) {
          // 拿不到系统钥匙串：API Key 宁可不落盘（重新输一次就好），只在本进程内存里生效
          delete data[f];
          if (!this._secretWarned) {
            this._secretWarned = true;
            vnsNotice("当前环境拿不到系统钥匙串，API Key 没有写入磁盘（只在本次运行有效）", 12000);
          }
        } else {
          // Cookie 类：拿不到钥匙串就照旧存明文，别把登录态悄悄弄丢
          data[f] = v;
          console.debug("[vns] 拿不到系统钥匙串，Cookie 以明文落盘", f);
        }
        continue;
      }
      data[f] = enc;
    }
    // 写盘失败是「设置看起来改了、重启又变回去」的根源，必须进诊断日志
    try {
      await this.saveData(data);
    } catch (e) {
      console.debug("[vns] 设置写入失败", (e && e.message) || e);
      throw e;
    }
  }

  /** 可随时取消的「启动后延时任务」：卸载时统一清掉，不让回调在禁用后还执行 */
  later(fn, ms) {
    if (this._unloaded) return 0;
    const t = setTimeout(() => {
      try { if (this._lifeTimers) this._lifeTimers.delete(t); } catch (e) { /* ignore */ }
      if (this._unloaded) return;
      try { fn(); } catch (e) { console.debug("[vns] 延时任务失败", e && e.message); }
    }, ms);
    try { if (this._lifeTimers) this._lifeTimers.add(t); } catch (e) { /* ignore */ }
    return t;
  }

  /**
   * 外部协议链接（obsidian://vns?cmd=...）触发有副作用的动作前先弹确认：
   * 任意 Markdown 链接或外部页面可以拼出这类地址，不能让它们静默消耗 token / 打开登录窗口。
   */
  confirmExternalAction(kind, detail) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; resolve(v); } };
      try {
        const modal = new VnsConfirmModal(this.app, {
          title: kind === "favsync" ? "通过外部链接打开收藏同步？" : "通过外部链接生成笔记？",
          detail: (kind === "favsync"
            ? "这个链接来自外部协议（obsidian://vns）。继续会打开抖音收藏登录/同步窗口。"
            : "这个链接来自外部协议（obsidian://vns）。继续会抓取该地址并调用大模型生成笔记，可能消耗 token。")
            + (detail ? `\n${detail}` : ""),
          okText: "继续",
          cancelText: "取消",
        }, () => done(true));
        const origClose = modal.onClose.bind(modal);
        modal.onClose = () => {
          try { origClose(); } catch (e) { /* ignore */ }
          // 点「继续」时 onOk 已先把 Promise 置为 true；取消 / 关闭走这里（settled 防重复）
          done(modal.chosen === true);
        };
        modal.open();
      } catch (e) {
        done(false);
      }
      // 极端情况（弹窗被外部强制关闭且没回调 onClose）：按取消处理
      const t = setTimeout(() => done(false), 5 * 60 * 1000);
      if (t && typeof t.unref === "function") t.unref();
    });
  }

  /**
   * 首次把语音识别引擎切到「云端识别」时的确认：音频会上传到第三方语音服务。
   * 用户点「允许上传」才把 cloudAsrConsent 置真；取消则保持本地 Whisper。
   * 离线测试接口：plugin._cloudAsrConfirmImpl 可替换确认逻辑。
   */
  confirmCloudAsrUpload() {
    return new Promise((resolve) => {
      if (typeof this._cloudAsrConfirmImpl === "function") {
        Promise.resolve().then(() => this._cloudAsrConfirmImpl()).then((v) => resolve(v === true), () => resolve(false));
        return;
      }
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; resolve(v); } };
      try {
        const cfg = cloudAsrConfig(this.settings);
        const modal = new VnsConfirmModal(this.app, {
          title: "开启云端语音识别？",
          detail: "音频将上传到第三方语音服务：" + cloudAsrProviderLabel(cfg.provider) + "（" + cfg.baseUrl + "）。\n"
            + "本地 Whisper 不会上传音频；云端识别需要自备 API Key，产生的费用由你与语音服务商结算。\n"
            + "识别失败时会直接报出原因，不会悄悄改跑本地 Whisper。",
          okText: "允许上传并开启",
          cancelText: "仍用本地 Whisper",
        }, () => {
          this.settings.cloudAsrConsent = true;
          this.saveSettings().catch(() => {});
          vnsNotice("已开启云端识别：音频将上传到 " + cloudAsrProviderLabel(cfg.provider), 5000);
          done(true);
        });
        const origClose = modal.onClose.bind(modal);
        modal.onClose = () => {
          try { origClose(); } catch (e) { /* ignore */ }
          done(modal.chosen === true);
        };
        modal.open();
      } catch (e) {
        done(false);
      }
      const t = setTimeout(() => done(false), 5 * 60 * 1000);
      if (t && typeof t.unref === "function") t.unref();
    });
  }

  fail(e) {
    console.error("[video-note-studio]", e);
    vnsNotice(`出错了：${e && e.message ? e.message : e}`, 8000);
  }

  /* ---------- 播放器 ---------- */
  async openPlayer(silent) {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    if (!leaf) {
      const mode = "split";   // 播放器固定分屏打开（原设置项已删除）
      leaf = this.app.workspace.getLeaf(mode);
      await leaf.setViewState({ type: VIEW_TYPE_PLAYER, active: !silent });
    }
    if (!silent) this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  /** 打开笔记时自动加载对应内容：视频进播放器，网页文章在右侧打开阅读视图 */
  async maybeAutoOpenPlayer(file) {
    if (!this.settings.autoOpenPlayerOnNote) return;
    if (!(file instanceof TFile) || file.extension !== "md") return;
    let fm = null;
    try {
      const cache = this.app.metadataCache.getFileCache(file);
      fm = cache && cache.frontmatter;
    } catch (e) { /* ignore */ }
    const raw = fm && (fm.source || fm.Source || fm.url);
    if (!raw) return;
    const video = this.resolveVideoUrl(String(raw));
    const article = video ? null : this.resolveArticleUrl(String(raw));
    const url = video || article;
    if (!url) return;
    // 同一篇笔记 + 同一链接只自动加载一次，避免来回切标签页时反复重载
    if (this._autoOpenedFor === file.path && this._autoOpenedUrl === url) return;
    this._autoOpenedFor = file.path;
    this._autoOpenedUrl = url;
    if (article) await this.openArticleReader(url, { silent: true });
    else await this.playVideoUrl(url, { silent: true });
  }

  /** 点击笔记属性里的 source → 视频走播放器，网页/公众号文章在右侧分栏打开阅读视图 */
  registerSourceClick() {
    // 合并成单个 document 捕获监听：先看 <a>，未命中再看属性面板 source 字段的原始文本值；命中即 return，避免重复打开
    this.registerDomEvent(document, "click", (ev) => {
      const el = ev.target;
      if (!el || !el.closest) return;
      // 阅读视图 / 属性面板里的链接点击
      const a = el.closest("a");
      if (a) {
        const href = a.getAttribute("href") || a.getAttribute("data-href") || "";
        const hit = href ? this.resolveSourceUrl(href) : null;
        // 文章只在 source 属性里拦；笔记正文里的普通链接照旧走 Obsidian 默认行为
        if (hit && !(["web", "weixin", "netdisk"].includes(hit.kind) && !a.closest('.metadata-property[data-property-key="source"]'))) {
          ev.preventDefault();
          ev.stopPropagation();
          this.openSourceUrl(hit);
          return;
        }
      }
      // 属性面板（Properties）里 source 字段的原始文本值，点击也可播 / 也可看正文
      const prop = el.closest(".metadata-property");
      if (!prop) return;
      const key = prop.getAttribute("data-property-key") || "";
      if (key !== "source") return;
      const valueEl = prop.querySelector(".metadata-property-value a, .metadata-property-value");
      const raw = valueEl ? (valueEl.getAttribute("href") || valueEl.textContent || "") : "";
      const rawHit = this.resolveSourceUrl(raw);
      if (!rawHit) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.openSourceUrl(rawHit);
    }, true);
  }

  /** source 链接分类：视频平台交给播放器，网页文章交给阅读视图 */
  resolveSourceUrl(raw) {
    const video = this.resolveVideoUrl(raw);
    if (video) return { url: video, kind: detectLink(video).kind };
    const article = this.resolveArticleUrl(raw);
    return article ? { url: article, kind: detectLink(article).kind } : null;
  }

  openSourceUrl(hit) {
    if (!hit) return;
    if (["web", "weixin", "netdisk"].includes(hit.kind)) return this.openArticleReader(hit.url);
    return this.playVideoUrl(hit.url);
  }

  /** 网页文章：在右侧分栏弹出阅读视图（已有播放器 leaf 就复用，不挤掉当前笔记） */
  async openArticleReader(url, opts) {
    const silent = !!(opts && opts.silent);
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    if (!leaf) {
      leaf = this.app.workspace.getLeaf("split", "vertical");
      // 自动打开（打开笔记时）不要抢焦点，静默建在右侧
      await leaf.setViewState({ type: VIEW_TYPE_PLAYER, active: !silent });
    }
    if (!silent) this.app.workspace.revealLeaf(leaf);
    const view = leaf && leaf.view;
    if (!(view instanceof VideoPlayerView)) return;
    if (view.urlInput) view.urlInput.value = url;
    await view.load(url, 0, { reader: true });
  }

  /** 从任意 href/文本里还原出视频 URL（兼容 obsidian://、相对链接、裸文本） */
  resolveVideoUrl(raw) {
    let s = String(raw || "").trim();
    if (!s) return null;
    if (s.startsWith("obsidian://")) {
      try {
        const u = new URL(s);
        const target = u.searchParams.get("url") || u.searchParams.get("u") || "";
        s = decodeURIComponent(target);
      } catch (e) { return null; }
    }
    if (/^(bilibili\.com|www\.bilibili\.com|player\.bilibili)/i.test(s)) s = `https://${s}`;
    if (!/^https?:\/\//i.test(s)) return null;
    const kind = detectLink(s).kind;
    if (!["bilibili", "youtube", "tiktok", "douyin", "direct", "short"].includes(kind)) return null;
    return s;
  }

  /** 文章链接（网页 / 公众号 / 网盘）：点击 source 时在右侧阅读视图打开 */
  resolveArticleUrl(raw) {
    let s = String(raw || "").trim();
    if (!s) return null;
    if (s.startsWith("obsidian://")) {
      try {
        const u = new URL(s);
        s = decodeURIComponent(u.searchParams.get("url") || u.searchParams.get("u") || "");
      } catch (e) { return null; }
    }
    if (!/^https?:\/\//i.test(s)) return null;
    return ["web", "weixin", "netdisk"].includes(detectLink(s).kind) ? s : null;
  }

  /** 用播放器 leaf 打开并播放给定链接 */
  async playVideoUrl(url, opts) {
    opts = opts || {};
    const leaf = await this.openPlayer(opts.silent);
    const view = leaf && leaf.view;
    if (!(view instanceof VideoPlayerView)) return;
    if (view.link && view.link.url === url && view.videoEl) return;
    if (view.urlInput) view.urlInput.value = url;
    await view.load(url);
  }

  /** 协议入口白名单：只放行 http(s) 与库内文件，防止外部页面借 obsidian:// 读本机任意路径 */
  async sanitizeProtocolUrl(raw) {
    const u = String(raw || "").trim();
    if (!u) return "";
    if (/^https?:\/\//i.test(u)) return u;
    // 库内相对路径（本地视频笔记的 source / 时间戳链接）：必须是库里真实存在的文件
    if (!/^[A-Za-z]:[\\/]|^\\\\|^\//.test(u)) {
      const rel = normalizePath(u.replace(/^\.\//, ""));
      const af = this.app.vault.getAbstractFileByPath(rel);
      if (af instanceof TFile) return af.path;
    }
    if (!/^[A-Za-z]:[\\/]|^\\\\|^\//.test(u)) return "";
    const ad = this.app.vault.adapter;
    if (!ad || typeof ad.getFullPath !== "function") return "";
    let abs = "";
    let root = "";
    try { abs = nodePath.resolve(u); } catch (e) { return ""; }
    try { root = nodePath.resolve(String(ad.getFullPath("") || "")); } catch (e) { return ""; }
    if (!root) return "";
    const lowAbs = abs.toLowerCase();
    const lowRoot = root.toLowerCase().replace(/[\\/]+$/, "");
    if (lowAbs !== lowRoot && !lowAbs.startsWith(lowRoot + nodePath.sep)) {
      // 库外文件：只放行真实存在的媒体文件（本地视频笔记的时间戳链接需要）；文本/其它路径一律拒绝
      const media = /\.(mp4|m4v|webm|mkv|mov|ogv|avi|flv|ts|mp3|m4a|aac|flac|wav|ogg|opus)$/i.test(abs);
      if (!media || !nodeFs || !nodeFs.existsSync(abs)) return "";
      return abs;
    }
    return nodePath.relative(root, abs).replace(/\\/g, "/");
  }

  async handleVnsProtocol(params) {
    // 诊断/自检类命令会把本机信息写到磁盘，必须先在设置里打开「开发诊断模式」。
    // 否则任意 Markdown 链接或外部页面只要拼一个 vns:// 就能触发抓取与落盘。
    const DEBUG_CMDS = new Set(["upgrade", "playerdom", "playerprobe", "folderpage", "folderapi",
      "favswitch", "favopen", "favgen", "favfoldertest", "probe", "selftest", "fav", "diag", "favdiag", "secretset", "perfprobe", "ctlauto", "notectl", "ctlwatch", "ctlstat"]);
    const cmd = (params && params.cmd) || "";
    if (DEBUG_CMDS.has(cmd) && !this.settings.debugMode) {
      vnsNotice("这是开发诊断命令，请先在 设置 → 支持与反馈 → 开发者诊断 里打开「开发诊断模式」", 6000);
      return;
    }
    if (params && params.cmd === "upgrade") { const r = await this.upgradeDouyinNotes(); writeTmpJson("vns-upgrade.json", r); return; }
    if (params && params.cmd === "playerdom") { await this.runPlayerDomProbe(); return; }
    if (params && params.cmd === "playerprobe") { await this.runPlayerProbe(params.id); return; }
    if (params && params.cmd === "perfprobe") { await this.runPlayPerfProbe(params.id); return; }
    if (params && params.cmd === "ctlauto") { await this.runCtlAutoProbe(params.u || ""); return; }
    if (params && params.cmd === "notectl") { await this.runNoteCtlProbe(); return; }
    if (params && params.cmd === "ctlstat") { await this.runCtlStat(params.t || "player"); return; }
    if (params && params.cmd === "ctlwatch") { await this.runCtlWatch(params.op || "dump", params.t || "note"); return; }
    if (params && params.cmd === "folderpage") { await this.runFolderPageProbe(); return; }
    if (params && params.cmd === "folderapi") { await this.runFolderApiProbe(); return; }
    if (params && params.cmd === "favswitch") { await this.runFavSwitchSelftest(Number(params.i)); return; }
    if (params && params.cmd === "favopen") { await this.runFavOpenSelftest(Number(params.i)); return; }
    if (params && params.cmd === "favgen") { await this.runFavGenSelftest(Number(params.i), Number(params.k)); return; }
    if (params && params.cmd === "favfoldertest") { await this.runFavFolderSelftest(Number(params.i)); return; }
    if (params && params.cmd === "gallery") { await this.openFavGallery(); return; }
    if (params && params.cmd === "probe") { await this.runProbe(params.u); return; }
    if (params && params.cmd === "selftest") { await this.runSelfTest(); return; }
    if (params && params.cmd === "secretset") {
      // 自检：写入（或清空）API Key，并报告磁盘上到底是密文还是明文
      this.settings.llmApiKey = params.v || "";
      await this.saveSettings();
      const raw = (await this.loadData()) || {};
      const disk = String(raw.llmApiKey || "");
      const ss = getSafeStorage();
      const probe = "vns-probe-" + Date.now();
      const enc = encryptSecret(probe);
      const out = {
        at: new Date().toISOString(),
        codeVersion: "secret-r1",
        safeStorage: !!ss,
        roundtrip: !!enc && decryptSecret(enc) === probe,
        setValue: !!params.v,
        diskEncrypted: isEncryptedSecret(disk),
        diskLen: disk.length,
        diskHasPlain: !!disk && !isEncryptedSecret(disk),
        memLen: String(this.settings.llmApiKey || "").length,
      };
      try {
        writeTmpJson("vns-secret.json", out);
      } catch (e) { /* ignore */ }
      vnsNotice(out.diskEncrypted ? "密钥已加密落盘" : (out.setValue ? "密钥未落盘，见 vns-secret.json" : "密钥已清空"), 6000);
      return;
    }
    if (params && params.cmd === "favsync") {
      if (!(await this.confirmExternalAction("favsync", ""))) return;
      this.openFavSync({ limit: parseInt(params.l || "0", 10) || undefined, mode: params.mode || undefined });
      return;
    }
    if (params && params.cmd === "fav") { await this.runDouyinFavDiag(params); return; }
    if (params && params.cmd === "diag") { await this.runDouyinDiag(); return; }
    if (params && params.cmd === "import" && params.u) {
      const safe = await this.sanitizeProtocolUrl(params.u);
      if (!safe) { vnsNotice("已拒绝：只能导入 http(s) 地址或库内文件", 6000); return; }
      if (!(await this.confirmExternalAction("import", safe))) return;
      await this.importLinkAuto(safe); return;
    }
    const u = await this.sanitizeProtocolUrl((params && params.u) || "");
    const t = Math.max(0, parseInt((params && params.t) || "0", 10) || 0);
    if (!u) return;
    this.recordHabit("jump-timestamp");
    const leaf = await this.openPlayer();
    const view = leaf && leaf.view;
    if (!(view instanceof VideoPlayerView)) return;
    if (!view.link || view.link.url !== u) {
      if (view.urlInput) view.urlInput.value = u;
      await view.load(u, t);
    } else {
      view.seek(t);
    }
    if (t > 0) vnsNotice(`已跳转到 ${fmtTime(t)}`, 2000);
  }

  /* ================= 知识库：视频笔记 + 逐字稿索引 / 检索 / 问答（1.9.21） ================= */

  /* ================= 目录监听：本地视频/音频自动转笔记（1.9.22） ================= */

  /* ================= 跨收藏夹统一队列：限速 + 断点续跑（1.9.22） ================= */

  /* ================= 概念词条 / 知识图谱（1.9.22） ================= */

  /* ---------- 抖音 & 分享短链 ---------- */

}

// ---- 子系统（src/asr.js / src/visual.js）----
// 用工厂 + mixin 挂回原型：那 200 多个方法互相调 this.xxx，这样调用点一行都不用改。
// toolbox 是它们用到的模块级工具；tools/check-mixin.cjs 会校验没有漏传。
const SUBSYS_TOOLS = {
  // 云端识别（issue #14）：asr.js 适配器用到的纯函数（补齐遗漏的名字）
  // 云端识别（issue #14）常量：asr.js 适配器也会用到（漏了会 ReferenceError）
  CLOUD_ASR_RETRIES, CLOUD_ASR_CONCURRENCY, CLOUD_ASR_SILICONFLOW_CHUNK_SEC, CLOUD_ASR_SILICONFLOW_MAX_SEC, CLOUD_ASR_DOUBAO_MAX_SEC, CLOUD_ASR_DOUBAO_CHUNK_SEC, CLOUD_ASR_MAX_BODY_BYTES, CLOUD_DOUBAO_OK, CLOUD_DOUBAO_SILENT, CLOUD_DOUBAO_FLASH_MODEL,
  cloudAsrError, cloudAsrErrorText, cloudAsrHttpError, cloudAsrMessageOf, cloudAsrTidyText, cloudAsrParseSilences, cloudAsrSiliconflowBody, cloudAsrParseSiliconflow, cloudAsrDoubaoBody, cloudAsrDoubaoUrl, cloudAsrDoubaoHeaders, cloudAsrParseDoubao, cloudAsrNetworkError, cloudAsrPlanChunks, cloudAsrDistributeText, cloudAsrShiftSegments, cloudAsrMapLimit,
  // whisper.cpp 本地引擎（邮件建议）：mixin 注入纯函数配置/解析器
  modelCatalogLib, catalogMerge, catalogModelService, resolveEffectiveModel, catalogPick, catalogLiveOptions, catalogUsableModels, MODEL_CATALOG_BUILTIN, MODEL_SETTING_KEY, MODEL_TASKS, resolveSiliconflowAsrModel,
  whisperCppEngine, WHISPER_CPP_ENGINE, WHISPER_CPP_DEFAULT_EXE, WHISPER_CPP_DEFAULT_LANGS, whisperCppExe, whisperCppModel, whisperCppLang, whisperCppMetalSupported, whisperCppMetalWanted, whisperCppModelLooksValid, whisperCppFindLocalModels, whisperCppResolveExePath, whisperCppNormalizeResponse, whisperCppParseJson,
  externalProcessEnv,
  resolveExecutableBin,
  runProcess, runProcessBinary, mapLimit, chat,
  cleanSubtitleLine, dedupeSubtitleRows, transcriptLooksBad, pickRelevantTranscript,
  frameHash, frameHashDistance, brightMaskXor, fmtTime, slug, splitSummary,
  isRealPlayUrl, douyinTitleFromDesc, ASR_BRIDGE_B64, LIVE_PROCS, cp,
  nodeFs, nodePath, nodeOs, ensureFolder, uniquePath, normalizePath, Notice, VideoPlayerView,
  // vnsNotice 必须在注入清单里：visual/asr 是独立模块，拿不到入口作用域的函数
  vnsNotice, asrErrorText, mimeForPath, setCtlIcon, PLAY_CACHE_SOFT, swallow, PICK_PLAY_SRC,
  // 云端识别（issue #14）：asr.js 的云端适配器要用 obsidian 的 requestUrl + 纯函数库
  requestUrl, requestUrlTimeout, cloudAsrConfig, cloudAsrProviderLabel, cloudAsrHeader, cloudAsrUnavailableMessage,
  writeTmpJson, rewriteHlsPlaylist, setElStyle,
  playerShortcutAction, createPlayerKeys, holdPlayRate, playerHoldSeekOn, playerHoldFactor, PLAYER_HOLD_TICK_MS,
  playerMouseAction, createMouseClickRecognizer,
  LOCAL_MODEL_CATALOG_BUILTIN, localCatalogMerge, localCatalogTask, localModelHardwareLabel, localModelRecommend, localModelExplicit, localModelUpdateNotice, localModelSafeDownload, localModelValidDownload, localModelIntegrity, LOCAL_RESOURCE_EXTS};
Object.assign(VideoNoteStudio.prototype,
  VnsKbDomain, VnsImportDomain, VnsBiliDomain, VnsDouyinDomain, VnsModelDomain,
  VnsEnvDomain, VnsProbeDomain, VnsDouyinFavDomain, VnsFavCacheDomain, VnsJobDomain,
  VnsWatchQueueDomain, VnsMediaDomain, VnsWebDomain, VnsArchiveDomain,
  VnsNoteGenDomain, VnsNoteIoDomain,
  require("./asr.js")(SUBSYS_TOOLS),
  require("./douyin-page.js")(SUBSYS_TOOLS),
  require("./visual.js")(SUBSYS_TOOLS));

// 播放器视图的方法拆到 73-player-view-*.js（同样挂回原型，方法体逐字未改）
Object.assign(VideoPlayerView.prototype,
  VnsPlayerPdfDomain, VnsPlayerWebviewDomain, VnsPlayerNativeDomain,
  VnsPlayerTranscriptDomain, VnsPlayerNoteDomain);

module.exports = VideoNoteStudio;

// 供离线测试直接调用内部纯函数（运行时没有任何影响，产物里只多几百字节）。
// 有了它，tests/behavior.cjs 就不用再从源码里正则切函数了。
module.exports.__internals = {
  BROWSER_UA, looksLikeLoginWall, LOCAL_OPEN_EXT,
  splitSections, splitSummary, dedupeSubtitleRows, summaryCacheKey, fmValue,
  brightMaskXor, frameHash, frameHashDistance, hashString, transcriptLooksBad,
  pickRelevantTranscript, cleanSubtitleLine, mergeLines, fmtTime, slug, headingOf,
  fitGlossary, correctTranscriptTerms, glossaryTerms,
  parseVtt, epubChapterTitle, biliPartLabel, tsLink, seekUrl, embedFor,
  // 视图层抽出来的纯逻辑（筛选/排序、旧笔记面板解析）
  filterFavItems, pickNoteSection, parseStampRows, panelDataFromNote, biliQualityLabel, douyinTitleFromDesc,
  // 播放器状态机纯函数 + 设置默认值（1.9.8）
  progressLabel, progressPercent, clockLabel, seekPercent, qualityItemText,
  PLAY_RATES, nextPlayRate, rateText, clampVolume, clampSeek, muteIconName, panelPruneCount, pruneFavCacheSources, pickAsrDeps, pythonVersionOk,
  progressSeed, progressView, progressReset, playerMsgText, // PROGRESS_EXPORTS_MARK
  chat, // NETWORK_EXPORTS_MARK：联网链路行为测试（tests/network.cjs）直调模型接口
  DEFAULT_SETTINGS,
  // plainPoints 是类方法（不依赖 this），这里包一层方便测试直接调
  plainPoints: (text) => VideoNoteStudio.prototype.plainPoints.call({}, text),
  noteMaxTokens, noteTemperature, budgetMaterial, materialBlocks, scoreMaterialBlock, collapseRepeats,
  noticeHead, isOcrImageName, favCapHint, favCountLabel, asrErrorText, classifyFailure,
  // 分集标识 / 笔记原地更新 / Canvas 复用（src/modules/12-note-merge.js）
  linkCacheKey, subtitleFileName, pageScopedTitle, frontmatterEnd,
  wrapAutoBlock, autoRegionOf, mergeAutoRegion, stripAutoRegion, isPluginCanvasNode, mergeCanvas,
  canvasTextHeight, buildCanvasLayout,
  AUTO_MARK_START, AUTO_MARK_END, CANVAS_PLUGIN_PREFIX,
  // 链接归一化（分集 p 参数）也给测试用
  canonicalUrl, detectLink, webFavLinksFromText, youtubePlaylistFromText,
  // 网络超时 / 静默错误记录器（1.9.16）
  requestUrlTimeout, swallow,
  // 界面类：行为测试用桩对象直接调原型方法（收藏选片 / 弹窗）
  DouyinFavGalleryModal, DouyinFavSyncModal, DouyinCaptureModal, VnsTaskCenterModal, VoiceModelSetupModal, BiliLoginModal, TimeModal, WebFavModal, YouTubeFavModal,
  // 工作台（1.9.22）：唯一侧栏入口
  VnsWorkbenchModal,
  // 分集 / 课程归档纯函数（src/modules/13-*.js）
  biliVideoUrl, biliEpisodes, biliCourse, validCourseFolderName, normalizeCourseEdition,
  transcriptVtt,
  // 播放器快捷键自定义 + 长按倍速（1.9.17）
  PLAYER_SHORTCUT_ACTIONS,
  playerShortcutMap, playerShortcutAction, playerShortcutLabel,
  playerShortcutText, playerShortcutWithCode, holdPlayRate, playerHoldFactor, playerHoldSeekOn, keyCodeOf, keyScopeName, createPlayerKeys,
  playerShortcutClear, playerMouseBindings, playerMouseAction, playerMouseText, playerMouseWithGesture, playerMouseClear, PLAYER_MOUSE_DBL_MS, createMouseClickRecognizer,
  // 播放器视图类：行为测试用桩对象调原型上的长按快进 / 快退方法
  VideoPlayerView,
  // 逐字稿侧栏纯函数（PR #13 审查补充）
  transcriptSearchParts, transcriptRowAt,
  // 平台路径（Windows/macOS，1.9.20）
  ytDlpPythonCandidates,
  // 知识库检索与问答（1.9.21）
  VnsKnowledgeModal,
  KB_CHUNK_CHARS, KB_TRANSCRIPT_CHARS,
  kbPlatformLabel, kbShortPath, kbFormatStamp, kbTokens, kbChunkMarkdown, kbChunkTranscript,
  kbFindMarks, kbSnippet, kbFlattenIndex, kbIndexStats, kbRankChunks,
  kbTermsForQuery, kbPrepareChunks, kbBuildPosting, kbRankFromPostings, kbFolderList, kbPathAllowed,
  // 概念词条 / 知识图谱（1.9.22）
  conceptNormKey, conceptSafeName, parseConceptLine, extractConcepts, conceptNoteMarkdown, conceptIndexMarkdown,
  // 批量队列 / 目录监听 / 语义检索（1.9.22）
  VnsQueueModal, queueDelayMs, queueKey, queueNormalizeState, queueStats, queueResumable, queueRetryable, queueJitterDelay,
  // 固定间隔 / 字幕生成固定开启（1.12.7）：给行为测试验证「设置页无选项、值固定」
  QUEUE_DELAY_SEC, QUEUE_BILI_DELAY_SEC, SUBTITLE_GEN_ENABLED,
  watchExtRe, watchMediaName, watchFileSig, watchRetryPlan, watchPickNew, watchPruneState,
  kbTextHash, kbVecEncode, kbVecDecode, kbCosine, kbSemanticRank, kbHybridMerge, kbPruneVectorItems,
  // 云端语音识别（issue #14）：纯函数库 + 前缀判断（行为测试直接调）
  cloudAsrLib,
  // whisper.cpp 本地引擎（邮件建议）：配置与解析纯函数
  whisperCppLib,
};

// 诊断日志模块本身也暴露出去，行为测试可以直接验证环形缓冲
module.exports.__log = vnsLog;
