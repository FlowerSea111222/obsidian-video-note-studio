// 检查 mixin 文件里用到、但既没在本地声明、也不在 toolbox 里的标识符（防止拆分后运行时报 ReferenceError）
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const mixinFile = process.argv[2];
const mainSrc = fs.readFileSync(path.join(ROOT, "src", "main.js"), "utf8");
// toolbox 名单默认从 src/main.js 的 SUBSYS_TOOLS 里读，保证校验的就是真实传入的那份
function toolboxFromMain() {
  const m = /const SUBSYS_TOOLS = \{([\s\S]*?)\n\};/.exec(mainSrc);
  if (!m) return [];
  return m[1].split(/[,\n]/).map((s) => s.trim()).filter((s) => /^[A-Za-z_$][\w$]*$/.test(s));
}
const toolboxKeys = process.argv[3] ? process.argv[3].split(",").filter(Boolean) : toolboxFromMain();
if (!mixinFile) { console.error("用法: node tools/check-mixin.cjs <src/xxx.js> [toolboxKeys,逗号分隔]"); process.exit(1); }

const mixinSrc = fs.readFileSync(path.join(ROOT, "src", mixinFile), "utf8");

// main.js 里定义的顶层名字（function / const / let / class）
const topLevel = new Set();
for (const m of mainSrc.matchAll(/^(?:function|class)\s+([A-Za-z_$][\w$]*)/gm)) topLevel.add(m[1]);
for (const m of mainSrc.matchAll(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) topLevel.add(m[1]);
for (const m of mainSrc.matchAll(/^const\s*\{([^}]+)\}\s*=/gm)) {
  for (const part of m[1].split(",")) {
    const name = part.split(":").pop().trim();
    if (/^[A-Za-z_$][\w$]*$/.test(name)) topLevel.add(name);
  }
}

// mixin 里用到的标识符
// 先去掉属性访问（如 kit.sleep / obj?.foo）和注释：它们不是自由变量，不该算依赖
const codeOnly = mixinSrc
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\/\/[^\n]*/g, "")
  .replace(/\?\.\s*[A-Za-z_$][\w$]*/g, "?.")
  .replace(/\.\s*[A-Za-z_$][\w$]*/g, ".");
const used = new Set();
for (const m of codeOnly.matchAll(/\b([A-Za-z_$][\w$]*)\b/g)) used.add(m[1]);

// mixin 自己声明的（参数、局部 const/let、方法名）
const local = new Set(toolboxKeys);
for (const m of mixinSrc.matchAll(/^ {2}(?:async )?([A-Za-z_$][\w$]*)\(/gm)) local.add(m[1]);
for (const m of mixinSrc.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) local.add(m[1]);
for (const m of mixinSrc.matchAll(/^\s*const\s*\{([^}]+)\}\s*=/gm)) {
  for (const part of m[1].split(",")) {
    const name = part.split(":").pop().trim();
    if (/^[A-Za-z_$][\w$]*$/.test(name)) local.add(name);
  }
}
for (const m of mixinSrc.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) local.add(m[1]);
for (const m of mixinSrc.matchAll(/\(([A-Za-z_$][\w$]*)\)\s*=>/g)) local.add(m[1]);
for (const m of mixinSrc.matchAll(/([A-Za-z_$][\w$]*)\s*=>/g)) local.add(m[1]);

// JS 关键字与全局
const GLOBALS = new Set(("this true false null undefined new typeof instanceof return if else for while do switch case break continue try catch finally throw const let var function class async await of in delete void super import export default yield JSON Math Date Array Object String Number Boolean Map Set Promise Error RegExp WeakMap Symbol Buffer require module exports process console setTimeout clearTimeout setInterval clearInterval encodeURIComponent decodeURIComponent parseInt parseFloat isNaN isFinite URL URLSearchParams TextEncoder TextDecoder document window navigator setTimeout").split(/\s+/));

const missing = [...used].filter((id) => {
  if (GLOBALS.has(id) || local.has(id)) return false;
  if (!topLevel.has(id)) return false;   // 不是 main.js 的顶层名字，可能是属性名等，不管
  return true;
}).sort();

// 也报告 toolbox 里传了但 mixin 没用的（浪费但无害）
const unusedToolbox = toolboxKeys.filter((k) => !used.has(k));

console.log(`mixin: src/${mixinFile}`);
console.log(`main.js 顶层名字: ${topLevel.size} 个`);
if (missing.length) {
  console.log(`\n❌ 用到但没传进 toolbox（${missing.length} 个）:`);
  for (const id of missing) console.log("   " + id);
} else {
  console.log("\n✅ 所有 main.js 顶层依赖都已传入 toolbox");
}
if (unusedToolbox.length) console.log(`\n（toolbox 里多余、可删）: ${unusedToolbox.join(", ")}`);
process.exit(missing.length ? 1 : 0);
