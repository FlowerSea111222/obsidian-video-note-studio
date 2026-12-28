// 知识库（跨视频笔记与逐字稿检索 + 问答）纯函数：不依赖 Obsidian / this，可单测。
// 索引只负责「找得到、排得准、能高亮」；网络（模型回答）和界面在 main.js / 78-kb.js。

const KB_INDEX_V = 1;
const KB_CHUNK_CHARS = 700;
const KB_TRANSCRIPT_CHARS = 600;

/** 平台代码 → 界面简称（对应 frontmatter.platform / platformOf 的返回值） */
function kbPlatformLabel(code) {
  const c = String(code || "").toLowerCase();
const map = { bilibili: "B站", douyin: "抖音", youtube: "YouTube", tiktok: "TikTok", weixin: "公众号", web: "网页", netdisk: "网盘", local: "本地" };
  return map[c] || (code ? String(code) : "");
}

/** 列表里显示的短路径：最多留最后两级（完整路径放 title 提示里） */
function kbShortPath(path) {
  const p = String(path || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const parts = p.split("/").filter(Boolean);
  return parts.length <= 2 ? p : parts.slice(-2).join("/");
}

/** 索引时间（毫秒）→ 列表里用的短时间 */
function kbFormatStamp(ms) {
  const n = Number(ms) || 0;
  if (!n) return "";
  const d = new Date(n);
  const p = (x) => String(x).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 检索词切分：拉丁/数字按词（小写、去标点），中文按二元字组（单字保留）。
 * 不依赖分词词典——视频笔记里人名、术语很多，按字组切最稳。
 */
function kbTokens(text) {
  const s = String(text || "").toLowerCase();
  const out = [];
  const seen = new Set();
  const add = (t) => {
    if (!t || seen.has(t)) return;
    seen.add(t);
    out.push(t);
  };
  const re = /[a-z0-9][a-z0-9_.-]*[a-z0-9]|[a-z0-9]{2,}|[\u3400-\u9fff\uf900-\ufaff]+/g;
  let m;
  while ((m = re.exec(s))) {
    const tok = m[0];
    if (/^[a-z0-9]/.test(tok)) add(tok);
    else if (tok.length === 1) add(tok);
    else for (let i = 0; i + 1 < tok.length; i += 1) add(tok.slice(i, i + 2));
  }
  return out;
}

/** 统计 needle 在 hay（均小写）里出现次数（不重叠） */
function kbOccurrences(hay, needle) {
  if (!needle) return 0;
  let n = 0;
  let from = 0;
  while (true) {
    const i = hay.indexOf(needle, from);
    if (i < 0) break;
    n += 1;
    from = i + needle.length;
  }
  return n;
}

/**
 * Markdown → 检索块：去 frontmatter，按 `#` 标题分段（标题路径记在 heading），
 * 段内按空行聚合成 ≤ maxChars 的块；超长段落优先在换行 / 句末切。
 */
function kbChunkMarkdown(text, opts = {}) {
  const maxChars = Math.max(80, Math.floor(Number(opts.maxChars) || KB_CHUNK_CHARS));
  let s = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (s.startsWith("---\n")) {
    const end = s.indexOf("\n---", 4);
    if (end >= 0) {
      const after = s.indexOf("\n", end + 4);
      s = after >= 0 ? s.slice(after + 1) : "";
    }
  }
  const sections = [];
  const stack = [];
  let heading = "";
  let lines = [];
  const flushSection = () => {
    const body = lines.join("\n").trim();
    if (body) sections.push({ heading, text: body });
    lines = [];
  };
  for (const raw of s.split("\n")) {
    const hm = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(raw);
    if (hm) {
      flushSection();
      const lvl = hm[1].length;
      while (stack.length && stack[stack.length - 1].level >= lvl) stack.pop();
      stack.push({ level: lvl, text: hm[2].trim() });
      heading = stack.map((x) => x.text).join(" / ");
      continue;
    }
    lines.push(raw.replace(/\s+$/, ""));
  }
  flushSection();

  const out = [];
  for (const sec of sections) {
    const paras = sec.text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    let buf = "";
    const push = (t) => { if (t.trim()) out.push({ heading: sec.heading, text: t.trim() }); };
    const flushBuf = () => { if (buf.trim()) push(buf); buf = ""; };
    for (const para of paras) {
      if (para.length > maxChars) {
        flushBuf();
        let rest = para;
        while (rest.length > maxChars) {
          const head = rest.slice(0, maxChars);
          let cut = maxChars;
          const nl = head.lastIndexOf("\n");
          const sent = Math.max(head.lastIndexOf("。"), head.lastIndexOf("！"), head.lastIndexOf("？"), head.lastIndexOf(". "), head.lastIndexOf("；"), head.lastIndexOf("; "));
          if (nl > maxChars * 0.5) cut = nl;
          else if (sent > maxChars * 0.5) cut = sent + 1;
          push(rest.slice(0, cut));
          rest = rest.slice(cut).replace(/^\s+/, "");
        }
        if (rest) buf = rest;
      } else {
        const nextLen = buf ? buf.length + 2 + para.length : para.length;
        if (buf && nextLen > maxChars) flushBuf();
        buf = buf ? `${buf}\n\n${para}` : para;
      }
    }
    flushBuf();
  }
  return out;
}

/** 逐字稿行 [秒, 文本] → 检索块（带首行时间戳 ts，按字符数聚合） */
function kbChunkTranscript(rows, opts = {}) {
  const maxChars = Math.max(80, Math.floor(Number(opts.maxChars) || KB_TRANSCRIPT_CHARS));
  const out = [];
  if (!Array.isArray(rows)) return out;
  let cur = null;
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 2) continue;
    const ts = Number(r[0]);
    const text = String(r[1] == null ? "" : r[1]).replace(/\s+/g, " ").trim();
    if (!text || !Number.isFinite(ts)) continue;
    if (!cur) cur = { ts, lines: [], len: 0 };
    if (cur.lines.length && cur.len + text.length > maxChars) {
      out.push({ ts: cur.ts, heading: "", text: cur.lines.join(" ") });
      cur = { ts, lines: [], len: 0 };
    }
    cur.lines.push(text);
    cur.len += text.length + 1;
  }
  if (cur && cur.lines.length) out.push({ ts: cur.ts, heading: "", text: cur.lines.join(" ") });
  return out;
}

