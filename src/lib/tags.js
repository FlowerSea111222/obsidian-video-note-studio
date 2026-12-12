// 笔记自动标签：纯函数，便于单测（不依赖 obsidian）

/** 链接类型 → 稳定的平台标签（不花 token，用来筛「我的所有 B站笔记」） */
function platformTag(link) {
  const k = String((link && link.kind) || "").toLowerCase();
  return ({
    bilibili: "B站", youtube: "YouTube", douyin: "抖音",
    netdisk: "网盘", weixin: "公众号", web: "网页",
    file: "本地文件", direct: "直链",
  })[k] || "";
}

/**
 * 把模型「## 标签」小节整理成能直接写进 frontmatter 的标签：
 * 去列表符号 / # 号 / 引号，空格换 -，丢掉过短的与「视频/笔记」这类泛词，去重后封顶 limit 个。
 */
function normalizeTags(text, limit) {
  const out = [];
  for (const raw of String(text || "").split(/\r?\n|[,，、;；]/)) {
    let s = String(raw).trim()
      .replace(/^[-*•\d.、\s]+/, "")
      .replace(/^#+/, "")
      .replace(/[`"'“”‘’]/g, "")
      .trim();
    s = s.replace(/\s+/g, "-").replace(/[:：/\\]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
    if (s.length < 2 || s.length > 18) continue;
    if (/^(videos?|视频|笔记|分享|内容|其他|更多)$/i.test(s)) continue;
    out.push(s);
  }
  const seen = new Set();
  const uniq = [];
  for (const one of out) {
    const key = one.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(one);
    if (uniq.length >= (limit || 6)) break;
  }
  return uniq;
}

module.exports = { platformTag, normalizeTags };
