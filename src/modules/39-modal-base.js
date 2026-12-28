/* 弹窗公共基类（VnsModalBase）：统一弹窗外壳、按钮行、Esc 关闭、定时器与内容清理。
 * 放在 40+ 各弹窗模块之前加载；只封装重复样板，不改变继承者自己的 DOM 结构与交互。 */

class VnsModalBase extends Modal {
  constructor(app) {
    super(app);
    this._vnsTimers = new Set();
    this._vnsEsc = null;
  }

  /**
   * 弹窗外壳：加样式类 + 设标题。esc 默认 true（捕获阶段监听 Esc 并关闭，可在 onModalEscape 返回 false 拦截）。
   * 调用后各弹窗继续往 this.contentEl 画自己的内容。
   */
  setupModal(opts = {}) {
    if (opts.cls) { try { this.modalEl.addClass(opts.cls); } catch (e) { /* ignore */ } }
    if (opts.title) { try { this.titleEl.setText(opts.title); } catch (e) { /* ignore */ } }
    if (opts.esc !== false) this._bindModalEsc();
    return this;
  }

  _bindModalEsc() {
    if (this._vnsEsc) return;
    const host = this.contentEl || this.modalEl;
    const doc = (host && (host.ownerDocument || host.doc)) || (typeof document !== "undefined" ? document : null);
    if (!doc || typeof doc.addEventListener !== "function") return;
    const handler = (ev) => {
      if (!ev || (ev.key !== "Escape" && ev.code !== "Escape")) return;
      if (typeof this.onModalEscape === "function" && this.onModalEscape(ev) === false) return;
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { /* ignore */ }
      this.close();
    };
    try { doc.addEventListener("keydown", handler, true); } catch (e) { return; }
    this._vnsEsc = { doc, handler };
  }

  /** 按钮行：container 里建一个 cls 容器，按 defs（{ key, text, cls, onClick }）顺序建按钮，返回 { row, btn } */
  addModalButtons(container, cls, defs) {
    const row = container.createDiv({ cls });
    const btn = {};
    for (const d of defs || []) {
      const opts = { text: d.text || "" };
      if (d.cls) opts.cls = d.cls;
      const el = row.createEl("button", opts);
      if (typeof d.onClick === "function") el.onclick = d.onClick;
      if (d.key) btn[d.key] = el;
    }
    return { row, btn };
  }

  /** 弹窗内定时器：统一登记，关闭时一起清掉（延时用 modalLater，轮询用 modalEvery） */
  modalLater(fn, ms) {
    const id = setTimeout(() => {
      this._vnsTimers.delete(id);
      try { fn(); } catch (e) { /* ignore */ }
    }, ms);
    this._vnsTimers.add(id);
    return id;
  }

  modalEvery(fn, ms) {
    const id = setInterval(() => {
      try { fn(); } catch (e) { /* ignore */ }
    }, ms);
    this._vnsTimers.add(id);
    return id;
  }

  clearModalTimer(id) {
    if (!id) return;
    try { clearTimeout(id); } catch (e) { /* ignore */ }
    try { clearInterval(id); } catch (e) { /* ignore */ }
    this._vnsTimers.delete(id);
  }

  _clearModalTimers() {
    for (const id of this._vnsTimers) {
      try { clearTimeout(id); } catch (e) { /* ignore */ }
      try { clearInterval(id); } catch (e) { /* ignore */ }
    }
    this._vnsTimers.clear();
  }

  /** 关闭清理：摘掉 Esc 监听 → 清定时器 → 清空内容区（继承者重写 onClose 时记得调 teardownModal） */
  teardownModal() {
    if (this._vnsEsc) {
      try { this._vnsEsc.doc.removeEventListener("keydown", this._vnsEsc.handler, true); } catch (e) { /* ignore */ }
      this._vnsEsc = null;
    }
    this._clearModalTimers();
    try { if (this.contentEl) this.contentEl.empty(); } catch (e) { /* ignore */ }
  }

  onClose() {
    this.teardownModal();
  }
}
