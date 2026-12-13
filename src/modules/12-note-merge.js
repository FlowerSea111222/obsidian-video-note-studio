/* 笔记原地更新 / Canvas 复用 / 分集标识 / 字幕文件名 —— 全是纯函数。
   模块按文件名排序拼进产物（与其它 modules 共用同一作用域，所以这里不写 module.exports），
   测试通过 src/main.js 末尾的 __internals 拿到这些函数。 */

/** 插件生成区段的起止标记：原地更新只碰这两行之间，标记外的内容一行不动 */
const AUTO_MARK_START = "<!-- vns:auto:start -->";
const AUTO_MARK_END = "<!-- vns:auto:end -->";
/** Canvas 里由插件生成的节点 / 连线用这个前缀，便于「只换插件那部分、保留用户白板」 */
const CANVAS_PLUGIN_PREFIX = "vns-auto-";

/**
 * 缓存 / 字幕的键：B 站第 1 集沿用「bvid」老键（现有 panels/ 缓存不失效），
 * 第 2 集起加 -p{n}，各集的字幕与概要互不串。
 */
function linkCacheKey(link) {
  const raw = (link && (link.id || link.url)) || "x";
  const page = link && link.kind === "bilibili" ? Math.max(1, Math.floor(Number(link.page) || 1)) : 1;
  const base = String(raw).replace(/[^0-9A-Za-z_-]/g, "_").slice(0, 92);
  return page > 1 ? `${base}-p${page}` : base;
}

/** 字幕文件路径（与 panels/ 同一套键，放在 .vns/subs） */
function subtitleFileName(link) {
  return `${linkCacheKey(link)}.vtt`;
}

/** 分集标题：第 2 集起在标题后补 P{n}，一集一篇笔记时文件名不会互相顶掉 */
function pageScopedTitle(title, page) {
  const t = String(title || "").trim();
  const p = Math.max(1, Math.floor(Number(page) || 1));
  return p > 1 ? `${t} P${p}` : t;
}

/** frontmatter 结束位置（含结束的 --- 行与随后的换行）；没有 frontmatter 返回 0 */
function frontmatterEnd(text) {
  const s = String(text || "");
  if (!s.startsWith("---")) return 0;
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/.exec(s);
  return m ? m[0].length : 0;
}

/** 把插件生成的正文包进标记；已经包过就原样返回，避免重复套娃 */
function wrapAutoBlock(body) {
  const inner = String(body || "").trim();
  if (inner.indexOf(AUTO_MARK_START) >= 0 && inner.indexOf(AUTO_MARK_END) >= 0) return inner;
  return `${AUTO_MARK_START}\n${inner}\n${AUTO_MARK_END}`;
}

/** 取出自动区段：{ start, end, inner }；没有完整标记时返回 null */
function autoRegionOf(text) {
  const s = String(text || "");
  const i = s.indexOf(AUTO_MARK_START);
  if (i < 0) return null;
  const j = s.indexOf(AUTO_MARK_END, i + AUTO_MARK_START.length);
  if (j < 0) return null;
  return { start: i, end: j + AUTO_MARK_END.length, inner: s.slice(i + AUTO_MARK_START.length, j) };
}

/**
 * 原地更新笔记：只替换标记区段，标记外一行不碰。
 *  - replace：已有完整标记 → 换掉中间那段（手写段落原样保留）
 *  - insert ：旧笔记 / 手写笔记没有标记 → 在 frontmatter 之后插入新块，原内容整体留在下方
 *  - create ：空文件 → 直接给块
 * 返回 { text, mode }，mode 用于给用户一句提示（replace 时静默）。
 */
function mergeAutoRegion(existing, autoBlock) {
  const old = String(existing || "");
  const block = String(autoBlock || "");
  const region = autoRegionOf(old);
  if (region) {
    return { text: old.slice(0, region.start) + block + old.slice(region.end), mode: "replace" };
  }
  if (!old.trim()) return { text: block, mode: "create" };
  const head = old.slice(0, frontmatterEnd(old));
  const rest = old.slice(head.length).replace(/^\r?\n+/, "");
  const gap = head ? (/\n$/.test(head) ? "" : "\n") : "";
  return { text: `${head}${gap}${block}\n\n${rest}`, mode: "insert" };
}

/** 从笔记全文里剥掉自动区段（备份 / 差异对比用；标记本身也去掉） */
function stripAutoRegion(text) {
  const region = autoRegionOf(text);
  if (!region) return String(text || "");
  const s = String(text || "");
  return (s.slice(0, region.start) + s.slice(region.end)).replace(/\n{3,}/g, "\n\n");
}

function isPluginCanvasNode(node) {
  return !!node && typeof node.id === "string" && node.id.indexOf(CANVAS_PLUGIN_PREFIX) === 0;
}

/**
 * 复用同一张画布：只换插件生成的节点 / 连线，用户加的节点与已有坐标全部保留。
 * 插件那一列整体挪到用户节点左侧（用户节点最小 x 再往左 420），避免叠在一起。
 * 没有用户节点时坐标保持原样（新画布 = 插件节点的原布局）。
 */
function mergeCanvas(existing, pluginNodes, pluginEdges) {
  const data = existing && typeof existing === "object" && Array.isArray(existing.nodes)
    ? existing
    : { nodes: [], edges: [] };
  const userNodes = data.nodes.filter((n) => !isPluginCanvasNode(n));
  const userEdges = (Array.isArray(data.edges) ? data.edges : [])
    .filter((e) => !(e && typeof e.id === "string" && e.id.indexOf(CANVAS_PLUGIN_PREFIX) === 0));
  const shift = userNodes.length
    ? Math.min(...userNodes.map((n) => Number(n && n.x) || 0)) - 420
    : 0;
  const nodes = (pluginNodes || []).map((n) => Object.assign({}, n, { x: (Number(n.x) || 0) + shift }));
  return { nodes: nodes.concat(userNodes), edges: (pluginEdges || []).concat(userEdges) };
}

/* 导出走 src/main.js 的 __internals（见文件末尾） */
