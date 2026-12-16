/* 小型纯工具函数（自动搬出，函数体无 this.） */

function isRealPlayUrl(u) {
  return typeof u === "string" && /^https?:/i.test(u) && u.indexOf("douyin-pc-web/") < 0 && u.indexOf("/uuu_") < 0;
}

function raceTimeout(p, ms, fallback) {
  return Promise.race([
    Promise.resolve(p).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

/**
 * 带超时的 requestUrl：Obsidian 的 requestUrl 默认没有超时，网络半死时界面会一直挂着。
 * 超时后按失败拒绝（底层请求由运行时自行结束），opts 与 requestUrl 相同，返回同样的结果对象。
 */
function requestUrlTimeout(opts, timeoutMs) {
  const ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : 20000;
  const label = String((opts && opts.url) || "").slice(0, 90);
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`请求超时（${Math.round(ms / 1000)}s）：${label}`));
    }, ms);
    Promise.resolve().then(() => requestUrl(opts)).then(
      (v) => { if (settled) return; settled = true; clearTimeout(timer); resolve(v); },
      (e) => { if (settled) return; settled = true; clearTimeout(timer); reject(e); },
    );
  });
}

/** 静默 catch 用的记录器：把被吞掉的错误写一条进诊断日志环形缓冲（不改流程、不改返回值） */
function swallow(tag, e) {
  try {
    if (e === undefined || e === null) return;
    const msg = (e && e.message) ? e.message : String(e);
    if (vnsLog && typeof vnsLog.push === "function") {
      vnsLog.push("warn", `${tag || "忽略"}：${String(msg).slice(0, 300)}`);
    }
  } catch (e2) { /* 记日志失败不能影响主流程 */ }
}

function escapeHtml(t) {
  return String(t || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isEncryptedSecret(value) {
  return typeof value === "string" && value.startsWith(SECRET_PREFIX);
}

/* ---------------- 术语表纠错（P1，本地替换，不花 token） ----------------
 * 转录里的专有名词经常错一两个字（Claude→Cluade、Ollama→Olama）。
 * 只做「同长度、纯替换」的近似匹配：不做增删，所以不会把「我们」改成「你们」；
 * 短词（≤2 字）只认精确匹配，宁缺毋滥。
 */

/** 术语表按顿号/逗号/分号/换行拆开，去重、去空白、限条数 */
function glossaryTerms(glossary) {
  const seen = new Set();
  const out = [];
  for (const raw of String(glossary || "").split(/[、，,;；\n]+/)) {
    const t = raw.trim();
    if (t.length < 2 || t.length > 20) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= 80) break;
  }
  return out;
}

/** 编辑距离（允许增删改），超过 maxD 早早返回；只用于 4 字以上的术语 */
function editDistance(a, b, maxD) {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > maxD) return maxD + 1;
  let prev = new Array(m + 1);
  for (let j = 0; j <= m; j += 1) prev[j] = j;
  for (let i = 1; i <= n; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= m; j += 1) {
      const cost = a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxD) return maxD + 1;
    prev = cur;
  }
  return prev[m];
}

/** 只差一处「相邻两字互换」（Cluade / Claude）：编辑距离算 2，但直觉上就是一个错别字 */
function isAdjacentSwap(a, b) {
  if (a.length !== b.length) return false;
  const diffs = [];
  for (let i = 0; i < a.length; i += 1) if (a[i].toLowerCase() !== b[i].toLowerCase()) diffs.push(i);
  if (diffs.length !== 2) return false;
  const [i, j] = diffs;
  if (j !== i + 1) return false;
  return a[i].toLowerCase() === b[j].toLowerCase() && a[j].toLowerCase() === b[i].toLowerCase();
}

