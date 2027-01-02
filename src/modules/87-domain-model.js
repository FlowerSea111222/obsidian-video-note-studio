/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型）：模型调用（问答 / 测通 / 用量统计）。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsModelDomain = {
  // ── askAboutVideo ──
  async askAboutVideo(presetQuestion) {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    const view = leaf && leaf.view instanceof VideoPlayerView ? leaf.view : null;
    const link = view && view.link;
    if (!link) { vnsNotice("先打开视频播放器并加载一个视频", 5000); return; }
    if (!this.hasLlm()) { vnsNotice("先配置模型（设置 → 模型 API）", 6000); return; }

    const go = async (q) => {
      if (!q) return;
      this.setStatus && this.setStatus("正在就视频提问…");
      vnsNotice("正在读逐字稿并回答…", 3000);
      try {
        const data = await this.loadPanelData(link);
        const rows = (data && data.transcript) || [];
        let material = rows.map(([t, s]) => `[${fmtTime(t)}] ${s}`).join("\n");
        if (!material) {
          const bound = this.lookupNote(link.url);
          const f = bound ? this.app.vault.getAbstractFileByPath(bound) : null;
          if (f instanceof TFile) material = (await this.app.vault.cachedRead(f)).slice(0, 24000);
        }
        if (!material) { vnsNotice("这个视频还没有逐字稿：先生成笔记（会顺带存逐字稿）", 8000); return; }
        // ⑥ 长逐字稿只挑和问题相关的段：按问题里的词给每行打分，带上前后各一行上下文
        if (rows.length && material.length > 9000) {
          material = pickRelevantTranscript(rows, q);
          if (!material) material = rows.map(([t, s]) => `[${fmtTime(t)}] ${s}`).join("\n").slice(0, 26000);
        }
        // ④ 稳定内容（逐字稿）放前面、问题放最后：同一视频连续提问时前缀一致，服务商的自动前缀缓存能命中
        const ans = await chat(this.settings, [
          { role: "system", content: SYSTEM_ASK },
          { role: "user", content: `标题：${link.title || link.id}\n\n逐字稿：\n${material.slice(0, 26000)}` },
          { role: "user", content: `问题：${q}` },
        ], { model: this.settings.noteModel, maxTokens: 2000, temperature: 0.2, tag: "视频提问" });
        const text = String(ans || "").trim() || "（模型没有返回内容）";
        await this.showAnswer(link, q, text);
      } catch (e) {
        vnsNotice(`提问失败：${(e && e.message) || e}`, 9000);
      }
    };

    if (presetQuestion) return go(presetQuestion);
    new UrlModal(this.app, (q) => go(q), "", `就「${String(link.title || link.id).slice(0, 20)}」提问`, "提问").open();
  },

  // ── showAnswer ──
  async showAnswer(link, question, answer) {
    const modal = new Modal(this.app);
    modal.titleEl.setText("视频问答");
    const c = modal.contentEl;
    c.createEl("h3", { text: question });
    const body = c.createDiv({ cls: "vns-doc-body" });
    await MarkdownRenderer.render(this.app, answer, body, "", this);
    const row = c.createDiv({ cls: "vns-doc-row" });
    const b1 = row.createEl("button", { cls: "vns-btn mod-cta", text: "插入到笔记" });
    b1.onclick = async () => {
      try {
        await this.insertIntoActiveNote(`### 问：${question}\n\n${answer}\n`, link);
        vnsNotice("已插入笔记", 4000);
        modal.close();
      } catch (e) { vnsNotice(`插入失败：${(e && e.message) || e}`, 6000); }
    };
    const b2 = row.createEl("button", { cls: "vns-btn", text: "关闭" });
    b2.onclick = () => modal.close();
    modal.open();
  },

  // ── ensureModel ──
  ensureModel() {
    if (this.hasLlm()) return Promise.resolve(true);
    return new Promise((resolve) => {
      new VnsModelSetupModal(this.app, this, (ok) => resolve(!!ok)).open();
    });
  },

  // ── stampNoteCost ──
  async stampNoteCost(filePath, startedAt, tokBefore) {
    try {
      const secs = Math.max(0, Math.round((Date.now() - (startedAt || Date.now())) / 1000));
      if (!filePath || secs < 3) return;
      const af = this.app.vault.getAbstractFileByPath(normalizePath(filePath));
      if (!(af instanceof TFile)) return;
      const data = await this.app.vault.read(af);
      if (data.includes("本次生成")) return;   // 重新生成时不重复写
      let used = 0;
      let hitPct = -1;
      const tot = (this.settings.tokenUsage || {}).total || {};
      if (tokBefore) {
        const now = (Number(tot.input || 0) + Number(tot.output || 0));
        const before = (Number(tokBefore.input || 0) + Number(tokBefore.output || 0));
        used = Math.max(0, now - before);
        const inpNow = Number(tot.input || 0) - Number(tokBefore.input || 0);
        const cachedNow = Number(tot.cached || 0) - Number(tokBefore.cached || 0);
        if (inpNow > 0) hitPct = Math.round((Math.max(0, cachedNow) / inpNow) * 100);
      }
      const mins = Math.floor(secs / 60);
      const dur = mins ? `${mins} 分 ${secs % 60} 秒` : `${secs} 秒`;
      const tok = used > 0 ? ` · 约 ${used.toLocaleString()} token` : "";
      // 缓存命中率写进成本行（1.8.1）：用户能直接看到「提示词缓存有没有生效」
      const cache = hitPct >= 0 ? ` · 缓存命中 ${hitPct}%` : "";
      const line = `> [!vns-summary]- 本次生成：用时 ${dur}${tok}${cache}｜想重来：在播放器里再点一次「生成笔记」`;
      // 放在正文最底部：顶部只留模板产出，成本信息当脚注看（用户 2026-12-12 要求）
      const lines = data.split("\n");
      while (lines.length && String(lines[lines.length - 1]).trim() === "") lines.pop();
      lines.push("", line, "");
      await this.app.vault.modify(af, lines.join("\n"));
    } catch (e) { console.debug("[vns] 写成本行失败", e && e.message); }
  },

  // ── progressReporter ──
  progressReporter(opts) {
    const fn = opts && opts.onProgress;
    return (ev) => { try { if (typeof fn === "function") fn(ev); } catch (e) { /* ignore */ } };
  },


  // ── 本地模型目录与管理（任务槽位：转写 / OCR / PDF）─
  // 目录只是数据；网络失败沿用缓存或内置；任何目录更新都不会改用户显式选择（settings.localModelSelected / whisperCppModel）。
  async loadLocalModels(force) {
    const cache = this._localModelCache;
    const raw = typeof this._rawData === "object" ? this._rawData : null;
    const cached = (raw && raw.localModelCatalogCache) || (this.settings && this.settings.localModelCatalogCache);
    const rawKey = JSON.stringify(cached || null);
    if (!force && cache && cache.rawKey === rawKey) return cache.data;
    const merged = localCatalogMerge(LOCAL_MODEL_CATALOG_BUILTIN, cached);
    this._localModelCache = { rawKey, data: merged };
    this._localCatalogUpdatedAt = merged.updatedAt;
    return merged;
  },

  async refreshLocalModels(force) {
    const url = String((this.settings && this.settings.localModelCatalogUrl) || "").trim();
    const prev = await this.loadLocalModels();
    const prevRec = (id) => { const t = localCatalogTask(prev, id); const best = ((t && t.families) || []).flatMap((f) => f.models || []).find((m) => m.id); return best && best.id; };
    if (!force && this._localCatalogFetchedAt && Date.now() - this._localCatalogFetchedAt < 10 * 60 * 1000) return { ok: true, source: "throttle", catalog: prev };
    if (!url) return { ok: false, source: "builtin", catalog: prev, error: "尚未配置本地模型目录地址，使用内置目录" };
    try {
      const res = await requestUrlTimeout({ url, method: "GET", throw: false, headers: { Accept: "application/json" } }, 8000);
      if (!res || res.status >= 400) throw new Error("HTTP " + ((res && res.status) || "无响应"));
      let data = null;
      try { data = res.json || JSON.parse(res.text || "{}"); } catch (e) { data = null; }
      const merged = localCatalogMerge(LOCAL_MODEL_CATALOG_BUILTIN, data);
      this._localModelCache = { rawKey: JSON.stringify(merged), data: merged };
      this._localCatalogSource = "remote";
      this._localCatalogFetchedAt = Date.now();
      if (this._rawData && typeof this._rawData === "object") { this._rawData.localModelCatalogCache = merged; if (typeof this.saveData === "function") { try { await this.saveData(this._rawData); } catch (e) { /* ignore */ } } }
      return { ok: true, source: "remote", catalog: merged, prevRecommended: prevRec("transcribe") };
    } catch (e) {
      this._localCatalogFetchedAt = Date.now();
      this._localCatalogSource = null;
      const used = await this.loadLocalModels(true);
      return { ok: false, source: (this._rawData && this._rawData.localModelCatalogCache) ? "cache" : "builtin", catalog: used, error: (e && e.message) || String(e) };
    }
  },

  /** 推荐 / 候选的统一视图：给设置页与测试用纯数据，不写任何设置。 */
  async collectLocalModels(opts) {
    if (!this._localCatalogFetchedAt) { try { await this.refreshLocalModels(false); } catch (e) { /* 失败沿用缓存/内置 */ } }
    const catalog = await this.loadLocalModels();
    const o = opts || {};
    const s = this.settings || {};
    let hw = this._localHardware;
    if (!hw) {
      const os = nodeOs || { platform: () => "", arch: () => "", totalmem: () => 0 };
      const platform = String(os.platform());
      const arch = String(os.arch());
      hw = { cpu: true, metal: platform === "darwin" && (arch === "arm64" || arch === "aarch64"), cuda: false, ramGB: Math.round((Number(os.totalmem ? os.totalmem() : 0) / (1024 * 1024 * 1024)) * 10) / 10, gpuName: "" };
    }
    const hardwareText = localModelHardwareLabel(hw);
    const foundModels = typeof this.whisperCppFindExes === "function" ? (this.whisperCppFindExes() || []) : [];
    const installedModelPaths = typeof this.whisperCppFindModels === "function" ? (this.whisperCppFindModels() || []) : [];
    const explicitExe = !!String(s.whisperCppExe || "").trim();
    const explicitModel = localModelExplicit(s.whisperCppModel);
    const selectedMap = (s.localModelSelected && typeof s.localModelSelected === "object") ? s.localModelSelected : {};
    const selTrans = String(selectedMap.transcribe || (s.localWhisperEngine === "whisper.cpp" ? "whisper.cpp" : ""));
    const tasks = [];
    for (const task of (catalog.tasks || [])) {
      const families = Array.isArray(task.families) ? task.families : [];
      const candidates = [];
      for (const fam of families) {
        for (const m of (fam.models || [])) {
          const isWeights = !m.statusOnly;
          let usable = false, status = "未安装", canInstall = false;
          if (task.id === "transcribe" && fam.id === "whisper.cpp") {
            const modelPath = this.localModelPathFor(m);
            const installed = installedModelPaths.some((p) => String(p).toLowerCase().endsWith(String(m.id).toLowerCase())) || (modelPath && nodeFs ? nodeFs.existsSync(modelPath) : false);
            const exeReady = foundModels.length > 0 || explicitExe;
            usable = installed && exeReady;
            status = installed ? (exeReady ? "已安装，可切换" : "已安装，需要 whisper-cli") : (exeReady ? "未安装（可点下载）" : "未安装（先安装 whisper-cli）");
            canInstall = !!m.download && !!m.download.url && !installed;
          } else if (task.id === "transcribe" && fam.id === "faster-whisper") {
            usable = typeof this.localModelDirReady === "function" ? !!this.localModelDirReady(m.id) : false;
            status = usable ? "已下载（默认引擎）" : "未下载（可用现有安装向导下载）";
          } else if (task.id === "ocr") {
            usable = fam.id === "rapidocr" && typeof this.checkAsrDeps === "function" ? !!(this.checkAsrDeps() && this.checkAsrDeps().localocr) : false;
            status = usable ? "已启用" : "可选扩展（按需安装）";
          } else if (task.id === "pdf" && fam.id === "pdfjs") {
            usable = true; status = "内置可用";
          }
          const selected = task.id === "transcribe" ? (fam.id === "whisper.cpp" ? (explicitModel && m.localFile && String(s.whisperCppModel).toLowerCase().endsWith(String(m.id).toLowerCase())) : (!!selTrans ? selTrans === fam.id && String(s.asrModel || "small") === m.id : s.localWhisperEngine !== "whisper.cpp" && String(s.asrModel || "small") === m.id)) : (selectedMap[task.id] === m.id);
          candidates.push(Object.assign({}, m, { usable, status, canInstall, installed: usable, selected, family: fam.id, engineLabel: fam.label }));
        }
        if (task.id === "transcribe" && fam.id === "whisper.cpp" && explicitModel && !families.some((ff) => (ff.models || []).some((mm) => mm.id === String(s.whisperCppModel).replace(/^.*[\\/]/, "")))) {
          candidates.push({ id: String(s.whisperCppModel).replace(/^.*[\\/]/, ""), family: "whisper.cpp", label: "手动指定的 GGML：" + String(s.whisperCppModel).replace(/^.*[\\/]/, ""), usable: installedModelPaths.includes(String(s.whisperCppModel)), status: "手动路径（不会被目录覆盖）", selected: true, deprecated: false, manual: true });
        }
      }
      const rec = localModelRecommend(task, candidates, { hardware: hw });
      for (const cand of candidates) if (rec && cand.id === rec.id && cand.family === rec.family) cand.recommended = true;
      let cur = candidates.find((c) => c.selected);
      if (!cur && task.id === "transcribe" && String(s.localWhisperEngine || "") === "whisper.cpp" && explicitModel) cur = candidates.find((c) => c.manual) || null;
      if (!cur && task.id === "transcribe" && String(s.localWhisperEngine || "") !== "whisper.cpp") cur = candidates.find((c) => c.family === "faster-whisper" && String(s.asrModel || "small") === c.id) || null;
      const explicitSel = task.id === "transcribe" ? (explicitModel || explicitExe || s.localWhisperEngine === "whisper.cpp" || !!selectedMap.transcribe) : !!selectedMap[task.id];
      let notice = explicitSel && rec && cur && cur.id !== rec.id ? localModelUpdateNotice(cur.id, rec.id) : "";
      if (explicitSel && rec && !cur) notice = "显式选择了该引擎，但还没有选定可用模型；可点目录候选的「使用此模型」或下载推荐模型（仅提示，不自动切换）";
      const langHint = task.id === "transcribe" && rec ? localModelLanguageHint(rec, s.whisperCppLanguage || "") : "";
      tasks.push({
        id: task.id, label: task.label, recommended: rec ? rec.label : "", recommendedId: rec ? rec.id : "", current: cur ? cur.label : "", currentId: cur ? cur.id : "",
        locked: explicitSel, explicit: explicitSel, candidates, notice, advice: (langHint || "") + (o.force ? "（已重新扫描本机）" : ""),
      });
    }
    const srcLast = this._localCatalogSource || ((this._rawData && this._rawData.localModelCatalogCache) ? "cache" : "builtin");
    const data = { catalog: { updatedAt: catalog.updatedAt, name: catalog.name, source: srcLast }, hardware: hardwareText, tasks };
    this._localModelsData = data;
    return data;
  },

  /** 用户显式选用某个 whisper.cpp GGML 模型：立即从候选里找目录中的本地路径并写入固定值；不改其它引擎。 */
  async selectLocalModel(candidateId) {
    const data = await this.collectLocalModels();
    const trans = (data.tasks || []).find((t) => t.id === "transcribe");
    const cand = trans && (trans.candidates || []).find((c) => c.id === candidateId);
    if (!cand || cand.family !== "whisper.cpp") return { ok: false, error: "未找到可切换的 whisper.cpp 候选模型" };
    const found = typeof this.whisperCppFindModels === "function" ? (this.whisperCppFindModels() || []) : [];
    let path = found.find((p) => String(p).toLowerCase().endsWith(String(candidateId).toLowerCase()));
    if (!path && cand.download && cand.localFile) { const expected = this.localModelPathFor(cand); if (expected && nodeFs && nodeFs.existsSync(expected)) path = expected; }
    if (!path) return { ok: false, error: "该模型尚未下载到本机；请先点「下载目录模型」或手动放置" };
    this.settings.whisperCppModel = path;
    this.settings.localWhisperEngine = "whisper.cpp";
    this.settings.cloudAsrEngine = this.settings.cloudAsrEngine === "cloud" ? "cloud" : "local";
    if (!this.settings.localModelSelected || typeof this.settings.localModelSelected !== "object") this.settings.localModelSelected = {};
    this.settings.localModelSelected.transcribe = "whisper.cpp";
    try { await this.saveSettings(); } catch (e) { /* ignore */ }
    this._wcppModelsCache = null;
    return { ok: true, path, id: candidateId };
  },

  /** 主动下载目录中的某个本地模型（只接受 http(s) + 权重扩展名；大小/校验按目录声明执行；不覆盖已有文件）。 */
  async downloadLocalModel(candidateId) {
    const data = await this.collectLocalModels();
    const cand = (data.tasks || []).flatMap((t) => t.candidates || []).find((c) => c.id === candidateId);
    if (!cand) return { ok: false, error: "目录里没有这个候选模型" };
    if (cand.manual) return { ok: false, error: "手动路径模型不需要下载" };
    if (cand.family === "faster-whisper") return { ok: false, error: "faster-whisper 模型请用现有安装向导下载" };
    if (cand.family !== "whisper.cpp") return { ok: false, error: "该候选暂不支持在此下载" };
    if (cand.statusOnly || !cand.download) return { ok: false, error: "该候选没有可用的目录下载地址" };
    const bad = localModelValidDownload(cand.download);
    if (bad) return { ok: false, error: bad };
    if (typeof requestUrlTimeout !== "function") return { ok: false, error: "当前环境不支持下载" };
    const dir = (cand.localFile && this.localModelPathFor(cand)) ? (nodePath && nodePath.dirname ? nodePath.dirname(this.localModelPathFor(cand)) : "") : (nodePath && nodePath.join(nodeOs.homedir(), ".vns", "whisper-cpp", "models"));
    if (!dir || !nodeFs) return { ok: false, error: "当前环境不能访问本地磁盘" };
    try { nodeFs.mkdirSync(dir, { recursive: true }); } catch (e) { /* 下面的 exists 检查兜底 */ }
    const dest = nodePath.join(dir, candidateId);
    if (nodeFs.existsSync(dest)) {
      const info = await this._localModelFileIntegrity(cand, dest);
      if (info.error) return { ok: false, error: "已存在同名文件但不是完整可用的模型：" + info.error };
      return { ok: true, path: dest, bytes: info.size || 0, existing: true };
    }
    try {
      const used = nodeFs.statfsSync ? nodeFs.statfsSync(dir) : null;
      if (used && typeof cand.download.sizeBytes === "number" && cand.download.sizeBytes > 0) {
        const free = Number(used.bavail || 0) * Number(used.bsize || 0);
        if (free > 0 && free < cand.download.sizeBytes * 1.05) return { ok: false, error: "磁盘剩余空间不足（约需 " + Math.ceil(cand.download.sizeBytes / 1048576) + " MB）" };
      }
    } catch (e) { /* 无 statfs 的平台跳过空间预检，下载后由完整性检查兜底 */ }
    const res = await requestUrlTimeout({ url: cand.download.url, method: "GET", throw: false, headers: { Accept: "application/octet-stream" } }, 30 * 60 * 1000);
    if (!res || res.status >= 400) return { ok: false, error: "下载失败：HTTP " + ((res && res.status) || "无响应") };
    const bytes = typeof res.arrayBuffer === "function" ? new Uint8Array(await res.arrayBuffer()) : (typeof res.text === "string" ? null : null);
    if (!bytes) return { ok: false, error: "下载失败：无法读取响应内容" };
    const tmp = dest + ".vns-part";
    nodeFs.writeFileSync(tmp, Buffer.from(bytes));
    const { createHash } = require("crypto");
    const got = createHash("sha256").update(Buffer.from(bytes)).digest("hex");
    const problem = localModelIntegrity(cand.download, { sha256: got, size: bytes.length });
    if (problem) { try { nodeFs.unlinkSync(tmp); } catch (e) { /* ignore */ } return { ok: false, error: problem }; }
    nodeFs.renameSync(tmp, dest);
    this._wcppModelsCache = null;
    return { ok: true, path: dest, bytes: bytes.length };
  },

  localModelPathFor(model) {
    if (!model || !model.localFile) return "";
    const home = nodeOs && nodeOs.homedir ? nodeOs.homedir() : "";
    const rel = String(model.localFile).replace(/^~[\\/]/, "");
    return nodePath && nodePath.join ? nodePath.join(home, rel) : rel;
  },

  async _localModelFileIntegrity(cand, dest) {
    try {
      const buf = nodeFs.readFileSync(dest);
      let got = "";
      if (cand.download && cand.download.sha256) { const { createHash } = require("crypto"); got = createHash("sha256").update(buf).digest("hex"); }
      return { error: localModelIntegrity(cand.download, { sha256: got, size: buf.length }), size: buf.length };
    } catch (e) { return { error: (e && e.message) || "读取失败" }; }
  },

  // ── fetchMagpieModels ──
  async fetchMagpieModels() {
    const base = (this.settings.magpieBaseUrl || "http://127.0.0.1:3425/v1").replace(/\/+$/, "");
    const res = await requestUrlTimeout({ url: `${base}/models`, method: "GET", throw: false }, 10000);
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    const data = res.json || JSON.parse(res.text || "{}");
    return (data.data || []).map((m) => m.id).filter(Boolean).sort();
  },

  // ── 模型目录（models.json，可更新）──
  // 目录只是数据：拉取失败继续用上次成功缓存/内置副本；不后台定时、不自动改用户已选的模型。
  async loadModelCatalog() {
    const raw = (this._rawData && typeof this._rawData === "object") ? this._rawData : null;
    if (this._modelCatalogRaw === raw && this.modelCatalog) return this.modelCatalog;
    let cached = raw ? raw.modelCatalogCache : (this.settings && this.settings.modelCatalogCache);
    if (typeof cached === "string") { try { cached = JSON.parse(cached); } catch (e) { cached = null; } }
    this._modelCatalogRaw = raw;
    this.modelCatalog = cached && typeof cached === "object" && !Array.isArray(cached) ? catalogMerge(MODEL_CATALOG_BUILTIN, cached) : MODEL_CATALOG_BUILTIN;
    return this.modelCatalog;
  },

  async refreshModelCatalog() {
    const url = String((this.settings && this.settings.modelCatalogUrl) || "").trim();
    await this.loadModelCatalog();
    let cached = (this._rawData && this._rawData.modelCatalogCache) || (this.settings && this.settings.modelCatalogCache);
    if (typeof cached === "string") { try { cached = JSON.parse(cached); } catch (e) { cached = null; } }
    if (!url) return { ok: false, source: "builtin", catalog: this.modelCatalog, error: "尚未配置目录地址，使用内置目录" };
    try {
      const res = await requestUrlTimeout({ url, method: "GET", throw: false, headers: { Accept: "application/json" } }, 8000);
      if (!res || res.status >= 400) throw new Error(`HTTP ${(res && res.status) || "无响应"}`);
      let data = null;
      try { data = res.json || JSON.parse(res.text || "{}"); } catch (e) { data = null; }
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("目录格式无效");
      const merged = catalogMerge(MODEL_CATALOG_BUILTIN, data);
      this.modelCatalog = merged;
      if (this._rawData && typeof this._rawData === "object") {
        this._rawData.modelCatalogCache = merged;
        this._rawData.modelCatalogFetchedAt = Date.now();
        this._modelCatalogRaw = this._rawData;
        if (typeof this.saveData === "function") { try { await this.saveData(this._rawData); } catch (e) { /* 缓存失败不影响本次使用 */ } }
      } else if (this.settings) this.settings.modelCatalogCache = merged;
      return { ok: true, source: "remote", catalog: merged };
    } catch (e) {
      this.modelCatalog = cached && typeof cached === "object" && !Array.isArray(cached) ? catalogMerge(MODEL_CATALOG_BUILTIN, cached) : MODEL_CATALOG_BUILTIN;
      return { ok: false, source: cached ? "cache" : "builtin", catalog: this.modelCatalog, error: (e && e.message) || String(e) };
    }
  },

  /** 有效模型：显式指定优先；自动/留空从目录与实时可用列表挑选。 */
  effectiveModel(settingKey) {
    const task = Object.keys(MODEL_SETTING_KEY).find((t) => MODEL_SETTING_KEY[t] === settingKey) || "chat";
    const svc = catalogModelService(this.settings);
    const live = svc === "magpie" ? (this.magpieModels || []) : (this._llmModels || []);
    return resolveEffectiveModel(this.settings, settingKey, task, this.modelCatalog || MODEL_CATALOG_BUILTIN, live);
  },

  /** 设置页「刷新可用模型」按钮：拉 /models 实时列表并作为可用性依据（不发送任何生成请求）。
   * 直连 → fetchLlmModels（s.llmBaseUrl / 已保存的 Key）；magpie → fetchMagpieModels。 */
  async refreshLiveModels({ fetchLlmModels, fetchMagpieModels } = {}) {
    const on = !!this.settings.magpieEnabled;
    const list = on ? (typeof fetchMagpieModels === "function" ? await fetchMagpieModels() : await this.fetchMagpieModels())
      : (typeof fetchLlmModels === "function" ? await fetchLlmModels(this.settings) : []);
    const ids = Array.from(new Set((Array.isArray(list) ? list : []).map((x) => (typeof x === "string" ? x : (x && (x.id || x.name)) || "")).filter(Boolean))).sort();
    if (on) this.magpieModels = ids; else this._llmModels = ids;
    return ids;
  },
};