// 纯文本工具：不依赖 Obsidian、不依赖 this，可以单独 require 和单独测试。
// 从 src/main.js 抽出来只是拆文件，行为与原来逐字一致。

function pad2(n) { return String(n).padStart(2, "0"); }

/** 把模型返回的 Markdown 拆成「概要 / 要点」两段 */
function splitSummary(md) {
  const src = String(md || "");
  const grab = (name) => {
    const re = new RegExp(`##\\s*${name}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`);
    const m = src.match(re);
    return m ? m[1].trim() : "";
  };
  let overview = grab("概要");
  let points = grab("要点");
  // 模型没按格式来时，整体当作概要
  if (!overview && !points && src.trim()) overview = src.trim();
  return { overview, points };
}

/** 把深度笔记的 Markdown 按 ## 标题切成若干节（get(name) 取内容，缺省返回空串） */
function splitSections(md) {
  const src = String(md || "").replace(/\r\n/g, "\n");
  const order = [];
  const map = {};
  const headingRe = /^##\s+(.+?)\s*$/;
  let fence = "";
  let last = null;
  let buf = [];
  const flush = () => {
    if (last !== null) map[last] = buf.join("\n").trim();
    buf = [];
  };
  for (const line of src.split("\n")) {
    const f = /^\s*(```+|~~~+)/.exec(line);
    if (f) {
      const marker = f[1][0] === "`" ? "```" : "~~~";
      if (!fence) fence = marker;
      else if (marker === fence) fence = "";
    }
    // 代码块里的「## 」不是小节标题，整段留在当前小节里
    if (!fence) {
      const m = headingRe.exec(line);
      if (m) {
        flush();
        last = m[1].trim();
        order.push(last);
        continue;
      }
    }
    if (last !== null) buf.push(line);
  }
  flush();
  return {
    order,
    map,
    get(...names) {
      for (const n of names) if (map[n]) return map[n];
      return "";
    },
  };
}

/** 纯函数：收藏夹走页面兜底时，拿到的条数少于夹总数就提示「可能不全」 */
function favCapHint(inFolder, via, total, loaded) {
  if (!inFolder || via !== "tap") return "";
  const t = Number(total) || 0;
  const n = Number(loaded) || 0;
  if (!t || n >= t) return "";
  return `（页面兜底只拿到 ${n} 条，可能不全；点「加载更多」可再试）`;
}

function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

function slug(name) {
  return String(name || "untitled")
    .replace(/[\\/:*?"<>|#^\[\]\r\n\t]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 80) || "untitled";
}

function fmValue(v) {
  if (v === null || v === undefined) return '""';
  // 双引号 YAML 里反斜杠是转义符：Windows 路径、标题里的 \ 必须转义，否则 frontmatter 解析失败
  const s = String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ");
  return `"${s}"`;
}

/** 字幕行去重：丢掉空行和「和上一行一样」的行（相邻两帧掩码略有差异时会重复） */
function dedupeSubtitleRows(rows) {
  const out = [];
  let last = "";
  for (const r of rows || []) {
    const line = String((r && r[1]) || "").trim();
    if (!line || line === last) continue;
    last = line;
    out.push([Number(r[0]) || 0, line]);
  }
  return out;
}

/**
 * 字幕行清洗：模型/OCR 常给「- 无」「no subtitle」这类占位，还会在中文之间插空格。
 * 空串表示这帧没有字幕。
 */
function cleanSubtitleLine(text) {
  let s = String(text || "").replace(/\r/g, "").trim();
  s = s.replace(/^[-*>\s]+/, "").trim();
  if (!s) return "";
  if (/^(?:-|—|无|没有|无字幕|暂无|none|n\/a|no subtitles?)[\s。.!！]*$/i.test(s)) return "";
  s = s.replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, "$1");
  return s.replace(/\s+/g, " ").trim().slice(0, 160);
}

function headingOf(name) { return String(name == null ? "" : name).replace(/[#\[\]|]/g, "").slice(0, 60); }

module.exports = {
  pad2, splitSummary, splitSections, fmtTime, slug, fmValue,
  dedupeSubtitleRows, cleanSubtitleLine, headingOf, favCapHint,
};