/** 把文本里与术语「差一两个字」的写法换成术语；glossary 为空时原样返回 */
function fitGlossary(text, glossary) {
  const src = String(text || "");
  const terms = glossaryTerms(glossary);
  if (!src || !terms.length) return src;
  let out = src;
  for (const term of terms) {
    const L = term.length;
    if (L > 12) continue;
    // 短词最容易误伤（我们/你们、可以/可信），只认精确匹配；4 字起才允许差 1 个字，7 字起允许差 2 个
    const maxD = L <= 3 ? 0 : L <= 6 ? 1 : 2;
    if (!maxD) continue;
    const lens = L >= 5 ? [L, L - 1, L + 1] : [L];
    let res = "";
    let i = 0;
    while (i < out.length) {
      let hit = false;
      for (const len of lens) {
        if (len < 2 || i + len > out.length) continue;
        const win = out.slice(i, i + len);
        if (win.toLowerCase() === term.toLowerCase()) {
          res += term;
          i += len;
          hit = true;
          break;
        }
        if (editDistance(win, term, maxD) <= maxD || isAdjacentSwap(win, term)) {
          res += term;
          i += len;
          hit = true;
          break;
        }
      }
      if (hit) continue;
      res += out[i];
      i += 1;
    }
    out = res;
  }
  return out;
}

/** 逐段纠错：[时间戳, 文本] 数组；文本没变就返回原数组项 */
function correctTranscriptTerms(segments, glossary) {
  if (!Array.isArray(segments) || !glossary) return segments;
  return segments.map((seg) => {
    if (!Array.isArray(seg) || seg.length < 2) return seg;
    const before = String(seg[1] || "");
    const after = fitGlossary(before, glossary);
    return after === before ? seg : [seg[0], after];
  });
}

/* ---------------- 「链接即笔记」用到的几个纯函数 ---------------- */

/** 从一段文字里找抖音视频 id（www.douyin.com/video/<id>、douyin.com/share/video/<id>） */
function douyinIdFromText(text) {
  const m = String(text || "").match(/douyin\.com\/(?:share\/)?video\/(\d{15,25})/);
  return m ? m[1] : "";
}

/** 把笔记拆成「属性区 + 正文」；没有属性区时 fm 为空串 */
function splitNoteFile(raw) {
  const text = String(raw || "");
  if (!text.startsWith("---")) return { fm: "", body: text };
  const end = text.indexOf("\n---", 3);
  if (end < 0) return { fm: "", body: text };
  const after = text.indexOf("\n", end + 4);
  return {
    fm: text.slice(0, after < 0 ? text.length : after).trimEnd(),
    body: after < 0 ? "" : text.slice(after + 1),
  };
}

/** 保留原笔记的属性（title/created 等），把生成结果里有、原笔记没有的键补进去 */
function mergeNoteFrontmatter(cur, gen) {
  if (!cur) return gen;
  const has = (k) => new RegExp("^" + k + ":", "m").test(cur);
  const extra = [];
  for (const key of ["douyin_id", "source", "author"]) {
    if (has(key)) continue;
    const line = (String(gen).match(new RegExp("^" + key + ":.*$", "m")) || [])[0];
    if (line) extra.push(line);
  }
  if (!has("tags")) {
    const tags = String(gen).match(/^tags:\n(?:  - .*\n?)+/m);
    if (tags) extra.push(tags[0].trimEnd());
  }
  if (!extra.length) return cur;
  const idx = cur.lastIndexOf("\n---");
  if (idx < 0) return cur + "\n" + extra.join("\n");
  return cur.slice(0, idx) + "\n" + extra.join("\n") + cur.slice(idx);
}

/** 笔记长度 → max_tokens。默认 standard 等于老版本写死的 6000，选别的才有差别 */
function noteMaxTokens(settings) {
  const map = { short: 2500, standard: 6000, deep: 9000 };
  return map[String((settings && settings.noteLen) || "standard")] || 6000;
}

/** 笔记温度：钳到 0–1，非法值回到 0.25（老版本写死的值） */
/* 材料预算：超长材料按「头 30% + 均匀抽样 + 尾 30%」裁剪，保住开头结论与结尾结论 */
/** 材料里的「结构块」：标题行单独成块，正文按空行切段 */
function materialBlocks(text) {
  const blocks = [];
  let buf = [];
  const flush = () => {
    const t = buf.join("\n").trim();
    buf = [];
    if (t) blocks.push({ text: t, kind: "para" });
  };
  for (const ln of String(text || "").split(/\r?\n/)) {
    const isHead =
      /^#{1,6}\s+\S/.test(ln)
      || /^【[^】]{2,40}】/.test(ln)
      || /^\s*(?:第[一二三四五六七八九十百]+[章节部分]|[一二三四五六七八九十]+[、.．])/.test(ln)
      || /^\s*\d{1,2}[.、)]\s*\S/.test(ln);
    if (isHead) { flush(); blocks.push({ text: ln.trim(), kind: "head" }); continue; }
    if (!ln.trim()) { flush(); continue; }
    buf.push(ln);
  }
  flush();
  return blocks;
}

