// 由 tools/extract-mixin.mjs 从 src/main.js 抽出（2026-12-11）。
// 这些方法只用 this 和传入的 h（模块级工具函数），所以用工厂 + mixin 挂回原型，
// 调用点一行都不用改。

/**
 * 探测本地 OCR 是否可用：两代包都认。
 * rapidocr（2.x 起，模块名就是 rapidocr）与 rapidocr-onnxruntime（1.x）导出的类同名，
 * 装了哪一个都能跑；一个都没装时以退出码 1 结束，让 runProcess 判定为「未安装」。
 */
const OCR_PROBE = [
  "import importlib, sys",
  "for m in ('rapidocr', 'rapidocr_onnxruntime'):",
  "    try:",
  "        importlib.import_module(m)",
  "        print(m)",
  "        break",
  "    except Exception:",
  "        pass",
  "else:",
  "    sys.exit(1)",
].join("\n");

module.exports = function build(h) {
  const {
 
    CLOUD_ASR_DEFAULTS, resolveSiliconflowAsrModel,
    runProcess, runProcessBinary, externalProcessEnv, resolveExecutableBin, mapLimit, chat,
    cleanSubtitleLine, dedupeSubtitleRows, transcriptLooksBad, pickRelevantTranscript,
    frameHash, frameHashDistance, brightMaskXor, fmtTime, slug,
    ASR_BRIDGE_B64, LIVE_PROCS, cp, nodeFs, nodePath, nodeOs,
    ensureFolder, uniquePath, normalizePath, Notice, vnsNotice, asrErrorText, splitSummary, douyinTitleFromDesc, VideoPlayerView,
    isRealPlayUrl,
    requestUrlTimeout,
    cloudAsrHeader,
    CLOUD_DOUBAO_FLASH_MODEL,
    CLOUD_DOUBAO_OK, CLOUD_DOUBAO_SILENT, CLOUD_ASR_MAX_BODY_BYTES,
    CLOUD_ASR_DOUBAO_MAX_SEC, CLOUD_ASR_DOUBAO_CHUNK_SEC, CLOUD_ASR_SILICONFLOW_CHUNK_SEC, CLOUD_ASR_SILICONFLOW_MAX_SEC,
    CLOUD_ASR_CONCURRENCY, CLOUD_ASR_RETRIES,
    cloudAsrConfig, cloudAsrUnavailableMessage, cloudAsrProviderLabel,
    cloudAsrError, cloudAsrErrorText, cloudAsrHttpError, cloudAsrNetworkError,
    cloudAsrMessageOf, cloudAsrSiliconflowBody, cloudAsrDoubaoBody, cloudAsrDoubaoUrl, cloudAsrDoubaoHeaders,
    cloudAsrTidyText, cloudAsrParseSiliconflow, cloudAsrParseDoubao,
    cloudAsrPlanChunks, cloudAsrParseSilences, cloudAsrDistributeText, cloudAsrShiftSegments, cloudAsrMapLimit,
    whisperCppEngine, WHISPER_CPP_ENGINE, WHISPER_CPP_DEFAULT_EXE, whisperCppModel, whisperCppLang, whisperCppMetalSupported, whisperCppMetalWanted, whisperCppModelLooksValid, whisperCppFindLocalModels, whisperCppResolveExePath, whisperCppNormalizeResponse, whisperCppParseJson
  } = h;
  const { requestUrl, swallow } = h;
  void runProcessBinary; void mapLimit; void cleanSubtitleLine; void dedupeSubtitleRows;
  void transcriptLooksBad; void pickRelevantTranscript; void frameHash; void frameHashDistance;
  void brightMaskXor; void fmtTime; void slug; void ASR_BRIDGE_B64; void LIVE_PROCS; void cp;
  void nodeFs; void nodePath; void nodeOs; void ensureFolder; void uniquePath; void normalizePath;
  void splitSummary; void douyinTitleFromDesc; void VideoPlayerView;
  void Notice; void chat; void runProcess;
  return {
  /**
   * pip 安装转录依赖。gpu=true 时装 CUDA 运行库（可选，约 1 GB）。
   * 默认先走官方源，失败再用清华镜像重试一次。
   */
  asrVenv() {
    const custom = String(this.settings.pythonPath || "").trim();
    const suffix = custom && custom !== "python" && custom !== "python3"
      ? "-" + require("crypto").createHash("sha256").update(custom).digest("hex").slice(0, 12)
      : "";
    const dir = nodePath.join(nodeOs.homedir(), ".vns", "python" + suffix);
    const bin = process.platform === "win32"
      ? nodePath.join(dir, "Scripts", "python.exe") : nodePath.join(dir, "bin", "python");
    return { dir, bin };
  },

  async installAsrDeps(gpu, opts) {
    // 设置页可能从多个按钮进入，按次执行，避免同时写同一环境。
    const previous = this._asrInstall;
    const install = (async () => {
      if (previous) await previous.catch(() => {});
      try {
        return await this.installAsrPackages(gpu, opts);
      } finally {
        this._asrDepsCheck = null;
        this._ytDlpCheck = null;
      }
    })();
    this._asrInstall = install;
    try { return await install; }
    finally { if (this._asrInstall === install) this._asrInstall = null; }
  },

  async installAsrPackages(gpu, opts) {
    const { dir, bin } = this.asrVenv();
    const ytOnly = !!opts?.ytDlpOnly;
    const pkgs = gpu
      ? ["nvidia-cublas-cu12", "nvidia-cudnn-cu12", "nvidia-cuda-nvrtc-cu12"]
      : ytOnly ? ["yt-dlp"] : ["faster-whisper", "opencc-python-reimplemented", "yt-dlp"];
    const probe = ["-c", "import sys; assert sys.version_info >= (3, 11); print(sys.executable)"];
    const pipCheck = ["-m", "pip", "--version"];
    let ready = false;
    let venvError = "";
    for (const candidate of [bin, ...this.pythonCandidates()]) {
      let executable;
      try { executable = (await runProcess(candidate, probe, nodeOs.tmpdir(), 8000)).trim(); }
      catch (e) { continue; }
      try {
        if (candidate !== bin) {
          await runProcess(executable, ["-m", "venv", dir], nodeOs.tmpdir(), 120000);
        }
        await runProcess(bin, pipCheck, nodeOs.tmpdir(), 15000);
        ready = true;
        break;
      } catch (e) { venvError = e.message; }
    }
    if (!ready) {
      throw new Error(venvError ? `创建 Python 虚拟环境失败：${venvError}`
        : "未找到 Python 3.11 或更新版本，请先安装 Python，或在设置中指定解释器路径");
    }

    const cwd = nodeOs.tmpdir();
    const pipArgs = ["-m", "pip", "install", "--upgrade", "--disable-pip-version-check", "--no-input"];
    const timeout = 20 * 60 * 1000;
    try {
      await runProcess(bin, [...pipArgs, "-i", "https://pypi.org/simple", ...pkgs], cwd, timeout);
    } catch (e) {
      await runProcess(bin, [...pipArgs, "-i", "https://pypi.tuna.tsinghua.edu.cn/simple", ...pkgs], cwd, timeout);
    }
    if (!gpu) {
      const version = (await runProcess(bin, ["-m", "yt_dlp", "--version"], cwd, 15000)).trim();
      if (!ytOnly) await runProcess(bin, ["-c", "import faster_whisper, opencc"], cwd, 60000);
      return `yt-dlp ${version} 已安装`;
    }
  },

  /**
   * 装本地 OCR：先装新版 rapidocr，失败再退回旧版 rapidocr-onnxruntime。
   * 两代包的模块名不同（rapidocr / rapidocr_onnxruntime），桥接脚本两个都认，所以装哪个都能跑。
   */
  async installOcrDeps() {
    const mirror = "https://pypi.tuna.tsinghua.edu.cn/simple";
    let lastErr = null;
    for (const bin of this.asrPythonCandidates()) {
      try {
        this._localOcrOk = undefined;   // 装完重新探测
        this._localOcrOkAt = 0;
        for (const pkg of ["rapidocr", "rapidocr-onnxruntime"]) {
          try {
            return await runProcess(bin, ["-m", "pip", "install", "--upgrade", pkg], undefined, 15 * 60 * 1000);
          } catch (e) {
            lastErr = e;
            try {
              return await runProcess(bin, ["-m", "pip", "install", "--upgrade", "-i", mirror, pkg], undefined, 15 * 60 * 1000);
            } catch (e2) { lastErr = e2; /* 换旧包再试 */ }
          }
        }
      } catch (e) {
        lastErr = e;
        if (/ENOENT|无法运行|not found|不是内部或外部命令/i.test(String((e && e.message) || e))) continue;
        break;
      }
    }
    throw lastErr || new Error("没找到可用的 Python，请先在设置里填对「Python 路径」");
  },

  asrPythonCandidates() {
    const { bin } = this.asrVenv();
    return [...(nodeFs.existsSync(bin) ? [bin] : []), ...this.pythonCandidates()];
  },

  pythonCandidates() {
    const custom = String(this.settings.pythonPath || "").trim();
    const list = [custom === "python" ? "" : custom, "python3"];
    if (process.platform === "darwin") {
      // macOS：Homebrew 可能只装了带版本号的 python3.12 / python3.13 而没有 python3 软链；
      // python.org 安装器则在 Frameworks 目录里（Current 优先，再试常见版本号）
      for (const dir of ["/opt/homebrew/bin", "/usr/local/bin"]) {
        list.push(dir + "/python3");
        try {
          for (const name of nodeFs.readdirSync(dir)) {
            if (/^python3(\.\d+)?$/.test(name)) list.push(dir + "/" + name);
          }
        } catch (e) { /* 目录不存在 */ }
      }
      list.push("/Library/Frameworks/Python.framework/Versions/Current/bin/python3");
      for (const v of ["3.13", "3.12", "3.11", "3.10"]) {
        list.push("/Library/Frameworks/Python.framework/Versions/" + v + "/bin/python3");
      }
    }
    list.push("python", "py");
    try {
      const fs = nodeFs;
      let localAppData = "";
      // 不读 process.env.LOCALAPPDATA（目录扫描把 process.env 列为系统身份信息警告）；
      // Windows 的「每用户安装」Python 默认就在 %USERPROFILE%\AppData\Local\Programs\Python。
      try {
        const home = nodeOs && nodeOs.homedir ? nodeOs.homedir() : "";
        if (home) localAppData = nodePath.join(home, "AppData", "Local");
      } catch (e) { /* ignore */ }
      const roots = [
        localAppData && nodePath.join(localAppData, "Programs", "Python"),
        "C:\\Python312",
        "C:\\Python311",
        "C:\\Program Files\\Python312",
      ].filter(Boolean);
      for (const root of roots) {
        if (!fs.existsSync(root)) continue;
        for (const d of fs.readdirSync(root)) {
          const exe = nodePath.join(root, d, "python.exe");
          try { if (fs.existsSync(exe)) list.push(exe); } catch (e) { /* ignore */ }
        }
      }
    } catch (e) { /* ignore */ }
    return [...new Set(list.filter(Boolean))];
  },

  async testBridge() {
    if (!cp) return "当前环境起不了外部进程（仅桌面版）";
    for (const bin of this.asrPythonCandidates()) {
      try {
        const out = await runProcess(bin,
          ["-c", "import sys,faster_whisper,opencc;print('ok python',sys.version.split()[0],'faster-whisper',faster_whisper.__version__,'OpenCC 就绪')"],
          nodeOs.tmpdir(), 60000);
        return `${bin} 可用 → ${out.trim()}`;
      } catch (e) {
        if (!/ENOENT|not found|不是内部或外部命令/i.test(e.message)) return `${bin} 不可用 → ${e.message}`;
      }
    }
    return process.platform === "win32"
      ? "找不到可用的 Python，请把「Python 路径」填成 python.exe 的完整路径"
      : "找不到可用的 Python，请把「Python 路径」填成 python3 的完整路径";
  },

  /** 拉起（或复用）常驻 worker；拿不到 Python 就返回 null，调用方退回一次性进程 */
  async ensureAsrWorker() {
    if (this._asrWorker && !this._asrWorker.dead) return this._asrWorker;
    if (!cp || !nodeFs) return null;
    if (this.settings.asrWorker === false) return null;
    const bin = this.asrPythonCandidates()[0];
    if (!bin) return null;
    const script = this.ensureBridgeFile() || this.bridgePath;
    const useFile = !!(script && nodeFs.existsSync(script));
    if (!useFile && !this.bridgePath) return null;
    const args = useFile
      ? [script, "--serve"]
      : ["-c", Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8"), "--serve"];
    const cwd = useFile ? nodePath.dirname(script) : nodeOs.tmpdir();
    let proc = null;
    try { proc = cp.spawn(resolveExecutableBin ? resolveExecutableBin(bin) : bin, args, { cwd, windowsHide: true, env: externalProcessEnv() }); } catch (e) { swallow("启动转录 worker", e); return null; }
    const w = { proc, buf: "", waiters: new Map(), seq: 0, dead: false };
    LIVE_PROCS.add(proc);
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (d) => {
      w.buf += d;
      let i = w.buf.indexOf("\n");
      while (i >= 0) {
        const line = w.buf.slice(0, i).trim();
        w.buf = w.buf.slice(i + 1);
        i = w.buf.indexOf("\n");
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (e) { continue; }
        const waiter = w.waiters.get(msg.id);
        if (waiter) { w.waiters.delete(msg.id); clearTimeout(waiter.timer); waiter.resolve(msg); }
      }
    });
    // stderr 必须消费，不然管道写满会把子进程卡住
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (d) => { console.debug("[vns][asr-worker]", String(d).trim().slice(0, 300)); });
    const bury = () => {
      w.dead = true;
      LIVE_PROCS.delete(proc);
      for (const [, waiter] of w.waiters) { clearTimeout(waiter.timer); waiter.reject(new Error("worker 已退出")); }
      w.waiters.clear();
      if (this._asrWorker === w) this._asrWorker = null;
    };
    proc.on("close", bury);
    proc.on("error", bury);
    this._asrWorker = w;
    console.debug("[vns] 常驻转录 worker 已启动:", bin);
    return w;
  },

  /** 往 worker 发一条请求（串行）；失败返回 null 让调用方走一次性进程 */
  async asrWorkerCall(req, timeoutMs, onWorkerLost = null) {
    // 新请求开始就取消空闲回收：否则上一次留下的 10 分钟定时器会在本次转录中途把 worker 杀掉
    if (this._asrIdleTimer) { clearTimeout(this._asrIdleTimer); this._asrIdleTimer = null; }
    const w = await this.ensureAsrWorker().catch(() => null);
    if (!w) return null;
    return new Promise((resolve) => {
      const id = ++w.seq;
      const timer = setTimeout(() => {
        w.waiters.delete(id);
        // 超时就整个重启，避免半死状态一直卡着
        this.stopAsrWorker();
        resolve(onWorkerLost);
      }, timeoutMs || 30 * 60 * 1000);
      w.waiters.set(id, { resolve, reject: () => resolve(onWorkerLost), timer });
      try { w.proc.stdin.write(JSON.stringify(Object.assign({ id }, req)) + "\n"); }
      catch (e) { clearTimeout(timer); w.waiters.delete(id); resolve(onWorkerLost); }
    });
  },

  stopAsrWorker() {
    const w = this._asrWorker;
    if (!w) return;
    this._asrWorker = null;
    try { w.proc.stdin.write(JSON.stringify({ cmd: "quit" }) + "\n"); } catch (e) { /* ignore */ }
    setTimeout(() => { try { w.proc.kill(); } catch (e) { /* ignore */ } }, 1500);
  },

  /** 空闲 10 分钟就把 worker 收掉：large-v3 常驻要占 2–3 GB 显存 */
  touchAsrWorkerIdle() {
    if (this._asrIdleTimer) clearTimeout(this._asrIdleTimer);
    this._asrIdleTimer = setTimeout(() => { this.stopAsrWorker(); }, 10 * 60 * 1000);
  },

  /** 转录结果统一处理（一次性进程与常驻 worker 共用） */
  async finishAsrPayload(parsed, link, onProgress, quiet) {
    this.settings.lastAsrError = "";
    await this.saveSettings();
    // 第三项是「置信度低」标记（asr_bridge.py 给的），校对时只送这类段；老版脚本没有这一项就当 1
    const segs = (parsed.segments || []).map((x) => [Number(x[0]), String(x[1]), x.length > 2 ? Number(x[2]) : 1]);
    // VAD 预检判定没人声：桥接层连识别模型都没加载，比转完再看文本准得多
    if (parsed.no_speech) {
      const speech = Number(parsed.speech_seconds) || 0;
      this.settings.lastAsrError = `这个视频基本没有人声（${Math.round(Number(parsed.duration) || 0)}s 里只测到 ${speech.toFixed(1)}s 人声）`
        + "，内容多半在画面里";
      await this.saveSettings();
      if (!quiet) vnsNotice(this.settings.lastAsrError, 8000);
      return [];
    }
    if (!segs.length) {
      this.settings.lastAsrError = `识别到 0 段语音（语言检测 ${parsed.language || "?"}），这个视频大概率没人声/只有配乐`;
      await this.saveSettings();
      if (!quiet) vnsNotice(this.settings.lastAsrError, 8000);
      return [];
    }
    if (transcriptLooksBad(segs, link && link.duration)) {
      const chars = segs.reduce((n, r) => n + String(r[1] || "").length, 0);
      // 把模型实际「听到」的第一句带上：纯音乐视频里 whisper 常编出一句无关的话，
      // 光说「结果异常」用户没法判断到底是环境坏了还是视频没人声
      const sample = String((segs[0] && segs[0][1]) || "").slice(0, 40);
      throw new Error(`这个视频基本没有人声（${segs.length} 段 / 共 ${chars} 字${sample ? `，只听到「${sample}」` : ""}）`
        + "——多半只有背景音乐，内容在画面里。请改用画面笔记 / 字幕转写");
    }
    console.debug(`[vns] 转录完成 ${segs.length} 段（${parsed.device || "?"} / ${parsed.model || "?"} / 低置信 ${parsed.lowconf || 0}）`);
    if (this.settings.asrProofread !== false && this.hasLlm()) {
      try {
        const lowN = segs.filter((x) => x[2] === 1).length;
        const deviceLabel = parsed.device === "mps" ? "Apple Metal" : parsed.device === "cuda" ? "GPU" : "CPU";
        vnsNotice(`转录完成（${deviceLabel}，${segs.length} 段），正在校对错别字（${this.settings.asrProofreadAll === true ? "全部" : `${lowN} 段拿不准`}）…`, 5000);
        return (await this.proofreadTranscript(segs, onProgress)).map(([t, s]) => [t, s]);
      } catch (e) {
        console.debug("[vns] 转录校对跳过", e);
      }
    }
    // 置信度标记只在本次转录内用，存进面板 / 笔记的逐字稿回到两列
    return segs.map(([t, s]) => [t, s]);
  },

  async localTranscript(link, onProgress, opts) {
    const quiet = !!(opts && opts.quiet);
    // 云端识别（issue #14）：放在本地之前判断。选了云端但 Key 没填 → 只给指引，不发请求、也不改跑本地；
    // 云端失败 → 明确报错后直接返回 []，绝不悄悄回退到本地 Whisper。
    {
      const baseCfg = cloudAsrConfig(this.settings);
      // SiliconFlow 模型名可来自目录/实时列表；不依赖 asr mixin 注入时也可用。
      const silModel = baseCfg.provider === "siliconflow" ? (resolveSiliconflowAsrModel ? resolveSiliconflowAsrModel(this.settings, this.modelCatalog, this._cloudLiveModels) : (String(this.settings.cloudSiliconflowModel || "").trim() || CLOUD_ASR_DEFAULTS.siliconflowModel)) : baseCfg.model;
      const cfg = Object.assign({}, baseCfg, { model: silModel || baseCfg.model });
      if (cfg.engine === "cloud") {
        const unavailable = cloudAsrUnavailableMessage(this.settings);
        if (unavailable) {
          this.settings.lastAsrError = unavailable;
          await this.saveSettings();
          if (!quiet) vnsNotice(unavailable, 14000);
          return [];
        }
        if (link && link.kind === "file" && link.localPath && nodeFs.existsSync(link.localPath)) {
          return await this.cloudTranscript(link, onProgress, opts, cfg);
        }
        try { if (typeof onProgress === "function") onProgress({ stage: "正在准备音频（下载，不加载本地模型）…" }); } catch (e) { /* ignore */ }
        const down = await this.cloudAsrFetchSource(link);
        if (!down || !down.path) {
          const why = (down && down.error) || String(this.settings.lastAsrError || "") || "没有拿到音频";
          const text = `下载音频失败：${why}`;
          this.settings.lastAsrError = text;
          await this.saveSettings().catch(() => {});
          if (!quiet) vnsNotice(`${cloudAsrProviderLabel(cfg.provider)}识别失败：${text}`, 12000);
          return [];
        }
        return await this.cloudTranscript(Object.assign({}, link, { _vnsSourcePath: String(down.path) }), onProgress, opts, cfg);
      }
    }
    if (!cp || !this.settings.asrEnabled) {
      this.settings.lastAsrError = "本地转录开关没打开";
      return [];
    }
    const fs = nodeFs;
    const script = this.ensureBridgeFile() || this.bridgePath;
    const hasFile = !!(script && fs.existsSync(script));
    const embeddedSource = Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8");
    const workDir = hasFile ? nodePath.dirname(script) : nodeOs.tmpdir();
    const askModel = String(this.settings.asrModel || "small").trim() || "small";
    // 本地已下载就直接喂目录给 faster-whisper，省掉每次联网校验权重
    const modelArg = this.localModelDirReady(askModel) ? this.localModelDir(askModel) : askModel;
    let lastErr = "";

    // ① 先走常驻 worker：模型已经加载好，第二次起省掉 10–35 秒
    let webCookie = "";
    if (link.kind === "youtube" || link.kind === "tiktok") {
      try { webCookie = await this.webPlatformCookieHeader(link.kind); } catch (e) { webCookie = ""; }
    }
    const workerReq = {
      cmd: "transcribe", url: link.url, model: modelArg, beam: 5,
      language: this.settings.asrLanguage || "",
      device: this.settings.asrDevice || "auto",
      fast: !!this.settings.asrFast && this.settings.asrDevice === "mps",
      prompt: String(this.settings.asrGlossary || "").trim(),
      ytdlp: this.ytDlpCmd(),
    };
    if (link.kind === "file" && link.localPath) workerReq.local_path = link.localPath;
    if (link.mediaUrl) {
      workerReq.media_url = link.mediaUrl;
      workerReq.referer = link.kind === "douyin" ? "https://www.douyin.com/" : link.url;
    } else if (link.kind === "bilibili" && this.biliCookieHeader()) {
      workerReq.cookie = this.biliCookieHeader();
    } else if (link.kind === "douyin" && this.douyinCookieHeader()) {
      workerReq.cookie = this.douyinCookieHeader();
    } else if (webCookie) {
      workerReq.cookie = webCookie;
    }
    const viaWorker = await this.asrWorkerCall(workerReq, 30 * 60 * 1000, { workerLost: true });
    const device = workerReq.device === "mps" && viaWorker?.workerLost ? "cpu" : workerReq.device;
    // whisper.cpp 本地引擎（用户可在「语音识别引擎」选择）：独立路由，不经过 faster-whisper worker/脚本。
    // 关键：失败必须直接报错并返回 []，绝不悄悄回退到 faster-whisper；默认仍是 faster-whisper。
    if (whisperCppEngine(this.settings) === WHISPER_CPP_ENGINE) {
      return await this.whisperCppTranscript(link, onProgress, opts, { workerReq, workDir, hasFile, script, embeddedSource, viaWorker, lastErr });
    }
    if (viaWorker?.workerLost) {
      console.debug("[vns] 常驻转录 worker 已退出或超时，改用一次性进程", device);
    } else if (viaWorker && !viaWorker.error) {
      this.touchAsrWorkerIdle();
      try {
        return await this.finishAsrPayload(viaWorker, link, onProgress, quiet);
      } catch (e) {
        lastErr = `worker → ${e.message}`;
        console.debug("[vns] 常驻 worker 转录失败", lastErr);
      }
    } else if (viaWorker && viaWorker.error) {
      lastErr = `worker → ${viaWorker.error}`;
      console.debug("[vns] 常驻 worker 报错，改用一次性进程", viaWorker.error);
    }

    for (const bin of this.asrPythonCandidates()) {
      try {
        const bridgeArgs = hasFile ? [script] : ["-c", embeddedSource];
        bridgeArgs.push(
          "--url", link.url,
          "--model", modelArg,
          "--language", this.settings.asrLanguage || "",
          "--ytdlp", this.ytDlpCmd(),
        );
        bridgeArgs.push("--device", device);
        if (workerReq.local_path) bridgeArgs.push("--local-path", workerReq.local_path);
        if (workerReq.fast && !viaWorker) bridgeArgs.push("--fast");
        const gl = String(this.settings.asrGlossary || "").trim();
        if (gl) bridgeArgs.push("--prompt", gl);
        if (link.mediaUrl) {
          bridgeArgs.push("--media-url", link.mediaUrl);
          bridgeArgs.push("--referer", link.kind === "douyin" ? "https://www.douyin.com/" : link.url);
        } else if (link.kind === "bilibili" && this.biliCookieHeader()) {
          bridgeArgs.push("--cookie", this.biliCookieHeader());
        } else if (link.kind === "douyin" && this.douyinCookieHeader()) {
          bridgeArgs.push("--cookie", this.douyinCookieHeader());
        } else if (webCookie) {
          bridgeArgs.push("--cookie", webCookie);
        }
        const out = await runProcess(bin, bridgeArgs, workDir, 30 * 60 * 1000);
        const line = String(out).trim().split(/\r?\n/).filter(Boolean).pop() || "{}";
        const parsed = JSON.parse(line);
        if (parsed.error) throw new Error(parsed.error);
        return await this.finishAsrPayload(parsed, link, onProgress, quiet);
      } catch (e) {
        lastErr = `${bin} → ${e.message}`;
        console.debug("[vns] 本地转录尝试失败", lastErr);
        // 找不到可执行文件、或这个 Python 没装 faster_whisper（例如只装过 yt-dlp 的插件 venv）时换下一个候选
        if (!/ENOENT|not found|不是内部或外部命令|No module named|ModuleNotFoundError/i.test(e.message)) break;
      }
    }
    // 抖音直链要么是 CDN 占位片（有画面没音轨），要么已经过期：重新解析一次，换候选再试
    if (link && link.kind === "douyin" && link.id && !link._vnsRetried
      && /does not contain any stream|没有音轨|占位|403|404|Forbidden|timed out|下载的文件太小/i.test(lastErr)) {
      link._vnsRetried = true;
      try {
        const fresh = await this.resolveDouyinPlay(link.id);
        const cands = ((fresh && fresh.urls) || [])
          .filter((u) => isRealPlayUrl(u) && u !== link.mediaUrl).slice(0, 3);
        if (cands.length) {
          vnsNotice(`这条视频的直链像占位片或已过期，重新解析后再试（${cands.length} 条候选）…`, 5000);
          for (const u of cands) {
            link.mediaUrl = u;
            const got = await this.localTranscript(link, onProgress, opts);
            if (got && got.length) return got;
          }
        }
      } catch (e) {
        console.debug("[vns] 直链重解析失败", e && e.message);
      }
    }
    this.settings.lastAsrError = asrErrorText(lastErr) || lastErr;
    await this.saveSettings();
    // quiet：自动挑路时由调用方决定下一步（改走画面/字幕），这里不要先弹一条红字吓人
    if (!quiet) vnsNotice(`本地转录失败：${lastErr}`, 10000);
    return [];
  },

  /* ==================== 云端语音识别（issue #14）==================== */

  /** 云端网络/命令调用的小工具：测试时可整套替换 this._cloudAsrKit */
  cloudAsrKit() {
    return this._cloudAsrKit || null;
  },

  /** 读取云端设置对应的本地临时目录：每次现取（测试里可换目录） */
  cloudAsrResolveDir() {
    const kit = this.cloudAsrKit();
    if (kit && kit.dir) return String(kit.dir);
    if (this._cloudAsrDirOverride) return nodePath.resolve(String(this._cloudAsrDirOverride));
    const root = nodePath.join(nodeOs.homedir(), ".vns", "cloud-asr-tmp");
    try { nodeFs.mkdirSync(root, { recursive: true }); } catch (e) { /* ignore */ }
    return root;
  },

  /** 发一个云端 POST：统一超时、429/5xx/网络重试（指标记了 Auth/额度/格式错误不重试） */
  async cloudAsrRequest(opts, cfg) {
    const kit = this.cloudAsrKit();
    const report = (stage) => { try { if (typeof opts.onProgress === "function") opts.onProgress({ stage }); } catch (e) { /* ignore */ } };
    let lastErr = null;
    const retries = typeof opts.retries === "number" ? opts.retries : CLOUD_ASR_RETRIES;
    const provider = (cfg && cfg.provider) || "siliconflow";
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        let res;
        if (kit && typeof kit.request === "function") {
          // 测试 / 扩展注入：请求函数替换后仍走同一套 429 / 5xx 归类与重试逻辑（与真实 requestUrl 完全同路）
          try {
            res = await kit.request({ url: opts.url, method: "POST", headers: opts.headers || {}, body: opts.body, throw: false }, attempt);
          } catch (e) {
            if (e && typeof e.kind === "string") throw e;
            throw cloudAsrNetworkError(e, provider);
          }
        } else {
          if (typeof requestUrl !== "function") throw cloudAsrError("network", "当前环境没有可用的网络请求接口");
          try {
            res = await requestUrlTimeout({ url: opts.url, method: "POST", headers: opts.headers || {}, body: opts.body, throw: false }, opts.timeoutMs || 180000);
          } catch (e) {
            throw cloudAsrNetworkError(e, provider);
          }
        }
        if (res && res.status === 429) throw cloudAsrHttpError(429, cloudAsrMessageOf(res.text || res.json || ""), provider);
        if (res && res.status >= 500) throw cloudAsrHttpError(res.status, cloudAsrMessageOf(res.text || res.json || ""), provider);
        return res;
      } catch (e) {
        lastErr = e;
        const retryable = e && (e.kind === "network" || e.kind === "rate" || e.kind === "server");
        if (!retryable || attempt >= retries) throw e;
        const wait = Math.min(8000, 500 * Math.pow(2, attempt));
        const kit = this.cloudAsrKit();
        report(`云端识别遇到临时问题，${(wait / 1000).toFixed(1)} 秒后重试（第 ${attempt + 2} 次）…`);
        if (kit && typeof kit.sleep === "function") await kit.sleep(wait, attempt + 1);
        else await new Promise((r) => setTimeout(r, wait));
      }
    }
    throw lastErr || cloudAsrError("network", "云端识别请求失败");
  },

  /** 响应体文本（requestUrl.post throws; throw:false → text；测试桩可能给 json 对象） */
  cloudAsrResponseText(res) {
    if (res == null) return "";
    if (typeof res === "string") return res;
    if (typeof res.text === "string" && res.text.trim()) return res.text;
    if (typeof res.body === "string" && res.body.trim()) return res.body;
    if (res.json && typeof res.json === "object") { try { return JSON.stringify(res.json); } catch (e) { /* ignore */ } }
    return "";
  },

  /** 硅基流动：上传一段音频（Buffer）→ {ok,text,segments,needsTiming,error} */
  async cloudAsrCallSiliconflow(audioBuf, filename, mime, cfg, onProgress) {
    const url = cfg.baseUrl + "/audio/transcriptions";
    const built = cloudAsrSiliconflowBody(cfg.model, audioBuf, {
      filename: filename || "audio.wav",
      mime: mime || "audio/wav",
      language: String(this.settings.asrLanguage || ""),
      prompt: String(this.settings.asrGlossary || "").trim(),
    });
    const headers = { Authorization: `Bearer ${cfg.key}`, "Content-Type": built.contentType, Accept: "application/json" };
    const res = await this.cloudAsrRequest({ url, headers, body: built.body, timeoutMs: 180000, onProgress }, cfg);
    const raw = this.cloudAsrResponseText(res);
    const status = Number((res && res.status) || 0);
    if (status < 200 || status >= 300) throw cloudAsrHttpError(status || 0, cloudAsrMessageOf(raw), cfg.provider);
    const parsed = cloudAsrParseSiliconflow(raw);
    if (!parsed.ok) throw parsed.error || cloudAsrError("format", "硅基流动返回的内容无法解析");
    return parsed;
  },

  /** 豆包极速版：上传一段音频（Buffer → base64 JSON）→ {ok,text,segments,needsTiming,silent} */
  async cloudAsrCallDoubao(audioBuf, cfg, onProgress) {
    const url = cloudAsrDoubaoUrl(cfg.baseUrl);
    const cr = (typeof window !== "undefined" && window.crypto) || null;
    const reqId = (cr && typeof cr.randomUUID === "function") ? cr.randomUUID() : `vns-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const body = cloudAsrDoubaoBody(audioBuf.toString("base64"), { model: cfg.model || CLOUD_DOUBAO_FLASH_MODEL, prompt: String(this.settings.asrGlossary || "").trim() });
    const headers = cloudAsrDoubaoHeaders(cfg.key, reqId, "-1");
    const res = await this.cloudAsrRequest({ url, headers, body, timeoutMs: 180000, onProgress }, cfg);
    const status = Number((res && res.status) || 0);
    const code = cloudAsrHeader(res && res.headers, "x-api-status-code");
    const apiMsg = cloudAsrHeader(res && res.headers, "x-api-message");
    if (status < 200 || status >= 300) {
      // 豆包的业务错误码有时也带 200，优先看 X-Api-Status-Code
      if (code && code !== CLOUD_DOUBAO_OK && code !== CLOUD_DOUBAO_SILENT) {
        const parsedErr = cloudAsrParseDoubao(this.cloudAsrResponseText(res), code, apiMsg);
        if (parsedErr && parsedErr.error) throw parsedErr.error;
      }
      throw cloudAsrHttpError(status, apiMsg || cloudAsrMessageOf(this.cloudAsrResponseText(res)), cfg.provider);
    }
    const parsed = cloudAsrParseDoubao(this.cloudAsrResponseText(res), code, apiMsg);
    if (!parsed.ok) throw parsed.error || cloudAsrError("server", `豆包语音识别失败（${code || status}）：${apiMsg || "未返回状态"}`);
    if (parsed.silent) return { ok: true, text: "", segments: [], needsTiming: false, silent: true };
    return { ok: true, text: parsed.text || "", segments: parsed.segments || [], needsTiming: false, silent: false };
  },

  /** 云转录拿到音频后统一转 16k 单声道 wav（供 ffmpeg 切块用）并取时长 */
  async cloudAsrNormalizeAudio(srcPath, dir) {
    const kit = this.cloudAsrKit() || {};
    if (typeof kit.normalize === "function") return kit.normalize(srcPath, dir);
    const outPath = nodePath.join(dir, "cloud-source.wav");
    // 没有 ffmpeg（比如 CI、精简系统）时，如果源文件本身就是 16k 单声道 16bit PCM WAV，就直接用并读 RIFF 时长，避免硬依赖外部转码
    const isPlainWav = (p) => {
      try {
        const b = nodeFs.readFileSync(p);
        if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return 0;
        let off = 12; let fmtOk = false; let dataLen = 0;
        while (off + 8 <= b.length) {
          const id = b.toString("ascii", off, off + 4); const size = b.readUInt32LE(off + 4);
          if (id === "fmt ") { const tag = b.readUInt16LE(off + 8); const ch = b.readUInt16LE(off + 10); const rate = b.readUInt32LE(off + 12); const bits = b.readUInt16LE(off + 22); fmtOk = tag === 1 && ch === 1 && rate === 16000 && bits === 16; }
          if (id === "data") { dataLen = Math.min(size, b.length - off - 8); break; }
          off += 8 + size + (size % 2);
        }
        return fmtOk && dataLen > 0 ? dataLen / 32000 : 0;
      } catch (e) { return 0; }
    };
    const plainDur = isPlainWav(srcPath);
    if (plainDur > 0) { try { nodeFs.copyFileSync(srcPath, outPath); } catch (e) { /* 同目录时不必复制 */ } return { wav: outPath, duration: plainDur, ext: "wav" }; }
    await runProcess("ffmpeg", ["-y", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", srcPath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", outPath], dir, 20 * 60 * 1000).catch((e) => { throw cloudAsrError("unsupported", `云端识别需要 FFmpeg 转码音频：${(e && e.message) || e}`); });
    if (!nodeFs.existsSync(outPath) || nodeFs.statSync(outPath).size <= 44) throw cloudAsrError("unsupported", "FFmpeg 没有产出有效音频");
    let duration = NaN;
    const probe = await runProcess("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", outPath], dir, 30000).catch(() => null);
    // runProcess 成功时 resolve 的是 stdout（Buffer）；兼容旧对象形态。
    const probeText = Buffer.isBuffer(probe) ? probe.toString("utf8") : String((probe && probe.stdout) || "");
    if (probeText.trim()) duration = Number(probeText.trim());
    if (!Number.isFinite(duration) || duration <= 0) duration = Math.max(0, ((nodeFs.statSync(outPath).size - 44) / 2) / 16000);
    const kit2 = this.cloudAsrKit() || {};
    if (typeof kit2.detectSilences === "function") return { wav: outPath, duration };
    return { wav: outPath, duration };
  },

  /** 截取 [start, end] 秒为 16k 单声道 wav */
  async cloudAsrCutWav(srcWav, start, end, outPath) {
    const kit = this.cloudAsrKit() || {};
    if (typeof kit.cut === "function") return kit.cut(srcWav, start, end, outPath);
    let out;
    try {
      out = await runProcess("ffmpeg", ["-y", "-nostdin", "-hide_banner", "-loglevel", "error", "-ss", String(Number(start).toFixed(3)), "-t", String(Math.max(0.05, Number(end) - Number(start)).toFixed(3)), "-i", srcWav, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", outPath], nodePath.dirname(outPath), 10 * 60 * 1000);
    } catch (e) {
      const msg = String((e && e.message) || e);
      // ffmpeg 不存在（如 CI）或这份音频本来就是 ffmpeg 归一化过的 WAV：走内置 WAV 切块
      if (/ENOENT|not found|不是内部或外部命令/i.test(msg) || /cloud-source\.wav$/.test(String(srcWav))) {
        return this.cloudAsrCutWavFallback(srcWav, start, end, outPath);
      }
      throw cloudAsrError("unsupported", `切分音频失败：${msg}`);
    }
    if (out === false) throw cloudAsrError("unsupported", "切分音频失败：ffmpeg 没有正常退出");
    return outPath;
  },

  /** 纯 JS 按 WAV data 块切 [start,end] 秒：不了依赖外部 ffmpeg 的兜底（CI 没有 ffmpeg 时也能切 16k 单声道 WAV） */
  cloudAsrCutWavFallback(srcWav, start, end, outPath) {
    const buf = nodeFs.readFileSync(srcWav);
    const isWav = buf.length >= 44 && buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WAVE";
    if (!isWav) throw cloudAsrError("unsupported", "切分音频失败：不是 WAV 文件");
    let pos = 12; let dataAt = -1; let dataLen = 0; let fmtAt = -1; let fmtLen = 0;
    while (pos + 8 <= buf.length) {
      const id = buf.slice(pos, pos + 4).toString("ascii");
      const size = buf.readUInt32LE(pos + 4);
      if (id === "fmt ") { fmtAt = pos + 8; fmtLen = Math.min(size, 40); }
      if (id === "data") { dataAt = pos + 8; dataLen = Math.min(size, buf.length - dataAt); break; }
      pos += 8 + size + (size % 2);
    }
    if (dataAt < 0 || fmtAt < 0) throw cloudAsrError("unsupported", "切分音频失败：WAV 缺少 fmt/data 块");
    const blockAlign = buf.readUInt16LE(fmtAt + 12) || 1;
    const byteRate = Math.max(1, buf.readUInt32LE(fmtAt + 8) || blockAlign * 16000);
    const s0 = Math.round(Math.max(0, Number(start) || 0) * byteRate);
    const s1 = Math.min(dataLen, Math.round(Math.max(0, Number(end) || 0) * byteRate));
    const pcm = buf.slice(dataAt + Math.min(s0, dataLen), dataAt + Math.max(s0, s1));
    const fmt = Buffer.from(buf.slice(fmtAt, fmtAt + fmtLen));
    const out = Buffer.alloc(12 + 8 + fmt.length + 8 + pcm.length);
    out.write("RIFF", 0, "ascii"); out.writeUInt32LE(4 + 8 + fmt.length + 8 + pcm.length, 4); out.write("WAVE", 8, "ascii");
    out.write("fmt ", 12, "ascii"); out.writeUInt32LE(fmt.length, 16); fmt.copy(out, 20);
    const o = 20 + fmt.length; out.write("data", o, "ascii"); out.writeUInt32LE(pcm.length, o + 4); pcm.copy(out, o + 8);
    nodeFs.writeFileSync(outPath, out);
    return outPath;
  },

  /** ffmpeg silencedetect：静音区间 [{start,end}]，用来在停顿处切块 */
  async cloudAsrDetectSilences(srcWav, duration) {
    const kit = this.cloudAsrKit() || {};
    if (typeof kit.detectSilences === "function") return kit.detectSilences(srcWav, duration);
    // silencedetect 把报告写在 stderr；runProcess 成功时只 resolve stdout / 失败时 reject 只带 stderr 尾巴，
    // 所以这里自己 spawn，完整收集 stderr，再交给纯函数解析出静音区间。失败就当没有静音，按最长时长硬切。
    const log = await new Promise((resolve) => {
      let se = "";
      try {
        const child = cp.spawn(resolveExecutableBin("ffmpeg"), ["-nostdin", "-hide_banner", "-i", srcWav, "-af", "silencedetect=noise=-35dB:d=0.35", "-f", "null", "-"], { cwd: nodePath.dirname(srcWav), windowsHide: true, env: externalProcessEnv() });
        child.stderr && child.stderr.on("data", (d) => { se += String(d); if (se.length > 200000) se = se.slice(-200000); });
        child.on && child.on("error", () => resolve(""));
        child.on && child.on("close", () => resolve(se));
      } catch (e) { resolve(""); }
    });
    return cloudAsrParseSilences(log, duration || 0);
  },

  async cloudAsrEncodeMp3(wavPath, outPath) {
    const kit = this.cloudAsrKit() || {};
    if (typeof kit.encodeMp3 === "function") return kit.encodeMp3(wavPath, outPath);
    await runProcess("ffmpeg", ["-y", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", wavPath, "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "64k", outPath], nodePath.dirname(outPath), 10 * 60 * 1000).catch((e) => { throw cloudAsrError("unsupported", `压缩音频失败：${(e && e.message) || e}`); });
    return outPath;
  },

  /** 统一把链接/本地文件变成可上传音频：本地文件直接返回；直链交给 kit.download 或 asr_bridge --download */
  async cloudAsrPrepareAudio(link, dir, onProgress) {
    const kit = this.cloudAsrKit() || {};
    if (link && link._vnsSourcePath && nodeFs.existsSync(link._vnsSourcePath)) return String(link._vnsSourcePath);
    if (kit && typeof kit.download === "function") {
      const p = await kit.download(link, dir, onProgress);
      if (p) return String(p);
    }
    if (link && link.kind === "file" && link.localPath) {
      if (!nodeFs.existsSync(link.localPath)) throw cloudAsrError("unsupported", `找不到本地文件：${link.localPath}`);
      return String(link.localPath);
    }
    if (link && link.kind === "direct" && /^https?:\/\//i.test(String(link.url || ""))) {
      // 直接 http(s) 音频链接：走 asr_bridge.py --download
    }
    const script = this.ensureBridgeFile() || this.bridgePath;
    if (!script) throw cloudAsrError("network", "找不到音频下载组件 asr_bridge.py：请确认插件文件完整");
    const bridgeArgs = ["--download", "--out-dir", dir, "--url", String((link && link.url) || "")];
    if (link && link.kind === "file" && link.localPath) bridgeArgs.push("--local-path", link.localPath);
    if (link && link.mediaUrl) bridgeArgs.push("--media-url", link.mediaUrl, "--referer", link.kind === "douyin" ? "https://www.douyin.com/" : "");
    const out = await runProcess(this.cloudAsrPython(), bridgeArgs, dir, 30 * 60 * 1000).catch((e) => { throw cloudAsrError("network", `下载音频失败：${(e && e.message) || e}`); });
    // runProcess 成功时 resolve 的是 stdout（Buffer），失败才 reject；这里只解析 stdout。
    const lines = (Buffer.isBuffer(out) ? out.toString("utf8") : String(out || "")).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const j = JSON.parse(lines[i]);
        if (j && j.error) throw cloudAsrError("network", `下载音频失败：${j.error}`);
        if (j && j.path) return String(j.path);
      } catch (e) { if (e && e.kind) throw e; }
    }
    throw cloudAsrError("network", "下载音频失败：没有拿到音频文件");
  },

  cloudAsrPython() {
    try {
      const cands = this.asrPythonCandidates();
      if (Array.isArray(cands) && cands.length) return cands[0];
    } catch (e) { /* ignore */ }
    return "python";
  },

  /**
   * 云端识别入口：选云端且 Key 已填后由 localTranscript 调用。
   * - 硅基流动：先整段上传；响应带 segments 直接用服务端时间；仅整段文字时按静音约 20 秒切块、并发 3、最多 40 秒/块，再按字数摊时间（推算）。
   * - 豆包：录音文件识别极速版，约 300 秒/块（上限 540 秒），保留服务端 utterances 毫秒时间。
   * 任何失败都写 lastAsrError 并返回 []，绝不回退本地。
   */
  async cloudTranscript(link, onProgress, opts, cfgIn) {
    const quiet = !!(opts && opts.quiet);
    const cfg = cfgIn || cloudAsrConfig(this.settings);
    const provider = cfg.provider;
    const label = cloudAsrProviderLabel(provider);
    const report = (a, b) => {
      const keep = (x) => { if (x == null) return; try { if (typeof onProgress === "function") onProgress(typeof x === "string" ? { stage: x } : x); } catch (e) { /* ignore */ } };
      if (a && typeof a === "object") { if (b) { keep(Object.assign({}, a, { stage: b })); } else keep(a); return; }
      if (b) { const ev = { stage: String(b) }; if (a) ev.detail = String(a); keep(ev); return; }
      keep(a);
    };
    if (!cfg.key) {
      const msg = cloudAsrUnavailableMessage(Object.assign({}, this.settings, { cloudAsrEngine: "cloud", cloudAsrProvider: provider }));
      this.settings.lastAsrError = msg || `${label}识别失败：未填写 API Key（音频不会上传）`;
      await this.saveSettings().catch(() => {});
      if (!quiet) vnsNotice(this.settings.lastAsrError, 14000);
      return [];
    }
    this.settings.lastAsrError = "";
    await this.saveSettings().catch(() => {});
    if (provider !== "siliconflow" && provider !== "doubao") {
      const msg = provider === "openai"
        ? "OpenAI 兼容（自定义地址）只预留了入口，暂未实现，不会向该地址发出请求。请改用本地 Whisper、硅基流动或豆包语音。"
        : "云端识别厂商设置无效，请改用本地 Whisper、硅基流动或豆包语音。";
      this.settings.lastAsrError = msg;
      await this.saveSettings().catch(() => {});
      if (!quiet) vnsNotice(msg, 10000);
      return [];
    }
    const fail = async (err) => {
      const text = cloudAsrErrorText(err) || "云端识别失败";
      this.settings.lastAsrError = `${label}识别失败：${text}`;
      await this.saveSettings().catch(() => {});
      console.debug("[vns] 云端识别失败", text);
      if (!quiet) vnsNotice(this.settings.lastAsrError, 12000);
      return [];
    };
    let dir = "";
    try { dir = this.cloudAsrResolveDir(); } catch (e) { return await fail(cloudAsrError("unsupported", `无法准备云端识别临时目录：${(e && e.message) || e}`)); }
    try {
      report(`正在准备音频（${label}）…`);
      const src = await this.cloudAsrPrepareAudio(link, dir, report);
      if (!src) throw cloudAsrError("network", "没有拿到音频文件");
      const norm = await this.cloudAsrNormalizeAudio(src, dir);
      const wav = String(norm.wav || "");
      const duration = Number(norm.duration) || 0;
      if (!wav || !nodeFs.existsSync(wav)) throw cloudAsrError("unsupported", "云端识别没有拿到有效音频");
      const all = [];
      const seen = new Set();
      const pushSeg = (s, e, text) => {
        const a = Math.round(Number(s) * 1000) / 1000; const b = Math.round(Number(e) * 1000) / 1000;
        const tx = cloudAsrTidyText(text);
        if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || !tx) return;
        const k = `${a.toFixed(3)}|${b.toFixed(3)}|${tx}`;
        if (seen.has(k)) return; seen.add(k);
        all.push([Math.max(0, a), b, tx]);
      };

      if (provider === "siliconflow") {
        const maxBytes = CLOUD_ASR_MAX_BODY_BYTES;
        // 音频字节超过单请求上限（约 12MB，对应约 6 分钟 16k wav）：先按 300 秒一段上传
        const direct = nodeFs.statSync(wav).size <= maxBytes;
        if (direct) {
          report(`正在上传音频到 ${label}…`);
          const first = await this.cloudAsrCallSiliconflow(nodeFs.readFileSync(wav), "audio.wav", "audio/wav", cfg, report);
          if (first.segments && first.segments.length && !first.needsTiming) {
            for (const s of first.segments) pushSeg(s[0], s[1], s[2]);
          } else if (first.needsTiming && (first.text || first.segments.length)) {
            // 服务只给整段文字：按静音切块（约 20 秒、最多 40 秒）并发 3，再按字数摊时间
            report(`服务只返回整段文字：按静音切块上传 ${label}（时间按字数推算）…`);
            const silences = await this.cloudAsrDetectSilences(wav, duration).catch(() => []);
            const chunks = cloudAsrPlanChunks(duration, silences, CLOUD_ASR_SILICONFLOW_CHUNK_SEC, CLOUD_ASR_SILICONFLOW_MAX_SEC);
            if (chunks.length <= 1) {
              for (const s of cloudAsrDistributeText(first.text, 0, Math.max(duration, 1))) pushSeg(s[0], s[1], s[2]);
            } else {
              const results = await cloudAsrMapLimit(chunks, CLOUD_ASR_CONCURRENCY, async (ch, i) => {
                const partPath = nodePath.join(dir, `sf_chunk_${i}.wav`);
                await this.cloudAsrCutWav(wav, ch.start, ch.end, partPath);
                return await this.cloudAsrCallSiliconflow(nodeFs.readFileSync(partPath), `chunk_${i}.wav`, "audio/wav", cfg);
              });
              for (let i = 0; i < results.length; i++) {
                const r = results[i]; const ch = chunks[i];
                if (!r) continue;
                const segs = cloudAsrShiftSegments(r.segments || [], ch.start);
                if (segs.length && !r.needsTiming) { for (const s of segs) pushSeg(s[0], s[1], s[2]); }
                else if (r.text) for (const s of cloudAsrDistributeText(r.text, ch.start, ch.end)) pushSeg(s[0], s[1], s[2]);
              }
            }
          }
        } else {
          // 超长（wav > 12MB）：按 300 秒切块（单块 300s wav ≈ 9.6MB，不超限）
          report(`音频较长（约 ${Math.round(duration)} 秒），按块上传 ${label}…`);
          const chunks = [];
          for (let s = 0; s < duration - 0.05; s += 300) chunks.push({ start: s, end: Math.min(duration, s + 300) });
          const results = await cloudAsrMapLimit(chunks, CLOUD_ASR_CONCURRENCY, async (ch, i) => {
            let partPath = nodePath.join(dir, `sf_big_${i}.wav`);
            await this.cloudAsrCutWav(wav, ch.start, ch.end, partPath);
            let r = await this.cloudAsrCallSiliconflow(nodeFs.readFileSync(partPath), `big_${i}.wav`, "audio/wav", cfg);
            let relSegs = r.segments || [];
            if (r.needsTiming && r.text) {
              // 这一块只有整段文字 → 在块内再按静音切细块
              const sil = await this.cloudAsrDetectSilences(partPath, ch.end - ch.start).catch(() => []);
              const subs = cloudAsrPlanChunks(ch.end - ch.start, sil, CLOUD_ASR_SILICONFLOW_CHUNK_SEC, CLOUD_ASR_SILICONFLOW_MAX_SEC);
              const out = [];
              if (subs.length <= 1) {
                out.push(...cloudAsrDistributeText(r.text, 0, ch.end - ch.start));
              } else {
                const rr = await cloudAsrMapLimit(subs, CLOUD_ASR_CONCURRENCY, async (sub, k) => {
                  const pp = nodePath.join(dir, `sf_big_${i}_${k}.wav`);
                  await this.cloudAsrCutWav(partPath, sub.start, sub.end, pp);
                  return await this.cloudAsrCallSiliconflow(nodeFs.readFileSync(pp), `big_${i}_${k}.wav`, "audio/wav", cfg);
                });
                for (let k = 0; k < rr.length; k++) {
                  const x = rr[k]; const sub = subs[k];
                  if (x && x.segments && x.segments.length && !x.needsTiming) out.push(...cloudAsrShiftSegments(x.segments, sub.start));
                  else if (x && x.text) out.push(...cloudAsrDistributeText(x.text, sub.start, sub.end));
                }
              }
              return { segs: out, fromText: true };
            }
            return { segs: relSegs, fromText: false };
          });
          for (let i = 0; i < results.length; i++) {
            const r = results[i]; const ch = chunks[i];
            if (!r) continue;
            const shifted = cloudAsrShiftSegments(r.segs || [], ch.start);
            for (const s of shifted) pushSeg(s[0], s[1], s[2]);
          }
        }
      } else {
        // 豆包：约 300 秒 / 最多 540 秒一块，保留服务端 utterances 毫秒时间
        const chunkSec = Math.min(CLOUD_ASR_DOUBAO_MAX_SEC, Math.max(60, CLOUD_ASR_DOUBAO_CHUNK_SEC));
        const chunks = [];
        for (let s = 0; s < Math.max(1, duration) - 0.05; s += chunkSec) chunks.push({ start: s, end: Math.min(Math.max(1, duration), s + chunkSec) });
        report(`正在上传音频到 ${label}（约 ${Math.round(duration)} 秒，共 ${chunks.length} 块）…`);
        for (let i = 0; i < chunks.length; i++) {
          const ch = chunks[i];
          const wavPart = nodePath.join(dir, `doubao_${i}.wav`);
          await this.cloudAsrCutWav(wav, ch.start, ch.end, wavPart);
          // wav 小于 12MB 时原样上传（无损）；否则转 mp3 上传
          let r;
          if (nodeFs.statSync(wavPart).size <= CLOUD_ASR_MAX_BODY_BYTES) {
            r = await this.cloudAsrCallDoubao(nodeFs.readFileSync(wavPart), cfg, report);
          } else {
            const mp3 = await this.cloudAsrEncodeMp3(wavPart, nodePath.join(dir, `doubao_${i}.mp3`));
            if (nodeFs.statSync(mp3).size > CLOUD_ASR_MAX_BODY_BYTES) throw cloudAsrError("unsupported", `音频块太大（${(nodeFs.statSync(mp3).size / 1024 / 1024).toFixed(1)} MB），无法上传豆包`);
            r = await this.cloudAsrCallDoubao(nodeFs.readFileSync(mp3), cfg, report);
          }
          await new Promise((resolve) => { try { nodeFs.unlinkSync(wavPart); } catch (e) { /* ignore */ } resolve(); });
          if (r.silent) continue;
          if (r.segments && r.segments.length) {
            const abs = cloudAsrShiftSegments(r.segments, ch.start);
            for (const s of abs) pushSeg(s[0], s[1], s[2]);
          } else if (r.text) {
            for (const s of cloudAsrDistributeText(r.text, ch.start, ch.end)) pushSeg(s[0], s[1], s[2]);
          }
        }
      }
      if (!all.length) {
        this.settings.lastAsrError = `识别到 0 段语音（${label}），这个视频大概率没人声/只有配乐`;
        await this.saveSettings().catch(() => {});
        report("云端识别完成，但没有识别到语音");
        if (!quiet) vnsNotice(this.settings.lastAsrError, 8000);
        return [];
      }
      all.sort((a, b) => a[0] - b[0]);
      return await this.cloudAsrFinish(all, link, onProgress, quiet, { provider, model: cfg.model, duration });
    } catch (e) {
      return await fail(e);
    }
  },

  /**
   * 取音频源给云端识别上传：不加载 Whisper 模型、不转写；有自己的本地录音文件就直接返回它。
   * 否则用与本地转录同一套 asr_bridge 下载（常驻 worker 的 cmd=download；回退到一次性的 --serve 单次进程）。
   */
  async cloudAsrFetchSource(link) {
    const safeLink = link || {};
    const fs = nodeFs;
    if (safeLink.kind === "file" && safeLink.localPath && fs.existsSync(safeLink.localPath)) return { path: String(safeLink.localPath) };
    const script = typeof this.ensureBridgeFile === "function" ? (this.ensureBridgeFile() || this.bridgePath) : this.bridgePath;
    const hasFile = !!(script && fs.existsSync(script));
    let workDir = "";
    try {
      workDir = nodePath.join(this.cloudAsrResolveDir(), "dl_" + Date.now().toString(36) + "_" + Math.random().toString(16).slice(2, 6));
      fs.mkdirSync(workDir, { recursive: true });
    } catch (e) { return { error: `无法创建临时目录：${(e && e.message) || e}` }; }
    let lastErr = "";
    let webCookie = "";
    if (safeLink.kind === "youtube" || safeLink.kind === "tiktok") { try { webCookie = await this.webPlatformCookieHeader(safeLink.kind); } catch (e) { webCookie = ""; } }
    const req = { cmd: "download", url: String(safeLink.url || ""), ytdlp: this.ytDlpCmd(), out_dir: workDir };
    if (safeLink.mediaUrl) {
      req.media_url = safeLink.mediaUrl;
      req.referer = safeLink.kind === "douyin" ? "https://www.douyin.com/" : safeLink.url;
    } else if (safeLink.kind === "bilibili" && this.biliCookieHeader && this.biliCookieHeader()) {
      req.cookie = this.biliCookieHeader();
    } else if (safeLink.kind === "douyin" && this.douyinCookieHeader && this.douyinCookieHeader()) {
      req.cookie = this.douyinCookieHeader();
    } else if (webCookie) {
      req.cookie = webCookie;
    }
    // ① 常驻 worker（设置里关掉常驻 / 没有常驻时直接走一次性）
    if (this.settings.asrWorker !== false) {
      try {
        const w = await this.asrWorkerCall(req, 15 * 60 * 1000, null);
        if (w && !w.error && (w.local_path || w.path) && fs.existsSync(String(w.local_path || w.path))) {
          this.touchAsrWorkerIdle();
          return { path: String(w.local_path || w.path) };
        }
        if (w && w.error) lastErr = String(w.error);
      } catch (e) { lastErr = String((e && e.message) || e); }
    }
    // ② 一次性：spawn 单个 --serve 进程，写一行 JSON 请求，读回带 id 的响应
    if (this._cloudAsrKit && typeof this._cloudAsrKit.fetchSource === "function") {
      const got = await this._cloudAsrKit.fetchSource(safeLink, workDir);
      if (got && (got.path || got.local_path)) return { path: String(got.path || got.local_path), dir: workDir };
      if (got && got.error) lastErr = String(got.error);
    }
    let bridgeForEmbed = "";
    if (!hasFile) { try { bridgeForEmbed = nodePath.join(workDir, "asr_bridge.py"); fs.writeFileSync(bridgeForEmbed, Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8"), "utf8"); } catch (e) { bridgeForEmbed = ""; } }
    const cands = [];
    try { const list = this.asrPythonCandidates(); if (Array.isArray(list)) for (const c of list) if (c && !cands.includes(c)) cands.push(c); } catch (e) { /* ignore */ }
    for (const bin of cands) {
      const bridge = hasFile ? script : bridgeForEmbed;
      if (!bridge || !cp) continue;
      let args = [bridge, "--serve"];
      if (!hasFile) args = ["-c", Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8"), "--serve"];
      try {
        const one = await new Promise((resolve) => {
          let child;
          try { child = cp.spawn(resolveExecutableBin ? resolveExecutableBin(bin) : bin, args, { cwd: hasFile ? nodePath.dirname(script) : workDir, windowsHide: true, env: externalProcessEnv() }); } catch (e) { resolve({ error: String((e && e.message) || e) }); return; }
          let so = ""; let se = ""; let done = false;
          const fin = (o) => { if (done) return; done = true; try { child.kill && child.kill(); } catch (e) { /* ignore */ } resolve(o); };
          const timer = setTimeout(() => fin({ error: "下载超时" }), 15 * 60 * 1000);
          try { if (child.stdout && child.stdout.setEncoding) child.stdout.setEncoding("utf8"); if (child.stderr && child.stderr.setEncoding) child.stderr.setEncoding("utf8"); } catch (e) { /* ignore */ }
          child.stdout && child.stdout.on("data", (d) => {
            so += String(d);
            let i = so.indexOf("\n");
            while (i >= 0) {
              const s = so.slice(0, i).trim();
              so = so.slice(i + 1);
              i = so.indexOf("\n");
              if (!s) continue;
              try {
                const j = JSON.parse(s);
                if (j && j.id === 1) { clearTimeout(timer); fin(j); return; }
              } catch (e) { /* ignore */ }
            }
          });
          child.stderr && child.stderr.on("data", (d) => { se += String(d); if (se.length > 8000) se = se.slice(-8000); });
          child.on && child.on("error", (e) => { clearTimeout(timer); fin({ error: String((e && e.message) || e) }); });
          child.on && child.on("close", (code) => { clearTimeout(timer); fin({ error: code ? ("退出码 " + code + "：" + se.slice(-300)) : (se.slice(-300) || "下载进程结束但没有返回文件") }); });
          try { child.stdin.write(JSON.stringify(Object.assign({ id: 1 }, req)) + "\n"); child.stdin.end(); } catch (e) { clearTimeout(timer); fin({ error: String((e && e.message) || e) }); }
        });
        if (one && (one.local_path || one.path) && fs.existsSync(String(one.local_path || one.path))) return { path: String(one.local_path || one.path) };
        if (one && one.error) {
          lastErr = String(one.error);
          // 换下一个 Python 候选的条件：找不到解释器/模块，或该 Python 没装下载所需组件
          if (!/ENOENT|not found|不是内部或外部命令|No module named|ModuleNotFoundError/i.test(lastErr)) break;
        }
      } catch (e) { lastErr = String((e && e.message) || e); }
    }
    return { error: lastErr || "没有拿到音频文件" };
  },

  /** 云转录收尾：转成通用段落格式交给 finishAsrPayload（清错误、质量闸门、LLM 校对） */
  async cloudAsrFinish(all, link, onProgress, quiet, meta) {
    const segs = all.map((s) => [Number(s[0]), String(s[2]), 1]);
    const parsed = { segments: segs, text: all.map((s) => s[2]).join(""), duration: Number(meta && meta.duration) || 0, device: "cloud", model: `${(meta && meta.provider) || ""}:${(meta && meta.model) || ""}`, lowconf: 0, no_speech: false, source: "cloud" };
    try {
      return await this.finishAsrPayload(parsed, link, onProgress, quiet);
    } catch (e) {
      this.settings.lastAsrError = String((e && e.message) || e || "云端识别结果不可用");
      await this.saveSettings().catch(() => {});
      if (!quiet) vnsNotice(this.settings.lastAsrError, 10000);
      return [];
    }
  },
  /* ==================== whisper.cpp 本地引擎（邮件建议）==================== */
  /** 解析 whisper.cpp 可执行文件与 GGML 模型文件，返回可读错误；不启动进程。 */
  /** 自动检索本机 whisper.cpp 可执行文件（只读，不启动）：~/.vns/whisper-cpp 下递归找 whisper-cli(.exe)，再看 PATH 候选 */
  whisperCppFindExes() {
    const out = [];
    const push = (p) => { const v = String(p || "").trim(); if (v && !out.includes(v) && nodeFs.existsSync(v)) out.push(v); };
    try {
      const home = nodeOs && typeof nodeOs.homedir === "function" ? nodeOs.homedir() : "";
      const base = home ? nodePath.join(home, ".vns", "whisper-cpp") : "";
      // 只认官方 whisper-cli（首选）与旧名 main；遍历时把 whisper-cli 排在前
      const names = process.platform === "win32" ? ["whisper-cli.exe", "main.exe"] : ["whisper-cli", "main"];
      let mainFallback = "";
      const walk = (dir, depth) => {
        if (depth > 4) return;
        let ents; try { ents = nodeFs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        for (const ent of ents) {
          const full = nodePath.join(dir, ent.name);
          if (ent.isDirectory()) { if (!/^(tmp|models|models\..*|\.git)$/i.test(ent.name)) walk(full, depth + 1); continue; }
          const low = String(ent.name).toLowerCase();
          if (low === names[0]) push(full);
          else if (names.length > 1 && low === names[1] && !out.length && !mainFallback) mainFallback = full;
        }
      };
      if (base) walk(base, 0);
      if (!out.length && mainFallback) out.push(mainFallback);
    } catch (e) { /* ignore */ }
    const pathEnv = String((typeof process !== "undefined" && process.env && process.env.PATH) || "");
    for (const dir of pathEnv.split(nodePath.delimiter)) {
      if (!dir) continue;
      for (const n of (process.platform === "win32" ? ["whisper-cli.exe", "whisper-cli.cmd"] : ["whisper-cli"])) push(nodePath.join(dir, n));
    }
    for (const p of ["/usr/local/bin/whisper-cli", "/opt/homebrew/bin/whisper-cli", "/usr/bin/whisper-cli"]) push(p);
    return out;
  },

  /** 把 whisper.cpp 程序路径解析成可执行路径：留空 → PATH 中的默认名；相对路径 → 按当前工作目录解析；裸命令名 → 交给 PATH */
  whisperCppResolveExe(raw) {
    const input = (raw == null ? this.settings.whisperCppExe : raw) || "";
    const manual = String(input).trim().replace(/^["']|["']$/g, "");
    if (!manual) {
      try {
        const auto = String(this.settings.whisperCppExeAuto || "").trim().replace(/^["']|["']$/g, "");
        if (auto && nodeFs.existsSync(auto)) return auto;
        const found = this.whisperCppFindExes ? this.whisperCppFindExes() : [];
        if (found && found[0]) return found[0];
      } catch (e) { /* ignore */ }
    }
    let cwd = "";
    try { cwd = process.cwd(); } catch (e) { /* ignore */ }
    return whisperCppResolveExePath(manual, { cwd, defaultExe: WHISPER_CPP_DEFAULT_EXE, pathApi: nodePath, path: nodePath });
  },

  /** 本地 GGML 模型自动检索：只看本机已有文件，不联网、不下载；返回按匹配度排序的路径列表 */
  whisperCppFindModels() {
    const fs = nodeFs;
    const path = nodePath;
    if (!fs || !path) return [];
    const home = nodeOs && typeof nodeOs.homedir === "function" ? nodeOs.homedir() : "";
    let modelDir = "";
    try { modelDir = this.modelRootDir ? this.modelRootDir() : ""; } catch (e) { /* ignore */ }
    let cwd = "";
    try { cwd = process.cwd(); } catch (e) { /* ignore */ }
    try {
      return whisperCppFindLocalModels({
        fs, path, home, modelDir, cwd,
        env: process.env || {},
        platform: process.platform,
        preferModel: String((this.settings && this.settings.asrModel) || "small").trim(),
      });
    } catch (e) {
      console.debug("[vns] whisper.cpp 模型自动检索失败", e);
      return [];
    }
  },

  /** 把本地目录里找到的模型路径记到内存，随后写进 settings.whisperCppModelAuto 并保存 */
  async whisperCppAutoDetectModels(opts) {
    const force = !!(opts && opts.force);
    if (!force && Array.isArray(this._wcppModelsCache)) return this._wcppModelsCache;
    const list = this.whisperCppFindModels();
    this._wcppModelsCache = list;
    const first = list[0] || "";
    if (first && this.settings && this.settings.whisperCppModelAuto !== first) {
      this.settings.whisperCppModelAuto = first;
      try { await this.saveSettings(); } catch (e) { /* ignore */ }
    }
    return list;
  },

  /** 转录/体检实际使用的 GGML 模型路径：手填优先；没填时用上次自动检索到的（若文件还在）；还没检索过就先扫一遍 */
  async resolveWhisperCppModelPath() {
    const manual = whisperCppModel(this.settings);
    if (manual) return manual;
    const cached = String((this.settings && this.settings.whisperCppModelAuto) || "").trim().replace(/^["']|["']$/g, "");
    try { if (cached && nodeFs.existsSync(cached) && whisperCppModelLooksValid(cached)) return cached; } catch (e) { /* ignore */ }
    // 手填没有、自动路径也失效：重新扫本机（只读、不下载），有就记住第一个
    const list = await this.whisperCppAutoDetectModels({ force: true }).catch(() => []);
    return (list && list[0]) || "";
  },

  whisperCppConfigError() {
    const exeInput = String(this.settings.whisperCppExe || "").trim().replace(/^["']|["']$/g, "");
    const isAbs = (p) => nodePath.isAbsolute(p);
    // 程序路径：手填优先；留空时自动检索本机 whisper-cli（PATH、~/.vns/whisper-cpp 的 Release 等）
    let exeRaw;
    if (exeInput) {
      exeRaw = this.whisperCppResolveExe();
      if (isAbs(exeRaw) && !nodeFs.existsSync(exeRaw)) return `找不到 whisper.cpp 程序：${exeRaw}（请检查「程序路径」）`;
    } else {
      const found = this.whisperCppFindExes ? this.whisperCppFindExes() : [];
      if (!found || !found.length) return "还没有填写 whisper.cpp 程序路径（例如 whisper-cli.exe；留空时自动检索本机 ~/.vns/whisper-cpp、PATH 与常见安装目录，找不到请手动填写完整路径）";
      exeRaw = found[0];
      this.settings.whisperCppExeAuto = exeRaw; // 记住本次自动找到的程序，后续状态检查/转写沿用
    }
    // 模型路径：手填优先；留空时先用上次自动检索到的路径（文件仍在），否则现场扫本机
    let model = whisperCppModel(this.settings);
    if (!model) {
      let cached = String((this.settings && this.settings.whisperCppModelAuto) || "").trim().replace(/^["']|["']$/g, "");
      try { if (cached && !(nodeFs.existsSync(cached) && whisperCppModelLooksValid(cached))) cached = ""; } catch (e) { cached = ""; }
      if (!cached) { const list = this.whisperCppFindModels(); cached = (list && list[0]) || ""; }
      model = cached;
    }
    if (!model) return "还没有找到本机 GGML 模型文件：请点设置页「查找本机模型」自动检索，或手动填写模型路径（例如 ggml-small.bin）";
    if (!nodeFs.existsSync(model)) return `找不到 GGML 模型文件：${model}（请检查「GGML 模型路径」）`;
    let st;
    try { st = nodeFs.statSync(model); } catch (e) { return `读不到 GGML 模型文件：${model}`; }
    if (!st.isFile()) return `GGML 模型路径不是文件：${model}`;
    if (st.size < 1024 * 1024) return `GGML 模型文件太小（${st.size} 字节），不像 whisper.cpp 模型：${model}`;
    if (!whisperCppModelLooksValid(model)) return `模型文件名不像 GGML/whisper 权重：${model}（应类似 ggml-small.bin）`;
    return "";
  },

  /** 按当前引擎配置检查 whisper.cpp（用于设置页/环境体检；不加载模型、不转录） */
  async whisperCppStatus(opts) {
    // 先把本机已有的 GGML 模型记下来（只读扫描，不联网），再校验/探测
    await this.whisperCppAutoDetectModels().catch(() => []);
    const err = this.whisperCppConfigError();
    if (err) return { ok: false, detail: err };
    const exeRaw = this.whisperCppResolveExe();
    const model = await this.resolveWhisperCppModelPath();
    if (!model) return { ok: false, detail: "还没有找到 GGML 模型文件（可点「查找本机模型」自动检索，或手动填写路径）" };
    const cwd = nodeOs.tmpdir();
    try {
      const bridge = this.ensureBridgeFile() || this.bridgePath;
      const script = nodePath.join(nodePath.dirname(bridge), "whisper_cpp_engine.py");
      if (!bridge || !nodeFs.existsSync(script)) return { ok: false, detail: "缺少 whisper_cpp_engine.py（请重新部署插件）" };
      const out = await runProcess(this.cloudAsrPython(), [script, "--probe", "--exe", exeRaw, "--model", model], cwd, 15000);
      const j = whisperCppParseJson(Buffer.isBuffer(out) ? out.toString("utf8") : String(out || ""));
      if (!j || !j.ok) {
        const why = (j && ((j.exe && j.exe.error) || (j.model && j.model.error))) || "whisper.cpp 环境检查失败";
        return { ok: false, detail: why };
      }
      return { ok: true, detail: `whisper.cpp 已就绪（${(j.exe && j.exe.path) || exeRaw}）` };
    } catch (e) {
      return { ok: false, detail: `whisper.cpp 检查失败：${(e && e.message) || e}` };
    }
  },

  /**
   * whisper.cpp 本地转录：先经 asr_bridge.py 取音频/抽 16k 单声道 WAV，再交给 whisper_cpp_engine.py 调 whisper-cli。
   * 失败一律写入 lastAsrError 并返回 []，不回退 faster-whisper。被 localTranscript 在 faster-whisper 分支之前调用。
   */
  async whisperCppTranscript(link, onProgress, opts, pre) {
    const quiet = !!(opts && opts.quiet);
    const report = (stage) => { try { if (typeof onProgress === "function") onProgress({ stage }); } catch (e) { /* ignore */ } };
    this.settings.lastAsrError = "";
    const bad = this.whisperCppConfigError();
    if (bad) {
      this.settings.lastAsrError = bad;
      try { await this.saveSettings(); } catch (e) { /* ignore */ }
      if (!quiet) vnsNotice(bad, 12000);
      return [];
    }
    let dir;
    try {
      dir = nodePath.join(this.cloudAsrResolveDir(), "wcpp_" + Date.now().toString(36) + "_" + Math.random().toString(16).slice(2, 6));
      nodeFs.mkdirSync(dir, { recursive: true });
    } catch (e) {
      const msg = `无法创建 whisper.cpp 临时目录：${(e && e.message) || e}`;
      this.settings.lastAsrError = msg;
      try { await this.saveSettings(); } catch (e2) { /* ignore */ }
      if (!quiet) vnsNotice(msg, 10000);
      return [];
    }
    const python = this.cloudAsrPython();
    let bridgeFile;
    let engineScript = "";
    try { bridgeFile = this.ensureBridgeFile() || this.bridgePath || ""; } catch (e) { bridgeFile = ""; }
    try { if (bridgeFile) { const candidate = nodePath.join(nodePath.dirname(bridgeFile), "whisper_cpp_engine.py"); if (nodeFs.existsSync(candidate)) engineScript = candidate; } } catch (e) { engineScript = ""; }
    if (!engineScript) {
      const msg = "找不到 whisper_cpp_engine.py（请重新部署插件）";
      this.settings.lastAsrError = msg; await this.saveSettings().catch(() => {}); if (!quiet) vnsNotice(msg, 10000); return [];
    }
    let wav;
    try {
      report("正在准备音频（提取 16k WAV）…");
      // 裸音频文件（本地 file / direct）直接用 asr_bridge 的 --download 取本地路径；其他链接走桥接下载。
      let src = "";
      const kit = this.cloudAsrKit() || {};
      if (link && link.kind === "file" && link.localPath && nodeFs.existsSync(link.localPath)) src = String(link.localPath);
      else if (link && link._vnsSourcePath && nodeFs.existsSync(link._vnsSourcePath)) src = String(link._vnsSourcePath);
      else if (kit && typeof kit.download === "function") { const p = await kit.download(link, dir, report); if (p) src = String(p); }
      if (!src) src = await this.cloudAsrPrepareAudio(link, dir, report);
      if (!src || !nodeFs.existsSync(src)) throw new Error("没有拿到音频文件");
      report("正在转码成 whisper.cpp 需要的 16k 单声道 WAV…");
      // cloudAsrNormalizeAudio：纯 JS 对 16k 单声道 16-bit WAV 直通，其余用 ffmpeg 转码
      const norm = await this.cloudAsrNormalizeAudio(src, dir);
      wav = String((norm && norm.wav) || "");
      if (!wav || !nodeFs.existsSync(wav)) {
        // 直通不给文件时，复制/转码到临时 WAV 再交给 whisper.cpp
        wav = nodePath.join(dir, "source.wav");
        // 已经是 16k 单声道 16-bit 的裸 WAV 直接复制；其它容器/采样率必须经 ffmpeg（cloudAsrNormalizeAudio 已尝试）。
        const copy = await runProcess(python, ["-c", "import shutil,sys; shutil.copyfile(sys.argv[1], sys.argv[2])", src, wav], dir, 60000).catch(() => null);
        if (!copy) throw new Error("无法准备 whisper.cpp 需要的 16kHz 单声道 WAV 音频：请确认已安装 ffmpeg");
      }
    } catch (e) {
      const msg = `whisper.cpp 准备音频失败：${(e && e.message) || e}`;
      this.settings.lastAsrError = msg;
      try { await this.saveSettings(); } catch (e2) { /* ignore */ }
      if (!quiet) vnsNotice(msg, 12000);
      console.debug("[vns] whisper.cpp 准备音频失败", msg);
      return [];
    }
    let payload;
    try {
      report("正在用 whisper.cpp 转写（本机运行，不上传音频）…");
      const exe = this.whisperCppResolveExe();
      const model = await this.resolveWhisperCppModelPath();
      const lang = whisperCppLang(this.settings) || "auto";
      const threads = Math.max(1, Math.min(16, Number(this.settings.whisperCppThreads) || 0));
      const args = [engineScript, "--transcribe", "--exe", exe, "--wav", wav, "--model", model, "--language", lang, "--timeout", "1800"];
      if (threads) args.push("--threads", String(threads));
      const out = await runProcess(python, args, dir, 31 * 60 * 1000).catch((e) => { throw e; });
      const textOut = Buffer.isBuffer(out) ? out.toString("utf8") : String(out || "");
      const j = whisperCppParseJson(textOut);
      if (!j || j.ok === false) throw new Error((j && (j.error || j.stderr)) || "whisper.cpp 没有返回识别结果");
      if (j.error) throw new Error(j.error);
      payload = whisperCppNormalizeResponse(j, { model, device: whisperCppMetalSupported(process.platform, process.arch) && whisperCppMetalWanted(this.settings) ? "metal" : "cpu", prompt: false });
    } catch (e) {
      const raw = (e && e.message) || String(e || "whisper.cpp 运行失败");
      const msg = /whisper\.cpp/.test(raw) ? raw : `whisper.cpp 转写失败：${raw}`;
      this.settings.lastAsrError = msg;
      try { await this.saveSettings(); } catch (e2) { /* ignore */ }
      if (!quiet) vnsNotice(msg, 12000);
      console.debug("[vns] whisper.cpp 转写失败", msg);
      return [];
    }
    try {
      const got = await this.finishAsrPayload(payload, link, onProgress, quiet);
      try { nodeFs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      return got;
    } catch (e) {
      const msg = `whisper.cpp 结果处理失败：${(e && e.message) || e}`;
      this.settings.lastAsrError = msg;
      try { await this.saveSettings(); } catch (e2) { /* ignore */ }
      if (!quiet) vnsNotice(msg, 12000);
      return [];
    }
  },

  /** 逐字稿校对：只修同音错字与专有名词；行号对不上就整批保留原文 */
  async proofreadTranscript(segs, onProgress) {
    const model = String(this.settings.asrProofreadModel || "").trim() || undefined;
    const sys = "你是逐字稿校对员。任务：\n1. 修正语音识别造成的同音错别字与专有名词（如 figma→Figma、cloud code→Claude Code、全站开发→全栈开发）；\n2. 原文没有标点，请补上逗号、句号等标点并合理断句，让句子读得通；\n3. 不要改写句子、不要增删字词、不要合并或拆分条目，数字与英文专名用正确写法。\n严格按「序号|文本」原样输出，行数与序号必须完全一致，不要输出任何解释。";
    let fixedCount = 0;
    const runPart = async (part) => {
      const numbered = part.map((x, j) => `${j + 1}|${x[1]}`).join("\n");
      let fixed;
      try {
        // 额度按输入长度估：输出≈输入（约 1 字 ≈ 1.3 token），固定 8000 对 40 行来说白白放大了上限
        fixed = await chat(this.settings, [
          { role: "system", content: sys },
          { role: "user", content: numbered },
        ], { model, temperature: 0, maxTokens: Math.min(8000, Math.ceil(numbered.length * 1.6) + 400), tag: "转录校对" });
      } catch (e) {
        console.debug("[vns] 校对请求失败，保留原文", e);
        return null;
      }
      const got = new Map();
      for (const ln of String(fixed || "").split(/\r?\n/)) {
        const m = ln.match(/^\s*(\d+)\s*[|｜]\s*(.+?)\s*$/);
        if (m) got.set(Number(m[1]), m[2]);
      }
      if (!part.every((x, j) => got.has(j + 1))) return null;
      return part.map((x, j) => [x[0], got.get(j + 1)]);
    };
    const handle = async (part) => {
      const r = await runPart(part);
      if (r) { fixedCount += r.length; return r; }
      if (part.length > 6) {
        // 对半拆开后两半彼此独立，一起跑（拆到不能再拆的降级路径，量很小）
        const mid = Math.ceil(part.length / 2);
        const [a, b] = await Promise.all([handle(part.slice(0, mid)), handle(part.slice(mid))]);
        return a.concat(b);
      }
      return part;
    };
    // ③ 省钱：Whisper 给了每段置信度。只把「拿不准」的段送模型校对，拿得准的原文直接用。
    //   开关「校对全部段落」可以退回旧行为。
    const all = this.settings.asrProofreadAll !== false;
    const idx = segs.map((_, i) => i).filter((i) => all || Number(segs[i][2]) === 1);
    const out = segs.map((x) => [x[0], x[1]]);
    // 批次之间彼此独立：串行时 500 条字幕 = 25 次模型往返。
    // 并发 3 批（每批 40 条），总耗时压到约 1/3；fixedCount 是同步累加，并发下依然准确。
    const batch = 40;
    const batches = [];
    for (let i = 0; i < idx.length; i += batch) batches.push(idx.slice(i, i + batch).map((k) => segs[k]));
    let doneBatches = 0;
    if (batches.length && typeof onProgress === "function") onProgress({ stage: "校对逐字稿", done: 0, total: batches.length });
    const results = await mapLimit(batches, 3, async (part) => {
      const got = await handle(part);
      doneBatches += 1;
      if (typeof onProgress === "function") onProgress({ stage: "校对逐字稿", done: doneBatches, total: batches.length });
      return got;
    });
    // handle 按批内顺序返回，要按原序号写回
    let cursor = 0;
    for (const got of results) {
      for (const x of got) { out[idx[cursor]] = [x[0], x[1]]; cursor += 1; }
    }
    console.debug(`[vns] 校对完成：${fixedCount}/${idx.length} 段已处理`);
    return out;
  },

  /** 本地 OCR 是否可用（第一次探一下，结果缓存；装不上就永远走视觉模型） */
  async localOcrReady() {
    // 缓存分两种：已装（true）就不必每次都起子进程；没装（false）只信 60 秒——
    // 否则用户自己 pip install 或在「重新检测」之前探测过一次失败，整个会话都会显示未安装。
    const cachedAt = Number(this._localOcrOkAt) || 0;
    if (this._localOcrOk === true) return true;
    if (this._localOcrOk === false && Date.now() - cachedAt < 60 * 1000) return false;
    this._localOcrOk = false;
    this._localOcrOkAt = Date.now();
    if (!cp) return false;
    for (const bin of this.asrPythonCandidates()) {
      try {
        await runProcess(bin, ["-c", OCR_PROBE], undefined, 25000);
        this._localOcrOk = true;
        break;
      } catch (e) { /* 换下一个解释器 */ }
    }
    console.debug("[vns] 本地 OCR 可用：", this._localOcrOk);
    return this._localOcrOk;
  },

  /**
   * 用本地 OCR 抄字幕条：0 token、不联网。
   * 抽帧（含亮字掩码去重 + 空白帧跳过）→ asr_bridge.py --ocr → 合并 [[秒, 文本]]
   */
  async ocrSubtitleFrames(src, dur, opts, onProgress) {
    const report = this.progressReporter({ onProgress });
    const frames = await this.extractKeyFrames(src, dur, Object.assign({}, opts, { pathsOnly: true }));
    if (!frames.length) return [];
    const dir = nodePath.dirname(frames[0].path);
    try {
      report({ stage: "本地 OCR 抄字幕", done: 0, total: frames.length });
      // 实测：拆成多进程反而更慢（每进程要多花 ~15s 初始化，而且 onnxruntime 本身已经多线程），
      // 所以固定一次调用传完全部图片。
      const rows = await this.runOcrBatch(frames.map((f) => f.path), report);
      report({ stage: "本地 OCR 抄字幕", done: frames.length, total: frames.length });
      return rows.sort((a, b) => a[0] - b[0]);
    } finally {
      try { nodeFs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  },

  /** 跑一批本地 OCR：优先常驻 worker（RapidOCR 也只初始化一次），失败再起一次性进程 */
  async runOcrBatch(paths, report) {
    const all = Array.isArray(paths) ? paths : [];
    // 长视频字幕帧可能上千张：分块 OCR，既避免一次性命令行过长，也能持续推进度
    if (all.length > 200) {
      const out = [];
      for (let i = 0; i < all.length; i += 200) {
        const chunk = all.slice(i, i + 200);
        const got = await this.runOcrBatchChunk(chunk, report);
        for (const row of got) out.push(row);
        if (typeof report === "function") report({ stage: "本地 OCR 抄字幕", done: Math.min(all.length, i + chunk.length), total: all.length });
      }
      return out;
    }
    return this.runOcrBatchChunk(all, report);
  },

  async runOcrBatchChunk(paths, report) {
    const viaWorker = await this.asrWorkerCall({ cmd: "ocr", images: paths }, 20 * 60 * 1000);
    if (viaWorker && !viaWorker.error && Array.isArray(viaWorker.segments)) {
      this.touchAsrWorkerIdle();
      return viaWorker.segments
        .map((x) => [Number(x[0]), cleanSubtitleLine(x[1])])
        .filter((x) => x[1]);
    }
    const script = this.ensureBridgeFile() || this.bridgePath;
    const hasFile = !!(script && nodeFs.existsSync(script));
    const embeddedSource = Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8");
    const workDir = hasFile ? nodePath.dirname(script) : nodeOs.tmpdir();
    const args = (hasFile ? [script] : ["-c", embeddedSource]).concat(["--ocr", "--images"], paths);
    let out = "";
    for (const bin of this.asrPythonCandidates()) {
      try { out = await runProcess(bin, args, workDir, 20 * 60 * 1000); break; } catch (e) {
        console.debug("[vns] 本地 OCR 失败", bin, (e && e.message) || e);
      }
    }
    const line = String(out || "").trim().split(/\r?\n/).filter(Boolean).pop() || "{}";
    const parsed = JSON.parse(line);
    if (parsed.error) throw new Error(parsed.error);
    return (parsed.segments || [])
      .map((x) => [Number(x[0]), cleanSubtitleLine(x[1])])
      .filter((x) => x[1]);
  },

  /**
   * 本地 OCR 一张图（传 base64）：写临时文件 → rapidocr → 返回换行拼接的文本。
   * 本机没装 OCR 或读不出字时返回 ""，调用方自己决定要不要退回视觉模型。
   */
  async ocrDataUrlLocal(b64) {
    if (!b64 || !nodeFs || !nodePath || !nodeOs) return "";
    if (this.settings.localOcr === false) return "";
    if (!(await this.localOcrReady())) return "";
    const dir = nodePath.join(nodeOs.tmpdir(), `vns-ocr-${Date.now()}`);
    const png = nodePath.join(dir, "img.png");
    try {
      nodeFs.mkdirSync(dir, { recursive: true });
      nodeFs.writeFileSync(png, Buffer.from(String(b64), "base64"));
      const rows = await this.runOcrBatch([png], null);
      return rows.map((r) => r[1]).join("\n").trim();
    } catch (e) {
      console.debug("[vns] 本地 OCR 失败", (e && e.message) || e);
      return "";
    } finally {
      try { nodeFs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  }
  };
};
