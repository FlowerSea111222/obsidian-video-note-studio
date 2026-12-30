// 顶层声明死代码检查：src/modules + src/main.js 里声明的顶层名字，
// 在整个仓库（src / tests / scripts / tools）里必须至少再被引用一次。
// 为什么需要它：拼接式单作用域下 ESLint 的 no-unused-vars 已关闭（共享作用域会把别的文件的引用当未定义），
// 孤立无援的顶层函数/常量没人报错，只能靠这里兜底（棘轮：当前必须 0 个）。
// 用法：node tools/check-dead-decls.cjs
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const MOD_DIR = path.join(SRC_DIR, "modules");

function readText(p) {
  return fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
}

// ── 1. 声明所在的「共享作用域源码」：modules + main + 三个 mixin ──
const scopeFiles = [];
if (fs.existsSync(MOD_DIR)) {
  for (const f of fs.readdirSync(MOD_DIR).sort()) if (f.endsWith(".js")) scopeFiles.push(path.join(MOD_DIR, f));
}
for (const f of ["main.js", "asr.js", "visual.js", "douyin-page.js", "log.js"]) {
  const p = path.join(SRC_DIR, f);
  if (fs.existsSync(p)) scopeFiles.push(p);
}

const scopeTexts = new Map(scopeFiles.map((p) => [p, readText(p)]));

// ── 2. 收集顶层声明（行首、无缩进；class 成员与方法都不算） ──
const decls = []; // { name, file }
for (const [p, text] of scopeTexts) {
  for (const line of text.split("\n")) {
    let m;
    if ((m = /^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(line))) {
      decls.push({ name: m[1], file: p });
    } else if ((m = /^class\s+([A-Za-z_$][\w$]*)/.exec(line))) {
      decls.push({ name: m[1], file: p });
    } else if ((m = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/.exec(line))) {
      decls.push({ name: m[1], file: p });
    } else if ((m = /^(?:const|let|var)\s*\{([^}]*)\}\s*=/.exec(line))) {
      // 解构导入（require("./lib/…") 等）：不当作「本模块的声明」去排名，避免把 import 当成 dead
      void m;
    }
  }
}
const uniq = [...new Map(decls.map((d) => [d.name, d])).values()];

// ── 3. 引用语料：整个仓库（不含 node_modules / 快照 / 构建产物） ──
const corpusFiles = [];
function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.name === "node_modules" || e.name === ".alma-snapshots" || e.name === ".git") continue;
    if (e.isDirectory()) walk(p);
    else if (/\.(js|cjs|mjs)$/.test(e.name)) corpusFiles.push(p);
  }
}
walk(SRC_DIR);
walk(path.join(ROOT, "tests"));
walk(path.join(ROOT, "scripts"));
walk(path.join(ROOT, "tools"));
for (const f of ["build.mjs", "deploy.mjs"]) {
  const p = path.join(ROOT, f);
  if (fs.existsSync(p)) corpusFiles.push(p);
}
const corpus = corpusFiles.map((p) => readText(p)).join("\n");

// ── 4. 统计引用 ──
const dead = [];
for (const d of uniq) {
  const re = new RegExp(`(?<![\\w$])${d.name.replace(/\$/g, "\\$")}(?![\\w$])`, "g");
  const hits = corpus.match(re);
  if (!hits || hits.length <= 1) dead.push(`${d.name}  (${path.relative(ROOT, d.file).replace(/\\/g, "/")})`);
}

console.log(`死声明检查：顶层声明 ${uniq.length} 个，语料 ${corpusFiles.length} 个文件`);
if (dead.length) {
  console.log(`\n❌ 声明后从未被引用（${dead.length} 个）:`);
  for (const x of dead) console.log("   " + x);
  console.log("\n修复：删掉它，或在用到它的地方引用；确实需要保留就补测试/注释说明。");
  process.exit(1);
}
console.log("✅ 没有“声明后从未被引用”的顶层名字");
