// Video Note Studio —— UI 硬规则守卫（DESIGN-SYSTEM.md §0）
// 运行: npm run lint:ui
// 纯静态检查，不启动 Obsidian。只检查「规则能被机器判定的部分」：
//   R1 写死颜色（内容画布白名单之外）
//   R3 emoji / 符号字符当图标
//   R4 !important（只允许出现在「减少动效」无障碍块内）
//   R5 布局属性做过渡（width / height / top / left …）
//   R6 --vns-* token 必须声明在 body 且有引用；引用的 token 必须已声明
//   R7 纯图标按钮（clickable-icon）必须有 title 或 aria-label
//   R8 自绘可点 div 必须可聚焦（tabIndex / role / 换成 button）
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
// 样式源码在 src/styles.css；根目录 styles.css 是 build.mjs 压出的产物（按源码做静态检查）
const cssRaw = fs.readFileSync(path.join(ROOT, "src", "styles.css"), "utf8").replace(/\r\n/g, "\n");
const { readLogicalSource } = require("../tests/logical-src.cjs");
const jsRaw = readLogicalSource().src;

let fail = 0;
const failAt = (rule, file, line, msg) => {
  fail += 1;
  console.log(`FAIL ${rule} ${file}:${line} ${msg}`);
};
const lineOf = (text, idx) => text.slice(0, idx).split("\n").length;

/* ---------- R1 写死颜色 ---------- */
// 内容画布：视频舞台、PDF 页面、封面角标、压在黑底上的控制条——与主题明暗无关
const CANVAS = [
  "vns-stage", "vns-video", "vns-player-msg", "vns-ctl-", "vns-vtrack", "vns-pdf-page",
  "vns-fav-thumb", "vns-fav-dur", "vns-fav-tagtype", "vns-fav-donetag", "vns-login-qr",
  "vns-webview-hint", "vns-note-prog", "vns-empty", "vns-douyin-frame", "vns-wv-",
  "vns-player", "vns-ctl", "vns-fav-frame", "vns-note-", "vns-pulse-icon",
  "vns-pdf-notext", "vns-pdf-selbar", "vns-env-dot",
];
{
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  const noComments = cssRaw.replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, " "));
  while ((m = ruleRe.exec(noComments))) {
    const selector = m[1].trim().split("\n").pop().trim();
    if (selector.startsWith("@") || selector === "body" || CANVAS.some((k) => selector.includes(k))) continue;
    for (const decl of m[2].split("\n")) {
      if (/#[0-9a-fA-F]{3,8}\b/.test(decl) || /rgba?\(\s*\d/.test(decl)) {
        failAt("R1", "styles.css", lineOf(noComments, m.index + m[0].indexOf(decl)), `${selector.slice(0, 40)} { ${decl.trim().slice(0, 50)} }`);
      }
    }
  }
}

/* ---------- R3 emoji 当图标 ---------- */
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}]/u;   // 不含 ✓ ✕ 等符号：环境体检的色点字形兜底靠它们
{
  cssRaw.split("\n").forEach((l, i) => {
    if (/content:\s*["'][^"']*["']/.test(l) && EMOJI_RE.test(l)) failAt("R3", "styles.css", i + 1, l.trim().slice(0, 60));
  });
  jsRaw.split("\n").forEach((l, i) => {
    if (/setIcon|setCtlIcon/.test(l) && EMOJI_RE.test(l)) failAt("R3", "src/main.js", i + 1, l.trim().slice(0, 60));
  });
}

/* ---------- R4 !important ---------- */
{
  // 已知例外：阅读模式用 !important 隔离 Obsidian 主题（选择器含 .vns-reader，见 DESIGN-SYSTEM §12 待重构项）
  const ALLOW_IMPORTANT = /vns-reader/;
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = ruleRe.exec(cssRaw))) {
    const selector = m[1].trim().split("\n").pop().trim();
    const reduced = /prefers-reduced-motion/.test(cssRaw.slice(Math.max(0, m.index - 400), m.index + m[1].length));
    if (reduced || ALLOW_IMPORTANT.test(selector)) continue;
    if (/!important/.test(m[2])) failAt("R4", "styles.css", lineOf(cssRaw, m.index), `${selector.slice(0, 50)} { … !important }`);
  }
}

