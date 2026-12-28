/* 本地文件选择 + URL 输入弹窗（纯搬迁；测试按类名跨文件查找） */

class LocalChooserModal extends Modal {
  constructor(app, onVault, onDisk) {
    super(app);
    this.onVault = onVault;
    this.onDisk = onDisk;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "打开本地文件" });
    const row = contentEl.createDiv();
    setElStyle(row, "cssText", "display:flex;gap:8px;margin:12px 0 8px");
    const b1 = row.createEl("button", { text: "库内文件（按名称搜索）" });
    b1.onclick = () => { this.close(); this.onVault(); };
    const b2 = row.createEl("button", { cls: "mod-cta", text: "从磁盘选择…" });
    b2.onclick = () => { this.close(); this.onDisk(); };
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: "支持音视频、PDF、Markdown 与纯文本；也可以把完整路径（例如 D:\\视频\\a.mp4、D:\\资料\\手册.pdf）直接粘到地址栏，回车打开。",
    });
  }
  onClose() { this.contentEl.empty(); }
}

/* 确认弹窗：外部协议链接（obsidian://vns?...）触发「导入 / 打开收藏同步」前先问一句 */
class VnsConfirmModal extends Modal {
  constructor(app, opts, onOk) {
    super(app);
    this.opts = opts || {};
    this.onOk = onOk;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: this.opts.title || "确认操作" });
    if (this.opts.detail) contentEl.createEl("p", { text: this.opts.detail, cls: "setting-item-description" });
    const row = contentEl.createDiv({ cls: "vns-confirm-row" });
    const ok = row.createEl("button", { cls: "mod-cta", text: this.opts.okText || "继续" });
    // 必须先执行 onOk 再 close：close() 会同步回调 onClose，调用方的 onClose 可能会把结果判成「取消」
    ok.onclick = () => { this.chosen = true; try { this.onOk(); } catch (e) { /* ignore */ } this.close(); };
    const cancel = row.createEl("button", { text: this.opts.cancelText || "取消" });
    cancel.onclick = () => { this.chosen = false; this.close(); };
  }
  onClose() { this.contentEl.empty(); }
}

class UrlModal extends Modal {
  constructor(app, onSubmit, initial, titleText, okText) {
    super(app);
    this.onSubmit = onSubmit;
    this.initial = initial || "";
    this.titleText = titleText || "贴一个链接";
    this.okText = okText || "生成笔记";
  }
  onOpen() {
    const { contentEl } = this;
    // 与播放器顶部输入行像素级同款：vns-input-row + vns-url + vns-btn-group（▶ 主按钮 + ✕ 清除）
    // 无标题行——基准图（播放器 toolbar）里输入行就是第一行
    this.modalEl.addClass("vns-url-modal");
    const row = contentEl.createDiv({ cls: "vns-input-row" });
    const input = row.createEl("input", { type: "text", cls: "vns-url", placeholder: "粘贴视频 / 网页链接…" });
    input.value = this.initial;
    input.focus();
    const btns = row.createDiv({ cls: "vns-btn-group" });
    const submit = () => { this.close(); this.onSubmit(input.value.trim()); };
    const ok = vnsButton(btns, this.okText, "is-accent", "play");
    ok.addEventListener("click", submit);
    const clearBtn = btns.createEl("button", { cls: "clickable-icon" });
    clearBtn.setAttribute("aria-label", "清除");
    setVnsTooltip(clearBtn, "清空输入");
    setCtlIcon(clearBtn, "x");
    clearBtn.addEventListener("click", () => { input.value = ""; input.focus(); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  }
  onClose() { this.contentEl.empty(); }
}
