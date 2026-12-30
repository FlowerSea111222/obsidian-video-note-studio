/* 领域方法拆分（从 src/modules/70-player-favs.js 的 VideoPlayerView 拆出，统一挂回原型，由 src/main.js 末尾 Object.assign 挂载）：本地文档 / PDF 视图。
 * 方法与拆分前逐字一致，只移动位置；共享顶层作用域与 this。 */

const VnsPlayerPdfDomain = {
  /** 本地 Markdown / 纯文本：在播放器里按阅读模式渲染 */
  async showLocalDoc(rawPath) {
    const fsMod = nodeFs;
    const abs = String(rawPath || "").trim().replace(/^file:\/\/\/?/i, "");
    // 从视频切到文档：先停掉旧播放器（视频/音频/tick/PDF 任务），否则旧视频会在后台继续出声
    this.destroyPlayerChrome();
    this.videoEl = null;
    this.audioEl = null;
    this.iframeEl = null;
    this.webviewEl = null;
    let text = "";
    try {
      text = fsMod.readFileSync(abs, "utf8");
    } catch (e) {
      // 库里文件传进来的可能是 app:// 资源地址，改走 vault 读取
      try {
        const p = decodeURI(String(abs).replace(/^app:\/\/local\//i, ""));
        const t = this.app.vault.getAbstractFileByPath(normalizePath(p));
        if (t instanceof TFile) text = await this.app.vault.read(t);
      } catch (e2) { /* ignore */ }
    }
    if (!text) { vnsNotice(`读不到这个文件：${abs}`, 8000); return; }
    const title = abs.split(/[\\/]/).pop().replace(/^app:\/\/local\//i, "");
    const ext = String(title).split(".").pop().toLowerCase();
    this.link = { kind: "file", id: abs, url: abs, title };
    if (this.episodeSelect) this.episodeSelect.hidden = true;
    this.contentEl.addClass("vns-reader");
    this.contentEl.addClass("vns-reader-doc");
    this.contentEl.style.setProperty("--vns-reader-font", (Number(this.plugin.settings.readerFontSize) || 15) + "px");
    this.contentEl.style.setProperty("--vns-reader-width", (Number(this.plugin.settings.readerWidth) || 760) + "px");
    this.urlInput.value = abs;
    this.stage.empty();
    const wrap = this.stage.createDiv({ cls: "vns-doc" });
    const body = wrap.createDiv({ cls: "vns-doc-body" });
    if (text.length > 400000) text = text.slice(0, 400000) + "\n\n…（文件较大，只显示前 40 万字符）";
    if (ext === "md" || ext === "markdown") {
      try { await MarkdownRenderer.render(this.app, text, body, abs, this); }
      catch (e) { body.setText(text); }
    } else {
      body.addClass("is-plain");
      body.setText(text);
    }
    this.loadSummaryPanel().catch(() => {});
    this.setStatus("本地文档：" + title);
  },

  /** 本地 PDF：默认在插件自己的渲染进程里用 pdf.js 直接画（不走 webview） */
  async showLocalPdf(absPath) {
    const abs = String(absPath || "").trim().replace(/^file:\/\/\/?/i, "");
    const title = abs.split(/[\\/]/).pop() || "PDF";
    this.destroyPlayerChrome();
    this.videoEl = null;
    this.audioEl = null;
    this.iframeEl = null;
    this.webviewEl = null;
    this.link = { kind: "file", id: abs, url: abs, title };
    if (this.episodeSelect) this.episodeSelect.hidden = true;
    this.contentEl.addClass("vns-reader");
    this.contentEl.addClass("vns-reader-doc");
    this.urlInput.value = abs;
    this.stage.empty();

    if (this.plugin.settings.pdfEmbedded === false) {
      // 关掉内置阅读器：复制到库内，交给 Obsidian 自己的 PDF 阅读器
      const hint = this.stage.createDiv({ cls: "vns-doc" });
      const body = hint.createDiv({ cls: "vns-doc-body" });
      body.createEl("h3", { text: title });
      body.createEl("p", { text: "已复制到「本地文件」并用 Obsidian 自带的 PDF 阅读器打开（在主窗口标签页里，可批注/搜索）。" });
      this.importPdfToVault(abs, title);
      return;
    }

    const wrap = this.stage.createDiv({ cls: "vns-pdf-doc" });
    // 第一次打开 PDF：说清楚「现在可以选中复制了」，不然用户不会去找
    if (!this.plugin.settings.pdfSelHint) {
      this.plugin.settings.pdfSelHint = true;
      this.plugin.saveSettings().catch((e) => swallow("保存设置", e));
      vnsNotice("PDF 可以直接拖选文字：选中后按 Ctrl+C，或点选区旁浮出的「复制」", 9000);
    }
    const bar = wrap.createDiv({ cls: "vns-pdf-bar" });    const mkBtn = (label, fn, tip, extraCls) => {
      const b = bar.createEl("button", { cls: `vns-pdf-btn ${extraCls || ""}`.trim(), text: label });
      if (tip) setVnsTooltip(b, tip);
      b.onclick = (ev) => { ev.preventDefault(); fn(); };
      return b;
    };
    const prevBtn = mkBtn("‹", () => { if (state.doc) { state.page = clampPage(state.page - 1); draw(); } }, "上一页");
    const pageNoEl = bar.createEl("input", { cls: "vns-pdf-page-no", attr: { type: "number", min: "1", value: "1" } });
    const countEl = bar.createEl("span", { cls: "vns-pdf-count", text: "/ 1" });
    const nextBtn = mkBtn("›", () => { if (state.doc) { state.page = clampPage(state.page + 1); draw(); } }, "下一页");
    mkBtn("−", () => zoomBy(1 / 1.2), "缩小");
    const zoomEl = bar.createEl("span", { cls: "vns-pdf-zoom", text: "100%" });
    mkBtn("+", () => zoomBy(1.2), "放大");
    mkBtn("适宽", () => { state.fit = "width"; draw(); }, "适合宽度");
    mkBtn("整页", () => { state.fit = "page"; draw(); }, "整页显示");
    const copyBtn = mkBtn("复制本页", () => copyPage(), "把本页文字复制到剪贴板", "is-copy");
    const selCopyBtn = mkBtn("复制所选", () => copySelection(), "复制当前选中的文字（选中后也可以直接按 Ctrl+C）", "is-copy");
    const ocrBtn = mkBtn("OCR 本页", () => ocrPage(), "扫描件没有文字层时，用本地 OCR 把这一页识别成文字并复制", "is-copy");
    const ocrAllBtn = mkBtn("OCR 整本", () => ocrWhole(), "逐页本地 OCR（0 token），完成后把全文复制到剪贴板；再点一次可停止", "is-copy");
    const copyAllBtn = mkBtn("复制全文", () => copyAll(), "把整份 PDF 的文字复制到剪贴板", "is-copy");
    const searchBtn = mkBtn("搜索", () => runSearch(), "在当前 PDF 里全文搜索（扫描件需要先 OCR）");
    const outlineBtn = mkBtn("目录", () => showOutline(), "显示 PDF 自带的目录大纲");
    bar.createEl("span", { cls: "vns-pdf-title", text: title });
    const scroll = wrap.createDiv({ cls: "vns-pdf-scroll" });
    const pageEl = scroll.createDiv({ cls: "vns-pdf-page" });
    // 搜索/目录结果都落在这个可折叠面板里
    const sideEl = wrap.createDiv({ cls: "vns-pdf-side" });
    setElStyle(sideEl, "display", "none");

    const state = { doc: null, page: 1, zoom: 1, fit: "width", busy: false, pdfjs: null, base: "", renderTask: null, drawToken: 0 };
    // 挂到视图上：销毁/切换内容时要能取消还在跑的渲染任务
    this._pdfState = state;
    const clampPage = (n) => Math.min(Math.max(1, n), state.doc ? state.doc.numPages : 1);
    const zoomBy = (f) => { state.zoom = Math.min(4, Math.max(0.3, state.zoom * f)); draw(); };

    const pageText = async (p) => {
      const page = await state.doc.getPage(p);
      const tc = await page.getTextContent();
      let out = "";
      for (const it of tc.items || []) {
        out += it.str || "";
        if (it.hasEOL) out += "\n";
      }
      return out;
    };
    const jumpToPage = (p) => { if (state.doc) { state.page = clampPage(p); draw(); } };

    /** 侧栏面板（搜索 / 目录共用） */
    const sideHead = (titleText, onClose) => {
      sideEl.empty();
      setElStyle(sideEl, "display", "block");
      const head = sideEl.createDiv({ cls: "vns-pdf-side-head" });
      head.createSpan({ text: titleText });
      const close = head.createEl("button", { cls: "vns-pdf-btn", text: "关闭" });
      close.onclick = onClose;
      return sideEl;
    };

    /** 目录大纲：pdf.js 的 getOutline() 直接给树 */
    const showOutline = async () => {
      if (!state.doc) return;
      let outline = null;
      try { outline = await state.doc.getOutline(); } catch (e) { outline = null; }
      const panel = sideHead("目录", () => { setElStyle(sideEl, "display", "none"); });
      if (!outline || !outline.length) {
        panel.createDiv({ cls: "vns-pdf-side-empty", text: "这份 PDF 没有目录大纲" });
        return;
      }
      const render = (items, depth) => {
        for (const it of items) {
          const row = panel.createEl("button", { cls: "vns-pdf-side-row", text: it.title || "(未命名)", attr: { type: "button" } });
          setElStyle(row, "paddingLeft", `${8 + depth * 12}px`);
          row.onclick = async () => {
            try {
              const dest = typeof it.dest === "string" ? await state.doc.getDestination(it.dest) : it.dest;
              if (!dest || !dest[0]) return;
              const idx = await state.doc.getPageIndex(dest[0]);
              jumpToPage(idx + 1);
            } catch (e) {
              vnsNotice("这个目录项指向的位置无法解析（PDF 内部链接损坏），请直接翻到对应页", 5000);
              console.debug("[vns] outline dest", e && e.message);
            }
          };
          if (it.items && it.items.length) render(it.items, depth + 1);
        }
      };
      render(outline, 0);
    };

    /** 全文搜索：逐页取文字层匹配，结果点一下就跳页 */
    const runSearch = async () => {
      if (!state.doc) return;
      new UrlModal(this.app, (kw) => { if (kw) doSearch(kw); }, "", "在 PDF 里搜索", "搜索").open();
    };

    const doSearch = async (kw) => {
      // 取消令牌：连搜两次时，旧扫描完成后不得覆盖新结果
      const searchToken = (this._pdfSearchToken = (this._pdfSearchToken || 0) + 1);
      const panel = sideHead(`搜索「${kw}」`, () => { setElStyle(sideEl, "display", "none"); });
      panel.createDiv({ cls: "vns-pdf-side-empty", text: "正在扫描…" });
      const hits = [];
      const needle = kw.toLowerCase();
      try {
        // pageText 纯读文本、无副作用，各页彼此独立：并发 4 页取文本，
        // 300 页 PDF 从 300 次串行往返降到约 75 轮
        const pages = [];
        for (let p = 1; p <= state.doc.numPages; p += 1) pages.push(p);
        const texts = await mapLimit(pages, 4, (p) => pageText(p));
        for (let i = 0; i < pages.length; i += 1) {
          const raw = texts[i];          // 只取一遍：原文做预览，小写副本做匹配
          const text = raw.toLowerCase();
          if (text.indexOf(needle) < 0) continue;
          // 摘出命中附近的一小段当预览
          const at = text.indexOf(needle);
          const from = Math.max(0, at - 30);
          hits.push({ p: pages[i], preview: raw.slice(from, from + 90).replace(/\s+/g, " ") });
        }
      } catch (e) {
        if (searchToken !== this._pdfSearchToken) return;   // 已被新搜索顶替
        panel.empty();
        const head = sideHead(`搜索「${kw}」`, () => { setElStyle(sideEl, "display", "none"); });
        head.createDiv({ cls: "vns-pdf-side-empty", text: "搜索出错：" + ((e && e.message) || e) });
        return;
      }
      if (searchToken !== this._pdfSearchToken) return;   // 已被新搜索顶替
      const head = sideHead(`搜索「${kw}」（${hits.length} 页）`, () => { setElStyle(sideEl, "display", "none"); });
      if (!hits.length) {
        head.createDiv({ cls: "vns-pdf-side-empty", text: "没有匹配。扫描件需要先「OCR 本页」才有文字层。" });
        return;
      }
      for (const h of hits) {
        const row = head.createEl("button", { cls: "vns-pdf-side-row", attr: { type: "button" } });
        row.createSpan({ cls: "vns-pdf-side-page", text: `P${h.p}` });
        row.createSpan({ text: h.preview || "" });
        row.onclick = () => jumpToPage(h.p);
      }
    };

    const doCopy = async (text, what) => {      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
        else throw new Error("no clipboard api");
        vnsNotice(`已复制${what}（${text.length} 字）`, 4000);
      } catch (e) {
        // 兜底：临时 textarea + execCommand
        try {
          const ta = document.createElement("textarea");
          ta.value = text;
          setElStyle(ta, "cssText", "position:fixed;left:-9999px");
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          ta.remove();
          if (!ok) throw new Error("execCommand 失败");
          vnsNotice(`已复制${what}（${text.length} 字）`, 4000);
        } catch (e2) {
          vnsNotice("复制失败：" + ((e2 && e2.message) || e2), 8000);
        }
      }
    };
    const copyPage = async () => {
      if (!state.doc) return;
      try {
        copyBtn.disabled = true;
        const text = (await pageText(state.page)).trim();
        if (!text) { vnsNotice("这一页没有可复制的文字（可能是扫描图片）", 6000); return; }
        await doCopy(text, `第 ${state.page} 页文字`);
      } finally { copyBtn.disabled = false; }
    };
    const copyAll = async () => {
      if (!state.doc) return;
      if (copyAllBtn.disabled) return;
      copyAllBtn.disabled = true;
      copyAllBtn.setText("抽取中…");
      try {
        // 与搜索同理：并发 4 页取文本，mapLimit 保证按页码顺序拼接
        const pages = [];
        for (let p = 1; p <= state.doc.numPages; p += 1) pages.push(p);
        const texts = await mapLimit(pages, 4, (p) => pageText(p));
        let text = "";
        for (const t of texts) text += t + "\n\n";
        text = text.trim();
        if (!text) { vnsNotice("这份 PDF 没有可复制的文字（可能是扫描图片）", 6000); return; }
        await doCopy(text, `全文（${state.doc.numPages} 页）`);
      } finally {
        copyAllBtn.disabled = false;
        copyAllBtn.setText("复制全文");
      }
    };
    /** 扫描件兜底：把当前页画布交给 OCR，结果直接进剪贴板（本地 OCR 优先，0 token） */
    const ocrPage = async () => {
      try {
        ocrBtn.disabled = true;
        ocrBtn.setText("识别中…");
        const canvas = pageEl.querySelector("canvas");
        if (!canvas) throw new Error("这一页还没渲染好");
        const dataUrl = canvas.toDataURL("image/png");
        const b64 = String(dataUrl).split(",")[1] || "";
        // 只走本地 OCR（0 token）：1.8.16 起不再有「读不出就发给视觉模型」的兜底
        const text = await this.plugin.ocrDataUrlLocal(b64);
        if (!text) {
          vnsNotice("这一页本地 OCR 没读出文字：先在 设置 → 转录与环境 → 环境体检与安装 → 本地 OCR 装一下，或换一页清晰的", 10000);
          return;
        }
        await doCopy(text, `第 ${state.page} 页 OCR 文字`);
      } catch (e) {
        vnsNotice("OCR 失败：" + ((e && e.message) || e), 10000);
      } finally {
        ocrBtn.disabled = false;
        ocrBtn.setText("OCR 本页");
      }
    };

    /** 把某一页离屏渲染成 PNG，再交给本地 OCR（不打扰当前正在看的那一页） */
    const ocrPageText = async (p) => {
      const page = await state.doc.getPage(p);
      const vp = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, background: "#ffffff" }).promise;
      const b64 = String(canvas.toDataURL("image/png")).split(",")[1] || "";
      return await this.plugin.ocrDataUrlLocal(b64);
    };

    /** 整本 OCR：逐页识别，进度写在按钮上；再点一次 = 停止（已识别的部分照样复制） */
    const ocrWhole = async () => {
      if (!state.doc) return;
      if (state.ocrAllBusy) { state.ocrAllCancel = true; return; }
      const total = state.doc.numPages;
      state.ocrAllBusy = true;
      state.ocrAllCancel = false;
      ocrAllBtn.disabled = false;
      ocrAllBtn.setText("停止");
      const parts = [];
      let failedPages = 0;
      try {
        for (let p = 1; p <= total; p += 1) {
          if (state.ocrAllCancel) break;
          ocrAllBtn.setText(`OCR ${p}/${total}`);
          try {
            const text = (await ocrPageText(p)) || "";
            if (String(text).trim()) parts.push(`## 第 ${p} 页\n\n${String(text).trim()}`);
            else failedPages += 1;
          } catch (e) {
            failedPages += 1;
            console.debug("[vns] 整本 OCR 第", p, "页失败", e && e.message);
          }
        }
        if (!parts.length) {
          vnsNotice(`整本 OCR 没读出文字：${total} 页里有 ${failedPages} 页空白或失败`, 10000);
          return;
        }
        await doCopy(parts.join("\n\n"), `整本 OCR（${parts.length}/${total} 页${failedPages ? `，${failedPages} 页没读出` : ""}）`);
      } finally {
        state.ocrAllBusy = false;
        ocrAllBtn.setText("OCR 整本");
      }
    };

    /* ---- 选中即复制：拖选文字后在选区旁浮出「复制 / 复制整页」气泡 ---- */
    // 播放器可能在独立窗口（popout）里，那个窗口有自己的 document/window
    const selDoc = (this.contentEl && this.contentEl.ownerDocument) || document;
    const selWin = selDoc.defaultView || window;
    const selBar = selDoc.createElement("div");
    selBar.className = "vns-pdf-selbar";
    setElStyle(selBar, "display", "none");
    const selInfo = selDoc.createElement("span");
    selInfo.className = "vns-pdf-selinfo";
    selBar.appendChild(selInfo);
    const mkSelBtn = (label, title, fn) => {
      const b = selDoc.createElement("button");
      b.textContent = label;
      if (title) setVnsTooltip(b, title);
      b.onmousedown = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
      b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(); };
      selBar.appendChild(b);
      return b;
    };
    mkSelBtn("复制", "复制选中的文字（也可直接按 Ctrl+C）", () => copySelection());
    mkSelBtn("复制整页", "复制本页全部文字", () => copyPage());
    selDoc.body.appendChild(selBar);
    const hideSelBar = () => { setElStyle(selBar, "display", "none"); };
    const selectionInPage = () => {
      const sel = selWin.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const text = String(sel.toString() || "");
      if (!text.trim()) return null;
      const anchor = sel.anchorNode;
      const el = anchor && (anchor.nodeType === 3 ? anchor.parentElement : anchor);
      if (!el || !el.closest || !el.closest(".vns-pdf-page")) return null;
      return { sel, text };
    };
    const showSelBar = () => {
      const hit = selectionInPage();
      if (!hit) { hideSelBar(); return; }
      let r = null;
      try { r = hit.sel.getRangeAt(0).getBoundingClientRect(); } catch (e) { r = null; }
      if (!r || (!r.width && !r.height)) { hideSelBar(); return; }
      selInfo.textContent = `${hit.text.replace(/\s+/g, " ").trim().length} 字`;
      setElStyle(selBar, "display", "flex");
      const bw = selBar.offsetWidth || 168;
      const bh = selBar.offsetHeight || 30;
      const vw = selWin.innerWidth || 1200;
      const vh = selWin.innerHeight || 800;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - bw / 2), Math.max(8, vw - bw - 8));
      // 0.9.42：优先放在选区「下方」。Obsidian 1.15 自带的选择工具栏永远贴在选区上方，
      // 以前气泡也在上方 → 被完全盖住，看起来就像「选中了没有任何复制入口」。
      const below = r.bottom + 8;
      const above = r.top - bh - 8;
      const top = below + bh <= vh - 8 ? below : (above >= 8 ? above : Math.min(vh - bh - 8, below));
      setElStyle(selBar, "left", Math.round(left) + "px");
      setElStyle(selBar, "top", Math.round(Math.max(8, top)) + "px");
    };
    const copySelection = async () => {
      const hit = selectionInPage();
      if (!hit) { vnsNotice("先在 PDF 上拖选一段文字，再复制", 4000); return; }
      await doCopy(hit.text, "所选文字");
      hideSelBar();
    };
    let selTimer = 0;
    const onSelChange = () => {
      clearTimeout(selTimer);
      selTimer = setTimeout(() => { try { showSelBar(); } catch (e) { /* ignore */ } }, 120);
    };
    const onPageMouseUp = () => { setTimeout(() => { try { showSelBar(); } catch (e) { /* ignore */ } }, 10); };
    const onDocMouseDown = (ev) => { if (!selBar.contains(ev.target)) hideSelBar(); };
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") { hideSelBar(); return; }
      const mod = ev.ctrlKey || ev.metaKey;
      if (!mod || String(ev.key || "").toLowerCase() !== "c") return;
      // 选中了 PDF 文字就自己接管 Ctrl+C（Electron 的原生复制偶尔会被 Obsidian 的
      // 编辑器命令抢走，导致「选中了却复制不出来」）
      const hit = selectionInPage();
      if (!hit) return;
      ev.preventDefault();
      ev.stopPropagation();
      copySelection();
    };
    const onScrollHide = () => hideSelBar();
    pageEl.addEventListener("mouseup", onPageMouseUp);
    scroll.addEventListener("scroll", onScrollHide);
    selDoc.addEventListener("mouseup", onPageMouseUp);
    selDoc.addEventListener("mousedown", onDocMouseDown, true);
    selDoc.addEventListener("selectionchange", onSelChange);
    selDoc.addEventListener("keydown", onKeyDown, true);
    if (this._pdfSelCleanup) { try { this._pdfSelCleanup(); } catch (e) { /* ignore */ } }
    this._pdfSelCleanup = () => {
      hideSelBar();
      try { selBar.remove(); } catch (e) { /* ignore */ }
      try { pageEl.removeEventListener("mouseup", onPageMouseUp); } catch (e) { /* ignore */ }
      try { scroll.removeEventListener("scroll", onScrollHide); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("mouseup", onPageMouseUp); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("mousedown", onDocMouseDown, true); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("selectionchange", onSelChange); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("keydown", onKeyDown, true); } catch (e) { /* ignore */ }
    };

    const draw = async () => {
      if (!state.doc) return;
      // 取消上一次还没画完的渲染：连续缩放/翻页时不必等旧帧画完。
      // （旧实现用 state.busy 直接 return，连按 + 时第 2、3 次会被丢弃，
      //   画面停在第一次的缩放值上，看起来像"卡住后跳一下"。）
      if (state.renderTask) {
        try { state.renderTask.cancel(); } catch (e) { /* 已结束 */ }
        state.renderTask = null;
      }
      const token = (state.drawToken = (state.drawToken || 0) + 1);
      const alive = () => token === state.drawToken;   // 已被更新的请求顶替
      state.busy = true;
      try {
        const page = await state.doc.getPage(state.page);
        if (!alive()) return;
        const vp1 = page.getViewport({ scale: 1 });
        const availW = Math.max(200, scroll.clientWidth - 32);
        const availH = Math.max(200, scroll.clientHeight - 32);
        const baseScale = state.fit === "page"
          ? Math.min(availW / vp1.width, availH / vp1.height)
          : availW / vp1.width;
        const scale = Math.max(0.2, baseScale * state.zoom);
        const vp = page.getViewport({ scale });
        pageEl.empty();
        setElStyle(pageEl, "width", Math.floor(vp.width) + "px");
        setElStyle(pageEl, "height", Math.floor(vp.height) + "px");
        const ratio = window.devicePixelRatio || 1;
        const canvas = pageEl.createEl("canvas");
        canvas.width = Math.floor(vp.width * ratio);
        canvas.height = Math.floor(vp.height * ratio);
        setElStyle(canvas, "width", Math.floor(vp.width) + "px");
        setElStyle(canvas, "height", Math.floor(vp.height) + "px");
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(ratio, ratio);
        const task = page.render({ canvasContext: ctx, viewport: vp, background: "#ffffff", intent: "display" });
        state.renderTask = task;
        await task.promise;
        // 只清自己的引用：期间可能已被新请求接管，别把新任务弄丢
        if (state.renderTask === task) state.renderTask = null;
        if (!alive()) return;   // 渲染期间又来了新请求，旧帧直接丢弃
        try {
          const { TextLayerBuilder } = await this.plugin.loadPdfViewer(state.base);
          const layer = new TextLayerBuilder({
            pdfPage: page,
            onAppend: (div) => {
              div.style.setProperty("--scale-factor", String(scale));
              setElStyle(div, "width", Math.floor(vp.width) + "px");
              setElStyle(div, "height", Math.floor(vp.height) + "px");
              pageEl.appendChild(div);
            },
          });
          await layer.render({ viewport: vp });
        } catch (e) { console.debug("[vns] PDF 文本层失败", e.message); }
        // 文本层是不是真的生成了：扫描件没有文字层，那就只能看、选不出字
        const spanCount = pageEl.querySelectorAll(".textLayer span").length;
        if (!spanCount) {
          pageEl.createDiv({
            cls: "vns-pdf-notext",
            text: "这一页是图片（没有文字层），拖选拿不到字 —— 可以点上方「OCR 本页」识别成文字",
          });
        }
        // 诊断探针：尺寸/字号/文本层条数写进 .vns/pdf-probe.json，下次出问题可以直接看数据
        try {
          const first = pageEl.querySelector(".textLayer span");
          this.plugin.writePdfProbe({
            at: new Date().toISOString(),
            file: title,
            page: state.page,
            scale: Number(scale.toFixed(3)),
            dpr: ratio,
            spans: spanCount,
            fontHeight: first ? (first.style.getPropertyValue("--font-height") || "") : "",
            fontSize: first ? (selWin.getComputedStyle ? selWin.getComputedStyle(first).fontSize : "") : "",
            textLayerCss: !!selDoc.querySelector("style[data-vns-pdfviewer]"),
          }).catch(() => {});
        } catch (e) { /* 探针失败不影响阅读 */ }
        zoomEl.setText(Math.round(scale * 100) + "%");
        pageNoEl.value = String(state.page);
        countEl.setText("/ " + state.doc.numPages);
        prevBtn.disabled = state.page <= 1;
        nextBtn.disabled = state.page >= state.doc.numPages;
        this.setStatus("PDF：" + title);
      } catch (e) {
        // 被新请求顶替，或被 cancel() 打断，都不算错误
        if (!alive()) return;
        if (e && (e.name === "RenderingCancelledException" || /cancel/i.test(String(e.message || "")))) return;
        this.setStatus("这页渲染失败：" + ((e && e.message) || e));
      } finally {
        // 只有最新那次请求才复位 busy，否则旧 draw 会把新 draw 的状态清掉
        if (alive()) state.busy = false;
      }
    };
    pageNoEl.onchange = () => { state.page = clampPage(Number(pageNoEl.value) || 1); draw(); };

    if (this._pdfResize) window.removeEventListener("resize", this._pdfResize);
    this._pdfResize = () => { if (state.fit !== "zoom") setTimeout(() => draw(), 200); };
    window.addEventListener("resize", this._pdfResize);

    try {
      this.setStatus("正在加载 PDF：" + title);
      state.base = await this.plugin.pdfAssetBase();
      state.pdfjs = await this.plugin.loadPdfjs(state.base);
      // 直接把字节交给 pdf.js：本地 PDF 走 /local 代理时会撞上跨源读取限制，
      // 小文件读进内存更快也更稳；超大文件（>80MB）才退回 URL 流式读
      let pdfData = null;
      try {
        // 异步读：大 PDF 同步读会卡住整个界面
        const fsp = nodeFs.promises || null;
        const st = fsp ? await fsp.stat(abs) : nodeFs.statSync(abs);
        if (st && st.size <= 80 * 1024 * 1024) pdfData = new Uint8Array(fsp ? await fsp.readFile(abs) : nodeFs.readFileSync(abs));
      } catch (e) { pdfData = null; }
      const pdfUrl = pdfData ? "" : await this.plugin.localMediaUrl(abs);
      state.doc = await state.pdfjs.getDocument({
        ...(pdfData ? { data: pdfData } : { url: pdfUrl }),
        cMapUrl: state.base + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: state.base + "standard_fonts/",
        wasmUrl: state.base + "wasm/",
        ...(this.plugin.settings.pdfColor === "noicc" ? {} : { iccUrl: state.base + "iccs/" }),
        isEvalSupported: false,
      }).promise;
      countEl.setText("/ " + state.doc.numPages);
      await draw();
    } catch (e) {
      this.pdfFallbackChoice(abs, title, "内置阅读器打不开：" + ((e && e.message) || e));
    }
  },

  /** 内嵌阅读器不可用时的退路：复制到库内 或 系统程序打开 */
  pdfFallbackChoice(abs, title, reason) {
    this.stage.empty();
    const wrap = this.stage.createDiv({ cls: "vns-doc" });
    const body = wrap.createDiv({ cls: "vns-doc-body" });
    body.createEl("h3", { text: title });
    body.createEl("p", { text: (reason ? reason + "。" : "") + "PDF 可以这样打开：" });
    const row = body.createDiv({ cls: "vns-doc-row" });
    const b1 = row.createEl("button", { cls: "vns-btn mod-cta", text: "复制到库内并用 Obsidian 打开" });
    b1.onclick = () => this.importPdfToVault(abs, title);
    const b2 = row.createEl("button", { cls: "vns-btn", text: "用系统程序打开" });
    b2.onclick = () => this.openWithSystem(abs);
  },

  /** 复制到库内再交给 Obsidian 的 PDF 阅读器 */
  async importPdfToVault(absPath, title) {
    const fsMod = nodeFs;
    try {
      const st = fsMod.statSync(absPath);
      if (st.size > 80 * 1024 * 1024) { vnsNotice("文件超过 80 MB，建议用系统程序打开", 8000); return; }
      const folder = "本地文件";
      await ensureFolder(this.app, folder);
      const base = String(title || "文档").replace(/\.pdf$/i, "");
      const dest = uniquePath(this.app, folder, base, "pdf");
      await this.app.vault.createBinary(dest, fsMod.readFileSync(absPath));
      const f = this.app.vault.getAbstractFileByPath(dest);
      vnsNotice("已复制到 " + dest + "，正在打开…", 5000);
      if (f instanceof TFile) this.app.workspace.getLeaf(false).openFile(f);
      this.setStatus("已复制并打开：" + dest);
    } catch (e) {
      vnsNotice("复制失败：" + ((e && e.message) || e), 9000);
    }
  },

  /** 交给系统默认程序（只读打开，不复制） */
  openWithSystem(absPath) {
    try {
      const electron = require("electron");
      if (electron.shell && electron.shell.openPath) {
        electron.shell.openPath(absPath);
        this.setStatus("已交给系统程序打开");
      } else {
        vnsNotice("拿不到系统打开能力，请手动打开：" + absPath, 9000);
      }
    } catch (e) {
      vnsNotice("打不开：" + ((e && e.message) || e), 8000);
    }
  },

  /** 打开磁盘上的文件（不在 vault 里）：音视频播放，文档/PDF 用阅读视图 */
  async loadLocalPath(rawPath, startAt) {
    let abs = String(rawPath || "").trim();
    if (/^file:\/\//i.test(abs)) {
      try { abs = require("url").fileURLToPath(abs); }
      catch (e) { vnsNotice("本地文件地址无效"); return; }
    }
    if (!abs) { vnsNotice("没有路径"); return; }
    const ext = abs.split(".").pop().toLowerCase();
    if (DOC_TEXT_EXT.includes(ext)) return this.showLocalDoc(abs);
    if (ext === "pdf") return this.showLocalPdf(abs);
    if (ext === "epub") {
      vnsNotice("EPUB 用命令「拆书：书籍转章节笔记」导入（会按章节拆成笔记）", 9000);
      return;
    }
    if (DOC_EXT.includes(ext)) {
      vnsNotice("这个格式暂不支持直接打开（doc/docx/rtf）：先另存为 md 或 pdf 再试", 9000);
      return;
    }
    this.setStatus("准备本地文件…");
    try {
      const url = await this.plugin.localMediaUrl(abs);
      const title = abs.split(/[\\/]/).pop();
      this.attach({ kind: "file", id: abs, url: abs, title, localStream: url }, startAt);
      this.setStatus("本地文件：" + title);
    } catch (e) {
      const msg = (e && e.message) || String(e);
      this.setStatus("打不开：" + msg);
      vnsNotice(`打不开这个文件：${msg}`, 9000);
      this.showEmpty("文件不可读：" + msg);
    }
  },

  /** 「本地」按钮的回调：库内 TFile 或磁盘路径，按扩展名分发 */
  loadLocalPicked(sel, startAt) {
    if (!sel) return;
    const ext = String(sel.isExternal ? sel.path : (sel.extension || "")).split(".").pop().toLowerCase();
    if (ext === "md" || ext === "markdown") {
      // 库内 md 直接交给 Obsidian 打开；磁盘 md 在播放器里渲染
      if (!sel.isExternal && sel instanceof TFile) { this.app.workspace.getLeaf(false).openFile(sel); return; }
      return this.showLocalDoc(sel.path);
    }
    if (sel.isExternal) return this.loadLocalPath(sel.path, startAt);
    if (sel instanceof TFile) {
      if (ext === "pdf") return this.showLocalPdf(this.app.vault.adapter.getFullPath(sel.path));
      if (DOC_EXT.includes(ext) && !VIDEO_EXT.includes(ext)) return this.showLocalDoc(this.app.vault.getResourcePath(sel));
      return this.loadFile(sel, startAt);
    }
  },

  loadFile(file, startAt) {
    const link = { kind: "file", id: file.path, url: file.path, title: file.basename, file };
    this.attach(link, startAt);
  },

  async fillMeta(link) {
    try {
      const meta = await this.plugin.fetchMeta(link);
      Object.assign(link, meta);
    } catch (e) { /* 元数据拿不到不影响播放 */ }
  }
};