/** 找出 terms 在 text 中的所有匹配区间（合并重叠/相邻），偏移量相对 text */
function kbFindMarks(text, terms) {
  const s = String(text || "");
  const low = s.toLowerCase();
  const ranges = [];
  for (const term of terms || []) {
    const t = String(term || "").toLowerCase();
    if (!t) continue;
    let from = 0;
    while (from <= low.length - t.length) {
      const i = low.indexOf(t, from);
      if (i < 0) break;
      ranges.push([i, i + t.length]);
      from = i + t.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) { if (r[1] > last[1]) last[1] = r[1]; }
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

/** 结果摘要：以最早命中的词为中心取一段，前后加省略号；marks 相对返回的 text */
function kbSnippet(text, terms, maxLen) {
  const max = Math.max(40, Math.floor(Number(maxLen) || 180));
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return { text: "", marks: [] };
  if (s.length <= max) return { text: s, marks: kbFindMarks(s, terms) };
  const low = s.toLowerCase();
  let pos = -1;
  for (const term of terms || []) {
    const t = String(term || "").toLowerCase();
    if (!t) continue;
    const i = low.indexOf(t);
    if (i >= 0 && (pos < 0 || i < pos)) pos = i;
  }
  let start = pos < 0 ? 0 : Math.max(0, pos - Math.floor(max * 0.25));
  if (start + max > s.length) start = Math.max(0, s.length - max);
  const piece = s.slice(start, start + max);
  const out = (start > 0 ? "…" : "") + piece + (start + max < s.length ? "…" : "");
  return { text: out, marks: kbFindMarks(out, terms) };
}

/** 索引 → 扁平检索块数组（每个块带 doc 元信息） */
function kbFlattenIndex(index) {
  const out = [];
  const docs = (index && index.docs) || {};
  for (const docId of Object.keys(docs)) {
    const d = docs[docId] || {};
    const chunks = Array.isArray(d.chunks) ? d.chunks : [];
    for (let i = 0; i < chunks.length; i += 1) {
      const ch = chunks[i] || {};
      out.push({
        id: `${docId}#${i}`,
        doc: docId,
        kind: d.kind === "transcript" ? "transcript" : "note",
        media: d.media !== false,
        title: d.title || "",
        path: d.path || "",
        url: d.url || "",
        platform: d.platform || "",
        author: d.author || "",
        heading: ch.heading || "",
        ts: typeof ch.ts === "number" && Number.isFinite(ch.ts) && ch.ts >= 0 ? ch.ts : null,
        text: ch.text || "",
      });
    }
  }
  return out;
}

/** 索引统计（界面状态行 / 测试用） */
function kbIndexStats(index) {
  const docs = (index && index.docs) || {};
  let notes = 0;
  let transcripts = 0;
  let chunks = 0;
  for (const d of Object.values(docs)) {
    if (d && d.kind === "transcript") transcripts += 1;
    else notes += 1;
    chunks += d && Array.isArray(d.chunks) ? d.chunks.length : 0;
  }
  return { notes, transcripts, chunks, built: Number((index && index.built) || 0) };
}

/**
 * BM25 排序：标题/小节命中加权、整词全命中加分、原短语出现再加分。
 * 不建倒排索引——单次查询直接扫块（视频笔记规模下毫秒级），省掉同步维护索引的复杂度。
 */
/** 查询词：去重后最多 40 个（长问题后面的词多半是重复疑问句，截掉避免全库扫描过慢） */
function kbTermsForQuery(query) {
  const all = kbTokens(String(query || "").trim());
  return all.length > 40 ? all.slice(0, 40) : all;
}

/** 归一化预处理：每个块的 title / heading / 小写全文只算一次，检索复用 */
function kbPrepareChunks(chunks) {
  const out = [];
  for (const c of Array.isArray(chunks) ? chunks : []) {
    const title = String(c.title || "").toLowerCase();
    const heading = String(c.heading || "").toLowerCase();
    const all = title + "\n" + heading + "\n" + String(c.text || "").toLowerCase();
    out.push({ c, title, heading, all, len: Math.max(1, all.length) });
  }
  return out;
}

/** 单个词的全量倒排（块号 + 词频）：第一次遇到该词时扫一遍 prep，供后续检索复用 */
function kbBuildPosting(prep, term) {
  const idx = [];
  const tf = [];
  const t = String(term || "");
  if (t && Array.isArray(prep)) {
    for (let i = 0; i < prep.length; i += 1) {
      const n = kbOccurrences(prep[i].all, t);
      if (n) { idx.push(i); tf.push(n); }
    }
  }
  return { idx, tf, df: idx.length };
}

/**
 * 用倒排打分：只遍历命中的块（postings 可传「term → {idx,tf}」或与 terms 对齐的数组）。
 * 平均长度按 prep 全量算；评分公式与整表扫版本完全一致（BM25 k1=1.2 b=0.75、标题/小节加权、全词/短语加成）。
 */
function kbRankFromPostings(prep, terms, postings, opts = {}) {
  const list = Array.isArray(terms) ? terms : [];
  const N = Array.isArray(prep) ? prep.length : 0;
  if (!N || !list.length) return [];
  const limit = Math.max(1, Math.floor(Number(opts.limit) || 12));
  const phrase = String(opts.phrase || "").toLowerCase().replace(/\s+/g, " ");
  let totalLen = 0;
  for (const d of prep) totalLen += d.len;
  const avg = totalLen / N || 1;
  const df = [];
  const cand = new Map(); // 块号 -> 各词的 tf 数组（稀疏）
  for (let k = 0; k < list.length; k += 1) {
    const t = list[k];
    const p = typeof postings === "function" ? postings(t) : (Array.isArray(postings) ? postings[k] : (postings && postings[t]));
    df.push(p && p.idx ? p.idx.length : 0);
    if (!p || !p.idx || !p.idx.length) continue;
    for (let j = 0; j < p.idx.length; j += 1) {
      const ci = p.idx[j];
      let row = cand.get(ci);
      if (!row) { row = new Array(list.length); cand.set(ci, row); }
      row[k] = p.tf[j];
    }
  }
  const k1 = 1.2;
  const b = 0.75;
  const hits = [];
  for (const [ci, tfs] of cand) {
    const d = prep[ci];
    let score = 0;
    let matched = 0;
    for (let k = 0; k < list.length; k += 1) {
      const tf = tfs[k];
      if (!tf) continue;
      matched += 1;
      const t = list[k];
      const dfi = df[k] || 0;
      const idf = Math.log(1 + (N - dfi + 0.5) / (dfi + 0.5));
      const boost = (d.title.indexOf(t) >= 0 ? 2 : 0) + (d.heading.indexOf(t) >= 0 ? 1 : 0);
      const tfw = tf + boost;
      score += idf * ((tfw * (k1 + 1)) / (tfw + k1 * (1 - b + (b * d.len) / avg)));
    }
    if (!matched) continue;
    if (matched === list.length) score *= 1.15;
    if (phrase.length >= 2 && d.all.indexOf(phrase) >= 0) score *= 1.25;
    if (score > 0) hits.push({ d, score });
  }
  hits.sort((a, bb) => bb.score - a.score || String(a.d.c.id || "").localeCompare(String(bb.d.c.id || "")));
  const out = [];
  for (const h of hits.slice(0, limit)) {
    const c = h.d.c;
    out.push(Object.assign({}, c, {
      score: Math.round(h.score * 1000) / 1000,
      snippet: kbSnippet(c.text, list, opts.snippetLen),
    }));
  }
  return out;
}

/** prep 上没有倒排缓存时的回退：现建每个词的倒排再打分（与整表扫结果一致） */
function kbRankPrepared(prep, query, opts = {}) {
  const q = String(query || "").trim();
  const terms = kbTermsForQuery(q);
  if (!q || !terms.length || !Array.isArray(prep) || !prep.length) return [];
  const postings = terms.map((t) => kbBuildPosting(prep, t));
  return kbRankFromPostings(prep, terms, postings, Object.assign({ phrase: q }, opts));
}

/** 面向调用方的整表入口（兼容旧签名）：内部走 prepared 预处理 + 单遍倒排 */
function kbRankChunks(chunks, query, opts = {}) {
  if (!Array.isArray(chunks) || !chunks.length || !String(query || "").trim()) return [];
  return kbRankPrepared(kbPrepareChunks(chunks), query, opts);
}

/** 目录过滤列表：逗号/分号/换行分隔，统一斜杠、去首尾斜杠、小写 */
function kbFolderList(raw) {
  const out = [];
  for (const part of String(raw || "").split(/[\n,;]+/)) {
    const p = part.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();
    if (p) out.push(p);
  }
  return out;
}

/** 知识库路径是否在范围内：exclude 优先；include 为空表示全部；按目录前缀匹配 */
function kbPathAllowed(path, includeRaw, excludeRaw) {
  const p = String(path || "").replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  if (!p) return false;
  const inc = kbFolderList(includeRaw);
  const exc = kbFolderList(excludeRaw);
  const under = (folder) => p === folder || p.startsWith(folder + "/");
  if (exc.some(under)) return false;
  if (inc.length && !inc.some(under)) return false;
  return true;
}

/* ---------------- 语义检索（1.9.22）：向量余弦 + 与 BM25 的混合排序 ---------------- */

/** 文本指纹（FNV-1a 32 位 + 长度）：判断向量是否还对得上当前片段 */
function kbTextHash(text) {
  const s = String(text || "");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16) + ":" + s.length.toString(16);
}

/** 向量存盘编码：Float32Array → base64（没有 Buffer 的环境退化成数组） */
function kbVecEncode(vec) {
  const arr = Array.isArray(vec) ? Array.from(vec) : ArrayBuffer.isView(vec) ? Array.from(/** @type {ArrayLike<number>} */ (/** @type {unknown} */ (vec))) : [];
  if (typeof Buffer === "undefined") return arr;
  const f = Float32Array.from(arr);
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString("base64");
}

function kbVecDecode(data) {
  if (Array.isArray(data)) return data.map(Number);
  if (typeof Buffer === "undefined" || typeof data !== "string" || !data) return null;
  try {
    const b = Buffer.from(data, "base64");
    if (!b.length || b.length % 4 !== 0) return null;
    const f = new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4));
    return Array.from(f);
  } catch (e) { return null; }
}

