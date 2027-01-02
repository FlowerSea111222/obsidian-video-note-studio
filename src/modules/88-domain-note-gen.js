/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：取字幕 / 总结 / 翻译 / 导入 / 生成笔记 / 分身与识图。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsNoteGenDomain = {
  /**
   * 通过 playurl API 解析 B站 视频直链。
   * 优先 DASH（画质最高，音视频分离），拿不到时退回 durl 单文件 MP4。
   * 分集：cid 必须按 link.page 从 pagelist 取，不能再用 view 接口的 data.cid（那永远是第 1 集）。
   */
  async resolveBiliStream(link, preferQn) {
    const page = Math.max(1, Math.floor(Number(link && link.page) || 1));
    let cid = link.cid || "";
    if (!cid) {
      if (page > 1) {
        const pages = await this.biliPageList(link);
        const hit = pages.find((p) => p.page === page);
        if (hit) { cid = hit.cid; link.partTitle = hit.part || link.partTitle || ""; }
      }
      if (!cid) {
        if (page > 1) throw new Error(`拿不到第 ${page} 集的 cid（分集列表没取到，稍后重试或换「B站原页」）`);
        const j = await this.requestJson(`https://api.bilibili.com/x/web-interface/view?${biliIdQuery(link.id)}`, this.biliHeaders());
        cid = j && j.data ? j.data.cid : null;
      }
    }
    if (!cid) throw new Error("拿不到 cid，无法解析直链");
    link.cid = cid;
    link.page = page;

    const qn = preferQn || 80;
    const buildUrl = (fnval, useQn) =>
      `https://api.bilibili.com/x/player/playurl?${biliIdQuery(link.id)}&cid=${cid}`
      + `${link.page > 1 ? `&page=${link.page}` : ""}`
      + `&qn=${useQn}&fnval=${fnval}&fourk=1&high_quality=1`;

    let dash = null;
    let dashMeta = null;
    try {
      const j = await this.requestJson(buildUrl(4048, qn), this.biliHeaders());
      if (j.code === 0 && j.data && j.data.dash && Array.isArray(j.data.dash.video) && j.data.dash.video.length) {
        dash = j.data.dash;   // video / audio / duration / quality 都在 dash 里
        dashMeta = j.data;    // accept_quality / accept_description 在 data 层
      }
    } catch (e) { console.debug("[vns] DASH 解析失败", e.message); }

    if (dash) {
      // 优先 avc1（兼容性最好，Electron 能直接解），同画质下取码率最高的
      const byQn = new Map();
      for (const v of dash.video) {
        const prev = byQn.get(v.id);
        const isAvc = /^avc1/i.test(v.codecs || "");
        const prevAvc = prev && /^avc1/i.test(prev.codecs || "");
        if (!prev || (isAvc && !prevAvc) || (isAvc === prevAvc && (v.bandwidth || 0) > (prev.bandwidth || 0))) {
          byQn.set(v.id, v);
        }
      }
      // 画质选项：以 accept_quality + accept_description 为准（含当前账号不可用的档位，标灰）
      const available = new Set([...byQn.keys()]);
      const descs = (dashMeta && dashMeta.accept_description) || [];
      const acq = (dashMeta && dashMeta.accept_quality) || [];
      const qualities = acq.map((q, i) => ({
        qn: q,
        label: descs[i] || biliQualityLabel(q),
        available: available.has(q),
      }));
      if (!qualities.length) {
        for (const [q] of byQn) qualities.push({ qn: q, label: biliQualityLabel(q), available: true });
      }
      return {
        mode: "dash", dash, streams: byQn,
        qualities: qualities.sort((a, b) => b.qn - a.qn),
        accept: acq,
        current: dash.quality,
        duration: dash.duration || 0,
        page, pages: Array.isArray(link.pages) && link.pages.length && typeof link.pages[0] === "object" ? link.pages : [],
      };
    }

    const j2 = await this.requestJson(buildUrl(0, qn), this.biliHeaders());
    if (j2.code !== 0 || !j2.data || !j2.data.durl || !j2.data.durl.length) {
      throw new Error(j2.message || "playurl 没有返回可播放流");
    }
    const durl = j2.data.durl;
    return {
      mode: "durl",
      durl,
      qualities: (j2.data.support_formats || []).map((f) => ({ qn: f.quality, label: f.new_description || biliQualityLabel(f.quality) }))
        .sort((a, b) => b.qn - a.qn),
      accept: j2.data.accept_quality || [],
      current: j2.data.quality,
      duration: durl.reduce((s, d) => s + (d.length || 0), 0),
      page, pages: Array.isArray(link.pages) && link.pages.length && typeof link.pages[0] === "object" ? link.pages : [],
    };
  },

  /** 从已解析的 DASH 结果里挑出目标画质的音视频流地址 */
  pickDashStream(stream, wantedQn) {
    const dash = stream.dash || {};
    const streams = stream.streams || new Map();
    const audios = (dash.audio || []).slice().sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
    let video = streams.get(wantedQn);
    if (!video) {
      // 目标画质不可用 → 降级到有流的最低档
      const keys = [...streams.keys()].sort((a, b) => b - a);
      video = keys.length ? streams.get(keys[0]) : null;
    }
    const audio = audios[0];
    return {
      videoUrl: video ? (video.baseUrl || video.base_url) : "",
      audioUrl: audio ? (audio.baseUrl || audio.base_url) : "",
      videoBackups: video?.backupUrl || video?.backup_url || [],
      audioBackups: audio?.backupUrl || audio?.backup_url || [],
      width: video ? video.width : 0,
      height: video ? video.height : 0,
      qn: video ? video.id : 0,
    };
  },

  async fetchTranscript(link) {
    if (!cp || !this.ytDlpCmd()) return [];
    if (!["bilibili", "youtube", "tiktok", "douyin", "direct"].includes(link.kind)) return [];
    const os = nodeOs;
    const pathApi = nodePath;
    const fs = nodeFs;
    const tmp = fs.mkdtempSync(pathApi.join(os.tmpdir(), "vns-"));
    try {
      const args = [
        "--skip-download", "--write-subs", "--write-auto-subs",
        "--sub-langs", this.settings.subsLangs || "zh-Hans,zh,en",
        "--sub-format", "vtt", "--no-playlist", "--no-warnings",
      ];
      if (link.kind === "bilibili" && this.biliCookieHeader()) args.push("--add-header", `Cookie: ${this.biliCookieHeader()}`);
      if (link.kind === "douyin") {
        if (link.mediaUrl) return []; // 抖音没有平台字幕，直链在 localTranscript 里直接转录
        if (this.douyinCookieHeader()) args.push("--add-header", `Cookie: ${this.douyinCookieHeader()}`);
      }
      if (link.kind === "youtube" || link.kind === "tiktok") {
        const ck = await this.webPlatformCookieHeader(link.kind).catch(() => "");
        if (ck) args.push("--add-header", `Cookie: ${ck}`);
      }
      // B 站分集：yt-dlp 靠 URL 上的 p 参数区分集数，链接里没带就补上
      const subTarget = (link.kind === "bilibili" && (Number(link.page) || 1) > 1 && !/[?&]p=/.test(String(link.url)))
        ? `${link.url}${String(link.url).includes("?") ? "&" : "?"}p=${Number(link.page)}`
        : link.url;
      args.push("-o", pathApi.join(tmp, "sub.%(ext)s"), subTarget);
      // 必须给超时：yt-dlp 在网络卡住时会一直挂着，调用方（生成笔记）就会永远等下去
      await runProcess(this.ytDlpCmd(), args, tmp, 90 * 1000);
      const files = fs.readdirSync(tmp).filter((f) => f.endsWith(".vtt"));
      if (!files.length) return [];
      // 按设置里的语言顺序挑：yt-dlp 会下载多份 VTT，readdir 字母序会把 sub.en.vtt 排在 sub.zh-Hans.vtt 前面
      const wantLangs = String(this.settings.subsLangs || "zh-Hans,zh,en")
        .split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
      let pick = "";
      for (const lang of wantLangs) {
        pick = files.find((f) => f.toLowerCase().includes(`.${lang}.`));
        if (pick) break;
      }
      const raw = fs.readFileSync(pathApi.join(tmp, pick || files[0]), "utf8");
      // 平台字幕原文落盘：分集各存一份，播放器可以直接把 vtt 挂成字幕轨
      await this.saveSubtitleVtt(link, raw).catch(() => "");
      return mergeLines(parseVtt(raw));
    } catch (e) {
      console.debug("[vns] 字幕获取失败", e.message);
      return [];
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  },

  /* ---------- 模型能力 ---------- */
  async summarize(meta, text, opts) {
    opts = opts || {};
    const body = String(text || "");
    // ⑤ 摘要缓存：同一份转录 + 同一个模板 + 同一个模型，生成过一次就直接复用，不重跑 map+reduce
    const cacheKey = summaryCacheKey(this.settings, meta, body, opts);
    const cached = this.settings.summaryCache && this.settings.summaryCache[cacheKey];
    if (cached && !opts.noCache) {
      const age = Date.now() - (cached.at || 0);
      if (age < 7 * 24 * 3600 * 1000) return cached.summary;
      delete this.settings.summaryCache[cacheKey];
    }
    if (this.settings.deepNotes !== false && body.trim()) {
      try {
        const out = await this.summarizeDeep(meta, body, opts);
        this.rememberSummary(cacheKey, out);
        return out;
      } catch (e) {
        console.debug("[vns] 深度笔记失败，回退简版", e);
      }
    }
    const head = `标题：${meta.title}\n来源：${meta.author || "未知"}\n\n正文/转录：\n${text.slice(0, 20000)}`;
    const ask = opts.withTimestamps
      ? `\n\n转录每行前面的 [mm:ss] 是真实时间。请输出两节：\n## 概要\n3-5 句，说清这个视频到底讲了什么（主题、结论、能解决什么问题），让人不看视频也能明白。\n## 要点\n5-8 条，每条 1-2 句，具体到观点/步骤/数字/结论，禁止写「介绍了…」这类空话；每条必须以 [mm:ss] 开头，时间只能取自转录里出现过的时间标记，不要编造。`
      : `\n\n请输出两节：\n## 概要\n2-4 句，说清这段内容到底在讲什么。\n## 要点\n3-7 条，每条具体到观点/步骤/结论，禁止写「介绍了…」。`;
    return chat(this.settings, [
      { role: "system", content: SYSTEM_NOTE_LIGHT },
      { role: "user", content: head + ask },
    ], { tag: "笔记" });
  },

  rememberSummary(key, summary) {
    if (!summary || !key) return;
    const cache = this.settings.summaryCache || (this.settings.summaryCache = {});
    cache[key] = { summary, at: Date.now() };
    // 只留最近 200 条，再多也不太会重复生成
    const keys = Object.keys(cache);
    if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete cache[k];
    clearTimeout(this._summaryCacheTimer);
    this._summaryCacheTimer = setTimeout(() => { this.saveSettings().catch((e) => swallow("保存设置", e)); }, 2000);
  },

  /** 深度笔记：四节结构（概要/要点/概念/金句），长转录分段提炼后再汇总 */
  async summarizeDeep(meta, text, opts) {
    opts = opts || {};
    const model = this.settings.noteModel || undefined;
    const sys = SYSTEM_NOTE;
    const bodyRaw = String(text || "");
    const cut = budgetMaterial(bodyRaw, this.materialBudget());
    const body = cut.text;
    if (cut.trimmed) {
      const how = cut.strategy === "structure" ? `结构选段（保留 ${cut.kept}/${cut.total} 块）` : "无结构，头尾保真 + 中段抽样";
      vnsLog(`材料超出预算（${bodyRaw.length} 字），已裁剪约 ${cut.omitted} 字：${how}`);
    }
    const withTs = !!opts.withTimestamps;
    // 文章笔记用自己那套模板，和视频笔记分开
    const isArticle = !!opts.article;
    // 进度：长转录才有分段（有真实百分比）；短转录只有一个阶段
    const report = (ev) => { try { if (typeof opts.onProgress === "function") opts.onProgress(ev); } catch (e) { /* ignore */ } };

    // 长转录先按 9000 字符切段，各段提炼要点（map），再据此写整篇（reduce），避免 2 万字符截断丢内容
    const chunks = [];
    let buf = [];
    let size = 0;
    for (const ln of body.split(/\r?\n/)) {
      buf.push(ln);
      size += ln.length + 1;
      if (size >= 9000) {
        chunks.push(buf.join("\n"));
        buf = [];
        size = 0;
      }
    }
    if (buf.length) chunks.push(buf.join("\n"));

    let material;
    if (chunks.length > 2) {
      // 各段彼此独立，串行要等 N 倍模型往返（长视频 10+ 段就是 5-7 分钟）。
      // 并发 3 段：既把总耗时压到约 1/3，又不至于并发太高触发平台风控。
      let doneChunks = 0;
      report({ stage: "分段提炼", done: 0, total: chunks.length });
      const got = await mapLimit(chunks, 3, async (chunk, i) => {
        const askMap = `这是长视频转录的第 ${i + 1}/${chunks.length} 段。只输出这一段的要点，最多 12 行：\n` +
          (withTs
            ? "- 每行 `- [mm:ss] 具体观点/步骤/数字/结论`；时间只能取自本段转录里出现过的 [mm:ss]，不要编造\n"
            : "- 每行 `- 具体观点/步骤/数字/结论`\n") +
          "- 禁止「介绍了…」「讲了…」这类空话；不要输出任何标题";
        // map 是最简单的活：走便宜模型（没配就用默认模型）
        const text = await chat(this.settings, [
          { role: "system", content: sys },
          { role: "user", content: `标题：${meta.title}\n\n${chunk}\n\n${askMap}` },
        ], { model: cheapModel(this.settings, model), task: "cheap", maxTokens: 2400, tag: "笔记·分段提炼" });
        doneChunks += 1;
        report({ stage: "分段提炼", done: doneChunks, total: chunks.length });
        return text ? `【第 ${i + 1} 段】\n${text.trim()}` : "";
      });
      // mapLimit 按原顺序返回，过滤掉空段后仍是「第 1 段、第 2 段…」的原始顺序
      const maps = got.filter(Boolean);
      material = maps.length ? maps.join("\n\n") : body.slice(0, 18000);
    } else {
      material = body.slice(0, Math.max(20000, this.materialBudget()));
    }

    const defaultAsk = withTs ? DEFAULT_PROMPT_DEEP_TS : DEFAULT_PROMPT_DEEP_ARTICLE;
    // 设置里改过就用自定义模板；空着用上面的内置模板。视频 / 文章各用各的模板，互不影响
    const custom = isArticle ? this.settings.promptDeepArticle : this.settings.promptDeep;
    const ask = String(custom || "").trim() || defaultAsk;

    report({ stage: chunks.length > 2 ? "写成笔记" : "AI 生成笔记", done: 0, total: 0 });
    const runOnce = (extra) => chat(this.settings, [
      { role: "system", content: sys },
      { role: "user", content: `标题：${meta.title}\n来源：${meta.author || "未知"}\n\n材料：\n${material}\n\n${ask}${extra || ""}` },
    ], { model, maxTokens: noteMaxTokens(this.settings), temperature: noteTemperature(this.settings), tag: "笔记" });
    // 章节数按 "## " 数：模板可自定义，不写死小节名；少于 3 节多半是被截断或提前收尾
    const countSec = (t) => (String(t || "").match(/^##[ \t]+\S/gm) || []).length;
    let out = await runOnce();
    // 只在「明显没写完」时补一次；成功路径不多花一个 token
    if (countSec(out) < 3) {
      const retried = await runOnce("\n\n（上一版缺少必要的小节：请严格按模板逐节输出，每个 ## 小节都要写到，不要合并或省略）");
      if (countSec(retried) > countSec(out)) out = retried;
    }
    // 推理型模型可能把额度花在思考上导致正文为空，这时抛错让 summarize 回退简版
    if (!String(out || "").trim()) throw new Error("深度笔记返回为空（模型额度可能被推理占满）");
    return out;
  },

  /** 生成笔记后按设置自动翻译：追加「## 中文翻译」一节（失败只记日志，不影响笔记） */
  async maybeAutoTranslateNote(file) {
    if (!this.settings.autoTranslate || !this.hasLlm() || !file) return;
    try {
      const text = await this.app.vault.read(file);
      if (!text || text.includes("## 中文翻译")) return;
      const body = text.replace(/^---[\s\S]*?---/, "").trim();
      if (body.length < 40) return;
      const zh = await this.translate(body.slice(0, 20000));
      if (!String(zh || "").trim()) return;
      await this.app.vault.modify(file, text.replace(/\s*$/, "") + "\n\n## 中文翻译\n\n" + zh + "\n");
      vnsNotice("已自动翻译为中文", 4000);
    } catch (e) {
      vnsLog("自动翻译失败", String((e && e.message) || e));
    }
  },

  async translate(text) {
    const chunks = String(text).match(/[\s\S]{1,4000}/g) || [];
    // 各块独立翻译，并发 3 块；mapLimit 保证结果仍按原文顺序拼接
    const out = await mapLimit(chunks, 3, (c) => chat(this.settings, [
      { role: "system", content: `把下面的内容翻译成${this.settings.translateTo === "zh" || !this.settings.translateTo ? "简体中文" : this.settings.translateTo}，保留时间戳与分段，不要解释。` },
      { role: "user", content: c },
    ], { tag: "翻译" }));
    return out.join("\n\n");
  },

  async noteText() {
    const f = this.app.workspace.getActiveFile();
    if (!f) throw new Error("先打开一篇笔记");
    return { file: f, text: await this.app.vault.read(f) };
  },

  async summarizeCurrentNote() {
    const { file, text } = await this.noteText();
    const body = text.replace(/^---[\s\S]*?---/, "").trim();
    const md = await this.summarize({ title: file.basename }, body);
    await this.app.vault.process(file, (d) => `${d.trimEnd()}\n\n${md}\n`);
    vnsNotice("已追加 AI 摘要");
  },

  async translateCurrentNote() {
    const { file, text } = await this.noteText();
    const body = text.replace(/^---[\s\S]*?---/, "").trim().slice(0, 8000);
    const tr = await this.translate(body);
    await this.app.vault.process(file, (d) => `${d.trimEnd()}\n\n## 译文\n\n${tr}\n`);
    vnsNotice("已追加译文");
  },

  /* ---------- 贴链接 → 笔记 ---------- */
  chooseBiliEpisode(link, episodes) {
    return new Promise((resolve) => {
      const modal = new Modal(this.app);
      let selected = null;
      modal.onOpen = () => {
        modal.setTitle("选择要生成笔记的分集");
        const label = modal.contentEl.createEl("label", { cls: "vns-bili-episodes" });
        label.createSpan({ text: "选集" });
        const select = label.createEl("select", { cls: "dropdown" });
        fillBiliEpisodeSelect(select, episodes, link);
        const buttons = modal.contentEl.createDiv({ cls: "modal-button-container" });
        const confirm = buttons.createEl("button", {
          cls: "mod-cta", text: "生成笔记", attr: { type: "button" },
        });
        confirm.onclick = () => {
          selected = select.value;
          modal.close();
        };
        select.focus();
      };
      modal.onClose = () => {
        modal.contentEl.empty();
        resolve(selected);
      };
      modal.open();
    });
  },

  async saveNoteTranscript(file, link, rows) {
    if (!rows?.length || !["bilibili", "youtube", "tiktok", "douyin", "direct"].includes(link?.kind)) return;
    // 字幕 vtt 直接放笔记同层（单层文件夹；不再创建 _字幕 子文件夹）
    const folder = this.noteParentFolder(file);
    const current = this.app.metadataCache.getFileCache(file)?.frontmatter?.字幕;
    const saved = typeof current === "string" && /^\[\[([^|\]]+\.vtt)(?:\|[^\]]+)?\]\]$/i.exec(current)?.[1];
    const existingPath = saved && (this.app.vault.getAbstractFileByPath(saved)
      || this.app.metadataCache.getFirstLinkpathDest?.(saved, file.path))?.path;
    const path = existingPath || folder + "/" + slug(file.basename) + ".vtt";
    const text = transcriptVtt(rows);
    if (!existingPath) await ensureFolder(this.app, folder);
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) await this.app.vault.modify(existing, text);
    else await this.app.vault.create(path, text);
    await this.app.fileManager.processFrontMatter(file, (fm) => { fm.字幕 = "[[" + path + "]]"; });
  },

  async retryActiveVideoSubtitle(player) {
    const path = player?.link && this.lookupNote(player.link.url);
    const file = player ? path && this.app.vault.getAbstractFileByPath(path) : this.app.workspace.getActiveFile();
    const source = file && this.noteSource(file);
    if (!source) throw new Error("请先打开视频笔记");
    const link = detectLink(source);
    let rows = await this.fetchTranscript(link).catch(() => []);
    if (!rows.length && (cloudAsrConfig(this.settings).engine === "cloud" || this.settings.asrEnabled)) rows = await this.localTranscript(link);
    if (!rows.length) throw new Error("未取得新字幕");
    await this.saveNoteTranscript(file, link, rows);
    const panel = await this.loadPanelData(link);
    await this.savePanelData(link, { ...panel, transcript: rows });
    const replaceMissing = (text) => text.replace(
      /(?:> )?\[!warning\] 没拿到正文：平台字幕没有，本地转录未成功，也没配模型。/g,
      "> 字幕已保存，可在播放器查看。"
    );
    const markdown = await this.app.vault.read(file);
    await this.app.vault.process(file, replaceMissing);
    const canvas = this.noteCanvas(file, markdown);
    if (canvas) await this.app.vault.process(canvas, (text) => {
      const board = JSON.parse(text);
      let changed = false;
      for (const node of board.nodes || []) {
        if (node.type !== "text" || typeof node.text !== "string") continue;
        const updated = replaceMissing(node.text);
        changed ||= updated !== node.text;
        node.text = updated;
      }
      return changed ? JSON.stringify(board, null, 2) : text;
    });
    if (player?.link && canonicalUrl(player.link.url) === canonicalUrl(source)) {
      await player.loadSummaryPanel();
      await player.syncSubtitleTrack();
    }
    vnsNotice("字幕已更新");
  },

  async importLinkPrompt() { new UrlModal(this.app, (u) => this.importLinkAuto(u)).open(); },

  /**
   * 命令面板 / 协议入口：和播放器那个按钮走同一套自动挑路，
   * 免得「贴链接」遇到无声视频时仍只生成一篇空笔记，用户还得再来一次
   */
  async importLinkAuto(rawUrl) {
    const url = extractUrl(rawUrl);
    if (!url) return null;
    let link = detectLink(url);
      if (link.kind === "short") {
        try { link = await this.resolveShortLink(url); } catch (e) { swallow("短链解析", e); return this.importLink(url); }
      }
    if (link.kind === "bilibili") {
      const episodes = (await this.fetchMeta(link)).biliEpisodes || [];
      if (episodes.length > 1) {
        const selected = await this.chooseBiliEpisode(link, episodes);
        if (!selected) return null;
        link = detectLink(selected);
      }
    }
    const jobId = `auto:${canonicalUrl(link.url || url) || url}`;
    const label = (link && (link.title || link.id)) || url;
    this.noteJobStart(jobId, `生成笔记：${String(label).slice(0, 80)}`, "准备中", "链接");
    let jobDone = false;
    const finish = (patch) => {
      if (jobDone) return;
      jobDone = true;
      try { this.noteJobFinish(jobId, patch); } catch (e) { /* ignore */ }
    };
    try {
      const file = await this.generateNoteAuto(link, link.url || url, null, (ev) => {
        const stage = (ev && (ev.stage || ev.message)) || "处理中";
        const pct = ev && ev.total ? ` ${Math.min(100, Math.round(((ev.done || 0) * 100) / ev.total))}%` : "";
        try { this.noteJobUpdate(jobId, { stage: stage + pct }); } catch (e) { /* ignore */ }
      });
      if (file && file.path) finish({ state: "done", stage: "完成", path: file.path });
      else finish({ state: "error", msg: "没有生成笔记" });
      return file;
    } catch (e) {
      finish({ state: "error", msg: (e && e.message) || String(e) });
      throw e;
    }
  },

  async importLink(rawUrl, opts = {}) {
    // 进度回调：播放器把它接到状态行（阶段名 + 进度条 + 已用时）；没人接就静默
    const report = (ev) => { try { if (typeof opts.onProgress === "function") opts.onProgress(ev); } catch (e) { /* 进度出错不影响生成 */ } };
    const url = extractUrl(rawUrl);
    if (!url) return null;
    let link = detectLink(url);
    if (link.kind !== "douyin") link.url = url;   // 抖音保留规范地址，短链解析后也用规范地址
    report({ stage: "解析链接" });
    if (link.kind === "short") {
      vnsNotice("正在解析分享短链…");
      link = await this.resolveShortLink(url);
    }
    vnsNotice(`解析 ${link.kind} 链接…`);

    // ③ 去重：同一链接已有笔记就直接打开，不再生成第二份。
    // 批量任务（B站收藏夹按目录落盘）有自己的去重与目标目录，保持原行为不动。
    // 显式 dedupe 优先（收藏批量也用它做「同一视频只有一篇笔记」）；否则批量任务保持原来的每次新建
    const dedupeOk = opts && opts.dedupe === true ? true : !(opts && (opts.folder || opts.from));
    if (dedupeOk && !opts.force) {
      const hit = this.lookupNote(link.url || url);
      const hitFile = hit ? this.app.vault.getAbstractFileByPath(hit) : null;
      if (hitFile instanceof TFile) {
        vnsNotice(`已有笔记，已打开：${hit}`, 5000);
        try { await this.app.workspace.getLeaf("tab").openFile(hitFile); } catch (e) { /* 打开失败也不影响已有笔记 */ }
          if (opts.player instanceof VideoPlayerView) {
            opts.player.bindGeneratedNote(link, hit);
          }
        this.rememberNote(link.url || url, hit);
        return hitFile;
      }
    }

    // 抖音：没有播放直链就没法转录音频，先抓一次
    if (link.kind === "douyin") {
      const fromPlayer = opts.player && opts.player.link && opts.player.link.kind === "douyin"
        ? opts.player.link : null;
      if (fromPlayer) {
        link.mediaUrl = fromPlayer.mediaUrl || "";
        if (fromPlayer.title && !/^https?:/i.test(fromPlayer.title)) link.videoTitle = fromPlayer.title;
        if (fromPlayer.author) link.videoAuthor = fromPlayer.author;
        if (fromPlayer.stats) link.videoStats = fromPlayer.stats;
        if (fromPlayer.desc) link.videoDesc = fromPlayer.desc;
        if (fromPlayer.duration) link.duration = fromPlayer.duration;
      }
      link.mediaUrl = link.mediaUrl || "";
      if (!link.mediaUrl) {
        const cap = await this.captureDouyinMedia(link);
        if (cap) {
          link.mediaUrl = isRealPlayUrl(cap.mediaUrl) ? cap.mediaUrl : "";
          if (cap.duration) link.duration = cap.duration;
          if (cap.title) link.videoTitle = cap.title;
          if (cap.desc) link.videoDesc = cap.desc;
          if (cap.author) link.videoAuthor = cap.author;
          if (cap.stats) link.videoStats = cap.stats;
        }
      }
      // 播放器只抓到占位片/没抓到：用详情接口（aweme/detail）重新解析一次真直链
      if (!isRealPlayUrl(link.mediaUrl) && link.id) {
        try {
          const fresh = await this.resolveDouyinPlay(link.id);
          const real = ((fresh && fresh.urls) || []).filter(isRealPlayUrl);
          if (real.length) link.mediaUrl = real[0];
          else link.mediaUrl = "";
        } catch (e) {
          console.debug("[vns] 抖音直链兜底解析失败", e && e.message);
        }
      }
    }

    report({ stage: "读取页面信息" });
    const meta = link.kind === "douyin"
      ? await this.douyinMeta(link)
      : await this.fetchMeta(link);
    // 仍然只拿到登录墙：明确告知怎么解决，而不是生成一篇空笔记
    if (opts && opts.titleOverride) meta.title = String(opts.titleOverride);
    if (meta && meta.walled) {
      vnsNotice(
        "这篇可能需要登录才能看全文。已用浏览器会话抓过一次；"
        + "如果还是不完整，打开阅读视图登录一次（登录态会记住），再重新生成笔记。",
        12000,
      );
    }
    // 抖音：yt-dlp/页面都拿不到标题时，用详情接口（aweme/detail）的文案兜底，别让标题变 URL
    if (link.kind === "douyin" && (!meta.title || /^https?:/i.test(String(meta.title)))) {
      try {
        const det = await this.resolveDouyinPlay(link.id);
        if (det && !det.err) {
          const line = douyinTitleFromDesc(det.desc);
          if (line) meta.title = line;
          if (!meta.author && det.author) meta.author = det.author;
          if (!meta.description && det.desc) meta.description = det.desc;
          if (!meta.duration && det.dur) meta.duration = det.dur;
          if (!link.mediaUrl && det.urls && det.urls[0]) link.mediaUrl = det.urls[0];
          if (meta.title && !/^https?:/i.test(String(meta.title))) this.writeFavFolderProbe({ tag: "import-title-from-detail", at: new Date().toISOString(), id: link.id }).catch(() => {});
        }
      } catch (e) { console.debug("[vns] 详情兜底取标题失败", e.message); }
    }
    if (link.videoTitle && (!meta.title || /^https?:/i.test(String(meta.title)))) meta.title = link.videoTitle;
    if (link.videoAuthor && !meta.author) meta.author = link.videoAuthor;
    if (link.videoStats && !meta.stats) meta.stats = link.videoStats;
    if (link.videoDesc && (!meta.description || meta.description.length < link.videoDesc.length)) {
      meta.description = link.videoDesc;
    }
    let transcript = [];
    if (Array.isArray(opts.transcript) && opts.transcript.length) {
      // 调用方（generateNoteAuto）已经把字幕 / 转录拿到了，别再跑一遍
      transcript = opts.transcript;
    } else if (link.kind === "file" && (cloudAsrConfig(this.settings).engine === "cloud" || this.settings.asrEnabled) && opts.player?.link?.url === rawUrl) {
      const local = opts.player.link;
      const localPath = await this.visualMediaSource({ ...local, playSrc: "" });
      if (localPath && nodePath.isAbsolute(localPath)) {
        report({ stage: cloudAsrConfig(this.settings).engine === "cloud" ? "云端识别" : "本地转录（Whisper）" });
        transcript = await this.localTranscript({ ...local, localPath }, report);
        if (transcript.length) opts.noteSource = "本地转录";
      }
    } else if (["bilibili", "youtube", "tiktok", "douyin", "direct"].includes(link.kind)) {
      report({ stage: "找平台字幕" });
      const savedVtt = await this.readSubtitleVtt(link);
      transcript = savedVtt ? parseVtt(savedVtt) : await this.fetchTranscript(link);
      if (!transcript.length) {
        // 复用上次的转录缓存，避免同一视频重复跑 Whisper（旧缓存可能是坏结果，质量闸门要过一遍）
        const cached = await this.loadPanelData(link);
        if (cached && Array.isArray(cached.transcript) && cached.transcript.length
          && !transcriptLooksBad(cached.transcript, link.duration || meta.duration)) {
          transcript = cached.transcript;
          vnsNotice("复用上次的转录缓存", 3000);
        }
      }
      if (!transcript.length && (cloudAsrConfig(this.settings).engine === "cloud" || this.settings.asrEnabled)) {
        const cloudOn = cloudAsrConfig(this.settings).engine === "cloud";
        vnsNotice(cloudOn ? "没有平台字幕，改用云端语音识别（音频会上传到已配置的语音服务）…" : "没有平台字幕，改用本地 Whisper 转录（可能要 1-3 分钟）…", 6000);
        report({ stage: cloudOn ? "云端识别（上传音频到第三方）" : "本地转录（Whisper）" });
        transcript = await this.localTranscript(link, report);
      }
    }
    let article = "";
    if (meta.html && ["weixin", "web", "netdisk"].includes(link.kind)) {
      // 只取正文：先按站点选择器/密度算法抽，抽不出来才退回整页转文本
      const main = extractMainText(meta.html);
      article = (main && main.length > 200 ? main : htmlToText(meta.html)).slice(0, 20000);
    }
    // 视频笔记的转录行要带真实 [mm:ss]：模板靠它写时间戳（原来只拼文本，模板只能落到文章版）
    const bodyText = transcript.length
      ? transcript.map((x) => `[${fmtTime(x[0])}] ${x[1]}`).join("\n")
      : article;

    let summary = "";
    if (this.settings.autoSummarize && this.hasLlm() && bodyText) {
      // 文章用「文章笔记提示词模板」，视频用自己的那套（见 summarizeDeep）
      const isArticle = ["web", "weixin", "netdisk"].includes(link.kind);
      report({ stage: bodyText.length > 20000 ? "AI 生成笔记（分段提炼）" : "AI 生成笔记" });
      try {
        summary = await this.summarize(meta, bodyText, {
          article: isArticle,
          withTimestamps: !isArticle && transcript.length > 0,
          onProgress: report,
        });
      } catch (e) { summary = `> 摘要生成失败：${e.message}`; }
    }

    // 平台没给标题（抖音常见）时，从摘要/转录里起一个像样的标题，别拿 URL 当标题
    if (!meta.title || /^https?:/i.test(String(meta.title))) {
      const sp = splitSummary(summary);
      let derived = (sp.points || "").split("\n")[0].replace(/^[-*\s>]+/, "").replace(/\*\*/g, "").trim();
      if (!derived && transcript.length) derived = String(transcript[0][1] || "").trim();
      if (derived) {
        derived = derived.replace(/[。！？!?].*$/, "").slice(0, 40);
        if (derived.length >= 6) meta.title = derived;
      }
    }
    // 最后兜底：仍然没有标题就用「抖音视频 <id>」，别把 URL 当文件名
    if (link.kind === "douyin" && (!meta.title || /^https?:/i.test(String(meta.title)))) {
      meta.title = `抖音视频 ${link.id}`;
    }

    report({ stage: "写入笔记" });
    // 分集：一集一篇笔记，第 2 集起标题带 P{n}（文件名、frontmatter 都能区分）
    const page = link.kind === "bilibili" ? Math.max(1, Math.floor(Number(link.page) || 1)) : 1;
    const noteTitle = pageScopedTitle(meta.title, page);
    if (page > 1 && link.partTitle) meta.partTitle = link.partTitle;
    const md = this.buildNote(link, Object.assign({}, meta, { title: noteTitle }), { transcript, article, summary });
    // opts.folder：调用方指定落盘目录（B站收藏夹按「<收藏目录>/B站收藏/<夹名>」分类）
    const written = await this.writeAutoNote(link, { ...meta, title: noteTitle }, md, {
      folder: opts && opts.folder,
      force: !!(opts && opts.force),
      dedupe: dedupeOk,
    });
    const path = written.path;
    const file = written.file;
    if (written.mode === "inserted") {
      vnsNotice(`旧笔记没有自动区段标记：新内容写在上方，原有正文整段保留（${path}）`, 8000);
    } else if (written.mode === "updated") {
      vnsNotice(`已原地更新，标记外的手写内容保留：${path}`, 8000);
    }
    // 设置里开了「自动翻译为中文」：笔记落盘后在后台补一份译文
    this.maybeAutoTranslateNote(file).catch(() => {});
    this.rememberNote(link.url || url, path);
    if (written.mode === "opened") return file;
    await this.saveNoteTranscript(file, link, transcript).catch((e) => console.debug("[vns] 归档字幕失败", e));
    // 概要 + 时间戳存到隐藏目录，供播放器下方面板读取
    await this.savePanelData(link, {
      title: meta.title,
      overview: splitSummary(summary).overview,
      transcript,
      // 这篇是走哪条路生成的（平台字幕 / 本地转录 / 复用缓存 / 画面识别 …），面板上会显示一行
      source: String((opts && opts.noteSource) || "").trim(),
    });

      if (opts.player instanceof VideoPlayerView) {
        opts.player.bindGeneratedNote(link, path);
      }
    if (this.settings.autoCanvas) {
      try {
        await this.ensureNoteCanvas(file, link.url);
      } catch (e) { console.debug(e); vnsNotice(`Canvas 生成失败：${e.message}`, 6000); }
    }
    vnsNotice(`已生成笔记：${path}`, 6000);
    // 没有音轨/字幕：提示可以改用「读画面文字」（本地 OCR，不花钱）
    if (!transcript.length && !article && !["web", "weixin", "netdisk"].includes(link.kind)) {
      vnsNotice("这篇没有音轨或字幕：用命令面板（Ctrl+P）的「读画面文字」，让本地 OCR 读画面上的字", 9000);
    }
    return file;
  },

  /**
   * 用户只点「生成笔记」，由这里决定走哪条路：
   *   ① 网页 / 文章 → 直接抓正文做笔记
   *   ② 视频先探音轨：没有音轨 → 只抄画面字幕（本地 OCR）；没字幕就报错，不自动读画面
   *   ③ 有音轨：平台字幕优先，其次本地 Whisper
   *   ④ 有声但没转出人声（纯 BGM）→ 看画面里是不是烧着字幕 → 字幕转写，否则读画面文字（OCR）
   */
  async generateNoteAuto(link, url, player, onProgress, extra) {
    // 没配模型时先把人领到配置框（选一家、粘 Key、测试），配好再继续
    if (!extra?.force && link?.url) {
      const hit = this.lookupNote(link.url);
      if (hit) return this.importLink(link.url, { player, onProgress });
    }
    if ((this.settings.autoSummarize || this.settings.deepNotes) && !this.hasLlm()) {
      const ok = await this.ensureModel();
      if (!ok) throw new Error("还没配置模型：配好后再点一次「生成笔记」");
    }
    const report = (ev) => { try { if (typeof onProgress === "function") onProgress(ev); } catch (e) { /* ignore */ } };
    const base = Object.assign({ player, onProgress: report }, extra || {});
    const isVideo = !!link && ["bilibili", "youtube", "tiktok", "douyin", "direct", "file"].includes(link.kind);

    // 设置里可以强制一种方式；默认 auto 交给下面的判断
    const mode = String(this.settings.noteMode || "auto");
    if (mode === "transcript") return this.importLink(url, Object.assign({}, base, { noteSource: "转录（手动指定）" }));
    if (mode === "visual" && isVideo) {
      return this.generateVisualNote(link, Object.assign({}, base));
    }

    if (!isVideo) return this.importLink(url, Object.assign({}, base, { noteSource: "网页正文" }));

    // ② 上一条笔记已经转录过就直接复用：这是最便宜的来源（0 token、0 网络），
    //    旧缓存可能是坏结果，过一遍质量闸门再用
    const cached = await this.loadPanelData(link).catch(() => null);
    const cachedTr = (cached && Array.isArray(cached.transcript)) ? cached.transcript : [];
    if (cachedTr.length && !transcriptLooksBad(cachedTr, Number(link.duration) || 0)) {
      report({ stage: "复用上次的转录" });
      return this.importLink(url, Object.assign({}, base, { transcript: cachedTr, noteSource: "复用缓存" }));
    }

    report({ stage: "检查音轨" });
    const src = await this.visualMediaSource(link);
    const hasAudio = player?.link === link && player.audioEl ? true : src ? await this.hasAudioStream(src) : true;

    if (!hasAudio) {
      // 无音轨：只抄画面里的字幕（本地 OCR，0 token）。抄不到就直接报错，
      // 不再自动走画面笔记（要试一次就手动点命令面板的「读画面文字」）。
      const ocrReady = this.settings.localOcr !== false
        && await this.localOcrReady().catch(() => false);
      if (!ocrReady) {
        throw new Error("这个视频没有音轨，需要本地 OCR 才能读画面字幕：到 设置 → 转录与环境 装好「本地 OCR」再试"
          + "（无音轨视频不再自动走画面笔记）");
      }
      report({ stage: "没有音轨，先看画面里有没有字幕" });
      const srcDur = Number(link.duration)
        || (src ? await this.probeMediaDuration(src).catch(() => 0) : 0);
      const burned = src
        ? await this.probeBurnedSubtitles(src, srcDur).catch(() => false)
        : false;
      if (burned) return this.generateSubtitleNote(link, Object.assign({ player, onProgress: report }, extra || {}));
      throw new Error("这个视频没有音轨、画面里也没有读到字幕：生成不了笔记。"
        + "想再试一次，用命令面板（Ctrl+P）的「读画面文字」");
    }
    if (link.kind === "file") {
      const absPath = nodePath && nodePath.isAbsolute(String(link.url || "")) ? String(link.url) : "";
      const baseName = absPath ? nodePath.basename(absPath).replace(/\.[^.]+$/, "") : "";
      const titleOverride = baseName || undefined;
      // 播放器里加载着的文件已有音频上下文，沿用原来的转录分支；工作台 / 命令贴路径时没有播放器，这里直接本地转录
      if (!(player && player.link && player.link.url === url)) {
        if (!absPath) throw new Error("找不到这个本地文件：" + url);
        report({ stage: cloudAsrConfig(this.settings).engine === "cloud" ? "云端识别（上传音频到第三方）" : "本地转录（Whisper）" });
        const localLink = { kind: "file", id: absPath, url, title: titleOverride || absPath, localPath: absPath };
        const tr = await this.localTranscript(localLink, report, { quiet: true }).catch(() => []);
        if (!tr || !tr.length) throw new Error("本地文件没有转出内容：检查本地转录环境（设置 → 转录与环境）或文件是否有人声");
        return this.importLink(url, Object.assign({}, base, { transcript: tr, noteSource: "本地转录", titleOverride }));
      }
      return this.importLink(url, Object.assign({}, base, { noteSource: "本地文件", titleOverride }));
    }

    report({ stage: "找平台字幕" });
    const subs = await this.fetchTranscript(link).catch(() => []);
    if (subs.length) return this.importLink(url, Object.assign({}, base, { transcript: subs, noteSource: "平台字幕" }));

    report({ stage: cloudAsrConfig(this.settings).engine === "cloud" ? "云端识别（上传音频到第三方）" : "本地转录（Whisper）" });
    const tr = await this.localTranscript(link, report, { quiet: true }).catch(() => []);
    const dur = Number(link.duration) || 0;
    if (tr.length && !transcriptLooksBad(tr, dur)) {
      return this.importLink(url, Object.assign({}, base, { transcript: tr, noteSource: "本地转录" }));
    }

    // 有声却转不出人声（多半是纯 BGM）：先看画面里有没有烧着的字幕
    report({ stage: "看画面里有没有字幕" });
    if (await this.probeBurnedSubtitles(src, dur)) {
      report({ stage: "字幕烧在画面里，改抄字幕" });
      return this.generateSubtitleNote(link, Object.assign({ player, onProgress: report }, extra || {}));
    }
    report({ stage: "改读画面" });
    return this.generateVisualNote(link, Object.assign({ player, onProgress: report }, extra || {}));
  },

  /** 从模型输出里取出「## 标签」小节（没有就返回空串） */
  _tagSection(summary) {
    const text = String(summary || "");
    if (!text) return "";
    try {
      const sec = splitSections(text);
      return String(sec.map["标签"] || sec.map["tags"] || sec.map["Tags"] || "");
    } catch (e) { return ""; }
  },

  buildNote(link, meta, parts) {
    // 标签只保留模型「## 标签」里的关键词；不再自动加 videos / 剪藏兼容标签 / 平台标签
    const tags = [];
    if (this.settings.autoTags !== false) {
      for (const one of normalizeTags(this._tagSection(parts && parts.summary), 6)) if (!tags.includes(one)) tags.push(one);
    }

    // 视频 / 文章笔记统一只保留 title / source / author / tags 四个属性
    const fm = ["---", `title: ${fmValue(meta.title)}`, `source: ${fmValue(link.url)}`];
    if (meta.author) fm.push(`author: [${fmValue(meta.author)}]`);
    if (meta.course) {
      fm.push(`课程: ${fmValue(meta.course.name)}`, `课程原题: ${fmValue(meta.course.originalTitle)}`,
        `分集: ${fmValue(meta.course.label)}`, `分集号: ${meta.course.page}`);
      if (meta.course.teacher) fm.push(`老师: ${fmValue(meta.course.teacher)}`);
    }
    if (tags.length) {
      fm.push("tags:");
      for (const t of tags) fm.push(`  - ${t}`);
    }
    this._appendExtraFrontmatter(fm);
    fm.push("---", "");

    const body = [];
    // 不再写「播放」提示块；来源链接放在 frontmatter 的 source，点击可触发播放（见 registerObsidianProtocolHandler / 点击拦截）

    // 网页类已经有正文时，og:description 基本就是开头一段，再写一遍只会显得杂
    // 注意：正文在 parts.article 里，不能直接写 article（那是 importLink 的局部变量，
    // 这里引用会抛 ReferenceError: article is not defined，导致所有链接生成笔记都失败）
    const articleBody = String((parts && parts.article) || "");
    // 简介 / 播放数据 / 标签 / 分P 都不再写进笔记：正文只放模型按模板输出的小节
    if (parts.summary) {
      // 模板里写几节，笔记里就出现几节：按模型输出的 ## 小节原样落盘，顺序不变
      const sec = splitSections(parts.summary);
      if (sec.order.length) {
        for (const name of sec.order) {
          // 概要只在播放器 / 阅读面板显示，不写进正文（它已经进了 savePanelData）
          if (/^概\s*要$/.test(name)) continue;
          // 标签已经进了 frontmatter，正文里不再重复一节
          if (/^(标\s*签|tags?)$/i.test(name)) continue;
          const text = String(sec.map[name] || "").trim();
          if (!text) continue;   // 没内容的小节整节省略（模板提示词里也是这个约定）
          body.push(`## ${name}`, "", text, "");
        }
      } else {
        // 模型没按 ## 分节：整段当作正文摘要，别丢内容
        body.push(String(parts.summary).trim(), "");
      }
    }
    // 文章原文不再写进笔记（右侧阅读视图里能看全文）；只有分析没生成时给一句指路
    if (parts.article && !parts.summary) {
      body.push("> 原文见右侧阅读视图（点笔记里的 source 打开）。这篇没有生成分析，检查「模型 API」后重新生成。", "");
    }
    // 「概要」与「时间戳」不再写进笔记：它们在播放器下方面板显示
    if (!parts.summary && !(parts.transcript || []).length && !articleBody && !(parts.frames || []).length) {
      body.push("> [!warning] 没拿到正文：平台字幕没有，本地转录未成功，也没配模型。", "");
      if (this.settings.lastAsrError) {
        body.push(`> 本地转录报错：\`${String(this.settings.lastAsrError).slice(0, 200)}\``, "");
      }
    }
    // 画面笔记：每页截图 + 时间戳（点了在播放器里跳回那一页）
    const frames = (parts && parts.frames) || [];
    if (frames.length) {
      body.push("## 画面", "");
      for (const f of frames) {
        if (f.img) body.push(`![[${f.img}]]`);
        const link2 = tsLink(link, f.t, "inapp");
        body.push(`- [${fmtTime(f.t)}](${link2}) ${String(f.brief || "").trim().slice(0, 180)}`);
      }
      body.push("");
    }
    // 插件生成的正文整体包在标记里：重新生成时只替换这段，用户在下面手写的内容一行不动
    return fm.join("\n") + wrapAutoBlock(body.join("\n")) + "\n";
  },

  /* ---------- Canvas ---------- */
  async ensureNoteCanvas(file, knownSource = "") {
    let source = knownSource || this.noteSource(file);
    if (!source && !file.path.split("/").includes("重复视频笔记归档")) {
      // 新建笔记可能尚未进入 Obsidian 的属性索引。
      const info = getFrontMatterInfo?.(await this.app.vault.read(file));
      if (info?.exists) {
        try {
          source = this.noteSource(file, parseYaml(info.frontmatter));
        } catch (e) { /* 无效 YAML 按普通笔记处理 */ }
      }
    }
    const key = source && canonicalUrl(source);
    const primary = (key && this.app.vault.getAbstractFileByPath(this.lookupNote(key) || ".")) || file;
    return this.runNoteTask((this.noteCanvasTasks ||= new Map()), primary.path, async () => {
      const text = await this.app.vault.read(primary);
      const existing = this.noteCanvas(primary, text);
      if (existing) return existing.path;
      const folder = source
        ? `${this.noteParentFolder(primary)}/_Canvas`
        : this.settings.canvasFolder;
      const path = await this.makeCanvas(primary.basename, text, folder);
      try {
        await this.linkCanvasInNote(primary, path);
      } catch (e) {
        const created = this.app.vault.getAbstractFileByPath(path);
        if (created instanceof TFile) await this.app.fileManager.trashFile(created);
        throw e;
      }
      return path;
    });
  },

  noteCanvas(file, text) {
    for (const [, path] of text.matchAll(/\[\[([^|\]\r\n]+)\|打开 Canvas 白板\]\]/g)) {
      const canvas = this.app.vault.getAbstractFileByPath(path)
        || this.app.metadataCache.getFirstLinkpathDest(path, file.path);
      if (canvas instanceof TFile && canvas.extension === "canvas") return canvas;
    }
    return null;
  },

  async makeCanvas(title, markdown, folder) {
    const source = String(markdown || "");
    const keySection = source.match(/##\s*(?:要点|核心论点|可执行启发)\s*\n([\s\S]*?)(?=\n##\s|$)/);
    const summarySection = source.match(/##\s*概要\s*\n([\s\S]*?)(?=\n##\s|$)/);
    const bulletSource = keySection ? keySection[1] : source;
    const clean = (text) => String(text)
      .replace(/^[-*]\s+/, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`>#]/g, "")
      .trim();
    const bullets = bulletSource.split(/\r?\n/)
      .filter((l) => /^[-*]\s+/.test(l))
      .map(clean)
      .filter((t) => t && !/^打开 Canvas/.test(t))
      .slice(0, 16);
    if (!bullets.length) {
      const fallback = clean(source.replace(/^---[\s\S]*?---/, "")).slice(0, 600);
      if (fallback) bullets.push(fallback);
    }
    const summary = summarySection ? clean(summarySection[1]).slice(0, 700) : "";
    const nid = () => `${CANVAS_PLUGIN_PREFIX}${Math.random().toString(36).slice(2, 10)}`;
    const { nodes, edges } = buildCanvasLayout({ title, summary, bullets, idFactory: nid });
    await ensureFolder(this.app, folder);
    // ③ Canvas 复用：同名画布已存在就在原文件上更新——只换插件节点，用户自己拖上去的节点与坐标保留。
    // 以前每次 uniquePath 都会造「…-拆解 1.canvas」，笔记里的链接还指着旧的那份。
    const basePath = normalizePath(`${folder}/${slug(title)}-拆解.canvas`);
    const existed = this.app.vault.getAbstractFileByPath(basePath);
    if (existed instanceof TFile) {
      const prevText = await this.app.vault.read(existed);
      let prev = null;
      try { prev = JSON.parse(prevText); } catch (e) { prev = null; }
      const mine = mergeCanvas(prev, nodes, edges);
      const keptUser = (prev && Array.isArray(prev.nodes) ? prev.nodes.filter((n) => !isPluginCanvasNode(n)).length : 0);
      await this.app.vault.modify(existed, JSON.stringify(mine, null, 2));
      vnsNotice(keptUser
        ? `已更新 Canvas（保留你加的 ${keptUser} 个节点）：${basePath}`
        : `已更新 Canvas：${basePath}`, 6000);
      return basePath;
    }
    const path = uniquePath(this.app, folder, `${slug(title)}-拆解`).replace(/\.md$/, ".canvas");
    await this.app.vault.create(path, JSON.stringify(mergeCanvas(null, nodes, edges), null, 2));
    vnsNotice(`已生成 Canvas：${path}`, 6000);
    return path;
  },

  async linkCanvasInNote(file, canvasPath) {
    if (!file || !canvasPath) return;
    const link = `[[${canvasPath}|打开 Canvas 白板]]`;
    await this.app.vault.process(file, (data) => {
      if (data.includes(canvasPath)) return data;
      const block = `> [!abstract] Canvas 拆解\n> ${link}`;
      const fmEnd = data.indexOf("\n---", 4);
      if (data.startsWith("---") && fmEnd > 0) {
        const at = fmEnd + 4;
        return data.slice(0, at) + `\n${block}\n` + data.slice(at);
      }
      return `${block}\n\n${data.trimStart()}`;
    });
  },

  async canvasFromActiveNote() {
    const { file } = await this.noteText();
    return this.ensureNoteCanvas(file);
  },

  /* ---------- 拆书 ---------- */
  async distillBookPrompt() {
    new FilePickModal(this.app, BOOK_EXT, (f) => this.distillBook(f).catch((e) => this.fail(e)), "选一本书（md / txt / epub）").open();
  },

  async distillBook(file) {
    if (!this.hasLlm()) throw new Error("拆书需要模型 API Key 或开启 magpie 路由");
    vnsNotice(`读取《${file.basename}》…`);
    let chapters = [];
    if ((file.extension || "").toLowerCase() === "epub") {
      const buf = await this.app.vault.readBinary(file);
      chapters = parseEpub(buf).map((c) => ({ name: `${file.basename} · ${c.name}`, text: c.text }));
    } else {
      const text = await this.app.vault.read(file);
      chapters = splitChapters(text);
      if (!chapters.length) chapters = [{ name: file.basename, text }];
    }
    if (!chapters.length) throw new Error("没能切出章节");
    const outDir = `${this.settings.bookFolder}/${slug(file.basename)}`;
    await ensureFolder(this.app, outDir);
    const index = [`# 《${file.basename}》拆解`, "", `- 章节数：${chapters.length}`, `- 生成时间：${new Date().toLocaleString()}`, "", "## 章节", ""];
    let n = 0;
    for (const ch of chapters) {
      n += 1;
      vnsNotice(`拆解 ${n}/${chapters.length}…`, 1500);
      let md = "";
      try {
        md = await chat(this.settings, [
          { role: "system", content: SYSTEM_BOOK },
          { role: "user", content: `原文（章节：${ch.name}）：\n${ch.text.slice(0, 14000)}\n\n请输出：\n## 一句话总结\n## 核心论点\n（3-5 条，每条附原文关键句）\n## 概念与人物\n## 可执行启发\n（2-4 条）` },
        ], { maxTokens: 2500, tag: "拆书" });
      } catch (e) {
        md = `> 本章摘要生成失败：${e.message}`;
      }
      const head = `---\ntitle: ${fmValue(ch.name)}\nbook: ${fmValue(file.basename)}\nchapter: ${n}\ncreated: ${new Date().toISOString().slice(0, 10)}\ntags:\n  - book-notes\n---\n\n`;
      const path = uniquePath(this.app, outDir, `${pad2(n)} ${slug(ch.name)}`);
      await this.app.vault.create(path, head + md + "\n");
      index.push(`- [[${path.replace(/\.md$/, "")}|${headingOf(ch.name)}]]`);
    }
    await this.app.vault.create(uniquePath(this.app, outDir, "00 索引"), index.join("\n") + "\n");
    vnsNotice(`拆书完成：${outDir}`, 8000);
    this.recordHabit("distill-book");
  },

  /* ---------- OCR ---------- */
  async ocrPrompt() {
    new FilePickModal(this.app, ["png", "jpg", "jpeg", "webp", "gif", "bmp"], (f) => this.ocrImage(f).catch((e) => this.fail(e)), "选一张图片").open();
  },

  ocrFolderPrompt() {
    new VnsFolderPickModal(this.app, (folder) => this.ocrImageFolder(folder).catch((e) => this.fail(e)), "选一个装图片的文件夹").open();
  },

  /** 整个文件夹批量 OCR：逐张出笔记，失败项汇总到诊断日志（1.9.1） */
  async ocrImageFolder(folder) {
    const imgs = ((folder && folder.children) || []).filter((f) => f instanceof TFile && isOcrImageName(f.name));
    if (!imgs.length) { vnsNotice(`「${folder.path || ""}」里没有能识别的图片（png/jpg/webp/gif/bmp）`, 7000); return; }
    const total = imgs.length;
    let ok = 0;
    const failed = [];
    this.setStatusBar(`图片 OCR 0/${total}…`);
    for (let i = 0; i < total; i += 1) {
      const f = imgs[i];
      this.setStatusBar(`图片 OCR ${i + 1}/${total}：${f.name}`);
      try {
        await this.ocrImage(f, { silent: true });
        ok += 1;
      } catch (e) {
        failed.push({ name: f.name, msg: (e && e.message) || String(e) });
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    this.setStatusBar("");
    if (failed.length) {
      vnsLog("批量 OCR 失败：" + failed.map((x) => `${x.name}: ${x.msg}`).join(" | "));
      vnsNotice(`批量 OCR：成功 ${ok} 张，失败 ${failed.length} 张（详情见诊断日志）`, 12000);
    } else {
      vnsNotice(`批量 OCR 完成：${ok} 张都生成了笔记`, 8000);
    }
  },

  async ocrImage(file, opts = {}) {
    const buf = await this.app.vault.readBinary(file);
    const b64 = Buffer.from(buf).toString("base64");
    // 只走本地 OCR（0 token）：1.8.16 起不再有「读不出就发给视觉模型」的付费兜底
    const md = await this.ocrDataUrlLocal(b64);
    if (!md) {
      throw new Error("本地 OCR 没从这张图里读出文字。可以先在 设置 → 转录与环境 → 环境体检与安装 → 本地 OCR 行装一下；"
        + "或者换一张更清晰、字更大的图。");
    }

    await ensureFolder(this.app, this.settings.ocrFolder);
    const head = `---\ntitle: ${fmValue(file.basename)}\nsource: ${fmValue(file.path)}\ntype: ocr\ncreated: ${new Date().toISOString().slice(0, 10)}\ntags:\n  - ocr\n---\n\n![[${file.name}]]\n\n`;
    const path = uniquePath(this.app, this.settings.ocrFolder, `${slug(file.basename)}-OCR`);
    await this.app.vault.create(path, head + md + "\n");
    if (!opts.silent) vnsNotice(`OCR 完成：${path}`, 6000);
    return path;
  }
};
