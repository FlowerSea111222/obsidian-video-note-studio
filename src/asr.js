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
    runProcess, runProcessBinary, externalProcessEnv, resolveExecutableBin, mapLimit, chat,
    cleanSubtitleLine, dedupeSubtitleRows, transcriptLooksBad, pickRelevantTranscript,
    frameHash, frameHashDistance, brightMaskXor, fmtTime, slug,
    ASR_BRIDGE_B64, LIVE_PROCS, cp, nodeFs, nodePath, nodeOs,
    ensureFolder, uniquePath, normalizePath, Notice, vnsNotice, asrErrorText, splitSummary, douyinTitleFromDesc, VideoPlayerView
  } = h;
  const { swallow } = h;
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
        let msg = null;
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

  /** 逐字稿校对：只修同音错字与专有名词；行号对不上就整批保留原文 */
  async proofreadTranscript(segs, onProgress) {
    const model = String(this.settings.asrProofreadModel || "").trim() || undefined;
    const sys = "你是逐字稿校对员。任务：\n1. 修正语音识别造成的同音错别字与专有名词（如 figma→Figma、cloud code→Claude Code、全站开发→全栈开发）；\n2. 原文没有标点，请补上逗号、句号等标点并合理断句，让句子读得通；\n3. 不要改写句子、不要增删字词、不要合并或拆分条目，数字与英文专名用正确写法。\n严格按「序号|文本」原样输出，行数与序号必须完全一致，不要输出任何解释。";
    let fixedCount = 0;
    const runPart = async (part) => {
      const numbered = part.map((x, j) => `${j + 1}|${x[1]}`).join("\n");
      let fixed = "";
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