/** 单个结构块的「值得留」分数：标题、时间戳、含结论/数据的最值钱，口水话最不值钱 */
function scoreMaterialBlock(b) {
  const t = b.text || "";
  let sc = 1;
  if (b.kind === "head") sc += 6;
  if (/\[?\d{1,2}:\d{2}(?::\d{2})?\]?/.test(t)) sc += 3;
  if (/(结论|因此|所以|但是|问题|方法|步骤|注意|原因|关键|数据|提高|降低|建议|原理|定义|对比|例如|比如|要点)/.test(t)) sc += 2;
  if (/\d+%|\d+(?:\.\d+)?\s*(?:倍|万|亿|元|块|天|小时|分钟|个月|年)/.test(t)) sc += 1;
  if (/(点赞|关注|订阅|转发|三连|小黄车|评论区|弹幕)/.test(t)) sc -= 2;
  if (t.length < 15) sc -= 1;
  if (t.length > 900) sc -= 1;
  if (/https?:\/\//.test(t)) sc -= 1;
  return sc;
}

/** 结构选段：按分数挑块，再按原文顺序输出（缺口处插省略标记），保证上下文连贯 */
function pickStructuredBlocks(blocks, budget) {
  const seen = new Set();
  const uniq = [];
  for (let i = 0; i < blocks.length; i++) {
    const t = String(blocks[i].text || "");
    const key = t.replace(/\s+/g, "").slice(0, 60);
    if (key && seen.has(key)) continue;          // 完全重复的段落（开场白/口播重复）只留一次
    seen.add(key);
    uniq.push({ i, text: t, kind: blocks[i].kind, score: scoreMaterialBlock(blocks[i]) });
  }
  const order = uniq.slice().sort((a, b) => b.score - a.score || a.i - b.i);
  const chosen = new Set();
  let used = 0;
  for (const b of order) {
    if (b.score <= 0) continue;                  // 负分/零分：只在兜底补足时才用
    const need = b.text.length + 2;
    if (used + need > budget) continue;          // 放不下就跳过，继续试更小的块
    chosen.add(b.i);
    used += need;
    if (used >= budget) break;
  }
  if (used < budget * 0.3) {                     // 结构太散（比如全是短句），用原顺序补到 85%
    for (const b of order) {
      if (chosen.has(b.i)) continue;
      const need = b.text.length + 2;
      if (used + need > budget) continue;
      chosen.add(b.i);
      used += need;
      if (used >= budget * 0.85) break;
    }
  }
  const out = [];
  let gap = 0;
  for (const b of uniq) {
    if (chosen.has(b.i)) {
      if (gap > 0) { out.push("［已省略约 " + gap + " 字］"); gap = 0; }
      out.push(b.text);
    } else gap += b.text.length + 2;
  }
  if (gap > 0) out.push("［已省略约 " + gap + " 字］");
  return { text: out.join("\n\n"), used, kept: chosen.size, total: uniq.length };
}

/** 无结构文本的兜底：头 30% + 中段均匀抽样 + 尾 30%（1.8.3 的老行为） */
function pickUniformBlocks(mid, midBudget) {
  const paras = String(mid || "").split(/\n{2,}/).filter((x) => x.trim());
  const total = paras.reduce((a, x) => a + x.length + 2, 0);
  const stride = Math.max(1, Math.round(total / Math.max(1, midBudget)));
  const kept = [];
  let used = 0;
  for (let k = 0; k < paras.length; k++) {
    if (k % stride !== 0) continue;
    const x = paras[k];
    if (used + x.length + 2 > midBudget) break;
    kept.push(x);
    used += x.length + 2;
  }
  if (!kept.length) return { text: mid.slice(0, midBudget), used: Math.min(mid.length, midBudget), kept: 0, total: paras.length };
  return { text: kept.join("\n\n"), used, kept: kept.length, total: paras.length };
}

/**
 * 材料预算（1.8.5 起按结构选段）：
 * - 有标题 / 时间戳的材料：按分数挑关键块，保持原文顺序，缺口插「已省略」标记；
 * - 无结构的纯长文：退回「头尾保真 + 中段均匀抽样」。
 * 头尾各保 15%，比 1.8.3 的 30% 少，把省下的预算让给结构选段。
 */
/** 头尾保真段里也可能有一模一样的口播（「一键三连」连说十遍）：连续重复的块只留一次 */
function collapseRepeats(segment) {
  const parts = String(segment || "").split(/\n{2,}/);
  const out = [];
  let prev = "";
  for (const p of parts) {
    const key = p.replace(/\s+/g, "");
    if (key && key.length > 20 && key === prev) continue;   // 短行（时间戳/列表符号）不动
    out.push(p);
    prev = key;
  }
  return out.join("\n\n");
}

function budgetMaterial(text, budget) {
  const s = String(text || "");
  const max = Number(budget) > 0 ? Math.max(4000, Math.min(200000, Math.round(Number(budget)))) : 26000;
  if (s.length <= max) return { text: s, trimmed: false, omitted: 0, strategy: "none", kept: 0, total: 0 };
  const headLen = Math.floor(max * 0.15);
  const tailLen = Math.floor(max * 0.15);
  const midBudget = max - headLen - tailLen;
  const head = collapseRepeats(s.slice(0, headLen));
  const tail = collapseRepeats(s.slice(s.length - tailLen));
  const mid = s.slice(headLen, s.length - tailLen);
  const blocks = materialBlocks(mid);
  const structural = blocks.some((b) => b.kind === "head") || /\[?\d{1,2}:\d{2}/.test(mid);
  const pick = (blocks.length >= 4 && structural)
    ? pickStructuredBlocks(blocks, midBudget)
    : pickUniformBlocks(mid, midBudget);
  const omitted = Math.max(0, s.length - head.length - tail.length - pick.used);
  return {
    text: head + "\n\n［已省略约 " + omitted + " 字］\n\n" + pick.text + "\n\n" + tail,
    trimmed: true,
    omitted,
    strategy: (blocks.length >= 4 && structural) ? "structure" : "uniform",
    kept: pick.kept,
    total: pick.total,
  };
}

function noteTemperature(settings) {
  const t = Number(settings && settings.noteTemp);
  if (!isFinite(t)) return 0.25;
  return Math.max(0, Math.min(1, t));
}

function cheapModel(settings, fallback) {
  if (!settings.magpieEnabled) return fallback;
  const m = String(settings.cheapModel || "").trim();
  return m || fallback;
}

function frameHashDistance(a, b) {
  if (!a || !b || !a.length || a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) d += 1;
  return d;
}

function killAllProcs() {
  for (const p of LIVE_PROCS) { try { p.kill(); } catch (e) { /* ignore */ } }
  LIVE_PROCS.clear();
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

/**
 * 逐字稿跟随：行按起始秒升序，返回「最后一条 start <= sec」的下标；所有行都在 sec 之后就 -1。
 */
/**
 * 由 Python 解释器路径推出 yt-dlp 可能装在哪（pip 的 console script）：
 *   Windows：<解释器目录>\yt-dlp.exe、<目录>\Scripts\yt-dlp.exe、<目录>\..\Scripts\yt-dlp.exe
 *   macOS/Linux：<目录>/yt-dlp（venv 的 bin/）、<目录>/bin/yt-dlp、../bin/yt-dlp，
 *   再补 Homebrew（/opt/homebrew/bin、/usr/local/bin）与 ~/.local/bin（pip --user 的落点）
 */
function ytDlpPythonCandidates(pyPath, win, home) {
  const p = String(pyPath || "");
  const sep = win ? "\\" : "/";
  const exe = win ? "yt-dlp.exe" : "yt-dlp";
  const sub = win ? "Scripts" : "bin";
  const out = [];
  if (/[\\/]/.test(p)) {
    const dir = p.replace(/[\\/][^\\/]*$/, "");
    if (dir) {
      out.push(dir + sep + exe);
      out.push(dir + sep + sub + sep + exe);
      out.push(dir + sep + ".." + sep + sub + sep + exe);
    }
  }
  if (!win) {
    out.push("/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp");
    const h = String(home || "").replace(/[\\/]+$/, "");
    if (h) out.push(h + "/.local/bin/yt-dlp");
  }
  return [...new Set(out)];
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

/**
 * 从 asr_bridge 的输出里挑出「用户能看懂的那一句」。
 * 原始 lastAsrError 会把整段 stderr 塞进来（CUDA DLL 路径、$ GET 命令行、[asr] 日志），
 * 800 多字里真正的错误只有最后一行——比如「Fresh cookies ... are needed」。
 */
function asrErrorText(raw) {
  const text = String(raw || "");
  if (!text.trim()) return "";
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const noise = (l) => /^\[asr\]/i.test(l)
    || /^\$/.test(l)
    || /^(GET|POST)\s+https?:/i.test(l)
    || /cublas|cudnn|cuda_nvrtc|site-packages|\.dll\b/i.test(l);
  const keep = lines.filter((l) => !noise(l));
  // 整段都是日志（没有一句人话）时别把日志当错误原样回显，直接给兜底文案
  if (!keep.length) return "本地转录失败（详情见诊断日志）";
  let pick = keep[keep.length - 1];
  pick = pick.replace(/^\[error\]\s*/i, "").replace(/^ERROR:\s*/i, "").replace(/^(https?:\/\/\S+):\s*/, (m, u) => (/\.(com|cn|net)\//.test(u) ? "" : m));
  pick = pick.replace(/\s+/g, " ").trim();
  if (!pick) return "本地转录失败（详情见诊断日志）";
  return pick.length > 160 ? pick.slice(0, 160) + "…" : pick;
}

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

/** 播放器倍速档位（顺序就是点击循环的顺序） */
const PLAY_RATES = [1, 1.25, 1.5, 2, 0.75];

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
 * 从一串 Python 候选的探测结果里选出最终结论。
 * 规则：谁真的装上了 faster-whisper / opencc 就用谁（venv 排在最前，所以优先）；
 * 都没有时退回第一个能跑起来的解释器，再没有就报错——不再因为第一个候选是
 * Windows 商店占位符（退出码 9009）就断定为「未安装」。
 */
function pickAsrDeps(list) {
  const arr = Array.isArray(list) ? list.filter(Boolean) : [];
  if (!arr.length) return null;
  const withPkg = arr.find((x) => x.ok && (x.fasterWhisper || x.opencc));
  if (withPkg) return withPkg;
  const ran = arr.find((x) => x.ok);
  return ran || arr[0];
}

/** 本地转录要求 Python ≥ 3.11（faster-whisper 与 asr_bridge.py 的语法/API 依赖） */
function pythonVersionOk(ver) {
  const m = String(ver || "").match(/^(\d+)\.(\d+)/);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return major > 3 || (major === 3 && minor >= 11);
}

/* ---------------- 播放器快捷键（设置里可自定义）+ 长按倍速 ---------------- */

/** 动作表：键盘存 settings.playerKeys（动作 id → code 数组），鼠标存 settings.playerMouse（动作 id → 手势） */
const PLAYER_SHORTCUT_ACTIONS = [
  { id: "playPause", name: "播放 / 暂停", defaults: ["Space", "KeyK"], mouse: "click" },
  { id: "seekBack", name: "后退 5 秒", defaults: ["ArrowLeft"], mouse: "" },
  { id: "seekForward", name: "前进 5 秒", defaults: ["ArrowRight"], mouse: "" },
  { id: "volumeUp", name: "音量 +", defaults: ["ArrowUp"], mouse: "" },
  { id: "volumeDown", name: "音量 −", defaults: ["ArrowDown"], mouse: "" },
  { id: "mute", name: "静音", defaults: ["KeyM"], mouse: "" },
  { id: "fullscreen", name: "全屏", defaults: ["KeyF"], mouse: "dblclick" },
];

/** 按住这么久才进入长按态（短按仍只跳 5 秒） */
const PLAYER_HOLD_DELAY_MS = 320;
/** 长按快退 / 暂停态快进：每 80ms 移动 0.16 秒 = 2 倍速步进 */
const PLAYER_HOLD_TICK_MS = 80;
const PLAYER_HOLD_SPEED = 2;
/** 鼠标单击 → 双击 的判定窗口（毫秒）：两次点击落在这个窗口内只触发双击动作，单击等窗口超时再触发 */
const PLAYER_MOUSE_DBL_MS = 280;

/** 当前生效键位：{ 动作 id: [code] }；settings.playerKeys 没写的动作沿用默认 */
function playerShortcutCodes(settings) {
  const over = settings && settings.playerKeys && typeof settings.playerKeys === "object" ? settings.playerKeys : {};
  const out = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    const own = over[act.id];
    const codes = Array.isArray(own) ? own.filter((c) => typeof c === "string" && c) : act.defaults.slice();
    out[act.id] = codes.slice(0, 4);
  }
  return out;
}

/** { code: 动作 id }；同一个键绑了多个动作时以动作表排前面的为准 */
function playerShortcutMap(settings) {
  const codes = playerShortcutCodes(settings);
  const map = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    for (const code of codes[act.id]) if (!map[code]) map[code] = act.id;
  }
  return map;
}

/** 这个键（KeyboardEvent.code）对应什么动作；没绑返回 "" */
function playerShortcutAction(code, settings) {
  if (!code) return "";
  return playerShortcutMap(settings)[String(code)] || "";
}

/** 键码的显示名：KeyP → P，Digit1 → 1，Space → 空格，ArrowLeft → ← */
function playerShortcutLabel(code) {
  const s = String(code || "");
  const beauty = {
    Space: "空格", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓",
    Enter: "回车", Escape: "Esc", Tab: "Tab", Backspace: "退格", Delete: "Delete",
    Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
  };
  if (beauty[s]) return beauty[s];
  if (/^Key[A-Z]$/.test(s)) return s.slice(3);
  if (/^Digit[0-9]$/.test(s)) return s.slice(5);
  if (/^Numpad/.test(s)) return "小键盘 " + s.slice(6);
  return s || "—";
}

/** 设置页显示用：某个动作当前的键位文案 */
function playerShortcutText(settings, actionId) {
  const codes = playerShortcutCodes(settings)[actionId] || [];
  return codes.length ? codes.map(playerShortcutLabel).join(" / ") : "（未绑定）";
}

/** 给某动作换一个新键：返回新的 playerKeys 对象（同一个键从其它动作里移除，避免一个键两用） */
function playerShortcutWithCode(prev, actionId, code) {
  if (!code || !PLAYER_SHORTCUT_ACTIONS.some((a) => a.id === actionId)) return prev || {};
  const cur = playerShortcutCodes({ playerKeys: prev || {} });
  const next = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    next[act.id] = act.id === actionId ? [String(code)] : (cur[act.id] || []).filter((c) => c !== code);
  }
  return next;
}

/** 清除某动作的键盘绑定（写一个显式空数组覆盖默认键位），其它动作不变 */
function playerShortcutClear(prev, actionId) {
  if (!PLAYER_SHORTCUT_ACTIONS.some((a) => a.id === actionId)) return prev || {};
  const cur = playerShortcutCodes({ playerKeys: prev || {} });
  const next = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    next[act.id] = act.id === actionId ? [] : (cur[act.id] || []);
  }
  return next;
}

/** 当前生效的鼠标手势：{ 动作 id: "click" | "dblclick" | "" }；settings.playerMouse 显式写过的覆盖默认 */
function playerMouseBindings(settings) {
  const over = settings && settings.playerMouse && typeof settings.playerMouse === "object" ? settings.playerMouse : {};
  const out = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    const own = over[act.id];
    const gesture = own === "click" || own === "dblclick" ? own : "";
    out[act.id] = Object.prototype.hasOwnProperty.call(over, act.id) ? gesture : (act.mouse || "");
  }
  return out;
}

/** 某个鼠标手势绑定到哪个动作；没绑返回 "" */
function playerMouseAction(gesture, settings) {
  if (gesture !== "click" && gesture !== "dblclick") return "";
  const map = playerMouseBindings(settings);
  for (const act of PLAYER_SHORTCUT_ACTIONS) if (map[act.id] === gesture) return act.id;
  return "";
}

/** 设置页显示用：某个动作当前的鼠标手势文案 */
function playerMouseText(settings, actionId) {
  const g = playerMouseBindings(settings)[actionId] || "";
  return g === "click" ? "单击" : g === "dblclick" ? "双击" : "（未绑定）";
}

/** 给某动作换一个鼠标手势：返回新的 playerMouse 对象（同一个手势从其它动作里移除，避免重复绑定） */
function playerMouseWithGesture(prev, actionId, gesture) {
  if ((gesture !== "click" && gesture !== "dblclick") || !PLAYER_SHORTCUT_ACTIONS.some((a) => a.id === actionId)) return prev || {};
  const cur = playerMouseBindings({ playerMouse: prev || {} });
  const next = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) {
    if (act.id === actionId) next[act.id] = gesture;
    else next[act.id] = cur[act.id] === gesture ? "" : cur[act.id];
  }
  return next;
}