/** 余弦相似度（两个等长数值数组） */
function kbCosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = Number(a[i]) || 0;
    const y = Number(b[i]) || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na <= 0 || nb <= 0) return 0;
  return dot / Math.sqrt(na * nb);
}

/** 按向量余弦对片段排序（只排有向量的片段） */
function kbSemanticRank(chunks, vectors, queryVec, opts = {}) {
  const limit = Math.max(1, Math.floor(Number(opts.limit) || 24));
  if (!Array.isArray(chunks) || !chunks.length || !Array.isArray(queryVec) || !queryVec.length) return [];
  const out = [];
  for (const c of chunks) {
    const v = vectors && vectors[c.id];
    if (!Array.isArray(v) || !v.length) continue;
    const cos = kbCosine(queryVec, v);
    if (!Number.isFinite(cos)) continue;
    out.push(Object.assign({}, c, { cos: Math.round(cos * 10000) / 10000 }));
  }
  out.sort((a, b) => b.cos - a.cos || String(a.id).localeCompare(String(b.id)));
  return out.slice(0, limit);
}

/**
 * 混合排序：BM25 分数按本次最大值归一到 0–1，语义余弦取 max(0, cos)（也归一到 0–1 更稳，
 * 这里直接截负值）；默认 0.55 × 关键词 + 0.45 × 语义。两边都出现的片段同时拿两份分。
 * 返回结果带新 snippet（按 query terms 高亮；纯语义命中的片段高亮为空、从头截断）。
 */
