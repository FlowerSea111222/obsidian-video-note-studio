/* 设置页 VnsSettingTab（纯搬迁） */

class VnsSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this._rendered = false;   // 本次打开设置页期间已经画过一次
    this._jump = false;       // 下一次 display() 来自外部跳转：要滚到目标分区，不沿用旧位置
    this._keyCapture = null;  // 正在等待用户按键的快捷键捕获监听器
    this._mouseCapture = null; // 正在等待用户单击/双击的鼠标快捷键捕获
  }

  /** 外部跳转（「去登录 B站」/「反馈邮箱」）用：切到某个分区并重画 */
  setSection(sec) {
    this._setSec = String(sec || "basic");
    this._jump = true;
    this._jumpOpenBili = this._setSec === "play";   // 「去登录 B站」跳过来：把 B站条目展开
    this._jumpOpenAsr = this._setSec === "asr";      // 「打开环境体检与安装」跳过来：把体检面板展开
    this.display();
  }

  /** 文本输入防抖落盘：连续敲字只在停下 350ms 后保存一次（字节级输入不再每个字符写一次 data.json） */
  scheduleSave() {
    if (this._textSaveTimer) clearTimeout(this._textSaveTimer);
    this._textSaveTimer = setTimeout(() => {
      this._textSaveTimer = 0;
      try { Promise.resolve(this.plugin.saveSettings()).catch(() => {}); } catch (e) { /* ignore */ }
    }, 350);
  }

  /** 立刻把排队的文本保存落盘（离开设置页 / 失焦时调用，避免丢最后一个字符） */
  flushPendingSave() {
    if (this._textSaveTimer) { clearTimeout(this._textSaveTimer); this._textSaveTimer = 0; }
    try { return Promise.resolve(this.plugin.saveSettings()).catch(() => {}); } catch (e) { return Promise.resolve(); }
  }

  /** 离开设置页：下次打开从头开始（或滚到 _setSec），不沿用上次的滚动位置，平台展开区回到默认收起 */
  hide() {
    this.flushPendingSave();
    if (this._watchFolderTimer) { clearTimeout(this._watchFolderTimer); this._watchFolderTimer = 0; }
    this._rendered = false;
    this._platformOpen = null;
    this.dropKeyCapture();
    this.dropMouseCapture();
  }

  /** 移除快捷键「等待按键」的监听：设置页可能在独立窗口里，必须从当初挂的那个窗口移除 */
  dropKeyCapture() {
    if (this._keyCapture) {
      try { (this._keyCaptureDoc || document).removeEventListener("keydown", this._keyCapture, true); } catch (e) { /* ignore */ }
      try { if (this._keyCaptureWin) this._keyCaptureWin.removeEventListener("keydown", this._keyCapture, true); } catch (e) { /* ignore */ }
    }
    if (this._keyCaptureGuard) {
      try { (this._keyCaptureDoc || document).removeEventListener("mousedown", this._keyCaptureGuard, true); } catch (e) { /* ignore */ }
    }
    const restore = this._keyCaptureRestore;
    this._keyCapture = null;
    this._keyCaptureGuard = null;
    this._keyCaptureDoc = null;
    this._keyCaptureWin = null;
    this._keyCaptureRestore = null;
    if (typeof restore === "function") { try { restore(); } catch (e) { /* ignore */ } }
  }

  /** 移除快捷键「等待鼠标单击/双击」的监听（同样从设置页所在的窗口移除，并恢复行上的提示文案） */
  dropMouseCapture() {
    const mc = this._mouseCapture;
    if (mc) {
      const doc = this._mouseCaptureDoc || document;
      try { doc.removeEventListener("click", mc.onClick, true); } catch (e) { /* ignore */ }
      try { doc.removeEventListener("keydown", mc.onKeyDown, true); } catch (e) { /* ignore */ }
      const win = this._mouseCaptureWin;
      if (win) {
        try { win.removeEventListener("click", mc.onClick, true); } catch (e) { /* ignore */ }
        try { win.removeEventListener("keydown", mc.onKeyDown, true); } catch (e) { /* ignore */ }
      }
      try { mc.recognizer.cancel(); } catch (e) { /* ignore */ }
    }
    const restore = this._mouseCaptureRestore;
    this._mouseCapture = null;
    this._mouseCaptureDoc = null;
    this._mouseCaptureWin = null;
    this._mouseCaptureRestore = null;
    if (typeof restore === "function") { try { restore(); } catch (e) { /* ignore */ } }
  }

  /**
   * display() 整页重画会丢掉滚动位置：先记下滚动容器与 scrollTop，画完再写回。
   * 设置页的滚动发生在 containerEl 的祖先上（.vertical-tab-content），所以往上找。
   */
  captureScroll() {
    const saved = [];
    let el = this.containerEl;
    while (el && el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1) saved.push([el, el.scrollTop]);
      el = el.parentElement;
    }
    return saved;
  }

  restoreScroll(saved) {
    const apply = () => { for (const [el, top] of saved) { try { el.scrollTop = top; } catch (e) { /* ignore */ } } };
    apply();
    setTimeout(apply, 0);   // 布局稳定后再补一次，避免内容高度变化把位置冲掉
  }

  /** 登录态一行概要（设置页顶层条目的说明文字） */
  biliLoginSummary() {
    const u = this.plugin.settings.biliUser;
    return this.plugin.hasBiliLogin()
      ? `已登录${u && u.uname ? `：${u.uname}` : ""}；视频使用账号可用清晰度`
      : "未登录；扫码后 B站播放器使用你的账号可用清晰度";
  }
  douyinLoginSummary() {
    let info = "";
    try { info = this.plugin.hasDouyinLogin() ? this.plugin.douyinCookieInfo() : ""; } catch (e) { /* ignore */ }
    return info ? `已登录抖音（${info}）` : "未登录，点「重新抓取」打开登录窗口扫码登录";
  }

  /**
   * 平台条目的展开区：顶层一行只显示登录状态概要，其余平台选项都收在这一行正下方的展开区里（默认收起）。
   * 与「收件箱目录」展开区同一套结构（与该行同级、紧跟其后），行内的 flex 不会把展开区拉到右边。
   * 返回 { fold, mount, setOpen }：mount 是展开区容器（dataset.sec 已设），后续 new Setting(mount) 的行都落在展开区里。
   */
  mountPlatformFold(rowEl, groupEl, secId, btnCtl, label, onToggle) {
    const fold = groupEl.createEl("div", { cls: "vns-env-fold vns-platform-fold" });
    fold.dataset.sec = secId;
    if (rowEl.parentElement === groupEl) {
      if (typeof rowEl.insertAdjacentElement === "function") rowEl.insertAdjacentElement("afterend", fold);
      else if (typeof groupEl.insertAfter === "function") groupEl.insertAfter(fold, rowEl);
      else if (rowEl.nextSibling) groupEl.insertBefore(fold, rowEl.nextSibling);
    }
    setElStyle(fold, "display", "none");
    const setOpen = (open) => {
      fold.classList.toggle("is-open", open);
      setElStyle(fold, "display", open ? "" : "none");
      rowEl.toggleClass("is-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.setAttribute("aria-label", open ? `收起${label}` : `展开${label}`);
      try { if (onToggle) onToggle(open); } catch (e) { /* ignore */ }
    };
    const btn = btnCtl.createSpan({ cls: "vns-env-fold-btn vns-platform-fold-btn" });
    btn.setAttribute("role", "button");
    btn.tabIndex = 0;
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", `展开${label}`);
    try { setIcon(btn, "chevron-down"); } catch (e) { btn.setText("▾"); }
    btn.onclick = () => setOpen(!fold.classList.contains("is-open"));
    btn.onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setOpen(!fold.classList.contains("is-open")); }
    };
    // 开关只剩一枚向下箭头（用户要求：连「更多设置」几个字也去掉），语义放进 aria-label
    if (typeof btnCtl.insertBefore === "function" && btnCtl.firstChild) btnCtl.insertBefore(btn, btnCtl.firstChild);
    return { fold, mount: fold, setOpen };
  }

