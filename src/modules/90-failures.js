/* ============================ 失败清单（任务中心） ============================
 * 批量生成、单条生成、收藏同步失败时都会记一条（带快照），存 .vns/failures.json，
 * 关掉窗口、重启 Obsidian 之后仍在。命令面板「任务 · 失败清单」随时打开，
 * 支持单条重试 / 清空 / 全部重试（串行，带进度）。
 * ========================================================================== */

const VNS_FAILS_PATH = ".vns/failures.json";
const VNS_FAILS_LIMIT = 200;

/** 只留重试需要的字段，避免把整个接口对象塞进 json */
function vnsSnapshotFavItem(item) {
  if (!item || !item.id) return null;
  const pick = (v) => (v === undefined || v === null ? "" : v);
  return {
    id: String(item.id),
    desc: pick(item.desc),
    author: pick(item.author),
    cover: pick(item.cover),
    pageUrl: pick(item.pageUrl || (`https://www.douyin.com/video/${item.id}`)),
    kind: pick(item.kind),
    // 重试需要的字段：type 决定是否转录、imgs 决定图文帖图片、play 是直链、文件夹名决定落盘目录
    type: item.type || "video",
    play: pick(item.play),
    dur: Number(item.dur) || 0,
    imgs: Array.isArray(item.imgs) ? item.imgs.slice(0, 9) : [],
    folderName: pick(item.folderName),
    collectionName: pick(item.collectionName),
    collectFolderName: pick(item.collectFolderName),
    stats: item.stats && typeof item.stats === "object" ? { digg: item.stats.digg, comment: item.stats.comment } : undefined,
  };
}

/** 失败条目的唯一键：来源 + 作品 id */
function vnsFailKey(f) { return `${f && f.source ? f.source : ""}:${f && f.id ? f.id : ""}`; }

class VnsFailureCenterModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.list = [];
    this.busy = false;
  }

  async onOpen() {
    const { contentEl } = this;
    contentEl.addClass("vns-failure-modal");
    this.list = await this.plugin.readFavFailures();
    this.render();
  }

  render() {
    const c = this.contentEl;
    c.empty();
    const head = c.createDiv({ cls: "vns-failure-head" });
    head.createEl("h3", { text: "失败清单" });
    const total = this.list.length;
    head.createEl("span", {
      cls: "vns-failure-count",
      text: total ? `${total} 条待处理` : "没有失败记录",
    });
    const btns = head.createDiv({ cls: "vns-failure-btns" });
    if (total) {
      const all = btns.createEl("button", { text: this.busy ? "处理中…" : "全部重试", cls: "mod-cta" });
      all.disabled = this.busy;
      all.onclick = () => this.retryAll();
      const clr = btns.createEl("button", { text: "清空" });
      clr.onclick = async () => {
        if (!confirm("清空全部失败记录？笔记本身不受影响。")) return;
        await this.plugin.clearFavFailures();
        this.list = [];
        this.render();
      };
    }
    const close = btns.createEl("button", { text: "关闭" });
    close.onclick = () => this.close();

    if (!total) {
      c.createEl("p", {
        cls: "vns-failure-empty",
        text: "批量生成、单条生成或同步失败时，这里会留下一条记录（附原因），重启 Obsidian 也不会丢。",
      });
      return;
    }

    const listEl = c.createDiv({ cls: "vns-failure-list" });
    for (const f of this.list) {
      const row = listEl.createDiv({ cls: "vns-failure-row" });
      const main = row.createDiv({ cls: "vns-failure-main" });
      const line1 = main.createDiv({ cls: "vns-failure-line1" });
      line1.createSpan({ cls: "vns-failure-badge", text: f.source || "任务" });
      line1.createSpan({ cls: "vns-failure-title", text: f.title || f.id || "(无标题)" });
      const when = f.at ? new Date(f.at) : null;
      line1.createSpan({
        cls: "vns-failure-time",
        text: when && !isNaN(when.getTime())
          ? when.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
          : "",
      });
      main.createDiv({ cls: "vns-failure-msg", text: f.msg || "未知原因" });

      const acts = row.createDiv({ cls: "vns-failure-acts" });
      const retry = acts.createEl("button", { text: "重试", cls: "mod-cta" });
      retry.disabled = this.busy || !f.item || !f.mode;
      retry.onclick = () => this.retryOne(f);
      const copy = acts.createEl("button", { text: "复制原因" });
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(`${f.title || f.id}\n${f.msg || ""}`); vnsNotice("已复制原因"); }
        catch (e) { vnsNotice("复制失败：" + e.message); }
      };
      const del = acts.createEl("button", { text: "移除" });
      del.onclick = async () => {
        await this.plugin.removeFavFailure(f);
        this.list = this.list.filter((x) => vnsFailKey(x) !== vnsFailKey(f));
        this.render();
      };
    }
  }

  /** 单条重试：直接用存下来的快照重新生成，成功后从清单里移除 */
  async retryOne(f) {
    if (this.busy) return;
    if (!f.item) { vnsNotice("这条没有快照，请去收藏页重新挑一次"); return; }
    if (this.plugin._job && this.plugin._job.running) { vnsNotice("批量任务正在运行，等它结束再重试", 6000); return; }
    if (this.plugin._queueRun && this.plugin._queueRun.running) { vnsNotice("批量队列正在运行，等它结束再重试", 6000); return; }
    this.busy = true;
    this.render();
    try {
      await this.plugin.importFavItem(f.item, f.mode || "light", {
        summarize: this.plugin.settings.autoSummarize,
        transcribe: (f.mode || "light") === "heavy",
        smart: true,
        force: true,
        subFolder: f.item.folderName || f.item.collectionName || f.item.collectFolderName || "",
      });
      await this.plugin.removeFavFailure(f);
      this.list = this.list.filter((x) => vnsFailKey(x) !== vnsFailKey(f));
      vnsNotice(`已重新生成：${f.title || f.id}`, 5000);
    } catch (e) {
      const msg = (e && e.message) || String(e);
      await this.plugin.updateFavFailure(f, { msg, at: Date.now() });
      this.list = this.list.map((x) => (vnsFailKey(x) === vnsFailKey(f) ? { ...x, msg, at: Date.now() } : x));
      vnsNotice(`还是失败：${msg}`, 8000);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  /** 全部重试：串行跑，成功一条删一条，失败就地更新原因 */
  async retryAll() {
    if (this.busy) return;
    if (this.plugin._job && this.plugin._job.running) { vnsNotice("批量任务正在运行，等它结束再重试", 6000); return; }
    if (this.plugin._queueRun && this.plugin._queueRun.running) { vnsNotice("批量队列正在运行，等它结束再重试", 6000); return; }
    const queue = this.list.filter((f) => f.item);
    if (!queue.length) { vnsNotice("没有可重试的快照，请去收藏页重新挑一次"); return; }
    this.busy = true;
    this.render();
    let ok = 0;
    for (const f of queue) {
      try {
        await this.plugin.importFavItem(f.item, f.mode || "light", {
          summarize: this.plugin.settings.autoSummarize,
          transcribe: (f.mode || "light") === "heavy",
          smart: true,
          force: true,
          subFolder: f.item.folderName || f.item.collectionName || f.item.collectFolderName || "",
        });
        ok += 1;
        await this.plugin.removeFavFailure(f);
        this.list = this.list.filter((x) => vnsFailKey(x) !== vnsFailKey(f));
      } catch (e) {
        const msg = (e && e.message) || String(e);
        await this.plugin.updateFavFailure(f, { msg, at: Date.now() });
        this.list = this.list.map((x) => (vnsFailKey(x) === vnsFailKey(f) ? { ...x, msg, at: Date.now() } : x));
      }
      this.render();
    }
    this.busy = false;
    vnsNotice(`重试完成：成功 ${ok} / ${queue.length}`, 6000);
    this.render();
  }

  onClose() { this.contentEl.empty(); }
}
