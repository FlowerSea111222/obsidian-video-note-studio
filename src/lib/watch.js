// 目录监听（1.9.22 / 1.10.1）纯函数：媒体后缀、文件指纹、待处理挑选（含稳定检测与失败退避重试）、状态清理。

const WATCH_DEFAULT_EXTS = ["mp4", "mkv", "mov", "m4v", "webm", "avi", "flv", "ts", "mp3", "m4a", "wav", "flac", "aac", "ogg", "opus", "m4b"];
const WATCH_MEDIA_RE = /\.(mp4|mkv|mov|m4v|webm|avi|flv|ts|mp3|m4a|wav|flac|aac|ogg|opus|m4b)$/i;
/** 失败后的自动重试退避（毫秒）：第 1 次失败 10 分钟、第 2 次 1 小时；第 3 次起不再自动重试 */
const WATCH_RETRY_BACKOFF_MS = [10 * 60 * 1000, 60 * 60 * 1000, 24 * 60 * 60 * 1000];
const WATCH_MAX_FAILS = 3;

/** 扩展名设置 → 正则：逗号/空白分隔，留空或解析不出用默认音视频列表 */
function watchExtRe(extsRaw) {
  const raw = String(extsRaw || "").trim();
  if (!raw) return WATCH_MEDIA_RE;
  const list = raw.split(/[,\s;]+/).map((x) => x.trim().replace(/^\./, "").toLowerCase()).filter((x) => /^[a-z0-9]{1,8}$/.test(x));
  if (!list.length) return WATCH_MEDIA_RE;
  return new RegExp("\\.(" + list.join("|") + ")$", "i");
}

/** 文件名是否是本地视频 / 音频（extsRaw 可选：设置里的自定义扩展名） */
function watchMediaName(name, extsRaw) {
  return watchExtRe(extsRaw).test(String(name || ""));
}

/** 文件指纹：mtimeMs:size（改过文件 → 指纹变化，重新处理） */
function watchFileSig(mtimeMs, size) {
  return `${Math.floor(Number(mtimeMs) || 0)}:${Math.floor(Number(size) || 0)}`;
}

/**
 * 失败后下一次自动重试的时间计划：fails 是累计失败次数；
 * 达到 maxFails 后 exhausted=true（不再自动重试，等文件改动 / 清空记录）。
 */
function watchRetryPlan(fails, now, opts) {
  const o = opts || {};
  const maxFails = o.maxFails == null ? WATCH_MAX_FAILS : Number(o.maxFails) || 0;
  const backoffs = Array.isArray(o.backoffsMs) ? o.backoffsMs : WATCH_RETRY_BACKOFF_MS;
  const f = Math.max(1, Number(fails) || 1);
  if (f >= maxFails) return { fails: f, exhausted: true, nextAt: 0 };
  const wait = Number(backoffs[f - 1]) || Number(backoffs[backoffs.length - 1]) || 0;
  return { fails: f, exhausted: false, nextAt: Number(now == null ? Date.now() : now) + wait };
}

/**
 * 从目录条目里挑出要处理的新文件：
 * entries: [{ path, name, mtimeMs, size }]
 * stateFiles: { "<abs path>": { sig, state, fails?, nextAt? } }
 * opts: { minSize=1024, now=Date.now(), minAgeMs=0, maxFails=WATCH_MAX_FAILS, exts, backoffsMs }
 * 跳过：非媒体后缀、体积 < minSize、刚落盘还在写入（now - mtimeMs < minAgeMs）、
 *       同指纹且不是「失败可重试」的（失败条目按指数退避到期后重试，达到上限不再重试）。
 */
function watchPickNew(entries, stateFiles, opts) {
  const o = opts || {};
  const minSize = o.minSize == null ? 1024 : Number(o.minSize) || 0;
  const now = Number.isFinite(Number(o.now)) ? Number(o.now) : Date.now();
  const minAgeMs = Math.max(0, Number(o.minAgeMs) || 0);
  const maxFails = o.maxFails == null ? WATCH_MAX_FAILS : Number(o.maxFails) || 0;
  const seen = stateFiles && typeof stateFiles === "object" ? stateFiles : {};
  const out = [];
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || !e.path) continue;
    const name = String(e.name || String(e.path).split(/[\\/]/).pop());
    if (!watchMediaName(name, o.exts)) continue;
    const size = Number(e.size) || 0;
    if (size < minSize) continue;
    const mtimeMs = Number(e.mtimeMs) || 0;
    if (minAgeMs > 0 && now - mtimeMs < minAgeMs) continue;
    const sig = watchFileSig(mtimeMs, size);
    const prev = seen[e.path];
    let retry = false;
    if (prev && prev.sig === sig) {
      const fails = Number(prev.fails) || 0;
      const due = !prev.nextAt || now >= Number(prev.nextAt);
      // 上次扫描中断留下的 running 记录（崩溃/退出）视为可重试，不能永远跳过这个文件
      const staleRun = prev.state === "running";
      if (!staleRun && !(prev.state === "failed" && fails < maxFails && due)) continue;
      retry = true;
    }
    out.push({ path: e.path, name, sig, size, retry, prevFails: Number(prev && prev.fails) || 0, mtimeMs });
  }
  out.sort((a, b) => String(a.path).localeCompare(String(b.path)));
  return out;
}

/** 状态文件最多留 maxEntries 条（按 at 最新保留），返回删掉的条数 */
function watchPruneState(files, maxEntries) {
  const max = Math.max(1, Number(maxEntries) || 2000);
  if (!files || typeof files !== "object") return 0;
  const keys = Object.keys(files);
  if (keys.length <= max) return 0;
  keys.sort((a, b) => (Number(files[a] && files[a].at) || 0) - (Number(files[b] && files[b].at) || 0));
  let removed = 0;
  for (const k of keys.slice(0, keys.length - max)) { delete files[k]; removed += 1; }
  return removed;
}

module.exports = {
  WATCH_DEFAULT_EXTS, WATCH_MEDIA_RE, WATCH_RETRY_BACKOFF_MS, WATCH_MAX_FAILS,
  watchExtRe, watchMediaName, watchFileSig, watchRetryPlan, watchPickNew, watchPruneState,
};
