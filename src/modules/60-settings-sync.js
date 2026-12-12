/* 设置页 VnsSettingTab + 收藏同步弹窗（纯搬迁） */

class VnsSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this._rendered = false;   // 本次打开设置页期间已经画过一次
    this._jump = false;       // 下一次 display() 来自外部跳转：要滚到目标分区，不沿用旧位置
  }

  /** 外部跳转（「去登录 B站」/「反馈邮箱」）用：切到某个分区并重画 */
  setSection(sec) {
    this._setSec = String(sec || "basic");
    this._jump = true;
    this._jumpOpenBili = this._setSec === "play";   // 「去登录 B站」跳过来：把 B站条目展开
    this.display();
  }

  /** 离开设置页：下次打开从头开始（或滚到 _setSec），不沿用上次的滚动位置，平台展开区回到默认收起 */
  hide() { this._rendered = false; this._platformOpen = null; }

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
    try { info = this.plugin.douyinCookieHeader() ? this.plugin.douyinCookieInfo() : ""; } catch (e) { /* ignore */ }
    return info ? `已有 Cookie（${info}）；过期或换号后重新抓取` : "还没有 Cookie；点「重新抓取」在窗口里登录后自动收";
  }

  /**
   * 平台条目的展开区：顶层一行只显示登录状态概要，其余平台选项都收在这一行正下方的展开区里（默认收起）。
   * 与「收件箱目录」展开区同一套结构（与该行同级、紧跟其后），行内的 flex 不会把展开区拉到右边。
   * 返回 { fold, mount, setOpen, count }：mount 是展开区容器（dataset.sec 已设），后续 new Setting(mount) 的行都落在展开区里。
   */
  mountPlatformFold(rowEl, groupEl, secId, btnCtl, label, onToggle) {
    const fold = groupEl.createEl("div", { cls: "vns-env-fold vns-platform-fold" });
    fold.dataset.sec = secId;
    if (rowEl.parentElement === groupEl) {
      if (typeof rowEl.insertAdjacentElement === "function") rowEl.insertAdjacentElement("afterend", fold);
      else if (typeof groupEl.insertAfter === "function") groupEl.insertAfter(fold, rowEl);
      else if (rowEl.nextSibling) groupEl.insertBefore(fold, rowEl.nextSibling);
    }
    fold.style.display = "none";
    const setOpen = (open) => {
      fold.classList.toggle("is-open", open);
      fold.style.display = open ? "" : "none";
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
    btn.createSpan({ cls: "vns-inbox-fold-label", text: label });
    const count = btn.createSpan({ cls: "vns-inbox-fold-count" });
    if (typeof btnCtl.insertBefore === "function" && btnCtl.firstChild) btnCtl.insertBefore(btn, btnCtl.firstChild);
    return { fold, mount: fold, setOpen, count };
  }

display() {
    const { containerEl } = this;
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
    // 高级选项总开关：默认只展开日常项，低频项都躺在 <details> 里。
    // 存 localStorage 而不是 settings：它是「看的方式」，不是插件行为，换设备不该同步。
    const ADV_KEY = "vns-settings-advanced";
    const advOn = () => { try { return this.app.loadLocalStorage(ADV_KEY) === true; } catch (e) { return false; } };
    const advMaster = new Setting(body).setName("显示高级选项")
      .setDesc("默认只显示每天会动的十来项；打开后把校对、连接、阅读器、依赖路径这些低频设置一起展开")
      .addToggle((t) => t.setValue(advOn()).onChange(async (v) => {
        try { this.app.saveLocalStorage(ADV_KEY, v); } catch (e) { /* ignore */ }
        this.display();
      }));
    // 测试桩没有 settingEl，只有 controlEl；这里两种都容错
    const advRowEl = advMaster.settingEl || advMaster.controlEl;
    if (advRowEl && typeof advRowEl.addClass === "function") advRowEl.addClass("vns-adv-master");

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
        foldEl.open = advOn();
        const sum = foldEl.createEl("summary", { cls: "vns-set-fold-toggle" });
        // 箭头只留右侧一枚（CSS ::after），不在标题前再画一个
        sum.createSpan({ text: title || "更多" });
        host = foldEl.createDiv({ cls: "vns-set-fold-body" });
        host.dataset.sec = id;   // sec(id) 按 mount.dataset.sec 认容器，折叠体里的行要挂进折叠体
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
    const hideWhen = (st, cond) => {
      const paint = () => { try { rowEl(st).toggleClass("is-off", !cond()); } catch (e) { /* ignore */ } };
      paint();
      return paint;
    };
    const text = (id, name, key, desc, ph) => new Setting(sec(id)).setName(name).setDesc(desc || "")
      .addText((t) => t.setPlaceholder(ph || "").setValue(s[key] ?? "")
        .onChange(async (v) => { s[key] = v.trim(); await this.plugin.saveSettings(); }));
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
        if (!v) { new Notice("先粘贴 API Key，再点「保存」"); return; }
        if (!getSafeStorage()) { new Notice("当前环境拿不到系统钥匙串（safeStorage），为安全起见不保存明文密钥", 12000); return; }
        s[key] = v;
        input.value = "";
        await this.plugin.saveSettings();
        paint();
        new Notice("已加密保存到本机（data.json 里只有密文）", 6000);
      });
      clearBtn.addEventListener("click", async () => {
        s[key] = "";
        input.value = "";
        await this.plugin.saveSettings();
        paint();
        new Notice("已清除本机保存的 API Key", 6000);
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
    // 模型下拉选择器：列表来自 magpie 网关或直连服务商的 /models，可刷新；不提供手动输入
    const modelSetting = (id, name, key, desc) => {
      const on = !!s.magpieEnabled;
      const getModels = () => (on ? (this.plugin.magpieModels || []) : (this._llmModels || []));
      const refresh = () => on
        ? this.plugin.fetchMagpieModels()
        : fetchLlmModels(s).then((m) => { this._llmModels = m; return m; });
      const setting = new Setting(sec(id)).setName(name).setDesc(desc);
      const select = setting.controlEl.createEl("select", { cls: "dropdown vns-model-select" });
      const current = s[key] || "";
      const populate = (models) => {
        select.empty();
        const list = Array.from(new Set((models || []).filter((m) => m && typeof m === "string")));
        // 还没拉到列表时给几个确定的兜底，别让用户面对一个空下拉
        if (!list.length && !on) {
          for (const m of ["deepseek-chat", "deepseek-reasoner"]) if (!list.includes(m)) list.push(m);
        }
        if (current && !list.includes(current)) list.unshift(current);
        select.createEl("option", { value: "", text: "（默认 / 不指定）" });
        if (!list.length) select.createEl("option", { value: "", text: "（点「刷新」拉取模型列表）" });
        for (const m of list) {
          const opt = select.createEl("option", { value: m, text: m });
          if (m === current) opt.selected = true;
        }
      };
      populate(getModels());
      select.addEventListener("change", async () => {
        s[key] = select.value || "";
        await this.plugin.saveSettings();
      });
      setting.addButton((b) => b.setButtonText("刷新").onClick(async () => {
        b.setDisabled(true);
        b.setButtonText("拉取中…");
        try {
          const models = await refresh();
          populate(models);
          new Notice(`拉到 ${models.length} 个模型`);
        } catch (e) { new Notice(`拉取失败：${(e && e.message) || e}`, 8000); }
        finally { b.setDisabled(false); b.setButtonText("刷新"); }
      }));
      return setting;
    };

    // ---------- ① 笔记：存放位置 + 生成方式 ----------
    sub("note", "存放位置", "");
    const noteGroup = mount;
    // 收件箱目录行加折叠箭头：所有「笔记存哪儿」的目录都收进展开区。
    // 展开区必须与该行同级、紧跟其后：放进行内会被 .setting-item 的 flex 拉到行的右侧。
    // 收件箱目录行只留标题 + 「更多目录」开关（用户要求去掉行内的输入框；inboxFolder 仍按默认 Clippings 生效）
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
    inboxFold.style.display = "none";
    // 展开开关：span + role=button + tabIndex（与收藏墙标题同一套写法），Tab 能到、Enter/空格能触发、
    // 展开状态同步给读屏；行内唯一的控件就是它，展开区各行输入框右缘与它对齐
    const setInboxOpen = (open) => {
      inboxFold.classList.toggle("is-open", open);
      inboxFold.style.display = open ? "" : "none";
      inboxRow.toggleClass("is-open", open);
      inboxBtn.setAttribute("aria-expanded", open ? "true" : "false");
      inboxBtn.setAttribute("aria-label", open ? "收起更多目录" : "展开更多目录");
    };
    const inboxCtl = inboxSetting.controlEl;
    // 与「B站登录情况」的「更多设置」开关同一套样式（vns-env-fold-btn 基础类，无专属覆盖）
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
    inboxBtn.createSpan({ cls: "vns-inbox-fold-label", text: "更多目录" });
    const inboxCount = inboxBtn.createSpan({ cls: "vns-inbox-fold-count" });
    if (typeof inboxCtl.insertBefore === "function" && inboxCtl.firstChild) inboxCtl.insertBefore(inboxBtn, inboxCtl.firstChild);
    mount = inboxFold;   // 后续目录项挂进折叠区
    text("note", "Canvas 目录", "canvasFolder", "", "Canvas");
    text("note", "OCR 目录", "ocrFolder", "", "Clippings/OCR");
    text("note", "拆书目录", "bookFolder", "", "Books");
    text("note", "剪藏标签", "clipperTags", "", "clippings");
    // 收藏夹笔记的去向（原来散在「收藏夹」分区与「B站与抖音」窗口里）：也是笔记存哪儿，统一收到这里。
    // 这几条不用 text()：各自的清空兜底与缓存索引重读要原样保留
    new Setting(sec("note")).setName("收藏笔记目录")
      .setDesc("留空 = 库根目录，收藏夹分类名直接作为一级目录；「默认收藏夹/未分类」统一进收件夹目录（默认 Clippings）")
      .addText((t) => t.setPlaceholder("（留空 = 库根目录）").setValue(s.favFolder || "")
        .onChange(async (v) => { s.favFolder = v.trim(); await this.plugin.saveSettings(); }));
    new Setting(sec("note")).setName("B站收藏笔记目录")
      .setDesc("留空 = 跟随上面的收藏笔记目录")
      .addText((t) => t.setPlaceholder("（留空 = 跟随收藏笔记目录）").setValue(String(s.biliFavFolder || ""))
        .onChange(async (v) => { s.biliFavFolder = v.trim(); await this.plugin.saveSettings(); }));
    new Setting(sec("note")).setName("链接即笔记")
      .setDesc("正文里只有一条抖音链接时，打开这篇笔记就自动补成完整笔记（要点 + 逐字稿 + 内嵌播放器）")
      .addToggle((t) => t.setValue(s.linkAutoFill !== false).onChange(async (v) => { s.linkAutoFill = v; await this.plugin.saveSettings(); }));
    // 「附件目录」已移除：封面走缓存目录（.vns/covers），生成笔记不再落附件
    new Setting(sec("note")).setName("缓存目录")
      .setDesc("收藏夹封面缓存放在这里；改了目录会重读索引")
      .addText((t) => t.setPlaceholder(".vns").setValue(s.favCacheDir || ".vns")
        .onChange(async (v) => {
          s.favCacheDir = (v || "").trim() || ".vns";
          this.plugin._coverIndex = null;   // 目录变了，索引要重读
          await this.plugin.saveSettings();
          this.plugin.loadCoverIndex().catch(() => {});
        }));
    // 习惯分析笔记也是一条笔记：路径一并收到这里（原来在「支持与反馈 → 使用习惯统计」）
    text("note", "习惯笔记路径", "habitNote", "「AI 分析使用习惯」生成的笔记写到哪里", "_meta/使用习惯.md");
    // 开关上的计数：展开区里实际有几行
    try {
      const n = inboxFold.querySelectorAll(".setting-item").length;
      if (n) inboxCount.setText(String(n));
    } catch (e) { /* ignore */ }
    mount = noteGroup;   // 目录项挂完，回到大卡继续后面的组

    sub("note", "生成方式", "");
    toggle("note", "生成笔记时自动摘要", "autoSummarize", "");
    selectSetting("note", "生成方式", "noteMode",
      "自动判断：探音轨、找平台字幕、必要时本地转录，没人声才读画面。也可强制一种",
      [["auto", "自动判断（推荐）"], ["transcript", "总是转录（平台字幕 / 本地 Whisper）"], ["visual", "总是读画面（视觉模型）"]]);
    // 模型只在「深度笔记」开启时才有意义，关掉就收起这两行
    let noteModelRow = null, fallbackRow = null;
    const syncNoteModels = () => {
      if (noteModelRow) hideWhen(noteModelRow, () => !!s.deepNotes);
      if (fallbackRow) hideWhen(fallbackRow, () => !!s.deepNotes);
    };
    toggle("note", "深度笔记", "deepNotes", "", syncNoteModels);
    selectSetting("note", "笔记长度", "noteLen",
      "只改输出上限，默认「标准」就是以前的行为（6000 token）；「简短」约 800 字，省钱也够用",
      [["short", "简短（约 800 字）"], ["standard", "标准（默认）"], ["deep", "深度（更多细节）"]]);
    new Setting(sec("note")).setName("笔记温度")
      .setDesc("默认 0.25 就是以前的行为。调高更发散、更口语；调低更贴材料、更保守（0–1，步长 0.05）")
      .addSlider((sl) => {
        sl.setLimits(0, 1, 0.05)
          .setValue(Number.isFinite(Number(s.noteTemp)) ? Number(s.noteTemp) : 0.25)
          .setDynamicTooltip()
          .onChange(async (v) => { s.noteTemp = Math.round(v * 100) / 100; await this.plugin.saveSettings(); });
      });
    new Setting(sec("note")).setName("材料预算（字符）")
      .setDesc("材料超过这个长度时：开头 30%、结尾 30% 全保留，中间均匀抽样，并插入「已省略」标记。默认 26000；0 或留空 = 用默认")
      .addText((t) => {
        t.setPlaceholder("26000")
          .setValue(String(s.materialBudget || ""))
          .onChange(async (v) => {
            const n = Number(String(v).trim());
            s.materialBudget = Number.isFinite(n) && n > 0 ? Math.max(4000, Math.min(200000, Math.round(n))) : 26000;
            await this.plugin.saveSettings();
          });
      });
    noteModelRow = modelSetting("note", "深度笔记模型", "noteModel", "");
    sub("note", "模型备选", "备用模型 / 省钱模型，不调就不用展开", { fold: true });
    fallbackRow = modelSetting("note", "备用模型", "fallbackModel", "");
    const cheapRow = modelSetting("note", "省钱模型（分段提炼用）", "cheapModel", "分段提炼是最简单的活，可以换个便宜模型；留空 = 和深度笔记同一个");
    syncNoteModels();
    sub("note", "其他选项", "Canvas / 剪藏 / 翻译，不常用就不展开", { fold: true });
    toggle("note", "生成笔记时自动画 Canvas", "autoCanvas", "");
    toggle("note", "兼容 Web Clipper 剪藏", "clipperCompat", "");

    let translateRow = null;
    const syncTranslate = () => { if (translateRow) hideWhen(translateRow, () => !!s.autoTranslate); };
    toggle("note", "自动翻译为中文", "autoTranslate", "", syncTranslate);
    translateRow = selectSetting("note", "翻译目标语言", "translateTo", "",
      WHISPER_LANGS.filter(([v]) => v));
    syncTranslate();

    sub("note", "笔记内容", "");
    toggle("note", "笔记正文附完整逐字稿", "noteBodyTranscript", "");

    // 两个 10 行提示词模板：低频，收进折叠区，别挡在常用项前面
    sub("note", "自定义提示词模板", "留空或改坏都回落到内置模板", { fold: true });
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

    // ---------- ② 播放与阅读：播放器行为 + 视频源与登录 + PDF/阅读器 ----------
    sub("play", "播放器行为", "");
    toggle("play", "打开笔记时自动打开播放器", "autoOpenPlayerOnNote", "");

    // ---------- 平台：顶层只留两条登录情况，其余平台选项收进各自条目正下方的展开区（默认收起） ----------
    // 原独立小窗口（VnsHubModal）里的内容整体迁到这里；改了登录态后整页重画，顶层概要才会跟着更新
    sub("play", "平台登录", "");
    const playGroup = mount;
    const repaintRow = (st, cond) => {
      const el = st.settingEl || st.controlEl;
      const paint = () => { try { el.toggleClass("is-off", !cond()); } catch (e) { /* ignore */ } };
      paint();
      return paint;
    };
    // 展开状态要跨重画保留：改一个开关会 this.display()，不能让用户刚展开的区又收回去
    const platformOpen = this._platformOpen || (this._platformOpen = { bili: false, douyin: false });
    const rememberOpen = (key) => (open) => { platformOpen[key] = open; };
    const openIfRemembered = (h, key) => { if (platformOpen[key]) h.setOpen(true); };
    const afterLogin = () => { try { this.display(); } catch (e) { /* ignore */ } };

    /** 条目行：只显示登录状态概要，右侧是「更多设置 ⌄ N」展开开关 */
    const platformEntry = (name, descText, foldLabel, openKey) => {
      const st = new Setting(sec("play")).setName(name).setDesc(descText);
      const row = rowEl(st);
      const h = this.mountPlatformFold(row, playGroup, "play", st.controlEl, foldLabel, rememberOpen(openKey));
      return { st, row, fold: h.fold, setOpen: h.setOpen, count: h.count };
    };
    const countFold = (h) => {
      try { const n = h.fold.querySelectorAll(".setting-item").length; if (n) h.count.setText(String(n)); } catch (e) { /* ignore */ }
    };

    // ────────────────── B站登录情况 ──────────────────
    const biliH = platformEntry("B站登录情况", this.biliLoginSummary(), "更多设置", "bili");
    const bili = biliH.fold;
    new Setting(bili).setName("B站账号")
      .setDesc("")
      .addButton((b) => b.setButtonText(this.plugin.hasBiliLogin() ? "重新登录" : "扫码登录").setCta().onClick(() => {
        new BiliLoginModal(this.app, this.plugin, async () => afterLogin()).open();
      }));
    new Setting(bili).setName("B站播放")
      .setDesc("用登录的账号试取一次播放直链；失败会说原因")
      .addButton((b) => b.setButtonText("测试直链").onClick(async () => {
        b.setDisabled(true);
        try {
          new Notice(await this.plugin.diagnoseBiliStream(), 15000);
        } catch (e) { new Notice(`诊断失败：${e.message}`, 15000); }
        finally { b.setDisabled(false); }
      }));
    new Setting(bili).setName("B站使用原生播放器")
      .setDesc("关掉则用插件自己的播放器接管画面")
      .addToggle((t) => t.setValue(!!s.biliNative).onChange(async (v) => {
        s.biliNative = v;
        await this.plugin.saveSettings();
      }));
    new Setting(bili).setName("B站收藏夹")
      .setDesc("把收藏的视频批量生成笔记；读不到内容就刷新登录态")
      .addButton((b) => b.setButtonText("打开").setCta().onClick(() => this.plugin.openBiliFav()))
      .addButton((b) => b.setButtonText("刷新登录态").onClick(async () => {
        b.setDisabled(true);
        try {
          const u = await this.plugin.refreshBiliUser();
          this.plugin._biliFolders = null;
          this.plugin._biliFoldersAt = 0;
          new Notice(u ? `B站 登录态正常${u.uname ? "：" + u.uname : ""}` : "没读到 B站 登录态，请重新扫码登录", 8000);
          afterLogin();
        } catch (e) {
          new Notice(`读取失败：${(e && e.message) || e}`, 8000);
        } finally { b.setDisabled(false); }
      }));
    // 「B站收藏笔记目录」在「笔记 → 收件箱目录」展开区（与其它笔记目录放一起），这里不重复
    countFold(biliH);

    // ────────────────── 抖音登录情况 ──────────────────
    const dyH = platformEntry("抖音登录情况", this.douyinLoginSummary(), "更多设置", "douyin");
    const dy = dyH.fold;
    new Setting(dy).setName("抖音 Cookie")
      .setDesc("重新抓取会开一个窗口，登录后自动收 Cookie；过期或换号后重新抓取")
      .addButton((b) => b.setButtonText("重新抓取").setCta().onClick(async () => {
        b.setDisabled(true);
        try {
          const r = await this.plugin.probeDouyinCookies();
          new Notice(r && r.cookie ? `已抓取抖音 Cookie：${this.plugin.douyinCookieInfo()}` : "没抓到 Cookie，试试在窗口里登录一次", 8000);
          afterLogin();
        } catch (e) {
          new Notice(`抓取失败：${e.message}`, 8000);
        } finally { b.setDisabled(false); }
      }))
      .addButton((b) => b.setButtonText("清空").onClick(async () => {
        s.douyinCookieHeader = "";
        s.douyinCookieAt = 0;
        await this.plugin.saveSettings();
        afterLogin();
      }));
    let lightRow = null;
    const syncLight = () => { if (lightRow) repaintRow(lightRow, () => (s.favMode || "light") === "light"); };
    new Setting(dy).setName("同步模式")
      .setDesc("轻量 = 文案 + 封面 + 链接；重量 = 再下载视频并本地转录（更慢、占空间）")
      .addDropdown((d) => d
        .addOption("light", "轻量：文案 + 封面")
        .addOption("heavy", "重量：下载视频 + 转录")
        .setValue(s.favMode || "light")
        .onChange(async (v) => { s.favMode = v; await this.plugin.saveSettings(); syncLight(); }));
    lightRow = new Setting(dy).setName("轻量模式也转录（生成时间戳）")
      .setDesc("抖音没有字幕轨，时间戳只能靠本地转录：开启后轻量同步也会跑一次 Whisper（只下音频不下载视频）")
      .addToggle((t) => t.setValue(!!s.favLightTranscribe).onChange(async (v) => {
        s.favLightTranscribe = v;
        await this.plugin.saveSettings();
      }));
    syncLight();
    new Setting(dy).setName("转录不到人声时改读画面")
      .setDesc("只影响单条生成：转录没拿到东西且配了视觉模型时，自动改走画面笔记。批量生成不走这条（会明显变慢）")
      .addToggle((t) => t.setValue(!!s.favSmartRoute).onChange(async (v) => {
        s.favSmartRoute = v;
        await this.plugin.saveSettings();
      }));
    new Setting(dy).setName("每次同步条数")
      .setDesc("一次拉多少条；太多容易触发限流")
      .addText((t) => t.setValue(String(s.favLimit || 20))
        .onChange(async (v) => {
          s.favLimit = Math.max(1, Math.min(200, parseInt(v, 10) || 20));
          await this.plugin.saveSettings();
        }));
    new Setting(dy).setName("翻页间隔（秒）")
      .setDesc("太快容易被限流，太慢同步一页要等半天")
      .addText((t) => t.setValue(String(s.favPageDelayMin || 6))
        .onChange(async (v) => { s.favPageDelayMin = Math.max(1, parseInt(v, 10) || 6); await this.plugin.saveSettings(); }))
      .addText((t) => t.setValue(String(s.favPageDelayMax || 12))
        .onChange(async (v) => { s.favPageDelayMax = Math.max(1, parseInt(v, 10) || 12); await this.plugin.saveSettings(); }));
    let everyRow = null;
    const syncEvery = () => { if (everyRow) repaintRow(everyRow, () => !!s.favAutoSync); };
    new Setting(dy).setName("启动时自动同步")
      .setDesc("打开 Obsidian 后自动跑一次最近收藏同步")
      .addToggle((t) => t.setValue(!!s.favAutoSync).onChange(async (v) => {
        s.favAutoSync = v;
        await this.plugin.saveSettings();
        syncEvery();
      }));
    everyRow = new Setting(dy).setName("定时同步间隔（分钟）")
      .setDesc("0 = 只在启动时同步一次")
      .addText((t) => t.setValue(String(s.favEveryMin || 0))
        .onChange(async (v) => {
          s.favEveryMin = Math.max(0, Math.min(1440, parseInt(v, 10) || 0));
          await this.plugin.saveSettings();
        }));
    syncEvery();
    new Setting(dy).setName("立即同步")
      .setDesc("打开收藏同步窗口，按当前设置拉一次收藏")
      .addButton((b) => b.setButtonText("同步收藏").setCta().onClick(() => this.plugin.openFavSync()));
    // 收藏夹加速是收藏墙/收藏夹（抖音）的加速项，随收藏同步设置放在一起
    // 合并开关：一个开关同时控制「封面缓存」与「后台预取」
    new Setting(dy).setName("收藏夹加速（缓存 + 预取）")
      .setDesc("封面缓存到本地：卡片封面下载一份到缓存目录，下次打开图片秒出、不占抖音 CDN 带宽（每张约 30–150KB，最多留 600 张）；后台预取：打开收藏窗口后把最近用过的几个收藏夹第 1 页先拉进缓存，点开分类卡片秒出。关闭则两者都停，完全现读")
      .addToggle((t) => t.setValue(s.favCoverCache !== false && s.favPrefetch !== false)
        .onChange(async (v) => {
          s.favCoverCache = v;
          s.favPrefetch = v;
          await this.plugin.saveSettings();
        }));
    countFold(dyH);
    openIfRemembered(biliH, "bili");
    openIfRemembered(dyH, "douyin");
    // 外部跳转（体检「B站登录」、B站收藏夹窗口的登录按钮）进来时把 B站条目展开
    if (this._jumpOpenBili) { platformOpen.bili = true; biliH.setOpen(true); }


    toggle("play", "普通网页用内嵌浏览器打开", "webviewPages", "");

    // ---------- ④ 网盘链接（百度网盘） ----------
    // 用法与开关合在一行小字里：用户只想知道「贴链接就行」
    toggle("play", "网盘视频用插件播放器直连", "netdiskNative",
      "贴网盘分享链接（含提取码）即可：自己的分享直接在这里完整播放（倍速、拖动、时间戳、转写都可用），别人的分享改用内嵌浏览器（未登录 90 秒试看）。"
      + "也可以贴网盘在线播放时地址栏的链接，存进笔记 source；关闭则一律用内嵌浏览器里的百度播放器。");

    // ---------- ②-b PDF 与阅读器（原「阅读器」分区，仅 6 项，并入播放） ----------
    sub("play", "PDF 与阅读器", "这两项配一次就不用再动", { fold: true });    new Setting(sec("play")).setName("PDF 打开方式")
      .setDesc("")
      .addDropdown((d) => d
        .addOption("embedded", "内置阅读器（推荐）")
        .addOption("copy", "复制到库内用 Obsidian 打开")
        .setValue(s.pdfEmbedded === false ? "copy" : "embedded")
        .onChange(async (v) => {
          s.pdfEmbedded = v === "embedded";
          s.pdfEmbeddedMigrated = true;   // 用户手动选过，不再自动迁移
          await this.plugin.saveSettings();
        }));
    new Setting(sec("play")).setName("PDF 色彩")
      .setDesc("")
      .addDropdown((d) => d
        .addOption("auto", "标准（景随文件 ICC）")
        .addOption("noicc", "高对比（关闭 ICC）")
        .setValue(s.pdfColor === "noicc" ? "noicc" : "auto")
        .onChange(async (v) => {
          s.pdfColor = v === "noicc" ? "noicc" : "auto";
          await this.plugin.saveSettings();
        }));
    sub("play", "阅读器", "字号 / 宽度 / 网页阅读模式", { fold: true });
    text("play", "阅读器正文字号", "readerFontSize", "", "15");
    text("play", "阅读器正文宽度", "readerWidth", "", "760");
    new Setting(sec("play")).setName("网页阅读视图")
      .setDesc("")
      .addDropdown((d) => d
        .addOption("body", "只显示正文（推荐）")
        .addOption("page", "原网页")
        .setValue(s.readerMode === "page" ? "page" : "body")
        .onChange(async (v) => { s.readerMode = v === "page" ? "page" : "body"; await this.plugin.saveSettings(); }));

    // ---------- ③ 转录与环境 ----------
    // 体检面板是排障用的：默认收起，页面短一截；首次安装 / 转录报错时点开即可
    const asrGroup = sub("asr", "环境体检与安装", "首次使用、或转录/下载报错时点开", { fold: true });
    // 体检面板内联回设置页：每行体检项可折叠展开，展开就地构建相关设置项
    const foldContent = {
      // yt-dlp 行：路径 + 优先字幕语言
      ytdlp: (fold) => {
        new Setting(fold).setName("yt-dlp 路径")
          .setDesc("用于抓取 B站 / YouTube 字幕；留空则不做转录")
          .addText((t) => t.setPlaceholder("yt-dlp").setValue(s.ytDlpPath || "")
            .onChange(async (v) => { s.ytDlpPath = v.trim(); await this.plugin.saveSettings(); }));
        new Setting(fold).setName("优先字幕语言")
          .setDesc("逗号分隔，按顺序尝试")
          .addText((t) => t.setPlaceholder("zh-Hans,zh-CN,zh,en").setValue(s.subsLangs || "")
            .onChange(async (v) => { s.subsLangs = v.trim(); await this.plugin.saveSettings(); }));
      },
      // faster-whisper 行：转录开关 + 转录语言 + 设备 + 热词
      "faster-whisper": (fold) => {
        new Setting(fold).setName("没有字幕时用本地 Whisper 转录")
          .setDesc("调用插件内置的 asr_bridge.py，需要本机已装 Python + faster-whisper")
          .addToggle((t) => t.setValue(s.asrEnabled !== false)
            .onChange(async (v) => { s.asrEnabled = v; await this.plugin.saveSettings(); }));
        new Setting(fold).setName("转录语言")
          .setDesc("留空自动检测；指定 zh / en 更快更稳")
          .addDropdown((d) => { for (const [v, l] of WHISPER_LANGS) d.addOption(v, l); d.setValue(String(s.asrLanguage || "")); d.onChange(async (v) => { s.asrLanguage = v; await this.plugin.saveSettings(); }); });
        new Setting(fold).setName("Whisper 设备")
          .setDesc("有 NVIDIA 显卡选 GPU（需装 CUDA 运行库）；出问题就切回 CPU")
          .addDropdown((d) => { for (const [v, l] of WHISPER_DEVICES) d.addOption(v, l); d.setValue(String(s.asrDevice || "auto")); d.onChange(async (v) => { s.asrDevice = v; await this.plugin.saveSettings(); }); });
        new Setting(fold).setName("语音识别热词／术语表")
          .setDesc("用顿号隔开，作为 initial_prompt 提高专有名词准确率")
          .addTextArea((t) => { t.inputEl.rows = 2; t.inputEl.addClass("vns-prompt-area"); t.setValue(String(s.asrGlossary || "").replace(/\s*\n+\s*/g, "、")); t.onChange(async (v) => { s.asrGlossary = v; await this.plugin.saveSettings(); }); });
        new Setting(fold).setName("转录后按术语表纠错")
          .setDesc("本地替换差一两个字的写法（如 Cluade→Claude），不花 token；术语表为空时跳过")
          .addToggle((t) => t.setValue(s.termFix !== false).onChange(async (v) => { s.termFix = v; await this.plugin.saveSettings(); }));
      },
      // Python 行：解释器路径
      python: (fold) => {
        new Setting(fold).setName("Python 路径")
          .setDesc("运行 asr_bridge.py 的 Python 解释器")
          .addText((t) => t.setPlaceholder("python").setValue(s.pythonPath || "")
            .onChange(async (v) => { s.pythonPath = v.trim(); await this.plugin.saveSettings(); }));
      },
      // Whisper 模型行：模型选择 + 存放目录
      model: (fold) => {
        new Setting(fold).setName("Whisper 模型")
          .setDesc("越大越准也越慢；中文长视频推荐 small / medium，有 GPU 再上 large-v3")
          .addDropdown((d) => { for (const [v, l] of WHISPER_MODELS) d.addOption(v, l); d.setValue(String(s.asrModel || "small")); d.onChange(async (v) => { s.asrModel = v; await this.plugin.saveSettings(); }); });
        new Setting(fold).setName("模型存放目录")
          .setDesc("留空 = 用户目录下 .vns/models；手动放好权重后转录直接用")
          .addText((t) => t.setPlaceholder("").setValue(s.modelDir || "")
            .onChange(async (v) => { s.modelDir = v.trim(); await this.plugin.saveSettings(); }));
      },
      // PDF 行：引擎包地址
      pdfjs: (fold) => {
        new Setting(fold).setName("PDF 引擎包地址")
          .setDesc("留空时依次找：插件目录里的 pdfjs.pack → 这个地址 → npm 镜像")
          .addText((t) => t
            .setValue(s.pdfPackUrl || ("https://registry.npmmirror.com/" + PDFJS_NPM_TARBALL))
            .onChange(async (v) => { s.pdfPackUrl = v.trim(); await this.plugin.saveSettings(); }))
          .addButton((b) => b.setButtonText("现在下载").onClick(async () => {
            b.setDisabled(true);
            try {
              await this.plugin.ensurePdfjsFiles();
              new Notice("PDF 引擎已就绪", 4000);
            } catch (e) {
              new Notice(`PDF 引擎获取失败：${(e && e.message) || e}`, 12000);
            } finally { b.setDisabled(false); }
          }));
      },
      // 模型路由行：magpie 地址
      llm: (fold) => {
        new Setting(fold).setName("magpie 地址")
          .setDesc("本机 magpie 网关的 OpenAI 兼容入口")
          .addText((t) => t.setValue(s.magpieBaseUrl || "http://127.0.0.1:3425/v1")
            .onChange(async (v) => { s.magpieBaseUrl = v.trim(); await this.plugin.saveSettings(); }));
      },
    };
    renderEnvPanel(this.plugin, asrGroup, foldContent);
    sub("asr", "转录后校对", "");
    let proofModelRow = null;
    const syncProof = () => { if (proofModelRow) hideWhen(proofModelRow, () => !!s.asrProofread); };
    toggle("asr", "转录后用模型校对错别字", "asrProofread", "", syncProof);
    sub("asr", "校对细节", "校对范围、常驻进程，默认只校对拿不准的段落", { fold: true });
    toggle("asr", "校对全部段落", "asrProofreadAll",
      "默认只校对转录时拿不准的段（省 token）；打开后每一段都送模型校对");
    toggle("asr", "常驻转录进程（第二次起更快）", "asrWorker",
      "让 Whisper 模型留在内存里，之后每次生成少等 10–35 秒；代价是占 2–3 GB 显存，空闲 10 分钟自动退出");
    proofModelRow = modelSetting("asr", "校对用的模型", "asrProofreadModel", "");
    syncProof();
    text("asr", "自动转录时长上限（分钟）", "favAsrMaxMin",
      "超过时长的视频不做自动转录（本地转录较慢）；GPU + large-v3 可放宽到 120", "30");
    sub("asr", "本地字幕 OCR", "不花 token 的抄字幕方式；装不上会自动退回视觉模型");
    toggle("asr", "字幕转写优先用本地 OCR", "localOcr",
      "本地读画面里的字幕文字，0 token、不联网；关掉则一律用视觉模型");
    new Setting(sec("asr")).setName("本地 OCR 环境")
      .setDesc("检测/安装 rapidocr-onnxruntime（约 60–80 MB，装在本机 Python 里）")
      .addButton((b) => b.setButtonText("检测").onClick(async () => {
        b.setDisabled(true);
        try {
          this.plugin._localOcrOk = undefined;
          const ok = await this.plugin.localOcrReady();
          new Notice(ok ? "本地 OCR 可用：字幕转写不会再花 token" : "本地 OCR 不可用：点旁边的「安装」，或继续用视觉模型", 10000);
        } finally { b.setDisabled(false); }
      }))
      .addButton((b) => b.setButtonText("安装").setCta().onClick(async () => {
        b.setDisabled(true);
        const n = new Notice("正在安装 rapidocr-onnxruntime…（约 1 分钟）", 0);
        try {
          await this.plugin.installOcrDeps();
          this.plugin._localOcrOk = undefined;
          const ok = await this.plugin.localOcrReady();
          new Notice(ok ? "装好了：字幕转写改用本地 OCR，不花 token" : "装完了但导入失败，看控制台日志", 10000);
        } catch (e) {
          new Notice(`安装失败：${(e && e.message) || e}`, 12000);
        } finally { try { n.hide(); } catch (e) { /* ignore */ } b.setDisabled(false); }
      }));
    new Setting(sec("asr")).setName("测试本地转录").setDesc("检查 Python、faster-whisper 与 asr_bridge.py 是否就位")
      .addButton((b) => b.setButtonText("运行测试").onClick(async () => {
        b.setDisabled(true);
        try { new Notice(await this.plugin.testBridge(), 12000); } finally { b.setDisabled(false); }
      }));
    // ---------- ③-b 额外文件：模型 / 依赖 / yt-dlp / PDF 引擎都收进「下载中心」小窗口 ----------
    // 设置页不再平铺下载按钮，也不再一进页面就起子进程做体检；点「管理」才探测。
    new Setting(sec("asr")).setName("首次使用引导")
      .setDesc("重新看一遍「装好了」引导和必装项清单")
      .addButton((b) => b.setButtonText("打开引导").onClick(() => new VnsWelcomeModal(this.app, this.plugin).open()));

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
      sub("api", "连接细节", "网关地址 / 直连服务密钥都在这里，配一次就不用再动", { fold: true });
      text("api", "magpie 地址", "magpieBaseUrl", "",
        "http://127.0.0.1:3425/v1");
      sub("api", "", "");   // 回到卡片：模型与「测试连接」留在明面上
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
        new Notice(`当前 magpie 模型已不在网关里，已改为 ${alt}`, 6000);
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
          new Notice(`拉到 ${models.length} 个模型`);
        } catch (e) { new Notice(`拉取失败：${e.message}`, 8000); }
        finally { b.setDisabled(false); b.setButtonText("刷新"); }
      }));
    } else {
      sub("api", "直连模型服务（OpenAI 兼容）", "不用 magpie、直接填 base_url / key 时才需要", { fold: true });
      text("api", "Base URL", "llmBaseUrl", "", "https://api.deepseek.com/v1");
      secretSetting("api", "API Key", "llmApiKey", "");
      modelSetting("api", "对话模型", "llmModel", "");
      modelSetting("api", "视觉模型", "visionModel", "");
    }
    // 一个「测试连接」：按当前路由（magpie / 直连）发一条最短消息，不再分两条各测一遍
    new Setting(sec("api")).setName("测试连接").setDesc("按当前选择的路由发一条最短消息，确认能用")
      .addButton((b) => b.setButtonText("测试").setCta().onClick(async () => {
        b.setDisabled(true);
        const which = s.magpieEnabled ? "magpie" : "模型";
        try {
          const reply = await chat(this.plugin.settings, [{ role: "user", content: "只回复两个字：通了" }], { maxTokens: 16 });
          new Notice(`${which} 可用 → ${reply}`, 8000);
        } catch (e) { new Notice(`${which} 不可用：${(e && e.message) || e}`, 12000); }
        finally { b.setDisabled(false); }
      }));

    // ⑩ token 账本：每次模型调用都记在这里，按功能分组，一眼看出钱花在哪
    sub("api", "token 用量", "每次模型调用的输入 / 缓存命中 / 输出 token，按功能分组（只统计，不估算金额）", { fold: true });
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
    const fbCopy = fbActions.createEl("button", { cls: "mod-cta", text: "复制邮箱" });
    fbCopy.onclick = async () => {
      const ok = await copyTextToClipboard(FEEDBACK_MAIL);
      new Notice(ok ? `邮箱已复制：${FEEDBACK_MAIL}` : `复制失败，邮箱是 ${FEEDBACK_MAIL}`, 6000);
    };
    const fbWrite = fbActions.createEl("button", { text: "写邮件" });
    fbWrite.onclick = () => {
      try {
        window.open(`mailto:${FEEDBACK_MAIL}?subject=${encodeURIComponent("Video Note Studio 反馈")}`);
      } catch (e) {
        new Notice(`系统没有默认邮件客户端，邮箱：${FEEDBACK_MAIL}`, 8000);
      }
    };
    const fbHabit = fbActions.createEl("button", { text: "写邮件（附使用习惯分析）" });
    fbHabit.onclick = async () => {
      fbHabit.disabled = true;
      try {
        await this.plugin.sendFeedbackWithHabits(FEEDBACK_MAIL);
      } catch (e) {
        new Notice(`生成失败：${(e && e.message) || e}`, 9000);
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
      const douyin = this.plugin.douyinCookieHeader() ? "有 Cookie" : "无 Cookie";
      const lines = [
        `Video Note Studio ${ver}`,
        `Obsidian ${(typeof window !== "undefined" && window.app && window.app.version) || (this.app && this.app.appVersion) || "?"}`,
        `平台 ${navigator.platform || "?"} / Electron ${(navigator.userAgent.match(/Electron\/[\d.]+/) || ["?"])[0]}`,
        `B站登录：${bili}`,
        `抖音 Cookie：${douyin}`,
        `内置 PDF 阅读器：${this.plugin.settings.pdfEmbedded === false ? "关闭" : "开启"}`,
        `转录：${this.plugin.settings.asrEnabled ? "开启" : "关闭"}（模型 ${this.plugin.settings.asrModel || "small"}，设备 ${this.plugin.settings.asrDevice || "auto"}）`,
        `模型：${this.plugin.settings.magpieEnabled ? "magpie 路由" : (this.plugin.settings.llmModel || "未配置")}`,
        `收藏笔记目录：${this.plugin.settings.favFolder || "（库根目录）"}${this.plugin.settings.biliFavFolder ? ` / B站：${this.plugin.settings.biliFavFolder}` : ""}`,
      ];
      const ok = await copyTextToClipboard(lines.join("\n"));
      new Notice(ok ? "诊断信息已复制，粘进邮件里就行" : "复制失败", 6000);
    };
    // 使用习惯统计：原来塞在「笔记与目录」分区，和目录/播放器混在一起，挪到这里
    sub("help", "使用习惯统计", "习惯笔记存到哪里在「笔记 → 收件箱目录」的展开区里设置", { fold: true });
    toggle("help", "记录使用习惯", "habitEnabled", "");
    const habitModel = s.magpieEnabled
      ? `${s.magpieModel || "auto/deepseek-v4.1-flash"}（magpie 路由）`
      : (s.llmModel || "deepseek-chat");
    new Setting(helpSec).setName("AI 分析使用习惯")
      .setDesc(`分析模型：${habitModel}`)
      .addButton((b) => b.setButtonText("生成分析").setCta().onClick(async () => {
        b.setDisabled(true);
        try { await this.plugin.writeHabitNote(); } catch (e) { new Notice(`生成失败：${(e && e.message) || e}`, 9000); }
        finally { b.setDisabled(false); }
      }));
    // 诊断日志：插件里被 catch 吞掉的错误都在这里，出问题时用户能直接复制给作者
    sub("help", "诊断日志", "最近 30 条插件内部记录（含被静默忽略的错误）", { fold: true });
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
        new Notice(ok ? "诊断日志已复制" : "复制失败", 5000);
      }))
      .addButton((b) => b.setButtonText("清空").onClick(() => { vnsLog.clear(); paintLog(); }));

    // 清空使用习惯：一步误点数据就没了，改成两步——点一下先进确认状态，3 秒不点自动恢复原样
    let habitArmedAt = 0;
    new Setting(helpSec).setName("清空使用习惯").setDesc("清空后「AI 分析使用习惯」要重新积累数据")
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
        new Notice("使用习惯已清空");
      }));

    // 页面内重画：把滚动位置写回去（外部跳转 / 首次打开走上面的 scrollToSection）
    this._rendered = true;
    this._jump = false;
    this._jumpOpenBili = false;
    if (keepScroll) this.restoreScroll(keepScroll);
  }

}

class DouyinFavSyncModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.stopped = false;
    this.wv = null;
  }

  onOpen() {
    this.titleEl.setText("同步抖音收藏");
    const wrap = this.contentEl.createDiv({ cls: "vns-fav-wrap" });
    this.statusEl = wrap.createDiv({ cls: "vns-fav-status", text: "正在打开抖音收藏页…", attr: { role: "status", "aria-live": "polite" } });
    this.hintEl = wrap.createDiv({ cls: "vns-fav-hint", text: "这个窗口用来读取你的收藏：如果没登录，直接在这里登录（扫码/账号），登录状态会保留，下次不用再登。" });
    const frame = wrap.createDiv({ cls: "vns-fav-frame" });
    this.wv = document.createElement("webview");
    this.wv.setAttribute("partition", DOUYIN_PARTITION);
    this.wv.setAttribute("src", "https://www.douyin.com/user/self?showTab=favorite_collection");
    this.wv.setAttribute("webpreferences", "backgroundThrottling=false");
    this.wv.className = "vns-webview";
    frame.appendChild(this.wv);
    const actions = wrap.createDiv({ cls: "vns-fav-actions" });
    this.folderSel = actions.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.folderSel.createEl("option", { value: "", text: "全部收藏" });
    this.folderSel.onchange = () => {
      this.folderId = this.folderSel.value || "";
      const f = this.folders.find((x) => x.id === this.folderId);
      this.folderName = this.folderId ? ((f && f.name) || "收藏夹") : "";
    };
    this.foldBtn = actions.createEl("button", { text: "刷新分类" });
    this.foldBtn.onclick = () => { this.loadFolders().catch((e) => this.log(`❌ 读取分类失败：${e.message}`)); };
    this.startBtn = actions.createEl("button", { cls: "mod-cta", text: "开始同步" });
    this.startBtn.onclick = () => { if (this.busy) return; this.startBtn.disabled = true; this.run().catch((e) => {
      this.setStatus(`同步失败：${e.message}`);
      this.log(`❌ ${e.message}`);
    }).finally(() => { this.busy = false; if (this.startBtn) this.startBtn.disabled = false; }); };
    this.stopBtn = actions.createEl("button", { text: "停止" });
    this.stopBtn.onclick = () => { this.stopped = true; this.setStatus("已停止"); };
    this.openBtn = actions.createEl("button", { text: "打开收藏文件夹" });
    this.openBtn.onclick = () => {
      const dir = this.plugin.settings.favFolder || "";
      if (dir) this.plugin.app.workspace.openLinkText(dir, "", false);
      else new Notice("收藏笔记按分类放在库根目录（设置里可指定统一父目录）", 6000);
    };
    this.logEl = wrap.createDiv({ cls: "vns-fav-log" });

    this.folderId = this.opts.folderId || "";
    this.folderName = this.opts.folderName || "";
    if (this.opts.autoStart !== false) {
      this.startBtn.disabled = true;
      this.run().catch((e) => {
        this.setStatus(`同步失败：${e.message}`);
        this.log(`❌ ${e.message}`);
      }).finally(() => { this.busy = false; if (this.startBtn) this.startBtn.disabled = false; });
    } else {
      this.setStatus("选好分类后点「开始同步」（首次需在下方窗口登录抖音）");
    }
  }

  /** 读取收藏夹分类列表（切到「收藏夹」tab 读 DOM，再切回收藏页） */
  async loadFolders() {
    if (this.busy) { this.log("⏳ 正在同步，先停止再刷新分类"); return; }
    const p = this.plugin;
    this.foldBtn.disabled = true;
    try {
      this.setStatus("正在读取收藏夹分类…");
      const ok = await p.waitFavSigner(this.wv, 45000);
      if (!ok) { this.setStatus("没连上抖音：请先在下方窗口登录"); return; }
      // 停在收藏页读：loadDouyinFolders 会自己点「收藏夹」tab。
      // （直接导航到 showSubTab 深链很容易掉进抖音「验证码中间页」，那是之前分类一直读不到的主因）
      let list = await p.loadDouyinFolders(this.wv);
      if (!list || !list.length) {
        await new Promise((r) => setTimeout(r, 4000));
        list = await p.loadDouyinFolders(this.wv);
      }
      if (!list || !list.length) {
        this.setStatus("收藏夹没读到，换一种方式再试…");
        await this.navWv(this.wv, p.douyinFolderUrl(), 4000);
        list = await p.loadDouyinFolders(this.wv);
        await this.navWv(this.wv, "https://www.douyin.com/user/self?showTab=favorite_collection", 2500);
      }
      this.folders = Array.isArray(list) ? list : [];
      this.fillFolderSel();
      const hit = this.folders.find((f) => f.id === this.folderId);
      if (hit) this.folderName = hit.name || this.folderName;
      if (this.folders.length) {
        this.setStatus(`读到 ${this.folders.length} 个分类｜选分类后点「开始同步」`);
      } else {
        try { await p.probeDouyinFolders(this.wv, "sync-modal-empty"); } catch (e) { /* ignore */ }
        this.setStatus("没读到收藏夹分类｜诊断已写入 .vns/fav-folder-probe.json");
      }
      this.log(`📂 分类：${this.folders.map((f) => `${f.name}(${f.total})`).join(" / ") || "（无）"}`);
      await this.navWv(this.wv, "https://www.douyin.com/user/self?showTab=favorite_collection", 2500);
    } finally {
      this.foldBtn.disabled = false;
    }
  }

  fillFolderSel() {
    if (!this.folderSel) return;
    const keep = this.folderSel.value;
    this.folderSel.empty();
    this.folderSel.createEl("option", { value: "", text: "全部收藏" });
    for (const f of this.folders) {
      this.folderSel.createEl("option", { value: f.id, text: `${f.name || "收藏夹"}（${f.total}）` });
    }
    this.folderSel.value = keep || "";
  }

  navWv(wv, url, waitMs) {
    if (!wv) return;
    try {
      if (typeof wv.loadURL === "function") wv.loadURL(url);
      else wv.setAttribute("src", url);
    } catch (e) {
      try { wv.setAttribute("src", url); } catch (e2) { /* ignore */ }
    }
    return new Promise((r) => setTimeout(r, waitMs || 3000));
  }

  onClose() {
    this.stopped = true;
    if (this.plugin) this.plugin._favSyncing = false;
    try { if (this.wv) this.wv.remove(); } catch (e) { /* ignore */ }
    this.wv = null;
    this.contentEl.empty();
  }

  setStatus(text) { if (this.statusEl) this.statusEl.setText(text); }

  log(text) {
    if (!this.logEl) return;
    this.logEl.createDiv({ text });
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  async run() {
    if (this.busy) return;
    this.busy = true;
    if (this.startBtn) this.startBtn.disabled = true;
    try {
      await this.runInner();
    } catch (e) {
      this.setStatus(`❌ 同步出错：${e.message}`);
      this.log(`❌ ${e.message}`);
    } finally {
      this.busy = false;
      this.plugin._favSyncing = false;
      if (this.startBtn) this.startBtn.disabled = false;
    }
  }

  async runInner() {
    const p = this.plugin;
    p._favSyncing = true;
    this.busy = true;
    const limit = Math.max(1, Math.min(200, parseInt(this.opts.limit || p.settings.favLimit, 10) || 20));
    const mode = this.opts.mode || (p.settings.favMode === "heavy" ? "heavy" : "light");
    const dmin = Math.max(1, Number(p.settings.favPageDelayMin) || 6);
    const dmax = Math.max(dmin, Number(p.settings.favPageDelayMax) || 12);

    this.setStatus("等待抖音页面就绪（首次可能需要在下方窗口登录）…");
    const ready = await p.waitFavSigner(this.wv, 60000);
    if (!ready) {
      this.setStatus("抖音页面没就绪：请在下方的窗口里登录一次，然后关闭本窗口重新点「同步抖音收藏」");
      return;
    }
    this.log("✅ 页面就绪，开始读取收藏列表");
    const index = await p.loadFavIndex();
    let cursor = 0;
    let imported = 0;
    let skipped = 0;
    let failed = 0;
    let pages = 0;
    let riskHits = 0;

    while (!this.stopped && imported < limit && pages < 40) {
      pages += 1;
      this.setStatus(`读取第 ${pages} 页…（新增 ${imported} / 跳过 ${skipped}）`);
      const need = Math.min(20, Math.max(1, limit - imported));
      const res = this.folderId
        ? await p.fetchDouyinFolderPage(this.wv, this.folderId, cursor, need)
        : await p.fetchDouyinFavPage(this.wv, cursor, need);
      if (!res || !res.ok) {
        if (res && res.blocked && riskHits < 2) {
          riskHits += 1;
          this.log(`⚠️ 被风控拦了（第 ${riskHits} 次），等 30 秒再试…`);
          await new Promise((r) => setTimeout(r, 30000));
          continue;
        }
        this.log(`❌ 第 ${pages} 页读取失败：${(res && (res.err || res.status)) || "未知错误"}`);
        if (res && res.err && /webSignUrl/.test(res.err)) {
          this.setStatus("页面还没登录或没加载完，请在上面的窗口登录后重试");
        }
        break;
      }
      const items = res.items || [];
      if (pages === 1 && res.total) this.log(`📚 ${this.folderId ? `「${this.folderName || "收藏夹"}」` : "收藏夹"}共 ${res.total} 条`);
      if (!items.length) {
        this.log("🈳 没有更多收藏了" + (pages === 1 ? "（如果确实有收藏，可能是没登录）" : ""));
        break;
      }
      for (const item of items) {
        if (this.stopped || imported >= limit) break;
        if (!item || !item.id) continue;
        if (index[item.id]) {
          const exists = p.app.vault.getAbstractFileByPath(index[item.id]);
          if (exists) { skipped += 1; continue; }
          delete index[item.id];
        }
        try {
          this.setStatus(`转换 ${imported + 1}/${limit}：${String(item.desc || item.id).replace(/\n/g, " ").slice(0, 30)}`);
          const path = await p.importFavItem(item, mode, {
            summarize: p.settings.autoSummarize,
            transcribe: mode === "heavy",
            subFolder: this.folderId ? (this.folderName || "") : "",
          });
          index[item.id] = path;
          await p.saveFavIndex(index);
          imported += 1;
          this.log(`✅ ${path}`);
        } catch (e) {
          failed += 1;
          const msg = (e && e.message) || String(e);
          this.log(`❌ ${item.id}：${msg}`);
          p.recordFavFailure({
            source: "一键同步", id: item.id, title: String(item.desc || item.id).replace(/\n/g, " ").slice(0, 60), msg,
            mode, item: vnsSnapshotFavItem(item),
          });
        }
      }
      if (!res.hasMore || !res.cursor) break;
      cursor = res.cursor;
      if (!this.stopped && imported < limit) {
        const wait = Math.round((dmin + Math.random() * (dmax - dmin)) * 1000);
        this.setStatus(`翻页前等待 ${Math.round(wait / 1000)} 秒（避免风控）…`);
        await new Promise((r) => setTimeout(r, wait));
      }
    }

    const parts = [`新增 ${imported} 篇`];
    if (skipped) parts.push(`跳过 ${skipped} 篇`);
    if (failed) parts.push(`失败 ${failed} 篇`);
    this.setStatus(`✅ 完成：${parts.join("，")}`);
    p._favSyncing = false;
    p.settings.favLastSync = Date.now();
    try { await p.saveSettings(); } catch (e) { /* ignore */ }
    if (imported) new Notice(`抖音收藏：新增 ${imported} 篇笔记`, 8000);
  }
}
