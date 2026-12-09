// 把设置页里不再显示的说明文案从源码里删掉（只保留「需要下载 / 安装资源」的那几条）。
// 用法：node tools/strip-setting-descs.cjs         # 只打印计划
//       node tools/strip-setting-descs.cjs --apply # 真正改写 src/main.js
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src", "main.js");
const APPLY = process.argv.includes("--apply");
const KEEP = /下载|安装|依赖|模型文件|引擎|镜像|Python|GPU|CUDA|faster-whisper|pdfjs/i;

let text = fs.readFileSync(SRC, "utf8");

// 找到 class VnsSettingTab 的范围
const classAt = text.indexOf("class VnsSettingTab");
if (classAt < 0) throw new Error("找不到 class VnsSettingTab");
const classEnd = text.indexOf("\n}\n", classAt);
if (classEnd < 0) throw new Error("找不到 class 结束位置");

// 从 open paren 起，扫描到配对的右括号（跳过字符串 / 模板串 / 注释）
function matchParen(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i += 1) {
    const c = s[i];
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      i += 1;
      while (i < s.length) {
        if (s[i] === "\\") { i += 2; continue; }
        if (s[i] === q) break;
        i += 1;
      }
      continue;
    }
    if (c === "/" && s[i + 1] === "/") { while (i < s.length && s[i] !== "\n") i += 1; continue; }
    if (c === "/" && s[i + 1] === "*") { i = s.indexOf("*/", i + 2) + 1; continue; }
    if (c === "(") depth += 1;
    else if (c === ")") { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}

// 把参数列表按顶层逗号切开（保持原样文本）
function splitArgs(s, from, to) {
  const out = [];
  let depth = 0, start = from;
  for (let i = from; i < to; i += 1) {
    const c = s[i];
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      i += 1;
      while (i < to) {
        if (s[i] === "\\") { i += 2; continue; }
        if (s[i] === q) break;
        i += 1;
      }
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth += 1;
    else if (c === ")" || c === "]" || c === "}") depth -= 1;
    else if (c === "," && depth === 0) { out.push([start, i]); start = i + 1; }
  }
  out.push([start, to]);
  return out;
}

// 把一个字符串字面量（可能多行、可能用 + 拼接）还原成纯文本
function literalText(expr) {
  const parts = expr.match(/(["'])(?:(?!\1)[^\\]|\\.)*\1|`(?:[^`\\]|\\.)*`/gs) || [];
  return parts.map((p) => p.slice(1, -1)).join("");
}

const jobs = []; // { start, end, replacement, label }

// 1) .setDesc("...") —— 只处理字符串字面量参数
const reSetDesc = /\.setDesc\(\s*/g;
let m;
while ((m = reSetDesc.exec(text))) {
  const open = text.indexOf("(", m.index);
  if (open < 0 || open > classEnd) continue;
  const close = matchParen(text, open);
  if (close < 0 || close > classEnd) continue;
  const argStart = open + 1;
  const raw = text.slice(argStart, close);
  if (!/^\s*["'`]/.test(raw)) continue; // 变量参数（helper 定义里）跳过
  const plain = literalText(raw);
  if (KEEP.test(plain)) continue;
  jobs.push({ start: argStart, end: close, replacement: '""', label: `setDesc: ${plain.slice(0, 30)}` });
}

// 2) helper 调用：text/toggle/modelSetting/secretSetting/selectSetting(id, name, key, desc, ...)
const reHelper = /(^|\n)\s*(text|toggle|modelSetting|secretSetting|selectSetting)\(/g;
while ((m = reHelper.exec(text))) {
  const open = text.indexOf("(", m.index + m[0].length - 1);
  if (open < 0 || open > classEnd) continue;
  const close = matchParen(text, open);
  if (close < 0 || close > classEnd) continue;
  const args = splitArgs(text, open + 1, close);
  if (args.length < 4) continue;
  const [s, e] = args[3];
  const raw = text.slice(s, e);
  if (!/^\s*["'`]/.test(raw)) continue;
  const plain = literalText(raw);
  if (KEEP.test(plain)) continue;
  jobs.push({ start: s, end: e, replacement: ' ""', label: `${m[2]}: ${plain.slice(0, 30)}` });
}

// 3) sub(id, title, desc)
const reSub = /(^|\n)\s*sub\(/g;
while ((m = reSub.exec(text))) {
  const open = text.indexOf("(", m.index + m[0].length - 1);
  if (open < 0 || open > classEnd) continue;
  const close = matchParen(text, open);
  if (close < 0 || close > classEnd) continue;
  const args = splitArgs(text, open + 1, close);
  if (args.length < 3) continue;
  const [s, e] = args[2];
  const raw = text.slice(s, e);
  if (!/^\s*["'`]/.test(raw)) continue;
  const plain = literalText(raw);
  if (KEEP.test(plain)) continue;
  jobs.push({ start: s, end: e, replacement: ' ""', label: `sub: ${plain.slice(0, 30)}` });
}

// 去重（同一位置可能被多个规则命中），按位置倒序替换
const seen = new Set();
const uniq = jobs.filter((j) => { const k = `${j.start}:${j.end}`; if (seen.has(k)) return false; seen.add(k); return true; });
uniq.sort((a, b) => b.start - a.start);

console.log(`命中 ${uniq.length} 处说明文案`);
for (const j of uniq.slice(0, 8)) console.log(`  - ${j.label}`);
if (uniq.length > 8) console.log(`  … 其余 ${uniq.length - 8} 处`);

if (!APPLY) {
  console.log("\n（dry run，未写入；加 --apply 真正改写）");
  process.exit(0);
}

let out = text;
for (const j of uniq) out = out.slice(0, j.start) + j.replacement + out.slice(j.end);
fs.writeFileSync(SRC, out, "utf8");
console.log(`已写入 ${SRC}`);
