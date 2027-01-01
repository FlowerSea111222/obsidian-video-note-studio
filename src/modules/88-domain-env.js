/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：环境检查 / 语音模型 / asr_bridge。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsEnvDomain = {
  resolveBridgePath() {
    try {
      const fs = nodeFs;
      const adapter = this.app.vault.adapter;
      const base = adapter && typeof adapter.getBasePath === "function" ? adapter.getBasePath() : null;
      // eslint-disable-next-line obsidianmd/hardcoded-config-path -- 非 Obsidian 环境（单测桩没有 vault.configDir）时的兜底目录名
      const cfg = this.app.vault.configDir || ".obsidian";
      const candidates = [];
      if (base) candidates.push(nodePath.join(base, cfg, "plugins", this.manifest.id, "asr_bridge.py"));
      if (this.manifest.dir) {
        if (base && !nodePath.isAbsolute(this.manifest.dir)) {
          candidates.push(nodePath.join(base, this.manifest.dir, "asr_bridge.py"));
        }
        candidates.push(nodePath.resolve(this.manifest.dir, "asr_bridge.py"));
      }
      for (const c of candidates) {
        try { if (fs.existsSync(c)) return c; } catch (e) { /* ignore */ }
      }
      console.debug("[vns] 没找到 asr_bridge.py，候选路径：", candidates);
      return candidates[0] || "";
    } catch (e) {
      console.debug("[vns] 解析 bridge 路径失败", e);
      return "";
    }
  },

  /**
   * 用内嵌的 asr_bridge.py 覆盖磁盘上的旧副本。
   * 社区插件更新只会下载 main.js/manifest/styles，不会带 asr_bridge.py，
   * 旧副本留在插件目录里就会和新 main.js 传的参数对不上（例如 --media-url）。
   */
  ensureBridgeFile() {
    const p = this.bridgePath;
    if (!p) return "";
    try {
      const fs = nodeFs;
      // ASR_BRIDGE_B64 是 gzip+base64（体积比原样 base64 小约 2/3），这里解压回 python 源码
      const embedded = require("zlib").gunzipSync(Buffer.from(ASR_BRIDGE_B64, "base64")).toString("utf8");
      let cur = "";
      try { cur = fs.readFileSync(p, "utf8"); } catch (e) { cur = ""; }
      if (cur !== embedded) {
        fs.mkdirSync(nodePath.dirname(p), { recursive: true });
        fs.writeFileSync(p, embedded, "utf8");
        console.debug("[vns] asr_bridge.py 已同步到内嵌版本（旧副本被替换）");
      }
      try { if (typeof WHISPER_CPP_ENGINE_B64 === "string" && WHISPER_CPP_ENGINE_B64) { const sidecar = nodePath.join(nodePath.dirname(p), "whisper_cpp_engine.py"); const wsrc = require("zlib").gunzipSync(Buffer.from(WHISPER_CPP_ENGINE_B64, "base64")).toString("utf8"); let wcur = ""; try { wcur = fs.readFileSync(sidecar, "utf8"); } catch (e3) { wcur = ""; } if (wcur !== wsrc) { fs.writeFileSync(sidecar, wsrc, "utf8"); console.debug("[vns] whisper_cpp_engine.py 已同步到内嵌版本"); } } } catch (e2) { console.debug("[vns] 同步 whisper_cpp_engine.py 失败", e2); }
      return p;
    } catch (e) {
      console.debug("[vns] 同步 asr_bridge.py 失败", e);
      return "";
    }
  },

  modelRootDir() {
    try {
      const custom = String(this.settings.modelDir || "").trim();
      if (custom) return nodePath.resolve(custom);
      return nodePath.join(nodeOs.homedir(), ".vns", "models");
    } catch (e) {
      return "";
    }
  },

  localModelDir(model) {
    const root = this.modelRootDir();
    const name = String(model || "small").trim() || "small";
    if (!root) return "";
    try { return nodePath.join(root, `faster-whisper-${name}`); } catch (e) { return ""; }
  },

  localModelDirReady(model) {
    const dir = this.localModelDir(model);
    if (!dir) return false;
    try {
      const st = nodeFs.statSync(nodePath.join(dir, "model.bin"));
      return st.size > 1024 * 1024;
    } catch (e) {
      return false;
    }
  },

  /** faster-whisper 自己下到 HF 缓存里的权重也算“能用”，避免让人重复下 3 GB */
  hfCacheRoots() {
    // 不再读取 HF_HOME / HF_HUB_CACHE 环境变量（Obsidian 目录扫描把 process.env 列为
    // 「读取系统身份信息」警告）；默认缓存位置就是 ~/.cache/huggingface/hub。
    const dirs = [];
    try { dirs.push(nodePath.join(nodeOs.homedir(), ".cache", "huggingface", "hub")); } catch (e) { /* ignore */ }
    return dirs;
  },

  hfCachedModel(model) {
    const name = String(model || "small").trim() || "small";
    const fs = nodeFs;
    const hubDirs = this.hfCacheRoots ? this.hfCacheRoots() : [];
    const repo = `models--Systran--faster-whisper-${name}`;
    for (const hub of hubDirs) {
      try {
        const snapRoot = nodePath.join(hub, repo, "snapshots");
        for (const snap of fs.readdirSync(snapRoot)) {
          try {
            if (fs.statSync(nodePath.join(snapRoot, snap, "model.bin")).size > 1024 * 1024) return true;
          } catch (e) { /* ignore */ }
        }
      } catch (e) { /* ignore */ }
    }
    return false;
  },

  modelDirBytes(model) {
    const dir = this.localModelDir(model);
    if (!dir) return 0;
    let total = 0;
    try {
      const fs = nodeFs;
      for (const f of fs.readdirSync(dir)) {
        try { total += fs.statSync(nodePath.join(dir, f)).size; } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    return total;
  },

  async hfModelFiles(model) {
    const name = String(model || "small").trim() || "small";
    const id = `Systran/faster-whisper-${name}`;
    const order = ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt", "vocabulary.json", "preprocessor_config.json"];
    try {
      const r = await requestUrlTimeout({ url: `https://hf-mirror.com/api/models/${id}`, method: "GET", throw: false }, 15000);
      const j = (r && r.json) || {};
      const names = (j.siblings || []).map((x) => x && x.rfilename).filter((n) => n && n.indexOf("/") < 0);
      if (names.length) {
        const picked = order.filter((n) => names.indexOf(n) >= 0);
        const extra = names.filter((n) => picked.indexOf(n) < 0 && /\.(json|txt)$/.test(n));
        return picked.concat(extra);
      }
    } catch (e) { swallow("模型文件清单", e); /* 接口不通时用兜底清单，缺的文件按 404 跳过 */ }
    return ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt", "vocabulary.json", "preprocessor_config.json"];
  },

  downloadFileStream(url, dest, opts) {
    const o = opts || {};
    const fs = nodeFs;
    const httpsMod = require("https");
    const httpMod = require("http");
    fs.mkdirSync(nodePath.dirname(dest), { recursive: true });
    let start = 0;
    try { start = fs.statSync(dest).size; } catch (e) { start = 0; }
    const onProgress = typeof o.onProgress === "function" ? o.onProgress : () => {};
    const isCancelled = typeof o.isCancelled === "function" ? o.isCancelled : () => false;
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (e) => { if (settled) return; settled = true; reject(e instanceof Error ? e : new Error(String(e))); };
      const done = (v) => { if (settled) return; settled = true; resolve(v); };
      const go = (target, hops) => {
        if (isCancelled()) return fail(new Error("已取消"));
        const mod = String(target).indexOf("http:") === 0 ? httpMod : httpsMod;
        const headers = {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "*/*",
        };
        if (start > 0) headers.Range = `bytes=${start}-`;
        const req = mod.get(target, { headers }, (res) => {
          const code = Number(res.statusCode) || 0;
          if (code >= 300 && code < 400 && res.headers.location) {
            res.resume();
            if (hops <= 0) return fail(new Error("下载地址重定向太多次"));
            let next = "";
            try { next = new URL(res.headers.location, target).toString(); } catch (e) { return fail(new Error("下载地址无效")); }
            return go(next, hops - 1);
          }
          if (code === 416) { res.resume(); return done({ bytes: start, total: start, skipped: true }); }
          if (code !== 200 && code !== 206) {
            res.resume();
            return fail(new Error(`HTTP ${code}`));
          }
          const resumed = code === 206 && start > 0;
          const cr = String(res.headers["content-range"] || "");
          const total = resumed ? Number(cr.split("/")[1]) || 0 : Number(res.headers["content-length"]) || 0;
          const out = fs.createWriteStream(dest, { flags: resumed ? "a" : "w" });
          let got = resumed ? start : 0;
          let lastTick = 0;
          let lastBytes = 0;
          let speed = 0;
          out.on("error", (e) => fail(e));
          res.on("error", (e) => fail(e));
          res.on("data", (chunk) => {
            if (isCancelled()) {
              try { req.destroy(); } catch (e) { /* ignore */ }
              try { out.destroy(); } catch (e) { /* ignore */ }
              return fail(new Error("已取消"));
            }
            if (!out.write(chunk)) {
              res.pause();
              out.once("drain", () => { try { res.resume(); } catch (e) { /* ignore */ } });
            }
            got += chunk.length;
            const now = Date.now();
            if (now - lastTick > 400) {
              speed = Math.round(((got - lastBytes) * 1000) / Math.max(1, now - lastTick));
              lastTick = now;
              lastBytes = got;
              onProgress({ got, total, speed });
            }
          });
          res.on("end", () => {
            out.end(() => {
              if (total > 0 && got < total) return fail(new Error(`下载不完整（${got}/${total} 字节）`));
              onProgress({ got, total, speed, done: true });
              done({ bytes: got, total });
            });
          });
        });
        req.on("error", (e) => fail(e));
        req.setTimeout(Number(o.timeoutMs) || 10 * 60 * 1000, () => {
          try { req.destroy(); } catch (e) { /* ignore */ }
          fail(new Error("下载超时"));
        });
      };
      go(url, 6);
    });
  },

  async prepareVoiceModel(model, opts) {
    const o = opts || {};
    const fs = nodeFs;
    const name = String(model || "small").trim() || "small";
    const dir = this.localModelDir(name);
    if (!dir) throw new Error("模型目录不可用，请检查「模型存放目录」设置");
    fs.mkdirSync(dir, { recursive: true });
    const files = await this.hfModelFiles(name);
    const hintMB = VOICE_MODEL_HINT[name] || 0;
    const report = (p) => { if (typeof o.onProgress === "function") o.onProgress(p); };
    let finished = 0;
    for (let i = 0; i < files.length; i += 1) {
      if (typeof o.isCancelled === "function" && o.isCancelled()) throw new Error("已取消");
      const f = files[i];
      const dest = nodePath.join(dir, f);
      const url = `https://hf-mirror.com/Systran/faster-whisper-${name}/resolve/main/${encodeURIComponent(f)}`;
      const base = finished;
      try {
        const r = await this.downloadFileStream(url, dest, {
          isCancelled: o.isCancelled,
          onProgress: (p) => report({
            file: f,
            fileIndex: i,
            fileCount: files.length,
            fileBytes: p.got,
            fileTotal: p.total,
            got: base + p.got,
            speed: p.speed,
            hintMB,
          }),
        });
        finished = base + (Number(r && r.bytes) || 0);
      } catch (e) {
        if (/HTTP 404/.test(String((e && e.message) || e))) {
          report({ file: f, skipped: true, got: finished, hintMB });
          continue;
        }
        throw e;
      }
    }
    if (!this.localModelDirReady(name)) throw new Error("下载结束但没找到可用的 model.bin，请重试");
    report({ done: true, got: finished, hintMB });
    return { dir, bytes: finished };
  },

  /** yt-dlp 可执行文件：自定义路径 → PATH 默认名 → Python 的 Scripts 目录（pip 装的那份） */
  ytDlpCmd() {
    const fs = nodeFs;
    const custom = String(this.settings.ytDlpPath || "").trim();
    const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } };
    if (custom && (custom.indexOf("/") >= 0 || custom.indexOf("\\") >= 0)) return custom;
    const venv = this.asrVenv().bin;
    const installed = nodePath.join(nodePath.dirname(venv), process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
    if (isFile(installed)) return installed;
    const win = process.platform === "win32";
    let home = "";
    try { home = nodeOs ? String(nodeOs.homedir() || "") : ""; } catch (e) { home = ""; }
    const cands = ytDlpPythonCandidates(this.asrVenv().bin, win, home);
    for (const py of this.pythonCandidates()) {
      if (!py || /^(py|python3?|python3\.\d+)$/.test(py)) continue;
      for (const c of ytDlpPythonCandidates(py, win, home)) cands.push(c);
    }
    for (const c of cands) {
      try { if (isFile(c)) return nodePath.normalize(c); } catch (e) { /* ignore */ }
    }
    return custom || "yt-dlp";
  },

  /** 探测 faster-whisper / opencc 是否已安装（结果缓存 60s，避免每次重渲染都起 Python） */
  async checkAsrDeps() {
    const now = Date.now();
    if (this._asrDepsCheck && now - this._asrDepsCheck.at < 60 * 1000) return this._asrDepsCheck.res;
    const probe = "import json,importlib;r={}\nfor m in ('faster_whisper','opencc'):\n    try:\n        mod=importlib.import_module(m);r[m]=getattr(mod,'__version__','')or 'ok'\n    except Exception:\n        r[m]=None\nprint(json.dumps(r))";
    // 候选顺序：插件自己的 venv 在最前（依赖就装在它里面），然后才是系统 Python。
    // 以前这里只探 pythonCandidates()，于是「装有依赖的 venv」根本不在探测范围里，
    // 用户点完安装、包确实装好了，面板却一直显示「未安装」。
    const probed = [];
    for (const bin of this.asrPythonCandidates()) {
      try {
        const out = await runProcess(bin, ["-c", probe], nodeOs.tmpdir(), 30000);
        let parsed = {};
        try { parsed = JSON.parse(String(out).trim().split(/\r?\n/).pop() || "{}"); } catch (e) { /* ignore */ }
        probed.push({ ok: true, python: bin, fasterWhisper: parsed.faster_whisper || null, opencc: parsed.opencc || null });
      } catch (e) {
        // 跑不起来就试下一个：Windows 商店的 python3 占位符会以 9009 退出，
        // 以前这个退出码被当成致命错误直接 break，导致后面的真 python 永远轮不到。
        probed.push({ ok: false, python: bin, fasterWhisper: null, opencc: null, err: String((e && e.message) || e).slice(-200) });
      }
    }
    const ret = pickAsrDeps(probed) || { ok: false, python: null, fasterWhisper: null, opencc: null };
    this._asrDepsCheck = { at: now, res: ret };
    return ret;
  },

  /**
   * 环境体检：把「需要额外下载/安装的东西」逐项探一遍，给「下载中心」窗口画状态框。
   * 每一项都是 { id, name, ok, detail, hint, action }，action 用来渲染对应按钮。
   */
  async collectEnvStatus(opts) {
    // 每次体检都要起一串子进程（python 候选 / yt-dlp / ffmpeg / 模型 / 登录态）：结果缓存 60 秒，
    // 反复打开「下载中心」不必重探。传 { force: true } 或把 _envStatusCache 置空即强制重探
    // （「重新检测」按钮与安装完成后的 rerender 都走 force）。
    const force = !!(opts && opts.force);
    if (!force && this._envStatusCache && Date.now() - this._envStatusCache.at < 60 * 1000) return this._envStatusCache.rows;
    const rows = [];
    const push = (id, name, ok, detail, extra) => rows.push({ id, name, ok: !!ok, detail: detail || "", ...(extra || {}) });

    // 1) Python
    //    以前只看「能不能跑 -V」，3.9/3.10 也显示绿，可点「安装依赖」才报「需要 3.11 或更新」；
    //    现在按同一个门槛判定，版本太旧直接说明原因。
    let py = null;
    let pyVer = "";
    let pyOld = "";
    let pyOldVer = "";
    for (const cand of this.pythonCandidates()) {
      try {
        const out = await runProcess(cand, ["-V"], undefined, 8000);
        const m = String(out).match(/Python\s+([\d.]+)/i);
        if (!m) continue;
        if (pythonVersionOk(m[1])) { py = cand; pyVer = m[1]; break; }
        if (!pyOld) { pyOld = cand; pyOldVer = m[1]; }
      } catch (e) { /* 试下一个候选 */ }
    }
    push("python", "Python 解释器（转录需要）", !!py,
      py ? `${py} · ${pyVer}`
        : pyOld ? `${pyOld} · ${pyOldVer}（太旧：本地转录要 3.11 或更新，装个新版 Python 再点「重新检测」）`
          : "没找到可用的 Python（不影响播放/笔记，只影响本地转录）",
      { desc: "本地转录要用（不影响播放与笔记）", action: py ? null : "pythonPath" });

    // 2) faster-whisper / opencc
    let st = null;
    try { st = await this.checkAsrDeps(); } catch (e) { st = null; }
    const depText = (v) => (v ? `已安装${v && v !== "ok" ? " " + v : ""}` : "未安装");
    push("faster-whisper", "faster-whisper", !!(st && st.fasterWhisper),
      st ? depText(st.fasterWhisper) : "未检测（点「重新检测」）", { desc: "本地转录引擎（Python 包）", action: "installDeps" });
    push("opencc", "opencc（简繁统一）", !!(st && st.opencc),
      st ? depText(st.opencc) : "未检测", { desc: "简繁统一（Python 包）", action: "installDeps" });
    // 2a-2) whisper.cpp 本地引擎（邮件建议）：检查程序与 GGML 模型，缺一则提示
    let wcpp = { ok: false, detail: "" };
    try { wcpp = await this.whisperCppStatus(); } catch (e) { wcpp = { ok: false, detail: "whisper.cpp 检查失败" }; }
    push("whisper.cpp", "whisper.cpp 本地转录", wcpp.ok, wcpp.detail || "未配置",
      { desc: "本机转写：whisper-cli + GGML 模型", action: "whisperCpp" });


    // 2b) 本地 OCR（rapidocr）：画面文字与字幕 OCR 都走它，0 token
    let ocrOk = false;
    try { ocrOk = await this.localOcrReady(); } catch (e) { ocrOk = false; }
    push("localocr", "本地 OCR（rapidocr）", ocrOk,
      ocrOk ? "已安装：画面文字与字幕 OCR 都走本地，0 token" : "未安装：字幕 OCR 与画面文字两条路都用不了（约 60–80 MB）",
      { desc: "画面文字 / 字幕 OCR，0 token" });

    // 3) Whisper 语音模型
    const model = String(this.settings.asrModel || "small").trim() || "small";
    const hasModel = this.localModelDirReady(model) || this.hfCachedModel(model);
    let modelDetail = `未下载（约 ${VOICE_MODEL_HINT[model] || "?"} MB，点右边可提前下）`;
    if (this.localModelDirReady(model)) modelDetail = `已下载到本地模型目录（${Math.round(this.modelDirBytes(model) / 1048576)} MB）`;
    else if (this.hfCachedModel(model)) modelDetail = "已在 faster-whisper 缓存里（转录时加载；内存不足会自动降级到更小的已缓存模型）";
    push("model", `Whisper 模型 ${model}`, hasModel, modelDetail, { desc: "语音模型权重，越大越准也越慢", action: "downloadModel" });

    // 4) yt-dlp（抓字幕/音频；不装也能用 B站字幕以外的路径）
    const ytBin = this.ytDlpCmd();
    let ytOk = false;
    let ytDetail = "";
    try {
      const out = await runProcess(ytBin, ["--version"], undefined, 10000);
      const v = String(out || "").trim().split(/\r?\n/)[0];
      ytOk = !!v;
      ytDetail = ytOk ? `${v}（${ytBin}）` : "没拿到版本号";
    } catch (e) {
      ytDetail = "没找到 yt-dlp：不影响播放，只影响抓 YouTube/B站 音频与无字幕视频";
    }
    push("ytdlp", "yt-dlp（抓字幕 / 音频）", ytOk, ytDetail, { desc: "抓平台字幕 / 音频", action: "installYtDlp" });

    // 4b) ffmpeg：画面笔记抽帧与部分音频转码都靠它（Windows 常没装，macOS 装了 brew 才有）
    let ffOk = false;
    let ffDetail = "";
    try {
      const out = await runProcess("ffmpeg", ["-version"], undefined, 10000);
      const v = String(out || "").trim().split(/\r?\n/)[0];
      ffOk = /^ffmpeg version/i.test(v);
      ffDetail = ffOk ? v : "没拿到版本号";
    } catch (e) {
      ffDetail = "没找到 ffmpeg：画面笔记抽帧、部分素材转码要用（" +
        (process.platform === "darwin" ? "brew install ffmpeg" : process.platform === "win32" ? "winget install Gyan.FFmpeg" : "apt install ffmpeg") +
        "）；不影响播放和普通笔记";
    }
    push("ffmpeg", "ffmpeg（抽帧 / 转码）", ffOk, ffDetail, { desc: "画面笔记抽帧与素材转码（可选）", optional: true });

    // 5) 转录桥接脚本（内嵌，重启会自己释放）
    let bridgeOk = false;
    try { bridgeOk = !!this.bridgePath && nodeFs.existsSync(this.bridgePath); } catch (e) { bridgeOk = false; }
    push("bridge", "asr_bridge.py（内置脚本）", bridgeOk,
      bridgeOk ? this.bridgePath : "缺失：重启插件会自动重新释放", { desc: "内置转录脚本，重启自动释放", optional: true });

    // 6) PDF 引擎：1.9.3 起引擎外置成 pdfjs.pack，必须真的看文件在不在（以前这一行恒为「已内嵌」，
    //    结果 1.9.x 里 pdfjs.pack 路径解析错了也一直显示绿）
    let pdfOk = false;
    let pdfDetail = "";
    try {
      const dir = this.pluginAbsDir();
      const pack = dir ? nodePath.join(dir, "pdfjs.pack") : "";
      const ready = dir ? nodePath.join(dir, "pdfjs", ".ready") : "";
      const hasPack = !!pack && nodeFs.existsSync(pack);
      const hasReady = !!ready && nodeFs.existsSync(ready);
      pdfOk = hasPack || hasReady;
      pdfDetail = hasReady
        ? "已解包并校验（插件目录/pdfjs/）"
        : hasPack
          ? "引擎包已就位（首次打开 PDF 时解包校验）"
          : "尚未解包：首次打开 PDF 会自动获取引擎（设置里的地址 / npm 镜像）；也可点「修复引擎」立即下载";
    } catch (e) {
      pdfDetail = `检查失败：${(e && e.message) || e}`;
    }
    push("pdfjs", "PDF 引擎（pdfjs.pack）", pdfOk, pdfDetail, { desc: "PDF 阅读器要用（必需）" });

    // 7) 模型 API / magpie
    const llmOk = this.hasLlm();
    push("llm", this.settings.magpieEnabled ? "模型路由（magpie 网关）" : "模型 API", llmOk,
      this.settings.magpieEnabled
        ? (this.settings.magpieBaseUrl || "http://127.0.0.1:3425/v1")
        : (this.settings.llmApiKey ? `已配置 ${this.settings.llmModel || ""}` : "未配置：摘要/翻译/深度笔记/AI 习惯分析不可用"),
      { desc: "摘要 / 翻译 / 深度笔记 / AI 分析用", action: "llm" });

    // 8) 登录态（抖音/B站 只影响收藏夹）
    const biliOk = !!(this.settings.biliCookies && this.settings.biliCookies.SESSDATA);
    const douyinOk = this.hasDouyinLogin();
    let ytLoginOk = false;
    let ttLoginOk = false;
    try { ytLoginOk = await this.isWebPlatformLoggedIn("youtube"); } catch (e) { /* ignore */ }
    try { ttLoginOk = await this.isWebPlatformLoggedIn("tiktok"); } catch (e) { /* ignore */ }
    push("accounts", "账号登录（B站 / 抖音 / YouTube / TikTok）", biliOk || douyinOk || ytLoginOk || ttLoginOk,
      `B站：${biliOk ? ((this.settings.biliUser && this.settings.biliUser.uname) || "已登录") : "未登录"} ｜ 抖音：${douyinOk ? "已登录" : "未登录"}`
      + ` ｜ YouTube：${ytLoginOk ? "已登录" : "未登录"} ｜ TikTok：${ttLoginOk ? "已登录" : "未登录"}（只影响「我的收藏」与平台字幕）`,
      { desc: "登录后才能同步收藏夹", optional: true, action: "accounts" });

    // 探测失败（rows 为空）不写缓存：下次打开还能重试，不会一分钟内一直显示「检测失败」
    if (rows.length) this._envStatusCache = { at: Date.now(), rows };
    return rows;
  },

  /**
   * 依赖自检：必需项（PDF 引擎）+ 可选项（转录 / OCR / yt-dlp / 模型 / 登录）。
   * 不静默失败——缺什么、下一步去哪点，都写清楚。
   */
  async checkDependencies(opts) {
    const silent = !!(opts && opts.silent);
    let rows = [];
    try { rows = await this.collectEnvStatus(); } catch (e) { rows = []; }
    const required = rows.filter((r) => r.id === "pdfjs");
    const missingRequired = required.filter((r) => !r.ok);
    const missingOptional = rows.filter((r) => r.id !== "pdfjs" && !r.ok && !r.optional);
    const optionalSoft = rows.filter((r) => r.optional && !r.ok);
    if (!silent) {
      const bits = [];
      if (missingRequired.length) bits.push(`必需：${missingRequired.map((r) => r.name).join("、")}`);
      if (missingOptional.length) bits.push(`建议：${missingOptional.map((r) => r.name).join("、")}`);
      if (optionalSoft.length) bits.push(`可选：${optionalSoft.map((r) => r.name).join("、")}`);
      vnsNotice(bits.length
        ? `依赖自检：${bits.join("；")}。下一步：设置 → 转录与环境 → 环境体检与安装（每行都有按钮）`
        : "依赖自检通过：PDF 引擎、转录与 OCR 都就位", bits.length ? 14000 : 6000);
    }
    return { rows, missingRequired, missingOptional, optionalSoft };
  },

  /** 启动后的一次性自检：3 天内只弹一次，避免每次开 Obsidian 都打扰 */
  _maybeSelfCheckDeps() {
    try {
      const last = Number(this.settings.depCheckedAt) || 0;
      if (Date.now() - last < 3 * 24 * 3600 * 1000) return;
      this.later(async () => {
        try {
          const res = await this.checkDependencies({ silent: true });
          this.settings.depCheckedAt = Date.now();
          this.saveSettings().catch((e) => swallow("保存设置", e));
          const required = res.missingRequired || [];
          const need = required.concat((res.missingOptional || []).filter((r) => ["localocr", "faster-whisper", "ytdlp", "python"].includes(r.id)));
          if (need.length) {
            if (required.length) {
              vnsNotice(`自检：${required.map((r) => r.name).join("、")} 缺失（影响对应功能）→ 设置 → 转录与环境 → 环境体检与安装 里修复`, 14000);
            } else {
              vnsNotice(`自检：本地转录 / OCR 增强尚未安装（${need.map((r) => r.name).join("、")}）——不影响播放与普通笔记，需要时到 设置 → 转录与环境 → 环境体检与安装 安装`, 12000);
            }
          }
        } catch (e) { /* 自检失败不打扰 */ }
      }, 6000);
    } catch (e) { /* ignore */ }
  },

  /** 修复 PDF 引擎：删掉解出来的 pdfjs/ 再按包重解一遍（pack 缺失时给出明确下一步） */
  async repairPdfjs() {
    try {
      const fs = nodeFs;
      const dir = this.pluginAbsDir();
      if (!dir) throw new Error("拿不到插件目录");
      const outDir = nodePath.join(dir, "pdfjs");
      try { fs.rmSync(outDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      this._pdfjsLib = null;
      this._pdfViewerMod = null;
      this._pdfjsDir = "";
      if (this._pdfWorkerUrl) { try { URL.revokeObjectURL(this._pdfWorkerUrl); } catch (e) { /* ignore */ } this._pdfWorkerUrl = ""; }
      await this.ensurePdfjsFiles();
      vnsNotice("PDF 引擎已就绪并校验，可以再打开 PDF 了", 8000);
      return true;
    } catch (e) {
      vnsNotice(`修复 PDF 引擎失败：${(e && e.message) || e}`, 12000);
      return false;
    }
  }
};