/** 清除某动作的鼠标绑定（写显式 "" 覆盖默认），其它动作不变 */
function playerMouseClear(prev, actionId) {
  if (!PLAYER_SHORTCUT_ACTIONS.some((a) => a.id === actionId)) return prev || {};
  const cur = playerMouseBindings({ playerMouse: prev || {} });
  const next = {};
  for (const act of PLAYER_SHORTCUT_ACTIONS) next[act.id] = act.id === actionId ? "" : cur[act.id];
  return next;
}

/**
 * 鼠标单击 / 双击识别状态机：
 *  - 每次 click 先进入待定；在 delayMs（默认 280ms）内再来一次 click → 判定为双击，取消待定的单击，只触发一次 onGesture("dblclick")；
 *  - 窗口内没有第二次点击 → 超时后触发 onGesture("click")；
 *  - 浏览器自带 detail >= 3 的多余点击忽略；非左键忽略；同一个事件对象重复调用忽略。
 * 返回 { onClick, cancel, pending }。
 */
function createMouseClickRecognizer(opts) {
  const options = opts || {};
  const delay = Number(options.delayMs) > 0 ? Number(options.delayMs) : PLAYER_MOUSE_DBL_MS;
  let timer = null;
  let lastEv = null;
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const fire = (kind) => { try { if (typeof options.onGesture === "function") options.onGesture(kind); } catch (e) { /* ignore */ } };
  const onClick = (ev) => {
    if (ev === lastEv) return false;
    lastEv = ev;
    if (ev && typeof ev.button === "number" && ev.button !== 0) return false;
    const detail = ev && typeof ev.detail === "number" ? ev.detail : 0;
    if (detail >= 3) { clear(); return false; }
    if (detail === 2 || timer) { clear(); fire("dblclick"); return true; }
    timer = setTimeout(() => { timer = null; fire("click"); }, delay);
    return true;
  };
  return { onClick, cancel: clear, pending: () => !!timer };
}

