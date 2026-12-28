/* 领域方法拆分（从 src/main.js 的 VideoNoteStudio 拆出，统一挂回原型）：知识库（索引 / 向量 / 检索 / 问答）。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsKbDomain = {
  // ── kbIndexPath ──
  kbIndexPath() { return ".vns/kb-index.json"; },

  // ── kbIsMediaNote ──
  kbIsMediaNote(fm) {
    return !!(fm && (fm.source || fm.douyin_id || fm.bvid || fm.platform));
  },

  // ── kbLoadIndex ──
  async kbLoadIndex() {
    if (this._kbIndexMem) return this._kbIndexMem;
    try {
      const adapter = this.app.vault.adapter;
      const path = this.kbIndexPath();
      if (!adapter || !(await adapter.exists(path))) return null;
      const raw = await adapter.read(path);
      const data = JSON.parse(raw);
      if (!data || data.v !== KB_INDEX_V || !data.docs || typeof data.docs !== "object") return null;
      this._kbIndexMem = data;
      return data;
    } catch (e) { return null; }
  },

  // ── kbSaveIndex ──
  async kbSaveIndex(index) {
    this._kbIndexMem = index || null;
    try {
      const adapter = this.app.vault.adapter;
      if (!adapter) return;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(this.kbIndexPath(), JSON.stringify(index));
    } catch (e) { console.debug("[vns] 知识库索引保存失败", e && e.message); }
  },

  // ── kbSyncIndex ──
  async kbSyncIndex(opts) {
    opts = opts || {};
    const force = !!opts.force;
    const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    const t0 = Date.now();
    let index = force ? null : await this.kbLoadIndex();
    if (!index) index = { v: KB_INDEX_V, built: 0, docs: {} };
    const docs = index.docs;
    let changed = 0;
    let removed = 0;
    let readCount = 0;

    // ---- 1) 视频笔记 ----
    let files = [];
    try { files = this.app.vault.getMarkdownFiles() || []; } catch (e) { files = []; }
    const metaOf = (f) => {
      try { return this.app.metadataCache.getFileCache(f)?.frontmatter || null; } catch (e) { return null; }
    };
    const includeAll = !!this.settings.kbIncludeAll;
    const todo = [];
    const seenNote = new Set();
    for (const f of files) {
      if (!f || !f.path || f.path.startsWith(".vns/")) continue;
      const fm = metaOf(f);
      const isMedia = this.kbIsMediaNote(fm);
      if (!isMedia && !includeAll) continue;
      if (!kbPathAllowed(f.path, this.settings.kbFolders, this.settings.kbExcludeFolders)) continue;
      const docId = "n:" + f.path;
      seenNote.add(docId);
      const st = f.stat || {};
      const sig = `${Math.floor(Number(st.mtime) || 0)}:${Number(st.size) || 0}`;
      const prev = docs[docId];
      const course = String(fm?.课程 || fm?.course || "").trim();
      if (!force && prev && prev.kind === "note" && (prev.course || "") === course && prev.sig === sig && (prev.media !== false) === isMedia) continue;
      todo.push({ docId, f, fm, sig, isMedia, course });
    }
    for (const docId of Object.keys(docs)) {
      if (docId.startsWith("n:") && !seenNote.has(docId)) { delete docs[docId]; removed += 1; }
    }
    if (onProgress) onProgress({ phase: "notes", done: 0, total: todo.length });
    for (let i = 0; i < todo.length; i += 16) {
      const batch = todo.slice(i, i + 16);
      const loaded = await Promise.all(batch.map(async (it) => {
        let text = "";
        try { text = await this.app.vault.cachedRead(it.f); }
        catch (e) { try { text = await this.app.vault.read(it.f); } catch (e2) { text = ""; } }
        return { it, text };
      }));
      for (const row of loaded) {
        const it = row.it;
        const fm = it.fm || {};
        let url = String(fm.source || "").trim();
        if (!url && fm.douyin_id) url = `https://www.douyin.com/video/${String(fm.douyin_id)}`;
        const platformCode = String(fm.platform || (url ? platformOf({ url }) : "") || "");
        docs[it.docId] = {
          kind: "note",
          media: !!it.isMedia,
          sig: it.sig,
          title: String(fm.title || it.f.basename || it.f.path || ""),
          path: it.f.path,
          course: it.course,
          url,
          platform: kbPlatformLabel(platformCode),
          author: String(fm.author || ""),
          chunks: kbChunkMarkdown(row.text, { maxChars: KB_CHUNK_CHARS }),
        };
        readCount += 1;
        changed += 1;
      }
      if (onProgress) onProgress({ phase: "notes", done: readCount, total: todo.length });
      if (i + 16 < todo.length) await new Promise((r) => setTimeout(r, 0));
    }

    // ---- 2) 面板逐字稿（.vns/panels/*.json，含概要 / 逐字稿） ----
    const adapter = this.app.vault.adapter;
    let panelFiles = [];
    const pdir = this.panelCacheDir();
    try {
      if (adapter && adapter.list) {
        const listed = await adapter.list(pdir);
        panelFiles = (listed && listed.files ? listed.files : []).filter((x) => /\.json$/i.test(x));
      }
    } catch (e) { panelFiles = []; }
    const urlToNote = new Map();
    for (const d of Object.values(docs)) {
      if (d && d.kind === "note" && d.url) {
        const key = canonicalUrl(d.url);
        if (key && !urlToNote.has(key)) urlToNote.set(key, d);
      }
    }
    const seenPanel = new Set();
    const panelCands = [];
    let panelDone = 0;
    const tickPanel = () => {
      panelDone += 1;
      if (onProgress) onProgress({ phase: "panels", done: panelDone, total: panelFiles.length });
    };
    if (onProgress && panelFiles.length) onProgress({ phase: "panels", done: 0, total: panelFiles.length });
    for (const pf of panelFiles) {
      const base = String(pf).split(/[\\/]/).pop().replace(/\.json$/i, "");
      const docId = "t:" + base;
      seenPanel.add(docId);
      let sig = "";
      try {
        const st = adapter.stat ? await adapter.stat(pf) : null;
        if (st && (st.mtime || st.size)) sig = `${Math.floor(Number(st.mtime) || 0)}:${Number(st.size) || 0}`;
      } catch (e) { sig = ""; }
      const prev = docs[docId];
      if (!force && sig && prev && prev.kind === "transcript" && prev.sig === sig) {
        panelCands.push({ docId, doc: prev });
        tickPanel();
        continue;
      }
      let raw = "";
      try { raw = await adapter.read(pf); } catch (e) { raw = ""; }
      let data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
      if (!data || typeof data !== "object") { tickPanel(); continue; }
      if (!sig) sig = `${Number(data.updated) || 0}:${raw.length}`;
      if (!force && prev && prev.kind === "transcript" && prev.sig === sig && prev.url === String(data.url || "")) {
        panelCands.push({ docId, doc: prev });
        tickPanel();
        continue;
      }
      const url = String(data.url || "");
      const noteDoc = url ? urlToNote.get(canonicalUrl(url)) : null;
      const chunks = [];
      const overview = String(data.overview || "").trim();
      if (overview) chunks.push({ heading: "概要", text: overview });
      if (Array.isArray(data.transcript) && data.transcript.length) {
        for (const ch of kbChunkTranscript(data.transcript, { maxChars: KB_TRANSCRIPT_CHARS })) {
          if (ch && ch.text) chunks.push(ch);
        }
      }
      if (chunks.length) {
        panelCands.push({
          docId,
          doc: {
            kind: "transcript",
            sig,
            title: String(data.title || (noteDoc && noteDoc.title) || base),
            path: (noteDoc && noteDoc.path) || "",
            url,
            platform: kbPlatformLabel(platformOf({ url }) || ""),
            author: (noteDoc && noteDoc.author) || "",
            chunks,
          },
        });
      }
      tickPanel();
    }
    // 同一个 url 可能有两个面板文件（历史上按 id 存的与按链接存的，内容重复）：只保留内容更全的一份
    const panelGroups = new Map();
    for (const c of panelCands) {
      const key = c.doc.url ? canonicalUrl(c.doc.url) : ("doc:" + c.docId);
      if (!panelGroups.has(key)) panelGroups.set(key, []);
      panelGroups.get(key).push(c);
    }
    for (const group of panelGroups.values()) {
      group.sort((a, b) => {
        const ca = (a.doc.chunks || []).length;
        const cb = (b.doc.chunks || []).length;
        if (cb !== ca) return cb - ca;
        const sa = Number(String(a.doc.sig || "").split(":")[0]) || 0;
        const sb = Number(String(b.doc.sig || "").split(":")[0]) || 0;
        if (sb !== sa) return sb - sa;
        return String(a.docId).length - String(b.docId).length || String(a.docId).localeCompare(String(b.docId));
      });
      const winner = group[0];
      // 面板可能未变，但关联笔记已移动或修改了课程属性。
      const note = winner.doc.url && urlToNote.get(canonicalUrl(winner.doc.url));
      winner.doc = { ...winner.doc, path: note?.path || "", course: note?.course || "" };
      const prevJson = docs[winner.docId] ? JSON.stringify(docs[winner.docId]) : "";
      const nextJson = JSON.stringify(winner.doc);
      if (prevJson !== nextJson) { docs[winner.docId] = winner.doc; changed += 1; }
      for (const c of group) {
        if (c !== winner && docs[c.docId]) { delete docs[c.docId]; changed += 1; }
      }
    }
    for (const docId of Object.keys(docs)) {
      if (docId.startsWith("t:") && !seenPanel.has(docId)) { delete docs[docId]; removed += 1; }
    }

    if (force || changed || removed || !index.built) {
      index.built = Date.now();
      index.v = KB_INDEX_V;
      await this.kbSaveIndex(index);
    }
    const stats = kbIndexStats(index);
    stats.rebuilt = changed;
    stats.removed = removed;
    stats.ms = Date.now() - t0;
    return stats;
  },

  // ── kbVectorPath ──
  kbVectorPath() { return ".vns/kb-vectors.json"; },

  // ── kbEmbedConfig ──
  kbEmbedConfig() {
    const s = this.settings || {};
    const useMagpie = !!s.magpieEnabled;
    const base = useMagpie ? (s.magpieBaseUrl || "http://127.0.0.1:3425/v1") : (s.llmBaseUrl || "");
    const headers = { "Content-Type": "application/json" };
    if (!useMagpie && s.llmApiKey) headers.Authorization = "Bearer " + s.llmApiKey;
    const model = String(s.kbEmbedModel || (useMagpie ? (s.magpieModel || "") : (s.noteModel || s.llmModel || ""))).trim();
    return { base: String(base || "").replace(/\/+$/, ""), headers, model, useMagpie };
  },

  // ── kbEmbedTexts ──
  async kbEmbedTexts(texts) {
    const list = (texts || []).map((t) => String(t || "").slice(0, 1600)).filter(Boolean);
    if (!list.length) return [];
    const cfg = this.kbEmbedConfig();
    if (!cfg.model) throw new Error("没有可用的向量模型（设置里填「知识库：向量模型」）");
    let timer = null;
    const res = await Promise.race([
      requestUrl({
        url: `${cfg.base}/embeddings`, method: "POST", throw: false, headers: cfg.headers,
        body: JSON.stringify({ model: cfg.model, input: list }),
      }),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("向量接口超时（60s）")), 60000); }),
    ]).finally(() => { if (timer) clearTimeout(timer); });
    if (res.status >= 400) throw new Error(`向量接口 ${res.status}: ${String(res.text || "").slice(0, 140)}`);
    const data = res.json || JSON.parse(res.text || "{}");
    const arr = Array.isArray(data.data) ? data.data : [];
    return list.map((_, i) => {
      const row = arr.find((d) => Number(d && d.index) === i) || arr[i];
      const e = row && row.embedding;
      if (!Array.isArray(e) || !e.length) throw new Error("向量接口返回格式不对（缺少 data[].embedding）");
      return e.map(Number);
    });
  },

  // ── kbLoadVectors ──
  async kbLoadVectors() {
    if (this._kbVecMem) return this._kbVecMem;
    try {
      const adapter = this.app.vault.adapter;
      const path = this.kbVectorPath();
      if (!adapter || !(await adapter.exists(path))) return { v: 1, model: "", items: {} };
      const data = JSON.parse(await adapter.read(path));
      if (!data || data.v !== 1 || !data.items || typeof data.items !== "object") return { v: 1, model: "", items: {} };
      this._kbVecMem = data;
      return data;
    } catch (e) { return { v: 1, model: "", items: {} }; }
  },

  // ── kbSaveVectors ──
  async kbSaveVectors(store) {
    this._kbVecMem = store;
    try {
      const adapter = this.app.vault.adapter;
      if (!adapter) return;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(this.kbVectorPath(), JSON.stringify(store));
    } catch (e) { console.debug("[vns] 知识库向量保存失败", e && e.message); }
  },

  // ── kbEnsureVectors ──
  async kbEnsureVectors(chunks, scoped = false) {
    if (this._kbEmbedDown && Date.now() < Number(this._kbEmbedDown.until || 0)) {
      // 冷却期内的「跳过」不是新的失败：标上 cooling，调用方不要再退避续期
      const err = new Error(this._kbEmbedDown.msg);
      err.cooling = true;
      throw err;
    }
    const cfg = this.kbEmbedConfig();
    let store = await this.kbLoadVectors();
    if (!store || store.model !== cfg.model) store = { v: 1, model: cfg.model, updated: 0, items: {} };
    const items = store.items || (store.items = {});
    const media = (chunks || []).filter((c) => c && c.media !== false && c.text);
    // 局部查询看不到其它课程的片段，仅全库检索时清理失效向量。
    const pruned = !scoped && kbPruneVectorItems(items, media.map((c) => c.id));
    const todo = [];
    for (const c of media) {
      const h = kbTextHash(c.text || "");
      const it = items[c.id];
      if (!it || it.h !== h || !it.d) todo.push({ c, h });
    }
    if (todo.length || pruned) {
      const BATCH = 16;
      for (let i = 0; i < todo.length; i += BATCH) {
        const batch = todo.slice(i, i + BATCH);
        const texts = batch.map(({ c }) => `${c.title || ""}\n${c.heading || ""}\n${c.text || ""}`.slice(0, 1600));
        const vecs = await this.kbEmbedTexts(texts);
        batch.forEach(({ c, h }, j) => { const d = kbVecEncode(vecs[j]); if (d && (Array.isArray(d) ? d.length : String(d).length)) items[c.id] = { h, d }; });
        if (typeof this._kbVecProgress === "function") { try { this._kbVecProgress({ done: Math.min(todo.length, i + batch.length), total: todo.length }); } catch (e) { /* ignore */ } }
      }
      store.updated = Date.now();
      await this.kbSaveVectors(store);
    }
    const vectors = {};
    for (const c of media) {
      const it = items[c.id];
      if (!it || it.h !== kbTextHash(c.text || "")) continue;
      const v = kbVecDecode(it.d);
      if (Array.isArray(v) && v.length) vectors[c.id] = v;
    }
    return { vectors, model: cfg.model, embedded: todo.length, mediaCount: media.length };
  },

  // ── kbSemanticSearch ──
  async kbSemanticSearch(query, chunks, scoped = false) {
    const media = (chunks || []).filter((c) => c && c.media !== false && c.text);
    if (!media.length) return { results: [], info: { skipped: "no-media" } };
    const { vectors, model, embedded, mediaCount } = await this.kbEnsureVectors(media, scoped);
    if (!Object.keys(vectors).length) throw new Error("还没有可用的向量（向量接口没返回结果）");
    // 查询向量缓存：同一问题连搜/连续追问不重复 embed（最多 50 条，模型名一起做键）
    const cfgModel = this.kbEmbedConfig().model;
    const qkey = `${cfgModel}|\n|${String(query || "").slice(0, 300)}`;
    const qcache = this._kbVecQ || (this._kbVecQ = new Map());
    let qv = qcache.get(qkey) || null;
    if (!qv) {
      qv = (await this.kbEmbedTexts([query]))[0];
      if (qcache.size >= 50) qcache.delete(qcache.keys().next().value);
      qcache.set(qkey, qv);
    }
    if (!qv || !qv.length) throw new Error("查询向量为空");
    this._kbEmbedFails = 0;
    this._kbEmbedDown = null;
    const results = kbSemanticRank(media, vectors, qv, { limit: 24 });
    return { results, info: { model, embedded, mediaCount, count: Object.keys(vectors).length } };
  },

  // ── kbFilteredIndex ──
  kbFilteredIndex(index, { course, folder } = {}) {
    if (!course && !folder) return index;
    const docs = {};
    for (const [id, doc] of Object.entries(index.docs)) {
      if (course && doc.course !== course) continue;
      if (folder && !doc.path?.startsWith(folder + "/")) continue;
      docs[id] = doc;
    }
    return { ...index, docs };
  },

  // ── kbPrepFor ──
  kbPrepFor(index, { course = "", folder = "" } = {}) {
    const docs = index && index.docs ? index.docs : {};
    const key = `${Number(index && index.built) || 0}:${Object.keys(docs).length}:${JSON.stringify([course, folder])}`;
    if (this._kbPrep && this._kbPrep.key === key) return this._kbPrep.prep;
    const prep = kbPrepareChunks(kbFlattenIndex(index));
    this._kbPrep = { key, prep };
    this._kbInv = new Map();
    this._kbInvCells = 0;
    this._kbInvKey = key;
    return prep;
  },

  // ── kbPostingFor ──
  kbPostingFor(term) {
    if (!this._kbInv) { this._kbInv = new Map(); this._kbInvCells = 0; }
    const inv = this._kbInv;
    if (inv.has(term)) return inv.get(term);
    const prep = this._kbPrep ? this._kbPrep.prep : [];
    const p = kbBuildPosting(prep, term);
    if (inv.size < 256 && (this._kbInvCells || 0) + p.df <= 3000000) {
      inv.set(term, p);
      this._kbInvCells = (this._kbInvCells || 0) + p.df;
    }
    return p;
  },

  // ── kbSearch ──
  async kbSearch(query, opts) {
    opts = opts || {};
    const q = String(query || "").trim().slice(0, 300);
    if (!q) return { query: "", results: [], stats: null, semantic: null };
    if (!opts.noSync) await this.kbSyncIndex({ force: !!opts.force });
    const index = this.kbFilteredIndex((await this.kbLoadIndex()) || { v: KB_INDEX_V, built: 0, docs: {} }, opts);
    const prep = this.kbPrepFor(index, opts);
    const terms = kbTermsForQuery(q);
    const results = (terms.length && prep.length)
      ? kbRankFromPostings(prep, terms, (t) => this.kbPostingFor(t), { limit: opts.limit || 12, snippetLen: opts.snippetLen || 180, phrase: q })
      : [];
    let semantic = null;
    if (this.settings.kbSemantic && !opts.noSemantic) {
      try {
        const chunks = prep.map((p) => p.c);
        const sem = await this.kbSemanticSearch(q, chunks, !!(opts.course || opts.folder));
        if (sem.results && sem.results.length) {
          const merged = kbHybridMerge(results, sem.results, { limit: opts.limit || 12, snippetLen: opts.snippetLen || 180, terms: kbTokens(q) });
          return { query: q, results: merged, stats: kbIndexStats(index), semantic: Object.assign({ ok: true }, sem.info) };
        }
        semantic = Object.assign({ ok: true, empty: true }, sem.info || {});
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (e && e.cooling) {
          semantic = { ok: false, error: msg, cooling: true };
        } else {
          const fails = Number(this._kbEmbedFails || 0) + 1;
          this._kbEmbedFails = fails;
          const until = Date.now() + Math.min(30 * 60 * 1000, 30000 * Math.pow(2, fails - 1));
          this._kbEmbedDown = { at: Date.now(), until, msg };
          semantic = { ok: false, error: msg };
        }
      }
    }
    return { query: q, results, stats: kbIndexStats(index), semantic };
  },

  // ── kbAsk ──
  async kbAsk(query, opts) {
    opts = opts || {};
    const q = String(query || "").trim();
    if (!q) throw new Error("问题不能为空");
    if (!this.hasLlm()) throw new Error("先配置模型 API Key（设置 → 模型 API）或开启 magpie 路由");
    if (typeof opts.onStatus === "function") opts.onStatus("检索相关片段…");
    const found = await this.kbSearch(q, { limit: 8, course: opts.course, folder: opts.folder, noSync: !!opts.noSync, noSemantic: !!opts.noSemantic });
    const hits = found.results || [];
    if (!hits.length) return { query: q, answer: "", hits: [], stats: found.stats, semantic: found.semantic || null };
    if (typeof opts.onStatus === "function") opts.onStatus("正在让模型综合回答…");
    const lines = [];
    hits.forEach((h, i) => {
      const meta = [h.title || h.path || "未命名", h.heading, h.ts != null ? fmtTime(h.ts) : "", h.path].filter(Boolean).join(" · ");
      lines.push(`[${i + 1}] ${meta}`);
      lines.push(String(h.text || "").slice(0, 1600));
      lines.push("");
    });
    const context = lines.join("\n").slice(0, 14000);
    const answer = await chat(this.settings, [
      { role: "system", content: SYSTEM_KB },
      { role: "user", content: `资料：\n${context}` },
      { role: "user", content: `问题：${q}` },
    ], { model: this.settings.noteModel, maxTokens: 1800, temperature: 0.2, tag: "知识库问答" });
    return { query: q, answer: String(answer || "").trim(), hits, stats: found.stats, semantic: found.semantic || null };
  },

  // ── kbOpenHit ──
  async kbOpenHit(hit, opts) {
    opts = opts || {};
    if (!hit) return;
    const jump = !!opts.jump;
    if (hit.ts != null && hit.url && (jump || !hit.path)) {
      const leaf = await this.openPlayer(true);
      const view = leaf && leaf.view;
      if (view instanceof VideoPlayerView) {
        if (view.urlInput) view.urlInput.value = hit.url;
        await view.load(hit.url, Number(hit.ts) || 0);
        try { this.app.workspace.revealLeaf(leaf); } catch (e) { /* ignore */ }
        return;
      }
    }
    if (hit.path) {
      const f = this.app.vault.getAbstractFileByPath(hit.path);
      if (f instanceof TFile) {
        try { await this.app.workspace.getLeaf("tab").openFile(f); } catch (e) { await this.app.workspace.getLeaf(false).openFile(f); }
        return;
      }
    }
    if (hit.url) { await this.playVideoUrl(hit.url, { silent: true }); return; }
    vnsNotice("这条结果没有可打开的文件或视频");
  },

  // ── kbAppendToActiveNote ──
  async kbAppendToActiveNote(text) {
    const line = String(text || "").replace(/\s+$/, "");
    if (!line) return;
    const file = this.app.workspace.getActiveFile ? this.app.workspace.getActiveFile() : null;
    if (!file || file.extension !== "md") throw new Error("先打开一篇笔记再插入");
    const add = (data) => `${String(data || "").replace(/\s+$/, "")}\n\n${line}\n`;
    if (this.app.vault.process) await this.app.vault.process(file, add);
    else await this.app.vault.modify(file, add(await this.app.vault.read(file)));
  },

  // ── kbRebuildAndNotify ──
  async kbRebuildAndNotify() {
    try {
      const stats = await this.kbSyncIndex({ force: true });
      vnsNotice(`知识库索引已重建：${stats.notes} 篇视频笔记 · ${stats.transcripts} 份逐字稿/概要 · ${stats.chunks} 个片段`, 6000);
    } catch (e) {
      vnsNotice("重建索引失败：" + ((e && e.message) || e), 8000);
    }
  },
};
