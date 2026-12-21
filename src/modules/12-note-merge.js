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

/** 估算 Canvas 文本节点的渲染高度：CJK 按全宽、ASCII 按半宽折行；宁高勿低，避免长文被节点裁掉 */
function canvasTextHeight(text, width) {
  const w = Math.max(220, Number(width) || 360);
  // 节点左右 padding(13×2) + 滚动条槽 + 边框，再留一点余量，按最窄可用宽度折行
  const usable = Math.max(140, w - 74);
  let height = 0;
  let bodyLines = 0;
  let gaps = 0;
  let seen = false;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { if (seen) gaps += 1; continue; }
    seen = true;
    const heading = /^#{1,3}\s+/.test(line);
    const s = heading ? line.replace(/^#{1,3}\s+/, "") : line;
    let used = 0;
    let lines = 1;
    for (const ch of s) {
      const code = ch.codePointAt(0);
      let gw;
      if (code === 0x20) gw = 4.6;
      else if (code <= 0x7f) gw = 8.6;
      else if (code < 0x1100) gw = 9.2;
      else gw = 16;
      if (used > 0 && used + gw > usable) { lines += 1; used = gw; }
      else used += gw;
    }
    if (heading) height += lines * 38 + 12;
    else bodyLines += lines;
  }
  height += bodyLines * 24 + gaps * 12 + 34;
  return Math.max(108, Math.ceil(height * 1.04));
}

/**
 * 自动拆解 Canvas 的布局：
 * 标题/概要在左列，要点在右列；每条连线都从根节点右侧连到要点左侧，
 * 只走两列中间的空白走廊，不会穿过或压在内容框下面。
 */
function buildCanvasLayout(opts) {
  const o = opts || {};
  const title = String(o.title || "未命名");
  const summary = String(o.summary || "");
  const bullets = Array.isArray(o.bullets) ? o.bullets.map((b) => String(b || "")).filter(Boolean) : [];
  const nextId = typeof o.idFactory === "function"
    ? o.idFactory
    : () => `${CANVAS_PLUGIN_PREFIX}${Math.random().toString(36).slice(2, 10)}`;
  const nodeWidth = 360;
  const columnGap = 180;   // 左右两列之间的连线走廊
  const bulletGap = 28;    // 右侧要点之间的垂直间距
  const rootText = `# ${title}${summary ? `\n\n${summary}` : ""}`;
  const root = {
    id: nextId(), type: "text", text: rootText,
    x: 0, y: 0, width: nodeWidth,
    height: canvasTextHeight(rootText, nodeWidth), color: "4",
  };
  const nodes = [root];
  const edges = [];
  const bulletX = nodeWidth + columnGap;
  let y = 0;
  for (const raw of bullets) {
    const text = String(raw).slice(0, 700);
    const node = {
      id: nextId(), type: "text", text,
      x: bulletX, y, width: nodeWidth,
      height: canvasTextHeight(text, nodeWidth), color: "1",
    };
    nodes.push(node);
    edges.push({ id: nextId(), fromNode: root.id, toNode: node.id, fromSide: "right", toSide: "left" });
    y += node.height + bulletGap;
  }
  const columnHeight = y > 0 ? y - bulletGap : 0;
  // 根节点在右列整体高度上垂直居中，连线长度更均衡；根比整列还高时自然向上延伸
  root.y = Math.round((columnHeight - root.height) / 2);
  return { nodes, edges };
}

/**
 * 复用同一张画布：只换插件生成的节点 / 连线，用户加的节点与已有坐标全部保留。
 * 插件整块（两列布局 + 连线走廊）挪到最左用户节点的左侧，中间留 160px，避免叠在一起。
 * 没有用户节点时坐标保持原样（新画布 = 插件节点的原布局）。
 */
function mergeCanvas(existing, pluginNodes, pluginEdges) {
  const data = existing && typeof existing === "object" && Array.isArray(existing.nodes)
    ? existing
    : { nodes: [], edges: [] };
  const userNodes = data.nodes.filter((n) => !isPluginCanvasNode(n));
  const userEdges = (Array.isArray(data.edges) ? data.edges : [])
    .filter((e) => !(e && typeof e.id === "string" && e.id.indexOf(CANVAS_PLUGIN_PREFIX) === 0));
  const plugin = Array.isArray(pluginNodes) ? pluginNodes : [];
  let shift = 0;
  if (userNodes.length && plugin.length) {
    const userLeft = Math.min(...userNodes.map((n) => Number(n && n.x) || 0));
    const pluginRight = Math.max(...plugin.map((n) => (Number(n && n.x) || 0) + (Number(n && n.width) || 0)));
    // 按插件整块的最右边缘算，而不是按左边缘：右列要点也要留在用户节点左边
    shift = Math.round(userLeft - 160 - pluginRight);
  }
  const nodes = plugin.map((n) => Object.assign({}, n, { x: (Number(n && n.x) || 0) + shift }));
  return { nodes: nodes.concat(userNodes), edges: (pluginEdges || []).concat(userEdges) };
}

/**
 * 解析设置里的「自定义 Frontmatter」：每行 `键: 值`（也接受 `键=值`）。
 * 返回 [[key, value], ...]，同名键只取第一条，非法键/空行/注释行忽略。
 */
function parseExtraFrontmatter(text) {
  const out = [];
  const seen = new Set();
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = String(raw || "").trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.search(/[:=]/);
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    const val = line.slice(i + 1).trim();
    if (!/^[\w\u4e00-\u9fff][\w\u4e00-\u9fff.-]*$/.test(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([key, val]);
  }
  return out;
}

/* 导出走 src/main.js 的 __internals（见文件末尾） */
