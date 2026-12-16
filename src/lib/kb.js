// 知识库（跨视频笔记与逐字稿检索 + 问答）纯函数：不依赖 Obsidian / this，可单测。
// 索引只负责「找得到、排得准、能高亮」；网络（模型回答）和界面在 main.js / 78-kb.js。

const KB_INDEX_V = 1;
const KB_CHUNK_CHARS = 700;
const KB_TRANSCRIPT_CHARS = 600;

/** 平台代码 → 界面简称（对应 frontmatter.platform / platformOf 的返回值） */
function kbPlatformLabel(code) {
  const c = String(code || "").toLowerCase();
  const map = { bilibili: "B站", douyin: "抖音", youtube: "YouTube", weixin: "公众号", web: "网页", netdisk: "网盘", local: "本地" };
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
function kbRankChunks(chunks, query, opts = {}) {
  const limit = Math.max(1, Math.floor(Number(opts.limit) || 12));
  const q = String(query || "").trim();
  const terms = kbTokens(q);
  if (!q || !terms.length || !Array.isArray(chunks) || !chunks.length) return [];
  const phrase = q.toLowerCase().replace(/\s+/g, " ");

  const docs = [];
  let totalLen = 0;
  for (const c of chunks) {
    const title = String(c.title || "").toLowerCase();
    const heading = String(c.heading || "").toLowerCase();
    const body = String(c.text || "").toLowerCase();
    const all = `${title}\n${heading}\n${body}`;
    const len = Math.max(1, all.length);
    totalLen += len;
    docs.push({ c, title, heading, body, all, len });
  }
  const N = docs.length;
  const avg = totalLen / N || 1;

  const df = Object.create(null);
  for (const t of terms) {
    let n = 0;
    for (const d of docs) if (d.all.indexOf(t) >= 0) n += 1;
    df[t] = n;
  }

  const k1 = 1.2;
  const b = 0.75;
  const hits = [];
  for (const d of docs) {
    let score = 0;
    let matched = 0;
    for (const t of terms) {
      const tf = kbOccurrences(d.all, t);
      if (!tf) continue;
      matched += 1;
      const dfi = df[t] || 0;
      const idf = Math.log(1 + (N - dfi + 0.5) / (dfi + 0.5));
      const boost = (d.title.indexOf(t) >= 0 ? 2 : 0) + (d.heading.indexOf(t) >= 0 ? 1 : 0);
      const tfw = tf + boost;
      score += idf * ((tfw * (k1 + 1)) / (tfw + k1 * (1 - b + (b * d.len) / avg)));
    }
    if (!matched) continue;
    if (matched === terms.length) score *= 1.15;
    if (phrase.length >= 2 && d.all.indexOf(phrase) >= 0) score *= 1.25;
    if (score > 0) hits.push({ d, score });
  }
  hits.sort((a, bb) => bb.score - a.score || String(a.d.c.id || "").localeCompare(String(bb.d.c.id || "")));
  const out = [];
  for (const h of hits.slice(0, limit)) {
    const c = h.d.c;
    out.push(Object.assign({}, c, {
      score: Math.round(h.score * 1000) / 1000,
      snippet: kbSnippet(c.text, terms, opts.snippetLen),
    }));
  }
  return out;
}

module.exports = {
  KB_INDEX_V, KB_CHUNK_CHARS, KB_TRANSCRIPT_CHARS,
  kbPlatformLabel, kbShortPath, kbFormatStamp, kbTokens, kbChunkMarkdown, kbChunkTranscript,
  kbFindMarks, kbSnippet, kbFlattenIndex, kbIndexStats, kbRankChunks,
};
