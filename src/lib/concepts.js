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
  // 控制字符（\u0000-\u001f）要从文件名/术语里清掉：故意匹配控制字符
  // eslint-disable-next-line no-control-regex -- 需要匹配控制字符才能在生成文件名/术语时把它们清掉
  let s = String(term || "").replace(/[\u0000-\u001f]/g, "").trim();
  s = s.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").replace(/-{2,}/g, "-").replace(/^[.\s-]+|[.\s-]+$/g, "").trim();
  if (!s) s = "未命名概念";
  if (s.length > 60) s = s.slice(0, 60).trim().replace(/[.\s-]+$/g, "") || "未命名概念";
  return s;
}

/** 清理术语：去首尾空白 / markdown 标记 / 括号 / 结尾冒号 */
function conceptCleanTerm(s) {
  let t = String(s || "").replace(/\s+/g, " ").trim();
  t = t.replace(/^[*_`]+|[*_`]+$/g, "").trim();
  // 只有整段被括号 / 方括号包住时才剥外层；合法的「临界点（critical point）」不能把右括号吃掉
  let m;
  if ((m = /^【(.+)】$/.exec(t)) || (m = /^\[(.+)\]$/.exec(t)) || (m = /^（(.+)）$/.exec(t))) t = m[1].trim();
  return t.replace(/[：:]$/, "").trim();
}

/**
 * 解析一行概念条目（需带列表标记 - / * / + 或 1. / 1、）：
 * 支持 `- **术语**：解释`、`- **术语：**解释`、`- 术语：解释`、`1. 【术语】解释` 等写法。
 */
const CONCEPT_MARK_RE = /^(?:[-*+]|\d+[.)])\s+|^\d+、\s*/;

function parseConceptLine(line) {
  const raw = String(line || "").trim();
  if (!CONCEPT_MARK_RE.test(raw)) return null;
  const body = raw.replace(CONCEPT_MARK_RE, "").trim();
  if (!body) return null;
  let term;
  let desc;
  let m;
  if ((m = /^\*\*(.+?)\*\*\s*[：:]\s*(.+)$/.exec(body))) { term = m[1]; desc = m[2]; }
  else if ((m = /^\*\*(.+?[：:])\*\*\s*(.+)$/.exec(body))) { term = m[1]; desc = m[2]; }
  else if ((m = /^【(.+?)】\s*[：:]?\s*(.+)$/.exec(body))) { term = m[1]; desc = m[2]; }
  else if ((m = /^(.+?)\s*[：:]\s*(.+)$/.exec(body))) { term = m[1]; desc = m[2]; }
  else return null;
  term = conceptCleanTerm(term);
  desc = String(desc || "").trim().replace(/^\*\*|\*\*$/g, "").trim();
  // 「**属性: 值**：解释」这类冒号在术语里的：术语取冒号前，冒号后的值并回解释
  const cm = /[：:]/.exec(term);
  if (cm && cm.index > 0) {
    const rest = term.slice(cm.index + 1).trim();
    term = term.slice(0, cm.index).trim();
    if (rest) desc = rest + "：" + desc;
  }
  if (!term || !desc || term.length > 60) return null;
  return { term, desc };
}

/**
 * 从笔记正文抽 `## 关键概念` / `## 概念`（兼容 核心概念 / 标题后冒号）小节里的概念条目。
 * 同一条笔记里重复的术语只留第一条；没有该小节返回空数组。
 */
function extractConcepts(text) {
  const norm = String(text || "").replace(/\r\n/g, "\n");
  const m = /^##[ \t]*(?:关键|核心|主要)?概念[ \t]*[：:]?[ \t]*\n([\s\S]*?)(?=^##[ \t]|(?![\s\S]))/m.exec(norm);
  if (!m) return [];
  const out = [];
  const seen = new Set();
  for (const line of m[1].split("\n")) {
    const parsed = parseConceptLine(line);
    if (!parsed) continue;
    const key = conceptNormKey(parsed.term);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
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

/** 概念索引页（MOC）：当前概念按出现次数降序；可选 archived（已不再出现的旧词条，只列出不删文件） */
function conceptIndexMarkdown(rows, opts) {
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r && r.term && r.path).slice().sort((a, b) =>
    (Number(b.count) || 0) - (Number(a.count) || 0) ||
    String(a.term).localeCompare(String(b.term), "zh-Hans-CN"));
  const archived = (Array.isArray(opts && opts.archived) ? opts.archived : []).filter((r) => r && r.term && r.path)
    .slice().sort((a, b) => String(a.term).localeCompare(String(b.term), "zh-Hans-CN"));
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
  if (archived.length) {
    lines.push("", "## 不再出现的旧词条（文件保留，未删除）", "");
    for (const r of archived) {
      const link = `[[${String(r.path).replace(/\.md$/i, "")}|${String(r.term)}]]`;
      lines.push(`- ${link}（上次来自 ${Number(r.count) || 1} 篇）`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

module.exports = { conceptNormKey, conceptSafeName, conceptCleanTerm, parseConceptLine, extractConcepts, conceptNoteMarkdown, conceptIndexMarkdown };