/** 长按时的倍数：设置里只能选 1.5 / 2 / 3 / 4（默认 2） */
function playerHoldFactor(settings) {
  const n = Number(settings && settings.playerHoldRate);
  return n === 1.5 || n === 2 || n === 3 || n === 4 ? n : PLAYER_HOLD_SPEED;
}

/** 长按方向键倍速播放的总开关（默认开） */
function playerHoldSeekOn(settings) {
  return !(settings && settings.playerHoldSeek === false);
}

/** 长按时的临时倍速 / 快退速度：当前倍速 × 倍数，封顶 8x */
function holdPlayRate(rate, factor) {
  const cur = Number(rate) > 0 ? Number(rate) : 1;
  const f = Number(factor) > 0 ? Number(factor) : PLAYER_HOLD_SPEED;
  return Math.min(8, Math.max(1, Math.round(cur * f * 100) / 100));
}

/** 把事件还原成 KeyboardEvent.code（旧内核 / 合成事件可能没有 code） */
function keyCodeOf(ev) {
  if (!ev) return "";
  if (ev.code) return String(ev.code);
  const k = String(ev.key || "");
  if (k === " ") return "Space";
  if (/^[a-zA-Z]$/.test(k)) return "Key" + k.toUpperCase();
  if (/^[0-9]$/.test(k)) return "Digit" + k;
  return k;
}