/* ---------- R5 布局属性过渡 ---------- */
{
  const noComments = cssRaw.replace(/\/\*[\s\S]*?\*\//g, "");
  noComments.split("\n").forEach((l, i) => {
    if (!/^\s*transition\s*:/.test(l)) return;
    const v = l.slice(l.indexOf(":") + 1);
    if (/\b(width|height|top|left|right|bottom|margin|padding)\b/.test(v)) {
      failAt("R5", "styles.css", i + 1, l.trim().slice(0, 60));
    }
  });
}

/* ---------- R6 token ---------- */
{
  const bodyBlock = (cssRaw.match(/\nbody\s*\{[^}]*\}/) || [""])[0];
  const declaredInBody = new Set([...bodyBlock.matchAll(/(--vns-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const declaredAnywhere = new Set([...cssRaw.matchAll(/(--vns-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set();
  for (const re of [/var\(\s*(--vns-[a-z0-9-]+)/g]) {
    for (const m of cssRaw.matchAll(re)) used.add(m[1]);
    for (const m of jsRaw.matchAll(re)) used.add(m[1]);
  }
  for (const m of jsRaw.matchAll(/setProperty\(\s*["'](--vns-[a-z0-9-]+)["']/g)) used.add(m[1]);
  // 运行时由 JS setProperty 注入到元素上的 token（阅读器字号/宽度），不在 body 里声明
  const RUNTIME_TOKENS = new Set(["--vns-reader-font", "--vns-reader-width", "--vns-statusbar"]);
  for (const t of used) if (!declaredAnywhere.has(t) && !RUNTIME_TOKENS.has(t)) failAt("R6", "styles.css", 0, `引用了未声明的 token：${t}`);
  for (const t of declaredAnywhere) {
    if (!declaredInBody.has(t)) failAt("R6", "styles.css", 0, `token 没有声明在 body 块：${t}（DESIGN-SYSTEM §2.1）`);
    if (!used.has(t)) failAt("R6", "styles.css", 0, `声明后零引用的 token：${t}`);
  }
}

/* ---------- R7 纯图标按钮的可访问名 ---------- */
{
  const lines = jsRaw.split("\n");
  lines.forEach((l, i) => {
    if (!/createEl\(\s*["']button["'][^)]*clickable-icon/.test(l)) return;
    const ctx = lines.slice(i, i + 7).join("\n");
    if (!/\btitle\b|aria-label/.test(ctx)) failAt("R7", "src/main.js", i + 1, l.trim().slice(0, 70));
  });
}

/* ---------- R8 自绘可点 div 必须可聚焦 ---------- */
{
  const re = /const (\w+) = ([^\n;]*create(?:Div|Span)\([^\n]*)\n((?:[^\n]*\n){0,6}?)[ \t]*(?:this\.)?\1\.onclick = /g;
  let m;
  while ((m = re.exec(jsRaw))) {
    const block = m[0];
    if (/tabIndex|tabindex|setAttribute\(\s*["']role["']/.test(block)) continue;
    failAt("R8", "src/main.js", lineOf(jsRaw, m.index), `${m[1]} 是 div 且绑了 onclick，但没有 tabIndex/role（补 tabIndex=0、role=button、Enter/空格 keydown，或改用 <button>）`);
  }
}

/* ---------- R9 已移除的功能 / 过时文案不得复活 ---------- */
// 以前这些是契约里 12 条「源码里不该再有 X」的断言（同一个「视觉模型移除」被写了 4 遍）。
// 现在收成一张表：删掉的功能/文案/类名，谁想悄悄加回来，这里会直接报错。
// 加一条 = 加一行；确实要恢复某个功能，就先把它从表里删掉（那是一次有意识的决定）。
const BANNED_REVIVED = [
  [
    /setAttribute\("plugins", ""\)|\bpdfFallback\(/,
    "PDF 不再交给 webview 直连（会触发下载），一律走内置阅读器",
  ],
  [
    /mountWebviewZoomBar|applyWebviewZoom|setImmersive|switchToDouyinWebview|switchToDouyinNative/,
    "抖音 webview 的缩放/沉浸/切换播放器已移除（1.9.x 起原生播放器 + 直链）",
  ],
  [
    /douyinWebview|douyinNative|douyinImmersive|douyinAspectFit|douyinZoom/,
    "抖音内嵌播放的五个设置项已移除",
  ],
  [/vns-set-search-icon|applyFilter/, "设置页的搜索框与筛选逻辑已按用户要求移除"],
  [/const play = \(\(\(v\.play_addr/, "aweme 直链一律走挑选器，禁止再直取 play_addr[0]"],
  [
    /visionModel|visualNoteEnabled|visualOcrFirst|visualConfirm|visualMaxFrames|visualFrameBudget|VisualNoteCostModal|visualCostEstimate|confirmVisualBudget/,
    "视觉模型读画面整段移除（1.8.16 起改本地 OCR），常量/开关/费用确认框都不要再出现",
  ],
  // 只禁「界面上会显示」的那两处文案；注释里提历史（为什么删掉视觉模型）是必要的
  [/视觉模型（图片 \/ PDF OCR）|modelSetting\("api", "视觉模型"/, "设置页不再有「视觉模型」分组与行（现在只有本地 OCR）"],
  [/async describeFrame|async readSubtitleFrame/, "按视觉模型读帧的两个方法已删除"],
  [/setName\("本地 OCR 环境"\)/, "本地 OCR 已并入「环境体检与安装」，不再单独占一行"],
  [/sec\.get\("行动清单"|body\.push\("## 行动清单"/, "笔记正文不再写「行动清单」小节"],
  [/ADV_KEY|advOn\(|setName\("显示高级选项"\)/, "「显示高级选项」总开关已删除"],
];
{
  for (const [re, why] of BANNED_REVIVED) {
    const cssHit = cssRaw.match(re);
    if (cssHit) {
      failAt("R9", "styles.css", lineOf(cssRaw, cssRaw.indexOf(cssHit[0])), `已移除的东西又回来了：${why}`);
      continue;
    }
    const jsHit = jsRaw.match(re);
    if (jsHit) {
      failAt("R9", "src/*", 0, `已移除的东西又回来了：${why}（命中 ${String(jsHit[0]).slice(0, 40).replace(/\n/g, " ")}）`);
    }
  }
}

/* ---------- R10 CSS 语法：块外不得出现声明（防止漏写 { 导致整块规则失效） ---------- */
{
  const clean = cssRaw.replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, " "));
  let depth = 0;
  let buf = "";
  let ln = 1;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === "\n") ln += 1;
    if (ch === "{") {
      if (depth === 0 && buf.includes(";")) {
        failAt("R10", "styles.css", lineOf(clean, i - buf.length), "选择器块缺少 `{`，导致声明出现在块外（Obsidian 审核会报 Unknown word）");
      }
      depth += 1;
      buf = "";
    } else if (ch === "}") {
      depth -= 1;
      if (depth < 0) failAt("R10", "styles.css", ln, "多余的 `}`");
      buf = "";
    } else if (depth === 0) {
      buf += ch;
    }
  }
  if (depth !== 0) failAt("R10", "styles.css", clean.split("\n").length, "花括号未闭合");
  if (buf.includes(";")) failAt("R10", "styles.css", clean.split("\n").length, "文件末尾有块外声明");
}

console.log(`${fail ? "FAIL" : "PASS"} lint:ui · ${fail} 处违规`);
process.exit(fail ? 1 : 0);
