// 目录监听（1.9.22）纯函数：判断哪些文件是新媒体、要不要处理（跳过已记录/太小/非媒体）。

const WATCH_MEDIA_RE = /\.(mp4|mkv|mov|m4v|webm|avi|flv|ts|mp3|m4a|wav|flac|aac|ogg|opus|m4b)$/i;

/** 文件名是否是本地视频 / 音频 */
function watchMediaName(name) {
  return WATCH_MEDIA_RE.test(String(name || ""));
}

/** 文件指纹：mtimeMs:size（改过文件 → 指纹变化，重新处理） */
function watchFileSig(mtimeMs, size) {
  return `${Math.floor(Number(mtimeMs) || 0)}:${Math.floor(Number(size) || 0)}`;
}

/**
 * 从目录条目里挑出要处理的新文件：
 * entries: [{ path, name, mtimeMs, size }]（调用方已 stat 过）
 * stateFiles: { "<abs path>": { sig, state } }
 * 返回按 path 排序的待处理列表 [{ path, name, sig, size }]。
 * 跳过：非媒体后缀、体积 < minSize（默认 1024 字节，避免转录半截文件）、指纹与记录一致的。
 */
function watchPickNew(entries, stateFiles, opts) {
  const minSize = Number((opts && opts.minSize) == null ? 1024 : opts.minSize) || 0;
  const seen = stateFiles && typeof stateFiles === "object" ? stateFiles : {};
  const out = [];
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || !e.path) continue;
    const name = String(e.name || String(e.path).split(/[\\/]/).pop());
    if (!watchMediaName(name)) continue;
    const size = Number(e.size) || 0;
    if (size < minSize) continue;
    const sig = watchFileSig(e.mtimeMs, size);
    const prev = seen[e.path];
    if (prev && prev.sig === sig) continue;
    out.push({ path: e.path, name, sig, size });
  }
  out.sort((a, b) => String(a.path).localeCompare(String(b.path)));
  return out;
}

module.exports = { WATCH_MEDIA_RE, watchMediaName, watchFileSig, watchPickNew };
