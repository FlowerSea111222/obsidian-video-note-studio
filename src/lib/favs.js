/* 收藏列表与笔记面板解析（纯函数）。
 * 从 src/modules/10-utils.js / 11-utils-small.js 抽到 lib，纳入 tsc --checkJs 类型检查；行为不变。 */

/**
 * 收藏卡片墙的筛选/排序（从 50-gallery 的 visibleItems 抽出来，行为逐字未变）。
 * opts: { query, filter, sort, index }，index 是「已生成笔记」的 id→路径表。
 */
function filterFavItems(items, opts) {
  const o = opts || {};
  const query = String(o.query || "").trim().toLowerCase();
  const filter = String(o.filter || "");
  const sort = String(o.sort || "default");
  const done = o.index || {};
  let list = (items || []).slice();
  if (query) {
    list = list.filter((it) => `${it.desc || ""} ${it.author || ""}`.toLowerCase().includes(query));
  }
  if (filter === "new") list = list.filter((it) => !done[it.id]);
  if (filter === "done") list = list.filter((it) => !!done[it.id]);
  if (filter === "video") list = list.filter((it) => it.type !== "image");
  if (filter === "image") list = list.filter((it) => it.type === "image");
  if (sort === "digg") list.sort((a, b) => (b.digg || 0) - (a.digg || 0));
  if (sort === "dur") list.sort((a, b) => (b.dur || 0) - (a.dur || 0));
  return list;
}

/** 从笔记正文里取某个 \"## 小节\" 的内容（旧笔记没有 panels 缓存时用） */
function pickNoteSection(md, name) {
  const re = new RegExp("##\\s*" + name + "\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)");
  const m = String(md || "").match(re);
  return m ? m[1].trim() : "";
}

/** 把「- [01:23] 文案」「> [01:23] 文案」这类行解析成 [秒, 文本] */
function parseStampRows(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.match(/^\s*>?\s*[-*+]\s*\[?(\d{1,2}(?::\d{2}){1,2})\]?\s*(.*)$/);
    if (!m) continue;
    const p = m[1].split(":").map((x) => parseInt(x, 10));
    if (p.some((x) => !Number.isFinite(x))) continue;
    const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
    const txt = m[2].replace(/^\([^)]*\)\s*/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*/g, "").trim();
    if (txt) out.push([sec, txt]);
  }
  return out;
}

/**
 * 旧笔记兜底：没有 .vns/panels 缓存时，从笔记正文里还原面板要用的三段
 * （概要 / 时间戳（优先「## 时间戳」→ 引用块 → 「## 要点」）/ 章节大纲）。
 */
function panelDataFromNote(md) {
  const text = String(md || "");
  const overview = pickNoteSection(text, "概要");
  let transcript = parseStampRows(pickNoteSection(text, "时间戳"));
  if (!transcript.length) {
    transcript = parseStampRows(text.split(/\r?\n/).filter((l) => /^\s*>/.test(l)).join("\n"));
  }
  if (!transcript.length) transcript = parseStampRows(pickNoteSection(text, "要点"));
  const outline = parseStampRows(pickNoteSection(text, "章节"));
  return { overview, transcript, outline };
}

/**
 * 收藏墙的计数文案：`20 条` / `20 / 共 47 条`。
 * `total` 来自接口（或缓存元数据），可能小于已经显示的条数（缓存跨收藏夹、接口分页口径不同），
 * 倒挂时一律按「已知条数」算，绝不出现「已显示 3 条缓存 / 共 2 条」这种自相矛盾的文案。
 */
function favCountLabel(count, total) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const t = Math.max(Math.floor(Number(total) || 0), n);
  return t > n ? `${n} / 共 ${t} 条` : `${n} 条`;
}

/** 面板缓存清理：不超过上限不删；超了按 mtime 最旧删到 keep 个，返回要删的个数 */
function panelPruneCount(count, cap, keep) {
  const n = Number(count) || 0;
  const c = Number(cap);
  const k = Number(keep);
  const limit = Number.isFinite(c) ? c : 240;
  const keepN = Number.isFinite(k) ? k : 200;
  if (n <= limit) return 0;
  return Math.max(0, n - keepN);
}

/**
 * 抖音收藏缓存只留最近刷新过的几个收藏夹（原地删除，返回删掉的键）。
 * 每个收藏夹的页数据有十几到五十 KB，没有上限的话长期用下来缓存文件会一直涨。
 * 按 at（最近刷新时间）从旧到新淘汰；没有 at 的当最旧。
 */
function pruneFavCacheSources(bySource, keep) {
  const out = [];
  if (!bySource || typeof bySource !== "object") return out;
  const n = Math.max(0, Number(keep) || 0);
  const keys = Object.keys(bySource);
  if (keys.length <= n) return out;
  const atOf = (k) => Number((bySource[k] && bySource[k].at) || 0);
  keys.sort((a, b) => atOf(a) - atOf(b));
  for (const k of keys.slice(0, keys.length - n)) {
    delete bySource[k];
    out.push(k);
  }
  return out;
}

/**
 * 逐字稿搜索：按命中把一段文字切开（偶数下标原文、奇数下标命中，供包 <mark>）；
 * 查询为空或无命中返回 null。正则元字符会转义，忽略大小写。
 */
function transcriptSearchParts(text, query) {
  const q = String(query || "").trim();
  if (!q) return null;
  const parts = String(text || "").split(new RegExp("(" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"));
  return parts.length > 1 ? parts : null;
}

function transcriptRowAt(starts, sec) {
  const arr = starts || [];
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (Number(arr[mid]) <= sec) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

module.exports = {
  filterFavItems, pickNoteSection, parseStampRows, panelDataFromNote, favCountLabel, panelPruneCount, pruneFavCacheSources, transcriptSearchParts, transcriptRowAt,
};
