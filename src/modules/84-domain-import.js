/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型）：收藏导入与笔记构建。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsImportDomain = {
  // ── buildFavNote ──
  buildFavNote(item, extra) {
    const url = `https://www.douyin.com/video/${item.id}`;
    const fm = ["---",
      `douyin_id: "${item.id}"`,
      `source: "${url}"`,
      `author: ${fmValue(item.author || "")}`];
    // 标签只取模型「## 标签」小节（AI 分析生成）；视频文案自带的 #话题 不再当成笔记标签
    const tags = [];
    if (this.settings.autoTags !== false) {
      for (const one of normalizeTags(this._tagSection(extra && extra.summary), 6)) if (!tags.includes(one)) tags.push(one);
    }
    if (tags.length) {
      fm.push("tags:");
      for (const t of tags) fm.push(`  - ${t}`);
    }
    this._appendExtraFrontmatter(fm);
    fm.push("---", "");

    // 正文不再写「# 标题」：文件名/属性里已经有标题，重复一行既冗余，
    // 在阅读视图里点那行还会把整篇折起来（用户反馈不需要）。
    const body = [];
    // 链接已放进属性区 source，正文不再重复；视频不再保存截图，图文帖保留原图
    if (item.type === "image" && item.imgs && item.imgs.length) {
      body.push(...item.imgs.slice(0, 9).map((u) => `![](${u})`), "");
    }

    // 深度笔记按 要点 → 关键概念 → 金句 排列，缺哪节就跳过
    // 概要不写进正文：它只进 .vns/panels 面板数据，在播放器下方显示
    const sec = splitSections(extra.summary || "");
    const sp = splitSummary(extra.summary || "");
    const outline = sec.get("章节", "大纲");
    const hasSummary = Boolean(sp.overview || sp.points || outline);
    // 时间戳只放播放器面板（固定行为，正文只留提炼文字）
    const fmtPts = (t) => this.plainPoints(t);
    if (outline) body.push("## 章节", "", fmtPts(outline), "");
    if (sp.points) body.push("## 要点", "", fmtPts(sp.points), "");
    const concept = sec.get("概念", "关键概念", "概念/术语");
    if (concept) body.push("## 关键概念", "", concept.trim(), "");
    const quote = sec.get("金句");
    if (quote) body.push("## 金句", "", quote.trim(), "");
    // 视频文案保留，但把 #话题 转义，避免 Obsidian 把原文案里的 #标签 当成笔记标签
    if (item.desc) body.push("## 文案", "", String(item.desc).trim().slice(0, 4000).replace(/#/g, "\\#"), "");

    if (extra.transcript && extra.transcript.length && this.settings.noteBodyTranscript === true) {
      // 没有概要/要点时不折叠，保证正文能看出讲了什么
      body.push(`> [!quote]${hasSummary ? "-" : ""} 视频逐字稿（${extra.transcript.length} 段，点击时间戳在播放器里定位）`);
      for (const [t, s2] of extra.transcript) {
        body.push(`> - [${fmtTime(t)}](obsidian://vns?u=${encodeURIComponent(url)}&t=${Math.floor(t)}) ${s2}`);
      }
      body.push("");
    }
    // 只有文案、没有分析：说清为什么，别让笔记看起来像「生成成功但内容空」
    if (item.type === "video" && !hasSummary && !(extra.transcript && extra.transcript.length)) {
      const why = String(this.settings.lastAsrError || "").slice(0, 200);
      body.push(
        `> [!warning] 这篇只有文案：平台没有字幕，本地转录这次也没拿到可用内容${why ? `（${why}）` : ""}。`,
        "> 重新播放一次这个视频再生成，或在「设置 → 转录与环境」里检查转录环境。",
        "",
      );
    } else if (item.type === "video" && extra.asrTried && !(extra.transcript && extra.transcript.length)) {
      // 有 AI 概要但转录失败时，原来笔记看起来一切正常、其实逐字稿是空的：明确告诉用户
      const why = String(extra.asrError || this.settings.lastAsrError || "").slice(0, 200);
      body.push(
        `> [!warning] 这次没有拿到逐字稿：本地转录未成功${why ? `（${why}）` : ""}。`,
        "> 播放器面板里的时间戳/逐字稿会是空的；在「设置 → 转录与环境」检查后，用「重新生成」再试。",
        "",
      );
    }
    // 收藏笔记也包自动区段：重新生成时只替换这段，手写内容不动
    return fm.join("\n") + wrapAutoBlock(body.join("\n")) + "\n";
  },

  // ── _appendExtraFrontmatter ──
  _appendExtraFrontmatter(fm) {
    if (!Array.isArray(fm)) return;
    const extra = parseExtraFrontmatter(this.settings && this.settings.extraFrontmatter);
    if (!extra.length) return;
    const existing = new Set();
    for (const line of fm) {
      const m = /^([^\s:#][^:]*):/.exec(String(line || ""));
      if (m) existing.add(m[1].trim());
    }
    for (const [k, v] of extra) {
      if (existing.has(k)) continue;
      fm.push(v === "" ? `${k}:` : `${k}: ${v}`);
    }
  },

  // ── plainPoints ──
  plainPoints(text) {
    const clean = (s) => String(s || "").replace(/^[-*+]\s+/, "").trim();
    return String(text || "").split("\n").map((line) => {
      const m = line.match(/^\s*[-*+]\s*\[(\d{1,2}(?::\d{2}){1,2})\](?:\([^)]*\))?\s*(.*)$/);
      if (m) { const r = clean(m[2]); return r ? "- " + r : ""; }
      const m2 = line.match(/^\s*[-*+]\s*(\d{1,2}(?::\d{2}){1,2})\s*[｜|·—]?\s*(.*)$/);
      if (m2) { const r = clean(m2[2]); return r ? "- " + r : ""; }
      const m3 = line.match(/^\s*\[(\d{1,2}(?::\d{2}){1,2})\](?:\([^)]*\))?\s*(.*)$/);
      if (m3) { const r = clean(m3[2]); return r ? "- " + r : ""; }
      return line;
    }).join("\n");
  },

  // ── favCategoryDir ──
  favCategoryDir(raw) {
    let s = String(raw || "").replace(/[\u0000-\u001f]/g, "").trim();
    // 路径分隔符与 Obsidian/Windows 不允许的字符一律换成短横线
    s = s.replace(/[\\/:*?"<>|#^\[\]]/g, "-");
    s = s.replace(/\s+/g, " ").replace(/-{2,}/g, "-").replace(/^[.\s-]+|[.\s-]+$/g, "").trim();
    if (!s) s = "未分类";
    if (s.length > 60) s = s.slice(0, 60).trim().replace(/[.\s-]+$/g, "") || "未分类";
    return s;
  },

  // ── materialBudget ──
  materialBudget() {
    const n = Number(this.settings.materialBudget);
    if (!Number.isFinite(n) || n <= 0) return 26000;
    return Math.max(4000, Math.min(200000, Math.round(n)));
  },

  // ── favNoteDir ──
  favNoteDir(catName) {
    const raw = String(catName || "").replace(/[\u0000-\u001f]/g, "").trim();
    const isDefault = !raw || /^(未分类|默认收藏夹|全部收藏|默认|收藏夹|全部)$/.test(raw);
    // 默认/未分类收藏直接落「内容主目录」；用户指定了其它收件箱目录时不再在根目录造 Clippings
    const root = this.videoNoteFolder();
    if (isDefault) return root;
    const cat = this.favCategoryDir(raw);
    // 自定义了内容主目录时，命名收藏夹也收进该目录下（默认 Clippings 保持旧的根目录同名文件夹规则）
    return root !== "Clippings" ? normalizePath(`${root}/${cat}`) : cat;
  },

  // ── favFolderMapPath ──
  favFolderMapPath() { return ".vns/fav-folder-map.json"; },

  // ── loadFavFolderMap ──
  async loadFavFolderMap() {
    if (this._favFolderMap) return this._favFolderMap;
    const map = {};
    try {
      const adapter = this.app.vault.adapter;
      if (await adapter.exists(this.favFolderMapPath())) {
        const j = JSON.parse(await adapter.read(this.favFolderMapPath()));
        // v2 = 由收藏夹接口直接建的全量归属表；更早版本是点页面猜的，数据不可信，直接丢弃
        if (j && j.v === 2 && j.map && typeof j.map === "object") Object.assign(map, j.map);
        else if (j && j.map) console.debug("[vns] 旧版收藏夹归属缓存已忽略（不可信），将用接口重建");
      }
    } catch (e) { console.debug("[vns] 收藏夹归属缓存读取失败", e.message); }
    this._favFolderMap = map;
    return map;
  },

  // ── saveFavFolderMap ──
  async saveFavFolderMap() {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      const map = this._favFolderMap || {};
      await adapter.write(this.favFolderMapPath(), JSON.stringify({ v: 2, at: Date.now(), map }));
    } catch (e) { console.debug("[vns] 收藏夹归属缓存写入失败", e.message); }
  },

  // ── resolveFavFolder ──
  async resolveFavFolder(item, opts) {
    opts = opts || {};
    const id = String((item && item.id) || "");
    if (!id) return "";
    const explicit = opts.subFolder || item.folderName || item.collectionName || item.collectFolderName || "";
    if (explicit) return explicit;
    const map = await this.loadFavFolderMap();
    if (map[id]) return map[id];
    if (this.settings.favGuessFolder === false) return "";
    // 之前同步过某个收藏夹的话，缓存里已经有归属
    const cache = this._favCache || {};
    const folders = Array.isArray(cache.folders) ? cache.folders : [];
    for (const key of Object.keys(cache.bySource || {})) {
      if (!key) continue;
      const rows = ((cache.bySource[key] || {}).items) || [];
      if (!rows.some((r) => String(r.id) === id)) continue;
      const f = folders.find((x) => String(x.id) === String(key));
      const name = (f && f.name) || "";
      if (name) { map[id] = name; await this.saveFavFolderMap(); return name; }
    }
    // 走收藏夹接口建全量归属表（缓存在 .vns/fav-folder-map.json）
    try {
      const { fwv } = this.getFavWebviews();
      const ok = await this.waitDouyinPage(fwv, 20000).catch(() => false);
      if (!ok) return "";
      const got = await this.mapFavFolders(fwv, [id]);
      const name = (got && got.map && got.map[id]) || "";
      if (name) return name;
      return "";
    } catch (e) {
      console.debug("[vns] 收藏夹归属识别失败", e.message);
      return "";
    }
  },

  // ── importFavItem ──
  async importFavItem(item, mode, opts) {
    opts = opts || {};
    // 按抖音收藏夹分类落盘：有名字的夹 → 同名目录；默认收藏夹/未分类 → 收件夹（默认 Clippings）
    // 「全部收藏」里选中的视频本身不带分类，尽量反查它属于哪个收藏夹（有缓存；查不到就归「未分类」）
    let catName = opts.subFolder || item.folderName || item.collectionName || item.collectFolderName || "";
    if (!catName) {
      try { catName = await this.resolveFavFolder(item, opts); } catch (e) { console.debug("[vns] 收藏夹归属识别失败", e.message); }
    }
    const folder = this.favNoteDir(catName);
    const title = this.favTitle(item);
    const url = `https://www.douyin.com/video/${item.id}`;
    await ensureFolder(this.app, folder);

    let transcript = [];
    // 抖音没有字幕轨，时间戳只能来自本地转录：重模式走 opts.transcribe，轻模式按设置默认也转录
    // 超过 30 分钟的视频不自动转录（Whisper 太慢），可改用重模式手动触发
    const maxMin = Number(this.settings.favAsrMaxMin) > 0 ? Number(this.settings.favAsrMaxMin) : 30;
    const durOk = !item.dur || Number(item.dur) <= maxMin * 60;
    const cloudAsrOn = cloudAsrConfig(this.settings).engine === "cloud";
    const wantAsr =
      item.type === "video" &&
      durOk &&
      (cloudAsrOn || this.settings.asrEnabled) &&
      (mode === "heavy" ? opts.transcribe !== false : true);
    if (wantAsr && mode !== "heavy") vnsNotice(cloudAsrOn ? "正在用云端识别转录音频，用于生成带时间戳的要点…" : "正在本地转录音频，用于生成带时间戳的要点…");
    if (wantAsr) {
      // 不落盘：把直链交给 asr_bridge，由它自己下载到临时目录再转录
      const tryAsr = (mediaUrl) => this.localTranscript({ kind: "douyin", id: item.id, url, mediaUrl: mediaUrl || "", duration: item.dur });
      transcript = await tryAsr(item.play);
      let bad = transcriptLooksBad(transcript, item.dur);
      if (!transcript.length || bad) {
        const why = String(this.settings.lastAsrError || "") + (bad ? " 转录结果异常（占位片/广告音轨）" : "");
        const retryable = bad || /does not contain any stream|没有音轨|Invalid argument|占位|下载的文件太小|403|404|Forbidden|timed out|转录结果异常/i.test(why);
        if (retryable) {
          try {
            const fresh = await this.resolveDouyinPlay(item.id);
            const cands = ((fresh && fresh.urls) || []).filter((u) => isRealPlayUrl(u) && u !== item.play).slice(0, 3);
            if (cands.length) vnsNotice(`这条视频的直链像占位片/已过期，重新解析后再试（${cands.length} 条候选）…`, 5000);
            for (const u of cands) {
              transcript = await tryAsr(u);
              bad = transcriptLooksBad(transcript, item.dur);
              if (transcript.length && !bad) break;
            }
          } catch (e) {
            console.debug("[vns] 直链重解析失败", e && e.message);
          }
        }
      }
      if (!transcript.length || bad) {
        // 坏结果不要写进面板（时间戳会全错），也不要进笔记
        if (bad) {
          const chars = transcript.reduce((n, r) => n + String(r[1] || "").length, 0);
          this.settings.lastAsrError = `转录结果异常（${transcript.length} 段 / 共 ${chars} 字），多半拿到的是占位片或广告音轨`;
        }
        transcript = [];
        await this.writeFavFolderProbe({
          tag: "asr-empty", at: new Date().toISOString(), id: String(item.id || ""),
          dur: item.dur || 0, play: String(item.play || "").slice(0, 60),
          err: String(this.settings.lastAsrError || "").slice(0, 300),
        }).catch(() => {});
      }
    }

    // P1：术语表纠错（纯本地替换，不花 token；术语表为空时什么都不做）
    if (transcript.length && this.settings.termFix !== false && this.settings.asrGlossary) {
      try { transcript = correctTranscriptTerms(transcript, this.settings.asrGlossary); } catch (e) { console.debug("[vns] 术语纠错失败", e && e.message); }
    }

    // 单条生成：转录没拿到东西就改读画面文字（本地 OCR）。
    // 批量默认不走这条（每条多探一次音轨、多抽几十帧，会明显变慢）
    if (!transcript.length && opts.smart === true
      && this.settings.localOcr !== false && await this.localOcrReady().catch(() => false)) {
      try {
        const favLink = { kind: "douyin", id: item.id, url, duration: item.dur || 0, mediaUrl: item.play || "" };
        return await this.generateVisualNote(favLink, { folder, force: !!(opts && opts.force) });
      } catch (e) {
        console.debug("[vns] 收藏·读画面文字兜底失败", (e && e.message) || e);
      }
    }

    let summary = "";
    // 带时间标记交给模型，要点里才能给出真实时间戳
    const bodyText = transcript.length
      ? transcript.map((x) => `[${fmtTime(x[0])}] ${x[1]}`).join("\n")
      : String(item.desc || "");
    if (opts.summarize && this.hasLlm() && bodyText.trim().length > 40) {
      try {
        summary = await this.summarize({ title, author: item.author }, bodyText, { withTimestamps: transcript.length > 0 });
      } catch (e) { console.debug("[vns] 收藏摘要失败", e.message); }
    }

    const md = this.buildFavNote(item, {
      title, transcript, summary,
      asrTried: wantAsr,
      asrError: this.settings.lastAsrError || "",
    });
    // 走统一写入口：同一视频已有笔记就复用（force 时原地更新自动区段），不再每次 uniquePath 出新文件
    const written = await this.writeAutoNote(
      { kind: "douyin", id: item.id, url },
      { title },
      md,
      { folder, dedupe: true, force: !!(opts && opts.force) },
    );
    const path = written.path;
    // 概要 + 时间戳存到隐藏目录 .vns/panels：播放器下方的面板直接读这份，抖音笔记也能显示时间戳
    try {
      const sp = splitSummary(summary);
      const pts = this.parseFavPoints(sp.points);
      const rows = transcript.length ? transcript : pts;
      // 有逐字稿时要点那几条时间戳才当「章节」大纲；没有逐字稿时它已经是「时间戳」了，再放一遍是重复
      const outlineRows = transcript.length ? pts : [];
      const data = { title, overview: sp.overview || "", outline: outlineRows, transcript: rows };
      await this.savePanelData({ id: item.id, url }, data);
      // 从笔记里的链接打开播放器时 panelKey 可能落到 URL 上，两个 key 都写一份更稳
      if (this.panelKey({ id: item.id }) !== this.panelKey({ url })) await this.savePanelData({ url }, data);
    } catch (e) { console.debug("[vns] 面板数据保存失败", e.message); }
    return path;
  },

  // ── parseFavPoints ──
  parseFavPoints(text) {
    const rows = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const m = line.match(/^\s*[-*+]\s*\[?(\d{1,2}(?::\d{2}){1,2})\]?\s*(.*)$/);
      if (!m) continue;
      const p = m[1].split(":").map((x) => parseInt(x, 10));
      if (p.some((x) => !Number.isFinite(x))) continue;
      const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
      const txt = m[2].replace(/^\([^)]*\)\s*/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*/g, "").trim();
      if (txt) rows.push([sec, txt]);
    }
    return rows;
  },
};