display() {
    const { containerEl } = this;
    this.dropKeyCapture();
    // 页面内的重画（改了开关、切了路由）要原地不动；外部跳转 / 首次打开才滚到目标分区
    const keepScroll = (this._rendered && !this._jump) ? this.captureScroll() : null;
    containerEl.empty();
    containerEl.addClass("vns-settings");
    const s = this.plugin.settings;

    // ---------- 顶部：标题 / 分区导航 / 搜索 ----------
    // 分区图标用 lucide（与 Obsidian 设置页左侧栏一致），避免一排同权重药丸按钮挤成两行
    // 分区按「用户想做什么」分，不按代码模块分：
    //   笔记 = 存哪 + 怎么生成；播放 = 播放器行为 + 视频源 + PDF/阅读器；
    //   转录 = 字幕/Whisper + 额外文件下载（体检探测的全是转录依赖，本来就该在一起）；
    //   支持 = 反馈 + 使用统计。
    // 分区内再用 h4 子标题分组，避免一个分区里十几项平铺。
    const SECTIONS = [
      ["note", "笔记", "notebook-pen"],
      ["play", "播放与阅读", "play-circle"],
      ["asr", "转录与环境", "mic"],
      ["api", "模型 API", "cpu"],
      ["help", "支持与反馈", "life-buoy"],
    ];
    // 旧分区 id → 新分区 id：openSettingsTo() 的历史调用点还在用旧名字
    const SECTION_ALIAS = {
      basic: "note", gen: "note",
      video: "play", reader: "play",
      env: "asr", whisper: "asr",
      fav: "play",   // 收藏夹分区已并进「播放与阅读 → 平台」窗口
      support: "help",
    };
    if (SECTION_ALIAS[this._setSec]) this._setSec = SECTION_ALIAS[this._setSec];
    if (!SECTIONS.some(([id]) => id === this._setSec)) this._setSec = "note";

    const head = containerEl.createDiv({ cls: "vns-set-head" });
    const headRow = head.createDiv({ cls: "vns-set-head-row" });
    headRow.createEl("h2", { text: "Video Note Studio" });
    const ver = (this.plugin.manifest && this.plugin.manifest.version) || "";
    if (ver) headRow.createSpan({ cls: "vns-set-version", text: `v${ver}` });

    // 单栏：不设侧栏，六个分区纵向排布，顶部直接进入第一分区。
    // 外部跳转（openSettingsTo）不再切分区，改为滚动定位（见 scrollToSection）。

    const body = containerEl.createDiv({ cls: "vns-set-body" });
    // 「显示高级选项」总开关已删除（用户要求）：低频项都躺在 <details> 里，想看点开就是，
    // 不需要一个全局开关替用户提前决定看什么。

    // 说明文案全部保留（含路径、登录态这类「哪里找、什么状态」的信息）。
    // 旧的 KEEP_DESC + stripDescs() 曾把不含特定关键词的说明整块删掉，设置项因此失去解释。

    const sections = {};
    for (const [id, title, icon] of SECTIONS) {
      const el = body.createDiv({ cls: "vns-set-section" });
      el.dataset.sec = id;
      const h3 = el.createDiv({ cls: "vns-set-section-head" });
      // 分区标题 = lucide 图标 + 文字：图标只是辅助，标题文字已经说明了分区
      const ic = h3.createSpan({ cls: "vns-set-section-icon" });
      try { setIcon(ic, icon); } catch (e) { /* 图标缺失不影响标题 */ }
      ic.setAttribute("aria-hidden", "true");
      h3.createEl("h3", { text: title });
      sections[id] = el;
    }
    /** 外部跳转（openSettingsTo）与重渲染回位用：滚到某个分区顶部 */
    const scrollToSection = (id) => {
      const el = sections[id];
      if (el && typeof el.scrollIntoView === "function") {
        try { el.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) { /* ignore */ }
      }
    };


    // 分区标题右侧的小徽标：该分区设置项数量。
    // 数量要等整页画完才准，所以轮询到稳定为止（最多 3s）。
    let _badgeTimer = 0, _badgeTries = 0, _badgePrev = "";
    const paintBadges = () => {
      const sig = SECTIONS.map(([sid]) => sections[sid].querySelectorAll(".setting-item").length).join(",");
      for (const [sid] of SECTIONS) {
        const n = sections[sid].querySelectorAll(".setting-item").length;
        const headEl = sections[sid].querySelector(".vns-set-section-head");
        if (!headEl) continue;
        let badge = headEl.querySelector(".vns-set-section-count");
        if (!badge) badge = headEl.createSpan({ cls: "vns-set-section-count" });
        if (n) badge.setText(String(n)); else badge.setText("");
      }
      _badgeTries += 1;
      if (_badgeTries < 15 && sig !== _badgePrev) { _badgePrev = sig; _badgeTimer = setTimeout(paintBadges, 200); }
    };
    paintBadges();

    // 从 openSettingsTo() 进来（或首次打开）时滚到当前分区；
    // 页面内重画沿用原来的滚动位置（见 display() 末尾），普通打开时 note 在最顶上，不必滚。
    if (!keepScroll && this._setSec && this._setSec !== "note") {
      setTimeout(() => scrollToSection(this._setSec), 0);
    }

    // ---------- 分区容器与公共构件 ----------
    /** 当前挂载点：sub() 之后为该组的卡片容器（选项进同一块背景框） */
    let mount = null;
    const sec = (id) => (mount && mount.dataset && mount.dataset.sec === id) ? mount : sections[id];
    /**
     * 分区内的分组：一块卡片容器。不再画小标题（用户要求去掉这一层，靠分区标题 + 行名认路），
     * desc 仍保留，作为卡片上方的一句说明。
     * opts.fold = 低频项收进 <details>，默认收起；此时 summary 是开关本身，不是标题。
     * 返回的 el 上挂了 foldEl（details 元素），给「展开后才干活」的组用。
     */
    const subGroups = {};
    const sub = (id, title, desc, opts) => {
      // 一个分区共用一块大卡：sub 只往里追加内容，不再各自开卡
      let host = subGroups[id];
      if (!host) {
        host = sections[id].createDiv({ cls: "vns-set-group" });
        host.dataset.sec = id;
        subGroups[id] = host;
      }
      if (opts && opts.fold) {
        // 低频项收进卡内折叠区块：summary 行 = 向下箭头 + 标题，展开时箭头旋转
        const foldEl = host.createEl("details", { cls: "vns-set-fold" });
        foldEl.open = false;   // 默认收起：原来的「显示高级选项」总开关已删，一律由用户自己点开
        const sum = foldEl.createEl("summary", { cls: "vns-set-fold-toggle" });
        // 箭头只留右侧一枚（CSS ::after），不在标题前再画一个
        sum.createSpan({ text: title || "更多" });
        host = foldEl.createDiv({ cls: "vns-set-fold-body" });
        host.dataset.sec = id;   // sec(id) 按 mount.dataset.sec 认容器，折叠体里的行要挂进折叠体
        host.foldEl = foldEl;    // 外部跳转（如「环境体检与安装」）可直接展开这一块
        if (desc) host.createDiv({ cls: "vns-set-group-desc", text: desc });
      } else if (desc) {
        host.createDiv({ cls: "vns-set-group-desc", text: desc });
      }
      mount = host;
      return host;
    };
    /** 一条设置对应的 DOM 行（Obsidian 是 settingEl；测试桩只有 controlEl） */
    const rowEl = (st) => st.settingEl || st.controlEl;
    /** 条件显示：cond() 为假时整行隐藏（只切 class，不重渲染、不丢滚动位置） */
    // 标记设置行（替代 CSS 的 :has 选择器——Obsidian 样式检查警告 :has 有性能问题）：
    //  - 组内最后一条「未隐藏」的 .setting-item（按同一父元素下的后续兄弟判断，等价 :has(~ .setting-item:not(.is-off))）→ is-last-vis
    //  - 行内含 textarea → is-textarea；行内含 .vns-prompt-area → is-prompt-row
    //  - 收件箱目录行紧跟着展开中的 .vns-inbox-fold → is-before-open-fold
    //  - 展开中的收件箱目录折叠区后面还有未隐藏行 → is-followed
    const markSettingRows = () => {
      try {
        const hasCls = (el, c) => !!(el && el.classList && typeof el.classList.contains === "function" && el.classList.contains(c));
        const kidsOf = (el) => Array.from((el && el.children) || []);
        const nextVisibleSibling = (el, wantItem) => {
          const kids = kidsOf(el && el.parentElement);
          const at = kids.indexOf(el);
          if (at < 0) return null;
          for (let i = at + 1; i < kids.length; i++) {
            const k = kids[i];
            if (!k) continue;
            if (wantItem) {
              if (hasCls(k, "setting-item") && !hasCls(k, "is-off")) return k;
            } else if (hasCls(k, "vns-inbox-fold") && hasCls(k, "is-open")) {
              return k;
            }
          }
          return null;
        };
        for (const secEl of Object.values(sections)) {
          if (!secEl || typeof secEl.querySelectorAll !== "function") continue;
          let groups = [];
          try { groups = Array.from(secEl.querySelectorAll(".vns-set-group")); } catch (e) { groups = []; }
          for (const group of groups) {
            let items = [];
            try { items = Array.from(group.querySelectorAll(".setting-item")); } catch (e) { items = []; }
            for (const it of items) {
              const hasTa = typeof it.querySelector === "function" && !!it.querySelector("textarea");
              const hasPrompt = typeof it.querySelector === "function" && !!it.querySelector(".vns-prompt-area");
              try {
                it.classList.toggle("is-textarea", hasTa);
                it.classList.toggle("is-prompt-row", hasPrompt);
              } catch (e) { /* ignore */ }
              try { it.classList.toggle("is-last-vis", !nextVisibleSibling(it, true)); } catch (e) { /* ignore */ }
              try { it.classList.toggle("is-before-open-fold", !!nextVisibleSibling(it, false)); } catch (e) { /* ignore */ }
            }
            let inboxFolds = [];
            try { inboxFolds = Array.from(group.querySelectorAll(".vns-inbox-fold")); } catch (e) { inboxFolds = []; }
            for (const fold of inboxFolds) {
              const open = hasCls(fold, "is-open");
              let followed = false;
              if (open) {
                // 折叠区后面还有未隐藏的设置行（同一父元素下的后续兄弟）
                const sibs = kidsOf(fold.parentElement);
                const at = sibs.indexOf(fold);
                for (let i = at + 1; at >= 0 && i < sibs.length; i++) {
                  if (hasCls(sibs[i], "setting-item") && !hasCls(sibs[i], "is-off")) { followed = true; break; }
                }
              }
              try { fold.classList.toggle("is-followed", followed); } catch (e) { /* ignore */ }
            }
          }
        }
      } catch (e) { /* 测试桩没有这些 DOM API 时忽略 */ }
    };
    const hideWhen = (st, cond) => {
      const paint = () => {
        try { rowEl(st).toggleClass("is-off", !cond()); } catch (e) { /* ignore */ }
        markSettingRows();
      };
      paint();
      return paint;
    };
    const text = (id, name, key, desc, ph) => new Setting(sec(id)).setName(name).setDesc(desc || "")
      .addText((t) => {
        const tt = t.setPlaceholder(ph || "").setValue(s[key] ?? "")
          .onChange((v) => {
            if (key === "contentRoot") s.inboxFolder = v.trim();
            s[key] = v.trim(); this.scheduleSave();
          });
        try {
          if (tt && tt.inputEl && tt.inputEl.addEventListener) tt.inputEl.addEventListener("blur", () => { this.flushPendingSave(); });
        } catch (e) { /* ignore */ }
        return tt;
      });
    /**
     * 密码型字段（API Key 这类）：磁盘上存密文，界面只显示状态、不回显明文。
     * 交互：粘贴 → 保存（立即加密落盘）→ 输入框清空；清除则删掉本机密文。
     */
    const secretSetting = (id, name, key, desc) => {
      const setting = new Setting(sec(id)).setName(name).setDesc(desc || "");
      const row = setting.controlEl.createDiv({ cls: "vns-secret-row" });
      const input = row.createEl("input", {
        cls: "vns-secret-input",
        attr: { type: "password", placeholder: "粘贴 API Key（留空表示不修改）", autocomplete: "off", spellcheck: "false" },
      });
      const saveBtn = row.createEl("button", { cls: "vns-secret-btn", text: "保存" });
      const clearBtn = row.createEl("button", { cls: "vns-secret-btn", text: "清除" });
      const state = setting.descEl.createDiv({ cls: "vns-secret-state" });
      const paint = () => {
        const has = !!s[key];
        const available = !!getSafeStorage();
        state.setText(has
          ? (available ? "已保存 · 系统钥匙串加密（仅本机，不上传）" : "仅在内存中；本机钥匙串不可用，无法加密落盘")
          : "未设置");
        state.toggleClass("is-empty", !has);
      };
      paint();
      saveBtn.addEventListener("click", async () => {
        const v = input.value.trim();
        if (!v) { vnsNotice("先粘贴 API Key，再点「保存」"); return; }
        if (!getSafeStorage()) { vnsNotice("当前环境拿不到系统钥匙串（safeStorage），为安全起见不保存明文密钥", 12000); return; }
        s[key] = v;
        input.value = "";
        await this.plugin.saveSettings();
        paint();
        vnsNotice("已加密保存到本机（data.json 里只有密文）", 6000);
      });
      clearBtn.addEventListener("click", async () => {
        s[key] = "";
        input.value = "";
        await this.plugin.saveSettings();
        paint();
        vnsNotice("已清除本机保存的 API Key", 6000);
      });
    };
    const toggle = (id, name, key, desc, after) => new Setting(sec(id)).setName(name).setDesc(desc || "")
      .addToggle((t) => t.setValue(!!s[key])
        .onChange(async (v) => { s[key] = v; await this.plugin.saveSettings(); if (after) after(v); }));
    /** 固定选项下拉（Whisper 模型 / 设备 / 语言这类「不让用户手打」的字段） */
    const selectSetting = (id, name, key, desc, options, allowEmptyLabel) => new Setting(sec(id))
      .setName(name).setDesc(desc || "")
      .addDropdown((d) => {
        for (const [value, label] of options) d.addOption(value, label);
        if (allowEmptyLabel) d.addOption("", allowEmptyLabel);
        d.setValue(String(s[key] ?? "")).onChange(async (v) => { s[key] = v; await this.plugin.saveSettings(); });
      });
    // 模型选择：目录推荐（models.json，可更新）→“自动”；或指定模型（实时 /models 列表，可刷新）。
    // 显式指定的模型即使不在实时列表里也保留为选项，目录更新或服务商改列表都不会悄悄改用户的选择。
    const modelSetting = (id, name, key, desc) => {
      const task = Object.keys(MODEL_SETTING_KEY).find((t) => MODEL_SETTING_KEY[t] === key) || "chat";
      const service = () => catalogModelService(s);
      const getModels = () => {
        if (service() === "magpie") return Array.isArray(this.plugin.magpieModels) ? this.plugin.magpieModels : [];
        return Array.isArray(this._llmModels) ? this._llmModels : [];
      };
      const refresh = async () => {
        const live = await this.plugin.refreshLiveModels({ fetchLlmModels, fetchMagpieModels: this.plugin.fetchMagpieModels.bind(this.plugin) });
        return live;
      };
      const setting = new Setting(sec(id)).setName(name).setDesc(desc || "");
      const select = setting.controlEl.createEl("select", { cls: "dropdown vns-model-select" });
      const status = setting.descEl.createDiv({ cls: "vns-model-catalog-status" });
      const populate = () => {
        select.empty();
        const svc = service();
        const current = String(s[key] ?? "").trim();
        const live = getModels();
        const box = (this.plugin.modelCatalog && this.plugin.modelCatalog[svc]) || {};
        const recommended = catalogPick(this.plugin.modelCatalog, svc, task);
        select.createEl("option", { value: MODEL_AUTO_VALUE, text: recommended ? `自动（推荐：${recommended}）` : "自动（按任务从目录推荐）" });
        if (!current && svc === "deepseek" && task === "chat") select.createEl("option", { value: "", text: "（默认 / 不指定）" });
        const options = catalogLiveOptions(this.plugin.modelCatalog, svc, live).filter(([v]) => v !== MODEL_AUTO_VALUE);
        for (const [v, label] of options) {
          const opt = select.createEl("option", { value: v, text: label === v ? v : `${label} · ${v}` });
          if (v === current) opt.selected = true;
        }
        const known = options.some(([v]) => v === current);
        if (current && current !== MODEL_AUTO_VALUE && !known) {
          const opt = select.createEl("option", { value: current, text: `${current}（已保存，未被当前列表确认）` });
          opt.selected = true;
        }
        if (svc === "deepseek" && !live.length && (task === "chat" || task === "note")) {
          const fallback = task === "chat" ? ["deepseek-chat", "deepseek-reasoner"] : ["deepseek-chat"];
          for (const id of fallback) {
            if (options.some(([v]) => v === id)) continue;
            const opt = select.createEl("option", { value: id, text: id + "（未校验）" });
            if (id === current) opt.selected = true;
          }
        }
        if (current && current !== MODEL_AUTO_VALUE && live.length && !live.includes(current)) {
          const opt = select.createEl("option", { value: current, text: `${current}（已保存，当前列表不含此模型）` });
          opt.selected = true;
        }
        if (current === "" && (svc !== "deepseek" || task !== "chat")) select.value = MODEL_AUTO_VALUE;
        const picked = resolveEffectiveModel(s, key, task, this.plugin.modelCatalog, live);
        const unavailable = (current && current !== MODEL_AUTO_VALUE) ? (live.length ? !live.includes(current) : null) : null;
        status.setText(`当前生效：${picked || "未选择"} · 目录 ${this.plugin.modelCatalog.updatedAt || "内置"} · ${live.length ? `实时可用 ${live.length}` : "尚未拉取实时列表"} ${unavailable === true ? "· 已保存的模型不在当前可用列表" : unavailable === null && current ? "· 未验证可用性" : ""}`);
        status.toggleClass("is-warn", unavailable === true);
      };
      populate();
      select.addEventListener("change", async () => {
        s[key] = select.value === MODEL_AUTO_VALUE ? MODEL_AUTO_VALUE : (select.value || "");
        await this.plugin.saveSettings();
        populate();
      });
      setting.addButton((b) => b.setButtonText("刷新可用模型").onClick(async () => {
        b.setDisabled(true); b.setButtonText("拉取中…");
        // 顺带更新云端模型目录（失败沿用缓存/内置，不阻塞可用列表）
        // 顺带更新云端模型目录（失败沿用缓存/内置，不阻塞可用列表）
        if (typeof this.plugin.refreshModelCatalog === "function") { try { await this.plugin.refreshModelCatalog(); } catch (e) { /* ignore */ } }
        try {
          const models = await refresh();
          this.plugin.modelCatalog = (this.plugin.modelCatalog && typeof this.plugin.modelCatalog === "object") ? Object.assign({}, this.plugin.modelCatalog) : MODEL_CATALOG_BUILTIN;
          populate();
          vnsNotice(`拉到 ${models.length} 个模型`);
        } catch (e) { vnsNotice(`拉取失败：${(e && e.message) || e}`, 8000); }
        finally { b.setDisabled(false); b.setButtonText("刷新可用模型"); }
      }));
      return setting;
    };

    // 分区构建器共用上下文：helpers 闭包共享 mount（sub() 切换挂载点），section 构建函数只读挂载点或经 setter 切换
    const ctx = {
      s, sections, SECTIONS,
      sub, sec, rowEl, markSettingRows, hideWhen, text, secretSetting, toggle, selectSetting, modelSetting,
      get mount() { return mount; },
      set mount(v) { mount = v; },
    };
    // 各分区构建器按原顺序调用（DOM 结构与输出必须与拆分前完全一致）
    this._buildNoteSection(ctx);
    this._buildPlaySection(ctx);
    this._buildAsrSection(ctx);
    this._buildApiSection(ctx);
    this._buildHelpSection(ctx);

    // ---------- 展开区一律收到各自卡片的最后 ----------
    // 折叠行 / 折叠块夹在普通行中间时，点开的内容会把下面的行顶走，也看不出「点开的东西出现在哪」。
    // 整页画完后再按原顺序把三类折叠相关元素挪到卡片末尾：
    //   ① 行内带折叠开关的行（收件箱目录 / 平台登录情况）
    //   ② 紧跟其后的 .vns-env-fold 展开区
    //   ③ <details class="vns-set-fold"> 折叠块（低频项）
    // 只是移动 DOM，不动构建顺序：行的控件与 dataset.sec 都不变，测试桩没有这些 API 时自然跳过。
    const liftFoldsToBottom = () => {
      const hasCls = (el, c) => !!(el && el.classList && typeof el.classList.contains === "function" && el.classList.contains(c));
      const queryAll = (el, sel) => {
        try { return el && typeof el.querySelectorAll === "function" ? Array.from(el.querySelectorAll(sel)) : []; } catch (e) { return []; }
      };
      for (const [sid] of SECTIONS) {
        const secEl = sections[sid];
        if (!secEl) continue;
        for (const card of queryAll(secEl, ".vns-set-group")) {
          const kids = Array.from((card && card.children) || []);
          if (kids.length < 2) continue;
          const picked = [];
          for (const el of kids) {
            const isFoldBlock = hasCls(el, "vns-set-fold");
            const isFoldPanel = hasCls(el, "vns-env-fold");
            const isFoldRow = !isFoldBlock && !isFoldPanel && queryAll(el, ".vns-env-fold-btn").length > 0;
            if (isFoldBlock || isFoldPanel || isFoldRow) picked.push(el);
          }
          if (!picked.length) continue;
          // 已经整块在末尾（顺序也对）就别动 DOM，省掉一次无意义的重排
          const start = kids.length - picked.length;
          if (picked.every((el, i) => kids[start + i] === el)) continue;
          for (const el of picked) {
            try { card.appendChild(el); } catch (e) { /* 移动失败就保持原位 */ }
          }
        }
      }
    };
    liftFoldsToBottom();
    markSettingRows();

    // 页面内重画：把滚动位置写回去（外部跳转 / 首次打开走上面的 scrollToSection）
    this._rendered = true;
    this._jump = false;
    this._jumpOpenBili = false;
    this._jumpOpenAsr = false;
    if (keepScroll) this.restoreScroll(keepScroll);
  }

  _buildNoteSection(ctx) {
    const { s, sub, sec, toggle, text, selectSetting, hideWhen, rowEl, markSettingRows } = ctx;
    // ---------- ① 笔记：存放位置 + 生成方式 ----------
    sub("note", "存放位置", "");
    const noteGroup = ctx.mount;
    // 收件箱目录行加折叠箭头：所有「笔记存哪儿」的目录都收进展开区。
    // 展开区必须与该行同级、紧跟其后：放进行内会被 .setting-item 的 flex 拉到行的右侧。
    // 收件箱目录行只留标题 + 展开箭头（行内的输入框已去掉；inboxFolder 仍按默认 Clippings 生效）
    const inboxSetting = new Setting(sec("note")).setName("收件箱目录");
    const inboxRow = rowEl(inboxSetting);
    inboxRow.addClass("vns-dir-row");
    const inboxFold = noteGroup.createEl("div", { cls: "vns-env-fold vns-inbox-fold" });
    inboxFold.dataset.sec = "note";   // 让 sec(id) 把后续目录项挂进这个折叠区
    // 行是组的直接子元素时才挪位（真实 Obsidian）；离线测试桩没有这些方法，留在组末尾即可
    if (inboxRow.parentElement === noteGroup) {
      if (typeof inboxRow.insertAdjacentElement === "function") inboxRow.insertAdjacentElement("afterend", inboxFold);
      else if (typeof noteGroup.insertAfter === "function") noteGroup.insertAfter(inboxFold, inboxRow);
      else if (inboxRow.nextSibling) noteGroup.insertBefore(inboxFold, inboxRow.nextSibling);
    }
    setElStyle(inboxFold, "display", "none");
    // 展开开关：span + role=button + tabIndex（与收藏墙标题同一套写法），Tab 能到、Enter/空格能触发、
    // 展开状态同步给读屏；行内唯一的控件就是它，展开区各行输入框右缘与它对齐
    const setInboxOpen = (open) => {
      inboxFold.classList.toggle("is-open", open);
      setElStyle(inboxFold, "display", open ? "" : "none");
      inboxRow.toggleClass("is-open", open);
      inboxBtn.setAttribute("aria-expanded", open ? "true" : "false");
      inboxBtn.setAttribute("aria-label", open ? "收起更多目录" : "展开更多目录");
      markSettingRows();
    };
    const inboxCtl = inboxSetting.controlEl;
    // 与「平台登录情况」的展开开关同一套样式（vns-env-fold-btn 基础类，无专属覆盖）
    const inboxBtn = inboxCtl.createSpan({ cls: "vns-env-fold-btn vns-platform-fold-btn" });
    inboxBtn.setAttribute("role", "button");
    inboxBtn.tabIndex = 0;
    inboxBtn.setAttribute("aria-expanded", "false");
    inboxBtn.setAttribute("aria-label", "展开更多目录");
    try { setIcon(inboxBtn, "chevron-down"); } catch (e) { inboxBtn.setText("▾"); }
    inboxBtn.onclick = () => setInboxOpen(!inboxFold.classList.contains("is-open"));
    inboxBtn.onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setInboxOpen(!inboxFold.classList.contains("is-open")); }
    };
    // 收件箱行同样只留箭头；语义都在 aria-label（展开更多目录 / 收起更多目录）里
    if (typeof inboxCtl.insertBefore === "function" && inboxCtl.firstChild) inboxCtl.insertBefore(inboxBtn, inboxCtl.firstChild);
    ctx.mount = inboxFold;   // 后续目录项挂进折叠区
    text("note", "内容主目录", "contentRoot", "视频笔记与关联资源归档位置", "Clippings");
    text("note", "Canvas 目录", "canvasFolder", "", "Canvas");
    // OCR / 拆书 / 剪藏以前是三个独立设置（ocrFolder / bookFolder / clipperTags），界面上三行都写 Clippings；
    // 合并成一行：改这里把三个值一起同步成同一个目录，旧配置三个值不一样时先显示 OCR 目录的值，改了才统一
    {
      const sharedOut = (() => {
        const a = String(s.ocrFolder == null ? "Clippings" : s.ocrFolder);
        const b = String(s.bookFolder == null ? "Clippings" : s.bookFolder);
        const c = String(s.clipperTags == null ? "Clippings" : s.clipperTags);
        return a === b && b === c ? a : (a || "Clippings");
      })();
      new Setting(sec("note")).setName("OCR / 拆书 / 剪藏目录").setDesc("")
        .addText((t) => t.setPlaceholder("Clippings").setValue(sharedOut)
          .onChange(async (v) => {
            const dir = String(v || "").trim() || "Clippings";
            s.ocrFolder = dir;
            s.bookFolder = dir;
            s.clipperTags = dir;
            await this.plugin.saveSettings();
          }));
    }
    // 收藏笔记去向固定为单层目录：默认/未分类 → Clippings；有收藏夹名 → 库根同名文件夹，不再提供父目录设置
    // 「附件目录」已移除：封面走缓存目录（.vns/covers），生成笔记不再落附件
    new Setting(sec("note")).setName("缓存目录")
      .setDesc("封面缓存目录")
      .addText((t) => t.setPlaceholder(".vns").setValue(s.favCacheDir || ".vns")
        .onChange(async (v) => {
          s.favCacheDir = (v || "").trim() || ".vns";
          this.plugin._coverIndex = null;   // 目录变了，索引要重读
          await this.plugin.saveSettings();
          this.plugin.loadCoverIndex().catch(() => {});
        }));
    // 习惯分析笔记也是一条笔记：路径一并收到这里（原来在「支持与反馈 → 使用习惯统计」）
    text("note", "习惯笔记路径", "habitNote", "习惯笔记存放位置", "_meta/使用习惯.md");
    ctx.mount = noteGroup;   // 目录项挂完，回到大卡继续后面的组

    sub("note", "生成方式", "");
    selectSetting("note", "笔记长度", "noteLen",
      "只改输出上限；标准约 6000 token，简短约 800 字",
      [["short", "简短（约 800 字）"], ["standard", "标准（默认）"], ["deep", "深度（更多细节）"]]);
    new Setting(sec("note")).setName("笔记温度")
      .setDesc("0.25 为默认；调高更口语，调低更贴材料")
      .addSlider((sl) => {
        sl.setLimits(0, 1, 0.05)
          .setValue(Number.isFinite(Number(s.noteTemp)) ? Number(s.noteTemp) : 0.25)
          .setDynamicTooltip()
          .onChange(async (v) => { s.noteTemp = Math.round(v * 100) / 100; await this.plugin.saveSettings(); });
      });
    new Setting(sec("note")).setName("材料预算（字符）")
      .setDesc("超出后保留头尾各 30%，中间抽样；默认 26000，0 = 默认")
      .addText((t) => {
        t.setPlaceholder("26000")
          .setValue(String(s.materialBudget || ""))
          .onChange(async (v) => {
            const n = Number(String(v).trim());
            s.materialBudget = Number.isFinite(n) && n > 0 ? Math.max(4000, Math.min(200000, Math.round(n))) : 26000;
            await this.plugin.saveSettings();
          });
      });
    // 模型选择项统一在「模型 API」分区（深度笔记 / 备用 / 省钱 / 校对 / 向量 / Whisper）
    sub("note", "其他选项", "", { fold: true });
    toggle("note", "本地音视频按课程归档", "localAutoArchive", "新笔记按课程、父目录或文件名归档。已有笔记可通过「预览视频内容归档」整理。");
    toggle("note", "本地归档使用 AI 命名", "localArchiveAI", "开启本地归档且缺少课程时，生成或预览会将文件名、父目录名及最多 2200 字正文发给配置的模型。关闭时仅用本地规则。");
    toggle("note", "生成笔记时自动画 Canvas", "autoCanvas", "");
    // 字幕生成固定开启（1.12.7）：不再在设置页提供开关

    let translateRow = null;
    const syncTranslate = () => { if (translateRow) hideWhen(translateRow, () => !!s.autoTranslate); };
    toggle("note", "自动翻译为中文", "autoTranslate", "", syncTranslate);
    translateRow = selectSetting("note", "翻译目标语言", "translateTo", "",
      WHISPER_LANGS.filter(([v]) => v));
    syncTranslate();

    sub("note", "笔记内容", "");
    toggle("note", "笔记正文附完整逐字稿", "noteBodyTranscript", "");
    new Setting(sec("note")).setName("自定义 Frontmatter（每行 键: 值）")
      .setDesc("生成笔记时追加到 frontmatter，例如：type: Clippings（也支持 键=值；已有同名属性不会被覆盖）")
      .addTextArea((t) => {
        t.inputEl.rows = 3; t.inputEl.addClass("vns-prompt-area");
        t.setPlaceholder("type: Clippings").setValue(String(s.extraFrontmatter || ""))
          .onChange(async (v) => { s.extraFrontmatter = v; await this.plugin.saveSettings(); });
      });

    // 两个 10 行提示词模板：低频，收进折叠区，别挡在常用项前面
    sub("note", "自定义提示词模板", "", { fold: true });
    new Setting(sec("note")).setName("视频笔记提示词模板")
      .setDesc("")
      .addTextArea((t) => {
        t.inputEl.rows = 10; t.inputEl.addClass("vns-prompt-area");
        t.setValue(s.promptDeep || DEFAULT_PROMPT_DEEP_TS)
          .onChange(async (v) => { s.promptDeep = v; await this.plugin.saveSettings(); });
      });
    new Setting(sec("note")).setName("文章笔记提示词模板")
      .setDesc("")
      .addTextArea((t) => {
        t.inputEl.rows = 10; t.inputEl.addClass("vns-prompt-area");
        t.setValue(s.promptDeepArticle || DEFAULT_PROMPT_DEEP_ARTICLE)
          .onChange(async (v) => { s.promptDeepArticle = v; await this.plugin.saveSettings(); });
      });

    // ---------- 知识库二期 / 批量队列 / 目录监听（1.9.22） ----------
    sub("note", "知识库、批量队列与目录监听", "只索引视频笔记和逐字稿，需要时再打开", { fold: true });
  toggle("note", "知识库：包含全部笔记（不只视频笔记）", "kbIncludeAll", "普通笔记也进索引（更慢更大），语义仍只做视频笔记与逐字稿");
  text("note", "知识库：只包含这些目录（逗号/换行分隔，留空=全部）", "kbFolders", "只索引这些目录（含子目录）；普通笔记仍需开「包含全部笔记」", "留空=不限制");
  text("note", "知识库：排除这些目录（逗号/换行分隔）", "kbExcludeFolders", "这些目录不进索引（优先于包含）", "例如 公务员考试");
  toggle("note", "知识库：语义检索（向量）", "kbSemantic", "需接口支持 /embeddings；不支持或失败时自动退回关键词检索");
  toggle("note", "目录监听：启动时自动开始", "watchEnabled", "监听下方文件夹：新视频/音频自动转录并生成笔记", () => { if (this.plugin.restartWatch) this.plugin.restartWatch(); });
    new Setting(sec("note")).setName("目录监听：文件夹（本机绝对路径）")
    .setDesc("新视频/音频自动转录并生成笔记（每 15 秒扫描）；留空=关闭")
      .addText((t) => {
        const tt = t.setPlaceholder("D:\\Videos\\待转笔记").setValue(s.watchFolder || "")
          .onChange((v) => {
            s.watchFolder = v.trim();
            this.scheduleSave();
            if (this._watchFolderTimer) clearTimeout(this._watchFolderTimer);
            this._watchFolderTimer = setTimeout(() => {
              this._watchFolderTimer = 0;
              this.flushPendingSave();
              try { if (this.plugin.restartWatch) this.plugin.restartWatch(); } catch (e) { /* ignore */ }
            }, 600);
          });
        try {
          if (tt && tt.inputEl && tt.inputEl.addEventListener) tt.inputEl.addEventListener("blur", () => {
            if (this._watchFolderTimer) { clearTimeout(this._watchFolderTimer); this._watchFolderTimer = 0; }
            this.flushPendingSave();
            try { if (this.plugin.restartWatch) this.plugin.restartWatch(); } catch (e) { /* ignore */ }
          });
        } catch (e) { /* ignore */ }
        return tt;
      });
  toggle("note", "目录监听：递归子目录（最多 3 层）", "watchRecursive", "扫描最多 3 层子目录（默认只扫第一层）");
  text("note", "目录监听：扩展名（逗号分隔，留空=默认音视频）", "watchExts", "如 mp4,mkv,mp3,wav；留空用默认音视频列表", "留空=默认列表");

  }

  _buildPlaySection(ctx) {
    const { s, sub, sec, toggle, text, selectSetting, hideWhen, rowEl, markSettingRows } = ctx;
    // ---------- ② 播放与阅读：播放器行为 + 视频源与登录 + PDF/阅读器 ----------
    sub("play", "播放器行为", "");
    toggle("play", "打开笔记时自动打开播放器", "autoOpenPlayerOnNote", "");

    // 播放器快捷键：每个动作可同时有一个键盘快捷键和一个鼠标手势（单击/双击），分别设置、清除、触发
    sub("play", "播放器快捷键", "", { fold: true });
    {
      const keyRows = {};
      const dropCapture = () => {
        this.dropKeyCapture();
        this.dropMouseCapture();
      };
      const rowText = (act) => `键盘：${playerShortcutText(s, act.id)} ｜ 鼠标：${playerMouseText(s, act.id)}`;
      const refreshKeyRows = () => {
        for (const act of PLAYER_SHORTCUT_ACTIONS) {
          const row = keyRows[act.id];
          if (row && typeof row.setDesc === "function") row.setDesc(rowText(act));
        }
      };
      const hostOf = () => {
        // 设置页在 Obsidian 1.15 里是独立窗口：事件要挂在设置页自己所在窗口的 document / window 上
        const hostDoc = (this.containerEl && (this.containerEl.ownerDocument || this.containerEl.doc)) || document;
        const hostWin = (hostDoc && hostDoc.defaultView) || (this.containerEl && (this.containerEl.win || null));
        return { hostDoc, hostWin };
      };
      const startCapture = (act, st) => {
        dropCapture();
        const prevText = rowText(act);
        if (typeof st.setDesc === "function") st.setDesc(`按下要绑给「${act.name}」的键…（Esc 取消）`);
        this._keyCaptureRestore = () => { if (typeof st.setDesc === "function") st.setDesc(prevText); };
        const captureTag = `vns-key-${Date.now()}-${Math.random()}`;
        const handler = async (ev) => {
          if (!ev) return;
          if (ev.__vnsCaptureTag === captureTag) return;
          try { ev.__vnsCaptureTag = captureTag; } catch (e) { /* ignore */ }
          try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { /* ignore */ }
          const code = String(ev.code || "");
          if (ev.key === "Escape" || code === "Escape") {
            dropCapture();
            return;
          }
          // 组合键不支持：带 Ctrl / Alt / Cmd 的按键不绑（避免把 Ctrl+S 这种当成 S）；输入法组字中也不截
          if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
          // 单个修饰键不绑（不支持组合键，等真正按下的那个键）
          if (!code || /^(Shift|Control|Alt|Meta|OS|CapsLock|Fn|FnLock|NumLock|ScrollLock|ContextMenu)(Left|Right)?$/.test(code)) return;
          dropCapture();
          s.playerKeys = playerShortcutWithCode(s.playerKeys, act.id, code);
          await this.plugin.saveSettings();
          refreshKeyRows();
          vnsNotice(`「${act.name}」键盘已改为 ${playerShortcutLabel(code)}`, 5000);
        };
        this._keyCapture = handler;
        const { hostDoc, hostWin } = hostOf();
        this._keyCaptureDoc = hostDoc;
        this._keyCaptureWin = hostWin && hostWin !== hostDoc ? hostWin : null;
        try { hostDoc.addEventListener("keydown", handler, true); } catch (e) { this.dropKeyCapture(); return; }
        try { if (this._keyCaptureWin) this._keyCaptureWin.addEventListener("keydown", handler, true); } catch (e) { /* ignore */ }
        // 等着按键时用户点了别处：取消等待，别把之后的输入吞掉
        const guard = () => { this.dropKeyCapture(); };
        this._keyCaptureGuard = guard;
        try { hostDoc.addEventListener("mousedown", guard, true); } catch (e) { /* ignore */ }
      };
      const startMouseCapture = (act, st) => {
        dropCapture();
        const prevText = rowText(act);
        if (typeof st.setDesc === "function") st.setDesc(`用鼠标单击或双击绑给「${act.name}」…（Esc 取消）`);
        this._mouseCaptureRestore = () => { if (typeof st.setDesc === "function") st.setDesc(prevText); };
        const recognizer = createMouseClickRecognizer({
          delayMs: PLAYER_MOUSE_DBL_MS,
          onGesture: async (gesture) => {
            this.dropMouseCapture();
            s.playerMouse = playerMouseWithGesture(s.playerMouse, act.id, gesture);
            await this.plugin.saveSettings();
            refreshKeyRows();
            vnsNotice(`「${act.name}」鼠标已改为 ${playerMouseText(s, act.id)}`, 5000);
          },
        });
        const onClick = (ev) => {
          if (ev) {
            if (typeof ev.button === "number" && ev.button !== 0) return;
            try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { /* ignore */ }
          }
          recognizer.onClick(ev);
        };
        const onKeyDown = (ev) => {
          if (ev && (ev.key === "Escape" || ev.code === "Escape")) {
            try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { /* ignore */ }
            this.dropMouseCapture();
          }
        };
        this._mouseCapture = { recognizer, onClick, onKeyDown };
        const { hostDoc, hostWin } = hostOf();
        this._mouseCaptureDoc = hostDoc;
        this._mouseCaptureWin = hostWin && hostWin !== hostDoc ? hostWin : null;
        try { hostDoc.addEventListener("click", onClick, true); } catch (e) { this.dropMouseCapture(); return; }
        try { hostDoc.addEventListener("keydown", onKeyDown, true); } catch (e) { /* ignore */ }
        try {
          if (this._mouseCaptureWin) {
            this._mouseCaptureWin.addEventListener("click", onClick, true);
            this._mouseCaptureWin.addEventListener("keydown", onKeyDown, true);
          }
        } catch (e) { /* ignore */ }
      };
      const clearKey = async (act) => {
        dropCapture();
        s.playerKeys = playerShortcutClear(s.playerKeys, act.id);
        await this.plugin.saveSettings();
        refreshKeyRows();
        vnsNotice(`已清除「${act.name}」的键盘快捷键`, 5000);
      };
      const clearMouse = async (act) => {
        dropCapture();
        s.playerMouse = playerMouseClear(s.playerMouse, act.id);
        await this.plugin.saveSettings();
        refreshKeyRows();
        vnsNotice(`已清除「${act.name}」的鼠标快捷键`, 5000);
      };
      // 每行只留「改键盘」「改鼠标」两个按钮：右键按钮清除该项（左键改键），按钮 tooltip 说明
      const bindClearOnRightClick = (b, onClear) => {
        try {
          const el = b && b.buttonEl;
          if (!el) return;
          try {
            setVnsTooltip(el, "左键改键；右键清除");
            el.setAttribute("aria-label", "左键改键；右键清除");
          } catch (e) { /* ignore */ }
          if (typeof el.addEventListener === "function") {
            el.addEventListener("contextmenu", (ev) => {
              try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { /* ignore */ }
              return Promise.resolve(onClear()).catch(() => {});
            });
          }
        } catch (e) { /* ignore */ }
      };
      for (const act of PLAYER_SHORTCUT_ACTIONS) {
        const st = new Setting(sec("play")).setName(act.name).setDesc(rowText(act));
        keyRows[act.id] = st;
        st.addButton((b) => {
          b.setButtonText("改键盘").onClick(() => startCapture(act, st));
          bindClearOnRightClick(b, () => clearKey(act));
          return b;
        });
        st.addButton((b) => {
          b.setButtonText("改鼠标").onClick(() => startMouseCapture(act, st));
          bindClearOnRightClick(b, () => clearMouse(act));
          return b;
        });
      }
      // 长按行为：倍速播放开关 + 倍数（都存 settings，播放器实时读取）
      toggle("play", "长按方向键倍速播放", "playerHoldSeek", "");
      selectSetting("play", "长按时的倍数", "playerHoldRate", "",
        [["1.5", "1.5×"], ["2", "2×（默认）"], ["3", "3×"], ["4", "4×"]]);
      new Setting(sec("play")).setName("恢复默认快捷键").setDesc("")
        .addButton((b) => b.setButtonText("恢复默认").onClick(async () => {
          dropCapture();
          s.playerKeys = {};
          s.playerMouse = {};
          await this.plugin.saveSettings();
          refreshKeyRows();
          vnsNotice("播放器快捷键已恢复默认", 5000);
        }));
    }

    // ---------- 平台：顶层只留两条登录情况，其余平台选项收进各自条目正下方的展开区（默认收起） ----------
    // 原独立小窗口（VnsHubModal）里的内容整体迁到这里；改了登录态后整页重画，顶层概要才会跟着更新
    sub("play", "平台登录", "");
    const playGroup = ctx.mount;
    const repaintRow = (st, cond) => {
      const el = st.settingEl || st.controlEl;
      const paint = () => {
        try { el.toggleClass("is-off", !cond()); } catch (e) { /* ignore */ }
        markSettingRows();
      };
      paint();
      return paint;
    };
    // 展开状态要跨重画保留：改一个开关会 this.display()，不能让用户刚展开的区又收回去
    const platformOpen = this._platformOpen || (this._platformOpen = { platform: false });
    const rememberOpen = (key) => (open) => { platformOpen[key] = open; };
    const openIfRemembered = (h, key) => { if (platformOpen[key]) h.setOpen(true); };
    const afterLogin = () => { try { this.display(); } catch (e) { /* ignore */ } };

    /** 条目行：只显示登录状态概要，右侧是一枚展开箭头 */
    const platformEntry = (name, descText, foldLabel, openKey) => {
      const st = new Setting(sec("play")).setName(name).setDesc(descText);
      const row = rowEl(st);
      const h = this.mountPlatformFold(row, playGroup, "play", st.controlEl, foldLabel, rememberOpen(openKey));
      return { st, row, fold: h.fold, setOpen: h.setOpen };
    };

    // ────────────────── 平台登录情况（B站 + 抖音合并成一个入口、一个展开区） ──────────────────
    const platformH = platformEntry("平台登录情况", "", "更多设置", "platform");
    try {
      platformH.st.setDesc([this.biliLoginSummary(), this.douyinLoginSummary()].filter(Boolean).join(" ｜ "));
    } catch (e) { /* ignore */ }
    const bili = platformH.fold;
    new Setting(bili).setName("B站账号")
      .setDesc(this.plugin.hasBiliLogin()
        ? `当前已登录${(this.plugin.settings.biliUser && this.plugin.settings.biliUser.uname) ? `：${this.plugin.settings.biliUser.uname}` : ""}`
        : "未登录；扫码登录后播放器使用你的账号可用清晰度")
      .addButton((b) => b.setButtonText(this.plugin.hasBiliLogin() ? "重新登录" : "扫码登录").setCta().onClick(() => {
        new BiliLoginModal(this.app, this.plugin, async () => afterLogin()).open();
      }));
    // B站固定使用原生播放器（不提供开关）
    // 收藏笔记目录（抖音 + B站共用一套）在「笔记 → 收件箱目录」展开区，这里不重复

    // 抖音的设置与 B站 共用上面同一个展开区
    const dy = platformH.fold;
    new Setting(dy).setName("抖音 Cookie")
      .setDesc(this.plugin.hasDouyinLogin()
        ? `已登录抖音（${this.plugin.douyinCookieInfo()}）；点「重新抓取」可退出 / 切换账号`
        : "未登录；点「重新抓取」打开抖音登录窗口，扫码登录成功后自动保存 Cookie")
      .addButton((b) => b.setButtonText("重新抓取").setCta().onClick(async () => {
        b.setDisabled(true);
        try {
          const r = await this.plugin.probeDouyinCookies("", { relogin: this.plugin.hasDouyinLogin() });
          vnsNotice(r && r.ok
            ? `抖音已登录，Cookie 已保存：${this.plugin.douyinCookieInfo()}`
            : (this.plugin.hasDouyinLogin() ? "已保持当前抖音登录状态" : "还没登录成功：在登录窗口里完成扫码登录后再试"), 8000);
          afterLogin();
        } catch (e) {
          vnsNotice(`抓取失败：${e.message}`, 8000);
        } finally { b.setDisabled(false); }
      }))
      .addButton((b) => b.setButtonText("清空").onClick(async () => {
        if (typeof this.plugin.clearDouyinLogin === "function") await this.plugin.clearDouyinLogin();
        else {
          s.douyinCookieHeader = "";
          s.douyinCookieAt = 0;
          await this.plugin.saveSettings();
        }
        vnsNotice("已清除抖音登录 Cookie，下次打开收藏需要重新登录", 6000);
        afterLogin();
      }));
    const webLoginRow = (platform, label, url, desc) => {
      let loginBtn = null;
      const st = new Setting(dy).setName(`${label} 登录`).setDesc(desc)
        .addButton((b) => {
          loginBtn = b;
          b.setButtonText("打开登录页").onClick(() => {
            new WebSiteLoginModal(this.app, this.plugin, {
              platform, loginUrl: url, onDone: () => afterLogin(),
            }).open();
          });
        })
        .addButton((b) => b.setButtonText("清空").onClick(async () => {
          await this.plugin.clearWebPlatformLogin(platform);
          vnsNotice(`已清除 ${label} 登录态`, 5000);
          afterLogin();
        }));
      Promise.resolve(this.plugin.isWebPlatformLoggedIn(platform)).then((ok) => {
        if (!ok) return;
        try {
          st.setDesc(`当前已登录 ${label}（Cookie 保存在插件自己的分区，不读取其他软件）`);
          if (loginBtn) loginBtn.setButtonText("重新登录");
        } catch (e) { /* ignore */ }
      }).catch(() => {});
      return st;
    };
    webLoginRow("youtube", "YouTube", "https://www.youtube.com/", "在内置网页里登录 YouTube 一次；抓字幕 / 本地转录时会带上登录态（年龄限制 / 私人视频可能用到）");
    webLoginRow("tiktok", "TikTok", "https://www.tiktok.com/", "在内置网页里登录 TikTok 一次；抓字幕 / 本地转录时会带上登录态");

    // ---------- 浏览器扩展（Chrome / Firefox）：抓 Cookie + 网页剪藏 ----------
    // 只监听 127.0.0.1；扩展用配对码换令牌，之后才能写 Cookie / 剪藏。
    const extBridge = this.plugin._extensionBridge && typeof this.plugin._extensionBridge.status === "function"
      ? this.plugin._extensionBridge
      : null;
    const extStatus = extBridge ? extBridge.status() : { running: false, enabled: this.plugin.settings.extensionBridgeEnabled === true, code: "" };
    const extSites = Object.values(this.plugin.settings.extensionCookies || {});
    const extTotal = extSites.reduce((n, e) => n + ((e && Array.isArray(e.cookies)) ? e.cookies.length : 0), 0);
    const extCode = extStatus.code || "";
    // 跳转到商店安装页：Edge 商店已提交（页面可能还在审核）；Chrome / Firefox 用各自搜索页兜底。
    const EXT_DETAIL_URL = "https://microsoftedge.microsoft.com/addons/detail/video-note-studio-%E5%89%AA%E8%97%8F%E4%B8%8E%E7%99%BB%E5%BD%95%E5%8A%A9%E6%89%8B/dodbnjcbeakdhbdjpioelimapllhijfb";
    const EXT_STORE_LINKS = [
      ["Microsoft Edge 加载项", EXT_DETAIL_URL],
      ["Chrome 网上应用店", "https://chromewebstore.google.com/search/video%20note%20studio"],
      ["Firefox 附加组件", "https://addons.mozilla.org/zh-CN/firefox/search/?q=video%20note%20studio"],
    ];
    new Setting(dy).setName("安装浏览器扩展")
      .setDesc("打开扩展商店，搜索 Video Note Studio 剪藏与登录助手；安装后回到这里复制配对码")
      .addButton((b) => b.setButtonText("Edge 商店").setCta().onClick(() => openExternalSafe(EXT_DETAIL_URL)))
      .addButton((b) => b.setButtonText("Chrome 商店").onClick(() => openExternalSafe(EXT_STORE_LINKS[1][1])))
      .addButton((b) => b.setButtonText("Firefox 商店").onClick(() => openExternalSafe(EXT_STORE_LINKS[2][1])));
    new Setting(dy).setName("浏览器扩展桥接")
      .setDesc(extStatus.enabled === false
        ? "已关闭；开启后浏览器扩展才能把 Cookie / 剪藏发送到本机插件"
        : (extStatus.running
          ? `运行中：127.0.0.1:${extStatus.port}；扩展只会连接本机，不经过远程服务器`
          : "正在启动本机桥接…"))
      .addToggle((t) => t.setValue(extStatus.enabled === true).onChange(async (v) => {
        s.extensionBridgeEnabled = v;
        await this.plugin.saveSettings();
        try { if (this.plugin._extensionBridge && typeof this.plugin._extensionBridge.notifySettingsChanged === "function") this.plugin._extensionBridge.notifySettingsChanged(); } catch (e) { /* ignore */ }
        try { if (this.plugin._extensionBridge && typeof this.plugin._extensionBridge.restart === "function") await this.plugin._extensionBridge.restart(); } catch (e) { /* ignore */ }
        afterLogin();
      }));
    new Setting(dy).setName("浏览器扩展配对码")
      .setDesc(extStatus.enabled === false
        ? "先开启上面的「浏览器扩展桥接」"
        : (extCode ? `配对码：${extCode} 在浏览器扩展面板 / 设置里粘贴，点击「连接」` : "正在生成配对码…"))
      .addButton((b) => b.setButtonText("复制").onClick(async () => {
        if (!extCode) { vnsNotice("配对码还没生成好，请稍后再试", 5000); return; }
        try { await navigator.clipboard.writeText(extCode); vnsNotice("配对码已复制；请在浏览器扩展里粘贴并点击「连接」", 6000); }
        catch (e) { vnsNotice(`复制失败，请手动记下配对码：${extCode}`, 12000); }
      }))
      .addButton((b) => b.setButtonText("重新生成").onClick(async () => {
        if (!window.confirm("重新生成配对码会让已连接的浏览器扩展立即失效，需要重新配对。继续？")) return;
        try {
          if (!this.plugin._extensionBridge || typeof this.plugin._extensionBridge.regeneratePairing !== "function") throw new Error("桥接尚未启动");
        await this.plugin._extensionBridge.regeneratePairing();
          vnsNotice("配对码已重新生成；请在浏览器扩展里重新输入新配对码", 8000);
          afterLogin();
        } catch (e) { vnsNotice(`重新生成失败：${(e && e.message) || e}`, 8000); }
      }));
    new Setting(dy).setName("浏览器扩展已接收的 Cookie")
      .setDesc(extTotal
        ? `已接收 ${extSites.length} 个站点 / ${extTotal} 个 Cookie：${extSites.map((e) => `${e.label || e.siteId}(${(e.cookies || []).length})`).join("、")}`
        : "还没有收到扩展发来的 Cookie；在浏览器扩展里点「Cookie」抓取当前网站，确认清单后发送")
      .addButton((b) => b.setButtonText("查看名称").onClick(() => {
        if (!extTotal) { vnsNotice("还没有收到扩展 Cookie", 4000); return; }
        const lines = extSites.map((e) => {
          const names = (e.cookies || []).map((c) => c.name).slice(0, 30);
          return `${e.label || e.siteId}：${names.join(", ")}${(e.cookies || []).length > 30 ? " …" : ""}`;
        });
        vnsNotice(lines.join("\n"), 12000);
      }))
      .addButton((b) => b.setButtonText("清除扩展记录").onClick(async () => {
        if (!extTotal) return;
        if (!window.confirm("清除浏览器扩展发来的 Cookie 记录？（插件自己的 B站 / 抖音 / 网盘登录不受影响）")) return;
        s.extensionCookies = {};
        await this.plugin.saveSettings();
        vnsNotice("已清除浏览器扩展 Cookie 记录", 5000);
        afterLogin();
      }));

    // ---------- ④ 网盘链接（百度网盘） ----------
    // 网盘视频固定走插件播放器直连，设置页不再提供开关；未登录试看 90 秒的提示放到下面登录行的小字里
    let baiduBtn = null;
    const baiduRow = new Setting(dy).setName("百度网盘登录")
      .setDesc("检查登录状态…")
      .addButton((b) => {
        baiduBtn = b;
        b.setButtonText("打开登录页").setCta().onClick(() => {
          try {
            Promise.resolve(this.plugin.openArticleReader("https://pan.baidu.com/"))
              .catch((e) => vnsNotice(`打不开登录页：${(e && e.message) || e}`, 8000));
          } catch (e) {
            vnsNotice(`打不开登录页：${(e && e.message) || e}`, 8000);
          }
        });
      })
      .addButton((b) => b.setButtonText("清空").onClick(async () => {
        await this.plugin.clearBaiduLogin();
        vnsNotice("已清除百度网盘登录态", 5000);
        afterLogin();
      }));
    Promise.resolve(this.plugin.isBaiduLoggedIn()).then((ok) => {
      try {
        baiduRow.setDesc(ok
          ? "当前已登录百度网盘"
          : "未登录只能试看 90 秒；点「打开登录页」登录");
        if (ok && baiduBtn) baiduBtn.setButtonText("重新登录");
      } catch (e) { /* ignore */ }
    }).catch(() => { try { baiduRow.setDesc("点「打开登录页」登录；未登录只能试看 90 秒"); } catch (e) { /* ignore */ } });
    let everyRow = null;
    const syncEvery = () => { if (everyRow) repaintRow(everyRow, () => !!s.favAutoSync); };
    new Setting(dy).setName("启动时自动同步")
      .setDesc("默认关闭；开启后启动时（距上次超过 12 小时）同步一次最近收藏，并按下方间隔定时同步")
      .addToggle((t) => t.setValue(!!s.favAutoSync).onChange(async (v) => {
        s.favAutoSync = v;
        await this.plugin.saveSettings();
        syncEvery();
      }));
    everyRow = new Setting(dy).setName("定时同步间隔（分钟）")
      .setDesc("0 = 不自动定时同步（需要先开启「启动时自动同步」）")
      .addText((t) => t.setValue(String(s.favEveryMin || 0))
        .onChange(async (v) => {
          s.favEveryMin = Math.max(0, Math.min(1440, parseInt(v, 10) || 0));
          await this.plugin.saveSettings();
        }));
    syncEvery();
    new Setting(dy).setName("立即同步")
      .setDesc("按当前设置拉一次收藏")
      .addButton((b) => b.setButtonText("同步收藏").setCta().onClick(() => this.plugin.openFavSync()));
    // 收藏夹加速（封面缓存 + 后台预取）固定开启，不再提供开关；预取个数仍可调
    new Setting(dy).setName("后台预取收藏夹个数")
      .setDesc("打开收藏窗口后预取最近用过的几个收藏夹的第 1 页（1–12，默认 6）")
      .addText((t) => t.setPlaceholder("6").setValue(String(s.favPrefetchMax == null ? 6 : s.favPrefetchMax))
        .onChange(async (v) => {
          const n = parseInt(String(v || "").trim(), 10);
          s.favPrefetchMax = Number.isFinite(n) ? Math.max(1, Math.min(12, n)) : 6;
          await this.plugin.saveSettings();
        }));
    openIfRemembered(platformH, "platform");
    // 外部跳转（体检「B站登录」、B站收藏夹窗口的登录按钮）进来时把平台条目展开
    if (this._jumpOpenBili) { platformOpen.platform = true; platformH.setOpen(true); }


    toggle("play", "普通网页用内嵌浏览器打开", "webviewPages", "");

    // ---------- ②-b PDF 与阅读器（原「阅读器」分区，仅 6 项，并入播放；两个折叠组合并成一个） ----------
    sub("play", "PDF 与阅读器", "", { fold: true });
    // PDF 打开方式（固定内置阅读器）、PDF 色彩（固定标准 ICC）、网页阅读视图（固定只显示正文）
    // 三项已改为固定默认行为，不再在设置页显示
    text("play", "阅读器正文字号", "readerFontSize", "", "15");
    text("play", "阅读器正文宽度", "readerWidth", "", "760");

  }

  _buildAsrSection(ctx) {
    const { s, sub, sec, toggle, text, selectSetting, secretSetting, hideWhen, rowEl, markSettingRows } = ctx;
    // 本地模型与环境：唯一折叠区。每个任务（语音转录 / 画面文字 / PDF）一张卡，引擎、模型、状态、操作都收在卡内。
    const asrGroup = sub("asr", "本地模型与环境", "", { fold: true });
    if (this._jumpOpenAsr && asrGroup && asrGroup.foldEl) { try { asrGroup.foldEl.open = true; } catch (e) { /* ignore */ } }
    const selfPlugin = this.plugin;
    const localState = { data: { tasks: [], catalog: {} }, busy: false, downloading: {} };
    asrGroup.createDiv({ cls: "vns-local-models-intro", text: "按任务选择本地引擎与模型；目录推荐仅作提示，不会覆盖你的显式选择。下载、切换、安装与上传都需要你点击确认。" });
    const cardHost = asrGroup.createDiv({ cls: "vls-host vns-task-host" });
    const envHost = asrGroup.createDiv({ cls: "vns-env-host" });
    const populateLocal = async function (force) {
      try { return await selfPlugin.collectLocalModels({ force: !!force }); }
      catch (e) { return { tasks: [], catalog: {}, error: (e && e.message) || String(e) }; }
    };
    const makeLocalButton = (parent, text, cls, fn) => {
      const el = parent.createEl("button", { cls: cls || "", text });
      el.addEventListener("click", async () => {
        if (localState.busy) return;
        localState.busy = true;
        try { await fn(); } finally { localState.busy = false; }
      });
      return el;
    };
    const explicitModelForTask = !!String(s.whisperCppModel || "").trim();
    const engineValue = () => (s.cloudAsrEngine === "cloud" ? "cloud" : (String(s.localWhisperEngine || "") === "whisper.cpp" ? "whisper.cpp" : "local"));
    const setEngine = async (v) => {
      s.cloudAsrEngine = v === "cloud" ? "cloud" : "local";
      s.localWhisperEngine = v === "whisper.cpp" ? "whisper.cpp" : "faster-whisper";
      if (!s.localModelSelected || typeof s.localModelSelected !== "object") s.localModelSelected = {};
      if (v === "whisper.cpp") s.localModelSelected.transcribe = "whisper.cpp"; else delete s.localModelSelected.transcribe;
      await selfPlugin.saveSettings();
      ctx.mount = null;
      paintLocal();
      paintCloud();
    };
    // 任务卡内的高级设置：按需展开，不额外占页面
    const addAdvanced = (card, label, build) => {
      const fold = card.createEl("details", { cls: "vns-task-adv" });
      fold.createEl("summary", { text: label });
      const body = fold.createDiv({ cls: "vns-task-adv-body" });
      let built = false;
      fold.addEventListener("toggle", () => { if (fold.open && !built) { built = true; build(body); } });
      return fold;
    };
    // ---------- 云端语音识别（issue #14）：默认走本地 Whisper；选云端后才上传音频到第三方 ----------
    sub("asr", "云端语音识别", "选云端后音频会上传到你配置的第三方语音服务；默认仍用本地 Whisper。各家 Key 独立加密保存，不影响其它 API Key。");
        const cloudPara = sub("asr", "云端语音识别参数", "选择「云端识别」后显示厂商与密钥；各家 Key 独立加密保存。");
    // 云端参数按需显示，不再单独折叠成一整块（主引擎选择已在「本地模型与环境」）
    const cloudBox = cloudPara.createDiv({ cls: "vns-cloud-grid" });
    cloudBox.dataset.sec = "cloud";
    ctx.mount = cloudBox;
    const cloudProvider = selectSetting("cloud", "云端识别厂商", "cloudAsrProvider",
      "硅基流动：OpenAI 兼容接口，推荐 Qwen3-ASR；豆包语音：录音文件识别极速版，服务端返回逐句时间",
      [["siliconflow", "硅基流动"], ["doubao", "豆包语音（录音文件识别极速版）"], ["openai", "OpenAI 兼容（自定义地址）· 暂未实现"]]);
    const cloudSiliconflowUrl = text("cloud", "硅基流动 Base URL", "cloudSiliconflowBaseUrl",
      "默认官方地址 https://api.siliconflow.cn/v1；使用其它 OpenAI 兼容中转时改这里", "https://api.siliconflow.cn/v1");
    // 云端模型可用列表：只查 /models，不发送音频；目录推荐 →“自动”，或显式指定（已存值永远保留）。
    const cloudSiliconflowModel = (() => {
      const row = new Setting(sec("cloud")).setName("硅基流动识别模型").setDesc("默认跟随目录推荐；可点「刷新可用模型」查看当前 Key 实际可用列表。整段模型没有服务端逐句时间时会按静音切块推算时间。");
      const select = row.controlEl.createEl("select", { cls: "dropdown vns-cloud-model-select" });
      const status = row.descEl.createDiv({ cls: "vns-model-catalog-status" });
      const options = () => (CLOUD_LIVE_PROBABLE.includes(s.cloudAsrProvider || "siliconflow") && Array.isArray(this._cloudLiveModels) ? this._cloudLiveModels : []);
      const paint = () => {
        const saved = String(s.cloudSiliconflowModel || "").trim();
        const live = options();
        const listed = live.length ? live : CLOUD_ASR_SILICONFLOW_MODELS;
        const rec = CLOUD_ASR_DEFAULTS.siliconflowModel;
        select.empty();
        select.createEl("option", { value: "auto", text: "自动（推荐：" + rec + "）" });
        const seen = new Set();
        for (const id of listed) { if (!id || seen.has(id)) continue; seen.add(id); const opt = select.createEl("option", { value: id, text: id + (id === rec ? "（推荐）" : "") }); if (id === saved && saved !== "auto") opt.selected = true; }
        if (saved && saved !== "auto" && !seen.has(saved)) { const opt = select.createEl("option", { value: saved, text: saved + (live.length ? "（已保存，不在当前列表）" : "（已保存）") }); opt.selected = true; }
        if (!saved || saved === "auto") select.value = "auto";
        const unverified = live.length ? (saved !== "auto" && !live.includes(saved)) : true;
        const effective = resolveSiliconflowAsrModel(s, this.plugin.modelCatalog, live);
        status.setText("当前生效：" + effective + (live.length ? " · 实时可用 " + live.length + " 个" : " · 尚未刷新可用列表") + (unverified ? " · 未校验" : " · 已验证"));
        status.toggleClass("is-warn", !!unverified);
      };
      paint();
      select.addEventListener("change", async () => { s.cloudSiliconflowModel = select.value === "auto" ? "" : select.value; await this.plugin.saveSettings(); paint(); });
      row.addButton((b) => b.setButtonText("刷新可用模型").onClick(async () => {
        b.setDisabled(true); b.setButtonText("拉取中…");
        try {
          const base = String(s.cloudSiliconflowBaseUrl || CLOUD_ASR_DEFAULTS.siliconflowBaseUrl).trim();
          const r = await cloudProbeLiveModels({ provider: "siliconflow", baseUrl: base, key: s.cloudSiliconflowKey || "", request: (url, headers) => requestUrlTimeout({ url, method: "GET", headers, throw: false }, 8000) });
          if (!r.ok) throw new Error(r.detail);
          this._cloudLiveModels = r.ids;
          paint();
          vnsNotice("拉到 " + r.ids.length + " 个模型");
        } catch (e) { vnsNotice("拉取失败：" + ((e && e.message) || e), 8000); }
        finally { b.setDisabled(false); b.setButtonText("刷新可用模型"); }
      }));
      return row;
    })();
    const cloudSiliconflowKey = secretSetting("cloud", "硅基流动 API Key", "cloudSiliconflowKey",
      "到 https://cloud.siliconflow.cn/account/ak 创建；独立保存，不会覆盖模型（LLM）的 API Key");
    const cloudDoubaoUrl = text("cloud", "豆包语音 Base URL", "cloudDoubaoBaseUrl",
      "默认 https://openspeech.bytedance.com/api/v3；请求会发到 {Base URL}/auc/bigmodel/recognize/flash", "https://openspeech.bytedance.com/api/v3");
    const cloudDoubaoKey = secretSetting("cloud", "豆包语音 API Key", "cloudDoubaoKey",
      "火山引擎控制台开通「录音文件识别极速版」后获得的 API Key（是控制台账单 UUID，不是 AK/SK）；独立保存");
    const cloudOpenaiUrl = text("cloud", "OpenAI 兼容 Base URL（暂未实现）", "cloudOpenaiBaseUrl",
      "仅预留入口：选这个厂商时不会发出任何请求，请改用本地 Whisper、硅基流动或豆包语音", "");
    const cloudHint = new Setting(sec("cloud")).setName("云端识别说明")
      .setDesc("云端识别失败会直接报出原因，不会悄悄改跑本地 Whisper；切回「本地 Whisper」即恢复本机转录。");
    ctx.mount = null;
    const cloudRows = [cloudProvider, cloudSiliconflowUrl, cloudSiliconflowModel, cloudDoubaoUrl, cloudOpenaiUrl, cloudHint];
    const cloudRowStates = { provider: cloudProvider, url: cloudSiliconflowUrl, model: cloudSiliconflowModel, doubaoUrl: cloudDoubaoUrl, openaiUrl: cloudOpenaiUrl, hint: cloudHint };
    const paintCloud = () => {
      const cloud = s.cloudAsrEngine === "cloud";
      const wcpp = !cloud && s.localWhisperEngine === "whisper.cpp";
      const p = s.cloudAsrProvider || "siliconflow";
      for (const st of Object.values(cloudRowStates)) { try { rowEl(st).toggleClass("is-off", false); } catch (e) { /* ignore */ } }
      const off = !cloud;
      for (const st of [cloudSiliconflowUrl, cloudSiliconflowModel]) { try { rowEl(st).toggleClass("is-off", off || !(p === "siliconflow")); } catch (e) { /* ignore */ } }
      try { rowEl(cloudDoubaoUrl).toggleClass("is-off", off || !(p === "doubao")); } catch (e) { /* ignore */ }
      try { rowEl(cloudOpenaiUrl).toggleClass("is-off", off || !(p === "openai")); } catch (e) { /* ignore */ }
      try {
        if (!cloud) cloudHint.setDesc("云端识别默认关闭，当前使用本地 Whisper。切到「云端识别」并填好对应厂商的 API Key 后才会把音频上传到第三方；失败会直接报错，不会悄悄改跑本地。");
        else if (p === "openai") cloudHint.setDesc("OpenAI 兼容（自定义地址）只预留了入口，暂未实现，不会向该地址发出请求。请选本地 Whisper、硅基流动或豆包语音。");
        else cloudHint.setDesc(cloudAsrGuide(p) + "。首次启用需确认「音频将上传到第三方」。");
      } catch (e) { /* ignore */ }
      markSettingRows();
    };
    const foldContent = {
      // yt-dlp 行：路径 + 优先字幕语言
      ytdlp: (fold) => {
        new Setting(fold).setName("yt-dlp 路径")
          .setDesc("留空则使用 PATH 里的 yt-dlp（不会关闭转录）")
          .addText((t) => t.setPlaceholder("yt-dlp").setValue(s.ytDlpPath || "")
            .onChange(async (v) => { s.ytDlpPath = v.trim(); await this.plugin.saveSettings(); }));
        new Setting(fold).setName("优先字幕语言")
          .setDesc("逗号分隔，按顺序尝试")
          .addText((t) => t.setPlaceholder("zh-Hans,zh-CN,zh,en").setValue(s.subsLangs || "")
            .onChange(async (v) => { s.subsLangs = v.trim(); await this.plugin.saveSettings(); }));
      },
      // faster-whisper 行：转录开关 + 转录语言 + 设备 + 热词
      python: (fold) => {
        new Setting(fold).setName("Python 路径")
          .setDesc("运行转录脚本的 Python")
          .addText((t) => t.setPlaceholder("python").setValue(s.pythonPath || "")
            .onChange(async (v) => { s.pythonPath = v.trim(); await this.plugin.saveSettings(); }));
      },
      // 模型存放目录（Whisper 模型选择已移到「模型 API」分区）
      model: (fold) => {
        new Setting(fold).setName("模型存放目录")
          .setDesc("留空＝~/.vns/models")
          .addText((t) => t.setPlaceholder("").setValue(s.modelDir || "")
            .onChange(async (v) => { s.modelDir = v.trim(); await this.plugin.saveSettings(); }));
      },
      // PDF 行：引擎包地址
      pdfjs: (fold) => {
        new Setting(fold).setName("PDF 引擎包地址")
          .setDesc("留空时依次用插件内置 → 此地址 → npm")
          .addText((t) => t
            .setValue(s.pdfPackUrl || ("https://registry.npmmirror.com/" + PDFJS_NPM_TARBALL))
            .onChange(async (v) => { s.pdfPackUrl = v.trim(); await this.plugin.saveSettings(); }))
          .addButton((b) => b.setButtonText("现在下载").onClick(async () => {
            b.setDisabled(true);
            try {
              await this.plugin.ensurePdfjsFiles();
              vnsNotice("PDF 引擎已就绪", 4000);
            } catch (e) {
              vnsNotice(`PDF 引擎获取失败：${(e && e.message) || e}`, 12000);
            } finally { b.setDisabled(false); }
          }));
      },
    };
    const renderFast = (host) => {
      new Setting(host).setName("没有字幕时自动转录")
        .setDesc("需本机 Python + faster-whisper；选云端识别时只检查下方云端 Key，本地模型不用装")
        .addToggle((t) => t.setValue(s.asrEnabled !== false)
          .onChange(async (v) => { s.asrEnabled = v; await selfPlugin.saveSettings(); }));
      new Setting(host).setName("转录语言")
        .setDesc("留空自动检测")
        .addDropdown((d) => { for (const [v, l] of WHISPER_LANGS) d.addOption(v, l); d.setValue(String(s.asrLanguage || "")); d.onChange(async (v) => { s.asrLanguage = v; await selfPlugin.saveSettings(); }); });
      new Setting(host).setName("Whisper 设备")
        .setDesc("Apple Silicon 可选 Apple Metal，NVIDIA 可选 CUDA。Apple Metal 转录失败时自动回退 CPU")
        .addDropdown((d) => { for (const [v, l] of WHISPER_DEVICES) d.addOption(v, l); d.setValue(String(s.asrDevice || "auto")); d.onChange(async (v) => { s.asrDevice = v; await selfPlugin.saveSettings(); }); });
      new Setting(host).setName("Metal 高速转录")
        .setDesc("选择 Apple Metal 后生效。每批处理 4 段，按逐词时间和停顿分句。失败时依次使用普通 Metal 和 CPU。")
        .addToggle((t) => t.setValue(!!s.asrFast)
          .onChange(async (v) => { s.asrFast = v; await selfPlugin.saveSettings(); }));
      new Setting(host).setName("语音识别热词／术语表")
        .setDesc("用顿号分隔，提高专名准确率")
        .addTextArea((t) => { t.inputEl.rows = 2; t.inputEl.addClass("vns-prompt-area"); t.setValue(String(s.asrGlossary || "").replace(/\s*\n+\s*/g, "、")); t.onChange(async (v) => { s.asrGlossary = v; await selfPlugin.saveSettings(); }); });
      new Setting(host).setName("转录后按术语表纠错")
        .setDesc("本地替换错别字，不花 token")
        .addToggle((t) => t.setValue(s.termFix !== false).onChange(async (v) => { s.termFix = v; await selfPlugin.saveSettings(); }));
    };
    // 单任务卡渲染：引擎/模型/状态/操作全部在一张卡里
    const renderTaskCard = (host, task, d) => {
      const card = host.createDiv({ cls: "vls-item vns-task-card" });
      card.dataset.task = task.id;
      const head = card.createDiv({ cls: "vls-item-head" });
      const titleWrap = head.createDiv({ cls: "vls-item-titlewrap" });
      const tIcon = titleWrap.createSpan({ cls: "vls-item-icon" });
      const tIconName = task.id === "transcribe" ? "audio-lines" : (task.id === "ocr" ? "scan-text" : "file-text");
      if (typeof setIcon === "function") { try { setIcon(tIcon, tIconName); } catch (e) { /* ignore */ } }
      tIcon.setAttr("aria-hidden", "true");
      titleWrap.createDiv({ cls: "vls-item-title", text: task.label || task.id });
      if (task.locked) {
        head.createDiv({ cls: "vls-lock is-locked", text: "已显式选择 · 固定保持" }).setAttr("aria-label", "已显式选择，目录更新不会覆盖");
      }
      if (task.id === "transcribe") {
        const ev = engineValue();
        const isCloud = ev === "cloud";
        const envBox = card.createDiv({ cls: "vns-task-env" });
        envBox.createDiv({ cls: "vns-task-env-title", text: "环境与依赖（点击查看或重新检测）" });
        renderEnvPanel(this.plugin, envBox, foldContent);
        const engineRow = new Setting(card).setName("识别引擎").setDesc("默认使用本地 Whisper；选云端识别后音频会上传到第三方。");
        engineRow.addDropdown((drop) => {
          for (const [v, l] of [["local", "本地 Whisper · faster-whisper（默认）"], ["whisper.cpp", "本地 Whisper · whisper.cpp"], ["cloud", "云端识别（上传音频到第三方）"]]) drop.addOption(v, l);
          drop.setValue(ev);
          drop.onChange(async (v) => {
            if (v === "cloud" && s.cloudAsrConsent !== true) {
              const ok = await selfPlugin.confirmCloudAsrUpload();
              if (!ok) { try { drop.setValue(s.localWhisperEngine === "whisper.cpp" ? "whisper.cpp" : "local"); } catch (e) { /* ignore */ } return; }
            }
            await setEngine(v);
          });
        });
        if (isCloud) {
          card.createDiv({ cls: "vns-task-inline-note", text: "云端识别：在下方「云端语音识别参数」填写厂商与 API Key。云端失败会直接报错，不会回退到本地。" });
          return;
        }
        if (ev === "local") {
          const facts = card.createDiv({ cls: "vls-facts" });
          facts.createDiv({ cls: "vls-fact" }).createSpan({ cls: "vls-v", text: "当前模型：" + (task.current || (task.locked ? "尚未选定可用模型" : "跟随自动推荐")) });
          if (task.locked) facts.createDiv({ cls: "vls-advice", text: "显式选择固定保持；目录推荐不会自动替换。" });
          addAdvanced(card, "高级设置（转录选项与本地路径）", (body) => {
            renderFast(body);
            new Setting(body).setName("Python 路径").setDesc("运行转录脚本的 Python；留空使用 PATH 里的 python").addText((t) => t.setPlaceholder("python").setValue(s.pythonPath || "").onChange(async (v) => { s.pythonPath = v.trim(); await selfPlugin.saveSettings(); }));
            new Setting(body).setName("模型存放目录").setDesc("faster-whisper 模型存放位置；留空＝~/.vns/models").addText((t) => t.setPlaceholder("~/.vns/models").setValue(s.modelDir || "").onChange(async (v) => { s.modelDir = v.trim(); await selfPlugin.saveSettings(); }));
            new Setting(body).setName("yt-dlp 路径").setDesc("留空使用 PATH 里的 yt-dlp（不会关闭转录）").addText((t) => t.setPlaceholder("yt-dlp").setValue(s.ytDlpPath || "").onChange(async (v) => { s.ytDlpPath = v.trim(); await selfPlugin.saveSettings(); }));
            new Setting(body).setName("优先字幕语言").setDesc("逗号分隔，按顺序尝试").addText((t) => t.setPlaceholder("zh-Hans,zh-CN,zh,en").setValue(s.subsLangs || "").onChange(async (v) => { s.subsLangs = v.trim(); await selfPlugin.saveSettings(); }));
          });
          if (typeof selfPlugin.installAsrDeps === "function") {
            const deps = card.createDiv({ cls: "vls-advice", text: "需要本机 Python 与 faster-whisper；可在下方环境体检中查看并安装。" });
            void deps;
          }
          return;
        }
        // whisper.cpp：候选模型、下载、使用、验证都在本卡内
        if (task.current) {
          const curRow = card.createDiv({ cls: "vls-fact" });
          curRow.createSpan({ cls: "vls-k", text: "当前" });
          curRow.createSpan({ cls: "vls-v", text: task.current });
        }
        if (task.advice) card.createDiv({ cls: "vls-advice", text: "本机建议：" + task.advice });
        if (task.notice) card.createDiv({ cls: "vls-notice", text: task.notice });
        const cands = card.createDiv({ cls: "vls-cands" });
        const list = (task.candidates || []).filter((c) => !(explicitModelForTask && !c.selected));
        if (!list.length) cands.createDiv({ cls: "vls-empty", text: "还没有发现候选。可先安装引擎/模型，或点「更新目录」后重试。" });
        for (const cand of list) {
          const row = cands.createDiv({ cls: "vls-cand" + (cand.selected ? " is-selected" : "") + (cand.recommended && !cand.selected ? " is-rec" : "") });
          row.dataset.candidate = cand.id;
          const info = row.createDiv({ cls: "vls-cand-info" });
          const nameEl = info.createDiv({ cls: "vls-cand-name", text: cand.label || cand.name || cand.id });
          if (cand.selected) nameEl.createSpan({ cls: "vls-tag is-current", text: "当前" });
          if (cand.recommended && !cand.selected) nameEl.createSpan({ cls: "vls-tag is-rec", text: "推荐" });
          if (cand.manual) nameEl.createSpan({ cls: "vls-tag", text: "手动路径" });
          info.createDiv({ cls: "vls-cand-status", text: (cand.status || "?") });
          const acts = row.createDiv({ cls: "vls-actions" });
          if (cand.selected && cand.family === "whisper.cpp" && !explicitModelForTask && cand.usable && typeof selfPlugin.whisperCppStatus === "function") {
            const verify = makeLocalButton(acts, "验证可用", "vls-btn", async function () {
              verify.disabled = true; verify.setText("验证中…");
              let res;
              try { res = await selfPlugin.whisperCppStatus(); } catch (e) { res = { ok: false, detail: (e && e.message) || String(e) }; }
              if (!res || typeof res !== "object") res = { ok: false, detail: "验证失败" };
              verify.disabled = false; verify.setText("验证可用");
              localState.data = await populateLocal(false);
              if (!res.ok) localState.data.error = res.detail || "验证失败";
              paintLocal(false);
              vnsNotice(res.detail || (res.ok ? "whisper.cpp 已就绪" : "验证失败"), res.ok ? 5000 : 10000);
            });
          }
          if (cand.canInstall && !cand.installed) {
            const ib = makeLocalButton(acts, "下载", "vls-btn vls-btn-primary", async function () {
              ib.disabled = true; ib.setText("下载中…");
              let r;
              try { r = await selfPlugin.downloadLocalModel(cand.id); } catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
              localState.data = await populateLocal(false);
              if (r && !r.ok && r.error) localState.data.error = "下载未完成：" + r.error;
              paintLocal(false);
              if (r && r.ok) { localState.data = await populateLocal(true); localState.busy = false; paintLocal(false); }
              if (r && r.ok && r.path) vnsNotice("已下载到 " + r.path + "；点「使用此模型」即可启用（不会自动切换）", 10000);
              else vnsNotice("下载未完成：" + ((r && r.error) || "未知原因"), 8000);
            });
          }
          if (!cand.selected && !cand.manual && cand.family === "whisper.cpp" && cand.usable) {
            const use = makeLocalButton(acts, "使用此模型", "vls-btn", async function () {
              use.disabled = true; use.setText("切换中…");
              let r;
              try { r = await selfPlugin.selectLocalModel(cand.id); } catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
              localState.data = await populateLocal(false);
              if (r && !r.ok && r.error) localState.data.error = "切换失败：" + r.error;
              paintLocal(false);
              vnsNotice(r && r.ok ? "已切换到 " + (cand.label || cand.id) : "切换失败：" + ((r && r.error) || "未知原因"), 6000);
            });
          }
          if (cand.manual) info.createDiv({ cls: "vls-cand-hint", text: "手动路径，优先级最高" });
        }
        addAdvanced(card, "高级设置（转录选项 · whisper.cpp 路径与检测）", (body) => {
          renderFast(body);
          new Setting(body).setName("whisper.cpp 程序路径").setDesc("留空自动识别：~/.vns/whisper-cpp / PATH / Homebrew；也可只填 whisper-cli").addText((t) => t.setPlaceholder("whisper-cli（留空自动识别）").setValue(s.whisperCppExe || "").onChange(async (v) => { s.whisperCppExe = v.trim(); await selfPlugin.saveSettings(); }));
          new Setting(body).setName("GGML 模型路径").setDesc("例如 C:\\Models\\ggml-small.bin；手动路径优先于目录推荐。留空则使用卡片内候选模型。").addText((t) => t.setPlaceholder("留空自动检索").setValue(s.whisperCppModel || "").onChange(async (v) => { s.whisperCppModel = v.trim(); await selfPlugin.saveSettings(); paintLocal(false); }));
          new Setting(body).setName("自动检索本地模型").setDesc("只读扫描本机已有 GGML 权重；不联网、不下载").addButton((b) => b.setButtonText("查找本机模型").onClick(async () => {
            b.setDisabled(true);
            try {
              await selfPlugin.whisperCppAutoDetectModels({ force: true });
              const found = typeof selfPlugin.whisperCppFindModels === "function" ? (selfPlugin.whisperCppFindModels() || []) : [];
              if (found.length) vnsNotice("找到 " + found.length + " 个本地模型：" + found.slice(0, 4).map((p) => String(p).replace(/^.*[\\/]/, "")).join("、"), 7000);
              else vnsNotice("没有找到本地 GGML 模型，请手动填写模型路径", 8000);
              paintLocal(false);
            } catch (e) { vnsNotice("查找失败：" + ((e && e.message) || e), 8000); }
            finally { b.setDisabled(false); }
          }));
          new Setting(body).setName("转录语言").setDesc("whisper.cpp 语言；留空自动检测").addDropdown((d2) => { for (const [v, l] of WHISPER_CPP_DEFAULT_LANGS) d2.addOption(v, l); d2.setValue(String(s.whisperCppLanguage || "")); d2.onChange(async (v) => { s.whisperCppLanguage = v; await selfPlugin.saveSettings(); }); });
          new Setting(body).setName("线程数").setDesc("0 = 自动；1–16 手动指定").addText((t) => t.setPlaceholder("0").setValue(String(s.whisperCppThreads || 0)).onChange(async (v) => { s.whisperCppThreads = Math.max(0, Math.min(16, Number(v) || 0)); await selfPlugin.saveSettings(); }));
          new Setting(body).setName("Apple Metal 加速").setDesc("仅 Apple Silicon 可用；失败会明确报错，不会改用 faster-whisper").addToggle((t) => t.setValue(!!s.whisperCppMetal).onChange(async (v) => { s.whisperCppMetal = v; await selfPlugin.saveSettings(); }));
          new Setting(body).setName("Python 路径").setDesc("运行转录脚本的 Python；留空使用 PATH 里的 python").addText((t) => t.setPlaceholder("python").setValue(s.pythonPath || "").onChange(async (v) => { s.pythonPath = v.trim(); await selfPlugin.saveSettings(); }));
          new Setting(body).setName("模型存放目录").setDesc("faster-whisper 模型存放位置；留空＝~/.vns/models").addText((t) => t.setPlaceholder("~/.vns/models").setValue(s.modelDir || "").onChange(async (v) => { s.modelDir = v.trim(); await selfPlugin.saveSettings(); }));
          new Setting(body).setName("yt-dlp 路径").setDesc("留空使用 PATH 里的 yt-dlp（不会关闭转录）").addText((t) => t.setPlaceholder("yt-dlp").setValue(s.ytDlpPath || "").onChange(async (v) => { s.ytDlpPath = v.trim(); await selfPlugin.saveSettings(); }));
          new Setting(body).setName("优先字幕语言").setDesc("逗号分隔，按顺序尝试").addText((t) => t.setPlaceholder("zh-Hans,zh-CN,zh,en").setValue(s.subsLangs || "").onChange(async (v) => { s.subsLangs = v.trim(); await selfPlugin.saveSettings(); }));
          const statusLine = body.createDiv({ cls: "vns-task-status-line", text: "点「检测 whisper.cpp」验证程序与模型" });
          new Setting(body).setName("检查程序与模型").setDesc("未通过检查时不会开始转录，也不会回退 faster-whisper").addButton((b) => b.setButtonText("检测 whisper.cpp").onClick(async () => {
            b.setDisabled(true);
            try {
              const res = await selfPlugin.whisperCppStatus();
              const msg = (res && (res.detail || (res.ok ? "whisper.cpp 已就绪" : "whisper.cpp 检查失败"))) || "whisper.cpp 检查失败";
              statusLine.setText(msg);
              statusLine.toggleClass("is-ok", !!(res && res.ok));
              statusLine.toggleClass("is-error", !(res && res.ok));
              vnsNotice(msg, res && res.ok ? 5000 : 12000);
            } catch (e) { statusLine.setText("检测失败：" + ((e && e.message) || e)); vnsNotice("检测失败：" + ((e && e.message) || e), 10000); }
            finally { b.setDisabled(false); }
          }));
        });
        return;
      }
      // 其他任务（画面文字 / PDF）：模型状态 + 操作都收在同一张卡
      const facts = card.createDiv({ cls: "vls-facts" });
      facts.createDiv({ cls: "vls-fact" }).createSpan({ cls: "vls-v", text: "当前：" + (task.current || (task.locked ? "尚未选定可用模型" : "跟随自动推荐")) });
      if (task.advice) card.createDiv({ cls: "vls-advice", text: "本机建议：" + task.advice });
      if (task.notice) card.createDiv({ cls: "vls-notice", text: task.notice });
      const cands = card.createDiv({ cls: "vls-cands" });
      const list = task.candidates || [];
      if (!list.length) cands.createDiv({ cls: "vls-empty", text: "还没有发现候选，可点「更新目录」后重试。" });
      for (const cand of list) {
        const row = cands.createDiv({ cls: "vls-cand" + (cand.selected ? " is-selected" : "") });
        row.dataset.candidate = cand.id;
        const info = row.createDiv({ cls: "vls-cand-info" });
        info.createDiv({ cls: "vls-cand-name", text: cand.label || cand.name || cand.id });
        info.createDiv({ cls: "vls-cand-status", text: cand.status || "?" });
      }
    };
    let paintLocal = function (refreshStatus) {
      const d = localState.data || { tasks: [], catalog: {} };
      try { cardHost.empty(); } catch (e) { return; }
      void refreshStatus;
      const root = cardHost.createDiv({ cls: "vls-host" });
      const cat = d.catalog || {};
      const top = root.createDiv({ cls: "vls-top" });
      const topText = top.createDiv({ cls: "vls-top-text" });
      const meta = (cat.updatedAt || "内置") + " · " + (cat.source === "remote" ? "已更新" : (cat.source === "cache" ? "上次缓存" : "内置副本"));
      topText.createSpan({ cls: "vls-meta", text: meta });
      if (d.hardware) topText.createSpan({ cls: "vls-hw", text: d.hardware });
      topText.createDiv({ cls: "vls-dir-note" + (d.error ? " is-error" : ""), text: d.error || "仅元数据；目录推荐不会覆盖显式选择" });
      const refreshBtn = makeLocalButton(top, "更新目录", "vls-btn vls-btn-refresh", async function () {
        refreshBtn.disabled = true; refreshBtn.setText("更新中…");
        let notice = "";
        try { const r = await selfPlugin.refreshLocalModels(true); notice = r && r.ok ? "目录已更新" : "目录未更新：" + ((r && r.error) || "使用缓存/内置副本"); }
        catch (e) { notice = "目录更新失败：" + ((e && e.message) || e); }
        localState.data = await populateLocal(false);
        if (notice) localState.data.error = notice;
        paintLocal(false);
        vnsNotice(notice, 6000);
      });
      const wrap = root.createDiv({ cls: "vls-list vns-task-list" });
      const tasks = Array.isArray(d.tasks) ? d.tasks : [];
      for (const task of tasks) renderTaskCard(wrap, task, d);
      if (!tasks.length) wrap.createDiv({ cls: "vls-empty", text: d.error || "正在探测本机的引擎、模型与硬件…" });
    };
    // 首次渲染 + 延迟探测；每张卡内的高级设置由用户点击后展开。
    ctx.mount = null;
    paintLocal(false);
    Promise.resolve().then(async () => { localState.data = await populateLocal(false); paintLocal(false); });
    sub("asr", "转录后校对", "");
    sub("asr", "校对细节", "", { fold: true });
    toggle("asr", "校对全部段落", "asrProofreadAll",
      "默认只校对拿不准的段，省 token");
    toggle("asr", "常驻转录进程（第二次起更快）", "asrWorker",
      "下次少等 10–35 秒；占 2–3 GB 显存，空闲 10 分钟退出");
    text("asr", "自动转录时长上限（分钟）", "favAsrMaxMin",
      "", "30");
    sub("asr", "画面文字（本地 OCR）", "");
    text("asr", "读画面最多几帧", "visualOcrFrames", "按画面变化抽帧，6–60；越多覆盖越全、越慢", "24");
    new Setting(sec("asr")).setName("字幕转写抽帧间隔（秒）")
      .setDesc("画面里烧着字幕时每多少秒抽一帧（0.6–4，默认 1.2）；越小覆盖越全、越慢")
      .addText((t) => t.setPlaceholder("1.2").setValue(String(s.visualSubtitleStep == null ? 1.2 : s.visualSubtitleStep))
        .onChange(async (v) => {
          const n = Number(String(v || "").trim());
          s.visualSubtitleStep = Number.isFinite(n) && n > 0 ? Math.max(0.6, Math.min(4, n)) : 1.2;
          await this.plugin.saveSettings();
        }));
    // 「本地 OCR 环境」原来单独占一行，现在并进上面「环境体检与安装」面板的「本地 OCR（rapidocr）」行：
    // 检测/安装和 Python、faster-whisper、yt-dlp 放在一起，用户在一处看全部依赖状态
    new Setting(sec("asr")).setName("测试本地转录").setDesc("")
      .addButton((b) => b.setButtonText("运行测试").onClick(async () => {
        b.setDisabled(true);
        try { vnsNotice(await this.plugin.testBridge(), 12000); } finally { b.setDisabled(false); }
      }));
    // ---------- ③-b 额外文件：模型 / 依赖 / yt-dlp / PDF 引擎都收进「下载中心」小窗口 ----------
    // 设置页不再平铺下载按钮，也不再一进页面就起子进程做体检；点「管理」才探测。
    new Setting(sec("asr")).setName("首次使用引导")
      .setDesc("")
      .addButton((b) => b.setButtonText("打开引导").onClick(() => new VnsWelcomeModal(this.app, this.plugin).open()));

  }

  _buildApiSection(ctx) {
    const { s, sub, sec, text, secretSetting, modelSetting } = ctx;
    // ---------- ④ 收藏夹：已并入「播放与阅读 → 平台（B站 / 抖音）」窗口 ----------
    // 收藏笔记 / B站收藏笔记 / 附件 / 缓存四个目录在「笔记 → 收件箱目录」展开区（都是笔记存哪儿）；
    // 登录、同步模式、同步节奏、自动同步、立即同步、B站收藏夹、收藏夹加速都在
    // 「播放与阅读 → 平台（B站 / 抖音）」窗口里，按平台分开排。设置页不再留一个只有一项的分区。

    // ---------- ⑤ 模型 API ----------
    sub("api", "", "");   // 模型 API 的所有项共用一块卡片背景框
    new Setting(sec("api")).setName("使用 magpie 路由")
      .setDesc("")
      .addToggle((t) => t.setValue(!!s.magpieEnabled).onChange(async (v) => { s.magpieEnabled = v; await this.plugin.saveSettings(); this.display(); }));
    if (s.magpieEnabled) {
      // magpie 地址原来单独收在「连接细节」折叠块里——里面只有这一项，折叠反而多一次点击，
      // 所以直接摆在明面上（紧跟「使用 magpie 路由」开关，后面才是模型与「测试连接」）
      text("api", "magpie 地址", "magpieBaseUrl", "", "http://127.0.0.1:3425/v1");
      // 模型选择：下拉列表 + 刷新按钮
      const modelSetting = new Setting(sec("api")).setName("magpie 模型").setDesc("");
      const select = modelSetting.controlEl.createEl("select", { cls: "dropdown vns-model-select" });
      let currentModel = s.magpieModel || "auto/deepseek-v4.1-flash";
      const cachedModels = (this.plugin.magpieModels || []);
      const populateOptions = (models) => {
        select.empty();
        for (const m of models) {
          const opt = select.createEl("option", { value: m, text: m });
          if (m === currentModel) opt.selected = true;
        }
        // 当前模型不在列表里也要能选到
        if (!models.includes(currentModel)) {
          const opt = select.createEl("option", { value: currentModel, text: currentModel });
          opt.selected = true;
        }
      };
      const fixModelIfUnknown = () => {
        if (!cachedModels.length || cachedModels.includes(currentModel)) return;
        const alt = cachedModels.find((m) => /deepseek-v4\.1-flash$/.test(m)) || cachedModels[0];
        currentModel = alt;
        s.magpieModel = alt;
        this.plugin.saveSettings();
        vnsNotice(`当前 magpie 模型已不在网关里，已改为 ${alt}`, 6000);
      };
      fixModelIfUnknown();
      populateOptions(cachedModels.length ? cachedModels : [currentModel]);
      select.addEventListener("change", async () => {
        s.magpieModel = select.value;
        await this.plugin.saveSettings();
      });

      modelSetting.addButton((b) => b.setButtonText("刷新").onClick(async () => {
        b.setDisabled(true);
        b.setButtonText("拉取中…");
        try {
          const models = await this.plugin.fetchMagpieModels();
          this.plugin.magpieModels = models;
          if (!models.includes(currentModel)) {
            currentModel = models.find((m) => /deepseek-v4\.1-flash$/.test(m)) || models[0] || currentModel;
            s.magpieModel = currentModel;
            await this.plugin.saveSettings();
          }
          populateOptions(models);
          vnsNotice(`拉到 ${models.length} 个模型`);
        } catch (e) { vnsNotice(`拉取失败：${e.message}`, 8000); }
        finally { b.setDisabled(false); b.setButtonText("刷新"); }
      }));
    } else {
      sub("api", "直连模型服务（OpenAI 兼容）", "不用 magpie 时才填", { fold: true });
      text("api", "Base URL", "llmBaseUrl", "", "https://api.deepseek.com/v1");
      secretSetting("api", "API Key", "llmApiKey", "");
      modelSetting("api", "对话模型", "llmModel", "");
    }
    // 「视觉模型」设置行已删除（1.8.16）：视频读画面、图片 / PDF OCR 都只走本地 OCR，不再有按图计费的路径

    // 各功能使用的模型（原来散在笔记 / 转录分区，统一收到模型 API）
    sub("api", "各功能使用的模型", "", { fold: true });
    modelSetting("api", "深度笔记模型", "noteModel", "");
    modelSetting("api", "备用模型", "fallbackModel", "");
    modelSetting("api", "省钱模型（分段提炼用）", "cheapModel", "留空＝与深度笔记相同");
    modelSetting("api", "校对用的模型", "asrProofreadModel", "");
    text("api", "知识库：向量模型（可选）", "kbEmbedModel", "留空用当前笔记模型（magpie 路由下用 magpie 模型）；例如 text-embedding-3-small", "留空＝当前笔记模型");
    new Setting(sec("api")).setName("测试向量接口")
      .setDesc("用当前向量模型请求一次 /embeddings，看返回维度或具体报错（不落盘）")
      .addButton((b) => b.setButtonText("测试").onClick(async () => {
        b.setDisabled(true);
        try {
          const v = await this.plugin.kbEmbedTexts(["测试"]);
          vnsNotice(v && v[0] ? `向量接口可用：返回 ${v[0].length} 维` : "向量接口返回空结果", 8000);
        } catch (e) { vnsNotice("向量接口不可用：" + ((e && e.message) || e), 14000); }
        finally { b.setDisabled(false); }
      }));
    new Setting(sec("api")).setName("Whisper 模型")
      .setDesc("越大越准也越慢；有 GPU 再上 large-v3。这里是 faster-whisper 的模型；whisper.cpp 的配置在「转录与环境 → 本地模型管理」。你选择的模型不会被模型目录更新改掉")
      .addDropdown((d) => { for (const [v, l] of WHISPER_MODELS) d.addOption(v, l); d.setValue(String(s.asrModel || "small")); d.onChange(async (v) => { s.asrModel = v; await this.plugin.saveSettings(); }); });

    // 一个「测试连接」：按当前路由（magpie / 直连）发一条最短消息，不再分两条各测一遍
    new Setting(sec("api")).setName("测试连接").setDesc("")
      .addButton((b) => b.setButtonText("测试").setCta().onClick(async () => {
        b.setDisabled(true);
        const which = s.magpieEnabled ? "magpie" : "模型";
        try {
          const reply = await chat(this.plugin.settings, [{ role: "user", content: "只回复两个字：通了" }], { maxTokens: 16 });
          vnsNotice(`${which} 可用 → ${reply}`, 8000);
        } catch (e) { vnsNotice(`${which} 不可用：${(e && e.message) || e}`, 12000); }
        finally { b.setDisabled(false); }
      }));

    // ⑩ token 账本：每次模型调用都记在这里，按功能分组，一眼看出钱花在哪
    sub("api", "token 用量", "按功能统计输入/缓存/输出 token", { fold: true });
    const usageBox = sec("api").createDiv({ cls: "vns-token-usage" });
    const renderUsage = () => {
      usageBox.empty();
      const u = s.tokenUsage;
      if (!u || !u.total || !u.total.calls) { usageBox.createEl("p", { text: "还没有模型调用记录" }); return; }
      const n = (v) => Number(v || 0).toLocaleString();
      const rows = [["功能", "调用", "输入", "缓存命中", "输出"]]
        .concat(Object.entries(u.byTag).sort((a, b) => (b[1].input + b[1].output) - (a[1].input + a[1].output))
          .map(([tag, v]) => [tag, n(v.calls), n(v.input), n(v.cached), n(v.output)]))
        .concat([["合计", n(u.total.calls), n(u.total.input), n(u.total.cached), n(u.total.output)]]);
      const tbl = usageBox.createEl("table", { cls: "vns-token-usage-table" });
      for (const r of rows) {
        const tr = tbl.createEl("tr");
        for (const c of r) tr.createEl(r[0] === "合计" ? "th" : "td", { text: c });
      }
    };
    renderUsage();
    new Setting(sec("api")).setName("清空 token 用量").setDesc("")
      .addButton((b) => b.setButtonText("清空").onClick(async () => {
        s.tokenUsage = { total: { input: 0, cached: 0, output: 0, calls: 0 }, byTag: {}, byModel: {} };
        await this.plugin.saveSettings();
        renderUsage();
      }));

  }

  _buildHelpSection(ctx) {
    const { s, sub, sec, toggle, rowEl } = ctx;
    // ---------- ⑥ 支持与反馈 ----------
    const FEEDBACK_MAIL = "1379350278@qq.com";
    const helpSec = sec("help");
    const fbCard = helpSec.createDiv({ cls: "vns-feedback-card" });
    fbCard.createEl("h4", { text: "用着不顺手？直接写信给我" });
    const fbMail = fbCard.createDiv({ cls: "vns-feedback-mail" });
    fbMail.createSpan({ cls: "vns-feedback-mail-label", text: "反馈邮箱" });
    fbMail.createSpan({ cls: "vns-feedback-mail-value", text: FEEDBACK_MAIL });
    fbCard.createEl("p", {
      cls: "vns-feedback-tip",
      text: "这个插件是边用边改出来的：遇到 bug、想要新功能、或者哪里别扭，欢迎发邮件。附上「哪个视频 / 点了什么 / 报什么错（截图更好）」会定位得快很多。不知道说什么？点「写邮件（附使用习惯分析）」，插件会按你的操作统计让模型提炼一段使用建议写进邮件，并生成一份习惯分析 md（在弹出的资源管理器里把它拖进邮件附件即可）。",
    });
    const fbActions = fbCard.createDiv({ cls: "vns-feedback-actions" });
    const REPO_URL = "https://github.com/FlowerSea111222/obsidian-video-note-studio";
    const fbStar = fbActions.createEl("button", { cls: "mod-cta", text: "去 GitHub 点 Star" });
    fbStar.setAttribute("aria-label", "在浏览器中打开 GitHub 仓库（方便点 Star）");
    fbStar.onclick = () => {
      if (!openExternalSafe(REPO_URL)) vnsNotice(`打开浏览器失败，仓库地址：${REPO_URL}`, 8000);
    };
    const fbCopy = fbActions.createEl("button", { cls: "mod-cta", text: "复制邮箱" });
    fbCopy.onclick = async () => {
      const ok = await copyTextToClipboard(FEEDBACK_MAIL);
      vnsNotice(ok ? `邮箱已复制：${FEEDBACK_MAIL}` : `复制失败，邮箱是 ${FEEDBACK_MAIL}`, 6000);
    };
    const fbWrite = fbActions.createEl("button", { text: "写邮件" });
    fbWrite.onclick = () => {
      try {
        window.open(`mailto:${FEEDBACK_MAIL}?subject=${encodeURIComponent("Video Note Studio 反馈")}`);
      } catch (e) {
        vnsNotice(`系统没有默认邮件客户端，邮箱：${FEEDBACK_MAIL}`, 8000);
      }
    };
    const fbHabit = fbActions.createEl("button", { text: "写邮件（附使用习惯分析）" });
    fbHabit.onclick = async () => {
      fbHabit.disabled = true;
      try {
        await this.plugin.sendFeedbackWithHabits(FEEDBACK_MAIL);
      } catch (e) {
        vnsNotice(`生成失败：${(e && e.message) || e}`, 9000);
      } finally {
        fbHabit.disabled = false;
      }
    };
    const fbDiag = fbActions.createEl("button", { text: "复制诊断信息" });
    fbDiag.onclick = async () => {
      const ver = (this.plugin.manifest && this.plugin.manifest.version) || "?";
      const bili = this.plugin.biliFavReady()
        ? `已登录${(this.plugin.settings.biliUser && this.plugin.settings.biliUser.uname) ? `（${this.plugin.settings.biliUser.uname}）` : ""}`
        : "未登录";
      const douyin = this.plugin.hasDouyinLogin() ? "已登录" : (this.plugin.douyinCookieHeader() ? "未登录（只有匿名 Cookie）" : "未登录");
      const lines = [
        `Video Note Studio ${ver}`,
        `Obsidian ${(typeof window !== "undefined" && window.app && window.app.version) || (this.app && this.app.appVersion) || "?"}`,
        `平台 ${Platform.isWindows ? "Windows" : Platform.isMacOS ? "macOS" : Platform.isLinux ? "Linux" : "?"} / Electron ${(typeof process !== "undefined" && process.versions && process.versions.electron) || "?"}`,
        `B站登录：${bili}`,
        `抖音 Cookie：${douyin}`,
        `内置 PDF 阅读器：${this.plugin.settings.pdfEmbedded === false ? "关闭" : "开启"}`,
        `转录：${this.plugin.settings.asrEnabled ? "开启" : "关闭"}（模型 ${this.plugin.settings.asrModel || "small"}，设备 ${this.plugin.settings.asrDevice || "auto"}）`,
        `模型：${this.plugin.settings.magpieEnabled ? "magpie 路由" : (this.plugin.settings.llmModel || "未配置")}`,
        `收藏笔记目录：${this.plugin.settings.favFolder || "（库根目录）"}`,
      ];
      const ok = await copyTextToClipboard(lines.join("\n"));
      vnsNotice(ok ? "诊断信息已复制，粘进邮件里就行" : "复制失败", 6000);
    };
    // 使用习惯统计：原来塞在「笔记与目录」分区，和目录/播放器混在一起，挪到这里
    // 里面只有一个开关 + 一个按钮，不值得折叠（1.8.17 起直接平铺）
    sub("help", "使用习惯统计", "");
    toggle("help", "记录使用习惯", "habitEnabled", "");
    const habitModel = s.magpieEnabled
      ? `${s.magpieModel || "auto/deepseek-v4.1-flash"}（magpie 路由）`
      : (s.llmModel || "deepseek-chat");
    new Setting(sec("help")).setName("AI 分析使用习惯")
      .setDesc(`分析模型：${String(habitModel).split("/").pop()}`)
      .addButton((b) => b.setButtonText("生成分析").setCta().onClick(async () => {
        b.setDisabled(true);
        try { await this.plugin.writeHabitNote(); } catch (e) { vnsNotice(`生成失败：${(e && e.message) || e}`, 9000); }
        finally { b.setDisabled(false); }
      }));
    // 开发者诊断：debugMode 之前没有任何界面能打开（vns:// 诊断命令的提示却指着不存在的「高级」）
    sub("help", "开发者诊断", "排查问题时用：打开后允许 obsidian://vns?cmd=… 这类自检 / 探针命令写临时文件；普通使用保持关闭", { fold: true });
    toggle("help", "开发诊断模式", "debugMode", "允许 vns:// 诊断命令（selftest / playerprobe 等）运行；会往系统临时目录写诊断 JSON");

    // 诊断日志：插件里被 catch 吞掉的错误都在这里，出问题时用户能直接复制给作者
    sub("help", "诊断日志", "最近 30 条内部记录", { fold: true });
    const logBox = sec("help").createDiv({ cls: "vns-log-box" });
    const paintLog = () => {
      try {
        logBox.empty();
        const rows = vnsLog.recent(30);
        if (!rows.length) { logBox.createDiv({ cls: "vns-log-line is-empty", text: "还没有记录" }); return; }
        for (const r of rows) logBox.createDiv({ cls: `vns-log-line is-${r.level}`, text: `${r.at} ${r.msg}` });
      } catch (e) { /* 渲染失败不影响设置页 */ }
    };
    paintLog();
    new Setting(sec("help")).setName("诊断日志").setDesc(`环形缓冲 ${vnsLog.CAP} 条，重启插件清空`)
      .addButton((b) => b.setButtonText("复制").onClick(async () => {
        const ok = await copyTextToClipboard(vnsLog.dump(30) || "（暂无记录）");
        vnsNotice(ok ? "诊断日志已复制" : "复制失败", 5000);
      }))
      .addButton((b) => b.setButtonText("清空").onClick(() => { vnsLog.clear(); paintLog(); }));

    // 清空使用习惯：一步误点数据就没了，改成两步——点一下先进确认状态，3 秒不点自动恢复原样
    // 先切回卡片容器（上面的「诊断日志」是折叠体，不切回会掉进它的折叠区里）
    sub("help", "", "");
    let habitArmedAt = 0;
    new Setting(sec("help")).setName("清空使用习惯").setDesc("")
      .addButton((b) => b.setButtonText("清空").setWarning().onClick(async () => {
        const now = Date.now();
        if (now - habitArmedAt > 3000) {
          habitArmedAt = now;
          b.setButtonText("再点一次确认");
          setTimeout(() => {
            if (Date.now() - habitArmedAt >= 3000) { habitArmedAt = 0; b.setButtonText("清空"); }
          }, 3000);
          return;
        }
        habitArmedAt = 0;
        b.setButtonText("清空");
        s.habits = { counters: {}, events: [] };
        await this.plugin.saveSettings();
        vnsNotice("使用习惯已清空");
      }));

  }

}
