/**
 * On-page Highlighter. Injected by the background on demand (activeTab +
 * scripting), so it declares no host permissions.
 *
 * Tools:
 *   1. Text selection   -> floating bar (高亮 / 写想法 / 复制引用)
 *   2. Element picker   -> click an image or block to save it as a highlight
 *   3. Persistent marks -> saved highlights are painted with the CSS Custom
 *      Highlight API (falls back to the same API-less doubled range guard)
 *
 * Everything is stored locally: runtimeApi.storage.local "vns.highlights.<pageKey>".
 */
(function initHighlighter() {
  "use strict";
  if (window.__VNS_HIGHLIGHTER__) return;
  const runtimeNs = globalThis.vnsHighlights;
  const runtimeApi = (typeof browser !== "undefined" && browser && browser.runtime) ? browser : chrome;

  const PAGE_KEY = runtimeNs.pageKeyForUrl(location.href);
  const STORAGE_KEY = runtimeNs.storageKeyForUrl(PAGE_KEY);
  let highlights = [];
  let pickerActive = false;
  let barColor = "yellow";

  const STYLE_ID = "vns-highlighter-style";
  function installStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = `
      ::highlight(vns-yellow) { background-color: rgba(255, 214, 74, .55); }
      ::highlight(vns-green) { background-color: rgba(126, 217, 133, .55); }
      ::highlight(vns-blue) { background-color: rgba(116, 184, 255, .5); }
      ::highlight(vns-pink) { background-color: rgba(255, 140, 190, .5); }
      ::highlight(vns-purple) { background-color: rgba(183, 148, 255, .5); }
      #vns-hl-bar { position: absolute; z-index: 2147483646; display: flex; gap: 4px; align-items: center; padding: 6px; border-radius: 10px; background: #1f2430; color: #eef; font: 13px/1.2 system-ui, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.35); }
      #vns-hl-bar button { cursor: pointer; border: 1px solid transparent; background: #2f3648; color: #dfe6f5; border-radius: 7px; padding: 6px 9px; font: inherit; }
      #vns-hl-bar button:hover { border-color: #6c8cff; color: #fff; }
      #vns-hl-bar .vns-hl-dot { width: 16px; height: 16px; border-radius: 50%; padding: 0; border: 2px solid transparent; }
      #vns-hl-bar .vns-hl-dot[data-c="yellow"] { background: #ffd64a; }
      #vns-hl-bar .vns-hl-dot[data-c="green"] { background: #7ed985; }
      #vns-hl-bar .vns-hl-dot[data-c="blue"] { background: #74b8ff; }
      #vns-hl-bar .vns-hl-dot[data-c="pink"] { background: #ff8cbe; }
      #vns-hl-bar .vns-hl-dot[data-c="purple"] { background: #b794ff; }
      #vns-hl-bar .vns-hl-dot[aria-pressed="true"] { border-color: #fff; transform: scale(1.15); }
      #vns-hl-bar .vns-hl-sep { width: 1px; height: 18px; background: #4b5570; margin: 0 2px; }
      #vns-hl-hint { position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; padding: 8px 12px; border-radius: 9px; background: #1f2430; color: #eef; font: 12px/1.4 system-ui, sans-serif; box-shadow: 0 4px 18px rgba(0,0,0,.3); }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  function buildContext(selText, range) {
    let quote = "";
    try {
      let node = range && range.commonAncestorContainer;
      if (node && node.nodeType === 3) node = node.parentNode;
      const block = node && node.closest ? node.closest("p, li, blockquote, td, dd, h1, h2, h3, h4, article") : null;
      quote = block ? runtimeNs.cleanText(block.innerText || block.textContent || "", 600) : "";
    } catch { quote = ""; }
    if (!quote || quote === selText) quote = "";
    return quote;
  }

  // -------- persistent highlight rendering (CSS Custom Highlight API) --------
  const CSS_PRIORITY = { yellow: "vns-yellow", green: "vns-green", blue: "vns-blue", pink: "vns-pink", purple: "vns-purple" };
  function supportsCssHighlights() {
    return typeof window.Highlight === "function" && typeof window.CSS !== "undefined" && CSS.highlights && typeof document.createTreeWalker === "function";
  }
  function clearRenderedHighlights() {
    if (!supportsCssHighlights()) return;
    try { for (const c of runtimeNs.HIGHLIGHT_COLORS) CSS.highlights.delete(CSS_PRIORITY[c]); } catch { /* ignore */ }
  }
  function renderHighlights() {
    clearRenderedHighlights();
    if (!highlights.length || !supportsCssHighlights()) return;
    const groups = {};
    for (const c of runtimeNs.HIGHLIGHT_COLORS) groups[c] = new window.Highlight();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        const p = n.parentNode;
        if (!p || !p.nodeName) return NodeFilter.FILTER_REJECT;
        const tag = p.nodeName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") return NodeFilter.FILTER_REJECT;
        return n.nodeValue && n.nodeValue.length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const textNodes = [];
    let n = null;
    while ((n = walker.nextNode())) textNodes.push(n);
    for (const h of highlights) {
      const needle = h.text.replace(/\n+/g, " ").trim();
      if (!needle || needle.length > 600) continue;
      const group = groups[h.color] || groups.yellow;
      for (const node of textNodes) {
        const idx = node.nodeValue.indexOf(needle);
        if (idx < 0) continue;
        const r = document.createRange();
        r.setStart(node, idx);
        r.setEnd(node, idx + needle.length);
        group.add(r);
        break;
      }
    }
    try {
      for (const c of runtimeNs.HIGHLIGHT_COLORS) if (groups[c].size > 0) CSS.highlights.set(CSS_PRIORITY[c], groups[c]);
    } catch { /* ignore DOM races */ }
  }

  // -------- storage --------
  async function loadHighlights() {
    try {
      const raw = await runtimeApi.storage.local.get(STORAGE_KEY);
      highlights = runtimeNs.normalizeHighlights(raw && raw[STORAGE_KEY]);
    } catch { highlights = []; }
    renderHighlights();
    return highlights;
  }
  async function persist() {
    try { await runtimeApi.storage.local.set({ [STORAGE_KEY]: highlights }); } catch { /* quota: keep session marks */ }
  }

  // -------- floating selection bar --------
  let bar = null;
  function hideBar() { if (bar) { bar.remove(); bar = null; } }
  function ensureBar(rect) {
    if (bar) { bar.remove(); bar = null; }
    bar = document.createElement("div");
    bar.id = "vns-hl-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "网页高亮");
    bar.addEventListener("mousedown", (e) => e.preventDefault());
    const dots = document.createElement("span");
    dots.style.cssText = "display:flex;gap:4px;align-items:center;";
    for (const c of runtimeNs.HIGHLIGHT_COLORS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "vns-hl-dot";
      b.dataset.c = c;
      b.title = { yellow: "黄色", green: "绿色", blue: "蓝色", pink: "粉色", purple: "紫色" }[c];
      b.setAttribute("aria-pressed", String(barColor === c));
      b.addEventListener("click", () => {
        barColor = c;
        for (const d of bar.querySelectorAll(".vns-hl-dot")) d.setAttribute("aria-pressed", String(d.dataset.c === c));
      });
      dots.appendChild(b);
    }
    bar.appendChild(dots);
    const sep = document.createElement("span");
    sep.className = "vns-hl-sep";
    bar.appendChild(sep);
    const mk = (label, title, handler) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.title = title;
      b.addEventListener("click", async (e) => { e.preventDefault(); e.stopPropagation(); await handler(); });
      return b;
    };
    bar.appendChild(mk("高亮", "保存选中文字（Ctrl+Alt+H）", () => saveSelection()));
    bar.appendChild(mk("写想法", "保存高亮并写一条批注", async () => {
      const saved = await saveSelection();
      if (saved) openNoteEditor(saved.id);
    }));
    bar.appendChild(mk("复制引用", "复制「> ==高亮==」到剪贴板", async () => {
      const sel = String(window.getSelection().toString() || "").trim();
      if (sel) { try { await navigator.clipboard.writeText("> ==" + sel + "=="); } catch { /* ignore */ } }
      hideBar();
    }));
    bar.appendChild(mk("×", "关闭", () => hideBar()));
    const top = Math.max(8, rect.top + window.scrollY - 46);
    const left = Math.min(Math.max(8, rect.left + window.scrollX + rect.width / 2 - 150), Math.max(8, document.documentElement.scrollWidth - 320));
    bar.style.left = left + "px";
    bar.style.top = top + "px";
    document.documentElement.appendChild(bar);
  }

  function currentSelectionInfo() {
    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || !sel.rangeCount) return null;
    const text = runtimeNs.cleanText(String(sel.toString() || ""), 4000);
    if (!text) return null;
    let quote = "";
    try { quote = buildContext(text, sel.getRangeAt(0)); } catch { quote = ""; }
    return { text, quote };
  }

  async function saveSelection() {
    const info = currentSelectionInfo();
    if (!info) { hideBar(); return null; }
    const rec = {
      text: info.text, quote: info.quote, color: barColor, note: "",
      url: location.href, title: runtimeNs.cleanText(document.title || "", 300), createdAt: Date.now(),
    };
    highlights = runtimeNs.addHighlight(highlights, rec);
    await persist();
    renderHighlights();
    hideBar();
    flashSaved(info.text);
    return highlights[highlights.length - 1];
  }

  function flashSaved(text) {
    const old = document.getElementById("vns-hl-hint");
    if (old) old.remove();
    const tip = document.createElement("div");
    tip.id = "vns-hl-hint";
    const flat = String(text || "").replace(/\s+/g, " ");
    tip.textContent = "已保存高亮：" + flat.slice(0, 24) + (flat.length > 24 ? "…" : "") + "（Ctrl+Alt+L 查看全部）";
    document.documentElement.appendChild(tip);
    setTimeout(() => { try { tip.remove(); } catch { /* ignore */ } }, 2200);
  }

  // -------- note editor for a highlight --------
  function openNoteEditor(id) {
    const h = highlights.find((x) => x.id === id);
    if (!h) return;
    const old = document.getElementById("vns-hl-note");
    if (old) old.remove();
    const dlg = document.createElement("div");
    dlg.id = "vns-hl-note";
    dlg.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);";
    const box = document.createElement("div");
    box.style.cssText = "width:min(560px,92vw);background:#1f2430;color:#eef;border-radius:12px;padding:14px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.5);";
    const title = document.createElement("div");
    title.textContent = "给高亮写想法";
    title.style.cssText = "font-weight:600;margin-bottom:8px;";
    const quote = document.createElement("div");
    quote.textContent = "== " + h.text.replace(/\n+/g, " ").slice(0, 200) + " ==";
    quote.style.cssText = "opacity:.8;margin-bottom:8px;max-height:90px;overflow:auto;";
    const ta = document.createElement("textarea");
    ta.value = h.note || "";
    ta.rows = 4;
    ta.placeholder = "你的想法（会写进导出笔记与高亮列表）…";
    ta.style.cssText = "width:100%;box-sizing:border-box;background:#2a3142;color:#eef;border:1px solid #4b5570;border-radius:8px;padding:8px;font:inherit;resize:vertical;";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px;justify-content:flex-end;margin-top:10px;";
    const mk = (label, primary) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText = "cursor:pointer;border-radius:8px;padding:6px 12px;border:1px solid transparent;font:inherit;" + (primary ? "background:#6c8cff;color:#061024;" : "background:#2f3648;color:#dfe6f5;");
      return b;
    };
    const cancel = mk("取消", false);
    const save = mk("保存", true);
    cancel.addEventListener("click", () => dlg.remove());
    save.addEventListener("click", async () => {
      highlights = runtimeNs.updateHighlightNote(highlights, h.id, ta.value);
      await persist();
      renderHighlights();
      dlg.remove();
    });
    ta.addEventListener("keydown", (e) => { if (e.key === "Escape") dlg.remove(); if ((e.ctrlKey || e.metaKey) && e.key === "Enter") save.click(); });
    row.appendChild(cancel);
    row.appendChild(save);
    box.append(title, quote, ta, row);
    dlg.appendChild(box);
    document.documentElement.appendChild(dlg);
    ta.focus();
  }

  // -------- list panel for highlights on this page --------
  function scrollToHighlight(h) {
    try {
      const needle = h.text.replace(/\n+/g, " ").trim().slice(0, 80);
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n = null;
      while ((n = walker.nextNode())) {
        if (n.nodeValue && n.nodeValue.includes(needle)) {
          const el = n.parentNode;
          if (el && el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "smooth" });
          break;
        }
      }
    } catch { /* ignore */ }
  }
  function toggleListPanel() {
    const old = document.getElementById("vns-hl-list");
    if (old) { old.remove(); return; }
    const panel = document.createElement("div");
    panel.id = "vns-hl-list";
    panel.style.cssText = "position:fixed;right:16px;top:16px;bottom:16px;width:min(380px,92vw);z-index:2147483647;background:#1f2430;color:#eef;border-radius:12px;padding:12px;font:13px/1.5 system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.5);display:flex;flex-direction:column;gap:8px;";
    const head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;justify-content:space-between;font-weight:600;font-size:14px;";
    head.textContent = "本页高亮（" + highlights.length + "）";
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.title = "关闭";
    close.style.cssText = "background:transparent;border:0;color:#eef;font-size:18px;cursor:pointer;";
    close.addEventListener("click", () => panel.remove());
    head.appendChild(close);
    panel.appendChild(head);
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "筛选高亮…";
    search.style.cssText = "width:100%;box-sizing:border-box;background:#2a3142;color:#eef;border:1px solid #4b5570;border-radius:8px;padding:6px 8px;font:inherit;";
    panel.appendChild(search);
    const body = document.createElement("div");
    body.style.cssText = "overflow:auto;flex:1;display:flex;flex-direction:column;gap:8px;";
    panel.appendChild(body);
    const mk = (label, fn, bg = "#2f3648", fg = "#dfe6f5") => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText = `cursor:pointer;border:0;background:${bg};color:${fg};border-radius:7px;padding:4px 8px;font:12px system-ui,sans-serif;`;
      b.addEventListener("click", fn);
      return b;
    };
    const renderList = () => {
      body.textContent = "";
      const items = runtimeNs.filterHighlights(highlights, search.value);
      if (!items.length) {
        const empty = document.createElement("div");
        empty.textContent = highlights.length ? "没有匹配的高亮。" : "还没有高亮。选中网页文字即可保存。";
        empty.style.opacity = ".7";
        body.appendChild(empty);
        return;
      }
      for (const h of items) {
        const card = document.createElement("div");
        card.style.cssText = "background:#2a3142;border-radius:9px;padding:8px;display:flex;flex-direction:column;gap:4px;";
        const txt = document.createElement("div");
        txt.textContent = "== " + h.text.replace(/\n+/g, " ").slice(0, 220) + (h.text.length > 220 ? "…" : "") + " ==";
        txt.style.cssText = "white-space:pre-wrap;cursor:pointer;";
        txt.title = "滚动到该处";
        txt.addEventListener("click", () => scrollToHighlight(h));
        card.appendChild(txt);
        if (h.note) {
          const note = document.createElement("div");
          note.textContent = "想法：" + h.note;
          note.style.cssText = "opacity:.85;white-space:pre-wrap;";
          card.appendChild(note);
        }
        const row = document.createElement("div");
        row.style.cssText = "display:flex;gap:6px;justify-content:flex-end;";
        row.append(
          mk("想法", () => openNoteEditor(h.id)),
          mk("复制引用", async () => { try { await navigator.clipboard.writeText(runtimeNs.highlightToMarkdown(h)); } catch { /* ignore */ } }),
          mk("删除", async () => {
            highlights = runtimeNs.removeHighlight(highlights, h.id);
            await persist();
            renderHighlights();
            head.firstChild.textContent = "本页高亮（" + highlights.length + "）";
            renderList();
          }),
        );
        card.appendChild(row);
        body.appendChild(card);
      }
    };
    search.addEventListener("input", renderList);
    renderList();
    document.documentElement.appendChild(panel);
  }

  // -------- element picker (image / block -> highlight) --------
  function startPicker() {
    if (pickerActive) { stopPicker(); return; }
    pickerActive = true;
    const hint = document.createElement("div");
    hint.id = "vns-hl-picker-hint";
    hint.textContent = "选择模式：点击图片或段落加入高亮，Esc 退出";
    hint.style.cssText = "position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483647;background:#6c8cff;color:#061024;padding:8px 14px;border-radius:999px;font:13px/1.2 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.3);";
    document.documentElement.appendChild(hint);
    let outlined = null;
    const onMove = (e) => {
      const el = e.target;
      if (!el || el.id === "vns-hl-picker-hint" || !el.style) return;
      if (outlined && outlined !== el) { outlined.style.outline = ""; outlined.style.outlineOffset = ""; }
      el.style.outline = "2px solid #6c8cff";
      el.style.outlineOffset = "2px";
      outlined = el;
    };
    const cleanup = () => {
      hint.remove();
      removeEventListener("mousemove", onMove, true);
      removeEventListener("click", onClick, true);
      removeEventListener("keydown", onKey, true);
      if (outlined) { outlined.style.outline = ""; outlined.style.outlineOffset = ""; }
      pickerActive = false;
    };
    const onKey = (e) => { if (e.key === "Escape") cleanup(); };
    const onClick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const el = e.target;
      cleanup();
      if (!el) return;
      if (el.tagName === "IMG" || el.tagName === "PICTURE") {
        const img = el.tagName === "PICTURE" ? el.querySelector("img") : el;
        const src = img ? img.currentSrc || img.src || "" : "";
        if (src && /^https?:/i.test(src)) {
        const rec = runtimeNs.addHighlight(highlights, { text: "[图片] " + (img.alt || document.title || "图片"), quote: src, color: barColor, note: "", url: location.href, title: document.title || "" });
          highlights = rec;
          await persist();
          flashSaved(img.alt || "图片");
        } else flashSaved("这张图片没有可用的 http(s) 地址");
        return;
      }
      const text = runtimeNs.cleanText(el.innerText || el.textContent || "", 2000);
      if (!text) return;
      highlights = runtimeNs.addHighlight(highlights, { text, quote: "", color: barColor, note: "", url: location.href, title: document.title || "" });
      await persist();
      renderHighlights();
      flashSaved(text);
    };
    addEventListener("mousemove", onMove, true);
    addEventListener("click", onClick, true);
    addEventListener("keydown", onKey, true);
  }
  function stopPicker() { pickerActive = false; const h = document.getElementById("vns-hl-picker-hint"); if (h) h.remove(); }

  // -------- events --------
  function onSelectionEnd() {
    const info = currentSelectionInfo();
    if (!info) { hideBar(); return; }
    try {
      const rect = window.getSelection().getRangeAt(0).getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) return;
      ensureBar(rect);
    } catch { /* ignore */ }
  }
  function onKeyDown(e) {
    if (!(e.ctrlKey || e.metaKey) || !e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "h") { e.preventDefault(); saveSelection(); }
    else if (k === "l") { e.preventDefault(); toggleListPanel(); }
  }
  function onOutside(e) { if (bar && !bar.contains(e.target)) hideBar(); }

  function setActive(on) {
    document.documentElement.dataset.vnsHlActive = on ? "1" : "0";
    if (on) {
      document.addEventListener("mouseup", onSelectionEnd, true);
      document.addEventListener("keydown", onKeyDown, true);
      document.addEventListener("mousedown", onOutside, true);
    } else {
      document.removeEventListener("mouseup", onSelectionEnd, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("mousedown", onOutside, true);
      stopPicker();
      hideBar();
    }
    const panel = document.getElementById("vns-hl-list");
    if (!on && panel) panel.remove();
    try {
      if (on) runtimeApi.storage.session.set({ ["vns.hlActive:" + PAGE_KEY]: true });
      else runtimeApi.storage.session.remove("vns.hlActive:" + PAGE_KEY);
    } catch { /* ignore */ }
  }

  async function toggleHighlighter() {
    const active = document.documentElement.dataset.vnsHlActive === "1";
    if (active) { setActive(false); return { active: false, count: highlights.length }; }
    installStyle();
    await loadHighlights();
    setActive(true);
    return { active: true, count: highlights.length };
  }

  async function addHighlightFromMessage(msg) {
    highlights = runtimeNs.addHighlight(highlights, { ...msg, url: location.href, title: document.title || "", createdAt: Date.now() });
    await persist();
    renderHighlights();
    return highlights;
  }
  async function deleteHighlightFromMessage(id) {
    highlights = runtimeNs.removeHighlight(highlights, id);
    await persist();
    renderHighlights();
    return highlights;
  }
  async function clearHighlights() {
    highlights = [];
    await persist();
    clearRenderedHighlights();
    return highlights;
  }

  const active = () => document.documentElement.dataset.vnsHlActive === "1";
  function handleMessage(msg, _sender, sendResponse) {
    if (!msg || msg.type !== "vns.highlights") return false;
    const op = msg.op || "";
    const reply = (promise) => { promise.then(sendResponse).catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) })); return true; };
    if (op === "toggle") return reply((async () => { installStyle(); return { ok: true, ...(await toggleHighlighter()) }; })());
    if (op === "read") return reply((async () => ({ ok: true, highlights: await loadHighlights(), pageKey: PAGE_KEY, active: active() }))());
    if (op === "refresh") return reply(loadHighlights().then((h) => ({ ok: true, highlights: h })));
    if (op === "add") return reply((async () => { installStyle(); return { ok: true, highlights: await addHighlightFromMessage(msg) }; })());
    if (op === "delete") return reply(deleteHighlightFromMessage(msg.id).then((h) => ({ ok: true, highlights: h })));
    if (op === "clear") return reply(clearHighlights().then((h) => ({ ok: true, highlights: h })));
    if (op === "saveSelection") return reply(saveSelection().then((saved) => ({ ok: true, saved, highlights })));
    if (op === "list") { toggleListPanel(); return reply(Promise.resolve({ ok: true })); }
    if (op === "picker") { startPicker(); return reply(Promise.resolve({ ok: true })); }
    sendResponse({ ok: false, error: "unknown op" });
    return false;
  }
  window.__VNS_HIGHLIGHTER__ = {
    pageKey: PAGE_KEY,
    read: loadHighlights,
    add: addHighlightFromMessage,
    delete: deleteHighlightFromMessage,
    clear: clearHighlights,
    toggle: toggleHighlighter,
    saveSelection,
    list: toggleListPanel,
    picker: startPicker,
    getHighlights: () => highlights,
    onMessage: handleMessage,
  };

  // Only the world that owns the listener (background-injected or the bundled
  // content script) registers it; a locate-only pass from queryHighlights
  // calls the exported read() without touching runtimeApi.runtime.
  if (!window.__VNS_HL_LOCATE_ONLY__ && runtimeApi.runtime && runtimeApi.runtime.onMessage) runtimeApi.runtime.onMessage.addListener(handleMessage);

  try {
    if (runtimeApi.storage && runtimeApi.storage.session && runtimeApi.storage.session.get) {
      runtimeApi.storage.session.get(["vns.hlActive:" + PAGE_KEY]).then((raw) => {
        if (raw && raw["vns.hlActive:" + PAGE_KEY] && !active()) { installStyle(); loadHighlights().then(() => setActive(true)); }
      }).catch(() => { /* ignore */ });
    }
  } catch { /* ignore */ }
})();
