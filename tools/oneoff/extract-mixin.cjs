// 一次性工具：把 src/main.js 里的类方法抽成「mixin 工厂」文件。
// 用法：node tools/extract-mixin.mjs <目标文件> <方法名...> [--apply]
// 默认 dry-run，只报告将要移动的方法与行数。
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src", "main.js");
const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const positional = args.filter((a) => !a.startsWith("--"));
const target = positional[0];
const names = positional.slice(1);
if (!target || !names.length) {
  console.error("用法: node tools/extract-mixin.mjs <目标文件> <方法名...> [--apply]");
  process.exit(1);
}

const text = fs.readFileSync(SRC, "utf8");
const lines = text.split("\n");

/** 找到 `  name(` 或 `  async name(` 的起始行（0-based） */
function findStart(name) {
  const re = new RegExp(`^  (async )?${name}\\(`);
  for (let i = 0; i < lines.length; i += 1) if (re.test(lines[i])) return i;
  return -1;
}
/** 从签名行起找配对的大括号，返回结束行（0-based，含） */
function findEnd(start) {
  let depth = 0;
  let seen = false;
  for (let i = start; i < lines.length; i += 1) {
    const l = lines[i];
    for (const ch of l) {
      if (ch === "{") { depth += 1; seen = true; }
      else if (ch === "}") depth -= 1;
    }
    if (seen && depth === 0) return i;
  }
  return -1;
}
/** 把紧贴在上方的注释块也算进来（// 或 /** ... * /） */
function withLeadingComments(start) {
  let s = start;
  while (s > 0) {
    const prev = lines[s - 1].trim();
    if (prev.startsWith("//") || prev.startsWith("/*") || prev.startsWith("*") || prev.endsWith("*/")) s -= 1;
    else break;
  }
  return s;
}

const found = [];
const missing = [];
for (const n of names) {
  const start = findStart(n);
  if (start < 0) { missing.push(n); continue; }
  const end = findEnd(start);
  if (end < 0) { missing.push(n + "(括号不配对)"); continue; }
  const from = withLeadingComments(start);
  found.push({ name: n, from, to: end, text: lines.slice(from, end + 1).join("\n") });
}
found.sort((a, b) => a.from - b.from);

console.log(`目标文件: ${target}`);
console.log(`将移动 ${found.length} 个方法，共 ${found.reduce((n, f) => n + (f.to - f.from + 1), 0)} 行:`);
for (const f of found) console.log(`  ${String(f.to - f.from + 1).padStart(4)} 行  ${f.name}  (${f.from + 1}-${f.to + 1})`);
if (missing.length) console.log("未找到: " + missing.join(", "));

// 重叠检查（方法里嵌方法不可能，但保险）
for (let i = 1; i < found.length; i += 1) {
  if (found[i].from <= found[i - 1].to) { console.error("范围重叠: " + found[i - 1].name + " / " + found[i].name); process.exit(1); }
}

if (!APPLY) { console.log("\n(dry run，未写文件；加 --apply 真正执行)"); process.exit(0); }

// 生成 mixin 文件
const header = `// 由 tools/extract-mixin.mjs 从 src/main.js 抽出（${new Date().toISOString().slice(0, 10)}）。
// 这些方法只用 this 和传入的 h（模块级工具函数），所以用工厂 + mixin 挂回原型，
// 调用点一行都不用改。
module.exports = function build(h) {
  const {
    runProcess, runProcessBinary, mapLimit, chat,
    cleanSubtitleLine, dedupeSubtitleRows, transcriptLooksBad, pickRelevantTranscript,
    frameHash, frameHashDistance, brightMaskXor, fmtTime, slug,
    ASR_BRIDGE_B64, LIVE_PROCS, cp, nodeFs, nodePath, nodeOs,
    ensureFolder, uniquePath, normalizePath, Notice,
  } = h;
  void runProcessBinary; void mapLimit; void cleanSubtitleLine; void dedupeSubtitleRows;
  void transcriptLooksBad; void pickRelevantTranscript; void frameHash; void frameHashDistance;
  void brightMaskXor; void fmtTime; void slug; void ASR_BRIDGE_B64; void LIVE_PROCS; void cp;
  void nodeFs; void nodePath; void nodeOs; void ensureFolder; void uniquePath; void normalizePath;
  void Notice; void chat; void runProcess;
  return {
`;
const body = found.map((f) => f.text).join(",\n\n");
const footer = `
  };
};
`;
fs.writeFileSync(path.join(ROOT, "src", target), header + body + footer, "utf8");

// 从 main.js 删除这些行
const keep = [];
let cursor = 0;
for (const f of found) {
  keep.push(...lines.slice(cursor, f.from));
  cursor = f.to + 1;
}
keep.push(...lines.slice(cursor));
fs.writeFileSync(SRC, keep.join("\n"), "utf8");

console.log(`\n已写入 src/${target}，并从 src/main.js 删除 ${found.length} 个方法。`);
console.log("接下来要手动做：1) 在 main.js 里加 require + Object.assign；2) node --check；3) 跑测试。");
