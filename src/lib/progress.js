/* 播放器进度 / 倍速 / 音量显示（纯函数，fmtTime 来自 lib/text.js）。
 * 从 src/modules/10-utils.js / 11-utils-small.js 抽到 lib，纳入 tsc --checkJs 类型检查；行为不变。 */

const { fmtTime } = require("./text.js");

/** 生成笔记进度行：标题 · 阶段 · done/total（有总量时） · 已用 mm:ss */
function progressLabel(p, now) {
  const prog = p || {};
  const start = Number(prog.start) || 0;
  // now 传 0 是合法的（表示「从 0 开始算」），不能用 || Date.now()
  const nowMs = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const secs = Math.max(0, Math.floor((nowMs - start) / 1000));
  const parts = [String(prog.title || "生成笔记"), String(prog.stage || "准备中")];
  const total = Math.max(0, Math.floor(Number(prog.total) || 0));
  const done = Math.max(0, Math.floor(Number(prog.done) || 0));
  if (total > 0) parts.push(`${Math.min(done, total)}/${total}`);
  parts.push(`已用 ${fmtTime(secs)}`);
  return parts.join(" · ");
}

/** 进度百分比（0–100）；没有总量时返回 null（调用方画不确定态进度条） */
function progressPercent(done, total) {
  const t = Math.floor(Number(total) || 0);
  if (t <= 0) return null;
  const d = Math.floor(Number(done) || 0);
  return Math.max(0, Math.min(100, (d / t) * 100));
}

/** 播放器时间：`0:12 / 3:40`，时长未知按 0:00 */
function clockLabel(cur, dur) {
  const d = Number(dur);
  return `${fmtTime(cur || 0)} / ${d && !Number.isNaN(d) ? fmtTime(d) : "0:00"}`;
}

/** 进度条宽度百分比（0–100）；时长未知为 0 */
function seekPercent(cur, dur) {
  const d = Number(dur) || 0;
  if (d <= 0) return 0;
  return Math.max(0, Math.min(100, ((Number(cur) || 0) / d) * 100));
}

/** 画质菜单项文字：不可用档位加一句说明 */
function qualityItemText(q) {
  const item = q || {};
  const label = String(item.label || "");
  return item.available === false ? `${label} （需登录/会员）` : label;
}

/** 进度开始时的初始状态（beginProgress 的纯数据部分） */
function progressSeed(title, now) {
  return { title: title || "生成笔记", stage: "准备中", done: 0, total: 0, start: Number(now) || Date.now() };
}

/**
 * 进度条要写进 DOM 的状态。
 * 有总量 → 确定进度（scaleX + aria-valuenow）；没总量 → 不确定态（去掉 valuenow）。
 */
function progressView(p, now) {
  const prog = p || progressSeed("", now);
  const total = Number(prog.total) || 0;
  const done = Number(prog.done) || 0;
  const view = {
    text: progressLabel(prog, now),
    busy: "true",
    indeterminate: !(total > 0),
    fill: "",
    aria: { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100" },
  };
  if (!view.indeterminate) {
    const pct = progressPercent(done, total) || 0;
    view.fill = `scaleX(${(pct / 100).toFixed(4)})`;
    view.aria["aria-valuenow"] = String(Math.round(pct));
  }
  return view;
}

/** 进度结束后状态行恢复成什么样（回到普通一行文字） */
function progressReset(text) {
  return { text: String(text || ""), busy: "false" };
}

/** 播放器提示条文案（加载失败 / 播放失败 / 透传） */
function playerMsgText(kind, detail) {
  if (kind === "load") return "视频加载失败（直链可能已过期），点此重试";
  if (kind === "play") return `播放失败：${detail || "未知错误"}`;
  return String(detail || "");
}

/** 下一档倍速：当前值不在档位里时回到第一档 */
function nextPlayRate(current, rates) {
  const list = Array.isArray(rates) && rates.length ? rates : PLAY_RATES;
  const cur = Number(current) || 1;
  const idx = list.findIndex((r) => Math.abs(r - cur) < 0.01);
  return list[(idx + 1) % list.length];
}

/** 倍速按钮文字：整数显示 1.0x，其余 1.25x */
function rateText(r) {
  const v = Number(r) || 1;
  return `${v.toFixed(v % 1 === 0 ? 1 : 2)}x`;
}

/** 音量夹到 0–1（NaN 当 0） */
function clampVolume(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/** 跳转目标：不小于 0；给了时长则不超过时长 */
function clampSeek(sec, dur) {
  const s = Math.max(0, Number(sec) || 0);
  const d = Number(dur);
  if (Number.isFinite(d) && d > 0) return Math.min(d, s);
  return s;
}

/** 静音图标名 */
function muteIconName(muted) {
  return muted ? "volume-x" : "volume-2";
}

/** 播放器倍速档位（顺序就是点击循环的顺序） */
const PLAY_RATES = [1, 1.25, 1.5, 2, 0.75];

module.exports = {
  progressLabel, progressPercent, clockLabel, seekPercent, qualityItemText, progressSeed, progressView, progressReset, playerMsgText, PLAY_RATES, nextPlayRate, rateText, clampVolume, clampSeek, muteIconName,
};
