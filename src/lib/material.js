/* 喂给模型的素材预算与挑选（纯函数）。
 * 从 src/modules/10-utils.js / 11-utils-small.js 抽到 lib，纳入 tsc --checkJs 类型检查；行为不变。 */

/** 笔记长度 → max_tokens。默认 standard 等于老版本写死的 6000，选别的才有差别 */
function noteMaxTokens(settings) {
  const map = { short: 2500, standard: 6000, deep: 9000 };
  return map[String((settings && settings.noteLen) || "standard")] || 6000;
}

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
  const m = String(settings.cheapModel || "").trim();
  return m || fallback;
}

module.exports = {
  noteMaxTokens, materialBlocks, scoreMaterialBlock, pickStructuredBlocks, pickUniformBlocks, collapseRepeats, budgetMaterial, noteTemperature, cheapModel,
};
