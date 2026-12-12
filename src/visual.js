// 由 tools/extract-mixin.mjs 从 src/main.js 抽出（2026-12-11）。
// 这些方法只用 this 和传入的 h（模块级工具函数），所以用工厂 + mixin 挂回原型，
// 调用点一行都不用改。
const { estimateFrameStrategy } = require("./lib/frames.js");
module.exports = function build(h) {
  const {
    runProcess, runProcessBinary, mapLimit, chat,
    cleanSubtitleLine, dedupeSubtitleRows, transcriptLooksBad, pickRelevantTranscript,
    frameHash, frameHashDistance, brightMaskXor, fmtTime, slug,
    ASR_BRIDGE_B64, LIVE_PROCS, cp, nodeFs, nodePath, nodeOs,
    ensureFolder, uniquePath, normalizePath, Notice, splitSummary, douyinTitleFromDesc, VideoPlayerView,
    Modal
  } = h;
  void runProcessBinary; void mapLimit; void cleanSubtitleLine; void dedupeSubtitleRows;
  void transcriptLooksBad; void pickRelevantTranscript; void frameHash; void frameHashDistance;
  void brightMaskXor; void fmtTime; void slug; void ASR_BRIDGE_B64; void LIVE_PROCS; void cp;
  void nodeFs; void nodePath; void nodeOs; void ensureFolder; void uniquePath; void normalizePath;
  void splitSummary; void douyinTitleFromDesc; void VideoPlayerView;
  void Notice; void chat; void runProcess;
  const isLocalMedia = (src) => !!src && !/^https?:\/\//i.test(src) && nodeFs.existsSync(src);
  // 批量只对「本地文件」和「本机代理流」开放（远端直链顺序读会整段下载，得不偿失）
  const batchableSource = (src) => isLocalMedia(src) || /^http:\/\/127\.0\.0\.1:/i.test(String(src || ""));
  /** 画面笔记的用量确认框：按这个来 / 帧数减半 / 取消 */
  class VisualNoteCostModal extends Modal {
    constructor(app, plan, done) {
      super(app);
      this.plan = plan;
      this.done = done;
      this._answered = false;
    }
    onOpen() {
      try { this.titleEl.setText("画面笔记：先看一下用量"); } catch (e) { /* ignore */ }
      const c = this.contentEl;
      c.addClass("vns-visual-cost");
      const p = this.plan;
      c.createEl("p", { text: `要读 ${p.frames} 帧画面（${p.width} 宽），预计消耗：` });
      const ul = c.createEl("ul", { cls: "vns-visual-cost-list" });
      ul.createEl("li", { text: `输入约 ${p.inTok.toLocaleString()} token（每帧约 ${p.per}）` });
      ul.createEl("li", { text: `输出约 ${p.outTok.toLocaleString()} token` });
      ul.createEl("li", { cls: "vns-visual-cost-total", text: `合计约 ${p.total.toLocaleString()} token` });
      c.createEl("p", {
        cls: "vns-visual-cost-note",
        text: "同一视频重复生成会再花一次；帧数减半大约省一半。不想每次问：设置 → 画面笔记先报用量。",
      });
      const row = c.createDiv({ cls: "vns-visual-cost-btns" });
      const answer = (label, cta, value) => {
        const btn = row.createEl("button", { cls: cta ? "mod-cta" : "", text: label });
        btn.onclick = () => { this._answered = true; this.close(); this.done(value); };
      };
      const half = Math.max(3, Math.round(p.frames / 2));
      answer("按这个来", true, { go: true, frames: p.frames });
      answer(`帧数减半（${half} 帧）`, false, { go: true, frames: half });
      answer("取消", false, { go: false, frames: p.frames });
    }
    onClose() {
      this.contentEl.empty();
      if (!this._answered) this.done({ go: false, frames: this.plan.frames });
    }
  }

  return {
  /** 画面笔记读多少帧：按片长自适应（960 宽实测一帧约 700 输入 token，60 帧≈5 万） */
  visualFrameBudget(dur) {
    const d = Number(dur) || 0;
    if (!d) return 30;
    if (d <= 180) return 18;
    if (d <= 600) return 30;
    if (d <= 1800) return 45;
    return 60;
  },

  /** 用量预估：口径是实测（960 宽 827 token/帧含提示词，1280 宽 1323） */
  visualCostEstimate(frames, width) {
    const n = Math.max(1, Math.round(Number(frames) || 1));
    const w = Number(width) || 960;
    const per = w >= 1200 ? 1200 : 700;
    return { frames: n, width: w, per, inTok: n * (per + 120), outTok: n * 260, total: n * (per + 380) };
  },

  /** 花钱的事先问一句：返回 { go, frames } */
  async confirmVisualBudget(plan, opts) {
    if (opts && opts.noConfirm) return { go: true, frames: plan.frames };
    if (this.settings.visualConfirm === false) return { go: true, frames: plan.frames };
    return new Promise((resolve) => {
      let done = false;
      const fin = (v) => { if (!done) { done = true; resolve(v); } };
      try { new VisualNoteCostModal(this.app, plan, fin).open(); } catch (e) { fin({ go: true, frames: plan.frames }); }
    });
  },

  /** 把一帧 PNG 存进库内，返回相对路径（供笔记里 ![[...]] 引用） */
  async saveFrameImage(link, t, dataUrl) {
    const b64 = String(dataUrl || "").split(",")[1] || "";
    if (!b64) throw new Error("画布是空的，先让画面出图再截");
    const bytes = Buffer.from(b64, "base64");
    const title = (link && (link.title || link.id)) || "frame";
    const root = String(this.settings.inboxFolder || "Clippings").replace(/^\/+|\/+$/g, "") || "Clippings";
    const folder = normalizePath(`${root}/_frames`);
    await ensureFolder(this.app, folder);
    const stamp = fmtTime(t).replace(/[:]/g, "-");
    const path = uniquePath(this.app, folder, `${slug(title)} ${stamp}`, "png");
    await this.app.vault.createBinary(path, bytes);
    return path;
  },

  /** ffprobe 看一眼有没有音轨：没音轨的视频，Whisper 那条路必然空转 */
  async hasAudioStream(src) {
    try {
      const out = await runProcess("ffprobe",
        ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", src],
        undefined, 20000);
      return String(out || "").trim().length > 0;
    } catch (e) {
      return true;   // 探测失败就当有音轨，保持原来的行为
    }
  },

  /** 抽 3 帧底部画面，看有没有字幕文字（判「字幕烧在画面里」用）。
   *  优先本地 OCR（0 token）；装不上或读不出来才用视觉模型 */
  async probeBurnedSubtitles(src, dur) {
    const total = Number(dur) || 0;
    if (!total) return false;
    const frameOpts = { maxFrames: 3, cropBottom: 0.24, width: 1280, step: Math.max(1, total / 4) };
    if (this.settings.localOcr !== false && await this.localOcrReady()) {
      try {
        const rows = await this.ocrSubtitleFrames(src, total, frameOpts, null);
        return rows.length > 0;
      } catch (e) { /* 落到视觉模型 */ }
    }
    if (!this.visualModelName()) return false;
    try {
      const frames = await this.extractKeyFrames(src, total, frameOpts);
      let hit = 0;
      for (const fr of frames.slice(0, 3)) {
        try { if (cleanSubtitleLine(await this.readSubtitleFrame(fr.b64, fr.t))) hit += 1; } catch (e) { /* 单帧失败不算 */ }
      }
      return hit > 0;
    } catch (e) {
      return false;
    }
  },

  visualModelName() { return String(this.settings.visionModel || "").trim(); },

  /**
   * 视觉模型体检：配的模型已经不在当前 magpie 网关列表里时（改名/下线，调用会 403/404），
   * 给一句照着做就行的提示。列表没拉到时不做判断，避免误报。
   */
  visionModelHint() {
    const m = this.visualModelName();
    if (!m) return "先设置视觉模型（设置 → 模型 API → 视觉模型；要能读图的那种）";
    const list = this.magpieModels || [];
    if (this.settings.magpieEnabled && list.length && !list.includes(m)) {
      return `视觉模型「${m}」不在这台网关的模型列表里（可能已下线或改名），读图会失败。`
        + "到 设置 → 模型 API → 视觉模型，点「刷新」后换一个能读图的模型";
    }
    return "";
  },

  /** ffmpeg 的输入：本地文件给路径，网络流给本机代理地址（能补 Referer/Cookie，HLS 也能读） */
  async visualMediaSource(link) {
    if (!link) return "";
    if (link.playSrc && /^http:\/\/127\.0\.0\.1:/i.test(link.playSrc)) return link.playSrc;
    if (link.kind === "file") {
      const p = String(link.url || "");
      if (nodeFs && p && nodeFs.existsSync(p)) return p;
      const f = link.file || this.app.vault.getAbstractFileByPath(normalizePath(p));
      if (f && f.path && this.app.vault.adapter.getFullPath) {
        const abs = this.app.vault.adapter.getFullPath(f.path);
        if (abs && nodeFs && nodeFs.existsSync(abs)) return abs;
      }
      return "";
    }
    // 抖音：播放器还没解析直链时自己解析一次（不需要等播放器就绪）
    if (link.kind === "douyin" && !link.mediaUrl) {
      try {
        const det = await this.resolveDouyinPlay(link.id);
        const u = ((det && det.urls) || []).find((x) => isRealPlayUrl(x));
        if (u) {
          link.mediaUrl = u;
          if (!link.duration && det.dur) link.duration = det.dur;
        }
      } catch (e) { /* 解析失败就按没有源处理 */ }
    }
    if (link.mediaUrl) return await this.mediaProxyUrl(link.mediaUrl);
    return "";
  },

  async probeMediaDuration(src) {
    try {
      const out = await runProcess("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src], undefined, 30000);
      const d = Number(String(out).trim());
      return Number.isFinite(d) && d > 0 ? d : 0;
    } catch (e) {
      return 0;
    }
  },

  /**
   * 抽关键帧：每 step 秒取一帧，8×8 指纹去重（没翻页的帧直接扔掉）。
   * 返回 [{ t, b64 }]。
   */
  async extractKeyFrames(src, dur, opts) {
    opts = opts || {};
    const maxFrames = Math.max(3, Math.min(240, Number(opts.maxFrames) || 60));
    const wantStep = Math.max(0.5, Number(opts.step) || Math.max(2, (Number(dur) || 0) / maxFrames || 2));
    // 帧数有硬上限：长视频按原步长抽，会在前几分钟就把额度用光（后半段完全没覆盖，笔记只剩开头）。
    // 所以步长至少放到「刚好覆盖整段」——抽稀总比只覆盖开头强。
    const step = Math.max(wantStep, (Number(dur) || 0) / maxFrames);
    // 字幕模式：裁掉画面上部 24%，保留下方大部分（字幕在这一带，留宽一点能容纳两行和不规则位置）。
    // 实测只留最底 24% 反而更慢、还多出噪声行，所以保持现在的裁法
    const crop = Math.max(0, Math.min(0.5, Number(opts.cropBottom) || 0));
    // 宽度会拼进 ffmpeg 过滤器串，必须是 480~1920 的整数（与 412 行同规则）
    const vfW = Math.max(480, Math.min(1920, parseInt(opts.width, 10) || 1280));
    const vf = crop > 0
      ? `crop=iw:ih*${(1 - crop).toFixed(3)}:0:ih*${crop.toFixed(3)},scale=${vfW}:-2`
      : `scale=${vfW}:-2`;
    const tmpRoot = nodePath.join(nodeOs.tmpdir(), `vns-frames-${Date.now()}`);
    nodeFs.mkdirSync(tmpRoot, { recursive: true });
    const frames = [];
    let prevHash = null;
    try {
      const total = Number(dur) || step * maxFrames;
      // 本地文件可以批量：一次 ffmpeg 出全部帧、一次出全部指纹（原来每帧要起两次进程）。
      // 网络源仍走逐帧 seek——顺序解码 HLS 往往比 seek 更慢。
      if (opts.batch !== false && opts.dedupe !== false && crop === 0 && !opts.pathsOnly
        && (batchableSource(src) || opts.batchForce === true)) {
        // 批量是顺序解码整段（耗时跟时长走），逐帧是 N 次 seek（耗时跟帧数走）——
        // 用实测常数估一下，短视频走批量、长视频仍逐帧（见 src/lib/frames.js）
        const plan = estimateFrameStrategy(total, maxFrames, step);
        if (opts.batchForce === true || plan.useBatch) {
          try {
            const got = await this.extractFramesBatchLocal(src, total, step, maxFrames, vf, tmpRoot);
            if (got && got.length) {
              console.debug(`[vns] 批量抽帧 ${got.length} 帧（估算 批量 ${plan.estBatchMs}ms / 逐帧 ${plan.estSeekMs}ms）`);
              return got;
            }
          } catch (e) {
            console.debug("[vns] 批量抽帧失败，退回逐帧", (e && e.message) || e);
          }
        } else {
          console.debug(`[vns] 长视频走逐帧 seek（估算 批量 ${plan.estBatchMs}ms / 逐帧 ${plan.estSeekMs}ms）`);
        }
      }
      for (let t = Math.min(step, total); t < total - 0.3; t += step) {
        const png = nodePath.join(tmpRoot, `f-${Math.round(t * 10)}.png`);
        try {
          await runProcess("ffmpeg", ["-v", "error", "-ss", t.toFixed(2), "-i", src, "-frames:v", "1",
            "-vf", vf, "-y", png], undefined, 60000);
        } catch (e) {
          continue;
        }
        if (!nodeFs.existsSync(png)) continue;
        // 字幕模式：8×8 哈希分不清字幕，改比「亮字掩码」——同一句字幕的帧直接跳过，不送视觉模型
        if (opts.dedupe !== false && crop > 0) {
          try {
            const g = await runProcessBinary("ffmpeg", ["-v", "error", "-i", png, "-vf", "scale=320:-2",
              "-pix_fmt", "gray", "-f", "rawvideo", "-"], 20000);
            if (prevHash && brightMaskXor(prevHash, g) < 0.3) {
              if (!opts.pathsOnly) continue;
              try { nodeFs.unlinkSync(png); } catch (e) { /* ignore */ }
              continue;
            }
            // 整条字幕区几乎是纯色（没有字）：别浪费一次 OCR
            let lo = 255;
            let hi = 0;
            for (let k = 0; k < g.length; k += 1) { const v = g[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
            if (g.length && hi - lo < 32) {
              try { nodeFs.unlinkSync(png); } catch (e) { /* ignore */ }
              prevHash = g;
              continue;
            }
            prevHash = g;
          } catch (e) { /* 指纹取不到就当没重复 */ }
          // pathsOnly：本地 OCR 用，只记路径、不转 base64（省内存），临时目录留给调用方删
          frames.push(opts.pathsOnly ? { t, path: png } : { t, b64: nodeFs.readFileSync(png).toString("base64") });
          if (frames.length >= maxFrames) break;
          continue;
        }
        let hash = [];
        try {
          const raw = await runProcessBinary("ffmpeg", ["-v", "error", "-i", png, "-vf", "scale=8:8",
            "-pix_fmt", "gray", "-f", "rawvideo", "-"], 20000);
          hash = frameHash(raw);
        } catch (e) { hash = []; }
        if (opts.dedupe !== false && prevHash && hash.length && frameHashDistance(prevHash, hash) < 8) continue;
        if (hash.length) prevHash = hash;
        frames.push(opts.pathsOnly ? { t, path: png } : { t, b64: nodeFs.readFileSync(png).toString("base64") });
        if (frames.length >= maxFrames) break;
      }
      return frames;
    } finally {
      // pathsOnly：临时目录交给调用方删（OCR 还要用里面的图）
      if (!opts.pathsOnly) {
        try { nodeFs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      }
    }
  },

  /**
   * 批量抽帧：一次 ffmpeg 调用同时出「帧图片」和「8×8 指纹」（split 成两路输出，只解码一遍）。
   * 实测 133 秒 720p 视频：两次调用 13.7s → 单次 6.6s。
   */
  /**
   * 画面变化点：先在极低分辨率下（8×8 灰度）扫一遍整段，找出「画面真的变了」的时刻。
   *
   * 为什么不逐帧 hash 临时图片：那样 N 帧要起 N 个 ffmpeg 进程（100 帧约 8–15s）。
   * 这里用一次 fps+scale 的 rawvideo 输出拿到全部指纹，只解码一遍。
   * 返回的时刻数不超过 budget，不够就按均匀间隔补齐（保证长视频平均覆盖）。
   */
  async sceneChangeTimes(src, dur, budget) {
    const total = Number(dur) || 0;
    const cap = Math.max(3, Math.min(120, Number(budget) || 45));
    if (!total) return [];
    const denseStep = Math.max(0.5, Math.min(15, total / Math.max(40, cap * 8)));
    const fps = 1 / denseStep;
    let raw = Buffer.alloc(0);
    try {
      raw = await runProcessBinary("ffmpeg", ["-v", "error", "-i", src,
        "-vf", `fps=${fps.toFixed(6)},scale=16:16,format=gray`, "-f", "rawvideo", "-"], 180000);
    } catch (e) {
      console.debug("[vns] 变化点探测失败，退回均匀抽帧", (e && e.message) || e);
      return [];
    }
    const px = 256;
    const n = Math.floor(raw.length / px);
    if (n < 2) return [];
    // 先算出每一对相邻帧的平均绝对差，再按「相对水位」挑跳变——
    // 固定阈值不行：深色 PPT 换页的差值只有 1~2，而口播视频每帧都有 1~3 的微动。
    const mads = [];
    for (let i = 1; i < n; i += 1) {
      let sum = 0;
      for (let k = 0; k < px; k += 1) {
        sum += Math.abs(raw[i * px + k] - raw[(i - 1) * px + k]);
      }
      mads.push(sum / px);
    }
    const sorted = mads.slice().sort((a, b) => a - b);
    const q90 = sorted[Math.floor(sorted.length * 0.9)] || 0;
    const thresh = Math.max(0.5, q90 * 0.45);
    const gap = Math.max(denseStep, total / (cap * 2));
    const changed = [];
    for (let i = 0; i < mads.length; i += 1) {
      const t = Math.min(total - 0.4, (i + 1) * denseStep);
      if (mads[i] >= thresh && (!changed.length || t - changed[changed.length - 1] >= gap)) changed.push(t);
    }
    let picked = changed;
    if (picked.length > cap) {
      const step = picked.length / cap;
      picked = Array.from({ length: cap }, (_, k) => picked[Math.floor(k * step)]);
    }
    // 变化点太少（PPT/口播）：补到「变化点数×2」，没必要补满 budget 白花 token
    const target = Math.min(cap, Math.max(6, picked.length * 2));
    if (picked.length < target) {
      if (!picked.length) picked = [Math.min(denseStep, total / 2)];
      for (let k = 1; k <= target && picked.length < target; k += 1) {
        const t = Math.min(total - 0.4, (total * k) / target);
        if (picked.every((x) => Math.abs(x - t) >= gap * 0.55)) picked.push(t);
      }
    }
    console.debug(`[vns] 变化点 ${changed.length} 个（阈值 ${thresh.toFixed(2)}，q90 ${q90.toFixed(2)}），取 ${picked.length} 帧`);
    return picked.sort((a, b) => a - b).slice(0, cap);
  },

  /** 按指定时刻抽帧（变化点抽帧的第二趟：只解这些时刻，不再扫全片） */
  async extractFramesAtTimes(src, times, opts) {
    opts = opts || {};
    const list = (times || []).filter((t) => Number.isFinite(Number(t)) && Number(t) >= 0);
    if (!list.length) return [];
    const crop = Math.max(0, Math.min(0.5, Number(opts.cropBottom) || 0));
    const vfW = Math.max(480, Math.min(1920, parseInt(opts.width, 10) || 1280));
    const vf = crop > 0
      ? `crop=iw:ih*${(1 - crop).toFixed(3)}:0:ih*${crop.toFixed(3)},scale=${vfW}:-2`
      : `scale=${vfW}:-2`;
    const tmpRoot = nodePath.join(nodeOs.tmpdir(), `vns-frames-at-${Date.now()}`);
    nodeFs.mkdirSync(tmpRoot, { recursive: true });
    const frames = [];
    try {
      for (const t of list) {
        // 文件名 f-<秒*10>.png：本地 OCR 从文件名反推时间（见 asr_bridge.ocr_dir）
        const png = nodePath.join(tmpRoot, `f-${Math.round(Number(t) * 10)}.png`);
        try {
          await runProcess("ffmpeg", ["-v", "error", "-ss", Number(t).toFixed(2), "-i", src, "-frames:v", "1",
            "-vf", vf, "-y", png], undefined, 60000);
        } catch (e) { continue; }
        if (!nodeFs.existsSync(png)) continue;
        frames.push(opts.pathsOnly ? { t: Number(t), path: png } : { t: Number(t), b64: nodeFs.readFileSync(png).toString("base64") });
      }
      return frames;
    } finally {
      if (!opts.pathsOnly) {
        try { nodeFs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      }
    }
  },

  /** 画面文字（本地 OCR，0 token）：整幅画面读字，去掉界面噪音与重复行。
   *  调用方负责删传入帧所在的临时目录（pathsOnly 抽帧不会自己删）。 */
  cleanFrameOcrLine(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length < 4) return "";
    // 抖音/播放器界面上的固定字，读出来只会污染笔记
    if (/^(关注|已关注|点赞|评论|分享|收藏|转发|复制链接|抖音号|举报|全屏|倍速|清晰度|自动|弹幕)$/.test(t)) return "";
    if (/^(\d{1,3}(\.\d)?万?|\d+:\d{2}(\/\d+:\d{2})?)$/.test(t)) return "";
    if (!/[\u4e00-\u9fa5A-Za-z0-9]/.test(t)) return "";
    const cjk = (t.match(/[\u4e00-\u9fa5]/g) || []).length;
    const alnum = (t.match(/[A-Za-z0-9]/g) || []).length;
    if (cjk + alnum < 4) return "";
    return t.slice(0, 220);
  },

  dedupeFrameRows(rows) {
    const out = [];
    const norm = (x) => String(x || "").replace(/[\s，。、,.!?！？：:；;"'“”‘’()（）\[\]]/g, "").toLowerCase();
    for (const [t, text] of rows) {
      const line = this.cleanFrameOcrLine(text);
      if (!line) continue;
      const key = norm(line);
      const near = out.some((o) => {
        const k2 = norm(o[1]);
        if (!k2) return false;
        if (k2 === key) return true;
        // 幻灯片常常只多一行字：包含关系也算重复
        return (k2.length > 8 && key.length > 8) && (k2.includes(key) || key.includes(k2));
      });
      if (!near) out.push([t, line]);
    }
    return out;
  },

  /** 用本地 OCR 把抽到的画面读成「时间线文字」，够多就直接成笔记（不花 token） */
  async ocrFrameTimeline(frames, report) {
    const dirs = frames.map((f) => f.path).filter(Boolean);
    if (!dirs.length) return [];
    report({ stage: "本地 OCR 读画面文字", done: 0, total: frames.length });
    const rows = await this.runOcrBatch(dirs.map((f) => f), report);
    report({ stage: "本地 OCR 读画面文字", done: frames.length, total: frames.length });
    return this.dedupeFrameRows(rows.sort((a, b) => a[0] - b[0]));
  },

  async extractFramesBatchLocal(src, total, step, maxFrames, vf, tmpRoot) {
    const fps = (1 / step).toFixed(6);
    const pattern = nodePath.join(tmpRoot, "b-%05d.png");
    const hashFile = nodePath.join(tmpRoot, "h.bin");
    // split 两路：一路缩到目标宽度出 PNG，一路缩到 8×8 灰度写原始字节
    const fc = `[0:v]fps=${fps},split[big][small];[big]${vf}[b];[small]scale=8:8,format=gray[s]`;
    await runProcess("ffmpeg", ["-v", "error", "-i", src, "-filter_complex", fc,
      "-map", "[b]", "-y", pattern, "-map", "[s]", "-f", "rawvideo", hashFile],
      undefined, 10 * 60 * 1000);
    const files = nodeFs.readdirSync(tmpRoot).filter((f) => f.startsWith("b-")).sort();
    if (!files.length) return [];
    let raw = null;
    try { raw = nodeFs.readFileSync(hashFile); } catch (e) { raw = null; }
    if (!raw || raw.length < files.length * 64) return [];
    const frames = [];
    let prevHash = null;
    // 第 0 帧（t=0）跳过：和逐帧版的起点保持一致（从 step 开始取）
    for (let i = 1; i < files.length; i += 1) {
      const hash = frameHash(raw.slice(i * 64, i * 64 + 64));
      if (prevHash && hash.length && frameHashDistance(prevHash, hash) < 8) continue;
      if (hash.length) prevHash = hash;
      const png = nodePath.join(tmpRoot, files[i]);
      if (!nodeFs.existsSync(png)) continue;
      frames.push({ t: i * step, b64: nodeFs.readFileSync(png).toString("base64") });
      if (frames.length >= maxFrames) break;
    }
    return frames;
  },

  /** 视觉模型读一帧：只让它抄画面里真实出现的东西，不让它推测画面外内容 */
  async describeFrame(b64, t, idx, total) {
    const model = this.visualModelName();
    if (!model) throw new Error("先设置视觉模型（设置 → 模型 API → 视觉模型）");
    const ask = `这是视频第 ${idx + 1}/${total} 个关键画面（${fmtTime(t)}）。用两行格式输出：\n`
      + "第一行：一句话标题（这一页在讲什么）\n"
      + "第二行起：把画面里出现的标题/要点/表格文字原样抄下来，一行一条（没有文字就写一句客观描述）。\n"
      + "只写画面里真实出现的内容，不要推测、不要补充背景知识。";
    const text = await chat(this.settings, [{
      role: "user",
      content: [
        { type: "text", text: ask },
        { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } },
      ],
    }], { model, maxTokens: 500, timeoutMs: 90000, temperature: 0.1, tag: "画面笔记" });
    return String(text || "").trim();
  },

  /** 字幕模式：只读画面底部那条字幕，原样抄下来 */
  async readSubtitleFrame(b64, t) {
    const model = this.visualModelName();
    if (!model) throw new Error("先设置视觉模型（设置 → 模型 API → 视觉模型）");
    const text = await chat(this.settings, [{
      role: "user",
      content: [
        { type: "text", text: `这是视频 ${fmtTime(t)} 处的画面（已裁到字幕区）。只做一件事：把画面里的字幕文字原样抄下来，一行一条；`
          + "没有字幕就只输出一个减号 -。不要描述画面、不要翻译、不要补字。" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } },
      ],
    }], { model, maxTokens: 200, timeoutMs: 60000, temperature: 0, tag: "字幕转写" });
    return String(text || "").trim();
  },

  /**
   * 字幕转写（方案 2）：画面里烧着字幕的视频，逐秒取底部字幕区 → 视觉模型抄字 →
   * 去掉重复行 → 得到带时间戳的「伪逐字稿」，之后走的就是现有笔记管线。
   */
  async generateSubtitleNote(link, opts) {
    opts = opts || {};
    if (!link) throw new Error("先加载一个视频");
    if (!this.hasLlm()) throw new Error("先配好模型（magpie 路由或 API Key）");
    const src = await this.visualMediaSource(link);
    if (!src) throw new Error("拿不到视频源：先用播放器打开它，或改成「本地文件」");
    const dur = Number(link.duration) || await this.probeMediaDuration(src);
    if (!dur) throw new Error("拿不到时长，字幕转写需要时长才能按时抽帧");
    const wantStep = Math.max(0.6, Math.min(4, Number(opts.step) || Number(this.settings.visualSubtitleStep) || 1.2));
    // 抽帧硬上限 240（extractKeyFrames 里那一层）。按原步长算，20 分钟的视频只能覆盖前 4.8 分钟，
    // 后半段字幕直接丢——所以这里先把步长拉到能盖住整段，再按实际步长抽。
    const maxFrames = Math.max(10, Math.min(120, Math.ceil(dur / wantStep)));
    const stepSec = Math.max(wantStep, dur / maxFrames);
    const report = this.progressReporter(opts);

    // ① 先试本地 OCR：0 token、不联网，装得上就不必用视觉模型
    let rows = [];
    const frameOpts = { step: stepSec, maxFrames, cropBottom: 0.24, width: 1280 };
    if (this.settings.localOcr !== false && await this.localOcrReady()) {
      report({ stage: "本地 OCR 抄字幕", done: 0, total: 0 });
      new Notice(`正在抽字幕帧并本地 OCR（每 ${stepSec.toFixed(1)}s 一帧）…`, 5000);
      try {
        rows = dedupeSubtitleRows(await this.ocrSubtitleFrames(src, dur, frameOpts, report));
        console.debug(`[vns] 本地 OCR 抄到 ${rows.length} 行`);
      } catch (e) {
        console.debug("[vns] 本地 OCR 失败，改走视觉模型", (e && e.message) || e);
        rows = [];
      }
    }

    // ② 本地 OCR 不可用 / 抄不到东西 → 视觉模型
    if (rows.length < 3) {
      const vHint = this.visionModelHint();
      if (vHint) throw new Error(vHint);
      // 本地 OCR 没抄到时才动用视觉模型：这是全插件最贵的一条路（每帧一图），先报用量再跑
      const plan = this.visualCostEstimate(maxFrames, 1280);
      const decision = await this.confirmVisualBudget(plan, opts);
      if (!decision.go) throw new Error("已取消（字幕转写没有跑，不产生费用）");
      report({ stage: "抽字幕帧", done: 0, total: 0 });
      new Notice(`正在抽字幕帧（每 ${stepSec.toFixed(1)}s 一帧，约 ${maxFrames} 帧）…`, 5000);
      // 抽帧时就按「亮字掩码」去掉同一句字幕的重复帧，只把字幕变了的帧交给视觉模型
      const frames = await this.extractKeyFrames(src, dur, frameOpts);
      if (!frames.length) throw new Error("没抽到画面：视频源打不开，或这个编码不支持");
      new Notice(`字幕条 ${frames.length} 帧（已去掉重复画面），开始抄字…`, 5000);
      let done = 0;
      const tasks = frames.map((fr, i) => async () => {
        let line = "";
        try { line = cleanSubtitleLine(await this.readSubtitleFrame(fr.b64, fr.t)); } catch (e) { line = ""; }
        done += 1;
        report({ stage: "抄字幕", done, total: frames.length });
        return { t: fr.t, line, i };
      });
      const got = await mapLimit(tasks, 2, (fn) => fn());
      rows = dedupeSubtitleRows(got.sort((a, b) => a.t - b.t).map((x) => [x.t, x.line]));
      if (!rows.length) throw new Error("画面里没读到可用字幕（本地 OCR 与视觉模型都没读到）");
    }
    if (rows.length < 3) throw new Error(`画面里只读到 ${rows.length} 行字幕，够不成一篇笔记`);
    const transcript = rows;
    const meta = {
      title: this.visualNoteTitle(link, rows.map((r) => ({ t: r[0], text: r[1] }))),
      author: link.author || "",
      description: link.description || "",
    };
    const bodyText = transcript.map((x) => `[${fmtTime(x[0])}] ${x[1]}`).join("\n");
    let summary = "";
    try {
      report({ stage: "写成笔记", done: 0, total: 0 });
      summary = await this.summarize({ title: meta.title, author: meta.author }, bodyText, { withTimestamps: true, onProgress: report });
    } catch (e) {
      summary = `> 字幕笔记合成失败：${(e && e.message) || e}`;
    }
    const md = this.buildNote(link, meta, { summary, transcript });
    const targetDir = normalizePath(
      String((opts && opts.folder) || this.settings.inboxFolder || "").replace(/^\/+|\/+$/g, "") || "Clippings"
    );
    await ensureFolder(this.app, targetDir);
    const path = uniquePath(this.app, targetDir, slug(meta.title));
    const file = await this.app.vault.create(path, md);
    this.rememberNote(link.url, path);
    await this.savePanelData(link, { title: meta.title, overview: splitSummary(summary).overview, transcript, source: "字幕识别" });
    if (opts.player instanceof VideoPlayerView) {
      opts.player.notePath = path;
      opts.player.loadSummaryPanel().catch(() => {});
    }
    new Notice(`已生成字幕笔记：${path}（${transcript.length} 句）`, 6000);
    return file;
  },

  /** 用本地 OCR 读到的画面文字直接成笔记（0 token 路径） */
  async finishFrameTextNote(link, opts, rows, width) {
    opts = opts || {};
    const report = this.progressReporter(opts);
    const transcript = rows.map(([t, text]) => [Number(t), String(text)]);
    const material = transcript.map((r) => `[${fmtTime(r[0])}] ${r[1]}`).join("\n");
    let summary = "";
    try {
      report({ stage: "写成笔记", done: 0, total: 0 });
      summary = await this.summarize({ title: link.title || "视频", author: link.author || "" }, material, { withTimestamps: true, onProgress: report });
    } catch (e) {
      summary = `> 画面文字合成失败：${(e && e.message) || e}`;
    }
    const meta = {
      title: this.visualNoteTitle(link, transcript.map((r) => ({ t: r[0], text: r[1] }))),
      author: link.author || "",
      description: link.description || "",
    };
    const md = this.buildNote(link, meta, { summary, transcript });
    const targetDir = normalizePath(
      String((opts && opts.folder) || this.settings.inboxFolder || "").replace(/^\/+|\/+$/g, "") || "Clippings"
    );
    await ensureFolder(this.app, targetDir);
    const path = uniquePath(this.app, targetDir, slug(meta.title));
    const file = await this.app.vault.create(path, md);
    this.rememberNote(link.url, path);
    await this.savePanelData(link, { title: meta.title, overview: splitSummary(summary).overview, transcript, source: "画面文字（本地OCR）" });
    if (opts.player instanceof VideoPlayerView) {
      opts.player.notePath = path;
      opts.player.loadSummaryPanel().catch(() => {});
    }
    new Notice(`已生成画面文字笔记：${path}（${transcript.length} 段，未花 token）`, 7000);
    return file;
  },

  /** 画面笔记的标题：链接标题是 URL 时，用第一页画面的标题行兜底 */
  visualNoteTitle(link, rows) {
    const raw = String((link && link.title) || "").trim();
    if (raw && !/^https?:/i.test(raw)) return raw;
    const first = (rows || [])
      .map((r) => String((r && r.text) || "").split(/\r?\n/)[0].trim())
      .find((x) => x.length > 2) || "";
    const head = first.split(/[—–:|：]/)[0].trim();
    if (head) return head.slice(0, 40);
    const desc = douyinTitleFromDesc((link && link.description) || "");
    return desc || `画面笔记 ${new Date().toISOString().slice(0, 10)}`;
  },

  /**
   * 画面笔记：抽关键帧 → 视觉模型逐页读 → 合成笔记。
   * 入口是命令面板的「用画面生成笔记」；播放器打开着的视频优先用它自己的源。
   */
  async generateVisualNote(link, opts) {
    opts = opts || {};
    if (!link) throw new Error("先加载一个视频");
    const src = await this.visualMediaSource(link);
    if (!src) throw new Error("拿不到视频源：先用播放器打开它，或改成「本地文件」");
    const dur = Number(link.duration) || await this.probeMediaDuration(src);
    // ② 图片 token 跟分辨率走：默认 960 宽（比 1280 约省 40%）；字小的页面用 opts.width 传 1280
    const width = Math.max(480, Math.min(1920, Number(opts.width) || Number(this.settings.visualFrameWidth) || 960));
    const report0 = this.progressReporter(opts);

    // ① 先用本地 OCR 读画面文字（0 token）：PPT / 代码 / 截图 / 带字画面够用就不必请视觉模型
    if (this.settings.visualOcrFirst !== false && this.settings.localOcr !== false) {
      try {
        if (await this.localOcrReady()) {
          const frames0 = await this.sceneChangeTimes(src, dur, Math.max(6, Math.min(60, Number(this.settings.visualOcrFrames) || 24)));
          const probe = frames0.length
            ? await this.extractFramesAtTimes(src, frames0, { width: 1280, pathsOnly: true })
            : [];
          if (probe.length) {
            new Notice(`先用本地 OCR 读 ${probe.length} 帧画面文字（不花 token）…`, 5000);
            let rows0 = [];
            try {
              rows0 = await this.ocrFrameTimeline(probe, report0);
            } finally {
              try { nodeFs.rmSync(nodePath.dirname(probe[0].path), { recursive: true, force: true }); } catch (e) { /* ignore */ }
            }
            const chars = rows0.reduce((n, r) => n + String(r[1] || "").length, 0);
            // 行数少或总字数少，说明画面里没多少字（人像/风景），交给视觉模型
            if (rows0.length >= 3 && chars >= 120) {
              return await this.finishFrameTextNote(link, opts, rows0, width);
            }
            console.debug(`[vns] 画面文字只读到 ${rows0.length} 行 / ${chars} 字，改走视觉模型`);
          }
        }
      } catch (e) {
        console.debug("[vns] 本地 OCR 读画面失败，改走视觉模型", (e && e.message) || e);
      }
    }
    // 走到这里说明画面文字不够用，只能请视觉模型。
    // 视觉模型是付费项：开关没打开就明确告诉用户「在哪开、要花多少」，不要默默就花钱
    if (this.settings.visualNoteEnabled !== true) {
      throw new Error("视觉模型读画面未启用（也会产生费用），所以没有继续。"
        + "需要的话去 设置 → 画面笔记 → 打开「启用视觉模型读画面」；"
        + "只想读画面上的字，用本地 OCR 那条路（免费）。");
    }
    const vHint = this.visionModelHint();
    if (vHint) throw new Error(vHint);
    if (!this.hasLlm()) throw new Error("先配好模型（magpie 路由或 API Key）");
    // 帧数按片长自适应（1.8.11）：3 分钟内 18 帧、10 分钟 30、30 分钟 45、更长 60，仍受设置上限约束
    const cap = Math.max(3, Math.min(120, Number(this.settings.visualMaxFrames) || 60));
    const budget = Math.max(3, Math.min(cap, Number(opts.maxFrames) || this.visualFrameBudget(dur)));
    const plan = this.visualCostEstimate(budget, width);
    const decision = await this.confirmVisualBudget(plan, opts);
    if (!decision.go) throw new Error("已取消（画面笔记没有跑，不产生费用）");
    const limit = Math.max(3, Math.min(cap, Number(decision.frames) || budget));
    const report = this.progressReporter(opts);
    report({ stage: "抽关键帧", done: 0, total: 0 });
    const est = this.visualCostEstimate(limit, width);
    new Notice(`正在抽关键帧（${limit} 帧，${width} 宽，预计约 ${est.total.toLocaleString()} token）…`, 5000);
    // 变化点抽帧（1.8.12）：同样 30 帧，优先取「画面真的变了」的时刻，覆盖比均匀采样全
    const times = await this.sceneChangeTimes(src, dur, limit);
    const frames = times.length
      ? await this.extractFramesAtTimes(src, times, { width })
      : await this.extractKeyFrames(src, dur, { maxFrames: limit, width });
    if (!frames.length) throw new Error("没抽到画面：视频源打不开，或这个编码不支持");

    // 截图落库并在笔记里引用；最多放 N 张，避免笔记变成图库
    const imgLimit = Math.max(0, Math.min(24, Number(this.settings.visualNoteImages) || 12));
    const picks = new Set();
    if (imgLimit > 0 && frames.length) {
      for (let k = 0; k < Math.min(imgLimit, frames.length); k += 1) {
        picks.add(imgLimit === 1 ? 0 : Math.round((k * (frames.length - 1)) / (Math.min(imgLimit, frames.length) - 1)));
      }
    }

    const rows = new Array(frames.length);
    let done = 0;
    await mapLimit(frames, 2, async (fr, i) => {
      let text = "";
      try {
        text = await this.describeFrame(fr.b64, fr.t, i, frames.length);
      } catch (e) {
        text = `（第 ${i + 1} 页读取失败：${(e && e.message) || e}）`;
      }
      // 只有要落库的那几张才留 base64，其余读完就丢（240 帧全留约 12–30 MB）
      rows[i] = { t: fr.t, text, b64: picks.has(i) ? fr.b64 : "" };
      frames[i] = null;
      done += 1;
      report({ stage: "读画面", done, total: frames.length });
    });

    let savedImgs = 0;
    let imgErr = "";
    for (const i of picks) {
      try {
        rows[i].img = await this.saveFrameImage(link, rows[i].t, `data:image/png;base64,${rows[i].b64}`);
        rows[i].b64 = "";
        savedImgs += 1;
      } catch (e) {
        if (!imgErr) imgErr = (e && e.message) || String(e);   // 图存不下不影响正文，但要说清为什么
      }
    }
    if (picks.size && !savedImgs) {
      // 一张都没存下：把 saveFrameImage 里顺手建出来的空 _frames 删掉，别在库里留个没用过的目录
      try {
        const adapter = this.app.vault.adapter;
        const dir = normalizePath(`${String(this.settings.inboxFolder || "").replace(/^\/+|\/+$/g, "") || "Clippings"}/_frames`);
        const listed = await adapter.list(dir);
        if (!(listed.files || []).length && !(listed.folders || []).length) await adapter.rmdir(dir, false);
      } catch (e) { /* 删不掉就算了，不影响笔记 */ }
      new Notice(`截图没能存进库里（${imgErr || "未知原因"}），这篇笔记里只有文字`, 8000);
    }

    const material = rows.map((r) => `[${fmtTime(r.t)}] ${String(r.text).replace(/\r?\n/g, " / ")}`).join("\n");
    let summary = "";
    try {
      report({ stage: "写成笔记", done: 0, total: 0 });
      summary = await this.summarize({ title: link.title || "视频", author: link.author || "" }, material, { withTimestamps: true, onProgress: report });
    } catch (e) {
      summary = `> 画面笔记合成失败：${(e && e.message) || e}`;
    }
    const meta = {
      title: this.visualNoteTitle(link, rows),
      author: link.author || "",
      description: link.description || "",
    };
    const md = this.buildNote(link, meta, {
      summary,
      frames: rows.map((r) => ({ t: r.t, brief: String(r.text || "").split(/\r?\n/)[0], img: r.img })),
    });
    const targetDir = normalizePath(
      String((opts && opts.folder) || this.settings.inboxFolder || "").replace(/^\/+|\/+$/g, "") || "Clippings"
    );
    await ensureFolder(this.app, targetDir);
    const path = uniquePath(this.app, targetDir, slug(meta.title));
    const file = await this.app.vault.create(path, md);
    this.rememberNote(link.url, path);
    await this.savePanelData(link, { title: meta.title, overview: splitSummary(summary).overview, transcript: [], source: "画面识别" });
    if (opts.player instanceof VideoPlayerView) {
      opts.player.notePath = path;
      opts.player.loadSummaryPanel().catch(() => {});
    }
    new Notice(`已生成画面笔记：${path}`, 6000);
    return file;
  }
  };
};