function kbHybridMerge(bm25, semantic, opts = {}) {
  const limit = Math.max(1, Math.floor(Number(opts.limit) || 12));
  const snippetLen = Number(opts.snippetLen) || 180;
  const terms = Array.isArray(opts.terms) ? opts.terms : [];
  const wB = opts.wBm25 != null ? Number(opts.wBm25) : 0.55;
  const wS = opts.wSem != null ? Number(opts.wSem) : 0.45;
  const listB = Array.isArray(bm25) ? bm25 : [];
  const listS = Array.isArray(semantic) ? semantic : [];
  let bmax = 1e-9;
  let smax = 1e-9;
  for (const r of listB) bmax = Math.max(bmax, Math.abs(Number(r && r.score) || 0));
  for (const r of listS) smax = Math.max(smax, Math.max(0, Number(r && (r.cos != null ? r.cos : r.score)) || 0));
  const map = new Map();
  for (const r of listB) {
    if (!r || !r.id) continue;
    map.set(r.id, Object.assign({}, r, { _b: Math.max(0, Number(r.score) || 0) / bmax, _s: 0 }));
  }
  for (const r of listS) {
    if (!r || !r.id) continue;
    const rawCos = Number(r.cos != null ? r.cos : r.score) || 0;
    if (rawCos < 0.08) continue;
    const cos = rawCos / smax;
    let cur = map.get(r.id);
    if (!cur) { cur = Object.assign({}, r, { _b: 0, _s: 0 }); map.set(r.id, cur); }
    cur._s = Math.max(cur._s, cos);
  }
  const arr = [];
  for (const x of map.values()) {
    const hybrid = wB * x._b + wS * x._s;
    const o = Object.assign({}, x);
    delete o._b;
    delete o._s;
    delete o.cos;
    o.score = Math.round(hybrid * 10000) / 10000;
    o.hybrid = { bm25: Math.round(x._b * 1000) / 1000, sem: Math.round(x._s * 1000) / 1000 };
    o.snippet = kbSnippet(o.text, terms, snippetLen);
    arr.push(o);
  }
  arr.sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));
  return arr.slice(0, limit);
}

/** 清掉向量存储里已经没有对应片段的旧条目（只删 items 里的键，返回删掉的个数） */
function kbPruneVectorItems(items, keepIds) {
  const keep = new Set(Array.isArray(keepIds) ? keepIds : []);
  let removed = 0;
  for (const k of Object.keys(items || {})) {
    if (!keep.has(k)) { delete items[k]; removed += 1; }
  }
  return removed;
}

module.exports = {
  KB_INDEX_V, KB_CHUNK_CHARS, KB_TRANSCRIPT_CHARS,
  kbPlatformLabel, kbShortPath, kbFormatStamp, kbTokens, kbChunkMarkdown, kbChunkTranscript,
  kbFindMarks, kbSnippet, kbFlattenIndex, kbIndexStats, kbRankChunks,
  kbTermsForQuery, kbPrepareChunks, kbBuildPosting, kbRankFromPostings, kbRankPrepared,
  kbFolderList, kbPathAllowed,
  kbTextHash, kbVecEncode, kbVecDecode, kbCosine, kbSemanticRank, kbHybridMerge,
  kbPruneVectorItems,
};