/** 给 Obsidian scope.register 用的按键名（字母小写、空格是 " "、方向键原名） */
function keyScopeName(code) {
  const s = String(code || "");
  if (/^Key[A-Z]$/.test(s)) return s.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(s)) return s.slice(5);
  if (/^Numpad[0-9]$/.test(s)) return s.slice(6);
  if (s === "Space") return " ";
  return s;
}

/**
 * 播放器键盘的公共状态机：
 *  - 普通动作（播放暂停 / 音量 / 静音 / 全屏）：按一次执行一次，忽略系统自动重复
 *  - 后退 / 前进键：按下立刻单步跳 5 秒；继续按住超过 delayMs 进入长按（onHoldStart("back"|"forward")），
 *    松开当前键或 cancel() 时结束（onHoldEnd）；系统自动重复的 keydown 一律忽略。
 * 返回 { onKeyDown, onKeyUp, cancel, isHolding, heldAction }。
 */
function createPlayerKeys(opts) {
  const options = opts || {};
  const delay = Number(options.delayMs) > 0 ? Number(options.delayMs) : PLAYER_HOLD_DELAY_MS;
  let pending = "";
  let timer = null;
  let holding = "";
  let lastHandledEv = null;
  const stopHold = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (holding) {
      const dir = holding;
      holding = "";
      try { if (typeof options.onHoldEnd === "function") options.onHoldEnd(dir); } catch (e) { /* ignore */ }
    }
    pending = "";
  };
  const isText = (ev) => {
    const t = ev && ev.target;
    if (!t) return false;
    const tag = t.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!t.isContentEditable;
  };
  const markHandled = (ev) => {
    lastHandledEv = ev;
    try { ev.__vnsKeyHandled = true; } catch (e) { /* ignore */ }
  };
  const onKeyDown = (ev) => {
    if (!ev) return false;
    if (ev === lastHandledEv || ev.__vnsKeyHandled) return true;
    if (isText(ev)) return false;
    const code = keyCodeOf(ev);
    if (!code) return false;
    const action = typeof options.actionOf === "function" ? options.actionOf(code) : "";
    if (!action) return false;
    try { ev.preventDefault(); } catch (e) { /* ignore */ }
    if (ev.repeat) { markHandled(ev); return true; }
    if (action === "seekBack" || action === "seekForward") {
      stopHold();
      pending = action;
      markHandled(ev);
      try { if (typeof options.onAction === "function") options.onAction(action, ev); } catch (e) { /* ignore */ }
      const holdOn = typeof options.holdEnabled === "function" ? !!options.holdEnabled() : options.holdEnabled !== false;
      if (holdOn) {
        timer = setTimeout(() => {
          timer = null;
          if (pending !== action) return;
          holding = action === "seekForward" ? "forward" : "back";
          try { if (typeof options.onHoldStart === "function") options.onHoldStart(holding); } catch (e) { /* ignore */ }
        }, delay);
      }
      return true;
    }
    markHandled(ev);
    stopHold();
    try { if (typeof options.onAction === "function") options.onAction(action, ev); } catch (e) { /* ignore */ }
    return true;
  };
  const onKeyUp = (ev) => {
    if (!pending && !holding) return false;
    const code = keyCodeOf(ev);
    const action = typeof options.actionOf === "function" ? options.actionOf(code) : "";
    if (action !== pending && !(holding && ((holding === "forward" && action === "seekForward") || (holding === "back" && action === "seekBack")))) return false;
    try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (e) { /* ignore */ }
    stopHold();
    return true;
  };
  return {
    onKeyDown, onKeyUp,
    cancel: stopHold,
    isHolding: () => !!holding,
    heldAction: () => pending || (holding === "forward" ? "seekForward" : holding === "back" ? "seekBack" : ""),
  };
}
