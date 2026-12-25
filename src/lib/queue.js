// 跨收藏夹统一队列（1.9.22）纯函数：队列状态读写/续跑/统计。不依赖 Obsidian / this，可单测。

/** 统一队列的固定间隔：普通条目 2 秒、B站 3 秒（不在设置页提供调节） */
const QUEUE_DELAY_SEC = 2;
const QUEUE_BILI_DELAY_SEC = 3;

/** 字幕生成固定开启：1.12.7 起不在设置页提供开关，运行时不读也不认 settings.subtitleEnabled */
const SUBTITLE_GEN_ENABLED = true;

/** 每条间隔（秒）→ 毫秒，夹到 0–60 秒，非法值按固定默认 2 秒 */
function queueDelayMs(sec) {
  const n = Number(sec);
  return Math.round(Math.max(0, Math.min(60, Number.isFinite(n) ? n : QUEUE_DELAY_SEC)) * 1000);
}

/** 队列条目的唯一键：平台:id */
function queueKey(platform, id) {
  return `${platform === "bili" ? "bili" : "douyin"}:${String(id == null ? "" : id)}`;
}

/** 规范化磁盘上的队列状态：未知平台回落抖音、非法状态回落 pending、缺 key/item 的条目丢掉 */
function queueNormalizeState(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const items = [];
  for (const x of Array.isArray(obj.items) ? obj.items : []) {
    if (!x || typeof x !== "object" || !x.key || !x.item) continue;
    items.push({
      key: String(x.key),
      platform: x.platform === "bili" ? "bili" : "douyin",
      id: String(x.id == null ? "" : x.id),
      title: String(x.title || ""),
      folder: String(x.folder || ""),
      state: ["done", "error", "running"].includes(x.state) ? x.state : "pending",
      msg: String(x.msg || ""),
      path: String(x.path || ""),
      at: Number(x.at) || 0,
      item: x.item,
    });
  }
  return { v: 1, updated: Number(obj.updated) || 0, mode: obj.mode === "heavy" ? "heavy" : "light", items };
}

/** 队列统计（running 计入待处理） */
function queueStats(items) {
  const list = Array.isArray(items) ? items : [];
  let pending = 0;
  let done = 0;
  let error = 0;
  let running = 0;
  for (const it of list) {
    if (!it) continue;
    if (it.state === "done") done += 1;
    else if (it.state === "error") error += 1;
    else { pending += 1; if (it.state === "running") running += 1; }
  }
  return { total: list.length, pending, done, error, running };
}

/** 还能续跑的条目：pending 与上次中断留下的 running（当 pending 处理） */
function queueResumable(items) {
  return (Array.isArray(items) ? items : []).filter((x) => x && (x.state === "pending" || x.state === "running"));
}

/** 失败可重试的条目 */
function queueRetryable(items) {
  return (Array.isArray(items) ? items : []).filter((x) => x && x.state === "error");
}

/** 抖动：0.7–1.3 倍（rnd 0..1，未传用 Math.random），防止固定节奏被平台识别限流 */
function queueJitterDelay(baseMs, rnd) {
  const b = Math.max(0, Number(baseMs) || 0);
  const r = Math.min(1, Math.max(0, Number.isFinite(Number(rnd)) ? Number(rnd) : Math.random()));
  return Math.round(b * (0.7 + 0.6 * r));
}

module.exports = { QUEUE_DELAY_SEC, QUEUE_BILI_DELAY_SEC, SUBTITLE_GEN_ENABLED, queueDelayMs, queueKey, queueNormalizeState, queueStats, queueResumable, queueRetryable, queueJitterDelay };
