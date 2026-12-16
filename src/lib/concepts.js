// 概念词条 / 知识图谱（1.9.22）纯函数：从视频笔记的「关键概念 / 概念」小节抽条目，
// 汇总成词条笔记和概念索引。不依赖 Obsidian / this，可单测。

/** 概念归一化键：去首尾空白与 markdown 标记、小写、空白折叠 */
function conceptNormKey(term) {
  return String(term || "")
    .replace(/\s+/g, " ")
    .replace(/^[#*\s]+|[#*\s]+$/g, "")
    .trim()
    .toLowerCase();
}

/** 概念词条文件名：Windows/Obsidian 不允许的字符换成短横线，限 60 字 */
function conceptSafeName(term) {
  let s = String(term || "").replace(/[\u0000-\u001f]/g, "").trim();
  s = s.replace(/[\\/:*?"<>|#^\[\]]/g, "-").replace(/\s+/g, " ").replace(/-{2,}/g, "-").replace(/^[.\s-]+|[.\s-]+$/g, "").trim();
  if (!s) s = "未命名概念";
  if (s.length > 60) s = s.slice(0, 60).trim().replace(/[.\s-]+$/g, "") || "未命名概念";
  return s;
}

/**
 * 从笔记正文抽 `## 关键概念` / `## 概念` 小节里的 `- **术语**：解释` 条目。
 * 同一条笔记里重复的术语只留第一条；没有该小节返回空数组。
 */
function extractConcepts(text) {
  const norm = String(text || "").replace(/\r\n/g, "\n");
  const m = /^##[ \t]*(?:关键)?概念[ \t]*\n([\s\S]*?)(?=^##[ \t]|(?![\s\S]))/m.exec(norm);
  if (!m) return [];
  const out = [];
  const seen = new Set();
  for (const line of m[1].split("\n")) {
    const mm = /^\s*[-*]\s*\*{0,2}([^：:*\n]{1,60}?)\*{0,2}\s*[：:]\s*(.+)$/.exec(line);
    if (!mm) continue;
    const term = String(mm[1]).trim();
    const desc = String(mm[2]).trim();
    if (!term || !desc) continue;
    const key = conceptNormKey(term);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ term, desc });
  }
  return out;
}

/** 概念词条正文（markdown）：出现过的笔记列表，按笔记标题排序 */
function conceptNoteMarkdown(term, entries) {
  const list = (Array.isArray(entries) ? entries : []).filter((e) => e && e.path).slice().sort((a, b) =>
    String(a.title || a.path || "").localeCompare(String(b.title || b.path || ""), "zh-Hans-CN") ||
    String(a.path || "").localeCompare(String(b.path || "")));
  const lines = [
    "---",
    "tags:",
    "  - concept",
    "  - 知识图谱",
    "---",
    "",
    `# ${String(term || "未命名概念").trim()}`,
    "",
    `> 汇总自 ${list.length} 篇视频笔记。由「Video Note Studio：生成概念词条」生成，重新生成会覆盖。`,
    "",
    "## 出现过的笔记",
    "",
  ];
  for (const e of list) {
    const link = `[[${String(e.path).replace(/\.md$/i, "")}|${String(e.title || e.path)}]]`;
    const desc = String(e.desc || "").replace(/\s+/g, " ").trim();
    lines.push(`- ${link}${desc ? "：" + desc : ""}`);
  }
  lines.push("");
  return lines.join("\n");
}

/** 概念索引页（MOC）：全部概念按出现次数降序、同次数按名称排 */
function conceptIndexMarkdown(rows, opts) {
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r && r.term && r.path).slice().sort((a, b) =>
    (Number(b.count) || 0) - (Number(a.count) || 0) ||
    String(a.term).localeCompare(String(b.term), "zh-Hans-CN"));
  const notes = Number(opts && opts.notes) || 0;
  const lines = [
    "---",
    "tags:",
    "  - moc",
    "  - concept",
    "---",
    "",
    "# 概念索引",
    "",
    `共 ${list.length} 个概念${notes ? `，来自 ${notes} 篇视频笔记` : ""}。由「Video Note Studio：生成概念词条」自动生成，重新生成会覆盖。`,
    "",
  ];
  for (const r of list) {
    const link = `[[${String(r.path).replace(/\.md$/i, "")}|${String(r.term)}]]`;
    lines.push(`- ${link}（${Number(r.count) || 1}）`);
  }
  lines.push("");
  return lines.join("\n");
}

module.exports = { conceptNormKey, conceptSafeName, extractConcepts, conceptNoteMarkdown, conceptIndexMarkdown };
